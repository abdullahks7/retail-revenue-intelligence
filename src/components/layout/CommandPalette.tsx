import { AnimatePresence, motion } from 'framer-motion';
import { CalendarDays, CornerDownLeft, Download, Link2, Moon, RotateCcw, Search, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../state/app';
import { useExportCtx } from '../../state/export';
import { useTheme } from '../../state/theme';
import { PRESETS } from '../ui/DateRange';
import { cx, Kbd } from '../ui/primitives';
import { NAV } from './nav';
import { useDataset } from '../../state/dataset';

interface Cmd {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: LucideIcon;
  run: () => void;
}

export function CommandPalette({ open, onClose, toast }: { open: boolean; onClose: () => void; toast: (m: string) => void }) {
  const { go, set, reset } = useApp();
  const { toggle } = useTheme();
  const { exportNow } = useExportCtx();
  const ds = useDataset();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const commands = useMemo<Cmd[]>(() => {
    const views: Cmd[] = NAV.map((n) => ({ id: `v-${n.view}`, group: 'Go to view', label: n.label, hint: n.key, icon: n.icon, run: () => go(n.view) }));
    const dates: Cmd[] = PRESETS.map((p) => ({
      id: `d-${p.label}`,
      group: 'Date range',
      label: p.label,
      icon: CalendarDays,
      run: () => {
        const [a, b] = p.range(ds.nDays - 1, ds.startDate);
        set({ from: Math.max(0, a), to: b, page: 0 });
      },
    }));
    const actions: Cmd[] = [
      { id: 'a-export', group: 'Actions', label: 'Export current view to CSV', icon: Download, run: () => exportNow() && toast('CSV exported for the current view') },
      {
        id: 'a-share',
        group: 'Actions',
        label: 'Copy shareable link',
        icon: Link2,
        run: () => {
          navigator.clipboard?.writeText(window.location.href).then(
            () => toast('Link copied'),
            () => toast('Copy the URL from the address bar'),
          );
        },
      },
      { id: 'a-theme', group: 'Actions', label: 'Toggle dark / light mode', icon: Moon, run: toggle },
      { id: 'a-reset', group: 'Actions', label: 'Reset all filters', icon: RotateCcw, run: reset },
    ];
    const cats: Cmd[] = ds.categories.map((c) => ({ id: `c-${c.id}`, group: 'Filter category', label: c.name, icon: Search, run: () => set({ categories: [c.id], page: 0 }) }));
    const products: Cmd[] = ds.products.map((p) => ({ id: `p-${p.id}`, group: 'Open product', label: `${p.name}`, hint: p.sku, icon: Search, run: () => go('products', { sku: p.id, tab: 'products' }) }));
    return [...views, ...actions, ...dates, ...cats, ...products];
  }, [ds, go, set, reset, toggle, exportNow, toast]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return commands.filter((c) => c.group !== 'Open product' && c.group !== 'Filter category');
    const terms = s.split(/\s+/);
    return commands.filter((c) => terms.every((t) => `${c.label} ${c.group} ${c.hint ?? ''}`.toLowerCase().includes(t))).slice(0, 40);
  }, [q, commands]);

  useEffect(() => {
    if (open) {
      setQ('');
      setSel(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);
  useEffect(() => setSel(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${sel}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  const run = (c: Cmd | undefined) => {
    if (!c) return;
    onClose();
    c.run();
  };

  let lastGroup = '';
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/45 px-4 pt-[12vh] backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={onClose}>
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-panel shadow-pop"
            initial={{ y: -8, scale: 0.98 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: -8, scale: 0.98 }}
            transition={{ duration: 0.14 }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 border-b border-line px-4">
              <Search size={16} className="text-faint" aria-hidden />
              <input
                ref={inputRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setSel((s) => Math.min(filtered.length - 1, s + 1));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setSel((s) => Math.max(0, s - 1));
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    run(filtered[sel]);
                  } else if (e.key === 'Escape') onClose();
                }}
                placeholder="Search views, actions, products…"
                aria-label="Search commands"
                className="h-12 flex-1 bg-transparent text-[14px] outline-none placeholder:text-faint"
              />
              <Kbd>esc</Kbd>
            </div>
            <div ref={listRef} className="max-h-[52vh] overflow-y-auto p-1.5" role="listbox" aria-label="Commands">
              {filtered.length === 0 && <p className="px-3 py-8 text-center text-sm text-muted">No matches for “{q}”</p>}
              {filtered.map((c, i) => {
                const header = c.group !== lastGroup;
                lastGroup = c.group;
                const Icon = c.icon;
                return (
                  <div key={c.id}>
                    {header && <div className="label px-2.5 pb-1 pt-2.5">{c.group}</div>}
                    <button
                      data-idx={i}
                      role="option"
                      aria-selected={i === sel}
                      onMouseMove={() => setSel(i)}
                      onClick={() => run(c)}
                      className={cx('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px]', i === sel ? 'bg-subtle text-fg' : 'text-muted')}
                    >
                      <Icon size={15} className={i === sel ? 'text-accent' : 'text-faint'} aria-hidden />
                      <span className="flex-1 truncate">{c.label}</span>
                      {c.hint && <span className="font-mono text-[11px] text-faint">{c.hint}</span>}
                      {i === sel && <CornerDownLeft size={13} className="text-faint" aria-hidden />}
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center gap-3 border-t border-line px-4 py-2 text-[11px] text-faint">
              <span className="flex items-center gap-1">
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd> navigate
              </span>
              <span className="flex items-center gap-1">
                <Kbd>↵</Kbd> select
              </span>
              <span className="ml-auto flex items-center gap-1">
                <Kbd>1</Kbd>–<Kbd>7</Kbd> jump to view
              </span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
