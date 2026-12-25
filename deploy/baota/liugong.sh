#!/usr/bin/env bash
# 宝塔部署的操作脚本。在面板“计划任务”里建 Shell 脚本任务，点“执行”，结果看任务日志。用法见 docs/baota.md。
# 用法：bash liugong.sh init                    首次安装：建表，写入基础数据
#       bash liugong.sh admin 邮箱 姓名          创建管理员，显示设置密码的链接
#       bash liugong.sh update [安装包]          更新到最新上传的安装包
#       bash liugong.sh rollback                换回上一个版本
#       bash liugong.sh backup                  加密备份一次并传到异地
#       bash liugong.sh run 命令 [参数]          执行 dist/scripts 里的其他命令
set -euo pipefail

BASE=${LIUGONG_BASE:-/www/wwwroot/liugong}
APP=$BASE/app
PREVIOUS=$BASE/previous
INCOMING=$BASE/.incoming
APP_USER=www
RUN_PATH=/www/server/pgsql/bin:/usr/local/bin:/usr/bin:/bin

log() { printf '[%s] %s\n' "$(date '+%F %T')" "$*"; }
die() { log "失败：$*" >&2; exit 1; }

# 宝塔把每个 Node 版本装在各自的文件夹里，不在系统默认的查找范围
find_node() {
  local bin
  bin=/www/server/nodejs/v$(<"$1/.nvmrc")/bin
  [[ -x $bin/node ]] || die "没有找到 $bin/node，请在“Node 版本管理器”安装 $(<"$1/.nvmrc")"
  echo "$bin"
}

# run_in 程序目录 命令名 [参数]：以网站账号执行，不用 root
run_in() {
  local dir=$1 name=$2 bin
  shift 2
  [[ -f $dir/dist/scripts/$name.mjs ]] || die "没有 $name 这个命令"
  bin=$(find_node "$dir")
  (
    cd "$dir"
    runuser -u "$APP_USER" -- env -i HOME="$BASE" LANG=C.UTF-8 NODE_ENV=production PATH="$bin:$RUN_PATH" \
      node --env-file=.env.local "dist/scripts/$name.mjs" "$@"
  )
}

# 文件从面板上传、解压后属于 root，网站账号读不了配置，也写不了页面缓存
own() {
  [[ -f $1/.env.local ]] || die "没有 $1/.env.local，请先建立配置文件"
  chown -R "$APP_USER:$APP_USER" "$1"
  chmod 600 "$1/.env.local"
}

record() { printf '%s\t%s\t%s\n' "$(date '+%F %T')" "$1" "$(<"$APP/RELEASE")" >>"$BASE/releases.log"; }
remind_restart() { log "完成，当前版本 $(<"$APP/RELEASE")。请到面板依次重启“Node 项目”和“进程守护管理器”里的两个程序，重启后才生效。"; }

init() {
  own "$APP"
  run_in "$APP" check-env
  run_in "$APP" db-migrate
  run_in "$APP" db-seed
  record "安装"
  log "初始化完成，可以启动网站和 Worker 了"
}

update() {
  local package=${1:-} backups=$BASE/backups release
  if [[ -z $package ]]; then
    package=$(find "$BASE" -maxdepth 1 -name 'liugong-*.tar.gz' -printf '%T@ %p\n' | sort -n | tail -n 1 | cut -d' ' -f2-)
  fi
  [[ -f $package ]] || die "没有找到安装包，请先把 liugong-….tar.gz 上传到 $BASE"

  log "1/4 解压 $(basename "$package")"
  rm -rf -- "$INCOMING"
  mkdir "$INCOMING"
  # 切换之前任何一步失败，正在运行的版本不受影响
  trap 'rm -rf -- "$INCOMING"' EXIT
  tar -xzf "$package" -C "$INCOMING" --no-same-owner
  [[ -f $INCOMING/app/RELEASE ]] || die "不是本项目的安装包"
  release=$(<"$INCOMING/app/RELEASE")
  [[ $release != "$(<"$APP/RELEASE")" ]] || die "正在使用的就是这个版本（$release）"
  cp -p "$APP/.env.local" "$INCOMING/app/.env.local"
  own "$INCOMING/app"
  # 网站账号要能进入这个文件夹
  chmod 755 "$INCOMING"
  run_in "$INCOMING/app" check-env

  log "2/4 备份数据库"
  install -d -o "$APP_USER" -g "$APP_USER" -m 700 "$backups"
  run_in "$INCOMING/app" db-backup "$backups/before-$release.dump"
  find "$backups" -maxdepth 1 -name 'before-*.dump' -mtime +30 -delete

  log "3/4 升级数据库"
  run_in "$INCOMING/app" db-migrate

  log "4/4 切换版本，上一版留在 $PREVIOUS"
  rm -rf -- "$PREVIOUS"
  mv "$APP" "$PREVIOUS"
  mv "$INCOMING/app" "$APP"
  record "更新"
  remind_restart
}

rollback() {
  [[ -f $PREVIOUS/RELEASE ]] || die "没有上一个版本"
  # 配置以现在用的为准，更新之后可能改过
  cp -p "$APP/.env.local" "$PREVIOUS/.env.local"
  run_in "$PREVIOUS" check-env
  rm -rf -- "$INCOMING"
  mv "$APP" "$INCOMING"
  mv "$PREVIOUS" "$APP"
  mv "$INCOMING" "$PREVIOUS"
  record "回滚"
  log "数据库没有回退"
  remind_restart
}

# 放在函数里，整个文件读完才开始执行：更新时会移动脚本自己所在的文件夹
main() {
  local action=${1:-}
  [[ $# -eq 0 ]] || shift
  [[ $EUID -eq 0 ]] || die "请用 root 执行，面板的计划任务默认就是"
  [[ -f $APP/RELEASE ]] || die "没有找到 $APP，请先上传并解压安装包"
  cd "$BASE"
  # 备份不加锁：它每半小时执行，不改动程序文件
  if [[ $action != backup ]]; then
    exec 9>/run/liugong-baota.lock
    flock -n 9 || die "另一个操作正在进行"
  fi
  case $action in
    init) init ;;
    admin)
      [[ $# -ge 2 ]] || die "用法：admin 邮箱 姓名"
      local email=$1 name=$2
      shift 2
      run_in "$APP" admin-create --email "$email" --name "$name" "$@"
      ;;
    update) update "$@" ;;
    rollback) rollback ;;
    backup)
      install -d -o "$APP_USER" -g "$APP_USER" -m 700 "$BASE/backups" "$BASE/backups/daily"
      run_in "$APP" backup-daily --directory "$BASE/backups/daily" "$@"
      ;;
    run)
      [[ $# -ge 1 ]] || die "用法：run 命令 [参数]"
      run_in "$APP" "$@"
      ;;
    *) die "不认识的操作“$action”，可用：init、admin、update、rollback、backup、run" ;;
  esac
}
main "$@"
exit
