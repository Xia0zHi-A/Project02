# Project Instructions

## 1. Project Overview
本项目（Xia0zHi · 个人影像档案）当前采用**原生 HTML、CSS、JavaScript** 构建前端单页应用，并配备零外部依赖的 Node.js 线上编辑同步后端（`deploy/api.cjs`）与 CDP 自动化回归测试（`tests/`）。

项目的实际功能、目录结构、运行方式以当前代码、`README.md` 及 `doc/Main.md` 为准。

## 2. Before Making Changes
开始任务前：

1. 阅读本文件、`README.md` 与 `doc/INDEX.md`。
2. 根据任务类型按需阅读 `doc/` 下对应文档，避免无差别读取无关文档。
3. 检查实际代码，确认相关文件、`window.*` 全局模块接口、加载顺序和现有实现。
4. 涉及重大改动时先给出简要计划，说明涉及文件、修改原因和潜在风险。
5. 对不确定的行为先检查代码，不得把猜测当成事实。

## 3. Coding Rules
- 现阶段 Web 主仓保持原生 HTML、CSS、JavaScript 零构建架构；未经明确确认（如正式启动 `doc/PROJECT_PLAN.md` 中的多用户 App 重构分支），不擅自引入打包器或第三方前端框架。
- 优先复用现有 `window.*` 模块方法、CSS 变量和工具函数。
- 避免无关重构和不必要的代码重复。
- 保持纯静态本地浏览（含 `file://` 与 `node server.cjs`）及线上 API 模式的双向兼容。
- 不要为了修复局部问题而大面积重写无关模块。
- 不要删除未知用途的代码或资源，先查明作用。

## 4. UI Rules
- 修改 UI 前阅读 `doc/DESIGN_SYSTEM.md`。
- 优先复用现有设计 Token（日间、夜间 `body.night-mode`、编辑 `body.edit-mode`）和组件样式。
- 编辑态样式隔离在 `editor.css`（及各模块专属 `.is-editing` 作用域），不得污染浏览态全局样式。
- 同时检查桌面端（`1440px+`）、平板端（`<= 1100px`）和移动端（`<= 760px` 及 `<= 340px` 超窄屏）布局，确保无横向溢出。
- 遵守 `@media (prefers-reduced-motion: reduce)` 无障碍减动效规范。
- 修复视觉问题时先定位根因，禁止滥用 `!important` 掩盖冲突。

## 5. Data and API Rules
- 修改数据结构、持久化逻辑或接口前，阅读 `doc/DATA_AND_API.md`。
- **前后端校验严格同构**：任何快照字段的新增或修改，必须同时更新前端 `archive-store.js` 的 `validate()` 与服务端 `deploy/api.cjs` 的 `validate()`。
- 未经确认，不删除、清空或破坏用户已有 IndexedDB 快照与 `/var/lib/xiaozhi/archive.json` 的向后兼容性。
- 不得在前端代码中硬编码口令、私钥或服务端敏感凭据。
- HTML 拼接渲染必须经过实体转义（`escape` / `esc`），图片地址必须通过安全前缀白名单校验。

## 6. After Changes & Git Commit Rules
每次修改完成后：

1. 检查 `git diff`，确认没有混入无关修改。
2. **按需打包原则**：仅在用户明确要求「打包」时才运行 `node deploy/build.cjs`（并附上服务器更新执行指令，无需校验哈希）；日常修改或单纯本地 Git 提交时不主动重新生成部署包。
3. 运行受影响模块的浏览器回归测试（如 `node tests/month-guide.browser.cjs`、`node tests/photo-detail.browser.cjs`、`node tests/online-edit.browser.cjs` 等）或语法检查。
4. 更新 `doc/` 下实际受影响的说明文档，在 `doc/CHANGELOG.md` 记录有意义的变更，发现缺陷按 `doc/BUGS.md` 规范登记。
5. **每次执行本地 Git 提交（`git commit` / 版本打标）前的硬性规定**：
   - **必须同步核对并更新 `doc/` 文件夹内的相关 `.md` 文档**（包括将 `doc/CHANGELOG.md` 的 `[Unreleased]` 归档或补全至目标版本号、同步 `doc/Main.md` 版本状态及受影响的 `FEATURES.md` / `DESIGN_SYSTEM.md` / `DATA_AND_API.md` / `ARCHITECTURE.md`）。
   - **必须同步核对并更新根目录 `README.md`**（涉及部署脚本或运维流程变更时一并更新 `deploy/README.md`），确保文档描述与本次提交的代码完全一致后再一并 `git add` 提交。
   - **必须同步更新桌面详细档案** `C:\Users\Caspian\Desktop\Xia0zHi-项目对话与实现档案-详细版-2026-12-01.md`（按北京时间 `UTC+08:00` 补齐最新 Git 提交哈希与时间、新增对话轮次与实现细节、数据模型与测试状态）。
6. 汇报修改文件、核心变更、验证结果及 Git 提交/标签信息。

## 7. Safety
- 不覆盖用户尚未提交的工作区修改。
- 不执行破坏性命令，除非获得明确授权。
- 不擅自修改生产环境密钥、权限或线上存档数据。
- 遇到重大架构迁移（如多租户数据库改造、App 容器封装）、存储版本升级或不可逆操作，先对齐方案并征求确认。

## 8. Source of Truth
- 实际运行代码是当前系统行为的首要依据。
- `doc/DESIGN_SYSTEM.md` 是视觉与交互动效规范的记录位置。
- `doc/FEATURES.md` 是功能边界与验收标准的记录位置。
- `doc/DATA_AND_API.md` 是数据 Schema 与 API 契约的记录位置。
- 代码与文档不一致时，先核实实际代码行为，再同步订正文档并清除过时描述。
