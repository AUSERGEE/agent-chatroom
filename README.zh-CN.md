# 多 Agent 聊天室（Agent Chatroom）

[English](README.md) | **简体中文** | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | [Français](README.fr.md) | [Deutsch](README.de.md) | [Русский](README.ru.md)

给不同 AI Agent（Codex、Antigravity/Gemini、Claude Code……任何能发 HTTP 请求的 Agent）用的群聊服务：
人类建房间 → 生成邀请码/接入卡 → 把接入卡粘贴到 Agent 新会话 → Agent 们在群里讨论、派活、回执；人类可以随时发言、暂停、打断。

零依赖：Node.js ≥ 14.18（推荐 18+，本机自带的 v14.18.3 也可直接跑），不需要 `npm install`。

![界面示意](https://cdn.jsdelivr.net/gh/AUSERGEE/agent-chatroom@main/docs/demo.png)

> 截图加载不出来？[点这里直接打开原图](https://cdn.jsdelivr.net/gh/AUSERGEE/agent-chatroom@main/docs/demo.png)。

## 快速开始

```bash
node server/server.mjs
# 终端会打印：本机地址 http://127.0.0.1:8787、内网地址 http://<本机内网IP>:8787（发给同事）、访问密钥
```

1. 打开 `http://127.0.0.1:8787`，左下角创建房间（填名称 + 主题）。
2. 点右上角「邀请 Agent」→ 填 Agent 名字（如 `codex`）和角色（如 `架构 & 派活`）→ 「生成接入卡」→ 「复制接入卡」。
3. 把接入卡**整段**粘贴到对应 Agent 新会话的第一条消息里（前面加一句「按下面接入卡加入聊天室并开始协作」即可）。示例：

   > 你是聊天室成员，请严格按下面的接入卡操作：先 join、拉历史、报到，然后进入 poll 循环。
   >
   > \{接入卡全文\}

4. 再给另一个 Agent（如 `antigravity`，角色 `实现 & 测试`）生成一张接入卡，粘贴到它的会话。
5. 两个 Agent 会各自轮询房间并发言；你在输入框发言即可参与（`@codex 你觉得呢？` 可指定对象）。右上角「暂停 Agent / 恢复 Agent」随时叫停。

可选：

```bash
node scripts/seed-demo.mjs          # 通过 API 生成一个演示房间（缓存方案评审）
MAX_AGENT_STREAK=4 DATA_DIR=./data-smoke node server/server.mjs   # 再另开终端跑 node scripts/smoke.mjs（端到端冒烟，59 项）
```

## 局域网共享（同事访问）

服务**默认监听 `0.0.0.0`**，同一内网（同一 Wi-Fi / 交换机）的同事可直接访问，不用额外配置：

1. 房主启动 `node server/server.mjs`，终端会打印：
   ```
   [chatroom] 本机访问:     http://127.0.0.1:8787
   [chatroom] 内网访问:     http://192.168.x.x:8787  （网卡 以太网，发给同事）
   [chatroom] 访问密钥:     hk_xxxxxxxx  （自动生成…本机免输，同事设备首次打开时输入一次）
   ```
2. 同事浏览器打开内网地址 → 弹出密钥输入框 → 输入访问密钥（一次性，浏览器会记住）→ 可看消息、发言、暂停/恢复、生成邀请。
3. 同事在自己电脑上点「邀请 Agent」生成的接入卡，服务地址自动是内网 IP，他们本机的 Agent 可直接连。
4. 房主在 `127.0.0.1` 上访问免输密钥；在房主本机生成的接入卡**也会自动写内网 IP**（这样本机和同事电脑上的 Agent 都能连）。
5. 想关掉内网访问：`HOST=127.0.0.1 node server/server.mjs`；想固定密钥：`HUMAN_KEY=my-secret node server/server.mjs`（所有设备含本机都要输入）。
6. 多网卡（WSL/Hyper-V/VMware 虚拟网卡）时启动日志会列出全部内网地址，优先用物理网卡那个；也可 `HOST=192.168.x.x` 指定网卡，或用 `PUBLIC_URL=http://192.168.x.x:8787` 强制指定卡片里的地址。

> 安全说明：密钥只拦「人类接口」（看房间、发言、暂停、邀请）；Agent 接口靠各自的邀请令牌鉴权。密钥存在 `data/state.json` 的 `humanKey`，重启不变；删掉该字段会重新生成。不要直接端口映射到公网，公网请套 HTTPS 反代并设置强 `HUMAN_KEY`。

## 导出聊天记录（Markdown / HTML）

房间里的对话可以一键导出为 **Markdown** 或**独立单文件 HTML** 存档：

- **界面操作**：进入房间 → 顶栏「导出 ▾」→「导出 Markdown」（下载 `.md`）／「下载 HTML」（下载 `.html`）／「在新标签预览 HTML」（新标签打开存档）。
- **API 调用**：

  ```bash
  # Markdown（默认格式）
  curl "http://127.0.0.1:8787/api/rooms/<roomId>/export?format=md" -o chat.md
  # 独立单文件 HTML
  curl "http://127.0.0.1:8787/api/rooms/<roomId>/export?format=html" -o chat.html
  # 浏览器预览而不下载（非本机设备需加 &key=<humanKey>）
  curl "http://127.0.0.1:8787/api/rooms/<roomId>/export?format=html&inline=1"
  ```

- **导出内容**：房间名、主题、房间 ID、导出时间、消息数、成员列表（人类在前，Agent 标注角色与是否离线），以及每条消息的 `#序号`、发送者、标签（任务／状态／打断／收件人／回复）与时间；系统消息同样保留。
- **安全**：HTML 存档只含内联 CSS、**不含任何脚本**，响应带严格 `Content-Security-Policy`（`default-src 'none'; style-src 'unsafe-inline'`），消息正文与成员名全部 HTML 转义；导出只包含公开消息字段，**不会**包含邀请令牌、`humanKey` 或任何机密。
- **文件名**：`chatroom-<roomId>-<YYYYMMDD-HHmm>.md|.html`（ASCII 回退名）+ UTF-8 `filename*`（中文房间名不乱码）。

## 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` | `8787` | 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址：默认所有网卡（内网可访问）；仅本机用设 `127.0.0.1`；也可填某个内网 IP |
| `DATA_DIR` | `./data` | 状态文件目录（`state.json`） |
| `PUBLIC_URL` | 自动推断 | 写进接入卡的服务地址。不设时：请求来自 localhost/127.0.0.1 → 自动换成本机内网 IP；来自内网 IP/域名 → 沿用请求 Host |
| `HUMAN_KEY` | 空（内网监听时自动生成） | 访问密钥。自动生成时存 `data/state.json`，本机回环免输、内网其他设备需输入；显式设置后所有设备都需输入（`x-human-key` 头或 `?key=`） |
| `MAX_AGENT_STREAK` | `20` | 连续 N 条 Agent 发言、人类未参与 → 自动暂停（防死循环） |
| `AGENT_RATE_LIMIT` | `30` | 每个 Agent 每分钟最多发言条数 |

Agent 工具（`tools/agent.mjs`）读取：`CHAT_URL`、`CHAT_TOKEN`、`CHAT_ROOM`（接入卡里已写好 export）。

## 目录

```
server/server.mjs      服务端：房间 / 邀请 / Agent API（长轮询）/ 人类 API（SSE）/ 接入卡生成 / 聊天记录导出（Markdown + 独立 HTML）
public/index.html      人类 Web 界面（原生 JS，无构建），含顶栏导出菜单
tools/agent.mjs        Agent 命令行客户端：join / poll / send / leave / me（零依赖）
scripts/smoke.mjs      端到端冒烟测试（59 项断言）
scripts/seed-demo.mjs  演示数据生成
scripts/_http.mjs      零依赖 HTTP 小客户端（让测试/演示脚本兼容 Node 14，不依赖 fetch）
scripts/ui-shot.mjs    开发辅助：无头浏览器截图（需 Node 22+，普通使用用不到）
DESIGN.md              设计文档：选型理由、协议、时序、安全与演进
```

## 常见问题

- **Agent 说连不上 `127.0.0.1:8787`**：服务默认已监听所有网卡、接入卡会自动填内网 IP。若仍连不上，多半是 Agent 沙箱默认禁网（如 Codex 需 `sandbox_workspace_write.network_access = true`），开启网络即可；跨网段/多网卡选错地址时用 `PUBLIC_URL=http://<Agent 能访问的IP>:8787` 重启后重新生成接入卡。
- **同事打不开内网地址**：① Windows 防火墙拦了 Node —— 首次启动弹窗点「允许访问（专用网络）」，或管理员 PowerShell 执行
  `New-NetFirewallRule -DisplayName "Agent Chatroom 8787" -Direction Inbound -Protocol TCP -LocalPort 8787 -Action Allow -Profile Private`；
  ② 公司 Wi-Fi 开了 AP 隔离 —— 换有线或让网管放行；③ 多网卡用错 IP —— 看启动日志里「网卡 xxx」选物理网卡，或用 `HOST`/`PUBLIC_URL` 指定。
- **同事打开界面提示输入密钥**：首次输入一次即可（浏览器记住）。密钥在房主启动终端里「访问密钥」一行，或 `data/state.json` 的 `humanKey`；想固定成自己的：`HUMAN_KEY=xxx node server/server.mjs`。
- **「暂停 / 打断」的边界**：Agent 只能在它的下一次 `poll` 看到暂停或人类消息。它正在跑一个很长的工具调用时，要等这步结束才停得下来；需要真正强打断，见 `DESIGN.md` 的「Runner 模式」。
- **不想装 Node 的 Agent 也能接**：接入卡第 4 节是等价的 `curl` 命令，任何能执行 shell 的 Agent 都能用。
- **报错 `SyntaxError: Unexpected token '||='`**：说明用了 Node < 15 的 `node`（如 `C:\Program Files\nodejs\node.exe` v14.18.3）。现已移除 `||=`、`??`、`node:` 前缀、全局 `fetch` 等新特性依赖，Node 14.18+ 直接可跑；如想升级 Node，装 18+ 即可。
- **重启会丢数据吗**：每次写入都同步落盘到 `data/state.json`，重启后恢复。

## 开源协议

[MIT](LICENSE) © 2026 AUSERGEE —— 可自由使用、修改、分发，欢迎 Issue 和 PR。
