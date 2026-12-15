import { describe, expect, it } from 'vitest';
import { fitHoltWinters, forecastHoltWinters, initialStates, seasonalNaive } from './holtWinters';
import { mape, rmse, coverage } from './metrics';
import { mulberry32, normal } from './random';

const weekly = [5, -3, -6, -2, 1, 8, -3];

function synth(n: number, noise: number, seed = 1, yearly = 0) {
  const rng = mulberry32(seed);
  return Array.from({ length: n }, (_, t) => 100 + 0.2 * t + weekly[t % 7] + yearly * Math.sin((2 * Math.PI * t) / 365) + (noise ? normal(rng, 0, noise) : 0));
}

describe('Holt-Winters (additive)', () => {
  it('recovers a noiseless trend + weekly season almost exactly', () => {
    const y = synth(140, 0);
    const fit = fitHoltWinters(y.slice(0, 112), [7]);
    const fc = forecastHoltWinters(fit, 28);
    expect(mape(y.slice(112), fc.mean)).toBeLessThan(1);
  });

  it('initial states centre the seasonal component', () => {
    const y = synth(70, 0);
    const s = initialStates(y, [7]);
    const sum = s.seasonals[0].reduce((a, b) => a + b, 0);
    expect(Math.abs(sum)).toBeLessThan(1e-6);
    expect(s.trend).toBeCloseTo(0.2, 2);
  });

  it('keeps parameters inside the admissible region', () => {
    const fit = fitHoltWinters(synth(200, 3), [7]);
    const { alpha, beta, gammas, phi } = fit.params;
    expect(alpha).toBeGreaterThan(0);
    expect(alpha).toBeLessThan(1);
    expect(beta).toBeGreaterThanOrEqual(0);
    expect(beta).toBeLessThanOrEqual(alpha);
    expect(gammas[0]).toBeLessThan(1 - alpha);
    expect(phi).toBeGreaterThanOrEqual(0.8);
    expect(phi).toBeLessThanOrEqual(0.98);
  });

  it('produces prediction intervals that widen with horizon and nest 80 inside 95', () => {
    const fit = fitHoltWinters(synth(210, 4, 3), [7]);
    const fc = forecastHoltWinters(fit, 30);
    const w = (i: number) => fc.upper95[i] - fc.lower95[i];
    expect(w(29)).toBeGreaterThan(w(0));
    for (let i = 0; i < 30; i++) {
      expect(fc.lower95[i]).toBeLessThan(fc.lower80[i]);
      expect(fc.upper95[i]).toBeGreaterThan(fc.upper80[i]);
      expect(fc.mean[i]).toBeGreaterThan(fc.lower80[i]);
    }
  });

  it('95% intervals achieve roughly nominal coverage on noisy data', () => {
    const y = synth(400, 5, 11);
    const fit = fitHoltWinters(y.slice(0, 372), [7]);
    const fc = forecastHoltWinters(fit, 28);
    expect(coverage(y.slice(372), fc.lower95, fc.upper95)).toBeGreaterThan(0.8);
  });

  it('double-seasonal (7, 365) model beats weekly-only on data with yearly cycle', () => {
    const y = synth(365 * 2 + 60, 2, 5, 25);
    const train = y.slice(0, 730);
    const test = y.slice(730);
    const dbl = forecastHoltWinters(fitHoltWinters(train, [7, 365]), 60);
    const wk = forecastHoltWinters(fitHoltWinters(train, [7]), 60);
    expect(rmse(test, dbl.mean)).toBeLessThan(rmse(test, wk.mean));
    expect(mape(test, dbl.mean)).toBeLessThan(5);
  });

  it('beats the seasonal-naive benchmark on trending data', () => {
    const y = synth(300, 3, 9);
    const fc = forecastHoltWinters(fitHoltWinters(y.slice(0, 270), [7]), 30);
    const naive = seasonalNaive(y.slice(0, 270), 7, 30);
    expect(rmse(y.slice(270), fc.mean)).toBeLessThan(rmse(y.slice(270), naive));
  });
});
