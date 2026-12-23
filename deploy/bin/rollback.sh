#!/usr/bin/env bash
# 回滚到上一个版本。数据库不回退。
# 用法：sudo deploy/bin/rollback.sh [发布文件夹名]
source "$(dirname "$(readlink -f "$0")")/common.sh"

current=$(current_release)
[[ -n $current ]] || die "当前没有正在运行的版本"
if [[ -n ${1:-} ]]; then
  target="$BASE/releases/$(basename "$1")"
else
  target=$(find "$BASE/releases" -mindepth 1 -maxdepth 1 -type d | sort |
    awk -v current="$current" '$0 == current { print last; exit } { last = $0 }')
fi
[[ -n $target && -f $target/dist/worker/index.mjs ]] || die "没有可用的旧版本"
[[ $target != "$current" ]] || die "目标就是当前版本"

log "回滚：$(basename "$current") -> $(basename "$target")"
activate "$target" || die "回滚后未就绪，日志：journalctl -u $WEB_UNIT -u $WORKER_UNIT"
record "回滚" "$target"
log "回滚完成"
