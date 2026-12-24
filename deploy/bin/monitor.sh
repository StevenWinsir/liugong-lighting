#!/usr/bin/env bash
# 服务器监控，由 liugong-monitor.timer 每分钟执行一次。异常发到企业微信运维群（handoff 20.7）。
# 与网站程序互相独立：网站和 Worker 都停了，这里照样能告警。服务器整机宕机要靠外部拨测，见运维手册第 14 节。
# 用法：monitor.sh          检查一遍
#       monitor.sh --test   只发一条测试消息
set -uo pipefail

BASE=${LIUGONG_BASE:-/srv/liugong}
STATE=${STATE_DIRECTORY:-/var/lib/liugong-monitor}
WEB_UNIT=${LIUGONG_WEB_UNIT:-liugong-web}
WORKER_UNIT=${LIUGONG_WORKER_UNIT:-liugong-worker}
PORT=${LIUGONG_PORT:-$(sed -nE 's/.*"start": *"[^"]*-p ([0-9]+).*/\1/p' "$BASE/current/package.json" 2>/dev/null)}
WEBHOOK=${WECOM_OPS_WEBHOOK_URL:-${WECOM_WEBHOOK_URL:-}}
SITE=${APP_BASE_URL:-}
# 异常一直存在时，隔多久再提醒一次
REPEAT_SECONDS=${LIUGONG_ALERT_REPEAT:-21600}
now=$(date +%s)

# 发一条群消息。机器人地址等同密钥，经标准输入传给 curl，不出现在进程列表里
send() {
  local text=$1 body
  text="【${APP_ENV:-未知环境}】$text"
  if [[ -z $WEBHOOK || $WEBHOOK == log://* ]]; then
    echo "【日志通道，未真正发送】$text"
    return 0
  fi
  body=$(printf '%s' "$text" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | tr '\t' ' ' | awk 'NR > 1 { printf "\\n" } { printf "%s", $0 }')
  printf 'url = "%s"\n' "$WEBHOOK" |
    curl -sS -m 10 --config - -H 'Content-Type: application/json' \
      --data "{\"msgtype\":\"text\",\"text\":{\"content\":\"$body\"}}" 2>&1 | grep -q '"errcode": *0'
}

# report 编号 连续几次才告警 是否正常(0 正常) 现象 手册章节
report() {
  local key=$1 threshold=$2 bad=$3 symptom=$4 section=$5 count=0 last=0
  local counter="$STATE/$key.count" alerted="$STATE/$key.alerted"
  if [[ $bad == 0 ]]; then
    rm -f "$counter"
    # 括号里是当时的状态码等细节，恢复时不再说
    if [[ -e $alerted ]] && send "已恢复：${symptom/（*）/}"; then rm -f "$alerted"; fi
    return 0
  fi
  [[ -e $counter ]] && count=$(<"$counter")
  count=$((count + 1))
  echo "$count" >"$counter"
  ((count >= threshold)) || return 0
  [[ -e $alerted ]] && last=$(<"$alerted")
  ((now - last >= REPEAT_SECONDS)) || return 0
  echo "告警：$symptom"
  # 没发出去就不记，下一分钟再发
  if send "异常：$symptom
处理方法：运维手册$section"; then echo "$now" >"$alerted"; else echo "告警没有发出去" >&2; fi
}

is() { if "$@"; then echo 0; else echo 1; fi; }

check_ready() {
  local reply code worker=0
  reply=$(curl -s -m 10 -w '\n%{http_code}' "http://127.0.0.1:$PORT/api/health/ready")
  code=${reply##*$'\n'}
  report ready 3 "$(is test "$code" = 200)" "就绪检查不通过（$code），数据库或 Worker 有问题，或网站没有启动" "第 7 节"
  [[ $reply == *'"worker":"stale"'* ]] && worker=1
  report worker 5 "$worker" "Worker 停止工作超过 5 分钟，通知、邮件和定时任务都没有执行" "第 7 节"
}

# 从本机经过 Nginx 访问，能发现 Nginx、证书和网站的问题；网络和域名解析的问题要靠外部拨测
check_site() {
  local host code
  [[ $SITE == https://* ]] || return 0
  host=${SITE#https://} host=${host%%/*}
  code=$(curl -sk -o /dev/null -m 10 -w '%{http_code}' --resolve "$host:443:127.0.0.1" "https://$host/")
  # 测试环境有访问密码，401 说明 Nginx 正常，网站本身由就绪检查负责
  report site 3 "$(is grep -qE '^(200|401)$' <<<"$code")" "网站首页打不开（$code）" "第 7 节"
}

check_logs() {
  local errors sent failed
  errors=$(journalctl -u "$WEB_UNIT" -u "$WORKER_UNIT" --since '-5min' -o cat --no-pager | grep -cE '"level":"(error|fatal)"')
  report errors 1 "$(is test "$errors" -le 10)" "5 分钟内超过 10 次服务端错误" "第 7 节"

  # 这两种日志由 src/server/mail/mailer.ts 写入
  sent=$(journalctl -u "$WEB_UNIT" -u "$WORKER_UNIT" --since '-1h' -o cat --no-pager | grep -c '"mail":"sent"')
  failed=$(journalctl -u "$WEB_UNIT" -u "$WORKER_UNIT" --since '-1h' -o cat --no-pager | grep -cE '"alert":"mail_(primary|backup)_failed"')
  # 主服务失败一次就会切换到备用，所以有失败就告警；单个收件地址不存在也会算在内
  report mail 1 "$(is test "$failed" = 0)" "邮件发送失败或已切换到备用服务（1 小时内有失败记录）" "第 7 节，客户收不到验证码"
  if ((failed > 0)); then echo "邮件：1 小时内成功 $sent 次，失败 $failed 次"; fi
}

check_resources() {
  local total idle last_total=0 last_idle=0 cpu=0 memory disk mount
  read -r total idle < <(awk '/^cpu / { for (i = 2; i <= 9; i++) sum += $i; print sum, $5 + $6 }' /proc/stat)
  [[ -e $STATE/cpu ]] && read -r last_total last_idle <"$STATE/cpu"
  echo "$total $idle" >"$STATE/cpu"
  if ((last_total > 0 && total > last_total)); then
    cpu=$((100 - 100 * (idle - last_idle) / (total - last_total)))
  fi
  report cpu 10 "$(is test "$cpu" -lt "${LIUGONG_CPU_LIMIT:-85}")" "CPU 占用持续 10 分钟超过 85%" "第 14 节"
  memory=$(awk '/^MemTotal/ { total = $2 } /^MemAvailable/ { free = $2 } END { printf "%d", 100 - 100 * free / total }' /proc/meminfo)
  report memory 10 "$(is test "$memory" -lt "${LIUGONG_MEMORY_LIMIT:-85}")" "内存占用持续 10 分钟超过 85%" "第 14 节"
  disk=0
  for mount in / "$BASE" "$BASE/backups"; do
    [[ -d $mount ]] || continue
    used=$(df --output=pcent "$mount" | tail -n 1 | tr -dc '0-9')
    ((used > disk)) && disk=$used
  done
  report disk 10 "$(is test "$disk" -lt "${LIUGONG_DISK_LIMIT:-85}")" "磁盘占用持续 10 分钟超过 85%" "第 14 节"
}

check_certificate() {
  local host expires days
  [[ $SITE == https://* ]] || return 0
  host=${SITE#https://} host=${host%%/*}
  expires=$(openssl s_client -connect 127.0.0.1:443 -servername "$host" </dev/null 2>/dev/null |
    openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)
  # 取不到证书说明 Nginx 没有启动，由网站检查负责
  [[ -n $expires ]] || return 0
  days=$((($(date -d "$expires" +%s) - now) / 86400))
  # 先提前 30 天提醒一次，剩 7 天以内每隔几小时提醒
  if ((days > 7)); then
    REPEAT_SECONDS=2592000 report certificate30 1 "$(is test "$days" -gt 30)" "HTTPS 证书 30 天内到期" "第 14 节"
    report certificate7 1 0 "HTTPS 证书即将到期" "第 14 节"
  else
    report certificate7 1 1 "HTTPS 证书 7 天内到期，到期后网站打不开" "第 14 节"
  fi
}

check_backup() {
  local fresh
  # 每半小时一次，连续漏掉两次就告警。备份失败时备份命令自己也会告警，这里防止它根本没有执行
  fresh=$(find "$BASE/backups/daily" -name '*.dump.cms' -mmin -70 2>/dev/null | head -n 1)
  report backup 1 "$(is test -n "$fresh")" "超过 70 分钟没有新的数据库备份" "第 5 节"
}

mkdir -p "$STATE"
if [[ ${1:-} == --test ]]; then
  send "这是一条测试告警，收到说明监控可以通知到您。" || { echo "没有发出去，请检查机器人地址" >&2; exit 1; }
  echo "已发送"
  exit 0
fi
check_ready
check_site
check_logs
check_resources
check_certificate
check_backup
# 供外部核对监控本身是否在运行
echo "$now" >"$STATE/last-run"
