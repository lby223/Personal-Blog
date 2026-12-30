"""
游戏展示 - 前台展示 API

只读接口，仅返回已启用的游戏数据，供博客前端展示使用。

统一口径（2026-12-30 重构）：
- 所有对外统计一律按「已启用 + Steam 官方确认拥有（steam_owned_game）」过滤，
  因此 `/` 与 `/list` 的 total 恒等，stats 内的各分组统计也走同一数据源。
- Steam 官方接口只提供「累计时长」与「最近两周」两个量，没有逐日历史；
  按天/按年的数据一律由每日快照（steam_play_session）相邻差值推算，
  并在 data_hint 中显式标明口径。

注意：steam_owned_game 与 game_showcase 的排序规则（collation）不一致，
直接在 SQL 里 JOIN 会报 1267 Illegal mix of collations，因此拥有过滤
统一在 Python 层用 `_owned_appids(db)` 完成。
"""

import asyncio
import random
import time
from datetime import date, datetime, timedelta
from typing import Any, Dict, Iterable, List, Optional, Tuple

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.core.unified_logging import get_logger
from app.models.game_showcase import GameShowcase as GameShowcaseModel
from app.models.steam_play import SteamPlaySession
from app.schemas.game_showcase import GameOverallStats, GameShowcase, GameShowcaseList
from app.services.game_showcase_service import GameShowcaseService

logger = get_logger(__name__)
router = APIRouter()

# ==================== 常量 ====================

# 品类键 -> (英文名, 中文名)，与 GameShowcaseService._map_genre_to_category 的取值保持一致
CATEGORY_LABELS: Dict[str, Tuple[str, str]] = {
    "rpg": ("Role-Playing", "角色扮演"),
    "fps": ("FPS", "第一人称射击"),
    "strategy": ("Strategy", "策略"),
    "simulation": ("Simulation", "模拟经营"),
    "indie": ("Indie", "独立"),
    "adventure": ("Adventure", "冒险"),
    "other": ("Other", "未归类"),
}
UNCATEGORIZED_CATEGORY = "other"

# 快照需要累积多少天，年度回顾才视为「数据够用」
YEAR_REVIEW_READY_SNAPSHOT_DAYS = 7
# 「本月新开」的统计窗口天数（按快照首次出现日期算）
NEW_GAME_WINDOW_DAYS = 31

# Steam CDN 封面候选（按优先级：竖版封面更适合卡片墙）
STEAM_COVER_ASSET_NAMES: Tuple[str, ...] = ("library_600x900", "library_hero", "header")
STEAM_ASSET_URL_TEMPLATE = (
    "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/{appid}/{asset}.jpg"
)
COVER_PROBE_TIMEOUT_SECONDS = 3.0
COVER_PROBE_MAX_CONCURRENCY = 8
COVER_PROBE_MAX_PER_REQUEST = 120
COVER_CACHE_TTL_SECONDS = 3600
COVER_PROBE_ATTEMPTS = 2

# 进程内封面可用性缓存： appid -> (expire_at_monotonic, cover_url_or_None)
_COVER_CACHE: Dict[str, Tuple[float, Optional[str]]] = {}

_stats_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_STATS_CACHE_TTL_SECONDS = 30


def _owned_appids(db: Session) -> set:
    """Steam 官方接口确认该账号拥有的 appid 集合。

    早前的全量导入把账号并不拥有的游戏也写进了库（Black Myth、PUBG、RDR2 等），
    这些条目带着时长会污染总时长，因此所有对外统计都必须先按此清单过滤。
    """
    try:
        rows = db.execute(text("SELECT steam_appid FROM steam_owned_game")).all()
    except Exception as exc:
        logger.warning(f"读取 steam_owned_game 失败: {exc}")
        raise
    return {str(r[0]) for r in rows}


# ==================== 共用工具 ====================


def _iso(value: Any) -> Optional[str]:
    """把 date / datetime 统一成 ISO 字符串。"""
    if value is None:
        return None
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    return str(value)


def _as_date(value: Any) -> Optional[date]:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    return None


def _load_public_games(db: Session) -> Tuple[List[GameShowcaseModel], set]:
    """加载公开可见的游戏（已启用 + Steam 确认拥有），作为所有统计的统一数据源。"""
    owned = _owned_appids(db)
    games = db.execute(
        select(GameShowcaseModel).where(GameShowcaseModel.is_active.is_(True))
    ).scalars().all()
    games = [g for g in games if g.steam_appid and str(g.steam_appid) in owned]
    return games, owned


def _total_play_minutes(games: Iterable[GameShowcaseModel]) -> int:
    return sum(int(g.play_time or 0) for g in games)


def _public_stats_from_games(games: List[GameShowcaseModel]) -> Dict[str, Any]:
    """用同一份 games 列表算出概览统计，保证 /、/list、/stats 口径一致。"""

    def grouped(key: str) -> Dict[str, Tuple[int, int]]:
        bucket: Dict[str, Tuple[int, int]] = {}
        for g in games:
            k = getattr(g, key) or ""
            count, minutes = bucket.get(k, (0, 0))
            bucket[k] = (count + 1, minutes + int(g.play_time or 0))
        return dict(sorted(bucket.items(), key=lambda x: x[1][0], reverse=True))

    total_time = _total_play_minutes(games)
    ratings = [float(g.rating) for g in games if g.rating is not None]
    return {
        "total_games": len(games),
        "total_play_time": total_time,
        "total_play_time_hours": round(total_time / 60, 1),
        "favorite_count": sum(1 for g in games if g.is_favorite),
        "average_rating": round(sum(ratings) / len(ratings), 1) if ratings else None,
        "status_stats": [
            {"status": k, "count": v[0], "minutes": v[1]} for k, v in grouped("status").items()
        ],
        "platform_stats": [
            {"platform": k, "count": v[0], "minutes": v[1]} for k, v in grouped("platform").items()
        ],
        "category_stats": [
            {
                "category": k,
                "count": v[0],
                "minutes": v[1],
                "name_en": CATEGORY_LABELS.get(k, (k, k))[0],
                "name_zh": CATEGORY_LABELS.get(k, (k, k))[1],
            }
            for k, v in grouped("category").items()
        ],
    }


def _latest_snapshot_date(db: Session) -> Optional[date]:
    return _as_date(db.execute(select(func.max(SteamPlaySession.snapshot_on))).scalar())


def _data_updated_at(db: Session) -> Dict[str, Optional[str]]:
    """数据最后更新时间：游戏库与快照两边取最新。"""
    lib_updated = db.execute(select(func.max(GameShowcaseModel.updated_at))).scalar()
    snap_updated = db.execute(select(func.max(SteamPlaySession.updated_at))).scalar()
    candidates = [x for x in (lib_updated, snap_updated) if x is not None]
    return {
        "updated_at": _iso(max(candidates)) if candidates else None,
        "library_updated_at": _iso(lib_updated),
        "snapshot_updated_at": _iso(snap_updated),
    }


def _load_snapshots(db: Session, owned: set) -> List[SteamPlaySession]:
    """按日期升序取回所有快照（只保留 Steam 确认拥有的 appid）。"""
    rows = db.execute(
        select(SteamPlaySession).order_by(
            SteamPlaySession.snapshot_on.asc(), SteamPlaySession.steam_appid.asc()
        )
    ).scalars().all()
    return [r for r in rows if str(r.steam_appid) in owned]


def _daily_deltas(
    rows: List[SteamPlaySession], since: Optional[date] = None
) -> Dict[date, Dict[str, Dict[str, Any]]]:
    """相邻快照差值 -> {日期: {appid: {minutes, title}}}。

    算法与 /play-timeline 保持一致：
      delta = min(max(0, forever - prev_forever), max(0, two_weeks - prev_two_weeks))
    当天 playtime_2weeks 为 0（掉出两周窗口但仍在玩）时退化为仅按 forever 增量。
    首次采集那天没有基准，不产生增量。
    """
    series: Dict[str, List[SteamPlaySession]] = {}
    for r in rows:
        series.setdefault(str(r.steam_appid), []).append(r)

    result: Dict[date, Dict[str, Dict[str, Any]]] = {}
    for appid, snaps in series.items():
        prev: Optional[SteamPlaySession] = None
        for cur in snaps:
            day = _as_date(cur.snapshot_on)
            if prev is None or day is None:
                prev = cur
                continue
            d_forever = max(0, int(cur.playtime_forever or 0) - int(prev.playtime_forever or 0))
            d_2w = max(0, int(cur.playtime_2weeks or 0) - int(prev.playtime_2weeks or 0))
            delta = d_forever if d_2w == 0 else min(d_forever, d_2w)
            if delta > 0 and (since is None or day >= since):
                result.setdefault(day, {})[appid] = {
                    "minutes": delta,
                    "title": cur.title or appid,
                }
            prev = cur
    return result


def _cover_candidates(appid: str) -> List[Tuple[str, str]]:
    return [
        (asset, STEAM_ASSET_URL_TEMPLATE.format(appid=appid, asset=asset))
        for asset in STEAM_COVER_ASSET_NAMES
    ]


def _fetch_cover_url(appid: str) -> Optional[str]:
    """用 HTTP HEAD 确认 Steam CDN 上第一个可用的封面，返回 URL 或 None。

    冷启动网络抖动会偶发失败，失败后用更长的超时再试一轮，
    避免把「探测超时」误记成「没有封面」（负结果也会被缓存）。
    """
    for attempt in range(COVER_PROBE_ATTEMPTS):
        timeout = COVER_PROBE_TIMEOUT_SECONDS * (attempt + 1)
        for asset, url in _cover_candidates(appid):
            try:
                with httpx.Client(timeout=timeout, follow_redirects=True) as client:
                    status_code = client.head(url).status_code
                if status_code == 200:
                    return url
            except Exception as exc:  # noqa: BLE001 - 探测失败按不可用处理
                logger.warning(
                    f"封面 HEAD 失败 appid={appid} asset={asset} attempt={attempt + 1}: {exc!r}"
                )
    return None


async def _resolve_covers(appids: List[str]) -> Dict[str, Optional[str]]:
    """并发 HEAD 探测封面，带进程内缓存（TTL 1 小时）。"""
    now = time.monotonic()
    resolved: Dict[str, Optional[str]] = {}
    to_probe: List[str] = []
    for appid in dict.fromkeys(a for a in appids if a):
        cached = _COVER_CACHE.get(appid)
        if cached and cached[0] > now:
            resolved[appid] = cached[1]
        else:
            to_probe.append(appid)

    to_probe = to_probe[:COVER_PROBE_MAX_PER_REQUEST]
    if to_probe:
        semaphore = asyncio.Semaphore(COVER_PROBE_MAX_CONCURRENCY)
        loop = asyncio.get_running_loop()

        async def probe(appid: str) -> Tuple[str, Optional[str]]:
            async with semaphore:
                return appid, await loop.run_in_executor(None, _fetch_cover_url, appid)

        for appid, url in await asyncio.gather(*(probe(a) for a in to_probe)):
            _COVER_CACHE[appid] = (now + COVER_CACHE_TTL_SECONDS, url)
            resolved[appid] = url
    return resolved


# ==================== 概览 ====================


@router.get("/")
async def get_games_overview(db: Session = Depends(get_db)):
    """游戏展示首页概览（排除 R18 成人内容，按 Steam 确认拥有过滤）"""
    games, _ = _load_public_games(db)
    stats = _public_stats_from_games(games)

    recent_games = sorted(
        [g for g in games if not g.is_r18],
        key=lambda g: g.created_at or datetime.min,
        reverse=True,
    )[:6]
    playing_games = sorted(
        [g for g in games if g.status == "playing" and not g.is_r18],
        key=lambda g: int(g.play_time or 0),
        reverse=True,
    )[:6]
    favorite_games = sorted(
        [g for g in games if g.is_favorite and not g.is_r18],
        key=lambda g: float(g.rating or 0),
        reverse=True,
    )[:6]

    payload = {
        "stats": stats,
        "recent_games": recent_games,
        "playing_games": playing_games,
        "favorite_games": favorite_games,
        "snapshot_on": _iso(_latest_snapshot_date(db)),
        "data_scope": "active + steam_owned",
    }
    payload.update(_data_updated_at(db))
    return payload


@router.get("/list", response_model=GameShowcaseList)
async def get_public_games(
    platform: Optional[str] = Query(None, description="平台"),
    category: Optional[str] = Query(None, description="分类"),
    status: Optional[str] = Query(None, description="状态"),
    tags: Optional[str] = Query(None, description="标签"),
    is_favorite: Optional[bool] = Query(None, description="是否收藏"),
    page: int = Query(1, ge=1),
    size: int = Query(20, ge=1, le=100),
    sort_by: str = Query("sort_order"),
    db: Session = Depends(get_db),
):
    """公开游戏列表（分页，排除 R18 成人内容，按 Steam 确认拥有过滤）

    total 与 `GET /` 的 stats.total_games 同源，保证两者恒等。
    """
    games, _ = _load_public_games(db)
    tag_list = [t.strip() for t in tags.split(",") if t.strip()] if tags else []

    def keep(g: GameShowcaseModel) -> bool:
        if platform and g.platform != platform:
            return False
        if category and g.category != category:
            return False
        if status and g.status != status:
            return False
        if is_favorite is not None and bool(g.is_favorite) != is_favorite:
            return False
        if tag_list and not any(t in (g.tags or "") for t in tag_list):
            return False
        return True

    sort_map = {
        "sort_order": lambda g: g.sort_order or 0,
        "created_at": lambda g: g.created_at or datetime.min,
        "title": lambda g: g.title or "",
        "play_time": lambda g: int(g.play_time or 0),
        "rating": lambda g: float(g.rating or 0),
    }
    key = sort_map.get(sort_by, sort_map["sort_order"])
    filtered = sorted(
        (g for g in games if keep(g)),
        key=key,
        reverse=sort_by in ("created_at", "play_time", "rating"),
    )

    total = len(filtered)
    pages = (total + size - 1) // size
    return {
        "items": filtered[(page - 1) * size : (page - 1) * size + size],
        "total": total,
        "page": page,
        "size": size,
        "pages": pages,
    }


@router.get("/random", response_model=List[GameShowcase])
async def get_random_games(
    count: int = Query(5, ge=1, le=20, description="随机数量"),
    db: Session = Depends(get_db),
):
    """随机推荐游戏（排除 R18 成人内容）"""
    return GameShowcaseService(db).get_random_games(count, is_r18=None)


@router.get("/stats", response_model=GameOverallStats)
async def get_public_stats(db: Session = Depends(get_db)):
    """公开统计数据（排除 R18 成人内容，按 Steam 确认拥有过滤）"""
    stats = _public_stats_from_games(_load_public_games(db)[0])
    # 该接口有 response_model 约束，只保留 schema 里声明的字段
    return {
        "total_games": stats["total_games"],
        "total_play_time": stats["total_play_time"],
        "total_play_time_hours": stats["total_play_time_hours"],
        "favorite_count": stats["favorite_count"],
        "average_rating": stats["average_rating"],
        "status_stats": [
            {"status": s["status"], "count": s["count"]} for s in stats["status_stats"]
        ],
        "platform_stats": [
            {"platform": s["platform"], "count": s["count"]} for s in stats["platform_stats"]
        ],
        "category_stats": [
            {"category": s["category"], "count": s["count"]} for s in stats["category_stats"]
        ],
    }


# ==================== 游玩统计 ====================


@router.get("/play-stats")
async def get_play_stats(
    covers: bool = Query(False, description="是否用 HTTP HEAD 确认封面（首次探测会慢 0.2~1s）"),
    db: Session = Depends(get_db),
):
    """游戏统计：近两周游玩榜、当前在玩、以及基于 Steam 快照的推断信息。

    - game_showcase：库里维护的游戏条目与总时长
    - steam_play_session：每日抓取的 Steam 近两周游玩快照（官方无逐日历史）

    covers=true 时对最近游戏做一次 HEAD 探测（超时 + 并发 + 进程内缓存 1 小时），
    挑出可用的 header / library_600x900 / library_hero 之一写入 cover_*_url。
    """
    try:
        return await _build_play_stats(db, probe_covers=covers)
    except Exception as exc:  # noqa: BLE001
        logger.error(f"play-stats 构建失败: {exc}")
        raise HTTPException(status_code=500, detail="play-stats 数据构建失败")


async def _build_play_stats(db: Session, probe_covers: bool) -> Dict[str, Any]:
    games, owned = _load_public_games(db)
    library = {str(g.steam_appid): g for g in games if g.steam_appid}

    latest_snapshot = _latest_snapshot_date(db)
    rows: List[SteamPlaySession] = []
    if latest_snapshot:
        rows = db.execute(
            select(SteamPlaySession)
            .where(func.date(SteamPlaySession.snapshot_on) == latest_snapshot)
            .order_by(SteamPlaySession.playtime_2weeks.desc())
        ).scalars().all()
        rows = [r for r in rows if str(r.steam_appid) in owned]

    in_game = next((r for r in rows if r.source == "in-game"), None)

    first_seen: Dict[str, Optional[str]] = {
        str(appid): _iso(value)
        for appid, value in db.execute(
            select(SteamPlaySession.steam_appid, func.min(SteamPlaySession.first_seen_on))
            .group_by(SteamPlaySession.steam_appid)
        ).all()
    }

    # 最后一次「有增量」的日期，作为 last_played_on 的推断（推不出返回 null）
    snapshots = _load_snapshots(db, owned)
    last_played: Dict[str, date] = {}
    for day, per in _daily_deltas(snapshots).items():
        for appid in per:
            if appid not in last_played or day > last_played[appid]:
                last_played[appid] = day

    snapshot_days = len({_as_date(r.snapshot_on) for r in snapshots if r.snapshot_on})
    last_snapshot_ts = db.execute(select(func.max(SteamPlaySession.updated_at))).scalar()
    total_2w = sum(int(r.playtime_2weeks or 0) for r in rows)

    def enrich(row: SteamPlaySession) -> Dict[str, Any]:
        appid = str(row.steam_appid)
        g = library.get(appid)
        minutes_2w = int(row.playtime_2weeks or 0)
        return {
            "appid": appid,
            "title": (g.title if g else None) or row.title or f"App {appid}",
            "cover_image_url": g.cover_image_url if g else None,
            "steam_url": g.steam_url if g else None,
            "playtime_2weeks_minutes": minutes_2w,
            "playtime_forever_minutes": int(row.playtime_forever or 0)
            or int(getattr(g, "play_time", 0) or 0),
            "share_2weeks": round(minutes_2w / total_2w, 4) if total_2w else 0.0,
            "last_played_on": _iso(last_played.get(appid)),
            "first_seen_on": first_seen.get(appid),
            "in_game": row.source == "in-game",
        }

    recent = [enrich(r) for r in rows]

    if probe_covers:
        covers = await _resolve_covers([item["appid"] for item in recent])
    else:
        covers = {}
    cover_fields = {
        "header": "cover_header_url",
        "library_600x900": "cover_portrait_url",
        "library_hero": "cover_hero_url",
    }
    for item in recent:
        fields = {v: None for v in cover_fields.values()}
        url = covers.get(item["appid"])
        if url:
            asset = url.rsplit("/", 1)[-1].replace(".jpg", "")
            fields[cover_fields.get(asset, "cover_portrait_url")] = url
        elif item["appid"] in covers:
            # 探测过但三种都不可用 -> 视为没有可用封面，不猜 URL
            url = None
        else:
            # 未开启探测：退回库里记录的封面（带 hash 的真实路径，不是拼出来的）
            url = item.get("cover_image_url")
        item["cover_available"] = bool(url)
        item["cover_url"] = url
        item.update(fields)

    return {
        "snapshot_on": _iso(latest_snapshot),
        "last_snapshot_at": _iso(last_snapshot_ts) or _iso(latest_snapshot),
        "snapshot_days": snapshot_days,
        "total_games": len(games),
        "total_2weeks_minutes": total_2w,
        # 累计时长与概览同一数据源（已启用 + Steam 确认拥有）
        "total_forever_minutes": _total_play_minutes(games),
        "in_game": enrich(in_game) if in_game else None,
        "recent_games": recent,
        "library_total": _public_stats_from_games(games),
        "cover_probe": {
            "enabled": probe_covers,
            "probed": len(covers),
            "available": sum(1 for v in covers.values() if v),
            "cache_ttl_seconds": COVER_CACHE_TTL_SECONDS,
            "candidates": list(STEAM_COVER_ASSET_NAMES),
        },
        "data_hint": (
            "Steam 官方接口只提供累计时长与最近两周游玩，没有逐日历史；"
            "近两周数据依赖每日定时快照积累。recent_games 的 cover_*_url 只有 covers=true 时"
            "才做 HEAD 确认（结果缓存 1 小时），默认只带库内记录的封面；"
            "last_played_on 由快照增量推断，推不出时为 null。"
        ),
    }


@router.get("/recent-starts")
async def get_recent_starts(
    limit: int = Query(24, ge=1, le=60),
    months: int = Query(3, ge=1, le=24),
    db: Session = Depends(get_db),
):
    """最近在玩的游戏：基于快照里 playtime_forever 的增量（delta > 0）。

    语义变更（2026-12-30）：旧实现按「首次被监测日期」列全部游戏，只有一次快照时
    既没有游玩证据又会把整库列出来；新实现按「最近一次有增量的快照日期」倒序，
    没有增量时返回空列表并给 available=false，由前端降级。
    Steam 官方接口不返回首次游玩日期，started_or_seen_on 是快照能推到的最早/最近日期。
    """
    games, owned = _load_public_games(db)
    library = {str(g.steam_appid): g for g in games if g.steam_appid}
    snapshots = _load_snapshots(db, owned)
    snapshot_days = len({_as_date(r.snapshot_on) for r in snapshots if r.snapshot_on})
    since = date.today() - timedelta(days=months * 30)
    deltas = _daily_deltas(snapshots, since=since)

    if not deltas:
        return {
            "available": False,
            "items": [],
            "total": 0,
            "since": since.isoformat(),
            "snapshot_days": snapshot_days,
            "data_hint": "还没有可计算的游玩增量：需要至少两天快照；前端请降级为静态展示。",
        }

    per_game: Dict[str, Dict[str, Any]] = {}
    for day, entries in deltas.items():
        for appid, info in entries.items():
            acc = per_game.setdefault(
                appid,
                {"minutes": 0, "days": set(), "last_on": day, "last_delta": 0,
                 "first_on": day, "title": info["title"]},
            )
            acc["minutes"] += info["minutes"]
            acc["days"].add(day)
            acc["title"] = info["title"]
            if day >= acc["last_on"]:
                acc["last_on"] = day
                acc["last_delta"] = info["minutes"]
            if day < acc["first_on"]:
                acc["first_on"] = day

    items = []
    for appid, acc in per_game.items():
        g = library.get(appid)
        items.append({
            "appid": appid,
            "title": (g.title if g else None) or acc["title"],
            "cover_image_url": g.cover_image_url if g else None,
            "steam_url": g.steam_url if g else None,
            "started_or_seen_on": acc["first_on"].isoformat(),
            "last_played_on": acc["last_on"].isoformat(),
            "delta_minutes": acc["last_delta"],
            "total_delta_minutes": acc["minutes"],
            "played_days": len(acc["days"]),
            "in_library": bool(g),
        })
    items.sort(key=lambda x: (x["last_played_on"], x["in_library"]), reverse=True)

    return {
        "available": True,
        "items": items[:limit],
        "total": len(items),
        "since": since.isoformat(),
        "snapshot_days": snapshot_days,
        "data_hint": (
            "按快照 playtime_forever 增量判定「最近在玩」；"
            "started_or_seen_on 为本站首次测到增量的日期，last_played_on 为最近一次有增量的日期"
            "（都不是 Steam 官方首玩日期）。"
        ),
    }


@router.get("/play-timeline")
async def get_play_timeline(
    weeks: int = Query(12, ge=1, le=52, description="回看周数"),
    db: Session = Depends(get_db),
):
    """游玩时间轴：用相邻快照的差值推算每日真实游玩时长。

    官方接口只给"最近两周窗口"的累计量：
      - playtime_2weeks：最近 14 天滚动窗口累计分钟
      - playtime_forever：总游玩分钟（只增不减）
    逐日增量用二者较小值推算：
      delta = min(max(0, forever - prev_forever), max(0, two_weeks - prev_two_weeks))
    首次采集那天没有前一天做基准，不产生点位（否则会把两周总量当成单日时长）。
    """
    _, owned = _load_public_games(db)
    since = date.today() - timedelta(days=weeks * 7)
    rows = db.execute(
        select(SteamPlaySession)
        .where(func.date(SteamPlaySession.snapshot_on) >= since)
        .order_by(SteamPlaySession.snapshot_on.asc())
    ).scalars().all()
    rows = [r for r in rows if str(r.steam_appid) in owned]

    points = []
    for day, per in sorted(_daily_deltas(rows, since=since).items()):
        day_games = sorted(
            ({"appid": a, "title": v["title"], "minutes": v["minutes"]} for a, v in per.items()),
            key=lambda x: x["minutes"],
            reverse=True,
        )
        points.append({
            "date": day.isoformat(),
            "minutes": sum(x["minutes"] for x in day_games),
            "games": len(day_games),
            "detail": day_games[:8],
        })

    return {
        "since": since.isoformat(),
        "points": points,
        "data_hint": "时间轴点位=相邻快照差值推算的每日游玩时长；有快照积累后才会出现点位。",
    }


@router.get("/play-calendar")
async def get_play_calendar(
    weeks: int = Query(12, ge=1, le=52, description="回看周数"),
    db: Session = Depends(get_db),
):
    """游玩日历：按周（7 天格子，周一开始）返回每日游玩分钟数。

    数据来自相邻快照差值，算法与 /play-timeline 完全一致；
    没有数据的日期 minutes=0、games=[]，整体无数据时 weeks_data 里的每周仍然齐全但全为 0。
    """
    _, owned = _load_public_games(db)
    today = date.today()
    this_monday = today - timedelta(days=today.weekday())
    first_monday = this_monday - timedelta(weeks=weeks - 1)

    rows = db.execute(
        select(SteamPlaySession)
        .where(func.date(SteamPlaySession.snapshot_on) >= first_monday)
        .order_by(SteamPlaySession.snapshot_on.asc())
    ).scalars().all()
    rows = [r for r in rows if str(r.steam_appid) in owned]
    deltas = _daily_deltas(rows, since=first_monday)

    weeks_data = []
    for w in range(weeks):
        monday = first_monday + timedelta(weeks=w)
        days = []
        for offset in range(7):
            day = monday + timedelta(days=offset)
            per = sorted(deltas.get(day, {}).values(), key=lambda x: x["minutes"], reverse=True)
            days.append({
                "date": day.isoformat(),
                "minutes": sum(int(x["minutes"]) for x in per),
                "games": [x["title"] for x in per],
                "weekday": day.isoweekday(),
                "in_future": day > today,
            })
        weeks_data.append({
            "week_start": monday.isoformat(),
            "week_end": (monday + timedelta(days=6)).isoformat(),
            "total_minutes": sum(d["minutes"] for d in days),
            "days": days,
        })

    active_days = sum(1 for w in weeks_data for d in w["days"] if d["minutes"] > 0)
    return {
        "weeks": weeks,
        "range_start": first_monday.isoformat(),
        "range_end": (first_monday + timedelta(days=weeks * 7 - 1)).isoformat(),
        "has_data": active_days > 0,
        "active_days": active_days,
        "total_minutes": sum(w["total_minutes"] for w in weeks_data),
        "weeks_data": weeks_data,
        "data_hint": (
            "每日分钟数=相邻快照差值推算；需要至少两天快照才会产生点位，"
            "首日快照与无快照的日期记为 0，未来日期标 in_future=true。"
        ),
    }


@router.get("/year-review")
async def get_year_review(
    year: int = Query(2026, ge=2010, le=2100),
    db: Session = Depends(get_db),
):
    """Steam 年度回顾风格的统计。

    口径修正（2026-12-30）：
    - 按年 / 按日字段严格来自快照增量（旧实现把 playtime_2weeks 滚动窗口逐日相加，会重复计数）；
    - 生涯字段统一改为 all_time_* 命名，同时保留旧名一段时间供前端迁移。
    """
    games, owned = _load_public_games(db)
    start, end = date(year, 1, 1), date(year + 1, 1, 1)
    today = date.today()

    snapshots = _load_snapshots(db, owned)
    snap_days = sorted({_as_date(r.snapshot_on) for r in snapshots if r.snapshot_on})
    deltas = _daily_deltas(snapshots)
    library = {str(g.steam_appid): g for g in games}

    monthly = [0] * 12
    year_minutes = 0
    year_active_days = set()
    year_games: Dict[str, Dict[str, Any]] = {}
    for day, entries in deltas.items():
        if not (start <= day < end):
            continue
        year_active_days.add(day)
        for appid, info in entries.items():
            monthly[day.month - 1] += info["minutes"]
            year_minutes += info["minutes"]
            acc = year_games.setdefault(
                appid, {"minutes": 0, "days": set(), "last": day, "title": info["title"]}
            )
            acc["minutes"] += info["minutes"]
            acc["days"].add(day)
            acc["title"] = info["title"]
            acc["last"] = max(acc["last"], day)

    year_top_games = []
    for appid, acc in sorted(year_games.items(), key=lambda x: x[1]["minutes"], reverse=True)[:10]:
        g = library.get(appid)
        year_top_games.append({
            "appid": appid,
            "title": (g.title if g else None) or acc["title"],
            "cover_image_url": g.cover_image_url if g else None,
            "steam_url": g.steam_url if g else None,
            "minutes": acc["minutes"],
            "played_days": len(acc["days"]),
            "last_played_on": acc["last"].isoformat(),
        })

    # ---------- 生涯口径（游戏库累计时长） ----------
    played = sorted(
        (g for g in games if int(g.play_time or 0) > 0),
        key=lambda g: int(g.play_time or 0),
        reverse=True,
    )
    lifetime_minutes = _total_play_minutes(games)

    def card(g: GameShowcaseModel) -> Dict[str, Any]:
        name_en, name_zh = CATEGORY_LABELS.get(g.category or UNCATEGORIZED_CATEGORY, ("", ""))
        return {
            "appid": g.steam_appid,
            "title": g.title,
            "cover_image_url": g.cover_image_url,
            "steam_url": g.steam_url,
            "play_time_minutes": int(g.play_time or 0),
            "category": g.category,
            "category_name_en": name_en,
            "category_name_zh": name_zh,
            "developer": g.developer,
        }

    dev: Dict[str, Dict[str, Any]] = {}
    unknown_dev_minutes = 0
    for g in played:
        name = (g.developer or "").strip()
        if not name:
            unknown_dev_minutes += int(g.play_time or 0)
            continue
        d = dev.setdefault(name, {"name": name, "games": 0, "minutes": 0})
        d["games"] += 1
        d["minutes"] += int(g.play_time or 0)
    dev_top = sorted(dev.values(), key=lambda x: x["minutes"], reverse=True)[:6]

    cat: Dict[str, Dict[str, Any]] = {}
    for g in played:
        c = cat.setdefault(g.category or UNCATEGORIZED_CATEGORY, {"games": 0, "minutes": 0})
        c["games"] += 1
        c["minutes"] += int(g.play_time or 0)
    cat_top = []
    for key, c in sorted(cat.items(), key=lambda x: x[1]["minutes"], reverse=True)[:6]:
        name_en, name_zh = CATEGORY_LABELS.get(key, (key, key))
        cat_top.append({
            "key": key,
            "name_en": name_en,
            "name_zh": name_zh,
            "games": c["games"],
            "minutes": c["minutes"],
            "share": round(c["minutes"] / lifetime_minutes, 4) if lifetime_minutes else 0.0,
            "name": key,  # 旧字段兼容
        })

    # ---------- 最近两周 / 最近新开 ----------
    latest_day = snap_days[-1] if snap_days else None
    recent_2w = []
    if latest_day and start <= latest_day < end:
        latest_rows = [r for r in snapshots if _as_date(r.snapshot_on) == latest_day]
        for r in sorted(latest_rows, key=lambda x: int(x.playtime_2weeks or 0), reverse=True):
            minutes = int(r.playtime_2weeks or 0)
            if minutes <= 0:
                continue
            g = library.get(str(r.steam_appid))
            recent_2w.append({
                "appid": str(r.steam_appid),
                "title": (g.title if g else None) or r.title or f"App {r.steam_appid}",
                "cover_image_url": g.cover_image_url if g else None,
                "steam_url": g.steam_url if g else None,
                "playtime_2weeks_minutes": minutes,
                "playtime_forever_minutes": int(r.playtime_forever or 0)
                or int(getattr(g, "play_time", 0) or 0),
            })

    first_seen: Dict[str, date] = {}
    for r in snapshots:
        day = _as_date(r.snapshot_on)
        appid = str(r.steam_appid)
        if day and (appid not in first_seen or day < first_seen[appid]):
            first_seen[appid] = day
    window_start = today - timedelta(days=NEW_GAME_WINDOW_DAYS)
    new_this_month = sorted(
        (
            card(g)
            for g in played
            if first_seen.get(str(g.steam_appid), date.min) >= window_start
        ),
        key=lambda x: x["play_time_minutes"],
        reverse=True,
    )[:6]

    snapshot_days = len(snap_days)
    data_hint = (
        "Steam 官方年度回顾需要登录会话，公开接口取不到；这里用本站游戏库与每日快照汇总。"
        "year_minutes_from_snapshots / monthly / year_top_games / active_days 来自相邻快照差值；"
        f"目前只有 {snapshot_days} 天快照，累积到 {YEAR_REVIEW_READY_SNAPSHOT_DAYS} 天后 ready=true。"
        "all_time_* 为游戏库生涯累计口径，unknown_developer_minutes 为缺开发商条目的时长。"
    )
    if snapshot_days < 2:
        data_hint += "当前快照不足两天，无法计算任何日增量，按年字段为 0 属于预期。"

    return {
        "year": year,
        "ready": snapshot_days >= YEAR_REVIEW_READY_SNAPSHOT_DAYS,
        "progress_days": min(snapshot_days, YEAR_REVIEW_READY_SNAPSHOT_DAYS),
        "required_days": YEAR_REVIEW_READY_SNAPSHOT_DAYS,
        "snapshot_days": snapshot_days,
        # 快照增量口径
        "year_minutes_from_snapshots": year_minutes,
        "monthly": monthly,
        "monthly_source": "snapshot_delta",
        "active_days": len(year_active_days),
        "year_top_games": year_top_games,
        # 生涯口径
        "all_time_minutes": lifetime_minutes,
        "all_time_games_played": len(played),
        "all_time_top_games": [card(g) for g in played[:10]],
        "all_time_top_developers": dev_top,
        "all_time_top_categories": cat_top,
        "unknown_developer_minutes": unknown_dev_minutes,
        "category_uncategorized_minutes": cat.get(UNCATEGORIZED_CATEGORY, {}).get("minutes", 0),
        "recent_2w": recent_2w[:10],
        "new_this_month": new_this_month,
        # -------- 旧字段兼容（前端迁移完成后可移除） --------
        "total_minutes": year_minutes,
        "top_games": [card(g) for g in played[:10]],
        "top_developers": dev_top,
        "top_categories": cat_top,
        "year_new_games": [
            card(g)
            for g in sorted(
                (g for g in games if (g.release_date or "").startswith(str(year))),
                key=lambda g: int(g.play_time or 0),
                reverse=True,
            )[:6]
        ],
        "data_hint": data_hint,
    }


@router.get("/insights")
async def get_insights(db: Session = Depends(get_db)):
    """4 个可讲的洞察：全部来自现有数据，数据不足时 value=null 并给出 note。"""
    games, owned = _load_public_games(db)
    snapshots = _load_snapshots(db, owned)
    snap_days = {_as_date(r.snapshot_on) for r in snapshots if r.snapshot_on}
    active_days = sorted(_daily_deltas(snapshots).keys())
    total_minutes = _total_play_minutes(games)
    played = sorted(
        (g for g in games if int(g.play_time or 0) > 0),
        key=lambda g: int(g.play_time or 0),
        reverse=True,
    )

    backlog = sum(1 for g in games if int(g.play_time or 0) == 0)

    longest = current = 0
    prev_day: Optional[date] = None
    for day in active_days:
        current = current + 1 if prev_day and (day - prev_day).days == 1 else 1
        longest = max(longest, current)
        prev_day = day

    top = played[0] if played else None
    top_share = round(int(top.play_time or 0) / total_minutes, 4) if top and total_minutes else None

    # 平均每日游玩：只有快照累积到 2 天以上才有意义，否则 value 给 null 而不是误导值
    record_days = len(snap_days)
    if record_days >= 2:
        avg_session: Optional[float] = round(total_minutes / record_days, 1)
        avg_note = None
    else:
        avg_session = None
        avg_note = (
            f"只有 {record_days} 天快照，累计时长 ÷ 快照天数 还不构成有效均值"
            "（需要至少 2 天快照），暂不展示"
        )

    return {
        "backlog": {
            "key": "backlog",
            "value": backlog,
            "unit": "games",
            "formula_note": "拥有但累计游玩时长为 0 的游戏数（play_time == 0，已启用 + Steam 确认拥有）",
            "note": None,
            "total_games": len(games),
        },
        "longest_streak": {
            "key": "longest_streak",
            "value": longest,
            "unit": "days",
            "formula_note": "相邻快照差值中，连续有游玩增量的最长自然日数",
            "note": None if longest else f"只有 {len(snap_days)} 天快照，还不足以形成连续记录",
            "snapshot_days": len(snap_days),
            "active_days": len(active_days),
        },
        "top_share": {
            "key": "top_share",
            "value": top_share,
            "unit": "ratio",
            "formula_note": "生涯累计时长第一的游戏时长 ÷ 全部游戏累计时长",
            "note": None if top_share is not None else "没有累计时长大于 0 的游戏",
            "top_game": None if not top else {
                "appid": top.steam_appid,
                "title": top.title,
                "minutes": int(top.play_time or 0),
            },
        },
        "avg_session": {
            "key": "avg_session",
            "value": avg_session,
            "unit": "minutes_per_recorded_day",
            "formula_note": "平均每日游玩分钟 = 全部游戏累计时长 ÷ 有快照的天数（Steam 无会话级数据，故不按单次开黑算）",
            "note": avg_note,
            "record_days": record_days,
            "required_days": 2,
            "total_minutes": total_minutes,
        },
    }


@router.get("/similar")
async def get_similar_games(
    count: int = Query(6, ge=1, le=12, description="随机数量"),
    covers: bool = Query(False, description="是否用 HTTP HEAD 确认竖版封面（结果缓存 1 小时）"),
    db: Session = Depends(get_db),
):
    """页脚「随机翻一张」：随机返回游戏。

    默认从库内已有竖版封面（library_600x900）的池子里随机；
    covers=true 时扩大候选池到任意非 R18 游戏，并对选中的游戏做一次 HEAD 探测，
    把可用的竖版/头图地址写入 cover_portrait_url / cover_image_url（挑不到则为 null）。
    """
    games, _ = _load_public_games(db)
    visible = [g for g in games if not g.is_r18]
    portrait = [g for g in visible if g.cover_image_url and "library_600x900" in g.cover_image_url]
    pool = portrait or visible
    picked = random.sample(pool, min(count, len(pool)))

    covers_map: Dict[str, Optional[str]] = {}
    if covers:
        covers_map = await _resolve_covers([str(g.steam_appid) for g in picked])

    items = []
    for g in picked:
        appid = str(g.steam_appid)
        item = {
            "appid": g.steam_appid,
            "title": g.title,
            "cover_image_url": g.cover_image_url,
            "cover_portrait_url": None,
            "cover_hero_url": None,
            "cover_header_url": None,
            "steam_url": g.steam_url,
            "category": g.category,
            "play_time_minutes": int(g.play_time or 0),
        }
        if covers and appid in covers_map:
            probed = covers_map[appid]
            item["cover_probed"] = True
            if probed:
                asset = probed.rsplit("/", 1)[-1].replace(".jpg", "")
                field = {
                    "library_600x900": "cover_portrait_url",
                    "library_hero": "cover_hero_url",
                    "header": "cover_header_url",
                }.get(asset, "cover_header_url")
                item[field] = probed
                # cover_image_url 优先给竖版，前端页脚直接无脑渲染
                item["cover_image_url"] = probed if asset == "library_600x900" else g.cover_image_url
            item["cover_available"] = bool(
                item["cover_portrait_url"] or item["cover_hero_url"] or item["cover_header_url"]
            )
        else:
            item["cover_portrait_url"] = (
                g.cover_image_url if "library_600x900" in (g.cover_image_url or "") else None
            )
            item["cover_probed"] = False
            item["cover_available"] = bool(item["cover_portrait_url"] or g.cover_image_url)
        items.append(item)

    portrait_ready = sum(1 for i in items if i["cover_portrait_url"])
    return {
        "items": items,
        "total": len(pool),
        "source": "portrait" if portrait else "any",
        "covers": {
            "enabled": covers,
            "portrait_ready": portrait_ready,
            "probed": len(covers_map),
            "cache_ttl_seconds": COVER_CACHE_TTL_SECONDS,
        },
    }


@router.get("/{game_id}", response_model=GameShowcase)
async def get_public_game(game_id: int, db: Session = Depends(get_db)):
    """获取单个游戏详情（仅已启用且非 R18 的）"""
    service = GameShowcaseService(db)
    game = service.get_game(game_id)
    if not game or not game.is_active:
        raise HTTPException(status_code=404, detail="游戏不存在")
    return game
