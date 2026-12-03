# Architecture and Technical Decisions

## 决策列表

| ID | 决策主题 | 状态 | 日期 |
|---|---|---|---|
| ADR-001 | 使用 Hash 路由实现单页导航 | Accepted | 2026-11 |
| ADR-002 | 前端采用原生 HTML/CSS/JS 零构建架构 | Accepted（Web 现阶段） | 2026-11 |
| ADR-003 | 初始数据挂载于 `window.ARCHIVE` 兼容离线协议 | Accepted | 2026-11 |
| ADR-004 | 使用原生 `<dialog>` 与 Popover API 实现弹层 | Accepted | 2026-11 |
| ADR-005 | 通过 `data-*` 属性解耦 JS 逻辑与 CSS 样式类名 | Accepted | 2026-11 |
| ADR-006 | 双模持久化与二进制分图落盘架构（IndexedDB + 零依赖 Node API） | Accepted | 2026-12 |
| ADR-007 | 按职责拆分的全局命名空间模块与自定义事件解耦 | Accepted | 2026-11 |
| ADR-008 | 基于原生 CDP 与无头 Edge 的零依赖回归测试体系 | Accepted | 2026-11 |
| ADR-009 | 面向多用户私人相册与移动端 App 的架构演进方向 | Proposed | 2026-12 |

---

### ADR-001：使用 Hash 路由实现单页导航
- **状态**：Accepted（`script.js`, `index.html`）
- **背景**：单页承载相册书架、相册详情、照片画廊、照片详情、随机相机与关于页，同时需兼容本地 `file://` 双击预览与零重写规则静态部署。
- **决定**：采用 `location.hash` + `hashchange` + `history.pushState/replaceState`（详情翻页不污染后退栈），配合 `safeDecode()` 防御畸形百分号编码。
- **重新评估条件**：当多用户改造后需要公开个人主页支持搜索引擎（SEO）与社交分享动态 Open Graph 卡片时，公开路由可升级为服务端/边缘动态注入 Meta 或 History 路由。

---

### ADR-002：前端采用原生 HTML/CSS/JS 零构建架构
- **状态**：Accepted（Web 单租户阶段）
- **背景**：个人影像档案注重极致的排版控制、Canvas 像素处理与 Web Animations 细腻过渡，早期希望零 Node 依赖、双击即跑、无打包黑盒。
- **决定**：使用原生现代浏览器能力（CSS Custom Properties、CSS `:has()`、Web Animations API、Canvas 2D、IndexedDB），不引入框架与构建工具。
- **影响**：包体积极轻、部署极简；但随着代码增长至 ~400KB+（`editor.js` 与 `script.js` 均超过 1500 行），状态同步复杂度已接近原生手写上限。
- **重新评估条件**：进入多用户账户体系、复杂表单鉴权与移动端 App 封装阶段时，按 ADR-009 与 `PROJECT_PLAN.md` 分步引入工程化工具链（Vite + Capacitor / 组件化封装）。

---

### ADR-003：初始数据挂载于 `window.ARCHIVE` 兼容离线协议
- **状态**：Accepted（`data.js`, `gallery-data.js`, `archive-store.js`）
- **决定**：`data.js` 同步初始化 `window.ARCHIVE` 作为兜底种子数据，使 `file://` 协议不受 CORS 阻断；在线/本地编辑快照在 `archiveStore.ready` 阶段原地覆写该对象。
- **重新评估条件**：转向多用户私人相册后，每个登录账户拥有独立云端数据集，`data.js` 将退化为未登录演示样板（Demo Gallery）或新用户引导模板。

---

### ADR-004：使用原生 `<dialog>` 与 Popover API 实现弹层
- **状态**：Accepted（`index.html`, `script.js`, `editor.js`）
- **决定**：照片详情页与线上口令输入框采用 `<dialog>` + `showModal()`；侧栏分类新建/改名浮窗采用原生 `popover="auto"`，由浏览器原生接管顶层渲染（Top Layer）、焦点锁定与 `ESC` 关闭。

---

### ADR-005：通过 `data-*` 属性解耦 JS 逻辑与 CSS 样式类名
- **状态**：Accepted
- **决定**：DOM 查询与事件委托优先绑定 `data-*` 属性（如 `[data-view]`、`[data-album-sheet]`、`[data-pg-tile]`），使视觉改版时调整 CSS 类名不易破坏交互脚本。

---

### ADR-006：双模持久化与二进制分图落盘架构
- **状态**：Accepted（`archive-store.js`, `deploy/api.cjs`, `deploy/setup.sh`）
- **背景**：纯本地 IndexedDB 无法让访客看到作者更新，而若将几十张图片的 Base64 直接塞入单次 JSON 提交，极易触发 Nginx `413` 限制、内存暴涨与弱网超时。
- **决定**：
  1. 探测 `/api/health` 自动区分「纯静态本地模式」与「线上同步模式」。
  2. 线上后端 `deploy/api.cjs` 仅用 Node 内置模块编写，免除服务器 `npm install` 供应链风险。
  3. 上传前在客户端完成 EXIF 提取与 `<= 2000px` WebP 自适应压缩，逐张通过 `POST /api/upload` 直传二进制流并按 SHA-256 内容哈希去重落盘为静态文件 `uploads/<hash>.<ext>`，快照 `archive.json` 仅保存轻量相对路径，并保留 `.1/.2/.3` 原子轮转备份。
- **局限与演进**：单文件 JSON 全量覆写（`PUT /api/archive`）加单一环境变量口令仅适用于**单作者个人站**；多用户并发读写必须升级为关系型数据库（PostgreSQL / SQLite）+ 对象存储（OSS / S3 / R2）。

---

### ADR-007：按职责拆分的全局命名空间模块与自定义事件解耦
- **状态**：Accepted
- **背景**：随着 3D 书架、35mm 胶片抽片、滚动瀑布流、拍立得相机、色彩示波器与原位编辑器相继加入，单文件 `script.js` 已无法承载全部代码。
- **决定**：在保持零构建与 `file://` 兼容的前提下，将独立子系统拆分为独立 IIFE 文件（`album-books.js`、`film-roll.js`、`photo-gallery.js`、`photo-exif.js`、`photo-viewer.js`、`random-camera.js`、`editor.js`、`mode-switcher.js`），通过受控的 `window.*` 接口与 `archive:render` / `archive:mode` 事件通信，并将编辑样式完全隔离于 `editor.css`。

---

### ADR-008：基于原生 CDP 与无头 Edge 的零依赖回归测试体系
- **状态**：Accepted（`tests/*.browser.cjs`）
- **背景**：项目包含大量精细的布局几何（等高齐边、瀑布流 FLIP、胶片多行折叠、暗盒抽拉）与异步存储交互，同时仓库坚持零 `node_modules` 依赖。
- **决定**：利用 Node 22+ 原生全局 `WebSocket` 与 `fetch` 直接驱动系统内置 Microsoft Edge 的 Chrome DevTools Protocol（CDP），编写 6 套独立回归测试脚本，无需安装 Playwright 或 Puppeteer 即可完成端到端回归与截图取证。

---

### ADR-009：面向多用户私人相册与移动端 App 的架构演进方向
- **状态**：Proposed（详见 [PROJECT_PLAN.md](PROJECT_PLAN.md)）
- **背景**：项目下一阶段计划封装为移动端 App，并引入用户注册登录体系，支持每位用户上传管理自己的照片、制作私人相册。
- **核心判断**：
  1. **前端核心资产可高度复用**：本项目最具差异化竞争力的视觉交互（毛玻璃 3D 书架、35mm 胶片抽片、拍立得相机、色彩直方图/矢量盘、等高齐边画册）均基于标准 Web API 实现，采用 **Capacitor（混合原生壳）+ Vite 模块化封装** 可复用 85%+ 现有核心 UI 与动效代码，显著优于用 React Native / Flutter 从零重写。
  2. **数据与鉴权层必须重构**：现有的全局单文件 `archive.json` + 单口令 `XIAOZHI_TOKEN` 无法隔离多租户数据，需升级为 **JWT / OAuth 用户鉴权 + 关系型数据库（行级 `user_id` 隔离）+ 云对象存储（签名直传 + 私有读写 / CDN 鉴权）**。
