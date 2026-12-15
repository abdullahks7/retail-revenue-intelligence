import { estimateElasticity, type Baseline, type ElasticityModel } from '../ml/elasticity';
import { buildCalendar, eventControls, type Calendar, type EventControls } from '../data/generate';
import { baseIndex, categoryDaily, type DimFilters } from '../data/query';
import type { Dataset } from '../data/types';

let calCache: { cal: Calendar; ev: EventControls; key: string } | null = null;

function calendar(ds: Dataset) {
  const key = `${ds.startDate}:${ds.nDays}`;
  if (!calCache || calCache.key !== key) {
    const cal = buildCalendar(ds.startDate, ds.nDays);
    calCache = { cal, ev: eventControls(cal), key };
  }
  return calCache;
}

export const CURVATURE_PRIOR_MEAN = -1;
export const CURVATURE_PRIOR_SD = 0.5;

export interface CategoryPricing {
  category: number;
  model: ElasticityModel;
  /** Unshrunk curvature estimate from OLS. */
  rawCurvature: number;
  baseline: Baseline;
  /** Daily scatter points (ln price index, ln units) for the chart. */
  scatter: [number, number][];
}

const modelCache = new Map<string, CategoryPricing>();

/**
 * Estimate the log-log demand model for a category using the full history up
 * to `to`, then compute a 90-day baseline (units, price, cost, marketing).
 */
export function categoryPricing(ds: Dataset, dims: Omit<DimFilters, 'categories'>, category: number, to: number): CategoryPricing {
  const key = `${dims.regions.join(',')}|${dims.channels.join(',')}|${category}|${to}`;
  const hit = modelCache.get(key);
  if (hit) return hit;
  const idx = baseIndex(ds, { ...dims, categories: [category] });
  const from = 0;
  const cd = categoryDaily(ds, idx, category, from, to);
  const { cal, ev } = calendar(ds);
  const n = to - from + 1;
  const K = ds.categories.length;
  const C = ds.channels.length;
  const promo = new Float64Array(n);
  const marketing = new Float64Array(n);
  const day = new Float64Array(n);
  const dow = new Float64Array(n);
  for (let d = 0; d < n; d++) {
    promo[d] = ds.promo[(d + from) * K + category] > 0 ? 1 : 0;
    let m = 0;
    for (let c = 0; c < C; c++) m += ds.marketing[(d + from) * C + c];
    marketing[d] = m;
    day[d] = d + from;
    dow[d] = cal.info[d + from].dow;
  }
  const sl = <T extends ArrayLike<number>>(a: T) => Array.from(a).slice(from, to + 1);
  const raw = estimateElasticity({
    units: cd.units,
    priceIndex: cd.priceIndex,
    promo,
    marketing,
    day,
    dow,
    controls: {
      bfcm: sl(ev.bfcm),
      decPeak: sl(ev.decPeak),
      xmasWeek: sl(ev.xmasWeek),
      janLull: sl(ev.janLull),
      valentines: sl(ev.valentines),
      mothersDay: sl(ev.mothersDay),
      backToSchool: sl(ev.backToSchool),
      january: sl(ev.january),
      summerSale: sl(ev.summerSale),
    },
  });
  // Empirical-Bayes shrinkage of the (weakly identified) curvature toward a
  // prior of N(-1, 0.5²), then cap at -0.2 so the demand curve stays concave.
  const k = raw.fit.get('lnP2');
  const prior = { mean: CURVATURE_PRIOR_MEAN, sd: CURVATURE_PRIOR_SD };
  const wData = k.se > 0 ? 1 / (k.se * k.se) : 0;
  const wPrior = 1 / (prior.sd * prior.sd);
  const curvature = Math.min(-0.2, (wData * k.coef + wPrior * prior.mean) / (wData + wPrior));
  const model: ElasticityModel = { ...raw, curvature };
  // Baseline: trailing 90 days.
  const b0 = Math.max(0, n - 90);
  let u = 0;
  let rev = 0;
  let cost = 0;
  let mk = 0;
  let catRevAll = 0;
  for (let d = b0; d < n; d++) {
    u += cd.units[d];
    rev += cd.revenue[d];
    cost += cd.cost[d];
    mk += marketing[d];
  }
  // Attribute marketing by the category's revenue share of the whole (filtered) business.
  const allIdx = baseIndex(ds, { ...dims, categories: [] });
  const allCd = categoryDaily(ds, allIdx, -1, b0 + from, to);
  for (let d = 0; d < allCd.revenue.length; d++) catRevAll += allCd.revenue[d];
  const days = n - b0;
  const baseline: Baseline = {
    units: u / days,
    price: u ? rev / u : 0,
    unitCost: u ? cost / u : 0,
    marketing: catRevAll ? ((mk / days) * rev) / catRevAll : 0,
  };
  const scatter: [number, number][] = [];
  for (let d = 0; d < n; d++) if (cd.units[d] > 0 && cd.priceIndex[d] > 0) scatter.push([Math.log(cd.priceIndex[d]), Math.log(cd.units[d])]);
  const out: CategoryPricing = { category, model, rawCurvature: raw.curvature, baseline, scatter };
  if (modelCache.size > 64) modelCache.delete(modelCache.keys().next().value as string);
  modelCache.set(key, out);
  return out;
}
