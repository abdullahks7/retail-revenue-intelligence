/**
 * Price-elasticity estimation (log-log demand model) and what-if projection.
 *
 *   ln Q_t = a + ε·ln P_t + κ·(ln P_t)² + λ·promo_t + μ·ln M_t
 *            + τ·t + Σ Fourier(yearly) + Σ day-of-week dummies + u_t
 *
 * P_t is a price index (paid price / reference price), so ε is the own-price
 * elasticity at the reference price and κ lets elasticity steepen as price
 * rises (dlnQ/dlnP = ε + 2κ·lnP). λ captures promo display/feature lift
 * beyond the price cut itself; μ is the marketing-spend elasticity.
 */
import { ols, type OLSResult } from './regression';

export interface ElasticityInput {
  units: ArrayLike<number>;
  priceIndex: ArrayLike<number>;
  promo: ArrayLike<number>;
  marketing: ArrayLike<number>;
  /** Day index (0-based) of each observation, used for trend/seasonality. */
  day: ArrayLike<number>;
  /** Day-of-week (0-6) of each observation. */
  dow: ArrayLike<number>;
  /** Optional extra controls, e.g. known holiday/event dummies. */
  controls?: Record<string, ArrayLike<number>>;
}

export interface ElasticityModel {
  elasticity: number;
  elasticityCI: [number, number];
  curvature: number;
  promoLift: number;
  marketingElasticity: number;
  r2: number;
  n: number;
  /** Observations removed as outliers by robust trimming. */
  trimmed: number;
  fit: OLSResult;
}

export interface EstimateOptions {
  /** Drop |standardised residual| > threshold and refit once (robust trimming). Default 3. */
  trim?: number | false;
}

export function estimateElasticity(input: ElasticityInput, opts: EstimateOptions = {}): ElasticityModel {
  const rows: number[][] = [];
  const y: number[] = [];
  const controls = Object.entries(input.controls ?? {}).filter(([, v]) => {
    let s = 0;
    for (let i = 0; i < v.length; i++) s += v[i];
    return s > 0; // drop all-zero dummies (would make X'X singular)
  });
  const names = ['const', 'lnP', 'lnP2', 'promo', 'lnM', 'trend', 'sin1', 'cos1', 'sin2', 'cos2', 'sin3', 'cos3', 'dow1', 'dow2', 'dow3', 'dow4', 'dow5', 'dow6', ...controls.map(([k]) => k)];
  for (let i = 0; i < input.units.length; i++) {
    const q = input.units[i];
    const p = input.priceIndex[i];
    const m = input.marketing[i];
    if (!(q > 0) || !(p > 0) || !(m > 0)) continue;
    const lp = Math.log(p);
    const t = input.day[i];
    const w = (2 * Math.PI * t) / 365.25;
    const row = [1, lp, lp * lp, input.promo[i], Math.log(m), t / 365, Math.sin(w), Math.cos(w), Math.sin(2 * w), Math.cos(2 * w), Math.sin(3 * w), Math.cos(3 * w)];
    for (let d = 1; d <= 6; d++) row.push(input.dow[i] === d ? 1 : 0);
    for (const [, v] of controls) row.push(v[i]);
    rows.push(row);
    y.push(Math.log(q));
  }
  let fit = ols(rows, y, names);
  const trim = opts.trim ?? 3;
  let trimmed = 0;
  if (trim) {
    const keepRows: number[][] = [];
    const keepY: number[] = [];
    for (let i = 0; i < rows.length; i++) {
      if (Math.abs(y[i] - fit.fitted[i]) / fit.sigma <= trim) {
        keepRows.push(rows[i]);
        keepY.push(y[i]);
      }
    }
    trimmed = rows.length - keepRows.length;
    if (trimmed > 0 && keepRows.length > names.length + 10) fit = ols(keepRows, keepY, names);
  }
  const e = fit.get('lnP');
  return {
    elasticity: e.coef,
    elasticityCI: e.ci95,
    curvature: fit.get('lnP2').coef,
    promoLift: fit.get('promo').coef,
    marketingElasticity: fit.get('lnM').coef,
    r2: fit.r2,
    n: fit.n,
    trimmed,
    fit,
  };
}

export interface Baseline {
  /** Average daily units at the reference price. */
  units: number;
  /** Average realised unit price. */
  price: number;
  /** Average unit cost. */
  unitCost: number;
  /** Average daily marketing spend attributed to the selection. */
  marketing: number;
}

export interface Scenario {
  priceChangePct: number;
  promoDepthPct: number;
  marketingChangePct: number;
}

export interface Projection {
  price: number;
  units: number;
  revenue: number;
  grossProfit: number;
  marginPct: number;
  marketing: number;
  contribution: number;
}

/** Typical promo depth in the training data; promo lift scales up to this depth. */
export const TYPICAL_PROMO_DEPTH = 20;

export function project(model: Pick<ElasticityModel, 'elasticity' | 'curvature' | 'promoLift' | 'marketingElasticity'>, base: Baseline, s: Scenario): Projection {
  const r = (1 + s.priceChangePct / 100) * (1 - s.promoDepthPct / 100);
  const lr = Math.log(Math.max(1e-6, r));
  const promoScale = Math.min(1, s.promoDepthPct / TYPICAL_PROMO_DEPTH);
  const mRatio = Math.max(1e-6, 1 + s.marketingChangePct / 100);
  const lnLift = model.elasticity * lr + model.curvature * lr * lr + model.promoLift * promoScale + model.marketingElasticity * Math.log(mRatio);
  const units = base.units * Math.exp(lnLift);
  const price = base.price * r;
  const revenue = units * price;
  const grossProfit = units * (price - base.unitCost);
  const marketing = base.marketing * mRatio;
  return {
    price,
    units,
    revenue,
    grossProfit,
    marginPct: revenue > 0 ? (100 * grossProfit) / revenue : 0,
    marketing,
    contribution: grossProfit - marketing,
  };
}

export interface CurvePoint extends Projection {
  priceChangePct: number;
}

/** Sweep list-price change and locate revenue- and profit-maximising points. */
export function priceCurve(
  model: Pick<ElasticityModel, 'elasticity' | 'curvature' | 'promoLift' | 'marketingElasticity'>,
  base: Baseline,
  s: Omit<Scenario, 'priceChangePct'>,
  range: [number, number] = [-40, 40],
  step = 1,
): { points: CurvePoint[]; revenueMax: CurvePoint; profitMax: CurvePoint } {
  const points: CurvePoint[] = [];
  for (let pc = range[0]; pc <= range[1] + 1e-9; pc += step) {
    points.push({ priceChangePct: pc, ...project(model, base, { ...s, priceChangePct: pc }) });
  }
  const revenueMax = points.reduce((a, b) => (b.revenue > a.revenue ? b : a));
  const profitMax = points.reduce((a, b) => (b.grossProfit > a.grossProfit ? b : a));
  return { points, revenueMax, profitMax };
}
