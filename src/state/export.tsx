import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';

export type CsvRow = Record<string, string | number | null | undefined>;
export interface ExportSpec {
  filename: string;
  rows: () => CsvRow[];
}

interface Ctx {
  register: (spec: ExportSpec | null) => void;
  exportNow: () => boolean;
}

const ExportCtx = createContext<Ctx>({ register: () => {}, exportNow: () => false });

export function toCSV(rows: CsvRow[]): string {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    if (v === null || v === undefined) return '';
    const s = typeof v === 'number' ? (Number.isFinite(v) ? String(Math.round(v * 10000) / 10000) : '') : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
}

export function downloadCSV(filename: string, rows: CsvRow[]) {
  const blob = new Blob([toCSV(rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ExportProvider({ children }: { children: ReactNode }) {
  const spec = useRef<ExportSpec | null>(null);
  const register = useCallback((s: ExportSpec | null) => {
    spec.current = s;
  }, []);
  const exportNow = useCallback(() => {
    if (!spec.current) return false;
    downloadCSV(spec.current.filename, spec.current.rows());
    return true;
  }, []);
  const v = useMemo(() => ({ register, exportNow }), [register, exportNow]);
  return <ExportCtx.Provider value={v}>{children}</ExportCtx.Provider>;
}

export const useExportCtx = () => useContext(ExportCtx);

/** Views call this to declare what "Export CSV" downloads. */
export function useExport(filename: string, rows: () => CsvRow[]) {
  const { register } = useExportCtx();
  const ref = useRef(rows);
  ref.current = rows;
  useEffect(() => {
    register({ filename, rows: () => ref.current() });
    return () => register(null);
  }, [filename, register]);
}
