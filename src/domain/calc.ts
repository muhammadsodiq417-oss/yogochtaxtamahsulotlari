/* Biznes hisob-kitoblari. Hamma funksiya "toza": bazadan hisoblaydi, hech narsani o‘zgartirmaydi.
   Bekor qilingan (void) va o‘chirilgan (del) yozuvlar hisobga kirmaydi. */
import type { DB, Load, Batch, Product, Employee, LoadRow, SellUnit, Base, Order, OrderLine, RecipeOut, Role, Output } from '../data/types';
import { convert, mulDivRound, pieceVol, priceByLen, priceByVol, fmtLen, fmtScaled, M3, type Cur } from '../lib/num';
import { gostVolume } from '../lib/gost';
import { raw, Raw } from '../lib/words';
import { daysInMonth, startOfDay, startOfMonth, startOfNextMonth, DAY } from '../lib/dates';

export const live = <T extends Base>(arr: T[]) => arr.filter((x) => !x.void && !x.del);
export const byId = <T extends Base>(arr: T[]) => new Map(arr.map((x) => [x.id, x]));

export function currentRate(db: DB): number {
  const r = live(db.rates);
  if (!r.length) return 0;
  let best = r[0];
  for (const x of r) if (x.at > best.at || (x.at === best.at && x.v > best.v)) best = x;
  return best.rate100;
}
/** Berilgan vaqtdagi kurs */
export function rateAt(db: DB, t: number): number {
  let best = 0, bt = -1;
  for (const x of live(db.rates)) if (x.at <= t && x.at > bt) { best = x.rate100; bt = x.at; }
  return best || currentRate(db);
}

export const productPiece = (p: Pick<Product, 't' | 'w' | 'l'>) => pieceVol(p.t, p.w, p.l);

/* ---------- Xom ashyo (yuk) ---------- */
export interface LoadStat { load: Load; inVol: number; inCount: number; outVol: number; outCount: number; doneVol: number; openVol: number; restVol: number; restCount: number; restRows: LoadRow[]; adjVol: number }

export function loadStats(db: DB): Map<string, LoadStat> {
  const res = new Map<string, LoadStat>();
  for (const l of live(db.loads)) res.set(l.id, { load: l, inVol: l.vol, inCount: l.count, outVol: 0, outCount: 0, doneVol: 0, openVol: 0, restVol: l.vol, restCount: l.count, restRows: l.rows.map((r) => ({ ...r })), adjVol: 0 });
  for (const b of live(db.batches)) {
    const s = res.get(b.loadId);
    if (!s) continue;
    s.outVol += b.vol; s.outCount += b.count;
    if (b.status === 'done') s.doneVol += b.vol; else s.openVol += b.vol;
    for (const br of b.rows || []) {
      const rr = s.restRows.find((x) => x.d === br.d);
      if (rr) { rr.n -= br.n; rr.vol -= br.vol; }
    }
  }
  for (const a of live(db.adjusts)) {
    if (!a.loadId) continue;
    const s = res.get(a.loadId);
    if (s) s.adjVol += a.vol || 0;
  }
  for (const s of res.values()) {
    s.restVol = s.inVol - s.outVol + s.adjVol;
    s.restCount = s.inCount - s.outCount;
    s.restRows = s.restRows.filter((r) => r.n > 0);
  }
  return res;
}

/* ---------- Yuk natijasi: kirdi → arraga → chiqdi ---------- */
export interface OutLine { productId: string; dona: number; len: number; vol: number }
/** Tayyor mahsulotlarni mahsulot bo‘yicha jamlash */
export function outLines(db: DB, outs: Output[]): OutLine[] {
  const prods = byId(db.products);
  const m = new Map<string, OutLine>();
  for (const o of outs) {
    const x = m.get(o.productId) || { productId: o.productId, dona: 0, len: 0, vol: 0 };
    x.dona += o.dona; x.vol += o.vol; x.len += o.dona * (prods.get(o.productId)?.l || 0);
    m.set(o.productId, x);
  }
  return [...m.values()].sort((a, b) => b.vol - a.vol);
}
export interface LoadOutcome {
  stat: LoadStat;
  batches: Batch[];
  outs: OutLine[]; outVol: number; outDona: number;       // hamma partiyalardan chiqqan mahsulot
  doneCount: number; doneVol: number;                     // yakunlangan partiyalarga berilgan xom ashyo
  doneOuts: OutLine[]; doneOutVol: number;                // yakunlangan partiyalardan chiqqan mahsulot
  waste: number; yieldPct: number;                        // otxod va chiqim (faqat yakunlanganlar bo‘yicha)
}
export function loadOutcome(db: DB, loadId: string, stats?: Map<string, LoadStat>): LoadOutcome | null {
  const stat = (stats || loadStats(db)).get(loadId);
  if (!stat) return null;
  const batches = live(db.batches).filter((b) => b.loadId === loadId);
  const ids = new Set(batches.map((b) => b.id));
  const done = batches.filter((b) => b.status === 'done');
  const doneIds = new Set(done.map((b) => b.id));
  const outsAll = live(db.outputs).filter((o) => ids.has(o.batchId));
  const doneOutsAll = outsAll.filter((o) => doneIds.has(o.batchId));
  const outs = outLines(db, outsAll), doneOuts = outLines(db, doneOutsAll);
  const doneVol = done.reduce((a, b) => a + b.vol, 0);
  const doneOutVol = doneOuts.reduce((a, o) => a + o.vol, 0);
  return {
    stat, batches, outs, outVol: outs.reduce((a, o) => a + o.vol, 0), outDona: outs.reduce((a, o) => a + o.dona, 0),
    doneCount: done.reduce((a, b) => a + b.count, 0), doneVol, doneOuts, doneOutVol,
    waste: Math.max(0, doneVol - doneOutVol), yieldPct: doneVol ? doneOutVol / doneVol : 0,
  };
}
/** "1 dona xom ashyodan": har mahsulotdan o‘rtacha nechta dona (1 kasr bilan) */
export function perPiece(lines: OutLine[], rawCount: number): { productId: string; dona: number }[] {
  if (!rawCount) return [];
  return lines.filter((l) => l.dona > 0).map((l) => ({ productId: l.productId, dona: Math.round((l.dona * 10) / rawCount) / 10 }));
}

/* ---------- Partiyalar ---------- */
export interface BatchStat { batch: Batch; outVol: number; outDona: number; waste: number; yieldPct: number }
export function batchStats(db: DB): Map<string, BatchStat> {
  const res = new Map<string, BatchStat>();
  for (const b of live(db.batches)) res.set(b.id, { batch: b, outVol: 0, outDona: 0, waste: 0, yieldPct: 0 });
  for (const o of live(db.outputs)) { const s = res.get(o.batchId); if (s) { s.outVol += o.vol; s.outDona += o.dona; } }
  for (const s of res.values()) {
    s.waste = s.batch.status === 'done' ? Math.max(0, s.batch.vol - s.outVol) : 0;
    s.yieldPct = s.batch.vol ? s.outVol / s.batch.vol : 0;
  }
  return res;
}

/* ---------- Xom ashyo o‘lchami ---------- */
/** mm → sm: 200 → "20", 25 → "2,5" */
export const fmtSm = (mm: number) => fmtScaled(Math.round(mm), 1, 1, true);
/** O‘lcham qatorining ko‘ndalang kesimi: "20×15 sm" */
export const sizeText = (r: Pick<LoadRow, 'w' | 't'>) => `${fmtSm(r.w || 0)}×${fmtSm(r.t || 0)}\u00a0sm`;
/** O‘lcham qatori: 1 dona hajmi, mm³ (uzunlik × eni × qalinligi) */
export const sizePiece = (r: Pick<LoadRow, 'l' | 'w' | 't'>) => pieceVol(r.t || 0, r.w || 0, r.l || 0);
/** Yuk qatoridagi 1 dona hajmi, mm³: o‘lcham bo‘yicha yoki GOST jadvalidan */
export function rowPiece(load: Pick<Load, 'method' | 'len'>, r: LoadRow): number {
  if (load.method === 'size') return sizePiece(r);
  return gostVolume(r.d, load.len) || (r.n ? Math.round(r.vol / r.n) : 0);
}
/** Qator nomi: "20 sm" (GOST) yoki "6 m · 20×15 sm" (o‘lcham) */
export const rowText = (load: Pick<Load, 'method'> | undefined, r: LoadRow) => (load?.method === 'size' ? `${fmtLen(r.l || 0)} · ${sizeText(r)}` : `${r.d}\u00a0sm`);
/** Qatorlar qatnashadigan usullar */
export const hasRows = (load: Pick<Load, 'method'> | undefined) => load?.method === 'gost' || load?.method === 'size';

/* ---------- Xom yog‘och: turi va o‘lchami (oddiy so‘z bilan) ---------- */
/** "Qarag‘ay, 6 m, 26–30 sm" yoki "Qarag‘ay, 6 m, 20×15 sm". rows berilsa — faqat shu qatorlar */
export function rawLabel(load: Pick<Load, 'species' | 'len' | 'rows' | 'method'> | undefined, rows?: LoadRow[]): string {
  if (!load) return 'Xom ' + raw();
  const src = (rows && rows.length ? rows : hasRows(load) ? load.rows : []).filter((r) => r.n > 0);
  if (load.method === 'size') {
    const parts = [load.species || Raw()];
    const lens = [...new Set(src.map((r) => r.l || 0))];
    const secs = [...new Set(src.map((r) => sizeText(r)))];
    if (!src.length) parts.push(fmtLen(load.len));
    else if (lens.length === 1) { parts.push(fmtLen(lens[0])); parts.push(secs.length > 3 ? `${secs.slice(0, 3).join(', ')}…` : secs.join(', ')); }
    else { const t = src.map((r) => rowText(load, r)); parts.push(t.length > 3 ? `${t.slice(0, 3).join(', ')}…` : t.join(', ')); }
    return parts.join(', ');
  }
  const parts = [load.species || Raw(), fmtLen(load.len)];
  const ds = src.map((r) => r.d);
  if (ds.length) { const mn = Math.min(...ds), mx = Math.max(...ds); parts.push(mn === mx ? `${mn}\u00a0sm` : `${mn}–${mx}\u00a0sm`); }
  return parts.join(', ');
}

/* ---------- Andoza va buyruq ---------- */
/** Kiritilgan miqdorning aniq hajmi, mm³ (yaxlitlanmaydi): m³ — mm³, metr — mm, dona — dona */
export function exactVol(p: Pick<Product, 't' | 'w' | 'l'>, unit: SellUnit, value: number): number {
  if (unit === 'm3') return value;
  if (unit === 'metr') return p.t * p.w * value;
  return value * productPiece(p);
}
/** Butun donadan buyruq qatori (hajm, metr ham shu donadan) */
export function lineOf(p: Product, unit: SellUnit, dona: number): OrderLine {
  const vol = dona * productPiece(p);
  return { productId: p.id, dona, vol, unit, qty: unit === 'm3' ? vol : unit === 'metr' ? dona * p.l : dona };
}
/** Andozadan reja: xom hajm × norma, eng yaqin butun donaga */
export function planFromRecipe(inVol: number, outs: RecipeOut[], products: Map<string, Product>): OrderLine[] {
  const res: OrderLine[] = [];
  for (const o of outs) {
    const p = products.get(o.productId);
    if (!p || p.del) continue;
    const pv = productPiece(p);
    if (!pv) continue;
    res.push(lineOf(p, o.unit, mulDivRound(mulDivRound(inVol, o.per, M3), 1, pv)));
  }
  return res;
}
/** Andoza bo‘yicha chiqim ulushi (0..1) */
export const recipeShare = (outs: RecipeOut[]) => outs.reduce((a, o) => a + o.per, 0) / M3;

export interface OrderLineStat { line: OrderLine; factDona: number; factVol: number; leftDona: number; done: boolean }
export interface OrderStat {
  order: Order; givenVol: number; givenCount: number; openBatches: Batch[];
  lines: OrderLineStat[]; extra: { productId: string; dona: number; vol: number }[];
  planVol: number; outVol: number; pct: number; complete: boolean;
}
/** Buyruq bajarilishi: reja va haqiqatda chiqqan mahsulot (buyruqqa bog‘langan partiyalar orqali) */
export function orderStats(db: DB): Map<string, OrderStat> {
  const res = new Map<string, OrderStat>();
  for (const o of live(db.orders)) {
    res.set(o.id, {
      order: o, givenVol: 0, givenCount: 0, openBatches: [],
      lines: o.lines.map((l) => ({ line: l, factDona: 0, factVol: 0, leftDona: l.dona, done: false })),
      extra: [], planVol: o.lines.reduce((a, l) => a + l.vol, 0), outVol: 0, pct: 0, complete: false
    });
  }
  const b2o = new Map<string, string>();
  for (const b of live(db.batches)) {
    if (!b.orderId) continue;
    const s = res.get(b.orderId);
    if (!s) continue;
    b2o.set(b.id, b.orderId);
    s.givenVol += b.vol; s.givenCount += b.count;
    if (b.status === 'open') s.openBatches.push(b);
  }
  for (const out of live(db.outputs)) {
    const oid = b2o.get(out.batchId);
    if (!oid) continue;
    const s = res.get(oid)!;
    s.outVol += out.vol;
    const ln = s.lines.find((x) => x.line.productId === out.productId);
    if (ln) { ln.factDona += out.dona; ln.factVol += out.vol; }
    else {
      let x = s.extra.find((e) => e.productId === out.productId);
      if (!x) { x = { productId: out.productId, dona: 0, vol: 0 }; s.extra.push(x); }
      x.dona += out.dona; x.vol += out.vol;
    }
  }
  for (const s of res.values()) {
    let got = 0;
    for (const ln of s.lines) {
      ln.leftDona = Math.max(0, ln.line.dona - ln.factDona);
      ln.done = ln.factDona >= ln.line.dona;
      got += Math.min(ln.factVol, ln.line.vol);
    }
    s.pct = s.planVol ? got / s.planVol : 0;
    s.complete = s.lines.length > 0 && s.lines.every((l) => l.done);
  }
  return res;
}
/** Kim qaysi buyruqni ko‘radi: egasi/menejer/omborchi — hammasini; arrachi — o‘ziga va o‘z stanogiga berilganini */
export function visibleOrders<T extends Pick<Order, 'workers' | 'machineId'>>(orders: T[], me: { role?: Role; empId?: string; machineIds?: string[] }): T[] {
  if (me.role !== 'arrachi') return orders;
  return orders.filter((o) =>
    (!me.empId || !o.workers.length || o.workers.includes(me.empId))
    && (!me.machineIds?.length || !o.machineId || me.machineIds.includes(o.machineId)));
}

/* ---------- Arradan nima o‘tdi: kirgan xom yog‘och (turi, o‘lchami) va chiqqan mahsulot (nomi) ---------- */
export interface FlowIn { label: string; count: number; vol: number }
export interface FlowOut { productId: string; dona: number; vol: number; len: number }
export function sawFlow(db: DB, from: number, to: number) {
  const loads = byId(db.loads), prods = byId(db.products);
  const ins = new Map<string, FlowIn>();
  const add = (label: string, count: number, vol: number) => { const x = ins.get(label) || { label, count: 0, vol: 0 }; x.count += count; x.vol += vol; ins.set(label, x); };
  for (const b of live(db.batches)) {
    if (b.at < from || b.at > to) continue;
    const l = loads.get(b.loadId);
    if (b.rows?.length) for (const r of b.rows) add(rawLabel(l, [r]), r.n, r.vol);
    else add(rawLabel(l, []), b.count, b.vol);
  }
  const outs = new Map<string, FlowOut>();
  for (const o of live(db.outputs)) {
    if (o.at < from || o.at > to) continue;
    const x = outs.get(o.productId) || { productId: o.productId, dona: 0, vol: 0, len: 0 };
    x.dona += o.dona; x.vol += o.vol; x.len += o.dona * (prods.get(o.productId)?.l || 0);
    outs.set(o.productId, x);
  }
  const inList = [...ins.values()].sort((a, b) => b.vol - a.vol);
  const outList = [...outs.values()].sort((a, b) => b.vol - a.vol);
  return { ins: inList, outs: outList, inVol: inList.reduce((a, x) => a + x.vol, 0), inCount: inList.reduce((a, x) => a + x.count, 0), outVol: outList.reduce((a, x) => a + x.vol, 0) };
}

/* ---------- Tayyor mahsulot qoldig‘i ---------- */
/** Ombor qatori. dona va boshqa *Dona maydonlari — asosiy miqdor: yog‘ochda dona, tovarda 1/1000 birlik (lib/units.ts) */
export interface StockRow { product: Product; dona: number; vol: number; len: number; inDona: number; soldDona: number; retDona: number; adjDona: number }

/** Kam qolgan mahsulotlar: qoldiq ≤ mahsulotning "kam qolish chegarasi" */
export interface LowRow { product: Product; left: number; min: number }
export function lowStock(db: DB, stock?: Map<string, StockRow>): LowRow[] {
  const st = stock || productStock(db);
  const out: LowRow[] = [];
  for (const s of st.values()) {
    const p = s.product;
    if (p.del || p.active === false || !(p.min && p.min > 0)) continue;
    if (s.dona <= p.min) out.push({ product: p, left: s.dona, min: p.min });
  }
  return out.sort((a, b) => a.left / a.min - b.left / b.min);
}
export function productStock(db: DB, until = Infinity): Map<string, StockRow> {
  const res = new Map<string, StockRow>();
  for (const p of db.products.filter((x) => !x.void)) res.set(p.id, { product: p, dona: 0, vol: 0, len: 0, inDona: 0, soldDona: 0, retDona: 0, adjDona: 0 });
  for (const o of live(db.outputs)) if (o.at <= until) { const s = res.get(o.productId); if (s) s.inDona += o.dona; }
  for (const rc of live(db.receipts)) if (rc.at <= until) for (const it of rc.items) { const s = res.get(it.productId); if (s) s.inDona += it.dona; }
  for (const sale of live(db.sales)) if (sale.at <= until) for (const it of sale.items) { const s = res.get(it.productId); if (s) s.soldDona += it.dona; }
  for (const r of live(db.returns)) if (r.at <= until) for (const it of r.items) { const s = res.get(it.productId); if (s) s.retDona += it.dona; }
  for (const a of live(db.adjusts)) if (a.productId && a.at <= until) { const s = res.get(a.productId); if (s) s.adjDona += a.dona || 0; }
  for (const s of res.values()) {
    s.dona = s.inDona - s.soldDona + s.retDona + s.adjDona;
    s.vol = s.dona * productPiece(s.product);
    s.len = s.dona * s.product.l;
  }
  return res;
}

/* ---------- Umumiy oqim (yuk devori) ---------- */
export interface Flow { inVol: number; doneVol: number; openVol: number; restVol: number }
export function flowTotals(db: DB, loadIds?: string[]): Flow {
  const st = loadStats(db);
  const f: Flow = { inVol: 0, doneVol: 0, openVol: 0, restVol: 0 };
  for (const s of st.values()) {
    if (loadIds && !loadIds.includes(s.load.id)) continue;
    f.inVol += s.inVol; f.doneVol += s.doneVol; f.openVol += s.openVol; f.restVol += s.restVol;
  }
  return f;
}

/** Soatlik oqim: [from, to] oralig‘ida har soat uchun arraga berilgan xom ashyo va chiqqan tayyor mahsulot (mm³) */
export function hourly(db: DB, from: number, to: number) {
  const hours: { t: number; logVol: number; outVol: number; doneVol: number }[] = [];
  for (let t = from; t <= to; t += 3_600_000) hours.push({ t, logVol: 0, outVol: 0, doneVol: 0 });
  const idx = (t: number) => Math.floor((t - from) / 3_600_000);
  for (const b of live(db.batches)) {
    if (b.at >= from && b.at <= to) { const h = hours[idx(b.at)]; if (h) h.logVol += b.vol; }
    if (b.status === 'done' && b.doneAt && b.doneAt >= from && b.doneAt <= to) { const h = hours[idx(b.doneAt)]; if (h) h.doneVol += b.vol; }
  }
  for (const o of live(db.outputs)) if (o.at >= from && o.at <= to) { const h = hours[idx(o.at)]; if (h) h.outVol += o.vol; }
  return hours;
}

/* ---------- Savdo hisobi ---------- */
export interface Qty { dona: number; vol: number; len: number }
/** Kiritilgan miqdorni (birlikda) donaga aylantirish. m³/metrda kiritilsa eng yaqin butun donaga yaxlitlanadi. */
export function qtyFrom(p: Pick<Product, 't' | 'w' | 'l'>, unit: SellUnit, value: number): Qty {
  const pv = productPiece(p);
  let dona = 0;
  if (unit === 'dona') dona = Math.round(value);
  else if (unit === 'm3') dona = pv ? mulDivRound(value, 1, pv) : 0;      // value — mm³
  else dona = p.l ? mulDivRound(value, 1, p.l) : 0;                      // value — mm
  return { dona, vol: dona * pv, len: dona * p.l };
}
/** Mahsulot narxi bo‘yicha summa (narx — product.unit birligida, minor) */
export function lineSum(unit: SellUnit, price: number, q: Qty): number {
  if (unit === 'q') return mulDivRound(price, q.dona, 1000);   // tovar: narx × (asosiy miqdor / 1000)
  if (unit === 'm3') return priceByVol(price, q.vol);
  if (unit === 'metr') return priceByLen(price, q.len);
  return price * q.dona;
}

/* ---------- Qarzlar ---------- */
export interface Bal { UZS: number; USD: number }
const zb = (): Bal => ({ UZS: 0, USD: 0 });
export const balToUZS = (b: Bal, rate100: number) => b.UZS + convert(b.USD, 'USD', 'UZS', rate100);

/** Mijozlar qarzi: musbat — mijoz bizga qarzdor */
export function clientBalances(db: DB, until = Infinity): Map<string, Bal> {
  const res = new Map<string, Bal>();
  const g = (id: string) => { let b = res.get(id); if (!b) { b = zb(); res.set(id, b); } return b; };
  for (const s of live(db.sales)) if (s.clientId && s.at <= until) g(s.clientId)[s.cur] += s.debt;
  for (const r of live(db.returns)) if (r.clientId && r.at <= until) g(r.clientId)[r.cur] -= (r.total - r.refund);
  for (const p of live(db.clientPays)) if (p.at <= until) g(p.clientId)[p.applyCur] -= p.applyAmt;
  return res;
}
/** Ta'minotchilarga qarzimiz: musbat — biz qarzdormiz */
export function supplierBalances(db: DB, until = Infinity): Map<string, Bal> {
  const res = new Map<string, Bal>();
  const g = (id: string) => { let b = res.get(id); if (!b) { b = zb(); res.set(id, b); } return b; };
  for (const l of live(db.loads)) if (l.at <= until) g(l.supplierId)[l.cur] += l.total - l.paid;
  for (const r of live(db.receipts)) if (r.at <= until && r.supplierId) g(r.supplierId)[r.cur] += r.total - r.paid;
  for (const p of live(db.supplierPays)) if (p.at <= until) g(p.supplierId)[p.applyCur] -= p.applyAmt;
  return res;
}
/** Muddati o‘tgan nasiyalar (FIFO: eski sotuvlar birinchi yopiladi) */
export function overdue(db: DB, now = Date.now()) {
  const out: { clientId: string; saleId: string; due: number; left: number; cur: Cur }[] = [];
  const bal = clientBalances(db);
  for (const [cid, b] of bal) {
    for (const cur of ['UZS', 'USD'] as Cur[]) {
      let left = b[cur];
      if (left <= 0) continue;
      const sales = live(db.sales).filter((s) => s.clientId === cid && s.cur === cur && s.debt > 0).sort((a, c) => c.at - a.at);
      for (const s of sales) { // eng yangidan orqaga: qolgan qarz eng yangi sotuvlarga tegishli
        if (left <= 0) break;
        const part = Math.min(left, s.debt);
        if (s.due && s.due < startOfDay(now)) out.push({ clientId: cid, saleId: s.id, due: s.due, left: part, cur });
        left -= part;
      }
    }
  }
  return out;
}

/* ---------- Hodimlar ish haqi ---------- */
/** Mahsulot bo‘yicha ishbay: qaysi mahsulotdan qancha va qancha pul (hodim ulushi) */
export interface PayLine { productId: string; dona: number; len: number; vol: number; sum: number }
export interface PayCalc { earned: number; base: number; units: number; unitLabel: string; bonus: number; fine: number; paid: number; balance: number; days: number; lines?: PayLine[]; missing?: string[] }

/** Tayyor mahsulot uchun arrachi haqi (butun partiya uchun, so‘m): dona × narx, metr × narx yoki m³ × narx */
export function outputPay(o: Pick<Output, 'dona' | 'vol'>, p: Pick<Product, 'l' | 'sawPay'> | undefined): number {
  const sp = p?.sawPay;
  if (!sp || !(sp.rate > 0)) return 0;
  if (sp.unit === 'dona') return Math.round(sp.rate * o.dona);
  if (sp.unit === 'metr') return priceByLen(sp.rate, o.dona * (p!.l || 0));
  return priceByVol(sp.rate, o.vol);
}
export function payroll(db: DB, emp: Employee, from: number, to: number): PayCalc {
  let base = 0, units = 0, unitLabel = '', days = 0;
  let lines: PayLine[] | undefined, missingIds: string[] | undefined;
  if (emp.pay === 'kunbay') {
    for (const a of live(db.attendance)) if (a.empId === emp.id) { const t = new Date(a.day + 'T12:00').getTime(); if (t >= from && t <= to) days += a.part; }
    base = Math.round(emp.rate * days); units = days; unitLabel = 'kun';
  } else if (emp.pay === 'ishbay') {
    const basis = emp.basis || 'm3_log';
    if (basis === 'product') {
      // Har mahsulot o‘z narxida: arrachi haqi (dona / metr / m³) × chiqqan miqdor, partiyadagi ishchilar soniga teng bo‘linadi
      const prods = byId(db.products);
      const by = new Map<string, PayLine>();
      const missing = new Set<string>();
      for (const o of live(db.outputs)) {
        if (o.at < from || o.at > to || !o.workers.includes(emp.id)) continue;
        const k = o.workers.length || 1;
        const p = prods.get(o.productId);
        if (!p?.sawPay || !(p.sawPay.rate > 0)) missing.add(o.productId);
        const x = by.get(o.productId) || { productId: o.productId, dona: 0, len: 0, vol: 0, sum: 0 };
        x.dona += o.dona / k; x.len += Math.round((o.dona * (p?.l || 0)) / k); x.vol += Math.round(o.vol / k);
        x.sum += mulDivRound(outputPay(o, p), 1, k);
        by.set(o.productId, x);
      }
      lines = [...by.values()].sort((a, b) => b.sum - a.sum);
      missingIds = [...missing];
      base = lines.reduce((a, l) => a + l.sum, 0);
      units = lines.reduce((a, l) => a + l.dona, 0);
      unitLabel = 'dona';
    } else if (basis === 'm3_log' || basis === 'log_dona') {
      // Arralangan (yakunlangan partiya) yog‘och: m³ yoki dona, partiyadagi ishchilar soniga teng bo‘linadi
      for (const b of live(db.batches)) if (b.status === 'done' && b.doneAt && b.doneAt >= from && b.doneAt <= to && b.workers.includes(emp.id)) units += basis === 'log_dona' ? b.count / (b.workers.length || 1) : Math.round(b.vol / b.workers.length);
      if (basis === 'log_dona') { base = Math.round(emp.rate * units); unitLabel = `dona ${raw()}`; }
      else { base = priceByVol(emp.rate, units); unitLabel = `m³ ${raw()}`; }
    } else {
      for (const o of live(db.outputs)) if (o.at >= from && o.at <= to && o.workers.includes(emp.id)) units += basis === 'dona' ? o.dona / o.workers.length : Math.round(o.vol / o.workers.length);
      if (basis === 'dona') { base = Math.round(emp.rate * units); unitLabel = 'dona'; }
      else { base = priceByVol(emp.rate, units); unitLabel = 'm³ mahsulot'; }
    }
  } else {
    // oylik: har oy uchun kun ulushi bo‘yicha (to‘liq oy — to‘liq maosh)
    const start = Math.max(from, startOfDay(emp.at));
    let t = startOfMonth(start);
    while (t <= to) {
      const mEnd = startOfNextMonth(t) - 1;
      const a = Math.max(t, start), b = Math.min(mEnd, to);
      if (b >= a) {
        const d = Math.round((startOfDay(b) - startOfDay(a)) / DAY) + 1;
        const dim = daysInMonth(t);
        base += mulDivRound(emp.rate, Math.min(d, dim), dim);
        days += Math.min(d, dim);
      }
      t = startOfNextMonth(t);
    }
    units = days; unitLabel = 'kun';
  }
  let bonus = 0, fine = 0, paid = 0;
  for (const p of live(db.salaryPays)) if (p.empId === emp.id && p.at >= from && p.at <= to) {
    if (p.kind === 'bonus') bonus += p.amt; else if (p.kind === 'jarima') fine += p.amt; else paid += p.amt;
  }
  const earned = base + bonus - fine;
  return { earned, base, units, unitLabel, bonus, fine, paid, balance: earned - paid, days, ...(lines ? { lines, missing: missingIds } : {}) };
}

/* ---------- Pul oqimi (kassa) ---------- */
export interface CashRow { t: number; kind: string; text: string; cur: Cur; amt: number; method: string; sign: 1 | -1; ref: string }
export function cashflow(db: DB, from: number, to: number): CashRow[] {
  const rows: CashRow[] = [];
  const inR = (t: number) => t >= from && t <= to;
  const cl = byId(db.clients), sp = byId(db.suppliers), em = byId(db.employees);
  for (const s of live(db.sales)) if (inR(s.at)) for (const p of s.pays) if (p.amt) rows.push({ t: s.at, kind: 'Sotuv', text: s.clientId ? cl.get(s.clientId)?.name || '' : s.clientName || 'Xaridor', cur: s.cur, amt: p.amt, method: p.method, sign: 1, ref: s.id });
  for (const p of live(db.clientPays)) if (inR(p.at)) rows.push({ t: p.at, kind: 'Mijoz to‘lovi', text: cl.get(p.clientId)?.name || '', cur: p.cur, amt: p.amt, method: p.method, sign: 1, ref: p.id });
  for (const r of live(db.returns)) if (inR(r.at) && r.refund) rows.push({ t: r.at, kind: 'Qaytarish', text: r.clientId ? cl.get(r.clientId)?.name || '' : 'Xaridor', cur: r.cur, amt: r.refund, method: r.refundMethod || 'naqd', sign: -1, ref: r.id });
  for (const l of live(db.loads)) if (inR(l.at) && l.paid) rows.push({ t: l.at, kind: 'Yuk uchun', text: sp.get(l.supplierId)?.name || '', cur: l.cur, amt: l.paid, method: l.payMethod || 'naqd', sign: -1, ref: l.id });
  for (const r of live(db.receipts)) if (inR(r.at) && r.paid) rows.push({ t: r.at, kind: 'Tovar kirimi', text: (r.supplierId && sp.get(r.supplierId)?.name) || 'Ta’minotchisiz', cur: r.cur, amt: r.paid, method: r.payMethod || 'naqd', sign: -1, ref: r.id });
  for (const p of live(db.supplierPays)) if (inR(p.at)) rows.push({ t: p.at, kind: 'Ta’minotchiga', text: sp.get(p.supplierId)?.name || '', cur: p.cur, amt: p.amt, method: p.method, sign: -1, ref: p.id });
  for (const e of live(db.expenses)) if (inR(e.at)) rows.push({ t: e.at, kind: 'Harajat', text: e.cat + (e.note ? ': ' + e.note : ''), cur: e.cur, amt: e.amt, method: e.method, sign: -1, ref: e.id });
  for (const p of live(db.salaryPays)) if (inR(p.at) && (p.kind === 'avans' || p.kind === 'oylik')) rows.push({ t: p.at, kind: p.kind === 'avans' ? 'Avans' : 'Ish haqi', text: em.get(p.empId)?.name || '', cur: 'UZS', amt: p.amt, method: p.method, sign: -1, ref: p.id });
  return rows.sort((a, b) => b.t - a.t);
}

/** Valyuta bo‘yicha yig‘indi */
export function sumBy(rows: { cur: Cur; amt: number; sign?: number }[]): Bal {
  const b = zb();
  for (const r of rows) b[r.cur] += r.amt * (r.sign ?? 1);
  return b;
}

/* ---------- Tannarx va foyda (taxminiy) ----------
   Xom ashyo tannarxi: yukning 1 m³ narxi. Mahsulot tannarxi = sarflangan xom ashyo hajmi ulushi bo‘yicha.
   Bu yerda oddiy usul: davr sotuvi − davrda arraga berilgan xom ashyo qiymati − harajatlar − ish haqi. */
export function rawCostUZS(db: DB, from: number, to: number): number {
  const loads = byId(live(db.loads));
  let s = 0;
  for (const b of live(db.batches)) if (b.at >= from && b.at <= to) {
    const l = loads.get(b.loadId);
    if (!l) continue;
    s += convert(priceByVol(l.price, b.vol), l.cur, 'UZS', l.rate100);
  }
  return s;
}
