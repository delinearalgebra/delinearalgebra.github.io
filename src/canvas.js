import {
  applyMatrix,
  classifyQuadraticForm,
  computeEigen,
  computeSVD,
  det,
  formatNum,
  lerpMatrix,
  quadraticForm,
} from './math.js';

const IDENTITY = [1, 0, 0, 1];

export class MatrixCanvas {
  constructor(canvasEl, callbacks = {}) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');
    this.callbacks = callbacks;

    this.state = {
      matrix: [1.4, 0.5, 0.2, 1.1],
      morphT: 1, // 0 = I, 1 = matrix
      theta: Math.PI / 5, // probe vector angle on unit circle
      zoom: 1, // 1 => ~2.8 world units per half-min-dimension
      layers: {
        grid: true,
        basis: true,
        svd: false,
        eigen: true,
        probe: true,
        area: true,
        contours: false,
        shadow: false,
      },
      descentPath: [],
      theme: 'light',
    };

    this.width = 0;
    this.height = 0;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.dragTarget = null; // 'c1' | 'c2' | 'probe' | null
    this.hoverTarget = null;
    this.pointers = new Map();
    this.pinchLastDist = null;

    this._setupResizeObserver();
    this._setupPointerEvents();
  }

  setState(partial) {
    Object.assign(this.state, partial);
    this.render();
  }

  setLayers(layers) {
    this.state.layers = { ...this.state.layers, ...layers };
    this.render();
  }

  getActiveMatrix() {
    return lerpMatrix(IDENTITY, this.state.matrix, this.state.morphT);
  }

  getPixelsPerUnit() {
    const minDim = Math.min(this.width, this.height);
    return (minDim / 5.6) * this.state.zoom;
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
    const updateSize = () => {
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      this.width = rect.width;
      this.height = rect.height;
      this.canvas.width = Math.round(rect.width * this.dpr);
      this.canvas.height = Math.round(rect.height * this.dpr);
      this.render();
    };
    this._ro = new ResizeObserver(updateSize);
    this._ro.observe(this.canvas);
    updateSize();
  }

  _getCanvasCoords(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }

  _hitTest(sx, sy) {
    const A = this.getActiveMatrix();
    const hitRadius = 26; // comfortable for touch & mouse

    if (this.state.layers.probe) {
      const px = Math.cos(this.state.theta);
      const py = Math.sin(this.state.theta);
      const sp = this.worldToScreen(px, py);
      if (Math.hypot(sx - sp.x, sy - sp.y) <= hitRadius) {
        return 'probe';
      }
    }

    if (this.state.layers.basis && this.state.morphT > 0.05) {
      const s1 = this.worldToScreen(A[0], A[2]);
      const s2 = this.worldToScreen(A[1], A[3]);
      const d1 = Math.hypot(sx - s1.x, sy - s1.y);
      const d2 = Math.hypot(sx - s2.x, sy - s2.y);
      if (d1 <= hitRadius && d1 <= d2) return 'c1';
      if (d2 <= hitRadius) return 'c2';
    }

    return null;
  }

  _setupPointerEvents() {
    const snap = (val) => {
      const step = 0.05;
      const rounded = Math.round(val / step) * step;
      // Snap cleanly to exact integers or 0.5 when very close
      for (const anchor of [-3, -2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 3]) {
        if (Math.abs(val - anchor) < 0.055) return anchor;
      }
      return Math.round(rounded * 100) / 100;
    };

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = Math.exp(-e.deltaY * 0.0014);
        const nextZoom = Math.max(0.28, Math.min(4.5, this.state.zoom * factor));
        if (Math.abs(nextZoom - this.state.zoom) > 1e-4) {
          this.state.zoom = nextZoom;
          this.callbacks.onZoomChange?.(nextZoom);
          this.render();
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
      const pt = this._getCanvasCoords(e);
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
        this.canvas.style.cursor = 'grabbing';
        this.render();
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const pt = this._getCanvasCoords(e);
      if (this.pointers.has(e.pointerId)) {
        this.pointers.set(e.pointerId, pt);
      }

      if (this.pointers.size === 2) {
        const dist = getPinchDist();
        if (this.pinchLastDist && dist > 10) {
          const factor = dist / this.pinchLastDist;
          const nextZoom = Math.max(0.28, Math.min(4.5, this.state.zoom * factor));
          this.state.zoom = nextZoom;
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
          this.canvas.style.cursor = hover ? 'grab' : 'default';
          this.render();
        }
        return;
      }

      const w = this.screenToWorld(pt.x, pt.y);

      if (this.dragTarget === 'probe') {
        let angle = Math.atan2(w.y, w.x);
        if (angle < 0) angle += Math.PI * 2;
        this.state.theta = angle;
        this.callbacks.onThetaChange?.(angle);
        this.render();
      } else if (this.dragTarget === 'c1' || this.dragTarget === 'c2') {
        // If user drags a column while morphT < 1, auto-snap morphT to 1 for direct editing
        if (this.state.morphT < 0.99) {
          this.state.morphT = 1;
          this.callbacks.onMorphReset?.(1);
        }
        const m = [...this.state.matrix];
        const nx = snap(w.x);
        const ny = snap(w.y);
        if (this.dragTarget === 'c1') {
          m[0] = nx;
          m[2] = ny;
        } else {
          m[1] = nx;
          m[3] = ny;
        }
        this.state.matrix = m;
        this.callbacks.onMatrixChange?.(m);
        this.render();
      }
    });

    const endDrag = (e) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) {
        this.pinchLastDist = null;
      }
      if (this.dragTarget) {
        this.dragTarget = null;
        try {
          this.canvas.releasePointerCapture(e.pointerId);
        } catch {}
        this.canvas.style.cursor = this.hoverTarget ? 'grab' : 'default';
        this.render();
      }
    };

    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
  }

  _palette() {
    const dark = this.state.theme === 'dark';
    return {
      bg: dark ? '#09090b' : '#fafaf9',
      staticGrid: dark ? 'rgba(161, 161, 170, 0.08)' : 'rgba(24, 24, 27, 0.055)',
      staticAxes: dark ? 'rgba(161, 161, 170, 0.28)' : 'rgba(24, 24, 27, 0.22)',
      morphedGrid: dark ? 'rgba(56, 189, 248, 0.18)' : 'rgba(37, 99, 235, 0.13)',
      morphedAxisX: dark ? 'rgba(251, 113, 133, 0.36)' : 'rgba(225, 29, 72, 0.24)',
      morphedAxisY: dark ? 'rgba(52, 211, 153, 0.36)' : 'rgba(5, 150, 105, 0.24)',
      ghostCircle: dark ? 'rgba(161, 161, 170, 0.35)' : 'rgba(113, 113, 122, 0.38)',
      ellipsePos: dark ? '#60a5fa' : '#2563eb',
      ellipseNeg: dark ? '#c084fc' : '#9333ea',
      ellipseSing: dark ? '#fbbf24' : '#d97706',
      ellipseFillPos: dark ? 'rgba(96, 165, 250, 0.11)' : 'rgba(37, 99, 235, 0.08)',
      ellipseFillNeg: dark ? 'rgba(192, 132, 252, 0.13)' : 'rgba(147, 51, 234, 0.09)',
      areaFillPos: dark ? 'rgba(96, 165, 250, 0.13)' : 'rgba(37, 99, 235, 0.11)',
      areaFillNeg: dark ? 'rgba(192, 132, 252, 0.15)' : 'rgba(147, 51, 234, 0.12)',
      c1: dark ? '#fb7185' : '#e11d48',
      c2: dark ? '#34d399' : '#059669',
      svd: dark ? '#f472b6' : '#db2777',
      eigen: dark ? '#a78bfa' : '#7c3aed',
      probeIn: dark ? '#fbbf24' : '#d97706',
      probeOut: dark ? '#fde047' : '#b45309',
      contourPos: dark ? 'rgba(52, 211, 153, 0.36)' : 'rgba(5, 150, 105, 0.28)',
      contourNeg: dark ? 'rgba(244, 114, 182, 0.36)' : 'rgba(219, 39, 119, 0.28)',
      contourZero: dark ? 'rgba(161, 161, 170, 0.45)' : 'rgba(113, 113, 122, 0.45)',
      shadowPos: dark ? '#34d399' : '#059669',
      shadowNeg: dark ? '#f472b6' : '#db2777',
      text: dark ? '#f4f4f5' : '#18181b',
      mutedText: dark ? '#a1a1aa' : '#71717a',
      handleBg: dark ? '#18181b' : '#ffffff',
      pillBg: dark ? 'rgba(24, 24, 27, 0.88)' : 'rgba(255, 255, 255, 0.9)',
    };
  }

  _drawArrow(x1, y1, x2, y2, color, width = 2.5, headSize = 10) {
    const ctx = this.ctx;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 2) return;
    const angle = Math.atan2(dy, dx);
    const actualHead = Math.min(headSize, len * 0.45);

    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2 - Math.cos(angle) * (actualHead * 0.55), y2 - Math.sin(angle) * (actualHead * 0.55));
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(
      x2 - actualHead * Math.cos(angle - Math.PI / 7),
      y2 - actualHead * Math.sin(angle - Math.PI / 7)
    );
    ctx.lineTo(
      x2 - actualHead * Math.cos(angle + Math.PI / 7),
      y2 - actualHead * Math.sin(angle + Math.PI / 7)
    );
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  render() {
    if (!this.width || !this.height) return;
    const ctx = this.ctx;
    const pal = this._palette();
    const A = this.getActiveMatrix();
    const dt = det(A);
    const ppu = this.getPixelsPerUnit();
    const origin = this.worldToScreen(0, 0);

    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    this._labelRects = [];

    // Background
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, this.width, this.height);

    // 1. Static background reference grid & axes
    const maxWorldX = Math.ceil((this.width * 0.5) / ppu) + 1;
    const maxWorldY = Math.ceil((this.height * 0.5) / ppu) + 1;

    ctx.lineWidth = 1;
    ctx.strokeStyle = pal.staticGrid;
    ctx.beginPath();
    for (let gx = -maxWorldX; gx <= maxWorldX; gx++) {
      const sx = origin.x + gx * ppu;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, this.height);
    }
    for (let gy = -maxWorldY; gy <= maxWorldY; gy++) {
      const sy = origin.y - gy * ppu;
      ctx.moveTo(0, sy);
      ctx.lineTo(this.width, sy);
    }
    ctx.stroke();

    // Static axes + tick numbers
    ctx.strokeStyle = pal.staticAxes;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(0, origin.y);
    ctx.lineTo(this.width, origin.y);
    ctx.moveTo(origin.x, 0);
    ctx.lineTo(origin.x, this.height);
    ctx.stroke();

    ctx.save();
    ctx.fillStyle = pal.mutedText;
    ctx.font = '500 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let gx = -maxWorldX; gx <= maxWorldX; gx++) {
      if (gx === 0) continue;
      if (ppu < 35 && gx % 2 !== 0) continue;
      const sx = origin.x + gx * ppu;
      if (sx > 14 && sx < this.width - 14) {
        ctx.fillText(String(gx), sx, origin.y + 5);
      }
    }
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let gy = -maxWorldY; gy <= maxWorldY; gy++) {
      if (gy === 0) continue;
      if (ppu < 35 && gy % 2 !== 0) continue;
      const sy = origin.y - gy * ppu;
      if (sy > 12 && sy < this.height - 12) {
        ctx.fillText(String(gy), origin.x - 6, sy);
      }
    }
    ctx.restore();

    // 1b. Quadratic Form Level Curves (z = x^T A x = const)
    if (this.state.layers.contours) {
      this._drawContours(A, pal);
    }

    // 2. Morphed coordinate grid
    if (this.state.layers.grid) {
      const gridRange = 8;
      ctx.save();
      ctx.lineWidth = 1;
      for (let i = -gridRange; i <= gridRange; i++) {
        // Vertical lines x = i, y in [-gridRange, gridRange]
        const p1 = applyMatrix(A, i, -gridRange);
        const p2 = applyMatrix(A, i, gridRange);
        const s1 = this.worldToScreen(p1.x, p1.y);
        const s2 = this.worldToScreen(p2.x, p2.y);
        ctx.strokeStyle = i === 0 ? pal.morphedAxisY : pal.morphedGrid;
        ctx.lineWidth = i === 0 ? 1.6 : 1;
        ctx.beginPath();
        ctx.moveTo(s1.x, s1.y);
        ctx.lineTo(s2.x, s2.y);
        ctx.stroke();

        // Horizontal lines y = i, x in [-gridRange, gridRange]
        const q1 = applyMatrix(A, -gridRange, i);
        const q2 = applyMatrix(A, gridRange, i);
        const t1 = this.worldToScreen(q1.x, q1.y);
        const t2 = this.worldToScreen(q2.x, q2.y);
        ctx.strokeStyle = i === 0 ? pal.morphedAxisX : pal.morphedGrid;
        ctx.lineWidth = i === 0 ? 1.6 : 1;
        ctx.beginPath();
        ctx.moveTo(t1.x, t1.y);
        ctx.lineTo(t2.x, t2.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 3. Determinant area parallelogram (unit square image)
    if (this.state.layers.area && Math.abs(dt) > 1e-4) {
      const p0 = origin;
      const p1 = this.worldToScreen(A[0], A[2]);
      const p2 = this.worldToScreen(A[0] + A[1], A[2] + A[3]);
      const p3 = this.worldToScreen(A[1], A[3]);

      ctx.save();
      ctx.fillStyle = dt >= 0 ? pal.areaFillPos : pal.areaFillNeg;
      ctx.strokeStyle = dt >= 0 ? 'rgba(2, 132, 199, 0.35)' : 'rgba(147, 51, 234, 0.35)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.lineTo(p3.x, p3.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 4. Ghost Unit Circle (Reference S^1)
    ctx.save();
    if (this.state.layers.contours) {
      // In Relief lens, highlight S^1 in gold to match the lifted loop on the 3D surface
      ctx.strokeStyle = pal.probeIn;
      ctx.lineWidth = 2.2;
      ctx.globalAlpha = 0.85;
      ctx.setLineDash([6, 4]);
    } else {
      ctx.strokeStyle = pal.ghostCircle;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 5]);
    }
    ctx.beginPath();
    ctx.arc(origin.x, origin.y, ppu, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 5. Transformed Unit Circle (Ellipse / Segment / Origin)
    const isSingular = Math.abs(dt) < 1e-3;
    const ellipseColor = isSingular
      ? pal.ellipseSing
      : dt >= 0
      ? pal.ellipsePos
      : pal.ellipseNeg;
    const ellipseFill = dt >= 0 ? pal.ellipseFillPos : pal.ellipseFillNeg;

    const steps = 160;
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const ang = (i / steps) * Math.PI * 2;
      const pt = applyMatrix(A, Math.cos(ang), Math.sin(ang));
      const sp = this.worldToScreen(pt.x, pt.y);
      if (i === 0) ctx.moveTo(sp.x, sp.y);
      else ctx.lineTo(sp.x, sp.y);
    }
    ctx.closePath();
    if (this.state.layers.contours) {
      // Keep transformed ellipse subtle so level curves and S^1 stand out
      ctx.strokeStyle = ellipseColor;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
    } else {
      if (!isSingular) {
        ctx.fillStyle = ellipseFill;
        ctx.fill();
      }
      ctx.strokeStyle = ellipseColor;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.restore();

    // Orientation arrows along the transformed circle perimeter (shows reflection flip!)
    if (!isSingular && !this.state.layers.contours) {
      const markerAngles = [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75];
      for (const ang of markerAngles) {
        const pt = applyMatrix(A, Math.cos(ang), Math.sin(ang));
        const tang = applyMatrix(A, -Math.sin(ang), Math.cos(ang));
        const sp = this.worldToScreen(pt.x, pt.y);
        // screen y is flipped relative to world y
        const vx = tang.x;
        const vy = -tang.y;
        const vlen = Math.hypot(vx, vy);
        if (vlen > 1e-4) {
          const ux = vx / vlen;
          const uy = vy / vlen;
          const sz = 7;
          ctx.save();
          ctx.fillStyle = ellipseColor;
          ctx.beginPath();
          ctx.moveTo(sp.x + ux * sz, sp.y + uy * sz);
          ctx.lineTo(sp.x - ux * sz * 0.6 - uy * sz * 0.65, sp.y - uy * sz * 0.6 + ux * sz * 0.65);
          ctx.lineTo(sp.x - ux * sz * 0.6 + uy * sz * 0.65, sp.y - uy * sz * 0.6 - ux * sz * 0.65);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }
    } else {
      // Zero matrix dot
      const svd = computeSVD(A);
      if (svd.sigma1 < 1e-3) {
        ctx.save();
        ctx.fillStyle = pal.ellipseSing;
        ctx.beginPath();
        ctx.arc(origin.x, origin.y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 6. Eigenvectors (real eigen-spans)
    if (this.state.layers.eigen) {
      const eig = computeEigen(A);
      if (eig.type !== 'complex' && !eig.isAllSpace) {
        ctx.save();
        eig.vectors.forEach((v, idx) => {
          const far = 20;
          const sA = this.worldToScreen(-v.x * far, -v.y * far);
          const sB = this.worldToScreen(v.x * far, v.y * far);
          ctx.strokeStyle = pal.eigen;
          ctx.globalAlpha = 0.45;
          ctx.lineWidth = 1.5;
          ctx.setLineDash([6, 5]);
          ctx.beginPath();
          ctx.moveTo(sA.x, sA.y);
          ctx.lineTo(sB.x, sB.y);
          ctx.stroke();

          ctx.globalAlpha = 0.9;
          ctx.setLineDash([]);
          const lam = eig.values[idx].re;
          if (Math.abs(lam) > 0.08) {
            const tip = this.worldToScreen(v.x * lam, v.y * lam);
            this._drawArrow(origin.x, origin.y, tip.x, tip.y, pal.eigen, 2, 8);
            this._drawTextHalo(`λ${idx + 1}=${formatNum(lam, 2)}`, tip.x + 8, tip.y - 8, pal.eigen, pal.bg, '600 11px system-ui, -apple-system, sans-serif');
          }
        });
        ctx.restore();
      }
    }

    // 7. SVD Principal Semi-Axes (sigma_1 u_1, sigma_2 u_2)
    if (this.state.layers.svd) {
      const svd = computeSVD(A);
      ctx.save();
      if (svd.sigma1 > 1e-3) {
        const s1 = this.worldToScreen(svd.u1.x * svd.sigma1, svd.u1.y * svd.sigma1);
        this._drawArrow(origin.x, origin.y, s1.x, s1.y, pal.svd, 2.2, 8);
        this._drawTextHalo(`σ₁=${formatNum(svd.sigma1, 2)}`, s1.x + 6, s1.y - 6, pal.svd, pal.bg, '600 11px system-ui, -apple-system, sans-serif');
      }
      if (svd.sigma2 > 1e-3) {
        const s2 = this.worldToScreen(svd.u2.x * svd.sigma2, svd.u2.y * svd.sigma2);
        this._drawArrow(origin.x, origin.y, s2.x, s2.y, pal.svd, 2.2, 8);
        this._drawTextHalo(`σ₂=${formatNum(svd.sigma2, 2)}`, s2.x + 6, s2.y + 12, pal.svd, pal.bg, '600 11px system-ui, -apple-system, sans-serif');
      }
      ctx.restore();
    }

    // 8. Basis vectors & Draggable Columns c1, c2
    if (this.state.layers.basis) {
      // Ghost î and ĵ
      const ghostI = this.worldToScreen(1, 0);
      const ghostJ = this.worldToScreen(0, 1);
      ctx.save();
      ctx.globalAlpha = 0.32;
      this._drawArrow(origin.x, origin.y, ghostI.x, ghostI.y, pal.c1, 1.8, 7);
      this._drawArrow(origin.x, origin.y, ghostJ.x, ghostJ.y, pal.c2, 1.8, 7);
      ctx.restore();

      const c1 = this.worldToScreen(A[0], A[2]);
      const c2 = this.worldToScreen(A[1], A[3]);

      this._drawArrow(origin.x, origin.y, c1.x, c1.y, pal.c1, 3, 10);
      this._drawArrow(origin.x, origin.y, c2.x, c2.y, pal.c2, 3, 10);

      // Draggable handles on c1, c2 with live coordinate label when hovered/dragged
      const c1Active = this.dragTarget === 'c1' || this.hoverTarget === 'c1';
      const c2Active = this.dragTarget === 'c2' || this.hoverTarget === 'c2';
      this._drawHandle(
        c1.x,
        c1.y,
        pal.c1,
        pal.handleBg,
        c1Active,
        c1Active ? `Aî (${formatNum(A[0], 2)}, ${formatNum(A[2], 2)})` : 'Aî'
      );
      this._drawHandle(
        c2.x,
        c2.y,
        pal.c2,
        pal.handleBg,
        c2Active,
        c2Active ? `Aĵ (${formatNum(A[1], 2)}, ${formatNum(A[3], 2)})` : 'Aĵ'
      );
    }

    // 9. Interactive Probe Vector x(theta) -> Ax(theta)
    if (this.state.layers.probe) {
      const px = Math.cos(this.state.theta);
      const py = Math.sin(this.state.theta);
      const ax = applyMatrix(A, px, py);

      const spIn = this.worldToScreen(px, py);
      const spOut = this.worldToScreen(ax.x, ax.y);

      // Subtle angle arc from +X to x(theta)
      const normTheta = ((this.state.theta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const arcR = Math.min(28, ppu * 0.34);
      if (arcR > 10 && normTheta > 0.04) {
        ctx.save();
        ctx.strokeStyle = pal.probeIn;
        ctx.fillStyle = pal.probeIn;
        ctx.globalAlpha = 0.14;
        ctx.beginPath();
        ctx.moveTo(origin.x, origin.y);
        ctx.arc(origin.x, origin.y, arcR, 0, -normTheta, true);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(origin.x, origin.y, arcR, 0, -normTheta, true);
        ctx.stroke();
        ctx.restore();
      }

      // Mapping dashed line from x to Ax
      ctx.save();
      ctx.strokeStyle = pal.probeIn;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(spIn.x, spIn.y);
      ctx.lineTo(spOut.x, spOut.y);
      ctx.stroke();
      ctx.restore();

      // Input vector x
      this._drawArrow(origin.x, origin.y, spIn.x, spIn.y, pal.probeIn, 2, 7);
      // Output vector Ax
      this._drawArrow(origin.x, origin.y, spOut.x, spOut.y, pal.probeOut, 2.5, 9);

      // Output dot
      ctx.save();
      ctx.fillStyle = pal.probeOut;
      ctx.beginPath();
      ctx.arc(spOut.x, spOut.y, 5.5, 0, Math.PI * 2);
      ctx.fill();
      this._drawTextHalo('Ax', spOut.x + 9, spOut.y - 6, pal.text, pal.bg, '700 11px system-ui, -apple-system, sans-serif');
      ctx.restore();

      // Draggable input handle x on unit circle
      const probeActive = this.dragTarget === 'probe' || this.hoverTarget === 'probe';
      const deg = Math.round((normTheta * 180) / Math.PI);
      this._drawHandle(
        spIn.x,
        spIn.y,
        pal.probeIn,
        pal.handleBg,
        probeActive,
        probeActive ? `x · ${deg}°` : 'x'
      );
    }

    // 9b. Gradient descent ball trail on 2D contours (synced with 3D surface)
    if (this.state.layers.contours && this.state.descentPath && this.state.descentPath.length > 0) {
      const path = this.state.descentPath;
      ctx.save();
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      path.forEach((pt, idx) => {
        const sp = this.worldToScreen(pt.x, pt.y);
        if (idx === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      });
      ctx.stroke();

      const last = path[path.length - 1];
      const spBall = this.worldToScreen(last.x, last.y);
      ctx.fillStyle = '#ef4444';
      ctx.strokeStyle = pal.handleBg;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(spBall.x, spBall.y, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 10. Ray & Shadow Projection of Ax onto x (x^T A x = x · (Ax))
    if (this.state.layers.shadow) {
      this._drawShadow(A, pal);
    }

    ctx.restore();
  }

  _drawTextHalo(text, x, y, color, bgColor, font) {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const w = ctx.measureText(text).width;
    const h = 13;
    let tx = x;
    let ty = y;
    const overlaps = (rx, ry) =>
      this._labelRects.some(
        (b) => rx < b.x + b.w + 4 && rx + w + 4 > b.x && ry - h < b.y && ry > b.y - b.h - 2
      );
    if (overlaps(tx, ty)) {
      const candidates = [
        [x, y + 16],
        [x, y - 16],
        [x - w - 16, y],
        [x + 14, y + 16],
        [x, y + 30],
        [x, y - 30],
      ];
      for (const [cx, cy] of candidates) {
        if (!overlaps(cx, cy)) {
          tx = cx;
          ty = cy;
          break;
        }
      }
    }
    tx = Math.max(6, Math.min(this.width - w - 6, tx));
    ty = Math.max(14, Math.min(this.height - 6, ty));
    this._labelRects.push({ x: tx, y: ty, w, h });

    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = bgColor;
    ctx.strokeText(text, tx, ty);
    ctx.fillStyle = color;
    ctx.fillText(text, tx, ty);
    ctx.restore();
  }

  _drawContours(A, pal) {
    const ctx = this.ctx;
    const qf = classifyQuadraticForm(A);
    const { l1, l2, q1, q2 } = qf;
    const eps = 1e-3;
    if (Math.abs(l1) <= eps && Math.abs(l2) <= eps) return;

    const toWorld = (u1, u2) => ({
      x: u1 * q1.x + u2 * q2.x,
      y: u1 * q1.y + u2 * q2.y,
    });

    const levels = [0.25, 0.5, 1, 2, 4, 8];
    const far = Math.max(12, 10 / Math.max(0.25, this.state.zoom));
    ctx.save();

    // Principal orthogonal axes of symmetric part (q1 = purple, q2 = emerald) matching 3D curves
    for (const [vec, col] of [
      [q1, pal.eigen],
      [q2, pal.c2],
    ]) {
      const a1 = this.worldToScreen(-vec.x * far, -vec.y * far);
      const a2 = this.worldToScreen(vec.x * far, vec.y * far);
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(a1.x, a1.y);
      ctx.lineTo(a2.x, a2.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1.5;

    if (l1 > eps && l2 > eps) {
      // Bowl: ellipses l1 u1^2 + l2 u2^2 = c
      ctx.strokeStyle = pal.contourPos;
      for (const c of levels) {
        const rx = Math.sqrt(c / l1);
        const ry = Math.sqrt(c / l2);
        ctx.beginPath();
        for (let i = 0; i <= 96; i++) {
          const t = (i / 96) * Math.PI * 2;
          const w = toWorld(rx * Math.cos(t), ry * Math.sin(t));
          const s = this.worldToScreen(w.x, w.y);
          if (i === 0) ctx.moveTo(s.x, s.y);
          else ctx.lineTo(s.x, s.y);
        }
        ctx.stroke();
      }
    } else if (l1 < -eps && l2 < -eps) {
      // Dome: ellipses (-l1) u1^2 + (-l2) u2^2 = |c|
      ctx.strokeStyle = pal.contourNeg;
      for (const c of levels) {
        const rx = Math.sqrt(c / -l1);
        const ry = Math.sqrt(c / -l2);
        ctx.beginPath();
        for (let i = 0; i <= 96; i++) {
          const t = (i / 96) * Math.PI * 2;
          const w = toWorld(rx * Math.cos(t), ry * Math.sin(t));
          const s = this.worldToScreen(w.x, w.y);
          if (i === 0) ctx.moveTo(s.x, s.y);
          else ctx.lineTo(s.x, s.y);
        }
        ctx.stroke();
      }
    } else if (l1 > eps && l2 < -eps) {
      // Saddle: hyperbolas + zero asymptotes
      const tmax = Math.max(2.6, 2.2 / Math.max(0.35, this.state.zoom));
      const segs = 48;
      // Positive branches (l1 u1^2 - |l2| u2^2 = c)
      ctx.strokeStyle = pal.contourPos;
      for (const c of [0.3, 0.8, 1.8, 3.5]) {
        const ax = Math.sqrt(c / l1);
        const by = Math.sqrt(c / -l2);
        for (const sign of [-1, 1]) {
          ctx.beginPath();
          for (let i = 0; i <= segs; i++) {
            const t = -tmax + (i / segs) * (2 * tmax);
            const w = toWorld(sign * ax * Math.cosh(t), by * Math.sinh(t));
            const s = this.worldToScreen(w.x, w.y);
            if (i === 0) ctx.moveTo(s.x, s.y);
            else ctx.lineTo(s.x, s.y);
          }
          ctx.stroke();
        }
      }
      // Negative branches
      ctx.strokeStyle = pal.contourNeg;
      for (const c of [0.3, 0.8, 1.8, 3.5]) {
        const ax = Math.sqrt(c / l1);
        const by = Math.sqrt(c / -l2);
        for (const sign of [-1, 1]) {
          ctx.beginPath();
          for (let i = 0; i <= segs; i++) {
            const t = -tmax + (i / segs) * (2 * tmax);
            const w = toWorld(ax * Math.sinh(t), sign * by * Math.cosh(t));
            const s = this.worldToScreen(w.x, w.y);
            if (i === 0) ctx.moveTo(s.x, s.y);
            else ctx.lineTo(s.x, s.y);
          }
          ctx.stroke();
        }
      }
      // Zero-height asymptotes
      ctx.strokeStyle = pal.contourZero;
      ctx.setLineDash([4, 4]);
      const k = Math.sqrt(l1 / -l2);
      for (const sign of [-1, 1]) {
        const w1 = toWorld(-far, -far * sign / k);
        const w2 = toWorld(far, far * sign / k);
        const s1 = this.worldToScreen(w1.x, w1.y);
        const s2 = this.worldToScreen(w2.x, w2.y);
        ctx.beginPath();
        ctx.moveTo(s1.x, s1.y);
        ctx.lineTo(s2.x, s2.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    } else {
      // Trough (one zero eigenvalue): parallel lines
      const activeLam = Math.abs(l1) > eps ? l1 : l2;
      const isPos = activeLam > 0;
      ctx.strokeStyle = isPos ? pal.contourPos : pal.contourNeg;
      for (const c of [0.25, 0.75, 1.5, 3]) {
        const d = Math.sqrt(c / Math.abs(activeLam));
        for (const sign of [-1, 1]) {
          const w1 = isPos ? toWorld(sign * d, -far) : toWorld(-far, sign * d);
          const w2 = isPos ? toWorld(sign * d, far) : toWorld(far, sign * d);
          const s1 = this.worldToScreen(w1.x, w1.y);
          const s2 = this.worldToScreen(w2.x, w2.y);
          ctx.beginPath();
          ctx.moveTo(s1.x, s1.y);
          ctx.lineTo(s2.x, s2.y);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  _drawShadow(A, pal) {
    const ctx = this.ctx;
    const origin = this.worldToScreen(0, 0);
    const qf = classifyQuadraticForm(A);

    // Subtle extremum axes q1 (peak) and q2 (valley) of symmetric part
    const axisSpan = Math.max(8, 7 / Math.max(0.25, this.state.zoom));
    ctx.save();
    for (const [vec, col] of [
      [qf.q1, pal.shadowPos],
      [qf.q2, pal.eigen],
    ]) {
      const a1 = this.worldToScreen(-vec.x * axisSpan, -vec.y * axisSpan);
      const a2 = this.worldToScreen(vec.x * axisSpan, vec.y * axisSpan);
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.25;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(a1.x, a1.y);
      ctx.lineTo(a2.x, a2.y);
      ctx.stroke();
    }
    ctx.restore();

    // Polar envelope traced by the shadow tip: P(t) = (x(t)^T A x(t)) * x(t)
    ctx.save();
    const steps = 120;
    for (let i = 0; i < steps; i++) {
      const t0 = (i / steps) * Math.PI * 2;
      const t1 = ((i + 1) / steps) * Math.PI * 2;
      const c0 = Math.cos(t0);
      const s0 = Math.sin(t0);
      const c1 = Math.cos(t1);
      const s1 = Math.sin(t1);
      const q0 = quadraticForm(A, c0, s0);
      const q1 = quadraticForm(A, c1, s1);
      const p0 = this.worldToScreen(q0 * c0, q0 * s0);
      const p1 = this.worldToScreen(q1 * c1, q1 * s1);
      ctx.strokeStyle = q0 + q1 >= 0 ? pal.shadowPos : pal.shadowNeg;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
    ctx.restore();

    const px = Math.cos(this.state.theta);
    const py = Math.sin(this.state.theta);
    const ax = applyMatrix(A, px, py);
    const sVal = quadraticForm(A, px, py);

    const projX = sVal * px;
    const projY = sVal * py;

    const rayFar = Math.max(8, 7 / Math.max(0.25, this.state.zoom));
    const rA = this.worldToScreen(-px * rayFar, -py * rayFar);
    const rB = this.worldToScreen(px * rayFar, py * rayFar);
    const spOut = this.worldToScreen(ax.x, ax.y);
    const spProj = this.worldToScreen(projX, projY);

    ctx.save();

    // Infinite ray line along x
    ctx.strokeStyle = pal.probeIn;
    ctx.globalAlpha = 0.32;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(rA.x, rA.y);
    ctx.lineTo(rB.x, rB.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Perpendicular drop line from Ax onto the ray
    const perpWorldDist = Math.hypot(ax.x - projX, ax.y - projY);
    if (perpWorldDist > 0.02) {
      ctx.globalAlpha = 0.75;
      ctx.strokeStyle = pal.mutedText;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(spOut.x, spOut.y);
      ctx.lineTo(spProj.x, spProj.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Tiny right-angle square at spProj
      const dxRay = spProj.x - origin.x;
      const dyRay = spProj.y - origin.y;
      const rLen = Math.hypot(dxRay, dyRay);
      const ux = rLen > 1e-3 ? dxRay / rLen : px;
      const uy = rLen > 1e-3 ? dyRay / rLen : -py;
      const dxPerp = spOut.x - spProj.x;
      const dyPerp = spOut.y - spProj.y;
      const pLen = Math.hypot(dxPerp, dyPerp);
      if (pLen > 8) {
        const vx = dxPerp / pLen;
        const vy = dyPerp / pLen;
        const sz = 7;
        ctx.beginPath();
        ctx.moveTo(spProj.x + vx * sz, spProj.y + vy * sz);
        ctx.lineTo(spProj.x + vx * sz - ux * sz, spProj.y + vy * sz - uy * sz);
        ctx.lineTo(spProj.x - ux * sz, spProj.y - uy * sz);
        ctx.stroke();
      }
    }

    // Highlighted shadow segment along the ray (length = x^T A x)
    const shColor = sVal >= 0 ? pal.shadowPos : pal.shadowNeg;
    ctx.globalAlpha = 0.95;
    ctx.strokeStyle = shColor;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(origin.x, origin.y);
    ctx.lineTo(spProj.x, spProj.y);
    ctx.stroke();

    // Shadow endpoint dot & non-overlapping pill badge
    ctx.fillStyle = shColor;
    ctx.beginPath();
    ctx.arc(spProj.x, spProj.y, 4.5, 0, Math.PI * 2);
    ctx.fill();

    const isAligned = perpWorldDist <= 0.04 && Math.hypot(ax.x, ax.y) > 0.1;
    const labelText = isAligned
      ? `Ax = λx · тень ${formatNum(sVal, 2)}`
      : `тень xᵀAx = ${formatNum(sVal, 2)}`;

    ctx.globalAlpha = 1;
    ctx.font = '700 11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(labelText).width;
    // Place badge on the opposite side of Ax relative to ray midpoint so it avoids covering Ax or x
    const midX = (origin.x + spProj.x) * 0.5;
    const midY = (origin.y + spProj.y) * 0.5;
    const perpSide = (spOut.x - midX) * py + (spOut.y - midY) * px;
    const sideSign = perpSide >= 0 ? -1 : 1;
    const nx = -py * sideSign;
    const ny = -px * sideSign;
    let lx = midX + nx * 24 - tw * 0.5;
    let ly = midY + ny * 24;
    lx = Math.max(10, Math.min(this.width - tw - 14, lx));
    ly = Math.max(18, Math.min(this.height - 16, ly));

    ctx.fillStyle = pal.pillBg;
    ctx.strokeStyle = shColor;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(lx - 6, ly - 9.5, tw + 12, 19, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = shColor;
    ctx.fillText(labelText, lx, ly + 0.5);

    ctx.restore();
  }

  _drawHandle(x, y, color, bgColor, active, label) {
    const ctx = this.ctx;
    const pal = this._palette();
    ctx.save();
    if (active) {
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.22;
      ctx.beginPath();
      ctx.arc(x, y, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = bgColor;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    this._drawTextHalo(label, x + 10, y - 10, color, pal.bg, '700 12px system-ui, -apple-system, sans-serif');
    ctx.restore();
  }
}
