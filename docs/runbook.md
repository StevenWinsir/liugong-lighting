# 运维手册

R1 初稿，R6 补充备份、监控和上线检查，R8 定稿。**本手册的首次安装步骤尚未在真实测试服务器上执行过**，只在 GitHub Actions 的临时 Linux 机器上用 `deploy/rehearsal.sh` 演练过主要流程。第一次在测试服务器上执行时，发现出入请直接修正本文件。

**用宝塔面板的服务器**按[宝塔面板部署](baota.md)安装、更新和回滚，本手册第 2、3、4、14 节不适用。

账号、续费日期和已知问题见[移交清单](handover.md)。只想发布或回滚的，直接看第 3、4 节。

## 1. 目录与账号

| 位置 | 内容 | 权限 |
|---|---|---|
| `/srv/liugong/repo` | 代码仓库，只用来拉取 | liugong |
| `/srv/liugong/releases/<时间>-<提交号>` | 每次发布一个文件夹，保留最近 5 个 | liugong |
| `/srv/liugong/current` | 指向正在运行的版本 | root |
| `/srv/liugong/backups` | 结构变更前的数据库备份，30 天后清理 | liugong，700 |
| `/srv/liugong/backups/daily` | 每半小时一份加密备份。近两天全部保留，更早的每天留第一份，共 30 天 | liugong，700 |
| `/srv/liugong/releases.log` | 发布与回滚记录 | root |
| `/etc/liugong/app.env` | 环境变量，Web、Worker、备份和监控共用 | liugong，400 |
| `/etc/liugong/backup.crt` | 加密备份用的证书，不是密钥 | liugong，400 |
| `/var/lib/liugong-monitor` | 监控的状态，删掉后重新计数 | liugong |

程序以 `liugong` 账号运行，该账号不能登录。

## 2. 首次安装（Ubuntu 24.04）

1. 设置时区：`timedatectl set-timezone Asia/Shanghai`。
2. 安装 `nginx`、`postgresql-client-18`（Ubuntu 24.04 自带的版本较旧，须先添加 PostgreSQL 官方软件源；版本低于数据库时 `pg_dump` 会拒绝备份）、`git`、`curl`、`apache2-utils`。
3. 从 Node.js 官网下载 `.nvmrc` 指定版本的 Linux x64 包，解压到 `/opt/node`，并把 `node`、`npm`、`npx` 链接到 `/usr/local/bin`。
4. 创建运行账号：`useradd --system --home-dir /srv/liugong --create-home --shell /usr/sbin/nologin liugong`。
5. 为该账号生成只读的 GitHub 部署密钥（仓库 Settings → Deploy keys，不勾选写权限），再以该账号把仓库克隆到 `/srv/liugong/repo`，并建立 `/srv/liugong/releases`。
6. 按 `.env.example` 填写 `/etc/liugong/app.env`，所有者设为 liugong，权限设为 400。测试环境 `APP_ENV=staging`。
7. 把 `deploy/systemd/` 里的 `*.service` 和 `*.timer` 复制到 `/etc/systemd/system/`，`journald-liugong.conf` 复制到 `/etc/systemd/journald.conf.d/`。然后执行 `systemctl daemon-reload`、`systemctl restart systemd-journald`、`systemctl enable liugong-web liugong-worker`。
8. 建立 `/etc/nginx/certs`、`/etc/nginx/liugong.d`、`/etc/nginx/liugong-html`，放入证书和 `deploy/nginx/maintenance.html`；把 `deploy/nginx/liugong.conf` 中的 `example.com` 换成真实域名后放到 `/etc/nginx/conf.d/`，并删除系统自带的默认站点。
9. **仅测试环境**：把 `deploy/nginx/staging.conf` 放到 `/etc/nginx/liugong.d/`，用 `htpasswd` 设置访问密码。
10. `nginx -t` 通过后重启 Nginx。把 `/etc/logrotate.d/nginx` 的保留时长改为不少于 6 个月。
11. 首次发布完成后创建第一个管理员（见第 8 节）。
12. 按第 5 节配置自动备份，按第 14 节启用监控。**两项都做完并各自测试过，才能对外开放。**
13. 防火墙与云安全组只开放 80 和 443；22 端口只允许密钥登录并限制来源 IP。5432 和 52888 不开放。

从 R6 起，迁移会启用数据库自带的 `pg_trgm` 扩展，用于后台搜索。数据库的所有者就能启用；云数据库提示没有权限时，先用管理账号在该库执行 `create extension pg_trgm`，再发布。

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

## 5. 备份与恢复

数据最多丢 1 小时，2 小时内恢复服务（R8-T8）。**没有演练过的备份等于没有备份。** 上线前按本节恢复一次，以后每季度一次，结果填进本节末尾的表。

| 对象 | 做法 | 保留 |
|---|---|---|
| 数据库，误操作时回到某个时间点 | 使用腾讯云数据库自带的每日备份和时间点恢复，在控制台开启 | 30 天 |
| 数据库，异地 | 每小时的整点和半点由 `liugong-backup.timer` 导出、加密，存本机一份，再传到另一地域的桶 | 本机近两天全部保留，更早的每天一份，共 30 天；异地 90 天 |
| 客户文件 | 私有桶开启版本控制和跨地域复制 | 历史版本 30 天 |
| `app.env` | 每次修改后，由负责人加密离线保存一份 | 长期 |

数据库装在自己的服务器上时，没有时间点恢复，最多丢半小时的数据，外加备份本身用的时间。服务器整机损坏时，用异地桶里的那份。仍然建议用云数据库，可以恢复到任意一分钟。

备份文件约为数据库大小的七分之一。异地桶每天多 48 份，保留 90 天约 4300 份。刚上线时一共不到 1 GB；到 1 万客户、3 万询单的规模，每份约 45 MB，异地约 190 GB，本机约 6 GB。那时留意存储费用，要减少份数，改 `liugong-backup.timer`，并同时修改 `deploy/bin/monitor.sh` 里的 70 分钟。

### 第一次配置

1. **负责人在自己的电脑上**生成一对证书和私钥，提示时设置私钥密码：

   ```bash
   openssl req -x509 -newkey rsa:4096 -sha256 -days 3650 -subj "/CN=liugong-backup" -keyout backup.key -out backup.crt
   ```

2. `backup.crt` 放到服务器的 `/etc/liugong/backup.crt`。它只能加密，不能解密。
3. **`backup.key` 和密码离线保存两份，不放服务器、不放代码仓库、不通过聊天工具发送。丢了它，所有备份都打不开。**
4. 在与正式桶**不同的地域**新建一个私有桶，用来放备份。设置生命周期：90 天后删除。
5. 新建一个只能编程访问的子账号，只授权 `name/cos:PutObject`，资源为备份桶。这样服务器被入侵时，对方也删不掉已有的备份。
6. 在 `app.env` 填写 `BACKUP_` 开头的五项，然后立即执行一次并启用定时：

   ```bash
   sudo systemctl start liugong-backup && sudo systemctl enable --now liugong-backup.timer
   ```

7. 到备份桶确认多了两个文件：`.dump.cms` 是加密的备份，`.dump.cms.json` 是说明，写有每张表的行数，不含客户资料。

**备份没有成功时**：看 `journalctl -u liugong-backup -n 50`。常见原因是 `pg_dump` 版本低于数据库、备份桶名称或子账号权限不对、磁盘满了。处理后重新执行第 6 步的命令。

### 恢复

恢复到一个新库，核对后再切换，不碰正在使用的库。

1. 从备份桶下载 `.dump.cms` 和同名的 `.dump.cms.json`，放进服务器的同一个文件夹，所有者设为 liugong。本机还有备份时，直接用 `/srv/liugong/backups/daily` 里的。
2. 把私钥临时放到服务器，例如 `/dev/shm/backup.key`，所有者 liugong、权限 400。这个位置在内存里，不会写进磁盘。先去掉密码：`openssl pkey -in backup.key -out /dev/shm/backup.key`。
3. 新建一个空库，所有者与原库相同。
4. 恢复并核对：

   ```bash
   sudo systemd-run --quiet --wait --pipe --collect --uid=liugong --working-directory=/srv/liugong/current -p EnvironmentFile=/etc/liugong/app.env -E PATH=/usr/local/bin:/usr/bin:/bin -E HOME=/srv/liugong npm run backup:restore -- --file 备份文件.dump.cms --key /dev/shm/backup.key --database 新库名
   ```

   程序先完整解密一遍，再写入新库，然后逐表核对行数，并显示用时。有一张表不一致就会报错。提示“备份无法解密”时，是私钥拿错了，或者第 2 步没有去掉密码；这时新库还是空的，换上正确的私钥重新执行即可。
5. 需要切换时，把 `app.env` 里 `DATABASE_URL` 的库名换成新库，重启 `liugong-web` 和 `liugong-worker`，再抽查首页、登录和询单。
6. **删掉服务器上的私钥**：`sudo rm /dev/shm/backup.key`。
7. **把备份之后注销的客户再注销一次。** 恢复会把他们的个人信息带回来。原库还能打开时，在后台“审计”找“注销客户账号”的记录；打不开时，在邮件服务商后台查备份时间之后标题含“账号已注销”的邮件。再到后台对应的客户页点“代客户注销账号”。
8. 到腾讯云 COS 核对：备份之后上传的文件还在桶里，但数据库没有记录，需要客户或成员重新上传。

数据库整个丢失时也按上面的步骤做，库名可以沿用原来的。先停掉 `liugong-backup.timer`，恢复后再启动，避免把空库备份上去。

发布前自动做的备份没有加密，只留在服务器上，用 `pg_restore --no-owner --dbname=新库名 文件名.dump` 恢复。

### 恢复演练记录

| 日期 | 环境 | 数据量 | 恢复用时 | 结果 |
|---|---|---|---|---|
| 2026-12-24 | GitHub 临时 Linux 机器，部署演练 | 39 张表、97 行 | 0.3 秒 | 行数一致，切换到新库后网站正常 |
| 2026-12-24 | GitHub 临时 Linux 机器，**删除整个库** | 59 张表，约 110 行 | 连同重启共 4 秒 | 备份之前的数据都在，网站恢复正常 |
| 2026-12-24 | 开发电脑，脚本生成的数据 | 2 万条询单，共 14.5 万行，备份文件 7.5 MB | 0.9 秒 | 行数一致 |
| 2026-12-24 | 开发电脑，**删除整个库** | 1 万客户、3.6 万询单，共 75 万行，备份文件 45 MB | 2.8 秒，连同重启共 4 秒 | 行数一致，网站恢复正常 |

恢复用时不含下载备份和人工操作。发布流程的演练在每次修改部署脚本时由 GitHub 自动执行，包括删除整个数据库再恢复。

**真实服务器上还没有演练过**，上线前必须补一次。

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
| 大量 429 | Nginx 访问日志 | 同一 IP 提交过于频繁，其中提交需求单独限为每分钟 6 次。确属正常使用（如多人共用一个出口）时，调大 `liugong.conf` 的 `rate` 或 `burst` |
| 有人尝试越权 | `journalctl -u liugong-web \| grep access_denied` | 日志含用户编号和所做的操作，按编号在“成员”页面或数据库中核对 |
| 企业微信收到“系统异常” | 后台“任务”页，或 `journalctl -u liugong-worker \| grep job_failed` | 看失败原因，处理后在页面上点“重试”。邮件失败时改用电话联系客户 |
| 通知标为“结果不明” | 后台“任务”页 | 发送途中程序被中断。先问对方是否收到，没有再点“重发” |
| 上传到最后一步失败，小文件正常 | 浏览器控制台 | 跨域规则没有暴露 ETag，见第 10 节 |
| 上传提示“存储服务拒绝了这次上传” | `journalctl -u liugong-web \| grep 存储服务` | 按错误码核对子账号权限和存储桶名称，运行第 10 节的检查 |
| 客户说提交不了需求 | 问清客户看到的提示 | 同一邮箱每天 5 次、同一 IP 每小时 10 次是上限。确属正常客户时，由客服在后台代为录入 |
| 收到很多垃圾询单 | 后台“询单” | 在“设置”里打开“提交需求须先验证邮箱”，立即生效；过后再关闭 |
| 在后台改了内容，官网没变 | 浏览器强制刷新；`journalctl -u liugong-web \| grep -i error` | 保存后应立即更新。仍然不变时重新发布一次，并把操作步骤告诉开发人员 |
| 页面缺少图片，浏览器控制台提示 Content Security Policy | `app.env` 的 COS 域名 | 页面只允许加载本站和两个存储桶。换了域名要重新发布 |
| 文件清理停止 | 告警中写明“超过 200 个” | 见第 11 节 |
| 客户说款已付清，仍下载不了正式版 | 后台项目的“合同与收款” | 每个节点都要收齐，成果要由客户确认过；项目完结满 12 个月后会自动停止，由管理员重新放行 |
| 看板或收款的数字和预想的不同 | 看板下方的“统计口径” | 没有登记合同的项目不计入应收；已终止的项目不计入。逐条核对时用“导出收款” |
| 导出提示超过 50,000 行 | 看板 | 填开始和结束日期，分段导出 |
| 客户要求注销，提示还有没结束的项目 | 后台客户页 | 先把项目完结或终止，再代为注销 |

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

任务由 Worker 执行，状态在后台“任务”页查看。定时任务：每小时清理没传完的文件，每小时把过了有效期的报价改为已过期，每天 9 点发出询单、报价、项目和收款的提醒，每天 0 点 1 分撤下授权到期的真实项目，每天 3 点清理无引用和已删除满 30 天的文件，每天 4 点清理过期会话等数据，并给到期的询单去除个人信息（没有成交、24 个月没有进展）。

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

## 14. 监控与告警

`liugong-monitor.timer` 每分钟检查一次，异常发到企业微信运维群。它不依赖网站和 Worker，两者都停了照样能告警。启用并发一条测试消息：

```bash
sudo systemctl enable --now liugong-monitor.timer
```

```bash
sudo systemd-run --quiet --wait --pipe --collect --uid=liugong -p EnvironmentFile=/etc/liugong/app.env -p StateDirectory=liugong-monitor /srv/liugong/current/deploy/bin/monitor.sh --test
```

| 检查 | 什么时候告警 | 怎么处理 |
|---|---|---|
| 就绪检查、网站首页 | 连续 3 分钟不正常 | 第 7 节 |
| Worker | 停止超过 5 分钟 | 第 7 节 |
| 服务端错误 | 5 分钟内超过 10 次 | `journalctl -u liugong-web -u liugong-worker -p err --since -10min` |
| 任务失败、通知结果不明 | 出现就告警，由 Worker 发出 | 后台“任务”页 |
| 邮件 | 1 小时内有一次失败或切换到备用 | 第 7 节“客户收不到验证码” |
| CPU、内存、磁盘 | 连续 10 分钟超过 85% | 见下 |
| HTTPS 证书 | 剩 30 天提醒一次，剩 7 天起反复提醒 | 见下 |
| 数据库备份 | 超过 70 分钟没有新备份，或当次失败 | 第 5 节 |

同一个问题持续存在时，每 6 小时再提醒一次；恢复后发一条“已恢复”。邮件的规则比 handoff 20.7 更严：首发时邮件量小，成功率没有参考意义，所以有一次失败就提醒。

**占用过高**：先看是谁占的，`top` 看 CPU 和内存，`sudo du -xh --max-depth=2 /srv /var | sort -h | tail` 看磁盘。旧版本和旧备份会自动清理，磁盘仍然不够时扩容，不要手工删除 `/srv/liugong/releases` 里正在使用的版本。

**证书**：在腾讯云申请新证书，覆盖 `/etc/nginx/certs` 里的两个文件，执行 `sudo nginx -t && sudo systemctl reload nginx`。两个存储桶的自定义域名和 CDN 各有自己的证书，监控查不到，要在腾讯云控制台开启自动续期或到期提醒。

### 要在控制台配置的

下面几项服务器自己查不到，上线前配置好，并各自触发一次：

| 事项 | 在哪里配置 |
|---|---|
| 从外部每分钟访问 `https://域名/api/health/live`，连续 3 次失败就通知 | 腾讯云“云拨测”或同类服务。服务器整机宕机、断网、域名解析出错，只有它能发现 |
| 域名到期、云服务器和数据库到期，提前 30 天和 7 天 | 腾讯云消息中心，接收人至少两位；同时开启自动续费 |
| 费用告警：COS、CDN、邮件 | 腾讯云费用中心的预算告警；公开桶另设流量告警 |

## 15. 上线检查（handoff 第 21 章）

上线前由负责人和开发人员一起逐项执行，结果填进当轮的交接记录。

| 检查项 | 怎么做 |
|---|---|
| 占位内容已清除 | 正式环境拒绝录入占位素材。再逐页看一遍，搜索“占位”“演示”“待补充” |
| 作品合格 | 后台“内容”页逐套打开，核对评分、授权、类型；每套都有[终审签字表](works/README.md) |
| 作品说明 | 后台“设置”填好定稿文本；客服给自己的邮箱发一次，确认收到 |
| 电话、微信、地址 | 用手机点一次拨号，用微信扫一次二维码 |
| 隐私政策、用户协议 | 填写生效日期后，页面不再显示“这是草稿” |
| 备案号 | 页脚显示，点击能打开工信部网站 |
| 没有默认账号和调试页 | “成员”页核对每个人；访问 `/design-system` 应为 404 |
| 管理员已开启两步验证 | 没有开启时进不了后台，程序强制 |
| 只开放 80 和 443 | 从另一台电脑执行 `nmap -Pn -p- 服务器IP` |
| 安全响应头和 HTTPS 评级 | `curl -sI https://域名/`；再用 SSL Labs 评级，应为 A 以上 |
| 仓库历史没有密钥 | CI 的 gitleaks 每次扫描全部历史 |
| 依赖漏洞 | `npm audit --omit=dev`，结果登记在交接记录 |
| 端到端走一遍 | 用测试邮箱走：看官网 → 提交需求并传附件 → 后台分派、请客户补充 → 客户登录补充 → 关闭。完成后标为“无效” |
| 邮件和企业微信 | 按第 9 节逐个邮箱测试；把 `MAIL_PRIMARY_URL` 的密码故意改错，重启后确认备用邮件能收到，再改回 |
| 大文件 | 用客户账号上传并下载一个 400 MB 以上的文件；点开一张图片和一份 PDF 能直接预览 |
| 备份和恢复 | 第 5 节 |
| 收款和放行 | 用测试项目走一遍：登记合同、收款、冲销、结清后用客户账号下载正式版、开一张发票。完成后终止项目 |
| 注销 | 用测试邮箱注销一次，确认后台查不到联系方式 |
| 每项告警都触发过 | 停 Web、停 Worker、备份桶名故意写错、拨测填一个错误地址，各一次。其余由部署演练覆盖 |
| 回滚 | 发布两次，再按第 4 节回滚 |
| 费用告警 | 第 14 节 |
| 性能 | Lighthouse 手机模式测首页 5 次取中位数，不超过 2.5 秒 |
