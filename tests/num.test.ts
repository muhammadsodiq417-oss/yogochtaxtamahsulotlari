import { describe, it, expect } from 'vitest';
import { parseDec, fmtInt, fmtScaled, fmtUSD, fmtUZS, fmtVol, fmtLen, convert, mulDivRound, priceByVol, priceByLen, pieceVol, M3, pct } from '../src/lib/num';
import { gostVolume, gostDiameter, gostRowCheck, GOST_DIAMETERS, GOST_LENGTHS } from '../src/lib/gost';

const sp = (s: string) => s.replace(/ /g, ' ');

describe('parseDec', () => {
  it('butun va kasr sonlar', () => {
    expect(parseDec('12 790,50', 2)).toBe(1279050);
    expect(parseDec('12790.5', 2)).toBe(1279050);
    expect(parseDec('0,194', 9)).toBe(194_000_000);
    expect(parseDec('42.32', 9)).toBe(42_320_000_000);
    expect(parseDec('5', 0)).toBe(5);
    expect(parseDec('-3,5', 1)).toBe(-35);
  });
  it('ortiqcha xonalar yaxlitlanadi', () => {
    expect(parseDec('1,005', 2)).toBe(101);
    expect(parseDec('1,004', 2)).toBe(100);
  });
  it('noto‘g‘ri kiritish null', () => {
    for (const s of ['', ' ', 'abc', '1,2,3', '.', '1e5', '--1']) expect(parseDec(s, 2)).toBeNull();
  });
});

describe('formatlash', () => {
  it('minglik bo‘shliq', () => { expect(sp(fmtInt(69282918))).toBe('69 282 918'); expect(sp(fmtInt(-1500))).toBe('−1 500'); });
  it('pul', () => { expect(sp(fmtUSD(541696))).toBe('$5 416,96'); expect(sp(fmtUZS(6507000))).toBe('6 507 000 so‘m'); expect(sp(fmtUSD(-5))).toBe('−$0,05'); });
  it('hajm va uzunlik', () => {
    expect(sp(fmtVol(42_320_000_000))).toBe('42,32 m³');
    expect(sp(fmtVol(22_500_000, 4))).toBe('0,0225 m³');
    expect(sp(fmtLen(1_296_000))).toBe('1 296 m');
    expect(sp(fmtLen(2500))).toBe('2,5 m');
  });
  it('fmtScaled qisqartirish', () => { expect(sp(fmtScaled(1279050, 2, 2, true))).toBe('12 790,5'); expect(sp(fmtScaled(14_299_999_999, 9, 2))).toBe('14,30'); });
  it('foiz', () => { expect(pct(8_880, 14_300)).toBe('62,1'); });
});

describe('aniq arifmetika', () => {
  it('mulDivRound yarimini yuqoriga, manfiyda simmetrik', () => {
    expect(mulDivRound(5, 1, 2)).toBe(3);
    expect(mulDivRound(-5, 1, 2)).toBe(-3);
    expect(mulDivRound(7, 3, 2)).toBe(11);
  });
  it('katta sonlarda ham aniq (BigInt)', () => {
    // 90 000 000 000 so‘m dollarga: 12 790,43 kurs
    const cents = convert(90_000_000_000, 'UZS', 'USD', 1279043);
    expect(cents).toBe(Math.round(90_000_000_000 * 100 / 12790.43));
    expect(convert(541696, 'USD', 'UZS', 1279000)).toBe(69282918);
  });
  it('kurs yo‘q bo‘lsa 0', () => { expect(convert(100, 'USD', 'UZS', 0)).toBe(0); });
  it('narx × hajm', () => {
    expect(priceByVol(12800, 42_320_000_000)).toBe(541696); // $128 × 42,32 m³ = $5 416,96
    expect(priceByVol(3_950_000, 900_000_000)).toBe(3_555_000);
    expect(priceByLen(15_000, 1_296_000)).toBe(19_440_000);
  });
  it('dona hajmi', () => {
    expect(pieceVol(25, 150, 6000)).toBe(22_500_000);
    expect(216 * pieceVol(25, 150, 6000)).toBe(4_860_000_000);
    expect(pieceVol(36, 120, 4000) * 52).toBe(898_560_000);
  });
  it('0,1 + 0,2 muammosi yo‘q', () => {
    const a = parseDec('0,1', 9)!, b = parseDec('0,2', 9)!;
    expect(a + b).toBe(parseDec('0,3', 9));
  });
});

describe('GOST 2708-75', () => {
  it('jadval to‘liq', () => { expect(gostRowCheck()).toBe(true); expect(GOST_LENGTHS).toEqual([3000, 3500, 4000, 4500, 5000, 5500, 6000, 6500]); expect(GOST_DIAMETERS.length).toBe(40); });
  it('ma’lum qiymatlar', () => {
    expect(gostVolume(18, 6000)).toBe(194_000_000);
    expect(gostVolume(22, 6000)).toBe(280_000_000);
    expect(gostVolume(26, 6000)).toBe(390_000_000);
    expect(gostVolume(30, 6000)).toBe(520_000_000);
    expect(gostVolume(20, 4000)).toBe(147_000_000);
    expect(gostVolume(8, 3000)).toBe(17_000_000);
    expect(gostVolume(80, 6500)).toBe(3_900_000_000);
    expect(gostVolume(56, 5500)).toBe(1_620_000_000);
  });
  it('jadvalda yo‘q', () => { expect(gostVolume(17, 6000)).toBeNull(); expect(gostVolume(20, 7000)).toBeNull(); });
  it('har ustun diametr bo‘yicha o‘sib boradi', () => {
    for (const L of GOST_LENGTHS) { let prev = 0; for (const d of GOST_DIAMETERS) { const v = gostVolume(d, L)!; expect(v).toBeGreaterThan(prev); prev = v; } }
  });
  it('har qator uzunlik bo‘yicha o‘sib boradi', () => {
    for (const d of GOST_DIAMETERS) { let prev = 0; for (const L of GOST_LENGTHS) { const v = gostVolume(d, L)!; expect(v).toBeGreaterThanOrEqual(prev); prev = v; } }
  });
  it('diametr yaxlitlash', () => { expect(gostDiameter(13)).toBe(13); expect(gostDiameter(17)).toBe(16); expect(gostDiameter(26)).toBe(26); expect(gostDiameter(5)).toBeNull(); });
  it('namuna yuk: 130 g‘o‘la = 42,32 m³', () => {
    const rows = [[18, 30], [22, 44], [26, 38], [30, 18]];
    const v = rows.reduce((s, [d, n]) => s + n * gostVolume(d, 6000)!, 0);
    expect(v).toBe(42_320_000_000);
    expect(v / M3).toBeCloseTo(42.32, 9);
  });
});
