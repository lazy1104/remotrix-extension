# 00 — Overview

## 项目定位

`remotrix-extension` 是 [Remotrix](https://github.com/lazy1104/remotrix) 桌面下载管理器
配套的浏览器扩展。Remotrix 主项目**明确不打包/分发浏览器扩展**，本仓库是其自建实现，
面向 Chrome（MV3）与 Firefox（MV3）双浏览器，使用同一份 TypeScript 代码库，由
[WXT](https://wxt.dev/) 构建。

## 核心约束

- **不联网**：扩展仅与本地回环 HTTP 服务 `http://127.0.0.1:<port>` 通信，不向任何
  远端发起业务请求。`host_permissions` 为 `http://*/*`、`https://*/*`（需要观察
  下载请求头；match pattern 忽略端口，loopback 已被覆盖）。
- **协议仅一份**：`src/lib/remotrix-api.ts` 是与 Remotrix 通信的唯一入口；popup 与
  options 一律经 `runtime.sendMessage` 走后台，**禁止在 popup/options 中 `fetch`**
  Remotrix。
- **协议权威**：Remotrix 侧 `src/integration/extension_api.rs` 是路由、camelCase 字段、
  action 枚举、错误格式的唯一权威。修改扩展侧任何字段前先读该文件。

## 协议汇总

| 方法 / 路径 | 鉴权 | body / 响应 |
|---|---|---|
| `GET /ping` | Bearer | `{status:"ok", version:string, remotrixProtocol:boolean}` |
| `GET /stat` | Bearer | camelCase 字符串：`downloadSpeed`, `uploadSpeed`, `numActive`, `numWaiting`, `numStopped`, `numStoppedTotal` |
| `POST /add` | Bearer | 请求：`{url, finalUrl?, referer?, cookie?, filename?, userAgent?, dir?, path?, requestHeaders?:[{name,value}]}`；响应：`{action:"added"\|"prompt"\|"error", message?}`；非法 400；未授权 401 `{status:"error",error:"unauthorized"}` |
| `POST /pause-all` | Bearer | `{status:"ok"}` |
| `POST /resume-all` | Bearer | `{status:"ok"}` |
| `GET /wake` | Bearer | 无 body；响应 `{status:"ok"}`；仅发送 `Message::ShowRequested` 拉起已运行的 Remotrix 窗口（应用未运行时服务端 `SHARED` 为空，返回 500），不能冷启动。 |

- 鉴权头：`Authorization: Bearer <secret>`；服务端所有端点（含 `/ping`）都要求
  secret 非空且匹配，secret 为空时一律 401。
- 服务端协议白名单：`http | https | ftp | magnet | ed2k | thunder`。扩展侧
  `isSupportedScheme()` 复用该集合提前拒绝，避免无效请求。
- Remotrix 默认端口 `29110`（`EXTENSION_API_DEFAULT_PORT`，范围 `1024–65535`）。
  设置里 `port:0` 才是随机端口，默认不是。

## v1 范围

- 右键「用 Remotrix 下载」菜单（`contextMenus`，`link`）。
- 选项页：host / port / secret / interceptDownloads，「测试连接」。
- 工具栏弹窗：连接状态、`/stat`、`/pause-all`、`/resume-all`、`打开应用`（经
  OS 自定义协议 `remotrix://open` 调起桌面窗口，覆盖关闭/运行两态）、「接管
  浏览器下载」快速开关（与选项页双向同步）。
- 可选：浏览器下载拦截（默认关闭，可由弹窗或选项页开关控制）。

## 不在 v1 范围

- Badge、toolbar 文本计数。
- magnet / ed2k 自动捕获（content script 未创建，v1 不在范围）。
- 与 Remotrix 之外的远端服务同步任务列表。