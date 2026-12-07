import { classifyQuadraticForm, formatNum } from './math.js';

// Box-Muller deterministic-seedable normal sampler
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
      if (Math.abs(sx - pSlice.x) <= 14) return 'slice';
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

  render() {
    if (!this.width || !this.height) return;
    const ctx = this.ctx;
    const dark = this.state.theme === 'dark';
    const bg = dark ? '#09090b' : '#fafaf9';
    const ppu = this.getPixelsPerUnit();
    const origin = this.worldToScreen(0, 0);

    const g = buildGaussianParams({
      muX: this.anim.muX,
      muY: this.anim.muY,
      sigmaX: this.anim.sigmaX,
      sigmaY: this.anim.sigmaY,
      rho: this.anim.rho,
    });

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, this.width, this.height);

    // 1. Static grid & axes
    const maxWX = Math.ceil((this.width * 0.5) / ppu) + 1;
    const maxWY = Math.ceil((this.height * 0.5) / ppu) + 1;
    ctx.strokeStyle = dark ? 'rgba(161, 161, 170, 0.08)' : 'rgba(24, 24, 27, 0.055)';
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

    ctx.strokeStyle = dark ? 'rgba(161, 161, 170, 0.25)' : 'rgba(24, 24, 27, 0.2)';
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

    // 2. Marginal 1D Bell Curves along bottom & left edges
    if (this.state.showMarginals) {
      const margH = Math.min(46, this.height * 0.14);
      const baseBottom = this.height - 4;
      const normPeakX = 1 / (Math.sqrt(2 * Math.PI) * g.sigmaX);
      const normPeakY = 1 / (Math.sqrt(2 * Math.PI) * g.sigmaY);

      // Bottom marginal p(x)
      ctx.save();
      ctx.fillStyle = dark ? 'rgba(96, 165, 250, 0.16)' : 'rgba(37, 99, 235, 0.13)';
      ctx.strokeStyle = dark ? 'rgba(96, 165, 250, 0.6)' : 'rgba(37, 99, 235, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, baseBottom);
      const segs = 90;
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

      // Left marginal p(y)
      const baseLeft = 4;
      ctx.fillStyle = dark ? 'rgba(52, 211, 153, 0.15)' : 'rgba(5, 150, 105, 0.12)';
      ctx.strokeStyle = dark ? 'rgba(52, 211, 153, 0.6)' : 'rgba(5, 150, 105, 0.55)';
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
      ctx.restore();
    }

    // 3. Confidence Ellipses (3sigma, 2sigma, 1sigma)
    const rx1 = Math.sqrt(g.l1);
    const ry1 = Math.sqrt(g.l2);
    const toWorld = (u1, u2) => ({
      x: g.muX + u1 * g.q1.x + u2 * g.q2.x,
      y: g.muY + u1 * g.q1.y + u2 * g.q2.y,
    });

    const ringSpecs = [
      { k: 3, label: '3σ (99%)', fillAlpha: 0.05, lineAlpha: 0.35, width: 1.3 },
      { k: 2, label: '2σ (86%)', fillAlpha: 0.08, lineAlpha: 0.58, width: 1.7 },
      { k: 1, label: '1σ (39%)', fillAlpha: 0.13, lineAlpha: 0.92, width: 2.5 },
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
      ctx.fillStyle = dark
        ? `rgba(96, 165, 250, ${ring.fillAlpha})`
        : `rgba(37, 99, 235, ${ring.fillAlpha})`;
      ctx.fill();
      ctx.strokeStyle = dark
        ? `rgba(96, 165, 250, ${ring.lineAlpha})`
        : `rgba(37, 99, 235, ${ring.lineAlpha})`;
      ctx.lineWidth = ring.width;
      ctx.stroke();

      // Label ring along +q2 top/side
      const lw = toWorld(0, ring.k * ry1);
      const ls = this.worldToScreen(lw.x, lw.y);
      if (ls.x > 20 && ls.x < this.width - 55 && ls.y > 20 && ls.y < this.height - 20) {
        this._drawHaloText(
          `${ring.k}σ`,
          ls.x + 4,
          ls.y - 3,
          dark ? '#93c5fd' : '#1d4ed8',
          bg,
          '600 10px ui-monospace, monospace'
        );
      }
      ctx.restore();
    }

    // 4. Principal Covariance Axes (q1, q2) inside 1sigma
    ctx.save();
    for (const [vec, rLen, col] of [
      [g.q1, rx1, dark ? '#a78bfa' : '#7c3aed'],
      [g.q2, ry1, dark ? '#34d399' : '#059669'],
    ]) {
      const pA = this.worldToScreen(g.muX - vec.x * rLen, g.muY - vec.y * rLen);
      const pB = this.worldToScreen(g.muX + vec.x * rLen, g.muY + vec.y * rLen);
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.stroke();
    }
    ctx.restore();

    // 5. Scatter Cloud (y = mu + L * z)
    if (this.state.showScatter) {
      ctx.save();
      const ptCol = dark ? '#38bdf8' : '#0284c7';
      ctx.fillStyle = ptCol;
      for (const s of this.state.samples) {
        const wx = g.muX + g.L[0] * s.zx + g.L[1] * s.zy;
        const wy = g.muY + g.L[2] * s.zx + g.L[3] * s.zy;
        const sp = this.worldToScreen(wx, wy);
        if (sp.x < -4 || sp.x > this.width + 4 || sp.y < -4 || sp.y > this.height + 4) continue;
        ctx.globalAlpha = 0.56;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 6. Optional Conditional Slice p(y | x = x0) + Regression line E[Y|X=x]
    if (this.state.showSlice) {
      // Regression line y = muY + rho*(sy/sx)*(x - muX)
      const slope = g.rho * (g.sigmaY / g.sigmaX);
      const r1 = this.worldToScreen(-6, g.muY + slope * (-6 - g.muX));
      const r2 = this.worldToScreen(6, g.muY + slope * (6 - g.muX));
      ctx.save();
      ctx.strokeStyle = dark ? 'rgba(251, 191, 36, 0.45)' : 'rgba(217, 119, 6, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(r1.x, r1.y);
      ctx.lineTo(r2.x, r2.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Vertical slice line at x = sliceX
      const sxLine = this.worldToScreen(this.state.sliceX, 0).x;
      ctx.strokeStyle = dark ? '#fb7185' : '#e11d48';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(sxLine, 0);
      ctx.lineTo(sxLine, this.height);
      ctx.stroke();

      // Sideways 1D Conditional Gaussian Bell at x = sliceX
      const cond = conditionalYGivenX(g, this.state.sliceX);
      const bellW = Math.min(72, ppu * 1.15);
      ctx.fillStyle = dark ? 'rgba(251, 113, 133, 0.22)' : 'rgba(225, 29, 72, 0.16)';
      ctx.strokeStyle = dark ? '#fb7185' : '#e11d48';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(sxLine, 0);
      const steps = 90;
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

      const spCondMean = this.worldToScreen(this.state.sliceX, cond.mean);
      ctx.fillStyle = dark ? '#fb7185' : '#e11d48';
      ctx.beginPath();
      ctx.arc(spCondMean.x, spCondMean.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      this._drawHaloText(
        `E[y|x=${formatNum(this.state.sliceX, 1)}]=${formatNum(cond.mean, 2)}`,
        spCondMean.x + 8,
        spCondMean.y - 6,
        dark ? '#fda4af' : '#be123c',
        bg
      );
      ctx.restore();
    }

    // 7. Draggable Probe Point y -> Mahalanobis Distance
    const pMu = this.worldToScreen(g.muX, g.muY);
    const pProbe = this.worldToScreen(this.state.probeX, this.state.probeY);
    const dM = Math.sqrt(mahalanobisSq(g, this.state.probeX, this.state.probeY));

    ctx.save();
    ctx.strokeStyle = dark ? '#fbbf24' : '#d97706';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(pMu.x, pMu.y);
    ctx.lineTo(pProbe.x, pProbe.y);
    ctx.stroke();
    ctx.setLineDash([]);

    const probeAct = this.dragTarget === 'probe' || this.hoverTarget === 'probe';
    if (probeAct) {
      ctx.fillStyle = dark ? '#fbbf24' : '#d97706';
      ctx.globalAlpha = 0.22;
      ctx.beginPath();
      ctx.arc(pProbe.x, pProbe.y, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = dark ? '#18181b' : '#ffffff';
    ctx.strokeStyle = dark ? '#fbbf24' : '#d97706';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(pProbe.x, pProbe.y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    this._drawHaloText(
      `y · dₘ=${formatNum(dM, 2)}σ`,
      pProbe.x + 9,
      pProbe.y - 8,
      dark ? '#fde047' : '#b45309',
      bg
    );

    // 8. Draggable Mean Handle mu
    const muAct = this.dragTarget === 'mu' || this.hoverTarget === 'mu';
    if (muAct) {
      ctx.fillStyle = dark ? '#60a5fa' : '#2563eb';
      ctx.globalAlpha = 0.22;
      ctx.beginPath();
      ctx.arc(pMu.x, pMu.y, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = dark ? '#60a5fa' : '#2563eb';
    ctx.strokeStyle = dark ? '#18181b' : '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(pMu.x, pMu.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    this._drawHaloText(
      muAct ? `μ (${formatNum(g.muX, 1)}, ${formatNum(g.muY, 1)})` : 'μ',
      pMu.x + 10,
      pMu.y - 10,
      dark ? '#93c5fd' : '#1d4ed8',
      bg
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

    const scale = Math.min(this.width, this.height) * 0.13 * this.anim.zoom;
    const persp = 5.5 / (5.5 + depth * 0.18);
    return {
      sx: this.width * 0.5 + rx * scale * persp,
      sy: this.height * 0.62 + py * scale * persp,
      depth,
    };
  }

  _bellColor(hNorm, dark, shade) {
    const t = Math.max(0, Math.min(1, hNorm));
    let r, g, b;
    if (dark) {
      r = 30 + t * 48;
      g = 58 + t * 142;
      b = 138 + t * 112;
    } else {
      r = 219 - t * 182;
      g = 234 - t * 135;
      b = 254 - t * 18;
    }
    const sr = Math.max(0, Math.min(255, Math.round(r * shade)));
    const sg = Math.max(0, Math.min(255, Math.round(g * shade)));
    const sb = Math.max(0, Math.min(255, Math.round(b * shade)));
    return `rgba(${sr}, ${sg}, ${sb}, 0.86)`;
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

    const zScale = 2.6 / Math.max(0.08, g.peakPdf);

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    ctx.fillStyle = dark ? '#09090b' : '#fafaf9';
    ctx.fillRect(0, 0, this.width, this.height);

    // 1. Floor reference axes [-3.2, 3.2]
    ctx.save();
    ctx.strokeStyle = dark ? 'rgba(161, 161, 170, 0.28)' : 'rgba(113, 113, 122, 0.28)';
    ctx.lineWidth = 1.1;
    for (const [ax, ay, lbl] of [
      [3.3, 0, 'x₁'],
      [0, 3.3, 'x₂'],
    ]) {
      const p0 = this._project(-ax, -ay, 0, zScale);
      const p1 = this._project(ax, ay, 0, zScale);
      ctx.beginPath();
      ctx.moveTo(p0.sx, p0.sy);
      ctx.lineTo(p1.sx, p1.sy);
      ctx.stroke();
      ctx.fillStyle = dark ? '#a1a1aa' : '#71717a';
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.fillText(lbl, p1.sx + 4, p1.sy);
    }
    ctx.restore();

    // 2. 3D Gaussian Bell Mesh over [-3.0, 3.0]^2
    const N = 24;
    const R = 3.0;
    const step = (2 * R) / N;
    const pts = [];
    for (let i = 0; i <= N; i++) {
      pts[i] = [];
      const x = -R + step * i;
      for (let j = 0; j <= N; j++) {
        const y = -R + step * j;
        const z = gaussianPdf2D(g, x, y);
        const p = this._project(x, y, z, zScale);
        pts[i][j] = { ...p, x, y, z };
      }
    }

    const lightDir = { x: 0.42, y: -0.52, z: 0.74 };
    const quads = [];
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const p00 = pts[i][j];
        const p10 = pts[i + 1][j];
        const p11 = pts[i + 1][j + 1];
        const p01 = pts[i][j + 1];
        const avgDepth = (p00.depth + p10.depth + p11.depth + p01.depth) * 0.25;
        const avgZ = (p00.z + p10.z + p11.z + p01.z) * 0.25;

        const dzdx = (p10.z - p00.z) * zScale;
        const dzdy = (p01.z - p00.z) * zScale;
        let nx = -dzdx * step;
        let ny = -dzdy * step;
        let nz = step * step;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        nx /= nLen;
        ny /= nLen;
        nz /= nLen;
        const dot = Math.abs(nx * lightDir.x + ny * lightDir.y + nz * lightDir.z);
        const shade = 0.78 + 0.34 * dot;

        quads.push({ p00, p10, p11, p01, avgDepth, avgZ, shade });
      }
    }
    quads.sort((a, b) => b.avgDepth - a.avgDepth);

    ctx.lineWidth = 0.5;
    const strokeMesh = dark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.08)';
    for (const q of quads) {
      ctx.fillStyle = this._bellColor(q.avgZ / g.peakPdf, dark, q.shade);
      ctx.strokeStyle = strokeMesh;
      ctx.beginPath();
      ctx.moveTo(q.p00.sx, q.p00.sy);
      ctx.lineTo(q.p10.sx, q.p10.sy);
      ctx.lineTo(q.p11.sx, q.p11.sy);
      ctx.lineTo(q.p01.sx, q.p01.sy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // 3. Elevated 1sigma and 2sigma rings on the Bell + on floor z=0
    const rx1 = Math.sqrt(g.l1);
    const ry1 = Math.sqrt(g.l2);
    const toWorld = (u1, u2) => ({
      x: g.muX + u1 * g.q1.x + u2 * g.q2.x,
      y: g.muY + u1 * g.q1.y + u2 * g.q2.y,
    });
    for (const [k, zLevel, col] of [
      [1, g.peakPdf * Math.exp(-0.5), dark ? '#60a5fa' : '#2563eb'],
      [2, g.peakPdf * Math.exp(-2), dark ? '#34d399' : '#059669'],
    ]) {
      ctx.strokeStyle = col;
      ctx.lineWidth = k === 1 ? 2.4 : 1.6;
      ctx.beginPath();
      for (let i = 0; i <= 56; i++) {
        const t = (i / 56) * Math.PI * 2;
        const w = toWorld(k * rx1 * Math.cos(t), k * ry1 * Math.sin(t));
        const p = this._project(w.x, w.y, zLevel, zScale);
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      }
      ctx.stroke();
    }

    // 4. Probe point y lifted onto the 3D bell
    const pz = gaussianPdf2D(g, this.state.probeX, this.state.probeY);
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

    ctx.fillStyle = dark ? '#fde047' : '#d97706';
    ctx.beginPath();
    ctx.arc(pTop.sx, pTop.sy, 5.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '600 11px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const pTxt = `p = ${formatNum(pz, 3)}`;
    const ptx = Math.min(this.width - 102, pTop.sx + 8);
    const pty = Math.max(46, pTop.sy - 6);
    const tw = ctx.measureText(pTxt).width;
    ctx.fillStyle = dark ? 'rgba(9, 9, 11, 0.82)' : 'rgba(250, 250, 249, 0.88)';
    ctx.beginPath();
    ctx.roundRect(ptx - 4, pty - 11, tw + 8, 15, 4);
    ctx.fill();
    ctx.fillStyle = dark ? '#fde047' : '#92400e';
    ctx.fillText(pTxt, ptx, pty);

    ctx.fillStyle = dark ? '#a1a1aa' : '#52525b';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.font = '500 10.5px system-ui, -apple-system, sans-serif';
    ctx.globalAlpha = 0.72;
    ctx.fillText(this.width < 380 ? 'Тяни 3D' : 'Потяни для вращения 3D', this.width - 10, this.height - 10);

    ctx.restore();
  }
}
