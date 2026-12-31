# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.1] - 2026-12-31

### Added
- 新增根目录 `favicon.png` / `icon.png` 并纳入 `pnpm icons` 生成流程，便于 OpenCode
  等工具自动识别项目图标。
- 新增 Firefox 免付费自助签名：`pnpm sign:firefox` 构建 MV3 包与 AMO 源码包，
  通过 `web-ext sign --channel=unlisted` 获取可永久安装的签名 `.xpi`（产物在
  `.output/signed-firefox/`）；凭据可从已 gitignore 的根目录 `.env` 读取；
  新增 `pnpm zip:sources` 生成源码压缩包。

### Fixed
- 右键菜单「用 Remotrix 下载」转发给 Remotrix 的 `referer` 改为触发菜单的当前页面
  地址（`info.pageUrl`），不再错误使用链接自身的 origin，修复防盗链/来源校验失败。
- 修复弹窗首次读取设置或后台消息失败时未捕获异常、导致统计轮询完全停止的问题；
  设置未加载完成前接管开关保持禁用，避免切换状态与持久化配置脱节。
- 修复「打开应用」在后台消息不可用时直接关闭无反应的问题：探测失败回退
  `remotrix://open` 协议唤起，失败通知路径也不会因消息异常中断。
- 修复 Firefox `Content-Disposition: attachment` 预拦截未做短时去重、同一附件
  URL 在 30 秒内可能重复提交到 Remotrix 的问题；同时定期清理近期 URL 记录。
- 修复 `zip:*` 打包脚本复用旧 zip 时可能残留已删除文件的问题（打包前先删除旧包）。
- 端口校验统一为 Remotrix 支持的 `1024–65535`，非法输入回落默认端口 `29110`；
  弹窗「全部暂停 / 全部恢复」失败时不再错误恢复按钮可点击状态。

## [0.2.0] - 2026-11-26

### Added
- 同步 Remotrix `GET /wake` 端点：发送 `Message::ShowRequested` 拉起已运行的
  Remotrix 窗口（应用未运行时服务端返回 500，不能冷启动）。在 `PingResponse`
  透传新增的 `remotrixProtocol?: boolean` 字段（OS 是否注册了 `remotrix://`
  协议处理器）。
- 弹窗「打开应用」按 HTTP 连通性分流：点击先 `ping` 探活，未连通直接走
  `remotrix://open` 协议唤起（覆盖 Remotrix 完全关闭场景），已连通调 `GET /wake`
  聚焦已运行窗口；失败经新增的 `remotrix/notify` 消息弹系统通知。
- 界面与文本国际化（i18n）：新增中英双语文案（`_locales/zh_CN`、`_locales/en`），
  弹窗、选项页、右键菜单、系统通知及扩展名称/描述随浏览器界面语言自动切换；
  `default_locale` 为 `zh_CN`。
- 弹窗状态实时刷新：打开期间每 1s 自动重新拉取 `/stat`，下载/上传速度与任务数随
  Remotrix 变化即时更新（含防重入，避免并发请求乱序）。
- 弹窗「打开应用」按钮：经 OS 自定义协议 `remotrix://open` 调起 Remotrix 桌面窗口
  （应用关闭时启动、运行中时聚焦）。无新增 manifest 权限。
- 弹窗「接管浏览器下载」快速开关：实时持久化 `interceptDownloads`
  （原仅选项页可改），与选项页双向同步。
- 下载接管增强：转交时带上 Cookie / 请求头 / User-Agent / 真实文件名与来源页
  （参考 motrix-next 的下载拦截做法），桌面端下载与浏览器等价、登录态可用。
- 接管开启时隐藏浏览器下载条（Chrome），观感上像被完全接管。
- 下载接管可选最小大小限制：超过阈值才转交 Remotrix（否则小文件浏览器已下完，再接管
  会造成重复下载/残留）；大小未知时可按偏好选择仍接管或交浏览器
  （`minimumFileSize.{enabled,sizeMb,unknownSizeAction}`，默认开启，阈值 5MB）。
- 下载接管转发浏览器「另存为」的保存目录与改名文件名：新增 `useAppDownloadPath` 设置
  （默认开启），开启时仍统一使用应用的下载目录、仅跟随另存为时的改名；关闭时连目录与
  文件名都按浏览器另存为的选择落盘（经 `/add` 新增的 `dir`/`path` 字段）。

### Fixed
- 修复 Edge 中点击弹窗「打开应用」按钮不开新标签页、且调不起 Remotrix 的问题：
  改为 `browser.tabs.create({url:'remotrix://open'})` + `window.close()` 同步唤起，
  HTML 元素从 `<a>` 改为 `<button>`。
- 修复 Firefox 在 Linux 另存为时把 XDG portal 临时路径（`/run/user/<uid>/doc/<随机串>`）
  当作保存目录发出去的问题；命中 portal 临时路径或 `/tmp`、`/var/tmp` 时不再传 `dir`、
  不用其 basename，改为使用应用的下载目录与 `Content-Disposition` 文件名（无则默认名）。
- 选项页「测试连接」未携带 `Authorization`，始终 401；改为带上 `Authorization`
  （与 `/add`、`/stat` 等端点保持一致），未配置或错误 secret 时给出本地化的
  「未授权」提示而非裸 `HTTP 401`。
- 弹窗「打开应用」按钮 hover 时文字与背景同色导致内容不可见：通用
  `button:hover:not(:disabled)` 规则特异性高于 `.open-app:hover`，把文字色
  设为 `var(--accent)`；改用 `button.open-app:hover` 提升特异性并保持白色文字。
- 明确「Remotrix 桌面不可达时不接管下载」契约：`/add` 调用失败（包含网络超时、
  401 未授权、服务端 5xx、`invalid_json` 等）时，浏览器下载项不会被 `cancel` /
  `erase`，浏览器按自身默认行为继续下载，同时通过系统通知告知失败原因；
  Firefox 附件预拦截路径在 `/add` 失败时也不返回 `{cancel:true}`，附件由浏览器
  走原下载流程。
- 弹窗「打开应用」在 `GET /wake` 返回 HTTP 500（Remotrix 未运行、`SHARED` 为空）
  时 fallback 到 `remotrix://open` 协议冷启动：避免 OS 已注册 `remotrix://` 但
  `ping.remotrixProtocol` 仍为 `false`/字段缺失时错误弹「调起应用失败」通知。
  其他 wake 失败（超时 / 不可达 / 401）保持原通知行为。`ApiResult` 新增可选
  `status` 字段透传 HTTP 状态码以便调用方做条件分支。
- 修复接管带引号 `Content-Disposition` 文件名的下载时，文件名末尾多出一个双引号
  （如 `xxx.zip"`，在 Windows 上还是非法字符）；同时不再截断引号内合法的分号
  （`filename="a;b.zip"` 现在得到 `a;b.zip`）。
- 修复接管开启时，短时间内已离开「下载中」状态的下载（如迅速转入中断）被当作旧项
  跳过、未转交 Remotrix 的问题。
- 修复弹窗「全部暂停 / 全部恢复」在请求进行中被 1 秒状态刷新提前重新启用、可能重复
  点击的问题。
- 修复 Firefox 关闭「接管浏览器下载」后，`Content-Disposition: attachment` 附件仍会在
  保存框弹出前被拦截并转交 Remotrix 的问题：预拦截路径现在同样遵循接管开关。
- 修复 Chrome 下载创建瞬间 `totalBytes` 为 `0` 时被当作「已知 0 字节」，导致没有
  `Content-Length` 的下载被误判为小文件而跳过接管的问题。
- 修复清空设置（`storage.local.remove`）后不回落默认值、Chrome 下载条也不恢复的问题。
- 修复右键菜单在启动与安装时并发 `removeAll`/`create` 的竞态（最坏情况菜单短暂缺失）。
- 修复端口越界或主机名含空白时拼出非法 URL、请求报「无法连接」的问题。
- 修复 `/add` 返回 5xx 时提示「响应不是合法 JSON」而非 HTTP 状态的问题。
- 安全加固：转交的 `Content-Disposition` 文件名统一取 basename，避免 `../` 等路径
  片段被原样发给 Remotrix 桌面端。

### Docs
- `docs/00-overview.md` 协议汇总表：`GET /ping` 鉴权由「无」改为 `Bearer`（与
  `extension_api.rs` 实际 `is_authorized` 行为对齐——secret 留空时仍需鉴权失败），
  响应补充 `remotrixProtocol:boolean`；新增 `GET /wake` 行（仅 `ShowRequested`、
  不能冷启动）。
- `docs/01-architecture.md` 「打开应用」小节改写为按 `ping.remotrixProtocol`
  分流：协议已注册走 `remotrix://open`，未注册或字段缺失走 `GET /wake` 兜底，
  失败由 `remotrix/notify` 系统通知。

### Changed
- 接管下载不再按下载状态判断是否转发（Chrome 另存为项常以 `interrupted` 进入），改为持久化
  去重 + 只对可中断项取消、一律擦除下载历史；`/add` 返回 `prompt`（Remotrix 已接受/弹窗）时同样接管。
- 接管下载的清理方式由「删除文件」改为「先取消、再从下载历史擦除」，并加状态门控，
  显著降低转发 `saveAs`/普通下载时的残留与误判。
- 弹窗顶部布局：「接管下载」开关与「Remotrix」标题合并为一组置于左侧，设置改为齿轮
  图标按钮（右侧靠边）。
- 弹窗统计区重构：下载/上传速度放大单独一行，下载/等待/已停止一行（移除
  `numStoppedTotal` 展示）；cell 统一改为标签在上、值在下的纵向栈。
- 「打开应用」按钮差异化：品牌色底 + 白色文字 + 图标。
- 弹窗操作区三个按钮（全部暂停 / 全部恢复 / 打开应用）统一等宽、图标齐全。
- 接管下载开关去掉外框与卡片背景，与标题在视觉上视为一组。
- 选项页移除顶部标题/说明文案及 secret 「留空 = 免鉴权」提示。
- 选项页「统一使用应用的下载目录」帮助文字从 checkbox 行内拆出为独立块，
  避免在窄卡片里被挤成右侧窄列。
- 选项页移除「右键提交时跳过确认弹框」开关：右键提交是否弹出确认框，改由 Remotrix
  桌面端「自动提交下载」设置决定。
- 弹窗不再每秒额外请求一次 `/ping`（仅保留 `/stat` 轮询），降低本地服务压力。
- Chrome manifest 移除被 `http://*/*` 覆盖的 loopback 冗余 host 权限；
  `minimum_chrome_version` 不再写入 Firefox manifest。

### Fixed
- 修复「另存为」等下载在接管开启时未被可靠接管的问题：转交失败时不再错误丢下载，
  改由浏览器继续（不打断用户操作），并转交完整请求上下文。
- Firefox 附件下载（`Content-Disposition: attachment`）在保存框弹出前即被转发接管。
- 选项页「测试连接」改为使用表单当前值（含未保存修改），而非仅测已保存配置：
  `remotrix/ping` 消息支持携带可选 `settings` 载荷，后台运行时按该值调用 `/ping`。
- 401 鉴权失败文案「密钥错误或未配置」接入 i18n（新增 `unauthorized` key），
  英文环境不再残留中文。
- 修复 `Content-Disposition: filename="foo bar.txt"` 等带空格带引号文件名被截断为
  首单词的问题（`parseContentDisposition` 普通分支正则）。
- 选项页 / 弹窗的 HTML 静态文案在 Chrome 与 Firefox 中均正确显示本地化字符串：
  浏览器只对少量属性 / `<title>` 替换 `__MSG_xxx__`，新增
  `src/lib/dom-i18n.ts` 的 `applyI18n(document)` 统一替换 `<span>` / `<legend>` /
  `<button>` / `<option>` / `<small>` 等文本节点及 `title` / `placeholder` /
  `aria-label` 属性，避免显示字面量 `__MSG_*__`。

### Removed
- 弹窗不再展示连接/操作错误文案（仅保留状态点颜色与「全部暂停/恢复」按钮的禁用态
  作为离线指示）。

### Changed
- 弹窗「打开应用」改为按 HTTP 连通性二分路由：点击先 `ping` 探活，未连通
  直接 `remotrix://open` 协议唤起（覆盖 Remotrix 完全关闭场景），已连通调
  `/wake` HTTP 接口唤起。`ping.remotrixProtocol` 字段在「打开应用」流程中
  不再作为分支条件。

### Fixed
- 修复 Firefox 下 Remotrix 进程完全关闭时点击弹窗「打开应用」无任何反应：
  之前 `/wake` 因 `ECONNREFUSED` 立即失败、状态码为 `undefined`，未命中
  500 回退分支而错误弹「调起应用失败」通知；改为 ping 失败时直接走
  `remotrix://open` 协议冷启动。

## [0.1.0] - 2025-XX-XX (scaffold)

### Added
- 扩展脚手架：WXT + TypeScript，单代码库同时构建 Chrome MV3 与 Firefox MV3。
- 后台服务（`entrypoints/background.ts`）：右键链接「用 Remotrix 下载」菜单项、
  与本地 Remotrix HTTP 服务的唯一通信点、`runtime.onMessage` 路由。
- 选项页：配置 host / port / secret / autoSubmit / interceptDownloads，含「测试连接」。
- 工具栏弹窗：连接状态指示、`/stat` 六字段展示、「全部暂停 / 全部恢复」。
- `src/lib/settings.ts`：默认配置、`storage.local` 读写、`getBaseUrl` /
  `buildAuthHeaders` / `isSupportedScheme` 工具函数。
- `src/lib/remotrix-api.ts`：统一封装 `ping` / `stat` / `add` / `pause-all` /
  `resume-all`，含超时、401 归一、JSON 解析与协议白名单校验。
- `src/lib/stat-format.ts`：字节 / 速度格式化。
- 图标：`public/icon/icon-{16,32,48,128,256}.png`，从 Remotrix 主项目
  `assets/icon.png` 缩放生成，`scripts/resize-icons.mjs` 可复现。
- 文档：`README.md`、本 `CHANGELOG.md`、`LICENSE`（MIT）、`docs/00-overview.md`
  至 `docs/03-build-debug.md`、`AGENTS.md`。

### Fixed
- Firefox（尤其 Zen）临时载入扩展时 `background.js` 加载失败、弹窗进入怪异模式
  的问题：`scripts/fix-html-paths.mjs` 在 `build:*` / `zip:*` 后把
  `popup.html` / `options.html` 里 `/chunks/...`、`/assets/...` 改写为相对路径，
  让 `moz-extension://` 页面能正确解析资源。
- Firefox 加载扩展时 `host_permissions` 报错「must match the pattern ...」：
  Firefox match pattern 不允许 host 部分带端口（如 `http://127.0.0.1:*/`）。
  改为仅 Chrome 启用 `http://127.0.0.1:*/` / `http://localhost:*/`；Firefox 构建
  省略 `host_permissions`（扩展页面 fetch 由 Remotrix 端 CORS 处理，不依赖此字段）。
- **Firefox 2025-11-03 起强制要求 `data_collection_permissions`**（之前用
  `suppressWarnings.firefoxDataCollection: true` 抑制了 WXT 警告，但 Firefox 156
  会因此**拒绝加载整个扩展**——表现为 `<script>` 加载失败、popup.html 怪异模式、
  Network 标签完全空。改为 Firefox manifest 显式声明
  `data_collection_permissions: { required: ['none'] }`（本扩展不收集任何数据），
  并删除 `suppressWarnings.firefoxDataCollection`。

### Changed
- Firefox 本地临时载入改用 MV2 包（`pnpm build:firefox-mv2` /
  `pnpm zip:firefox-mv2`），规避 WXT 0.21.4 MV3 `background.scripts` 在 Zen /
  Firefox 156 临时载入下 `_generated_background_page.html` 加载
  `background.js` 失败的问题。`pnpm build:firefox` / `pnpm zip:firefox`
  仍产出 MV3，供 AMO 商店发布；后续会改为 `background.service_worker` 以彻底
  支持本地 temp load。

### Fixed
- `entrypoints/background.ts` 防御性改写：`globalThis.browser / chrome` 解析为
  局部常量 `b`，若两者均不可用直接 `return` 不抛错；`ensureContextMenu`、
  `notifications.create` 均包在 try/catch 内，避免 Firefox generated page
  执行 `defineBackground` 主函数时同步抛错导致 `_generated_background_page.html`
  报 `<script>` 加载失败。
- `defineBackground` 主函数体外层加 try/catch 包裹：即使子模块在初始化时
  同步抛错，也只记 `console.error('[remotrix] background init failed:', err)`，
  不再冒泡到 WXT virtual `background-entrypoint.mjs` 的 `catch { throw err }`，
  杜绝 `_generated_background_page.html` 报 `<script>` 加载失败。

### Changed
- WXT 从 `^0.21.4` 回退到 `^0.20.27`（与 motrix-next-extension / rayburst-connect
  同主版本线）。WXT 0.21.x 在 `background-entrypoint.mjs` virtual module 里加
  了 `try { ... } catch (err) { logger.error(...); throw err }` 严格语义，
  在 Firefox MV3 generated page 中将「同步 throw」归类为 script 加载失败。
  WXT 0.20.x 行为一致，因此真正的修复点不是版本，而是上面 `entrypoints/background.ts`
  的 try/catch 包裹；版本同步降级只是为了与上游已知可工作的环境保持一致。
