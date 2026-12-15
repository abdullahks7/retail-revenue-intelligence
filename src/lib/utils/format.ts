const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const int = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const usd2 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function money(v: number, opts: { compact?: boolean; cents?: boolean } = {}): string {
  if (!Number.isFinite(v)) return '—';
  if (opts.compact ?? Math.abs(v) >= 100_000) return `${v < 0 ? '-' : ''}$${compact.format(Math.abs(v))}`;
  return (opts.cents ? usd2 : usd0).format(v);
}

export function num(v: number, opts: { compact?: boolean; digits?: number } = {}): string {
  if (!Number.isFinite(v)) return '—';
  if (opts.compact ?? Math.abs(v) >= 100_000) return compact.format(v);
  if (opts.digits !== undefined) return v.toLocaleString('en-US', { minimumFractionDigits: opts.digits, maximumFractionDigits: opts.digits });
  return int.format(v);
}

export function pct(v: number, digits = 1): string {
  if (!Number.isFinite(v)) return '—';
  return `${(v * 100).toFixed(digits)}%`;
}

export function signedPct(v: number | null, digits = 1): string {
  if (v === null || !Number.isFinite(v)) return '—';
  const s = (v * 100).toFixed(digits);
  return `${v > 0 ? '+' : ''}${s}%`;
}

export function signedPp(v: number, digits = 1): string {
  if (!Number.isFinite(v)) return '—';
  return `${v > 0 ? '+' : ''}${(v * 100).toFixed(digits)} pp`;
}

export function signedMoney(v: number): string {
  return `${v > 0 ? '+' : v < 0 ? '-' : ''}${money(Math.abs(v))}`;
}
