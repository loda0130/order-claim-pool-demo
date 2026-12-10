# 商家抢单池 Demo

用于产品需求评审的静态网页 Demo。工作台可进入[商家抢单池](docs/index.html#pool)、[我的抢单](docs/index.html#mine)和[运营抢单池](docs/index.html#ops)。三处使用同一份浏览器内的虚构订单数据。刷新可继续上次演示，列表下方的「演示工具」可重置数据或推进时间。[组件库](docs/components.html)保留标准组件示例，母模板版本见 [TEMPLATE_VERSION](TEMPLATE_VERSION)。

## 母模板与业务子项目

母模板用于维护通用规范、组件代码及可复用经验。业务子项目通过 GitHub 的模板仓库功能独立创建，母模板升级不会自动同步到已创建的业务子项目。

业务专属逻辑留在子项目内。完成阶段性需求后，提取可跨项目复用的组件、规范或经验，对照现有规范查重，经用户确认后再更新母模板。

## 创建项目

1. 母模板保持 **Private**。维护者在源仓库的 **Settings → General** 勾选 **Template repository**。
2. 选择 **Use this template → Create a new repository**。普通非涉密业务 Demo 默认选择 **Public**。若组织策略或模板权限限制可见性选项，由管理员确认后再创建。
3. 涉密项目选择 **Private**，仅本地运行或内部交付。
4. 用 GitHub Desktop 或 Git 克隆新仓库。填写 `specs/` 中的项目需求和验收标准，将页面标题、字段和示例记录替换为项目内容。

选择 Public 前审核将从母模板复制的内容。Public 仓库禁止包含真实业务数据、内部接口地址、访问凭据及未经授权公开的需求文档和截图。提交前检查整个仓库，包含 `docs/` 之外的文件。

[GitHub 创建模板子项目说明](https://docs.github.com/en/repositories/creating-and-managing-repositories/creating-a-repository-from-a-template)

## 目录

| 路径 | 用途 |
| --- | --- |
| [AGENTS.md](AGENTS.md) | 多设备、多模型协作规范 |
| [MULTI_AGENT_GUIDE.md](MULTI_AGENT_GUIDE.md) | Codex 原生调度、模型映射及迁移说明 |
| `.codex/` | Codex 信任项目后加载的并发配置及项目角色 |
| [TEMPLATE_VERSION](TEMPLATE_VERSION) | 母模板版本 |
| [specs/PRD.md](specs/PRD.md) | 需求范围、业务规则及验收标准 |
| [specs/DESIGN.md](specs/DESIGN.md) | 公共视觉与交互规范 |
| [specs/TASK.md](specs/TASK.md) | 任务状态及交接记录 |
| [specs/CHANGELOG.md](specs/CHANGELOG.md) | 版本变更记录 |
| [specs/COMPONENTS.md](specs/COMPONENTS.md) | 标准组件和用法 |
| [specs/CHECKLIST.md](specs/CHECKLIST.md) | 功能、视觉、跨设备、部署和数据安全验收 |
| [specs/LESSONS.md](specs/LESSONS.md) | 可复用经验记录模板 |
| `specs/references/` | 可共享的需求参考资料 |
| `docs/` | 页面、样式、脚本和 Pages 发布目录 |
| `docs/assets/` | 页面公共资源 |
| [serve.mjs](serve.mjs)、[launch.mjs](launch.mjs) | 仅监听本机的工作台和启动器 |
| `启动Demo.bat`、`启动Demo.command` | Windows 和 macOS 的双击入口 |

## 本地运行

安装 Node.js 18 或更高版本。在 Windows 双击根目录的 `启动Demo.bat`，在 macOS 双击 `启动Demo.command`。启动器会打开系统默认浏览器，并在启动窗口显示项目名称、实际访问地址和停止方式。在启动窗口按 Ctrl+C 停止本次服务。

启动器优先用 4173。端口被其他服务占用时会选择其他端口。验证到本项目已运行时复用原地址。若 macOS 上的文件缺少执行权限，在项目根目录运行 `chmod +x '启动Demo.command'` 后重试。

也可以在仓库根目录手动启动，再打开终端显示的地址，默认是 [http://127.0.0.1:4173/](http://127.0.0.1:4173/)。

```sh
node serve.mjs
```

该服务只监听 `127.0.0.1`，按项目目录读写 PRD 和纪要。手动启动时可用 `node serve.mjs 4174` 指定端口。页面只使用原生 HTML、CSS 和 JavaScript，无需安装前端依赖或构建。只浏览静态 Demo 时，可双击 `docs/index.html` 或使用任意本地静态服务。

## 样式和组件

页面通过 `docs/styles.css` 加载布局和公共样式。设计 Token 位于 [ui/tokens.css](docs/ui/tokens.css)，基础组件样式位于 [ui/components.css](docs/ui/components.css)。开发时从 [组件库](docs/components.html) 选用现有结构，按 [设计规范](specs/DESIGN.md) 使用全宽工作区和紧凑控件。抢单交互入口为 `docs/claim-app.js`，组件库交互由 `docs/app.js` 提供。

## 说明PRD

从本地工作台点击「说明PRD」。上方在 Markdown 中记录背景、依赖和注意事项，关闭时保存到 `specs/PRD_CONTEXT.md`。支持直接粘贴 PNG、JPG 或 WebP，每次保存最多 5 张，单张不超过 4 MiB。图片和引用一并保存，图片位于 `specs/references/prd-images/`。

下方只读展示本项目现有的 `specs/PRD.md`。日常小改更新任务和变更记录。需要刷新说明时，在 Codex 中发送「更新说明PRD」，按已确认的需求和实际实现更新业务 PRD。

跨设备交接时，通过 Git 一并同步 Markdown 和引用的图片。

## 会议纪要

1. 双击启动文件打开本地工作台。点击右上角「会议纪要」时，自动从当前项目的 `specs/MEETING_NOTES.md` 读取最新记录。
2. 上方「Codex 修改事项」记录需要修改 Demo 的意见。红点表示待处理，绿点表示已处理。下方「业务备忘」记录开发依赖、上线准备等事项，无处理状态。两个区域都可直接逐行编辑。Enter 跳到下一条，末行按 Enter 新增一条，Shift + Enter 在同一条内换行。
3. 点击「关闭」，将改动保存到同一个文件。写入失败时草稿留在当前页。删除已保存的记录会将它移出清单，文件保留其历史。
4. 用 GitHub Desktop 或 Git 提交并 Push `specs/MEETING_NOTES.md`。在另一台电脑 Pull 后，再打开纪要即可看到新内容。在对应项目的 Codex 中发送「读取会议纪要」，它只处理上方的修改事项并回写状态与实际完成时间。

已完成、处理中的意见可点击「追加修改」，在末尾生成有独立编号的待办。待确认事项的正文补充保存后重新进入待处理。若打开后状态被 Codex 更新，关闭保存会保留草稿，可用「追加修改」把已输入的文字转成新事项。

纪要保存在项目文件中，并随 Git 同步。**Public 仓库的 `specs/` 文件可被公开读取。** 请勿在公开仓库记录凭据、真实隐私数据、内部生产接口或未获授权的会议内容。需要同步敏感纪要时，请使用 Private 仓库。

旧项目接入见 [会议纪要迁移指南](specs/MEETING_NOTES_MIGRATION.md)。

## Git 协作

开始工作前核对 Git 状态，按 [AGENTS.md](AGENTS.md) 阅读规格与交接记录。完成验证后更新任务及变更记录，在 GitHub Desktop 或 Git 中审核后再提交与推送。Windows 和 macOS 均可通过 GitHub Desktop 或 Git 同步已提交的变更。

资源路径与文件名的大小写保持一致，文本使用 LF 换行。禁止提交 API Key、Token、密码、私钥和生产环境配置。提交前检查改动内容。

## Codex 多 Agent

在当前账号的 Codex 模型选择器选一次主模型，再在同一个聊天中交代任务。项目指令提供分级和调度依据。简单任务直接处理，复杂任务按需使用子代理。项目配置经确认并被 Codex 信任后加载。已有 Demo 可以只合并调度指令、项目配置和角色文件，详见[迁移与验证说明](MULTI_AGENT_GUIDE.md)。

## GitHub Pages

1. 在 Public 业务项目仓库打开 **Settings → Pages**，将 Source 设为 **Deploy from a branch**。
2. 选择 `main` 分支，目录设为 **/docs**。保存后通过 Pages 提供的 URL 验证入口、组件页和资源。
3. 保留 `docs/.nojekyll`，资源使用相对路径，例如 `./styles.css` 和 `./assets/logo.png`。

发布内容仅使用虚构或已脱敏的数据与资源。母模板与涉密项目按 Private 仓库管理。

从外部链接打开时，工作台和组件库均可只读查看「说明PRD」与「会议纪要」。内容从项目公开仓库 `main` 分支的已推送版本读取，包括已推送的 PRD 截图。编辑和保存请从项目的本地工作台打开。
