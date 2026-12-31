# Remotrix 浏览器接管

[![Platform](https://img.shields.io/badge/platform-Chrome%20%7C%20Firefox-4285F4?style=flat-square&logo=googlechrome&logoColor=white)](#安装与加载开发版)
[![Manifest](https://img.shields.io/badge/Manifest-V3-orange?style=flat-square)](#安装与加载开发版)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![WXT](https://img.shields.io/badge/framework-WXT%200.20-0E7C86?style=flat-square)](https://wxt.dev/)
[![License](https://img.shields.io/badge/license-MIT-green?style=flat-square)](#许可)

一个为 [Remotrix](https://github.com/lazy1104/remotrix) 桌面下载管理器量身打造的
浏览器扩展（Chrome / Firefox MV3）。**不依赖 Remotrix 之外的任何服务**，所有请求
都打向本地回环 `http://127.0.0.1:<port>`。

## 它能做什么

- **右键链接 → 用 Remotrix 下载**：在任意页面的链接上右键，「用 Remotrix 下载」
  会把链接 `POST /add` 到本地 Remotrix。
- **工具栏弹窗**：显示连接状态、`/stat` 六字段实时统计、「打开应用」
  （经 `remotrix://open` 协议调起桌面端）、「全部暂停 / 全部恢复」、以及
  「接管浏览器下载」快速开关（与选项页双向同步）。
- **选项页**：配置 `host:port`、密钥（secret）、浏览器下载接管开关与最小大小限制，
  含「测试连接」按钮。
- **浏览器下载接管**（默认关闭）：开启后，浏览器原生 `http(s)/ftp` 下载会被
  转发到 Remotrix 并自动清理浏览器端下载项。注意 `magnet/ed2k` 等下载不会触发。

## 安装与加载（开发版）

### Chrome / Edge / Brave

1. 在 Remotrix 中打开「设置 → 高级 → 浏览器接管」，记下端口与密钥。
2. 启动开发服务器并构建：`pnpm install && pnpm build:chrome`。
3. 打开 `chrome://extensions`，打开右上角「开发者模式」。
4. 「加载已解压的扩展程序」选择 `.output/chrome-mv3` 目录。
5. 在扩展的「选项」中填入 host / port / secret，「测试连接」变绿即可。

### Firefox

1. 同上获取端口与密钥。
2. **本地调试**（推荐）：`pnpm build:firefox-mv2`，产物在 `.output/firefox-mv2/`。
   打开 `about:debugging#/runtime/this-firefox` → 「临时载入附加组件」→ 选择
   `.output/firefox-mv2/manifest.json`。
3. 打开扩展的「选项」填入配置。

> **生产打包**：`pnpm zip:chrome` 生成 `remotrix-extension-<version>-chrome.zip`；
> `pnpm zip:firefox-mv2` 生成 `*-firefox-mv2.zip`（本地分发/调试用）；
> `pnpm zip:firefox` 生成 `*-firefox.zip`（AMO 发布用 MV3）。

**免付费签名（Firefox Release 永久安装 / 自用分发）**：Firefox Release / Beta 版
要求扩展必须由 Mozilla 签名，但 AMO 不对签名或上架收费。自用/小范围分发走
`unlisted`（self-distribution）渠道即可拿到已签名的 `.xpi`，无需公开上架：

```bash
# 填 AMO API 密钥页的「JWT 签发者」(JWT issuer) 与「JWT 密钥」(JWT secret)
export WEB_EXT_API_KEY='user:12345:67'
export WEB_EXT_API_SECRET='...'
pnpm sign:firefox                        # 构建 MV3 + 源码包并提交 AMO 签名
```

签名产物保存到 `.output/signed-firefox/`，直接把 `.xpi` 拖进 Firefox
（`about:addons` → 齿轮 → 从文件安装附加组件）即可永久安装。注意：

- 每次签名都要先递增 `package.json` 的 `version`（AMO 会永久占用版本号，不能重复上传）；
- 本扩展构建产物经过压缩/打包，AMO 要求附带可复现源码；`sign:firefox` 会自动生成并
  上传 `.output/remotrix-extension-<version>-sources.zip`；
- API 凭据写到仓库根目录的 `.env`（已 gitignore，`pnpm sign:firefox` 会自动读取）
  或通过环境变量传入，不要提交到仓库。

## Remotrix 端的开启方法

1. 启动 Remotrix 桌面客户端（默认关闭浏览器接管）。
2. 进入「设置 → 高级 → 浏览器接管」，打开启用开关，记下显示的端口（默认 `29110`）
   与密钥（必填，可点「生成」；留空时服务端所有端点都返回 401）。
3. 点击「应用」按钮，Remotrix 会热重启本地 HTTP 服务并应用新端口/密钥。
4. 回到本扩展的选项页填入对应值，「测试连接」应当显示
   `连接成功，Remotrix 版本: <x.y.z>`。

## 协议速览

完整字段与 camelCase 大小写以 Remotrix `src/integration/extension_api.rs` 为准。

| 方法 / 路径 | 鉴权 | 说明 |
|---|---|---|
| `GET /ping` | Bearer | `{status:"ok", version, remotrixProtocol}` |
| `GET /stat` | Bearer | `{downloadSpeed, uploadSpeed, numActive, numWaiting, numStopped, numStoppedTotal}`（camelCase 字符串） |
| `POST /add` | Bearer | body: `{url, finalUrl?, referer?, cookie?, filename?, userAgent?, dir?, path?, requestHeaders?:[{name,value}]}` → `{action:"added" \| "prompt" \| "error", message?}` |
| `POST /pause-all` | Bearer | `{status:"ok"}` |
| `POST /resume-all` | Bearer | `{status:"ok"}` |
| `GET /wake` | Bearer | `{status:"ok"}`；仅拉起已运行的 Remotrix 窗口（未运行时返回 500，不能冷启动） |

- 鉴权：`Authorization: Bearer <secret>`。**所有端点（含 `/ping`）都必须携带 secret**；
  secret 为空时服务端直接 401，不存在「留空免鉴权」。
- 服务端接受的协议：`http | https | ftp | magnet | ed2k | thunder`。`file:`、`data:` 等
  会被拒绝（扩展侧会复用此规则提前报错）。
- 401 统一返回 `{status:"error",error:"unauthorized"}`。

## 开发命令

| 命令 | 作用 |
|---|---|
| `pnpm install` | 安装依赖 |
| `pnpm prepare` | 生成 WXT 类型与 `.wxt/` |
| `pnpm typecheck` | `tsc --noEmit`，strict |
| `pnpm dev:chrome` / `dev:firefox` | 监听并热刷新开发构建 |
| `pnpm build:chrome` / `build:firefox` | 生产构建到 `.output/<browser>-mv3` |
| `pnpm zip:chrome` / `zip:firefox` | 打包为可上传商店的 zip |
| `pnpm zip:sources` | 生成 AMO 源码包 `.output/remotrix-extension-<version>-sources.zip` |
| `pnpm sign:firefox` | 构建并提交 AMO unlisted 签名（需 `WEB_EXT_API_KEY` / `WEB_EXT_API_SECRET`） |
| `pnpm icons` | 从上游 Remotrix `assets/icon.png` 重新生成 `public/icon/*.png` |

## 权限说明

- `contextMenus`：注册右键菜单「用 Remotrix 下载」。
- `storage`：保存选项页配置。
- `downloads`：开启「浏览器下载接管」时使用（取消/擦除原下载项）。
- `webRequest`：捕获下载请求的 Cookie / 请求头 / `Content-Disposition` 文件名。
- Chrome 额外使用 `downloads.ui` 隐藏下载条；Firefox 额外使用 `webRequestBlocking`
  在保存框弹出前拦截 `attachment` 附件。
- `host_permissions`：`http://*/*`、`https://*/*`（观察请求头 + 访问本地 Remotrix；
  match pattern 会忽略端口，因此无需额外声明 `127.0.0.1:<port>`）。
- `notifications`：右键提交 / 接管结果反馈。

## 图标来源

`public/icon/icon-*.png` 与仓库根目录 `favicon.png` / `icon.png`（供 OpenCode 等项目图标自动发现）
由 `scripts/resize-icons.mjs` 从
[`lazy1104/remotrix`](https://github.com/lazy1104/remotrix) 主项目
`assets/icon.png`（256×256）缩放生成，遵循 MIT 许可。修改图标前请先同步上游。

## 许可

MIT，与 Remotrix 主项目一致。
