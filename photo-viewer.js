(() => {
  const dialog=document.querySelector('[data-lightbox]');
  const image=dialog.querySelector('[data-lightbox-image]');
  const meta=dialog.querySelector('[data-photo-metadata]');
  const hist=dialog.querySelector('[data-histogram]');
  const scope=dialog.querySelector('[data-vectorscope]');
  let generation=0;
  let analysisTimer = 0;
  let analysisAfter = 0;
  let currentSource = '';
  const analysisCache = new Map();
  function scheduleAnalysis() {
    clearTimeout(analysisTimer);
    const token = generation;
    analysisTimer = setTimeout(() => {
      if (token !== generation || !dialog.open || !image.complete || !image.naturalWidth) return;
      analyze();
    }, Math.max(0, analysisAfter - performance.now()));
  }
  function metadata(exif={}) {
    const exposure=Number(exif.exposure);
    const values={exposure:exposure>0?(exposure<1?`1/${Math.round(1/exposure)} s`:`${+exposure.toFixed(3)} s`):'--',iso:exif.iso?`ISO ${exif.iso}`:'--',aperture:exif.aperture?`f/${+Number(exif.aperture).toFixed(1)}`:'--',focalLength:exif.focalLength?`${+Number(exif.focalLength).toFixed(1)} mm`:'--',camera:exif.camera||'--',lens:exif.lens||'--'};
    for(const [key,value] of Object.entries(values))meta.querySelector(`[data-exif="${key}"]`).textContent=value;
  }
  function clear() {for(const canvas of [hist,scope])canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);}
  function analyze() {
    clear();if(!image.naturalWidth)return;
    const cached = analysisCache.get(currentSource);
    if (cached) {
      [hist, scope].forEach((canvas, index) => {
        canvas.width = cached[index].width;
        canvas.height = cached[index].height;
        canvas.getContext('2d').drawImage(cached[index], 0, 0);
      });
      analysisCache.delete(currentSource);
      analysisCache.set(currentSource, cached);
      dialog.dataset.analysisReady = 'true';
      return;
    }
    try {
      const sample = document.createElement('canvas');
      sample.width = 512;
      sample.height = Math.max(1, Math.round(512 * image.naturalHeight / image.naturalWidth));
      if (sample.height > 512) {
        sample.width = Math.max(1, Math.round(512 * image.naturalWidth / image.naturalHeight));
        sample.height = 512;
      }
      const ctx = sample.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(image, 0, 0, sample.width, sample.height);
      const pixels = ctx.getImageData(0, 0, sample.width, sample.height).data;
      const bins = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];

      // ---------- 1. 参考 Photoshop / 专业校色仪重构高辨识度色彩矢量圆盘 ----------
      scope.width = 440;
      scope.height = 360;
      const v = scope.getContext('2d');
      const sw = scope.width, sh = scope.height;
      const cx = sw / 2, cy = sh / 2;
      const r = Math.min(sw, sh) * 0.352;

      function point(red, green, blue, scale = 1) {
        const y = 0.299 * red + 0.587 * green + 0.114 * blue;
        return [
          cx + (blue - y) * 0.564 / 128 * r * scale,
          cy - (red - y) * 0.713 / 128 * r * scale
        ];
      }

      // 明晰的 Photoshop 炭灰石墨背景与微抬升圆盘底色（告别沉闷死黑，日/夜两态皆易读）
      v.fillStyle = '#252a33';
      v.fillRect(0, 0, sw, sh);
      const dialBg = v.createRadialGradient(cx, cy, r * 0.06, cx, cy, r * 1.12);
      dialBg.addColorStop(0, '#343c4a');
      dialBg.addColorStop(0.68, '#282e39');
      dialBg.addColorStop(1, '#1e232c');
      v.fillStyle = dialBg;
      v.beginPath();
      v.arc(cx, cy, r * 1.04, 0, Math.PI * 2);
      v.fill();

      // 外圈 360° 精准 BT.601 色相参考环，直观指示各方向对应色域
      v.save();
      const stops = [
        [255, 0, 0], [255, 255, 0], [0, 255, 0],
        [0, 255, 255], [0, 0, 255], [255, 0, 255]
      ];
      const segPerEdge = 24;
      const ringSamples = [];
      for (let e = 0; e < 6; e++) {
        const a = stops[e], b = stops[(e + 1) % 6];
        for (let s = 0; s < segPerEdge; s++) {
          const t = s / segPerEdge;
          const rr = Math.round(a[0] + (b[0] - a[0]) * t);
          const gg = Math.round(a[1] + (b[1] - a[1]) * t);
          const bb = Math.round(a[2] + (b[2] - a[2]) * t);
          const [px, py] = point(rr, gg, bb, 1);
          ringSamples.push({ ang: Math.atan2(py - cy, px - cx), col: `rgb(${rr},${gg},${bb})` });
        }
      }
      v.lineWidth = 3.2;
      v.globalAlpha = 0.62;
      for (let i = 0; i < ringSamples.length; i++) {
        const cur = ringSamples[i];
        const nxt = ringSamples[(i + 1) % ringSamples.length];
        let a0 = cur.ang, a1 = nxt.ang;
        let diff = a1 - a0;
        if (diff > Math.PI) diff -= Math.PI * 2;
        if (diff < -Math.PI) diff += Math.PI * 2;
        v.strokeStyle = cur.col;
        v.beginPath();
        v.arc(cx, cy, r + 2.4, a0, a0 + diff, diff < 0);
        v.stroke();
      }
      v.restore();

      // 高对比刻度圆环（25% / 50% / 75% / 100%）与外圈 10°/30° 刻度线
      v.save();
      for (const [scale, alpha, dash] of [[0.25, 0.24, [4, 4]], [0.5, 0.30, [4, 4]], [0.75, 0.44, []], [1, 0.56, []]]) {
        v.strokeStyle = `rgba(226, 236, 252, ${alpha})`;
        v.lineWidth = scale === 1 ? 1.5 : 1.1;
        v.setLineDash(dash);
        v.beginPath();
        v.arc(cx, cy, r * scale, 0, Math.PI * 2);
        v.stroke();
      }
      v.setLineDash([]);
      for (let deg = 0; deg < 360; deg += 10) {
        const rad = deg * Math.PI / 180;
        const major = deg % 30 === 0;
        const inner = r * (major ? 0.93 : 0.965);
        v.strokeStyle = major ? 'rgba(232, 240, 255, 0.54)' : 'rgba(224, 234, 250, 0.28)';
        v.lineWidth = major ? 1.5 : 1;
        v.beginPath();
        v.moveTo(cx + Math.cos(rad) * inner, cy + Math.sin(rad) * inner);
        v.lineTo(cx + Math.cos(rad) * r, cy + Math.sin(rad) * r);
        v.stroke();
      }
      // 十字基准轴
      v.strokeStyle = 'rgba(226, 236, 252, 0.28)';
      v.lineWidth = 1.1;
      v.beginPath();
      v.moveTo(cx - r, cy); v.lineTo(cx + r, cy);
      v.moveTo(cx, cy - r); v.lineTo(cx, cy + r);
      v.stroke();

      // 6 原色/补色标准色轴定义（R / YL / G / CY / B / MG）
      const targets = [
        ['R', 255, 0, 0, '#ff6464'],
        ['YL', 255, 255, 0, '#ffd84d'],
        ['G', 0, 255, 0, '#4ee87d'],
        ['CY', 0, 255, 255, '#46e6f7'],
        ['B', 0, 0, 255, '#69a8ff'],
        ['MG', 255, 0, 255, '#f278dc']
      ];
      // 从圆心引出的轻柔六色方位辅线，辅助读取偏色方向
      for (const [, red, green, blue, col] of targets) {
        const [tx, ty] = point(red, green, blue, 0.78);
        v.strokeStyle = col;
        v.globalAlpha = 0.16;
        v.lineWidth = 1.1;
        v.beginPath();
        v.moveTo(cx, cy);
        v.lineTo(tx, ty);
        v.stroke();
      }
      v.globalAlpha = 1;

      // 肤色参考线（I-Line，标准 BT.601 约 123° 方向）与正交 Q 线
      const iRad = -123 * Math.PI / 180;
      const qRad = iRad + Math.PI / 2;
      v.strokeStyle = 'rgba(248, 194, 102, 0.78)';
      v.lineWidth = 1.5;
      v.setLineDash([6, 4]);
      v.beginPath();
      v.moveTo(cx, cy);
      v.lineTo(cx + Math.cos(iRad) * r, cy + Math.sin(iRad) * r);
      v.stroke();
      v.strokeStyle = 'rgba(196, 214, 240, 0.22)';
      v.lineWidth = 1;
      v.beginPath();
      v.moveTo(cx - Math.cos(qRad) * r * 0.85, cy - Math.sin(qRad) * r * 0.85);
      v.lineTo(cx + Math.cos(qRad) * r * 0.85, cy + Math.sin(qRad) * r * 0.85);
      v.stroke();
      v.setLineDash([]);
      v.restore();

      const density = new Uint32Array(sw * sh);
      const reds = new Float32Array(sw * sh);
      const greens = new Float32Array(sw * sh);
      const blues = new Float32Array(sw * sh);
      let peak = 1;
      let totalPixels = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] < 128) continue;
        totalPixels++;
        const red = pixels[i], green = pixels[i + 1], blue = pixels[i + 2];
        bins[0][red]++; bins[1][green]++; bins[2][blue]++;
        const luminance = 0.299 * red + 0.587 * green + 0.114 * blue;
        const ux = (blue - luminance) * 0.564 / 128;
        const uy = -(red - luminance) * 0.713 / 128;
        const mag = Math.hypot(ux, uy);
        // 柔和的非线性色度增益：保留准确色相角，把自然照片的中低饱和度色云舒展至盘面黄金可视区
        const gain = mag > 1e-4 ? Math.min(0.975, Math.pow(mag, 0.76) * 1.18) / mag : 1;
        const px = Math.round(cx + ux * gain * r);
        const py = Math.round(cy + uy * gain * r);
        // 3x3 加权核落点，避免高分屏缩小时散点变细发暗，让色彩分布扎实清晰
        for (let oy = -1; oy <= 1; oy++) {
          const ny = py + oy;
          if (ny < 0 || ny >= sh) continue;
          for (let ox = -1; ox <= 1; ox++) {
            const nx = px + ox;
            if (nx < 0 || nx >= sw) continue;
            const w = (ox === 0 && oy === 0) ? 4 : (ox === 0 || oy === 0 ? 2 : 1);
            const index = ny * sw + nx;
            const nextCount = (density[index] += w);
            if (nextCount > peak) peak = nextCount;
            reds[index] += red * w;
            greens[index] += green * w;
            blues[index] += blue * w;
          }
        }
      }

      const layer = v.createImageData(sw, sh);
      const logPeak = Math.log1p(peak);
      for (let i = 0; i < density.length; i++) {
        const count = density[i];
        if (!count) continue;
        const red = reds[i] / count, green = greens[i] / count, blue = blues[i] / count;
        const low = Math.min(red, green, blue), range = Math.max(red, green, blue) - low;
        const norm = Math.log1p(count) / logPeak;
        const strength = 0.36 + 0.64 * Math.pow(norm, 0.42);
        const hot = Math.pow(norm, 1.55) * 66;
        if (range < 7) {
          const neutralAlpha = 0.28 + 0.56 * Math.pow(norm, 0.65);
          layer.data[i * 4] = Math.min(255, 206 + hot * 0.55);
          layer.data[i * 4 + 1] = Math.min(255, 214 + hot * 0.55);
          layer.data[i * 4 + 2] = Math.min(255, 226 + hot * 0.55);
          layer.data[i * 4 + 3] = Math.round(255 * neutralAlpha);
          continue;
        } else {
          layer.data[i * 4] = Math.min(255, 70 + (red - low) / range * 185 + hot * 0.45);
          layer.data[i * 4 + 1] = Math.min(255, 70 + (green - low) / range * 185 + hot * 0.45);
          layer.data[i * 4 + 2] = Math.min(255, 70 + (blue - low) / range * 185 + hot * 0.45);
        }
        layer.data[i * 4 + 3] = Math.round(255 * strength);
      }

      // 矢量光迹（荧光辉光外晕 + 锐利高饱和核心分布）
      const trace = document.createElement('canvas');
      trace.width = sw; trace.height = sh;
      trace.getContext('2d').putImageData(layer, 0, 0);
      v.save();
      v.filter = 'blur(2.4px)';
      v.globalAlpha = 0.66;
      v.drawImage(trace, 0, 0);
      v.restore();
      v.drawImage(trace, 0, 0);

      // 肤色线标签绘于光迹顶层，避免暖色调散点覆盖文字
      v.save();
      const skinX = cx + Math.cos(iRad) * (r * 0.78) - Math.cos(qRad) * 22;
      const skinY = cy + Math.sin(iRad) * (r * 0.78) - Math.sin(qRad) * 22;
      v.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
      v.textAlign = 'center';
      v.textBaseline = 'middle';
      v.lineWidth = 4;
      v.strokeStyle = 'rgba(24, 29, 38, 0.94)';
      v.strokeText('SKIN', skinX, skinY);
      v.fillStyle = '#f9ca72';
      v.fillText('SKIN', skinX, skinY);
      v.restore();

      // 6 原色/补色醒目标靶框与外圈胶囊铭牌（R / YL / G / CY / B / MG）
      const drawPill = (px, py, pw, ph, rad) => {
        const x0 = px - pw / 2, y0 = py - ph / 2;
        v.beginPath();
        v.moveTo(x0 + rad, y0);
        v.lineTo(x0 + pw - rad, y0);
        v.arcTo(x0 + pw, y0, x0 + pw, y0 + rad, rad);
        v.lineTo(x0 + pw, y0 + ph - rad);
        v.arcTo(x0 + pw, y0 + ph, x0 + pw - rad, y0 + ph, rad);
        v.lineTo(x0 + rad, y0 + ph);
        v.arcTo(x0, y0 + ph, x0, y0 + ph - rad, rad);
        v.lineTo(x0, y0 + rad);
        v.arcTo(x0, y0, x0 + rad, y0, rad);
        v.closePath();
      };
      v.font = '800 17px -apple-system, BlinkMacSystemFont, "Segoe UI", ui-monospace, sans-serif';
      v.textAlign = 'center';
      v.textBaseline = 'middle';
      for (const [label, red, green, blue, col] of targets) {
        const [x, y] = point(red, green, blue, 0.78);
        // 内框与容差四角括弧（高辨识度加粗）
        v.strokeStyle = col;
        v.globalAlpha = 0.92;
        v.lineWidth = 1.9;
        v.strokeRect(x - 4.5, y - 4.5, 9, 9);
        const b = 11, k = 4.2;
        v.beginPath();
        v.moveTo(x - b, y - b + k); v.lineTo(x - b, y - b); v.lineTo(x - b + k, y - b);
        v.moveTo(x + b - k, y - b); v.lineTo(x + b, y - b); v.lineTo(x + b, y - b + k);
        v.moveTo(x - b, y + b - k); v.lineTo(x - b, y + b); v.lineTo(x - b + k, y + b);
        v.moveTo(x + b - k, y + b); v.lineTo(x + b, y + b); v.lineTo(x + b, y + b - k);
        v.stroke();
        // 按胶囊宽高自适应径向外推，使六色铭牌与外色相环四周留白均匀
        const dx = x - cx, dy = y - cy;
        const dist = Math.hypot(dx, dy) || 1;
        const ux = dx / dist, uy = dy / dist;
        const pw = label.length > 1 ? 42 : 31;
        const ph = 25;
        const radialHalf = Math.hypot(ux * (pw / 2), uy * (ph / 2));
        const lx = cx + ux * (r + 11 + radialHalf);
        const ly = cy + uy * (r + 11 + radialHalf);
        v.globalAlpha = 0.96;
        drawPill(lx, ly, pw, ph, 12.5);
        v.fillStyle = '#1b2029';
        v.fill();
        v.lineWidth = 1.8;
        v.strokeStyle = col;
        v.stroke();
        v.globalAlpha = 1;
        v.fillStyle = col;
        v.fillText(label, lx, ly + 0.5);
      }
      v.globalAlpha = 1;
      // 面板细框
      v.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      v.lineWidth = 1;
      v.strokeRect(0.5, 0.5, sw - 1, sh - 1);

      // ---------- 2. 参考 Adobe Photoshop「颜色」直方图重构 RGB 直方图 ----------
      hist.width = 512;
      hist.height = 208;
      const c = hist.getContext('2d');
      const hw = hist.width, hh = hist.height;
      const rampH = 10;
      const plotTop = 10;
      const plotBottom = hh - rampH - 4;
      const plotH = plotBottom - plotTop;

      // Photoshop 炭灰石墨背景与清晰四分阶参考网格
      const histBg = c.createLinearGradient(0, 0, 0, hh);
      histBg.addColorStop(0, '#262b35');
      histBg.addColorStop(1, '#1e232c');
      c.fillStyle = histBg;
      c.fillRect(0, 0, hw, hh);
      c.strokeStyle = 'rgba(230, 238, 252, 0.15)';
      c.lineWidth = 1;
      for (const frac of [0.25, 0.5, 0.75]) {
        const gx = Math.round(hw * frac) + 0.5;
        c.beginPath(); c.moveTo(gx, plotTop); c.lineTo(gx, plotBottom); c.stroke();
      }
      c.strokeStyle = 'rgba(230, 238, 252, 0.09)';
      for (const frac of [0.25, 0.5, 0.75]) {
        const gy = Math.round(plotTop + plotH * frac) + 0.5;
        c.beginPath(); c.moveTo(0, gy); c.lineTo(hw, gy); c.stroke();
      }

      // 3 点柔滑滤波 + 98.5% 分位自适配峰值（避免 0/255 极端过曝死黑单柱压扁中间调曲线）
      const smooth = bins.map(arr => {
        const out = new Float32Array(256);
        for (let i = 0; i < 256; i++) {
          const prev = arr[i > 0 ? i - 1 : 0];
          const next = arr[i < 255 ? i + 1 : 255];
          out[i] = prev * 0.22 + arr[i] * 0.56 + next * 0.22;
        }
        return out;
      });
      const interior = [];
      for (let ch = 0; ch < 3; ch++) {
        for (let i = 2; i < 254; i++) if (smooth[ch][i] > 0) interior.push(smooth[ch][i]);
      }
      interior.sort((a, b) => a - b);
      const refPeak = Math.max(
        interior.length ? interior[Math.min(interior.length - 1, Math.floor(interior.length * 0.985))] : 1,
        1
      );
      const scaleVal = val => Math.min(1, Math.pow(val / refPeak, 0.72));

      // PS 经典「颜色」通道加色重叠渲染：
      // 三通道重叠 = 银灰中性调；R+G = 黄；G+B = 青；R+B = 品红；单通道 = 红/绿/蓝
      const PAIR_COLOR = {
        '01': '#efc846',
        '12': '#38c7db',
        '02': '#da66b8'
      };
      const SINGLE_COLOR = ['#eb4d4d', '#3bc462', '#3f86f7'];
      const heights = [new Float32Array(256), new Float32Array(256), new Float32Array(256)];
      const colW = hw / 256;

      for (let i = 0; i < 256; i++) {
        const hr = scaleVal(smooth[0][i]) * plotH;
        const hg = scaleVal(smooth[1][i]) * plotH;
        const hb = scaleVal(smooth[2][i]) * plotH;
        heights[0][i] = hr; heights[1][i] = hg; heights[2][i] = hb;
        const items = [
          { ch: 0, h: hr },
          { ch: 1, h: hg },
          { ch: 2, h: hb }
        ].sort((a, b) => a.h - b.h);
        const x = i * colW;
        const bw = Math.ceil(colW);
        // 1) 三通道重叠区（中性灰白）
        if (items[0].h > 0.5) {
          c.fillStyle = 'rgba(208, 214, 224, 0.84)';
          c.fillRect(x, plotBottom - items[0].h, bw, items[0].h);
        }
        // 2) 双通道重叠区（黄 / 青 / 品红）
        if (items[1].h - items[0].h > 0.4) {
          const a = Math.min(items[1].ch, items[2].ch);
          const b = Math.max(items[1].ch, items[2].ch);
          c.fillStyle = PAIR_COLOR[`${a}${b}`];
          c.fillRect(x, plotBottom - items[1].h, bw, items[1].h - items[0].h);
        }
        // 3) 单通道高出区（红 / 绿 / 蓝）
        if (items[2].h - items[1].h > 0.4) {
          c.fillStyle = SINGLE_COLOR[items[2].ch];
          c.fillRect(x, plotBottom - items[2].h, bw, items[2].h - items[1].h);
        }
      }

      // 细锐的三通道顶缘描边，提升 Photoshop 质感与曲线轮廓清晰度
      const strokeColors = ['rgba(255, 112, 112, 0.85)', 'rgba(98, 226, 134, 0.85)', 'rgba(104, 168, 255, 0.88)'];
      for (let ch = 0; ch < 3; ch++) {
        c.beginPath();
        for (let i = 0; i < 256; i++) {
          const px = (i + 0.5) * colW;
          const py = plotBottom - heights[ch][i];
          if (i === 0) c.moveTo(px, py);
          else c.lineTo(px, py);
        }
        c.strokeStyle = strokeColors[ch];
        c.lineWidth = 1.15;
        c.stroke();
      }

      // 暗部/高光溢出微指示点（类似 Lightroom / PS 剪裁告警）
      const clipThreshold = Math.max(12, totalPixels * 0.012);
      const shadowClip = bins[0][0] > clipThreshold || bins[1][0] > clipThreshold || bins[2][0] > clipThreshold;
      const hiClip = bins[0][255] > clipThreshold || bins[1][255] > clipThreshold || bins[2][255] > clipThreshold;
      if (shadowClip) {
        c.fillStyle = '#7da9ff';
        c.beginPath(); c.moveTo(4, 4); c.lineTo(10, 4); c.lineTo(4, 10); c.closePath(); c.fill();
      }
      if (hiClip) {
        c.fillStyle = '#ff6b6b';
        c.beginPath(); c.moveTo(hw - 4, 4); c.lineTo(hw - 10, 4); c.lineTo(hw - 4, 10); c.closePath(); c.fill();
      }

      // 底部 PS 阶调渐变条（0 黑 → 255 白）
      const rampGrad = c.createLinearGradient(0, 0, hw, 0);
      rampGrad.addColorStop(0, '#080a0d');
      rampGrad.addColorStop(0.5, '#7e848e');
      rampGrad.addColorStop(1, '#f4f6fa');
      c.fillStyle = rampGrad;
      c.fillRect(0, hh - rampH, hw, rampH);
      c.fillStyle = 'rgba(255, 255, 255, 0.14)';
      c.fillRect(0, plotBottom, hw, 1);
      c.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      c.lineWidth = 1;
      c.strokeRect(0.5, 0.5, hw - 1, hh - 1);

      dialog.dataset.analysisReady = 'true';
      analysisCache.set(currentSource, [hist, scope].map(canvas => {
        const copy = document.createElement('canvas');
        copy.width = canvas.width; copy.height = canvas.height;
        copy.getContext('2d').drawImage(canvas, 0, 0);
        return copy;
      }));
      // Limit retained chart pixels to roughly 12 MB, even for large photo libraries.
      if (analysisCache.size > 16) analysisCache.delete(analysisCache.keys().next().value);
    } catch {dialog.dataset.analysisReady='unavailable';}
  }
  image.addEventListener('load',scheduleAnalysis);
  image.addEventListener('error',()=>{clear();dialog.dataset.analysisReady='unavailable';});
  dialog.addEventListener('close', () => { generation++; clearTimeout(analysisTimer); });
  window.photoViewer = {
    show(photo, delay = 0) {
      const token = ++generation;
      clearTimeout(analysisTimer);
      currentSource = photo.src;
      analysisAfter = performance.now() + delay;
      metadata(); clear(); dialog.dataset.analysisReady = 'loading';
      window.photoExif.read(photo).then(exif => { if (token === generation && dialog.open) metadata(exif); });
      if (image.complete && image.naturalWidth) scheduleAnalysis();
    }
  };
})();
