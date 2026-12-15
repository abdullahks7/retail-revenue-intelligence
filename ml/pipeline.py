"""
Aisleboard reference pipeline — Python mirror of the in-browser models.

Stages
------
1. load      : read an order-lines table (CSV / parquet / SQL) into a tidy frame
2. forecast  : Holt-Winters (additive, damped trend, weekly seasonality) per series,
               plus a 52-week Fourier regressor for yearly seasonality, with
               rolling-origin backtests vs. a seasonal-naive benchmark
3. elasticity: per-category log-log demand regression with event controls,
               robust trimming and empirical-Bayes shrinkage of curvature
4. segments  : RFM features -> standardise -> k-means++ (k = 2..8) with
               elbow + silhouette diagnostics and archetype naming
5. write     : persist tidy result tables the dashboard reads

Usage
-----
    python pipeline.py --source data/order_lines.csv --out output/
    python pipeline.py --source "postgresql://user@host/db" --table analytics.order_lines --out output/

Expected order-line columns (rename in COLUMN_MAP if your schema differs):
    order_id, order_date, customer_id (nullable), region, channel, store,
    sku, category, quantity, net_revenue, cogs, list_price
"""
from __future__ import annotations

import argparse
import json
import logging
from dataclasses import dataclass, asdict
from pathlib import Path

import numpy as np
import pandas as pd

log = logging.getLogger("aisleboard")

COLUMN_MAP: dict[str, str] = {
    # "your_column": "canonical_column",
}

REQUIRED = ["order_id", "order_date", "customer_id", "region", "channel", "sku", "category", "quantity", "net_revenue", "cogs", "list_price"]


# --------------------------------------------------------------------------- #
# 1. Load
# --------------------------------------------------------------------------- #
def load_lines(source: str, table: str | None = None) -> pd.DataFrame:
    """Load order lines from CSV, parquet or any SQLAlchemy URL."""
    if source.endswith(".csv"):
        df = pd.read_csv(source, parse_dates=["order_date"])
    elif source.endswith(".parquet"):
        df = pd.read_parquet(source)
    else:
        from sqlalchemy import create_engine  # imported lazily: optional dependency

        if not table:
            raise ValueError("--table is required for SQL sources")
        engine = create_engine(source)
        df = pd.read_sql(f"select * from {table}", engine, parse_dates=["order_date"])
    df = df.rename(columns=COLUMN_MAP)
    missing = [c for c in REQUIRED if c not in df.columns]
    if missing:
        raise ValueError(f"Missing columns: {missing}")
    df["order_date"] = pd.to_datetime(df["order_date"]).dt.normalize()
    df["price_index"] = (df["net_revenue"] / df["quantity"]) / df["list_price"]
    log.info("Loaded %s lines, %s orders, %s → %s", len(df), df["order_id"].nunique(), df["order_date"].min().date(), df["order_date"].max().date())
    return df


def daily_series(df: pd.DataFrame, metric: str = "net_revenue", by: str | None = None) -> pd.DataFrame:
    """Gap-filled daily totals (zeros on days without sales)."""
    keys = ["order_date"] + ([by] if by else [])
    s = df.groupby(keys)[metric].sum()
    if by:
        s = s.unstack(by)
    full = pd.date_range(df["order_date"].min(), df["order_date"].max(), freq="D")
    return s.reindex(full).fillna(0.0).to_frame(metric) if not by else s.reindex(full).fillna(0.0)


# --------------------------------------------------------------------------- #
# 2. Forecast
# --------------------------------------------------------------------------- #
@dataclass
class BacktestScore:
    horizon: int
    mape: float
    rmse: float
    wape: float
    naive_mape: float
    naive_rmse: float
    coverage_80: float
    coverage_95: float

    @property
    def skill(self) -> float:
        return 1 - self.rmse / self.naive_rmse if self.naive_rmse else float("nan")


def _yearly_fourier(index: pd.DatetimeIndex, period: float = 364.0, k: int = 10, origin: pd.Timestamp | None = None) -> pd.DataFrame:
    t = (index - (origin or index[0])).days.values.astype(float)
    cols = {}
    for i in range(1, k + 1):
        cols[f"s{i}"] = np.sin(2 * np.pi * i * t / period)
        cols[f"c{i}"] = np.cos(2 * np.pi * i * t / period)
    return pd.DataFrame(cols, index=index)


def fit_forecast(y: pd.Series, horizon: int):
    """
    Holt-Winters with weekly seasonality on the series after removing a smooth
    52-week Fourier component (statsmodels' ExponentialSmoothing supports one
    seasonal period; the dashboard's TypeScript version uses Taylor's
    double-seasonal recursion instead — results are comparable).

    Returns (mean, lower80, upper80, lower95, upper95) as pd.Series.
    """
    from statsmodels.tsa.holtwinters import ExponentialSmoothing
    import statsmodels.api as sm

    origin = y.index[0]
    if len(y) >= 364 + 30:
        X = sm.add_constant(_yearly_fourier(y.index, origin=origin))
        yearly_fit = sm.OLS(y.values, X).fit()
        yearly = pd.Series(X.drop(columns="const").values @ yearly_fit.params.drop("const").values, index=y.index)
    else:
        yearly_fit, yearly = None, pd.Series(0.0, index=y.index)

    model = ExponentialSmoothing(y - yearly, trend="add", damped_trend=True, seasonal="add", seasonal_periods=7, initialization_method="estimated")
    res = model.fit(optimized=True)
    future = pd.date_range(y.index[-1] + pd.Timedelta(days=1), periods=horizon, freq="D")
    fut_yearly = pd.Series(0.0, index=future)
    if yearly_fit is not None:
        Xf = _yearly_fourier(future, origin=origin)
        fut_yearly = pd.Series(Xf.values @ yearly_fit.params.drop("const").values, index=future)

    mean = res.forecast(horizon) + fut_yearly.values
    # Analytical ETS(A,Ad,A) variance: sigma^2 * (1 + sum_{j<h} c_j^2)
    p = res.params
    alpha, beta, gamma, phi = p["smoothing_level"], p.get("smoothing_trend", 0.0), p.get("smoothing_seasonal", 0.0), p.get("damping_trend", 1.0)
    sigma = float(np.sqrt(np.mean(res.resid[7:] ** 2)))
    var = []
    cum, phisum = 0.0, 0.0
    for h in range(1, horizon + 1):
        var.append(sigma**2 * (1 + cum))
        phisum += phi**h
        c = alpha + alpha * beta * phisum + (gamma if h % 7 == 0 else 0.0)
        cum += c * c
    sd = np.sqrt(var)
    clip = lambda s: s.clip(lower=0)
    return (
        clip(pd.Series(mean.values, index=future)),
        clip(pd.Series(mean.values - 1.2816 * sd, index=future)),
        clip(pd.Series(mean.values + 1.2816 * sd, index=future)),
        clip(pd.Series(mean.values - 1.96 * sd, index=future)),
        clip(pd.Series(mean.values + 1.96 * sd, index=future)),
    )


def backtest(y: pd.Series, horizon: int, origins: int = 3) -> list[BacktestScore]:
    """Rolling-origin evaluation: refit at several cut-offs, score each holdout."""
    scores = []
    for o in range(origins, 0, -1):
        cut = len(y) - o * horizon
        train, test = y.iloc[:cut], y.iloc[cut : cut + horizon]
        mean, l80, u80, l95, u95 = fit_forecast(train, horizon)
        naive = np.tile(train.iloc[-7:].values, horizon // 7 + 1)[:horizon]
        a, f = test.values, mean.values[: len(test)]
        nz = a != 0
        scores.append(
            BacktestScore(
                horizon=horizon,
                mape=float(np.mean(np.abs((a[nz] - f[nz]) / a[nz])) * 100),
                rmse=float(np.sqrt(np.mean((a - f) ** 2))),
                wape=float(np.sum(np.abs(a - f)) / np.sum(np.abs(a)) * 100),
                naive_mape=float(np.mean(np.abs((a[nz] - naive[nz]) / a[nz])) * 100),
                naive_rmse=float(np.sqrt(np.mean((a - naive) ** 2))),
                coverage_80=float(np.mean((a >= l80.values) & (a <= u80.values))),
                coverage_95=float(np.mean((a >= l95.values) & (a <= u95.values))),
            )
        )
    return scores


# --------------------------------------------------------------------------- #
# 3. Elasticity
# --------------------------------------------------------------------------- #
CURVATURE_PRIOR = (-1.0, 0.5)  # mean, sd — shrinkage target for the (ln P)^2 term


def event_controls(index: pd.DatetimeIndex) -> pd.DataFrame:
    """Retail-calendar dummies so promos that coincide with peaks are not mistaken for price effects."""
    d = pd.DataFrame(index=index)
    thanksgiving = {y: pd.Timestamp(year=y, month=11, day=1) + pd.offsets.WeekOfMonth(week=3, weekday=3) for y in index.year.unique()}
    bf = index.map(lambda x: abs((x - (thanksgiving[x.year] + pd.Timedelta(days=1))).days) <= 3 and x >= thanksgiving[x.year])
    d["bfcm"] = np.asarray(bf, dtype=int)
    d["dec_peak"] = ((index.month == 12) & (index.day <= 23)).astype(int)
    d["xmas_week"] = (((index.month == 12) & (index.day >= 24)) | ((index.month == 1) & (index.day == 1))).astype(int)
    d["jan_lull"] = ((index.month == 1) & (index.day > 1) & (index.day <= 25)).astype(int)
    d["valentines"] = ((index.month == 2) & (index.day <= 14)).astype(int)
    d["back_to_school"] = (index.month == 8).astype(int)
    return d.loc[:, d.sum() > 0]


def estimate_elasticity(df: pd.DataFrame, category: str, marketing: pd.Series | None = None, promo_flag: pd.Series | None = None) -> dict:
    """
    ln Q_t = a + e ln P_t + k (ln P_t)^2 + l promo_t + m ln M_t + trend + Fourier + DOW + events + u_t
    Two-pass OLS: drop |standardised residual| > 3 and refit (robust trimming).
    """
    import statsmodels.api as sm

    c = df[df["category"] == category]
    g = c.groupby("order_date").apply(lambda x: pd.Series({"units": x["quantity"].sum(), "p": np.average(x["price_index"], weights=x["quantity"])}), include_groups=False)
    g = g[(g["units"] > 0) & (g["p"] > 0)]
    X = pd.DataFrame(index=g.index)
    X["lnP"] = np.log(g["p"])
    X["lnP2"] = X["lnP"] ** 2
    X["promo"] = (promo_flag.reindex(g.index).fillna(0) if promo_flag is not None else (g["p"] < 0.97).astype(int)).values
    if marketing is not None:
        X["lnM"] = np.log(marketing.reindex(g.index).ffill().bfill())
    t = (g.index - g.index[0]).days.values
    X["trend"] = t / 365.0
    for i in (1, 2, 3):
        X[f"sin{i}"] = np.sin(2 * np.pi * i * t / 365.25)
        X[f"cos{i}"] = np.cos(2 * np.pi * i * t / 365.25)
    X = X.join(pd.get_dummies(g.index.dayofweek, prefix="dow", drop_first=True).set_index(g.index).astype(int))
    X = X.join(event_controls(g.index))
    X = sm.add_constant(X)
    y = np.log(g["units"])

    fit = sm.OLS(y, X).fit()
    keep = np.abs(fit.resid / np.sqrt(fit.scale)) <= 3
    trimmed = int((~keep).sum())
    if trimmed:
        fit = sm.OLS(y[keep], X[keep]).fit()

    k_hat, k_se = fit.params["lnP2"], fit.bse["lnP2"]
    w_data, w_prior = 1 / k_se**2, 1 / CURVATURE_PRIOR[1] ** 2
    curvature = min(-0.2, (w_data * k_hat + w_prior * CURVATURE_PRIOR[0]) / (w_data + w_prior))
    ci = fit.conf_int().loc["lnP"].tolist()
    return {
        "category": category,
        "elasticity": float(fit.params["lnP"]),
        "elasticity_ci95": [float(ci[0]), float(ci[1])],
        "curvature_raw": float(k_hat),
        "curvature": float(curvature),
        "promo_lift": float(np.exp(fit.params["promo"]) - 1),
        "marketing_elasticity": float(fit.params.get("lnM", np.nan)),
        "r2": float(fit.rsquared),
        "n": int(fit.nobs),
        "trimmed": trimmed,
    }


def price_curve(model: dict, units: float, price: float, unit_cost: float, grid=np.arange(-40, 41)) -> pd.DataFrame:
    """Projected units / revenue / gross profit across list-price changes."""
    lr = np.log1p(grid / 100)
    q = units * np.exp(model["elasticity"] * lr + model["curvature"] * lr**2)
    p = price * (1 + grid / 100)
    return pd.DataFrame({"price_change_pct": grid, "units": q, "revenue": q * p, "gross_profit": q * (p - unit_cost)})


# --------------------------------------------------------------------------- #
# 4. Segmentation
# --------------------------------------------------------------------------- #
ARCHETYPES = {
    "Champions": (1.0, 1.5, 1.5),
    "Loyal Customers": (0.4, 0.9, 0.8),
    "Potential Loyalists": (0.8, 0.1, 0.1),
    "New Customers": (1.2, -0.9, -0.6),
    "Need Attention": (0.0, 0.0, 0.0),
    "At Risk": (-0.8, 0.7, 0.7),
    "Can't Lose Them": (-1.3, 1.5, 1.5),
    "Hibernating": (-0.7, -0.6, -0.5),
    "Lost": (-1.5, -1.0, -1.0),
}


def rfm_table(df: pd.DataFrame, as_of: pd.Timestamp | None = None) -> pd.DataFrame:
    known = df.dropna(subset=["customer_id"])
    as_of = as_of or known["order_date"].max()
    g = known.groupby("customer_id").agg(last=("order_date", "max"), frequency=("order_id", "nunique"), monetary=("net_revenue", "sum"))
    g["recency"] = (as_of - g["last"]).dt.days
    return g[["recency", "frequency", "monetary"]]


def name_clusters(z_centroids: np.ndarray) -> list[str]:
    """Greedy unique assignment of centroids (recency-goodness, F, M z-scores) to archetypes."""
    names = list(ARCHETYPES)
    targets = np.array(list(ARCHETYPES.values()))
    d = ((z_centroids[:, None, :] - targets[None, :, :]) ** 2).sum(-1)
    out: list[str | None] = [None] * len(z_centroids)
    used: set[int] = set()
    for flat in np.argsort(d, axis=None):
        c, a = divmod(int(flat), len(names))
        if out[c] is None and a not in used:
            out[c] = names[a]
            used.add(a)
    return [n or "Need Attention" for n in out]


def segment(rfm: pd.DataFrame, k: int | None = None, seed: int = 42) -> tuple[pd.DataFrame, pd.DataFrame]:
    from sklearn.cluster import KMeans
    from sklearn.metrics import silhouette_score
    from sklearn.preprocessing import StandardScaler

    X = StandardScaler().fit_transform(np.log1p(rfm[["recency", "frequency", "monetary"]].values))
    diag = []
    for kk in range(2, 9):
        km = KMeans(n_clusters=kk, init="k-means++", n_init=4, random_state=seed).fit(X)
        sample = np.random.default_rng(seed).choice(len(X), size=min(2000, len(X)), replace=False)
        diag.append({"k": kk, "inertia": km.inertia_, "silhouette": silhouette_score(X[sample], km.labels_[sample])})
    diag_df = pd.DataFrame(diag)
    k = k or int(diag_df.loc[diag_df["silhouette"].idxmax(), "k"])
    km = KMeans(n_clusters=k, init="k-means++", n_init=4, random_state=seed).fit(X)
    z = km.cluster_centers_.copy()
    z[:, 0] *= -1  # recency: lower is better
    names = name_clusters(z)
    out = rfm.copy()
    out["cluster"] = km.labels_
    out["segment"] = [names[c] for c in km.labels_]
    log.info("Segmentation k=%s: %s", k, out["segment"].value_counts().to_dict())
    return out, diag_df


# --------------------------------------------------------------------------- #
# 5. Orchestration
# --------------------------------------------------------------------------- #
def run(source: str, out_dir: str, table: str | None = None, horizon: int = 30) -> None:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    df = load_lines(source, table)

    y = daily_series(df)["net_revenue"]
    mean, l80, u80, l95, u95 = fit_forecast(y, horizon)
    pd.DataFrame({"forecast": mean, "lower_80": l80, "upper_80": u80, "lower_95": l95, "upper_95": u95}).to_csv(out / "forecast_revenue.csv", index_label="date")
    scores = backtest(y, horizon)
    (out / "forecast_backtest.json").write_text(json.dumps([{**asdict(s), "skill": s.skill} for s in scores], indent=2))

    elasticities = [estimate_elasticity(df, c) for c in sorted(df["category"].unique())]
    (out / "elasticity.json").write_text(json.dumps(elasticities, indent=2))

    seg, diag = segment(rfm_table(df))
    seg.to_csv(out / "customer_segments.csv")
    diag.to_csv(out / "segment_diagnostics.csv", index=False)
    log.info("Wrote outputs to %s", out.resolve())


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--source", required=True, help="CSV / parquet path or SQLAlchemy URL")
    ap.add_argument("--table", help="Table name when --source is a database URL")
    ap.add_argument("--out", default="output", help="Output directory")
    ap.add_argument("--horizon", type=int, default=30)
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    run(args.source, args.out, args.table, args.horizon)


if __name__ == "__main__":
    main()
