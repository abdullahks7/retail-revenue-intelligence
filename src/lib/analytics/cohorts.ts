import { baseIndex, rangeOf, type DimFilters } from '../data/query';
import type { Dataset } from '../data/types';
import { monthKey } from '../utils/dates';

export interface CohortMatrix {
  cohorts: number[]; // month keys
  sizes: number[];
  /** retention[i][m] = share of cohort i active in month offset m (null = future). */
  retention: (number | null)[][];
  revenue: (number | null)[][];
  maxOffset: number;
  average: (number | null)[];
}

const cache = new Map<string, CohortMatrix>();

/**
 * Monthly acquisition cohorts. A customer's cohort is the month of their first
 * ever order; cohorts shown are those acquired within [from, to]. Activity is
 * counted on lines matching the dimension filters up to `to`.
 */
export function cohortMatrix(ds: Dataset, dims: DimFilters, from: number, to: number): CohortMatrix {
  const k = `${dims.regions.join(',')}|${dims.channels.join(',')}|${dims.categories.join(',')}|${from}|${to}`;
  const hit = cache.get(k);
  if (hit) return hit;
  const idx = baseIndex(ds, dims);
  const L = ds.lines;
  const firstM = monthKey(ds.startDate, from);
  const lastM = monthKey(ds.startDate, to);
  const nCoh = lastM - firstM + 1;
  const maxOffset = nCoh - 1;
  const custCohort = new Int32Array(ds.customers.n).fill(-1);
  for (let c = 0; c < ds.customers.n; c++) {
    const a = ds.customers.acqDay[c];
    if (a < 0) continue;
    const m = monthKey(ds.startDate, a) - firstM;
    if (m >= 0 && m < nCoh) custCohort[c] = m;
  }
  // active[c * (maxOffset+1) + off]
  const W = maxOffset + 1;
  const active = new Uint8Array(ds.customers.n * W);
  const rev = Array.from({ length: nCoh }, () => new Float64Array(W));
  const [s, e] = rangeOf(ds, idx, from, to);
  const dayMonth = new Int32Array(ds.nDays);
  for (let d = 0; d < ds.nDays; d++) dayMonth[d] = monthKey(ds.startDate, d) - firstM;
  for (let p = s; p < e; p++) {
    const i = idx[p];
    const c = L.customer[i];
    if (c < 0) continue;
    const coh = custCohort[c];
    if (coh < 0) continue;
    const off = dayMonth[L.day[i]] - coh;
    if (off < 0 || off >= W) continue;
    active[c * W + off] = 1;
    rev[coh][off] += L.revenue[i];
  }
  const counts = Array.from({ length: nCoh }, () => new Float64Array(W));
  for (let c = 0; c < ds.customers.n; c++) {
    const coh = custCohort[c];
    if (coh < 0 || !active[c * W]) continue; // cohort member = active (in filter) in month 0
    for (let off = 0; off < W; off++) if (active[c * W + off]) counts[coh][off]++;
  }
  const sizes = counts.map((r) => r[0]);
  const retention = counts.map((r, i) => Array.from(r, (v, off) => (i + off <= maxOffset ? (sizes[i] ? v / sizes[i] : 0) : null)));
  const revenue = rev.map((r, i) => Array.from(r, (v, off) => (i + off <= maxOffset ? v : null)));
  const average: (number | null)[] = [];
  for (let off = 0; off < W; off++) {
    let num = 0;
    let den = 0;
    for (let i = 0; i < nCoh; i++) {
      const v = retention[i][off];
      if (v === null || !sizes[i]) continue;
      num += v * sizes[i];
      den += sizes[i];
    }
    average.push(den ? num / den : null);
  }
  const out = { cohorts: Array.from({ length: nCoh }, (_, i) => firstM + i), sizes, retention, revenue, maxOffset, average };
  if (cache.size > 30) cache.delete(cache.keys().next().value as string);
  cache.set(k, out);
  return out;
}
