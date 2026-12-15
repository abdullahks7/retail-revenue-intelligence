import { describe, expect, it } from 'vitest';
import { linearFit, ols, withIntercept } from './regression';
import { estimateElasticity, priceCurve, project } from './elasticity';
import { mulberry32, normal } from './random';
import { mape, rmse, wape, rollingZ } from './metrics';
import { nelderMead } from './optimize';

describe('OLS regression', () => {
  it('recovers exact coefficients without noise', () => {
    const X = Array.from({ length: 50 }, (_, i) => [i, (i * 7) % 11]);
    const y = X.map(([a, b]) => 3 + 2 * a - 0.5 * b);
    const r = ols(withIntercept(X), y, ['c', 'a', 'b']);
    expect(r.get('c').coef).toBeCloseTo(3, 8);
    expect(r.get('a').coef).toBeCloseTo(2, 8);
    expect(r.get('b').coef).toBeCloseTo(-0.5, 8);
    expect(r.r2).toBeCloseTo(1, 8);
  });

  it('gives standard errors whose 95% CI contains the truth', () => {
    const rng = mulberry32(4);
    const X = Array.from({ length: 400 }, () => [normal(rng), normal(rng)]);
    const y = X.map(([a, b]) => 1 + 0.7 * a + 0.2 * b + normal(rng, 0, 1));
    const r = ols(withIntercept(X), y, ['c', 'a', 'b']);
    const ci = r.get('a').ci95;
    expect(ci[0]).toBeLessThan(0.7);
    expect(ci[1]).toBeGreaterThan(0.7);
    expect(r.get('a').se).toBeGreaterThan(0);
  });

  it('linearFit matches closed form', () => {
    const f = linearFit([1, 2, 3, 4], [3, 5, 7, 9]);
    expect(f.slope).toBeCloseTo(2);
    expect(f.intercept).toBeCloseTo(1);
    expect(f.r2).toBeCloseTo(1);
  });
});

describe('price elasticity', () => {
  const rng = mulberry32(12);
  const n = 700;
  const day = Array.from({ length: n }, (_, i) => i);
  const dow = day.map((d) => d % 7);
  const promo = day.map(() => (rng() < 0.15 ? 1 : 0));
  const priceIndex = day.map((_, i) => Math.exp(normal(rng, 0, 0.06)) * (promo[i] ? 0.8 : 1));
  const marketing = day.map(() => 1000 * Math.exp(normal(rng, 0, 0.25)));
  const units = day.map((d, i) => {
    const lp = Math.log(priceIndex[i]);
    return Math.exp(4 - 1.6 * lp - 1.0 * lp * lp + 0.15 * promo[i] + 0.1 * Math.log(marketing[i] / 1000) + 0.1 * Math.sin((2 * Math.PI * d) / 365.25) + normal(rng, 0, 0.05));
  });

  it('recovers the true elasticity, promo lift and marketing elasticity', () => {
    const m = estimateElasticity({ units, priceIndex, promo, marketing, day, dow });
    expect(m.elasticity).toBeGreaterThan(-1.75);
    expect(m.elasticity).toBeLessThan(-1.45);
    expect(m.elasticityCI[0]).toBeLessThan(-1.6);
    expect(m.elasticityCI[1]).toBeGreaterThan(-1.6);
    expect(m.promoLift).toBeCloseTo(0.15, 1);
    expect(m.marketingElasticity).toBeCloseTo(0.1, 1);
    expect(m.r2).toBeGreaterThan(0.8);
  });

  it('projection is identity at a neutral scenario and responds in the right direction', () => {
    const model = { elasticity: -1.5, curvature: -1, promoLift: 0.1, marketingElasticity: 0.1 };
    const base = { units: 100, price: 20, unitCost: 10, marketing: 500 };
    const p0 = project(model, base, { priceChangePct: 0, promoDepthPct: 0, marketingChangePct: 0 });
    expect(p0.units).toBeCloseTo(100);
    expect(p0.revenue).toBeCloseTo(2000);
    const up = project(model, base, { priceChangePct: 10, promoDepthPct: 0, marketingChangePct: 0 });
    expect(up.units).toBeLessThan(100);
    const mk = project(model, base, { priceChangePct: 0, promoDepthPct: 0, marketingChangePct: 50 });
    expect(mk.units).toBeGreaterThan(100);
  });

  it('finds an interior revenue-maximising price when demand steepens with price', () => {
    // ln R = (1+e) lr + k lr^2  => optimum at lr* = -(1+e)/(2k)
    const model = { elasticity: -0.8, curvature: -1.5, promoLift: 0, marketingElasticity: 0 };
    const { revenueMax, profitMax } = priceCurve(model, { units: 100, price: 10, unitCost: 5, marketing: 0 }, { promoDepthPct: 0, marketingChangePct: 0 }, [-40, 40], 0.5);
    const expected = (Math.exp(0.2 / 3) - 1) * 100;
    expect(Math.abs(revenueMax.priceChangePct - expected)).toBeLessThan(1);
    expect(profitMax.priceChangePct).toBeGreaterThan(revenueMax.priceChangePct);
  });
});

describe('metrics & optimiser', () => {
  it('computes MAPE / RMSE / WAPE', () => {
    expect(mape([100, 200], [110, 180])).toBeCloseTo(10);
    expect(rmse([1, 2, 3], [1, 2, 6])).toBeCloseTo(Math.sqrt(3));
    expect(wape([10, 0, 10], [12, 1, 9])).toBeCloseTo(20);
  });

  it('flags an injected spike with rolling z-score', () => {
    const rng = mulberry32(3);
    const xs = Array.from({ length: 100 }, () => normal(rng, 50, 2));
    xs[80] = 80;
    const z = rollingZ(xs, 28);
    expect(z[80]).toBeGreaterThan(5);
    expect(Math.max(...z.slice(30, 79).map(Math.abs))).toBeLessThan(4);
  });

  it('Nelder-Mead minimises the Rosenbrock function', () => {
    const r = nelderMead(([x, y]) => (1 - x) ** 2 + 100 * (y - x * x) ** 2, [-1.2, 1], { maxIter: 2000, tol: 1e-14 });
    expect(r.x[0]).toBeCloseTo(1, 2);
    expect(r.x[1]).toBeCloseTo(1, 2);
  });
});
