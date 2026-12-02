/* Kichik kiritish oynalari: kurs, arraga berish, tayyor mahsulot, to‘lovlar, harajat, ma'lumotnomalar */
import { useMemo, useState } from 'preact/hooks';
import { dialog, closeDialog, openDialog } from './dialog';
import { Sheet, Field, NumInput, MoneyInput, Seg, Select, Stepper, Picker, toast, Kv } from './kit';
import { Icon } from './icons';
import { db, put, update, uid } from '../data/store';
import { stdPiece, stdOutVol, stdPay, stdAutoName, stdInText, stdFits } from '../domain/standards';
import { lotState, liveLots, lotPrice, lotUnitCost } from '../domain/lots';
import { session, role, logEvent, createUser, changeOwnPassword, isServer, setLocalPassword } from '../data/auth';
import { can, isBoss } from '../data/perm';
import { settings, rate, maps, activeProducts, activeMachines, activeEmployees, fmtBal, categories } from './hooks';
import { GOODS_UNITS, unitOf, decOf, fmtQ, isGoods, type GoodsUnit } from '../lib/units';
import { loadStats, batchStats, productStock, clientBalances, supplierBalances, live, productPiece, qtyFrom, exactVol, lineOf, planFromRecipe, recipeShare, orderStats, visibleOrders, rawLabel, rowPiece, rowText, hasRows, outputPay } from '../domain/calc';
import { raw, Raw } from '../lib/words';
import { convert, fmtAmt, fmtDona, fmtInt, fmtLen, fmtRate, fmtVol, fmtScaled, fmtUZS, M3, mulDivRound, pct, type Cur } from '../lib/num';
import { fmtDateTime, fmtRel, toLocalInput, fromLocalInput, dayKey, toDateInput, fromDateInput, fmtLong } from '../lib/dates';
import { PAY_LABEL, ROLE_LABEL, type PayMethod, type Role, type SalaryKind, type PayType, type PieceBasis, type SellUnit, type LoadRow, type Product, type OrderLine, type RecipeOut } from '../data/types';
import { go } from './router';

const PAYS: [PayMethod, string][] = Object.entries(PAY_LABEL) as any;
const CURS: [Cur, string][] = [['UZS', 'so‘m'], ['USD', '$']];

function Foot({ onSave, label = 'Saqlash', disabled, busy, onCancel }: { onSave: () => void; label?: string; disabled?: boolean; busy?: boolean; onCancel?: () => void }) {
  return <><button class="btn" onClick={onCancel || closeDialog}>Bekor qilish</button><button class="btn pri" disabled={disabled || busy} onClick={onSave}>{busy ? 'Saqlanmoqda…' : label}</button></>;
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
type BatchDraft = { oid: string; loadId: string; machineId: string; workers: string[]; pick: Record<number, number>; count: number; manVol: number | null; at: number; stdId: string };
/** Standart arradan chiqadigan mahsuloti bilan (tovar emas) */
const goodStd = (x: { active: boolean; outs: { productId: string; n: number }[] }) => x.active && x.outs.some((o) => { const p = maps.value.products.get(o.productId); return o.n > 0 && !!p && !isGoods(p) && productPiece(p) > 0; });
function BatchForm({ orderId, draft }: { orderId?: string; draft?: BatchDraft }) {
  const me = session.value!;
  const st = loadStats(db.value);
  const loads = [...st.values()].filter((s) => s.restVol > 0 && s.restCount > 0).sort((a, b) => b.load.at - a.load.at);
  const machines = activeMachines.value.filter((m) => !me.machineIds?.length || me.machineIds.includes(m.id));
  const ost = orderStats(db.value);
  const orders = visibleOrders([...ost.values()].filter((x) => x.order.status === 'open' && st.get(x.order.loadId)?.restCount).map((x) => x.order), { role: role.value, empId: me.empId, machineIds: me.machineIds });
  const o0 = orderId ? ost.get(orderId)?.order : undefined;
  /** Buyruqdagi hali berilmagan dona (o‘lcham qatori bo‘yicha) */
  const orderLeft0 = (o?: typeof o0) => (o?.inCount ? Math.max(0, o.inCount - (ost.get(o.id)?.givenCount || 0)) : 0);
  const orderPick = (o?: typeof o0): Record<number, number> => {
    const left = orderLeft0(o);
    const r = o?.rows?.[0] && st.get(o.loadId)?.restRows.find((x) => x.d === o.rows![0].d);
    return r && left ? { [r.d]: Math.min(left, r.n) } : {};
  };
  const [oid, setOid] = useState(draft?.oid ?? (o0?.id || ''));
  const [loadId, setLoadId] = useState(draft?.loadId ?? (o0?.loadId || loads[0]?.load.id || ''));
  const [machineId, setMachineId] = useState(draft?.machineId ?? ((o0?.machineId && machines.some((m) => m.id === o0.machineId) ? o0.machineId : '') || machines[0]?.id || ''));
  const emps = activeEmployees.value;
  const [workers, setWorkers] = useState<string[]>(draft?.workers ?? (o0?.workers.length ? o0.workers : me.empId ? [me.empId] : []));
  // Kesish standarti: nima arralanadi va 1 dona yog‘ochdan nechta chiqadi
  const stds = live(db.value.standards).filter(goodStd);
  const sizeRowOf = (lid: string, pk: Record<number, number>) => { const x = st.get(lid); if (!x || x.load.method !== 'size') return undefined; return x.restRows.find((r) => (pk[r.d] || 0) > 0) || (x.restRows.filter((r) => r.n > 0).length === 1 ? x.restRows.find((r) => r.n > 0) : undefined); };
  const stdFor = (lid: string, pk: Record<number, number>, o?: typeof o0) => { if (o?.stdId && stds.some((x) => x.id === o.stdId)) return o.stdId; const r = sizeRowOf(lid, pk); return (r && stds.find((x) => stdFits(x, r))?.id) || ''; };
  const ord = oid ? ost.get(oid) : undefined;
  const pickOrder = (id: string) => {
    setOid(id);
    const o = ost.get(id)?.order;
    if (!o) return;
    setLoadId(o.loadId); setPick(orderPick(o)); setManVol(null); if (orderLeft0(o)) setCount(orderLeft0(o)); setStdId(stdFor(o.loadId, orderPick(o), o));
    if (o.machineId && machines.some((m) => m.id === o.machineId)) setMachineId(o.machineId);
    if (o.workers.length) setWorkers(o.workers);
  };
  const s = st.get(loadId);
  const [pick, setPick] = useState<Record<number, number>>(() => draft?.pick ?? orderPick(o0));
  const [count, setCount] = useState(draft?.count ?? (orderLeft0(o0) || 1));
  const [manVol, setManVol] = useState<number | null>(draft?.manVol ?? null);
  const [at, setAt] = useState(draft?.at ?? Date.now());
  const [stdId, setStdId] = useState(() => draft?.stdId ?? stdFor(draft?.loadId ?? (o0?.loadId || loads[0]?.load.id || ''), draft?.pick ?? orderPick(o0), o0));
  const [busy, run] = useBusy();
  // GOST (diametr) yoki o‘lcham bo‘yicha yuk: qatordan nechta berilishi tanlanadi, hajm o‘zi chiqadi
  const gost = hasRows(s?.load);
  const rows: LoadRow[] = gost && s ? s.restRows.filter((r) => (pick[r.d] || 0) > 0).map((r) => ({ ...r, n: pick[r.d], vol: rowPiece(s.load, r) * pick[r.d] })) : [];
  const n = gost ? rows.reduce((a, r) => a + r.n, 0) : count;
  const avg = s && s.load.count ? Math.round(s.load.vol / s.load.count) : 0;
  const vol = gost ? rows.reduce((a, r) => a + r.vol, 0) : (manVol ?? avg * count);
  const err = !s ? 'Yuk tanlang' : !machineId ? 'Stanok tanlang' : n <= 0 ? `${Raw()} sonini kiriting` : n > s.restCount ? `Omborda ${s.restCount} dona ${raw()} qolgan` : vol <= 0 ? 'Hajm noto‘g‘ri' : vol > s.restVol ? `Omborda ${fmtVol(s.restVol)} qolgan` : !workers.length && !(role.value === 'arrachi' && me.empId) ? 'Arrachini tanlang' : '';
  const orderLeft = ord ? Math.max(0, ord.order.inVol - ord.givenVol) : 0;
  const std = stds.find((x) => x.id === stdId);
  const fitRow = sizeRowOf(loadId, pick);
  const pmap = maps.value.products;
  // Yangi standart shu yerdan: yukdagi o‘lcham bilan ochiladi, saqlangach shu oynaga tanlangan holda qaytadi
  const newStd = () => {
    const back = (sid?: string) => openDialog('batch', { orderId, draft: { oid, loadId, machineId, workers, pick, count, manVol, at, stdId: sid || stdId } });
    openDialog('standard', { prefill: fitRow ? { l: fitRow.l || 0, w: fitRow.w || 0, t: fitRow.t || 0, species: s?.load.species || '' } : undefined, ret: back });
  };
  const save = () => run(async () => {
    if (err) throw new Error(err);
    // Arrachi o‘zi uchun beradi: o‘zi partiyada bo‘lishi shart (ish haqi shunga yoziladi)
    const ws = role.value === 'arrachi' && me.empId && !workers.includes(me.empId) ? [me.empId, ...workers] : workers;
    await put('batches', { at, loadId, machineId, workers: ws, rows, count: n, vol, status: 'open', ...(oid ? { orderId: oid } : {}), ...(stdId ? { stdId } : {}) });
    toast(`${role.value === 'arrachi' ? 'Belgilandi' : 'Arraga berildi'}: ${n} dona, ${fmtVol(vol)}`); closeDialog();
  });
  if (!loads.length) return <Sheet title="Arraga berish" onClose={closeDialog}><div class="empty"><b>Omborda {raw()} yo‘q</b><span>Avval yuk qabul qiling.</span>{can(role.value, 'loads') && <button class="btn pri" onClick={() => { closeDialog(); go('loads/new'); }}>Yuk qabul qilish</button>}</div></Sheet>;
  const lm = maps.value.loads;
  const sawyer = role.value === 'arrachi';
  return (
    <Sheet title={sawyer ? 'Yukdan olish' : `${Raw()}ni arraga berish`} onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} label={sawyer ? 'Yukdan oldim' : 'Arraga berish'} />}>
      {orders.length > 0 && <Field label="Buyruq bo‘yicha"><Select value={oid} onChange={(v) => (v ? pickOrder(v) : setOid(''))} placeholder="Buyruqsiz" options={orders.map((o) => [o.id, `${o.raw || rawLabel(lm.get(o.loadId))}: ${o.inCount ? `${o.inCount} dona` : fmtVol(o.inVol)} → ${o.lines.map((l) => maps.value.products.get(l.productId)?.name || '').join(' + ')}`])} /></Field>}
      {ord ? (
        <div class="io io-in">
          <span class="small muted">Xom yog‘och</span>
          <b>{rawLabel(s?.load, s?.restRows)}</b>
          <span class="small">{ord.order.inCount ? <>Buyruq: {ord.order.inCount} dona, berildi {ord.givenCount} dona, qoldi <b>{Math.max(0, ord.order.inCount - ord.givenCount)} dona</b></> : <>Buyruq: {fmtVol(ord.order.inVol)}, berildi {fmtVol(ord.givenVol)}, qoldi <b>{fmtVol(orderLeft)}</b></>}</span>
        </div>
      ) : (
        <Field label="Qaysi yukdan"><Select value={loadId} onChange={(v) => { setLoadId(v); setPick({}); setManVol(null); setStdId(stdFor(v, {})); }} options={loads.map((x) => [x.load.id, [rawLabel(x.load, x.restRows), x.load.truck, fmtRel(x.load.at), maps.value.suppliers.get(x.load.supplierId)?.name, `qoldi ${fmtVol(x.restVol)}, ${x.restCount} ta`].filter(Boolean).join(' · ')])} /></Field>
      )}
      <Field label="Stanok"><Seg value={machineId} onChange={setMachineId} options={machines.map((m) => [m.id, m.name])} /></Field>
      <Field label="Arrachilar" hint="Ishbay haqi tanlanganlar o‘rtasida teng bo‘linadi">
        <div class="row" style="gap:6px">{emps.map((e) => { const on = workers.includes(e.id); return <button type="button" key={e.id} class={'chip ' + (on ? 'saw' : 'neutral')} style="height:38px;padding:0 14px;cursor:pointer;border:0" aria-pressed={on} onClick={() => setWorkers(on ? workers.filter((x) => x !== e.id) : [...workers, e.id])}>{on && <Icon name="check" size={14} />}{e.name}</button>; })}{!emps.length && <span class="muted small">Hodimlar bo‘limida arrachilarni qo‘shing</span>}</div>
      </Field>
      {s && gost && (
        <div class="stack" style="gap:6px">
          <div class="muted small">{s.load.method === 'size' ? (sawyer ? `Qaysi o‘lchamdan nechta ${raw()} oldingiz` : `Qaysi o‘lchamdan nechta ${raw()} beriladi`) : `Diametr bo‘yicha nechta ${raw()} beriladi (${fmtLen(s.load.len)} uzunlik)`}</div>
          {s.restRows.map((r) => (
            <div key={r.d} class="row" style="justify-content:space-between;gap:8px">
              <span style="min-width:120px"><b>{rowText(s.load, r)}</b> <span class="muted small">qoldi {r.n} ta</span></span>
              <div style="width:170px"><Stepper value={pick[r.d] || 0} onValue={(v) => { const pk = { ...pick, [r.d]: Math.min(v, r.n) }; setPick(pk); if (!stdId) setStdId(stdFor(loadId, pk)); }} /></div>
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
      <div class="stack" style="gap:6px" aria-label="Kesish standarti">
        <Field label="Nima arralanadi (kesish standarti)" hint={stds.length ? 'Tanlansa: 1 dona yog‘ochdan qaysi mahsulot nechta chiqishi kutiladi' : 'Standart: 1 dona yog‘ochdan qaysi mahsulot nechta chiqadi. Bir marta yoziladi.'}>
          <Select value={stdId} onChange={(v) => (v === '+' ? newStd() : setStdId(v))} placeholder="Standartsiz" options={[...stds.slice().sort((a, b) => (fitRow && stdFits(b, fitRow) ? 1 : 0) - (fitRow && stdFits(a, fitRow) ? 1 : 0)).map((x) => [x.id, `${x.name}: 1 dona → ${x.outs.filter((o) => o.n > 0).map((o) => `${o.n} ${(pmap.get(o.productId)?.name || '').split(' ')[0]}`).join(' + ')}${fitRow && stdFits(x, fitRow) ? ' ✓' : ''}`] as [string, string]), ...(can(role.value, 'standards') ? [['+', '+ Yangi standart (1 donadan nima chiqadi)'] as [string, string]] : [])]} />
        </Field>
        {std && (
          <div class="io io-out stack std-plan" style="gap:2px">
            <span class="small muted">Kutilmoqda: {n} dona yog‘ochdan</span>
            {std.outs.filter((o) => o.n > 0).map((o) => <div key={o.productId} class="row between small"><span>{pmap.get(o.productId)?.name || '—'}</span><span><b>{fmtInt(o.n * n)} dona</b> ({o.n} × {n})</span></div>)}
          </div>
        )}
        {std && fitRow && !stdFits(std, fitRow) && <div class="alert warn">Standart o‘lchami ({stdInText(std)}) shu yog‘ochnikidan boshqa. Kerak bo‘lsa baribir tanlash mumkin.</div>}
      </div>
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
  // Buyruqsiz, lekin standart bo‘yicha berilgan partiya: kutilgan = 1 donadan × yog‘och soni
  const stdPlanOf = (id: string) => {
    const b = bst.get(id)?.batch;
    const sd = b?.stdId ? db.value.standards.find((x) => x.id === b.stdId) : undefined;
    if (!b || !sd || orderOf(id)) return [];
    const fact = new Map<string, number>();
    for (const o of live(db.value.outputs)) if (o.batchId === id) fact.set(o.productId, (fact.get(o.productId) || 0) + o.dona);
    return sd.outs.filter((o) => o.n > 0).map((o) => { const plan = o.n * b.count, f = fact.get(o.productId) || 0; return { productId: o.productId, per: o.n, plan, fact: f, left: Math.max(0, plan - f) }; });
  };
  const firstPlan = (id: string) => { const os = orderOf(id); const sp = stdPlanOf(id); return (os?.lines.find((l) => !l.done) || os?.lines[0])?.line.productId || (sp.find((x) => x.left > 0) || sp[0])?.productId; };
  const [pid, setPid] = useState(firstPlan(bid) || prods[0]?.id || '');
  const [dona, setDona] = useState(0);
  const [close, setClose] = useState(false);
  const [at, setAt] = useState(Date.now());
  const [busy, run] = useBusy();
  const b = bst.get(bid);
  const os = orderOf(bid);
  const planLine = os?.lines.find((l) => l.line.productId === pid);
  const sPlan = stdPlanOf(bid);
  const sLine = sPlan.find((x) => x.productId === pid);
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
  if (!prods.length) return <Sheet title="Tayyor mahsulot" onClose={closeDialog}><div class="empty"><b>Mahsulotlar ro‘yxati bo‘sh</b><span>Mahsulotlar bo‘limida taxta, brus kabi mahsulotlarni o‘lchami bilan qo‘shing.</span>{isBoss(role.value) && <button class="btn pri" onClick={() => openDialog('product')}>Mahsulot qo‘shish</button>}</div></Sheet>;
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
      {sPlan.length > 0 && (
        <div class="stack" style="gap:6px">
          <span class="small muted">Standart bo‘yicha kutilgan ({b?.batch.count} dona yog‘ochdan): bittasini bosing</span>
          <div class="plan-pick">
            {sPlan.map((x) => { const on = x.productId === pid; return <button type="button" key={x.productId} class={on ? 'on' : ''} aria-pressed={on} onClick={() => { setPid(x.productId); if (!dona && x.left) setDona(x.left); }}><b>{maps.value.products.get(x.productId)?.name || '—'}</b><span>{x.left ? `qoldi ${fmtInt(x.left)} dona` : 'bajarildi'}</span></button>; })}
          </div>
        </div>
      )}
      <Field label="Mahsulot"><Select value={pid} onChange={setPid} options={prods.map((x) => [x.id, x.name])} /></Field>
      {sLine && <div class="small">Kutilgan: <b>{fmtInt(sLine.plan)} dona</b> ({sLine.per} × {b?.batch.count}), chiqdi {fmtInt(sLine.fact)}, qoldi <b>{fmtInt(sLine.left)}</b></div>}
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
      <Kv k="Chiqim" v={`${String(Math.round(b.yieldPct * 1000) / 10).replace('.', ',')}%`} />
      {b.outDona === 0 && <div class="alert warn">Bu partiyadan hali tayyor mahsulot kiritilmagan.</div>}
    </Sheet>
  );
}

/* ---------- Mahsulot qatorlari: m³, metr yoki dona bilan qo‘lda kiritish ---------- */
type LineDraft = { productId: string; unit: SellUnit; qty: number | null };
const UNITS: [SellUnit, string][] = [['m3', 'm³'], ['metr', 'metr'], ['dona', 'dona']];
const unitScale = (u: SellUnit) => (u === 'm3' ? 9 : u === 'metr' ? 3 : 0);
const fmt1 = (x: number) => fmtScaled(Math.round(x * 10), 1, 1, true);

/** Arradan chiqadigan mahsulotlar: faqat o‘lchami bor yog‘och mahsuloti (qurilish mollari arradan chiqmaydi) */
const woodProducts = () => activeProducts.value.filter((p) => !isGoods(p) && productPiece(p) > 0);
/** Qator hajmi: round — butun donaga (buyruq), aks holda aniq (andoza normasi) */
function lineCalc(p: Product | undefined, l: LineDraft, round: boolean) {
  if (!p || !l.qty || l.qty <= 0 || isGoods(p)) return null;
  const pv = productPiece(p);
  if (!pv) return null;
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
function LinesEditor({ lines, onChange, base, round, baseLabel, onNew, defUnit = 'm3' }: { lines: LineDraft[]; onChange: (l: LineDraft[]) => void; base: number; round: boolean; baseLabel: string; onNew?: (i: number) => void; defUnit?: SellUnit }) {
  const prods = woodProducts();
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
              <div class="grow"><Select required value={prods.some((x) => x.id === l.productId) ? l.productId : ''} onChange={(v) => (v === '+' ? onNew?.(i) : set(i, { productId: v }))} placeholder="Mahsulotni tanlang" options={[...prods.map((x) => [x.id, x.name] as [string, string]), ...(onNew ? [['+', '+ Yangi mahsulot qo‘shish'] as [string, string]] : [])]} /></div>
              {lines.length > 1 && <button type="button" class="icon-btn" aria-label="Qatorni olib tashlash" onClick={() => onChange(lines.filter((_, k) => k !== i))}><Icon name="close" size={18} /></button>}
            </div>
            <div class="grid2">
              <Seg small value={l.unit} onChange={(u) => set(i, reUnit(p, l, u, round))} options={UNITS} label="O‘lchov birligi" />
              <NumInput value={l.qty} onValue={(v) => set(i, { qty: v })} scale={unitScale(l.unit)} maxDec={l.unit === 'm3' ? 3 : l.unit === 'metr' ? 2 : 0} unit={l.unit === 'm3' ? 'm³' : l.unit === 'metr' ? 'm' : 'dona'} placeholder="0" />
            </div>
            {l.productId && p && !prods.some((x) => x.id === l.productId) && <div class="alert warn">“{p.name}” arradan chiqmaydi (o‘lchami yo‘q). Yog‘och mahsulotini tanlang.</div>}
            {c && <div class="small muted">= {round ? fmtInt(c.dona) : fmt1(c.dona)} dona · {fmtLen(Math.round(c.len))} · {fmtVol(c.vol, 3)}{base > 0 ? ` · ${baseLabel}ning ${Math.round((c.vol / base) * 1000) / 10}%` : ''}</div>}
          </div>
        );
      })}
      {!prods.length && <div class="alert warn">Yog‘och mahsuloti yo‘q.{onNew ? ' Ro‘yxatdan “+ Yangi mahsulot qo‘shish”ni tanlang.' : ''}</div>}
      <button type="button" class="btn sm ghost" onClick={() => onChange([...lines, { productId: '', unit: defUnit, qty: null }])}><Icon name="plus" size={16} />Yana mahsulot</button>
    </div>
  );
}
const defaultLines = (unit: SellUnit = 'm3'): LineDraft[] => { const ps = woodProducts(); return [0, 1].map((k) => ({ productId: ps[k]?.id || '', unit, qty: null })); };
function linesError(lines: LineDraft[], base: number, round: boolean): string {
  const pm = maps.value.products;
  const filled = lines.filter((l) => l.productId && l.qty && l.qty > 0);
  const bad = filled.find((l) => { const p = pm.get(l.productId); return !p || isGoods(p) || !productPiece(p); });
  if (bad) return `“${pm.get(bad.productId)?.name || 'Mahsulot'}” arradan chiqmaydi: yog‘och mahsulotini tanlang`;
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
type RecipeDraft = { species: string; lines: LineDraft[]; name: string };
function RecipeForm({ id, draft }: { id?: string; draft?: RecipeDraft }) {
  const cur = id ? db.value.recipes.find((x) => x.id === id) : null;
  const pm = maps.value.products;
  const [species, setSpecies] = useState(draft?.species ?? (cur?.species || settings.value.species?.[0] || ''));
  const [lines, setLines] = useState<LineDraft[]>(draft?.lines || (cur ? cur.outs.map((o) => ({ productId: o.productId, unit: o.unit, qty: o.qty })) : defaultLines()));
  const [name, setName] = useState(draft?.name ?? (cur?.name || ''));
  const [busy, run] = useBusy();
  const filled = lines.filter((l) => l.productId && l.qty && l.qty > 0);
  const auto = `${species || 'Yog‘och'} → ${filled.map((l) => (pm.get(l.productId)?.name || '').split(' ')[0]).join(' + ') || '…'}`;
  const total = filled.reduce((a, l) => a + (lineCalc(pm.get(l.productId), l, false)?.vol || 0), 0);
  const err = linesError(lines, M3, false) || (!id && db.value.recipes.some((r) => !r.del && r.name === (name.trim() || auto)) ? 'Bu nomli andoza bor' : '');
  // Yangi mahsulot qo‘shilib, andozaga qaytiladi (kiritilganlar saqlanadi)
  const back = (ls: LineDraft[]) => openDialog('recipe', { id, draft: { species, lines: ls, name } });
  const onNew = (i: number) => openDialog('product', { onSaved: (pid: string) => back(lines.map((l, k) => (k === i ? { ...l, productId: pid } : l))), onCancel: () => back(lines) });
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
      <LinesEditor lines={lines} onChange={setLines} base={M3} round={false} baseLabel="1 m³" onNew={isBoss(role.value) ? onNew : undefined} />
      <div class="panel tint stack" style="gap:2px">
        <Kv k="Tayyor mahsulot" v={`${fmtVol(total, 3)} (${Math.round((total / M3) * 1000) / 10}%)`} />
        <Kv k="Otxod va qipiq" v={fmtVol(Math.max(0, M3 - total), 3)} />
      </div>
      <Field label="Andoza nomi" hint={`Bo‘sh qoldirilsa: ${auto}`}><input class="inp" value={name} placeholder={auto} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></Field>
      {err && filled.length > 0 && <div class="alert">{err}</div>}
    </Sheet>
  );
}

/* ---------- Arrachiga buyruq: necha DONA xom yog‘ochdan nima chiqarish ---------- */
type OrderDraft = { src: string; count: number; workers: string[]; machineId: string; tpl: string; lines: LineDraft[]; note: string };
const dec1 = (x: number) => String(Math.round(x * 10) / 10).replace('.', ',');
const dec2 = (x: number) => String(Math.round(x * 100) / 100).replace('.', ',');
/** Mahsulot arradan chiqadimi (yog‘och, o‘lchami bor) */
const sawable = (p?: Product) => !!p && !p.del && !isGoods(p) && productPiece(p) > 0;
function OrderForm({ loadId: load0, draft }: { loadId?: string; draft?: OrderDraft }) {
  const st = loadStats(db.value);
  const ost = orderStats(db.value);
  const loads = [...st.values()].filter((s) => s.restVol > 0 && s.restCount > 0).sort((a, b) => b.load.at - a.load.at);
  const pm = maps.value.products;
  // Faqat to‘g‘ri andoza va standartlar: mahsuloti arradan chiqadigan (0% li andoza ro‘yxatga chiqmaydi)
  const recipes = live(db.value.recipes).filter((r) => r.active && recipeShare(r.outs) > 0 && r.outs.some((o) => sawable(pm.get(o.productId))));
  const stds = live(db.value.standards).filter((x) => x.active && x.outs.some((o) => o.n > 0 && sawable(pm.get(o.productId))));
  const machines = activeMachines.value;
  const emps = activeEmployees.value;
  // Manba: yuk va o‘lcham qatori ("yukId|d"); qatorsiz yukda "yukId|"
  const srcs: { key: string; s: (typeof loads)[number]; row?: LoadRow; label: string }[] = [];
  for (const x of loads) {
    if (hasRows(x.load)) { for (const r of x.restRows) if (r.n > 0) srcs.push({ key: `${x.load.id}|${r.d}`, s: x, row: r, label: `${x.load.species || Raw()}, ${rowText(x.load, r)} · qoldi ${r.n} dona` }); }
    else srcs.push({ key: `${x.load.id}|`, s: x, label: `${rawLabel(x.load)} · qoldi ${x.restCount} dona` });
  }
  const srcOf = (key: string) => srcs.find((x) => x.key === key);
  const maxOf = (key: string) => { const x = srcOf(key); return x ? (x.row ? x.row.n : x.s.restCount) : 0; };
  const pieceOf = (key: string) => { const x = srcOf(key); return !x ? 0 : x.row ? rowPiece(x.s.load, x.row) : x.s.load.count ? Math.round(x.s.load.vol / x.s.load.count) : 0; };
  // Boshqa ochiq buyruqlarga ajratilgan, hali berilmagan dona (shu yuk va o‘lcham)
  const reservedOf = (key: string) => {
    const [lid, d] = key.split('|');
    let n = 0;
    for (const x of ost.values()) {
      const o = x.order;
      if (o.status !== 'open' || o.loadId !== lid || !o.inCount) continue;
      const od = o.rows?.[0]?.d;
      if (d && od !== undefined && String(od) !== d) continue;
      n += Math.max(0, o.inCount - x.givenCount);
    }
    return n;
  };
  const freeOf = (key: string) => Math.max(0, maxOf(key) - reservedOf(key));
  const firstKey = (srcs.find((x) => x.s.load.id === load0 && freeOf(x.key) > 0) || srcs.find((x) => freeOf(x.key) > 0) || srcs[0])?.key || '';
  const tplFor = (key: string) => {
    const x = srcOf(key);
    const sd = x?.row && x.s.load.method === 'size' ? stds.find((t) => stdFits(t, x.row!)) : undefined;
    if (sd) return 's:' + sd.id;
    const sp = x?.s.load.species;
    const r = recipes.find((y) => y.species === sp) || recipes.find((y) => !y.species);
    return r ? 'r:' + r.id : '';
  };
  // Reja donada: standart — 1 dona yog‘ochdan × son; andoza — hajm bo‘yicha, eng yaqin butun donaga
  const fromTpl = (t: string, n: number, vol: number): LineDraft[] => {
    if (t.startsWith('s:')) {
      const sd = stds.find((x) => x.id === t.slice(2));
      if (sd) return sd.outs.filter((o) => sawable(pm.get(o.productId))).map((o) => ({ productId: o.productId, unit: 'dona' as SellUnit, qty: o.n * n }));
    }
    if (t.startsWith('r:')) {
      const r = recipes.find((x) => x.id === t.slice(2));
      const pl = r && vol ? planFromRecipe(vol, r.outs, pm) : [];
      if (pl.length) return pl.map((l) => ({ productId: l.productId, unit: 'dona' as SellUnit, qty: l.dona }));
    }
    return defaultLines('dona');
  };
  const [src, setSrc] = useState(draft?.src ?? firstKey);
  const [count, setCountRaw] = useState<number>(draft?.count ?? (freeOf(src) || 1));
  const [tpl, setTpl] = useState(draft?.tpl ?? tplFor(src));
  const [lines, setLines] = useState<LineDraft[]>(draft?.lines || (() => fromTpl(tpl, count, pieceOf(src) * count)));
  const [workers, setWorkers] = useState<string[]>(draft?.workers || []);
  const [machineId, setMachineId] = useState(draft?.machineId || '');
  const [note, setNote] = useState(draft?.note || '');
  const [busy, run] = useBusy();
  const cur = srcOf(src);
  const s = cur?.s;
  const piece = pieceOf(src);
  const max = maxOf(src), reserved = reservedOf(src);
  const inVol = piece * count;
  const setCount = (n: number) => { const v = Math.max(1, max ? Math.min(n, max) : n); setCountRaw(v); if (tpl) setLines(fromTpl(tpl, v, piece * v)); };
  const pickSrc = (key: string) => { const n = freeOf(key) || 1; const t = tplFor(key) || tpl; setSrc(key); setCountRaw(n); setTpl(t); setLines(fromTpl(t, n, pieceOf(key) * n)); };
  // Reja butun donada saqlanadi; hajm va metr shu donadan (arrachi dona sanaydi)
  const plan: OrderLine[] = lines.flatMap((l) => { const p = pm.get(l.productId); const c = p && l.qty && l.qty > 0 ? lineCalc(p, l, true) : null; return p && c && c.dona > 0 ? [lineOf(p, l.unit, c.dona)] : []; });
  const outVol = plan.reduce((a, l) => a + l.vol, 0);
  const err = !cur || !s ? 'Xom yog‘ochni tanlang' : count <= 0 ? 'Necha dona yog‘och berilishini kiriting' : count > max ? `Omborda faqat ${max} dona qolgan` : !piece ? 'Bu yog‘ochning 1 dona hajmi noma’lum' : inVol > s.restVol ? `Omborda faqat ${fmtVol(s.restVol, 3)} qolgan` : linesError(lines, inVol, true);
  const back = (ls: LineDraft[]) => openDialog('order', { loadId: load0, draft: { src, count, workers, machineId, tpl: '', lines: ls, note } });
  const onNew = (i: number) => openDialog('product', { onSaved: (pid: string) => back(lines.map((l, k) => (k === i ? { ...l, productId: pid } : l))), onCancel: () => back(lines) });
  const save = () => run(async () => {
    if (err) throw new Error(err);
    const label = rawLabel(s!.load, cur!.row ? [cur!.row] : s!.restRows);
    await put('orders', { loadId: s!.load.id, raw: label, inVol, inCount: count, ...(cur!.row ? { rows: [{ ...cur!.row, n: count, vol: inVol }] } : {}), workers, ...(machineId ? { machineId } : {}), ...(tpl.startsWith('r:') ? { recipeId: tpl.slice(2) } : {}), ...(tpl.startsWith('s:') ? { stdId: tpl.slice(2) } : {}), lines: plan, status: 'open', note: note.trim() });
    const who = workers.map((w) => maps.value.employees.get(w)?.name).filter(Boolean).join(', ') || 'arrachilar';
    await logEvent('buyruq', `Buyruq (${who}): ${label} ${count} dona (${fmtVol(inVol)}) → ${plan.map((l) => `${pm.get(l.productId)?.name} ${fmtInt(l.dona)} dona`).join(', ')}`);
    toast('Buyruq berildi'); closeDialog();
  });
  if (!loads.length) return <Sheet title="Arrachiga buyruq" onClose={closeDialog}><div class="empty"><b>Omborda xom yog‘och yo‘q</b><span>Avval yuk qabul qiling.</span>{can(role.value, 'loads') && <button class="btn pri" onClick={() => { closeDialog(); go('loads/new'); }}>Yuk qabul qilish</button>}</div></Sheet>;
  const shortName = (pid: string) => (pm.get(pid)?.name || '').split(' ')[0];
  return (
    <Sheet title="Arrachiga buyruq" onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} label="Buyruq berish" />}>
      <Field label="1. Qaysi xom yog‘ochdan"><Select value={src} onChange={pickSrc} options={srcs.map((x) => [x.key, x.label])} /></Field>
      <Field label="2. Arraga necha dona beriladi" hint={s ? `Omborda ${max} dona${reserved ? `, shundan ${reserved} donasi boshqa buyruqlarga ajratilgan` : ''}` : ''}><Stepper value={count} min={1} onValue={setCount} /></Field>
      {piece > 0 && <div class="small muted" style="margin-top:-6px">{fmtInt(count)} dona × {fmtVol(piece, 4)} = <b>{fmtVol(inVol, 3)}</b></div>}
      {count > max - reserved && reserved > 0 && count <= max && <div class="alert warn">Boshqa buyruqlarga ajratilgan yog‘ochdan ham olinyapti. Kerak bo‘lsa baribir berish mumkin.</div>}
      <Field label="3. Kimga" hint="Tanlanmasa, istalgan arrachi bajaradi">
        <div class="row" style="gap:6px">{emps.map((e) => { const on = workers.includes(e.id); return <button type="button" key={e.id} class={'chip ' + (on ? 'saw' : 'neutral')} style="height:38px;padding:0 14px;cursor:pointer;border:0" aria-pressed={on} onClick={() => setWorkers(on ? workers.filter((x) => x !== e.id) : [...workers, e.id])}>{on && <Icon name="check" size={14} />}{e.name}</button>; })}{!emps.length && <span class="muted small">Hodimlar bo‘limida arrachilarni qo‘shing</span>}</div>
      </Field>
      {machines.length > 1 && <Field label="Stanok"><Seg value={machineId} onChange={setMachineId} options={[['', 'Istalgan'], ...machines.map((m) => [m.id, m.name] as [string, string])]} /></Field>}
      <Field label="4. Nima chiqishi kerak (dona)" hint={stds.length || recipes.length ? 'Standart yoki andoza tanlansa, soni o‘zi hisoblanadi. Xohlasangiz qo‘lda o‘zgartiring.' : 'Kesish standarti (1 dona yog‘ochdan nechta mahsulot) Arra sexida yoziladi.'}>
        {(stds.length > 0 || recipes.length > 0) && <Select value={tpl} onChange={(v) => { setTpl(v); if (v) setLines(fromTpl(v, count, inVol)); }} placeholder="Qo‘lda kiritaman" options={[...stds.map((x) => ['s:' + x.id, `Standart: ${x.name} (1 dona → ${x.outs.filter((o) => o.n > 0).map((o) => `${o.n} ${shortName(o.productId)}`).join(' + ')})`] as [string, string]), ...recipes.map((r) => ['r:' + r.id, `Andoza: ${r.name} (${Math.round(recipeShare(r.outs) * 100)}%)`] as [string, string])]} />}
      </Field>
      <LinesEditor lines={lines} onChange={(l) => { setLines(l); if (tpl) setTpl(''); }} base={inVol} round baseLabel="xom yog‘och" onNew={isBoss(role.value) ? onNew : undefined} defUnit="dona" />
      {inVol > 0 && (
        <div class="panel tint stack order-calc" style="gap:2px" aria-label="Buyruq hisobi">
          <Kv k="Kiradi (xom yog‘och)" v={`${fmtInt(count)} dona × ${fmtVol(piece, 4)} = ${fmtVol(inVol, 3)}`} />
          <Kv k="1 m³ da" v={`${dec2(M3 / piece)} dona yog‘och`} />
          {plan.map((l) => <Kv key={l.productId} k={`Kutilmoqda: ${pm.get(l.productId)?.name || ''}`} v={`${fmtInt(l.dona)} dona (1 dona yog‘ochdan ${dec1(l.dona / count)})`} />)}
          <Kv k="Chiqadi (tayyor mahsulot)" v={`${fmtVol(outVol, 3)} (${Math.round((outVol / inVol) * 1000) / 10}%)`} />
          <Kv k="Otxod va qipiq" v={fmtVol(Math.max(0, inVol - outVol), 3)} />
        </div>
      )}
      <Field label="Izoh"><input class="inp" value={note} placeholder="Masalan: avval brusni chiqaring" onInput={(e) => setNote((e.target as HTMLInputElement).value)} /></Field>
      {err && <div class="alert">{err}</div>}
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
function ProductForm({ id, goods, onSaved, onCancel }: { id?: string; goods?: boolean; onSaved?: (id: string) => void; onCancel?: () => void }) {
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
  const defCat = (k: 'wood' | 'goods') => (k === 'goods' ? (cats.find((c) => /qurilish/i.test(c)) || cats[0] || '') : (cats.find((c) => /yog/i.test(c)) || ''));
  const [cat, setCat] = useState(cur?.cat ?? defCat(goods ? 'goods' : 'wood'));
  const pickKind = (k: 'wood' | 'goods') => { if (!cur && cat === defCat(pk)) setCat(defCat(k)); setPk(k); };
  const [gunit, setGunit] = useState<GoodsUnit>(cur?.gunit || 'dona');
  const custom = settings.value.customUnits || [];
  const [ulabel, setUlabel] = useState(cur?.ulabel || custom[0]?.label || '');
  const [newU, setNewU] = useState<{ label: string; dec: number } | null>(null);
  const [spec, setSpec] = useState(cur?.spec || '');
  const [unit, setUnit] = useState<SellUnit>(cur && cur.kind !== 'goods' ? cur.unit : 'm3');
  const [pc, setPc] = useState<Cur>(cur?.cur || 'UZS');
  const [price, setPrice] = useState<number | null>(cur?.price ?? null);
  const [cost, setCost] = useState<number | null>(cur?.cost ?? null);
  const [gram, setGram] = useState<number | null>(cur?.gram ?? null);
  const [min, setMin] = useState<number | null>(cur?.min ?? null);
  const [payUnit, setPayUnit] = useState<SellUnit>(cur?.sawPay?.unit || 'metr');
  const [payRate, setPayRate] = useState<number | null>(cur?.sawPay?.rate ?? null);
  const [busy, run] = useBusy();
  const cu = custom.find((u) => u.label === ulabel);
  const gp = { kind: pk, gunit, ulabel: gunit === 'boshqa' ? ulabel : undefined, udec: gunit === 'boshqa' ? cu?.dec ?? 0 : undefined } as const;
  const uLabel = unitOf(gp), dec = decOf(gp);
  const auto = `${kind} ${t || 0}×${w || 0}×${l || 0}`;
  const finalName = isG ? name.trim() : (name.trim() || auto);
  const pv = isG ? 0 : (t || 0) * (w || 0) * (l || 0);
  const dupName = db.value.products.some((p) => p.id !== id && !p.del && p.name === finalName);
  const err = isG
    ? (finalName.length < 2 ? 'Tovar nomini kiriting' : gunit === 'boshqa' && !ulabel ? 'O‘lchov birligini tanlang yoki qo‘shing' : price === null || price < 0 ? 'Sotuv narxini kiriting' : dupName ? 'Bu nomli mahsulot bor' : '')
    : (!t || !w || !l ? 'O‘lchamlarni kiriting (mm)' : t > 1000 || w > 1000 || l > 20000 ? 'O‘lcham juda katta' : price === null || price < 0 ? 'Narxni kiriting' : dupName ? 'Bu nomli mahsulot bor' : '');
  const addUnit = async () => {
    const lb = (newU?.label || '').trim().toLowerCase();
    if (lb.length < 1 || lb.length > 20) { toast('Birlik nomini yozing (masalan: bog‘, pochka)', true); return; }
    if (GOODS_UNITS.some((u) => u.label === lb)) { setGunit(GOODS_UNITS.find((u) => u.label === lb)!.id); setNewU(null); return; }
    if (!custom.some((u) => u.label === lb)) await update('settings', 'main', { customUnits: [...custom, { label: lb, dec: newU!.dec }] });
    setGunit('boshqa'); setUlabel(lb); setNewU(null); setMin(null);
  };
  const addCat = async (c: string) => { const v = c.trim(); if (!v) return; if (!cats.includes(v)) await update('settings', 'main', { categories: [...cats, v] }); setCat(v); };
  const save = () => run(async () => {
    if (err) throw new Error(err);
    const common = { name: finalName, cat: cat || '', min: min && min > 0 ? min : 0, gram: isG && (gunit === 'kg' || gunit === 'tonna') ? 0 : (gram || 0), price: price!, cur: pc, active: true };
    const data = isG
      ? { ...common, kind: 'goods' as const, gunit, ulabel: gunit === 'boshqa' ? ulabel : '', udec: gunit === 'boshqa' ? cu?.dec ?? 0 : 0, spec: spec.trim(), unit: 'q' as SellUnit, cost: cost ?? 0, t: 0, w: 0, l: 0, species: '', sawPay: null }
      : { ...common, kind: 'wood' as const, t: t!, w: w!, l: l!, species, unit, sawPay: payRate && payRate > 0 ? { unit: payUnit, rate: payRate } : null };
    let pid = id || '';
    if (id) await update('products', id, data); else pid = (await put('products', data)).id;
    toast('Mahsulot saqlandi'); closeDialog();
    onSaved?.(pid);
  });
  return (
    <Sheet title={id ? 'Mahsulotni tahrirlash' : isG ? 'Yangi tovar' : 'Yangi mahsulot'} onClose={onCancel || closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} onCancel={onCancel} />}>
      {!id && <Seg value={pk} onChange={pickKind} label="Turi" options={[['wood', 'Yog‘och mahsuloti (arradan)'], ['goods', 'Qurilish mollari (tovar)']]} />}
      <Field label="Kategoriya"><Picker value={cat} onChange={setCat} items={cats.map((c) => ({ id: c, name: c }))} placeholder="Kategoriyani tanlang" addLabel="Yangi kategoriya" onAdd={isBoss(role.value) ? addCat : undefined} /></Field>
      {isG ? (
        <>
          <Field label="Nomi"><input class="inp" value={name} placeholder="Masalan: Sement M400, 50 kg" onInput={(e) => setName((e.target as HTMLInputElement).value)} /></Field>
          <Field label="Belgisi (ixtiyoriy)" hint="Marka yoki o‘lcham: sotuvda nom yonida chiqadi"><input class="inp" value={spec} maxLength={40} placeholder="Masalan: 50 kg, M400, 1,5×2,5 m" onInput={(e) => setSpec((e.target as HTMLInputElement).value)} /></Field>
          <Field label="O‘lchov birligi" hint="Sotuv, kirim va qoldiq shu birlikda yuritiladi. Ro‘yxatda yo‘q bo‘lsa “+ Yangi birlik”">
            <Select value={gunit === 'boshqa' ? 'c:' + ulabel : gunit} onChange={(v) => { if (v === '+') { setNewU({ label: '', dec: 0 }); return; } if (v.startsWith('c:')) { setGunit('boshqa'); setUlabel(v.slice(2)); } else setGunit(v as GoodsUnit); setMin(null); }}
              options={[...GOODS_UNITS.map((u) => [u.id, u.label] as [string, string]), ...custom.map((u) => ['c:' + u.label, u.label + ' (qo‘lda)'] as [string, string]), ...(isBoss(role.value) ? [['+', '+ Yangi birlik'] as [string, string]] : [])]} />
          </Field>
          {newU && (
            <div class="panel tint stack" style="gap:8px">
              <b>Yangi o‘lchov birligi</b>
              <div class="grid2">
                <Field label="Nomi"><input class="inp" value={newU.label} maxLength={20} placeholder="bog‘, pochka, to‘p…" autoFocus onInput={(e) => setNewU({ ...newU, label: (e.target as HTMLInputElement).value })} /></Field>
                <Field label="Miqdori"><Seg value={String(newU.dec)} onChange={(v) => setNewU({ ...newU, dec: Number(v) })} options={[['0', 'Butun (3)'], ['2', 'Kasr (2,5)']]} /></Field>
              </div>
              <div class="row" style="gap:6px"><button type="button" class="btn pri sm" onClick={addUnit}>Birlikni qo‘shish</button><button type="button" class="btn sm ghost" onClick={() => setNewU(null)}>Bekor</button></div>
              <span class="small muted">Bir marta qo‘shiladi, keyin hamma tovarda ro‘yxatdan tanlanadi.</span>
            </div>
          )}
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
        {!(isG && (gunit === 'kg' || gunit === 'tonna')) && <Field label={`1 ${isG ? uLabel : 'dona'} og‘irligi`} hint="Ixtiyoriy, qo‘lda: sotuvda jami og‘irlik chiqadi"><NumInput value={gram} onValue={setGram} scale={3} maxDec={3} unit="kg" /></Field>}
        <Field label="Kam qolish chegarasi" hint="Qoldiq shundan kam bo‘lsa ogohlantiradi"><NumInput value={min} onValue={setMin} scale={isG ? 3 : 0} maxDec={isG ? dec : 0} unit={isG ? uLabel : 'dona'} /></Field>
      </div>
      {err && <div class="small muted" role="status">Saqlash uchun: {err.charAt(0).toLowerCase() + err.slice(1)}</div>}
      {!isG && (
        <div class="panel stack" style="gap:8px">
          <b>Arrachi haqi{payUnit === 'metr' ? ', 1 metr uchun' : ''}</b>
          <span class="small muted">Arrachi shu mahsulotni kiritganda ish haqi o‘zi hisoblanadi: chiqqan metr × narx. Bir partiyada bir necha arrachi bo‘lsa, teng bo‘linadi.</span>
          <div class="grid2">
            <Field label="Nima uchun"><Seg value={payUnit} onChange={setPayUnit} options={[['metr', '1 metr'], ['dona', '1 dona'], ['m3', '1 m³']]} /></Field>
            <Field label={`Arrachi haqi, 1 ${payUnit === 'm3' ? 'm³' : payUnit}`}><MoneyInput value={payRate} onValue={setPayRate} cur="UZS" placeholder="0" /></Field>
          </div>
          {payRate ? <span class="small">Masalan: 10 dona ({fmtLen(10 * (l || 0))}) = <b>{fmtUZS(outputPay({ dona: 10, vol: 10 * pv }, { l: l || 0, sawPay: { unit: payUnit, rate: payRate } }))}</b></span> : <span class="small muted">Bo‘sh qolsa, bu mahsulot uchun arrachiga haq hisoblanmaydi.</span>}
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
  const rateLabel = pay === 'kunbay' ? '1 kunlik haqi' : pay === 'oylik' ? 'Oylik maosh' : basis === 'dona' ? '1 dona tayyor mahsulot uchun' : basis === 'log_dona' ? `1 dona arralangan ${raw()} uchun` : basis === 'm3_out' ? '1 m³ tayyor mahsulot uchun' : `1 m³ arralangan ${raw()} uchun`;
  return (
    <Sheet title={id ? 'Hodimni tahrirlash' : 'Yangi hodim'} onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} />}>
      <Field label="Ismi"><input class="inp" value={name} autoFocus onInput={(e) => setName((e.target as HTMLInputElement).value)} /></Field>
      <div class="grid2"><Field label="Telefon"><input class="inp" type="tel" value={phone} onInput={(e) => setPhone((e.target as HTMLInputElement).value)} /></Field><Field label="Lavozimi"><Select value={position} onChange={setPosition} options={['Arrachi', 'Yordamchi', 'Omborchi', 'Sotuvchi', 'Haydovchi', 'Qorovul', 'Boshqa'].map((x) => [x, x])} /></Field></div>
      <Field label="Ish haqi turi"><Seg value={pay} onChange={setPay} options={[['kunbay', 'Kunbay'], ['ishbay', 'Ishbay'], ['oylik', 'Oylik']]} /></Field>
      {pay === 'ishbay' && <Field label="Nima uchun to‘lanadi" hint={basis === 'log_dona' ? `Har arralangan ${raw()} uchun (partiya yopilganda hisoblanadi)` : basis === 'dona' ? 'Har chiqqan mahsulot (taxta, reka…) uchun' : basis === 'product' ? 'Har mahsulotning o‘z narxi bilan' : undefined}><Seg value={basis} onChange={setBasis} options={[['product', 'Mahsulot turiga qarab'], ['log_dona', `Arralangan ${raw()}, dona`], ['dona', 'Tayyor mahsulot, dona'], ['m3_log', `Arralangan ${raw()}, m³`], ['m3_out', 'Tayyor mahsulot, m³']]} /></Field>}
      {byProduct ? <div class="alert info">Har mahsulotning arrachi haqi mahsulotning o‘zida yoziladi (Mahsulotlar bo‘limi). Arrachi tayyor mahsulot kiritishi bilan ish haqi o‘zi hisoblanadi.</div>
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
/** Hodim kartasidan ochilsa: ismi, roli (lavozimiga qarab) va hodim kartasi oldindan to‘ldiriladi */
function UserForm({ id, empId: emp0, name: name0, role: role0 }: { id?: string; empId?: string; name?: string; role?: Role }) {
  const cur = id ? db.value.users.find((u) => u.id === id) : null;
  const [name, setName] = useState(cur?.name || name0 || '');
  const [login, setLogin] = useState(cur?.login || '');
  const [pass, setPass] = useState('');
  const [r, setR] = useState<Role>(cur?.role || role0 || 'sotuvchi');
  const [empId, setEmpId] = useState(cur?.empId || emp0 || '');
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
      <Field label="Roli" hint={r === 'dasturchi' ? 'Dasturchi: hamma bo‘limni ko‘radi va dasturni istalgan payt qayta ishga tushira oladi (egasi — faqat 1 marta). Faqat ishonchli dasturchiga bering.' : undefined}><Select value={r} onChange={(v) => setR(v as Role)} options={(Object.keys(ROLE_LABEL) as Role[]).filter((x) => x !== 'egasi' || cur?.role === 'egasi').map((x) => [x, ROLE_LABEL[x]])} /></Field>
      <div class="small muted">{r === 'menejer' ? 'Hamma bo‘lim, foydalanuvchilar va brenddan tashqari.' : r === 'sotuvchi' ? 'Sotuv, qaytarish, mijozlar, nasiya, harajat. Foyda, tannarx va hisobotlar ko‘rinmaydi. Narxni faqat tushira oladi, tannarxdan pastga emas.' : r === 'omborchi' ? 'Yuk qabul, arra sexi, ombor, ta’minotchilar, davomat.' : r === 'arrachi' ? 'Faqat arra sexi: kelgan yukdan qaysi o‘lchamdan nechta olganini belgilaydi, tayyor mahsulot, o‘z ish haqi. Foyda va hisobotlar ko‘rinmaydi.' : 'Hamma narsa.'}</div>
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
    { icon: 'plank', label: 'Arraladim', on: () => openDialog('cut'), show: can(r, 'batches') && can(r, 'outputs') },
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


/* ---------- Kesish standarti: 1 dona yog‘och → nechta mahsulot ---------- */
type StdDraft = { l: number | null; w: number | null; t: number | null; species: string; outs: { key: string; productId: string; n: number }[]; name: string; note: string };
type StdPrefill = { l: number; w: number; t: number; species: string };
/** ret — boshqa oynadan (arraga berish) ochilganda: saqlansa standart id si bilan, bekor qilinsa bo‘sh qaytadi */
function StandardForm({ id, then, draft, prefill, ret }: { id?: string; then?: 'cut'; draft?: StdDraft; prefill?: StdPrefill; ret?: (sid?: string) => void }) {
  const cur = id ? db.value.standards.find((x) => x.id === id) : null;
  const pm = maps.value.products;
  const woods = activeProducts.value.filter((p) => !isGoods(p) && productPiece(p) > 0);
  // Qabul qilingan yuklardagi o‘lchamlar (omborda qolgani bor): tanlansa uzunlik, eni, qalinligi va turi o‘zi yoziladi
  const sizes: { key: string; l: number; w: number; t: number; species: string; label: string }[] = [];
  for (const x of [...loadStats(db.value).values()].sort((a, b) => b.load.at - a.load.at)) {
    if (x.load.method !== 'size') continue;
    for (const r of x.restRows) {
      if (r.n <= 0 || !r.l || !r.w || !r.t) continue;
      const key = `${x.load.species}|${r.l}|${r.w}|${r.t}`;
      const ex = sizes.find((z) => z.key === key);
      if (ex) continue;
      sizes.push({ key, l: r.l, w: r.w, t: r.t, species: x.load.species || '', label: `${x.load.species ? x.load.species + ', ' : ''}${rowText(x.load, r)} · qoldi ${r.n} dona · ${[x.load.truck, fmtRel(x.load.at)].filter(Boolean).join(', ')}` });
    }
  }
  const [f, setF] = useState<StdDraft>(draft || {
    l: prefill?.l || cur?.l || 6000, w: prefill?.w || cur?.w || null, t: prefill?.t || cur?.t || null, species: prefill?.species ?? (cur?.species || ''),
    outs: cur ? cur.outs.map((o) => ({ key: uid(), ...o })) : [{ key: uid(), productId: woods[0]?.id || '', n: 1 }],
    name: cur?.name || '', note: cur?.note || ''
  });
  const [busy, run] = useBusy();
  const set = (patch: Partial<StdDraft>) => setF({ ...f, ...patch });
  const setOut = (key: string, patch: Partial<StdDraft['outs'][0]>) => set({ outs: f.outs.map((o) => (o.key === key ? { ...o, ...patch } : o)) });
  const outs = f.outs.filter((o) => o.productId && o.n > 0).map(({ productId, n }) => ({ productId, n }));
  const s0 = { l: f.l || 0, w: f.w || 0, t: f.t || 0, species: f.species, outs };
  const inV = stdPiece(s0), outV = stdOutVol(s0, pm), pay = stdPay(s0, pm);
  const auto = stdAutoName(s0, pm);
  const partial = [f.l, f.w, f.t].some((x) => x) && ![f.l, f.w, f.t].every((x) => x);
  const dupP = new Set(outs.map((o) => o.productId)).size !== outs.length;
  const err = !outs.length ? 'Kamida bitta mahsulot va sonini kiriting' : dupP ? 'Bir mahsulot ikki marta tanlangan' : partial ? 'Yog‘och o‘lchamini to‘liq kiriting (uzunlik, eni, qalinligi) yoki hammasini bo‘sh qoldiring'
    : inV && outV > inV ? `Chiqadigan mahsulot (${fmtVol(outV, 4)}) 1 dona yog‘ochdan (${fmtVol(inV, 4)}) katta: sonini tekshiring`
    : live(db.value.standards).some((x) => x.id !== id && x.name === (f.name.trim() || auto)) ? 'Bu nomli standart bor' : '';
  const save = () => run(async () => {
    if (err) throw new Error(err);
    const data = { name: f.name.trim() || auto, l: f.l || 0, w: f.w || 0, t: f.t || 0, species: f.species, outs, note: f.note.trim(), active: true };
    let sid = id || '';
    if (id) await update('standards', id, data); else sid = (await put('standards', data)).id;
    await logEvent('standart', `Kesish standarti: ${data.name}`);
    toast('Standart saqlandi');
    if (ret) ret(sid); else if (then === 'cut') openDialog('cut', { stdId: sid }); else closeDialog();
  });
  const newProduct = (key: string) => openDialog('product', { onSaved: (pid: string) => openDialog('standard', { id, then, ret, draft: { ...f, outs: f.outs.map((o) => (o.key === key ? { ...o, productId: pid } : o)) } }), onCancel: () => openDialog('standard', { id, then, ret, draft: f }) });
  const cancel = ret ? () => ret() : closeDialog;
  const curSize = sizes.find((z) => z.l === f.l && z.w === f.w && z.t === f.t && (!f.species || z.species === f.species))?.key || '';
  return (
    <Sheet title={id ? 'Standartni tahrirlash' : 'Yangi kesish standarti'} onClose={cancel} footer={<Foot onSave={save} busy={busy} disabled={!!err} onCancel={cancel} label={then === 'cut' || ret ? 'Saqlash va davom etish' : 'Saqlash'} />}>
      <p class="small muted" style="margin:0">Bir marta yozing: <b>1 dona kirgan yog‘och nechta mahsulotga bo‘linadi</b>. Keyin “Arraladim” oynasida ro‘yxatdan tanlanadi — siz faqat necha dona arralanganini kiritasiz.</p>
      <div class="io io-in stack" style="gap:8px">
        <b><Icon name="tree" size={16} /> 1. Kiradigan yog‘och (1 dona)</b>
        {sizes.length > 0 && <Field label="Qabul qilingan yukdan tanlash" hint="Tanlansa o‘lchami va turi o‘zi yoziladi. Boshqa o‘lcham bo‘lsa pastda qo‘lda yozing."><Select value={curSize} onChange={(v) => { const z = sizes.find((x) => x.key === v); if (z) set({ l: z.l, w: z.w, t: z.t, species: z.species }); }} placeholder="Yukdagi o‘lchamni tanlang" required options={sizes.map((z) => [z.key, z.label])} /></Field>}
        <div class="grid3">
          <Field label="Uzunligi"><NumInput value={f.l} onValue={(v) => set({ l: v })} scale={3} unit="m" maxDec={2} /></Field>
          <Field label="Eni"><NumInput value={f.w} onValue={(v) => set({ w: v })} scale={1} unit="sm" maxDec={1} placeholder="15" /></Field>
          <Field label="Qalinligi"><NumInput value={f.t} onValue={(v) => set({ t: v })} scale={1} unit="sm" maxDec={1} placeholder="15" /></Field>
        </div>
        <Field label="Yog‘och turi"><Select value={f.species} onChange={(v) => set({ species: v })} placeholder="Har qanday" options={(settings.value.species || []).map((x) => [x, x])} /></Field>
        {inV > 0 && <span class="small muted">1 dona hajmi: <b>{fmtVol(inV, 4)}</b>. Yukdagi shu o‘lchamli yog‘och o‘zi tanlanadi.</span>}
      </div>
      <div class="io io-out stack" style="gap:8px">
        <b><Icon name="plank" size={16} /> 2. Undan chiqadi</b>
        {!woods.length && <div class="alert warn">Yog‘och mahsuloti yo‘q. “+ Yangi mahsulot” bilan qo‘shing.</div>}
        {f.outs.map((o) => {
          const p = pm.get(o.productId);
          return (
            <div key={o.key} class="stack" style="gap:6px;padding-bottom:8px;border-bottom:1px solid var(--line-2)">
              <div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:end">
                <Field label="Mahsulot"><Select required value={o.productId} onChange={(v) => (v === '+' ? newProduct(o.key) : setOut(o.key, { productId: v }))} placeholder="Tanlang" options={[...woods.map((x) => [x.id, x.name] as [string, string]), ...(isBoss(role.value) ? [['+', '+ Yangi mahsulot'] as [string, string]] : [])]} /></Field>
                {f.outs.length > 1 && <button type="button" class="icon-btn" aria-label="Qatorni o‘chirish" onClick={() => set({ outs: f.outs.filter((x) => x.key !== o.key) })}><Icon name="trash" size={18} /></button>}
              </div>
              <div class="grid2"><Field label="1 dona yog‘ochdan, dona"><Stepper value={o.n} min={0} onValue={(v) => setOut(o.key, { n: v })} /></Field>
                <div class="small muted" style="align-self:center">{p ? <>= {fmtLen(o.n * p.l)}, {fmtVol(o.n * productPiece(p), 4)}{p.sawPay?.rate ? <><br />arrachiga {fmtUZS(outputPay({ dona: o.n, vol: o.n * productPiece(p) }, p))}</> : null}</> : ''}</div></div>
            </div>
          );
        })}
        <button type="button" class="btn sm" onClick={() => set({ outs: [...f.outs, { key: uid(), productId: '', n: 1 }] })}><Icon name="plus" size={16} />Yana mahsulot</button>
      </div>
      {outs.length > 0 && (
        <div class="panel tint stack" style="gap:2px">
          <Kv k="1 dona yog‘ochdan" v={outs.map((o) => `${o.n} dona ${pm.get(o.productId)?.name || ''}`).join(', ')} />
          {inV > 0 && <Kv k="Chiqim" v={`${fmtVol(outV, 4)} (${pct(outV, inV)}%), otxod ${fmtVol(Math.max(0, inV - outV), 4)}`} />}
          <Kv k="Arrachi haqi, 1 dona yog‘och" v={pay ? fmtUZS(pay) : 'mahsulotlarga belgilanmagan'} />
        </div>
      )}
      <Field label="Standart nomi" hint={`Bo‘sh qoldirilsa: ${auto}`}><input class="inp" value={f.name} placeholder={auto} onInput={(e) => set({ name: (e.target as HTMLInputElement).value })} /></Field>
      <Field label="Izoh"><input class="inp" value={f.note} onInput={(e) => set({ note: (e.target as HTMLInputElement).value })} /></Field>
      {err && outs.length > 0 && <div class="alert">{err}</div>}
    </Sheet>
  );
}

/* ---------- Arraladim: standart bo‘yicha bir qadamda (arraga berish + tayyor mahsulot) ---------- */
function CutForm({ stdId }: { stdId?: string }) {
  const me = session.value!;
  const pm = maps.value.products;
  const stds = live(db.value.standards).filter((x) => x.active);
  const st = loadStats(db.value);
  const loads = [...st.values()].filter((x) => x.restVol > 0 && x.restCount > 0).sort((a, b) => b.load.at - a.load.at);
  const machines = activeMachines.value.filter((m) => !me.machineIds?.length || me.machineIds.includes(m.id));
  const emps = activeEmployees.value;
  const [sid, setSid] = useState(stdId || stds[0]?.id || '');
  const std = stds.find((x) => x.id === sid);
  // Manba: standart o‘lchamiga mos qatori bor yukni o‘zi tanlaydi
  const srcFor = (s?: typeof std): string => {
    for (const x of loads) for (const r of hasRows(x.load) ? x.restRows : []) if (s && r.n > 0 && x.load.method === 'size' && stdFits(s, r)) return `${x.load.id}|${r.d}`;
    const x = loads[0]; if (!x) return '';
    return hasRows(x.load) ? `${x.load.id}|${x.restRows.find((r) => r.n > 0)?.d ?? ''}` : `${x.load.id}|`;
  };
  const [src, setSrc] = useState(srcFor(std));
  const [loadId, dStr] = src.split('|');
  const s = st.get(loadId);
  const row = s && hasRows(s.load) ? s.restRows.find((r) => String(r.d) === dStr) : undefined;
  const [count, setCount] = useState(1);
  const [fact, setFact] = useState<Record<string, number>>({});
  const [machineId, setMachineId] = useState(machines[0]?.id || '');
  const [workers, setWorkers] = useState<string[]>(me.empId ? [me.empId] : []);
  const [at, setAt] = useState(Date.now());
  const [busy, run] = useBusy();
  const avg = s && s.load.count ? Math.round(s.load.vol / s.load.count) : 0;
  const piece = row && s ? rowPiece(s.load, row) : avg;
  const inVol = piece * count;
  const max = row ? row.n : s?.restCount || 0;
  const lines = (std?.outs || []).map((o) => { const p = pm.get(o.productId); const plan = o.n * count; const dona = fact[o.productId] ?? plan; return { o, p, plan, dona, vol: p ? dona * productPiece(p) : 0 }; });
  const outVol = lines.reduce((a, x) => a + x.vol, 0);
  const pay = lines.reduce((a, x) => a + (x.p ? outputPay({ dona: x.dona, vol: x.vol }, x.p) : 0), 0);
  const selfIn = role.value === 'arrachi' && !!me.empId;
  const ws = selfIn && !workers.includes(me.empId!) ? [me.empId!, ...workers] : workers;
  const err = !std ? 'Standartni tanlang' : !s ? 'Yog‘ochni tanlang' : hasRows(s.load) && !row ? 'O‘lchamni tanlang' : count <= 0 ? 'Necha dona arralanganini kiriting' : count > max ? `Omborda ${max} dona qolgan`
    : inVol > s.restVol ? `Omborda ${fmtVol(s.restVol)} qolgan` : !machineId ? 'Stanokni tanlang' : !ws.length ? 'Arrachini tanlang' : !lines.some((x) => x.dona > 0) ? 'Chiqqan mahsulot sonini kiriting'
    : outVol > inVol ? `Mahsulot (${fmtVol(outVol, 3)}) yog‘ochdan (${fmtVol(inVol, 3)}) ko‘p chiqdi: sonlarni tekshiring` : '';
  const mismatch = !!(std && row && s?.load.method === 'size' && std.l && !stdFits(std, row));
  const save = () => run(async () => {
    if (err) throw new Error(err);
    const b = await put('batches', { at, loadId, machineId, workers: ws, rows: row ? [{ ...row, n: count, vol: inVol }] : [], count, vol: inVol, status: 'done', doneAt: at, stdId: sid });
    for (const x of lines) if (x.dona > 0) await put('outputs', { at, batchId: b.id, machineId, productId: x.o.productId, dona: x.dona, vol: x.vol, workers: ws });
    toast(`Saqlandi: ${count} dona yog‘och → ${lines.filter((x) => x.dona > 0).map((x) => `${fmtInt(x.dona)} ${(x.p?.name || '').split(' ')[0]}`).join(', ')}${pay ? `. Ish haqi: ${fmtUZS(pay)}` : ''}`);
    closeDialog();
  });
  if (!stds.length) return (
    <Sheet title="Arraladim" onClose={closeDialog}>
      <div class="empty"><Icon name="ruler" size={34} /><b>Kesish standarti yo‘q</b><span>Avval bir marta yozing: 1 dona yog‘och nechta mahsulotga bo‘linadi. Keyin shu yerda tanlanadi.</span>{can(role.value, 'standards') && <button class="btn pri" onClick={() => openDialog('standard', { then: 'cut' })}>Standart yozish</button>}</div>
    </Sheet>
  );
  if (!loads.length) return <Sheet title="Arraladim" onClose={closeDialog}><div class="empty"><b>Omborda {raw()} yo‘q</b><span>Avval yuk qabul qiling.</span>{can(role.value, 'loads') && <button class="btn pri" onClick={() => { closeDialog(); go('loads/new'); }}>Yuk qabul qilish</button>}</div></Sheet>;
  const opts: [string, string][] = [];
  for (const x of loads) {
    const sup = maps.value.suppliers.get(x.load.supplierId)?.name || '';
    if (hasRows(x.load)) for (const r of x.restRows) { if (r.n > 0) opts.push([`${x.load.id}|${r.d}`, `${x.load.species}, ${rowText(x.load, r)} · qoldi ${r.n} ta · ${sup}${std && x.load.method === 'size' && stdFits(std, r) ? ' ✓' : ''}`]); }
    else opts.push([`${x.load.id}|`, `${rawLabel(x.load)} · qoldi ${x.restCount} ta · ${sup}`]);
  }
  return (
    <Sheet title="Arraladim" onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} label="Saqlash" />}>
      <div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:end">
        <Field label="Kesish standarti"><Select value={sid} onChange={(v) => { setSid(v); setFact({}); setSrc(srcFor(stds.find((x) => x.id === v))); }} options={stds.map((x) => [x.id, x.name])} /></Field>
        {can(role.value, 'standards') && <button type="button" class="btn" style="height:50px" onClick={() => openDialog('standard', { then: 'cut' })}><Icon name="plus" size={16} />Yangi</button>}
      </div>
      {std && <div class="small muted">1 dona yog‘och ({stdInText(std)}) → {std.outs.map((o) => `${o.n} dona ${pm.get(o.productId)?.name || ''}`).join(', ')}</div>}
      <Field label="Qaysi yog‘ochdan"><Select value={src} onChange={(v) => { setSrc(v); setCount(1); setFact({}); }} options={opts} /></Field>
      {mismatch && <div class="alert warn">Tanlangan yog‘och o‘lchami standartdagidan ({stdInText(std!)}) boshqa. Kerak bo‘lsa baribir saqlash mumkin.</div>}
      <Field label="Necha dona yog‘och arralandi" hint={max ? `Omborda ${max} dona` : undefined}><Stepper value={count} min={1} onValue={(v) => { setCount(v); setFact({}); }} /></Field>
      <div class="io io-out stack" style="gap:6px">
        <span class="small muted">Chiqdi: reja standart bo‘yicha, haqiqatda chiqqanini o‘zgartiring</span>
        {lines.map((x) => (
          <div key={x.o.productId} style="display:grid;grid-template-columns:minmax(0,1fr) 170px;gap:8px;align-items:center">
            <span><b>{x.p?.name || '—'}</b><br /><span class="small muted">reja {fmtInt(x.plan)} dona{x.dona !== x.plan ? <span class={x.dona < x.plan ? 'debt' : ''}> · farq {x.dona - x.plan > 0 ? '+' : ''}{fmtInt(x.dona - x.plan)}</span> : null}</span></span>
            <Stepper value={x.dona} onValue={(v) => setFact({ ...fact, [x.o.productId]: v })} />
          </div>
        ))}
      </div>
      <Field label="Stanok"><Seg value={machineId} onChange={setMachineId} options={machines.map((m) => [m.id, m.name])} /></Field>
      <Field label="Arrachilar" hint="Ish haqi tanlanganlar o‘rtasida teng bo‘linadi">
        <div class="row" style="gap:6px">{emps.map((e) => { const on = workers.includes(e.id); return <button type="button" key={e.id} class={'chip ' + (on ? 'saw' : 'neutral')} style="height:38px;padding:0 14px;cursor:pointer;border:0" aria-pressed={on} onClick={() => setWorkers(on ? workers.filter((w) => w !== e.id) : [...workers, e.id])}>{on && <Icon name="check" size={14} />}{e.name}</button>; })}</div>
      </Field>
      <When value={at} onChange={setAt} />
      <div class="panel tint stack" style="gap:2px">
        <Kv k="Kirdi" v={`${fmtInt(count)} dona yog‘och, ${fmtVol(inVol, 3)}`} />
        <Kv k="Chiqdi" v={`${fmtVol(outVol, 3)}${inVol ? ` (${pct(outVol, inVol)}%)` : ''}`} />
        <Kv k="Otxod va qipiq" v={fmtVol(Math.max(0, inVol - outVol), 3)} />
        <Kv k="Arrachi haqi" v={pay ? (ws.length > 1 ? `${fmtUZS(pay)} ÷ ${ws.length} = ${fmtUZS(Math.round(pay / ws.length))}` : fmtUZS(pay)) : 'belgilanmagan'} />
      </div>
      {err && <div class="alert">{err}</div>}
    </Sheet>
  );
}

/* ---------- Partiyalar narxi: tannarxi har xil partiyalar sotuvda alohida narxda ---------- */
function LotPriceForm({ productId }: { productId: string }) {
  const p = maps.value.products.get(productId);
  const ls = lotState(db.value);
  const lots = liveLots(ls, productId);
  const [prices, setPrices] = useState<Record<string, number | null>>(() => Object.fromEntries(lots.map((l, i) => [l.id, p ? lotPrice(p, l, i === lots.length - 1) : null])));
  const [busy, run] = useBusy();
  if (!p) return null;
  const goods = isGoods(p);
  const err = lots.some((l) => prices[l.id] === null || (prices[l.id] as number) < 0) ? 'Har partiyaga narx yozing' : '';
  const save = () => run(async () => {
    if (err) throw new Error(err);
    const newest = lots[lots.length - 1];
    const lp: Record<string, number> = {};
    for (const l of lots.slice(0, -1)) lp[l.id] = prices[l.id]!;
    await update('products', productId, { price: newest ? prices[newest.id]! : p.price, lotPrice: lp });
    await logEvent('narx', `${p.name}: partiyalar narxi belgilandi (${lots.map((l) => `${l.no}-partiya ${fmtAmt(p.cur, prices[l.id]!)}`).join(', ')})`);
    toast('Narxlar saqlandi'); closeDialog();
  });
  return (
    <Sheet title={`${p.name}: partiyalar`} onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} />}>
      <p class="small muted" style="margin:0">Tannarxi har xil partiyalar omborda <b>alohida</b> turibdi. Har biriga sotuv narxini belgilang: sotuvda alohida qator bo‘lib chiqadi. Eski partiya tugagach, faqat yangisi qoladi.</p>
      {lots.map((l, i) => (
        <div key={l.id} class="panel stack" style="gap:6px">
          <div class="row between"><b><Icon name="layers" size={16} /> {l.no}-partiya{i === lots.length - 1 && lots.length > 1 ? ' (yangi)' : i === 0 && lots.length > 1 ? ' (eski)' : ''}</b><span class="small muted">{fmtRel(l.at)}</span></div>
          <Kv k="Qoldiq" v={fmtQ(p, l.qty)} />
          <Kv k={`Tannarx, 1 ${unitOf(p)}`} v={fmtUZS(lotUnitCost(l, goods))} />
          <Field label={`Sotuv narxi, 1 ${goods ? unitOf(p) : p.unit === 'm3' ? 'm³' : p.unit}`}><MoneyInput value={prices[l.id]} onValue={(v) => setPrices({ ...prices, [l.id]: v })} cur={p.cur} /></Field>
        </div>
      ))}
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
    case 'user': return <UserForm key={key} {...p} />;
    case 'attendance': return <AttendanceForm key={key} />;
    case 'password': return <PasswordForm key={key} />;
    case 'quick': return <Quick key={key} />;
    case 'standard': return <StandardForm key={key} {...p} />;
    case 'cut': return <CutForm key={key} {...p} />;
    case 'lotPrice': return <LotPriceForm key={key} {...p} />;
    default: return null;
  }
}
