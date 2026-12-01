/* Mustaqil moliyaviy audit. Hisoblarni ikkinchi, alohida yo‘l bilan qayta tekshiradi,
   nomuvofiqlikni topadi, farqni va tegishli yozuvlar ID sini ko‘rsatadi. Hech narsani o‘zi tuzatmaydi. */
import type { DB, Severity, Issue, AuditRun } from '../data/types';
import { convert, fmtAmt, fmtVol, fmtUZS, mulDivRound, pieceVol, priceByVol, type Cur } from '../lib/num';
import { gostVolume } from '../lib/gost';
import { fmtQ } from '../lib/units';
import { dayKey, startOfDay, DAY, fmtDateTime, parseDayKey } from '../lib/dates';
import { live, byId, loadStats, batchStats, productStock, clientBalances, supplierBalances, currentRate, balToUZS, lineSum, sizePiece, rowText, type Bal } from './calc';
import { raw, Raw } from '../lib/words';
import { tills, cogs, profit, inventoryValue } from './finance';

export interface Finding { code: string; severity: Severity; title: string; text: string; diff?: string; refs: string[]; day?: string }

function fnv(s: string) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); }
export const findingId = (f: Finding) => 'i' + fnv(f.code + '|' + [...f.refs].sort().join(',') + '|' + (f.day || ''));

export const CHECKS = [
  'Sotuv summasi = mahsulotlar − chegirma', 'Sotuv summasi = to‘lovlar + nasiya', 'Nasiya faqat mijozga', 'Qaytarish summasi va soni', 'Yuk hajmi GOST jadvali bo‘yicha',
  'Yuk summasi = narx × hajm', 'Tovar kirimi = narx × miqdor, to‘lov ≤ jami', 'To‘lov kurs bo‘yicha o‘tkazilgan', 'Arraga berilgan ≤ kelgan yuk', 'Chiqim ≤ partiya hajmi', 'Ombor manfiy emas',
  'Ombor: boshlang‘ich + kirim − sotuv + qaytarish ± tuzatish = yakuniy', 'Mijoz qarzi ikki usulda bir xil', 'Ta’minotchi qarzi ikki usulda bir xil', 'Kassa va bank manfiy emas',
  'Kassa sanog‘i farqi', 'Takroriy amallar', 'Nasiya chegarasi', 'Narx ro‘yxatdagidan keskin farq', 'Kurs keskin o‘zgarishi', 'Yopilgan kun o‘zgarmagan',
  'Bog‘liq yozuvlar mavjud (yuk, partiya, mahsulot, mijoz)', 'Kelajak sanali yozuvlar', 'Bekor qilish sababi yozilgan'
];

/** Kun yopilishi (snapshot) */
export function closingAt(db: DB, until: number) {
  const t = tills(db, until);
  const stock = productStock(db, until);
  const rr = currentRate(db);
  let stockDona = 0, stockVol = 0;
  // tovarlar o‘z birligida (kg, qop…) — dona yig‘indisiga qo‘shilmaydi
  for (const s of stock.values()) { if (s.product.kind !== 'goods') stockDona += s.dona; stockVol += s.vol; }
  const cb = clientBalances(db, until), sb = supplierBalances(db, until);
  const sumB = (m: Map<string, Bal>, c: Cur) => [...m.values()].reduce((a, b) => a + b[c], 0);
  let logsIn = 0, logsOut = 0;
  for (const l of live(db.loads)) if (l.at <= until) logsIn += l.vol;
  for (const b of live(db.batches)) if (b.at <= until) logsOut += b.vol;
  return {
    cashUZS: t.cash.UZS, cashUSD: t.cash.USD, bankUZS: t.bank.UZS, bankUSD: t.bank.USD,
    stockDona, stockVol, logsRest: logsIn - logsOut,
    clientUZS: sumB(cb, 'UZS'), clientUSD: sumB(cb, 'USD'), supplierUZS: sumB(sb, 'UZS'), supplierUSD: sumB(sb, 'USD'),
    rate: rr
  };
}
const CLOSE_LABEL: Record<string, [string, (v: number) => string]> = {
  cashUZS: ['Naqd kassa (so‘m)', (v) => fmtAmt('UZS', v)], cashUSD: ['Naqd kassa ($)', (v) => fmtAmt('USD', v)], bankUZS: ['Bank (so‘m)', (v) => fmtAmt('UZS', v)], bankUSD: ['Bank ($)', (v) => fmtAmt('USD', v)],
  stockDona: ['Ombor (dona)', (v) => String(v)], stockVol: ['Ombor (m³)', (v) => fmtVol(v)], logsRest: ['Xom ashyo qoldig‘i', (v) => fmtVol(v)],
  clientUZS: ['Mijozlar qarzi (so‘m)', (v) => fmtAmt('UZS', v)], clientUSD: ['Mijozlar qarzi ($)', (v) => fmtAmt('USD', v)], supplierUZS: ['Ta’minotchi qarzi (so‘m)', (v) => fmtAmt('UZS', v)], supplierUSD: ['Ta’minotchi qarzi ($)', (v) => fmtAmt('USD', v)]
};

export interface AuditResult { day: string; findings: Finding[]; totals: Record<string, number>; closing: Record<string, number>; checks: number; status: 'ok' | 'warn' | 'critical' }

export function runAudit(db: DB, day: string = dayKey(Date.now()), now = Date.now()): AuditResult {
  const F: Finding[] = [];
  const add = (f: Finding) => F.push(f);
  const fr = currentRate(db);
  const products = byId(db.products), loadsMap = byId(db.loads), batchesMap = byId(db.batches), clients = byId(db.clients), suppliers = byId(db.suppliers);

  /* 1. Sotuvlar */
  const sales = live(db.sales);
  for (const s of sales) {
    const itemsSum = s.items.reduce((a, it) => a + it.sum, 0);
    const pays = s.pays.reduce((a, p) => a + p.amt, 0);
    if (itemsSum - s.discount !== s.total) add({ code: 'sale_items', severity: 'critical', title: 'Sotuv summasi mahsulotlar yig‘indisiga teng emas', text: `Sotuv ${fmtDateTime(s.at)}: mahsulotlar ${fmtAmt(s.cur, itemsSum)} − chegirma ${fmtAmt(s.cur, s.discount)} ≠ jami ${fmtAmt(s.cur, s.total)}`, diff: fmtAmt(s.cur, itemsSum - s.discount - s.total), refs: [s.id] });
    if (pays + s.debt !== s.total) add({ code: 'sale_pays', severity: 'critical', title: 'Sotuv to‘lovlari summaga teng emas', text: `Sotuv ${fmtDateTime(s.at)}: to‘lovlar ${fmtAmt(s.cur, pays)} + nasiya ${fmtAmt(s.cur, s.debt)} ≠ ${fmtAmt(s.cur, s.total)}`, diff: fmtAmt(s.cur, pays + s.debt - s.total), refs: [s.id] });
    if (s.debt > 0 && !s.clientId) add({ code: 'sale_debt_noclient', severity: 'critical', title: 'Nasiya mijozsiz yozilgan', text: `Sotuv ${fmtDateTime(s.at)}: ${fmtAmt(s.cur, s.debt)} nasiya hech kimga yozilmagan`, refs: [s.id] });
    if (s.total < 0 || s.debt < 0 || s.discount < 0 || s.pays.some((p) => p.amt < 0)) add({ code: 'sale_neg', severity: 'critical', title: 'Sotuvda manfiy qiymat', text: `Sotuv ${fmtDateTime(s.at)} da manfiy summa bor`, refs: [s.id] });
    if (s.clientId && !clients.has(s.clientId)) add({ code: 'fk_client', severity: 'critical', title: 'Sotuv mavjud bo‘lmagan mijozga', text: `Sotuv ${fmtDateTime(s.at)}`, refs: [s.id] });
    for (const it of s.items) {
      const p = products.get(it.productId);
      if (!p) { add({ code: 'fk_product', severity: 'critical', title: 'Sotuvda noma’lum mahsulot', text: `Sotuv ${fmtDateTime(s.at)}`, refs: [s.id] }); continue; }
      if (it.dona <= 0) add({ code: 'sale_qty', severity: 'critical', title: 'Sotuvda noto‘g‘ri miqdor', text: `${p.name}: ${fmtQ(p, it.dona)}`, refs: [s.id] });
      const exp = lineSum(it.unit, it.price, { dona: it.dona, vol: it.vol, len: it.len });
      if (exp !== it.sum) add({ code: 'sale_line', severity: 'critical', title: 'Sotuv qatori summasi noto‘g‘ri', text: `${p.name}: narx × miqdor = ${fmtAmt(s.cur, exp)}, yozilgan ${fmtAmt(s.cur, it.sum)}`, diff: fmtAmt(s.cur, it.sum - exp), refs: [s.id] });
      if (p.cur === s.cur && p.unit === it.unit && p.price > 0) {
        const dev = Math.abs(it.price - p.price) * 100 / p.price;
        if (dev > 25) add({ code: 'price_dev', severity: 'warn', title: 'Narx ro‘yxatdagidan keskin farq qiladi', text: `${p.name}: ro‘yxatda ${fmtAmt(p.cur, p.price)}, sotuvda ${fmtAmt(s.cur, it.price)} (${Math.round(dev)}%)`, refs: [s.id] });
      }
    }
  }

  /* 2. Qaytarishlar */
  const returned = new Map<string, number>();
  for (const r of live(db.returns)) {
    const sumItems = r.items.reduce((a, it) => a + it.sum, 0);
    if (sumItems !== r.total) add({ code: 'ret_sum', severity: 'critical', title: 'Qaytarish summasi noto‘g‘ri', text: `Qaytarish ${fmtDateTime(r.at)}: qatorlar ${fmtAmt(r.cur, sumItems)} ≠ ${fmtAmt(r.cur, r.total)}`, refs: [r.id] });
    if (r.refund < 0 || r.refund > r.total) add({ code: 'ret_refund', severity: 'critical', title: 'Qaytarilgan pul summadan katta', text: `Qaytarish ${fmtDateTime(r.at)}: ${fmtAmt(r.cur, r.refund)} > ${fmtAmt(r.cur, r.total)}`, refs: [r.id] });
    if (!r.clientId && r.refund !== r.total) add({ code: 'ret_noclient', severity: 'critical', title: 'Mijozsiz qaytarishda pul to‘liq qaytarilmagan', text: `Qaytarish ${fmtDateTime(r.at)}`, refs: [r.id] });
    if (r.saleId) for (const it of r.items) { const k = r.saleId + '|' + it.productId; returned.set(k, (returned.get(k) || 0) + it.dona); }
  }
  const salesMap = byId(sales);
  for (const [k, n] of returned) {
    const [sid, pid] = k.split('|');
    const s = salesMap.get(sid);
    const sold = s ? s.items.filter((i) => i.productId === pid).reduce((a, i) => a + i.dona, 0) : 0;
    if (n > sold) add({ code: 'ret_over', severity: 'critical', title: 'Sotilganidan ko‘p qaytarilgan', text: `${products.get(pid)?.name || ''}: sotilgan ${sold}, qaytarilgan ${n} dona`, diff: `${n - sold} dona`, refs: [sid, ...live(db.returns).filter((r) => r.saleId === sid).map((r) => r.id)] });
  }

  /* 3. Yuklar */
  for (const l of live(db.loads)) {
    if (l.method === 'gost' || l.method === 'size') {
      const rv = l.rows.reduce((a, r) => a + r.vol, 0), rn = l.rows.reduce((a, r) => a + r.n, 0);
      if (rv !== l.vol || rn !== l.count) add({ code: 'load_rows', severity: 'critical', title: 'Yuk qatorlari yig‘indisi mos emas', text: `Yuk ${fmtDateTime(l.at)}: qatorlar ${fmtVol(rv, 3)}, ${rn} ta; yozilgan ${fmtVol(l.vol, 3)}, ${l.count} ta`, refs: [l.id] });
    }
    if (l.method === 'gost') {
      for (const r of l.rows) { const g = gostVolume(r.d, l.len); if (g === null || g * r.n !== r.vol) add({ code: 'load_gost', severity: 'critical', title: `${Raw()} hajmi GOST jadvaliga mos emas`, text: `Yuk ${fmtDateTime(l.at)}: ${r.d} sm × ${r.n} ta`, diff: g === null ? 'jadvalda yo‘q' : fmtVol(r.vol - g * r.n, 3), refs: [l.id] }); }
    }
    if (l.method === 'size') {
      for (const r of l.rows) { const pc = sizePiece(r); if (!(r.l! > 0 && r.w! > 0 && r.t! > 0) || pc * r.n !== r.vol) add({ code: 'load_size', severity: 'critical', title: `${Raw()} hajmi o‘lchamiga mos emas`, text: `Yuk ${fmtDateTime(l.at)}: ${rowText(l, r)} × ${r.n} ta`, diff: fmtVol(r.vol - pc * r.n, 3), refs: [l.id] }); }
    }
    const exp = priceByVol(l.price, l.vol);
    if (exp !== l.total) add({ code: 'load_total', severity: 'critical', title: 'Yuk summasi narx × hajmga teng emas', text: `Yuk ${fmtDateTime(l.at)}: kutilgan ${fmtAmt(l.cur, exp)}, yozilgan ${fmtAmt(l.cur, l.total)}`, diff: fmtAmt(l.cur, l.total - exp), refs: [l.id] });
    if (l.paid < 0 || l.paid > l.total) add({ code: 'load_paid', severity: 'critical', title: 'Yuk uchun to‘lov noto‘g‘ri', text: `Yuk ${fmtDateTime(l.at)}: to‘langan ${fmtAmt(l.cur, l.paid)}, summa ${fmtAmt(l.cur, l.total)}`, refs: [l.id] });
    if (!suppliers.has(l.supplierId)) add({ code: 'fk_supplier', severity: 'critical', title: 'Yuk noma’lum ta’minotchidan', text: `Yuk ${fmtDateTime(l.at)}`, refs: [l.id] });
  }

  /* 3b. Tovar kirimi: qator = narx × miqdor, jami = qatorlar, to‘lov ≤ jami */
  for (const r of live(db.receipts)) {
    let tot = 0;
    for (const it of r.items) {
      const p = products.get(it.productId);
      if (!p) { add({ code: 'fk_product', severity: 'critical', title: 'Kirimda noma’lum mahsulot', text: `Kirim ${fmtDateTime(r.at)}`, refs: [r.id] }); continue; }
      const exp = p.kind === 'goods' ? mulDivRound(it.price, it.dona, 1000) : it.price * it.dona;
      if (it.dona <= 0 || exp !== it.sum) add({ code: 'rcpt_line', severity: 'critical', title: 'Kirim qatori summasi noto‘g‘ri', text: `${p.name}: narx × miqdor = ${fmtAmt(r.cur, exp)}, yozilgan ${fmtAmt(r.cur, it.sum)}`, diff: fmtAmt(r.cur, it.sum - exp), refs: [r.id] });
      tot += it.sum;
    }
    if (tot !== r.total) add({ code: 'rcpt_total', severity: 'critical', title: 'Kirim jami qatorlar yig‘indisiga teng emas', text: `Kirim ${fmtDateTime(r.at)}: qatorlar ${fmtAmt(r.cur, tot)}, jami ${fmtAmt(r.cur, r.total)}`, diff: fmtAmt(r.cur, r.total - tot), refs: [r.id] });
    if (r.paid < 0 || r.paid > r.total) add({ code: 'rcpt_paid', severity: 'critical', title: 'Kirim uchun to‘lov noto‘g‘ri', text: `Kirim ${fmtDateTime(r.at)}: to‘langan ${fmtAmt(r.cur, r.paid)}, jami ${fmtAmt(r.cur, r.total)}`, refs: [r.id] });
    if (r.supplierId && !suppliers.has(r.supplierId)) add({ code: 'fk_supplier', severity: 'critical', title: 'Kirim noma’lum ta’minotchidan', text: `Kirim ${fmtDateTime(r.at)}`, refs: [r.id] });
    if (!r.supplierId && r.paid !== r.total) add({ code: 'rcpt_debt_nosup', severity: 'critical', title: 'Ta’minotchisiz kirimda qarz qolgan', text: `Kirim ${fmtDateTime(r.at)}: qarz hech kimga yozilmagan`, refs: [r.id] });
  }

  /* 4. To‘lovlar kursi */
  for (const [col, title] of [['clientPays', 'Mijoz to‘lovi'], ['supplierPays', 'Ta’minotchiga to‘lov']] as const) {
    for (const p of live((db as any)[col]) as any[]) {
      if (p.amt <= 0) add({ code: 'pay_neg', severity: 'critical', title: `${title} summasi noto‘g‘ri`, text: `${fmtDateTime(p.at)}: ${fmtAmt(p.cur, p.amt)}`, refs: [p.id] });
      const exp = convert(p.amt, p.cur, p.applyCur, p.rate100);
      if (exp !== p.applyAmt) add({ code: 'pay_conv', severity: 'critical', title: `${title} kurs bo‘yicha noto‘g‘ri o‘tkazilgan`, text: `${fmtDateTime(p.at)}: ${fmtAmt(p.cur, p.amt)} → kutilgan ${fmtAmt(p.applyCur, exp)}, yozilgan ${fmtAmt(p.applyCur, p.applyAmt)}`, refs: [p.id] });
    }
  }

  /* 5. Xom ashyo va partiyalar */
  for (const s of loadStats(db).values()) {
    if (s.restVol < 0 || s.restRows.some((r) => r.n < 0) || s.restCount < 0) add({ code: 'overalloc', severity: 'critical', title: `Arraga yukdagidan ko‘p ${raw()} berilgan`, text: `Yuk ${fmtDateTime(s.load.at)}: kelgan ${fmtVol(s.inVol)}, berilgan ${fmtVol(s.outVol)}`, diff: fmtVol(-s.restVol), refs: [s.load.id, ...live(db.batches).filter((b) => b.loadId === s.load.id).map((b) => b.id)] });
  }
  for (const b of live(db.batches)) if (!loadsMap.has(b.loadId)) add({ code: 'fk_load', severity: 'critical', title: 'Partiya noma’lum yukdan', text: fmtDateTime(b.at), refs: [b.id] });
  for (const st of batchStats(db).values()) {
    if (st.outVol > st.batch.vol) add({ code: 'batch_over', severity: 'critical', title: `Partiyadan ${raw()}dan ko‘p mahsulot chiqqan`, text: `Partiya ${fmtDateTime(st.batch.at)}: ${raw()} ${fmtVol(st.batch.vol)}, mahsulot ${fmtVol(st.outVol)}`, diff: fmtVol(st.outVol - st.batch.vol), refs: [st.batch.id] });
  }
  for (const o of live(db.outputs)) {
    if (!batchesMap.has(o.batchId)) add({ code: 'fk_batch', severity: 'critical', title: 'Mahsulot noma’lum partiyadan', text: fmtDateTime(o.at), refs: [o.id] });
    const p = products.get(o.productId);
    if (!p) add({ code: 'fk_product', severity: 'critical', title: 'Chiqimda noma’lum mahsulot', text: fmtDateTime(o.at), refs: [o.id] });
    else if (o.vol !== o.dona * pieceVol(p.t, p.w, p.l)) add({ code: 'out_vol', severity: 'warn', title: 'Chiqim hajmi mahsulot o‘lchamiga mos emas', text: `${p.name}: ${o.dona} dona, ${fmtVol(o.vol, 3)} (o‘lcham keyin o‘zgartirilgan bo‘lishi mumkin)`, refs: [o.id, p.id] });
  }

  /* 6. Ombor: ikki mustaqil usul bilan */
  const stock = productStock(db);
  for (const s of stock.values()) {
    if (s.dona < 0) add({ code: 'neg_stock', severity: 'critical', title: 'Ombor qoldig‘i manfiy', text: `${s.product.name}: ${fmtQ(s.product, s.dona)}. Kirim yozilmagan yoki ortiqcha sotilgan.`, diff: fmtQ(s.product, s.dona), refs: [s.product.id] });
  }
  const replay = new Map<string, number>();
  const ev: [number, string, number][] = [];
  for (const o of live(db.outputs)) ev.push([o.at, o.productId, o.dona]);
  for (const rc of live(db.receipts)) for (const it of rc.items) ev.push([rc.at, it.productId, it.dona]);
  for (const s of sales) for (const it of s.items) ev.push([s.at, it.productId, -it.dona]);
  for (const r of live(db.returns)) for (const it of r.items) ev.push([r.at, it.productId, it.dona]);
  for (const a of live(db.adjusts)) if (a.productId) ev.push([a.at, a.productId, a.dona || 0]);
  ev.sort((a, b) => a[0] - b[0]);
  for (const [, p, d] of ev) replay.set(p, (replay.get(p) || 0) + d);
  for (const s of stock.values()) {
    const r = replay.get(s.product.id) || 0;
    if (r !== s.dona) add({ code: 'stock_recon', severity: 'critical', title: 'Ombor qoldig‘i ikki usulda farq qiladi', text: `${s.product.name}: jamlama ${s.dona}, harakatlar bo‘yicha ${r} dona`, diff: `${s.dona - r} dona`, refs: [s.product.id] });
  }

  /* 7. Qarzlar: ikkinchi usul (to‘g‘ridan-to‘g‘ri yig‘indi) */
  const cb = clientBalances(db);
  const c2 = new Map<string, Bal>();
  const g2 = (m: Map<string, Bal>, id: string) => { let b = m.get(id); if (!b) { b = { UZS: 0, USD: 0 }; m.set(id, b); } return b; };
  for (const s of sales) if (s.clientId) g2(c2, s.clientId)[s.cur] += s.total - s.pays.reduce((a, p) => a + p.amt, 0);
  for (const r of live(db.returns)) if (r.clientId) g2(c2, r.clientId)[r.cur] += r.refund - r.total;
  for (const p of live(db.clientPays)) g2(c2, p.clientId)[p.applyCur] -= p.applyAmt;
  for (const [id, b] of c2) { const a = cb.get(id) || { UZS: 0, USD: 0 }; if (a.UZS !== b.UZS || a.USD !== b.USD) add({ code: 'client_recon', severity: 'critical', title: 'Mijoz qarzi ikki usulda farq qiladi', text: clients.get(id)?.name || id, diff: `${fmtAmt('UZS', a.UZS - b.UZS)}; ${fmtAmt('USD', a.USD - b.USD)}`, refs: [id] }); }
  for (const [id, b] of cb) {
    const c = clients.get(id);
    if (c?.limit && c.limit > 0) { const u = balToUZS(b, fr); if (u > c.limit) add({ code: 'debt_limit', severity: 'warn', title: 'Nasiya chegarasidan oshdi', text: `${c.name}: qarz ${fmtUZS(u)}, chegara ${fmtUZS(c.limit)}`, diff: fmtUZS(u - c.limit), refs: [id] }); }
    if (b.UZS < 0 || b.USD < 0) add({ code: 'client_prepaid', severity: 'warn', title: 'Mijozning oldindan to‘lovi (manfiy qarz)', text: `${clients.get(id)?.name || id}: ${fmtAmt('UZS', b.UZS)}; ${fmtAmt('USD', b.USD)}. Ortiqcha to‘lov yoki noto‘g‘ri yozuv bo‘lishi mumkin.`, refs: [id] });
  }
  const sb = supplierBalances(db);
  const s2 = new Map<string, Bal>();
  for (const l of live(db.loads)) g2(s2, l.supplierId)[l.cur] += priceByVol(l.price, l.vol) - l.paid;
  for (const r of live(db.receipts)) if (r.supplierId) g2(s2, r.supplierId)[r.cur] += r.items.reduce((a, it) => a + it.sum, 0) - r.paid;
  for (const p of live(db.supplierPays)) g2(s2, p.supplierId)[p.applyCur] -= p.applyAmt;
  for (const [id, b] of s2) { const a = sb.get(id) || { UZS: 0, USD: 0 }; if (a.UZS !== b.UZS || a.USD !== b.USD) add({ code: 'supplier_recon', severity: 'critical', title: 'Ta’minotchi qarzi yuklar summasiga mos emas', text: suppliers.get(id)?.name || id, diff: `${fmtAmt('UZS', a.UZS - b.UZS)}; ${fmtAmt('USD', a.USD - b.USD)}`, refs: [id] }); }

  /* 8. Kassa va bank */
  const t = tills(db);
  for (const [till, name] of [['cash', 'Naqd kassa'], ['bank', 'Bank']] as const) for (const c of ['UZS', 'USD'] as Cur[]) {
    if (t[till][c] < 0) add({ code: 'neg_till', severity: 'warn', title: `${name} qoldig‘i manfiy`, text: `${name} (${c === 'UZS' ? 'so‘m' : '$'}): ${fmtAmt(c, t[till][c])}. Kirim yoki boshlang‘ich qoldiq yozilmagan bo‘lishi mumkin.`, diff: fmtAmt(c, t[till][c]), refs: [till + c] });
  }
  for (const k of live(db.cashCounts)) if (k.diff !== 0) add({ code: 'count_diff', severity: Math.abs(convert(k.diff, k.cur, 'UZS', fr)) >= 100_000 ? 'critical' : 'warn', title: 'Kassa sanog‘ida farq', text: `${fmtDateTime(k.at)}: hisob bo‘yicha ${fmtAmt(k.cur, k.expected)}, sanaldi ${fmtAmt(k.cur, k.counted)}`, diff: fmtAmt(k.cur, k.diff), refs: [k.id] });

  /* 9. Takroriy amallar (bir xil foydalanuvchi, bir xil summa, 2 daqiqa ichida) */
  const dupKey = (col: string, d: any) => {
    if (col === 'sales') return [d.clientId || '-', d.cur, d.total, d.items.map((i: any) => i.productId + ':' + i.dona).join(',')].join('|');
    if (col === 'loads') return [d.supplierId, d.vol, d.total].join('|');
    if (col === 'clientPays') return [d.clientId, d.cur, d.amt].join('|');
    if (col === 'supplierPays') return [d.supplierId, d.cur, d.amt].join('|');
    if (col === 'expenses') return [d.cat, d.cur, d.amt].join('|');
    if (col === 'outputs') return [d.batchId, d.productId, d.dona].join('|');
    return '';
  };
  for (const col of ['sales', 'loads', 'clientPays', 'supplierPays', 'expenses', 'outputs']) {
    const arr = live((db as any)[col]) as any[];
    const last = new Map<string, any>();
    for (const d of arr) {
      const k = d.by + '#' + dupKey(col, d);
      const prev = last.get(k);
      if (prev && Math.abs(d.at - prev.at) <= 120_000) add({ code: 'dup', severity: 'warn', title: 'Takroriy amal bo‘lishi mumkin', text: `${fmtDateTime(d.at)}: bir xil amal 2 daqiqa ichida ikki marta (${col})`, refs: [prev.id, d.id] });
      last.set(k, d);
    }
  }

  /* 10. Kurs */
  const rates = live(db.rates).slice().sort((a, b) => a.at - b.at);
  for (let i = 1; i < rates.length; i++) {
    const a = rates[i - 1].rate100, b = rates[i].rate100;
    if (a && Math.abs(b - a) * 100 > a * 5) add({ code: 'rate_jump', severity: 'warn', title: 'Kurs keskin o‘zgardi (5% dan ko‘p)', text: `${fmtDateTime(rates[i].at)}: ${a / 100} dan ${b / 100} ga`, refs: [rates[i].id] });
  }

  /* 11. Sana va bekor qilish */
  for (const col of ['sales', 'loads', 'clientPays', 'supplierPays', 'expenses', 'outputs', 'batches', 'returns', 'salaryPays']) {
    for (const d of (db as any)[col] as any[]) {
      if (d.at > now + 3600_000) add({ code: 'future', severity: 'warn', title: 'Kelajak sanasi bilan yozilgan amal', text: `${fmtDateTime(d.at)} (${col})`, refs: [d.id] });
      if (d.void && !(d.voidReason || '').trim()) add({ code: 'void_reason', severity: 'warn', title: 'Bekor qilish sababi yozilmagan', text: `${col}: ${fmtDateTime(d.at)}`, refs: [d.id] });
    }
  }

  /* 12. Yopilgan kunlar: saqlangan snapshot bilan qayta hisob */
  for (const a of live(db.audits)) {
    const end = parseDayKey(a.day) + DAY - 1;
    if (a.at <= end || a.day === day || !a.closing) continue;
    const now2 = closingAt(db, end);
    const diffs = Object.keys(CLOSE_LABEL).filter((k) => typeof a.closing[k] === 'number' && (now2 as any)[k] !== a.closing[k]);
    if (diffs.length) {
      const changed: string[] = [];
      for (const col of ['sales', 'loads', 'clientPays', 'supplierPays', 'expenses', 'outputs', 'batches', 'returns', 'salaryPays', 'adjusts', 'transfers']) for (const d of (db as any)[col] as any[]) if (d.at <= end && d.v > a.at) changed.push(d.id);
      add({ code: 'closed_changed', severity: 'critical', day: a.day, title: `${a.day} kuni yopilgandan keyin o‘zgartirilgan`, text: diffs.map((k) => `${CLOSE_LABEL[k][0]}: ${CLOSE_LABEL[k][1](a.closing[k])} → ${CLOSE_LABEL[k][1]((now2 as any)[k])}`).join('; '), refs: changed.slice(0, 20) });
    }
  }

  /* Kun yakunlari */
  const from = parseDayKey(day), to = from + DAY - 1;
  const cg = cogs(db);
  const pr = profit(db, from, to, cg);
  const closing = closingAt(db, Math.min(to, now));
  const cashIn = { UZS: 0, USD: 0 }, cashOut = { UZS: 0, USD: 0 };
  const tBefore = tills(db, from - 1), tAfter = tills(db, to);
  for (const c of ['UZS', 'USD'] as Cur[]) { const d = tAfter.cash[c] + tAfter.bank[c] - tBefore.cash[c] - tBefore.bank[c]; if (d >= 0) cashIn[c] = d; else cashOut[c] = -d; }
  const totals: Record<string, number> = {
    revenue: pr.revenue, cogs: pr.cogs, gross: pr.gross, expenses: pr.expenses, payroll: pr.payroll, tax: pr.tax, net: pr.net, sales: pr.salesCount,
    purchases: live(db.loads).filter((l) => l.at >= from && l.at <= to).reduce((a, l) => a + convert(l.total, l.cur, 'UZS', l.rate100 || fr), 0)
      + live(db.receipts).filter((r) => r.at >= from && r.at <= to).reduce((a, r) => a + convert(r.total, r.cur, 'UZS', r.rate100 || fr), 0),
    netFlowUZS: cashIn.UZS - cashOut.UZS, netFlowUSD: cashIn.USD - cashOut.USD,
    invValue: inventoryValue(db, cg).total
  };
  const crit = F.some((f) => f.severity === 'critical');
  return { day, findings: F, totals, closing, checks: CHECKS.length, status: crit ? 'critical' : F.length ? 'warn' : 'ok' };
}

/** Audit natijasini nomuvofiqliklar ro‘yxatiga qo‘shish (bazaga yozish uchun tayyorlaydi; hech narsani o‘chirmaydi) */
export function mergeIssues(existing: Issue[], findings: Finding[], now = Date.now()): { create: Partial<Issue>[]; update: { id: string; patch: Partial<Issue> }[] } {
  const ex = new Map(existing.map((i) => [i.id, i]));
  const seen = new Set<string>();
  const create: Partial<Issue>[] = [], update: { id: string; patch: Partial<Issue> }[] = [];
  for (const f of findings) {
    const id = findingId(f);
    if (seen.has(id)) continue;
    seen.add(id);
    const cur = ex.get(id);
    if (!cur) create.push({ id, code: f.code, severity: f.severity, title: f.title, text: f.text, diff: f.diff, refs: f.refs, day: f.day, status: 'open', seenAt: now, gone: false });
    else if (cur.status === 'open' && (cur.gone || cur.text !== f.text)) update.push({ id, patch: { gone: false, text: f.text, diff: f.diff, seenAt: now } });
  }
  for (const i of existing) if (i.status === 'open' && !i.gone && !seen.has(i.id)) update.push({ id: i.id, patch: { gone: true } });
  return { create, update };
}

export type { AuditRun };
export { startOfDay };
