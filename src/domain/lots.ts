/* Tannarx partiyalari (lot).
   Har mahsulot bo‘yicha kirimlar vaqt tartibida partiyalarga yig‘iladi:
   - yog‘och mahsuloti — arradan chiqqan (Output); ajratish asosi: o‘sha yukning 1 m³ narxi (so‘mda, yuk kursida);
   - tovar (qurilish mollari) — kirim (Receipt); ajratish asosi: 1 birlik kirim narxi (so‘mda, kirim kursida).
   QOIDA: yangi kirim asosi oxirgi partiyanikidan 0,5% dan ko‘p farq qilsa — yangi partiya ochiladi.
   Oldingi partiyadan omborda qoldiq bo‘lsa, ikkalasi vaqtincha ALOHIDA turadi (ogohlantiriladi, sotuvda alohida ko‘rinadi);
   eski partiya tugagach, faqat yangisi qoladi. Farq 0,5% gacha bo‘lsa oxirgi partiyaga qo‘shiladi (o‘rtacha tannarx).
   SARF: sotuv qatorida partiya ko‘rsatilgan bo‘lsa avval o‘shandan, yetmasa eskisidan boshlab (FIFO).
   Qaytarish — sotuv olingan partiyaga, sotuvdagi tannarx bilan. Sanoq: (+) oxirgi partiyaga o‘rtacha bilan, (−) eskisidan.
   Sotilgan mahsulot tannarxi (COGS) shu partiyalarning o‘rtacha tannarxidan olinadi (hammasi so‘mda, butun son). */
import type { DB } from '../data/types';
import { convert, mulDivRound, priceByVol, type Cur } from '../lib/num';
import { live, byId, currentRate } from './calc';

const toUZS = (amt: number, cur: Cur, rate100: number, fallback: number) => convert(amt, cur, 'UZS', rate100 || fallback);
/** Asos farqi shundan katta bo‘lsa yangi partiya (bazis punkt: 50 = 0,5%) */
export const LOT_SPLIT_BP = 50;

/** Har bir partiyaning (arradagi) xom ashyo tannarxi (so‘m) */
export function batchCosts(db: DB): Map<string, number> {
  const loads = byId(live(db.loads));
  const fr = currentRate(db);
  const res = new Map<string, number>();
  for (const b of live(db.batches)) {
    const l = loads.get(b.loadId);
    res.set(b.id, l ? toUZS(priceByVol(l.price, b.vol), l.cur, l.rate100, fr) : 0);
  }
  return res;
}

/** Har bir chiqim (tayyor mahsulot) tannarxi: arradagi partiya tannarxi chiqim hajmiga mutanosib taqsimlanadi, yig‘indi aniq saqlanadi */
export function outputCosts(db: DB): Map<string, number> {
  const bc = batchCosts(db);
  const byBatch = new Map<string, { id: string; vol: number }[]>();
  for (const o of live(db.outputs)) { const a = byBatch.get(o.batchId) || []; a.push({ id: o.id, vol: o.vol }); byBatch.set(o.batchId, a); }
  const res = new Map<string, number>();
  for (const [bid, outs] of byBatch) {
    const cost = bc.get(bid) || 0;
    const total = outs.reduce((s, x) => s + x.vol, 0);
    let given = 0;
    outs.forEach((o, i) => {
      const c = i === outs.length - 1 ? cost - given : mulDivRound(cost, o.vol, total);
      res.set(o.id, c); given += c;
    });
  }
  return res;
}

export interface Lot {
  id: string;            // partiyani ochgan birinchi kirim yozuvining id si (o‘zgarmaydi)
  productId: string;
  no: number;            // shu mahsulot bo‘yicha tartib raqami: 1, 2, …
  at: number;            // ochilgan vaqti
  basis: number;         // ajratish asosi, so‘m (yog‘ochda yuk 1 m³ narxi, tovarda 1 birlik kirim narxi)
  inQty: number;         // kirgan (asosiy miqdor)
  qty: number;           // qolgan (asosiy miqdor)
  val: number;           // qolgan qismning tannarxi, so‘m
  unit: number;          // oxirgi ma’lum o‘rtacha tannarx: so‘m × 1000 / asosiy miqdor (aniqlik uchun)
  srcs: string[];        // kirgan yozuvlar: yuk id (yog‘och) yoki kirim id (tovar)
}

export interface LotState {
  /** Mahsulot → hamma partiyalar (tugaganlari ham), eskisidan yangisiga */
  lots: Map<string, Lot[]>;
  saleCogs: Map<string, number>;
  returnCogs: Map<string, number>;
  /** "sotuvId|mahsulotId" → [tannarx so‘m, asosiy miqdor] */
  saleItemCost: Map<string, [number, number]>;
  /** "sotuvId|mahsulotId" → qaysi partiyadan olingan (birinchisi) */
  saleItemLot: Map<string, string>;
  prodValue: Map<string, number>;
  prodQty: Map<string, number>;
}

/** Hamma partiyalar va tannarx (until — shu vaqtgacha) */
export function lotState(db: DB, until = Infinity): LotState {
  const oc = outputCosts(db);
  const fr = currentRate(db);
  const loads = byId(live(db.loads));
  const batches = byId(live(db.batches));
  const lots = new Map<string, Lot[]>();
  const saleCogs = new Map<string, number>(), returnCogs = new Map<string, number>();
  const saleItemCost = new Map<string, [number, number]>(), saleItemLot = new Map<string, string>();
  const list = (p: string) => { let a = lots.get(p); if (!a) { a = []; lots.set(p, a); } return a; };
  const unitOf = (l: Lot) => (l.qty > 0 ? mulDivRound(l.val, 1000, l.qty) : l.unit);

  /** Kirim: partiyaga qo‘shish yoki yangisini ochish */
  const income = (p: string, id: string, src: string, at: number, q: number, cost: number, basis: number) => {
    if (q <= 0) return;
    const a = list(p), last = a[a.length - 1];
    const same = last && Math.abs(basis - last.basis) * 10_000 <= last.basis * LOT_SPLIT_BP;
    if (same) {
      last.basis = Math.round((last.basis * last.inQty + basis * q) / (last.inQty + q));
      last.inQty += q; last.qty += q; last.val += cost; last.unit = unitOf(last);
      if (!last.srcs.includes(src)) last.srcs.push(src);
    } else {
      const l: Lot = { id, productId: p, no: a.length + 1, at, basis, inQty: q, qty: q, val: cost, unit: 0, srcs: [src] };
      l.unit = unitOf(l); a.push(l);
    }
  };
  /** Sarf: avval tanlangan partiyadan, keyin eskisidan (FIFO). Qaytaradi: tannarx va birinchi partiya */
  const take = (p: string, d: number, prefer?: string): [number, string] => {
    const a = list(p);
    let left = d, cost = 0, first = '';
    const order = prefer ? [...a.filter((l) => l.id === prefer), ...a.filter((l) => l.id !== prefer)] : a;
    for (const l of order) {
      if (left <= 0) break;
      if (l.qty <= 0) continue;
      const n = Math.min(left, l.qty);
      const c = n === l.qty ? l.val : mulDivRound(l.val, n, l.qty);
      l.qty -= n; l.val -= c; cost += c; left -= n;
      if (!first) first = l.id;
    }
    if (left > 0) {
      // omborda yetmadi (manfiy qoldiq): oxirgi partiyadan, oxirgi ma’lum tannarx bilan
      const l = a[a.length - 1];
      if (l) { const c = mulDivRound(l.unit, left, 1000); l.qty -= left; l.val -= c; cost += c; if (!first) first = l.id; }
    }
    return [cost, first];
  };

  type Ev = { t: number; k: number; fn: () => void };
  const evs: Ev[] = [];
  for (const o of live(db.outputs)) if (o.at <= until) {
    const b = batches.get(o.batchId), l = b ? loads.get(b.loadId) : undefined;
    const basis = l ? toUZS(l.price, l.cur, l.rate100, fr) : 0;
    evs.push({ t: o.at, k: 0, fn: () => income(o.productId, o.id, l?.id || o.batchId, o.at, o.dona, oc.get(o.id) || 0, basis) });
  }
  for (const rc of live(db.receipts)) if (rc.at <= until) evs.push({ t: rc.at, k: 0, fn: () => {
    rc.items.forEach((it, i) => income(it.productId, rc.id + (i ? ':' + i : ''), rc.id, rc.at, it.dona, toUZS(it.sum, rc.cur, rc.rate100, fr), toUZS(it.price, rc.cur, rc.rate100, fr)));
  } });
  for (const a of live(db.adjusts)) if (a.productId && a.at <= until && a.dona) evs.push({ t: a.at, k: 1, fn: () => {
    const p = a.productId!;
    if (a.dona! > 0) {
      const arr = list(p), l = arr[arr.length - 1];
      if (l) { const c = mulDivRound(l.unit, a.dona!, 1000); l.qty += a.dona!; l.inQty += a.dona!; l.val += c; }
      else arr.push({ id: a.id, productId: p, no: 1, at: a.at, basis: 0, inQty: a.dona!, qty: a.dona!, val: 0, unit: 0, srcs: [a.id] });
    } else take(p, -a.dona!);
  } });
  for (const s of live(db.sales)) if (s.at <= until) evs.push({ t: s.at, k: 2, fn: () => {
    let tot = 0;
    for (const it of s.items) {
      const [c, lot] = take(it.productId, it.dona, it.lot);
      tot += c;
      const key = s.id + '|' + it.productId; const prev = saleItemCost.get(key) || [0, 0];
      saleItemCost.set(key, [prev[0] + c, prev[1] + it.dona]);
      if (lot && !saleItemLot.has(key)) saleItemLot.set(key, lot);
    }
    saleCogs.set(s.id, tot);
  } });
  for (const r of live(db.returns)) if (r.at <= until) evs.push({ t: r.at, k: 3, fn: () => {
    let tot = 0;
    for (const it of r.items) {
      const key = r.saleId ? r.saleId + '|' + it.productId : '';
      const su = key ? saleItemCost.get(key) : undefined;
      const arr = list(it.productId);
      const lot = (key && arr.find((l) => l.id === saleItemLot.get(key))) || arr[arr.length - 1];
      const c = su && su[1] > 0 ? mulDivRound(su[0], it.dona, su[1]) : lot ? mulDivRound(lot.unit, it.dona, 1000) : 0;
      if (lot) { lot.qty += it.dona; lot.val += c; lot.unit = unitOf(lot); }
      else arr.push({ id: r.id, productId: it.productId, no: 1, at: r.at, basis: 0, inQty: it.dona, qty: it.dona, val: c, unit: 0, srcs: [r.id] });
      tot += c;
    }
    returnCogs.set(r.id, tot);
  } });
  evs.sort((a, b) => a.t - b.t || a.k - b.k);
  for (const e of evs) e.fn();

  const prodValue = new Map<string, number>(), prodQty = new Map<string, number>();
  for (const [p, a] of lots) { prodValue.set(p, a.reduce((s, l) => s + l.val, 0)); prodQty.set(p, a.reduce((s, l) => s + l.qty, 0)); }
  return { lots, saleCogs, returnCogs, saleItemCost, saleItemLot, prodValue, prodQty };
}

/** Omborda qoldig‘i bor partiyalar (eskisidan yangisiga) */
export function liveLots(st: LotState, productId: string): Lot[] {
  return (st.lots.get(productId) || []).filter((l) => l.qty > 0);
}

/** Partiyaning sotuv narxi (mahsulot valyutasida): eng yangi partiya — mahsulot narxi, eskilari — alohida belgilangan narx yoki mahsulot narxi */
export function lotPrice(p: { price: number; lotPrice?: Record<string, number> }, lot: Lot | undefined, newest: boolean): number {
  if (!lot || newest) return p.price;
  const v = p.lotPrice?.[lot.id];
  return typeof v === 'number' && v >= 0 ? v : p.price;
}

/** Hozir sotilsa tannarxi qancha bo‘ladi (so‘m): sotuvdagi kabi — avval tanlangan partiyadan, keyin eskisidan (FIFO). Holat o‘zgarmaydi. */
export function costFor(st: LotState, productId: string, dona: number, prefer?: string): number {
  const a = st.lots.get(productId) || [];
  const order = prefer ? [...a.filter((l) => l.id === prefer), ...a.filter((l) => l.id !== prefer)] : a;
  let left = dona, cost = 0;
  for (const l of order) {
    if (left <= 0) break;
    if (l.qty <= 0) continue;
    const n = Math.min(left, l.qty);
    cost += n === l.qty ? l.val : mulDivRound(l.val, n, l.qty);
    left -= n;
  }
  if (left > 0 && a.length) cost += mulDivRound(a[a.length - 1].unit, left, 1000);
  return cost;
}

/** 1 asosiy birlik tannarxi → ko‘rsatish uchun: yog‘ochda 1 dona, tovarda 1 birlik (so‘m) */
export const lotUnitCost = (l: Lot, goods: boolean) => (goods ? l.unit : Math.round(l.unit / 1000));

export interface LotAlert { productId: string; lots: Lot[]; diffBp: number }
/** Ogohlantirish: bir mahsulotning tannarxi boshqa bir nechta partiyasi omborda alohida turibdi */
export function lotAlerts(db: DB, st?: LotState): LotAlert[] {
  const s = st || lotState(db);
  const prods = byId(db.products);
  const out: LotAlert[] = [];
  for (const [pid, arr] of s.lots) {
    const p = prods.get(pid);
    if (!p || p.del || p.active === false) continue;
    const lv = arr.filter((l) => l.qty > 0);
    if (lv.length < 2) continue;
    const a = lv[0].basis, b = lv[lv.length - 1].basis;
    out.push({ productId: pid, lots: lv, diffBp: a ? Math.round(((b - a) * 10_000) / a) : 0 });
  }
  return out.sort((x, y) => Math.abs(y.diffBp) - Math.abs(x.diffBp));
}
