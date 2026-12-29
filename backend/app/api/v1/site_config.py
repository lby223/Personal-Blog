import json
from typing import List

import httpx
from fastapi import APIRouter, Body, Depends, File, HTTPException, Request, UploadFile
from sqlalchemy.orm import Session

from app.api.deps import get_current_active_superuser, get_current_active_user, get_db
from app.core.config import settings
from app.core.unified_logging import get_logger
from app.core.uploads import ensure_upload_size
from app.models.user import User
from app.schemas.site_config import (
    SiteConfig,
    SiteConfigCreate,
    SiteConfigPublic,
    SiteConfigUpdate,
)
from app.services.minio_service import MinIOService, to_proxy_url
from app.services.site_config import _rewrite_config_urls, site_config_service

logger = get_logger(__name__)

router = APIRouter()


@router.get("/", response_model=List[SiteConfig])
def read_site_configs(
    skip: int = 0,
    limit: int = 100,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
):
    """获取所有站点配置（需要认证）"""
    configs = site_config_service.get_all_site_configs(db, skip=skip, limit=limit)
    # 返回前将 OSS 直链改写为代理 URL（历史数据兼容）
    return [_rewrite_config_urls(c) for c in configs]


@router.get("/active", response_model=SiteConfig)
def read_active_site_config(
    db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)
):
    """获取当前激活的站点配置（需要认证）"""
    config = site_config_service.get_active_site_config(db)
    if not config:
        raise HTTPException(status_code=404, detail="未找到激活的站点配置")
    return _rewrite_config_urls(config)


@router.get("/public", response_model=SiteConfigPublic)
def read_public_site_config(request: Request, db: Session = Depends(get_db)):
    """获取公开的站点配置信息（不需要认证）"""
    config = site_config_service.get_public_site_config(db)
    if not config:
        # 返回默认配置
        return SiteConfigPublic(
            site_name="WitchCat",
            site_signature=None,
            site_announcement=None,
            site_icon=None,
            profile_image=None,
            theme_assets=None,
            rss_url=f"{request.url.scheme}://{request.url.netloc}/rss/feed",
        )
    return SiteConfigPublic(
        site_name=config.site_name,
        site_signature=config.site_signature,
        site_announcement=config.site_announcement,
        site_icon=to_proxy_url(config.site_icon),
        profile_image=to_proxy_url(config.profile_image),
        theme_assets=config.theme_assets,
        rss_url=f"{request.url.scheme}://{request.url.netloc}/rss/feed",
    )


@router.post("/revalidate-frontend")
async def revalidate_frontend_cache(
    current_user: User = Depends(get_current_active_superuser),
):
    """通知前台（Next.js）清除站点配置相关缓存（需要超级管理员）

    后台保存站点配置后调用。前台入口为 POST /api/site-config/revalidate，
    密钥从环境变量读取（FRONTEND_REVALIDATE_SECRET 须与前台的
    REVALIDATE_SECRET 一致），不会出现在任何接口响应中。
    """
    if not settings.FRONTEND_BASE_URL or not settings.FRONTEND_REVALIDATE_SECRET:
        raise HTTPException(
            status_code=400,
            detail="未配置 FRONTEND_BASE_URL / FRONTEND_REVALIDATE_SECRET，无法刷新前台缓存",
        )

    url = f"{settings.FRONTEND_BASE_URL.rstrip('/')}/api/site-config/revalidate"
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.post(
                url, json={"secret": settings.FRONTEND_REVALIDATE_SECRET}
            )
    except httpx.HTTPError as e:
        logger.error(f"调用前台缓存刷新失败（网络错误）: {e}")
        raise HTTPException(status_code=502, detail="调用前台缓存刷新失败（网络错误）")

    if resp.status_code != 200:
        logger.error(f"前台缓存刷新返回异常状态: HTTP {resp.status_code}")
        raise HTTPException(
            status_code=502,
            detail=(
                f"前台缓存刷新失败（HTTP {resp.status_code}），"
                "请检查 FRONTEND_REVALIDATE_SECRET 是否与前台的 REVALIDATE_SECRET 一致"
            ),
        )

    logger.info(f"前台站点配置缓存刷新成功: {url}")
    return resp.json()


@router.post("/", response_model=SiteConfig)
def create_site_config(
    config_in: SiteConfigCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_superuser),
):
    """创建新的站点配置（需要认证）"""
    config = site_config_service.create_site_config(db, obj_in=config_in)
    return _rewrite_config_urls(config)


@router.put("/{config_id}", response_model=SiteConfig)
def update_site_config(
    config_id: int,
    config_in: SiteConfigUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_superuser),
):
    """更新站点配置（需要认证）"""
    config = site_config_service.get_site_config(db, config_id=config_id)
    if not config:
        raise HTTPException(status_code=404, detail="站点配置不存在")

    config = site_config_service.update_site_config(db, db_obj=config, obj_in=config_in)
    return _rewrite_config_urls(config)


@router.delete("/{config_id}", response_model=dict)
def delete_site_config(
    config_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_superuser),
):
    """删除站点配置（需要认证）"""
    success = site_config_service.delete_site_config(db, config_id=config_id)
    if not success:
        raise HTTPException(status_code=404, detail="站点配置不存在")

    return {"detail": "站点配置已删除"}


@router.post("/{config_id}/upload-icon", response_model=dict)
def upload_site_icon(
    config_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_superuser),
):
    """上传站点图标（需要认证）"""
    ensure_upload_size(file)

    # 验证文件类型
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="只能上传图片文件")

    # 使用 Pillow 校验文件内容是否为真实图片
    file_data = file.file.read()
    file.file.seek(0)
    is_valid, _, _ = MinIOService.validate_image_content(file_data)
    if not is_valid:
        raise HTTPException(
            status_code=400,
            detail="文件内容不是有效图片或格式不被支持（仅允许 JPEG/PNG/GIF/WEBP/BMP）",
        )

    # 上传图片
    url = site_config_service.upload_site_icon(db, config_id=config_id, file=file)
    if not url:
        raise HTTPException(status_code=404, detail="站点配置不存在")

    return {"detail": "站点图标上传成功", "url": url}


@router.post("/{config_id}/upload-profile", response_model=dict)
def upload_profile_image(
    config_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_superuser),
):
    """上传个人头像（需要认证）"""
    ensure_upload_size(file)

    # 验证文件类型
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="只能上传图片文件")

    # 使用 Pillow 校验文件内容是否为真实图片
    file_data = file.file.read()
    file.file.seek(0)
    is_valid, _, _ = MinIOService.validate_image_content(file_data)
    if not is_valid:
        raise HTTPException(
            status_code=400,
            detail="文件内容不是有效图片或格式不被支持（仅允许 JPEG/PNG/GIF/WEBP/BMP）",
        )

    # 上传图片
    url = site_config_service.upload_profile_image(db, config_id=config_id, file=file)
    if not url:
        raise HTTPException(status_code=404, detail="站点配置不存在")

    return {"detail": "个人头像上传成功", "url": url}


_ASSET_CATEGORIES = ("desktop", "mobile", "background")
_ASSET_VARIANTS = ("light", "dark")


def _normalize_asset_url(url: str) -> str:
    """把 theme_assets 里的地址收敛成"对象路径"，便于与前端回传的 URL 比对。

    存量数据里混着绝对地址（http://<域名或裸IP>/api/v1/proxy/oss/xxx）和相对路径
    （/api/v1/proxy/oss/xxx），删除/排序时前端回传的是它拿到的那个字符串，
    这里统一剥掉协议+域名前缀再比，两边都能命中。
    """
    from urllib.parse import urlparse

    if not url:
        return ""
    parsed = urlparse(url)
    return parsed.path or url


@router.delete("/{config_id}/theme-asset", response_model=dict)
def delete_theme_asset(
    config_id: int,
    category: str,
    variant: str = "light",
    url: str = "",
    index: int = -1,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_superuser),
):
    """从素材库里删掉一张素材（需要超级管理员）。

    - 传 index>=0：删该槽位第 index 张（越界 400）
    - 传 url：删 url 匹配的那张（兼容绝对/相对两种写法）
    - 都不传：清空整个槽位
    系统默认素材不允许删除，只能停用（返回 400）。
    """
    if category not in _ASSET_CATEGORIES:
        raise HTTPException(status_code=400, detail="category 仅支持 desktop / mobile / background")
    if variant not in _ASSET_VARIANTS:
        raise HTTPException(status_code=400, detail="variant 仅支持 light / dark")

    try:
        result = site_config_service.remove_asset(
            db, config_id=config_id, category=category, variant=variant, url=url or "", index=index
        )
    except ValueError as exc:
        message = str(exc)
        if message == "DEFAULT":
            raise HTTPException(status_code=400, detail="系统默认素材不可删除，如需隐藏请把它停用")
        if message == "EMPTY":
            raise HTTPException(status_code=404, detail="该槽位没有素材")
        if message == "NOT_FOUND":
            raise HTTPException(status_code=404, detail="该槽位里没有这张素材")
        if message.startswith("OUT_OF_RANGE:"):
            total = message.split(":", 1)[1]
            raise HTTPException(status_code=400, detail=f"下标越界：该槽位只有 {total} 张")
        raise HTTPException(status_code=400, detail="删除失败")

    if result is None:
        raise HTTPException(status_code=404, detail="站点配置不存在")
    return {"detail": "已删除", "theme_assets": result["theme_assets"]}


@router.put("/{config_id}/theme-asset-order", response_model=dict)
def reorder_theme_asset(
    config_id: int,
    category: str = Body(...),
    variant: str = Body(...),
    urls: list[str] = Body(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_superuser),
):
    """重排某个槽位的顺序（左右移动按钮用），需要超级管理员。

    传入的就是该槽位当前全部素材的新顺序；服务端按条目集合校验，
    未指名的条目按原顺序追加，不会丢图。
    """
    if category not in _ASSET_CATEGORIES:
        raise HTTPException(status_code=400, detail="category 仅支持 desktop / mobile / background")
    if variant not in _ASSET_VARIANTS:
        raise HTTPException(status_code=400, detail="variant 仅支持 light / dark")

    result = site_config_service.reorder_assets(
        db, config_id=config_id, category=category, variant=variant, urls=urls
    )
    if result is None:
        raise HTTPException(status_code=404, detail="站点配置不存在")
    return {"detail": "顺序已保存", "theme_assets": result["theme_assets"]}


@router.get("/{config_id}/asset-library", response_model=dict)
def read_asset_library(
    config_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_superuser),
):
    """读取素材库（每个槽位下的全部素材，含系统默认与启用状态，需要超级管理员）"""
    library = site_config_service.get_asset_library(db, config_id=config_id)
    if library is None:
        raise HTTPException(status_code=404, detail="站点配置不存在")

    # 把绝对地址统一成相对代理地址，避免混合内容；
    # 系统内置默认图是前端静态资源（/assets/...），必须原样返回，不能被 to_proxy_url 误改成 OSS 代理地址。
    for category, variants in library.items():
        for variant, items in variants.items():
            for item in items:
                if isinstance(item, dict) and item.get("url"):
                    if item.get("source") == "default" or str(item["url"]).startswith("/assets/"):
                        continue
                    item["url"] = to_proxy_url(item["url"])
    return {"library": library}


@router.put("/{config_id}/asset-library/toggle", response_model=dict)
def toggle_asset(
    config_id: int,
    category: str = Body(...),
    variant: str = Body(...),
    url: str = Body(...),
    enabled: bool = Body(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_superuser),
):
    """启用 / 停用某张素材。系统默认与上传素材一视同仁，停用不删除。"""
    if category not in ("desktop", "mobile", "background"):
        raise HTTPException(status_code=400, detail="category 仅支持 desktop / mobile / background")
    if variant not in ("light", "dark"):
        raise HTTPException(status_code=400, detail="variant 仅支持 light / dark")

    result = site_config_service.set_asset_enabled(
        db, config_id=config_id, category=category, variant=variant, url=url, enabled=enabled
    )
    if result is None:
        raise HTTPException(status_code=404, detail="站点配置或该素材不存在")
    return {"detail": "已启用" if enabled else "已停用", **result}


@router.post("/{config_id}/asset-library/default", response_model=dict)
def add_default_asset(
    config_id: int,
    category: str = Body(...),
    variant: str = Body(...),
    url: str = Body(...),
    enabled: bool = Body(False),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_superuser),
):
    """把一张系统内置图导入素材库（标记为 source=default，之后不可删除）"""
    if category not in ("desktop", "mobile", "background"):
        raise HTTPException(status_code=400, detail="category 仅支持 desktop / mobile / background")
    if variant not in ("light", "dark"):
        raise HTTPException(status_code=400, detail="variant 仅支持 light / dark")

    result = site_config_service.add_default_asset(
        db, config_id=config_id, category=category, variant=variant, url=url, enabled=enabled
    )
    if result is None:
        raise HTTPException(status_code=404, detail="站点配置不存在")
    return {"detail": "已导入" if result["added"] else "已存在", "added": result["added"]}


@router.post("/{config_id}/upload-theme-asset", response_model=dict)
def upload_theme_asset(
    config_id: int,
    category: str,
    file: UploadFile = File(...),
    variant: str = "light",
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_superuser),
):
    """上传主题素材：Banner 轮播图 / 背景图（需要超级管理员）

    - category: desktop（PC 端 Banner）| mobile（移动端 Banner）| background（背景图）
    - variant:  light | dark（background 仅使用 light）
    上传成功后自动把 URL 追加进 theme_assets 并返回最新配置。
    """
    if category not in ("desktop", "mobile", "background"):
        raise HTTPException(status_code=400, detail="category 仅支持 desktop / mobile / background")
    if variant not in ("light", "dark"):
        raise HTTPException(status_code=400, detail="variant 仅支持 light / dark")

    ensure_upload_size(file)
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="只能上传图片文件")

    file_data = file.file.read()
    file.file.seek(0)
    is_valid, _, _ = MinIOService.validate_image_content(file_data)
    if not is_valid:
        raise HTTPException(
            status_code=400,
            detail="文件内容不是有效图片或格式不被支持（仅允许 JPEG/PNG/GIF/WEBP/BMP）",
        )

    result = site_config_service.upload_theme_asset(
        db, config_id=config_id, file=file, category=category, variant=variant
    )
    if not result:
        raise HTTPException(status_code=404, detail="站点配置不存在")

    return {
        "detail": "主题素材上传成功",
        "url": to_proxy_url(result["url"]),
        "theme_assets": result["theme_assets"],
    }
