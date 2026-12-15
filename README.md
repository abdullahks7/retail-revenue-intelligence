# Aisleboard: Retail Revenue Intelligence

**See where revenue is going, why it moved, and what to do next. Forecasting, pricing, customer and inventory intelligence for multi-store and e-commerce retail brands in one dashboard.**

![Overview](docs/screenshots/01-overview-dark.png)

> **Live demo on synthetic data.** Every number in the demo is generated in your browser from a seeded
> simulation of a retailer: 2 years, 4 regions, 4 channels, 8 categories, 138 SKUs, 9.5k customers and about 265k
> order lines. Your own Shopify store, warehouse or CSV exports plug into the same views (see
> [Connecting your data](#connecting-your-data)).

---

## Business problems it solves

| Question leadership asks | Where Aisleboard answers it |
|---|---|
| *Are we growing, and what drove it?* | Executive overview: six KPIs with period-over-period deltas, trend vs. previous period, and category, channel and region mix. Every chart cross-filters every other view. |
| *How much will we sell next month, and how sure are we?* | Demand forecast: Holt-Winters with 80/95% prediction intervals, 7–90 day horizon, per category or SKU, plus an honest backtest against a naive benchmark. |
| *Should we raise prices or run a promo?* | Pricing simulator: estimated price elasticity per category, sliders for price, promo depth and marketing spend, and the revenue- and profit-maximising price points. |
| *Who are our best customers, and who are we losing?* | Customer segments: RFM + k-means clustering, segments named automatically (Champions, At Risk…), each with recommended actions and an exportable customer list. |
| *Do new customers come back?* | Cohort retention heatmap by acquisition month, with a drill-down retention curve. |
| *Which products and stores matter, and what will stock out?* | Products & stores: treemap, sortable table with sparklines, and a product panel with forecast, stock cover and a suggested purchase order. |
| *What should I look at this morning?* | AI insights: anomaly detection, top movers, margin compression, forecast risk and stock-out alerts, written up automatically from the data. |

## Features

- **Executive overview.** Revenue, orders, AOV, conversion, gross margin and returning-customer rate, each with sparkline and delta. A global date-range picker (presets plus a custom range) and region, channel and category multi-selects cross-filter every view. Clicking a day (or an anomaly pin) opens a **day inspector** that attributes the change to categories.
- **Demand forecasting.** Holt-Winters triple exponential smoothing in TypeScript (`src/lib/ml/holtWinters.ts`). Additive, damped trend, **weekly + 52-week seasonality** (Taylor double-seasonal). Parameters are optimised by Nelder–Mead, with analytical 80/95% intervals and a horizon slider from 7 to 90 days. A backtest toggle reports MAPE, RMSE, WAPE, interval coverage and skill vs. seasonal-naive. It works for revenue or units, by category or SKU.
- **Pricing what-if.** A log-log demand model per category (OLS with event controls, robust trimming and curvature shrinkage). Price, promo-depth and marketing sliders project units, revenue, gross profit and contribution, with a response curve marking the **revenue-maximising** and **profit-maximising** price points. Estimated elasticities are shown next to the generator's ground truth.
- **Customer segmentation.** RFM features → k-means++ (k 2–8, 4 restarts) run in the browser, with elbow and silhouette charts. Click a cluster in the scatter or a segment card to open its profile: size, revenue share, category mix, channel preference and recommended actions. Each segment exports to CSV.
- **Cohort retention.** Monthly acquisition cohorts as retention % or revenue per customer, with hover tooltips. Click a cohort to compare its curve with the weighted average.
- **Product & store drilldown.** Category → subcategory → product treemap with zoom and click-through. A searchable, sortable, paginated table with inline sparklines and stock-cover badges. The product panel shows a 30-day forecast, stock cover vs. lead time, reorder point and suggested PO.
- **AI insights.** Deterministic, traceable narrative findings: rolling z-score anomalies with driver attribution (retail-calendar days marked as explained), top movers, margin compression, forecast vs. last year, stock-out risk and channel-mix shifts. Each finding has a one-click action into the relevant view.
- **Productivity.** CSV export of whatever view you are on. The **whole state lives in the URL** (filters, view, horizon, k, scenario sliders, selected SKU), so a link reproduces exactly what you see. The command palette opens with **⌘/Ctrl + K**, keys **1–7** jump between views, and there is dark and light mode.
- **Quality.** TypeScript strict, data generated in a Web Worker, memoised query layer, loading skeletons, empty states, responsive down to tablet, no console errors, and unit-tested ML.

## Screenshots

| | |
|---|---|
| ![Overview](docs/screenshots/01-overview-dark.png) Overview (dark) | ![Overview light](docs/screenshots/09-overview-light.png) Overview (light, filtered to Europe) |
| ![Forecast](docs/screenshots/02b-forecast-backtest.png) Forecast with backtest | ![Pricing](docs/screenshots/03-pricing.png) Pricing simulator |
| ![Segments](docs/screenshots/04b-segment-profile.png) Segments + profile | ![Cohorts](docs/screenshots/05-cohorts.png) Cohort retention |
| ![Products](docs/screenshots/06-products.png) Products & stores | ![Product panel](docs/screenshots/06b-product-drawer.png) Product detail panel |
| ![Insights](docs/screenshots/07-insights.png) AI insights | ![Palette](docs/screenshots/08-command-palette.png) Command palette |
| ![Shared URL](docs/screenshots/10-forecast-light-shared-url.png) State restored from a shared URL | ![Tablet](docs/screenshots/11-tablet-light.png) Tablet layout |

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    W[Web Worker<br/>seeded generator<br/>src/lib/data/generate.ts] -- transferable typed arrays --> DS[(Columnar fact table<br/>order lines · sessions · promo · marketing)]
    DS --> Q[Query layer<br/>memoised filter index<br/>src/lib/data/query.ts]
    Q --> A[Analytics<br/>src/lib/analytics/*]
    ML[ML library<br/>Holt-Winters · OLS/elasticity<br/>k-means · RFM · metrics<br/>src/lib/ml/*] --> A
    A --> V[Views<br/>Overview · Forecast · Pricing<br/>Segments · Cohorts · Products · Insights]
    S[App state<br/>URL query params] <--> V
    V --> E[CSV export]
  end
  subgraph Production option
    WH[(Client warehouse<br/>Snowflake · BigQuery · Postgres)] --> P[Python pipeline<br/>ml/pipeline.py] --> T[(Result tables / parquet)]
    T -. replaces generator .-> DS
  end
```

```
src/
  lib/ml/          Holt-Winters, Nelder–Mead, OLS, elasticity, k-means(++), silhouette, RFM naming, metrics (+ vitest specs)
  lib/data/        catalog, seeded generator, columnar types, query layer (+ dataset/analytics tests)
  lib/analytics/   forecast, pricing, segments, cohorts, products, insights: view-model builders with caches
  components/      layout (sidebar, topbar, command palette), ui primitives, ECharts wrapper + theme
  views/           one file per view (lazy-loaded except Overview)
  state/           URL-synced app state, dataset provider (worker), theme, export registry
  workers/         data.worker.ts
ml/                Python reference pipeline + methodology README
```

**Stack:** Vite · React 19 · TypeScript (strict) · Tailwind CSS · Apache ECharts (tree-shaken core) · framer-motion · lucide-react · fonts bundled via @fontsource (no runtime CDN) · Vitest.

## Methodology (summary)

- **Forecast.** ETS(A,Ad,A) with seasonal periods 7 and 364. Initial states come from a regression (weekly dummies + 10 Fourier harmonics), and smoothing parameters minimise one-step SSE within the admissible region. Intervals use the closed-form class-1 variance. Accuracy is always reported against seasonal-naive.
- **Elasticity.** `ln Q = ε ln P + κ (ln P)² + λ promo + μ ln M + trend + Fourier + DOW + events`. A 3σ residual trim handles outliers, and curvature is shrunk toward N(−1, 0.5²). A constant elasticity puts the revenue maximum at the edge of the tested price range; κ lets it fall inside the range.
- **Segmentation.** log-RFM, z-scored, k-means++ with restarts, sampled silhouette, archetype naming by nearest centroid target.
- **Anomalies.** Weekday-adjusted rolling 28-day z-score, |z| ≥ 3.2, with calendar-event suppression and driver attribution.

On the demo data the 90-day revenue backtest gives **MAPE ≈ 11.5%** vs. ≈ 18% for seasonal-naive (RMSE skill ≈ +0.45). Recovered elasticities have the correct sign for all eight categories, and the true value falls inside the 95% CI for 5 of 8. The other three are biased by promo/seasonality confounding, and the Pricing view says so. Full detail, assumptions and limitations are in [`ml/README.md`](ml/README.md).

## Run locally

```bash
npm install
npm run dev          # http://localhost:5173
npm run build        # tsc -b && vite build
npx vitest run       # ML + data unit tests
npm run preview      # serve the production build on :5173
```

Requires Node 20+.

## Deploy

- **Vercel:** import the repo; `vercel.json` sets the Vite framework, build command, `dist` output, SPA rewrite and immutable asset caching.
- **Netlify:** `netlify.toml` provides the same (`npm run build` → `dist`, SPA redirect, cache headers).
- Any static host works: it is a static SPA with no backend.

## Connecting your data

The dashboard reads one columnar **order-lines** table plus optional daily **sessions** and **marketing** tables (`src/lib/data/types.ts`). Swapping the synthetic generator for real data is a loader change.

| Source | How it connects |
|---|---|
| **CSV / Excel exports** | Upload or drop files into object storage; a small loader maps columns (`order_id, order_date, customer_id, region, channel, store, sku, category, quantity, net_revenue, cogs, list_price`). Fastest path to a pilot. |
| **Shopify** | Orders + line items + products via the Admin GraphQL API (or Fivetran/Airbyte into a warehouse). Sessions come from Shopify analytics or GA4. Store/location maps to `store`, sales channel to `channel`. |
| **Postgres** | Read-only role → a dbt view `analytics.order_lines`. `ml/pipeline.py --source postgresql://… --table analytics.order_lines`. |
| **Snowflake / BigQuery** | Same view via the SQLAlchemy dialect; the pipeline runs on a nightly schedule (Airflow, Dagster or cron) and writes `aisleboard_*` result tables or parquet that the app fetches. |

Typical engagement: **week 1** data contract + loader, **week 2** model calibration on your history and backtest report, **week 3** custom views, alerts and handover.

---

All data in the demo is synthetic and generated deterministically (seed `20241201`). Product names, stores and figures are fictional.
