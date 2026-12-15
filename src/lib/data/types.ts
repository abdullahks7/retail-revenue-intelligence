export interface Product {
  id: number;
  sku: string;
  name: string;
  category: number;
  subcategory: number; // global subcategory index
  basePrice: number;
  unitCost: number;
  launchDay: number;
  onHand: number;
}

export interface Subcategory {
  id: number;
  name: string;
  category: number;
}

export interface Category {
  id: number;
  name: string;
  short: string;
  margin: number;
  leadTimeDays: number;
  trueElasticity: number;
}

export interface Store {
  id: number;
  name: string;
  region: number;
  kind: 'physical' | 'digital';
}

/** Columnar order-line fact table. Lines are sorted by day, then order. */
export interface Lines {
  n: number;
  day: Uint16Array;
  region: Uint8Array;
  channel: Uint8Array;
  store: Uint8Array;
  sku: Uint16Array;
  category: Uint8Array;
  customer: Int32Array; // -1 = guest
  order: Uint32Array;
  qty: Uint16Array;
  revenue: Float32Array;
  cost: Float32Array;
  /** Paid price / product base price (captures promos + list-price moves). */
  priceRatio: Float32Array;
  flags: Uint8Array;
}

export const FLAG_REPEAT = 1;
export const FLAG_PROMO = 2;
export const FLAG_GUEST = 4;
export const FLAG_FIRST = 8;

export interface Customers {
  n: number;
  region: Uint8Array;
  acqDay: Int16Array; // negative = acquired before data window
  channel: Uint8Array;
}

export interface Dataset {
  seed: number;
  startDate: string; // ISO yyyy-mm-dd of day 0
  nDays: number;
  regions: string[];
  regionShort: string[];
  channels: string[];
  categories: Category[];
  subcategories: Subcategory[];
  products: Product[];
  stores: Store[];
  customers: Customers;
  lines: Lines;
  /** Visits per day × region × channel: index = (d * R + r) * C + c */
  sessions: Float32Array;
  /** Marketing spend per day × channel. */
  marketing: Float32Array;
  /** Promo depth (%) per day × category. */
  promo: Uint8Array;
  /** Ground-truth anomalies injected (for transparency in docs/tests). */
  anomalies: { day: number; label: string }[];
  generationMs: number;
}
