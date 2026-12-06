(async () => {
  'use strict';
  await window.archiveStore.ready;
  const { photos, albums } = window.ARCHIVE;
  const photoMap = new Map(photos.map(photo => [photo.id, photo]));
  const view = document.querySelector('[data-view]');
  const sidebar = document.querySelector('.sidebar');
  const navIndicator = document.querySelector('[data-nav-indicator]');
  const pageTitle = document.querySelector('[data-page-title]');
  const collectionNav = document.querySelector('[data-collection-nav]');
  const collectionIndicator = document.querySelector('[data-collection-indicator]');
  let indicatorAnimation = null;
  const lightbox = document.querySelector('[data-lightbox]');
  const pdFigure = lightbox.querySelector('.pd-figure');
  const pdTech = lightbox.querySelector('.pd-tech');
  const photoMat = lightbox.querySelector('[data-photo-mat]');
  const filmTop = lightbox.querySelector('[data-photo-film-top]');
  const filmBottom = lightbox.querySelector('[data-photo-film-bottom]');
  const lightboxImage = document.querySelector('[data-lightbox-image]');
  const menuButton = document.querySelector('[data-menu-button]');
  const mobileMenu = document.querySelector('#mobile-menu');
  const monthGuide = document.querySelector('[data-month-guide]');
  const monthMarkers = [...monthGuide.querySelectorAll('.month-marker')];
  let focusedMonth = 0;
  const CURATED_COLLECTION_ID = '__curated__';
  let activeCollection = 'all';
  let activeView = 'albums';
  let lightboxIds = [];
  let lightboxIndex = 0;
  let lastFocus = null;
  let touchStartX = null;
  let lastHash = null;
  let albumReturnPosition = null;
  let albumListScroll = 0;
  let restoreFrame = 0;
  let renderedPage = null;
  let routeToken = 0;
  let pendingHash = null;
  const pageAnimations = [];
  const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';
  const EASE_EXIT = 'cubic-bezier(0.4, 0, 1, 1)';
  history.scrollRestoration = 'manual';
  window.addEventListener('scroll', () => {
    if (activeView === 'albums' && !(location.hash || '#albums').startsWith('#album/')) albumListScroll = window.scrollY;
  }, { passive: true });
  document.addEventListener('click', event => {
    const card = event.target.closest('a[data-album]');
    if (activeView !== 'albums' || !card || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    albumReturnPosition = { top: window.scrollY, collection: activeCollection };
  }, true);
  // 防盗图基础保护：禁止右键保存菜单与图片原生拖拽（保留表单输入框正常右键复制粘贴）。
  document.addEventListener('contextmenu', event => {
    if (event.target.closest('input, textarea, [contenteditable]')) return;
    event.preventDefault();
  });
  document.addEventListener('dragstart', event => {
    if (event.target.closest('img, a[data-album], .pg-tile, .film-frame, .pd-mat, .about-gallery-item')) {
      event.preventDefault();
    }
  });

  const escape = value => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  const number = value => String(value).padStart(2, '0');

  function section(title, subtitle, content, sectionClass = '', rowClass = '') {
    const blockCls = sectionClass ? `section-block ${sectionClass}` : 'section-block';
    const titleRowCls = rowClass ? `section-title-row ${rowClass}` : 'section-title-row';
    return `<section class="${blockCls}"><div class="${titleRowCls}"><h2 class="section-title">${title}</h2><div class="section-heading-actions">${activeView === 'albums' && activeCollection === 'all' ? '<button type="button" class="editor-action new-album-action" data-new-album>＋ 新建相册</button>' : ''}<span class="section-subtitle">${subtitle}</span></div></div>${content}</section>`;
  }

  function updateMonthGuide(nearest = -1, position = nearest, proximity = 1) {
    monthMarkers.forEach((marker, index) => {
      const distance = Math.abs(index - position);
      const influence = nearest < 0 ? 0 : (index === nearest ? 1 : Math.exp(-distance * distance / 2) * 0.72) * proximity;
      marker.style.setProperty('--month-influence', influence.toFixed(3));
      marker.classList.toggle('is-nearest', index === nearest && proximity > 0.15);
    });
  }

  function monthPosition(event) {
    const first = monthMarkers[0].getBoundingClientRect();
    const second = monthMarkers[1].getBoundingClientRect();
    const step = second.top - first.top;
    if (step <= 0) return focusedMonth;
    return Math.max(0, Math.min(11, (event.clientY - first.top - first.height / 2) / step));
  }

  function selectMonth(index) {
    if (activeView !== 'albums') return;
    focusedMonth = index;
    const findShelf = () => {
      const scope = activeCollection === 'all' ? view : [...view.querySelectorAll('[data-collection-section]')].find(section => section.dataset.collectionSection === activeCollection);
      return [...(scope?.querySelectorAll('[data-shelf-month]') || [])].find(shelf => Number(shelf.dataset.shelfMonth.split('/')[1]) === index + 1);
    };
    let target = findShelf();
    if (!target && activeCollection !== 'all') {
      activeCollection = 'all';
      renderAlbums();
      moveCollectionIndicator(true);
      target = findShelf();
    }
    updateMonthGuide(index);
    target?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }

  monthGuide.addEventListener('click', event => selectMonth(Math.round(monthPosition(event))));
  monthGuide.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch') return;
    const position = monthPosition(event);
    const nearest = Math.round(position);
    const bounds = monthGuide.getBoundingClientRect();
    const proximity = Math.max(0, 1 - Math.max(0, event.clientX - bounds.left - 90) / 100);
    focusedMonth = nearest;
    updateMonthGuide(nearest, position, proximity);
  });
  monthGuide.addEventListener('pointerleave', () => {
    updateMonthGuide(document.activeElement === monthGuide ? focusedMonth : -1);
  });
  monthGuide.addEventListener('focus', () => updateMonthGuide(focusedMonth));
  monthGuide.addEventListener('blur', () => updateMonthGuide());
  monthGuide.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      selectMonth(focusedMonth);
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    if (event.key === 'Home') focusedMonth = 0;
    else if (event.key === 'End') focusedMonth = 11;
    else focusedMonth = Math.max(0, Math.min(11, focusedMonth + (event.key === 'ArrowDown' ? 1 : -1)));
    updateMonthGuide(focusedMonth);
  });

  function moveNavIndicator(animate = true) {
    if (!navIndicator) return;
    const active = document.querySelector('.primary-nav [data-nav][aria-current="page"]');
    if (!animate || reduceMotion.matches) navIndicator.classList.remove('is-ready');
    else navIndicator.classList.add('is-ready');
    if (!active || active.offsetWidth === 0) {
      navIndicator.style.opacity = '0';
      return;
    }
    navIndicator.style.width = `${active.offsetWidth}px`;
    navIndicator.style.transform = `translate3d(${active.offsetLeft}px, 0, 0)`;
    navIndicator.style.opacity = '1';
    if (!animate && !reduceMotion.matches) {
      requestAnimationFrame(() => navIndicator.classList.add('is-ready'));
    }
  }

  function setNavCurrent(currentNav, animate = true) {
    const target = currentNav === 'album' ? 'albums' : currentNav;
    document.querySelectorAll('[data-nav]').forEach(link => {
      if (link.dataset.nav === target) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    moveNavIndicator(animate);
  }

  function publicAlbums() {
    return albums.filter(album => !album.hidden);
  }

  function visibleAlbums() {
    return document.body.classList.contains('edit-mode') ? albums : publicAlbums();
  }

  function activePhotos() {
    const used = new Set(publicAlbums().flatMap(album => album.photos || []));
    return photos.filter(photo => used.has(photo.id));
  }

  function setSidebar(title, currentNav) {
    document.body.classList.toggle('album-detail-mode', currentNav === 'album');
    document.body.classList.toggle('random-mode', currentNav === 'random');
    window.artBook?.syncToggleButton?.();
    document.querySelector('.sidebar-inner > div:first-child').style.removeProperty('height');
    document.querySelector('.sidebar-guide').style.removeProperty('height');
    const description = document.querySelector('[data-album-description]');
    description.classList.remove('empty-edit-slot');
    document.querySelector('[data-album-keywords]').classList.remove('empty-edit-slot');
    document.querySelector('[data-album-keywords]').style.removeProperty('height');
    document.querySelector('.sidebar-index').style.removeProperty('height');
    description.hidden = true;
    description.textContent = '';
    const keywords = document.querySelector('[data-album-keywords]');
    keywords.hidden = true;
    keywords.replaceChildren();
    pageTitle.textContent = title;
    monthGuide.hidden = currentNav !== 'albums';
    updateMonthGuide();
    collectionNav.hidden = currentNav !== 'albums';
    setNavCurrent(currentNav, lastHash !== null);
    document.title = `${title} · Xia0zHi`;
    const shownAlbums = visibleAlbums();
    document.querySelector('[data-album-summary]').innerHTML = `<span data-album-count>${number(shownAlbums.length)}</span> 本相册`;
    document.querySelector('[data-photo-count]').textContent = number(activePhotos().length);
    collectionNav.querySelectorAll('[data-collection]').forEach(button => {
      const cid = button.dataset.collection;
      const count = cid === 'all'
        ? shownAlbums.length
        : cid === CURATED_COLLECTION_ID
          ? shownAlbums.filter(album => Boolean(album.curated)).slice(0, window.albumBooks?.maxCurated || 6).length
          : shownAlbums.filter(album => album.collection === cid).length;
      button.querySelector('[data-collection-count]').textContent = number(count);
      const current = cid === activeCollection;
      button.classList.toggle('is-active', current);
      button.setAttribute('aria-pressed', String(current));
    });
  }

  function moveCollectionIndicator(animate = false) {
    const button = [...collectionNav.querySelectorAll('[data-collection]')].find(item => item.dataset.collection === activeCollection);
    if (!button || collectionNav.hidden) return;
    const nav = collectionNav.getBoundingClientRect();
    const mobile = matchMedia('(max-width: 760px)').matches;
    let x, y;
    if (mobile) {
      const rect = button.getBoundingClientRect();
      x = rect.left + rect.width / 2 - 3 - nav.left + collectionNav.scrollLeft;
      y = rect.bottom + 5 - nav.top + collectionNav.scrollTop;
    } else {
      const label = button.querySelector('.collection-label').getBoundingClientRect();
      x = (activeCollection === 'all' ? label.left - 16 : label.right + 8) - nav.left + collectionNav.scrollLeft;
      y = label.top + label.height / 2 - nav.top + collectionNav.scrollTop - 4;
    }
    const previous = getComputedStyle(collectionIndicator).transform;
    indicatorAnimation?.cancel();
    const next = `translate(${x}px, ${y}px)`;
    collectionIndicator.style.transform = next;
    collectionIndicator.style.opacity = '1';
    if (animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      indicatorAnimation = collectionIndicator.animate([
        { transform: previous },
        { transform: `${next} translateY(${mobile ? '-3px' : '-6px'})`, offset: 0.78 },
        { transform: next }
      ], { duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    }
  }

  function collectionDefinitions() {
    return [...collectionNav.querySelectorAll('[data-collection]')]
      .filter(button => button.dataset.collection !== 'all')
      .map(button => ({ id: button.dataset.collection, title: button.querySelector('.collection-label').textContent }));
  }

  function scrollToCollection() {
    const target = [...view.querySelectorAll('[data-collection-section]')].find(item => item.dataset.collectionSection === activeCollection);
    target?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }

  function renderAlbums() {
    activeView = 'albums';
    setSidebar('相册', 'albums');
    const dateKey = album => album.date || (album.month ? `0001-${String(album.month).padStart(2, '0')}-01` : '0000-00-00');
    const sortAlbums = list => list.map((album, index) => ({ album, index }))
      .sort((a, b) => dateKey(b.album).localeCompare(dateKey(a.album)) || a.index - b.index)
      .map(item => item.album);
    const shown = visibleAlbums();
    const sorted = sortAlbums(shown);
    const categorySections = collectionDefinitions().map(collection => {
      const isCurated = collection.id === CURATED_COLLECTION_ID;
      const grouped = isCurated
        ? (window.albumBooks.sortCurated ? window.albumBooks.sortCurated(shown) : sortAlbums(shown.filter(album => Boolean(album.curated))).slice(0, window.albumBooks?.maxCurated || 6))
        : sortAlbums(shown.filter(album => album.collection === collection.id));
      const body = isCurated
        ? `<div class="album-shelves">${window.albumBooks.curatedShelf(grouped, photoMap)}</div>`
        : window.albumBooks.shelves(grouped, photoMap, { groupByMonth: false });
      return `<section class="collection-section" data-collection-section="${escape(collection.id)}"><div class="section-title-row is-albums-hero"><h2 class="section-title">${escape(collection.title)}</h2><span class="section-subtitle">${number(grouped.length)} ALBUMS</span></div>${body}</section>`;
    }).join('');
    view.innerHTML = activeCollection === 'all'
      ? section('全部相册', `${number(sorted.length)} ALBUMS`, window.albumBooks.shelves(sorted, photoMap), 'albums-hero-section', 'is-albums-hero')
      : categorySections;
    window.albumBooks.enhance(view, shown, photoMap);
    renderedPage = '#albums';
  }

  const normalizeTag = tag => String(tag).replace(/^#+/, '').trim();
  function photoTags(photo) {
    return [...new Set([...(photo.tags || []), ...publicAlbums().filter(album => album.photos.includes(photo.id)).flatMap(album => album.tags || [])].map(normalizeTag).filter(Boolean))];
  }
  function keywordLink(tag, firstPhoto) {
    return '#photos?' + new URLSearchParams({ tag, first: firstPhoto || '' });
  }
  function renderPhotos(params = new URLSearchParams()) {
    activeView = 'photos';
    const tag = normalizeTag(params.get('tag') || '');
    setSidebar(tag ? '#' + tag : '照片', 'photos');
    const pool = activePhotos();
    const curatedPhotoIds = activeCollection === CURATED_COLLECTION_ID
      ? new Set(publicAlbums().filter(album => album.curated).slice(0, window.albumBooks?.maxCurated || 6).flatMap(album => album.photos || []))
      : null;
    const filtered = tag
      ? pool.filter(photo => photoTags(photo).includes(tag))
      : activeCollection === 'all'
        ? pool
        : curatedPhotoIds
          ? pool.filter(photo => curatedPhotoIds.has(photo.id))
          : pool.filter(photo => photo.collection === activeCollection);
    view.replaceChildren();
    window.photoGallery.mount(view, filtered, openPhoto, {
      firstPhoto: params.get('first'),
      title: tag ? '#' + tag : '照片',
      gallery: window.ARCHIVE.gallery || null,
      allPhotoIds: pool.map(photo => photo.id),
      editable: !tag && document.body.classList.contains('edit-mode')
    });
    renderedPage = '#photos' + (params.toString() ? '?' + params.toString() : '');
  }

  // 画册等高齐边排布：保持照片原始顺序与宽高比（不裁切），消除横竖图混排留白，容器高度随照片数量自然伸展。
  const albumLayout = (() => {
    let observer = null;
    let frame = 0;
    let observed = null;
    const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

    function ratioOf(photo) {
      if (photo?.width && photo?.height) return clamp(photo.width / photo.height, 0.35, 3.5);
      const size = photo && window.PHOTO_GALLERY?.sizes?.[photo.id];
      if (size && size[0] && size[1]) return clamp(size[0] / size[1], 0.35, 3.5);
      return null;
    }

    function itemRatio(node) {
      const img = node.querySelector('img');
      if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
        return clamp(img.naturalWidth / img.naturalHeight, 0.35, 3.5);
      }
      const preset = parseFloat(node.dataset.ratio);
      return Number.isFinite(preset) && preset > 0 ? clamp(preset, 0.35, 3.5) : 4 / 3;
    }

    function rowHeight(row, W, G) {
      let sum = 0;
      for (const entry of row) sum += entry.ratio;
      return (W - G * (row.length - 1)) / Math.max(0.1, sum);
    }

    function layout(container) {
      if (!container || !container.isConnected) return;
      const W = Math.floor(container.clientWidth);
      if (W <= 0) return;
      const G = W < 520 ? 10 : W < 900 ? 12 : 14;
      const targetH = W < 520
        ? Math.round(clamp(W * 0.46, 130, 175))
        : W < 900
          ? Math.round(clamp(W * 0.27, 175, 220))
          : Math.round(clamp(W * 0.215, 205, 268));
      container.style.setProperty('--sheet-gap', `${G}px`);

      const nodes = [...container.children].filter(el => el.matches('.album-sheet-photo, .inline-editor-photo'));
      const upload = container.querySelector('[data-upload-button]');

      if (!nodes.length) {
        if (upload) {
          upload.style.width = `${Math.min(W, 240)}px`;
          upload.style.height = '180px';
        }
        return;
      }

      const entries = nodes.map(node => ({ node, ratio: itemRatio(node), w: 0, h: 0 }));

      // 逐行选取最接近目标行高的断行点，前缀稳定，后续懒加载图片不会抖动上方行。
      const rows = [];
      let start = 0;
      while (start < entries.length) {
        let sum = 0;
        let bestEnd = start;
        let bestDiff = Infinity;
        for (let end = start; end < entries.length; end++) {
          sum += entries[end].ratio;
          const count = end - start + 1;
          const h = (W - G * (count - 1)) / sum;
          const diff = Math.abs(Math.log(Math.max(1, h) / targetH));
          if (diff < bestDiff) { bestDiff = diff; bestEnd = end; }
          if (h <= targetH) break;
        }
        rows.push(entries.slice(start, bestEnd + 1));
        start = bestEnd + 1;
      }

      // 末行孤儿平衡：如果最后一行过空，尝试与上一行合并或重分最后两行。
      if (rows.length >= 2) {
        const last = rows[rows.length - 1];
        const prev = rows[rows.length - 2];
        const hLast = rowHeight(last, W, G);
        if (hLast > targetH * 1.32) {
          let bestPlan = null;
          let bestScore = Infinity;
          const merged = [...prev, ...last];
          const hMerged = rowHeight(merged, W, G);
          if (hMerged >= targetH * 0.66 && hMerged <= targetH * 1.48) {
            const score = Math.abs(Math.log(hMerged / targetH));
            if (score < bestScore) { bestScore = score; bestPlan = [merged]; }
          }
          if (prev.length >= 2) {
            for (let take = 1; take < prev.length; take++) {
              const p1 = prev.slice(0, prev.length - take);
              const p2 = [...prev.slice(prev.length - take), ...last];
              const h1 = rowHeight(p1, W, G);
              const h2 = rowHeight(p2, W, G);
              if (h1 >= targetH * 0.66 && h1 <= targetH * 1.48 && h2 >= targetH * 0.66 && h2 <= targetH * 1.48) {
                const score = Math.max(Math.abs(Math.log(h1 / targetH)), Math.abs(Math.log(h2 / targetH)));
                if (score < bestScore) { bestScore = score; bestPlan = [p1, p2]; }
              }
            }
          }
          if (bestPlan) rows.splice(rows.length - 2, 2, ...bestPlan);
        }
      }

      let lastRowH = targetH;
      let lastRowJustified = false;
      let lastRowUsed = 0;

      rows.forEach((row, rowIndex) => {
        const isLast = rowIndex === rows.length - 1;
        const naturalH = rowHeight(row, W, G);
        const justify = !isLast || naturalH <= targetH * 1.32;
        if (justify) {
          const h = Math.max(80, Math.round(naturalH));
          const avail = Math.max(row.length, W - G * (row.length - 1));
          let used = 0;
          row.forEach((entry, idx) => {
            const w = idx === row.length - 1
              ? Math.max(1, avail - used)
              : Math.max(1, Math.round(naturalH * entry.ratio));
            used += w;
            entry.w = w;
            entry.h = h;
          });
          lastRowH = h;
          lastRowJustified = true;
          lastRowUsed = W;
        } else {
          const baseH = rows.length > 1
            ? clamp(lastRowH, targetH * 0.85, targetH * 1.15)
            : Math.min(targetH * 1.35, W / Math.max(0.5, row[0].ratio));
          const h = Math.max(80, Math.round(Math.min(naturalH, baseH)));
          let used = 0;
          row.forEach((entry, idx) => {
            const w = Math.max(1, Math.min(W, Math.round(h * entry.ratio)));
            entry.w = w;
            entry.h = h;
            used += w + (idx > 0 ? G : 0);
          });
          lastRowH = h;
          lastRowJustified = false;
          lastRowUsed = used;
        }
        for (const entry of row) {
          entry.node.style.width = `${entry.w}px`;
          entry.node.style.height = `${entry.h}px`;
        }
      });

      if (upload) {
        const lastRow = rows[rows.length - 1];
        const lastPhotoW = lastRow[lastRow.length - 1].w;
        const remaining = W - lastRowUsed - G;
        if (!lastRowJustified && remaining >= 130) {
          upload.style.height = `${lastRowH}px`;
          upload.style.width = `${Math.min(remaining, Math.max(140, Math.round(lastRowH * 1.15)))}px`;
        } else {
          upload.style.height = `${lastRowH}px`;
          upload.style.width = `${Math.min(W, Math.max(lastPhotoW, Math.round(lastRowH * 1.2)))}px`;
        }
      }
    }

    function observe(container) {
      if (observer) { observer.disconnect(); observer = null; }
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
      observed = container || null;
      if (!container) return;
      const schedule = () => {
        if (frame || observed !== container) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (observed === container) layout(container);
        });
      };
      layout(container);
      let lastWidth = Math.floor(container.clientWidth);
      observer = new ResizeObserver(() => {
        const width = Math.floor(container.clientWidth);
        if (width > 0 && width !== lastWidth) {
          lastWidth = width;
          schedule();
        }
      });
      observer.observe(container);
      container.querySelectorAll('img').forEach(img => {
        if ((!img.complete || img.naturalWidth === 0) && !img.dataset.layoutBound) {
          img.dataset.layoutBound = '1';
          img.addEventListener('load', schedule, { once: true });
        }
      });
    }

    return { ratioOf, layout, observe };
  })();
  window.albumLayout = albumLayout;

  let currentAlbumRecord = null;
  let lastEnteredAlbumId = null;

  function mountArtBookInView() {
    if (!currentAlbumRecord || !window.artBook?.isActive?.()) return;
    const artMount = view.querySelector('[data-art-book-mount]');
    if (!artMount) return;
    window.artBook.mount(artMount, currentAlbumRecord, photoMap, {
      editing: document.body.classList.contains('edit-mode'),
      onOpenPhoto: (pid, ids, options) => openPhoto(pid, ids, options)
    });
  }

  function renderAlbum(id) {
    const album = albums.find(item => item.id === id);
    if (!album || (album.hidden && !document.body.classList.contains('edit-mode'))) { location.hash = '#albums'; return; }
    currentAlbumRecord = album;
    const enteredNewAlbum = lastEnteredAlbumId !== album.id;
    lastEnteredAlbumId = album.id;
    if (enteredNewAlbum) {
      window.artBook?.setActive?.(album.defaultView === 'corridor', { animate: false });
    }
    activeView = 'album';
    renderedPage = '#album/' + encodeURIComponent(album.id);
    setSidebar(album.title, 'album');
    document.title = `${album.title} · Xia0zHi`;
    const description = document.querySelector('[data-album-description]');
    description.textContent = album.description?.trim() === '月引导栏空白测试相册' ? '' : (album.description?.trim() || '');
    description.hidden = !description.textContent;
    document.querySelector('[data-album-summary]').textContent = window.ARCHIVE.collections.find(item => item.id === album.collection)?.title || '暂未分类';
    document.querySelector('[data-photo-count]').textContent = number(album.photos.length);
    const keywords = document.querySelector('[data-album-keywords]');
    const tags = [...new Set((album.tags || []).map(tag => String(tag).replace(/^#+/, '').trim()).filter(Boolean))];
    keywords.innerHTML = tags.map(tag => `<a class="album-keyword" href="${escape(keywordLink(tag, album.photos[0]))}">#${escape(tag)}</a>`).join('');
    keywords.hidden = tags.length === 0;
    const albumPhotos = album.photos.map(id => photoMap.get(id)).filter(Boolean);
    // 胶片分类浏览时显示暗盒抽片；编辑模式仍使用原画册，以便原位编辑。
    if (window.filmRoll?.isFilm(album) && !document.body.classList.contains('edit-mode')) {
      albumLayout.observe(null);
      view.innerHTML = `${window.filmRoll.render(album, albumPhotos)}<div class="art-book-mount" data-art-book-mount></div>`;
      window.filmRoll.mount(view.querySelector('[data-film-stage]'));
      bindPhotoButtons(album.photos, album.id);
      window.artBook?.warmAlbum?.(album, photoMap);
      mountArtBookInView();
      return;
    }
    const itemsMarkup = albumPhotos.map((photo, index) => {
      const ratio = albumLayout.ratioOf(photo);
      const ratioAttr = ratio ? ` data-ratio="${ratio.toFixed(4)}"` : '';
      const loading = index < 16 ? '' : ' loading="lazy"';
      return `<button type="button" class="album-sheet-photo" data-photo="${escape(photo.id)}"${ratioAttr} aria-label="放大照片：${escape(photo.title)}"><img src="${escape(photo.src)}" alt="${escape(photo.alt)}"${loading} decoding="async"></button>`;
    }).join('');
    view.innerHTML = `<header class="album-sheet-heading"><h2>${escape(album.date || (album.month ? `MONTH ${number(album.month)}` : 'UNDATED'))}</h2><span>${number(albumPhotos.length)} PHOTOGRAPHS</span></header><div class="album-sheet-bar"><a class="back-link" href="#albums"><span aria-hidden="true">←</span> 回到相册</a></div><article class="album-sheet" data-album-sheet="${escape(album.id)}"><div class="album-sheet-photos">${itemsMarkup || '<p class="album-sheet-empty">这一册还没有照片。</p>'}</div><footer class="album-end"><span>end</span><span>PAGE 01</span></footer></article><div class="art-book-mount" data-art-book-mount></div>`;
    const sheet = view.querySelector('[data-album-sheet]');
    albumLayout.observe(sheet.querySelector('.album-sheet-photos'));
    window.albumBooks.palette(album, photoMap).then(color => {
      if (!sheet.isConnected) return;
      sheet.style.setProperty('--album-paper', color);
      const rgb = color.startsWith('rgb') ? color.match(/[\d.]+/g).map(Number) : [181,175,161];
      sheet.style.setProperty('--album-ink', rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722>125 ? '#242722' : '#f6f1e7');
      sheet.dataset.paletteReady = 'true';
    });
    bindPhotoButtons(album.photos, album.id);
    window.artBook?.warmAlbum?.(album, photoMap);
    mountArtBookInView();
  }

  function renderRandom() {
    activeView = 'random';
    renderedPage = '#random';
    setSidebar('随机', 'random');
    view.replaceChildren();
    window.randomCamera.mount(view, activePhotos(), (id, ids, options) => openPhoto(id, ids, options));
  }
  function aboutImagesOf(about) {
    if (Array.isArray(about?.images) && about.images.length) {
      return about.images.slice(0, 3).filter(item => item && typeof item.src === 'string');
    }
    return about?.image ? [{ src: about.image, alt: about.imageAlt || '' }] : [];
  }
  function syncAboutGallery(gallery) {
    if (!gallery) return;
    const items = [...gallery.querySelectorAll('.about-gallery-item')];
    gallery.dataset.count = String(items.length);
    const applyRatio = (item, img) => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        item.classList.toggle('is-portrait', img.naturalHeight > img.naturalWidth);
      }
    };
    items.forEach(item => {
      const img = item.querySelector('img');
      if (!img) return;
      if (img.complete && img.naturalWidth > 0) applyRatio(item, img);
      else img.addEventListener('load', () => applyRatio(item, img), { once: true });
    });
  }
  function renderAbout() {
    activeView = 'about';
    renderedPage = '#about';
    setSidebar('关于', 'about');
    const about = window.ARCHIVE.about;
    const lines = value => escape(value).replace(/\n/g, '<br />');
    const blocks = Array.isArray(about?.blocks) ? about.blocks : [];
    const slotMarkup = position => {
      const list = blocks.filter(item => item && item.position === position && (String(item.title || '').trim() || String(item.text || '').trim()));
      const inner = list.map(item => {
        const align = ['left', 'center', 'right'].includes(item.align) ? item.align : 'left';
        const title = String(item.title || '').trim();
        const text = String(item.text || '').trim();
        return `<aside class="about-text-block is-align-${align}" data-about-block="${escape(item.id || '')}">${title ? `<h3 class="about-block-title">${escape(title)}</h3>` : ''}${text ? `<div class="about-block-body">${text.split(/\n\s*\n/).map(p => `<p>${lines(p)}</p>`).join('')}</div>` : ''}</aside>`;
      }).join('');
      return `<div class="about-custom-slot" data-about-slot="${position}"${list.length ? '' : ' hidden'}>${inner}</div>`;
    };
    const imgs = aboutImagesOf(about);
    const galleryMarkup = `<div class="about-gallery" data-about-gallery data-count="${imgs.length}">${imgs.map((item, idx) => `<figure class="about-gallery-item"><img class="about-image" ${idx === 0 ? 'data-about-image ' : ''}src="${escape(item.src)}" alt="${escape(item.alt || '')}" decoding="async" /></figure>`).join('')}</div>`;
    view.innerHTML = section(`<span data-about-field="name">${escape(about.name)}</span>`, 'BEHIND THE PHOTOGRAPHS', `${slotMarkup('before-heading')}<h2 class="about-heading" data-about-field="heading">${lines(about.heading)}</h2><div class="about-body" data-about-field="body">${about.body.split(/\n\s*\n/).map(text => '<p>' + lines(text) + '</p>').join('')}</div>${slotMarkup('after-body')}${galleryMarkup}${slotMarkup('after-gallery')}<p class="about-signature" data-about-field="signature">${escape(about.signature)}</p>${slotMarkup('after-signature')}<div class="end-note"><a href="#albums">去看相册 ↗</a></div>`);
    syncAboutGallery(view.querySelector('[data-about-gallery]'));
  }

  function bindPhotoButtons(ids, albumId = null) {
    view.querySelectorAll('[data-photo]').forEach(button => button.addEventListener('click', () => {
      openPhoto(button.dataset.photo, ids, { albumId, source: sharedSource(button) });
    }));
  }

  const safeDecode = value => {
    try { return decodeURIComponent(value); }
    catch { return null; }
  };

  const pageKey = hash => {
    if (!hash.startsWith('#album/')) return hash;
    const id = safeDecode(hash.slice(7));
    return id === null ? hash : '#album/' + encodeURIComponent(id);
  };

  function renderPage(hash) {
    if (!hash.startsWith('#album/')) {
      albumLayout.observe(null);
      currentAlbumRecord = null;
      lastEnteredAlbumId = null;
      window.artBook?.unmount?.({ resetActive: true });
    }
    if (hash.startsWith('#album/')) {
      const id = safeDecode(hash.slice(7));
      if (id === null) { location.replace('#albums'); return; }
      renderAlbum(id);
    } else if (hash === '#photos' || hash.startsWith('#photos?')) renderPhotos(new URLSearchParams(hash.split('?')[1]));
    else if (hash === '#about') renderAbout();
    else if (hash === '#random') renderRandom();
    else renderAlbums();
  }

  const navKeyFor = hash => {
    if (hash === '#photos' || hash.startsWith('#photos?')) return 'photos';
    if (hash === '#about') return 'about';
    if (hash === '#random') return 'random';
    return 'albums';
  };
  const hasSidebar = hash => !(hash === '#photos' || hash.startsWith('#photos?') || hash === '#random');

  function cancelPageAnimations() {
    while (pageAnimations.length) pageAnimations.pop().cancel();
  }

  function runPageAnim(node, keyframes, options) {
    if (!node) return null;
    const animation = node.animate(keyframes, options);
    pageAnimations.push(animation);
    if (options?.fill !== 'forwards' && options?.fill !== 'both') {
      animation.finished.catch(() => {}).then(() => {
        const index = pageAnimations.indexOf(animation);
        if (index >= 0) pageAnimations.splice(index, 1);
      });
    }
    return animation;
  }

  function sidebarContentNodes() {
    return [
      pageTitle,
      document.querySelector('.sidebar-index'),
      document.querySelector('[data-album-keywords]'),
      document.querySelector('[data-album-description]'),
      monthGuide,
      collectionNav
    ].filter(node => node && !node.hidden);
  }

  function animatePageExit({ sidebarChanging, sameLayout, isDepthOut }) {
    const mobile = matchMedia('(max-width: 760px)').matches;
    const stickyGallery = document.body.classList.contains('photo-gallery-mode');
    const exitY = isDepthOut ? 8 : -8;
    const mainExit = runPageAnim(
      view,
      stickyGallery
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translate3d(0, ${exitY}px, 0)` }],
      { duration: 90, easing: EASE_EXIT, fill: 'forwards' }
    );
    if (sidebarChanging && sidebar && getComputedStyle(sidebar).display !== 'none') {
      const sideOffset = mobile ? 'translate3d(0, -8px, 0)' : 'translate3d(-10px, 0, 0)';
      runPageAnim(sidebar, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: sideOffset }], {
        duration: 90, easing: EASE_EXIT, fill: 'forwards'
      });
    } else if (sameLayout) {
      sidebarContentNodes().forEach(node => {
        runPageAnim(node, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translate3d(0, -5px, 0)' }], {
          duration: 85, easing: EASE_EXIT, fill: 'forwards'
        });
      });
    }
    return mainExit;
  }

  function animatePageEnter({ hash, sidebarChanging, sameLayout, isDepthOut }) {
    const mobile = matchMedia('(max-width: 760px)').matches;
    // 主视图仅淡入，避免 transform 影响 sticky 画廊、fixed 闪光或全高舞台几何。
    runPageAnim(view, [{ opacity: 0 }, { opacity: 1 }], { duration: 360, easing: EASE_OUT });

    if (sidebarChanging && hasSidebar(hash) && sidebar) {
      const from = mobile ? 'translate3d(0, 10px, 0)' : 'translate3d(-14px, 0, 0)';
      runPageAnim(sidebar, [{ opacity: 0, transform: from }, { opacity: 1, transform: 'none' }], {
        duration: 380, easing: EASE_OUT
      });
    } else if (sameLayout) {
      const y = isDepthOut ? -8 : 10;
      sidebarContentNodes().forEach((node, index) => {
        runPageAnim(node, [{ opacity: 0, transform: `translate3d(0, ${y}px, 0)` }, { opacity: 1, transform: 'none' }], {
          duration: 360, delay: index * 28, easing: EASE_OUT, fill: 'backwards'
        });
      });
    }

    if (activeView === 'albums') {
      const y = isDepthOut ? -10 : 14;
      const blocks = [
        ...view.querySelectorAll('.section-title-row'),
        ...view.querySelectorAll('.month-shelf, .collection-section > .album-shelves')
      ].filter(node => {
        const rect = node.getBoundingClientRect();
        return rect.bottom > -40 && rect.top < window.innerHeight + 120;
      }).slice(0, 6);
      blocks.forEach((node, index) => {
        runPageAnim(node, [{ opacity: 0, transform: `translate3d(0, ${y}px, 0)` }, { opacity: 1, transform: 'none' }], {
          duration: 400, delay: index * 38, easing: EASE_OUT, fill: 'backwards'
        });
      });
    } else if (activeView === 'album') {
      if (window.artBook?.isActive?.()) return;
      const sheet = view.querySelector('[data-album-sheet]');
      if (sheet) {
        // 画册保持精确盒几何，用柔和的渐显与顶部纸面展开营造翻页感。
        runPageAnim(view.querySelector('.album-sheet-heading'), [{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: EASE_OUT });
        runPageAnim(view.querySelector('.back-link'), [{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: 30, easing: EASE_OUT, fill: 'backwards' });
        runPageAnim(sheet, [
          { opacity: 0, clipPath: 'inset(10px 0 0 0)' },
          { opacity: 1, clipPath: 'inset(0 0 0 0)' }
        ], { duration: 380, delay: 25, easing: EASE_OUT, fill: 'backwards' });
        [...sheet.querySelectorAll('.album-sheet-photo')].slice(0, 8).forEach((node, index) => {
          runPageAnim(node, [{ opacity: 0 }, { opacity: 1 }], {
            duration: 340, delay: 65 + index * 30, easing: EASE_OUT, fill: 'backwards'
          });
        });
      } else if (view.querySelector('[data-film-stage]')) {
        runPageAnim(view.querySelector('.film-toolbar'), [{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: EASE_OUT });
        runPageAnim(view.querySelector('[data-film-canister]'), [
          { opacity: 0, transform: 'translate3d(0, 10px, 0)' },
          { opacity: 1, transform: 'none' }
        ], { duration: 380, delay: 35, easing: EASE_OUT, fill: 'backwards' });
        runPageAnim(view.querySelector('[data-film-window]'), [{ opacity: 0 }, { opacity: 1 }], {
          duration: 380, delay: 75, easing: EASE_OUT, fill: 'backwards'
        });
      }
    } else if (activeView === 'about') {
      const blocks = [
        view.querySelector('.section-title-row'),
        view.querySelector('.about-heading'),
        view.querySelector('.about-body'),
        view.querySelector('.about-gallery'),
        view.querySelector('.about-signature'),
        view.querySelector('.end-note')
      ].filter(Boolean);
      blocks.forEach((node, index) => {
        const isImage = node.matches('.about-gallery');
        runPageAnim(node, [
          { opacity: 0, transform: isImage ? 'translate3d(0, 14px, 0) scale(0.99)' : 'translate3d(0, 12px, 0)' },
          { opacity: 1, transform: 'none' }
        ], { duration: isImage ? 460 : 400, delay: index * 42, easing: EASE_OUT, fill: 'backwards' });
      });
    } else if (activeView === 'photos') {
      [...view.querySelectorAll('.pg-hero-meta > *')].forEach((node, index) => {
        runPageAnim(node, [{ opacity: 0, transform: 'translate3d(0, 10px, 0)' }, { opacity: 1, transform: 'none' }], {
          duration: 400, delay: 50 + index * 45, easing: EASE_OUT, fill: 'backwards'
        });
      });
    } else if (activeView === 'random') {
      runPageAnim(view.querySelector('.instant-camera'), [
        { opacity: 0, transform: 'translate3d(0, 16px, 0)' },
        { opacity: 1, transform: 'none' }
      ], { duration: 440, delay: 25, easing: EASE_OUT, fill: 'backwards' });
      runPageAnim(view.querySelector('.ic-hint'), [
        { opacity: 0, transform: 'translate3d(0, 10px, 0)' },
        { opacity: 1, transform: 'none' }
      ], { duration: 360, delay: 110, easing: EASE_OUT, fill: 'backwards' });
    }
  }

  function renderRoute({ immediate = false } = {}) {
    const hash = location.hash || '#albums';
    if (!immediate && pendingHash === hash) return;
    pendingHash = null;
    const token = ++routeToken;
    const navigate = lastHash !== null && lastHash !== hash;
    const previousHash = lastHash;
    cancelAnimationFrame(restoreFrame);
    cancelPageAnimations();
    closeMenu();

    // 详情页：点击缩略图时已经同步打开，这里只处理深链接与前进/后退。
    const photoMatch = hash.match(/^#photo\/([^?]+)(?:\?(.*))?$/);
    if (photoMatch) {
      lastHash = hash;
      const id = safeDecode(photoMatch[1]);
      const album = albums.find(item => item.id === new URLSearchParams(photoMatch[2] || '').get('album'));
      const editing = document.body.classList.contains('edit-mode');
      const albumHidden = Boolean(album && album.hidden && !editing);
      const backdrop = album && !albumHidden ? '#album/' + encodeURIComponent(album.id) : '#photos';
      const visiblePhotoIds = new Set(activePhotos().map(photo => photo.id));
      if (id === null || !photoMap.has(id) || albumHidden || (!editing && !visiblePhotoIds.has(id))) {
        if (lightbox.open) closeDetail({ animate: false });
        location.replace(albumHidden ? '#albums' : backdrop);
        return;
      }
      if (lightbox.open && detailAlbumId === (album?.id ?? null) && lightboxIds.includes(id)) {
        if (lightboxIds[lightboxIndex] !== id) {
          lightboxIndex = lightboxIds.indexOf(id);
          displayPhoto();
        }
        return;
      }
      if (lightbox.open) {
        detailAlbumId = album?.id ?? null;
        detailReturnHash = backdrop;
      }
      if (renderedPage !== pageKey(backdrop) || !view.childElementCount) renderPage(backdrop);
      document.dispatchEvent(new Event('archive:render'));
      openPhoto(id, album ? album.photos : activePhotos().map(photo => photo.id), {
        albumId: album?.id ?? null,
        source: sourceFor(id),
        returnHash: backdrop,
        syncHistory: false
      });
      return;
    }

    if (hash.startsWith('#album/') && safeDecode(hash.slice(7)) === null) {
      if (lightbox.open) closeDetail({ animate: false });
      location.replace('#albums');
      return;
    }

    const willRender = renderedPage !== pageKey(hash) || !view.childElementCount;
    const sidebarChanging = hasSidebar(previousHash || '#albums') !== hasSidebar(hash);
    const sameLayout = hasSidebar(previousHash || '#albums') && hasSidebar(hash);
    const isDepthOut = Boolean(previousHash?.startsWith('#album/') && hash === '#albums');

    const commit = (animateEnter) => {
      if (token !== routeToken) return;
      pendingHash = null;
      cancelPageAnimations();
      if (navigate && activeView === 'albums' && hash.startsWith('#album/') && !previousHash?.startsWith('#album/')) {
        albumReturnPosition = { top: albumReturnPosition?.top ?? albumListScroll, collection: activeCollection };
      }
      const returning = navigate && hash === '#albums' && previousHash?.startsWith('#album/') && albumReturnPosition;
      if (returning) activeCollection = albumReturnPosition.collection;
      lastHash = hash;
      // 同一个页面原地返回：保留原有 DOM、图片与滚动位置，只做视觉过渡。
      if (renderedPage !== pageKey(hash) || !view.childElementCount) {
        renderPage(hash);
        document.dispatchEvent(new Event('archive:render'));
        moveCollectionIndicator();
        if (returning) {
          const top = albumReturnPosition.top;
          window.scrollTo({ top, behavior: 'instant' });
          restoreFrame = requestAnimationFrame(() => {
            if ((location.hash || '#albums') === '#albums') window.scrollTo({ top, behavior: 'instant' });
          });
          albumReturnPosition = null;
        } else if (navigate) window.scrollTo({ top: 0, behavior: 'instant' });
        if (animateEnter) animatePageEnter({ hash, sidebarChanging, sameLayout, isDepthOut });
        return;
      }
      setNavCurrent(navKeyFor(hash), animateEnter);
      moveCollectionIndicator();
    };

    if (lightbox.open) {
      closeDetail({ animate: navigate, after: () => commit(false) });
      return;
    }

    const animateRoute = navigate && !immediate && !reduceMotion.matches;
    if (animateRoute && willRender && view.childElementCount > 0) {
      pendingHash = hash;
      setNavCurrent(navKeyFor(hash), true);
      const exit = animatePageExit({ sidebarChanging, sameLayout, isDepthOut });
      (exit ? exit.finished.catch(() => {}) : Promise.resolve()).then(() => commit(true));
      return;
    }

    commit(animateRoute);
  }

  const tagForm = lightbox.querySelector('#photo-tag-form');
  const editTags = lightbox.querySelector('[data-edit-photo-tags]');
  const exifForm = lightbox.querySelector('#photo-exif-form');
  const editExif = lightbox.querySelector('[data-edit-photo-exif]');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const tagScroll = lightbox.querySelector('[data-photo-scroll]');
  let detailAlbumId = null;
  let detailSource = null;
  let detailReturnHash = '#albums';
  let closeToken = 0;
  let closingFromHistory = false;
  const photoRoute = id => `#photo/${encodeURIComponent(id)}${detailAlbumId ? `?album=${encodeURIComponent(detailAlbumId)}` : ''}`;

  // 记录照片入口，返回时恢复到原来的缩略图焦点。
  const sharedSource = node => node?.querySelector('[data-shared]') || node?.querySelector('img') || null;
  function sourceFor(id) {
    const node = [...view.querySelectorAll('[data-photo-id],[data-photo]')]
      .find(item => (item.dataset.photoId || item.dataset.photo) === id);
    return sharedSource(node);
  }
  // 辅助文字在正文之后淡入；带 data-intro 的节点在截图时保持隐藏。
  function beginIntro() {
    delete lightbox.dataset.intro;
    if (reduceMotion.matches) return;
    lightbox.dataset.intro = 'in';
  }


  const isEditMode = () => document.body.classList.contains('edit-mode');
  const tagStatus = tagForm.querySelector('[data-tag-save-status]');
  const tagAlert = tagForm.querySelector('[role="alert"]');
  const tagInput = tagForm.elements.tags;
  let tagSaveTimer = 0;
  let tagComposing = false;
  let tagSaving = false;
  let tagPending = false;

  function parseTagInput(raw) {
    return [...new Set(String(raw || '').split(/[#，,\s]+/u).map(normalizeTag).filter(Boolean))];
  }
  function sameTagList(a, b) {
    const left = (a || []).map(normalizeTag).filter(Boolean);
    const right = (b || []).map(normalizeTag).filter(Boolean);
    return left.length === right.length && left.every((val, idx) => val === right[idx]);
  }
  function setTagStatus(text, state = '') {
    if (!tagStatus) return;
    tagStatus.textContent = text;
    if (state) tagStatus.dataset.state = state;
    else delete tagStatus.dataset.state;
  }
  function renderPhotoKeywords(photo) {
    if (!photo) return;
    document.querySelector('[data-photo-keywords]').innerHTML = photoTags(photo)
      .map(tag => `<a href="${escape(keywordLink(tag, photo.id))}">#${escape(tag)}</a>`)
      .join('');
  }
  async function flushPhotoTags({ closeAfter = false, id = lightboxIds[lightboxIndex], silent = true } = {}) {
    if (tagSaveTimer) { clearTimeout(tagSaveTimer); tagSaveTimer = 0; }
    if (!isEditMode()) { setTagEditor(false); return; }
    if (!id) return;
    const photo = photoMap.get(id);
    if (!photo) return;
    const tags = parseTagInput(tagInput.value);
    if (sameTagList(photo.tags || [], tags)) {
      if (closeAfter) { setTagEditor(false); editTags.focus(); }
      return;
    }
    if (tagSaving) {
      tagPending = true;
      return;
    }
    tagSaving = true;
    tagPending = false;
    tagAlert.textContent = '';
    setTagStatus('保存中…', 'saving');
    try {
      const saved = await window.archiveEditor.savePhotoTags(id, tags, { silent });
      if (!saved) throw Error('请检查浏览器存储后重试。');
      const current = photoMap.get(id);
      if (lightbox.open && lightboxIds[lightboxIndex] === id && current) {
        renderPhotoKeywords(current);
        setTagStatus('✓ 已自动保存', 'saved');
        if (closeAfter && !tagPending) {
          setTagEditor(false);
          editTags.focus();
        }
      }
    } catch (error) {
      if (lightbox.open && lightboxIds[lightboxIndex] === id) {
        tagAlert.textContent = '保存失败：' + error.message;
        setTagStatus('保存失败', 'error');
      }
    } finally {
      tagSaving = false;
      if (tagPending && !tagForm.hidden && lightbox.open && lightboxIds[lightboxIndex] === id) {
        tagPending = false;
        flushPhotoTags({ closeAfter, id, silent });
      }
    }
  }
  function schedulePhotoTagSave() {
    if (tagSaveTimer) clearTimeout(tagSaveTimer);
    if (!isEditMode() || tagComposing) return;
    const id = lightboxIds[lightboxIndex];
    const photo = photoMap.get(id);
    if (!photo) return;
    const tags = parseTagInput(tagInput.value);
    if (sameTagList(photo.tags || [], tags)) {
      setTagStatus('输入完自动保存');
      return;
    }
    setTagStatus('即将自动保存…', 'pending');
    tagSaveTimer = setTimeout(() => {
      tagSaveTimer = 0;
      flushPhotoTags({ closeAfter: false, id, silent: true });
    }, 600);
  }
  function setTagEditor(open) {
    if (tagSaveTimer) { clearTimeout(tagSaveTimer); tagSaveTimer = 0; }
    const show = Boolean(open) && isEditMode();
    tagForm.hidden = !show;
    editTags.setAttribute('aria-expanded', String(show));
    tagAlert.textContent = '';
    setTagStatus('输入完自动保存');
    if (show) {
      const photo = photoMap.get(lightboxIds[lightboxIndex]);
      tagInput.value = (photo.tags || []).map(tag => '#' + normalizeTag(tag)).join(' ');
      tagInput.focus();
    }
  }
  editTags.addEventListener('click', () => {
    if (!isEditMode()) return;
    if (!tagForm.hidden) {
      flushPhotoTags({ closeAfter: true, silent: true });
      return;
    }
    setTagEditor(true);
  });
  tagInput.addEventListener('compositionstart', () => { tagComposing = true; });
  tagInput.addEventListener('compositionend', () => {
    tagComposing = false;
    schedulePhotoTagSave();
  });
  tagInput.addEventListener('input', schedulePhotoTagSave);
  tagInput.addEventListener('blur', () => {
    if (!tagForm.hidden && isEditMode()) flushPhotoTags({ closeAfter: false, silent: true });
  });
  tagInput.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      flushPhotoTags({ closeAfter: true, silent: true });
    }
  });
  tagForm.addEventListener('submit', event => {
    event.preventDefault();
    flushPhotoTags({ closeAfter: true, silent: true });
  });

  function formatExposureValue(value) {
    const num = Number(value);
    if (!(num > 0)) return '';
    return num < 1 ? `1/${Math.round(1 / num)}` : String(+num.toFixed(3));
  }
  function parseExifForm(form) {
    const next = {};
    const rawExp = form.elements.exposure.value.trim().replace(/(?:s|秒|")$/i, '').trim();
    if (rawExp) {
      const frac = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(rawExp);
      const val = frac ? Number(frac[1]) / Number(frac[2]) : Number(rawExp);
      if (!Number.isFinite(val) || val <= 0 || val > 3600) throw Error('快门格式如 1/500 或 2');
      next.exposure = val;
    }
    const rawIso = form.elements.iso.value.trim().replace(/^iso\s*/i, '').trim();
    if (rawIso) {
      const val = Number(rawIso);
      if (!Number.isInteger(val) || val < 1 || val > 1000000) throw Error('ISO 应为正整数（如 400）');
      next.iso = val;
    }
    const rawAp = form.elements.aperture.value.trim().replace(/^f\/?\s*/i, '').trim();
    if (rawAp) {
      const val = Number(rawAp);
      if (!Number.isFinite(val) || val < 0.5 || val > 128) throw Error('光圈格式如 2.8 或 f/2.8');
      next.aperture = val;
    }
    const rawFl = form.elements.focalLength.value.trim().replace(/\s*mm$/i, '').trim();
    if (rawFl) {
      const val = Number(rawFl);
      if (!Number.isFinite(val) || val < 1 || val > 5000) throw Error('焦段格式如 50 或 50mm');
      next.focalLength = val;
    }
    const camera = form.elements.camera.value.trim();
    if (camera) next.camera = camera;
    const lens = form.elements.lens.value.trim();
    if (lens) next.lens = lens;
    return next;
  }
  let exifFormToken = 0;
  function setExifEditor(open) {
    exifFormToken++;
    const show = Boolean(open) && isEditMode();
    exifForm.hidden = !show;
    editExif.setAttribute('aria-expanded', String(show));
    exifForm.querySelector('[role="alert"]').textContent = '';
    if (show) {
      const token = exifFormToken;
      const photo = photoMap.get(lightboxIds[lightboxIndex]);
      if (!photo) return;
      const fill = exif => {
        if (token !== exifFormToken || exifForm.hidden) return;
        exifForm.elements.exposure.value = formatExposureValue(exif?.exposure);
        exifForm.elements.iso.value = exif?.iso ? String(exif.iso) : '';
        exifForm.elements.aperture.value = exif?.aperture ? String(+Number(exif.aperture).toFixed(1)) : '';
        exifForm.elements.focalLength.value = exif?.focalLength ? String(+Number(exif.focalLength).toFixed(1)) : '';
        exifForm.elements.camera.value = exif?.camera || '';
        exifForm.elements.lens.value = exif?.lens || '';
      };
      fill(photo.exif || {});
      window.photoExif.read(photo).then(exif => { fill(exif); alignDetailTech(); });
      exifForm.elements.exposure.focus();
    }
    alignDetailTech();
  }
  editExif.addEventListener('click', () => { if (isEditMode()) setExifEditor(exifForm.hidden); });
  exifForm.querySelector('[data-cancel-photo-exif]').addEventListener('click', () => {
    setExifEditor(false);
    editExif.focus();
  });
  exifForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!isEditMode()) { setExifEditor(false); return; }
    const id = lightboxIds[lightboxIndex];
    const submit = exifForm.querySelector('[type="submit"]');
    if (submit.disabled) return;
    let exif;
    try { exif = parseExifForm(exifForm); }
    catch (error) { exifForm.querySelector('[role="alert"]').textContent = error.message; return; }
    submit.disabled = true;
    try {
      const saved = await window.archiveEditor.savePhotoExif(id, exif);
      if (!lightbox.open || lightboxIds[lightboxIndex] !== id) return;
      if (!saved) throw Error('请检查浏览器存储后重试。');
      displayPhoto();
      editExif.focus();
    } catch (error) {
      exifForm.querySelector('[role="alert"]').textContent = '保存失败：' + error.message;
    } finally { submit.disabled = false; }
  });
  document.addEventListener('archive:mode', () => {
    if (!isEditMode()) { setTagEditor(false); setExifEditor(false); }
  });

  const pdBody = lightbox.querySelector('[data-photo-body]');
  const modeDock = lightbox.querySelector('[data-photo-mode-dock]');
  const modeSwitcher = document.querySelector('[data-mode-switcher]');
  const modeHome = modeSwitcher?.parentElement || null;
  const modeAnchor = modeSwitcher?.nextSibling || null;

  function syncModeDock() {
    if (!modeSwitcher || !modeDock) return;
    if (lightbox.open) {
      if (modeSwitcher.parentElement !== modeDock) modeDock.append(modeSwitcher);
      modeSwitcher.classList.toggle('is-vertical', !matchMedia('(max-width: 900px)').matches);
    } else {
      modeSwitcher.classList.remove('is-vertical');
      if (modeHome && modeSwitcher.parentElement !== modeHome) {
        modeHome.insertBefore(modeSwitcher, modeAnchor);
      }
    }
  }

  // 桌面端将右侧直方图/EXIF 面板顶部与相片画框上沿对齐；手机端（<=640px）按实际内容自适应扩展取景框留白，让标题/标签与 2×2 EXIF 紧贴底部翻页线。
  function alignDetailTech() {
    if (!lightbox.open) {
      pdTech.style.removeProperty('--tech-x');
      pdTech.style.removeProperty('--tech-y');
      modeDock?.style.removeProperty('--dock-y');
      detailStage.style.removeProperty('--mobile-stage-h');
      return;
    }
    if (matchMedia('(max-width: 900px)').matches) {
      pdTech.style.removeProperty('--tech-x');
      pdTech.style.removeProperty('--tech-y');
      modeDock?.style.removeProperty('--dock-y');
      if (matchMedia('(max-width: 640px)').matches) {
        const scrollH = tagScroll.clientHeight;
        const storyEl = lightbox.querySelector('.pd-story');
        const exifDl = lightbox.querySelector('.viewer-exif dl');
        if (scrollH > 0 && storyEl && exifDl && getComputedStyle(exifDl).display !== 'none') {
          const padTop = parseFloat(getComputedStyle(tagScroll).paddingTop) || 10;
          const figGap = parseFloat(getComputedStyle(pdFigure).rowGap) || 12;
          const greenH = storyEl.offsetHeight + figGap + exifDl.offsetHeight;
          const targetStageH = Math.max(220, Math.floor(scrollH - padTop - figGap - greenH - 14));
          detailStage.style.setProperty('--mobile-stage-h', `${targetStageH}px`);
        } else {
          detailStage.style.removeProperty('--mobile-stage-h');
        }
      } else {
        detailStage.style.removeProperty('--mobile-stage-h');
      }
      return;
    }
    detailStage.style.removeProperty('--mobile-stage-h');
    const stageRect = detailStage.getBoundingClientRect();
    const figRect = pdFigure.getBoundingClientRect();
    const scrollRect = tagScroll.getBoundingClientRect();
    const viewportRight = scrollRect.left + tagScroll.clientWidth;
    const matW = photoMat.offsetWidth;
    const matH = photoMat.offsetHeight;
    const techW = pdTech.offsetWidth;
    const techH = pdTech.offsetHeight;
    if (!stageRect.width || !matW || !techW) return;
    const matTop = stageRect.top + (stageRect.height - matH) / 2;
    const matRight = stageRect.left + (stageRect.width + matW) / 2;
    const techY = Math.max(0, Math.min(matTop - stageRect.top + 8, Math.max(0, stageRect.height - techH)));
    const desiredLeft = (matRight + viewportRight - techW) / 2;
    const minLeft = matRight + 16;
    const dockReserve = modeDock && modeSwitcher?.parentElement === modeDock ? 64 : 16;
    const maxLeft = Math.max(minLeft, viewportRight - techW - dockReserve);
    const clampedLeft = Math.min(maxLeft, Math.max(minLeft, desiredLeft));
    const unshiftedLeft = figRect.right - techW;
    pdTech.style.setProperty('--tech-x', `${(clampedLeft - unshiftedLeft).toFixed(2)}px`);
    pdTech.style.setProperty('--tech-y', `${techY.toFixed(2)}px`);
    if (modeDock && pdBody) {
      const dockY = (stageRect.top + techY) - pdBody.getBoundingClientRect().top;
      modeDock.style.setProperty('--dock-y', `${Math.max(58, dockY).toFixed(2)}px`);
    }
  }

  lightboxImage.addEventListener('load', () => {
    if (lightboxImage.naturalWidth && lightboxImage.naturalHeight && !lightboxImage.hasAttribute('width')) {
      photoMat.style.setProperty('--photo-ar', `${lightboxImage.naturalWidth} / ${lightboxImage.naturalHeight}`);
    }
    alignDetailTech();
  });

  function displayPhoto(analysisDelay = 0) {
    setTagEditor(false);
    setExifEditor(false);
    const photo = photoMap.get(lightboxIds[lightboxIndex]);
    const album = albums.find(item => item.id === detailAlbumId) || albums.find(item => item.photos.includes(photo.id));
    const filmAlbum = (detailAlbumId && albums.find(item => item.id === detailAlbumId && window.filmRoll?.isFilm(item)))
      || albums.find(item => item.photos.includes(photo.id) && window.filmRoll?.isFilm(item))
      || null;
    const isFilm = Boolean(window.filmRoll && (
      detailAlbumId
        ? (album && window.filmRoll.isFilm(album)) || window.filmRoll.isFilm(photo)
        : filmAlbum || window.filmRoll.isFilm(photo)
    ));
    photoMat.classList.toggle('is-film', isFilm);
    if (isFilm) {
      const stock = window.filmRoll.stock(filmAlbum || album || { id: photo.id, photos: [photo.id] });
      const frameIndex = filmAlbum ? filmAlbum.photos.indexOf(photo.id) + 1 : lightboxIndex + 1;
      const frameNo = number(Math.max(1, frameIndex));
      filmTop.textContent = `XZ ${stock.iso}${stock.suffix || ''} · ${stock.process}`;
      filmBottom.innerHTML = `<b>${frameNo}</b><span class="pd-film-dx"></span><b>${frameNo}A ▸</b>`;
    } else {
      filmTop.textContent = '';
      filmBottom.textContent = '';
    }
    const size = (photo.width && photo.height && [photo.width, photo.height]) || window.PHOTO_GALLERY?.sizes?.[photo.id];
    lightboxImage.src = photo.src;
    lightboxImage.alt = photo.alt;
    if (size) {
      lightboxImage.width = size[0];
      lightboxImage.height = size[1];
      photoMat.style.setProperty('--photo-ar', `${size[0]} / ${size[1]}`);
    } else {
      lightboxImage.removeAttribute('width');
      lightboxImage.removeAttribute('height');
      if (lightboxImage.complete && lightboxImage.naturalWidth) {
        photoMat.style.setProperty('--photo-ar', `${lightboxImage.naturalWidth} / ${lightboxImage.naturalHeight}`);
      } else {
        photoMat.style.removeProperty('--photo-ar');
      }
    }
    window.photoViewer.show(photo, analysisDelay);
    document.querySelector('[data-lightbox-title]').textContent = photo.title;
    document.querySelector('[data-lightbox-caption]').textContent = photo.description || photo.note || '';
    document.querySelector('[data-photo-album]').textContent = album ? album.title : '照片';
    const date = photo.date || album?.date || '';
    document.querySelector('[data-photo-date]').textContent = date ? String(date).replace(/-/g, '.') : '';
    document.querySelector('[data-photo-location]').textContent = photo.location || '';
    document.querySelector('[data-photo-meta]').hidden = !date && !photo.location;
    document.querySelector('[data-lightbox-counter]').textContent = `${number(lightboxIndex + 1)} / ${number(lightboxIds.length)}`;
    const back = document.querySelector('[data-photo-back]');
    back.setAttribute('href', detailReturnHash);
    document.querySelector('[data-photo-back-label]').textContent =
      detailReturnHash.startsWith('#album/') ? '回到相册' : detailReturnHash.startsWith('#photos') ? '回到照片' : '返回';
    document.querySelector('[data-photo-keywords]').innerHTML = photoTags(photo).map(tag => `<a href="${escape(keywordLink(tag, photo.id))}">#${escape(tag)}</a>`).join('');
    const total = lightboxIds.length;
    const previous = photoMap.get(lightboxIds[(lightboxIndex - 1 + total) % total]);
    const next = photoMap.get(lightboxIds[(lightboxIndex + 1) % total]);
    document.querySelector('[data-photo-prev-title]').textContent = total > 1 ? previous.title : '';
    document.querySelector('[data-photo-next-title]').textContent = total > 1 ? next.title : '';
    for (const button of [document.querySelector('[data-lightbox-prev]'), document.querySelector('[data-lightbox-next]')]) {
      button.hidden = total < 2;
      button.disabled = total < 2;
    }
    if (total > 1) { const preload = new Image(); preload.src = next.src; }
    alignDetailTech();
  }

  function openPhoto(id, ids = photos.map(photo => photo.id), { albumId = null, source = null, animate = true, returnHash = null, syncHistory = true } = {}) {
    if (!photoMap.has(id)) return;
    lightboxIds = ids.filter(photoId => photoMap.has(photoId));
    if (!lightboxIds.includes(id)) lightboxIds.push(id);
    lightboxIndex = lightboxIds.indexOf(id);
    const wasOpen = lightbox.open;
    if (!wasOpen) {
      detailAlbumId = albumId;
      detailSource = source || sourceFor(id);
      detailReturnHash = returnHash || (location.hash && !location.hash.startsWith('#photo/') ? location.hash : '#albums');
      lastFocus = detailSource?.closest('button, a') || document.activeElement;
    }
    lightbox.getAnimations().forEach(animation => animation.cancel());
    photoMat.getAnimations().forEach(animation => animation.cancel());
    closeToken++;
    if (!lightbox.open) {
      lightbox.showModal();
      document.body.classList.add('modal-open');
    }
    syncModeDock();
    displayPhoto(animate && !reduceMotion.matches ? 300 : 0);
    requestAnimationFrame(() => alignDetailTech());
    tagScroll.scrollTop = 0;
    if (!wasOpen) {
      if (animate && !reduceMotion.matches) {
        lightbox.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: EASE_OUT });
        photoMat.animate([
          { opacity: 0, transform: 'translate3d(0, 10px, 0) scale(.978)' },
          { opacity: 1, transform: 'none' }
        ], { duration: 340, easing: EASE_OUT });
      }
      beginIntro();
    }
    if (syncHistory) {
      history[wasOpen ? 'replaceState' : 'pushState']({ photo: true }, '', photoRoute(id));
      lastHash = location.hash;
    }
  }

  // 上一张 / 下一张：内容立即切换，旧图快照在同样的位置淡出，形成位移 + 交叉溶解。
  let moveGhost = null;
  function movePhoto(direction) {
    if (lightboxIds.length < 2) return;
    if (!tagForm.hidden && isEditMode()) flushPhotoTags({ closeAfter: false, id: lightboxIds[lightboxIndex], silent: true });
    delete lightbox.dataset.intro;
    const stage = lightbox.querySelector('.pd-stage');
    const story = lightbox.querySelector('.pd-story');
    const animate = !reduceMotion.matches;
    moveGhost?.remove();
    moveGhost = null;
    photoMat.getAnimations().forEach(animation => animation.cancel());
    story.getAnimations().forEach(animation => animation.cancel());
    if (animate) {
      const stageRect = stage.getBoundingClientRect();
      const rect = photoMat.getBoundingClientRect();
      const imgRect = lightboxImage.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const ghost = photoMat.cloneNode(true);
        ghost.removeAttribute('data-photo-mat');
        ghost.querySelectorAll('[data-lightbox-image],[data-photo-film-top],[data-photo-film-bottom]').forEach(node => {
          node.removeAttribute('data-lightbox-image');
          node.removeAttribute('data-photo-film-top');
          node.removeAttribute('data-photo-film-bottom');
          node.removeAttribute('view-transition-name');
        });
        const ghostImg = ghost.querySelector('img');
        if (ghostImg) ghostImg.style.cssText = `width:${imgRect.width}px;height:${imgRect.height}px;max-width:none;max-height:none`;
        ghost.className = `${photoMat.className} pd-ghost`;
        ghost.setAttribute('aria-hidden', 'true');
        ghost.style.left = `${rect.left - stageRect.left}px`;
        ghost.style.top = `${rect.top - stageRect.top}px`;
        ghost.style.width = `${rect.width}px`;
        ghost.style.height = `${rect.height}px`;
        stage.append(ghost);
        moveGhost = ghost;
        ghost.animate([
          { opacity: 1, transform: 'none' },
          { opacity: 0, transform: `translate3d(${-16 * direction}px, 0, 0)` }
        ], { duration: 280, easing: 'cubic-bezier(.4,0,.6,1)' }).finished.catch(() => {}).then(() => {
          ghost.remove();
          if (moveGhost === ghost) moveGhost = null;
        });
      }
    }
    lightboxIndex = (lightboxIndex + direction + lightboxIds.length) % lightboxIds.length;
    displayPhoto(animate ? 340 : 0);
    history.replaceState(history.state, '', photoRoute(lightboxIds[lightboxIndex]));
    lastHash = location.hash;
    if (animate) {
      photoMat.animate([
        { opacity: 0, transform: `translate3d(${16 * direction}px, 0, 0)` },
        { opacity: 1, transform: 'none' }
      ], { duration: 320, easing: 'cubic-bezier(.22,.61,.24,1)' });
      story.animate([
        { opacity: 0, transform: `translate3d(${10 * direction}px, 0, 0)` },
        { opacity: 1, transform: 'none' }
      ], { duration: 300, easing: 'cubic-bezier(.22,.61,.24,1)' });
    }
  }

  // 只动画化当前详情层，避免整页截图及共享元素重栅格化。
  function closeDetail({ animate = true, after = null } = {}) {
    if (!lightbox.open) { after?.(); return; }
    moveGhost?.remove();
    moveGhost = null;
    photoMat.getAnimations().forEach(animation => animation.cancel());
    const token = ++closeToken;
    if (!animate || reduceMotion.matches) { lightbox.close(); after?.(); return; }
    after?.();
    const fade = lightbox.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: EASE_EXIT });
    photoMat.animate([{ transform: 'none' }, { transform: 'scale(.985)' }], { duration: 220, easing: EASE_EXIT });
    fade.finished.then(() => { if (token === closeToken) lightbox.close(); }).catch(() => { if (token === closeToken) lightbox.close(); });
  }

  function requestClose() {
    if (!lightbox.open || closingFromHistory) return;
    if (!tagForm.hidden && isEditMode()) flushPhotoTags({ closeAfter: false, id: lightboxIds[lightboxIndex], silent: true });
    if (history.state?.photo) {
      // 防止连点两次返回把历史倒退两条
      closingFromHistory = true;
      setTimeout(() => { closingFromHistory = false; }, 900);
      history.back();
      return;
    }
    history.replaceState(null, '', detailReturnHash);
    closeDetail();
  }

  document.querySelector('[data-photo-back]').addEventListener('click', event => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    requestClose();
  });
  document.querySelector('[data-lightbox-close]').addEventListener('click', requestClose);
  document.querySelector('[data-lightbox-prev]').addEventListener('click', () => movePhoto(-1));
  document.querySelector('[data-lightbox-next]').addEventListener('click', () => movePhoto(1));
  lightbox.addEventListener('cancel', event => { event.preventDefault(); requestClose(); });
  lightbox.addEventListener('click', event => { if (event.target === lightbox) requestClose(); });
  lightbox.addEventListener('keydown', event => {
    if (tagForm.contains(event.target) || exifForm.contains(event.target)) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); movePhoto(event.key === 'ArrowRight' ? 1 : -1); }
  });
  const detailStage = lightbox.querySelector('.pd-stage');
  detailStage.addEventListener('touchstart', event => { touchStartX = event.changedTouches[0].clientX; }, { passive: true });
  detailStage.addEventListener('touchend', event => { if (touchStartX === null) return; const distance = event.changedTouches[0].clientX - touchStartX; if (Math.abs(distance) > 50) movePhoto(distance > 0 ? -1 : 1); touchStartX = null; }, { passive: true });
  lightbox.addEventListener('close', () => {
    closeToken++;
    closingFromHistory = false;
    moveGhost?.remove();
    moveGhost = null;
    document.body.classList.remove('modal-open');
    syncModeDock();
    delete lightbox.dataset.intro;
    lightbox.getAnimations().forEach(animation => animation.cancel());
    photoMat.getAnimations().forEach(animation => animation.cancel());
    if (lastFocus?.isConnected) lastFocus.focus({ preventScroll: true });
  });
  document.querySelector('[data-photo-keywords]').addEventListener('click', event => {
    const link = event.target.closest('a');
    if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const target = link.getAttribute('href');
    history.replaceState(null, '', target);
    closeDetail({ animate: false });
    renderRoute();
  });
  document.querySelector('[data-random]').addEventListener('click', () => { location.hash = '#random'; });

  collectionNav.addEventListener('click', event => {
    const button = event.target.closest('[data-collection]');
    if (!button) return;
    const previous = activeCollection;
    activeCollection = button.dataset.collection;
    if (activeView === 'photos') renderPhotos();
    else if (previous === 'all' || activeCollection === 'all') {
      renderAlbums();
      if (previous !== activeCollection && !reduceMotion.matches) {
        runPageAnim(view, [{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: EASE_OUT });
      }
    } else setSidebar('相册', 'albums');
    moveCollectionIndicator(true);
    if (activeView === 'albums' && activeCollection !== 'all') scrollToCollection();
  });
  window.addEventListener('resize', () => { moveCollectionIndicator(); moveNavIndicator(false); syncModeDock(); alignDetailTech(); });
  document.fonts?.ready?.then(() => moveNavIndicator(false));
  collectionNav.addEventListener('scroll', () => moveCollectionIndicator(), { passive: true });
  function closeMenu() { mobileMenu.hidden = true; menuButton.setAttribute('aria-expanded', 'false'); menuButton.setAttribute('aria-label', '打开菜单'); }
  menuButton.addEventListener('click', () => { mobileMenu.hidden = !mobileMenu.hidden; menuButton.setAttribute('aria-expanded', String(!mobileMenu.hidden)); menuButton.setAttribute('aria-label', mobileMenu.hidden ? '打开菜单' : '关闭菜单'); });
  mobileMenu.querySelectorAll('a').forEach(link => link.addEventListener('click', closeMenu));
  document.addEventListener('keydown', event => { if (event.key === 'Escape') { closeMenu(); } });
  document.querySelector('[data-back-top]').addEventListener('click', () => window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }));
  document.querySelector('.skip-link').addEventListener('click', event => {
    event.preventDefault();
    const main = document.querySelector('#main');
    main.focus({ preventScroll: true });
    main.scrollIntoView({ behavior: 'instant', block: 'start' });
  });
  function syncCollections() {
    collectionNav.querySelectorAll('.collection-nav-row, [data-collection], [data-category-create], .category-inline-form').forEach(item => item.remove());
    const curatedCount = visibleAlbums().filter(album => Boolean(album.curated)).length;
    const definitions = [
      { id: 'all', title: '全部相册', locked: true },
      ...(curatedCount > 0 ? [{ id: CURATED_COLLECTION_ID, title: '精选相册', locked: true }] : []),
      ...window.ARCHIVE.collections
    ];
    definitions.forEach(item => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.collection = item.id;
      button.innerHTML = `<span class="collection-label">${escape(item.title)}</span> <span data-collection-count>00</span>`;
      const row = document.createElement('div');
      row.className = 'collection-nav-row';
      row.append(button);
      if (!item.locked) {
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'category-edit-action';
        edit.dataset.editCategory = item.id;
        edit.setAttribute('aria-label', `重命名分类：${item.title}`);
        edit.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 3 5 5M3 21l5-1L21 7a2 2 0 0 0-5-5L3 15z"/></svg>';
        row.append(edit);
      }
      collectionNav.append(row);
    });
    const create = document.createElement('button');
    create.type = 'button';
    create.className = 'category-create-action';
    create.dataset.categoryCreate = '';
    create.textContent = '＋ 新建分类';
    collectionNav.append(create);
    if (!definitions.some(item => item.id === activeCollection)) activeCollection = 'all';
  }
  window.archiveUI = {
    syncPhotos() {
      photoMap.clear();
      photos.forEach(photo => photoMap.set(photo.id, photo));
    },
    syncAboutGallery(gallery) {
      syncAboutGallery(gallery);
    },
    openPhoto(id, ids, options) {
      openPhoto(id, ids, options);
    },
    mountArtBook() {
      mountArtBookInView();
    },
    refresh(all = false) {
      photoMap.clear();
      photos.forEach(photo => photoMap.set(photo.id, photo));
      syncCollections();
      renderedPage = null;
      if (all) {
        activeCollection = 'all';
        if (location.hash !== '#albums') { location.hash = '#albums'; return; }
      }
      renderRoute({ immediate: true });
    }
  };
  syncCollections();
  window.addEventListener('hashchange', () => renderRoute());
  renderRoute({ immediate: true });
})();
