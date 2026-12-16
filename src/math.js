// Pure 2x2 Linear Algebra Engine for Interactive Visualization

export const EPS = 1e-6;

export function roundNice(val, digits = 3) {
  if (Math.abs(val) < 1e-9) return 0;
  const factor = Math.pow(10, digits);
  return Math.round(val * factor) / factor;
}

export function formatNum(val, digits = 2) {
  const n = roundNice(val, digits);
  if (Object.is(n, -0) || n === 0) return '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(digits).replace(/\.?0+$/, '');
}

export function lerpMatrix(A, B, t) {
  return [
    A[0] + (B[0] - A[0]) * t,
    A[1] + (B[1] - A[1]) * t,
    A[2] + (B[2] - A[2]) * t,
    A[3] + (B[3] - A[3]) * t,
  ];
}

// Matrix A = [a, b, c, d] represents:
// | a  b |
// | c  d |
export function applyMatrix(A, x, y) {
  return {
    x: A[0] * x + A[1] * y,
    y: A[2] * x + A[3] * y,
  };
}

export function det(A) {
  return A[0] * A[3] - A[1] * A[2];
}

export function trace(A) {
  return A[0] + A[3];
}

export function frobeniusNorm(A) {
  return Math.hypot(A[0], A[1], A[2], A[3]);
}

// Exact closed-form 2x2 SVD: A = U * Sigma * V^T
export function computeSVD(A) {
  const [a, b, c, d] = A;
  const p = a * a + c * c;
  const q = b * b + d * d;
  const r = a * b + c * d;

  const m = 0.5 * (p + q);
  const diff = 0.5 * (p - q);
  const h = Math.hypot(diff, r);

  const s1 = Math.sqrt(Math.max(0, m + h));
  const s2 = Math.sqrt(Math.max(0, m - h));

  let phi = 0;
  if (h > 1e-12) {
    phi = 0.5 * Math.atan2(r, diff);
  }
  const v1 = { x: Math.cos(phi), y: Math.sin(phi) };
  const v2 = { x: -Math.sin(phi), y: Math.cos(phi) };

  let u1, u2;
  if (s1 > EPS) {
    const av1 = applyMatrix(A, v1.x, v1.y);
    const n1 = Math.hypot(av1.x, av1.y);
    u1 = n1 > EPS ? { x: av1.x / n1, y: av1.y / n1 } : { x: 1, y: 0 };

    if (s2 > EPS) {
      const av2 = applyMatrix(A, v2.x, v2.y);
      const n2 = Math.hypot(av2.x, av2.y);
      u2 = n2 > EPS ? { x: av2.x / n2, y: av2.y / n2 } : { x: -u1.y, y: u1.x };
    } else {
      u2 = { x: -u1.y, y: u1.x };
    }
  } else {
    u1 = { x: 1, y: 0 };
    u2 = { x: 0, y: 1 };
  }

  return {
    sigma1: s1,
    sigma2: s2,
    v1,
    v2,
    u1,
    u2,
    conditionNumber: s2 > EPS ? s1 / s2 : Infinity,
  };
}

// Exact 2x2 Eigenanalysis
export function computeEigen(A) {
  const [a, b, c, d] = A;
  const tr = a + d;
  const dt = a * d - b * c;
  const disc = tr * tr - 4 * dt;

  function nullVector(lambda) {
    const m00 = a - lambda;
    const m01 = b;
    const m10 = c;
    const m11 = d - lambda;
    const r0 = m00 * m00 + m01 * m01;
    const r1 = m10 * m10 + m11 * m11;
    if (r0 <= 1e-12 && r1 <= 1e-12) {
      return { x: 1, y: 0 };
    }
    let vx, vy;
    if (r0 >= r1) {
      vx = -m01;
      vy = m00;
    } else {
      vx = -m11;
      vy = m10;
    }
    const len = Math.hypot(vx, vy);
    return len > 1e-12 ? { x: vx / len, y: vy / len } : { x: 1, y: 0 };
  }

  if (disc > EPS) {
    const sq = Math.sqrt(disc);
    const l1 = 0.5 * (tr + sq);
    const l2 = 0.5 * (tr - sq);
    return {
      type: 'real-distinct',
      values: [
        { re: l1, im: 0 },
        { re: l2, im: 0 },
      ],
      vectors: [nullVector(l1), nullVector(l2)],
      isAllSpace: false,
    };
  } else if (disc >= -EPS) {
    const l = 0.5 * tr;
    const isScalar =
      Math.abs(a - l) < 1e-4 &&
      Math.abs(d - l) < 1e-4 &&
      Math.abs(b) < 1e-4 &&
      Math.abs(c) < 1e-4;
    return {
      type: isScalar ? 'real-scalar' : 'real-repeated',
      values: [
        { re: l, im: 0 },
        { re: l, im: 0 },
      ],
      vectors: isScalar
        ? [
            { x: 1, y: 0 },
            { x: 0, y: 1 },
          ]
        : [nullVector(l)],
      isAllSpace: isScalar,
    };
  } else {
    const re = 0.5 * tr;
    const im = 0.5 * Math.sqrt(-disc);
    return {
      type: 'complex',
      values: [
        { re, im },
        { re, im: -im },
      ],
      vectors: [],
      isAllSpace: false,
    };
  }
}

export function computeRank(A, tol = 1e-4) {
  const svd = computeSVD(A);
  if (svd.sigma1 <= tol) return 0;
  if (svd.sigma2 <= tol) return 1;
  return 2;
}

export function symmetricPart(A) {
  const off = 0.5 * (A[1] + A[2]);
  return [A[0], off, off, A[3]];
}

// Skew-symmetric part K = (A - A^T)/2 = w * J, J = [[0, -1], [1, 0]].
// In 2D every skew matrix is a scaled 90° rotation, so K is fully described
// by the single number w.
export function skewPart(A) {
  const w = 0.5 * (A[2] - A[1]);
  return [0, -w, w, 0];
}

export function multiplyMatrix(A, B) {
  return [
    A[0] * B[0] + A[1] * B[2],
    A[0] * B[1] + A[1] * B[3],
    A[2] * B[0] + A[3] * B[2],
    A[2] * B[1] + A[3] * B[3],
  ];
}

export function rotationMatrix(angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [c, -s, s, c];
}

// Polar decomposition A = Q P: Q orthogonal (rotation or reflection),
// P = sqrt(A^T A) symmetric positive semidefinite. Built from the exact SVD:
// A = U S V^T, so P = V S V^T and Q = U V^T.
export function polarDecomposition(A) {
  const svd = computeSVD(A);
  const { sigma1, sigma2, v1, v2, u1, u2 } = svd;

  const P = [
    sigma1 * v1.x * v1.x + sigma2 * v2.x * v2.x,
    sigma1 * v1.x * v1.y + sigma2 * v2.x * v2.y,
    sigma1 * v1.y * v1.x + sigma2 * v2.y * v2.x,
    sigma1 * v1.y * v1.y + sigma2 * v2.y * v2.y,
  ];

  const Q = [
    u1.x * v1.x + u2.x * v2.x,
    u1.x * v1.y + u2.x * v2.y,
    u1.y * v1.x + u2.y * v2.x,
    u1.y * v1.y + u2.y * v2.y,
  ];

  const detQ = det(Q);
  const isReflection = detQ < 0;
  // For a proper rotation Q = R(phi); a reflection has no rotation angle.
  const angle = isReflection ? 0 : Math.atan2(Q[2], Q[0]);
  // Mirror line of a reflection Q = [[cos2a, sin2a], [sin2a, -cos2a]].
  const mirrorAngle = isReflection ? 0.5 * Math.atan2(Q[1] + Q[2], Q[0] - Q[3]) : 0;

  return { P, Q, detQ, angle, mirrorAngle, isReflection, svd };
}

export function quadraticForm(A, x, y) {
  return A[0] * x * x + (A[1] + A[2]) * x * y + A[3] * y * y;
}

export function classifyQuadraticForm(A, tol = 1e-4) {
  const isSymmetric = Math.abs(A[1] - A[2]) < 2e-3;
  const Asym = symmetricPart(A);
  const eig = computeEigen(Asym);

  // Eigenvalues of symmetric matrix are always real; sort l1 >= l2
  let l1 = eig.values[0].re;
  let l2 = eig.values[1].re;
  let q1 = eig.vectors[0] || { x: 1, y: 0 };
  let q2 = eig.vectors[1] || { x: -q1.y, y: q1.x };

  if (l2 > l1) {
    [l1, l2] = [l2, l1];
    [q1, q2] = [q2, q1];
  }

  // Canonicalize sign of q1 to [-90°, +90°] so angle matches e.g. +45° instead of -135°
  if (q1.x < -1e-6 || (Math.abs(q1.x) <= 1e-6 && q1.y < 0)) {
    q1 = { x: -q1.x, y: -q1.y };
  }

  // Ensure q2 is strictly orthogonal and right-handed to q1
  q2 = { x: -q1.y, y: q1.x };

  const angleRad = Math.atan2(q1.y, q1.x);
  const angleDeg = Math.round((angleRad * 180) / Math.PI);

  let kind = 'flat';
  let title = 'Плоскость z = 0';
  let description = 'Нулевая квадратичная форма: высота равна нулю в любом направлении.';

  if (l1 > tol && l2 > tol) {
    const ratio = l1 / l2;
    if (ratio >= 3.2) {
      kind = 'canyon';
      title = 'Узкий каньон / овраг (λ₁ ≫ λ₂ > 0)';
      description =
        'Оба собственных числа положительны, но стенки вдоль q₁ крутые, а вдоль q₂ дно пологое. Линии уровня — вытянутые эллипсы (классический овраг градиентного спуска в ML).';
    } else {
      kind = 'bowl';
      title = 'Чаша / эллиптический параболоид (λ₁, λ₂ > 0)';
      description =
        'В центре (0,0) — минимум. В любом направлении высота растёт, а линии уровня сверху — концентрические эллипсы.';
    }
  } else if (l1 < -tol && l2 < -tol) {
    kind = 'dome';
    title = 'Перевёрнутая чаша / купол (λ₁, λ₂ < 0)';
    description =
      'В центре (0,0) — максимум. При движении в любую сторону поверхность уходит вниз.';
  } else if (l1 > tol && l2 < -tol) {
    kind = 'saddle';
    title = 'Седло / чипс Pringles (λ₁ > 0, λ₂ < 0)';
    description =
      'Вдоль q₁ идёшь в гору (+), а перпендикулярно вдоль q₂ падаешь в пропасть (−). Линии уровня сверху — гиперболы!';
  } else if (l1 > tol && Math.abs(l2) <= tol) {
    kind = 'trough-pos';
    title = 'Вырожденный жёлоб вверх (λ₁ > 0, λ₂ = 0)';
    description =
      'Стенки поднимаются вдоль q₁, но вдоль q₂ высота не меняется вообще — дно образует целую прямую минимумов.';
  } else if (Math.abs(l1) <= tol && l2 < -tol) {
    kind = 'trough-neg';
    title = 'Вырожденный жёлоб вниз (λ₁ = 0, λ₂ < 0)';
    description =
      'Вдоль q₁ высота остаётся нулевой, а вдоль q₂ поверхность опускается вниз.';
  }

  return {
    isSymmetric,
    Asym,
    l1,
    l2,
    q1,
    q2,
    angleDeg,
    kind,
    title,
    description,
    crossTerm: A[1] + A[2],
  };
}

// Classify a 2x2 matrix into the mathematical hierarchy
export function classifyMatrix(A, tol = 2e-3) {
  const [a, b, c, d] = A;
  const dt = det(A);
  const rank = computeRank(A, tol);

  const isZero = frobeniusNorm(A) < tol;
  const isIdentity =
    Math.abs(a - 1) < tol &&
    Math.abs(b) < tol &&
    Math.abs(c) < tol &&
    Math.abs(d - 1) < tol;
  const isDiagonal = Math.abs(b) < tol && Math.abs(c) < tol;
  const isScalar = isDiagonal && Math.abs(a - d) < tol;
  const isSymmetric = Math.abs(b - c) < tol;
  const isSkewSymmetric =
    Math.abs(a) < tol && Math.abs(d) < tol && Math.abs(b + c) < tol;

  // Orthogonality: A^T A = I
  const ata00 = a * a + c * c;
  const ata01 = a * b + c * d;
  const ata11 = b * b + d * d;
  const isOrthogonal =
    Math.abs(ata00 - 1) < tol &&
    Math.abs(ata11 - 1) < tol &&
    Math.abs(ata01) < tol;

  const isRotation = isOrthogonal && dt > 0;
  const isReflection = isOrthogonal && dt < 0;

  // Positive definite: symmetric & both eigenvalues > 0 (a > 0 and det > 0)
  const isPositiveDefinite = isSymmetric && a > tol && dt > tol;
  const isPositiveSemiDefinite =
    isSymmetric && a >= -tol && d >= -tol && dt >= -tol;

  // Idempotent: A^2 = A (projection)
  const a2_00 = a * a + b * c;
  const a2_01 = a * b + b * d;
  const a2_10 = c * a + d * c;
  const a2_11 = c * b + d * d;
  const isProjection =
    Math.abs(a2_00 - a) < tol &&
    Math.abs(a2_01 - b) < tol &&
    Math.abs(a2_10 - c) < tol &&
    Math.abs(a2_11 - d) < tol;
  const isOrthogonalProjection = isProjection && isSymmetric && rank === 1;

  // Shear: unit diagonal & det = 1 & one off-diagonal is 0 (or more generally upper/lower unitriangular non-identity)
  const isShear =
    !isIdentity &&
    Math.abs(a - 1) < tol &&
    Math.abs(d - 1) < tol &&
    (Math.abs(b) < tol || Math.abs(c) < tol) &&
    (Math.abs(b) >= tol || Math.abs(c) >= tol);

  const isInvertible = rank === 2;
  const isSingular = rank < 2;

  // Active hierarchy node IDs
  const activeNodes = new Set(['all']);
  if (isInvertible) {
    activeNodes.add('invertible');
    if (isOrthogonal) activeNodes.add('orthogonal');
    if (isRotation) activeNodes.add('rotation');
    if (isReflection) activeNodes.add('reflection');
    if (isSymmetric) activeNodes.add('symmetric');
    if (isPositiveDefinite) activeNodes.add('posdef');
    if (isDiagonal) activeNodes.add('diagonal');
    if (isScalar) activeNodes.add('scalar');
    if (isIdentity) activeNodes.add('identity');
    if (isShear) activeNodes.add('shear');
  } else {
    activeNodes.add('singular');
    if (rank === 1) {
      activeNodes.add('rank1');
      if (isOrthogonalProjection) activeNodes.add('projection');
    }
    if (isZero) activeNodes.add('zero');
    if (isSymmetric) activeNodes.add('symmetric');
    if (isDiagonal) activeNodes.add('diagonal');
    if (isScalar) activeNodes.add('scalar');
  }

  // Primary human-friendly badge list
  const tags = [];
  if (isIdentity) tags.push({ id: 'identity', label: 'Единичная (I)', tone: 'accent' });
  else if (isZero) tags.push({ id: 'zero', label: 'Нулевая (ранг 0)', tone: 'warn' });
  else if (isRotation) tags.push({ id: 'rotation', label: 'Вращение SO(2)', tone: 'emerald' });
  else if (isReflection) tags.push({ id: 'reflection', label: 'Отражение O(2)', tone: 'purple' });
  else if (isOrthogonalProjection) tags.push({ id: 'projection', label: 'Ортогональная проекция', tone: 'warn' });
  else if (isShear) tags.push({ id: 'shear', label: 'Сдвиг (Shear)', tone: 'blue' });
  else if (isScalar) tags.push({ id: 'scalar', label: 'Скалярная (kI)', tone: 'accent' });
  else if (isDiagonal) tags.push({ id: 'diagonal', label: 'Диагональная', tone: 'accent' });

  if (isOrthogonal && !isIdentity) tags.push({ id: 'orthogonal', label: 'Ортогональная', tone: 'emerald' });
  if (isSymmetric && !isIdentity && !isZero) tags.push({ id: 'symmetric', label: 'Симметричная', tone: 'blue' });
  if (isPositiveDefinite && !isIdentity) tags.push({ id: 'posdef', label: 'Положительно опред.', tone: 'blue' });
  if (isSkewSymmetric && !isZero) tags.push({ id: 'skew', label: 'Кососимметричная', tone: 'slate' });
  if (rank === 1 && !isOrthogonalProjection) tags.push({ id: 'rank1', label: 'Вырожденная (ранг 1)', tone: 'warn' });
  if (isInvertible && dt < 0 && !isReflection) tags.push({ id: 'orientation', label: 'Инверсия ориентации (det < 0)', tone: 'purple' });
  if (tags.length === 0) {
    tags.push({ id: 'general', label: 'Общая обратимая матрица', tone: 'slate' });
  }

  return {
    rank,
    det: dt,
    trace: trace(A),
    isZero,
    isIdentity,
    isDiagonal,
    isScalar,
    isSymmetric,
    isSkewSymmetric,
    isOrthogonal,
    isRotation,
    isReflection,
    isPositiveDefinite,
    isPositiveSemiDefinite,
    isProjection,
    isOrthogonalProjection,
    isShear,
    isInvertible,
    isSingular,
    activeNodes,
    tags,
  };
}

export function fromSpectral(l1, l2, alphaDeg) {
  const rad = (alphaDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const a11 = l1 * c * c + l2 * s * s;
  const a12 = (l1 - l2) * c * s;
  const a22 = l1 * s * s + l2 * c * c;
  return [a11, a12, a12, a22];
}

export function formatQuadPoly(c11, c12, c22, v1, v2) {
  const parts = [];
  const pushTerm = (coef, sym) => {
    if (Math.abs(coef) < 1e-3) return;
    const absStr = Math.abs(Math.abs(coef) - 1) < 1e-3 ? '' : formatNum(Math.abs(coef), 2);
    if (parts.length === 0) {
      parts.push(`${coef < 0 ? '−' : ''}${absStr}${sym}`);
    } else {
      parts.push(`${coef < 0 ? ' − ' : ' + '}${absStr}${sym}`);
    }
  };
  pushTerm(c11, `${v1}²`);
  pushTerm(c12, `${v1}${v2}`);
  pushTerm(c22, `${v2}²`);
  return parts.length ? parts.join('') : '0';
}
