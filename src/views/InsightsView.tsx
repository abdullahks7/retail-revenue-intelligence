import type { EChartsOption } from 'echarts';
import { motion } from 'framer-motion';
import { ArrowRight, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { EChart } from '../components/charts/EChart';
import { axisCommon, baseTooltip, dot, useChartTheme } from '../components/charts/theme';
import { SeverityIcon, severityLabel } from '../components/ui/SeverityIcon';
import { Badge, Card, EmptyState, Segmented } from '../components/ui/primitives';
import { detectAnomalies, generateInsights, type Insight, type InsightKind } from '../lib/analytics/insights';
import { baseIndex, daily } from '../lib/data/query';
import { rollingZ } from '../lib/ml/metrics';
import { fmtDay, fmtDayShort } from '../lib/utils/dates';
import { money } from '../lib/utils/format';
import { useApp } from '../state/app';
import { useDataset } from '../state/dataset';
import { useExport } from '../state/export';

const KIND_LABEL: Record<InsightKind, string> = {
  anomaly: 'Anomaly',
  mover: 'Top mover',
  forecast: 'Forecast',
  margin: 'Margin',
  customer: 'Customers',
  trend: 'Trend',
  inventory: 'Inventory',
};

export default function InsightsView() {
  const ds = useDataset();
  const { filters: f, go, set } = useApp();
  const t = useChartTheme();
  const [kind, setKind] = useState<'all' | 'alerts' | 'opportunities'>('all');
  const insights = useMemo(() => generateInsights(ds, f), [ds, f]);
  const shown = insights.filter((i) => (kind === 'all' ? true : kind === 'alerts' ? i.severity === 'critical' || i.severity === 'warning' : i.severity === 'positive' || i.severity === 'info'));

  useExport('aisleboard-insights', () => insights.map((i) => ({ severity: i.severity, type: KIND_LABEL[i.kind], title: i.title, detail: i.body, metric: i.metric ?? '' })));

  const chart = useMemo(() => {
    const idx = baseIndex(ds, f);
    const start = Math.max(0, f.from - 28);
    const d = daily(ds, idx, start, f.to);
    const y = Array.from(d.revenue);
    const z = rollingZ(y, 28);
    const an = detectAnomalies(ds, f);
    return { start, y, z, an };
  }, [ds, f]);

  const option = useMemo<EChartsOption>(() => {
    const off = f.from - chart.start;
    const labels = chart.y.slice(off).map((_, i) => fmtDayShort(ds.startDate, f.from + i));
    const anMap = new Map(chart.an.map((a) => [a.day, a]));
    return {
      grid: { left: 8, right: 12, top: 16, bottom: 8, containLabel: true },
      tooltip: {
        ...baseTooltip(t),
        trigger: 'axis',
        formatter: (ps: unknown) => {
          const p = (ps as { dataIndex: number }[])[0];
          const day = f.from + p.dataIndex;
          const a = anMap.get(day);
          return `<b>${fmtDay(ds.startDate, day)}</b><br/>${dot(t.accent)}Revenue ${money(chart.y[off + p.dataIndex])}${a ? `<br/>${dot(a.z < 0 ? t.neg : '#f59e0b')}${a.explained ? 'Calendar event' : 'Anomaly'} · z = ${a.z.toFixed(1)}` : ''}`;
        },
      },
      xAxis: { type: 'category', data: labels, ...axisCommon(t), splitLine: { show: false }, axisLabel: { ...axisCommon(t).axisLabel, hideOverlap: true } },
      yAxis: { type: 'value', ...axisCommon(t), axisLine: { show: false }, axisLabel: { ...axisCommon(t).axisLabel, formatter: (v: number) => money(v, { compact: true }) } },
      series: [
        {
          type: 'line',
          data: chart.y.slice(off),
          showSymbol: false,
          lineStyle: { width: 1.5, color: t.accent },
          itemStyle: { color: t.accent },
          areaStyle: { color: t.accentSoft },
        },
        {
          type: 'scatter',
          symbolSize: 10,
          data: chart.an.map((a) => ({ value: [a.day - f.from, a.value], itemStyle: { color: a.explained ? t.faint : a.z < 0 ? t.neg : '#f59e0b', borderColor: t.surface, borderWidth: 2 } })),
          z: 5,
        },
      ],
    };
  }, [chart, ds.startDate, f.from, t]);

  const act = (i: Insight) => {
    const a = i.action;
    if (!a) return;
    const patch: Parameters<typeof go>[1] = {};
    if (a.categories) patch.categories = a.categories;
    if (a.regions) patch.regions = a.regions;
    if (a.channels) patch.channels = a.channels;
    if (a.sku !== undefined) {
      patch.sku = a.sku;
      patch.tab = 'products';
    }
    if (a.focusDay !== undefined) patch.focusDay = a.focusDay;
    if (a.view === 'pricing' && a.categories?.length) {
      patch.pCat = a.categories[0];
      patch.categories = [];
    }
    go(a.view, patch);
  };

  const counts = {
    critical: insights.filter((i) => i.severity === 'critical').length,
    warning: insights.filter((i) => i.severity === 'warning').length,
    positive: insights.filter((i) => i.severity === 'positive').length,
  };

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-4 p-4">
        <div className="grid h-10 w-10 place-items-center rounded-xl bg-accent/10 text-accent">
          <Sparkles size={18} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold">
            {insights.length} findings for {fmtDay(ds.startDate, f.from)} – {fmtDay(ds.startDate, f.to)}
          </p>
          <p className="text-xs text-muted">
            Generated deterministically from rolling z-scores, period-over-period decomposition, Holt-Winters forecasts and inventory cover — re-computed on every filter change. No black-box text generation: every number is traceable.
          </p>
        </div>
        <div className="flex gap-1.5">
          <Badge tone="neg">{counts.critical} critical</Badge>
          <Badge tone="warn">{counts.warning} warnings</Badge>
          <Badge tone="pos">{counts.positive} positive</Badge>
        </div>
        <Segmented
          ariaLabel="Insight filter"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'all', label: 'All' },
            { value: 'alerts', label: 'Alerts' },
            { value: 'opportunities', label: 'Wins & info' },
          ]}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-5">
        <div className="space-y-3 xl:col-span-3">
          {shown.length === 0 && (
            <div className="card">
              <EmptyState title="No findings in this group" body="Try a wider date range or remove some filters." />
            </div>
          )}
          {shown.map((i, n) => (
            <motion.article key={i.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: n * 0.03 }} className="card flex gap-3.5 p-4">
              <SeverityIcon severity={i.severity} size="md" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge>{KIND_LABEL[i.kind]}</Badge>
                  <span className="text-[11px] text-faint">{severityLabel(i.severity)}</span>
                  {i.metric && <span className="tnum ml-auto text-[12px] font-semibold text-muted">{i.metric}</span>}
                </div>
                <h3 className="mt-1.5 text-[14px] font-semibold leading-snug">{i.title}</h3>
                <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{i.body}</p>
                {i.action && (
                  <button onClick={() => act(i)} className="mt-2.5 inline-flex items-center gap-1 text-[12px] font-semibold text-accent hover:underline">
                    {i.action.label} <ArrowRight size={13} />
                  </button>
                )}
              </div>
            </motion.article>
          ))}
        </div>
        <div className="space-y-4 xl:col-span-2">
          <Card title="Anomaly scan" subtitle="Daily revenue · rolling 28-day z-score on weekday-adjusted values (|z| ≥ 3.2)">
            <EChart option={option} height={240} ariaLabel="Daily revenue with flagged anomalies" />
            <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-muted">
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-full" style={{ background: t.neg }} /> Drop
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-amber-500" /> Spike
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-full" style={{ background: t.faint }} /> Explained by calendar
              </span>
            </div>
            <ul className="mt-3 divide-y divide-line border-t border-line">
              {chart.an.length === 0 && <li className="py-3 text-xs text-muted">No outliers in the selected range.</li>}
              {chart.an.map((a) => (
                <li key={a.day} className="flex items-center gap-2 py-2 text-[12.5px]">
                  <span className="tnum w-24 text-muted">{fmtDay(ds.startDate, a.day)}</span>
                  <span className="tnum flex-1 font-medium">{money(a.value)}</span>
                  <Badge tone={a.explained ? 'neutral' : a.z < 0 ? 'neg' : 'warn'}>z {a.z.toFixed(1)}</Badge>
                  <button className="text-[11.5px] font-semibold text-accent hover:underline" onClick={() => go('overview', { focusDay: a.day })}>
                    Inspect
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="How insights are produced">
            <ul className="space-y-2 text-[12px] leading-relaxed text-muted">
              <li>
                <b className="text-fg">Anomalies</b> — weekday-adjusted revenue vs. trailing 28-day mean/σ; drivers attributed by region × channel and category gaps.
              </li>
              <li>
                <b className="text-fg">Movers & margin</b> — period-over-period decomposition at SKU and category level.
              </li>
              <li>
                <b className="text-fg">Forecast risk</b> — 30-day Holt-Winters projection with 80% interval, compared with the same 52-week window last year.
              </li>
              <li>
                <b className="text-fg">Inventory</b> — on-hand ÷ 28-day velocity vs. supplier lead time.
              </li>
            </ul>
            <button className="btn mt-3" onClick={() => set({ from: 0, to: ds.nDays - 1 })}>
              Scan full history
            </button>
          </Card>
        </div>
      </div>
    </div>
  );
}
