import { beforeAll, describe, expect, it } from 'vitest';
import { generateDataset } from './generate';
import { baseIndex, kpis } from './query';
import type { Dataset } from './types';
import { categoryPricing } from '../analytics/pricing';
import { runForecast } from '../analytics/forecast';
import { detectAnomalies, generateInsights } from '../analytics/insights';
import { cohortMatrix } from '../analytics/cohorts';
import { runSegmentation } from '../analytics/segments';

let ds: Dataset;
const all = { regions: [], channels: [], categories: [] };
beforeAll(() => {
  ds = generateDataset();
});

describe('synthetic dataset', () => {
  it('is deterministic for a seed', () => {
    const b = generateDataset();
    expect(b.lines.n).toBe(ds.lines.n);
    let s1 = 0;
    let s2 = 0;
    for (let i = 0; i < ds.lines.n; i += 97) {
      s1 += ds.lines.revenue[i];
      s2 += b.lines.revenue[i];
    }
    expect(s1).toBe(s2);
  });

  it('has realistic scale and sorted lines', () => {
    expect(ds.nDays).toBe(730);
    expect(ds.products.length).toBeGreaterThan(130);
    expect(ds.customers.n).toBeGreaterThanOrEqual(5000);
    expect(ds.lines.n).toBeGreaterThan(150_000);
    for (let i = 1; i < ds.lines.n; i += 13) expect(ds.lines.day[i]).toBeGreaterThanOrEqual(ds.lines.day[i - 1]);
    const k = kpis(ds, baseIndex(ds, all), { from: 365, to: 729, ...all });
    expect(k.grossMargin).toBeGreaterThan(0.3);
    expect(k.grossMargin).toBeLessThan(0.55);
    expect(k.conversion).toBeGreaterThan(0.01);
    expect(k.returningRate).toBeGreaterThan(0.2);
  });

  it('detects the injected EU outage as a negative anomaly', () => {
    const outage = ds.anomalies[0].day;
    const an = detectAnomalies(ds, { from: outage - 30, to: outage + 30, regions: [1], channels: [], categories: [] });
    // Outage spans two days; at least one must be a strong negative outlier.
    const hit = an.find((a) => a.day === outage || a.day === outage + 1);
    expect(hit).toBeDefined();
    expect(hit!.z).toBeLessThan(-3);
  });

  it('recovers negative price elasticities with sensible magnitude', () => {
    for (let k = 0; k < ds.categories.length; k++) {
      const p = categoryPricing(ds, { regions: [], channels: [] }, k, 729);
      expect(p.model.elasticity).toBeLessThan(0);
      expect(Math.abs(p.model.elasticity - ds.categories[k].trueElasticity)).toBeLessThan(0.8);
    }
  });

  it('Holt-Winters beats the seasonal-naive benchmark on a 90-day holdout', () => {
    const r = runForecast(ds, { dims: all, metric: 'revenue', sku: null, horizon: 90, to: 729, backtest: true });
    expect(r.backtest!.skill).toBeGreaterThan(0);
    expect(r.backtest!.mape).toBeLessThan(20);
    expect(r.periods).toEqual([7, 364]);
  });

  it('builds cohorts, segments and insights', () => {
    const c = cohortMatrix(ds, all, 365, 729);
    expect(c.cohorts.length).toBe(12);
    expect(c.retention[0][0]).toBe(1);
    expect(c.retention[0][3]!).toBeLessThan(0.6);
    const s = runSegmentation(ds, all, 365, 729, 4)!;
    expect(new Set(s.seg.profiles.map((p) => p.name)).size).toBe(4);
    const ins = generateInsights(ds, { from: 640, to: 729, ...all });
    expect(ins.length).toBeGreaterThan(4);
    for (const i of ins) console.log(`[${i.severity}] ${i.title} — ${i.body}`);
  });
});
