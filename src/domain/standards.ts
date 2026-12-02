/* Kesish standarti: 1 dona kirgan yog‘ochdan qaysi mahsulotdan nechta chiqadi.
   Admin yoki arrachi bir marta yozadi, keyin "Arraladim" oynasida tanlanadi: necha dona yog‘och arralangani kiritiladi,
   chiqadigan mahsulot o‘zi hisoblanadi (haqiqatda chiqqanini qo‘lda o‘zgartirsa bo‘ladi).
   FORMULALAR:
   - Reja: mahsulot soni = standartdagi soni × arralangan yog‘och soni
   - Yog‘och hajmi (1 dona) = uzunlik × eni × qalinligi (mm³); chiqim = mahsulot hajmi ÷ yog‘och hajmi
   - Arrachi haqi (1 dona yog‘och uchun) = Σ mahsulot soni × mahsulotning arrachi haqi (odatda 1 metr × narx)
   - Hisobot: davrdagi standart bo‘yicha partiyalar — necha dona yog‘och kirdi, qaysi mahsulotdan nechta chiqdi,
     1 dona yog‘ochga haqiqatda nechtadan to‘g‘ri keldi (standart bilan solishtirish) */
import type { DB, Product, Standard } from '../data/types';
import { live, byId, productPiece, outputPay } from './calc';
import { pieceVol } from '../lib/num';

export const stdPiece = (s: Pick<Standard, 'l' | 'w' | 't'>) => (s.l && s.w && s.t ? pieceVol(s.t, s.w, s.l) : 0);

/** 1 dona yog‘ochdan chiqadigan mahsulot hajmi (mm³) */
export function stdOutVol(s: Pick<Standard, 'outs'>, products: Map<string, Product>): number {
  return s.outs.reduce((a, o) => { const p = products.get(o.productId); return a + (p ? o.n * productPiece(p) : 0); }, 0);
}
/** 1 dona yog‘och uchun arrachi haqi (so‘m) */
export function stdPay(s: Pick<Standard, 'outs'>, products: Map<string, Product>): number {
  return s.outs.reduce((a, o) => { const p = products.get(o.productId); return a + (p ? outputPay({ dona: o.n, vol: o.n * productPiece(p) }, p) : 0); }, 0);
}
/** Kiradigan yog‘och nomi: "6 m · 15×15 sm" */
export function stdInText(s: Pick<Standard, 'l' | 'w' | 't' | 'species'>): string {
  const sm = (mm: number) => String(Math.round(mm) / 10).replace('.', ',');
  const size = s.l && s.w && s.t ? `${String(s.l / 1000).replace('.', ',')} m · ${sm(s.w)}×${sm(s.t)} sm` : 'har qanday o‘lcham';
  return [s.species, size].filter(Boolean).join(', ');
}
/** Standart nomi bo‘sh bo‘lsa: "15×15 sm, 6 m → 6 Taxta" */
export function stdAutoName(s: Pick<Standard, 'l' | 'w' | 't' | 'species' | 'outs'>, products: Map<string, Product>): string {
  const outs = s.outs.filter((o) => o.n > 0).map((o) => `${o.n} ${(products.get(o.productId)?.name || '').split(' ')[0]}`).join(' + ');
  return `${stdInText({ ...s, species: '' })} → ${outs || '…'}`;
}
/** Yuk qatori standart o‘lchamiga mos keladimi (1 mm gacha farq) */
export const stdFits = (s: Pick<Standard, 'l' | 'w' | 't'>, r: { l?: number; w?: number; t?: number }) =>
  !!(s.l && r.l && Math.abs(s.l - r.l) <= 1 && Math.abs((s.w || 0) - (r.w || 0)) <= 1 && Math.abs((s.t || 0) - (r.t || 0)) <= 1);

export interface StdRow {
  std: Standard;
  batches: number;
  inCount: number;          // arralangan yog‘och, dona
  inVol: number;            // mm³
  outs: { productId: string; plan: number; fact: number; perPlan: number; perFact: number }[];
  outVol: number;           // chiqqan mahsulot, mm³
  yieldPct: number;         // chiqqan ÷ kirgan
}
/** Davrdagi standart bo‘yicha arralash hisoboti */
export function stdReport(db: DB, from: number, to: number): StdRow[] {
  const stds = byId(db.standards);
  const by = new Map<string, StdRow>();
  const outsByBatch = new Map<string, Map<string, { dona: number; vol: number }>>();
  for (const o of live(db.outputs)) {
    let m = outsByBatch.get(o.batchId); if (!m) { m = new Map(); outsByBatch.set(o.batchId, m); }
    const x = m.get(o.productId) || { dona: 0, vol: 0 }; x.dona += o.dona; x.vol += o.vol; m.set(o.productId, x);
  }
  for (const b of live(db.batches)) {
    if (!b.stdId || b.status !== 'done' || b.at < from || b.at > to) continue;   // ochiq partiya hisobni buzmasin
    const s = stds.get(b.stdId); if (!s) continue;
    let r = by.get(s.id);
    if (!r) { r = { std: s, batches: 0, inCount: 0, inVol: 0, outs: s.outs.map((o) => ({ productId: o.productId, plan: 0, fact: 0, perPlan: o.n, perFact: 0 })), outVol: 0, yieldPct: 0 }; by.set(s.id, r); }
    r.batches++; r.inCount += b.count; r.inVol += b.vol;
    for (const o of s.outs) r.outs.find((x) => x.productId === o.productId)!.plan += o.n * b.count;
    for (const [pid, x] of outsByBatch.get(b.id) || []) {
      let line = r.outs.find((y) => y.productId === pid);
      if (!line) { line = { productId: pid, plan: 0, fact: 0, perPlan: 0, perFact: 0 }; r.outs.push(line); }
      line.fact += x.dona; r.outVol += x.vol;
    }
  }
  const res = [...by.values()];
  for (const r of res) {
    for (const o of r.outs) o.perFact = r.inCount ? Math.round((o.fact / r.inCount) * 100) / 100 : 0;
    r.yieldPct = r.inVol ? r.outVol / r.inVol : 0;
  }
  return res.sort((a, b) => b.inCount - a.inCount);
}
