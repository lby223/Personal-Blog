#!/usr/bin/env bash
# WitchBlog 一键部署 / 迁移：在任意一台全新 Ubuntu 22.04 / 24.04 上恢复整套站点。
#
# 用法：
#   sudo MIGRATE_BUNDLE=/path/to/witchblog-YYYYmmdd-HHMMSS.tar.gz ./install.sh
#   或先解包，然后在包目录里执行：sudo ./install.sh
#
# 当"首次部署"脚本也可以：
#   sudo MIGRATE_BUNDLE=/path/to/bundle.tar.gz PUBLIC_HOST=new.example.com ./install.sh
#   （PUBLIC_HOST 是唯一需要随新服务器变化的东西，其余全部来自 witchblog.env）
#
# 设计原则（对应「一年后换服务器不受影响」的需求）：
#   1. 脚本与代码里不含任何 IP / 域名 / 密码；可变值全部在 /etc/witchblog/witchblog.env，
#      对外地址在 /etc/caddy/Caddyfile 的站点块；
#   2. 数据只有三样：MySQL 库、对象存储桶、/etc/witchblog 配置目录，全部随包迁移；
#   3. 迁移包带的是"已构建好"的发布物和虚拟环境，新机器不依赖 npm / pip 联网；
#   4. 后端虚拟环境使用独立解释器 /opt/witchblog-py/bin/python3.12，
#      与系统 python3 隔离 —— 24.04 上两者同为 3.12，可直接复用，无需重装依赖。
set -euo pipefail

log() { printf '\033[1;36m[install]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[install][WARN]\033[0m %s\n' "$*" >&2; }
die() { printf '\033[1;31m[install][ERROR]\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "请用 root 或 sudo 运行"

BUNDLE="${MIGRATE_BUNDLE:-}"
WORK=""
cleanup() { [ -n "$WORK" ] && rm -rf "$WORK"; }
trap cleanup EXIT

if [ -n "$BUNDLE" ]; then
  [ -f "$BUNDLE" ] || die "找不到迁移包：$BUNDLE"
  WORK="$(mktemp -d)"
  log "解包迁移包 $BUNDLE"
  tar -xzf "$BUNDLE" -C "$WORK"
  SRC="$(find "$WORK" -maxdepth 2 -name manifest.txt -printf '%h\n' | head -1)"
  [ -n "$SRC" ] || die "迁移包结构不正确（缺少 manifest.txt）"
else
  SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  [ -f "$SRC/manifest.txt" ] || die "请在迁移包解压目录内执行，或用 MIGRATE_BUNDLE 指定包路径"
fi
log "清单："; sed 's/^/    /' "$SRC/manifest.txt"

OS_CODENAME="$(. /etc/os-release && echo "${VERSION_CODENAME:-}")"
[ -n "$OS_CODENAME" ] || die "无法识别系统版本"
case "$OS_CODENAME" in
  jammy) SYSPY=3.10 ;;
  noble) SYSPY=3.12 ;;
  *) warn "未在 Ubuntu $OS_CODENAME 上验证过，继续尝试"; SYSPY=3.12 ;;
esac
VENV_PY_MAJOR="$(cat "$SRC/config/venv-python-major" 2>/dev/null || echo "$SYSPY")"
log "系统：Ubuntu $OS_CODENAME；系统 Python $SYSPY；迁移包虚拟环境 Python $VENV_PY_MAJOR"

log "安装基础依赖（apt 官方源）"
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq \
  curl ca-certificates gnupg lsb-release rsync tar gzip python3 python3-venv python3-pip \
  mysql-server redis-server caddy >/dev/null

# ---- 独立 Python 解释器（虚拟环境专用，不改动 /usr/bin/python3）----
PY_ROOT=/opt/witchblog-py
if ! "$PY_ROOT/bin/python$VENV_PY_MAJOR" -c 'import sys' >/dev/null 2>&1; then
  log "安装独立解释器 Python $VENV_PY_MAJOR 到 $PY_ROOT"
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "python$VENV_PY_MAJOR" "python$VENV_PY_MAJOR-venv" >/dev/null \
    || die "apt 安装 python$VENV_PY_MAJOR 失败（该发行版可能不带这个版本）"
  install -d "$PY_ROOT/bin"
  ln -sfn "/usr/bin/python$VENV_PY_MAJOR" "$PY_ROOT/bin/python$VENV_PY_MAJOR"
  ln -sfn "python$VENV_PY_MAJOR" "$PY_ROOT/bin/python3"
  ln -sfn "python$VENV_PY_MAJOR" "$PY_ROOT/bin/python"
  "$PY_ROOT/bin/python3" -m venv /tmp/_pycheck >/dev/null 2>&1 || die "python$VENV_PY_MAJOR-venv 不可用"
  rm -rf /tmp/_pycheck
fi
install -d "$PY_ROOT/bin"
[ -x "$PY_ROOT/bin/python3" ] || ln -sfn "python$VENV_PY_MAJOR" "$PY_ROOT/bin/python3"

if ! node -v >/dev/null 2>&1 || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 18 ]; then
  log "安装 Node.js 22（NodeSource 官方脚本）"
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nodejs >/dev/null
fi
if ! command -v mc >/dev/null 2>&1; then
  if [ -f "$SRC/config/mc.tar.gz" ]; then
    tar -xzf "$SRC/config/mc.tar.gz" -C /tmp
    install -m 755 /tmp/mc /usr/local/bin/mc
  else
    curl -fsSL https://dl.min.io/client/mc/release/linux-amd64/mc -o /usr/local/bin/mc && chmod +x /usr/local/bin/mc
  fi
fi

log "创建系统用户与目录"
id -u witchblog >/dev/null 2>&1 || useradd --system --home /srv/witchblog --shell /usr/sbin/nologin witchblog
id -u rustfs >/dev/null 2>&1 || useradd --system --home /var/lib/rustfs --shell /usr/sbin/nologin rustfs
install -d -o witchblog -g witchblog /srv/witchblog/{backend,frontend,frontend-dist,admin,admin/dist,deploy,backups}
install -d -m 700 -o root -g root /etc/witchblog

log "恢复配置与环境文件"
install -m 640 -o root -g witchblog "$SRC/config/witchblog.env" /etc/witchblog/witchblog.env
[ -f "$SRC/config/rustfs.env" ] && install -m 640 -o root -g rustfs "$SRC/config/rustfs.env" /etc/witchblog/rustfs.env
[ -f "$SRC/config/admin-access.json" ] && install -m 640 -o root -g witchblog "$SRC/config/admin-access.json" /etc/witchblog/admin-access.json
rsync -a "$SRC/config/deploy/" /srv/witchblog/deploy/
rm -rf /srv/witchblog/deploy/__pycache__
chown -R root:witchblog /srv/witchblog/deploy
find /srv/witchblog/deploy -name '*.sh' -exec chmod 750 {} +
find /srv/witchblog/deploy -name '*.py' -exec chmod 750 {} +

set -a; . /etc/witchblog/witchblog.env; set +a

# ---- 换机时唯一需要改动的东西：对外地址（域名或 IP）+ 协议 ----
# 迁移包里这部分已被 make-bundle.sh 抹成 __PUBLIC_HOST__；这里填入新地址。
TARGET_HOST="${PUBLIC_HOST:-}"
if [ -z "$TARGET_HOST" ]; then
  TARGET_HOST="$(curl -fsS --max-time 5 https://api.ipify.org 2>/dev/null || true)"
fi
[ -n "$TARGET_HOST" ] || die "无法确定新服务器对外地址，请显式指定 PUBLIC_HOST=your.domain"
TARGET_SCHEME="${PUBLIC_SCHEME_OVERRIDE:-https}"
log "对外地址：${TARGET_SCHEME}://$TARGET_HOST"
sed -i "s#^PUBLIC_HOST=.*#PUBLIC_HOST=$TARGET_HOST#" /etc/witchblog/witchblog.env
sed -i "s#^PUBLIC_SCHEME=.*#PUBLIC_SCHEME=$TARGET_SCHEME#" /etc/witchblog/witchblog.env
sed -i "s#^PUBLIC_API_BASE=.*#PUBLIC_API_BASE=$TARGET_SCHEME://$TARGET_HOST#" /etc/witchblog/witchblog.env
sed -i "s#^BACKEND_BASE_URL=.*#BACKEND_BASE_URL=$TARGET_SCHEME://$TARGET_HOST#" /etc/witchblog/witchblog.env
sed -i "s#^FRONTEND_BASE_URL=.*#FRONTEND_BASE_URL=http://127.0.0.1:${WITCHBLOG_WEB_PORT:-8686}#" /etc/witchblog/witchblog.env
sed -i "s#^CORS_ORIGINS=.*#CORS_ORIGINS=[\"${TARGET_SCHEME}://${TARGET_HOST}\",\"http://${TARGET_HOST}\"]#" /etc/witchblog/witchblog.env
sed -i "s#^SSRF_BLOCKED_HOSTS=.*#SSRF_BLOCKED_HOSTS=$TARGET_HOST#" /etc/witchblog/witchblog.env
for f in "$SRC/config/Caddyfile" "$SRC/config/caddy-routes/"*.caddy "$SRC/config/"*.service; do
  [ -f "$f" ] || continue
  sed -i "s#__PUBLIC_HOST__#${TARGET_HOST}#g" "$f"
done
set +a; . /etc/witchblog/witchblog.env; set -a

log "恢复 MySQL"
systemctl enable --now mysql redis-server >/dev/null
mysql <<SQL
CREATE DATABASE IF NOT EXISTS \`${MYSQL_DATABASE}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '${MYSQL_USER}'@'localhost' IDENTIFIED BY '${MYSQL_PASSWORD}';
CREATE USER IF NOT EXISTS '${MYSQL_USER}'@'127.0.0.1' IDENTIFIED BY '${MYSQL_PASSWORD}';
ALTER USER '${MYSQL_USER}'@'localhost' IDENTIFIED BY '${MYSQL_PASSWORD}';
ALTER USER '${MYSQL_USER}'@'127.0.0.1' IDENTIFIED BY '${MYSQL_PASSWORD}';
GRANT ALL PRIVILEGES ON \`${MYSQL_DATABASE}\`.* TO '${MYSQL_USER}'@'localhost';
GRANT ALL PRIVILEGES ON \`${MYSQL_DATABASE}\`.* TO '${MYSQL_USER}'@'127.0.0.1';
FLUSH PRIVILEGES;
SQL
gunzip -c "$SRC/mysql.sql.gz" | mysql "${MYSQL_DATABASE}"

log "安装对象存储 RustFS 并恢复数据"
if ! command -v rustfs >/dev/null 2>&1; then
  if [ -f "$SRC/config/rustfs.tar.gz" ]; then
    tar -xzf "$SRC/config/rustfs.tar.gz" -C "$WORK" 2>/dev/null || tar -xzf "$SRC/config/rustfs.tar.gz" -C /tmp
    install -m 755 "$(ls -1 "$WORK"/rustfs /tmp/rustfs 2>/dev/null | head -1)" /usr/local/bin/rustfs
  else
    curl -fsSL https://dl.rustfs.com/artifacts/rustfs/rustfs-linux-x86_64-latest.tar.gz -o /tmp/rustfs.tgz \
      && tar -xzf /tmp/rustfs.tgz -C /tmp || die "RustFS 下载失败，请手动安装到 /usr/local/bin/rustfs"
    install -m 755 /tmp/rustfs /usr/local/bin/rustfs
  fi
fi
install -d -o rustfs -g rustfs /var/lib/rustfs
install -m 644 "$SRC/config/rustfs.service" /etc/systemd/system/rustfs.service
systemctl daemon-reload && systemctl enable --now rustfs
sleep 3
export MC_HOST_witchblog="http://${MINIO_ACCESS_KEY}:${MINIO_SECRET_KEY}@${MINIO_ENDPOINT:-127.0.0.1:9000}"
mc mb --ignore-existing "witchblog/${MINIO_BUCKET_NAME}" >/dev/null
tar -xzf "$SRC/objects.tar.gz" -C "${WORK:-/tmp}"
OBJECTS_DIR="$(ls -d "$WORK"/objects /tmp/objects 2>/dev/null | head -1)"
if [ -n "$OBJECTS_DIR" ]; then
  log "镜像对象数据到桶 ${MINIO_BUCKET_NAME}"
  mc mirror --overwrite --quiet "$OBJECTS_DIR" "witchblog/${MINIO_BUCKET_NAME}"
fi

log "恢复应用发布物（后端 / 前台 / 后台）"
RELEASE="$SRC/release"
[ -d "$RELEASE" ] || die "迁移包缺少 release/ 目录"
for part in backend web admin; do
  [ -f "$RELEASE/$part.tar.gz" ] || die "迁移包缺少 release/$part.tar.gz"
  tar -xzf "$RELEASE/$part.tar.gz" -C /srv/witchblog
done

# 后端虚拟环境：包里的 .venv 由 $VENV_PY_MAJOR 创建，直接复用即可；不通过则按 requirements 重建。
VENV=/srv/witchblog/backend/.venv
[ -f "$RELEASE/api-venv.tar.gz" ] && tar -xzf "$RELEASE/api-venv.tar.gz" -C /srv/witchblog
[ -f "$VENV/pyvenv.cfg" ] && sed -i "s#^home = .*#home = /usr/bin#" "$VENV/pyvenv.cfg"
PYBIN="$PY_ROOT/bin/python$VENV_PY_MAJOR"
rebuild_venv() {
  log "重建后端虚拟环境（$PYBIN -m venv + pip install -r requirements.txt）"
  rm -rf "$VENV"
  "$PYBIN" -m venv "$VENV" || die "创建虚拟环境失败"
  "$VENV/bin/pip" install -q --upgrade pip
  [ -f /srv/witchblog/backend/requirements.txt ] || die "缺少 backend/requirements.txt"
  "$VENV/bin/pip" install -q -r /srv/witchblog/backend/requirements.txt || die "安装后端依赖失败"
}
if ! "$VENV/bin/python3" -c 'import fastapi, sqlalchemy, pymysql, redis' >/dev/null 2>&1; then
  rebuild_venv
fi
"$VENV/bin/python3" -c 'import fastapi, sqlalchemy, pymysql, redis' >/dev/null 2>&1 || die "后端依赖不完整"
log "后端解释器：$("$VENV/bin/python3" -c 'import sys;print(sys.version.split()[0])')"
chown -R witchblog:witchblog /srv/witchblog/backend /srv/witchblog/frontend /srv/witchblog/frontend-dist /srv/witchblog/admin

log "恢复 systemd 服务与 Caddy 路由"
for unit in witchblog-api.service witchblog-web.service witchblog-admin.service rustfs.service; do
  if [ -f "$SRC/config/$unit" ]; then
    install -m 644 "$SRC/config/$unit" "/etc/systemd/system/$unit"
    systemctl enable "$unit" >/dev/null 2>&1 || true
  fi
done
install -d /etc/caddy/acli.d/routes
[ -d /etc/caddy/acli.d/sites ] || install -d /etc/caddy/acli.d/sites
rsync -a "$SRC/config/caddy-routes/" /etc/caddy/acli.d/routes/
if [ -f "$SRC/config/Caddyfile" ]; then
  install -m 644 "$SRC/config/Caddyfile" /etc/caddy/Caddyfile
elif [ ! -f /etc/caddy/Caddyfile ]; then
  die "缺少 /etc/caddy/Caddyfile（迁移包里没有，本机也没有）"
fi
# 网关需要知道前台 public 目录（Next standalone 不托管 public）
if [ -f /etc/systemd/system/witchblog-admin.service ] && ! grep -q "PUBLIC_ROOT" /etc/systemd/system/witchblog-admin.service; then
  sed -i "\#^Environment=STATIC_ROOT=#a Environment=PUBLIC_ROOT=/srv/witchblog/frontend-dist/public" /etc/systemd/system/witchblog-admin.service
fi
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
systemctl daemon-reload
systemctl restart witchblog-api witchblog-web witchblog-admin
systemctl enable caddy >/dev/null 2>&1 || true
systemctl restart caddy

log "运行预检"
if [ -x /srv/witchblog/deploy/preflight.sh ]; then
  /srv/witchblog/deploy/preflight.sh || warn "预检有未通过项，请查看上面的 [FAIL] 行"
fi

log "完成。"
log "换服务器 / 换域名：只改两处，然后重启即可"
log "  1) /etc/witchblog/witchblog.env：PUBLIC_HOST、PUBLIC_SCHEME、PUBLIC_API_BASE、BACKEND_BASE_URL、CORS_ORIGINS"
log "  2) /etc/caddy/Caddyfile：站点地址（http:// 与 https:// 各一处）"
log "  systemctl restart witchblog-api witchblog-web witchblog-admin; systemctl restart caddy"
log "日常备份 /srv/witchblog/deploy/backup.sh ｜ 生成迁移包 /srv/witchblog/deploy/make-bundle.sh"
