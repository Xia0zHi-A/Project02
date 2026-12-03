# Bug Tracker

## 状态定义
- Open：待处理
- Investigating：正在调查
- Fixed：已修复，尚待验证
- Verified：已验证
- Won't Fix：决定不修复
- Deferred：暂缓处理

## Bug 列表

| ID | 标题 | 严重程度 | 状态 | 发现日期 |
|---|---|---|---|---|
| BUG-001 | album.cover 照片 ID 不存在时运行时报错 | Low | Fixed | 2026-11 |
| BUG-002 | 图片加载失败无自定义错误处理 | Low | Open | 2026-11 |
| BUG-003 | 跳至内容触发相册首页路由 | Medium | Fixed | 2026-11-12 |
| BUG-004 | 畸形 Hash 百分号编码导致 URIError 白屏 | Medium | Verified | 2026-11-30 |
| BUG-005 | store.pending 死代码与在线断网保存文档口径不一致 | Medium | Verified | 2026-11-30 |

---

### BUG-001：album.cover 照片 ID 不存在时运行时报错

**状态**
Fixed — `album-books.js` `coverFor()` 现支持 `null` 或失效封面 ID，优先回退册内首张照片，空相册显示 `NO PHOTOGRAPHS` 占位。

**严重程度**
Low — 仅在数据配置错误时触发，正常使用不受影响

**发现环境**
- 代码审查发现，未在浏览器中实际复现

**问题描述**
`albumCard()` 中执行 `photoMap.get(album.cover)` 时，若 `album.cover` 对应的 ID 不在 `photos` 中，返回 `undefined`。
随后访问 `cover.src` 会抛出 `TypeError: Cannot read properties of undefined`，导致页面渲染中断。

**预期行为**
`album.cover` ID 无效时，应跳过该相册渲染或显示占位图，而不是崩溃。

**复现步骤**
1. 在 `data.js` 的某个 album 中，将 `cover` 改为一个不存在的 photo ID（如 `'nonexistent'`）。
2. 刷新页面，查看控制台。

**复现概率**
每次（前提是数据配置错误）

**初步原因**
`albumCard()` 未对 `photoMap.get(album.cover)` 的返回值做 null 检查。

**相关文件**
- `script.js` `albumCard()` 函数

**修复方案**
在 `albumCard()` 中添加 `if (!cover) return ''` 或回退到占位图。

---

### BUG-002：图片加载失败无自定义错误处理

**状态**
Open

**严重程度**
Low — 图片文件缺失时显示浏览器默认破损图标，不影响其他功能

**发现环境**
- 代码审查发现

**问题描述**
`<img>` 元素无 `onerror` 处理。若 `assets/photos/` 中照片文件缺失，显示破损图标，
对于追求精致视觉的相册网站而言体验较差。

**预期行为**
图片加载失败时，显示背景色占位或提示文字，而不是破损图标。

**复现步骤**
1. 删除或重命名 `assets/photos/city-01.jpg`。
2. 刷新页面，查看相册列表封面。

**复现概率**
每次（前提是文件缺失）

**初步原因**
`album-books.js`、`script.js`（画册）、`photo-gallery.js` 等生成的缩略图 `<img>` 标签未添加统一破损占位回退（注：`photo-viewer.js` 已监听详情大图 `error` 事件并将 `analysisReady` 标为 `unavailable`）。

**相关文件**
- `album-books.js`, `photo-gallery.js`, `film-roll.js`, `script.js`

**修复方案**
在生成的 `<img>` 标签中添加 `onerror` 处理，或通过 JS 委托事件监听 `[data-view]` 内的图片错误。

---

### BUG-003：跳至内容触发相册首页路由

**状态**
Fixed — 已通过模拟 DOM 回归验证，真实浏览器的滚动与键盘体验待验证。

**问题描述**
在照片、关于或相册详情页激活「跳至内容」，默认锚点更新将 Hash 改为 `#main`，路由回退为相册首页。

**修复方案**
在 `script.js` 拦截该链接的默认导航，直接聚焦并滚动到 `main#main`；`index.html` 为主内容添加 `tabindex="-1"`。当前路由、渲染内容及筛选状态保持不变。

**验证步骤**
分别从 `#albums`、`#photos`、`#about`、`#album/city` 激活链接，检查 Hash 与页面内容保持不变、焦点移动到主内容。

---

### BUG-004：畸形 Hash 百分号编码导致 URIError 白屏

**状态**
Verified — 已通过 `tests/photo-detail.browser.cjs` 无头 Edge 回归验证。

**严重程度**
Medium — 访问含非法百分号编码的链接时首次加载直接白屏

**问题描述**
`script.js` 中 `pageKey()` 与照片路由 `#photo/...` 直接调用 `decodeURIComponent()` 且无 `try/catch`。访问 `#album/%E0` 或 `#photo/%` 会抛出未捕获 `URIError`，导致初始渲染中断。

**修复方案**
在 `script.js` 中引入 `safeDecode()` 捕获解码异常；畸形 `#album/` 回退替换为 `#albums`，畸形或不存在的 `#photo/` 关闭详情（若已打开）并回退替换为所属相册或 `#photos`。

---

### BUG-005：store.pending 死代码与在线断网保存文档口径不一致

**状态**
Verified — 已通过 `tests/online-edit.browser.cjs` 与 `tests/month-guide.browser.cjs` 无头 Edge 回归验证。

**严重程度**
Medium — 代码实际采用失败报错保留表单，但残留未置真的 `store.pending` 及过时的离线兜底文档

**问题描述**
`archive-store.js` 的 `commit()` 在在线模式下失败时直接抛错，从未将 `store.pending` 设为 `true`，导致 `editor.js` 中的离线提示永远不会出现；`reachable()` 内非 404/405 的 HTTP 错误也会被 `catch` 吞掉。

**修复方案**
按 `deploy/README.md` 既有设计，移除 `store.pending`、未使用的 `marked()` 及 `editor.js` 中的离线后缀提示；修正 `reachable()` 的错误处理并兼容 `file://` 协议；同步更新 `DATA_AND_API.md`、`CHANGELOG.md` 与 `tests/online-edit.browser.cjs`。
