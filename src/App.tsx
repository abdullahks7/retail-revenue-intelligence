import { AnimatePresence, motion } from 'framer-motion';
import { Database, X } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { CommandPalette } from './components/layout/CommandPalette';
import { NAV } from './components/layout/nav';
import { Sidebar } from './components/layout/Sidebar';
import { Topbar } from './components/layout/Topbar';
import { Skeleton } from './components/ui/primitives';
import { AppStateProvider, useApp } from './state/app';
import { DataProvider, useData } from './state/dataset';
import { ExportProvider } from './state/export';
import { ThemeProvider } from './state/theme';
import { OverviewView } from './views/OverviewView';

const ForecastView = lazy(() => import('./views/ForecastView'));
const PricingView = lazy(() => import('./views/PricingView'));
const SegmentsView = lazy(() => import('./views/SegmentsView'));
const CohortsView = lazy(() => import('./views/CohortsView'));
const ProductsView = lazy(() => import('./views/ProductsView'));
const InsightsView = lazy(() => import('./views/InsightsView'));

export function App() {
  return (
    <ThemeProvider>
      <AppStateProvider>
        <DataProvider>
          <ExportProvider>
            <Shell />
          </ExportProvider>
        </DataProvider>
      </AppStateProvider>
    </ThemeProvider>
  );
}

export function ViewSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="card p-4">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="mt-3 h-6 w-28" />
            <Skeleton className="mt-3 h-7 w-full" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="card p-4 xl:col-span-2">
          <Skeleton className="h-3 w-40" />
          <Skeleton className="mt-4 h-72 w-full" />
        </div>
        <div className="card p-4">
          <Skeleton className="h-3 w-32" />
          <Skeleton className="mt-4 h-72 w-full" />
        </div>
      </div>
    </div>
  );
}

function Banner() {
  const [open, setOpen] = useState(() => {
    try {
      return sessionStorage.getItem('ab-banner') !== '0';
    } catch {
      return true;
    }
  });
  if (!open) return null;
  return (
    <div className="mb-4 flex items-start gap-3 rounded-xl border border-accent/20 bg-accent/[0.06] px-4 py-2.5 text-[12.5px]">
      <Database size={15} className="mt-0.5 shrink-0 text-accent" aria-hidden />
      <p className="flex-1 text-muted">
        <span className="font-semibold text-fg">Live demo on synthetic data.</span> Two years of seeded, realistic retail transactions generated in your browser. Every model runs client-side on the
        same data — connect your own Shopify, warehouse (Snowflake / BigQuery / Postgres) or CSV exports and the identical views light up.
      </p>
      <button
        onClick={() => {
          setOpen(false);
          try {
            sessionStorage.setItem('ab-banner', '0');
          } catch {
            /* ignore */
          }
        }}
        className="rounded p-0.5 text-faint hover:text-fg"
        aria-label="Dismiss demo notice"
      >
        <X size={14} />
      </button>
    </div>
  );
}

function Shell() {
  const { ds, error } = useData();
  const { state, go } = useApp();
  const [palette, setPalette] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const toast = useCallback((m: string) => {
    setToastMsg(m);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToastMsg(null), 2600);
  }, []);
  const mainRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((p) => !p);
        return;
      }
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const n = NAV.find((x) => x.key === e.key);
      if (n && ds) go(n.view);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, ds]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
    document.title = `${NAV.find((n) => n.view === state.view)?.label ?? 'Overview'} · Aisleboard`;
  }, [state.view]);

  const views = {
    overview: OverviewView,
    forecast: ForecastView,
    pricing: PricingView,
    segments: SegmentsView,
    cohorts: CohortsView,
    products: ProductsView,
    insights: InsightsView,
  } as const;
  const ViewComp = views[state.view];

  return (
    <div className="flex min-h-screen">
      {ds ? <Sidebar onOpenPalette={() => setPalette(true)} /> : <div className="w-[60px] shrink-0 border-r border-line bg-panel/60 lg:w-[232px]" />}
      <div className="flex min-w-0 flex-1 flex-col" ref={mainRef}>
        {ds ? (
          <Topbar toast={toast} />
        ) : (
          <div className="flex h-14 items-center gap-2 border-b border-line px-6">
            <Skeleton className="h-4 w-40" />
            <div className="flex-1" />
            <Skeleton className="h-8 w-64" />
          </div>
        )}
        <main className="flex-1 px-4 py-5 md:px-6">
          <Banner />
          {error && <div className="card p-6 text-sm text-neg">Failed to generate data: {error}</div>}
          {!ds && !error && <ViewSkeleton />}
          {ds && (
            <AnimatePresence mode="wait">
              <motion.div key={state.view} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18, ease: 'easeOut' }}>
                <Suspense fallback={<ViewSkeleton />}>
                  <ViewComp />
                </Suspense>
              </motion.div>
            </AnimatePresence>
          )}
          <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4 text-[11px] text-faint">
            <span>Aisleboard Revenue Intelligence · demo build · all figures are synthetic</span>
            <span>Holt-Winters · log-log elasticity · RFM k-means — computed in-browser</span>
          </footer>
        </main>
      </div>
      {ds && <CommandPalette open={palette} onClose={() => setPalette(false)} toast={toast} />}
      <AnimatePresence>
        {toastMsg && (
          <motion.div
            role="status"
            className="fixed bottom-5 left-1/2 z-[70] -translate-x-1/2 rounded-xl border border-line bg-panel px-4 py-2.5 text-[13px] font-medium shadow-pop"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
          >
            {toastMsg}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
