"""
Steam Web API 交互服务

提供与 Steam Web API 交互的功能：
- 获取用户拥有的游戏列表
- 获取游戏详情（封面、简介、开发商等）
- 获取玩家资料
- 通过自定义 URL 解析 Steam ID
"""

import asyncio
from typing import Any, Dict, List, Optional

import httpx
import httpcore

from app.core.unified_logging import get_logger

logger = get_logger(__name__)

# Steam API 端点
STEAM_API_BASE = "https://api.steampowered.com"
STEAM_STORE_API = "https://store.steampowered.com/api"

# Store API 请求间隔（秒），避免被限速
STORE_API_DELAY = 0.3

# 国内网络下 api.steampowered.com 常被解析到被干扰的 Akamai 节点（184.x），
# TCP 直接连不通，导致整次同步空转。允许绑定已知可用 IP，失败自动回退正常 DNS。
# 配置：STEAM_API_PIN_IPS="23.45.75.113,23.40.239.113"
import os as _os


def _load_pin_ips():
    raw = _os.getenv("STEAM_API_PIN_IPS", "").strip()
    return [ip.strip() for ip in raw.split(",") if ip.strip()]


STEAM_API_PIN_IPS = _load_pin_ips()

# 出口探测结果缓存
_PROBE_CACHE = {}
# 最近一次探测到的可用 IP
_PROBE_LAST_ALIVE = []


class _PinBackend(httpcore.AsyncNetworkBackend):
    """把指定域名的 TCP 连接改投到固定 IP，TLS/SNI 仍按原域名校验。"""

    def __init__(self, pin_map):
        self._pin_map = pin_map
        self._backend = httpcore.AnyIOBackend()

    async def connect_tcp(self, host, port, timeout=None, local_address=None,
                          socket_options=None):
        return await self._backend.connect_tcp(
            self._pin_map.get(host, host), port, timeout=timeout,
            local_address=local_address, socket_options=socket_options,
        )

    async def connect_unix_socket(self, *args, **kwargs):
        raise NotImplementedError

    async def sleep(self, seconds):
        await self._backend.sleep(seconds)


class _PinTransport(httpx.AsyncHTTPTransport):
    def __init__(self, pin_map, **kwargs):
        super().__init__(**kwargs)
        self._pool = httpcore.AsyncConnectionPool(
            ssl_context=self._pool._ssl_context,
            network_backend=_PinBackend(pin_map),
        )


async def _probe_alive_ips(candidates, timeout=4.0):
    """并发探测候选 IP 的 443 端口，返回按配置顺序排列的可用 IP。"""
    if not candidates:
        return []

    async def _check(ip):
        try:
            reader, writer = await asyncio.wait_for(
                asyncio.open_connection(ip, 443), timeout=timeout
            )
            writer.close()
            try:
                await writer.wait_closed()
            except Exception:
                pass
            return ip
        except Exception:
            return None

    results = await asyncio.gather(*[_check(ip) for ip in candidates])
    alive = [ip for ip, r in zip(candidates, results) if r == ip]
    globals()["_PROBE_LAST_ALIVE"] = alive
    if alive:
        logger.info(f"Steam API 出口探测: 可用 {alive} / 共 {len(candidates)}")
    else:
        logger.warning(f"Steam API 出口探测: {len(candidates)} 个候选全部不可达，回退正常 DNS")
    return alive


def _make_pinned_client(ip, timeout):
    return httpx.AsyncClient(
        transport=_PinTransport({"api.steampowered.com": ip}),
        timeout=timeout,
    )


class SteamService:
    """Steam Web API 服务"""

    def __init__(self, api_key: str):
        self.api_key = api_key

    async def _api_request(
        self, url: str, params: Optional[Dict] = None, timeout: int = 0
    ) -> Dict[str, Any]:
        """发送 Steam API 请求

        实测服务器到 api.steampowered.com 是"偶发卡死"：多数请求 1~2 秒成功，
        少数会一直挂到超时。绑定出口 IP 也不稳定（会卡 30 秒以上）。
        所以这里不赌单个出口，而是：短超时快速失败 + 多次退避重试，
        让一次抖动只损失一个短超时，而不是拖满整个长超时。
        """
        if params is None:
            params = {}
        params["key"] = self.api_key
        params["format"] = "json"

        # 单次请求的超时；重试次数与间隔从配置读取，方便线上调参
        try:
            from app.core.config import settings

            attempt_timeout = timeout or int(
                getattr(settings, "STEAM_API_TIMEOUT", 10) or 10
            )
            max_attempts = max(1, int(getattr(settings, "STEAM_API_RETRIES", 5) or 5))
        except Exception:  # noqa: BLE001
            attempt_timeout, max_attempts = timeout or 10, 5

        last_exc: Optional[Exception] = None
        for attempt in range(max_attempts):
            try:
                async with httpx.AsyncClient(timeout=attempt_timeout) as client:
                    resp = await client.get(url, params=params)
                    resp.raise_for_status()
                    return resp.json()
            except (
                httpx.TimeoutException,
                httpx.NetworkError,
                httpx.RemoteProtocolError,
            ) as exc:
                last_exc = exc
                delay = min(1.0 * (2**attempt), 8.0)
                tag = f"第 {attempt + 1}/{max_attempts} 次"
                if attempt + 1 < max_attempts:
                    logger.warning(
                        f"Steam 请求失败（{tag}，{type(exc).__name__}），"
                        f"{delay:.1f} 秒后重试"
                    )
                    await asyncio.sleep(delay)
                else:
                    logger.error(f"Steam 请求最终失败（{tag}，{type(exc).__name__}）")

        if last_exc is not None:
            raise last_exc
        raise RuntimeError("Steam 请求失败")

    async def _store_request(
        self, appid: str, timeout: int = 15
    ) -> Optional[Dict[str, Any]]:
        """发送 Steam Store API 请求（不需要 Key）

        与 _api_request 一样，对网络类异常做退避重试：服务器到 Steam 的链路
        时有间歇性超时，单个详情失败会让该游戏缺封面/简介。
        """
        url = f"{STEAM_STORE_API}/appdetails"
        params = {"appids": appid, "l": "schinese"}

        last_exc = None
        # 单次 10s 连接超时足够（实测正常 0.1~1.5s），2 次重试快速跳过抖动节点
        for attempt in range(3):
            try:
                async with httpx.AsyncClient(timeout=max(timeout, 10)) as client:
                    resp = await client.get(url, params=params)
                    resp.raise_for_status()
                    data = resp.json()
                app_data = data.get(str(appid), {})
                if not app_data.get("success"):
                    return None
                return app_data.get("data")
            except (
                httpx.TimeoutException,
                httpx.NetworkError,
                httpx.RemoteProtocolError,
            ) as exc:
                last_exc = exc
                if attempt < 2:
                    await asyncio.sleep(1 if attempt == 0 else 2)
        raise last_exc if last_exc else RuntimeError("Steam Store 请求失败")

    # ==================== 用户相关 ====================

    async def get_player_summary(self, steam_id: str) -> Optional[Dict]:
        """获取 Steam 用户基本资料"""
        try:
            url = f"{STEAM_API_BASE}/ISteamUser/GetPlayerSummaries/v2/"
            data = await self._api_request(url, {"steamids": steam_id})
            players = data.get("response", {}).get("players", [])
            return players[0] if players else None
        except Exception as e:
            logger.error(f"获取 Steam 用户资料失败: {e}")
            return None

    async def resolve_vanity_url(self, vanity_name: str) -> Optional[str]:
        """通过自定义 URL 名称解析为 64 位 Steam ID"""
        try:
            url = f"{STEAM_API_BASE}/ISteamUser/ResolveVanityURL/v1/"
            data = await self._api_request(url, {"vanityurl": vanity_name})
            response = data.get("response", {})
            if response.get("success") == 1:
                return response.get("steamid")
            return None
        except Exception as e:
            logger.error(f"解析 Steam VanityURL 失败: {e}")
            return None

    # ==================== 游戏库 ====================

    async def get_recently_played_games(
        self, steam_id: str
    ) -> List[Dict[str, Any]]:
        """获取近两周玩过的游戏（官方接口唯一带时间维度的游玩数据）"""
        data = await self._api_request(
            "https://api.steampowered.com/"
            "IPlayerService/GetRecentlyPlayedGames/v1/",
            {"steamid": steam_id},
        )
        return (data.get("response") or {}).get("games", []) or []

    async def get_current_game(self, steam_id: str) -> Optional[Dict[str, Any]]:
        """获取当前正在玩的游戏（不在玩则返回 None）"""
        summary = await self.get_player_summary(steam_id)
        if not summary:
            return None
        appid = summary.get("gameid")
        if not appid:
            return None
        return {
            "appid": str(appid),
            "name": summary.get("gameextrainfo") or "",
            "gameid": str(appid),
        }

    async def get_owned_games(
        self, steam_id: str, include_free: bool = False
    ) -> List[Dict]:
        """
        获取用户拥有的游戏

        默认排除免费游戏。Steam 官方文档：默认不包含免费游戏；
        若设置 include_played_free_games，会额外返回"玩过的免费游戏"。
        免费游戏（CS/Dota 等）人人可得，不属于个人收藏，故默认关闭。

        Returns:
            游戏列表，每个游戏包含：appid, name, playtime_forever 等字段
        """
        try:
            url = f"{STEAM_API_BASE}/IPlayerService/GetOwnedGames/v1/"
            params = {
                "steamid": steam_id,
                "include_appinfo": 1,
            }
            if include_free:
                params["include_played_free_games"] = 1
            data = await self._api_request(url, params)
            return data.get("response", {}).get("games", [])
        except Exception as e:
            logger.error(f"获取 Steam 游戏库失败: {e}")
            return []

    # ==================== 游戏详情 ====================

    async def get_game_details(self, appid: str) -> Optional[Dict]:
        """
        获取游戏详情（封面、简介、开发商、标签等）

        使用 Steam Store API，不需要 API Key。
        """
        try:
            data = await self._store_request(appid)
            if not data:
                return None

            genres = [g.get("description", "") for g in data.get("genres", [])]

            return {
                "name": data.get("name", ""),
                "description": data.get("short_description", ""),
                "header_image": data.get("header_image", ""),
                "developers": data.get("developers", []),
                "publishers": data.get("publishers", []),
                "genres": genres,
                "release_date": data.get("release_date", {}).get("date", ""),
                "type": data.get("type", ""),
                "content_descriptors": data.get("content_descriptors", {}),
            }
        except Exception as e:
            logger.warning(
                f"获取游戏详情失败 (appid={appid}): {type(e).__name__}: {e}"
            )
            return None

    async def get_games_details_batch(
        self, appids: List[str], max_concurrent: int = 3
    ) -> Dict[str, Dict]:
        """
        批量获取游戏详情

        由于 Store API 有限速，使用信号量控制并发数。
        """
        results = {}
        semaphore = asyncio.Semaphore(max_concurrent)

        async def fetch_one(appid: str):
            async with semaphore:
                details = await self.get_game_details(appid)
                if details:
                    results[appid] = details
                await asyncio.sleep(STORE_API_DELAY)

        # 必须是 Task 才能 done()/cancel()；裸 coroutine 会在这两项上报错
        tasks = [asyncio.create_task(fetch_one(aid)) for aid in appids]
        # 整体超时保护：Steam Store 在部分网络环境下持续 ConnectTimeout，
        # 若让每个游戏都跑完 3 次重试，整次导入会被拖到十几分钟。
        # 这里给批量详情一个总预算，超预算未完成的部分直接放弃（游戏仍会用 API 的标题+时长入库）。
        # 每个 appid 最坏 3 次 * 10s 连接超时，按并发数折算，再留 60s 余量
        per_appid_worst = 3 * 10.0
        waves = (len(appids) + max_concurrent - 1) // max_concurrent
        overall_budget = max(60.0, waves * per_appid_worst + 60.0)
        try:
            await asyncio.wait_for(
                asyncio.gather(*tasks, return_exceptions=True),
                timeout=overall_budget,
            )
        except (asyncio.TimeoutError, TimeoutError):
            # 取消仍在等待的请求；已拿到的结果保留
            for t in tasks:
                if not t.done():
                    t.cancel()
            logger.warning(
                f"Steam 详情批量获取超时（预算 {overall_budget:.0f}s），"
                f"已获取 {len(results)}/{len(appids)} 个，其余跳过"
            )
        return results


def create_steam_service() -> SteamService:
    """创建 Steam 服务实例（从配置中读取 API Key）"""
    from app.core.config import settings

    return SteamService(api_key=settings.STEAM_API_KEY)
