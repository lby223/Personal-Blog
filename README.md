# WitchBlog

个人博客的完整生产栈：Next.js 前台、Vue 后台、FastAPI 后端，外加一个可选的二次元风格模板。

线上站点：<https://2004429.xyz>（不带语言前缀会跳转到 `/zh`）

## 组成

| 目录 | 技术栈 | 作用 |
| --- | --- | --- |
| `backend/` | Python 3.12 · FastAPI · SQLAlchemy · Alembic | 业务 API、鉴权、定时任务、图片代理、Steam 数据同步 |
| `frontend/` | Next.js 15 · React 19 · Tailwind CSS 4 | 博客前台（文章、归档、标签、游戏展示、音乐、相册） |
| `admin/` | Vue 3 · Vite · Element Plus | 后台管理 SPA，构建产物 `admin/dist` 由网关托管 |
| `witchcatweb/` | Next.js 16 · next-intl | 独立的二次元风格模板（MizukiUI），可选，不参与线上链路 |
| `deploy/` | Python 标准库 · systemd | 统一入口网关、启停与备份脚本 |

> 根目录的 `app/`、`alembic/`、`alembic.ini`、`main.py` 属于历史结构，实际运行的是 `backend/` 下的那份；`alembic` 命令请在仓库根目录执行（`script_location = alembic`）。

## 环境要求

- Node.js ≥ 20。三个前端项目各自带 `package-lock.json`，分别 `npm install` 即可，仓库根目录没有 workspace
- Python 3.12（`backend/Dockerfile` 与线上 venv 均为 3.12）
- MySQL 8.x、Redis 6+、S3 兼容对象存储（线上用 RustFS，MinIO 亦可）
- 生产环境由 Caddy/Nginx 终止 TLS 后转到网关

## 本地跑起来

### 1. 准备配置

```bash
cp .env.example .env    # 按文件内注释填写
```

### 2. 后端

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate    macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
alembic upgrade head                 # 需先在 MySQL 建好空库
uvicorn app.main:app --reload --port 8000
```

接口文档：<http://127.0.0.1:8000/docs>

### 3. 前台

```bash
cd frontend
npm install
echo "NEXT_PUBLIC_API_URL=http://127.0.0.1:8000" > .env.local
npm run dev                          # http://localhost:3000
```

前台构建时若后端不在线，页面里的站点配置会回落到默认值，属于预期行为，不会中断构建。

### 4. 后台

```bash
cd admin
npm install
npm run dev                          # http://localhost:5173
```

后端接口有变动时重新生成客户端类型：

```bash
cd admin && API_URL=http://127.0.0.1:8000 npm run getapi
```

### 5. 二次元风格模板（可选）

```bash
cd witchcatweb
npm install
npm run dev -- -p 3001
```

## 必须填的配置

| 变量 | 说明 |
| --- | --- |
| `SECRET_KEY` | JWT 签名密钥，`python -c "import secrets; print(secrets.token_urlsafe(32))"` 生成。`ENVIRONMENT=production` 时不填会直接启动失败 |
| `DATABASE_URL` | 例如 `mysql+pymysql://user:pass@127.0.0.1:3306/witchcat?charset=utf8mb4` |
| `REDIS_URL` | 默认 `redis://localhost:6379/0` |
| `MINIO_ENDPOINT` / `MINIO_ACCESS_KEY` / `MINIO_SECRET_KEY` / `MINIO_BUCKET_NAME` | 对象存储连接与桶名 |
| `BACKEND_BASE_URL` / `FRONTEND_BASE_URL` | 对外地址，用于图片代理与前台缓存刷新 |
| `FRONTEND_REVALIDATE_SECRET` | 与前台同名变量保持一致，用于后台改配置后立即清前台缓存 |
| `STEAM_API_KEY` / `NETEASE_API_BASE` / `*_API_KEY` | 仅在使用 Steam、音乐、AI 相关功能时必填 |

## 生产部署

线上是单机部署，链路为：

```
Caddy (80/443) → deploy/gateway-server.py (127.0.0.1:8080)
                 ├── /              → Next.js standalone (127.0.0.1:3000)
                 ├── /admin         → admin/dist 静态资源
                 ├── /api/v1/*      → FastAPI (127.0.0.1:8000)
                 └── /file-system/* → 对象存储 (127.0.0.1:9000)
```

```bash
bash deploy/build-web.sh             # 前台 standalone 产物 → frontend-dist/
cd admin && npm run build            # 后台产物 → admin/dist
systemctl enable --now witchblog-api witchblog-web witchblog-admin
```

`deploy/` 另含 `init-db.sh`（首次建表）、`create-admin.sh`（建管理员账号）、`preflight.sh`、`backup.sh`、`backup-data.py`、`restore-objects.py` 等运维脚本；运行参数从 `/etc/witchblog/witchblog.env` 读取。前台构建产物需要连同 `public/`、`.next/static` 一起拷进 `frontend-dist/`，具体路径见 `build-web.sh`。

## 质量校验

```bash
cd backend && pytest                  # 后端单测
cd frontend && npm run test           # 文章解析等用例
cd admin && npm run test              # 编辑器与列表用例
cd frontend && npm run verify-assets  # 静态资源完整性
```

## 已知的取舍

- `contentlayer`（前台静态内容管线）已停止维护，依赖链里仍有若干告警；它只在构建期执行，不进入运行时产物。
- `admin` 使用的 `openapi-typescript-codegen` 目前无修复版本，只作为离线代码生成工具，不随站点发布。
- 三个前端项目使用各自的 `package-lock.json`，升级依赖需分项目执行。
