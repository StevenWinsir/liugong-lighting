#!/usr/bin/env bash
# 部署演练：只在 GitHub Actions 的一次性机器上运行，会改动系统配置，不要在真实服务器执行。
set -Eeuo pipefail
[[ ${GITHUB_ACTIONS:-} == true || ${SUDO_USER:-} == runner ]] || { echo "只允许在 GitHub Actions 中运行" >&2; exit 1; }

export HOME=/root
trap 'echo "出错，运维群的消息和最近的系统日志："; cat /tmp/group.log; ss -ltnp | grep -E ":(80|443|52888) "; journalctl -u nginx -u liugong-web -u liugong-worker -n 60 --no-pager' ERR

src=$(pwd)
node_dir=$(dirname "$(dirname "$(readlink -f "$(command -v node)")")")
section() { printf '\n===== %s\n' "$*"; }
check() { # check 说明 命令...
  local label=$1; shift
  if "$@"; then echo "通过：$label"; else echo "未通过：$label"; exit 1; fi
}
status_is() { [[ $(curl -sk -o /dev/null -m 5 -w '%{http_code}' "${@:2}") == "$1" ]]; }
wait_status() { for _ in $(seq 90); do status_is "$@" && return 0; sleep 1; done; return 1; }

section "准备：运行账号、Node、PostgreSQL、Nginx"
apt-get update -qq && apt-get install -y -qq nginx postgresql-common >/dev/null
# 系统自带的主版本较旧，移除后从 PostgreSQL 官方源安装 18（handoff 3.1）
pg_lsclusters -h | while read -r version name _; do pg_dropcluster --stop "$version" "$name"; done
/usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y >/dev/null
apt-get install -y -qq postgresql-18 >/dev/null
systemctl start postgresql
cp -r "$node_dir" /opt/node && chmod -R a+rX /opt/node
for bin in node npm npx; do ln -sf "/opt/node/bin/$bin" "/usr/local/bin/$bin"; done
useradd --system --home-dir /srv/liugong --create-home --shell /usr/sbin/nologin liugong
password=$(openssl rand -hex 16)
internal_token=$(openssl rand -hex 24)
sudo -u postgres psql -qc "create role liugong login password '$password'" -c "create database liugong owner liugong"

check "数据库主版本为 18" bash -c "sudo -u postgres psql -Atc 'show server_version' | grep -q '^18\.'"

section "准备：两个版本的代码"
git config --global --add safe.directory '*'
git config --global user.name rehearsal && git config --global user.email rehearsal@example.invalid
git clone -q --no-hardlinks "$src" /tmp/origin
cd /tmp/origin && git checkout -q -B main
v1=$(git rev-parse HEAD)
# 迁移目录有变化时，发布脚本会先备份数据库
echo rehearsal >src/db/migrations/rehearsal.txt
git add -A && git commit -q -m "演练：第二个版本" && v2=$(git rev-parse HEAD)
sed -i 's#dist/worker/index.mjs"#dist/worker/missing.mjs"#' package.json
git commit -qam "演练：Worker 无法启动的坏版本" && broken=$(git rev-parse HEAD)
chown -R liugong /tmp/origin
runuser -u liugong -- git clone -q /tmp/origin /srv/liugong/repo
runuser -u liugong -- mkdir -p /srv/liugong/releases

section "准备：配置文件、systemd、Nginx"
install -d -m 755 /etc/liugong
# 备份用证书加密。私钥在真实环境由负责人离线保存，不放在服务器上
openssl req -x509 -newkey rsa:3072 -nodes -days 3650 -subj /CN=liugong-backup \
  -keyout /root/backup.key -out /etc/liugong/backup.crt 2>/dev/null
# 代替企业微信运维群，把收到的消息逐条写进文件
cat >/tmp/group.mjs <<'JS'
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";
createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => (body += chunk));
  request.on("end", () => {
    appendFileSync("/tmp/group.log", `${JSON.parse(body).text.content.replaceAll("\n", " ")}\n`);
    response.end('{"errcode":0,"errmsg":"ok"}');
  });
}).listen(52999, "127.0.0.1");
JS
touch /tmp/group.log
node /tmp/group.mjs &
(umask 077; cat >/etc/liugong/app.env <<ENV
APP_ENV=staging
APP_BASE_URL=https://example.com
LOG_LEVEL=info
DATABASE_URL=postgresql://liugong:$password@127.0.0.1:5432/liugong
NEXT_SERVER_ACTIONS_ENCRYPTION_KEY=$(openssl rand -base64 32)
BETTER_AUTH_SECRET=$(openssl rand -base64 32)
MAIL_PRIMARY_URL=log://
MAIL_FROM=no-reply@mail.example.com
INTERNAL_API_TOKEN=$internal_token
INTERNAL_API_URL=http://127.0.0.1:52888
COS_SECRET_ID=rehearsal-only
COS_SECRET_KEY=rehearsal-only
COS_REGION=ap-guangzhou
COS_PUBLIC_BUCKET=liugong-public-1250000000
COS_PRIVATE_BUCKET=liugong-private-1250000000
COS_PUBLIC_DOMAIN=https://static.example.com
COS_PRIVATE_DOMAIN=https://files.example.com
WECOM_WEBHOOK_URL=log://
WECOM_OPS_WEBHOOK_URL=http://127.0.0.1:52999/ops
ENV
)
chown liugong /etc/liugong/app.env && chmod 400 /etc/liugong/app.env
cp "$src"/deploy/systemd/*.{service,timer} /etc/systemd/system/
systemctl daemon-reload && systemctl enable -q liugong-web liugong-worker
mkdir -p /etc/nginx/{certs,liugong.d,liugong-html}
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=example.com \
  -keyout /etc/nginx/certs/liugong.key -out /etc/nginx/certs/liugong.crt 2>/dev/null
rm -f /etc/nginx/sites-enabled/default
# GitHub 的机器自带占用 127.0.0.2:443 的出站代理，演练时只监听 127.0.0.1，避免冲突
sed -E 's/listen (80|443)/listen 127.0.0.1:\1/' "$src/deploy/nginx/liugong.conf" >/etc/nginx/conf.d/liugong.conf
cp "$src/deploy/nginx/maintenance.html" /etc/nginx/liugong-html/
nginx -t
systemctl restart nginx

release="$src/deploy/bin/release.sh"
rollback="$src/deploy/bin/rollback.sh"
site=(--resolve example.com:443:127.0.0.1 https://example.com)

section "首次发布"
"$release" --ci-confirmed "$v1"
check "经 Nginx 访问首页返回 200" status_is 200 "${site[@]}/"
check "就绪检查对外返回 404" status_is 404 "${site[@]}/api/health/ready"
check "80 端口跳转到 443" status_is 301 --resolve example.com:80:127.0.0.1 http://example.com/
check "52888 只监听本机地址" bash -c "ss -ltnH 'sport = :52888' | grep -q '127.0.0.1:52888' && ! ss -ltnH 'sport = :52888' | grep -qE '(0\.0\.0\.0|\*|\[::\]):52888'"
check "3000 端口无服务" bash -c "! ss -ltnH 'sport = :3000' | grep -q ."
check "进程不是 root" bash -c "ps -o user= -p \$(systemctl show -p MainPID --value liugong-web) | grep -q liugong"

section "登录：伪造来源 IP 无效，未登录跳转，首个管理员"
action=$(node -e '
  const { node } = require("/srv/liugong/current/.next/server/server-reference-manifest.json");
  console.log(Object.keys(node).find((id) => node[id].exportedName === "requestCodeAction"));')
request_code() { # request_code 序号：每次换一个邮箱、换一组伪造的来源 IP
  curl -sk -m 5 "${site[@]}/login" -X POST -H "Next-Action: $action" -H "Origin: https://example.com" \
    -H "Content-Type: text/plain;charset=UTF-8" -H "X-Real-IP: 203.0.113.$1" -H "X-Forwarded-For: 203.0.113.$1" \
    --data "[{\"email\":\"user$1@example.com\",\"consent\":\"on\"}]"
}
accepted=0
for i in $(seq 20); do request_code "$i" | grep '"sender"' >/dev/null && accepted=$((accepted + 1)); sleep 0.5; done
check "前 20 次获取验证码均成功（实际 $accepted 次）" test "$accepted" = 20
check "第 21 次按真实 IP 被限制，伪造请求头无效" bash -c "grep -q '当前网络获取验证码过于频繁' <<<'$(request_code 21)'"
check "日志记录的是真实 IP，没有伪造的地址" bash -c "journalctl -u liugong-web --no-pager | grep -q '\"ip\":\"127.0.0.1\"' && ! journalctl -u liugong-web --no-pager | grep -q 203.0.113"
flood() { for _ in $(seq 40); do curl -sk -o /dev/null -m 5 -w '%{http_code}\n' -X POST "${site[@]}/login"; done; }
check "短时间大量提交时 Nginx 返回 429" bash -c "grep -q 429 <<<'$(flood)'"
inquiries() { for _ in $(seq 15); do curl -sk -o /dev/null -m 5 -w '%{http_code}\n' -X POST "${site[@]}/inquiry"; done; }
check "提交需求的限流更严，连续 15 次就返回 429" bash -c "grep -q 429 <<<'$(inquiries)'"
headers=$(curl -skI "${site[@]}/" | tr -d '\r')
for name in Strict-Transport-Security Content-Security-Policy X-Frame-Options X-Content-Type-Options Referrer-Policy Permissions-Policy; do
  check "安全响应头 $name" grep -qi "^$name: " <<<"$headers"
done
check "未登录访问后台时跳到登录页，地址为正式域名" bash -c "curl -skI --resolve example.com:443:127.0.0.1 https://example.com/admin | tr -d '\r' | grep -iqE '^location: (https://example.com)?/staff/login\?next=%2Fadmin$'"
check "登录页响应不允许共享缓存" bash -c "! curl -skI --resolve example.com:443:127.0.0.1 https://example.com/login | grep -i '^cache-control' | grep -q 'public'"
as_app() { # 用运行账号和正式环境变量执行一条命令
  systemd-run --quiet --wait --pipe --collect --uid=liugong --working-directory=/srv/liugong/current \
    -p EnvironmentFile=/etc/liugong/app.env -E PATH=/usr/local/bin:/usr/bin:/bin -E HOME=/srv/liugong "$@"
}
admin_create() { as_app npm run admin:create -- --email admin@example.com --name 负责人; }
check "在服务器上创建首个管理员" bash -c "grep -q 'https://example.com/staff/set-password#token=' <<<'$(admin_create)'"

section "内部刷新接口：外网不可达，Worker 可以调用"
refresh=(-X POST -H "Authorization: Bearer $internal_token" -H "Content-Type: application/json" --data '{"tags":["site-settings"]}')
internal=/api/internal/revalidate
check "从外网访问被 Nginx 拒绝，带正确的令牌也一样" status_is 404 "${refresh[@]}" "${site[@]}$internal"
for path in //api/internal/revalidate /api//internal/revalidate /api/./internal/revalidate /api/x/../internal/revalidate /%61pi/internal/revalidate; do
  check "换一种写法 $path 同样被拒绝" status_is 404 --path-as-is "${refresh[@]}" "${site[@]}$path"
done
check "请求没有到达网站：日志中没有刷新记录" bash -c "! journalctl -u liugong-web --no-pager | grep -q 已按标签刷新缓存"
check "本机直接访问、没有令牌时拒绝" status_is 404 -X POST http://127.0.0.1:52888$internal
as_app npx tsx -e '
  import { closeDb, getDb } from "./src/server/db";
  import { closeBoss, enqueue } from "./src/server/jobs";
  void (async () => {
    await getDb().transaction((tx) => enqueue(tx, "cacheRefresh", { tags: ["site-settings"] }));
    await closeBoss();
    await closeDb();
  })();'
refreshed() { for _ in $(seq 20); do journalctl -u liugong-web --no-pager | grep -q 已按标签刷新缓存 && return 0; sleep 1; done; return 1; }
check "Worker 执行任务，经本机端口刷新成功" refreshed

# 每 0.1 秒访问一次首页，计算最长连续失败时间
probe() {
  : >/tmp/probe.log
  while [[ ! -e /tmp/probe.stop ]]; do
    printf '%s %s\n' "$(date +%s.%N)" "$(curl -sk -o /dev/null -m 2 -w '%{http_code}' "${site[@]}/" || true)" >>/tmp/probe.log
    sleep 0.1
  done
}
measure() { # measure 说明 命令...
  local label=$1 pid outage; shift
  rm -f /tmp/probe.stop; probe & pid=$!
  "$@"; sleep 2; touch /tmp/probe.stop; wait "$pid"
  outage=$(awk '$2 != 200 { if (!start) start = $1; next } start { d = $1 - start; if (d > max) max = d; start = 0 } END { printf "%.1f", max }' /tmp/probe.log)
  echo "结果：$label 期间最长中断 $outage 秒，共探测 $(wc -l </tmp/probe.log) 次"
  check "$label 中断不超过 10 秒" awk "BEGIN { exit !($outage <= 10) }"
}

section "发布新版本，再回滚"
measure "发布" "$release" --ci-confirmed "$v2"
check "正在运行第二个版本" grep -q "${v2:0:12}" /srv/liugong/current/RELEASE
check "发布前已备份数据库，备份可读取且含业务表" bash -c "pg_restore --list /srv/liugong/backups/*-${v2:0:12}.dump | grep -q 'TABLE DATA public site_settings'"
measure "回滚" "$rollback"
check "已回到第一个版本" grep -q "${v1:0:12}" /srv/liugong/current/RELEASE

section "发布坏版本应自动退回"
if "$release" --ci-confirmed "$broken"; then echo "未通过：坏版本竟然发布成功"; exit 1; fi
check "仍在运行第一个版本" grep -q "${v1:0:12}" /srv/liugong/current/RELEASE
check "网站正常" status_is 200 "${site[@]}/"

section "监控与告警：每一项都实际触发一次"
monitor() { # monitor 次数 [变量=值...]：按正式服务的方式连续检查若干次
  # 演练机器的磁盘本来就可能超过 85%，先放宽，后面专门测这一项
  local times=$1 settings=(-E LIUGONG_DISK_LIMIT=101) pair; shift
  for pair in "$@"; do settings+=(-E "$pair"); done
  for _ in $(seq "$times"); do
    systemd-run --quiet --wait --pipe --collect --uid=liugong -p SupplementaryGroups=systemd-journal \
      -p EnvironmentFile=/etc/liugong/app.env -p StateDirectory=liugong-monitor "${settings[@]}" \
      /srv/liugong/current/deploy/bin/monitor.sh
  done
}
received() { grep -qF "$1" /tmp/group.log; }
monitor 1
check "没有备份时告警" received "异常：超过 26 小时没有新的数据库备份"
check "证书快到期时告警" received "HTTPS 证书 7 天内到期"
check "消息写明手册章节" received "处理方法：运维手册第 5 节"
monitor 1
check "异常持续时不重复刷屏" test "$(grep -c '没有新的数据库备份' /tmp/group.log)" = 1

systemctl stop liugong-web
monitor 2
check "网站停 2 次检查还不告警" bash -c "! grep -q 首页打不开 /tmp/group.log"
monitor 1
check "连续 3 次后告警：网站" received "异常：网站首页打不开"
check "连续 3 次后告警：就绪检查" received "异常：就绪检查不通过"
systemctl start liugong-web
check "网站恢复" wait_status 200 http://127.0.0.1:52888/api/health/ready
monitor 1
check "恢复后有通知" received "已恢复：网站首页打不开"

systemctl stop liugong-worker
check "Worker 停止后就绪检查失败" wait_status 503 http://127.0.0.1:52888/api/health/ready
monitor 5
check "Worker 停止时告警" received "异常：Worker 停止工作"
systemctl start liugong-worker
check "Worker 恢复" wait_status 200 http://127.0.0.1:52888/api/health/ready

systemd-run --quiet --wait --unit=rehearsal-logs bash -c 'for i in $(seq 11); do echo "{\"level\":\"error\"}"; done; echo "{\"level\":\"warn\",\"alert\":\"mail_primary_failed\"}"'
sleep 2
monitor 1 LIUGONG_WEB_UNIT=rehearsal-logs
check "5 分钟内错误超过 10 次时告警" received "异常：5 分钟内超过 10 次服务端错误"
check "邮件主服务失败时告警" received "异常：邮件发送失败或已切换到备用服务"
limits=(LIUGONG_CPU_LIMIT=0 LIUGONG_MEMORY_LIMIT=0 LIUGONG_DISK_LIMIT=0)
monitor 9 "${limits[@]}"
check "资源占用高但不到 10 分钟时不告警" bash -c "! grep -q 磁盘占用 /tmp/group.log"
monitor 1 "${limits[@]}"
for name in CPU 内存 磁盘; do check "$name 占用持续过高时告警" received "异常：$name"; done

section "每日备份，恢复到一个新库，并切换过去"
if systemctl start liugong-backup; then echo "未通过：没有配置备份却显示成功"; exit 1; fi
check "备份失败时告警" received "【备份失败】没有配置 BACKUP_ 开头的变量"
install -d -m 700 -o liugong /srv/liugong/backups
as_app npm run backup:daily -- --local-only /etc/liugong/backup.crt
backup=$(find /srv/liugong/backups/daily -name '*.dump.cms')
check "备份已加密，直接读不出内容" bash -c "! grep -aq -e PGDMP -e site_settings '$backup'"
monitor 1
check "有了备份后告警解除" received "已恢复：超过 26 小时没有新的数据库备份"
sudo -u postgres psql -qc "create database liugong_restored owner liugong"
install -m 400 -o liugong /root/backup.key /tmp/backup.key
as_app npm run backup:restore -- --file "$backup" --key /tmp/backup.key --database liugong_restored | tee /tmp/restore.log
rm /tmp/backup.key
check "每张表的行数与备份时一致" grep -q "每张表的行数都与备份时一致" /tmp/restore.log
echo "结果：$(grep 恢复用时 /tmp/restore.log)"
sed -i 's#:5432/liugong$#:5432/liugong_restored#' /etc/liugong/app.env
systemctl restart liugong-web liugong-worker
check "切换到恢复出来的库后网站正常" wait_status 200 http://127.0.0.1:52888/api/health/ready
sed -i 's#:5432/liugong_restored$#:5432/liugong#' /etc/liugong/app.env
systemctl restart liugong-web liugong-worker
check "切换回来" wait_status 200 http://127.0.0.1:52888/api/health/ready

section "定时器"
rm -f /var/lib/liugong-monitor/last-run
systemctl enable -q --now liugong-monitor.timer liugong-backup.timer
ran() { for _ in $(seq 75); do [[ -e /var/lib/liugong-monitor/last-run ]] && return 0; sleep 1; done; return 1; }
check "监控每分钟自动执行" ran
check "下一次备份在凌晨 2 点" bash -c "systemctl show -p NextElapseUSecRealtime --value liugong-backup.timer | grep -q '02:00:00'"
systemctl stop liugong-monitor.timer

section "停止数据库"
ready=http://127.0.0.1:52888/api/health/ready
systemctl stop postgresql
check "存活检查正常" status_is 200 http://127.0.0.1:52888/api/health/live
check "就绪检查失败" wait_status 503 "$ready"
systemctl start postgresql
check "数据库恢复后自动就绪" wait_status 200 "$ready"

section "进程异常退出后自动拉起，开机自启已启用"
systemctl kill -s KILL liugong-web liugong-worker
check "自动恢复" wait_status 200 "$ready"
check "两个服务已设为开机自启" systemctl is-enabled liugong-web liugong-worker

section "停止 Web 时显示维护页"
systemctl stop liugong-web
check "返回维护页" bash -c "curl -sk --resolve example.com:443:127.0.0.1 https://example.com/ | grep -q 网站正在更新"
systemctl start liugong-web

section "缺少环境变量时拒绝启动，日志不含密钥"
sed -i '/^LOG_LEVEL=/d' /etc/liugong/app.env
systemctl restart liugong-web liugong-worker || true
sleep 5
journalctl -u liugong-web -u liugong-worker --since -10s --no-pager | grep -m4 -E '拒绝启动|LOG_LEVEL'
check "Web 未提供服务" bash -c "! curl -fs -m 2 http://127.0.0.1:52888/api/health/live"
check "日志中没有数据库密码" bash -c "! journalctl -u liugong-web -u liugong-worker --no-pager | grep -q '$password'"

section "发布记录"
cat /srv/liugong/releases.log
section "运维群收到的全部消息"
cat /tmp/group.log
