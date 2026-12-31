# 03 — Build & Debug

## 命令一览

| 命令 | 作用 |
|---|---|
| `pnpm install` | 安装依赖（Node ≥ 20） |
| `pnpm prepare` | `wxt prepare`：生成 `.wxt/tsconfig.json` 与 `.wxt/types/*` |
| `pnpm typecheck` | `tsc --noEmit`：跨 chrome/firefox 两套类型 |
| `pnpm dev:chrome` / `dev:firefox` | 监听源码，构建产物到 `.output/chrome-mv3` / `.output/firefox-mv3`；修改自动重载 |
| `pnpm build:chrome` / `build:firefox` | 生产构建 |
| `pnpm build:firefox-mv2` | Firefox MV2 构建（本地临时载入调试） |
| `pnpm zip:chrome` / `zip:firefox` / `zip:firefox-mv2` | 打包为 zip（用于商店上传/分发） |
| `pnpm zip:sources` | 生成 AMO 源码包 `.output/remotrix-extension-<version>-sources.zip` |
| `pnpm sign:firefox` | 构建 MV3 + 源码包并提交 AMO unlisted 签名（需 `WEB_EXT_API_KEY` / `WEB_EXT_API_SECRET`） |
| `pnpm icons` | 从 `remotrix/assets/icon.png` 重新生成 `public/icon/*.png` |

## 加载到浏览器（开发版）

### Chrome / Edge / Brave

1. `pnpm dev:chrome`（或 `pnpm build:chrome`）。
2. `chrome://extensions` → 打开「开发者模式」→ 「加载已解压的扩展程序」。
3. 选择 `.output/chrome-mv3`（dev 直接选择该目录即可，无需打包）。
4. 修改源码后 WXT 会自动重建，扩展页点击 ↻ 重载。

### Firefox

**本地调试**：Firefox（尤其 Zen / Firefox < 130）临时载入 MV3 时 WXT 输出的
`background.scripts` 会触发 `_generated_background_page.html` 加载 `background.js`
失败。当前**推荐先用 MV2 做本地调试**：

```bash
pnpm build:firefox-mv2     # → .output/firefox-mv2/
pnpm zip:firefox-mv2       # → .output/remotrix-extension-<version>-firefox-mv2.zip
```

`about:debugging#/runtime/this-firefox` → 「临时载入附加组件」→ 选择
`.output/firefox-mv2/manifest.json`。

**Firefox 商店发布**：Firefox AMO 自 2024 年起要求 MV3。**Firefox 不支持
`background.service_worker`**（[bug 1573659](https://bugzilla.mozilla.org/show_bug.cgi?id=1573659)），
MV3 的官方形态就是 `background.scripts` 事件页，因此当前
`pnpm build:firefox` / `pnpm zip:firefox` 的产物可直接提交 AMO，**不要**改成
`service_worker`。本地临时载入若遇到兼容问题，按上面的 MV2 流程调试。

**Firefox 免付费签名（unlisted / self-distribution）**：Release / Beta 版 Firefox 只
安装 Mozilla 签名的扩展；AMO 签名与上架均不收费。自用或自建分发不需要公开上架，
走 `unlisted` 渠道签名即可：

1. 登录 <https://addons.mozilla.org/developers/> 接受 Add-on Distribution Agreement，
   在 **Manage API Keys** 生成「JWT 签发者 / JWT issuer」（形如 `user:12345:67`，
   填到 `WEB_EXT_API_KEY`）与「JWT 密钥 / JWT secret」（填到 `WEB_EXT_API_SECRET`）。
2. `pnpm sign:firefox`（等价于 `pnpm zip:firefox && pnpm zip:sources` 后调用
   `npx web-ext@10 sign --source-dir .output/firefox-mv3 --artifacts-dir .output/signed-firefox
   --channel=unlisted --upload-source-code .output/remotrix-extension-<version>-sources.zip`）。
3. 签名后的 `.xpi` 输出在 `.output/signed-firefox/`，在 Firefox 的 `about:addons` →
   齿轮 → 「从文件安装附加组件」选择该 `.xpi` 即可永久安装。
4. 手动签名前可用 `npx web-ext@10 lint --source-dir .output/firefox-mv3` 预检；
   当前 `strict_min_version: "109.0"` 会触发 `data_collection_permissions`
   （Firefox 140 / Android 142 引入）的 2 条 warning，不是 error，不阻断签名。
   若想消除 warning，可将 `strict_min_version` 提高到 `140.0`（会放弃 109–139）。
5. AMO 版本号一次性占用：每次重新签名前必须递增 `package.json` 的 `version`。
   API 凭据写到仓库根目录 `.env`（已 gitignore，`sign:firefox` 自动读取）或通过
   环境变量传入，不要提交到仓库。

**`build`/`zip` 脚本都会**自动把 `popup.html` / `options.html` 里
`/chunks/...`、`/assets/...` 改写为 `./chunks/...`、`./assets/...`，否则
Firefox `moz-extension://` 页面解析失败。

## 调试技巧

- 后台脚本：`chrome://extensions` → 「服务工作者」；Firefox 「临时载入」页点击
  「检查」打开 DevTools。
- 弹窗：在扩展列表找到本扩展，点击「弹窗页 → 检查」即可 inspect popup DOM。
- 选项页：右键选项页 → 「检查」。
- API 调用：在后台 DevTools Console 看 `[remotrix]` 前缀日志；
  `notifications.create` 失败会被 `console.warn` 记录。

## 端到端冒烟

1. 启动 Remotrix 桌面端，进入「设置 → 高级 → 浏览器接管」打开启用，记录端口 / 密钥。
2. 扩展选项页填入对应值，点「测试连接」应返回 `连接成功，Remotrix 版本: ...`。
3. 在任意页面右键一个 `https://` 链接 → 「用 Remotrix 下载」，应弹出「已添加」。
4. Remotrix 桌面端应出现任务；如开启了「在 Remotrix 中显示添加对话框」则提示
   `action:"prompt"`。
5. 弹窗应显示下载/上传速度与下载中/等待/已停止计数；点「全部暂停」/「全部恢复」状态应随之变化。
6. 点「打开应用」按钮 → Remotrix 桌面窗口被唤起。**应用关闭**时应启动进程并
   显示窗口；**应用运行中**（含已隐藏到托盘）应恢复/聚焦窗口，不重复开进程。
   需 Remotrix 已注册 `remotrix://` 协议处理器。
7. 弹窗切换「接管浏览器下载」开关 → 关闭弹窗再打开，状态保留；选项页对应
   勾选项同步。

> Remotrix 默认关闭浏览器接管；若「测试连接」返回 `network` 错误，确认 Remotrix
> 侧服务已通过「应用」按钮热重启。