/**
 * Holt–Winters triple exponential smoothing — additive error, (damped) additive
 * trend, and one OR MORE additive seasonal components.
 *
 * With a single period this is the classical ETS(A,Ad,A) model. With
 * periods = [7, 365] it is Taylor's (2003) double-seasonal Holt–Winters, which
 * captures day-of-week and day-of-year patterns from daily data.
 *
 * Error-correction form (t = 0..n-1, m_i = seasonal periods):
 *   ŷ_t     = ℓ_{t-1} + φ b_{t-1} + Σ_i s_i[t - m_i]
 *   e_t     = y_t − ŷ_t
 *   ℓ_t     = ℓ_{t-1} + φ b_{t-1} + α e_t
 *   b_t     = φ b_{t-1} + β e_t
 *   s_i[t]  = s_i[t − m_i] + γ_i e_t
 *
 * h-step forecast variance (Hyndman et al., 2008, class 1 models):
 *   Var(h) = σ² · (1 + Σ_{j=1}^{h−1} c_j²),
 *   c_j    = α + β(φ + … + φ^j) + Σ_i γ_i · 1[j mod m_i = 0]
 */
import { linearFit, ols } from './regression';
import { nelderMead } from './optimize';

export interface HWParams {
  alpha: number;
  beta: number;
  gammas: number[];
  phi: number;
}

export interface HWOptions {
  /** Fixed parameters (skip optimisation for any provided). */
  params?: Partial<HWParams>;
  /** Fourier harmonics used to initialise long (>= 60) seasonal periods. */
  harmonics?: number;
  /** Optimise phi (damping). Default true. */
  damped?: boolean;
  maxIter?: number;
}

export interface HWFit {
  periods: number[];
  params: HWParams;
  level: number;
  trend: number;
  /** Seasonal state per component; index (t mod m) holds latest estimate for that phase. */
  seasonals: number[][];
  fitted: number[];
  residuals: number[];
  sse: number;
  sigma: number;
  n: number;
}

export interface HWForecast {
  mean: number[];
  lower80: number[];
  upper80: number[];
  lower95: number[];
  upper95: number[];
}

const Z80 = 1.2815515655446004;
const Z95 = 1.959963984540054;

interface InitState {
  level: number;
  trend: number;
  seasonals: number[][];
}

/**
 * Heuristic initial states from a regression on the training data:
 * y = a + b·t + Σ seasonal terms. Short periods use dummies; long periods
 * use a low-order Fourier series so 365 states are smooth, not noisy.
 */
export function initialStates(y: number[], periods: number[], harmonics = 4): InitState {
  const n = y.length;
  const short = periods.filter((m) => m < 60);
  const long = periods.filter((m) => m >= 60);
  const names: string[] = ['const', 't'];
  const rows: number[][] = [];
  for (let t = 0; t < n; t++) {
    const row = [1, t];
    for (const m of short) for (let k = 1; k < m; k++) row.push(t % m === k ? 1 : 0);
    for (const m of long) {
      for (let k = 1; k <= harmonics; k++) {
        row.push(Math.sin((2 * Math.PI * k * t) / m), Math.cos((2 * Math.PI * k * t) / m));
      }
    }
    rows.push(row);
  }
  for (const m of short) for (let k = 1; k < m; k++) names.push(`d${m}_${k}`);
  for (const m of long) for (let k = 1; k <= harmonics; k++) names.push(`s${m}_${k}`, `c${m}_${k}`);

  if (n <= rows[0].length + 2) {
    // Too little data for the regression: fall back to a simple linear fit.
    const lf = linearFit(
      y.map((_, i) => i),
      y,
    );
    return { level: lf.intercept, trend: lf.slope, seasonals: periods.map((m) => new Array<number>(m).fill(0)) };
  }
  const fit = ols(rows, y, names);
  const c = fit.coef;
  let idx = 2;
  const seasonals: number[][] = [];
  const byPeriod = new Map<number, number[]>();
  for (const m of short) {
    const s = new Array<number>(m).fill(0);
    for (let k = 1; k < m; k++) s[k] = c[idx++];
    const mu = s.reduce((a, b) => a + b, 0) / m;
    byPeriod.set(
      m,
      s.map((v) => v - mu),
    );
    // Push the dummy mean into the level so components stay centred.
    c[0] += mu;
  }
  for (const m of long) {
    const s = new Array<number>(m).fill(0);
    for (let k = 1; k <= harmonics; k++) {
      const a = c[idx++];
      const b = c[idx++];
      for (let j = 0; j < m; j++) s[j] += a * Math.sin((2 * Math.PI * k * j) / m) + b * Math.cos((2 * Math.PI * k * j) / m);
    }
    byPeriod.set(m, s);
  }
  for (const m of periods) seasonals.push(byPeriod.get(m) ?? new Array<number>(m).fill(0));
  // Level "just before" t=0.
  return { level: c[0] - c[1], trend: c[1], seasonals };
}

function run(y: number[], periods: number[], p: HWParams, init: InitState, keep: boolean) {
  let level = init.level;
  let trend = init.trend;
  const seas = init.seasonals.map((s) => s.slice());
  const fitted = keep ? new Array<number>(y.length) : [];
  const residuals = keep ? new Array<number>(y.length) : [];
  let sse = 0;
  const burn = Math.min(periods[0] ?? 0, Math.floor(y.length / 4));
  const k = periods.length;
  for (let t = 0; t < y.length; t++) {
    let s = 0;
    for (let i = 0; i < k; i++) s += seas[i][t % periods[i]];
    const yhat = level + p.phi * trend + s;
    const e = y[t] - yhat;
    if (t >= burn) sse += e * e;
    if (keep) {
      fitted[t] = yhat;
      residuals[t] = e;
    }
    const newLevel = level + p.phi * trend + p.alpha * e;
    trend = p.phi * trend + p.beta * e;
    level = newLevel;
    for (let i = 0; i < k; i++) seas[i][t % periods[i]] += p.gammas[i] * e;
  }
  return { level, trend, seasonals: seas, fitted, residuals, sse, burn };
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const logit = (p: number) => Math.log(p / (1 - p));

/** Map unconstrained vector -> admissible parameters (0<α<1, 0<β<α, Σγ<1−α, 0.8≤φ≤0.98). */
function decode(u: number[], k: number, damped: boolean, fixed: Partial<HWParams>): HWParams {
  const alpha = fixed.alpha ?? 0.001 + 0.989 * sigmoid(u[0]);
  const beta = fixed.beta ?? alpha * 0.5 * sigmoid(u[1]);
  const gammas = fixed.gammas ?? Array.from({ length: k }, (_, i) => ((1 - alpha) / k) * 0.99 * sigmoid(u[2 + i]));
  const phi = fixed.phi ?? (damped ? 0.8 + 0.18 * sigmoid(u[2 + k]) : 1);
  return { alpha, beta, gammas, phi };
}

export function fitHoltWinters(series: ArrayLike<number>, periods: number[], opts: HWOptions = {}): HWFit {
  const y = Array.from(series);
  const n = y.length;
  // Short periods need two full cycles; long (Fourier-initialised) periods need one cycle + a month.
  const usable = periods.filter((m) => m >= 2 && (m < 60 ? n >= 2 * m : n >= m + 30));
  const ps = usable.length ? usable : [];
  const init = initialStates(y, ps, opts.harmonics ?? 4);
  const k = ps.length;
  const damped = opts.damped ?? true;
  const fixed = opts.params ?? {};
  const u0 = [logit(0.2), logit(0.1), ...Array.from({ length: k }, () => logit(0.15)), logit(0.6)];
  const objective = (u: number[]) => {
    const p = decode(u, k, damped, fixed);
    const r = run(y, ps, p, init, false);
    return Number.isFinite(r.sse) ? r.sse : 1e300;
  };
  const allFixed = fixed.alpha !== undefined && fixed.beta !== undefined && fixed.gammas !== undefined && (!damped || fixed.phi !== undefined);
  const best = allFixed ? { x: u0 } : nelderMead(objective, u0, { maxIter: opts.maxIter ?? 400, step: 1 });
  const params = decode(best.x, k, damped, fixed);
  const r = run(y, ps, params, init, true);
  const nParams = 2 + k + (damped ? 1 : 0) + 2;
  const dof = Math.max(1, n - r.burn - nParams);
  return {
    periods: ps,
    params,
    level: r.level,
    trend: r.trend,
    seasonals: r.seasonals,
    fitted: r.fitted,
    residuals: r.residuals,
    sse: r.sse,
    sigma: Math.sqrt(r.sse / dof),
    n,
  };
}

export function forecastHoltWinters(fit: HWFit, h: number): HWForecast {
  const { level, trend, seasonals, periods, params, sigma, n } = fit;
  const { alpha, beta, gammas, phi } = params;
  const mean: number[] = [];
  const lower80: number[] = [];
  const upper80: number[] = [];
  const lower95: number[] = [];
  const upper95: number[] = [];
  let phiSum = 0;
  let cumC2 = 0; // Σ_{j=1}^{h-1} c_j²
  let phiPow = 1;
  let phiSumC = 0;
  for (let step = 1; step <= h; step++) {
    phiPow *= phi;
    phiSum += phiPow;
    const t = n - 1 + step;
    let s = 0;
    for (let i = 0; i < periods.length; i++) s += seasonals[i][t % periods[i]];
    const mu = level + phiSum * trend + s;
    const sd = sigma * Math.sqrt(1 + cumC2);
    mean.push(mu);
    lower80.push(mu - Z80 * sd);
    upper80.push(mu + Z80 * sd);
    lower95.push(mu - Z95 * sd);
    upper95.push(mu + Z95 * sd);
    // c_j for j = step, used by the next horizon.
    phiSumC += Math.pow(phi, step);
    let c = alpha + beta * phiSumC;
    for (let i = 0; i < periods.length; i++) if (step % periods[i] === 0) c += gammas[i];
    cumC2 += c * c;
  }
  return { mean, lower80, upper80, lower95, upper95 };
}

/** Seasonal-naive benchmark: repeat the last observed season of length m. */
export function seasonalNaive(series: ArrayLike<number>, m: number, h: number): number[] {
  const n = series.length;
  const out: number[] = [];
  for (let i = 0; i < h; i++) out.push(series[n - m + (i % m)]);
  return out;
}
