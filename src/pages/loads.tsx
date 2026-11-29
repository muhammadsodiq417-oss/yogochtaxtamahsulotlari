import { useState } from 'preact/hooks';
import { Shell } from '../ui/shell';
import { Field, NumInput, MoneyInput, Seg, Select, Stepper, Picker, Empty, SearchBox, useMore, toast, ask, Kv } from '../ui/kit';
import { Icon } from '../ui/icons';
import { db, put, voidDoc } from '../data/store';
import { role, logEvent } from '../data/auth';
import { can, isBoss } from '../data/perm';
import { maps, settings, rate, dual } from '../ui/hooks';
import { loadStats, live, batchStats } from '../domain/calc';
import { GOST_DIAMETERS, GOST_LENGTHS, gostVolume } from '../lib/gost';
import { fmtVol, fmtAmt, fmtLen, fmtInt, priceByVol, fmtRate, type Cur } from '../lib/num';
import { fmtDateTime, fmtRel, toLocalInput, fromLocalInput } from '../lib/dates';
import { PAY_LABEL, type PayMethod, type LoadRow } from '../data/types';
import { go, back, route } from '../ui/router';

const QUICK_D = [14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40];

export function LoadsPage() {
  const sub = route.value.parts[1];
  if (sub === 'new') return <LoadNew />;
  if (sub) return <LoadView id={sub} />;
  return <LoadList />;
}

function LoadList() {
  const [q, setQ] = useState('');
  const st = loadStats(db.value);
  const ql = q.trim().toLowerCase();
  const list = db.value.loads.slice().reverse().filter((l) => !ql || (maps.value.suppliers.get(l.supplierId)?.name || '').toLowerCase().includes(ql) || (l.truck || '').toLowerCase().includes(ql));
  const [shown, more] = useMore(list);
  const r = role.value;
  return (
    <Shell title="Yuk qabul" sub="Ta’minotchidan kelgan g‘o‘lalar" actions={can(r, 'loads') ? <button class="btn pri sm desk" onClick={() => go('loads/new')}><Icon name="plus" size={18} />Yuk qabul qilish</button> : null}>
      <div class="row"><SearchBox value={q} onInput={setQ} placeholder="Ta’minotchi yoki mashina raqami" />{can(r, 'loads') && <button class="btn pri mob" onClick={() => go('loads/new')}><Icon name="plus" size={18} />Yangi</button>}</div>
      {!list.length && <Empty title="Hali yuk qabul qilinmagan" text="Ta’minotchidan kelgan yuk mashinasini kiriting: g‘o‘lalar diametri va soni bo‘yicha hajm o‘zi hisoblanadi." action={can(r, 'loads') && <button class="btn pri" onClick={() => go('loads/new')}>Yuk qabul qilish</button>} />}
      <div class="list">
        {shown.map((l) => {
          const s = st.get(l.id);
          return (
            <button key={l.id} class={'li' + (l.void ? ' void' : '')} onClick={() => go('loads/' + l.id)}>
              <span class="t">{maps.value.suppliers.get(l.supplierId)?.name || '—'}{l.truck ? `, ${l.truck}` : ''}</span><span class="v">{fmtVol(l.vol)}</span>
              <span class="s">{fmtRel(l.at)}, {l.count} g‘o‘la, {l.species}, {fmtLen(l.len)}</span>
              <span class="vs">{l.void ? 'bekor qilingan' : s && s.restVol > 0 ? `qoldi ${fmtVol(s.restVol)}` : 'arralandi'}</span>
            </button>
          );
        })}
      </div>
      {more}
    </Shell>
  );
}

function LoadNew() {
  const sets = settings.value;
  const [supplierId, setSupplierId] = useState('');
  const [truck, setTruck] = useState('');
  const [driver, setDriver] = useState('');
  const [species, setSpecies] = useState(sets.species?.[0] || 'Qarag‘ay');
  const [len, setLen] = useState(6000);
  const [lenOther, setLenOther] = useState<number | null>(null);
  const [method, setMethod] = useState<'gost' | 'manual'>('gost');
  const [tally, setTally] = useState<Record<number, number>>({});
  const [minus, setMinus] = useState(false);
  const [dIn, setDIn] = useState<number | null>(null);
  const [nIn, setNIn] = useState(1);
  const [count, setCount] = useState(0);
  const [manVol, setManVol] = useState<number | null>(null);
  const [cur, setCur] = useState<Cur>('USD');
  const [price, setPrice] = useState<number | null>(null);
  const [paid, setPaid] = useState<number | null>(0);
  const [payMethod, setPayMethod] = useState<PayMethod>('naqd');
  const [at, setAt] = useState(Date.now());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const realLen = len === -1 ? (lenOther || 0) : len;
  const gostOk = GOST_LENGTHS.includes(realLen);
  const m = gostOk ? method : 'manual';
  const rows: LoadRow[] = Object.entries(tally).filter(([, n]) => n > 0).map(([d, n]) => ({ d: Number(d), n, vol: (gostVolume(Number(d), realLen) || 0) * n })).sort((a, b) => a.d - b.d);
  const cnt = m === 'gost' ? rows.reduce((a, r) => a + r.n, 0) : count;
  const vol = m === 'gost' ? rows.reduce((a, r) => a + r.vol, 0) : (manVol || 0);
  const total = price ? priceByVol(price, vol) : 0;
  const r100 = rate.value;
  const err = !supplierId ? 'Ta’minotchini tanlang' : !realLen || realLen < 1000 || realLen > 15000 ? 'Uzunlikni kiriting' : cnt <= 0 ? 'G‘o‘la sonini kiriting' : vol <= 0 ? 'Hajm 0' : price === null || price < 0 ? '1 m³ narxini kiriting' : (paid || 0) < 0 || (paid || 0) > total ? 'To‘langan summa jami summadan oshmasin' : !r100 ? 'Avval dollar kursini kiriting' : '';
  const tap = (d: number) => setTally({ ...tally, [d]: Math.max(0, (tally[d] || 0) + (minus ? -1 : 1)) });
  const addRow = () => { if (!dIn || !gostVolume(dIn, realLen)) { toast(`${dIn || ''} sm diametr ${fmtLen(realLen)} uchun jadvalda yo‘q`, true); return; } setTally({ ...tally, [dIn]: (tally[dIn] || 0) + nIn }); setDIn(null); setNIn(1); };
  const save = async () => {
    if (err || busy) { if (err) toast(err, true); return; }
    const dup = live(db.value.loads).find((l) => l.supplierId === supplierId && l.vol === vol && l.total === total && Date.now() - (l.ct || l.at) < 120_000);
    if (dup && !(await ask({ title: 'Takroriy yuk?', text: 'Xuddi shunday yuk 2 daqiqa oldin kiritilgan. Baribir saqlaysizmi?', ok: 'Ha, saqlash' }))) return;
    setBusy(true);
    try {
      const doc = await put('loads', { at, supplierId, truck: truck.trim().toUpperCase(), driver: driver.trim(), species, len: realLen, method: m, rows: m === 'gost' ? rows : [], count: cnt, vol, price: price!, cur, total, rate100: r100, paid: paid || 0, payMethod, note: note.trim() });
      toast(`Yuk qabul qilindi: ${fmtVol(vol)}`);
      go('loads/' + doc.id);
    } catch (e: any) { toast(e?.message || 'Xato', true); } finally { setBusy(false); }
  };
  const suppliers = live(db.value.suppliers).filter((s) => s.active !== false);
  return (
    <Shell title="Yuk qabul qilish" sub="G‘o‘lalarni sanash va hajmni hisoblash" actions={<button class="icon-btn" aria-label="Orqaga" onClick={() => back('loads')}><Icon name="close" /></button>}>
      <div class="cols" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr))">
        <section class="stack">
          <Field label="Ta’minotchi"><Picker value={supplierId} onChange={setSupplierId} items={suppliers.map((s) => ({ id: s.id, name: s.name, sub: s.phone }))} placeholder="Nomini yozing" addLabel="Yangi ta’minotchi" onAdd={async (name) => { const d = await put('suppliers', { name, active: true }); setSupplierId(d.id); }} /></Field>
          <div class="grid2">
            <Field label="Mashina raqami"><input class="inp" value={truck} placeholder="40 123 ABC" onInput={(e) => setTruck((e.target as HTMLInputElement).value)} /></Field>
            <Field label="Haydovchi"><input class="inp" value={driver} onInput={(e) => setDriver((e.target as HTMLInputElement).value)} /></Field>
          </div>
          <Field label="Yog‘och turi"><Seg value={species} onChange={setSpecies} options={(sets.species || []).map((s) => [s, s])} /></Field>
          <Field label="G‘o‘la uzunligi"><Seg value={String(len)} onChange={(v) => setLen(Number(v))} options={[...GOST_LENGTHS.map((l) => [String(l), fmtLen(l)] as [string, string]), ['-1', 'Boshqa']]} /></Field>
          {len === -1 && <Field label="Uzunlik" hint="Jadvalda yo‘q uzunlik uchun hajm qo‘lda kiritiladi"><NumInput value={lenOther} onValue={setLenOther} scale={3} unit="m" maxDec={2} /></Field>}
          <Field label="Hajm qanday hisoblanadi">
            <Seg value={m} onChange={(v) => gostOk && setMethod(v)} options={gostOk ? [['gost', 'GOST 2708 jadvali'], ['manual', 'Hajmni qo‘lda yozish']] : [['manual', 'Hajmni qo‘lda yozish']]} />
          </Field>
          {m === 'gost' ? (
            <div class="stack">
              <div class="row between"><span class="muted small">Har g‘o‘lani o‘lchab, diametrini bosing (yuqori kesik, po‘stloqsiz, sm)</span><button type="button" class={'btn sm ' + (minus ? 'danger' : '')} onClick={() => setMinus(!minus)}>{minus ? '− ayirish rejimi' : '+ qo‘shish rejimi'}</button></div>
              <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(68px,1fr));gap:6px">
                {QUICK_D.map((d) => (
                  <button type="button" key={d} onClick={() => tap(d)} style={`height:58px;border-radius:12px;border:1.5px solid ${tally[d] ? 'var(--bark)' : 'var(--line)'};background:${tally[d] ? 'var(--pine-soft)' : 'var(--surface)'};cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;color:var(--ink)`}>
                    <b style="font-size:16px">{d}</b><span class="small" style={tally[d] ? 'font-weight:700' : 'color:var(--ink-3)'}>{tally[d] ? `× ${tally[d]}` : 'sm'}</span>
                  </button>
                ))}
              </div>
              <div style="display:grid;grid-template-columns:110px minmax(0,1fr) auto;gap:8px;align-items:end">
                <Field label="Diametr"><NumInput value={dIn} onValue={setDIn} unit="sm" /></Field>
                <Field label="Soni"><Stepper value={nIn} min={1} onValue={setNIn} /></Field>
                <button type="button" class="btn dark" style="height:50px" onClick={addRow}>Qo‘shish</button>
              </div>
              {rows.length > 0 && (
                <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Diametr</th><th class="r">1 dona</th><th class="r">Soni</th><th class="r">Hajm</th><th /></tr></thead>
                  <tbody>{rows.map((r) => <tr key={r.d}><td><b>{r.d} sm</b></td><td class="r">{fmtVol(gostVolume(r.d, realLen)!, 3)}</td><td class="r">{r.n}</td><td class="r"><b>{fmtVol(r.vol, 3)}</b></td><td class="r"><button type="button" class="icon-btn" style="width:36px;height:36px" aria-label={`${r.d} sm qatorini o‘chirish`} onClick={() => { const t = { ...tally }; delete t[r.d]; setTally(t); }}><Icon name="trash" size={18} /></button></td></tr>)}</tbody>
                  <tfoot><tr><td>Jami</td><td /><td class="r">{cnt}</td><td class="r">{fmtVol(vol, 3)}</td><td /></tr></tfoot></table></div>
              )}
              <p class="small muted" style="margin:0">Hajm GOST 2708-75 “Yumaloq yog‘och. Hajm jadvallari” bo‘yicha. {GOST_DIAMETERS[0]}–{GOST_DIAMETERS[GOST_DIAMETERS.length - 1]} sm, 16 sm dan yuqori juft diametrlar.</p>
            </div>
          ) : (
            <div class="grid2">
              <Field label="G‘o‘lalar soni"><Stepper value={count} onValue={setCount} /></Field>
              <Field label="Umumiy hajm"><NumInput value={manVol} onValue={setManVol} scale={9} maxDec={3} unit="m³" /></Field>
            </div>
          )}
        </section>
        <section class="stack">
          <div class="grid2"><Field label="Narx valyutasi"><Seg value={cur} onChange={(c) => { setCur(c); setPrice(null); setPaid(0); }} options={[['USD', '$'], ['UZS', 'so‘m']]} /></Field><Field label="1 m³ narxi"><MoneyInput value={price} onValue={setPrice} cur={cur} /></Field></div>
          <div class="grid2"><Field label="Hozir to‘landi"><MoneyInput value={paid} onValue={setPaid} cur={cur} /></Field><Field label="Usul"><Select value={payMethod} onChange={(v) => setPayMethod(v as PayMethod)} options={Object.entries(PAY_LABEL) as any} /></Field></div>
          <Field label="Qabul vaqti"><input class="inp" type="datetime-local" value={toLocalInput(at)} onInput={(e) => setAt(fromLocalInput((e.target as HTMLInputElement).value))} /></Field>
          <Field label="Izoh"><textarea class="inp" value={note} onInput={(e) => setNote((e.target as HTMLTextAreaElement).value)} /></Field>
          <div class="panel" style="background:var(--pine);color:var(--pine-ink);border:0;position:sticky;bottom:calc(var(--nav-h) + 10px)">
            <div class="row between"><span>{fmtInt(cnt)} g‘o‘la</span><b class="big" style="font-size:38px">{fmtVol(vol)}</b></div>
            <div class="row between small" style="margin:6px 0 10px"><span>{price ? `${fmtAmt(cur, price)} × ${fmtVol(vol)}` : 'Narx kiritilmagan'}</span><b>{total ? dual(cur, total, r100) : ''}</b></div>
            {total > 0 && <div class="row between small" style="margin-bottom:10px"><span>Ta’minotchiga qarz qoladi</span><b>{fmtAmt(cur, total - (paid || 0))}</b></div>}
            <button class="btn pri lg block" disabled={busy} onClick={save}>{busy ? 'Saqlanmoqda…' : 'Yukni qabul qilish'}</button>
            {err && cnt > 0 && <div class="small" style="margin-top:8px;font-weight:600">{err}</div>}
            {!r100 && <div class="small" style="margin-top:8px">Kurs: {fmtRate(r100) || 'kiritilmagan'}</div>}
          </div>
        </section>
      </div>
    </Shell>
  );
}

function LoadView({ id }: { id: string }) {
  const l = db.value.loads.find((x) => x.id === id);
  if (!l) return <Shell title="Yuk"><Empty title="Yuk topilmadi" /></Shell>;
  const s = loadStats(db.value).get(id);
  const bs = batchStats(db.value);
  const batches = live(db.value.batches).filter((b) => b.loadId === id);
  const boss = isBoss(role.value);
  const doVoid = async () => {
    if (batches.length) { toast('Bu yukdan arraga berilgan partiyalar bor. Avval ularni bekor qiling.', true); return; }
    const reason = await ask({ title: 'Yukni bekor qilish', text: 'Yuk o‘chirilmaydi: hisobdan chiqadi va jurnalda qoladi.', input: 'Sababi', ok: 'Bekor qilish', danger: true });
    if (!reason) return;
    await voidDoc('loads', id, reason); await logEvent('bekor', `Yuk bekor qilindi: ${reason}`); toast('Bekor qilindi');
  };
  return (
    <Shell title={maps.value.suppliers.get(l.supplierId)?.name || 'Yuk'} sub={fmtDateTime(l.at)} actions={<button class="icon-btn" aria-label="Orqaga" onClick={() => back('loads')}><Icon name="chevL" /></button>}>
      {l.void && <div class="alert">Bekor qilingan: {l.voidReason}</div>}
      <section class="hero" style="padding-bottom:18px">
        <div class="row between"><span>{l.count} g‘o‘la, {l.species}, {fmtLen(l.len)}</span><span>{l.truck}</span></div>
        <div class="figrow">
          <div><div class="l">Kelgan</div><div class="b">{fmtVol(l.vol)}</div></div>
          <div><div class="l">Arralangan</div><div class="b">{fmtVol(s?.doneVol || 0)}</div></div>
          <div><div class="l">Qoldi</div><div class="b">{fmtVol(s?.restVol || 0)}</div></div>
        </div>
      </section>
      <div class="cols">
        <section class="stack" style="gap:0">
          <Kv k="Ta’minotchi" v={maps.value.suppliers.get(l.supplierId)?.name} />
          <Kv k="Haydovchi" v={l.driver || '—'} />
          <Kv k="Hajm usuli" v={l.method === 'gost' ? 'GOST 2708 jadvali' : 'Qo‘lda'} />
          <Kv k="1 m³ narxi" v={fmtAmt(l.cur, l.price)} />
          <Kv k="Jami summa" v={dual(l.cur, l.total, l.rate100)} />
          <Kv k="To‘langan" v={`${fmtAmt(l.cur, l.paid)} (${PAY_LABEL[(l.payMethod || 'naqd') as PayMethod]})`} />
          <Kv k="Qarz qoldi" v={fmtAmt(l.cur, l.total - l.paid)} cls={l.total - l.paid > 0 ? 'debt' : ''} />
          <Kv k="Kurs (qabulda)" v={fmtRate(l.rate100)} />
          <Kv k="Kiritdi" v={l.byName || ''} />
          {l.note && <Kv k="Izoh" v={l.note} />}
        </section>
        {l.method === 'gost' && (
          <section class="stack" style="gap:8px">
            <h2 style="font-size:17px">Diametrlar</h2>
            <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Diametr</th><th class="r">Kelgan</th><th class="r">Qoldi</th><th class="r">Hajm</th></tr></thead>
              <tbody>{l.rows.map((r) => <tr key={r.d}><td>{r.d} sm</td><td class="r">{r.n}</td><td class="r">{s?.restRows.find((x) => x.d === r.d)?.n || 0}</td><td class="r">{fmtVol(r.vol, 3)}</td></tr>)}</tbody></table></div>
          </section>
        )}
        <section class="stack" style="gap:8px">
          <h2 style="font-size:17px">Arraga berilgan</h2>
          {batches.length ? batches.map((b) => { const st = bs.get(b.id)!; return (
            <div key={b.id} class="li" style="cursor:default">
              <span class="t">{maps.value.machines.get(b.machineId)?.name}: {b.count} g‘o‘la</span><span class="v">{fmtVol(b.vol)}</span>
              <span class="s">{fmtRel(b.at)}, chiqim {fmtVol(st.outVol)}</span><span class="vs">{b.status === 'done' ? <span class="chip ready">Tayyor</span> : <span class="chip saw">Arrada</span>}</span>
            </div>
          ); }) : <Empty title="Hali arraga berilmagan" />}
        </section>
      </div>
      {boss && !l.void && <div class="row"><button class="btn danger" onClick={doVoid}><Icon name="trash" size={18} />Yukni bekor qilish</button></div>}
    </Shell>
  );
}

export { rate };
