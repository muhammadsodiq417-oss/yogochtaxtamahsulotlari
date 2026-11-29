/* Sana va vaqt: hamma vaqt epoch ms da saqlanadi, qurilmaning mahalliy vaqtida ko‘rsatiladi */

export const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
export const WEEKDAYS = ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const pad2 = (n: number) => String(n).padStart(2, '0');
export const DAY = 86_400_000;

export function dayKey(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
export function monthKey(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}
export function startOfDay(t: number): number { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
export function endOfDay(t: number): number { return startOfDay(t) + DAY - 1 + (new Date(startOfDay(t) + DAY).getTimezoneOffset() - new Date(startOfDay(t)).getTimezoneOffset()) * 60000; }
export function startOfMonth(t: number): number { const d = new Date(t); d.setDate(1); d.setHours(0, 0, 0, 0); return d.getTime(); }
export function startOfNextMonth(t: number): number { const d = new Date(startOfMonth(t)); d.setMonth(d.getMonth() + 1); return d.getTime(); }
export function startOfWeek(t: number): number { const d = new Date(startOfDay(t)); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return d.getTime(); }
export function daysInMonth(t: number): number { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); }
export function parseDayKey(k: string): number { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d).getTime(); }

export const fmtTime = (t: number) => { const d = new Date(t); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
export const fmtDate = (t: number) => { const d = new Date(t); return `${d.getDate()}-${MONTHS[d.getMonth()]}`; };
export const fmtDateY = (t: number) => { const d = new Date(t); return `${d.getDate()}-${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
export const fmtDateNum = (t: number) => { const d = new Date(t); return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`; };
export const fmtDateTime = (t: number) => `${fmtDate(t)}, ${fmtTime(t)}`;
export const fmtWeekday = (t: number) => cap(WEEKDAYS[new Date(t).getDay()]);
export const fmtLong = (t: number) => `${fmtWeekday(t)}, ${fmtDate(t)}`;
export const fmtMonth = (t: number) => { const d = new Date(t); return `${cap(MONTHS[d.getMonth()])} ${d.getFullYear()}`; };

/** Nisbiy: bugun / kecha / sana */
export function fmtRel(t: number, now = Date.now()): string {
  const d0 = startOfDay(now);
  if (t >= d0) return `Bugun, ${fmtTime(t)}`;
  if (t >= d0 - DAY) return `Kecha, ${fmtTime(t)}`;
  return fmtDateTime(t);
}

/** <input type=datetime-local> qiymati */
export const toLocalInput = (t: number) => { const d = new Date(t); return `${dayKey(t)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
export const fromLocalInput = (s: string) => { const t = new Date(s).getTime(); return Number.isFinite(t) ? t : Date.now(); };
export const toDateInput = (t: number) => dayKey(t);
export const fromDateInput = (s: string) => s ? parseDayKey(s) : 0;

export function durationText(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `${m} daq`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} soat ${r} daq` : `${h} soat`;
}

export type RangeKey = 'today' | 'yesterday' | 'week' | 'month' | 'lastmonth' | 'custom';
export interface Range { from: number; to: number; key: RangeKey }
export function rangeOf(key: RangeKey, now = Date.now()): Range {
  const d0 = startOfDay(now);
  switch (key) {
    case 'today': return { key, from: d0, to: d0 + DAY - 1 };
    case 'yesterday': return { key, from: d0 - DAY, to: d0 - 1 };
    case 'week': return { key, from: startOfWeek(now), to: d0 + DAY - 1 };
    case 'month': return { key, from: startOfMonth(now), to: startOfNextMonth(now) - 1 };
    case 'lastmonth': { const s = startOfMonth(startOfMonth(now) - 1); return { key, from: s, to: startOfMonth(now) - 1 }; }
    default: return { key: 'custom', from: d0, to: d0 + DAY - 1 };
  }
}
export const RANGE_LABELS: Record<RangeKey, string> = { today: 'Bugun', yesterday: 'Kecha', week: 'Shu hafta', month: 'Shu oy', lastmonth: 'O‘tgan oy', custom: 'Tanlangan' };
export const inRange = (t: number, r: { from: number; to: number }) => t >= r.from && t <= r.to;
