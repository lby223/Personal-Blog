#!/usr/bin/env bash
set -euo pipefail
APP_DIR="${WITCHBLOG_API_DIR:-/srv/witchblog/backend}"
VENV="${WITCHBLOG_VENV:-/srv/witchblog/backend/.venv}"
PY="$VENV/bin/python"
ENV_FILE="${WITCHBLOG_ENV_FILE:-/etc/witchblog/witchblog.env}"
PUBLIC_SCHEME="${PUBLIC_SCHEME:-http}"
PUBLIC_HOST="${PUBLIC_HOST:-127.0.0.1}"
PUBLIC_API_BASE="${PUBLIC_API_BASE:-$PUBLIC_SCHEME://$PUBLIC_HOST}"
DB_PORT="${MYSQL_HOST_PORT:-3306}"
export APP_HOME="$APP_DIR"
export ENVIRONMENT="${ENVIRONMENT:-production}"
export DEBUG="${DEBUG:-False}"
export HOST="${API_BIND_HOST:-127.0.0.1}"
export PORT="${WITCHBLOG_API_PORT:-8000}"
export MYSQL_DB="${MYSQL_DB:-${MYSQL_DATABASE:?MYSQL_DATABASE missing}}"
export DATABASE_URL="${DATABASE_URL:-mysql+pymysql://${MYSQL_USER}:${MYSQL_PASSWORD}@127.0.0.1:${DB_PORT}/${MYSQL_DB}?charset=utf8mb4}"
export REDIS_URL="${REDIS_URL:-redis://:${REDIS_PASSWORD:-}@127.0.0.1:6379/0}"
export MINIO_ENDPOINT="${MINIO_ENDPOINT:-127.0.0.1:9000}"
export MINIO_BUCKET_NAME="${MINIO_BUCKET_NAME:-witchblog}"
export MINIO_SECURE="${MINIO_SECURE:-False}"
export BACKEND_BASE_URL="${BACKEND_BASE_URL:-$PUBLIC_API_BASE}"
export FRONTEND_BASE_URL="${FRONTEND_BASE_URL:-$PUBLIC_API_BASE}"
if [ -n "${BACKEND_CORS_ORIGINS:-}" ]; then
  export BACKEND_CORS_ORIGINS="$("$PY" -c 'import json,sys; v=json.loads(sys.argv[1]); print(json.dumps(v))' "$BACKEND_CORS_ORIGINS")"
elif [ -n "${CORS_ORIGINS:-}" ]; then
  export BACKEND_CORS_ORIGINS="$("$PY" -c 'import json,sys,re; raw=sys.argv[1].strip(); items=[x.strip().strip("\"") for x in raw.strip("[]").split(",") if x.strip()]; print(json.dumps(items))' "$CORS_ORIGINS")"
else
  export BACKEND_CORS_ORIGINS="$("$PY" -c 'import json,sys; print(json.dumps([sys.argv[1]]))' "$PUBLIC_API_BASE")"
fi
export SSRF_BLOCKED_HOSTS="${SSRF_BLOCKED_HOSTS:-$PUBLIC_HOST}"
export MAX_UPLOAD_SIZE="${MAX_UPLOAD_SIZE:-20971520}"
export API_V1_STR="${API_V1_STR:-/api/v1}"
export TZ="${TZ:-Asia/Shanghai}"
export SCHEDULER_TIMEZONE="${SCHEDULER_TIMEZONE:-Asia/Shanghai}"
export LOG_LEVEL="${LOG_LEVEL:-INFO}"
export LOG_FILE="${LOG_FILE:-logs/app.log}"
cd "$APP_DIR"
mkdir -p logs uploads
echo "[run-api] effective config check"
"$PY" - <<'PY'
import app.core.config as c
s = c.settings
print("ENV:", s.ENVIRONMENT, "| DEBUG:", s.DEBUG)
print("DB:", s.DATABASE_URL.split("@")[-1])
print("REDIS:", s.REDIS_URL.split("@")[-1])
print("CORS:", s.BACKEND_CORS_ORIGINS)
print("MINIO:", s.MINIO_ENDPOINT, s.MINIO_BUCKET_NAME, "key set:", bool(s.MINIO_ACCESS_KEY), "secure:", s.MINIO_SECURE)
print("SECRET set:", bool(s.SECRET_KEY), "| REVALIDATE set:", bool(s.FRONTEND_REVALIDATE_SECRET))
print("FRONTEND:", s.FRONTEND_BASE_URL, "| BACKEND:", s.BACKEND_BASE_URL)
PY
exec "$PY" -m uvicorn main:app --host "$HOST" --port "$PORT" --proxy-headers --forwarded-allow-ips 127.0.0.1 --workers "${API_WORKERS:-1}" --log-level "$(echo "$LOG_LEVEL" | tr '[:upper:]' '[:lower:]')"
