#!/usr/bin/env python3
"""WitchBlog 统一入口网关（前台 / 后台均由 Caddy 转到本服务）。

职责：
  0. 把公开前台（/、/zh/... 等）反代到 Next.js（127.0.0.1:WEB_PORT），
     并补齐 X-Forwarded-Host / X-Forwarded-Proto，避免 Next 生成 localhost 跳转；
  1. 托管构建好的管理端静态资源（SPA 路由回退到 index.html）；
  2. 在服务端注入基线安全响应头（CSP / HSTS / 防点击劫持 / 防泄露 Referrer）；
  3. 给后台增加一层可选 HTTP Basic 入口校验（纵深防御，与 /api 应用层鉴权叠加）；
  4. 把 /api/v1/* 反代到本机后端 API（127.0.0.1:8000），补充 X-Forwarded-*；
  5. 把 /file-system/* 反代到对象存储（RustFS，127.0.0.1:9000）的公开桶路径。

不使用任何第三方依赖，只用标准库；配置全部来自环境变量，便于迁移服务器。
"""

from __future__ import annotations

import base64
import http.client
import hmac
import html
import json
import os
import socket
import sys
import time
from email.utils import formatdate
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

ADMIN_PORT = int(os.getenv("GATEWAY_PORT", os.getenv("ADMIN_PORT", "8080")))
BIND_HOST = os.getenv("BIND_HOST", "127.0.0.1")
API_ORIGIN = os.getenv("API_ORIGIN", "http://127.0.0.1:8000").rstrip("/")
WEB_ORIGIN = os.getenv("WEB_ORIGIN", "http://127.0.0.1:8686").rstrip("/")
DEFAULT_LOCALE = os.getenv("DEFAULT_LOCALE", "zh")
LOCALES = tuple(
    code.strip()
    for code in os.getenv("LOCALES", "zh,ja,en,ko").split(",")
    if code.strip()
)
DEFAULT_LOCALE = os.getenv("DEFAULT_LOCALE", "zh")
STORAGE_ORIGIN = os.getenv("STORAGE_ORIGIN", "http://127.0.0.1:9000").rstrip("/")
STORAGE_PREFIX = os.getenv("STORAGE_PREFIX", "/file-system")
PUBLIC_BUCKET = os.getenv("PUBLIC_BUCKET", "witchcat-files")
STATIC_ROOT = Path(os.getenv("STATIC_ROOT", "/srv/witchblog/admin/dist")).resolve()
# 前台构建产物里的 public 目录（/assets、/favicon 等）。Next standalone 不托管 public，
# 由本网关直接发文件，省掉到 Next 的一次往返。
PUBLIC_ROOT = Path(os.getenv("PUBLIC_ROOT", "/srv/witchblog/frontend-dist/public")).resolve() if os.getenv("PUBLIC_ROOT") else None
ADMIN_PASS_FILE = os.getenv("ADMIN_PASS_FILE", "/etc/witchblog/admin-access.json")
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "0") == "1"
UPSTREAM_TIMEOUT = float(os.getenv("UPSTREAM_TIMEOUT", "120"))

# 与前端/后端同源：静态资源直接 'self'；接口与图片走本机反代，也属于同源。
CSP = (
    "default-src 'self'; "
    "base-uri 'self'; "
    "object-src 'none'; "
    "frame-ancestors 'none'; "
    "form-action 'self'; "
    # 后台 Vite 的 index.html 带一段防止主题闪烁的内联脚本，必须放行（不使用 eval）
    "script-src 'self' 'unsafe-inline'; "
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
    "img-src 'self' data: blob: http: https:; "
    "font-src 'self' data: https://fonts.gstatic.com; "
    "media-src 'self' http: https: blob:; "
    "connect-src 'self'; "
    "worker-src 'self' blob:"
)

HOP_BY_HOP = {
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailers",
    "transfer-encoding",
    "upgrade",
}

MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".ico": "image/x-icon",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
    ".txt": "text/plain; charset=utf-8",
    ".map": "application/json; charset=utf-8",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".mp3": "audio/mpeg",
}


def load_gate() -> tuple[str, str] | None:
    """读取后台入口口令（Basic Auth）；文件不存在表示不启用这道闸。"""
    try:
        data = json.loads(Path(ADMIN_PASS_FILE).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    user = str(data.get("username") or "")
    password = str(data.get("password") or "")
    if not user or not password:
        return None
    return user, password


def build_handler(gate: tuple[str, str] | None):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        server_version = "witchblog-admin"
        sys_version = ""

        # ---------- 基础设施 ----------
        def log_message(self, fmt: str, *args) -> None:  # 输出到 journald
            sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

        def version_string(self) -> str:
            return self.server_version

        def _send_common_headers(self, is_html: bool) -> None:
            """后台静态资源的安全头：CSP 必须在前端自身响应头之后下发，
            同一头部出现多次时浏览器只会执行更严格的那一条，会被裁成空。"""
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header(
                "Permissions-Policy",
                "camera=(), microphone=(), geolocation=()",
            )
            self.send_header("Cross-Origin-Opener-Policy", "same-origin")
            self.send_header("Cross-Origin-Resource-Policy", "same-site")
            self.send_header("Content-Security-Policy", CSP)
            if COOKIE_SECURE:
                self.send_header(
                    "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
                )

        def _gate_ok(self) -> bool:
            if gate is None:
                return True
            header = self.headers.get("Authorization", "")
            if not header.startswith("Basic "):
                return False
            try:
                raw = base64.b64decode(header[6:]).decode("utf-8", "replace")
            except (ValueError, TypeError):
                return False
            user, _, password = raw.partition(":")
            ok_user = hmac.compare_digest(user.encode(), gate[0].encode())
            ok_pass = hmac.compare_digest(password.encode(), gate[1].encode())
            return ok_user and ok_pass

        def _require_gate(self) -> bool:
            if self._gate_ok():
                return True
            body = (
                "<!doctype html><meta charset=utf-8><title>需要访问口令</title>"
                "<body style=\"font-family:system-ui;padding:3rem;color:#333\">"
                "<h1 style=\"font-size:1.25rem\">后台需要访问口令</h1>"
                "<p>请在弹出的登录框中输入管理员访问口令后再继续。</p>"
            ).encode("utf-8")
            self.send_response(HTTPStatus.UNAUTHORIZED)
            self.send_header("WWW-Authenticate", 'Basic realm="WitchBlog Admin", charset="UTF-8"')
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self._send_common_headers(True)
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)
            return False

        def _read_body(self, limit: int = 200 * 1024 * 1024) -> bytes:
            length = int(self.headers.get("Content-Length") or 0)
            if length <= 0:
                # 兼容 chunked 请求体
                if (self.headers.get("Transfer-Encoding") or "").lower() == "chunked":
                    return self._read_chunked(limit)
                return b""
            if length > limit:
                raise ValueError("request body too large")
            return self.rfile.read(length)

        def _read_chunked(self, limit: int) -> bytes:
            chunks = []
            total = 0
            while True:
                line = self.rfile.readline(65536).strip()
                if not line:
                    break
                size = int(line.split(b";")[0], 16)
                if size == 0:
                    self.rfile.readline(65536)  # 末尾 CRLF
                    break
                total += size
                if total > limit:
                    raise ValueError("request body too large")
                chunks.append(self.rfile.read(size))
                self.rfile.read(2)
            return b"".join(chunks)

        def _forward_headers(self, extra: dict[str, str]) -> dict[str, str]:
            headers: dict[str, str] = {}
            for key, value in self.headers.items():
                lower = key.lower()
                if lower in HOP_BY_HOP or lower in ("host", "content-length"):
                    continue
                # 已由本网关统一重写，避免重复/伪造
                if lower in (
                    "x-forwarded-for",
                    "x-forwarded-proto",
                    "x-forwarded-host",
                    "x-forwarded-port",
                    "x-real-ip",
                ):
                    continue
                headers[key] = value
            client_ip = self.headers.get("X-Real-IP") or self.client_address[0]
            forwarded_proto = (
                self.headers.get("X-Forwarded-Proto")
                or os.getenv("DEFAULT_FORWARDED_PROTO", "https")
            )
            forwarded_host = (
                os.getenv("PUBLIC_HOST", "")
                or self.headers.get("X-Forwarded-Host")
                or self.headers.get("Host", "")
            )
            headers["X-Real-IP"] = client_ip
            headers["X-Forwarded-For"] = client_ip
            headers["X-Forwarded-Proto"] = forwarded_proto
            headers["X-Forwarded-Host"] = forwarded_host
            headers["X-Forwarded-Port"] = "443" if forwarded_proto == "https" else "80"
            headers.update(extra)
            return headers

        def _proxy(self, origin: str, path: str, public_web: bool = False) -> None:
            """转发到本机上游。用 http.client 直连：urllib 会读系统代理环境变量，
            且会在跟随重定向后把上游的 307/308 原样吞掉，导致 /api 等路由异常。"""
            base = urlsplit(origin)
            host = base.hostname or "127.0.0.1"
            port = base.port or (443 if base.scheme == "https" else 80)
            target_path = (base.path or "") + path
            try:
                body = self._read_body() if self.command not in ("GET", "HEAD") else None
            except ValueError:
                self.send_error(HTTPStatus.REQUEST_ENTITY_TOO_LARGE)
                return
            headers = self._forward_headers({})
            headers["Host"] = base.netloc
            try:
                conn_cls = (
                    http.client.HTTPSConnection
                    if base.scheme == "https"
                    else http.client.HTTPConnection
                )
                conn = conn_cls(host, port, timeout=UPSTREAM_TIMEOUT)
                try:
                    conn.request(self.command, target_path, body=body, headers=headers)
                    upstream = conn.getresponse()
                    chunks: list[bytes] = []
                    while True:
                        chunk = upstream.read(65536)
                        if not chunk:
                            break
                        chunks.append(chunk)
                    self._relay(
                        upstream.status,
                        upstream.getheaders(),
                        b"".join(chunks),
                        public_web,
                        req_proto=self.request_version,
                    )
                finally:
                    conn.close()
            except (OSError, http.client.HTTPException) as err:
                self.log_error("upstream error %s%s: %s", origin, target_path, err)
                self._plain(HTTPStatus.BAD_GATEWAY, "上游服务暂时不可用")

        def _relay(
            self,
            status: int,
            headers,
            body: bytes,
            public_web: bool = False,
            req_proto: str | None = None,
        ) -> None:
            self.send_response(status)
            set_cookie: list[str] = []
            web_target = False
            items = headers.items() if hasattr(headers, "items") else headers
            for key, value in items:
                lower = key.lower()
                if lower in HOP_BY_HOP or lower in ("content-length", "server", "date"):
                    continue
                if lower == "set-cookie":
                    set_cookie.append(value)
                    continue
                # 前台（Next.js）的页面：保留其自身的 CSP（含内联水合脚本的哈希）；
                # 不能用后台 SPA 的严格 CSP 覆盖，否则页面水合脚本全部被拦、整页空白。
                # 非页面资源（API/图片等）仍走下方 web_target 逻辑。
                if lower == "location":
                    value = self._rewrite_location(value)
                    web_target = True
                if public_web and lower == "content-security-policy":
                    web_target = True
                if web_target and lower in (
                    "content-security-policy",
                    "content-security-policy-report-only",
                ):
                    # 前台页面已自带 CSP，再叠加一条会被裁成空（见 _send_common_headers）
                    continue
                self.send_header(key, value)
            if not web_target:
                for cookie in set_cookie:
                    if COOKIE_SECURE and "secure" not in cookie.lower():
                        cookie = cookie.rstrip() + "; Secure"
                    self.send_header("Set-Cookie", cookie)
            self.send_header("Content-Length", str(len(body)))
            # Python 的 BaseHTTPRequestHandler 按 HTTP/1.0 回写，且不发 Connection 头，
            # 中间反代（Caddy）会按短连接处理：对 HTTP/2 客户端表现为"响应体被丢、200 但 0 字节"。
            # 这里显式回 Connection: close，让上游的语义与真实一致。
            self.send_header("Connection", "close")
            self.close_connection = True
            if not web_target:
                self._send_common_headers(False)
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        def _rewrite_location(self, value: str) -> str:
            """把上游指向内部地址的绝对跳转改写为对外地址（迁移换机后无需改代码）。"""
            try:
                parsed = urlsplit(value)
            except ValueError:
                return value
            if not parsed.scheme or not parsed.netloc:
                return value
            internal_hosts = {
                urlsplit(WEB_ORIGIN).netloc,
                urlsplit(API_ORIGIN).netloc,
            }
            host_header = parsed.netloc
            is_internal = (
                host_header in internal_hosts
                or host_header.startswith("localhost")
                or host_header.startswith("127.0.0.1")
                or host_header.startswith("[::1]")
            )
            if not is_internal:
                return value
            scheme = self.headers.get("X-Forwarded-Proto") or os.getenv(
                "DEFAULT_FORWARDED_PROTO", "https"
            )
            host = (
                os.getenv("PUBLIC_HOST", "")
                or self.headers.get("X-Forwarded-Host")
                or self.headers.get("Host", "")
            )
            rebuilt = f"{scheme}://{host}{parsed.path}"
            if parsed.query:
                rebuilt += "?" + parsed.query
            return rebuilt

        def _plain(self, status: int, message: str) -> None:
            body = message.encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self._send_common_headers(False)
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        # ---------- 静态资源 ----------
        def _serve_static(self, path: str, root: Path | None = None) -> None:
            """root 默认后台静态目录；前台 public 资源传 PUBLIC_ROOT。"""
            base_root = root or STATIC_ROOT
            relative = path.lstrip("/")
            candidate = (base_root / relative).resolve()
            if base_root not in candidate.parents and candidate != base_root:
                self._plain(HTTPStatus.FORBIDDEN, "forbidden")
                return
            if candidate.is_dir():
                candidate = candidate / "index.html"
            if not candidate.is_file():
                if root is not None:
                    # public 资源只做精确匹配，不做 SPA 回退
                    self._plain(HTTPStatus.NOT_FOUND, "not found")
                    return
                # SPA 路由回退：前端自己处理 404
                candidate = STATIC_ROOT / "index.html"
            if not candidate.is_file():
                self._plain(HTTPStatus.NOT_FOUND, "not found")
                return
            suffix = candidate.suffix.lower()
            is_html = suffix == ".html"
            data = candidate.read_bytes()
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", MIME_TYPES.get(suffix, "application/octet-stream"))
            self.send_header("Content-Length", str(len(data)))
            if is_html:
                self.send_header("Cache-Control", "no-cache")
            else:
                hashed = "/assets/" in path
                self.send_header(
                    "Cache-Control",
                    "public, max-age=31536000, immutable" if hashed else "public, max-age=86400",
                )
            self.send_header("Last-Modified", formatdate(candidate.stat().st_mtime, usegmt=True))
            self._send_common_headers(is_html)
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(data)

        # ---------- 路由 ----------
        def do_GET(self) -> None:  # noqa: N802
            self._dispatch()

        def do_HEAD(self) -> None:  # noqa: N802
            self._dispatch()

        def do_POST(self) -> None:  # noqa: N802
            self._dispatch()

        def do_PUT(self) -> None:  # noqa: N802
            self._dispatch()

        def do_PATCH(self) -> None:  # noqa: N802
            self._dispatch()

        def do_DELETE(self) -> None:  # noqa: N802
            self._dispatch()

        def do_OPTIONS(self) -> None:  # noqa: N802
            self._dispatch()

        def _dispatch(self) -> None:
            parts = urlsplit(self.path)
            path = parts.path
            query = f"?{parts.query}" if parts.query else ""
            if path in ("/healthz", "/api/admin-health"):
                self._plain(HTTPStatus.OK, "ok")
                return
            # RSS：源站只有 /rss/feed（多语言之外）与 /api/rss 两条真实路由，
            # 前端头部写死的是 /rss/feed，这里统一收口，任何一个入口都能订阅。
            if path in ("/rss", "/rss/", "/rss/feed", "/rss/feed/", "/api/rss", "/api/rss/"):
                self._proxy(WEB_ORIGIN, f"/api/rss{query}")
                return
            if path == "/api/v1/rss":
                self._proxy(API_ORIGIN, f"/api/v1/rss{query}")
                return
            # 前台 App Router 自带的 API 路由（/api/music、/api/site-config/*、/api/posts 等）
            # 必须回到 Next；只有后端 API 前缀 /api/v1 才转给 FastAPI。
            if path.startswith("/api/v1"):
                self._proxy(API_ORIGIN, self.path)
                return
            if path.startswith("/api/"):
                self._proxy(WEB_ORIGIN, self.path, public_web=True)
                return
            if path.startswith(STORAGE_PREFIX + "/"):
                rest = path[len(STORAGE_PREFIX) :]
                self._proxy(STORAGE_ORIGIN, f"/{PUBLIC_BUCKET}{rest}{query}")
                return
            # 形如 /zh/admin… 的本地化后台地址统一收口到 /admin…
            segments = path.lstrip("/").split("/", 1)
            if segments and segments[0] in LOCALES and len(segments) > 1 and segments[1].startswith("admin"):
                rest = segments[1]
                self.send_response(HTTPStatus.PERMANENT_REDIRECT)
                self.send_header("Location", f"/{rest}{query}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            # 管理端构建产物把 JS/CSS 放在站点根 /vite.svg、/assets/admin-*；
            # 前台 public 资源在 /assets/<其他>/、/favicon/、/images/ 等。
            # 这些路径 Next 都不托管，直接由本网关发文件。
            admin_asset = path == "/vite.svg" or (path.startswith("/assets/") and path.rsplit("/", 1)[-1].startswith("index-"))
            if PUBLIC_ROOT is not None and not admin_asset and (
                path.startswith("/assets/")
                or path.startswith("/favicon/")
                or path.startswith("/images/")
                or path.startswith("/anime/")
                or path.startswith("/home/")
                or path.startswith("/mobile-banner/")
                or path.startswith("/support/")
            ):
                if self.command not in ("GET", "HEAD"):
                    self._plain(HTTPStatus.METHOD_NOT_ALLOWED, "method not allowed")
                    return
                self._serve_static(path, PUBLIC_ROOT)
                return
            if admin_asset:
                if not self._require_gate():
                    return
                if self.command not in ("GET", "HEAD"):
                    self._plain(HTTPStatus.METHOD_NOT_ALLOWED, "method not allowed")
                    return
                self._serve_static(path)
                return
            if not path.startswith("/admin"):
                # 首页统一 308 到默认语言，避免多次跳转
                if path == "/":
                    self.send_response(HTTPStatus.PERMANENT_REDIRECT)
                    self.send_header("Location", f"/{DEFAULT_LOCALE}{query}")
                    self.send_header("Content-Length", "0")
                    self.send_header("Cache-Control", "public, max-age=3600")
                    self.end_headers()
                    return
                self._proxy(WEB_ORIGIN, self.path, public_web=True)
                return
            # 只守后台静态入口；同前缀下的 /api/* 属于应用层 JWT 鉴权，保持原样透传。
            if not path.startswith("/admin/api/") and not self._require_gate():
                return
            if self.command not in ("GET", "HEAD"):
                self._plain(HTTPStatus.METHOD_NOT_ALLOWED, "method not allowed")
                return
            self._serve_static(path)

    return Handler


def main() -> None:
    if not (STATIC_ROOT / "index.html").is_file():
        sys.stderr.write(
            f"[admin] 警告：{STATIC_ROOT}/index.html 不存在，静态页面将返回 404\n"
        )
    if PUBLIC_ROOT is not None and not PUBLIC_ROOT.is_dir():
        sys.stderr.write(f"[public] 警告：PUBLIC_ROOT={PUBLIC_ROOT} 不存在，前台静态资源将回落到 Next\n")
    gate = load_gate()
    handler = build_handler(gate)
    server = ThreadingHTTPServer((BIND_HOST, ADMIN_PORT), handler)
    server.daemon_threads = True
    sys.stderr.write(
        "[admin] listening on %s:%s gate=%s static=%s\n"
        % (BIND_HOST, ADMIN_PORT, "on" if gate else "off", STATIC_ROOT)
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
