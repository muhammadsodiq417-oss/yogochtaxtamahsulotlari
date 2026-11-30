/* Arra buyruqlari va andozalar: reja hisobi, bajarilishi, kim ko‘radi, kirdi/chiqdi */
import { describe, it, expect } from 'vitest';
import { emptyDB } from '../src/data/store';
import { rawLabel, exactVol, lineOf, planFromRecipe, recipeShare, orderStats, visibleOrders, sawFlow, byId } from '../src/domain/calc';
import { gostVolume } from '../src/lib/gost';
import { M3 } from '../src/lib/num';
import type { DB, RecipeOut } from '../src/data/types';

const T0 = new Date(2026, 11, 1, 8, 0).getTime();
const H = 3_600_000;
const base = (id: string, at = T0) => ({ id, at, v: at, by: 'u1', dev: 'd1' });
const gv = (d: number, n: number) => ({ d, n, vol: n * gostVolume(d, 6000)! });
const NB = '\u00a0'; // ilova raqam va birlik orasida bo‘linmas bo‘shliq ishlatadi
const TAXTA = 22_500_000, BRUS = 60_000_000; // 1 dona hajmi, mm³

function fixture(): DB {
  const db = emptyDB();
  db.products.push(
    { ...base('p1'), name: 'Taxta 25×150×6000', t: 25, w: 150, l: 6000, unit: 'm3', price: 1, cur: 'UZS', active: true } as any,
    { ...base('p2'), name: 'Brus 100×100×6000', t: 100, w: 100, l: 6000, unit: 'm3', price: 1, cur: 'UZS', active: true } as any,
    { ...base('p3'), name: 'Reyka 20×40×3000', t: 20, w: 40, l: 3000, unit: 'dona', price: 1, cur: 'UZS', active: true } as any
  );
  db.loads.push(
    { ...base('l1', T0 - H), supplierId: 's1', species: 'Qarag‘ay', len: 6000, method: 'gost', rows: [gv(18, 30), gv(26, 10), gv(30, 2)], count: 42, vol: 0, price: 1, cur: 'USD', total: 0, rate100: 1, paid: 0 } as any,
    { ...base('l2', T0 - H), supplierId: 's1', species: 'Qarag‘ay', len: 4000, method: 'manual', rows: [], count: 20, vol: 3_000_000_000, price: 1, cur: 'USD', total: 0, rate100: 1, paid: 0 } as any
  );
  db.batches.push({ ...base('b1', T0), loadId: 'l1', machineId: 'm1', workers: ['e1'], rows: [gv(26, 10)], count: 10, vol: 3_900_000_000, status: 'done', doneAt: T0 + H } as any);
  db.outputs.push({ ...base('o1', T0 + H), batchId: 'b1', machineId: 'm1', productId: 'p1', dona: 100, vol: 100 * TAXTA, workers: ['e1'] } as any);
  return db;
}
const outs: RecipeOut[] = [
  { productId: 'p1', unit: 'm3', qty: 400_000_000, per: 400_000_000 },
  { productId: 'p2', unit: 'm3', qty: 200_000_000, per: 200_000_000 }
];

describe('xom yog‘och nomi', () => {
  it('turi, uzunligi va diametrlari', () => {
    const db = fixture();
    expect(rawLabel(db.loads[0])).toBe(`Qarag‘ay, 6${NB}m, 18–30${NB}sm`);
    expect(rawLabel(db.loads[0], [gv(26, 3)])).toBe(`Qarag‘ay, 6${NB}m, 26${NB}sm`);
    expect(rawLabel(db.loads[1])).toBe(`Qarag‘ay, 4${NB}m`);
    expect(rawLabel(undefined)).toBe('Xom yog‘och');
  });
});

describe('qo‘lda kiritilgan miqdor', () => {
  const p = { t: 25, w: 150, l: 6000 };
  it('m³, metr va donaning aniq hajmi', () => {
    expect(exactVol(p, 'm3', 400_000_000)).toBe(400_000_000);
    expect(exactVol(p, 'metr', 6000)).toBe(TAXTA);          // 6 metr = 1 dona
    expect(exactVol(p, 'dona', 2)).toBe(2 * TAXTA);
  });
  it('buyruq qatori butun donada; metr va hajm shu donadan', () => {
    const db = fixture();
    const pm = byId(db.products);
    expect(lineOf(pm.get('p1')!, 'metr', 9)).toEqual({ productId: 'p1', dona: 9, vol: 9 * TAXTA, unit: 'metr', qty: 54_000 });
    expect(lineOf(pm.get('p2')!, 'dona', 2)).toEqual({ productId: 'p2', dona: 2, vol: 2 * BRUS, unit: 'dona', qty: 2 });
  });
});

describe('andoza bo‘yicha reja', () => {
  it('0,52 m³ dan: taxta 0,208 → 9 dona, brus 0,104 → 2 dona', () => {
    const db = fixture();
    const plan = planFromRecipe(520_000_000, outs, byId(db.products));
    expect(plan.map((l) => [l.productId, l.dona, l.vol])).toEqual([['p1', 9, 9 * TAXTA], ['p2', 2, 2 * BRUS]]);
  });
  it('katta hajmda ham aniq (BigInt): 42,32 m³ × 0,4 = 16,928 m³ → 752 dona', () => {
    const db = fixture();
    const plan = planFromRecipe(42_320_000_000, outs, byId(db.products));
    expect(plan[0].dona).toBe(752);
    expect(plan[1].dona).toBe(141); // 8,464 / 0,06 = 141,07
  });
  it('o‘chirilgan mahsulot rejaga kirmaydi', () => {
    const db = fixture();
    (db.products[1] as any).del = true;
    expect(planFromRecipe(M3, outs, byId(db.products)).map((l) => l.productId)).toEqual(['p1']);
  });
  it('chiqim ulushi', () => { expect(recipeShare(outs)).toBeCloseTo(0.6, 10); });
});

describe('buyruq bajarilishi', () => {
  function withOrder() {
    const db = fixture();
    const plan = planFromRecipe(520_000_000, outs, byId(db.products));
    db.orders.push({ ...base('or1', T0 + 2 * H), loadId: 'l1', inVol: 520_000_000, workers: ['e1'], lines: plan, status: 'open' } as any);
    db.batches.push({ ...base('b2', T0 + 3 * H), loadId: 'l1', machineId: 'm1', workers: ['e1'], rows: [gv(30, 1)], count: 1, vol: gostVolume(30, 6000)!, status: 'open', orderId: 'or1' } as any);
    db.outputs.push(
      { ...base('o2', T0 + 4 * H), batchId: 'b2', machineId: 'm1', productId: 'p1', dona: 5, vol: 5 * TAXTA, workers: ['e1'] } as any,
      { ...base('o3', T0 + 4 * H), batchId: 'b2', machineId: 'm1', productId: 'p2', dona: 2, vol: 2 * BRUS, workers: ['e1'] } as any,
      { ...base('o4', T0 + 4 * H), batchId: 'b2', machineId: 'm1', productId: 'p3', dona: 7, vol: 7 * 2_400_000, workers: ['e1'] } as any
    );
    return db;
  }
  it('reja va haqiqat: buyruqqa bog‘lanmagan partiya hisobga kirmaydi', () => {
    const s = orderStats(withOrder()).get('or1')!;
    expect(s.givenVol).toBe(gostVolume(30, 6000));
    expect(s.givenCount).toBe(1);
    expect(s.lines.map((l) => [l.factDona, l.leftDona, l.done])).toEqual([[5, 4, false], [2, 0, true]]);
    expect(s.extra).toEqual([{ productId: 'p3', dona: 7, vol: 7 * 2_400_000 }]);
    expect(s.pct).toBeCloseTo((5 * TAXTA + 2 * BRUS) / (9 * TAXTA + 2 * BRUS), 10);
    expect(s.complete).toBe(false);
    expect(s.openBatches.map((b) => b.id)).toEqual(['b2']);
  });
  it('rejadan ko‘p chiqsa ham 100% dan oshmaydi va bajarildi bo‘ladi', () => {
    const db = withOrder();
    db.outputs.push({ ...base('o5', T0 + 5 * H), batchId: 'b2', machineId: 'm1', productId: 'p1', dona: 6, vol: 6 * TAXTA, workers: ['e1'] } as any);
    const s = orderStats(db).get('or1')!;
    expect(s.lines[0].factDona).toBe(11);
    expect(s.lines[0].leftDona).toBe(0);
    expect(s.pct).toBe(1);
    expect(s.complete).toBe(true);
  });
  it('bekor qilingan partiya va mahsulot buyruqqa yozilmaydi', () => {
    const db = withOrder();
    (db.outputs.find((o) => o.id === 'o2') as any).void = true;
    expect(orderStats(db).get('or1')!.lines[0].factDona).toBe(0);
    (db.batches.find((b) => b.id === 'b2') as any).void = true;
    const s = orderStats(db).get('or1')!;
    expect(s.givenVol).toBe(0);
    expect(s.lines[1].factDona).toBe(0);
  });
  it('bekor qilingan buyruq ro‘yxatda yo‘q', () => {
    const db = withOrder();
    (db.orders[0] as any).void = true;
    expect(orderStats(db).has('or1')).toBe(false);
  });
  it('bo‘sh baza (eski zaxira) xatosiz', () => {
    expect(orderStats(emptyDB()).size).toBe(0);
    expect(sawFlow(emptyDB(), 0, Infinity)).toEqual({ ins: [], outs: [], inVol: 0, inCount: 0, outVol: 0 });
  });
});

describe('buyruqni kim ko‘radi', () => {
  const orders = [
    { id: 'a', workers: [], machineId: undefined },
    { id: 'b', workers: ['e1'], machineId: 'm1' },
    { id: 'c', workers: ['e2'], machineId: undefined },
    { id: 'd', workers: [], machineId: 'm2' }
  ];
  const ids = (x: { id: string }[]) => x.map((o) => o.id);
  it('rahbar hammasini', () => { expect(ids(visibleOrders(orders, { role: 'menejer' }))).toEqual(['a', 'b', 'c', 'd']); });
  it('arrachi: o‘ziga yoki hammaga berilgani, o‘z stanogida', () => {
    expect(ids(visibleOrders(orders, { role: 'arrachi', empId: 'e1' }))).toEqual(['a', 'b', 'd']);
    expect(ids(visibleOrders(orders, { role: 'arrachi', empId: 'e1', machineIds: ['m1'] }))).toEqual(['a', 'b']);
    expect(ids(visibleOrders(orders, { role: 'arrachi', empId: 'e2', machineIds: ['m1'] }))).toEqual(['a', 'c']);
  });
  it('hodim kartasiga bog‘lanmagan arrachi hammasini ko‘radi (stanok cheklovi bilan)', () => {
    expect(ids(visibleOrders(orders, { role: 'arrachi' }))).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('arradan nima o‘tdi', () => {
  it('kirgan g‘o‘la diametr bo‘yicha, chiqqan mahsulot nomi bo‘yicha', () => {
    const db = fixture();
    db.batches.push({ ...base('b3', T0 + 2 * H), loadId: 'l2', machineId: 'm1', workers: [], rows: [], count: 4, vol: 600_000_000, status: 'open' } as any);
    const f = sawFlow(db, T0, T0 + 10 * H);
    expect(f.ins).toEqual([{ label: `Qarag‘ay, 6${NB}m, 26${NB}sm`, count: 10, vol: 3_900_000_000 }, { label: `Qarag‘ay, 4${NB}m`, count: 4, vol: 600_000_000 }]);
    expect(f.outs).toEqual([{ productId: 'p1', dona: 100, vol: 100 * TAXTA, len: 600_000 }]);
    expect(f.inVol).toBe(4_500_000_000);
    expect(f.inCount).toBe(14);
    expect(sawFlow(db, T0 + 5 * H, T0 + 10 * H).ins).toEqual([]);
  });
});
