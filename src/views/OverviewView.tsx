import type { EChartsOption } from 'echarts';
import { motion } from 'framer-motion';
import { AlertTriangle, ArrowRight, Sparkles, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { EChart } from '../components/charts/EChart';
import { axisCommon, baseTooltip, dot, useChartTheme } from '../components/charts/theme';
import { Sparkline } from '../components/ui/Sparkline';
import { Badge, Card, cx, Delta, InfoTip, Segmented } from '../components/ui/primitives';
import { detectAnomalies, generateInsights } from '../lib/analytics/insights';
import { prevRange } from '../lib/analytics/products';
import { baseIndex, groupBy, kpis, rangeOf, type KPISet } from '../lib/data/query';
import { fmtDay, fmtDayShort } from '../lib/utils/dates';
import { money, num, pct, signedMoney, signedPp, signedPct } from '../lib/utils/format';
import { useApp } from '../state/app';
import { useDataset } from '../state/dataset';
import { useExport } from '../state/export';
import { SeverityIcon } from '../components/ui/SeverityIcon';

type MetricKey = 'revenue' | 'orders' | 'aov' | 'conversion' | 'grossMargin' | 'returningRate';

const METRICS: { key: MetricKey; label: string; fmt: (v: number) => string; delta: 'pct' | 'pp'; tip: string }[] = [
  { key: 'revenue', label: 'Revenue', fmt: (v) => money(v), delta: 'pct', tip: 'Net sales after discounts, before returns and tax.' },
  { key: 'orders', label: 'Orders', fmt: (v) => num(v), delta: 'pct', tip: 'Distinct orders containing at least one line matching the filters.' },
  { key: 'aov', label: 'Avg. order value', fmt: (v) => money(v, { cents: true, compact: false }), delta: 'pct', tip: 'Revenue ÷ orders.' },
  { key: 'conversion', label: 'Conversion', fmt: (v) => pct(v, 2), delta: 'pp', tip: 'Orders ÷ visits (web/app sessions + store footfall) for the selected regions & channels.' },
  { key: 'grossMargin', label: 'Gross margin', fmt: (v) => pct(v), delta: 'pp', tip: '(Revenue − COGS) ÷ revenue.' },
  { key: 'returningRate', label: 'Returning customers', fmt: (v) => pct(v), delta: 'pp', tip: 'Share of identified purchasing customers who had bought before (or bought again within the period).' },
];

interface Bucket {
  start: number;
  end: number;
  k: KPISet;
}

function buckets(ds: ReturnType<typeof useDataset>, idx: Uint32Array, f: Parameters<typeof kpis>[2], from: number, to: number, size: number): (Bucket | null)[] {
  const out: (Bucket | null)[] = [];
  // Align buckets to the end of the range so the latest bucket is always complete;
  // a leading partial bucket is dropped for multi-day buckets.
  const first = size > 1 ? from + ((to - from + 1) % size) : from;
  for (let s = first; s <= to; s += size) {
    const e = Math.min(to, s + size - 1);
    if (e < 0) {
      out.push(null);
      continue;
    }
    out.push({ start: s, end: e, k: kpis(ds, idx, f, Math.max(0, s), e) });
  }
  return out;
}

export function OverviewView() {
  const ds = useDataset();
  const { filters: f, state, set, go } = useApp();
  const t = useChartTheme();
  const [metric, setMetric] = useState<MetricKey>('revenue');
  const len = f.to - f.from + 1;
  const autoGran = len > 120 ? 7 : 1;
  const [granPref, setGranPref] = useState<0 | 1 | 7>(0);
  const gran = granPref === 0 ? autoGran : granPref;

  const data = useMemo(() => {
    const idx = baseIndex(ds, f);
    const [pf, pt] = prevRange(f);
    const cur = kpis(ds, idx, f);
    const prev = pf >= 0 ? kpis(ds, idx, f, pf, pt) : null;
    const cb = buckets(ds, idx, f, f.from, f.to, gran);
    const pb = buckets(ds, idx, f, pf, pt, gran);
    const sparkSize = len > 60 ? 7 : 1;
    const spark = buckets(ds, idx, f, f.from, f.to, sparkSize);
    const byCat = groupBy(ds, idx, f.from, f.to, 'category');
    const byCatPrev = pf >= 0 ? groupBy(ds, idx, pf, pt, 'category') : null;
    const byCh = groupBy(ds, idx, f.from, f.to, 'channel');
    const byChPrev = pf >= 0 ? groupBy(ds, idx, pf, pt, 'channel') : null;
    const byReg = groupBy(ds, idx, f.from, f.to, 'region');
    const byRegPrev = pf >= 0 ? groupBy(ds, idx, pf, pt, 'region') : null;
    const anomalies = detectAnomalies(ds, f).filter((a) => !a.explained);
    return { idx, cur, prev, cb, pb, spark, byCat, byCatPrev, byCh, byChPrev, byReg, byRegPrev, anomalies };
  }, [ds, f, gran, len]);

  const insights = useMemo(() => generateInsights(ds, f).filter((i) => i.severity !== 'info').slice(0, 4), [ds, f]);

  useExport(`aisleboard-overview-${fmtDay(ds.startDate, f.from).replace(/[ ,]+/g, '-')}`, () =>
    data.cb
      .filter((b): b is Bucket => b !== null)
      .map((b) => ({
        period_start: fmtDay(ds.startDate, b.start),
        period_end: fmtDay(ds.startDate, b.end),
        revenue: b.k.revenue,
        orders: b.k.orders,
        units: b.k.units,
        aov: b.k.aov,
        conversion: b.k.conversion,
        gross_margin: b.k.grossMargin,
        returning_customer_rate: b.k.returningRate,
        visits: b.k.sessions,
      })),
  );

  const m = METRICS.find((x) => x.key === metric)!;

  const mainOption = useMemo<EChartsOption>(() => {
    const labels = data.cb.map((b) => (b ? (gran === 1 ? fmtDayShort(ds.startDate, b.start) : `Wk of ${fmtDayShort(ds.startDate, b.start)}`) : ''));
    const cur = data.cb.map((b) => (b ? b.k[metric] : null));
    const prev = data.pb.map((b) => (b ? b.k[metric] : null));
    const markData =
      metric === 'revenue' && gran === 1
        ? data.anomalies.map((a) => ({
            coord: [a.day - f.from, a.value] as [number, number],
            value: a.z < 0 ? '▼' : '▲',
            itemStyle: { color: a.z < 0 ? t.neg : '#f59e0b' },
            day: a.day,
          }))
        : [];
    const focusIdx = state.focusDay !== null && gran === 1 && state.focusDay >= f.from && state.focusDay <= f.to ? state.focusDay - f.from : null;
    return {
      animationDuration: 500,
      grid: { left: 8, right: 16, top: 28, bottom: 8, containLabel: true },
      legend: { top: 0, right: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 3, textStyle: { color: t.muted, fontSize: 11 }, data: ['Selected period', 'Previous period'] },
      tooltip: {
        ...baseTooltip(t),
        trigger: 'axis',
        axisPointer: { type: 'line', lineStyle: { color: t.axis } },
        formatter: (ps: unknown) => {
          const arr = ps as { dataIndex: number; seriesName: string; value: number | null; color: string }[];
          if (!arr.length) return '';
          const i = arr[0].dataIndex;
          const b = data.cb[i];
          const pbk = data.pb[i];
          const head = b ? (gran === 1 ? fmtDay(ds.startDate, b.start) : `${fmtDayShort(ds.startDate, b.start)} – ${fmtDay(ds.startDate, b.end)}`) : '';
          const c = b?.k[metric];
          const p = pbk?.k[metric];
          const d = c !== undefined && p !== undefined && p ? (m.delta === 'pct' ? signedPct(c / p - 1) : signedPp(c - p)) : '';
          return `<div style="font-weight:600;margin-bottom:4px">${head}</div>
            <div>${dot(t.accent)}${m.label}: <b>${c !== undefined ? m.fmt(c) : '—'}</b></div>
            <div style="color:${t.muted}">${dot(t.faint)}Previous: ${p !== undefined ? m.fmt(p) : '—'} ${d ? `<span style="margin-left:4px">(${d})</span>` : ''}</div>`;
        },
      },
      xAxis: { type: 'category', data: labels, boundaryGap: false, ...axisCommon(t), splitLine: { show: false }, axisLabel: { ...axisCommon(t).axisLabel, hideOverlap: true } },
      yAxis: {
        type: 'value',
        ...axisCommon(t),
        axisLine: { show: false },
        scale: metric !== 'revenue' && metric !== 'orders',
        axisLabel: { ...axisCommon(t).axisLabel, formatter: (v: number) => (metric === 'revenue' || metric === 'aov' ? money(v, { compact: true }) : metric === 'orders' ? num(v, { compact: true }) : pct(v, 0)) },
      },
      series: [
        {
          name: 'Previous period',
          type: 'line',
          data: prev,
          showSymbol: false,
          smooth: 0.25,
          lineStyle: { width: 1.5, type: 'dashed', color: t.faint },
          itemStyle: { color: t.faint },
          z: 1,
        },
        {
          name: 'Selected period',
          type: 'line',
          data: cur,
          showSymbol: false,
          smooth: 0.25,
          lineStyle: { width: 2, color: t.accent },
          itemStyle: { color: t.accent },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: t.dark ? 'rgba(16,185,129,0.28)' : 'rgba(5,150,105,0.18)' },
                { offset: 1, color: 'rgba(16,185,129,0)' },
              ],
            },
          },
          markPoint: markData.length
            ? { symbol: 'pin', symbolSize: 30, label: { fontSize: 9, color: '#fff' }, data: markData as never }
            : undefined,
          markLine:
            focusIdx !== null
              ? { symbol: 'none', silent: true, lineStyle: { color: t.text, type: 'solid', width: 1 }, label: { formatter: 'Inspecting', color: t.muted, fontSize: 10 }, data: [{ xAxis: focusIdx }] }
              : undefined,
          z: 2,
        },
      ],
    };
  }, [data, metric, gran, t, ds.startDate, f.from, f.to, m, state.focusDay]);

  const onMainEvents = useMemo(
    () => ({
      click: (p: unknown) => {
        const e = p as { componentType: string; dataIndex: number; data?: { day?: number } };
        if (gran !== 1) return;
        const day = e.componentType === 'markPoint' && e.data?.day !== undefined ? e.data.day : f.from + e.dataIndex;
        set({ focusDay: state.focusDay === day ? null : day });
      },
    }),
    [gran, f.from, set, state.focusDay],
  );

  const catOption = useMemo<EChartsOption>(() => {
    const rows = data.byCat.map((r, i) => ({ ...r, name: ds.categories[i].name, prev: data.byCatPrev?.[i].revenue ?? 0 })).sort((a, b) => a.revenue - b.revenue);
    const sel = new Set(f.categories);
    return {
      grid: { left: 4, right: 56, top: 4, bottom: 4, containLabel: true },
      tooltip: {
        ...baseTooltip(t),
        trigger: 'item',
        formatter: (p: unknown) => {
          const { dataIndex } = p as { dataIndex: number };
          const r = rows[dataIndex];
          const share = data.cur.revenue ? r.revenue / data.cur.revenue : 0;
          return `<b>${r.name}</b><br/>${money(r.revenue)} · ${pct(share)} of revenue<br/><span style="color:${t.muted}">vs prev: ${r.prev ? signedPct(r.revenue / r.prev - 1) : '—'} · margin ${pct(r.revenue ? 1 - r.cost / r.revenue : 0)}</span><br/><span style="color:${t.faint}">Click to ${sel.has(r.key) ? 'remove' : 'apply'} filter</span>`;
        },
      },
      xAxis: { type: 'value', show: false },
      yAxis: { type: 'category', data: rows.map((r) => r.name), ...axisCommon(t), axisLine: { show: false }, axisLabel: { color: t.muted, fontSize: 11.5 } },
      series: [
        {
          type: 'bar',
          barWidth: 14,
          data: rows.map((r) => ({
            value: r.revenue,
            itemStyle: { color: t.cat[r.key], borderRadius: [0, 4, 4, 0], opacity: sel.size === 0 || sel.has(r.key) ? 1 : 0.3 },
          })),
          label: { show: true, position: 'right', color: t.muted, fontSize: 11, formatter: (p: unknown) => money((p as { value: number }).value, { compact: true }) },
          cursor: 'pointer',
        },
      ],
    };
  }, [data, ds.categories, t, f.categories]);

  const onCatEvents = useMemo(
    () => ({
      click: (p: unknown) => {
        const { dataIndex } = p as { dataIndex: number };
        const rows = data.byCat.map((r) => r).sort((a, b) => a.revenue - b.revenue);
        const k = rows[dataIndex].key;
        set({ categories: f.categories.includes(k) ? f.categories.filter((c) => c !== k) : [...f.categories, k].sort(), page: 0 });
      },
    }),
    [data.byCat, f.categories, set],
  );

  const focus = useMemo(() => {
    if (state.focusDay === null) return null;
    const d = state.focusDay;
    const idx = data.idx;
    const L = ds.lines;
    const K = ds.categories.length;
    const now = new Float64Array(K);
    const ref = new Float64Array(K);
    let rev = 0;
    let refRev = 0;
    const add = (day: number, w: number, arr: Float64Array) => {
      if (day < 0) return 0;
      const [s, e] = rangeOf(ds, idx, day, day);
      let tot = 0;
      for (let p = s; p < e; p++) {
        arr[L.category[idx[p]]] += L.revenue[idx[p]] * w;
        tot += L.revenue[idx[p]] * w;
      }
      return tot;
    };
    rev = add(d, 1, now);
    for (let k = 1; k <= 4; k++) refRev += add(d - 7 * k, 0.25, ref);
    const rows = Array.from(now, (v, k) => ({ k, v, r: ref[k], d: v - ref[k] })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
    const known = ds.anomalies.find((a) => Math.abs(a.day - d) <= 1);
    return { d, rev, refRev, rows, known };
  }, [state.focusDay, data.idx, ds]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {METRICS.map((mm, i) => {
          const c = data.cur[mm.key];
          const p = data.prev?.[mm.key];
          const delta = p === undefined ? null : mm.delta === 'pct' ? (p ? c / p - 1 : null) : c - p;
          const active = metric === mm.key;
          return (
            <motion.button
              key={mm.key}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.03 }}
              onClick={() => setMetric(mm.key)}
              aria-pressed={active}
              className={cx('card group p-3.5 text-left transition-all hover:border-accent/40', active && 'border-accent/60 ring-1 ring-accent/30')}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-[12px] font-medium text-muted">{mm.label}</span>
                <InfoTip text={mm.tip} />
              </div>
              <div className="tnum mt-1.5 text-[22px] font-semibold leading-none tracking-tight">{mm.fmt(c)}</div>
              <div className="mt-2 flex items-end justify-between gap-2">
                <Delta value={delta} format={mm.delta === 'pp' ? (v) => signedPp(v) : undefined} />
                <Sparkline data={data.spark.map((b) => (b ? b.k[mm.key] : 0))} width={78} height={26} color={active ? 'rgb(var(--accent))' : 'rgb(var(--faint))'} />
              </div>
            </motion.button>
          );
        })}
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card
          className="xl:col-span-2"
          title={`${m.label} trend`}
          subtitle={`${fmtDay(ds.startDate, f.from)} – ${fmtDay(ds.startDate, f.to)} vs. previous ${len} days${metric === 'revenue' && gran === 1 && data.anomalies.length ? ` · ${data.anomalies.length} anomal${data.anomalies.length > 1 ? 'ies' : 'y'} flagged` : ''}`}
          actions={
            <Segmented
              ariaLabel="Granularity"
              size="xs"
              value={granPref === 0 ? 'auto' : granPref === 1 ? 'day' : 'week'}
              onChange={(v) => setGranPref(v === 'auto' ? 0 : v === 'day' ? 1 : 7)}
              options={[
                { value: 'auto', label: 'Auto' },
                { value: 'day', label: 'Daily' },
                { value: 'week', label: 'Weekly' },
              ]}
            />
          }
        >
          <EChart option={mainOption} height={300} onEvents={onMainEvents} ariaLabel={`${m.label} over time compared with the previous period`} />
          <p className="mt-1 text-[11px] text-faint">{gran === 1 ? 'Click any day (or a ▲▼ anomaly pin) to inspect what drove it.' : 'Switch to daily granularity to inspect individual days.'}</p>
        </Card>
        <Card title="Revenue by category" subtitle="Click a bar to cross-filter every view">
          <EChart option={catOption} height={318} onEvents={onCatEvents} ariaLabel="Revenue by category" />
        </Card>
      </div>

      {focus && (
        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
          <Card
            title={`Day inspector — ${fmtDay(ds.startDate, focus.d)}`}
            subtitle={`Compared with the average of the same weekday over the prior 4 weeks`}
            actions={
              <button className="btn h-7 px-2" onClick={() => set({ focusDay: null })} aria-label="Close day inspector">
                <X size={13} />
              </button>
            }
          >
            <div className="grid gap-4 md:grid-cols-[220px_1fr]">
              <div className="space-y-2">
                <div className="tnum text-2xl font-semibold">{money(focus.rev)}</div>
                <Delta value={focus.refRev ? focus.rev / focus.refRev - 1 : null} suffix=" vs. typical" />
                <p className="text-xs text-muted">Typical: {money(focus.refRev)}</p>
                {focus.known && (
                  <Badge tone="warn" className="mt-1">
                    <AlertTriangle size={11} /> {focus.known.label}
                  </Badge>
                )}
              </div>
              <div className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                {focus.rows.map((r) => (
                  <div key={r.k} className="flex items-center gap-2 text-[12.5px]">
                    <span className="h-2 w-2 rounded-sm" style={{ background: t.cat[r.k] }} aria-hidden />
                    <span className="flex-1 truncate text-muted">{ds.categories[r.k].name}</span>
                    <span className="tnum font-medium">{money(r.v)}</span>
                    <span className={cx('tnum w-20 text-right text-[11.5px] font-semibold', r.d >= 0 ? 'text-pos' : 'text-neg')}>{signedMoney(r.d)}</span>
                  </div>
                ))}
              </div>
            </div>
          </Card>
        </motion.div>
      )}

      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <MixCard title="Channel mix" names={ds.channels} rows={data.byCh} prev={data.byChPrev} selected={f.channels} onToggle={(k) => set({ channels: f.channels.includes(k) ? f.channels.filter((c) => c !== k) : [...f.channels, k].sort(), page: 0 })} />
        <MixCard title="Region mix" names={ds.regions} rows={data.byReg} prev={data.byRegPrev} selected={f.regions} onToggle={(k) => set({ regions: f.regions.includes(k) ? f.regions.filter((c) => c !== k) : [...f.regions, k].sort(), page: 0 })} />
        <Card
          className="lg:col-span-2 xl:col-span-1"
          title={
            <span className="flex items-center gap-1.5">
              <Sparkles size={14} className="text-accent" /> Top insights
            </span>
          }
          subtitle="Auto-generated from the filtered data"
          actions={
            <button className="inline-flex items-center gap-1 text-[12px] font-medium text-accent hover:underline" onClick={() => go('insights')}>
              All insights <ArrowRight size={13} />
            </button>
          }
        >
          {insights.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">Nothing unusual in this selection.</p>
          ) : (
            <ul className="space-y-2.5">
              {insights.map((ins) => (
                <li key={ins.id}>
                  <button className="flex w-full gap-2.5 rounded-lg p-1.5 text-left transition hover:bg-subtle" onClick={() => go('insights')}>
                    <SeverityIcon severity={ins.severity} />
                    <span className="min-w-0">
                      <span className="block text-[12.5px] font-medium leading-snug">{ins.title}</span>
                      <span className="mt-0.5 line-clamp-2 block text-[11.5px] leading-snug text-muted">{ins.body}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

function MixCard({ title, names, rows, prev, selected, onToggle }: { title: string; names: string[]; rows: { key: number; revenue: number; orders: number; cost: number }[]; prev: { revenue: number }[] | null; selected: number[]; onToggle: (k: number) => void }) {
  const total = rows.reduce((s, r) => s + r.revenue, 0);
  const sorted = [...rows].sort((a, b) => b.revenue - a.revenue);
  return (
    <Card title={title} subtitle="Share of revenue · click to filter">
      <ul className="space-y-1">
        {sorted.map((r) => {
          const share = total ? r.revenue / total : 0;
          const p = prev?.[r.key]?.revenue;
          const on = selected.includes(r.key);
          return (
            <li key={r.key}>
              <button onClick={() => onToggle(r.key)} aria-pressed={on} className={cx('w-full rounded-lg px-2 py-1.5 text-left transition hover:bg-subtle', on && 'bg-accent/[0.07]')}>
                <div className="flex items-center gap-2 text-[12.5px]">
                  <span className={cx('flex-1 truncate', on ? 'font-semibold text-fg' : 'text-muted')}>{names[r.key]}</span>
                  <span className="tnum font-medium">{money(r.revenue)}</span>
                  <span className="w-[68px] text-right">
                    <Delta value={p ? r.revenue / p - 1 : null} />
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-subtle">
                  <motion.div className="h-full rounded-full bg-accent" initial={{ width: 0 }} animate={{ width: `${share * 100}%` }} transition={{ duration: 0.5 }} />
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
