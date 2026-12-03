# Documentation Index

## 文档用途

| 文档 | 主要内容 | 何时阅读 |
|---|---|---|
| [Main.md](Main.md) | 项目总览、核心功能、目录结构、运行与测试命令 | 初次接手项目、快速了解全局现状 |
| [CLAUDE.md](CLAUDE.md) | 编码准则、UI 纪律、数据安全与变更后检查流程 | 任何代码或文档修改前必读 |
| [ARCHITECTURE.md](ARCHITECTURE.md) | 模块拆分、加载顺序、全局接口、路由与渲染链路 | 新增模块、重构、排查跨文件交互问题 |
| [FEATURES.md](FEATURES.md) | 各路由与子系统功能说明、交互细节、验收标准 | 新增功能、修改交互、编写回归测试 |
| [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) | 日/夜/编辑主题 Token、排版、装帧组件、动效与响应式规范 | 任何 UI、样式或动效修改 |
| [DATA_AND_API.md](DATA_AND_API.md) | 数据实体模型、校验规则、IndexedDB 与线上 API 协议 | 修改数据结构、持久化、上传或后端接口 |
| [BUGS.md](BUGS.md) | 已知问题、历史缺陷根因、修复方案与回归状态 | 修复 Bug、排查异常、执行回归验证 |
| [CHANGELOG.md](CHANGELOG.md) | 各版本与未发布工作区的详细演进记录 | 版本发布、回溯历史行为变更 |
| [DECISIONS.md](DECISIONS.md) | 架构与关键工程技术决策（ADR）记录 | 评估架构演进、理解既有技术取舍 |
| [PROJECT_PLAN.md](PROJECT_PLAN.md) | App 封装与多用户私人相册平台推进计划书 | 规划下一阶段多用户登录、云端架构与移动端封装 |

## 修改任务与必读文档

### 修改 UI 与动效
1. `doc/DESIGN_SYSTEM.md`
2. `doc/FEATURES.md`（涉及交互状态或编辑控件时）
3. `doc/ARCHITECTURE.md`（涉及多模块联动或路由转场时）

### 新增或调整功能
1. `doc/FEATURES.md`
2. `doc/ARCHITECTURE.md`
3. `doc/DESIGN_SYSTEM.md`（涉及视觉规范时）
4. `doc/DATA_AND_API.md`（涉及新增字段、校验或接口持久化时，须同步前后端 `validate`）

### 修复 Bug
1. `doc/BUGS.md`
2. 与问题相关的功能、架构或数据文档

### 修改存储、上传或部署接口
1. `doc/DATA_AND_API.md`
2. `doc/ARCHITECTURE.md`
3. `deploy/README.md`（涉及服务器目录、环境变量或 Nginx 配置时）

### 推进 App 化与多用户改造
1. `doc/PROJECT_PLAN.md`
2. `doc/DATA_AND_API.md`
3. `doc/DECISIONS.md`

### 本地 Git 提交与版本发布（每次必做）
1. 核对本次 `git status` / `git diff` 涉及的全部源码变动。
2. 同步更新 `doc/` 内受影响的 `.md` 文档（`CHANGELOG.md`、`Main.md` 及对应功能/设计/数据/架构文档）。
3. 同步更新根目录 `README.md`（若涉及部署变动同步更新 `deploy/README.md`），与源码改动一并纳入本次 Git 提交。
4. 同步更新桌面详细档案 `C:\Users\Caspian\Desktop\Xia0zHi-项目对话与实现档案-详细版-2026-12-01.md`（补齐本次提交哈希、北京时间、逐轮对话与实现记录）。

## 文档维护规则
- 只更新实际受到影响的文档，保持单一事实来源（Single Source of Truth）。
- 不重复粘贴其他文档已有的大段细节，优先使用相对链接互引。
- 代码行为发生变化时，同步核对相关文档并**删除已被替代的旧描述**，避免新旧口径并存。
- 对尚未经实机验证的信息明确标注「待验证」。
- 重要的架构调整与技术选型记录在 `DECISIONS.md`。
