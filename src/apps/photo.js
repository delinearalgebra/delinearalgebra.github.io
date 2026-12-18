import {
  decomposeImageData,
  ImageReconstructor,
  keptEnergy,
  storageRatio,
} from './imagesvd.js';

const MAX_SIDE = 200;
const DEFAULT_K = 24;

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Не удалось прочитать изображение'));
    img.src = src;
  });
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function formatPercent(value, digits = 1) {
  return `${value.toFixed(digits)}%`;
}

/**
 * Interactive SVD playground for photographs.
 *
 * The image is downscaled to a small matrix (long side ≤ MAX_SIDE) so the full
 * decomposition can run in the main thread in a fraction of a second. Moving
 * the rank slider only adds or removes singular layers.
 */
export class PhotoLab {
  constructor() {
    this.canvas = document.getElementById('photo-canvas');
    this.preview = document.getElementById('photo-preview');
    this.spectrum = document.getElementById('photo-spectrum');
    this.empty = document.getElementById('photo-empty');
    this.loading = document.getElementById('photo-loading');
    this.fileInput = document.getElementById('photo-file');
    this.pickBtn = document.getElementById('photo-pick');
    this.demoBtn = document.getElementById('photo-demo');
    this.downloadBtn = document.getElementById('photo-download');
    this.replaceBtn = document.getElementById('photo-replace');
    this.fileInfo = document.getElementById('photo-file-info');
    this.kSlider = document.getElementById('photo-k-slider');
    this.kValue = document.getElementById('photo-k');
    this.rankValue = document.getElementById('photo-rank');
    this.chips = document.getElementById('photo-k-chips');
    this.storageValue = document.getElementById('photo-storage');
    this.energyValue = document.getElementById('photo-energy');
    this.psnrValue = document.getElementById('photo-psnr');
    this.storageBar = document.getElementById('photo-storage-bar');
    this.energyBar = document.getElementById('photo-energy-bar');
    this.psnrBar = document.getElementById('photo-psnr-bar');
    this.story = document.getElementById('photo-story');
    this.splitSlider = document.getElementById('photo-split');
    this.modeButtons = Array.from(document.querySelectorAll('[data-photo-mode]'));
    this.stageCard = this.preview?.closest('.photo-stage-card') || null;
    this.appEl = document.querySelector('.photo-app');

    if (!this.canvas || !this.preview) return;

    this.ctx = this.canvas.getContext('2d');
    this.spectrumCtx = this.spectrum?.getContext('2d') || null;
    this.sourceCanvas = document.createElement('canvas');
    this.sourceCtx = this.sourceCanvas.getContext('2d', { willReadFrequently: true });
    this.graySourceCanvas = document.createElement('canvas');
    this.graySourceCtx = this.graySourceCanvas.getContext('2d');
    this.reconCanvas = document.createElement('canvas');
    this.reconCtx = this.reconCanvas.getContext('2d');

    this.mode = 'color';
    this.cache = new Map();
    this.decomp = null;
    this.recon = null;
    this.originalData = null;
    this.rank = 0;
    this.k = 0;
    this.split = 0.55;
    this.fileName = '';
    this.busy = false;
    this.dragDepth = 0;

    if (this.kSlider) this.kSlider.disabled = true;
    this.modeButtons.forEach((btn) => (btn.disabled = true));
    this.bind();
    this.resize();
  }

  bind() {
    this.pickBtn?.addEventListener('click', () => this.fileInput.click());
    this.replaceBtn?.addEventListener('click', () => this.fileInput.click());
    this.fileInput?.addEventListener('change', () => {
      const file = this.fileInput.files?.[0];
      if (file) this.loadFile(file);
      this.fileInput.value = '';
    });

    this.demoBtn?.addEventListener('click', () => this.loadDemo());
    this.downloadBtn?.addEventListener('click', () => this.download());
    this.preview?.addEventListener('click', (event) => {
      if (this.decomp || event.target.closest('button')) return;
      this.fileInput?.click();
    });

    this.kSlider?.addEventListener('input', () => this.setRank(Number(this.kSlider.value)));
    this.splitSlider?.addEventListener('input', () => {
      this.split = Number(this.splitSlider.value) / 100;
      this.render();
    });

    // Click or drag on the singular-value spectrum to choose k directly.
    if (this.spectrum) {
      let dragging = false;
      const pickRank = (event) => {
        if (!this.decomp || !this.rank) return;
        const rect = this.spectrum.getBoundingClientRect();
        if (!rect.width) return;
        const pad = 8;
        const frac = Math.max(0, Math.min(1, (event.clientX - rect.left - pad) / (rect.width - pad * 2)));
        const k = 1 + Math.round(frac * (this.rank - 1));
        this.setRank(k);
      };
      this.spectrum.addEventListener('pointerdown', (event) => {
        if (!this.decomp) return;
        dragging = true;
        this.spectrum.setPointerCapture?.(event.pointerId);
        pickRank(event);
      });
      this.spectrum.addEventListener('pointermove', (event) => {
        if (dragging) pickRank(event);
      });
      const stopDrag = (event) => {
        if (!dragging) return;
        dragging = false;
        this.spectrum.releasePointerCapture?.(event.pointerId);
      };
      this.spectrum.addEventListener('pointerup', stopDrag);
      this.spectrum.addEventListener('pointercancel', stopDrag);
    }

    this.chips?.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-k]');
      if (!btn) return;
      const value = btn.dataset.k === 'max' ? this.rank : Number(btn.dataset.k);
      this.setRank(value);
    });

    this.modeButtons.forEach((btn) => {
      btn.addEventListener('click', () => this.setMode(btn.dataset.photoMode));
    });

    ['dragenter', 'dragover'].forEach((type) => {
      this.preview.addEventListener(type, (event) => {
        event.preventDefault();
        if (type === 'dragenter') this.dragDepth++;
        this.preview.classList.add('dragover');
      });
    });
    this.preview.addEventListener('dragleave', (event) => {
      event.preventDefault();
      this.dragDepth = Math.max(0, this.dragDepth - 1);
      if (this.dragDepth === 0) this.preview.classList.remove('dragover');
    });
    this.preview.addEventListener('drop', (event) => {
      event.preventDefault();
      this.dragDepth = 0;
      this.preview.classList.remove('dragover');
      const file = event.dataTransfer?.files?.[0];
      if (file) this.loadFile(file);
    });

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.resize();
        this.render();
        this.drawSpectrum();
      });
      this.resizeObserver.observe(this.preview);
    }

    window.addEventListener('resize', () => {
      this.resize();
      this.render();
      this.drawSpectrum();
    });
  }

  /** Called when the Photo tab becomes visible. */
  refresh() {
    this.resize();
    this.render();
    this.drawSpectrum();
  }

  async loadFile(file, { label } = {}) {
    if (!file || (file.type && !file.type.startsWith('image/'))) {
      this.setStatus('Это не изображение — выберите PNG, JPEG или WebP.');
      return;
    }
    this.setStatus(label ? 'Вставляем изображение…' : 'Читаем файл…');
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImageElement(url);
      this.fileName = label || file.name || 'Изображение';
      await this.useSource(img);
    } catch (error) {
      this.setStatus(error.message || 'Не удалось открыть файл.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  loadDemo() {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 320;
    const g = canvas.getContext('2d');

    const sky = g.createLinearGradient(0, 0, 0, 218);
    sky.addColorStop(0, '#111a3a');
    sky.addColorStop(0.42, '#4c3a91');
    sky.addColorStop(0.72, '#e2585c');
    sky.addColorStop(1, '#f7b267');
    g.fillStyle = sky;
    g.fillRect(0, 0, 480, 218);

    // Stars in the upper sky.
    g.fillStyle = 'rgba(255,255,255,0.75)';
    const stars = [
      [36, 34, 1.1], [78, 58, 0.8], [120, 26, 1.2], [164, 52, 0.7],
      [214, 30, 0.9], [262, 66, 0.7], [318, 38, 1.1], [372, 22, 0.8],
      [430, 52, 0.9], [452, 88, 0.7], [92, 92, 0.6], [292, 96, 0.6],
    ];
    for (const [x, y, r] of stars) {
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }

    // Sun with a soft glow.
    const glow = g.createRadialGradient(352, 176, 6, 352, 176, 78);
    glow.addColorStop(0, 'rgba(255, 236, 179, 0.95)');
    glow.addColorStop(0.35, 'rgba(251, 191, 36, 0.45)');
    glow.addColorStop(1, 'rgba(251, 146, 60, 0)');
    g.fillStyle = glow;
    g.fillRect(250, 80, 210, 200);
    g.beginPath();
    g.arc(352, 176, 26, 0, Math.PI * 2);
    g.fillStyle = '#ffe8a3';
    g.fill();

    // Layered mountain silhouettes.
    const ridge = (points, color) => {
      g.beginPath();
      g.moveTo(0, 218);
      for (const [x, y] of points) g.lineTo(x, y);
      g.lineTo(480, 218);
      g.closePath();
      g.fillStyle = color;
      g.fill();
    };
    ridge(
      [[0, 176], [58, 120], [104, 154], [158, 104], [214, 158], [268, 122], [322, 168], [386, 132], [432, 158], [480, 128]],
      'rgba(48, 42, 88, 0.72)'
    );
    ridge(
      [[0, 198], [52, 158], [112, 184], [176, 146], [238, 188], [300, 154], [358, 190], [420, 162], [480, 186]],
      '#1b1b3a'
    );

    // Water and its warm reflection.
    const water = g.createLinearGradient(0, 218, 0, 320);
    water.addColorStop(0, '#101b36');
    water.addColorStop(0.55, '#0d2740');
    water.addColorStop(1, '#081a2b');
    g.fillStyle = water;
    g.fillRect(0, 218, 480, 102);

    const reflection = g.createLinearGradient(0, 218, 0, 300);
    reflection.addColorStop(0, 'rgba(247, 178, 103, 0.5)');
    reflection.addColorStop(1, 'rgba(247, 178, 103, 0)');
    g.fillStyle = reflection;
    g.fillRect(300, 218, 104, 84);

    g.strokeStyle = 'rgba(255, 224, 178, 0.22)';
    g.lineWidth = 1;
    for (let i = 0; i < 16; i++) {
      const y = 224 + i * 5.5;
      const inset = 330 - i * 1.6;
      g.beginPath();
      g.moveTo(inset, y);
      g.lineTo(480 - inset + 20, y);
      g.stroke();
    }

    // A small sailboat for a crisp high-frequency detail.
    g.fillStyle = '#0a1220';
    g.beginPath();
    g.moveTo(214, 250);
    g.lineTo(252, 250);
    g.lineTo(246, 258);
    g.lineTo(218, 258);
    g.closePath();
    g.fill();
    g.strokeStyle = '#e8eefc';
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(232, 248);
    g.lineTo(232, 214);
    g.lineTo(214, 244);
    g.closePath();
    g.fillStyle = 'rgba(232, 238, 252, 0.9)';
    g.fill();
    g.stroke();

    this.fileName = 'Пример: закат';
    return this.useSource(canvas);
  }

  async useSource(source) {
    const sw = source.naturalWidth || source.width;
    const sh = source.naturalHeight || source.height;
    if (!sw || !sh) return;

    const scale = Math.min(1, MAX_SIDE / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * scale));
    const h = Math.max(1, Math.round(sh * scale));

    this.sourceCanvas.width = w;
    this.sourceCanvas.height = h;
    this.sourceCtx.imageSmoothingQuality = 'high';
    this.sourceCtx.clearRect(0, 0, w, h);
    this.sourceCtx.drawImage(source, 0, 0, w, h);

    this.reconCanvas.width = w;
    this.reconCanvas.height = h;
    this.originalData = this.sourceCtx.getImageData(0, 0, w, h);
    this.buildGraySource();
    this.sourceSize = `${sw}×${sh}`;
    this.matrixSize = `${w}×${h}`;
    this.cache.clear();
    this.decomp = null;
    this.recon = null;
    this.rank = 0;

    this.empty?.classList.add('hidden');
    this.preview.classList.add('has-image');
    this.stageCard?.classList.add('has-image');
    this.appEl?.classList.add('has-image');
    this.downloadBtn.disabled = true;

    await this.compute();
  }

  buildGraySource() {
    const w = this.sourceCanvas.width;
    const h = this.sourceCanvas.height;
    this.graySourceCanvas.width = w;
    this.graySourceCanvas.height = h;
    const src = this.originalData.data;
    const gray = new ImageData(w, h);
    const dst = gray.data;
    for (let i = 0; i < src.length; i += 4) {
      const lum = Math.round(0.2126 * src[i] + 0.7152 * src[i + 1] + 0.0722 * src[i + 2]);
      dst[i] = lum;
      dst[i + 1] = lum;
      dst[i + 2] = lum;
      dst[i + 3] = src[i + 3];
    }
    this.grayData = gray;
    this.graySourceCtx.putImageData(gray, 0, 0);
  }

  displaySource() {
    return this.mode === 'gray' ? this.graySourceCanvas : this.sourceCanvas;
  }

  compareData() {
    return this.mode === 'gray' ? this.grayData : this.originalData;
  }

  async compute() {
    if (!this.originalData) return;
    this.busy = true;
    this.loading?.classList.remove('hidden');
    await nextFrame();

    try {
      const key = this.mode;
      let decomp = this.cache.get(key);
      if (!decomp) {
        decomp = decomposeImageData(this.originalData, { grayscale: this.mode === 'gray' });
        this.cache.set(key, decomp);
      }
      this.decomp = decomp;
      this.rank = decomp.rank;
      this.recon = new ImageReconstructor(decomp);

      const previous = this.k;
      this.k = Math.min(this.rank, previous > 0 ? previous : DEFAULT_K);
      if (this.k < 1) this.k = 1;

      this.kSlider.min = '1';
      this.kSlider.max = String(this.rank);
      this.kSlider.value = String(this.k);
      this.kSlider.disabled = false;
      this.modeButtons.forEach((btn) => (btn.disabled = false));
      this.rankValue.textContent = String(this.rank);
      this.renderChips();

      this.recon.setRank(this.k);
      this.reconCtx.putImageData(this.recon.imageData, 0, 0);
      this.downloadBtn.disabled = false;
      this.updateUI();
      this.setStatus(
        `${this.fileName || 'Изображение'} · ${this.sourceSize} → ${this.matrixSize} · ранг ${this.rank}`
      );
    } catch (error) {
      this.setStatus(error.message || 'Не удалось разложить изображение.');
    } finally {
      this.busy = false;
      this.loading?.classList.add('hidden');
      this.render();
      this.drawSpectrum();
    }
  }

  renderChips() {
    if (!this.chips) return;
    const values = [1, 4, 8, 16, 32].filter((v) => v < this.rank);
    values.push(this.rank);
      this.chips.innerHTML = values
      .map((value) => {
        const label = value === this.rank ? 'Все' : String(value);
        return `<button class="photo-chip${value === this.k ? ' active' : ''}" type="button" data-k="${value === this.rank ? 'max' : value}">${label}</button>`;
      })
      .join('');
  }

  setRank(value) {
    if (!this.recon || !Number.isFinite(value)) return;
    const k = Math.max(1, Math.min(this.rank, Math.round(value)));
    if (k === this.k && this.recon.rank === k) {
      this.updateUI();
      return;
    }
    this.k = k;
    this.kSlider.value = String(k);
    this.recon.setRank(k);
    this.reconCtx.putImageData(this.recon.imageData, 0, 0);
    this.chips?.querySelectorAll('[data-k]').forEach((btn) => {
      const target = btn.dataset.k === 'max' ? this.rank : Number(btn.dataset.k);
      btn.classList.toggle('active', target === k);
    });
    this.updateUI();
    this.render();
    this.drawSpectrum();
  }

  setMode(mode) {
    if (mode !== 'color' && mode !== 'gray') return;
    if (mode === this.mode) return;
    this.mode = mode;
    this.modeButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.photoMode === mode);
    });
    this.compute();
  }

  updateUI() {
    if (!this.decomp) return;
    const { width, height } = this.decomp;
    const energy = keptEnergy(this.decomp, this.k) * 100;
    const ratio = storageRatio(this.k, width, height);
    const storage = ratio * 100;

    this.kValue.textContent = String(this.k);
    if (this.kSlider) {
      const fill = this.rank > 1 ? ((this.k - 1) / (this.rank - 1)) * 100 : 0;
      this.kSlider.style.setProperty('--fill', `${Math.max(0, Math.min(100, fill))}%`);
    }
    if (this.storageValue) {
      this.storageValue.textContent = formatPercent(storage);
    }
    if (this.energyValue) {
      this.energyValue.textContent = formatPercent(energy);
    }
    if (this.storageBar) {
      this.storageBar.style.width = `${Math.max(0, Math.min(100, storage))}%`;
    }
    if (this.energyBar) {
      this.energyBar.style.width = `${Math.max(0, Math.min(100, energy))}%`;
    }
    if (this.psnrValue) {
      let psnr = '∞';
      let psnrValue = null;
      if (this.recon && this.originalData && this.k < this.rank) {
        const mse = this.recon.mseAgainst(this.compareData().data);
        if (mse > 1e-6) {
          psnrValue = 10 * Math.log10((255 * 255) / mse);
          psnr = `${psnrValue.toFixed(1)} дБ`;
        }
      }
      this.psnrValue.textContent = psnr;
      if (this.psnrBar) {
        const pct = psnrValue == null ? 100 : Math.max(4, Math.min(100, (psnrValue / 50) * 100));
        this.psnrBar.style.width = `${pct}%`;
      }
    }

    if (this.story) {
      if (this.k >= this.rank) {
        this.story.textContent = `Все ${this.rank} слоёв: изображение восстановлено точно, но экономии памяти нет.`;
      } else {
        const saved = ratio > 0 ? 1 / ratio : 0;
        this.story.textContent = `${this.k} слоёв из ${this.rank} · сохранено ${formatPercent(
          energy
        )} энергии · чисел в ${saved.toFixed(1)}× меньше, чем пикселей.`;
      }
    }
  }

  setStatus(text) {
    if (this.fileInfo) this.fileInfo.textContent = text;
  }

  resize() {
    if (!this.preview) return;
    const rect = this.preview.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    if (this.spectrum) {
      const sRect = this.spectrum.getBoundingClientRect();
      const sw = Math.max(1, Math.round((sRect.width || rect.width) * dpr));
      const sh = Math.max(1, Math.round((sRect.height || 88) * dpr));
      if (this.spectrum.width !== sw || this.spectrum.height !== sh) {
        this.spectrum.width = sw;
        this.spectrum.height = sh;
      }
    }
  }

  render() {
    const ctx = this.ctx;
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = this.canvas.width / dpr;
    const H = this.canvas.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!this.decomp || !this.originalData) return;

    const dark = document.body.dataset.theme === 'dark';
    const imgW = this.sourceCanvas.width;
    const imgH = this.sourceCanvas.height;
    const fit = Math.min(W / imgW, H / imgH);
    const dw = imgW * fit;
    const dh = imgH * fit;
    const dx = (W - dw) / 2;
    const dy = (H - dh) / 2;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Original on the left (grayscale in the single-channel mode).
    ctx.drawImage(this.displaySource(), dx, dy, dw, dh);

    // Rank-k approximation on the right of the divider.
    const splitX = dx + dw * this.split;
    if (this.split < 1) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(splitX, dy, dx + dw - splitX, dh);
      ctx.clip();
      ctx.drawImage(this.reconCanvas, dx, dy, dw, dh);
      ctx.restore();
    }

    if (this.split > 0.001 && this.split < 0.999) {
      ctx.save();
      ctx.strokeStyle = dark ? 'rgba(244, 244, 245, 0.9)' : 'rgba(24, 24, 27, 0.75)';
      ctx.lineWidth = 1.5;
      ctx.shadowColor = dark ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.65)';
      ctx.shadowBlur = 6;
      ctx.beginPath();
      ctx.moveTo(splitX, dy + 10);
      ctx.lineTo(splitX, dy + dh - 10);
      ctx.stroke();
      ctx.shadowBlur = 0;

      const cy = dy + dh / 2;
      ctx.beginPath();
      ctx.arc(splitX, cy, 13, 0, Math.PI * 2);
      ctx.fillStyle = dark ? 'rgba(24, 24, 27, 0.9)' : 'rgba(255, 255, 255, 0.94)';
      ctx.fill();
      ctx.strokeStyle = dark ? 'rgba(244,244,245,0.65)' : 'rgba(24,24,27,0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = dark ? '#f4f4f5' : '#18181b';
      ctx.font = '600 12px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('⇆', splitX, cy + 0.5);
      ctx.restore();
    }

    // Corner chips.
    const chip = (text, x, y, align) => {
      ctx.save();
      ctx.font = '600 11px system-ui, -apple-system, sans-serif';
      const tw = ctx.measureText(text).width;
      const padX = 8;
      const h = 21;
      const w = tw + padX * 2;
      const bx = align === 'right' ? x - w : x;
      roundRect(ctx, bx, y, w, h, 10.5);
      ctx.fillStyle = dark ? 'rgba(9, 9, 11, 0.74)' : 'rgba(255, 255, 255, 0.86)';
      ctx.fill();
      ctx.strokeStyle = dark ? 'rgba(255,255,255,0.14)' : 'rgba(24,24,27,0.1)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = dark ? '#e4e4e7' : '#27272a';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx + padX, y + h / 2 + 0.5);
      ctx.restore();
    };

    chip('Оригинал', dx + 10, dy + 10, 'left');
    chip(`Aₖ · k = ${this.k}`, dx + dw - 10, dy + 10, 'right');
  }

  drawSpectrum() {
    const ctx = this.spectrumCtx;
    if (!ctx || !this.decomp) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = this.spectrum.width / dpr;
    const H = this.spectrum.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (W < 10) return;

    const dark = document.body.dataset.theme === 'dark';
    const rank = this.rank;
    const values = new Float64Array(rank);
    let max = 0;
    for (let i = 0; i < rank; i++) {
      let v = 0;
      for (const ch of this.decomp.channels) v = Math.max(v, ch.S[i] || 0);
      values[i] = v;
      if (v > max) max = v;
    }
    if (!(max > 0)) return;
    const denom = Math.log1p(max);

    const padX = 8;
    const baseY = H - 14;
    const topY = 5;
    const chartW = Math.max(1, W - padX * 2);
    const posFor = (i) => (rank > 1 ? padX + (i / (rank - 1)) * chartW : W / 2);
    const step = rank > 1 ? chartW / (rank - 1) : chartW;
    const barW = Math.max(1.5, Math.min(7, step * 0.62));

    for (let i = 0; i < rank; i++) {
      const hNorm = Math.log1p(values[i]) / denom;
      const barH = Math.max(1.5, hNorm * (baseY - topY));
      const x = posFor(i) - barW / 2;
      const active = i < this.k;
      if (active) {
        const gradient = ctx.createLinearGradient(0, baseY - barH, 0, baseY);
        gradient.addColorStop(0, dark ? '#60a5fa' : '#2563eb');
        gradient.addColorStop(1, dark ? '#2dd4bf' : '#0d9488');
        ctx.fillStyle = gradient;
      } else {
        ctx.fillStyle = dark ? 'rgba(161, 161, 170, 0.28)' : 'rgba(24, 24, 27, 0.14)';
      }
      ctx.fillRect(x, baseY - barH, barW, barH);
    }

    // Baseline.
    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.14)' : 'rgba(24,24,27,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, baseY + 0.5);
    ctx.lineTo(W - padX, baseY + 0.5);
    ctx.stroke();

    // Rank marker: sits between the last kept and the first dropped bar.
    if (this.k < rank && rank > 1) {
      const markerX = padX + ((this.k - 0.5) / (rank - 1)) * chartW;
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = dark ? 'rgba(96, 165, 250, 0.8)' : 'rgba(37, 99, 235, 0.55)';
      ctx.beginPath();
      ctx.moveTo(markerX, topY);
      ctx.lineTo(markerX, baseY);
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = dark ? '#a1a1aa' : '#71717a';
    ctx.font = '10px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('σ₁', padX, H - 2);
    ctx.textAlign = 'right';
    ctx.fillText(`σ${rank}`, W - padX, H - 2);
  }

  download() {
    if (!this.recon) return;
    this.reconCanvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `svd-rank-${this.k}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  }
}
