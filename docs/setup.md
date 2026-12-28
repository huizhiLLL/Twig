# Agent 部署指南（源码与本机部署）

先读根目录 `AGENTS.md` 并遵守安全边界。本指南供 Agent 帮用户部署或维护本仓库使用；仓库命令均在仓库根目录的 PowerShell 中执行。

## 0. 普通用户快速开始（下载安装包，无需源码环境）

普通用户直接从本仓库 Releases 下载对应版本的安装包，不需要安装 Node.js 或 Android SDK：

下载页：`https://github.com/huizhiLLL/codex-phone/releases`

| 平台 | 下载文件 | 作用 |
| --- | --- | --- |
| Windows 电脑 | `RemoteVibe-v<版本>-Setup.exe` | 精简版 Windows 安装器与托盘面板（内置 `cloudflared` 隧道，**需要电脑已安装 Node.js >= 24.16.0**；未做 Authenticode 代码签名，如出现 SmartScreen 提示，核对来源与 SHA-256 后选择“仍要运行”） |
| Android 手机 | `codex-phone-v<版本>.apk` | 已签名的安卓客户端（最低 Android 8 / API 26，需现代系统 WebView，无需 Google 服务） |
| 校验文件 | `SHA256SUMS` | 两个安装包的 SHA-256 校验值 |

安装与使用步骤：

1. **核对完整性（可选但推荐）**：PowerShell 里用 `Get-FileHash <下载的文件> -Algorithm SHA256` 对比 `SHA256SUMS` 中的值。
2. **安装电脑端**：确认 PowerShell 里执行 `node -v` 显示 `v24.16.0` 或更高版本（没有的话先从 https://nodejs.org 安装 LTS）。运行 `RemoteVibe-v<版本>-Setup.exe`，点「安装」。安装器使用系统 Node.js 把程序部署到 `%LOCALAPPDATA%\codex-phone` 的独立版本目录并创建「远程vibe」入口，之后打开「远程vibe」面板。重复运行安装包就是覆盖升级，会保留设备身份和已配对手机。
3. **配置公网入口（Cloudflare 首次会自动准备部署工具）**：在面板「连接设置」里选择 Cloudflare（按提示完成浏览器授权、选择账号并发布；首次使用 Cloudflare 功能时，程序会在私有状态目录 `tools/` 下自动下载安装锁定版本的 Wrangler，之后升级和重配都直接复用，无需手动 `npm install`）或填入用户自有 HTTPS 入口。配置方法及约束见下文第 3 节。
4. **安装手机端**：把 APK 传到手机安装。如果手机上装过**上游原版 `SunS1eep1ng/codex-phone`** 的 APK，因为签名证书不同无法覆盖安装，需先卸载旧版再安装本版（会清除手机上的旧配对，之后重新扫码即可）；装过本仓库 Releases 签名的版本可直接覆盖安装。
5. **连接桌面与配对手机**：在面板点「重新检查」直到原生会话就绪（若提示 `desktop_normal_exit_required`，请正常退出 Codex Desktop 含右下角托盘后让它自动重开）。然后在面板点「配对手机」生成二维码，用手机 App 扫码并确认地址配对。
6. **验证**：在手机上给已有的原生会话发一条测试消息并确认电脑端同步显示；用移动数据打开一次确认外网入口正常。之后日常使用直接重开手机 App 即可免密进入。

卸载与升级注意：

- 本地卸载只清理本项目的电脑端程序与私有状态，不删除官方 Codex Desktop，也不自动删除用户的 Cloudflare Worker/KV。
- 源码安装、开发调试和无人值守部署按下面第 1 节开始操作；安装包内置的 Node 运行环境路径记录在 `%LOCALAPPDATA%\codex-phone\install\active.json`。

## 1. 部署前检查

- 环境要求：Windows x64、Node.js `>=24.16.0`、Git，以及**已安装并登录的官方 Codex 桌面应用**。
- 只接管桌面原生会话，绝不改用独立 Codex CLI 会话或其他模型 API 兜底；不读取、复制或上传 OpenAI 登录文件。
- 先查现状再改动（替换 `$state` 为用户实际状态目录；默认 `%LOCALAPPDATA%\codex-phone`）：

```powershell
$state = Join-Path $env:LOCALAPPDATA 'codex-phone'
node scripts/manage.mjs --state $state status --json
node scripts/manage.mjs --state $state doctor --json
```

- 只问用户无法自动发现的信息：公网入口用 Cloudflare 还是自有 HTTPS、是否需要进程级代理。不要假定代理端口、要求买域名或升级付费套餐。
- 退出码约定：`0` 成功，`2` 需要人工操作或尚未就绪，`1` 执行失败。`status` 只反映后台服务状态，不代表桌面原生会话和外网入口都可用。

## 2. 本地安装

首次安装执行（默认状态目录；需要隔离测试实例时始终加 `--state <目录>`，并使用独立中转资源）：

```powershell
.\scripts\Install.ps1
# 或指定状态目录：
node scripts/install.mjs --state $state
```

安装器会安装依赖、编译前端和面板、运行测试并生成开始菜单入口。重复安装或 `--upgrade` 会保留设备身份、密钥、已配对手机和自定义配置。运行状态目录必须在仓库之外。

## 3. 配置公网入口（二选一）

### A. 托管 Cloudflare（无需自有域名）

1. 运行 `npx wrangler login`，由用户本人在浏览器完成授权；短码或回调过期就重新登录获取新码，不反复重试旧码。
2. 用 `npx wrangler whoami` 确认账号；多账号时请用户指定，禁止把 token 写进对话或日志。
3. 部署中转并启动：

```powershell
node scripts/manage.mjs --state $state relay cloudflare deploy --account <ACCOUNT_ID> --json
```

如账号未开通 `workers.dev` 子域名，请用户到 Cloudflare 控制台 Workers & Pages 开通后重试。Quick Tunnel 换址后会自动重新注册，KV 传播约需一分钟。

### B. 用户自有 HTTPS/WSS

```powershell
node scripts/manage.mjs --state $state setup --endpoint https://<用户域名> --json
node scripts/manage.mjs --state $state start --supervise --json
```

反向代理要求（先启动服务，再从私有 `config.json` 读取 `ports.gateway`）：

- **只转发 `ports.gateway`**，绝不转发 `control` 或 `desktop` 端口，也不把配置文件发给任何人。
- 转发到 `http://127.0.0.1:<gateway端口>` 的**根路径**，不支持子路径挂载；必须开启 WebSocket Upgrade 转发并保留 Cookie、查询串和请求正文。
- 使用有效 TLS 证书，不关闭证书校验，不缓存业务响应；改写 `Host` 不等于获得授权。
- 远端代理需自行保证能安全连通这台电脑，不要把明文 HTTP 暴露到公网。

可选进程级代理：`setup --proxy http://127.0.0.1:<端口>`（只影响本服务相关进程，不改系统代理/DNS）。

## 4. 启动与诊断

```powershell
node scripts/manage.mjs --state $state start --supervise --json
node scripts/manage.mjs --state $state doctor --json
```

`doctor` 通过应同时确认：原生 `thread/list` 可读、公网入口身份匹配、匿名 HTTP 和 WebSocket 请求均被拒绝（401）。Worker 的 `/_bridge/health` 能打开只证明 Cloudflare 可达，**不代表**桌面已连接或外网链路正常。

常见错误处理：

| 错误码 / 现象 | 处理方式 |
| --- | --- |
| `desktop_normal_exit_required` | 请用户正常退出 Codex Desktop（包括右下角托盘图标），后台会自动重新打开并附加 |
| `desktop_not_installed` | 请用户安装并登录官方 Codex 桌面应用，不用 CLI 替代 |
| `desktop_port_owner_invalid` | 回环端口被其他进程占用；不杀陌生进程，报告端口占用情况 |
| `UNSUPPORTED_DESKTOP_*` / 会话读取失败 | 记录桌面版本与脱敏错误，作为兼容性问题反馈，不修改官方程序或打补丁 |
| `relay_not_configured` / `relay_unavailable` | 检查入口配置、隧道进程、DNS/TLS；匿名请求必须仍返回 401 |
| `authentication_boundary_failed` | 反向代理指向了非认证网关服务，立即修正代理目标，不绕过检查 |
| `pairing_expired` / `pairing_locked` | 配对码 10 分钟有效或错 20 次锁定，重新执行 `pair` |
| `wrong_computer` / 手机连不上 | 核对 HTTPS 入口是否属于本机；用移动数据测试，VPN 分流需放行本应用 |

## 5. 手机配对与用户验收

1. 安装与本仓库版本匹配的签名 APK（最低 API 26、target 35，需现代 Android System WebView；通用 APK 默认不内置网关地址）。
2. 运行 `node scripts/manage.mjs --state $state pair --open --json`，或在面板点「配对手机」。二维码、配对链接和 8 位配对码**只给用户本人看**，新生成的码会使旧码失效。
3. 请用户用手机扫码或粘贴 `quickLink` 配对，然后共同验收并如实记录“已实测 / 失败 / 未测”：
   - 在已有原生会话发一条无副作用测试消息，电脑和手机显示同一 ID 与回复。
   - 手机关闭重开应用免密恢复；用移动数据访问固定 HTTPS 入口。
   - 手机处理一次无害审批；在桌面回答下一题时手机待办自动消失。
   - 撤销测试授权后旧凭证与实时连接立即失效（测试完成后由用户决定是否重新配对）。

不要代替用户提交 Codex 的问题或审批，也不要把“编译通过 / 模拟测试通过”说成“真机已验证”。

## 6. 配置变更、升级与卸载

- 配置变更后执行 `stop` 再 `start --supervise` 使其生效；平时让面板最小化到托盘不等于停止服务。
- 源码升级：在仓库更新代码后执行 `node scripts/install.mjs --upgrade --state $state`，事务安装失败会自动回退旧版本。不要强杀托盘里的 `RemoteVibe.exe`；升级安装前如需关闭面板，请用户从托盘菜单选择退出面板。
- 卸载：运行 `node scripts/manage.mjs --state $state uninstall --json`，只清理本项目的本地组件与状态，不删除官方 Codex 应用或云端 Worker/KV。删除云端资源必须再次获得用户明确授权，并精确核对私有配置中保存的资源 ID。
