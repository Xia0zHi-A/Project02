/* 月份书架与相册装帧；不修改归档数据。 */
(() => {
  'use strict';
  const months = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const samples = new Map();
  const palettes = new Map();
  const washCache = new Map();
  const queue = [];
  let running = 0;
  const MAX_SAMPLE_CONCURRENCY = 8;
  const SAMPLE_CACHE_KEY = 'xiaozhi.coverSamples.v1';
  const SAMPLE_CACHE_MAX = 250;
  const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

  // 跨刷新持久化单图色板采样缓存（仅存极简 RGB 均值与 3 个代表色，约 80B/张），二次进入页面瞬时出色。
  let persistedSamples = null;
  let persistTimer = 0;
  function loadPersistedSamples() {
    if (persistedSamples) return persistedSamples;
    persistedSamples = Object.create(null);
    try {
      const raw = localStorage.getItem(SAMPLE_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          Object.keys(parsed).forEach(k => {
            const entry = parsed[k];
            if (entry && Array.isArray(entry.a) && entry.a.length === 3 && Array.isArray(entry.s) && entry.s.length) {
              persistedSamples[k] = entry;
            }
          });
        }
      }
    } catch {}
    return persistedSamples;
  }
  function savePersistedSample(src, result) {
    if (!src || !result || src.startsWith('data:') || src.startsWith('blob:')) return;
    const store = loadPersistedSamples();
    store[src] = {
      a: result.avg.map(v => Math.round(v)),
      s: result.swatches.slice(0, 3).map(item => [
        Math.round(item.rgb[0]),
        Math.round(item.rgb[1]),
        Math.round(item.rgb[2]),
        Math.round(item.w * 100) / 100
      ])
    };
    const keys = Object.keys(store);
    if (keys.length > SAMPLE_CACHE_MAX) {
      keys.slice(0, keys.length - SAMPLE_CACHE_MAX).forEach(k => delete store[k]);
    }
    if (!persistTimer) {
      persistTimer = setTimeout(() => {
        persistTimer = 0;
        try { localStorage.setItem(SAMPLE_CACHE_KEY, JSON.stringify(store)); } catch {}
      }, 400);
    }
  }
  function getCachedSampleSync(src) {
    if (!src) return null;
    if (samples.has(src)) {
      const existing = samples.get(src);
      if (existing && existing.__syncValue) return existing.__syncValue;
    }
    const store = loadPersistedSamples();
    const hit = store[src];
    if (!hit) return null;
    const decoded = {
      avg: hit.a,
      swatches: hit.s.map(item => ({ rgb: [item[0], item[1], item[2]], w: item[3] || 1 }))
    };
    const p = Promise.resolve(decoded);
    p.__syncValue = decoded;
    samples.set(src, p);
    return decoded;
  }

  let sampleCanvas = null;
  let sampleCtx = null;
  function extractSampleFromImage(img) {
    try {
      const size = 24;
      if (!sampleCanvas) {
        sampleCanvas = document.createElement('canvas');
        sampleCanvas.width = sampleCanvas.height = size;
        sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
      }
      sampleCtx.clearRect(0, 0, size, size);
      sampleCtx.drawImage(img, 0, 0, size, size);
      const pixels = sampleCtx.getImageData(0, 0, size, size).data;
      const rgb = [0, 0, 0];
      let count = 0;
      // 按 8 个色相桶 + 1 个中性墨色桶聚类，提取单张照片的代表色。
      const buckets = Array.from({ length: 9 }, () => ({ r: 0, g: 0, b: 0, w: 0 }));
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] < 128) continue;
        const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
        rgb[0] += r; rgb[1] += g; rgb[2] += b; count++;
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        const chroma = max - min;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum > 246 || lum < 12) continue;
        let slot = 8;
        if (chroma >= 18) {
          let hue = 0;
          if (max === r) hue = ((g - b) / chroma + (g < b ? 6 : 0)) * 60;
          else if (max === g) hue = ((b - r) / chroma + 2) * 60;
          else hue = ((r - g) / chroma + 4) * 60;
          slot = Math.floor(((hue % 360) + 360) % 360 / 45) % 8;
        }
        const weight = slot === 8 ? 0.55 : (1 + (chroma / 255) * 2.4) * (1 - Math.abs(lum - 128) / 210);
        buckets[slot].r += r * weight;
        buckets[slot].g += g * weight;
        buckets[slot].b += b * weight;
        buckets[slot].w += weight;
      }
      if (!count) return null;
      const avg = rgb.map(v => v / count);
      const swatches = buckets
        .filter(bucket => bucket.w > 0)
        .sort((a, b) => b.w - a.w)
        .slice(0, 3)
        .map(bucket => ({ rgb: [bucket.r / bucket.w, bucket.g / bucket.w, bucket.b / bucket.w], w: bucket.w }));
      return { avg, swatches: swatches.length ? swatches : [{ rgb: avg, w: 1 }] };
    } catch {
      return null;
    }
  }

  function avgToPaperColor(avg) {
    if (!Array.isArray(avg) || avg.length !== 3) return '#b5afa1';
    const grey = (avg[0] + avg[1] + avg[2]) / 3;
    return `rgb(${avg.map(v => Math.round((v * 0.65 + grey * 0.35) * 0.68 + 220 * 0.32)).join(',')})`;
  }

  const COVER_PRESETS = [
    { name: '晴空冰蓝', colors: ['#74b9e7', '#b8def5', '#a3b3f0'] },
    { name: '樱雾绯粉', colors: ['#ebaec0', '#f5d2cf', '#d7b5e8'] },
    { name: '薄荷青瓷', colors: ['#7ccab6', '#bce3cf', '#98c7e0'] },
    { name: '落日杏橘', colors: ['#f0ae7e', '#f7d2a8', '#e6a0b0'] },
    { name: '暮紫薰衣', colors: ['#b09ce6', '#d5c4f4', '#9bc0ec'] },
    { name: '海盐烟灰', colors: ['#95adb8', '#ccd7dd', '#b2c8c0'] },
    { name: '奶油燕麦', colors: ['#dfc69f', '#f0e2c8', '#e8bca5'] },
    { name: '极光幻彩', colors: ['#75d4c4', '#9ab4f4', '#e0a5d8'] }
  ];

  function hashSeed(text) {
    let h = 2166136261 >>> 0;
    for (const ch of String(text || 'album')) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    return h || 1;
  }
  function makeRng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hexToRgb(hex) {
    const clean = String(hex || '').replace('#', '');
    if (clean.length !== 6) return [184, 198, 210];
    return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
  }
  function rgbToHex([r, g, b]) {
    const ch = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    return `#${ch(r)}${ch(g)}${ch(b)}`;
  }

  function pump() {
    while (running < MAX_SAMPLE_CONCURRENCY && queue.length) {
      const { src, resolve, imgEl } = queue.shift();
      running++;
      const finish = result => {
        if (result) savePersistedSample(src, result);
        resolve(result);
        running--;
        pump();
      };
      // 优先直接复用页面中已完成加载的封面 <img>，避免重复请求与重复解码。
      if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
        const direct = extractSampleFromImage(imgEl);
        if (direct) { finish(direct); continue; }
      }
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.onload = () => finish(extractSampleFromImage(img));
      img.onerror = () => finish(null);
      img.src = src;
    }
  }
  function sample(src, { priority = false, imgEl = null } = {}) {
    if (!src) return Promise.resolve(null);
    const cached = getCachedSampleSync(src);
    if (cached) return samples.get(src);
    if (!samples.has(src)) {
      const promise = new Promise(resolve => {
        const job = {
          src,
          imgEl,
          resolve: value => {
            if (value) promise.__syncValue = value;
            resolve(value);
          }
        };
        if (priority) queue.unshift(job);
        else queue.push(job);
        pump();
      });
      samples.set(src, promise);
    }
    return samples.get(src);
  }
  function primarySampleSource(album, photoMap) {
    const cover = coverFor(album, photoMap);
    if (cover?.src) return cover.src;
    for (const id of (album?.photos || [])) {
      const src = photoMap.get(id)?.src;
      if (src) return src;
    }
    return '';
  }
  async function palette(album, photoMap) {
    if (album?.coverStyle?.none === true) return '#f6f6f6';
    const custom = expandPaletteColors(album?.coverStyle?.colors);
    if (custom) return avgToPaperColor(custom[0]);
    const src = primarySampleSource(album, photoMap);
    if (!src) return '#b5afa1';
    if (!palettes.has(src)) palettes.set(src, (async () => {
      const result = await sample(src, { priority: true });
      return result ? avgToPaperColor(result.avg) : '#b5afa1';
    })());
    return palettes.get(src);
  }

  function refineFrostedTone([r, g, b]) {
    // 提纯为通透柔亮的毛玻璃色彩：保持色相清澈、避免浑浊灰黑，透在纯白硬壳上如磨砂玻璃散射光晕。
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const grey = (r + g + b) / 3;
    const chroma = max - min;
    const boost = chroma > 10 && chroma < 105 ? 1.32 : 1.08;
    let nr = grey + (r - grey) * boost;
    let ng = grey + (g - grey) * boost;
    let nb = grey + (b - grey) * boost;
    const lum = 0.299 * nr + 0.587 * ng + 0.114 * nb;
    if (lum < 138) {
      const lift = (138 - lum) / (255 - lum + 1);
      nr += (248 - nr) * lift;
      ng += (248 - ng) * lift;
      nb += (248 - nb) * lift;
    } else if (lum > 210) {
      const pull = (lum - 210) / lum;
      nr *= 1 - pull * 0.45;
      ng *= 1 - pull * 0.45;
      nb *= 1 - pull * 0.45;
    }
    const clamp = v => Math.round(Math.max(58, Math.min(242, v)));
    return [clamp(nr), clamp(ng), clamp(nb)];
  }

  function expandPaletteColors(hexList) {
    const valid = (Array.isArray(hexList) ? hexList : [])
      .filter(c => typeof c === 'string' && HEX_COLOR.test(c))
      .slice(0, 3)
      .map(hexToRgb);
    if (!valid.length) return null;
    if (valid.length === 1) {
      const base = valid[0];
      const light = base.map(v => Math.round(v * 0.52 + 255 * 0.48));
      const shift = [
        Math.min(245, Math.round(base[0] * 0.88 + 26)),
        Math.min(245, Math.round(base[1] * 0.92 + 18)),
        Math.min(245, Math.round(base[2] * 0.96 + 24))
      ];
      return [base, light, shift];
    }
    if (valid.length === 2) {
      const mix = [0, 1, 2].map(i => Math.round((valid[0][i] + valid[1][i]) * 0.5 * 0.72 + 255 * 0.28));
      return [valid[0], valid[1], mix];
    }
    return valid;
  }

  function buildPaletteFromSample(result, album) {
    const neutral = {
      none: false,
      colors: [[182, 194, 206], [212, 218, 224], [198, 206, 201]],
      paperColor: '#b5afa1',
      empty: true,
      custom: false,
      seed: album?.coverStyle?.seed || null
    };
    if (!result || !result.swatches?.length) return neutral;
    const pool = result.swatches.map(entry => {
      const [r, g, b] = entry.rgb;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      return { rgb: entry.rgb, score: entry.w * (0.45 + chroma / 120) };
    }).sort((a, b) => b.score - a.score);
    const picked = [refineFrostedTone(pool[0].rgb)];
    for (let i = 1; i < pool.length && picked.length < 3; i++) {
      const cand = refineFrostedTone(pool[i].rgb);
      const distinct = picked.every(p => Math.hypot(cand[0] - p[0], cand[1] - p[1], cand[2] - p[2]) >= 28);
      if (distinct) picked.push(cand);
    }
    while (picked.length < 3) {
      const ref = picked[picked.length - 1];
      picked.push(ref.map((v, idx) => Math.min(242, Math.round(v * 0.68 + 255 * 0.32 + (idx === 2 ? 6 : 0)))));
    }
    return {
      none: false,
      colors: picked,
      paperColor: avgToPaperColor(result.avg),
      empty: false,
      custom: false,
      seed: album?.coverStyle?.seed || null
    };
  }

  function resolveCoverPaletteSync(album, photoMap) {
    if (album?.coverStyle?.none === true) {
      return { none: true, colors: [], paperColor: '#f6f6f6', empty: true, custom: true, seed: null };
    }
    const custom = expandPaletteColors(album?.coverStyle?.colors);
    if (custom) {
      return { none: false, colors: custom, paperColor: avgToPaperColor(custom[0]), empty: false, custom: true, seed: album.coverStyle.seed || null };
    }
    const src = primarySampleSource(album, photoMap);
    if (!src) {
      return buildPaletteFromSample(null, album);
    }
    const cached = getCachedSampleSync(src);
    return cached ? buildPaletteFromSample(cached, album) : null;
  }

  async function extractCoverPalette(album, photoMap, { priority = false, imgEl = null } = {}) {
    const syncHit = resolveCoverPaletteSync(album, photoMap);
    if (syncHit) return syncHit;
    const src = primarySampleSource(album, photoMap);
    if (!src) return buildPaletteFromSample(null, album);
    const result = await sample(src, { priority, imgEl });
    return buildPaletteFromSample(result, album);
  }

  // 毛玻璃非规律随机色晕渲染：无固定构图模板，每次按独立种子生成完全随机位置/大小/角度的柔光色团，
  // 经多层高斯散射与半透明磨砂白雾叠加细微磨砂颗粒，呈现柔和通透的毛玻璃色彩层次。
  function paintFrostedCanvas(width, height, colors, seed, strength, isSpine = false) {
    const rng = makeRng(seed ^ (isSpine ? 0x517cc1b7 : 0x27d4eb2d));
    const scaleRatio = Math.min(1, width / (isSpine ? 48 : 210));
    const pad = Math.round((isSpine ? 28 : 48) * scaleRatio);
    const rawW = width + pad * 2;
    const rawH = height + pad * 2;
    const raw = document.createElement('canvas');
    raw.width = rawW;
    raw.height = rawH;
    const rctx = raw.getContext('2d');

    // 为每册随机分配 3 色权重，使不同相册的色相主次也各不相同，彻底打破规律感。
    const weights = [0.45 + rng() * 0.9, 0.35 + rng() * 0.9, 0.25 + rng() * 0.85];
    const totalW = weights[0] + weights[1] + weights[2];
    const pickColor = () => {
      let t = rng() * totalW;
      let idx = 0;
      if (t > weights[0]) { t -= weights[0]; idx = t > weights[1] ? 2 : 1; }
      const base = colors[idx];
      // 30% 概率与另一色柔和混色，产生自然过渡的中间雾色
      if (rng() < 0.32) {
        const other = colors[(idx + 1 + Math.floor(rng() * 2)) % colors.length];
        const m = 0.25 + rng() * 0.5;
        return [
          Math.round(base[0] + (other[0] - base[0]) * m),
          Math.round(base[1] + (other[1] - base[1]) * m),
          Math.round(base[2] + (other[2] - base[2]) * m)
        ];
      }
      return base;
    };

    const count = isSpine ? 4 + Math.floor(rng() * 3) : 6 + Math.floor(rng() * 4);
    const anchoredCount = isSpine ? 2 : 3;
    for (let i = 0; i < count; i++) {
      // 前几团落在封面任意随机区保证画面有色，其余自由漂移至边缘外形成不规则溢色。
      const cx = i < anchoredCount ? (0.06 + rng() * 0.88) : (-0.16 + rng() * 1.32);
      const cy = i < anchoredCount ? (0.06 + rng() * 0.88) : (-0.16 + rng() * 1.32);
      const rx = (isSpine ? (0.55 + rng() * 0.85) : (0.20 + rng() * 0.44)) * width;
      const ry = (isSpine ? (0.14 + rng() * 0.28) : (0.18 + rng() * 0.42)) * height;
      const angle = rng() * Math.PI * 2;
      const [r, g, b] = pickColor();
      const alpha = (0.42 + rng() * 0.44) * strength;

      // 主不规则椭圆色团
      rctx.save();
      rctx.translate(pad + cx * width, pad + cy * height);
      rctx.rotate(angle);
      rctx.scale(1, ry / Math.max(1, rx));
      const grad = rctx.createRadialGradient(0, 0, rx * 0.04, 0, 0, rx);
      grad.addColorStop(0, `rgba(${r},${g},${b},${alpha.toFixed(3)})`);
      grad.addColorStop(0.52, `rgba(${r},${g},${b},${(alpha * 0.62).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
      rctx.fillStyle = grad;
      rctx.beginPath();
      rctx.arc(0, 0, rx, 0, Math.PI * 2);
      rctx.fill();
      rctx.restore();

      // 叠加偏心副叶色团，消除规整几何椭圆痕迹
      if (!isSpine && rng() < 0.72) {
        const subX = pad + (cx + (rng() - 0.5) * 0.24) * width;
        const subY = pad + (cy + (rng() - 0.5) * 0.22) * height;
        const subR = rx * (0.45 + rng() * 0.52);
        const subA = alpha * (0.5 + rng() * 0.35);
        const g2 = rctx.createRadialGradient(subX, subY, 0, subX, subY, subR);
        g2.addColorStop(0, `rgba(${r},${g},${b},${subA.toFixed(3)})`);
        g2.addColorStop(0.6, `rgba(${r},${g},${b},${(subA * 0.42).toFixed(3)})`);
        g2.addColorStop(1, `rgba(${r},${g},${b},0)`);
        rctx.fillStyle = g2;
        rctx.beginPath();
        rctx.arc(subX, subY, subR, 0, Math.PI * 2);
        rctx.fill();
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    // 双层高斯漫射，模拟透过厚磨砂玻璃折射散开的柔润色彩（按画布比例自适应模糊半径）
    const wideBlur = Math.max(4, Math.round((isSpine ? 14 : 26) * scaleRatio));
    const midBlur = Math.max(2, Math.round((isSpine ? 7 : 12) * scaleRatio));
    ctx.save();
    ctx.filter = `blur(${wideBlur}px) saturate(1.12)`;
    ctx.globalAlpha = 0.88;
    ctx.drawImage(raw, -pad, -pad);
    ctx.filter = `blur(${midBlur}px) saturate(1.06)`;
    ctx.globalAlpha = 0.38;
    ctx.drawImage(raw, -pad, -pad);
    ctx.restore();

    // 叠一层半透明毛玻璃柔雾光泽与轻斜向漫反射高光
    const sheenAng = (rng() * 0.9 - 0.45) * Math.PI;
    const dx = Math.cos(sheenAng) * width * 0.7;
    const dy = Math.sin(sheenAng) * height * 0.7;
    const veil = ctx.createLinearGradient(width * 0.5 - dx, height * 0.5 - dy, width * 0.5 + dx, height * 0.5 + dy);
    veil.addColorStop(0, 'rgba(255,255,255,0.34)');
    veil.addColorStop(0.42, 'rgba(255,255,255,0.14)');
    veil.addColorStop(0.76, 'rgba(255,255,255,0.26)');
    veil.addColorStop(1, 'rgba(255,255,255,0.08)');
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, width, height);

    // 标题与底部版次区铺一层极轻柔的乳白磨砂柔光，保证文字清晰且无生硬挖洞边界
    if (!isSpine) {
      const cushion = ctx.createRadialGradient(width * 0.45, height * 0.72, 6, width * 0.48, height * 0.72, width * 0.56);
      cushion.addColorStop(0, 'rgba(255,255,255,0.32)');
      cushion.addColorStop(0.65, 'rgba(255,255,255,0.12)');
      cushion.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = cushion;
      ctx.fillRect(0, 0, width, height);
    }

    // 细腻的喷砂毛玻璃微颗粒质感（低对比度均匀细噪点）
    const imgData = ctx.getImageData(0, 0, width, height);
    const data = imgData.data;
    const grainRng = makeRng(seed ^ 0x9e3779b9);
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 4) continue;
      const g = (grainRng() - 0.5) * 18;
      data[i] = Math.max(0, Math.min(255, data[i] + g));
      data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + g));
      data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + g));
      // 收敛最大不透明度，让纯白硬壳底色始终透出清透毛玻璃呼吸感
      data[i + 3] = Math.min(205, Math.round(a * 0.92));
    }
    ctx.putImageData(imgData, 0, 0);
    return canvas.toDataURL('image/png');
  }

  function renderFrostedWash(albumId, paletteInfo, albumTitle = '') {
    const { colors, empty, custom, seed: customSeed } = paletteInfo;
    const colorKey = colors.map(c => c.join(',')).join(';');
    const seed = Number.isInteger(customSeed) && customSeed > 0
      ? customSeed
      : hashSeed(`${albumId}|${albumTitle}|frosted|${colorKey}`);
    const key = `${albumId}|${seed}|${empty ? 1 : 0}|${custom ? 1 : 0}|${colorKey}`;
    if (washCache.has(key)) return washCache.get(key);
    const strength = empty ? 0.58 : (custom ? 1.04 : 0.95);
    // 毛玻璃光晕本身经重度高斯模糊，按约 0.54x 离屏尺寸绘制可提速 4–6 倍且视觉无损。
    const cover = paintFrostedCanvas(112, 124, colors, seed, strength, false);
    const spine = paintFrostedCanvas(28, 124, colors, seed, strength * 0.92, true);
    const result = { cover, spine, seed };
    washCache.set(key, result);
    if (washCache.size > 96) washCache.delete(washCache.keys().next().value);
    return result;
  }

  function renderCoverPreview(hexColors, seed, empty = false) {
    const expanded = expandPaletteColors(hexColors) || [[182, 194, 206], [212, 218, 224], [198, 206, 201]];
    const s = Number.isInteger(seed) && seed > 0 ? seed : hashSeed(`preview|${expanded.map(c => c.join(',')).join(';')}`);
    return paintFrostedCanvas(112, 124, expanded, s, empty ? 0.62 : 1.04, false);
  }

  // 书脊厚度按照片数采用轻盈克制的递增曲线（20px 空册 ~ 74px 厚精装画册），保留区分度同时避免厚重臃肿。
  function bookThickness(count) {
    const n = Math.max(0, Number(count) || 0);
    return Math.round(20 + Math.min(54, Math.pow(n, 0.76) * 2.15));
  }

  function coverFor(album, photoMap) {
    if (album.cover && album.photos.includes(album.cover) && photoMap.has(album.cover)) {
      return photoMap.get(album.cover);
    }
    return photoMap.get(album.photos[0]) || null;
  }

  function defaultFolded(album, allAlbums) {
    const film = window.filmRoll;
    if (film?.isFilm(album) || album?.curated) return false;
    const editing = document.body.classList.contains('edit-mode');
    const list = (allAlbums || []).filter(item => (editing || !item.hidden) && !item.curated);
    const keyOf = item => {
      const m = Number(item.date?.slice(5, 7) || item.month);
      const y = item.date?.slice(0, 4) || '';
      return m >= 1 && m <= 12 ? `${y}/${m}` : 'undated';
    };
    const key = keyOf(album);
    const sameRow = list.filter(item => keyOf(item) === key);
    return sameRow.length >= 3;
  }

  function spineDay(album) {
    const match = /^\d{4}-\d{2}-(\d{2})$/.exec(String(album?.date || ''));
    return match ? match[1] : '--';
  }

  const MAX_CURATED_ALBUMS = 6;
  const STAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.85 5.78 6.38.93-4.62 4.5 1.09 6.35L12 17.16l-5.7 3 1.09-6.35-4.62-4.5 6.38-.93Z"/></svg>';
  const CURATE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 14.6 9.4 21.5 12 14.6 14.6 12 21.5 9.4 14.6 2.5 12 9.4 9.4Z"/></svg>';
  const BARCODE_SVG = '<svg class="mag5-barcode" viewBox="0 0 20 68" aria-hidden="true"><rect x="1" y="2" width="1.6" height="64"/><rect x="4" y="2" width="0.9" height="64"/><rect x="6" y="2" width="2.2" height="64"/><rect x="9.6" y="2" width="1.1" height="64"/><rect x="12" y="2" width="0.8" height="64"/><rect x="14" y="2" width="2.1" height="64"/><rect x="17.2" y="2" width="1.2" height="64"/></svg>';
  // 仿印章圆角五角星（参考 p3/p4：圆润尖角五角星 + 印章外圈，盖在封面右下角并自然裁边）。
  const STAR_STAMP_SVG = '<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" fill="none" stroke="currentColor" stroke-width="2.4" stroke-opacity="0.78"/><circle cx="50" cy="50" r="41.5" fill="none" stroke="currentColor" stroke-width="0.9" stroke-opacity="0.46"/><path transform="translate(50 50) scale(0.76) translate(-50 -52)" fill="currentColor" d="M 47.71 12.4 Q 50.00 7.00 52.29 12.4 L 62.05 35.42 L 86.96 37.59 Q 92.80 38.09 88.37 41.94 L 69.50 58.33 L 75.13 82.69 Q 76.45 88.41 71.42 85.38 L 50.00 72.50 L 28.58 85.38 Q 23.55 88.41 24.87 82.69 L 30.50 58.33 L 11.63 41.94 Q 7.20 38.09 13.04 37.59 L 37.95 35.42 Z"/></svg>';
  const EYE_OPEN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.2 12s3.6-6.5 9.8-6.5S21.8 12 21.8 12s-3.6 6.5-9.8 6.5S2.2 12 2.2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a2.8 2.8 0 0 0 3.8 3.8M9.9 5.2A10.4 10.4 0 0 1 12 5c6.2 0 9.8 7 9.8 7a16.8 16.8 0 0 1-3.6 4.4M6.3 6.3A16.5 16.5 0 0 0 2.2 12s3.6 7 9.8 7a10.2 10.2 0 0 0 3.7-.7"/></svg>';

  function cardBadges(album) {
    const starred = Boolean(album.starred);
    const curated = Boolean(album.curated);
    const hidden = Boolean(album.hidden);
    const hideBadge = `<span class="album-hide-badge${hidden ? ' is-hidden' : ''}" role="button" tabindex="0" data-hide-home-album="${esc(album.id)}" aria-pressed="${hidden}" aria-label="${hidden ? '取消隐藏相册：' : '隐藏相册：'}${esc(album.title)}" title="${hidden ? '取消隐藏（当前仅编辑模式可见）' : '隐藏相册及相册内图片'}">${hidden ? EYE_OFF_SVG : EYE_OPEN_SVG}</span>`;
    const curateBadge = `<span class="album-curate-badge${curated ? ' is-curated' : ''}" role="button" tabindex="0" data-curate-home-album="${esc(album.id)}" aria-pressed="${curated}" aria-label="${curated ? '移出精选相册：' : '加入精选相册：'}${esc(album.title)}" title="${curated ? '移出精选相册' : '加入精选相册（最多 6 本，置顶展示）'}">${CURATE_SVG}</span>`;
    const starBadge = `<span class="album-star-badge${starred ? ' is-starred' : ''}" role="button" tabindex="0" data-star-home-album="${esc(album.id)}" aria-pressed="${starred}" aria-label="${starred ? '取消星标相册：' : '星标相册：'}${esc(album.title)}" title="${starred ? '取消星标' : '星标相册'}">${STAR_SVG}</span>`;
    const removeBadge = `<span class="album-delete-badge" role="button" tabindex="0" data-delete-home-album="${esc(album.id)}" aria-label="删除相册：${esc(album.title)}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.2 4.2 11.8 11.8M11.8 4.2 4.2 11.8"/></svg></span>`;
    return `${hideBadge}${curateBadge}${starBadge}${removeBadge}`;
  }

  function card(album, photoMap, folded = true) {
    const coverPhoto = coverFor(album, photoMap);
    const thickness = bookThickness(album.photos.length);
    const foldClass = folded ? 'is-folded' : 'is-unfolded';
    const starred = Boolean(album.starred);
    const curated = Boolean(album.curated);
    const hidden = Boolean(album.hidden);
    const starClass = starred ? ' is-starred' : '';
    const curatedClass = curated ? ' is-curated' : '';
    const hiddenClass = hidden ? ' is-hidden-album' : '';
    const spineHidden = hidden ? '<span class="book-spine-hidden" aria-hidden="true">隐</span>' : '';
    const starStamp = starred ? `<span class="book-star-stamp" data-album-star-stamp aria-hidden="true">${STAR_STAMP_SVG}</span>` : '';
    const hiddenTag = hidden ? '<span class="album-hidden-pill" data-album-hidden-pill>已隐藏</span>' : '';
    const badges = cardBadges(album);
    return `<a class="album-card album-book ${foldClass}${starClass}${curatedClass}${hiddenClass}" data-album="${esc(album.id)}" data-folded="${folded ? 'true' : 'false'}"${folded ? ' aria-expanded="false"' : ''} data-starred="${starred ? 'true' : 'false'}" data-curated="${curated ? 'true' : 'false'}" data-hidden="${hidden ? 'true' : 'false'}" href="#album/${encodeURIComponent(album.id)}" style="--book-thickness:${thickness}px" aria-label="打开相册：${esc(album.title)}${hidden ? '，已隐藏' : ''}${curated ? '，精选相册' : ''}${starred ? '，已星标' : ''}，${album.photos.length} 张照片"><span class="book-spine">${spineHidden}<span class="book-spine-title">${esc(album.title)}</span><span class="book-spine-count">${spineDay(album)}</span></span><span class="book-front">${hiddenTag}${badges}<span class="book-window">${coverPhoto ? `<img src="${esc(coverPhoto.src)}" alt="${esc(coverPhoto.alt)}" width="240" height="160" loading="${folded ? 'lazy' : 'eager'}" decoding="async">` : '<span class="book-empty">NO PHOTOGRAPHS</span>'}</span><span class="book-title">${esc(album.title)}</span><span class="book-edition">${esc(album.english || 'PHOTO ARCHIVE')}<span>${String(album.photos.length).padStart(2,'0')} PHOTOS</span></span>${starStamp}</span><span class="book-front book-back" aria-hidden="true"><span class="book-window">${coverPhoto ? `<img src="${esc(coverPhoto.src)}" alt="${esc(coverPhoto.alt)}" width="240" height="160" loading="lazy" decoding="async">` : '<span class="book-empty">NO PHOTOGRAPHS</span>'}</span><span class="book-title">${esc(album.title)}</span><span class="book-edition">${esc(album.english || 'PHOTO ARCHIVE')}<span>${String(album.photos.length).padStart(2,'0')} PHOTOS</span></span>${starStamp}</span></a>`;
  }

  function sortCurated(albums) {
    const dateKey = album => album.date || (album.month ? `0001-${String(album.month).padStart(2, '0')}-01` : '0000-00-00');
    return (albums || [])
      .map((album, index) => ({ album, index }))
      .filter(({ album }) => Boolean(album?.curated))
      .sort((a, b) => {
        const ao = Number.isInteger(a.album.curatedOrder) ? a.album.curatedOrder : 999;
        const bo = Number.isInteger(b.album.curatedOrder) ? b.album.curatedOrder : 999;
        return ao - bo || dateKey(b.album).localeCompare(dateKey(a.album)) || a.index - b.index;
      })
      .slice(0, MAX_CURATED_ALBUMS)
      .map(item => item.album);
  }

  function curatedPhotosFor(album, photoMap) {
    const list = [];
    const seen = new Set();
    const cover = coverFor(album, photoMap);
    if (cover) { list.push(cover); seen.add(cover.id); }
    for (const id of (album.photos || [])) {
      if (seen.has(id)) continue;
      const p = photoMap.get(id);
      if (p) { list.push(p); seen.add(p.id); }
      if (list.length >= 4) break;
    }
    return list;
  }

  function formatCuratedDates(album) {
    const raw = String(album.date || '').trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    if (m) {
      const monthIdx = Math.max(0, Math.min(11, Number(m[2]) - 1));
      return {
        dot: `${m[1]}.${m[2]}.${m[3]}`,
        cn: `${m[1]}年${Number(m[2])}月${Number(m[3])}日`,
        monthYear: `${months[monthIdx]}/${m[1]}`,
        short: `${m[1]}.${m[2]}`,
        year: m[1],
        monthAbbr: months[monthIdx]
      };
    }
    const mo = Number(album.month);
    if (mo >= 1 && mo <= 12) {
      const abbr = months[mo - 1];
      return {
        dot: `${abbr} · ARCHIVE`,
        cn: `${mo}月影像`,
        monthYear: abbr,
        short: abbr,
        year: 'ARCHIVE',
        monthAbbr: abbr
      };
    }
    return {
      dot: 'UNDATED',
      cn: '影像档案',
      monthYear: 'ARCHIVE',
      short: 'ARCHIVE',
      year: 'ARCHIVE',
      monthAbbr: 'ISSUE'
    };
  }

  function magPhotoMarkup(photo, extraClass = '') {
    if (!photo) return `<span class="mag-photo-empty${extraClass ? ' ' + extraClass : ''}">NO PHOTO</span>`;
    return `<img class="${extraClass}" src="${esc(photo.src)}" alt="${esc(photo.alt || '')}" loading="eager" decoding="async" draggable="false">`;
  }

  // 精选相册 6 槽位杂志封面：1 极简白框、2 暖米海报、3 高定白头、4 瑞士灰多图拼贴、5 潮流生活黄字条码、6 红字满幅时尚。
  function curatedCard(album, photoMap, slotIndex) {
    const slot = (slotIndex % MAX_CURATED_ALBUMS) + 1;
    const issueNo = String(slot).padStart(2, '0');
    const photos = curatedPhotosFor(album, photoMap);
    const p1 = photos[0] || null;
    const p2 = photos[1] || p1;
    const p3 = photos[2] || p2;
    const dates = formatCuratedDates(album);
    const title = String(album.title || '未命名相册').trim();
    const rawEng = String(album.english || '').trim();
    const english = rawEng && rawEng !== 'MONTH GUIDE TEST' ? rawEng : 'XIA0ZHI ARCHIVE';
    const tags = (album.tags || []).map(t => String(t).replace(/^#+/, '').trim()).filter(Boolean);
    const count = String(album.photos.length).padStart(2, '0');
    const starred = Boolean(album.starred);
    const hidden = Boolean(album.hidden);
    const hiddenTag = hidden ? '<span class="album-hidden-pill curated-hidden-pill" data-album-hidden-pill>已隐藏</span>' : '';
    const badges = cardBadges(album);

    let body = '';
    if (slot === 1) {
      // 风格 1（图 1）：极简白框精装杂志（大字灰褐刊头 + 居中期号/拍摄日期/张数 + 大幅内嵌封面图）
      body = `<span class="mag-canvas mag-1">
        <span class="mag1-head">
          <span class="curated-title mag1-title">${esc(title)}</span>
          <span class="mag1-meta"><span>N° ${slot}</span><i>•</i><span class="curated-date">${esc(dates.dot)}</span><i>•</i><span>${count} P</span></span>
        </span>
        <span class="mag1-frame">${magPhotoMarkup(p1)}</span>
      </span>`;
    } else if (slot === 2) {
      // 风格 2（图 2）：暖米色美术馆海报风（顶底细线 + 衬线大标题 + 左栏留白/右栏竖图 + 线框日期印章）
      body = `<span class="mag-canvas mag-2">
        <span class="mag2-top">/ XIA0ZHI ARCHIVE /</span>
        <span class="mag2-head">
          <span class="mag2-sub">${esc(english)}</span>
          <span class="curated-title mag2-title">${esc(title)}</span>
        </span>
        <span class="mag2-body">
          <span class="mag2-aside">
            <span class="mag2-desc" aria-hidden="true"></span>
            <span class="mag2-tag">NO.${issueNo}</span>
          </span>
          <span class="mag2-frame">${magPhotoMarkup(p1)}</span>
        </span>
        <span class="mag2-foot">
          <span class="curated-date mag2-date-box">${esc(dates.dot)}</span>
          <span class="mag2-colophon">${count} PHOTOS<br>IN ARCHIVE</span>
        </span>
      </span>`;
    } else if (slot === 3) {
      // 风格 3（图 3）：高定白顶杂志（菱形刊徽 + 高对比衬线刊头 + 十字准星留白带 + 下半宽幅主图 + 底部中文拍摄日期）
      const capLeft = tags[0] ? `#${tags[0]}` : 'XIA0ZHI';
      const capRight = tags[1] ? `#${tags[1]}` : 'CURATED';
      body = `<span class="mag-canvas mag-3">
        <span class="mag3-top">
          <span class="mag3-diamond" aria-hidden="true">◆</span>
          <span class="curated-title mag3-title">${esc(title)}</span>
          <span class="mag3-ears"><span>ISSUE ${issueNo}</span><span>${esc(english)}</span></span>
        </span>
        <span class="mag3-quote">
          <span class="mag3-x is-l" aria-hidden="true">×</span>
          <span class="mag3-x is-r" aria-hidden="true">×</span>
        </span>
        <span class="mag3-frame">
          ${magPhotoMarkup(p1)}
          <span class="mag3-overlay-bar"><span>${esc(capLeft)}</span><span>${esc(capRight)}</span></span>
        </span>
        <span class="mag3-foot">
          <span class="curated-date">${esc(dates.cn)}</span>
          <span class="mag3-credit">—— ${esc(english)}</span>
        </span>
      </span>`;
    } else if (slot === 4) {
      // 风格 4（图 4）：瑞士建筑灰底 + 左侧粗黑竖排刊头 + 右侧多图错落拼贴（中段保持纯净留白）
      body = `<span class="mag-canvas mag-4">
        <span class="mag4-rail">
          <span class="mag4-no">NO.${issueNo}</span>
          <span class="curated-title mag4-title">${esc(title)}</span>
          <span class="mag4-rail-line" aria-hidden="true"></span>
          <span class="curated-date mag4-date">${esc(dates.short)}</span>
        </span>
        <span class="mag4-collage">
          <span class="mag4-shot-top">
            ${magPhotoMarkup(p1)}
            ${p3 ? `<span class="mag4-chip">${magPhotoMarkup(p3)}</span>` : ''}
          </span>
          <span class="mag4-mid">
            <span class="mag4-dot" aria-hidden="true">●</span>
          </span>
          <span class="mag4-shot-bottom">
            <span class="mag4-strip">${magPhotoMarkup(p3)}</span>
            <span class="mag4-shot-sub">${magPhotoMarkup(p2)}</span>
          </span>
        </span>
      </span>`;
    } else if (slot === 5) {
      // 风格 5（图 5）：潮流生活志（左上红旗黑标 + 右上圆圈期号与日期 + 亮黄叠加字 + 左侧黑条标签 + 右侧竖条码）
      const words = english.replace(/[^A-Za-z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
      const topWord = (words[0] || 'PHOTO').slice(0, 8).toUpperCase();
      const bottomWord = (words[1] || dates.monthAbbr || 'STORY').slice(0, 8).toUpperCase();
      const ch1 = tags[0] ? `01_${tags[0]}` : '01_ARCHIVE';
      const ch2 = tags[1] ? `02_${tags[1]}` : `${count} FRAMES`;
      body = `<span class="mag-canvas mag-5">
        <span class="mag5-head">
          <span class="mag5-brand">
            <span class="mag5-flag" aria-hidden="true"></span>
            <span class="curated-title mag5-title">${esc(title)}</span>
          </span>
          <span class="mag5-vol-wrap">
            <span class="mag5-vol"><i>VOL.</i><b>${issueNo}</b></span>
            <span class="curated-date mag5-date">${esc(dates.monthYear)}</span>
          </span>
        </span>
        <span class="mag5-stage">
          <span class="mag5-frame">${magPhotoMarkup(p1)}</span>
          <span class="mag5-yellow mag5-yellow-top" aria-hidden="true">${esc(topWord)}</span>
          <span class="mag5-yellow mag5-yellow-bot" aria-hidden="true">${esc(bottomWord)}</span>
          <span class="mag5-chapters">
            <span>${esc(ch1)}</span>
            <span>${esc(ch2)}</span>
          </span>
          ${BARCODE_SVG}
        </span>
        <span class="mag5-foot">${esc(`${dates.dot} · ${count} PHOTOS`)}</span>
      </span>`;
    } else {
      // 风格 6（图 6）：满幅高定时尚封面（顶边猩红大衬线刊头 + 左侧留白与底部拍摄日期）
      body = `<span class="mag-canvas mag-6">
        <span class="mag6-bg">${magPhotoMarkup(p1)}</span>
        <span class="mag6-scrim" aria-hidden="true"></span>
        <span class="curated-title mag6-title">${esc(title)}</span>
        <span class="mag6-col">
          <span class="mag6-kicker">ISSUE ${issueNo}<br>${esc(english)}</span>
          <span class="mag6-foot">
            <span class="curated-date mag6-date">${esc(dates.dot)}</span>
            <span class="mag6-count">${count} PHOTOS</span>
          </span>
        </span>
      </span>`;
    }

    return `<a class="album-card curated-card is-mag-${slot}${starred ? ' is-starred' : ''}${hidden ? ' is-hidden-album' : ''}" data-album="${esc(album.id)}" data-curated="true" data-mag-slot="${slot}" data-mag-style="mag-${slot}" data-starred="${starred ? 'true' : 'false'}" data-hidden="${hidden ? 'true' : 'false'}" href="#album/${encodeURIComponent(album.id)}" draggable="false" aria-label="打开精选相册：${esc(title)}，${esc(dates.dot)}，${album.photos.length} 张照片">${hiddenTag}${badges}${body}</a>`;
  }

  function curatedShelf(albums, photoMap) {
    const list = sortCurated(albums);
    if (!list.length) return '';
    return `<div class="curated-grid" data-curated-grid>${list.map((album, idx) => curatedCard(album, photoMap, idx)).join('')}</div>`;
  }

  // 胶片暗盒不再另开一行，与普通相册在同一书架行中混排并视为展开相册；每册可单独设置主页折叠/展开，未设置时按同行总数(<3展开、>=3折叠)决定。
  function row(albums, photoMap) {
    if (!albums.length) return '';
    const film = window.filmRoll;
    const defaultFold = albums.length >= 3;
    let hasFolded = false;
    let hasBook = false;
    const cards = albums.map(album => {
      if (film?.isFilm(album)) return film.card(album);
      hasBook = true;
      const folded = typeof album.folded === 'boolean' ? album.folded : defaultFold;
      if (folded) hasFolded = true;
      return card(album, photoMap, folded);
    });
    const classes = ['book-row'];
    if (albums.length < 3) classes.push('is-sparse');
    if (hasFolded) classes.push('has-folded');
    if (!hasBook) classes.push('is-film-only');
    return `<div class="${classes.join(' ')}">${cards.join('')}</div>`;
  }
  function shelves(albums, photoMap, { groupByMonth = true } = {}) {
    if (!groupByMonth) {
      return `<div class="album-shelves">${albums.length ? row(albums, photoMap) : ''}</div>`;
    }
    const sections = [];
    const curatedAlbums = sortCurated(albums);
    const curatedIds = new Set(curatedAlbums.map(album => album.id));
    const regularAlbums = curatedIds.size ? albums.filter(album => !curatedIds.has(album.id)) : albums;
    if (curatedAlbums.length) {
      sections.push(`<section class="month-shelf is-curated-shelf" data-shelf-curated="true"><header class="shelf-heading"><h3><span class="shelf-heading-title">精选相册</span><span>CURATED</span></h3><span>${String(curatedAlbums.length).padStart(2, '0')} ALBUMS</span></header>${curatedShelf(curatedAlbums, photoMap)}</section>`);
    }
    const groups = new Map();
    regularAlbums.forEach(album => {
      const month = Number(album.date?.slice(5, 7) || album.month);
      const year = album.date?.slice(0, 4) || '';
      const key = month >= 1 && month <= 12 ? `${year}/${month}` : 'undated';
      if (!groups.has(key)) groups.set(key, { month, year, albums: [] });
      groups.get(key).albums.push(album);
    });
    [...groups].forEach(([key, g]) => {
      sections.push(`<section class="month-shelf" data-shelf-month="${esc(key)}"><header class="shelf-heading"><h3><span class="shelf-heading-title" data-shelf-toggle>${months[g.month - 1] || 'UNDATED'}</span><span>${esc(g.year)}</span></h3><span>${String(g.albums.length).padStart(2, '0')} ALBUMS</span></header>${row(g.albums, photoMap)}</section>`);
    });
    return `<div class="album-shelves">${sections.join('')}</div>`;
  }
  const observers = new WeakMap();
  const originalOrder = new WeakMap();

  // 首适装箱（First-Fit Row Packing）：在保持原顺序优先的前提下，把后续较窄的相册（含书册与胶片暗盒）补入前排剩余空位。
  function packRow(row) {
    if (!row || !row.isConnected || row.classList.contains('is-all-expanded')) return;
    row.querySelectorAll('.book-row-break').forEach(node => node.remove());
    if (!originalOrder.has(row)) originalOrder.set(row, [...row.querySelectorAll('.album-book, .film-card')]);
    const list = originalOrder.get(row).filter(node => node.parentElement === row);
    if (list.length < 3) return;
    const style = getComputedStyle(row);
    const padL = parseFloat(style.paddingLeft) || 0;
    const padR = parseFloat(style.paddingRight) || 0;
    const avail = Math.floor(row.clientWidth - padL - padR);
    if (avail <= 0) return;
    const gap = parseFloat(style.columnGap) || 14;
    const rows = [];
    for (const item of list) {
      const w = Math.ceil(item.offsetWidth);
      let placed = false;
      for (const bucket of rows) {
        const needed = bucket.items.length ? bucket.used + gap + w : w;
        if (needed <= avail) {
          bucket.used = needed;
          bucket.items.push(item);
          placed = true;
          break;
        }
      }
      if (!placed) rows.push({ used: w, items: [item] });
    }
    const ordered = rows.flatMap(bucket => bucket.items);
    const current = [...row.querySelectorAll('.album-book, .film-card')];
    if (ordered.some((node, idx) => current[idx] !== node)) {
      row.append(...ordered);
    }
  }

  const rowControllers = new WeakMap();
  let activeController = null;

  function closeAllOpenBooks(exceptController = null) {
    if (activeController && activeController !== exceptController) {
      activeController.reset(true);
    }
    if (!exceptController) {
      activeController = null;
    }
  }

  function bindShelf(row) {
    if (row.dataset.motionBound) return;
    row.dataset.motionBound = 'true';
    packRow(row);
    const items = () => [...row.querySelectorAll('.album-book, .film-card')];
    const isUnfoldedCard = el => el.classList.contains('is-unfolded') || el.classList.contains('film-card');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let packFrame = 0;
    let active = null;
    let peeked = null;
    let lastRowWidth = row.clientWidth;

    function setPeek(book) {
      const next = (!row.classList.contains('is-all-expanded') && book && row.contains(book) && book.classList.contains('is-folded') && !book.classList.contains('is-open'))
        ? book
        : null;
      if (next === peeked) return;
      if (peeked) peeked.classList.remove('is-peek');
      peeked = next;
      if (peeked) peeked.classList.add('is-peek');
    }

    // 读取每个相册书脊（胶片暗盒则取卡片本身）的当前视觉位置（用于 FLIP 动画），避免宽度变化造成起点跳动。
    function captureSpines(list) {
      const map = new Map();
      list.forEach(item => {
        const spine = item.querySelector('.book-spine') || item;
        const r = spine.getBoundingClientRect();
        map.set(item, { left: r.left, top: r.top });
      });
      return map;
    }

    function playFlip(list, firstMap) {
      if (reduced.matches || !firstMap || !firstMap.size) return;
      const moved = [];
      list.forEach(item => {
        const prev = firstMap.get(item);
        if (!prev) return;
        const spine = item.querySelector('.book-spine') || item;
        const next = spine.getBoundingClientRect();
        const dx = prev.left - next.left;
        const dy = prev.top - next.top;
        if (Math.hypot(dx, dy) > 0.5) {
          moved.push({ item, dx, dy });
        }
      });
      if (!moved.length) return;
      moved.forEach(({ item, dx, dy }) => {
        item.style.transition = 'none';
        item.style.setProperty('--flip-x', `${dx}px`);
        item.style.setProperty('--flip-y', `${dy}px`);
      });
      // 强制一次同步回流，使起点生效后再平滑归零。
      void row.offsetHeight;
      moved.forEach(({ item }) => {
        item.style.removeProperty('transition');
        item.style.setProperty('--flip-x', '0px');
        item.style.setProperty('--flip-y', '0px');
      });
    }

    function clearBookFan(item) {
      item.classList.remove('is-open', 'is-open-left', 'is-book-center', 'is-book-left', 'is-book-right');
      if (item.classList.contains('is-folded') && !row.classList.contains('is-all-expanded')) {
        item.setAttribute('aria-expanded', 'false');
      }
      ['--slot-w', '--tilt-w', '--fan-angle', '--fan-opacity', '--fan-lift', '--fan-depth', '--spine-angle', '--flip-x', '--flip-y'].forEach(key => item.style.removeProperty(key));
      item.style.removeProperty('z-index');
      item.style.removeProperty('transition');
    }

    function clearFanImmediate() {
      row.querySelectorAll('.book-row-break').forEach(node => node.remove());
      row.classList.remove('is-fanned');
      items().forEach(clearBookFan);
    }

    function reset(animate = true) {
      setPeek(null);
      const all = items();
      const wasOpen = Boolean(active || row.classList.contains('is-fanned'));
      const firstMap = (animate && wasOpen) ? captureSpines(all) : null;
      active = null;
      clearFanImmediate();
      if (activeController === ctrl) activeController = null;
      if (firstMap) playFlip(all, firstMap);
    }

    function setExpandAll(expand, animate = true) {
      const foldedBooks = [...row.querySelectorAll('.album-book.is-folded')];
      if (!foldedBooks.length) return false;
      const next = Boolean(expand);
      const prev = row.classList.contains('is-all-expanded');
      if (next === prev) return next;
      const all = items();
      const firstMap = animate ? captureSpines(all) : null;
      setPeek(null);
      active = null;
      clearFanImmediate();
      if (activeController === ctrl) activeController = null;
      row.classList.toggle('is-all-expanded', next);
      foldedBooks.forEach(book => {
        book.setAttribute('aria-expanded', next ? 'true' : 'false');
        if (next) {
          const img = book.querySelector('.book-window img');
          if (img && img.loading === 'lazy') img.loading = 'eager';
        }
      });
      if (next) {
        const orig = originalOrder.get(row)?.filter(node => node.parentElement === row);
        if (orig && orig.length) row.append(...orig);
        row.dispatchEvent(new CustomEvent('shelf:reveal-covers', { bubbles: true }));
      } else {
        packRow(row);
      }
      if (firstMap) playFlip(items(), firstMap);
      return next;
    }

    function toggleExpandAll() {
      return setExpandAll(!row.classList.contains('is-all-expanded'), true);
    }

    function open(center) {
      if (!center || !row.contains(center) || !center.classList.contains('is-folded') || row.classList.contains('is-all-expanded')) return;
      closeAllOpenBooks(ctrl);
      setPeek(null);
      const all = items();
      if (!all.length) return;

      // 1) 记录动画前每本书脊与胶片暗盒的精确视觉坐标，再清零旧展开态以便按自然排布识别同行卡片。
      const firstMap = captureSpines(all);
      clearFanImmediate();
      active = center;
      activeController = ctrl;

      const style = getComputedStyle(row);
      const padL = parseFloat(style.paddingLeft) || 0;
      const padR = parseFloat(style.paddingRight) || 0;
      const available = Math.max(0, Math.floor(row.clientWidth - padL - padR));
      const gap = parseFloat(style.columnGap) || 14;
      const frontEl = center.querySelector('.book-front');
      const frontWidth = (frontEl && frontEl.offsetWidth) || 210;

      // 2) 在全部同行（及同书架序列）中以被点击相册为中心，向左右各最多展开 2 本折叠相册；
      //    任一侧一旦遇到主页常开相册（.is-unfolded）或胶片暗盒（.film-card，视为展开相册）即刻阻断，其后相册不再向内倾斜。
      const centerIdx = all.indexOf(center);
      if (centerIdx === -1) return;
      const centerTop = center.offsetTop;

      const leftCandidates = [];
      for (let i = centerIdx - 1; i >= 0; i--) {
        const b = all[i];
        if (Math.abs(b.offsetTop - centerTop) > 4) break;
        if (isUnfoldedCard(b)) break; // 主页常开相册或胶片暗盒阻挡后续倾斜
        leftCandidates.push(b);
        if (leftCandidates.length >= 2) break;
      }
      const rightCandidates = [];
      for (let i = centerIdx + 1; i < all.length; i++) {
        const b = all[i];
        if (Math.abs(b.offsetTop - centerTop) > 4) break;
        if (isUnfoldedCard(b)) break; // 主页常开相册或胶片暗盒阻挡后续倾斜
        rightCandidates.push(b);
        if (rightCandidates.length >= 2) break;
      }

      // 3) 计算核心展开簇（左最多 2 本 + 中心 + 右最多 2 本）所需的真实宽度，永不挤压重叠。
      //    常规桌面宽度下完整保持 2 左 + 中 + 2 右；仅在极窄屏幕（如手机 390px）单行放不下 5 本完整倾斜时，
      //    按剩余宽度等比收敛斜倾宽度与对应角度，确保零挤压、零溢出，其余书册自动换行。
      const spineWOf = b => Math.ceil(b.offsetWidth);
      const centerSpineW = spineWOf(center);
      const centerFrontW = Math.min(frontWidth, Math.max(0, available - centerSpineW));
      const centerSlotW = centerSpineW + centerFrontW;

      const BASE_ANGLES = [58, 72]; // step 1 = ±58°, step 2 = ±72°
      const makeTiltInfo = (book, side, step) => {
        const baseAbs = BASE_ANGLES[step - 1] || 72;
        const rawTiltW = Math.round(Math.cos(baseAbs * Math.PI / 180) * frontWidth);
        const influence = Math.exp(-step * 0.72);
        return {
          book,
          side,
          step,
          spineW: spineWOf(book),
          baseAbs,
          rawTiltW,
          tiltW: rawTiltW,
          angle: side === 'left' ? baseAbs : -baseAbs,
          opacity: 0.3 + influence * 0.7,
          influence
        };
      };

      let leftTilts = leftCandidates.map((b, idx) => makeTiltInfo(b, 'left', idx + 1));
      let rightTilts = rightCandidates.map((b, idx) => makeTiltInfo(b, 'right', idx + 1));

      const clusterWidthOf = (lt, rt) => {
        const items = [...lt, ...rt];
        const sumW = centerSlotW + items.reduce((s, x) => s + x.spineW + x.tiltW, 0);
        return sumW + items.length * gap;
      };

      // 若极窄屏下 5 本倾斜簇本身宽于整行：先看能否温和缩放斜倾角容纳，放不下再退回左右各 1 本，保证单行绝不挤压溢出。
      if (clusterWidthOf(leftTilts, rightTilts) > available) {
        const fitCluster = (lt, rt) => {
          const items = [...lt, ...rt];
          const minSpinesAndGaps = centerSlotW + items.reduce((s, x) => s + x.spineW, 0) + items.length * gap;
          const budgetForTilts = available - minSpinesAndGaps;
          const sumRaw = items.reduce((s, x) => s + x.rawTiltW, 0);
          if (budgetForTilts <= 0 || sumRaw <= 0) return false;
          const ratio = Math.min(1, budgetForTilts / sumRaw);
          if (ratio < 0.35) return false;
          items.forEach(item => {
            item.tiltW = Math.max(18, Math.floor(item.rawTiltW * ratio));
            const cosVal = Math.max(0.08, Math.min(0.95, item.tiltW / Math.max(1, frontWidth)));
            const deg = Math.round(Math.acos(cosVal) * 180 / Math.PI);
            item.angle = item.side === 'left' ? deg : -deg;
          });
          return clusterWidthOf(lt, rt) <= available + 1;
        };
        if (!fitCluster(leftTilts, rightTilts)) {
          // 极窄手机屏：保留紧邻中心左右各 1 本（若仍超宽则收拢为 0，确保中心完整无挤压）
          leftTilts = leftTilts.slice(0, 1);
          rightTilts = rightTilts.slice(0, 1);
          if (!fitCluster(leftTilts, rightTilts)) {
            leftTilts = [];
            rightTilts = [];
          }
        }
      }

      // 4) 应用真实占位宽度与向内倾斜样式（非核心簇书册保持原样直立，不设倾斜角、不被挤压）。
      row.classList.add('is-fanned');

      center.style.setProperty('--slot-w', `${centerSlotW}px`);
      center.style.setProperty('--tilt-w', `${centerFrontW}px`);
      center.style.setProperty('--fan-angle', '0deg');
      center.style.setProperty('--fan-opacity', '1');
      center.style.setProperty('--fan-lift', '-7px');
      center.style.setProperty('--fan-depth', '24px');
      center.style.zIndex = '20';
      center.classList.add('is-open', 'is-book-center');
      center.setAttribute('aria-expanded', 'true');

      [...leftTilts, ...rightTilts].forEach(item => {
        const b = item.book;
        b.style.setProperty('--slot-w', `${item.spineW + item.tiltW}px`);
        b.style.setProperty('--tilt-w', `${item.tiltW}px`);
        b.style.setProperty('--fan-angle', `${item.angle}deg`);
        b.style.setProperty('--fan-opacity', String(item.opacity));
        b.style.setProperty('--fan-lift', `${-7 * item.influence}px`);
        b.style.setProperty('--fan-depth', `${24 * item.influence}px`);
        b.style.zIndex = String(20 - item.step);
        b.classList.toggle('is-book-left', item.side === 'left');
        b.classList.toggle('is-book-right', item.side === 'right');
        b.setAttribute('aria-expanded', 'false');
        if (item.side === 'right') {
          b.style.setProperty('--spine-angle', `${item.angle + 90}deg`);
        }
      });

      // 5) 换行完整性保障：如果前面还有其他书册导致核心展开簇（左 2 + 中心 + 右 2）被 Flex 拆裂在两行，
      //    则在核心展开簇首位之前插入换行断行符，让整组核心展开簇完整落于同一行，后面的书册自然流转到下一行。
      const clusterFirst = leftTilts.length ? leftTilts[leftTilts.length - 1].book : center;
      const clusterLast = rightTilts.length ? rightTilts[rightTilts.length - 1].book : center;
      if (Math.abs(clusterFirst.offsetTop - clusterLast.offsetTop) > 4 && all.indexOf(clusterFirst) > 0) {
        const br = document.createElement('span');
        br.className = 'book-row-break';
        br.setAttribute('aria-hidden', 'true');
        row.insertBefore(br, clusterFirst);
      }

      // 6) 执行 620ms FLIP 过渡，使两侧腾位与自动换行的相册丝滑滑向目标位。
      playFlip(all, firstMap);
    }

    const ctrl = {
      open,
      reset,
      setPeek,
      setExpandAll,
      toggleExpandAll,
      isAllExpanded: () => row.classList.contains('is-all-expanded'),
      hasFolded: () => Boolean(row.querySelector('.album-book.is-folded')),
      getActive: () => active
    };
    rowControllers.set(row, ctrl);

    const rowResize = new ResizeObserver(() => {
      if (!row.isConnected) { rowResize.disconnect(); return; }
      const nextWidth = row.clientWidth;
      if (Math.abs(nextWidth - lastRowWidth) < 2) return;
      lastRowWidth = nextWidth;
      if (row.classList.contains('is-all-expanded')) return;
      reset(false);
      if (packFrame) cancelAnimationFrame(packFrame);
      packFrame = requestAnimationFrame(() => { packFrame = 0; packRow(row); });
    });
    rowResize.observe(row);

    row.addEventListener('pointermove', event => {
      if (event.pointerType === 'touch') return;
      const target = event.target.closest('.album-book');
      setPeek(target);
    });
    row.addEventListener('pointerover', event => {
      if (event.pointerType === 'touch') return;
      const target = event.target.closest('.album-book');
      setPeek(target);
    });
    row.addEventListener('pointerleave', () => {
      setPeek(null);
    });
    row.addEventListener('focusin', event => {
      const book = event.target.closest('.album-book');
      setPeek(book);
    });
    row.addEventListener('focusout', event => {
      if (!row.contains(event.relatedTarget)) setPeek(null);
    });

    const controller = new AbortController();
    window.addEventListener('resize', () => {
      const nextWidth = row.clientWidth;
      if (Math.abs(nextWidth - lastRowWidth) < 2) return;
      lastRowWidth = nextWidth;
      if (row.classList.contains('is-all-expanded')) return;
      reset(false);
    }, { signal: controller.signal });
    return () => {
      if (packFrame) { cancelAnimationFrame(packFrame); packFrame = 0; }
      reset(false);
      rowResize.disconnect();
      controller.abort();
      rowControllers.delete(row);
    };
  }
  const motionCleanups = new WeakMap();
  function applyCoverPalette(cardEl, album, frosted) {
    if (!cardEl.isConnected) return;
    cardEl.style.setProperty('--book-color', frosted.paperColor || '#b5afa1');
    cardEl.style.setProperty('--book-ink', '#1e1f1c');
    if (frosted.none) {
      cardEl.style.setProperty('--book-wash', 'none');
      cardEl.style.setProperty('--spine-wash', 'none');
      cardEl.dataset.coverMode = 'none';
      cardEl.dataset.inkColors = '';
      cardEl.dataset.paletteReady = 'true';
      return;
    }
    const wash = renderFrostedWash(album.id, frosted, album.title);
    cardEl.style.setProperty('--book-wash', `url("${wash.cover}")`);
    cardEl.style.setProperty('--spine-wash', `url("${wash.spine}")`);
    cardEl.dataset.coverMode = frosted.custom ? 'custom' : 'auto';
    cardEl.dataset.inkColors = frosted.colors.map(c => c.join(',')).join(';');
    cardEl.dataset.coverSeed = String(wash.seed);
    cardEl.dataset.paletteReady = 'true';
  }

  function toggleScope(scope) {
    if (!scope) return false;
    const ctrls = [...scope.querySelectorAll('.book-row')]
      .map(r => rowControllers.get(r))
      .filter(ctrl => ctrl && ctrl.hasFolded());
    if (!ctrls.length) return false;
    const allOpen = ctrls.every(ctrl => ctrl.isAllExpanded());
    const next = !allOpen;
    closeAllOpenBooks();
    ctrls.forEach(ctrl => ctrl.setExpandAll(next, true));
    return next;
  }

  const revealCleanups = new WeakMap();
  function enhance(root, albums, photoMap) {
    observers.get(root)?.disconnect();
    motionCleanups.get(root)?.forEach(cleanup=>cleanup());
    revealCleanups.get(root)?.abort();
    motionCleanups.set(root,[...root.querySelectorAll('.book-row')].map(bindShelf).filter(Boolean));
    const albumById = new Map(albums.map(a => [a.id, a]));
    const paintCard = (cardEl, priority = true) => {
      if (!cardEl || cardEl.dataset.paletteReady === 'true') return;
      const album = albumById.get(cardEl.dataset.album);
      if (!album) return;
      const syncHit = resolveCoverPaletteSync(album, photoMap);
      if (syncHit) {
        applyCoverPalette(cardEl, album, syncHit);
        return;
      }
      const imgEl = cardEl.querySelector('.book-window img');
      extractCoverPalette(album, photoMap, { priority, imgEl }).then(frosted => {
        applyCoverPalette(cardEl, album, frosted);
      });
    };
    const revealAbort = new AbortController();
    root.addEventListener('shelf:reveal-covers', event => {
      const targetRow = event.target?.closest?.('.book-row');
      if (!targetRow) return;
      targetRow.querySelectorAll('.album-book').forEach(cardEl => {
        observer.unobserve(cardEl);
        paintCard(cardEl, true);
      });
    }, { signal: revealAbort.signal });
    revealCleanups.set(root, revealAbort);
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        observer.unobserve(entry.target);
        paintCard(entry.target, true);
      });
    }, { rootMargin: '420px' });
    observers.set(root, observer);
    const viewportH = window.innerHeight || 900;
    const cards = [...root.querySelectorAll('.album-book')];
    const rects = cards.map(cardEl => cardEl.getBoundingClientRect());
    cards.forEach((cardEl, idx) => {
      const album = albumById.get(cardEl.dataset.album);
      if (!album) return;
      const r = rects[idx];
      const inInitialView = r.top < viewportH + 420 && r.bottom > -200;
      const syncHit = resolveCoverPaletteSync(album, photoMap);
      if (syncHit) {
        // 无颜色、自定义配色或已命中本地色板缓存的可见书册：首帧立即上色，无需等观察器或网络请求。
        if (syncHit.none || inInitialView) {
          applyCoverPalette(cardEl, album, syncHit);
          return;
        }
      } else if (inInitialView) {
        // 首次冷加载的可见书册：不等 IntersectionObserver 异步回调，立即高优启动单封面取色。
        const imgEl = cardEl.querySelector('.book-window img');
        extractCoverPalette(album, photoMap, { priority: true, imgEl }).then(frosted => {
          applyCoverPalette(cardEl, album, frosted);
        });
        return;
      }
      observer.observe(cardEl);
    });
  }
  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (event.target.closest('[data-delete-home-album], [data-star-home-album], [data-curate-home-album], [data-hide-home-album]')) return;
    // 隐藏快捷功能：点击月份标题展开或收起该月份下所有相册封面；点击「全部相册」大标题展开或收起当前视图全部相册封面。
    const shelfHeadingTitle = event.target.closest('.month-shelf .shelf-heading h3');
    if (shelfHeadingTitle) {
      const row = shelfHeadingTitle.closest('.month-shelf')?.querySelector('.book-row');
      rowControllers.get(row)?.toggleExpandAll();
      return;
    }
    const heroTitle = event.target.closest('.section-title-row.is-albums-hero .section-title');
    if (heroTitle) {
      const scope = heroTitle.closest('.albums-hero-section, .collection-section');
      toggleScope(scope);
      return;
    }
    const book = event.target.closest('.album-book');
    if (!book || book.classList.contains('is-unfolded')) return;
    const row = book.closest('.book-row');
    if (row?.classList.contains('is-all-expanded')) return;
    const ctrl = row && rowControllers.get(row);
    if (!ctrl) return;
    if (!book.classList.contains('is-open')) {
      event.preventDefault();
      ctrl.open(book);
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      closeAllOpenBooks();
      return;
    }
    if (event.key === ' ') {
      const book = event.target.closest?.('.album-book.is-folded');
      const row = book?.closest('.book-row');
      if (book && row && !row.classList.contains('is-all-expanded') && !book.classList.contains('is-open')) {
        const ctrl = rowControllers.get(row);
        if (ctrl) {
          event.preventDefault();
          ctrl.open(book);
        }
      }
    }
  });
  document.addEventListener('pointerdown', event => {
    if (!event.target.closest('.album-book, .month-shelf .shelf-heading h3, .section-title-row.is-albums-hero .section-title')) {
      closeAllOpenBooks();
    }
  });
  window.albumBooks = {
    card,
    shelves,
    curatedShelf,
    sortCurated,
    enhance,
    palette,
    thickness: bookThickness,
    defaultFolded,
    toggleScope,
    maxCurated: MAX_CURATED_ALBUMS,
    presets: COVER_PRESETS,
    renderCoverPreview,
    extractColors: async (album, photoMap) => {
      const info = await extractCoverPalette(album, photoMap);
      return info.colors.map(rgbToHex);
    }
  };
})();
