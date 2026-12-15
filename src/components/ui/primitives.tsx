import { type ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, Info, Minus, Inbox } from 'lucide-react';

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

export function Card({ children, className, title, subtitle, actions, bodyClass }: { children: ReactNode; className?: string; title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; bodyClass?: string }) {
  return (
    <section className={cx('card', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-2 px-4 pt-3.5">
          <div className="min-w-0">
            {title && <h2 className="text-[13px] font-semibold tracking-tight text-fg">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
        </header>
      )}
      <div className={cx('p-4', title ? 'pt-3' : undefined, bodyClass)}>{children}</div>
    </section>
  );
}

export function Delta({ value, invert = false, suffix, format }: { value: number | null; invert?: boolean; suffix?: string; format?: (v: number) => string }) {
  if (value === null || !Number.isFinite(value)) return <span className="text-xs text-faint">—</span>;
  const flat = Math.abs(value) < 0.0005;
  const good = invert ? value < 0 : value > 0;
  const Icon = flat ? Minus : value > 0 ? ArrowUpRight : ArrowDownRight;
  const txt = format ? format(value) : `${value > 0 ? '+' : ''}${(value * 100).toFixed(1)}%`;
  return (
    <span className={cx('tnum inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-semibold', flat ? 'bg-subtle text-muted' : good ? 'bg-pos/10 text-pos' : 'bg-neg/10 text-neg')}>
      <Icon size={12} strokeWidth={2.5} aria-hidden />
      {txt}
      {suffix && <span className="font-normal opacity-80">{suffix}</span>}
    </span>
  );
}

export function Badge({ children, tone = 'neutral', className }: { children: ReactNode; tone?: 'neutral' | 'accent' | 'pos' | 'neg' | 'warn'; className?: string }) {
  const tones = {
    neutral: 'bg-subtle text-muted border-line',
    accent: 'bg-accent/10 text-accent border-accent/20',
    pos: 'bg-pos/10 text-pos border-pos/20',
    neg: 'bg-neg/10 text-neg border-neg/20',
    warn: 'bg-warn/10 text-warn border-warn/25',
  };
  return <span className={cx('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium', tones[tone], className)}>{children}</span>;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-line bg-subtle px-1 font-mono text-[10px] font-medium text-muted">{children}</kbd>;
}

export function Segmented<T extends string | number>({ value, options, onChange, size = 'sm', ariaLabel }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; size?: 'sm' | 'xs'; ariaLabel: string }) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="inline-flex rounded-lg border border-line bg-subtle p-0.5">
      {options.map((o) => (
        <button
          key={String(o.value)}
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cx(
            'rounded-md font-medium transition-colors',
            size === 'sm' ? 'h-7 px-2.5 text-[12px]' : 'h-6 px-2 text-[11px]',
            o.value === value ? 'bg-panel text-fg shadow-card' : 'text-muted hover:text-fg',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="inline-flex cursor-pointer select-none items-center gap-2 text-[12px] font-medium text-muted">
      <button
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={cx('relative h-5 w-9 rounded-full border transition-colors', checked ? 'border-accent bg-accent' : 'border-line bg-subtle')}
      >
        <span className={cx('absolute top-0.5 h-3.5 w-3.5 rounded-full bg-white shadow transition-all', checked ? 'left-[18px]' : 'left-0.5')} />
      </button>
      {label}
    </label>
  );
}

export function Slider({ label, value, min, max, step = 1, onChange, format, hint }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format: (v: number) => string; hint?: string }) {
  const pctPos = ((value - min) / (max - min)) * 100;
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between">
        <label className="text-[12px] font-medium text-muted">{label}</label>
        <span className="tnum text-[13px] font-semibold text-fg">{format(value)}</span>
      </div>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1.5 w-full cursor-pointer appearance-auto"
        style={{ background: `linear-gradient(90deg, rgb(var(--accent)) ${pctPos}%, rgb(var(--line)) ${pctPos}%)`, borderRadius: 999 }}
      />
      {hint && <p className="mt-1 text-[11px] text-faint">{hint}</p>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div className={cx('relative overflow-hidden rounded-lg bg-subtle', className)}>
      <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-fg/[0.04] to-transparent" />
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
      <div className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-subtle text-faint">
        <Inbox size={18} aria-hidden />
      </div>
      <p className="text-sm font-semibold text-fg">{title}</p>
      {body && <p className="max-w-sm text-xs text-muted">{body}</p>}
      {action}
    </div>
  );
}

export function InfoTip({ text }: { text: string }) {
  return (
    <span className="group relative inline-flex align-middle">
      <Info size={13} className="text-faint" aria-label={text} tabIndex={0} role="note" />
      <span className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-1.5 w-60 -translate-x-1/2 rounded-lg border border-line bg-panel p-2 text-[11px] font-normal normal-case leading-relaxed tracking-normal text-muted opacity-0 shadow-pop transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        {text}
      </span>
    </span>
  );
}

export function Stat({ label, value, sub, tone }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: 'pos' | 'neg' | 'warn' }) {
  return (
    <div className="min-w-0">
      <div className="label truncate">{label}</div>
      <div className={cx('tnum mt-1 text-lg font-semibold tracking-tight', tone === 'pos' ? 'text-pos' : tone === 'neg' ? 'text-neg' : tone === 'warn' ? 'text-warn' : 'text-fg')}>{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-muted">{sub}</div>}
    </div>
  );
}
