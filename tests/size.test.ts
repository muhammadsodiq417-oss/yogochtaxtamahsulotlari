/* O‘lcham bo‘yicha yuk qabul: uzunlik × eni × qalinligi × soni = m³ */
import { describe, it, expect } from 'vitest';
import { emptyDB } from '../src/data/store';
import { loadStats, rawLabel, rowPiece, rowText, sizePiece, sizeText, hasRows } from '../src/domain/calc';
import { runAudit } from '../src/domain/audit';
import { fmtVol } from '../src/lib/num';
import { raw, Raw, setRawName, cleanRawName, DEFAULT_RAW } from '../src/lib/words';
import type { DB, LoadRow } from '../src/data/types';

const T0 = new Date(2026, 11, 2, 8, 0).getTime();
const H = 3_600_000;
const DAYK = '2026-12-02';
const b = (id: string, at = T0, extra: any = {}) => ({ id, at, v: at, by: 'u1', dev: 'd1', ...extra });
const sz = (d: number, l: number, w: number, t: number, n: number): LoadRow => ({ d, l, w, t, n, vol: l * w * t * n });

// 6 m × 20 × 15 sm × 40 dona = 7,2 m³; 4 m × 15 × 15 sm × 10 dona = 0,9 m³ → jami 8,1 m³, 50 dona
const ROWS = [sz(1, 6000, 200, 150, 40), sz(2, 4000, 150, 150, 10)];

function db1(): DB {
  const db = emptyDB();
  db.settings.push(b('main', T0 - 10 * 86400000, { brandName: 'Test', species: [], expenseCats: [], lockMinutes: 10, defaultCur: 'UZS', open: { cashUZS: 0, cashUSD: 1_000_000, bankUZS: 0, bankUSD: 0, at: T0 - 10 * 86400000 } }) as any);
  db.rates.push(b('r1', T0 - 86400000, { rate100: 1279000 }) as any);
  db.suppliers.push(b('s1', T0 - 86400000, { name: 'Ural', active: true }) as any);
  // 8,1 m³ × $100 = $810
  db.loads.push(b('l1', T0, { supplierId: 's1', species: 'Qarag‘ay', len: 6000, method: 'size', rows: ROWS, count: 50, vol: 8_100_000_000, price: 10000, cur: 'USD', total: 81000, rate100: 1279000, paid: 81000, payMethod: 'naqd' }) as any);
  return db;
}

describe('o‘lcham bo‘yicha hajm', () => {
  it('1 dona va jami: 6 m × 20 × 15 sm = 0,18 m³; × 40 = 7,2 m³', () => {
    expect(sizePiece({ l: 6000, w: 200, t: 150 })).toBe(180_000_000);
    expect(fmtVol(sizePiece({ l: 6000, w: 200, t: 150 }), 4)).toBe('0,1800 m³');
    expect(fmtVol(ROWS[0].vol, 3)).toBe('7,200 m³');
    expect(fmtVol(ROWS[0].vol + ROWS[1].vol, 3)).toBe('8,100 m³');
  });
  it('kasr sm: 2,5 sm × 15 sm × 6 m × 100 dona = 2,25 m³', () => {
    expect(fmtVol(sizePiece({ l: 6000, w: 150, t: 25 }) * 100, 3)).toBe('2,250 m³');
  });
  it('qator nomi va yuk nomi', () => {
    const l = db1().loads[0];
    expect(sizeText(ROWS[0])).toBe('20×15 sm');
    expect(rowText(l, ROWS[0])).toBe('6 m · 20×15 sm');
    expect(rawLabel(l)).toBe('Qarag‘ay, 6 m · 20×15 sm, 4 m · 15×15 sm');
    expect(rawLabel(l, [ROWS[0]])).toBe('Qarag‘ay, 6 m, 20×15 sm');
    expect(rowPiece(l, ROWS[1])).toBe(4000 * 150 * 150);
    expect(hasRows(l)).toBe(true);
    expect(hasRows({ method: 'manual' })).toBe(false);
  });
  it('arraga berilgan qator yuk qatoridan ayriladi (d bo‘yicha)', () => {
    const db = db1();
    db.batches.push(b('b1', T0 + H, { loadId: 'l1', machineId: 'm1', workers: [], rows: [{ ...ROWS[0], n: 15, vol: 15 * 180_000_000 }], count: 15, vol: 2_700_000_000, status: 'open' }) as any);
    const s = loadStats(db).get('l1')!;
    expect(s.restCount).toBe(35);
    expect(s.restVol).toBe(5_400_000_000);
    expect(s.restRows.find((r) => r.d === 1)!.n).toBe(25);
    expect(s.restRows.find((r) => r.d === 2)!.n).toBe(10);
  });
});

describe('o‘lcham bo‘yicha yuk auditi', () => {
  it('to‘g‘ri yukda nomuvofiqlik yo‘q', () => {
    const codes = runAudit(db1(), DAYK, T0 + 20 * H).findings.map((f) => f.code);
    expect(codes).not.toContain('load_size');
    expect(codes).not.toContain('load_rows');
    expect(codes).not.toContain('load_total');
  });
  it('qator hajmi o‘lchamiga mos kelmasa — kritik', () => {
    const db = db1(); (db.loads[0].rows[0] as any).vol = 7_000_000_000;
    const codes = runAudit(db, DAYK, T0 + 20 * H).findings.map((f) => f.code);
    expect(codes).toContain('load_size');
    expect(codes).toContain('load_rows');
  });
});

describe('xom ashyo nomi', () => {
  it('standart "yog‘och", sozlamadan o‘zgaradi, bo‘sh bo‘lsa standartga qaytadi', () => {
    expect(raw()).toBe(DEFAULT_RAW);
    setRawName('  G‘o‘la ');
    expect(raw()).toBe('g‘o‘la');
    expect(Raw()).toBe('G‘o‘la');
    setRawName('');
    expect(raw()).toBe('yog‘och');
    expect(cleanRawName(undefined)).toBe('yog‘och');
  });
});
