#!/usr/bin/env bash
# 宝塔安装包演练：只在 GitHub Actions 的一次性机器上运行，会改动系统配置，不要在真实服务器执行。
# 模拟宝塔的目录和账号，走一遍安装、启动、更新、回滚、备份，并把两个程序限制在 2 GB 服务器能给的内存内。
# 用法：sudo deploy/baota/rehearsal.sh 安装包。需要 PostgreSQL 18 客户端、Nginx，数据库在 127.0.0.1:5432。
set -Eeuo pipefail
[[ ${GITHUB_ACTIONS:-} == true ]] || { echo "只允许在 GitHub Actions 中运行" >&2; exit 1; }

package=$1
base=/www/wwwroot/liugong
# 两个程序合计 1.1 GB，不许用交换空间，超出就会被系统结束
web_limit=700M worker_limit=400M
trap 'echo "出错，最近的日志："; journalctl -u baota-web -u baota-worker -u nginx -n 60 --no-pager || true' ERR
section() { printf '\n===== %s\n' "$*"; }
check() { local label=$1; shift; if "$@"; then echo "通过：$label"; else echo "未通过：$label"; return 1; fi; }
script() { env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin bash "$base/app/deploy/baota/liugong.sh" "$@"; }
sql() { PGPASSWORD=postgres psql -h 127.0.0.1 -U postgres -v ON_ERROR_STOP=1 -qAt "$@"; }

section "准备：宝塔的目录、账号、数据库"
version=$(<.nvmrc)
mkdir -p /www/server/nodejs/v"$version" /www/server/pgsql "$base"
node_dir=$(dirname "$(dirname "$(readlink -f "$(command -v node)")")")
cp -r "$node_dir/." /www/server/nodejs/v"$version"/ && chmod -R a+rX /www
ln -sfn /usr/lib/postgresql/18/bin /www/server/pgsql/bin
id www >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin www
password=$(openssl rand -hex 16)
sql -c "create role liugong login password '$password'" -c "create database liugong_baota owner liugong"

section "安装"
tar -xzf "$package" -C "$base"
cat >"$base/app/.env.local" <<ENV
APP_ENV=staging
APP_BASE_URL=$APP_BASE_URL
LOG_LEVEL=info
DATABASE_URL=postgresql://liugong:$password@127.0.0.1:5432/liugong_baota
NEXT_SERVER_ACTIONS_ENCRYPTION_KEY=$NEXT_SERVER_ACTIONS_ENCRYPTION_KEY
BETTER_AUTH_SECRET=$(openssl rand -base64 32)
MAIL_PRIMARY_URL=log://
MAIL_FROM=no-reply@mail.example.com
INTERNAL_API_TOKEN=$(openssl rand -base64 32)
INTERNAL_API_URL=http://127.0.0.1:52888
COS_SECRET_ID=rehearsal-only
COS_SECRET_KEY=rehearsal-only
COS_REGION=ap-guangzhou
COS_PUBLIC_BUCKET=liugong-public-1250000000
COS_PRIVATE_BUCKET=liugong-private-1250000000
COS_PUBLIC_DOMAIN=$COS_PUBLIC_DOMAIN
COS_PRIVATE_DOMAIN=https://files.example.com
WECOM_WEBHOOK_URL=log://
ENV
script init
check "配置文件只有网站账号可读" test "$(stat -c '%U %a' "$base/app/.env.local")" = "www 600"
# 构建时的临时数据库里没有这句话，能在首页看到说明内容来自真实数据库
marker="演练用的常见问题-$(openssl rand -hex 4)"
sql -d liugong_baota -c "update faqs set question = '$marker ' || sort_order"

section "启动：限制内存，网站 $web_limit、Worker $worker_limit，不许用交换空间"
start() { # start 服务名 内存上限 npm脚本
  systemd-run --quiet --unit="$1" --uid=www --working-directory="$base/app" -p MemoryMax="$2" -p MemorySwapMax=0 \
    -E PATH=/www/server/nodejs/v"$version"/bin:/usr/bin:/bin -E HOME="$base" -E NODE_ENV=production npm run "$3"
}
start_both() { start baota-web "$web_limit" start:2gb; start baota-worker "$worker_limit" worker:2gb; }
stop_both() { systemctl stop baota-web baota-worker; systemctl reset-failed baota-web baota-worker 2>/dev/null || true; }
ready() { for _ in $(seq 60); do curl -fsS -m 5 -o /dev/null http://127.0.0.1:52888/api/health/ready 2>/dev/null && return 0; sleep 1; done; return 1; }
start_both
check "网站和 Worker 就绪" ready
shows_marker() {
  for _ in $(seq 20); do grep -q "$marker" <<<"$(curl -fsS http://127.0.0.1:52888/)" && return 0; sleep 1; done
  return 1
}
check "首页显示的是真实数据库的内容，不是打包时的初始内容" shows_marker

section "Nginx：面板的站点里粘贴配置片段"
mkdir -p /etc/nginx/certs
host=${APP_BASE_URL#https://}
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=$host" -keyout /etc/nginx/certs/a.key -out /etc/nginx/certs/a.crt 2>/dev/null
rm -f /etc/nginx/sites-enabled/default
cp "$base/app/deploy/baota/nginx-limits.conf" /etc/nginx/conf.d/0.liugong-limits.conf
{
  printf 'server {\nlisten 127.0.0.1:8443 ssl;\nserver_name %s;\nssl_certificate /etc/nginx/certs/a.crt;\nssl_certificate_key /etc/nginx/certs/a.key;\nroot %s/app;\n' "$host" "$base"
  # 面板的站点可能带有这类规则
  printf 'location ~ .*\\.(js|css)$ { expires 12h; }\n'
  cat "$base/app/deploy/baota/nginx-site.conf"
  echo '}'
} >/etc/nginx/conf.d/liugong.conf
nginx -t && systemctl restart nginx
site=(--resolve "$host:8443:127.0.0.1" -sk -m 10)
url="https://$host:8443"
code() { curl "${site[@]}" -o /dev/null -w '%{http_code}' "$@"; }
check "首页 200" test "$(code "$url/")" = 200
check "就绪检查对外 404" test "$(code "$url/api/health/ready")" = 404
check "内部接口对外 404" test "$(code -X POST "$url/api/internal/revalidate")" = 404
home=$(curl "${site[@]}" "$url/")
asset=$(grep -m 1 -oE '/_next/static/[^"]+\.js[^"]*' <<<"$home" | sed -n 1p)
check "网页的 JS 能打开（$asset）" test "$(code "$url$asset")" = 200
action=$(node -e '
  const { node } = require("/www/wwwroot/liugong/app/.next/server/server-reference-manifest.json");
  console.log(Object.keys(node).find((id) => node[id].exportedName === "requestCodeAction"));')
reply=$(curl "${site[@]}" "$url/login" -X POST -H "Next-Action: $action" -H "Origin: https://$host" \
  -H "Content-Type: text/plain;charset=UTF-8" --data '[{"email":"user@example.com","consent":"on"}]')
check "经 Nginx 可以获取登录验证码" grep -q '"sender"' <<<"$reply"
flood=$(for _ in $(seq 15); do code -X POST "$url/inquiry"; echo; done)
check "连续提交需求会被限流" grep -q 429 <<<"$flood"

section "压力：10 个并发访问 30 秒"
pids=()
for i in $(seq 10); do
  (
    end=$((SECONDS + 30))
    while ((SECONDS < end)); do
      for path in / /works /services /inquiry /login /staff/login /about; do
        curl -s -o /dev/null -m 10 -w '%{http_code}\n' "http://127.0.0.1:52888$path"
      done
    done >"/tmp/load.$i"
  ) &
  pids+=($!)
done
wait "${pids[@]}"
echo "各状态码的次数：" && cat /tmp/load.* | sort | uniq -c
check "全部返回 200" bash -c "! cat /tmp/load.* | grep -vqx 200"
for unit in baota-web baota-worker; do
  echo "结果：$unit 内存峰值 $(($(systemctl show -p MemoryPeak --value "$unit") / 1024 / 1024)) MB，当前 $(($(systemctl show -p MemoryCurrent --value "$unit") / 1024 / 1024)) MB（含文件缓存）"
done
check "没有因内存不足被结束过" bash -c "systemctl is-active -q baota-web baota-worker && ! journalctl -u baota-web -u baota-worker --no-pager | grep -qiE 'oom|heap out of memory'"

section "管理员和备份"
output=$(script admin admin@example.com 负责人)
check "创建管理员" grep -q "$APP_BASE_URL/staff/set-password#token=" <<<"$output"
openssl req -x509 -newkey rsa:3072 -nodes -days 1 -subj /CN=backup -keyout /tmp/backup.key -out "$base/backup.crt" 2>/dev/null
chmod 644 "$base/backup.crt"
script backup --local-only "$base/backup.crt"
backup=$(find "$base/backups/daily" -name '*.dump.cms' | head -n 1)
sql -c "create database liugong_restored owner liugong"
install -o www -m 400 /tmp/backup.key /dev/shm/backup.key
script run backup-restore --file "$backup" --key /dev/shm/backup.key --database liugong_restored
check "备份能恢复到新库" test "$(sql -d liugong_restored -c "select count(*) from faqs where question like '$marker%'")" -gt 0

section "配置与安装包不一致时拒绝"
cp -p "$base/app/.env.local" /tmp/env
sed -i 's#^COS_PUBLIC_DOMAIN=.*#COS_PUBLIC_DOMAIN=https://other.example.com#' "$base/app/.env.local"
rejects() { ! script run check-env; }
check "图片域名不一致时报错" rejects
cp -p /tmp/env "$base/app/.env.local"

section "更新与回滚"
first=$(<"$base/app/RELEASE")
# 同样的程序换一个版本号，当作新版本
mkdir /tmp/next && tar -xzf "$package" -C /tmp/next
echo rehearsal-2 >/tmp/next/app/RELEASE
tar -czf "$base/liugong-rehearsal-2.tar.gz" -C /tmp/next app
script update
check "已换成新版本" test "$(<"$base/app/RELEASE")" = rehearsal-2
check "更新前备份了数据库" test -s "$base/backups/before-rehearsal-2.dump"
same_version() { ! script update; }
check "重复更新同一版本时拒绝" same_version
stop_both; start_both
check "新版本就绪" ready
echo 不是安装包 >"$base/liugong-broken.tar.gz"
broken() { ! script update; }
check "安装包损坏时报错" broken
check "损坏的安装包不影响当前版本" test "$(<"$base/app/RELEASE")" = rehearsal-2
rm "$base/liugong-broken.tar.gz"
script rollback
check "已换回旧版本" test "$(<"$base/app/RELEASE")" = "$first"
stop_both; start_both
check "旧版本就绪" ready
stop_both
echo && echo "全部通过"
