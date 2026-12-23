# 刘工照明工作室 · 官网与接单系统

商家在线提交建筑泛光照明需求，由刘工照明工作室独家报价、设计、交付。包含官网、客户门户、工作室后台三部分。

- 开发依据：[docs/handoff.md](docs/handoff.md)
- 每轮交接记录：[docs/progress/](docs/progress/)
- 部署与运维：[docs/runbook.md](docs/runbook.md)

## 在本机跑起来

需要 macOS 或 Linux。Windows 请使用 WSL2。

### 1. 安装 Node.js 26 和 PostgreSQL

Node 版本写在 `.nvmrc`，版本不符时 `npm ci` 会直接报错。

```bash
nvm install
```

PostgreSQL 首选 17，16 也可以。macOS：

```bash
brew install postgresql@17 && brew services start postgresql@17
```

`psql` 提示找不到命令时，执行 `export PATH="$(brew --prefix postgresql@17)/bin:$PATH"`。

### 2. 建立开发库和测试库

```bash
psql -d postgres -c "create role liugong login password 'liugong-local'" -c "create database liugong_dev owner liugong" -c "create database liugong_test owner liugong"
```

Linux 上在命令前加 `sudo -u postgres`。

### 3. 安装依赖

```bash
npm ci
```

```bash
git config core.hooksPath .githooks
```

第二条启用提交前检查，拦住 `.env` 文件；装了 [gitleaks](https://github.com/gitleaks/gitleaks) 时还会扫描密钥。

### 4. 填写环境变量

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

### 5. 建表、写入基础数据、启动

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

打开 <http://localhost:52888> 能看到首页，<http://localhost:52888/api/health/ready> 返回 `"status":"ok"`，就说明全部正常。

## 常用命令

| 命令 | 作用 |
|---|---|
| `npm run dev`、`npm run worker:dev` | 开发时运行 Web、Worker |
| `npm run build` | 生产构建，产出 Web 与 Worker，需要能连接数据库 |
| `npm run start`、`npm run worker` | 运行构建结果 |
| `npm run check` | 类型检查加代码检查 |
| `npm test` | 单元测试 |
| `npm run test:integration` | 集成测试，见下 |
| `npm run test:e2e` | 端到端测试，见下 |
| `npm run db:generate` | 修改 `src/db/schema` 后生成迁移文件，生成后必须人工阅读 |
| `npm run db:migrate`、`npm run db:seed` | 执行迁移、写入基础数据（可重复执行） |
| `npm run db:seed:demo` | 写入演示数据，生产环境会拒绝执行 |

集成测试会清空数据，只允许连接名称以 `_test` 结尾的库：

```bash
DATABASE_URL=postgresql://liugong:liugong-local@127.0.0.1:5432/liugong_test npm run test:integration
```

端到端测试针对生产构建结果，首次运行先装浏览器，并先停掉正在运行的 dev 和 worker：

```bash
npx playwright install chromium
```

```bash
npm run build && npm run test:e2e
```

## 目录

| 目录 | 内容 |
|---|---|
| `src/app` | 页面和接口入口 |
| `src/components` | 界面组件 |
| `src/modules` | 业务规则，按业务域划分，只能通过各自的 `index` 或 `client` 入口调用 |
| `src/server` | 数据库连接、日志、错误、健康检查 |
| `src/config` | 环境变量、程序常量、站点设置定义 |
| `src/db` | 表结构、迁移、种子数据 |
| `src/worker` | 后台进程入口 |
| `deploy` | systemd、Nginx、发布与回滚脚本 |
| `tests` | 单元、集成、端到端测试 |

依赖方向由代码检查强制执行，写反了 `npm run check` 会报错。
