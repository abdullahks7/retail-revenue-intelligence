/** Minimal dense linear algebra for small systems (p < ~50). */

export type Matrix = number[][];

export function zeros(r: number, c: number): Matrix {
  return Array.from({ length: r }, () => new Array<number>(c).fill(0));
}

/** X^T X and X^T y in one pass. */
export function normalEquations(X: Matrix, y: ArrayLike<number>): { xtx: Matrix; xty: number[] } {
  const p = X[0]?.length ?? 0;
  const xtx = zeros(p, p);
  const xty = new Array<number>(p).fill(0);
  for (let i = 0; i < X.length; i++) {
    const row = X[i];
    const yi = y[i];
    for (let a = 0; a < p; a++) {
      const ra = row[a];
      if (ra === 0) continue;
      xty[a] += ra * yi;
      for (let b = a; b < p; b++) xtx[a][b] += ra * row[b];
    }
  }
  for (let a = 0; a < p; a++) for (let b = 0; b < a; b++) xtx[a][b] = xtx[b][a];
  return { xtx, xty };
}

/**
 * Inverse via Gauss–Jordan elimination with partial pivoting.
 * A tiny ridge is added on near-singular pivots so collinear designs degrade gracefully.
 */
export function invert(A: Matrix): Matrix {
  const n = A.length;
  const M = A.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    [M[col], M[piv]] = [M[piv], M[col]];
    if (Math.abs(M[col][col]) < 1e-12) M[col][col] = 1e-12;
    const d = M[col][col];
    for (let j = 0; j < 2 * n; j++) M[col][j] /= d;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col];
      if (f === 0) continue;
      for (let j = 0; j < 2 * n; j++) M[r][j] -= f * M[col][j];
    }
  }
  return M.map((row) => row.slice(n));
}

export function matVec(A: Matrix, v: ArrayLike<number>): number[] {
  return A.map((row) => row.reduce((s, x, j) => s + x * v[j], 0));
}
