# Xia0zHi · 个人影像档案

## 项目简介
- 项目名称：Xia0zHi · 个人影像档案（Personal Photo Archive）
- 当前版本：`v1.4`（含「艺术走廊」横向自由策展模式、连体书衣无缝渲染、精选 6 槽杂志封面占位拖拽、烫金星标印章、胶片同行混排、PS 级色彩示波器、线上同步后端与全站原位编辑系统）
- 主要定位：极简文学感个人摄影作品集与影像档案库（下一阶段规划演进为支持多用户登录的私人相册 App，详见 [PROJECT_PLAN.md](PROJECT_PLAN.md)）

## 核心功能
- **相册书架、精选杂志展台与多装帧展示（`#albums`）**：
  - **置顶精选相册（至多 6 本）**：无侧封 `5:7` 杂志封面网格（桌面单行 6 列 / 手机双行 3 列，封面仅保留标题与拍摄日期），6 个槽位对应 6 套独立杂志排版风格；主页编辑态固定显示 6 槽占位，支持拖入任意空槽位直接应用对应杂志风格，侧栏自动同步不可编辑的「精选相册」分类（0 本自动隐藏）。
  - **年月混排书架**：3D 硬壳精装书册（连体书衣无缝毛玻璃色晕、单封面图极速取色 + `localStorage` 色板缓存、悬停正视微抽 `.is-peek` + 首次点击中心真实腾位展开 + 再点进入、手机端行内自适应间距、点击分类大标题/月份标题隐藏批量展开）与写实 35mm 胶片暗盒同行混排；星标相册配烫金色书脊标题与右下角斜盖五角星印章。
- **三形态相册详情页（`#album/{id}`）**：
  - 普通相册：单页等高齐边画册（保留原图比例零裁切、孤儿末行平衡、纸面自动取色）。
  - 胶片相册（`胶片film` 分类）：写实 35mm 胶片暗盒灯箱，支持合成线程 Web Animations 丝滑抽拉底片、自动多行换行展开、负片/正片（琥珀指示灯）切换。
  - **艺术走廊（`art-book.js`）**：通过顶栏「艺术走廊」按钮切换或由 `album.defaultView` 默认进入；横向长卷展陈空间，支持滚轮漫游、底部进度条拖拽、局部展区染色（`bgZones`）与照片/文本自由排版策展。
- **作品瀑布流画廊（`#photos`）**：首屏推荐大图随滚动丝滑收拢入跨列网格，支持 S / M / L 三档列宽 FLIP 动画切换与 `#标签` 聚合筛选。
- **专业照片详情页（`#photo/{id}`）**：原比例相纸白边 / 35mm 齿孔画框装裱，配备 **Photoshop 风格加色 RGB 直方图**与**校色仪风格 Cb/Cr 色彩矢量圆盘（含 `SKIN` 肤色线）**，自动解析 JPEG/WebP/PNG 的 EXIF 参数（手机端 `<= 640px` 动态自适应扩大上下留白，将故事区与 2×2 四项 EXIF 精准贴合底部翻页栏上方，器材与示波器移至下滑查看），支持键盘翻页、触屏滑动与历史栈原地返回。
- **随机拍立得相机（`#random`）**：拟物拍立得相机，按下快门闪光吐出相纸并渐显影，已拍相纸自动防重叠散落桌面。
- **关于页面（`#about`）**：支持作者自述、1–3 张原比例纵向大画幅配图，以及最多 20 个可指定插槽位置与对齐方式的自定义文本框。
- **日间 / 编辑 / 夜间三段模式**：天空云层星点胶囊切换器（照片详情页自动迁移为右侧竖排停靠）。
- **原位暗房编辑与双模同步**：支持新建/重命名/删除分类，相册原位改名、鼠标滚轮/手机触控滑动/点击半区调日期、首图 EXIF 自动同步日期、精选相册/星标/隐藏管理、封面毛玻璃三色/预设/「无颜色」纯白定制、胶片暗盒双色自定义、照片与精选相册拖拽换位、批量自适应 WebP 压缩导入，照片关键词 600ms 防抖自动保存与 EXIF 手动修订，操作反馈采用 2 秒自动淡出的毛玻璃胶囊提示窗；纯静态环境存 IndexedDB，线上部署经口令鉴权同步至服务器。
- **基础版权保护**：全站图片禁右键保存、禁原生拖拽与移动端长按呼出保存菜单，页脚附版权声明。

## 当前技术栈
- **前端**：原生 HTML5 + CSS3（CSS Custom Properties、Grid、Web Animations API）+ 原生 ES2020+ JavaScript（按职责拆分为多个 IIFE 模块，零第三方运行时依赖，零构建打包）。
- **本地存储**：`data.js` / `gallery-data.js` 初始数据 + IndexedDB（`xiaozhi-editor` v1）+ `localStorage`（日夜主题、画廊尺寸、编辑口令）。
- **线上后端（可选）**：`deploy/api.cjs`，仅使用 Node.js 内置模块（`http` / `fs` / `crypto`），提供快照读写、原始二进制单图直传落盘、SHA-256 去重与 `.1/.2/.3` 轮转备份。
- **部署与测试**：`deploy/build.cjs` + `deploy/setup.sh`（Nginx + systemd 一键部署脚本）；`tests/*.browser.cjs`（基于原生 CDP 与无头 Microsoft Edge 的 7 套零依赖浏览器回归测试）。

## 如何运行

### 本地开发预览
直接双击 `index.html` 即可在 `file://` 协议下浏览并体验本地 IndexedDB 编辑。

如需完整 HTTP 环境（推荐，支持 `fetch` 读取静态图 EXIF 并固定同源存储）：
```bash
node server.cjs        # 默认监听 http://127.0.0.1:4317
node server.cjs 4318   # 指定端口
```

### 回归测试与生产打包
```bash
node deploy/build.cjs                   # 生成 deploy/dist/ 与 deploy/xiaozhi-site.zip
node tests/month-guide.browser.cjs      # 月引导栏、原位编辑、书架与主题回归
node tests/photo-detail.browser.cjs     # 照片详情、翻页、深链接与畸形路由回归
node tests/photo-gallery.browser.cjs    # 照片画廊滚动收拢与列宽切换回归
node tests/film-roll.browser.cjs        # 胶片暗盒与抽片灯箱回归
node tests/random-camera.browser.cjs    # 随机拍立得相机回归
node tests/online-edit.browser.cjs      # 线上 API 读写、二进制上传与静态降级回归
node tests/art-book.browser.cjs         # 艺术走廊展陈、局部染色、自由排版与默认视图回归
```

### 云端部署
详见 [deploy/README.md](../deploy/README.md)：将 `deploy/xiaozhi-site.zip`、`deploy/setup.sh`、`deploy/api.cjs` 上传至 Ubuntu/Linux 服务器执行 `sudo bash setup.sh` 即可完成幂等部署。

## 项目目录
```text
xiaozhi/
├── index.html                  # 单页应用唯一入口（导航、侧栏、视图区、详情与口令 dialog）
├── styles.css                  # 全局设计 Token、框架布局、侧栏、关于页与响应式
├── script.js                   # Hash 路由、视图编排、等高齐边画册、详情交互与全局刷新接口
├── data.js                     # 初始照片与相册数据（window.ARCHIVE）
├── gallery-data.js             # 照片页默认首图、排序与预置像素宽高（window.PHOTO_GALLERY）
├── archive-store.js            # 数据校验、IndexedDB 读写、线上 API 同步与二进制分图上传
├── editor.js / editor.css      # 暗房原位编辑器（分类/相册/封面配色/胶片配色/拖拽/上传/关于页）
├── mode-switcher.js / .css     # 日间 / 编辑 / 夜间三段模式胶囊（含详情页竖排形态）
├── album-books.js / .css       # 3D 精装书架、智能行装箱、照片色相聚类与毛玻璃封面色晕渲染
├── album-detail.css            # 普通相册单页等高齐边画册样式
├── film-roll.js / .css         # 35mm 胶片暗盒 SVG 绘制与 GPU 零回流多行抽片灯箱
├── photo-gallery.js / .css     # 「照片」页滚动收拢 Hero + S/M/L 瀑布流 + 编辑态拖拽排序
├── photo-viewer.js / .css      # 照片详情页版式、RGB 直方图与 Cb/Cr 矢量盘分析缓存
├── photo-exif.js               # JPEG / WebP / PNG 纯前端二进制 EXIF 解析与拍摄日期提取
├── random-camera.js / .css     # 随机页拍立得相机快门吐片、显影与防重叠散布
├── art-book.js / .css          # 「艺术走廊」横向长卷自由策展展陈与编辑器
├── cursor.css                  # 精细指针设备原生双态 SVG 光标
├── server.cjs                  # 零依赖本地开发静态服务器
├── README.md                   # 根目录使用说明
├── assets/                     # 图标、光标 SVG、示例照片来源说明与 12 张示例图
├── deploy/                     # 生产打包脚本（build/zip）、线上接口（api.cjs）与部署脚本（setup.sh）
├── tests/                      # 7 套基于无头 Edge CDP 的自动化浏览器回归测试
└── doc/                        # 项目完整技术与产品文档
```

## 文档索引
- [开发规则](CLAUDE.md)
- [文档导航](INDEX.md)
- [技术架构](ARCHITECTURE.md)
- [功能清单](FEATURES.md)
- [设计规范](DESIGN_SYSTEM.md)
- [数据与接口](DATA_AND_API.md)
- [Bug 台账](BUGS.md)
- [变更记录](CHANGELOG.md)
- [技术决策](DECISIONS.md)
- [App 化与多用户推进计划书](PROJECT_PLAN.md)

## 当前已知限制
- **单租户架构**：线上模式采用单一全局 `XIAOZHI_TOKEN` 编辑口令与单份 `archive.json`，尚无多用户注册登录、数据隔离与云对象存储（已纳入 [PROJECT_PLAN.md](PROJECT_PLAN.md) 下一阶段演进计划）。
- **示例素材**：`assets/photos/` 内置 12 张 Unsplash 预览图与 14 本月份测试空相册，正式作为个人站发布时可通过编辑模式替换或清理。
- **浏览器要求**：依赖原生 `<dialog>`、CSS `dvh` / `:has()`、Popover API（分类行内编辑窗）与 Canvas 2D，需现代 Chromium / Safari 16.4+ / Firefox 125+。
- **多语言**：界面固定简体中文与少量英文装饰副标题，暂无国际化切换。
