# 01 — Architecture

## 目录结构

```
remotrix-extension/
├── AGENTS.md
├── README.md
├── CHANGELOG.md
├── LICENSE
├── package.json
├── tsconfig.json
├── wxt.config.ts
├── scripts/
│   └── resize-icons.mjs        # 由 remotrix/assets/icon.png 缩放
├── public/
│   ├── icon/                   # icon-16/32/48/128/256.png
│   └── _locales/               # 中英双语 messages.json（popup/options/菜单/通知）
│       ├── zh_CN/messages.json
│       └── en/messages.json
├── docs/
│   ├── 00-overview.md
│   ├── 01-architecture.md      # 本文件
│   ├── 02-conventions.md
│   └── 03-build-debug.md
├── src/lib/                    # 跨 entrypoint 复用
│   ├── settings.ts             # 配置 + getBaseUrl + 协议白名单
│   ├── remotrix-api.ts         # ping / stat / add / pause-all / resume-all / wake
│   ├── download-context.ts     # webRequest 请求头/Cookie/文件名捕获 + 组装 AddPayload
│   ├── download-orchestrator.ts# downloads 接管编排（onCreated + Firefox 预拦截）
│   └── stat-format.ts          # 字节、速度格式化
└── entrypoints/
    ├── background.ts           # 后台：菜单 + 消息路由 + 可选下载拦截
    ├── popup/                  # 弹窗：状态 + stat + pause/resume-all + 打开应用 + 接管下载开关
    └── options/                # 选项页：表单 + 测试连接
```

## 数据流

### 右键菜单（v1 主路径）

```
page → contextmenu "用 Remotrix 下载"
    → background.contextMenus.onClicked
        → loadSettings() → addDownload({url, referer})
            → fetch POST {base}/add
                ↳ ok/added   → notifications.create("已添加")
                ↳ ok/prompt  → notifications.create("已在 Remotrix 中打开添加对话框")
                ↳ error      → notifications.create(message)
                ↳ unauthorized → notifications.create("密钥错误或未配置")
                ↳ network fail  → notifications.create(原因)
```

### 弹窗 / 选项页 → 后台 → Remotrix

所有非后台页面**必须**通过 `runtime.sendMessage` 走到后台，再由后台调用
`src/lib/remotrix-api.ts` 的 `fetch`。消息类型常量在 `entrypoints/background.ts`
内部定义，调用方使用字符串字面量。

| 消息 type | 请求载荷 | 返回 |
|---|---|---|
| `remotrix/settings/get` | — | `{ok:true, data:ExtensionSettings}` |
| `remotrix/settings/save` | `ExtensionSettings` | `{ok:true}` |
| `remotrix/ping` | — | `ApiResult<PingResponse>` |
| `remotrix/stat` | — | `ApiResult<StatResponse>` |
| `remotrix/pause-all` | — | `ApiResult<{status}>` |
| `remotrix/resume-all` | — | `ApiResult<{status}>` |
| `remotrix/wake` | — | `ApiResult<{status}>` |
| `remotrix/notify` | `{title, message}` | `{ok:true}`（系统通知） |

每个消息处理器返回 `true`（异步 `sendResponse`）。

### 打开应用（弹窗快捷入口）

弹窗「打开应用」按钮按 **HTTP 连通性**二分路由：

- **未连通**（`ping` 失败 / 不可达）：浏览器直接导航到 `remotrix://open`。
  该 URL 由 Remotrix 在 OS 注册的自定义协议处理器接管：
  - 应用关闭：OS 启动 Remotrix 可执行文件并把窗口拉起来。
  - 应用运行中（含隐藏到托盘）：次实例被 `app_single_instance::notify_if_running`
    拦截，通知主实例 `Message::ShowRequested`，窗口恢复/聚焦，次实例退出。
  一条路径覆盖开/关两态，扩展无需新增 manifest 权限（浏览器以用户手势打开
  外部协议）。具体协议注册与入参处理在 Remotrix 侧实现（`install_desktop_file`
  扩展 MimeType / Windows 注册表 / macOS Info.plist）。
- **已连通**（`ping` 成功）：调用 `GET {base}/wake` HTTP 端点。
  - wake 成功（HTTP 200 / `status:"ok"`）：完成。
  - wake 失败（超时 / 5xx / 401）：通过 `remotrix/notify` 后台消息弹系统通知
    `调起应用失败: <reason>`，**不**走协议（Remotrix 在线但 wake 异常时
    走协议可能误起新进程）。

不再读取 `ping.remotrixProtocol` 字段做分支。`remotrix://` 协议已注册时
协议路径是冷启动与运行态的统一点；协议未注册时浏览器会拒绝该 URL（无通知，
由用户在地址栏观察）。

## 接管下载快速开关（弹窗）

`interceptDownloads` 默认仅在选项页可调，弹窗现提供快速开关：

- 启动时通过 `remotrix/settings/get` 读取当前值并渲染 switch。
- 切换 → 乐观更新 + `remotrix/settings/save` 持久化；失败回滚 UI。
- 后台 `downloads.onCreated` 已读同一字段，无需改动。

## 下载接管（可选）

仅在选项页/弹窗 `interceptDownloads=true` 时启用。机制参考 motrix-next-extension 的
downloads 拦截做法：

- **Chrome / Firefox 统一入口**：`downloads.onCreated` → `DownloadOrchestrator.handleCreated()`
  （`downloads` 事件在浏览器已创建/开始下载后才触发，属于“补救式”接管）。流程：
  1. `isSupportedScheme` 只拦 http(s)/ftp，其它放行；
  2. **最小大小限制**：`minimumFileSize.enabled=true` 且 `sizeMb>0` 时，仅当已知大小
     **严格 ≥ 阈值**才接管；小于阈值记录 `skip-min-size` 并放行（不转交、不 cancel、
     不通知）。大小来源优先级：显式 `contentLength`（Firefox 阻塞路径）→ webRequest
     捕获的 `Content-Length` → 下载项 `totalBytes`（`-1`/缺失视为未知，不使用
     `fileSize`——那是已下载字节数而非最终大小，会把 chunked/未知大小的大文件误判为
     小文件）。均未知时按 `unknownSizeAction` 决定（`intercept` 默认接管，`skip` 交浏览器）。
  3. 组装 `AddPayload`（见下）调用 `/add`；
  4. **成功**（`action='added'` 或 `'prompt'`——后者 Remotrix 已打开添加对话框/接受 URL）→
     `downloads.cancel(id)`（仅当 `state==='in_progress'` 可中断时）+ 一律 `downloads.erase({id})`，
     再通知；
   5. **失败**（桌面不可达等）→ 绝不 cancel，交给浏览器继续下载，并通知失败原因。
      这一条保证：Remotrix HTTP 不可达（含 4s 超时）、未授权、协议错配等任意
      `/add` 失败路径下，扩展都不会 `cancel` / `erase` 任何浏览器下载项，下载
      完全由浏览器按原配置继续；系统通知仅起告知作用，不影响下载行为。
  6. **去重**：持久化 `remotrix.handledDownloadIds`（`{id,at}`，1h TTL、上限 2000），跳过
     Service Worker 重启后重放的历史项；不再以 `state` 判断是否转发（Chrome 另存为项常以
     `interrupted` 进入，不能被 `state` 挡掉）。
- **请求上下文转发**：`src/lib/download-context.ts` 用 `webRequest.onBeforeSendHeaders`
  捕获待下载请求的 Cookie / User-Agent / 请求头，`onHeadersReceived` 读
  `Content-Disposition` 真实文件名（并额外捕获 `Content-Length` 供最小大小限制判断）；
  `buildAddPayload` 把这些（含 `finalUrl`、`referer`）一并发给 Remotrix，使桌面端下载
  与浏览器等价（登录态/会话 cookie 可用）。
- **浏览器下载条**：Chrome 用 `downloads.ui` 权限在接管开启时 `setUIOptions({enabled:false})`
  隐藏下载条，观感上像完全接管；关闭接管时恢复。
- **Firefox 附件预拦截**：Firefox 用**阻塞式** `webRequest.onHeadersReceived`（配合
  `webRequestBlocking`），对 `Content-Disposition: attachment` 的附件在保存框弹出前
  调用 `/add` 成功后 `{cancel:true}`，是唯一真正"先拦"的路径。
- **保存路径与改名（另存为）**：`onCreated` 的 `item.filename` 通常是浏览器最终决定写入的
  **绝对路径**（用户另存为时选定的目录 + 改名后的文件名）。`buildAddPayload` 按
  `useAppDownloadPath` 决定如何转发：
  - `useAppDownloadPath=true`（默认）：目录统一用 Remotrix 的下载目录，**不传 `dir`**，
    只传 `filename = basename(item.filename) ?? Content-Disposition 捕获名`，让「另存为」的
    改名跟随、目录由 Remotrix 决定。
  - `useAppDownloadPath=false`：传 `dir = item.filename 的父目录` + `filename = basename`
    （重命名后的文件名），**不传 `path`**。父目录未必已存在，故不依赖 Remotrix 侧对文件的
    `metadata` 探测：显式拆分成目录段 + 文件名段再发送，Remotrix `save_dir = dir`、
    `out = filename`。
  - `dir` 与 `path` 不并发；仅有 `Content-Disposition` 而无磁盘路径时（如 Firefox 预拦截
    合成项，`item.filename` 为裸文件名），始终走 `filename`。
  - **临时/portal 路径视为不可靠**：命中 `/run/user/<uid>/doc/`（Linux XDG portal，另存为
    时 Firefox 在 `onCreated` 阶段只能拿到这个临时挂载路径，真实目标要等下载完成后才
    知——属时序上无法获取的可靠信息）、`/tmp/`、`/var/tmp/` 时，**不传 `dir`**、**不用其
    basename 当文件名**，退化为 `Content-Disposition` 捕获名（无则省略，交 Remotrix 默认
    命名）。不影响真实路径（`/home/...`、`C:\...`、`/Users/...`）。

注意：

- 诊断：`downloads.onCreated` 入口每项打印 `[remotrix][download] created {url,state,intercept}`，
  各决策点打印 `skip-scheme` / `skip-replay` / `skip-min-size` / `submit-added` /
  `submit-prompt` / `submit-failed` / `submit-other`，用于排查“完全没接管”等环境问题
  （没打印=扩展未生效或 onCreated 未触发；`intercept:false`=开关未开）。
- Chrome/Firefox 原生「另存为」对话框属于浏览器 UI，MV3 无法在确认前劫持；
  `onCreated` 仍在其后触发。小体积图片若已在确认后瞬间下载完成，`cancel()` 对已完成项
  失败，用户所选本地文件可能残留——仅下载条/历史被清 + Remotrix 拿到全量任务，属已知限制。
- 纯图片（无 `Content-Disposition: attachment`）不走 Firefox 预拦截路径，仍走 `onCreated` 补救。
- `magnet/ed2k/thunder` 浏览器侧不会触发下载事件，本路径不适用。

### 权限与隐私

为读取下载请求头/隐藏下载条，`wxt.config.ts` 新增权限：

- Chrome：`webRequest`、`downloads.ui`；Firefox：`webRequest`、`webRequestBlocking`。
- 两者均含 `notifications`（右键提交/接管结果反馈）。
- 选项页经 HTML `manifest.open_in_tab` 声明在独立标签页打开（`wxt.config.ts` 中不再重复
  配置 `options_ui`）。
- 两者 `host_permissions` 为 `http://*/*`、`https://*/*`（观察下载请求头所需；
  match pattern 忽略端口，`127.0.0.1` / `localhost` 已被覆盖，不再单独声明）。
- 仅当 `interceptDownloads=true` 且 URL 为 http(s) 时才捕获/转发请求头上下文，捕获带 5 分钟 TTL 上限并定期清理。
- 未使用 `cookies` API 权限：cookie 直接从被观察请求头取得。
- 转发请求头剔除范围：`cookie` / `referer` 单独提取后从 `requestHeaders` 中剔除；
  `authorization` / `proxy-authorization` 直接剔除，避免明文 token 落入本地服务；
  其它请求头保持原样转发以保证登录态下载可用。

## API client 设计

`src/lib/remotrix-api.ts` 暴露六个函数：`ping`、`getStat`、`addDownload`、
`pauseAll`、`resumeAll`、`wake`。统一规则：

1. base 由 `getBaseUrl(settings)` 计算；settings 未传时 `loadSettings()`。
2. 请求头 `Content-Type: application/json` + 可选 `Authorization: Bearer <secret>`。
3. `AbortController` 超时 4s（`REQUEST_TIMEOUT_MS`）。
4. 错误归一：`network` / `unauthorized` / `http` / `invalid_json` / `unsupported_scheme` /
   `missing_action`；返回值统一为 `ApiResult<T> = {ok:boolean, data?, error?}`。
5. 响应字段缺失会抛 `invalid_json`；HTTP 401 抛 `unauthorized`。

## Settings

`ExtensionSettings` 字段：

```ts
interface ExtensionSettings {
  host: string;             // 默认 "127.0.0.1"
  port: number;             // 默认 29110
  secret: string;           // 默认 ""
  interceptDownloads: boolean; // 默认 false
  useAppDownloadPath: boolean; // 默认 true（统一使用应用的下载目录，见下载接管）
  minimumFileSize: {        // 默认 { enabled:true, sizeMb:5, unknownSizeAction:'intercept' }
    enabled: boolean;       // 是否启用最小大小限制
    sizeMb: number;         // 阈值（MB），0 或负视为不限制
    unknownSizeAction: 'intercept' | 'skip'; // 大小未知（无 Content-Length）时的行为
  };
}
```

存储 key：`remotrix.settings`，`browser.storage.local`。

## Manifest 差异

`wxt.config.ts` 通过 `manifest: ({browser}) => ({...})` 区分：

- Chrome：`minimum_chrome_version: "109"`，无 gecko 段。
- Firefox：附加 `browser_specific_settings.gecko.id`（`remotrix-extension@remotrix.local`）
  + `strict_min_version: "109.0"`。

`name: "__MSG_extName__"`、`short_name: "Remotrix"`、`icons` 16/32/48/128，
`action.default_icon` 同前三个尺寸，`action.default_popup` 由 WXT 生成，
`options_ui.open_in_tab: true` 由 `entrypoints/options/index.html` 的
`<meta name="manifest.open_in_tab" content="true">` 声明。`default_locale: "zh_CN"`。

### 国际化（i18n）

- 文案集中在 `public/_locales/{zh_CN,en}/messages.json`，浏览器按界面语言自动匹配。
- HTML 静态文本用 `__MSG_xxx__` 占位符。浏览器只对少数属性（`title`、
  `placeholder`、`aria-label` 等）和 `<title>` 做替换；任意元素文本内容
  （`<span>` / `<legend>` / `<button>` / `<option>` / `<small>` 等，包括按钮内
  与 SVG 等子节点并列出现的 token 文本节点）由 `src/lib/dom-i18n.ts` 的
  `applyI18n(document)` 统一替换：
  - 遍历 `root` 下每个元素：对 `title` / `placeholder` / `aria-label` 属性值
    做正则替换，对每个文本子节点做正则替换（保留前后空白/换行，便于
    `<svg>...__MSG_pauseAll__` 这种带图标的按钮）；
  - `<title>` 单独按相同规则处理；
  - 仅当 `browser.i18n.getMessage(key)` 返回非空时替换；缺失 key 保留原
    `__MSG_xxx__` 标记以便排错。
  popup / options 的 `main.ts` 在顶部立即调用 `applyI18n()`，避免出现 `__MSG_*__` 字面量闪烁。
- JS/TS 动态文案用 `browser.i18n.getMessage(key[, subs])`（WXT 依据
  `default_locale` 生成 key 联合类型，`t()` 辅助函数据此获得类型检查）。
- `name`/`description` 用 `__MSG_extName__`/`__MSG_extDescription__` 占位符随语言切换；
  `action.default_title` 由 WXT 从 popup `<title>` 推导（固定 "Remotrix"，属品牌名、中英一致）。