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
  polarDecomposition,
  quadraticForm,
  roundNice,
  skewPart,
  symmetricPart,
} from './math.js';
import { QuadForm3D, ShadowWaveCanvas } from './quadform3d.js';
import { Matrix3DCanvas } from './matrix3d.js';
import {
  IDENTITY3,
  axialVector3,
  classifyMatrix3,
  det3,
  eigenvalues3,
  lerp3,
  polarDecomposition3,
  rotationAxis3,
  skewPart3,
  symmetricPart3,
  svd3,
} from './math3.js';
import { PhotoLab } from './apps/photo.js';

const IDENTITY = [1, 0, 0, 1];
const photoLab = new PhotoLab();

// Unified App State
const state = {
  matrix: [1.4, 0.5, 0.2, 1.1],
  morphT: 1,
  theta: Math.PI / 5,
  zoom: 1,
  zoom3d: 1,
  gaussZoom2d: 1,
  gaussZoom3d: 1,
  lens: 'circle', // 'circle' | 'shadow' | 'relief' | 'gauss' | 'matrix3'
  reliefMode: window.innerWidth < 760 ? '3d' : 'both', // 'both' | '3d' | '2d'
  userPickedReliefMode: false,
  showGrid: true,
  showSVD: false,
  showDecomp2: false,
  decomp2Mode: 'sk', // 'sk' | 'polar'
  decomp2T: 1,
  matrix3: [1.45, 0.25, 0.08, 0.25, 0.9, 0.28, 0.08, 0.28, 0.52],
  morph3T: 1,
  m3Zoom: 1,
  isMorph3Playing: false,
  m3AutoRotate: false,
  showDecomp3: false,
  decomp3Mode: 'sk',
  decomp3T: 1,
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
const toggleDecomp = document.getElementById('toggle-decomp');
const wrapGridToggle = document.getElementById('wrap-grid-toggle');
const wrapSVDToggle = document.getElementById('wrap-svd-toggle');
const wrapDecompToggle = document.getElementById('wrap-decomp-toggle');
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
const matrix3dEl = document.getElementById('matrix3d-canvas');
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
  const z =
    state.lens === 'gauss'
      ? state.gaussZoom3d
      : state.lens === 'matrix3'
        ? state.m3Zoom
        : state.zoom3d;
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
  } else if (state.lens === 'matrix3') {
    state.m3Zoom = Math.max(0.5, Math.min(2.7, nextZoom));
    mat3d.setState({ zoom: state.m3Zoom });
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
const mat3d = new Matrix3DCanvas(matrix3dEl, {
  onMatrixChange(nextMatrix) {
    state.matrix3 = nextMatrix;
    syncMatrix3UI();
  },
  onZoomChange(nextZoom) {
    state.m3Zoom = nextZoom;
    updateZoom3DLabel();
  },
  onProbeChange(info) {
    updateM3ProbeHud(info);
  },
});

function updateM3ProbeHud(info = null) {
  const el = document.getElementById('m3-hud-ax');
  if (!el) return;
  const chk = document.getElementById('m3-probe-chk');
  if (chk && !chk.checked) {
    el.textContent = '—';
    return;
  }
  const data = info || mat3d.getProbeInfo();
  if (data) el.textContent = formatNum(data.ratio, 2);
}

// Theme Toggle
const themeBtn = document.getElementById('theme-toggle');
function setTheme(theme) {
  document.body.setAttribute('data-theme', theme);
  mCanvas.setState({ theme });
  quad3d.setState({ theme });
  gauss2d.setState({ theme });
  gauss3d.setState({ theme });
  shadowWave.setState({ theme });
  mat3d.setState({ theme }, true);
  photoLab.refresh();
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
const footerMatrix3 = document.getElementById('footer-matrix3');
const ctxCircle = document.getElementById('lab-ctx-circle');
const ctxShadow = document.getElementById('lab-ctx-shadow');
const ctxRelief = document.getElementById('lab-ctx-relief');
const reliefSegBtns = Array.from(document.querySelectorAll('[data-rmode]'));

const canvasLegend = document.getElementById('canvas-legend');

function updateCanvasLegend() {
  if (!canvasLegend) return;
  if (state.lens === 'circle') {
    const decompBits = state.showDecomp2
      ? state.decomp2Mode === 'polar'
        ? `<span class="leg-item"><i class="dot dot-s"></i>P</span>
           <span class="leg-item"><i class="dot dot-k"></i>Q·P</span>`
        : `<span class="leg-item"><i class="dot dot-s"></i>S</span>
           <span class="leg-item"><i class="dot dot-k"></i>K</span>`
      : '';
    canvasLegend.innerHTML = `
      <span class="leg-item"><i class="dot dot-c1"></i>Aî</span>
      <span class="leg-item"><i class="dot dot-c2"></i>Aĵ</span>
      <span class="leg-item"><i class="dot dot-probe"></i>x → Ax</span>
      ${decompBits}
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
  if (stageColumn) stageColumn.dataset.lens = lens;
  lensBtns.forEach((b) => {
    const active = b.dataset.lens === lens;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', String(active));
  });

  const isGauss = lens === 'gauss';
  const isM3 = lens === 'matrix3';
  const isSplit = lens === 'relief' || isGauss;

  if (!isM3 && state.m3AutoRotate) {
    state.m3AutoRotate = false;
    mat3d.setState({ autoRotate: false });
    document.getElementById('m3-spin-btn')?.classList.remove('active');
  }
  if (!isM3 && state.isMorph3Playing) {
    state.isMorph3Playing = false;
    document.getElementById('m3-morph-play')?.classList.remove('playing');
    const btn = document.getElementById('m3-morph-play');
    if (btn) btn.textContent = '▶';
  }

  // Toggle 2D/3D canvas pairs
  canvasEl.classList.toggle('hidden', isGauss || isM3);
  quad3dEl.classList.toggle('hidden', isGauss || isM3);
  gauss2dEl.classList.toggle('hidden', !isGauss);
  gauss3dEl.classList.toggle('hidden', !isGauss);
  matrix3dEl.classList.toggle('hidden', !isM3);
  if (qfDescentBtn) qfDescentBtn.classList.toggle('hidden', isGauss || isM3);

  // Stage Header Tools
  wrapGridToggle.classList.toggle('hidden', isSplit || isM3);
  wrapSVDToggle.classList.toggle('hidden', lens !== 'circle');
  wrapDecompToggle.classList.toggle('hidden', lens !== 'circle');
  reliefModeSwitch.classList.toggle('hidden', !isSplit);

  // Stage Footer
  footerCircle.classList.toggle('hidden', lens !== 'circle');
  footerTheta.classList.toggle('hidden', lens !== 'shadow' && lens !== 'relief');
  footerGauss.classList.toggle('hidden', !isGauss);
  footerMatrix3.classList.toggle('hidden', !isM3);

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
  } else if (isM3) {
    syncMatrix3UI();
    if (syncTab) setTab('matrix3', false);
  } else {
    hudFirstLabel.textContent = 'det';
    hudSecondLabel.textContent = 'rank';
    if (hudQfZPrefix) hudQfZPrefix.textContent = 'z';
    applyCanvasLayersForLens();
    syncDerivedUI();
    if (
      syncTab &&
      ['gauss', 'matrix3'].includes(
        document.querySelector('.tab-btn.active')?.dataset.tab
      )
    ) {
      setTab('lab', false);
    }
  }

  requestAnimationFrame(() => {
    if (isGauss) {
      gauss2d.render();
      gauss3d.render();
    } else if (isM3) {
      mat3d.render();
    } else {
      mCanvas.render();
      if (lens === 'relief') quad3d.render();
      if (lens === 'shadow') shadowWave.render();
    }
  });
}

lensBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const workspace = document.querySelector('.workspace');
    if (workspace?.classList.contains('apps-mode')) setTab('lab', false);
    setLens(btn.dataset.lens);
  });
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

// ---------------------------------------------------------------
// Decomposition of the 2x2 matrix: A = S + K and A = Q·P
// ---------------------------------------------------------------
const decompCard = document.getElementById('decomp-card');
const decompKind = document.getElementById('decomp-kind');
const decompModeBtns = Array.from(document.querySelectorAll('[data-dmode]'));
const decompSlider = document.getElementById('decomp-slider');
const decompSliderLabel = document.getElementById('decomp-slider-label');
const decompSliderVal = document.getElementById('decomp-slider-val');
const decompReadout = document.getElementById('decomp-readout');

function matrixGrid(M, n) {
  return `<div class="decomp-matrix cols-${n}">${M.map(
    (v) => `<span>${formatNum(v, 2)}</span>`
  ).join('')}</div>`;
}

function fmtDeg(rad) {
  return `${formatNum((rad * 180) / Math.PI, 1)}°`;
}

function updateDecomp2UI() {
  if (!decompCard) return;
  const visible = state.showDecomp2 && state.lens === 'circle';
  decompCard.classList.toggle('hidden', !visible);
  if (!visible) return;

  const polar = state.decomp2Mode === 'polar';
  decompKind.textContent = polar ? 'Q · P' : 'S + K';
  const chipLabel = wrapDecompToggle.querySelector('span');
  if (chipLabel) chipLabel.textContent = polar ? 'Q·P' : 'S+K';
  decompModeBtns.forEach((b) => {
    b.classList.toggle('active', b.dataset.dmode === state.decomp2Mode);
  });
  decompSliderLabel.textContent = polar ? 'Повернуть P на Q' : 'Добавить K к S';
  decompSliderVal.textContent = `${Math.round(state.decomp2T * 100)}%`;

  const A = lerpMatrix(IDENTITY, state.matrix, state.morphT);
  if (!polar) {
    const S = symmetricPart(A);
    const K = skewPart(A);
    const w = K[2];
    decompReadout.innerHTML = `
      <div class="decomp-matrices">
        <div class="decomp-mat"><span class="dm-label"><i class="dot dot-s"></i>S = ½(A + Aᵀ)</span>${matrixGrid(S, 2)}</div>
        <div class="decomp-mat"><span class="dm-label"><i class="dot dot-k"></i>K = ½(A − Aᵀ)</span>${matrixGrid(K, 2)}</div>
      </div>
      <div class="spectral-row"><span class="muted">Кососимметрия</span><span class="mono">K = ${formatNum(w, 2)}·J, поворот 90°</span></div>
      ${
        Math.abs(w) < 1e-3
          ? '<div class="decomp-note">K = 0: матрица уже симметрична. Попробуй пресет «Винт (S + K)».</div>'
          : ''
      }
      <div class="spectral-row"><span class="muted">Проверка</span><span class="mono">S + K = A</span></div>
    `;
    return;
  }

  const pol = polarDecomposition(A);
  const qDesc = pol.isReflection
    ? 'отражение · det Q = −1'
    : `поворот ${fmtDeg(pol.angle)}`;
  decompReadout.innerHTML = `
    <div class="decomp-matrices">
      <div class="decomp-mat"><span class="dm-label"><i class="dot dot-s"></i>P = √(AᵀA)</span>${matrixGrid(pol.P, 2)}</div>
      <div class="decomp-mat"><span class="dm-label"><i class="dot dot-k"></i>Q · Qᵀ = I</span>${matrixGrid(pol.Q, 2)}</div>
    </div>
    <div class="spectral-row"><span class="muted">Ортогональная часть</span><span class="mono">${qDesc}</span></div>
    <div class="spectral-row"><span class="muted">Полуоси P</span><span class="mono">σ₁ = ${formatNum(pol.svd.sigma1, 2)} · σ₂ = ${formatNum(pol.svd.sigma2, 2)}</span></div>
    ${
      !pol.isReflection && Math.abs(pol.angle) < 1e-3
        ? '<div class="decomp-note">Q = I: матрица уже симметрична, поэтому A = P.</div>'
        : ''
    }
    <div class="spectral-row"><span class="muted">Проверка</span><span class="mono">Q · P = A</span></div>
  `;
}

// The right panel scrolls independently on desktop. After the decomposition is
// switched on, bring its card into view and flash it once so the new controls
// are not left below the fold.
function revealDecompCard(card) {
  if (!card || !card.offsetParent) return;
  const flash = () => {
    card.classList.remove('decomp-spotlight');
    void card.offsetWidth;
    card.classList.add('decomp-spotlight');
    window.setTimeout(() => card.classList.remove('decomp-spotlight'), 1300);
  };

  const scroller = card.closest('.tab-panels');
  if (scroller && scroller.scrollHeight > scroller.clientHeight + 2) {
    const cr = card.getBoundingClientRect();
    const sr = scroller.getBoundingClientRect();
    if (cr.top < sr.top || cr.bottom > sr.bottom) {
      const target = scroller.scrollTop + (cr.top - sr.top) - 12;
      scroller.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
    }
    flash();
    return;
  }

  const r = card.getBoundingClientRect();
  if (r.top < 0 || r.bottom > window.innerHeight) {
    // Below 960px the stage is sticky, so centering the card would hide its
    // header behind the scene. Aim for just under the stage instead.
    const stage = document.querySelector('.stage-column');
    let offset = 12;
    if (stage) {
      const sticky = getComputedStyle(stage).position === 'sticky';
      if (sticky) offset = stage.getBoundingClientRect().bottom + 12;
    }
    const targetY = window.scrollY + r.top - offset;
    window.scrollTo({ top: Math.max(0, targetY), behavior: 'smooth' });
  }
  flash();
}

toggleDecomp.addEventListener('change', () => {
  state.showDecomp2 = toggleDecomp.checked;
  mCanvas.setState({ decomp: state.showDecomp2 }, true);
  updateDecomp2UI();
  updateCanvasLegend();
  if (state.showDecomp2) requestAnimationFrame(() => revealDecompCard(decompCard));
});

decompModeBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    state.decomp2Mode = btn.dataset.dmode;
    mCanvas.setState({ decompMode: state.decomp2Mode }, true);
    updateDecomp2UI();
  });
});

decompSlider.addEventListener('input', () => {
  state.decomp2T = parseFloat(decompSlider.value);
  mCanvas.setState({ decompT: state.decomp2T }, true);
  updateDecomp2UI();
});

// Top-level navigation: Core linear algebra vs Applications (e.g. Photo SVD)
const tabBtns = Array.from(document.querySelectorAll('.tab-btn'));
const tabPanes = Array.from(document.querySelectorAll('.tab-pane'));
const sectionBtns = Array.from(document.querySelectorAll('.section-btn'));
const appTabs = Array.from(document.querySelectorAll('.app-tab'));
const workspaceEl = document.querySelector('.workspace');
let activeCoreTab = 'lab';

function applyCoreTab(tabName, syncLens) {
  if (syncLens) {
    if (tabName === 'gauss' && state.lens !== 'gauss') {
      setLens('gauss', false);
    } else if (tabName === 'matrix3' && state.lens !== 'matrix3') {
      setLens('matrix3', false);
    } else if (tabName === 'lab' && (state.lens === 'gauss' || state.lens === 'matrix3')) {
      setLens('circle', false);
    }
  }
  if (tabName === 'lab' && state.lens === 'shadow') {
    requestAnimationFrame(() => shadowWave.render());
  }
  if (tabName === 'matrix3' && state.lens === 'matrix3') {
    requestAnimationFrame(() => mat3d.render());
  }
}

function setSection(section, { syncLens = true, syncHash = true } = {}) {
  const target = section === 'apps' ? 'apps' : 'core';
  document.body.dataset.section = target;
  sectionBtns.forEach((b) => {
    const active = b.dataset.section === target;
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', String(active));
  });
  if (workspaceEl) workspaceEl.classList.toggle('apps-mode', target === 'apps');

  if (target === 'apps') {
    tabBtns.forEach((b) => {
      b.classList.remove('active');
      b.setAttribute('aria-selected', 'false');
    });
    tabPanes.forEach((pane) => {
      pane.classList.toggle('active', pane.id === 'tab-photo');
    });
    appTabs.forEach((b) => {
      const active = b.dataset.app === 'photo';
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
    requestAnimationFrame(() => photoLab.refresh());
  } else {
    tabBtns.forEach((b) => {
      const active = b.dataset.tab === activeCoreTab;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
    tabPanes.forEach((pane) => {
      pane.classList.toggle('active', pane.id === `tab-${activeCoreTab}`);
    });
    appTabs.forEach((b) => {
      b.classList.remove('active');
      b.setAttribute('aria-selected', 'false');
    });
    applyCoreTab(activeCoreTab, syncLens);
  }

  if (syncHash) {
    const nextHash = target === 'apps' ? '#apps' : '';
    if (location.hash !== nextHash) {
      try {
        history.replaceState(null, '', `${location.pathname}${location.search}${nextHash}`);
      } catch {
        /* file:// or sandboxed contexts may forbid history updates */
      }
    }
  }
}

function setTab(tabName, syncLens = true) {
  if (tabName === 'photo') {
    setSection('apps');
    return;
  }
  activeCoreTab = tabName;
  setSection('core', { syncLens });
}

tabBtns.forEach((btn) => {
  btn.addEventListener('click', () => setTab(btn.dataset.tab));
});
sectionBtns.forEach((btn) => {
  btn.addEventListener('click', () => setSection(btn.dataset.section));
});
appTabs.forEach((btn) => {
  btn.addEventListener('click', () => setSection('apps'));
});

// Deep link from other pages: index.html#apps opens Applications.
function sectionFromHash() {
  return location.hash.slice(1) === 'apps' ? 'apps' : 'core';
}

window.addEventListener('hashchange', () => setSection(sectionFromHash()));
if (sectionFromHash() === 'apps') setSection('apps');

// Paste an image from the clipboard anywhere in the app (Ctrl+V / ⌘V).
function imageFromClipboard(data) {
  if (!data) return null;
  if (data.items) {
    for (const item of data.items) {
      if (item.kind !== 'file') continue;
      const file = item.getAsFile?.();
      if (file && (file.type.startsWith('image/') || item.type.startsWith('image/'))) return file;
    }
  }
  if (data.files) {
    for (const file of data.files) {
      if (file.type.startsWith('image/')) return file;
    }
  }
  return null;
}

window.addEventListener('paste', (event) => {
  const file = imageFromClipboard(event.clipboardData);
  if (!file) return;
  event.preventDefault();
  setSection('apps');
  photoLab.loadFile(file, { label: 'Вставлено из буфера' });
});

// Fullscreen visualization stage: works on mobile, tablet and desktop.
if (stageExpandBtn && stageColumn) {
  const renderStage = () => {
    if (state.lens === 'gauss') {
      gauss2d.render();
      gauss3d.render();
    } else if (state.lens === 'matrix3') {
      mat3d.render();
    } else {
      mCanvas.render();
      quad3d.render();
    }
  };

  const setStageExpanded = (expanded) => {
    if (stageColumn.classList.contains('expanded') === expanded) return;
    stageColumn.classList.toggle('expanded', expanded);
    document.body.classList.toggle('stage-fullscreen', expanded);
    stageExpandBtn.textContent = expanded ? '✕' : '⤢';
    stageExpandBtn.setAttribute('aria-pressed', String(expanded));
    stageExpandBtn.setAttribute(
      'aria-label',
      expanded ? 'Выйти из полноэкранной сцены' : 'Полноэкранный режим сцены'
    );
    stageExpandBtn.title = expanded ? 'Выйти из полноэкранного режима (Esc)' : 'На весь экран';
    mat3d.setState({ expanded }, true);
    requestAnimationFrame(renderStage);
    // Layout settles after the CSS transition; repaint once more at the final size.
    setTimeout(renderStage, 260);
  };

  stageExpandBtn.addEventListener('click', () => {
    setStageExpanded(!stageColumn.classList.contains('expanded'));
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && stageColumn.classList.contains('expanded')) {
      setStageExpanded(false);
    }
  });
}

// On phones the fullscreen shortcut lives inside the 3D scene.
const m3FsBtn = document.getElementById('m3-fs-btn');
if (m3FsBtn && stageExpandBtn) {
  m3FsBtn.addEventListener('click', () => stageExpandBtn.click());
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
    } else if (state.lens === 'matrix3') {
      setZoom3D(1);
      setMatrix3([...IDENTITY3]);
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
  const cur =
    state.lens === 'gauss'
      ? state.gaussZoom3d
      : state.lens === 'matrix3'
        ? state.m3Zoom
        : state.zoom3d;
  setZoom3D(cur * 1.2);
});
document.getElementById('zoom3d-out').addEventListener('click', () => {
  const cur =
    state.lens === 'gauss'
      ? state.gaussZoom3d
      : state.lens === 'matrix3'
        ? state.m3Zoom
        : state.zoom3d;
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

// ============================================================================
// CHAPTER: 3x3 MATRICES — SPHERE → ELLIPSOID
// ============================================================================
const m3Inputs = Array.from(document.querySelectorAll('.mat3-input'));
const m3Steps = Array.from(document.querySelectorAll('.step3'));
const m3Tags = document.getElementById('m3-tags');
const m3Story = document.getElementById('m3-story-card');
const m3Det = document.getElementById('m3-det');
const m3DetSub = document.getElementById('m3-det-sub');
const m3Sigmas = document.getElementById('m3-sigmas');
const m3SigmasSub = document.getElementById('m3-sigmas-sub');
const m3Rank = document.getElementById('m3-rank');
const m3RankSub = document.getElementById('m3-rank-sub');
const m3MathBox = document.getElementById('m3-math-box');
const m3MorphSlider = document.getElementById('m3-morph-slider');
const m3MorphVal = document.getElementById('m3-morph-val');
const m3MorphPlay = document.getElementById('m3-morph-play');
const m3SpinBtn = document.getElementById('m3-spin-btn');
const m3SphereChk = document.getElementById('m3-sphere-chk');
const m3CubeChk = document.getElementById('m3-cube-chk');
const m3SvdChk = document.getElementById('m3-svd-chk');
const m3ProbeChk = document.getElementById('m3-probe-chk');
const m3DecompChk = document.getElementById('m3-decomp-chk');
const m3DecompCard = document.getElementById('m3-decomp-card');
const m3DecompKind = document.getElementById('m3-decomp-kind');
const m3DecompBtns = Array.from(document.querySelectorAll('[data-m3dmode]'));
const m3DecompSlider = document.getElementById('m3-decomp-slider');
const m3DecompSliderLabel = document.getElementById('m3-decomp-slider-label');
const m3DecompSliderVal = document.getElementById('m3-decomp-slider-val');
const m3DecompReadout = document.getElementById('m3-decomp-readout');
const m3DecompPill = document.getElementById('m3-decomp-pill');
const m3CamBtns = Array.from(document.querySelectorAll('[data-m3view]'));

function setMorph3(value) {
  state.morph3T = Math.max(0, Math.min(1, value));
  m3MorphSlider.value = String(state.morph3T);
  m3MorphVal.textContent = `${Math.round(state.morph3T * 100)}%`;
}

function setMatrix3(nextMatrix, resetMorph = true) {
  state.matrix3 = nextMatrix.map((v) => (Number.isFinite(v) ? roundNice(v, 3) : 0));
  if (resetMorph) {
    setMorph3(1);
    state.isMorph3Playing = false;
    m3MorphPlay.classList.remove('playing');
    m3MorphPlay.textContent = '▶';
  }
  mat3d.setState({ matrix: state.matrix3, morphT: state.morph3T });
  syncMatrix3UI();
}

function buildMatrix3Story(cls, eig, sv) {
  const s1 = formatNum(sv.sigma1, 2);
  const s2 = formatNum(sv.sigma2, 2);
  const s3 = formatNum(sv.sigma3, 2);
  const vol = Math.abs(cls.det);
  const volSentence =
    vol < 1e-3
      ? 'Объём обратился в ноль: сфера потеряла целое измерение.'
      : `Объём единичного шара умножился на <strong>${formatNum(vol, 2)}</strong>${
          cls.det < 0 ? ', а ориентация перевернулась (det < 0).' : '.'
        }`;

  if (cls.isZero) {
    return `<h3 class="story-title">Всё пространство схлопнулось в точку</h3>
      <p class="small">A = 0 отправляет каждый вектор в начало координат. Ранг 0, объём 0: от сферы не остаётся даже направления.</p>`;
  }
  if (cls.rank === 1) {
    return `<h3 class="story-title">Сфера → отрезок (ранг 1)</h3>
      <p class="small">Образ матрицы одномерен: все точки сферы легли на одну прямую. ${volSentence}</p>`;
  }
  if (cls.rank === 2) {
    return `<h3 class="story-title">Сфера → плоский эллипс (ранг 2)</h3>
      <p class="small">Трёхмерный объём исчез, но осталась двумерная поверхность. Полуоси: σ₁ = ${s1}, σ₂ = ${s2}, σ₃ = 0.</p>`;
  }
  if (cls.isIdentity) {
    return `<h3 class="story-title">Единичная матрица: всё на месте</h3>
      <p class="small">Сфера, оси и куб совпадают с исходными. Полуоси σ = (1, 1, 1), объём сохранён.</p>`;
  }
  if (cls.isOrthogonal) {
    return `<h3 class="story-title">${
      cls.det > 0 ? 'Чистое вращение без искажения' : 'Отражение пространства'
    }</h3>
      <p class="small">${
        cls.det > 0
          ? 'Ортогональная матрица с det = +1 поворачивает сферу в себя: все полуоси равны 1, объём сохраняется.'
          : 'Ортогональная матрица с det = −1 отражает пространство: форма сферы сохраняется, но правая тройка осей становится левой.'
      }</p>`;
  }

  let title = 'Сфера превратилась в эллипсоид';
  let body = `Полуоси эллипсоида равны σ₁ = ${s1}, σ₂ = ${s2}, σ₃ = ${s3}. ${volSentence}`;

  if (cls.isSymmetric) {
    title = 'Симметричное растяжение';
    body = `A = Aᵀ: главные оси эллипсоида совпадают с собственными векторами матрицы. Полуоси ${s1}, ${s2}, ${s3}. ${volSentence}`;
  } else if (cls.isDiagonal) {
    title = 'Растяжение вдоль координатных осей';
    body = `Диагональная матрица масштабирует каждую ось независимо. Полуоси ${s1}, ${s2}, ${s3}. ${volSentence}`;
  } else if (eig.isAllReal) {
    body += ' Все три собственных числа вещественны, поэтому у деформации есть три неподвижных направления.';
  } else {
    body += ' Одна пара собственных чисел комплексная — внутри деформации спрятан поворот.';
  }

  return `<h3 class="story-title">${title}</h3><p class="small">${body}</p>`;
}

function syncMatrix3UI() {
  const A = lerp3(IDENTITY3, state.matrix3, state.morph3T);
  const cls = classifyMatrix3(A);
  const eig = eigenvalues3(A);
  const sv = cls.svd;

  m3Inputs.forEach((input, idx) => {
    if (document.activeElement !== input) {
      input.value = formatNum(state.matrix3[idx], 2);
    }
  });

  m3Tags.innerHTML = cls.tags
    .map((t) => `<span class="tag tag-${t.tone}">${t.label}</span>`)
    .join('');

  m3Det.textContent = formatNum(cls.det, 2);
  const volume = Math.abs(cls.det);
  m3DetSub.textContent =
    volume < 1e-3
      ? 'Объём 0 · сплющено'
      : `Объём ×${formatNum(volume, 2)}${cls.det < 0 ? ' · ориентация −' : ''}`;

  m3Sigmas.textContent = sv.sigmas.map((s) => formatNum(s, 2)).join(', ');
  m3SigmasSub.textContent = Number.isFinite(sv.conditionNumber)
    ? `κ = ${formatNum(sv.conditionNumber, 2)}`
    : 'κ = ∞';

  m3Rank.textContent = String(cls.rank);
  m3RankSub.textContent = ['Схлопнулось в точку', 'Осталась прямая', 'Плоская поверхность', 'Полный объём'][
    cls.rank
  ];

  m3Story.innerHTML = buildMatrix3Story(cls, eig, sv);

  const eigTxt = eig.isAllReal
    ? eig.values.map((v) => formatNum(v.re, 2)).join(', ')
    : `${formatNum(eig.values[0].re, 2)}, ${formatNum(eig.values[1].re, 2)} ± ${formatNum(
        Math.abs(eig.values[1].im),
        2
      )}i`;

  const columns = [
    [A[0], A[3], A[6]],
    [A[1], A[4], A[7]],
    [A[2], A[5], A[8]],
  ];
  m3MathBox.innerHTML = `
    <div class="spectral-row">
      <span class="muted">Полуоси σ (AᵀA):</span>
      <span class="mono">σ₁=${formatNum(sv.sigma1, 2)}, σ₂=${formatNum(sv.sigma2, 2)}, σ₃=${formatNum(
        sv.sigma3,
        2
      )}</span>
    </div>
    <div class="spectral-row">
      <span class="muted">Собственные λ (A):</span>
      <span class="mono">${eigTxt}</span>
    </div>
    <div class="spectral-row">
      <span class="muted">След и объём:</span>
      <span class="mono">tr=${formatNum(A[0] + A[4] + A[8], 2)} · |det|=${formatNum(
        volume,
        2
      )} · κ=${Number.isFinite(sv.conditionNumber) ? formatNum(sv.conditionNumber, 2) : '∞'}</span>
    </div>
    ${columns
      .map(
        (c, i) =>
          `<div class="spectral-row"><span class="muted">Ae${['₁', '₂', '₃'][i]}:</span><span class="mono">(${formatNum(
            c[0],
            2
          )}, ${formatNum(c[1], 2)}, ${formatNum(c[2], 2)})</span></div>`
      )
      .join('')}
  `;

  document.getElementById('m3-hud-det').textContent = formatNum(cls.det, 2);
  document.getElementById('m3-hud-rank').textContent = String(cls.rank);
  document.getElementById('m3-hud-s1').textContent = formatNum(sv.sigma1, 2);
  updateM3ProbeHud();

  if (state.lens === 'matrix3') {
    statusPill.textContent = `${cls.tags[0]?.label || 'Матрица 3×3'} · rank ${cls.rank}`;
  }

  updateDecomp3UI();
}

function updateDecomp3UI() {
  if (!m3DecompCard) return;
  m3DecompCard.classList.toggle('hidden', !state.showDecomp3);
  m3DecompPill.classList.toggle('hidden', !state.showDecomp3);
  if (!state.showDecomp3) return;

  const polar = state.decomp3Mode === 'polar';
  m3DecompKind.textContent = polar ? 'Q · P' : 'S + K';
  const chipLabel = m3DecompChk.parentElement.querySelector('span');
  if (chipLabel) chipLabel.textContent = polar ? 'Q·P' : 'S+K';
  m3DecompBtns.forEach((b) => {
    b.classList.toggle('active', b.dataset.m3dmode === state.decomp3Mode);
  });
  m3DecompSliderLabel.textContent = polar ? 'Повернуть P на Q' : 'Добавить K к S';
  m3DecompSliderVal.textContent = `${Math.round(state.decomp3T * 100)}%`;

  const A = lerp3(IDENTITY3, state.matrix3, state.morph3T);
  if (!polar) {
    const S = symmetricPart3(A);
    const K = skewPart3(A);
    const k = axialVector3(A);
    const kLen = Math.hypot(k.x, k.y, k.z);
    m3DecompPill.textContent = `S + K · |k| ${formatNum(kLen, 2)}`;
    m3DecompReadout.innerHTML = `
      <div class="decomp-matrices">
        <div class="decomp-mat"><span class="dm-label"><i class="dot dot-s"></i>S = ½(A + Aᵀ)</span>${matrixGrid(S, 3)}</div>
        <div class="decomp-mat"><span class="dm-label"><i class="dot dot-k"></i>K = ½(A − Aᵀ)</span>${matrixGrid(K, 3)}</div>
      </div>
      <div class="spectral-row"><span class="muted">Ось K</span><span class="mono">k = (${formatNum(k.x, 2)}, ${formatNum(k.y, 2)}, ${formatNum(k.z, 2)})</span></div>
      <div class="spectral-row"><span class="muted">Действие</span><span class="mono">Kx = k × x, поворот 90°</span></div>
      ${
        kLen < 1e-3
          ? '<div class="decomp-note">K = 0: матрица уже симметрична. Попробуй пресет «Винт z».</div>'
          : ''
      }
      <div class="spectral-row"><span class="muted">Проверка</span><span class="mono">S + K = A</span></div>
    `;
    return;
  }

  const pol = polarDecomposition3(A);
  const axis = pol.axis;
  const qDesc = pol.isReflection
    ? 'отражение · det Q = −1'
    : pol.angle < 1e-3
      ? 'Q = I · поворота нет'
      : `поворот ${formatNum((pol.angle * 180) / Math.PI, 1)}°`;
  m3DecompPill.textContent = pol.isReflection
    ? 'Q · P · отражение'
    : `Q · P · ${formatNum((pol.angle * 180) / Math.PI, 0)}°`;
  m3DecompReadout.innerHTML = `
    <div class="decomp-matrices">
      <div class="decomp-mat"><span class="dm-label"><i class="dot dot-s"></i>P = √(AᵀA)</span>${matrixGrid(pol.P, 3)}</div>
      <div class="decomp-mat"><span class="dm-label"><i class="dot dot-k"></i>Q · Qᵀ = I</span>${matrixGrid(pol.Q, 3)}</div>
    </div>
    <div class="spectral-row"><span class="muted">Ортогональная часть</span><span class="mono">${qDesc}</span></div>
    ${
      pol.isReflection
        ? ''
        : `<div class="spectral-row"><span class="muted">Ось Q</span><span class="mono">(${formatNum(axis.x, 2)}, ${formatNum(axis.y, 2)}, ${formatNum(axis.z, 2)})</span></div>`
    }
    <div class="spectral-row"><span class="muted">Полуоси P</span><span class="mono">${pol.svd.sigmas
      .map((s) => formatNum(s, 2))
      .join(' · ')}</span></div>
    ${
      !pol.isReflection && pol.angle < 1e-3
        ? '<div class="decomp-note">Q = I: матрица уже симметрична, поэтому A = P. Попробуй пресет «Поворот + растяжение».</div>'
        : ''
    }
    <div class="spectral-row"><span class="muted">Проверка</span><span class="mono">Q · P = A</span></div>
  `;
}

m3Inputs.forEach((input) => {
  input.addEventListener('input', () => {
    const idx = Number(input.dataset.m3Idx);
    const val = parseFloat(input.value);
    if (Number.isNaN(val)) return;
    const next = [...state.matrix3];
    next[idx] = val;
    setMatrix3(next);
  });
  input.addEventListener('blur', () => {
    const idx = Number(input.dataset.m3Idx);
    if (input.value === '' || Number.isNaN(parseFloat(input.value))) {
      input.value = formatNum(state.matrix3[idx], 2);
    }
  });
});

m3Steps.forEach((btn) => {
  btn.addEventListener('click', () => {
    const idx = Number(btn.dataset.m3Idx);
    const delta = parseFloat(btn.dataset.m3Delta);
    const next = [...state.matrix3];
    next[idx] = roundNice(next[idx] + delta, 2);
    setMatrix3(next);
  });
});

document.getElementById('m3-identity').addEventListener('click', () => {
  setZoom3D(1);
  setMatrix3([...IDENTITY3]);
});

function randomMatrix3() {
  const rand = (min, max) => min + Math.random() * (max - min);
  const r = () => roundNice(rand(-1.4, 1.4), 2);
  const kind = Math.random();

  if (kind < 0.3) {
    const a = roundNice(rand(0.55, 1.75), 2);
    const d = roundNice(rand(0.45, 1.45), 2);
    const f = roundNice(rand(0.35, 1.35), 2);
    const b = roundNice(r() * 0.62, 2);
    const c = roundNice(r() * 0.62, 2);
    const e = roundNice(r() * 0.62, 2);
    return [a, b, c, b, d, e, c, e, f];
  }

  if (kind < 0.52) {
    return [
      roundNice(rand(0.3, 1.8), 2),
      0,
      0,
      0,
      roundNice(rand(0.3, 1.8), 2),
      0,
      0,
      0,
      roundNice(rand(0.3, 1.8), 2),
    ];
  }

  if (kind < 0.74) {
    const axis = { x: r(), y: r(), z: r() };
    const scale = rand(0.7, 1.35);
    return rotationAxis3(axis, rand(25, 150)).map((v) => roundNice(v * scale, 2));
  }

  return Array.from({ length: 9 }, () =>
    Math.random() < 0.14 ? 0 : roundNice(rand(-1.4, 1.4), 2)
  );
}

document.getElementById('m3-random').addEventListener('click', () => {
  setMatrix3(randomMatrix3());
});

const M3_PRESETS = [
  { label: 'Единичная I', note: 'сфера → сфера', matrix: [...IDENTITY3] },
  { label: 'Растяжение X', note: 'det = 1.9', matrix: [1.9, 0, 0, 0, 1, 0, 0, 0, 1] },
  { label: 'Блин по z', note: 'σ₃ → 0.3', matrix: [1.35, 0, 0, 0, 1.35, 0, 0, 0, 0.3] },
  { label: 'Игла по z', note: 'σ₃ = 1.9', matrix: [0.38, 0, 0, 0, 0.38, 0, 0, 0, 1.9] },
  { label: 'Сдвиг XY', note: 'det = 1 · объём тот же', matrix: [1, 0.95, 0, 0, 1, 0, 0, 0, 1] },
  {
    label: 'Поворот Z 45°',
    note: 'сфера та же, куб повёрнут',
    matrix: rotationAxis3({ x: 0, y: 0, z: 1 }, 45).map((v) => roundNice(v, 2)),
  },
  {
    label: 'Поворот 3D',
    note: 'ось (1, 1, 1) · 55°',
    matrix: rotationAxis3({ x: 1, y: 1, z: 1 }, 55).map((v) => roundNice(v, 2)),
  },
  {
    label: 'Симметричная',
    note: 'A = Aᵀ · три оси',
    matrix: [1.3, 0.55, 0.15, 0.55, 0.95, 0.3, 0.15, 0.3, 1.1],
  },
  {
    label: 'Винт z',
    note: 'K ≠ 0 · S + K',
    matrix: [1.5, -0.8, 0, 0.8, 1.1, 0, 0, 0, 0.8],
  },
  {
    label: 'Поворот + растяжение',
    note: 'Q 55° · P = diag(1.6, 0.9, 0.5)',
    matrix: [1.15, -0.3, 0.31, 0.98, 0.64, -0.17, -0.53, 0.55, 0.36],
  },
  { label: 'Отражение z', note: 'det = −1', matrix: [1, 0, 0, 0, 1, 0, 0, 0, -1] },
  { label: 'Проекция XY', note: 'rank 2 · det = 0', matrix: [1, 0, 0, 0, 1, 0, 0, 0, 0] },
  { label: 'Прямая X', note: 'rank 1', matrix: [1, 0, 0, 0, 0, 0, 0, 0, 0] },
  { label: 'Нулевая', note: 'rank 0 · точка', matrix: [0, 0, 0, 0, 0, 0, 0, 0, 0] },
];

const m3PresetsContainer = document.getElementById('m3-presets');
M3_PRESETS.forEach((p) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'preset-btn';
  btn.innerHTML = `<div>${p.label}</div><div class="tiny muted" style="font-weight:400;margin-top:2px">${p.note}</div>`;
  btn.addEventListener('click', () => {
    setMatrix3(p.matrix);
    mat3d.setState({ zoom: state.m3Zoom }, true);
  });
  m3PresetsContainer.appendChild(btn);
});

m3MorphSlider.addEventListener('input', () => {
  setMorph3(parseFloat(m3MorphSlider.value));
  state.isMorph3Playing = false;
  m3MorphPlay.classList.remove('playing');
  m3MorphPlay.textContent = '▶';
  mat3d.setState({ morphT: state.morph3T }, true);
  syncMatrix3UI();
});

m3MorphPlay.addEventListener('click', () => {
  state.isMorph3Playing = !state.isMorph3Playing;
  if (state.isMorph3Playing && state.morph3T >= 0.99) setMorph3(0);
  m3MorphPlay.classList.toggle('playing', state.isMorph3Playing);
  m3MorphPlay.textContent = state.isMorph3Playing ? '❚❚' : '▶';
});

m3SpinBtn.addEventListener('click', () => {
  state.m3AutoRotate = !state.m3AutoRotate;
  m3SpinBtn.classList.toggle('active', state.m3AutoRotate);
  mat3d.setState({ autoRotate: state.m3AutoRotate });
});

m3SphereChk.addEventListener('change', () => {
  mat3d.setState({ showSphere: m3SphereChk.checked }, true);
});
m3CubeChk.addEventListener('change', () => {
  mat3d.setState({ showCube: m3CubeChk.checked }, true);
});
m3SvdChk.addEventListener('change', () => {
  mat3d.setState({ showSvd: m3SvdChk.checked }, true);
});
m3ProbeChk.addEventListener('change', () => {
  mat3d.setState({ showProbe: m3ProbeChk.checked }, true);
  updateM3ProbeHud();
});

m3DecompChk.addEventListener('change', () => {
  state.showDecomp3 = m3DecompChk.checked;
  mat3d.setState({ showDecomp: state.showDecomp3 }, true);
  updateDecomp3UI();
  if (state.showDecomp3) requestAnimationFrame(() => revealDecompCard(m3DecompCard));
});

m3DecompBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    state.decomp3Mode = btn.dataset.m3dmode;
    mat3d.setState({ decompMode: state.decomp3Mode }, true);
    updateDecomp3UI();
  });
});

m3DecompSlider.addEventListener('input', () => {
  state.decomp3T = parseFloat(m3DecompSlider.value);
  mat3d.setState({ decompT: state.decomp3T }, true);
  updateDecomp3UI();
});

m3CamBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    m3CamBtns.forEach((b) => b.classList.toggle('active', b === btn));
    mat3d.setView(btn.dataset.m3view);
  });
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

  if (state.isMorph3Playing) {
    state.morph3T += dt * 0.5;
    if (state.morph3T >= 1) {
      state.morph3T = 1;
      state.isMorph3Playing = false;
      m3MorphPlay.classList.remove('playing');
      m3MorphPlay.textContent = '▶';
    }
    m3MorphSlider.value = state.morph3T.toFixed(2);
    m3MorphVal.textContent = `${Math.round(state.morph3T * 100)}%`;
    mat3d.setState({ morphT: state.morph3T }, true);
    syncMatrix3UI();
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
  if (state.lens === 'gauss' || state.lens === 'matrix3') return;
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

  if (state.lens !== 'gauss' && state.lens !== 'matrix3') {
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
  if (state.lens !== 'gauss' && state.lens !== 'matrix3') {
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
  updateDecomp2UI();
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
mat3d.setState(
  { matrix: state.matrix3, morphT: state.morph3T, zoom: state.m3Zoom },
  true
);
syncMatrix3UI();
