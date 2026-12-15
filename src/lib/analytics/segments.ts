import { kDiagnostics, segmentCustomers, type RFMRow, type SegmentationResult } from '../ml/rfm';
import { baseIndex, customerRFM, type DimFilters } from '../data/query';
import type { Dataset } from '../data/types';

export interface SegmentData {
  rows: RFMRow[];
  seg: SegmentationResult;
  /** Per-cluster revenue by category & order count by channel. */
  clusterCategory: number[][];
  clusterChannel: number[][];
  asOf: number;
  ms: number;
}

const segCache = new Map<string, SegmentData>();
const diagCache = new Map<string, ReturnType<typeof kDiagnostics>>();

function key(dims: DimFilters, from: number, asOf: number) {
  return `${dims.regions.join(',')}|${dims.channels.join(',')}|${dims.categories.join(',')}|${from}|${asOf}`;
}

/** RFM is computed on the selected date range; recency is measured at its end date. */
export function runSegmentation(ds: Dataset, dims: DimFilters, from: number, asOf: number, k: number): SegmentData | null {
  const kk = `${key(dims, from, asOf)}|${k}`;
  const hit = segCache.get(kk);
  if (hit) return hit;
  const t0 = performance.now();
  const idx = baseIndex(ds, dims);
  const { rows, catRev, chanCount } = customerRFM(ds, idx, from, asOf);
  if (rows.length < Math.max(30, k * 5)) return null;
  const seg = segmentCustomers(rows, k);
  const K = ds.categories.length;
  const C = ds.channels.length;
  const clusterCategory = Array.from({ length: k }, () => new Array<number>(K).fill(0));
  const clusterChannel = Array.from({ length: k }, () => new Array<number>(C).fill(0));
  rows.forEach((r, i) => {
    const c = seg.result.labels[i];
    for (let q = 0; q < K; q++) clusterCategory[c][q] += catRev[r.id * K + q];
    for (let q = 0; q < C; q++) clusterChannel[c][q] += chanCount[r.id * C + q];
  });
  const out = { rows, seg, clusterCategory, clusterChannel, asOf, ms: Math.round(performance.now() - t0) };
  if (segCache.size > 30) segCache.delete(segCache.keys().next().value as string);
  segCache.set(kk, out);
  return out;
}

export function runDiagnostics(ds: Dataset, dims: DimFilters, from: number, asOf: number) {
  const kk = key(dims, from, asOf);
  const hit = diagCache.get(kk);
  if (hit) return hit;
  const idx = baseIndex(ds, dims);
  const { rows } = customerRFM(ds, idx, from, asOf);
  if (rows.length < 50) return [];
  const out = kDiagnostics(rows, 2, 8);
  diagCache.set(kk, out);
  return out;
}
