import { formatNum } from './math.js';
import {
  IDENTITY3,
  axialVector3,
  lerp3,
  multiply3,
  polarDecomposition3,
  rotationAxis3,
  symmetricPart3,
  svd3,
} from './math3.js';

const TAU = Math.PI * 2;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function round2(v) {
  return Math.round(v * 100) / 100;
}

function normalize(v) {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function cross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

/** Rotate a vector around a unit axis (Rodrigues). */
function rotateAroundAxis(v, axis, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const dot = v.x * axis.x + v.y * axis.y + v.z * axis.z;
  const cx = axis.y * v.z - axis.z * v.y;
  const cy = axis.z * v.x - axis.x * v.z;
  const cz = axis.x * v.y - axis.y * v.x;
  const k = 1 - c;
  return {
    x: v.x * c + cx * s + axis.x * dot * k,
    y: v.y * c + cy * s + axis.y * dot * k,
    z: v.z * c + cz * s + axis.z * dot * k,
  };
}

/**
 * Interactive 3x3 matrix scene:
 * the unit sphere is mapped to an ellipsoid, the image of the unit cube shows
 * the volume scaling |det A|, and the three columns can be dragged in 3D.
 */
export class Matrix3DCanvas {
  constructor(canvasEl, callbacks = {}) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');
    this.callbacks = callbacks;

    this.state = {
      matrix: [1.45, 0.25, 0.08, 0.25, 0.9, 0.28, 0.08, 0.28, 0.52],
      morphT: 1,
      theme: 'light',
      yaw: -0.72,
      pitch: 0.46,
      zoom: 1,
      showSphere: true,
      showCube: true,
      showSvd: false,
      showProbe: true,
      showDecomp: false,
      decompMode: 'sk', // 'sk' = A = S + K, 'polar' = A = Q·P
      decompT: 1,
      probe: normalize({ x: 0.9, y: 0.15, z: 0.4 }),
      autoRotate: false,
      expanded: false,
    };

    this.width = 0;
    this.height = 0;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this._sceneScale = 1;
    this._bg = '#fafaf9';

    this.cameraDrag = false;
    this.columnDrag = null;
    this.hoverColumn = null;
    this.probeDrag = false;
    this.hoverProbe = false;
    this.lastPt = null;
    this._arrowHits = [];
    this.pointers = new Map();
    this.pinchLastDist = null;
    this.velYaw = 0;
    this.velPitch = 0;
    this.camAnim = null;
    this._raf = null;
    this._handles = [];

    this.anim = {
      matrix: [...this.state.matrix],
      morphT: this.state.morphT,
      zoom: this.state.zoom,
      decompT: this.state.decompT,
    };

    this._setupResizeObserver();
    this._setupPointer();
  }

  setState(partial, immediate = false) {
    if (partial.matrix) partial = { ...partial, matrix: [...partial.matrix] };
    if (partial.showProbe === false) {
      this.hoverProbe = false;
      this.probeDrag = false;
    }
    Object.assign(this.state, partial);

    if (immediate) {
      if (partial.matrix) this.anim.matrix = [...partial.matrix];
      if (partial.morphT !== undefined) this.anim.morphT = partial.morphT;
      if (partial.zoom !== undefined) this.anim.zoom = partial.zoom;
      if (partial.decompT !== undefined) this.anim.decompT = partial.decompT;
      this.render();
      return;
    }
    this._ensureLoop();
  }

  setView(mode) {
    this.velYaw = 0;
    this.velPitch = 0;
    let ty = -0.72;
    let tp = 0.46;
    if (mode === 'top') {
      ty = 0;
      tp = 1.555;
    } else if (mode === 'side') {
      ty = -0.32;
      tp = 0.12;
    }
    this.camAnim = { sy: this.state.yaw, sp: this.state.pitch, ty, tp, t: 0 };
    this._ensureLoop();
  }

  _ensureLoop() {
    if (this._raf) return;
    let last = performance.now();

    const tick = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      let active = false;
      const k = 1 - Math.exp(-17 * dt);

      for (let i = 0; i < 9; i++) {
        const diff = this.state.matrix[i] - this.anim.matrix[i];
        if (Math.abs(diff) > 0.0008) {
          this.anim.matrix[i] += diff * k;
          active = true;
        } else {
          this.anim.matrix[i] = this.state.matrix[i];
        }
      }

      const dZoom = this.state.zoom - this.anim.zoom;
      if (Math.abs(dZoom) > 0.0008) {
        this.anim.zoom += dZoom * k;
        active = true;
      } else {
        this.anim.zoom = this.state.zoom;
      }

      const dMorph = this.state.morphT - this.anim.morphT;
      if (Math.abs(dMorph) > 0.0008) {
        this.anim.morphT += dMorph * k;
        active = true;
      } else {
        this.anim.morphT = this.state.morphT;
      }

      const dDecomp = this.state.decompT - this.anim.decompT;
      if (Math.abs(dDecomp) > 0.0008) {
        this.anim.decompT += dDecomp * k;
        active = true;
      } else {
        this.anim.decompT = this.state.decompT;
      }

      if (this.camAnim) {
        this.camAnim.t = Math.min(1, this.camAnim.t + dt * 4.4);
        const ease = 1 - Math.pow(1 - this.camAnim.t, 3);
        this.state.yaw = this.camAnim.sy + (this.camAnim.ty - this.camAnim.sy) * ease;
        this.state.pitch = this.camAnim.sp + (this.camAnim.tp - this.camAnim.sp) * ease;
        if (this.camAnim.t >= 1) this.camAnim = null;
        active = true;
      } else if (
        !this.cameraDrag &&
        this.columnDrag == null &&
        !this.probeDrag &&
        (Math.abs(this.velYaw) > 1e-4 || Math.abs(this.velPitch) > 1e-4)
      ) {
        this.state.yaw += this.velYaw;
        this.state.pitch = clamp(this.state.pitch + this.velPitch, 0.08, 1.565);
        const damp = Math.pow(0.88, dt * 60);
        this.velYaw *= damp;
        this.velPitch *= damp;
        if (Math.abs(this.velYaw) < 2e-4) this.velYaw = 0;
        if (Math.abs(this.velPitch) < 2e-4) this.velPitch = 0;
        active = true;
      }

      if (this.state.autoRotate && !this.cameraDrag && this.columnDrag == null && !this.probeDrag) {
        this.state.yaw += dt * 0.42;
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

  _setupResizeObserver() {
    const update = () => {
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      // Large canvases (desktop fullscreen) render at a capped DPR so the
      // translucent shell and its grid stay smooth on high-density screens.
      const area = rect.width * rect.height;
      const cap = area > 1000000 ? 1.75 : area > 500000 ? 2 : 2.5;
      this.dpr = Math.min(window.devicePixelRatio || 1, cap);
      this.width = rect.width;
      this.height = rect.height;
      this.canvas.width = Math.round(rect.width * this.dpr);
      this.canvas.height = Math.round(rect.height * this.dpr);
      this.render();
      if (this.state.autoRotate) this._ensureLoop();
    };
    this._ro = new ResizeObserver(update);
    this._ro.observe(this.canvas);
    update();
  }

  _localPoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  _hitHandle(x, y) {
    let best = null;
    let bestDist = 24 * 24;
    for (const h of this._handles) {
      const d = (h.sx - x) ** 2 + (h.sy - y) ** 2;
      if (d < bestDist) {
        bestDist = d;
        best = h;
      }
    }
    return best;
  }

  _segDist2(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len2 = dx * dx + dy * dy;
    if (len2 < 1e-6) return (px - x1) ** 2 + (py - y1) ** 2;
    let t = ((px - x1) * dx + (py - y1) * dy) / len2;
    t = clamp(t, 0, 1);
    const qx = x1 + t * dx;
    const qy = y1 + t * dy;
    return (px - qx) ** 2 + (py - qy) ** 2;
  }

  _hitColumnBody(x, y) {
    let best = null;
    let bestDist = 13 * 13;
    for (const a of this._arrowHits) {
      const d = this._segDist2(x, y, a.ax, a.ay, a.bx, a.by);
      if (d < bestDist) {
        bestDist = d;
        best = a.index;
      }
    }
    return best;
  }

  _setupPointer() {
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = Math.exp(-e.deltaY * 0.0014);
        const nextZoom = clamp(this.state.zoom * factor, 0.5, 2.7);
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
        this.cameraDrag = false;
        this.columnDrag = null;
        this.probeDrag = false;
        this.pinchLastDist = getPinchDist();
        return;
      }

      const p = this._localPoint(e);
      const hit = this._hitHandle(p.x, p.y);
      this.lastPt = { x: e.clientX, y: e.clientY };

      if (hit) {
        if (hit.kind === 'probe') {
          this.probeDrag = true;
          this.hoverProbe = true;
          this.hoverColumn = null;
        } else {
          this.columnDrag = hit.index;
          this.hoverColumn = hit.index;
          this.hoverProbe = false;
        }
        this.cameraDrag = false;
        this.canvas.setPointerCapture(e.pointerId);
        this.canvas.style.cursor = 'grabbing';
        this.render();
        return;
      }

      // The whole arrow body is a drag target, so columns are easy to grab.
      const bodyIndex = this._hitColumnBody(p.x, p.y);
      if (bodyIndex != null) {
        this.columnDrag = bodyIndex;
        this.hoverColumn = bodyIndex;
        this.hoverProbe = false;
        this.cameraDrag = false;
        this.canvas.setPointerCapture(e.pointerId);
        this.canvas.style.cursor = 'grabbing';
        this.render();
        return;
      }

      this.cameraDrag = true;
      this.canvas.setPointerCapture(e.pointerId);
      this.canvas.style.cursor = 'grabbing';
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.pointers.has(e.pointerId)) {
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      if (this.pointers.size === 2) {
        const dist = getPinchDist();
        if (this.pinchLastDist && dist > 10) {
          const factor = dist / this.pinchLastDist;
          const nextZoom = clamp(this.state.zoom * factor, 0.5, 2.7);
          this.state.zoom = nextZoom;
          this.anim.zoom = nextZoom;
          this.callbacks.onZoomChange?.(nextZoom);
          this.render();
        }
        this.pinchLastDist = dist;
        return;
      }

      if (this.probeDrag && this.lastPt) {
        const dx = e.clientX - this.lastPt.x;
        const dy = e.clientY - this.lastPt.y;
        this.lastPt = { x: e.clientX, y: e.clientY };
        this._dragProbe(dx, dy);
        return;
      }

      if (this.columnDrag != null && this.lastPt) {
        const dx = e.clientX - this.lastPt.x;
        const dy = e.clientY - this.lastPt.y;
        this.lastPt = { x: e.clientX, y: e.clientY };
        this._dragColumn(dx, dy);
        return;
      }

      if (this.cameraDrag && this.lastPt) {
        const dx = e.clientX - this.lastPt.x;
        const dy = e.clientY - this.lastPt.y;
        this.lastPt = { x: e.clientX, y: e.clientY };
        const dyaw = dx * 0.0095;
        const dpitch = dy * 0.0095;
        this.state.yaw += dyaw;
        this.state.pitch = clamp(this.state.pitch + dpitch, 0.08, 1.565);
        this.velYaw = dyaw * 0.55;
        this.velPitch = dpitch * 0.55;
        this.render();
        return;
      }

      const p = this._localPoint(e);
      const hit = this._hitHandle(p.x, p.y);
      const nextProbe = hit?.kind === 'probe';
      const nextColumn =
        hit?.kind === 'column'
          ? hit.index
          : hit
            ? null
            : this._hitColumnBody(p.x, p.y);
      if (nextProbe !== this.hoverProbe || nextColumn !== this.hoverColumn) {
        this.hoverProbe = nextProbe;
        this.hoverColumn = nextColumn;
        this.render();
      }
    });

    const end = (e) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinchLastDist = null;

      if (this.columnDrag != null) {
        this.columnDrag = null;
        try {
          this.canvas.releasePointerCapture(e.pointerId);
        } catch {}
        this.canvas.style.cursor = 'grab';
        this.render();
      }

      if (this.probeDrag) {
        this.probeDrag = false;
        try {
          this.canvas.releasePointerCapture(e.pointerId);
        } catch {}
        this.canvas.style.cursor = 'grab';
        this.render();
      }

      if (this.cameraDrag) {
        this.cameraDrag = false;
        try {
          this.canvas.releasePointerCapture(e.pointerId);
        } catch {}
        this.canvas.style.cursor = 'grab';
        if (Math.abs(this.velYaw) > 0.002 || Math.abs(this.velPitch) > 0.002) {
          this._ensureLoop();
        }
      }

      if (this.state.autoRotate) this._ensureLoop();
    };

    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
    this.canvas.addEventListener('pointerleave', (e) => {
      if (this.pointers.size === 0 && (this.hoverColumn != null || this.hoverProbe)) {
        this.hoverColumn = null;
        this.hoverProbe = false;
        this.render();
      }
    });
  }

  _dragColumn(dx, dy) {
    const c = this.columnDrag;
    if (c == null) return;

    const m = [...this.state.matrix];
    const tip = { x: m[c], y: m[c + 3], z: m[c + 6] };
    const projected = this._project(tip.x, tip.y, tip.z);
    const worldPerPx = 1 / Math.max(1e-4, this._sceneScale * projected.persp);

    const cy = Math.cos(this.state.yaw);
    const sy = Math.sin(this.state.yaw);
    const cp = Math.cos(this.state.pitch);
    const sp = Math.sin(this.state.pitch);

    // Screen-right and screen-up directions expressed in world coordinates.
    const right = { x: cy, y: -sy, z: 0 };
    const up = { x: -sp * sy, y: -sp * cy, z: -cp };

    const wx = (right.x * dx + up.x * dy) * worldPerPx;
    const wy = (right.y * dx + up.y * dy) * worldPerPx;
    const wz = (right.z * dx + up.z * dy) * worldPerPx;

    m[c] = round2(clamp(tip.x + wx, -4, 4));
    m[c + 3] = round2(clamp(tip.y + wy, -4, 4));
    m[c + 6] = round2(clamp(tip.z + wz, -4, 4));

    this.state.matrix = m;
    this.anim.matrix = [...m];
    this.callbacks.onMatrixChange?.([...m]);
    this.render();
  }

  _dragProbe(dx, dy) {
    const cy = Math.cos(this.state.yaw);
    const sy = Math.sin(this.state.yaw);
    const cp = Math.cos(this.state.pitch);
    const sp = Math.sin(this.state.pitch);

    // Camera basis: dragging follows the cursor around the visible sphere.
    const right = { x: cy, y: -sy, z: 0 };
    const up = { x: sp * sy, y: sp * cy, z: cp };

    let p = rotateAroundAxis(this.state.probe, up, dx * 0.0095);
    p = rotateAroundAxis(p, right, dy * 0.0095);
    this.state.probe = normalize(p);
    this.callbacks.onProbeChange?.(this.getProbeInfo());
    this.render();
  }

  _probeData(A = lerp3(IDENTITY3, this.state.matrix, this.state.morphT)) {
    const x = normalize(this.state.probe);
    const ax = {
      x: A[0] * x.x + A[1] * x.y + A[2] * x.z,
      y: A[3] * x.x + A[4] * x.y + A[5] * x.z,
      z: A[6] * x.x + A[7] * x.y + A[8] * x.z,
    };
    return {
      x,
      ax,
      ratio: Math.hypot(ax.x, ax.y, ax.z),
    };
  }

  getProbeInfo() {
    const info = this._probeData();
    return { ...info, ratio: info.ratio };
  }

  _project(x, y, z) {
    const cy = Math.cos(this.state.yaw);
    const sy = Math.sin(this.state.yaw);
    const cp = Math.cos(this.state.pitch);
    const sp = Math.sin(this.state.pitch);

    const rx = x * cy - y * sy;
    const ry = x * sy + y * cy;
    const rz = z;

    const py = -ry * sp - rz * cp;
    const depth = ry * cp - rz * sp;
    const persp = 5 / (5 + depth * 0.34);

    return {
      sx: this.width * 0.5 + rx * this._sceneScale * persp,
      sy: this.height * 0.52 + py * this._sceneScale * persp,
      depth,
      persp,
    };
  }

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  _drawLabel(ctx, text, x, y, color, align = 'left') {
    ctx.font = '700 11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = this._bg;
    ctx.lineWidth = 3.5;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  _drawArrow(ctx, a, b, color, label, opts = {}) {
    const dx = b.sx - a.sx;
    const dy = b.sy - a.sy;
    const len = Math.hypot(dx, dy);
    if (len < 1.5) return;

    const angle = Math.atan2(dy, dx);
    const width = opts.width || 2.4;
    const head = opts.head || 8;

    ctx.save();
    ctx.lineCap = 'round';

    if (!opts.handleOnly) {
      ctx.globalAlpha = opts.alpha ?? 1;
      ctx.setLineDash(opts.dash || []);

      if (opts.halo !== false) {
        ctx.strokeStyle = this._bg;
        ctx.globalAlpha = 0.92 * (opts.alpha ?? 1);
        ctx.lineWidth = width + 3.2;
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        ctx.stroke();
      }

      ctx.globalAlpha = opts.alpha ?? 1;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(b.sx, b.sy);
      ctx.lineTo(
        b.sx - head * Math.cos(angle - 0.44),
        b.sy - head * Math.sin(angle - 0.44)
      );
      ctx.lineTo(
        b.sx - head * 0.72 * Math.cos(angle),
        b.sy - head * 0.72 * Math.sin(angle)
      );
      ctx.lineTo(
        b.sx - head * Math.cos(angle + 0.44),
        b.sy - head * Math.sin(angle + 0.44)
      );
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    if (!opts.bodyOnly) {
      ctx.globalAlpha = opts.alpha ?? 1;
      if (label) {
        let lx = b.sx + Math.cos(angle) * 15;
        let ly = b.sy + Math.sin(angle) * 15;
        if (Math.cos(angle) < -0.2) lx -= 12;
        lx = clamp(lx, 8, this.width - 12);
        ly = clamp(ly, 14, this.height - 16);
        this._drawLabel(ctx, label, lx, ly, color, Math.cos(angle) < -0.2 ? 'right' : 'left');
      }
      ctx.globalAlpha = 1;
    }

    if (!opts.bodyOnly && opts.handle && opts.index != null) {
      ctx.globalAlpha = opts.alpha ?? 1;
      const active = this.hoverColumn === opts.index || this.columnDrag === opts.index;
      const r = active ? 7 : 5.4;
      ctx.beginPath();
      ctx.arc(b.sx, b.sy, r + 2.6, 0, TAU);
      ctx.fillStyle = this._bg;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(b.sx, b.sy, r, 0, TAU);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = this._bg;
      ctx.stroke();
      if (active) {
        ctx.beginPath();
        ctx.arc(b.sx, b.sy, r + 4.5, 0, TAU);
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.38;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      this._handles.push({
        kind: opts.kind || 'column',
        index: opts.index,
        sx: b.sx,
        sy: b.sy,
      });
    }

    ctx.restore();
  }

  _drawReferenceSphere(ctx, dark, nLat, nLon) {
    const base = dark ? '148, 163, 184' : '100, 116, 139';
    const alphaMain = dark ? 0.18 : 0.15;
    const alphaAccent = dark ? 0.3 : 0.24;

    ctx.save();
    ctx.lineWidth = 0.8;

    const curve = (pointAt, alpha, samples = 52) => {
      ctx.strokeStyle = `rgba(${base}, ${alpha})`;
      ctx.beginPath();
      for (let i = 0; i <= samples; i++) {
        const t = (i / samples) * TAU;
        const w = pointAt(t);
        const p = this._project(w.x, w.y, w.z);
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      }
      ctx.stroke();
    };

    // Same latitude/longitude topology as the ellipsoid: every gray line has
    // a blue counterpart, which makes the deformation readable. Only every
    // other line is drawn so the wireframe stays legible.
    const latStep = nLat >= 18 ? 2 : 1;
    const lonStep = nLon >= 24 ? 2 : 1;
    for (let i = 1; i < nLat; i += latStep) {
      const phi = (i / nLat) * Math.PI;
      const r = Math.sin(phi);
      const z = Math.cos(phi);
      curve((t) => ({ x: r * Math.cos(t), y: r * Math.sin(t), z }), i === nLat / 2 ? alphaAccent : alphaMain);
    }

    for (let j = 0; j < nLon; j += lonStep) {
      const theta = (j / nLon) * TAU;
      curve(
        (t) => ({ x: Math.sin(t) * Math.cos(theta), y: Math.sin(t) * Math.sin(theta), z: Math.cos(t) }),
        j === 0 || j === nLon / 2 ? alphaAccent : alphaMain
      );
    }

    ctx.restore();
  }

  _drawEllipsoid(ctx, A, dark, nLat, nLon, alphaScale = 1) {
    const rows = [];

    for (let i = 0; i <= nLat; i++) {
      const phi = (i / nLat) * Math.PI;
      const sinPhi = Math.sin(phi);
      const cosPhi = Math.cos(phi);
      const row = [];
      for (let j = 0; j <= nLon; j++) {
        const theta = (j / nLon) * TAU;
        const sx = sinPhi * Math.cos(theta);
        const sy = sinPhi * Math.sin(theta);
        const sz = cosPhi;
        const wx = A[0] * sx + A[1] * sy + A[2] * sz;
        const wy = A[3] * sx + A[4] * sy + A[5] * sz;
        const wz = A[6] * sx + A[7] * sy + A[8] * sz;
        const p = this._project(wx, wy, wz);
        row.push({ ...p, wx, wy, wz });
      }
      rows.push(row);
    }

    const quads = [];
    const light = normalize({ x: 0.44, y: -0.5, z: 0.74 });

    // Outward normals of an ellipsoid Ax = A^{-T} n, where n is the sphere
    // normal. The cofactor columns give A^{-T} up to det(A), which only affects
    // orientation. Using the analytic normal avoids the dark degenerate cap at
    // the poles that edge-cross shading produces.
    const c1 = { x: A[0], y: A[3], z: A[6] };
    const c2 = { x: A[1], y: A[4], z: A[7] };
    const c3 = { x: A[2], y: A[5], z: A[8] };
    const cof1 = cross(c2, c3);
    const cof2 = cross(c3, c1);
    const cof3 = cross(c1, c2);
    const detA = c1.x * cof1.x + c1.y * cof1.y + c1.z * cof1.z;
    const orient = detA < 0 ? -1 : 1;

    // View direction (into the screen) from the projection above: depth grows
    // along this vector, so the camera looks along +f. A surface faces the
    // camera when its outward normal points against f.
    const cy = Math.cos(this.state.yaw);
    const sy = Math.sin(this.state.yaw);
    const cp = Math.cos(this.state.pitch);
    const sp = Math.sin(this.state.pitch);
    const view = { x: sy * cp, y: cy * cp, z: -sp };

    for (let i = 0; i < nLat; i++) {
      const phiC = ((i + 0.5) / nLat) * Math.PI;
      const sinPhiC = Math.sin(phiC);
      const cosPhiC = Math.cos(phiC);

      for (let j = 0; j < nLon; j++) {
        const p00 = rows[i][j];
        const p10 = rows[i + 1][j];
        const p11 = rows[i + 1][j + 1];
        const p01 = rows[i][j + 1];

        const thetaC = ((j + 0.5) / nLon) * TAU;
        const nsx = sinPhiC * Math.cos(thetaC);
        const nsy = sinPhiC * Math.sin(thetaC);
        const nsz = cosPhiC;
        let nx = (cof1.x * nsx + cof2.x * nsy + cof3.x * nsz) * orient;
        let ny = (cof1.y * nsx + cof2.y * nsy + cof3.y * nsz) * orient;
        let nz = (cof1.z * nsx + cof2.z * nsy + cof3.z * nsz) * orient;
        let nLen = Math.hypot(nx, ny, nz);

        // Near-singular A: fall back to a finite-difference normal.
        if (nLen < 1e-6) {
          const u = { x: p10.wx - p00.wx, y: p10.wy - p00.wy, z: p10.wz - p00.wz };
          const v = { x: p11.wx - p01.wx, y: p11.wy - p01.wy, z: p11.wz - p01.wz };
          nx = u.y * v.z - u.z * v.y;
          ny = u.z * v.x - u.x * v.z;
          nz = u.x * v.y - u.y * v.x;
          nLen = Math.hypot(nx, ny, nz) || 1;
        }
        nx /= nLen;
        ny /= nLen;
        nz /= nLen;

        const dot = nx * light.x + ny * light.y + nz * light.z;
        const facing = Math.abs(dot);
        const spec = Math.pow(Math.max(0, dot), 12);
        const shade = 0.78 + 0.3 * facing;
        const base = dark ? [96, 165, 250] : [37, 99, 235];
        const r = clamp(Math.round(base[0] * shade + 255 * spec * 0.55), 0, 255);
        const g = clamp(Math.round(base[1] * shade + 255 * spec * 0.55), 0, 255);
        const b = clamp(Math.round(base[2] * shade + 255 * spec * 0.55), 0, 255);

        const depth = (p00.depth + p10.depth + p11.depth + p01.depth) * 0.25;
        // Screen-space visibility test: a quad belongs to the near shell when
        // its normal points toward the camera. Using the depth sign alone fails
        // for stretched ellipsoids and leaves notches in the surface.
        const front = nx * view.x + ny * view.y + nz * view.z < 0.06;
        const alpha = (dark ? 0.3 : 0.32) * alphaScale;

        quads.push({
          p00,
          p10,
          p11,
          p01,
          depth,
          front,
          color: `rgba(${r}, ${g}, ${b}, ${alpha})`,
        });
      }
    }

    quads.sort((a, b) => b.depth - a.depth);

    ctx.save();
    ctx.lineWidth = 0.5;
    const frontStroke = dark ? 'rgba(191, 219, 254, 0.11)' : 'rgba(30, 64, 175, 0.09)';
    for (const q of quads) {
      // Only the near shell is painted: for a convex body it fills the whole
      // silhouette, and skipping the far wall keeps the glass clean instead
      // of showing a mosaic of the back facets.
      if (!q.front) continue;
      ctx.strokeStyle = frontStroke;
      ctx.fillStyle = q.color;
      ctx.beginPath();
      ctx.moveTo(q.p00.sx, q.p00.sy);
      ctx.lineTo(q.p10.sx, q.p10.sy);
      ctx.lineTo(q.p11.sx, q.p11.sy);
      ctx.lineTo(q.p01.sx, q.p01.sy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  _decompColors(dark) {
    return {
      s: dark ? '#2dd4bf' : '#0d9488',
      k: dark ? '#fb923c' : '#ea580c',
      sRgb: dark ? '45, 212, 191' : '13, 148, 136',
      kRgb: dark ? '251, 146, 60' : '234, 88, 12',
    };
  }

  _mapPoint(M, sx, sy, sz) {
    return {
      x: M[0] * sx + M[1] * sy + M[2] * sz,
      y: M[3] * sx + M[4] * sy + M[5] * sz,
      z: M[6] * sx + M[7] * sy + M[8] * sz,
    };
  }

  // A light reference wireframe for the symmetric factor P (or S).
  _drawWireEllipsoid(ctx, M, dark, nLat = 10, nLon = 14, colorKey = 's') {
    const cs = this._decompColors(dark);
    const rgb = colorKey === 'k' ? cs.kRgb : cs.sRgb;
    const alphaMain = dark ? 0.3 : 0.28;
    const alphaAccent = dark ? 0.5 : 0.45;
    const samples = 46;

    const curve = (pointAt, alpha) => {
      ctx.strokeStyle = `rgba(${rgb}, ${alpha})`;
      ctx.beginPath();
      for (let i = 0; i <= samples; i++) {
        const t = (i / samples) * TAU;
        const w = pointAt(t);
        const p = this._project(w.x, w.y, w.z);
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      }
      ctx.stroke();
    };

    ctx.save();
    ctx.lineWidth = 1;
    for (let i = 1; i < nLat; i += 2) {
      const phi = (i / nLat) * Math.PI;
      const r = Math.sin(phi);
      const z = Math.cos(phi);
      curve(
        (t) => this._mapPoint(M, r * Math.cos(t), r * Math.sin(t), z),
        i === Math.round(nLat / 2) ? alphaAccent : alphaMain
      );
    }
    for (let j = 0; j < nLon; j += 2) {
      const theta = (j / nLon) * TAU;
      curve(
        (t) =>
          this._mapPoint(
            M,
            Math.sin(t) * Math.cos(theta),
            Math.sin(t) * Math.sin(theta),
            Math.cos(t)
          ),
        j === 0 ? alphaAccent : alphaMain
      );
    }
    ctx.restore();
  }

  _drawSkewDecomp(ctx, A, dark, d, t) {
    const cs = this._decompColors(dark);
    const origin = this._project(0, 0, 0);
    const S = symmetricPart3(A);

    // A e_i = S e_i + t·K e_i, so the column splits into a symmetric step
    // and a perpendicular skew step.
    for (let i = 0; i < 3; i++) {
      const sx = S[i];
      const sy = S[3 + i];
      const sz = S[6 + i];
      const ax = A[i];
      const ay = A[3 + i];
      const az = A[6 + i];
      const sp = this._project(sx, sy, sz);
      const kp = this._project(sx + (ax - sx) * t, sy + (ay - sy) * t, sz + (az - sz) * t);

      if (Math.hypot(sp.sx - origin.sx, sp.sy - origin.sy) > 4) {
        this._drawArrow(ctx, origin, sp, cs.s, null, {
          width: 2,
          head: 7,
          halo: false,
          alpha: 0.8,
        });
        ctx.save();
        ctx.fillStyle = cs.s;
        ctx.beginPath();
        ctx.arc(sp.sx, sp.sy, 2.6, 0, TAU);
        ctx.fill();
        ctx.restore();
      }

      if (t > 0.02 && Math.hypot(kp.sx - sp.sx, kp.sy - sp.sy) > 6) {
        this._drawArrow(ctx, sp, kp, cs.k, null, {
          width: 1.6,
          head: 6.5,
          dash: [5, 4],
          halo: false,
          alpha: 0.9,
        });
      }
    }

    const k = axialVector3(A);
    const len = Math.hypot(k.x, k.y, k.z);
    if (len * t > 0.05 && this.height > 230) {
      const kn = normalize(k);
      const ref = Math.abs(kn.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
      const u = normalize(cross(kn, ref));
      const v = cross(kn, u);
      const R = (0.45 + Math.min(0.45, len * 0.3)) * t;
      const steps = 60;
      const span = Math.PI * 1.45;
      const pts = [];
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * span;
        const x = R * (Math.cos(a) * u.x + Math.sin(a) * v.x);
        const y = R * (Math.cos(a) * u.y + Math.sin(a) * v.y);
        const z = R * (Math.cos(a) * u.z + Math.sin(a) * v.z);
        pts.push(this._project(x, y, z));
      }

      ctx.save();
      ctx.strokeStyle = cs.k;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      pts.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      });
      ctx.stroke();
      ctx.restore();

      const p1 = pts[pts.length - 1];
      this._drawArrow(ctx, pts[pts.length - 4], p1, cs.k, null, {
        width: 1.4,
        head: 6,
        halo: false,
        alpha: 0.9,
      });

      const tip = this._project(k.x, k.y, k.z);
      const back = this._project(-k.x, -k.y, -k.z);
      ctx.save();
      ctx.strokeStyle = cs.k;
      ctx.globalAlpha = 0.3;
      ctx.setLineDash([4, 5]);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(back.sx, back.sy);
      ctx.lineTo(tip.sx, tip.sy);
      ctx.stroke();
      ctx.restore();
      this._drawLabel(
        ctx,
        'k',
        origin.sx + (tip.sx - origin.sx) * 0.62 + 11,
        origin.sy + (tip.sy - origin.sy) * 0.62 - 8,
        cs.k
      );
    }
  }

  _drawPolarDecomp(ctx, A, dark, d, t) {
    const cs = this._decompColors(dark);
    const origin = this._project(0, 0, 0);
    const v1 = d.svd.vectors[0];
    const pAxis = this._mapPoint(d.P, v1.x, v1.y, v1.z);
    const pl = this._project(pAxis.x, pAxis.y, pAxis.z);
    this._drawLabel(
      ctx,
      'P',
      origin.sx + (pl.sx - origin.sx) * 0.78 + 7,
      origin.sy + (pl.sy - origin.sy) * 0.78 - 7,
      cs.s
    );

    if (d.isReflection) return;

    if (d.angle > 0.04) {
      const axis = d.axis;
      const span = 2.35;
      const tip = this._project(axis.x * span, axis.y * span, axis.z * span);
      const back = this._project(-axis.x * span, -axis.y * span, -axis.z * span);
      ctx.save();
      ctx.strokeStyle = cs.k;
      ctx.globalAlpha = 0.28;
      ctx.setLineDash([4, 6]);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(back.sx, back.sy);
      ctx.lineTo(tip.sx, tip.sy);
      ctx.stroke();
      ctx.restore();
      this._drawLabel(ctx, 'ось Q', tip.sx + 8, tip.sy - 6, cs.k);

      const sweep = d.angle * t;
      if (sweep > 0.05) {
        const ref = Math.abs(axis.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
        const u = normalize(cross(axis, ref));
        const v = cross(axis, u);
        const R = 0.95;
        const steps = 56;
        const pts = [];
        for (let i = 0; i <= steps; i++) {
          const a = (i / steps) * sweep;
          const x = R * (Math.cos(a) * u.x + Math.sin(a) * v.x);
          const y = R * (Math.cos(a) * u.y + Math.sin(a) * v.y);
          const z = R * (Math.cos(a) * u.z + Math.sin(a) * v.z);
          pts.push(this._project(x, y, z));
        }
        ctx.save();
        ctx.strokeStyle = cs.k;
        ctx.globalAlpha = 0.72;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        pts.forEach((p, idx) => {
          if (idx === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        });
        ctx.stroke();
        ctx.restore();
        this._drawArrow(ctx, pts[pts.length - 3], pts[pts.length - 1], cs.k, null, {
          width: 1.6,
          head: 6.5,
          halo: false,
          alpha: 0.9,
        });
        const mid = pts[Math.floor(pts.length / 2)];
        this._drawLabel(
          ctx,
          `${Math.round((sweep * 180) / Math.PI)}°`,
          mid.sx + 8,
          mid.sy - 6,
          cs.k
        );
      }
    }
  }

  _drawGround(ctx, dark) {
    const z0 = -1.78;
    const R = 2.5;
    const step = 0.5;
    const base = dark ? '148, 163, 184' : '100, 116, 139';

    ctx.save();
    ctx.lineWidth = 1;
    for (let k = -5; k <= 5; k++) {
      const v = k * step;
      const fade = Math.max(0, 1 - Math.abs(v) / 2.9);
      if (fade <= 0) continue;
      ctx.strokeStyle = `rgba(${base}, ${0.13 * fade})`;

      let a = this._project(-R, v, z0);
      let b = this._project(R, v, z0);
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();

      a = this._project(v, -R, z0);
      b = this._project(v, R, z0);
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawShadow(ctx, A, dark) {
    const z0 = -1.75;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    const nLat = 10;
    const nLon = 16;
    for (let i = 0; i <= nLat; i++) {
      const phi = (i / nLat) * Math.PI;
      const sinPhi = Math.sin(phi);
      const cosPhi = Math.cos(phi);
      for (let j = 0; j < nLon; j++) {
        const theta = (j / nLon) * TAU;
        const sx = sinPhi * Math.cos(theta);
        const sy = sinPhi * Math.sin(theta);
        const sz = cosPhi;
        const wx = A[0] * sx + A[1] * sy + A[2] * sz;
        const wy = A[3] * sx + A[4] * sy + A[5] * sz;
        const p = this._project(wx, wy, z0);
        if (p.sx < minX) minX = p.sx;
        if (p.sx > maxX) maxX = p.sx;
        if (p.sy < minY) minY = p.sy;
        if (p.sy > maxY) maxY = p.sy;
      }
    }

    if (!Number.isFinite(minX)) return;

    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const rx = Math.max(24, (maxX - minX) * 0.5 + 10);
    const ry = Math.max(14, (maxY - minY) * 0.5 + 6);
    const rad = Math.max(rx, ry);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rx / rad, ry / rad);
    const grad = ctx.createRadialGradient(0, 0, rad * 0.08, 0, 0, rad);
    grad.addColorStop(0, dark ? 'rgba(0, 0, 0, 0.5)' : 'rgba(15, 23, 42, 0.17)');
    grad.addColorStop(0.6, dark ? 'rgba(0, 0, 0, 0.22)' : 'rgba(15, 23, 42, 0.07)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rad, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  _drawProjections(ctx, A, dark) {
    const z0 = -1.78;
    const y0 = 2.4;
    const x0 = -2.4;
    const stroke = dark ? 'rgba(148, 163, 184, 0.26)' : 'rgba(100, 116, 139, 0.24)';
    const ghostStroke = dark ? 'rgba(148, 163, 184, 0.1)' : 'rgba(100, 116, 139, 0.09)';
    const floorFill = dark ? 'rgba(148, 163, 184, 0.06)' : 'rgba(100, 116, 139, 0.055)';
    const wallFill = dark ? 'rgba(148, 163, 184, 0.028)' : 'rgba(100, 116, 139, 0.024)';
    const labelColor = dark ? '#71717a' : '#a1a1aa';

    const draw = (boundary, map, opts) => {
      const pts = boundary.map((pt) => {
        const w = map(pt);
        return this._project(w.x, w.y, w.z);
      });

      ctx.beginPath();
      pts.forEach((p, k) => {
        if (k === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      });
      ctx.closePath();
      if (opts.fill) {
        ctx.fillStyle = opts.fill;
        ctx.fill();
      }
      ctx.setLineDash(opts.dash || []);
      ctx.strokeStyle = opts.stroke;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);

      if (opts.label) {
        let edge = pts[0];
        for (const p of pts) {
          if (opts.side === 'min' ? p.sx < edge.sx : p.sx > edge.sx) edge = p;
        }
        const alignRight = opts.side === 'min';
        ctx.font = '600 9.5px system-ui, -apple-system, sans-serif';
        ctx.textAlign = alignRight ? 'right' : 'left';
        ctx.textBaseline = 'middle';
        ctx.globalAlpha = 0.75;
        ctx.fillStyle = labelColor;
        ctx.fillText(
          opts.label,
          clamp(edge.sx + (alignRight ? -6 : 6), 10, this.width - 10),
          clamp(edge.sy, 10, this.height - 10)
        );
        ctx.globalAlpha = 1;
      }
    };

    ctx.save();
    // Orthogonal "shadows" of the ellipsoid on the three coordinate planes.
    // Each one is the image of the unit disk under a pair of matrix rows, so
    // it reads as the 2D action of A on that pair of axes. On narrow screens
    // only the floor shadow is kept, so the scene does not turn into clutter.
    const compact = this.width < 500 || this.height < 230;
    const wallsVisible =
      !compact && Math.abs(Math.cos(this.state.pitch)) > 0.32;
    draw(this._shadowBoundary(A, 0, 1), ({ u, v }) => ({ x: u, y: v, z: z0 }), {
      fill: floorFill,
      stroke,
      label: 'xy',
      side: 'max',
    });
    if (wallsVisible) {
      draw(this._shadowBoundary(A, 0, 2), ({ u, v }) => ({ x: u, y: y0, z: v }), {
        fill: wallFill,
        stroke: ghostStroke,
        label: 'xz',
        side: 'max',
      });
      draw(this._shadowBoundary(A, 1, 2), ({ u, v }) => ({ x: x0, y: u, z: v }), {
        fill: wallFill,
        stroke: ghostStroke,
        label: 'yz',
        side: 'min',
      });
    }
    ctx.restore();
  }

  _shadowBoundary(A, rowA, rowB, samples = 72) {
    const a = [A[rowA * 3], A[rowA * 3 + 1], A[rowA * 3 + 2]];
    const b = [A[rowB * 3], A[rowB * 3 + 1], A[rowB * 3 + 2]];
    const m00 = a[0] * a[0] + a[1] * a[1] + a[2] * a[2];
    const m01 = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const m11 = b[0] * b[0] + b[1] * b[1] + b[2] * b[2];

    const points = [];
    for (let s = 0; s <= samples; s++) {
      const t = (s / samples) * TAU;
      const c = Math.cos(t);
      const sn = Math.sin(t);
      const ux = m00 * c + m01 * sn;
      const uy = m01 * c + m11 * sn;
      const den = Math.sqrt(Math.max(0, c * ux + sn * uy));
      points.push(den < 1e-9 ? { u: 0, v: 0 } : { u: ux / den, v: uy / den });
    }
    return points;
  }

  _drawCube(ctx, A, dark) {
    const c0 = { x: A[0], y: A[3], z: A[6] };
    const c1 = { x: A[1], y: A[4], z: A[7] };
    const c2 = { x: A[2], y: A[5], z: A[8] };

    const corner = (i, j, k) => ({
      x: c0.x * i + c1.x * j + c2.x * k,
      y: c0.y * i + c1.y * j + c2.y * k,
      z: c0.z * i + c1.z * j + c2.z * k,
    });

    const points = [];
    for (let i = 0; i <= 1; i++) {
      for (let j = 0; j <= 1; j++) {
        for (let k = 0; k <= 1; k++) {
          const w = corner(i, j, k);
          points.push({ ...this._project(w.x, w.y, w.z), key: `${i}${j}${k}` });
        }
      }
    }

    const edges = [
      ['000', '100'], ['010', '110'], ['001', '101'], ['011', '111'],
      ['000', '010'], ['100', '110'], ['001', '011'], ['101', '111'],
      ['000', '001'], ['100', '101'], ['010', '011'], ['110', '111'],
    ];

    ctx.save();
    ctx.strokeStyle = dark ? 'rgba(147, 197, 253, 0.34)' : 'rgba(37, 99, 235, 0.28)';
    ctx.lineWidth = 1.1;
    for (const [aKey, bKey] of edges) {
      const a = points.find((p) => p.key === aKey);
      const b = points.find((p) => p.key === bKey);
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawAxes(ctx, dark) {
    const color = dark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(100, 116, 139, 0.45)';
    const labelColor = dark ? '#a1a1aa' : '#52525b';
    const axes = [
      { x: 1, y: 0, z: 0, label: 'x₁' },
      { x: 0, y: 1, z: 0, label: 'x₂' },
      { x: 0, y: 0, z: 1, label: 'x₃' },
    ];

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 4]);
    for (const ax of axes) {
      const neg = this._project(-ax.x * 1.55, -ax.y * 1.55, -ax.z * 1.55);
      const pos = this._project(ax.x * 1.55, ax.y * 1.55, ax.z * 1.55);
      ctx.beginPath();
      ctx.moveTo(neg.sx, neg.sy);
      ctx.lineTo(pos.sx, pos.sy);
      ctx.stroke();

      const labelPos = this._project(ax.x * 1.72, ax.y * 1.72, ax.z * 1.72);
      // On short canvases the z label would sit under the floating scene
      // toolbar, so the dashed axis alone carries the direction there.
      if (ax.z && this.height < 400) continue;
      // Push the label perpendicular to the axis line so it never lands on a
      // matrix column label that happens to point the same way on screen.
      const dx = pos.sx - neg.sx;
      const dy = pos.sy - neg.sy;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const lx = clamp(labelPos.sx + nx * 11, 8, this.width - 24);
      const ly = clamp(labelPos.sy + ny * 11, 12, this.height - 14);
      this._drawLabel(ctx, ax.label, lx, ly, labelColor, 'center');
    }
    ctx.restore();
  }

  _drawSvdAxes(ctx, dark, svd) {
    const color = dark ? '#fbbf24' : '#b45309';
    const origin = this._project(0, 0, 0);
    const names = ['σ₁', 'σ₂', 'σ₃'];

    for (let i = 0; i < 3; i++) {
      const sigma = svd.sigmas[i];
      const u = svd.u[i];
      if (sigma < 1e-3 || Math.hypot(u.x, u.y, u.z) < 0.5) continue;

      const end = this._project(u.x * sigma, u.y * sigma, u.z * sigma);
      const neg = this._project(-u.x * sigma, -u.y * sigma, -u.z * sigma);

      ctx.save();
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.moveTo(neg.sx, neg.sy);
      ctx.lineTo(origin.sx, origin.sy);
      ctx.stroke();
      ctx.restore();

      this._drawArrow(ctx, origin, end, color, names[i], {
        width: 1.45,
        head: 6,
        dash: [5, 4],
      });
    }
  }

  _drawChip(ctx, text, x, y, color, dark) {
    ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    const w = ctx.measureText(text).width + 12;
    const h = 19;
    const tx = clamp(x - w / 2, 6, this.width - w - 6);
    const ty = clamp(y - h / 2, 6, this.height - h - 6);
    this._roundRect(ctx, tx, ty, w, h, 6);
    ctx.fillStyle = dark ? 'rgba(9, 9, 11, 0.9)' : 'rgba(255, 255, 255, 0.94)';
    ctx.fill();
    ctx.strokeStyle = dark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(24, 24, 27, 0.1)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, tx + w / 2, ty + h / 2 + 0.5);
  }

  _probeColors(dark) {
    return {
      x: dark ? '#e2e8f0' : '#334155',
      ax: dark ? '#22d3ee' : '#0e7490',
      link: dark ? 'rgba(148, 163, 184, 0.55)' : 'rgba(100, 116, 139, 0.5)',
    };
  }

  _drawProbeXBody(ctx, origin, px, dark) {
    const c = this._probeColors(dark);
    this._drawArrow(ctx, origin, px, c.x, null, {
      width: 1.6,
      head: 6.5,
      dash: [4, 4],
      halo: false,
      alpha: 0.95,
      bodyOnly: true,
    });
  }

  _drawProbeAx(ctx, origin, px, axp, ratio, dark) {
    const c = this._probeColors(dark);

    // Tether between x and Ax makes the stretch visible as a displacement.
    ctx.save();
    ctx.strokeStyle = c.link;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(px.sx, px.sy);
    ctx.lineTo(axp.sx, axp.sy);
    ctx.stroke();
    ctx.restore();

    this._drawArrow(ctx, origin, axp, c.ax, 'Ax', {
      width: 2.5,
      head: 8.5,
      bodyOnly: false,
      halo: true,
    });

    if (Math.hypot(axp.sx - px.sx, axp.sy - px.sy) > 24) {
      const mx = (px.sx + axp.sx) * 0.5;
      const my = (px.sy + axp.sy) * 0.5;
      this._drawChip(ctx, `×${formatNum(ratio, 2)}`, mx, my - 13, c.ax, dark);
    }

    this._drawLabel(ctx, 'x', px.sx + 9, px.sy + 13, c.x, 'left');
  }

  _drawProbeHandle(ctx, px, dark) {
    const c = this._probeColors(dark);
    const active = this.hoverProbe || this.probeDrag;
    const r = active ? 6.2 : 5.2;

    ctx.save();
    ctx.translate(px.sx, px.sy);
    ctx.rotate(Math.PI / 4);
    this._roundRect(ctx, -r - 2.2, -r - 2.2, (r + 2.2) * 2, (r + 2.2) * 2, 3);
    ctx.fillStyle = this._bg;
    ctx.fill();
    this._roundRect(ctx, -r, -r, r * 2, r * 2, 2.5);
    ctx.fillStyle = c.x;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = this._bg;
    ctx.stroke();
    ctx.restore();

    if (active) {
      ctx.beginPath();
      ctx.arc(px.sx, px.sy, r + 5.5, 0, TAU);
      ctx.strokeStyle = c.x;
      ctx.globalAlpha = 0.4;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    this._handles.push({ kind: 'probe', index: -1, sx: px.sx, sy: px.sy });
  }

  _drawContribution(ctx, A, active, dark, colors, names) {
    const x = normalize(this.state.probe);
    const xv = [x.x, x.y, x.z];
    const cols = [
      { x: A[0], y: A[3], z: A[6] },
      { x: A[1], y: A[4], z: A[7] },
      { x: A[2], y: A[5], z: A[8] },
    ];

    const origin = this._project(0, 0, 0);
    const pts = [origin];
    const acc = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < 3; i++) {
      acc.x += cols[i].x * xv[i];
      acc.y += cols[i].y * xv[i];
      acc.z += cols[i].z * xv[i];
      pts.push(this._project(acc.x, acc.y, acc.z));
    }

    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const on = i === active;
      const a = pts[i];
      const b = pts[i + 1];
      if (Math.hypot(b.sx - a.sx, b.sy - a.sy) < 1.5) continue;
      ctx.globalAlpha = on ? 0.95 : 0.28;
      ctx.strokeStyle = colors[i];
      ctx.lineWidth = on ? 3 : 1.5;
      ctx.setLineDash(on ? [] : [4, 4]);
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
      ctx.setLineDash([]);
      if (i < 2) {
        ctx.beginPath();
        ctx.arc(b.sx, b.sy, on ? 2.6 : 2, 0, TAU);
        ctx.fillStyle = colors[i];
        ctx.fill();
      }
    }
    ctx.restore();

    const a = pts[active];
    const b = pts[active + 1];
    const dx = b.sx - a.sx;
    const dy = b.sy - a.sy;
    const len = Math.hypot(dx, dy);
    if (len > 18) {
      const mx = (a.sx + b.sx) * 0.5;
      const my = (a.sy + b.sy) * 0.5;
      const nx = -dy / len;
      const ny = dx / len;
      const sub = ['₁', '₂', '₃'][active];
      this._drawChip(
        ctx,
        `x${sub}·${names[active]}`,
        mx + nx * 20,
        my + ny * 20,
        colors[active],
        dark
      );
    }
  }

  render() {
    if (!this.width || !this.height) return;
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    const dark = this.state.theme === 'dark';
    const A = lerp3(IDENTITY3, this.anim.matrix, this.anim.morphT);
    const svd = svd3(A);
    const decomp = this.state.showDecomp ? polarDecomposition3(A) : null;
    const decompT = clamp(this.anim.decompT, 0, 1);

    // In polar mode the visible ellipsoid travels from P to Q·P = A.
    let shell = A;
    if (decomp && this.state.decompMode === 'polar') {
      if (decomp.isReflection) {
        shell = lerp3(decomp.P, A, decompT);
      } else {
        shell = multiply3(
          rotationAxis3(decomp.axis, (decomp.angle * decompT * 180) / Math.PI),
          decomp.P
        );
      }
    }
    const svdShell = decomp && this.state.decompMode === 'polar' ? svd3(shell) : svd;

    const extent = Math.max(1e-4, svd.sigma1);
    const fit = 1 / Math.max(1, Math.pow(extent, 0.62));
    this._sceneScale = Math.min(W, H) * 0.34 * this.anim.zoom * fit;
    this._bg = dark ? '#09090b' : '#fafaf9';
    this._handles = [];

    // Mesh density follows the painted area: small phones stay light, big
    // fullscreen canvases get a finer shell and a finer reference grid.
    const mesh = Math.round(clamp(Math.sqrt(W * H) / 24, 12, 26));
    const nLat = mesh;
    const nLon = Math.round(mesh * 1.55);

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    ctx.fillStyle = this._bg;
    ctx.fillRect(0, 0, W, H);

    const glow = ctx.createRadialGradient(W * 0.5, H * 0.5, 0, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
    glow.addColorStop(0, dark ? 'rgba(96, 165, 250, 0.10)' : 'rgba(37, 99, 235, 0.055)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // Depth anchors: floor grid, soft contact shadow, and the orthogonal
    // projections of the ellipsoid onto the coordinate planes.
    this._drawGround(ctx, dark);
    this._drawShadow(ctx, shell, dark);
    this._drawProjections(ctx, shell, dark);

    if (this.state.showSphere) this._drawReferenceSphere(ctx, dark, nLat, nLon);

    const origin = this._project(0, 0, 0);
    const columns = [
      { x: A[0], y: A[3], z: A[6] },
      { x: A[1], y: A[4], z: A[7] },
      { x: A[2], y: A[5], z: A[8] },
    ];
    const colors = dark
      ? ['#fb7185', '#34d399', '#a78bfa']
      : ['#e11d48', '#059669', '#7c3aed'];
    const names = ['Ae₁', 'Ae₂', 'Ae₃'];

    const arrows = columns.map((col, i) => {
      const tip = this._project(col.x, col.y, col.z);
      return {
        col,
        i,
        tip,
        color: colors[i],
        name: names[i],
        visible: Math.hypot(col.x, col.y, col.z) >= 1e-4,
        behind: tip.depth > 0.02,
      };
    });

    const activeColumn =
      this.columnDrag != null ? this.columnDrag : this.hoverColumn;
    this._arrowHits = arrows
      .filter((a) => a.visible)
      .map((a) => ({
        index: a.i,
        ax: origin.sx,
        ay: origin.sy,
        bx: a.tip.sx,
        by: a.tip.sy,
      }));
    const arrowAlpha = (i) =>
      (activeColumn == null || i === activeColumn ? 1 : 0.26) * (decomp ? 0.62 : 1);

    // Arrows pointing away are painted before the shell, so the glassy surface
    // hides them like it would in a real 3D scene.
    for (const a of arrows) {
      if (!a.visible || !a.behind) continue;
      this._drawArrow(ctx, origin, a.tip, a.color, null, {
        width: 2.4,
        head: 8.5,
        bodyOnly: true,
        halo: false,
        alpha: 0.6 * arrowAlpha(a.i),
      });
    }

    const probe = this.state.showProbe ? this._probeData(A) : null;
    const probePx = probe ? this._project(probe.x.x, probe.x.y, probe.x.z) : null;
    const probeAx = probe ? this._project(probe.ax.x, probe.ax.y, probe.ax.z) : null;
    if (probe) this._drawProbeXBody(ctx, origin, probePx, dark);

    this._drawEllipsoid(ctx, shell, dark, nLat, nLon, decomp ? 0.62 : 1);
    if (decomp) {
      // The decomposition grids sit inside the glass shell, so they have to be
      // painted on top of it or the blue facets swallow them. In polar mode
      // the teal P grid turns into the orange Q·P grid as the slider moves.
      // Small stages get a sparser grid so the lines do not turn into moiré.
      const wLat = this.height < 380 ? 6 : 8;
      const wLon = this.height < 380 ? 8 : 12;
      if (this.state.decompMode === 'polar') {
        this._drawWireEllipsoid(ctx, decomp.P, dark, wLat, wLon, 's');
        if (decompT > 0.02) this._drawWireEllipsoid(ctx, shell, dark, wLat, wLon, 'k');
      } else {
        this._drawWireEllipsoid(ctx, symmetricPart3(A), dark, wLat, wLon, 's');
      }
    }
    if (this.state.showCube) this._drawCube(ctx, A, dark);
    if (this.state.showSvd) this._drawSvdAxes(ctx, dark, svdShell);
    this._drawAxes(ctx, dark);

    if (decomp) {
      if (this.state.decompMode === 'sk') {
        this._drawSkewDecomp(ctx, A, dark, decomp, decompT);
      } else {
        this._drawPolarDecomp(ctx, A, dark, decomp, decompT);
      }
    }

    for (const a of arrows) {
      if (!a.visible || a.behind) continue;
      this._drawArrow(ctx, origin, a.tip, a.color, null, {
        width: a.i === activeColumn ? 3.2 : 2.7,
        head: 9.5,
        bodyOnly: true,
        alpha: arrowAlpha(a.i),
      });
    }

    if (probe) this._drawProbeAx(ctx, origin, probePx, probeAx, probe.ratio, dark);
    if (probe && activeColumn != null) {
      this._drawContribution(ctx, A, activeColumn, dark, colors, names);
    }

    // Handles and labels always stay on top so they remain readable and grabbable.
    for (const a of arrows) {
      if (!a.visible) continue;
      this._drawArrow(ctx, origin, a.tip, a.color, a.name, {
        width: 2.7,
        head: 9.5,
        handle: true,
        index: a.i,
        handleOnly: true,
        alpha: arrowAlpha(a.i),
      });
    }
    if (probe) this._drawProbeHandle(ctx, probePx, dark);

    // Origin marker.
    ctx.fillStyle = dark ? '#e4e4e7' : '#18181b';
    ctx.beginPath();
    ctx.arc(origin.sx, origin.sy, 2.4, 0, TAU);
    ctx.fill();

    // Coordinate readout for the grabbed column or the probe point.
    if (probe && (this.probeDrag || this.hoverProbe)) {
      const info = this._probeData(A);
      const txt = `x = (${formatNum(info.x.x, 2)}, ${formatNum(info.x.y, 2)}, ${formatNum(info.x.z, 2)})`;
      this._drawChip(ctx, txt, probePx.sx, probePx.sy - 38, this._probeColors(dark).x, dark);
    } else if (activeColumn != null) {
      const col = columns[activeColumn];
      const tip = this._project(col.x, col.y, col.z);
      const txt = `(${formatNum(col.x, 2)}, ${formatNum(col.y, 2)}, ${formatNum(col.z, 2)})`;
      this._drawChip(ctx, txt, tip.sx, tip.sy - 38, colors[activeColumn], dark);
    }

    if (W >= 560 && H >= 240) {
      ctx.fillStyle = dark ? '#a1a1aa' : '#52525b';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.font = '500 10.5px system-ui, -apple-system, sans-serif';
      ctx.globalAlpha = 0.72;
      ctx.fillText(
        this.state.expanded
          ? 'Тяни сцену · Aeᵢ и x · наведи на Aeᵢ — вклад · Esc — выйти'
          : 'Тяни сцену · наконечники Aeᵢ и x · наведи на Aeᵢ — вклад',
        W - 12,
        // In fullscreen the morph bar and zoom pills sit along the bottom edge
        this.state.expanded ? H - 52 : H - 12
      );
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }
}
