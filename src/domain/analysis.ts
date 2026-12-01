/* Savdo tahlili: qaysi mahsulot qanday sotilmoqda.
   Hamma summa so‘mda (sotuv kursi bo‘yicha), qaytarishlar ayiriladi.
   Oldingi davr — xuddi shu uzunlikdagi oldingi oraliq (masalan, shu oy ↔ o‘tgan shuncha kun). */
import type { DB } from '../data/types';
import { live, byId, productStock, currentRate } from './calc';
import { cogs, type Cogs } from './finance';
import { convert, mulDivRound } from '../lib/num';
import { DAY } from '../lib/dates';

export type Abc = 'A' | 'B' | 'C';
export interface ARow {
  productId: string; name: string; cat: string;
  qty: number;          // sotilgan − qaytarilgan (asosiy miqdor)
  sum: number;          // tushum, so‘m (chegirmagacha, qaytarish ayirilgan)
  cost: number;         // tannarx, so‘m
  profit: number; margin: number | null;
  share: number;        // tushumdagi ulushi (0..1)
  prevSum: number; change: number | null;  // oldingi davrga nisbatan (0.25 = +25%)
  perDay: number;       // kuniga o‘rtacha (asosiy miqdor)
  stock: number;        // hozirgi qoldiq
  daysLeft: number | null;  // qoldiq necha kunga yetadi
  lastSale: number;     // oxirgi sotuv vaqti (0 — hech qachon)
  abc: Abc; status: string;
}
export interface GroupRow { key: string; n: number; sum: number; prevSum: number; change: number | null; share: number; debt?: number }
export interface Analysis {
  from: number; to: number; days: number;
  total: number; prevTotal: number; change: number | null; count: number; avgCheck: number; cost: number; profit: number;
  rows: ARow[]; cats: GroupRow[]; sellers: GroupRow[]; byDay: { t: number; n: number; sum: number }[]; idle: ARow[];
}

const ch = (a: number, b: number) => (b > 0 ? (a - b) / b : null);

export function salesAnalysis(db: DB, from: number, to: number, cg?: Cogs, now = Date.now()): Analysis {
  const fr = currentRate(db);
  const c = cg || cogs(db);
  const prods = byId(db.products);
  const len = to - from + 1;
  const pFrom = from - len, pTo = from - 1;
  const uzs = (amt: number, cur: 'UZS' | 'USD', r: number) => convert(amt, cur, 'UZS', r || fr);
  const sales = live(db.sales), rets = live(db.returns);

  type Acc = { qty: number; sum: number; cost: number; prev: number; last: number };
  const acc = new Map<string, Acc>();
  const g = (id: string) => { let a = acc.get(id); if (!a) { a = { qty: 0, sum: 0, cost: 0, prev: 0, last: 0 }; acc.set(id, a); } return a; };
  const catA = new Map<string, GroupRow>(), selA = new Map<string, GroupRow>();
  const grp = (m: Map<string, GroupRow>, k: string) => { let x = m.get(k); if (!x) { x = { key: k, n: 0, sum: 0, prevSum: 0, change: null, share: 0, debt: 0 }; m.set(k, x); } return x; };
  const dayA = new Map<number, { t: number; n: number; sum: number }>();
  let total = 0, prevTotal = 0, count = 0, totalNet = 0;

  for (const s of sales) {
    for (const it of s.items) { const a = g(it.productId); if (s.at > a.last) a.last = s.at; }
    const inCur = s.at >= from && s.at <= to, inPrev = s.at >= pFrom && s.at <= pTo;
    if (!inCur && !inPrev) continue;
    const seller = grp(selA, s.byName || 'Noma’lum');
    if (inCur) { count++; totalNet += uzs(s.total, s.cur, s.rate100); seller.n++; seller.debt! += uzs(s.debt, s.cur, s.rate100); }
    const d0 = Math.floor((s.at - from) / DAY);
    for (const it of s.items) {
      const v = uzs(it.sum, s.cur, s.rate100);
      const a = g(it.productId), cat = grp(catA, prods.get(it.productId)?.cat || 'Boshqa');
      if (inCur) {
        a.qty += it.dona; a.sum += v; total += v; cat.sum += v; seller.sum += v;
        const ic = c.saleItemCost.get(s.id + '|' + it.productId);
        if (ic && ic[1] > 0) a.cost += mulDivRound(ic[0], it.dona, ic[1]);
        const day = dayA.get(d0) || { t: from + d0 * DAY, n: 0, sum: 0 }; day.sum += v; dayA.set(d0, day);
      } else { a.prev += v; prevTotal += v; cat.prevSum += v; seller.prevSum += v; }
    }
    if (inCur) { const day = dayA.get(d0)!; if (day) day.n++; }
  }
  for (const r of rets) {
    const inCur = r.at >= from && r.at <= to, inPrev = r.at >= pFrom && r.at <= pTo;
    if (!inCur && !inPrev) continue;
    for (const it of r.items) {
      const v = uzs(it.sum, r.cur, r.rate100);
      const a = g(it.productId), cat = grp(catA, prods.get(it.productId)?.cat || 'Boshqa');
      if (inCur) {
        a.qty -= it.dona; a.sum -= v; total -= v; cat.sum -= v;
        const ic = r.saleId ? c.saleItemCost.get(r.saleId + '|' + it.productId) : undefined;
        if (ic && ic[1] > 0) a.cost -= mulDivRound(ic[0], it.dona, ic[1]);
      } else { a.prev -= v; prevTotal -= v; cat.prevSum -= v; }
    }
  }

  const days = Math.max(1, Math.round((Math.min(to, now) - from) / DAY));
  const stock = productStock(db);
  const rows: ARow[] = [];
  for (const p of db.products) {
    if (p.del) continue;
    const a = acc.get(p.id) || { qty: 0, sum: 0, cost: 0, prev: 0, last: 0 };
    const st = stock.get(p.id)?.dona || 0;
    if (!a.sum && !a.prev && !a.qty && !(st > 0) && p.active === false) continue;
    if (!a.sum && !a.prev && !(st > 0)) continue;
    const perDay = a.qty / days;
    const profit = a.sum - a.cost;
    rows.push({
      productId: p.id, name: p.name, cat: p.cat || 'Boshqa', qty: a.qty, sum: a.sum, cost: a.cost, profit, margin: a.sum > 0 ? profit / a.sum : null,
      share: total > 0 ? a.sum / total : 0, prevSum: a.prev, change: ch(a.sum, a.prev), perDay, stock: st,
      daysLeft: perDay > 0 && st > 0 ? Math.floor(st / perDay) : null, lastSale: a.last, abc: 'C', status: '',
    });
  }
  // ABC: tushum bo‘yicha — birinchi 80% A, keyingi 15% B, qolgani C
  const sold = rows.filter((r) => r.sum > 0).sort((a, b) => b.sum - a.sum);
  let cum = 0;
  for (const r of sold) { cum += r.sum; const sh = total > 0 ? (cum - r.sum) / total : 1; r.abc = sh < 0.8 ? 'A' : sh < 0.95 ? 'B' : 'C'; }
  for (const r of rows) {
    r.status = r.sum <= 0 && r.stock > 0 ? 'Sotilmayapti'
      : r.daysLeft !== null && r.daysLeft <= 7 ? 'Tez tugaydi'
      : r.prevSum <= 0 && r.sum > 0 ? 'Yangi'
      : r.change !== null && r.change >= 0.2 ? 'O‘smoqda ↑'
      : r.change !== null && r.change <= -0.2 ? 'Kamaymoqda ↓'
      : 'Barqaror';
  }
  rows.sort((a, b) => b.sum - a.sum || b.stock - a.stock);
  const fin = (m: Map<string, GroupRow>) => [...m.values()].map((x) => ({ ...x, change: ch(x.sum, x.prevSum), share: total > 0 ? x.sum / total : 0 })).filter((x) => x.sum || x.prevSum).sort((a, b) => b.sum - a.sum);
  const cost = rows.reduce((a, r) => a + r.cost, 0);
  return {
    from, to, days, total, prevTotal, change: ch(total, prevTotal), count, avgCheck: count ? Math.round(totalNet / count) : 0, cost, profit: total - cost,
    rows, cats: fin(catA), sellers: fin(selA).filter((x) => x.n > 0), byDay: [...dayA.values()].sort((a, b) => a.t - b.t),
    idle: rows.filter((r) => r.status === 'Sotilmayapti'),
  };
}
