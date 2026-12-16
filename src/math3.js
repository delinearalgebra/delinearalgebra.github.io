// Pure 3x3 linear algebra engine for the 3D matrix lab.
// Matrices are flat arrays in row-major order:
// A = [a11, a12, a13, a21, a22, a23, a31, a32, a33]

export const IDENTITY3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

function clamp01(v) {
  return Math.max(-1, Math.min(1, v));
}

export function det3(A) {
  return (
    A[0] * (A[4] * A[8] - A[5] * A[7]) -
    A[1] * (A[3] * A[8] - A[5] * A[6]) +
    A[2] * (A[3] * A[7] - A[4] * A[6])
  );
}

export function trace3(A) {
  return A[0] + A[4] + A[8];
}

export function apply3(A, v) {
  return {
    x: A[0] * v.x + A[1] * v.y + A[2] * v.z,
    y: A[3] * v.x + A[4] * v.y + A[5] * v.z,
    z: A[6] * v.x + A[7] * v.y + A[8] * v.z,
  };
}

export function transpose3(A) {
  return [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]];
}

export function multiply3(A, B) {
  const out = new Array(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out[r * 3 + c] =
        A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c];
    }
  }
  return out;
}

export function subtract3(A, B) {
  return A.map((v, i) => v - B[i]);
}

export function lerp3(A, B, t) {
  return A.map((v, i) => v + (B[i] - v) * t);
}

export function maxAbs3(A) {
  return A.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
}

export function frobenius3(A) {
  return Math.hypot(...A);
}

export function rank3(A, tol = 1e-6) {
  const m = [
    [A[0], A[1], A[2]],
    [A[3], A[4], A[5]],
    [A[6], A[7], A[8]],
  ];
  const eps = tol * Math.max(1, maxAbs3(A));
  let rank = 0;
  let row = 0;

  for (let col = 0; col < 3 && row < 3; col++) {
    let pivot = row;
    for (let r = row + 1; r < 3; r++) {
      if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    }
    if (Math.abs(m[pivot][col]) <= eps) continue;

    if (pivot !== row) [m[row], m[pivot]] = [m[pivot], m[row]];
    const pv = m[row][col];
    for (let r = row + 1; r < 3; r++) {
      const f = m[r][col] / pv;
      if (Math.abs(f) < 1e-14) continue;
      for (let c = col; c < 3; c++) m[r][c] -= f * m[row][c];
    }
    rank++;
    row++;
  }
  return rank;
}

function matMul(a, b) {
  const out = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out[r][c] = a[r][0] * b[0][c] + a[r][1] * b[1][c] + a[r][2] * b[2][c];
    }
  }
  return out;
}

function matT(a) {
  return [
    [a[0][0], a[1][0], a[2][0]],
    [a[0][1], a[1][1], a[2][1]],
    [a[0][2], a[1][2], a[2][2]],
  ];
}

// Jacobi diagonalization of a real symmetric 3x3 matrix.
// Returns eigenvalues sorted descending and the matching orthonormal vectors.
export function jacobiEigenSymmetric3(M) {
  let a = [
    [M[0], M[1], M[2]],
    [M[3], M[4], M[5]],
    [M[6], M[7], M[8]],
  ];
  for (let i = 0; i < 3; i++) {
    for (let j = i + 1; j < 3; j++) {
      const v = 0.5 * (a[i][j] + a[j][i]);
      a[i][j] = v;
      a[j][i] = v;
    }
  }

  let v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];

  for (let iter = 0; iter < 32; iter++) {
    let p = 0;
    let q = 1;
    let max = Math.abs(a[0][1]);
    for (const [i, j] of [
      [0, 2],
      [1, 2],
    ]) {
      if (Math.abs(a[i][j]) > max) {
        max = Math.abs(a[i][j]);
        p = i;
        q = j;
      }
    }
    if (max < 1e-12) break;

    const phi = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]);
    const c = Math.cos(phi);
    const s = Math.sin(phi);
    const G = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
    G[p][p] = c;
    G[q][q] = c;
    G[p][q] = s;
    G[q][p] = -s;

    a = matMul(matMul(matT(G), a), G);
    v = matMul(v, G);
  }

  const vals = [a[0][0], a[1][1], a[2][2]];
  const order = [0, 1, 2].sort((i, j) => vals[j] - vals[i]);
  return {
    values: order.map((i) => vals[i]),
    vectors: order.map((i) => ({
      x: v[0][i],
      y: v[1][i],
      z: v[2][i],
    })),
  };
}

// SVD through the symmetric eigendecomposition A^T A.
export function svd3(A) {
  const At = transpose3(A);
  const eig = jacobiEigenSymmetric3(multiply3(At, A));
  const sigmas = eig.values.map((v) => Math.sqrt(Math.max(0, v)));
  const u = eig.vectors.map((vec, i) => {
    const av = apply3(A, vec);
    const s = sigmas[i];
    if (s <= 1e-7) return { x: 0, y: 0, z: 0 };
    return { x: av.x / s, y: av.y / s, z: av.z / s };
  });

  return {
    sigma1: sigmas[0],
    sigma2: sigmas[1],
    sigma3: sigmas[2],
    sigmas,
    vectors: eig.vectors,
    u,
    conditionNumber: sigmas[2] > 1e-7 ? sigmas[0] / sigmas[2] : Infinity,
  };
}

// Real / complex roots of the characteristic cubic det(lambda I - A) = 0.
export function eigenvalues3(A) {
  const tr = trace3(A);
  const a = -tr;
  const b =
    A[0] * A[4] +
    A[0] * A[8] +
    A[4] * A[8] -
    A[1] * A[3] -
    A[2] * A[6] -
    A[5] * A[7];
  const c = -det3(A);
  const shift = -a / 3;
  const p = b - (a * a) / 3;
  const q = (2 * a * a * a) / 27 - (a * b) / 3 + c;
  const disc = (q * q) / 4 + (p * p * p) / 27;

  let values;
  let isAllReal = false;

  if (disc > 1e-10) {
    const sq = Math.sqrt(disc);
    const u = Math.cbrt(-q / 2 + sq) + Math.cbrt(-q / 2 - sq);
    const re = -u / 2 + shift;
    const im = (Math.sqrt(3) * Math.abs(u)) / 2;
    values = [
      { re: u + shift, im: 0 },
      { re, im },
      { re, im: -im },
    ];
  } else if (disc >= -1e-10) {
    const u = Math.cbrt(-q / 2);
    values = [
      { re: 2 * u + shift, im: 0 },
      { re: -u + shift, im: 0 },
      { re: -u + shift, im: 0 },
    ];
    isAllReal = true;
  } else {
    const r = Math.sqrt(-(p * p * p) / 27);
    const phi = Math.acos(clamp01(-q / (2 * r)));
    const m = 2 * Math.sqrt(-p / 3);
    values = [0, 1, 2].map((k) => ({
      re: shift + m * Math.cos((phi + 2 * Math.PI * k) / 3),
      im: 0,
    }));
    isAllReal = true;
  }

  values.sort((x, y) => y.re - x.re);

  // Snap tiny numerical imaginary parts / near-equal repeated roots.
  values = values.map((r) => ({
    re: Math.abs(r.re) < 1e-10 ? 0 : r.re,
    im: Math.abs(r.im) < 1e-10 ? 0 : r.im,
  }));

  return { values, isAllReal };
}

export function classifyMatrix3(A, tol = 2e-3) {
  const sv = svd3(A);
  const rank =
    sv.sigma1 <= tol ? 0 : sv.sigma2 <= tol ? 1 : sv.sigma3 <= tol ? 2 : 3;
  const det = det3(A);
  const At = transpose3(A);
  const orthoErr = maxAbs3(subtract3(multiply3(At, A), IDENTITY3));
  const isOrthogonal = orthoErr < tol * 1.6;
  const isSymmetric = maxAbs3(subtract3(A, At)) < tol;
  const isDiagonal =
    Math.abs(A[1]) < tol &&
    Math.abs(A[2]) < tol &&
    Math.abs(A[3]) < tol &&
    Math.abs(A[5]) < tol &&
    Math.abs(A[6]) < tol &&
    Math.abs(A[7]) < tol;
  const isIdentity = maxAbs3(subtract3(A, IDENTITY3)) < tol;
  const isZero = maxAbs3(A) < tol;
  const isProjection =
    rank < 3 && maxAbs3(subtract3(multiply3(A, A), A)) < Math.max(1e-2, tol * 5);

  const tags = [];
  if (isIdentity) {
    tags.push({ label: 'Единичная', tone: 'accent' });
  } else if (isZero) {
    tags.push({ label: 'Нулевая', tone: 'warn' });
  } else {
    tags.push({
      label: rank === 3 ? 'Обратимая' : `Ранг ${rank}`,
      tone: rank === 3 ? 'accent' : 'warn',
    });
    if (isOrthogonal) {
      tags.push({
        label: det > 0 ? 'Вращение' : 'Отражение',
        tone: det > 0 ? 'emerald' : 'purple',
      });
    }
    if (isProjection) tags.push({ label: 'Проекция', tone: 'purple' });
    if (isSymmetric && !isDiagonal) tags.push({ label: 'Симметричная', tone: 'blue' });
    if (isDiagonal) tags.push({ label: 'Диагональная', tone: 'slate' });
    if (det < -tol) tags.push({ label: 'det < 0', tone: 'coral' });
  }

  return {
    det,
    rank,
    svd: sv,
    isOrthogonal,
    isSymmetric,
    isDiagonal,
    isIdentity,
    isZero,
    isProjection,
    tags,
  };
}

// Rotation matrix around an arbitrary axis (Rodrigues formula).
export function rotationAxis3(axis, deg) {
  const len = Math.hypot(axis.x, axis.y, axis.z);
  if (len < 1e-9) return [...IDENTITY3];
  const x = axis.x / len;
  const y = axis.y / len;
  const z = axis.z / len;
  const t = (deg * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const C = 1 - c;

  return [
    c + x * x * C,
    x * y * C - z * s,
    x * z * C + y * s,
    y * x * C + z * s,
    c + y * y * C,
    y * z * C - x * s,
    z * x * C - y * s,
    z * y * C + x * s,
    c + z * z * C,
  ];
}

// Symmetric part S = (A + A^T) / 2.
export function symmetricPart3(A) {
  return [
    A[0],
    0.5 * (A[1] + A[3]),
    0.5 * (A[2] + A[6]),
    0.5 * (A[3] + A[1]),
    A[4],
    0.5 * (A[5] + A[7]),
    0.5 * (A[6] + A[2]),
    0.5 * (A[7] + A[5]),
    A[8],
  ];
}

// Axial vector of the skew part: K x = k × x, so K = [k]_×.
export function axialVector3(A) {
  return {
    x: 0.5 * (A[7] - A[5]),
    y: 0.5 * (A[2] - A[6]),
    z: 0.5 * (A[3] - A[1]),
  };
}

// Skew-symmetric part K = (A - A^T) / 2. In 3D it is an "infinitesimal
// rotation": K x = k × x is a 90° turn about k, scaled by |k|.
export function skewPart3(A) {
  const k = axialVector3(A);
  return [0, -k.z, k.y, k.z, 0, -k.x, -k.y, k.x, 0];
}

function vCross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function vNormalize(v) {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

// Polar decomposition A = Q P with Q orthogonal and P = sqrt(A^T A) PSD,
// computed from the SVD: A = U S V^T, P = V S V^T, Q = U V^T.
export function polarDecomposition3(A) {
  const svd = svd3(A);
  const s = svd.sigmas;
  const V = svd.vectors;

  const P = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) {
    const v = V[i];
    const w = s[i];
    P[0] += w * v.x * v.x;
    P[1] += w * v.x * v.y;
    P[2] += w * v.x * v.z;
    P[3] += w * v.y * v.x;
    P[4] += w * v.y * v.y;
    P[5] += w * v.y * v.z;
    P[6] += w * v.z * v.x;
    P[7] += w * v.z * v.y;
    P[8] += w * v.z * v.z;
  }

  const scale = Math.max(1e-9, s[0]);
  let u = svd.u.map((v) => ({ x: v.x, y: v.y, z: v.z }));
  if (s[0] <= 1e-7) {
    u = [
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 1, z: 0 },
      { x: 0, y: 0, z: 1 },
    ];
  } else {
    u[0] = vNormalize(u[0]);
    if (s[1] <= 1e-6 * scale) {
      // Rank 1: any unit vector perpendicular to u1 completes the rotation.
      const ref = Math.abs(u[0].x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
      u[1] = vNormalize(vCross(u[0], ref));
    } else {
      u[1] = vNormalize(u[1]);
    }
    if (s[2] <= 1e-6 * scale) {
      u[2] = vNormalize(vCross(u[0], u[1]));
    } else {
      u[2] = vNormalize(u[2]);
    }
  }

  const Q = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) {
    Q[0] += u[i].x * V[i].x;
    Q[1] += u[i].x * V[i].y;
    Q[2] += u[i].x * V[i].z;
    Q[3] += u[i].y * V[i].x;
    Q[4] += u[i].y * V[i].y;
    Q[5] += u[i].y * V[i].z;
    Q[6] += u[i].z * V[i].x;
    Q[7] += u[i].z * V[i].y;
    Q[8] += u[i].z * V[i].z;
  }

  const detQ = det3(Q);
  const isReflection = detQ < 0;
  let angle = 0;
  let axis = { x: 0, y: 0, z: 1 };

  if (!isReflection) {
    angle = Math.acos(clamp01((Q[0] + Q[4] + Q[8] - 1) / 2));
    if (angle > 1e-4) {
      if (angle < Math.PI - 1e-4) {
        axis = vNormalize({
          x: (Q[7] - Q[5]) / 2,
          y: (Q[2] - Q[6]) / 2,
          z: (Q[3] - Q[1]) / 2,
        });
      } else {
        // Near 180° the skew part vanishes; take the dominant column of Q + I.
        const cols = [
          { x: Q[0] + 1, y: Q[3], z: Q[6] },
          { x: Q[1], y: Q[4] + 1, z: Q[7] },
          { x: Q[2], y: Q[5], z: Q[8] + 1 },
        ];
        const best = cols.reduce((a, b) =>
          Math.hypot(b.x, b.y, b.z) > Math.hypot(a.x, a.y, a.z) ? b : a
        );
        axis = vNormalize(best);
      }
    }
  }

  return { P, Q, svd, detQ, angle, axis, isReflection };
}
