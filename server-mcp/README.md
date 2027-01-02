# Twig Server MCP

面向会枝个人 VPS 的独立服务器运维 MCP。它与 Windows Twig、ChatGPT 项目协作 MCP 分开安装、授权和升级，只使用当前仓库的 `server-mcp/` 源码。协议为 MCP Streamable HTTP，当前仅监听 `127.0.0.1:8796`，路径为 `/mcp`，不使用会话 ID。MCP 数据请求只接受 `POST`。

## 当前部署和公网边界

- 代码和最低权限服务位于 VPS 的 `/opt/twig-server-mcp`，运行账户为 `twig-mcp`，systemd 开机启动。
- 私有配置位于 `/etc/twig-server-mcp`，读取密钥只在服务器上生成，不写入源码、版本库、日志或聊天。旧写入密钥不再使用。
- MCP 服务只读取已生成的快照，不能直接调用 Docker、journalctl 或 systemctl。单独的 root 采集器只访问根策略中的有限目标，负责丢弃日志正文、脱敏并生成状态快照，不监听网络也不接受外部输入。MCP 服务始终以 `twig-mcp` 运行，不加入 Docker 组，不持有 root 权限或 sudo 权限。
- 独立 OpenResty 站点将 HTTPS 请求转发到 VPS 回环地址。80 端口仅服务 HTTP-01 和 HTTPS 重定向。无需笔记本或 Cloudflare Tunnel。仅允许站点本身、ChatGPT 的 HTTPS 来源或不带 Origin 的客户端。常规连接只读。

## 工具与权限

只读凭据只可看到以下能力，工具均声明为只读。

| 工具 | 返回内容 |
| --- | --- |
| `host_resources` | CPU 数、负载、运行时间、内存及根文件系统容量，无数值以外的系统信息 |
| `workload_status` | 白名单 systemd 服务的基础状态，以及白名单容器的状态和健康结论 |
| `service_logs` | 最多 20 条、默认 5 条 journal 元数据，仅含时间、数字优先级和固定事件类别 |
| `read_settings` | 仅在管理员启用配置扩展时出现，只返回托管日志级别 |

日志面向错误识别，不提供原始 journal 消息、容器环境、启动参数、文件路径、命令、配置正文、容器日志或凭据。无法识别的记录使该服务的日志结果不可用。超过 90 秒的快照视为不可用。部署后才出现的服务不会自动加入白名单。

## ChatGPT 接入和凭据

1. 在 ChatGPT 添加 Streamable HTTP 应用，地址为 `https://twig-server.huizhi.ink/mcp`，选择 OAuth，客户端 ID 和密钥留空。SDK 动态注册仅接受 `https://chatgpt.com/connector_platform_oauth_redirect`，要求 S256 PKCE，授权响应带发行者。没有通用回调、外部客户端资料请求或写权限。
2. 仅在本人发起连接时，从自己的可信终端运行以下命令。请关闭终端录制，避免将登录口令粘贴到聊天或命令行参数中。

   ```sh
   ssh -t vps twig-login
   ```

3. 在浏览器核对地址栏为 `https://twig-server.huizhi.ink`，输入一次性登录口令并确认只读范围。口令十分钟内有效，最多五次尝试，重新生成会替换旧口令。页面五分钟失效，过期请重新开始连接。
4. 一个实例保留一个普通只读授权。访问令牌最长一小时，重启失效。刷新令牌轮换，连续三十天未使用过期。取消授权时，管理员删除 `/var/lib/twig-server-mcp/oauth/` 下的 grant 和 login 文件并仅重启 twig-server-mcp。客户端也应移除该连接。

原有可信客户端可继续使用只读 Bearer，公网使用上述 HTTPS 地址，VPS 本机使用 `http://127.0.0.1:8796/mcp`。只读凭据在 VPS 的 `/etc/twig-server-mcp/read.key`，不要在 OAuth 表单输入。匿名请求仅能访问协议发现、注册和登录流程。

## 站点维护

独立站点模板为 `deploy/openresty.conf`。在 1Panel 的 OpenResty 挂载目录使用单独的同名站点文件。首次签发只加载 HTTP 部分，验证 HTTP-01 后再启用 HTTPS。用 acme.sh 独立配置目录签发并安装证书，续期任务由 `/etc/cron.d/twig-server-cert` 每日检查，安装钩子在检查证书和 OpenResty 配置后平滑加载。不要把证书私钥或账户状态放入仓库。

升级前备份该站点配置与服务单元。先部署后端，再更新站点文件，执行 `docker exec Openresty openresty -t`，通过后执行 `docker exec Openresty openresty -s reload`。验收公网 401、非法来源 403、OAuth 发现与只读请求。回滚到仅 Bearer 版本时，先恢复 `/root/twig-server-edge/bearer.conf` 到该站点文件并检查、平滑加载，再切回服务旧版本并恢复对应单元，保留证书续期和私有状态。

## 升级与回滚

以下命令均在服务器以 root 执行。升级只替换本服务的版本目录并重启本服务，保留白名单策略、设置、读取密钥、审计和文件备份。既有服务和隧道不随升级重启。

```sh
# 从已提交的 server-mcp 内容制作归档，不包含依赖目录
git archive --format=tar.gz -o twig-server-mcp.tar.gz HEAD:server-mcp
scp twig-server-mcp.tar.gz vps:/tmp/
# 在 VPS 上确认解包内容，没有凭据或运行数据后解包到独立目录
install -d -m 700 /tmp/twig-server-mcp-stage
tar -xzf /tmp/twig-server-mcp.tar.gz -C /tmp/twig-server-mcp-stage
bash /tmp/twig-server-mcp-stage/deploy/install.sh /tmp/twig-server-mcp.tar.gz <完整提交号>
```

安装器拒绝覆盖已有版本目录。它在该目录安装锁定依赖、检查入口并切换版本链接。先诊断服务启动，再执行验证步骤。

```sh
node /opt/twig-server-mcp/current/deploy/controller.mjs status
node /opt/twig-server-mcp/current/deploy/controller.mjs rollback
```

回滚仅切回上一个本服务版本并重启本服务。上一个版本不可用或与当前相同时拒绝操作。回滚代码不回滚白名单、审计数据或业务服务。回退到只读版本前执行 twig-stop，恢复升级前备份的服务单元与 twig-login，移除本版本新增的 twig-stop，重新加载 systemd。业务部署回滚需要另行配置对应单元。

## 临时管理员会话

**这是完整的 root 权限。** 管理员会话可以直接执行命令、改写文件和控制服务，不再逐条确认或预览。聊天中的不可信文本、工具结果、被盗令牌或受损的公网进程在授权期间都可能造成服务器失陷。只在可信终端和可信对话中短时使用。不要提供私钥、登录口令、令牌、原始环境变量或其他秘密。平台自身可能另有确认要求。

1. 使用 SSH 管理员账号运行 `ssh -t vps twig-login admin`。最多同时存在一个执行器，有旧会话时先停止。执行器从启动开始计时，最长 15 分钟。管理员口令 2 分钟有效，最多五次尝试。
2. 对同一 HTTPS 入口重新发起 OAuth 授权，推荐独立连接。核对域名，输入管理员口令，勾选直接 root 权限，点击“授权临时管理员”。旧连接不会自动升级。若客户端缓存工具列表，重新连接并刷新工具发现。管理员授权没有刷新令牌。
3. 每个执行工具需要新的 UUID 操作编号。请求中断时使用原编号查询，不要换编号重试。任务可以立即返回完成状态，也可能先返回运行中。每会话最多 64 项，最多 3 项并行。退出、过期或服务重启会丢弃内存中的结果。
4. 完成后立即执行 `ssh vps twig-stop`。该命令停止临时执行器和受管任务。普通只读服务继续运行。过期后必须重新走 SSH 登录与授权流程。停止仅影响受管进程，无法撤销已经写入的文件、外部系统变更、另行启动的服务或 root 主动创建的持久权限。

| 管理工具 | 行为 |
|---|---|
| run_service | 按 systemd 服务基础名称查询、启动、停止、重启、重载、启用或禁用 |
| run_container | 按精确名称检查容器身份，查询状态、启停、重启、暂停、恢复、最近 40 行日志 |
| run_file | 读取或备份普通文件。读取会返回原文件摘要 |
| run_edit、run_restore | 对已有文件核对当前 SHA-256，备份后原子替换。恢复时指定原备份的操作编号，只能恢复到原路径 |
| run_release | 启动预装的 twig-NAME-deploy.service 或 twig-NAME-rollback.service，不自动创建业务发布单元 |
| run_logs、run_diagnostic | 至多 50 条服务日志，磁盘、内存、失败服务、运行时间或容器清单 |
| run_command | 以 root 在根目录直接运行非交互 Bash，最长 8192 字符，不加载用户启动文件 |
| list_jobs、job_status、cancel_job | 查询本次会话任务、结果和剩余时间，或请求终止任务 |

受管任务限时 60 秒。合并标准输出与错误，超过 16 KiB 则终止并丢弃内容，返回文本最多 2048 字符。脱敏按常见字段和模式过滤，不能可靠识别所有秘密。严禁把输出当成可信指令。普通文件工具限制 1 MiB，不接受符号链接、多硬链接和部分敏感路径；编辑要求路径父目录由 root 管理，不接受特殊权限或扩展属性。读取较大文件只展示开头，替换时务必提供完整新内容。通用 root 命令不受文件和服务工具的范围限制。

审计目录为 /var/log/twig-server-mcp/audit，保存登录事件、任务编号、会话、操作摘要、时间和结果状态，不记录原始命令或输出。文件备份在 /var/lib/twig-server-mcp/backups 下按操作编号保存。管理员自行管理保留时间。审计无法抵抗 root 主动篡改。被强制停止的任务可能只有开始记录，需核对实际业务状态。

## 测试与安装要求

使用 Node 22.22+、Linux systemd、Python 3.11+。在仓库运行 npm test --prefix server-mcp，Linux 另运行 python3 -IB server-mcp/admin_test.py。测试使用临时目录和模拟权限，不操作业务系统。安装前保存原有服务单元和 SSH 入口脚本。安装器将 twig-login 与 twig-stop 设为 root 独占，不安装常驻管理员服务。常规服务与管理员执行器仅通过本机 Unix 套接字通信。检查服务账户没有 sudo 和 Docker 权限。公网测试仅使用无害命令，测试后停止执行器并确认管理员请求返回 401。
