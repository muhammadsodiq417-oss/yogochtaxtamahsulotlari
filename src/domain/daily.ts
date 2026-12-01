/* Kunlik hisobot: bir kunda nima bo‘ldi — oddiy jumlalar bilan.
   Ilovada ko‘rsatiladi va "Eshitish" tugmasi bilan ovoz chiqarib o‘qiladi. */
import type { DB } from '../data/types';
import { live, byId, productStock, outLines, payroll, currentRate, lowStock } from './calc';
import { fmtQ } from '../lib/units';
import { convert, fmtAmt, fmtInt, fmtUZS, fmtVol, sum, type Cur } from '../lib/num';
import { raw, Raw } from '../lib/words';

export interface DailySection { title: string; lines: string[] }
export interface DailyReport { from: number; to: number; sections: DailySection[]; empty: boolean }

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
/** Ikki valyutadagi summalar: "$1 600 va 2 000 000 so‘m" */
function money(by: Record<Cur, number>): string {
  const parts: string[] = [];
  if (by.USD) parts.push(fmtAmt('USD', by.USD));
  if (by.UZS || !parts.length) parts.push(fmtAmt('UZS', by.UZS));
  return parts.join(' va ');
}
const zero = (): Record<Cur, number> => ({ UZS: 0, USD: 0 });

export function dailyReport(db: DB, from: number, to: number): DailyReport {
  const sections: DailySection[] = [];
  const prods = byId(db.products), sups = byId(db.suppliers);
  const inR = (t: number) => t >= from && t <= to;
  const rr = currentRate(db);

  // 1. Yuk qabul
  const loads = live(db.loads).filter((l) => inR(l.at));
  if (loads.length) {
    const by = zero(); for (const l of loads) by[l.cur] += l.total;
    const debt = zero(); for (const l of loads) debt[l.cur] += l.total - l.paid;
    const who = [...new Set(loads.map((l) => sups.get(l.supplierId)?.name).filter(Boolean))].join(', ');
    const lines = [`${loads.length} ta mashina keldi${who ? ` (${who})` : ''}: ${fmtInt(sum(loads.map((l) => l.count)))} dona ${raw()}, ${fmtVol(sum(loads.map((l) => l.vol)))}.`, `Summasi ${money(by)}.`];
    if (debt.UZS || debt.USD) lines.push(`Ta’minotchiga qarz qoldi: ${money(debt)}.`);
    sections.push({ title: 'Yuk qabul', lines });
  }

  // 2. Arra sexi
  const given = live(db.batches).filter((b) => inR(b.at));
  const done = live(db.batches).filter((b) => b.status === 'done' && b.doneAt && inR(b.doneAt));
  const outsToday = live(db.outputs).filter((o) => inR(o.at));
  if (given.length || done.length || outsToday.length) {
    const lines: string[] = [];
    if (given.length) lines.push(`Arraga berildi: ${fmtInt(sum(given.map((b) => b.count)))} dona ${raw()}, ${fmtVol(sum(given.map((b) => b.vol)))}.`);
    const ol = outLines(db, outsToday);
    if (ol.length) {
      lines.push(`Chiqqan mahsulot: ${ol.map((o) => `${prods.get(o.productId)?.name || 'mahsulot'} ${fmtInt(o.dona)} dona`).join(', ')}.`);
      lines.push(`Jami tayyor mahsulot: ${fmtInt(sum(ol.map((o) => o.dona)))} dona, ${fmtVol(sum(ol.map((o) => o.vol)))}.`);
    }
    if (done.length) {
      const dv = sum(done.map((b) => b.vol));
      const ids = new Set(done.map((b) => b.id));
      const dout = sum(live(db.outputs).filter((o) => ids.has(o.batchId)).map((o) => o.vol));
      lines.push(`Yakunlangan partiyalar: ${done.length} ta. ${fmtVol(dv)} ${raw()}dan ${fmtVol(dout)} mahsulot chiqdi, chiqim ${pct(dout, dv)}%, otxod ${fmtVol(Math.max(0, dv - dout))}.`);
    }
    const open = live(db.batches).filter((b) => b.status === 'open');
    if (open.length) lines.push(`Hozir arrada: ${open.length} ta partiya, ${fmtVol(sum(open.map((b) => b.vol)))}.`);
    sections.push({ title: 'Arra sexi', lines });
  }

  // 3. Arrachilar ish haqi (ishbay, shu kun)
  const pays = live(db.employees).filter((e) => e.pay === 'ishbay').map((e) => ({ e, p: payroll(db, e, from, to) })).filter((x) => x.p.base > 0);
  if (pays.length) {
    sections.push({ title: 'Arrachilar ish haqi', lines: [...pays.map((x) => `${x.e.name}: ${fmtUZS(x.p.base)}.`), ...(pays.length > 1 ? [`Jami: ${fmtUZS(sum(pays.map((x) => x.p.base)))}.`] : [])] });
  }

  // 4. Savdo
  const sales = live(db.sales).filter((s) => inR(s.at));
  const cpays = live(db.clientPays).filter((p) => inR(p.at));
  const rets = live(db.returns).filter((r) => inR(r.at));
  if (sales.length || cpays.length || rets.length) {
    const lines: string[] = [];
    if (sales.length) {
      const by = zero(), debt = zero(); for (const s of sales) { by[s.cur] += s.total; debt[s.cur] += s.debt; }
      // yog‘och mahsuloti donada; tovarlar o‘z birligida (kg, qop…) alohida
      const its = sales.flatMap((s) => s.items);
      const dona = sum(its.filter((i) => prods.get(i.productId)?.kind !== 'goods').map((i) => i.dona));
      const g = new Map<string, number>();
      for (const i of its) if (prods.get(i.productId)?.kind === 'goods') g.set(i.productId, (g.get(i.productId) || 0) + i.dona);
      lines.push(`${sales.length} ta sotuv: ${money(by)}.`);
      if (dona) lines.push(`Yog‘och mahsuloti: ${fmtInt(dona)} dona.`);
      if (g.size) lines.push(`Qurilish mollari: ${[...g.entries()].map(([id, q]) => `${prods.get(id)?.name || ''} ${fmtQ(prods.get(id), q)}`).join(', ')}.`);
      if (debt.UZS || debt.USD) lines.push(`Shundan nasiyaga: ${money(debt)}.`);
    }
    if (rets.length) { const by = zero(); for (const r of rets) by[r.cur] += r.total; lines.push(`Qaytarildi: ${rets.length} ta, ${money(by)}.`); }
    if (cpays.length) { const by = zero(); for (const p of cpays) by[p.cur] += p.amt; lines.push(`Mijozlar qarzidan to‘ladi: ${money(by)}.`); }
    sections.push({ title: 'Savdo', lines });
  }

  // 4b. Tovar kirimi
  const rcs = live(db.receipts).filter((r) => inR(r.at));
  if (rcs.length) {
    const by = zero(), debt = zero(); for (const r of rcs) { by[r.cur] += r.total; debt[r.cur] += r.total - r.paid; }
    const lines = [`${rcs.length} ta kirim: ${rcs.flatMap((r) => r.items).map((it) => `${prods.get(it.productId)?.name || ''} ${fmtQ(prods.get(it.productId), it.dona)}`).join(', ')}.`, `Summasi ${money(by)}.`];
    if (debt.UZS || debt.USD) lines.push(`Ta’minotchiga qarz qoldi: ${money(debt)}.`);
    sections.push({ title: 'Tovar kirimi', lines });
  }

  // 5. Harajat
  const exps = live(db.expenses).filter((e) => inR(e.at));
  if (exps.length) {
    const cats = new Map<string, number>();
    for (const e of exps) cats.set(e.cat, (cats.get(e.cat) || 0) + convert(e.amt, e.cur, 'UZS', e.rate100 || rr));
    sections.push({ title: 'Harajat', lines: [`Jami ${fmtUZS(sum([...cats.values()]))}: ${[...cats.entries()].map(([c, v]) => `${c} ${fmtUZS(v)}`).join(', ')}.`] });
  }

  const empty = !sections.length;

  // 6. Ombor (har doim)
  // kun oxiridagi holat: kelgan − arraga berilgan ± tuzatish
  const rawRest = sum(live(db.loads).filter((l) => l.at <= to).map((l) => l.vol)) - sum(live(db.batches).filter((b) => b.at <= to).map((b) => b.vol)) + sum(live(db.adjusts).filter((a) => a.loadId && a.at <= to).map((a) => a.vol || 0));
  const stock = productStock(db, to);
  const st = [...stock.values()].filter((s) => s.dona > 0 && s.product.kind !== 'goods');
  const gcount = [...stock.values()].filter((s) => s.dona > 0 && s.product.kind === 'goods').length;
  sections.push({ title: 'Ombor', lines: [`${Raw()} qoldig‘i: ${fmtVol(rawRest)}. Tayyor mahsulot: ${fmtInt(sum(st.map((s) => s.dona)))} dona, ${fmtVol(sum(st.map((s) => s.vol)))}.${gcount ? ` Qurilish mollari: ${gcount} xil.` : ''}`] });
  // 7. Kam qolganlar (ogohlantirish)
  const lows = lowStock(db, stock);
  if (lows.length) sections.push({ title: 'Kam qolgan', lines: [lows.map((x) => `${x.product.name}: ${fmtQ(x.product, x.left)}`).join(', ') + '.'] });

  return { from, to, sections, empty };
}

/** O‘qish uchun bitta ro‘yxat: sarlavha + jumlalar */
export function dailyLines(r: DailyReport, title: string): string[] {
  const out = [title];
  if (r.empty) out.push('Bu kunda hech qanday amal kiritilmagan.');
  for (const s of r.sections) { out.push(s.title + '.'); out.push(...s.lines); }
  return out;
}
/** Nusxa olish uchun matn (Telegram va boshqa joyga yuborish) */
export function dailyText(r: DailyReport, title: string): string {
  const out = [title, ''];
  if (r.empty) out.push('Bu kunda hech qanday amal kiritilmagan.', '');
  for (const s of r.sections) { out.push(s.title.toUpperCase()); out.push(...s.lines.map((l) => '• ' + l)); out.push(''); }
  return out.join('\n').trim();
}
