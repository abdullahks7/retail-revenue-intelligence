import { motion } from 'framer-motion';
import { Database, Search } from 'lucide-react';
import { useApp } from '../../state/app';
import { useData } from '../../state/dataset';
import { cx, Kbd } from '../ui/primitives';
import { Logo } from './Logo';
import { NAV } from './nav';

export function Sidebar({ onOpenPalette }: { onOpenPalette: () => void }) {
  const { state, go } = useApp();
  const { ds } = useData();
  return (
    <aside className="sticky top-0 z-30 flex h-screen w-[60px] shrink-0 flex-col border-r border-line bg-panel/60 backdrop-blur lg:w-[232px]">
      <div className="flex h-14 items-center px-4">
        <span className="lg:hidden">
          <Logo compact />
        </span>
        <span className="hidden lg:block">
          <Logo />
        </span>
      </div>
      <div className="px-2.5 pb-2">
        <button onClick={onOpenPalette} className="flex h-8 w-full items-center gap-2 rounded-lg border border-line bg-subtle px-2 text-[12px] text-faint transition hover:text-muted" aria-label="Open command palette">
          <Search size={14} aria-hidden />
          <span className="hidden flex-1 text-left lg:inline">Jump to…</span>
          <span className="hidden gap-0.5 lg:flex">
            <Kbd>⌘</Kbd>
            <Kbd>K</Kbd>
          </span>
        </button>
      </div>
      <nav className="flex-1 space-y-0.5 px-2.5 py-1" aria-label="Main">
        <div className="label hidden px-2 pb-1.5 pt-2 lg:block">Analytics</div>
        {NAV.map((n) => {
          const active = state.view === n.view;
          const Icon = n.icon;
          return (
            <button
              key={n.view}
              onClick={() => go(n.view)}
              aria-current={active ? 'page' : undefined}
              title={n.label}
              className={cx('group relative flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors', active ? 'text-fg' : 'text-muted hover:bg-subtle hover:text-fg')}
            >
              {active && <motion.span layoutId="nav-active" className="absolute inset-0 rounded-lg border border-line bg-subtle" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
              <Icon size={16} className={cx('relative shrink-0', active ? 'text-accent' : 'text-faint group-hover:text-muted')} aria-hidden />
              <span className="relative hidden flex-1 truncate text-left lg:inline">{n.label}</span>
              <span className="relative hidden opacity-0 transition-opacity group-hover:opacity-100 lg:inline">
                <Kbd>{n.key}</Kbd>
              </span>
            </button>
          );
        })}
      </nav>
      <div className="m-2.5 hidden rounded-xl border border-line bg-subtle/70 p-3 lg:block">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-fg">
          <Database size={12} className="text-accent" aria-hidden /> Demo dataset
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-muted">
          {ds ? `${(ds.lines.n / 1000).toFixed(0)}k order lines · ${ds.products.length} SKUs · ${(ds.customers.n / 1000).toFixed(1)}k customers` : 'Generating…'}. Synthetic, seeded data — your warehouse, Shopify or CSV exports plug in here.
        </p>
      </div>
    </aside>
  );
}
