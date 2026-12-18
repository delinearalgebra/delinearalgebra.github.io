// SVD for image matrices.
//
// A photo is just a matrix of pixel intensities, so the same singular value
// decomposition from the 2D lab applies: A = U Σ Vᵀ. Keeping only the first k
// singular triplets gives the best possible rank-k approximation in the
// Frobenius norm — the mathematical reason behind image compression.
//
// The routine below is a one-sided Jacobi SVD. It is short, numerically stable
// and fast enough for the ~200×200 matrices used by the interactive preview.

const DEFAULT_SWEEPS = 20;
const CONVERGENCE = 1e-10;

function dot(a, b, len) {
  let sum = 0;
  for (let i = 0; i < len; i++) sum += a[i] * b[i];
  return sum;
}

/**
 * One-sided Jacobi SVD of a matrix stored as an array of columns.
 *
 * @param {Float64Array[]} cols  n columns, each of length m
 * @param {number} m             rows
 * @param {number} n             columns
 * @returns {{S: Float64Array, U: Float64Array[], V: Float64Array[], rank: number}}
 *          singular values in descending order, with matching left/right vectors
 */
export function svdColumns(cols, m, n, maxSweeps = DEFAULT_SWEEPS) {
  const U = cols.map((c) => Float64Array.from(c));
  const V = [];
  for (let j = 0; j < n; j++) {
    const v = new Float64Array(n);
    v[j] = 1;
    V.push(v);
  }

  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    let off = 0;
    for (let p = 0; p < n - 1; p++) {
      const up = U[p];
      for (let q = p + 1; q < n; q++) {
        const uq = U[q];
        const alpha = dot(up, up, m);
        const beta = dot(uq, uq, m);
        if (alpha < 1e-24 || beta < 1e-24) continue;
        const gamma = dot(up, uq, m);
        const ratio = Math.abs(gamma) / Math.sqrt(alpha * beta);
        if (ratio > off) off = ratio;
        if (ratio < CONVERGENCE) continue;

        const zeta = (beta - alpha) / (2 * gamma);
        const sign = zeta >= 0 ? 1 : -1;
        const t = sign / (Math.abs(zeta) + Math.sqrt(1 + zeta * zeta));
        const c = 1 / Math.sqrt(1 + t * t);
        const s = c * t;

        for (let i = 0; i < m; i++) {
          const a = up[i];
          const b = uq[i];
          up[i] = c * a - s * b;
          uq[i] = s * a + c * b;
        }
        const vp = V[p];
        const vq = V[q];
        for (let i = 0; i < n; i++) {
          const a = vp[i];
          const b = vq[i];
          vp[i] = c * a - s * b;
          vq[i] = s * a + c * b;
        }
      }
    }
    if (off < CONVERGENCE) break;
  }

  const order = [];
  for (let j = 0; j < n; j++) {
    order.push({ j, sigma: Math.sqrt(dot(U[j], U[j], m)) });
  }
  order.sort((a, b) => b.sigma - a.sigma);

  const S = new Float64Array(n);
  const sortedU = new Array(n);
  const sortedV = new Array(n);
  let rank = 0;
  const maxRank = Math.min(m, n);
  const cutoff = (order[0]?.sigma || 0) * 1e-9;
  for (let k = 0; k < n; k++) {
    const { j, sigma } = order[k];
    S[k] = sigma;
    const u = U[j];
    if (sigma > 1e-12) {
      for (let i = 0; i < m; i++) u[i] /= sigma;
    } else {
      u.fill(0);
    }
    sortedU[k] = u;
    sortedV[k] = V[j];
    if (k < maxRank && sigma > cutoff && sigma > 1e-12) rank++;
  }

  return { S, U: sortedU, V: sortedV, rank };
}

/**
 * Decompose RGBA pixels into one or three channels and run the SVD on each.
 * Pixel columns are extracted once so the Jacobi rotations work on contiguous
 * arrays.
 */
export function decomposeImageData(imageData, { grayscale = false } = {}) {
  const { width: w, height: h, data } = imageData;
  const m = h;
  const n = w;
  const channelCount = grayscale ? 1 : 3;
  const channels = [];

  for (let c = 0; c < channelCount; c++) {
    const cols = [];
    for (let x = 0; x < n; x++) cols.push(new Float64Array(m));
    for (let y = 0; y < m; y++) {
      const row = y * w * 4;
      for (let x = 0; x < n; x++) {
        const i = row + x * 4;
        let value;
        if (grayscale) {
          value = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
        } else {
          value = data[i + c];
        }
        cols[x][y] = value;
      }
    }
    const svd = svdColumns(cols, m, n);
    let energy = 0;
    for (let k = 0; k < svd.rank; k++) energy += svd.S[k] * svd.S[k];
    channels.push({ ...svd, energy, cols });
  }

  const rank = Math.max(...channels.map((ch) => ch.rank));
  const totalEnergy = channels.reduce((sum, ch) => sum + ch.energy, 0);
  return { width: w, height: h, channels, rank, totalEnergy, grayscale };
}

/**
 * Incremental rank-k reconstruction. Moving the slider by a few ranks only
 * adds or removes those outer products instead of recomputing the whole image.
 */
export class ImageReconstructor {
  constructor(decomposition) {
    this.decomp = decomposition;
    this.width = decomposition.width;
    this.height = decomposition.height;
    this.channelCount = decomposition.channels.length;
    this.buffers = decomposition.channels.map(
      () => new Float32Array(this.width * this.height)
    );
    this.rank = 0;
    this.imageData = new ImageData(this.width, this.height);
  }

  setRank(target) {
    const max = this.decomp.rank;
    const next = Math.max(0, Math.min(max, Math.round(target)));
    if (next === this.rank) return this.imageData;
    const { width, height, channels } = this.decomp;
    const from = Math.min(next, this.rank);
    const to = Math.max(next, this.rank);
    const sign = next > this.rank ? 1 : -1;

    for (let j = from; j < to; j++) {
      for (let c = 0; c < this.channelCount; c++) {
        const ch = channels[c];
        const sigma = ch.S[j];
        if (!(sigma > 0)) continue;
        const u = ch.U[j];
        const v = ch.V[j];
        const buf = this.buffers[c];
        for (let y = 0; y < height; y++) {
          const su = sigma * u[y];
          if (su === 0) continue;
          const row = y * width;
          for (let x = 0; x < width; x++) {
            buf[row + x] += sign * su * v[x];
          }
        }
      }
    }
    this.rank = next;
    this._paint();
    return this.imageData;
  }

  _paint() {
    const { width, height } = this;
    const out = this.imageData.data;
    const buffers = this.buffers;
    for (let i = 0, p = 0; i < width * height; i++, p += 4) {
      if (this.channelCount === 1) {
        const value = buffers[0][i];
        out[p] = value;
        out[p + 1] = value;
        out[p + 2] = value;
      } else {
        out[p] = buffers[0][i];
        out[p + 1] = buffers[1][i];
        out[p + 2] = buffers[2][i];
      }
      out[p + 3] = 255;
    }
  }

  /** Mean squared error against the source pixels, used for PSNR. */
  mseAgainst(sourceData) {
    const { width, height } = this;
    const channels = this.channelCount;
    let sum = 0;
    let count = 0;
    for (let i = 0, p = 0; i < width * height; i++, p += 4) {
      for (let c = 0; c < channels; c++) {
        const diff = this.buffers[c][i] - sourceData[p + c];
        sum += diff * diff;
        count++;
      }
    }
    return count ? sum / count : 0;
  }
}

/** Kept energy of the first k singular triplets, averaged over channels. */
export function keptEnergy(decomposition, k) {
  if (!decomposition.totalEnergy) return 0;
  let energy = 0;
  for (const ch of decomposition.channels) {
    const upto = Math.min(k, ch.rank);
    for (let j = 0; j < upto; j++) energy += ch.S[j] * ch.S[j];
  }
  return energy / decomposition.totalEnergy;
}

/** Bytes needed for a rank-k factorization versus the full pixel matrix. */
export function storageRatio(k, width, height) {
  const full = width * height;
  if (!full) return 0;
  return (k * (width + height + 1)) / full;
}
