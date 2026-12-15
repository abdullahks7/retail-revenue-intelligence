import { fitHoltWinters, forecastHoltWinters, seasonalNaive, type HWFit } from '../ml/holtWinters';
import { coverage, mape, rmse, wape } from '../ml/metrics';
import { baseIndex, daily, skuDaily, type DimFilters } from '../data/query';
import type { Dataset } from '../data/types';

export type ForecastMetric = 'revenue' | 'units';

export interface ForecastRequest {
  dims: DimFilters;
  metric: ForecastMetric;
  sku: number | null;
  horizon: number;
  /** Last day of history to use (inclusive). */
  to: number;
  backtest: boolean;
}

export interface BacktestResult {
  mape: number;
  rmse: number;
  wape: number;
  coverage80: number;
  coverage95: number;
  naiveMape: number;
  naiveRmse: number;
  /** 1 - RMSE_model / RMSE_naive (positive = beats seasonal naive). */
  skill: number;
  actual: number[];
}

export interface ForecastResult {
  series: number[]; // full history (0..to)
  historyStart: number; // first day index of series (always 0)
  fit: HWFit;
  /** Day index where the forecast starts (to+1, or to-h+1 when backtesting). */
  forecastStart: number;
  mean: number[];
  lower80: number[];
  upper80: number[];
  lower95: number[];
  upper95: number[];
  backtest: BacktestResult | null;
  periods: number[];
  ms: number;
}

const cache = new Map<string, ForecastResult>();

export function getSeries(ds: Dataset, dims: DimFilters, metric: ForecastMetric, sku: number | null, to: number): number[] {
  const idx = baseIndex(ds, dims);
  if (sku !== null) {
    const s = skuDaily(ds, idx, sku, to);
    return Array.from(metric === 'revenue' ? s.revenue : s.units);
  }
  const d = daily(ds, idx, 0, to);
  return Array.from(metric === 'revenue' ? d.revenue : d.units);
}

/** Weekly seasonality always; a 52-week (364-day) "retail year" once more than a full year of history exists. 364 keeps weekdays and moving holidays such as Black Friday aligned year over year. */
export function choosePeriods(n: number): number[] {
  return n >= 364 + 30 ? [7, 364] : [7];
}

export function runForecast(ds: Dataset, req: ForecastRequest): ForecastResult {
  const key = JSON.stringify(req);
  const hit = cache.get(key);
  if (hit) return hit;
  const t0 = performance.now();
  const series = getSeries(ds, req.dims, req.metric, req.sku, req.to);
  const h = req.horizon;
  const train = req.backtest ? series.slice(0, series.length - h) : series;
  const fit = fitHoltWinters(train, choosePeriods(train.length), { harmonics: 10 });
  const fc = forecastHoltWinters(fit, h);
  const clip = (a: number[]) => a.map((v) => Math.max(0, v));
  let backtest: BacktestResult | null = null;
  if (req.backtest) {
    const actual = series.slice(series.length - h);
    const naive = seasonalNaive(train, 7, h);
    const r = rmse(actual, fc.mean);
    const nr = rmse(actual, naive);
    backtest = {
      mape: mape(actual, fc.mean),
      rmse: r,
      wape: wape(actual, fc.mean),
      coverage80: coverage(actual, fc.lower80, fc.upper80),
      coverage95: coverage(actual, fc.lower95, fc.upper95),
      naiveMape: mape(actual, naive),
      naiveRmse: nr,
      skill: nr > 0 ? 1 - r / nr : 0,
      actual,
    };
  }
  const out: ForecastResult = {
    series,
    historyStart: 0,
    fit,
    forecastStart: train.length,
    mean: clip(fc.mean),
    lower80: clip(fc.lower80),
    upper80: clip(fc.upper80),
    lower95: clip(fc.lower95),
    upper95: clip(fc.upper95),
    backtest,
    periods: fit.periods,
    ms: Math.round(performance.now() - t0),
  };
  if (cache.size > 40) cache.delete(cache.keys().next().value as string);
  cache.set(key, out);
  return out;
}
