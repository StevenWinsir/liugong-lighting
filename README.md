# 刘工照明工作室 · 官网与接单系统

商家在线提交建筑泛光照明需求，由刘工照明工作室独家报价、设计、交付。包含官网、客户门户、工作室后台三部分。

- 开发依据：[docs/handoff.md](docs/handoff.md)
- 每轮交接记录：[docs/progress/](docs/progress/)
- 部署与运维：[docs/runbook.md](docs/runbook.md)
- 用宝塔面板部署：[docs/baota.md](docs/baota.md)
- 移交清单（账号、续费日期、已知问题）：[docs/handover.md](docs/handover.md)
- 总验收报告：[docs/acceptance.md](docs/acceptance.md)
- 后台使用说明（给工作室成员）：[docs/guide/](docs/guide/README.md)
- 客户使用说明（给客户，一页）：[docs/guide/customer.md](docs/guide/customer.md)

## 在本机跑起来

需要 macOS 或 Linux。Windows 请使用 WSL2。

### 1. 下载代码

```bash
git clone https://github.com/StevenWinsir/liugong-lighting.git && cd liugong-lighting
```

后面所有命令都在这个目录里执行。不要克隆到另一份项目里面，否则容易改错 `.env.local`。

### 2. 安装 Node.js 26 和 PostgreSQL 18

Node 版本写在 `.nvmrc`，版本不符时 `npm ci` 会直接报错。

```bash
nvm install
```

PostgreSQL 使用 18.x，与测试、生产保持同一主版本。已有可用的 18.x 数据库（包括远程数据库）时跳过安装。macOS：

```bash
brew install postgresql@18 && brew services start postgresql@18
```

`psql` 提示找不到命令时，执行 `export PATH="$(brew --prefix postgresql@18)/bin:$PATH"`。

### 3. 建立开发库和测试库

```bash
psql -d postgres -c "create role liugong login password 'liugong-local'" -c "create database liugong_dev owner liugong" -c "create database liugong_test owner liugong"
```

Linux 上在命令前加 `sudo -u postgres`。

`liugong` 要是两个库的所有者，迁移才能启用搜索用的 `pg_trgm` 扩展。运行集成测试前再执行一次下面的命令：备份恢复的测试需要新建临时库。

```bash
psql -d postgres -c "alter role liugong createdb"
```

### 4. 安装依赖

```bash
npm ci
```

```bash
git config core.hooksPath .githooks
```

第二条启用提交前检查，拦住 `.env` 文件；装了 [gitleaks](https://github.com/gitleaks/gitleaks) 时还会扫描密钥。

### 5. 填写环境变量

```bash
cp .env.example .env.local
```

打开 `.env.local`，按下表填写：

| 变量 | 本机填什么 |
|---|---|
| `APP_ENV` | `development` |
| `APP_BASE_URL` | `http://localhost:52888` |
| `LOG_LEVEL` | `info` |
| `DATABASE_URL` | `postgresql://liugong:liugong-local@127.0.0.1:5432/liugong_dev` |
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | `openssl rand -base64 32` 的输出 |
| `BETTER_AUTH_SECRET` | 再执行一次 `openssl rand -base64 32`，不要与上一个相同 |
| `MAIL_PRIMARY_URL` | `log://`，邮件不会真正发出，内容显示在运行 `npm run dev` 的终端里 |
| `MAIL_BACKUP_URL` | 留空 |
| `MAIL_FROM` | `no-reply@mail.example.com` |
| `INTERNAL_API_TOKEN` | 再执行一次 `openssl rand -base64 32` |
| `INTERNAL_API_URL` | 留空 |
| `COS_SECRET_ID`、`COS_SECRET_KEY` | 用本机替身时随便填，例如 `local` |
| `COS_REGION` | `ap-guangzhou` |
| `COS_PUBLIC_BUCKET` | `liugong-public-1250000000` |
| `COS_PRIVATE_BUCKET` | `liugong-private-1250000000` |
| `COS_PUBLIC_DOMAIN` | `http://127.0.0.1:52893` |
| `COS_PRIVATE_DOMAIN` | `http://127.0.0.1:52892` |
| `WECOM_WEBHOOK_URL` | `log://`，群消息只写入 Worker 的日志 |
| `WECOM_OPS_WEBHOOK_URL` | 留空 |
| `BACKUP_` 开头的五项 | 留空，只有服务器需要 |

COS 域名填本机地址时，上传和下载走仓库自带的替身，不需要腾讯云账号，文件存在 `data/cos`。有真实存储桶后换成真实的值即可，然后运行 `npm run cos:check` 检查配置。

使用远程数据库时，把 `DATABASE_URL` 换成它的地址，并注意：

- 只放开发数据，防火墙只允许自己的 IP 访问；服务端支持 SSL 时，在地址末尾加 `?sslmode=verify-full`。
- 网络延迟高时，就绪检查可能偶尔返回 `"database":"fail"`（单次查询上限 2 秒），刷新后恢复即为正常。

### 6. 建表、写入基础数据、启动

```bash
npm run db:migrate && npm run db:seed
```

```bash
npm run dev
```

再开一个终端启动后台进程：

```bash
npm run worker:dev
```

需要试上传和下载时，再开第三个终端启动 COS 替身：

```bash
npm run cos:local
```

数据库里没有作品时，首页和作品页会显示“作品正在整理”。要看完整的官网，保持 COS 替身运行，再开一个终端录入六套演示作品（图片都是占位图，正式环境拒绝录入）：

```bash
npm run db:seed:demo
```


打开 <http://localhost:52888> 能看到首页，<http://localhost:52888/api/health/ready> 返回 `"status":"ok"`，就说明全部正常。组件展示页在 <http://localhost:52888/design-system>，上传、下载、通知的调试页在 <http://localhost:52888/design-system/services>（需先登录），正式环境都不可访问。

提示“环境变量校验未通过”时，先确认 `.env.local` 就在当前目录，并且已经保存。

### 7. 登录

**客户**：打开 <http://localhost:52888/login>，填任意邮箱获取验证码，到运行 `npm run dev` 的终端里找“日志通道”那一行，其中的 6 位数字就是验证码。

**管理员**：先创建账号，把邮箱和姓名换成自己的：

```bash
npm run admin:create -- --email admin@example.com --name 负责人
```

终端会显示一条设置密码的链接。设好密码后在 <http://localhost:52888/staff/login> 登录，按提示用手机验证器扫码开启两步验证，才能进入后台。设计师由管理员在“成员”页面添加。

**走一遍询单**：在 <http://localhost:52888/inquiry> 提交一条需求，再用管理员打开 <http://localhost:52888/admin/inquiries>。回执和群消息显示在 Worker 的终端里。换一个浏览器，用提交时的邮箱登录客户门户，就能看到这条需求。

## 常用命令

| 命令 | 作用 |
|---|---|
| `npm run dev`、`npm run worker:dev` | 开发时运行 Web、Worker |
| `npm run build` | 生产构建，产出 Web 与 Worker，需要能连接数据库 |
| `npm run start`、`npm run worker` | 运行构建结果。加 `:2gb` 的是限制内存的版本 |
| `npm run check` | 类型检查加代码检查 |
| `npm test` | 单元测试 |
| `npm run test:integration` | 集成测试，见下 |
| `npm run test:e2e` | 端到端测试，见下 |
| `npm run db:generate` | 修改 `src/db/schema` 后生成迁移文件，生成后必须人工阅读 |
| `npm run db:migrate`、`npm run db:seed` | 执行迁移、写入基础数据（可重复执行） |
| `npm run db:seed:demo` | 写入演示数据和演示作品，需先启动 `cos:local`；生产环境会拒绝执行 |
| `npm run works:import -- --dir 文件夹` | 检查作品文件夹，加 `--reviewer 邮箱 --confirm` 才会录入，见 [作品录入说明](docs/works/README.md) |
| `npm run admin:create -- --email 邮箱 --name 姓名` | 创建管理员；已存在时重发设置密码的链接。加 `--reset-two-factor` 清除两步验证 |
| `npm run backup:daily`、`npm run backup:restore` | 每日加密备份、恢复到新库，见[运维手册第 5 节](docs/runbook.md) |
| `npm run cos:local` | 启动本机的 COS 替身 |
| `npm run cos:check` | 检查 COS 权限、跨域、签名链接是否配置正确 |
| `npm run files:cleanup -- --plan expired` | 列出可清理的文件，加 `--confirm` 才会删除 |

集成测试会清空数据，只允许连接名称以 `_test` 结尾的库。需要能执行 `pg_dump`（18.x）和 OpenSSL 3 的 `openssl`；macOS 自带的 `openssl` 不行，先执行 `brew install openssl@3 && export PATH="$(brew --prefix openssl@3)/bin:$PATH"`。

```bash
DATABASE_URL=postgresql://liugong:liugong-local@127.0.0.1:5432/liugong_test npm run test:integration
```

端到端测试针对生产构建结果，**从 R3 起同样会清空数据**，也只允许连接 `_test` 库。邮件、COS、企业微信都由测试自带的替身代替，不会外发。首次运行先装浏览器，并先停掉正在运行的 dev、worker 和 COS 替身：

```bash
npx playwright install chromium
```

```bash
export DATABASE_URL=postgresql://liugong:liugong-local@127.0.0.1:5432/liugong_test
```

```bash
npm run db:migrate && npm run build && npm run test:e2e
```

测完执行 `unset DATABASE_URL`，或关掉这个终端，否则之后的命令仍会连到测试库。

## 目录

| 目录 | 内容 |
|---|---|
| `src/app` | 页面和接口入口 |
| `src/components` | 界面组件 |
| `src/modules` | 业务规则，按业务域划分，只能通过各自的 `index` 或 `client` 入口调用 |
| `src/server` | 数据库连接、登录组件、邮件、文件存储、任务队列、限流、日志、错误、健康检查 |
| `src/config` | 环境变量、程序常量、站点设置定义 |
| `src/db` | 表结构、迁移、种子数据 |
| `src/worker` | 后台进程入口 |
| `public` | Logo |
| `demo` | 演示作品，全是占位图，不得进入正式环境 |
| `deploy` | systemd、Nginx、发布、回滚、监控脚本；`deploy/baota` 是宝塔部署用的 |
| `tests` | 单元、集成、端到端测试 |

依赖方向由代码检查强制执行，写反了 `npm run check` 会报错。
