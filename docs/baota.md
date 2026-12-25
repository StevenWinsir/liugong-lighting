# 宝塔面板部署（2 GB 内存服务器）

适合用宝塔管理、内存只有 2 GB 的服务器，全程在面板里操作。不用宝塔的服务器按[运维手册](runbook.md)第 2 至 4 节部署，**两种方式不要混用**。为什么这样做见[决定 0010](decisions/0010-baota-2gb.md)。

**本文的流程在 GitHub 的临时 Linux 机器上演练过，但那台机器没有安装宝塔面板，还没有在真实的宝塔服务器上执行过。** 面板各版本的菜单名称略有不同，发现出入请直接修正本文。

程序在 GitHub 上构建成安装包，服务器只负责解压和启动。

## 1. 准备

### GitHub 里填三项

仓库 Settings → Secrets and variables → Actions：

| 位置 | 名称 | 值 |
|---|---|---|
| Variables | `APP_BASE_URL` | `https://你的域名`，结尾不带斜杠 |
| Variables | `COS_PUBLIC_DOMAIN` | 公开桶的域名，`https://…`，结尾不带斜杠 |
| Secrets | `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | 32 字节随机数的 Base64，在自己电脑上执行 `openssl rand -base64 32` 生成，另存一份，后面还要用 |

这三项在构建时写进页面，**必须和服务器上的 `.env.local` 完全一致**，修改后要重新打包。不一致时脚本会拒绝安装并指出是哪一项。

### 生成安装包

仓库 Actions → 左侧“宝塔安装包” → Run workflow。只有自动检查（ci）通过的提交才能打包。完成后在该次运行页面底部的 Artifacts 下载 `liugong-….tar.gz`，保留 14 天。

安装包里有加密密钥，不要转发。**不要在电脑上解压再重新压缩**，里面的链接会丢失。

### 面板里装好

| 软件 | 要求 |
|---|---|
| Node 版本管理器 | 安装 `.nvmrc` 里的版本，目前是 26.15.1 |
| PostgreSQL 管理器 | **18.x**，不能用更低的版本 |
| Nginx | 任意稳定版 |
| 进程守护管理器 | 用来运行 Worker |
| Linux 工具箱 | 交换空间（Swap）设为 4096 MB |

## 2. 首次安装

### 第 1 步：数据库

在 PostgreSQL 管理器添加数据库：库名、用户名都用 `liugong`，密码只用字母和数字，编码 UTF8，只允许本机访问。

`liugong` 要是这个库的所有者，否则启用不了搜索用的 `pg_trgm` 扩展。

### 第 2 步：上传程序

1. 在“文件”里新建 `/www/wwwroot/liugong`，上传安装包，解压到当前文件夹，得到 `app` 文件夹。
2. 在 `app` 里新建 `.env.local`，按下面填写。

```ini
APP_ENV=production
APP_BASE_URL=https://你的域名
LOG_LEVEL=info
DATABASE_URL=postgresql://liugong:数据库密码@127.0.0.1:5432/liugong
NEXT_SERVER_ACTIONS_ENCRYPTION_KEY=与 GitHub 里的相同
BETTER_AUTH_SECRET=随机值一
INTERNAL_API_TOKEN=随机值二
INTERNAL_API_URL=http://127.0.0.1:52888
MAIL_PRIMARY_URL=smtps://账号:密码@主机:465
MAIL_BACKUP_URL=smtps://账号:密码@另一台主机:465
MAIL_FROM=发件人邮箱
COS_SECRET_ID=
COS_SECRET_KEY=
COS_REGION=ap-guangzhou
COS_PUBLIC_BUCKET=
COS_PRIVATE_BUCKET=
COS_PUBLIC_DOMAIN=与 GitHub 里的相同
COS_PRIVATE_DOMAIN=
WECOM_WEBHOOK_URL=
WECOM_OPS_WEBHOOK_URL=
```

两个随机值各用 `openssl rand -base64 32` 生成，互不相同。各项说明见 [.env.example](../.env.example)，COS、邮件、企业微信的配置方法见运维手册第 9、10、12 节。

**还没有 COS、邮件、企业微信，只想先看看效果**：`APP_ENV` 填 `staging`，两个邮件变量和两个企业微信变量填 `log://`，COS 的密钥随便填，桶名填 `liugong-public-1250000000` 和 `liugong-private-1250000000`，私有桶域名填 `https://files.example.com`。这时不能上传文件，验证码显示在网站日志里。正式使用前要换新的数据库和随机值。

### 第 3 步：初始化

“计划任务”添加两个 Shell 脚本任务。周期随便选，**添加后立即停用**，只在需要时点“执行”，结果看任务日志。

| 任务名称 | 脚本内容 |
|---|---|
| 刘工-初始化 | `bash /www/wwwroot/liugong/app/deploy/baota/liugong.sh init` |
| 刘工-创建管理员 | `bash /www/wwwroot/liugong/app/deploy/baota/liugong.sh admin 你的邮箱 你的姓名` |

先执行“初始化”，日志最后一行是“初始化完成”。再执行“创建管理员”，把日志里的链接复制到浏览器设置密码。链接 24 小时内有效，只能用一次，用完清空这个任务的日志。

### 第 4 步：启动网站和 Worker

“网站” → “Node 项目” → 添加：

| 项 | 值 |
|---|---|
| 项目目录 | `/www/wwwroot/liugong/app` |
| 启动选项 | `start:2gb` |
| 项目端口 | `52888` |
| 运行用户 | `www` |
| Node 版本 | 26.15.1 |
| 包管理器、安装依赖 | 选“不安装”，安装包已带好依赖。重新安装会占用很多内存 |
| 开机启动 | 开启 |

“进程守护管理器” → 添加：

| 项 | 值 |
|---|---|
| 名称 | `liugong-worker` |
| 启动用户 | `www` |
| 运行目录 | `/www/wwwroot/liugong/app` |
| 启动命令 | `/www/server/nodejs/v26.15.1/bin/node --env-file=.env.local --max-old-space-size=512 --enable-source-maps dist/worker/index.mjs` |
| 进程数量 | `1` |

**Worker 必须运行**，否则通知、图片处理和定时任务都会停。

### 第 5 步：域名、证书、Nginx

1. Node 项目 → 设置 → 域名管理，添加域名；外网映射，开启。
2. SSL，申请证书并开启强制 HTTPS。
3. 在“文件”里把 `app/deploy/baota/nginx-limits.conf` 复制到 `/www/server/panel/vhost/nginx/`。
4. Node 项目 → 设置 → 配置文件：
   - 删掉面板生成的整段 `location / { … }`，在原处粘贴 `app/deploy/baota/nginx-site.conf` 的全部内容。
   - 有按图片、JS、CSS 扩展名匹配的 `location` 时一并删掉。
   - 证书和 `.well-known` 相关的内容保留，证书续期要用。
5. 保存。面板会检查语法，报错时不会生效。

**这一步不能省。** 面板默认的转发可能给域名带上端口号，登录和提交需求会失败；内部接口也没有屏蔽。以后在面板里改动域名、证书后，回来确认这段内容还在。

### 第 6 步：确认

- 打开网站首页，电脑和手机都看一遍。
- 打开 `https://域名/api/health/ready`，应为 404。
- 在“计划任务”临时执行 `curl -s http://127.0.0.1:52888/api/health/ready`，应显示 `"status":"ok"`。
- 填好 COS 后，临时执行 `bash /www/wwwroot/liugong/app/deploy/baota/liugong.sh run cos-check`，应全部通过。
- 在 `/staff/login` 登录后台。

### 第 7 步：备份和告警

对外开放前必须做完。

1. 按运维手册第 5 节“第一次配置”的第 1 至 5 步准备证书、备份桶和子账号。证书放到 `/www/wwwroot/liugong/backup.crt`。
2. 在 `.env.local` 填写 `BACKUP_` 开头的五项，`BACKUP_CERT_FILE` 填上面的路径。
3. 添加计划任务“刘工-备份”，每 30 分钟执行：`bash /www/wwwroot/liugong/app/deploy/baota/liugong.sh backup`。执行一次，到备份桶确认有文件。失败时会发到企业微信。
4. 在面板的监控告警里开启 CPU、内存、磁盘和证书到期提醒。运维手册第 14 节的监控脚本依赖 systemd，宝塔部署不能用；**外部拨测仍然要配置**，它能发现网站停止。

防火墙和云安全组只对外开放 80 和 443。22 和面板端口只允许自己的 IP，5432 和 52888 不开放。

## 3. 更新

1. 在 GitHub 重新执行“宝塔安装包”，下载后上传到 `/www/wwwroot/liugong`，**不用解压**。
2. 执行计划任务“刘工-更新”（首次时添加）：`bash /www/wwwroot/liugong/app/deploy/baota/liugong.sh update`。它自动选最新上传的包，核对配置、备份数据库、升级表结构，再切换文件夹。
3. 日志显示“完成”后，**立即**重启 Node 项目和 `liugong-worker`。重启前的这段时间，部分页面可能打不开。

第 2 步失败时，正在运行的版本不受影响。旧的安装包可以自行删除。

### 换回上一版

执行计划任务“刘工-回滚”：`bash /www/wwwroot/liugong/app/deploy/baota/liugong.sh rollback`，然后重启两个程序。只保留上一个版本，数据库不回退。

## 4. 与运维手册的对应

| 手册里 | 宝塔部署时 |
|---|---|
| `/etc/liugong/app.env` | `/www/wwwroot/liugong/app/.env.local` |
| 重启 `liugong-web`、`liugong-worker` | 重启 Node 项目、进程守护管理器里的 `liugong-worker` |
| `journalctl -u …` | Node 项目的“项目日志”，进程守护管理器的“日志” |
| `npm run files:cleanup -- 参数` 等命令 | 计划任务里执行 `liugong.sh run files-cleanup 参数`。可用的还有 `works-import`、`backup-restore`、`cos-check`、`db-seed` |
| `/srv/liugong/backups` | `/www/wwwroot/liugong/backups` |

日志要保留不少于 6 个月（handoff 16.2），在面板里设置日志切割的保留份数。

## 5. 内存

在 GitHub 的 Linux 机器上，10 个并发访问 30 秒，不使用交换空间：

| 程序 | 内存峰值 |
|---|---|
| 网站 | 296 MB |
| Worker | 143 MB |

没有包括 PostgreSQL、Nginx、宝塔面板和其他网站。

- 处理图片时 Worker 会短时间升高。接近 4000 万像素的 WebP 加水印时约 0.9 GB（本机测得），所以必须有交换空间。大图建议用 JPG 或 PNG。
- 服务器上还有别的网站时，看面板首页：平时内存超过 85%，或交换空间一直在用，就需要升级内存。

## 6. 常见问题

| 现象 | 处理 |
|---|---|
| 项目启动后马上停止 | 看项目日志。“环境变量校验未通过”会列出变量名 |
| 提示“配置与安装包不一致” | 按提示改 `.env.local`，或改 GitHub 里的值后重新打包 |
| 提示没有权限启用 `pg_trgm`，或扩展不存在 | 前者用数据库管理员在该库执行 `create extension pg_trgm`；后者说明安装的 PostgreSQL 没有带扩展，需要补装 |
| 登录或提交需求提示失败，页面能打开 | 第 5 步的 Nginx 配置没有粘贴，或被面板覆盖 |
| 页面没有样式 | 配置文件里还有按 JS、CSS 扩展名匹配的 `location`，删掉 |
| 官网显示的是初始内容 | 网站启动后会自动刷新。看项目日志有没有“启动后已刷新官网内容”；没有时核对 `INTERNAL_API_URL` |
