/* Namuna (sinov) ma’lumotlari: ilovani bo‘sh holda emas, tayyor misol bilan ko‘rish uchun.
   Hamma yozuv "demo: true" belgisi bilan yoziladi va qayta ishga tushirishda doim o‘chadi
   (hatto "mahsulotlar saqlansin" tanlansa ham — faqat namunalari o‘chadi, o‘zingiz qo‘shganlari qoladi).
   Ichida: yog‘och mahsulotlari (arrachi haqi 1 metr uchun), qurilish mollari (o‘z birligi bilan),
   kesish standarti, narxi har xil 2 ta yuk (partiyalar alohida turishini ko‘rsatish uchun), tovar kirimlari,
   standart bo‘yicha arralash, sotuvlar, nasiya to‘lovi va harajat. */
import { db, putMany, update, uid } from './store';
import { currentRate, qtyFrom, lineSum } from '../domain/calc';
import { pieceVol, priceByVol } from '../lib/num';
import { DAY } from '../lib/dates';
import type { Product, Col } from './types';

export const hasDemo = () => (['products', 'loads', 'sales'] as Col[]).some((c) => (db.value[c] as any[]).some((d) => d.demo));

/** Namuna ma’lumotlarini yuklash. Qaytaradi: yozuvlar soni */
export async function loadDemo(): Promise<number> {
  const s = db.value.settings.find((x) => x.id === 'main');
  const rate100 = currentRate(db.value) || 1_280_000;
  const species = s?.species?.[0] || 'Qarag‘ay';
  const cat = (s?.expenseCats || []).find((c) => /elektr/i.test(c)) || s?.expenseCats?.[0] || 'Boshqa';
  const now = Date.now();
  const ago = (days: number, h = 10) => { const d = new Date(now - days * DAY); d.setHours(h, 15, 0, 0); return Math.min(now - 60_000, d.getTime()); };
  const items: { col: Col; doc: Record<string, any> }[] = [];
  const add = (col: Col, doc: Record<string, any>) => { const d = { id: uid(), ...doc, demo: true }; items.push({ col, doc: d }); return d; };

  // Ma’lumotnomalar
  const mach = add('machines', { name: 'Lentali arra №1', kind: 'Lentali', active: true });
  const emp = add('employees', { name: 'Anvar (arrachi)', phone: '+998 90 000 00 01', position: 'Arrachi', pay: 'ishbay', rate: 0, basis: 'product', active: true });
  const supW = add('suppliers', { name: 'Sibir yog‘och (namuna)', phone: '+998 90 000 00 02', active: true });
  const supG = add('suppliers', { name: 'Qurilish bozori (namuna)', phone: '+998 90 000 00 03', active: true });
  const cli = add('clients', { name: 'Karim aka (namuna mijoz)', phone: '+998 90 000 00 04', address: 'Farg‘ona', active: true });

  const wood = (name: string, t: number, w: number, l: number, unit: Product['unit'], price: number, payRate: number) =>
    add('products', { name, kind: 'wood', cat: 'Yog‘och', t, w, l, species, unit, price, cur: 'UZS', sawPay: { unit: 'metr', rate: payRate }, min: 10, active: true }) as unknown as Product;
  const taxta = wood('Taxta 25×150, 6 m', 25, 150, 6000, 'm3', 3_800_000, 300);
  const brus = wood('Brus 50×50, 6 m', 50, 50, 6000, 'm3', 3_600_000, 400);
  const goods = (name: string, spec: string, g: Record<string, any>, price: number, cost: number, min: number) =>
    add('products', { name, spec, kind: 'goods', cat: 'Qurilish mollari', t: 0, w: 0, l: 0, unit: 'q', price, cur: 'UZS', cost, min, active: true, ...g }) as unknown as Product;
  const sement = goods('Sement', 'M400, 50 kg', { gunit: 'qop', gram: 50_000 }, 65_000, 55_000, 20_000);
  const mix = goods('Mix', '100 mm', { gunit: 'kg' }, 22_000, 18_000, 10_000);
  const sim = goods('Bog‘lovchi sim', '1,2 mm', { gunit: 'boshqa', ulabel: 'bog‘', udec: 0 }, 35_000, 28_000, 5_000);

  // Kesish standarti: 1 dona 6 m, 15×15 sm yog‘ochdan 4 ta taxta + 1 ta brus
  const std = add('standards', { name: '15×15 sm, 6 m → 4 Taxta + 1 Brus', l: 6000, w: 150, t: 150, species, outs: [{ productId: taxta.id, n: 4 }, { productId: brus.id, n: 1 }], note: 'Namuna standart', active: true });

  // 2 ta yuk: narxi har xil — taxta va brus partiyalari alohida turadi
  const piece = pieceVol(150, 150, 6000);
  const mkLoad = (days: number, n: number, price: number, paid: number, truck: string) => {
    const vol = n * piece, total = priceByVol(price, vol);
    return add('loads', { at: ago(days, 9), supplierId: supW.id, truck, driver: 'Haydovchi', species, len: 6000, method: 'size', rows: [{ d: 1, n, vol, l: 6000, w: 150, t: 150 }], count: n, vol, price, cur: 'UZS', total, rate100, paid: Math.min(paid, total), payMethod: 'naqd', note: 'Namuna yuk' });
  };
  const l1 = mkLoad(9, 40, 2_200_000, 10_000_000, '40 A 123 BC');
  const l2 = mkLoad(3, 30, 2_450_000, 99_000_000, '40 B 456 CD');

  // Tovar kirimi: sement ikki marta, narxi o‘zgargan (yangi partiya)
  const rc = (days: number, lines: [Product, number, number][], loadId?: string) => {
    const its = lines.map(([p, q, price]) => ({ productId: p.id, dona: q * 1000, price, sum: price * q }));
    const total = its.reduce((a, x) => a + x.sum, 0);
    add('receipts', { at: ago(days, 11), supplierId: supG.id, ...(loadId ? { loadId } : {}), items: its, cur: 'UZS', total, rate100, paid: total, payMethod: 'naqd', note: 'Namuna kirim' });
  };
  rc(8, [[sement, 100, 55_000], [mix, 50, 18_000], [sim, 30, 28_000]]);
  rc(2, [[sement, 60, 58_000]], l2.id);

  // Standart bo‘yicha arralash (bir qadamda: partiya + tayyor mahsulot)
  const cut = (days: number, load: any, count: number, outs: [Product, number][]) => {
    const at = ago(days, 15), vol = count * piece;
    const b = add('batches', { at, loadId: load.id, machineId: mach.id, workers: [emp.id], rows: [{ d: 1, n: count, vol, l: 6000, w: 150, t: 150 }], count, vol, status: 'done', doneAt: at, stdId: std.id });
    for (const [p, dona] of outs) add('outputs', { at, batchId: b.id, machineId: mach.id, productId: p.id, dona, vol: dona * pieceVol(p.t, p.w, p.l), workers: [emp.id] });
  };
  cut(8, l1, 20, [[taxta, 80], [brus, 19]]);   // brus rejadan 1 ta kam chiqdi
  cut(2, l2, 10, [[taxta, 40], [brus, 10]]);

  // Sotuvlar
  const line = (p: Product, unit: 'dona' | 'm3' | 'metr' | 'q', qty: number) => {
    const q = p.kind === 'goods' ? { dona: qty * 1000, vol: 0, len: 0 } : qtyFrom(p, unit, qty);
    return { productId: p.id, dona: q.dona, vol: q.vol, len: q.len, unit: p.unit, price: p.price, sum: lineSum(p.unit, p.price, q) };
  };
  const sale = (days: number, clientId: string | null, its: ReturnType<typeof line>[], paid: number, method: string, clientName = '') => {
    const total = its.reduce((a, x) => a + x.sum, 0), pay = Math.min(paid, total);
    add('sales', { at: ago(days, 13), clientId, clientName, items: its, cur: 'UZS', total, discount: 0, rate100, pays: pay ? [{ method, amt: pay }] : [], debt: total - pay, ...(total > pay ? { due: ago(days, 13) + 14 * DAY } : {}), note: 'Namuna sotuv' });
  };
  sale(6, cli.id, [line(taxta, 'dona', 30), line(sement, 'q', 20)], 3_000_000, 'naqd');
  sale(1, null, [line(brus, 'dona', 5), line(mix, 'q', 10), line(sim, 'q', 4)], 99_000_000, 'karta', 'Xaridor');

  add('clientPays', { at: ago(2, 16), clientId: cli.id, cur: 'UZS', amt: 500_000, method: 'naqd', rate100, applyCur: 'UZS', applyAmt: 500_000, note: 'Namuna to‘lov' });
  add('expenses', { at: ago(4, 18), cat, cur: 'UZS', amt: 450_000, method: 'naqd', rate100, note: 'Namuna harajat' });

  await putMany(items);
  const cu = s?.customUnits || [];
  await update('settings', 'main', { demoAt: now, ...(cu.some((u) => u.label === 'bog‘') ? {} : { customUnits: [...cu, { label: 'bog‘', dec: 0 }] }) });
  return items.length;
}
