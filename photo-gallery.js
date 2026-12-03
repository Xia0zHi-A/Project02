/* 「照片」页：推荐大图随滚动收拢进作品网格。独立模块，只通过 window.photoGallery.mount 与主脚本交互。
   结构：.pg-scene（高度 = 过渡距离 + 网格高度）内含 sticky 的 .pg-wrap。
   前 travel 像素的滚动中 .pg-wrap 由浏览器原生固定，脚本只把滚动进度映射到 transform/opacity，不做滚动补偿，因此不抖动。 */
(() => {
  'use strict';
  const SIZES = {
    S: { column: 210, gap: 12, min: 3 },
    M: { column: 330, gap: 20, min: 2 },
    L: { column: 520, gap: 28, min: 1 }
  };
  const STORAGE_KEY = 'xiaozhi-gallery-size';
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeInOut = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const easeOut = t => 1 - Math.pow(1 - t, 3);
  const pad2 = value => String(value).padStart(2, '0');
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  let instance = null;

  function readSize() {
    try { const value = localStorage.getItem(STORAGE_KEY); if (SIZES[value]) return value; } catch {}
    return 'M';
  }

  function orderPhotos(photos, config) {
    const byId = new Map(photos.map(photo => [photo.id, photo]));
    const ordered = [];
    for (const id of config.order || []) if (byId.has(id)) { ordered.push(byId.get(id)); byId.delete(id); }
    for (const photo of photos) if (byId.has(photo.id)) ordered.push(photo);
    const heroIndex = Math.max(0, ordered.findIndex(photo => photo.id === config.hero));
    const [hero] = ordered.splice(heroIndex, 1);
    return hero ? [hero, ...ordered] : ordered;
  }

  function mount(view, photos, open, { firstPhoto, title = '照片', gallery = null, allPhotoIds = null, editable = false } = {}) {
    instance?.destroy();
    const config = window.PHOTO_GALLERY || {};
    const saved = gallery && typeof gallery === 'object' ? gallery : null;
    const effectiveOrder = Array.isArray(saved?.order) && saved.order.length ? saved.order : (config.order || []);
    const effectiveHero = firstPhoto || saved?.hero || config.hero;
    const items = orderPhotos(photos, { ...config, order: effectiveOrder, hero: effectiveHero }).map(photo => {
      const size = config.sizes?.[photo.id] || (photo.width && photo.height ? [photo.width, photo.height] : null);
      return { photo, ratio: size ? size[1] / size[0] : 2 / 3, known: Boolean(size) };
    });
    document.body.classList.add('photo-gallery-mode');

    const root = document.createElement('section');
    root.className = `pg${editable ? ' is-editing' : ''}`;
    root.dataset.pg = '';
    root.setAttribute('aria-label', '摄影作品');
    if (!items.length) {
      root.innerHTML = '<p class="pg-empty">还没有照片。</p>';
      view.append(root);
      instance = { root, isDirty: () => false, save: () => Promise.resolve(true), destroy() { document.body.classList.remove('photo-gallery-mode'); instance = null; } };
      return;
    }
    const hero = items[0].photo;
    const editorBarMarkup = editable ? `
      <div class="pg-editor-bar" data-pg-editor-bar>
        <div class="pg-editor-left">
          <span class="pg-editor-status" data-pg-editor-status><span class="pg-editor-dot" aria-hidden="true"></span>编辑照片排序</span>
          <span class="pg-editor-hint" data-pg-editor-hint>拖动照片调整位置，点击「设为首图」选择第一张</span>
          <span class="editor-error" role="alert"></span>
        </div>
        <div class="pg-editor-actions">
          <button type="button" class="pg-editor-btn" data-pg-cancel>取消修改</button>
          <button type="button" class="pg-editor-btn pg-editor-primary" data-pg-save>保存修改</button>
        </div>
      </div>` : '';
    const tileMarkup = (item, index) => {
      const isHero = index === 0;
      const img = `<span class="pg-frame"><img src="${escape(item.photo.src)}" alt="${escape(item.photo.alt)}" decoding="async" ${editable ? 'draggable="false" ' : ''}${isHero ? 'fetchpriority="high" loading="eager"' : 'loading="lazy"'} /></span>`;
      const caption = `<span class="pg-caption"><span>${pad2(index + 1)}</span>${escape(item.photo.title)}</span>`;
      if (!editable) {
        return `<button type="button" class="pg-tile${isHero ? ' is-hero' : ''}" data-pg-tile="${index}" data-photo-id="${escape(item.photo.id)}" aria-label="查看照片：${escape(item.photo.title)}">${img}${caption}</button>`;
      }
      return `<div class="pg-tile${isHero ? ' is-hero' : ''}" role="group" tabindex="0" data-pg-tile="${index}" data-photo-id="${escape(item.photo.id)}" aria-label="${isHero ? '首图：' : '照片：'}${escape(item.photo.title)}">${img}<span class="pg-order-badge" data-pg-order aria-hidden="true">${pad2(index + 1)}</span><button type="button" class="pg-hero-btn" data-pg-set-hero="${escape(item.photo.id)}" aria-pressed="${isHero}" aria-label="${isHero ? '当前首图：' : '设为首图：'}${escape(item.photo.title)}">${isHero ? '★ 首图' : '设为首图'}</button>${caption}</div>`;
    };
    root.innerHTML = `
      <div class="pg-scene" data-pg-scene>
        <div class="pg-wrap" data-pg-wrap>
          <div class="pg-hero-meta" data-pg-meta aria-hidden="true">
            <span class="pg-hero-index">01 <span>/ ${pad2(items.length)}</span></span>
            <span class="pg-hero-title">${escape(hero.title)}<em>${escape(hero.note)}</em></span>
            <span class="pg-hero-hint">向下滚动 <span>↓</span></span>
          </div>
          ${editorBarMarkup}
          <div class="pg-toolbar" data-pg-toolbar>
            <p class="pg-heading">${escape(title)} <span lang="en">Photographs</span> <span class="pg-count">${pad2(items.length)}</span></p>
            <div class="pg-sizes" role="group" aria-label="照片尺寸">
              ${Object.keys(SIZES).map(key => `<button type="button" data-pg-size="${key}" aria-pressed="false" aria-label="${{ S: '小图', M: '中图', L: '大图' }[key]}">${key}</button>`).join('')}
            </div>
          </div>
          <div class="pg-grid" data-pg-grid>
            ${items.map(tileMarkup).join('')}
          </div>
        </div>
      </div>`;
    view.append(root);

    const scene = root.querySelector('[data-pg-scene]');
    const wrap = root.querySelector('[data-pg-wrap]');
    const grid = root.querySelector('[data-pg-grid]');
    const meta = root.querySelector('[data-pg-meta]');
    const toolbar = root.querySelector('[data-pg-toolbar]');
    const editorBar = root.querySelector('[data-pg-editor-bar]');
    const editorStatus = root.querySelector('[data-pg-editor-status]');
    const editorHint = root.querySelector('[data-pg-editor-hint]');
    const tiles = [...root.querySelectorAll('[data-pg-tile]')];
    const images = tiles.map(tile => tile.querySelector('img'));
    const ids = items.map(item => item.photo.id);
    const initialOrder = [...ids];
    const extraIds = Array.isArray(allPhotoIds) ? allPhotoIds.filter(id => !initialOrder.includes(id)) : [];
    let size = readSize();
    let layout = null;
    let current = 0;
    let target = 0;
    let frame = 0;
    let lastTime = 0;
    let settled = null;
    let viewport = { width: 0, height: 0 };
    let relayoutTimer = 0;
    let dirty = false;
    let suppressClickUntil = 0;
    let dragCleanup = null;

    function syncEditorBar(note = '') {
      if (!editorBar) return;
      editorBar.classList.toggle('is-dirty', dirty);
      if (editorStatus) {
        editorStatus.innerHTML = `<span class="pg-editor-dot" aria-hidden="true"></span>${dirty ? '编辑照片排序 · 未保存' : '编辑照片排序'}`;
      }
      if (editorHint && note) editorHint.textContent = note;
    }

    function syncTilesState(note = '') {
      ids.length = 0;
      items.forEach((item, index) => {
        const tile = tiles[index];
        const isHero = index === 0;
        ids.push(item.photo.id);
        tile.dataset.pgTile = String(index);
        tile.classList.toggle('is-hero', isHero);
        tile.setAttribute('aria-label', `${isHero ? '首图：' : '照片：'}${item.photo.title}`);
        const orderEl = tile.querySelector('[data-pg-order]');
        if (orderEl) orderEl.textContent = pad2(index + 1);
        const capIdx = tile.querySelector('.pg-caption span');
        if (capIdx) capIdx.textContent = pad2(index + 1);
        const heroBtn = tile.querySelector('[data-pg-set-hero]');
        if (heroBtn) {
          heroBtn.setAttribute('aria-pressed', String(isHero));
          heroBtn.textContent = isHero ? '★ 首图' : '设为首图';
          heroBtn.setAttribute('aria-label', `${isHero ? '当前首图：' : '设为首图：'}${item.photo.title}`);
        }
      });
      const currentHero = items[0]?.photo;
      if (currentHero && meta) {
        const titleEl = meta.querySelector('.pg-hero-title');
        if (titleEl) titleEl.innerHTML = `${escape(currentHero.title)}<em>${escape(currentHero.note)}</em>`;
      }
      dirty = ids.length !== initialOrder.length || ids.some((id, idx) => id !== initialOrder[idx]);
      syncEditorBar(note);
    }

    // 网格排版：最短列优先的瀑布流；推荐图位于中间、跨两列，作为过渡终点。
    function computeLayout() {
      const header = document.querySelector('.site-header');
      const top = header ? header.getBoundingClientRect().height : 0;
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      const pad = vw <= 760 ? 20 : vw <= 1100 ? 32 : 56;
      const width = grid.clientWidth || Math.min(vw, 1800) - pad * 2;
      const { column, min } = SIZES[size];
      const gap = vw <= 760 ? Math.round(SIZES[size].gap * 0.6) : SIZES[size].gap;
      const cols = Math.max(min, Math.round((width + gap) / (column + gap)));
      const colWidth = (width - gap * (cols - 1)) / cols;
      const span = cols >= 3 ? 2 : cols;
      const heights = new Array(cols).fill(0);
      const slots = [];
      items.forEach((item, index) => {
        if (index === 0) {
          const start = Math.floor((cols - span) / 2);
          const w = colWidth * span + gap * (span - 1);
          const h = w * item.ratio;
          slots.push({ x: start * (colWidth + gap), y: 0, w, h });
          for (let c = start; c < start + span; c++) heights[c] = h + gap;
          return;
        }
        let col = 0;
        for (let c = 1; c < cols; c++) if (heights[c] < heights[col] - 1) col = c;
        const h = colWidth * item.ratio;
        slots.push({ x: col * (colWidth + gap), y: heights[col], w: colWidth, h });
        heights[col] += h + gap;
      });
      const gridHeight = Math.max(...heights) - gap;
      const toolbarHeight = (editorBar ? editorBar.offsetHeight : 0) + toolbar.offsetHeight;
      const stage = vh - top;
      const gridTop = toolbarHeight;
      // 首屏：推荐图铺满导航下方，只在底部留一条说明文字的空间。
      const band = vw <= 760 ? 72 : 84;
      const heroStart = { x: 0, y: 12 - gridTop, w: width, h: Math.max(240, stage - 12 - band) };
      const travel = (reduceMotion.matches || editable) ? 0 : Math.round(stage * 1.05);
      return { top, pad, width, gap, cols, slots, gridHeight, gridTop, stage, heroStart, travel, vw, vh };
    }

    function applyLayout() {
      layout = computeLayout();
      root.style.setProperty('--pg-top', `${layout.top}px`);
      root.style.setProperty('--pg-pad', `${layout.pad}px`);
      root.style.setProperty('--pg-gap', `${layout.gap}px`);
      root.style.setProperty('--pg-meta-top', `${layout.gridTop + layout.heroStart.y + layout.heroStart.h}px`);
      grid.style.height = `${layout.gridHeight}px`;
      const wrapHeight = layout.gridTop + layout.gridHeight;
      scene.style.height = editable ? 'auto' : `${layout.travel + Math.max(wrapHeight, layout.stage)}px`;
      layout.slots.forEach((slot, index) => {
        const tile = tiles[index];
        tile.style.left = `${slot.x}px`;
        tile.style.top = `${slot.y}px`;
        tile.style.width = `${slot.w}px`;
        tile.style.height = `${slot.h}px`;
      });
      // 首屏内的照片参与「展开」，越靠近推荐图越早出现。
      const hero = layout.slots[0];
      const hx = hero.x + hero.w / 2;
      const hy = hero.y + hero.h / 2;
      const visibleBottom = layout.stage - layout.gridTop;
      const reach = Math.hypot(layout.width, visibleBottom) || 1;
      layout.motion = layout.slots.map((slot, index) => {
        if (index === 0) return null;
        if (slot.y > visibleBottom) return { offscreen: true };
        const distance = Math.hypot(slot.x + slot.w / 2 - hx, slot.y + slot.h / 2 - hy) / reach;
        return { delay: 0.12 + clamp(distance) * 0.38 };
      });
      root.querySelectorAll('[data-pg-size]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.pgSize === size)));
      root.dataset.size = size;
      viewport = { width: layout.vw, height: layout.vh };
      settled = null;
      target = progress();
      current = target;
      render(current);
    }

    function moveItem(fromIndex, toIndex, { animate = true, excludeTile = null, note = '' } = {}) {
      if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex || fromIndex >= items.length || toIndex >= items.length) return false;
      const shouldAnimate = animate && !reduceMotion.matches;
      const before = shouldAnimate
        ? new Map(tiles.filter(tile => tile !== excludeTile).map(tile => [tile, tile.getBoundingClientRect()]))
        : null;
      const [movedItem] = items.splice(fromIndex, 1);
      const [movedTile] = tiles.splice(fromIndex, 1);
      const [movedImage] = images.splice(fromIndex, 1);
      items.splice(toIndex, 0, movedItem);
      tiles.splice(toIndex, 0, movedTile);
      images.splice(toIndex, 0, movedImage);
      const refTile = tiles[toIndex + 1] || null;
      if (refTile) grid.insertBefore(movedTile, refTile);
      else grid.append(movedTile);
      syncTilesState(note);
      applyLayout();
      if (shouldAnimate && before) {
        for (const [tile, a] of before) {
          const b = tile.getBoundingClientRect();
          if (!b.width || !b.height || (a.bottom < -120 && b.bottom < -120) || (a.top > innerHeight + 120 && b.top > innerHeight + 120)) continue;
          const dx = a.left - b.left;
          const dy = a.top - b.top;
          const sx = a.width / b.width;
          const sy = a.height / b.height;
          if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) continue;
          tile.animate([
            { transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})` },
            { transform: 'none' }
          ], { duration: 360, easing: 'cubic-bezier(.22,.8,.24,1)', composite: 'replace' });
        }
      }
      return true;
    }

    async function saveDraft() {
      if (!editable || !window.archiveEditor?.saveGallery) return true;
      const fullOrder = [...ids, ...extraIds];
      const ok = await window.archiveEditor.saveGallery({ hero: ids[0] || null, order: fullOrder });
      if (ok) dirty = false;
      return Boolean(ok);
    }

    function bindDrag() {
      if (!editable || items.length < 2) return;
      grid.addEventListener('pointerdown', event => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        if (event.target.closest('[data-pg-set-hero], button')) return;
        const sourceTile = event.target.closest('.pg-tile');
        if (!sourceTile || !grid.contains(sourceTile)) return;
        dragCleanup?.();
        const pointerId = event.pointerId;
        const isTouch = event.pointerType === 'touch';
        const startX = event.clientX;
        const startY = event.clientY;
        const preDragIds = [...ids];
        let pointerX = startX, pointerY = startY;
        let started = false, ghost = null, offsetX = 0, offsetY = 0, lastSwapAt = 0, autoScrollFrame = 0, holdTimer = 0;

        const stopAutoScroll = () => {
          if (autoScrollFrame) { cancelAnimationFrame(autoScrollFrame); autoScrollFrame = 0; }
        };
        const tickAutoScroll = () => {
          autoScrollFrame = 0;
          if (!started) return;
          const margin = 76;
          let delta = 0;
          if (pointerY < margin) delta = -Math.ceil((margin - pointerY) / 7);
          else if (pointerY > innerHeight - margin) delta = Math.ceil((pointerY - (innerHeight - margin)) / 7);
          if (delta) {
            window.scrollBy(0, delta);
            tryReorder(pointerX, pointerY);
          }
          autoScrollFrame = requestAnimationFrame(tickAutoScroll);
        };
        const beginDrag = () => {
          if (started || !sourceTile.isConnected) return;
          started = true;
          const rect = sourceTile.getBoundingClientRect();
          offsetX = pointerX - rect.left;
          offsetY = pointerY - rect.top;
          ghost = document.createElement('div');
          ghost.className = 'editor-drag-ghost pg-drag-ghost';
          ghost.style.width = `${rect.width}px`;
          ghost.style.height = `${rect.height}px`;
          ghost.style.left = `${rect.left}px`;
          ghost.style.top = `${rect.top}px`;
          const srcImg = sourceTile.querySelector('img');
          if (srcImg) {
            const cloneImg = document.createElement('img');
            cloneImg.src = srcImg.currentSrc || srcImg.src;
            cloneImg.alt = '';
            ghost.append(cloneImg);
          }
          document.body.append(ghost);
          sourceTile.classList.add('is-dragging');
          document.body.classList.add('is-reordering');
          autoScrollFrame = requestAnimationFrame(tickAutoScroll);
        };
        const findSlotIndex = (clientX, clientY, fromIndex) => {
          if (!layout || !layout.slots) return -1;
          const gridRect = grid.getBoundingClientRect();
          const gx = clientX - gridRect.left;
          const gy = clientY - gridRect.top;
          for (let i = 0; i < layout.slots.length; i++) {
            if (i === fromIndex) continue;
            const s = layout.slots[i];
            if (gx >= s.x && gx <= s.x + s.w && gy >= s.y && gy <= s.y + s.h) return i;
          }
          const pad = Math.max(10, Math.round((layout.gap || 16) * 0.65));
          for (let i = 0; i < layout.slots.length; i++) {
            if (i === fromIndex) continue;
            const s = layout.slots[i];
            if (gx >= s.x - pad && gx <= s.x + s.w + pad && gy >= s.y - pad && gy <= s.y + s.h + pad) return i;
          }
          return -1;
        };
        const tryReorder = (x, y) => {
          const now = performance.now();
          if (now - lastSwapAt < 105) return;
          const fromIndex = tiles.indexOf(sourceTile);
          if (fromIndex < 0) return;
          const toIndex = findSlotIndex(x, y, fromIndex);
          if (toIndex < 0 || toIndex === fromIndex) return;
          if (moveItem(fromIndex, toIndex, { animate: true, excludeTile: sourceTile })) {
            lastSwapAt = now;
          }
        };
        const onPointerMove = moveEvent => {
          if (moveEvent.pointerId !== pointerId) return;
          pointerX = moveEvent.clientX;
          pointerY = moveEvent.clientY;
          if (!started) {
            const dist = Math.hypot(pointerX - startX, pointerY - startY);
            if (isTouch) {
              if (dist > 8) cleanup(false);
              return;
            }
            if (dist < 6) return;
            beginDrag();
          }
          if (started && ghost) {
            ghost.style.left = `${pointerX - offsetX}px`;
            ghost.style.top = `${pointerY - offsetY}px`;
            tryReorder(pointerX, pointerY);
          }
        };
        const onTouchMove = touchEvent => {
          if (started) touchEvent.preventDefault();
        };
        const onContextMenu = ctxEvent => {
          if (started || isTouch) ctxEvent.preventDefault();
        };
        const restoreOrder = () => {
          const byId = new Map(items.map((item, idx) => [item.photo.id, { item, tile: tiles[idx], image: images[idx] }]));
          items.length = 0; tiles.length = 0; images.length = 0;
          for (const id of preDragIds) {
            const entry = byId.get(id);
            if (!entry) continue;
            items.push(entry.item);
            tiles.push(entry.tile);
            images.push(entry.image);
            grid.append(entry.tile);
          }
          syncTilesState();
          applyLayout();
        };
        const cleanup = (revert = false) => {
          clearTimeout(holdTimer); holdTimer = 0;
          stopAutoScroll();
          window.removeEventListener('pointermove', onPointerMove);
          window.removeEventListener('pointerup', onPointerUp);
          window.removeEventListener('pointercancel', onPointerCancel);
          window.removeEventListener('touchmove', onTouchMove, { passive: false });
          window.removeEventListener('contextmenu', onContextMenu);
          if (dragCleanup === abort) dragCleanup = null;
          const wasStarted = started;
          const ghostRect = ghost ? ghost.getBoundingClientRect() : null;
          started = false;
          ghost?.remove(); ghost = null;
          sourceTile.classList.remove('is-dragging');
          document.body.classList.remove('is-reordering');
          if (!wasStarted) return;
          suppressClickUntil = performance.now() + 260;
          if (revert) { restoreOrder(); return; }
          if (ghostRect && sourceTile.isConnected && !reduceMotion.matches) {
            const finalRect = sourceTile.getBoundingClientRect();
            const dx = ghostRect.left - finalRect.left;
            const dy = ghostRect.top - finalRect.top;
            const sx = finalRect.width ? ghostRect.width / finalRect.width : 1;
            const sy = finalRect.height ? ghostRect.height / finalRect.height : 1;
            if (Math.abs(dx) > 1 || Math.abs(dy) > 1 || Math.abs(sx - 1) > 0.02 || Math.abs(sy - 1) > 0.02) {
              sourceTile.animate([
                { transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})` },
                { transform: 'none' }
              ], { duration: 220, easing: 'cubic-bezier(.22,.8,.24,1)' });
            }
          }
        };
        const onPointerUp = upEvent => { if (upEvent.pointerId === pointerId) cleanup(false); };
        const onPointerCancel = cancelEvent => { if (cancelEvent.pointerId === pointerId) cleanup(true); };
        const abort = () => cleanup(false);
        dragCleanup = abort;
        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('pointercancel', onPointerCancel);
        if (isTouch) {
          window.addEventListener('touchmove', onTouchMove, { passive: false });
          window.addEventListener('contextmenu', onContextMenu);
          holdTimer = setTimeout(() => { holdTimer = 0; beginDrag(); }, 220);
        }
      });
    }

    function progress() {
      if (!layout || !layout.travel) return 1;
      return clamp((layout.top - scene.getBoundingClientRect().top) / layout.travel);
    }

    function render(p) {
      const isSettled = p >= 0.999;
      if (isSettled && settled === true) return;
      if (isSettled) {
        settled = true;
        root.classList.add('is-settled');
        tiles.forEach((tile, index) => { tile.style.transform = ''; tile.style.opacity = ''; images[index].style.transform = ''; });
        meta.style.opacity = '0';
        meta.style.visibility = 'hidden';
        toolbar.style.opacity = '';
        toolbar.style.transform = '';
        return;
      }
      settled = false;
      root.classList.remove('is-settled');
      const { slots, heroStart, motion } = layout;
      const slot = slots[0];
      const e = easeInOut(clamp(p / 0.86));
      const rect = {
        x: lerp(heroStart.x, slot.x, e), y: lerp(heroStart.y, slot.y, e),
        w: lerp(heroStart.w, slot.w, e), h: lerp(heroStart.h, slot.h, e)
      };
      const sx = rect.w / slot.w;
      const sy = rect.h / slot.h;
      const k = Math.max(sx, sy);
      tiles[0].style.transform = `translate3d(${(rect.x - slot.x).toFixed(2)}px, ${(rect.y - slot.y).toFixed(2)}px, 0) scale(${sx.toFixed(5)}, ${sy.toFixed(5)})`;
      images[0].style.transform = `scale(${(k / sx).toFixed(5)}, ${(k / sy).toFixed(5)})`;
      const cx = rect.x + rect.w / 2;
      const cy = rect.y + rect.h / 2;
      for (let index = 1; index < tiles.length; index++) {
        const m = motion[index];
        const tile = tiles[index];
        if (m.offscreen) { tile.style.transform = ''; tile.style.opacity = p > 0.5 ? '' : '0'; continue; }
        const local = easeOut(clamp((p - m.delay) / (1 - m.delay)));
        const s = slots[index];
        const dx = (cx - (s.x + s.w / 2)) * (1 - local);
        const dy = (cy - (s.y + s.h / 2)) * (1 - local);
        const scale = lerp(0.72, 1, local);
        tile.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
        tile.style.opacity = clamp(local * 1.8).toFixed(3);
      }
      const metaFade = clamp(1 - p / 0.22);
      meta.style.visibility = metaFade > 0 ? 'visible' : 'hidden';
      meta.style.opacity = metaFade.toFixed(3);
      meta.style.transform = `translate3d(0, ${(p * 40).toFixed(2)}px, 0)`;
      const bar = clamp((p - 0.55) / 0.4);
      toolbar.style.opacity = bar.toFixed(3);
      toolbar.style.transform = `translate3d(0, ${((1 - bar) * 14).toFixed(2)}px, 0)`;
    }

    // 进度带少量阻尼：滚轮的离散跳动被平滑，触控板与触屏仍紧跟手指。
    function tick(time) {
      frame = 0;
      const dt = lastTime ? Math.min(64, time - lastTime) : 16;
      lastTime = time;
      const factor = 1 - Math.exp(-dt / 70);
      current += (target - current) * factor;
      if (Math.abs(target - current) < 0.0006) current = target;
      render(current);
      if (current !== target) frame = requestAnimationFrame(tick);
      else lastTime = 0;
    }

    function onScroll() {
      target = progress();
      if (!frame && target !== current) frame = requestAnimationFrame(tick);
    }

    function onResize() {
      const width = document.documentElement.clientWidth;
      // 手机地址栏伸缩只改变少量高度，不重排，避免滚动中跳动。
      if (width === viewport.width && Math.abs(window.innerHeight - viewport.height) < 120) return;
      clearTimeout(relayoutTimer);
      relayoutTimer = setTimeout(applyLayout, 120);
    }

    // S/M/L：FLIP 过渡。记录旧位置，重排后从旧位置平滑移到新位置；照片比例不变，等比缩放不变形。
    function setSize(next) {
      if (next === size || !SIZES[next]) return;
      const animate = settled && !reduceMotion.matches;
      const before = animate ? tiles.map(tile => tile.getBoundingClientRect()) : null;
      size = next;
      try { localStorage.setItem(STORAGE_KEY, size); } catch {}
      applyLayout();
      if (!animate) return;
      const after = tiles.map(tile => tile.getBoundingClientRect());
      tiles.forEach((tile, index) => {
        const a = before[index];
        const b = after[index];
        if (!b.width || (a.bottom < 0 && b.bottom < 0) || (a.top > innerHeight && b.top > innerHeight)) return;
        tile.animate([
          { transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width})` },
          { transform: 'none' }
        ], { duration: 620, easing: 'cubic-bezier(.22,.8,.24,1)', composite: 'replace' });
      });
    }

    function onClick(event) {
      if (event.target.closest('[data-pg-cancel]')) { window.archiveUI?.refresh?.(); return; }
      if (event.target.closest('[data-pg-save]')) { saveDraft(); return; }
      const heroButton = event.target.closest('[data-pg-set-hero]');
      if (heroButton && editable) {
        const index = ids.indexOf(heroButton.dataset.pgSetHero);
        if (index > 0) {
          const picked = items[index]?.photo?.title || '所选照片';
          moveItem(index, 0, { animate: true, note: `已将「${picked}」设为第一张，点击「保存修改」生效` });
        }
        return;
      }
      const sizeButton = event.target.closest('[data-pg-size]');
      if (sizeButton) { setSize(sizeButton.dataset.pgSize); return; }
      if (performance.now() < suppressClickUntil) return;
      const tile = event.target.closest('[data-pg-tile]');
      if (tile) open(ids[Number(tile.dataset.pgTile)], ids, { source: tile.querySelector('img') });
    }

    function onKeyDown(event) {
      if (!editable || (event.key !== 'Enter' && event.key !== ' ')) return;
      if (event.target.closest('button')) return;
      const tile = event.target.closest('[data-pg-tile]');
      if (!tile) return;
      event.preventDefault();
      open(ids[Number(tile.dataset.pgTile)], ids, { source: tile.querySelector('img') });
    }

    // 缺少尺寸数据的照片（例如编辑器导入）在加载后读取原始比例并重排一次。
    images.forEach((image, index) => {
      const itemRef = items[index];
      const ready = () => {
        image.closest('.pg-tile')?.classList.add('is-loaded');
        if (!itemRef.known && image.naturalWidth) {
          itemRef.ratio = image.naturalHeight / image.naturalWidth;
          itemRef.known = true;
          clearTimeout(relayoutTimer);
          relayoutTimer = setTimeout(applyLayout, 60);
        }
      };
      if (image.complete && image.naturalWidth) ready();
      else image.addEventListener('load', ready, { once: true });
    });

    bindDrag();
    root.addEventListener('click', onClick);
    root.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    reduceMotion.addEventListener('change', applyLayout);
    applyLayout();

    instance = {
      root,
      isDirty: () => dirty,
      save: saveDraft,
      destroy() {
        dragCleanup?.();
        dragCleanup = null;
        cancelAnimationFrame(frame);
        clearTimeout(relayoutTimer);
        window.removeEventListener('scroll', onScroll);
        window.removeEventListener('resize', onResize);
        reduceMotion.removeEventListener('change', applyLayout);
        document.body.classList.remove('photo-gallery-mode');
        instance = null;
      }
    };
  }

  // 路由切换到其他页面时（主脚本替换了视图内容）释放监听。
  document.addEventListener('archive:render', () => { if (instance && !instance.root.isConnected) instance.destroy(); });
  window.photoGallery = {
    mount,
    isDirty: () => Boolean(instance?.isDirty?.()),
    save: () => instance?.save?.() ?? Promise.resolve(true)
  };
})();
