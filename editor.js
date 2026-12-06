(async () => {
  'use strict';
  await window.archiveStore.ready;
  const store = window.archiveStore;
  const archive = window.ARCHIVE;
  const toggle = document.querySelector('[data-edit-toggle]');
  const categoryNav = document.querySelector('[data-collection-nav]');
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
  const uid = prefix => store.uid(prefix);
  const notice = document.createElement('div');
  notice.className = 'editor-notice'; notice.setAttribute('role', 'status'); notice.hidden = true;
  document.body.append(notice);
  const progressBox = document.createElement('div');
  progressBox.className = 'editor-progress';
  progressBox.hidden = true;
  progressBox.innerHTML = '<div class="editor-progress-head"><span class="editor-progress-label" data-progress-label></span><span class="editor-progress-pct" data-progress-pct>0%</span></div><div class="editor-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" data-progress-bar><div class="editor-progress-fill" data-progress-fill></div></div><p class="editor-progress-note" data-progress-note hidden></p>';
  document.body.append(progressBox);
  const progressLabel = progressBox.querySelector('[data-progress-label]');
  const progressPct = progressBox.querySelector('[data-progress-pct]');
  const progressBar = progressBox.querySelector('[data-progress-bar]');
  const progressFill = progressBox.querySelector('[data-progress-fill]');
  const progressNote = progressBox.querySelector('[data-progress-note]');
  let progressHideTimer = 0;
  function showProgress(label, percent, { note = '', retrying = false } = {}) {
    clearTimeout(progressHideTimer);
    const pct = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
    progressLabel.textContent = label || '处理中…';
    progressPct.textContent = `${pct}%`;
    progressBar.setAttribute('aria-valuenow', String(pct));
    progressFill.style.width = `${pct}%`;
    progressBox.classList.toggle('is-retrying', Boolean(retrying));
    progressNote.textContent = note;
    progressNote.hidden = !note;
    progressBox.hidden = false;
  }
  function hideProgress(delayMs = 0) {
    clearTimeout(progressHideTimer);
    if (delayMs > 0) {
      progressHideTimer = setTimeout(() => { progressBox.hidden = true; progressBox.classList.remove('is-retrying'); }, delayMs);
    } else {
      progressBox.hidden = true;
      progressBox.classList.remove('is-retrying');
    }
  }
  let uploadObserver = null, titleObserver = null, activeDragCleanup = null;
  let curatedDragCleanups = [];
  let enabled = false, draft = null, undo = null, busy = false, uploading = false, uploadGeneration = 0, exifDateGeneration = 0, suppressAlbumClickUntil = 0, suppressCuratedClickUntil = 0;
  let noticeTimer = 0, noticeHideTimer = 0;
  const NOTICE_DURATION = 2000;
  const NOTICE_FADE_MS = 320;
  function hideNotice(animate = true) {
    clearTimeout(noticeTimer); noticeTimer = 0;
    clearTimeout(noticeHideTimer); noticeHideTimer = 0;
    if (notice.hidden) return;
    if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      notice.classList.remove('is-visible', 'is-leaving');
      notice.hidden = true;
      return;
    }
    notice.classList.remove('is-visible');
    notice.classList.add('is-leaving');
    noticeHideTimer = setTimeout(() => {
      noticeHideTimer = 0;
      notice.classList.remove('is-leaving');
      notice.hidden = true;
    }, NOTICE_FADE_MS);
  }
  function message(text, allowUndo = false) {
    clearTimeout(noticeTimer); noticeTimer = 0;
    clearTimeout(noticeHideTimer); noticeHideTimer = 0;
    notice.innerHTML = `<span class="editor-notice-text">${esc(text)}</span><span class="editor-notice-actions">${allowUndo ? '<button type="button" class="editor-notice-undo" data-editor-undo>撤销</button>' : ''}<button type="button" class="editor-notice-close" data-notice-close aria-label="关闭提示"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5 11.5 11.5M11.5 4.5 4.5 11.5"/></svg></button></span>`;
    notice.classList.remove('is-leaving', 'is-visible');
    notice.hidden = false;
    void notice.offsetWidth;
    notice.classList.add('is-visible');
    noticeTimer = setTimeout(() => hideNotice(true), NOTICE_DURATION);
  }
  function error(text) {
    const target = document.querySelector('.editor-error');
    if (target) target.textContent = text; else if (text) message(text);
  }
  function controlsDisabled(disabled) {
    toggle.disabled = disabled;
    document.querySelector('[data-editor-done]')?.toggleAttribute('disabled', disabled);
    document.querySelectorAll('[data-album-form] button, [data-film-picker] button, [data-film-picker] input, [data-cover-picker] button, [data-cover-picker] input, #about-form button, [data-about-photo-manager] button, [data-about-block-card] button, [data-about-block-card] input, [data-about-block-card] textarea, [data-about-block-card] select, [data-pg-editor-bar] button, [data-pg-set-hero], [data-inline-field], [data-remove-photo], [data-set-cover], [data-upload-button], [data-remove-tag]').forEach(control=>control.disabled=disabled);
    document.querySelectorAll('[data-delete-home-album], [data-star-home-album], [data-curate-home-album], [data-hide-home-album]').forEach(badge => badge.setAttribute('aria-disabled', String(disabled)));
  }
  async function commit(next, text, canUndo = false, { keepView = false, onUploaded = null, showBar = false, silent = false } = {}) {
    if (busy || uploading) return false;
    busy = true; controlsDisabled(true);
    error('');
    const previous = store.snapshot();
    const pendingUploads = next.photos.filter(p => typeof p.src === 'string' && p.src.startsWith('data:image/')).length
      + (next.about && typeof next.about.image === 'string' && next.about.image.startsWith('data:image/') ? 1 : 0);
    const shouldShowBar = showBar || pendingUploads > 0;
    if (shouldShowBar) showProgress(pendingUploads > 0 ? `正在准备上传 ${pendingUploads} 张照片…` : '正在保存相册…', 2);
    let succeeded = false;
    try {
      await store.commit(next, {
        onProgress: (status, detail) => {
          if (shouldShowBar || detail?.phase === 'upload') {
            const pct = detail?.percent ?? (detail?.phase === 'done' ? 100 : 50);
            showProgress(status, pct, { note: detail?.note || '', retrying: Boolean(detail?.retrying) });
          }
        },
        onUploaded
      });
      succeeded = true;
      if (shouldShowBar) showProgress('保存完成', 100);
      undo = canUndo ? previous : null;
      if (keepView && window.archiveUI.syncPhotos) window.archiveUI.syncPhotos();
      else window.archiveUI.refresh();
      if (!silent && text) message(text, canUndo);
      return true;
    } catch(e) {
      const msg = e.message || '未知错误';
      error(msg.startsWith('保存失败') ? msg : `保存失败：${msg}`);
      return false;
    }
    finally {
      busy = false;
      controlsDisabled(false);
      hideProgress(succeeded && shouldShowBar ? 420 : 0);
    }
  }
  function setMode(value) {
    if (busy || uploading) return;
    enabled = value;
    document.body.classList.toggle('edit-mode', enabled);
    toggle.setAttribute('aria-checked', String(enabled));
    categoryNav.querySelector('.category-inline-form')?.remove();
    document.querySelector('meta[name="theme-color"]').content = enabled ? '#191a1b' : '#f6f6f6';
    if (window.artBook?.isActive?.()) {
      const state = window.artBook.getState?.();
      const curAlbum = state?.albumId ? archive.albums.find(a => a.id === state.albumId) : null;
      if (!enabled && curAlbum?.hidden) {
        window.archiveUI.refresh();
      } else {
        window.artBook.syncEditMode(enabled);
      }
      document.dispatchEvent(new Event('archive:mode'));
      return;
    }
    window.archiveUI.refresh();
    document.dispatchEvent(new Event('archive:mode'));
  }
  toggle.disabled = false;
  toggle.addEventListener('click',()=>setMode(!enabled));
  const done = document.createElement('button');
  done.type = 'button';
  done.className = 'editor-done';
  done.dataset.editorDone = '';
  done.textContent = '完成';
  toggle.parentElement.append(done);
  async function completeEditing() {
    if (busy || uploading) return false;
    if (window.artBook?.isDirty?.()) {
      const saved = await window.artBook.save();
      if (!saved) return false;
    }
    if (window.photoGallery?.isDirty?.()) {
      const saved = await window.photoGallery.save();
      if (!saved) return false;
    }
    const aboutForm = document.querySelector('#about-form');
    if (aboutForm && !await saveAbout(aboutForm)) return false;
    const form = document.querySelector('[data-album-form]');
    if (form) {
      if (!form.reportValidity()) return false;
      if (!await saveAlbum({ preventDefault() {}, currentTarget: form })) return false;
    }
    setMode(false);
    return true;
  }
  done.addEventListener('click', completeEditing);
  window.archiveEditor = {
    complete: completeEditing,
    async saveGallery(gallery) {
      if (!enabled) throw Error('仅编辑模式可调整照片排序');
      const next = store.snapshot();
      const validIds = new Set(next.albums.flatMap(album => album.photos || []));
      const seen = new Set();
      const order = [];
      for (const id of Array.isArray(gallery?.order) ? gallery.order : []) {
        if (validIds.has(id) && !seen.has(id)) {
          seen.add(id);
          order.push(id);
        }
      }
      const hero = typeof gallery?.hero === 'string' && validIds.has(gallery.hero)
        ? gallery.hero
        : (order[0] || null);
      next.gallery = { hero, order };
      return commit(next, '照片排序已保存。', false);
    },
    async savePhotoTags(id, tags, { silent = false } = {}) {
      if (!enabled) throw Error('仅编辑模式可修改照片关键词');
      const next = store.snapshot();
      const photo = next.photos.find(item => item.id === id);
      if (!photo) return false;
      photo.tags = tags;
      return commit(next, '照片关键词已保存。', false, { keepView: Boolean(document.querySelector('[data-lightbox]')?.open), silent });
    },
    async savePhotoExif(id, exif) {
      if (!enabled) throw Error('仅编辑模式可修改 EXIF 信息');
      const next = store.snapshot();
      const photo = next.photos.find(item => item.id === id);
      if (!photo) return false;
      const merged = { ...exif };
      if (photo.exif?.date && !merged.date) merged.date = photo.exif.date;
      photo.exif = merged;
      return commit(next, 'EXIF 信息已保存。', false, { keepView: Boolean(document.querySelector('[data-lightbox]')?.open) });
    },
    async saveArtBook(albumId, artBook, options = {}) {
      if (!enabled) throw Error('仅编辑模式可保存艺术相册');
      const next = store.snapshot();
      const target = next.albums.find(item => item.id === albumId);
      if (!target) return false;
      target.artBook = artBook;
      if (options.defaultView === 'corridor') target.defaultView = 'corridor';
      else if (options.defaultView === 'sheet') delete target.defaultView;
      return commit(next, '艺术展览已保存。', false, { keepView: true });
    }
  };
  function removeAlbumFromState(state, id) {
    const target = state.albums.find(album => album.id === id);
    if (!target) return false;
    state.albums = state.albums.filter(album => album.id !== id);
    normalizeCuratedSlots(state.albums);
    const usedElsewhere = new Set(state.albums.flatMap(album => album.photos));
    const drop = new Set((target.photos || []).filter(photoId => !usedElsewhere.has(photoId)));
    if (drop.size) {
      state.photos = state.photos.filter(photo => !drop.has(photo.id));
      if (state.gallery) {
        if (Array.isArray(state.gallery.order)) {
          state.gallery.order = state.gallery.order.filter(photoId => !drop.has(photoId));
        }
        if (state.gallery.hero && drop.has(state.gallery.hero)) {
          state.gallery.hero = state.gallery.order?.[0] || null;
        }
      }
    }
    return true;
  }
  document.addEventListener('archive:render',mount);
  document.addEventListener('click',async event=>{
    if (!enabled || !event.target.closest('[data-new-album]') || busy) return;
    const state=store.snapshot();
    const album={id:uid('album'),title:'未命名相册',english:'',description:'',collection:(archive.collections.find(c=>c.title==='暂未分类')||archive.collections[0]).id,cover:null,photos:[],tags:[],date:dateString(today()),month:today()[1]};
    state.albums.push(album);
    if(await commit(state,'新相册已创建，可在本页编辑。',true)) location.hash=`#album/${encodeURIComponent(album.id)}`;
  });
  document.addEventListener('click',event=>{
    if(enabled && event.target.closest('.album-sheet-photo')) { event.preventDefault(); event.stopImmediatePropagation(); }
  },true);
  async function deleteHomeAlbum(badge, event) {
    if (!enabled || !badge) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (busy || uploading) return;
    const id = badge.dataset.deleteHomeAlbum;
    const state = store.snapshot();
    if (!removeAlbumFromState(state, id)) return;
    await commit(state, '相册及相册内照片已删除。', true);
  }
  const MAX_CURATED_ALBUMS = 6;
  function resolveCuratedSlotArray(albumsList) {
    if (window.albumBooks?.resolveCuratedSlots) {
      return window.albumBooks.resolveCuratedSlots(albumsList);
    }
    const slots = Array(MAX_CURATED_ALBUMS).fill(null);
    const curated = (albumsList || []).filter(a => a && a.curated === true).slice(0, MAX_CURATED_ALBUMS);
    const overflow = [];
    for (const item of curated) {
      const idx = item.curatedOrder;
      if (Number.isInteger(idx) && idx >= 0 && idx < MAX_CURATED_ALBUMS && !slots[idx]) slots[idx] = item;
      else overflow.push(item);
    }
    for (const item of overflow) {
      const free = slots.indexOf(null);
      if (free >= 0) slots[free] = item;
    }
    return slots;
  }
  function firstFreeCuratedSlot(albumsList, excludeId = null) {
    const used = new Set();
    for (const item of (albumsList || [])) {
      if (!item || item.id === excludeId || item.curated !== true) continue;
      if (Number.isInteger(item.curatedOrder) && item.curatedOrder >= 0 && item.curatedOrder < MAX_CURATED_ALBUMS) {
        used.add(item.curatedOrder);
      }
    }
    for (let i = 0; i < MAX_CURATED_ALBUMS; i++) {
      if (!used.has(i)) return i;
    }
    return 0;
  }
  // 规范化精选相册槽位编号（0..5）：保留各相册已选定的样式槽位，仅清理越界/重复或非精选残留。
  function normalizeCuratedSlots(albumsList) {
    const slots = resolveCuratedSlotArray(albumsList);
    const assigned = new Map();
    slots.forEach((item, idx) => { if (item) assigned.set(item.id, idx); });
    for (const item of (albumsList || [])) {
      if (item.curated === true && assigned.has(item.id)) item.curatedOrder = assigned.get(item.id);
      else delete item.curatedOrder;
    }
  }
  async function toggleHomeAlbumStar(badge, event) {
    if (!enabled || !badge) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (busy || uploading) return;
    const id = badge.dataset.starHomeAlbum;
    const state = store.snapshot();
    const target = state.albums.find(album => album.id === id);
    if (!target) return;
    const nextStarred = !target.starred;
    if (nextStarred) target.starred = true;
    else delete target.starred;
    await commit(state, nextStarred ? '已星标该相册。' : '已取消星标。', false);
  }
  async function toggleHomeAlbumCurated(badge, event) {
    if (!enabled || !badge) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (busy || uploading) return;
    const id = badge.dataset.curateHomeAlbum;
    const state = store.snapshot();
    const target = state.albums.find(album => album.id === id);
    if (!target) return;
    const nextCurated = !target.curated;
    if (nextCurated) {
      const currentCount = state.albums.filter(album => album.id !== id && album.curated === true).length;
      if (currentCount >= MAX_CURATED_ALBUMS) {
        message(`精选相册最多只能添加 ${MAX_CURATED_ALBUMS} 本，请先取消其他精选相册。`);
        return;
      }
      target.curated = true;
      target.curatedOrder = firstFreeCuratedSlot(state.albums, id);
    } else {
      delete target.curated;
      delete target.curatedOrder;
    }
    normalizeCuratedSlots(state.albums);
    await commit(state, nextCurated ? '已加入精选相册。' : '已移出精选相册。', false);
  }
  async function toggleHomeAlbumHidden(badge, event) {
    if (!enabled || !badge) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (busy || uploading) return;
    const id = badge.dataset.hideHomeAlbum;
    const state = store.snapshot();
    const target = state.albums.find(album => album.id === id);
    if (!target) return;
    const nextHidden = !target.hidden;
    if (nextHidden) target.hidden = true;
    else delete target.hidden;
    await commit(state, nextHidden ? '相册及相册内照片已隐藏（仅编辑模式可见）。' : '相册及相册内照片已恢复公开显示。', false);
  }
  document.addEventListener('click', event => {
    if (performance.now() < suppressCuratedClickUntil && event.target.closest('.curated-card')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    const deleteBadge = event.target.closest('[data-delete-home-album]');
    if (deleteBadge && enabled) { deleteHomeAlbum(deleteBadge, event); return; }
    const starBadge = event.target.closest('[data-star-home-album]');
    if (starBadge && enabled) { toggleHomeAlbumStar(starBadge, event); return; }
    const curateBadge = event.target.closest('[data-curate-home-album]');
    if (curateBadge && enabled) { toggleHomeAlbumCurated(curateBadge, event); return; }
    const hideBadge = event.target.closest('[data-hide-home-album]');
    if (hideBadge && enabled) toggleHomeAlbumHidden(hideBadge, event);
  }, true);
  document.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const deleteBadge = event.target.closest('[data-delete-home-album]');
    if (deleteBadge && enabled) { deleteHomeAlbum(deleteBadge, event); return; }
    const starBadge = event.target.closest('[data-star-home-album]');
    if (starBadge && enabled) { toggleHomeAlbumStar(starBadge, event); return; }
    const curateBadge = event.target.closest('[data-curate-home-album]');
    if (curateBadge && enabled) { toggleHomeAlbumCurated(curateBadge, event); return; }
    const hideBadge = event.target.closest('[data-hide-home-album]');
    if (hideBadge && enabled) toggleHomeAlbumHidden(hideBadge, event);
  }, true);
  function today() { const now=new Date();return [now.getFullYear(),now.getMonth()+1,now.getDate()]; }
  function dateString(date) {return `${date[0]}-${String(date[1]).padStart(2,'0')}-${String(date[2]).padStart(2,'0')}`;}
  function field(name,value,extra='') {return `<input data-inline-field form="inline-album-form" name="${name}" value="${esc(value)}" ${extra}>`;}
  function parseTags(raw) {
    return [...new Set(String(raw || '').split(/[,，#\s]+/).map(value => value.trim()).filter(Boolean))];
  }
  // 主页编辑模式：拖拽精选相册到 6 个固定样式槽位（含占位提示或已有相册），松手后立即应用目标位置杂志样式并保存。
  function bindCuratedDrag(grid) {
    if (!grid || grid.dataset.curatedDragBound) return;
    grid.dataset.curatedDragBound = 'true';
    const abort = new AbortController();
    grid.addEventListener('pointerdown', event => {
      if (!enabled || busy || uploading) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (event.target.closest('[data-delete-home-album], [data-star-home-album], [data-curate-home-album], [data-hide-home-album]')) return;
      const sourceEl = event.target.closest('.curated-card');
      if (!sourceEl || !grid.contains(sourceEl)) return;
      const slotsNow = [...grid.querySelectorAll('[data-curated-slot]')];
      if (slotsNow.length < 2) return;
      const sourceAlbumId = sourceEl.dataset.album;
      const sourceSlotIdx = Number(sourceEl.dataset.curatedSlot);
      if (!sourceAlbumId || !Number.isInteger(sourceSlotIdx)) return;
      activeDragCleanup?.();
      const pointerId = event.pointerId;
      const isTouch = event.pointerType === 'touch';
      const startX = event.clientX;
      const startY = event.clientY;
      let started = false, ghost = null, offsetX = 0, offsetY = 0, holdTimer = 0;
      let hoveredSlotEl = null;

      const setHoveredSlot = next => {
        if (hoveredSlotEl === next) return;
        hoveredSlotEl?.classList.remove('is-drop-target');
        hoveredSlotEl = next;
        hoveredSlotEl?.classList.add('is-drop-target');
      };

      const beginDrag = () => {
        if (started) return;
        started = true;
        const rect = sourceEl.getBoundingClientRect();
        offsetX = startX - rect.left;
        offsetY = startY - rect.top;
        ghost = sourceEl.cloneNode(true);
        ghost.className = `${sourceEl.className} curated-drag-ghost`;
        ghost.removeAttribute('href');
        ghost.setAttribute('aria-hidden', 'true');
        ghost.style.width = `${rect.width}px`;
        ghost.style.height = `${rect.height}px`;
        ghost.style.left = `${rect.left}px`;
        ghost.style.top = `${rect.top}px`;
        document.body.append(ghost);
        sourceEl.classList.add('is-dragging');
        document.body.classList.add('is-reordering');
      };

      const findTarget = (x, y) => {
        const nodes = [...grid.querySelectorAll('[data-curated-slot]')];
        for (const node of nodes) {
          if (node === sourceEl) continue;
          const r = node.getBoundingClientRect();
          if (x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 8 && y <= r.bottom + 8) return node;
        }
        return null;
      };

      const onPointerMove = e => {
        if (e.pointerId !== pointerId) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (!started) {
          if (isTouch) {
            if (Math.hypot(dx, dy) > 10) { cleanup(false, true); return; }
            return;
          }
          if (Math.hypot(dx, dy) < 6) return;
          beginDrag();
        }
        if (e.cancelable) e.preventDefault();
        if (ghost) {
          ghost.style.left = `${e.clientX - offsetX}px`;
          ghost.style.top = `${e.clientY - offsetY}px`;
        }
        setHoveredSlot(findTarget(e.clientX, e.clientY));
      };

      const onTouchMove = e => { if (started && e.cancelable) e.preventDefault(); };
      const onContextMenu = e => { if (started) e.preventDefault(); };

      const cleanup = async (saveOrder, revertOrder, endPos = null) => {
        clearTimeout(holdTimer); holdTimer = 0;
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerCancel);
        window.removeEventListener('touchmove', onTouchMove, { passive: false });
        window.removeEventListener('contextmenu', onContextMenu);
        if (activeDragCleanup === abortCleanup) activeDragCleanup = null;
        const wasStarted = started;
        const dropTarget = endPos ? (findTarget(endPos.x, endPos.y) || hoveredSlotEl) : hoveredSlotEl;
        started = false;
        setHoveredSlot(null);
        ghost?.remove(); ghost = null;
        sourceEl.classList.remove('is-dragging');
        document.body.classList.remove('is-reordering');
        if (!wasStarted) return;
        suppressCuratedClickUntil = performance.now() + 260;
        if (revertOrder || !saveOrder || !dropTarget) return;
        const targetSlotIdx = Number(dropTarget.dataset.curatedSlot);
        if (!Number.isInteger(targetSlotIdx) || targetSlotIdx < 0 || targetSlotIdx >= MAX_CURATED_ALBUMS || targetSlotIdx === sourceSlotIdx) return;
        const state = store.snapshot();
        const slots = resolveCuratedSlotArray(state.albums);
        const srcAlbum = state.albums.find(a => a.id === sourceAlbumId && a.curated === true);
        if (!srcAlbum) return;
        const occupant = slots[targetSlotIdx];
        srcAlbum.curatedOrder = targetSlotIdx;
        if (occupant && occupant.id !== srcAlbum.id) {
          const dstAlbum = state.albums.find(a => a.id === occupant.id && a.curated === true);
          if (dstAlbum) dstAlbum.curatedOrder = sourceSlotIdx;
        }
        normalizeCuratedSlots(state.albums);
        await commit(state, `已应用样式 ${String(targetSlotIdx + 1).padStart(2, '0')}。`, false);
      };

      const onPointerUp = e => { if (e.pointerId === pointerId) cleanup(true, false, { x: e.clientX, y: e.clientY }); };
      const onPointerCancel = e => { if (e.pointerId === pointerId) cleanup(false, true); };
      const abortCleanup = () => cleanup(false, true);
      activeDragCleanup = abortCleanup;
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerCancel);
      if (isTouch) {
        window.addEventListener('touchmove', onTouchMove, { passive: false });
        window.addEventListener('contextmenu', onContextMenu);
        holdTimer = setTimeout(() => { holdTimer = 0; beginDrag(); }, 220);
      }
    }, { signal: abort.signal });
    curatedDragCleanups.push(() => { abort.abort(); delete grid.dataset.curatedDragBound; });
  }

  function mount() {
    activeDragCleanup?.(); activeDragCleanup = null;
    while (curatedDragCleanups.length) curatedDragCleanups.pop()();
    uploadObserver?.disconnect();
    titleObserver?.disconnect(); titleObserver = null;
    uploadGeneration++; exifDateGeneration++; uploading=false; draft=null; aboutDraft=null; aboutBlocksDraft=null; controlsDisabled(busy);
    if (!busy) hideProgress();
    if (enabled) {
      document.querySelectorAll('[data-curated-grid]').forEach(bindCuratedDrag);
    }
    if (window.artBook?.isActive?.()) {
      window.artBook.syncEditMode(enabled);
      return;
    }
    const sheet=document.querySelector('[data-album-sheet]');
    if (enabled && document.querySelector('[data-about-image]')) mountAbout();
    if(!enabled || !sheet) return;
    const album=archive.albums.find(a=>a.id===sheet.dataset.albumSheet);
    if(!album) return;
    const date=album.date?album.date.split('-').map(Number):today();
    if(!album.date && album.month) {date[1]=album.month;date[2]=1;}
    const initialFolded = typeof album.folded === 'boolean'
      ? album.folded
      : Boolean(window.albumBooks?.defaultFolded?.(album, archive.albums));
    draft={album:structuredClone(album),date,added:[],folded:initialFolded,foldedTouched:typeof album.folded === 'boolean',starred:Boolean(album.starred),curated:Boolean(album.curated),hidden:Boolean(album.hidden),defaultView:album.defaultView === 'corridor' ? 'corridor' : 'sheet',firstExifDate:''};
    const toolbar=document.createElement('form');
    toolbar.id='inline-album-form'; toolbar.dataset.albumForm=''; toolbar.className='inline-album-toolbar';
    toolbar.innerHTML='<span class="editor-error" role="alert"></span><button type="button" class="editor-action editor-exif-sync" data-sync-exif-date hidden title="按第一张照片的 EXIF 拍摄日期同步相册日期">同步首图日期</button><button type="button" class="editor-action editor-cover-toggle" data-cover-picker-toggle aria-expanded="false" hidden title="自定义相册封面的毛玻璃配色与随机分布"><span class="editor-cover-dot" data-cover-dot aria-hidden="true"></span>封面配色</button><button type="button" class="editor-action editor-hide-toggle" data-hide-toggle aria-pressed="false" title="隐藏该相册及相册内照片，仅在编辑模式可见"></button><button type="button" class="editor-action editor-star-toggle" data-star-toggle aria-pressed="false" title="星标该相册，封面右下角盖星标印章且侧封标题变为金色"></button><button type="button" class="editor-action editor-curated-toggle" data-curated-toggle aria-pressed="false" title="加入精选相册分类并置顶展示（最多 6 本）"></button><button type="button" class="editor-action editor-fold-toggle" data-fold-toggle aria-pressed="false" title="切换该相册在主页书架上的默认折叠或展开状态"></button><button type="button" class="editor-action editor-view-toggle" data-default-view-toggle aria-pressed="false" title="选择从主页进入该相册时的默认呈现形式（图片平铺或艺术走廊）"></button><button type="button" class="editor-action editor-danger" data-delete-album>删除相册</button><button type="button" class="editor-action" data-editor-cancel>取消修改</button><button type="submit" class="editor-action editor-primary">保存修改</button>';
    const bar=document.querySelector('.album-sheet-bar');
    if (bar) bar.append(toolbar); else sheet.before(toolbar);
    const exifSyncBtn = toolbar.querySelector('[data-sync-exif-date]');
    exifSyncBtn.addEventListener('click', () => {
      if (busy || uploading || !draft?.firstExifDate) return;
      applyDateString(draft.firstExifDate, { notify: true });
    });
    const hideToggle = toolbar.querySelector('[data-hide-toggle]');
    const syncHideToggle = () => {
      hideToggle.setAttribute('aria-pressed', String(draft.hidden));
      hideToggle.textContent = draft.hidden ? '已隐藏' : '隐藏相册';
    };
    hideToggle.addEventListener('click', () => {
      if (busy || uploading) return;
      draft.hidden = !draft.hidden;
      syncHideToggle();
    });
    syncHideToggle();
    const starToggle = toolbar.querySelector('[data-star-toggle]');
    const syncStarToggle = () => {
      starToggle.setAttribute('aria-pressed', String(draft.starred));
      starToggle.textContent = draft.starred ? '★ 已星标' : '☆ 星标';
    };
    starToggle.addEventListener('click', () => {
      if (busy || uploading) return;
      draft.starred = !draft.starred;
      syncStarToggle();
    });
    syncStarToggle();
    const curatedToggle = toolbar.querySelector('[data-curated-toggle]');
    const syncCuratedToggle = () => {
      curatedToggle.setAttribute('aria-pressed', String(draft.curated));
      curatedToggle.textContent = draft.curated ? '✦ 已加入精选' : '✧ 精选相册';
    };
    curatedToggle.addEventListener('click', () => {
      if (busy || uploading) return;
      if (!draft.curated) {
        const otherCurated = archive.albums.filter(item => item.id !== album.id && item.curated === true).length;
        if (otherCurated >= MAX_CURATED_ALBUMS) {
          message(`精选相册最多只能添加 ${MAX_CURATED_ALBUMS} 本，请先取消其他精选相册。`);
          return;
        }
      }
      draft.curated = !draft.curated;
      syncCuratedToggle();
    });
    syncCuratedToggle();
    const foldToggle = toolbar.querySelector('[data-fold-toggle]');
    const syncFoldToggle = () => {
      const col = document.querySelector('[data-album-summary] select')?.value || album.collection;
      foldToggle.hidden = Boolean(window.filmRoll?.isFilm({ collection: col }));
      foldToggle.setAttribute('aria-pressed', String(draft.folded));
      foldToggle.textContent = draft.folded ? '主页：折叠' : '主页：展开';
    };
    foldToggle.addEventListener('click', () => {
      if (busy || uploading) return;
      draft.folded = !draft.folded;
      draft.foldedTouched = true;
      syncFoldToggle();
    });
    const viewToggle = toolbar.querySelector('[data-default-view-toggle]');
    const syncViewToggle = () => {
      const isCorridor = draft.defaultView === 'corridor';
      viewToggle.setAttribute('aria-pressed', String(isCorridor));
      viewToggle.textContent = isCorridor ? '进入：艺术走廊' : '进入：图片平铺';
    };
    viewToggle.addEventListener('click', () => {
      if (busy || uploading) return;
      draft.defaultView = draft.defaultView === 'corridor' ? 'sheet' : 'corridor';
      syncViewToggle();
    });
    syncViewToggle();
    document.querySelector('[data-page-title]').innerHTML=`<textarea data-inline-field form="inline-album-form" name="title" aria-label="相册名称" maxlength="100" rows="1" required>${esc(album.title)}</textarea>`;
    document.querySelector('[data-album-summary]').innerHTML=`<select data-inline-field form="inline-album-form" name="collection" aria-label="所属分类">${archive.collections.map(c=>`<option value="${esc(c.id)}" ${c.id===album.collection?'selected':''}>${esc(c.title)}</option>`).join('')}</select>`;
    document.querySelector('[data-album-summary] select').addEventListener('change', syncFoldToggle);
    syncFoldToggle();
    const titleField=document.querySelector('[data-page-title] textarea');
    const resizeTitle = () => {
      if (!titleField.isConnected) return;
      titleField.style.height = 'auto';
      titleField.style.height = `${Math.max(38, titleField.scrollHeight)}px`;
    };
    titleField.addEventListener('input', resizeTitle);
    titleObserver = new ResizeObserver(resizeTitle);
    titleObserver.observe(titleField);
    resizeTitle();
    filmPicker(sheet, album);
    coverPicker(sheet, album);
    const keywords=document.querySelector('[data-album-keywords]');
    keywords.hidden=false;
    keywords.classList.remove('empty-edit-slot');
    keywords.style.removeProperty('height');
    keywords.innerHTML=`<div class="inline-tags-card"><div class="inline-field-head"><span class="inline-field-label">关键词</span><span class="inline-field-hint">空格分隔</span></div><div class="inline-tag-chips" data-tag-chips hidden></div><label class="inline-tags-input-row"><span class="inline-tags-hash" aria-hidden="true">#</span>${field('tags',(album.tags||[]).join(' '),'aria-label="关键词" placeholder="添加关键词，如 胶片 海边" maxlength="500" autocomplete="off"')}</label></div>`;
    const tagsInput = keywords.querySelector('input[name="tags"]');
    const tagChips = keywords.querySelector('[data-tag-chips]');
    const syncTagChips = () => {
      const list = parseTags(tagsInput.value);
      tagChips.hidden = list.length === 0;
      tagChips.innerHTML = list.map(tag => `<span class="inline-tag-chip"><span>#${esc(tag)}</span><button type="button" data-remove-tag="${esc(tag)}" aria-label="移除关键词：${esc(tag)}">×</button></span>`).join('');
    };
    tagsInput.addEventListener('input', syncTagChips);
    tagChips.addEventListener('click', event => {
      const btn = event.target.closest('[data-remove-tag]');
      if (!btn || busy || uploading) return;
      const drop = btn.dataset.removeTag;
      const rest = parseTags(tagsInput.value).filter(tag => tag !== drop);
      tagsInput.value = rest.join(' ');
      syncTagChips();
      tagsInput.focus();
    });
    syncTagChips();
    const description=document.querySelector('[data-album-description]');
    description.hidden=false;
    description.classList.remove('empty-edit-slot');
    const cleanDesc = album.description==='月引导栏空白测试相册'?'':album.description||'';
    description.innerHTML=`<div class="inline-desc-card"><div class="inline-field-head"><label class="inline-field-label" for="inline-album-desc">相册简介</label><span class="inline-field-hint" data-desc-count>${cleanDesc.length ? `${cleanDesc.length} / 2000` : '选填'}</span></div><textarea id="inline-album-desc" data-inline-field form="inline-album-form" name="description" aria-label="相册简介" maxlength="2000" placeholder="写一点关于这组照片的文字…">${esc(cleanDesc)}</textarea></div>`;
    const descField = description.querySelector('textarea');
    const descCount = description.querySelector('[data-desc-count]');
    descField.addEventListener('input', () => {
      const len = descField.value.trim().length;
      descCount.textContent = len ? `${descField.value.length} / 2000` : '选填';
    });
    const wheels=document.createElement('div'); wheels.className='inline-date-wheels';
    wheels.innerHTML=['YEAR','MONTH','DAY'].map((label,index)=>`<div class="date-wheel" data-date-wheel="${index}" tabindex="0" role="spinbutton" aria-label="滑动、点按左右或滚轮调整${['年份','月份','日期'][index]}"><span class="inline-date-label">${label}</span><div class="date-strip">${Array.from({length:9},(_,slot)=>`<span class="date-tick" style="--tick-weight:${Math.exp(-Math.pow(slot-4,2)/3).toFixed(3)}" aria-hidden="true"><span></span></span>`).join('')}</div></div>`).join('');
    document.querySelector('.album-sheet-heading').append(wheels);
    // DATE itself is the only numeric date display.
    document.querySelector('.album-sheet-heading h2').dataset.editorDate='';
    paintPhotos();
    syncAlbumDateFromFirstPhoto(draft, { notify: false, fallbackPhotoDate: false, onlyIfEmpty: true });
    document.querySelectorAll('[data-date-wheel]').forEach(wheel => {
      let wheelTotal = 0;
      let lastWheel = 0;
      let pendingStep = 0;
      let frame = 0;
      let animation = null;
      let scrub = null;
      const strip = wheel.querySelector('.date-strip');
      const reduced = matchMedia('(prefers-reduced-motion: reduce)');
      const index = Number(wheel.dataset.dateWheel);
      const applyStep = amount => {
        if (!amount || !draft || !document.querySelector('[data-album-form]')) return;
        const before = draft.date[index];
        stepDate(index, amount);
        if (draft.date[index] === before || reduced.matches) return;
        animation?.cancel();
        const dir = Math.sign(amount);
        animation = strip.animate([
          { transform: `translateX(${dir * 10}px)`, opacity: .55 },
          { transform: 'translateX(0)', opacity: 1 }
        ], { duration: 150, easing: 'cubic-bezier(.2,.8,.2,1)' });
      };
      wheel.addEventListener('wheel', event => {
        if (event.ctrlKey || event.deltaY === 0) return;
        event.preventDefault();
        const now = performance.now();
        if (now - lastWheel > 180) wheelTotal = 0;
        lastWheel = now;
        wheelTotal += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 120 : 1);
        if (Math.abs(wheelTotal) < 40) return;
        const direction = Math.sign(wheelTotal);
        wheelTotal = 0;
        pendingStep += direction;
        if (frame) return;
        const currentDraft = draft;
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (draft !== currentDraft || !document.querySelector('[data-album-form]')) { pendingStep = 0; return; }
          const amount = pendingStep;
          pendingStep = 0;
          applyStep(amount);
        });
      }, { passive: false });

      // 移动端与触控屏支持：横向滑动连续调日期，轻点滚轮左/右半区微调 -1 / +1。
      wheel.addEventListener('pointerdown', event => {
        if (busy || uploading || event.button > 0) return;
        scrub = { id: event.pointerId, startX: event.clientX, lastX: event.clientX, moved: false };
        wheel.classList.add('is-scrubbing');
        try { wheel.setPointerCapture(event.pointerId); } catch {}
      });
      wheel.addEventListener('pointermove', event => {
        if (!scrub || event.pointerId !== scrub.id) return;
        const totalDx = event.clientX - scrub.startX;
        if (Math.abs(totalDx) >= 8) scrub.moved = true;
        const delta = event.clientX - scrub.lastX;
        const stepPx = 16;
        if (Math.abs(delta) >= stepPx) {
          const steps = Math.trunc(delta / stepPx);
          scrub.lastX += steps * stepPx;
          applyStep(steps);
        }
      });
      const endScrub = event => {
        if (!scrub || event.pointerId !== scrub.id) return;
        const wasMoved = scrub.moved;
        scrub = null;
        wheel.classList.remove('is-scrubbing');
        try { wheel.releasePointerCapture(event.pointerId); } catch {}
        if (!wasMoved && event.type === 'pointerup') {
          const rect = strip.getBoundingClientRect();
          if (rect.width > 0) {
            const dir = event.clientX < rect.left + rect.width / 2 ? -1 : 1;
            applyStep(dir);
          }
        }
      };
      wheel.addEventListener('pointerup', endScrub);
      wheel.addEventListener('pointercancel', endScrub);
      wheel.addEventListener('keydown', event => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') { event.preventDefault(); applyStep(-1); }
        else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') { event.preventDefault(); applyStep(1); }
      });
    });
    toolbar.addEventListener('submit',saveAlbum);
    toolbar.querySelector('[data-editor-cancel]').addEventListener('click',()=>window.archiveUI.refresh());
    toolbar.querySelector('[data-delete-album]').addEventListener('click',async()=>{
      const state=store.snapshot();
      if (!removeAlbumFromState(state, draft.album.id)) return;
      if(await commit(state,'相册及相册内照片已删除。',true)) location.hash='#albums';
    });
  }
  // 胶片暗盒：仅在所选分类为胶片分类时出现；支持类型、ISO 与暗盒配色即时预览，保存时写入 album.film。
  function filmPicker(sheet, album) {
    const film = window.filmRoll;
    if (!film) return;
    const hexRe = /^#[0-9a-fA-F]{6}$/;
    const picker = document.createElement('fieldset');
    picker.className = 'inline-film-picker'; picker.dataset.filmPicker = '';
    picker.setAttribute('form', 'inline-album-form');
    const current = film.stock(album);
    const presets = Array.isArray(film.presets) ? film.presets : [];
    let isoTouched = Number(album.film?.iso) > 0;
    draft.filmColor = hexRe.test(album.film?.color) ? album.film.color.toLowerCase() : '';
    draft.filmBand = hexRe.test(album.film?.band) ? album.film.band.toLowerCase() : '';
    const swatchMarkup = presets.map(preset => `<button type="button" class="inline-film-swatch" data-film-swatch data-swatch-color="${esc(preset.color)}" data-swatch-band="${esc(preset.band)}" aria-pressed="false" aria-label="暗盒配色：${esc(preset.name)}" title="${esc(preset.name)}" style="--sw-body:${esc(preset.color)};--sw-band:${esc(preset.band)}"></button>`).join('');
    picker.innerHTML = `<legend>胶片暗盒</legend><div class="inline-film-options" role="radiogroup" aria-label="胶片类型">${Object.values(film.stocks).map(stock => `<label class="inline-film-option"><input type="radio" form="inline-album-form" name="filmType" value="${stock.type}" data-inline-field ${stock.type === current.type ? 'checked' : ''}><span class="inline-film-preview" data-film-preview="${stock.type}"></span><span class="inline-film-name">${esc(stock.short)}</span></label>`).join('')}</div><label class="inline-film-iso">ISO <input data-inline-field form="inline-album-form" name="filmIso" type="number" inputmode="numeric" min="1" max="6400" step="1" value="${current.iso}" aria-label="感光度 ISO"></label><div class="inline-film-colors"><div class="inline-film-colors-head"><span>暗盒配色</span><button type="button" class="inline-film-color-reset" data-film-color-reset hidden>恢复默认</button></div><div class="inline-film-swatches" role="group" aria-label="推荐暗盒配色">${swatchMarkup}</div><div class="inline-film-custom-colors"><label class="inline-film-color-pick"><span>盒身</span><input type="color" name="filmColor" data-film-color value="${esc(current.body)}" aria-label="自定义暗盒盒身颜色"></label><label class="inline-film-color-pick"><span>顶条</span><input type="color" name="filmBand" data-film-band value="${esc(current.band)}" aria-label="自定义暗盒顶条颜色"></label></div></div>`;
    sheet.before(picker);
    const iso = picker.querySelector('[name=filmIso]');
    const colorInput = picker.querySelector('[data-film-color]');
    const bandInput = picker.querySelector('[data-film-band]');
    const resetBtn = picker.querySelector('[data-film-color-reset]');
    const activeType = () => picker.querySelector('[name=filmType]:checked')?.value || current.type;
    const syncColorControls = () => {
      const base = film.stocks[activeType()] || current;
      const bodyVal = (draft.filmColor || base.body).toLowerCase();
      const bandVal = (draft.filmBand || base.band).toLowerCase();
      if (colorInput.value.toLowerCase() !== bodyVal) colorInput.value = bodyVal;
      if (bandInput.value.toLowerCase() !== bandVal) bandInput.value = bandVal;
      const customized = Boolean(
        (draft.filmColor && draft.filmColor !== base.body.toLowerCase()) ||
        (draft.filmBand && draft.filmBand !== base.band.toLowerCase())
      );
      resetBtn.hidden = !customized;
      picker.querySelectorAll('[data-film-swatch]').forEach(btn => {
        const matched = btn.dataset.swatchColor.toLowerCase() === bodyVal && btn.dataset.swatchBand.toLowerCase() === bandVal;
        btn.setAttribute('aria-pressed', String(matched));
      });
    };
    const paint = () => {
      const value = Math.round(Number(iso.value));
      picker.querySelectorAll('[data-film-preview]').forEach(slot => {
        const type = slot.dataset.filmPreview;
        const checked = picker.querySelector(`[name=filmType][value=${type}]`).checked;
        const filmSpec = { type, iso: checked && value > 0 ? value : film.stocks[type].iso };
        if (checked) {
          if (draft.filmColor) filmSpec.color = draft.filmColor;
          if (draft.filmBand) filmSpec.band = draft.filmBand;
        }
        const stock = film.stock({ id: album.id, photos: draft.album.photos, film: filmSpec });
        slot.innerHTML = film.cartridge(stock);
      });
      syncColorControls();
    };
    picker.addEventListener('change', event => {
      if (event.target.name === 'filmType' && !isoTouched) iso.value = film.stocks[event.target.value].iso;
      paint();
    });
    picker.addEventListener('click', event => {
      const swatch = event.target.closest('[data-film-swatch]');
      if (swatch) {
        draft.filmColor = swatch.dataset.swatchColor.toLowerCase();
        draft.filmBand = swatch.dataset.swatchBand.toLowerCase();
        paint();
        return;
      }
      if (event.target.closest('[data-film-color-reset]')) {
        draft.filmColor = '';
        draft.filmBand = '';
        paint();
      }
    });
    colorInput.addEventListener('input', () => {
      draft.filmColor = colorInput.value.toLowerCase();
      paint();
    });
    bandInput.addEventListener('input', () => {
      draft.filmBand = bandInput.value.toLowerCase();
      paint();
    });
    iso.addEventListener('input', () => { isoTouched = iso.value !== ''; paint(); });
    const collection = document.querySelector('[data-album-summary] select');
    const sync = () => { picker.hidden = !film.isFilm({ collection: collection.value }); };
    collection.addEventListener('change', sync);
    sync(); paint();
  }
  function filmValue(form, collection) {
    const film = window.filmRoll;
    if (!film || !film.isFilm({ collection })) return undefined;
    const type = form.elements.filmType?.value;
    const base = film.stocks[type];
    if (!base) return undefined;
    const iso = Math.round(Number(form.elements.filmIso.value));
    const result = { type, iso: iso >= 1 && iso <= 6400 ? iso : base.iso };
    const hexRe = /^#[0-9a-fA-F]{6}$/;
    const color = hexRe.test(draft?.filmColor) ? draft.filmColor.toLowerCase() : '';
    const band = hexRe.test(draft?.filmBand) ? draft.filmBand.toLowerCase() : '';
    if (color && color !== base.body.toLowerCase()) result.color = color;
    if (band && band !== base.band.toLowerCase()) result.band = band;
    return result;
  }
  // 精装相册封面配色：仅在非胶片分类时出现；提供无颜色纯白、8 组毛玻璃配色预设、三色自定义与随机分布重掷，实时预览并写入 album.coverStyle。
  function coverPicker(sheet, album) {
    const books = window.albumBooks;
    if (!books) return;
    const hexRe = /^#[0-9a-fA-F]{6}$/;
    const presets = Array.isArray(books.presets) ? books.presets : [];
    const savedNone = Boolean(album.coverStyle?.none);
    const savedColors = !savedNone && Array.isArray(album.coverStyle?.colors)
      ? album.coverStyle.colors.filter(c => hexRe.test(c)).map(c => c.toLowerCase()).slice(0, 3)
      : null;
    const savedSeed = !savedNone && Number.isInteger(album.coverStyle?.seed) && album.coverStyle.seed > 0
      ? album.coverStyle.seed
      : null;
    draft.coverNone = savedNone;
    draft.coverColors = savedColors && savedColors.length ? savedColors : null;
    draft.coverSeed = savedSeed;
    let autoColors = presets[0]?.colors || ['#74b9e7', '#b8def5', '#a3b3f0'];

    const photoMap = new Map(archive.photos.map(p => [p.id, p]));
    const coverPhoto = (album.cover && photoMap.get(album.cover)) || photoMap.get(album.photos[0]) || null;
    const picker = document.createElement('fieldset');
    picker.className = 'inline-cover-picker';
    picker.dataset.coverPicker = '';
    picker.setAttribute('form', 'inline-album-form');

    const noneMarkup = `<button type="button" class="inline-cover-swatch is-none-swatch" data-cover-none aria-pressed="false" aria-label="封面配色：无颜色（纯白）" title="纯白无颜色封面"><span>无颜色</span></button>`;
    const swatchMarkup = noneMarkup + presets.map((preset, idx) => {
      const [c0, c1, c2] = preset.colors;
      return `<button type="button" class="inline-cover-swatch" data-cover-swatch="${idx}" data-swatch-colors="${esc(preset.colors.join(','))}" aria-pressed="false" aria-label="封面配色：${esc(preset.name)}" title="${esc(preset.name)}" style="--sw-c0:${esc(c0)};--sw-c1:${esc(c1)};--sw-c2:${esc(c2)}"><span>${esc(preset.name)}</span></button>`;
    }).join('');

    picker.innerHTML = `<legend>封面毛玻璃配色</legend>`
      + `<div class="inline-cover-preview" data-cover-preview aria-hidden="true"><span class="inline-cover-preview-wash" data-cover-preview-wash></span><span class="inline-cover-preview-win">${coverPhoto ? `<img src="${esc(coverPhoto.src)}" alt="">` : ''}</span><span class="inline-cover-preview-title" data-cover-preview-title>${esc(album.title)}</span></div>`
      + `<div class="inline-cover-controls">`
      + `<div class="inline-cover-head"><span class="inline-cover-mode" data-cover-mode>自动取色</span><div class="inline-cover-actions"><button type="button" class="inline-cover-btn" data-cover-reroll title="重新生成更随机的毛玻璃色彩分布">随机分布</button><button type="button" class="inline-cover-btn" data-cover-reset hidden>恢复自动</button></div></div>`
      + `<div class="inline-cover-swatches" role="group" aria-label="推荐封面毛玻璃配色">${swatchMarkup}</div>`
      + `<div class="inline-cover-custom">`
      + `<label class="inline-film-color-pick"><span>主色</span><input type="color" data-cover-color="0" value="${esc((savedColors && savedColors[0]) || autoColors[0])}" aria-label="封面主色"></label>`
      + `<label class="inline-film-color-pick"><span>辅色</span><input type="color" data-cover-color="1" value="${esc((savedColors && savedColors[1]) || autoColors[1])}" aria-label="封面辅色"></label>`
      + `<label class="inline-film-color-pick"><span>点缀</span><input type="color" data-cover-color="2" value="${esc((savedColors && savedColors[2]) || autoColors[2])}" aria-label="封面点缀色"></label>`
      + `</div></div>`;
    sheet.before(picker);

    const washEl = picker.querySelector('[data-cover-preview-wash]');
    const modeEl = picker.querySelector('[data-cover-mode]');
    const noneBtn = picker.querySelector('[data-cover-none]');
    const rerollBtn = picker.querySelector('[data-cover-reroll]');
    const resetBtn = picker.querySelector('[data-cover-reset]');
    const colorInputs = [0, 1, 2].map(i => picker.querySelector(`[data-cover-color="${i}"]`));
    const toggleBtn = document.querySelector('[data-cover-picker-toggle]');
    const toggleDot = toggleBtn?.querySelector('[data-cover-dot]');
    let expanded = false;
    const activeColors = () => {
      const base = draft.coverColors || autoColors;
      return [base[0] || autoColors[0], base[1] || base[0] || autoColors[1], base[2] || base[1] || base[0] || autoColors[2]].map(c => c.toLowerCase());
    };
    const paint = () => {
      const cols = activeColors();
      colorInputs.forEach((input, idx) => {
        if (input && input.value.toLowerCase() !== cols[idx]) input.value = cols[idx];
      });
      if (toggleDot) {
        toggleDot.classList.toggle('is-none', Boolean(draft.coverNone));
        toggleDot.style.setProperty('--sw-c0', cols[0]);
        toggleDot.style.setProperty('--sw-c1', cols[1]);
        toggleDot.style.setProperty('--sw-c2', cols[2]);
      }
      if (noneBtn) noneBtn.setAttribute('aria-pressed', String(Boolean(draft.coverNone)));
      const matchedPreset = !draft.coverNone && draft.coverColors
        ? presets.find(p => p.colors.every((c, i) => c.toLowerCase() === cols[i]))
        : null;
      picker.querySelectorAll('[data-cover-swatch]').forEach(btn => {
        const list = btn.dataset.swatchColors.toLowerCase().split(',');
        const matched = !draft.coverNone && Boolean(draft.coverColors) && list.every((c, i) => c === cols[i]);
        btn.setAttribute('aria-pressed', String(matched));
      });
      const customized = Boolean(draft.coverNone || draft.coverColors || draft.coverSeed);
      resetBtn.hidden = !customized;
      if (rerollBtn) rerollBtn.hidden = Boolean(draft.coverNone);
      if (draft.coverNone) {
        modeEl.textContent = '纯白 · 无颜色';
        washEl.style.backgroundImage = 'none';
      } else {
        modeEl.textContent = matchedPreset
          ? `预设 · ${matchedPreset.name}`
          : (draft.coverColors ? '自定义毛玻璃配色' : (draft.coverSeed ? '自动取色 · 随机分布' : '自动取色（按相册照片）'));
        const dataUrl = books.renderCoverPreview(cols, draft.coverSeed || undefined, !draft.coverColors && !album.photos.length);
        washEl.style.backgroundImage = `url("${dataUrl}")`;
      }
    };

    const titleField = document.querySelector('[data-page-title] textarea');
    const previewTitle = picker.querySelector('[data-cover-preview-title]');
    if (titleField && previewTitle) {
      titleField.addEventListener('input', () => { previewTitle.textContent = titleField.value.trim() || album.title; });
    }

    picker.addEventListener('click', event => {
      if (event.target.closest('[data-cover-none]')) {
        draft.coverNone = true;
        draft.coverColors = null;
        draft.coverSeed = null;
        paint();
        return;
      }
      const swatch = event.target.closest('[data-cover-swatch]');
      if (swatch) {
        draft.coverNone = false;
        draft.coverColors = swatch.dataset.swatchColors.toLowerCase().split(',');
        paint();
        return;
      }
      if (event.target.closest('[data-cover-reroll]')) {
        draft.coverNone = false;
        let nextSeed = Math.floor(Math.random() * 2147483640) + 1;
        if (nextSeed === draft.coverSeed) nextSeed = (nextSeed % 2147483639) + 1;
        draft.coverSeed = nextSeed;
        paint();
        return;
      }
      if (event.target.closest('[data-cover-reset]')) {
        draft.coverNone = false;
        draft.coverColors = null;
        draft.coverSeed = null;
        paint();
      }
    });

    colorInputs.forEach((input, idx) => {
      input.addEventListener('input', () => {
        draft.coverNone = false;
        const cols = activeColors();
        cols[idx] = input.value.toLowerCase();
        draft.coverColors = cols;
        paint();
      });
    });

    const collection = document.querySelector('[data-album-summary] select');
    const syncVisibility = () => {
      const isFilmCol = Boolean(window.filmRoll?.isFilm({ collection: collection.value }));
      if (toggleBtn) {
        toggleBtn.hidden = isFilmCol;
        toggleBtn.setAttribute('aria-expanded', String(!isFilmCol && expanded));
      }
      picker.hidden = isFilmCol || !expanded;
    };
    toggleBtn?.addEventListener('click', () => {
      if (busy || uploading) return;
      expanded = !expanded;
      syncVisibility();
    });
    collection.addEventListener('change', syncVisibility);
    syncVisibility();
    paint();

    books.extractColors?.({ ...album, coverStyle: undefined }, photoMap).then(extracted => {
      if (!picker.isConnected || !Array.isArray(extracted) || !extracted.length) return;
      autoColors = extracted;
      if (!draft.coverColors && !draft.coverNone) paint();
    }).catch(() => {});
  }
  function coverStyleValue(collection) {
    if (window.filmRoll?.isFilm({ collection })) return undefined;
    if (draft?.coverNone) return { none: true };
    const hexRe = /^#[0-9a-fA-F]{6}$/;
    const colors = Array.isArray(draft?.coverColors)
      ? draft.coverColors.filter(c => hexRe.test(c)).map(c => c.toLowerCase()).slice(0, 3)
      : [];
    const seed = Number.isInteger(draft?.coverSeed) && draft.coverSeed > 0 ? draft.coverSeed : null;
    if (!colors.length && !seed) return undefined;
    const result = {};
    if (colors.length) result.colors = colors;
    if (seed) result.seed = seed;
    return result;
  }
  function syncExifDateButton() {
    const button = document.querySelector('[data-sync-exif-date]');
    if (!button) return;
    const target = draft?.firstExifDate || '';
    const displayed = document.querySelector('[data-editor-date]')?.textContent?.trim() || '';
    const matches = Boolean(target) && dateString(draft.date) === target && displayed === target;
    button.hidden = !target || matches;
    if (target) button.title = `按第一张照片的 EXIF 日期同步为 ${target}`;
  }
  function normalizeDate() {
    draft.date[0]=Math.max(1900,Math.min(2200,Math.trunc(draft.date[0])));
    draft.date[1]=Math.max(1,Math.min(12,Math.trunc(draft.date[1])));
    draft.date[2]=Math.max(1,Math.min(new Date(draft.date[0],draft.date[1],0).getDate(),Math.trunc(draft.date[2])));
    const heading = document.querySelector('[data-editor-date]');
    if (heading) heading.textContent = dateString(draft.date);
    syncExifDateButton();
  }
  function applyDateString(isoDate, { notify = false } = {}) {
    if (!draft) return '';
    const parsed = window.photoExif?.parseDate?.(isoDate);
    if (!parsed) return '';
    const heading = document.querySelector('[data-editor-date]');
    const beforeDisplay = heading?.textContent?.trim() || '';
    const beforeDate = dateString(draft.date);
    const [y, m, d] = parsed.split('-').map(Number);
    draft.date[0] = y;
    draft.date[1] = m;
    draft.date[2] = d;
    normalizeDate();
    const changed = beforeDate !== parsed || beforeDisplay !== parsed;
    if (changed && heading && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      heading.animate([{ opacity: 0.45 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
    }
    if (notify && changed) message(`相册日期已按首张照片 EXIF 调整为 ${parsed}。`);
    return parsed;
  }
  async function syncAlbumDateFromFirstPhoto(currentDraft, { notify = true, fallbackPhotoDate = false, onlyIfEmpty = false } = {}) {
    if (!currentDraft || draft !== currentDraft) return '';
    const firstId = currentDraft.album.photos[0];
    if (!firstId) {
      currentDraft.firstExifDate = '';
      syncExifDateButton();
      return '';
    }
    const firstPhoto = photoFor(firstId);
    if (!firstPhoto || !window.photoExif?.readDate) {
      currentDraft.firstExifDate = '';
      syncExifDateButton();
      return '';
    }
    const token = ++exifDateGeneration;
    const exifDate = await window.photoExif.readDate(firstPhoto, { fallbackPhotoDate });
    if (token !== exifDateGeneration || draft !== currentDraft || currentDraft.album.photos[0] !== firstId) return '';
    currentDraft.firstExifDate = exifDate || '';
    if (!exifDate) {
      syncExifDateButton();
      return '';
    }
    if (onlyIfEmpty && currentDraft.album.date) {
      syncExifDateButton();
      return '';
    }
    return applyDateString(exifDate, { notify });
  }
  function stepDate(index,amount) {draft.date[index]+=amount;normalizeDate();}
  function photoFor(id) {return draft.added.find(p=>p.id===id)||archive.photos.find(p=>p.id===id);}
  function syncAlbumOrderBadges(grid) {
    grid.querySelectorAll('.inline-editor-photo').forEach((fig, idx) => {
      const badge = fig.querySelector('[data-order-badge]');
      if (badge) badge.textContent = String(idx + 1).padStart(2, '0');
    });
  }
  function bindAlbumPhotoDrag(grid) {
    if (!grid || grid.dataset.dragBound === '1') return;
    grid.dataset.dragBound = '1';
    grid.addEventListener('pointerdown', event => {
      if (busy || uploading || !draft || draft.album.photos.length < 2) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (event.target.closest('button, input, a, [data-set-cover], [data-remove-photo]')) return;
      const sourceEl = event.target.closest('.inline-editor-photo');
      if (!sourceEl || !grid.contains(sourceEl)) return;
      activeDragCleanup?.();
      const pointerId = event.pointerId;
      const isTouch = event.pointerType === 'touch';
      const startX = event.clientX;
      const startY = event.clientY;
      const initialFirstId = draft.album.photos[0] || null;
      const initialOrder = [...draft.album.photos];
      const reduced = matchMedia('(prefers-reduced-motion: reduce)');
      let pointerX = startX, pointerY = startY;
      let started = false, ghost = null, offsetX = 0, offsetY = 0, lastSwapAt = 0, autoScrollFrame = 0, holdTimer = 0;

      const stopAutoScroll = () => {
        if (autoScrollFrame) { cancelAnimationFrame(autoScrollFrame); autoScrollFrame = 0; }
      };
      const tickAutoScroll = () => {
        autoScrollFrame = 0;
        if (!started) return;
        const margin = 72;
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
        if (started || !sourceEl.isConnected) return;
        started = true;
        const rect = sourceEl.getBoundingClientRect();
        offsetX = pointerX - rect.left;
        offsetY = pointerY - rect.top;
        ghost = document.createElement('div');
        ghost.className = 'editor-drag-ghost';
        ghost.style.width = `${rect.width}px`;
        ghost.style.height = `${rect.height}px`;
        ghost.style.left = `${rect.left}px`;
        ghost.style.top = `${rect.top}px`;
        const srcImg = sourceEl.querySelector('img');
        if (srcImg) {
          const cloneImg = document.createElement('img');
          cloneImg.src = srcImg.currentSrc || srcImg.src;
          cloneImg.alt = '';
          ghost.append(cloneImg);
        }
        document.body.append(ghost);
        sourceEl.classList.add('is-dragging');
        document.body.classList.add('is-reordering');
        autoScrollFrame = requestAnimationFrame(tickAutoScroll);
      };
      const findTarget = (x, y) => {
        const nodes = [...grid.querySelectorAll('.inline-editor-photo')];
        for (const node of nodes) {
          if (node === sourceEl) continue;
          const r = node.getBoundingClientRect();
          if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return { node, nodes };
        }
        for (const node of nodes) {
          if (node === sourceEl) continue;
          const r = node.getBoundingClientRect();
          if (x >= r.left - 14 && x <= r.right + 14 && y >= r.top - 14 && y <= r.bottom + 14) return { node, nodes };
        }
        return null;
      };
      const tryReorder = (x, y) => {
        const now = performance.now();
        if (now - lastSwapAt < 85) return;
        const hit = findTarget(x, y);
        if (!hit) return;
        const { node: targetEl, nodes } = hit;
        const fromIdx = nodes.indexOf(sourceEl);
        const toIdx = nodes.indexOf(targetEl);
        if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
        const before = new Map();
        const animTargets = [...grid.querySelectorAll('.inline-editor-photo, [data-upload-button]')].filter(el => el !== sourceEl);
        if (!reduced.matches) {
          for (const el of animTargets) before.set(el, el.getBoundingClientRect());
        }
        if (fromIdx < toIdx) targetEl.after(sourceEl);
        else targetEl.before(sourceEl);
        draft.album.photos = [...grid.querySelectorAll('.inline-editor-photo')].map(el => el.dataset.editPhoto);
        window.albumLayout?.layout(grid);
        syncAlbumOrderBadges(grid);
        lastSwapAt = now;
        if (!reduced.matches) {
          for (const [el, a] of before) {
            const b = el.getBoundingClientRect();
            const dx = a.left - b.left, dy = a.top - b.top;
            const sx = b.width ? a.width / b.width : 1;
            const sy = b.height ? a.height / b.height : 1;
            if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) continue;
            el.animate([
              { transformOrigin: '0 0', transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})` },
              { transformOrigin: '0 0', transform: 'none' }
            ], { duration: 220, easing: 'cubic-bezier(.22, .8, .24, 1)', composite: 'replace' });
          }
        }
      };
      const onPointerMove = moveEvent => {
        if (moveEvent.pointerId !== pointerId) return;
        pointerX = moveEvent.clientX;
        pointerY = moveEvent.clientY;
        if (!started) {
          const dist = Math.hypot(pointerX - startX, pointerY - startY);
          if (isTouch) {
            if (dist > 8) cleanup(false, false);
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
      const cleanup = (commitDrop = false, revertOrder = false) => {
        clearTimeout(holdTimer); holdTimer = 0;
        stopAutoScroll();
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerCancel);
        window.removeEventListener('touchmove', onTouchMove, { passive: false });
        window.removeEventListener('contextmenu', onContextMenu);
        if (activeDragCleanup === abortCleanup) activeDragCleanup = null;
        const wasStarted = started;
        const ghostRect = ghost ? ghost.getBoundingClientRect() : null;
        started = false;
        ghost?.remove(); ghost = null;
        sourceEl.classList.remove('is-dragging');
        document.body.classList.remove('is-reordering');
        if (!wasStarted) return;
        suppressAlbumClickUntil = performance.now() + 260;
        if (revertOrder && draft) {
          draft.album.photos = initialOrder;
          paintPhotos();
          return;
        }
        if (ghostRect && sourceEl.isConnected && !reduced.matches) {
          const finalRect = sourceEl.getBoundingClientRect();
          const dx = ghostRect.left - finalRect.left;
          const dy = ghostRect.top - finalRect.top;
          if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
            sourceEl.animate([
              { transform: `translate3d(${dx}px, ${dy}px, 0) scale(1.03)` },
              { transform: 'none' }
            ], { duration: 200, easing: 'cubic-bezier(.22, .8, .24, 1)' });
          }
        }
        if (commitDrop && draft) {
          const nextFirstId = draft.album.photos[0] || null;
          if (nextFirstId && nextFirstId !== initialFirstId) {
            syncAlbumDateFromFirstPhoto(draft, { notify: true, fallbackPhotoDate: true, onlyIfEmpty: false });
          }
        }
      };
      const onPointerUp = upEvent => {
        if (upEvent.pointerId !== pointerId) return;
        cleanup(true, false);
      };
      const onPointerCancel = cancelEvent => {
        if (cancelEvent.pointerId !== pointerId) return;
        cleanup(false, true);
      };
      const abortCleanup = () => cleanup(false, false);
      activeDragCleanup = abortCleanup;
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
  function paintPhotos() {
    activeDragCleanup?.(); activeDragCleanup = null;
    const grid=document.querySelector('.album-sheet-photos');
    if (!draft.album.photos.includes(draft.album.cover)) {
      draft.album.cover = draft.album.photos[0] || null;
    }
    grid.innerHTML=draft.album.photos.map((id,idx)=>{
      const photo=photoFor(id);
      const ratio=window.albumLayout?.ratioOf(photo);
      const ratioAttr=ratio ? ` data-ratio="${ratio.toFixed(4)}"` : '';
      const isCover=id===draft.album.cover;
      const isSaved=archive.photos.some(p=>p.id===id);
      return `<figure class="inline-editor-photo${isCover ? ' is-cover' : ''}${isSaved ? ' is-saved' : ''}" data-edit-photo="${esc(id)}"${ratioAttr}><img src="${esc(photo.src)}" alt="${esc(photo.alt)}" decoding="async" draggable="false"><span class="inline-order-badge" data-order-badge aria-hidden="true">${String(idx + 1).padStart(2, '0')}</span><button type="button" class="inline-cover-btn" data-set-cover="${esc(id)}" aria-pressed="${isCover}" aria-label="${isCover ? '当前封面：' : '设为封面：'}${esc(photo.title)}">${isCover ? '★ 封面' : '设为封面'}</button><button type="button" class="inline-remove-btn" data-remove-photo="${esc(id)}" aria-label="移除图片：${esc(photo.title)}">×</button></figure>`;
    }).join('')+'<button class="editor-upload" type="button" data-upload-button aria-label="添加图片"><span aria-hidden="true">＋</span>添加照片</button><input type="file" data-upload-input accept="image/jpeg,image/png,image/webp" multiple hidden>';
    uploadObserver?.disconnect();
    window.albumLayout?.observe(grid);
    bindAlbumPhotoDrag(grid);
    document.querySelector('[data-photo-count]').textContent=String(draft.album.photos.length).padStart(2,'0');
    document.querySelector('.album-sheet-heading > span').textContent=`${String(draft.album.photos.length).padStart(2,'0')} PHOTOGRAPHS`;
    grid.querySelectorAll('.inline-editor-photo.is-saved img').forEach(img=>img.addEventListener('click',()=>{
      if(busy || uploading || performance.now() < suppressAlbumClickUntil) return;
      const fig = img.closest('.inline-editor-photo');
      const id = fig?.dataset.editPhoto;
      if (!id) return;
      const savedIds = draft.album.photos.filter(pid => archive.photos.some(p => p.id === pid));
      window.archiveUI?.openPhoto?.(id, savedIds, { albumId: draft.album.id, source: img });
    }));
    grid.querySelectorAll('[data-set-cover]').forEach(button=>button.addEventListener('click',()=>{
      if(busy || uploading) return;
      draft.album.cover = button.dataset.setCover;
      grid.querySelectorAll('.inline-editor-photo').forEach(fig=>{
        const btn = fig.querySelector('[data-set-cover]');
        const selected = btn?.dataset.setCover === draft.album.cover;
        fig.classList.toggle('is-cover', selected);
        if (btn) {
          btn.setAttribute('aria-pressed', String(selected));
          btn.textContent = selected ? '★ 封面' : '设为封面';
          const title = photoFor(btn.dataset.setCover)?.title || '';
          btn.setAttribute('aria-label', `${selected ? '当前封面：' : '设为封面：'}${title}`);
        }
      });
    }));
    grid.querySelectorAll('[data-remove-photo]').forEach(button=>button.addEventListener('click',()=>{
      if(busy || uploading) return;
      const removed = button.dataset.removePhoto;
      const prevFirst = draft.album.photos[0] || null;
      draft.album.photos=draft.album.photos.filter(id=>id!==removed);
      if (draft.album.cover === removed) draft.album.cover = draft.album.photos[0] || null;
      paintPhotos();
      const nextFirst = draft.album.photos[0] || null;
      if (nextFirst !== prevFirst) {
        syncAlbumDateFromFirstPhoto(draft, { notify: true, fallbackPhotoDate: false, onlyIfEmpty: false });
      }
    }));
    const input=grid.querySelector('[data-upload-input]');
    grid.querySelector('[data-upload-button]').addEventListener('click',()=>input.click());
    input.addEventListener('change',()=>{
      const picked = [...input.files];
      input.value = '';
      importPhotos(picked);
    });
  }
  function isSupportedImage(file) {
    if (['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(String(file.type || '').toLowerCase())) return true;
    return /\.(jpe?g|png|webp|jfif)$/i.test(String(file.name || ''));
  }
  function canvasToBlob(canvas, type, quality) {
    return new Promise(resolve => canvas.toBlob(blob => resolve(blob), type, quality));
  }
  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(Error('图片编码失败'));
      reader.readAsDataURL(blob);
    });
  }
  async function decodeImageSource(file) {
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file);
        return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
      } catch { /* 回退到 <img> 解码 */ }
    }
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const node = new Image();
        node.onload = () => resolve(node);
        node.onerror = () => reject(Error('图片无法解码'));
        node.src = url;
      });
      return { source: img, width: img.naturalWidth, height: img.naturalHeight, release: () => URL.revokeObjectURL(url) };
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
  }
  async function encodePhotoFile(file) {
    if (!isSupportedImage(file)) throw Error('格式不支持（仅支持 JPG/PNG/WebP）');
    if (file.size > 60 * 1024 * 1024) throw Error('单张文件超过 60MB');
    const exif = window.photoExif.parse(await file.arrayBuffer());
    const decoded = await decodeImageSource(file);
    const canvas = document.createElement('canvas');
    try {
      const maxEdge = 2000;
      const scale = Math.min(1, maxEdge / Math.max(decoded.width, decoded.height, 1));
      canvas.width = Math.max(1, Math.round(decoded.width * scale));
      canvas.height = Math.max(1, Math.round(decoded.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw Error('画布初始化失败');
      ctx.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);
      const isPng = file.type === 'image/png' || /\.png$/i.test(file.name || '');
      let blob = await canvasToBlob(canvas, 'image/webp', 0.84);
      if (!blob || (blob.type === 'image/png' && !isPng)) {
        blob = await canvasToBlob(canvas, 'image/jpeg', 0.86);
      }
      if (blob && blob.size > 2.2 * 1024 * 1024) {
        const tighter = await canvasToBlob(canvas, blob.type === 'image/webp' ? 'image/webp' : 'image/jpeg', 0.76);
        if (tighter && tighter.size < blob.size) blob = tighter;
      }
      if (blob && blob.size > 3.5 * 1024 * 1024) {
        const compact = await canvasToBlob(canvas, blob.type === 'image/webp' ? 'image/webp' : 'image/jpeg', 0.66);
        if (compact && compact.size < blob.size) blob = compact;
      }
      const src = blob ? await blobToDataUrl(blob) : canvas.toDataURL('image/webp', 0.84);
      return { exif, date: exif.date || '', width: canvas.width, height: canvas.height, src };
    } finally {
      decoded.release();
      canvas.width = 0;
      canvas.height = 0;
    }
  }
  async function importPhotos(files) {
    if (uploading || !files.length) return;
    uploading = true;
    const generation = ++uploadGeneration;
    const current = draft;
    controlsDisabled(true);
    error('');
    const total = files.length;
    showProgress(`正在处理照片 0 / ${total}`, 2, { note: files[0]?.name || '' });
    const results = [];
    const failed = [];
    try {
      for (let i = 0; i < total; i++) {
        if (generation !== uploadGeneration || draft !== current) return;
        const file = files[i];
        showProgress(`正在处理照片 ${i + 1} / ${total}`, Math.max(4, Math.round((i / total) * 100)), { note: file.name || '' });
        await new Promise(resolve => requestAnimationFrame(resolve));
        if (generation !== uploadGeneration || draft !== current) return;
        try {
          const encoded = await encodePhotoFile(file);
          const item = {
            exif: encoded.exif,
            id: uid('photo'),
            width: encoded.width,
            height: encoded.height,
            src: encoded.src,
            title: file.name.replace(/\.[^.]+$/, ''),
            alt: file.name,
            collection: current.album.collection,
            tags: [],
            note: '本地导入'
          };
          if (encoded.date) item.date = encoded.date;
          results.push(item);
        } catch (err) {
          failed.push(`${file.name}（${(err && err.message) || '读取失败'}）`);
        }
        showProgress(`正在处理照片 ${i + 1} / ${total}`, Math.round(((i + 1) / total) * 100), { note: file.name || '' });
      }
      if (generation !== uploadGeneration || draft !== current) return;
      let syncedDate = '';
      if (results.length) {
        const prevFirst = draft.album.photos[0] || null;
        draft.added.push(...results);
        draft.album.photos.push(...results.map(photo => photo.id));
        paintPhotos();
        const nextFirst = draft.album.photos[0] || null;
        if (nextFirst && nextFirst !== prevFirst) {
          syncedDate = await syncAlbumDateFromFirstPhoto(current, { notify: false, fallbackPhotoDate: false, onlyIfEmpty: false });
        }
      }
      if (failed.length && results.length) {
        const sample = failed.slice(0, 2).join('、') + (failed.length > 2 ? ` 等 ${failed.length} 张` : '');
        error(`已添加 ${results.length} 张，跳过 ${failed.length} 张：${sample}`);
      } else if (failed.length && !results.length) {
        error(total === 1 ? `图片导入失败：${failed[0]}` : `所选 ${total} 张图片均未能导入（请确认格式为 JPG/PNG/WebP 且未损坏）。`);
      } else {
        error('');
        if (syncedDate && results.length > 1) message(`已添加 ${results.length} 张照片，相册日期已按首图 EXIF 调整为 ${syncedDate}。`);
        else if (syncedDate) message(`相册日期已按首张照片 EXIF 调整为 ${syncedDate}。`);
        else if (results.length > 1) message(`已添加 ${results.length} 张照片，点击「保存修改」上传保存。`);
      }
    } catch (e) {
      if (generation === uploadGeneration) error(e.message || '图片读取失败，请重试。');
    } finally {
      if (generation === uploadGeneration) {
        uploading = false;
        controlsDisabled(false);
        hideProgress(results.length ? 360 : 0);
      }
    }
  }
  async function saveAlbum(event) {
    event.preventDefault();
    if (uploading || busy) return;
    const form = event.currentTarget;
    const title = form.elements.title.value.trim();
    if (!title) { error('请填写相册名称。'); form.elements.title.focus(); return; }
    normalizeDate();
    const state = store.snapshot();
    const album = { ...draft.album, title, description: form.elements.description.value.trim(), collection: form.elements.collection.value,
      date: dateString(draft.date), month: draft.date[1],
      tags: parseTags(form.elements.tags.value) };
    const film = filmValue(form, album.collection);
    if (film) { album.film = film; delete album.folded; delete album.coverStyle; }
    else {
      if (window.filmRoll?.isFilm({ collection: album.collection })) delete album.film;
      if (draft.foldedTouched) album.folded = Boolean(draft.folded);
      const coverStyle = coverStyleValue(album.collection);
      if (coverStyle) album.coverStyle = coverStyle;
      else delete album.coverStyle;
    }
    if (draft.starred) album.starred = true;
    else delete album.starred;
    if (draft.curated) {
      album.curated = true;
      if (!Number.isInteger(album.curatedOrder) || album.curatedOrder < 0 || album.curatedOrder >= MAX_CURATED_ALBUMS) {
        album.curatedOrder = firstFreeCuratedSlot(state.albums, album.id);
      }
    } else {
      delete album.curated;
      delete album.curatedOrder;
    }
    if (draft.hidden) album.hidden = true;
    else delete album.hidden;
    if (draft.defaultView === 'corridor') album.defaultView = 'corridor';
    else delete album.defaultView;
    if (!album.photos.includes(album.cover)) album.cover = album.photos[0] || null;
    if (album.artBook && album.artBook.mode === 'corridor' && Array.isArray(album.artBook.items)) {
      const validSet = new Set(album.photos || []);
      album.artBook = {
        ...album.artBook,
        items: album.artBook.items.filter(item => item.type !== 'photo' || validSet.has(item.photoId))
      };
    } else if (album.artBook && Array.isArray(album.artBook.pages)) {
      const validSet = new Set(album.photos || []);
      album.artBook = {
        ...album.artBook,
        pages: album.artBook.pages.map(page => ({
          ...page,
          items: (page.items || []).filter(item => item.type !== 'photo' || validSet.has(item.photoId))
        }))
      };
    }
    state.photos.push(...draft.added.filter(photo => album.photos.includes(photo.id)).map(photo => ({ ...photo, collection: album.collection, tags: album.tags })));
    const index = state.albums.findIndex(item => item.id === album.id);
    if (index < 0) state.albums.push(album); else state.albums[index] = album;
    normalizeCuratedSlots(state.albums);
    const currentDraft = draft;
    const onUploaded = (oldSrc, newUrl) => {
      if (draft !== currentDraft || !currentDraft) return;
      for (const item of currentDraft.added) {
        if (item.src === oldSrc) item.src = newUrl;
      }
    };
    return await commit(state, '相册已保存。', false, { onUploaded });
  }
  let aboutDraft = null;
  let aboutBlocksDraft = null;
  const ABOUT_POSITIONS = [
    { value: 'before-heading', label: '标题上方' },
    { value: 'after-body', label: '正文与配图之间' },
    { value: 'after-gallery', label: '配图下方' },
    { value: 'after-signature', label: '签名下方（底部）' }
  ];
  function initialAboutImages(about) {
    if (Array.isArray(about?.images) && about.images.length) {
      return about.images.slice(0, 3).filter(item => item && typeof item.src === 'string').map(item => ({ src: item.src, alt: item.alt || '' }));
    }
    return about?.image ? [{ src: about.image, alt: about.imageAlt || '' }] : [];
  }
  function initialAboutBlocks(about) {
    if (!Array.isArray(about?.blocks)) return [];
    const validPos = new Set(ABOUT_POSITIONS.map(p => p.value));
    const validAlign = new Set(['left', 'center', 'right']);
    return about.blocks.slice(0, 20).filter(item => item && typeof item === 'object').map(item => ({
      id: typeof item.id === 'string' && item.id ? item.id : uid('block'),
      title: typeof item.title === 'string' ? item.title : '',
      text: typeof item.text === 'string' ? item.text : '',
      position: validPos.has(item.position) ? item.position : 'after-gallery',
      align: validAlign.has(item.align) ? item.align : 'left'
    }));
  }
  function mountAbout() {
    const section = document.querySelector('[data-view] .section-block');
    const about = archive.about;
    aboutDraft = initialAboutImages(about);
    aboutBlocksDraft = initialAboutBlocks(about);
    const labels = { name: '名称', heading: '标题', body: '正文', signature: '签名' };
    const form = document.createElement('form');
    form.id = 'about-form';
    form.className = 'about-editor-bar';
    form.innerHTML = '<div class="about-bar-left"><span class="about-bar-status"><span class="about-bar-dot" aria-hidden="true"></span>编辑关于页</span><span class="editor-error" role="alert"></span></div><div class="about-bar-actions"><button type="button" class="about-bar-btn" data-about-add-block>＋ 添加文本框</button><button type="reset" class="about-bar-btn">取消修改</button><button type="submit" class="about-bar-btn about-bar-primary">保存修改</button></div>';
    section.prepend(form);
    const autoSize = area => {
      area.style.height = 'auto';
      area.style.height = `${Math.max(44, area.scrollHeight)}px`;
    };
    const paintAboutBlocks = (focusId = null) => {
      ABOUT_POSITIONS.forEach(({ value: pos }) => {
        const slot = section.querySelector(`[data-about-slot="${pos}"]`);
        if (!slot) return;
        const list = aboutBlocksDraft.filter(item => item.position === pos);
        slot.hidden = list.length === 0;
        slot.innerHTML = list.map((block, idx) => {
          const posOptions = ABOUT_POSITIONS.map(opt => `<option value="${opt.value}"${opt.value === block.position ? ' selected' : ''}>${opt.label}</option>`).join('');
          const alignButtons = [['left', '左对齐'], ['center', '居中'], ['right', '右对齐']].map(([val, label]) => `<button type="button" class="about-block-align-btn" data-block-align="${val}" aria-pressed="${block.align === val}">${label}</button>`).join('');
          return `<div class="about-block-card is-align-${block.align}" data-about-block-card="${esc(block.id)}"><div class="about-block-card-bar"><label class="about-block-pos"><span>位置</span><select data-block-position aria-label="文本框位置">${posOptions}</select></label><div class="about-block-align-group" role="group" aria-label="对齐方式">${alignButtons}</div><div class="about-block-card-ops">${idx > 0 ? '<button type="button" class="about-block-op-btn" data-block-move="-1" aria-label="上移文本框" title="上移">↑</button>' : ''}${idx < list.length - 1 ? '<button type="button" class="about-block-op-btn" data-block-move="1" aria-label="下移文本框" title="下移">↓</button>' : ''}<button type="button" class="about-block-op-btn is-danger" data-block-remove aria-label="删除文本框" title="删除">×</button></div></div><input type="text" class="about-block-title-input" data-block-title value="${esc(block.title)}" maxlength="120" placeholder="小标题（选填，如：版权声明 / 常用器材）" aria-label="文本框标题"><textarea class="about-block-text-input" data-block-text rows="3" maxlength="4000" placeholder="输入自定义文本内容，空行可分段…" aria-label="文本框内容">${esc(block.text)}</textarea></div>`;
        }).join('');
        slot.querySelectorAll('[data-about-block-card]').forEach(card => {
          const blockId = card.dataset.aboutBlockCard;
          const block = aboutBlocksDraft.find(item => item.id === blockId);
          if (!block) return;
          const titleEl = card.querySelector('[data-block-title]');
          const textEl = card.querySelector('[data-block-text]');
          const posEl = card.querySelector('[data-block-position]');
          titleEl.addEventListener('input', () => { block.title = titleEl.value; });
          textEl.addEventListener('input', () => { block.text = textEl.value; autoSize(textEl); });
          requestAnimationFrame(() => autoSize(textEl));
          posEl.addEventListener('change', () => {
            block.position = posEl.value;
            paintAboutBlocks(block.id);
          });
          card.addEventListener('click', event => {
            if (busy || uploading) return;
            const alignBtn = event.target.closest('[data-block-align]');
            if (alignBtn) {
              block.align = alignBtn.dataset.blockAlign;
              card.classList.remove('is-align-left', 'is-align-center', 'is-align-right');
              card.classList.add(`is-align-${block.align}`);
              card.querySelectorAll('[data-block-align]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.blockAlign === block.align)));
              return;
            }
            const moveBtn = event.target.closest('[data-block-move]');
            if (moveBtn) {
              const dir = Number(moveBtn.dataset.blockMove);
              const samePos = aboutBlocksDraft.filter(item => item.position === block.position);
              const curIdx = samePos.indexOf(block);
              const swapBlock = samePos[curIdx + dir];
              if (swapBlock) {
                const a = aboutBlocksDraft.indexOf(block);
                const b = aboutBlocksDraft.indexOf(swapBlock);
                [aboutBlocksDraft[a], aboutBlocksDraft[b]] = [aboutBlocksDraft[b], aboutBlocksDraft[a]];
                paintAboutBlocks(block.id);
              }
              return;
            }
            if (event.target.closest('[data-block-remove]')) {
              const i = aboutBlocksDraft.indexOf(block);
              if (i >= 0) aboutBlocksDraft.splice(i, 1);
              paintAboutBlocks();
            }
          });
        });
      });
      if (focusId) {
        const targetCard = section.querySelector(`[data-about-block-card="${CSS.escape(focusId)}"]`);
        if (targetCard) {
          targetCard.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
          targetCard.querySelector('[data-block-text]')?.focus({ preventScroll: true });
        }
      }
    };
    form.querySelector('[data-about-add-block]').addEventListener('click', () => {
      if (busy || uploading) return;
      if (aboutBlocksDraft.length >= 20) { error('关于页最多添加 20 个自定义文本框。'); return; }
      const item = { id: uid('block'), title: '', text: '', position: 'after-gallery', align: 'left' };
      aboutBlocksDraft.push(item);
      error('');
      paintAboutBlocks(item.id);
    });
    paintAboutBlocks();
    section.querySelectorAll('[data-about-field]').forEach(slot => {
      const key = slot.dataset.aboutField;
      const isArea = ['heading', 'body'].includes(key);
      const input = document.createElement(isArea ? 'textarea' : 'input');
      input.name = key;
      input.setAttribute('form', form.id);
      input.setAttribute('aria-label', labels[key]);
      input.dataset.inlineField = '';
      input.className = `about-editor-field about-editor-${key}`;
      input.value = about[key] || '';
      if (isArea) {
        input.rows = Math.max(key === 'body' ? 4 : 2, (about[key] || '').split('\n').length);
        input.addEventListener('input', () => autoSize(input));
      }
      slot.replaceChildren(input);
      if (isArea) requestAnimationFrame(() => autoSize(input));
    });

    const gallery = section.querySelector('[data-about-gallery]');
    if (!gallery) return;
    const manager = document.createElement('div');
    manager.className = 'about-photo-manager';
    manager.dataset.aboutPhotoManager = '';
    manager.innerHTML = `<input type="hidden" name="photo" form="about-form" value=""><div class="about-photo-bar"><div class="about-photo-meta"><span class="about-photo-title">关于页配图</span><span class="about-photo-count" data-about-photo-count></span><span class="about-photo-hint">最多 3 张，支持相册选图或本地上传</span></div><div class="about-photo-actions"><button type="button" class="about-tool-btn" data-about-toggle-tray aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 16-5-5-6 6-3-3-4 4"/></svg><span>从相册选择</span></button><button type="button" class="about-tool-btn" data-about-upload-btn><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4m0 0-4 4m4-4 4 4M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg><span>本地上传</span></button><input type="file" data-about-upload-input accept="image/jpeg,image/png,image/webp" multiple hidden></div></div><div class="about-photo-slots" data-about-slots></div><div class="about-photo-tray" data-about-tray hidden><div class="about-tray-filters" data-about-tray-filters></div><div class="about-tray-grid" data-about-tray-grid></div></div>`;
    gallery.before(manager);

    const countEl = manager.querySelector('[data-about-photo-count]');
    const slotsEl = manager.querySelector('[data-about-slots]');
    const trayEl = manager.querySelector('[data-about-tray]');
    const filtersEl = manager.querySelector('[data-about-tray-filters]');
    const gridEl = manager.querySelector('[data-about-tray-grid]');
    const toggleTrayBtn = manager.querySelector('[data-about-toggle-tray]');
    const uploadBtn = manager.querySelector('[data-about-upload-btn]');
    const uploadInput = manager.querySelector('[data-about-upload-input]');
    let trayAlbum = 'all';

    const paintGalleryPreview = () => {
      gallery.innerHTML = aboutDraft.map((item, idx) => `<figure class="about-gallery-item"><img class="about-image" ${idx === 0 ? 'data-about-image ' : ''}src="${esc(item.src)}" alt="${esc(item.alt || '')}" decoding="async" /></figure>`).join('');
      window.archiveUI?.syncAboutGallery?.(gallery);
    };

    const paintTray = () => {
      if (trayEl.hidden) return;
      const albumsWithPhotos = archive.albums.filter(a => !a.hidden && a.photos && a.photos.length);
      filtersEl.innerHTML = `<button type="button" class="about-tray-filter${trayAlbum === 'all' ? ' is-active' : ''}" data-tray-album="all">全部照片</button>` +
        albumsWithPhotos.map(a => `<button type="button" class="about-tray-filter${trayAlbum === a.id ? ' is-active' : ''}" data-tray-album="${esc(a.id)}">${esc(a.title)}</button>`).join('');
      const usedPhotoIds = new Set(archive.albums.filter(a => !a.hidden).flatMap(a => a.photos || []));
      const targetAlbum = trayAlbum === 'all' ? null : archive.albums.find(a => a.id === trayAlbum);
      const list = targetAlbum
        ? targetAlbum.photos.map(id => archive.photos.find(p => p.id === id)).filter(Boolean)
        : archive.photos.filter(p => usedPhotoIds.has(p.id));
      const full = aboutDraft.length >= 3;
      gridEl.innerHTML = list.length
        ? list.map(photo => {
            const pickedIdx = aboutDraft.findIndex(item => item.src === photo.src);
            const selected = pickedIdx >= 0;
            return `<button type="button" class="about-tray-thumb${selected ? ' is-selected' : ''}${full && !selected ? ' is-dimmed' : ''}" data-tray-photo="${esc(photo.id)}" aria-pressed="${selected}" title="${esc(photo.title)}"><img src="${esc(photo.src)}" alt="${esc(photo.alt || photo.title)}" loading="lazy" decoding="async">${selected ? `<span class="about-tray-badge">${pickedIdx + 1}</span>` : ''}</button>`;
          }).join('')
        : '<p class="about-tray-empty">暂无可选照片，可点击上方「本地上传」导入。</p>';
    };

    const paintSlots = () => {
      countEl.textContent = `${aboutDraft.length} / 3`;
      const canRemove = aboutDraft.length > 1;
      const cards = aboutDraft.map((item, idx) => `<div class="about-slot-card"><img src="${esc(item.src)}" alt="${esc(item.alt || '')}" decoding="async"><span class="about-slot-num">${String(idx + 1).padStart(2, '0')}</span><div class="about-slot-controls">${idx > 0 ? `<button type="button" class="about-slot-btn" data-slot-move="${idx}:-1" aria-label="向左移动第 ${idx + 1} 张配图" title="左移">←</button>` : ''}${idx < aboutDraft.length - 1 ? `<button type="button" class="about-slot-btn" data-slot-move="${idx}:1" aria-label="向右移动第 ${idx + 1} 张配图" title="右移">→</button>` : ''}<button type="button" class="about-slot-btn about-slot-remove" data-slot-remove="${idx}" ${canRemove ? '' : 'disabled'} aria-label="移除第 ${idx + 1} 张配图" title="${canRemove ? '移除' : '至少保留 1 张配图'}">×</button></div></div>`).join('');
      const addTile = aboutDraft.length < 3
        ? `<button type="button" class="about-slot-add" data-about-open-tray><span aria-hidden="true">＋</span><span>添加配图</span><small>还可加 ${3 - aboutDraft.length} 张</small></button>`
        : '';
      slotsEl.innerHTML = cards + addTile;
      paintGalleryPreview();
      paintTray();
    };

    const setTrayOpen = open => {
      trayEl.hidden = !open;
      toggleTrayBtn.setAttribute('aria-expanded', String(open));
      toggleTrayBtn.classList.toggle('is-active', open);
      if (open) paintTray();
    };

    toggleTrayBtn.addEventListener('click', () => {
      if (busy || uploading) return;
      setTrayOpen(trayEl.hidden);
    });
    slotsEl.addEventListener('click', event => {
      if (busy || uploading) return;
      if (event.target.closest('[data-about-open-tray]')) { setTrayOpen(true); return; }
      const moveBtn = event.target.closest('[data-slot-move]');
      if (moveBtn) {
        const [idx, dir] = moveBtn.dataset.slotMove.split(':').map(Number);
        const swap = idx + dir;
        if (swap >= 0 && swap < aboutDraft.length) {
          [aboutDraft[idx], aboutDraft[swap]] = [aboutDraft[swap], aboutDraft[idx]];
          error('');
          paintSlots();
        }
        return;
      }
      const removeBtn = event.target.closest('[data-slot-remove]');
      if (removeBtn && aboutDraft.length > 1) {
        aboutDraft.splice(Number(removeBtn.dataset.slotRemove), 1);
        error('');
        paintSlots();
      }
    });
    filtersEl.addEventListener('click', event => {
      const btn = event.target.closest('[data-tray-album]');
      if (!btn) return;
      trayAlbum = btn.dataset.trayAlbum;
      paintTray();
    });
    gridEl.addEventListener('click', event => {
      if (busy || uploading) return;
      const btn = event.target.closest('[data-tray-photo]');
      if (!btn) return;
      const photo = archive.photos.find(p => p.id === btn.dataset.trayPhoto);
      if (!photo) return;
      const existing = aboutDraft.findIndex(item => item.src === photo.src);
      if (existing >= 0) {
        if (aboutDraft.length <= 1) { error('至少保留 1 张关于页配图。'); return; }
        aboutDraft.splice(existing, 1);
        error('');
        paintSlots();
        return;
      }
      if (aboutDraft.length >= 3) {
        error('关于页最多配置 3 张图片，请先移除一张再选择。');
        return;
      }
      aboutDraft.push({ src: photo.src, alt: photo.alt || photo.title || '' });
      error('');
      paintSlots();
    });

    uploadBtn.addEventListener('click', () => {
      if (busy || uploading) return;
      if (aboutDraft.length >= 3) { error('关于页最多配置 3 张图片，请先移除一张后再上传。'); return; }
      uploadInput.click();
    });
    uploadInput.addEventListener('change', async () => {
      const picked = [...uploadInput.files];
      uploadInput.value = '';
      if (uploading || !picked.length) return;
      const room = Math.max(0, 3 - aboutDraft.length);
      if (!room) { error('关于页最多配置 3 张图片，请先移除一张后再上传。'); return; }
      const batch = picked.slice(0, room);
      const truncated = picked.length - batch.length;
      uploading = true;
      const generation = ++uploadGeneration;
      controlsDisabled(true);
      error('');
      showProgress(`正在处理配图 0 / ${batch.length}`, 5, { note: batch[0]?.name || '' });
      const added = [];
      const failed = [];
      try {
        for (let i = 0; i < batch.length; i++) {
          if (generation !== uploadGeneration) return;
          const file = batch[i];
          showProgress(`正在处理配图 ${i + 1} / ${batch.length}`, Math.round((i / batch.length) * 100), { note: file.name || '' });
          await new Promise(r => requestAnimationFrame(r));
          if (generation !== uploadGeneration) return;
          try {
            const encoded = await encodePhotoFile(file);
            added.push({ src: encoded.src, alt: file.name.replace(/\.[^.]+$/, '') });
          } catch (err) {
            failed.push(`${file.name}（${(err && err.message) || '读取失败'}）`);
          }
          showProgress(`正在处理配图 ${i + 1} / ${batch.length}`, Math.round(((i + 1) / batch.length) * 100), { note: file.name || '' });
        }
        if (generation !== uploadGeneration) return;
        if (added.length) {
          aboutDraft.push(...added);
          paintSlots();
        }
        if (failed.length) error(`配图导入跳过 ${failed.length} 张：${failed[0]}`);
        else if (truncated > 0) error(`关于页最多配置 3 张，已添加前 ${added.length} 张。`);
        else error('');
      } finally {
        if (generation === uploadGeneration) {
          uploading = false;
          controlsDisabled(false);
          paintSlots();
          hideProgress(added.length ? 320 : 0);
        }
      }
    });

    paintSlots();
    form.onreset = () => window.archiveUI.refresh();
    form.onsubmit = event => { event.preventDefault(); saveAbout(form); };
  }
  async function saveAbout(form) {
    const next = store.snapshot();
    for (const [key, value] of new FormData(form)) {
      if (key !== 'photo') next.about[key] = value.trim();
    }
    const chosen = Array.isArray(aboutDraft) && aboutDraft.length
      ? aboutDraft.slice(0, 3).map(item => ({ src: item.src, alt: item.alt || '' }))
      : initialAboutImages(next.about);
    const legacyId = form.elements.photo?.value;
    if (legacyId) {
      const photo = archive.photos.find(item => item.id === legacyId);
      if (photo) chosen[0] = { src: photo.src, alt: photo.alt || photo.title || '' };
    }
    if (chosen.length) {
      next.about.images = chosen;
      next.about.image = chosen[0].src;
      next.about.imageAlt = chosen[0].alt || '';
    }
    if (Array.isArray(aboutBlocksDraft)) {
      const cleaned = aboutBlocksDraft.slice(0, 20).map(item => ({
        id: item.id || uid('block'),
        title: String(item.title || '').trim(),
        text: String(item.text || '').trim(),
        position: item.position || 'after-gallery',
        align: ['left', 'center', 'right'].includes(item.align) ? item.align : 'left'
      })).filter(item => item.title || item.text);
      if (cleaned.length) next.about.blocks = cleaned;
      else delete next.about.blocks;
    }
    const onUploaded = (oldSrc, newUrl) => {
      if (!Array.isArray(aboutDraft)) return;
      for (const item of aboutDraft) {
        if (item.src === oldSrc) item.src = newUrl;
      }
    };
    return commit(next, '关于页已保存。', false, { onUploaded });
  }
  const RESERVED_CATEGORY_TITLES = new Set(['全部相册', '精选相册']);
  function editCategory(id = null) {
    if (!enabled || busy || id === 'all' || id === '__curated__') return;
    categoryNav.querySelector('.category-inline-form')?.remove();
    const category = archive.collections.find(item => item.id === id);
    if (id && !category) return;
    const anchor = id
      ? [...categoryNav.querySelectorAll('[data-edit-category]')].find(button => button.dataset.editCategory === id).closest('.collection-nav-row')
      : categoryNav.querySelector('[data-category-create]');
    const form = document.createElement('form');
    form.className = 'category-inline-form';
    form.innerHTML = `<label>${category ? '分类名称' : '新分类名称'}<input name="category" value="${esc(category?.title || '')}" maxlength="40" required autocomplete="off" ${id ? `data-rename-category="${esc(id)}"` : ''}></label><div class="category-form-actions"><button type="submit">保存</button><button type="button" data-category-cancel>取消</button></div><p class="category-form-error" role="alert"></p>`;
    if (!id) form.dataset.newCategoryForm = '';
    if (id) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'category-delete-action';
      remove.dataset.deleteCategory = id;
      remove.textContent = '删除分类';
      form.querySelector('.category-form-actions').append(remove);
      remove.addEventListener('click', async () => {
        if (!enabled || busy || uploading) return;
        const state = store.snapshot();
        state.collections = state.collections.filter(item => item.id !== id);
        let fallback = state.collections.find(item => item.title === '暂未分类');
        if (!fallback) {
          fallback = { id: uid('collection'), title: '暂未分类' };
          state.collections.push(fallback);
        }
        state.albums.forEach(album => { if (album.collection === id) album.collection = fallback.id; });
        state.photos.forEach(photo => { if (photo.collection === id) photo.collection = fallback.id; });
        form.querySelectorAll('button, input').forEach(control => control.disabled = true);
        if (!await commit(state, '分类已删除，内容已归入暂未分类。', true)) {
          form.querySelectorAll('button, input').forEach(control => control.disabled = false);
        }
      });
    }
    anchor.after(form);
    form.setAttribute('role', 'dialog');
    form.setAttribute('aria-label', category ? '修改分类名称' : '新建分类');
    form.setAttribute('popover', 'auto');
    form.showPopover();
    const positionForm = () => {
      const rect = anchor.getBoundingClientRect();
      const width = Math.min(180, innerWidth - 24);
      form.style.width = `${width}px`;
      form.style.left = `${Math.max(12, Math.min(rect.right + 44, innerWidth - width - 12))}px`;
      form.style.top = `${Math.max(12, Math.min(rect.top, innerHeight - form.offsetHeight - 12))}px`;
    };
    positionForm();
    const popupObserver = new ResizeObserver(positionForm);
    popupObserver.observe(form);
    const popupEvents = new AbortController();
    window.addEventListener('resize', positionForm, {signal: popupEvents.signal});
    document.addEventListener('scroll', positionForm, {capture: true, signal: popupEvents.signal});
    form.addEventListener('toggle', event => {
      if (event.newState === 'closed') { popupObserver.disconnect(); popupEvents.abort(); form.remove(); }
    });
    const input = form.elements.category;
    input.focus();
    input.select();
    const dismiss = () => { form.remove(); anchor.querySelector('[data-edit-category]')?.focus(); if (!id) anchor.focus(); };
    form.querySelector('[data-category-cancel]').addEventListener('click', dismiss);
    form.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dismiss(); }
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (busy) return;
      const title = input.value.trim();
      const feedback = form.querySelector('.category-form-error');
      if (!title || RESERVED_CATEGORY_TITLES.has(title) || archive.collections.some(item => item.id !== id && item.title === title)) {
        feedback.textContent = RESERVED_CATEGORY_TITLES.has(title) ? '该名称为系统保留分类。' : '请输入不重复的分类名称。'; input.focus(); return;
      }
      const state = store.snapshot();
      if (id) state.collections.find(item => item.id === id).title = title;
      else state.collections.push({ id: uid('collection'), title });
      form.querySelectorAll('button, input').forEach(control => control.disabled = true);
      if (await commit(state, id ? '分类已重命名。' : '分类已添加。')) {
        const savedId = id || state.collections[state.collections.length - 1].id;
        [...categoryNav.querySelectorAll('[data-edit-category]')].find(button => button.dataset.editCategory === savedId)?.focus();
      } else form.querySelectorAll('button, input').forEach(control => control.disabled = false);
    });
  }
  categoryNav.addEventListener('click', event => {
    const edit = event.target.closest('[data-edit-category]');
    if (edit) editCategory(edit.dataset.editCategory);
    else if (event.target.closest('[data-category-create]')) editCategory();
  });
  notice.addEventListener('click', async event => {
    if (event.target.closest('[data-notice-close]')) {
      hideNotice(true);
      return;
    }
    if (event.target.closest('[data-editor-undo]') && undo) {
      clearTimeout(noticeTimer); noticeTimer = 0;
      await commit(undo, '已撤销删除。');
    }
  });
  if (store.error) message(store.error);
})();
