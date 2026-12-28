#!/bin/bash
# 以 root 身份发送一份「把改动的文件同步到线上」的清单之外，这里只做远端校验：配置/策略/进程/端口。
set -uo pipefail
echo "== config fields"
cd /srv/witchblog/backend
/srv/witchblog/backend/.venv/bin/python - <<'PY'
import os
for k in ("MINIO_ROOT_ACCESS_KEY", "MINIO_ROOT_SECRET_KEY"):
    os.environ.setdefault(k, "x")
from app.core.config import settings
print("root_ak_set:", bool(getattr(settings, "MINIO_ROOT_ACCESS_KEY", "")), "root_sk_set:", bool(getattr(settings, "MINIO_ROOT_SECRET_KEY", "")))
print("endpoint:", settings.MINIO_ENDPOINT, "bucket:", settings.MINIO_BUCKET_NAME)
PY
echo "== policy readback via root"
/srv/witchblog/backend/.venv/bin/python /srv/witchblog/deploy/set-bucket-policy.py
echo "== API health"
systemctl is-active witchblog-api
curl -s -m 5 -o /dev/null -w "site-config %{http_code}\n" http://127.0.0.1:8000/api/v1/site-config/public
echo "== nginx"
command -v nginx >/dev/null && { nginx -v 2>&1; systemctl is-active nginx; } || echo "nginx not installed"
echo "== ports"
ss -ltnp 2>/dev/null | awk 'NR==1 || /:(8000|9000|8686|8080|80|443)\b/'
