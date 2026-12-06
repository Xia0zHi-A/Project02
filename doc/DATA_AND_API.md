# Data and API

## 1. 当前数据架构概览
- **权威内存模型**：运行时挂载于 `window.ARCHIVE`，所有视图渲染函数只读消费该对象；所有数据写操作统一经 `window.archiveStore.commit()` 校验落盘后再原地更新内存数组引用并触发重绘。
- **双模持久化策略**：
  1. **纯静态 / 本地模式**（`file://` 打开，或静态托管下 `/api/health` 返回 `404`/`405`）：以 `data.js` 为初始种子，变更保存至浏览器 IndexedDB（数据库 `xiaozhi-editor` v1，Object Store `archive`，键 `current`）。
  2. **线上同步模式**（部署 `deploy/api.cjs` 并由 Nginx 反代 `/api/`）：首屏先读取本机 IndexedDB 秒开，同时拉取 `GET /api/archive` 覆盖内存；保存时先通过 `POST /api/upload` 将新增图片二进制落盘至 `/var/lib/xiaozhi/uploads/`，再通过 `PUT /api/archive` 原子更新 `/var/lib/xiaozhi/archive.json` 并同步回写本机 IndexedDB 缓存。
- **同构校验契约**：前端 `archive-store.js` 与服务端 `deploy/api.cjs` 维护完全一致的 `validate(value)` 规则，任何一端校验不通过均拒绝写入。

---

## 2. 存档快照结构（Archive Snapshot `version: 1`）

完整快照顶层结构如下：
```json
{
  "version": 1,
  "about": { ... },
  "collections": [ ... ],
  "photos": [ ... ],
  "albums": [ ... ],
  "gallery": { "hero": "away-02", "order": [ ... ] }
}
```

### 2.1 Entity: `Collection`（分类）
| 字段 | 类型 | 必填 | 约束与说明 |
|---|---|---|---|
| `id` | `string` | 是 | 全局唯一分类键，禁止为 `'all'`（内置默认：`city` / `away` / `quiet`，新建分类用 `collection-<32hex>`） |
| `title` | `string` | 是 | 非空分类显示名（最长 40 字符，同快照内不可重名；含 `film` 字样如 `胶片film` 时触发胶片暗盒装帧） |

*约束*：`collections` 数组至少保留 1 个分类。

### 2.2 Entity: `Photo`（照片）
| 字段 | 类型 | 必填 | 约束与说明 |
|---|---|---|---|
| `id` | `string` | 是 | 全局唯一标识（示例图如 `city-01`，编辑器导入为 `photo-<32hex>`） |
| `src` | `string` | 是 | 必须匹配白名单正则 `/^(assets\/photos\/\|uploads\/\|data:image\/(jpeg\|png\|webp);base64,)/` |
| `title` | `string` | 是 | 照片标题（本地导入默认取去扩展名文件名） |
| `alt` | `string` | 是 | 无障碍替代文本 |
| `collection` | `string` | 是 | 所属分类 ID |
| `tags` | `string[]` | 否 | 照片自身关键词列表；详情页编辑自动保存，筛选时与所属公开相册的 `tags` 自动合并去重 |
| `width` / `height` | `number` | 否 | 导入重编码后的像素宽高，供画册等高齐边与瀑布流在图片加载前零抖动预排版 |
| `date` | `string` | 否 | 拍摄日期 `YYYY-MM-DD`（导入时优先从原图 EXIF 提取；详情页缺省时回退所属相册 `date`） |
| `location` | `string` | 否 | 拍摄地点 |
| `description` | `string` | 否 | 详情页描述（缺省时回退 `note`） |
| `note` | `string` | 否 | 系列备注说明 |
| `exif` | `object` | 否 | 拍摄元数据对象：`exposure`（快门秒数 `>0`）、`iso`（正数）、`aperture`（光圈值 `>0`）、`focalLength`（焦距 mm `>0`）、`camera`（`string`）、`lens`（`string`）、`date`（`YYYY-MM-DD`） |

*上限与清理*：服务端限制单快照最多 `10000` 张照片；线上 `PUT /api/archive` 保存时会自动剔除未被任何现存 `albums[].photos` 引用的孤儿照片。

### 2.3 Entity: `Album`（相册）
| 字段 | 类型 | 必填 | 约束与说明 |
|---|---|---|---|
| `id` | `string` | 是 | 全局唯一标识，用于 `#album/{id}` 路由 |
| `title` | `string` | 是 | 非空相册标题（最长 100 字符） |
| `english` | `string` | 否 | 封面左下装饰英文副标（缺省显示 `PHOTO ARCHIVE`） |
| `collection` | `string` | 是 | 必须存在于 `collections[].id` 中 |
| `photos` | `string[]` | 是 | 有序照片 ID 数组，每个 ID 必须存在于 `photos` 中 |
| `cover` | `string \| null` | 否 | 指定封面照片 ID；空册为 `null`，若所指照片被移除自动回退首张 `photos[0]` |
| `date` | `string` | 否 | 合法公历日期 `YYYY-MM-DD`（前端限定 `1900–2200` 年），存在时 `month` 必须等于对应月份 |
| `month` | `number` | 否 | `1–12`，供首页按月书架分组与左侧月引导栏定位 |
| `description` | `string` | 否 | 相册简介（最长 2000 字符） |
| `tags` | `string[]` | 否 | 相册级关键词数组 |
| `folded` | `boolean` | 否 | 主页精装书默认折叠（`true` 仅露书脊）或常开（`false` 展开封面）；未设置时按同月非精选相册总数 `<3` 展开、`>=3` 折叠 |
| `starred` | `boolean` | 否 | 是否星标相册（留在原月份书架；精装书配烫金书脊标题与封面右下角圆润五角星印章，胶片暗盒配金色标题与右下星章） |
| `curated` | `boolean` | 否 | 是否加入「精选相册」（全站快照校验上限最多 `6` 本；置顶于「全部相册」顶部杂志封面展区并收录进系统锁死分类 `__curated__`，与 `starred` 完全独立） |
| `curatedOrder` | `number` | 否 | 精选相册槽位排序整数（`0..99`），决定其在 `1–6` 号杂志封面风格槽位中的排列顺序 |
| `hidden` | `boolean` | 否 | 是否隐藏相册（访客浏览模式下隐藏本相册及仅归属本相册的照片，编辑模式半透明可见） |
| `defaultView` | `string` | 否 | 从主页进入该相册时的默认展示形式：`'sheet'`（图片平铺，缺省值）或 `'corridor'`（艺术走廊） |
| `artBook` | `object` | 否 | 艺术走廊策展配置：`{ mode: 'corridor', length: 1.5..24, bg?: '#rrggbb', bgZones?: { id, x, w, color }[<=24], hiddenMeta?: ('title'\|'desc'\|'count'\|'date')[], items: ({ id, type: 'photo', photoId, x, y, w, h, z? } \| { id, type: 'text', text, metaKey?, fontSize?, align?, color?, x, y, w, h, z? })[<=180] }` |
| `film` | `object` | 否 | 胶片分类专属配置：`{ type: 'color'\|'bw'\|'slide'\|'cine', iso: 1..6400, color?: '#rrggbb', band?: '#rrggbb' }` |
| `coverStyle` | `object` | 否 | 非胶片精装书封面毛玻璃配置：`{ none?: boolean, colors?: string[1..3]('#rrggbb'), seed?: integer(1..2147483647) }`（`none: true` 时为无色晕纯白硬壳） |
| `featured` / `test` | `boolean` | 否 | 兼容初始示例数据与 14 本月份测试空册的辅助标记 |

### 2.4 Entity: `About`（关于页）与 `Gallery`（照片页排序）
- **`about`**：
  - 基础必填字符串字段：`name`、`heading`、`body`、`image`（合法图片路径）、`imageAlt`、`signature`、`note`。
  - `images`（可选，`1–3` 项数组）：`{ src: string, alt?: string }[]`，保存时 `images[0]` 自动同步回 `about.image` 以保持旧版兼容。
  - `blocks`（可选，`0–20` 项数组）：自定义文本框 `{ id: string, title?: string, text: string, position: 'before-heading' \| 'after-body' \| 'after-gallery' \| 'after-signature', align?: 'left' \| 'center' \| 'right' }`。
- **`gallery`**（可选）：
  - `{ hero: string | null, order: string[] }`，记录 `#photos` 画廊第一张跨列大图与瀑布流自定义顺序；未持久化前默认读取 `gallery-data.js` 中的 `window.PHOTO_GALLERY`。

### 2.5 浏览器 `localStorage` 键值表
| 键名 | 用途 |
|---|---|
| `xiaozhi-theme` | 记忆浏览外观偏好（`'day'` / `'night'`） |
| `xiaozhi-gallery-size` | 记忆照片页列宽档位（`'S'` / `'M'` / `'L'`） |
| `xiaozhi-token` | 缓存线上编辑口令（401 失效时自动清除并重新弹窗询问） |
| `xiaozhi.coverSamples.v1` | 跨刷新持久化单张封面图提取的 RGB 均值与 3 代表色缓存（上限 250 条，二次进入首页零图片请求瞬时上色） |

---

## 3. 客户端图片处理与上传流水线
1. **导入前 EXIF 提取**：在浏览器读取本地文件 `ArrayBuffer` 阶段先由 `photo-exif.js` 提取相机、镜头、曝光四参数与原始拍摄日期（避免后续 Canvas 重编码抹除元数据）。
2. **自适应重编码压缩（`editor.js` `encodePhotoFile`）**：
   - 支持 JPG / PNG / WebP / JFIF，单张源文件上限 `60MB`。
   - 长边等比缩放至不超过 `2000px`，优先编码为 `image/webp`（质量 `0.84`；若体积 `> 2.2MB` 降档至 `0.76`，`> 3.5MB` 降档至 `0.66`；环境不支持 WebP 时回退 `image/jpeg` `0.86`）。
3. **线上分图直传（`archive-store.js` `offloadImages`）**：
   - 扫描待提交快照中所有 `data:image/*`（包含相册新增图与关于页新增配图），**按序逐张**上传（避免小带宽服务器并发拥塞）。
   - 默认解码为原始二进制 `Blob` 以对应 `Content-Type`（`image/webp` 等）经 XHR 发送至 `POST /api/upload`，实时回传字节进度驱动 `.editor-progress` 进度条；若遇旧版仅支持 JSON 的服务端返回 `400`，自动无感回退 JSON Base64 格式重传。
   - 单张超时 `45s`，网络异常或 `408/429/500/502/503/504` 自动按 `1s → 2.5s → 5s` 退避重试最多 3 次；每张上传成功后立即替换草稿内存 URL 并记入 `uploadedCache`，若后续某张失败，用户再次点击保存会直接跳过已上传成功的照片实现断点续传。

---

## 4. 线上 API 接口规范（`deploy/api.cjs`）

默认监听 `127.0.0.1:8787`，外网通过 Nginx `/api/` 反向代理访问，上传图片由 Nginx `location ^~ /uploads/` 直接映射 `/var/lib/xiaozhi/uploads/` 静态输出（缓存 365 天）。

| 方法 | 路径 | 鉴权头 | 请求体 / 限制 | 响应与行为说明 |
|---|---|---|---|---|
| `GET` | `/api/health` | 无 | 无 | `200 { "ok": true }`，前端据此探测线上接口是否可用 |
| `GET` / `HEAD` | `/api/archive` | 无 | 无 | 已有线上存档返回 `200` 快照 JSON；首次尚未保存过返回 `204 No Content` |
| `POST` | `/api/upload` | `Authorization: Bearer <TOKEN>` | 原始图片二进制（`image/jpeg\|png\|webp`）或 `{ "src": "data:image/..." }`；单图上限 `20MB`（`MAX_IMAGE_BYTES`） | 校验二进制文件头魔数（JPEG `FFD8` / PNG `89504E47` / WebP `RIFF..WEBP`），按内容计算 SHA-256 前 20 位生成幂等文件名，临时文件原子 `rename` 落盘，返回 `200 { "src": "uploads/<hash>.<ext>" }` |
| `PUT` / `POST` | `/api/archive` | `Authorization: Bearer <TOKEN>` | 完整快照 JSON；请求体上限 `30MB`（`MAX_BODY`，Nginx `client_max_body_size 30m`） | 口令定长比对 → `validate()` 全量结构校验 → 兜底将残余内联 Base64 图片落盘 → 过滤孤儿照片与失效画廊排序 → 轮转备份 `archive.json.1/.2/.3` → 临时文件原子替换 `archive.json` → 返回 `200` 归一化快照 |

### 状态码约定
- `200` / `204`：成功。
- `400`：JSON 解析失败、图像魔数不合法或数据模型结构校验未通过。
- `401`：缺失 `Authorization` 头或口令不匹配（服务端使用 `crypto.timingSafeEqual` 防时序攻击）。
- `404`：未知接口路径。
- `405`：HTTP 方法不允许。
- `413`：请求体超过 `30MB` 或单张图片超过 `20MB`（附 `Connection: close`）。
- `500`：服务端磁盘读写或权限异常。

---

## 5. 安全与运维边界
1. **口令与权限最小化**：`deploy/setup.sh` 首次部署通过 `/dev/urandom` 生成 24 位随机口令存入 `/etc/xiaozhi/api.env`（权限 `600`）；`xiaozhi-api.service` 以无登录权限的专用用户 `xiaozhi` 运行，启用 `NoNewPrivileges`、`ProtectSystem=full`、`ProtectHome=true`，仅放开 `/var/lib/xiaozhi` 读写。
2. **传输加密建议**：公网纯 HTTP 下传输 Bearer 口令存在明文窃听风险；未配置域名与 HTTPS 证书前，应按 `deploy/README.md` 指引通过本地 SSH 端口转发隧道执行线上编辑，生产长期运行建议配置 TLS 证书。
3. **向后兼容**：新增可选字段在 `validate()` 中均以 `field !== undefined` 条件校验，确保旧版本保存的 `archive.json` 与浏览器 IndexedDB 存档升级代码后无需迁移脚本即可直接读取。
