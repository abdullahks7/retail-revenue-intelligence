import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Dataset } from '../lib/data/types';
import { DEFAULT_SEED, generateDataset } from '../lib/data/generate';

interface DataState {
  ds: Dataset | null;
  error: string | null;
  loadMs: number;
}

const Ctx = createContext<DataState>({ ds: null, error: null, loadMs: 0 });

let memo: Promise<Dataset> | null = null;

/** Generate once per page load — in a Web Worker when available. */
function loadDataset(): Promise<Dataset> {
  if (memo) return memo;
  memo = new Promise<Dataset>((resolve, reject) => {
    if (typeof Worker === 'undefined') {
      resolve(generateDataset(DEFAULT_SEED));
      return;
    }
    try {
      const w = new Worker(new URL('../workers/data.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<Dataset>) => {
        resolve(e.data);
        w.terminate();
      };
      w.onerror = () => {
        w.terminate();
        // Fallback: generate on the main thread.
        try {
          resolve(generateDataset(DEFAULT_SEED));
        } catch (err) {
          reject(err);
        }
      };
      w.postMessage({ seed: DEFAULT_SEED });
    } catch {
      resolve(generateDataset(DEFAULT_SEED));
    }
  });
  return memo;
}

export function DataProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DataState>({ ds: null, error: null, loadMs: 0 });
  useEffect(() => {
    const t0 = performance.now();
    let alive = true;
    loadDataset()
      .then((ds) => alive && setState({ ds, error: null, loadMs: Math.round(performance.now() - t0) }))
      .catch((e: unknown) => alive && setState({ ds: null, error: String(e), loadMs: 0 }));
    return () => {
      alive = false;
    };
  }, []);
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}

export function useData() {
  return useContext(Ctx);
}

/** Use inside views rendered only once data is ready. */
export function useDataset(): Dataset {
  const { ds } = useContext(Ctx);
  if (!ds) throw new Error('Dataset not ready');
  return ds;
}
