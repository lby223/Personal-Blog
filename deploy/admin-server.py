#!/usr/bin/env python3
"""WitchBlog 后台（管理端）轻量网关 / 静态服务器。

职责：
  1. 托管构建好的 Vue 管理端静态资源（SPA 路由回退到 index.html）；
  2. 在服务端注入基线安全响应头（CSP / HSTS / 防点击劫持 / 防泄露 Referrer）；
  3. 给后台增加一层可选 HTTP Basic 入口校验（纵深防御，与 /api 应用层鉴权叠加）；
  4. 把 /api/v1/* 反代到本机后端 API（127.0.0.1:8000），补充 X-Forwarded-*；
  5. 把 /file-system/* 反代到对象存储（RustFS，127.0.0.1:9000）的公开桶路径。

不使用任何第三方依赖，只用标准库；配置全部来自环境变量，便于迁移服务器。
"""

from __future__ import annotations

import base64
import hmac
import html
import json
import os
import socket
import sys
from email.utils import formatdate
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

ADMIN_PORT = int(os.getenv("ADMIN_PORT", "8080"))
BIND_HOST = os.getenv("BIND_HOST", "127.0.0.1")
API_ORIGIN = os.getenv("API_ORIGIN", "http://127.0.0.1:8000").rstrip("/")
STORAGE_ORIGIN = os.getenv("STORAGE_ORIGIN", "http://127.0.0.1:9000").rstrip("/")
STORAGE_PREFIX = os.getenv("STORAGE_PREFIX", "/file-system")
PUBLIC_BUCKET = os.getenv("PUBLIC_BUCKET", "witchcat-files")
STATIC_ROOT = Path(os.getenv("STATIC_ROOT", "/srv/witchblog/admin/dist")).resolve()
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
    "script-src 'self'; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob: http: https:; "
    "font-src 'self' data:; "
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
                headers[key] = value
            client_ip = self.headers.get("X-Real-IP") or self.client_address[0]
            forwarded_proto = self.headers.get("X-Forwarded-Proto", "https")
            forwarded_host = self.headers.get("X-Forwarded-Host") or self.headers.get(
                "Host", ""
            )
            prior = self.headers.get("X-Forwarded-For")
            headers["X-Real-IP"] = client_ip
            headers["X-Forwarded-For"] = (
                f"{prior}, {client_ip}" if prior else client_ip
            )
            headers["X-Forwarded-Proto"] = forwarded_proto
            headers["X-Forwarded-Host"] = forwarded_host
            headers.setdefault("X-Forwarded-Port", "443")
            headers.update(extra)
            return headers

        def _proxy(self, origin: str, path: str) -> None:
            target = origin + path
            try:
                body = self._read_body() if self.command not in ("GET", "HEAD") else None
            except ValueError:
                self.send_error(HTTPStatus.REQUEST_ENTITY_TOO_LARGE)
                return
            headers = self._forward_headers({})
            req = Request(target, data=body, headers=headers, method=self.command)
            try:
                with urlopen(req, timeout=UPSTREAM_TIMEOUT) as upstream:
                    self._relay(upstream.status, upstream.headers, upstream.read())
            except HTTPError as err:
                self._relay(err.code, err.headers, err.read())
            except (URLError, socket.timeout, ConnectionError) as err:
                self.log_error("upstream error %s: %s", target, err)
                self._plain(HTTPStatus.BAD_GATEWAY, "上游服务暂时不可用")

        def _relay(self, status: int, headers, body: bytes) -> None:
            self.send_response(status)
            set_cookie: list[str] = []
            for key, value in headers.items():
                lower = key.lower()
                if lower in HOP_BY_HOP or lower in ("content-length", "server", "date"):
                    continue
                if lower == "set-cookie":
                    set_cookie.append(value)
                    continue
                self.send_header(key, value)
            for cookie in set_cookie:
                if COOKIE_SECURE and "secure" not in cookie.lower():
                    cookie = cookie.rstrip() + "; Secure"
                self.send_header("Set-Cookie", cookie)
            self.send_header("Content-Length", str(len(body)))
            self._send_common_headers(False)
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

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
        def _serve_static(self, path: str) -> None:
            relative = path.lstrip("/")
            candidate = (STATIC_ROOT / relative).resolve()
            if STATIC_ROOT not in candidate.parents and candidate != STATIC_ROOT:
                self._plain(HTTPStatus.FORBIDDEN, "forbidden")
                return
            if candidate.is_dir():
                candidate = candidate / "index.html"
            if not candidate.is_file():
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
            if path.startswith("/api/"):
                self._proxy(API_ORIGIN, self.path)
                return
            if path.startswith(STORAGE_PREFIX + "/"):
                rest = path[len(STORAGE_PREFIX) :]
                self._proxy(STORAGE_ORIGIN, f"/{PUBLIC_BUCKET}{rest}{query}")
                return
            if not self._require_gate():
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
