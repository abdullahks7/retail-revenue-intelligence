import { AlertOctagon, AlertTriangle, Info, TrendingUp } from 'lucide-react';
import type { Severity } from '../../lib/analytics/insights';
import { cx } from './primitives';

const MAP = {
  critical: { Icon: AlertOctagon, cls: 'bg-neg/10 text-neg', label: 'Critical' },
  warning: { Icon: AlertTriangle, cls: 'bg-warn/10 text-warn', label: 'Warning' },
  positive: { Icon: TrendingUp, cls: 'bg-pos/10 text-pos', label: 'Positive' },
  info: { Icon: Info, cls: 'bg-subtle text-muted', label: 'Info' },
} as const;

export function SeverityIcon({ severity, size = 'sm' }: { severity: Severity; size?: 'sm' | 'md' }) {
  const { Icon, cls, label } = MAP[severity];
  return (
    <span className={cx('grid shrink-0 place-items-center rounded-lg', cls, size === 'sm' ? 'h-7 w-7' : 'h-9 w-9')} title={label}>
      <Icon size={size === 'sm' ? 14 : 17} aria-label={label} />
    </span>
  );
}

export const severityLabel = (s: Severity) => MAP[s].label;
