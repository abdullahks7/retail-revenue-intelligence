/**
 * Deterministic synthetic retail dataset.
 *
 * ~2 years of daily order lines for a multi-region, multi-channel retailer with:
 *  - trend (region/channel specific growth), weekly + yearly seasonality,
 *  - retail holidays (BFCM, Christmas, Boxing Day, Singles' Day, Mother's Day…),
 *  - a promo calendar + list-price drift that drive demand via a known
 *    log-log elasticity per category (re-estimated by the dashboard),
 *  - marketing spend with diminishing returns,
 *  - identified customers with heterogeneous purchase rates / churn (for RFM
 *    + cohorts) plus guest checkouts,
 *  - three injected anomalies (outage, viral spike, pricing glitch).
 */
import {
  CATEGORIES,
  CHANNEL_CONVERSION,
  CHANNEL_GROWTH,
  CHANNEL_MARKETING,
  CHANNEL_WEIGHTS,
  CHANNELS,
  REGION_GROWTH,
  REGION_SHORT,
  REGION_WEIGHTS,
  REGIONS,
  STORE_CITIES,
} from './catalog';
import {
  FLAG_FIRST,
  FLAG_GUEST,
  FLAG_PROMO,
  FLAG_REPEAT,
  type Category,
  type Dataset,
  type Lines,
  type Product,
  type Store,
  type Subcategory,
} from './types';
import { makeSampler, mulberry32, normal, poisson, type Rng } from '../ml/random';
import { isoToDay, parseISO } from '../utils/dates';

export const DATA_START = '2024-12-01';
export const DATA_DAYS = 730;
export const DEFAULT_SEED = 20241201;

/** Curvature of the log-log demand curve (elasticity steepens with price). */
export const TRUE_CURVATURE = -1.2;
export const TRUE_PROMO_LIFT = 0.12;
export const TRUE_MARKETING_ELASTICITY = 0.12;

const WEEKLY: number[][] = [
  [1.1, 1.06, 0.97, 0.95, 0.96, 0.96, 1.0],
  [1.14, 0.98, 0.94, 0.94, 0.97, 1.0, 1.08],
  [1.12, 0.78, 0.8, 0.84, 0.95, 1.18, 1.38],
  [1.05, 1.02, 0.98, 0.97, 0.99, 0.98, 1.01],
];
const STORES_CH = 2;
const GUEST_BIAS = [0.8, 0.55, 1.55, 1.35];
const ID_CHANNEL_PREF = [0.44, 0.3, 0.16, 0.1];

interface DayInfo {
  dow: number;
  doy: number;
  month: number; // 0-11
  dom: number;
  year: number;
}

function thanksgiving(year: number): number {
  // 4th Thursday of November, returned as UTC ms.
  const nov1 = new Date(Date.UTC(year, 10, 1));
  const firstThu = 1 + ((4 - nov1.getUTCDay() + 7) % 7);
  return Date.UTC(year, 10, firstThu + 21);
}

function nthWeekday(year: number, month: number, weekday: number, n: number): number {
  const first = new Date(Date.UTC(year, month, 1));
  const d = 1 + ((weekday - first.getUTCDay() + 7) % 7) + 7 * (n - 1);
  return Date.UTC(year, month, d);
}

export interface Calendar {
  info: DayInfo[];
  bf: Set<number>;
  tg: Set<number>;
  cm: Set<number>;
  summer: Set<number>;
  mothers: Set<number>;
  singles: Set<number>;
}

export function buildCalendar(start: string, n: number): Calendar {
  const s = parseISO(start);
  const info: DayInfo[] = [];
  const years = new Set<number>();
  for (let d = 0; d < n; d++) {
    const dt = new Date(s + d * 86400000);
    const y = dt.getUTCFullYear();
    years.add(y);
    const doy = Math.floor((Date.UTC(y, dt.getUTCMonth(), dt.getUTCDate()) - Date.UTC(y, 0, 1)) / 86400000);
    info.push({ dow: dt.getUTCDay(), doy, month: dt.getUTCMonth(), dom: dt.getUTCDate(), year: y });
  }
  const toDay = (ms: number) => Math.round((ms - s) / 86400000);
  const bf = new Set<number>();
  const tg = new Set<number>();
  const cm = new Set<number>();
  const summer = new Set<number>();
  const mothers = new Set<number>();
  const singles = new Set<number>();
  for (const y of years) {
    const t = toDay(thanksgiving(y));
    tg.add(t);
    bf.add(t + 1);
    cm.add(t + 4);
    const st = toDay(nthWeekday(y, 6, 2, 2));
    [st, st + 1, st + 2].forEach((x) => summer.add(x));
    const md = toDay(nthWeekday(y, 4, 0, 2));
    for (let k = 0; k < 8; k++) mothers.add(md - k);
    singles.add(toDay(Date.UTC(y, 10, 11)));
  }
  return { info, bf, tg, cm, summer, mothers, singles };
}

/** Channel/region holiday multiplier on order volume. */
function holidayMult(cal: Calendar, d: number, c: number, r: number): number {
  const { month, dom } = cal.info[d];
  const stores = c === STORES_CH;
  let m = 1;
  const bfDay = [...cal.bf].find((x) => Math.abs(x - d) <= 12);
  if (cal.tg.has(d)) m *= stores ? 0.4 : 1.35;
  else if (cal.bf.has(d)) m *= stores ? 2.4 : c === 3 ? 2.2 : 2.6;
  else if (cal.cm.has(d)) m *= stores ? 1.0 : 2.4;
  else if (bfDay !== undefined && d > bfDay && d < bfDay + 3) m *= stores ? 1.6 : 1.7;
  else if (bfDay !== undefined && d > bfDay + 3 && d <= bfDay + 8) m *= 1.25;
  else if (bfDay !== undefined && d >= bfDay - 8 && d < bfDay - 1) m *= 1.15;
  if (month === 11) {
    if (dom <= 20) m *= 1.25 + 0.2 * ((dom - 1) / 19) + (stores ? 0.08 : 0);
    else if (dom <= 23) m *= stores ? 1.6 : 1.0;
    else if (dom === 24) m *= stores ? 1.1 : 0.7;
    else if (dom === 25) m *= stores ? 0 : c === 1 ? 0.6 : 0.45;
    else if (dom === 26) m *= 1.45;
    else m *= 1.1;
  }
  if (month === 0) {
    if (dom === 1) m *= stores ? 0.2 : 0.7;
    else if (dom <= 25) m *= 0.84;
  }
  if (month === 1) m *= 0.92;
  if (cal.summer.has(d)) m *= stores ? 1.05 : c === 3 ? 1.4 : 1.6;
  if (cal.singles.has(d)) m *= r === 2 && !stores ? 2.4 : 1.08;
  return m;
}

function catHolidayMult(cal: Calendar, k: number, d: number): number {
  const { month, dom } = cal.info[d];
  const name = CATEGORIES[k].name;
  let m = 1;
  if (month === 1 && dom <= 14 && name === 'Beauty & Care') m *= 1.5;
  if (cal.mothers.has(d) && (name === 'Beauty & Care' || name === 'Home & Kitchen')) m *= name === 'Beauty & Care' ? 1.4 : 1.3;
  if (month === 7) {
    if (name === 'Apparel') m *= 1.2;
    if (name === 'Electronics') m *= 1.25;
    if (name === 'Footwear') m *= 1.15;
  }
  if (month === 0 && name === 'Sports & Outdoors') m *= 1.3;
  return m;
}

export interface EventControls {
  bfcm: Uint8Array;
  decPeak: Uint8Array;
  xmasWeek: Uint8Array;
  janLull: Uint8Array;
  valentines: Uint8Array;
  mothersDay: Uint8Array;
  backToSchool: Uint8Array;
  january: Uint8Array;
  summerSale: Uint8Array;
}

/** Known calendar events used as regression controls (as a real model would). */
export function eventControls(cal: Calendar): EventControls {
  const n = cal.info.length;
  const bfcm = new Uint8Array(n);
  const decPeak = new Uint8Array(n);
  const xmasWeek = new Uint8Array(n);
  const janLull = new Uint8Array(n);
  const valentines = new Uint8Array(n);
  const mothersDay = new Uint8Array(n);
  const backToSchool = new Uint8Array(n);
  const january = new Uint8Array(n);
  const summerSale = new Uint8Array(n);
  for (let d = 0; d < n; d++) {
    const { month, dom } = cal.info[d];
    if (month === 1 && dom <= 14) valentines[d] = 1;
    if (cal.mothers.has(d)) mothersDay[d] = 1;
    if (month === 7) backToSchool[d] = 1;
    if (month === 0) january[d] = 1;
    if (cal.summer.has(d)) summerSale[d] = 1;
    for (const b of cal.bf) if (d >= b - 1 && d <= b + 3) bfcm[d] = 1;
    if (month === 11 && dom <= 23) decPeak[d] = 1;
    if ((month === 11 && dom >= 24) || (month === 0 && dom === 1)) xmasWeek[d] = 1;
    if (month === 0 && dom > 1 && dom <= 25) janLull[d] = 1;
  }
  return { bfcm, decPeak, xmasWeek, janLull, valentines, mothersDay, backToSchool, january, summerSale };
}

class LineBuffer {
  cap: number;
  n = 0;
  day: Uint16Array;
  region: Uint8Array;
  channel: Uint8Array;
  store: Uint8Array;
  sku: Uint16Array;
  category: Uint8Array;
  customer: Int32Array;
  order: Uint32Array;
  qty: Uint16Array;
  revenue: Float32Array;
  cost: Float32Array;
  priceRatio: Float32Array;
  flags: Uint8Array;
  constructor(cap: number) {
    this.cap = cap;
    this.day = new Uint16Array(cap);
    this.region = new Uint8Array(cap);
    this.channel = new Uint8Array(cap);
    this.store = new Uint8Array(cap);
    this.sku = new Uint16Array(cap);
    this.category = new Uint8Array(cap);
    this.customer = new Int32Array(cap);
    this.order = new Uint32Array(cap);
    this.qty = new Uint16Array(cap);
    this.revenue = new Float32Array(cap);
    this.cost = new Float32Array(cap);
    this.priceRatio = new Float32Array(cap);
    this.flags = new Uint8Array(cap);
  }
  private grow() {
    const cap = this.cap * 2;
    const g = <T extends Uint8Array | Uint16Array | Uint32Array | Int32Array | Float32Array>(a: T, C: new (n: number) => T): T => {
      const b = new C(cap);
      b.set(a);
      return b;
    };
    this.day = g(this.day, Uint16Array);
    this.region = g(this.region, Uint8Array);
    this.channel = g(this.channel, Uint8Array);
    this.store = g(this.store, Uint8Array);
    this.sku = g(this.sku, Uint16Array);
    this.category = g(this.category, Uint8Array);
    this.customer = g(this.customer, Int32Array);
    this.order = g(this.order, Uint32Array);
    this.qty = g(this.qty, Uint16Array);
    this.revenue = g(this.revenue, Float32Array);
    this.cost = g(this.cost, Float32Array);
    this.priceRatio = g(this.priceRatio, Float32Array);
    this.flags = g(this.flags, Uint8Array);
    this.cap = cap;
  }
  push(day: number, region: number, channel: number, store: number, sku: number, category: number, customer: number, order: number, qty: number, revenue: number, cost: number, priceRatio: number, flags: number) {
    if (this.n === this.cap) this.grow();
    const i = this.n++;
    this.day[i] = day;
    this.region[i] = region;
    this.channel[i] = channel;
    this.store[i] = store;
    this.sku[i] = sku;
    this.category[i] = category;
    this.customer[i] = customer;
    this.order[i] = order;
    this.qty[i] = qty;
    this.revenue[i] = revenue;
    this.cost[i] = cost;
    this.priceRatio[i] = priceRatio;
    this.flags[i] = flags;
  }
  finish(): Lines {
    const n = this.n;
    return {
      n,
      day: this.day.slice(0, n),
      region: this.region.slice(0, n),
      channel: this.channel.slice(0, n),
      store: this.store.slice(0, n),
      sku: this.sku.slice(0, n),
      category: this.category.slice(0, n),
      customer: this.customer.slice(0, n),
      order: this.order.slice(0, n),
      qty: this.qty.slice(0, n),
      revenue: this.revenue.slice(0, n),
      cost: this.cost.slice(0, n),
      priceRatio: this.priceRatio.slice(0, n),
      flags: this.flags.slice(0, n),
    };
  }
}

interface PendingOrder {
  r: number;
  c: number;
  s: number;
  cust: number; // -1 guest
  flags: number;
  forceSku?: number;
  priceMult?: number;
}

function roundPrice(x: number): number {
  return Math.max(4.99, Math.round(x) - 0.01);
}

export function generateDataset(seed = DEFAULT_SEED): Dataset {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const rng: Rng = mulberry32(seed);
  const N = DATA_DAYS;
  const R = REGIONS.length;
  const C = CHANNELS.length;
  const K = CATEGORIES.length;
  const cal = buildCalendar(DATA_START, N);

  // ---------- Catalogue ----------
  const categories: Category[] = CATEGORIES.map((c, i) => ({ id: i, name: c.name, short: c.short, margin: c.margin, leadTimeDays: c.leadTimeDays, trueElasticity: c.elasticity }));
  const subcategories: Subcategory[] = [];
  const products: Product[] = [];
  const subSeason: [number, number][] = [];
  const popularity: number[] = [];
  const decline: boolean[] = [];
  CATEGORIES.forEach((cat, k) => {
    cat.subcategories.forEach((sub) => {
      const sid = subcategories.length;
      subcategories.push({ id: sid, name: sub.name, category: k });
      subSeason.push(sub.season);
      sub.products.forEach((name) => {
        const id = products.length;
        const [lo, hi] = sub.priceRange;
        const basePrice = roundPrice(Math.exp(Math.log(lo) + rng() * (Math.log(hi) - Math.log(lo))));
        const margin = Math.min(0.85, Math.max(0.12, cat.margin * (0.85 + 0.3 * rng())));
        const launched = rng() < 0.1;
        products.push({
          id,
          sku: `${cat.short}-${String(1001 + id)}`,
          name,
          category: k,
          subcategory: sid,
          basePrice,
          unitCost: Math.round(basePrice * (1 - margin) * 100) / 100,
          launchDay: launched ? Math.floor(330 + rng() * 300) : 0,
          onHand: 0,
        });
        popularity.push(Math.exp(normal(rng, 0, 0.65)) / Math.sqrt(basePrice / lo));
        decline.push(!launched && rng() < 0.07);
      });
    });
  });
  const P = products.length;
  const catProducts: number[][] = Array.from({ length: K }, () => []);
  products.forEach((p) => catProducts[p.category].push(p.id));
  // Hero SKU for the viral anomaly.
  const heroSku = products.find((p) => p.name === 'Pulse ANC Earbuds')?.id ?? 0;
  const fragranceSub = subcategories.find((s) => s.name === 'Fragrance')?.id ?? -1;

  // ---------- Stores ----------
  const stores: Store[] = [];
  const regionStores: number[][] = [];
  STORE_CITIES.forEach((cities, r) => {
    regionStores.push(
      cities.map((name) => {
        const id = stores.length;
        stores.push({ id, name, region: r, kind: 'physical' });
        return id;
      }),
    );
  });
  const digitalStore = REGIONS.map((_, r) => {
    const id = stores.length;
    stores.push({ id, name: `Digital — ${REGION_SHORT[r]}`, region: r, kind: 'digital' });
    return id;
  });
  const storeWeights = regionStores.map((ids) => makeSampler(ids.map((_, i) => 1 / (1 + 0.35 * i))));

  // ---------- Promo calendar & price index ----------
  const promo = new Uint8Array(N * K);
  const setPromo = (d: number, k: number, depth: number) => {
    if (d >= 0 && d < N) promo[d * K + k] = Math.max(promo[d * K + k], depth);
  };
  for (let d = 0; d < N; d++) {
    const { month, dom } = cal.info[d];
    for (let k = 0; k < K; k++) {
      const nm = CATEGORIES[k].name;
      if ([...cal.bf].some((b) => d >= b && d <= b + 3)) setPromo(d, k, nm === 'Grocery & Gourmet' ? 10 : nm === 'Electronics' ? 20 : 25);
      if ([...cal.bf].some((b) => d >= b - 7 && d < b) && ['Apparel', 'Electronics', 'Home & Kitchen'].includes(nm)) setPromo(d, k, 10);
      if (month === 11 && dom >= 26) setPromo(d, k, nm === 'Apparel' || nm === 'Footwear' ? 30 : 15);
      if (month === 0 && dom >= 2 && dom <= 10 && ['Apparel', 'Footwear', 'Home & Kitchen'].includes(nm)) setPromo(d, k, 20);
      if (cal.summer.has(d)) setPromo(d, k, 15);
    }
  }
  for (let k = 0; k < K; k++) {
    let d = Math.floor(rng() * 30);
    while (d < N) {
      const len = 3 + Math.floor(rng() * 5);
      const depth = [10, 15, 20, 25][Math.floor(rng() * 4)];
      for (let j = 0; j < len; j++) setPromo(d + j, k, depth);
      d += len + 32 + Math.floor(rng() * 30);
    }
  }
  const priceIdx = new Float32Array(N * K);
  for (let k = 0; k < K; k++) {
    let level = 1;
    let next = 20 + Math.floor(rng() * 40);
    const drift = CATEGORIES[k].name === 'Electronics' ? 0 : 0.018;
    for (let d = 0; d < N; d++) {
      if (d === next) {
        level = Math.min(1.22, Math.max(0.84, level * Math.exp(normal(rng, 0.004, 0.085))));
        next = d + 25 + Math.floor(rng() * 45);
      }
      priceIdx[d * K + k] = level * (1 + (drift * d) / 365);
    }
  }

  // ---------- Marketing ----------
  const marketing = new Float32Array(N * C);
  const totalMkt = new Float64Array(N);
  const burst = new Float32Array(N).fill(1);
  for (let d = 0; d < N; d++) if (rng() < 0.025) for (let j = 0; j < 7 && d + j < N; j++) burst[d + j] = 1.45;
  for (let d = 0; d < N; d++) {
    const { month } = cal.info[d];
    const q4 = month === 10 ? 1.35 : month === 11 ? 1.25 : month === 0 ? 0.85 : 1;
    const bfWeek = [...cal.bf].some((b) => d >= b - 6 && d <= b + 4) ? 1.5 : 1;
    for (let c = 0; c < C; c++) {
      const v = CHANNEL_MARKETING[c] * (1 + (CHANNEL_GROWTH[c] * 0.6 * d) / 365) * q4 * bfWeek * burst[d] * Math.exp(normal(rng, 0, 0.18));
      marketing[d * C + c] = Math.round(v);
      totalMkt[d] += marketing[d * C + c];
    }
  }
  let mktRef = 0;
  for (let d = 0; d < N; d++) mktRef += totalMkt[d] / N;

  // ---------- Category demand factors ----------
  const D = new Float64Array(N * K);
  const T = new Float64Array(N);
  const subSeasonVal = (sid: number, d: number) => {
    const [amp, peak] = subSeason[sid];
    return Math.max(0.05, 1 + amp * Math.cos((2 * Math.PI * (cal.info[d].doy - peak)) / 365));
  };
  const catSubs: number[][] = Array.from({ length: K }, () => []);
  subcategories.forEach((s) => catSubs[s.category].push(s.id));
  for (let d = 0; d < N; d++) {
    for (let k = 0; k < K; k++) {
      const cat = CATEGORIES[k];
      let seas = 0;
      for (const sid of catSubs[k]) seas += subSeasonVal(sid, d) / catSubs[k].length;
      const depth = promo[d * K + k];
      const r = priceIdx[d * K + k] * (1 - depth / 100);
      const lr = Math.log(r);
      const priceEff = Math.exp(cat.elasticity * lr + TRUE_CURVATURE * lr * lr + (depth > 0 ? TRUE_PROMO_LIFT * Math.min(1, depth / 20) : 0));
      D[d * K + k] = cat.share * seas * catHolidayMult(cal, k, d) * priceEff;
      T[d] += D[d * K + k];
    }
  }
  const Tref = CATEGORIES.reduce((s, c) => s + c.share, 0);

  // ---------- Shared intensities ----------
  const rawRegion = (r: number, d: number) => REGION_WEIGHTS[r] * Math.pow(1 + REGION_GROWTH[r], d / 365);
  const rawChannel = (c: number, d: number) => CHANNEL_WEIGHTS[c] * Math.pow(1 + CHANNEL_GROWTH[c], d / 365);
  const regionNorm = new Float64Array(N);
  const channelNorm = new Float64Array(N);
  for (let d = 0; d < N; d++) {
    for (let r = 0; r < R; r++) regionNorm[d] += rawRegion(r, d);
    for (let c = 0; c < C; c++) channelNorm[d] += rawChannel(c, d);
  }
  // Mix shifts over time but totals are governed by the base growth rate.
  const regionShare = (r: number, d: number) => rawRegion(r, d) / regionNorm[d];
  const channelShare = (c: number, d: number) => rawChannel(c, d) / channelNorm[d];
  const dayNoise = new Float64Array(N);
  for (let d = 0; d < N; d++) dayNoise[d] = Math.exp(normal(rng, 0, 0.07));
  const mktEff = (d: number) => Math.pow(totalMkt[d] / mktRef, TRUE_MARKETING_ELASTICITY);

  // Identified-customer intensity (for thinning) — channel-averaged.
  const Iid = new Float64Array(N);
  let IidMax = 0;
  for (let d = 0; d < N; d++) {
    let w = 0;
    for (let c = 0; c < C; c++) w += ID_CHANNEL_PREF[c] * WEEKLY[c][cal.info[d].dow] * holidayMult(cal, d, c, 0);
    Iid[d] = w * (T[d] / Tref) * mktEff(d) * dayNoise[d];
    if (Iid[d] > IidMax) IidMax = Iid[d];
  }

  const buckets: PendingOrder[][] = Array.from({ length: N }, () => []);

  // ---------- Customers ----------
  const PRE = 3000;
  const NEW = 6500;
  const nCust = PRE + NEW;
  const custRegion = new Uint8Array(nCust);
  const custAcq = new Int16Array(nCust);
  const custChannel = new Uint8Array(nCust);
  const acqWeight = (d: number) => Math.pow(1.3, d / 365) * Iid[d];
  let acqMax = 0;
  for (let d = 0; d < N; d++) acqMax = Math.max(acqMax, acqWeight(d));
  const regionSamplerAt = (d: number) => makeSampler(REGIONS.map((_, r) => regionShare(r, d)));
  const regionSamplers = [regionSamplerAt(0), regionSamplerAt(365), regionSamplerAt(729)];
  const chanSamplers = [0, 365, 729].map((d) => makeSampler(ID_CHANNEL_PREF.map((w, c) => w * Math.pow(1 + CHANNEL_GROWTH[c], d / 365))));
  const outage = new Set([isoToDay(DATA_START, '2025-09-16'), isoToDay(DATA_START, '2025-09-17')]);
  const viral = [isoToDay(DATA_START, '2026-03-19'), isoToDay(DATA_START, '2026-03-20')];
  const glitch = isoToDay(DATA_START, '2025-05-06');

  for (let i = 0; i < nCust; i++) {
    let acq: number;
    if (i < PRE) acq = -Math.floor(10 + rng() * 300);
    else {
      do acq = Math.floor(rng() * N);
      while (rng() > acqWeight(acq) / acqMax);
    }
    const era = acq < 240 ? 0 : acq < 480 ? 1 : 2;
    custAcq[i] = acq;
    custRegion[i] = regionSamplers[era](rng);
    custChannel[i] = chanSamplers[era](rng);
    // Behavioural type.
    const u = rng();
    const pChurn = u < 0.18 ? 0.025 + 0.035 * rng() : u < 0.52 ? 0.06 + 0.06 * rng() : 0.2 + 0.22 * rng();
    const gap = u < 0.18 ? 16 + 20 * rng() : u < 0.52 ? 32 + 35 * rng() : 55 + 90 * rng();
    const r = custRegion[i];
    const homeStore = regionStores[r][i % regionStores[r].length];
    const emit = (d: number, flags: number) => {
      const c = rng() < 0.75 ? custChannel[i] : Math.floor(rng() * C);
      if (c === STORES_CH && cal.info[d].month === 11 && cal.info[d].dom === 25) return;
      buckets[d].push({ r, c, s: c === STORES_CH ? homeStore : digitalStore[r], cust: i, flags });
    };
    let t = acq;
    let first = true;
    for (;;) {
      if (t >= N) break;
      if (t >= 0) emit(t, first ? FLAG_FIRST : FLAG_REPEAT);
      first = false;
      if (rng() < pChurn) break;
      // Next purchase via thinning of a non-homogeneous Poisson process.
      let accepted = false;
      while (!accepted) {
        t += Math.max(1, Math.round(-Math.log(1 - rng()) * gap * 0.28));
        if (t >= N) break;
        if (t < 0) {
          accepted = true;
          break;
        }
        accepted = rng() < Iid[t] / IidMax;
      }
    }
  }

  // ---------- Guest orders ----------
  for (let d = 0; d < N; d++) {
    const base = 140 * Math.pow(1.17, d / 365) * (T[d] / Tref) * mktEff(d) * dayNoise[d];
    for (let r = 0; r < R; r++) {
      const rs = regionShare(r, d);
      for (let c = 0; c < C; c++) {
        const lam = base * rs * channelShare(c, d) * GUEST_BIAS[c] * WEEKLY[c][cal.info[d].dow] * holidayMult(cal, d, c, r);
        const nOrders = poisson(rng, lam);
        for (let j = 0; j < nOrders; j++) {
          const s = c === STORES_CH ? regionStores[r][storeWeights[r](rng)] : digitalStore[r];
          buckets[d].push({ r, c, s, cust: -1, flags: FLAG_GUEST });
        }
      }
    }
  }

  // ---------- Injected anomalies ----------
  viral.forEach((d, j) => {
    const extra = j === 0 ? 260 : 120;
    for (let i = 0; i < extra; i++) buckets[d].push({ r: 0, c: 3, s: digitalStore[0], cust: -1, flags: FLAG_GUEST, forceSku: heroSku });
  });
  const fragranceSkus = products.filter((p) => p.subcategory === fragranceSub).map((p) => p.id);
  for (let i = 0; i < 230; i++) {
    const c = rng() < 0.6 ? 1 : 0;
    buckets[glitch].push({ r: 2, c, s: digitalStore[2], cust: -1, flags: FLAG_GUEST, forceSku: fragranceSkus[i % fragranceSkus.length], priceMult: 0.5 });
  }

  // ---------- Emit order lines ----------
  const lb = new LineBuffer(420_000);
  const ordersByCell = new Float64Array(N * R * C);
  const droppedByCell = new Float64Array(N * R * C);
  let orderId = 0;
  const lifecycle = (p: number, d: number) => {
    const pr = products[p];
    if (pr.launchDay > 0) {
      if (d < pr.launchDay) return 0;
      return Math.min(1.4, 0.2 + (d - pr.launchDay) / 60);
    }
    if (decline[p] && d > 380) return Math.max(0.15, 1 - (d - 380) / 300);
    return 1;
  };
  const catW = new Float64Array(K);
  for (let d = 0; d < N; d++) {
    const skuSamplers = catProducts.map((ids) => {
      const w = ids.map((p) => popularity[p] * lifecycle(p, d) * subSeasonVal(products[p].subcategory, d));
      return makeSampler(w);
    });
    const guestCat = makeSampler(Array.from({ length: K }, (_, k) => D[d * K + k]));
    const bucket = buckets[d];
    // Deterministic shuffle so order ids interleave guests and members.
    for (let i = bucket.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = bucket[i];
      bucket[i] = bucket[j];
      bucket[j] = tmp;
    }
    for (const o of bucket) {
      const cell = (d * R + o.r) * C + o.c;
      if (outage.has(d) && o.r === 1 && (o.c === 0 || o.c === 1) && rng() < 0.93) {
        droppedByCell[cell]++;
        continue;
      }
      ordersByCell[cell]++;
      const oid = orderId++;
      const nLines = o.forceSku !== undefined ? 1 : 1 + Math.min(3, poisson(rng, 0.55));
      for (let li = 0; li < nLines; li++) {
        let k: number;
        let p: number;
        if (o.forceSku !== undefined) {
          p = o.forceSku;
          k = products[p].category;
        } else {
          if (o.cust >= 0) {
            const f1 = (o.cust * 7 + 3) % K;
            const f2 = (o.cust * 13 + 5) % K;
            let tot = 0;
            for (let q = 0; q < K; q++) {
              catW[q] = D[d * K + q] * (q === f1 ? 2.6 : q === f2 ? 1.8 : 1);
              tot += catW[q];
            }
            let x = rng() * tot;
            k = K - 1;
            for (let q = 0; q < K; q++) {
              x -= catW[q];
              if (x <= 0) {
                k = q;
                break;
              }
            }
          } else k = guestCat(rng);
          p = catProducts[k][skuSamplers[k](rng)];
        }
        const pr = products[p];
        const depth = promo[d * K + k];
        const ratio = priceIdx[d * K + k] * (1 - depth / 100) * (o.priceMult ?? 1);
        const price = Math.round(pr.basePrice * ratio * 100) / 100;
        const qty = 1 + poisson(rng, CATEGORIES[k].qtyExtra * 0.6);
        const unitCost = pr.unitCost * (1 + (CATEGORIES[k].costInflation * d) / 365);
        let flags = o.flags;
        if (depth > 0 || o.priceMult) flags |= FLAG_PROMO;
        lb.push(d, o.r, o.c, o.s, p, k, o.cust, oid, qty, price * qty, unitCost * qty, ratio, flags);
      }
    }
  }
  const lines = lb.finish();

  // ---------- Sessions / visits ----------
  const sessions = new Float32Array(N * R * C);
  for (let d = 0; d < N; d++) {
    let promoInt = 0;
    for (let k = 0; k < K; k++) promoInt += promo[d * K + k] / K;
    for (let r = 0; r < R; r++)
      for (let c = 0; c < C; c++) {
        const cell = (d * R + r) * C + c;
        const conv = CHANNEL_CONVERSION[c] * (1 + 0.012 * (promoInt / 2)) * (1 + (0.05 * d) / 365) * (c === 1 ? 1 + (0.08 * d) / 365 : 1);
        sessions[cell] = Math.round(((ordersByCell[cell] + droppedByCell[cell]) / conv) * Math.exp(normal(rng, 0, 0.05)));
      }
  }

  // ---------- Inventory ----------
  const recentUnits = new Float64Array(P);
  for (let i = 0; i < lines.n; i++) if (lines.day[i] >= N - 28) recentUnits[lines.sku[i]] += lines.qty[i];
  products.forEach((p, i) => {
    const daily = recentUnits[i] / 28;
    const cover = rng() < 0.09 ? 3 + rng() * 10 : 40 + rng() * 75;
    p.onHand = Math.round(daily * cover);
  });

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    seed,
    startDate: DATA_START,
    nDays: N,
    regions: [...REGIONS],
    regionShort: [...REGION_SHORT],
    channels: [...CHANNELS],
    categories,
    subcategories,
    products,
    stores,
    customers: { n: nCust, region: custRegion, acqDay: custAcq, channel: custChannel },
    lines,
    sessions,
    marketing,
    promo,
    anomalies: [
      { day: [...outage][0], label: 'EU web/app checkout outage' },
      { day: viral[0], label: 'Viral social post — Pulse ANC Earbuds (NA Marketplace)' },
      { day: glitch, label: 'APAC fragrance pricing glitch (50% off)' },
    ],
    generationMs: Math.round(t1 - t0),
  };
}
