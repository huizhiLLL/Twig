# ChatGPT 与本机 Codex 协作

适用于 Windows、Node 24.16+ 和本仓库同版本网关。当前仅授权本检出目录对应的 codex-phone 项目。手机端和桌面端仍负责人工问答和审批。

## 部署

1. 在仓库根目录准备主项目依赖，执行 `npm run build`、`npm test`、`npm ci --prefix mcp --ignore-scripts`、`npm test --prefix mcp` 和 `npm run audit:publish`。先用实际状态目录核对 status 和 doctor。
2. 在本机设置以下变量。两个私有目录须在仓库外且相互独立。配置程序只用于本人管理的安装。运行后会创建网关策略和适配器连接文件，首次启用或改变权限后需要重新加载网关。使用事务安装器升级时明确传入原来的 --state。若控制端口变化，重新执行配置程序以同步端口。

```powershell
$env:CODEX_PHONE_STATE = Join-Path $env:LOCALAPPDATA 'codex-phone-private'
$env:CODEX_PHONE_MCP_STATE = Join-Path $env:LOCALAPPDATA 'codex-phone-mcp'
$env:MCP_ORIGIN = 'https://mcp.example.org'
node mcp/configure.mjs --read-only
```

3. 需要协作时将上一步的 --read-only 改为 --collaborate 并在启动 MCP 的终端设置 `$env:MCP_ALLOW_WRITE = '1'`。协作涉及文件修改和命令执行。桌面沙箱请求限制为项目工作区写入、禁用网络、按需审批。请先在可控会话验证当前 Desktop 版本的实际权限行为。
4. 执行 `npm start --prefix mcp`。默认监听 IPv4 回环地址的 8789 端口，可通过 MCP_PORT 修改。若访问 ChatGPT 官方客户端文档需要代理，可设置进程级 MCP_HTTPS_PROXY。将独立 HTTPS 主机的全部路径指向该回环端口，保留 Host 和 Authorization，禁用缓存。仅公开 MCP 入口。
5. 在 ChatGPT 插件页添加或刷新服务器，地址为 `https://mcp.example.org/mcp`，选择 OAuth，支持 ChatGPT 客户端元数据文档及动态注册。只读使用 threads.read，协作还需请求 threads.write。在本人发起的授权页核对项目，勾选协作后输入私有目录 consent-key.txt 的内容。若未跳转，请在 90 秒内点「返回 ChatGPT」。每张表单有效 5 分钟，输错 5 次失效。请勿分享密钥或回调链接。

旧版手机配对和未绑定的 OAuth 授权需要重新授权。确认新版可用后在面板撤销旧 MCP 设备。新进程使用独立签名通道。访问令牌最长 1 小时，授权最长 24 小时，刷新令牌轮换。重启后协作权限需重新确认。停止时退出 MCP 进程，在 ChatGPT 删除连接。撤回网关写权限时执行 --read-only 并重新加载网关。

## 工具与验收

- get_system_status、list_projects、get_project、list_models 查看桌面连接、授权项目、最近 10 个会话、待办数量和模型推理强度。
- list_threads 按标题或预览搜索，继续传入 nextCursor 作为 cursor，直到 truncated 为 false。每次最多查 5 页。按完整 Windows 路径过滤会话。
- get_thread 查看模型和最新轮次。read_thread、get_turn_details、get_thread_changes 读取对话、单轮命令输出与退出码、记录的文件补丁。使用 before 向前翻页，每页最多 40 段，每段最多 1600 个 UTF-16 单元。结果取自桌面历史，命令退出码需要结合具体测试判断。常见凭据会遮盖，历史与补丁仍可能含私人数据。
- list_pending_requests 只展示待处理问题与审批摘要，最多 40 条。请在手机或电脑处理。
- create_thread、send_message、interrupt_turn 需协作权限。每次独立操作生成唯一 requestId（8 至 80 位字母、数字、下划线或短横线）。丢失回复时先用 get_operation 核对，结果不明时人工检查原会话，避免换编号重发。去重受网关现有日志保留窗口限制。
- get_task_status 和 wait_for_task 按 threadId、turnId 检查具体任务，单次等待最多 15 秒。accepted 仅代表已下发。验收时在测试会话要求 Codex 只回复一条确认消息，核对状态和执行记录，再手动验证中断。隔离测试使用临时目录、真实签名网关和模拟桌面，真实写入需另行验收。


