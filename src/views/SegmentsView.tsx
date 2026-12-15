import type { EChartsOption } from 'echarts';
import { motion } from 'framer-motion';
import { CheckCircle2, Download } from 'lucide-react';
import { useMemo } from 'react';
import { EChart } from '../components/charts/EChart';
import { axisCommon, baseTooltip, dot, useChartTheme } from '../components/charts/theme';
import { Badge, Card, cx, EmptyState, Segmented, Stat } from '../components/ui/primitives';
import { runDiagnostics, runSegmentation } from '../lib/analytics/segments';
import { money, num, pct } from '../lib/utils/format';
import { useApp } from '../state/app';
import { useDataset } from '../state/dataset';
import { downloadCSV, useExport } from '../state/export';

export default function SegmentsView() {
  const ds = useDataset();
  const { filters: f, state, set } = useApp();
  const t = useChartTheme();
  const dims = useMemo(() => ({ regions: f.regions, channels: f.channels, categories: f.categories }), [f.regions, f.channels, f.categories]);
  const data = useMemo(() => runSegmentation(ds, dims, f.from, f.to, state.k), [ds, dims, f.from, f.to, state.k]);
  const diag = useMemo(() => runDiagnostics(ds, dims, f.from, f.to), [ds, dims, f.from, f.to]);
  const sel = data && state.seg !== null && state.seg < state.k ? state.seg : null;

  // Order segments by average monetary value for a stable, meaningful legend.
  const order = useMemo(() => (data ? [...data.seg.profiles].sort((a, b) => b.avgMonetary - a.avgMonetary).map((p) => p.cluster) : []), [data]);

  const customerRows = (cluster: number | null) =>
    data
      ? data.rows
          .map((r, i) => ({ r, c: data.seg.result.labels[i] }))
          .filter((x) => cluster === null || x.c === cluster)
          .map(({ r, c }) => ({
            customer_id: `C${String(r.id).padStart(5, '0')}`,
            segment: data.seg.profiles[c].name,
            region: ds.regions[ds.customers.region[r.id]],
            recency_days: r.recency,
            frequency_orders: r.frequency,
            monetary_revenue: r.monetary,
          }))
      : [];
  useExport(`aisleboard-segments-k${state.k}`, () => customerRows(null));

  const scatter = useMemo<EChartsOption>(() => {
    if (!data) return {};
    const series = order.map((c) => {
      const prof = data.seg.profiles[c];
      const pts: [number, number, number, number][] = [];
      data.rows.forEach((r, i) => {
        if (data.seg.result.labels[i] === c) pts.push([r.recency, Math.max(1, r.monetary), r.frequency, r.id]);
      });
      const dim = sel !== null && sel !== c;
      return {
        name: prof.name,
        type: 'scatter' as const,
        data: pts,
        symbolSize: (v: number[]) => Math.min(16, 3 + Math.sqrt(v[2]) * 1.6),
        itemStyle: { color: t.cat[c], opacity: dim ? 0.08 : 0.62, borderColor: t.surface, borderWidth: 0.5 },
        emphasis: { focus: 'series' as const, itemStyle: { opacity: 1 } },
        large: false,
        cursor: 'pointer',
      };
    });
    return {
      animation: false,
      grid: { left: 8, right: 16, top: 40, bottom: 34, containLabel: true },
      legend: { top: 0, left: 0, icon: 'circle', itemWidth: 8, itemHeight: 8, textStyle: { color: t.muted, fontSize: 11 }, data: order.map((c) => data.seg.profiles[c].name) },
      tooltip: {
        ...baseTooltip(t),
        trigger: 'item',
        formatter: (p: unknown) => {
          const e = p as { seriesName: string; value: number[]; color: string };
          return `${dot(e.color)}<b>${e.seriesName}</b><br/><span style="color:${t.muted}">Customer C${String(e.value[3]).padStart(5, '0')}</span><br/>Last order ${e.value[0]} days ago<br/>${e.value[2]} orders · ${money(e.value[1])}`;
        },
      },
      xAxis: { type: 'value', name: 'Recency (days since last order)', nameLocation: 'middle', nameGap: 24, nameTextStyle: { color: t.faint, fontSize: 11 }, inverse: false, ...axisCommon(t) },
      yAxis: { type: 'log', name: 'Monetary (log $)', nameTextStyle: { color: t.faint, fontSize: 11, align: 'left' }, ...axisCommon(t), axisLine: { show: false }, axisLabel: { ...axisCommon(t).axisLabel, formatter: (v: number) => money(v, { compact: true }) } },
      series,
    };
  }, [data, order, sel, t]);

  const onScatter = useMemo(
    () => ({
      click: (p: unknown) => {
        const e = p as { seriesName: string };
        const c = data?.seg.profiles.find((x) => x.name === e.seriesName)?.cluster;
        if (c !== undefined) set({ seg: sel === c ? null : c });
      },
    }),
    [data, sel, set],
  );

  const diagOption = (which: 'inertia' | 'silhouette'): EChartsOption => ({
    grid: { left: 4, right: 8, top: 10, bottom: 4, containLabel: true },
    tooltip: { ...baseTooltip(t), trigger: 'axis', valueFormatter: (v) => (which === 'inertia' ? num(Number(v)) : Number(v).toFixed(3)) },
    xAxis: { type: 'category', data: diag.map((d) => `k=${d.k}`), ...axisCommon(t), splitLine: { show: false } },
    yAxis: { type: 'value', ...axisCommon(t), axisLine: { show: false }, scale: which === 'silhouette', axisLabel: { ...axisCommon(t).axisLabel, formatter: (v: number) => (which === 'inertia' ? num(v, { compact: true }) : v.toFixed(2)) } },
    series: [
      which === 'inertia'
        ? {
            type: 'bar',
            barWidth: '55%',
            data: diag.map((d) => ({ value: d.inertia, itemStyle: { color: d.k === state.k ? t.accent : t.axis, borderRadius: [4, 4, 0, 0] } })),
          }
        : {
            type: 'line',
            data: diag.map((d) => d.silhouette),
            symbolSize: (_: unknown, p: { dataIndex: number }) => (diag[p.dataIndex]?.k === state.k ? 10 : 6),
            lineStyle: { color: t.accent, width: 2 },
            itemStyle: { color: t.accent },
          },
    ],
  });

  const onDiag = useMemo(() => ({ click: (p: unknown) => set({ k: diag[(p as { dataIndex: number }).dataIndex].k, seg: null }) }), [diag, set]);
  const bestK = diag.length ? diag.reduce((a, b) => (b.silhouette > a.silhouette ? b : a)).k : null;

  if (!data)
    return (
      <div className="card">
        <EmptyState title="Not enough customers in this selection" body="Segmentation needs identified customers with orders. Widen the date range or remove filters." action={<button className="btn mt-2" onClick={() => set({ from: 365, to: ds.nDays - 1 })}>Use last 12 months</button>} />
      </div>
    );

  const prof = sel !== null ? data.seg.profiles[sel] : null;
  const overall = {
    r: data.rows.reduce((s, r) => s + r.recency, 0) / data.rows.length,
    f: data.rows.reduce((s, r) => s + r.frequency, 0) / data.rows.length,
    m: data.rows.reduce((s, r) => s + r.monetary, 0) / data.rows.length,
  };

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-4 p-4">
        <div>
          <div className="label mb-1.5">Clusters (k)</div>
          <Segmented ariaLabel="Number of clusters" value={state.k} onChange={(k) => set({ k, seg: null })} options={[2, 3, 4, 5, 6, 7, 8].map((k) => ({ value: k, label: String(k) }))} />
        </div>
        <div className="min-w-[240px] flex-1 text-[12px] text-muted">
          <b className="text-fg">{num(data.rows.length)}</b> identified customers with orders in range · features: log recency, log frequency, log monetary (z-scored) · k-means++ × 4 restarts · {data.ms} ms
        </div>
        {bestK !== null && (
          <Badge tone={bestK === state.k ? 'pos' : 'neutral'} className="ml-auto">
            {bestK === state.k ? <CheckCircle2 size={11} /> : null}Best silhouette at k={bestK}
          </Badge>
        )}
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="RFM customer map" subtitle="Each dot is a customer; size = order count. Click a segment to drill in.">
          <EChart option={scatter} height={380} onEvents={onScatter} ariaLabel="Scatter plot of customers by recency and monetary value, coloured by segment" />
        </Card>
        <div className="space-y-4">
          <Card title="Elbow — within-cluster SSE" subtitle="Click a bar to choose k">
            <EChart option={diagOption('inertia')} height={130} onEvents={onDiag} ariaLabel="Elbow chart of inertia by k" />
          </Card>
          <Card title="Mean silhouette" subtitle="Higher = better separated (sample of 800)">
            <EChart option={diagOption('silhouette')} height={130} onEvents={onDiag} ariaLabel="Silhouette score by k" />
          </Card>
        </div>
      </div>

      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(${state.k > 6 ? 200 : 230}px, 1fr))` }}>
        {order.map((c, i) => {
          const p = data.seg.profiles[c];
          const on = sel === c;
          return (
            <motion.button
              key={c}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.03 }}
              onClick={() => set({ seg: on ? null : c })}
              aria-pressed={on}
              className={cx('card p-3.5 text-left transition hover:border-accent/40', on && 'border-accent/60 ring-1 ring-accent/30')}
            >
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: t.cat[c] }} aria-hidden />
                <span className="truncate text-[13px] font-semibold">{p.name}</span>
                <span className="tnum ml-auto text-[11px] text-faint">{pct(p.share, 0)} of customers</span>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="tnum text-lg font-semibold">{pct(p.revenueShare, 0)}</span>
                <span className="text-[11px] text-muted">of revenue</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-subtle">
                <div className="h-full rounded-full" style={{ width: `${p.revenueShare * 100}%`, background: t.cat[c] }} />
              </div>
              <div className="tnum mt-2 grid grid-cols-3 text-[11px] text-muted">
                <span>R {p.avgRecency.toFixed(0)}d</span>
                <span>F {p.avgFrequency.toFixed(1)}</span>
                <span>M {money(p.avgMonetary)}</span>
              </div>
            </motion.button>
          );
        })}
      </div>

      {prof && sel !== null && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
          <Card
            title={
              <span className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: t.cat[sel] }} />
                {prof.name} — segment profile
              </span>
            }
            subtitle={prof.archetype.description}
            actions={
              <button className="btn" onClick={() => downloadCSV(`aisleboard-segment-${prof.name.toLowerCase().replace(/[^a-z]+/g, '-')}`, customerRows(sel))}>
                <Download size={13} /> Export {num(prof.size)} customers
              </button>
            }
          >
            <div className="grid gap-6 lg:grid-cols-3">
              <div className="grid grid-cols-2 gap-4">
                <Stat label="Customers" value={num(prof.size)} sub={`${pct(prof.share)} of base`} />
                <Stat label="Revenue" value={money(prof.revenue)} sub={`${pct(prof.revenueShare)} of total`} />
                <Stat label="Avg. recency" value={`${prof.avgRecency.toFixed(0)} d`} sub={`overall ${overall.r.toFixed(0)} d`} tone={prof.avgRecency < overall.r ? 'pos' : 'neg'} />
                <Stat label="Avg. orders" value={prof.avgFrequency.toFixed(1)} sub={`overall ${overall.f.toFixed(1)}`} tone={prof.avgFrequency > overall.f ? 'pos' : 'neg'} />
                <Stat label="Avg. spend" value={money(prof.avgMonetary)} sub={`overall ${money(overall.m)}`} tone={prof.avgMonetary > overall.m ? 'pos' : 'neg'} />
                <Stat label="Revenue / customer index" value={`${((prof.revenueShare / prof.share) * 100).toFixed(0)}`} sub="100 = average" />
              </div>
              <div>
                <div className="label mb-2">Category mix</div>
                {(() => {
                  const cc = data.clusterCategory[sel];
                  const tot = cc.reduce((a, b) => a + b, 0) || 1;
                  return cc
                    .map((v, q) => ({ v, q }))
                    .sort((a, b) => b.v - a.v)
                    .slice(0, 5)
                    .map(({ v, q }) => (
                      <div key={q} className="mb-1.5">
                        <div className="flex justify-between text-[12px]">
                          <span className="text-muted">{ds.categories[q].name}</span>
                          <span className="tnum font-medium">{pct(v / tot, 0)}</span>
                        </div>
                        <div className="mt-1 h-1.5 rounded-full bg-subtle">
                          <div className="h-full rounded-full" style={{ width: `${(v / tot) * 100}%`, background: t.cat[q] }} />
                        </div>
                      </div>
                    ));
                })()}
                <div className="label mb-2 mt-4">Preferred channels</div>
                <div className="flex flex-wrap gap-1.5">
                  {(() => {
                    const ch = data.clusterChannel[sel];
                    const tot = ch.reduce((a, b) => a + b, 0) || 1;
                    return ch.map((v, q) => (
                      <Badge key={q}>
                        {ds.channels[q]} {pct(v / tot, 0)}
                      </Badge>
                    ));
                  })()}
                </div>
              </div>
              <div>
                <div className="label mb-2">Recommended actions</div>
                <ul className="space-y-2">
                  {prof.archetype.actions.map((a) => (
                    <li key={a} className="flex gap-2 rounded-lg border border-line bg-subtle/60 p-2.5 text-[12.5px]">
                      <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-accent" />
                      {a}
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-[11px] text-faint">
                  Named automatically by matching the centroid's (recency, frequency, monetary) z-scores to RFM archetypes: R {prof.z[0] >= 0 ? '+' : ''}
                  {prof.z[0].toFixed(2)}, F {prof.z[1] >= 0 ? '+' : ''}
                  {prof.z[1].toFixed(2)}, M {prof.z[2] >= 0 ? '+' : ''}
                  {prof.z[2].toFixed(2)}.
                </p>
              </div>
            </div>
          </Card>
        </motion.div>
      )}
      {!prof && <p className="text-center text-[12px] text-faint">Select a segment card or a cluster in the chart to see its profile and recommended actions.</p>}
    </div>
  );
}
