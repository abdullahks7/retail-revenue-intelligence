/** Forecast accuracy metrics. All ignore non-finite pairs. */

export function rmse(actual: ArrayLike<number>, pred: ArrayLike<number>): number {
  let s = 0;
  let n = 0;
  for (let i = 0; i < actual.length; i++) {
    const e = actual[i] - pred[i];
    if (!Number.isFinite(e)) continue;
    s += e * e;
    n++;
  }
  return n ? Math.sqrt(s / n) : NaN;
}

/** Mean absolute percentage error (%), skipping zero actuals (undefined there). */
export function mape(actual: ArrayLike<number>, pred: ArrayLike<number>): number {
  let s = 0;
  let n = 0;
  for (let i = 0; i < actual.length; i++) {
    if (actual[i] === 0 || !Number.isFinite(pred[i])) continue;
    s += Math.abs((actual[i] - pred[i]) / actual[i]);
    n++;
  }
  return n ? (100 * s) / n : NaN;
}

/** Weighted absolute percentage error (%) — robust for intermittent SKU demand. */
export function wape(actual: ArrayLike<number>, pred: ArrayLike<number>): number {
  let num = 0;
  let den = 0;
  for (let i = 0; i < actual.length; i++) {
    if (!Number.isFinite(pred[i])) continue;
    num += Math.abs(actual[i] - pred[i]);
    den += Math.abs(actual[i]);
  }
  return den ? (100 * num) / den : NaN;
}

/** Share of actuals falling inside [lo, hi] — empirical interval coverage. */
export function coverage(actual: ArrayLike<number>, lo: ArrayLike<number>, hi: ArrayLike<number>): number {
  let inside = 0;
  for (let i = 0; i < actual.length; i++) if (actual[i] >= lo[i] && actual[i] <= hi[i]) inside++;
  return actual.length ? inside / actual.length : NaN;
}

export function mean(xs: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < xs.length; i++) s += xs[i];
  return xs.length ? s / xs.length : NaN;
}

export function std(xs: ArrayLike<number>): number {
  const m = mean(xs);
  let s = 0;
  for (let i = 0; i < xs.length; i++) s += (xs[i] - m) ** 2;
  return xs.length > 1 ? Math.sqrt(s / (xs.length - 1)) : 0;
}

/** Rolling z-score of each point against the trailing `window` points (exclusive). */
export function rollingZ(xs: ArrayLike<number>, window: number): number[] {
  const out = new Array<number>(xs.length).fill(0);
  for (let i = window; i < xs.length; i++) {
    let s = 0;
    let s2 = 0;
    for (let j = i - window; j < i; j++) {
      s += xs[j];
      s2 += xs[j] * xs[j];
    }
    const m = s / window;
    const v = Math.max(0, s2 / window - m * m);
    const sd = Math.sqrt(v * (window / (window - 1)));
    out[i] = sd > 1e-9 ? (xs[i] - m) / sd : 0;
  }
  return out;
}
