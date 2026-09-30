# 02 — Conventions

## 提交规范

格式：`type(scope): 中文描述 (English summary)`

合法 type：`feat`、`fix`、`perf`、`refactor`、`style`、`docs`、`build`、`ci`、
`chore`、`test`、`revert`。

- subject ≤ 72 字符。
- scope 为受影响的模块（`api`、`popup`、`options`、`manifest`、`icons` 等）；
  跨多个模块可不写 scope。
- 描述先中文后英文，括号内一句话总结英文，便于搜索引擎索引与英文 reviewer。

## TypeScript 风格

- 严格模式（`strict: true`），启用 `noUncheckedIndexedAccess` 与 `noImplicitOverride`。
- 不要在代码内写注释，除非解释**非显然的设计决策**（例如说明后台消息路由是
  popup 唯一入口的理由）。
- `import ... from '@/lib/...'`：WXT 自动生成的 `.wxt/tsconfig.json` 已配置
  `@` → 仓库根目录。
- 类型优先用 `interface`；只在需要联合/交叉时用 `type`。
- 错误处理：API 客户端统一抛 `ApiError` 子类型，调用方拿到 `ApiResult<T>`。

## CHANGELOG DoD

任何用户可见的变更（feat / fix / UI tweak / 行为调整）**必须**在
`CHANGELOG.md` 的 `## [Unreleased]` 下追加条目：

- `### Added` — 新功能
- `### Changed` — 行为变化
- `### Fixed` — bug 修复
- `### Removed` — 删除功能

条目用**用户可读**的语言描述，不要写内部实现细节。纯重构、chore、依赖升级可跳过。

## Pre-commit

`pnpm typecheck` 与 `pnpm build:chrome` + `pnpm build:firefox` 必须全部通过。
端到端冒烟（右键菜单实际提交 / 弹窗 stat 实时性）需要本机启用 Remotrix
「浏览器接管」才能跑，作为手动项不强制。