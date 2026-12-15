import { CalendarDays, ChevronDown } from 'lucide-react';
import { Popover } from './Popover';
import { cx } from './primitives';
import { dayToISO, fmtDay, isoToDay, parseISO } from '../../lib/utils/dates';

export interface Preset {
  label: string;
  range: (last: number, start: string) => [number, number];
}

const startOf = (start: string, last: number, kind: 'quarter' | 'year' | 'month') => {
  const d = new Date(parseISO(dayToISO(start, last)));
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const iso = kind === 'year' ? `${y}-01-01` : kind === 'quarter' ? `${y}-${String(m - (m % 3) + 1).padStart(2, '0')}-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return Math.max(0, isoToDay(start, iso));
};

export const PRESETS: Preset[] = [
  { label: 'Last 7 days', range: (l) => [l - 6, l] },
  { label: 'Last 30 days', range: (l) => [l - 29, l] },
  { label: 'Last 90 days', range: (l) => [l - 89, l] },
  { label: 'Month to date', range: (l, s) => [startOf(s, l, 'month'), l] },
  { label: 'Quarter to date', range: (l, s) => [startOf(s, l, 'quarter'), l] },
  { label: 'Year to date', range: (l, s) => [startOf(s, l, 'year'), l] },
  { label: 'Last 12 months', range: (l) => [l - 364, l] },
  { label: 'All time', range: () => [0, 729] },
];

export function DateRange({ start, last, from, to, onChange }: { start: string; last: number; from: number; to: number; onChange: (from: number, to: number) => void }) {
  const active = PRESETS.find((p) => {
    const [a, b] = p.range(last, start);
    return Math.max(0, a) === from && b === to;
  });
  const days = to - from + 1;
  return (
    <Popover
      label="Date range"
      width={300}
      trigger={(open) => (
        <button className={cx('btn', open && 'bg-subtle')}>
          <CalendarDays size={14} className="text-faint" aria-hidden />
          <span className="font-semibold">{active ? active.label : `${fmtDay(start, from, false)} – ${fmtDay(start, to)}`}</span>
          <span className="hidden text-faint xl:inline">· {days}d</span>
          <ChevronDown size={14} className="text-faint" aria-hidden />
        </button>
      )}
    >
      {(close) => (
        <div>
          <div className="grid grid-cols-2 gap-1">
            {PRESETS.map((p) => {
              const [a, b] = p.range(last, start);
              const on = active?.label === p.label;
              return (
                <button
                  key={p.label}
                  onClick={() => {
                    onChange(Math.max(0, a), b);
                    close();
                  }}
                  className={cx('rounded-lg px-2 py-1.5 text-left text-[12px]', on ? 'bg-accent/10 font-semibold text-accent' : 'hover:bg-subtle')}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          <div className="mt-2 border-t border-line px-1 pt-2">
            <div className="label mb-1.5">Custom range</div>
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                aria-label="Start date"
                className="input w-full px-1.5 text-xs"
                min={dayToISO(start, 0)}
                max={dayToISO(start, to)}
                value={dayToISO(start, from)}
                onChange={(e) => e.target.value && onChange(Math.max(0, Math.min(to, isoToDay(start, e.target.value))), to)}
              />
              <span className="text-faint">–</span>
              <input
                type="date"
                aria-label="End date"
                className="input w-full px-1.5 text-xs"
                min={dayToISO(start, from)}
                max={dayToISO(start, last)}
                value={dayToISO(start, to)}
                onChange={(e) => e.target.value && onChange(from, Math.min(last, Math.max(from, isoToDay(start, e.target.value))))}
              />
            </div>
            <p className="mt-2 text-[11px] text-faint">Deltas compare against the preceding {days}-day period.</p>
          </div>
        </div>
      )}
    </Popover>
  );
}
