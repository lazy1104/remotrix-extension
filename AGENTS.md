# Remotrix 浏览器接管 — AI Agent Context

WXT + TypeScript 构建的 Chrome / Firefox MV3 扩展，作为
[Remotrix](https://github.com/lazy1104/remotrix) 桌面下载管理器的浏览器接管入口。

---

## Docs index (read on demand)

| 文件 | 阅读时机 |
|---|---|
| `docs/00-overview.md` | 项目定位、与 Remotrix 的关系、协议汇总 |
| `docs/01-architecture.md` | 文件结构、数据流、消息路由、manifest 差异 |
| `docs/02-conventions.md` | 提交规范、TS 风格、CHANGELOG DoD |
| `docs/03-build-debug.md` | wxt 命令、双浏览器加载/调试/打包 |

---

## 全局约定

- **提交规范**：`type(scope): 中文描述 (English summary)`。types 与 remotrix 主项目
  一致：`feat`、`fix`、`perf`、`refactor`、`style`、`docs`、`build`、`ci`、`chore`、
  `test`、`revert`。subject ≤ 72 字符。
- **CHANGELOG DoD**：用户可见的变更（feat / fix / 行为调整）必须在 `CHANGELOG.md`
  的 `## [Unreleased]` 下追加条目（Added / Changed / Fixed / Removed），用户可读。
  纯内部重构、chore、依赖升级可跳过。
- **路径解析**：本扩展无文件 IO 需求，所有「Remotrix 服务地址」走 `src/lib/settings.ts`
  的 `getBaseUrl()`，禁止在 background / popup / options 中硬编码端口。
- **API client 单点**：只有 `src/lib/remotrix-api.ts` 与本地 HTTP 服务通信；popup /
  options 不得直接 `fetch` Remotrix，必须通过 `runtime.sendMessage` 走到 background。
- **No comments**：除非解释非显然的设计决策，否则不在代码内写注释。
- **Pre-commit**：`pnpm typecheck` 与 `pnpm build:chrome` + `pnpm build:firefox`
  必须全部通过；冒烟测试为手动项（需要本机启用 Remotrix 浏览器接管）。

## Docs sync rule

PR 引入新的本地 API 路径、新的配置项、新的权限、新的浏览器特性开关、新的
manifest 行为时，必须同步更新对应的 `docs/NN-*.md`。

## 协议变更

`src/integration/extension_api.rs`（remotrix）是协议唯一权威源。修改扩展侧 API
client 前，必须先读取该文件确认 camelCase 字段、action 枚举、错误格式未变。
