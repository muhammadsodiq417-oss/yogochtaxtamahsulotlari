import { computed, effect } from '@preact/signals';
import { db } from '../data/store';
import { session } from '../data/auth';
import { byId, currentRate, live } from '../domain/calc';
import type { Settings } from '../data/types';
import { fmtAmt, fmtUSD, fmtUZS, convert, type Cur } from '../lib/num';
import { setRawName } from '../lib/words';

export const settings = computed<Settings>(() => db.value.settings.find((s) => s.id === 'main') || ({ id: 'main', brandName: 'Torets', species: ['Qarag‘ay'], expenseCats: ['Boshqa'], lockMinutes: 10, defaultCur: 'UZS' } as any));
// Xom ashyo nomi (yog‘och, g‘o‘la, brus…) butun ilovada sozlamadan olinadi
effect(() => setRawName(settings.value.rawName));
export const DEFAULT_CATS = ['Yog‘och mahsulotlari', 'Qurilish mollari', 'Mahkamlagichlar', 'Bo‘yoq va kimyo', 'Tom yopish', 'Asboblar'];
/** Mahsulot kategoriyalari (Sozlamalardan; bo‘sh bo‘lsa standart ro‘yxat) */
export const categories = computed<string[]>(() => (settings.value.categories?.length ? settings.value.categories : DEFAULT_CATS));
export const rate = computed(() => currentRate(db.value));
export const maps = computed(() => ({
  clients: byId(db.value.clients), suppliers: byId(db.value.suppliers), products: byId(db.value.products), machines: byId(db.value.machines),
  employees: byId(db.value.employees), loads: byId(db.value.loads), batches: byId(db.value.batches), users: byId(db.value.users), sales: byId(db.value.sales)
}));
export const activeProducts = computed(() => live(db.value.products).filter((p) => p.active));
export const activeMachines = computed(() => live(db.value.machines).filter((m) => m.active));
export const activeEmployees = computed(() => live(db.value.employees).filter((e) => e.active));
export const me = () => session.value;

/** Ikki valyutadagi qoldiqni ko‘rsatish: "1 200 000 so‘m + $350" */
export function fmtBal(b: { UZS: number; USD: number }, zero = '0 so‘m'): string {
  const parts: string[] = [];
  if (b.UZS) parts.push(fmtUZS(b.UZS));
  if (b.USD) parts.push(fmtUSD(b.USD));
  return parts.length ? parts.join(' + ') : zero;
}
/** Summani asosiy valyutada va (kurs bo‘lsa) ikkinchisida ko‘rsatish */
export function dual(cur: Cur, amt: number, r = rate.value): string {
  if (!r) return fmtAmt(cur, amt);
  const other: Cur = cur === 'UZS' ? 'USD' : 'UZS';
  return `${fmtAmt(cur, amt)} (${fmtAmt(other, convert(amt, cur, other, r))})`;
}
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]?.toUpperCase()).join('') || '?';
