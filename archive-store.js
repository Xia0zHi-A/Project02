(() => {
  'use strict';
  const archive = window.ARCHIVE;
  const defaultAbout = archive.about;
  archive.collections = [
    { id: 'city', title: '胶片film' }, { id: 'away', title: '胶片模拟' },
    { id: 'quiet', title: '暂未分类' }
  ];
  // 线上编辑接口：读取公开，写入需要一个口令。
  const API = '/api/archive';
  const UPLOAD_API = '/api/upload';
  const TOKEN_KEY = 'xiaozhi-token';
  const PULL_TIMEOUT = 900;
  const SRC = /^(assets\/photos\/|uploads\/|data:image\/(jpeg|png|webp);base64,)/;
  const DATA_IMG = /^data:image\/(jpeg|png|webp);base64,/;
  const uploadedCache = new Map();
  let preferBinaryUpload = true;
  let database;
  const store = window.archiveStore = {
    error: '',
    online: false,    // 本次会话成功读过或写过线上快照
    apiAvailable: undefined,  // undefined 未知 / true 有接口 / false 纯静态部署
    uid(prefix) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      return prefix + '-' + Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    },
    snapshot: () => structuredClone({
      version: 1,
      albums: archive.albums,
      photos: archive.photos,
      collections: archive.collections,
      about: archive.about,
      ...(archive.gallery ? { gallery: archive.gallery } : {})
    }),
    async commit(value, { onProgress = null, onUploaded = null } = {}) {
      validate(value);
      const saved = await push(value, onProgress, onUploaded);
      store.online = Boolean(saved);
      if (saved) {
        validate(saved);
        apply(structuredClone(saved));
        try { await write(structuredClone(saved)); }
        catch { store.error = '线上已保存，本机缓存写入失败。'; }
      } else {
        if (!database) throw Error('本机存储不可用，无法保存。');
        onProgress?.('正在保存到本机…', { phase: 'save', done: 0, total: 1, percent: 85, note: '' });
        await write(value);
        apply(structuredClone(value));
        onProgress?.('保存完成', { phase: 'done', done: 1, total: 1, percent: 100, note: '' });
      }
    }
  };

  function readToken() {
    try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
  }
  function keepToken(value) {
    try { localStorage.setItem(TOKEN_KEY, value); } catch { /* 隐私模式忽略 */ }
  }
  function dropToken() {
    try { localStorage.removeItem(TOKEN_KEY); } catch { /* 忽略 */ }
  }

  // 口令输入框：首次保存或口令失效时弹一次，存进本浏览器后不再打扰。
  function askToken() {
    const gate = document.querySelector('[data-save-gate]');
    const input = gate && gate.querySelector('[data-save-token]');
    if (!gate || !input || typeof gate.showModal !== 'function') {
      const manual = window.prompt('编辑口令');
      return Promise.resolve(manual ? manual.trim() : '');
    }
    return new Promise(resolve => {
      const settle = () => {
        gate.removeEventListener('close', settle);
        const value = gate.returnValue === 'ok' ? input.value.trim() : '';
        input.value = '';
        resolve(value);
      };
      input.value = '';
      gate.addEventListener('close', settle);
      gate.showModal();
      input.focus();
    });
  }

  async function pull() {
    if (location.protocol === 'file:') { store.apiAvailable = false; return null; }
    const request = fetch(API, { headers: { Accept: 'application/json' }, cache: 'no-store' })
      .then(response => {
        // 404 说明这是纯静态部署，没有编辑接口：保持本机编辑，不打扰用户
        if (response.status === 404 || response.status === 405) store.apiAvailable = false;
        else if (response.status === 200 || response.status === 204) store.apiAvailable = true;
        return response.status === 200 ? response.json() : null;
      })
      .catch(() => null);
    const timeout = new Promise(resolve => setTimeout(() => resolve(null), PULL_TIMEOUT));
    const early = await Promise.race([request, timeout]);
    if (early) return early;
    // 首屏已经用本机存档顶上了：线上快照迟到时补一次渲染，游客不会一直看到旧内容。
    request.then(snapshot => {
      if (!snapshot) return;
      try {
        validate(snapshot);
        apply(structuredClone(snapshot));
        store.online = true;
        window.archiveUI?.refresh?.();
      } catch { /* 线上数据有问题时保持本机显示 */ }
    });
    return null;
  }

  // 保存前先确认接口是否存在，避免纯静态部署下白弹一次口令框
  async function reachable() {
    if (store.apiAvailable !== undefined) return store.apiAvailable;
    if (location.protocol === 'file:') { store.apiAvailable = false; return false; }
    let response;
    try { response = await fetch('/api/health', { cache: 'no-store' }); }
    catch { throw Error('连不上保存接口'); }
    if (response.status === 404 || response.status === 405) store.apiAvailable = false;
    else if (response.ok) store.apiAvailable = true;
    else throw Error('保存接口暂不可用（HTTP ' + response.status + '）');
    return store.apiAvailable;
  }

  const UPLOAD_TIMEOUT = 45000;
  const RETRY_DELAYS = [1000, 2500, 5000];
  const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

  function dataUrlToBlob(src) {
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(src);
    if (!match) return null;
    const raw = atob(match[2]);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return { mime: match[1], blob: new Blob([bytes], { type: match[1] }), size: bytes.length };
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '';
    if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + ' MB';
    return Math.max(1, Math.round(bytes / 1024)) + ' KB';
  }

  function sendUploadRequest({ url, token, contentType, body, timeoutMs, onByteProgress }) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url, true);
      xhr.timeout = timeoutMs;
      xhr.setRequestHeader('Content-Type', contentType);
      xhr.setRequestHeader('Authorization', 'Bearer ' + token);
      xhr.upload.onprogress = event => {
        if (event.lengthComputable && event.total > 0) {
          onByteProgress?.(Math.min(1, event.loaded / event.total), event.loaded, event.total);
        }
      };
      xhr.onload = () => {
        let json = null;
        try { json = JSON.parse(xhr.responseText); } catch { /* 非 JSON 响应 */ }
        resolve({ status: xhr.status, json });
      };
      xhr.onerror = () => reject(Object.assign(Error('连不上保存接口'), { retryable: true }));
      xhr.ontimeout = () => reject(Object.assign(Error('上传超时'), { retryable: true }));
      xhr.onabort = () => reject(Object.assign(Error('上传已取消'), { retryable: false }));
      xhr.send(body);
    });
  }

  async function uploadSingle(src, token, { onByteProgress = null, onRetry = null } = {}) {
    const cached = uploadedCache.get(src);
    if (cached) {
      onByteProgress?.(1);
      return { src: cached, cached: true };
    }
    const decoded = dataUrlToBlob(src);
    const maxRetries = RETRY_DELAYS.length;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const useBinary = Boolean(preferBinaryUpload && decoded);
      let res;
      try {
        res = await sendUploadRequest({
          url: UPLOAD_API,
          token,
          contentType: useBinary ? decoded.mime : 'application/json',
          body: useBinary ? decoded.blob : JSON.stringify({ src }),
          timeoutMs: UPLOAD_TIMEOUT,
          onByteProgress
        });
      } catch (err) {
        if (err && err.retryable && attempt < maxRetries) {
          const waitMs = RETRY_DELAYS[attempt];
          onRetry?.(attempt + 1, maxRetries, err.message);
          await new Promise(resolve => setTimeout(resolve, waitMs));
          continue;
        }
        throw Error((err && err.message) || '连不上保存接口');
      }
      // 兼容旧版仅支持 JSON 的 api.cjs：收到 400 时自动切回 JSON 立刻重传，不计入重试次数
      if (useBinary && res.status === 400) {
        preferBinaryUpload = false;
        attempt--;
        continue;
      }
      if (res.status === 404 || res.status === 405) return { unsupported: true };
      if (res.status === 401) return { unauthorized: true };
      if (RETRYABLE_STATUS.has(res.status) && attempt < maxRetries) {
        const waitMs = RETRY_DELAYS[attempt];
        onRetry?.(attempt + 1, maxRetries, 'HTTP ' + res.status);
        await new Promise(resolve => setTimeout(resolve, waitMs));
        continue;
      }
      if (res.status < 200 || res.status >= 300) {
        throw Error((res.json && res.json.error) || '图片上传失败（HTTP ' + res.status + '）');
      }
      if (!res.json || typeof res.json.src !== 'string') throw Error('图片上传响应无效');
      if (uploadedCache.size >= 1000) uploadedCache.clear();
      uploadedCache.set(src, res.json.src);
      onByteProgress?.(1);
      return { src: res.json.src };
    }
    throw Error('连不上保存接口');
  }

  // 批量新增照片时逐张顺序上传换取 uploads/ 短地址：避免低带宽服务器并发拥塞、支持字节级进度与断点续传。
  async function offloadImages(payload, token, onProgress, onUploaded) {
    const targets = [];
    for (const photo of payload.photos) {
      if (DATA_IMG.test(photo.src)) {
        const approxBytes = Math.round((photo.src.length - photo.src.indexOf(',') - 1) * 0.75);
        targets.push({
          label: photo.title || photo.alt || '照片',
          sizeText: formatBytes(approxBytes),
          get: () => photo.src,
          set: url => { photo.src = url; }
        });
      }
    }
    if (payload.about && Array.isArray(payload.about.images)) {
      payload.about.images.forEach((item, idx) => {
        if (item && typeof item.src === 'string' && DATA_IMG.test(item.src)) {
          const approxBytes = Math.round((item.src.length - item.src.indexOf(',') - 1) * 0.75);
          targets.push({
            label: `关于页配图 ${idx + 1}`,
            sizeText: formatBytes(approxBytes),
            get: () => item.src,
            set: url => {
              item.src = url;
              if (idx === 0) payload.about.image = url;
            }
          });
        }
      });
    }
    if (payload.about && typeof payload.about.image === 'string' && DATA_IMG.test(payload.about.image)) {
      const sameAsFirst = Array.isArray(payload.about.images) && payload.about.images[0]?.src === payload.about.image;
      if (!sameAsFirst) {
        const approxBytes = Math.round((payload.about.image.length - payload.about.image.indexOf(',') - 1) * 0.75);
        targets.push({
          label: '关于页配图',
          sizeText: formatBytes(approxBytes),
          get: () => payload.about.image,
          set: url => { payload.about.image = url; }
        });
      }
    }
    if (!targets.length) return { ok: true, total: 0 };
    const total = targets.length;
    let done = 0;
    const report = (fraction = 0, note = '', retrying = false) => {
      const percent = Math.min(92, Math.max(0, Math.round(((done + fraction) / total) * 92)));
      onProgress?.(`正在上传图片 ${done}/${total}…`, { phase: 'upload', done, total, current: Math.min(total, done + 1), percent, note, retrying });
    };
    report(0, targets[0].sizeText ? `${targets[0].label} · ${targets[0].sizeText}` : targets[0].label);
    for (let i = 0; i < total; i++) {
      const target = targets[i];
      const oldSrc = target.get();
      const infoLabel = target.sizeText ? `${target.label} · ${target.sizeText}` : target.label;
      let res;
      try {
        res = await uploadSingle(oldSrc, token, {
          onByteProgress: fraction => report(fraction, infoLabel, false),
          onRetry: (retryNum, maxRetries, reason) => report(0, `${target.label} ${reason}，正在第 ${retryNum}/${maxRetries} 次重试…`, true)
        });
      } catch (err) {
        const reason = (err && err.message) || '网络异常';
        if (done > 0) {
          throw Error(`第 ${i + 1}/${total} 张上传失败（${reason}），前 ${done} 张已上传成功，点击「保存修改」可继续上传剩余 ${total - done} 张。`);
        }
        throw Error(total > 1 ? `第 1/${total} 张上传失败（${reason}）` : reason);
      }
      if (res.unauthorized) return { unauthorized: true };
      if (res.unsupported) return { ok: true, total }; // 旧版服务端未提供 /api/upload 时回退原内联提交
      target.set(res.src);
      onUploaded?.(oldSrc, res.src);
      done++;
      report(0, done < total ? `${targets[done].label}${targets[done].sizeText ? ' · ' + targets[done].sizeText : ''}` : '图片上传完成');
    }
    return { ok: true, total };
  }

  async function push(value, onProgress, onUploaded) {
    if (!(await reachable())) return null;  // 没接口：只存本机
    let token = readToken();
    let prompted = false;   // 本次是否已经问过用户：问过就别再问第二遍
    if (!token) { token = await askToken(); prompted = true; }
    if (!token) throw Error('需要编辑口令才能保存到线上');
    keepToken(token);
    const payload = structuredClone(value);
    for (let attempt = 0; attempt < 2; attempt++) {
      const uploaded = await offloadImages(payload, token, onProgress, onUploaded);
      if (uploaded.unauthorized) {
        dropToken();
        if (!prompted && attempt === 0) {
          const retry = await askToken();
          if (retry) { token = retry; prompted = true; keepToken(retry); continue; }
        }
        throw Error('编辑口令不正确');
      }
      onProgress?.('正在保存相册…', { phase: 'save', done: uploaded.total || 0, total: uploaded.total || 0, percent: uploaded.total ? 96 : 60, note: '正在写入线上档案…' });
      let response;
      const bodyText = JSON.stringify(payload);
      for (let putRetry = 0; putRetry < 3; putRetry++) {
        try {
          response = await fetch(API, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
            body: bodyText
          });
        } catch {
          if (putRetry < 2) {
            onProgress?.('正在保存相册…', { phase: 'save', done: uploaded.total || 0, total: uploaded.total || 0, percent: 96, note: `保存请求波动，正在第 ${putRetry + 1}/2 次重试…`, retrying: true });
            await new Promise(resolve => setTimeout(resolve, 1200 * (putRetry + 1)));
            continue;
          }
          throw Error('连不上保存接口');
        }
        if (RETRYABLE_STATUS.has(response.status) && putRetry < 2) {
          onProgress?.('正在保存相册…', { phase: 'save', done: uploaded.total || 0, total: uploaded.total || 0, percent: 96, note: `服务器繁忙（HTTP ${response.status}），正在第 ${putRetry + 1}/2 次重试…`, retrying: true });
          await new Promise(resolve => setTimeout(resolve, 1200 * (putRetry + 1)));
          continue;
        }
        break;
      }
      if (response.status === 401) {
        dropToken();
        // 只有"浏览器里存的旧口令失效"这种被动情况才自动补问一次
        if (!prompted && attempt === 0) {
          const retry = await askToken();
          if (retry) { token = retry; prompted = true; keepToken(retry); continue; }
        }
        throw Error('编辑口令不正确');
      }
      if (response.status === 413) {
        throw Error('单次提交体积超过服务器上限，请更新服务端 api.cjs 或分批保存。');
      }
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw Error((body && body.error) || '保存失败（HTTP ' + response.status + '）');
      }
      const saved = await response.json();
      uploadedCache.clear();
      onProgress?.('保存完成', { phase: 'done', done: uploaded.total || 0, total: uploaded.total || 0, percent: 100, note: '' });
      return saved;
    }
    throw Error('编辑口令不正确');
  }

  // 本机缓存：纯静态部署下作为主存储；在线部署下用于首屏加速，写入失败不阻断线上保存。
  async function write(value) {
    if (!database) return false;
    await new Promise((resolve, reject) => {
      const transaction = database.transaction('archive', 'readwrite');
      transaction.objectStore('archive').put(value, 'current');
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || Error('保存失败，请检查可用存储空间。'));
      transaction.onabort = () => reject(transaction.error || Error('保存中断，修改尚未生效。'));
    });
    return true;
  }
  function read() {
    return new Promise(resolve => {
      if (!database) return resolve(null);
      const request = database.transaction('archive').objectStore('archive').get('current');
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => resolve(null);
    });
  }

  function validate(value) {
    if (value.version !== 1 || !Array.isArray(value.collections) || !Array.isArray(value.albums) || !Array.isArray(value.photos)) throw Error('编辑数据格式不正确');
    const categories = new Set();
    if (value.about !== undefined) {
      if (!value.about || Object.keys(defaultAbout).some(key => typeof value.about[key] !== 'string')
        || !SRC.test(value.about.image)) throw Error('关于页数据无效');
      if (value.about.images !== undefined) {
        if (!Array.isArray(value.about.images) || value.about.images.length < 1 || value.about.images.length > 3) throw Error('关于页配图数量无效');
        for (const item of value.about.images) {
          if (!item || typeof item !== 'object' || typeof item.src !== 'string' || !SRC.test(item.src)) throw Error('关于页配图数据无效');
          if (item.alt !== undefined && typeof item.alt !== 'string') throw Error('关于页配图描述无效');
        }
      }
      if (value.about.blocks !== undefined) {
        const positions = ['before-heading', 'after-body', 'after-gallery', 'after-signature'];
        const aligns = ['left', 'center', 'right'];
        if (!Array.isArray(value.about.blocks) || value.about.blocks.length > 20) throw Error('关于页文本框数量无效');
        for (const block of value.about.blocks) {
          if (!block || typeof block !== 'object' || Array.isArray(block) || !block.id || typeof block.id !== 'string') throw Error('关于页文本框数据无效');
          if (block.title !== undefined && typeof block.title !== 'string') throw Error('关于页文本框标题无效');
          if (typeof block.text !== 'string') throw Error('关于页文本框内容无效');
          if (!positions.includes(block.position)) throw Error('关于页文本框位置无效');
          if (block.align !== undefined && !aligns.includes(block.align)) throw Error('关于页文本框对齐方式无效');
        }
      }
    }
    for (const item of value.collections) {
      if (!item.id || item.id === 'all' || categories.has(item.id) || typeof item.title !== 'string' || !item.title.trim()) throw Error('分类数据无效');
      categories.add(item.id);
    }
    if (!categories.size) throw Error('至少保留一个分类');
    const photos = new Set();
    for (const photo of value.photos) {
      if (!photo.id || photos.has(photo.id) || typeof photo.src !== 'string' || !SRC.test(photo.src)) throw Error('图片数据无效');
      if (photo.exif !== undefined) {
        if (!photo.exif || typeof photo.exif !== 'object' || Array.isArray(photo.exif)) throw Error('EXIF 数据无效');
        for (const key of ['exposure', 'iso', 'aperture', 'focalLength']) {
          if (photo.exif[key] !== undefined && (typeof photo.exif[key] !== 'number' || !Number.isFinite(photo.exif[key]) || photo.exif[key] <= 0)) throw Error('EXIF 数值无效');
        }
        for (const key of ['camera', 'lens']) {
          if (photo.exif[key] !== undefined && typeof photo.exif[key] !== 'string') throw Error('EXIF 器材信息无效');
        }
        if (photo.exif.date !== undefined && (typeof photo.exif.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(photo.exif.date))) throw Error('EXIF 日期格式无效');
      }
      photos.add(photo.id);
    }
    const albums = new Set();
    for (const album of value.albums) {
      if (!album.id || albums.has(album.id) || typeof album.title !== 'string' || !album.title.trim() || !categories.has(album.collection) || !Array.isArray(album.photos) || album.photos.some(id => !photos.has(id))) throw Error('相册数据无效');
      if (album.date) {
        const date = new Date(`${album.date}T12:00:00`);
        const iso = `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(album.date) || iso !== album.date || date.getFullYear() < 1900 || date.getFullYear() > 2200 || album.month !== date.getMonth() + 1) throw Error('日期无效');
      }
      if (album.tags && (!Array.isArray(album.tags) || album.tags.some(tag => typeof tag !== 'string'))) throw Error('关键词无效');
      if (album.film !== undefined && (typeof album.film !== 'object' || album.film === null || !['color', 'bw', 'slide', 'cine'].includes(album.film.type) || !Number.isInteger(album.film.iso) || album.film.iso < 1 || album.film.iso > 6400 || (album.film.color !== undefined && (typeof album.film.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(album.film.color))) || (album.film.band !== undefined && (typeof album.film.band !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(album.film.band))))) throw Error('胶片暗盒设置无效');
      if (album.coverStyle !== undefined) {
        if (!album.coverStyle || typeof album.coverStyle !== 'object' || Array.isArray(album.coverStyle)) throw Error('封面配色设置无效');
        if (album.coverStyle.none !== undefined && typeof album.coverStyle.none !== 'boolean') throw Error('封面无颜色设置无效');
        if (album.coverStyle.colors !== undefined && (!Array.isArray(album.coverStyle.colors) || album.coverStyle.colors.length < 1 || album.coverStyle.colors.length > 3 || album.coverStyle.colors.some(c => typeof c !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(c)))) throw Error('封面配色颜色无效');
        if (album.coverStyle.seed !== undefined && (!Number.isInteger(album.coverStyle.seed) || album.coverStyle.seed < 1 || album.coverStyle.seed > 2147483647)) throw Error('封面随机分布参数无效');
      }
      if (album.cover !== undefined && album.cover !== null && typeof album.cover !== 'string') throw Error('封面设置无效');
      if (album.folded !== undefined && typeof album.folded !== 'boolean') throw Error('主页折叠设置无效');
      if (album.starred !== undefined && typeof album.starred !== 'boolean') throw Error('相册星标设置无效');
      if (album.curated !== undefined && typeof album.curated !== 'boolean') throw Error('精选相册设置无效');
      if (album.curatedOrder !== undefined && (!Number.isInteger(album.curatedOrder) || album.curatedOrder < 0 || album.curatedOrder > 99)) throw Error('精选相册排序无效');
      if (album.hidden !== undefined && typeof album.hidden !== 'boolean') throw Error('相册隐藏设置无效');
      if (album.defaultView !== undefined && album.defaultView !== 'sheet' && album.defaultView !== 'corridor') throw Error('相册默认展示形式无效');
      if (album.artBook !== undefined) {
        if (!album.artBook || typeof album.artBook !== 'object' || Array.isArray(album.artBook)) throw Error('艺术相册数据无效');
        if (album.artBook.mode === 'corridor') {
          if (typeof album.artBook.length !== 'number' || !Number.isFinite(album.artBook.length) || album.artBook.length < 1.5 || album.artBook.length > 24) throw Error('艺术走廊长度无效');
          if (album.artBook.bg !== undefined && (typeof album.artBook.bg !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(album.artBook.bg))) throw Error('艺术走廊背景色无效');
          if (album.artBook.bgZones !== undefined) {
            if (!Array.isArray(album.artBook.bgZones) || album.artBook.bgZones.length > 24) throw Error('艺术走廊展区数量无效');
            for (const zone of album.artBook.bgZones) {
              if (!zone || typeof zone !== 'object' || Array.isArray(zone) || !zone.id || typeof zone.id !== 'string') throw Error('艺术走廊展区数据无效');
              if (typeof zone.x !== 'number' || !Number.isFinite(zone.x) || zone.x < -20 || zone.x > 2500) throw Error('艺术走廊展区位置无效');
              if (typeof zone.w !== 'number' || !Number.isFinite(zone.w) || zone.w < 2 || zone.w > 2500) throw Error('艺术走廊展区宽度无效');
              if (typeof zone.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(zone.color)) throw Error('艺术走廊展区颜色无效');
            }
          }
          if (album.artBook.hiddenMeta !== undefined) {
            if (!Array.isArray(album.artBook.hiddenMeta) || album.artBook.hiddenMeta.length > 4 || album.artBook.hiddenMeta.some(k => !['title', 'desc', 'count', 'date'].includes(k))) throw Error('艺术走廊隐藏文本配置无效');
          }
          if (!Array.isArray(album.artBook.items) || album.artBook.items.length > 180) throw Error('艺术走廊元素数量无效');
          for (const item of album.artBook.items) {
            if (!item || typeof item !== 'object' || Array.isArray(item) || !item.id || typeof item.id !== 'string') throw Error('艺术走廊元素数据无效');
            if (item.type !== 'photo' && item.type !== 'text') throw Error('艺术走廊元素类型无效');
            if (typeof item.x !== 'number' || !Number.isFinite(item.x) || item.x < -20 || item.x > 2500) throw Error('艺术走廊元素坐标无效');
            if (typeof item.y !== 'number' || !Number.isFinite(item.y) || item.y < -20 || item.y > 120) throw Error('艺术走廊元素坐标无效');
            if (typeof item.w !== 'number' || !Number.isFinite(item.w) || item.w < 2 || item.w > 400) throw Error('艺术走廊元素尺寸无效');
            if (typeof item.h !== 'number' || !Number.isFinite(item.h) || item.h < 2 || item.h > 120) throw Error('艺术走廊元素尺寸无效');
            if (item.z !== undefined && (!Number.isInteger(item.z) || item.z < 0 || item.z > 999)) throw Error('艺术走廊元素层级无效');
            if (item.type === 'photo') {
              if (!item.photoId || typeof item.photoId !== 'string' || !photos.has(item.photoId)) throw Error('艺术走廊照片引用无效');
            } else {
              if (typeof item.text !== 'string' || item.text.length > 2000) throw Error('艺术走廊文本内容无效');
              if (item.metaKey !== undefined && !['title', 'desc', 'count', 'date'].includes(item.metaKey)) throw Error('艺术走廊元文本类型无效');
              if (item.fontSize !== undefined && (typeof item.fontSize !== 'number' || !Number.isFinite(item.fontSize) || item.fontSize < 0.8 || item.fontSize > 28)) throw Error('艺术走廊字号无效');
              if (item.align !== undefined && !['left', 'center', 'right'].includes(item.align)) throw Error('艺术走廊对齐方式无效');
              if (item.color !== undefined && (typeof item.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(item.color))) throw Error('艺术走廊文字颜色无效');
            }
          }
        } else {
          if (!Array.isArray(album.artBook.pages) || album.artBook.pages.length < 1 || album.artBook.pages.length > 40) throw Error('艺术相册页数无效');
          for (const page of album.artBook.pages) {
            if (!page || typeof page !== 'object' || Array.isArray(page)) throw Error('艺术相册页面数据无效');
            if (page.bg !== undefined && (typeof page.bg !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(page.bg))) throw Error('艺术相册背景色无效');
            if (!Array.isArray(page.items) || page.items.length > 60) throw Error('艺术相册页面元素数量无效');
            for (const item of page.items) {
              if (!item || typeof item !== 'object' || Array.isArray(item) || !item.id || typeof item.id !== 'string') throw Error('艺术相册元素数据无效');
              if (item.type !== 'photo' && item.type !== 'text') throw Error('艺术相册元素类型无效');
              if (typeof item.x !== 'number' || !Number.isFinite(item.x) || item.x < -20 || item.x > 120) throw Error('艺术相册元素坐标无效');
              if (typeof item.y !== 'number' || !Number.isFinite(item.y) || item.y < -20 || item.y > 120) throw Error('艺术相册元素坐标无效');
              if (typeof item.w !== 'number' || !Number.isFinite(item.w) || item.w < 2 || item.w > 120) throw Error('艺术相册元素尺寸无效');
              if (typeof item.h !== 'number' || !Number.isFinite(item.h) || item.h < 2 || item.h > 120) throw Error('艺术相册元素尺寸无效');
              if (item.z !== undefined && (!Number.isInteger(item.z) || item.z < 0 || item.z > 999)) throw Error('艺术相册元素层级无效');
              if (item.type === 'photo') {
                if (!item.photoId || typeof item.photoId !== 'string' || !photos.has(item.photoId)) throw Error('艺术相册照片引用无效');
              } else {
                if (typeof item.text !== 'string' || item.text.length > 2000) throw Error('艺术相册文本内容无效');
                if (item.fontSize !== undefined && (typeof item.fontSize !== 'number' || !Number.isFinite(item.fontSize) || item.fontSize < 1 || item.fontSize > 20)) throw Error('艺术相册字号无效');
                if (item.align !== undefined && !['left', 'center', 'right'].includes(item.align)) throw Error('艺术相册对齐方式无效');
                if (item.color !== undefined && (typeof item.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(item.color))) throw Error('艺术相册文字颜色无效');
              }
            }
          }
        }
      }
      albums.add(album.id);
    }
    if (value.albums.filter(album => album.curated === true).length > 6) throw Error('精选相册最多只能设置 6 本');
    if (value.gallery !== undefined) {
      if (!value.gallery || typeof value.gallery !== 'object' || Array.isArray(value.gallery)) throw Error('照片页排序数据无效');
      if (value.gallery.hero !== undefined && value.gallery.hero !== null && typeof value.gallery.hero !== 'string') throw Error('照片页首图设置无效');
      if (value.gallery.order !== undefined && (!Array.isArray(value.gallery.order) || value.gallery.order.some(id => typeof id !== 'string'))) throw Error('照片页顺序数据无效');
    }
  }
  function apply(value) {
    // Retire the bundled category while retaining its albums and shared photos.
    const selected = value.collections.find(item => item.id === 'selected' && item.title === '精选片刻');
    if (selected) {
      let fallback = value.collections.find(item => item.title === '暂未分类');
      if (!fallback) {
        fallback = { id: store.uid('collection'), title: '暂未分类' };
        value.collections.push(fallback);
      }
      value.collections = value.collections.filter(item => item !== selected);
      for (const item of [...value.albums, ...value.photos]) {
        if (item.collection === selected.id) item.collection = fallback.id;
      }
    }
    archive.albums.splice(0, archive.albums.length, ...value.albums);
    archive.photos.splice(0, archive.photos.length, ...value.photos);
    archive.collections = value.collections;
    archive.about = value.about ?? defaultAbout;
    if (value.gallery) archive.gallery = structuredClone(value.gallery);
    else delete archive.gallery;
  }

  store.ready = (async () => {
    // 1) 先开本机存档并立刻应用，首屏不等网络
    await new Promise(resolve => {
      try {
        const request = indexedDB.open('xiaozhi-editor', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('archive');
        request.onerror = () => { store.error = '本地存储不可用，浏览正常；线上保存仍然可用。'; resolve(); };
        request.onblocked = () => { store.error = '请关闭其他旧版页面后刷新。'; resolve(); };
        request.onsuccess = () => {
          database = request.result;
          database.onversionchange = () => { database.close(); database = null; };
          resolve();
        };
      } catch { store.error = '浏览器不支持本地编辑存储。'; resolve(); }
    });
    const local = await read();
    if (local) {
      try { validate(local); apply(local); }
      catch { store.error = '本地数据格式有误，暂显示初始相册；原存储未清除。'; }
    }
    // 2) 再取线上快照：成功则以线上为准，失败就用本机存档离线浏览
    const remote = await pull();
    if (remote) {
      try { validate(remote); apply(structuredClone(remote)); store.online = true; }
      catch { store.error = '线上数据格式有误，暂显示本机存档。'; }
    }
  })();
})();
