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
│   └── icon/                   # icon-16/32/48/128/256.png
├── docs/
│   ├── 00-overview.md
│   ├── 01-architecture.md      # 本文件
│   ├── 02-conventions.md
│   └── 03-build-debug.md
├── src/lib/                    # 跨 entrypoint 复用
│   ├── settings.ts             # 配置 + getBaseUrl + 协议白名单
│   ├── remotrix-api.ts         # ping / stat / add / pause-all / resume-all
│   └── stat-format.ts          # 字节、速度格式化
└── entrypoints/
    ├── background.ts           # 后台：菜单 + 消息路由 + 可选下载拦截
    ├── content.ts              # 占位，默认未注入
    ├── popup/                  # 弹窗：状态 + stat + pause/resume-all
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
| `remotrix/add` | `AddPayload` | `ApiResult<AddResult>` |

每个消息处理器返回 `true`（异步 `sendResponse`）。

### 下载接管（可选）

仅在选项页 `interceptDownloads=true` 时启用。`downloads.onCreated` 监听浏览器原生
下载，仅对 `http(s)/ftp` 链接调用 `addDownload`，成功后 `downloads.removeFile()`
（或 `downloads.cancel()`）丢弃浏览器端项。注意：

- 只接管支持协议（`isSupportedScheme`），其它放行。
- 不处理 `saveAs` 弹框与 `private network access` 提示；如弹框已打开，移除会失败，
  fallback `cancel()`。
- `magnet/ed2k/thunder` 浏览器侧不会触发下载事件，本路径不适用。

## API client 设计

`src/lib/remotrix-api.ts` 暴露五个函数：`ping`、`getStat`、`addDownload`、
`pauseAll`、`resumeAll`。统一规则：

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
  autoSubmit: boolean;      // 默认 true（保留字段，预留给 /add autoSubmit=false 的未来扩展）
  interceptDownloads: boolean; // 默认 false
}
```

存储 key：`remotrix.settings`，`browser.storage.local`。

## Manifest 差异

`wxt.config.ts` 通过 `manifest: ({browser}) => ({...})` 区分：

- Chrome：`minimum_chrome_version: "109"`，无 gecko 段。
- Firefox：附加 `browser_specific_settings.gecko.id`（`remotrix-extension@remotrix.local`）
  + `strict_min_version: "109.0"`。

`name: "Remotrix 浏览器接管"`、`short_name: "Remotrix"`、`icons` 16/32/48/128，
`action.default_icon` 同前三个尺寸，`action.default_popup: popup/index.html`，
`options_ui.open_in_tab: true`。