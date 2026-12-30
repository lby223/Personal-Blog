from datetime import datetime
from typing import Optional

from sqlalchemy import DateTime, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import BaseModel


class SteamPlaySession(BaseModel):
    """Steam 游玩快照

    官方接口只有 GetRecentlyPlayedGames 能拿到带时间维度的真实游玩时长
    （playtime_2weeks），因此每次同步把它落成一条快照记录：
    - first_seen_on / last_seen_on 由多次快照推算，用作"首次游玩时间"的下界
    - 页面按 snapshot_on 聚合，就能画出周/月时间轴

    注意：这是快照推算，不是 Steam 官方首玩时间，展示时必须注明口径。
    """

    __tablename__ = "steam_play_session"
    __table_args__ = (
        UniqueConstraint(
            "steam_appid", "snapshot_on", name="uq_steam_play_appid_snapshot"
        ),
    )

    steam_appid: Mapped[str] = mapped_column(
        String(20), nullable=False, index=True, comment="Steam AppID"
    )
    title: Mapped[Optional[str]] = mapped_column(
        String(200), nullable=True, comment="游戏名称（快照时）"
    )
    playtime_2weeks: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, comment="近两週游玩时长（分钟）"
    )
    playtime_forever: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, comment="总游玩时长（分钟）"
    )
    first_seen_on: Mapped[Optional[datetime]] = mapped_column(
        DateTime, nullable=True, comment="首次被采集到的日期（首玩时间下界）"
    )
    last_seen_on: Mapped[Optional[datetime]] = mapped_column(
        DateTime, nullable=True, comment="最近一次被采集到的日期"
    )
    snapshot_on: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, index=True, comment="本次快照日期"
    )
    source: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="recently_played",
        comment="数据来源: recently_played / owned",
    )
    last_played_on: Mapped[Optional[datetime]] = mapped_column(
        DateTime,
        nullable=True,
        comment="相对准确的最近退出日期（取 Steam 概况 lastlogoff）",
    )
