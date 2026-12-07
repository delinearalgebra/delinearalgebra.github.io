import { classifyQuadraticForm, formatNum } from './math.js';

// Box-Muller normal sampler
export function generateStandardNormals(count = 260) {
  const pts = [];
  for (let i = 0; i < count; i++) {
    const u1 = Math.max(1e-7, Math.random());
    const u2 = Math.random();
    const r = Math.sqrt(-2 * Math.log(u1));
    const ang = 2 * Math.PI * u2;
    pts.push({ zx: r * Math.cos(ang), zy: r * Math.sin(ang) });
  }
  return pts;
}

export function buildGaussianParams({ muX, muY, sigmaX, sigmaY, rho }) {
  const sx = Math.max(0.2, sigmaX);
  const sy = Math.max(0.2, sigmaY);
  const r = Math.max(-0.96, Math.min(0.96, rho));

  const s00 = sx * sx;
  const s11 = sy * sy;
  const s01 = r * sx * sy;
  const Sigma = [s00, s01, s01, s11];

  const detS = s00 * s11 - s01 * s01;
  const invDet = 1 / Math.max(1e-8, detS);
  const InvSigma = [s11 * invDet, -s01 * invDet, -s01 * invDet, s00 * invDet];

  // Cholesky L such that L * L^T = Sigma
  const l10 = r * sy;
  const l11 = sy * Math.sqrt(Math.max(1e-6, 1 - r * r));
  const L = [sx, 0, l10, l11];

  const eig = classifyQuadraticForm(Sigma);
  const peakPdf = 1 / (2 * Math.PI * Math.sqrt(Math.max(1e-8, detS)));

  return {
    muX,
    muY,
    sigmaX: sx,
    sigmaY: sy,
    rho: r,
    Sigma,
    InvSigma,
    L,
    det: detS,
    l1: Math.max(1e-6, eig.l1),
    l2: Math.max(1e-6, eig.l2),
    q1: eig.q1,
    q2: eig.q2,
    peakPdf,
  };
}

export function mahalanobisSq(g, x, y) {
  const dx = x - g.muX;
  const dy = y - g.muY;
  return (
    g.InvSigma[0] * dx * dx +
    2 * g.InvSigma[1] * dx * dy +
    g.InvSigma[3] * dy * dy
  );
}

export function gaussianPdf2D(g, x, y) {
  const d2 = mahalanobisSq(g, x, y);
  return g.peakPdf * Math.exp(-0.5 * d2);
}

export function conditionalYGivenX(g, x0) {
  const condMean = g.muY + g.rho * (g.sigmaY / g.sigmaX) * (x0 - g.muX);
  const condStd = g.sigmaY * Math.sqrt(Math.max(1e-6, 1 - g.rho * g.rho));
  return { mean: condMean, std: condStd };
}

export function paramsFromMatrixA(A) {
  const s00 = Math.max(0.05, A[0] * A[0] + A[1] * A[1]);
  const s11 = Math.max(0.05, A[2] * A[2] + A[3] * A[3]);
  const s01 = A[0] * A[2] + A[1] * A[3];
  const sx = Math.sqrt(s00);
  const sy = Math.sqrt(s11);
  const rho = Math.max(-0.95, Math.min(0.95, s01 / (sx * sy)));
  return {
    sigmaX: Math.min(2.2, Math.max(0.25, sx)),
    sigmaY: Math.min(2.2, Math.max(0.25, sy)),
    rho,
  };
}

export class Gauss2DCanvas {
  constructor(canvasEl, callbacks = {}) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');
    this.callbacks = callbacks;

    this.state = {
      muX: 0,
      muY: 0,
      sigmaX: 1.15,
      sigmaY: 0.9,
      rho: 0.68,
      probeX: 1.25,
      probeY: 0.85,
      sliceX: 0.8,
      showSlice: false,
      showScatter: true,
      showMarginals: true,
      zoom: 1,
      theme: 'light',
      samples: generateStandardNormals(260),
    };

    this.anim = {
      muX: this.state.muX,
      muY: this.state.muY,
      sigmaX: this.state.sigmaX,
      sigmaY: this.state.sigmaY,
      rho: this.state.rho,
      zoom: this.state.zoom,
    };

    this.width = 0;
    this.height = 0;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.dragTarget = null; // 'mu' | 'probe' | 'slice' | null
    this.hoverTarget = null;
    this.pointers = new Map();
    this.pinchLastDist = null;
    this._raf = null;

    this._setupResizeObserver();
    this._setupPointer();
  }

  _ensureLoop() {
    if (this._raf) return;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const k = 1 - Math.exp(-18 * dt);
      let moving = false;

      for (const key of ['muX', 'muY', 'sigmaX', 'sigmaY', 'rho', 'zoom']) {
        const diff = this.state[key] - this.anim[key];
        if (Math.abs(diff) > 0.0008) {
          this.anim[key] += diff * k;
          moving = true;
        } else {
          this.anim[key] = this.state[key];
        }
      }

      this.render();
      if (moving) {
        this._raf = requestAnimationFrame(tick);
      } else {
        this._raf = null;
      }
    };
    this._raf = requestAnimationFrame(tick);
  }

  setState(partial, immediate = false) {
    Object.assign(this.state, partial);
    if (immediate) {
      for (const key of ['muX', 'muY', 'sigmaX', 'sigmaY', 'rho', 'zoom']) {
        if (partial[key] !== undefined) this.anim[key] = partial[key];
      }
      this.render();
      return;
    }
    this._ensureLoop();
  }

  resample() {
    this.state.samples = generateStandardNormals(260);
    this.render();
    return this.state.samples;
  }

  getPixelsPerUnit() {
    const minDim = Math.min(this.width, this.height);
    return (minDim / 7.2) * this.anim.zoom;
  }

  worldToScreen(wx, wy) {
    const ppu = this.getPixelsPerUnit();
    return {
      x: this.width * 0.5 + wx * ppu,
      y: this.height * 0.5 - wy * ppu,
    };
  }

  screenToWorld(sx, sy) {
    const ppu = this.getPixelsPerUnit();
    return {
      x: (sx - this.width * 0.5) / ppu,
      y: -(sy - this.height * 0.5) / ppu,
    };
  }

  _setupResizeObserver() {
    const update = () => {
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      this.width = rect.width;
      this.height = rect.height;
      this.canvas.width = Math.round(rect.width * this.dpr);
      this.canvas.height = Math.round(rect.height * this.dpr);
      this.render();
    };
    this._ro = new ResizeObserver(update);
    this._ro.observe(this.canvas);
    update();
  }

  _getCoords(e) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  _hitTest(sx, sy) {
    const r = 24;
    const pMu = this.worldToScreen(this.anim.muX, this.anim.muY);
    const pProbe = this.worldToScreen(this.state.probeX, this.state.probeY);

    if (Math.hypot(sx - pProbe.x, sy - pProbe.y) <= r) return 'probe';
    if (Math.hypot(sx - pMu.x, sy - pMu.y) <= r) return 'mu';

    if (this.state.showSlice) {
      const pSlice = this.worldToScreen(this.state.sliceX, 0);
      if (Math.abs(sx - pSlice.x) <= 16) return 'slice';
    }
    return null;
  }

  _setupPointer() {
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = Math.exp(-e.deltaY * 0.0014);
        const nextZoom = Math.max(0.35, Math.min(3.5, this.state.zoom * factor));
        if (Math.abs(nextZoom - this.state.zoom) > 1e-4) {
          this.state.zoom = nextZoom;
          this.callbacks.onZoomChange?.(nextZoom);
          this._ensureLoop();
        }
      },
      { passive: false }
    );

    const getPinchDist = () => {
      const pts = Array.from(this.pointers.values());
      if (pts.length < 2) return 0;
      return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      const pt = this._getCoords(e);
      this.pointers.set(e.pointerId, pt);
      if (this.pointers.size === 2) {
        this.dragTarget = null;
        this.pinchLastDist = getPinchDist();
        return;
      }

      const target = this._hitTest(pt.x, pt.y);
      if (target) {
        this.dragTarget = target;
        this.canvas.setPointerCapture(e.pointerId);
        this.canvas.style.cursor = target === 'slice' ? 'ew-resize' : 'grabbing';
        this.render();
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const pt = this._getCoords(e);
      if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, pt);

      if (this.pointers.size === 2) {
        const dist = getPinchDist();
        if (this.pinchLastDist && dist > 10) {
          const factor = dist / this.pinchLastDist;
          const nextZoom = Math.max(0.35, Math.min(3.5, this.state.zoom * factor));
          this.state.zoom = nextZoom;
          this.anim.zoom = nextZoom;
          this.callbacks.onZoomChange?.(nextZoom);
          this.render();
        }
        this.pinchLastDist = dist;
        return;
      }

      if (!this.dragTarget) {
        const hover = this._hitTest(pt.x, pt.y);
        if (hover !== this.hoverTarget) {
          this.hoverTarget = hover;
          this.canvas.style.cursor = hover === 'slice' ? 'ew-resize' : hover ? 'grab' : 'default';
          this.render();
        }
        return;
      }

      const w = this.screenToWorld(pt.x, pt.y);
      const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v * 100) / 100));

      if (this.dragTarget === 'mu') {
        const muX = clamp(w.x, -2.0, 2.0);
        const muY = clamp(w.y, -2.0, 2.0);
        this.state.muX = muX;
        this.state.muY = muY;
        this.anim.muX = muX;
        this.anim.muY = muY;
        this.callbacks.onMeanChange?.(muX, muY);
        this.render();
      } else if (this.dragTarget === 'probe') {
        this.state.probeX = clamp(w.x, -3.5, 3.5);
        this.state.probeY = clamp(w.y, -3.5, 3.5);
        this.callbacks.onProbeChange?.(this.state.probeX, this.state.probeY);
        this.render();
      } else if (this.dragTarget === 'slice') {
        this.state.sliceX = clamp(w.x, -3.0, 3.0);
        this.callbacks.onSliceChange?.(this.state.sliceX);
        this.render();
      }
    });

    const end = (e) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinchLastDist = null;
      if (this.dragTarget) {
        this.dragTarget = null;
        try {
          this.canvas.releasePointerCapture(e.pointerId);
        } catch {}
        this.canvas.style.cursor = this.hoverTarget ? 'grab' : 'default';
        this.render();
      }
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
  }

  _drawHaloText(text, x, y, color, bg, font = '700 11px system-ui, -apple-system, sans-serif') {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = bg;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  _drawPillText(
    text,
    x,
    y,
    {
      color,
      bg,
      border = null,
      align = 'left',
      font = '600 10.5px ui-monospace, monospace',
      padX = 6,
      height = 17,
    }
  ) {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = font;
    const tw = ctx.measureText(text).width;
    const w = tw + padX * 2;
    let bx = align === 'center' ? x - w * 0.5 : align === 'right' ? x - w : x;
    bx = Math.max(6, Math.min(this.width - w - 6, bx));
    const by = Math.max(8, Math.min(this.height - height - 8, y - height * 0.5));

    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(bx, by, w, height, 6);
    ctx.fill();
    if (border) {
      ctx.strokeStyle = border;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + padX, by + height * 0.5 + 0.5);
    ctx.restore();
  }

  _drawArrow(x1, y1, x2, y2, color, width = 2, headLen = 8) {
    const ctx = this.ctx;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 4) return;
    const ang = Math.atan2(dy, dx);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2 - Math.cos(ang) * (headLen * 0.6), y2 - Math.sin(ang) * (headLen * 0.6));
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - headLen * Math.cos(ang - 0.42), y2 - headLen * Math.sin(ang - 0.42));
    ctx.lineTo(x2 - headLen * Math.cos(ang + 0.42), y2 - headLen * Math.sin(ang + 0.42));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  render() {
    if (!this.width || !this.height) return;
    const ctx = this.ctx;
    const dark = this.state.theme === 'dark';
    const bg = dark ? '#09090b' : '#fafaf9';
    const pillBg = dark ? 'rgba(24, 24, 27, 0.88)' : 'rgba(255, 255, 255, 0.9)';
    const ppu = this.getPixelsPerUnit();
    const origin = this.worldToScreen(0, 0);

    const g = buildGaussianParams({
      muX: this.anim.muX,
      muY: this.anim.muY,
      sigmaX: this.anim.sigmaX,
      sigmaY: this.anim.sigmaY,
      rho: this.anim.rho,
    });

    const rx1 = Math.sqrt(g.l1);
    const ry1 = Math.sqrt(g.l2);
    const pMu = this.worldToScreen(g.muX, g.muY);
    const toWorld = (u1, u2) => ({
      x: g.muX + u1 * g.q1.x + u2 * g.q2.x,
      y: g.muY + u1 * g.q1.y + u2 * g.q2.y,
    });

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, this.width, this.height);

    // 1. Static grid & axes
    const maxWX = Math.ceil((this.width * 0.5) / ppu) + 1;
    const maxWY = Math.ceil((this.height * 0.5) / ppu) + 1;
    ctx.strokeStyle = dark ? 'rgba(161, 161, 170, 0.08)' : 'rgba(24, 24, 27, 0.05)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = -maxWX; gx <= maxWX; gx++) {
      const sx = origin.x + gx * ppu;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, this.height);
    }
    for (let gy = -maxWY; gy <= maxWY; gy++) {
      const sy = origin.y - gy * ppu;
      ctx.moveTo(0, sy);
      ctx.lineTo(this.width, sy);
    }
    ctx.stroke();

    ctx.strokeStyle = dark ? 'rgba(161, 161, 170, 0.24)' : 'rgba(24, 24, 27, 0.18)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, origin.y);
    ctx.lineTo(this.width, origin.y);
    ctx.moveTo(origin.x, 0);
    ctx.lineTo(origin.x, this.height);
    ctx.stroke();

    // Axis ticks
    ctx.save();
    ctx.fillStyle = dark ? '#a1a1aa' : '#71717a';
    ctx.font = '500 10.5px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let gx = -maxWX; gx <= maxWX; gx++) {
      if (gx === 0) continue;
      if (ppu < 30 && gx % 2 !== 0) continue;
      const sx = origin.x + gx * ppu;
      if (sx > 18 && sx < this.width - 18) ctx.fillText(String(gx), sx, origin.y + 4);
    }
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let gy = -maxWY; gy <= maxWY; gy++) {
      if (gy === 0) continue;
      if (ppu < 30 && gy % 2 !== 0) continue;
      const sy = origin.y - gy * ppu;
      if (sy > 16 && sy < this.height - 16) ctx.fillText(String(gy), origin.x - 5, sy);
    }
    ctx.restore();

    // 2. Exact Analytical Continuous Gaussian Density Glow (affinely transformed radial gradient!)
    ctx.save();
    const angleMath = Math.atan2(g.q1.y, g.q1.x);
    ctx.translate(pMu.x, pMu.y);
    ctx.rotate(-angleMath);
    ctx.scale(rx1 * ppu, ry1 * ppu);
    const maxR = 3.5;
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, maxR);
    const stops = 10;
    for (let i = 0; i <= stops; i++) {
      const t = i / stops;
      const rSigma = t * maxR;
      const density = Math.exp(-0.5 * rSigma * rSigma);
      const alpha = (dark ? 0.34 : 0.25) * density;
      const col = dark
        ? t < 0.35
          ? `rgba(96, 165, 250, ${alpha.toFixed(3)})`
          : `rgba(56, 189, 248, ${alpha.toFixed(3)})`
        : t < 0.35
          ? `rgba(37, 99, 235, ${alpha.toFixed(3)})`
          : `rgba(14, 165, 233, ${alpha.toFixed(3)})`;
      grad.addColorStop(t, col);
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, maxR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 3. Marginal 1D Bell Curves along bottom & left edges
    if (this.state.showMarginals) {
      const margH = Math.min(48, this.height * 0.14);
      const baseBottom = this.height - 4;
      const normPeakX = 1 / (Math.sqrt(2 * Math.PI) * g.sigmaX);
      const normPeakY = 1 / (Math.sqrt(2 * Math.PI) * g.sigmaY);

      ctx.save();
      const gradX = ctx.createLinearGradient(0, baseBottom - margH, 0, baseBottom);
      gradX.addColorStop(0, dark ? 'rgba(96, 165, 250, 0.32)' : 'rgba(37, 99, 235, 0.24)');
      gradX.addColorStop(1, dark ? 'rgba(96, 165, 250, 0.03)' : 'rgba(37, 99, 235, 0.02)');
      ctx.fillStyle = gradX;
      ctx.strokeStyle = dark ? 'rgba(96, 165, 250, 0.72)' : 'rgba(37, 99, 235, 0.62)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, baseBottom);
      const segs = 96;
      for (let i = 0; i <= segs; i++) {
        const sx = (i / segs) * this.width;
        const wx = this.screenToWorld(sx, 0).x;
        const z = (wx - g.muX) / g.sigmaX;
        const p = normPeakX * Math.exp(-0.5 * z * z);
        const h = (p / Math.max(0.45, normPeakX)) * margH;
        ctx.lineTo(sx, baseBottom - h);
      }
      ctx.lineTo(this.width, baseBottom);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Mean x tick on bottom marginal
      ctx.strokeStyle = dark ? 'rgba(147, 197, 253, 0.65)' : 'rgba(29, 78, 216, 0.5)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(pMu.x, baseBottom);
      ctx.lineTo(pMu.x, baseBottom - (normPeakX / Math.max(0.45, normPeakX)) * margH);
      ctx.stroke();
      ctx.setLineDash([]);

      // Left marginal p(y)
      const baseLeft = 4;
      const gradY = ctx.createLinearGradient(baseLeft, 0, baseLeft + margH, 0);
      gradY.addColorStop(0, dark ? 'rgba(52, 211, 153, 0.03)' : 'rgba(5, 150, 105, 0.02)');
      gradY.addColorStop(1, dark ? 'rgba(52, 211, 153, 0.28)' : 'rgba(5, 150, 105, 0.22)');
      ctx.fillStyle = gradY;
      ctx.strokeStyle = dark ? 'rgba(52, 211, 153, 0.72)' : 'rgba(5, 150, 105, 0.62)';
      ctx.beginPath();
      ctx.moveTo(baseLeft, 0);
      for (let i = 0; i <= segs; i++) {
        const sy = (i / segs) * this.height;
        const wy = this.screenToWorld(0, sy).y;
        const z = (wy - g.muY) / g.sigmaY;
        const p = normPeakY * Math.exp(-0.5 * z * z);
        const w = (p / Math.max(0.45, normPeakY)) * margH;
        ctx.lineTo(baseLeft + w, sy);
      }
      ctx.lineTo(baseLeft, this.height);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = dark ? 'rgba(110, 231, 183, 0.65)' : 'rgba(5, 150, 105, 0.5)';
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(baseLeft, pMu.y);
      ctx.lineTo(baseLeft + (normPeakY / Math.max(0.45, normPeakY)) * margH, pMu.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 4. Confidence Ellipses (3sigma, 2sigma, 1sigma)
    const ringSpecs = [
      { k: 3, lineAlpha: 0.34, width: 1.25, dash: [4, 4] },
      { k: 2, lineAlpha: 0.56, width: 1.65, dash: [] },
      { k: 1, lineAlpha: 0.9, width: 2.35, dash: [] },
    ];

    for (const ring of ringSpecs) {
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i <= 96; i++) {
        const t = (i / 96) * Math.PI * 2;
        const w = toWorld(ring.k * rx1 * Math.cos(t), ring.k * ry1 * Math.sin(t));
        const s = this.worldToScreen(w.x, w.y);
        if (i === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      }
      ctx.closePath();
      ctx.strokeStyle = dark
        ? `rgba(147, 197, 253, ${ring.lineAlpha})`
        : `rgba(37, 99, 235, ${ring.lineAlpha})`;
      ctx.lineWidth = ring.width;
      if (ring.dash.length) ctx.setLineDash(ring.dash);
      ctx.stroke();
      ctx.setLineDash([]);

      // Ring label placed cleanly near top of minor axis
      const lw = toWorld(0, ring.k * ry1);
      const ls = this.worldToScreen(lw.x, lw.y);
      if (ls.x > 22 && ls.x < this.width - 54 && ls.y > 22 && ls.y < this.height - 22) {
        this._drawHaloText(
          `${ring.k}σ`,
          ls.x + 5,
          ls.y - 4,
          dark ? '#93c5fd' : '#1d4ed8',
          bg,
          '700 10px ui-monospace, monospace'
        );
      }
      ctx.restore();
    }

    // 5. Probe's Mahalanobis Iso-Contour Ellipse (all points at equal d_M!)
    const dM = Math.sqrt(mahalanobisSq(g, this.state.probeX, this.state.probeY));
    if (dM > 0.14 && dM < 4.5) {
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i <= 96; i++) {
        const t = (i / 96) * Math.PI * 2;
        const w = toWorld(dM * rx1 * Math.cos(t), dM * ry1 * Math.sin(t));
        const s = this.worldToScreen(w.x, w.y);
        if (i === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      }
      ctx.closePath();
      ctx.strokeStyle = dark ? 'rgba(251, 191, 36, 0.52)' : 'rgba(217, 119, 6, 0.5)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([3, 4]);
      ctx.stroke();
      ctx.restore();
    }

    // 6. Principal Covariance Axes (full subtle guides + eigenvalue vectors √λ₁q₁, √λ₂q₂)
    ctx.save();
    for (const [vec, rLen, col, lbl] of [
      [g.q1, rx1, dark ? '#a78bfa' : '#7c3aed', '√λ₁'],
      [g.q2, ry1, dark ? '#34d399' : '#059669', '√λ₂'],
    ]) {
      const pNeg = this.worldToScreen(g.muX - vec.x * rLen, g.muY - vec.y * rLen);
      const pPos = this.worldToScreen(g.muX + vec.x * rLen, g.muY + vec.y * rLen);
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(pNeg.x, pNeg.y);
      ctx.lineTo(pMu.x, pMu.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.92;
      this._drawArrow(pMu.x, pMu.y, pPos.x, pPos.y, col, 2.2, 7.5);
      if (Math.hypot(pPos.x - pMu.x, pPos.y - pMu.y) > 26) {
        this._drawHaloText(
          lbl,
          pPos.x + vec.x * 8 - 8,
          pPos.y - vec.y * 8 + 4,
          col,
          bg,
          '700 10px ui-monospace, monospace'
        );
      }
    }
    ctx.restore();

    // 7. Zone-Colored Scatter Cloud (y = mu + L * z)
    if (this.state.showScatter) {
      ctx.save();
      for (const s of this.state.samples) {
        const dz = Math.hypot(s.zx, s.zy);
        const wx = g.muX + g.L[0] * s.zx + g.L[1] * s.zy;
        const wy = g.muY + g.L[2] * s.zx + g.L[3] * s.zy;
        const sp = this.worldToScreen(wx, wy);
        if (sp.x < -4 || sp.x > this.width + 4 || sp.y < -4 || sp.y > this.height + 4) continue;

        let col;
        let alpha = 0.68;
        if (dz <= 1) {
          col = dark ? '#60a5fa' : '#2563eb';
          alpha = 0.78;
        } else if (dz <= 2) {
          col = dark ? '#38bdf8' : '#0284c7';
          alpha = 0.62;
        } else if (dz <= 3) {
          col = dark ? '#fbbf24' : '#d97706';
          alpha = 0.56;
        } else {
          col = dark ? '#fb7185' : '#e11d48';
          alpha = 0.76;
        }
        ctx.globalAlpha = alpha;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, dz <= 1 ? 2.6 : 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 8. Conditional Slice p(y | x = x0) + Regression Line E[Y|X=x]
    if (this.state.showSlice) {
      const slope = g.rho * (g.sigmaY / g.sigmaX);
      const r1 = this.worldToScreen(-6, g.muY + slope * (-6 - g.muX));
      const r2 = this.worldToScreen(6, g.muY + slope * (6 - g.muX));
      ctx.save();
      ctx.strokeStyle = dark ? 'rgba(251, 191, 36, 0.52)' : 'rgba(217, 119, 6, 0.52)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(r1.x, r1.y);
      ctx.lineTo(r2.x, r2.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Vertical slice line at x = sliceX
      const sxLine = this.worldToScreen(this.state.sliceX, 0).x;
      ctx.strokeStyle = dark ? '#fb7185' : '#e11d48';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sxLine, 0);
      ctx.lineTo(sxLine, this.height);
      ctx.stroke();

      // Sideways 1D Conditional Gaussian Bell at x = sliceX
      const cond = conditionalYGivenX(g, this.state.sliceX);
      const bellW = Math.min(78, ppu * 1.25);
      const gradSlice = ctx.createLinearGradient(sxLine, 0, sxLine + bellW, 0);
      gradSlice.addColorStop(0, dark ? 'rgba(251, 113, 133, 0.08)' : 'rgba(225, 29, 72, 0.06)');
      gradSlice.addColorStop(1, dark ? 'rgba(251, 113, 133, 0.34)' : 'rgba(225, 29, 72, 0.28)');
      ctx.fillStyle = gradSlice;
      ctx.strokeStyle = dark ? '#fb7185' : '#e11d48';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(sxLine, 0);
      const steps = 96;
      for (let i = 0; i <= steps; i++) {
        const sy = (i / steps) * this.height;
        const wy = this.screenToWorld(0, sy).y;
        const z = (wy - cond.mean) / cond.std;
        const amp = Math.exp(-0.5 * z * z);
        ctx.lineTo(sxLine + amp * bellW, sy);
      }
      ctx.lineTo(sxLine, this.height);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // +-1 conditional std bracket
      const spCondMean = this.worldToScreen(this.state.sliceX, cond.mean);
      const spCondTop = this.worldToScreen(this.state.sliceX, cond.mean + cond.std);
      const spCondBot = this.worldToScreen(this.state.sliceX, cond.mean - cond.std);
      ctx.strokeStyle = dark ? '#fda4af' : '#be123c';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(sxLine, spCondTop.y);
      ctx.lineTo(sxLine, spCondBot.y);
      ctx.stroke();

      ctx.fillStyle = dark ? '#fb7185' : '#e11d48';
      ctx.strokeStyle = dark ? '#18181b' : '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(spCondMean.x, spCondMean.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Draggable handle pill near top
      const sliceAct = this.dragTarget === 'slice' || this.hoverTarget === 'slice';
      this._drawPillText(`↔ x=${formatNum(this.state.sliceX, 1)}`, sxLine, 54, {
        color: sliceAct ? '#ffffff' : dark ? '#fda4af' : '#be123c',
        bg: sliceAct ? (dark ? '#e11d48' : '#be123c') : pillBg,
        border: dark ? 'rgba(251, 113, 133, 0.6)' : 'rgba(225, 29, 72, 0.45)',
        align: 'center',
      });

      this._drawPillText(
        `E[y|x]=${formatNum(cond.mean, 2)} · σ=${formatNum(cond.std, 2)}`,
        spCondMean.x - 10,
        spCondMean.y,
        {
          color: dark ? '#fda4af' : '#be123c',
          bg: pillBg,
          border: dark ? 'rgba(251, 113, 133, 0.45)' : 'rgba(225, 29, 72, 0.35)',
          align: 'right',
        }
      );
      ctx.restore();
    }

    // 9. Draggable Probe Point y -> Mahalanobis Distance
    const pProbe = this.worldToScreen(this.state.probeX, this.state.probeY);

    ctx.save();
    ctx.strokeStyle = dark ? '#fbbf24' : '#d97706';
    ctx.lineWidth = 1.9;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(pMu.x, pMu.y);
    ctx.lineTo(pProbe.x, pProbe.y);
    ctx.stroke();
    ctx.setLineDash([]);

    const probeAct = this.dragTarget === 'probe' || this.hoverTarget === 'probe';
    if (probeAct) {
      ctx.fillStyle = dark ? '#fbbf24' : '#d97706';
      ctx.globalAlpha = 0.24;
      ctx.beginPath();
      ctx.arc(pProbe.x, pProbe.y, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = dark ? '#18181b' : '#ffffff';
    ctx.strokeStyle = dark ? '#fbbf24' : '#d97706';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(pProbe.x, pProbe.y, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    this._drawPillText(`y · dₘ=${formatNum(dM, 2)}σ`, pProbe.x + 11, pProbe.y - 12, {
      color: dark ? '#fde047' : '#92400e',
      bg: pillBg,
      border: dark ? 'rgba(251, 191, 36, 0.5)' : 'rgba(217, 119, 6, 0.4)',
      align: 'left',
    });

    // 10. Draggable Mean Handle mu
    const muAct = this.dragTarget === 'mu' || this.hoverTarget === 'mu';
    if (muAct) {
      ctx.fillStyle = dark ? '#60a5fa' : '#2563eb';
      ctx.globalAlpha = 0.24;
      ctx.beginPath();
      ctx.arc(pMu.x, pMu.y, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = dark ? '#60a5fa' : '#2563eb';
    ctx.strokeStyle = dark ? '#18181b' : '#ffffff';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(pMu.x, pMu.y, 7.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    this._drawPillText(
      muAct ? `μ (${formatNum(g.muX, 1)}, ${formatNum(g.muY, 1)})` : 'μ',
      pMu.x + 11,
      pMu.y + 12,
      {
        color: dark ? '#93c5fd' : '#1d4ed8',
        bg: pillBg,
        border: dark ? 'rgba(96, 165, 250, 0.45)' : 'rgba(37, 99, 235, 0.35)',
        align: 'left',
      }
    );
    ctx.restore();

    ctx.restore();
  }
}

export class Gauss3DCanvas {
  constructor(canvasEl, callbacks = {}) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');
    this.callbacks = callbacks;

    this.state = {
      muX: 0,
      muY: 0,
      sigmaX: 1.15,
      sigmaY: 0.9,
      rho: 0.68,
      probeX: 1.25,
      probeY: 0.85,
      sliceX: 0.8,
      showSlice: false,
      showScatter: true,
      samples: [],
      yaw: -0.68,
      pitch: 0.54,
      zoom: 1,
      theme: 'light',
    };

    this.anim = {
      muX: this.state.muX,
      muY: this.state.muY,
      sigmaX: this.state.sigmaX,
      sigmaY: this.state.sigmaY,
      rho: this.state.rho,
      zoom: this.state.zoom,
    };

    this.width = 0;
    this.height = 0;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.dragging = false;
    this.lastPt = null;
    this.pointers = new Map();
    this.pinchLastDist = null;
    this.velYaw = 0;
    this.velPitch = 0;
    this.camAnim = null;
    this._raf = null;

    this._setupResizeObserver();
    this._setupPointer();
  }

  _ensureLoop() {
    if (this._raf) return;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const k = 1 - Math.exp(-18 * dt);
      let active = false;

      for (const key of ['muX', 'muY', 'sigmaX', 'sigmaY', 'rho', 'zoom']) {
        const diff = this.state[key] - this.anim[key];
        if (Math.abs(diff) > 0.0008) {
          this.anim[key] += diff * k;
          active = true;
        } else {
          this.anim[key] = this.state[key];
        }
      }

      if (this.camAnim) {
        this.camAnim.t = Math.min(1, this.camAnim.t + dt * 4.2);
        const ease = 1 - Math.pow(1 - this.camAnim.t, 3);
        this.state.yaw = this.camAnim.sy + (this.camAnim.ty - this.camAnim.sy) * ease;
        this.state.pitch = this.camAnim.sp + (this.camAnim.tp - this.camAnim.sp) * ease;
        if (this.camAnim.t >= 1) this.camAnim = null;
        active = true;
      } else if (!this.dragging && (Math.abs(this.velYaw) > 1e-4 || Math.abs(this.velPitch) > 1e-4)) {
        this.state.yaw += this.velYaw;
        this.state.pitch = Math.max(0.1, Math.min(1.565, this.state.pitch + this.velPitch));
        const damp = Math.pow(0.88, dt * 60);
        this.velYaw *= damp;
        this.velPitch *= damp;
        if (Math.abs(this.velYaw) < 2e-4) this.velYaw = 0;
        if (Math.abs(this.velPitch) < 2e-4) this.velPitch = 0;
        active = true;
      }

      this.render();
      if (active) {
        this._raf = requestAnimationFrame(tick);
      } else {
        this._raf = null;
      }
    };
    this._raf = requestAnimationFrame(tick);
  }

  setState(partial, immediate = false) {
    Object.assign(this.state, partial);
    if (immediate) {
      for (const key of ['muX', 'muY', 'sigmaX', 'sigmaY', 'rho', 'zoom']) {
        if (partial[key] !== undefined) this.anim[key] = partial[key];
      }
      this.render();
      return;
    }
    this._ensureLoop();
  }

  setView(mode) {
    this.velYaw = 0;
    this.velPitch = 0;
    let ty = -0.68;
    let tp = 0.54;
    if (mode === 'top') {
      ty = 0;
      tp = 1.565;
    } else if (mode === 'side') {
      ty = -0.35;
      tp = 0.16;
    }
    this.camAnim = { sy: this.state.yaw, sp: this.state.pitch, ty, tp, t: 0 };
    this._ensureLoop();
  }

  _setupResizeObserver() {
    const update = () => {
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      this.width = rect.width;
      this.height = rect.height;
      this.canvas.width = Math.round(rect.width * this.dpr);
      this.canvas.height = Math.round(rect.height * this.dpr);
      this.render();
    };
    this._ro = new ResizeObserver(update);
    this._ro.observe(this.canvas);
    update();
  }

  _setupPointer() {
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = Math.exp(-e.deltaY * 0.0014);
        const nextZoom = Math.max(0.5, Math.min(2.6, this.state.zoom * factor));
        if (Math.abs(nextZoom - this.state.zoom) > 1e-4) {
          this.state.zoom = nextZoom;
          this.callbacks.onZoomChange?.(nextZoom);
          this._ensureLoop();
        }
      },
      { passive: false }
    );

    const getPinchDist = () => {
      const pts = Array.from(this.pointers.values());
      if (pts.length < 2) return 0;
      return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      this.camAnim = null;
      this.velYaw = 0;
      this.velPitch = 0;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 2) {
        this.dragging = false;
        this.pinchLastDist = getPinchDist();
        return;
      }
      this.dragging = true;
      this.lastPt = { x: e.clientX, y: e.clientY };
      this.canvas.setPointerCapture(e.pointerId);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 2) {
        const dist = getPinchDist();
        if (this.pinchLastDist && dist > 10) {
          const factor = dist / this.pinchLastDist;
          const nextZoom = Math.max(0.5, Math.min(2.6, this.state.zoom * factor));
          this.state.zoom = nextZoom;
          this.anim.zoom = nextZoom;
          this.callbacks.onZoomChange?.(nextZoom);
          this.render();
        }
        this.pinchLastDist = dist;
        return;
      }
      if (!this.dragging || !this.lastPt) return;
      const dx = e.clientX - this.lastPt.x;
      const dy = e.clientY - this.lastPt.y;
      this.lastPt = { x: e.clientX, y: e.clientY };
      const dyaw = dx * 0.01;
      const dpitch = dy * 0.01;
      this.state.yaw += dyaw;
      this.state.pitch = Math.max(0.1, Math.min(1.565, this.state.pitch + dpitch));
      this.velYaw = dyaw * 0.55;
      this.velPitch = dpitch * 0.55;
      this.render();
    });

    const end = (e) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinchLastDist = null;
      if (this.dragging) {
        this.dragging = false;
        try {
          this.canvas.releasePointerCapture(e.pointerId);
        } catch {}
        if (Math.abs(this.velYaw) > 0.002 || Math.abs(this.velPitch) > 0.002) {
          this._ensureLoop();
        }
      }
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
  }

  _project(x, y, z, zScale) {
    const cy = Math.cos(this.state.yaw);
    const sy = Math.sin(this.state.yaw);
    const cp = Math.cos(this.state.pitch);
    const sp = Math.sin(this.state.pitch);

    const rx = x * cy - y * sy;
    const ry = x * sy + y * cy;
    const rz = z * zScale;

    const py = -ry * sp - rz * cp;
    const depth = ry * cp - rz * sp;

    const scale = Math.min(this.width, this.height) * 0.125 * this.anim.zoom;
    const persp = 5.6 / (5.6 + depth * 0.18);
    return {
      sx: this.width * 0.5 + rx * scale * persp,
      sy: this.height * 0.62 + py * scale * persp,
      depth,
    };
  }

  _bellColor(hNorm, dark, shade, spec) {
    const t = Math.max(0, Math.min(1, hNorm));
    // Smooth multi-stop palette: slate-indigo tails -> cobalt-cyan mid -> luminous azure/violet peak
    let r, g, b;
    if (dark) {
      if (t < 0.5) {
        const u = t / 0.5;
        r = 24 + u * 22;
        g = 58 + u * 90;
        b = 148 + u * 86;
      } else {
        const u = (t - 0.5) / 0.5;
        r = 46 + u * 72;
        g = 148 + u * 66;
        b = 234 + u * 21;
      }
    } else {
      if (t < 0.5) {
        const u = t / 0.5;
        r = 186 - u * 130;
        g = 222 - u * 75;
        b = 253 - u * 12;
      } else {
        const u = (t - 0.5) / 0.5;
        r = 56 - u * 12;
        g = 147 - u * 48;
        b = 241 + u * 10;
      }
    }
    const specAdd = spec * (dark ? 54 : 44);
    const sr = Math.max(0, Math.min(255, Math.round(r * shade + specAdd)));
    const sg = Math.max(0, Math.min(255, Math.round(g * shade + specAdd)));
    const sb = Math.max(0, Math.min(255, Math.round(b * shade + specAdd * 0.85)));
    const alpha = 0.05 + 0.86 * Math.pow(t, 0.42);
    return `rgba(${sr}, ${sg}, ${sb}, ${alpha.toFixed(3)})`;
  }

  render() {
    if (!this.width || !this.height) return;
    const ctx = this.ctx;
    const dark = this.state.theme === 'dark';

    const g = buildGaussianParams({
      muX: this.anim.muX,
      muY: this.anim.muY,
      sigmaX: this.anim.sigmaX,
      sigmaY: this.anim.sigmaY,
      rho: this.anim.rho,
    });

    const rx1 = Math.sqrt(g.l1);
    const ry1 = Math.sqrt(g.l2);
    const toWorld = (u1, u2) => ({
      x: g.muX + u1 * g.q1.x + u2 * g.q2.x,
      y: g.muY + u1 * g.q1.y + u2 * g.q2.y,
    });

    const zScale = 2.65 / Math.max(0.08, g.peakPdf);

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    ctx.fillStyle = dark ? '#09090b' : '#fafaf9';
    ctx.fillRect(0, 0, this.width, this.height);

    // 1. Floor Reference Grid & Axes on z = 0
    ctx.save();
    const gridR = 3;
    ctx.strokeStyle = dark ? 'rgba(161, 161, 170, 0.1)' : 'rgba(113, 113, 122, 0.11)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    for (let k = -gridR; k <= gridR; k++) {
      const a0 = this._project(k, -gridR, 0, zScale);
      const a1 = this._project(k, gridR, 0, zScale);
      ctx.moveTo(a0.sx, a0.sy);
      ctx.lineTo(a1.sx, a1.sy);

      const b0 = this._project(-gridR, k, 0, zScale);
      const b1 = this._project(gridR, k, 0, zScale);
      ctx.moveTo(b0.sx, b0.sy);
      ctx.lineTo(b1.sx, b1.sy);
    }
    ctx.stroke();

    ctx.strokeStyle = dark ? 'rgba(161, 161, 170, 0.34)' : 'rgba(113, 113, 122, 0.32)';
    ctx.lineWidth = 1.2;
    for (const [ax, ay, lbl] of [
      [3.5, 0, 'x₁'],
      [0, 3.5, 'x₂'],
    ]) {
      const p0 = this._project(-ax, -ay, 0, zScale);
      const p1 = this._project(ax, ay, 0, zScale);
      ctx.beginPath();
      ctx.moveTo(p0.sx, p0.sy);
      ctx.lineTo(p1.sx, p1.sy);
      ctx.stroke();
      ctx.fillStyle = dark ? '#a1a1aa' : '#71717a';
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.fillText(lbl, p1.sx + 4, p1.sy + 3);
    }

    // 2. Floor Ellipse Shadows (1sigma & 2sigma at z = 0)
    for (const [k, alpha, dash] of [
      [2, 0.25, [3, 3]],
      [1, 0.42, []],
    ]) {
      ctx.strokeStyle = dark
        ? `rgba(147, 197, 253, ${alpha})`
        : `rgba(37, 99, 235, ${alpha})`;
      ctx.lineWidth = 1.25;
      ctx.setLineDash(dash);
      ctx.beginPath();
      for (let i = 0; i <= 56; i++) {
        const t = (i / 56) * Math.PI * 2;
        const w = toWorld(k * rx1 * Math.cos(t), k * ry1 * Math.sin(t));
        const p = this._project(w.x, w.y, 0, zScale);
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Floor scatter dots (z = 0)
    if (this.state.showScatter && this.state.samples?.length) {
      for (const s of this.state.samples) {
        const dz = Math.hypot(s.zx, s.zy);
        const wx = g.muX + g.L[0] * s.zx + g.L[1] * s.zy;
        const wy = g.muY + g.L[2] * s.zx + g.L[3] * s.zy;
        const sp = this._project(wx, wy, 0, zScale);
        ctx.globalAlpha = 0.55;
        ctx.fillStyle =
          dz <= 1
            ? dark
              ? '#60a5fa'
              : '#2563eb'
            : dz <= 2
              ? dark
                ? '#38bdf8'
                : '#0284c7'
              : dark
                ? '#fbbf24'
                : '#d97706';
        ctx.beginPath();
        ctx.arc(sp.sx, sp.sy, 1.9, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    // 3. Eigen-Aligned 3D Gaussian Bell Mesh (follows mu & q1, q2 cleanly!)
    const N = 32;
    const span = 3.35;
    const pts = [];
    for (let i = 0; i <= N; i++) {
      pts[i] = [];
      const uNorm = -span + (2 * span * i) / N;
      const u = uNorm * rx1;
      for (let j = 0; j <= N; j++) {
        const vNorm = -span + (2 * span * j) / N;
        const v = vNorm * ry1;
        const w = toWorld(u, v);
        const d2 = uNorm * uNorm + vNorm * vNorm;
        const z = g.peakPdf * Math.exp(-0.5 * d2);
        const p = this._project(w.x, w.y, z, zScale);
        pts[i][j] = { ...p, x: w.x, y: w.y, z };
      }
    }

    const lightDir = { x: 0.36, y: -0.5, z: 0.78 };
    const viewDir = {
      x: -Math.sin(this.state.yaw) * Math.cos(this.state.pitch),
      y: -Math.cos(this.state.yaw) * Math.cos(this.state.pitch),
      z: Math.sin(this.state.pitch),
    };
    const hx = lightDir.x + viewDir.x;
    const hy = lightDir.y + viewDir.y;
    const hz = lightDir.z + viewDir.z;
    const hLen = Math.hypot(hx, hy, hz) || 1;
    const halfVec = { x: hx / hLen, y: hy / hLen, z: hz / hLen };

    const quads = [];
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const p00 = pts[i][j];
        const p10 = pts[i + 1][j];
        const p11 = pts[i + 1][j + 1];
        const p01 = pts[i][j + 1];
        const avgZ = (p00.z + p10.z + p11.z + p01.z) * 0.25;
        const hNorm = avgZ / g.peakPdf;
        if (hNorm < 0.004) continue; // skip invisible ultra-far corners

        const avgDepth = (p00.depth + p10.depth + p11.depth + p01.depth) * 0.25;

        // Cross product of world-space quad edges for true surface normal
        const ux = p10.x - p00.x;
        const uy = p10.y - p00.y;
        const uz = (p10.z - p00.z) * zScale;
        const vx = p01.x - p00.x;
        const vy = p01.y - p00.y;
        const vz = (p01.z - p00.z) * zScale;

        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;
        if (nz < 0) {
          nx = -nx;
          ny = -ny;
          nz = -nz;
        }
        const nLen = Math.hypot(nx, ny, nz) || 1;
        nx /= nLen;
        ny /= nLen;
        nz /= nLen;

        const diff = Math.max(0, nx * lightDir.x + ny * lightDir.y + nz * lightDir.z);
        const specDot = Math.max(0, nx * halfVec.x + ny * halfVec.y + nz * halfVec.z);
        const shade = 0.74 + 0.34 * diff;
        const spec = Math.pow(specDot, 16) * (0.2 + 0.8 * hNorm);

        quads.push({ p00, p10, p11, p01, avgDepth, hNorm, shade, spec });
      }
    }
    quads.sort((a, b) => b.avgDepth - a.avgDepth);

    ctx.lineWidth = 0.55;
    for (const q of quads) {
      ctx.fillStyle = this._bellColor(q.hNorm, dark, q.shade, q.spec);
      const wireAlpha = (0.02 + 0.11 * Math.pow(q.hNorm, 0.55)).toFixed(3);
      ctx.strokeStyle = dark ? `rgba(255,255,255,${wireAlpha})` : `rgba(15,23,42,${wireAlpha})`;
      ctx.beginPath();
      ctx.moveTo(q.p00.sx, q.p00.sy);
      ctx.lineTo(q.p10.sx, q.p10.sy);
      ctx.lineTo(q.p11.sx, q.p11.sy);
      ctx.lineTo(q.p01.sx, q.p01.sy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // 4. Center Stem & Peak Marker at (muX, muY)
    const pMuFloor = this._project(g.muX, g.muY, 0, zScale);
    const pMuPeak = this._project(g.muX, g.muY, g.peakPdf, zScale);
    ctx.strokeStyle = dark ? 'rgba(147, 197, 253, 0.55)' : 'rgba(37, 99, 235, 0.5)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(pMuFloor.sx, pMuFloor.sy);
    ctx.lineTo(pMuPeak.sx, pMuPeak.sy);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = dark ? '#93c5fd' : '#2563eb';
    ctx.beginPath();
    ctx.arc(pMuPeak.sx, pMuPeak.sy, 3.6, 0, Math.PI * 2);
    ctx.fill();

    // 5. Elevated 1sigma and 2sigma rings on the Bell
    for (const [k, zLevel, col] of [
      [2, g.peakPdf * Math.exp(-2), dark ? '#34d399' : '#059669'],
      [1, g.peakPdf * Math.exp(-0.5), dark ? '#60a5fa' : '#2563eb'],
    ]) {
      ctx.strokeStyle = col;
      ctx.lineWidth = k === 1 ? 2.4 : 1.7;
      ctx.beginPath();
      for (let i = 0; i <= 64; i++) {
        const t = (i / 64) * Math.PI * 2;
        const w = toWorld(k * rx1 * Math.cos(t), k * ry1 * Math.sin(t));
        const p = this._project(w.x, w.y, zLevel, zScale);
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      }
      ctx.stroke();
    }

    // 6. 3D Conditional Slice Plane p(y | x = x0)
    if (this.state.showSlice) {
      const x0 = this.state.sliceX;
      const cond = conditionalYGivenX(g, x0);
      const yMin = cond.mean - 3.4 * cond.std;
      const yMax = cond.mean + 3.4 * cond.std;
      const M = 56;
      const topPts = [];
      const botPts = [];
      for (let i = 0; i <= M; i++) {
        const yy = yMin + ((yMax - yMin) * i) / M;
        const zz = gaussianPdf2D(g, x0, yy);
        topPts.push(this._project(x0, yy, zz, zScale));
        botPts.push(this._project(x0, yy, 0, zScale));
      }

      // Translucent rose slice curtain
      ctx.save();
      ctx.fillStyle = dark ? 'rgba(251, 113, 133, 0.24)' : 'rgba(225, 29, 72, 0.18)';
      ctx.beginPath();
      ctx.moveTo(botPts[0].sx, botPts[0].sy);
      for (let i = 0; i <= M; i++) ctx.lineTo(topPts[i].sx, topPts[i].sy);
      for (let i = M; i >= 0; i--) ctx.lineTo(botPts[i].sx, botPts[i].sy);
      ctx.closePath();
      ctx.fill();

      // Floor slice line
      ctx.strokeStyle = dark ? 'rgba(251, 113, 133, 0.65)' : 'rgba(225, 29, 72, 0.6)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(botPts[0].sx, botPts[0].sy);
      ctx.lineTo(botPts[M].sx, botPts[M].sy);
      ctx.stroke();
      ctx.setLineDash([]);

      // Ridge curve on bell surface
      ctx.strokeStyle = dark ? '#fb7185' : '#e11d48';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      for (let i = 0; i <= M; i++) {
        if (i === 0) ctx.moveTo(topPts[i].sx, topPts[i].sy);
        else ctx.lineTo(topPts[i].sx, topPts[i].sy);
      }
      ctx.stroke();

      // Conditional peak marker
      const zCondPeak = gaussianPdf2D(g, x0, cond.mean);
      const pCondPeak = this._project(x0, cond.mean, zCondPeak, zScale);
      ctx.fillStyle = dark ? '#fda4af' : '#e11d48';
      ctx.strokeStyle = dark ? '#18181b' : '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pCondPeak.sx, pCondPeak.sy, 4.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 7. Probe point y lifted onto the 3D bell + Mahalanobis iso-contour at height pz
    const dM = Math.sqrt(mahalanobisSq(g, this.state.probeX, this.state.probeY));
    const pz = gaussianPdf2D(g, this.state.probeX, this.state.probeY);
    if (dM > 0.12 && dM < 3.4) {
      ctx.strokeStyle = dark ? 'rgba(251, 191, 36, 0.72)' : 'rgba(217, 119, 6, 0.72)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      for (let i = 0; i <= 56; i++) {
        const t = (i / 56) * Math.PI * 2;
        const w = toWorld(dM * rx1 * Math.cos(t), dM * ry1 * Math.sin(t));
        const p = this._project(w.x, w.y, pz, zScale);
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const pFloor = this._project(this.state.probeX, this.state.probeY, 0, zScale);
    const pTop = this._project(this.state.probeX, this.state.probeY, pz, zScale);
    ctx.strokeStyle = dark ? '#fbbf24' : '#d97706';
    ctx.lineWidth = 2;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(pFloor.sx, pFloor.sy);
    ctx.lineTo(pTop.sx, pTop.sy);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = dark ? '#fbbf24' : '#d97706';
    ctx.beginPath();
    ctx.arc(pFloor.sx, pFloor.sy, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = dark ? '#fde047' : '#d97706';
    ctx.strokeStyle = dark ? '#18181b' : '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(pTop.sx, pTop.sy, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.font = '600 10.5px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const pTxt = `p = ${formatNum(pz, 3)}`;
    const tw = ctx.measureText(pTxt).width;
    const ptx = Math.max(8, Math.min(this.width - tw - 16, pTop.sx + 9));
    const pty = Math.max(48, Math.min(this.height - 46, pTop.sy - 8));
    ctx.fillStyle = dark ? 'rgba(24, 24, 27, 0.88)' : 'rgba(255, 255, 255, 0.9)';
    ctx.strokeStyle = dark ? 'rgba(251, 191, 36, 0.5)' : 'rgba(217, 119, 6, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(ptx - 5, pty - 9, tw + 10, 18, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = dark ? '#fde047' : '#92400e';
    ctx.fillText(pTxt, ptx, pty + 0.5);

    ctx.fillStyle = dark ? '#a1a1aa' : '#52525b';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.font = '500 10.5px system-ui, -apple-system, sans-serif';
    ctx.globalAlpha = 0.72;
    ctx.fillText(this.width < 380 ? 'Тяни 3D' : 'Потяни для вращения 3D', this.width - 10, this.height - 10);

    ctx.restore();
  }
}
