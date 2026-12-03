/* 胶片分类：按胶片类型绘制暗盒封面，具体相册页从暗盒中抽出底片。 */
(() => {
  'use strict';
  // 属于胶片分类的分类 id；相册可用 album.film = { type, iso } 指定胶片类型与感光度。
  const FILM_COLLECTIONS = ['city'];
  const STOCKS = {
    color: { type: 'color', label: 'COLOR NEGATIVE', short: 'COLOR', iso: 400, process: 'C-41', code: 'CN', body: '#e8b52e', band: '#c3342b', bandInk: '#fff6e0', ink: '#2b1707', base: '#c8702f', leader: '#4a2410', edge: '#5a2a0e', hole: 'var(--paper)' },
    bw: { type: 'bw', label: 'BLACK & WHITE', short: 'B&W', iso: 400, process: 'B&W', code: 'BW', body: '#f1efe8', band: '#141414', bandInk: '#f1efe8', ink: '#141414', base: '#c6c3ba', leader: '#262523', edge: '#1d1c1a', hole: 'var(--paper)' },
    slide: { type: 'slide', label: 'COLOR REVERSAL', short: 'CHROME', iso: 100, process: 'E-6', code: 'CR', body: '#1f4d8a', band: '#e8e3d4', bandInk: '#1f4d8a', ink: '#f4f1e8', base: '#141414', leader: '#d8d3c4', edge: '#e6dfc2', hole: 'var(--paper)' },
    cine: { type: 'cine', label: 'CINE TUNGSTEN', short: 'CINE', iso: 500, suffix: 'T', process: 'ECN-2', code: 'MP', body: '#c5c8cc', band: '#a9272c', bandInk: '#fbeeee', ink: '#1c1d1f', base: '#8a4123', leader: '#2c140b', edge: '#3a1a0b', hole: 'var(--paper)' }
  };
  const TYPES = Object.keys(STOCKS);
  const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
  const PRESETS = [
    { name: '柯达金黄', color: '#e8b52e', band: '#c3342b' },
    { name: '富士翠绿', color: '#2d7a4d', band: '#f1efe8' },
    { name: '海盐雾蓝', color: '#2c588c', band: '#e8e3d4' },
    { name: '波特拉暖米', color: '#e5d4b7', band: '#a66a3c' },
    { name: '暗房炭黑', color: '#232426', band: '#d9a441' },
    { name: '胭脂绯红', color: '#b83c38', band: '#f4eee4' },
    { name: '森林橄榄', color: '#55684f', band: '#e8e2d2' },
    { name: '樱花粉雾', color: '#dfb6b8', band: '#6b3b44' }
  ];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const pad = value => String(value).padStart(2, '0');
  let seq = 0;

  function contrastInk(hex) {
    const clean = String(hex || '').replace('#', '');
    if (clean.length !== 6) return '#1c1a17';
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) > 142 ? '#1c1a17' : '#f5f2ea';
  }

  // 分类名称含 film（如「胶片film」）即视为胶片分类；「胶片模拟」不包含在内。
  function isFilm(album) {
    if (!album) return false;
    const collection = (window.ARCHIVE.collections || []).find(item => item.id === album.collection);
    return collection ? /film/i.test(collection.title) : FILM_COLLECTIONS.includes(album.collection);
  }
  function stock(album) {
    const wanted = album?.film?.type;
    let type = TYPES.includes(wanted) ? wanted : null;
    if (!type) {
      // 未指定类型时按相册 id 稳定分配，避免每次刷新变化。
      let hash = 0;
      for (const c of String(album?.id || '')) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
      type = TYPES[hash % TYPES.length];
    }
    const base = STOCKS[type];
    const customColor = HEX_COLOR.test(album?.film?.color) ? album.film.color.toLowerCase() : '';
    const customBand = HEX_COLOR.test(album?.film?.band) ? album.film.band.toLowerCase() : '';
    const body = customColor || base.body;
    const band = customBand || base.band;
    const ink = customColor ? contrastInk(body) : base.ink;
    const bandInk = customBand ? contrastInk(band) : base.bandInk;
    const iso = Number(album?.film?.iso) > 0 ? Math.round(album.film.iso) : base.iso;
    const count = album?.photos?.length || 0;
    return { ...base, body, band, ink, bandInk, iso, exposures: count <= 24 ? 24 : Math.max(36, count) };
  }
  function vars(s) {
    return `--film-body:${s.body};--film-band:${s.band};--film-band-ink:${s.bandInk};--film-ink:${s.ink};--film-base:${s.base};--film-leader:${s.leader};--film-edge:${s.edge};--film-hole:${s.hole}`;
  }

  // DX 编码区：由感光度生成真实的金属银箔与绝缘黑格接触触点。
  function dx(s, x, y, id) {
    const bits = (s.iso * 7 + s.exposures * 13 + s.code.charCodeAt(0)).toString(2).padStart(12, '0').slice(-12);
    let cells = '';
    for (let row = 0; row < 2; row++) for (let col = 0; col < 12; col++) {
      const on = row === 0 ? (col % 2 === 0 || bits[col] === '1') : bits[11 - col] === '1';
      cells += `<rect x="${x + col * 7}" y="${y + row * 9.5}" width="6.4" height="8.8" rx="0.6" fill="${on ? `url(#${id}dx)` : '#17181a'}"/>`;
    }
    return `<g><rect x="${x - 1.2}" y="${y - 1.2}" width="86" height="21" rx="1.2" fill="#101113" opacity="0.88"/>${cells}<rect x="${x - 1.2}" y="${y - 1.2}" width="86" height="21" rx="1.2" fill="none" stroke="#ffffff26" stroke-width=".6"/></g>`;
  }
  function cartridge(s, { leader = false, rightOutlet = true } = {}) {
    const id = `film-c${++seq}`;
    const isoText = `${s.iso}${s.suffix || ''}`;
    const tongue = leader
      ? (rightOutlet
        ? `<g clip-path="url(#${id}t)"><g class="film-tongue"><path d="M124 51 V179 H204 V125 C192 125 184 117 179 98 C174 76 170 51 156 51 Z" fill="url(#${id}lg)"/><path d="M126 52 H156 C168 52 172 74 177 96 C182 114 190 123 203 124 V134 C187 132 179 120 173 98 C168 78 164 60 153 60 H126 Z" fill="#ffffff" opacity="0.09"/><path d="M124 51 V179 H204 V125 C192 125 184 117 179 98 C174 76 170 51 156 51 Z" fill="none" stroke="#00000048" stroke-width="0.9"/><g fill="var(--film-hole,#f6f6f6)" stroke="#00000038" stroke-width="0.5">${Array.from({ length: 6 }, (_, i) => `<rect x="${145 + i * 9.6}" y="166.5" width="5.8" height="4.8" rx="1.2"/>`).join('')}</g></g></g>`
        : `<g clip-path="url(#${id}t)"><g class="film-tongue"><path d="M32 51 V179 H-48 V125 C-36 125 -28 117 -23 98 C-18 76 -14 51 0 51 Z" fill="url(#${id}lg)"/><path d="M32 51 V179 H-48 V125 C-36 125 -28 117 -23 98 C-18 76 -14 51 0 51 Z" fill="none" stroke="#00000048" stroke-width="0.9"/><g fill="var(--film-hole,#f6f6f6)" stroke="#00000038" stroke-width="0.5">${Array.from({ length: 6 }, (_, i) => `<rect x="${-43 + i * 9.6}" y="166.5" width="5.8" height="4.8" rx="1.2"/>`).join('')}</g></g></g>`)
      : '';
    const viewBox = leader ? (rightOutlet ? '16 0 200 222' : '-50 0 200 222') : '0 0 150 222';
    const clipRect = rightOutlet ? '<rect x="139" y="42" width="80" height="146"/>' : '<rect x="-64" y="42" width="80" height="146"/>';
    return `<svg class="film-canister" viewBox="${viewBox}" stroke="none" role="img" aria-label="${esc(`${s.label} ${isoText}`)} 胶片暗盒">
<defs>
<linearGradient id="${id}cap" x1="0" x2="1"><stop offset="0" stop-color="#202226"/><stop offset=".16" stop-color="#4e5259"/><stop offset=".31" stop-color="#a8adb5"/><stop offset=".38" stop-color="#e7eaee"/><stop offset=".48" stop-color="#7c8088"/><stop offset=".76" stop-color="#2e3136"/><stop offset=".9" stop-color="#1b1d20"/><stop offset="1" stop-color="#383c42"/></linearGradient>
<linearGradient id="${id}sp" x1="0" x2="1"><stop offset="0" stop-color="#191a1d"/><stop offset=".26" stop-color="#393b40"/><stop offset=".4" stop-color="#53565e"/><stop offset=".68" stop-color="#222428"/><stop offset="1" stop-color="#121316"/></linearGradient>
<linearGradient id="${id}lip" x1="0" x2="1"><stop offset="0" stop-color="#1d1f23"/><stop offset=".28" stop-color="#62666e"/><stop offset=".52" stop-color="#b4b8bf"/><stop offset=".78" stop-color="#3d4047"/><stop offset="1" stop-color="#1d1f22"/></linearGradient>
<linearGradient id="${id}s" x1="0" x2="1"><stop offset="0" stop-color="#000" stop-opacity=".46"/><stop offset=".1" stop-color="#000" stop-opacity=".16"/><stop offset=".24" stop-color="#fff" stop-opacity=".06"/><stop offset=".35" stop-color="#fff" stop-opacity=".34"/><stop offset=".45" stop-color="#fff" stop-opacity=".06"/><stop offset=".76" stop-color="#000" stop-opacity=".08"/><stop offset=".92" stop-color="#000" stop-opacity=".34"/><stop offset="1" stop-color="#000" stop-opacity=".52"/></linearGradient>
<linearGradient id="${id}v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".36"/><stop offset=".07" stop-color="#000" stop-opacity="0"/><stop offset=".92" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".34"/></linearGradient>
<linearGradient id="${id}dx" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#eef0f3"/><stop offset=".45" stop-color="#c3c7cd"/><stop offset=".75" stop-color="#e2e5e9"/><stop offset="1" stop-color="#9a9fa7"/></linearGradient>
<linearGradient id="${id}lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${s.leader}"/><stop offset=".55" stop-color="${s.leader}"/><stop offset="1" stop-color="#1e0f07"/></linearGradient>
<clipPath id="${id}c"><rect x="28" y="35" width="100" height="160"/></clipPath>
${leader ? `<clipPath id="${id}t">${clipRect}</clipPath>` : ''}
</defs>
<rect x="63" y="4" width="30" height="19" rx="2.2" fill="url(#${id}sp)" stroke="#0e0f12" stroke-width="0.7"/>
<rect x="63" y="4" width="30" height="2.4" rx="1" fill="#ffffff26"/>
<g stroke="#00000066" stroke-width="1.1">${Array.from({ length: 6 }, (_, i) => `<line x1="${66.5 + i * 4.6}" y1="6.5" x2="${66.5 + i * 4.6}" y2="21.5"/>`).join('')}</g>
<g stroke="#ffffff14" stroke-width="0.6">${Array.from({ length: 6 }, (_, i) => `<line x1="${67.5 + i * 4.6}" y1="6.5" x2="${67.5 + i * 4.6}" y2="21.5"/>`).join('')}</g>
<rect x="67" y="1" width="22" height="4.5" rx="2" fill="#17181b" stroke="#0c0d10" stroke-width="0.6"/>
<rect x="69" y="1.6" width="18" height="1.2" rx="0.6" fill="#ffffff20"/>
<rect x="58" y="20" width="40" height="3.2" rx="1.2" fill="#141518"/>
${rightOutlet ? '<g transform="translate(156 0) scale(-1 1)">' : '<g>'}
<path d="M31 41 H15 Q8 41 8 49 V181 Q8 189 15 189 H31 Z" fill="url(#${id}lip)" stroke="#111216" stroke-width="0.75"/>
<path d="M15 41.8 H30 V43 H15 Q9.2 43 9.2 49 V181 Q9.2 187 15 187 H30 V188.2 H15 Q8 188.2 8 181 V49 Q8 41.8 15 41.8 Z" fill="#ffffff26"/>
<rect x="11.5" y="47" width="7.2" height="136" rx="1.4" fill="#12100f"/>
<rect x="12.2" y="47.5" width="2.2" height="135" rx="0.8" fill="#2c2420"/>
<rect x="26" y="42" width="3.5" height="146" fill="#00000044"/>
</g>
${tongue}
<g clip-path="url(#${id}c)">
<rect x="28" y="35" width="100" height="160" fill="${s.body}"/>
<rect x="28" y="35" width="100" height="33" fill="${s.band}"/>
<rect x="28" y="67.5" width="100" height="1.8" fill="#00000028"/>
<rect x="28" y="69.3" width="100" height="0.8" fill="#ffffff30"/>
<text x="78" y="56.5" text-anchor="middle" font-family="'Helvetica Neue',Arial,sans-serif" font-size="14" font-weight="800" letter-spacing="2.4" fill="${s.bandInk}">${esc(s.short)}</text>
<text x="78" y="114" text-anchor="middle" font-family="'Helvetica Neue',Arial,sans-serif" font-size="${isoText.length > 3 ? 33 : 39}" font-weight="800" letter-spacing="-0.8" fill="${s.ink}">${esc(isoText)}</text>
<text x="78" y="129.5" text-anchor="middle" font-family="'Helvetica Neue',Arial,sans-serif" font-size="7.4" font-weight="600" letter-spacing="1.4" textLength="86" lengthAdjust="spacingAndGlyphs" fill="${s.ink}">ISO · ${esc(s.label)}</text>
<line x1="37" y1="137.5" x2="119" y2="137.5" stroke="${s.ink}" stroke-opacity=".42" stroke-width=".75"/>
<text x="78" y="149.5" text-anchor="middle" font-family="'Helvetica Neue',Arial,sans-serif" font-size="7.8" font-weight="700" letter-spacing="1.1" fill="${s.ink}">${esc(s.process)} · ${s.exposures} EXP</text>
${dx(s, 36, 163, id)}
<rect x="28" y="35" width="100" height="160" fill="url(#${id}s)"/>
<rect x="28" y="35" width="100" height="160" fill="url(#${id}v)"/>
</g>
<rect x="28" y="35" width="100" height="160" fill="none" stroke="#111216" stroke-opacity="0.55" stroke-width="0.75"/>
<rect x="23.5" y="22.5" width="109" height="13.5" rx="4.5" fill="url(#${id}cap)" stroke="#111216" stroke-width="0.8"/>
<rect x="25" y="23.5" width="106" height="1.4" rx="0.7" fill="#ffffff42"/>
<rect x="24" y="34.2" width="108" height="2" rx="1" fill="#00000066"/>
<rect x="23.5" y="194" width="109" height="13.5" rx="4.5" fill="url(#${id}cap)" stroke="#111216" stroke-width="0.8"/>
<rect x="24" y="194" width="108" height="1.8" rx="0.9" fill="#00000058"/>
<rect x="25" y="205.2" width="106" height="1.2" rx="0.6" fill="#ffffff2c"/>
<rect x="65" y="207.5" width="26" height="10.5" rx="2.2" fill="url(#${id}sp)" stroke="#0e0f12" stroke-width="0.7"/>
<rect x="65" y="207.5" width="26" height="2" fill="#00000066"/>
<rect x="68" y="216.2" width="20" height="1.1" rx="0.5" fill="#ffffff1e"/>
</svg>`;
  }
  const STAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.85 5.78 6.38.93-4.62 4.5 1.09 6.35L12 17.16l-5.7 3 1.09-6.35-4.62-4.5 6.38-.93Z"/></svg>';
  const CURATE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 14.6 9.4 21.5 12 14.6 14.6 12 21.5 9.4 14.6 2.5 12 9.4 9.4Z"/></svg>';
  const STAR_STAMP_SVG = '<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" fill="none" stroke="currentColor" stroke-width="2.4" stroke-opacity="0.78"/><circle cx="50" cy="50" r="41.5" fill="none" stroke="currentColor" stroke-width="0.9" stroke-opacity="0.46"/><path transform="translate(50 50) scale(0.76) translate(-50 -52)" fill="currentColor" d="M 47.71 12.4 Q 50.00 7.00 52.29 12.4 L 62.05 35.42 L 86.96 37.59 Q 92.80 38.09 88.37 41.94 L 69.50 58.33 L 75.13 82.69 Q 76.45 88.41 71.42 85.38 L 50.00 72.50 L 28.58 85.38 Q 23.55 88.41 24.87 82.69 L 30.50 58.33 L 11.63 41.94 Q 7.20 38.09 13.04 37.59 L 37.95 35.42 Z"/></svg>';
  const EYE_OPEN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.2 12s3.6-6.5 9.8-6.5S21.8 12 21.8 12s-3.6 6.5-9.8 6.5S2.2 12 2.2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a2.8 2.8 0 0 0 3.8 3.8M9.9 5.2A10.4 10.4 0 0 1 12 5c6.2 0 9.8 7 9.8 7a16.8 16.8 0 0 1-3.6 4.4M6.3 6.3A16.5 16.5 0 0 0 2.2 12s3.6 7 9.8 7a10.2 10.2 0 0 0 3.7-.7"/></svg>';
  // 书架上的胶片相册：竖立的暗盒，露出一截片头。
  function card(album) {
    const s = stock(album);
    const count = album.photos.length;
    const starred = Boolean(album.starred);
    const curated = Boolean(album.curated);
    const hidden = Boolean(album.hidden);
    const starStamp = starred ? `<span class="film-star-stamp" data-album-star-stamp aria-hidden="true">${STAR_STAMP_SVG}</span>` : '';
    const hiddenTag = hidden ? '<span class="album-hidden-pill film-hidden-pill" data-album-hidden-pill>已隐藏</span>' : '';
    const hideBadge = `<span class="album-hide-badge${hidden ? ' is-hidden' : ''}" role="button" tabindex="0" data-hide-home-album="${esc(album.id)}" aria-pressed="${hidden}" aria-label="${hidden ? '取消隐藏相册：' : '隐藏相册：'}${esc(album.title)}" title="${hidden ? '取消隐藏（当前仅编辑模式可见）' : '隐藏相册及相册内图片'}">${hidden ? EYE_OFF_SVG : EYE_OPEN_SVG}</span>`;
    const curateBadge = `<span class="album-curate-badge${curated ? ' is-curated' : ''}" role="button" tabindex="0" data-curate-home-album="${esc(album.id)}" aria-pressed="${curated}" aria-label="${curated ? '移出精选相册：' : '加入精选相册：'}${esc(album.title)}" title="${curated ? '移出精选相册' : '加入精选相册（最多 6 本，置顶展示）'}">${CURATE_SVG}</span>`;
    const starBadge = `<span class="album-star-badge${starred ? ' is-starred' : ''}" role="button" tabindex="0" data-star-home-album="${esc(album.id)}" aria-pressed="${starred}" aria-label="${starred ? '取消星标相册：' : '星标相册：'}${esc(album.title)}" title="${starred ? '取消星标' : '星标相册'}">${STAR_SVG}</span>`;
    const removeBadge = `<span class="album-delete-badge" role="button" tabindex="0" data-delete-home-album="${esc(album.id)}" aria-label="删除相册：${esc(album.title)}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.2 4.2 11.8 11.8M11.8 4.2 4.2 11.8"/></svg></span>`;
    return `<a class="album-card film-card is-unfolded${starred ? ' is-starred' : ''}${curated ? ' is-curated' : ''}${hidden ? ' is-hidden-album' : ''}" data-album="${esc(album.id)}" data-folded="false" data-film-type="${s.type}" data-starred="${starred ? 'true' : 'false'}" data-curated="${curated ? 'true' : 'false'}" data-hidden="${hidden ? 'true' : 'false'}" href="#album/${encodeURIComponent(album.id)}" style="${vars(s)}" aria-label="打开胶片相册：${esc(album.title)}${hidden ? '，已隐藏' : ''}${curated ? '，精选相册' : ''}${starred ? '，已星标' : ''}，${esc(s.label)} ${s.iso}，${count} 张照片">${hideBadge}${curateBadge}${starBadge}${removeBadge}<span class="film-card-art">${hiddenTag}${cartridge(s, { leader: true })}${starStamp}</span><span class="film-card-title">${esc(album.title)}</span><span class="film-card-meta"><span>${esc(s.short)} ${s.iso}${esc(s.suffix || '')}</span><span>${pad(count)} / ${s.exposures} EXP</span></span></a>`;
  }

  function frames(photos, s) {
    const code = `XZ ${s.iso}${s.suffix || ''} ${s.code}`;
    return photos.map((photo, i) => {
      const n = i + 1;
      const loading = i < 6 ? 'eager' : 'lazy';
      return `<button type="button" class="film-frame" data-photo="${esc(photo.id)}" tabindex="-1" aria-label="第 ${n} 格：${esc(photo.title)}"><span class="film-gate" data-shared><img src="${esc(photo.src)}" alt="${esc(photo.alt)}" loading="${loading}" decoding="async" draggable="false"></span><span class="film-edge film-edge-top" aria-hidden="true">${esc(code)} <i>${n % 6 === 1 ? '◆' : ''}</i></span><span class="film-edge film-edge-bottom" aria-hidden="true"><b>${n}</b><span class="film-dx"></span><b>${n}A ▸</b></span></button>`;
    }).join('');
  }

  // 胶片相册具体页：灯箱桌面、左侧暗盒和可抽出的底片；右侧空间不足时自动换行展开，保证册内全部画格可见。
  function render(album, photos) {
    const s = stock(album);
    const strip = photos.length
      ? `<div class="film-strip" data-film-strip><span class="film-band film-band-top"></span><span class="film-band film-band-bottom"></span><span class="film-leader" aria-hidden="true"><span class="film-edge film-edge-bottom"><b>00</b><b>0 ▸</b></span></span>${frames(photos, s)}<span class="film-tail" aria-hidden="true"></span></div>`
      : '';
    return `<section class="film-stage" data-film-stage data-film-type="${s.type}" data-album-film="${esc(album.id)}" style="${vars(s)}">
<div class="film-toolbar"><span class="film-label">${esc(s.label)} · ISO ${s.iso}${esc(s.suffix || '')} · ${esc(s.process)}</span><span class="film-actions">${photos.length ? '<button type="button" class="film-button" data-film-pull aria-controls="film-track">抽出胶片</button><button type="button" class="film-button" data-film-positive aria-pressed="false">正片</button>' : ''}</span></div>
<div class="film-track" id="film-track" data-film-track><div class="film-canister-wrap" data-film-canister>${cartridge(s, { rightOutlet: true })}</div><div class="film-rows" data-film-rows><div class="film-row-slot is-first"><div class="film-pull" data-film-window>${strip}</div></div></div></div>
</section>`;
  }

  function mount(stage) {
    const firstStrip = stage.querySelector('[data-film-strip]');
    if (!firstStrip) return;
    const track = stage.querySelector('[data-film-track]');
    const rowsBox = stage.querySelector('[data-film-rows]');
    const firstSlot = rowsBox.querySelector('.film-row-slot.is-first');
    const pullWindow = stage.querySelector('[data-film-window]');
    const pullButton = stage.querySelector('[data-film-pull]');
    const positive = stage.querySelector('[data-film-positive]');
    const canister = stage.querySelector('[data-film-canister]');
    canister.setAttribute('role', 'button');
    canister.setAttribute('tabindex', '0');
    canister.setAttribute('aria-label', '收回胶片');
    canister.addEventListener('click', () => rewind());
    canister.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); rewind(); }
    });
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const leader = firstStrip.querySelector('.film-leader');
    const tail = firstStrip.querySelector('.film-tail');
    const allFrames = [...firstStrip.querySelectorAll('.film-frame')];
    const mouthTip = document.createElement('span');
    mouthTip.className = 'film-mouth-tip';
    mouthTip.setAttribute('aria-hidden', 'true');
    mouthTip.innerHTML = '<span class="film-band film-band-bottom"></span>';
    mouthTip.hidden = true;
    pullWindow.append(mouthTip);
    let rowEntries = [];
    let length = 0, start = 0, distance = 0, frame = 0, drag = null, dragFrame = 0, pendingDragX = 0, suppressClick = false, done = false, motionActive = false;
    let lastTrackWidth = 0, tipWidth = 0, animToken = 0, activeAnims = [];

    // 仅温和预解码首屏可见的前 4 格，避免移动端一次性解码整卷 36 张大图挤爆内存与主线程。
    const predecodeInitial = () => {
      const imgs = allFrames.slice(0, 4).map(f => f.querySelector('img')).filter(Boolean);
      imgs.forEach(img => {
        img.loading = 'eager';
        if (typeof img.decode === 'function') img.decode().catch(() => {});
      });
    };

    function cancelRowAnims() {
      animToken++;
      cancelAnimationFrame(frame);
      frame = 0;
      for (const a of activeAnims) { try { a.cancel(); } catch {} }
      activeAnims = [];
    }

    function buildRowStrip() {
      const slot = document.createElement('div');
      slot.className = 'film-row-slot is-extra';
      const win = document.createElement('div');
      win.className = 'film-pull is-extra';
      const strip = document.createElement('div');
      strip.className = 'film-strip is-continuation';
      strip.innerHTML = '<span class="film-band film-band-top"></span><span class="film-band film-band-bottom"></span>';
      win.append(strip);
      slot.append(win);
      return { slot, win, strip };
    }

    function reflow() {
      cancelRowAnims();
      const trackW = stage.clientWidth;
      if (trackW <= 0) return;
      lastTrackWidth = trackW;
      const firstStyle = getComputedStyle(firstSlot);
      const padLeft = parseFloat(firstStyle.paddingLeft) || 0;
      const padRight = parseFloat(firstStyle.paddingRight) || 0;
      const firstAvail = Math.max(0, trackW - padLeft - padRight);
      const extraAvail = Math.max(0, trackW - padRight * 2);
      const filmH = parseFloat(getComputedStyle(firstStrip).height) || 128;
      const scale = filmH / 228;
      const u = filmH / 136;
      const pitch = 228 * scale;
      const leaderW = 260 * scale;
      const tailW = 60 * scale;
      const sidePad = 6 * scale;
      const wrapLeadPad = 10 * u;

      rowsBox.querySelectorAll('.film-row-slot.is-extra').forEach(node => node.remove());
      tail.style.removeProperty('width');
      tail.hidden = false;
      leader.remove();
      tail.remove();

      const allFitFirst = leaderW + allFrames.length * pitch + tailW <= firstAvail + 1;
      const wrapped = !allFitFirst;
      firstStrip.classList.toggle('is-wrapped', wrapped);
      firstStrip.classList.toggle('is-has-leader', !wrapped);

      if (!wrapped) {
        // 单行完整放下：片头位于最右端，所有画格与暗盒紧连。
        firstStrip.append(leader);
        for (let i = 0; i < allFrames.length; i++) firstStrip.append(allFrames[i]);
        firstStrip.append(tail);
        mouthTip.hidden = true;
        rowEntries = [{ slot: firstSlot, win: pullWindow, strip: firstStrip, isFirst: true, len: firstStrip.offsetWidth, lastTx: '', lastOp: '' }];
      } else {
        // 多行换行展开：首行仅排画格，片头接在最后一行最后一格胶片的尾端。
        const row1Count = Math.min(allFrames.length - 1, Math.max(0, Math.floor((firstAvail - wrapLeadPad) / pitch)));
        for (let i = 0; i < row1Count; i++) firstStrip.append(allFrames[i]);
        rowEntries = [{ slot: firstSlot, win: pullWindow, strip: firstStrip, isFirst: true, len: 0, lastTx: '', lastOp: '' }];

        const extraCap = Math.max(1, Math.floor((extraAvail - sidePad) / pitch));
        const lastCap = Math.max(1, Math.floor((extraAvail - sidePad - leaderW) / pitch));
        let cursor = row1Count;
        while (cursor < allFrames.length) {
          const remaining = allFrames.length - cursor;
          let take;
          let isLastRow = false;
          if (remaining <= lastCap) {
            take = remaining;
            isLastRow = true;
          } else if (remaining <= extraCap) {
            // 留出最后一格配片头，避免片头溢出或孤立成空行
            take = Math.max(1, remaining - 1);
          } else {
            take = extraCap;
          }
          const { slot, win, strip } = buildRowStrip();
          for (let i = cursor; i < cursor + take; i++) strip.append(allFrames[i]);
          if (isLastRow) {
            strip.classList.add('is-has-leader');
            strip.append(leader);
          }
          rowsBox.append(slot);
          rowEntries.push({ slot, win, strip, isFirst: false, len: strip.offsetWidth, lastTx: '', lastOp: '' });
          cursor += take;
        }
        rowEntries[0].len = firstStrip.offsetWidth;
      }

      length = rowEntries.reduce((sum, item) => sum + item.len, 0);
      tipWidth = Math.round(leaderW * 0.42);
      start = wrapped
        ? Math.min(length, tipWidth)
        : Math.min(rowEntries[0].len, leader.offsetWidth * 0.42);
      mouthTip.style.width = `${tipWidth}px`;
      stage.dataset.filmRows = String(rowEntries.length);
      motionActive = false;
    }

    function writeRow(row, tx, op) {
      if (row.lastTx !== tx) {
        row.lastTx = tx;
        row.strip.style.transform = tx;
      }
      if (op !== undefined && row.lastOp !== op) {
        row.lastOp = op;
        row.win.style.opacity = op;
      }
    }

    // 仅在开始拖拽/动画前一次性铺开容器尺寸，动画全程交由合成线程执行，零回流卡顿。
    function activateMotion() {
      if (motionActive) return;
      motionActive = true;
      stage.classList.add('is-motion-active');
      const wrapped = rowEntries.length > 1;
      for (let i = 0; i < rowEntries.length; i++) {
        const row = rowEntries[i];
        row.slot.hidden = false;
        row.win.style.width = `${row.isFirst && wrapped ? Math.max(start, row.len) : row.len}px`;
      }
    }

    // 仅在完全收回静止后收拢窗口宽度，确保静置态只命中露出的片头区域。
    function settleClosed() {
      motionActive = false;
      stage.classList.remove('is-motion-active');
      for (let i = 0; i < rowEntries.length; i++) {
        const row = rowEntries[i];
        if (row.isFirst) {
          row.win.style.width = `${start}px`;
          row.win.style.opacity = '1';
          row.lastOp = '1';
        } else {
          row.win.style.width = `${row.len}px`;
          row.win.style.opacity = '0';
          row.lastOp = '0';
          row.slot.hidden = true;
        }
      }
    }

    // 纯 GPU 合成更新（仅写入变化的行），供手势拖拽与即时落位使用。
    function set(value) {
      distance = Math.max(start, Math.min(length, value));
      const wrapped = rowEntries.length > 1;
      const row0 = rowEntries[0];
      if (!wrapped) {
        mouthTip.hidden = true;
        const offset = Math.round(Math.min(0, distance - row0.len) * 10) / 10;
        writeRow(row0, `translate3d(${offset}px, 0, 0)`, '1');
        return;
      }

      if (done) {
        mouthTip.hidden = true;
        mouthTip.style.opacity = '0';
        for (let i = 0; i < rowEntries.length; i++) writeRow(rowEntries[i], 'translate3d(0px, 0, 0)', '1');
        return;
      }

      let remain = distance;
      if (row0.len > start) {
        const shown0 = Math.max(start, Math.min(row0.len, remain));
        const p0 = (shown0 - start) / Math.max(1, row0.len - start);
        const shift0 = Math.round((p0 - 1) * row0.len * 10) / 10;
        writeRow(row0, `translate3d(${shift0}px, 0, 0)`, '1');
        const tipFade = Math.max(0, 1 - p0 * 2.4);
        if (tipFade <= 0.01) {
          mouthTip.hidden = true;
          mouthTip.style.opacity = '0';
        } else {
          mouthTip.hidden = false;
          mouthTip.style.opacity = tipFade.toFixed(3);
          mouthTip.style.transform = `translate3d(${Math.round(p0 * row0.len * 10) / 10}px, 0, 0)`;
        }
        remain -= shown0;
      } else {
        const p0 = Math.min(1, Math.max(0, (distance - start) / Math.max(1, tipWidth)));
        writeRow(row0, `translate3d(${Math.round((p0 - 1) * row0.len * 10) / 10}px, 0, 0)`, '1');
        const tipFade = Math.max(0, 1 - p0);
        mouthTip.hidden = tipFade <= 0.01;
        mouthTip.style.opacity = tipFade.toFixed(3);
        mouthTip.style.transform = 'translate3d(0px, 0, 0)';
        remain = Math.max(0, distance - start);
      }

      for (let i = 1; i < rowEntries.length; i++) {
        const row = rowEntries[i];
        const shown = Math.max(0, Math.min(row.len, remain));
        remain -= shown;
        const shift = Math.round((shown - row.len) * 10) / 10;
        writeRow(row, `translate3d(${shift}px, 0, 0)`, shown > 0.5 ? '1' : '0');
      }
    }

    function finish() {
      done = true;
      cancelRowAnims();
      if (dragFrame) { cancelAnimationFrame(dragFrame); dragFrame = 0; }
      motionActive = false;
      stage.classList.remove('is-motion-active');
      for (let i = 0; i < rowEntries.length; i++) {
        const row = rowEntries[i];
        row.slot.hidden = false;
        row.win.style.width = `${row.len}px`;
        row.win.style.opacity = '1';
        row.lastOp = '1';
      }
      set(length);
      stage.classList.add('is-pulled');
      stage.classList.remove('is-pulling');
      allFrames.forEach(item => item.removeAttribute('tabindex'));
      if (pullButton) pullButton.textContent = '收回胶片';
    }

    function rewind() {
      clearTimeout(wheelEnd);
      done = false;
      stage.classList.remove('is-pulled');
      allFrames.forEach(item => item.setAttribute('tabindex', '-1'));
      if (pullButton) pullButton.textContent = '抽出胶片';
      animate(start, false);
    }

    // 使用浏览器合成线程原生 WAAPI（transform + opacity）驱动整卷抽拉/收回，
    // 即使手机端并发图片解码或主线程繁忙也能保持 60/120fps 零卡顿。
    function animate(target, complete) {
      cancelRowAnims();
      if (dragFrame) { cancelAnimationFrame(dragFrame); dragFrame = 0; }
      if (reduced.matches) {
        if (complete) finish();
        else { set(target); settleClosed(); }
        return;
      }
      const token = ++animToken;
      const from = distance;
      const to = Math.max(start, Math.min(length, target));
      if (Math.abs(to - from) < 0.5) {
        if (complete) finish();
        else { set(to); settleClosed(); }
        return;
      }
      activateMotion();
      set(from);
      stage.classList.add('is-pulling');

      // 等待一帧让容器一次性布局落定，再由合成线程接管平滑动画，彻底消除首帧掉帧跳变。
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (token !== animToken || !stage.isConnected) return;
        const wrapped = rowEntries.length > 1;
        const pullingOut = to >= from;
        const totalDelta = Math.abs(to - from);
        const totalDur = Math.min(820, Math.max(360, 260 + totalDelta * 0.18));
        const anims = [];
        const easeOut = 'cubic-bezier(0.22, 1, 0.36, 1)';

        if (!wrapped) {
          const row0 = rowEntries[0];
          const fromX = Math.min(0, from - row0.len);
          const toX = Math.min(0, to - row0.len);
          anims.push(row0.strip.animate(
            [{ transform: `translate3d(${fromX.toFixed(1)}px, 0, 0)` }, { transform: `translate3d(${toX.toFixed(1)}px, 0, 0)` }],
            { duration: totalDur, easing: easeOut, fill: 'forwards' }
          ));
        } else {
          // 多行按在整卷上的区间依次平滑衔接滑出或收回。
          const row0 = rowEntries[0];
          let acc = 0;
          const ranges = rowEntries.map((row, idx) => {
            const lo = idx === 0 ? start : acc;
            const hi = acc + row.len;
            acc = hi;
            return { row, idx, lo: Math.min(lo, hi), hi };
          });
          if (pullingOut) {
            if (!mouthTip.hidden) {
              anims.push(mouthTip.animate(
                [{ opacity: parseFloat(mouthTip.style.opacity || '1') }, { opacity: 0 }],
                { duration: Math.min(180, totalDur * 0.35), easing: 'ease-out', fill: 'forwards' }
              ));
            }
          } else {
            mouthTip.hidden = false;
            mouthTip.style.transform = 'translate3d(0px, 0, 0)';
            anims.push(mouthTip.animate(
              [{ opacity: 0 }, { opacity: 1 }],
              { duration: 160, delay: Math.max(0, totalDur - 170), easing: 'ease-in', fill: 'forwards' }
            ));
          }
          for (const seg of ranges) {
            const s0 = Math.max(seg.lo, Math.min(seg.hi, from));
            const s1 = Math.max(seg.lo, Math.min(seg.hi, to));
            if (Math.abs(s1 - s0) < 0.5) continue;
            const span = Math.max(1, seg.hi - seg.lo);
            const fromRatio = (s0 - seg.lo) / span;
            const toRatio = (s1 - seg.lo) / span;
            const fromX = (fromRatio - 1) * seg.row.len;
            const toX = (toRatio - 1) * seg.row.len;
            const delay = pullingOut
              ? ((s0 - from) / totalDelta) * totalDur
              : ((from - s0) / totalDelta) * totalDur;
            const dur = Math.max(110, (Math.abs(s1 - s0) / totalDelta) * totalDur);
            if (seg.idx > 0) {
              seg.row.win.style.opacity = '1';
              seg.row.lastOp = '1';
            }
            anims.push(seg.row.strip.animate(
              [{ transform: `translate3d(${fromX.toFixed(1)}px, 0, 0)` }, { transform: `translate3d(${toX.toFixed(1)}px, 0, 0)` }],
              { duration: dur, delay: Math.max(0, delay), easing: seg.idx === ranges.length - 1 || !pullingOut ? easeOut : 'linear', fill: 'forwards' }
            ));
          }
        }

        activeAnims = anims;
        Promise.all(anims.map(a => a.finished.catch(() => {}))).then(() => {
          if (token !== animToken) return;
          for (const a of anims) { try { a.cancel(); } catch {} }
          activeAnims = [];
          stage.classList.remove('is-pulling');
          distance = to;
          if (complete) finish();
          else { set(start); settleClosed(); }
        });
      });
    }

    pullButton?.addEventListener('click', () => done ? rewind() : animate(length, true));
    positive?.addEventListener('click', () => {
      const on = !stage.classList.contains('is-positive');
      stage.classList.toggle('is-positive', on);
      positive.setAttribute('aria-pressed', String(on));
    });
    pullWindow.addEventListener('pointerdown', event => {
      if (done || event.button > 0) return;
      cancelRowAnims();
      if (dragFrame) { cancelAnimationFrame(dragFrame); dragFrame = 0; }
      activateMotion();
      drag = { x: event.clientX, from: distance, moved: false, id: event.pointerId };
      pendingDragX = event.clientX;
      pullWindow.setPointerCapture(event.pointerId);
      stage.classList.add('is-dragging');
    });
    pullWindow.addEventListener('pointermove', event => {
      if (!drag || event.pointerId !== drag.id) return;
      pendingDragX = event.clientX;
      if (Math.abs(pendingDragX - drag.x) > 4) drag.moved = true;
      if (dragFrame) return;
      dragFrame = requestAnimationFrame(() => {
        dragFrame = 0;
        if (!drag) return;
        set(drag.from + (pendingDragX - drag.x));
      });
    });
    const release = event => {
      if (!drag || event.pointerId !== drag.id) return;
      if (dragFrame) { cancelAnimationFrame(dragFrame); dragFrame = 0; }
      set(drag.from + (pendingDragX - drag.x));
      stage.classList.remove('is-dragging');
      suppressClick = drag.moved;
      const pulled = distance - drag.from;
      drag = null;
      if (pulled > 44 || distance > start + (length - start) * 0.22) animate(length, true);
      else animate(start, false);
    };
    pullWindow.addEventListener('pointerup', release);
    pullWindow.addEventListener('pointercancel', release);
    stage.addEventListener('click', event => {
      if (suppressClick && event.target.closest('.film-frame')) { event.preventDefault(); event.stopImmediatePropagation(); }
      suppressClick = false;
    }, true);

    // 未抽出时滚轮推动胶片；抽出后全部画格已换行排布在相册面内，滚轮恢复正常纵向页面滚动。
    let wheelEnd = 0;
    track.addEventListener('wheel', event => {
      if (event.ctrlKey || done) return;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (delta <= 0 && distance <= start) return;
      event.preventDefault();
      cancelRowAnims();
      activateMotion();
      set(distance + delta);
      clearTimeout(wheelEnd);
      wheelEnd = setTimeout(() => { if (!done) distance > start + (length - start) * 0.22 ? animate(length, true) : animate(start, false); }, 260);
    }, { passive: false });

    const resize = new ResizeObserver(() => {
      if (!stage.isConnected) { resize.disconnect(); return; }
      const width = stage.clientWidth;
      if (width > 0 && Math.abs(width - lastTrackWidth) >= 1) {
        const ratio = length > start ? (distance - start) / (length - start) : 0;
        reflow();
        if (done) finish();
        else if (ratio <= 0.001) { set(start); settleClosed(); }
        else { activateMotion(); set(start + ratio * (length - start)); }
      }
    });
    resize.observe(stage);
    reflow();
    set(start);
    settleClosed();
    predecodeInitial();
    if (reduced.matches) finish();
    stage.filmRoll = { pull: () => animate(length, true), finish, rewind, reflow, state: () => ({ done, distance, length, start, rows: rowEntries.length }) };
  }

  window.filmRoll = { isFilm, stock, card, render, mount, cartridge, stocks: STOCKS, presets: PRESETS };
})();
