import { describe, it, expect } from 'vitest';
import { toCSV, toNumber } from '../src/lib/export';
describe('eksport', () => {
  it('formula in’ektsiyasi zararsizlantiriladi', () => {
    const csv = toCSV([{ title: 'T', cols: ['Mijoz', 'Summa'], num: [false, true], rows: [['=HYPERLINK("x")', '12 790 so‘m'], ['@SUM(A1)', '−5']] }]);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain("'@SUM");
    expect(csv.startsWith('﻿')).toBe(true);
  });
  it('raqamni ajratib olish', () => {
    expect(toNumber('12 790,50 so‘m')).toBe(12790.5);
    expect(toNumber('−1 500')).toBe(-1500);
    expect(toNumber('$5 416,96')).toBe(5416.96);
    expect(toNumber('Akmal')).toBeNull();
  });
});
