/**
 * K-means clustering (Lloyd's algorithm) with k-means++ seeding, multiple
 * restarts, and silhouette scoring. Points are dense row vectors.
 */
import { mulberry32, type Rng } from './random';

export interface KMeansResult {
  k: number;
  centroids: number[][];
  labels: Int32Array;
  inertia: number;
  iterations: number;
  sizes: number[];
}

export interface KMeansOptions {
  seed?: number;
  maxIter?: number;
  nInit?: number;
  tol?: number;
}

function sqDist(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return s;
}

/** k-means++: first centre uniformly, then proportional to D(x)². */
export function kmeansPlusPlus(points: number[][], k: number, rng: Rng): number[][] {
  const n = points.length;
  const centroids: number[][] = [points[Math.floor(rng() * n)].slice()];
  const d2 = new Float64Array(n).fill(Infinity);
  while (centroids.length < k) {
    const last = centroids[centroids.length - 1];
    let total = 0;
    for (let i = 0; i < n; i++) {
      const d = sqDist(points[i], last);
      if (d < d2[i]) d2[i] = d;
      total += d2[i];
    }
    if (total === 0) {
      centroids.push(points[Math.floor(rng() * n)].slice());
      continue;
    }
    let r = rng() * total;
    let chosen = n - 1;
    for (let i = 0; i < n; i++) {
      r -= d2[i];
      if (r <= 0) {
        chosen = i;
        break;
      }
    }
    centroids.push(points[chosen].slice());
  }
  return centroids;
}

function lloyd(points: number[][], init: number[][], maxIter: number, tol: number): KMeansResult {
  const n = points.length;
  const k = init.length;
  const dim = points[0].length;
  let centroids = init.map((c) => c.slice());
  const labels = new Int32Array(n);
  let inertia = 0;
  let iter = 0;
  for (; iter < maxIter; iter++) {
    inertia = 0;
    for (let i = 0; i < n; i++) {
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < k; c++) {
        const d = sqDist(points[i], centroids[c]);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      labels[i] = best;
      inertia += bestD;
    }
    const sums = Array.from({ length: k }, () => new Float64Array(dim));
    const counts = new Array<number>(k).fill(0);
    for (let i = 0; i < n; i++) {
      const l = labels[i];
      counts[l]++;
      const p = points[i];
      for (let d = 0; d < dim; d++) sums[l][d] += p[d];
    }
    let shift = 0;
    const next = centroids.map((old, c) => {
      if (counts[c] === 0) {
        // Re-seed an empty cluster at the point farthest from its centre.
        let far = 0;
        let farD = -1;
        for (let i = 0; i < n; i++) {
          const d = sqDist(points[i], centroids[labels[i]]);
          if (d > farD) {
            farD = d;
            far = i;
          }
        }
        return points[far].slice();
      }
      const nc = Array.from(sums[c], (s) => s / counts[c]);
      shift += sqDist(old, nc);
      return nc;
    });
    centroids = next;
    if (shift < tol) {
      iter++;
      break;
    }
  }
  // Final assignment against final centroids.
  inertia = 0;
  const sizes = new Array<number>(k).fill(0);
  for (let i = 0; i < n; i++) {
    let best = 0;
    let bestD = Infinity;
    for (let c = 0; c < k; c++) {
      const d = sqDist(points[i], centroids[c]);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    labels[i] = best;
    sizes[best]++;
    inertia += bestD;
  }
  return { k, centroids, labels, inertia, iterations: iter, sizes };
}

export function kmeans(points: number[][], k: number, opts: KMeansOptions = {}): KMeansResult {
  if (points.length === 0) throw new Error('kmeans: no points');
  if (k < 1 || k > points.length) throw new Error(`kmeans: invalid k=${k}`);
  const rng = mulberry32(opts.seed ?? 42);
  const nInit = opts.nInit ?? 4;
  let best: KMeansResult | null = null;
  for (let r = 0; r < nInit; r++) {
    const res = lloyd(points, kmeansPlusPlus(points, k, rng), opts.maxIter ?? 100, opts.tol ?? 1e-8);
    if (!best || res.inertia < best.inertia) best = res;
  }
  return best as KMeansResult;
}

/**
 * Mean silhouette coefficient. O(s²) so it is computed on a deterministic
 * random sample of at most `sampleSize` points.
 */
export function silhouette(points: number[][], labels: ArrayLike<number>, k: number, sampleSize = 1200, seed = 7): number {
  const n = points.length;
  let idx = Array.from({ length: n }, (_, i) => i);
  if (n > sampleSize) {
    const rng = mulberry32(seed);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [idx[i], idx[j]] = [idx[j], idx[i]];
    }
    idx = idx.slice(0, sampleSize);
  }
  let total = 0;
  let counted = 0;
  const sums = new Float64Array(k);
  const counts = new Float64Array(k);
  for (const i of idx) {
    sums.fill(0);
    counts.fill(0);
    for (const j of idx) {
      if (i === j) continue;
      const d = Math.sqrt(sqDist(points[i], points[j]));
      sums[labels[j]] += d;
      counts[labels[j]]++;
    }
    const own = labels[i];
    if (counts[own] === 0) continue;
    const a = sums[own] / counts[own];
    let b = Infinity;
    for (let c = 0; c < k; c++) if (c !== own && counts[c] > 0) b = Math.min(b, sums[c] / counts[c]);
    if (!Number.isFinite(b)) continue;
    total += (b - a) / Math.max(a, b);
    counted++;
  }
  return counted ? total / counted : 0;
}

/** Column-wise z-score standardisation; returns scaled points and the parameters. */
export function standardize(points: number[][]): { scaled: number[][]; means: number[]; sds: number[] } {
  const dim = points[0]?.length ?? 0;
  const n = points.length;
  const means = new Array<number>(dim).fill(0);
  const sds = new Array<number>(dim).fill(0);
  for (const p of points) for (let d = 0; d < dim; d++) means[d] += p[d] / n;
  for (const p of points) for (let d = 0; d < dim; d++) sds[d] += (p[d] - means[d]) ** 2 / Math.max(1, n - 1);
  for (let d = 0; d < dim; d++) sds[d] = Math.sqrt(sds[d]) || 1;
  return { scaled: points.map((p) => p.map((x, d) => (x - means[d]) / sds[d])), means, sds };
}
