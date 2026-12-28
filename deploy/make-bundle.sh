#!/usr/bin/env bash
# WitchBlog 迁移包生成器（在「旧服务器」上以 root 运行）
#
#   sudo /srv/witchblog/deploy/make-bundle.sh
#   -> /srv/witchblog/backups/migration/witchblog-YYYYmmdd-HHMMSS.tar.gz（以及 witchblog-latest.tar.gz 软链）
#
# 包里包含：数据库导出、对象存储桶、全部配置（env / systemd / Caddy / 部署脚本）、
#           三份已构建好的发布物、后端已装好依赖的虚拟环境、以及一个一键安装脚本 install.sh。
# 新机器执行：sudo MIGRATE_BUNDLE=/path/to/bundle.tar.gz ./install.sh
set -euo pipefail

SRC_ROOT=/srv/witchblog
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT_DIR="$SRC_ROOT/backups/migration"
PKG="$OUT_DIR/witchblog-$STAMP"
mkdir -p "$OUT_DIR"
rm -rf "$PKG"
install -d -m 700 "$PKG/config" "$PKG/release"

echo "[1/6] 制作数据备份（MySQL + 对象存储 + 配置）"
BACKUP_PATH="$("$SRC_ROOT/deploy/backup.sh" | awk -F'：' '/^备份完成/{print $2}')"
[ -d "$BACKUP_PATH" ] || { echo "备份目录不存在：$BACKUP_PATH" >&2; exit 1; }

echo "[2/6] 复制备份内容（数据库 / 对象 / 环境变量 / 服务定义 / 部署脚本 / 反代配置）"
cp -a "$BACKUP_PATH/mysql.sql.gz" "$PKG/"
cp -a "$BACKUP_PATH/objects.tar.gz" "$PKG/"
cp -a "$BACKUP_PATH/manifest.txt" "$PKG/backup-manifest.txt"
[ -f "$BACKUP_PATH/config/witchblog.env" ] && cp -a "$BACKUP_PATH/config/witchblog.env" "$PKG/config/"
[ -f "$BACKUP_PATH/config/rustfs.env" ] && cp -a "$BACKUP_PATH/config/rustfs.env" "$PKG/config/"
[ -f "$BACKUP_PATH/config/rustfs.service" ] && cp -a "$BACKUP_PATH/config/rustfs.service" "$PKG/config/"
[ -f "$BACKUP_PATH/config/admin-access.json" ] && cp -a "$BACKUP_PATH/config/admin-access.json" "$PKG/config/"
cp -a "$BACKUP_PATH/config/deploy/." "$PKG/config/deploy/"

for unit in "$BACKUP_PATH"/config/*.service; do
  [ -f "$unit" ] || continue
  cp -a "$unit" "$PKG/config/"
done
# Caddy 全局配置 + ACLI 路由片段（换机时 PUBLIC_HOST 变了只需改 Caddyfile 一行）
[ -f /etc/caddy/Caddyfile ] && cp -a /etc/caddy/Caddyfile "$PKG/config/Caddyfile"
if [ -d /etc/caddy/acli.d/routes ]; then
  mkdir -p "$PKG/config/caddy-routes"
  cp -a /etc/caddy/acli.d/routes/. "$PKG/config/caddy-routes/"
fi

# 把"旧服务器的 IP / 主机名"从被迁移的配置里抹掉，换成 __PUBLIC_HOST__ 占位符。
# 否则新机器装完仍会带着旧 IP：ACME 去验证旧 IP、Caddy 站点块写死旧 IP、应用 CORS 拒绝新域名。
mask_old_host() {
  local old_host="$1" f
  [ -n "$old_host" ] || return 0
  for f in "$PKG/config/witchblog.env" "$PKG/config/Caddyfile" "$PKG"/config/*.service \
           "$PKG/config/caddy-routes/"*.caddy; do
    [ -f "$f" ] || continue
    sed -i "s#${old_host}#__PUBLIC_HOST__#g" "$f"
  done
  # 网关/前端只看 X-Forwarded-Host 与 127.0.0.1，这里再兜底删掉部署脚本里写死的旧 IP
  find "$PKG/config/deploy" -type f ! -name '*.pyc' -exec sed -i "/${old_host}/d" {} + 2>/dev/null || true
}
OLD_HOST="$(grep -E '^PUBLIC_HOST=' /etc/witchblog/witchblog.env | cut -d= -f2-)"
if [ -n "$OLD_HOST" ]; then
  mask_old_host "$OLD_HOST"
fi
# 二进制也带上，避免新机器联网下载失败（约 60 MB）
if [ -x /usr/local/bin/rustfs ]; then
  tar -czf "$PKG/config/rustfs.tar.gz" -C /usr/local/bin rustfs
fi
if command -v mc >/dev/null 2>&1; then
  tar -czf "$PKG/config/mc.tar.gz" -C "$(dirname "$(command -v mc)")" mc
fi
# 记录虚拟环境所用的 Python 小版本，install.sh 据此判断能否复用
"$SRC_ROOT/api/.venv/bin/python" -c 'import sys;print("%d.%d"%sys.version_info[:2])' \
  > "$PKG/config/venv-python-major" 2>/dev/null || echo "3.12" > "$PKG/config/venv-python-major"

echo "[3/6] 打包后端（代码 + 已装好的虚拟环境，目标机无需联网装依赖）"
tar -czf "$PKG/release/backend.tar.gz" -C "$SRC_ROOT" --exclude='.venv' --exclude='__pycache__' \
  --exclude='uploads' --exclude='logs' --exclude='.pytest_cache' backend
tar -czf "$PKG/release/api-venv.tar.gz" -C "$SRC_ROOT" api

echo "[4/6] 打包前台与后台发布物"
tar -czf "$PKG/release/web.tar.gz" -C "$SRC_ROOT" web
tar -czf "$PKG/release/admin.tar.gz" -C "$SRC_ROOT" admin

echo "[5/6] 写入版本与清单"
{
  echo "time=$(date -Is)"
  echo "database=$(grep -E '^MYSQL_DATABASE=' /etc/witchblog/witchblog.env | cut -d= -f2-)"
  echo "bucket=$(grep -E '^MINIO_BUCKET_NAME=' /etc/witchblog/witchblog.env | cut -d= -f2-)"
  echo "public_host=$(grep -E '^PUBLIC_HOST=' /etc/witchblog/witchblog.env | cut -d= -f2-)"
  echo "public_scheme=$(grep -E '^PUBLIC_SCHEME=' /etc/witchblog/witchblog.env | cut -d= -f2-)"
  echo "venv_python=$(cat "$PKG/config/venv-python-major")"
  for f in "$SRC_ROOT/backend/app/version.py" "$SRC_ROOT/web/package.json"; do
    [ -f "$f" ] && echo "# $(basename "$f") fingerprint=$(sha256sum "$f" | cut -c1-12)"
  done
  echo "backend_fingerprint=$(sha256sum "$PKG/release/backend.tar.gz" | cut -c1-12)"
  echo "web_fingerprint=$(sha256sum "$PKG/release/web.tar.gz" | cut -c1-12)"
  echo "admin_fingerprint=$(sha256sum "$PKG/release/admin.tar.gz" | cut -c1-12)"
} > "$PKG/manifest.txt"

echo "[6/6] 生成迁移包"
cp -a "$PKG/config/deploy/install.sh" "$PKG/install.sh" 2>/dev/null || true
[ -f "$PKG/install.sh" ] || { echo "缺少 install.sh" >&2; exit 1; }
chmod 755 "$PKG/install.sh"
tar -czf "$OUT_DIR/witchblog-$STAMP.tar.gz" -C "$PKG" .
chmod 600 "$OUT_DIR/witchblog-$STAMP.tar.gz"
ln -sfn "$OUT_DIR/witchblog-$STAMP.tar.gz" "$OUT_DIR/witchblog-latest.tar.gz"
sha256sum "$OUT_DIR/witchblog-$STAMP.tar.gz" | tee "$OUT_DIR/witchblog-$STAMP.tar.gz.sha256"
rm -rf "$PKG"
if [ -n "${KEEP:-}" ]; then echo "已保留备份目录 $BACKUP_PATH"; else rm -rf "$BACKUP_PATH"; fi

echo "迁移包完成：$OUT_DIR/witchblog-$STAMP.tar.gz"
echo "新机器执行：sudo MIGRATE_BUNDLE=/path/to/witchblog-$STAMP.tar.gz ./install.sh"
