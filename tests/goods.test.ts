/* Qurilish mollari (tovar): kirim, sotuv kasr birlikda, qaytarish, qoldiq, tannarx, qarz, audit, tahlil */
import { describe, it, expect } from 'vitest';
import { emptyDB } from '../src/data/store';
import { productStock, lineSum, supplierBalances, lowStock } from '../src/domain/calc';
import { cogs, tills, profit } from '../src/domain/finance';
import { runAudit } from '../src/domain/audit';
import { salesAnalysis } from '../src/domain/analysis';
import { dailyReport, dailyText } from '../src/domain/daily';
import { fmtQ, weightOf, fmtKg } from '../src/lib/units';
import type { DB } from '../src/data/types';

const T0 = new Date(2026, 11, 2, 9, 0).getTime();
const H = 3_600_000, D = 86_400_000;
const DAY0 = new Date(2026, 11, 2).getTime();
const DAYK = '2026-12-02';
const b = (id: string, at = T0, extra: any = {}) => ({ id, at, v: at, by: 'u1', byName: 'Aziz', dev: 'd1', ...extra });

// Mix 100 mm — kg (kirim 15 000, sotuv 20 000 so‘m/kg); Sement M400 — qop, 1 qop 50 kg (kirim 55 000, sotuv 65 000)
function fixture(): DB {
  const db = emptyDB();
  db.settings.push(b('main', T0 - 30 * D, { brandName: 'Sinov', species: [], expenseCats: [], lockMinutes: 10, defaultCur: 'UZS', open: { cashUZS: 2_000_000, cashUSD: 0, bankUZS: 0, bankUSD: 0, at: T0 - 30 * D } }) as any);
  db.rates.push(b('r1', T0 - 30 * D, { rate100: 1200000 }) as any);
  db.suppliers.push(b('s1', T0 - 30 * D, { name: 'Qurilish Savdo', active: true }) as any);
  db.clients.push(b('c1', T0 - 30 * D, { name: 'Usta Akmal', active: true }) as any);
  db.products.push(
    b('g1', T0 - 30 * D, { name: 'Mix 100 mm', kind: 'goods', gunit: 'kg', cat: 'Mahkamlagichlar', unit: 'q', price: 20_000, cost: 15_000, cur: 'UZS', min: 50_000, t: 0, w: 0, l: 0, active: true }) as any,
    b('g2', T0 - 30 * D, { name: 'Sement M400', kind: 'goods', gunit: 'qop', cat: 'Qurilish mollari', unit: 'q', price: 65_000, cost: 55_000, gram: 50_000, cur: 'UZS', min: 5_000, t: 0, w: 0, l: 0, active: true }) as any,
    b('g3', T0 - 30 * D, { name: 'Bo‘yoq oq', kind: 'goods', gunit: 'litr', cat: 'Bo‘yoq va kimyo', unit: 'q', price: 30_000, cur: 'UZS', t: 0, w: 0, l: 0, active: true }) as any,
  );
  // Kirim: 50 kg mix × 15 000 = 750 000; 20 qop sement × 55 000 = 1 100 000; 10 litr bo‘yoq × 22 000 = 220 000. Jami 2 070 000, to‘landi 1 500 000
  db.receipts.push(b('rc1', T0 - 10 * D, { supplierId: 's1', cur: 'UZS', rate100: 1200000, paid: 1_500_000, payMethod: 'naqd', total: 2_070_000, items: [
    { productId: 'g1', dona: 50_000, price: 15_000, sum: 750_000 },
    { productId: 'g2', dona: 20_000, price: 55_000, sum: 1_100_000 },
    { productId: 'g3', dona: 10_000, price: 22_000, sum: 220_000 },
  ] }) as any);
  // Oldingi davr (kecha): 4 qop sement = 260 000
  db.sales.push(b('sa0', T0 - D, { clientId: null, clientName: '', cur: 'UZS', rate100: 1200000, discount: 0, total: 260_000, debt: 0, pays: [{ method: 'naqd', amt: 260_000 }], items: [{ productId: 'g2', dona: 4_000, vol: 0, len: 0, unit: 'q', price: 65_000, sum: 260_000 }] }) as any);
  // Bugun: 2,5 kg mix (50 000) + 12 qop sement (780 000) = 830 000; 500 000 naqd, 330 000 nasiya
  db.sales.push(b('sa1', T0 + H, { clientId: 'c1', cur: 'UZS', rate100: 1200000, discount: 0, total: 830_000, debt: 330_000, pays: [{ method: 'naqd', amt: 500_000 }], items: [
    { productId: 'g1', dona: 2_500, vol: 0, len: 0, unit: 'q', price: 20_000, sum: 50_000 },
    { productId: 'g2', dona: 12_000, vol: 0, len: 0, unit: 'q', price: 65_000, sum: 780_000 },
  ] }) as any);
  // Qaytarish: 0,5 kg mix (10 000)
  db.returns.push(b('rt1', T0 + 2 * H, { clientId: 'c1', saleId: 'sa1', cur: 'UZS', rate100: 1200000, total: 10_000, refund: 0, items: [{ productId: 'g1', dona: 500, vol: 0, len: 0, unit: 'q', price: 20_000, sum: 10_000 }] }) as any);
  return db;
}

describe('o‘lchov birliklari', () => {
  it('kasr miqdor va og‘irlik', () => {
    const db = fixture();
    const [mix, sem, boy] = db.products;
    expect(fmtQ(mix, 2_500)).toBe('2,5 kg');
    expect(fmtQ(sem, 3_000)).toBe('3 qop');
    expect(fmtQ(boy, 1_250)).toBe('1,25 litr');
    expect(weightOf(sem, 3_000)).toBe(150_000);           // 3 qop × 50 kg
    expect(fmtKg(weightOf(sem, 3_000))).toBe('150 kg');
    expect(weightOf(mix, 2_500)).toBe(2_500);             // kg o‘zidan
    expect(lineSum('q', 20_000, { dona: 2_500, vol: 0, len: 0 })).toBe(50_000);
    expect(lineSum('q', 65_000, { dona: 1_500, vol: 0, len: 0 })).toBe(97_500);
  });
});

describe('tovar: qoldiq, tannarx, qarz, kassa', () => {
  it('qoldiq = kirim − sotuv + qaytarish', () => {
    const st = productStock(fixture());
    expect(st.get('g1')!.dona).toBe(48_000);   // 50 − 2,5 + 0,5 kg
    expect(st.get('g2')!.dona).toBe(4_000);    // 20 − 4 − 12 qop
    expect(st.get('g3')!.dona).toBe(10_000);
  });
  it('tannarx kirim narxidan, qaytarishda shu sotuv narxida', () => {
    const c = cogs(fixture());
    expect(c.saleCogs.get('sa1')).toBe(37_500 + 660_000);   // 2,5 × 15 000 + 12 × 55 000
    expect(c.returnCogs.get('rt1')).toBe(7_500);
    expect(c.prodValue.get('g1')).toBe(48 * 15_000);
    const p = profit(fixture(), DAY0, DAY0 + D - 1);
    expect(p.revenue).toBe(830_000 - 10_000);
    expect(p.cogs).toBe(697_500 - 7_500);
  });
  it('ta’minotchiga qarz va kassa', () => {
    const db = fixture();
    expect(supplierBalances(db).get('s1')).toEqual({ UZS: 570_000, USD: 0 });
    expect(tills(db).cash.UZS).toBe(2_000_000 - 1_500_000 + 260_000 + 500_000);
  });
  it('kam qolganlar: sement 4 qop ≤ 5, mix 48 kg ≤ 50', () => {
    expect(lowStock(fixture()).map((x) => x.product.id)).toEqual(['g2', 'g1']);
  });
});

describe('tovar auditi', () => {
  it('to‘g‘ri bazada kirim, ombor va qarz bo‘yicha nomuvofiqlik yo‘q', () => {
    const codes = runAudit(fixture(), DAYK, T0 + 20 * H).findings.filter((f) => f.severity === 'critical').map((f) => f.code);
    expect(codes).toEqual([]);
  });
  it('kirim qatori buzilsa — kritik', () => {
    const db = fixture(); (db.receipts[0].items[0] as any).sum = 700_000;
    const codes = runAudit(db, DAYK, T0 + 20 * H).findings.map((f) => f.code);
    expect(codes).toContain('rcpt_line');
    expect(codes).toContain('rcpt_total');
    expect(codes).toContain('supplier_recon');
  });
  it('sotuv qatori kasr miqdorda tekshiriladi', () => {
    const db = fixture(); (db.sales[1].items[0] as any).sum = 51_000;
    expect(runAudit(db, DAYK, T0 + 20 * H).findings.map((f) => f.code)).toContain('sale_line');
  });
});

describe('savdo tahlili', () => {
  it('mahsulot bo‘yicha tushum, ulush, o‘zgarish, foyda, ABC, holat', () => {
    const a = salesAnalysis(fixture(), DAY0, DAY0 + D - 1, undefined, DAY0 + 20 * H);
    expect(a.total).toBe(820_000);
    expect(a.prevTotal).toBe(260_000);
    expect(a.count).toBe(1);
    const sem = a.rows.find((r) => r.productId === 'g2')!;
    expect(sem.sum).toBe(780_000);
    expect(sem.qty).toBe(12_000);
    expect(sem.profit).toBe(780_000 - 660_000);
    expect(Math.round(sem.change! * 100)).toBe(200);    // 260 000 → 780 000
    expect(sem.abc).toBe('A');
    expect(sem.daysLeft).toBe(0);                       // 4 qop, kuniga 12 qop
    expect(sem.status).toBe('Tez tugaydi');
    const mix = a.rows.find((r) => r.productId === 'g1')!;
    expect(mix.qty).toBe(2_000);
    expect(mix.sum).toBe(40_000);
    expect(mix.cost).toBe(30_000);
    expect(mix.status).toBe('Yangi');
    expect(a.idle.map((r) => r.productId)).toEqual(['g3']);
    expect(a.cats.map((c) => c.key)).toEqual(['Qurilish mollari', 'Mahkamlagichlar']);
    expect(a.sellers[0]).toMatchObject({ key: 'Aziz', n: 1 });
  });
});

describe('kunlik hisobotda tovar', () => {
  it('tovar sotuvi o‘z birligida, kam qolganlar alohida', () => {
    const txt = dailyText(dailyReport(fixture(), DAY0, DAY0 + D - 1), 'X');
    expect(txt).toContain('Qurilish mollari: Mix 100 mm 2,5 kg, Sement M400 12 qop.');
    expect(txt).not.toContain('Yog‘och mahsuloti:');
    expect(txt).toContain('KAM QOLGAN');
    expect(txt).toContain('Sement M400: 4 qop');
  });
});
