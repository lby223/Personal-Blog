import logging
from typing import List, Optional

from sqlalchemy import and_
from sqlalchemy.orm import Session

from app.models.site_config import SiteConfig as SiteConfigModel
from app.schemas.site_config import SiteConfigCreate, SiteConfigUpdate
from app.services.minio_service import minio_service as _minio_singleton
from app.services.minio_service import to_proxy_url

logger = logging.getLogger(__name__)


def _rewrite_config_urls(
    config: Optional[SiteConfigModel],
) -> Optional[SiteConfigModel]:
    """
    将站点配置中的 OSS 直链改写为代理 URL（DB 数据保持不变，仅改返回值）。
    覆盖历史持久化的 OSS 直链数据。
    """
    if config is None:
        return None
    config.site_icon = to_proxy_url(config.site_icon)
    config.profile_image = to_proxy_url(config.profile_image)
    return config


class SiteConfigService:
    """站点配置服务类"""

    def __init__(self):
        self.minio_service = _minio_singleton

    def get_site_config(self, db: Session, config_id: int) -> Optional[SiteConfigModel]:
        """获取单个站点配置"""
        return db.query(SiteConfigModel).filter(SiteConfigModel.id == config_id).first()

    def get_active_site_config(self, db: Session) -> Optional[SiteConfigModel]:
        """获取当前激活的站点配置"""
        return (
            db.query(SiteConfigModel)
            .filter(SiteConfigModel.is_active.is_(True))
            .first()
        )

    def get_all_site_configs(
        self, db: Session, skip: int = 0, limit: int = 100
    ) -> List[SiteConfigModel]:
        """获取所有站点配置"""
        return db.query(SiteConfigModel).offset(skip).limit(limit).all()

    def create_site_config(
        self, db: Session, obj_in: SiteConfigCreate
    ) -> SiteConfigModel:
        """创建站点配置"""
        # 如果创建新的激活配置，需要将其他配置设为非激活
        if obj_in.is_active:
            db.query(SiteConfigModel).filter(
                SiteConfigModel.is_active.is_(True)
            ).update({"is_active": False})

        db_obj = SiteConfigModel(**obj_in.dict())
        db.add(db_obj)
        db.commit()
        db.refresh(db_obj)

        logger.info(f"创建站点配置成功: {db_obj.site_name}")
        return db_obj

    def update_site_config(
        self, db: Session, db_obj: SiteConfigModel, obj_in: SiteConfigUpdate
    ) -> SiteConfigModel:
        """更新站点配置"""
        # 如果设置为激活配置，需要将其他配置设为非激活
        update_data = obj_in.dict(exclude_unset=True)
        if update_data.get("is_active", False):
            db.query(SiteConfigModel).filter(
                and_(
                    SiteConfigModel.is_active.is_(True), SiteConfigModel.id != db_obj.id
                )
            ).update({"is_active": False})

        for field in update_data:
            setattr(db_obj, field, update_data[field])

        db.add(db_obj)
        db.commit()
        db.refresh(db_obj)

        logger.info(f"更新站点配置成功: {db_obj.site_name}")
        return db_obj

    def delete_site_config(self, db: Session, config_id: int) -> bool:
        """删除站点配置"""
        db_obj = self.get_site_config(db, config_id=config_id)
        if not db_obj:
            return False

        db.delete(db_obj)
        db.commit()
        logger.info(f"删除站点配置成功: {db_obj.site_name}")
        return True

    def upload_site_icon(self, db: Session, config_id: int, file) -> Optional[str]:
        """上传站点图标"""
        # 确保配置存在
        db_obj = self.get_site_config(db, config_id=config_id)
        if not db_obj:
            return None

        # 上传文件到MinIO的site_images文件夹
        file_info = self.minio_service.upload_file(
            file=file, folder="site_images/icons", is_public=True  # 站点图标应该是公开的
        )

        # 更新数据库中的URL
        db_obj.site_icon = file_info["url"]
        db.commit()
        db.refresh(db_obj)

        logger.info(f"上传站点图标成功: {file_info['url']}")
        return file_info["url"]

    def upload_profile_image(self, db: Session, config_id: int, file) -> Optional[str]:
        """上传个人头像"""
        # 确保配置存在
        db_obj = self.get_site_config(db, config_id=config_id)
        if not db_obj:
            return None

        # 上传文件到MinIO的site_images文件夹
        file_info = self.minio_service.upload_file(
            file=file, folder="site_images/profile", is_public=True  # 个人头像应该是公开的
        )

        # 更新数据库中的URL
        db_obj.profile_image = file_info["url"]
        db.commit()
        db.refresh(db_obj)

        logger.info(f"上传个人头像成功: {file_info['url']}")
        return file_info["url"]

    def upload_theme_asset(
        self,
        db: Session,
        config_id: int,
        file,
        category: str,
        variant: str = "light",
    ) -> Optional[dict]:
        """上传主题素材（Banner / 背景图），成功后把 URL 合并进 theme_assets。

        category: desktop | mobile | background
        variant : light | dark（background 只有一张，忽略）
        返回 {"url": ..., "theme_assets": 最新 JSON 字符串}
        """
        import json

        db_obj = self.get_site_config(db, config_id=config_id)
        if not db_obj:
            return None

        folder = f"theme_assets/{category}"
        file_info = self.minio_service.upload_file(file=file, folder=folder, is_public=True)
        url = file_info["url"]

        try:
            assets = json.loads(db_obj.theme_assets) if db_obj.theme_assets else {}
        except (ValueError, TypeError):
            assets = {}
        if not isinstance(assets, dict):
            assets = {}

        # 素材库是唯一事实来源：新上传的图入库并默认启用，再同步回前台字段
        self._seed_default_assets(assets)
        slot = self._slot_list(assets, category, variant)
        normalized = self._normalize(url)
        if not any(
            isinstance(e, dict) and self._normalize(e.get("url", "")) == normalized for e in slot
        ):
            slot.append({"url": url, "enabled": True, "source": "upload"})
        self._sync_public_views(assets, category, variant, slot)

        db_obj.theme_assets = json.dumps(assets, ensure_ascii=False)
        db.commit()
        db.refresh(db_obj)

        logger.info(f"上传主题素材成功: {category}/{variant} -> {url}")
        return {"url": url, "theme_assets": db_obj.theme_assets}

    def get_public_site_config(self, db: Session) -> Optional[SiteConfigModel]:
        """获取公开的站点配置信息（不包含敏感信息）"""
        return self.get_active_site_config(db)

    # ------------------------------------------------------------------
    # 素材库：theme_assets.library[category][variant] = [{url, enabled, source}]
    #   source = "default"（系统内置，不可删除）| "upload"（后台上传，可删除）
    # 兼容旧结构：banner[category][variant] = [url, ...]（视为全部启用）
    # ------------------------------------------------------------------
    ASSET_CATEGORIES = ("desktop", "mobile", "background")
    ASSET_VARIANTS = ("light", "dark")

    @staticmethod
    def _load_assets(raw: Optional[str]) -> dict:
        import json

        try:
            assets = json.loads(raw) if raw else {}
        except (ValueError, TypeError):
            assets = {}
        return assets if isinstance(assets, dict) else {}

    @staticmethod
    def _slot_list(assets: dict, category: str, variant: str) -> list:
        """取出某槽位的素材条目列表（纯读取，迁移统一由 _seed_default_assets 负责）"""
        library = assets.setdefault("library", {})
        items = library.setdefault("items", {})
        slot = items.setdefault(category, {}).setdefault(variant, [])
        if not isinstance(slot, list):
            slot = []
            items[category][variant] = slot
        return slot

    # 前端内置的系统默认 Banner 图（与 frontend/src/config/assets.ts 保持一致）。
    # 这些图自动出现在素材库里、可启用 / 停用，但不可删除。
    DEFAULT_ASSETS = {
        "desktop": {
            "light": [f"/assets/desktop-banner/d{i}.webp" for i in (4, 1, 2, 3, 5, 6, 7, 8)],
            "dark": [f"/assets/desktop-banner/d{i}-dark.webp" for i in (4, 1, 2, 3, 5, 6, 7, 8)],
        },
        "mobile": {
            "light": [f"/assets/mobile-banner/m{i}.webp" for i in (4, 1, 2, 3, 5, 6, 7, 8)],
            # 移动端没有独立的暗色图，frontend/src/config/assets.ts 里 dark 也复用同一批文件
            "dark": [f"/assets/mobile-banner/m{i}.webp" for i in (4, 1, 2, 3, 5, 6, 7, 8)],
        },
    }

    def _seed_default_assets(self, assets: dict) -> bool:
        """把系统默认图补进素材库（与上传图平等，默认启用，只补缺失的）。返回是否有改动。

        同时把旧结构 banner[category][variant] 里已有的图迁入素材库并标记为
        source=upload / enabled=True，保证升级前后前台展示完全一致。
        """
        library = assets.setdefault("library", {})
        items = library.setdefault("items", {})
        changed = False

        # 先把旧 banner 槽位里的图迁入 library（只迁 library 里还没有的）
        legacy = assets.get("banner") or {}
        if isinstance(legacy, dict):
            for category in self.ASSET_CATEGORIES:
                cat_legacy = legacy.get(category)
                if not isinstance(cat_legacy, dict):
                    continue
                for variant in self.ASSET_VARIANTS:
                    urls = cat_legacy.get(variant)
                    if not isinstance(urls, list):
                        continue
                    slot = items.setdefault(category, {}).setdefault(variant, [])
                    for url in urls:
                        if not isinstance(url, str) or not url:
                            continue
                        if not any(
                            isinstance(e, dict) and self._normalize(e.get("url", "")) == self._normalize(url)
                            for e in slot
                        ):
                            slot.append({"url": url, "enabled": True, "source": "upload"})
                            changed = True

        for category, variants in self.DEFAULT_ASSETS.items():
            for variant, urls in variants.items():
                slot = items.setdefault(category, {}).setdefault(variant, [])
                existing = {
                    self._normalize(entry.get("url", ""))
                    for entry in slot
                    if isinstance(entry, dict)
                }
                for url in urls:
                    if self._normalize(url) not in existing:
                        slot.append({"url": url, "enabled": True, "source": "default"})
                        existing.add(self._normalize(url))
                        changed = True
        return changed

    def get_asset_library(self, db: Session, config_id: int) -> Optional[dict]:
        """返回某站点配置的完整素材库（按槽位分组，含启用状态）"""
        db_obj = self.get_site_config(db, config_id=config_id)
        if not db_obj:
            return None
        assets = self._load_assets(db_obj.theme_assets)
        if self._seed_default_assets(assets):
            import json as _json

            db_obj.theme_assets = _json.dumps(assets, ensure_ascii=False)
            db.commit()
            db.refresh(db_obj)
        result = {}
        for category in self.ASSET_CATEGORIES:
            result[category] = {}
            for variant in self.ASSET_VARIANTS:
                result[category][variant] = self._slot_list(assets, category, variant)
        return result

    def set_asset_enabled(
        self, db: Session, config_id: int, category: str, variant: str, url: str, enabled: bool
    ) -> Optional[dict]:
        """启用 / 停用素材库中的一张（系统默认素材同样可以启用，但删除走单独接口）"""
        import json

        db_obj = self.get_site_config(db, config_id=config_id)
        if not db_obj:
            return None
        assets = self._load_assets(db_obj.theme_assets)
        slot = self._slot_list(assets, category, variant)

        normalized = self._normalize(url)
        hit = False
        for item in slot:
            if isinstance(item, dict) and self._normalize(item.get("url", "")) == normalized:
                item["enabled"] = bool(enabled)
                hit = True
                break
        if not hit:
            return None

        self._sync_public_views(assets, category, variant, slot)
        db_obj.theme_assets = json.dumps(assets, ensure_ascii=False)
        db.commit()
        db.refresh(db_obj)
        logger.info(f"素材启用状态变更: {category}/{variant} {url} -> {enabled}")
        return {"theme_assets": db_obj.theme_assets, "library": self.get_asset_library(db, config_id)}

    def remove_asset(
        self, db: Session, config_id: int, category: str, variant: str, url: str = "", index: int = -1
    ) -> Optional[dict]:
        """从素材库删除一张素材（系统默认图不允许删除，只能停用）。

        - 传 index>=0：删该槽位第 index 张
        - 传 url：删除 url 匹配的那张
        """
        import json

        db_obj = self.get_site_config(db, config_id=config_id)
        if not db_obj:
            return None
        assets = self._load_assets(db_obj.theme_assets)
        self._seed_default_assets(assets)
        slot = self._slot_list(assets, category, variant)
        if not slot:
            raise ValueError("EMPTY")

        if index is not None and index >= 0:
            if index >= len(slot):
                raise ValueError(f"OUT_OF_RANGE:{len(slot)}")
            target = slot[index]
        elif url:
            normalized = self._normalize(url)
            hit = [i for i, e in enumerate(slot) if isinstance(e, dict) and self._normalize(e.get("url", "")) == normalized]
            if not hit:
                raise ValueError("NOT_FOUND")
            target = slot[hit[0]]
        else:
            slot.clear()
            self._sync_public_views(assets, category, variant, slot)
            db_obj.theme_assets = json.dumps(assets, ensure_ascii=False)
            db.commit()
            db.refresh(db_obj)
            return {"theme_assets": db_obj.theme_assets}

        if isinstance(target, dict) and target.get("source") == "default":
            raise ValueError("DEFAULT")

        slot.remove(target)
        self._sync_public_views(assets, category, variant, slot)
        db_obj.theme_assets = json.dumps(assets, ensure_ascii=False)
        db.commit()
        db.refresh(db_obj)
        logger.info(f"素材已删除: {category}/{variant} {target}")
        return {"theme_assets": db_obj.theme_assets}

    def reorder_assets(self, db: Session, config_id: int, category: str, variant: str, urls: list) -> Optional[dict]:
        """按给定顺序重排某槽位（urls 必须与库内条目一一对应）"""
        import json

        db_obj = self.get_site_config(db, config_id=config_id)
        if not db_obj:
            return None
        assets = self._load_assets(db_obj.theme_assets)
        self._seed_default_assets(assets)
        slot = self._slot_list(assets, category, variant)

        by_key = {self._normalize(e.get("url", "")): e for e in slot if isinstance(e, dict)}
        ordered = []
        for u in urls or []:
            key = self._normalize(u)
            if key in by_key:
                ordered.append(by_key.pop(key))
        # 未被指名的条目按原顺序追加，避免丢图
        ordered.extend(by_key.values())

        slot[:] = ordered
        self._sync_public_views(assets, category, variant, slot)
        db_obj.theme_assets = json.dumps(assets, ensure_ascii=False)
        db.commit()
        db.refresh(db_obj)
        return {"theme_assets": db_obj.theme_assets, "library": self.get_asset_library(db, config_id)}

    def add_default_asset(
        self, db: Session, config_id: int, category: str, variant: str, url: str, enabled: bool = False
    ) -> Optional[dict]:
        """把一张系统内置图导入素材库（source=default，不可删除）"""
        import json

        db_obj = self.get_site_config(db, config_id=config_id)
        if not db_obj:
            return None
        assets = self._load_assets(db_obj.theme_assets)
        slot = self._slot_list(assets, category, variant)

        if any(self._normalize(item.get("url", "")) == self._normalize(url) for item in slot):
            return {"theme_assets": db_obj.theme_assets, "added": False}

        slot.append({"url": url, "enabled": bool(enabled), "source": "default"})
        self._sync_public_views(assets, category, variant, slot)
        db_obj.theme_assets = json.dumps(assets, ensure_ascii=False)
        db.commit()
        db.refresh(db_obj)
        logger.info(f"导入系统默认素材: {category}/{variant} {url}")
        return {"theme_assets": db_obj.theme_assets, "added": True}

    @staticmethod
    def _normalize(url: str) -> str:
        """统一绝对 / 相对地址，便于比对"""
        from urllib.parse import urlparse

        if not url:
            return ""
        return urlparse(url).path or url

    @staticmethod
    def _sync_public_views(assets: dict, category: str, variant: str, slot: list) -> None:
        """把「已启用」的素材回写到前台读取的 banner / background 字段"""
        enabled_urls = [
            item["url"] for item in slot if isinstance(item, dict) and item.get("enabled") and item.get("url")
        ]
        if category == "background":
            assets.setdefault("background", {})
            assets["background"][variant] = enabled_urls[0] if enabled_urls else ""
        else:
            assets.setdefault("banner", {})
            assets["banner"].setdefault(category, {})
            assets["banner"][category][variant] = enabled_urls


# 创建服务实例
site_config_service = SiteConfigService()
