# Twig

 **Codex 桌面版原生会话** 在 Android 端远程接管


## 关于与致谢

Twig 是一个自托管的 Windows / Android 伴侣应用，用于在手机上继续官方 Codex Desktop 的原有会话。它提供统一的跨端界面、会话续接、任务进度、审批与图片管理。本项目基于上游开源成果持续开发。

感谢原作者及上游项目的开源工作：

- 原始项目：`SunS1eep1ng/codex-phone`（作者 SunS1eep1ng），MIT 许可与来源说明保留在许可文件中
- 界面与协议上游：[YusenDu/codex-remote-bridge](https://github.com/YusenDu/codex-remote-bridge)（更早源自 [friuns2/codexui](https://github.com/friuns2/codexui)）

## 文档

- **下载安装**：前往 [GitHub Releases](https://github.com/huizhiLLL/twig/releases) 下载 Windows 安装包（`Twig-v*-Setup.exe`）和安卓安装包（`twig-v*.apk`），详细使用步骤见 [docs/setup.md](docs/setup.md) 第 0 节
- 部署与配对指南（面向 Agent）：[docs/setup.md](docs/setup.md)
- 项目目标与状态：[docs/project.md](docs/project.md)
- 架构与信任边界：[docs/architecture.md](docs/architecture.md)
- 后续计划：[docs/roadmap.md](docs/roadmap.md)

## 主要改动

- **Windows 面板重构**：按 Codex 设计风格重做托盘管理面板，统一配色、字体抗锯齿与高分屏显示（PerMonitorV2）
- **移动端 UI/UX 全面重构**：
  - 统一设计规范与动效，去掉多余顶栏，抽屉改为电脑名标题、文件夹式项目列表与侧滑手势
  - 精简输入区为模型与推理强度控制，新增推理强度滑块和附件按钮上的上下文用量环
  - 审批改为输入框上方的内联卡片；命令执行按时间顺序内联展示；支持折叠推理过程、差异对比（diff）内联切换文件
  - 优化会话排版、Markdown 行内代码与强调渲染、触控反馈，并完成剩余界面文案的中文化
- **前端改为源码构建**：将界面 Vue 源码收进仓库 `web/` 目录直接编译，不再依赖上游预编译网页包
- **兼容性与稳定性改进**：支持 Microsoft Store 版 Codex 启动、清理进程级代理残留、兼容自定义模型供应商；完善图片上传校验与失败提示、配对二维码保持与安装流程稳定性；补充本地开发代理与配对辅助脚本

## LICENSE

[MIT](LICENSE)

如发现安全漏洞，请优先使用 GitHub 的 **Report a vulnerability** 私密报告功能；请勿在公开 issue 中粘贴有效配对码、令牌、私有日志或漏洞利用细节。

## Server MCP

VPS 运维 MCP 位于 `server-mcp/`，独立认证和部署。公网 HTTPS 接入支持只读 Bearer 和 ChatGPT OAuth。默认只读。本人通过 SSH 启动并在 OAuth 页面确认后，可获得最长 15 分钟的直接 root 运维权限。接入、权限范围和升级回滚见 [Server MCP 指南](server-mcp/README.md)。
