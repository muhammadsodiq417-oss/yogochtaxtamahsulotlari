/* Arrachi haqi mahsulot turiga qarab, yuk natijasi, kunlik hisobot va ovozli o‘qish matni */
import { describe, it, expect } from 'vitest';
import { emptyDB } from '../src/data/store';
import { outputPay, payroll, loadOutcome, perPiece } from '../src/domain/calc';
import { dailyReport, dailyLines, dailyText } from '../src/domain/daily';
import { numWords, decWords, speakText, toCyrillic } from '../src/lib/speech';
import type { DB, LoadRow } from '../src/data/types';

const T0 = new Date(2026, 11, 2, 8, 0).getTime();
const H = 3_600_000;
const DAY0 = new Date(2026, 11, 2).getTime();
const b = (id: string, at = T0, extra: any = {}) => ({ id, at, v: at, by: 'u1', dev: 'd1', ...extra });
const sz = (d: number, l: number, w: number, t: number, n: number): LoadRow => ({ d, l, w, t, n, vol: l * w * t * n });

// Taxta 25×150×6000: arrachiga 1 dona uchun 1 500 so‘m; Reyka 20×40×3000: 1 metr uchun 300 so‘m; Brus 100×100×6000: 1 m³ uchun 60 000 so‘m
function fixture(): DB {
  const db = emptyDB();
  db.settings.push(b('main', T0 - 10 * 86400000, { brandName: 'Sinov', species: ['Qarag‘ay'], expenseCats: [], lockMinutes: 10, defaultCur: 'UZS' }) as any);
  db.rates.push(b('r1', T0 - 86400000, { rate100: 1200000 }) as any);
  db.suppliers.push(b('s1', T0 - 86400000, { name: 'Ural', active: true }) as any);
  db.products.push(
    b('p1', T0 - 86400000, { name: 'Taxta 25×150×6000', t: 25, w: 150, l: 6000, unit: 'm3', price: 3_950_000, cur: 'UZS', sawPay: { unit: 'dona', rate: 1500 }, active: true }) as any,
    b('p2', T0 - 86400000, { name: 'Reyka 20×40×3000', t: 20, w: 40, l: 3000, unit: 'metr', price: 5000, cur: 'UZS', sawPay: { unit: 'metr', rate: 300 }, active: true }) as any,
    b('p3', T0 - 86400000, { name: 'Brus 100×100×6000', t: 100, w: 100, l: 6000, unit: 'm3', price: 4_100_000, cur: 'UZS', sawPay: { unit: 'm3', rate: 60000 }, active: true }) as any,
    b('p4', T0 - 86400000, { name: 'Planka', t: 20, w: 50, l: 1000, unit: 'dona', price: 1000, cur: 'UZS', active: true }) as any,
  );
  db.employees.push(
    b('e1', T0 - 86400000, { name: 'Dilshod', pay: 'ishbay', basis: 'product', rate: 0, active: true }) as any,
    b('e2', T0 - 86400000, { name: 'Sardor', pay: 'ishbay', basis: 'product', rate: 0, active: true }) as any,
  );
  // Yuk: 20 dona 6 m × 20 × 15 sm = 3,6 m³ × $100 = $360
  db.loads.push(b('l1', T0, { supplierId: 's1', species: 'Qarag‘ay', len: 6000, method: 'size', rows: [sz(1, 6000, 200, 150, 20)], count: 20, vol: 3_600_000_000, price: 10000, cur: 'USD', total: 36000, rate100: 1200000, paid: 20000, payMethod: 'naqd' }) as any);
  // Partiya 1: 10 dona (1,8 m³), Dilshod + Sardor, yakunlangan
  db.batches.push(b('b1', T0 + H, { loadId: 'l1', machineId: 'm1', workers: ['e1', 'e2'], rows: [{ ...sz(1, 6000, 200, 150, 10) }], count: 10, vol: 1_800_000_000, status: 'done', doneAt: T0 + 4 * H }) as any);
  // Partiya 2: 2 dona (0,36 m³), faqat Dilshod, arrada
  db.batches.push(b('b2', T0 + 5 * H, { loadId: 'l1', machineId: 'm1', workers: ['e1'], rows: [{ ...sz(1, 6000, 200, 150, 2) }], count: 2, vol: 360_000_000, status: 'open' }) as any);
  db.outputs.push(
    b('o1', T0 + 2 * H, { batchId: 'b1', machineId: 'm1', productId: 'p1', dona: 40, vol: 40 * 22_500_000, workers: ['e1', 'e2'] }) as any,   // 0,9 m³; 40 × 1 500 = 60 000
    b('o2', T0 + 3 * H, { batchId: 'b1', machineId: 'm1', productId: 'p2', dona: 30, vol: 30 * 2_400_000, workers: ['e1', 'e2'] }) as any,    // 90 metr × 300 = 27 000
    b('o3', T0 + 3 * H, { batchId: 'b1', machineId: 'm1', productId: 'p3', dona: 10, vol: 10 * 60_000_000, workers: ['e1', 'e2'] }) as any,   // 0,6 m³ × 60 000 = 36 000
    b('o4', T0 + 6 * H, { batchId: 'b2', machineId: 'm1', productId: 'p1', dona: 8, vol: 8 * 22_500_000, workers: ['e1'] }) as any,           // 8 × 1 500 = 12 000
    b('o5', T0 + 6 * H, { batchId: 'b2', machineId: 'm1', productId: 'p4', dona: 5, vol: 5 * 1_000_000, workers: ['e1'] }) as any,            // haqi yo‘q
  );
  return db;
}

describe('arrachi haqi mahsulot turiga qarab', () => {
  it('dona, metr va m³ bo‘yicha', () => {
    const db = fixture();
    const [p1, p2, p3, p4] = db.products;
    expect(outputPay({ dona: 40, vol: 0 }, p1)).toBe(60_000);
    expect(outputPay({ dona: 30, vol: 0 }, p2)).toBe(27_000);          // 30 × 3 m = 90 m
    expect(outputPay({ dona: 10, vol: 600_000_000 }, p3)).toBe(36_000); // 0,6 m³
    expect(outputPay({ dona: 5, vol: 5_000_000 }, p4)).toBe(0);
  });
  it('partiyadagi ishchilarga teng bo‘linadi, mahsulot bo‘yicha tafsilot', () => {
    const db = fixture();
    const from = DAY0, to = DAY0 + 86_400_000 - 1;
    const d = payroll(db, db.employees[0], from, to);
    // (60 000 + 27 000 + 36 000) / 2 + 12 000 = 61 500 + 12 000 = 73 500
    expect(d.base).toBe(73_500);
    expect(d.lines!.find((l) => l.productId === 'p1')!.sum).toBe(30_000 + 12_000);
    expect(d.lines!.find((l) => l.productId === 'p1')!.dona).toBe(28);
    expect(d.missing).toEqual(['p4']);
    expect(d.unitLabel).toBe('dona');
    const s = payroll(db, db.employees[1], from, to);
    expect(s.base).toBe(61_500);
    expect(s.missing).toEqual([]);
  });
  it('bonus va jarima qo‘shiladi', () => {
    const db = fixture();
    db.salaryPays.push(b('sp1', T0 + 7 * H, { empId: 'e2', kind: 'bonus', amt: 10_000, method: 'naqd' }) as any, b('sp2', T0 + 7 * H, { empId: 'e2', kind: 'avans', amt: 50_000, method: 'naqd' }) as any);
    const s = payroll(db, db.employees[1], DAY0, DAY0 + 86_400_000 - 1);
    expect(s.earned).toBe(71_500);
    expect(s.balance).toBe(21_500);
  });
});

describe('yuk natijasi: kirdi → arraga → chiqdi', () => {
  it('hajmlar, chiqim, otxod va 1 donadan chiqqan', () => {
    const o = loadOutcome(fixture(), 'l1')!;
    expect(o.stat.inCount).toBe(20);
    expect(o.stat.outCount).toBe(12);
    expect(o.stat.restCount).toBe(8);
    expect(o.stat.restVol).toBe(1_440_000_000);
    expect(o.doneCount).toBe(10);
    expect(o.doneVol).toBe(1_800_000_000);
    expect(o.doneOutVol).toBe(900_000_000 + 72_000_000 + 600_000_000);
    expect(o.waste).toBe(1_800_000_000 - 1_572_000_000);
    expect(Math.round(o.yieldPct * 1000)).toBe(873);
    expect(o.outDona).toBe(40 + 30 + 10 + 8 + 5);
    // 1 dona xom ashyodan: 4 taxta, 3 reyka, 1 brus
    expect(perPiece(o.doneOuts, o.doneCount).map((x) => [x.productId, x.dona])).toEqual([['p1', 4], ['p3', 1], ['p2', 3]]);
  });
});

describe('kunlik hisobot', () => {
  it('bo‘limlar va oddiy jumlalar', () => {
    const r = dailyReport(fixture(), DAY0, DAY0 + 86_400_000 - 1);
    expect(r.empty).toBe(false);
    const titles = r.sections.map((s) => s.title);
    expect(titles).toEqual(['Yuk qabul', 'Arra sexi', 'Arrachilar ish haqi', 'Ombor']);
    const txt = dailyText(r, 'Sinov: bugungi hisobot');
    expect(txt).toContain('1 ta mashina keldi (Ural): 20 dona yog‘och, 3,60 m³.');
    expect(txt).toContain('Ta’minotchiga qarz qoldi: $160,00.');
    expect(txt).toContain('Arraga berildi: 12 dona yog‘och, 2,16 m³.');
    expect(txt).toContain('Chiqqan mahsulot: Taxta 25×150×6000 48 dona');
    expect(txt).toContain('chiqim 87%');
    expect(txt).toContain('Dilshod: 73 500 so‘m.');
    expect(txt).toContain('Jami: 135 000 so‘m.');
    expect(txt).toContain('Yog‘och qoldig‘i: 1,44 m³.');
  });
  it('bo‘sh kun', () => {
    const r = dailyReport(fixture(), DAY0 - 86_400_000, DAY0 - 1);
    expect(r.empty).toBe(true);
    expect(dailyLines(r, 'X')[1]).toBe('Bu kunda hech qanday amal kiritilmagan.');
  });
});

describe('ovozli o‘qish matni', () => {
  it('sonlar o‘zbekcha so‘z bilan', () => {
    expect(numWords(0)).toBe('nol');
    expect(numWords(15)).toBe('o‘n besh');
    expect(numWords(125)).toBe('bir yuz yigirma besh');
    expect(numWords(2025)).toBe('ikki ming yigirma besh');
    expect(numWords(73_500)).toBe('yetmish uch ming besh yuz');
    expect(numWords(1_250_000)).toBe('bir million ikki yuz ellik ming');
    expect(decWords('3,60')).toBe('uch butun olti');
    expect(decWords('0,05')).toBe('nol butun nol besh');
    expect(decWords('12 500')).toBe('o‘n ikki ming besh yuz');
  });
  it('birliklar va belgilar', () => {
    expect(speakText('20 dona, 3,60 m³.')).toBe('yigirma dona, uch butun olti kub metr.');
    expect(speakText('Dilshod: 73 500 so‘m.')).toBe('Dilshod, yetmish uch ming besh yuz so‘m.');
    expect(speakText('qarz $160,00')).toBe('qarz bir yuz oltmish dollar');
    expect(speakText('chiqim 87%')).toBe('chiqim sakson yetti foiz');
    expect(speakText('Taxta 25×150×6000')).toBe('Taxta yigirma besh ga bir yuz ellik ga olti ming');
  });
  it('rus ovozi uchun kirill yozuvi', () => {
    expect(toCyrillic('yog‘och qoldig‘i')).toBe('ёгоч колдиги');
    expect(toCyrillic('shu oy chiqim')).toBe('шу ой чиким');
    expect(toCyrillic('ellik yetti so‘m')).toBe('эллик етти сум');
  });
});

describe('Ishbay: arralangan yog‘och donasi uchun (log_dona)', () => {
  it('faqat yakunlangan partiyalar, ishchilar soniga teng bo‘linadi; tayyor mahsulot donasi bilan farqi', () => {
    const db = fixture();
    const day = { from: DAY0, to: DAY0 + 86_400_000 - 1 };
    // Partiya 1 (10 dona, 2 kishi) yakunlangan → har biriga 5 dona; partiya 2 (2 dona) hali arrada — hisobga kirmaydi
    const logs = payroll(db, { ...db.employees[0], basis: 'log_dona', rate: 150 } as any, day.from, day.to);
    expect(logs.units).toBe(5);
    expect(logs.base).toBe(750);
    expect(logs.unitLabel).toMatch(/^dona/);
    // Tayyor mahsulot donasi: (40 + 30 + 10) / 2 = 40 dona × 150 = 6 000 (+ partiya 2 dan kiritilgani bo‘lsa)
    const outs = payroll(db, { ...db.employees[1], basis: 'dona', rate: 150 } as any, day.from, day.to);
    expect(outs.units).toBe(40);
    expect(outs.base).toBe(6000);
  });
});
