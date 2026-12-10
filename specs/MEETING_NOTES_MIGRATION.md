# 会议纪要、说明PRD与本地启动迁移指南

## 从 V1.4.0 升级至 V1.4.1

1. 更新根目录 `serve.mjs` 与 `docs/ui/meeting-notes.css`、`docs/ui/meeting-notes-file.js`、`docs/ui/meeting-notes.js`。已有的纪要和 PRD 按原文件路径继续读取。
2. 加入根目录的 `launch.mjs`、`启动Demo.bat` 与 `启动Demo.command`。随 Git 同步 macOS 文件的可执行位，并将双击用法补入项目 README。
3. 合并 [AGENTS.md](../AGENTS.md) 的「读取会议纪要」新规则。既有纪要可直接读取，未来的追加修改才写入 `parentId`。

## 从 V1.3.0 接入 V1.4.1

1. 复制上一节的本地服务、三个启动文件及三个会议纪要文件。另加入 `docs/ui/prd-dialog.css` 和 `docs/ui/prd-dialog.js`。
2. 缺少 `specs/MEETING_NOTES.md` 或 `specs/PRD_CONTEXT.md` 时分别加入对应模板。既有 `specs/PRD.md`、项目说明、纪要及截图继续使用。说明PRD会从两份文件读取，粘贴的图片存于 `specs/references/prd-images/`。
3. 合并 [AGENTS.md](../AGENTS.md) 的「读取会议纪要」及「说明PRD的维护时机」，保留原项目规则、页面和配色。
4. 在需要评审的页面顶栏加入口，说明PRD位于会议纪要之前。按页面所在位置调整相对资源路径，先加载纪要读写脚本，再加载纪要交互脚本。

```html
<link rel="stylesheet" href="./ui/meeting-notes.css">
<link rel="stylesheet" href="./ui/prd-dialog.css">
<script src="./ui/meeting-notes-file.js" defer></script>
<script src="./ui/meeting-notes.js" defer></script>
<script src="./ui/prd-dialog.js" defer></script>

<!-- 放在顶栏操作区 -->
<span data-prd></span>
<span data-meeting-notes></span>
```

## 迁移后检查

在隔离工作区双击平台对应的启动文件，验证自动打开的页面属于当前项目。检查说明PRD、纪要追加修改、关闭保存及原页面操作。

### MacBook Pro 实机验收步骤

1. 确认机器通过 Homebrew 或官方安装包安装了 Node.js 18 或更高版本。从 Finder 进入含中文和空格的隔离项目并双击 `启动Demo.command`。若文件缺少执行权限，在项目目录运行 `chmod +x '启动Demo.command'`。
2. 核对终端地址与默认浏览器一致。分别编辑纪要和说明PRD，关闭后检查各自的 `specs/` 文件。
3. 双击同一项目后确认复用地址。启动第二个项目，确认端口和读写文件各自独立。回到第一个项目的启动窗口按 Ctrl+C，确认第二个项目仍可访问。

模块优先复用目标项目的设计 Token，缺少 Token 时使用组件内的缺省样式。升级旧纪要时一并更新本地脚本及页面组件。原有记录自动归入 Codex 修改事项。页面可分拆或重组，仍应保留入口插槽和两个脚本的顺序。接入无需更新业务脚本或构建流程。

本地服务固定读写其所在仓库的文档和截图。写入纪要会读取最新内容并按当前状态校验。同一条记录有并发修改时，保留草稿并提示冲突。另一台电脑 Pull 后，再打开纪要即可看到最新文件。Public 仓库中的 `specs/` 内容可被公开读取。
