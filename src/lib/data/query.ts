/**
 * Query layer over the columnar fact table. All dashboard numbers come from
 * these functions so cross-filtering is consistent everywhere.
 */
import { FLAG_REPEAT, type Dataset } from './types';

export interface Filters {
  /** Inclusive day indices. */
  from: number;
  to: number;
  regions: number[];
  channels: number[];
  categories: number[];
}

export interface DimFilters {
  regions: number[];
  channels: number[];
  categories: number[];
}

const cache = new Map<string, Uint32Array>();

function dimKey(f: DimFilters): string {
  return `${f.regions.join(',')}|${f.channels.join(',')}|${f.categories.join(',')}`;
}

function toMask(sel: number[], size: number): Uint8Array {
  const m = new Uint8Array(size);
  if (sel.length === 0) m.fill(1);
  else for (const s of sel) m[s] = 1;
  return m;
}

/** Indices of lines matching the dimension filters (all dates), sorted by day. Memoised. */
export function baseIndex(ds: Dataset, f: DimFilters): Uint32Array {
  const key = dimKey(f);
  const hit = cache.get(key);
  if (hit) return hit;
  const L = ds.lines;
  const rm = toMask(f.regions, ds.regions.length);
  const cm = toMask(f.channels, ds.channels.length);
  const km = toMask(f.categories, ds.categories.length);
  const all = f.regions.length === 0 && f.channels.length === 0 && f.categories.length === 0;
  let out: Uint32Array;
  if (all) {
    out = new Uint32Array(L.n);
    for (let i = 0; i < L.n; i++) out[i] = i;
  } else {
    const tmp = new Uint32Array(L.n);
    let n = 0;
    for (let i = 0; i < L.n; i++) if (rm[L.region[i]] && cm[L.channel[i]] && km[L.category[i]]) tmp[n++] = i;
    out = tmp.slice(0, n);
  }
  if (cache.size > 24) cache.delete(cache.keys().next().value as string);
  cache.set(key, out);
  return out;
}

/** [start, end) positions within idx covering days from..to (inclusive). */
export function rangeOf(ds: Dataset, idx: Uint32Array, from: number, to: number): [number, number] {
  const day = ds.lines.day;
  const lower = (target: number) => {
    let lo = 0;
    let hi = idx.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (day[idx[mid]] < target) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  return [lower(from), lower(to + 1)];
}

export interface Daily {
  from: number;
  revenue: Float64Array;
  cost: Float64Array;
  units: Float64Array;
  orders: Float64Array;
}

export function daily(ds: Dataset, idx: Uint32Array, from: number, to: number): Daily {
  const n = Math.max(0, to - from + 1);
  const out: Daily = { from, revenue: new Float64Array(n), cost: new Float64Array(n), units: new Float64Array(n), orders: new Float64Array(n) };
  const L = ds.lines;
  const [s, e] = rangeOf(ds, idx, from, to);
  let lastOrder = -1;
  for (let p = s; p < e; p++) {
    const i = idx[p];
    const d = L.day[i] - from;
    out.revenue[d] += L.revenue[i];
    out.cost[d] += L.cost[i];
    out.units[d] += L.qty[i];
    if (L.order[i] !== lastOrder) {
      out.orders[d]++;
      lastOrder = L.order[i];
    }
  }
  return out;
}

export function sessionsDaily(ds: Dataset, f: DimFilters, from: number, to: number): Float64Array {
  const R = ds.regions.length;
  const C = ds.channels.length;
  const rs = f.regions.length ? f.regions : [...Array(R).keys()];
  const cs = f.channels.length ? f.channels : [...Array(C).keys()];
  const out = new Float64Array(Math.max(0, to - from + 1));
  for (let d = from; d <= to; d++) {
    let s = 0;
    for (const r of rs) for (const c of cs) s += ds.sessions[(d * R + r) * C + c];
    out[d - from] = s;
  }
  return out;
}

let stamp = 1;
let stampArr: Int32Array | null = null;
let repeatArr: Int32Array | null = null;

export interface KPISet {
  revenue: number;
  orders: number;
  units: number;
  aov: number;
  conversion: number;
  grossMargin: number;
  returningRate: number;
  customers: number;
  sessions: number;
}

export function kpis(ds: Dataset, idx: Uint32Array, f: Filters, from = f.from, to = f.to): KPISet {
  const L = ds.lines;
  const [s, e] = rangeOf(ds, idx, from, to);
  if (!stampArr || stampArr.length !== ds.customers.n) {
    stampArr = new Int32Array(ds.customers.n);
    repeatArr = new Int32Array(ds.customers.n);
  }
  const st = stamp++;
  const seen = stampArr;
  const rep = repeatArr as Int32Array;
  let revenue = 0;
  let cost = 0;
  let units = 0;
  let orders = 0;
  let customers = 0;
  let returning = 0;
  let lastOrder = -1;
  for (let p = s; p < e; p++) {
    const i = idx[p];
    revenue += L.revenue[i];
    cost += L.cost[i];
    units += L.qty[i];
    if (L.order[i] !== lastOrder) {
      orders++;
      lastOrder = L.order[i];
    }
    const c = L.customer[i];
    if (c >= 0) {
      if (seen[c] !== st) {
        seen[c] = st;
        rep[c] = 0;
        customers++;
      }
      if (L.flags[i] & FLAG_REPEAT && rep[c] !== st) {
        rep[c] = st;
        returning++;
      }
    }
  }
  const sess = sessionsDaily(ds, f, from, to).reduce((a, b) => a + b, 0);
  return {
    revenue,
    orders,
    units,
    aov: orders ? revenue / orders : 0,
    conversion: sess ? orders / sess : 0,
    grossMargin: revenue ? (revenue - cost) / revenue : 0,
    returningRate: customers ? returning / customers : 0,
    customers,
    sessions: sess,
  };
}

export type Dim = 'region' | 'channel' | 'category' | 'store' | 'sku';

export interface GroupRow {
  key: number;
  revenue: number;
  cost: number;
  units: number;
  orders: number;
}

export function groupBy(ds: Dataset, idx: Uint32Array, from: number, to: number, dim: Dim): GroupRow[] {
  const L = ds.lines;
  const col = dim === 'region' ? L.region : dim === 'channel' ? L.channel : dim === 'category' ? L.category : dim === 'store' ? L.store : L.sku;
  const size = dim === 'region' ? ds.regions.length : dim === 'channel' ? ds.channels.length : dim === 'category' ? ds.categories.length : dim === 'store' ? ds.stores.length : ds.products.length;
  const rows: GroupRow[] = Array.from({ length: size }, (_, key) => ({ key, revenue: 0, cost: 0, units: 0, orders: 0 }));
  const lastOrder = new Float64Array(size).fill(-1);
  const [s, e] = rangeOf(ds, idx, from, to);
  for (let p = s; p < e; p++) {
    const i = idx[p];
    const g = col[i];
    const r = rows[g];
    r.revenue += L.revenue[i];
    r.cost += L.cost[i];
    r.units += L.qty[i];
    if (lastOrder[g] !== L.order[i]) {
      r.orders++;
      lastOrder[g] = L.order[i];
    }
  }
  return rows;
}

/** Weekly revenue per group for the last `weeks` weeks ending at `to`. */
export function weeklyByGroup(ds: Dataset, idx: Uint32Array, to: number, weeks: number, dim: 'sku' | 'store'): Float64Array[] {
  const L = ds.lines;
  const size = dim === 'sku' ? ds.products.length : ds.stores.length;
  const col = dim === 'sku' ? L.sku : L.store;
  const out = Array.from({ length: size }, () => new Float64Array(weeks));
  const from = Math.max(0, to - weeks * 7 + 1);
  const [s, e] = rangeOf(ds, idx, from, to);
  for (let p = s; p < e; p++) {
    const i = idx[p];
    const w = Math.floor((L.day[i] - (to - weeks * 7 + 1)) / 7);
    if (w >= 0 && w < weeks) out[col[i]][w] += L.revenue[i];
  }
  return out;
}

/** Daily series for a single SKU (units + revenue) over the full history up to `to`. */
export function skuDaily(ds: Dataset, idx: Uint32Array, sku: number, to: number): { units: Float64Array; revenue: Float64Array } {
  const L = ds.lines;
  const units = new Float64Array(to + 1);
  const revenue = new Float64Array(to + 1);
  const [, e] = rangeOf(ds, idx, 0, to);
  for (let p = 0; p < e; p++) {
    const i = idx[p];
    if (L.sku[i] !== sku) continue;
    units[L.day[i]] += L.qty[i];
    revenue[L.day[i]] += L.revenue[i];
  }
  return { units, revenue };
}

export interface CategoryDay {
  units: Float64Array;
  revenue: Float64Array;
  cost: Float64Array;
  /** Units-weighted average paid/base price ratio. */
  priceIndex: Float64Array;
}

/** Per-day category aggregates for elasticity estimation (dimension filters respected). */
export function categoryDaily(ds: Dataset, idx: Uint32Array, category: number, from: number, to: number): CategoryDay {
  const n = to - from + 1;
  const units = new Float64Array(n);
  const revenue = new Float64Array(n);
  const cost = new Float64Array(n);
  const pw = new Float64Array(n);
  const L = ds.lines;
  const [s, e] = rangeOf(ds, idx, from, to);
  for (let p = s; p < e; p++) {
    const i = idx[p];
    if (category >= 0 && L.category[i] !== category) continue;
    const d = L.day[i] - from;
    units[d] += L.qty[i];
    revenue[d] += L.revenue[i];
    cost[d] += L.cost[i];
    pw[d] += L.priceRatio[i] * L.qty[i];
  }
  const priceIndex = new Float64Array(n);
  for (let d = 0; d < n; d++) priceIndex[d] = units[d] ? pw[d] / units[d] : NaN;
  return { units, revenue, cost, priceIndex };
}

/** Per-customer RFM as of `asOf`, using lines in idx up to asOf. */
export function customerRFM(ds: Dataset, idx: Uint32Array, from: number, asOf: number) {
  const n = ds.customers.n;
  const last = new Int32Array(n).fill(-1);
  const freq = new Int32Array(n);
  const money = new Float64Array(n);
  const lastOrder = new Int32Array(n).fill(-1);
  const catRev = new Float64Array(n * ds.categories.length);
  const chanCount = new Int32Array(n * ds.channels.length);
  const L = ds.lines;
  const K = ds.categories.length;
  const C = ds.channels.length;
  const [s, e] = rangeOf(ds, idx, from, asOf);
  for (let p = s; p < e; p++) {
    const i = idx[p];
    const c = L.customer[i];
    if (c < 0) continue;
    money[c] += L.revenue[i];
    catRev[c * K + L.category[i]] += L.revenue[i];
    if (lastOrder[c] !== L.order[i]) {
      lastOrder[c] = L.order[i];
      freq[c]++;
      chanCount[c * C + L.channel[i]]++;
      last[c] = L.day[i];
    }
  }
  const rows: { id: number; recency: number; frequency: number; monetary: number }[] = [];
  for (let c = 0; c < n; c++) if (freq[c] > 0) rows.push({ id: c, recency: asOf - last[c], frequency: freq[c], monetary: money[c] });
  return { rows, catRev, chanCount };
}
