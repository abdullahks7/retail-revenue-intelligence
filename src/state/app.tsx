import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DATA_DAYS, DATA_START } from '../lib/data/generate';
import type { Filters } from '../lib/data/query';
import { dayToISO, isoToDay } from '../lib/utils/dates';

export const VIEWS = ['overview', 'forecast', 'pricing', 'segments', 'cohorts', 'products', 'insights'] as const;
export type View = (typeof VIEWS)[number];

export interface AppState {
  view: View;
  from: number;
  to: number;
  regions: number[];
  channels: number[];
  categories: number[];
  // Forecast
  fMetric: 'revenue' | 'units';
  fSku: number | null;
  fHorizon: number;
  fBacktest: boolean;
  // Pricing
  pCat: number;
  pPrice: number;
  pPromo: number;
  pMkt: number;
  // Segments
  k: number;
  seg: number | null;
  // Cohorts
  cohort: number | null;
  cMetric: 'retention' | 'revenue';
  // Products
  tab: 'products' | 'stores';
  q: string;
  sort: string;
  dir: 'asc' | 'desc';
  page: number;
  sku: number | null;
  focusDay: number | null;
}

export const LAST_DAY = DATA_DAYS - 1;

export const DEFAULTS: AppState = {
  view: 'overview',
  from: LAST_DAY - 89,
  to: LAST_DAY,
  regions: [],
  channels: [],
  categories: [],
  fMetric: 'revenue',
  fSku: null,
  fHorizon: 30,
  fBacktest: false,
  pCat: 0,
  pPrice: 0,
  pPromo: 0,
  pMkt: 0,
  k: 5,
  seg: null,
  cohort: null,
  cMetric: 'retention',
  tab: 'products',
  q: '',
  sort: 'revenue',
  dir: 'desc',
  page: 0,
  sku: null,
  focusDay: null,
};

const clampInt = (v: string | null, lo: number, hi: number, d: number) => {
  if (v === null || v === '') return d;
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d;
};
const list = (v: string | null, max: number) =>
  v
    ? v
        .split(',')
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 0 && n < max)
    : [];

/** URL <-> state. Short keys keep shared links readable. */
export function parseURL(search: string): AppState {
  const p = new URLSearchParams(search);
  const s: AppState = { ...DEFAULTS };
  const v = p.get('view');
  if (v && (VIEWS as readonly string[]).includes(v)) s.view = v as View;
  const day = (k: string, d: number) => {
    const x = p.get(k);
    if (!x || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return d;
    return Math.min(LAST_DAY, Math.max(0, isoToDay(DATA_START, x)));
  };
  s.from = day('from', s.from);
  s.to = day('to', s.to);
  if (s.from > s.to) [s.from, s.to] = [s.to, s.from];
  s.regions = list(p.get('r'), 4);
  s.channels = list(p.get('c'), 4);
  s.categories = list(p.get('cat'), 8);
  s.fMetric = p.get('fm') === 'units' ? 'units' : 'revenue';
  s.fSku = p.has('fsku') ? clampInt(p.get('fsku'), 0, 999, 0) : null;
  s.fHorizon = clampInt(p.get('h'), 7, 90, DEFAULTS.fHorizon);
  s.fBacktest = p.get('bt') === '1';
  s.pCat = clampInt(p.get('pc'), 0, 7, 0);
  s.pPrice = clampInt(p.get('pp'), -40, 40, 0);
  s.pPromo = clampInt(p.get('promo'), 0, 40, 0);
  s.pMkt = clampInt(p.get('mkt'), -50, 100, 0);
  s.k = clampInt(p.get('k'), 2, 8, DEFAULTS.k);
  s.seg = p.has('seg') ? clampInt(p.get('seg'), 0, 7, 0) : null;
  s.cohort = p.has('coh') ? clampInt(p.get('coh'), 0, 99, 0) : null;
  s.cMetric = p.get('cm') === 'revenue' ? 'revenue' : 'retention';
  s.tab = p.get('tab') === 'stores' ? 'stores' : 'products';
  s.q = p.get('q') ?? '';
  s.sort = p.get('sort') ?? DEFAULTS.sort;
  s.dir = p.get('dir') === 'asc' ? 'asc' : 'desc';
  s.page = clampInt(p.get('pg'), 0, 999, 0);
  s.sku = p.has('sku') ? clampInt(p.get('sku'), 0, 999, 0) : null;
  s.focusDay = p.has('day') ? day('day', 0) : null;
  return s;
}

export function toURL(s: AppState): string {
  const p = new URLSearchParams();
  const set = (k: string, v: string | number, d: string | number) => {
    if (v !== d) p.set(k, String(v));
  };
  set('view', s.view, DEFAULTS.view);
  set('from', dayToISO(DATA_START, s.from), dayToISO(DATA_START, DEFAULTS.from));
  set('to', dayToISO(DATA_START, s.to), dayToISO(DATA_START, DEFAULTS.to));
  if (s.regions.length) p.set('r', s.regions.join(','));
  if (s.channels.length) p.set('c', s.channels.join(','));
  if (s.categories.length) p.set('cat', s.categories.join(','));
  set('fm', s.fMetric, DEFAULTS.fMetric);
  if (s.fSku !== null) p.set('fsku', String(s.fSku));
  set('h', s.fHorizon, DEFAULTS.fHorizon);
  if (s.fBacktest) p.set('bt', '1');
  set('pc', s.pCat, 0);
  set('pp', s.pPrice, 0);
  set('promo', s.pPromo, 0);
  set('mkt', s.pMkt, 0);
  set('k', s.k, DEFAULTS.k);
  if (s.seg !== null) p.set('seg', String(s.seg));
  if (s.cohort !== null) p.set('coh', String(s.cohort));
  set('cm', s.cMetric, DEFAULTS.cMetric);
  set('tab', s.tab, DEFAULTS.tab);
  set('q', s.q, '');
  set('sort', s.sort, DEFAULTS.sort);
  set('dir', s.dir, DEFAULTS.dir);
  set('pg', s.page, 0);
  if (s.sku !== null) p.set('sku', String(s.sku));
  if (s.focusDay !== null) p.set('day', dayToISO(DATA_START, s.focusDay));
  const q = p.toString();
  return q ? `?${q}` : '';
}

interface AppCtx {
  state: AppState;
  set: (patch: Partial<AppState>) => void;
  filters: Filters;
  go: (view: View, patch?: Partial<AppState>) => void;
  reset: () => void;
}

const Ctx = createContext<AppCtx | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(() => parseURL(window.location.search));
  const first = useRef(true);
  const set = useCallback((patch: Partial<AppState>) => setState((s) => ({ ...s, ...patch })), []);
  const go = useCallback((view: View, patch: Partial<AppState> = {}) => setState((s) => ({ ...s, view, ...patch })), []);
  const reset = useCallback(() => setState((s) => ({ ...s, from: DEFAULTS.from, to: DEFAULTS.to, regions: [], channels: [], categories: [], focusDay: null })), []);

  // State -> URL (replaceState for in-view tweaks; pushState on view change).
  const lastView = useRef(state.view);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const url = `${window.location.pathname}${toURL(state)}`;
    if (lastView.current !== state.view) window.history.pushState(null, '', url);
    else window.history.replaceState(null, '', url);
    lastView.current = state.view;
  }, [state]);

  useEffect(() => {
    const onPop = () => {
      const s = parseURL(window.location.search);
      lastView.current = s.view;
      setState(s);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const filters = useMemo<Filters>(
    () => ({ from: state.from, to: state.to, regions: state.regions, channels: state.channels, categories: state.categories }),
    [state.from, state.to, state.regions, state.channels, state.categories],
  );
  const value = useMemo(() => ({ state, set, filters, go, reset }), [state, set, filters, go, reset]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useApp outside provider');
  return c;
}
