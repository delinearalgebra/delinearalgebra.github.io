import { MatrixCanvas } from './canvas.js';
import {
  CHALLENGES,
  HIERARCHY_TREE,
  QUAD_PRESETS,
  QUICK_PRESETS,
  findHierarchyNode,
} from './catalog.js';
import {
  Gauss2DCanvas,
  Gauss3DCanvas,
  buildGaussianParams,
  conditionalYGivenX,
  gaussianPdf2D,
  mahalanobisSq,
  paramsFromMatrixA,
} from './gauss.js';
import {
  applyMatrix,
  classifyMatrix,
  classifyQuadraticForm,
  computeEigen,
  computeSVD,
  formatNum,
  formatQuadPoly,
  fromSpectral,
  lerpMatrix,
  quadraticForm,
  roundNice,
} from './math.js';
import { QuadForm3D, ShadowWaveCanvas } from './quadform3d.js';

const IDENTITY = [1, 0, 0, 1];

// Unified App State
const state = {
  matrix: [1.4, 0.5, 0.2, 1.1],
  morphT: 1,
  theta: Math.PI / 5,
  zoom: 1,
  zoom3d: 1,
  gaussZoom2d: 1,
  gaussZoom3d: 1,
  lens: 'circle', // 'circle' | 'shadow' | 'relief' | 'gauss'
  reliefMode: window.innerWidth < 760 ? '3d' : 'both', // 'both' | '3d' | '2d'
  userPickedReliefMode: false,
  showGrid: true,
  showSVD: false,
  selectedHierarchyId: 'invertible',
  solvedChallenges: new Set(),
  isMorphPlaying: false,
  isSpinPlaying: false,
  gauss: {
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
  },
};

try {
  const saved = JSON.parse(localStorage.getItem('la_solved_v1') || '[]');
  if (Array.isArray(saved)) saved.forEach((id) => state.solvedChallenges.add(id));
} catch {}

// DOM Elements
const canvasEl = document.getElementById('matrix-canvas');
const stageViewport = document.getElementById('stage-viewport');
const matInputs = [
  document.getElementById('in-a'),
  document.getElementById('in-b'),
  document.getElementById('in-c'),
  document.getElementById('in-d'),
];
const matRanges = Array.from(document.querySelectorAll('.mat-range'));
const morphSlider = document.getElementById('morph-slider');
const morphVal = document.getElementById('morph-val');
const morphPlayBtn = document.getElementById('morph-play');
const thetaSlider = document.getElementById('theta-slider');
const thetaVal = document.getElementById('theta-val');
const spinPlayBtn = document.getElementById('spin-play');
const rotGenerator = document.getElementById('rot-generator');
const rotAngleLabel = document.getElementById('rot-angle-label');

const toggleGrid = document.getElementById('toggle-grid');
const toggleSVD = document.getElementById('toggle-svd');
const wrapGridToggle = document.getElementById('wrap-grid-toggle');
const wrapSVDToggle = document.getElementById('wrap-svd-toggle');
const reliefModeSwitch = document.getElementById('relief-mode-switch');

const hudFirstLabel = document.getElementById('hud-first-label');
const hudSecondLabel = document.getElementById('hud-second-label');
const hudDet = document.getElementById('hud-det');
const hudRank = document.getElementById('hud-rank');
const hudThirdLabel = document.getElementById('hud-third-label');
const hudThird = document.getElementById('hud-third');
const hudQfKind = document.getElementById('hud-qf-kind');
const hudQfZPrefix = document.getElementById('hud-qf-z-prefix');
const hudQfZ = document.getElementById('hud-qf-z');
const statusPill = document.getElementById('live-status-pill');
const liveTags = document.getElementById('live-tags');
const gauss2dEl = document.getElementById('gauss2d-canvas');
const gauss3dEl = document.getElementById('gauss3d-canvas');
const quad3dEl = document.getElementById('quad3d-canvas');
const qfDescentBtn = document.getElementById('qf-descent-btn');

let alignAnim = null;
let thetaAnim = null;
let descentAnim = null;

function clearDescent() {
  descentAnim = null;
  quad3d.setState({ descentPath: [] });
  mCanvas.setState({ descentPath: [] });
}

const zoomResetBtn = document.getElementById('zoom-reset');
const zoom3dResetBtn = document.getElementById('zoom3d-reset');
const stageColumn = document.querySelector('.stage-column');
const stageExpandBtn = document.getElementById('stage-expand-btn');

function updateZoom2DLabel() {
  const z = state.lens === 'gauss' ? state.gaussZoom2d : state.zoom;
  if (zoomResetBtn) zoomResetBtn.textContent = `${Math.round(z * 100)}%`;
}

function updateZoom3DLabel() {
  const z = state.lens === 'gauss' ? state.gaussZoom3d : state.zoom3d;
  if (zoom3dResetBtn) zoom3dResetBtn.textContent = `${Math.round(z * 100)}%`;
}

function setZoom2D(nextZoom) {
  if (state.lens === 'gauss') {
    state.gaussZoom2d = Math.max(0.35, Math.min(3.5, nextZoom));
    gauss2d.setState({ zoom: state.gaussZoom2d });
  } else {
    state.zoom = Math.max(0.28, Math.min(4.5, nextZoom));
    mCanvas.setState({ zoom: state.zoom });
  }
  updateZoom2DLabel();
}

function setZoom3D(nextZoom) {
  if (state.lens === 'gauss') {
    state.gaussZoom3d = Math.max(0.5, Math.min(2.6, nextZoom));
    gauss3d.setState({ zoom: state.gaussZoom3d });
  } else {
    state.zoom3d = Math.max(0.5, Math.min(2.6, nextZoom));
    quad3d.setState({ zoom: state.zoom3d });
  }
  updateZoom3DLabel();
}

// Canvas Controllers
const mCanvas = new MatrixCanvas(canvasEl, {
  onMatrixChange(newMat) {
    state.matrix = newMat;
    clearDescent();
    syncAllUI();
  },
  onThetaChange(newTheta) {
    state.theta = newTheta;
    syncThetaUI();
    updateThetaDependentUI();
  },
  onMorphReset(val) {
    state.morphT = val;
    morphSlider.value = String(val);
    morphVal.textContent = `${Math.round(val * 100)}%`;
  },
  onZoomChange(nextZoom) {
    state.zoom = nextZoom;
    updateZoom2DLabel();
  },
});

const quad3d = new QuadForm3D(quad3dEl, {
  onZoomChange(nextZoom) {
    state.zoom3d = nextZoom;
    updateZoom3DLabel();
  },
});
const gauss2d = new Gauss2DCanvas(gauss2dEl, {
  onMeanChange(muX, muY) {
    state.gauss.muX = muX;
    state.gauss.muY = muY;
    gauss3d.setState({ muX, muY }, true);
    syncGaussUI();
  },
  onProbeChange(probeX, probeY) {
    state.gauss.probeX = probeX;
    state.gauss.probeY = probeY;
    gauss3d.setState({ probeX, probeY }, true);
    syncGaussUI();
  },
  onSliceChange(sliceX) {
    state.gauss.sliceX = sliceX;
    gauss3d.setState({ sliceX }, true);
    syncGaussUI();
  },
  onZoomChange(nextZoom) {
    state.gaussZoom2d = nextZoom;
    updateZoom2DLabel();
  },
});
const gauss3d = new Gauss3DCanvas(gauss3dEl, {
  onZoomChange(nextZoom) {
    state.gaussZoom3d = nextZoom;
    updateZoom3DLabel();
  },
});
const shadowWave = new ShadowWaveCanvas(document.getElementById('shadow-wave-canvas'), (newTheta) => {
  state.theta = newTheta;
  syncThetaUI();
  mCanvas.setState({ theta: newTheta }, true);
  updateThetaDependentUI();
});

// Theme Toggle
const themeBtn = document.getElementById('theme-toggle');
function setTheme(theme) {
  document.body.setAttribute('data-theme', theme);
  mCanvas.setState({ theme });
  quad3d.setState({ theme });
  gauss2d.setState({ theme });
  gauss3d.setState({ theme });
  shadowWave.setState({ theme });
  try {
    localStorage.setItem('la_theme_v1', theme);
  } catch {}
}
try {
  const savedTheme = localStorage.getItem('la_theme_v1');
  if (savedTheme === 'dark' || savedTheme === 'light') {
    setTheme(savedTheme);
  }
} catch {}
themeBtn.addEventListener('click', () => {
  const cur = document.body.getAttribute('data-theme') || 'light';
  setTheme(cur === 'light' ? 'dark' : 'light');
});

// Lens Switching (1. Circle | 2. Shadow | 3. Relief | 4. Gauss)
const lensBtns = Array.from(document.querySelectorAll('.lens-btn'));
const footerCircle = document.getElementById('footer-circle');
const footerTheta = document.getElementById('footer-theta');
const footerGauss = document.getElementById('footer-gauss');
const ctxCircle = document.getElementById('lab-ctx-circle');
const ctxShadow = document.getElementById('lab-ctx-shadow');
const ctxRelief = document.getElementById('lab-ctx-relief');
const reliefSegBtns = Array.from(document.querySelectorAll('[data-rmode]'));

const canvasLegend = document.getElementById('canvas-legend');

function updateCanvasLegend() {
  if (!canvasLegend) return;
  if (state.lens === 'circle') {
    canvasLegend.innerHTML = `
      <span class="leg-item"><i class="dot dot-c1"></i>Aî</span>
      <span class="leg-item"><i class="dot dot-c2"></i>Aĵ</span>
      <span class="leg-item"><i class="dot dot-probe"></i>x → Ax</span>
      <span class="leg-item"><i class="dot dot-ellipse"></i>Образ S¹</span>
    `;
  } else if (state.lens === 'shadow') {
    canvasLegend.innerHTML = `
      <span class="leg-item"><i class="dot dot-probe"></i>x → Ax</span>
      <span class="leg-item"><i class="dot dot-shadow"></i>Тень xᵀAx</span>
      <span class="leg-item"><i class="dot dot-ellipse"></i>Образ S¹</span>
    `;
  } else if (state.lens === 'gauss') {
    canvasLegend.innerHTML = `
      <span class="leg-item"><i class="dot dot-ellipse"></i>μ и 1σ–3σ</span>
      <span class="leg-item"><i class="dot dot-probe"></i>Точка y (dₘ)</span>
      <span class="leg-item"><i class="dot dot-c2"></i>Оси Σ</span>
    `;
  } else {
    canvasLegend.innerHTML = `
      <span class="leg-item"><i class="dot dot-c2"></i>Изолинии xᵀAx</span>
      <span class="leg-item"><i class="dot dot-probe"></i>x → Ax</span>
    `;
  }
}

function applyCanvasLayersForLens() {
  if (state.lens === 'circle') {
    mCanvas.setLayers({
      grid: state.showGrid,
      basis: true,
      eigen: true,
      svd: state.showSVD,
      area: true,
      probe: true,
      contours: false,
      shadow: false,
    });
  } else if (state.lens === 'shadow') {
    mCanvas.setLayers({
      grid: state.showGrid,
      basis: false,
      eigen: false,
      svd: false,
      area: false,
      probe: true,
      contours: false,
      shadow: true,
    });
  } else if (state.lens === 'relief') {
    mCanvas.setLayers({
      grid: false,
      basis: false,
      eigen: false,
      svd: false,
      area: false,
      probe: true,
      contours: true,
      shadow: false,
    });
  }
  updateCanvasLegend();
}

function setReliefMode(rmode) {
  state.reliefMode = rmode;
  stageViewport.setAttribute('data-rmode', rmode);
  reliefSegBtns.forEach((b) => b.classList.toggle('active', b.dataset.rmode === rmode));
  requestAnimationFrame(() => {
    if (state.lens === 'gauss') {
      gauss2d.render();
      gauss3d.render();
    } else {
      mCanvas.render();
      quad3d.render();
    }
  });
}

function setLens(lens, syncTab = true) {
  state.lens = lens;
  stageViewport.setAttribute('data-lens', lens);
  lensBtns.forEach((b) => {
    const active = b.dataset.lens === lens;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', String(active));
  });

  const isGauss = lens === 'gauss';
  const isSplit = lens === 'relief' || isGauss;

  // Toggle 2D/3D canvas pairs
  canvasEl.classList.toggle('hidden', isGauss);
  quad3dEl.classList.toggle('hidden', isGauss);
  gauss2dEl.classList.toggle('hidden', !isGauss);
  gauss3dEl.classList.toggle('hidden', !isGauss);
  if (qfDescentBtn) qfDescentBtn.classList.toggle('hidden', isGauss);

  // Stage Header Tools
  wrapGridToggle.classList.toggle('hidden', isSplit);
  wrapSVDToggle.classList.toggle('hidden', lens !== 'circle');
  reliefModeSwitch.classList.toggle('hidden', !isSplit);

  // Stage Footer
  footerCircle.classList.toggle('hidden', lens !== 'circle');
  footerTheta.classList.toggle('hidden', lens !== 'shadow' && lens !== 'relief');
  footerGauss.classList.toggle('hidden', !isGauss);

  // Lab Context Blocks
  ctxCircle.classList.toggle('hidden', lens !== 'circle');
  ctxShadow.classList.toggle('hidden', lens !== 'shadow');
  ctxRelief.classList.toggle('hidden', lens !== 'relief');

  if (isSplit && !state.userPickedReliefMode) {
    if (window.innerWidth < 760) {
      setReliefMode(isGauss ? '2d' : '3d');
    } else {
      setReliefMode('both');
    }
  }

  updateZoom2DLabel();
  updateZoom3DLabel();

  if (isGauss) {
    updateCanvasLegend();
    syncGaussUI();
    if (syncTab) setTab('gauss', false);
  } else {
    hudFirstLabel.textContent = 'det';
    hudSecondLabel.textContent = 'rank';
    if (hudQfZPrefix) hudQfZPrefix.textContent = 'z';
    applyCanvasLayersForLens();
    syncDerivedUI();
    if (syncTab && document.querySelector('.tab-btn.active')?.dataset.tab === 'gauss') {
      setTab('lab', false);
    }
  }

  requestAnimationFrame(() => {
    if (isGauss) {
      gauss2d.render();
      gauss3d.render();
    } else {
      mCanvas.render();
      if (lens === 'relief') quad3d.render();
      if (lens === 'shadow') shadowWave.render();
    }
  });
}

lensBtns.forEach((btn) => {
  btn.addEventListener('click', () => setLens(btn.dataset.lens));
});

reliefSegBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    state.userPickedReliefMode = true;
    setReliefMode(btn.dataset.rmode);
  });
});

toggleGrid.addEventListener('change', () => {
  state.showGrid = toggleGrid.checked;
  applyCanvasLayersForLens();
});

toggleSVD.addEventListener('change', () => {
  state.showSVD = toggleSVD.checked;
  applyCanvasLayersForLens();
});

// Panel Chapter Tabs (Lab | Gauss | Atlas | Practice)
const tabBtns = Array.from(document.querySelectorAll('.tab-btn'));
const tabPanes = Array.from(document.querySelectorAll('.tab-pane'));
function setTab(tabName, syncLens = true) {
  tabBtns.forEach((b) => {
    const active = b.dataset.tab === tabName;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', String(active));
  });
  tabPanes.forEach((pane) => {
    pane.classList.toggle('active', pane.id === `tab-${tabName}`);
  });
  if (syncLens) {
    if (tabName === 'gauss' && state.lens !== 'gauss') {
      setLens('gauss', false);
    } else if (tabName === 'lab' && state.lens === 'gauss') {
      setLens('circle', false);
    }
  }
  if (tabName === 'lab' && state.lens === 'shadow') {
    requestAnimationFrame(() => shadowWave.render());
  }
}

tabBtns.forEach((btn) => {
  btn.addEventListener('click', () => setTab(btn.dataset.tab));
});

// Mobile & Tablet Fullscreen Stage Toggle
if (stageExpandBtn && stageColumn) {
  stageExpandBtn.addEventListener('click', () => {
    const expanded = stageColumn.classList.toggle('expanded');
    document.body.classList.toggle('stage-fullscreen', expanded);
    stageExpandBtn.textContent = expanded ? '✕' : '⤢';
    stageExpandBtn.setAttribute('aria-pressed', String(expanded));
    requestAnimationFrame(() => {
      if (state.lens === 'gauss') {
        gauss2d.render();
        gauss3d.render();
      } else {
        mCanvas.render();
        quad3d.render();
      }
    });
  });
}

const fsResetBtn = document.getElementById('fs-reset-btn');
if (fsResetBtn) {
  fsResetBtn.addEventListener('click', () => {
    if (state.lens === 'gauss') {
      state.gauss.muX = 0;
      state.gauss.muY = 0;
      state.gauss.sigmaX = 1;
      state.gauss.sigmaY = 1;
      state.gauss.rho = 0;
      setZoom2D(1);
      setZoom3D(1);
      applyGaussState(false);
    } else {
      document.getElementById('reset-identity').click();
    }
  });
}

// Zoom Controls (2D & 3D)
document.getElementById('zoom-in').addEventListener('click', () => {
  const cur = state.lens === 'gauss' ? state.gaussZoom2d : state.zoom;
  setZoom2D(cur * 1.22);
});
document.getElementById('zoom-out').addEventListener('click', () => {
  const cur = state.lens === 'gauss' ? state.gaussZoom2d : state.zoom;
  setZoom2D(cur / 1.22);
});
zoomResetBtn.addEventListener('click', () => setZoom2D(1));

document.getElementById('zoom3d-in').addEventListener('click', () => {
  const cur = state.lens === 'gauss' ? state.gaussZoom3d : state.zoom3d;
  setZoom3D(cur * 1.2);
});
document.getElementById('zoom3d-out').addEventListener('click', () => {
  const cur = state.lens === 'gauss' ? state.gaussZoom3d : state.zoom3d;
  setZoom3D(cur / 1.2);
});
zoom3dResetBtn.addEventListener('click', () => setZoom3D(1));

// Matrix Update Logic
function setMatrix(nextMatrix, resetMorph = true) {
  state.matrix = nextMatrix.map((v) => (Number.isFinite(v) ? roundNice(v, 3) : 0));
  if (resetMorph && state.morphT < 0.05) {
    state.morphT = 1;
    morphSlider.value = '1';
    morphVal.textContent = '100%';
  }
  mCanvas.setState({ matrix: state.matrix, morphT: state.morphT });
  syncAllUI();
}

matInputs.forEach((input, idx) => {
  input.addEventListener('input', () => {
    const val = parseFloat(input.value);
    if (Number.isNaN(val)) return;
    const next = [...state.matrix];
    next[idx] = val;
    state.matrix = next;
    if (matRanges[idx]) {
      matRanges[idx].value = String(Math.max(-3.5, Math.min(3.5, val)));
    }
    clearDescent();
    mCanvas.setState({ matrix: state.matrix });
    syncDerivedUI();
  });
  input.addEventListener('blur', () => {
    if (input.value === '' || Number.isNaN(parseFloat(input.value))) {
      input.value = formatNum(state.matrix[idx], 2);
    }
  });
});

matRanges.forEach((range) => {
  const idx = Number(range.dataset.idx);
  range.addEventListener('input', () => {
    const next = [...state.matrix];
    next[idx] = parseFloat(range.value);
    state.matrix = next;
    matInputs[idx].value = formatNum(next[idx], 2);
    clearDescent();
    mCanvas.setState({ matrix: state.matrix }, true);
    syncDerivedUI();
  });
});

document.querySelectorAll('.step-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const idx = Number(btn.dataset.idx);
    const delta = parseFloat(btn.dataset.delta);
    const next = [...state.matrix];
    next[idx] = roundNice(next[idx] + delta, 2);
    clearDescent();
    setMatrix(next, false);
  });
});

document.getElementById('reset-identity').addEventListener('click', () => {
  setZoom2D(1);
  setZoom3D(1);
  clearDescent();
  setMatrix([1, 0, 0, 1]);
  rotGenerator.value = '0';
  rotAngleLabel.textContent = '0°';
});

// Rotation Generator
rotGenerator.addEventListener('input', () => {
  const deg = parseFloat(rotGenerator.value);
  rotAngleLabel.textContent = `${deg}°`;
  clearDescent();
  const rad = (deg * Math.PI) / 180;
  setMatrix([roundNice(Math.cos(rad), 3), roundNice(-Math.sin(rad), 3), roundNice(Math.sin(rad), 3), roundNice(Math.cos(rad), 3)]);
});

// Quick Presets (Circle)
const presetsContainer = document.getElementById('quick-presets');
QUICK_PRESETS.forEach((p) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'chip-btn';
  btn.textContent = p.label;
  btn.addEventListener('click', () => {
    setZoom2D(1);
    clearDescent();
    setMatrix(p.matrix);
  });
  presetsContainer.appendChild(btn);
});

// Classic Quadratic Form Presets (Relief)
const quadPresetsContainer = document.getElementById('quad-presets');
QUAD_PRESETS.forEach((p) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'preset-btn';
  btn.innerHTML = `<div>${p.label}</div><div class="tiny muted" style="font-weight:400;margin-top:2px">${p.note}</div>`;
  btn.addEventListener('click', () => {
    setZoom2D(p.zoom || 1);
    clearDescent();
    setMatrix(p.matrix);
  });
  quadPresetsContainer.appendChild(btn);
});

// Morph Slider & Play
morphSlider.addEventListener('input', () => {
  state.morphT = parseFloat(morphSlider.value);
  morphVal.textContent = `${Math.round(state.morphT * 100)}%`;
  mCanvas.setState({ morphT: state.morphT }, true);
  syncDerivedUI();
});

morphPlayBtn.addEventListener('click', () => {
  state.isMorphPlaying = !state.isMorphPlaying;
  if (state.isMorphPlaying && state.morphT >= 0.99) {
    state.morphT = 0;
  }
  morphPlayBtn.classList.toggle('playing', state.isMorphPlaying);
  morphPlayBtn.textContent = state.isMorphPlaying ? '❚❚' : '▶';
});

// Spin Theta Slider & Play
function syncThetaUI() {
  const deg = Math.round(((state.theta * 180) / Math.PI + 360) % 360);
  thetaSlider.value = String(deg);
  thetaVal.textContent = `${deg}°`;
}

thetaSlider.addEventListener('input', () => {
  const deg = parseFloat(thetaSlider.value);
  state.theta = (deg * Math.PI) / 180;
  thetaVal.textContent = `${Math.round(deg)}°`;
  mCanvas.setState({ theta: state.theta }, true);
  updateThetaDependentUI();
});

spinPlayBtn.addEventListener('click', () => {
  state.isSpinPlaying = !state.isSpinPlaying;
  spinPlayBtn.classList.toggle('playing', state.isSpinPlaying);
  spinPlayBtn.textContent = state.isSpinPlaying ? '❚❚' : '▶';
});

// Spectral Sliders (l1, l2, alpha)
const qfL1Slider = document.getElementById('qf-l1-slider');
const qfL2Slider = document.getElementById('qf-l2-slider');
const qfAlphaSlider = document.getElementById('qf-alpha-slider');
const qfL1Val = document.getElementById('qf-l1-val');
const qfL2Val = document.getElementById('qf-l2-val');
const qfAlphaVal = document.getElementById('qf-alpha-val');

function applySpectralParams(l1, l2, alphaDeg) {
  clearDescent();
  const mat = fromSpectral(l1, l2, alphaDeg);
  setMatrix(mat);
}

function readAndApplySpectralSliders() {
  alignAnim = null;
  const l1 = parseFloat(qfL1Slider.value);
  const l2 = parseFloat(qfL2Slider.value);
  const alphaDeg = parseFloat(qfAlphaSlider.value);
  qfL1Val.textContent = formatNum(l1, 1);
  qfL2Val.textContent = formatNum(l2, 1);
  qfAlphaVal.textContent = `${Math.round(alphaDeg)}°`;
  applySpectralParams(l1, l2, alphaDeg);
}

qfL1Slider.addEventListener('input', readAndApplySpectralSliders);
qfL2Slider.addEventListener('input', readAndApplySpectralSliders);
qfAlphaSlider.addEventListener('input', readAndApplySpectralSliders);

document.getElementById('qf-align-axes').addEventListener('click', () => {
  const A = lerpMatrix(IDENTITY, state.matrix, state.morphT);
  const qf = classifyQuadraticForm(A);
  alignAnim = { l1: qf.l1, l2: qf.l2, startAlpha: qf.angleDeg, progress: 0 };
});

// 3D Camera Buttons (Shared for Quadratic Relief & Gauss 3D Bell)
const camBtns = Array.from(document.querySelectorAll('[data-3dview]'));
camBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    camBtns.forEach((b) => b.classList.toggle('active', b === btn));
    const view = btn.dataset['3dview'];
    quad3d.setView(view);
    gauss3d.setView(view);
  });
});

// ============================================================================
// CHAPTER: MULTIVARIATE NORMAL DISTRIBUTION N(mu, Sigma)
// ============================================================================
const gRhoSlider = document.getElementById('gauss-rho-slider');
const gRhoFooter = document.getElementById('gauss-rho-footer');
const gSxSlider = document.getElementById('gauss-sx-slider');
const gSySlider = document.getElementById('gauss-sy-slider');
const gMuxSlider = document.getElementById('gauss-mux-slider');
const gMuySlider = document.getElementById('gauss-muy-slider');
const gRhoVal = document.getElementById('gauss-rho-val');
const gRhoFooterVal = document.getElementById('gauss-rho-footer-val');
const gSxVal = document.getElementById('gauss-sx-val');
const gSyVal = document.getElementById('gauss-sy-val');
const gMuxVal = document.getElementById('gauss-mux-val');
const gMuyVal = document.getElementById('gauss-muy-val');
const gScatterChk = document.getElementById('gauss-scatter-chk');
const gMarginalsChk = document.getElementById('gauss-marginals-chk');
const gSliceChk = document.getElementById('gauss-slice-chk');
const gSliceFooterBtn = document.getElementById('gauss-slice-toggle');

function applyGaussState(immediate = false) {
  gauss2d.setState({ ...state.gauss }, immediate);
  gauss3d.setState({ ...state.gauss }, immediate);
  syncGaussUI();
}

function syncGaussUI() {
  const gs = state.gauss;
  const g = buildGaussianParams(gs);
  const dM = Math.sqrt(mahalanobisSq(g, gs.probeX, gs.probeY));
  const euclid = Math.hypot(gs.probeX - g.muX, gs.probeY - g.muY);
  const pVal = gaussianPdf2D(g, gs.probeX, gs.probeY);

  if (document.activeElement !== gRhoSlider) gRhoSlider.value = String(gs.rho);
  if (document.activeElement !== gRhoFooter) gRhoFooter.value = String(gs.rho);
  if (document.activeElement !== gSxSlider) gSxSlider.value = String(gs.sigmaX);
  if (document.activeElement !== gSySlider) gSySlider.value = String(gs.sigmaY);
  if (document.activeElement !== gMuxSlider) gMuxSlider.value = String(gs.muX);
  if (document.activeElement !== gMuySlider) gMuySlider.value = String(gs.muY);

  gRhoVal.textContent = formatNum(gs.rho, 2);
  gRhoFooterVal.textContent = formatNum(gs.rho, 2);
  gSxVal.textContent = formatNum(gs.sigmaX, 2);
  gSyVal.textContent = formatNum(gs.sigmaY, 2);
  gMuxVal.textContent = formatNum(gs.muX, 2);
  gMuyVal.textContent = formatNum(gs.muY, 2);

  gScatterChk.checked = gs.showScatter;
  gMarginalsChk.checked = gs.showMarginals;
  gSliceChk.checked = gs.showSlice;
  gSliceFooterBtn.classList.toggle('active', gs.showSlice);

  if (state.lens === 'gauss') {
    hudFirstLabel.textContent = 'det Σ';
    hudDet.textContent = formatNum(g.det, 2);
    hudSecondLabel.textContent = 'ρ';
    hudRank.textContent = formatNum(g.rho, 2);
    hudThirdLabel.textContent = 'dₘ(y)';
    hudThird.textContent = `${formatNum(dM, 2)}σ`;
    hudQfKind.textContent = 'Колокол 𝒩(μ, Σ)';
    if (hudQfZPrefix) hudQfZPrefix.textContent = 'p';
    hudQfZ.textContent = formatNum(pVal, 3);
    statusPill.textContent = `𝒩(μ, Σ) · ρ = ${formatNum(g.rho, 2)}`;
  }

  // Live Gauss Story
  const storyEl = document.getElementById('gauss-story-card');
  let title = 'Независимые координаты (ρ ≈ 0)';
  let body = `Оси эллипса выровнены по координатным осям с разбросами σₓ=${formatNum(g.sigmaX, 2)} и σᵧ=${formatNum(g.sigmaY, 2)}.`;
  if (g.rho >= 0.35) {
    title = `Положительная корреляция (ρ = +${formatNum(g.rho, 2)})`;
    body = 'Большие значения x₁ тянут вверх x₂: облако вытянулось вдоль диагонали, а срез p(y|x) сужается и сдвигается по линии регрессии.';
  } else if (g.rho <= -0.35) {
    title = `Отрицательная корреляция (ρ = ${formatNum(g.rho, 2)})`;
    body = 'Рост x₁ уменьшает x₂: главная ось эллипса наклонилась вниз.';
  }
  if (gs.showSlice) {
    const cond = conditionalYGivenX(g, gs.sliceX);
    body += ` При x=${formatNum(gs.sliceX, 1)}: условное среднее E[y|x]=${formatNum(cond.mean, 2)}, разброс сжался до ${formatNum(cond.std, 2)}.`;
  }
  storyEl.innerHTML = `<h3 class="story-title">${title}</h3><p class="small">${body}</p>`;

  // Math & Mahalanobis Readout
  const mathBox = document.getElementById('gauss-math-box');
  mathBox.innerHTML = `
    <div class="spectral-row">
      <span class="muted">Ковариация Σ:</span>
      <span class="mono">[[${formatNum(g.Sigma[0], 2)}, ${formatNum(g.Sigma[1], 2)}], [${formatNum(g.Sigma[2], 2)}, ${formatNum(g.Sigma[3], 2)}]]</span>
    </div>
    <div class="spectral-row">
      <span class="muted">Главные дисперсии:</span>
      <span class="mono">λ₁=${formatNum(g.l1, 2)}, λ₂=${formatNum(g.l2, 2)} · det=${formatNum(g.det, 2)}</span>
    </div>
    <div class="spectral-row">
      <span class="muted">Точка y (${formatNum(gs.probeX, 1)}, ${formatNum(gs.probeY, 1)}):</span>
      <span class="mono" style="color:var(--accent)">dₘ=${formatNum(dM, 2)}σ · ‖y−μ‖=${formatNum(euclid, 2)} · p=${formatNum(pVal, 3)}</span>
    </div>
  `;
}

[
  [gRhoSlider, 'rho'],
  [gRhoFooter, 'rho'],
  [gSxSlider, 'sigmaX'],
  [gSySlider, 'sigmaY'],
  [gMuxSlider, 'muX'],
  [gMuySlider, 'muY'],
].forEach(([el, key]) => {
  el.addEventListener('input', () => {
    state.gauss[key] = parseFloat(el.value);
    applyGaussState(true);
  });
});

gScatterChk.addEventListener('change', () => {
  state.gauss.showScatter = gScatterChk.checked;
  applyGaussState(true);
});
gMarginalsChk.addEventListener('change', () => {
  state.gauss.showMarginals = gMarginalsChk.checked;
  applyGaussState(true);
});
gSliceChk.addEventListener('change', () => {
  state.gauss.showSlice = gSliceChk.checked;
  applyGaussState(true);
});
gSliceFooterBtn.addEventListener('click', () => {
  state.gauss.showSlice = !state.gauss.showSlice;
  applyGaussState(true);
});
document.getElementById('gauss-resample-btn').addEventListener('click', () => {
  const samples = gauss2d.resample();
  gauss3d.setState({ samples }, true);
});

document.getElementById('gauss-from-matrix').addEventListener('click', () => {
  const A = lerpMatrix(IDENTITY, state.matrix, state.morphT);
  const p = paramsFromMatrixA(A);
  state.gauss.sigmaX = roundNice(p.sigmaX, 2);
  state.gauss.sigmaY = roundNice(p.sigmaY, 2);
  state.gauss.rho = roundNice(p.rho, 2);
  state.gauss.muX = 0;
  state.gauss.muY = 0;
  applyGaussState(false);
});

const GAUSS_PRESETS = [
  { label: 'Шар (ρ = 0)', muX: 0, muY: 0, sigmaX: 1, sigmaY: 1, rho: 0, showSlice: false },
  { label: 'Связь ρ = +0.85', muX: 0, muY: 0, sigmaX: 1.25, sigmaY: 1.05, rho: 0.85, showSlice: false },
  { label: 'Обратная ρ = −0.80', muX: 0, muY: 0, sigmaX: 1.2, sigmaY: 1.1, rho: -0.8, showSlice: false },
  { label: 'Вытянутый овал', muX: 0, muY: 0, sigmaX: 1.85, sigmaY: 0.45, rho: 0.35, showSlice: false },
  { label: 'Срез p(y|x) + ρ=0.8', muX: 0, muY: 0, sigmaX: 1.2, sigmaY: 1.1, rho: 0.8, showSlice: true },
  { label: 'Сдвиг μ = (0.9, 0.7)', muX: 0.9, muY: 0.7, sigmaX: 0.95, sigmaY: 0.75, rho: 0.4, showSlice: false },
];

const gaussPresetsContainer = document.getElementById('gauss-presets');
GAUSS_PRESETS.forEach((p) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'chip-btn';
  btn.textContent = p.label;
  btn.addEventListener('click', () => {
    state.gauss.muX = p.muX;
    state.gauss.muY = p.muY;
    state.gauss.sigmaX = p.sigmaX;
    state.gauss.sigmaY = p.sigmaY;
    state.gauss.rho = p.rho;
    state.gauss.showSlice = p.showSlice;
    applyGaussState(false);
  });
  gaussPresetsContainer.appendChild(btn);
});

// Gradient Descent Ball (ML intuition: synced on both 2D contours & 3D surface)
document.getElementById('qf-descent-btn').addEventListener('click', () => {
  const A = lerpMatrix(IDENTITY, state.matrix, state.morphT);
  const qf = classifyQuadraticForm(A);
  const Asym = qf.Asym;
  const maxLam = Math.max(0.8, Math.abs(qf.l1), Math.abs(qf.l2));
  // Show authentic zig-zag on ill-conditioned canyons, smooth glide on bowls, and saddle escape
  const stepGain = qf.kind === 'canyon' ? 1.55 / maxLam : 0.78 / maxLam;

  let x =
    qf.kind === 'saddle'
      ? 0.85 * qf.q1.x + 0.16 * qf.q2.x
      : 0.78 * qf.q1.x + 0.72 * qf.q2.x;
  let y =
    qf.kind === 'saddle'
      ? 0.85 * qf.q1.y + 0.16 * qf.q2.y
      : 0.78 * qf.q1.y + 0.72 * qf.q2.y;

  const steps = [{ x, y, z: quadraticForm(Asym, x, y) }];
  for (let k = 0; k < 30; k++) {
    const grad = applyMatrix(Asym, x, y);
    if (Math.hypot(grad.x, grad.y) < 1e-3) break;
    x = x - stepGain * grad.x;
    y = y - stepGain * grad.y;
    if (Math.hypot(x, y) > 1.35) {
      const s = 1.35 / Math.hypot(x, y);
      steps.push({ x: x * s, y: y * s, z: quadraticForm(Asym, x * s, y * s) });
      break;
    }
    steps.push({ x, y, z: quadraticForm(Asym, x, y) });
    if (Math.hypot(x, y) < 0.025) break;
  }
  descentAnim = { steps, shown: 1, timer: 0 };
  const initialPath = steps.slice(0, 1);
  quad3d.setState({ descentPath: initialPath });
  mCanvas.setState({ descentPath: initialPath });
});

// Snap Theta to Extremums
function snapThetaTo(targetRad) {
  state.isSpinPlaying = false;
  spinPlayBtn.classList.remove('playing');
  spinPlayBtn.textContent = '▶';
  const cur = ((state.theta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const target = ((targetRad % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const alt = (target + Math.PI) % (Math.PI * 2);
  const d1 = Math.atan2(Math.sin(target - cur), Math.cos(target - cur));
  const d2 = Math.atan2(Math.sin(alt - cur), Math.cos(alt - cur));
  thetaAnim = { startTheta: cur, delta: Math.abs(d1) <= Math.abs(d2) ? d1 : d2, progress: 0 };
}

document.getElementById('qf-snap-l1').addEventListener('click', () => {
  const A = lerpMatrix(IDENTITY, state.matrix, state.morphT);
  const qf = classifyQuadraticForm(A);
  snapThetaTo(Math.atan2(qf.q1.y, qf.q1.x));
});

document.getElementById('qf-snap-l2').addEventListener('click', () => {
  const A = lerpMatrix(IDENTITY, state.matrix, state.morphT);
  const qf = classifyQuadraticForm(A);
  snapThetaTo(Math.atan2(qf.q2.y, qf.q2.x));
});

// Animation Loop
let lastTime = performance.now();
function animate(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  let needsRender = false;

  if (state.isMorphPlaying) {
    state.morphT += dt * 0.55;
    if (state.morphT >= 1) {
      state.morphT = 1;
      state.isMorphPlaying = false;
      morphPlayBtn.classList.remove('playing');
      morphPlayBtn.textContent = '▶';
    }
    morphSlider.value = state.morphT.toFixed(2);
    morphVal.textContent = `${Math.round(state.morphT * 100)}%`;
    syncDerivedUI();
    needsRender = true;
  }

  if (alignAnim) {
    alignAnim.progress = Math.min(1, alignAnim.progress + dt * 2.2);
    const ease = 1 - Math.pow(1 - alignAnim.progress, 3);
    applySpectralParams(alignAnim.l1, alignAnim.l2, alignAnim.startAlpha * (1 - ease));
    if (alignAnim.progress >= 1) alignAnim = null;
  }

  if (thetaAnim) {
    thetaAnim.progress = Math.min(1, thetaAnim.progress + dt * 2.8);
    const ease = 1 - Math.pow(1 - thetaAnim.progress, 3);
    state.theta = (thetaAnim.startTheta + thetaAnim.delta * ease + Math.PI * 2) % (Math.PI * 2);
    syncThetaUI();
    updateThetaDependentUI();
    needsRender = true;
    if (thetaAnim.progress >= 1) thetaAnim = null;
  }

  if (descentAnim) {
    descentAnim.timer += dt;
    if (descentAnim.timer >= 0.065) {
      descentAnim.timer = 0;
      descentAnim.shown = Math.min(descentAnim.steps.length, descentAnim.shown + 1);
      const pathSlice = descentAnim.steps.slice(0, descentAnim.shown);
      quad3d.setState({ descentPath: pathSlice });
      mCanvas.setState({ descentPath: pathSlice });
      if (descentAnim.shown >= descentAnim.steps.length) descentAnim = null;
    }
  }

  if (state.isSpinPlaying) {
    state.theta = (state.theta + dt * 1.15) % (Math.PI * 2);
    syncThetaUI();
    updateThetaDependentUI();
    needsRender = true;
  }

  if (needsRender) {
    mCanvas.setState({ morphT: state.morphT, theta: state.theta }, true);
    quad3d.setState({ morphT: state.morphT, theta: state.theta }, true);
    shadowWave.setState({ morphT: state.morphT, theta: state.theta });
  }

  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);

// Atlas Hierarchy Tree
const treeRoot = document.getElementById('hierarchy-tree');
const detailCard = document.getElementById('hierarchy-detail-card');

function renderHierarchyDetail(node) {
  if (!node) return;
  detailCard.innerHTML = `
    <div class="card-head" style="margin-bottom:6px">
      <h3 class="detail-title">${node.name}</h3>
      <button type="button" id="apply-node-preset" class="text-btn">Показать на сцене</button>
    </div>
    <div class="detail-formula">${node.formula}</div>
    <p class="small">${node.circleEffect}</p>
  `;
  document.getElementById('apply-node-preset').addEventListener('click', () => {
    setZoom2D(1);
    setMatrix(node.preset);
    setLens('circle');
    setTab('lab');
  });
}

let lastHierarchySig = '';
function renderHierarchyTree(activeSet, force = false) {
  const sig = `${state.selectedHierarchyId}|${[...activeSet].sort().join(',')}`;
  if (!force && sig === lastHierarchySig) return;
  lastHierarchySig = sig;
  treeRoot.innerHTML = '';
  function buildNode(node) {
    const wrap = document.createElement('div');
    wrap.className = 'tree-node-wrap';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tree-node-btn';
    if (activeSet.has(node.id)) btn.classList.add('match');
    if (state.selectedHierarchyId === node.id) btn.classList.add('selected');

    btn.innerHTML = `
      <span class="tree-node-name">${node.name}</span>
      <span class="tree-node-badge">${node.badge}</span>
    `;
    btn.addEventListener('click', () => {
      state.selectedHierarchyId = node.id;
      setZoom2D(1);
      setMatrix(node.preset);
      renderHierarchyDetail(node);
    });
    wrap.appendChild(btn);

    if (node.children && node.children.length > 0) {
      const chWrap = document.createElement('div');
      chWrap.className = 'tree-children';
      node.children.forEach((c) => chWrap.appendChild(buildNode(c)));
      wrap.appendChild(chWrap);
    }
    return wrap;
  }
  HIERARCHY_TREE.forEach((root) => treeRoot.appendChild(buildNode(root)));
}

// Unified Live Story (Adapts cleanly to the active Lens & Matrix)
function buildLiveStory(A, cls, svd, eig, qf) {
  if (state.lens === 'relief') {
    return `<h3 class="story-title">${qf.title}</h3><p class="small">${qf.description}</p>`;
  }
  if (state.lens === 'shadow') {
    const px = Math.cos(state.theta);
    const py = Math.sin(state.theta);
    const qVal = quadraticForm(A, px, py);
    return `<h3 class="story-title">Тень вектора Ax на луч x</h3>
      <p class="small">Проекция x·(Ax) = <strong>${formatNum(
        qVal,
        2
      )}</strong> колеблется между <strong>λ₂ = ${formatNum(qf.l2, 2)}</strong> и <strong>λ₁ = ${formatNum(
      qf.l1,
      2
    )}</strong>. В экстремумах Ax ложится точно на луч x.</p>`;
  }

  let title = 'Общее линейное преобразование';
  let body = `Окружность превратилась в эллипс с полуосями σ₁ = ${formatNum(
    svd.sigma1,
    2
  )} и σ₂ = ${formatNum(svd.sigma2, 2)}.`;

  if (cls.isZero) {
    title = 'Схлопывание в точку';
    body = 'Все векторы окружности переходят в (0, 0). Размерность падает с 2D до 0D.';
  } else if (cls.isIdentity) {
    title = 'Единичная матрица: всё на месте';
    body = 'Окружность и базисные векторы остаются неизменными (Ax = x).';
  } else if (cls.isRotation) {
    const deg = Math.round((Math.atan2(A[2], A[0]) * 180) / Math.PI);
    title = `Вращение на ${deg}° без искажения`;
    body = 'Ортогональная матрица (det = +1): круг остаётся идеальным кругом радиуса 1.';
  } else if (cls.isReflection) {
    title = 'Зеркальное отражение (det = −1)';
    body = 'Форма круга сохранилась, но ориентация плоскости перевернулась (стрелки обхода сменили направление).';
  } else if (cls.isOrthogonalProjection) {
    title = 'Ортогональная проекция';
    body = 'Окружность отбрасывает «тень» на 1D-прямую (ранг 1, площадь 0).';
  } else if (cls.rank === 1) {
    title = 'Вырождение в 1D-отрезок (ранг 1)';
    body = 'Столбцы Aî и Aĵ коллинеарны — двумерная окружность сплющилась в линию.';
  } else if (cls.isSymmetric) {
    title = 'Симметричное растяжение (A = Aᵀ)';
    body = 'Собственные векторы строго перпендикулярны и совпадают с главными осями эллипса.';
  } else if (cls.isShear) {
    title = 'Сдвиг (Shear) с сохранением площади';
    body = 'Сетка наклонилась, но площадь эллипса осталась равна π (det = 1).';
  } else if (eig.type === 'complex') {
    title = 'Растяжение + скрытое вращение';
    body += ' Комплексные собственные числа — ни одна прямая не остаётся неподвижной.';
  }

  return `<h3 class="story-title">${title}</h3><p class="small">${body}</p>`;
}

// Update Shadow & 3D Z readouts when theta moves
function updateThetaDependentUI() {
  if (state.lens === 'gauss') return;
  const A = lerpMatrix(IDENTITY, state.matrix, state.morphT);
  const px = Math.cos(state.theta);
  const py = Math.sin(state.theta);
  const ax = applyMatrix(A, px, py);
  const len = Math.hypot(ax.x, ax.y);
  const qVal = quadraticForm(A, px, py);

  quad3d.setState({ theta: state.theta });
  shadowWave.setState({ theta: state.theta });

  hudQfZ.textContent = formatNum(qVal, 2);
  if (state.lens === 'shadow') {
    hudThirdLabel.textContent = 'xᵀAx';
    hudThird.textContent = formatNum(qVal, 2);
  } else {
    hudThirdLabel.textContent = '‖Ax‖';
    hudThird.textContent = formatNum(len, 2);
  }

  const qfShadowVal = document.getElementById('qf-shadow-val');
  const qfShadowStory = document.getElementById('qf-shadow-story');
  if (qfShadowVal) qfShadowVal.textContent = `z = ${formatNum(qVal, 2)}`;
  if (qfShadowStory) {
    const qf = classifyQuadraticForm(A);
    const perpDist = Math.hypot(ax.x - qVal * px, ax.y - qVal * py);
    if (perpDist < 0.06 && len > 0.1) {
      qfShadowStory.innerHTML = `<strong style="color:var(--emerald)">Пик тени!</strong> Ax лёг прямо на луч x (Ax = λx) — вся длина ушла в тень <strong>${formatNum(
        qVal,
        2
      )}</strong>.`;
    } else if (qVal < -0.02) {
      qfShadowStory.textContent = `Тень отрицательная (${formatNum(
        qVal,
        2
      )}): Ax отбросил тень назад за спину луча x. Экстремумы — на λ₁=${formatNum(qf.l1, 2)} и λ₂=${formatNum(
        qf.l2,
        2
      )}.`;
    } else {
      qfShadowStory.textContent = `Тень на луч x равна ${formatNum(
        qVal,
        2
      )}. Нажми «Пик λ₁» или «Мин λ₂», чтобы поймать момент совпадения Ax с лучом x.`;
    }
  }

  const probeEl = document.getElementById('probe-readout');
  if (probeEl) {
    const outDeg = Math.round(((Math.atan2(ax.y, ax.x) * 180) / Math.PI + 360) % 360);
    const inDeg = Math.round(((state.theta * 180) / Math.PI + 360) % 360);
    probeEl.innerHTML = `
      <div class="probe-box">
        <div class="muted tiny">Луч x (‖x‖ = 1)</div>
        <div class="mono">(${formatNum(px, 2)}, ${formatNum(py, 2)}) · ${inDeg}°</div>
      </div>
      <div class="probe-box">
        <div class="muted tiny">Образ Ax</div>
        <div class="mono">(${formatNum(ax.x, 2)}, ${formatNum(ax.y, 2)}) · ${
      len > 1e-4 ? `${outDeg}°` : '—'
    }</div>
      </div>
    `;
  }
}

// Challenges Rendering
const challengesList = document.getElementById('challenges-list');
const challengeBadge = document.getElementById('challenge-badge');
const challengeScore = document.getElementById('challenge-score');

let lastChallengeSig = '';
function updateChallenges() {
  let newlySolved = false;
  CHALLENGES.forEach((ch) => {
    if (ch.check(state.matrix) && !state.solvedChallenges.has(ch.id)) {
      state.solvedChallenges.add(ch.id);
      newlySolved = true;
    }
  });
  if (newlySolved) {
    try {
      localStorage.setItem('la_solved_v1', JSON.stringify([...state.solvedChallenges]));
    } catch {}
  }

  const count = state.solvedChallenges.size;
  challengeBadge.textContent = `${count}/${CHALLENGES.length}`;
  challengeScore.textContent = `${count} / ${CHALLENGES.length}`;

  const sig = CHALLENGES.map((ch) => `${ch.id}:${state.solvedChallenges.has(ch.id) ? 1 : 0}:${ch.check(state.matrix) ? 1 : 0}`).join('|');
  if (sig === lastChallengeSig) return;
  lastChallengeSig = sig;

  const openHints = new Set();
  challengesList.querySelectorAll('.hint-box.open').forEach((el) => openHints.add(el.dataset.id));

  challengesList.innerHTML = '';
  CHALLENGES.forEach((ch) => {
    const solved = state.solvedChallenges.has(ch.id);
    const liveMatch = ch.check(state.matrix);
    const card = document.createElement('div');
    card.className = `challenge-card${solved ? ' solved' : ''}`;
    card.innerHTML = `
      <div class="challenge-head">
        <span class="challenge-title">${ch.title}</span>
        <span class="challenge-status">${
          liveMatch ? '✓ Совпадает' : solved ? '✓ Пройдено' : 'В процессе'
        }</span>
      </div>
      <p class="small">${ch.prompt}</p>
      <button type="button" class="hint-toggle">Подсказка</button>
      <div class="hint-box${openHints.has(ch.id) ? ' open' : ''}" data-id="${ch.id}">
        ${ch.hint}
      </div>
    `;
    const toggleBtn = card.querySelector('.hint-toggle');
    const hintBox = card.querySelector('.hint-box');
    toggleBtn.addEventListener('click', () => {
      const open = hintBox.classList.toggle('open');
      toggleBtn.textContent = open ? 'Скрыть' : 'Подсказка';
    });
    challengesList.appendChild(card);
  });
}

// Sync All Derived Mathematical UI
function syncDerivedUI() {
  const A = lerpMatrix(IDENTITY, state.matrix, state.morphT);
  const cls = classifyMatrix(A);
  const svd = computeSVD(A);
  const eig = computeEigen(A);
  const qf = classifyQuadraticForm(A);

  if (state.lens !== 'gauss') {
    hudDet.textContent = formatNum(cls.det, 2);
    hudRank.textContent = String(cls.rank);
    statusPill.textContent = `${cls.tags[0]?.label || 'Матрица 2×2'} · rank ${cls.rank}`;
  }

  liveTags.innerHTML = cls.tags.map((t) => `<span class="tag tag-${t.tone}">${t.label}</span>`).join('');

  // Live Unified Story
  document.getElementById('live-story-card').innerHTML = buildLiveStory(A, cls, svd, eig, qf);

  // Circle Metrics Strip
  document.getElementById('m-det').textContent = formatNum(cls.det, 2);
  document.getElementById('m-det-sub').textContent =
    Math.abs(cls.det) < 1e-3 ? 'Площадь 0' : `S = ${formatNum(Math.abs(cls.det), 2)}π`;
  document.getElementById('m-svd').textContent = `${formatNum(svd.sigma1, 2)}, ${formatNum(svd.sigma2, 2)}`;
  document.getElementById('m-svd-sub').textContent = Number.isFinite(svd.conditionNumber)
    ? `κ = ${formatNum(svd.conditionNumber, 2)}`
    : 'κ = ∞';

  if (eig.type === 'complex') {
    const v = eig.values[0];
    document.getElementById('m-eig').textContent = `${formatNum(v.re, 1)}±${formatNum(Math.abs(v.im), 1)}i`;
    document.getElementById('m-eig-sub').textContent = 'Комплексные';
  } else {
    document.getElementById('m-eig').textContent = `${formatNum(eig.values[0].re, 2)}, ${formatNum(
      eig.values[1].re,
      2
    )}`;
    document.getElementById('m-eig-sub').textContent = eig.isAllSpace ? 'Все оси' : 'Веществ.';
  }

  // Relief Spectral Box & Sliders
  const shortKind = {
    bowl: 'Чаша',
    canyon: 'Овраг ML',
    dome: 'Купол',
    saddle: 'Седло Pringles',
    'trough-pos': 'Жёлоб +',
    'trough-neg': 'Жёлоб −',
    flat: 'Плоскость',
  }[qf.kind] || 'Форма';
  if (state.lens !== 'gauss') {
    hudQfKind.textContent = shortKind;
  }

  if (document.activeElement !== qfL1Slider) {
    qfL1Slider.value = String(Math.max(-3, Math.min(3.5, qf.l1)));
  }
  if (document.activeElement !== qfL2Slider) {
    qfL2Slider.value = String(Math.max(-3, Math.min(3.5, qf.l2)));
  }
  if (document.activeElement !== qfAlphaSlider) {
    qfAlphaSlider.value = String(Math.max(-90, Math.min(90, qf.angleDeg)));
  }
  qfL1Val.textContent = formatNum(qf.l1, 1);
  qfL2Val.textContent = formatNum(qf.l2, 1);
  qfAlphaVal.textContent = `${qf.angleDeg}°`;

  const rawExpr = formatQuadPoly(A[0], A[1] + A[2], A[3], 'x₁', 'x₂');
  const diagExpr = formatQuadPoly(qf.l1, 0, qf.l2, 'u₁', 'u₂');
  document.getElementById('qf-spectral-box').innerHTML = `
    <div class="spectral-row">
      <span class="muted">Обычные оси:</span>
      <span class="mono">z = ${rawExpr}</span>
    </div>
    <div class="spectral-row">
      <span class="muted">После Qᵀ (${qf.angleDeg}°):</span>
      <span class="mono" style="color:var(--accent)">z = ${diagExpr}</span>
    </div>
  `;

  if (cls.isRotation && document.activeElement !== rotGenerator) {
    const rotDeg = Math.round((Math.atan2(A[2], A[0]) * 180) / Math.PI);
    rotGenerator.value = String(rotDeg);
    rotAngleLabel.textContent = `${rotDeg}°`;
  } else if (!cls.isRotation && document.activeElement !== rotGenerator) {
    rotAngleLabel.textContent = '—';
  }

  quad3d.setState({ matrix: state.matrix, morphT: state.morphT });
  shadowWave.setState({ matrix: state.matrix, morphT: state.morphT });
  updateThetaDependentUI();
  renderHierarchyTree(cls.activeNodes);
  updateChallenges();
}

function syncAllUI() {
  state.matrix.forEach((val, idx) => {
    matInputs[idx].value = formatNum(val, 2);
    if (matRanges[idx]) {
      matRanges[idx].value = String(Math.max(-3.5, Math.min(3.5, val)));
    }
  });
  syncDerivedUI();
}

// Initial Setup
renderHierarchyDetail(findHierarchyNode(state.selectedHierarchyId));
setReliefMode(state.reliefMode);
setLens('circle');
syncThetaUI();
syncAllUI();
gauss3d.setState({ ...state.gauss, samples: gauss2d.state.samples }, true);
syncGaussUI();
mCanvas.setState({ matrix: state.matrix, morphT: state.morphT, theta: state.theta }, true);
