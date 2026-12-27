# 二次开发维护交接（huizhiLLL fork）

本文档面向后续接手维护本 fork 的开发者或 AI agent，记录仓库来源、本机部署形态、本地定制点、已知风险和常用操作。写于 2026-12-27。

## 1. 为什么维护这个 fork

选择 `codex-phone` 的核心原因：它专门接管**官方 Codex 桌面应用里已存在的原生会话**，手机与电脑共用同一个会话 ID、同一份上下文和工具执行环境，而不是另起一个独立的 Codex CLI 进程。

其他方案（如 Orca、remodex、sozoro 等）更重，且大多自己启动独立的 agent 进程，不能直接复用桌面版里已经开着的这条会话。

上游现状（接手时评估过）：

- 原仓库：`SunS1eep1ng/codex-phone`，单人项目，星标约 2，社区几乎为零。更新集中在 2026-11-01（v0.1.0）和 2026-12-21～22（v0.2.0～v0.3.1）两个爆发期。
- 界面与协议上游：`YusenDu/codex-remote-bridge`，固定在 **v0.1.101**（2026-08-06 后停更，3 个星标）。
- 最早的上游 `friuns2/codexui` 原地址已 404。

因此**不指望上游继续维护**。本 fork（`huizhiLLL/codex-phone`）由用户自行做长期二次开发与细节维护。上游后端源码包通过 `scripts/prepare-upstream.mjs` 固定下载并按 `upstream.lock.json` 的 SHA-256 校验（构建时编译成 `dist/upstream/dist-cli/server.mjs`）；前端 Vue 源码已收编进仓库 `web/` 目录，由 Vite 直接编译，不再下载或使用上游预编译网页包（`web.zip`），不依赖上游后续更新。

## 2. 本机私有部署形态（与代码分离）

真实运行的部署**不在**源码仓库目录里，而是在独立私有状态目录：

- **源码仓库（开发）**：`C:\path\to\codex-phone（用户本地仓库位置，示例路径）`
- **私有状态目录（运行）**：`%LOCALAPPDATA%\codex-phone-private`
- **当前激活版本目录**：读取 `<私有状态目录>\install\active.json` 中的 `root` 字段（升级后指向 `install\generations\<新版本ID>`）。管理脚本会自动转发到激活版本，但手动 `node` 调用前建议先读 `active.json`。
- **设备身份**：`deviceId` 保存在 `<私有状态目录>\config.json`，手机长期凭证与授权哈希保存在私有目录的 auth 状态里。升级时这些全部保留，**无需重新配对手机**。

### 外网入口：正式 Cloudflare Named Tunnel（不用快速隧道）

- 公开入口：`https://codex.huizhi.ink`。
- 配置方式：`relay.provider = "provided"`，`relay.endpoint = "https://codex.huizhi.ink"`（即自有 HTTPS 入口模式）。
- 底层复用用户已有的正式 Named Tunnel `win-huizhi`（ID `c13415da-c185-4795-bd62-5ebc665ef5a9`），由 Windows 系统服务 `Cloudflared`（LocalSystem，开机自启）托管运行。
- 云端配置中该隧道的 ingress 追加了一条 `codex.huizhi.ink -> http://127.0.0.1:<网关端口>`（保留原有 `cuberoot.huizhi.ink` 规则不动，通配 `http_status:404` 规则放最后）。DNS 中 `codex` 是指向 `<tunnel-id>.cfargotunnel.com` 的已代理 CNAME 记录。
- 因为网关监听端口存在私有配置 `ports.gateway`（当前 53850）中，升级重启时端口保持不变。**不要把端口改成随机或转发 `ports.control` / `ports.desktop`。** 网关只校验 `Origin` 是否等于 `relay.endpoint`。
- 最初部署测试时创建的 Cloudflare Worker `codex-phone-7ef9977e` 和其 KV 命名空间**已删除**，不再使用。本地私有目录下的 `cloudflare\wrangler.json` 只是历史残留配置，不影响运行。

### 模型渠道与代理环境

- 用户 Codex 桌面使用的不是 OpenAI 官方直连，而是自定义模型渠道 `magpie`（配置在 `%USERPROFILE%\.codex\config.toml` 的 `[model_providers.magpie]`，`base_url` 为本地 `http://127.0.0.1 的 3425 端口下的 `/v1`（`http://127.0.0.1` 拼接 `:3425/v1`）`）。
- 进程级代理 `config.proxy` 保持为空 `""`（直连即可访问 Cloudflare）。**注意**：若用户网络环境变化需重新设代理，使用 `setup --proxy http://127.0.0.1:<port>`；本机代理软件（10808 端口）不一定随开机启动，**重启电脑后若残留代理指向未运行的端口会导致 `relay_unavailable`**，此时执行清空代理命令即可。

## 3. 本 fork 相对原仓库的源码改动

首次定制提交：`83bfd57 fix: support Store-container launch, proxy clearing, and custom provider models`（2026-12-26）。

1. **商店版 Codex 在官方包容器内启动**（`src/windows.mjs` 的 `desktopLaunchSpec` / `ensureDesktop`）
   - 背景：Codex 是微软商店 MSIX 应用。直接运行 `C:\Program Files\WindowsApps\OpenAI.Codex_...\app\ChatGPT.exe` 会绕过商店容器，读到非容器路径 `AppData\Roaming\Codex` 下的空配置，导致每次自动重开都提示「重新登录」。正常从商店入口启动读的是容器路径 `AppData\Local\Packages\OpenAI.Codex_2p2nqsd0c76g0\LocalCache\Roaming\Codex` 下的登录状态。
   - 实现：路径包含 `WindowsApps` 时，改用 PowerShell 的 `Invoke-CommandInDesktopPackage -PackageFamilyName <包族名> -AppId App -Command <ChatGPT.exe路径> -Args '<调试参数>'` 启动。包族名从目录名 `<Name>_<Version>_x64__<PublisherHash>` 解析。非商店路径保持原直接启动方式。

2. **支持清空进程级代理**（`src/cli.mjs` 的 `setup --proxy`）
   - 原 CLI 只能设置代理不能清除。现在 `setup --proxy none` 或 `setup --proxy ""` 会将 `config.proxy` 清为 `""`（需先停止服务，与设置代理一致）。
   - 顺带修复 `src/cli.mjs` 错误处理末尾两处 `e.code?.startsWith`：当 `e.code` 不是字符串（如系统错误的数字 code）时会抛 `TypeError` 掩盖原始错误，已改为 `typeof e.code === "string"` 判断。

3. **自定义模型渠道的模型列表接口**（`src/gateway.mjs` 的 `listProviderModels` / `/codex-api/provider-models`）
   - 背景：上游手机界面请求 `/codex-api/provider-models` 拿模型列表，但原项目网关白名单 `allowedAPI` 不含它，直接返回 403。界面回退走原生 `model/list` 时，自定义渠道只返回当前选中的 1 个模型，导致手机端模型选择器里只有 1 个模型。
   - 为什么不直接放行给上游后端处理：`service.mjs` 启动上游界面服务前会把 `process.env.CODEX_HOME` 改写到私有目录的 `upstream-state`，上游后端读不到用户真实的 `config.toml` 和模型供应商配置，且可能去拉起独立的 CLI AppServer。
   - 实现：在 `gateway.mjs` 内直接处理 `GET /codex-api/provider-models`（仍受手机配对鉴权保护，且加入了白名单）。`readCustomProviderConfig` 从 `config.codexHome || join(homedir(), ".codex")` 读取真实 `config.toml`（**不要读 `process.env.CODEX_HOME`**，它已被改写到隔离目录），解析 `model_provider`、对应 `model_providers.<name>` 小节里的 `base_url`、`experimental_bearer_token` 和 `http_headers`，向该供应商请求 `<base_url>/models`。
   - 安全约束：密钥只留在服务端请求头里，返回给手机的 JSON 仅包含模型 ID 列表（`data`、`exclusive`、`providerId`）。失败时回退到原生 `model/list`，并确保当前 `model` 在列表里。

### 后续本 fork 演进（2026-12-27）

- 手机聊天网页已从上游预编译包切换为仓库内 `web/` 目录的 Vue 源码直编（`scripts/build.mjs` 调用 `vue-tsc` 类型检查和 Vite 构建），不再使用 `web.zip`。
- 原 `src/mobile.js` 与 `src/mobile.css` 已合并进 `web/src/`（`App.vue`、`ThreadConversation.vue`、`useUiLanguage.ts`、`usePhoneMenuBridge.ts` 与 `style.css`）并删除。APK 构建不再注入 `mobile.js`/`mobile.css`，仅按需注入 `activity`/`inbox`/`live`/`pictures` 兜底脚本（`assets/inject.js`），需要配合更新后的 APK 使用。
- Windows 托盘面板界面按 Codex 桌面端设计规范重做（`windows/Main.xaml` + `windows/PanelTheme.xaml` + `windows/Theme.cs`）：去掉原蓝色渐变插画横幅与 Viewbox 拉伸缩放，字体栈、字号行高与色板完全对齐手机端 `web/src/style.css` 的 `--ds-*` 设计令牌（文字 `#202124`/`#63666b`/`#8e9096`、低饱和绿 `#3d8b72`、灰蓝 accent `#3b4a5a`、实色边框 `#e6e6e9`、列表 13px/20px 字重 430、标题 15px/16px 600、正文说明 14px）；中文回退使用 `Noto Sans SC`（避免微软雅黑粗体内嵌点阵导致锯齿），显式开启 `TextRenderingMode=Grayscale` + `TextFormattingMode=Ideal`（保持默认 `TextHintingMode=Auto`，不可设 Fixed），并内嵌 `windows/Panel.manifest` 声明 `PerMonitorV2` DPI 感知，避免 125%/150% 缩放下被系统位图拉伸模糊。支持浅色/深色主题（默认跟随 Windows，顶栏月亮/太阳按钮手动切换并保存在 `HKCU\Software\RemoteVibe\Theme`）。界面资源仍全部内嵌在单个 `build/RemoteVibe.exe` 中，安装与升级打包流程不变。

## 4. 二次开发、测试与部署升级流程

### 构建与测试规范（来自仓库 AGENTS.md）

- Node 要求 `>=24.16.0`（本机 `C:\nvm4w\nodejs\node.exe` 为 v24.19.0）。
- 拉取依赖：`npm ci`（直连 npm 可用；若 esbuild/workerd 因 npm allow-scripts 警告缺平台二进制导致构建失败，再检查脚本权限）。
- 上游源码包下载在直连下可能被 GitHub 连接重置。可复用已有缓存（SHA-256 校验一致即可）：
  将旧激活目录 `.cache\source.tar.gz` 复制到新仓库 `.cache\` 目录下（源码仓库升级时安装事务也会自动复制该缓存到候选目录），或临时给构建终端设置 `HTTPS_PROXY` 环境变量。前端源码已在 `web/` 目录内，不依赖 `.cache/web.zip`。
- 提交前必跑：
  ```powershell
  npm run build
  npm test
  npm run audit:publish
  ```
- **`audit:publish` 规则注意**：
  - 所有 `git` 跟踪的文件**必须加入 `public-files.json` 的 `files` 数组**（新增文档/测试文件别忘了加），否则报 `NON_WHITELISTED_TRACKED_FILE`。
  - 文件内容不能出现 Windows 用户目录（Users 下）带真实用户名的绝对路径（占位用户名仅限 `EXAMPLE` 或 `YOUR_USER`）、`http(s)://127.0.0.1:<端口>` 字面量、疑似密钥/token。测试里需要本地端口时请用动态获取或字符串拼接/占位域名（如 `http://proxy.example.invalid:8080`）。
- 代码格式化：使用 devDependencies 中的 `node node_modules/prettier/bin/prettier.cjs --write <改动文件>`。
- Git 提交规范：Conventional Commits（如 `fix: ...`、`feat: ...`），**不要加 Co-Authored-By trailer**。
- 网络注意：本机 Git 全局配置了 本机回环地址加 10808 端口（HTTP 代理）。代理软件没开时 git push/fetch 会报 127.0.0.1 连接失败，用 `git -c http.proxy= -c https.proxy= push` 临时绕过直连，或临时给 `git -c http.proxy=...` 传本地 10808 代理地址推送。

### 本地升级部署命令

升级前建议先正常退出「远程vibe」托盘面板（右键托盘图标 → 退出面板；点窗口 × 只会收进托盘），并停止接入服务（不退出 Codex 桌面本身）：

```powershell
$state = Join-Path $env:LOCALAPPDATA 'codex-phone-private'
$oldRoot = (Get-Content (Join-Path $state 'install\active.json') -Raw | ConvertFrom-Json).root
node (Join-Path $oldRoot 'scripts\manage.mjs') --state $state stop --json
Set-Location <你的源码仓库路径>
.\scripts\Update.ps1 -StateDirectory $state
```

升级脚本流程（`scripts/install-transaction.mjs`）：
1. 在私有目录创建独立候选 generation 目录，复制源码、装依赖、编译面板和构建、跑 191 项测试、跑 `audit:publish`、做隔离 setup 验证。
2. 全部通过后原子切换 `install\active.json` 指针、更新开始菜单快捷方式；若激活失败自动回滚到 `previous` 目录。
3. 如果升级前服务是停止状态，切换后服务可能处于停止状态，手动拉起即可：
   ```powershell
   $newRoot = (Get-Content (Join-Path $state 'install\active.json') -Raw | ConvertFrom-Json).root
   node (Join-Path $newRoot 'scripts\manage.mjs') --state $state start --supervise --json
   node (Join-Path $newRoot 'scripts\manage.mjs') --state $state doctor --json
   ```
4. 若旧面板进程还在运行，确认它退出后从新 `root` 启动 `build\RemoteVibe.exe` 即可。

### 日常管理

```powershell
$state = Join-Path $env:LOCALAPPDATA 'codex-phone-private'
$root = (Get-Content (Join-Path $state 'install\active.json') -Raw | ConvertFrom-Json).root
$cli = Join-Path $root 'scripts\manage.mjs'
node $cli --state $state doctor --json
node $cli --state $state status --json
node $cli --state $state phones list --json
node $cli --state $state pair --open
```

`doctor --json` 退出码 0 表示原生会话读取、外网入口身份、匿名 HTTP/WSS 拒绝全部通过；2 表示需要人工处理或未就绪（看具体 `code` 字段）；1 表示命令本身失败。

## 5. 已知约束与后续维护重点

- **重启电脑后不会自动拉起接入服务**：原项目首版不安装 Windows 登录自启动（`Cloudflared` 系统服务会自启，但 `codex-phone` 的 Node 接入服务和守护不会）。重启后打开「远程vibe」点开启服务，或手动执行 `start --supervise`。
- **不要重启 Codex 桌面来强刷连接**：接入服务通过 `127.0.0.1` 调试端口注入桌面渲染进程。若桌面未带调试端口运行，服务每 5 秒轮询一次，等用户**正常退出（含系统托盘）**后用商店容器接口自动拉起。切勿强制结束桌面进程（会导致未保存状态丢失或异常锁文件）。
- **跟随桌面版内部模块变化**：`native.mjs` / `desktop-service.mjs` 依赖桌面渲染器加载的模块（如 `app-shared-*.js` 和暴露 `appServices.appServerManagers` 的 webpack chunk）。Codex 桌面商店更新后若返回 `UNSUPPORTED_DESKTOP_*`、manager 或 history 超时错误，需优先排查新版本的模块入口名、模块匹配正则或内部 API 参数变化。
- **尚未实测的硬件项**：项目官方兼容性文档中列出的部分真机项（如移动数据下完整验收、真实权限审批流、隧道切换演练）未全部走完。当前已实测通过：手机扫码配对、手机向电脑现有会话发送消息并确认同一会话 ID 收到。
- **保持上游版权与隐私红线**：不要提交官方桌面二进制、提取的桌面代码、私有状态目录内容（`config.json`、密钥、配对码、手机凭证）、日志或签名 APK。不要读取或复制 OpenAI 登录凭证文件。
