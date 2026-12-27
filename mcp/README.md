# ChatGPT 只读 MCP 试用

独立运行的 Node 24.16+ 进程。它只连接同机 codex-phone 网关，不改手机应用、网关或桌面启动方式。无需重新安装主程序。先用非敏感项目试用。

## 准备与启动

1. 在 Windows 上确认原服务正常，用原状态目录运行 status 和 doctor。不要打印完整 config.json。
2. 给现有 Cloudflare Tunnel 增加一个**独立的 HTTPS 主机名**（例如 `mcp.<你的域名>`），指向本机 本机回环地址的 8789 端口（`http://127.0.0.1` 加端口），保留原 Host 和 Authorization，禁用缓存。不要覆盖手机端域名。OAuth 发现和授权需要根路径，不能只转发 /mcp。不要在这条路由前叠加登录页或浏览器挑战。
3. 在仓库根目录执行一次 `npm ci`（使 `src/` 下的共享模块可正常加载），然后在 `mcp/` 目录运行：

```powershell
$state = Join-Path $env:LOCALAPPDATA 'codex-phone-private'
$env:CODEX_PHONE_STATE = $state
$env:MCP_ORIGIN = 'https://mcp.huizhi.ink'
$env:MCP_PROJECTS = @{ 'codex-phone' = (Resolve-Path ..).Path } | ConvertTo-Json -Compress
cd mcp
npm ci --ignore-scripts
npm test
npm start
```

默认监听 `本机回环地址（127.0.0.1）的 8789 端口`，可用 `MCP_PORT` 修改。启动时优先从 `MCP_PAIRING_CODE` 读取 8 位配对码；未设置时自动通过本机已认证的控制通道（读取 `CODEX_PHONE_STATE\config.json` 中的控制端口与签名密钥）申请一次性配对码并完成配对，不再要求交互输入。配对会在手机列表中登记名为 `ChatGPT MCP (read-only adapter)` 的设备。按 Ctrl+C 正常停止时会自动撤销该设备；进程不持有手机长期凭据以外的落盘副本，OAuth 状态保存在 `%LOCALAPPDATA%\codex-phone-mcp\oauth-state.json`。

## 连接与授权

- ChatGPT 网页端：设置 → 应用（Apps）→ 高级设置 → 打开「开发者模式」→ 添加自定义 MCP 服务器。
- 服务器 URL 填 `https://mcp.<你的域名>/mcp`，身份验证选 OAuth，使用动态客户端注册（DCR），不填静态客户端密钥（公共客户端，`token_endpoint_auth_method: none`）。
- 支持 `https://chatgpt.com/connector_platform_oauth_redirect` 与 `https://chatgpt.com/connector/oauth/<id>` 两种回调地址，支持 `S256` PKCE 与 `openid profile email offline_access threads.read` scope。
- 在你本人刚刚发起连接、浏览器跳转到授权页后，从本机文件 `%LOCALAPPDATA%\codex-phone-mcp\consent-key.txt` 复制一次性密钥输入表单（不要在聊天或公开日志里发送该密钥）。授权密钥在签发授权码前可多次使用（连续输错 5 次或 5 分钟过期失效）；一旦签发授权码即失效。若中途放弃授权，重启 MCP 进程会生成新密钥（已注册的 OAuth 客户端不受影响），用新密钥重新授权即可。
- OAuth 客户端注册、当前生效的客户端、刷新令牌与 24 小时授权期限保存在私有 `oauth-state.json` 中（权限 0600），正常重启进程不会丢失；访问令牌保留在内存中（最长 1 小时），服务重启或旧访问令牌自然过期后，ChatGPT 会用刷新令牌自动换取新令牌。
- 撤销设备后网关读取立即失败；同时建议在 ChatGPT 里删除该自定义服务器连接。本机面板或 `phones revoke` 只会撤销对应 MCP 设备，不影响你的手机。

## 工具与边界

- 依次调用 `list_projects`、`list_threads(project)`、`read_thread(project, threadId)`。第一项检验授权，后两项通过真实网关读取原生 `thread/list` 与 `thread/read`。
- 列表最多扫描最近 200 条未归档记录，返回最多 40 条。详情摘录最近 12 轮中最后 8 条用户和助手文字，每条最多 1600 个 UTF-16 代码单元。对话中可能含敏感内容，文本不自动脱敏。
- 项目范围按 Windows 完整路径匹配（大小写不敏感），同时排除已归档与临时会话。工具只注册只读 `thread/list` 与 `thread/read`，没有写入、审批、任意 RPC 或后台监控能力。

测试使用临时端口、真实 PhoneAuth 的内存数据和模拟 RPC，未访问真实桌面或云服务。


