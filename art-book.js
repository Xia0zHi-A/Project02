(() => {
  'use strict';

  const DEFAULT_WALL_BG = '#ffffff';
  const DEFAULT_LENGTH = 4.6;
  const MIN_LENGTH = 2.4;
  const MAX_LENGTH = 18.0;
  const LENGTH_STEP = 1.6;
  const SNAP_THRESHOLD = 1.6;

  const WALL_BG_PRESETS = [
    { name: '展馆纯白', color: '#ffffff' },
    { name: '象牙白', color: '#faf9f6' },
    { name: '暖米纸', color: '#f2ede3' },
    { name: '浅灰雾', color: '#e6e7e9' },
    { name: '莫兰迪绿', color: '#dde3dc' },
    { name: '雾霭蓝', color: '#dde4ec' },
    { name: '樱雾粉', color: '#f3e6e8' },
    { name: '暖砂陶', color: '#e8ddd0' },
    { name: '亚麻褐', color: '#d7cfc2' },
    { name: '雾松灰', color: '#585f5b' },
    { name: '暗夜炭', color: '#242628' },
    { name: '曜石黑', color: '#141517' }
  ];

  const META_KEYS = ['title', 'desc', 'count', 'date'];
  const META_LABELS = {
    title: '相册标题',
    desc: '相册简介',
    count: '照片数量',
    date: '拍摄日期'
  };
  const META_FONT_BOUNDS = {
    title: { min: 1.8, max: 24 },
    desc: { min: 1.1, max: 14 },
    count: { min: 1.0, max: 12 },
    date: { min: 1.0, max: 12 },
    text: { min: 1.1, max: 18 }
  };
  const HEX_RE = /^#[0-9a-fA-F]{6}$/;

  const esc = v => String(v ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const round2 = v => Math.round(v * 100) / 100;
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const uid = (prefix = 'ab') => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  function isDarkHex(hex) {
    if (!HEX_RE.test(hex || '')) return false;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) < 126;
  }

  // ========================================================================
  // 1. 艺术走廊状态、图片预解码缓存与数据归一化（含旧书页数据无缝迁移）
  // ========================================================================
  let active = false;
  let currentAlbumId = null;
  let currentAlbum = null;
  let currentPhotoMap = null;
  let currentContainer = null;
  let editing = false;
  let dirty = false;
  let draftCorridor = null;
  let draftDefaultView = 'sheet';
  let selectedItemId = null;
  let selectedZoneId = null;
  let bgPopoverOpen = false;
  let bgScope = 'zone'; // 'zone' (局部展区选择性染色) | 'all' (整条走廊染色)
  let onOpenPhotoCb = null;
  let resizeCleanup = null;
  let keyCleanup = null;
  let activeDragCleanup = null;
  let enteringFade = false;
  let savedScrollRatio = 0;
  let scrubRaf = 0;
  let wheelRaf = 0;
  let wheelTarget = null;
  let wheelPos = 0;
  let wheelLastTs = 0;
  let modeTransitionTimer = 0;
  const decodedImageCache = new Map();

  function predecodeAlbumPhotos(album, photoMap) {
    if (!album || !photoMap) return;
    if (decodedImageCache.size > 160) decodedImageCache.clear();
    for (const pid of (album.photos || [])) {
      const p = photoMap.get(pid);
      if (!p?.src || decodedImageCache.has(p.src)) continue;
      const im = new Image();
      im.decoding = 'async';
      im.src = p.src;
      if (typeof im.decode === 'function') im.decode().catch(() => {});
      decodedImageCache.set(p.src, im);
    }
  }

  function metaTextOf(album, metaKey) {
    if (!album) return '';
    if (metaKey === 'title') return String(album.title || '未命名相册');
    if (metaKey === 'desc') {
      const raw = String(album.description || '').trim();
      return raw === '月引导栏空白测试相册' ? '' : raw;
    }
    if (metaKey === 'count') return `${album.photos?.length || 0} 张照片`;
    if (metaKey === 'date') {
      if (album.date) return String(album.date).replace(/-/g, '.');
      if (album.month) return `${album.month}月`;
      return '';
    }
    return '';
  }

  function defaultMetaBlueprint(album) {
    const hasDate = Boolean(metaTextOf(album, 'date'));
    const hasDesc = Boolean(metaTextOf(album, 'desc'));
    const list = [];
    if (hasDate) {
      list.push({ id: 'meta-date', type: 'text', metaKey: 'date', text: '', x: 10, y: 12, w: 30, h: 6, fontSize: 1.9, align: 'left', z: 4 });
    }
    list.push({
      id: 'meta-count',
      type: 'text',
      metaKey: 'count',
      text: '',
      x: hasDate ? 82 : 10,
      y: 12,
      w: 28,
      h: 6,
      fontSize: 1.9,
      align: hasDate ? 'right' : 'left',
      z: 4
    });
    list.push({
      id: 'meta-title',
      type: 'text',
      metaKey: 'title',
      text: '',
      x: 10,
      y: 38,
      w: 102,
      h: 15,
      fontSize: 6.4,
      align: 'left',
      z: 5
    });
    if (hasDesc) {
      list.push({
        id: 'meta-desc',
        type: 'text',
        metaKey: 'desc',
        text: '',
        x: 10,
        y: 58,
        w: 94,
        h: 22,
        fontSize: 2.35,
        align: 'left',
        z: 5
      });
    }
    return list;
  }

  function normalizeCorridor(album, photoMap) {
    const raw = album?.artBook;
    const validPhotos = new Set(album?.photos || []);
    let length = DEFAULT_LENGTH;
    let bg = DEFAULT_WALL_BG;
    const bgZones = [];
    const hiddenMeta = new Set();
    const items = [];

    if (raw && raw.mode === 'corridor') {
      length = round2(clamp(Number(raw.length) || DEFAULT_LENGTH, MIN_LENGTH, MAX_LENGTH));
      bg = HEX_RE.test(raw.bg) ? raw.bg.toLowerCase() : DEFAULT_WALL_BG;
      if (Array.isArray(raw.hiddenMeta)) {
        for (const k of raw.hiddenMeta) {
          if (META_KEYS.includes(k)) hiddenMeta.add(k);
        }
      }
      if (Array.isArray(raw.bgZones)) {
        for (const z of raw.bgZones.slice(0, 24)) {
          if (!z || typeof z !== 'object' || !z.id || !HEX_RE.test(z.color)) continue;
          const zx = round2(clamp(Number(z.x) || 0, 0, length * 100 - 10));
          const zw = round2(clamp(Number(z.w) || 80, 10, length * 100 - zx));
          bgZones.push({ id: String(z.id), x: zx, w: zw, color: z.color.toLowerCase() });
        }
      }
      const seenMeta = new Set();
      for (const it of (Array.isArray(raw.items) ? raw.items.slice(0, 180) : [])) {
        if (!it || typeof it !== 'object' || !it.id) continue;
        if (it.type === 'photo') {
          if (!validPhotos.has(it.photoId) || (photoMap && !photoMap.has(it.photoId))) continue;
          items.push({
            id: String(it.id),
            type: 'photo',
            photoId: String(it.photoId),
            x: round2(clamp(Number(it.x) || 0, -10, length * 100)),
            y: round2(clamp(Number(it.y) || 0, -10, 96)),
            w: round2(clamp(Number(it.w) || 44, 6, 360)),
            h: round2(clamp(Number(it.h) || 32, 6, 100)),
            z: Number.isInteger(it.z) ? it.z : items.length + 10
          });
        } else if (it.type === 'text') {
          const metaKey = META_KEYS.includes(it.metaKey) ? it.metaKey : undefined;
          if (metaKey) {
            if (seenMeta.has(metaKey) || hiddenMeta.has(metaKey)) continue;
            if (!metaTextOf(album, metaKey)) continue;
            seenMeta.add(metaKey);
          }
          const bounds = META_FONT_BOUNDS[metaKey || 'text'];
          items.push({
            id: String(it.id),
            type: 'text',
            ...(metaKey ? { metaKey } : {}),
            text: metaKey ? '' : String(it.text || '').slice(0, 2000),
            x: round2(clamp(Number(it.x) || 10, -10, length * 100)),
            y: round2(clamp(Number(it.y) || 10, -10, 96)),
            w: round2(clamp(Number(it.w) || 36, 8, 360)),
            h: round2(clamp(Number(it.h) || 12, 4, 100)),
            fontSize: round2(clamp(Number(it.fontSize) || 2.8, bounds.min, bounds.max)),
            align: ['left', 'center', 'right'].includes(it.align) ? it.align : 'left',
            color: HEX_RE.test(it.color) ? it.color.toLowerCase() : undefined,
            z: Number.isInteger(it.z) ? it.z : items.length + 10
          });
        }
      }
      // 补齐相册新出现的元信息（如后来补充了拍摄日期或简介）且未被用户删除的文本块
      for (const bp of defaultMetaBlueprint(album)) {
        if (!seenMeta.has(bp.metaKey) && !hiddenMeta.has(bp.metaKey)) {
          items.unshift(bp);
        }
      }
    } else if (raw && Array.isArray(raw.pages) && raw.pages.length) {
      // 兼容旧版书册结构，无损迁移为横向长白艺术走廊
      length = round2(clamp(Math.max(DEFAULT_LENGTH, raw.pages.length * 1.25), MIN_LENGTH, MAX_LENGTH));
      for (const bp of defaultMetaBlueprint(album)) items.push(bp);
      raw.pages.forEach((p, pageIdx) => {
        const offsetX = pageIdx * 118;
        if (HEX_RE.test(p?.bg) && p.bg.toLowerCase() !== '#faf9f6' && p.bg.toLowerCase() !== '#ffffff') {
          bgZones.push({ id: uid('az'), x: offsetX, w: 118, color: p.bg.toLowerCase() });
        }
        for (const it of (Array.isArray(p?.items) ? p.items : [])) {
          if (!it || typeof it !== 'object' || !it.id) continue;
          if (it.type === 'photo') {
            if (!validPhotos.has(it.photoId) || (photoMap && !photoMap.has(it.photoId))) continue;
            items.push({
              id: String(it.id),
              type: 'photo',
              photoId: String(it.photoId),
              x: round2(clamp(offsetX + (Number(it.x) || 0) * 1.1, 0, length * 100 - 10)),
              y: round2(clamp(Number(it.y) || 0, 0, 94)),
              w: round2(clamp((Number(it.w) || 40) * 1.05, 8, 240)),
              h: round2(clamp(Number(it.h) || 32, 8, 96)),
              z: Number.isInteger(it.z) ? it.z : items.length + 10
            });
          } else if (it.type === 'text') {
            items.push({
              id: String(it.id),
              type: 'text',
              text: String(it.text || '').slice(0, 2000),
              x: round2(clamp(offsetX + (Number(it.x) || 10) * 1.1, 0, length * 100 - 10)),
              y: round2(clamp(Number(it.y) || 10, 0, 94)),
              w: round2(clamp((Number(it.w) || 36) * 1.05, 10, 240)),
              h: round2(clamp(Number(it.h) || 14, 6, 90)),
              fontSize: round2(clamp(Number(it.fontSize) || 2.8, 1.1, 18)),
              align: ['left', 'center', 'right'].includes(it.align) ? it.align : 'left',
              color: HEX_RE.test(it.color) ? it.color.toLowerCase() : undefined,
              z: Number.isInteger(it.z) ? it.z : items.length + 10
            });
          }
        }
      });
    } else {
      for (const bp of defaultMetaBlueprint(album)) items.push(bp);
    }

    return {
      mode: 'corridor',
      length,
      bg,
      bgZones,
      hiddenMeta: [...hiddenMeta],
      items
    };
  }

  function serializeCorridor(corridor) {
    const length = round2(clamp(corridor.length || DEFAULT_LENGTH, MIN_LENGTH, MAX_LENGTH));
    const maxU = length * 100;
    const out = {
      mode: 'corridor',
      length,
      bg: HEX_RE.test(corridor.bg) ? corridor.bg.toLowerCase() : DEFAULT_WALL_BG,
      bgZones: (corridor.bgZones || []).slice(0, 24).map(z => ({
        id: String(z.id),
        x: round2(clamp(z.x, 0, maxU - 6)),
        w: round2(clamp(z.w, 6, maxU)),
        color: HEX_RE.test(z.color) ? z.color.toLowerCase() : DEFAULT_WALL_BG
      })),
      items: (corridor.items || []).slice(0, 180).map((it, idx) => {
        const base = {
          id: String(it.id),
          type: it.type,
          x: round2(clamp(it.x, -10, maxU)),
          y: round2(clamp(it.y, -10, 100)),
          w: round2(clamp(it.w, 4, 380)),
          h: round2(clamp(it.h, 3, 100)),
          z: idx + 1
        };
        if (it.type === 'photo') {
          base.photoId = String(it.photoId);
        } else {
          if (it.metaKey && META_KEYS.includes(it.metaKey)) base.metaKey = it.metaKey;
          base.text = it.metaKey ? '' : String(it.text || '').slice(0, 2000);
          const bounds = META_FONT_BOUNDS[it.metaKey || 'text'];
          base.fontSize = round2(clamp(it.fontSize || 2.8, bounds.min, bounds.max));
          base.align = ['left', 'center', 'right'].includes(it.align) ? it.align : 'left';
          if (HEX_RE.test(it.color)) base.color = it.color.toLowerCase();
        }
        return base;
      })
    };
    const hidden = [...new Set((corridor.hiddenMeta || []).filter(k => META_KEYS.includes(k)))];
    if (hidden.length) out.hiddenMeta = hidden;
    return out;
  }

  function bgColorAtX(x) {
    if (!draftCorridor) return DEFAULT_WALL_BG;
    const zones = draftCorridor.bgZones || [];
    for (let i = zones.length - 1; i >= 0; i--) {
      const z = zones[i];
      if (x >= z.x && x <= z.x + z.w) return z.color;
    }
    return draftCorridor.bg || DEFAULT_WALL_BG;
  }

  function isItemOnDark(item) {
    const cx = (Number(item.x) || 0) + (Number(item.w) || 0) / 2;
    return isDarkHex(bgColorAtX(cx));
  }

  // ========================================================================
  // 2. 顶栏艺术模式切换控制（与标准相册视图平滑切换、零布局抖动）
  // ========================================================================
  function syncToggleButton() {
    const btn = document.querySelector('[data-art-mode-toggle]');
    if (!btn) return;
    const onAlbum = document.body.classList.contains('album-detail-mode');
    btn.hidden = !onAlbum;
    btn.setAttribute('aria-pressed', String(active && onAlbum));
    btn.setAttribute('aria-label', active ? '退出艺术走廊' : '艺术走廊');
    const tip = btn.querySelector('.mode-tooltip');
    if (tip) tip.textContent = active ? '切换图片平铺' : '进入艺术走廊';
  }

  function setActive(next, { animate = false } = {}) {
    const target = Boolean(next);
    if (active === target) { syncToggleButton(); return; }
    // 进入艺术走廊前记录浏览器当前滚动条占位宽，用于 body.art-book-mode 补偿，防止顶栏 p3 UI 位移
    if (target) {
      const sbw = Math.max(0, window.innerWidth - document.documentElement.clientWidth);
      document.documentElement.style.setProperty('--art-scrollbar-w', `${sbw}px`);
    }
    if (animate && !reducedMotion()) {
      clearTimeout(modeTransitionTimer);
      document.body.classList.add('art-book-transitioning');
      void document.body.offsetWidth;
      modeTransitionTimer = setTimeout(() => {
        modeTransitionTimer = 0;
        document.body.classList.remove('art-book-transitioning');
      }, 460);
    } else {
      clearTimeout(modeTransitionTimer);
      modeTransitionTimer = 0;
      document.body.classList.remove('art-book-transitioning');
    }
    active = target;
    document.body.classList.toggle('art-book-mode', active);
    if (!active) {
      document.documentElement.style.removeProperty('--art-scrollbar-w');
    }
    syncToggleButton();
  }

  async function toggle() {
    if (!document.body.classList.contains('album-detail-mode')) return;
    if (active) {
      if (editing && dirty) {
        const saved = await save();
        if (!saved) return;
      }
      unmount({ resetActive: false });
      setActive(false, { animate: true });
      if (document.body.classList.contains('edit-mode')) {
        window.archiveUI?.refresh?.();
      } else {
        const photosEl = document.querySelector('.album-sheet-photos');
        if (photosEl) requestAnimationFrame(() => window.albumLayout?.layout?.(photosEl));
      }
      return;
    }
    if (document.body.classList.contains('edit-mode') && document.querySelector('[data-album-form]')) {
      enteringFade = true;
      setActive(true, { animate: true });
      window.archiveUI?.refresh?.();
      return;
    }
    enteringFade = true;
    setActive(true, { animate: true });
    window.archiveUI?.mountArtBook?.();
  }

  // ========================================================================
  // 3. 横向长白艺术展览走廊与编辑工具条渲染
  // ========================================================================
  function photoRatio(photo) {
    if (photo?.width && photo?.height) return clamp(photo.width / photo.height, 0.35, 3.2);
    const sz = photo && window.PHOTO_GALLERY?.sizes?.[photo.id];
    if (sz && sz[0] && sz[1]) return clamp(sz[0] / sz[1], 0.35, 3.2);
    return 4 / 3;
  }

  function usedPhotoIds() {
    const set = new Set();
    for (const it of (draftCorridor?.items || [])) {
      if (it.type === 'photo') set.add(it.photoId);
    }
    return set;
  }

  function hasRestorableMeta() {
    if (!draftCorridor || !currentAlbum) return false;
    return (draftCorridor.hiddenMeta || []).some(k => Boolean(metaTextOf(currentAlbum, k)));
  }

  function zoneHtml(zone) {
    const selected = editing && selectedZoneId === zone.id;
    const controls = editing
      ? `<span class="art-zone-handle is-left" data-art-zone-resize="left" data-art-zone-id="${esc(zone.id)}" role="button" tabindex="-1" aria-label="向左调整染色区宽度"></span>` +
        `<span class="art-zone-handle is-right" data-art-zone-resize="right" data-art-zone-id="${esc(zone.id)}" role="button" tabindex="-1" aria-label="向右调整染色区宽度"></span>` +
        `<button type="button" class="art-zone-delete" data-art-zone-delete="${esc(zone.id)}" aria-label="清除此染色区"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.2 4.2 11.8 11.8M11.8 4.2 4.2 11.8"/></svg></button>`
      : '';
    return `<div class="art-bg-zone${selected ? ' is-selected' : ''}" data-art-zone="${esc(zone.id)}" style="--zx:${zone.x};--zw:${zone.w};--zone-bg:${esc(zone.color)}">${controls}</div>`;
  }

  function itemHtml(item) {
    const selected = editing && selectedItemId === item.id;
    const barBelow = item.y < 14;
    const posStyle = `--x:${item.x};--y:${item.y};--w:${item.w};--h:${item.h};z-index:${item.z || 10};`;
    const delBtn = editing
      ? `<button type="button" class="art-item-delete" data-art-delete-item="${esc(item.id)}" aria-label="删除元素"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.2 4.2 11.8 11.8M11.8 4.2 4.2 11.8"/></svg></button>`
      : '';
    const resizeBtn = editing
      ? `<span class="art-item-resize" data-art-resize-item="${esc(item.id)}" role="button" tabindex="-1" aria-label="等比例缩放"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 9L9 3M6.5 9L9 6.5"/></svg></span>`
      : '';

    if (item.type === 'photo') {
      const photo = currentPhotoMap?.get(item.photoId);
      if (!photo) return '';
      return `<div class="art-item is-photo${selected ? ' is-selected' : ''}" data-art-item="${esc(item.id)}" data-art-item-type="photo" data-art-photo-id="${esc(item.photoId)}" style="${posStyle}">` +
        `<div class="art-item-photo-box"><img src="${esc(photo.src)}" alt="${esc(photo.alt || photo.title || '')}" draggable="false" loading="eager" decoding="sync"></div>` +
        `${delBtn}${resizeBtn}` +
      `</div>`;
    }

    const isMeta = Boolean(item.metaKey);
    const align = item.align || 'left';
    const onDark = isItemOnDark(item);
    const fontStyle = `--art-font:${item.fontSize || 2.8};--art-text-align:${align};${item.color ? `--art-text-color:${esc(item.color)};` : ''}`;
    const metaAttr = isMeta ? ` data-art-meta="${esc(item.metaKey)}"` : '';
    const roleTag = isMeta && editing
      ? `<span class="art-item-role-tag" aria-hidden="true">${esc(META_LABELS[item.metaKey] || '文本')}</span>`
      : '';
    const miniBar = editing
      ? `<div class="art-text-mini-bar" data-art-text-bar="${esc(item.id)}">` +
          `<button type="button" data-art-text-size="dec" aria-label="缩小字号">A-</button>` +
          `<button type="button" data-art-text-size="inc" aria-label="放大字号">A+</button>` +
          `<span class="art-mini-sep" aria-hidden="true"></span>` +
          `<button type="button" data-art-text-align="left" aria-pressed="${align === 'left'}">左</button>` +
          `<button type="button" data-art-text-align="center" aria-pressed="${align === 'center'}">中</button>` +
          `<button type="button" data-art-text-align="right" aria-pressed="${align === 'right'}">右</button>` +
          `<span class="art-mini-sep" aria-hidden="true"></span>` +
          `<button type="button" data-art-text-color="auto" aria-pressed="${!item.color}">自动</button>` +
          `<button type="button" data-art-text-color="#1d1e1c" aria-pressed="${item.color === '#1d1e1c'}">深</button>` +
          `<button type="button" data-art-text-color="#f4f3ef" aria-pressed="${item.color === '#f4f3ef'}">浅</button>` +
        `</div>`
      : '';

    let inner = '';
    if (isMeta) {
      const displayText = metaTextOf(currentAlbum, item.metaKey);
      if (!displayText) return '';
      const tag = item.metaKey === 'title' ? 'h2' : (item.metaKey === 'desc' ? 'p' : 'div');
      inner = `<${tag} class="art-item-text-view" data-art-meta-text="${esc(item.metaKey)}">${esc(displayText)}</${tag}>`;
    } else if (editing) {
      inner = `<textarea class="art-item-text-input" data-art-text-input="${esc(item.id)}" placeholder="点击输入文字…" aria-label="文本框内容" maxlength="2000">${esc(item.text || '')}</textarea>`;
    } else {
      inner = `<div class="art-item-text-view">${esc(item.text || '')}</div>`;
    }

    return `<div class="art-item is-text${isMeta ? ' is-meta' : ''}${onDark ? ' is-on-dark' : ''}${selected ? ' is-selected' : ''}${barBelow ? ' is-bar-below' : ''}" data-art-item="${esc(item.id)}" data-art-item-type="text"${metaAttr} style="${posStyle}${fontStyle}">` +
      `${roleTag}${miniBar}${inner}${delBtn}${resizeBtn}` +
    `</div>`;
  }

  function currentBgSwatchColor() {
    if (bgScope === 'zone' && selectedZoneId) {
      const z = draftCorridor?.bgZones?.find(x => x.id === selectedZoneId);
      if (z) return z.color;
    }
    return draftCorridor?.bg || DEFAULT_WALL_BG;
  }

  function editDockHtml() {
    if (!editing) return '';
    const used = usedPhotoIds();
    const albumPhotos = (currentAlbum.photos || []).map(id => currentPhotoMap.get(id)).filter(Boolean);
    const thumbs = albumPhotos.length
      ? albumPhotos.map(p => `<button type="button" class="art-strip-thumb${used.has(p.id) ? ' is-used' : ''}" data-art-strip-photo="${esc(p.id)}" aria-label="拖动照片至艺术走廊：${esc(p.title || p.id)}"><img src="${esc(p.src)}" alt="${esc(p.alt || p.title || '')}" draggable="false" loading="eager" decoding="sync"></button>`).join('')
      : `<span class="art-strip-empty">当前相册暂无照片，请先在标准相册编辑模式导入照片</span>`;

    const activeBg = currentBgSwatchColor();
    const swatches = WALL_BG_PRESETS.map(p =>
      `<button type="button" class="art-bg-chip" data-art-bg-chip="${esc(p.color)}" style="--chip-color:${esc(p.color)}" aria-label="墙面底色：${esc(p.name)}" title="${esc(p.name)}" aria-pressed="${activeBg.toLowerCase() === p.color.toLowerCase()}"></button>`
    ).join('');
    const hintText = bgScope === 'zone'
      ? (selectedZoneId ? '已选中局部染色区：点选色块改色，或拖动左右边界调整范围' : '点选色块将为当前视野段添加选择性染色展区，也可点选已有展区调整')
      : '点选色块将统一更改整条长白走廊的底层背景色';
    const hasZones = (draftCorridor?.bgZones?.length || 0) > 0;

    return `<div class="art-edit-dock" data-art-edit-dock>` +
      `<div class="art-photo-strip-wrap"><div class="art-photo-strip" data-art-photo-strip role="list" aria-label="相册全部照片，拖动至下方艺术走廊">${thumbs}</div></div>` +
      `<div class="art-tool-panel" data-art-tool-panel>` +
        `<button type="button" class="art-tool-btn" data-art-drag-text aria-label="拖动或点击添加文本框"><span class="art-tool-icon-t" aria-hidden="true">T</span><span>文本框</span></button>` +
        `<button type="button" class="art-tool-btn" data-art-bg-toggle aria-expanded="${bgPopoverOpen}" aria-label="选择性背景染色"><span class="art-tool-swatch" style="--tool-bg:${esc(activeBg)}" aria-hidden="true"></span><span>背景上色</span></button>` +
        `<div class="art-bg-popover" data-art-bg-popover${bgPopoverOpen ? '' : ' hidden'}>` +
          `<div class="art-bg-pop-head"><span>展墙背景染色</span><span class="art-bg-scope">` +
            `<button type="button" data-art-bg-scope="zone" aria-pressed="${bgScope === 'zone'}">局部展区</button>` +
            `<button type="button" data-art-bg-scope="all" aria-pressed="${bgScope === 'all'}">整条走廊</button>` +
          `</span></div>` +
          `<p class="art-bg-hint" data-art-bg-hint>${esc(hintText)}</p>` +
          `<div class="art-bg-swatches">${swatches}</div>` +
          `<label class="art-bg-custom"><span>自定义颜色</span><input type="color" data-art-bg-custom value="${esc(activeBg)}" aria-label="自定义走廊背景色"></label>` +
          `<div class="art-bg-actions" data-art-bg-actions${hasZones ? '' : ' hidden'}>` +
            `<button type="button" class="art-bg-action-btn" data-art-clear-zone${selectedZoneId ? '' : ' hidden'}>清除当前展区</button>` +
            `<button type="button" class="art-bg-action-btn" data-art-clear-all-zones>恢复纯白</button>` +
          `</div>` +
        `</div>` +
      `</div>` +
    `</div>`;
  }

  function renderWorkspace() {
    if (!currentContainer || !draftCorridor || !currentAlbum) return;
    stopWheelGlide();
    const prevViewport = currentContainer.querySelector('[data-art-corridor]');
    if (prevViewport) {
      const prevMax = Math.max(0, prevViewport.scrollWidth - prevViewport.clientWidth);
      savedScrollRatio = prevMax > 0 ? clamp(prevViewport.scrollLeft / prevMax, 0, 1) : 0;
    }

    const wallBg = draftCorridor.bg || DEFAULT_WALL_BG;
    const darkWall = isDarkHex(wallBg);
    const hasPhoto = draftCorridor.items.some(it => it.type === 'photo');
    const blankHint = editing && !hasPhoto
      ? `<div class="art-wall-blank-hint" data-art-blank-hint>从上方拖入照片、或拖动任意文本与右侧「文本框」自由布展</div>`
      : '';
    const zonesMarkup = (draftCorridor.bgZones || []).map(zoneHtml).join('');
    const itemsMarkup = (draftCorridor.items || []).map(itemHtml).join('');

    const editOps = editing
      ? `<div class="art-edit-ops" data-art-edit-ops>` +
          `<button type="button" class="art-page-op-btn" data-art-default-view aria-pressed="${draftDefaultView === 'corridor'}" title="切换从主页进入该相册时的默认呈现形式">${draftDefaultView === 'corridor' ? '主页默认：艺术走廊' : '主页默认：图片平铺'}</button>` +
          `<button type="button" class="art-page-op-btn" data-art-extend-wall${draftCorridor.length >= MAX_LENGTH ? ' disabled' : ''}>＋ 延展展墙</button>` +
          `<button type="button" class="art-page-op-btn" data-art-shrink-wall${draftCorridor.length <= MIN_LENGTH ? ' disabled' : ''}>缩短展墙</button>` +
          `<button type="button" class="art-page-op-btn" data-art-restore-meta${hasRestorableMeta() ? '' : ' hidden'}>恢复默认文字</button>` +
          `<button type="button" class="art-page-op-btn is-primary" data-art-save${dirty ? '' : ' disabled'}>${dirty ? '保存展览' : '已保存'}</button>` +
        `</div>`
      : '';

    const fadeCls = enteringFade && !reducedMotion() ? ' is-entering' : '';
    enteringFade = false;

    currentContainer.innerHTML =
      `<section class="art-book-workspace${editing ? ' is-editing' : ''}${fadeCls}" data-art-workspace>` +
        `${editDockHtml()}` +
        `<div class="art-corridor-stage" data-art-stage>` +
          `<div class="art-corridor-viewport" data-art-corridor>` +
            `<div class="art-corridor-wall${darkWall ? ' is-dark-wall' : ''}" data-art-wall style="--wall-length:${draftCorridor.length};--wall-bg:${esc(wallBg)}">` +
              `<div class="art-zone-layer" data-art-zone-layer>${zonesMarkup}</div>` +
              `<div class="art-wall-canvas" data-art-wall-canvas>` +
                `${blankHint}${itemsMarkup}` +
              `</div>` +
              `<div class="art-guide-layer" data-art-guides></div>` +
            `</div>` +
          `</div>` +
        `</div>` +
        `<div class="art-corridor-footer" data-art-footer>` +
          `<div class="art-scrubber" data-art-scrubber role="slider" tabindex="0" aria-label="艺术展览走廊浏览进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">` +
            `<span class="art-scrubber-track" data-art-scrubber-track aria-hidden="true">` +
              `<span class="art-scrubber-fill" data-art-scrubber-fill></span>` +
            `</span>` +
            `<span class="art-scrubber-thumb" data-art-scrubber-thumb aria-hidden="true"></span>` +
          `</div>` +
          `${editOps}` +
        `</div>` +
      `</section>`;

    if (fadeCls) {
      const wsEl = currentContainer.querySelector('[data-art-workspace]');
      setTimeout(() => wsEl?.classList.remove('is-entering'), 280);
    }

    const viewport = currentContainer.querySelector('[data-art-corridor]');
    if (viewport && savedScrollRatio > 0) {
      const maxS = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
      viewport.scrollLeft = savedScrollRatio * maxS;
    }

    bindWorkspaceEvents();
    syncScrubber();
    requestAnimationFrame(syncScrubber);
  }

  // ========================================================================
  // 4. 进度条双向联动与原地状态同步工具
  // ========================================================================
  function getWallMetrics() {
    const viewport = currentContainer?.querySelector('[data-art-corridor]');
    const wall = currentContainer?.querySelector('[data-art-wall]');
    if (!viewport || !wall) return null;
    const rect = wall.getBoundingClientRect();
    const u = Math.max(1, rect.height / 100);
    return { viewport, wall, rect, u, maxU: draftCorridor.length * 100 };
  }

  function syncScrubber() {
    if (!currentContainer) return;
    const viewport = currentContainer.querySelector('[data-art-corridor]');
    const scrubber = currentContainer.querySelector('[data-art-scrubber]');
    const track = currentContainer.querySelector('[data-art-scrubber-track]');
    const fill = currentContainer.querySelector('[data-art-scrubber-fill]');
    const thumb = currentContainer.querySelector('[data-art-scrubber-thumb]');
    if (!viewport || !scrubber || !track || !thumb) return;
    const maxScroll = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
    const ratio = maxScroll > 0 ? clamp(viewport.scrollLeft / maxScroll, 0, 1) : 0;
    savedScrollRatio = ratio;
    const trackW = track.getBoundingClientRect().width;
    thumb.style.setProperty('--scrub-x', `${(ratio * trackW).toFixed(2)}px`);
    if (fill) fill.style.transform = `scaleX(${ratio.toFixed(4)})`;
    scrubber.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
  }

  function scheduleSyncScrubber() {
    if (scrubRaf) return;
    scrubRaf = requestAnimationFrame(() => {
      scrubRaf = 0;
      syncScrubber();
    });
  }

  function stopWheelGlide() {
    if (wheelRaf) { cancelAnimationFrame(wheelRaf); wheelRaf = 0; }
    wheelTarget = null;
    wheelLastTs = 0;
  }

  function glideWheelBy(deltaPx) {
    const viewport = currentContainer?.querySelector('[data-art-corridor]');
    if (!viewport || !deltaPx) return;
    const maxScroll = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
    if (maxScroll <= 0) return;

    if (reducedMotion()) {
      stopWheelGlide();
      viewport.scrollLeft = clamp(viewport.scrollLeft + deltaPx, 0, maxScroll);
      syncScrubber();
      return;
    }

    if (wheelTarget === null) {
      wheelPos = viewport.scrollLeft;
      wheelTarget = wheelPos;
    }
    wheelTarget = clamp(wheelTarget + deltaPx, 0, maxScroll);

    if (wheelRaf) return;
    wheelLastTs = performance.now();
    const step = ts => {
      const vp = currentContainer?.querySelector('[data-art-corridor]');
      if (!vp || !vp.isConnected || wheelTarget === null) {
        stopWheelGlide();
        return;
      }
      const maxS = Math.max(0, vp.scrollWidth - vp.clientWidth);
      wheelTarget = clamp(wheelTarget, 0, maxS);
      const dt = Math.min(0.05, Math.max(0.004, (ts - wheelLastTs) / 1000));
      wheelLastTs = ts;
      const diff = wheelTarget - wheelPos;
      if (Math.abs(diff) < 0.35) {
        wheelPos = wheelTarget;
        vp.scrollLeft = wheelPos;
        syncScrubber();
        stopWheelGlide();
        return;
      }
      // 时间无关指数阻尼缓动：60Hz / 120Hz / 144Hz 屏幕均呈丝滑惯性横移，彻底告别逐格顿挫
      const alpha = 1 - Math.exp(-9.5 * dt);
      wheelPos += diff * alpha;
      vp.scrollLeft = wheelPos;
      syncScrubber();
      wheelRaf = requestAnimationFrame(step);
    };
    wheelRaf = requestAnimationFrame(step);
  }

  function scrollByRatio(ratio) {
    stopWheelGlide();
    const viewport = currentContainer?.querySelector('[data-art-corridor]');
    if (!viewport) return;
    const maxScroll = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
    viewport.scrollLeft = clamp(ratio, 0, 1) * maxScroll;
    syncScrubber();
  }

  function markDirty() {
    dirty = true;
    const saveBtn = currentContainer?.querySelector('[data-art-save]');
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = '保存展览'; }
  }

  function syncStripUsedDots() {
    const used = usedPhotoIds();
    currentContainer?.querySelectorAll('[data-art-strip-photo]').forEach(btn => {
      btn.classList.toggle('is-used', used.has(btn.dataset.artStripPhoto));
    });
  }

  function syncRestoreMetaBtn() {
    const btn = currentContainer?.querySelector('[data-art-restore-meta]');
    if (btn) btn.hidden = !hasRestorableMeta();
  }

  function syncWallLengthButtons() {
    const ext = currentContainer?.querySelector('[data-art-extend-wall]');
    const shr = currentContainer?.querySelector('[data-art-shrink-wall]');
    if (ext) ext.disabled = draftCorridor.length >= MAX_LENGTH;
    if (shr) shr.disabled = draftCorridor.length <= MIN_LENGTH;
  }

  function syncAllTextContrast() {
    if (!currentContainer || !draftCorridor) return;
    for (const item of draftCorridor.items) {
      if (item.type !== 'text') continue;
      const el = currentContainer.querySelector(`[data-art-item="${item.id}"]`);
      if (el) el.classList.toggle('is-on-dark', isItemOnDark(item));
    }
  }

  function syncBgControlUi() {
    if (!currentContainer || !draftCorridor) return;
    const color = currentBgSwatchColor();
    const sw = currentContainer.querySelector('.art-tool-swatch');
    if (sw) sw.style.setProperty('--tool-bg', color);
    const custom = currentContainer.querySelector('[data-art-bg-custom]');
    if (custom) custom.value = color;
    currentContainer.querySelectorAll('[data-art-bg-chip]').forEach(btn => {
      btn.setAttribute('aria-pressed', String(btn.dataset.artBgChip.toLowerCase() === color.toLowerCase()));
    });
    currentContainer.querySelectorAll('[data-art-bg-scope]').forEach(btn => {
      btn.setAttribute('aria-pressed', String(btn.dataset.artBgScope === bgScope));
    });
    const hint = currentContainer.querySelector('[data-art-bg-hint]');
    if (hint) {
      hint.textContent = bgScope === 'zone'
        ? (selectedZoneId ? '已选中局部染色区：点选色块改色，或拖动左右边界调整范围' : '点选色块将为当前视野段添加选择性染色展区，也可点选已有展区调整')
        : '点选色块将统一更改整条长白走廊的底层背景色';
    }
    const hasZones = (draftCorridor.bgZones?.length || 0) > 0;
    const actions = currentContainer.querySelector('[data-art-bg-actions]');
    if (actions) actions.hidden = !hasZones;
    const clearOne = currentContainer.querySelector('[data-art-clear-zone]');
    if (clearOne) clearOne.hidden = !selectedZoneId;
  }

  function clearSelections() {
    selectedItemId = null;
    selectedZoneId = null;
    currentContainer?.querySelectorAll('.art-item.is-selected').forEach(n => n.classList.remove('is-selected'));
    currentContainer?.querySelectorAll('.art-bg-zone.is-selected').forEach(n => n.classList.remove('is-selected'));
    syncBgControlUi();
  }

  function selectItem(itemId) {
    selectedItemId = itemId;
    selectedZoneId = null;
    currentContainer?.querySelectorAll('.art-bg-zone.is-selected').forEach(n => n.classList.remove('is-selected'));
    currentContainer?.querySelectorAll('.art-item').forEach(n => {
      n.classList.toggle('is-selected', n.dataset.artItem === itemId);
    });
    syncBgControlUi();
  }

  function selectZone(zoneId) {
    selectedZoneId = zoneId;
    selectedItemId = null;
    currentContainer?.querySelectorAll('.art-item.is-selected').forEach(n => n.classList.remove('is-selected'));
    currentContainer?.querySelectorAll('.art-bg-zone').forEach(n => {
      n.classList.toggle('is-selected', n.dataset.artZone === zoneId);
    });
    bgScope = 'zone';
    syncBgControlUi();
  }

  // ========================================================================
  // 5. 多元素智能磁吸对齐辅助线（照片与全部文本统一对齐）
  // ========================================================================
  function computeSnapping(excludeId, box, mode = 'move') {
    const others = (draftCorridor?.items || []).filter(it => {
      if (it.id === excludeId) return false;
      return Math.abs((it.x + it.w / 2) - (box.x + box.w / 2)) <= 260;
    });
    const vTargets = [];
    const hTargets = [{ pos: 50, from: Math.max(0, box.x - 40), to: Math.min(draftCorridor.length * 100, box.x + box.w + 40) }];

    for (const o of others) {
      vTargets.push(
        { pos: o.x, from: Math.min(o.y, box.y), to: Math.max(o.y + o.h, box.y + box.h) },
        { pos: o.x + o.w / 2, from: Math.min(o.y, box.y), to: Math.max(o.y + o.h, box.y + box.h) },
        { pos: o.x + o.w, from: Math.min(o.y, box.y), to: Math.max(o.y + o.h, box.y + box.h) }
      );
      hTargets.push(
        { pos: o.y, from: Math.min(o.x, box.x), to: Math.max(o.x + o.w, box.x + box.w) },
        { pos: o.y + o.h / 2, from: Math.min(o.x, box.x), to: Math.max(o.x + o.w, box.x + box.w) },
        { pos: o.y + o.h, from: Math.min(o.x, box.x), to: Math.max(o.x + o.w, box.x + box.w) }
      );
    }

    let snapX = box.x;
    let snapY = box.y;
    let snapW = box.w;
    let snapH = box.h;
    const guides = [];

    if (mode === 'move') {
      const checksV = [
        { val: box.x, apply: t => t },
        { val: box.x + box.w / 2, apply: t => t - box.w / 2 },
        { val: box.x + box.w, apply: t => t - box.w }
      ];
      let bestV = null;
      for (const c of checksV) {
        for (const t of vTargets) {
          const d = Math.abs(c.val - t.pos);
          if (d <= SNAP_THRESHOLD && (!bestV || d < bestV.d)) {
            bestV = { d, t, nextX: c.apply(t.pos) };
          }
        }
      }
      if (bestV) {
        snapX = bestV.nextX;
        guides.push({ axis: 'v', pos: bestV.t.pos, from: clamp(bestV.t.from, 0, 100), to: clamp(bestV.t.to, 0, 100) });
      }

      const checksH = [
        { val: box.y, apply: t => t },
        { val: box.y + box.h / 2, apply: t => t - box.h / 2 },
        { val: box.y + box.h, apply: t => t - box.h }
      ];
      let bestH = null;
      for (const c of checksH) {
        for (const t of hTargets) {
          const d = Math.abs(c.val - t.pos);
          if (d <= SNAP_THRESHOLD && (!bestH || d < bestH.d)) {
            bestH = { d, t, nextY: c.apply(t.pos) };
          }
        }
      }
      if (bestH) {
        snapY = bestH.nextY;
        guides.push({ axis: 'h', pos: bestH.t.pos, from: Math.max(0, bestH.t.from), to: Math.min(draftCorridor.length * 100, bestH.t.to) });
      }
    } else if (mode === 'resize') {
      const ratio = box.w / Math.max(0.01, box.h);
      const resizeSnap = 0.85;
      let bestV = null;
      for (const t of vTargets) {
        const d = Math.abs((box.x + box.w) - t.pos);
        if (d <= resizeSnap && (!bestV || d < bestV.d)) bestV = { d, t };
      }
      let bestH = null;
      for (const t of hTargets) {
        const d = Math.abs((box.y + box.h) - t.pos);
        if (d <= resizeSnap && (!bestH || d < bestH.d)) bestH = { d, t };
      }
      const maxU = draftCorridor.length * 100;
      if (bestV && (!bestH || bestV.d <= bestH.d)) {
        const nw = clamp(bestV.t.pos - box.x, 8, maxU - box.x);
        const nh = nw / ratio;
        if (box.y + nh <= 102) {
          snapW = nw; snapH = nh;
          guides.push({ axis: 'v', pos: bestV.t.pos, from: clamp(bestV.t.from, 0, 100), to: clamp(bestV.t.to, 0, 100) });
        }
      } else if (bestH) {
        const nh = clamp(bestH.t.pos - box.y, 4, 100 - box.y);
        const nw = nh * ratio;
        if (box.x + nw <= maxU + 2) {
          snapW = nw; snapH = nh;
          guides.push({ axis: 'h', pos: bestH.t.pos, from: Math.max(0, bestH.t.from), to: Math.min(maxU, bestH.t.to) });
        }
      }
    }

    return { x: snapX, y: snapY, w: snapW, h: snapH, guides };
  }

  function paintGuides(guides = []) {
    const layer = currentContainer?.querySelector('[data-art-guides]');
    if (!layer) return;
    layer.innerHTML = guides.map(g => g.axis === 'v'
      ? `<span class="art-guide-line is-v" data-art-guide="v" style="left:calc(${g.pos} * var(--u));top:calc(${g.from} * var(--u));height:calc(${Math.max(2, g.to - g.from)} * var(--u))"></span>`
      : `<span class="art-guide-line is-h" data-art-guide="h" style="top:calc(${g.pos} * var(--u));left:calc(${g.from} * var(--u));width:calc(${Math.max(2, g.to - g.from)} * var(--u))"></span>`
    ).join('');
  }

  function clearAllGuides() {
    const layer = currentContainer?.querySelector('[data-art-guides]');
    if (layer) layer.innerHTML = '';
  }

  // ========================================================================
  // 6. 原地增删改元素 & 选择性背景染色操作（零整区重绘、零照片闪烁）
  // ========================================================================
  function mountItemInPlace(item) {
    const canvas = currentContainer?.querySelector('[data-art-wall-canvas]');
    if (!canvas) { renderWorkspace(); return null; }
    if (item.type === 'photo') canvas.querySelector('[data-art-blank-hint]')?.remove();
    const tmp = document.createElement('div');
    tmp.innerHTML = itemHtml(item);
    const node = tmp.firstElementChild;
    if (node) canvas.append(node);
    selectItem(item.id);
    syncStripUsedDots();
    syncRestoreMetaBtn();
    return node;
  }

  function viewportCenterUnits() {
    const m = getWallMetrics();
    if (!m) return { cx: 160, cy: 50 };
    const viewW = m.viewport.clientWidth;
    const cx = clamp((m.viewport.scrollLeft + viewW * 0.5) / m.u, 20, m.maxU - 20);
    return { cx, cy: 48 };
  }

  function createPhotoItemAt(photoId, clientX, clientY) {
    const photo = currentPhotoMap?.get(photoId);
    const m = getWallMetrics();
    if (!photo || !m) return null;
    const natRatio = photoRatio(photo);
    let h = natRatio >= 1 ? 46 : 58;
    let w = h * natRatio;
    if (w > 86) { w = 86; h = w / natRatio; }
    let cx = clientX != null ? (clientX - m.rect.left) / m.u : viewportCenterUnits().cx;
    let cy = clientY != null ? (clientY - m.rect.top) / m.u : 48;
    let x = clamp(cx - w / 2, 2, m.maxU - w - 2);
    let y = clamp(cy - h / 2, 2, 98 - h);
    const snapped = computeSnapping(null, { x, y, w, h }, 'move');
    const maxZ = draftCorridor.items.reduce((acc, it) => Math.max(acc, it.z || 0), 10);
    const item = {
      id: uid('ab'),
      type: 'photo',
      photoId,
      x: round2(snapped.x),
      y: round2(snapped.y),
      w: round2(w),
      h: round2(h),
      z: maxZ + 1
    };
    draftCorridor.items.push(item);
    markDirty();
    mountItemInPlace(item);
    return item;
  }

  function createTextItemAt(clientX, clientY) {
    const m = getWallMetrics();
    if (!m) return null;
    const w = 42;
    const h = 14;
    const center = viewportCenterUnits();
    const cx = clientX != null ? (clientX - m.rect.left) / m.u : center.cx;
    const cy = clientY != null ? (clientY - m.rect.top) / m.u : center.cy;
    let x = clamp(cx - w / 2, 2, m.maxU - w - 2);
    let y = clamp(cy - h / 2, 3, 97 - h);
    const snapped = computeSnapping(null, { x, y, w, h }, 'move');
    const maxZ = draftCorridor.items.reduce((acc, it) => Math.max(acc, it.z || 0), 10);
    const item = {
      id: uid('ab'),
      type: 'text',
      text: '',
      x: round2(snapped.x),
      y: round2(snapped.y),
      w,
      h,
      fontSize: 2.8,
      align: 'left',
      z: maxZ + 1
    };
    draftCorridor.items.push(item);
    markDirty();
    const node = mountItemInPlace(item);
    const input = node?.querySelector(`[data-art-text-input="${item.id}"]`);
    input?.focus();
    return item;
  }

  function applyBgColor(color) {
    if (!HEX_RE.test(color || '') || !draftCorridor) return;
    const hex = color.toLowerCase();
    const wall = currentContainer?.querySelector('[data-art-wall]');
    const zoneLayer = currentContainer?.querySelector('[data-art-zone-layer]');

    if (bgScope === 'all') {
      draftCorridor.bg = hex;
      if (wall) {
        wall.style.setProperty('--wall-bg', hex);
        wall.classList.toggle('is-dark-wall', isDarkHex(hex));
      }
      syncAllTextContrast();
      syncBgControlUi();
      markDirty();
      return;
    }

    // 选择性局部展区染色
    let zone = selectedZoneId ? draftCorridor.bgZones.find(z => z.id === selectedZoneId) : null;
    if (!zone) {
      const m = getWallMetrics();
      if (!m) return;
      const viewStartU = m.viewport.scrollLeft / m.u;
      const viewSpanU = m.viewport.clientWidth / m.u;
      const centerU = viewStartU + viewSpanU * 0.5;
      // 若当前视野中心已有局部展区，直接改色并选中
      const existing = [...draftCorridor.bgZones].reverse().find(z => centerU >= z.x && centerU <= z.x + z.w);
      if (existing) {
        zone = existing;
      } else {
        if (draftCorridor.bgZones.length >= 24) return;
        const zw = round2(clamp(viewSpanU * 0.78, 70, Math.min(180, m.maxU)));
        const zx = round2(clamp(centerU - zw / 2, 0, Math.max(0, m.maxU - zw)));
        zone = { id: uid('az'), x: zx, w: zw, color: hex };
        draftCorridor.bgZones.push(zone);
        if (zoneLayer) {
          const tmp = document.createElement('div');
          tmp.innerHTML = zoneHtml(zone);
          if (tmp.firstElementChild) zoneLayer.append(tmp.firstElementChild);
        }
      }
    }
    zone.color = hex;
    const zoneEl = currentContainer?.querySelector(`[data-art-zone="${zone.id}"]`);
    if (zoneEl) zoneEl.style.setProperty('--zone-bg', hex);
    selectZone(zone.id);
    syncAllTextContrast();
    markDirty();
  }

  function removeZone(zoneId) {
    if (!draftCorridor) return;
    const idx = draftCorridor.bgZones.findIndex(z => z.id === zoneId);
    if (idx < 0) return;
    draftCorridor.bgZones.splice(idx, 1);
    currentContainer?.querySelector(`[data-art-zone="${zoneId}"]`)?.remove();
    if (selectedZoneId === zoneId) selectedZoneId = null;
    syncAllTextContrast();
    syncBgControlUi();
    markDirty();
  }

  function clearAllZonesAndResetWhite() {
    if (!draftCorridor) return;
    draftCorridor.bgZones = [];
    draftCorridor.bg = DEFAULT_WALL_BG;
    selectedZoneId = null;
    const zoneLayer = currentContainer?.querySelector('[data-art-zone-layer]');
    if (zoneLayer) zoneLayer.innerHTML = '';
    const wall = currentContainer?.querySelector('[data-art-wall]');
    if (wall) {
      wall.style.setProperty('--wall-bg', DEFAULT_WALL_BG);
      wall.classList.remove('is-dark-wall');
    }
    syncAllTextContrast();
    syncBgControlUi();
    markDirty();
  }

  function adjustTextFontSize(itemId, factor) {
    const item = draftCorridor?.items.find(it => it.id === itemId && it.type === 'text');
    const itemEl = currentContainer?.querySelector(`[data-art-item="${itemId}"]`);
    if (!item || !itemEl) return;
    const bounds = META_FONT_BOUNDS[item.metaKey || 'text'];
    const prevFont = item.fontSize || 2.8;
    const nextFont = round2(clamp(prevFont * factor, bounds.min, bounds.max));
    if (nextFont === prevFont) return;
    const ratio = nextFont / prevFont;
    const maxU = draftCorridor.length * 100;
    item.fontSize = nextFont;
    item.w = round2(clamp(item.w * ratio, 10, maxU - item.x));
    item.h = round2(clamp(item.h * ratio, 4, 98 - item.y));
    itemEl.style.setProperty('--art-font', String(item.fontSize));
    itemEl.style.setProperty('--w', String(item.w));
    itemEl.style.setProperty('--h', String(item.h));
    markDirty();
  }

  function restoreHiddenMeta() {
    if (!draftCorridor || !currentAlbum) return;
    const missing = new Set(draftCorridor.hiddenMeta || []);
    if (!missing.size) return;
    draftCorridor.hiddenMeta = [];
    const existingKeys = new Set(draftCorridor.items.filter(it => it.metaKey).map(it => it.metaKey));
    const bps = defaultMetaBlueprint(currentAlbum);
    for (const bp of bps) {
      if (missing.has(bp.metaKey) && !existingKeys.has(bp.metaKey)) {
        draftCorridor.items.push(bp);
        mountItemInPlace(bp);
      }
    }
    syncRestoreMetaBtn();
    markDirty();
  }

  function adjustCorridorLength(delta) {
    if (!draftCorridor) return;
    const minByItems = draftCorridor.items.reduce((m, it) => Math.max(m, (it.x + it.w + 8) / 100), MIN_LENGTH);
    const minByZones = draftCorridor.bgZones.reduce((m, z) => Math.max(m, (z.x + z.w) / 100), MIN_LENGTH);
    const floorLen = delta < 0 ? Math.max(MIN_LENGTH, Math.ceil(Math.max(minByItems, minByZones) * 10) / 10) : MIN_LENGTH;
    const nextLen = round2(clamp(draftCorridor.length + delta, floorLen, MAX_LENGTH));
    if (nextLen === draftCorridor.length) return;
    draftCorridor.length = nextLen;
    const wall = currentContainer?.querySelector('[data-art-wall]');
    if (wall) wall.style.setProperty('--wall-length', String(nextLen));
    syncWallLengthButtons();
    syncScrubber();
    markDirty();
  }

  // ========================================================================
  // 7. 交互绑定：滚动与底部黑色小球进度条、拖拽布展、全文本缩放、展区调宽
  // ========================================================================
  function bindWorkspaceEvents() {
    const ws = currentContainer?.querySelector('[data-art-workspace]');
    if (!ws) return;
    const viewport = ws.querySelector('[data-art-corridor]');
    const wall = ws.querySelector('[data-art-wall]');
    const scrubber = ws.querySelector('[data-art-scrubber]');
    const track = ws.querySelector('[data-art-scrubber-track]');

    // 1) 走廊横向滚动 <-> 底部黑色小球进度条实时双向同步 + 滚轮平滑惯性横移
    viewport?.addEventListener('scroll', scheduleSyncScrubber, { passive: true });
    viewport?.addEventListener('touchstart', stopWheelGlide, { passive: true });
    ws.addEventListener('wheel', e => {
      if (e.ctrlKey || e.target.closest('.art-item-text-input, .art-photo-strip, .art-bg-popover')) return;
      const scale = e.deltaMode === 1 ? 32 : (e.deltaMode === 2 ? (viewport?.clientWidth || 800) * 0.8 : 1);
      const dy = e.deltaY * scale;
      const dx = e.deltaX * scale;
      if (Math.abs(dy) >= Math.abs(dx) && Math.abs(dy) > 0) {
        e.preventDefault();
        glideWheelBy(dy * 1.3);
      } else if (Math.abs(dx) > 0) {
        stopWheelGlide();
      }
    }, { passive: false });

    // 底部进度条拖动（点击细线任意位置或拖动圆形黑色小球）
    scrubber?.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch' && e.button !== 0) return;
      e.preventDefault();
      activeDragCleanup?.();
      const pointerId = e.pointerId;
      scrubber.classList.add('is-dragging');

      const seekToClientX = cx => {
        const tr = track.getBoundingClientRect();
        const ratio = tr.width > 0 ? clamp((cx - tr.left) / tr.width, 0, 1) : 0;
        scrollByRatio(ratio);
      };
      seekToClientX(e.clientX);

      const onMove = ev => {
        if (ev.pointerId !== pointerId) return;
        if (ev.cancelable) ev.preventDefault();
        seekToClientX(ev.clientX);
      };
      const finish = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        if (activeDragCleanup === finish) activeDragCleanup = null;
        scrubber.classList.remove('is-dragging');
      };
      const onUp = ev => { if (ev.pointerId === pointerId) finish(); };
      const onCancel = ev => { if (ev.pointerId === pointerId) finish(); };
      activeDragCleanup = finish;
      window.addEventListener('pointermove', onMove, { passive: false });
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
    });

    scrubber?.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight') { e.preventDefault(); scrollByRatio(savedScrollRatio + 0.06); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); scrollByRatio(savedScrollRatio - 0.06); }
      else if (e.key === 'Home') { e.preventDefault(); scrollByRatio(0); }
      else if (e.key === 'End') { e.preventDefault(); scrollByRatio(1); }
    });

    // 2) 浏览态：拖曳空白展墙平滑横向漫游 + 点击照片放大原图
    if (!editing && viewport) {
      viewport.addEventListener('pointerdown', e => {
        if (e.pointerType === 'touch' || e.button !== 0) return;
        if (e.target.closest('.art-item.is-photo, button')) return;
        stopWheelGlide();
        activeDragCleanup?.();
        const pointerId = e.pointerId;
        const startX = e.clientX;
        const startScroll = viewport.scrollLeft;
        viewport.classList.add('is-panning');
        const onMove = ev => {
          if (ev.pointerId !== pointerId) return;
          if (ev.cancelable) ev.preventDefault();
          viewport.scrollLeft = startScroll - (ev.clientX - startX);
        };
        const finish = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onCancel);
          if (activeDragCleanup === finish) activeDragCleanup = null;
          viewport.classList.remove('is-panning');
        };
        const onUp = ev => { if (ev.pointerId === pointerId) finish(); };
        const onCancel = ev => { if (ev.pointerId === pointerId) finish(); };
        activeDragCleanup = finish;
        window.addEventListener('pointermove', onMove, { passive: false });
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onCancel);
      });

      wall?.addEventListener('click', e => {
        const itemEl = e.target.closest('.art-item.is-photo');
        if (!itemEl || !onOpenPhotoCb) return;
        const pid = itemEl.dataset.artPhotoId;
        if (pid) onOpenPhotoCb(pid, currentAlbum.photos, { albumId: currentAlbum.id, source: itemEl.querySelector('img') });
      });
      return;
    }

    if (!editing) return;

    // 3) 编辑态顶部照片条：鼠标靠近 Dock 放大 + 拖动照片入走廊
    const strip = ws.querySelector('[data-art-photo-strip]');
    if (strip) {
      const thumbs = [...strip.querySelectorAll('[data-art-strip-photo]')];
      strip.addEventListener('pointermove', e => {
        if (e.pointerType === 'touch') return;
        thumbs.forEach(btn => {
          const r = btn.getBoundingClientRect();
          const dist = Math.abs(e.clientX - (r.left + r.width / 2));
          const prox = Math.exp(-(dist * dist) / (2 * 64 * 64));
          btn.style.setProperty('--prox-scale', (1 + prox * 0.16).toFixed(3));
          btn.style.setProperty('--prox-lift', `${(-prox * 4.5).toFixed(1)}px`);
          btn.style.zIndex = prox > 0.55 ? '4' : prox > 0.2 ? '2' : '1';
        });
      });
      strip.addEventListener('pointerleave', () => {
        thumbs.forEach(btn => {
          btn.style.removeProperty('--prox-scale');
          btn.style.removeProperty('--prox-lift');
          btn.style.removeProperty('z-index');
        });
      });
      strip.addEventListener('pointerdown', e => {
        const thumb = e.target.closest('[data-art-strip-photo]');
        if (!thumb || (e.pointerType === 'mouse' && e.button !== 0)) return;
        const photoId = thumb.dataset.artStripPhoto;
        const photo = currentPhotoMap?.get(photoId);
        if (!photo) return;
        startExternalDrag(e, {
          kind: 'photo',
          photoId,
          photo,
          onTapFallback: () => createPhotoItemAt(photoId, null, null)
        });
      });
    }

    // 4) 右侧功能区：文本框拖动添加 + 选择性背景染色面板
    const dragTextBtn = ws.querySelector('[data-art-drag-text]');
    dragTextBtn?.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      startExternalDrag(e, {
        kind: 'text',
        onTapFallback: () => createTextItemAt(null, null)
      });
    });

    const bgToggle = ws.querySelector('[data-art-bg-toggle]');
    const bgPop = ws.querySelector('[data-art-bg-popover]');
    bgToggle?.addEventListener('click', e => {
      e.stopPropagation();
      bgPopoverOpen = !bgPopoverOpen;
      bgToggle.setAttribute('aria-expanded', String(bgPopoverOpen));
      if (bgPop) bgPop.hidden = !bgPopoverOpen;
      if (bgPopoverOpen) syncBgControlUi();
    });
    bgPop?.addEventListener('click', e => {
      e.stopPropagation();
      const scopeBtn = e.target.closest('[data-art-bg-scope]');
      if (scopeBtn) {
        bgScope = scopeBtn.dataset.artBgScope === 'all' ? 'all' : 'zone';
        syncBgControlUi();
        return;
      }
      const chip = e.target.closest('[data-art-bg-chip]');
      if (chip) { applyBgColor(chip.dataset.artBgChip); return; }
      if (e.target.closest('[data-art-clear-zone]') && selectedZoneId) {
        removeZone(selectedZoneId);
        return;
      }
      if (e.target.closest('[data-art-clear-all-zones]')) {
        clearAllZonesAndResetWhite();
      }
    });
    ws.querySelector('[data-art-bg-custom]')?.addEventListener('input', e => applyBgColor(e.target.value));

    // 底部编辑操作：主页默认呈现形式 / 延展展墙 / 缩短展墙 / 恢复默认文字 / 保存展览
    ws.querySelector('[data-art-default-view]')?.addEventListener('click', e => {
      draftDefaultView = draftDefaultView === 'corridor' ? 'sheet' : 'corridor';
      const btn = e.currentTarget;
      btn.setAttribute('aria-pressed', String(draftDefaultView === 'corridor'));
      btn.textContent = draftDefaultView === 'corridor' ? '主页默认：艺术走廊' : '主页默认：图片平铺';
      markDirty();
    });
    ws.querySelector('[data-art-extend-wall]')?.addEventListener('click', () => adjustCorridorLength(LENGTH_STEP));
    ws.querySelector('[data-art-shrink-wall]')?.addEventListener('click', () => adjustCorridorLength(-LENGTH_STEP));
    ws.querySelector('[data-art-restore-meta]')?.addEventListener('click', () => restoreHiddenMeta());
    ws.querySelector('[data-art-save]')?.addEventListener('click', () => { save(); });

    // 5) 展墙内点击：元素删除、字号增减、对齐、字色、展区选中与删除
    wall?.addEventListener('click', e => {
      if (bgPopoverOpen) {
        bgPopoverOpen = false;
        bgToggle?.setAttribute('aria-expanded', 'false');
        if (bgPop) bgPop.hidden = true;
      }
      const zoneDel = e.target.closest('[data-art-zone-delete]');
      if (zoneDel) {
        e.stopPropagation();
        removeZone(zoneDel.dataset.artZoneDelete);
        return;
      }
      const delBtn = e.target.closest('[data-art-delete-item]');
      if (delBtn) {
        e.stopPropagation();
        const dropId = delBtn.dataset.artDeleteItem;
        const idx = draftCorridor.items.findIndex(it => it.id === dropId);
        if (idx >= 0) {
          const [removed] = draftCorridor.items.splice(idx, 1);
          if (removed.metaKey && !draftCorridor.hiddenMeta.includes(removed.metaKey)) {
            draftCorridor.hiddenMeta.push(removed.metaKey);
          }
        }
        if (selectedItemId === dropId) selectedItemId = null;
        delBtn.closest('.art-item')?.remove();
        syncStripUsedDots();
        syncRestoreMetaBtn();
        if (!draftCorridor.items.some(it => it.type === 'photo')) {
          const canvas = ws.querySelector('[data-art-wall-canvas]');
          if (canvas && !canvas.querySelector('[data-art-blank-hint]')) {
            canvas.insertAdjacentHTML('afterbegin', '<div class="art-wall-blank-hint" data-art-blank-hint>从上方拖入照片、或拖动任意文本与右侧「文本框」自由布展</div>');
          }
        }
        markDirty();
        return;
      }
      const sizeBtn = e.target.closest('[data-art-text-size]');
      if (sizeBtn) {
        e.stopPropagation();
        const bar = sizeBtn.closest('[data-art-text-bar]');
        adjustTextFontSize(bar?.dataset.artTextBar, sizeBtn.dataset.artTextSize === 'inc' ? 1.14 : 0.88);
        return;
      }
      const alignBtn = e.target.closest('[data-art-text-align]');
      if (alignBtn) {
        e.stopPropagation();
        const bar = alignBtn.closest('[data-art-text-bar]');
        const item = draftCorridor.items.find(it => it.id === bar?.dataset.artTextBar);
        if (item) {
          item.align = alignBtn.dataset.artTextAlign;
          bar.closest('.art-item')?.style.setProperty('--art-text-align', item.align);
          bar.querySelectorAll('[data-art-text-align]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.artTextAlign === item.align)));
          markDirty();
        }
        return;
      }
      const colorBtn = e.target.closest('[data-art-text-color]');
      if (colorBtn) {
        e.stopPropagation();
        const bar = colorBtn.closest('[data-art-text-bar]');
        const item = draftCorridor.items.find(it => it.id === bar?.dataset.artTextBar);
        if (item) {
          const val = colorBtn.dataset.artTextColor;
          const itemEl = bar.closest('.art-item');
          if (val === 'auto') {
            delete item.color;
            itemEl?.style.removeProperty('--art-text-color');
          } else {
            item.color = val;
            itemEl?.style.setProperty('--art-text-color', val);
          }
          bar.querySelectorAll('[data-art-text-color]').forEach(b => {
            const v = b.dataset.artTextColor;
            b.setAttribute('aria-pressed', String(v === 'auto' ? !item.color : item.color === v));
          });
          markDirty();
        }
        return;
      }
      if (!e.target.closest('.art-item')) {
        const zoneEl = e.target.closest('[data-art-zone]');
        if (zoneEl) {
          selectZone(zoneEl.dataset.artZone);
        } else {
          clearSelections();
        }
      }
    });

    wall?.addEventListener('input', e => {
      const ta = e.target.closest('[data-art-text-input]');
      if (!ta) return;
      const item = draftCorridor.items.find(it => it.id === ta.dataset.artTextInput);
      if (item) {
        item.text = ta.value;
        markDirty();
      }
    });

    wall?.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target.closest('[data-art-delete-item], [data-art-text-bar], [data-art-zone-delete]')) return;

      const zoneHandle = e.target.closest('[data-art-zone-resize]');
      if (zoneHandle) {
        e.preventDefault();
        e.stopPropagation();
        startZoneResize(e, zoneHandle.dataset.artZoneId, zoneHandle.dataset.artZoneResize);
        return;
      }

      const resizeHandle = e.target.closest('[data-art-resize-item]');
      if (resizeHandle) {
        e.preventDefault();
        e.stopPropagation();
        startItemResize(e, resizeHandle.dataset.artResizeItem);
        return;
      }

      const itemEl = e.target.closest('.art-item');
      if (!itemEl) return;
      const itemId = itemEl.dataset.artItem;
      const isFocusedTextarea = e.target.matches('[data-art-text-input]') && document.activeElement === e.target;
      if (selectedItemId !== itemId) selectItem(itemId);
      if (isFocusedTextarea) return;
      startItemMove(e, itemId, itemEl);
    });
  }

  function startExternalDrag(downEvent, { kind, photoId, photo, onTapFallback }) {
    activeDragCleanup?.();
    const pointerId = downEvent.pointerId;
    const startX = downEvent.clientX;
    const startY = downEvent.clientY;
    let started = false;
    let ghost = null;
    let ghostW = 148;
    let ghostH = 100;
    let hoveredWall = false;

    const begin = () => {
      started = true;
      ghost = document.createElement('div');
      ghost.className = `art-drag-ghost${kind === 'text' ? ' is-text-ghost' : ''}`;
      if (kind === 'photo' && photo) {
        const r = photoRatio(photo);
        ghostW = r >= 1 ? 156 : 112;
        ghostH = Math.round(ghostW / r);
        ghost.innerHTML = `<img src="${esc(photo.src)}" alt="">`;
      } else {
        ghostW = 156;
        ghostH = 58;
        ghost.textContent = '文本框';
      }
      ghost.style.width = `${ghostW}px`;
      ghost.style.height = `${ghostH}px`;
      ghost.style.left = `${startX - ghostW / 2}px`;
      ghost.style.top = `${startY - ghostH / 2}px`;
      document.body.append(ghost);
      document.body.classList.add('is-reordering');
    };

    const setHoverWall = on => {
      if (hoveredWall === on) return;
      hoveredWall = on;
      currentContainer?.querySelector('[data-art-wall]')?.classList.toggle('is-drop-hover', on);
    };

    const isInsideWall = (cx, cy) => {
      const m = getWallMetrics();
      if (!m) return null;
      const vr = m.viewport.getBoundingClientRect();
      if (cx >= vr.left && cx <= vr.right && cy >= m.rect.top && cy <= m.rect.bottom) return m;
      return null;
    };

    const onMove = e => {
      if (e.pointerId !== pointerId) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!started) {
        if (Math.hypot(dx, dy) < 6) return;
        if (e.pointerType === 'touch' && kind === 'photo' && Math.abs(dx) > Math.abs(dy) * 1.35) {
          finish(false, e);
          return;
        }
        begin();
      }
      if (e.cancelable) e.preventDefault();
      ghost.style.left = `${e.clientX - ghostW / 2}px`;
      ghost.style.top = `${e.clientY - ghostH / 2}px`;
      const m = isInsideWall(e.clientX, e.clientY);
      setHoverWall(Boolean(m));
      if (m) {
        const natRatio = kind === 'photo' ? photoRatio(photo) : 3;
        let h = kind === 'text' ? 14 : (natRatio >= 1 ? 46 : 58);
        let w = kind === 'text' ? 42 : h * natRatio;
        if (kind === 'photo' && w > 86) { w = 86; h = w / natRatio; }
        const x = clamp((e.clientX - m.rect.left) / m.u - w / 2, 2, m.maxU - w - 2);
        const y = clamp((e.clientY - m.rect.top) / m.u - h / 2, 2, 98 - h);
        const snap = computeSnapping(null, { x, y, w, h }, 'move');
        paintGuides(snap.guides);
      } else {
        clearAllGuides();
      }
    };

    const finish = (commitDrop, endEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      if (activeDragCleanup === abort) activeDragCleanup = null;
      const wasStarted = started;
      started = false;
      setHoverWall(false);
      clearAllGuides();
      ghost?.remove();
      ghost = null;
      document.body.classList.remove('is-reordering');
      if (!commitDrop) return;
      if (!wasStarted) {
        onTapFallback?.();
        return;
      }
      if (!isInsideWall(endEvent.clientX, endEvent.clientY)) return;
      if (kind === 'photo') createPhotoItemAt(photoId, endEvent.clientX, endEvent.clientY);
      else createTextItemAt(endEvent.clientX, endEvent.clientY);
    };

    const onUp = e => { if (e.pointerId === pointerId) finish(true, e); };
    const onCancel = e => { if (e.pointerId === pointerId) finish(false, e); };
    const abort = () => finish(false, downEvent);
    activeDragCleanup = abort;
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }

  function startItemMove(downEvent, itemId, itemEl) {
    activeDragCleanup?.();
    const item = draftCorridor?.items.find(it => it.id === itemId);
    const m = getWallMetrics();
    if (!item || !m) return;
    const pointerId = downEvent.pointerId;
    const startX = downEvent.clientX;
    const startY = downEvent.clientY;
    const startScroll = m.viewport.scrollLeft;
    const origX = item.x;
    const origY = item.y;
    let moved = false;

    const onMove = e => {
      if (e.pointerId !== pointerId) return;
      const scrollDelta = m.viewport.scrollLeft - startScroll;
      const dxPx = (e.clientX - startX) + scrollDelta;
      const dyPx = e.clientY - startY;
      if (!moved && Math.hypot(dxPx, dyPx) < 4) return;
      if (!moved) {
        moved = true;
        document.body.classList.add('is-reordering');
      }
      if (e.cancelable) e.preventDefault();
      // 拖近视口边缘时轻缓自动滚动走廊，方便跨展区搬运元素
      const vr = m.viewport.getBoundingClientRect();
      if (e.clientX > vr.right - 44) m.viewport.scrollLeft += 14;
      else if (e.clientX < vr.left + 44) m.viewport.scrollLeft -= 14;

      const rawX = clamp(origX + dxPx / m.u, -2, m.maxU - item.w + 2);
      const rawY = clamp(origY + dyPx / m.u, 0, 100 - item.h);
      const snap = computeSnapping(item.id, { x: rawX, y: rawY, w: item.w, h: item.h }, 'move');
      item.x = round2(snap.x);
      item.y = round2(snap.y);
      itemEl.style.setProperty('--x', String(item.x));
      itemEl.style.setProperty('--y', String(item.y));
      itemEl.classList.toggle('is-bar-below', item.y < 14);
      if (item.type === 'text') itemEl.classList.toggle('is-on-dark', isItemOnDark(item));
      paintGuides(snap.guides);
    };

    const finish = commitMove => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      if (activeDragCleanup === abort) activeDragCleanup = null;
      document.body.classList.remove('is-reordering');
      clearAllGuides();
      if (!moved) return;
      if (!commitMove) {
        item.x = origX; item.y = origY;
        itemEl.style.setProperty('--x', String(item.x));
        itemEl.style.setProperty('--y', String(item.y));
        itemEl.classList.toggle('is-bar-below', item.y < 14);
        if (item.type === 'text') itemEl.classList.toggle('is-on-dark', isItemOnDark(item));
        return;
      }
      markDirty();
    };

    const onUp = e => { if (e.pointerId === pointerId) finish(true); };
    const onCancel = e => { if (e.pointerId === pointerId) finish(false); };
    const abort = () => finish(false);
    activeDragCleanup = abort;
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }

  function startItemResize(downEvent, itemId) {
    activeDragCleanup?.();
    const item = draftCorridor?.items.find(it => it.id === itemId);
    const itemEl = currentContainer?.querySelector(`[data-art-item="${itemId}"]`);
    const m = getWallMetrics();
    if (!item || !itemEl || !m) return;
    const pointerId = downEvent.pointerId;
    const startX = downEvent.clientX;
    const startY = downEvent.clientY;
    const origW = item.w;
    const origH = item.h;
    const origFont = item.fontSize || 2.8;
    const bounds = item.type === 'text' ? META_FONT_BOUNDS[item.metaKey || 'text'] : null;
    const minW = item.type === 'text' ? 12 : 10;
    const minH = item.type === 'text' ? 4 : 8;
    const maxWByRight = Math.max(minW, m.maxU - item.x - 1);
    const maxScaleByBottom = Math.max(0.2, (99 - item.y) / Math.max(0.01, origH));
    const maxScale = Math.min(maxWByRight / Math.max(0.01, origW), maxScaleByBottom, 360 / Math.max(0.01, origW));
    const minScale = Math.max(minW / Math.max(0.01, origW), minH / Math.max(0.01, origH));
    document.body.classList.add('is-reordering');

    const onMove = e => {
      if (e.pointerId !== pointerId) return;
      if (e.cancelable) e.preventDefault();
      const dxU = (e.clientX - startX) / m.u;
      const dyU = (e.clientY - startY) / m.u;
      const sx = (origW + dxU) / Math.max(0.01, origW);
      const sy = (origH + dyU) / Math.max(0.01, origH);
      const rawScale = clamp((sx + sy) / 2, minScale, maxScale);
      const rawW = origW * rawScale;
      const rawH = origH * rawScale;
      const snap = computeSnapping(item.id, { x: item.x, y: item.y, w: rawW, h: rawH }, 'resize');
      item.w = round2(snap.w);
      item.h = round2(snap.h);
      itemEl.style.setProperty('--w', String(item.w));
      itemEl.style.setProperty('--h', String(item.h));
      if (item.type === 'text' && bounds) {
        item.fontSize = round2(clamp(origFont * (item.w / origW), bounds.min, bounds.max));
        itemEl.style.setProperty('--art-font', String(item.fontSize));
      }
      paintGuides(snap.guides);
    };

    const finish = commitResize => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      if (activeDragCleanup === abort) activeDragCleanup = null;
      document.body.classList.remove('is-reordering');
      clearAllGuides();
      if (!commitResize) {
        item.w = origW; item.h = origH;
        itemEl.style.setProperty('--w', String(item.w));
        itemEl.style.setProperty('--h', String(item.h));
        if (item.type === 'text') {
          item.fontSize = origFont;
          itemEl.style.setProperty('--art-font', String(origFont));
        }
        return;
      }
      markDirty();
    };

    const onUp = e => { if (e.pointerId === pointerId) finish(true); };
    const onCancel = e => { if (e.pointerId === pointerId) finish(false); };
    const abort = () => finish(false);
    activeDragCleanup = abort;
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }

  function startZoneResize(downEvent, zoneId, edge) {
    activeDragCleanup?.();
    const zone = draftCorridor?.bgZones.find(z => z.id === zoneId);
    const zoneEl = currentContainer?.querySelector(`[data-art-zone="${zoneId}"]`);
    const m = getWallMetrics();
    if (!zone || !zoneEl || !m) return;
    selectZone(zoneId);
    const pointerId = downEvent.pointerId;
    const startX = downEvent.clientX;
    const origX = zone.x;
    const origW = zone.w;
    const origRight = origX + origW;
    document.body.classList.add('is-reordering');

    const onMove = e => {
      if (e.pointerId !== pointerId) return;
      if (e.cancelable) e.preventDefault();
      const dxU = (e.clientX - startX) / m.u;
      if (edge === 'left') {
        const nx = round2(clamp(origX + dxU, 0, origRight - 16));
        zone.x = nx;
        zone.w = round2(origRight - nx);
      } else {
        zone.w = round2(clamp(origW + dxU, 16, m.maxU - origX));
      }
      zoneEl.style.setProperty('--zx', String(zone.x));
      zoneEl.style.setProperty('--zw', String(zone.w));
      syncAllTextContrast();
    };

    const finish = commitResize => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      if (activeDragCleanup === abort) activeDragCleanup = null;
      document.body.classList.remove('is-reordering');
      if (!commitResize) {
        zone.x = origX; zone.w = origW;
        zoneEl.style.setProperty('--zx', String(zone.x));
        zoneEl.style.setProperty('--zw', String(zone.w));
        syncAllTextContrast();
        return;
      }
      markDirty();
    };

    const onUp = e => { if (e.pointerId === pointerId) finish(true); };
    const onCancel = e => { if (e.pointerId === pointerId) finish(false); };
    const abort = () => finish(false);
    activeDragCleanup = abort;
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }

  // ========================================================================
  // 8. 生命周期：mount / unmount / syncEditMode / save
  // ========================================================================
  function mount(container, album, photoMap, { editing: editFlag = false, onOpenPhoto = null } = {}) {
    if (!container || !album) return;
    activeDragCleanup?.(); activeDragCleanup = null;
    predecodeAlbumPhotos(album, photoMap);

    const sameAlbum = currentAlbumId === album.id && draftCorridor;
    currentAlbumId = album.id;
    currentAlbum = album;
    currentPhotoMap = photoMap;
    currentContainer = container;
    editing = Boolean(editFlag);
    onOpenPhotoCb = onOpenPhoto;

    if (!sameAlbum) {
      draftCorridor = normalizeCorridor(album, photoMap);
      draftDefaultView = album.defaultView === 'corridor' ? 'corridor' : 'sheet';
      selectedItemId = null;
      selectedZoneId = null;
      bgPopoverOpen = false;
      savedScrollRatio = 0;
      dirty = false;
    } else if (!dirty) {
      draftCorridor = normalizeCorridor(album, photoMap);
      draftDefaultView = album.defaultView === 'corridor' ? 'corridor' : 'sheet';
    }

    if (!resizeCleanup) {
      const onResize = () => scheduleSyncScrubber();
      window.addEventListener('resize', onResize);
      resizeCleanup = () => window.removeEventListener('resize', onResize);
    }
    if (!keyCleanup) {
      const onKeyDown = e => {
        if (!active || !currentContainer || !currentContainer.isConnected) return;
        if (document.querySelector('[data-lightbox]')?.open) return;
        if (e.target.closest('input, textarea, select, [contenteditable]')) return;
        if (e.target.closest('[data-art-scrubber]')) return;
        const viewport = currentContainer.querySelector('[data-art-corridor]');
        if (!viewport) return;
        const step = Math.round(viewport.clientWidth * 0.45);
        if (e.key === 'ArrowRight') { e.preventDefault(); stopWheelGlide(); viewport.scrollBy({ left: step, behavior: reducedMotion() ? 'instant' : 'smooth' }); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); stopWheelGlide(); viewport.scrollBy({ left: -step, behavior: reducedMotion() ? 'instant' : 'smooth' }); }
        else if (e.key === 'Escape' && bgPopoverOpen) {
          bgPopoverOpen = false;
          const pop = currentContainer.querySelector('[data-art-bg-popover]');
          const tog = currentContainer.querySelector('[data-art-bg-toggle]');
          if (pop) pop.hidden = true;
          tog?.setAttribute('aria-expanded', 'false');
        }
      };
      document.addEventListener('keydown', onKeyDown);
      keyCleanup = () => document.removeEventListener('keydown', onKeyDown);
    }

    syncToggleButton();
    renderWorkspace();
  }

  function unmount({ resetActive = true } = {}) {
    stopWheelGlide();
    if (scrubRaf) { cancelAnimationFrame(scrubRaf); scrubRaf = 0; }
    activeDragCleanup?.(); activeDragCleanup = null;
    if (currentContainer) currentContainer.replaceChildren();
    currentContainer = null;
    if (resetActive) {
      setActive(false);
      currentAlbumId = null;
      draftCorridor = null;
      dirty = false;
      selectedItemId = null;
      selectedZoneId = null;
      bgPopoverOpen = false;
      savedScrollRatio = 0;
    }
    syncToggleButton();
  }

  function syncEditMode(nextEditing) {
    editing = Boolean(nextEditing);
    if (!editing) {
      selectedItemId = null;
      selectedZoneId = null;
      bgPopoverOpen = false;
    }
    if (active && currentContainer) renderWorkspace();
  }

  async function save() {
    if (!draftCorridor || !currentAlbumId) return true;
    if (!dirty) return true;
    if (!window.archiveEditor?.saveArtBook) return false;
    const payload = serializeCorridor(draftCorridor);
    const ok = await window.archiveEditor.saveArtBook(currentAlbumId, payload, { defaultView: draftDefaultView });
    if (ok) {
      dirty = false;
      const saveBtn = currentContainer?.querySelector('[data-art-save]');
      if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '已保存'; }
    }
    return ok;
  }

  // 监听顶栏艺术模式按钮点击
  document.addEventListener('click', event => {
    const toggleBtn = event.target.closest('[data-art-mode-toggle]');
    if (toggleBtn) toggle();
  });

  window.artBook = {
    isActive: () => active,
    setActive,
    toggle,
    syncToggleButton,
    warmAlbum: predecodeAlbumPhotos,
    mount,
    unmount,
    syncEditMode,
    isDirty: () => dirty,
    save,
    getState: () => ({
      active,
      editing,
      dirty,
      albumId: currentAlbumId,
      defaultView: draftDefaultView,
      corridor: draftCorridor ? serializeCorridor(draftCorridor) : null
    })
  };
})();
