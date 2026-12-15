import { Download, Globe2, Layers, Link2, Moon, RotateCcw, ShoppingBag, Sun } from 'lucide-react';
import { useState } from 'react';
import { DEFAULTS, useApp } from '../../state/app';
import { useDataset } from '../../state/dataset';
import { useExportCtx } from '../../state/export';
import { useTheme } from '../../state/theme';
import { useChartTheme } from '../charts/theme';
import { DateRange } from '../ui/DateRange';
import { MultiSelect } from '../ui/MultiSelect';
import { NAV } from './nav';

export function Topbar({ toast }: { toast: (msg: string) => void }) {
  const { state, set, reset } = useApp();
  const ds = useDataset();
  const { theme, toggle } = useTheme();
  const { exportNow } = useExportCtx();
  const ct = useChartTheme();
  const [copied, setCopied] = useState(false);
  const nav = NAV.find((n) => n.view === state.view)!;
  const dirty = state.regions.length + state.channels.length + state.categories.length > 0 || state.from !== DEFAULTS.from || state.to !== DEFAULTS.to;
  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      toast('Link copied — filters and view state are encoded in the URL');
      setTimeout(() => setCopied(false), 1600);
    } catch {
      toast('Copy the URL from the address bar to share this view');
    }
  };
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-bg/80 backdrop-blur-md">
      <div className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 md:px-6">
        <div className="mr-auto min-w-0">
          <h1 className="truncate text-[15px] font-semibold tracking-tight">{nav.label}</h1>
          <p className="hidden truncate text-[11.5px] text-muted sm:block">{nav.description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <DateRange start={ds.startDate} last={ds.nDays - 1} from={state.from} to={state.to} onChange={(from, to) => set({ from, to, page: 0, focusDay: null })} />
          <MultiSelect label="Region" icon={<Globe2 size={14} className="text-faint" aria-hidden />} options={ds.regions} value={state.regions} onChange={(regions) => set({ regions, page: 0 })} />
          <MultiSelect label="Channel" icon={<ShoppingBag size={14} className="text-faint" aria-hidden />} options={ds.channels} value={state.channels} onChange={(channels) => set({ channels, page: 0 })} />
          <MultiSelect label="Category" icon={<Layers size={14} className="text-faint" aria-hidden />} options={ds.categories.map((c) => c.name)} colors={ct.cat} value={state.categories} onChange={(categories) => set({ categories, page: 0 })} />
          {dirty && (
            <button className="btn px-2 text-muted" onClick={reset} title="Reset filters" aria-label="Reset filters">
              <RotateCcw size={14} />
            </button>
          )}
          <span className="mx-0.5 hidden h-5 w-px bg-line sm:block" />
          <button className="btn" onClick={share} aria-label="Copy shareable link">
            <Link2 size={14} className={copied ? 'text-accent' : 'text-faint'} />
            <span className="hidden xl:inline">{copied ? 'Copied' : 'Share'}</span>
          </button>
          <button
            className="btn"
            onClick={() => {
              if (exportNow()) toast('CSV exported for the current view');
            }}
            aria-label="Export current view to CSV"
          >
            <Download size={14} className="text-faint" />
            <span className="hidden xl:inline">Export</span>
          </button>
          <button className="btn w-8 justify-center px-0" onClick={toggle} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}>
            {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>
        </div>
      </div>
    </header>
  );
}
