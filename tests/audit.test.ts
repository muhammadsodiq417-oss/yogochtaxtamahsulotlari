import { describe, it, expect } from 'vitest';
import { emptyDB } from '../src/data/store';
import { runAudit, mergeIssues, findingId, closingAt } from '../src/domain/audit';
import { cogs, profit, tills, outputCosts, batchCosts, inventoryValue } from '../src/domain/finance';
import { gostVolume } from '../src/lib/gost';
import type { DB } from '../src/data/types';

const T0 = new Date(2026, 10, 30, 8, 0).getTime();
const H = 3_600_000;
const DAYK = '2026-11-30';
const b = (id: string, at = T0, extra: any = {}) => ({ id, at, v: at, by: 'u1', dev: 'd1', ...extra });
const gv = (d: number, n: number) => ({ d, n, vol: n * gostVolume(d, 6000)! });

/** To‘g‘ri, nomuvofiqliksiz baza */
function clean(): DB {
  const db = emptyDB();
  db.settings.push(b('main', T0 - 10 * 86400000, { brandName: 'Test', species: [], expenseCats: [], lockMinutes: 10, defaultCur: 'UZS', open: { cashUZS: 10_000_000, cashUSD: 100_000, bankUZS: 0, bankUSD: 0, at: 0 } }) as any);
  db.rates.push(b('r1', T0 - 86400000, { rate100: 1279000 }) as any);
  db.products.push(b('p1', T0 - 86400000, { name: 'Taxta', t: 25, w: 150, l: 6000, unit: 'm3', price: 3_950_000, cur: 'UZS', active: true }) as any);
  db.suppliers.push(b('s1', T0 - 86400000, { name: 'Ural', active: true }) as any);
  db.clients.push(b('c1', T0 - 86400000, { name: 'Akmal', active: true, limit: 0 }) as any);
  // 10 ta d26 = 3,90 m³ × $128 = $499,20
  db.loads.push(b('l1', T0, { supplierId: 's1', species: 'Q', len: 6000, method: 'gost', rows: [gv(26, 10)], count: 10, vol: 3_900_000_000, price: 12800, cur: 'USD', total: 49920, rate100: 1279000, paid: 20000, payMethod: 'naqd' }) as any);
  db.batches.push(b('b1', T0 + H, { loadId: 'l1', machineId: 'm1', workers: [], rows: [gv(26, 10)], count: 10, vol: 3_900_000_000, status: 'done', doneAt: T0 + 3 * H }) as any);
  // 100 dona taxta = 2,25 m³
  db.outputs.push(b('o1', T0 + 2 * H, { batchId: 'b1', machineId: 'm1', productId: 'p1', dona: 60, vol: 60 * 22_500_000, workers: [] }) as any, b('o2', T0 + 3 * H, { batchId: 'b1', machineId: 'm1', productId: 'p1', dona: 40, vol: 40 * 22_500_000, workers: [] }) as any);
  // 40 dona = 0,9 m³ × 3 950 000 = 3 555 000
  db.sales.push(b('sa1', T0 + 4 * H, { clientId: 'c1', items: [{ productId: 'p1', dona: 40, vol: 900_000_000, len: 240_000, unit: 'm3', price: 3_950_000, sum: 3_555_000 }], cur: 'UZS', total: 3_555_000, discount: 0, rate100: 1279000, pays: [{ method: 'naqd', amt: 2_000_000 }, { method: 'karta', amt: 555_000 }], debt: 1_000_000 }) as any);
  db.returns.push(b('rt1', T0 + 5 * H, { clientId: 'c1', saleId: 'sa1', items: [{ productId: 'p1', dona: 4, vol: 90_000_000, price: 3_950_000, sum: 355_500, unit: 'm3', len: 24000 }], cur: 'UZS', total: 355_500, rate100: 1279000, refund: 0 }) as any);
  db.clientPays.push(b('cp1', T0 + 6 * H, { clientId: 'c1', cur: 'UZS', amt: 300_000, method: 'naqd', rate100: 1279000, applyCur: 'UZS', applyAmt: 300_000 }) as any);
  db.expenses.push(b('x1', T0 + 6 * H, { cat: 'Elektr', cur: 'UZS', amt: 400_000, method: 'naqd', rate100: 1279000 }) as any);
  return db;
}

describe('moliya formulalari', () => {
  it('partiya tannarxi: $499,20 × 12 790 = 6 384 768 so‘m', () => {
    expect(batchCosts(clean()).get('b1')).toBe(6_384_768);
  });
  it('chiqim tannarxi hajmga mutanosib, yig‘indi aniq', () => {
    const oc = outputCosts(clean());
    expect(oc.get('o1')! + oc.get('o2')!).toBe(6_384_768);
    expect(oc.get('o1')).toBe(Math.round(6_384_768 * 0.6));
  });
  it('sotilgan tannarx (o‘rtacha) va qaytarish', () => {
    const c = cogs(clean());
    expect(c.saleCogs.get('sa1')).toBe(Math.round(6_384_768 * 40 / 100));
    expect(c.returnCogs.get('rt1')).toBe(Math.round(c.saleCogs.get('sa1')! * 4 / 40));
    expect(c.prodQty.get('p1')).toBe(64);
  });
  it('foyda: tushum − tannarx − harajat − ish haqi − soliq', () => {
    const db = clean(); db.settings[0].taxBp = 400;
    const p = profit(db, T0 - H, T0 + 23 * H);
    expect(p.revenue).toBe(3_555_000 - 355_500);
    expect(p.cogs).toBe(cogs(db).saleCogs.get('sa1')! - cogs(db).returnCogs.get('rt1')!);
    expect(p.tax).toBe(Math.round(p.revenue * 0.04));
    expect(p.net).toBe(p.revenue - p.cogs - 400_000 - 0 - p.tax);
  });
  it('kassa va bank', () => {
    const t = tills(clean());
    expect(t.cash.UZS).toBe(10_000_000 + 2_000_000 + 300_000 - 400_000);
    expect(t.bank.UZS).toBe(555_000);
    expect(t.cash.USD).toBe(100_000 - 20000);
  });
  it('boshlang‘ich qoldiq kiritilgan vaqtidan amal qiladi', () => {
    const db = clean(); (db.settings[0] as any).open.at = T0 + 6 * H;
    expect(tills(db, T0 + 5 * H).cash.UZS).toBe(2_000_000);
    expect(tills(db, T0 + 7 * H).cash.UZS).toBe(10_000_000 + 2_000_000 + 300_000 - 400_000);
  });
  it('ombor qiymati saqlanadi: kirim − sotilgan = qoldiq', () => {
    const db = clean();
    const c = cogs(db);
    const v = inventoryValue(db, c);
    expect(v.products + c.saleCogs.get('sa1')! - c.returnCogs.get('rt1')!).toBe(6_384_768);
    expect(v.logs).toBe(0);
  });
});

describe('audit', () => {
  it('to‘g‘ri bazada nomuvofiqlik yo‘q', () => {
    const r = runAudit(clean(), DAYK, T0 + 20 * H);
    expect(r.findings).toEqual([]);
    expect(r.status).toBe('ok');
    expect(r.totals.revenue).toBe(3_199_500);
  });
  it('sotuv summasi buzilsa — kritik, ID bilan', () => {
    const db = clean(); (db.sales[0] as any).total = 3_600_000;
    const r = runAudit(db, DAYK, T0 + 20 * H);
    const f = r.findings.find((x) => x.code === 'sale_items')!;
    expect(f.severity).toBe('critical');
    expect(f.refs).toEqual(['sa1']);
    expect(r.status).toBe('critical');
  });
  it('to‘lov + nasiya ≠ summa', () => {
    const db = clean(); (db.sales[0] as any).debt = 900_000;
    expect(runAudit(db, DAYK, T0 + 20 * H).findings.some((f) => f.code === 'sale_pays')).toBe(true);
  });
  it('manfiy ombor', () => {
    const db = clean(); (db.sales[0].items[0] as any).dona = 140;
    const r = runAudit(db, DAYK, T0 + 20 * H);
    expect(r.findings.some((f) => f.code === 'neg_stock')).toBe(true);
  });
  it('GOST hajmi buzilsa', () => {
    const db = clean(); (db.loads[0].rows[0] as any).vol = 3_800_000_000;
    const codes = runAudit(db, DAYK, T0 + 20 * H).findings.map((f) => f.code);
    expect(codes).toContain('load_gost');
    expect(codes).toContain('load_rows');
  });
  it('yuk summasi buzilsa', () => {
    const db = clean(); (db.loads[0] as any).total = 50000;
    const codes = runAudit(db, DAYK, T0 + 20 * H).findings.map((f) => f.code);
    expect(codes).toContain('load_total');
  });
  it('arraga ortiqcha berilsa', () => {
    const db = clean(); db.batches.push(b('b2', T0 + 7 * H, { loadId: 'l1', machineId: 'm1', workers: [], rows: [gv(26, 1)], count: 1, vol: 390_000_000, status: 'open' }) as any);
    expect(runAudit(db, DAYK, T0 + 20 * H).findings.some((f) => f.code === 'overalloc')).toBe(true);
  });
  it('sotilganidan ko‘p qaytarilsa', () => {
    const db = clean(); (db.returns[0].items[0] as any).dona = 50;
    expect(runAudit(db, DAYK, T0 + 20 * H).findings.some((f) => f.code === 'ret_over')).toBe(true);
  });
  it('takroriy to‘lov ogohlantirish', () => {
    const db = clean(); db.clientPays.push(b('cp2', T0 + 6 * H + 30_000, { clientId: 'c1', cur: 'UZS', amt: 300_000, method: 'naqd', rate100: 1279000, applyCur: 'UZS', applyAmt: 300_000 }) as any);
    const f = runAudit(db, DAYK, T0 + 20 * H).findings.find((x) => x.code === 'dup')!;
    expect(f.severity).toBe('warn');
    expect(f.refs.sort()).toEqual(['cp1', 'cp2']);
  });
  it('kurs bo‘yicha noto‘g‘ri o‘tkazilgan to‘lov', () => {
    const db = clean(); db.clientPays.push(b('cp3', T0 + 7 * H, { clientId: 'c1', cur: 'USD', amt: 1000, method: 'naqd', rate100: 1279000, applyCur: 'UZS', applyAmt: 130_000 }) as any);
    expect(runAudit(db, DAYK, T0 + 20 * H).findings.some((f) => f.code === 'pay_conv')).toBe(true);
  });
  it('bekor qilingan noto‘g‘ri yozuv hisobga kirmaydi, lekin sababsiz bekor qilish ogohlantiriladi', () => {
    const db = clean(); (db.sales[0] as any).total = 1; (db.sales[0] as any).void = true;
    const codes = runAudit(db, DAYK, T0 + 20 * H).findings.map((f) => f.code);
    expect(codes).not.toContain('sale_items');
    expect(codes).toContain('void_reason');
  });
  it('yopilgan kun keyin o‘zgartirilsa — kritik', () => {
    const db = clean();
    const end = new Date(2026, 10, 30, 23, 59, 59, 999).getTime();
    db.audits.push(b('day-' + DAYK, end + 60_000, { day: DAYK, status: 'ok', checks: 1, found: 0, totals: {}, closing: closingAt(db, end) }) as any);
    // ertasi kuni kechagi harajat orqaga sana bilan qo‘shildi
    db.expenses.push({ ...b('x2', T0 + 9 * H), v: end + 3_600_000, cat: 'Boshqa', cur: 'UZS', amt: 50_000, method: 'naqd', rate100: 1279000 } as any);
    const r = runAudit(db, '2026-12-01', end + 7_200_000);
    const f = r.findings.find((x) => x.code === 'closed_changed')!;
    expect(f).toBeTruthy();
    expect(f.refs).toContain('x2');
    expect(f.day).toBe(DAYK);
  });
  it('kassa sanog‘i farqi', () => {
    const db = clean(); db.cashCounts.push(b('k1', T0 + 8 * H, { till: 'cash', cur: 'UZS', expected: 11_900_000, counted: 11_700_000, diff: -200_000 }) as any);
    const f = runAudit(db, DAYK, T0 + 20 * H).findings.find((x) => x.code === 'count_diff')!;
    expect(f.severity).toBe('critical');
  });
});

describe('nomuvofiqliklar ro‘yxati', () => {
  it('yangi topilma ochiq yoziladi, takrori qo‘shilmaydi, yo‘qolsa ham ochiq qoladi', () => {
    const f = { code: 'x', severity: 'critical' as const, title: 't', text: 'a', refs: ['1'] };
    const m1 = mergeIssues([], [f, f], 100);
    expect(m1.create.length).toBe(1);
    const iss = { ...m1.create[0], at: 100, v: 100, by: 'u', dev: 'd' } as any;
    const m2 = mergeIssues([iss], [], 200);
    expect(m2.update).toEqual([{ id: findingId(f), patch: { gone: true } }]);
    expect(m2.create.length).toBe(0);
    const resolved = { ...iss, status: 'resolved' };
    expect(mergeIssues([resolved], [f], 300)).toEqual({ create: [], update: [] });
  });
});
