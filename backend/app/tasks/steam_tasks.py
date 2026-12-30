"""
Steam 游戏同步定时任务

定期从 Steam 同步游戏数据（游玩时长等）。
"""

from app.core.unified_logging import get_logger

logger = get_logger(__name__)


async def sync_steam_games():
    """从 Steam 同步游戏数据"""
    from app.core.config import settings
    from app.core.database import SessionLocal
    from app.services.game_showcase_service import GameShowcaseService

    steam_id = settings.STEAM_DEFAULT_USER_ID
    if not steam_id or not settings.STEAM_API_KEY:
        logger.warning("Steam API Key 或默认用户 ID 未配置，跳过同步")
        raise RuntimeError("Steam API Key 或默认用户 ID 未配置，无法同步游戏库")

    db = SessionLocal()
    try:
        service = GameShowcaseService(db)
        result = await service.import_from_steam(
            steam_id=steam_id,
            import_all=False,  # 只同步有游玩时长的
            default_status="playing",
        )
        msg = (
            f"Steam 同步完成: 新增 {result['imported']}, "
            f"更新 {result['updated']}, 失败 {result['failed']}"
        )
        logger.info(msg)
        return msg
    except Exception as e:
        logger.error(f"Steam 游戏同步失败: {type(e).__name__}: {e}")
        raise
    finally:
        db.close()


async def sync_steam_play_snapshot():
    """每日快照：把 Steam 近两周游玩与当前在玩写入 steam_play_session。

    官方接口只给累计总量与最近两周增量，没有逐日历史；
    通过每天滚动快照，逐步积累时间轴数据（快讯）。
    """
    from datetime import date, datetime
    from sqlalchemy import select
    from app.core.config import settings
    from app.core.database import SessionLocal
    from app.models.steam_play import SteamPlaySession
    from app.services.steam_service import create_steam_service

    steam_id = settings.STEAM_DEFAULT_USER_ID
    if not steam_id or not settings.STEAM_API_KEY:
        logger.warning("Steam 未配置，跳过近两周快照")
        raise RuntimeError("Steam 未配置（API Key 或 SteamID），无法同步近两周游玩")

    steam = create_steam_service()
    # Steam 官方接口本身没有“上次游玩时间”，只能拿到近两周/累计时长与当前状态；
    # 这里额外查一次玩家概况里的 lastlogoff（UTC 秒级时间戳），
    # 该值只在真正退出游戏后更新，可以用它精确记录“上次退出时间”。
    summary = await steam.get_player_summary(steam_id)
    recent = await steam.get_recently_played_games(steam_id)
    current = await steam.get_current_game(steam_id)

    today = date.today()
    db = SessionLocal()
    written = 0
    try:
        # 昨日及更早的快照：last_seen_on 固定为当时快照日
        for old in db.execute(
            select(SteamPlaySession).where(SteamPlaySession.snapshot_on < today)
        ).scalars().all():
            old.last_seen_on = old.snapshot_on

        games = (recent or {}).get("games", []) if isinstance(recent, dict) else (recent or [])
        for g in games:
            appid = int(g.get("appid", 0) or 0)
            if not appid:
                continue
            row = db.execute(
                select(SteamPlaySession).where(
                    SteamPlaySession.steam_appid == appid,
                    SteamPlaySession.snapshot_on == today,
                )
            ).scalars().first()
            vals = dict(
                title=g.get("name"),
                playtime_2weeks=int(g.get("playtime_2weeks", 0) or 0),
                playtime_forever=int(g.get("playtime_forever", 0) or 0),
            )
            if row:
                for k, v in vals.items():
                    setattr(row, k, v)
            else:
                db.add(SteamPlaySession(
                    steam_appid=appid, snapshot_on=today,
                    first_seen_on=today, last_seen_on=today,
                    source="weekly-rollover", **vals,
                ))
            written += 1

        gameid = (current or {}).get("gameid") if isinstance(current, dict) else None
        if gameid:
            appid = int(gameid)
            row = db.execute(
                select(SteamPlaySession).where(
                    SteamPlaySession.steam_appid == appid,
                    SteamPlaySession.snapshot_on == today,
                )
            ).scalars().first()
            if not row:
                db.add(SteamPlaySession(
                    steam_appid=appid, snapshot_on=today,
                    first_seen_on=today, last_seen_on=today,
                    source="in-game", title=None,
                    playtime_2weeks=0, playtime_forever=0,
                ))
                written += 1

        # 上次退出时间：Steam 概况的 lastlogoff（UTC 秒级时间戳）
        # 该值只在真正退出游戏后更新，比快照轮询更准；
        # 写入今天的快照行，只在有游玩记录的游戏上赋值。
        last_logoff = None
        if isinstance(summary, dict):
            last_logoff = summary.get("lastlogoff")
        if last_logoff:
            stamp = datetime.fromtimestamp(float(last_logoff)).date()
            for g in games:
                appid = int(g.get("appid", 0) or 0)
                if not appid:
                    continue
                row = db.execute(
                    select(SteamPlaySession).where(
                        SteamPlaySession.steam_appid == appid,
                        SteamPlaySession.snapshot_on == today,
                    )
                ).scalars().first()
                if row is not None:
                    row.last_played_on = stamp
            logger.info(f"已写入最近退出日期: {stamp}")
        else:
            logger.info("Steam 玩家概况未返回 lastlogoff，跳过上次退出时间更新")

        db.commit()
        msg = f"Steam 近两周快照完成: 写入 {written} 条, 今日在玩 {gameid or '无'}"
        logger.info(msg)
        return msg
    except Exception as e:
        db.rollback()
        logger.error(f"Steam 近两周快照失败: {e}")
        raise
    finally:
        db.close()
