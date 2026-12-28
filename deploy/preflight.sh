#!/usr/bin/env bash
# WitchBlog 环境检查：确认运行前配置齐全、各服务健康，并且没有任何写死的地址。
# 用法：/srv/witchblog/deploy/preflight.sh [env-file]
# 退出码：0 = 通过；1 = 存在 FAIL 项。
set -uo pipefail

ENV_FILE="${1:-/etc/witchblog/witchblog.env}"
FAIL=0

say()  { printf '%s\n' "$*"; }
ok()   { say "  [OK]   $*"; }
bad()  { say "  [FAIL] $*"; FAIL=1; }
warn() { say "  [WARN] $*"; }

say "== WitchBlog preflight =="
say "env file: $ENV_FILE"
[ -r "$ENV_FILE" ] && ok "环境文件可读" || bad "环境文件不可读"

# shellcheck disable=SC1090
set -a; . "$ENV_FILE" 2>/dev/null; set +a

need() {
  if [ -n "${!1:-}" ]; then ok "$1 已设置"; else bad "$1 未设置"; fi
}
commands() {
  if command -v "$2" >/dev/null 2>&1; then ok "$1 可用: $2"; else bad "$1 缺失: $2"; fi
}
svc() {
  if systemctl is-active --quiet "$1"; then ok "服务运行中: $1"; else bad "服务未运行: $1"; fi
}

say "-- 基础命令"
commands Node.js node
commands Python3 python3
commands Caddy caddy
commands MySQL mysql
commands "mysqldump" mysqldump
commands Redis redis-cli
commands curl curl

say "-- 关键环境变量"
for v in MYSQL_DATABASE MYSQL_USER MYSQL_PASSWORD SECRET_KEY MINIO_ACCESS_KEY MINIO_SECRET_KEY \
         MINIO_BUCKET_NAME MINIO_ENDPOINT PUBLIC_HOST PUBLIC_SCHEME \
         WITCHBLOG_API_PORT WITCHBLOG_WEB_PORT WITCHBLOG_ADMIN_PORT FRONTEND_REVALIDATE_SECRET; do
  need "$v"
done

say "-- 系统服务"
svc mysql
svc redis-server
svc rustfs.service
svc witchblog-api.service
svc witchblog-web.service
svc witchblog-admin.service
svc caddy

say "-- 本机端口监听"
for port in "${WITCHBLOG_API_PORT:-8000}" "${WITCHBLOG_WEB_PORT:-8686}" "${WITCHBLOG_ADMIN_PORT:-8080}" 9000; do
  if ss -ltn "sport = :$port" | grep -q LISTEN; then ok "端口 $port 正在监听"; else bad "端口 $port 未监听"; fi
done

say "-- 依赖服务连通性"
if REDISCLI_AUTH="${REDIS_PASSWORD:-}" redis-cli ping 2>/dev/null | grep -q PONG; then
  ok "Redis 连通"
else
  bad "Redis 不通（检查 REDIS_PASSWORD 与 redis-server 配置）"
fi
if MYSQL_PWD="${MYSQL_PASSWORD:-}" mysql -h 127.0.0.1 -u "${MYSQL_USER:-witchblog}" \
     -e 'SELECT 1' "${MYSQL_DATABASE:-witchblog}" >/dev/null 2>&1; then
  ok "MySQL 连通"
else
  bad "MySQL 不通（检查账号/库/密码）"
fi

say "-- 健康检查"
if curl -fsS -m 5 "http://127.0.0.1:${WITCHBLOG_API_PORT:-8000}/health" >/dev/null 2>&1 ||
   curl -fsS -m 5 "http://127.0.0.1:${WITCHBLOG_API_PORT:-8000}/api/health" >/dev/null 2>&1; then
  ok "后端 API 健康检查通过"
else
  warn "后端 API 健康检查未通过（若接口路径不同可忽略）"
fi
if curl -fsS -m 5 "http://127.0.0.1:${WITCHBLOG_ADMIN_PORT:-8080}/healthz" >/dev/null 2>&1; then
  ok "网关 /healthz 通过"
else
  bad "网关 /healthz 失败"
fi
if curl -fsS -m 5 -H "Host: ${PUBLIC_HOST:-127.0.0.1}" \
     "http://127.0.0.1:${WITCHBLOG_WEB_PORT:-8686}/api/rss" >/dev/null 2>&1; then
  ok "前台 Next.js 可访问"
else
  bad "前台 Next.js 不可达"
fi
if curl -fsS -m 5 -H "Host: ${PUBLIC_HOST:-127.0.0.1}" \
     "http://127.0.0.1:${WITCHBLOG_ADMIN_PORT:-8080}/admin/api/v1/site-config/public" >/dev/null 2>&1; then
  ok "网关 -> 后端 API 链路通"
else
  bad "网关 -> 后端 API 链路失败"
fi

say "-- 对外地址一致性（迁移换机后最容易出错的地方）"
case "${PUBLIC_HOST:-}" in
  localhost|127.0.0.1|"") warn "PUBLIC_HOST=$PUBLIC_HOST 只适合本机调试" ;;
  *) ok "PUBLIC_HOST=$PUBLIC_HOST" ;;
esac
if grep -rq --include='*.caddy' --include='Caddyfile' "https://${PUBLIC_HOST:-__none__}" /etc/caddy 2>/dev/null; then
  ok "Caddy 已按 PUBLIC_HOST=${PUBLIC_HOST} 配置"
else
  warn "Caddy 配置里没找到 ${PUBLIC_HOST}（如果换了 IP/域名，需同步改 /etc/caddy/Caddyfile）"
fi
case "${CORS_ORIGINS:-}" in
  *"${PUBLIC_HOST:-__none__}"*) ok "CORS_ORIGINS 包含 PUBLIC_HOST" ;;
  "") warn "CORS_ORIGINS 为空（同源部署通常没问题）" ;;
  *) warn "CORS_ORIGINS 未包含 PUBLIC_HOST：$CORS_ORIGINS" ;;
esac
if [ -n "${SECRET_KEY:-}" ] && [ "${#SECRET_KEY}" -lt 32 ]; then bad "SECRET_KEY 太短（建议 64 位随机串）"; fi

say "-- 目录与权限"
for d in /srv/witchblog/backend /srv/witchblog/frontend /srv/witchblog/frontend-dist /srv/witchblog/admin /srv/witchblog/deploy /srv/witchblog/backups; do
  [ -d "$d" ] && ok "目录存在: $d" || bad "目录缺失: $d"
done
[ -x /srv/witchblog/backend/.venv/bin/python ] && ok "后端虚拟环境存在" || bad "后端虚拟环境缺失: /srv/witchblog/backend/.venv"
if [ -f /etc/witchblog/admin-access.json ]; then
  ok "后台入口口令文件: $(stat -c '%a %U:%G' /etc/witchblog/admin-access.json)"
else
  warn "后台入口口令文件缺失（后台将无法通过网关鉴权，可运行 create-admin.sh）"
fi
if [ -f /etc/witchblog/witchblog.env ]; then
  perm=$(stat -c '%a' /etc/witchblog/witchblog.env)
  # 640 root:witchblog 也安全：systemd 以 root 读取后按 EnvironmentFile 注入。
  case "$perm" in
    600|640) ok "环境文件权限 $perm" ;;
    *) warn "环境文件权限为 $perm（建议 600 或 640）" ;;
  esac
fi

say "-- 备份"
if ls -1 /srv/witchblog/backups/*/manifest.txt >/dev/null 2>&1; then
  latest=$(ls -1dt /srv/witchblog/backups/*/ 2>/dev/null | head -1)
  ok "最近一次备份: $latest"
else
  warn "还没有任何备份（建议先跑 /srv/witchblog/deploy/backup.sh）"
fi

say ""
if [ "$FAIL" -eq 0 ]; then say "结果：通过"; else say "结果：存在 FAIL 项，请修复后再部署"; fi
exit "$FAIL"
