import { describe, it, expect } from 'vitest';
import { emptyDB } from '../src/data/store';
import { loadStats, batchStats, productStock, clientBalances, supplierBalances, overdue, payroll, qtyFrom, lineSum, hourly, currentRate, rateAt, flowTotals, cashflow, sumBy } from '../src/domain/calc';
import { gostVolume } from '../src/lib/gost';
import { M3, parseDec } from '../src/lib/num';
import type { DB } from '../src/data/types';

const T0 = new Date(2026, 10, 30, 8, 0).getTime(); // 30-noyabr 08:00
const H = 3_600_000;
const base = (id: string, at = T0) => ({ id, at, v: at, by: 'u1', dev: 'd1' });
const gv = (d: number, n: number) => ({ d, n, vol: n * gostVolume(d, 6000)! });

function fixture(): DB {
  const db = emptyDB();
  db.rates.push({ ...base('r1', T0 - 86400000), rate100: 1276000 } as any, { ...base('r2', T0), rate100: 1279000 } as any);
  db.products.push(
    { ...base('p1'), name: 'Taxta 25×150×6000', t: 25, w: 150, l: 6000, unit: 'm3', price: 3_950_000, cur: 'UZS', active: true } as any,
    { ...base('p2'), name: 'Brus 100×100×6000', t: 100, w: 100, l: 6000, unit: 'm3', price: 4_100_000, cur: 'UZS', active: true } as any
  );
  db.suppliers.push({ ...base('s1'), name: 'Ural Taiga', active: true } as any);
  db.clients.push({ ...base('c1'), name: 'Akmal Qurilish', active: true } as any);
  const rows = [gv(18, 30), gv(22, 44), gv(26, 38), gv(30, 18)];
  db.loads.push({ ...base('l1', T0 - H), supplierId: 's1', species: 'Qarag‘ay', len: 6000, method: 'gost', rows, count: 130, vol: 42_320_000_000, price: 12800, cur: 'USD', total: 541696, rate100: 1279000, paid: 300000 } as any);
  db.employees.push(
    { ...base('e1', new Date(2026, 10, 1).getTime()), name: 'Dilshod', pay: 'ishbay', rate: 45000, basis: 'm3_log', active: true } as any,
    { ...base('e2', new Date(2026, 10, 1).getTime()), name: 'Sardor', pay: 'ishbay', rate: 45000, basis: 'm3_log', active: true } as any,
    { ...base('e3', new Date(2026, 10, 1).getTime()), name: 'Bobur', pay: 'kunbay', rate: 150000, active: true } as any,
    { ...base('e4', new Date(2026, 10, 1).getTime()), name: 'Nodira', pay: 'oylik', rate: 4_500_000, active: true } as any
  );
  // 1-partiya: 10 dona d26 (3,90 m³) — yakunlangan; 2-partiya: 2 dona d30 — arrada
  db.batches.push(
    { ...base('b1', T0 + H), loadId: 'l1', machineId: 'm1', workers: ['e1', 'e2'], rows: [gv(26, 10)], count: 10, vol: 3_900_000_000, status: 'done', doneAt: T0 + 3 * H } as any,
    { ...base('b2', T0 + 4 * H), loadId: 'l1', machineId: 'm1', workers: ['e1'], rows: [gv(30, 2)], count: 2, vol: 1_040_000_000, status: 'open' } as any
  );
  db.outputs.push(
    { ...base('o1', T0 + 2 * H), batchId: 'b1', machineId: 'm1', productId: 'p1', dona: 100, vol: 100 * 22_500_000, workers: ['e1', 'e2'] } as any,
    { ...base('o2', T0 + 3 * H), batchId: 'b1', machineId: 'm1', productId: 'p2', dona: 4, vol: 4 * 60_000_000, workers: ['e1', 'e2'] } as any
  );
  db.sales.push({ ...base('sa1', T0 + 5 * H), clientId: 'c1', items: [{ productId: 'p1', dona: 40, vol: 900_000_000, len: 240_000, unit: 'm3', price: 3_950_000, sum: 3_555_000 }], cur: 'UZS', total: 3_555_000, discount: 0, rate100: 1279000, pays: [{ method: 'naqd', amt: 1_000_000 }], debt: 2_555_000, due: T0 - 86400000 } as any);
  db.returns.push({ ...base('rt1', T0 + 6 * H), clientId: 'c1', saleId: 'sa1', items: [{ productId: 'p1', dona: 2, vol: 45_000_000, price: 3_950_000, sum: 177_750, unit: 'm3', len: 12000 }], cur: 'UZS', total: 177_750, rate100: 1279000, refund: 0 } as any);
  db.clientPays.push({ ...base('cp1', T0 + 7 * H), clientId: 'c1', cur: 'USD', amt: 10000, method: 'naqd', rate100: 1279000, applyCur: 'UZS', applyAmt: 1_279_000 } as any);
  db.supplierPays.push({ ...base('spay1', T0 + 7 * H), supplierId: 's1', cur: 'USD', amt: 100000, method: 'otkazma', rate100: 1279000, applyCur: 'USD', applyAmt: 100000 } as any);
  db.attendance.push({ ...base('a1'), day: '2026-11-29', empId: 'e3', part: 1 } as any, { ...base('a2'), day: '2026-11-30', empId: 'e3', part: 0.5 } as any);
  db.salaryPays.push({ ...base('sp1', T0), empId: 'e3', kind: 'avans', amt: 100_000, method: 'naqd' } as any, { ...base('sp2', T0), empId: 'e1', kind: 'bonus', amt: 20_000, method: 'naqd' } as any);
  db.expenses.push({ ...base('x1', T0 + H), cat: 'Elektr energiya', cur: 'UZS', amt: 450_000, method: 'naqd', rate100: 1279000 } as any);
  return db;
}

describe('kurs', () => {
  it('oxirgi kurs va vaqt bo‘yicha', () => {
    const db = fixture();
    expect(currentRate(db)).toBe(1279000);
    expect(rateAt(db, T0 - 1)).toBe(1276000);
    db.rates[1].void = true;
    expect(currentRate(db)).toBe(1276000);
  });
});

describe('g‘o‘la oqimi', () => {
  it('yuk qoldig‘i diametrlar bo‘yicha', () => {
    const st = loadStats(fixture()).get('l1')!;
    expect(st.outVol).toBe(4_940_000_000);
    expect(st.doneVol).toBe(3_900_000_000);
    expect(st.openVol).toBe(1_040_000_000);
    expect(st.restVol).toBe(42_320_000_000 - 4_940_000_000);
    expect(st.restCount).toBe(118);
    expect(st.restRows.find((r) => r.d === 26)!.n).toBe(28);
    expect(st.restRows.find((r) => r.d === 30)!.n).toBe(16);
  });
  it('bekor qilingan partiya hisobga kirmaydi', () => {
    const db = fixture(); db.batches[1].void = true;
    expect(loadStats(db).get('l1')!.openVol).toBe(0);
  });
  it('umumiy oqim', () => {
    const f = flowTotals(fixture());
    expect(f.inVol).toBe(f.doneVol + f.openVol + f.restVol);
  });
  it('partiya chiqimi va otxod', () => {
    const b = batchStats(fixture()).get('b1')!;
    expect(b.outVol).toBe(2_250_000_000 + 240_000_000);
    expect(b.waste).toBe(3_900_000_000 - 2_490_000_000);
    expect(batchStats(fixture()).get('b2')!.waste).toBe(0);
  });
  it('soatlik oqim', () => {
    const h = hourly(fixture(), T0, T0 + 12 * H - 1);
    expect(h.length).toBe(12);
    expect(h[1].logVol).toBe(3_900_000_000);
    expect(h[3].doneVol).toBe(3_900_000_000);
    expect(h[2].outVol).toBe(2_250_000_000);
    expect(h.reduce((s, x) => s + x.outVol, 0)).toBe(2_490_000_000);
  });
});

describe('ombor', () => {
  it('kirim − sotuv + qaytarish', () => {
    const s = productStock(fixture());
    expect(s.get('p1')!.dona).toBe(100 - 40 + 2);
    expect(s.get('p1')!.vol).toBe(62 * 22_500_000);
    expect(s.get('p1')!.len).toBe(62 * 6000);
    expect(s.get('p2')!.dona).toBe(4);
  });
  it('tuzatish (sanoq)', () => {
    const db = fixture(); db.adjusts.push({ ...base('ad1'), productId: 'p2', dona: -1, reason: 'sanoq' } as any);
    expect(productStock(db).get('p2')!.dona).toBe(3);
  });
});

describe('qarzlar', () => {
  it('mijoz: nasiya − qaytarish − to‘lov', () => {
    const b = clientBalances(fixture()).get('c1')!;
    expect(b.UZS).toBe(2_555_000 - 177_750 - 1_279_000);
    expect(b.USD).toBe(0);
  });
  it('ta’minotchi: yuk − to‘langan', () => {
    const b = supplierBalances(fixture()).get('s1')!;
    expect(b.USD).toBe(541696 - 300000 - 100000);
  });
  it('muddati o‘tgan nasiya', () => {
    const o = overdue(fixture(), T0 + 10 * H);
    expect(o.length).toBe(1);
    expect(o[0].left).toBe(2_555_000 - 177_750 - 1_279_000);
  });
  it('to‘liq to‘langanda muddati o‘tgan yo‘q', () => {
    const db = fixture(); db.clientPays.push({ ...base('cp2', T0 + 8 * H), clientId: 'c1', cur: 'UZS', amt: 5_000_000, method: 'naqd', rate100: 1279000, applyCur: 'UZS', applyAmt: 5_000_000 } as any);
    expect(overdue(db, T0 + 10 * H).length).toBe(0);
  });
});

describe('ish haqi', () => {
  const day = (d: number) => new Date(2026, 10, d).getTime();
  it('ishbay: yakunlangan partiya hajmi ishchilar soniga bo‘linadi', () => {
    const db = fixture();
    const p = payroll(db, db.employees[0], day(30), day(30) + 86_399_999);
    expect(p.units).toBe(1_950_000_000);
    expect(p.base).toBe(87_750); // 1,95 m³ × 45 000
    expect(p.bonus).toBe(20_000);
    expect(p.earned).toBe(107_750);
  });
  it('kunbay: davomat bo‘yicha', () => {
    const db = fixture();
    const p = payroll(db, db.employees[2], day(1), day(30) + 86_399_999);
    expect(p.days).toBe(1.5);
    expect(p.base).toBe(225_000);
    expect(p.paid).toBe(100_000);
    expect(p.balance).toBe(125_000);
  });
  it('oylik: to‘liq oy — to‘liq maosh, yarim oy — yarmi', () => {
    const db = fixture();
    expect(payroll(db, db.employees[3], day(1), day(30) + 86_399_999).base).toBe(4_500_000);
    expect(payroll(db, db.employees[3], day(1), day(15) + 86_399_999).base).toBe(2_250_000);
  });
});

describe('sotuv miqdori', () => {
  const p = { t: 25, w: 150, l: 6000 };
  it('dona', () => { expect(qtyFrom(p, 'dona', 40)).toEqual({ dona: 40, vol: 900_000_000, len: 240_000 }); });
  it('m³ dan donaga (yaxlitlab)', () => { const q = qtyFrom(p, 'm3', parseDec('1', 9)!); expect(q.dona).toBe(44); expect(q.vol).toBe(990_000_000); });
  it('metrdan donaga', () => { expect(qtyFrom(p, 'metr', 240_000).dona).toBe(40); });
  it('summa birlik bo‘yicha', () => {
    const q = qtyFrom(p, 'dona', 40);
    expect(lineSum('m3', 3_950_000, q)).toBe(3_555_000);
    expect(lineSum('dona', 90_000, q)).toBe(3_600_000);
    expect(lineSum('metr', 15_000, q)).toBe(3_600_000);
  });
});

describe('kassa', () => {
  it('kirim va chiqimlar', () => {
    const rows = cashflow(fixture(), T0 - H, T0 + 12 * H);
    const b = sumBy(rows);
    expect(b.UZS).toBe(1_000_000 - 450_000 - 100_000);
    expect(b.USD).toBe(10000 - 300000 - 100000);
  });
});

describe('katta hajmda tezlik', () => {
  it('20 000 yozuvda hisob 300 ms dan tez', () => {
    const db = fixture();
    for (let i = 0; i < 10000; i++) db.outputs.push({ ...base('ox' + i, T0 + (i % 10) * H), batchId: 'b1', machineId: 'm1', productId: 'p1', dona: 1, vol: 22_500_000, workers: ['e1'] } as any);
    for (let i = 0; i < 10000; i++) db.sales.push({ ...base('sx' + i, T0), clientId: 'c1', items: [{ productId: 'p1', dona: 1, vol: 22_500_000, len: 6000, unit: 'm3', price: 1, sum: 1 }], cur: 'UZS', total: 1, discount: 0, rate100: 1, pays: [], debt: 1 } as any);
    const t = performance.now();
    productStock(db); clientBalances(db); batchStats(db); loadStats(db);
    expect(performance.now() - t).toBeLessThan(300);
    expect(M3).toBe(1e9);
  });
});
