/* Лаборатория преобразования Фурье — интерактивные модули без внешних библиотек */

const $ = (id) => document.getElementById(id);
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

/* ---------- Цвета и тема ---------- */

let colorCache = null;

function getColors() {
  if (colorCache) return colorCache;
  const dark = document.body.getAttribute('data-theme') === 'dark';
  const cs = getComputedStyle(document.body);
  const v = (name, fallback) => (cs.getPropertyValue(name) || '').trim() || fallback;
  const accent = v('--accent', dark ? '#60a5fa' : '#2563eb');
  const purple = v('--purple', dark ? '#a78bfa' : '#7c3aed');
  const emerald = v('--emerald', dark ? '#34d399' : '#059669');
  const amber = v('--amber', dark ? '#fbbf24' : '#d97706');
  const coral = v('--coral', dark ? '#fb7185' : '#e11d48');
  const cyan = v('--cyan', dark ? '#22d3ee' : '#0891b2');
  const pink = v('--pink', dark ? '#f472b6' : '#db2777');
  colorCache = {
    dark,
    accent,
    accentStrong: v('--accent-strong', accent),
    purple,
    emerald,
    amber,
    coral,
    cyan,
    pink,
    text: v('--text', dark ? '#f4f4f5' : '#18181b'),
    muted: v('--text-muted', dark ? '#a1a1aa' : '#6b6b76'),
    surface: v('--surface', dark ? '#111114' : '#ffffff'),
    surface2: v('--surface-2', dark ? '#18181c' : '#f8f7f4'),
    border: v('--border', dark ? '#27272a' : '#e4e2dc'),
    borderStrong: v('--border-strong', dark ? '#3a3a42' : '#d5d2c8'),
    palette: [accent, purple, emerald, amber, coral, cyan, pink],
    grid: dark ? 'rgba(255,255,255,0.065)' : 'rgba(24,24,27,0.065)',
    axis: dark ? 'rgba(255,255,255,0.16)' : 'rgba(24,24,27,0.16)',
    faint: dark ? 'rgba(255,255,255,0.04)' : 'rgba(24,24,27,0.035)',
  };
  return colorCache;
}

function hexToRgb(hex) {
  let h = String(hex).trim().replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (h.length !== 6) return { r: 37, g: 99, b: 235 };
  const n = parseInt(h, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function withAlpha(hex, alpha) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

const FONT_UI = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
const FONT_MONO = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

/* ---------- Canvas surface helper ---------- */

class Surface {
  constructor(canvas, onResize) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.onResize = onResize;
    this.ro = new ResizeObserver(() => {
      this.resize();
      if (this.onResize) this.onResize();
    });
    this.ro.observe(canvas);
    this.resize();
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.max(1, Math.round(r.width * dpr));
    const ph = Math.max(1, Math.round(r.height * dpr));
    const changed = this.canvas.width !== pw || this.canvas.height !== ph;
    if (changed) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    this.w = r.width;
    this.h = r.height;
    this.dpr = dpr;
    return changed;
  }

  begin() {
    if (this.w < 2 || this.h < 2) this.resize();
    if (this.w < 2 || this.h < 2) return null;
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    return ctx;
  }
}

/* ---------- Общие рисовалки ---------- */

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function drawDot(ctx, x, y, r, fill, ring, ringWidth = 2) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
  if (ring) {
    ctx.lineWidth = ringWidth;
    ctx.strokeStyle = ring;
    ctx.stroke();
  }
}

function drawGlowDot(ctx, x, y, r, fill, ring, glow) {
  ctx.save();
  ctx.shadowColor = glow || fill;
  ctx.shadowBlur = 14;
  drawDot(ctx, x, y, r, fill, ring, 2);
  ctx.restore();
}

function drawGrid(ctx, plot, xDivs, yDivs, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i <= xDivs; i++) {
    const x = plot.x + (plot.w * i) / xDivs;
    ctx.moveTo(x, plot.y);
    ctx.lineTo(x, plot.y + plot.h);
  }
  for (let j = 0; j <= yDivs; j++) {
    const y = plot.y + (plot.h * j) / yDivs;
    ctx.moveTo(plot.x, y);
    ctx.lineTo(plot.x + plot.w, y);
  }
  ctx.stroke();
  ctx.restore();
}

function drawText(ctx, text, x, y, opts = {}) {
  ctx.save();
  ctx.font = `${opts.weight || 500} ${opts.size || 10.5}px ${opts.mono ? FONT_MONO : FONT_UI}`;
  ctx.fillStyle = opts.color || '#71717a';
  ctx.textAlign = opts.align || 'left';
  ctx.textBaseline = opts.baseline || 'alphabetic';
  if (opts.alpha != null) ctx.globalAlpha = opts.alpha;
  ctx.fillText(text, x, y);
  ctx.restore();
}

/* =====================================================================
   LAB 01 — СИНТЕЗ
   ===================================================================== */

function sumSin(comps, t) {
  let s = 0;
  for (let i = 0; i < comps.length; i++) {
    const c = comps[i];
    s += c.amp * Math.sin(c.k * t + c.phase);
  }
  return s;
}

function sumCos(comps, t) {
  let s = 0;
  for (let i = 0; i < comps.length; i++) {
    const c = comps[i];
    s += c.a * Math.cos(c.f * t + c.phi);
  }
  return s;
}

const CHORD_ALL = [
  { k: 1, amp: 1.0, phase: 0, phaseLabel: '' },
  { k: 2, amp: 0.62, phase: Math.PI / 2, phaseLabel: ' + π/2' },
  { k: 3, amp: 0.44, phase: -Math.PI / 3, phaseLabel: ' − π/3' },
  { k: 5, amp: 0.32, phase: Math.PI / 4, phaseLabel: ' + π/4' },
];

const SYNTH_PRESETS = {
  square: {
    label: 'Квадрат',
    maxN: 12,
    defaultN: 5,
    build(N) {
      const out = [];
      for (let j = 0; j < N; j++) {
        const k = 2 * j + 1;
        out.push({ k, amp: 4 / (Math.PI * k), phase: 0 });
      }
      return out;
    },
    target(t) {
      return Math.sin(t) >= 0 ? 1 : -1;
    },
    note: 'Квадрат собирается из нечётных волн: 1, 3, 5… Чем больше слагаемых, тем ровнее полки и круче углы.',
  },
  saw: {
    label: 'Пила',
    maxN: 12,
    defaultN: 6,
    build(N) {
      const out = [];
      for (let k = 1; k <= N; k++) {
        out.push({ k, amp: 2 / (Math.PI * k), phase: k % 2 === 1 ? 0 : Math.PI });
      }
      return out;
    },
    target(t) {
      const u = t > Math.PI ? t - TAU : t;
      return u / Math.PI;
    },
    note: 'У пилы есть все частоты: 1, 2, 3… Чем больше слагаемых, тем ровнее зубцы.',
  },
  triangle: {
    label: 'Треугольник',
    maxN: 12,
    defaultN: 5,
    build(N) {
      const out = [];
      for (let j = 0; j < N; j++) {
        const k = 2 * j + 1;
        out.push({ k, amp: 8 / (Math.PI * Math.PI * k * k), phase: j % 2 === 1 ? Math.PI : 0 });
      }
      return out;
    },
    target(t) {
      return (2 / Math.PI) * Math.asin(Math.sin(t));
    },
    note: 'Треугольник — самая гладкая форма: уже несколько слагаемых дают хорошее совпадение.',
  },
  chord: {
    label: 'Аккорд',
    maxN: 4,
    defaultN: 4,
    build(N) {
      return CHORD_ALL.slice(0, N).map((c) => ({ ...c }));
    },
    target(t) {
      return sumSin(CHORD_ALL, t);
    },
    note: 'Это музыкальный аккорд: четыре разные волны с разными фазами. Меняйте число слагаемых и смотрите, как меняется форма.',
  },
};

const synth = {
  preset: 'square',
  n: 5,
  phase: 0.1,
  playing: false,
  showParts: true,
  speed: 0.085,
};

let synthSurface = null;

function synthComps() {
  return SYNTH_PRESETS[synth.preset].build(synth.n);
}

function formatNum(v, digits = 2) {
  const s = v.toFixed(digits);
  return s.replace(/\.?0+$/, '') || '0';
}

function synthFormula(comps) {
  const limit = 4;
  let out = 's(t) = ';
  comps.slice(0, limit).forEach((c, idx) => {
    let sign = 1;
    let phaseTxt = '';
    if (Math.abs(c.phase - Math.PI) < 1e-6) sign = -1;
    else if (Math.abs(c.phase) < 1e-6) sign = 1;
    else phaseTxt = c.phaseLabel || '';
    const coef = Math.abs(c.amp - 1) < 0.004 ? '' : formatNum(c.amp, 2);
    const arg = c.k === 1 ? 't' : `${c.k}t`;
    const fn = phaseTxt ? `sin(${arg}${phaseTxt})` : c.k === 1 ? 'sin t' : `sin ${arg}`;
    let prefix = '';
    if (idx === 0) prefix = sign < 0 ? '−' : '';
    else prefix = sign < 0 ? ' − ' : ' + ';
    const body = coef ? `${coef} ${fn}` : fn;
    out += `${prefix}${body}`;
  });
  if (comps.length > limit) out += ' + …';
  return out;
}

function synthQuality(comps, preset) {
  const M = 360;
  let err = 0;
  let sig = 0;
  for (let i = 0; i < M; i++) {
    const t = (TAU * i) / M;
    const target = preset.target(t);
    const s = sumSin(comps, t);
    err += (s - target) * (s - target);
    sig += target * target;
  }
  if (sig < 1e-9) return 100;
  return clamp(Math.round((1 - Math.sqrt(err / sig)) * 100), 0, 100);
}

function updateSynthUI() {
  const preset = SYNTH_PRESETS[synth.preset];
  const comps = synthComps();
  const nInput = $('synth-n');
  nInput.max = String(preset.maxN);
  nInput.value = String(synth.n);
  $('synth-n-val').textContent = `${synth.n} / ${preset.maxN}`;
  $('synth-formula').textContent = synthFormula(comps);
  $('synth-note').textContent = preset.note;
  const q = synthQuality(comps, preset);
  $('synth-quality').textContent = `${q}%`;

  const tags = $('synth-tags');
  if (tags) {
    tags.innerHTML = '';
    const shown = comps.slice(0, 5).map((c) => c.k).join(', ');
    const s = document.createElement('span');
    s.className = 'tag';
    s.textContent = comps.length > 5 ? `${shown}…` : shown;
    tags.appendChild(s);
  }
  const legendParts = $('synth-legend-parts');
  if (legendParts) legendParts.style.opacity = synth.showParts ? '1' : '0.35';
}

function updateSynthPlayUI() {
  const btn = $('synth-play');
  btn.textContent = synth.playing ? '⏸' : '▶';
  btn.setAttribute('aria-label', synth.playing ? 'Пауза' : 'Запустить анимацию');
}

function drawSynthPhasors(ctx, area, comps, t, C) {
  const cx = area.x + area.w / 2;
  const cy = area.y + area.h / 2 + 14;
  const avail = Math.min(area.w * 0.84, area.h - 52);
  const maxR = Math.max(24, avail * 0.44);
  const sumAmp = comps.reduce((acc, c) => acc + c.amp, 0) || 1;
  const scale = maxR / sumAmp;

  drawText(ctx, 'ВРАЩАЮЩИЕСЯ СТРЕЛКИ', area.x + 18, area.y + 24, { size: 10, weight: 750, color: C.muted });
  drawText(ctx, `${comps.length} ${comps.length === 1 ? 'вектор' : comps.length < 5 ? 'вектора' : 'векторов'}`, area.x + area.w - 18, area.y + 24, {
    size: 10,
    mono: true,
    color: C.muted,
    align: 'right',
    alpha: 0.85,
  });

  // Направляющие
  ctx.save();
  ctx.strokeStyle = C.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, maxR, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([4, 5]);
  ctx.beginPath();
  ctx.arc(cx, cy, maxR * 0.5, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(cx - maxR - 12, cy);
  ctx.lineTo(cx + maxR + 12, cy);
  ctx.moveTo(cx, cy - maxR - 12);
  ctx.lineTo(cx, cy + maxR + 12);
  ctx.stroke();
  ctx.restore();

  let tipX = cx;
  let tipY = cy;
  for (let i = 0; i < comps.length; i++) {
    const c = comps[i];
    const r = c.amp * scale;
    const ang = c.k * t + c.phase;
    const nx = tipX + r * Math.cos(ang);
    const ny = tipY - r * Math.sin(ang);
    const col = C.palette[i % C.palette.length];
    if (r > 1.1) {
      ctx.beginPath();
      ctx.arc(tipX, tipY, r, 0, TAU);
      ctx.strokeStyle = withAlpha(col, 0.36);
      ctx.lineWidth = 1.15;
      ctx.stroke();
    }
    if (r > 0.9) {
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(nx, ny);
      ctx.strokeStyle = withAlpha(col, 0.9);
      ctx.lineWidth = Math.max(1.2, Math.min(2.6, 1 + r * 0.026));
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    if (r > 4 && i > 0) drawDot(ctx, tipX, tipY, 1.8, withAlpha(col, 0.85));
    tipX = nx;
    tipY = ny;
  }

  drawGlowDot(ctx, tipX, tipY, 4.6, C.accent, C.surface, C.accent);
  const legend = comps.length ? `s(t) = ${formatNum(sumSin(comps, t), 2)}` : 's(t) = 0';
  drawText(ctx, legend, cx, area.y + area.h - 14, {
    size: 11,
    mono: true,
    color: C.text,
    align: 'center',
    alpha: 0.86,
  });
}

function drawSynthWave(ctx, area, comps, values, targets, yLimit, t, C) {
  const plot = {
    x: area.x + 42,
    y: area.y + 42,
    w: area.w - 42 - 18,
    h: area.h - 42 - 28,
  };
  if (plot.w < 40 || plot.h < 40) return;
  const baseY = plot.y + plot.h / 2;
  const yScale = (plot.h / 2) / yLimit;

  drawText(ctx, 'ИТОГОВАЯ ВОЛНА', area.x + 18, area.y + 24, { size: 10, weight: 750, color: C.muted });
  drawText(ctx, '0 … 2π', area.x + area.w - 18, area.y + 24, {
    size: 10,
    mono: true,
    color: C.muted,
    align: 'right',
    alpha: 0.85,
  });

  // Сетка
  ctx.save();
  ctx.strokeStyle = C.grid;
  ctx.lineWidth = 1;
  const xTicks = [0, 0.25, 0.5, 0.75, 1];
  xTicks.forEach((u) => {
    const x = plot.x + u * plot.w;
    ctx.beginPath();
    ctx.moveTo(x, plot.y);
    ctx.lineTo(x, plot.y + plot.h);
    ctx.stroke();
  });
  [-1, -0.5, 0, 0.5, 1].forEach((v) => {
    const y = baseY - v * yScale;
    if (y < plot.y - 1 || y > plot.y + plot.h + 1) return;
    ctx.strokeStyle = v === 0 ? C.axis : C.grid;
    ctx.beginPath();
    ctx.moveTo(plot.x, y);
    ctx.lineTo(plot.x + plot.w, y);
    ctx.stroke();
  });
  ctx.restore();

  ['+1', '0', '−1'].forEach((lbl, i) => {
    const v = [1, 0, -1][i];
    const y = baseY - v * yScale;
    if (y >= plot.y - 2 && y <= plot.y + plot.h + 2) {
      drawText(ctx, lbl, plot.x - 8, y + 3.5, { size: 9.5, mono: true, color: C.muted, align: 'right', alpha: 0.8 });
    }
  });
  drawText(ctx, '0', plot.x, plot.y + plot.h + 16, { size: 9.5, mono: true, color: C.muted, align: 'center', alpha: 0.8 });
  drawText(ctx, 'π', plot.x + plot.w / 2, plot.y + plot.h + 16, { size: 9.5, mono: true, color: C.muted, align: 'center', alpha: 0.8 });
  drawText(ctx, '2π', plot.x + plot.w, plot.y + plot.h + 16, { size: 9.5, mono: true, color: C.muted, align: 'center', alpha: 0.8 });

  ctx.save();
  ctx.beginPath();
  ctx.rect(plot.x, plot.y, plot.w, plot.h);
  ctx.clip();

  const N = values.length - 1;
  const xAt = (i) => plot.x + (plot.w * i) / N;
  const yAt = (val) => baseY - val * yScale;

  // Отдельные синусоиды
  if (synth.showParts) {
    const M = 170;
    comps.forEach((c, idx) => {
      ctx.beginPath();
      for (let i = 0; i <= M; i++) {
        const tt = (TAU * i) / M;
        const x = plot.x + (plot.w * i) / M;
        const y = yAt(c.amp * Math.sin(c.k * tt + c.phase));
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = withAlpha(C.palette[idx % C.palette.length], 0.34);
      ctx.lineWidth = 1.15;
      ctx.stroke();
    });
  }

  // Идеальная форма (пунктир)
  ctx.beginPath();
  targets.forEach((val, i) => {
    const x = xAt(i);
    const y = yAt(val);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.setLineDash([5, 5]);
  ctx.strokeStyle = withAlpha(C.muted, 0.62);
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.setLineDash([]);

  // Заливка под суммой
  ctx.beginPath();
  ctx.moveTo(xAt(0), baseY);
  values.forEach((val, i) => ctx.lineTo(xAt(i), yAt(val)));
  ctx.lineTo(xAt(N), baseY);
  ctx.closePath();
  const grad = ctx.createLinearGradient(0, plot.y, 0, plot.y + plot.h);
  grad.addColorStop(0, withAlpha(C.accent, 0.15));
  grad.addColorStop(0.5, withAlpha(C.accent, 0.03));
  grad.addColorStop(1, withAlpha(C.purple, 0.13));
  ctx.fillStyle = grad;
  ctx.fill();

  // Сумма
  ctx.beginPath();
  values.forEach((val, i) => {
    const x = xAt(i);
    const y = yAt(val);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  const strokeGrad = ctx.createLinearGradient(plot.x, 0, plot.x + plot.w, 0);
  strokeGrad.addColorStop(0, C.accent);
  strokeGrad.addColorStop(0.55, C.purple);
  strokeGrad.addColorStop(1, C.coral);
  ctx.strokeStyle = strokeGrad;
  ctx.lineWidth = 2.8;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.shadowColor = withAlpha(C.accent, 0.35);
  ctx.shadowBlur = 8;
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Курсор текущей фазы
  const u = synth.phase;
  const cursorX = plot.x + u * plot.w;
  const curVal = sumSin(comps, t);
  const cursorY = clamp(yAt(curVal), plot.y - 20, plot.y + plot.h + 20);
  ctx.strokeStyle = withAlpha(C.amber, 0.55);
  ctx.lineWidth = 1.2;
  ctx.setLineDash([3, 4]);
  ctx.beginPath();
  ctx.moveTo(cursorX, plot.y);
  ctx.lineTo(cursorX, plot.y + plot.h);
  ctx.stroke();
  ctx.setLineDash([]);
  drawGlowDot(ctx, cursorX, cursorY, 4.6, C.amber, C.surface, C.amber);

  ctx.restore();
}

function drawSynth() {
  if (!synthSurface) return;
  const ctx = synthSurface.begin();
  if (!ctx) return;
  const C = getColors();
  const w = synthSurface.w;
  const h = synthSurface.h;
  const comps = synthComps();
  const preset = SYNTH_PRESETS[synth.preset];
  const t = synth.phase * TAU;

  // Подготовим выборки волны и идеала
  const M = 280;
  const values = new Float64Array(M + 1);
  const targets = new Float64Array(M + 1);
  let maxSum = 0.3;
  let maxTarget = 0.3;
  for (let i = 0; i <= M; i++) {
    const tt = (TAU * i) / M;
    const sv = sumSin(comps, tt);
    const tv = preset.target(tt);
    values[i] = sv;
    targets[i] = tv;
    if (Math.abs(sv) > maxSum) maxSum = Math.abs(sv);
    if (Math.abs(tv) > maxTarget) maxTarget = Math.abs(tv);
  }
  const yLimit = Math.max(1, maxTarget * 1.04, maxSum * 1.04) * 1.08;

  const stacked = w < 600;
  let ph;
  let wv;
  if (!stacked) {
    const phW = w * 0.41;
    ph = { x: 0, y: 0, w: phW, h };
    wv = { x: phW, y: 0, w: w - phW, h };
  } else {
    const phH = Math.round(h * 0.42);
    ph = { x: 0, y: 0, w, h: phH };
    wv = { x: 0, y: phH + 4, w, h: h - phH - 4 };
  }

  drawSynthPhasors(ctx, ph, comps, t, C);
  drawSynthWave(ctx, wv, comps, values, targets, yLimit, t, C);

  // Разделитель
  ctx.save();
  ctx.strokeStyle = C.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (!stacked) {
    ctx.moveTo(wv.x, 16);
    ctx.lineTo(wv.x, h - 16);
  } else {
    ctx.moveTo(18, ph.h + 2);
    ctx.lineTo(w - 18, ph.h + 2);
  }
  ctx.stroke();
  ctx.restore();
}

function setSynthPreset(name) {
  if (!SYNTH_PRESETS[name]) return;
  synth.preset = name;
  synth.n = SYNTH_PRESETS[name].defaultN;
  document.querySelectorAll('#synth-presets .preset-btn').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.preset === name);
  });
  updateSynthUI();
  drawSynth();
}

function updateSynthPhaseUI() {
  $('synth-phase').value = String(synth.phase);
  $('synth-phase-val').textContent = synth.phase.toFixed(2);
}

function initSynth() {
  synthSurface = new Surface($('synth-canvas'), drawSynth);
  const nInput = $('synth-n');
  document.querySelectorAll('#synth-presets .preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => setSynthPreset(btn.dataset.preset));
  });
  nInput.addEventListener('input', () => {
    synth.n = clamp(parseInt(nInput.value, 10) || 1, 1, SYNTH_PRESETS[synth.preset].maxN);
    updateSynthUI();
    drawSynth();
  });
  $('synth-show-parts').addEventListener('change', (e) => {
    synth.showParts = e.target.checked;
    updateSynthUI();
    drawSynth();
  });
  $('synth-play').addEventListener('click', () => {
    synth.playing = !synth.playing;
    updateSynthPlayUI();
    if (synth.playing) wakeAnimation();
  });
  $('synth-phase').addEventListener('input', (e) => {
    synth.phase = clamp(parseFloat(e.target.value) || 0, 0, 1);
    synth.playing = false;
    updateSynthPlayUI();
    updateSynthPhaseUI();
    drawSynth();
  });

  const synthZone = document.querySelector('.synth-canvas-wrap');
  if (synthZone) {
    let wheelAcc = 0;
    synthZone.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      wheelAcc += ev.deltaY;
      if (Math.abs(wheelAcc) < 24) return;
      const dir = wheelAcc < 0 ? 1 : -1;
      wheelAcc = 0;
      const next = clamp(synth.n + dir, 1, SYNTH_PRESETS[synth.preset].maxN);
      if (next === synth.n) return;
      synth.n = next;
      updateSynthUI();
      drawSynth();
    }, { passive: false });
  }

  updateSynthPlayUI();
  updateSynthPhaseUI();
  updateSynthUI();
}

/* =====================================================================
   LAB 02 — АНАЛИЗ: намотка сигнала на окружность
   ===================================================================== */

const FMAX = 9;
const WRAP_N = 512;

const WRAP_PRESETS = {
  tones: {
    label: 'Три звука',
    f0: 2,
    note: 'Сумма трёх простых волн с частотами 2, 5 и 7. На спектре должно быть ровно три пика.',
    components: () => [
      { f: 2, a: 1.0, phi: 0 },
      { f: 5, a: 0.62, phi: 0.9 },
      { f: 7, a: 0.38, phi: -0.5 },
    ],
  },
  am: {
    label: 'Радиоволна',
    f0: 6,
    note: 'Так устроено AM-радио: есть несущая частота 6 и две боковые — 4 и 8. Поэтому на спектре три пика.',
    components: () => [
      { f: 4, a: 0.3, phi: 0.4 },
      { f: 6, a: 1.0, phi: 0.4 },
      { f: 8, a: 0.3, phi: 0.4 },
    ],
  },
  square: {
    label: 'Ступеньки',
    f0: 1,
    note: 'Прямоугольная волна собрана из нечётных частот 1, 3, 5, 7, 9. Чем выше частота, тем ниже пик.',
    components: () => {
      const out = [];
      for (let k = 1; k <= 9; k += 2) out.push({ f: k, a: 4 / (Math.PI * k), phi: -Math.PI / 2 });
      return out;
    },
  },
  saw: {
    label: 'Пила',
    f0: 1,
    note: 'У зубчатой волны есть все частоты от 1 до 8. Пики видны на каждой из них.',
    components: () => {
      const out = [];
      for (let k = 1; k <= 8; k++) out.push({ f: k, a: 2 / (Math.PI * k), phi: k % 2 === 1 ? -Math.PI / 2 : Math.PI / 2 });
      return out;
    },
  },
};

const wrap = {
  preset: 'tones',
  f: 2,
  cursor: 0.18,
  scan: false,
  scanClock: 0,
  sig: null,
};

let wrapOrbitSurface = null;
let wrapSignalSurface = null;
let wrapSpectrumSurface = null;

function wrapCoeff(f, sig) {
  const s = sig.samples;
  const N = s.length;
  let re = 0;
  let im = 0;
  for (let n = 0; n < N; n++) {
    const ang = (f * TAU * n) / N;
    re += s[n] * Math.cos(ang);
    im -= s[n] * Math.sin(ang);
  }
  re /= N;
  im /= N;
  return { re, im, mag: Math.hypot(re, im), phase: Math.atan2(im, re) };
}

function buildWrapSignal(name) {
  const preset = WRAP_PRESETS[name];
  const comps = preset.components();
  const N = WRAP_N;
  const samples = new Float64Array(N);
  let maxAbs = 1e-9;
  for (let n = 0; n < N; n++) {
    const t = (TAU * n) / N;
    const val = sumCos(comps, t);
    samples[n] = val;
    if (Math.abs(val) > maxAbs) maxAbs = Math.abs(val);
  }
  const sig = { comps, samples, maxAbs, curve: [], binMags: [], curveMax: 1 };
  const M = 180;
  for (let i = 0; i <= M; i++) {
    const f = (FMAX * i) / M;
    sig.curve.push({ f, mag: wrapCoeff(f, sig).mag });
  }
  for (let k = 0; k <= FMAX; k++) sig.binMags.push(wrapCoeff(k, sig).mag);
  let cm = 0;
  for (const p of sig.curve) if (p.mag > cm) cm = p.mag;
  for (const m of sig.binMags) if (m > cm) cm = m;
  sig.curveMax = cm || 1;
  wrap.sig = sig;
}

function pluralOb(n) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return 'оборотов';
  if (b === 1) return 'оборот';
  if (b >= 2 && b <= 4) return 'оборота';
  return 'оборотов';
}

function stopWrapScan() {
  if (!wrap.scan) return;
  wrap.scan = false;
  const btn = $('wrap-scan');
  if (btn) {
    btn.textContent = '▶ Перебирать частоты';
    btn.setAttribute('aria-pressed', 'false');
  }
}

function updateWrapReadout() {
  const sig = wrap.sig;
  if (!sig) return;
  const f = wrap.f;
  const coef = wrapCoeff(f, sig);
  let resonance = false;
  let bin = -1;
  const r = Math.round(f);
  if (Math.abs(f - r) <= 0.065 && r >= 0 && r <= FMAX) {
    const bm = sig.binMags[r];
    const left = r > 0 ? sig.binMags[r - 1] : 0;
    const right = r < FMAX ? sig.binMags[r + 1] : 0;
    if (bm > 0.06 * sig.curveMax && bm >= left * 0.985 && bm >= right * 0.985) {
      resonance = true;
      bin = r;
    }
  }
  const nearPeak = !resonance && coef.mag > 0.17 * sig.curveMax;

  $('wrap-hud-f').textContent = f.toFixed(2);
  $('wrap-hud-mag').textContent = coef.mag.toFixed(3);
  $('wrap-f-val').textContent = f.toFixed(2);
  const range = $('wrap-f');
  if (range && document.activeElement !== range) range.value = String(f);

  const card = $('wrap-resonance-card');
  const badge = $('wrap-resonance-badge');
  const explain = $('wrap-explain');
  $('wrap-resonance-f').textContent = `f = ${f.toFixed(2)}`;
  card.classList.toggle('is-resonance', resonance);

  if (resonance) {
    if (bin === 0) {
      badge.textContent = '● Есть отклик';
      explain.textContent = 'Сигнал почти не меняется во времени — это постоянная составляющая. Она тоже считается частотой (нулевой).';
    } else {
      badge.textContent = '● Есть такая частота';
      explain.textContent = `Совпадение! Сигнал делает ровно ${bin} ${pluralOb(bin)} за период, и все точки собираются с одной стороны. Значит, частота ${bin} точно есть в сигнале.`;
    }
  } else if (nearPeak) {
    badge.textContent = '≈ Почти попали';
    explain.textContent = 'Частота близка к нужной: точки уже собираются в дугу, а оранжевая точка отошла от центра. Подстройте ползунок чуть точнее.';
  } else {
    badge.textContent = '○ Такой частоты нет';
    explain.textContent = 'Точки кружатся в разные стороны и уравновешивают друг друга. Оранжевая точка почти в центре — значит, такой частоты в сигнале нет.';
  }
}

function setWrapF(value, opts = {}) {
  wrap.f = clamp(value, 0, FMAX);
  if (!opts.fromSlider) {
    const range = $('wrap-f');
    if (range) range.value = String(wrap.f);
  }
  updateWrapReadout();
  drawWrapSpectrum();
  drawWrapOrbit();
  drawWrapSignal();
}

function setWrapPreset(name) {
  if (!WRAP_PRESETS[name]) return;
  wrap.preset = name;
  stopWrapScan();
  document.querySelectorAll('#wrap-presets .preset-btn').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.wrapPreset === name);
  });
  $('wrap-signal-note').textContent = WRAP_PRESETS[name].note;
  buildWrapSignal(name);
  wrap.cursor = 0.18;
  setWrapF(WRAP_PRESETS[name].f0);
  drawWrapOrbit();
  drawWrapSignal();
}

function drawWrapSignal() {
  if (!wrapSignalSurface) return;
  const ctx = wrapSignalSurface.begin();
  if (!ctx) return;
  const C = getColors();
  const w = wrapSignalSurface.w;
  const h = wrapSignalSurface.h;
  const sig = wrap.sig;
  if (!sig) return;
  const plot = { x: 36, y: 12, w: w - 36 - 14, h: h - 12 - 24 };
  if (plot.w < 30 || plot.h < 20) return;
  const yLimit = sig.maxAbs * 1.18 || 1;
  const baseY = plot.y + plot.h / 2;
  const yScale = (plot.h / 2) / yLimit;

  drawGrid(ctx, plot, 4, 2, C.grid);

  const N = sig.samples.length;
  const xAt = (i) => plot.x + (plot.w * i) / (N - 1);
  const yAt = (val) => baseY - val * yScale;

  // Мягкая заливка
  ctx.beginPath();
  ctx.moveTo(xAt(0), baseY);
  for (let i = 0; i < N; i++) ctx.lineTo(xAt(i), yAt(sig.samples[i]));
  ctx.lineTo(xAt(N - 1), baseY);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, plot.y, 0, plot.y + plot.h);
  g.addColorStop(0, withAlpha(C.accent, 0.18));
  g.addColorStop(0.5, withAlpha(C.accent, 0.03));
  g.addColorStop(1, withAlpha(C.purple, 0.16));
  ctx.fillStyle = g;
  ctx.fill();

  // Кривая сигнала
  ctx.save();
  ctx.beginPath();
  ctx.rect(plot.x, plot.y, plot.w, plot.h);
  ctx.clip();
  ctx.beginPath();
  for (let i = 0; i < N; i++) {
    const x = xAt(i);
    const y = yAt(sig.samples[i]);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = C.accent;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Отсчёты-точки (редко, для фактуры)
  ctx.fillStyle = withAlpha(C.purple, 0.5);
  for (let i = 0; i < N; i += 24) {
    ctx.beginPath();
    ctx.arc(xAt(i), yAt(sig.samples[i]), 1.5, 0, TAU);
    ctx.fill();
  }

  // Курсор времени
  const u = wrap.cursor;
  const t = u * TAU;
  const cx = plot.x + u * plot.w;
  const val = sumCos(sig.comps, t);
  const cy = baseY - val * yScale;
  ctx.strokeStyle = withAlpha(C.text, 0.28);
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 4]);
  ctx.beginPath();
  ctx.moveTo(cx, plot.y);
  ctx.lineTo(cx, plot.y + plot.h);
  ctx.stroke();
  ctx.setLineDash([]);
  drawGlowDot(ctx, cx, cy, 4.2, C.accent, C.surface, C.accent);
  ctx.restore();

  // Подписи осей
  drawText(ctx, '0', plot.x, plot.y + plot.h + 15, { size: 9.5, mono: true, color: C.muted, align: 'center', alpha: 0.8 });
  drawText(ctx, 'π', plot.x + plot.w / 2, plot.y + plot.h + 15, { size: 9.5, mono: true, color: C.muted, align: 'center', alpha: 0.8 });
  drawText(ctx, '2π', plot.x + plot.w, plot.y + plot.h + 15, { size: 9.5, mono: true, color: C.muted, align: 'center', alpha: 0.8 });
  drawText(ctx, `+${sig.maxAbs.toFixed(1)}`, plot.x - 6, plot.y + 9, { size: 9, mono: true, color: C.muted, align: 'right', alpha: 0.7 });
  drawText(ctx, `−${sig.maxAbs.toFixed(1)}`, plot.x - 6, plot.y + plot.h - 1, { size: 9, mono: true, color: C.muted, align: 'right', alpha: 0.7 });
}

function drawWrapOrbit() {
  if (!wrapOrbitSurface) return;
  const ctx = wrapOrbitSurface.begin();
  if (!ctx) return;
  const C = getColors();
  const w = wrapOrbitSurface.w;
  const h = wrapOrbitSurface.h;
  const sig = wrap.sig;
  if (!sig) return;

  const cx = w / 2;
  const cy = h / 2 - 4;
  const R = Math.max(36, Math.min(w * 0.41, h * 0.35));
  const rMax = sig.maxAbs || 1;
  const k = R / rMax;
  const f = wrap.f;

  // Направляющие окружности и оси
  ctx.save();
  ctx.strokeStyle = C.axis;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - R - 18, cy);
  ctx.lineTo(cx + R + 18, cy);
  ctx.moveTo(cx, cy - R - 18);
  ctx.lineTo(cx, cy + R + 18);
  ctx.stroke();

  ctx.strokeStyle = withAlpha(C.muted, 0.28);
  ctx.setLineDash([5, 6]);
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = withAlpha(C.muted, 0.14);
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.5, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);

  // Лучи-ориентиры
  ctx.strokeStyle = withAlpha(C.muted, 0.12);
  ctx.beginPath();
  for (let i = 1; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    ctx.moveTo(cx + Math.cos(a) * R * 0.94, cy + Math.sin(a) * R * 0.94);
    ctx.lineTo(cx + Math.cos(a) * R * 1.03, cy + Math.sin(a) * R * 1.03);
  }
  ctx.stroke();
  ctx.restore();

  const N = sig.samples.length;
  const wrapPoint = (n) => {
    const t = (TAU * n) / N;
    const rad = sig.samples[n] * k;
    const ang = -f * t;
    return [cx + rad * Math.cos(ang), cy + rad * Math.sin(ang)];
  };

  // Полная намотанная кривая — призрачная
  ctx.save();
  ctx.beginPath();
  for (let n = 0; n < N; n++) {
    const [x, y] = wrapPoint(n);
    if (n === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = withAlpha(C.accent, 0.28);
  ctx.lineWidth = 1.4;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Яркий «прорисованный» участок до текущего времени
  const count = Math.floor(wrap.cursor * N);
  if (count > 1) {
    ctx.beginPath();
    for (let n = 0; n <= count; n++) {
      const [x, y] = wrapPoint(n);
      if (n === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = withAlpha(C.accent, 0.95);
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.shadowColor = withAlpha(C.accent, 0.35);
    ctx.shadowBlur = 7;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  // Точки-отсчёты
  ctx.fillStyle = withAlpha(C.accent, 0.42);
  for (let n = 0; n < N; n += 20) {
    const [x, y] = wrapPoint(n);
    ctx.beginPath();
    ctx.arc(x, y, 1.6, 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  // Голова пера в момент cursor
  const tNow = wrap.cursor * TAU;
  const sNow = sumCos(sig.comps, tNow);
  const headAng = -f * tNow;
  const hx = cx + sNow * k * Math.cos(headAng);
  const hy = cy + sNow * k * Math.sin(headAng);
  drawGlowDot(ctx, hx, hy, 4.4, C.accent, C.surface, C.accent);

  // Центр масс — коэффициент Фурье
  const coef = wrapCoeff(f, sig);
  const mx = cx + coef.re * k;
  const my = cy + coef.im * k;

  ctx.save();
  ctx.strokeStyle = withAlpha(C.amber, 0.3);
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(mx, my);
  ctx.stroke();
  ctx.strokeStyle = C.amber;
  ctx.lineWidth = 2.3;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(mx, my);
  ctx.stroke();
  ctx.restore();

  // Перекрестие в начале координат
  ctx.save();
  ctx.strokeStyle = withAlpha(C.muted, 0.75);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cx - 4, cy);
  ctx.lineTo(cx + 4, cy);
  ctx.moveTo(cx, cy - 4);
  ctx.lineTo(cx, cy + 4);
  ctx.stroke();
  ctx.restore();

  drawGlowDot(ctx, mx, my, 5.4, C.amber, C.surface, C.amber);

}

function drawWrapSpectrum() {
  if (!wrapSpectrumSurface) return;
  const ctx = wrapSpectrumSurface.begin();
  if (!ctx) return;
  const C = getColors();
  const w = wrapSpectrumSurface.w;
  const h = wrapSpectrumSurface.h;
  const sig = wrap.sig;
  if (!sig) return;
  const plot = { x: 34, y: 12, w: w - 34 - 14, h: h - 12 - 24 };
  if (plot.w < 30 || plot.h < 24) return;
  const yMax = sig.curveMax * 1.18 || 1;
  const baseY = plot.y + plot.h;
  const yAt = (m) => baseY - (m / yMax) * plot.h;
  const xAt = (f) => plot.x + (f / FMAX) * plot.w;

  // Горизонтальная сетка
  ctx.save();
  ctx.strokeStyle = C.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const frac of [0, 0.5, 1]) {
    const y = yAt(yMax * frac);
    ctx.moveTo(plot.x, y);
    ctx.lineTo(plot.x + plot.w, y);
  }
  ctx.stroke();
  ctx.restore();

  // Столбики на целых частотах
  const barW = clamp(plot.w / (FMAX + 1) * 0.3, 3, 9);
  for (let k = 0; k <= FMAX; k++) {
    const m = sig.binMags[k];
    const x = xAt(k) - barW / 2;
    const y = yAt(m);
    const bh = Math.max(0, baseY - y);
    if (bh < 0.8) continue;
    ctx.fillStyle = withAlpha(C.accent, 0.2);
    roundRectPath(ctx, x, y, barW, bh, Math.min(3, barW / 2));
    ctx.fill();
  }

  // Непрерывная кривая резонанса
  ctx.save();
  ctx.beginPath();
  sig.curve.forEach((p, i) => {
    const x = xAt(p.f);
    const y = yAt(p.mag);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.lineTo(xAt(FMAX), baseY);
  ctx.lineTo(xAt(0), baseY);
  ctx.closePath();
  const fillGrad = ctx.createLinearGradient(0, plot.y, 0, baseY);
  fillGrad.addColorStop(0, withAlpha(C.purple, 0.3));
  fillGrad.addColorStop(1, withAlpha(C.purple, 0.02));
  ctx.fillStyle = fillGrad;
  ctx.fill();

  ctx.beginPath();
  sig.curve.forEach((p, i) => {
    const x = xAt(p.f);
    const y = yAt(p.mag);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = C.purple;
  ctx.lineWidth = 2.1;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();

  // Точки на целых частотах
  for (let k = 0; k <= FMAX; k++) {
    const m = sig.binMags[k];
    if (m < 1e-4) continue;
    drawDot(ctx, xAt(k), yAt(m), 2.6, C.purple, C.surface, 1.5);
  }

  // Текущая частота
  const fx = xAt(wrap.f);
  const coef = wrapCoeff(wrap.f, sig);
  ctx.save();
  ctx.strokeStyle = withAlpha(C.amber, 0.85);
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(fx, plot.y);
  ctx.lineTo(fx, baseY);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
  drawGlowDot(ctx, fx, clamp(yAt(coef.mag), plot.y, baseY), 4.6, C.amber, C.surface, C.amber);

  // Подписи частот
  for (let k = 0; k <= FMAX; k++) {
    drawText(ctx, String(k), xAt(k), baseY + 15, {
      size: 9.5,
      mono: true,
      color: C.muted,
      align: 'center',
      alpha: 0.82,
    });
  }
}

function wrapFreqFromPointer(ev) {
  const canvas = $('wrap-spectrum-canvas');
  const rect = canvas.getBoundingClientRect();
  const plotX = 34;
  const plotW = Math.max(1, rect.width - 34 - 14);
  const u = clamp((ev.clientX - rect.left - plotX) / plotW, 0, 1);
  return u * FMAX;
}

function initWrap() {
  wrapOrbitSurface = new Surface($('wrap-orbit-canvas'), drawWrapOrbit);
  wrapSignalSurface = new Surface($('wrap-signal-canvas'), drawWrapSignal);
  wrapSpectrumSurface = new Surface($('wrap-spectrum-canvas'), drawWrapSpectrum);

  document.querySelectorAll('#wrap-presets .preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => setWrapPreset(btn.dataset.wrapPreset));
  });

  const fRange = $('wrap-f');
  fRange.addEventListener('input', () => {
    stopWrapScan();
    setWrapF(parseFloat(fRange.value) || 0, { fromSlider: true });
  });

  const scanBtn = $('wrap-scan');
  scanBtn.addEventListener('click', () => {
    wrap.scan = !wrap.scan;
    if (wrap.scan) {
      wrap.scanClock = Math.acos(clamp(1 - (2 * wrap.f) / FMAX, -1, 1));
      wakeAnimation();
    }
    scanBtn.textContent = wrap.scan ? '⏸ Остановить' : '▶ Перебирать частоты';
    scanBtn.setAttribute('aria-pressed', wrap.scan ? 'true' : 'false');
  });

  const specCanvas = $('wrap-spectrum-canvas');
  let draggingSpectrum = false;
  const pick = (ev) => {
    stopWrapScan();
    setWrapF(wrapFreqFromPointer(ev));
  };
  specCanvas.addEventListener('pointerdown', (ev) => {
    draggingSpectrum = true;
    try { specCanvas.setPointerCapture(ev.pointerId); } catch {}
    pick(ev);
    ev.preventDefault();
  });
  specCanvas.addEventListener('pointermove', (ev) => {
    if (draggingSpectrum) pick(ev);
  });
  const endDrag = (ev) => {
    draggingSpectrum = false;
    try { specCanvas.releasePointerCapture(ev.pointerId); } catch {}
  };
  specCanvas.addEventListener('pointerup', endDrag);
  specCanvas.addEventListener('pointercancel', endDrag);

  const wrapZone = document.querySelector('.wrap-grid');
  if (wrapZone) {
    let wheelAcc = 0;
    wrapZone.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      stopWrapScan();
      wheelAcc += ev.deltaY;
      if (Math.abs(wheelAcc) < 24) return;
      const dir = wheelAcc < 0 ? 1 : -1;
      wheelAcc = 0;
      const next = Math.round(clamp(wrap.f + dir * 0.05, 0, FMAX) * 100) / 100;
      if (next !== wrap.f) setWrapF(next);
    }, { passive: false });
  }

  setWrapPreset('tones');
}

/* =====================================================================
   LAB 03 — ФИЛЬТР: хирургия частот
   ===================================================================== */

const FILTER_MAX_K = 24;
const FILTER_F0 = 120;

const FILTER_BASE = [
  { k: 1, amp: 0.3, phase: 0 },
  { k: 2, amp: 0.22, phase: 0 },
  { k: 3, amp: 0.18, phase: 0 },
  { k: 4, amp: 0.52, phase: 0 },
  { k: 5, amp: 0.44, phase: 0 },
  { k: 6, amp: 0.4, phase: 0 },
  { k: 8, amp: 0.32, phase: 0 },
  { k: 16, amp: 0.34, phase: 0 },
  { k: 18, amp: 0.3, phase: 0 },
  { k: 20, amp: 0.26, phase: 0 },
  { k: 22, amp: 0.22, phase: 0 },
];

const NOISE_BINS = [9, 10, 11, 12, 13, 14];

function seeded(k, salt) {
  const x = Math.sin(k * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

const FILTER_NOISE = NOISE_BINS.map((k) => ({
  k,
  factor: 0.55 + 0.45 * seeded(k, 2),
  phase: seeded(k, 9) * TAU,
}));

const FILTER_SCENARIOS = {
  clean: { mode: 'low', cutoff: 8 },
  bass: { mode: 'low', cutoff: 3 },
  high: { mode: 'high', cutoff: 16 },
  band: { mode: 'band', cutoff: 17 },
};

const FILTER_MODES = {
  low: { label: 'Низкие ↓', min: 1, max: 24 },
  high: { label: 'Высокие ↑', min: 1, max: 24 },
  band: { label: 'Полоса ↔', min: 3, max: 22 },
};

const filterState = {
  mode: 'low',
  cutoff: 8,
  noise: 45,
  audioCtx: null,
  audioSource: null,
  audioGain: null,
  playing: null,
};

let filterWaveSurface = null;
let filterSpecSurface = null;

function filterKeeps(k, mode, c) {
  if (mode === 'low') return k <= c;
  if (mode === 'high') return k >= c;
  return Math.abs(k - c) <= 2;
}

function filterSnapshot() {
  const input = FILTER_BASE.map((c) => ({ ...c }));
  if (filterState.noise > 0) {
    const level = (filterState.noise / 100) * 0.48;
    FILTER_NOISE.forEach((n) => {
      input.push({ k: n.k, amp: level * n.factor, phase: n.phase, noise: true });
    });
  }
  input.sort((a, b) => a.k - b.k);
  const output = input.filter((c) => filterKeeps(c.k, filterState.mode, filterState.cutoff));
  let eIn = 0;
  let eOut = 0;
  let eNoiseIn = 0;
  let eNoiseOut = 0;
  input.forEach((c) => {
    eIn += c.amp * c.amp;
    if (c.noise) eNoiseIn += c.amp * c.amp;
  });
  output.forEach((c) => {
    eOut += c.amp * c.amp;
    if (c.noise) eNoiseOut += c.amp * c.amp;
  });
  return {
    input,
    output,
    energy: eIn > 1e-9 ? eOut / eIn : 0,
    noisePassed: eNoiseIn > 1e-9 ? eNoiseOut / eNoiseIn : 0,
    removed: input.length - output.length,
  };
}

function filterFreqText(k) {
  return `${k} · ${k * FILTER_F0} Гц`;
}

function filterNoteText(snap) {
  const { mode, cutoff } = filterState;
  const np = snap.noisePassed;
  if (mode === 'low') {
    if (cutoff <= 3) return 'Почти всё убрано: остался только низкий гул. Так пропадают и голос, и музыка.';
    if (cutoff <= 8) {
      return np > 0.02
        ? 'Шипение ещё немного проходит: сдвиньте линию к 8-й частоте.'
        : 'Шум убран, высокие звуки тоже. Остался чистый тёплый аккорд.';
    }
    if (cutoff <= 14) return 'Линия зашла в полосу шума: часть шипения ещё слышна. Верните её к 8-й частоте.';
    return 'Почти всё прошло: шум и высокие звуки на месте. Этот фильтр почти ничего не меняет.';
  }
  if (mode === 'high') {
    if (cutoff <= 8) return 'Низкие звуки убраны, но остались аккорд, шум и высокие. Двигайте линию правее.';
    if (cutoff <= 15) return np > 0.02
      ? 'Шум ещё частично проходит. Сдвиньте линию к 16-й частоте.'
      : 'Остались только высокие звуки: без баса, без аккорда и без шума.';
    return 'Остались самые высокие, «стеклянные» звуки — без баса, аккорда и шума.';
  }
  if (cutoff <= 7) return 'В серединке осталась только часть аккорда — звук стал тонким, как из телефона.';
  if (cutoff <= 14) return 'Линия попала на шум: аккорд почти исчез, слышно только шипение.';
  return 'В серединке остались высокие звуки — тонкий свист без баса и без шума.';
}

function updateAudioButtons() {
  document.querySelectorAll('.audio-btn').forEach((btn) => {
    const kind = btn.dataset.audio;
    const on = filterState.playing === kind;
    btn.classList.toggle('is-playing', on);
    btn.textContent = on ? `■ Стоп · ${btn.dataset.label}` : `▶ ${btn.dataset.label}`;
  });
  const ind = $('filter-sound-indicator');
  if (ind) {
    ind.textContent = filterState.playing === 'input'
      ? '♪ Звучит исходный сигнал'
      : filterState.playing === 'output'
        ? '♪ Звучит сигнал после фильтра'
        : '';
  }
}

function stopFilterAudio() {
  if (filterState.audioSource) {
    try { filterState.audioSource.stop(); } catch {}
    try { filterState.audioSource.disconnect(); } catch {}
    filterState.audioSource = null;
  }
  if (filterState.audioGain) {
    try { filterState.audioGain.disconnect(); } catch {}
    filterState.audioGain = null;
  }
  filterState.playing = null;
  updateAudioButtons();
}

function getAudioContext() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!filterState.audioCtx) filterState.audioCtx = new AC();
  return filterState.audioCtx;
}

function toggleFilterAudio(kind) {
  if (filterState.playing === kind) {
    stopFilterAudio();
    return;
  }
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    try { ctx.resume().catch(() => {}); } catch {}
  }
  stopFilterAudio();
  const snap = filterSnapshot();
  const comps = kind === 'input' ? snap.input : snap.output;
  if (!comps.length) {
    const ind = $('filter-sound-indicator');
    if (ind) ind.textContent = 'Тишина: фильтр убрал все частоты';
    return;
  }
  const sr = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, sr, sr);
  const data = buffer.getChannelData(0);
  let energy = 0;
  comps.forEach((c) => { energy += (c.amp * c.amp) / 2; });
  const rms = Math.sqrt(energy) || 1;
  const gain = 0.22 / rms;
  for (let i = 0; i < sr; i++) {
    const t = i / sr;
    let v = 0;
    for (let j = 0; j < comps.length; j++) {
      const c = comps[j];
      v += c.amp * Math.cos(TAU * c.k * FILTER_F0 * t + c.phase);
    }
    data[i] = v * gain;
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(1, ctx.currentTime + 0.03);
  src.connect(g);
  g.connect(ctx.destination);
  src.start();
  filterState.audioSource = src;
  filterState.audioGain = g;
  filterState.playing = kind;
  updateAudioButtons();
}

function updateFilterUI(snap) {
  const s = snap || filterSnapshot();
  const info = FILTER_MODES[filterState.mode];
  const c = filterState.cutoff;

  const cutText = filterFreqText(c);
  $('filter-cut-readout').textContent = cutText;
  $('filter-cut-slider-val').textContent = cutText;
  const chipLabel = $('filter-cut-chip-label');
  const sliderLabel = $('filter-cut-label');
  if (chipLabel) chipLabel.textContent = filterState.mode === 'low' ? 'Оставляем до' : filterState.mode === 'high' ? 'Оставляем с' : 'Центр полосы';
  if (sliderLabel) sliderLabel.textContent = filterState.mode === 'low' ? 'Оставляем до частоты' : filterState.mode === 'high' ? 'Оставляем с частоты' : 'Центр полосы';
  $('filter-energy-readout').textContent = `${Math.round(s.energy * 100)}%`;
  $('filter-cut-count').textContent = `${s.removed} из ${s.input.length}`;
  $('filter-noise-val').textContent = `${filterState.noise}%`;
  $('filter-note').textContent = filterNoteText(s);

  document.querySelectorAll('#filter-mode .seg-btn').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.mode === filterState.mode);
  });

  let scenarioActive = null;
  Object.entries(FILTER_SCENARIOS).forEach(([name, sc]) => {
    if (sc.mode === filterState.mode && sc.cutoff === filterState.cutoff) scenarioActive = name;
  });
  document.querySelectorAll('#filter-scenarios .preset-btn').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.scenario === scenarioActive);
  });

  const cutRange = $('filter-cut');
  cutRange.min = String(info.min);
  cutRange.max = String(info.max);
  cutRange.value = String(c);
  const nRange = $('filter-noise');
  if (document.activeElement !== nRange) nRange.value = String(filterState.noise);
}

function drawFilterWave() {
  if (!filterWaveSurface) return;
  const ctx = filterWaveSurface.begin();
  if (!ctx) return;
  const C = getColors();
  const w = filterWaveSurface.w;
  const h = filterWaveSurface.h;
  const snap = filterSnapshot();
  const plot = { x: 36, y: 14, w: w - 36 - 14, h: h - 14 - 24 };
  if (plot.w < 30 || plot.h < 30) return;

  const M = 560;
  const inVals = new Float64Array(M + 1);
  const outVals = new Float64Array(M + 1);
  let maxAbs = 0.2;
  for (let i = 0; i <= M; i++) {
    const t = (TAU * i) / M;
    let a = 0;
    let b = 0;
    for (let j = 0; j < snap.input.length; j++) {
      const c = snap.input[j];
      const v = c.amp * Math.cos(c.k * t + c.phase);
      a += v;
      if (filterKeeps(c.k, filterState.mode, filterState.cutoff)) b += v;
    }
    inVals[i] = a;
    outVals[i] = b;
    if (Math.abs(a) > maxAbs) maxAbs = Math.abs(a);
    if (Math.abs(b) > maxAbs) maxAbs = Math.abs(b);
  }
  const yLimit = maxAbs * 1.12;
  const baseY = plot.y + plot.h / 2;
  const yScale = (plot.h / 2) / yLimit;
  const xAt = (i) => plot.x + (plot.w * i) / M;
  const yAt = (val) => baseY - val * yScale;

  drawGrid(ctx, plot, 4, 4, C.grid);
  ctx.save();
  ctx.strokeStyle = C.axis;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(plot.x, baseY);
  ctx.lineTo(plot.x + plot.w, baseY);
  ctx.stroke();

  ctx.beginPath();
  ctx.rect(plot.x, plot.y, plot.w, plot.h);
  ctx.clip();

  // Заливка под выходным сигналом
  ctx.beginPath();
  ctx.moveTo(xAt(0), baseY);
  for (let i = 0; i <= M; i++) ctx.lineTo(xAt(i), yAt(outVals[i]));
  ctx.lineTo(xAt(M), baseY);
  ctx.closePath();
  const fill = ctx.createLinearGradient(0, plot.y, 0, plot.y + plot.h);
  fill.addColorStop(0, withAlpha(C.accent, 0.14));
  fill.addColorStop(0.5, withAlpha(C.accent, 0.025));
  fill.addColorStop(1, withAlpha(C.purple, 0.12));
  ctx.fillStyle = fill;
  ctx.fill();

  // Вход с шумом
  ctx.beginPath();
  for (let i = 0; i <= M; i++) {
    const x = xAt(i);
    const y = yAt(inVals[i]);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = withAlpha(C.coral, 0.55);
  ctx.lineWidth = 1.25;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Выход после фильтра
  ctx.beginPath();
  for (let i = 0; i <= M; i++) {
    const x = xAt(i);
    const y = yAt(outVals[i]);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  const lineGrad = ctx.createLinearGradient(plot.x, 0, plot.x + plot.w, 0);
  lineGrad.addColorStop(0, C.accent);
  lineGrad.addColorStop(1, C.purple);
  ctx.strokeStyle = lineGrad;
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';
  ctx.shadowColor = withAlpha(C.accent, 0.3);
  ctx.shadowBlur = 7;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.restore();

  drawText(ctx, '0', plot.x, plot.y + plot.h + 16, { size: 9.5, mono: true, color: C.muted, align: 'center', alpha: 0.8 });
  drawText(ctx, 'π', plot.x + plot.w / 2, plot.y + plot.h + 16, { size: 9.5, mono: true, color: C.muted, align: 'center', alpha: 0.8 });
  drawText(ctx, '2π', plot.x + plot.w, plot.y + plot.h + 16, { size: 9.5, mono: true, color: C.muted, align: 'center', alpha: 0.8 });
  drawText(ctx, `+${maxAbs.toFixed(1)}`, plot.x - 6, plot.y + 9, { size: 9, mono: true, color: C.muted, align: 'right', alpha: 0.7 });
  drawText(ctx, `−${maxAbs.toFixed(1)}`, plot.x - 6, plot.y + plot.h - 1, { size: 9, mono: true, color: C.muted, align: 'right', alpha: 0.7 });
}

function filterCutFromPointer(ev) {
  const canvas = $('filter-spec-canvas');
  const rect = canvas.getBoundingClientRect();
  const plotX = 34;
  const plotW = Math.max(1, rect.width - 34 - 14);
  const slot = plotW / FILTER_MAX_K;
  const x = ev.clientX - rect.left - plotX;
  const u = x / slot;
  const mode = filterState.mode;
  let c;
  if (mode === 'low') c = Math.ceil(u - 1e-6);
  else if (mode === 'high') c = Math.floor(u + 1e-6) + 1;
  else c = Math.round(u + 0.5 - 1e-6);
  const info = FILTER_MODES[mode];
  return clamp(c, info.min, info.max);
}

function drawFilterSpec() {
  if (!filterSpecSurface) return;
  const ctx = filterSpecSurface.begin();
  if (!ctx) return;
  const C = getColors();
  const w = filterSpecSurface.w;
  const h = filterSpecSurface.h;
  const snap = filterSnapshot();
  const plot = { x: 34, y: 26, w: w - 34 - 14, h: h - 26 - 26 };
  if (plot.w < 30 || plot.h < 30) return;

  const slot = plot.w / FILTER_MAX_K;
  const baseY = plot.y + plot.h;
  const cx = (k) => plot.x + (k - 0.5) * slot;

  const maxAmp = Math.max(0.05, ...snap.input.map((c) => c.amp));
  const yMax = maxAmp * 1.14;
  const yAt = (a) => baseY - (a / yMax) * plot.h;

  // Легенда внутри канваса
  ctx.fillStyle = withAlpha(C.accent, 0.9);
  roundRectPath(ctx, plot.x, 9, 9, 9, 2.5);
  ctx.fill();
  drawText(ctx, 'осталось', plot.x + 13, 17, { size: 9.5, color: C.muted });
  ctx.fillStyle = withAlpha(C.coral, 0.65);
  roundRectPath(ctx, plot.x + 68, 9, 9, 9, 2.5);
  ctx.fill();
  drawText(ctx, 'убрано', plot.x + 81, 17, { size: 9.5, color: C.muted });

  // Горизонтальная сетка
  ctx.save();
  ctx.strokeStyle = C.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const frac of [0, 0.5, 1]) {
    const y = yAt(yMax * frac);
    ctx.moveTo(plot.x, y);
    ctx.lineTo(plot.x + plot.w, y);
  }
  ctx.stroke();
  ctx.strokeStyle = C.axis;
  ctx.beginPath();
  ctx.moveTo(plot.x, baseY);
  ctx.lineTo(plot.x + plot.w, baseY);
  ctx.stroke();
  ctx.restore();

  // Сначала призрачные входные столбцы (срезанные останутся коралловыми)
  const barW = Math.max(3, slot * 0.58);
  snap.input.forEach((c) => {
    const x = cx(c.k) - barW / 2;
    const y = yAt(c.amp);
    const bh = Math.max(0, baseY - y);
    if (bh < 0.5) return;
    ctx.fillStyle = withAlpha(C.coral, c.noise ? 0.42 : 0.3);
    roundRectPath(ctx, x, y, barW, bh, Math.min(3, barW / 2));
    ctx.fill();
  });

  // Выходные столбцы
  const grad = ctx.createLinearGradient(plot.x, 0, plot.x + plot.w, 0);
  grad.addColorStop(0, C.accent);
  grad.addColorStop(0.5, C.purple);
  grad.addColorStop(1, C.emerald);
  snap.output.forEach((c) => {
    const x = cx(c.k) - barW / 2;
    const y = yAt(c.amp);
    const bh = Math.max(0, baseY - y);
    if (bh < 0.5) return;
    ctx.fillStyle = grad;
    roundRectPath(ctx, x, y, barW, bh, Math.min(3, barW / 2));
    ctx.fill();
  });

  // Затемнение срезанных областей и линия среза
  const mode = filterState.mode;
  const cut = filterState.cutoff;
  const shade = withAlpha(C.coral, 0.07);
  let xLine;
  let xL = plot.x;
  let xR = plot.x + plot.w;
  if (mode === 'low') {
    xLine = plot.x + cut * slot;
    if (xLine < plot.x + plot.w - 0.5) {
      ctx.fillStyle = shade;
      ctx.fillRect(xLine, plot.y, plot.x + plot.w - xLine, plot.h);
    }
    xL = xLine;
    xR = xLine;
  } else if (mode === 'high') {
    xLine = plot.x + (cut - 1) * slot;
    if (xLine > plot.x + 0.5) {
      ctx.fillStyle = shade;
      ctx.fillRect(plot.x, plot.y, xLine - plot.x, plot.h);
    }
    xL = xLine;
    xR = xLine;
  } else {
    xL = plot.x + (cut - 3) * slot;
    xR = plot.x + (cut + 2) * slot;
    xLine = (xL + xR) / 2;
    ctx.fillStyle = shade;
    ctx.fillRect(plot.x, plot.y, Math.max(0, xL - plot.x), plot.h);
    ctx.fillRect(xR, plot.y, Math.max(0, plot.x + plot.w - xR), plot.h);
    // Подсветка полосы пропускания
    ctx.fillStyle = withAlpha(C.accent, 0.055);
    ctx.fillRect(xL, plot.y, xR - xL, plot.h);
  }

  const lineColor = C.coral;
  ctx.save();
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = 1.8;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(xLine, plot.y - 2);
  ctx.lineTo(xLine, baseY);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Ручка на линии среза
  ctx.save();
  ctx.shadowColor = C.coral;
  ctx.shadowBlur = 8;
  drawDot(ctx, xLine, plot.y - 2, 5.4, C.coral, C.surface, 2);
  ctx.restore();
  if (mode === 'band') {
    ctx.save();
    ctx.strokeStyle = withAlpha(C.accent, 0.6);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(xL, plot.y - 2);
    ctx.lineTo(xL, baseY);
    ctx.moveTo(xR, plot.y - 2);
    ctx.lineTo(xR, baseY);
    ctx.stroke();
    ctx.restore();
  }

  // Подписи гармоник
  const ticks = [1, 4, 8, 12, 16, 20, 24];
  ticks.forEach((k) => {
    drawText(ctx, String(k), cx(k), baseY + 15, { size: 9.5, mono: true, color: C.muted, align: 'center', alpha: 0.82 });
  });
}

function updateFilter() {
  stopFilterAudio();
  const snap = filterSnapshot();
  updateFilterUI(snap);
  drawFilterWave();
  drawFilterSpec();
}

function applyFilterScenario(name) {
  const sc = FILTER_SCENARIOS[name];
  if (!sc) return;
  filterState.mode = sc.mode;
  filterState.cutoff = sc.cutoff;
  updateFilter();
}

function setFilterMode(mode) {
  if (!FILTER_MODES[mode]) return;
  filterState.mode = mode;
  const info = FILTER_MODES[mode];
  filterState.cutoff = clamp(filterState.cutoff, info.min, info.max);
  updateFilter();
}

function initFilter() {
  filterWaveSurface = new Surface($('filter-wave-canvas'), drawFilterWave);
  filterSpecSurface = new Surface($('filter-spec-canvas'), drawFilterSpec);

  document.querySelectorAll('#filter-scenarios .preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyFilterScenario(btn.dataset.scenario));
  });
  document.querySelectorAll('#filter-mode .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => setFilterMode(btn.dataset.mode));
  });
  $('filter-cut').addEventListener('input', (e) => {
    filterState.cutoff = clamp(parseInt(e.target.value, 10) || 1, FILTER_MODES[filterState.mode].min, FILTER_MODES[filterState.mode].max);
    updateFilter();
  });
  $('filter-noise').addEventListener('input', (e) => {
    filterState.noise = clamp(parseInt(e.target.value, 10) || 0, 0, 100);
    updateFilter();
  });

  const specCanvas = $('filter-spec-canvas');
  let dragging = false;
  const pick = (ev) => {
    const c = filterCutFromPointer(ev);
    if (c !== filterState.cutoff) {
      filterState.cutoff = c;
      updateFilter();
    }
  };
  specCanvas.addEventListener('pointerdown', (ev) => {
    dragging = true;
    try { specCanvas.setPointerCapture(ev.pointerId); } catch {}
    pick(ev);
    ev.preventDefault();
  });
  specCanvas.addEventListener('pointermove', (ev) => {
    if (dragging) pick(ev);
  });
  const end = (ev) => {
    dragging = false;
    try { specCanvas.releasePointerCapture(ev.pointerId); } catch {}
  };
  specCanvas.addEventListener('pointerup', end);
  specCanvas.addEventListener('pointercancel', end);

  let filterWheelAcc = 0;
  document.querySelectorAll('.filter-wave-wrap, .filter-spec-wrap').forEach((zone) => {
    zone.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      filterWheelAcc += ev.deltaY;
      if (Math.abs(filterWheelAcc) < 24) return;
      const dir = filterWheelAcc < 0 ? 1 : -1;
      filterWheelAcc = 0;
      const info = FILTER_MODES[filterState.mode];
      const next = clamp(filterState.cutoff + dir, info.min, info.max);
      if (next === filterState.cutoff) return;
      filterState.cutoff = next;
      updateFilter();
    }, { passive: false });
  });

  document.querySelectorAll('.audio-btn').forEach((btn) => {
    btn.dataset.label = btn.dataset.audio === 'input' ? 'Как было' : 'Как стало';
    btn.addEventListener('click', () => toggleFilterAudio(btn.dataset.audio));
  });
  if (!(window.AudioContext || window.webkitAudioContext)) {
    document.querySelectorAll('.audio-btn').forEach((btn) => {
      btn.disabled = true;
      btn.title = 'Браузер не поддерживает Web Audio';
    });
  }

  updateFilter();
}

/* =====================================================================
   QUIZ
   ===================================================================== */

const QUIZ = [
  {
    q: 'Чистый тон 440 Гц звучит бесконечно долго. Что покажет идеальный спектр?',
    options: ['Широкую полосу вокруг 440 Гц', 'Один пик ровно на 440 Гц', 'Ровную линию на всех частотах'],
    correct: 1,
    explain: 'Бесконечная синусоида — это ровно одна частота. Но если взять короткий отрезок, пик уширится: чем короче окно, тем шире спектр.',
  },
  {
    q: 'Сигнал задержали на 1 секунду, не меняя его форму. Что изменилось в спектре?',
    options: ['Все амплитуды выросли', 'Все частоты сдвинулись на 1 Гц', 'Только фазы: громкость частот та же'],
    correct: 2,
    explain: 'Задержка не меняет набор частот и их силу — она лишь сдвигает волны во времени. Поэтому меняются только фазы.',
  },
  {
    q: 'Что произойдёт с сигналом, если оставить в спектре только низкие частоты?',
    options: ['Он станет гладким, резкие скачки сгладятся', 'Он начнёт звучать быстрее', 'Исчезнут все частоты ниже среза'],
    correct: 0,
    explain: 'Высокие частоты отвечают за быстрые изменения и детали. Без них остаётся плавная основа — как в опыте 3 при срезе после 8-й частоты.',
  },
  {
    q: 'Прямоугольный импульс сделали в 2 раза короче. Что произошло с шириной его спектра?',
    options: ['Он стал в 2 раза уже', 'Ширина не изменилась', 'Он стал примерно в 2 раза шире'],
    correct: 2,
    explain: 'Короче импульс — шире спектр. Чем быстрее сигнал меняется во времени, тем больше частот нужно, чтобы его описать.',
  },
];

const quizState = { answers: QUIZ.map(() => null) };
const QUIZ_LETTERS = ['А', 'Б', 'В', 'Г'];

function quizScore() {
  let n = 0;
  quizState.answers.forEach((a, i) => {
    if (a !== null && a === QUIZ[i].correct) n++;
  });
  return n;
}

function updateQuizScore() {
  $('quiz-score').textContent = `${quizScore()} / ${QUIZ.length}`;
}

function renderQuiz() {
  const wrapEl = $('quiz-list');
  wrapEl.innerHTML = '';
  QUIZ.forEach((item, qi) => {
    const answer = quizState.answers[qi];
    const answered = answer !== null;
    const isCorrect = answered && answer === item.correct;
    const card = document.createElement('article');
    card.className = `quiz-item${answered ? (isCorrect ? ' is-correct' : ' is-wrong') : ''}`;

    const q = document.createElement('div');
    q.className = 'quiz-q';
    const num = document.createElement('span');
    num.className = 'quiz-q-num';
    num.textContent = String(qi + 1).padStart(2, '0');
    const qText = document.createElement('span');
    qText.textContent = item.q;
    q.append(num, qText);

    const opts = document.createElement('div');
    opts.className = 'quiz-options';
    item.options.forEach((text, oi) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quiz-opt';
      btn.disabled = answered;
      const mark = document.createElement('span');
      mark.className = 'opt-mark';
      mark.textContent = QUIZ_LETTERS[oi];
      const label = document.createElement('span');
      label.textContent = text;
      btn.append(mark, label);
      if (answered) {
        if (oi === item.correct) {
          btn.classList.add('is-correct');
          mark.textContent = '✓';
        } else if (oi === answer) {
          btn.classList.add('is-wrong');
          mark.textContent = '✕';
        } else {
          btn.classList.add('is-dim');
        }
      }
      btn.addEventListener('click', () => {
        if (quizState.answers[qi] !== null) return;
        quizState.answers[qi] = oi;
        updateQuizScore();
        renderQuiz();
        const itemEl = wrapEl.children[qi];
        const explainEl = itemEl && itemEl.querySelector('.quiz-explain');
        if (explainEl) explainEl.classList.add('is-shown');
      });
      opts.appendChild(btn);
    });

    const explain = document.createElement('div');
    explain.className = `quiz-explain${answered ? ' is-shown' : ''}`;
    const strong = document.createElement('strong');
    strong.textContent = isCorrect ? 'Верно! ' : 'Не совсем. ';
    explain.append(strong);
    const explainBody = document.createElement('span');
    explainBody.innerHTML = item.explain;
    explain.append(explainBody);

    card.append(q, opts, explain);
    wrapEl.appendChild(card);
  });
  updateQuizScore();
}

function initQuiz() {
  $('quiz-list').setAttribute('aria-live', 'polite');
  $('quiz-score').setAttribute('aria-live', 'polite');
  $('quiz-reset').addEventListener('click', () => {
    quizState.answers = QUIZ.map(() => null);
    renderQuiz();
  });
  renderQuiz();
}

/* =====================================================================
   Шпаргалка: «детектор Фурье» на четырёх точках
   ===================================================================== */

function initDftDemo() {
  const root = $('dft-demo');
  if (!root) return;
  const signal = [4, 2, -2, -4];
  const waves = {
    slow: {
      wave: [1, 1, -1, -1],
      verdict: 'Детектор угадал! Медленной волны в звуке ровно 3. Минус на минус дал плюс: −2 × (−1) = 2.',
    },
    fast: {
      wave: [1, -1, 1, -1],
      verdict: 'Снова в точку! Быстрой волны в звуке ровно 1.',
    },
    none: {
      wave: [1, -1, -1, 1],
      verdict: 'Сумма обнулилась: 0 / 4 = 0. Значит, такой волны в звуке нет.',
    },
  };
  const rowsEl = $('dft-rows');
  const sumEl = $('dft-sum');
  const resEl = $('dft-result');
  const verdictEl = $('dft-verdict');
  if (!rowsEl || !sumEl || !resEl || !verdictEl) return;

  const fmt = (v) => (v < 0 ? `−${Math.abs(v)}` : `${v}`);
  const expr = (vals) =>
    vals.map((v, i) => (i === 0 ? fmt(v) : v < 0 ? ` − ${Math.abs(v)}` : ` + ${v}`)).join('');

  function render(key) {
    const def = waves[key];
    if (!def) return;
    const products = signal.map((v, i) => v * def.wave[i]);
    rowsEl.innerHTML = '';
    products.forEach((p, i) => {
      const row = document.createElement('div');
      row.className = 'dft-row' + (p === 0 ? ' is-zero' : '');
      const cells = [`${i + 1}-я`, fmt(signal[i]), fmt(def.wave[i]), fmt(p)];
      cells.forEach((text, ci) => {
        const cell = document.createElement('span');
        cell.textContent = text;
        if (ci === 3) cell.className = 'dft-prod';
        row.appendChild(cell);
      });
      rowsEl.appendChild(row);
    });
    const sum = products.reduce((a, b) => a + b, 0);
    sumEl.textContent = `${expr(products)} = ${fmt(sum)}`;
    resEl.textContent = `${fmt(sum)} / 4 = ${fmt(sum / 4)}`;
    verdictEl.textContent = def.verdict;
    root.querySelectorAll('.dft-tab').forEach((btn) => {
      const on = btn.dataset.dftWave === key;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  root.querySelectorAll('.dft-tab').forEach((btn) => {
    btn.addEventListener('click', () => render(btn.dataset.dftWave));
  });
  render('slow');
}

/* =====================================================================
   Тема, общий цикл анимации (запускается только по действию пользователя)
   ===================================================================== */

let lastTime = performance.now();
let rafId = 0;

function renderAll() {
  drawSynth();
  drawWrapSignal();
  drawWrapOrbit();
  drawWrapSpectrum();
  drawFilterWave();
  drawFilterSpec();
}

function applyTheme(theme) {
  document.body.setAttribute('data-theme', theme === 'dark' ? 'dark' : 'light');
  colorCache = null;
  try {
    localStorage.setItem('la_theme_v1', theme);
  } catch {}
  renderAll();
}

function initTheme() {
  let saved = null;
  try {
    saved = localStorage.getItem('la_theme_v1');
  } catch {}
  if (saved === 'dark' || saved === 'light') {
    document.body.setAttribute('data-theme', saved);
  }
  colorCache = null;
  const toggle = $('theme-toggle');
  if (!toggle) return;
  toggle.addEventListener('click', () => {
    const cur = document.body.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  });
}

function wakeAnimation() {
  if (rafId) return;
  lastTime = performance.now();
  rafId = requestAnimationFrame(frame);
}

function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;
  let active = false;

  if (synthSurface && synth.playing) {
    synth.phase = (synth.phase + dt * synth.speed) % 1;
    updateSynthPhaseUI();
    drawSynth();
    active = true;
  }

  if (wrapOrbitSurface && wrap.scan) {
    wrap.scanClock += dt * 0.92;
    const f = FMAX * (0.5 - 0.5 * Math.cos(wrap.scanClock));
    setWrapF(f);
    active = true;
  }

  rafId = active ? requestAnimationFrame(frame) : 0;
}

function centerLabNav() {
  const nav = document.querySelector('.lab-nav-inner');
  if (!nav) return;
  const active = nav.querySelector('.lab-nav-link.is-active');
  if (!active) return;
  const navRect = nav.getBoundingClientRect();
  const activeRect = active.getBoundingClientRect();
  const delta = (activeRect.left + activeRect.width / 2) - (navRect.left + navRect.width / 2);
  nav.scrollLeft = Math.max(0, nav.scrollLeft + delta);
}

function init() {
  initTheme();
  requestAnimationFrame(centerLabNav);
  window.addEventListener('resize', () => requestAnimationFrame(centerLabNav));
  if ($('lab-synth')) initSynth();
  if ($('lab-analyze')) initWrap();
  if ($('lab-filter')) initFilter();
  if ($('quiz')) initQuiz();
  if ($('dft-demo')) initDftDemo();

  document.addEventListener('visibilitychange', () => {
    lastTime = performance.now();
    if (document.hidden && $('lab-filter')) stopFilterAudio();
  });

  renderAll();
}

init();
