import type { EChartsOption } from 'echarts';
import { FlaskConical, Info } from 'lucide-react';
import { useMemo } from 'react';
import { EChart } from '../components/charts/EChart';
import { axisCommon, baseTooltip, dot, useChartTheme } from '../components/charts/theme';
import { Badge, Card, cx, Segmented, Slider, Stat, Toggle } from '../components/ui/primitives';
import { runForecast } from '../lib/analytics/forecast';
import { fmtDay, fmtDayShort } from '../lib/utils/dates';
import { money, num, pct, signedPct } from '../lib/utils/format';
import { useApp } from '../state/app';
import { useDataset } from '../state/dataset';
import { useExport } from '../state/export';

export function SkuSelect({ value, onChange, categories, allowAll = true, label = 'Scope' }: { value: number | null; onChange: (v: number | null) => void; categories: number[]; allowAll?: boolean; label?: string }) {
  const ds = useDataset();
  const cats = categories.length ? categories : ds.categories.map((c) => c.id);
  return (
    <select aria-label={label} className="input max-w-[260px] pr-7" value={value === null ? 'all' : String(value)} onChange={(e) => onChange(e.target.value === 'all' ? null : Number(e.target.value))}>
      {allowAll && <option value="all">All products in selection</option>}
      {cats.map((k) => (
        <optgroup key={k} label={ds.categories[k].name}>
          {ds.products
            .filter((p) => p.category === k)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.sku}
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  );
}

export default function ForecastView() {
  const ds = useDataset();
  const { filters: f, state, set } = useApp();
  const t = useChartTheme();
  const sku = state.fSku !== null && (f.categories.length === 0 || f.categories.includes(ds.products[state.fSku]?.category)) ? state.fSku : null;
  const res = useMemo(
    () => runForecast(ds, { dims: { regions: f.regions, channels: f.channels, categories: f.categories }, metric: state.fMetric, sku, horizon: state.fHorizon, to: f.to, backtest: state.fBacktest }),
    [ds, f.regions, f.channels, f.categories, f.to, state.fMetric, sku, state.fHorizon, state.fBacktest],
  );
  const isMoney = state.fMetric === 'revenue';
  const fmt = (v: number) => (isMoney ? money(v) : `${num(v)} units`);
  const fmtShort = (v: number) => (isMoney ? money(v, { compact: true }) : num(v, { compact: true }));
  const show = Math.min(res.forecastStart, Math.max(120, state.fHorizon * 3));
  const histStart = res.forecastStart - show;
  const h = state.fHorizon;

  useExport(`aisleboard-forecast-${state.fMetric}-${h}d`, () =>
    res.mean.map((m, i) => ({
      date: fmtDay(ds.startDate, res.forecastStart + i),
      forecast: m,
      lower_80: res.lower80[i],
      upper_80: res.upper80[i],
      lower_95: res.lower95[i],
      upper_95: res.upper95[i],
      actual: res.backtest ? res.backtest.actual[i] : null,
    })),
  );

  const option = useMemo<EChartsOption>(() => {
    const total = show + h;
    const labels = Array.from({ length: total }, (_, i) => fmtDayShort(ds.startDate, histStart + i));
    const hist = Array.from({ length: total }, (_, i) => (i < show ? res.series[histStart + i] : null));
    const fitted = Array.from({ length: total }, (_, i) => (i < show ? res.fit.fitted[histStart + i] ?? null : null));
    const pad = (arr: number[]) => [...Array(show).fill(null), ...arr];
    const lo95 = pad(res.lower95);
    const band95 = pad(res.upper95.map((u, i) => u - res.lower95[i]));
    const lo80 = pad(res.lower80);
    const band80 = pad(res.upper80.map((u, i) => u - res.lower80[i]));
    const mean = [...Array(show - 1).fill(null), hist[show - 1], ...res.mean];
    const actual = res.backtest ? pad(res.backtest.actual) : null;
    return {
      animationDuration: 400,
      grid: { left: 8, right: 16, top: 30, bottom: 44, containLabel: true },
      legend: {
        top: 0,
        right: 0,
        icon: 'roundRect',
        itemWidth: 10,
        itemHeight: 4,
        textStyle: { color: t.muted, fontSize: 11 },
        data: ['History', 'Forecast', '80% interval', '95% interval', ...(actual ? ['Holdout actual'] : []), 'Fitted'],
        selected: { Fitted: false },
      },
      tooltip: {
        ...baseTooltip(t),
        trigger: 'axis',
        formatter: (ps: unknown) => {
          const i = (ps as { dataIndex: number }[])[0].dataIndex;
          const day = histStart + i;
          const fi = i - show;
          let html = `<div style="font-weight:600;margin-bottom:4px">${fmtDay(ds.startDate, day)}</div>`;
          if (fi < 0) {
            html += `${dot(t.text)}Actual: <b>${fmt(res.series[day])}</b>`;
            if (res.fit.fitted[day] !== undefined) html += `<br/><span style="color:${t.muted}">${dot(t.faint)}One-step fit: ${fmt(res.fit.fitted[day])}</span>`;
          } else {
            html += `${dot(t.accent)}Forecast: <b>${fmt(res.mean[fi])}</b><br/><span style="color:${t.muted}">80%: ${fmtShort(res.lower80[fi])} – ${fmtShort(res.upper80[fi])}<br/>95%: ${fmtShort(res.lower95[fi])} – ${fmtShort(res.upper95[fi])}</span>`;
            if (res.backtest) html += `<br/>${dot('#f59e0b')}Actual: <b>${fmt(res.backtest.actual[fi])}</b>`;
          }
          return html;
        },
      },
      dataZoom: [
        { type: 'inside', startValue: Math.max(0, show - Math.max(60, h * 2)), endValue: total - 1 },
        { type: 'slider', height: 18, bottom: 6, borderColor: 'transparent', backgroundColor: t.grid, fillerColor: t.accentSoft, handleSize: 14, textStyle: { color: t.faint, fontSize: 10 }, dataBackground: { lineStyle: { color: t.faint }, areaStyle: { color: t.grid } } },
      ],
      xAxis: { type: 'category', data: labels, boundaryGap: false, ...axisCommon(t), splitLine: { show: false }, axisLabel: { ...axisCommon(t).axisLabel, hideOverlap: true } },
      yAxis: { type: 'value', ...axisCommon(t), axisLine: { show: false }, axisLabel: { ...axisCommon(t).axisLabel, formatter: (v: number) => fmtShort(v) } },
      series: [
        { name: '95% interval', type: 'line', data: lo95, stack: 'b95', lineStyle: { opacity: 0 }, showSymbol: false, silent: true, itemStyle: { color: t.band95 } },
        { name: '95% interval', type: 'line', data: band95, stack: 'b95', lineStyle: { opacity: 0 }, showSymbol: false, areaStyle: { color: t.band95 }, silent: true, itemStyle: { color: t.band95 } },
        { name: '80% interval', type: 'line', data: lo80, stack: 'b80', lineStyle: { opacity: 0 }, showSymbol: false, silent: true, itemStyle: { color: t.band80 } },
        { name: '80% interval', type: 'line', data: band80, stack: 'b80', lineStyle: { opacity: 0 }, showSymbol: false, areaStyle: { color: t.band80 }, silent: true, itemStyle: { color: t.band80 } },
        { name: 'History', type: 'line', data: hist, showSymbol: false, lineStyle: { width: 1.5, color: t.muted }, itemStyle: { color: t.muted } },
        { name: 'Fitted', type: 'line', data: fitted, showSymbol: false, lineStyle: { width: 1, color: t.cat[6], type: 'dotted' }, itemStyle: { color: t.cat[6] } },
        {
          name: 'Forecast',
          type: 'line',
          data: mean,
          showSymbol: false,
          lineStyle: { width: 2, color: t.accent },
          itemStyle: { color: t.accent },
          markLine: { symbol: 'none', silent: true, lineStyle: { color: t.axis, type: 'dashed' }, label: { formatter: res.backtest ? 'Holdout start' : 'Today', color: t.faint, fontSize: 10 }, data: [{ xAxis: show - 1 }] },
        },
        ...(actual ? [{ name: 'Holdout actual', type: 'line' as const, data: actual, showSymbol: false, lineStyle: { width: 1.5, color: '#f59e0b' }, itemStyle: { color: '#f59e0b' } }] : []),
      ],
    };
  }, [res, show, h, histStart, ds.startDate, t]);

  const totals = useMemo(() => {
    const sum = (a: number[], n: number) => a.slice(0, n).reduce((s, v) => s + v, 0);
    const lyStart = res.forecastStart - 364;
    const ly = lyStart >= 0 ? res.series.slice(lyStart, lyStart + h).reduce((s, v) => s + v, 0) : null;
    const peak = res.mean.reduce((b, v, i) => (v > res.mean[b] ? i : b), 0);
    return { next7: sum(res.mean, 7), total: sum(res.mean, h), ly, peak };
  }, [res, h]);

  const p = res.fit.params;
  const bt = res.backtest;
  const scopeLabel = sku !== null ? ds.products[sku].name : f.categories.length ? f.categories.map((c) => ds.categories[c].name).join(', ') : 'All categories';

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-end gap-x-5 gap-y-3 p-4">
        <div>
          <div className="label mb-1.5">Metric</div>
          <Segmented
            ariaLabel="Forecast metric"
            value={state.fMetric}
            onChange={(fMetric) => set({ fMetric })}
            options={[
              { value: 'revenue', label: 'Revenue' },
              { value: 'units', label: 'Units' },
            ]}
          />
        </div>
        <div>
          <div className="label mb-1.5">Scope (category filter + optional SKU)</div>
          <SkuSelect value={sku} onChange={(fSku) => set({ fSku })} categories={f.categories} />
        </div>
        <div className="w-full min-w-[200px] max-w-[280px] flex-1">
          <Slider label="Forecast horizon" value={h} min={7} max={90} onChange={(fHorizon) => set({ fHorizon })} format={(v) => `${v} days`} />
        </div>
        <div className="pb-1">
          <Toggle checked={state.fBacktest} onChange={(fBacktest) => set({ fBacktest })} label="Backtest on holdout" />
        </div>
        <div className="ml-auto flex items-center gap-1.5 pb-1 text-[11px] text-faint">
          <FlaskConical size={13} /> fitted in {res.ms} ms
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-4">
        <Card
          className="xl:col-span-3"
          title={`${state.fMetric === 'revenue' ? 'Revenue' : 'Unit'} forecast — ${scopeLabel}`}
          subtitle={`${res.backtest ? `Trained to ${fmtDay(ds.startDate, res.forecastStart - 1)}, scored on the final ${h} days` : `History through ${fmtDay(ds.startDate, f.to)}`} · Holt-Winters additive, damped trend, ${res.periods.length > 1 ? 'weekly + 52-week seasonality' : 'weekly seasonality'}`}
        >
          <EChart option={option} height={460} ariaLabel="Demand forecast with 80 and 95 percent prediction intervals" />
        </Card>
        <div className="space-y-4">
          <Card title={bt ? 'Backtest accuracy' : 'Forecast summary'}>
            {bt ? (
              <div className="grid grid-cols-2 gap-4">
                <Stat label="MAPE" value={`${bt.mape.toFixed(1)}%`} sub={`naive ${bt.naiveMape.toFixed(1)}%`} tone={bt.mape < bt.naiveMape ? 'pos' : 'neg'} />
                <Stat label="RMSE" value={fmtShort(bt.rmse)} sub={`naive ${fmtShort(bt.naiveRmse)}`} />
                <Stat label="WAPE" value={`${bt.wape.toFixed(1)}%`} sub="volume-weighted" />
                <Stat label="Skill vs naive" value={signedPct(bt.skill, 0)} tone={bt.skill > 0 ? 'pos' : 'neg'} sub="1 − RMSE/RMSE₀" />
                <Stat label="80% coverage" value={pct(bt.coverage80, 0)} sub="target 80%" tone={Math.abs(bt.coverage80 - 0.8) < 0.12 ? undefined : 'warn'} />
                <Stat label="95% coverage" value={pct(bt.coverage95, 0)} sub="target 95%" tone={Math.abs(bt.coverage95 - 0.95) < 0.08 ? undefined : 'warn'} />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-4">
                <Stat label="Next 7 days" value={fmtShort(totals.next7)} />
                <Stat label={`Next ${h} days`} value={fmtShort(totals.total)} sub={totals.ly ? `${signedPct(totals.total / totals.ly - 1)} vs same weeks LY` : undefined} />
                <Stat label="Peak day" value={fmtDayShort(ds.startDate, res.forecastStart + totals.peak)} sub={fmtShort(res.mean[totals.peak])} />
                <Stat label="Residual σ" value={fmtShort(res.fit.sigma)} sub="one-step, per day" />
              </div>
            )}
            <p className={cx('mt-3 flex gap-1.5 rounded-lg p-2 text-[11px] leading-relaxed', bt ? 'bg-subtle text-muted' : 'bg-accent/[0.06] text-muted')}>
              <Info size={12} className="mt-0.5 shrink-0" />
              {bt
                ? 'Seasonal-naive (repeat last week) is the benchmark a model must beat. Coverage shows whether intervals are honest — daily retail data with holiday spikes is fat-tailed, so short holdouts over BFCM will under-cover.'
                : 'Toggle "Backtest" to re-fit on data excluding the last horizon and score the forecast against what actually happened.'}
            </p>
          </Card>
          <Card title="Fitted parameters" subtitle="Nelder–Mead on one-step SSE">
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-[12px]">
              {[
                ['α level', p.alpha],
                ['β trend', p.beta],
                ['γ weekly', p.gammas[0] ?? 0],
                ['γ yearly', p.gammas[1] ?? NaN],
                ['φ damping', p.phi],
                ['n obs', res.fit.n],
              ].map(([k, v]) => (
                <div key={k as string} className="flex justify-between gap-2 border-b border-line/60 pb-1.5">
                  <dt className="text-muted">{k}</dt>
                  <dd className="tnum font-mono font-medium">{Number.isFinite(v as number) ? (k === 'n obs' ? v : (v as number).toFixed(3)) : '—'}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-3 flex flex-wrap gap-1">
              <Badge tone="accent">ETS(A,Ad,A)</Badge>
              {res.periods.map((m) => (
                <Badge key={m}>m = {m}</Badge>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
