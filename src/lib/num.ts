/* Aniq hisob-kitob: hamma qiymat butun sonda saqlanadi, kasr xatosi bo‘lmaydi.
   Pul:   UZS — so‘m (butun), USD — sent (butun)
   Hajm:  mm³ (1 m³ = 1 000 000 000 mm³)
   Uzunlik: mm
   Kurs:  1 $ uchun so‘m × 100 (12 790,50 so‘m → 1279050) */

export type Cur = 'UZS' | 'USD';
export interface Money { cur: Cur; amt: number }

export const M3 = 1_000_000_000;

const NBSP = ' ';

/** a*b/d ni BigInt orqali hisoblab, yarimdan yuqorisini yaxlitlaydi (manfiyda ham simmetrik). */
export function mulDivRound(a: number, b: number, d: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b) || !d) return 0;
  const A = BigInt(Math.round(a)), B = BigInt(Math.round(b)), D = BigInt(Math.round(d));
  let n = A * B;
  const neg = (n < 0n) !== (D < 0n);
  if (n < 0n) n = -n;
  const dd = D < 0n ? -D : D;
  const q = (n * 2n + dd) / (2n * dd);
  const r = Number(q);
  return neg ? -r : r;
}

/** "12 790,5" | "12790.5" | "1,25" → butun son (10^scale ga ko‘paytirilgan). Noto‘g‘ri bo‘lsa null. */
export function parseDec(input: string | number | null | undefined, scale: number): number | null {
  if (input === null || input === undefined) return null;
  let s = String(input).trim().replace(/[\s  ']/g, '');
  if (!s) return null;
  let neg = false;
  if (s[0] === '-' || s[0] === '−') { neg = true; s = s.slice(1); }
  s = s.replace(',', '.');
  if (!/^\d*(\.\d*)?$/.test(s) || s === '.' ) return null;
  const [ip = '', fp0 = ''] = s.split('.');
  let fp = fp0;
  let roundUp = false;
  if (fp.length > scale) { roundUp = Number(fp[scale]) >= 5; fp = fp.slice(0, scale); }
  fp = fp.padEnd(scale, '0');
  let big = BigInt((ip || '0') + fp);
  if (roundUp) big += 1n;
  const n = Number(big);
  if (!Number.isSafeInteger(n)) return null;
  return neg ? -n : n;
}

/** Butun sonni minglik bo‘shliq bilan: 12 790 */
export function fmtInt(n: number): string {
  const neg = n < 0;
  const s = String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  return (neg ? '−' : '') + s;
}

/** Butun (10^scale) sonni kasr ko‘rinishida: scaled=129, scale=2 → "1,29" */
export function fmtScaled(n: number, scale: number, keep = scale, trim = false): string {
  const neg = n < 0;
  let v = Math.abs(Math.round(n));
  // keep < scale bo‘lsa, yaxlitlab qisqartiramiz
  if (keep < scale) v = mulDivRound(v, 1, 10 ** (scale - keep));
  const sc = Math.min(keep, scale);
  const base = 10 ** sc;
  const ip = Math.floor(v / base);
  let fp = sc > 0 ? String(v % base).padStart(sc, '0') : '';
  if (trim) fp = fp.replace(/0+$/, '');
  return (neg ? '−' : '') + fmtInt(ip) + (fp ? ',' + fp : '');
}

export const fmtUZS = (s: number) => fmtInt(s) + NBSP + 'so‘m';
export function fmtUSD(cents: number): string {
  const neg = cents < 0;
  return (neg ? '−' : '') + '$' + fmtScaled(Math.abs(cents), 2);
}
export const fmtMoney = (m: Money | null | undefined) => !m ? '' : m.cur === 'USD' ? fmtUSD(m.amt) : fmtUZS(m.amt);
export const fmtAmt = (cur: Cur, amt: number) => cur === 'USD' ? fmtUSD(amt) : fmtUZS(amt);

/** Hajm: mm³ → "4,86 m³" */
export function fmtVol(mm3: number, dec = 2, unit = true): string {
  return fmtScaled(mulDivRound(mm3, 1, 10 ** (9 - dec)), dec) + (unit ? NBSP + 'm³' : '');
}
/** Uzunlik: mm → metr "1 296 m" yoki "2,5 m" */
export function fmtLen(mm: number, unit = true): string {
  return fmtScaled(mm, 3, 2, true) + (unit ? NBSP + 'm' : '');
}
export const fmtDona = (n: number) => fmtInt(n) + NBSP + 'dona';
export const fmtRate = (rate100: number) => fmtScaled(rate100, 2, 2, true);

/** Pulni boshqa valyutaga o‘tkazish. rate100 — 1$ = so‘m ×100 */
export function convert(amt: number, from: Cur, to: Cur, rate100: number): number {
  if (from === to) return amt;
  if (!rate100 || rate100 <= 0) return 0;
  if (from === 'USD') return mulDivRound(amt, rate100, 10_000); // sent → so‘m
  return mulDivRound(amt, 10_000, rate100); // so‘m → sent
}
export const toUZS = (m: Money, rate100: number) => convert(m.amt, m.cur, 'UZS', rate100);

/** Narx (1 m³ uchun) × hajm (mm³) */
export const priceByVol = (pricePerM3: number, volMm3: number) => mulDivRound(pricePerM3, volMm3, M3);
/** Narx (1 m uchun) × uzunlik (mm) */
export const priceByLen = (pricePerM: number, lenMm: number) => mulDivRound(pricePerM, lenMm, 1000);

/** Bitta dona hajmi (mm³) — qalinlik × eni × uzunligi (mm) */
export const pieceVol = (t: number, w: number, l: number) => Math.round(t) * Math.round(w) * Math.round(l);

/** Pul kiritish maydoni uchun: valyutaga mos masshtab */
export const curScale = (cur: Cur) => (cur === 'USD' ? 2 : 0);
export const parseMoney = (s: string, cur: Cur) => parseDec(s, curScale(cur));
export const moneyInput = (amt: number, cur: Cur) => cur === 'USD' ? fmtScaled(amt, 2, 2, true) : fmtInt(amt);

/** Raqamlar yig‘indisi (xavfsiz) */
export const sum = (arr: number[]) => arr.reduce((a, b) => a + (b || 0), 0);

export function pct(part: number, whole: number, dec = 1): string {
  if (!whole) return '0';
  return fmtScaled(mulDivRound(part, 100 * 10 ** dec, whole), dec);
}
