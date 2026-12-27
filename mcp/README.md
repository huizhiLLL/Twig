# ChatGPT 只读 MCP 试用

独立运行的 Node 24.16+ 进程。它只连接同机 codex-phone 网关，不改手机应用、网关或桌面启动方式。无需重新安装主程序。先用非敏感项目试用。

## 准备

1. 在 Windows 上确认原服务正常，用原来的状态目录运行 status 和 doctor。不要打印完整 config.json。下面只读取网关端口。
2. 给现有 Cloudflare Tunnel 增加一个**独立的 HTTPS 主机名**，将整个新主机名指向本机 HTTP 回环地址的 8789 端口，保留原 Host 和 Authorization，禁用缓存。不要覆盖手机端域名。OAuth 发现和授权需要根路径，不能只转发 /mcp。不要在这条路由前叠加登录页或浏览器挑战。不要把网关、控制端口、桌面调试端口作为新服务的目标。
3. 在本仓库根目录打开本人可见的 PowerShell，替换示例域名和项目路径。项目别名用英数字、点、下划线或短横线。只匹配会话 cwd 的完整 Windows 路径，注意大小写。若从另一份检出运行，指定原会话所在目录。

```powershell
$state = Join-Path $env:LOCALAPPDATA 'codex-phone-private'
node scripts/manage.mjs --state $state status --json
node scripts/manage.mjs --state $state doctor --json
$env:GATEWAY_PORT = (Get-Content (Join-Path $state 'config.json') -Raw | ConvertFrom-Json).ports.gateway
$env:MCP_ORIGIN = 'https://mcp.example.org'
$env:MCP_PROJECTS = @{ 'codex-phone' = (Get-Location).Path } | ConvertTo-Json -Compress
cd mcp
npm ci --ignore-scripts
npm test
npm start
```

默认监听 127.0.0.1，可通过 MCP_PORT 改端口。请先确认端口可用。自定义状态目录时调整 $state。

## 连接与验收

- 仅在本机面板为此服务新建配对码，输入运行 npm start 的本机终端（输入可见）。不要使用原手机凭据。配对会登记名为 ChatGPT MCP (read-only adapter) 的设备。进程只保留网关会话 Cookie，丢弃长期凭据。**原网关仍把该会话视作普通手机，限制只读的是此适配器**，请保护运行环境。
- ChatGPT 网页端添加自定义 MCP 服务器，选服务器 URL，填终端显示的 HTTPS 地址（以 /mcp 结尾），身份验证选 OAuth，使用动态客户端注册（DCR），不填静态客户端密钥。只在自己发起连接后，检查浏览器地址确为自己的 MCP 域名及授权项目正确，再在授权页输入终端生成的一次性密钥。不要发到聊天或日志里。
- 依次调用 list_projects、list_threads(project)、read_thread(project, threadId)。第一项仅检验工具和授权，第二项才验证真实网关。选一个已知会话对照最近消息。列表最多扫描最近 200 条未归档记录，返回最多 40 条，标题缺失时可能包含首条消息摘要。详情只摘录最近 12 轮中最后 8 条用户和助手文字，每条最多 1600 个 UTF-16 代码单元。对话中可能含敏感内容，文本不自动脱敏。工具没有写入、审批、任意 RPC 或后台监控能力。
- 状态全部在内存中，单用户单次授权。授权页有效 5 分钟，授权码 90 秒，访问令牌最长 1 小时，刷新时轮换，授权最长 24 小时。重启或过期后需重新配对并重新注册 OAuth 客户端，必要时删除旧连接重新添加。若出现回调错误，检查 ChatGPT 实际回调、resource 参数和 DCR，切勿取消鉴权。
- 停用时 Ctrl+C，面板里撤销本次 MCP 设备，删除 ChatGPT 连接和独立主机路由。撤销设备后下一次网关读取应失败。不要撤销自己手机的配对。

测试使用临时端口、真实 PhoneAuth 的内存数据和模拟 RPC，未访问真实桌面或云服务。
