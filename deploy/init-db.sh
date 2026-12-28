#!/usr/bin/env bash
# WitchBlog 数据库初始化（一次性）：用 SQLAlchemy metadata 建表，
# 绕过应用启动时按 class_registry 乱序建表导致的 FK 依赖失败。
set -euo pipefail
APP_DIR="${WITCHBLOG_API_DIR:-/srv/witchblog/backend}"
PY="${WITCHBLOG_VENV:-/srv/witchblog/backend/.venv}/bin/python"
ENV_FILE="${WITCHBLOG_ENV_FILE:-/etc/witchblog/witchblog.env}"

if [ -f "$ENV_FILE" ]; then
  set -a
  # shellcheck disable=SC1090
  . "$ENV_FILE"
  set +a
fi

PUBLIC_API_BASE="${PUBLIC_API_BASE:-${PUBLIC_SCHEME:-http}://${PUBLIC_HOST:-127.0.0.1}}"
export APP_HOME="$APP_DIR"
export ENVIRONMENT="${ENVIRONMENT:-production}"
export MYSQL_DB="${MYSQL_DB:-${MYSQL_DATABASE:?MYSQL_DATABASE missing}}"
export DATABASE_URL="${DATABASE_URL:-mysql+pymysql://${MYSQL_USER}:${MYSQL_PASSWORD}@127.0.0.1:${MYSQL_HOST_PORT:-3306}/${MYSQL_DB}?charset=utf8mb4}"
export BACKEND_CORS_ORIGINS="$("$PY" -c 'import json,os; raw=os.environ.get("CORS_ORIGINS") or os.environ["PUBLIC_API_BASE"]; items=[x.strip() for x in raw.strip().strip("[]").split(",") if x.strip()]; print(json.dumps(items))')"
export SSRF_BLOCKED_HOSTS="${SSRF_BLOCKED_HOSTS:-${PUBLIC_HOST:-127.0.0.1}}"
export BACKEND_BASE_URL="${BACKEND_BASE_URL:-$PUBLIC_API_BASE}"
export FRONTEND_BASE_URL="${FRONTEND_BASE_URL:-$PUBLIC_API_BASE}"
cd "$APP_DIR"

"$PY" - <<'PY'
import app.models  # noqa: F401  注册全部模型
from sqlalchemy import inspect
from app.core.database import engine
from app.models import Base

tables = list(Base.metadata.sorted_tables)
print("[init-db] models:", len(tables))
print("[init-db] creation order:", ", ".join(t.name for t in tables))
Base.metadata.create_all(bind=engine)
names = sorted(inspect(engine).get_table_names())
print("[init-db] tables now:", len(names))
print("[init-db] " + ", ".join(names))
PY