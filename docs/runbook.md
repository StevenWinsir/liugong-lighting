# 运维手册

R1 初稿，R6、R8 完善。**本手册的首次安装步骤尚未在真实测试服务器上执行过**，只在 GitHub Actions 的临时 Linux 机器上用 `deploy/rehearsal.sh` 演练过主要流程。第一次在测试服务器上执行时，发现出入请直接修正本文件。

## 1. 目录与账号

| 位置 | 内容 | 权限 |
|---|---|---|
| `/srv/liugong/repo` | 代码仓库，只用来拉取 | liugong |
| `/srv/liugong/releases/<时间>-<提交号>` | 每次发布一个文件夹，保留最近 5 个 | liugong |
| `/srv/liugong/current` | 指向正在运行的版本 | root |
| `/srv/liugong/backups` | 结构变更前的数据库备份 | liugong，700 |
| `/srv/liugong/releases.log` | 发布与回滚记录 | root |
| `/etc/liugong/app.env` | 环境变量，Web 与 Worker 共用 | liugong，400 |

程序以 `liugong` 账号运行，该账号不能登录。

## 2. 首次安装（Ubuntu 24.04）

1. 设置时区：`timedatectl set-timezone Asia/Shanghai`。
2. 安装 `nginx`、`postgresql-client-18`（Ubuntu 24.04 自带的版本较旧，须先添加 PostgreSQL 官方软件源；版本低于数据库时 `pg_dump` 会拒绝备份）、`git`、`curl`、`apache2-utils`。
3. 从 Node.js 官网下载 `.nvmrc` 指定版本的 Linux x64 包，解压到 `/opt/node`，并把 `node`、`npm`、`npx` 链接到 `/usr/local/bin`。
4. 创建运行账号：`useradd --system --home-dir /srv/liugong --create-home --shell /usr/sbin/nologin liugong`。
5. 为该账号生成只读的 GitHub 部署密钥（仓库 Settings → Deploy keys，不勾选写权限），再以该账号把仓库克隆到 `/srv/liugong/repo`，并建立 `/srv/liugong/releases`。
6. 按 `.env.example` 填写 `/etc/liugong/app.env`，所有者设为 liugong，权限设为 400。测试环境 `APP_ENV=staging`。
7. 把 `deploy/systemd/*.service` 复制到 `/etc/systemd/system/`，`journald-liugong.conf` 复制到 `/etc/systemd/journald.conf.d/`。然后执行 `systemctl daemon-reload`、`systemctl restart systemd-journald`、`systemctl enable liugong-web liugong-worker`。
8. 建立 `/etc/nginx/certs`、`/etc/nginx/liugong.d`、`/etc/nginx/liugong-html`，放入证书和 `deploy/nginx/maintenance.html`；把 `deploy/nginx/liugong.conf` 中的 `example.com` 换成真实域名后放到 `/etc/nginx/conf.d/`，并删除系统自带的默认站点。
9. **仅测试环境**：把 `deploy/nginx/staging.conf` 放到 `/etc/nginx/liugong.d/`，用 `htpasswd` 设置访问密码。
10. `nginx -t` 通过后重启 Nginx。把 `/etc/logrotate.d/nginx` 的保留时长改为不少于 6 个月。
11. 首次发布完成后创建第一个管理员（见第 8 节）。
12. 防火墙与云安全组只开放 80 和 443；22 端口只允许密钥登录并限制来源 IP。5432 和 52888 不开放。

## 3. 发布

先在 GitHub 确认该提交的 CI 全部通过，然后在服务器执行：

```bash
sudo /srv/liugong/repo/deploy/bin/release.sh --ci-confirmed
```

默认发布 `origin/main`，也可以在后面写提交号。脚本依次完成：拉取、按锁文件安装、有结构变更时备份、迁移、构建、切换并重启、就绪检查、记录、清理旧版本。

- 切换之前任何一步失败，旧版本不受影响，修复后重新执行即可。
- 切换后 90 秒内没有就绪，脚本自动退回上一版本。
- 脚本自身取自 `repo` 的工作目录。`deploy/` 有改动时，先执行 `sudo -u liugong git -C /srv/liugong/repo pull`。

**首次发布后，以及从 R4 升级到 R5 后**，再写入一次基础数据（四项服务、常见问题）。可以重复执行，不会覆盖改过的内容：

```bash
sudo systemd-run --quiet --wait --pipe --collect --uid=liugong --working-directory=/srv/liugong/current -p EnvironmentFile=/etc/liugong/app.env -E PATH=/usr/local/bin:/usr/bin:/bin -E HOME=/srv/liugong npm run db:seed
```

页面最多一小时后更新。要立即生效，再发布一次。

## 4. 回滚

```bash
sudo /srv/liugong/repo/deploy/bin/rollback.sh
```

回到上一个版本；也可以指定 `releases` 下的文件夹名。**数据库不回退**，因此迁移必须兼容旧版本（handoff 11.5）。

## 5. 恢复数据库

备份为 `pg_dump` 自定义格式。先恢复到新库核对，不要直接覆盖正在使用的库：

```bash
pg_restore --no-owner --dbname=新库名 /srv/liugong/backups/文件名.dump
```

## 6. 密钥轮换

| 密钥 | 步骤 | 影响 |
|---|---|---|
| 数据库密码 | 数据库改密码 → 修改 `app.env` → 重启两个服务 | 重启期间短暂中断 |
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | 修改 `app.env` → **重新发布**（该值在构建时写入，只重启无效） | 停留在旧页面的用户需要刷新 |
| `BETTER_AUTH_SECRET` | 修改 `app.env` → 重启 Web → 用第 8 节的命令加 `--reset-two-factor` 重置自己，再在“成员”页面重置其他人 | 所有人退出登录；已开启的两步验证和备用码全部作废，须重新开启 |
| COS 子账号密钥 | 在访问管理中为同一子账号新建一对密钥 → 修改 `app.env` → 重启两个服务 → 按第 10 节运行检查 → 禁用旧密钥，观察一天后删除 | 无中断。正在上传的文件会自动换新凭证继续 |
| `INTERNAL_API_TOKEN` | 修改 `app.env` → 同时重启两个服务 | 无 |
| 企业微信机器人地址 | 在群里删除旧机器人并新建 → 修改 `app.env` → 重启两个服务 | 期间的群消息会重试 |
| 邮件服务密码 | 在服务商后台重置 → 修改 `MAIL_PRIMARY_URL` 或 `MAIL_BACKUP_URL` → 重启 Web | 重启期间短暂中断 |

密钥一旦进入 Git 历史，删除文件没有用，必须立即轮换。

## 7. 常见故障

| 现象 | 查看 | 处理 |
|---|---|---|
| 服务反复重启 | `journalctl -u liugong-web -u liugong-worker -n 100` | 出现“环境变量校验未通过”时，按列出的变量名修改 `app.env` |
| 就绪检查 `database: fail` | 日志中“就绪检查失败”一行 | 检查数据库与网络，恢复后自动就绪，不需要重启 |
| 就绪检查 `worker: stale` | `systemctl status liugong-worker` | Worker 超过 60 秒没有心跳，或运行的版本与 Web 不一致，看它的日志 |
| 用户报来追踪编号 | `journalctl -u liugong-web \| grep 编号` | 同一行有请求编号，可再查该请求的其他日志 |
| 网站一直显示“正在更新” | `systemctl status liugong-web` | Web 没有启动，按第一行处理 |
| 客户收不到验证码 | `journalctl -u liugong-web \| grep mail_` | 有 `mail_primary_failed`：主服务故障，已自动改用备用，到服务商后台查原因；同时有 `mail_backup_failed`：两个都失败，客户会看到“邮件暂时发不出去”。没有报错时，让客户查垃圾箱，并核对第 9 节的域名认证 |
| 大量 429 | Nginx 访问日志 | 同一 IP 提交过于频繁。确属正常使用（如多人共用一个出口）时，调大 `liugong.conf` 的 `rate` 或 `burst` |
| 有人尝试越权 | `journalctl -u liugong-web \| grep access_denied` | 日志含用户编号和所做的操作，按编号在“成员”页面或数据库中核对 |

| 企业微信收到“系统异常” | 后台“任务”页，或 `journalctl -u liugong-worker \| grep job_failed` | 看失败原因，处理后在页面上点“重试”。邮件失败时改用电话联系客户 |
| 通知标为“结果不明” | 后台“任务”页 | 发送途中程序被中断。先问对方是否收到，没有再点“重发” |
| 上传到最后一步失败，小文件正常 | 浏览器控制台 | 跨域规则没有暴露 ETag，见第 10 节 |
| 上传提示“存储服务拒绝了这次上传” | `journalctl -u liugong-web \| grep 存储服务` | 按错误码核对子账号权限和存储桶名称，运行第 10 节的检查 |
| 文件清理停止 | 告警中写明“超过 200 个” | 见第 11 节 |

就绪检查只能在服务器本机访问：

```bash
curl http://127.0.0.1:52888/api/health/ready
```

## 8. 管理员账号

创建第一个管理员，或给已有管理员重发设置密码的链接：

```bash
sudo systemd-run --quiet --wait --pipe --collect --uid=liugong --working-directory=/srv/liugong/current -p EnvironmentFile=/etc/liugong/app.env -E PATH=/usr/local/bin:/usr/bin:/bin -E HOME=/srv/liugong npm run admin:create -- --email 邮箱 --name 姓名
```

链接只显示一次，24 小时内有效，由本人在自己的浏览器打开，不要通过聊天工具转发。唯一的管理员丢失手机且没有备用码时，在末尾加 `--reset-two-factor`。

其他成员的新增、停用、重发链接、重置两步验证都在后台“成员”页面操作，全部记入审计日志。

## 9. 发信域名认证

登录依赖邮件，三项认证缺一不可。使用专门的发信子域名（例如 `mail.example.com`），与办公邮箱分开。具体的值由邮件服务商后台给出，下面只说明每项的位置和写法。

| 认证 | 解析记录 | 说明 |
|---|---|---|
| SPF | 在发信子域名上加 TXT，形如 `v=spf1 include:服务商给的域名 -all` | 声明谁可以用这个域名发信。同一域名只能有一条 SPF；主备两个服务用同一子域名时，把两个 `include` 写进同一条 |
| DKIM | 在 `选择器._domainkey.发信子域名` 上加 TXT，值为服务商给的公钥 | 给邮件签名。主备服务各自一个选择器，两条可以并存 |
| DMARC | 在 `_dmarc.发信子域名` 上加 TXT，先用 `v=DMARC1; p=none; rua=mailto:接收报告的邮箱`，观察两周无误后改为 `p=quarantine` | 告诉收件方认证不通过时怎么处理 |

配置后检查：

1. 用 `dig +short TXT 域名` 核对三条记录已生效。
2. 给 QQ 邮箱和 Outlook 各发一封验证码，查看邮件原文，`spf`、`dkim`、`dmarc` 三项都应为 `pass`。
3. 按 R3-T13 向六类邮箱各发 5 封，记录到达时间和是否进入垃圾箱。

连接地址写成 `smtps://账号:密码@主机:465`，账号和密码中的特殊字符要做网址编码，例如 `@` 写成 `%40`。改完重启 Web，并实际获取一次验证码。

## 10. 腾讯云 COS

**以下步骤尚未在真实账号上执行过**，程序只在本机替身上测试。第一次配置时发现出入请直接修正。测试环境和生产环境各做一遍，桶和密钥都不能共用。

### 存储桶

| 项 | 公开桶（官网图片） | 私有桶（客户资料） |
|---|---|---|
| 访问权限 | 公有读私有写 | 私有读写 |
| 自定义域名 | 绑定并开启 CDN，例如 `static.域名` | 绑定，不开 CDN，例如 `files.域名` |
| 版本控制 | 不开 | **开启**，误删可以恢复 |
| 跨域规则 | 不需要 | 见下 |
| 防盗链 | 白名单填本站域名，**允许空 Referer**（微信和部分浏览器不带） | 不设，靠签名链接 |
| 生命周期 | 不设 | 历史版本 30 天后删除；未完成的分块 7 天后删除 |

自定义域名须已备案并配好 HTTPS 证书。没有自定义域名时，浏览器打开图片和 PDF 会变成下载。

私有桶开启版本控制后，清理任务删除的文件会变成历史版本，继续占用空间，所以必须设置历史版本的生命周期。它同时决定误删后还能恢复多久。

### 私有桶的跨域规则

| 项 | 值 |
|---|---|
| 来源 Origin | 网站完整地址，例如 `https://example.com`，不带斜杠，不能写 `*` |
| 方法 | GET、PUT、POST、HEAD、DELETE |
| Allow-Headers | `*` |
| Expose-Headers | `ETag`、`x-cos-request-id`、`x-cos-hash-crc64ecma` |
| 缓存时间 | 600 秒 |

漏掉 `ETag` 时，小文件正常，20 MB 以上的文件会在最后合并时失败。

### 子账号

在访问管理中新建只能编程访问的子账号，不要使用主账号密钥。自定义策略只授权两个桶，把地域、APPID、桶名换成实际的值：

| 资源 | 动作 |
|---|---|
| 两个桶内的全部对象 `qcs::cos:地域:uid/APPID:桶名/*` | `name/cos:PutObject`、`GetObject`、`HeadObject`、`DeleteObject`、`InitiateMultipartUpload`、`UploadPart`、`ListParts`、`CompleteMultipartUpload`、`AbortMultipartUpload` |
| 私有桶 | `name/cos:ListMultipartUploads` |
| `*` | `name/sts:GetFederationToken`，用来签发上传用的临时凭证 |

临时凭证的权限不会超过子账号本身，所以上传需要的动作必须先授给子账号。

### 检查

填好 `app.env` 后，在服务器执行。它只写入和删除自己的几个小文件：

```bash
sudo systemd-run --quiet --wait --pipe --collect --uid=liugong --working-directory=/srv/liugong/current -p EnvironmentFile=/etc/liugong/app.env -E PATH=/usr/local/bin:/usr/bin:/bin -E HOME=/srv/liugong npm run cos:check
```

全部通过后，在控制台确认版本控制、防盗链、生命周期，并设置费用告警和公开桶的流量告警。

## 11. 后台任务与文件清理

任务由 Worker 执行，状态在后台“任务”页查看。定时任务：每小时清理没传完的文件，每天 0 点 1 分撤下授权到期的真实项目，每天 3 点清理无引用和已删除满 30 天的文件，每天 4 点清理过期会话等数据。

- Worker 被强制结束时，正在执行的任务约 1 至 2 分钟后自动重做，不需要处理。
- 一次符合清理条件的文件超过 200 个时，一个都不删并告警。先查原因：是正常积累，还是程序或数据出错。

列出清单，只看不删：

```bash
sudo systemd-run --quiet --wait --pipe --collect --uid=liugong --working-directory=/srv/liugong/current -p EnvironmentFile=/etc/liugong/app.env -E PATH=/usr/local/bin:/usr/bin:/bin -E HOME=/srv/liugong npm run files:cleanup -- --plan expired --limit 1000
```

逐项核对无误后，在末尾加 `--confirm` 执行。`--plan unfinished` 处理没传完的文件。误删私有桶的文件时，在 COS 控制台的历史版本中恢复对象；数据库记录需从备份中找回。

## 12. 企业微信通知

1. 在业务群添加群机器人，把地址填入 `WECOM_WEBHOOK_URL`。
2. 另建运维群并添加机器人，填入 `WECOM_OPS_WEBHOOK_URL`。不填时，任务失败告警会发到业务群。
3. 重启两个服务。测试环境可在 `/design-system/services` 登录后点“发一条测试告警”验证。

机器人地址等同密钥，拿到的人都能往群里发消息，不要截图外传。每个机器人每分钟最多 20 条，超出的会自动重试。

## 13. 录入作品

素材和 `work.json` 的写法见[作品录入说明](works/README.md)。**本节的步骤还没有在真实服务器上执行过。**

把作品文件夹传到服务器的 `/srv/liugong/works-import`，所有者设为 liugong，权限设为 700。先检查，不写入：

```bash
sudo systemd-run --quiet --wait --pipe --collect --uid=liugong --working-directory=/srv/liugong/current -p EnvironmentFile=/etc/liugong/app.env -E PATH=/usr/local/bin:/usr/bin:/bin -E HOME=/srv/liugong npm run works:import -- --dir /srv/liugong/works-import
```

核对后，在末尾加 `--reviewer 管理员邮箱 --confirm` 执行。录入完成并在网站上核对无误后，删除服务器上的这个文件夹，原件由工作室保管。

| 现象 | 处理 |
|---|---|
| 录入成功但页面没变 | Worker 没有运行，或刷新任务失败。看后台“任务”页，或 `journalctl -u liugong-worker` |
| 图片打不开 | 公开桶的自定义域名、防盗链是否按第 10 节配置 |
| 换了公开桶的域名 | 修改 `COS_PUBLIC_DOMAIN` 后要**重新发布**，图片地址在构建时写进了页面 |
