import { describe, expect, it } from 'vitest';
import { kmeans, kmeansPlusPlus, silhouette, standardize } from './kmeans';
import { mulberry32, normal } from './random';
import { nameClusters, segmentCustomers, type RFMRow } from './rfm';

function blobs(seed = 1) {
  const rng = mulberry32(seed);
  const centres = [
    [0, 0],
    [10, 10],
    [-10, 8],
  ];
  const pts: number[][] = [];
  const truth: number[] = [];
  centres.forEach((c, ci) => {
    for (let i = 0; i < 150; i++) {
      pts.push([normal(rng, c[0], 1), normal(rng, c[1], 1)]);
      truth.push(ci);
    }
  });
  return { pts, truth };
}

describe('k-means', () => {
  it('separates well-separated blobs perfectly', () => {
    const { pts, truth } = blobs();
    const r = kmeans(pts, 3, { seed: 3 });
    // Each true blob should map to exactly one cluster.
    const mapping = new Map<number, Set<number>>();
    truth.forEach((t, i) => {
      if (!mapping.has(t)) mapping.set(t, new Set());
      mapping.get(t)!.add(r.labels[i]);
    });
    for (const s of mapping.values()) expect(s.size).toBe(1);
    expect(new Set([...mapping.values()].map((s) => [...s][0])).size).toBe(3);
    expect(r.sizes.reduce((a, b) => a + b, 0)).toBe(450);
  });

  it('is deterministic for a given seed', () => {
    const { pts } = blobs(2);
    const a = kmeans(pts, 4, { seed: 9 });
    const b = kmeans(pts, 4, { seed: 9 });
    expect(a.inertia).toBe(b.inertia);
    expect(Array.from(a.labels)).toEqual(Array.from(b.labels));
  });

  it('inertia decreases monotonically with k', () => {
    const { pts } = blobs(4);
    let prev = Infinity;
    for (let k = 1; k <= 6; k++) {
      const r = kmeans(pts, k, { seed: 1, nInit: 4 });
      expect(r.inertia).toBeLessThanOrEqual(prev + 1e-9);
      prev = r.inertia;
    }
  });

  it('k-means++ picks distinct seeds', () => {
    const { pts } = blobs(5);
    const c = kmeansPlusPlus(pts, 3, mulberry32(1));
    expect(c).toHaveLength(3);
    expect(new Set(c.map((p) => p.join(','))).size).toBe(3);
  });

  it('silhouette peaks at the true k', () => {
    const { pts } = blobs(6);
    const scores = [2, 3, 4, 5].map((k) => silhouette(pts, kmeans(pts, k, { seed: 2 }).labels, k));
    expect(scores.indexOf(Math.max(...scores))).toBe(1);
    expect(scores[1]).toBeGreaterThan(0.7);
  });

  it('standardize yields zero mean / unit variance', () => {
    const { scaled } = standardize([
      [1, 100],
      [2, 200],
      [3, 300],
    ]);
    expect(scaled.reduce((s, p) => s + p[0], 0)).toBeCloseTo(0, 10);
    expect(scaled[2][1]).toBeCloseTo(1, 10);
  });
});

describe('RFM segmentation', () => {
  it('names clusters uniquely by archetype distance', () => {
    const names = nameClusters([
      [1, 1.5, 1.5],
      [-1.5, -1, -1],
      [1.2, -0.9, -0.6],
    ]).map((a) => a.name);
    expect(names).toEqual(['Champions', 'Lost', 'New Customers']);
  });

  it('finds a high-value recent segment and labels it sensibly', () => {
    const rng = mulberry32(8);
    const rows: RFMRow[] = [];
    for (let i = 0; i < 300; i++) rows.push({ id: i, recency: Math.abs(normal(rng, 10, 4)), frequency: Math.round(normal(rng, 20, 3)), monetary: normal(rng, 3000, 300) });
    for (let i = 0; i < 300; i++) rows.push({ id: 300 + i, recency: Math.abs(normal(rng, 400, 40)), frequency: 1, monetary: normal(rng, 60, 10) });
    const seg = segmentCustomers(rows, 2);
    const best = seg.profiles.reduce((a, b) => (b.avgMonetary > a.avgMonetary ? b : a));
    expect(best.size).toBe(300);
    expect(['Champions', 'Loyal Customers']).toContain(best.name);
    expect(seg.profiles.reduce((s, p) => s + p.share, 0)).toBeCloseTo(1, 10);
  });
});
