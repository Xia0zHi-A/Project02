# Xia0zHi · App 封装与多用户私人相册推进计划书

> **文档定位**：面向下一阶段（`v2.0`）从「单人静态/单口令影像档案网站」升级为「支持多用户注册登录、上传私有照片、制作私人精装/胶片相册的移动端 App」的可行性评估、架构演进蓝图、分阶段实施路线与技术栈清单。

---

## 一、项目计划可行性评估

### 1.1 总体结论：**高度可行，且具备极强的产品差异化壁垒**
当前 `v1.1+` 代码库已经完成了整个产品最难模仿、最耗费心血的**核心视觉与交互引擎**。只要采用**「前端渲染内核平滑复用 + 后端存储与鉴权层多租户重构 + Capacitor 混合原生封装」**的技术路径，无需推翻重来，即可在 **6–9 周**内以极低试错成本交付高质量 iOS / Android 双端 App。

### 1.2 现有代码资产评估（可直接复用 vs 必须重构）

| 模块维度 | 现状评估 | 复用度 | 改造结论 |
|---|---|---|---|
| **核心交互与装帧视觉**<br>（`album-books` / `film-roll` / `random-camera` / `photo-gallery` / `photo-viewer`） | 毛玻璃随机色晕 3D 书架、35mm 胶片多行 GPU 零回流抽片、拍立得快门显影、RGB 直方图与矢量盘、等高齐边不裁切画册均基于标准 Web API 构建，移动端适配已打通 | **85%–90%** | **直接保留核心渲染逻辑**，仅需补充刘海屏安全区、触觉震动反馈与原生返回手势绑定 |
| **端侧图片处理管线**<br>（`photo-exif.js` + `editor.js` `encodePhotoFile`） | 已实现压缩前纯前端二进制提取 EXIF 与拍摄日期、长边 `2000px` WebP 阶梯压缩、单张断点重试与字节级进度条 | **80%** | **高价值复用**：直接为云端省去 75%+ 存储与带宽开销；仅需补充 iPhone `HEIC/HEIF` 格式前置转码与 `400px` 列表缩略图生成 |
| **前端代码组织方式**<br>（12 个全局 `window.*` IIFE 脚本） | 零构建对单页个人站极友好，但 `script.js` 与 `editor.js` 已各超 1500 行，加入登录态、多页面权限后全局耦合风险上升 | **60%** | 引入 **Vite** 构建，渐进式将 `window.*` 整理为 ES Module，无需重写为 React/Vue 即可接入 Capacitor |
| **数据存储与 API 接口**<br>（`archive-store.js` + `deploy/api.cjs`） | 全站共用单份 `archive.json`、每次保存全量 `PUT` 覆写、全局共用单一 `XIAOZHI_TOKEN` 口令、`/uploads/` 静态公开直出 | **10%** | **必须重构**：升级为关系型数据库（按 `user_id` 隔离的增量 CRUD API）+ 多用户身份认证 + 私有对象存储签名访问 |

### 1.3 风险点与前置应对策略
1. **隐私防泄露风险（头等红线）**：私人相册图片绝不能像当前 `/uploads/<hash>.webp` 那样无鉴权公开访问。**应对**：对象存储桶设为**全私有（Private）**，客户端仅通过后端签发的带有效期预签名 URL（Presigned URL）或带鉴权 Token 的 CDN 边缘网关读取图片。
2. **移动端 WebView 内存与大图解码峰值**：相册增多后若一次性渲染数百张高清图易引发 iOS WKWebView 内存回收闪退。**应对**：上传时双尺寸落盘（`400px` 书架/瀑布流缩略图 + `2000px` 详情页大图），长相册启用视口虚拟回收。
3. **应用商店上架合规门槛**：
   - **Apple App Store**：若提供第三方登录（如微信/Google），**必须同时提供 Sign in with Apple**；App 内**必须提供无需联系客服的「永久注销并删除账户数据」入口**。
   - **中国大陆商店上架**：涉及用户账号与图片上传需完成 **ICP 备案**（App 备案）、内置《用户协议》与《隐私政策》弹窗，并在服务端接入基础**图片内容安全审核 API**（防范违规图片导致云存储封禁）。
4. **云服务成本可行性**：得益于前端自带 WebP 压缩（单张均值约 `250KB`），每位用户上传 500 张照片仅占约 `125MB`。早期 1,000 名活跃用户总存储约 `125GB`，采用 Cloudflare R2 或阿里云 OSS + 轻量云数据库，月均基础设施成本仅约 **¥60–¥150**，个人开发者完全可承受。

---

## 二、目标系统架构蓝图

```mermaid
flowchart TD
    subgraph Client["移动端 App (Capacitor iOS / Android) & Web 端"]
        UI["现有视觉交互内核\n(3D 书架 / 胶片抽片 / 拍立得 / 色彩示波)"]
        Pre["端侧预处理管线\n(HEIC 转码 → EXIF 提取 → 400px 缩略图 + 2000px WebP)"]
        LocalDB["按 userId 隔离的 IndexedDB 离线缓存\n+ 原生 Keychain/Keystore 令牌存储"]
        AuthUI["新增账户模块\n(登录 / 注册 / 个人中心 / 隐私与分享设置)"]
    end

    subgraph Backend["多租户后端服务层"]
        Auth["身份认证服务\n(邮箱/手机验证码 + JWT 双令牌 + Apple 登录)"]
        API["增量业务 API (REST / RPC)\n(相册 / 照片 / 分类 / 排序 / 分享口令)"]
        Sign["存储签名与配额守卫\n(生成上传/读取预签名 URL + 容量校验)"]
    end

    subgraph Infra["云基础设施"]
        DB[("PostgreSQL 关系型数据库\n(开启 user_id 行级隔离)")]
        OSS[("私有对象存储 Bucket\n(阿里云 OSS / Cloudflare R2)")]
        Audit["图片内容安全检测\n(异步回调脱敏/拦截)"]
    end

    AuthUI --> Auth
    UI <--> LocalDB
    UI <--> API
    Pre --> Sign
    Pre -- "1. 预签名 PUT 直传二进制图片" --> OSS
    UI -- "2. 签名私有 URL 加载图片" --> OSS
    API --> DB
    Sign --> DB
    OSS -.-> Audit
```

---

## 三、需要准备的技术栈清单

为兼顾开发效率与自主可控，后端提供两套成熟路线供二选一，**前端与 App 封装层完全一致**：

### 3.1 客户端与 App 封装技术栈（必选）
| 层级 | 推荐选型 | 选择理由（针对本项目） |
|---|---|---|
| **App 跨平台容器** | **Capacitor 6 / 7** | 官方主流现代 Web 转原生方案；直接包装现有 HTML/CSS/JS，零重写复用 3D 书架、胶片与 Canvas 示波器，支持完整 Xcode / Android Studio 原生扩展 |
| **前端构建工具** | **Vite 6** | 极速打包多脚本与静态资源输出至 `dist/` 供 Capacitor 消费，支持环境变量与源码压缩 |
| **核心原生插件** | `@capacitor/preferences` / 安全存储插件<br>`@capawesome/capacitor-file-picker` 或 `@capacitor/camera`<br>`@capacitor/status-bar` & `@capacitor/splash-screen`<br>`@capacitor/haptics` & `@capacitor/app` | 安全保存登录 Refresh Token；调用手机原生相册丝滑多选图片；状态栏随「日间/编辑/夜间」自动变色；按下拍立得快门与拉出胶片时触发细腻物理震动反馈；接管安卓返回键 |
| **端侧格式补齐** | `heic2any`（或 Capacitor 原生图片转换） | 解决 iPhone 相册原始 `HEIC` 格式在部分安卓/Web 环境无法直接画布解码的问题 |

### 3.2 服务端、认证与存储技术栈（二选一）

#### 方案 A：独立开发者极速上线栈（海外 / 免运维首选）
- **认证与数据库**：**Supabase**（托管 PostgreSQL + Supabase Auth）。内置邮箱验证码、密码、Apple / Google 登录，通过 PostgreSQL **RLS（Row Level Security）** 一行策略锁死「用户只能读写自己的相册与照片」，省去 70% 后端样板代码。
- **私有图片存储**：**Cloudflare R2**（兼容 S3 协议，**免公网下行流量费**，非常适合图片密集型相册应用）+ Cloudflare Worker 签名网关。

#### 方案 B：国内合规自建全栈（面向国内备案与自主服务器演进）
- **后端框架**：**Node.js 22 LTS + TypeScript + Hono（或 Fastify）**。轻量高性能，与项目现有 Node 技术栈一脉相承，可平滑部署在现有阿里云服务器。
- **ORM 与数据库**：**PostgreSQL 16 + Drizzle ORM**（初期单机低内存服务器亦可用 **SQLite + WAL 模式 + Litestream 实时备份到 OSS**，承载万级用户绰绰有余）。
- **认证方案**：**Better Auth** 或 **JWT（15 分钟短期 Access Token + 30 天轮转 Refresh Token）+ Argon2id 密码哈希** + 阿里云邮件推送 / 短信验证码服务 + Sign in with Apple。
- **私有图片存储**：**阿里云 OSS（私有读写 Bucket）+ STS 临时授权直传 + OSS 图片处理（按需裁剪/水印）+ 阿里云内容安全（绿网）**。

### 3.3 本地开发环境准备清单
- **基础工具**：Node.js 22+、Git、VS Code。
- **Android 打包环境**（Windows / macOS 均可）：Android Studio、JDK 17/21、Android SDK（API 34+）与真机 USB 调试。
- **iOS 打包环境**（上架 App Store 必需）：一台 macOS 设备（Mac mini / MacBook，或使用 GitHub Actions / Codemagic 云端 Mac 构建）+ Xcode 16+ + Apple Developer 账号（$99/年）。

---

## 四、核心数据表模型演进设计（从单 JSON 到多租户关系表）

保留现有 `DATA_AND_API.md` 的全部业务字段（包括精装毛玻璃配色 `coverStyle`、胶片暗盒 `film`、照片多相册共享引用等），拆分为 5 张核心表：

1. **`users`（用户表）**
   - `id` (UUID PK), `email` (Unique), `phone` (Unique Nullable), `password_hash`, `apple_sub`
   - `display_name`（对应原 `artist` / `about.name`）, `avatar_key`, `about_json`（保存个人关于页标题、正文、最多 3 张配图与 20 个自定义文本框）
   - `gallery_config_json`（对应原 `archive.gallery` 首图与瀑布流顺序）
   - `storage_used_bytes`, `storage_quota_bytes`（默认如 `2GB` 免费额度）, `created_at`
2. **`collections`（用户自定义分类表）**
   - `id` (UUID PK), `user_id` (FK → `users.id` ON DELETE CASCADE), `title`, `sort_order`
   - *注：新用户注册成功时自动初始化「胶片film」「胶片模拟」「暂未分类」三条默认分类。*
3. **`albums`（相册表）**
   - `id` (UUID PK), `user_id` (FK → `users.id` INDEX), `collection_id` (FK → `collections.id`)
   - `title`, `english`, `description`, `album_date` (`YYYY-MM-DD`), `album_month` (`1..12`), `tags` (`text[]`)
   - `cover_photo_id` (UUID Nullable), `folded` (`boolean`), `starred` (`boolean`)
   - `visibility` (`'private'` 默认私有 | `'password'` 口令分享 | `'public'` 公开展示 — 升级替代原单一 `hidden` 字段), `share_token_hash`
   - `film_config` (`jsonb`: `{ type, iso, color, band }`), `cover_style` (`jsonb`: `{ colors, seed }`), `created_at`, `updated_at`
4. **`photos`（照片资产表）**
   - `id` (UUID PK), `user_id` (FK → `users.id` INDEX)
   - `storage_key`（原比例 2000px WebP 对象键）, `thumb_key`（400px 列表缩略图对象键）, `byte_size`, `sha256`（同用户秒传去重）
   - `width`, `height`, `title`, `alt`, `photo_date`, `location`, `description`, `note`
   - `tags` (`text[]`), `exif_json` (`jsonb`: `{ exposure, iso, aperture, focalLength, camera, lens, date }`), `created_at`
5. **`album_photos`（相册—照片有序关联表）**
   - `album_id` (FK → `albums.id` ON DELETE CASCADE), `photo_id` (FK → `photos.id` ON DELETE CASCADE), `position` (`integer`)
   - `PRIMARY KEY (album_id, photo_id)`

---

## 五、分阶段推进步骤（6 阶段执行路线图）

### 第一阶段：前端工程化与 App 容器适配基建（第 1–1.5 周）
- **目标**：在不改变现有视觉体验的前提下，让项目跑进手机原生壳内。
- **关键动作**：
  1. 引入 `package.json` 与 **Vite**，配置构建脚本输出标准 `dist/`，保持现有 6 套浏览器回归测试核心流程通过。
  2. 初始化 **Capacitor**（`npx cap init`），生成 `android/` 与 `ios/` 原生工程目录。
  3. **移动端原生体验补齐**：
     - 在 `styles.css` / `photo-viewer.css` 中接入 `viewport-fit=cover` 与 `env(safe-area-inset-top/bottom)`，避开手机灵动岛、状态栏与底部手势横条。
     - 监听 `@capacitor/app` 的 `backButton` 事件：当照片详情 `<dialog>` 打开时按返回键关闭详情、在相册内返回书架，防止误触直接退出 App。
     - 接入 `heic2any` 或原生选图转码，确保 iPhone 拍摄的 Live Photo 静态帧与 HEIC 原图顺畅走通 EXIF 提取 + WebP 压缩。
     - 在拍立得按下快门、胶片抽出到位、拖拽换位成功三个节点加入轻量触觉反馈（`Haptics.impact`）。
- **里程碑产物**：可在真机安装运行、完整体验本地私人相册制作的单机版 App 原型。

### 第二阶段：多租户后端与登录认证体系搭建（第 2–3 周）
- **目标**：建立安全可靠的用户账户与数据隔离底座。
- **关键动作**：
  1. 搭建后端工程与 PostgreSQL 数据库，落地上述 5 张核心表与迁移脚本，配置新用户注册自动初始化默认分类触发器。
  2. 实现身份认证接口：注册、邮箱/手机验证码登录、密码登录、Refresh Token 自动无感续期、登出吊销，以及 **Sign in with Apple** 与 **永久注销账号（级联清除数据库记录与对象存储文件）**。
  3. 编写多租户权限中间件与单元测试：验证用户 A 携带自己的 Token 绝对无法读取、修改或删除用户 B 的任何相册与照片。
- **里程碑产物**：通过自动化接口测试的 Auth + 多租户核心 API 服务。

### 第三阶段：私有对象存储直传与增量同步改造（第 3.5–5 周）
- **目标**：替换原有的 `archive-store.js` 全量覆写模式，实现快、稳、私密的云端图片与相册同步。
- **关键动作**：
  1. 开通私有对象存储 Bucket，实现后端 `POST /api/v1/uploads/presign`（校验用户剩余容量配额 → 返回预签名上传地址）与私有图片批量签名下发机制。
  2. 升级端侧压缩器：上传前同步产出 `400px` 缩略图与 `2000px` 主图，直传对象存储后回调后端写入 `photos` 与 `album_photos` 表。
  3. 重写前端数据层 `archive-store.js` 为支持多账户的增量数据层：
     - 细粒度接口化：新建/改名相册、更新封面毛玻璃配色、拖拽重排顺序、照片关键词 600ms 防抖保存均改为轻量单接口请求（几百字节），告别整站快照重传。
     - 本地缓存升级为 `xiaozhi-cache-${userId}` IndexedDB，支持冷启动离线秒开看图，切账号或登出时严格隔离并清理缓存。
- **里程碑产物**：支持多账号同时登录、各自独立批量传图并跨设备实时同步的联调版本。

### 第四阶段：App 账户界面与私密分享闭环（第 5.5–6.5 周）
- **目标**：补齐面向终端用户的账户交互闭环，统一延续项目极简出版物美学。
- **关键动作**：
  1. 设计并实现与现有 `--paper` / `--serif` 纸质暗房风格一致的**未登录欢迎页 / 登录注册抽屉**（保留一套只读精选示例画册供新用户免登录体验质感，点击「制作我的相册」引导登录）。
  2. 新增**「我的 / 账户设置」面板**：修改昵称与社交链接、查看已用云存储空间进度条、切换日/夜默认外观、一键导出个人影像数据包、退出登录与注销账户。
  3. **私密属性与可选分享（点睛功能）**：所有用户上传相册默认**「锁头 · 仅自己可见」**；用户可自主为单本相册开启「生成私密访问链接（可设访问口令与有效期）」，让亲友在微信/浏览器中免装 App 也能翻阅这本 3D 精装画册或拉出这卷 35mm 胶片。
- **里程碑产物**：UI 风格浑然一体、功能闭环的多用户私人相册 App 候选版（RC）。

### 第五阶段：真机打磨、性能压测与离线容错（第 7 周）
- **目标**：消除 Web 套壳感，达到原生精品 App 流畅度。
- **关键动作**：
  1. 定制高精度 App 图标、日/夜双色启动屏（Splash Screen），实现状态栏文字明暗随三段模式切换器同步过渡。
  2. 移除个人站时期的「全局禁长按菜单」对本人的限制调整为：本人登录态支持一键「保存高清图回系统相册」，他人浏览分享页时保留防盗图保护。
  3. 极端场景压测：模拟弱网中断恢复上传、单账号 50 本相册 / 1,000 张照片下的书架滑动帧率与内存水位测试。

### 第六阶段：安全加固、内测与双端应用商店发布（第 8–9 周）
- **目标**：正式合规上线。
- **关键动作**：
  1. 配置生产环境 HTTPS、接口频率限制（Rate Limiting，防暴力撞库与恶意刷存储）、数据库每日自动加密备份与对象存储图片安全审查。
  2. 上线《用户服务协议》与《个人信息保护隐私政策》独立页面，完成首次启动隐私合规确认。
  3. 通过 **Apple TestFlight** 与 **Android APK / Google Play Internal Testing** 开展 20–50 人小规模摄影爱好者种子内测，收集机型兼容反馈后正式提审上架。

---

## 六、立即可执行的下一步（First Step 建议）

在正式写第一行多用户代码前，建议先做 **2 个关键拍板决策**：
1. **运营地域决策**：首发主要面向**国内应用商店**（选「方案 B：Node + PostgreSQL + 阿里云 OSS」，同步启动域名与 ICP 备案，因备案需 7–20 个工作日，宜最先发起），还是面向 **App Store 海外区 / Google Play / TestFlight 独立分发**（选「方案 A：Supabase + Cloudflare R2」，最快 4–6 周即可上线）？
2. **产品边界决策**：首版（MVP）是做**纯粹的个人私密相册工具**（审核最轻、开发最快），还是同步开放**个人公开作品集主页（`/@username`）与单本相册私密分享链接**（推荐保留「单册口令链接分享」，工作量仅增 2 天但传播力极强，且不涉及公共信息流社区监管）？
