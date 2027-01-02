# Architecture, privacy and migration / 架构、隐私与迁移

## Ownership boundaries / 组件职责

- `src/native.mjs` discovers the already installed official Windows Desktop renderer via loopback CDP, probes manager methods, and validates a real native request. It does not copy credentials, extract application code into the release, or start Codex CLI.
- `src/renderer-bootstrap.ts` is an attributed MIT source adaptation. It finds a live local manager, resumes the same thread before sending, reads canonical history, and forwards notifications/approvals. Each process uses its own namespace; disposing it does not remove another companion's listeners.
- `src/agent.mjs` speaks upstream Agent v1 over a separate secret-protected local endpoint. It reconnects, limits concurrent work, coalesces recent duplicate requests and chunks large responses. Deduplication is process-local/recent, not an exactly-once guarantee after a PC/process crash; do not automatically replay a failed turn/start with a new request ID.
- `src/gateway.mjs` owns the actual listening HTTP server and upgrade authorization. Upstream receives already-authorized business traffic; its Agent endpoint is not exposed there. Control/Agent use a separate loopback port. No global HTTP prototype hooks or compiled bundle rewrites are used.
- `src/windows.mjs`, `service.mjs`, `cli.mjs` manage discovery, port ownership, dedicated shortcuts, process lease, component recovery and diagnostics. Desktop is never force-closed. The foreground service supervises its components; it does not install a Windows service or task that restarts the supervisor itself.
- `src/relay.mjs` implements Cloudflare and externally provided HTTPS. Per-user cloud identifiers/secrets stay in private state.
- `android/` contains the generic Java WebView client, separate public/dev IDs, blank default origin, HTTPS-only navigation and Keystore credential handling.
- `web/` contains the vendored Vue 3 + Tailwind CSS 4 frontend source based on upstream `codex-remote-bridge` v0.1.101 (with `web/LICENSE` and provenance in `licenses/THIRD_PARTY_NOTICES.md`). Mobile layout, default Chinese language on narrow screens, initial thread drawer behavior, and code/diff wrap and copy buttons live directly in `web/` source. `scripts/build.mjs` typechecks (`vue-tsc`) and compiles it with Vite into `dist/upstream/dist`, then composes `phone-recovery.js` and `phone-mobile.css` (activity, inbox and live assets) from `src/`. Prebuilt upstream web archives are no longer used.

The sidebar project list merges thread-derived groups with saved workspace roots and the Desktop's native `project/list` RPC (`sortKey: "position"`), so projects with no conversations still appear in Desktop order alongside their native display names. Existing thread groups are never hidden when a project list is unavailable. In the chat timeline, browser native scroll anchoring is disabled: when the user follows the bottom, layout growth pins directly to the bottom scroll offset without `scrollIntoView` or multi-frame bottom locks; when the user scrolls up, the first visible message element is kept at the same visual offset across content, overlay, and input-area height changes.

On narrow screens the mobile top chrome shows the conversation title with its live connection/running state; tapping the title opens Activity, and the right-hand action sheet contains the preview trigger. Preview opens a fullscreen `https://dev.huizhi.ink/` view (back, reload, external browser and copy-link controls). The embedded frame is fixed to the cross-origin https://dev.huizhi.ink origin and allows scripts plus same-origin (needed because Vite module scripts fail from an opaque null origin), while disallowing top navigation, `referrerpolicy="no-referrer"` and `noopener,noreferrer` external navigation, so no companion cookie or credential is passed to the preview. In message text and Markdown links, only HTTP(S) URLs on exact loopback hosts (`localhost`, IPv4 loopback `127.0.0.1` or IPv6 loopback `[::1]`) and port 3000 are rewritten to `https://dev.huizhi.ink` (preserving path, query and hash); credentials, other ports, spoofed subdomains and non-HTTP protocols are never rewritten, and the original URL remains copyable from the adjacent copy-original action. The mobile client does not expose the code-review, terminal or Git-branch control surfaces.

职责边界：原生模块只接官方桌面；渲染器源码适配器继续同一会话并转发审批；Agent 实现协议、分块和有限重复请求合并；网关统一处理监听与授权；Windows 模块管理启动和组件恢复；中转模块使用每位用户的配置；APK 不含维护者入口。重复请求保护不跨电脑／进程崩溃提供严格 exactly-once，发送失败不能盲目以新 ID 重放。

## State / 私有状态

Windows Setup stages a verified Node runtime, panel, Worker toolchain, cloudflared and selected runtime dependencies in an owned generation. The startup shortcut is opt-in and follows the selected generation. The panel reads the manual stop marker before starting remote access at sign-in.

Windows 安装包会在独立版本目录准备运行环境、面板、中继组件和必要依赖。登录启动入口由用户选择开启，并在升级时更新。面板在登录时先检查手动暂停记录。

Default `%LOCALAPPDATA%\twig`, overridable with `TWIG_STATE`/`--state`. Restrictive ACL permits current user and SYSTEM on Windows. Identity, secrets, phone credential/session hashes, generated Wrangler config, ports, process lease and logs live here. Upstream's `CODEX_HOME` is redirected into its own private subdirectory, so it does not use/mutate the user's official Codex configuration. Runtime writes are atomic and auth writes are serialized.

默认私有目录包含身份、密钥、手机授权哈希、Wrangler 配置、端口、运行租约与日志，Windows ACL 限制当前用户和 SYSTEM。上游的 CODEX_HOME 指向该安装自己的子目录，不使用官方 Codex 配置。配置原子写入，认证状态串行保存。

Git ignores runtime configs, logs, pairing pages, keys, signed APKs, caches and dependencies. Release assets are inspected before publishing, and no existing prototype installation is used as a source tree to upload wholesale.

私有配置、日志、配对页、签名密钥、缓存和依赖目录由 Git 忽略，不进入版本库；签名 APK 单独检查后作为 release 附件发布，不把现有安装目录整体上传。

## Trust / 信任范围

The phone has the user's native coding-agent authority, including tools and local file access allowed by Desktop. Local administrator malware or an attacker controlling your desktop account is outside the phone gateway's protection. HTTPS protects transport to/from the relay, but the relay terminates TLS and can see or modify requests. This release does not implement application-level end-to-end encryption. Device identity detects accidental/wrong routing; it is not remote attestation.

手机获得桌面编码代理的操作能力，包括桌面允许的文件和工具。网关不抵御已经控制桌面账户的恶意程序。HTTPS 保护传输，中转终止 TLS 并能观察／修改流量；首版不提供应用层端到端加密。设备 ID 防止错误路由，不是远程证明。

The public info endpoint exposes the installation's device ID and display name. No analytics are added by this project. Reused upstream UI can contain links/assets/integrations from upstream; unsupported API surfaces are blocked, but this is not a claim of a comprehensive third-party code audit. Inspect dependencies and your relay provider before granting access to sensitive work.

公开 info 接口含设备 ID 和显示名称。本项目不新增统计遥测；复用界面可能含上游链接／资源／集成，未支持的 API 已限制，但这不代表对全部第三方代码完成了全面审计。

## Recovery and installation generations / 恢复与安装代

The browser checks the current page epoch on every resume. A healthy connection stays on the same document. A verified recovery can request `summary=1` to omit duplicate message and approval bodies. Only versioned, marked JavaScript and CSS entry responses receive immutable browser cache headers from the Worker. The gateway keeps up to four short-lived history snapshots keyed by phone and thread, with a 20-second lifetime and an estimated size limit of 8 MiB per snapshot. Fresh reads, native events, disconnects and revocation invalidate reuse.

手机回到前台时探测页面连接。状态未变就保留原页面，恢复时可用 `summary=1` 省去重复传输的消息和审批正文。Worker 仅对带版本和网关标记的脚本与样式开放长期缓存。普通会话分页在电脑内存中按手机和会话区分，最多四份快照，每份估算上限 8 MiB，有效 20 秒。重新读取最新内容、相关会话事件、断线和撤销都会使快照失效。

The authenticated `/phone-api/recovery` probe exposes a stable service/native epoch and unresolved operation metadata. Full recovery obtains the native thread and approval snapshot before refreshing the existing UI. A document identifier associates an event-stream gap with its page; a new page does not inherit a late close from an older document. Drafts and selected attachments defer refresh. The identifier is not authentication. Multiple tabs share the origin cookie, so explicit multi-tab stream association remains outside the first single-WebView scope.

The journal stores only operation IDs, methods, thread/turn IDs, input hashes and outcome states. Interrupted pending writes become uncertain after restart. Neither reconnect nor the supervisor replays them. A user can acknowledge an uncertain record only after checking the conversation; acknowledging is not executing or declaring the native task completed.

Admin control protocol v2 signs both requests and responses with nonce-bound HMAC. The raw admin secret is not placed in request headers. A valid port/JSON response is insufficient to identify the service. Existing v0.1.0 upgrades stop the old service with its retained old CLI before switching; do not overwrite its dependencies or CLI first.

Installers prepare immutable code generations under private `install/generations`, then switch a validated active pointer. Interrupted activation chooses the previous verified generation. Failed activation restores it and rolls back owned shortcuts. Start menu entries point to the installed generation. Keep the bootstrap checkout for management and upgrades. Uninstall verifies that the panel has exited, removes pointers and schedules cleanup of marker-verified generations after the parent exits.

The first Twig upgrade from a pre-rename installation preserves the device identity, secrets, paired phones, relay settings and private state directory. Only after the old supervised service has stopped does the installer update the internal application and generation ownership markers; a failed candidate restores the original markers before restarting the old code. Separately owned old Start menu and login-startup shortcuts are removed only after their saved state directory matches this installation. When opened directly without command-line arguments, a managed-generation panel recovers its state directory only if its generation marker, active pointer and device identity all agree; explicit state selection still takes precedence.

The Twig panel uses WPF and a Windows tray icon. Its UI is laid out in `windows/Main.xaml`, styled by `windows/PanelTheme.xaml` (shared button, toggle, segmented-control, input, list, scrollbar and typography styles), and themed by `windows/Theme.cs` (matching the mobile web `--ds-*` palette in `web/src/style.css`, Segoe UI + Noto Sans SC + Microsoft YaHei UI font stack with `Grayscale` antialiasing and `Ideal` text metrics, an embedded `Panel.manifest` declaring PerMonitorV2 DPI awareness so 125%/150% scaling is not bitmap-stretched, and theme preference persistence under `HKCU\Software\Twig` defaulting to system theme). All XAML resources are embedded into the single `Twig.exe` by `scripts/build-panel.mjs`. It invokes `scripts/panel-adapter.mjs` with a fixed action and the state directory. Local status polls read authorized phone records and service state. A full diagnostic verifies native session access, endpoint identity and anonymous HTTP and WebSocket rejection. Pairing is explicit. The panel renders QR modules from the adapter's in-memory response and clears them on expiry or dismissal.

The dedicated launcher enables an external supervisor for the companion. It recovers a dead companion with bounded retry delays and does not force-close native Desktop. Explicit stop/uninstall inhibits recovery. Quick Tunnels remain a testing-oriented provider without an uptime guarantee or SSE support; recovery uses WSS plus authoritative snapshots. No new cloud provider or iOS client is included in this patch.

恢复探测区分原生读取、Agent 握手与页面事件断档，真正恢复时再取历史／审批快照。草稿和附件会延迟刷新。操作日志不存 prompt，未知结果由用户核对，不能自动重发。管理接口使用双向 HMAC；升级保留旧代，候选通过准备再切换；卸载的代目录清理由退出后助手验证归属后有界执行。独立守护只恢复本项目后台，主动停止会抑制恢复，不强制关闭原生桌面。

## Mobile activity / 手机活动

The gateway tracks up to 128 recent native turn events for the current driver, for at most 24 hours. An idle conversation alone never indicates completion. A foreground WebSocket on `/phone-api/live` announces changes. Activity reconciles every two minutes while connected and falls back to checks every 20 seconds for active work or 45 seconds when idle. Muting the bell stops these extra activity reads while Activity is closed. No external push provider is used.

网关在当前桌面连接中保留最多 128 条近期任务状态标记，最长 24 小时。仅凭空闲状态不能判断已完成。应用在前台通过 WebSocket 接收变化，活动列表每两分钟核对一次。连接中断时，有任务运行通常约 20 秒检查一次，空闲约 45 秒。关闭铃铛后，离开活动页就停止额外的活动列表检查。

On narrow screens the top-left floating button toggles the drawer and the title opens Activity; the composer no longer hosts an Activity button or a separate status row. Mobile `skills/*`, `plugin/*`, `app/list`, MCP management RPC and prompt preferences are refused at the native driver/gateway boundary. The gateway advertises support with a `twig-activity` metadata tag. Authenticated `GET /phone-api/activity` checks the selected device, reads one page of recent threads and the pending-request snapshot in parallel, and rechecks authorization before responding. Each page has up to 40 threads. Later pages use the opaque cursor and retain the first page's pending markers. Only summary fields are sent. A missing title can fall back to a short first line from the preview.

On earlier deployments the APK uses the existing list and pending endpoints concurrently. Filtering, project search and quick reopens reuse the current document's summary data. The view pauses polling while hidden, searching, scrolling away from the top or reading older pages. A tap switches the hash route within the selected computer. With unsent content the app asks the user to handle the draft first.

## Questions and progress / 提问与进度

The `twig-interactions` meta tag enables the inbox and live updates. The live channel sends progress labels and request identifiers. The existing chat socket streams message text. After a wakeup or reconnect, the phone reads `/phone-api/inbox` for the selected computer. Responses are bound to the phone, native connection and exact request snapshot. The gateway checks the pending request again and journals the write before sending. A lost confirmation requires explicit review.

The Desktop adapter routes synchronous questions through the native user-input response. On compatible Desktop services, the unanswered question index identifies the pending items in a turn. One native follow-up carries the answers to those items. The desktop coordinator handles delivery while working or after the turn completes. A plain chat message never implicitly answers an inbox form.

页面通过 `twig-interactions` 标记启用待办与实时更新。实时通道只传进度类别和请求标识，聊天正文沿用原消息流。手机收到通知或重连后重新读取这台电脑的待办。提交时重新核对手机、桌面连接和题卡内容，先记录操作状态，再将回答交给桌面。

同步问题走原生回答接口。支持异步提问的桌面提供未答问题索引，适配器将同一轮的回答合并为一次原生跟进，交由桌面决定如何继续。普通聊天和题卡分开处理。提交结果不明确时，用户需要先核对原会话。

## ChatGPT MCP / 项目协作

全项目模式通过原生项目清单按需解析本机根目录，按规范化路径生成稳定编号。独立聊天沿用侧边栏的 Documents/Codex/日期/目录规则，两种入口分别列举和创建。网关在写入前复查所选项目，并将执行目录绑定到目标会话；沙箱和审批策略由 Codex Desktop 自身设置控制。扩大或缩小授权范围时更换专用签名密钥并重新授权。

独立 MCP 进程通过本机控制端口上的专用签名通道访问桌面。网关从私有 mcp-access.json 载入项目根目录和独立的读写密钥。适配器使用独立目录中的 gateway.json，只读签名无法调用写入、配对或管理操作。默认关闭协作，启用时需网关写密钥、进程开关、OAuth 写权限和用户勾选。当前会话授权绑定到设备、读取密钥和公网来源，协作授权仅保留到进程退出。

网关按项目校验会话并筛选允许返回的内容，写操作通过既有操作日志防重复提交。操作编号跟踪下发状态，原生轮次编号跟踪执行结果。问题和权限审批仍由用户处理。配置与验收见 [MCP 指南](../mcp/README.md)。

模型与思考强度选择仅在 MCP 单次写入请求内解析和下发，不写全局配置。`list_models` 合并桌面 `model/list`（含分页）与自定义供应商模型列表；`thread/start` 接收 `model`，`turn/start` 接收 `model` 与 `effort`。带首条消息的创建会把所选参数透传给首轮 `turn/start`，参数或强度组合不合法时在进入写操作日志前明确报错。

## Server MCP / 服务器运维边界

`server-mcp/` 与 Windows 的 ChatGPT 协作 MCP 使用独立进程、账户、端口、凭据和授权，不复用桌面网关、本地控制端口或手机连接。它只监听 VPS 回环地址，由低权限账户读取系统资源和定时生成的白名单快照。独立的受限系统服务只读采集白名单状态，journal 只保留结构化元数据，应用正文在采集阶段丢弃。低权限服务不访问 Docker socket，不持有 sudo 或直接执行管理命令的能力。OpenResty 转发到回环地址。普通 OAuth 与静态 Bearer 只读。仅 SSH 管理员能启动最长 15 分钟的临时 systemd 执行器。执行器核对本地套接字对端的 UID、服务主进程、授权客户端和独立令牌，只接受一次性口令明确同意后产生的单个会话。每个任务的唯一编号先写入 root 独占审计，再启动短时任务单元。管理员授权不能刷新，停止服务或临时单元即失效。管理员工具发现严格为 run_command、job_status、list_jobs、cancel_job，不再注册独立业务操作；普通只读与原 Bearer 始终只见原来的三个查询工具。有效期内持有管理员令牌即可通过命令直接执行 root 操作，包括绕过工具限制和产生持久影响。完整约束及操作见 [Server MCP 指南](../server-mcp/README.md)。

## Migration / 迁移

Source and APK are reusable. Private identity, phone authorizations and cloud resources belong to an installation. On a new PC: install/sign in to official Desktop, move its conversations/projects through an appropriate separate process, deploy twig with a new state directory, configure your own relay, and re-pair the phone. Do not copy another person's state or signer. Keep your release signing key backed up separately if you maintain the APK, because Android updates require the same signer.

代码和 APK 可复用，私有身份、手机授权和云资源属于具体安装。换电脑需安装登录官方应用、另行迁移会话／项目、重新部署中转与配对；不要复制他人的状态或签名。维护 APK 时要另行备份项目签名密钥，Android 原位升级需要同一签名者。
