/**
 * RFM feature engineering + automatic, human-readable segment naming.
 */
import { kmeans, silhouette, standardize, type KMeansResult } from './kmeans';

export interface RFMRow {
  id: number;
  recency: number; // days since last order (as of reference date)
  frequency: number; // orders
  monetary: number; // revenue
}

export interface Archetype {
  name: string;
  /** Target centroid in standardised (recency-goodness, frequency, monetary) space. */
  target: [number, number, number];
  description: string;
  actions: string[];
}

export const ARCHETYPES: Archetype[] = [
  {
    name: 'Champions',
    target: [1.0, 1.5, 1.5],
    description: 'Bought recently, buy often and spend the most.',
    actions: ['Invite to VIP / early-access programme', 'Ask for reviews and referrals', 'Avoid blanket discounts — reward with perks, not margin'],
  },
  {
    name: 'Loyal Customers',
    target: [0.4, 0.9, 0.8],
    description: 'Consistent repeat buyers with healthy spend.',
    actions: ['Cross-sell adjacent categories', 'Points-based loyalty accelerators', 'Personalised replenishment reminders'],
  },
  {
    name: 'Potential Loyalists',
    target: [0.8, 0.1, 0.1],
    description: 'Recent customers with average frequency — ready to be converted.',
    actions: ['Second-to-third order nurture flow', 'Membership offer after next purchase', 'Recommend best-sellers from their first category'],
  },
  {
    name: 'New Customers',
    target: [1.2, -0.9, -0.6],
    description: 'First purchase very recently; low history so far.',
    actions: ['Onboarding email series within 7 days', 'Time-boxed second-order incentive', 'Collect preference data to personalise'],
  },
  {
    name: 'Need Attention',
    target: [0, 0, 0],
    description: 'Middle-of-the-pack — average recency, frequency and spend.',
    actions: ['Limited-time category promotions', 'Re-engage with new arrivals', 'Test free-shipping thresholds'],
  },
  {
    name: 'At Risk',
    target: [-0.8, 0.7, 0.7],
    description: 'Used to buy frequently and spend well, but have not returned lately.',
    actions: ['Win-back sequence with personalised picks', 'Service-recovery outreach / survey', 'Targeted offer capped by predicted CLV'],
  },
  {
    name: "Can't Lose Them",
    target: [-1.3, 1.5, 1.5],
    description: 'Former top spenders drifting away — highest revenue at stake.',
    actions: ['Account-manager style 1:1 outreach', 'Exclusive comeback offer', 'Root-cause analysis on last orders (returns, delays)'],
  },
  {
    name: 'Hibernating',
    target: [-0.7, -0.6, -0.5],
    description: 'Low spend, low frequency, last purchase a while ago.',
    actions: ['Low-cost automated reactivation only', 'Seasonal campaign inclusion', 'Suppress from paid retargeting to save spend'],
  },
  {
    name: 'Lost',
    target: [-1.5, -1.0, -1.0],
    description: 'Lowest recency, frequency and spend — likely churned.',
    actions: ['Sunset from regular sends to protect deliverability', 'One final win-back attempt', 'Use for look-alike exclusion lists'],
  },
];

export interface SegmentProfile {
  cluster: number;
  name: string;
  archetype: Archetype;
  size: number;
  share: number;
  revenue: number;
  revenueShare: number;
  avgRecency: number;
  avgFrequency: number;
  avgMonetary: number;
  /** Centroid z-scores: [recency goodness, frequency, monetary] */
  z: [number, number, number];
}

export interface SegmentationResult {
  k: number;
  result: KMeansResult;
  profiles: SegmentProfile[];
  features: number[][];
}

export function rfmFeatures(rows: RFMRow[]): number[][] {
  return rows.map((r) => [Math.log1p(r.recency), Math.log1p(r.frequency), Math.log1p(r.monetary)]);
}

/** Greedy unique assignment of clusters to archetypes by distance in z-space. */
export function nameClusters(z: [number, number, number][]): Archetype[] {
  const pairs: { c: number; a: number; d: number }[] = [];
  z.forEach((v, c) =>
    ARCHETYPES.forEach((arch, a) => {
      const d = (v[0] - arch.target[0]) ** 2 + (v[1] - arch.target[1]) ** 2 + (v[2] - arch.target[2]) ** 2;
      pairs.push({ c, a, d });
    }),
  );
  pairs.sort((p, q) => p.d - q.d);
  const out: (Archetype | undefined)[] = new Array(z.length);
  const used = new Set<number>();
  for (const p of pairs) {
    if (out[p.c] || used.has(p.a)) continue;
    out[p.c] = ARCHETYPES[p.a];
    used.add(p.a);
  }
  return out.map((a) => a ?? ARCHETYPES[4]);
}

export function segmentCustomers(rows: RFMRow[], k: number, seed = 42): SegmentationResult {
  const features = rfmFeatures(rows);
  const { scaled } = standardize(features);
  const result = kmeans(scaled, k, { seed, nInit: 4, maxIter: 100 });
  // Centroid z-scores; recency is flipped so "higher = better" for every axis.
  const z = result.centroids.map((c) => [-c[0], c[1], c[2]] as [number, number, number]);
  const names = nameClusters(z);
  const totalRevenue = rows.reduce((s, r) => s + r.monetary, 0);
  const acc = Array.from({ length: k }, () => ({ n: 0, r: 0, f: 0, m: 0 }));
  rows.forEach((row, i) => {
    const a = acc[result.labels[i]];
    a.n++;
    a.r += row.recency;
    a.f += row.frequency;
    a.m += row.monetary;
  });
  const profiles = acc.map((a, c) => ({
    cluster: c,
    name: names[c].name,
    archetype: names[c],
    size: a.n,
    share: a.n / rows.length,
    revenue: a.m,
    revenueShare: totalRevenue ? a.m / totalRevenue : 0,
    avgRecency: a.n ? a.r / a.n : 0,
    avgFrequency: a.n ? a.f / a.n : 0,
    avgMonetary: a.n ? a.m / a.n : 0,
    z: z[c],
  }));
  return { k, result, profiles, features: scaled };
}

/** Elbow (inertia) + silhouette diagnostics for k = kMin..kMax. */
export function kDiagnostics(rows: RFMRow[], kMin = 2, kMax = 8, seed = 42): { k: number; inertia: number; silhouette: number }[] {
  const { scaled } = standardize(rfmFeatures(rows));
  const out: { k: number; inertia: number; silhouette: number }[] = [];
  for (let k = kMin; k <= kMax; k++) {
    const r = kmeans(scaled, k, { seed, nInit: 2, maxIter: 60 });
    out.push({ k, inertia: r.inertia, silhouette: silhouette(scaled, r.labels, k, 800) });
  }
  return out;
}
