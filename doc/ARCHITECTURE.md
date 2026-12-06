# Architecture

## 1. 当前架构概览
- **应用形态**：原生 HTML5 / CSS3 / ES2020+ 单页应用（SPA），前端零第三方依赖、零构建打包，并配有一套仅依赖 Node 内置模块的轻量持久化后端（`deploy/api.cjs`）。
- **唯一页面入口**：`index.html`。
- **路由机制**：Hash 路由（`#albums`、`#photos`、`#photos?tag={tag}&first={id}`、`#about`、`#random`、`#album/{id}`、`#photo/{id}?album={id}`），由 `script.js` 统一调度视图渲染与历史栈。
- **双模运行机制**：
  - **纯静态 / 本地模式**（`file://` 或无后端静态托管）：`data.js` 提供初始数据，编辑结果与压缩后的 WebP data URL 存入浏览器 IndexedDB（`xiaozhi-editor`）。
  - **线上同步模式**（Nginx + `deploy/api.cjs`）：首屏先以本地快照即时渲染，并发拉取 `GET /api/archive`（900ms 竞速，超时后到达也会补刷视图）；保存时先将新增图片经 `POST /api/upload` 逐张直传落盘为 `uploads/<hash>.<ext>`，再以 `PUT /api/archive` 原子更新线上 `archive.json`。

## 2. 实际目录与文件职责

| 文件 / 目录 | 核心职责 | 主要依赖 / 暴露全局对象 | 修改风险 |
|---|---|---|---|
| `index.html` | 页面骨架、导航栏、侧栏、照片详情 `<dialog>`、口令输入 `<dialog>` | 按固定顺序加载 11 个 CSS 与 13 个 `defer` JS | 中：`data-*` 属性为 JS 钩子，改名须同步脚本 |
| `styles.css` | 全局设计 Token、顶栏、侧栏、月引导栏、分类大标题、关于页、页脚与响应式断点 | `:root` 变量 | 中：全局选择器影响全站 |
| `data.js` | 默认作者信息、4 本示例相册、14 本月份测试空册与 12 张示例照片 | 写入 `window.ARCHIVE` | 低：纯初始种子数据 |
| `gallery-data.js` | 「照片」页默认推荐首图、顺序与示例图原始像素尺寸表 | 写入 `window.PHOTO_GALLERY` | 低：纯配置数据 |
| `archive-store.js` | IndexedDB 初始化、前后端同构数据校验、线上快照拉取、二进制分图上传与事务提交 | 依赖 `window.ARCHIVE`；暴露 `window.archiveStore` | 高：数据完整性与线上同步核心，改校验须同步 `deploy/api.cjs` |
| `film-roll.js` / `.css` | 胶片分类识别、4 种写实 35mm 胶卷暗盒 SVG 渲染（与精装书同行混排并视为展开相册）、8 套暗盒配色预设、合成线程 Web Animations 多行抽片灯箱 | 暴露 `window.filmRoll` | 中：多行换行几何与拖拽状态机紧密耦合 |
| `album-books.js` / `.css` | 置顶 6 槽位杂志风精选展台、年月混排书架与首适装箱 `packRow`、悬停正视微抽与点击中心真实腾位 FLIP 展开、隐藏批量展开标题触发、单封面图极速取色与 `localStorage` 缓存、毛玻璃随机色晕渲染及烫金星标印章 | 依赖 `window.filmRoll`；暴露 `window.albumBooks` | 中：涉及色板缓存队列、杂志容器排版与中心腾位 FLIP 计算 |
| `album-detail.css` | 普通相册详情页高屏占比单页画册、纸纹底板与移动端自适应样式 | 配合 `window.albumLayout` | 低 |
| `photo-exif.js` | 纯前端解析 JPEG（APP1）、WebP（EXIF chunk）、PNG（eXIf chunk）拍摄参数与原始日期 | 暴露 `window.photoExif` | 低：无副作用纯解析与缓存 |
| `photo-viewer.js` / `.css` | 照片详情页编辑式版式、手机窄屏动态贴底留白与 2×2 EXIF 排布、异步延迟 PS 风格 `512×208` RGB 直方图与 `440×360` 校色仪色彩矢量圆盘计算（16 张 LRU 缓存） | 依赖 `window.photoExif`；暴露 `window.photoViewer` | 中：改详情版式需同步核查 `alignDetailTech()` |
| `photo-gallery.js` / `.css` | 「照片」页 sticky 首屏大图随滚动收拢至跨列瀑布流、S/M/L 列宽 FLIP 动画、编辑态拖拽换位与设首图 | 依赖 `window.PHOTO_GALLERY`、`window.archiveEditor`；暴露 `window.photoGallery` | 中：滚动阻尼与编辑态布局分支较多 |
| `random-camera.js` / `.css` | `#random` 拟物拍立得相机快门闪光、相纸吐出显影与桌面/手机防重叠随机散布（最多保留 14 张） | 暴露 `window.randomCamera` | 低：独立挂载于视图容器 |
| `art-book.js` / `.css` | 「艺术走廊」横向长卷展陈、滚动漫游与进度条、自由拖拽/缩放排版、局部展区染色与默认视图切换 | 依赖 `window.archiveEditor`；暴露 `window.artBook` | 中：与相册路由、编辑态切换及滚动补偿联动 |
| `script.js` | 主控制器：路由状态机、转场动画、侧栏同步、月引导栏、画册等高齐边算法、详情开关/翻页、关键词防抖自动保存与 EXIF 表单 | 暴露 `window.albumLayout`、`window.archiveUI` | 高：全站交互枢纽 |
| `editor.js` / `.css` | 暗房原位编辑系统：分类 Popover 增改删、相册原位编辑、滚轮日期、EXIF 日期同步、封面/暗盒配色器、照片拖拽与自适应压缩导入、关于页多图与自定义文本框编辑 | 依赖 `window.archiveStore`、`window.archiveUI`；暴露 `window.archiveEditor` | 高：编辑状态、上传队列与撤销快照集中于此 |
| `mode-switcher.js` / `.css` | 日间 / 编辑 / 夜间三段胶囊开关、夜间模式 Token、详情页竖向停靠形态、退出编辑前自动触发保存 | 监听 `archive:mode`，调用 `window.archiveEditor.complete()` | 低 |
| `cursor.css` | 精细指针设备下的浏览态/编辑态原生 SVG 光标切换 | `assets/cursor-browse.svg`, `assets/cursor-edit.svg` | 低 |
| `server.cjs` | 本地零依赖 Node HTTP 静态开发服务器（默认端口 `4317`） | Node 内置模块 | 低：仅本地开发与测试辅助 |
| `deploy/api.cjs` | 线上编辑接口服务（`/api/health`、`/api/archive`、`/api/upload`），含 Bearer 定长口令比对、图像魔数校验、内容哈希落盘、孤儿照片清理与 3 版本备份轮转 | Node 内置模块（兼容 Node 12+） | 高：生产环境唯一后端 |
| `deploy/build.cjs` & `zip.cjs` | 白名单复制前端静态产物至 `deploy/dist/` 并使用纯内置 `zlib` 生成正斜杠路径 `xiaozhi-site.zip` | Node 内置模块 | 低 |
| `deploy/setup.sh` | 阿里云轻量服务器（Ubuntu / CentOS / Alibaba Cloud Linux）一键幂等部署脚本（Nginx + systemd 安全沙箱 + 防火墙/SELinux） | Linux 系统环境 | 中：直接决定生产环境拓扑 |
| `tests/*.browser.cjs` | 7 套零 npm 依赖的自动化回归脚本，通过原生 WebSocket 直连无头 Microsoft Edge CDP 协议验证功能与几何布局 | 本机 Edge + Node 22+ | 低 |

## 3. 资源加载顺序与解耦机制

### 脚本加载顺序（`index.html` 中均带 `defer`，按声明顺序串行执行）
```text
data.js
 └─▶ archive-store.js     （补充默认 collections，启动 IndexedDB + 远端拉取任务 store.ready）
      ├─▶ film-roll.js         （注册 window.filmRoll）
      ├─▶ album-books.js       （注册 window.albumBooks）
      ├─▶ photo-exif.js        （注册 window.photoExif）
      ├─▶ photo-viewer.js      （注册 window.photoViewer）
      ├─▶ gallery-data.js      （注册 window.PHOTO_GALLERY）
      ├─▶ photo-gallery.js     （注册 window.photoGallery）
      ├─▶ random-camera.js     （注册 window.randomCamera）
      ├─▶ art-book.js          （注册 window.artBook）
      └─▶ script.js            （await archiveStore.ready → 注册 window.albumLayout / archiveUI → 首屏路由渲染）
           └─▶ editor.js       （await archiveStore.ready → 注册 window.archiveEditor → 解锁编辑按钮）
                └─▶ mode-switcher.js （恢复日/夜偏好，绑定三段模式切换）
```

### 模块间通信约定
1. **DOM 钩子解耦**：JS 优先通过 `data-*` 属性（如 `[data-view]`、`[data-lightbox]`、`[data-mode-switcher]`）绑定节点，避免样式类名调整破坏逻辑。
2. **自定义事件广播**：
   - `archive:render`（`document`）：每次 `script.js` 完成路由页面渲染后派发；`editor.js` 监听该事件按需挂载相册页或关于页原位编辑控件，`photo-gallery.js` 监听该事件在离开照片页时自动销毁滚动监听。
   - `archive:mode`（`document`）：`editor.js` 切换 `body.edit-mode` 后派发；`mode-switcher.js` 同步三段滑块状态，`script.js` 在退出编辑时自动收起详情页内的关键词与 EXIF 表单。
3. **单向刷新接口**：编辑器提交数据后不自行拼装浏览 DOM，而是调用 `window.archiveUI.refresh()`（或详情页打开时调用 `window.archiveUI.syncPhotos()` 保持弹窗不闪烁）统一重绘。

## 4. 启动与关键调用链

### 4.1 双阶段启动流程
1. 浏览器解析 `index.html` 与 10 张样式表，展示顶栏与侧栏骨架。
2. `data.js` 注入初始 `window.ARCHIVE`；`archive-store.js` 立即开启 `store.ready`：
   - **阶段一（本地秒开）**：读取本机 IndexedDB `xiaozhi-editor` 快照，校验通过即覆盖 `window.ARCHIVE`。
   - **阶段二（线上对齐）**：非 `file://` 环境下请求 `GET /api/archive` 并设置 `900ms` 竞速超时；若 900ms 内返回则直接使用线上权威快照渲染首屏；若超过 900ms 才返回，首屏先以本机数据完成渲染，待请求返回后自动执行校验覆盖并调用 `archiveUI.refresh()` 无感更新。
3. `script.js` 在 `await window.archiveStore.ready` 完成后构建 `photoMap`，同步分类栏与计数，调用 `renderRoute({ immediate: true })` 完成首屏渲染。

### 4.2 路由切换与原地返回
```text
location.hash 变更 → renderRoute()
 ├─ 匹配 #photo/{id}?album={albumId}：
 │   ├─ 校验相册/照片是否存在及隐藏权限（访客访问隐藏相册自动回退 #albums）
 │   ├─ 若背后视图尚未渲染，先静默渲染所属相册页或 #photos 作为背景
 │   └─ openPhoto() 打开原生 <dialog>（220ms 整层淡入 + 340ms 画框微浮缩放）
 └─ 匹配页面路由（#albums / #album/{id} / #photos / #about / #random）：
     ├─ 若详情弹窗正处于打开状态：先执行 closeDetail() 淡出，回调中恢复背后页面（若 renderedPage 未变则跳过 DOM 重建，完美保留滚动位置、已解码图片与胶片拉出状态）
     └─ 若跨页面跳转：执行 90ms 退场微位移淡出 → renderPage() 替换 [data-view] → 派发 archive:render → 执行 360ms~460ms 错峰入场动画
```

### 4.3 照片详情页渲染与分析隔离
- 打开或左右翻页时，`displayPhoto()` 立即更新主图、相框样式（`胶片film` 自动切换 35mm 齿孔片基与画格喷码，其余使用 8px 白相纸框）、三栏图注与相邻预加载图；翻页采用 `.pd-ghost` 旧图克隆淡出 + 新图反向滑入的交叉溶解，并通过 `history.replaceState` 更新地址而不污染后退栈。
- `photo-viewer.js` 将耗时的 512px 离屏采样、RGB 直方图与 440×340 色彩矢量盘渲染延后 `300~340ms`（待打开或翻页动画结束附近再执行），并用 `generation` 令牌取消快速连翻产生的过期任务，最近 16 张分析画布留存内存直接复用。
- 打开详情时，页眉的三段模式切换器通过 `syncModeDock()` 物理迁移至详情页最右侧 `.pd-mode-dock` 并切换为竖排形态，关闭详情时原位归还页眉。

### 4.4 编辑保存与二进制分图上传链路
```text
用户点击「保存修改」 / 退出编辑自动保存 / 详情关键词 600ms 防抖保存
 └─▶ editor.js 组装快照副本 → archiveStore.commit(next, { onProgress, onUploaded })
      ├─ 1. 前端全量结构校验 validate(next)
      ├─ 2. reachable() 探测 GET /api/health：
      │    ├─ 404 / 405 / file://（纯静态环境）→ 直接写入本机 IndexedDB → 更新内存并刷新 UI
      │    └─ 200 OK（线上模式）：
      │         ├─ 读取 localStorage 口令（缺失则弹出 [data-save-gate] 询问一次）
      │         ├─ offloadImages() 扫描所有新增 data:image/*（含相册新图与关于页新配图）：
      │         │   └─ 按序逐张经 XHR POST /api/upload 直传原始二进制 Blob（展示字节级进度条，单张失败支持 3 次指数退避重试，已传图片写入 uploadedCache 供断点续传复用）
      │         ├─ PUT /api/archive 提交轻量化 JSON 快照（支持网络波动自动重试 2 次）
      │         ├─ 服务端复核口令与结构 → 过滤孤儿照片 → 轮转 .1/.2/.3 备份 → 临时文件 rename 原子写盘
      │         └─ 前端用服务端返回的归一化快照更新内存、视图与本机 IndexedDB 缓存
```

## 5. 修改注意事项
1. **保持加载顺序**：`data.js` 与 `archive-store.js` 必须最先执行；各功能子模块必须在 `script.js` 与 `editor.js` 之前注册到 `window`。
2. **隐藏相册的数据隔离**：浏览态读取相册与照片列表时必须使用 `publicAlbums()` 与 `activePhotos()`（自动排除 `album.hidden` 及其独有照片），仅在 `body.edit-mode` 下通过 `visibleAlbums()` 暴露隐藏相册。
3. **动效可中断与无障碍**：所有 Web Animations API 调用均需纳入取消队列或状态令牌管理，并在 `matchMedia('(prefers-reduced-motion: reduce)')` 命中时跳过位移与过渡。
4. **打包白名单**：在根目录新增 `.html` / `.css` / `.js` 或在 `assets/` 下新增静态资源会被 `deploy/build.cjs` 自动打入生产包；若新增其他子目录资源，需同步更新 `deploy/build.cjs` 的 `dirs` 白名单。
