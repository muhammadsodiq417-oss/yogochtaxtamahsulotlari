/* Tannarx partiyalari, kesish standarti va qayta ishga tushirish ruxsati */
import { describe, it, expect } from 'vitest';
import { emptyDB } from '../src/data/store';
import { lotState, liveLots, lotPrice, lotAlerts, lotUnitCost, costFor } from '../src/domain/lots';
import { cogs } from '../src/domain/finance';
import { stdPiece, stdOutVol, stdPay, stdFits, stdReport, stdAutoName, stdInText } from '../src/domain/standards';
import { outputPay } from '../src/domain/calc';
import { canRestart, canPage, isBoss, can } from '../src/data/perm';
import type { DB } from '../src/data/types';

const T0 = new Date(2026, 11, 2, 9, 0).getTime();
const D = 86_400_000;
const b = (id: string, at = T0, extra: any = {}) => ({ id, at, v: at, by: 'u1', byName: 'Aziz', dev: 'd1', ...extra });
const PIECE = 150 * 150 * 6000;           // 1 dona 6 m, 15×15 sm = 0,135 m³
const TAXTA = 25 * 150 * 6000;            // 0,0225 m³
const BRUS = 50 * 50 * 6000;              // 0,015 m³

function fixture(): DB {
  const db = emptyDB();
  db.settings.push(b('main', T0 - 30 * D, { brandName: 'Sinov', species: ['Qarag‘ay'], expenseCats: [], lockMinutes: 10, defaultCur: 'UZS' }) as any);
  db.rates.push(b('r1', T0 - 30 * D, { rate100: 1_280_000 }) as any);
  db.machines.push(b('m1', T0 - 30 * D, { name: 'Lenta', kind: 'Lentali', active: true }) as any);
  db.products.push(
    b('tx', T0 - 30 * D, { name: 'Taxta', kind: 'wood', t: 25, w: 150, l: 6000, unit: 'm3', price: 3_800_000, cur: 'UZS', sawPay: { unit: 'metr', rate: 300 }, active: true }) as any,
    b('br', T0 - 30 * D, { name: 'Brus', kind: 'wood', t: 50, w: 50, l: 6000, unit: 'm3', price: 3_600_000, cur: 'UZS', sawPay: { unit: 'metr', rate: 400 }, active: true }) as any,
    b('se', T0 - 30 * D, { name: 'Sement', spec: 'M400', kind: 'goods', gunit: 'qop', unit: 'q', price: 65_000, cur: 'UZS', t: 0, w: 0, l: 0, active: true }) as any,
  );
  db.standards.push(b('st1', T0 - 30 * D, { name: '15×15 → 4 Taxta + 1 Brus', l: 6000, w: 150, t: 150, outs: [{ productId: 'tx', n: 4 }, { productId: 'br', n: 1 }], active: true }) as any);
  // 2 yuk: 2,2 mln va 2,45 mln so‘m / m³ (11,4% qimmat) — taxta partiyalari alohida
  db.loads.push(
    b('L1', T0 - 9 * D, { supplierId: 's1', species: 'Qarag‘ay', len: 6000, method: 'size', rows: [{ d: 1, n: 40, vol: 40 * PIECE, l: 6000, w: 150, t: 150 }], count: 40, vol: 40 * PIECE, price: 2_200_000, cur: 'UZS', total: 11_880_000, rate100: 1_280_000, paid: 0 }) as any,
    b('L2', T0 - 3 * D, { supplierId: 's1', species: 'Qarag‘ay', len: 6000, method: 'size', rows: [{ d: 1, n: 30, vol: 30 * PIECE, l: 6000, w: 150, t: 150 }], count: 30, vol: 30 * PIECE, price: 2_450_000, cur: 'UZS', total: 9_922_500, rate100: 1_280_000, paid: 0 }) as any,
  );
  // Standart bo‘yicha arralash: 20 dona L1 dan, 10 dona L2 dan
  db.batches.push(
    b('B1', T0 - 8 * D, { loadId: 'L1', machineId: 'm1', workers: ['e1'], rows: [{ d: 1, n: 20, vol: 20 * PIECE }], count: 20, vol: 20 * PIECE, status: 'done', doneAt: T0 - 8 * D, stdId: 'st1' }) as any,
    b('B2', T0 - 2 * D, { loadId: 'L2', machineId: 'm1', workers: ['e1'], rows: [{ d: 1, n: 10, vol: 10 * PIECE }], count: 10, vol: 10 * PIECE, status: 'done', doneAt: T0 - 2 * D, stdId: 'st1' }) as any,
  );
  db.outputs.push(
    b('o1', T0 - 8 * D, { batchId: 'B1', machineId: 'm1', productId: 'tx', dona: 80, vol: 80 * TAXTA, workers: ['e1'] }) as any,
    b('o2', T0 - 8 * D, { batchId: 'B1', machineId: 'm1', productId: 'br', dona: 19, vol: 19 * BRUS, workers: ['e1'] }) as any,
    b('o3', T0 - 2 * D, { batchId: 'B2', machineId: 'm1', productId: 'tx', dona: 40, vol: 40 * TAXTA, workers: ['e1'] }) as any,
    b('o4', T0 - 2 * D, { batchId: 'B2', machineId: 'm1', productId: 'br', dona: 10, vol: 10 * BRUS, workers: ['e1'] }) as any,
  );
  // Sement: 100 qop × 55 000, keyin 60 qop × 58 000 (5,45% qimmat — yangi partiya)
  db.receipts.push(
    b('R1', T0 - 8 * D, { supplierId: 's1', cur: 'UZS', rate100: 1_280_000, paid: 5_500_000, total: 5_500_000, items: [{ productId: 'se', dona: 100_000, price: 55_000, sum: 5_500_000 }] }) as any,
    b('R2', T0 - 2 * D, { supplierId: 's1', loadId: 'L2', cur: 'UZS', rate100: 1_280_000, paid: 3_480_000, total: 3_480_000, items: [{ productId: 'se', dona: 60_000, price: 58_000, sum: 3_480_000 }] }) as any,
  );
  return db;
}

describe('Tannarx partiyalari', () => {
  it('narxi farq qilgan kirim alohida partiya ochadi, eskisi qolganda ikkalasi ko‘rinadi', () => {
    const db = fixture();
    const st = lotState(db);
    const tx = liveLots(st, 'tx');
    expect(tx.length).toBe(2);
    expect(tx[0].qty).toBe(80);
    expect(tx[1].qty).toBe(40);
    // L1 partiya tannarxi: 20 dona × 0,135 m³ × 2,2 mln = 5 940 000, hajmga mutanosib taqsimlanadi
    const b1 = 5_940_000, outVol1 = 80 * TAXTA + 19 * BRUS;
    expect(tx[0].val).toBe(Math.round((b1 * 80 * TAXTA) / outVol1));
    expect(liveLots(st, 'se').length).toBe(2);
    expect(lotUnitCost(liveLots(st, 'se')[0], true)).toBe(55_000);
    expect(lotUnitCost(liveLots(st, 'se')[1], true)).toBe(58_000);
  });

  it('farq 0,5% gacha bo‘lsa bitta partiyaga qo‘shiladi (o‘rtacha tannarx)', () => {
    const db = fixture();
    db.receipts.push(b('R3', T0 - D, { supplierId: 's1', cur: 'UZS', rate100: 1_280_000, paid: 0, total: 1_160_200, items: [{ productId: 'se', dona: 20_000, price: 58_010, sum: 1_160_200 }] }) as any);
    const lv = liveLots(lotState(db), 'se');
    expect(lv.length).toBe(2);
    expect(lv[1].qty).toBe(80_000);
  });

  it('sotuv tanlangan partiyadan oladi, yetmasa eskisidan (FIFO); eski tugagach ogohlantirish yo‘qoladi', () => {
    const db = fixture();
    db.sales.push(b('S1', T0, { clientId: null, cur: 'UZS', rate100: 1_280_000, discount: 0, total: 0, debt: 0, pays: [], items: [{ productId: 'tx', dona: 10, vol: 10 * TAXTA, len: 60_000, unit: 'm3', price: 4_000_000, sum: 900_000, lot: 'o3' }] }) as any);
    let lv = liveLots(lotState(db), 'tx');
    expect(lv.map((l) => l.qty)).toEqual([80, 30]);
    db.sales.push(b('S2', T0 + 1, { clientId: null, cur: 'UZS', rate100: 1_280_000, discount: 0, total: 0, debt: 0, pays: [], items: [{ productId: 'tx', dona: 80, vol: 80 * TAXTA, len: 0, unit: 'm3', price: 3_800_000, sum: 0 }] }) as any);
    lv = liveLots(lotState(db), 'tx');
    expect(lv.length).toBe(1);
    expect(lotAlerts(db).some((a) => a.productId === 'tx')).toBe(false);
    expect(lotAlerts(db).some((a) => a.productId === 'se')).toBe(true);
  });

  it('sotilgan mahsulot tannarxi partiya bo‘yicha, finance.cogs bilan bir xil', () => {
    const db = fixture();
    db.sales.push(b('S1', T0, { clientId: null, cur: 'UZS', rate100: 1_280_000, discount: 0, total: 0, debt: 0, pays: [], items: [{ productId: 'se', dona: 10_000, vol: 0, len: 0, unit: 'q', price: 70_000, sum: 700_000, lot: 'R2' }] }) as any);
    const st = lotState(db);
    expect(st.saleCogs.get('S1')).toBe(580_000);      // yangi partiyadan: 10 × 58 000
    expect(cogs(db).saleCogs.get('S1')).toBe(580_000);
    expect(liveLots(st, 'se').map((l) => l.qty)).toEqual([100_000, 50_000]);
  });

  it('partiya narxi: yangisi — mahsulot narxi, eskisi — alohida belgilangan', () => {
    const db = fixture();
    const lv = liveLots(lotState(db), 'se');
    const p = { price: 70_000, lotPrice: { [lv[0].id]: 65_000 } };
    expect(lotPrice(p, lv[0], false)).toBe(65_000);
    expect(lotPrice(p, lv[1], true)).toBe(70_000);
    expect(lotPrice({ price: 70_000 }, lv[0], false)).toBe(70_000);
    const a = lotAlerts(db).find((x) => x.productId === 'tx')!;
    expect(a.diffBp).toBe(Math.round(((2_450_000 - 2_200_000) * 10_000) / 2_200_000));
  });
});

describe('Kesish standarti', () => {
  it('hajm, chiqim va arrachi haqi (1 metr uchun)', () => {
    const db = fixture();
    const pm = new Map(db.products.map((p) => [p.id, p]));
    const s = db.standards[0];
    expect(stdPiece(s)).toBe(PIECE);
    expect(stdOutVol(s, pm)).toBe(4 * TAXTA + BRUS);
    // 4 taxta × 6 m × 300 + 1 brus × 6 m × 400 = 7 200 + 2 400
    expect(stdPay(s, pm)).toBe(9_600);
    expect(outputPay({ dona: 4, vol: 4 * TAXTA }, pm.get('tx'))).toBe(7_200);
    expect(stdInText(s)).toBe('6 m · 15×15 sm');
    expect(stdAutoName(s, pm)).toBe('6 m · 15×15 sm → 4 Taxta + 1 Brus');
    expect(stdFits(s, { l: 6000, w: 150, t: 150 })).toBe(true);
    expect(stdFits(s, { l: 6000, w: 200, t: 150 })).toBe(false);
  });

  it('hisobot: bitta yog‘ochdan reja va haqiqatda nechtadan chiqdi', () => {
    const rep = stdReport(fixture(), T0 - 30 * D, T0);
    expect(rep.length).toBe(1);
    const r = rep[0];
    expect(r.inCount).toBe(30);
    const tx = r.outs.find((o) => o.productId === 'tx')!, br = r.outs.find((o) => o.productId === 'br')!;
    expect([tx.plan, tx.fact, tx.perFact]).toEqual([120, 120, 4]);
    expect([br.plan, br.fact, br.perFact]).toEqual([30, 29, 0.97]);
    expect(r.yieldPct).toBeCloseTo((120 * TAXTA + 29 * BRUS) / (30 * PIECE), 6);
  });
});

describe('Qayta ishga tushirish va dasturchi roli', () => {
  it('egasi — 1 marta (haqiqiy ishgacha), dasturchi — har doim', () => {
    expect(canRestart('egasi', false)).toBe(true);
    expect(canRestart('egasi', true)).toBe(false);
    expect(canRestart('dasturchi', true)).toBe(true);
    expect(canRestart('dasturchi', false)).toBe(true);
    expect(canRestart('menejer', false)).toBe(false);
  });
  it('dasturchi hamma bo‘limni ko‘radi va boshqaradi, foydalanuvchilarni esa faqat egasi', () => {
    expect(isBoss('dasturchi')).toBe(true);
    expect(canPage('dasturchi', 'reports')).toBe(true);
    expect(can('dasturchi', 'sales')).toBe(true);
    expect(can('dasturchi', 'users')).toBe(false);
    expect(can('arrachi', 'standards')).toBe(true);
    expect(can('sotuvchi', 'standards')).toBe(false);
  });
});

describe('Sotuvchi uchun tannarx chegarasi (costFor)', () => {
  it('sotuvdagidek: avval tanlangan partiyadan, keyin eskisidan; holat o‘zgarmaydi', () => {
    const st = lotState(fixture());
    // Sement: 100 qop × 55 000 (eski), 60 qop × 58 000 (yangi)
    expect(costFor(st, 'se', 1_000)).toBe(55_000);
    expect(costFor(st, 'se', 2_000, liveLots(st, 'se')[1].id)).toBe(116_000);
    expect(costFor(st, 'se', 101_000)).toBe(5_500_000 + 58_000);   // eski tugab, 1 qop yangisidan
    expect(liveLots(st, 'se')[0].qty).toBe(100_000);                  // hech narsa sarflanmadi
    expect(costFor(st, 'yoq', 5)).toBe(0);
  });
});
