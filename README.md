# WitchBlog 二次开发版

写日常、收喜欢的东西：一个包含博客前台、管理后台与 API 的个人站点项目。

> 本项目是 [witchscottishfoldcat/witchBlog](https://github.com/witchscottishfoldcat/witchBlog) 的**二次开发版本**，并非原项目官方仓库。
> 基于上游 `main` 分支（2026-12 前后快照）进行修改，主要改动见下方「本版本的改动」。

[![License: CC BY-NC-SA 4.0](https://img.shields.io/badge/License-CC%20BY--NC--SA%204.0-a78bfa?style=flat-square)](https://creativecommons.org/licenses/by-nc-sa/4.0/)
[![Source Available](https://img.shields.io/badge/status-source--available-orange?style=flat-square)](#许可与素材)

## 关于许可：这不是 OSI 开源项目

本项目沿用上游的 **CC BY-NC-SA 4.0** 许可，它包含「非商业性使用」限制，因此**不属于 [OSI 定义的开放源代码许可](https://opensource.org/osd)**，准确说法是「公开源码 / source-available」。Creative Commons 官方也不建议把 CC 许可用于软件。使用前请务必阅读下方[许可与素材](#许可与素材)一节。

## 功能

| 写作与记录 | 兴趣与展示 | 管理与服务 |
| :--- | :--- | :--- |
| Markdown 文章、归档与 RSS | 音乐播放与网易云 API 集成 | 独立管理后台、站点配置 |
| 日记、时间线与相册 | Steam 游戏展示、追番清单 | 用户权限、访问与刷新令牌 |
| 暗色模式、主题切换 | Live2D 看板娘（需自备模型） | 访客统计、日志、定时任务 |
| 中文 / English | 友链、资源与项目展示 | 可配置 AI 服务、对象存储 |

音乐、Steam、AI 等集成需要自行配置对应服务或 API 凭据。仓库不包含线上文章、用户数据库、上传内容或生产环境配置。

## 本版本的改动

相对上游，本次二次开发的主要方向是**素材库与前台展示**：

- **素材库默认图与上传图地位平等**：前台轮播、横幅不再区分「默认内置图」与「用户上传图」，统一由素材库配置驱动
- **前台轮播修复**：`Hero.tsx` 按实际图片数量渲染，修复图片少于配置项时的循环越界问题
- **素材库启用管理**：支持按「设备 × 主题」四个维度分别启用/停用素材
- **后台 Markdown 编辑体验**：编辑器与预览、插入工具增强
- **部署脚本修复**：`deploy/build-web.sh` 的 npm 默认路径兼容 Ubuntu 的 `/usr/bin/npm`

### 与上游在仓库内容上的差异

为了让公开仓库符合上游的素材边界，本仓库做了以下处理：

- **第三方素材已从全部提交历史中移除**（Live2D 模型、音乐、插画、横幅、站点图标等），详见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)
- **移除了构建产物**（`frontend-dist/`、`admin/dist/`）与旧目录副本（`witchcatweb/`、`app/`）
- 克隆后需自行准备素材才能完整还原站点外观

## 项目结构

```text
witchBlog/
├── frontend/          # Next.js 博客前台
│   ├── src/           # 页面、组件与配置
│   └── public/        # 静态资源目录（第三方素材请自备）
├── admin/             # React + Vite 管理后台
│   └── src/           # 后台页面与配置
├── backend/           # FastAPI 服务
│   ├── app/           # API、业务服务与数据模型
│   ├── alembic/       # 数据库迁移
│   └── scripts/       # 检查与维护脚本
├── deploy/            # 部署脚本
├── docs/              # 文档
├── LICENSE            # CC BY-NC-SA 4.0 官方许可原文
└── THIRD_PARTY_NOTICES.md
```

| 子项目 | 技术栈 | 默认地址 |
| --- | --- | --- |
| 博客前台 | Next.js 15 · React 19 · TypeScript · Tailwind CSS · next-intl | `http://localhost:3001` |
| 管理后台 | React 19 · TypeScript · Vite | `http://localhost:5173` |
| 后端 API | Python · FastAPI · SQLAlchemy · MySQL · Redis · MinIO | `http://localhost:8000` |

## 快速开始

建议使用 **Python 3.11** 与 **Node.js 22.12+**。后端需自备 MySQL；Redis 与 MinIO 用于缓存、任务与文件存储。

### 1 · 获取项目

```bash
git clone https://github.com/lby223/-.git
cd -
```

### 2 · 配置并启动 API

```bash
cd backend
python3.11 -m venv .venv
source .venv/bin/activate          # Windows: .\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
cp .env.example .env
```

**先编辑 `.env`，再初始化数据库**。至少需要修改：

| 配置 | 说明 |
| --- | --- |
| `ENVIRONMENT` | 本地开发设为 `development` |
| `SECRET_KEY` | 自行生成的随机密钥，不要使用模板值 |
| `DATABASE_URL` / `MYSQL_*` | 自己的数据库地址、账号与库名 |
| `BACKEND_CORS_ORIGINS` | `["http://localhost:3001","http://localhost:5173"]` |
| `REDIS_URL`、`MINIO_*` | 自己的服务地址与访问凭据 |

```bash
python scripts/maintenance/init_db.py --username your-admin-user --email admin@example.com
python main.py
```

交互式 API 文档位于 `http://localhost:8000/docs`。已有数据库请走迁移流程，不要用初始化脚本替代。

### 3 · 启动博客前台

```bash
cd frontend
npm ci
# 将 .env.local.example 复制为 .env.local 并填写 API 与站点地址
npm run dev -- --port 3001
```

`.env.local` 中设置 `NEXT_PUBLIC_API_URL=http://127.0.0.1:8000`，本地 `NEXT_PUBLIC_SITE_URL=http://localhost:3001`。

### 4 · 启动管理后台

```bash
cd admin
npm ci
npm run dev
```

默认通过 Vite 代理访问本机 API，也可设置 `VITE_API_BASE_URL`。

### 可选服务

- **音乐**：自行部署兼容的网易云音乐 API，设置 `NETEASE_API_BASE`
- **Steam**：设置 `STEAM_API_KEY` 与 `STEAM_DEFAULT_USER_ID`
- **AI**：按需填写服务地址、模型与 API Key
- **访客归属地**：自行获取 `qqwry.dat` 放入 `backend/data/`，文件不随仓库分发

## 许可与素材

本项目原创代码与文档采用 **[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hans)**。

- **署名（BY）**：需保留原作者署名，提供许可链接，并说明你的修改。原项目 © 2026 WitchCat contributors，[witchscottishfoldcat/witchBlog](https://github.com/witchscottishfoldcat/witchBlog)。
- **非商业性使用（NC）**：不得用于主要旨在获取商业优势或金钱报酬的用途。
- **相同方式共享（SA）**：公开分享改作时，须采用 CC BY-NC-SA 4.0 或该许可允许的后续版本／兼容许可。

仓库 [LICENSE](./LICENSE) 是 Creative Commons 官方英文原文的完整副本。

**第三方素材不在本项目许可范围内**，其权利归各自作者所有。本仓库已将第三方素材从提交历史中移除，详见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。重新分发或部署前请核对所使用素材的授权，不具备权限的资源应换成自有或已获授权的素材。

## 致谢

感谢 [witchscottishfoldcat](https://github.com/witchscottishfoldcat) 原作者的开源分享，本项目的全部架构与核心功能均来自上游。
