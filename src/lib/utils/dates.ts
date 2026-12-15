const MS = 86_400_000;

export function parseISO(s: string): number {
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function toISO(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function dayToISO(start: string, day: number): string {
  return toISO(parseISO(start) + day * MS);
}

export function isoToDay(start: string, iso: string): number {
  return Math.round((parseISO(iso) - parseISO(start)) / MS);
}

export function dayToDate(start: string, day: number): Date {
  return new Date(parseISO(start) + day * MS);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function fmtDay(start: string, day: number, withYear = true): string {
  const d = dayToDate(start, day);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}${withYear ? `, ${d.getUTCFullYear()}` : ''}`;
}

export function fmtDayShort(start: string, day: number): string {
  const d = dayToDate(start, day);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function fmtMonth(start: string, day: number): string {
  const d = dayToDate(start, day);
  return `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`;
}

export function dowName(start: string, day: number): string {
  return DOW[dayToDate(start, day).getUTCDay()];
}

/** Month index since year 0 (y*12+m) for cohort bucketing. */
export function monthKey(start: string, day: number): number {
  const d = dayToDate(start, day);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
}

export function monthKeyLabel(key: number): string {
  return `${MONTHS[key % 12]} ${String(Math.floor(key / 12)).slice(2)}`;
}
