# Reference ML pipeline (Python)

`pipeline.py` mirrors, in pandas / statsmodels / scikit-learn, the three models the dashboard runs
in the browser (`src/lib/ml/*.ts`). It is what a production deployment would schedule nightly against
the client's warehouse, writing tidy tables the dashboard reads instead of the synthetic generator.

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python pipeline.py --source data/order_lines.csv --out output/
# or straight from a warehouse
python pipeline.py --source "postgresql://analyst@db.internal/retail" --table analytics.order_lines --out output/
```

Outputs: `forecast_revenue.csv`, `forecast_backtest.json`, `elasticity.json`,
`customer_segments.csv`, `segment_diagnostics.csv`.

## Input contract

One row per order line: `order_id, order_date, customer_id (nullable for guests), region, channel,
store, sku, category, quantity, net_revenue, cogs, list_price`. Map differently named columns in
`COLUMN_MAP`. Visits/sessions (for conversion) and marketing spend are optional daily tables.

## Methods

### 1. Demand forecasting — Holt-Winters
* **Model:** additive-error, damped additive trend, additive seasonality (ETS(A,Ad,A)).
* **Seasonality:** daily retail data has two cycles. The browser implements Taylor's (2003)
  *double-seasonal* Holt-Winters with periods 7 and 364. statsmodels supports one seasonal period, so the
  Python mirror removes a 10-harmonic 52-week Fourier component by OLS and fits weekly Holt-Winters on
  the remainder. 364 days (52 weeks) rather than 365 keeps weekdays, and with them moving holidays like
  Black Friday, aligned year over year.
* **Estimation:** smoothing parameters minimise one-step-ahead SSE (Nelder–Mead in TS, L-BFGS in
  statsmodels) under admissibility constraints (0<α<1, 0≤β≤α, γ<1−α, 0.8≤φ≤0.98).
* **Prediction intervals:** analytical ETS class-1 variance
  `Var(h) = σ²(1 + Σ_{j<h} c_j²)`, `c_j = α + β(φ+…+φʲ) + γ·1[j mod m = 0]`, at 80% and 95%.
* **Validation:** rolling-origin backtests report MAPE (zero actuals excluded), RMSE, WAPE (preferred for
  intermittent SKU demand), empirical interval coverage, and *skill* = 1 − RMSE/RMSE_seasonal-naive.
  A model that cannot beat "same day last week" is not shipped.

### 2. Price elasticity — log-log demand regression
`ln Q_t = a + ε ln P_t + κ (ln P_t)² + λ promo_t + μ ln M_t + τ t + Fourier(yearly) + DOW + events + u_t`
* `P_t` is a units-weighted **price index** (paid ÷ list price), so ε is the own-price elasticity at the
  reference price and κ lets elasticity steepen as price rises (`∂lnQ/∂lnP = ε + 2κ lnP`). That gives the
  revenue curve a genuine interior maximum instead of the corner solution a constant-elasticity model implies.
* **Controls:** trend, 3 yearly harmonics, day-of-week dummies and retail-event dummies (BFCM, December
  peak, Christmas week, January lull, Valentine's, back-to-school). Without them, promos that coincide with
  seasonal peaks inflate |ε|.
* **Robustness:** two-pass OLS that drops |standardised residual| > 3 (outages, pricing glitches) and refits.
* **Shrinkage:** κ is weakly identified from ~±20% price variation, so it is shrunk toward a prior
  N(−1, 0.5²) with precision weighting (empirical Bayes) and capped at −0.2.
* **What-if:** units = baseline · exp(ε·ln r + κ·ln² r + λ·min(1, depth/20) + μ·ln(1+Δspend)), with
  r = (1+Δprice)(1−promo depth). Revenue, gross profit and contribution after marketing follow.
* **Honesty check:** on the synthetic data the generator's true elasticities are known; the dashboard
  shows estimate vs. ground truth and flags categories where the truth falls outside the 95% CI.

### 3. Customer segmentation — RFM + k-means
* Features: `log1p(recency_days)`, `log1p(orders)`, `log1p(revenue)` per identified customer, z-scored.
* k-means with k-means++ seeding and multiple restarts. k = 2…8 diagnostics: inertia (elbow) and mean
  silhouette (sampled to keep it O(n)).
* **Automatic naming:** each centroid's (−recency, frequency, monetary) z-scores are matched to RFM
  archetypes (Champions, Loyal, Potential Loyalists, New, Need Attention, At Risk, Can't Lose Them,
  Hibernating, Lost) by greedy unique nearest-target assignment; each archetype carries recommended actions.

### 4. Cohorts and anomalies (dashboard-side)
* Monthly acquisition cohorts; retained in month *n* = any order that month.
* Anomalies: weekday-adjusted daily revenue, rolling 28-day z-score, |z| ≥ 3.2, with known retail-calendar
  days marked as explained. Drivers are attributed by region × channel and category gaps against the same
  weekday's 4-week average.

## Assumptions and limitations
* Elasticities are observational. Promotions are not randomised, so residual confounding remains. In an
  engagement, prices would be validated with holdout markets or A/B price tests before rollout.
* Cross-price effects (cannibalisation) are not modelled; category-level models assume independence.
* Holt-Winters is univariate. Promotions and price changes in the forecast horizon are not used as
  regressors. A gradient-boosted or dynamic-regression model is the natural next step once promo calendars
  are available.
* Daily retail demand is fat-tailed around BFCM, so intervals under-cover on short holdouts that include
  peak days. The dashboard reports coverage instead of hiding it.

## Running against a client warehouse
1. Create a read-only service account and a view `analytics.order_lines` matching the input contract
   (dbt model recommended; Shopify → Fivetran/Airbyte → Snowflake/BigQuery/Postgres all work).
2. Schedule `pipeline.py` (Airflow / Dagster / GitHub Actions cron) after the nightly load.
3. Write outputs to `analytics.aisleboard_*` tables (or parquet in object storage).
4. The dashboard's data layer (`src/lib/data/query.ts`) reads the same columnar shape the synthetic
   generator produces, so only the loader changes.
