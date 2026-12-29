# 第三方依赖与素材边界

根目录 [LICENSE](./LICENSE)（CC BY-NC-SA 4.0）仅适用于本项目作者原创的**代码与文档**。

第三方内容保留各自原作者的权利，**不因本仓库公开而改用本项目的许可**。本清单用于说明边界，不代表已取得每项素材的再分发或商业授权。

## 一、已移除的第三方素材

本仓库是在原项目基础上二次开发的版本。为了遵守上游的素材边界要求，**第三方素材已从全部提交历史中移除**（使用 git 历史重写完成，可通过 `git rev-list --objects --all` 验证）。

以下内容**不在本仓库中**，需要你自行准备或替换：

| 内容 | 原位置 | 说明 |
| --- | --- | --- |
| Live2D Sherry 模型、贴图与物理配置 | `public/live2d/sherry/` | 版权归模型作者，需自行获取并遵守其限制与署名要求 |
| 音乐文件与封面 | `public/assets/music/` | 版权归各自权利人；展示使用不等于获得再分发授权 |
| 插画、横幅、头像、背景 | `public/assets/` | 没有明确许可的资源不授予额外使用权 |
| 站点图标 | `public/favicon/` | 同上 |
| 示例相册与日记图片 | `admin/images/` | 同上 |

**移除后如何恢复站点外观**：静态资源目录已从仓库中删除，仓库中也不再带有对应文件。请将你自有或已获授权的素材放入以下位置后再运行构建：

- 博客前台：`frontend/public/`（结构参考 `frontend/public/` 下的目录约定）
- 管理后台：`admin/public/`

代码会按约定路径读取这些资源；缺少资源时，图片位会显示占位或空白，不影响页面框架的正常渲染。

## 二、仓库中保留的第三方组件

| 内容 | 位置 | 说明 |
| --- | --- | --- |
| Live2D Cubism Core | `admin/scripts/live2dcubismcore.min.js` | 受 Live2D 自身许可约束，文件内版权与许可声明须保留 |
| 中国行政区划 / 世界国家地图数据 | `admin/geo/china-provinces.json`、`admin/geo/world-countries.json` | 数据类资源，用于访客分布图 |
| 项目截图 | `screenshot-dark.png`、`screenshot-light.png` | 展示用截图 |
| JavaScript / Python 依赖 | 各子项目的依赖清单与锁文件 | 遵循上游包许可；安装或再分发时保留要求的声明 |
| 纯真 IP 数据库 | `backend/data/qqwry.dat`（**不随仓库分发**） | 自行获取并遵循数据来源许可；缺失时归属地功能降级 |

## 三、再分发前须知

1. 再次分发或部署前，请逐一核对素材授权。
2. 不具备权限的资源应替换为自有或已获授权的素材。
3. 请勿删除第三方文件中已有的作者与许可声明。

---

上游项目：[witchscottishfoldcat/witchBlog](https://github.com/witchscottishfoldcat/witchBlog) 的 [THIRD_PARTY_NOTICES.md](https://github.com/witchscottishfoldcat/witchBlog/blob/main/THIRD_PARTY_NOTICES.md) 是本文档的参照来源。
