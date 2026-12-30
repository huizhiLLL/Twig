# ChatGPT 与本机 Codex 协作

适用于 Windows、Node 24.16+ 和本仓库同版本网关。默认仅授权本检出目录对应的 codex-phone 项目。加上 `--all-projects` 可授权 Codex 已登记和以后新增的所有本机项目及独立聊天。手机端和桌面端仍负责人工问答和审批。

## 两种新建入口

- **项目**：先调用 `list_projects`，按名称和文件夹选取返回的项目编号，传给 `create_thread`。每个本机盘符下的项目根目录有独立编号，支持同名和空项目。移除项目后编号失效。
- **聊天**：调用 `create_chat`，无需项目编号。每条独立聊天在用户 Documents/Codex 下按日期创建专属目录。用 `list_chats` 单独翻页，读写、等待及查询下发结果时指定 `project=chats`。
- 两种入口都可以带首条消息 `message`。空白会话可能在首次发送后才出现在侧边栏。若返回 `check_first_message`，先使用原请求编号查询下发结果并核对已创建的会话，再决定是否补发。
- 全项目协作运行 `node mcp/configure.mjs --collaborate --all-projects`，并按下文设置写入开关。单项目和全项目之间切换会重新生成专用签名密钥，需重载网关和 MCP 并重新授权。授权页会显示实际范围。

## 指定模型与思考强度

`create_thread`、`create_chat`（带首条消息 `message` 时）和 `send_message`（续聊）都接受两个可选参数，省略时保持原有行为，不修改全局默认模型或思考强度：

- `model`：模型编号，先调用 `list_models` 取得。返回列表同时包含桌面可见模型和自定义供应商 `/models` 中的模型。只传 `model` 时仅切换模型，思考强度由桌面按该模型默认值处理。
- `effort`：思考强度，取自 `list_models` 中该模型的 `efforts` 数组（例如 `low`、`medium`、`high`、`xhigh`、`max`、`ultra`，不同模型支持项不同，以列表为准）。也兼容别名 `reasoningEffort`；两者同时传入且值不同时会拒绝。
- 组合规则：
  - 只传 `effort`：沿用当前会话模型（新建会话用当前默认模型），先校验该模型是否支持此强度；`create_thread` 不带 `message` 时不能单独指定 `effort`（返回 `effort_requires_message`），因为空会话没有首轮任务可下发。
  - `model` 和 `effort` 一起传：先校验模型存在且支持该强度，再下发。
  - 首条消息路径会把 `model` 传给 `thread/start`，并把 `model` 与 `effort` 一起传给首轮 `turn/start`；续聊直接传给 `turn/start` 的 `model`、`effort` 字段（桌面行为：对该轮及后续轮次生效，仅作用于当前会话）。
- 明确错误（工具以错误结果返回对应错误码，不会静默忽略或退回默认）：
  - `invalid_model` / `model_not_found`：模型名格式非法，或不在 `list_models` 返回列表中；对仅出现在自定义供应商列表、没有桌面强度表的模型指定 `effort` 时也会返回 `model_not_found`（可只传 `model` 使用该模型默认强度）。
  - `invalid_reasoning_effort`：强度格式非法，或 `effort` 与 `reasoningEffort` 同时传入但值冲突。
  - `effort_not_supported`：所选模型不支持该强度，或当前模型信息不可确认却单独指定了强度。
  - `effort_requires_message`：只建空会话却指定了思考强度。
- 示例（参数片段）：

```json
{
  "project": "codex-phone",
  "requestId": "task-model-01",
  "message": "先跑一遍测试并汇报结果",
  "model": "workbuddy-ai/kimi-k3.2-flash",
  "effort": "high"
}
```

```json
{
  "project": "chats",
  "threadId": "<create_chat 返回的 threadId>",
  "requestId": "chat-followup-01",
  "message": "接着上一步继续排查",
  "reasoningEffort": "medium"
}
```

## 部署

1. 在仓库根目录准备主项目依赖，执行 `npm run build`、`npm test`、`npm ci --prefix mcp --ignore-scripts` 和 `npm test --prefix mcp`。先用实际状态目录核对 status 和 doctor。
2. 在本机设置以下变量。两个私有目录须在仓库外且相互独立。配置程序只用于本人管理的安装。运行后会创建网关策略和适配器连接文件，首次启用或改变权限后需要重新加载网关。使用事务安装器升级时明确传入原来的 --state。若控制端口变化，重新执行配置程序以同步端口。

```powershell
$env:CODEX_PHONE_STATE = Join-Path $env:LOCALAPPDATA 'codex-phone-private'
$env:CODEX_PHONE_MCP_STATE = Join-Path $env:LOCALAPPDATA 'codex-phone-mcp'
$env:MCP_ORIGIN = 'https://mcp.example.org'
node mcp/configure.mjs --read-only
```

3. 需要协作时将上一步的 --read-only 改为 --collaborate 并在启动 MCP 的终端设置 `$env:MCP_ALLOW_WRITE = '1'`。协作涉及文件修改和命令执行。MCP 只负责选择已授权项目目录，实际沙箱和审批策略沿用 Codex Desktop 自身设置；请先在可控会话确认当前 Desktop 的策略。
4. 执行 `npm start --prefix mcp`。默认监听 IPv4 回环地址的 8789 端口，可通过 MCP_PORT 修改。若访问 ChatGPT 官方客户端文档需要代理，可设置进程级 MCP_HTTPS_PROXY。将独立 HTTPS 主机的全部路径指向该回环端口，保留 Host 和 Authorization，禁用缓存。仅公开 MCP 入口。
5. 在 ChatGPT 插件页添加或刷新服务器，地址为 `https://mcp.example.org/mcp`，选择 OAuth，支持 ChatGPT 客户端元数据文档及动态注册。只读使用 threads.read，协作还需请求 threads.write。在本人发起的授权页核对项目，勾选协作后输入私有目录 consent-key.txt 的内容。若未跳转，请在 90 秒内点「返回 ChatGPT」。每张表单有效 5 分钟，输错 5 次失效。请勿分享密钥或回调链接。

旧版手机配对和未绑定的 OAuth 授权需要重新授权。确认新版可用后在面板撤销旧 MCP 设备。新进程使用独立签名通道。访问令牌最长 1 小时，授权本身不设到期时间，刷新令牌轮换。MCP 进程重启后内存中的访问令牌清空，协作写权限需重新授权确认；单独重启 MCP 后可重新点连接恢复。停止时退出 MCP 进程，在 ChatGPT 删除连接。撤回网关写权限时执行 --read-only 并重新加载网关。

## 工具与验收

- get_system_status、list_projects、get_project、list_models 查看桌面连接、授权项目、最近 10 个会话、待办数量，以及桌面可见模型与自定义供应商模型的推理强度列表。
- list_threads 按标题或预览搜索，继续传入 nextCursor 作为 cursor，直到 truncated 为 false。每次最多查 5 页。按完整 Windows 路径过滤会话。
- get_thread 查看模型和最新轮次。read_thread、get_turn_details、get_thread_changes 读取对话、单轮命令输出与退出码、记录的文件补丁。使用 before 向前翻页，每页最多 40 段，每段最多 1600 个 UTF-16 单元。结果取自桌面历史，命令退出码需要结合具体测试判断。常见凭据会遮盖，历史与补丁仍可能含私人数据。
- list_pending_requests 只展示待处理问题与审批摘要，最多 40 条。请在手机或电脑处理。
- create_thread、create_chat、send_message、interrupt_turn 需协作权限。每次独立操作生成唯一 requestId（8 至 80 位字母、数字、下划线或短横线）。丢失回复时先用 get_operation 核对，结果不明时人工检查原会话，避免换编号重发。去重受网关现有日志保留窗口限制。
- get_task_status 和 wait_for_task 按 threadId、turnId 检查具体任务，单次等待最多 15 秒。accepted 仅代表已下发。验收时在测试会话要求 Codex 只回复一条确认消息，核对状态和执行记录，再手动验证中断。隔离测试使用临时目录、真实签名网关和模拟桌面，真实写入需另行验收。
