import { Check, ChevronDown } from 'lucide-react';
import { Popover } from './Popover';
import { cx } from './primitives';

export function MultiSelect({ label, options, value, onChange, icon, colors }: { label: string; options: string[]; value: number[]; onChange: (v: number[]) => void; icon?: React.ReactNode; colors?: string[] }) {
  const summary = value.length === 0 ? 'All' : value.length === 1 ? options[value[0]] : `${value.length} selected`;
  const toggle = (i: number) => onChange(value.includes(i) ? value.filter((v) => v !== i) : [...value, i].sort((a, b) => a - b));
  return (
    <Popover
      label={`${label} filter`}
      trigger={(open) => (
        <button className={cx('btn max-w-[220px]', value.length > 0 && 'border-accent/40 bg-accent/[0.06]', open && 'bg-subtle')}>
          {icon}
          <span className="text-muted">{label}</span>
          <span className="truncate font-semibold">{summary}</span>
          <ChevronDown size={14} className="shrink-0 text-faint" aria-hidden />
        </button>
      )}
    >
      {(close) => (
        <div>
          <div role="listbox" aria-multiselectable="true" aria-label={label}>
            {options.map((o, i) => {
              const on = value.includes(i);
              return (
                <button key={o} role="option" aria-selected={on} onClick={() => toggle(i)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] hover:bg-subtle">
                  <span className={cx('grid h-4 w-4 shrink-0 place-items-center rounded border', on ? 'border-accent bg-accent text-accent-fg' : 'border-line')}>{on && <Check size={11} strokeWidth={3} />}</span>
                  {colors && <span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: colors[i] }} aria-hidden />}
                  <span className="truncate">{o}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-1 flex justify-between border-t border-line px-1 pt-1.5">
            <button className="rounded px-1.5 py-1 text-xs text-muted hover:text-fg" onClick={() => onChange([])}>
              Clear
            </button>
            <button className="rounded px-1.5 py-1 text-xs font-semibold text-accent" onClick={close}>
              Done
            </button>
          </div>
        </div>
      )}
    </Popover>
  );
}
