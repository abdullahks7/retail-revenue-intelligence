/**
 * Rule- and statistics-based narrative insights. Every sentence is computed
 * from the filtered data — no LLM, so the numbers are always reproducible.
 */
import { buildCalendar, type Calendar } from '../data/generate';
import { baseIndex, daily, groupBy, kpis, rangeOf, type Filters } from '../data/query';
import type { Dataset } from '../data/types';
import { rollingZ } from '../ml/metrics';
import { fmtDay } from '../utils/dates';
import { money, pct, signedMoney, signedPct, signedPp } from '../utils/format';
import { runForecast } from './forecast';
import { prevRange, productRows } from './products';

export type Severity = 'critical' | 'warning' | 'positive' | 'info';
export type InsightKind = 'anomaly' | 'mover' | 'forecast' | 'margin' | 'customer' | 'trend' | 'inventory';

export interface InsightAction {
  label: string;
  view: 'overview' | 'forecast' | 'pricing' | 'segments' | 'cohorts' | 'products' | 'insights';
  categories?: number[];
  regions?: number[];
  channels?: number[];
  sku?: number;
  focusDay?: number;
}

export interface Insight {
  id: string;
  kind: InsightKind;
  severity: Severity;
  title: string;
  body: string;
  metric?: string;
  action?: InsightAction;
  /** For anomalies: day index, z-score. */
  day?: number;
  z?: number;
}

let calCache: Calendar | null = null;
function cal(ds: Dataset) {
  if (!calCache || calCache.info.length !== ds.nDays) calCache = buildCalendar(ds.startDate, ds.nDays);
  return calCache;
}

function isCalendarEvent(c: Calendar, d: number): boolean {
  const { month, dom } = c.info[d];
  for (const b of c.bf) if (d >= b - 2 && d <= b + 4) return true;
  if (month === 11 && dom >= 20) return true;
  if (month === 0 && dom <= 2) return true;
  return c.singles.has(d) || c.summer.has(d);
}

export interface AnomalyPoint {
  day: number;
  value: number;
  expected: number;
  z: number;
  explained: boolean;
}

/**
 * Rolling z-score on day-of-week-adjusted revenue. Each day is compared with
 * the trailing 28 days (excluding itself); |z| >= threshold is flagged.
 */
export function detectAnomalies(ds: Dataset, f: Filters, threshold = 3.2): AnomalyPoint[] {
  const idx = baseIndex(ds, f);
  const start = Math.max(0, f.from - 63);
  const dly = daily(ds, idx, start, f.to);
  const y = Array.from(dly.revenue);
  const c = cal(ds);
  // Day-of-week multiplicative index (medians are robust to spikes).
  const byDow: number[][] = Array.from({ length: 7 }, () => []);
  y.forEach((v, i) => byDow[c.info[start + i].dow].push(v));
  const med = (a: number[]) => {
    const s = [...a].sort((p, q) => p - q);
    return s.length ? s[Math.floor(s.length / 2)] : 0;
  };
  const dowMed = byDow.map(med);
  const overall = med(y) || 1;
  const factor = dowMed.map((m) => (m > 0 ? m / overall : 1));
  const adj = y.map((v, i) => v / factor[c.info[start + i].dow]);
  const W = 28;
  const z = rollingZ(adj, W);
  const out: AnomalyPoint[] = [];
  for (let i = Math.max(W, f.from - start); i < y.length; i++) {
    if (Math.abs(z[i]) < threshold) continue;
    let m = 0;
    for (let j = i - W; j < i; j++) m += adj[j] / W;
    const d = start + i;
    out.push({ day: d, value: y[i], expected: m * factor[c.info[d].dow], z: z[i], explained: isCalendarEvent(c, d) });
  }
  return out;
}

function driver(ds: Dataset, f: Filters, day: number): string {
  // Compare the day with the average of the same weekday over the previous 4 weeks, by region×channel and category.
  const idx = baseIndex(ds, f);
  const L = ds.lines;
  const R = ds.regions.length;
  const C = ds.channels.length;
  const K = ds.categories.length;
  const cellNow = new Float64Array(R * C);
  const cellRef = new Float64Array(R * C);
  const catNow = new Float64Array(K);
  const catRef = new Float64Array(K);
  const add = (d: number, w: number, cell: Float64Array, cat: Float64Array) => {
    if (d < 0) return;
    const [s, e] = rangeOf(ds, idx, d, d);
    for (let p = s; p < e; p++) {
      const i = idx[p];
      cell[L.region[i] * C + L.channel[i]] += L.revenue[i] * w;
      cat[L.category[i]] += L.revenue[i] * w;
    }
  };
  add(day, 1, cellNow, catNow);
  for (let k = 1; k <= 4; k++) add(day - 7 * k, 0.25, cellRef, catRef);
  let bestCell = 0;
  let bestCellD = 0;
  for (let i = 0; i < R * C; i++) {
    const dd = cellNow[i] - cellRef[i];
    if (Math.abs(dd) > Math.abs(bestCellD)) {
      bestCellD = dd;
      bestCell = i;
    }
  }
  let bestCat = 0;
  let bestCatD = 0;
  for (let i = 0; i < K; i++) {
    const dd = catNow[i] - catRef[i];
    if (Math.abs(dd) > Math.abs(bestCatD)) {
      bestCatD = dd;
      bestCat = i;
    }
  }
  const r = Math.floor(bestCell / C);
  const ch = bestCell % C;
  return `Largest gap vs. the same weekday's 4-week average: ${ds.regions[r]} · ${ds.channels[ch]} (${signedMoney(bestCellD)}); by category, ${ds.categories[bestCat].name} (${signedMoney(bestCatD)}).`;
}

const cache = new Map<string, Insight[]>();

export function generateInsights(ds: Dataset, f: Filters): Insight[] {
  const key = JSON.stringify(f);
  const hit = cache.get(key);
  if (hit) return hit;
  const out: Insight[] = [];
  const idx = baseIndex(ds, f);
  const [pf, pt] = prevRange(f);
  const hasPrev = pf >= 0;
  const cur = kpis(ds, idx, f);
  const prev = hasPrev ? kpis(ds, idx, f, pf, pt) : null;
  const len = f.to - f.from + 1;

  // 1. Headline trend + biggest contributor.
  if (prev && prev.revenue > 0) {
    const g = cur.revenue / prev.revenue - 1;
    const dims: ('category' | 'region' | 'channel')[] = ['category', 'region', 'channel'];
    let best = { label: '', delta: 0 };
    for (const dim of dims) {
      const a = groupBy(ds, idx, f.from, f.to, dim);
      const b = groupBy(ds, idx, pf, pt, dim);
      a.forEach((r, i) => {
        const delta = r.revenue - b[i].revenue;
        if (Math.sign(delta) === Math.sign(g) && Math.abs(delta) > Math.abs(best.delta)) {
          const names = dim === 'category' ? ds.categories.map((c) => c.name) : dim === 'region' ? ds.regions : ds.channels;
          best = { label: names[r.key], delta };
        }
      });
    }
    out.push({
      id: 'trend',
      kind: 'trend',
      severity: g >= 0 ? 'positive' : 'warning',
      title: `Revenue ${g >= 0 ? 'up' : 'down'} ${signedPct(g)} vs. previous ${len} days`,
      body: `${money(cur.revenue)} in the selected period vs. ${money(prev.revenue)} before. ${best.label ? `${best.label} contributed the most (${signedMoney(best.delta)}).` : ''} AOV moved ${signedPct(cur.aov / (prev.aov || 1) - 1)} and conversion ${signedPp(cur.conversion - prev.conversion, 2)}.`,
      metric: signedPct(g),
      action: { label: 'Open overview', view: 'overview' },
    });
  }

  // 2. Anomalies.
  const anomalies = detectAnomalies(ds, f);
  const unexplained = anomalies.filter((a) => !a.explained).sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
  unexplained.slice(0, 3).forEach((a) => {
    const dev = a.expected > 0 ? a.value / a.expected - 1 : 0;
    out.push({
      id: `anomaly-${a.day}`,
      kind: 'anomaly',
      severity: a.z < 0 ? 'critical' : 'warning',
      title: `${a.z < 0 ? 'Revenue drop' : 'Revenue spike'} on ${fmtDay(ds.startDate, a.day)} (${signedPct(dev, 0)} vs. expected)`,
      body: `Actual ${money(a.value)} vs. ~${money(a.expected)} expected (rolling z = ${a.z.toFixed(1)}). ${driver(ds, f, a.day)}`,
      metric: `z ${a.z.toFixed(1)}`,
      day: a.day,
      z: a.z,
      action: { label: 'Inspect day', view: 'overview', focusDay: a.day },
    });
  });
  const explained = anomalies.filter((a) => a.explained).length;
  if (explained > 0) {
    out.push({
      id: 'calendar',
      kind: 'anomaly',
      severity: 'info',
      title: `${explained} statistical outlier${explained > 1 ? 's' : ''} explained by retail calendar events`,
      body: 'Black Friday / Cyber Monday, Christmas, Singles’ Day and summer-sale days exceed the 3.2σ threshold but match known events, so they are not raised as alerts. The forecast model learns these via its 52-week seasonal component.',
    });
  }

  // 3. Movers.
  const rows = productRows(ds, f).filter((r) => r.growth !== null);
  if (hasPrev && rows.length) {
    const [ppf, ppt] = [pf, pt];
    const prevRev = groupBy(ds, idx, ppf, ppt, 'sku');
    const withDelta = rows.map((r) => ({ r, delta: r.revenue - prevRev[r.id].revenue })).sort((a, b) => b.delta - a.delta);
    const up = withDelta[0];
    const down = withDelta[withDelta.length - 1];
    if (up && up.delta > 0)
      out.push({
        id: `mover-up-${up.r.id}`,
        kind: 'mover',
        severity: 'positive',
        title: `Top riser: ${up.r.name}`,
        body: `${signedMoney(up.delta)} (${signedPct(up.r.growth)}) vs. the previous period — now ${pct(up.r.share)} of selected revenue. Check stock cover: ${Number.isFinite(up.r.coverDays) ? `${up.r.coverDays.toFixed(0)} days` : 'n/a'} on hand vs. a ${up.r.leadTime}-day lead time.`,
        metric: signedPct(up.r.growth),
        action: { label: 'Open product', view: 'products', sku: up.r.id },
      });
    if (down && down.delta < 0)
      out.push({
        id: `mover-down-${down.r.id}`,
        kind: 'mover',
        severity: 'warning',
        title: `Biggest decliner: ${down.r.name}`,
        body: `${signedMoney(down.delta)} (${signedPct(down.r.growth)}) vs. the previous period in ${ds.categories[down.r.category].name}. Review pricing, availability and promo cadence.`,
        metric: signedPct(down.r.growth),
        action: { label: 'Open product', view: 'products', sku: down.r.id },
      });
  }

  // 4. Margin compression by category.
  if (hasPrev) {
    const a = groupBy(ds, idx, f.from, f.to, 'category');
    const b = groupBy(ds, idx, pf, pt, 'category');
    const changes = a
      .map((r, i) => ({ k: r.key, m: r.revenue ? 1 - r.cost / r.revenue : 0, pm: b[i].revenue ? 1 - b[i].cost / b[i].revenue : 0, rev: r.revenue }))
      .filter((x) => x.rev > 0 && b[x.k].revenue > 0)
      .map((x) => ({ ...x, d: x.m - x.pm }))
      .sort((p, q) => p.d - q.d);
    const worst = changes[0];
    if (worst && worst.d < -0.005) {
      out.push({
        id: `margin-${worst.k}`,
        kind: 'margin',
        severity: worst.d < -0.015 ? 'critical' : 'warning',
        title: `${ds.categories[worst.k].name} gross margin ${signedPp(worst.d)}`,
        body: `Margin fell from ${pct(worst.pm)} to ${pct(worst.m)}. Unit costs are rising faster than realised prices — use the pricing simulator to test a list-price move against the estimated elasticity.`,
        metric: signedPp(worst.d),
        action: { label: 'Simulate pricing', view: 'pricing', categories: [worst.k] },
      });
    }
  }

  // 5. Forecast outlook vs. same period last year.
  try {
    const fc = runForecast(ds, { dims: f, metric: 'revenue', sku: null, horizon: 30, to: f.to, backtest: false });
    const next = fc.mean.reduce((s, v) => s + v, 0);
    const lo = fc.lower80.reduce((s, v) => s + v, 0);
    const hi = fc.upper80.reduce((s, v) => s + v, 0);
    const lyFrom = f.to + 1 - 364;
    let ly = 0;
    if (lyFrom >= 0) {
      const d = daily(ds, idx, lyFrom, lyFrom + 29);
      ly = d.revenue.reduce((s, v) => s + v, 0);
    }
    const yoy = ly > 0 ? next / ly - 1 : null;
    out.push({
      id: 'forecast',
      kind: 'forecast',
      severity: yoy !== null && yoy < 0 ? 'warning' : 'info',
      title: `Next 30 days forecast: ${money(next)}${yoy !== null ? ` (${signedPct(yoy)} YoY)` : ''}`,
      body: `Holt-Winters (weekly + 52-week seasonality) projects ${money(lo)}–${money(hi)} at 80% confidence. ${yoy !== null && yoy < 0 ? 'Below last year — consider pulling forward promotions.' : 'Plan inventory and staffing against the upper band for peak days.'}`,
      metric: yoy !== null ? signedPct(yoy) : undefined,
      action: { label: 'Open forecast', view: 'forecast' },
    });
  } catch {
    /* insufficient history */
  }

  // 6. Stock-out risk.
  const all = productRows(ds, f);
  const risky = all.filter((r) => r.velocity > 0.2 && r.coverDays < r.leadTime).sort((a, b) => a.coverDays / a.leadTime - b.coverDays / b.leadTime);
  if (risky.length) {
    const top = risky[0];
    const lostPerDay = top.velocity * top.avgPrice;
    out.push({
      id: 'stockout',
      kind: 'inventory',
      severity: 'critical',
      title: `${risky.length} SKU${risky.length > 1 ? 's' : ''} will stock out before replenishment`,
      body: `Most urgent: ${top.name} — ${top.coverDays.toFixed(0)} days of cover vs. a ${top.leadTime}-day supplier lead time, selling ${top.velocity.toFixed(1)} units/day (~${money(lostPerDay)}/day revenue at risk). ${risky
        .slice(1, 3)
        .map((r) => r.name)
        .join(', ')}${risky.length > 1 ? ' are next.' : ''}`,
      metric: `${risky.length} SKUs`,
      action: { label: 'Review products', view: 'products', sku: top.id },
    });
  }

  // 7. Customers.
  if (prev) {
    const d = cur.returningRate - prev.returningRate;
    out.push({
      id: 'returning',
      kind: 'customer',
      severity: d >= 0 ? 'positive' : 'warning',
      title: `Returning-customer rate ${pct(cur.returningRate)} (${signedPp(d)})`,
      body: `${cur.customers.toLocaleString('en-US')} identified customers purchased in the period. ${d < 0 ? 'Retention is softening — target the At-Risk segment with a win-back flow.' : 'Loyalty is strengthening — protect Champions with perks rather than discounts.'}`,
      metric: signedPp(d),
      action: { label: 'View segments', view: 'segments' },
    });
  }

  // 8. Fastest-growing channel share.
  if (hasPrev) {
    const a = groupBy(ds, idx, f.from, f.to, 'channel');
    const b = groupBy(ds, idx, pf, pt, 'channel');
    const ta = a.reduce((s, r) => s + r.revenue, 0);
    const tb = b.reduce((s, r) => s + r.revenue, 0);
    if (ta > 0 && tb > 0) {
      const shifts = a.map((r, i) => ({ k: r.key, d: r.revenue / ta - b[i].revenue / tb, s: r.revenue / ta })).sort((p, q) => q.d - p.d);
      const top = shifts[0];
      if (top.d > 0.002)
        out.push({
          id: `channel-${top.k}`,
          kind: 'trend',
          severity: 'info',
          title: `${ds.channels[top.k]} gaining share (${signedPp(top.d)})`,
          body: `${ds.channels[top.k]} now drives ${pct(top.s)} of revenue. Re-balance marketing budget towards the channel with the best marginal return.`,
          metric: signedPp(top.d),
          action: { label: 'Filter channel', view: 'overview', channels: [top.k] },
        });
    }
  }

  const order: Record<Severity, number> = { critical: 0, warning: 1, positive: 2, info: 3 };
  out.sort((a, b) => order[a.severity] - order[b.severity]);
  if (cache.size > 30) cache.delete(cache.keys().next().value as string);
  cache.set(key, out);
  return out;
}
