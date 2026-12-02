/* Moliya: tannarx (o‘rtacha tortilgan), foyda, kassa va bank qoldig‘i, ombor qiymati.
   FORMULALAR (hammasi so‘mda, butun son, yarimdan yuqorisi yaxlitlanadi):
   - Partiya tannarxi = yuk narxi(1 m³) × partiya hajmi, yuk kursi bo‘yicha so‘mga
   - Tovar (qurilish mollari) tannarxi = kirim narxi × miqdor, kirim kursi bo‘yicha so‘mga
   - Chiqim tannarxi = partiya tannarxi × chiqim hajmi / partiyadan chiqqan jami hajm (qoldiq oxirgisiga)
   - Tannarx partiyalari (domain/lots.ts): tannarx 0,5% dan ko‘p o‘zgarsa yangi partiya; partiya ichida o‘rtacha, sarf eskisidan (FIFO)
   - Tushum = sotuvlar (chegirmadan keyin) − qaytarishlar
   - Yalpi foyda = tushum − sotilgan mahsulot tannarxi
   - Sof foyda = yalpi foyda − harajatlar − hisoblangan ish haqi − soliq
   - Soliq = tushum × soliq foizi */
import type { DB, PayMethod, Till } from '../data/types';
import { convert, mulDivRound, priceByVol, type Cur } from '../lib/num';
import { live, payroll, byId, currentRate, type Bal } from './calc';
import { lotState } from './lots';

export const isCash = (m: PayMethod | string) => m === 'naqd';
const toUZS = (amt: number, cur: Cur, rate100: number, fallback: number) => convert(amt, cur, 'UZS', rate100 || fallback);

import { batchCosts, outputCosts } from './lots';
export { batchCosts, outputCosts };

/** saleItemCost: "sotuvId|mahsulotId" → [tannarx so‘m, asosiy miqdor] (savdo tahlili uchun) */
export interface Cogs { saleCogs: Map<string, number>; returnCogs: Map<string, number>; prodValue: Map<string, number>; prodQty: Map<string, number>; saleItemCost: Map<string, [number, number]> }
/** Sotilgan mahsulot tannarxi: tannarx partiyalari bo‘yicha (domain/lots.ts) — bitta partiya ichida o‘rtacha, partiyalar FIFO */
export function cogs(db: DB, until = Infinity): Cogs {
  const s = lotState(db, until);
  return { saleCogs: s.saleCogs, returnCogs: s.returnCogs, prodValue: s.prodValue, prodQty: s.prodQty, saleItemCost: s.saleItemCost };
}

/* ---------- Kassa (naqd) va bank qoldig‘i ---------- */
export interface Tills { cash: Bal; bank: Bal }
export function tills(db: DB, until = Infinity): Tills {
  const st = db.settings.find((s) => s.id === 'main');
  // Boshlang‘ich qoldiq faqat o‘zi kiritilgan sanadan boshlab amal qiladi (yopilgan kunlarni o‘zgartirmaydi)
  const o = st?.open && until >= (st.open.at || 0) ? st.open : undefined;
  const t: Tills = { cash: { UZS: o?.cashUZS || 0, USD: o?.cashUSD || 0 }, bank: { UZS: o?.bankUZS || 0, USD: o?.bankUSD || 0 } };
  const mv = (m: string, cur: Cur, amt: number) => { (isCash(m) ? t.cash : t.bank)[cur] += amt; };
  for (const s of live(db.sales)) if (s.at <= until) for (const p of s.pays) mv(p.method, s.cur, p.amt);
  for (const p of live(db.clientPays)) if (p.at <= until) mv(p.method, p.cur, p.amt);
  for (const r of live(db.returns)) if (r.at <= until && r.refund) mv(r.refundMethod || 'naqd', r.cur, -r.refund);
  for (const l of live(db.loads)) if (l.at <= until && l.paid) mv(l.payMethod || 'naqd', l.cur, -l.paid);
  for (const r of live(db.receipts)) if (r.at <= until && r.paid) mv(r.payMethod || 'naqd', r.cur, -r.paid);
  for (const p of live(db.supplierPays)) if (p.at <= until) mv(p.method, p.cur, -p.amt);
  for (const e of live(db.expenses)) if (e.at <= until) mv(e.method, e.cur, -e.amt);
  for (const p of live(db.salaryPays)) if (p.at <= until && (p.kind === 'avans' || p.kind === 'oylik')) mv(p.method, 'UZS', -p.amt);
  for (const x of live(db.transfers)) if (x.at <= until) {
    if (x.from !== 'owner') (t as any)[x.from][x.cur] -= x.amt;
    if (x.to !== 'owner') (t as any)[x.to][x.cur] += x.amt;
  }
  return t;
}
export const TILL_LABEL: Record<Till, string> = { cash: 'Naqd kassa', bank: 'Bank (karta, Click, Payme, o‘tkazma)', owner: 'Egasi' };

/* ---------- Davr bo‘yicha foyda ---------- */
export interface Profit { grossSales: number; discounts: number; returns: number; revenue: number; cogs: number; gross: number; expenses: number; payroll: number; tax: number; net: number; salesCount: number }
export function profit(db: DB, from: number, to: number, cg?: Cogs): Profit {
  const fr = currentRate(db);
  const c = cg || cogs(db);
  let grossSales = 0, discounts = 0, returns = 0, cost = 0, salesCount = 0;
  for (const s of live(db.sales)) if (s.at >= from && s.at <= to) {
    const r = s.rate100 || fr;
    grossSales += toUZS(s.total + s.discount, s.cur, r, fr);
    discounts += toUZS(s.discount, s.cur, r, fr);
    cost += c.saleCogs.get(s.id) || 0;
    salesCount++;
  }
  for (const r of live(db.returns)) if (r.at >= from && r.at <= to) { returns += toUZS(r.total, r.cur, r.rate100, fr); cost -= c.returnCogs.get(r.id) || 0; }
  const revenue = grossSales - discounts - returns;
  let expenses = 0;
  for (const e of live(db.expenses)) if (e.at >= from && e.at <= to) expenses += toUZS(e.amt, e.cur, e.rate100, fr);
  let pay = 0;
  for (const e of live(db.employees)) pay += payroll(db, e, from, to).earned;
  const st = db.settings.find((s) => s.id === 'main');
  const tax = st?.taxBp ? mulDivRound(Math.max(0, revenue), st.taxBp, 10_000) : 0;
  const gross = revenue - cost;
  return { grossSales, discounts, returns, revenue, cogs: cost, gross, expenses, payroll: pay, tax, net: gross - expenses - pay - tax, salesCount };
}

/** Ombor qiymati: tayyor mahsulot (o‘rtacha tannarx) + xom ashyo qoldig‘i + arradagi partiyalar */
export function inventoryValue(db: DB, cg?: Cogs) {
  const c = cg || cogs(db);
  const fr = currentRate(db);
  let products = 0;
  for (const [p, v] of c.prodValue) if ((c.prodQty.get(p) || 0) > 0) products += v;
  const loads = byId(live(db.loads));
  let logs = 0, inProcess = 0;
  const used = new Map<string, number>();
  for (const b of live(db.batches)) used.set(b.loadId, (used.get(b.loadId) || 0) + b.vol);
  for (const l of loads.values()) {
    const rest = l.vol - (used.get(l.id) || 0);
    if (rest > 0) logs += toUZS(priceByVol(l.price, rest), l.cur, l.rate100, fr);
  }
  const bc = batchCosts(db), oc = outputCosts(db);
  const outBy = new Map<string, number>();
  for (const o of live(db.outputs)) outBy.set(o.batchId, (outBy.get(o.batchId) || 0) + (oc.get(o.id) || 0));
  for (const b of live(db.batches)) if (b.status === 'open') inProcess += Math.max(0, (bc.get(b.id) || 0) - (outBy.get(b.id) || 0));
  return { products, logs, inProcess, total: products + logs + inProcess };
}
