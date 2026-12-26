/* Мосты: как напряжение распределяется по конструкции.
   Types 2–5 — плоские фермы: силы в стержнях считаются методом жёсткости
   (реальная линейная система K·u = f), а не рисуются «на глаз». */

export const KIND = {
  chord:    { A: 0.9,  ea: 210000, ru: 'пояс палубы' },
  bottom:   { A: 0.9,  ea: 210000, ru: 'нижний пояс' },
  diag:     { A: 0.38, ea: 90000,  ru: 'раскос' },
  vertical: { A: 0.34, ea: 80000,  ru: 'стойка', fem: true },
  arch:     { A: 1.35, ea: 280000, ru: 'арка', fem: true },
  spandrel: { A: 0.45, ea: 100000, ru: 'стойка над аркой', fem: true },
  cable:    { A: 0.55, ea: 150000, ru: 'несущий кабель' },
  hanger:   { A: 0.20, ea: 55000,  ru: 'подвеска', fem: true },
  stay:     { A: 0.60, ea: 170000, ru: 'вант' },
  tower:    { A: 1.15, ea: 240000, ru: 'пилон' },
  tie:      { A: 0.15, ea: 35000,  ru: 'вант' },
};

const SPAN = 20;           // пролёт между опорами, м
const XS = [];             // узлы палубы: -10..10 шаг 2
for (let x = -10; x <= 10; x += 2) XS.push(x);

class Builder {
  constructor() { this.nodes = []; this.members = []; this.labels = []; }
  node(x, y, o = {}) {
    this.nodes.push({ x, y, fixX: !!o.fixX, fixY: !!o.fixY, deck: !!o.deck, role: o.role || '' });
    return this.nodes.length - 1;
  }
  member(a, b, kind) {
    if (a === b) return -1;
    this.members.push({ a, b, kind });
    return this.members.length - 1;
  }
  label(x, y, text, dx = 0, dy = 0) { this.labels.push({ x, y, text, dx, dy }); }
}

/* Палуба-ферма: верхний (deck) и нижний пояса + раскосы. */
function deckTruss(b, depth, fixEnds) {
  const end = (x) => fixEnds && Math.abs(x) === 10;
  const deck = XS.map((x) => b.node(x, 0, { deck: true, role: 'deck', fixX: end(x), fixY: end(x) }));
  const bot = XS.map((x) => b.node(x, -depth, { role: 'bottom', fixX: end(x), fixY: end(x) }));
  for (let i = 0; i < XS.length - 1; i++) {
    b.member(deck[i], deck[i + 1], 'chord');
    b.member(bot[i], bot[i + 1], 'bottom');
  }
  for (let i = 0; i < XS.length; i++) b.member(deck[i], bot[i], 'vertical');
  for (let i = 0; i < XS.length - 1; i++) {
    b.member(bot[i], deck[i + 1], 'diag');
    b.member(deck[i], bot[i + 1], 'diag');
  }
  return { deck, bot };
}

function archRib(b, withLabels, rise = 3.0, base = -4.6) {
  const rib = XS.map((x) => {
    const y = base + rise * (1 - (x / 10) ** 2);
    const end = Math.abs(x) === 10;
    return b.node(x, y, { role: 'archFoot', fixX: end, fixY: end });
  });
  for (let i = 0; i < rib.length - 1; i++) b.member(rib[i], rib[i + 1], 'arch');
  if (withLabels) b.label(0, -1.6, 'арка работает на сжатие', 0, 14);
  return rib;
}

/* Концевые раскосы: связывают концы палубы с аркой по диагонали —
   без них палуба на вертикальных стойках может качаться вбок целиком. */
function archEndBraces(b, deck, bot, rib) {
  const n = XS.length;
  for (const s of [0, 1]) {
    const endD = s === 0 ? deck[0] : deck[n - 1];
    const endB = s === 0 ? bot[0] : bot[n - 1];
    const near = s === 0 ? 1 : n - 2;
    b.member(endD, rib[near], 'diag');
    b.member(endB, rib[near], 'diag');
  }
}

function buildArch() {
  const b = new Builder();
  const { deck, bot } = deckTruss(b, 0.9, false);
  const rib = archRib(b, true);
  for (let i = 0; i < XS.length; i++) b.member(rib[i], bot[i], 'spandrel');
  archEndBraces(b, deck, bot, rib);
  b.label(-10, 0, 'опоры-крепления арки', -6, -14);
  return b;
}

/* Решётчатый пилон: две стойки + ригеля + раскосы (иначе узлы на одной
   прямой — механизм с нулевой поперечной жёсткостью). */
function towerAt(b, x, topY, labelText, extraYs = []) {
  const ys = [...new Set([-3.2, -1.1, 0, 2, 4, topY, ...extraYs])].sort((p, q) => p - q);
  const W = 0.45;
  const L = [], R = [];
  ys.forEach((y, i) => {
    const fixed = i === 0;
    L.push(b.node(x - W, y, { role: 'tower', fixX: fixed, fixY: fixed }));
    R.push(b.node(x + W, y, { role: 'tower', fixX: fixed, fixY: fixed }));
  });
  for (let i = 0; i < ys.length - 1; i++) {
    b.member(L[i], L[i + 1], 'tower');
    b.member(R[i], R[i + 1], 'tower');
    b.member(L[i], R[i + 1], 'diag');
    b.member(R[i], L[i + 1], 'diag');
  }
  b.member(L[L.length - 1], R[R.length - 1], 'tower');
  const top = b.node(x, topY, { role: 'towerTop' });
  b.member(L[L.length - 1], top, 'tower');
  b.member(R[R.length - 1], top, 'tower');
  // вершина — треугольник с уровнем ниже, иначе её вертикальный DOF свободен
  b.member(top, L[L.length - 2], 'tower');
  b.member(top, R[R.length - 2], 'tower');
  if (labelText) b.label(x, topY, labelText, 0, -12);
  return {
    top, baseL: L[0], baseR: R[0], L, R, ys,
    legAt: (y, side) => (side < 0 ? L : R)[ys.indexOf(y)],
  };
}

function buildSuspension(hybrid) {
  const b = new Builder();
  const { deck, bot } = deckTruss(b, hybrid ? 1.7 : 1.15, !hybrid);
  const rib = hybrid ? archRib(b, false, 2.5, -4.45) : null;
  if (hybrid) {
    for (let i = 0; i < XS.length; i++) {
      b.member(rib[i], bot[i], 'spandrel');
      b.member(rib[i], deck[i], 'spandrel');
    }
    archEndBraces(b, deck, bot, rib);
  }

  const towers = [-5, 5].map((x) => towerAt(b, x, 6, ''));
  // Пилоны опираются только на основание (fixed base): палуба к ним напрямую
  // не привязана — иначе распорка у основания подменяла бы работу кабеля.

  // кабель: якоря (±11) → пилоны (±5,6) → провисание в середине.
  // Внешние ветви прямые, поэтому без промежуточных узлов: нулевые подвески
  // на прямом канате только создавали бы ложные механизмы.
  const cableY = (x) => {
    const ax = Math.abs(x);
    if (ax <= 5) return 6 - 2 * (1 - (x / 5) ** 2);
    return 6 + (0.8 - 6) * ((ax - 5) / 6);
  };
  const cx = [-11, -5, -4, -2, 0, 2, 4, 5, 11];
  const cnode = new Map();
  for (const x of cx) {
    if (Math.abs(x) === 5) {
      const t = x < 0 ? towers[0] : towers[1];
      cnode.set(x, t.top);
    } else if (Math.abs(x) === 11) {
      cnode.set(x, b.node(x, cableY(x), { role: 'anchor', fixX: true, fixY: true }));
    } else {
      cnode.set(x, b.node(x, cableY(x), { role: 'cable' }));
    }
  }
  for (let i = 0; i < cx.length - 1; i++) b.member(cnode.get(cx[i]), cnode.get(cx[i + 1]), 'cable');
  // подвески: кабель → палуба (только в средней части пролёта)
  for (const x of [-4, -2, 0, 2, 4]) b.member(cnode.get(x), deck[XS.indexOf(x)], 'hanger');
  b.label(0, 4, 'главный кабель растянут', 0, -20);
  b.label(-4, 3.2, 'подвески', -40, 14);
  b.label(-11, 0.8, 'анкер', -10, -16);
  if (hybrid) b.label(0, -1.6, 'арка под весом сжата', 0, 20);
  return b;
}

function buildStayed() {
  const b = new Builder();
  const { deck, bot } = deckTruss(b, 1.7, true);
  // высокий пилон по центру; ванты идут к палубе веером, опираясь на стойки
  const stayTargets = [2, 4, 6, 8, 10];
  const srcY = (d) => 8 - (10 - d) * 0.6; // дальняя палуба крепится выше
  const pylon = towerAt(b, 0, 8, '', stayTargets.map(srcY));
  for (const d of stayTargets) {
    b.member(pylon.legAt(srcY(d), 1), deck[XS.indexOf(d)], 'stay');
    b.member(pylon.legAt(srcY(d), -1), deck[XS.indexOf(-d)], 'stay');
  }
  b.label(0, 8, 'высокий пилон', 0, -14);
  b.label(6, 3.4, 'ванты держат палубу напрямую', 34, -10);
  b.label(0, -1.2, 'пилон под нагрузкой', -66, 12);
  return b;
}

function buildHybrid() {
  const b = buildSuspension(true);
  // веер вант от вершин пилонов к палубе — третий путь нагрузки
  const deck = b.nodes.map((n, i) => (n.deck ? i : -1)).filter((i) => i >= 0);
  const tops = b.nodes.map((n, i) => (n.role === 'towerTop' && Math.abs(n.x) === 5 ? i : -1)).filter((i) => i >= 0);
  const towerTopFor = (x) => tops.find((i) => Math.sign(b.nodes[i].x) === Math.sign(x));
  for (const d of [-8, -6, -4, -2, 2, 4, 6, 8]) {
    const src = towerTopFor(d);
    const t = deck.find((i) => b.nodes[i].x === d);
    if (src !== undefined && t !== undefined) b.member(src, t, 'tie');
  }
  b.label(6, 4.2, 'ванты', 30, -12);
  return b;
}

export const TYPES = [
  {
    id: 'beam', num: '01', name: 'Балка на двух опорах', short: 'Балка',
    tagline: 'Самый простой мост: одна балка на двух опорах.',
    idea: 'Балка — один элемент, работающий на изгиб. Под грузом её верх сжимается, низ растягивается, а пролёт прогибается. Нагрузка уходит на две опоры, но внутри балки нет запасного пути.',
    steps: ['Груз давит на балку', 'Верх балки сжимается, низ растягивается, пролёт прогибается', 'Усилия доходят до двух опор — всё через один изгибаемый элемент'],
    weak: 'Середина пролёта — трещина в растянутой зоне быстро ведёт к разрушению.',
    choice: 'Короткие переходы, малые пролёты и временные мосты. Просто и дёшево, но чем длиннее пролёт, тем выше напряжения в середине.',
  },
  {
    id: 'arch', num: '02', name: 'Арочный мост', short: 'Арка',
    tagline: 'Дуга, которая принимает вес в сжатие и упирается в берега.',
    idea: 'Палуба через стойки опирается на арку. Под весом арка работает на сжатие и распирает берега — как свод в соборе. Камень хорошо держит именно сжатие, поэтому арка — древнейший способ перекрыть пролёт.',
    steps: ['Груз с палубы уходит в стойки над аркой', 'Стойки давят на дугу арки', 'Арка сжимается и упирается в береговые опоры: вниз и в стороны (распор)'],
    weak: 'Горизонтальный распор должны выдержать берега и устои. Чем положе арка, тем он больше, поэтому пролёт ограничен.',
    choice: 'Каменные и бетонные мосты в долинах с прочными берегами: арка отлично работает на сжатие, если есть куда упираться.',
  },
  {
    id: 'suspension', num: '03', name: 'Висячий мост', short: 'Висячий',
    tagline: 'Палуба висит на провисающем кабеле между пилонами.',
    idea: 'Главный кабель провисает дугой и работает на растяжение. Подвески передают ему вес палубы, а кабель уводит нагрузку на пилоны и анкеры. Сталь хорошо работает на растяжение, поэтому пролёт можно сделать длиннее — плата за это гибкость и чувствительность к ветру.',
    steps: ['Груз с палубы передаётся на подвески', 'Подвески тянут вниз главный кабель', 'Кабель натягивается и передаёт нагрузку на пилоны и анкеры: пилоны сжимаются, анкеры держат горизонтальную составляющую'],
    weak: 'Гибкая палуба чувствительна к ветру и кручению; обрыв несущего кабеля или потеря анкера грозит обрушением.',
    choice: 'Очень длинные пролёты над водой, где нельзя поставить много опор: стальной кабель лёгкий и держит растяжение на большой длине.',
  },
  {
    id: 'stayed', num: '04', name: 'Вантовый мост', short: 'Вантовый',
    tagline: 'Прямые ванты идут от палубы к высокому пилону.',
    idea: 'Здесь нет длинного провисающего кабеля: палуба подвешена на прямых вантах к пилону. В этой модели пилон один и стоит в центре; в реальных мостах пилонов обычно два или больше. Короткие прямые ванты жёстче длинной дуги — палуба прогибается меньше, но вся нагрузка сходится к пилону и его основанию.',
    steps: ['Груз на палубе натягивает ближайшие ванты', 'Ванты передают усилие на пилон наклонными прямыми', 'Пилон сжимается и передаёт нагрузку в основание; ферма палубы распределяет её между вантами'],
    weak: 'Нагрузка сходится к пилонам и их основаниям; повреждение пилона или нескольких соседних вант опасно.',
    choice: 'Пролёты средней и большой длины, когда важна жёсткая палуба и удобно опереться на пилоны: ванты короткие и жёсткие.',
  },
  {
    id: 'hybrid', num: '05', name: 'Комбинированный мост', short: 'Комбинированный',
    tagline: 'Арка, кабель и ванты работают параллельно. В модели — самый большой запас.',
    idea: 'Здесь нагрузку несут сразу три системы: арка снизу, кабель с подвесками и ванты с пилонов; есть и ферма палубы. При отказе одного элемента часть его нагрузки перераспределяется на соседние. В модели такая комбинация даёт наибольший запас, но в реальности её выбирают под конкретные условия, а не «на всякий случай»: она сложнее, дороже и требует тщательного расчёта.',
    steps: ['Груз с палубы делится между аркой, кабелем и вантами', 'Каждая система забирает долю нагрузки по своей жёсткости', 'При отказе одного элемента часть нагрузки переходит на соседние — мост остаётся несущим, хотя запас падает'],
    weak: 'Сложность и цена: больше элементов, дороже строительство и обслуживание. Зато отказ одного элемента реже ведёт к катастрофе.',
    choice: 'Ответственные и длинные переправы, где нужен запас путей и важно пережить локальное повреждение. Это инженерный компромисс, а не универсальный рецепт.',
  },
];
const MODEL_CACHE = new Map();
export function buildModel(typeId) {
  if (MODEL_CACHE.has(typeId)) return MODEL_CACHE.get(typeId);
  let model = null;
  switch (typeId) {
    case 'arch': model = buildArch(); break;
    case 'suspension': model = buildSuspension(false); break;
    case 'stayed': model = buildStayed(); break;
    case 'hybrid': model = buildHybrid(); break;
    default: model = null; // beam — особая модель
  }
  if (model) MODEL_CACHE.set(typeId, model);
  return model;
}

/* ---------------- Решатель фермы: K·u = f ---------------- */
export function solveTruss(model, loads, broken = -1, active = null) {
  const n = model.nodes.length;
  const N = 2 * n;
  const K = Array.from({ length: N }, () => new Float64Array(N));
  const F = new Float64Array(N);
  for (const [node, [fx, fy]] of loads) { F[2 * node] += fx; F[2 * node + 1] += fy; }
  const validBroken = broken >= 0 && broken < model.members.length ? broken : -1;

  // Выключенные по знаку элементы (провисший трос, раскрывшаяся арка) не
  // удаляем из матрицы совсем: малая остаточная жёсткость не даёт узлам
  // стать механизмом. В усилиях такие элементы не учитываются.
  const SLACK_K = 1e-4;
  model.members.forEach((m, mi) => {
    if (mi === validBroken) return;
    const factor = !active || active.has(mi) ? 1 : SLACK_K;
    const a = model.nodes[m.a], b = model.nodes[m.b];
    const dx = b.x - a.x, dy = b.y - a.y;
    const L = Math.hypot(dx, dy) || 1e-9;
    const c = dx / L, s = dy / L;
    const k = (factor * KIND[m.kind].ea) / L;
    const ke = [
      [c * c, c * s, -c * c, -c * s],
      [c * s, s * s, -c * s, -s * s],
      [-c * c, -c * s, c * c, c * s],
      [-c * s, -s * s, c * s, s * s],
    ].map((row) => row.map((v) => v * k));
    const idx = [2 * m.a, 2 * m.a + 1, 2 * m.b, 2 * m.b + 1];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) K[idx[i]][idx[j]] += ke[i][j];
  });

  const fixed = new Set();
  model.nodes.forEach((nd, i) => {
    if (nd.fixX) fixed.add(2 * i);
    if (nd.fixY) fixed.add(2 * i + 1);
  });
  const free = [];
  for (let i = 0; i < N; i++) if (!fixed.has(i)) free.push(i);
  const nf = free.length;
  const A = free.map((r) => free.map((c) => K[r][c]));
  const rhs = free.map((r) => F[r]);
  const diagScale = Math.max(...free.map((r, ii) => Math.abs(A[ii][ii])), 1);

  // Гаусс с частичным выбором главного элемента
  for (let col = 0; col < nf; col++) {
    let piv = col, best = Math.abs(A[col][col]);
    for (let r = col + 1; r < nf; r++) if (Math.abs(A[r][col]) > best) { best = Math.abs(A[r][col]); piv = r; }
    if (best < 1e-9 * diagScale) return { ok: false };
    if (piv !== col) {
      [A[piv], A[col]] = [A[col], A[piv]];
      [rhs[piv], rhs[col]] = [rhs[col], rhs[piv]];
    }
    for (let r = col + 1; r < nf; r++) {
      const f = A[r][col] / A[col][col];
      if (!f) continue;
      for (let c2 = col; c2 < nf; c2++) A[r][c2] -= f * A[col][c2];
      rhs[r] -= f * rhs[col];
    }
  }
  const sol = new Float64Array(nf);
  for (let i = nf - 1; i >= 0; i--) {
    let s = rhs[i];
    for (let j = i + 1; j < nf; j++) s -= A[i][j] * sol[j];
    if (!Number.isFinite(s) || Math.abs(A[i][i]) < 1e-12) return { ok: false };
    sol[i] = s / A[i][i];
    if (!Number.isFinite(sol[i])) return { ok: false };
  }
  const u = new Float64Array(N);
  free.forEach((dof, i) => { u[dof] = sol[i]; });

  // проверка невязки: K·u должно совпасть с F на свободных DOF
  let maxRes = 0, forceScale = 1;
  for (const r of free) {
    let s = -F[r];
    for (const c of free) s += K[r][c] * u[c];
    maxRes = Math.max(maxRes, Math.abs(s));
    forceScale = Math.max(forceScale, Math.abs(F[r]));
  }
  if (!(maxRes <= 1e-4 * forceScale)) return { ok: false };

  const forces = model.members.map((m, mi) => {
    if (mi === validBroken) return 0;
    const a = model.nodes[m.a], b = model.nodes[m.b];
    const dx = b.x - a.x, dy = b.y - a.y;
    const L = Math.hypot(dx, dy) || 1e-9;
    const elong = ((u[2 * m.b] - u[2 * m.a]) * dx + (u[2 * m.b + 1] - u[2 * m.a + 1]) * dy) / L;
    const f = (KIND[m.kind].ea / L) * elong; // >0 растяжение, <0 сжатие
    return Number.isFinite(f) ? f : 0;
  });
  return { ok: true, u, forces };
}

/* Кратчайшее расстояние по графу (Дейкстра) — «путь силы». */
export function graphDistances(model, sources, broken = -1, active = null) {
  const n = model.nodes.length;
  const adj = Array.from({ length: n }, () => []);
  model.members.forEach((m, mi) => {
    if (mi === broken || (active && !active.has(mi))) return;
    const a = model.nodes[m.a], b = model.nodes[m.b];
    const w = Math.hypot(b.x - a.x, b.y - a.y);
    adj[m.a].push([m.b, w]); adj[m.b].push([m.a, w]);
  });
  const dist = new Array(n).fill(Infinity);
  const pq = [];
  for (const s of sources) { dist[s] = 0; pq.push([0, s]); }
  while (pq.length) {
    let bi = 0;
    for (let i = 1; i < pq.length; i++) if (pq[i][0] < pq[bi][0]) bi = i;
    const [d, v] = pq.splice(bi, 1)[0];
    if (d > dist[v]) continue;
    for (const [to, w] of adj[v]) if (dist[v] + w < dist[to]) { dist[to] = dist[v] + w; pq.push([dist[to], to]); }
  }
  return { dist, adj };
}

/* ---------------- Балка: аналитический изгиб ---------------- */
function beamMoment(x, a, P) {
  // x от левого конца (0..20), груз P на расстоянии a
  const ra = (P * (SPAN - a)) / SPAN;
  return x <= a ? ra * x : ra * x - P * (x - a);
}
/* Прогиб шарнирно опёртой балки под силой P на расстоянии a от левой опоры.
   x — координата от левой опоры (0..L). Возвращает прогиб вниз, м. */
function beamDeflection(x, a, P, EI = 220000) {
  const b = SPAN - a;
  if (x <= a) return (P * b * x / (6 * SPAN * EI)) * (SPAN * SPAN - b * b - x * x);
  const xr = SPAN - x;
  return (P * a * xr / (6 * SPAN * EI)) * (SPAN * SPAN - a * a - xr * xr);
}

/* Ветровая нагрузка на палубу 20×2 м: q = 0.5·ρ·v²·Cd·A, кН. */
function windLoad(windKmh) {
  const wind = Math.max(0, windKmh);
  const v = wind / 3.6;
  return 0.5 * 1.225 * v * v * 1.2 * 40 / 1000;
}

/* Момент сопротивления сечения балки, м³: приводит момент к напряжению, кПа. */
const BEAM_W = 0.87;
/* Постоянный изгибный момент при ветре (палуба как балка), кН·м. */
const windBeamMoment = (q) => (q * SPAN) / 8;

const clampNum = (v, a, b) => Math.min(b, Math.max(a, v));

/* ---------------- Анализ одной конструкции ---------------- */
export function analyze(typeId, massT, truckX, windKmh = 0, broken = -1, cracked = false) {
  const mass = Math.max(0, Number.isFinite(massT) ? massT : 0);
  const xPos = clampNum(Number.isFinite(truckX) ? truckX : 0, -10, 10);
  const wind = Math.max(0, Number.isFinite(windKmh) ? windKmh : 0);
  const P = mass * 9.81; // кН
  const a = Math.min(SPAN - 0.01, Math.max(0.01, xPos + 10));
  const q = windLoad(wind); // кН на весь пролёт

  if (typeId === 'beam') {
    const EI = cracked ? 220000 * 0.45 : 220000;
    let maxM = 0, maxD = 0;
    for (let k = 0; k <= 200; k++) {
      const x = (SPAN * k) / 200;
      maxM = Math.max(maxM, Math.abs(beamMoment(x, a, P)));
      maxD = Math.max(maxD, beamDeflection(x, a, P, EI));
    }
    maxM = Math.max(maxM, Math.abs(beamMoment(a, a, P)));
    const stress = (maxM + windBeamMoment(q)) / BEAM_W * (cracked ? 2.4 : 1);
    return {
      ok: true, beam: true, cracked: !!cracked, model: null,
      forces: [], stresses: [], maxStress: stress, hot: null, active: new Set(),
      deflection: maxD,
      pathLen: Math.max(0, 10 - Math.abs(xPos)),
      loadNodePos: xPos, a, P, maxM, windQ: q,
      score: safetyScore(stress, maxD),
      membersCount: 1,
      momentAt: (x) => beamMoment(x + 10, a, P),
      deflAt: (x) => beamDeflection(x + 10, a, P, EI),
    };
  }

  const model = buildModel(typeId);
  if (!model) return { ok: false, maxStress: Infinity, score: 0, deflection: Infinity, forces: [], stresses: [], pathLen: Infinity, hot: -1, active: new Set() };
  const loads = new Map();
  const deckIdx = model.nodes.map((nd, i) => (nd.deck ? i : -1)).filter((i) => i >= 0);
  // груз распределяется на два соседних узла палубы
  const xs = deckIdx.map((i) => model.nodes[i].x);
  let j = 0;
  while (j < xs.length - 2 && xs[j + 1] < xPos) j++;
  const t = Math.min(1, Math.max(0, (xPos - xs[j]) / (xs[j + 1] - xs[j])));
  const addLoad = (node, fx, fy) => {
    const cur = loads.get(node) || [0, 0];
    cur[0] += fx; cur[1] += fy; loads.set(node, cur);
  };
  addLoad(deckIdx[j], 0, -P * (1 - t));
  addLoad(deckIdx[j + 1], 0, -P * t);
  if (q > 0) {
    const perNode = q / deckIdx.length;
    for (const i of deckIdx) addLoad(i, perNode, 0);
  }

  const validBroken = broken >= 0 && broken < model.members.length ? broken : -1;
  const active = new Set(model.members.map((_, i) => i));
  if (validBroken >= 0) active.delete(validBroken);
  const tensionOnly = new Set(), compressionOnly = new Set();
  for (let mi = 0; mi < model.members.length; mi++) {
    if (mi === validBroken) continue;
    const kind = model.members[mi].kind;
    if (kind === 'cable' || kind === 'hanger' || kind === 'stay') tensionOnly.add(mi);
    else if (kind === 'arch') compressionOnly.add(mi);
  }

  // Активный набор: тросы не держат сжатия, каменная арка — растяжения.
  // Решаем, выключаем/включаем элементы по знаку пробного усилия.
  const SIGN_TOL = 0.05; // кН
  let res = null;
  for (let iter = 0; iter < 30; iter++) {
    res = solveTruss(model, loads, validBroken, active);
    if (!res.ok) break;
    let changed = false;
    for (let mi = 0; mi < model.members.length; mi++) {
      if (mi === validBroken) continue;
      const f = res.forces[mi];
      const on = active.has(mi);
      if (tensionOnly.has(mi)) {
        if (on && f < -SIGN_TOL) { active.delete(mi); changed = true; }
        else if (!on && f > SIGN_TOL) { active.add(mi); changed = true; }
      } else if (compressionOnly.has(mi)) {
        if (on && f > SIGN_TOL) { active.delete(mi); changed = true; }
        else if (!on && f < -SIGN_TOL) { active.add(mi); changed = true; }
      }
    }
    if (!changed) break;
  }
  if (!res || !res.ok) {
    return {
      ok: false, beam: false, model, active,
      maxStress: Infinity, score: 0, deflection: Infinity,
      forces: [], stresses: [], pathLen: Infinity, hot: -1,
      loadNodePos: xPos, P, windQ: q,
    };
  }

  const stresses = model.members.map((m, mi) => (active.has(mi) ? Math.abs(res.forces[mi]) / KIND[m.kind].A : 0));
  let hot = -1, maxStress = 0;
  stresses.forEach((s, i) => { if (active.has(i) && s > maxStress) { maxStress = s; hot = i; } });

  let deflection = 0;
  for (const i of deckIdx) deflection = Math.max(deflection, Math.abs(res.u[2 * i + 1]));

  const supportNodes = model.nodes.map((nd, i) => (nd.fixX || nd.fixY ? i : -1)).filter((i) => i >= 0);
  const loadNode = t < 0.5 ? deckIdx[j] : deckIdx[j + 1];
  const { dist } = graphDistances(model, supportNodes, validBroken, active);
  const pathLen = !Number.isFinite(dist[loadNode]) ? 99 : dist[loadNode];

  return {
    ok: true, beam: false, model, u: res.u, forces: res.forces, stresses, active,
    maxStress, hot, deflection, pathLen,
    loadNode, loadNodePos: xPos, P, windQ: q,
    score: safetyScore(maxStress, deflection),
    membersCount: active.size,
    broken: validBroken,
  };
}

export function safetyScore(stress, deflectionM) {
  // общая шкала: стресс-индекс и прогиб гасят оценку
  const s = 100 / (1 + Math.pow(Math.max(0, stress) / 650, 1.25));
  const d = 100 / (1 + Math.max(0, deflectionM) / 0.55);
  return Math.round(Math.min(s * 0.75 + d * 0.25, 99));
}

export function compareAll(massT, windKmh = 0) {
  return TYPES.map((t) => {
    const r = analyze(t.id, massT, 0, windKmh);
    return { id: t.id, name: t.short, score: r.ok ? r.score : 0, maxStress: r.maxStress, deflection: r.deflection };
  });
}

/* ============================ UI ============================ */

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const isDark = () => typeof document !== 'undefined' && document.body?.dataset?.theme === 'dark';

function palette() {
  return isDark()
    ? { good: '#34d399', mid: '#fbbf24', bad: '#fb7185', sky: '#38bdf8', comp: '#7dd3fc', tens: '#fb923c', steel: '#718096' }
    : { good: '#059669', mid: '#d97706', bad: '#e11d48', sky: '#0ea5e9', comp: '#2f6fed', tens: '#e2480c', steel: '#66788c' };
}
function hexRgb(hex) {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function mixColor(hexA, hexB, t) {
  const a = hexRgb(hexA), b = hexRgb(hexB);
  const k = clamp(t, 0, 1);
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(',')})`;
}
function hslColor(h, s, l) {
  h = ((h % 360) + 360) % 360;
  s = clamp(s, 0, 100) / 100;
  l = clamp(l, 0, 100) / 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const rgb = [f(0), f(8), f(4)].map((v) => Math.round(v * 255));
  return `rgb(${rgb.join(',')})`;
}
/* Цвет по оценке 0..100: малиновый → янтарь → изумруд (через яркий лайм,
   без «оливкового» перехода в RGB). Учитывает тему. */
function scoreColor(score) {
  const sc = clamp(score, 0, 100);
  const dark = isDark();
  if (sc <= 45) return hslColor(350 + (sc / 45) * 32, 84, dark ? 64 : 48);
  if (sc <= 65) return hslColor(22 + ((sc - 45) / 20) * 22, 88, dark ? 62 : 45);
  return hslColor(44 + ((sc - 65) / 35) * 108, 86, dark ? 58 : 38);
}
/* Цвет «хорошо/плохо» для доли (0 — хорошо, 1 — плохо). */
function ratioColor(r) {
  const v = clamp(r, 0, 1);
  const dark = isDark();
  if (v <= 0.5) return hslColor(152 - v * 2 * 110, 84, dark ? 58 : 36);
  return hslColor(42 - (v - 0.5) * 2 * 34, 88, dark ? 62 : 45);
}

const KIND_COLOR = {
  chord: '#55677c', bottom: '#55677c', diag: '#76879b', vertical: '#76879b',
  arch: '#8d9db2', spandrel: '#76879b', cable: '#2e3d4e', hanger: '#5d7189',
  stay: '#46586c', tie: '#5d7189', tower: '#93a5ba',
};
const KIND_COLOR_DARK = {
  chord: '#93a6bc', bottom: '#93a6bc', diag: '#a9b8c9', vertical: '#a9b8c9',
  arch: '#c3cedb', spandrel: '#a9b8c9', cable: '#d7e2ee', hanger: '#b6c5d6',
  stay: '#c5d2e0', tie: '#b6c5d6', tower: '#b9c7d8',
};
const kindColor = (kind) => (isDark() ? KIND_COLOR_DARK : KIND_COLOR)[kind] || '#76879b';
const KIND_W = {
  chord: 5, bottom: 5, diag: 2.8, vertical: 2.8, arch: 7.5, spandrel: 3.2,
  cable: 4.8, hanger: 2, stay: 2.6, tie: 2.2, tower: 5.5,
};
const FACT_PATHS = [
  '1 — единственный путь',
  'арка + ферма палубы',
  'кабель + подвески + пилоны',
  'веер вант + пилон',
  'арка + кабель + ванты + ферма',
];

function prepareSmooth(model) {
  if (!model || model._smoothAdj) return;
  const adj = Array.from({ length: model.nodes.length }, () => []);
  model.members.forEach((m, mi) => {
    if (m.kind === 'cable' || m.kind === 'arch') {
      adj[m.a].push({ mi, to: m.b, kind: m.kind });
      adj[m.b].push({ mi, to: m.a, kind: m.kind });
    }
  });
  model._smoothAdj = adj;
}

function initBridgeUI() {
  const canvas = $('scene');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let motionReduced = !!(motionQuery && motionQuery.matches);
  let ready = false;

  /* тема — как на остальных страницах сайта, с синхронизацией вкладок */
  const validTheme = (v) => (v === 'light' || v === 'dark' ? v : null);
  try {
    const saved = validTheme(localStorage.getItem('la_theme_v1'));
    if (saved) document.body.dataset.theme = saved;
  } catch (_) {}
  function refreshForTheme() {
    if (!ready) return;
    renderCompare();
    updatePanels();
  }
  $('theme-toggle').addEventListener('click', () => {
    const next = isDark() ? 'light' : 'dark';
    document.body.dataset.theme = next;
    try { localStorage.setItem('la_theme_v1', next); } catch (_) {}
    refreshForTheme();
  });
  window.addEventListener('storage', (e) => {
    if (e.key !== 'la_theme_v1') return;
    const v = validTheme(e.newValue);
    if (v && v !== document.body.dataset.theme) {
      document.body.dataset.theme = v;
      refreshForTheme();
    }
  });

  const state = {
    typeIdx: 0, mass: 30, truckX: 0, wind: 0,
    mode: 'stress', labels: false, playing: false, playDir: 1,
    broken: -1, cracked: false, trace: false, traceStart: 0,
  };

  let result = null;
  let stressScale = 500;
  let compareCache = compareAll(state.mass, 0);
  let smoothU = null;
  let exagg = 1;
  let particles = [];
  let beamPulses = [];
  let flowAdj = [];
  let distSupport = null;
  let distLoad = null;
  let spawnAcc = 0;
  let wheelDist = 0;
  let playAccum = 0;
  let renderedType = null;
  let stepEls = [];
  let lastTraceStep = -1;
  let lastNow = performance.now();

  function calcStressScale() {
    const pool = compareCache.filter((c) => c.id !== 'beam');
    stressScale = Math.max(260, ...pool.map((c) => c.maxStress || 0));
  }
  calcStressScale();

  /* ---------- лестница конструкций ---------- */
  const stepsEl = $('steps');
  TYPES.forEach((t, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'step-btn';
    btn.dataset.idx = String(i);
    btn.innerHTML = `<span class="step-num">${t.num}</span><span class="step-name">${t.short}</span><span class="step-score" data-score></span>`;
    btn.addEventListener('click', () => setType(i));
    stepsEl.appendChild(btn);
  });
  $('prev-type').addEventListener('click', () => setType(state.typeIdx - 1));
  $('next-type').addEventListener('click', () => setType(state.typeIdx + 1));

  function refreshStepScores() {
    stepsEl.querySelectorAll('.step-btn').forEach((btn, i) => {
      const active = i === state.typeIdx;
      btn.classList.toggle('active', active);
      if (active) btn.setAttribute('aria-current', 'step');
      else btn.removeAttribute('aria-current');
      const el = btn.querySelector('[data-score]');
      const c = compareCache[i];
      if (el && c) el.textContent = `${c.score}/100`;
    });
    $('prev-type').disabled = state.typeIdx === 0;
    $('next-type').disabled = state.typeIdx === TYPES.length - 1;
    compareEl.querySelectorAll('.cmp-row').forEach((row, i) => {
      const active = i === state.typeIdx;
      row.classList.toggle('active', active);
      row.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  /* ---------- сравнение всех пяти ---------- */
  const compareEl = $('compare');
  function renderCompare() {
    compareEl.innerHTML = '';
    const scale = document.createElement('div');
    scale.className = 'cmp-scale';
    scale.setAttribute('aria-hidden', 'true');
    scale.innerHTML = '<span></span><span class="cmp-axis"><i>0</i><i>50</i><i>100</i></span><span></span>';
    compareEl.appendChild(scale);
    compareCache.forEach((c, i) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'cmp-row' + (i === state.typeIdx ? ' active' : '');
      row.setAttribute('aria-pressed', i === state.typeIdx ? 'true' : 'false');
      row.innerHTML = `<span>${TYPES[i].name}</span><span class="cmp-track"><span class="cmp-fill" style="width:${clamp(c.score, 2, 100)}%;background:${scoreColor(c.score)}"></span></span><span class="cmp-val">${c.score}</span>`;
      row.addEventListener('click', () => setType(i));
      compareEl.appendChild(row);
    });
  }

  /* ---------- пересчёт ---------- */
  function recompute() {
    const t = TYPES[state.typeIdx];
    result = analyze(t.id, state.mass, state.truckX, state.wind, state.broken, state.cracked);
    if (!result || !result.ok || !result.model) {
      smoothU = null; flowAdj = []; distSupport = null; distLoad = null; exagg = 1;
      return;
    }
    const model = result.model;
    prepareSmooth(model);
    const n = model.nodes.length;
    if (!smoothU || smoothU.length !== 2 * n) {
      smoothU = new Float64Array(2 * n);
      if (result.u) smoothU.set(result.u);
    }
    const active = result.active;
    flowAdj = Array.from({ length: n }, () => []);
    model.members.forEach((m, mi) => {
      if (mi === state.broken || (active && !active.has(mi))) return;
      flowAdj[m.a].push({ to: m.b, member: mi });
      flowAdj[m.b].push({ to: m.a, member: mi });
    });
    const supports = model.nodes.map((nd, i) => (nd.fixX || nd.fixY ? i : -1)).filter((i) => i >= 0);
    distSupport = graphDistances(model, supports, state.broken, active).dist;
    distLoad = result.loadNode !== undefined
      ? graphDistances(model, [result.loadNode], state.broken, active).dist
      : null;
    let maxU = 0;
    if (result.u) for (let i = 0; i < result.u.length; i++) maxU = Math.max(maxU, Math.abs(result.u[i]));
    exagg = maxU > 1e-9 ? clamp(0.55 / maxU, 1, 260) : 1;
  }

  function hotText() {
    const t = TYPES[state.typeIdx];
    if (t.id === 'beam') return state.cracked ? 'балка под грузом · трещина в середине' : 'балка под грузом · изгиб';
    if (!result || !result.ok) return 'нет несущего пути';
    if (result.hot < 0) return 'нагрузки нет';
    const m = result.model.members[result.hot];
    const f = result.forces[result.hot];
    const info = KIND[m.kind];
    const word = f > 0 ? (info.fem ? 'растянута' : 'растянут') : (info.fem ? 'сжата' : 'сжат');
    return `${info.ru}: ${word}, ${Math.abs(Math.round(f))} кН`;
  }

  function placeText() {
    const x = state.truckX;
    if (x <= -6) return 'у левого берега';
    if (x >= 6) return 'у правого берега';
    if (Math.abs(x) < 0.3) return 'в середине пролёта';
    return x < 0 ? `левее середины на ${Math.abs(x).toFixed(1)} м` : `правее середины на ${x.toFixed(1)} м`;
  }

  function setRangeFill(el) {
    const min = Number(el.min), max = Number(el.max), val = Number(el.value);
    const p = max > min ? ((val - min) / (max - min)) * 100 : 0;
    el.style.setProperty('--p', `${clamp(p, 0, 100)}%`);
  }
  function syncRangeFills() {
    ['pos-range', 'mass-range', 'wind-range'].forEach((id) => setRangeFill($(id)));
  }

  function syncPlayUI() {
    $('play-btn').textContent = state.playing ? '⏸ Пауза' : '▶ Грузовик едет';
    $('play-btn').setAttribute('aria-pressed', state.playing ? 'true' : 'false');
  }

  function syncActions() {
    const t = TYPES[state.typeIdx];
    const breakBtn = $('break-btn'), restoreBtn = $('restore-btn');
    const brokenNow = state.broken >= 0 || state.cracked;
    const isBeam = t.id === 'beam';
    const canBreak = isBeam || (result && result.ok);
    breakBtn.textContent = isBeam
      ? (state.cracked ? 'Трещина в балке' : 'Дать трещину в балке')
      : (state.broken >= 0 ? 'Стержень сломан' : 'Сломать самый нагруженный стержень');
    restoreBtn.textContent = isBeam ? 'Заварить трещину' : 'Восстановить';
    breakBtn.disabled = brokenNow || state.mass <= 0 || !canBreak;
    restoreBtn.disabled = !brokenNow;
  }

  function updatePanels() {
    const t = TYPES[state.typeIdx];
    $('type-name').textContent = t.name;
    $('type-tagline').textContent = t.tagline;
    $('type-idea').textContent = t.idea;
    $('type-weak').textContent = 'Слабое место: ' + t.weak;
    $('type-choice').textContent = t.choice;

    const ol = $('path-steps');
    if (renderedType !== t.id) {
      ol.innerHTML = '';
      t.steps.forEach((s) => { const li = document.createElement('li'); li.textContent = s; ol.appendChild(li); });
      stepEls = Array.from(ol.children);
      renderedType = t.id;
      lastTraceStep = -1;
    }

    const ok = !!(result && result.ok);
    const score = ok ? result.score : 0;
    const num = $('score-num');
    num.textContent = ok ? String(score) : '0';
    num.className = 'score-num' + (score < 45 ? ' bad' : score < 65 ? ' mid' : '');

    const p = palette();
    if (ok) {
      const sr = clamp(result.maxStress / Math.max(stressScale, 1), 0, 1);
      const ms = $('m-stress');
      ms.style.width = `${clamp(sr * 100, 2, 100)}%`;
      ms.style.background = ratioColor(sr);
      $('m-stress-v').textContent = `${(result.maxStress / 1000).toFixed(2)} МПа`;

      const dr = clamp(result.deflection / 0.5, 0, 1);
      const md = $('m-defl');
      md.style.width = `${clamp(dr * 100, 2, 100)}%`;
      md.style.background = ratioColor(dr);
      $('m-defl-v').textContent = `${(result.deflection * 100).toFixed(1)} см`;

      const pr = result.pathLen >= 99 ? 1 : clamp(result.pathLen / 24, 0, 1);
      const mp = $('m-path');
      mp.style.width = `${clamp(pr * 100, 2, 100)}%`;
      mp.style.background = p.sky;
      $('m-path-v').textContent = result.pathLen >= 99 ? '—' : `${result.pathLen.toFixed(1)} м`;

      $('fact-hot').textContent = hotText();
      $('fact-members').textContent = t.id === 'beam'
        ? '1 балка'
        : String(result.membersCount) + (result.model && result.membersCount < result.model.members.length ? ` из ${result.model.members.length}` : '');
      $('fact-paths').textContent = FACT_PATHS[state.typeIdx];
      $('hot-label').textContent = state.mass > 0 ? `макс: ${hotText()}` : '';
      $('defl-label').textContent = `прогиб ≈ ${(result.deflection * 100).toFixed(1)} см`;
    } else {
      for (const [id, val] of [['m-stress', '—'], ['m-defl', '—'], ['m-path', '—']]) {
        $(id).style.width = '0%';
        $(id + '-v').textContent = val;
      }
      $('fact-hot').textContent = 'конструкция не держит нагрузку';
      $('fact-members').textContent = '—';
      $('fact-paths').textContent = '—';
      $('hot-label').textContent = '';
      $('defl-label').textContent = '';
    }

    canvas.setAttribute('aria-valuenow', state.truckX.toFixed(1));
    canvas.setAttribute('aria-valuetext', placeText());

    if (!state.playing) {
      const live = $('live-line');
      if (!ok) {
        live.textContent = 'Такая нагрузка разрушает конструкцию: уменьшите вес или ветер и верните повреждённый элемент.';
      } else if (state.mass <= 0) {
        live.textContent = 'Грузовик пустой — мост почти не нагружен. Добавьте вес ползунком.';
      } else {
        live.innerHTML = `Груз <strong>${state.mass} т</strong> стоит ${placeText()}. Сильнее всего работает: <strong>${hotText()}</strong>.`;
      }
    }

    syncRangeFills();
    syncActions();
    refreshStepScores();
  }

  function setType(i, opts = {}) {
    const next = clamp(i, 0, TYPES.length - 1);
    if (next === state.typeIdx && !opts.force) return;
    state.typeIdx = next;
    state.broken = -1; state.cracked = false; state.trace = false; state.traceStart = 0;
    state.playing = false; state.playDir = 1;
    syncPlayUI();
    $('trace-btn').textContent = 'Показать путь до опоры';
    $('trace-btn').setAttribute('aria-pressed', 'false');
    const note = $('action-note'); note.textContent = ''; note.className = 'action-note';
    particles = []; beamPulses = []; smoothU = null; spawnAcc = 0; lastTraceStep = -1;
    stepEls.forEach((li) => li.classList.remove('active'));
    recompute();
    updatePanels();
    if (!opts.noHash) {
      try { history.replaceState(null, '', `#${TYPES[state.typeIdx].id}`); } catch (_) {}
    }
  }

  function setTruckX(x) {
    state.truckX = Math.round(clamp(Number.isFinite(x) ? x : 0, -10, 10) * 10) / 10;
    $('pos-range').value = String(state.truckX);
    $('pos-out').textContent = `${state.truckX.toFixed(1)} м`;
    recompute();
    updatePanels();
  }

  function setPlaying(on) {
    if (state.playing === on) return;
    state.playing = on;
    playAccum = 0;
    syncPlayUI();
    if (on) {
      if (state.truckX >= 9.99) state.playDir = -1;
      else if (state.truckX <= -9.99) state.playDir = 1;
      $('live-line').textContent = 'Грузовик едет по мосту — следите, где ярче стержни.';
    } else {
      recompute();
      updatePanels();
    }
  }

  /* ---------- управление ---------- */
  $('pos-range').addEventListener('input', (e) => {
    if (state.playing) { state.playing = false; syncPlayUI(); }
    setTruckX(parseFloat(e.target.value));
  });
  $('mass-range').addEventListener('input', (e) => {
    state.mass = clamp(parseInt(e.target.value, 10) || 0, 0, 80);
    $('mass-out').textContent = `${state.mass} т`;
    compareCache = compareAll(state.mass, 0);
    calcStressScale();
    renderCompare();
    recompute();
    updatePanels();
  });
  $('wind-range').addEventListener('input', (e) => {
    state.wind = clamp(parseInt(e.target.value, 10) || 0, 0, 100);
    $('wind-out').textContent = `${state.wind} км/ч`;
    recompute();
    updatePanels();
  });
  $('play-btn').addEventListener('click', () => setPlaying(!state.playing));
  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.mode = btn.dataset.mode;
      document.querySelectorAll('.seg-btn').forEach((b) => {
        const on = b === btn;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    });
  });
  $('labels-toggle').addEventListener('change', (e) => { state.labels = !!e.target.checked; });
  $('trace-btn').addEventListener('click', () => {
    state.trace = !state.trace;
    state.traceStart = performance.now();
    lastTraceStep = -1;
    $('trace-btn').textContent = state.trace ? 'Скрыть путь силы' : 'Показать путь до опоры';
    $('trace-btn').setAttribute('aria-pressed', state.trace ? 'true' : 'false');
    if (!state.trace) stepEls.forEach((li) => li.classList.remove('active'));
  });

  $('break-btn').addEventListener('click', () => {
    const note = $('action-note');
    note.className = 'action-note';
    note.textContent = '';
    const t = TYPES[state.typeIdx];
    if (state.mass <= 0) {
      note.textContent = 'Сначала поставьте груз потяжелее — ломать нечего.';
      return;
    }
    if (t.id === 'beam') {
      if (state.cracked) return;
      const before = result && result.ok ? result.score : 0;
      state.cracked = true;
      recompute();
      updatePanels();
      const after = result && result.ok ? result.score : 0;
      note.classList.add(after < 55 ? 'bad' : 'good');
      note.textContent = `Трещина в середине балки: условная оценка ${before} → ${after}. Растянутый низ балки больше не держит, а перераспределять нагрузку некому. Именно поэтому длинные балки усиливают аркой, кабелем или фермой.`;
      return;
    }
    if (state.broken >= 0) return;
    if (!result || !result.ok || result.hot < 0) {
      note.textContent = 'Сначала поставьте груз потяжелее — ломать нечего.';
      return;
    }
    const before = result.score;
    const hotIdx = result.hot;
    const brokenKind = KIND[result.model.members[hotIdx].kind].ru;
    const trial = analyze(t.id, state.mass, state.truckX, state.wind, hotIdx, false);
    if (!trial.ok) {
      note.classList.add('bad');
      note.textContent = `Элемент «${brokenKind}» — единственный путь силы здесь: без него конструкция становится механизмом и складывается.`;
      return;
    }
    state.broken = hotIdx;
    recompute();
    updatePanels();
    const after = result && result.ok ? result.score : 0;
    const drop = Math.max(0, before - after);
    note.classList.add(after < 55 || drop > 12 ? 'bad' : 'good');
    note.textContent = `Сломан элемент «${brokenKind}»: условная оценка ${before} → ${after}. ` +
      (after >= 55 ? 'Соседи подхватили нагрузку — избыточность работает.' : 'Нагрузка перешла на соседей, запас упал.');
  });
  $('restore-btn').addEventListener('click', () => {
    if (state.broken < 0 && !state.cracked) return;
    state.broken = -1; state.cracked = false;
    const note = $('action-note'); note.textContent = ''; note.className = 'action-note';
    recompute();
    updatePanels();
  });

  /* ---------- canvas: размеры и проекция ---------- */
  let CW = 0, CH = 0;
  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    CW = canvas.clientWidth; CH = canvas.clientHeight;
    if (!CW || !CH) return;
    canvas.width = Math.round(CW * dpr);
    canvas.height = Math.round(CH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);

  function view() {
    const s = Math.min(CW / 28.5, CH / 16.2);
    return { s, ox: CW / 2, oy: CH * 0.54 };
  }
  const SX = (x, v) => v.ox + x * v.s;
  const SY = (y, v) => v.oy - y * v.s;

  function nodeScreen(i, v) {
    const nd = result.model.nodes[i];
    const ux = smoothU ? smoothU[2 * i] * exagg : 0;
    const uy = smoothU ? smoothU[2 * i + 1] * exagg : 0;
    return [SX(nd.x + ux, v), SY(nd.y + uy, v)];
  }
  function origScreen(i, v) {
    const nd = result.model.nodes[i];
    return [SX(nd.x, v), SY(nd.y, v)];
  }

  const stars = Array.from({ length: 48 }, (_, i) => ({
    x: ((i * 73 + 11) % 100) / 100,
    y: ((i * 37 + 5) % 48) / 100,
    r: i % 7 === 0 ? 1.6 : i % 3 === 0 ? 1.1 : 0.7,
    a: 0.3 + ((i * 17) % 55) / 100,
  }));

  function drawBackground(v, now) {
    const d = isDark();
    const t = motionReduced ? 0 : now;
    const sky = ctx.createLinearGradient(0, 0, 0, CH);
    if (d) { sky.addColorStop(0, '#081524'); sky.addColorStop(0.58, '#12263d'); sky.addColorStop(1, '#1d3852'); }
    else { sky.addColorStop(0, '#7ec4e8'); sky.addColorStop(0.58, '#c0e2f1'); sky.addColorStop(1, '#eef6ef'); }
    ctx.fillStyle = sky; ctx.fillRect(0, 0, CW, CH);

    if (d) {
      for (const s of stars) {
        const tw = motionReduced ? 1 : 0.72 + 0.28 * Math.sin(t / 1300 + s.x * 23);
        ctx.fillStyle = `rgba(226,238,255,${(s.a * tw).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(s.x * CW, s.y * CH * 0.9, s.r, 0, Math.PI * 2); ctx.fill();
      }
    }

    // солнце или луна
    const sunX = CW * 0.86, sunY = CH * 0.15;
    const glow = ctx.createRadialGradient(sunX, sunY, 2, sunX, sunY, d ? 80 : 92);
    if (d) {
      glow.addColorStop(0, 'rgba(226,238,255,0.55)'); glow.addColorStop(0.25, 'rgba(148,197,255,0.18)'); glow.addColorStop(1, 'rgba(148,197,255,0)');
    } else {
      glow.addColorStop(0, 'rgba(255,236,170,0.95)'); glow.addColorStop(0.25, 'rgba(255,220,120,0.45)'); glow.addColorStop(1, 'rgba(255,220,120,0)');
    }
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(sunX, sunY, d ? 80 : 92, 0, Math.PI * 2); ctx.fill();
    if (d) {
      ctx.fillStyle = '#e8eef7'; ctx.beginPath(); ctx.arc(sunX, sunY, 14, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(160,180,205,0.3)';
      ctx.beginPath(); ctx.arc(sunX - 4, sunY - 3, 3.2, 0, Math.PI * 2); ctx.arc(sunX + 5, sunY + 4, 2.2, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = '#ffdf7e'; ctx.beginPath(); ctx.arc(sunX, sunY, 17, 0, Math.PI * 2); ctx.fill();
    }

    // облака: несколько перекрывающихся эллипсов
    const clouds = [
      { x: 0.10, y: 0.11, r: 15, sp: 0.8 }, { x: 0.34, y: 0.07, r: 11, sp: 1.05 },
      { x: 0.57, y: 0.14, r: 13, sp: 0.75 }, { x: 0.79, y: 0.08, r: 10, sp: 0.95 },
    ];
    const scale = clamp(v.s / 30, 0.62, 1.15);
    for (const c of clouds) {
      const cx = ((((c.x + (t * 0.003 * c.sp)) % 1.25) + 1.25) % 1.25 - 0.12) * CW;
      const cy = CH * c.y, r = c.r * scale;
      ctx.fillStyle = d ? 'rgba(148,163,184,0.16)' : 'rgba(255,255,255,0.74)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * 2.2, r * 0.62, 0, 0, Math.PI * 2);
      ctx.ellipse(cx - r * 1.05, cy + r * 0.16, r * 1.15, r * 0.52, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + r * 1.15, cy + r * 0.12, r * 1.25, r * 0.55, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + r * 0.2, cy - r * 0.35, r * 1.25, r * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // холмы тремя планами (сумма синусов без пилы)
    const layers = d
      ? [[0.575, 9, '#172a3a', 0.6], [0.615, 12, '#1d3446', 1.7], [0.655, 8, '#274356', 3.0]]
      : [[0.575, 9, '#b6d7c4', 0.6], [0.615, 12, '#99c2ad', 1.7], [0.655, 8, '#82b19a', 3.0]];
    for (const [base, amp, col, ph] of layers) {
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.moveTo(0, CH);
      for (let x = 0; x <= CW + 10; x += 12) {
        const a = x / Math.max(CW, 1);
        const wave = 0.5 * Math.sin(a * 4.4 + ph) + 0.28 * Math.sin(a * 8.8 + ph * 1.7) + 0.22 * Math.sin(a * 1.9 + ph * 0.6);
        ctx.lineTo(x, CH * base - (0.55 + wave) * amp * scale);
      }
      ctx.lineTo(CW + 10, CH); ctx.closePath(); ctx.fill();
    }

    // вода
    const wy = SY(-5.1, v);
    const water = ctx.createLinearGradient(0, wy, 0, CH);
    if (d) { water.addColorStop(0, '#123048'); water.addColorStop(1, '#071622'); }
    else { water.addColorStop(0, '#7cc3d8'); water.addColorStop(1, '#3b88a6'); }
    ctx.fillStyle = water; ctx.fillRect(0, wy, CW, CH - wy);

    // лунная/солнечная дорожка и светлая полоса у горизонта
    const refl = ctx.createLinearGradient(sunX, wy, sunX, CH);
    refl.addColorStop(0, d ? 'rgba(220,235,255,0.20)' : 'rgba(255,250,220,0.26)');
    refl.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = refl; ctx.fillRect(sunX - CW * 0.045, wy, CW * 0.09, CH - wy);
    ctx.fillStyle = d ? 'rgba(190,220,250,0.16)' : 'rgba(255,255,255,0.3)';
    ctx.fillRect(0, wy, CW, 2);

    // волны
    ctx.strokeStyle = d ? 'rgba(186,214,240,0.16)' : 'rgba(255,255,255,0.34)';
    ctx.lineWidth = 1.3;
    for (let i = 0; i < 5; i++) {
      const yy = wy + 7 + i * ((CH - wy) / 5.2);
      ctx.beginPath();
      for (let x = 0; x <= CW; x += 16) {
        const off = Math.sin(x / 44 + t / 950 + i * 1.7) * (2 + i * 0.35);
        x === 0 ? ctx.moveTo(x, yy + off) : ctx.lineTo(x, yy + off);
      }
      ctx.stroke();
    }

    // берега с откосом и полосой у воды
    for (const side of [-1, 1]) {
      const xOut = side * 14.5, xTop = side * 10.4, xBot = side * 9.6;
      const g = ctx.createLinearGradient(0, SY(-0.55, v), 0, wy);
      if (d) { g.addColorStop(0, '#2c4636'); g.addColorStop(1, '#17251e'); }
      else { g.addColorStop(0, '#9dbf88'); g.addColorStop(0.55, '#7da36c'); g.addColorStop(1, '#5d8163'); }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(SX(xOut, v), wy + 2);
      ctx.lineTo(SX(xOut, v), SY(-0.55, v));
      ctx.lineTo(SX(xTop, v), SY(-0.55, v));
      ctx.quadraticCurveTo(SX(xTop + side * 0.45, v), SY(-2.7, v), SX(xBot, v), wy + 2);
      ctx.closePath(); ctx.fill();
      // светлая кромка дёрна и пена у воды
      ctx.strokeStyle = d ? 'rgba(163,205,150,0.35)' : 'rgba(255,248,210,0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(SX(xOut, v), SY(-0.55, v)); ctx.lineTo(SX(xTop, v), SY(-0.55, v)); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.34)';
      ctx.beginPath();
      ctx.moveTo(SX(xBot, v), wy + 2);
      ctx.quadraticCurveTo(SX(xBot - side * 0.15, v), wy + 7, SX(xBot - side * 0.55, v), wy + 5);
      ctx.stroke();
      // пара кустов на берегу для масштаба
      for (let k = 0; k < 2; k++) {
        const bx = side * (11.1 + k * 1.15), by = SY(-0.55, v);
        const rr = Math.max(2.2, v.s * (0.14 + k * 0.035));
        ctx.fillStyle = d ? '#36543f' : '#68915f';
        ctx.beginPath();
        ctx.arc(SX(bx, v), by - rr * 1.15, rr * 1.2, 0, Math.PI * 2);
        ctx.arc(SX(bx, v) - rr * 1.1, by - rr * 0.55, rr * 0.85, 0, Math.PI * 2);
        ctx.arc(SX(bx, v) + rr * 1.0, by - rr * 0.5, rr * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawPiersAndSupports(v) {
    const d = isDark();
    const concrete = (x1, x2) => {
      const g = ctx.createLinearGradient(x1, 0, x2, 0);
      if (d) { g.addColorStop(0, '#59646f'); g.addColorStop(0.42, '#75818d'); g.addColorStop(1, '#39434e'); }
      else { g.addColorStop(0, '#d6d9da'); g.addColorStop(0.42, '#b9bfc3'); g.addColorStop(1, '#8f989e'); }
      return g;
    };
    const wy = SY(-5.1, v);
    const block = (x, topY, wdt, botY = -5.3) => {
      const x1 = SX(x - wdt / 2, v), x2 = SX(x + wdt / 2, v);
      const yTop = SY(topY, v), yBot = SY(botY, v);
      const top = Math.min(yTop, yBot), h = Math.abs(yBot - yTop);
      if (h < 1 || x2 - x1 < 1) return;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x1, top, x2 - x1, h, [Math.min(4, (x2 - x1) / 3), Math.min(4, (x2 - x1) / 3), 0, 0]);
      ctx.fillStyle = concrete(x1, x2); ctx.fill();
      ctx.strokeStyle = d ? 'rgba(0,0,0,0.45)' : 'rgba(30,40,50,0.28)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = d ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.35)';
      ctx.fillRect(x1 + 1.2, top + 1, Math.max(0, x2 - x1 - 2.4), Math.max(2, v.s * 0.08));
      if (top < wy) { ctx.fillStyle = 'rgba(8,20,32,0.28)'; ctx.fillRect(x1, wy - 2, x2 - x1, 4); }
      ctx.restore();
    };
    const t = TYPES[state.typeIdx];
    if (t.id === 'beam') {
      for (const sx of [-10, 10]) {
        block(sx, -1.32, 1.35, -5.35);
        block(sx, -1.02, 2.05, -1.38);
      }
      return;
    }
    if (!result || !result.model) return;
    const seen = new Set();
    result.model.nodes.forEach((nd) => {
      if (!nd.fixX && !nd.fixY) return;
      if (nd.role === 'deck' || nd.role === 'bottom') {
        const key = `support:${Math.round(nd.x * 10) / 10}`;
        if (seen.has(key)) return;
        seen.add(key);
        block(nd.x, -1.32, 1.35, -5.35);
        block(nd.x, -1.02, 2.05, -1.38);
      } else if (nd.role === 'anchor') {
        const key = `anchor:${Math.round(nd.x * 10) / 10}`;
        if (seen.has(key)) return;
        seen.add(key);
        block(nd.x, nd.y + 0.55, 1.9, -0.75);
      } else if (nd.role === 'archFoot') {
        const key = `arch:${Math.round(nd.x * 10) / 10}`;
        if (seen.has(key)) return;
        seen.add(key);
        block(nd.x, nd.y + 0.15, 1.85, -5.5);
      } else if (nd.role === 'tower' && Math.abs(nd.y + 3.2) < 1e-6) {
        const key = `tower:${Math.round(nd.x * 10)}`;
        if (seen.has(key)) return;
        seen.add(key);
        block(nd.x, -3.2, 1.15, -5.35);
      }
    });
  }

  function memberPath(m, mi, v) {
    const [x1, y1] = nodeScreen(m.a, v);
    const [x2, y2] = nodeScreen(m.b, v);
    ctx.moveTo(x1, y1);
    if (m.kind === 'cable' || m.kind === 'arch') {
      const adj = result.model._smoothAdj;
      const prev = adj && adj[m.a] && adj[m.a].find((e) => e.kind === m.kind && e.mi !== mi);
      const next = adj && adj[m.b] && adj[m.b].find((e) => e.kind === m.kind && e.mi !== mi);
      if (prev && next && prev.to !== next.to) {
        const [p0x, p0y] = nodeScreen(prev.to, v);
        const [p3x, p3y] = nodeScreen(next.to, v);
        ctx.bezierCurveTo(
          x1 + (x2 - p0x) / 6, y1 + (y2 - p0y) / 6,
          x2 - (p3x - x1) / 6, y2 - (p3y - y1) / 6,
          x2, y2,
        );
        return;
      }
    }
    ctx.lineTo(x2, y2);
  }

  function memberMid(m, v) {
    const [x1, y1] = nodeScreen(m.a, v);
    const [x2, y2] = nodeScreen(m.b, v);
    return [(x1 + x2) / 2, (y1 + y2) / 2];
  }

  function stressColor(mi) {
    const p = palette();
    const m = result.model.members[mi];
    const inten = clamp(result.stresses[mi] / Math.max(stressScale, 1), 0, 1);
    const base = kindColor(m.kind);
    if (inten < 0.03) return mixColor(base, isDark() ? '#94a3b8' : '#9aa7b4', 0.55);
    const f = result.forces[mi];
    const heat = f >= 0
      ? mixColor(p.tens, p.bad, inten)
      : mixColor(p.comp, isDark() ? '#2563eb' : '#1d4ed8', inten);
    return mixColor(base, heat, 0.28 + 0.72 * inten);
  }

  function drawBrokenMember(x1, y1, x2, y2, wScale) {
    const dx = x2 - x1, dy = y2 - y1;
    const L = Math.hypot(dx, dy) || 1;
    const ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
    const gap = Math.min(L * 0.16, 9 * wScale);
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    const p1 = [x1 + ux * (L / 2 - gap), y1 + uy * (L / 2 - gap)];
    const p2 = [x2 - ux * (L / 2 - gap), y2 - uy * (L / 2 - gap)];
    const col = isDark() ? '#e4e4e7' : '#27272a';
    ctx.save();
    ctx.strokeStyle = col; ctx.lineWidth = Math.max(2.4, 3.2 * wScale);
    ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.moveTo(x1, y1); ctx.lineTo(p1[0] - ux * 2, p1[1] - uy * 2);
    ctx.lineTo(p1[0] + nx * 3.5, p1[1] + ny * 3.5);
    ctx.lineTo(p1[0] - nx * 2 + ux * 3, p1[1] - ny * 2 + uy * 3);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x2, y2); ctx.lineTo(p2[0] + ux * 2, p2[1] + uy * 2);
    ctx.lineTo(p2[0] - nx * 3.5, p2[1] - ny * 3.5);
    ctx.lineTo(p2[0] + nx * 2 - ux * 3, p2[1] + ny * 2 - uy * 3);
    ctx.stroke();
    const rr = clamp(8 * wScale, 6.5, 10);
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath(); ctx.arc(mx, my, rr, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = isDark() ? '#1c1917' : '#78350f'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#1c1917'; ctx.font = `800 ${Math.round(rr * 1.35)}px Inter, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('!', mx, my + 0.5);
    ctx.restore();
  }

  function drawMembers(v, now) {
    const model = result.model;
    const active = result.active;
    const isActive = (mi) => !active || active.has(mi);
    const wScale = clamp(v.s / 34, 0.72, 1.6);
    const d = isDark();
    const isTrace = state.trace && distLoad;
    const p = palette();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    // мягкая тень под конструкцией
    ctx.save();
    ctx.strokeStyle = d ? 'rgba(0,0,0,0.35)' : 'rgba(15,25,35,0.12)';
    model.members.forEach((m, mi) => {
      if (mi === state.broken || !isActive(mi)) return;
      const [x1, y1] = nodeScreen(m.a, v), [x2, y2] = nodeScreen(m.b, v);
      ctx.lineWidth = (KIND_W[m.kind] + 2.5) * wScale;
      ctx.beginPath(); ctx.moveTo(x1, y1 + 3); ctx.lineTo(x2, y2 + 3); ctx.stroke();
    });
    ctx.restore();

    const baseAlpha = isTrace ? 0.38 : 1;
    model.members.forEach((m, mi) => {
      const [x1, y1] = nodeScreen(m.a, v), [x2, y2] = nodeScreen(m.b, v);
      if (mi === state.broken) {
        drawBrokenMember(x1, y1, x2, y2, wScale);
        return;
      }
      if (!isActive(mi)) {
        // провисший трос / раскрывшаяся арка: тонкий пунктир
        ctx.save();
        ctx.globalAlpha = 0.5;
        ctx.strokeStyle = kindColor(m.kind);
        ctx.lineWidth = Math.max(1.2, 1.5 * wScale);
        ctx.setLineDash([3, 5]);
        ctx.beginPath(); memberPath(m, mi, v); ctx.stroke();
        ctx.restore();
        return;
      }
      const inten = state.mode === 'stress'
        ? clamp(result.stresses[mi] / Math.max(stressScale, 1), 0, 1)
        : 0;
      const wBase = KIND_W[m.kind] * wScale * (state.mode === 'stress' ? 0.82 + 0.5 * inten : 1);
      const col = state.mode === 'stress' ? stressColor(mi) : kindColor(m.kind);
      const isHot = mi === result.hot && state.mass > 0;

      ctx.save();
      ctx.globalAlpha = baseAlpha;
      // контурная подложка для контраста на любом фоне
      ctx.strokeStyle = d ? 'rgba(226,232,240,0.30)' : 'rgba(15,25,35,0.28)';
      ctx.lineWidth = wBase + 2.4;
      ctx.beginPath(); memberPath(m, mi, v); ctx.stroke();

      // подсветка самого нагруженного стержня: белый ореол
      if (isHot) {
        ctx.strokeStyle = d ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.55)';
        ctx.lineWidth = wBase + 3.2;
        ctx.beginPath(); memberPath(m, mi, v); ctx.stroke();
      }

      const low = state.mode === 'stress' && inten < 0.03;
      ctx.strokeStyle = col;
      ctx.lineWidth = wBase + (isHot ? 1.4 : 0);
      if (low) { ctx.globalAlpha = baseAlpha * 0.7; ctx.setLineDash([2, 5]); }
      ctx.beginPath(); memberPath(m, mi, v); ctx.stroke();
      ctx.setLineDash([]);

      // растяжение — «канат» из двух линий (светлая пунктирная жила внутри)
      if (state.mode === 'stress' && result.forces[mi] > 0 && inten >= 0.03 && wBase > 1.8) {
        ctx.strokeStyle = d ? 'rgba(8,15,24,0.45)' : 'rgba(255,255,255,0.55)';
        ctx.lineWidth = Math.max(0.8, wBase * 0.28);
        ctx.setLineDash([4, 4]);
        ctx.beginPath(); memberPath(m, mi, v); ctx.stroke();
      }
      ctx.restore();
    });

    // горячий стержень: маркер и пульсирующее кольцо
    if (result.hot >= 0 && state.mass > 0 && isActive(result.hot) && !isTrace) {
      const hm = model.members[result.hot];
      const [hx, hy] = memberMid(hm, v);
      const pulse = motionReduced ? 0 : Math.sin(now / 220) * 2.5;
      ctx.save();
      ctx.strokeStyle = d ? '#fde68a' : '#f59e0b';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(hx, hy, 8 + pulse, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = d ? 'rgba(8,13,22,0.88)' : 'rgba(24,24,27,0.86)';
      const label = 'макс';
      ctx.font = '700 10px Inter, sans-serif';
      const tw = ctx.measureText(label).width + 12;
      const [ax, ay] = nodeScreen(hm.a, v), [bx, by] = nodeScreen(hm.b, v);
      const my = (model.nodes[hm.a].y + model.nodes[hm.b].y) / 2;
      let cx = hx, cy = hy;
      if (Math.abs(bx - ax) < Math.abs(by - ay) * 0.5) cx = hx + 54;
      else cy = hy + (my <= -0.4 ? 29 : -29);
      const lx = cx - tw / 2, ly = cy - 8.5;
      ctx.beginPath(); ctx.roundRect(lx, ly, tw, 17, 8); ctx.fill();
      ctx.strokeStyle = d ? '#fde68a' : '#f59e0b'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(label, cx, cy + 0.5);
      ctx.restore();
    }

    // узлы-шарниры
    ctx.fillStyle = d ? '#2a3949' : '#3c4c5e';
    ctx.strokeStyle = d ? 'rgba(226,232,240,0.45)' : 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1;
    model.nodes.forEach((nd, i) => {
      if (nd.role === 'cable') return;
      const [x, y] = nodeScreen(i, v);
      ctx.beginPath(); ctx.arc(x, y, Math.max(2, 2.6 * wScale), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    });

    // трассировка пути силы: остальные стержни уже приглушены, путь — бегущий пунктир
    if (state.trace && distLoad) {
      const finite = distLoad.filter(Number.isFinite);
      const rMax = finite.length ? Math.max(...finite, 1) : 1;
      const cycle = motionReduced ? 1 : ((now - state.traceStart) / 4200) % 1;
      const r = motionReduced ? rMax * 1.05 : cycle * rMax * 1.05;
      const idx = stepEls.length
        ? Math.min(stepEls.length - 1, Math.floor((motionReduced ? 0.999 : cycle) * stepEls.length * 1.25))
        : 0;
      if (idx !== lastTraceStep) {
        stepEls.forEach((li, i) => li.classList.toggle('active', i === idx));
        lastTraceStep = idx;
      }
      ctx.save();
      const inPath = [];
      model.members.forEach((m, mi) => {
        if (mi === state.broken || !isActive(mi)) return;
        const da = distLoad[m.a], db = distLoad[m.b];
        const dmin = Math.min(da, db);
        if (!Number.isFinite(dmin) || dmin > r) return;
        inPath.push([m, mi]);
      });
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      // мягкое свечение
      ctx.strokeStyle = d ? 'rgba(34,211,238,0.28)' : 'rgba(14,165,233,0.25)';
      ctx.lineWidth = 10 * wScale;
      inPath.forEach(([m, mi]) => { ctx.beginPath(); memberPath(m, mi, v); ctx.stroke(); });
      ctx.strokeStyle = p.sky; ctx.lineWidth = 4.2 * wScale;
      inPath.forEach(([m, mi]) => { ctx.beginPath(); memberPath(m, mi, v); ctx.stroke(); });
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = 2.0 * wScale;
      ctx.setLineDash([12, 9]);
      ctx.lineDashOffset = motionReduced ? 0 : -(now / 38);
      inPath.forEach(([m, mi]) => { ctx.beginPath(); memberPath(m, mi, v); ctx.stroke(); });
      ctx.restore();
    }
  }

  function beamExagg() {
    if (!result || !result.beam) return 1;
    return result.deflection > 1e-9 ? clamp(0.8 / result.deflection, 1, 40) : 1;
  }
  function beamTopY(xModel, v) {
    const d = result.deflAt(clamp(xModel, -10, 10)) * beamExagg();
    return SY(0.55 - d, v);
  }
  function drawBeam(v, now) {
    const ex = beamExagg();
    const N = 48, depth = 0.55;
    const d = isDark();
    const p = palette();
    const reduced = motionReduced;

    // «призрак» недеформированной балки
    ctx.save();
    ctx.strokeStyle = d ? 'rgba(226,232,240,0.30)' : 'rgba(24,39,60,0.24)';
    ctx.lineWidth = 1.2; ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.roundRect(SX(-10, v), SY(depth, v), SX(10, v) - SX(-10, v), 2 * depth * v.s, 4);
    ctx.stroke();
    ctx.restore();

    // тело балки сегментами: верх — сжатие (синий), низ — растяжение (оранжево-красный)
    for (let i = 0; i < N; i++) {
      const x1 = -10 + (20 * i) / N, x2 = -10 + (20 * (i + 1)) / N;
      const d1 = result.deflAt(x1) * ex, d2 = result.deflAt(x2) * ex;
      const inten = clamp(Math.abs(result.momentAt((x1 + x2) / 2)) / Math.max(1, result.maxM || 1), 0, 1);
      const top1 = [SX(x1, v), SY(depth - d1, v)], top2 = [SX(x2, v), SY(depth - d2, v)];
      const mid1 = [SX(x1, v), SY(-d1, v)], mid2 = [SX(x2, v), SY(-d2, v)];
      const bot1 = [SX(x1, v), SY(-depth - d1, v)], bot2 = [SX(x2, v), SY(-depth - d2, v)];
      const steel = p.steel;
      const upCol = state.mode === 'stress' ? mixColor(steel, p.comp, 0.16 + 0.8 * inten) : steel;
      const dnCol = state.mode === 'stress' ? mixColor(steel, p.tens, 0.16 + 0.8 * inten) : mixColor(steel, '#55677c', 0.4);
      ctx.fillStyle = upCol; ctx.beginPath();
      ctx.moveTo(...top1); ctx.lineTo(...top2); ctx.lineTo(...mid2); ctx.lineTo(...mid1); ctx.closePath(); ctx.fill();
      ctx.fillStyle = dnCol; ctx.beginPath();
      ctx.moveTo(...mid1); ctx.lineTo(...mid2); ctx.lineTo(...bot2); ctx.lineTo(...bot1); ctx.closePath(); ctx.fill();
    }
    // контур балки
    ctx.strokeStyle = d ? 'rgba(226,232,240,0.28)' : 'rgba(15,25,35,0.30)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const x = -10 + (20 * i) / N, y = SY(depth - result.deflAt(x) * ex, v);
      i === 0 ? ctx.moveTo(SX(x, v), y) : ctx.lineTo(SX(x, v), y);
    }
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const x = -10 + (20 * i) / N, y = SY(-depth - result.deflAt(x) * ex, v);
      i === 0 ? ctx.moveTo(SX(x, v), y) : ctx.lineTo(SX(x, v), y);
    }
    ctx.stroke();

    // нейтральная ось
    ctx.strokeStyle = d ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.78)';
    ctx.lineWidth = 1.5; ctx.setLineDash([6, 5]);
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const x = -10 + (20 * i) / N;
      const y = SY(-result.deflAt(x) * ex, v);
      i === 0 ? ctx.moveTo(SX(x, v), y) : ctx.lineTo(SX(x, v), y);
    }
    ctx.stroke(); ctx.setLineDash([]);

    // знаки «−» сверху и «+» снизу (в stress-режиме)
    if (state.mode === 'stress') {
      const sign = (txt, xm, ym, col) => {
        const x = SX(xm, v), y = SY(ym, v);
        ctx.save();
        ctx.font = `800 ${Math.max(13, v.s * 0.46)}px Inter, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 3.5; ctx.strokeStyle = d ? 'rgba(8,14,22,0.8)' : 'rgba(255,255,255,0.85)';
        ctx.strokeText(txt, x, y);
        ctx.fillStyle = col; ctx.fillText(txt, x, y);
        ctx.restore();
      };
      sign('−', -6.4, depth + 0.32, p.comp);
      sign('+', -6.4, -depth - 0.32, p.tens);
    }

    // трещина в середине балки
    if (state.cracked) {
      const cx = SX(0, v);
      let y = SY(-depth - result.deflAt(0) * ex, v);
      const topY = SY(depth - result.deflAt(0) * ex, v);
      const pts = [[cx, y]];
      for (let k = 0; k < 6; k++) {
        y -= (y - topY) * 0.34;
        pts.push([cx + (k % 2 ? 7 : -6), y]);
      }
      for (const [lw, col] of [[5.5, d ? 'rgba(8,14,22,0.8)' : 'rgba(255,255,255,0.9)'], [2.6, '#7f1d1d']]) {
        ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineJoin = 'miter';
        ctx.beginPath(); ctx.moveTo(...pts[0]);
        for (let k = 1; k < pts.length; k++) ctx.lineTo(...pts[k]);
        ctx.stroke();
      }
    }

    // маркер максимума под грузом
    if (state.mass > 0 && !state.trace) {
      const mx = SX(state.truckX, v);
      const yTop = SY(depth - result.deflAt(state.truckX) * ex, v);
      const yBot = SY(-depth - result.deflAt(state.truckX) * ex, v);
      ctx.save();
      ctx.strokeStyle = d ? '#fde68a' : '#d97706'; ctx.lineWidth = 2; ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(mx, yTop - 10); ctx.lineTo(mx, yBot + 10); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = d ? 'rgba(8,13,22,0.88)' : 'rgba(24,24,27,0.86)';
      ctx.beginPath(); ctx.roundRect(mx - 23, yBot + 12, 46, 17, 8); ctx.fill();
      ctx.strokeStyle = d ? '#fde68a' : '#d97706'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = '700 10px Inter, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('макс', mx, yBot + 20.5);
      ctx.restore();
    }

    // трассировка пути по балке (в обе стороны от груза)
    if (state.trace) {
      const cycle = reduced ? 1 : ((now - state.traceStart) / 4200) % 1;
      const idx = stepEls.length ? Math.min(stepEls.length - 1, Math.floor((reduced ? 0.999 : cycle) * stepEls.length * 1.2)) : 0;
      if (idx !== lastTraceStep) {
        stepEls.forEach((li, i) => li.classList.toggle('active', i === idx));
        lastTraceStep = idx;
      }
      const r = reduced ? 20 : cycle * 13;
      const xLo = Math.max(-10, state.truckX - r), xHi = Math.min(10, state.truckX + r);
      ctx.save();
      ctx.lineCap = 'round';
      for (const [lw, col, dash] of [
        [9, d ? 'rgba(34,211,238,0.25)' : 'rgba(14,165,233,0.22)', null],
        [4.4, p.sky, null],
        [2.0, 'rgba(255,255,255,0.95)', [11, 8]],
      ]) {
        ctx.strokeStyle = col; ctx.lineWidth = lw;
        if (dash) { ctx.setLineDash(dash); ctx.lineDashOffset = reduced ? 0 : -(now / 38); } else ctx.setLineDash([]);
        ctx.beginPath();
        let started = false;
        for (let x = xLo; x <= xHi + 1e-6; x += 0.3) {
          const y = SY(depth - result.deflAt(x) * ex, v);
          started ? ctx.lineTo(SX(x, v), y) : ctx.moveTo(SX(x, v), y);
          started = true;
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    // опорные треугольники-шарниры у концов балки
    for (const sx of [-10, 10]) {
      const x = SX(sx, v);
      const yApex = SY(-depth, v), yBase = SY(-1.02, v);
      ctx.fillStyle = d ? '#94a3b8' : '#5f6b78';
      ctx.strokeStyle = d ? 'rgba(0,0,0,0.5)' : 'rgba(30,40,50,0.35)'; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, yApex); ctx.lineTo(x - v.s * 0.62, yBase); ctx.lineTo(x + v.s * 0.62, yBase);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = d ? '#fbbf24' : '#b45309';
      ctx.beginPath(); ctx.arc(x, yApex, Math.max(2.6, v.s * 0.075), 0, Math.PI * 2); ctx.fill();
    }
  }

  function roadPoint(xModel, v) {
    const groundY = SY(-0.55, v);
    if (result.beam) {
      if (xModel >= -10 && xModel <= 10) return [SX(xModel, v), beamTopY(xModel, v)];
      const side = xModel < 0 ? -10 : 10;
      const ey = beamTopY(side, v);
      const t = clamp((Math.abs(xModel) - 10) / 3.8, 0, 1);
      return [SX(xModel, v), ey + (groundY - ey) * t];
    }
    const nd = result.model.nodes;
    const deck = nd.map((n, i) => (n.deck ? i : -1)).filter((i) => i >= 0);
    if (!deck.length) return [SX(xModel, v), SY(0, v)];
    if (xModel < -10 || xModel > 10) {
      const idx = xModel < 0 ? deck[0] : deck[deck.length - 1];
      const [, ey] = nodeScreen(idx, v);
      const t = clamp((Math.abs(xModel) - 10) / 3.8, 0, 1);
      return [SX(xModel, v), ey + (groundY - ey) * t];
    }
    for (let k = 0; k < deck.length - 1; k++) {
      const a = nd[deck[k]], b = nd[deck[k + 1]];
      if (xModel >= a.x && xModel <= b.x) {
        const [x1, y1] = nodeScreen(deck[k], v), [x2, y2] = nodeScreen(deck[k + 1], v);
        const t = (xModel - a.x) / (b.x - a.x || 1);
        return [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t];
      }
    }
    return [SX(xModel, v), SY(0, v)];
  }

  function drawRoad(v) {
    const d = isDark();
    const groundY = SY(-0.55, v) + 2;
    // насыпи/подходы к берегам под съездами
    ctx.save();
    ctx.fillStyle = d ? '#263340' : '#8e9692';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      let first = true;
      for (let k = 0; k <= 10; k++) {
        const x = side * (10 + 3.8 * (k / 10));
        const [px, py] = roadPoint(x, v);
        if (first) { ctx.moveTo(px, py); first = false; } else ctx.lineTo(px, py);
      }
      const endX = SX(side * 13.8, v), startX = SX(side * 10, v);
      ctx.lineTo(endX, groundY); ctx.lineTo(startX, groundY); ctx.closePath(); ctx.fill();
    }
    ctx.restore();

    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const roadPath = (offset) => {
      ctx.beginPath();
      let first = true;
      for (let x = -13.8; x <= 13.81; x += 0.35) {
        const [px, py] = roadPoint(x, v);
        const yy = py - v.s * offset;
        if (first) { ctx.moveTo(px, yy); first = false; } else ctx.lineTo(px, yy);
      }
    };
    roadPath(0.14);
    ctx.strokeStyle = d ? '#2a3038' : '#39424e';
    ctx.lineWidth = Math.max(6, v.s * 0.42);
    ctx.stroke();
    roadPath(0.14);
    ctx.strokeStyle = 'rgba(255,255,255,0.82)';
    ctx.lineWidth = Math.max(1.4, v.s * 0.055);
    ctx.setLineDash([Math.max(9, v.s * 0.36), Math.max(8, v.s * 0.32)]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function drawTruck(v, now) {
    const [cx, cy] = roadPoint(state.truckX, v);
    const [ax, ay] = roadPoint(state.truckX - 0.8, v);
    const [bx, by] = roadPoint(state.truckX + 0.8, v);
    const ang = Math.atan2(by - ay, bx - ax) + (state.wind / 100) * 0.025;
    const s = v.s;
    const d = isDark();
    const bounce = state.playing && !motionReduced ? Math.sin(now / 90 + state.truckX * 3) * 0.7 : 0;
    ctx.save();
    ctx.translate(cx, cy - s * 0.32 + bounce);
    ctx.rotate(ang);
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath(); ctx.ellipse(0, s * 0.44, s * 1.9, s * 0.2, 0, 0, Math.PI * 2); ctx.fill();

    const L = s * 3.3, H = s * 1.12;
    const body = ctx.createLinearGradient(0, -H - s * 0.42, 0, -s * 0.42);
    body.addColorStop(0, d ? '#e2e8f0' : '#f8fafc');
    body.addColorStop(1, d ? '#94a3b8' : '#cbd5e1');
    ctx.fillStyle = body;
    ctx.strokeStyle = 'rgba(20,30,40,0.38)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.roundRect(-L / 2, -H - s * 0.42, L * 0.68, H, 5); ctx.fill(); ctx.stroke();
    // синяя полоса на кузове
    const stripe = ctx.createLinearGradient(-L / 2, 0, -L / 2 + L * 0.68, 0);
    stripe.addColorStop(0, '#0284c7'); stripe.addColorStop(1, '#38bdf8');
    ctx.fillStyle = stripe;
    ctx.beginPath(); ctx.roundRect(-L / 2, -H - s * 0.42, L * 0.68, s * 0.22, 5); ctx.fill();

    // кабина
    const cab = ctx.createLinearGradient(0, -H * 0.95, 0, -s * 0.42);
    cab.addColorStop(0, '#3b82f6'); cab.addColorStop(1, '#1d4ed8');
    ctx.fillStyle = cab;
    ctx.beginPath();
    ctx.moveTo(L * 0.18, -s * 0.42);
    ctx.lineTo(L * 0.18, -H * 0.92);
    ctx.lineTo(L * 0.34, -H * 0.9);
    ctx.lineTo(L * 0.5, -s * 0.42);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // блик стекла
    ctx.fillStyle = '#bfe3ff';
    ctx.beginPath(); ctx.rect(L * 0.21, -H * 0.86, L * 0.13, H * 0.34); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath(); ctx.moveTo(L * 0.215, -H * 0.84); ctx.lineTo(L * 0.26, -H * 0.84); ctx.lineTo(L * 0.225, -H * 0.58); ctx.lineTo(L * 0.21, -H * 0.58); ctx.closePath(); ctx.fill();

    // фары и габариты
    ctx.fillStyle = '#fde68a';
    ctx.beginPath(); ctx.arc(L * 0.485, -s * 0.22, s * 0.055, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f87171';
    ctx.beginPath(); ctx.rect(-L / 2 + 1, -s * 0.55, 3, s * 0.1); ctx.fill();

    // колёса
    const wr = s * 0.34;
    for (const wx of [-L * 0.36, L * 0.08, L * 0.38]) {
      ctx.fillStyle = '#18202a';
      ctx.beginPath(); ctx.arc(wx, -s * 0.1, wr, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#c8d3dd';
      ctx.beginPath(); ctx.arc(wx, -s * 0.1, wr * 0.45, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#5b6b7c'; ctx.lineWidth = 2;
      const a = motionReduced ? 0 : wheelDist / wr;
      ctx.beginPath();
      ctx.moveTo(wx + Math.cos(a) * wr * 0.4, -s * 0.1 + Math.sin(a) * wr * 0.4);
      ctx.lineTo(wx - Math.cos(a) * wr * 0.4, -s * 0.1 - Math.sin(a) * wr * 0.4);
      ctx.stroke();
    }
    if (state.mass > 0) {
      ctx.fillStyle = '#0f172a';
      ctx.font = `800 ${Math.max(10, s * 0.4)}px Inter, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(`${state.mass} т`, -L * 0.18, -H * 0.68);
    }
    ctx.restore();
  }

  function drawLabels(v) {
    if (!result || !result.model) return;
    const fs = clamp(CW / 105, 8.5, 11.5);
    ctx.save();
    ctx.font = `600 ${fs}px Inter, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const lb of result.model.labels) {
      const sx = SX(lb.x, v), sy = SY(lb.y, v);
      const x = sx + lb.dx, y = sy + lb.dy;
      const h = fs + 9;
      const wdt = ctx.measureText(lb.text).width + 16;
      ctx.strokeStyle = isDark() ? 'rgba(203,213,225,0.55)' : 'rgba(30,45,60,0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(x, y + h * 0.42); ctx.stroke();
      ctx.fillStyle = isDark() ? 'rgba(8,15,25,0.86)' : 'rgba(12,22,32,0.82)';
      ctx.beginPath(); ctx.roundRect(x - wdt / 2, y - h / 2, wdt, h, h / 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillText(lb.text, x, y + 0.5);
      ctx.fillStyle = isDark() ? '#fbbf24' : '#b45309';
      ctx.beginPath(); ctx.arc(sx, sy, 3, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function drawWind(v, now) {
    if (state.wind <= 0) return;
    const t = motionReduced ? 0 : now;
    const d = isDark();
    const n = Math.round(7 + state.wind / 9);
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const speed = 0.25 + state.wind / 130;
      const x = ((((i * 0.37 + t * speed / 90000) % 1.15) + 1.15) % 1.15 - 0.07) * CW;
      const y = CH * (0.10 + ((i * 53) % 42) / 100);
      const len = 18 + state.wind * 0.32;
      const sag = 3 + state.wind * 0.03;
      const y2 = y + Math.sin(i * 7 + t / 700) * 2.2;
      for (const [col, lw, dy] of [
        [d ? 'rgba(0,0,0,0.28)' : 'rgba(30,55,80,0.18)', 2.6, 1.4],
        [d ? `rgba(226,238,250,${0.28 + state.wind / 170})` : `rgba(255,255,255,${0.38 + state.wind / 150})`, 1.5, 0],
      ]) {
        ctx.strokeStyle = col; ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(x, y + dy);
        ctx.quadraticCurveTo(x + len * 0.5, y - sag + dy, x + len, y2 + dy);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function updateParticles(dt) {
    if (motionReduced || !result || !result.ok || state.mass <= 0) {
      particles.length = 0; beamPulses.length = 0; spawnAcc = 0;
      return;
    }
    if (result.beam) {
      spawnAcc += dt * 12;
      while (spawnAcc > 1 && beamPulses.length < 36) {
        spawnAcc -= 1;
        beamPulses.push({ x: state.truckX, dir: Math.random() < 0.5 ? -1 : 1, sp: 3 + Math.random() * 2 });
      }
      beamPulses = beamPulses.filter((p) => {
        p.x += p.dir * p.sp * dt;
        return Math.abs(p.x) < 10;
      });
      return;
    }
    if (!distSupport || result.loadNode === undefined) return;
    spawnAcc += dt * 12;
    while (spawnAcc > 1 && particles.length < 60) {
      spawnAcc -= 1;
      particles.push({ node: result.loadNode, member: -1, to: -1, t: 0, sp: 0.7 + Math.random() * 0.7 });
    }
    function nextHop(p) {
      const here = result.model.nodes[p.node];
      if ((here.fixX || here.fixY) && p.node !== result.loadNode) return false;
      const opts = flowAdj[p.node] || [];
      let best = null;
      for (const o of opts) {
        if (!Number.isFinite(distSupport[o.to])) continue;
        if (!best || distSupport[o.to] < distSupport[best.to]) best = o;
      }
      if (!best || best.to === p.node) return false;
      if (distSupport[best.to] >= (distSupport[p.node] ?? Infinity) && p.node !== result.loadNode) return false;
      p.member = best.member; p.to = best.to; p.t = 0;
      return true;
    }
    particles = particles.filter((p) => {
      if (p.member < 0) return nextHop(p);
      p.t += dt * p.sp * 1.4;
      if (p.t >= 1) {
        p.node = p.to; p.member = -1; p.t = 0;
        return nextHop(p);
      }
      return true;
    });
  }

  function drawParticles(v) {
    const d = isDark();
    const fill = d ? '#67e8f9' : '#e0f2fe';
    const stroke = d ? 'rgba(8,15,25,0.65)' : 'rgba(3,105,161,0.75)';
    ctx.fillStyle = fill; ctx.strokeStyle = stroke; ctx.lineWidth = 1.1;
    if (result && result.beam) {
      for (const p of beamPulses) {
        const y = beamTopY(p.x, v) + v.s * 0.1;
        ctx.beginPath(); ctx.arc(SX(p.x, v), y, 2.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      return;
    }
    if (!result || !result.model) return;
    for (const p of particles) {
      if (p.member < 0) continue;
      const m = result.model.members[p.member];
      const [x1, y1] = nodeScreen(m.a, v), [x2, y2] = nodeScreen(m.b, v);
      const x = x1 + (x2 - x1) * p.t, y = y1 + (y2 - y1) * p.t;
      ctx.beginPath(); ctx.arc(x, y, 2.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }

  function frame(now) {
    const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;

    if (state.playing) {
      state.truckX += state.playDir * dt * 1.6;
      wheelDist += state.playDir * dt * 1.6 * (view().s || 30);
      if (state.truckX >= 10) { state.truckX = 10; state.playDir = -1; }
      if (state.truckX <= -10) { state.truckX = -10; state.playDir = 1; }
      playAccum += dt;
      // пересчёт и панели — не чаще ~10 Гц, чтобы не мучить DOM и расчёт
      if (playAccum >= 0.1) {
        playAccum = 0;
        state.truckX = Math.round(clamp(state.truckX, -10, 10) * 10) / 10;
        $('pos-range').value = String(state.truckX);
        $('pos-out').textContent = `${state.truckX.toFixed(1)} м`;
        recompute();
        updatePanels();
      }
    }

    if (result && result.u && smoothU) {
      if (motionReduced) smoothU.set(result.u);
      else for (let i = 0; i < smoothU.length; i++) smoothU[i] += (result.u[i] - smoothU[i]) * 0.16;
    }

    updateParticles(dt);

    if (!CW || !CH) resize();
    const v = view();
    ctx.clearRect(0, 0, CW, CH);
    drawBackground(v, now);
    drawPiersAndSupports(v);
    if (result && result.ok) {
      if (result.beam) drawBeam(v, now);
      else drawMembers(v, now);
    }
    drawRoad(v);
    drawParticles(v);
    drawTruck(v, now);
    if (state.labels && result && result.ok && result.model) drawLabels(v);
    drawWind(v, now);

    requestAnimationFrame(frame);
  }

  /* ---------- указатель и клавиатура ---------- */
  let dragging = false;
  function eventTruckX(e) {
    const r = canvas.getBoundingClientRect();
    const v = view();
    return (e.clientX - r.left - v.ox) / v.s;
  }
  function endDrag(e) {
    if (!dragging) return;
    dragging = false;
    canvas.classList.remove('dragging');
    try { if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId); } catch (_) {}
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const r = canvas.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    if (py < CH * 0.30) return;
    const v = view();
    const [tx, ty] = roadPoint(state.truckX, v);
    const xModel = (px - v.ox) / v.s;
    const [rx, ry] = roadPoint(clamp(xModel, -10, 10), v);
    const nearTruck = Math.hypot(px - tx, py - ty) <= Math.max(56, v.s * 3.2);
    const nearDeck = Math.abs(py - ry) <= Math.max(52, v.s * 2.2);
    if (!nearTruck && !nearDeck) return;
    dragging = true;
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    canvas.classList.add('dragging');
    if (state.playing) setPlaying(false);
    setTruckX(xModel);
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    setTruckX(eventTruckX(e));
    e.preventDefault();
  });
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('lostpointercapture', (e) => {
    if (dragging) { dragging = false; canvas.classList.remove('dragging'); }
  });

  function handleTruckKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const step = e.shiftKey ? 0.1 : 0.5;
    let next = null;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = state.truckX - step;
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = state.truckX + step;
    else if (e.key === 'Home') next = -10;
    else if (e.key === 'End') next = 10;
    if (next === null) return;
    e.preventDefault();
    if (state.playing) setPlaying(false);
    setTruckX(next);
  }
  canvas.addEventListener('keydown', handleTruckKey);
  $('pos-range').addEventListener('keydown', handleTruckKey);

  if (motionQuery) {
    const onMotion = (e) => {
      motionReduced = e.matches;
      if (motionReduced) { particles.length = 0; beamPulses.length = 0; spawnAcc = 0; }
    };
    if (motionQuery.addEventListener) motionQuery.addEventListener('change', onMotion);
    else if (motionQuery.addListener) motionQuery.addListener(onMotion);
  }

  resize();
  renderCompare();
  const hashId = (location.hash || '').replace('#', '');
  const hashIdx = TYPES.findIndex((t) => t.id === hashId);
  if (hashIdx >= 0) state.typeIdx = hashIdx;
  recompute();
  updatePanels();
  ready = true;
  requestAnimationFrame((t) => { resize(); lastNow = t; frame(t); });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initBridgeUI);
  else initBridgeUI();
}
