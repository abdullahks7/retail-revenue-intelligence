import type { EChartsOption } from 'echarts';
import { CalendarRange } from 'lucide-react';
import { useMemo } from 'react';
import { EChart } from '../components/charts/EChart';
import { axisCommon, baseTooltip, dot, useChartTheme } from '../components/charts/theme';
import { Card, EmptyState, Segmented, Stat } from '../components/ui/primitives';
import { cohortMatrix } from '../lib/analytics/cohorts';
import { monthKeyLabel } from '../lib/utils/dates';
import { money, num, pct } from '../lib/utils/format';
import { useApp } from '../state/app';
import { useDataset } from '../state/dataset';
import { useExport } from '../state/export';

export default function CohortsView() {
  const ds = useDataset();
  const { filters: f, state, set } = useApp();
  const t = useChartTheme();
  const dims = useMemo(() => ({ regions: f.regions, channels: f.channels, categories: f.categories }), [f.regions, f.channels, f.categories]);
  const cm = useMemo(() => cohortMatrix(ds, dims, f.from, f.to), [ds, dims, f.from, f.to]);
  const isRet = state.cMetric === 'retention';
  const sel = state.cohort !== null && state.cohort < cm.cohorts.length ? state.cohort : null;
  const W = cm.maxOffset + 1;

  useExport(`aisleboard-cohorts-${state.cMetric}`, () =>
    cm.cohorts.map((c, i) => {
      const row: Record<string, string | number | null> = { cohort: monthKeyLabel(c), customers: cm.sizes[i] };
      for (let o = 0; o < W; o++) row[`m${o}`] = isRet ? cm.retention[i][o] : cm.revenue[i][o];
      return row;
    }),
  );

  const heat = useMemo<EChartsOption>(() => {
    const data: [number, number, number | string][] = [];
    let max = 0;
    cm.cohorts.forEach((_, i) => {
      for (let o = 0; o < W; o++) {
        const v = isRet ? cm.retention[i][o] : cm.revenue[i][o] !== null && cm.sizes[i] ? (cm.revenue[i][o] as number) / cm.sizes[i] : null;
        if (v === null) continue;
        if (o > 0 || !isRet) max = Math.max(max, v);
        data.push([o, i, v]);
      }
    });
    const showLabels = W <= 14;
    // Per-cell label ink so text keeps contrast on both ends of the ramp.
    const light = t.dark ? (v: number) => v / (max || 1) > 0.55 : (v: number) => v / (max || 1) <= 0.55;
    const items = data.map((d) => ({ value: d, label: { color: light(Number(d[2])) ? '#062018' : '#f0fdf8' } }));
    return {
      animationDuration: 300,
      grid: { left: 8, right: 12, top: 8, bottom: 48, containLabel: true },
      tooltip: {
        ...baseTooltip(t),
        formatter: (p: unknown) => {
          const { value } = p as { value: [number, number, number] };
          const [o, i, v] = value;
          const active = cm.retention[i][o] ?? 0;
          return `<b>${monthKeyLabel(cm.cohorts[i])} cohort · month ${o}</b><br/>${dot(t.accent)}Retention ${pct(active)} (${num(Math.round(active * cm.sizes[i]))} of ${num(cm.sizes[i])})<br/><span style="color:${t.muted}">Revenue ${money(cm.revenue[i][o] ?? 0)}${isRet ? '' : ` · ${money(v)} per cohort customer`}</span><br/><span style="color:${t.faint}">Click to plot this cohort</span>`;
        },
      },
      xAxis: { type: 'category', data: Array.from({ length: W }, (_, o) => `M${o}`), position: 'top', ...axisCommon(t), axisLine: { show: false }, splitArea: { show: false } },
      yAxis: { type: 'category', inverse: true, data: cm.cohorts.map((c, i) => `${monthKeyLabel(c)}  ·  ${num(cm.sizes[i])}`), ...axisCommon(t), axisLine: { show: false }, axisLabel: { color: t.muted, fontSize: 11 } },
      visualMap: {
        min: 0,
        max: max || 1,
        calculable: false,
        orient: 'horizontal',
        left: 'center',
        bottom: 0,
        itemHeight: 140,
        itemWidth: 10,
        textStyle: { color: t.faint, fontSize: 10 },
        formatter: ((v: number) => (isRet ? pct(v, 0) : money(v))) as never,
        inRange: { color: t.seq },
      },
      series: [
        {
          type: 'heatmap',
          data: items,
          label: {
            show: showLabels,
            fontSize: 10,
            fontFamily: t.font,
            formatter: (p: unknown) => {
              const v = (p as { value: [number, number, number] }).value[2];
              return isRet ? `${Math.round(v * 100)}` : money(v, { compact: true });
            },
          },
          itemStyle: { borderColor: t.surface, borderWidth: 2, borderRadius: 4 },
          emphasis: { itemStyle: { borderColor: t.text, borderWidth: 1 } },
          cursor: 'pointer',
        },
      ],
    };
  }, [cm, W, isRet, t]);

  const onHeat = useMemo(() => ({ click: (p: unknown) => set({ cohort: (p as { value: [number, number] }).value[1] }) }), [set]);

  const curve = useMemo<EChartsOption>(() => {
    const avg = cm.average.slice(1);
    const s = sel !== null ? cm.retention[sel].slice(1) : null;
    return {
      grid: { left: 8, right: 16, top: 30, bottom: 8, containLabel: true },
      legend: { top: 0, right: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 3, textStyle: { color: t.muted, fontSize: 11 } },
      tooltip: { ...baseTooltip(t), trigger: 'axis', valueFormatter: (v) => (v === null || v === undefined ? '—' : pct(Number(v))) },
      xAxis: { type: 'category', data: avg.map((_, o) => `M${o + 1}`), ...axisCommon(t), splitLine: { show: false } },
      yAxis: { type: 'value', min: 0, ...axisCommon(t), axisLine: { show: false }, axisLabel: { ...axisCommon(t).axisLabel, formatter: (v: number) => pct(v, 0) } },
      series: [
        { name: 'All cohorts (weighted)', type: 'line', data: avg, showSymbol: false, lineStyle: { width: 1.5, type: 'dashed', color: t.faint }, itemStyle: { color: t.faint } },
        ...(s
          ? [
              {
                name: `${monthKeyLabel(cm.cohorts[sel as number])} cohort`,
                type: 'line' as const,
                data: s,
                symbolSize: 6,
                lineStyle: { width: 2, color: t.accent },
                itemStyle: { color: t.accent },
                areaStyle: { color: t.accentSoft },
              },
            ]
          : []),
      ],
    };
  }, [cm, sel, t]);

  if (cm.cohorts.length === 0 || cm.sizes.every((s) => s === 0))
    return (
      <div className="card">
        <EmptyState title="No acquisition cohorts in this range" body="Cohorts are customers whose first order falls inside the selected dates." />
      </div>
    );

  const m1 = cm.average[1] ?? null;
  const m3 = cm.average[3] ?? null;
  const m6 = cm.average[6] ?? null;
  const selLtv = sel !== null ? cm.revenue[sel].reduce<number>((s, v) => s + (v ?? 0), 0) / (cm.sizes[sel] || 1) : null;

  return (
    <div className="space-y-4">
      {cm.cohorts.length < 6 && (
        <div className="card flex flex-wrap items-center gap-3 p-3 text-[12.5px] text-muted">
          <CalendarRange size={15} className="text-accent" />
          Only {cm.cohorts.length} monthly cohort{cm.cohorts.length > 1 ? 's' : ''} in the selected range — retention curves need a longer window.
          <button className="btn ml-auto" onClick={() => set({ from: ds.nDays - 365, to: ds.nDays - 1 })}>
            Show last 12 months
          </button>
          <button className="btn" onClick={() => set({ from: 0, to: ds.nDays - 1 })}>
            All time
          </button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="card p-3.5">
          <Stat label="Cohorts" value={cm.cohorts.length} sub={`${num(cm.sizes.reduce((a, b) => a + b, 0))} new customers`} />
        </div>
        <div className="card p-3.5">
          <Stat label="Month-1 retention" value={m1 === null ? '—' : pct(m1)} sub="weighted average" />
        </div>
        <div className="card p-3.5">
          <Stat label="Month-3 retention" value={m3 === null ? '—' : pct(m3)} sub="weighted average" />
        </div>
        <div className="card p-3.5">
          <Stat label="Month-6 retention" value={m6 === null ? '—' : pct(m6)} sub="weighted average" />
        </div>
      </div>
      <div className="grid gap-4 xl:grid-cols-5">
        <Card
          className="xl:col-span-3"
          title="Monthly acquisition cohorts"
          subtitle="Row = month of first order (with cohort size) · column = months since acquisition · hover for detail, click to plot"
          actions={
            <Segmented
              ariaLabel="Cohort metric"
              size="xs"
              value={state.cMetric}
              onChange={(cMetric) => set({ cMetric })}
              options={[
                { value: 'retention', label: 'Retention %' },
                { value: 'revenue', label: 'Revenue / customer' },
              ]}
            />
          }
        >
          <EChart option={heat} height={Math.max(260, cm.cohorts.length * 30 + 90)} onEvents={onHeat} ariaLabel="Cohort retention heatmap" />
        </Card>
        <Card className="xl:col-span-2" title={sel !== null ? `${monthKeyLabel(cm.cohorts[sel])} cohort retention curve` : 'Retention curve'} subtitle={sel !== null ? `${num(cm.sizes[sel])} customers · ${money(selLtv ?? 0)} revenue per customer to date` : 'Click a cohort row in the heatmap to compare it with the average'}>
          <EChart option={curve} height={280} ariaLabel="Retention curve by month since acquisition" />
          <p className="mt-2 text-[11px] leading-relaxed text-faint">
            Month 0 is 100% by definition. A customer counts as retained in month <i>n</i> if they placed any order matching the current filters that month. Steep early decay with a flat tail is typical of retail: the
            first 60 days decide lifetime value.
          </p>
        </Card>
      </div>
    </div>
  );
}
