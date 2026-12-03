/* 随机照片页：拍立得相机。按下快门，相机从底部出片口吐出一张相纸，相纸显影后点击进入照片详情。 */
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const PACK = 10;
  const MAX_SCATTER = 14;
  let shots = PACK;
  let lastId = null;

  function markup() {
    return `<section class="instant-stage" data-instant aria-label="随机照片相机">
<div class="instant-camera">
  <div class="ic-top"><span class="ic-strap" aria-hidden="true"></span></div>
  <div class="ic-body" aria-hidden="true">
    <span class="ic-flash"><span class="ic-flash-glass"></span></span>
    <span class="ic-viewfinder"></span>
    <span class="ic-sensor"></span>
    <span class="ic-lens"><span class="ic-lens-ring"></span><span class="ic-lens-barrel"></span><span class="ic-glass"></span></span>
    <span class="ic-brand">Xia0zHi</span>
    <span class="ic-model">INSTANT · RANDOM</span>
    <span class="ic-dial"><b></b><b></b><b></b><b></b></span>
    <span class="ic-counter"><span data-instant-count>${shots}</span><small>EXP</small></span>
    <span class="ic-grip"></span>
  </div>
  <button type="button" class="ic-shutter" data-instant-shutter aria-label="按下快门，随机冲印一张照片"><span></span></button>
  <span class="ic-slot" aria-hidden="true"></span>
  <div class="ic-tray" data-instant-tray></div>
</div>
<div class="ic-scatter" data-instant-scatter></div>
<p class="ic-hint" data-instant-hint aria-live="polite">按下快门，冲印一张随机照片</p>
</section>`;
  }

  function pick(photos) {
    if (photos.length < 2) return photos[0];
    let photo;
    do photo = photos[Math.floor(Math.random() * photos.length)]; while (photo.id === lastId);
    return photo;
  }

  function mount(view, photos, openPhoto) {
    view.innerHTML = markup();
    const stage = view.querySelector('[data-instant]');
    const shutter = stage.querySelector('[data-instant-shutter]');
    const tray = stage.querySelector('[data-instant-tray]');
    const count = stage.querySelector('[data-instant-count]');
    const hint = stage.querySelector('[data-instant-hint]');
    const scatter = stage.querySelector('[data-instant-scatter]');
    const camera = stage.querySelector('.instant-camera');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let busy = false;
    if (!photos.length) { shutter.disabled = true; hint.textContent = '还没有照片可以冲印。'; }

    function shoot() {
      if (busy || !photos.length) return;
      busy = true;
      const photo = pick(photos);
      lastId = photo.id;
      shots = shots <= 1 ? PACK : shots - 1;
      count.textContent = shots;
      stage.classList.remove('is-flashing'); void stage.offsetWidth; stage.classList.add('is-flashing');
      const old = tray.querySelector('.ic-print');
      if (old) toss(old);
      const print = document.createElement('button');
      print.type = 'button';
      print.className = 'ic-print';
      print.dataset.photo = photo.id;
      print.disabled = true;
      print.setAttribute('aria-label', `查看照片详情：${photo.title}`);
      print.innerHTML = `<span class="ic-print-image"><img src="${esc(photo.src)}" alt="${esc(photo.alt)}" decoding="async" draggable="false"><span class="ic-print-develop" aria-hidden="true"></span></span><span class="ic-print-caption">${esc(photo.title)}</span>`;
      print.addEventListener('click', () => openPhoto(photo.id, undefined, { source: print.querySelector('img') }));
      hint.textContent = '正在冲印…';
      const eject = () => {
        tray.append(print);
        const ready = () => {
          print.disabled = false;
          busy = false;
          hint.textContent = '点击相纸查看照片详情，或再按一次快门';
        };
        if (reduced.matches) { print.classList.add('is-out', 'is-developed'); ready(); return; }
        requestAnimationFrame(() => requestAnimationFrame(() => print.classList.add('is-out')));
        setTimeout(() => print.classList.add('is-developed'), 900);
        setTimeout(ready, 1250);
      };
      setTimeout(eject, reduced.matches ? 0 : 260);
    }
    // 已吐出的相片飞到相机四周的空白处，随机位置与角度，尽量少重叠，也不压住相机和出片区。
    function keepOut(box) {
      const c = camera.getBoundingClientRect(), t = tray.getBoundingClientRect(), h = hint.getBoundingClientRect();
      const m = 18;
      return { left: Math.min(c.left, t.left) - box.left - m, right: Math.max(c.right, t.right) - box.left + m, top: c.top - box.top - m, bottom: Math.max(t.bottom, h.bottom) - box.top + m };
    }
    function overlap(a, b) {
      const x = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
      const y = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      return x * y;
    }
    function place(width, height, others = [...scatter.children].map(item => item._slot).filter(Boolean)) {
      const box = stage.getBoundingClientRect();
      const zone = keepOut(box);
      const sideRoom = Math.min(zone.left, box.width - zone.right);
      // 两侧放不下时（手机），把散落区放到相机下方并加高舞台。
      const below = sideRoom < width * .9;
      const top0 = below ? zone.bottom : 0;
      // 手机上散落区随张数加高（约每行 3 张），避免越叠越密。
      const rows = Math.ceil((others.length + 1) / Math.max(1, Math.floor(box.width / (width * 1.15))));
      const areaH = below ? Math.max(height * 1.25 * rows + width * .3, height * 2.3) : box.height;
      if (below) stage.style.minHeight = `${Math.ceil(top0 + areaH + 12)}px`;
      let best = null, bestScore = Infinity;
      for (let i = 0; i < 60; i++) {
        const pad = width * .14;
        const left = pad + Math.random() * Math.max(1, box.width - width - pad * 2);
        const top = top0 + pad + Math.random() * Math.max(1, areaH - height - pad * 2);
        const slot = { left, top, right: left + width, bottom: top + height };
        if (!below && overlap(slot, zone) > 0) continue;
        const score = others.reduce((sum, other) => sum + overlap(slot, other), 0);
        if (score < bestScore) { best = slot; bestScore = score; if (!score) break; }
      }
      return best || { left: 0, top: top0, right: width, bottom: top0 + height };
    }
    const printWidth = box => Math.round(Math.min(170, Math.max(96, box.width * .12)));
    function toss(print) {
      const box = stage.getBoundingClientRect();
      const from = print.getBoundingClientRect();
      const width = printWidth(box);
      const height = width * from.height / from.width;
      const slot = place(width, height);
      const rotate = (Math.random() * 2 - 1) * 14;
      print.classList.add('is-scattered');
      Object.assign(print.style, { left: `${from.left - box.left}px`, top: `${from.top - box.top}px`, width: `${from.width}px` });
      print.style.setProperty('--pw', `${from.width}px`);
      print.style.setProperty('--rot', '0deg');
      print._slot = slot;
      scatter.append(print);
      const land = () => {
        Object.assign(print.style, { left: `${slot.left}px`, top: `${slot.top}px`, width: `${width}px` });
        print.style.setProperty('--pw', `${width}px`);
        print.style.setProperty('--rot', `${rotate.toFixed(1)}deg`);
      };
      if (reduced.matches) land(); else { void print.offsetWidth; requestAnimationFrame(land); }
      while (scatter.children.length > MAX_SCATTER) scatter.firstElementChild.remove();
    }
    // 窗口尺寸变化后重新散布，保持不压住相机。
    let resizeTimer = 0, lastWidth = stage.clientWidth;
    const relayout = () => {
      if (!stage.isConnected) { removeEventListener('resize', onResize); return; }
      if (stage.clientWidth === lastWidth) return;
      lastWidth = stage.clientWidth;
      stage.style.removeProperty('min-height');
      const box = stage.getBoundingClientRect();
      const width = printWidth(box);
      const placed = [];
      [...scatter.children].forEach(print => {
        const height = width * print.offsetHeight / print.offsetWidth;
        const slot = place(width, height, placed);
        placed.push(slot);
        print._slot = slot;
        Object.assign(print.style, { left: `${slot.left}px`, top: `${slot.top}px`, width: `${width}px` });
        print.style.setProperty('--pw', `${width}px`);
      });
    };
    const onResize = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(relayout, 120); };
    addEventListener('resize', onResize);
    shutter.addEventListener('click', shoot);
    stage.shoot = shoot;
    return stage;
  }

  window.randomCamera = { mount };
})();
