# Twig Server MCP

面向会枝个人 VPS 的独立服务器运维 MCP。它与 Windows Twig、ChatGPT 项目协作 MCP 分开安装、授权和升级，只使用当前仓库的 `server-mcp/` 源码。协议为 MCP Streamable HTTP，当前仅监听 `127.0.0.1:8796`，路径为 `/mcp`，不使用会话 ID。MCP 数据请求只接受 `POST`。

## 当前部署和公网边界

- 代码和最低权限服务位于 VPS 的 `/opt/twig-server-mcp`，运行账户为 `twig-mcp`，systemd 开机启动。
- 私有配置位于 `/etc/twig-server-mcp`，读取密钥只在服务器上生成，不写入源码、版本库、日志或聊天。写入密钥在首次启用写能力之前不存在。
- MCP 服务只读取已生成的快照，不能直接调用 Docker、journalctl 或 systemctl。单独的 root 采集器只访问根策略中的有限目标，负责丢弃日志正文、脱敏并生成状态快照，不监听网络也不接受外部输入。MCP 服务始终以 `twig-mcp` 运行，不加入 Docker 组，不持有 root 权限或 sudo 权限。
- 独立 OpenResty 站点将 HTTPS 请求转发到 VPS 回环地址。80 端口仅服务 HTTP-01 和 HTTPS 重定向。无需笔记本或 Cloudflare Tunnel。仅允许站点本身、ChatGPT 的 HTTPS 来源或不带 Origin 的客户端。外部请求不接受写入凭据。

## 工具与权限

只读凭据只可看到以下能力，工具均声明为只读。

| 工具 | 返回内容 |
| --- | --- |
| `host_resources` | CPU 数、负载、运行时间、内存及根文件系统容量，无数值以外的系统信息 |
| `workload_status` | 白名单 systemd 服务的基础状态，以及白名单容器的状态和健康结论 |
| `service_logs` | 最多 20 条、默认 5 条 journal 元数据，仅含时间、数字优先级和固定事件类别 |
| `read_settings` | 仅在管理员启用配置扩展时出现，只返回托管日志级别 |

日志面向错误识别，不提供原始 journal 消息、容器环境、启动参数、文件路径、命令、配置正文、容器日志或凭据。无法识别的记录使该服务的日志结果不可用。超过 90 秒的快照视为不可用。部署后才出现的服务不会自动加入白名单。

写入扩展生产默认禁用。管理员启用独立写入密钥并将确切目标加入 VPS 的根管理策略后，写入凭据能看到 `request_change`。它只能产生两分钟有效的待审批请求，不能执行操作。待审批请求绑定操作、范围和签名。管理员须在服务器终端查看操作并用 root 身份输入完整请求编号，才能执行一次。已成功审批的请求不能重放，审计记录位于 `/var/log/twig-server-mcp/audit`，失败结果也会记录。

- 服务与容器仅限于管理白名单中的 `start`、`stop`、`restart`。容器在执行前核对名称和当前 ID。参数以固定程序参数传递，不经过 shell。
- 受限配置当前仅支持托管日志级别 `info`、`warn`、`error`，不开放任意文件路径或正文。写入前保存备份到 `/var/lib/twig-server-mcp/backups` 同前缀位置。通用配置文件读写和备份不属于当前安全边界。
- 部署和回滚仅为管理员在策略中登记的完整 Git 提交预置同名 systemd 单元后，由审批执行。不存在任意命令、脚本路径、镜像名、Docker socket、容器 exec 或宽泛 root 入口。未登记的发布目标会被拒绝。

## ChatGPT 接入和凭据

1. 在 ChatGPT 添加 Streamable HTTP 应用，地址为 `https://twig-server.huizhi.ink/mcp`，选择 OAuth，客户端 ID 和密钥留空。SDK 动态注册仅接受 `https://chatgpt.com/connector_platform_oauth_redirect`，要求 S256 PKCE，授权响应带发行者。没有通用回调、外部客户端资料请求或写权限。
2. 仅在本人发起连接时，从自己的可信终端运行以下命令。请关闭终端录制，避免将登录口令粘贴到聊天或命令行参数中。

   ```sh
   ssh -t vps "runuser -u twig-mcp -- /usr/bin/node /opt/twig-server-mcp/current/oauth.mjs"
   ```

3. 在浏览器核对地址栏为 `https://twig-server.huizhi.ink`，输入一次性登录口令并确认只读范围。口令十分钟内有效，最多五次尝试，重新生成会替换旧口令。页面五分钟失效，过期请重新开始连接。
4. 一个实例保留一个授权。访问令牌最长一小时，重启失效。刷新令牌轮换，连续三十天未使用过期。取消授权时，管理员删除 `/var/lib/twig-server-mcp/oauth/` 下的 grant 和 login 文件并仅重启 twig-server-mcp。客户端也应移除该连接。

原有可信客户端可继续使用只读 Bearer，公网使用上述 HTTPS 地址，VPS 本机使用 `http://127.0.0.1:8796/mcp`。只读凭据在 VPS 的 `/etc/twig-server-mcp/read.key`，不要在 OAuth 表单输入。匿名请求仅能访问协议发现、注册和登录流程。

## 站点维护

独立站点模板为 `deploy/openresty.conf`。在 1Panel 的 OpenResty 挂载目录使用单独的同名站点文件。首次签发只加载 HTTP 部分，验证 HTTP-01 后再启用 HTTPS。用 acme.sh 独立配置目录签发并安装证书，续期任务由 `/etc/cron.d/twig-server-cert` 每日检查，安装钩子在检查证书和 OpenResty 配置后平滑加载。不要把证书私钥或账户状态放入仓库。

升级前备份该站点配置与服务单元。先部署后端，再更新站点文件，执行 `docker exec Openresty openresty -t`，通过后执行 `docker exec Openresty openresty -s reload`。验收公网 401、非法来源 403、OAuth 发现与只读请求。回滚到仅 Bearer 版本时，先恢复 `/root/twig-server-edge/bearer.conf` 到该站点文件并检查、平滑加载，再切回服务旧版本并恢复对应单元，保留证书续期和私有状态。

## 升级与回滚

以下命令均在服务器以 root 执行。升级只替换本服务的版本目录并重启本服务，保留白名单策略、设置、读取密钥、可选写入密钥和审计。既有服务和隧道不随升级重启。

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

回滚仅切回上一个本服务版本并重启本服务。上一个版本不可用或与当前相同时拒绝操作。回滚代码不回滚白名单、审计数据或业务服务。业务部署动作的回滚属于另一个需确认的发布单元，当前没有登记任何发布单元。

## 启用与使用写能力

默认安装不生成写入密钥。管理员应在明确需要时单独启用，不影响只读访问。

1. 在 VPS 上将具体服务、容器、发布提交或受限设置写入 `/etc/twig-server-mcp/policy.json`。保持文件所有者 root，同组 twig-mcp 仅可读。例如只允许 `manageServices` 包含 `docker`，不要把无权限的其他服务加入数组。容器必须先在 `containers` 中。清空管理数组可立即缩小范围。
2. 单独生成 root 与 twig-mcp 可读的 `/etc/twig-server-mcp/write.key`，不得与只读密钥相同。安装器在首次安装时支持 `TWIG_ENABLE_WRITE=1`，不会为已有实例自动轮换或覆盖密钥。
3. 重启本服务后，用存储秘密的客户端发送操作准备请求。模型不应索取或在聊天中展示写入密钥。只读客户端即使猜到了准备工具名称也不能调用。
4. 管理员通过 SSH 终端在 VPS 用 root 执行 `node /opt/twig-server-mcp/current/approval.mjs`，输入待审批票据，核对操作，再输入完整请求编号。不要用管道、自动输入或写入脚本代为确认。
5. 用只读工具核对状态。审计按请求编号保存，查看记录不需要向模型回传任何凭据。

写入凭据泄露时先移除 `write.key` 并仅重启本服务，再排查审计。读取凭据泄露时由管理员删除后重新生成读取密钥并重启本服务。不要通过轮换或操作无关生产服务验证此流程。

## 本地验证

```sh
npm test --prefix server-mcp
```

测试使用临时目录、模拟执行器和本机随机端口，不操作真实服务。覆盖未授权与错误凭据、来源与 Host 校验、初始化、工具发现、只读调用、生产默认隐藏写入、只读凭据越权拒绝、无效参数、独立写入密钥签名、篡改与过期、单次执行和审计、固定参数、容器身份、配置备份及日志脱敏。真实部署还需分别验证拒绝和授权调用，模拟测试不代表生产写入已经执行。

## 已知边界

状态快照反映最近 90 秒内缓存的状态。服务只保证工具层白名单和受限目标，已批准的管理操作本身可能改变业务状态，因此真实写入必须由管理员逐次确认。日志只有元数据，不提供详细故障诊断。此服务没有开放任意配置编辑、容器日志或任意脚本任务。
