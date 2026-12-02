/* O‘lchov birliklari va og‘irlik.
   Yog‘och mahsuloti (arradan chiqadi): miqdor — dona, hajm va metr o‘lchamidan hisoblanadi.
   Tovar (qurilish mollari: sement, mix, fanera…): miqdor o‘z birligida, kasr bilan.
   ASOSIY MIQDOR (bazada "dona" maydonida saqlanadi):
     - yog‘och mahsulotida — dona (butun son);
     - tovarda — birlikning 1/1000 ulushi (butun son): 2,5 kg → 2500, 3 qop → 3000.
   Shunda kasr xatosi bo‘lmaydi va ombor, tannarx, audit bir xil formulada ishlaydi. */
import { fmtInt, fmtScaled, mulDivRound } from './num';

export type GoodsUnit = 'dona' | 'kg' | 'tonna' | 'litr' | 'metr' | 'm2' | 'm3' | 'qop' | 'list' | 'pachka' | 'rulon' | 'quti' | 'banka' | 'komplekt' | 'juft' | 'boshqa';

/** id, ko‘rinishi, kasr xonasi (0 — faqat butun son) */
export const GOODS_UNITS: { id: GoodsUnit; label: string; dec: number }[] = [
  { id: 'dona', label: 'dona', dec: 0 },
  { id: 'kg', label: 'kg', dec: 3 },
  { id: 'tonna', label: 'tonna', dec: 3 },
  { id: 'litr', label: 'litr', dec: 2 },
  { id: 'metr', label: 'metr', dec: 2 },
  { id: 'm2', label: 'm²', dec: 2 },
  { id: 'm3', label: 'm³', dec: 3 },
  { id: 'qop', label: 'qop', dec: 0 },
  { id: 'list', label: 'list', dec: 0 },
  { id: 'pachka', label: 'pachka', dec: 0 },
  { id: 'rulon', label: 'rulon', dec: 0 },
  { id: 'quti', label: 'quti', dec: 0 },
  { id: 'banka', label: 'banka', dec: 0 },
  { id: 'komplekt', label: 'komplekt', dec: 0 },
  { id: 'juft', label: 'juft', dec: 0 },
];
const U = new Map(GOODS_UNITS.map((u) => [u.id, u]));
export const Q = 1000; // tovar: 1 birlik = 1000 asosiy

/** 'boshqa' — admin qo‘lda kiritgan birlik: nomi ulabel, kasr xonasi udec (Sozlamalardagi ro‘yxatdan tanlanadi) */
interface P { kind?: 'wood' | 'goods'; gunit?: GoodsUnit; gram?: number; ulabel?: string; udec?: number }
export const isGoods = (p?: P | null) => p?.kind === 'goods';
/** Birlik nomi: "kg", "qop", qo‘lda kiritilgan ("bog‘"), yog‘ochda "dona" */
export const unitOf = (p?: P | null) => (!isGoods(p) ? 'dona' : p!.gunit === 'boshqa' ? (p!.ulabel || 'birlik') : U.get(p!.gunit || 'dona')?.label || 'dona');
/** Kiritishda nechta kasr xonasi */
export const decOf = (p?: P | null) => (!isGoods(p) ? 0 : p!.gunit === 'boshqa' ? Math.min(3, Math.max(0, p!.udec ?? 0)) : U.get(p!.gunit || 'dona')?.dec ?? 0);
/** Mahsulot nomi belgisi bilan: "Sement M400 · 50 kg" */
export const fullName = (p?: { name: string; spec?: string } | null) => (p ? (p.spec ? `${p.name} · ${p.spec}` : p.name) : '');

/** Asosiy miqdor → matn: "2,5 kg", "3 qop", "40 dona" */
export function fmtQ(p: P | undefined | null, base: number, unit = true): string {
  if (!isGoods(p)) return fmtInt(base) + (unit ? ' dona' : '');
  return fmtScaled(base, 3, Math.max(decOf(p), 3), true) + (unit ? ' ' + unitOf(p) : '');
}

/** 1 birlik og‘irligi (gramm): kg va tonna o‘zidan ma’lum */
export function gramPerUnit(p: P | undefined | null): number {
  if (!p) return 0;
  if (isGoods(p) && p.gunit === 'kg') return 1000;
  if (isGoods(p) && p.gunit === 'tonna') return 1_000_000;
  return p.gram || 0;
}
/** Miqdorning og‘irligi, gramm */
export function weightOf(p: P | undefined | null, base: number): number {
  const g = gramPerUnit(p);
  if (!g) return 0;
  return isGoods(p) ? mulDivRound(g, base, Q) : g * base;
}
/** Og‘irlik: "1 250 kg", "12,5 kg", "3,2 t" */
export function fmtKg(grams: number): string {
  if (Math.abs(grams) >= 10_000_000) return fmtScaled(Math.round(grams / 1000), 3, 2, true) + ' t';
  return fmtScaled(grams, 3, 1, true) + ' kg';
}
