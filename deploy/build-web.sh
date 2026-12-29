#!/usr/bin/env bash
# 从源码目录构建并发布 Next.js 前台到 /srv/witchblog/frontend-dist。
# 采用"全新目录 + 原子切换"，发布失败自动回滚，不会破坏正在运行的版本。
#
# 用法：sudo ./build-web.sh
# 可覆盖的环境变量：
#   WITCHBLOG_WEB_SRC   源码目录（默认 /srv/witchblog/frontend）
#   WITCHBLOG_WEB_DIR   发布目录（默认 /srv/witchblog/frontend-dist）
#   WEB_BUILD_MEMORY    构建时 Node 内存上限 MB（默认 900，小内存机器别调太高）
set -euo pipefail

SRC_DIR="${WITCHBLOG_WEB_SRC:-/srv/witchblog/frontend}"
OUT_DIR="${WITCHBLOG_WEB_DIR:-/srv/witchblog/frontend-dist}"
BUILD_USER="${WITCHBLOG_USER:-witchblog}"
NODE_BIN="${NODE_BIN:-/usr/bin/node}"
# npm 位置因发行版而异（Ubuntu 官方包在 /usr/bin/npm，node 源在 /usr/local/bin/npm），
# 默认自动探测，仍可用环境变量覆盖。
NPM_BIN="${NPM_BIN:-$(command -v npm || echo /usr/bin/npm)}"
SERVICE="${WITCHBLOG_WEB_SERVICE:-witchblog-web.service}"

log() { printf '\033[1;36m[build-web]\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m[build-web]\033[0m %s\n' "$*" >&2; exit 1; }

[ -d "$SRC_DIR" ] || die "源码目录不存在：$SRC_DIR"
[ -f "$SRC_DIR/package.json" ] || die "$SRC_DIR 下没有 package.json"

# 构建必须用非 root 用户：root 构建会在源码目录留下 root 属主的 .next，
# 下一次构建时 next/font、静态资源复制会因权限失败（EPERM）。
run_as_build_user() {
  if [ "$(id -un)" = "$BUILD_USER" ]; then
    "$@"
  else
    sudo -u "$BUILD_USER" env PATH="$(dirname "$NODE_BIN"):/usr/local/bin:/usr/bin:/bin" \
      NODE_OPTIONS="--max-old-space-size=${WEB_BUILD_MEMORY:-900}" "$@"
  fi
}

log "构建 $SRC_DIR（用户 $BUILD_USER）"
systemctl stop "$SERVICE" 2>/dev/null || true
chown -R "$BUILD_USER:$BUILD_USER" "$SRC_DIR"

run_as_build_user bash -c "cd '$SRC_DIR' && '$NPM_BIN' run build" || die "构建失败，服务保持停止状态，请修复后重跑"

STAMP="$(date +%Y%m%d-%H%M%S)"
NEW="$OUT_DIR.new-$STAMP"
OLD="$OUT_DIR.old-$STAMP"

[ -d "$SRC_DIR/.next/standalone" ] || die "未生成 .next/standalone（检查 next.config 的 output: 'standalone'）"

log "组装独立运行目录 $NEW"
mkdir -p "$NEW/.next"
cp -a "$SRC_DIR/.next/standalone/." "$NEW"/
cp -a "$SRC_DIR/.next/static" "$NEW/.next/static"
[ -d "$SRC_DIR/public" ] && cp -a "$SRC_DIR/public" "$NEW/public"
[ -f "$SRC_DIR/.env.local" ] && cp -a "$SRC_DIR/.env.local" "$NEW/.env.local"
chown -R "$BUILD_USER:$BUILD_USER" "$NEW"

log "原子切换 $OUT_DIR"
if [ -d "$OUT_DIR" ]; then mv "$OUT_DIR" "$OLD"; fi
mv "$NEW" "$OUT_DIR"
systemctl start "$SERVICE"
sleep 4
if systemctl is-active --quiet "$SERVICE"; then
  rm -rf "$OLD"
  log "发布完成：BUILD_ID=$(cat "$OUT_DIR/.next/BUILD_ID" 2>/dev/null || echo unknown)"
else
  log "新版本启动失败，回滚到上一版本"
  systemctl stop "$SERVICE" 2>/dev/null || true
  rm -rf "$OUT_DIR.failed-$STAMP"
  mv "$OUT_DIR" "$OUT_DIR.failed-$STAMP"
  if [ -d "$OLD" ]; then mv "$OLD" "$OUT_DIR"; fi
  systemctl start "$SERVICE"
  die "已回滚；失败版本保留在 $OUT_DIR.failed-$STAMP 供排查"
fi
