import type { EChartsOption } from 'echarts';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, PackageSearch, Search } from 'lucide-react';
import { useMemo } from 'react';
import { EChart } from '../components/charts/EChart';
import { axisCommon, baseTooltip, useChartTheme } from '../components/charts/theme';
import { Drawer } from '../components/ui/Drawer';
import { Sparkline } from '../components/ui/Sparkline';
import { Badge, Card, cx, Delta, EmptyState, Segmented, Stat } from '../components/ui/primitives';
import { runForecast } from '../lib/analytics/forecast';
import { productRows, storeRows, type ProductRow, type StoreRow } from '../lib/analytics/products';
import { fmtDay, fmtDayShort } from '../lib/utils/dates';
import { money, num, pct } from '../lib/utils/format';
import { useApp } from '../state/app';
import { useDataset } from '../state/dataset';
import { useExport } from '../state/export';

const PAGE = 12;

type Col<R> = { key: string; label: string; align?: 'right'; get: (r: R) => number | string; render: (r: R) => React.ReactNode; className?: string };

export default function ProductsView() {
  const ds = useDataset();
  const { filters: f, state, set } = useApp();
  const t = useChartTheme();
  const products = useMemo(() => productRows(ds, f), [ds, f]);
  const stores = useMemo(() => storeRows(ds, f), [ds, f]);
  const catSet = new Set(f.categories);
  const visibleProducts = products.filter((p) => (catSet.size === 0 || catSet.has(p.category)) && (p.revenue > 0 || p.onHand > 0));
  const visibleStores = stores.filter((s) => (f.regions.length === 0 || f.regions.includes(s.region)) && s.revenue > 0);

  const pCols: Col<ProductRow>[] = [
    {
      key: 'name',
      label: 'Product',
      get: (r) => r.name,
      render: (r) => (
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="h-7 w-1 shrink-0 rounded-full" style={{ background: t.cat[r.category] }} aria-hidden />
          <div className="min-w-0">
            <div className="truncate font-medium text-fg">{r.name}</div>
            <div className="truncate text-[11px] text-faint">
              <span className="font-mono">{r.sku}</span> · {ds.subcategories[r.subcategory].name}
            </div>
          </div>
        </div>
      ),
    },
    { key: 'revenue', label: 'Revenue', align: 'right', get: (r) => r.revenue, render: (r) => <span className="font-medium">{money(r.revenue)}</span> },
    { key: 'growth', label: 'vs prev', align: 'right', get: (r) => r.growth ?? -Infinity, render: (r) => <Delta value={r.growth} /> },
    { key: 'units', label: 'Units', align: 'right', get: (r) => r.units, render: (r) => num(r.units), className: 'hidden md:table-cell' },
    { key: 'margin', label: 'Margin', align: 'right', get: (r) => r.margin, render: (r) => pct(r.margin), className: 'hidden md:table-cell' },
    { key: 'spark', label: '12-wk trend', get: (r) => r.spark.reduce((a, b) => a + b, 0), render: (r) => <Sparkline data={r.spark} width={84} height={24} color={t.cat[r.category]} />, className: 'hidden lg:table-cell' },
    {
      key: 'cover',
      label: 'Stock cover',
      align: 'right',
      get: (r) => (Number.isFinite(r.coverDays) ? r.coverDays : 1e9),
      render: (r) =>
        !Number.isFinite(r.coverDays) ? (
          <span className="text-faint">—</span>
        ) : (
          <Badge tone={r.coverDays < r.leadTime ? 'neg' : r.coverDays < r.leadTime * 1.5 ? 'warn' : 'neutral'}>{r.coverDays.toFixed(0)} d</Badge>
        ),
    },
  ];
  const sCols: Col<StoreRow>[] = [
    {
      key: 'name',
      label: 'Store',
      get: (r) => r.name,
      render: (r) => (
        <div>
          <div className="font-medium text-fg">{r.name}</div>
          <div className="text-[11px] text-faint">
            {ds.regions[r.region]} · {r.kind === 'physical' ? 'Physical store' : 'Web, app & marketplace'}
          </div>
        </div>
      ),
    },
    { key: 'revenue', label: 'Revenue', align: 'right', get: (r) => r.revenue, render: (r) => <span className="font-medium">{money(r.revenue)}</span> },
    { key: 'growth', label: 'vs prev', align: 'right', get: (r) => r.growth ?? -Infinity, render: (r) => <Delta value={r.growth} /> },
    { key: 'orders', label: 'Orders', align: 'right', get: (r) => r.orders, render: (r) => num(r.orders), className: 'hidden md:table-cell' },
    { key: 'aov', label: 'AOV', align: 'right', get: (r) => r.aov, render: (r) => money(r.aov, { cents: true, compact: false }), className: 'hidden md:table-cell' },
    { key: 'margin', label: 'Margin', align: 'right', get: (r) => r.margin, render: (r) => pct(r.margin), className: 'hidden md:table-cell' },
    { key: 'spark', label: '12-wk trend', get: (r) => r.spark.reduce((a, b) => a + b, 0), render: (r) => <Sparkline data={r.spark} width={84} height={24} />, className: 'hidden lg:table-cell' },
    { key: 'share', label: 'Share', align: 'right', get: (r) => r.share, render: (r) => pct(r.share) },
  ];

  const isP = state.tab === 'products';
  const q = state.q.trim().toLowerCase();
  const rows = useMemo(() => {
    const cols = (isP ? pCols : sCols) as Col<ProductRow | StoreRow>[];
    const col = cols.find((c) => c.key === state.sort) ?? cols[1];
    const base = (isP ? visibleProducts : visibleStores) as (ProductRow | StoreRow)[];
    const filtered = q
      ? base.filter((r) => {
          const hay = 'sku' in r ? `${r.name} ${r.sku} ${ds.categories[r.category].name} ${ds.subcategories[r.subcategory].name}` : `${r.name} ${ds.regions[r.region]}`;
          return hay.toLowerCase().includes(q);
        })
      : base;
    const dir = state.dir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const va = col.get(a);
      const vb = col.get(b);
      return (typeof va === 'string' ? va.localeCompare(vb as string) : (va as number) - (vb as number)) * dir;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isP, visibleProducts, visibleStores, state.sort, state.dir, q]);

  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const page = Math.min(state.page, pages - 1);
  const pageRows = rows.slice(page * PAGE, page * PAGE + PAGE);

  useExport(`aisleboard-${state.tab}`, () =>
    isP
      ? (rows as ProductRow[]).map((r) => ({
          sku: r.sku,
          product: r.name,
          category: ds.categories[r.category].name,
          subcategory: ds.subcategories[r.subcategory].name,
          revenue: r.revenue,
          units: r.units,
          orders: r.orders,
          gross_margin: r.margin,
          growth_vs_prev: r.growth,
          avg_price: r.avgPrice,
          on_hand: r.onHand,
          velocity_units_per_day: r.velocity,
          stock_cover_days: Number.isFinite(r.coverDays) ? r.coverDays : null,
          lead_time_days: r.leadTime,
        }))
      : (rows as StoreRow[]).map((r) => ({ store: r.name, region: ds.regions[r.region], type: r.kind, revenue: r.revenue, orders: r.orders, aov: r.aov, gross_margin: r.margin, growth_vs_prev: r.growth, share: r.share })),
  );

  const treemap = useMemo<EChartsOption>(() => {
    const byCat = ds.categories
      .filter((c) => catSet.size === 0 || catSet.has(c.id))
      .map((c) => ({
        name: c.name,
        itemStyle: { color: t.cat[c.id] },
        children: ds.subcategories
          .filter((s) => s.category === c.id)
          .map((s) => ({
            name: s.name,
            children: products
              .filter((p) => p.subcategory === s.id && p.revenue > 0)
              .map((p) => ({ name: p.name, value: p.revenue, skuId: p.id, growth: p.growth, margin: p.margin })),
          }))
          .filter((s) => s.children.length),
      }))
      .filter((c) => c.children.length);
    return {
      tooltip: {
        ...baseTooltip(t),
        formatter: (p: unknown) => {
          const e = p as { name: string; value: number; data: { skuId?: number; growth?: number | null; margin?: number }; treePathInfo: { name: string }[] };
          const path = e.treePathInfo.map((x) => x.name).filter(Boolean).join(' › ');
          const extra = e.data.skuId !== undefined ? `<br/><span style="color:${t.muted}">Margin ${pct(e.data.margin ?? 0)} · vs prev ${e.data.growth === null || e.data.growth === undefined ? '—' : `${(e.data.growth * 100).toFixed(1)}%`}</span><br/><span style="color:${t.faint}">Click to open product</span>` : `<br/><span style="color:${t.faint}">Click to zoom in</span>`;
          return `<b>${path}</b><br/>${money(e.value)}${extra}`;
        },
      },
      series: [
        {
          type: 'treemap',
          data: byCat,
          roam: false,
          nodeClick: 'zoomToNode',
          width: '100%',
          height: '88%',
          top: 30,
          breadcrumb: { show: true, top: 0, left: 0, height: 20, itemStyle: { color: t.dark ? '#1b2027' : '#f1f3f6', borderColor: t.tooltipBorder, textStyle: { color: t.muted, fontSize: 11 } }, emphasis: { itemStyle: { color: t.accentSoft } } },
          leafDepth: 2,
          label: { show: true, fontSize: 11, fontFamily: t.font, color: '#fff', overflow: 'truncate' },
          upperLabel: { show: true, height: 20, fontSize: 11, fontWeight: 600, color: '#fff', fontFamily: t.font },
          itemStyle: { borderColor: t.surface, borderWidth: 2, gapWidth: 2, borderRadius: 4 },
          levels: [
            { itemStyle: { borderWidth: 0, gapWidth: 3 } },
            { colorSaturation: [0.35, 0.6], itemStyle: { gapWidth: 2, borderColorSaturation: 0.6 } },
            { colorSaturation: [0.3, 0.55], itemStyle: { gapWidth: 1, borderColorSaturation: 0.5 } },
          ],
        },
      ],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, t, ds, f.categories]);

  const onTree = useMemo(
    () => ({
      click: (p: unknown) => {
        const e = p as { data?: { skuId?: number } };
        if (e.data?.skuId !== undefined) set({ sku: e.data.skuId });
      },
    }),
    [set],
  );

  const sortBy = (key: string) => set({ sort: key, dir: state.sort === key && state.dir === 'desc' ? 'asc' : 'desc', page: 0 });
  const cols = (isP ? pCols : sCols) as Col<ProductRow | StoreRow>[];

  return (
    <div className="space-y-4">
      {isP && (
        <Card title="Revenue map" subtitle="Category › subcategory › product · area = revenue in the selected period · click to zoom, click a product to open it">
          {products.some((p) => p.revenue > 0) ? <EChart option={treemap} height={340} onEvents={onTree} ariaLabel="Treemap of revenue by category, subcategory and product" notMerge /> : <EmptyState title="No sales in this selection" />}
        </Card>
      )}
      <Card
        title={isP ? `Products (${rows.length})` : `Stores & storefronts (${rows.length})`}
        actions={
          <>
            <div className="relative">
              <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
              <input className="input w-56 pl-7" placeholder={isP ? 'Search name, SKU, category…' : 'Search store or region…'} value={state.q} onChange={(e) => set({ q: e.target.value, page: 0 })} aria-label="Search table" />
            </div>
            <Segmented
              ariaLabel="Table"
              value={state.tab}
              onChange={(tab) => set({ tab, page: 0, sort: 'revenue', dir: 'desc', q: '' })}
              options={[
                { value: 'products', label: 'Products' },
                { value: 'stores', label: 'Stores' },
              ]}
            />
          </>
        }
        bodyClass="px-0 pb-2"
      >
        {rows.length === 0 ? (
          <EmptyState title="No matching rows" body={q ? `Nothing matches “${state.q}”.` : 'No sales for the current filters.'} action={q ? <button className="btn mt-1" onClick={() => set({ q: '' })}>Clear search</button> : undefined} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-[12.5px]">
              <thead>
                <tr className="border-y border-line bg-subtle/50 text-[11px] uppercase tracking-wider text-faint">
                  {cols.map((c) => (
                    <th key={c.key} className={cx('px-4 py-2 font-medium', c.align === 'right' ? 'text-right' : 'text-left', c.className)} aria-sort={state.sort === c.key ? (state.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                      <button onClick={() => sortBy(c.key)} className={cx('inline-flex items-center gap-1 uppercase hover:text-fg', state.sort === c.key && 'text-fg')}>
                        {c.label}
                        {state.sort === c.key && (state.dir === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="tnum divide-y divide-line/70">
                {pageRows.map((r) => (
                  <tr
                    key={r.id}
                    className={cx('transition-colors', isP && 'cursor-pointer hover:bg-subtle/70')}
                    onClick={isP ? () => set({ sku: r.id }) : undefined}
                    tabIndex={isP ? 0 : undefined}
                    onKeyDown={isP ? (e) => e.key === 'Enter' && set({ sku: r.id }) : undefined}
                  >
                    {cols.map((c) => (
                      <td key={c.key} className={cx('px-4 py-2', c.align === 'right' && 'text-right', c.className)}>
                        {c.render(r)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between px-4 pt-2 text-[12px] text-muted">
          <span>
            {rows.length ? page * PAGE + 1 : 0}–{Math.min(rows.length, (page + 1) * PAGE)} of {rows.length}
          </span>
          <div className="flex items-center gap-1">
            <button className="btn h-7 w-7 justify-center px-0" disabled={page === 0} onClick={() => set({ page: page - 1 })} aria-label="Previous page">
              <ChevronLeft size={14} />
            </button>
            <span className="tnum px-2">
              {page + 1} / {pages}
            </span>
            <button className="btn h-7 w-7 justify-center px-0" disabled={page >= pages - 1} onClick={() => set({ page: page + 1 })} aria-label="Next page">
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </Card>
      <ProductDrawer row={state.sku !== null ? products[state.sku] ?? null : null} onClose={() => set({ sku: null })} />
    </div>
  );
}

function ProductDrawer({ row, onClose }: { row: ProductRow | null; onClose: () => void }) {
  const ds = useDataset();
  const { filters: f, go } = useApp();
  const t = useChartTheme();
  const fc = useMemo(() => (row ? runForecast(ds, { dims: { regions: [], channels: [], categories: [] }, metric: 'units', sku: row.id, horizon: 30, to: ds.nDays - 1, backtest: false }) : null), [ds, row]);

  const option = useMemo<EChartsOption>(() => {
    if (!fc) return {};
    const hist = 56;
    const start = fc.forecastStart - hist;
    const labels = Array.from({ length: hist + 30 }, (_, i) => fmtDayShort(ds.startDate, start + i));
    const pad = (a: number[]) => [...Array(hist).fill(null), ...a];
    return {
      grid: { left: 4, right: 8, top: 10, bottom: 4, containLabel: true },
      tooltip: { ...baseTooltip(t), trigger: 'axis', valueFormatter: (v) => (v === null || v === undefined ? '—' : `${Number(v).toFixed(1)} units`) },
      xAxis: { type: 'category', data: labels, boundaryGap: false, ...axisCommon(t), splitLine: { show: false }, axisLabel: { ...axisCommon(t).axisLabel, hideOverlap: true } },
      yAxis: { type: 'value', ...axisCommon(t), axisLine: { show: false } },
      series: [
        { name: 'lo', type: 'line', data: pad(fc.lower80), stack: 'b', lineStyle: { opacity: 0 }, showSymbol: false, silent: true, tooltip: { show: false } },
        { name: '80% band', type: 'line', data: pad(fc.upper80.map((u, i) => u - fc.lower80[i])), stack: 'b', lineStyle: { opacity: 0 }, showSymbol: false, areaStyle: { color: t.band80 }, silent: true },
        { name: 'Units sold', type: 'line', data: fc.series.slice(start).concat(Array(30).fill(null)), showSymbol: false, lineStyle: { width: 1.5, color: t.muted }, itemStyle: { color: t.muted } },
        { name: 'Forecast', type: 'line', data: pad(fc.mean), showSymbol: false, lineStyle: { width: 2, color: t.accent }, itemStyle: { color: t.accent } },
      ],
    };
  }, [fc, ds.startDate, t]);

  if (!row)
    return (
      <Drawer open={false} onClose={onClose} title="">
        {null}
      </Drawer>
    );
  const p = ds.products[row.id];
  const fcDaily = fc ? fc.mean.reduce((s, v) => s + v, 0) / fc.mean.length : row.velocity;
  const cover = fcDaily > 0 ? p.onHand / fcDaily : Infinity;
  const sigma = fc ? fc.fit.sigma : 0;
  const lt = row.leadTime;
  const safety = 1.65 * sigma * Math.sqrt(lt);
  const reorderPoint = fcDaily * lt + safety;
  const orderQty = Math.max(0, Math.ceil(reorderPoint + fcDaily * 30 - p.onHand));
  const risk = cover < lt;
  return (
    <Drawer
      open
      onClose={onClose}
      title={row.name}
      subtitle={
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono">{row.sku}</span>·<span>{ds.categories[row.category].name}</span>›<span>{ds.subcategories[row.subcategory].name}</span>
          {p.launchDay > 0 && <Badge tone="accent">Launched {fmtDay(ds.startDate, p.launchDay)}</Badge>}
        </span>
      }
    >
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label="Revenue" value={money(row.revenue)} sub={<Delta value={row.growth} />} />
          <Stat label="Units" value={num(row.units)} sub={`${fmtDay(ds.startDate, f.from, false)} – ${fmtDay(ds.startDate, f.to, false)}`} />
          <Stat label="Gross margin" value={pct(row.margin)} sub={`cost ${money(p.unitCost, { cents: true, compact: false })} / unit`} />
          <Stat label="Avg. price" value={money(row.avgPrice, { cents: true, compact: false })} sub={`list ${money(p.basePrice, { cents: true, compact: false })}`} />
        </div>
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <div className="label">Unit demand · last 8 weeks + 30-day forecast</div>
            <span className="text-[11px] text-faint">all regions & channels</span>
          </div>
          <EChart option={option} height={200} ariaLabel="Product unit demand forecast" />
        </div>
        <div className={cx('rounded-xl border p-4', risk ? 'border-neg/30 bg-neg/[0.06]' : 'border-line bg-subtle/60')}>
          <div className="flex items-center gap-2">
            <PackageSearch size={15} className={risk ? 'text-neg' : 'text-accent'} />
            <span className="text-[13px] font-semibold">{risk ? 'Stock-out risk before replenishment' : 'Inventory healthy'}</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Stat label="On hand" value={num(p.onHand)} sub="units" />
            <Stat label="Forecast demand" value={`${fcDaily.toFixed(1)}/day`} sub="next 30 days" />
            <Stat label="Stock cover" value={Number.isFinite(cover) ? `${cover.toFixed(0)} d` : '—'} sub={`lead time ${lt} d`} tone={risk ? 'neg' : undefined} />
            <Stat label="Suggested PO" value={num(orderQty)} sub="units (95% service)" />
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-muted">
            Reorder point = forecast demand × lead time + safety stock (1.65 · σ · √LT = {safety.toFixed(0)} units). Suggested order covers the reorder point plus 30 days of forecast demand.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={() => go('forecast', { fSku: row.id, categories: [row.category], fMetric: 'units', sku: null })}>
            Open full forecast
          </button>
          <button className="btn" onClick={() => go('pricing', { pCat: row.category, sku: null })}>
            Simulate category pricing
          </button>
        </div>
        <p className="flex items-center gap-1 text-[11px] text-faint">
          Margin, revenue and units respect the current filters; inventory and forecast are network-wide.
        </p>
      </div>
    </Drawer>
  );
}
