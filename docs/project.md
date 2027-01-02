# 项目目标与当前状态

## 定位

Twig 是基于 `SunS1eep1ng/codex-phone` 的二次开发项目，为已安装并登录的官方 **Codex Windows 桌面版原生会话** 提供 Android 远程接管。它不启动独立 Codex CLI 会话、不替代模型供应商，也不复制 OpenAI 登录凭证到手机或中转服务。

## 核心原则

- **原生会话连续性**：通过本机回环 CDP 连接官方桌面渲染器，续接同一原生会话并转发消息与审批。
- **网关认证边界**：公网只暴露经过手机会话认证的网关入口；本地控制与 Agent 接口使用独立密钥并仅监听回环地址。
- **私有状态隔离**：身份、密钥、手机授权哈希、端口与日志保存在私有状态目录（默认 `%LOCALAPPDATA%\twig`，可用 `--state` 或 `TWIG_STATE` 指定），与官方 Codex 配置隔离。
- **不强制干预桌面**：不强制结束 Codex Desktop 进程；需要附加调试接口时请用户正常退出（含托盘）后由服务自动打开。

## 本分支主要状态

- Windows 面板、Android 配对/恢复界面与手机 Web 统一为 Twig 的低饱和中性色设计；三端应用图标使用 OpenAI 图形，来源与非官方关系见第三方声明。Windows 面板支持 PerMonitorV2 高分屏、托盘常驻与连接诊断。
- 手机端 Vue 3 + Tailwind CSS 4 源码位于 `web/`，直接编译生成产物，不再依赖上游预编译网页包；界面完成移动端布局、中文文案、审批内联、推理折叠和差异对比重构。顶部显示会话与实时状态，预览入口位于右侧操作菜单；代码审查、终端与 Git 分支操作不作为手机端功能。
- 支持托管 Cloudflare Worker + Quick Tunnel 和用户自有 HTTPS/WSS 反向代理两种公网入口。
- 移动端支持全屏前端预览入口（`https://dev.huizhi.ink/`），并将消息中指向本机回环地址 3000 端口的 HTTP(S) 链接改写为该公开预览地址。
- `server-mcp/` 是独立部署在个人 VPS 的服务器运维 MCP，与 Windows Twig 安装和 ChatGPT 项目协作隔离。首版提供回环 Streamable HTTP、独立只读凭据、白名单主机及工作负载状态和无原始正文的日志元数据。普通 OAuth 与原 Bearer 始终只读。管理员通过 SSH 启动临时执行器、在 OAuth 页面明确授权后只有命令执行及任务查询、列表、取消四项工具，可直接运行 root 命令。接入和恢复约束见 [Server MCP 指南](../server-mcp/README.md)。

## 文档分工

- `project.md`：目标、原则与当前状态（本文）。
- `roadmap.md`：后续计划与已确定的取舍。
- `architecture.md`：组件职责、私有状态、信任边界与安装代恢复机制。
- `setup.md`：面向部署 Agent 的中文安装、配置与验收指南。
- 发布、签名、安全边界和本机升级约束统一维护在根目录 `AGENTS.md`。
