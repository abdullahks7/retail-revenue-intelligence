import { invert, matVec, normalEquations, type Matrix } from './linalg';

export interface OLSResult {
  names: string[];
  coef: number[];
  se: number[];
  t: number[];
  r2: number;
  adjR2: number;
  sigma: number;
  n: number;
  p: number;
  fitted: number[];
  /** Look up a coefficient by name. */
  get(name: string): { coef: number; se: number; t: number; ci95: [number, number] };
}

/**
 * Ordinary least squares with classical standard errors.
 * X should already include an intercept column if one is wanted (see `withIntercept`).
 */
export function ols(X: Matrix, y: ArrayLike<number>, names?: string[]): OLSResult {
  const n = X.length;
  const p = X[0]?.length ?? 0;
  if (n <= p) throw new Error(`OLS needs more rows (${n}) than columns (${p})`);
  const { xtx, xty } = normalEquations(X, y);
  const inv = invert(xtx);
  const coef = matVec(inv, xty);
  const fitted = X.map((row) => row.reduce((s, x, j) => s + x * coef[j], 0));
  let mean = 0;
  for (let i = 0; i < n; i++) mean += y[i];
  mean /= n;
  let sse = 0;
  let sst = 0;
  for (let i = 0; i < n; i++) {
    sse += (y[i] - fitted[i]) ** 2;
    sst += (y[i] - mean) ** 2;
  }
  const dof = n - p;
  const sigma2 = sse / dof;
  const se = inv.map((row, j) => Math.sqrt(Math.max(0, row[j] * sigma2)));
  const t = coef.map((c, j) => (se[j] > 0 ? c / se[j] : 0));
  const r2 = sst > 0 ? 1 - sse / sst : 0;
  const adjR2 = 1 - (1 - r2) * ((n - 1) / dof);
  const nm = names ?? coef.map((_, j) => `x${j}`);
  return {
    names: nm,
    coef,
    se,
    t,
    r2,
    adjR2,
    sigma: Math.sqrt(sigma2),
    n,
    p,
    fitted,
    get(name: string) {
      const j = nm.indexOf(name);
      if (j < 0) throw new Error(`Unknown coefficient ${name}`);
      return { coef: coef[j], se: se[j], t: t[j], ci95: [coef[j] - 1.96 * se[j], coef[j] + 1.96 * se[j]] };
    },
  };
}

export function withIntercept(X: Matrix): Matrix {
  return X.map((row) => [1, ...row]);
}

/** Simple univariate regression helper: y = a + b x. */
export function linearFit(x: ArrayLike<number>, y: ArrayLike<number>): { intercept: number; slope: number; r2: number } {
  const n = x.length;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    sx += x[i];
    sy += y[i];
  }
  const mx = sx / n;
  const my = sy / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  const slope = sxx > 0 ? sxy / sxx : 0;
  return { intercept: my - slope * mx, slope, r2: sxx > 0 && syy > 0 ? (sxy * sxy) / (sxx * syy) : 0 };
}
