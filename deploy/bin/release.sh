#!/usr/bin/env bash
# 发布新版本，步骤和顺序见 handoff 20.3。
# 用法：sudo deploy/bin/release.sh --ci-confirmed [提交号或分支，默认 origin/main]
source "$(dirname "$(readlink -f "$0")")/common.sh"

[[ ${1:-} == --ci-confirmed ]] ||
  die "先在 GitHub 确认该提交的自动检查全部通过，再加 --ci-confirmed 执行"
ref=${2:-origin/main}

log "1/8 拉取代码"
as_app() { runuser -u "$APP_USER" -- env HOME="$BASE" "$@"; }
as_app git -C "$BASE/repo" fetch --quiet --prune origin
sha=$(as_app git -C "$BASE/repo" rev-parse --verify --quiet "$ref^{commit}") || die "找不到 $ref"
short=${sha:0:12}
previous=$(current_release)
dir="$BASE/releases/$(date '+%Y%m%d%H%M%S')-$short"
as_app mkdir -p "$dir"

switched=no
cleanup() {
  # 未切换前失败，旧版本不受影响，删掉半成品即可
  if [[ $switched == no && $dir == "$BASE/releases/"* ]]; then rm -rf -- "$dir"; fi
}
trap cleanup EXIT
as_app git -C "$BASE/repo" archive "$sha" | as_app tar -x -C "$dir"
echo "$short" | as_app tee "$dir/RELEASE" >/dev/null

log "2/8 按锁文件安装依赖"
as_app env PATH="$RUN_PATH" npm --prefix "$dir" ci --include=dev --no-audit --no-fund

if [[ -n $previous ]] && ! diff -rq "$previous/src/db/migrations" "$dir/src/db/migrations" >/dev/null; then
  log "3/8 有结构变更，备份数据库"
  as_app install -d -m 700 "$BASE/backups"
  run_app "$dir" node --import tsx scripts/db-backup.ts "$BASE/backups/$(basename "$dir").dump"
else
  log "3/8 无结构变更，跳过备份"
fi

log "4/8 执行数据库迁移"
run_app "$dir" npm run db:migrate

log "5/8 构建"
run_app "$dir" env NODE_ENV=production npm run build

log "6/8 切换版本并重启"
switched=yes
if ! activate "$dir"; then
  if [[ -n $previous ]]; then
    log "新版本未就绪，自动退回 $(basename "$previous")"
    activate "$previous" || die "退回后仍未就绪，请按运维手册处理"
    record "自动退回" "$previous"
  fi
  die "新版本未能就绪，日志：journalctl -u $WEB_UNIT -u $WORKER_UNIT"
fi

log "7/8 就绪检查与首页正常，记录版本"
record "发布" "$dir"

log "8/8 清理旧版本，保留最近 $KEEP_RELEASES 个"
find "$BASE/releases" -mindepth 1 -maxdepth 1 -type d | sort -r | tail -n +$((KEEP_RELEASES + 1)) |
  while read -r old; do
    if [[ $old != "$dir" && $old != "$previous" ]]; then rm -rf -- "$old"; fi
  done
# 发布前的临时备份没有加密，超过 30 天的删掉；长期备份由 liugong-backup.timer 负责
if [[ -d $BASE/backups ]]; then find "$BASE/backups" -maxdepth 1 -name '*.dump' -mtime +30 -delete; fi
log "发布完成：$(basename "$dir")"
