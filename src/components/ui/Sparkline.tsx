import { useId } from 'react';

export function Sparkline({ data, width = 96, height = 28, color = 'rgb(var(--accent))', fill = true, className }: { data: ArrayLike<number>; width?: number; height?: number; color?: string; fill?: boolean; className?: string }) {
  const id = useId().replace(/:/g, '');
  const n = data.length;
  if (n < 2) return <svg width={width} height={height} className={className} aria-hidden />;
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < n; i++) {
    min = Math.min(min, data[i]);
    max = Math.max(max, data[i]);
  }
  const span = max - min || 1;
  const pad = 2;
  const pts: string[] = [];
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * (width - pad * 2) + pad;
    const y = height - pad - ((data[i] - min) / span) * (height - pad * 2);
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  const line = `M${pts.join('L')}`;
  const area = `${line}L${width - pad},${height}L${pad},${height}Z`;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={className} aria-hidden>
      {fill && (
        <>
          <defs>
            <linearGradient id={`g${id}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.28} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <path d={area} fill={`url(#g${id})`} />
        </>
      )}
      <path d={line} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
