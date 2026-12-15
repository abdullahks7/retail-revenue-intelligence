import type { EChartsOption } from 'echarts';
import { Info, RotateCcw, Target } from 'lucide-react';
import { useMemo } from 'react';
import { EChart } from '../components/charts/EChart';
import { axisCommon, baseTooltip, dot, useChartTheme } from '../components/charts/theme';
import { Badge, Card, cx, Delta, Slider } from '../components/ui/primitives';
import { categoryPricing, CURVATURE_PRIOR_MEAN, CURVATURE_PRIOR_SD } from '../lib/analytics/pricing';
import { priceCurve, project } from '../lib/ml/elasticity';
import { money, num, pct, signedPct, signedPp } from '../lib/utils/format';
import { useApp } from '../state/app';
import { useDataset } from '../state/dataset';
import { useExport } from '../state/export';

const HORIZON = 30;

export default function PricingView() {
  const ds = useDataset();
  const { filters: f, state, set } = useApp();
  const t = useChartTheme();
  const k = state.pCat;
  const dims = useMemo(() => ({ regions: f.regions, channels: f.channels }), [f.regions, f.channels]);
  const cp = useMemo(() => categoryPricing(ds, dims, k, f.to), [ds, dims, k, f.to]);
  const all = useMemo(() => ds.categories.map((c) => categoryPricing(ds, dims, c.id, f.to)), [ds, dims, f.to]);
  const scenario = { priceChangePct: state.pPrice, promoDepthPct: state.pPromo, marketingChangePct: state.pMkt };
  const base = project(cp.model, cp.baseline, { priceChangePct: 0, promoDepthPct: 0, marketingChangePct: 0 });
  const sim = project(cp.model, cp.baseline, scenario);
  const curve = useMemo(() => priceCurve(cp.model, cp.baseline, { promoDepthPct: state.pPromo, marketingChangePct: state.pMkt }, [-40, 40], 1), [cp, state.pPromo, state.pMkt]);

  useExport(`aisleboard-pricing-${ds.categories[k].short.toLowerCase()}`, () =>
    curve.points.map((p) => ({
      category: ds.categories[k].name,
      list_price_change_pct: p.priceChangePct,
      promo_depth_pct: state.pPromo,
      marketing_change_pct: state.pMkt,
      unit_price: p.price,
      units_per_30d: p.units * HORIZON,
      revenue_per_30d: p.revenue * HORIZON,
      gross_profit_per_30d: p.grossProfit * HORIZON,
      margin_pct: p.marginPct,
    })),
  );

  const option = useMemo<EChartsOption>(() => {
    const xs = curve.points.map((p) => p.priceChangePct);
    const rev = curve.points.map((p) => p.revenue * HORIZON);
    const gp = curve.points.map((p) => p.grossProfit * HORIZON);
    const ri = xs.indexOf(curve.revenueMax.priceChangePct);
    const pi = xs.indexOf(curve.profitMax.priceChangePct);
    const cur = xs.indexOf(Math.round(state.pPrice));
    return {
      grid: { left: 8, right: 20, top: 34, bottom: 28, containLabel: true },
      legend: { top: 0, left: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 4, textStyle: { color: t.muted, fontSize: 11 } },
      tooltip: {
        ...baseTooltip(t),
        trigger: 'axis',
        formatter: (ps: unknown) => {
          const i = (ps as { dataIndex: number }[])[0].dataIndex;
          const p = curve.points[i];
          return `<b>List price ${signedPct(p.priceChangePct / 100, 0)}</b> · ${money(p.price, { cents: true, compact: false })}/unit<br/>${dot(t.cat[0])}Revenue ${money(p.revenue * HORIZON)}<br/>${dot(t.accent)}Gross profit ${money(p.grossProfit * HORIZON)}<br/><span style="color:${t.muted}">Units ${num(p.units * HORIZON)} · margin ${p.marginPct.toFixed(1)}%</span>`;
        },
      },
      xAxis: { type: 'category', data: xs.map((x) => `${x > 0 ? '+' : ''}${x}%`), name: 'List price change', nameLocation: 'middle', nameGap: 26, nameTextStyle: { color: t.faint, fontSize: 11 }, ...axisCommon(t), splitLine: { show: false }, axisLabel: { ...axisCommon(t).axisLabel, interval: 9 } },
      yAxis: { type: 'value', ...axisCommon(t), axisLine: { show: false }, axisLabel: { ...axisCommon(t).axisLabel, formatter: (v: number) => money(v, { compact: true }) } },
      series: [
        {
          name: 'Revenue (30 days)',
          type: 'line',
          data: rev,
          showSymbol: false,
          smooth: true,
          lineStyle: { width: 2, color: t.cat[0] },
          itemStyle: { color: t.cat[0] },
          markPoint: { symbol: 'circle', symbolSize: 10, itemStyle: { color: t.cat[0], borderColor: t.surface, borderWidth: 2 }, label: { show: true, position: 'top', formatter: 'Revenue max', color: t.muted, fontSize: 10 }, data: [{ name: 'Revenue max', coord: [ri, rev[ri]] }] },
          markLine:
            cur >= 0
              ? { symbol: 'none', silent: true, lineStyle: { color: t.text, type: 'dashed', width: 1 }, label: { formatter: 'Scenario', color: t.muted, fontSize: 10 }, data: [{ xAxis: cur }] }
              : undefined,
        },
        {
          name: 'Gross profit (30 days)',
          type: 'line',
          data: gp,
          showSymbol: false,
          smooth: true,
          lineStyle: { width: 2, color: t.accent },
          itemStyle: { color: t.accent },
          areaStyle: { color: t.accentSoft },
          markPoint: { symbol: 'circle', symbolSize: 10, itemStyle: { color: t.accent, borderColor: t.surface, borderWidth: 2 }, label: { show: true, position: 'top', formatter: 'Profit max', color: t.muted, fontSize: 10 }, data: [{ name: 'Profit max', coord: [pi, gp[pi]] }] },
        },
      ],
    };
  }, [curve, state.pPrice, t]);

  const m = cp.model;
  const lnP10 = Math.log(1.1);
  const tenPct = Math.exp(m.elasticity * lnP10 + m.curvature * lnP10 * lnP10) - 1;
  const kpi = [
    { label: 'Units', base: base.units, sim: sim.units, fmt: (v: number) => num(v * HORIZON) },
    { label: 'Revenue', base: base.revenue, sim: sim.revenue, fmt: (v: number) => money(v * HORIZON) },
    { label: 'Gross profit', base: base.grossProfit, sim: sim.grossProfit, fmt: (v: number) => money(v * HORIZON) },
    { label: 'Contribution after mktg', base: base.contribution, sim: sim.contribution, fmt: (v: number) => money(v * HORIZON) },
  ];

  return (
    <div className="space-y-4">
      <div className="card p-3">
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Category">
          {ds.categories.map((c) => (
            <button
              key={c.id}
              role="radio"
              aria-checked={k === c.id}
              onClick={() => set({ pCat: c.id })}
              className={cx('flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12.5px] font-medium transition', k === c.id ? 'border-accent/50 bg-accent/10 text-fg' : 'border-line text-muted hover:bg-subtle hover:text-fg')}
            >
              <span className="h-2 w-2 rounded-sm" style={{ background: t.cat[c.id] }} aria-hidden />
              {c.name}
              <span className="tnum font-mono text-[10.5px] text-faint">ε {all[c.id].model.elasticity.toFixed(2)}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[320px_1fr]">
        <Card
          title="Scenario levers"
          subtitle={`Baseline = trailing 90-day daily average · ${dims.regions.length || dims.channels.length ? 'filtered regions/channels' : 'all regions & channels'}`}
          actions={
            <button className="btn h-7 px-2" onClick={() => set({ pPrice: 0, pPromo: 0, pMkt: 0 })} aria-label="Reset scenario">
              <RotateCcw size={13} />
            </button>
          }
        >
          <div className="space-y-5">
            <Slider label="List price change" value={state.pPrice} min={-30} max={30} onChange={(pPrice) => set({ pPrice })} format={(v) => `${v > 0 ? '+' : ''}${v}%`} hint={`${money(cp.baseline.price, { cents: true, compact: false })} → ${money(cp.baseline.price * (1 + state.pPrice / 100), { cents: true, compact: false })} avg. realised price`} />
            <Slider label="Promo depth" value={state.pPromo} min={0} max={40} onChange={(pPromo) => set({ pPromo })} format={(v) => (v ? `${v}% off` : 'None')} hint="Applies the discount plus the estimated promo-display lift" />
            <Slider label="Marketing spend" value={state.pMkt} min={-50} max={100} step={5} onChange={(pMkt) => set({ pMkt })} format={(v) => `${v > 0 ? '+' : ''}${v}%`} hint={`${money(cp.baseline.marketing * HORIZON)} / 30d attributed to this category`} />
          </div>
          <div className="mt-5 grid grid-cols-2 gap-2">
            <button className="btn justify-center" onClick={() => set({ pPrice: Math.max(-30, Math.min(30, curve.profitMax.priceChangePct)) })}>
              <Target size={13} className="text-accent" /> Profit-max
            </button>
            <button className="btn justify-center" onClick={() => set({ pPrice: Math.max(-30, Math.min(30, curve.revenueMax.priceChangePct)) })}>
              <Target size={13} style={{ color: t.cat[0] }} /> Revenue-max
            </button>
          </div>
        </Card>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {kpi.map((x) => (
              <div key={x.label} className="card p-3.5">
                <div className="text-[12px] font-medium text-muted">{x.label} · 30d</div>
                <div className="tnum mt-1.5 text-[21px] font-semibold tracking-tight">{x.fmt(x.sim)}</div>
                <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-faint">
                  <Delta value={x.base ? x.sim / x.base - 1 : null} />
                  <span>vs {x.fmt(x.base)}</span>
                </div>
              </div>
            ))}
          </div>
          <Card
            title={`Revenue & profit response — ${ds.categories[k].name}`}
            subtitle={`Margin at scenario: ${sim.marginPct.toFixed(1)}% (${signedPp((sim.marginPct - base.marginPct) / 100)}) · profit-max at ${signedPct(curve.profitMax.priceChangePct / 100, 0)}, revenue-max at ${signedPct(curve.revenueMax.priceChangePct / 100, 0)}`}
          >
            <EChart option={option} height={300} ariaLabel="Projected revenue and gross profit by list price change" />
          </Card>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[320px_1fr]">
        <Card title="Demand model" subtitle="ln Q = ε·ln P + κ·(ln P)² + λ·promo + μ·ln M + controls">
          <div className="space-y-2.5 text-[12.5px]">
            <Row k="Own-price elasticity ε" v={`${m.elasticity.toFixed(2)}`} sub={`95% CI ${m.elasticityCI[0].toFixed(2)} … ${m.elasticityCI[1].toFixed(2)}`} />
            <Row k="Curvature κ (shrunk)" v={m.curvature.toFixed(2)} sub={`raw ${cp.rawCurvature.toFixed(2)} · prior N(${CURVATURE_PRIOR_MEAN}, ${CURVATURE_PRIOR_SD}²)`} />
            <Row k="Promo display lift λ" v={signedPct(Math.exp(m.promoLift) - 1)} sub="beyond the price cut" />
            <Row k="Marketing elasticity μ" v={m.marketingElasticity.toFixed(3)} sub="+10% spend → " extra={signedPct(Math.pow(1.1, m.marketingElasticity) - 1)} />
            <Row k="Fit" v={`R² ${m.r2.toFixed(2)}`} sub={`${m.n} days · ${m.trimmed} outliers trimmed (|r| > 3σ)`} />
          </div>
          <p className="mt-3 flex gap-1.5 rounded-lg bg-subtle p-2 text-[11px] leading-relaxed text-muted">
            <Info size={12} className="mt-0.5 shrink-0" />A 10% list-price increase is expected to change units by <b className="text-fg">{signedPct(tenPct)}</b>. Controls: trend, yearly Fourier terms, day-of-week and retail-event dummies.
          </p>
        </Card>
        <Card title="Elasticity by category" subtitle="Estimated on the synthetic data vs. the generator's ground truth — shown for transparency">
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-faint">
                  <th className="pb-2 font-medium">Category</th>
                  <th className="pb-2 text-right font-medium">Estimate ε</th>
                  <th className="pb-2 text-right font-medium">95% CI</th>
                  <th className="pb-2 text-right font-medium">Ground truth</th>
                  <th className="pb-2 text-right font-medium">Promo lift</th>
                  <th className="pb-2 text-right font-medium">R²</th>
                  <th className="pb-2 text-right font-medium">Profit-max move</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {all.map((c) => {
                  const cm = c.model;
                  const truth = ds.categories[c.category].trueElasticity;
                  const inCI = truth >= cm.elasticityCI[0] && truth <= cm.elasticityCI[1];
                  const pm = priceCurve(cm, c.baseline, { promoDepthPct: 0, marketingChangePct: 0 }, [-40, 40], 1).profitMax.priceChangePct;
                  return (
                    <tr key={c.category} className={cx('cursor-pointer transition hover:bg-subtle', c.category === k && 'bg-accent/[0.05]')} onClick={() => set({ pCat: c.category })}>
                      <td className="py-2">
                        <span className="flex items-center gap-2">
                          <span className="h-2 w-2 rounded-sm" style={{ background: t.cat[c.category] }} aria-hidden />
                          {ds.categories[c.category].name}
                        </span>
                      </td>
                      <td className="tnum py-2 text-right font-mono font-semibold">{cm.elasticity.toFixed(2)}</td>
                      <td className="tnum py-2 text-right font-mono text-muted">
                        {cm.elasticityCI[0].toFixed(2)} … {cm.elasticityCI[1].toFixed(2)}
                      </td>
                      <td className="py-2 text-right">
                        <Badge tone={inCI ? 'pos' : 'warn'}>{truth.toFixed(2)}</Badge>
                      </td>
                      <td className="tnum py-2 text-right text-muted">{signedPct(Math.exp(cm.promoLift) - 1, 0)}</td>
                      <td className="tnum py-2 text-right text-muted">{cm.r2.toFixed(2)}</td>
                      <td className="tnum py-2 text-right font-medium">{signedPct(pm / 100, 0)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[11px] text-faint">Green = ground truth inside the 95% CI. Amber = estimate biased by confounding (e.g. promos coinciding with seasonal peaks) — exactly the kind of caveat a real engagement documents. Margin at baseline: {pct(base.marginPct / 100)}.</p>
        </Card>
      </div>
    </div>
  );
}

function Row({ k, v, sub, extra }: { k: string; v: string; sub?: string; extra?: string }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-line/60 pb-2">
      <div>
        <div className="text-muted">{k}</div>
        {sub && (
          <div className="text-[11px] text-faint">
            {sub}
            {extra && <b className="text-muted">{extra}</b>}
          </div>
        )}
      </div>
      <div className="tnum font-mono text-[13px] font-semibold">{v}</div>
    </div>
  );
}
