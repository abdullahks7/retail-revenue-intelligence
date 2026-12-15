import { baseIndex, groupBy, rangeOf, weeklyByGroup, type Filters } from '../data/query';
import type { Dataset } from '../data/types';

export interface ProductRow {
  id: number;
  sku: string;
  name: string;
  category: number;
  subcategory: number;
  revenue: number;
  units: number;
  orders: number;
  margin: number;
  growth: number | null;
  share: number;
  spark: number[];
  avgPrice: number;
  onHand: number;
  /** Trailing 28-day average daily units (all regions/channels — inventory is global). */
  velocity: number;
  coverDays: number;
  leadTime: number;
}

export interface StoreRow {
  id: number;
  name: string;
  region: number;
  kind: 'physical' | 'digital';
  revenue: number;
  orders: number;
  aov: number;
  margin: number;
  growth: number | null;
  share: number;
  spark: number[];
}

export function prevRange(f: Pick<Filters, 'from' | 'to'>): [number, number] {
  const len = f.to - f.from + 1;
  return [f.from - len, f.from - 1];
}

let velocityCache: { key: string; v: Float64Array } | null = null;
export function globalVelocity(ds: Dataset): Float64Array {
  const key = `${ds.seed}`;
  if (velocityCache?.key === key) return velocityCache.v;
  const idx = baseIndex(ds, { regions: [], channels: [], categories: [] });
  const v = new Float64Array(ds.products.length);
  const [s, e] = rangeOf(ds, idx, ds.nDays - 28, ds.nDays - 1);
  for (let p = s; p < e; p++) v[ds.lines.sku[idx[p]]] += ds.lines.qty[idx[p]] / 28;
  velocityCache = { key, v };
  return v;
}

export function productRows(ds: Dataset, f: Filters): ProductRow[] {
  const idx = baseIndex(ds, f);
  const cur = groupBy(ds, idx, f.from, f.to, 'sku');
  const [pf, pt] = prevRange(f);
  const prev = pf >= 0 ? groupBy(ds, idx, pf, pt, 'sku') : null;
  const spark = weeklyByGroup(ds, idx, f.to, 12, 'sku');
  const total = cur.reduce((s, r) => s + r.revenue, 0);
  const vel = globalVelocity(ds);
  return ds.products.map((p) => {
    const r = cur[p.id];
    const pr = prev?.[p.id];
    const velocity = vel[p.id];
    return {
      id: p.id,
      sku: p.sku,
      name: p.name,
      category: p.category,
      subcategory: p.subcategory,
      revenue: r.revenue,
      units: r.units,
      orders: r.orders,
      margin: r.revenue ? (r.revenue - r.cost) / r.revenue : 0,
      growth: pr && pr.revenue > 0 ? r.revenue / pr.revenue - 1 : null,
      share: total ? r.revenue / total : 0,
      spark: Array.from(spark[p.id]),
      avgPrice: r.units ? r.revenue / r.units : p.basePrice,
      onHand: p.onHand,
      velocity,
      coverDays: velocity > 0 ? p.onHand / velocity : Infinity,
      leadTime: ds.categories[p.category].leadTimeDays,
    };
  });
}

export function storeRows(ds: Dataset, f: Filters): StoreRow[] {
  const idx = baseIndex(ds, f);
  const cur = groupBy(ds, idx, f.from, f.to, 'store');
  const [pf, pt] = prevRange(f);
  const prev = pf >= 0 ? groupBy(ds, idx, pf, pt, 'store') : null;
  const spark = weeklyByGroup(ds, idx, f.to, 12, 'store');
  const total = cur.reduce((s, r) => s + r.revenue, 0);
  return ds.stores.map((st) => {
    const r = cur[st.id];
    const pr = prev?.[st.id];
    return {
      id: st.id,
      name: st.name,
      region: st.region,
      kind: st.kind,
      revenue: r.revenue,
      orders: r.orders,
      aov: r.orders ? r.revenue / r.orders : 0,
      margin: r.revenue ? (r.revenue - r.cost) / r.revenue : 0,
      growth: pr && pr.revenue > 0 ? r.revenue / pr.revenue - 1 : null,
      share: total ? r.revenue / total : 0,
      spark: Array.from(spark[st.id]),
    };
  });
}
