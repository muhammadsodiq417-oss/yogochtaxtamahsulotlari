/* Kichik kiritish oynalari: kurs, arraga berish, tayyor mahsulot, to‘lovlar, harajat, ma'lumotnomalar */
import { useMemo, useState } from 'preact/hooks';
import { dialog, closeDialog, openDialog } from './dialog';
import { Sheet, Field, NumInput, MoneyInput, Seg, Select, Stepper, Picker, toast, Kv } from './kit';
import { Icon } from './icons';
import { db, put, update } from '../data/store';
import { session, role, logEvent, createUser, changeOwnPassword, isServer, setLocalPassword } from '../data/auth';
import { can, isBoss } from '../data/perm';
import { settings, rate, maps, activeProducts, activeMachines, activeEmployees, fmtBal, categories } from './hooks';
import { GOODS_UNITS, unitOf, decOf, fmtQ, isGoods, type GoodsUnit } from '../lib/units';
import { loadStats, batchStats, productStock, clientBalances, supplierBalances, live, productPiece, qtyFrom, exactVol, lineOf, planFromRecipe, recipeShare, orderStats, visibleOrders, rawLabel, rowPiece, rowText, hasRows, outputPay } from '../domain/calc';
import { raw, Raw } from '../lib/words';
import { convert, fmtAmt, fmtDona, fmtInt, fmtLen, fmtRate, fmtVol, fmtScaled, fmtUZS, M3, mulDivRound, type Cur } from '../lib/num';
import { fmtDateTime, fmtRel, toLocalInput, fromLocalInput, dayKey, toDateInput, fromDateInput, fmtLong } from '../lib/dates';
import { PAY_LABEL, ROLE_LABEL, type PayMethod, type Role, type SalaryKind, type PayType, type PieceBasis, type SellUnit, type LoadRow, type Product, type OrderLine, type RecipeOut } from '../data/types';
import { go } from './router';

const PAYS: [PayMethod, string][] = Object.entries(PAY_LABEL) as any;
const CURS: [Cur, string][] = [['UZS', 'so‘m'], ['USD', '$']];

function Foot({ onSave, label = 'Saqlash', disabled, busy }: { onSave: () => void; label?: string; disabled?: boolean; busy?: boolean }) {
  return <><button class="btn" onClick={closeDialog}>Bekor qilish</button><button class="btn pri" disabled={disabled || busy} onClick={onSave}>{busy ? 'Saqlanmoqda…' : label}</button></>;
}
function useBusy(): [boolean, (fn: () => Promise<void>) => Promise<void>] {
  const [b, setB] = useState(false);
  return [b, async (fn) => { if (b) return; setB(true); try { await fn(); } catch (e: any) { toast(e?.message || 'Xatolik', true); } finally { setB(false); } }];
}
function When({ value, onChange }: { value: number; onChange: (t: number) => void }) {
  return <Field label="Vaqti"><input class="inp" type="datetime-local" value={toLocalInput(value)} max={toLocalInput(Date.now() + 3600_000)} onInput={(e) => onChange(fromLocalInput((e.target as HTMLInputElement).value))} /></Field>;
}

/* ---------- Kurs ---------- */
function RateForm() {
  const [v, setV] = useState<number | null>(rate.value || null);
  const [busy, run] = useBusy();
  const hist = live(db.value.rates).slice().reverse().slice(0, 8);
  const save = () => run(async () => {
    if (!v || v < 100_00 || v > 100_000_00) throw new Error('Kursni to‘g‘ri kiriting (masalan 12 790)');
    const old = rate.value;
    await put('rates', { rate100: v });
    await logEvent('kurs', `Kurs o‘zgardi: ${old ? fmtRate(old) : '—'} dan ${fmtRate(v)} so‘mga`);
    toast('Kurs saqlandi'); closeDialog();
  });
  return (
    <Sheet title="Dollar kursi" onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!v} />}>
      <Field label="1 $ necha so‘m" hint="Kurs qo‘lda belgilanadi. Har bir sotuv va to‘lov o‘z vaqtidagi kurs bilan saqlanadi."><NumInput value={v} onValue={setV} scale={2} unit="so‘m" autoFocus /></Field>
      {hist.length > 0 && <div><div class="muted small" style="margin-bottom:4px">Oldingi kurslar</div>{hist.map((r) => <Kv key={r.id} k={`${fmtDateTime(r.at)}, ${r.byName || ''}`} v={fmtRate(r.rate100)} />)}</div>}
    </Sheet>
  );
}

/* ---------- Arraga berish (partiya) ---------- */
function BatchForm({ orderId }: { orderId?: string }) {
  const me = session.value!;
  const st = loadStats(db.value);
  const loads = [...st.values()].filter((s) => s.restVol > 0 && s.restCount > 0).sort((a, b) => b.load.at - a.load.at);
  const machines = activeMachines.value.filter((m) => !me.machineIds?.length || me.machineIds.includes(m.id));
  const ost = orderStats(db.value);
  const orders = visibleOrders([...ost.values()].filter((x) => x.order.status === 'open' && st.get(x.order.loadId)?.restCount).map((x) => x.order), { role: role.value, empId: me.empId, machineIds: me.machineIds });
  const o0 = orderId ? ost.get(orderId)?.order : undefined;
  const [oid, setOid] = useState(o0?.id || '');
  const [loadId, setLoadId] = useState(o0?.loadId || loads[0]?.load.id || '');
  const [machineId, setMachineId] = useState((o0?.machineId && machines.some((m) => m.id === o0.machineId) ? o0.machineId : '') || machines[0]?.id || '');
  const emps = activeEmployees.value;
  const [workers, setWorkers] = useState<string[]>(o0?.workers.length ? o0.workers : me.empId ? [me.empId] : []);
  const ord = oid ? ost.get(oid) : undefined;
  const pickOrder = (id: string) => {
    setOid(id);
    const o = ost.get(id)?.order;
    if (!o) return;
    setLoadId(o.loadId); setPick({}); setManVol(null);
    if (o.machineId && machines.some((m) => m.id === o.machineId)) setMachineId(o.machineId);
    if (o.workers.length) setWorkers(o.workers);
  };
  const s = st.get(loadId);
  const [pick, setPick] = useState<Record<number, number>>({});
  const [count, setCount] = useState(1);
  const [manVol, setManVol] = useState<number | null>(null);
  const [at, setAt] = useState(Date.now());
  const [busy, run] = useBusy();
  // GOST (diametr) yoki o‘lcham bo‘yicha yuk: qatordan nechta berilishi tanlanadi, hajm o‘zi chiqadi
  const gost = hasRows(s?.load);
  const rows: LoadRow[] = gost && s ? s.restRows.filter((r) => (pick[r.d] || 0) > 0).map((r) => ({ ...r, n: pick[r.d], vol: rowPiece(s.load, r) * pick[r.d] })) : [];
  const n = gost ? rows.reduce((a, r) => a + r.n, 0) : count;
  const avg = s && s.load.count ? Math.round(s.load.vol / s.load.count) : 0;
  const vol = gost ? rows.reduce((a, r) => a + r.vol, 0) : (manVol ?? avg * count);
  const err = !s ? 'Yuk tanlang' : !machineId ? 'Stanok tanlang' : n <= 0 ? `${Raw()} sonini kiriting` : n > s.restCount ? `Omborda ${s.restCount} dona ${raw()} qolgan` : vol <= 0 ? 'Hajm noto‘g‘ri' : vol > s.restVol ? `Omborda ${fmtVol(s.restVol)} qolgan` : !workers.length && !(role.value === 'arrachi' && me.empId) ? 'Arrachini tanlang' : '';
  const orderLeft = ord ? Math.max(0, ord.order.inVol - ord.givenVol) : 0;
  const save = () => run(async () => {
    if (err) throw new Error(err);
    // Arrachi o‘zi uchun beradi: o‘zi partiyada bo‘lishi shart (ish haqi shunga yoziladi)
    const ws = role.value === 'arrachi' && me.empId && !workers.includes(me.empId) ? [me.empId, ...workers] : workers;
    await put('batches', { at, loadId, machineId, workers: ws, rows, count: n, vol, status: 'open', ...(oid ? { orderId: oid } : {}) });
    toast(`Arraga berildi: ${n} dona, ${fmtVol(vol)}`); closeDialog();
  });
  if (!loads.length) return <Sheet title="Arraga berish" onClose={closeDialog}><div class="empty"><b>Omborda {raw()} yo‘q</b><span>Avval yuk qabul qiling.</span>{can(role.value, 'loads') && <button class="btn pri" onClick={() => { closeDialog(); go('loads/new'); }}>Yuk qabul qilish</button>}</div></Sheet>;
  const lm = maps.value.loads;
  return (
    <Sheet title={`${Raw()}ni arraga berish`} onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} label="Arraga berish" />}>
      {orders.length > 0 && <Field label="Buyruq bo‘yicha"><Select value={oid} onChange={(v) => (v ? pickOrder(v) : setOid(''))} placeholder="Buyruqsiz" options={orders.map((o) => [o.id, `${o.raw || rawLabel(lm.get(o.loadId))}: ${fmtVol(o.inVol)} → ${o.lines.map((l) => maps.value.products.get(l.productId)?.name || '').join(' + ')}`])} /></Field>}
      {ord ? (
        <div class="io io-in">
          <span class="small muted">Xom yog‘och</span>
          <b>{rawLabel(s?.load, s?.restRows)}</b>
          <span class="small">Buyruq: {fmtVol(ord.order.inVol)}, berildi {fmtVol(ord.givenVol)}, qoldi <b>{fmtVol(orderLeft)}</b></span>
        </div>
      ) : (
        <Field label="Qaysi yukdan"><Select value={loadId} onChange={(v) => { setLoadId(v); setPick({}); setManVol(null); }} options={loads.map((x) => [x.load.id, `${rawLabel(x.load, x.restRows)} · ${maps.value.suppliers.get(x.load.supplierId)?.name || ''} · qoldi ${fmtVol(x.restVol)}, ${x.restCount} ta`])} /></Field>
      )}
      <Field label="Stanok"><Seg value={machineId} onChange={setMachineId} options={machines.map((m) => [m.id, m.name])} /></Field>
      <Field label="Arrachilar" hint="Ishbay haqi tanlanganlar o‘rtasida teng bo‘linadi">
        <div class="row" style="gap:6px">{emps.map((e) => { const on = workers.includes(e.id); return <button type="button" key={e.id} class={'chip ' + (on ? 'saw' : 'neutral')} style="height:38px;padding:0 14px;cursor:pointer;border:0" aria-pressed={on} onClick={() => setWorkers(on ? workers.filter((x) => x !== e.id) : [...workers, e.id])}>{on && <Icon name="check" size={14} />}{e.name}</button>; })}{!emps.length && <span class="muted small">Hodimlar bo‘limida arrachilarni qo‘shing</span>}</div>
      </Field>
      {s && gost && (
        <div class="stack" style="gap:6px">
          <div class="muted small">{s.load.method === 'size' ? `Qaysi o‘lchamdan nechta ${raw()} beriladi` : `Diametr bo‘yicha nechta ${raw()} beriladi (${fmtLen(s.load.len)} uzunlik)`}</div>
          {s.restRows.map((r) => (
            <div key={r.d} class="row" style="justify-content:space-between;gap:8px">
              <span style="min-width:120px"><b>{rowText(s.load, r)}</b> <span class="muted small">qoldi {r.n} ta</span></span>
              <div style="width:170px"><Stepper value={pick[r.d] || 0} onValue={(v) => setPick({ ...pick, [r.d]: Math.min(v, r.n) })} /></div>
            </div>
          ))}
        </div>
      )}
      {s && !gost && (
        <div class="grid2">
          <Field label={`${Raw()} soni`}><Stepper value={count} min={1} onValue={(v) => { setCount(v); setManVol(null); }} /></Field>
          <Field label="Hajm" hint={`O‘rtacha: ${fmtVol(avg, 3)} × ${count}`}><NumInput value={vol} onValue={setManVol} scale={9} maxDec={3} unit="m³" /></Field>
        </div>
      )}
      <When value={at} onChange={setAt} />
      <div class="panel tint row between"><span>{n} dona {raw()}</span><b class="big" style="font-size:28px">{fmtVol(vol)}</b></div>
      {err && n > 0 && <div class="alert">{err}</div>}
      {!err && ord && vol > orderLeft && <div class="alert warn">Buyruqdagidan {fmtVol(vol - orderLeft, 3)} ko‘p berilyapti. Kerak bo‘lsa saqlashingiz mumkin.</div>}
    </Sheet>
  );
}

/* ---------- Tayyor mahsulot kiritish ---------- */
function OutputForm({ batchId }: { batchId?: string }) {
  const me = session.value!;
  const bst = batchStats(db.value);
  // Arrachi faqat o‘zi ishlayotgan partiyani ko‘radi (hodim kartasi bog‘langan bo‘lsa), aks holda o‘z stanoklari
  const mineOnly = role.value === 'arrachi' && !!me.empId;
  const open = live(db.value.batches).filter((b) => b.status === 'open' && (mineOnly ? b.workers.includes(me.empId!) : (!me.machineIds?.length || me.machineIds.includes(b.machineId)))).sort((a, b) => b.at - a.at);
  const [bid, setBid] = useState(batchId || open[0]?.id || '');
  const prods = activeProducts.value;
  const ost = orderStats(db.value);
  const orderOf = (id: string) => { const ob = bst.get(id)?.batch.orderId; return ob ? ost.get(ob) : undefined; };
  const firstPlan = (id: string) => { const os = orderOf(id); return (os?.lines.find((l) => !l.done) || os?.lines[0])?.line.productId; };
  const [pid, setPid] = useState(firstPlan(bid) || prods[0]?.id || '');
  const [dona, setDona] = useState(0);
  const [close, setClose] = useState(false);
  const [at, setAt] = useState(Date.now());
  const [busy, run] = useBusy();
  const b = bst.get(bid);
  const os = orderOf(bid);
  const planLine = os?.lines.find((l) => l.line.productId === pid);
  const p = maps.value.products.get(pid);
  const vol = p ? dona * productPiece(p) : 0;
  const pay = p ? outputPay({ dona, vol }, p) : 0;
  const workerByProduct = !!b && b.batch.workers.some((w) => { const e = maps.value.employees.get(w); return e?.pay === 'ishbay' && e.basis === 'product'; });
  const after = b ? b.outVol + vol : 0;
  const err = !b ? 'Partiyani tanlang' : !p ? 'Mahsulotni tanlang' : dona <= 0 ? 'Dona sonini kiriting' : after > b.batch.vol ? `Chiqim ${raw()} hajmidan (${fmtVol(b.batch.vol)}) oshib ketdi. Sonni tekshiring.` : '';
  const save = () => run(async () => {
    if (err) throw new Error(err);
    await put('outputs', { at, batchId: bid, machineId: b!.batch.machineId, productId: pid, dona, vol, workers: b!.batch.workers });
    if (close) await update('batches', bid, { status: 'done', doneAt: at });
    toast(`Kiritildi: ${p!.name}, ${dona} dona${pay ? `. Ish haqi: ${fmtUZS(pay)}` : ''}`);
    closeDialog();
  });
  if (!open.length) return <Sheet title="Tayyor mahsulot" onClose={closeDialog}><div class="empty"><b>{mineOnly ? 'Sizda arrada partiya yo‘q' : 'Arrada partiya yo‘q'}</b><span>Avval {raw()}ni arraga bering.</span><button class="btn pri" onClick={() => openDialog('batch')}>Arraga berish</button></div></Sheet>;
  if (!prods.length) return <Sheet title="Tayyor mahsulot" onClose={closeDialog}><div class="empty"><b>Mahsulotlar ro‘yxati bo‘sh</b><span>Sozlamalarda taxta, brus kabi mahsulotlarni o‘lchami bilan qo‘shing.</span>{isBoss(role.value) && <button class="btn pri" onClick={() => openDialog('product')}>Mahsulot qo‘shish</button>}</div></Sheet>;
  return (
    <Sheet title="Tayyor mahsulot kiritish" onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} label="Kiritish" />}>
      <Field label="Partiya (stanok)"><Select value={bid} onChange={(v) => { setBid(v); const fp = firstPlan(v); if (fp) setPid(fp); }} options={open.map((x) => [x.id, `${maps.value.machines.get(x.machineId)?.name || 'Stanok'}: ${rawLabel(maps.value.loads.get(x.loadId), x.rows)}, ${x.count} dona, ${fmtVol(x.vol)}${x.orderId ? ', buyruq' : ''}`])} /></Field>
      {b && <div class="small muted">Shu partiyadan chiqdi: {fmtVol(b.outVol)} ({b.outDona} dona). Chiqim {Math.round(b.yieldPct * 100)}%.</div>}
      {os && (
        <div class="stack" style="gap:6px">
          <span class="small muted">Buyruqdagi mahsulotlar: bittasini bosing</span>
          <div class="plan-pick">
            {os.lines.map((l) => {
              const pp = maps.value.products.get(l.line.productId);
              const on = l.line.productId === pid;
              return <button type="button" key={l.line.productId} class={on ? 'on' : ''} aria-pressed={on} onClick={() => setPid(l.line.productId)}><b>{pp?.name || '—'}</b><span>{l.done ? 'bajarildi' : `qoldi ${fmtInt(l.leftDona)} dona`}</span></button>;
            })}
          </div>
        </div>
      )}
      <Field label="Mahsulot"><Select value={pid} onChange={setPid} options={prods.map((x) => [x.id, x.name])} /></Field>
      {planLine && <div class="small">Buyruq: <b>{fmtInt(planLine.line.dona)} dona</b>, chiqdi {fmtInt(planLine.factDona)}, qoldi <b>{fmtInt(planLine.leftDona)}</b></div>}
      {os && !planLine && p && <div class="alert warn">Bu mahsulot buyruqda yo‘q. Kerak bo‘lsa baribir kiritishingiz mumkin.</div>}
      <Field label="Soni"><Stepper value={dona} onValue={setDona} /></Field>
      {p && <div class="panel tint stack" style="gap:2px"><Kv k="Hajm" v={fmtVol(vol, 3)} /><Kv k="Uzunlik" v={fmtLen(dona * p.l)} /><Kv k="1 dona" v={fmtVol(productPiece(p), 4)} />
        {p.sawPay?.rate ? <Kv k={`Arrachi haqi (${fmtUZS(p.sawPay.rate)} / ${p.sawPay.unit === 'm3' ? 'm³' : p.sawPay.unit})`} v={b && b.batch.workers.length > 1 ? `${fmtUZS(pay)} ÷ ${b.batch.workers.length} = ${fmtUZS(Math.round(pay / b.batch.workers.length))}` : fmtUZS(pay)} /> : null}
      </div>}
      {p && !p.sawPay?.rate && workerByProduct && <div class="alert warn">Bu mahsulotga arrachi haqi belgilanmagan.{isBoss(role.value) ? ' Mahsulotni tahrirlab “Arrachi haqi”ni yozing.' : ' Admin belgilashi kerak.'}</div>}
      <When value={at} onChange={setAt} />
      <label class="check"><input type="checkbox" checked={close} onChange={(e) => setClose((e.target as HTMLInputElement).checked)} />Partiya tugadi (qolgani otxod va qipiq)</label>
      {err && dona > 0 && <div class="alert">{err}</div>}
    </Sheet>
  );
}

function CloseBatchForm({ batchId }: { batchId: string }) {
  const b = batchStats(db.value).get(batchId);
  const [busy, run] = useBusy();
  if (!b) return null;
  const save = () => run(async () => { await update('batches', batchId, { status: 'done', doneAt: Date.now() }); toast('Partiya yakunlandi'); closeDialog(); });
  return (
    <Sheet title="Partiyani yakunlash" onClose={closeDialog} footer={<Foot onSave={save} busy={busy} label="Yakunlash" />}>
      <Kv k={Raw()} v={`${b.batch.count} dona, ${fmtVol(b.batch.vol)}`} />
      <Kv k="Tayyor mahsulot" v={`${fmtVol(b.outVol)}, ${b.outDona} dona`} />
      <Kv k="Otxod va qipiq" v={fmtVol(Math.max(0, b.batch.vol - b.outVol))} />
      <Kv k="Chiqim" v={`${Math.round(b.yieldPct * 1000) / 10}%`} />
      {b.outDona === 0 && <div class="alert warn">Bu partiyadan hali tayyor mahsulot kiritilmagan.</div>}
    </Sheet>
  );
}

/* ---------- Mahsulot qatorlari: m³, metr yoki dona bilan qo‘lda kiritish ---------- */
type LineDraft = { productId: string; unit: SellUnit; qty: number | null };
const UNITS: [SellUnit, string][] = [['m3', 'm³'], ['metr', 'metr'], ['dona', 'dona']];
const unitScale = (u: SellUnit) => (u === 'm3' ? 9 : u === 'metr' ? 3 : 0);
const fmt1 = (x: number) => fmtScaled(Math.round(x * 10), 1, 1, true);

/** Qator hajmi: round — butun donaga (buyruq), aks holda aniq (andoza normasi) */
function lineCalc(p: Product | undefined, l: LineDraft, round: boolean) {
  if (!p || !l.qty || l.qty <= 0) return null;
  const pv = productPiece(p);
  if (round) { const q = qtyFrom(p, l.unit, l.qty); return { dona: q.dona, vol: q.vol, len: q.len }; }
  const vol = exactVol(p, l.unit, l.qty);
  return { dona: pv ? vol / pv : 0, vol, len: p.t * p.w ? vol / (p.t * p.w) : 0 };
}
/** Birlik almashtirilganda miqdorni saqlab qolish */
function reUnit(p: Product | undefined, l: LineDraft, unit: SellUnit, round: boolean): LineDraft {
  const c = lineCalc(p, l, round);
  if (!p || !c) return { ...l, unit, qty: null };
  const qty = unit === 'm3' ? Math.round(c.vol) : unit === 'metr' ? Math.round(c.len) : Math.round(c.dona);
  return { ...l, unit, qty };
}
function LinesEditor({ lines, onChange, base, round, baseLabel }: { lines: LineDraft[]; onChange: (l: LineDraft[]) => void; base: number; round: boolean; baseLabel: string }) {
  const prods = activeProducts.value;
  const pm = maps.value.products;
  const set = (i: number, patch: Partial<LineDraft>) => onChange(lines.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  return (
    <div class="stack" style="gap:10px">
      {lines.map((l, i) => {
        const p = pm.get(l.productId);
        const c = lineCalc(p, l, round);
        return (
          <div key={i} class="panel line-ed stack" style="gap:8px">
            <div class="row" style="gap:8px;flex-wrap:nowrap">
              <span class="ln-no">{i + 1}</span>
              <div class="grow"><Select value={l.productId} onChange={(v) => set(i, { productId: v })} placeholder="Mahsulotni tanlang" options={prods.map((x) => [x.id, x.name])} /></div>
              {lines.length > 1 && <button type="button" class="icon-btn" aria-label="Qatorni olib tashlash" onClick={() => onChange(lines.filter((_, k) => k !== i))}><Icon name="close" size={18} /></button>}
            </div>
            <div class="grid2">
              <Seg small value={l.unit} onChange={(u) => set(i, reUnit(p, l, u, round))} options={UNITS} label="O‘lchov birligi" />
              <NumInput value={l.qty} onValue={(v) => set(i, { qty: v })} scale={unitScale(l.unit)} maxDec={l.unit === 'm3' ? 3 : l.unit === 'metr' ? 2 : 0} unit={l.unit === 'm3' ? 'm³' : l.unit === 'metr' ? 'm' : 'dona'} placeholder="0" />
            </div>
            {c && <div class="small muted">= {round ? fmtInt(c.dona) : fmt1(c.dona)} dona · {fmtLen(Math.round(c.len))} · {fmtVol(c.vol, 3)}{base > 0 ? ` · ${baseLabel}ning ${Math.round((c.vol / base) * 1000) / 10}%` : ''}</div>}
          </div>
        );
      })}
      <button type="button" class="btn sm ghost" onClick={() => onChange([...lines, { productId: '', unit: 'm3', qty: null }])}><Icon name="plus" size={16} />Yana mahsulot</button>
    </div>
  );
}
const defaultLines = (): LineDraft[] => { const ps = activeProducts.value; return [0, 1].map((k) => ({ productId: ps[k]?.id || '', unit: 'm3' as SellUnit, qty: null })); };
function linesError(lines: LineDraft[], base: number, round: boolean): string {
  const pm = maps.value.products;
  const filled = lines.filter((l) => l.productId && l.qty && l.qty > 0);
  if (!filled.length) return 'Kamida bitta mahsulot va miqdorini kiriting';
  if (lines.some((l) => !l.productId && l.qty)) return 'Mahsulotni tanlang';
  const ids = filled.map((l) => l.productId);
  if (new Set(ids).size !== ids.length) return 'Bir mahsulot ikki marta yozilgan';
  const total = filled.reduce((a, l) => a + (lineCalc(pm.get(l.productId), l, round)?.vol || 0), 0);
  if (round && filled.some((l) => (lineCalc(pm.get(l.productId), l, true)?.dona || 0) < 1)) return 'Miqdor 1 donadan kam chiqdi';
  if (base > 0 && total > base) return `Chiqadigan mahsulot (${fmtVol(total, 3)}) xom yog‘ochdan (${fmtVol(base, 3)}) ko‘p bo‘lishi mumkin emas`;
  return '';
}

/* ---------- Andoza: 1 m³ xom yog‘ochdan nima chiqadi ---------- */
function RecipeForm({ id }: { id?: string }) {
  const cur = id ? db.value.recipes.find((x) => x.id === id) : null;
  const pm = maps.value.products;
  const [species, setSpecies] = useState(cur?.species || settings.value.species?.[0] || '');
  const [lines, setLines] = useState<LineDraft[]>(cur ? cur.outs.map((o) => ({ productId: o.productId, unit: o.unit, qty: o.qty })) : defaultLines());
  const [name, setName] = useState(cur?.name || '');
  const [busy, run] = useBusy();
  const filled = lines.filter((l) => l.productId && l.qty && l.qty > 0);
  const auto = `${species || 'Yog‘och'} → ${filled.map((l) => (pm.get(l.productId)?.name || '').split(' ')[0]).join(' + ') || '…'}`;
  const total = filled.reduce((a, l) => a + (lineCalc(pm.get(l.productId), l, false)?.vol || 0), 0);
  const err = linesError(lines, M3, false) || (!id && db.value.recipes.some((r) => !r.del && r.name === (name.trim() || auto)) ? 'Bu nomli andoza bor' : '');
  const save = () => run(async () => {
    if (err) throw new Error(err);
    const outs: RecipeOut[] = filled.map((l) => ({ productId: l.productId, unit: l.unit, qty: l.qty!, per: Math.round(lineCalc(pm.get(l.productId), l, false)!.vol) }));
    const data = { name: name.trim() || auto, species, outs, active: true };
    if (id) await update('recipes', id, data); else await put('recipes', data);
    await logEvent('andoza', `Andoza: ${data.name} (${fmtScaled(Math.round(recipeShare(outs) * 1000), 1, 1, true)}% chiqim)`);
    toast('Andoza saqlandi'); closeDialog();
  });
  return (
    <Sheet title={id ? 'Andozani tahrirlash' : 'Yangi andoza'} onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} />}>
      <p class="small muted" style="margin:0">Bir marta yozib qo‘ying: <b>1 m³ xom yog‘ochdan</b> qaysi mahsulot qancha chiqadi. Buyruq berganda shu andoza bo‘yicha o‘zi hisoblanadi.</p>
      <Field label="Yog‘och turi"><Select value={species} onChange={setSpecies} placeholder="Har qanday" options={(settings.value.species || []).map((s) => [s, s])} /></Field>
      <div class="muted small">1 m³ xom yog‘ochdan chiqadi:</div>
      <LinesEditor lines={lines} onChange={setLines} base={M3} round={false} baseLabel="1 m³" />
      <div class="panel tint stack" style="gap:2px">
        <Kv k="Tayyor mahsulot" v={`${fmtVol(total, 3)} (${Math.round((total / M3) * 1000) / 10}%)`} />
        <Kv k="Otxod va qipiq" v={fmtVol(Math.max(0, M3 - total), 3)} />
      </div>
      <Field label="Andoza nomi" hint={`Bo‘sh qoldirilsa: ${auto}`}><input class="inp" value={name} placeholder={auto} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></Field>
      {err && filled.length > 0 && <div class="alert">{err}</div>}
    </Sheet>
  );
}

/* ---------- Arrachiga buyruq ---------- */
function OrderForm({ loadId: load0 }: { loadId?: string }) {
  const st = loadStats(db.value);
  const ost = orderStats(db.value);
  const loads = [...st.values()].filter((s) => s.restVol > 0 && s.restCount > 0).sort((a, b) => b.load.at - a.load.at);
  const pm = maps.value.products;
  const recipes = live(db.value.recipes).filter((r) => r.active);
  const machines = activeMachines.value;
  const emps = activeEmployees.value;
  const reserved = (lid: string) => [...ost.values()].filter((x) => x.order.loadId === lid && x.order.status === 'open').reduce((a, x) => a + Math.max(0, x.order.inVol - x.givenVol), 0);
  const freeOf = (lid: string) => { const s = st.get(lid); return s ? Math.max(0, s.restVol - reserved(lid)) : 0; };
  const [loadId, setLoadId] = useState(load0 || loads[0]?.load.id || '');
  const s = st.get(loadId);
  const [inVol, setInVol] = useState<number | null>(() => { const f = freeOf(loadId); return f > 0 ? f : s?.restVol ?? null; });
  const [workers, setWorkers] = useState<string[]>([]);
  const [machineId, setMachineId] = useState('');
  const pickRecipe0 = () => { const sp = s?.load.species; return (recipes.find((r) => r.species === sp) || recipes.find((r) => !r.species) || recipes[0])?.id || ''; };
  const [recipeId, setRecipeId] = useState(pickRecipe0);
  const fromRecipe = (rid: string, vol: number | null): LineDraft[] => {
    const r = recipes.find((x) => x.id === rid);
    if (!r || !vol) return r ? r.outs.map((o) => ({ productId: o.productId, unit: o.unit, qty: null })) : defaultLines();
    return planFromRecipe(vol, r.outs, pm).map((l) => ({ productId: l.productId, unit: l.unit, qty: l.qty }));
  };
  const [lines, setLines] = useState<LineDraft[]>(() => fromRecipe(recipeId, inVol));
  const [note, setNote] = useState('');
  const [busy, run] = useBusy();
  const base = inVol || 0;
  // Reja butun donada saqlanadi; hajm va metr shu donadan (arrachi dona sanaydi)
  const plan: OrderLine[] = lines.filter((l) => l.productId && l.qty && l.qty > 0 && pm.get(l.productId)).map((l) => { const p = pm.get(l.productId)!; return lineOf(p, l.unit, lineCalc(p, l, true)!.dona); });
  const outVol = plan.reduce((a, l) => a + l.vol, 0);
  const free = freeOf(loadId);
  const err = !s ? 'Xom yog‘ochni tanlang' : !inVol || inVol <= 0 ? 'Arraga qancha xom yog‘och berilishini kiriting' : inVol > s.restVol ? `Omborda faqat ${fmtVol(s.restVol, 3)} qolgan` : linesError(lines, base, true);
  const setVol = (v: number | null) => { setInVol(v); if (recipeId) setLines(fromRecipe(recipeId, v)); };
  const save = () => run(async () => {
    if (err) throw new Error(err);
    await put('orders', { loadId, raw: rawLabel(s!.load, s!.restRows), inVol: inVol!, workers, ...(machineId ? { machineId } : {}), ...(recipeId ? { recipeId } : {}), lines: plan, status: 'open', note: note.trim() });
    const who = workers.map((w) => maps.value.employees.get(w)?.name).filter(Boolean).join(', ') || 'arrachilar';
    await logEvent('buyruq', `Buyruq (${who}): ${rawLabel(s!.load, s!.restRows)} ${fmtVol(inVol!)} → ${plan.map((l) => `${pm.get(l.productId)?.name} ${fmtInt(l.dona)} dona`).join(', ')}`);
    toast('Buyruq berildi'); closeDialog();
  });
  if (!loads.length) return <Sheet title="Arrachiga buyruq" onClose={closeDialog}><div class="empty"><b>Omborda xom yog‘och yo‘q</b><span>Avval yuk qabul qiling.</span>{can(role.value, 'loads') && <button class="btn pri" onClick={() => { closeDialog(); go('loads/new'); }}>Yuk qabul qilish</button>}</div></Sheet>;
  if (!activeProducts.value.length) return <Sheet title="Arrachiga buyruq" onClose={closeDialog}><div class="empty"><b>Mahsulotlar ro‘yxati bo‘sh</b><span>Avval taxta, brus kabi mahsulotlarni o‘lchami bilan qo‘shing.</span><button class="btn pri" onClick={() => openDialog('product')}>Mahsulot qo‘shish</button></div></Sheet>;
  return (
    <Sheet title="Arrachiga buyruq" onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} label="Buyruq berish" />}>
      <Field label="1. Qaysi xom yog‘ochdan"><Select value={loadId} onChange={(v) => { setLoadId(v); const f = freeOf(v) || st.get(v)?.restVol || null; setInVol(f); const sp = st.get(v)?.load.species; const rid = (recipes.find((r) => r.species === sp) || recipes.find((r) => !r.species))?.id || recipeId; setRecipeId(rid); setLines(fromRecipe(rid, f)); }} options={loads.map((x) => [x.load.id, `${rawLabel(x.load, x.restRows)} · qoldi ${fmtVol(x.restVol)}, ${x.restCount} ta`])} /></Field>
      <Field label="2. Arraga qancha beriladi" hint={s ? `Omborda ${fmtVol(s.restVol, 3)} (${s.restCount} ta)${free < s.restVol ? `, boshqa buyruqlarga ajratilmagani ${fmtVol(free, 3)}` : ''}` : ''}><NumInput value={inVol} onValue={setVol} scale={9} maxDec={3} unit="m³" /></Field>
      <Field label="3. Kimga" hint="Tanlanmasa, istalgan arrachi bajaradi">
        <div class="row" style="gap:6px">{emps.map((e) => { const on = workers.includes(e.id); return <button type="button" key={e.id} class={'chip ' + (on ? 'saw' : 'neutral')} style="height:38px;padding:0 14px;cursor:pointer;border:0" aria-pressed={on} onClick={() => setWorkers(on ? workers.filter((x) => x !== e.id) : [...workers, e.id])}>{on && <Icon name="check" size={14} />}{e.name}</button>; })}{!emps.length && <span class="muted small">Hodimlar bo‘limida arrachilarni qo‘shing</span>}</div>
      </Field>
      {machines.length > 1 && <Field label="Stanok"><Seg value={machineId} onChange={setMachineId} options={[['', 'Istalgan'], ...machines.map((m) => [m.id, m.name] as [string, string])]} /></Field>}
      <Field label="4. Nima chiqishi kerak" hint={recipes.length ? 'Andoza tanlansa, miqdor o‘zi hisoblanadi. Xohlasangiz qo‘lda o‘zgartiring.' : 'Andozalarni Sozlamalar → Mahsulot va stanok bo‘limida yozib qo‘yish mumkin.'}>
        {recipes.length > 0 && <Select value={recipeId} onChange={(v) => { setRecipeId(v); if (v) setLines(fromRecipe(v, inVol)); }} placeholder="Andozasiz, qo‘lda kiritaman" options={recipes.map((r) => [r.id, `${r.name} (${Math.round(recipeShare(r.outs) * 100)}%)`])} />}
      </Field>
      <LinesEditor lines={lines} onChange={(l) => { setLines(l); if (recipeId) setRecipeId(''); }} base={base} round baseLabel="xom yog‘och" />
      {base > 0 && (
        <div class="panel tint stack" style="gap:2px">
          <Kv k="Kiradi (xom yog‘och)" v={fmtVol(base, 3)} />
          <Kv k="Chiqadi (tayyor mahsulot)" v={`${fmtVol(outVol, 3)} (${Math.round((outVol / base) * 1000) / 10}%)`} />
          <Kv k="Otxod va qipiq" v={fmtVol(Math.max(0, base - outVol), 3)} />
        </div>
      )}
      <Field label="Izoh"><input class="inp" value={note} placeholder="Masalan: avval brusni chiqaring" onInput={(e) => setNote((e.target as HTMLInputElement).value)} /></Field>
      {err && (inVol || lines.some((l) => l.qty)) && <div class="alert">{err}</div>}
    </Sheet>
  );
}

/* ---------- Mijoz to‘lovi ---------- */
function PayForm({ kind, partyId }: { kind: 'client' | 'supplier'; partyId?: string }) {
  const isC = kind === 'client';
  const list = isC ? live(db.value.clients) : live(db.value.suppliers);
  const bals = isC ? clientBalances(db.value) : supplierBalances(db.value);
  const [pid, setPid] = useState(partyId || '');
  const bal = bals.get(pid) || { UZS: 0, USD: 0 };
  const [cur, setCur] = useState<Cur>(bal.USD > 0 && bal.UZS <= 0 ? 'USD' : 'UZS');
  const [applyCur, setApplyCur] = useState<Cur>(bal.USD > 0 && bal.UZS <= 0 ? 'USD' : 'UZS');
  const [amt, setAmt] = useState<number | null>(null);
  const [method, setMethod] = useState<PayMethod>('naqd');
  const [note, setNote] = useState('');
  const [at, setAt] = useState(Date.now());
  const [busy, run] = useBusy();
  const r = rate.value;
  const applyAmt = amt ? convert(amt, cur, applyCur, r) : 0;
  const err = !pid ? (isC ? 'Mijozni tanlang' : 'Ta’minotchini tanlang') : !amt || amt <= 0 ? 'Summani kiriting' : cur !== applyCur && !r ? 'Kurs kiritilmagan' : '';
  const save = () => run(async () => {
    if (err) throw new Error(err);
    const doc = { at, cur, amt: amt!, method, rate100: r, applyCur, applyAmt, note: note.trim() };
    if (isC) await put('clientPays', { ...doc, clientId: pid }); else await put('supplierPays', { ...doc, supplierId: pid });
    toast('To‘lov saqlandi'); closeDialog();
  });
  const sub = (id: string) => { const b = bals.get(id); return b && (b.UZS || b.USD) ? 'qarz: ' + fmtBal(b) : ''; };
  return (
    <Sheet title={isC ? 'Mijozdan to‘lov qabul qilish' : 'Ta’minotchiga to‘lov'} onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} />}>
      <Field label={isC ? 'Mijoz' : 'Ta’minotchi'}><Picker value={pid} onChange={(id) => { setPid(id); const b = bals.get(id); if (b) { const c: Cur = b.USD > 0 && b.UZS <= 0 ? 'USD' : 'UZS'; setApplyCur(c); setCur(c); } }} items={list.map((x) => ({ id: x.id, name: x.name, sub: sub(x.id) }))} placeholder="Ism bo‘yicha qidiring" /></Field>
      {pid && <div class={'panel tint'}><Kv k={isC ? 'Mijoz qarzi' : 'Bizning qarzimiz'} v={fmtBal(bal)} cls={bal.UZS > 0 || bal.USD > 0 ? 'debt' : ''} /></div>}
      <div class="grid2">
        <Field label="Valyuta"><Seg value={cur} onChange={(c) => { setCur(c); setAmt(null); }} options={CURS} /></Field>
        <Field label="Usul"><Select value={method} onChange={(v) => setMethod(v as PayMethod)} options={PAYS} /></Field>
      </div>
      <Field label="Summa"><MoneyInput value={amt} onValue={setAmt} cur={cur} /></Field>
      <Field label="Qaysi qarzdan ayiriladi"><Seg value={applyCur} onChange={setApplyCur} options={[['UZS', 'So‘mdagi qarz'], ['USD', 'Dollardagi qarz']]} /></Field>
      {amt && cur !== applyCur ? <div class="alert info">Kurs {fmtRate(r)}: qarzdan {fmtAmt(applyCur, applyAmt)} ayiriladi</div> : null}
      <Field label="Izoh"><input class="inp" value={note} onInput={(e) => setNote((e.target as HTMLInputElement).value)} /></Field>
      <When value={at} onChange={setAt} />
    </Sheet>
  );
}

/* ---------- Harajat ---------- */
function ExpenseForm() {
  const cats = settings.value.expenseCats || ['Boshqa'];
  const [cat, setCat] = useState(cats[0]);
  const [cur, setCur] = useState<Cur>('UZS');
  const [amt, setAmt] = useState<number | null>(null);
  const [method, setMethod] = useState<PayMethod>('naqd');
  const [note, setNote] = useState('');
  const [at, setAt] = useState(Date.now());
  const [busy, run] = useBusy();
  const err = !amt || amt <= 0 ? 'Summani kiriting' : !cat ? 'Turini tanlang' : '';
  const save = () => run(async () => { if (err) throw new Error(err); await put('expenses', { at, cat, cur, amt: amt!, method, rate100: rate.value, note: note.trim() }); toast('Harajat yozildi'); closeDialog(); });
  return (
    <Sheet title="Harajat" onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} />}>
      <Field label="Turi"><Select value={cat} onChange={setCat} options={cats.map((c) => [c, c])} /></Field>
      <div class="grid2"><Field label="Valyuta"><Seg value={cur} onChange={(c) => { setCur(c); setAmt(null); }} options={CURS} /></Field><Field label="Usul"><Select value={method} onChange={(v) => setMethod(v as PayMethod)} options={PAYS} /></Field></div>
      <Field label="Summa"><MoneyInput value={amt} onValue={setAmt} cur={cur} /></Field>
      <Field label="Izoh"><input class="inp" value={note} placeholder="Masalan: 2 ta arra tasmasi" onInput={(e) => setNote((e.target as HTMLInputElement).value)} /></Field>
      <When value={at} onChange={setAt} />
    </Sheet>
  );
}

/* ---------- Mijoz / ta'minotchi ---------- */
function PartyForm({ kind, id }: { kind: 'client' | 'supplier'; id?: string }) {
  const col = kind === 'client' ? 'clients' : 'suppliers';
  const cur: any = id ? (db.value[col] as any[]).find((x) => x.id === id) : null;
  const [name, setName] = useState(cur?.name || '');
  const [phone, setPhone] = useState(cur?.phone || '+998 ');
  const [address, setAddress] = useState(cur?.address || '');
  const [note, setNote] = useState(cur?.note || '');
  const [limit, setLimit] = useState<number | null>(cur?.limit ?? null);
  const [busy, run] = useBusy();
  const dup = !id && (db.value[col] as any[]).some((x) => !x.del && x.name.trim().toLowerCase() === name.trim().toLowerCase());
  const err = name.trim().length < 2 ? 'Nomini kiriting' : dup ? 'Bu nom bilan yozuv bor' : '';
  const save = () => run(async () => {
    if (err) throw new Error(err);
    const data: any = { name: name.trim(), phone: phone.trim() === '+998' ? '' : phone.trim(), note: note.trim(), active: true };
    if (kind === 'client') { data.address = address.trim(); data.limit = limit || 0; }
    if (id) await update(col as any, id, data); else await put(col as any, data);
    toast('Saqlandi'); closeDialog();
  });
  return (
    <Sheet title={(id ? 'Tahrirlash: ' : 'Yangi ') + (kind === 'client' ? 'mijoz' : 'ta’minotchi')} onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} />}>
      <Field label="Nomi yoki ismi" err={dup ? 'Bu nom bilan yozuv bor' : ''}><input class="inp" value={name} autoFocus onInput={(e) => setName((e.target as HTMLInputElement).value)} /></Field>
      <Field label="Telefon"><input class="inp" type="tel" inputMode="tel" value={phone} onInput={(e) => setPhone((e.target as HTMLInputElement).value)} /></Field>
      {kind === 'client' && <Field label="Manzil"><input class="inp" value={address} onInput={(e) => setAddress((e.target as HTMLInputElement).value)} /></Field>}
      {kind === 'client' && <Field label="Nasiya chegarasi" hint="Bo‘sh qoldirilsa cheklanmaydi"><MoneyInput value={limit} onValue={setLimit} cur="UZS" /></Field>}
      <Field label="Izoh"><textarea class="inp" value={note} onInput={(e) => setNote((e.target as HTMLTextAreaElement).value)} /></Field>
    </Sheet>
  );
}

/* ---------- Mahsulot ---------- */
const KINDS = ['Taxta', 'Brus', 'Reyka', 'Pol taxtasi', 'Vagonka', 'Gorbil', 'Boshqa'];
function ProductForm({ id, goods }: { id?: string; goods?: boolean }) {
  const cur = id ? db.value.products.find((x) => x.id === id) : null;
  const cats = categories.value;
  const [pk, setPk] = useState<'wood' | 'goods'>(cur?.kind || (goods ? 'goods' : 'wood'));
  const isG = pk === 'goods';
  const [kind, setKind] = useState(cur && cur.kind !== 'goods' ? cur.name.split(' ')[0] : 'Taxta');
  const [t, setT] = useState<number | null>(cur?.t || 25);
  const [w, setW] = useState<number | null>(cur?.w || 150);
  const [l, setL] = useState<number | null>(cur?.l || 6000);
  const [name, setName] = useState(cur?.name || '');
  const [species, setSpecies] = useState(cur?.species || settings.value.species?.[0] || '');
  const [cat, setCat] = useState(cur?.cat ?? (goods ? (cats.find((c) => /qurilish/i.test(c)) || cats[0] || '') : (cats.find((c) => /yog/i.test(c)) || '')));
  const [gunit, setGunit] = useState<GoodsUnit>(cur?.gunit || 'dona');
  const [unit, setUnit] = useState<SellUnit>(cur && cur.kind !== 'goods' ? cur.unit : 'm3');
  const [pc, setPc] = useState<Cur>(cur?.cur || 'UZS');
  const [price, setPrice] = useState<number | null>(cur?.price ?? null);
  const [cost, setCost] = useState<number | null>(cur?.cost ?? null);
  const [gram, setGram] = useState<number | null>(cur?.gram ?? null);
  const [min, setMin] = useState<number | null>(cur?.min ?? null);
  const [payUnit, setPayUnit] = useState<SellUnit>(cur?.sawPay?.unit || 'dona');
  const [payRate, setPayRate] = useState<number | null>(cur?.sawPay?.rate ?? null);
  const [busy, run] = useBusy();
  const gp = { kind: pk, gunit } as const;
  const uLabel = unitOf(gp), dec = decOf(gp);
  const auto = `${kind} ${t || 0}×${w || 0}×${l || 0}`;
  const finalName = isG ? name.trim() : (name.trim() || auto);
  const pv = isG ? 0 : (t || 0) * (w || 0) * (l || 0);
  const dupName = db.value.products.some((p) => p.id !== id && !p.del && p.name === finalName);
  const err = isG
    ? (finalName.length < 2 ? 'Tovar nomini kiriting' : price === null || price < 0 ? 'Sotuv narxini kiriting' : dupName ? 'Bu nomli mahsulot bor' : '')
    : (!t || !w || !l ? 'O‘lchamlarni kiriting (mm)' : t > 1000 || w > 1000 || l > 20000 ? 'O‘lcham juda katta' : price === null || price < 0 ? 'Narxni kiriting' : dupName ? 'Bu nomli mahsulot bor' : '');
  const addCat = async (c: string) => { const v = c.trim(); if (!v) return; if (!cats.includes(v)) await update('settings', 'main', { categories: [...cats, v] }); setCat(v); };
  const save = () => run(async () => {
    if (err) throw new Error(err);
    const common = { name: finalName, cat: cat || '', min: min && min > 0 ? min : 0, gram: gunit === 'kg' || gunit === 'tonna' ? 0 : (gram || 0), price: price!, cur: pc, active: true };
    const data = isG
      ? { ...common, kind: 'goods' as const, gunit, unit: 'q' as SellUnit, cost: cost ?? 0, t: 0, w: 0, l: 0, species: '', sawPay: null }
      : { ...common, kind: 'wood' as const, t: t!, w: w!, l: l!, species, unit, sawPay: payRate && payRate > 0 ? { unit: payUnit, rate: payRate } : null };
    if (id) await update('products', id, data); else await put('products', data);
    toast('Mahsulot saqlandi'); closeDialog();
  });
  return (
    <Sheet title={id ? 'Mahsulotni tahrirlash' : isG ? 'Yangi tovar' : 'Yangi mahsulot'} onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} />}>
      {!id && <Seg value={pk} onChange={setPk} options={[['wood', 'Yog‘och mahsuloti (arradan)'], ['goods', 'Qurilish mollari (tovar)']]} />}
      <Field label="Kategoriya"><Picker value={cat} onChange={setCat} items={cats.map((c) => ({ id: c, name: c }))} placeholder="Kategoriyani tanlang" addLabel="Yangi kategoriya" onAdd={isBoss(role.value) ? addCat : undefined} /></Field>
      {isG ? (
        <>
          <Field label="Nomi"><input class="inp" value={name} placeholder="Masalan: Sement M400, 50 kg" onInput={(e) => setName((e.target as HTMLInputElement).value)} /></Field>
          <Field label="O‘lchov birligi" hint="Sotuv, kirim va qoldiq shu birlikda yuritiladi"><Select value={gunit} onChange={(v) => { setGunit(v as GoodsUnit); setMin(null); }} options={GOODS_UNITS.map((u) => [u.id, u.label])} /></Field>
          <div class="grid2"><Field label="Valyuta"><Seg value={pc} onChange={(c) => { setPc(c); setPrice(null); setCost(null); }} options={CURS} /></Field><Field label={`Sotuv narxi, 1 ${uLabel}`}><MoneyInput value={price} onValue={setPrice} cur={pc} /></Field></div>
          <Field label={`Kirim narxi, 1 ${uLabel}`} hint="Ixtiyoriy: kirim qilganda o‘zi qo‘yiladi. Foyda haqiqiy kirim narxidan hisoblanadi."><MoneyInput value={cost} onValue={setCost} cur={pc} /></Field>
          {price !== null && cost ? <div class="small muted">Ustama: {fmtAmt(pc, price - cost)} ({cost ? Math.round(((price - cost) / cost) * 1000) / 10 : 0}%)</div> : null}
        </>
      ) : (
        <>
          <Field label="Turi"><Seg value={kind} onChange={setKind} options={KINDS.map((k) => [k, k])} /></Field>
          <div class="grid3"><Field label="Qalinligi"><NumInput value={t} onValue={setT} unit="mm" /></Field><Field label="Eni"><NumInput value={w} onValue={setW} unit="mm" /></Field><Field label="Uzunligi"><NumInput value={l} onValue={setL} unit="mm" /></Field></div>
          <Field label="Nomi" hint={`Bo‘sh qoldirilsa: ${auto}`}><input class="inp" value={name} placeholder={auto} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></Field>
          <Field label="Yog‘och turi"><Select value={species} onChange={setSpecies} options={(settings.value.species || []).map((s) => [s, s])} /></Field>
          {pv > 0 && <div class="panel tint stack" style="gap:2px"><Kv k="1 dona hajmi" v={fmtVol(pv, 4)} /><Kv k="1 m³ da" v={`${fmtScaled(mulDivRound(M3, 100, pv), 2, 2, true)} dona`} /><Kv k="1 dona uzunligi" v={fmtLen(l || 0)} /></div>}
          <Field label="Narx qaysi birlikda"><Seg value={unit} onChange={setUnit} options={[['m3', '1 m³'], ['dona', '1 dona'], ['metr', '1 metr']]} /></Field>
          <div class="grid2"><Field label="Valyuta"><Seg value={pc} onChange={(c) => { setPc(c); setPrice(null); }} options={CURS} /></Field><Field label="Sotuv narxi"><MoneyInput value={price} onValue={setPrice} cur={pc} /></Field></div>
        </>
      )}
      <div class="grid2">
        {!(isG && (gunit === 'kg' || gunit === 'tonna')) && <Field label={`1 ${isG ? uLabel : 'dona'} og‘irligi`} hint="Ixtiyoriy: sotuvda jami og‘irlik chiqadi"><NumInput value={gram} onValue={setGram} scale={3} maxDec={3} unit="kg" /></Field>}
        <Field label="Kam qolish chegarasi" hint="Qoldiq shundan kam bo‘lsa ogohlantiradi"><NumInput value={min} onValue={setMin} scale={isG ? 3 : 0} maxDec={isG ? dec : 0} unit={isG ? uLabel : 'dona'} /></Field>
      </div>
      {!isG && (
        <div class="panel stack" style="gap:8px">
          <b>Arrachi haqi</b>
          <span class="small muted">Arrachi shu mahsulotni kiritganda ish haqi o‘zi hisoblanadi. Bir partiyada bir necha arrachi bo‘lsa, teng bo‘linadi.</span>
          <div class="grid2">
            <Field label="Nima uchun"><Seg value={payUnit} onChange={setPayUnit} options={[['dona', '1 dona'], ['metr', '1 metr'], ['m3', '1 m³']]} /></Field>
            <Field label="Arrachi haqi"><MoneyInput value={payRate} onValue={setPayRate} cur="UZS" placeholder="0" /></Field>
          </div>
          {payRate ? <span class="small">Masalan: 10 dona = <b>{fmtUZS(outputPay({ dona: 10, vol: 10 * pv }, { l: l || 0, sawPay: { unit: payUnit, rate: payRate } }))}</b></span> : <span class="small muted">Bo‘sh qolsa, bu mahsulot uchun arrachiga haq hisoblanmaydi.</span>}
        </div>
      )}
    </Sheet>
  );
}

function MachineForm({ id }: { id?: string }) {
  const cur = id ? db.value.machines.find((x) => x.id === id) : null;
  const [name, setName] = useState(cur?.name || `Stanok ${live(db.value.machines).length + 1}`);
  const [kind, setKind] = useState(cur?.kind || 'Lentali arra');
  const [busy, run] = useBusy();
  const save = () => run(async () => { if (!name.trim()) throw new Error('Nomini kiriting'); if (id) await update('machines', id, { name: name.trim(), kind }); else await put('machines', { name: name.trim(), kind, active: true }); toast('Saqlandi'); closeDialog(); });
  return (
    <Sheet title={id ? 'Stanokni tahrirlash' : 'Yangi stanok'} onClose={closeDialog} footer={<Foot onSave={save} busy={busy} />}>
      <Field label="Nomi"><input class="inp" value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></Field>
      <Field label="Turi"><Seg value={kind} onChange={setKind} options={[['Lentali arra', 'Lentali'], ['Ko‘p arrali stanok', 'Ko‘p arrali'], ['Diskli arra', 'Diskli'], ['Randa', 'Randa']]} /></Field>
    </Sheet>
  );
}

/* ---------- Hodim ---------- */
function EmployeeForm({ id }: { id?: string }) {
  const cur = id ? db.value.employees.find((x) => x.id === id) : null;
  const [name, setName] = useState(cur?.name || '');
  const [phone, setPhone] = useState(cur?.phone || '+998 ');
  const [position, setPosition] = useState(cur?.position || 'Arrachi');
  const [pay, setPay] = useState<PayType>(cur?.pay || 'ishbay');
  const [rateV, setRate] = useState<number | null>(cur?.rate ?? null);
  const [basis, setBasis] = useState<PieceBasis>(cur?.basis || (cur ? 'm3_log' : 'product'));
  const [busy, run] = useBusy();
  const byProduct = pay === 'ishbay' && basis === 'product';
  const err = name.trim().length < 2 ? 'Ismini kiriting' : !byProduct && (!rateV || rateV <= 0) ? 'Stavkani kiriting' : '';
  const save = () => run(async () => {
    if (err) throw new Error(err);
    const data = { name: name.trim(), phone: phone.trim() === '+998' ? '' : phone.trim(), position, pay, rate: byProduct ? 0 : rateV!, basis: pay === 'ishbay' ? basis : undefined, active: true };
    if (id) await update('employees', id, data); else await put('employees', data);
    toast('Hodim saqlandi'); closeDialog();
  });
  const rateLabel = pay === 'kunbay' ? '1 kunlik haqi' : pay === 'oylik' ? 'Oylik maosh' : basis === 'dona' ? '1 dona uchun' : '1 m³ uchun';
  return (
    <Sheet title={id ? 'Hodimni tahrirlash' : 'Yangi hodim'} onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} />}>
      <Field label="Ismi"><input class="inp" value={name} autoFocus onInput={(e) => setName((e.target as HTMLInputElement).value)} /></Field>
      <div class="grid2"><Field label="Telefon"><input class="inp" type="tel" value={phone} onInput={(e) => setPhone((e.target as HTMLInputElement).value)} /></Field><Field label="Lavozimi"><Select value={position} onChange={setPosition} options={['Arrachi', 'Yordamchi', 'Omborchi', 'Sotuvchi', 'Haydovchi', 'Qorovul', 'Boshqa'].map((x) => [x, x])} /></Field></div>
      <Field label="Ish haqi turi"><Seg value={pay} onChange={setPay} options={[['kunbay', 'Kunbay'], ['ishbay', 'Ishbay'], ['oylik', 'Oylik']]} /></Field>
      {pay === 'ishbay' && <Field label="Nima uchun to‘lanadi"><Seg value={basis} onChange={setBasis} options={[['product', 'Mahsulot turiga qarab'], ['m3_log', `Arralangan ${raw()} m³`], ['m3_out', 'Tayyor mahsulot m³'], ['dona', 'Tayyor mahsulot dona']]} /></Field>}
      {byProduct ? <div class="alert info">Har mahsulotning arrachi haqi mahsulotning o‘zida yoziladi (Arra sexi → Mahsulotlar yoki Sozlamalar → Mahsulot). Arrachi tayyor mahsulot kiritishi bilan ish haqi o‘zi hisoblanadi.</div>
        : <Field label={rateLabel}><MoneyInput value={rateV} onValue={setRate} cur="UZS" /></Field>}
    </Sheet>
  );
}

function SalaryPayForm({ empId }: { empId?: string }) {
  const emps = activeEmployees.value;
  const [eid, setEid] = useState(empId || emps[0]?.id || '');
  const [kind, setKind] = useState<SalaryKind>('avans');
  const [amt, setAmt] = useState<number | null>(null);
  const [method, setMethod] = useState<PayMethod>('naqd');
  const [note, setNote] = useState('');
  const [at, setAt] = useState(Date.now());
  const [busy, run] = useBusy();
  const err = !eid ? 'Hodimni tanlang' : !amt || amt <= 0 ? 'Summani kiriting' : (kind === 'jarima' && !note.trim()) ? 'Jarima sababini yozing' : '';
  const save = () => run(async () => { if (err) throw new Error(err); await put('salaryPays', { at, empId: eid, kind, amt: amt!, method, note: note.trim() }); toast('Saqlandi'); closeDialog(); });
  return (
    <Sheet title="Ish haqi amali" onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} />}>
      <Field label="Hodim"><Select value={eid} onChange={setEid} options={emps.map((e) => [e.id, e.name])} /></Field>
      <Field label="Turi"><Seg value={kind} onChange={setKind} options={[['avans', 'Avans'], ['oylik', 'Ish haqi to‘lovi'], ['bonus', 'Bonus'], ['jarima', 'Jarima']]} /></Field>
      <Field label="Summa"><MoneyInput value={amt} onValue={setAmt} cur="UZS" /></Field>
      {(kind === 'avans' || kind === 'oylik') && <Field label="Usul"><Select value={method} onChange={(v) => setMethod(v as PayMethod)} options={PAYS} /></Field>}
      <Field label={kind === 'jarima' ? 'Sababi' : 'Izoh'}><input class="inp" value={note} onInput={(e) => setNote((e.target as HTMLInputElement).value)} /></Field>
      <When value={at} onChange={setAt} />
    </Sheet>
  );
}

/* ---------- Davomat ---------- */
function AttendanceForm() {
  const [day, setDay] = useState(dayKey(Date.now()));
  const emps = activeEmployees.value;
  const marks = useMemo(() => { const m: Record<string, number> = {}; for (const a of db.value.attendance) if (a.day === day && !a.void) m[a.empId] = a.part; return m; }, [day, db.value.attendance]);
  const [busy, run] = useBusy();
  const set = (empId: string, part: number) => run(async () => {
    const id = `${day}_${empId}`;
    // mavjud belgini yangilash (muallif saqlanadi), yo‘q bo‘lsa yangi
    if (db.value.attendance.some((a) => a.id === id)) await update('attendance', id, { part, void: false });
    else await put('attendance', { id, at: fromDateInput(day) + 12 * 3600_000, day, empId, part });
  });
  return (
    <Sheet title="Davomat" onClose={closeDialog}>
      <Field label="Sana"><input class="inp" type="date" value={day} max={toDateInput(Date.now())} onInput={(e) => setDay((e.target as HTMLInputElement).value)} /></Field>
      <div class="muted small">{fmtLong(fromDateInput(day))}. Kunbay hodimlar ish haqi shu belgilar bo‘yicha hisoblanadi.</div>
      {emps.map((e) => (
        <div key={e.id} class="row between" style="padding:6px 0;border-bottom:1px solid var(--line-2)">
          <span><b>{e.name}</b> <span class="muted small">{e.pay === 'kunbay' ? 'kunbay' : e.pay === 'oylik' ? 'oylik' : 'ishbay'}</span></span>
          <Seg small value={String(marks[e.id] ?? '')} onChange={(v) => !busy && set(e.id, Number(v))} options={[['1', 'Keldi'], ['0.5', 'Yarim'], ['0', 'Kelmadi']]} />
        </div>
      ))}
      {!emps.length && <div class="empty"><b>Hodimlar yo‘q</b></div>}
    </Sheet>
  );
}

/* ---------- Ombor tuzatish ---------- */
/* ---------- Tovar kirimi: ta’minotchidan sotib olingan mahsulot ---------- */
interface RLine { key: string; productId: string; qty: number | null; price: number | null }
function ReceiptForm({ productId }: { productId?: string }) {
  const prods = activeProducts.value.slice().sort((a, b) => (isGoods(b) ? 1 : 0) - (isGoods(a) ? 1 : 0) || (a.cat || '').localeCompare(b.cat || '') || a.name.localeCompare(b.name));
  const rr = rate.value;
  const stock = productStock(db.value);
  const [supplierId, setSupplierId] = useState('');
  const [cur, setCur] = useState<Cur>('UZS');
  const defCost = (pid: string, c: Cur) => { const p = maps.value.products.get(pid); return p?.cost ? convert(p.cost, p.cur, c, rr) : null; };
  const first = productId || prods.find((p) => isGoods(p))?.id || prods[0]?.id || '';
  const newLine = (pid = first): RLine => ({ key: Math.random().toString(36).slice(2), productId: pid, qty: null, price: defCost(pid, cur) });
  const [lines, setLines] = useState<RLine[]>([newLine()]);
  const [paid, setPaid] = useState<number | null>(null);
  const [method, setMethod] = useState<PayMethod>('naqd');
  const [at, setAt] = useState(Date.now());
  const [note, setNote] = useState('');
  const [busy, run] = useBusy();
  const setLine = (k: string, patch: Partial<RLine>) => setLines(lines.map((l) => (l.key === k ? { ...l, ...patch } : l)));
  // asosiy miqdor: tovarda 1/1000 birlik, yog‘ochda dona; summa = narx × miqdor
  const calc = lines.map((l) => {
    const p = maps.value.products.get(l.productId);
    const base = p && l.qty && l.qty > 0 ? Math.round(l.qty) : 0;
    const sum = p && base && l.price !== null && l.price >= 0 ? (isGoods(p) ? mulDivRound(l.price, base, 1000) : l.price * base) : 0;
    return { l, p, base, sum };
  });
  const total = calc.reduce((a, c) => a + c.sum, 0);
  const pd = paid ?? (supplierId ? 0 : total);
  const ok = calc.filter((c) => c.base > 0);
  const err = !ok.length ? 'Mahsulot va miqdorni kiriting' : ok.some((c) => c.l.price === null || c.l.price < 0) ? 'Kirim narxini kiriting' : pd < 0 || pd > total ? 'To‘lov jami summadan oshmasin' : !supplierId && pd !== total ? 'Ta’minotchisiz kirimda to‘liq to‘lanadi (qarz yozib bo‘lmaydi)' : !rr ? 'Avval dollar kursini kiriting' : '';
  const save = () => run(async () => {
    if (err) throw new Error(err);
    const items = ok.map((c) => ({ productId: c.l.productId, dona: c.base, price: c.l.price!, sum: c.sum }));
    await put('receipts', { at, ...(supplierId ? { supplierId } : {}), items, cur, total, rate100: rr, paid: pd, payMethod: method, note: note.trim() });
    toast(`Kirim saqlandi: ${items.length} xil, ${fmtAmt(cur, total)}`); closeDialog();
  });
  const suppliers = live(db.value.suppliers).filter((x) => x.active !== false);
  if (!prods.length) return <Sheet title="Tovar kirimi" onClose={closeDialog}><div class="empty"><b>Mahsulot yo‘q</b><span>Avval tovarni qo‘shing (nomi, birligi, narxi).</span>{isBoss(role.value) && <button class="btn pri" onClick={() => openDialog('product', { goods: true })}>Tovar qo‘shish</button>}</div></Sheet>;
  return (
    <Sheet title="Tovar kirimi" onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} label="Kirimni saqlash" />}>
      <Field label="Ta’minotchi" hint={supplierId ? 'To‘lanmagan qismi unga qarz bo‘lib yoziladi' : 'Tanlanmasa: to‘liq to‘langan kirim'}><Picker value={supplierId} onChange={(v) => { setSupplierId(v); setPaid(null); }} items={suppliers.map((x) => ({ id: x.id, name: x.name, sub: x.phone }))} placeholder="Nomini yozing" addLabel="Yangi ta’minotchi" onAdd={async (name) => { const d = await put('suppliers', { name, active: true }); setSupplierId(d.id); }} /></Field>
      <Field label="Valyuta"><Seg value={cur} onChange={(c) => { setCur(c); setLines(lines.map((l) => ({ ...l, price: defCost(l.productId, c) }))); setPaid(null); }} options={CURS} /></Field>
      {calc.map((c, i) => (
        <div key={c.l.key} class="panel stack line-ed" style="gap:8px">
          <div class="row between"><b>{i + 1}-mahsulot</b>{lines.length > 1 && <button class="icon-btn" style="width:36px;height:36px" aria-label="Qatorni o‘chirish" onClick={() => setLines(lines.filter((l) => l.key !== c.l.key))}><Icon name="trash" size={18} /></button>}</div>
          <Select value={c.l.productId} onChange={(v) => setLine(c.l.key, { productId: v, qty: null, price: defCost(v, cur) })} options={prods.map((p) => [p.id, `${p.name}${p.cat ? ' · ' + p.cat : ''} (qoldiq ${fmtQ(p, stock.get(p.id)?.dona || 0)})`])} />
          <div class="grid2">
            <Field label="Miqdor">{isGoods(c.p) ? <NumInput key={c.l.productId} value={c.l.qty} onValue={(v) => setLine(c.l.key, { qty: v })} scale={3} maxDec={decOf(c.p)} unit={unitOf(c.p)} /> : <NumInput key={c.l.productId} value={c.l.qty} onValue={(v) => setLine(c.l.key, { qty: v })} unit="dona" />}</Field>
            <Field label={`Kirim narxi, 1 ${unitOf(c.p)}`}><MoneyInput value={c.l.price} onValue={(v) => setLine(c.l.key, { price: v })} cur={cur} /></Field>
          </div>
          {c.sum > 0 && <div class="small">Summa: <b>{fmtAmt(cur, c.sum)}</b>{c.p && c.p.price ? ` · sotuv narxi ${fmtAmt(c.p.cur, c.p.price)} / ${unitOf(c.p)}` : ''}</div>}
        </div>
      ))}
      <button class="btn" onClick={() => setLines([...lines, newLine(prods.find((p) => !lines.some((l) => l.productId === p.id))?.id || first)])}><Icon name="plus" size={18} />Yana mahsulot</button>
      <div class="grid2"><Field label="Hozir to‘landi"><MoneyInput value={pd} onValue={setPaid} cur={cur} /></Field><Field label="Usul"><Select value={method} onChange={(v) => setMethod(v as PayMethod)} options={Object.entries(PAY_LABEL) as any} /></Field></div>
      <When value={at} onChange={setAt} />
      <Field label="Izoh"><input class="inp" value={note} placeholder="Masalan: faktura raqami" onInput={(e) => setNote((e.target as HTMLInputElement).value)} /></Field>
      <div class="panel tint stack" style="gap:2px">
        <Kv k="Jami" v={fmtAmt(cur, total)} />
        <Kv k="To‘landi" v={fmtAmt(cur, pd)} />
        {supplierId && total - pd > 0 && <Kv k="Ta’minotchiga qarz" v={fmtAmt(cur, total - pd)} cls="debt" />}
      </div>
      {err && ok.length > 0 && <div class="alert">{err}</div>}
    </Sheet>
  );
}

function AdjustForm({ productId }: { productId?: string }) {
  const stock = productStock(db.value);
  const prods = activeProducts.value;
  const [pid, setPid] = useState(productId || prods[0]?.id || '');
  const s = stock.get(pid);
  const [real, setReal] = useState<number | null>(s ? s.dona : null);
  const [reason, setReason] = useState('');
  const [busy, run] = useBusy();
  const delta = s && real !== null ? real - s.dona : 0;
  const err = !s ? 'Mahsulotni tanlang' : real === null || real < 0 ? 'Haqiqiy sonni kiriting' : !delta ? 'Farq yo‘q' : reason.trim().length < 3 ? 'Sababini yozing' : '';
  const save = () => run(async () => { if (err) throw new Error(err); await put('adjusts', { productId: pid, dona: delta, vol: delta * productPiece(s!.product), reason: reason.trim() }); await logEvent('sanoq', `Ombor tuzatildi: ${s!.product.name} ${delta > 0 ? '+' : ''}${fmtQ(s!.product, delta)}`); toast('Qoldiq tuzatildi'); closeDialog(); });
  return (
    <Sheet title="Qoldiqni sanash" onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} />}>
      <Field label="Mahsulot"><Select value={pid} onChange={(v) => { setPid(v); setReal(stock.get(v)?.dona ?? null); }} options={prods.map((p) => [p.id, p.cat ? `${p.name} · ${p.cat}` : p.name])} /></Field>
      {s && <Kv k="Hisob bo‘yicha" v={fmtQ(s.product, s.dona)} />}
      <Field label="Haqiqatda sanaldi">{isGoods(s?.product) ? <NumInput key={pid} value={real} onValue={setReal} scale={3} maxDec={decOf(s!.product)} unit={unitOf(s!.product)} /> : <NumInput key={pid} value={real} onValue={setReal} unit="dona" />}</Field>
      {delta !== 0 && <div class={'alert ' + (delta > 0 ? 'info' : '')}>Farq: {delta > 0 ? '+' : ''}{fmtQ(s?.product, delta)}{!isGoods(s?.product) ? ` (${fmtVol(Math.abs(delta) * (s ? productPiece(s.product) : 0), 3)})` : ''}</div>}
      <Field label="Sababi"><input class="inp" value={reason} placeholder="Masalan: oy oxiri sanog‘i" onInput={(e) => setReason((e.target as HTMLInputElement).value)} /></Field>
    </Sheet>
  );
}

/* ---------- Foydalanuvchi ---------- */
function UserForm({ id }: { id?: string }) {
  const cur = id ? db.value.users.find((u) => u.id === id) : null;
  const [name, setName] = useState(cur?.name || '');
  const [login, setLogin] = useState(cur?.login || '');
  const [pass, setPass] = useState('');
  const [r, setR] = useState<Role>(cur?.role || 'sotuvchi');
  const [empId, setEmpId] = useState(cur?.empId || '');
  const [mids, setMids] = useState<string[]>(cur?.machineIds || []);
  const [busy, run] = useBusy();
  const loginOk = /^[a-z0-9._-]{3,32}$/.test(login.trim().toLowerCase());
  const err = name.trim().length < 2 ? 'Ismini kiriting' : !cur && !loginOk ? 'Login: 3–32 ta lotin harfi, raqam, nuqta' : !cur && pass.length < 8 ? 'Parol kamida 8 belgi' : cur?.role === 'egasi' && r !== 'egasi' ? 'Egasining rolini o‘zgartirib bo‘lmaydi' : '';
  const save = () => run(async () => {
    if (err) throw new Error(err);
    if (cur) {
      await update('users', cur.id, { name: name.trim(), role: r, empId, machineIds: mids });
      if (pass) { if (isServer()) throw new Error('Serverda boshqa foydalanuvchi parolini faqat o‘zi o‘zgartiradi. Kerak bo‘lsa hisobini to‘xtatib, yangi login oching.'); const e2 = await setLocalPassword(cur.login, pass); if (e2) throw new Error(e2); }
      await logEvent('foydalanuvchi', `O‘zgartirildi: ${name} (${ROLE_LABEL[r]})`);
    } else {
      const e = await createUser({ name, login, password: pass, role: r, empId, machineIds: mids });
      if (e) throw new Error(e);
    }
    toast('Saqlandi'); closeDialog();
  });
  return (
    <Sheet title={cur ? 'Foydalanuvchini tahrirlash' : 'Yangi foydalanuvchi'} onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} />}>
      <Field label="Ismi"><input class="inp" value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></Field>
      <Field label="Login" hint={cur ? 'Loginni o‘zgartirib bo‘lmaydi' : 'Masalan: nodira.savdo'}><input class="inp" value={login} disabled={!!cur} autoCapitalize="none" autoComplete="off" onInput={(e) => setLogin((e.target as HTMLInputElement).value.toLowerCase())} /></Field>
      {(!cur || !isServer()) && <Field label={cur ? 'Yangi parol (o‘zgartirish uchun)' : 'Parol'} hint="Kamida 8 belgi"><input class="inp" type="password" autoComplete="new-password" value={pass} onInput={(e) => setPass((e.target as HTMLInputElement).value)} /></Field>}
      <Field label="Roli"><Select value={r} onChange={(v) => setR(v as Role)} options={(Object.keys(ROLE_LABEL) as Role[]).filter((x) => x !== 'egasi' || cur?.role === 'egasi').map((x) => [x, ROLE_LABEL[x]])} /></Field>
      <div class="small muted">{r === 'menejer' ? 'Hamma bo‘lim, foydalanuvchilar va brenddan tashqari.' : r === 'sotuvchi' ? 'Sotuv, qaytarish, mijozlar, nasiya, harajat.' : r === 'omborchi' ? 'Yuk qabul, arra sexi, ombor, ta’minotchilar, davomat.' : r === 'arrachi' ? 'Faqat arra sexi: arraga berish, tayyor mahsulot, o‘z ish haqi.' : 'Hamma narsa.'}</div>
      <Field label="Hodim kartasi bilan bog‘lash" hint="Ish haqi ko‘rinishi uchun"><Select value={empId} onChange={setEmpId} placeholder="Bog‘lanmagan" options={activeEmployees.value.map((e) => [e.id, e.name])} /></Field>
      {r === 'arrachi' && <Field label="Qaysi stanoklar" hint="Tanlanmasa hammasi"><div class="row" style="gap:6px">{activeMachines.value.map((m) => { const on = mids.includes(m.id); return <button type="button" key={m.id} class={'chip ' + (on ? 'saw' : 'neutral')} style="height:38px;border:0;cursor:pointer" onClick={() => setMids(on ? mids.filter((x) => x !== m.id) : [...mids, m.id])}>{m.name}</button>; })}</div></Field>}
    </Sheet>
  );
}

function PasswordForm() {
  const [a, setA] = useState(''); const [b, setB] = useState(''); const [c, setC] = useState('');
  const [busy, run] = useBusy();
  const err = !a ? 'Eski parolni kiriting' : b.length < 8 ? 'Yangi parol kamida 8 belgi' : b !== c ? 'Yangi parollar bir xil emas' : '';
  const save = () => run(async () => { if (err) throw new Error(err); const e = await changeOwnPassword(a, b); if (e) throw new Error(e); await logEvent('parol', 'Parol o‘zgartirildi'); toast('Parol o‘zgartirildi'); closeDialog(); });
  return (
    <Sheet title="Parolni o‘zgartirish" onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} />}>
      <Field label="Eski parol"><input class="inp" type="password" autoComplete="current-password" value={a} onInput={(e) => setA((e.target as HTMLInputElement).value)} /></Field>
      <Field label="Yangi parol" hint="Kamida 8 belgi"><input class="inp" type="password" autoComplete="new-password" value={b} onInput={(e) => setB((e.target as HTMLInputElement).value)} /></Field>
      <Field label="Yangi parolni takrorlang"><input class="inp" type="password" autoComplete="new-password" value={c} onInput={(e) => setC((e.target as HTMLInputElement).value)} /></Field>
    </Sheet>
  );
}

/* ---------- Tezkor amallar ---------- */
function Quick() {
  const r = role.value;
  const acts: { icon: string; label: string; on: () => void; show: boolean }[] = [
    { icon: 'truck', label: 'Yuk qabul', on: () => { closeDialog(); go('loads/new'); }, show: can(r, 'loads') },
    { icon: 'journal', label: 'Arrachiga buyruq', on: () => openDialog('order'), show: can(r, 'orders') },
    { icon: 'saw', label: 'Arraga berish', on: () => openDialog('batch'), show: can(r, 'batches') },
    { icon: 'out', label: 'Tayyor mahsulot', on: () => openDialog('output'), show: can(r, 'outputs') },
    { icon: 'sale', label: 'Sotuv', on: () => { closeDialog(); go('sales/new'); }, show: can(r, 'sales') },
    { icon: 'cash', label: 'Mijoz to‘lovi', on: () => openDialog('clientPay'), show: can(r, 'clientPays') },
    { icon: 'ret', label: 'Qaytarish', on: () => { closeDialog(); go('returns/new'); }, show: can(r, 'returns') },
    { icon: 'cost', label: 'Harajat', on: () => openDialog('expense'), show: can(r, 'expenses') },
    { icon: 'supply', label: 'Ta’minotchiga to‘lov', on: () => openDialog('supplierPay'), show: can(r, 'supplierPays') },
    { icon: 'calendar', label: 'Davomat', on: () => openDialog('attendance'), show: can(r, 'attendance') },
    { icon: 'staff', label: 'Avans, ish haqi', on: () => openDialog('salaryPay'), show: can(r, 'salaryPays') }
  ];
  return (
    <Sheet title="Yangi amal" onClose={closeDialog}>
      <div class="qa">{acts.filter((a) => a.show).map((a) => <button key={a.label} onClick={a.on}><span class="ic"><Icon name={a.icon} /></span>{a.label}</button>)}</div>
    </Sheet>
  );
}

export function DialogHost() {
  const d = dialog.value;
  if (!d) return null;
  const p = d.props || {};
  const key = d.name + JSON.stringify(p);
  switch (d.name) {
    case 'rate': return <RateForm key={key} />;
    case 'batch': return <BatchForm key={key} {...p} />;
    case 'order': return <OrderForm key={key} {...p} />;
    case 'recipe': return <RecipeForm key={key} {...p} />;
    case 'output': return <OutputForm key={key} {...p} />;
    case 'closeBatch': return <CloseBatchForm key={key} {...p} />;
    case 'clientPay': return <PayForm key={key} kind="client" {...p} />;
    case 'supplierPay': return <PayForm key={key} kind="supplier" {...p} />;
    case 'expense': return <ExpenseForm key={key} />;
    case 'client': return <PartyForm key={key} kind="client" {...p} />;
    case 'supplier': return <PartyForm key={key} kind="supplier" {...p} />;
    case 'product': return <ProductForm key={key} {...p} />;
    case 'machine': return <MachineForm key={key} {...p} />;
    case 'employee': return <EmployeeForm key={key} {...p} />;
    case 'salaryPay': return <SalaryPayForm key={key} {...p} />;
    case 'adjust': return <AdjustForm key={key} {...p} />;
    case 'receipt': return <ReceiptForm key={key} {...p} />;
    case 'user': return <UserForm key={key} {...p} />;
    case 'attendance': return <AttendanceForm key={key} />;
    case 'password': return <PasswordForm key={key} />;
    case 'quick': return <Quick key={key} />;
    default: return null;
  }
}
