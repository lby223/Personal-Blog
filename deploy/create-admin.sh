#!/usr/bin/env bash
# 创建/重置管理员账号：临时开启开放注册 -> 注册 -> 置 is_superuser=1 -> 关系库核对
# 前提：API 已在 127.0.0.1:${WITCHBLOG_API_PORT} 运行
set -euo pipefail
ENV_FILE="${WITCHBLOG_ENV_FILE:-/etc/witchblog/witchblog.env}"
if [ -f "$ENV_FILE" ]; then set -a; . "$ENV_FILE"; set +a; fi
MYSQL_DB="${MYSQL_DB:-${MYSQL_DATABASE:?MYSQL_DATABASE missing}}"
export MYSQL_DB
export DATABASE_URL="${DATABASE_URL:-mysql+pymysql://${MYSQL_USER}:${MYSQL_PASSWORD}@127.0.0.1:${MYSQL_HOST_PORT:-3306}/${MYSQL_DB}?charset=utf8mb4}"
PORT="${WITCHBLOG_API_PORT:-8000}"
API="http://127.0.0.1:${PORT}/api/v1"
PY="${WITCHBLOG_VENV:-/srv/witchblog/backend/.venv}/bin/python"
NAME="${1:?usage: create-admin.sh <username> <email> <password>}"
EMAIL="${2:?usage: create-admin.sh <username> <email> <password>}"
PASS="${3:?usage: create-admin.sh <username> <email> <password>}"

restore_flag() {
  rm -f /etc/witchblog/secrets.env
  systemctl reset-failed witchblog-api 2>/dev/null || true
  systemctl restart witchblog-api
}
trap restore_flag EXIT

printf 'ENABLE_OPEN_REGISTRATION=true\n' >> /etc/witchblog/witchblog.env
systemctl restart witchblog-api
for i in $(seq 1 40); do
  code=$(curl -s -o /dev/null -w '%{http_code}' -m 3 "$API/auth/login" -X POST -H 'Content-Type: application/json' -d '{}' || true)
  [ "$code" = "401" ] || [ "$code" = "422" ] || [ "$code" = "400" ] || [ "$code" = "403" ] && break
  sleep 2
done
echo "[create-admin] api ready (probe=$code)"

body=$("$PY" -c 'import json,sys; print(json.dumps({"username":sys.argv[1],"email":sys.argv[2],"password":sys.argv[3],"full_name":sys.argv[1],"is_active":True}))' "$NAME" "$EMAIL" "$PASS")
resp=$(curl -s -m 10 -X POST "$API/auth/register" -H 'Content-Type: application/json' -d "$body")
echo "[create-admin] register resp: $resp"

"$PY" - <<PY
import os
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session
url = os.environ["DATABASE_URL"]
engine = create_engine(url)
with Session(engine) as s:
    row = s.execute(text("SELECT id, username, email, is_active, is_superuser FROM users WHERE username=:u"), {"u": "$NAME"}).first()
    print("[create-admin] row:", row)
    s.execute(text("UPDATE users SET is_superuser=1, is_active=1 WHERE username=:u"), {"u": "$NAME"})
    s.commit()
    row = s.execute(text("SELECT id, username, is_active, is_superuser FROM users WHERE username=:u"), {"u": "$NAME"}).first()
    print("[create-admin] after:", row)
    s.commit()
PY