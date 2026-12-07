import { applyMatrix, classifyQuadraticForm, formatNum, lerpMatrix, quadraticForm } from './math.js';

const IDENTITY = [1, 0, 0, 1];

export class QuadForm3D {
  constructor(canvasEl, callbacks = {}) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');
    this.callbacks = callbacks;
    this.state = {
      matrix: [1.4, 0.5, 0.2, 1.1],
      morphT: 1,
      theta: Math.PI / 5,
      theme: 'light',
      yaw: -0.68,
      pitch: 0.52,
      zoom: 1,
      descentPath: [], // array of {x, y, z}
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

    this.anim = {
      matrix: [...this.state.matrix],
      morphT: this.state.morphT,
      theta: this.state.theta,
      zoom: this.state.zoom,
    };

    this._setupResizeObserver();
    this._setupPointer();
  }

  setState(partial, immediate = false) {
    if (partial.matrix) partial.matrix = [...partial.matrix];
    Object.assign(this.state, partial);
    if (immediate) {
      if (partial.matrix) this.anim.matrix = [...partial.matrix];
      if (partial.morphT !== undefined) this.anim.morphT = partial.morphT;
      if (partial.theta !== undefined) this.anim.theta = partial.theta;
      if (partial.zoom !== undefined) this.anim.zoom = partial.zoom;
      this.render();
      return;
    }
    this._ensureLoop();
  }

  _ensureLoop() {
    if (this._raf) return;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      let active = false;
      const k = 1 - Math.exp(-18 * dt);

      for (let i = 0; i < 4; i++) {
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

      const dTheta = Math.atan2(
        Math.sin(this.state.theta - this.anim.theta),
        Math.cos(this.state.theta - this.anim.theta)
      );
      if (Math.abs(dTheta) > 0.0008) {
        this.anim.theta = (this.anim.theta + dTheta * k + Math.PI * 2) % (Math.PI * 2);
        active = true;
      } else {
        this.anim.theta = this.state.theta;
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

  setView(mode) {
    this.velYaw = 0;
    this.velPitch = 0;
    let ty = -0.68;
    let tp = 0.52;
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
      if (this.pointers.has(e.pointerId)) {
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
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

    // Rotate around vertical Z axis (yaw)
    const rx = x * cy - y * sy;
    const ry = x * sy + y * cy;
    const rz = z * zScale;

    // Tilt (pitch): pitch = pi/2 => top-down looking at xy plane
    const py = -ry * sp - rz * cp;
    const depth = ry * cp - rz * sp;

    const scale = Math.min(this.width, this.height) * 0.29 * this.anim.zoom;
    const persp = 5.0 / (5.0 + depth * 0.35);
    return {
      sx: this.width * 0.5 + rx * scale * persp,
      sy: this.height * 0.54 + py * scale * persp,
      depth,
    };
  }

  _heightColor(zNorm, dark, shade = 1) {
    const t = Math.max(-1, Math.min(1, zNorm));
    let r, g, b;
    if (t >= 0) {
      r = dark ? 14 + t * 24 : 226 - t * 185;
      g = dark ? 112 + t * 82 : 232 - t * 62;
      b = dark ? 140 + t * 80 : 240 - t * 88;
    } else {
      const k = -t;
      r = dark ? 132 + k * 92 : 228 - k * 16;
      g = dark ? 68 - k * 28 : 220 - k * 148;
      b = dark ? 178 + k * 42 : 240 - k * 82;
    }
    const sr = Math.max(0, Math.min(255, Math.round(r * shade)));
    const sg = Math.max(0, Math.min(255, Math.round(g * shade)));
    const sb = Math.max(0, Math.min(255, Math.round(b * shade)));
    return `rgba(${sr}, ${sg}, ${sb}, 0.84)`;
  }

  render() {
    if (!this.width || !this.height) return;
    const ctx = this.ctx;
    const dark = this.state.theme === 'dark';
    const A = lerpMatrix(IDENTITY, this.anim.matrix, this.anim.morphT);
    const qf = classifyQuadraticForm(A);

    const maxEigen = Math.max(1, Math.abs(qf.l1), Math.abs(qf.l2));
    const zScale = 0.58 / maxEigen;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    ctx.fillStyle = dark ? '#09090b' : '#fafaf9';
    ctx.fillRect(0, 0, this.width, this.height);

    // 1. Floor z=0 unit circle (with soft disc) & axes
    ctx.save();
    ctx.fillStyle = dark ? 'rgba(148, 163, 184, 0.06)' : 'rgba(100, 116, 139, 0.06)';
    ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(100, 116, 139, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    for (let i = 0; i <= 64; i++) {
      const ang = (i / 64) * Math.PI * 2;
      const p = this._project(Math.cos(ang), Math.sin(ang), 0, zScale);
      if (i === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

    // On saddle, mark z=0 asymptotes on the floor plane
    if (qf.l1 > 1e-3 && qf.l2 < -1e-3) {
      const k = Math.sqrt(qf.l1 / -qf.l2);
      ctx.strokeStyle = dark ? 'rgba(161, 161, 170, 0.32)' : 'rgba(113, 113, 122, 0.32)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      for (const sign of [-1, 1]) {
        const u1 = 1.05;
        const u2 = (u1 * sign) / k;
        const wx = u1 * qf.q1.x + u2 * qf.q2.x;
        const wy = u1 * qf.q1.y + u2 * qf.q2.y;
        const pA = this._project(-wx, -wy, 0, zScale);
        const pB = this._project(wx, wy, 0, zScale);
        ctx.beginPath();
        ctx.moveTo(pA.sx, pA.sy);
        ctx.lineTo(pB.sx, pB.sy);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    for (const [ax, ay, lbl] of [
      [1.35, 0, 'x₁'],
      [0, 1.35, 'x₂'],
    ]) {
      const p0 = this._project(-ax, -ay, 0, zScale);
      const p1 = this._project(ax, ay, 0, zScale);
      ctx.beginPath();
      ctx.moveTo(p0.sx, p0.sy);
      ctx.lineTo(p1.sx, p1.sy);
      ctx.stroke();
      ctx.fillStyle = dark ? '#94a3b8' : '#64748b';
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.fillText(lbl, p1.sx + 4, p1.sy);
    }
    ctx.restore();

    // 2. 3D Surface mesh over [-1.15, 1.15]^2 with directional surface shading
    const N = 22;
    const R = 1.15;
    const step = (2 * R) / N;
    const pts = [];
    for (let i = 0; i <= N; i++) {
      pts[i] = [];
      const x = -R + step * i;
      for (let j = 0; j <= N; j++) {
        const y = -R + step * j;
        const z = quadraticForm(A, x, y);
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

        // World-space surface normal via cross product of tangent vectors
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

    ctx.lineWidth = 0.6;
    const strokeMesh = dark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.11)';
    for (const q of quads) {
      ctx.fillStyle = this._heightColor(q.avgZ / (maxEigen * 1.4), dark, q.shade);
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

    // 3. Level rings on 3D surface (for bowl / dome) so "Top view = 2D contours" is obvious
    const eps = 1e-3;
    if ((qf.l1 > eps && qf.l2 > eps) || (qf.l1 < -eps && qf.l2 < -eps)) {
      const sign = qf.l1 > 0 ? 1 : -1;
      const toW = (u1, u2) => ({
        x: u1 * qf.q1.x + u2 * qf.q2.x,
        y: u1 * qf.q1.y + u2 * qf.q2.y,
      });
      ctx.strokeStyle = dark ? 'rgba(255, 255, 255, 0.36)' : 'rgba(15, 23, 42, 0.3)';
      ctx.lineWidth = 1.1;
      for (const c of [0.35, 0.9, 1.8]) {
        const rx = Math.sqrt(c / Math.abs(qf.l1));
        const ry = Math.sqrt(c / Math.abs(qf.l2));
        if (rx > 1.25 || ry > 1.25) continue;
        ctx.beginPath();
        for (let i = 0; i <= 48; i++) {
          const t = (i / 48) * Math.PI * 2;
          const w = toW(rx * Math.cos(t), ry * Math.sin(t));
          const p = this._project(w.x, w.y, sign * c, zScale);
          if (i === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        }
        ctx.stroke();
      }
    }

    // 4. Principal eigen-curves on surface (q1, q2)
    for (const [vec, col] of [
      [qf.q1, dark ? '#a78bfa' : '#7c3aed'],
      [qf.q2, dark ? '#34d399' : '#059669'],
    ]) {
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let k = -16; k <= 16; k++) {
        const t = (k / 16) * 1.15;
        const wx = vec.x * t;
        const wy = vec.y * t;
        const z = quadraticForm(A, wx, wy);
        const p = this._project(wx, wy, z, zScale);
        if (k === -16) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      }
      ctx.stroke();
    }

    // 5. Translucent height curtain under S^1 + Lifted Unit Circle on the 3D surface
    const ribbonSegs = 72;
    for (let i = 0; i < ribbonSegs; i++) {
      const a0 = (i / ribbonSegs) * Math.PI * 2;
      const a1 = ((i + 1) / ribbonSegs) * Math.PI * 2;
      const x0 = Math.cos(a0);
      const y0 = Math.sin(a0);
      const x1 = Math.cos(a1);
      const y1 = Math.sin(a1);
      const z0 = quadraticForm(A, x0, y0);
      const z1 = quadraticForm(A, x1, y1);
      const f0 = this._project(x0, y0, 0, zScale);
      const f1 = this._project(x1, y1, 0, zScale);
      const t0 = this._project(x0, y0, z0, zScale);
      const t1 = this._project(x1, y1, z1, zScale);
      const isPos = z0 + z1 >= 0;
      ctx.fillStyle = isPos
        ? dark ? 'rgba(251, 191, 36, 0.14)' : 'rgba(217, 119, 6, 0.14)'
        : dark ? 'rgba(244, 114, 182, 0.18)' : 'rgba(219, 39, 119, 0.16)';
      ctx.beginPath();
      ctx.moveTo(f0.sx, f0.sy);
      ctx.lineTo(f1.sx, f1.sy);
      ctx.lineTo(t1.sx, t1.sy);
      ctx.lineTo(t0.sx, t0.sy);
      ctx.closePath();
      ctx.fill();
    }

    ctx.strokeStyle = dark ? '#fbbf24' : '#d97706';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (let i = 0; i <= ribbonSegs; i++) {
      const ang = (i / ribbonSegs) * Math.PI * 2;
      const cx = Math.cos(ang);
      const cy = Math.sin(ang);
      const z = quadraticForm(A, cx, cy);
      const p = this._project(cx, cy, z, zScale);
      if (i === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    }
    ctx.stroke();

    // 6. Gradient Descent Ball Trail (ML intuition!)
    if (this.state.descentPath && this.state.descentPath.length > 0) {
      const path = this.state.descentPath;
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      path.forEach((pt, idx) => {
        const p = this._project(pt.x, pt.y, pt.z, zScale);
        if (idx === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      });
      ctx.stroke();

      const last = path[path.length - 1];
      const spBall = this._project(last.x, last.y, last.z, zScale);
      ctx.fillStyle = '#ef4444';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(spBall.sx, spBall.sy, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // 7. Current point x(theta) lifted to z(theta) + vertical drop to floor
    const px = Math.cos(this.anim.theta);
    const py = Math.sin(this.anim.theta);
    const pz = quadraticForm(A, px, py);
    const pFloor = this._project(px, py, 0, zScale);
    const pTop = this._project(px, py, pz, zScale);

    ctx.strokeStyle = dark ? '#fde047' : '#b45309';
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

    ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, sans-serif';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = dark ? '#09090b' : '#fafaf9';
    const zTxt = `z = ${formatNum(pz, 2)}`;
    const ztx = Math.min(this.width - 102, pTop.sx + 8);
    const zty = Math.max(46, pTop.sy - 6);
    ctx.strokeText(zTxt, ztx, zty);
    ctx.fillStyle = dark ? '#fde047' : '#92400e';
    ctx.fillText(zTxt, ztx, zty);

    ctx.fillStyle = dark ? '#a1a1aa' : '#52525b';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.font = '500 10.5px system-ui, -apple-system, sans-serif';
    ctx.globalAlpha = 0.72;
    ctx.fillText(this.width < 380 ? 'Тяни 3D' : 'Потяни для вращения 3D', this.width - 10, this.height - 10);

    ctx.restore();
  }
}

export class ShadowWaveCanvas {
  constructor(canvasEl, onThetaChange) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');
    this.onThetaChange = onThetaChange;
    this.state = {
      matrix: [1.4, 0.5, 0.2, 1.1],
      morphT: 1,
      theta: Math.PI / 5,
      theme: 'light',
    };
    this.width = 0;
    this.height = 0;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.dragging = false;

    this._setupResizeObserver();
    this._setupPointer();
  }

  setState(partial) {
    Object.assign(this.state, partial);
    this.render();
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
    const pickTheta = (clientX) => {
      const rect = this.canvas.getBoundingClientRect();
      const padL = 46;
      const padR = 12;
      const w = Math.max(1, rect.width - padL - padR);
      const t = Math.max(0, Math.min(1, (clientX - rect.left - padL) / w));
      this.onThetaChange?.(t * Math.PI * 2);
    };
    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.canvas.setPointerCapture(e.pointerId);
      pickTheta(e.clientX);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (this.dragging) pickTheta(e.clientX);
    });
    const end = (e) => {
      if (this.dragging) {
        this.dragging = false;
        try {
          this.canvas.releasePointerCapture(e.pointerId);
        } catch {}
      }
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
  }

  render() {
    if (!this.width || !this.height) return;
    const ctx = this.ctx;
    const dark = this.state.theme === 'dark';
    const A = lerpMatrix(IDENTITY, this.state.matrix, this.state.morphT);
    const qf = classifyQuadraticForm(A);

    const padL = 46;
    const padR = 12;
    const padT = 16;
    const padB = 22;
    const plotW = Math.max(10, this.width - padL - padR);
    const plotH = Math.max(10, this.height - padT - padB);

    let yMin, yMax;
    if (qf.l2 >= -0.05) {
      yMin = -Math.max(0.2, Math.abs(qf.l1) * 0.14);
      yMax = Math.max(0.6, qf.l1 * 1.18);
    } else if (qf.l1 <= 0.05) {
      yMin = Math.min(-0.6, qf.l2 * 1.18);
      yMax = Math.max(0.2, Math.abs(qf.l2) * 0.14);
    } else {
      const maxAbs = Math.max(1.0, Math.abs(qf.l1), Math.abs(qf.l2)) * 1.18;
      yMin = -maxAbs;
      yMax = maxAbs;
    }
    const yToPx = (val) => padT + ((yMax - val) / (yMax - yMin)) * plotH;
    const angToPx = (rad) => padL + (rad / (Math.PI * 2)) * plotW;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    ctx.fillStyle = dark ? '#09090b' : '#fafaf9';
    ctx.fillRect(0, 0, this.width, this.height);

    // Zero baseline
    const y0 = yToPx(0);
    ctx.strokeStyle = dark ? 'rgba(148,163,184,0.35)' : 'rgba(15,23,42,0.2)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, y0);
    ctx.lineTo(padL + plotW, y0);
    ctx.stroke();

    // Dashed lines for lambda_1 (max) and lambda_2 (min) without label collisions
    const col1 = dark ? '#34d399' : '#059669';
    const col2 = dark ? '#a78bfa' : '#7c3aed';
    const y1 = yToPx(qf.l1);
    const y2 = yToPx(qf.l2);
    const merged = Math.abs(y1 - y2) < 13;

    for (const [yy, col] of [
      [y1, col1],
      [y2, col2],
    ]) {
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, yy);
      ctx.lineTo(padL + plotW, yy);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.font = '600 10px ui-monospace, monospace';

    if (merged) {
      ctx.fillStyle = col1;
      ctx.fillText(`λ₁=λ₂=${formatNum(qf.l1, 1)}`, 3, y1 + 3);
    } else {
      ctx.fillStyle = col1;
      ctx.fillText(`λ₁=${formatNum(qf.l1, 1)}`, 3, y1 + 3);
      ctx.fillStyle = col2;
      ctx.fillText(`λ₂=${formatNum(qf.l2, 1)}`, 3, y2 + 3);
    }

    // Positive / negative shaded area relative to y0
    const samples = 120;
    for (let i = 0; i < samples; i++) {
      const a0 = (i / samples) * Math.PI * 2;
      const a1 = ((i + 1) / samples) * Math.PI * 2;
      const v0 = quadraticForm(A, Math.cos(a0), Math.sin(a0));
      const v1 = quadraticForm(A, Math.cos(a1), Math.sin(a1));
      const sx0 = angToPx(a0);
      const sx1 = angToPx(a1);
      const sy0 = yToPx(v0);
      const sy1 = yToPx(v1);
      ctx.fillStyle = v0 + v1 >= 0 ? (dark ? 'rgba(52, 211, 153, 0.14)' : 'rgba(5, 150, 105, 0.12)') : (dark ? 'rgba(244, 114, 182, 0.14)' : 'rgba(219, 39, 119, 0.12)');
      ctx.beginPath();
      ctx.moveTo(sx0, y0);
      ctx.lineTo(sx0, sy0);
      ctx.lineTo(sx1, sy1);
      ctx.lineTo(sx1, y0);
      ctx.closePath();
      ctx.fill();
    }

    // Wave curve z(theta)
    ctx.strokeStyle = dark ? '#38bdf8' : '#0284c7';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let i = 0; i <= samples; i++) {
      const ang = (i / samples) * Math.PI * 2;
      const val = quadraticForm(A, Math.cos(ang), Math.sin(ang));
      const sx = angToPx(ang);
      const sy = yToPx(val);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Peak dots at q1 and q2 angles
    const ang1 = ((Math.atan2(qf.q1.y, qf.q1.x) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const ang2 = ((Math.atan2(qf.q2.y, qf.q2.x) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    for (const [ang, col] of [
      [ang1, dark ? '#34d399' : '#059669'],
      [ang2, dark ? '#a78bfa' : '#7c3aed'],
    ]) {
      for (const a of [ang, (ang + Math.PI) % (Math.PI * 2)]) {
        const val = quadraticForm(A, Math.cos(a), Math.sin(a));
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(angToPx(a), yToPx(val), 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Current theta marker
    const curTheta = ((this.state.theta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const curVal = quadraticForm(A, Math.cos(curTheta), Math.sin(curTheta));
    const cx = angToPx(curTheta);
    const cy = yToPx(curVal);

    ctx.strokeStyle = dark ? '#fbbf24' : '#d97706';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(cx, padT);
    ctx.lineTo(cx, padT + plotH);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = dark ? '#fbbf24' : '#d97706';
    ctx.beginPath();
    ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
    ctx.fill();

    // Bottom X labels
    ctx.fillStyle = dark ? '#94a3b8' : '#64748b';
    ctx.font = '500 10px ui-monospace, monospace';
    ctx.textAlign = 'center';
    for (const deg of [0, 90, 180, 270, 360]) {
      const sx = angToPx((deg * Math.PI) / 180);
      ctx.fillText(`${deg}°`, sx, this.height - 6);
    }

    ctx.restore();
  }
}
