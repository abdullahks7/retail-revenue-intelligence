import { useId } from 'react';

export function Logo({ compact = false }: { compact?: boolean }) {
  const gid = `lg-${useId().replace(/:/g, '')}`;
  return (
    <div className="flex items-center gap-2.5">
      <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden className="shrink-0">
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#34d399" />
            <stop offset="1" stopColor="#047857" />
          </linearGradient>
        </defs>
        <rect width="32" height="32" rx="8" fill={`url(#${gid})`} />
        <path d="M8 22V15M13 22V11M18 22V16.5M23 22V8.5" stroke="#ecfdf5" strokeWidth="3" strokeLinecap="round" />
      </svg>
      {!compact && (
        <div className="leading-none">
          <div className="text-[15px] font-semibold tracking-tight">Aisleboard</div>
          <div className="mt-1 text-[10.5px] font-medium text-faint">Revenue Intelligence</div>
        </div>
      )}
    </div>
  );
}
