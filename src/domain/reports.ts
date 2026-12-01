/* Hisobot jadvallari: ekranda ko‘rsatish va Excel/CSV/PDF ga chiqarish uchun bitta manba */
import type { DB } from '../data/types';
import { PAY_LABEL } from '../data/types';
import { live, byId, payroll, productStock, clientBalances, supplierBalances, loadStats, cashflow, currentRate, productPiece, balToUZS, sawFlow, orderStats, rawLabel, loadOutcome, lowStock } from './calc';
import { profit, tills, cogs } from './finance';
import { convert, fmtVol, fmtAmt, fmtLen, fmtInt, fmtScaled, mulDivRound, sum, M3, type Cur } from '../lib/num';
import { dayKey, fmtDateTime, fmtDate, DAY, startOfDay } from '../lib/dates';
import { raw, Raw } from '../lib/words';
import { fmtQ } from '../lib/units';
import { salesAnalysis } from './analysis';

export type Cell = string | number;
export interface Table { title: string; cols: string[]; num?: boolean[]; rows: Cell[][]; foot?: Cell[]; note?: string }
const pctTxt = (a: number, b: number) => (b ? fmtScaled(mulDivRound(a, 1000, b), 1) + '%' : '—');
const v2 = (v: number) => fmtVol(v, 3);

export function productionReport(db: DB, from: number, to: number): Table[] {
  const inR = (t: number) => t >= from && t <= to;
  const pm = byId(db.products), mm = byId(db.machines), sm = byId(db.suppliers);
  const loads = live(db.loads).filter((l) => inR(l.at));
  const batches = live(db.batches);
  const given = batches.filter((b) => inR(b.at));
  const done = batches.filter((b) => b.status === 'done' && b.doneAt && inR(b.doneAt));
  const outs = live(db.outputs).filter((o) => inR(o.at));
  const outVol = sum(outs.map((o) => o.vol));
  const doneVol = sum(done.map((b) => b.vol));
  const summary: Table = { title: 'Ishlab chiqarish jamlanmasi', cols: ['Ko‘rsatkich', 'Qiymat'], num: [false, true], rows: [
    ['Qabul qilingan yuklar', `${loads.length} ta, ${fmtInt(sum(loads.map((l) => l.count)))} dona ${raw()}, ${fmtVol(sum(loads.map((l) => l.vol)))}`],
    [`Arraga berilgan ${raw()}`, fmtVol(sum(given.map((b) => b.vol)))],
    ['Arradan o‘tgan (yakunlangan partiyalar)', fmtVol(doneVol)],
    ['Tayyor mahsulot', `${fmtVol(outVol)}, ${fmtInt(sum(outs.map((o) => o.dona)))} dona`],
    [`Chiqim (mahsulot / ${raw()})`, pctTxt(sum(outs.filter((o) => done.some((b) => b.id === o.batchId)).map((o) => o.vol)), doneVol)],
    ['Otxod va qipiq (yakunlangan partiyalar)', fmtVol(Math.max(0, doneVol - sum(outs.filter((o) => done.some((b) => b.id === o.batchId)).map((o) => o.vol))))],
    ['Arrada qolgan (davr oxirida)', fmtVol(sum(batches.filter((b) => b.at <= to && (b.status === 'open' || (b.doneAt || 0) > to)).map((b) => b.vol)))]
  ] };
  const byProd = new Map<string, { dona: number; vol: number; len: number }>();
  for (const o of outs) { const x = byProd.get(o.productId) || { dona: 0, vol: 0, len: 0 }; x.dona += o.dona; x.vol += o.vol; x.len += o.dona * (pm.get(o.productId)?.l || 0); byProd.set(o.productId, x); }
  const prod: Table = { title: 'Tayyor mahsulot (mahsulot bo‘yicha)', cols: ['Mahsulot', 'Dona', 'Metr', 'm³'], num: [false, true, true, true], rows: [...byProd.entries()].map(([id, x]) => [pm.get(id)?.name || '—', fmtInt(x.dona), fmtLen(x.len, false), v2(x.vol)]), foot: ['Jami', fmtInt(sum([...byProd.values()].map((x) => x.dona))), fmtLen(sum([...byProd.values()].map((x) => x.len)), false), v2(outVol)] };
  const byM = new Map<string, { given: number; done: number; out: number }>();
  for (const b of given) { const x = byM.get(b.machineId) || { given: 0, done: 0, out: 0 }; x.given += b.vol; byM.set(b.machineId, x); }
  for (const b of done) { const x = byM.get(b.machineId) || { given: 0, done: 0, out: 0 }; x.done += b.vol; byM.set(b.machineId, x); }
  for (const o of outs) { const x = byM.get(o.machineId) || { given: 0, done: 0, out: 0 }; x.out += o.vol; byM.set(o.machineId, x); }
  const mach: Table = { title: 'Stanoklar bo‘yicha', cols: ['Stanok', 'Berildi', 'Arralandi', 'Mahsulot'], num: [false, true, true, true], rows: [...byM.entries()].map(([id, x]) => [mm.get(id)?.name || '—', v2(x.given), v2(x.done), v2(x.out)]) };
  // kun yoki soat bo‘yicha
  const hourly = to - from <= 2 * DAY;
  const step = hourly ? 3_600_000 : DAY;
  const start = hourly ? from - (from % 3_600_000) : startOfDay(from);
  const buckets: { t: number; log: number; done: number; out: number }[] = [];
  for (let t = start; t <= to; t += step) buckets.push({ t, log: 0, done: 0, out: 0 });
  const bi = (t: number) => Math.floor((t - start) / step);
  for (const b of given) { const x = buckets[bi(b.at)]; if (x) x.log += b.vol; }
  for (const b of done) { const x = buckets[bi(b.doneAt!)]; if (x) x.done += b.vol; }
  for (const o of outs) { const x = buckets[bi(o.at)]; if (x) x.out += o.vol; }
  const timeT: Table = { title: hourly ? 'Soat bo‘yicha' : 'Kun bo‘yicha', cols: [hourly ? 'Soat' : 'Sana', 'Arraga berildi', 'Arralandi', 'Tayyor mahsulot'], num: [false, true, true, true], rows: buckets.filter((b) => b.log || b.done || b.out).map((b) => [hourly ? fmtDateTime(b.t) : fmtDate(b.t), v2(b.log), v2(b.done), v2(b.out)]) };
  const loadT: Table = { title: 'Qabul qilingan yuklar', cols: ['Vaqt', 'Ta’minotchi', 'Mashina', `${Raw()}, dona`, 'm³', 'Summa'], num: [false, false, false, true, true, true], rows: loads.map((l) => [fmtDateTime(l.at), sm.get(l.supplierId)?.name || '', l.truck || '', l.count, v2(l.vol), fmtAmt(l.cur, l.total)]) };
  // Arraga kirgan xom yog‘och: turi va o‘lchami bo‘yicha
  const fl = sawFlow(db, from, to);
  const rawT: Table = { title: 'Arraga kirgan xom yog‘och (turi va o‘lchami)', cols: ['Turi va o‘lchami', 'Soni', 'm³'], num: [false, true, true], rows: fl.ins.map((x) => [x.label, fmtInt(x.count), v2(x.vol)]), foot: ['Jami', fmtInt(fl.inCount), v2(fl.inVol)] };
  // Buyruqlar: reja va bajarilishi (davrda berilgan)
  const lm = byId(db.loads);
  const ordRows: Cell[][] = [];
  for (const s of orderStats(db).values()) {
    if (!inR(s.order.at)) continue;
    for (const ln of s.lines) ordRows.push([fmtDateTime(s.order.at), s.order.raw || rawLabel(lm.get(s.order.loadId)), v2(s.order.inVol), pm.get(ln.line.productId)?.name || '—', fmtInt(ln.line.dona), fmtInt(ln.factDona), s.order.status === 'done' ? 'yopilgan' : s.complete ? 'bajarildi' : 'jarayonda']);
  }
  const ordT: Table = { title: 'Arrachilarga buyruqlar', cols: ['Vaqt', 'Xom yog‘och', 'Kiradi, m³', 'Mahsulot', 'Reja, dona', 'Chiqdi, dona', 'Holati'], num: [false, false, true, false, true, true, false], rows: ordRows };
  // Yuk bo‘yicha natija: davrda kelgan yoki davrda arraga berilgan har bir yuk (yuk bo‘yicha jami, davrdan qat’i nazar)
  const ids = new Set([...loads.map((l) => l.id), ...given.map((b) => b.loadId), ...outs.map((o) => batches.find((b) => b.id === o.batchId)?.loadId || '')]);
  const resRows: Cell[][] = [];
  const lst = loadStats(db);
  for (const id of ids) {
    const o = loadOutcome(db, id, lst);
    if (!o) continue;
    const l = o.stat.load;
    resRows.push([fmtDateTime(l.at), sm.get(l.supplierId)?.name || '', rawLabel(l), `${fmtInt(o.stat.inCount)} / ${v2(o.stat.inVol)}`, `${fmtInt(o.stat.outCount)} / ${v2(o.stat.outVol)}`,
      o.outs.map((x) => `${pm.get(x.productId)?.name || '—'} ${fmtInt(x.dona)}`).join('; ') || '—', v2(o.outVol), o.doneVol ? pctTxt(o.doneOutVol, o.doneVol) : '—', v2(o.stat.restVol)]);
  }
  const resT: Table = { title: `Yuk bo‘yicha: kirdi → arraga → chiqdi`, cols: ['Yuk', 'Ta’minotchi', 'Xom ashyo', 'Kelgan, dona / m³', 'Arraga, dona / m³', 'Chiqqan mahsulot (dona)', 'Mahsulot, m³', 'Chiqim', 'Qoldi, m³'], num: [false, false, false, true, true, false, true, true, true], rows: resRows, note: 'Har yuk bo‘yicha boshidan jami. Chiqim — yakunlangan partiyalar bo‘yicha: mahsulot ÷ arraga berilgan.' };
  return [summary, resT, timeT, rawT, prod, ordT, mach, loadT];
}

export function salesReport(db: DB, from: number, to: number): Table[] {
  const inR = (t: number) => t >= from && t <= to;
  const fr = currentRate(db);
  const pm = byId(db.products), cm = byId(db.clients);
  const sales = live(db.sales).filter((s) => inR(s.at));
  const rets = live(db.returns).filter((r) => inR(r.at));
  const uzs = (amt: number, cur: Cur, r: number) => convert(amt, cur, 'UZS', r || fr);
  const byP = new Map<string, { dona: number; vol: number; sum: number }>();
  for (const s of sales) for (const it of s.items) { const x = byP.get(it.productId) || { dona: 0, vol: 0, sum: 0 }; x.dona += it.dona; x.vol += it.vol; x.sum += uzs(it.sum, s.cur, s.rate100); byP.set(it.productId, x); }
  const prodT: Table = { title: 'Mahsulot bo‘yicha sotuv', cols: ['Mahsulot', 'Miqdor', 'm³', 'Summa (so‘m)'], num: [false, true, true, true], rows: [...byP.entries()].sort((a, b) => b[1].sum - a[1].sum).map(([id, x]) => [pm.get(id)?.name || '—', fmtQ(pm.get(id), x.dona), v2(x.vol), fmtInt(x.sum)]), foot: ['Jami', '', v2(sum([...byP.values()].map((x) => x.vol))), fmtInt(sum([...byP.values()].map((x) => x.sum)))] };
  const byC = new Map<string, { n: number; sum: number; debt: number }>();
  for (const s of sales) { const k = s.clientId || '-'; const x = byC.get(k) || { n: 0, sum: 0, debt: 0 }; x.n++; x.sum += uzs(s.total, s.cur, s.rate100); x.debt += uzs(s.debt, s.cur, s.rate100); byC.set(k, x); }
  const cliT: Table = { title: 'Mijozlar bo‘yicha', cols: ['Mijoz', 'Sotuvlar', 'Summa (so‘m)', 'Nasiyaga (so‘m)'], num: [false, true, true, true], rows: [...byC.entries()].sort((a, b) => b[1].sum - a[1].sum).map(([id, x]) => [id === '-' ? 'Oddiy xaridorlar' : cm.get(id)?.name || '—', x.n, fmtInt(x.sum), fmtInt(x.debt)]) };
  const listT: Table = { title: 'Sotuvlar ro‘yxati', cols: ['Vaqt', 'Mijoz', 'Mahsulot', 'Summa', 'To‘landi', 'Nasiya', 'Sotuvchi'], num: [false, false, false, true, true, true, false], rows: sales.map((s) => [fmtDateTime(s.at), s.clientId ? cm.get(s.clientId)?.name || '' : s.clientName || 'Xaridor', s.items.map((i) => `${pm.get(i.productId)?.name} ${fmtQ(pm.get(i.productId), i.dona)}`).join('; '), fmtAmt(s.cur, s.total), fmtAmt(s.cur, s.total - s.debt), fmtAmt(s.cur, s.debt), s.byName || '']) };
  const retT: Table = { title: 'Qaytarishlar', cols: ['Vaqt', 'Mijoz', 'Mahsulot', 'Summa', 'Pul qaytarildi'], num: [false, false, false, true, true], rows: rets.map((r) => [fmtDateTime(r.at), r.clientId ? cm.get(r.clientId)?.name || '' : 'Xaridor', r.items.map((i) => `${pm.get(i.productId)?.name} ${fmtQ(pm.get(i.productId), i.dona)}`).join('; '), fmtAmt(r.cur, r.total), fmtAmt(r.cur, r.refund)]) };
  return [prodT, cliT, listT, retT];
}

export function financeReport(db: DB, from: number, to: number): Table[] {
  const cg = cogs(db);
  const p = profit(db, from, to, cg);
  const st = db.settings.find((s) => s.id === 'main');
  const pl: Table = { title: 'Foyda va zarar (so‘mda)', cols: ['Ko‘rsatkich', 'Formula', 'So‘m'], num: [false, false, true], rows: [
    ['Sotuv (chegirmagacha)', 'Σ sotuv + chegirma', fmtInt(p.grossSales)],
    ['− Chegirmalar', '', fmtInt(p.discounts)],
    ['− Qaytarishlar', '', fmtInt(p.returns)],
    ['= Tushum', 'sotuv − chegirma − qaytarish', fmtInt(p.revenue)],
    ['− Sotilgan mahsulot tannarxi', 'o‘rtacha tortilgan tannarx', fmtInt(p.cogs)],
    ['= Yalpi foyda', 'tushum − tannarx', fmtInt(p.gross)],
    ['− Harajatlar', '', fmtInt(p.expenses)],
    ['− Ish haqi (hisoblangan)', 'kunbay + ishbay + oylik + bonus − jarima', fmtInt(p.payroll)],
    [`− Soliq (${st?.taxBp ? fmtScaled(st.taxBp, 2, 2, true) : '0'}%)`, 'tushum × foiz', fmtInt(p.tax)],
    ['= Sof foyda', 'yalpi − harajat − ish haqi − soliq', fmtInt(p.net)]
  ], note: 'Tannarx: xom ashyo narxi partiya mahsulotlariga hajmga mutanosib taqsimlanadi. Ochiq partiyalar yakunlanguncha tannarx taxminiy.' };
  const rows = cashflow(db, from, to);
  const flowT: Table = { title: 'Pul oqimi', cols: ['Vaqt', 'Amal', 'Kim/nima', 'Usul', 'Kirim', 'Chiqim'], num: [false, false, false, false, true, true], rows: rows.map((r) => [fmtDateTime(r.t), r.kind, r.text, PAY_LABEL[r.method as keyof typeof PAY_LABEL] || r.method, r.sign > 0 ? fmtAmt(r.cur, r.amt) : '', r.sign < 0 ? fmtAmt(r.cur, r.amt) : '']) };
  const a = tills(db, from - 1), b = tills(db, to);
  const tillT: Table = { title: 'Kassa va bank', cols: ['', 'Boshida', 'Oxirida', 'O‘zgarish'], num: [false, true, true, true], rows: [
    ['Naqd, so‘m', fmtAmt('UZS', a.cash.UZS), fmtAmt('UZS', b.cash.UZS), fmtAmt('UZS', b.cash.UZS - a.cash.UZS)],
    ['Naqd, $', fmtAmt('USD', a.cash.USD), fmtAmt('USD', b.cash.USD), fmtAmt('USD', b.cash.USD - a.cash.USD)],
    ['Bank, so‘m', fmtAmt('UZS', a.bank.UZS), fmtAmt('UZS', b.bank.UZS), fmtAmt('UZS', b.bank.UZS - a.bank.UZS)],
    ['Bank, $', fmtAmt('USD', a.bank.USD), fmtAmt('USD', b.bank.USD), fmtAmt('USD', b.bank.USD - a.bank.USD)]
  ] };
  const ex = new Map<string, number>();
  const fr = currentRate(db);
  for (const e of live(db.expenses)) if (e.at >= from && e.at <= to) ex.set(e.cat, (ex.get(e.cat) || 0) + convert(e.amt, e.cur, 'UZS', e.rate100 || fr));
  const exT: Table = { title: 'Harajatlar turi bo‘yicha', cols: ['Turi', 'So‘m'], num: [false, true], rows: [...ex.entries()].sort((x, y) => y[1] - x[1]).map(([k, v]) => [k, fmtInt(v)]), foot: ['Jami', fmtInt(sum([...ex.values()]))] };
  return [pl, tillT, exT, flowT];
}

export function debtsReport(db: DB, to: number): Table[] {
  const fr = currentRate(db);
  const cm = byId(db.clients), sm = byId(db.suppliers);
  const cb = [...clientBalances(db, to).entries()].filter(([, b]) => b.UZS || b.USD);
  const sb = [...supplierBalances(db, to).entries()].filter(([, b]) => b.UZS || b.USD);
  return [
    { title: `Mijozlar qarzi (${fmtDate(to)} holatiga)`, cols: ['Mijoz', 'Telefon', 'so‘m', '$', 'Jami so‘mda'], num: [false, false, true, true, true], rows: cb.sort((a, b) => balToUZS(b[1], fr) - balToUZS(a[1], fr)).map(([id, b]) => [cm.get(id)?.name || '', cm.get(id)?.phone || '', fmtInt(b.UZS), fmtScaled(b.USD, 2), fmtInt(balToUZS(b, fr))]), foot: ['Jami', '', fmtInt(sum(cb.map(([, b]) => b.UZS))), fmtScaled(sum(cb.map(([, b]) => b.USD)), 2), fmtInt(sum(cb.map(([, b]) => balToUZS(b, fr))))] },
    { title: `Ta’minotchilarga qarzimiz (${fmtDate(to)} holatiga)`, cols: ['Ta’minotchi', 'so‘m', '$'], num: [false, true, true], rows: sb.map(([id, b]) => [sm.get(id)?.name || '', fmtInt(b.UZS), fmtScaled(b.USD, 2)]) }
  ];
}

export function stockReport(db: DB, to: number): Table[] {
  const all = [...productStock(db, to).values()].filter((s) => s.dona !== 0 || s.product.active);
  const st = all.filter((s) => s.product.kind !== 'goods');
  const gs = all.filter((s) => s.product.kind === 'goods');
  const cg = cogs(db, to);
  const goodsT: Table = { title: `Qurilish mollari qoldig‘i (${fmtDate(to)})`, cols: ['Tovar', 'Kategoriya', 'Qoldiq', 'Kirim', 'Sotildi', 'Qaytdi', 'Tuzatish', 'Kam qolish chegarasi', 'Qiymati (so‘m)'], num: [false, false, true, true, true, true, true, true, true],
    rows: gs.map((s) => [s.product.name, s.product.cat || '', fmtQ(s.product, s.dona), fmtQ(s.product, s.inDona, false), fmtQ(s.product, s.soldDona, false), fmtQ(s.product, s.retDona, false), fmtQ(s.product, s.adjDona, false), s.product.min ? fmtQ(s.product, s.product.min) : '—', fmtInt(s.dona > 0 ? cg.prodValue.get(s.product.id) || 0 : 0)]),
    foot: ['Jami', '', '', '', '', '', '', '', fmtInt(sum(gs.map((s) => (s.dona > 0 ? cg.prodValue.get(s.product.id) || 0 : 0))))], note: 'Qiymati — o‘rtacha kirim narxi bo‘yicha (tannarx).' };
  const lw = lowStock(db, productStock(db, to));
  const lowT: Table = { title: 'Kam qolgan mahsulotlar', cols: ['Mahsulot', 'Kategoriya', 'Qoldiq', 'Chegara'], num: [false, false, true, true], rows: lw.map((x) => [x.product.name, x.product.cat || '', fmtQ(x.product, x.left), fmtQ(x.product, x.min)]) };
  const prodT: Table = { title: `Yog‘och mahsuloti qoldig‘i (${fmtDate(to)})`, cols: ['Mahsulot', 'Dona', 'Metr', 'm³', 'Kirim', 'Sotildi', 'Qaytdi', 'Tuzatish'], num: [false, true, true, true, true, true, true, true], rows: st.map((s) => [s.product.name, fmtInt(s.dona), fmtLen(s.len, false), v2(s.vol), s.inDona, s.soldDona, s.retDona, s.adjDona]), foot: ['Jami', fmtInt(sum(st.map((s) => s.dona))), fmtLen(sum(st.map((s) => s.len)), false), v2(sum(st.map((s) => s.vol))), '', '', '', ''], note: 'Formula: kirim − sotildi + qaytdi ± tuzatish = qoldiq' };
  const sm = byId(db.suppliers);
  const ls = [...loadStats(db).values()].filter((s) => s.restVol > 0);
  const logT: Table = { title: `${Raw()} qoldig‘i`, cols: ['Yuk', 'Ta’minotchi', 'Turi va o‘lchami', 'Qoldi, dona', 'Qoldi, m³'], num: [false, false, false, true, true], rows: ls.map((s) => [fmtDateTime(s.load.at), sm.get(s.load.supplierId)?.name || '', rawLabel(s.load, s.restRows), s.restCount, v2(s.restVol)]), foot: ['Jami', '', '', sum(ls.map((s) => s.restCount)), v2(sum(ls.map((s) => s.restVol)))] };
  return [lowT, prodT, ...(gs.length ? [goodsT] : []), logT];
}

export function payrollReport(db: DB, from: number, to: number): Table[] {
  const emps = live(db.employees);
  const rows = emps.map((e) => ({ e, p: payroll(db, e, from, to) })).filter((x) => x.e.active || x.p.earned || x.p.paid);
  return [{ title: 'Ish haqi', cols: ['Hodim', 'Turi', 'Ish', 'Stavka', 'Hisoblandi', 'Berildi', 'Qoldi'], num: [false, false, true, true, true, true, true], rows: rows.map(({ e, p }) => [e.name, e.pay, p.unitLabel.startsWith('m³') ? v2(p.units) : `${Math.round(p.units * 10) / 10} ${p.unitLabel}`, e.pay === 'ishbay' && e.basis === 'product' ? 'mahsulot bo‘yicha' : fmtInt(e.rate), fmtInt(p.earned), fmtInt(p.paid), fmtInt(p.balance)]), foot: ['Jami', '', '', '', fmtInt(sum(rows.map((x) => x.p.earned))), fmtInt(sum(rows.map((x) => x.p.paid))), fmtInt(sum(rows.map((x) => x.p.balance)))] }];
}

export { dayKey, M3 };

/* ---------- Savdo tahlili ---------- */
const pctS = (x: number | null) => (x === null ? '—' : `${x > 0 ? '+' : ''}${Math.round(x * 1000) / 10}%`);
export function analysisReport(db: DB, from: number, to: number): Table[] {
  const a = salesAnalysis(db, from, to);
  const pm = byId(db.products);
  const summary: Table = { title: 'Savdo tahlili: umumiy', cols: ['Ko‘rsatkich', 'Qiymat'], num: [false, true], rows: [
    ['Tushum (chegirmagacha, qaytarish ayirilgan)', fmtInt(a.total)],
    ['Oldingi shuncha davr', fmtInt(a.prevTotal)],
    ['O‘zgarish', pctS(a.change)],
    ['Sotuvlar soni', a.count],
    ['O‘rtacha chek', fmtInt(a.avgCheck)],
    ['Tannarx', fmtInt(a.cost)],
    ['Yalpi foyda', fmtInt(a.profit)],
    ['Marja', a.total > 0 ? pctS(a.profit / a.total).replace('+', '') : '—'],
  ], note: 'Summalar so‘mda, sotuv kursi bo‘yicha. Oldingi davr — xuddi shu uzunlikdagi oldingi oraliq.' };
  const prodT: Table = { title: 'Mahsulotlar: qaysi qanday sotilmoqda', cols: ['Mahsulot', 'Kategoriya', 'Sotildi', 'Tushum', 'Ulushi', 'Oldingi davrga', 'Foyda', 'Marja', 'Kuniga o‘rtacha', 'Qoldiq', 'Yetadi, kun', 'ABC', 'Holati'],
    num: [false, false, true, true, true, true, true, true, true, true, true, false, false],
    rows: a.rows.map((r) => { const p = pm.get(r.productId); return [r.name, r.cat, fmtQ(p, r.qty), fmtInt(r.sum), pctS(r.share).replace('+', ''), pctS(r.change), fmtInt(r.profit), r.margin === null ? '—' : pctS(r.margin).replace('+', ''), fmtQ(p, Math.round(r.perDay)), fmtQ(p, r.stock), r.daysLeft === null ? '—' : r.daysLeft, r.sum > 0 ? r.abc : '—', r.status]; }),
    note: 'ABC: A — tushumning 80% ini beradigan asosiy mahsulotlar, B — keyingi 15%, C — qolgani. “Yetadi” — hozirgi qoldiq shu tezlikda necha kunga yetishi.' };
  const catT: Table = { title: 'Kategoriyalar bo‘yicha', cols: ['Kategoriya', 'Tushum', 'Ulushi', 'Oldingi davrga'], num: [false, true, true, true], rows: a.cats.map((c) => [c.key, fmtInt(c.sum), pctS(c.share).replace('+', ''), pctS(c.change)]) };
  const selT: Table = { title: 'Sotuvchilar bo‘yicha', cols: ['Sotuvchi', 'Sotuvlar', 'Tushum', 'O‘rtacha chek', 'Nasiyaga'], num: [false, true, true, true, true], rows: a.sellers.map((s) => [s.key, s.n, fmtInt(s.sum), fmtInt(s.n ? Math.round(s.sum / s.n) : 0), fmtInt(s.debt || 0)]) };
  const idleT: Table = { title: 'Sotilmayotgan mahsulotlar (omborda bor)', cols: ['Mahsulot', 'Kategoriya', 'Qoldiq', 'Oxirgi sotuv'], num: [false, false, true, false], rows: a.idle.map((r) => [r.name, r.cat, fmtQ(pm.get(r.productId), r.stock), r.lastSale ? fmtDateTime(r.lastSale) : 'hech qachon']) };
  const dayT: Table = { title: 'Kunlar bo‘yicha', cols: ['Sana', 'Sotuvlar', 'Tushum'], num: [false, true, true], rows: a.byDay.map((d) => [fmtDate(d.t), d.n, fmtInt(d.sum)]) };
  return [summary, prodT, catT, selT, idleT, dayT];
}
