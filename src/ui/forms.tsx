/* Kichik kiritish oynalari: kurs, arraga berish, tayyor mahsulot, to‘lovlar, harajat, ma'lumotnomalar */
import { useMemo, useState } from 'preact/hooks';
import { dialog, closeDialog, openDialog } from './dialog';
import { Sheet, Field, NumInput, MoneyInput, Seg, Select, Stepper, Picker, toast, Kv } from './kit';
import { Icon } from './icons';
import { db, put, update } from '../data/store';
import { session, role, logEvent, createUser, changeOwnPassword, isServer, setLocalPassword } from '../data/auth';
import { can, isBoss } from '../data/perm';
import { settings, rate, maps, activeProducts, activeMachines, activeEmployees, fmtBal } from './hooks';
import { loadStats, batchStats, productStock, clientBalances, supplierBalances, live, productPiece } from '../domain/calc';
import { convert, fmtAmt, fmtDona, fmtInt, fmtLen, fmtRate, fmtVol, fmtScaled, M3, mulDivRound, type Cur } from '../lib/num';
import { fmtDateTime, fmtRel, toLocalInput, fromLocalInput, dayKey, toDateInput, fromDateInput, fmtLong } from '../lib/dates';
import { gostVolume } from '../lib/gost';
import { PAY_LABEL, ROLE_LABEL, type PayMethod, type Role, type SalaryKind, type PayType, type PieceBasis, type SellUnit, type LoadRow } from '../data/types';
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
function BatchForm() {
  const me = session.value!;
  const st = loadStats(db.value);
  const loads = [...st.values()].filter((s) => s.restVol > 0 && s.restCount > 0).sort((a, b) => b.load.at - a.load.at);
  const machines = activeMachines.value.filter((m) => !me.machineIds?.length || me.machineIds.includes(m.id));
  const [loadId, setLoadId] = useState(loads[0]?.load.id || '');
  const [machineId, setMachineId] = useState(machines[0]?.id || '');
  const emps = activeEmployees.value;
  const [workers, setWorkers] = useState<string[]>(me.empId ? [me.empId] : []);
  const s = st.get(loadId);
  const [pick, setPick] = useState<Record<number, number>>({});
  const [count, setCount] = useState(1);
  const [manVol, setManVol] = useState<number | null>(null);
  const [at, setAt] = useState(Date.now());
  const [busy, run] = useBusy();
  const gost = s?.load.method === 'gost';
  const rows: LoadRow[] = gost && s ? s.restRows.filter((r) => (pick[r.d] || 0) > 0).map((r) => ({ d: r.d, n: pick[r.d], vol: (gostVolume(r.d, s.load.len) || Math.round(r.vol / r.n)) * pick[r.d] })) : [];
  const n = gost ? rows.reduce((a, r) => a + r.n, 0) : count;
  const avg = s && s.load.count ? Math.round(s.load.vol / s.load.count) : 0;
  const vol = gost ? rows.reduce((a, r) => a + r.vol, 0) : (manVol ?? avg * count);
  const err = !s ? 'Yuk tanlang' : !machineId ? 'Stanok tanlang' : n <= 0 ? 'G‘o‘la sonini kiriting' : n > s.restCount ? `Omborda ${s.restCount} ta g‘o‘la qolgan` : vol <= 0 ? 'Hajm noto‘g‘ri' : vol > s.restVol ? `Omborda ${fmtVol(s.restVol)} qolgan` : !workers.length ? 'Arrachini tanlang' : '';
  const save = () => run(async () => {
    if (err) throw new Error(err);
    await put('batches', { at, loadId, machineId, workers, rows, count: n, vol, status: 'open' });
    toast(`Arraga berildi: ${n} g‘o‘la, ${fmtVol(vol)}`); closeDialog();
  });
  if (!loads.length) return <Sheet title="Arraga berish" onClose={closeDialog}><div class="empty"><b>Omborda g‘o‘la yo‘q</b><span>Avval yuk qabul qiling.</span>{can(role.value, 'loads') && <button class="btn pri" onClick={() => { closeDialog(); go('loads/new'); }}>Yuk qabul qilish</button>}</div></Sheet>;
  return (
    <Sheet title="G‘o‘lani arraga berish" onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} label="Arraga berish" />}>
      <Field label="Qaysi yukdan"><Select value={loadId} onChange={(v) => { setLoadId(v); setPick({}); setManVol(null); }} options={loads.map((x) => [x.load.id, `${fmtDateTime(x.load.at)}, ${maps.value.suppliers.get(x.load.supplierId)?.name || ''}: qoldi ${fmtVol(x.restVol)}, ${x.restCount} ta`])} /></Field>
      <Field label="Stanok"><Seg value={machineId} onChange={setMachineId} options={machines.map((m) => [m.id, m.name])} /></Field>
      <Field label="Arrachilar" hint="Ishbay haqi tanlanganlar o‘rtasida teng bo‘linadi">
        <div class="row" style="gap:6px">{emps.map((e) => { const on = workers.includes(e.id); return <button type="button" key={e.id} class={'chip ' + (on ? 'saw' : 'neutral')} style="height:38px;padding:0 14px;cursor:pointer;border:0" aria-pressed={on} onClick={() => setWorkers(on ? workers.filter((x) => x !== e.id) : [...workers, e.id])}>{on && <Icon name="check" size={14} />}{e.name}</button>; })}{!emps.length && <span class="muted small">Hodimlar bo‘limida arrachilarni qo‘shing</span>}</div>
      </Field>
      {s && gost && (
        <div class="stack" style="gap:6px">
          <div class="muted small">Diametr bo‘yicha nechta g‘o‘la beriladi ({fmtLen(s.load.len)} uzunlik)</div>
          {s.restRows.map((r) => (
            <div key={r.d} class="row" style="justify-content:space-between;gap:8px">
              <span style="min-width:120px"><b>{r.d} sm</b> <span class="muted small">qoldi {r.n} ta</span></span>
              <div style="width:170px"><Stepper value={pick[r.d] || 0} onValue={(v) => setPick({ ...pick, [r.d]: Math.min(v, r.n) })} /></div>
            </div>
          ))}
        </div>
      )}
      {s && !gost && (
        <div class="grid2">
          <Field label="G‘o‘la soni"><Stepper value={count} min={1} onValue={(v) => { setCount(v); setManVol(null); }} /></Field>
          <Field label="Hajm" hint={`O‘rtacha: ${fmtVol(avg, 3)} × ${count}`}><NumInput value={vol} onValue={setManVol} scale={9} maxDec={3} unit="m³" /></Field>
        </div>
      )}
      <When value={at} onChange={setAt} />
      <div class="panel tint row between"><span>{n} ta g‘o‘la</span><b class="big" style="font-size:28px">{fmtVol(vol)}</b></div>
      {err && n > 0 && <div class="alert">{err}</div>}
    </Sheet>
  );
}

/* ---------- Tayyor mahsulot kiritish ---------- */
function OutputForm({ batchId }: { batchId?: string }) {
  const me = session.value!;
  const bst = batchStats(db.value);
  const open = live(db.value.batches).filter((b) => b.status === 'open' && (!me.machineIds?.length || me.machineIds.includes(b.machineId))).sort((a, b) => b.at - a.at);
  const [bid, setBid] = useState(batchId || open[0]?.id || '');
  const prods = activeProducts.value;
  const [pid, setPid] = useState(prods[0]?.id || '');
  const [dona, setDona] = useState(0);
  const [close, setClose] = useState(false);
  const [at, setAt] = useState(Date.now());
  const [busy, run] = useBusy();
  const b = bst.get(bid);
  const p = maps.value.products.get(pid);
  const vol = p ? dona * productPiece(p) : 0;
  const after = b ? b.outVol + vol : 0;
  const err = !b ? 'Partiyani tanlang' : !p ? 'Mahsulotni tanlang' : dona <= 0 ? 'Dona sonini kiriting' : after > b.batch.vol ? `Chiqim g‘o‘la hajmidan (${fmtVol(b.batch.vol)}) oshib ketdi. Sonni tekshiring.` : '';
  const save = () => run(async () => {
    if (err) throw new Error(err);
    await put('outputs', { at, batchId: bid, machineId: b!.batch.machineId, productId: pid, dona, vol, workers: b!.batch.workers });
    if (close) await update('batches', bid, { status: 'done', doneAt: at });
    toast(`Kiritildi: ${p!.name}, ${dona} dona`);
    closeDialog();
  });
  if (!open.length) return <Sheet title="Tayyor mahsulot" onClose={closeDialog}><div class="empty"><b>Arrada partiya yo‘q</b><span>Avval g‘o‘lani arraga bering.</span><button class="btn pri" onClick={() => openDialog('batch')}>Arraga berish</button></div></Sheet>;
  if (!prods.length) return <Sheet title="Tayyor mahsulot" onClose={closeDialog}><div class="empty"><b>Mahsulotlar ro‘yxati bo‘sh</b><span>Sozlamalarda taxta, brus kabi mahsulotlarni o‘lchami bilan qo‘shing.</span>{isBoss(role.value) && <button class="btn pri" onClick={() => openDialog('product')}>Mahsulot qo‘shish</button>}</div></Sheet>;
  return (
    <Sheet title="Tayyor mahsulot kiritish" onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} label="Kiritish" />}>
      <Field label="Partiya (stanok)"><Select value={bid} onChange={setBid} options={open.map((x) => [x.id, `${maps.value.machines.get(x.machineId)?.name || 'Stanok'}: ${x.count} g‘o‘la, ${fmtVol(x.vol)}, ${fmtRel(x.at)}`])} /></Field>
      {b && <div class="small muted">Shu partiyadan chiqdi: {fmtVol(b.outVol)} ({b.outDona} dona). Chiqim {Math.round(b.yieldPct * 100)}%.</div>}
      <Field label="Mahsulot"><Select value={pid} onChange={setPid} options={prods.map((x) => [x.id, x.name])} /></Field>
      <Field label="Soni"><Stepper value={dona} onValue={setDona} /></Field>
      {p && <div class="panel tint stack" style="gap:2px"><Kv k="Hajm" v={fmtVol(vol, 3)} /><Kv k="Uzunlik" v={fmtLen(dona * p.l)} /><Kv k="1 dona" v={fmtVol(productPiece(p), 4)} /></div>}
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
      <Kv k="G‘o‘la" v={`${b.batch.count} ta, ${fmtVol(b.batch.vol)}`} />
      <Kv k="Tayyor mahsulot" v={`${fmtVol(b.outVol)}, ${b.outDona} dona`} />
      <Kv k="Otxod va qipiq" v={fmtVol(Math.max(0, b.batch.vol - b.outVol))} />
      <Kv k="Chiqim" v={`${Math.round(b.yieldPct * 1000) / 10}%`} />
      {b.outDona === 0 && <div class="alert warn">Bu partiyadan hali tayyor mahsulot kiritilmagan.</div>}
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
function ProductForm({ id }: { id?: string }) {
  const cur = id ? db.value.products.find((x) => x.id === id) : null;
  const [kind, setKind] = useState(cur ? cur.name.split(' ')[0] : 'Taxta');
  const [t, setT] = useState<number | null>(cur?.t ?? 25);
  const [w, setW] = useState<number | null>(cur?.w ?? 150);
  const [l, setL] = useState<number | null>(cur?.l ?? 6000);
  const [name, setName] = useState(cur?.name || '');
  const [species, setSpecies] = useState(cur?.species || settings.value.species?.[0] || '');
  const [unit, setUnit] = useState<SellUnit>(cur?.unit || 'm3');
  const [pc, setPc] = useState<Cur>(cur?.cur || 'UZS');
  const [price, setPrice] = useState<number | null>(cur?.price ?? null);
  const [busy, run] = useBusy();
  const auto = `${kind} ${t || 0}×${w || 0}×${l || 0}`;
  const finalName = (name.trim() || auto);
  const pv = (t || 0) * (w || 0) * (l || 0);
  const err = !t || !w || !l ? 'O‘lchamlarni kiriting (mm)' : t > 1000 || w > 1000 || l > 20000 ? 'O‘lcham juda katta' : price === null || price < 0 ? 'Narxni kiriting' : (db.value.products.some((p) => p.id !== id && !p.del && p.name === finalName) ? 'Bu nomli mahsulot bor' : '');
  const save = () => run(async () => {
    if (err) throw new Error(err);
    const data = { name: finalName, t: t!, w: w!, l: l!, species, unit, price: price!, cur: pc, active: true };
    if (id) await update('products', id, data); else await put('products', data);
    toast('Mahsulot saqlandi'); closeDialog();
  });
  return (
    <Sheet title={id ? 'Mahsulotni tahrirlash' : 'Yangi mahsulot'} onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} />}>
      <Field label="Turi"><Seg value={kind} onChange={setKind} options={KINDS.map((k) => [k, k])} /></Field>
      <div class="grid3"><Field label="Qalinligi"><NumInput value={t} onValue={setT} unit="mm" /></Field><Field label="Eni"><NumInput value={w} onValue={setW} unit="mm" /></Field><Field label="Uzunligi"><NumInput value={l} onValue={setL} unit="mm" /></Field></div>
      <Field label="Nomi" hint={`Bo‘sh qoldirilsa: ${auto}`}><input class="inp" value={name} placeholder={auto} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></Field>
      <Field label="Yog‘och turi"><Select value={species} onChange={setSpecies} options={(settings.value.species || []).map((s) => [s, s])} /></Field>
      {pv > 0 && <div class="panel tint stack" style="gap:2px"><Kv k="1 dona hajmi" v={fmtVol(pv, 4)} /><Kv k="1 m³ da" v={`${fmtScaled(mulDivRound(M3, 100, pv), 2, 2, true)} dona`} /><Kv k="1 dona uzunligi" v={fmtLen(l || 0)} /></div>}
      <Field label="Narx qaysi birlikda"><Seg value={unit} onChange={setUnit} options={[['m3', '1 m³'], ['dona', '1 dona'], ['metr', '1 metr']]} /></Field>
      <div class="grid2"><Field label="Valyuta"><Seg value={pc} onChange={(c) => { setPc(c); setPrice(null); }} options={CURS} /></Field><Field label="Sotuv narxi"><MoneyInput value={price} onValue={setPrice} cur={pc} /></Field></div>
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
  const [basis, setBasis] = useState<PieceBasis>(cur?.basis || 'm3_log');
  const [busy, run] = useBusy();
  const err = name.trim().length < 2 ? 'Ismini kiriting' : !rateV || rateV <= 0 ? 'Stavkani kiriting' : '';
  const save = () => run(async () => {
    if (err) throw new Error(err);
    const data = { name: name.trim(), phone: phone.trim() === '+998' ? '' : phone.trim(), position, pay, rate: rateV!, basis: pay === 'ishbay' ? basis : undefined, active: true };
    if (id) await update('employees', id, data); else await put('employees', data);
    toast('Hodim saqlandi'); closeDialog();
  });
  const rateLabel = pay === 'kunbay' ? '1 kunlik haqi' : pay === 'oylik' ? 'Oylik maosh' : basis === 'dona' ? '1 dona uchun' : '1 m³ uchun';
  return (
    <Sheet title={id ? 'Hodimni tahrirlash' : 'Yangi hodim'} onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} />}>
      <Field label="Ismi"><input class="inp" value={name} autoFocus onInput={(e) => setName((e.target as HTMLInputElement).value)} /></Field>
      <div class="grid2"><Field label="Telefon"><input class="inp" type="tel" value={phone} onInput={(e) => setPhone((e.target as HTMLInputElement).value)} /></Field><Field label="Lavozimi"><Select value={position} onChange={setPosition} options={['Arrachi', 'Yordamchi', 'Omborchi', 'Sotuvchi', 'Haydovchi', 'Qorovul', 'Boshqa'].map((x) => [x, x])} /></Field></div>
      <Field label="Ish haqi turi"><Seg value={pay} onChange={setPay} options={[['kunbay', 'Kunbay'], ['ishbay', 'Ishbay'], ['oylik', 'Oylik']]} /></Field>
      {pay === 'ishbay' && <Field label="Nima uchun to‘lanadi"><Seg value={basis} onChange={setBasis} options={[['m3_log', 'Arralangan g‘o‘la m³'], ['m3_out', 'Tayyor mahsulot m³'], ['dona', 'Tayyor mahsulot dona']]} /></Field>}
      <Field label={rateLabel}><MoneyInput value={rateV} onValue={setRate} cur="UZS" /></Field>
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
  const save = () => run(async () => { if (err) throw new Error(err); await put('adjusts', { productId: pid, dona: delta, vol: delta * productPiece(s!.product), reason: reason.trim() }); await logEvent('sanoq', `Ombor tuzatildi: ${s!.product.name} ${delta > 0 ? '+' : ''}${delta} dona`); toast('Qoldiq tuzatildi'); closeDialog(); });
  return (
    <Sheet title="Qoldiqni sanash" onClose={closeDialog} footer={<Foot onSave={save} busy={busy} disabled={!!err} />}>
      <Field label="Mahsulot"><Select value={pid} onChange={(v) => { setPid(v); setReal(stock.get(v)?.dona ?? null); }} options={prods.map((p) => [p.id, p.name])} /></Field>
      {s && <Kv k="Hisob bo‘yicha" v={fmtDona(s.dona)} />}
      <Field label="Haqiqatda sanaldi"><NumInput value={real} onValue={setReal} unit="dona" /></Field>
      {delta !== 0 && <div class={'alert ' + (delta > 0 ? 'info' : '')}>Farq: {delta > 0 ? '+' : ''}{fmtInt(delta)} dona ({fmtVol(Math.abs(delta) * (s ? productPiece(s.product) : 0), 3)})</div>}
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
    case 'batch': return <BatchForm key={key} />;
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
    default: return null;
  }
}
