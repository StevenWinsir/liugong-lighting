# 发布与回滚共用。由 release.sh、rollback.sh 引入，不单独执行。
set -euo pipefail

BASE=${LIUGONG_BASE:-/srv/liugong}
ENV_FILE=${LIUGONG_ENV_FILE:-/etc/liugong/app.env}
APP_USER=${LIUGONG_USER:-liugong}
WEB_UNIT=${LIUGONG_WEB_UNIT:-liugong-web}
WORKER_UNIT=${LIUGONG_WORKER_UNIT:-liugong-worker}
KEEP_RELEASES=5
# Worker 停止最长 60 秒，之后新 Worker 才会写入心跳
READY_TIMEOUT=90
RUN_PATH=/usr/local/bin:/usr/bin:/bin

log() { printf '[%s] %s\n' "$(date '+%F %T')" "$*"; }
die() { log "失败：$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "请用 sudo 执行"

exec 9>/run/liugong-deploy.lock
flock -n 9 || die "另一个发布或回滚正在进行"

# 以运行账号、在指定目录、用与正式进程相同的配置文件执行命令
run_app() {
  local dir=$1
  shift
  systemd-run --quiet --wait --pipe --collect --uid="$APP_USER" --gid="$APP_USER" \
    --working-directory="$dir" -p EnvironmentFile="$ENV_FILE" \
    -E PATH="$RUN_PATH" -E HOME="$BASE" "$@"
}

current_release() { readlink -f "$BASE/current" 2>/dev/null || true; }

# 端口的唯一定义在 package.json 的 start 脚本；同机双环境时用 LIUGONG_PORT 指定
app_port() {
  if [[ -n ${LIUGONG_PORT:-} ]]; then echo "$LIUGONG_PORT"; return; fi
  sed -nE 's/.*"start": *"[^"]*-p ([0-9]+).*/\1/p' "$1/package.json"
}

activate() {
  local dir=$1 port deadline
  port=$(app_port "$dir")
  [[ -n $port ]] || die "无法从 $dir/package.json 读取端口"
  ln -sfn "$dir" "$BASE/current.new"
  mv -T "$BASE/current.new" "$BASE/current"
  # Worker 停止最长 60 秒，不让它拖住 Web
  systemctl restart --no-block "$WORKER_UNIT"
  systemctl restart "$WEB_UNIT"

  deadline=$((SECONDS + READY_TIMEOUT))
  while ((SECONDS < deadline)); do
    if systemctl is-active --quiet "$WEB_UNIT" "$WORKER_UNIT" &&
      curl -fsS -m 5 -o /dev/null "http://127.0.0.1:$port/api/health/ready" 2>/dev/null &&
      curl -fsS -m 5 -o /dev/null "http://127.0.0.1:$port/" 2>/dev/null; then
      return 0
    fi
    sleep 1
  done
  return 1
}

record() {
  printf '%s\t%s\t%s\t%s\n' "$(date '+%F %T')" "$1" "$(basename "$2")" "${SUDO_USER:-root}" \
    >>"$BASE/releases.log"
}
