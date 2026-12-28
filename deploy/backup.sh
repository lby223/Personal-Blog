#!/usr/bin/env bash
# WitchBlog 备份：数据库 + 对象存储 + 配置。所有路径来自环境变量，不含写死的主机名。
# 用法：backup.sh [输出目录]
set -euo pipefail

BACKUP_ROOT="${1:-${WITCHBLOG_BACKUP_ROOT:-/srv/witchblog/backups}}"
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT="$BACKUP_ROOT/$STAMP"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"

ENV_FILE="${WITCHBLOG_ENV_FILE:-/etc/witchblog/witchblog.env}"
# shellcheck disable=SC1090
set -a; . "$ENV_FILE"; set +a

: "${MYSQL_DATABASE:?MYSQL_DATABASE 未设置}"
: "${MYSQL_USER:?MYSQL_USER 未设置}"
: "${MYSQL_PASSWORD:?MYSQL_PASSWORD 未设置}"
: "${MINIO_BUCKET_NAME:?MINIO_BUCKET_NAME 未设置}"
: "${MINIO_ACCESS_KEY:?MINIO_ACCESS_KEY 未设置}"
: "${MINIO_SECRET_KEY:?MINIO_SECRET_KEY 未设置}"
MINIO_ENDPOINT="${MINIO_ENDPOINT:-127.0.0.1:9000}"

mkdir -p "$OUT"
chmod 700 "$OUT"

echo "[1/4] 导出 MySQL 数据库 $MYSQL_DATABASE"
MYSQL_PWD="$MYSQL_PASSWORD" mysqldump \
  -h 127.0.0.1 -u "$MYSQL_USER" \
  --single-transaction --quick --routines --triggers --default-character-set=utf8mb4 \
  --no-tablespaces --set-gtid-purged=OFF \
  "$MYSQL_DATABASE" | gzip -9 > "$OUT/mysql.sql.gz"
# 注：--no-tablespaces 避免普通账号缺 PROCESS 权限而失败；--set-gtid-purged=OFF 让导出可导入到任何实例。

echo "[2/4] 导出对象存储桶 $MINIO_BUCKET_NAME"
export MC_HOST_witchblog="http://${MINIO_ACCESS_KEY}:${MINIO_SECRET_KEY}@${MINIO_ENDPOINT}"
if command -v mc >/dev/null 2>&1; then
  mc mirror --overwrite --quiet "witchblog/$MINIO_BUCKET_NAME" "$OUT/objects"
  (cd "$OUT" && tar -czf objects.tar.gz objects && rm -rf objects)
else
  python3 /srv/witchblog/deploy/backup-objects.py "$OUT/objects" || {
    echo "对象存储导出失败：需要 mc 或 backup-objects.py" >&2
    exit 1
  }
  (cd "$OUT" && tar -czf objects.tar.gz objects && rm -rf objects)
fi

echo "[3/4] 导出配置与环境"
mkdir -p "$OUT/config"
cp -a /etc/witchblog/witchblog.env "$OUT/config/witchblog.env"
[ -f /etc/witchblog/rustfs.env ] && cp -a /etc/witchblog/rustfs.env "$OUT/config/rustfs.env"
[ -f /etc/witchblog/admin-access.json ] && cp -a /etc/witchblog/admin-access.json "$OUT/config/admin-access.json"
[ -d /etc/caddy/acli.d/routes ] && cp -a /etc/caddy/acli.d/routes "$OUT/config/caddy-routes"
cp -a /etc/caddy/Caddyfile "$OUT/config/Caddyfile"
for unit in witchblog-api witchblog-web witchblog-admin rustfs; do
  # 用 unit 文件本体，不要用 systemctl cat（它会拼接 drop-in 注释头，重放时会被 systemd 拒绝）
  [ -f "/etc/systemd/system/$unit.service" ] && cp -a "/etc/systemd/system/$unit.service" "$OUT/config/"
done
rsync -a --exclude='__pycache__' /srv/witchblog/deploy/ "$OUT/config/deploy/"
chmod -R go-rwx "$OUT/config"

echo "[4/4] 写入清单"
{
  echo "time=$STAMP"
  echo "database=$MYSQL_DATABASE"
  echo "bucket=$MINIO_BUCKET_NAME"
  echo "host=$(hostname)"
  echo "public_host=${PUBLIC_HOST:-unknown}"
  echo "public_scheme=${PUBLIC_SCHEME:-unknown}"
  echo "app_version=$(cat /srv/witchblog/VERSION 2>/dev/null || echo unknown)"
} > "$OUT/manifest.txt"

find "$BACKUP_ROOT" -maxdepth 1 -mindepth 1 -type d -mtime "+$KEEP_DAYS" -exec rm -rf {} + 2>/dev/null || true

echo "备份完成：$OUT"
du -sh "$OUT"
