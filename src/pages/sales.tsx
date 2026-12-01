import { useState } from 'preact/hooks';
import { Shell } from '../ui/shell';
import { Field, NumInput, MoneyInput, Seg, Select, Picker, Empty, SearchBox, useMore, toast, ask, Kv, RangePick } from '../ui/kit';
import { Icon } from '../ui/icons';
import { db, put, voidDoc, uid } from '../data/store';
import { role, logEvent } from '../data/auth';
import { can, isBoss } from '../data/perm';
import { maps, settings, rate, activeProducts, dual, fmtBal } from '../ui/hooks';
import { productStock, qtyFrom, lineSum, live, clientBalances, balToUZS, productPiece } from '../domain/calc';
import { fmtVol, fmtAmt, fmtLen, fmtInt, convert, fmtRate, sum, type Cur } from '../lib/num';
import { fmtDateTime, fmtRel, toLocalInput, fromLocalInput, toDateInput, fromDateInput, rangeOf, DAY } from '../lib/dates';
import { PAY_LABEL, type PayMethod, type SellUnit, type Sale } from '../data/types';
import { go, back, route } from '../ui/router';
import { isGoods, unitOf, decOf, fmtQ, fmtKg, weightOf } from '../lib/units';

const UNIT_LABEL: Record<SellUnit, string> = { m3: 'm³', dona: 'dona', metr: 'metr', q: '' };
const SCALE: Record<SellUnit, number> = { dona: 0, m3: 9, metr: 3, q: 3 };

export function SalesPage() {
  const sub = route.value.parts[1];
  if (sub === 'new') return <SaleNew />;
  if (sub) return <SaleView id={sub} />;
  return <SaleList />;
}

function SaleList() {
  const [q, setQ] = useState('');
  const [range, setRange] = useState(rangeOf('month'));
  const r = role.value;
  const ql = q.trim().toLowerCase();
  const list = db.value.sales.slice().reverse().filter((s) => s.at >= range.from && s.at <= range.to && (!ql || (s.clientId ? maps.value.clients.get(s.clientId)?.name || '' : s.clientName || 'xaridor').toLowerCase().includes(ql)));
  const [shown, more] = useMore(list);
  const rr = rate.value;
  const tot = sum(list.filter((s) => !s.void).map((s) => convert(s.total, s.cur, 'UZS', s.rate100 || rr)));
  const debt = sum(list.filter((s) => !s.void).map((s) => convert(s.debt, s.cur, 'UZS', s.rate100 || rr)));
  return (
    <Shell title="Sotuv" sub={`${list.filter((s) => !s.void).length} ta sotuv, ${fmtAmt('UZS', tot)}`} actions={can(r, 'sales') ? <button class="btn pri sm desk" onClick={() => go('sales/new')}><Icon name="plus" size={18} />Yangi sotuv</button> : null}>
      <RangePick value={range} onChange={setRange} />
      <div class="row"><SearchBox value={q} onInput={setQ} placeholder="Mijoz bo‘yicha" />{can(r, 'sales') && <button class="btn pri mob" onClick={() => go('sales/new')}><Icon name="plus" size={18} />Sotuv</button>}</div>
      <div class="figs"><div class="fig"><span class="l">Savdo</span><span class="b">{fmtAmt('UZS', tot)}</span></div><div class="fig"><span class="l">Shundan nasiyaga</span><span class="b debt">{fmtAmt('UZS', debt)}</span></div></div>
      {!list.length && <Empty title="Bu davrda sotuv yo‘q" action={can(r, 'sales') && <button class="btn pri" onClick={() => go('sales/new')}>Sotuv qilish</button>} />}
      <div class="list">{shown.map((s) => (
        <button key={s.id} class={'li' + (s.void ? ' void' : '')} onClick={() => go('sales/' + s.id)}>
          <span class="t">{s.clientId ? maps.value.clients.get(s.clientId)?.name : s.clientName || 'Oddiy xaridor'}</span><span class="v">{fmtAmt(s.cur, s.total)}</span>
          <span class="s">{fmtRel(s.at)}, {s.items.map((i) => { const p = maps.value.products.get(i.productId); return `${p?.name || ''} ${fmtQ(p, i.dona)}`; }).join('; ')}</span>
          <span class="vs">{s.void ? 'bekor' : s.debt ? <span class="debt">nasiya {fmtAmt(s.cur, s.debt)}</span> : 'to‘langan'}</span>
        </button>
      ))}</div>
      {more}
    </Shell>
  );
}

interface Line { key: string; productId: string; unit: SellUnit; qty: number | null; price: number | null }

function SaleNew() {
  const sets = settings.value;
  const rr = rate.value;
  const r = role.value;
  const prods = activeProducts.value;
  const stock = productStock(db.value);
  const [clientId, setClientId] = useState('');
  const [walkName, setWalkName] = useState('');
  const [cur, setCur] = useState<Cur>(sets.defaultCur || 'UZS');
  const defPrice = (pid: string, c: Cur) => { const p = maps.value.products.get(pid); return p ? convert(p.price, p.cur, c, rr) : null; };
  const newLine = (pid = prods[0]?.id || ''): Line => ({ key: uid(), productId: pid, unit: 'dona', qty: null, price: defPrice(pid, cur) });
  const [lines, setLines] = useState<Line[]>([newLine()]);
  // Kategoriya bo‘yicha tanlash (ro‘yxat uzun bo‘lsa qulay)
  const [catF, setCatF] = useState('');
  const usedCats = [...new Set(prods.map((p) => p.cat || 'Boshqa'))];
  const sorted = prods.slice().sort((a, b) => (a.cat || 'Boshqa').localeCompare(b.cat || 'Boshqa') || a.name.localeCompare(b.name));
  const shownProds = (keep: string) => sorted.filter((p) => !catF || (p.cat || 'Boshqa') === catF || p.id === keep);
  const [discount, setDiscount] = useState<number | null>(0);
  const [pays, setPays] = useState<Record<PayMethod, number | null>>({ naqd: null, karta: null, click: null, payme: null, otkazma: null });
  const [due, setDue] = useState(Date.now() + 14 * DAY);
  const [at, setAt] = useState(Date.now());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const calc = lines.map((l) => {
    const p = maps.value.products.get(l.productId);
    if (!p || !l.qty || l.qty <= 0) return { l, p, q: null as any, sum: 0 };
    // tovar: miqdor o‘z birligida (1/1000 aniqlikda); yog‘och: dona, m³ yoki metrdan donaga
    const q = isGoods(p) ? { dona: Math.round(l.qty), vol: 0, len: 0 } : qtyFrom(p, l.unit, l.qty);
    return { l, p, q, sum: l.price !== null && l.price >= 0 ? lineSum(p.unit, l.price, q) : 0 };
  });
  const itemsSum = sum(calc.map((c) => c.sum));
  const disc = discount || 0;
  const total = itemsSum - disc;
  const paid = sum(Object.values(pays).map((v) => v || 0));
  const debt = total - paid;
  const need = new Map<string, number>();
  for (const c of calc) if (c.q) need.set(c.l.productId, (need.get(c.l.productId) || 0) + c.q.dona);
  const short = [...need.entries()].filter(([pid, n]) => n > (stock.get(pid)?.dona || 0));
  const grams = sum(calc.filter((c) => c.q).map((c) => weightOf(c.p, c.q.dona)));
  const lowAfter = [...need.entries()].map(([pid, n]) => ({ p: maps.value.products.get(pid)!, left: (stock.get(pid)?.dona || 0) - n })).filter((x) => x.p?.min && x.left >= 0 && x.left <= x.p.min);
  const bal = clientId ? clientBalances(db.value).get(clientId) : undefined;
  const cl = clientId ? maps.value.clients.get(clientId) : undefined;
  const afterDebt = (bal ? balToUZS(bal, rr) : 0) + convert(Math.max(0, debt), cur, 'UZS', rr);
  const overLimit = !!(cl?.limit && debt > 0 && afterDebt > cl.limit);
  const err = !calc.some((c) => c.q) ? 'Mahsulot va miqdorni kiriting' : calc.some((c) => c.l.qty && c.q && c.q.dona <= 0) ? 'Miqdor juda kam' : calc.some((c) => c.q && (c.l.price === null || c.l.price < 0)) ? 'Narxni kiriting' : short.length ? `Omborda yetarli emas: ${short.map(([pid, n]) => { const pp = maps.value.products.get(pid); return `${pp?.name} (kerak ${fmtQ(pp, n)}, bor ${fmtQ(pp, stock.get(pid)?.dona || 0)})`; }).join('; ')}` : disc < 0 || disc > itemsSum ? 'Chegirma noto‘g‘ri' : paid > total ? 'To‘lov summadan ko‘p' : debt > 0 && !clientId ? 'Nasiya uchun mijozni tanlang' : !rr ? 'Avval dollar kursini kiriting' : '';
  const setLine = (k: string, patch: Partial<Line>) => setLines(lines.map((l) => l.key === k ? { ...l, ...patch } : l));
  const save = async () => {
    if (err || busy) { if (err) toast(err, true); return; }
    if (overLimit) {
      if (!isBoss(r)) { toast(`Nasiya chegarasidan oshadi (${fmtAmt('UZS', cl!.limit!)}). Egasi ruxsati kerak.`, true); return; }
      if (!(await ask({ title: 'Nasiya chegarasidan oshadi', text: `${cl!.name} qarzi ${fmtAmt('UZS', afterDebt)} bo‘ladi, chegara ${fmtAmt('UZS', cl!.limit!)}. Davom etasizmi?`, ok: 'Ha, saqlash' }))) return;
    }
    const items = calc.filter((c) => c.q).map((c) => ({ productId: c.l.productId, dona: c.q.dona, vol: c.q.vol, len: c.q.len, unit: c.p!.unit, price: c.l.price!, sum: c.sum }));
    const dup = live(db.value.sales).find((s) => s.clientId === (clientId || null) && s.total === total && s.cur === cur && Date.now() - (s.ct || s.at) < 120_000);
    if (dup && !(await ask({ title: 'Takroriy sotuv?', text: 'Xuddi shunday sotuv 2 daqiqa oldin kiritilgan. Baribir saqlaysizmi?', ok: 'Ha, saqlash' }))) return;
    setBusy(true);
    try {
      const payArr = (Object.entries(pays) as [PayMethod, number | null][]).filter(([, v]) => v && v > 0).map(([method, amt]) => ({ method, amt: amt! }));
      const doc = await put('sales', { at, clientId: clientId || null, clientName: clientId ? '' : walkName.trim(), items, cur, total, discount: disc, rate100: rr, pays: payArr, debt, due: debt > 0 ? due : undefined, note: note.trim() });
      toast('Sotuv saqlandi');
      go('sales/' + doc.id);
    } catch (e: any) { toast(e?.message || 'Xato', true); } finally { setBusy(false); }
  };
  if (!prods.length) return <Shell title="Yangi sotuv"><Empty title="Mahsulotlar yo‘q" text="Avval Mahsulotlar bo‘limida mahsulot qo‘shing." action={<button class="btn pri" onClick={() => go('products')}>Mahsulotlar</button>} /></Shell>;
  const clients = live(db.value.clients);
  const balsAll = clientBalances(db.value);
  return (
    <Shell title="Yangi sotuv" sub={`Kurs: 1 $ = ${fmtRate(rr)} so‘m`} actions={<button class="icon-btn" aria-label="Yopish" onClick={() => back('sales')}><Icon name="close" /></button>}>
      <div class="cols" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr))">
        <section class="stack">
          <Field label="Mijoz" hint={clientId ? '' : 'Tanlanmasa: oddiy xaridor, to‘liq to‘lov bilan'}>
            <Picker value={clientId} onChange={setClientId} items={clients.map((c) => { const b = balsAll.get(c.id); return { id: c.id, name: c.name, sub: [c.phone, b && (b.UZS || b.USD) ? 'qarz: ' + fmtBal(b) : ''].filter(Boolean).join(', ') }; })} placeholder="Mijoz ismi yoki telefon" addLabel="Yangi mijoz" onAdd={async (name) => { const d = await put('clients', { name, active: true }); setClientId(d.id); }} />
          </Field>
          {clientId ? <div class="row between small"><span class={bal && (bal.UZS > 0 || bal.USD > 0) ? 'debt' : 'muted'}>Hozirgi qarzi: {fmtBal(bal || { UZS: 0, USD: 0 })}</span><button class="btn sm ghost" onClick={() => setClientId('')}>Mijozsiz</button></div> : <Field label="Xaridor ismi (ixtiyoriy)"><input class="inp" value={walkName} onInput={(e) => setWalkName((e.target as HTMLInputElement).value)} /></Field>}
          <Field label="Valyuta"><Seg value={cur} onChange={(c) => { setCur(c); setLines(lines.map((l) => ({ ...l, price: defPrice(l.productId, c) }))); setPays({ naqd: null, karta: null, click: null, payme: null, otkazma: null }); setDiscount(0); }} options={[['UZS', 'so‘m'], ['USD', '$']]} /></Field>
          {usedCats.length > 1 && <Field label="Kategoriya"><Seg small value={catF} onChange={setCatF} options={[['', 'Hammasi'], ...usedCats.map((c) => [c, c] as [string, string])]} /></Field>}
          {calc.map((c, i) => {
            const st = stock.get(c.l.productId);
            const pv = c.p ? productPiece(c.p) : 0;
            return (
              <div key={c.l.key} class="panel stack" style="gap:10px">
                <div class="row between"><b>{i + 1}-mahsulot</b>{lines.length > 1 && <button class="icon-btn" style="width:36px;height:36px" aria-label="Qatorni o‘chirish" onClick={() => setLines(lines.filter((l) => l.key !== c.l.key))}><Icon name="trash" size={18} /></button>}</div>
                <Select value={c.l.productId} onChange={(v) => setLine(c.l.key, { productId: v, price: defPrice(v, cur), qty: null, unit: 'dona' })} options={shownProds(c.l.productId).map((p) => [p.id, `${p.name} (qoldiq ${fmtQ(p, stock.get(p.id)?.dona || 0)})`])} />
                {isGoods(c.p) ? (
                  <Field label="Miqdor"><NumInput value={c.l.qty} onValue={(v) => setLine(c.l.key, { qty: v })} scale={3} maxDec={decOf(c.p)} unit={unitOf(c.p)} /></Field>
                ) : (
                  <div class="grid2">
                    <Field label="Birlik"><Seg small value={c.l.unit} onChange={(u) => setLine(c.l.key, { unit: u, qty: null })} options={[['dona', 'dona'], ['m3', 'm³'], ['metr', 'metr']]} /></Field>
                    <Field label="Miqdor"><NumInput value={c.l.qty} onValue={(v) => setLine(c.l.key, { qty: v })} scale={SCALE[c.l.unit]} maxDec={c.l.unit === 'm3' ? 3 : 2} unit={UNIT_LABEL[c.l.unit]} /></Field>
                  </div>
                )}
                {c.q && (isGoods(c.p)
                  ? <div class="small muted">Omborda {fmtQ(c.p, st?.dona || 0)}{weightOf(c.p, c.q.dona) ? `, og‘irligi ${fmtKg(weightOf(c.p, c.q.dona))}` : ''}.</div>
                  : <div class="small muted">= {fmtInt(c.q.dona)} dona, {fmtVol(c.q.vol, 3)}, {fmtLen(c.q.len)}{c.l.unit !== 'dona' ? ' (butun donaga yaxlitlandi)' : ''}. Omborda {fmtInt(st?.dona || 0)} dona.</div>)}
                {!c.q && c.p && <div class="small muted">Omborda {fmtQ(c.p, st?.dona || 0)}</div>}
                <div class="grid2">
                  <Field label={`Narx, 1 ${isGoods(c.p) ? unitOf(c.p) : UNIT_LABEL[c.p?.unit || 'm3']}`}><MoneyInput value={c.l.price} onValue={(v) => setLine(c.l.key, { price: v })} cur={cur} /></Field>
                  <Field label="Summa"><div class="inp" style="display:flex;align-items:center;justify-content:flex-end;background:var(--surface-2);font-weight:700">{fmtAmt(cur, c.sum)}</div></Field>
                </div>
                {c.p && pv > 0 && <div class="small muted">1 dona = {fmtVol(pv, 4)}</div>}
              </div>
            );
          })}
          <button class="btn" onClick={() => setLines([...lines, newLine()])}><Icon name="plus" size={18} />Yana mahsulot</button>
        </section>
        <section class="stack">
          <Field label="Chegirma"><MoneyInput value={discount} onValue={setDiscount} cur={cur} /></Field>
          <div class="stack" style="gap:8px">
            <div class="row between"><b>To‘lov</b><button class="btn sm" onClick={() => setPays({ naqd: Math.max(0, total), karta: null, click: null, payme: null, otkazma: null })}>To‘liq naqd</button></div>
            {(Object.keys(PAY_LABEL) as PayMethod[]).map((m) => (
              <label key={m} class="field" style="display:grid;grid-template-columns:110px minmax(0,1fr);gap:10px;align-items:center;color:var(--ink)"><span>{PAY_LABEL[m]}</span><MoneyInput value={pays[m]} onValue={(v) => setPays({ ...pays, [m]: v })} cur={cur} /></label>
            ))}
          </div>
          {debt > 0 && clientId && <Field label="Nasiya muddati"><input class="inp" type="date" value={toDateInput(due)} onInput={(e) => setDue(fromDateInput((e.target as HTMLInputElement).value) || due)} /></Field>}
          <Field label="Vaqti"><input class="inp" type="datetime-local" value={toLocalInput(at)} onInput={(e) => setAt(fromLocalInput((e.target as HTMLInputElement).value))} /></Field>
          <Field label="Izoh"><input class="inp" value={note} onInput={(e) => setNote((e.target as HTMLInputElement).value)} /></Field>
          {(grams > 0 || lowAfter.length > 0) && (
            <div class="panel tint stack" style="gap:4px">
              {grams > 0 && <Kv k="Jami og‘irligi" v={fmtKg(grams)} />}
              {lowAfter.length > 0 && <div class="small" style="font-weight:600">Sotuvdan keyin kam qoladi: {lowAfter.map((x) => `${x.p.name} (${fmtQ(x.p, x.left)})`).join(', ')}</div>}
            </div>
          )}
          <div class="panel" style="background:var(--pine);color:var(--pine-ink);border:0;position:sticky;bottom:calc(var(--nav-h) + 10px)">
            <Kv k="Mahsulotlar" v={fmtAmt(cur, itemsSum)} />
            {disc > 0 && <Kv k="Chegirma" v={'−' + fmtAmt(cur, disc)} />}
            <div class="row between" style="margin:8px 0"><span>Jami</span><b class="big" style="font-size:36px">{fmtAmt(cur, Math.max(0, total))}</b></div>
            {rr > 0 && total > 0 && <div class="small" style="text-align:right;margin-top:-6px;margin-bottom:6px">{fmtAmt(cur === 'UZS' ? 'USD' : 'UZS', convert(total, cur, cur === 'UZS' ? 'USD' : 'UZS', rr))}</div>}
            <Kv k="To‘landi" v={fmtAmt(cur, paid)} />
            <Kv k="Nasiyaga" v={fmtAmt(cur, Math.max(0, debt))} cls={debt > 0 ? 'debt' : ''} />
            {overLimit && <div class="small" style="font-weight:600;margin-top:6px">Nasiya chegarasidan oshadi: {fmtAmt('UZS', cl!.limit!)}</div>}
            <button class="btn pri lg block" style="margin-top:10px" disabled={busy} onClick={save}>{busy ? 'Saqlanmoqda…' : 'Sotuvni yakunlash'}</button>
            {err && <div class="small" style="margin-top:8px;font-weight:600">{err}</div>}
          </div>
        </section>
      </div>
    </Shell>
  );
}

export function receiptText(s: Sale): string {
  const st = settings.value;
  const lines = [st.brandName, `Sotuv: ${fmtDateTime(s.at)}`, `Mijoz: ${s.clientId ? maps.value.clients.get(s.clientId)?.name : s.clientName || 'Xaridor'}`, ''];
  for (const it of s.items) { const p = maps.value.products.get(it.productId); lines.push(`${p?.name || ''}: ${isGoods(p) ? fmtQ(p, it.dona) : `${it.dona} dona, ${fmtVol(it.vol, 3)}`}`, `  ${fmtAmt(s.cur, it.price)} / ${it.unit === 'q' ? unitOf(p) : UNIT_LABEL[it.unit]} = ${fmtAmt(s.cur, it.sum)}`); }
  const g = sum(s.items.map((it) => weightOf(maps.value.products.get(it.productId), it.dona)));
  if (g) lines.push(`Og‘irligi: ${fmtKg(g)}`);
  if (s.discount) lines.push(`Chegirma: −${fmtAmt(s.cur, s.discount)}`);
  lines.push(`JAMI: ${fmtAmt(s.cur, s.total)}`);
  for (const p of s.pays) lines.push(`${PAY_LABEL[p.method]}: ${fmtAmt(s.cur, p.amt)}`);
  if (s.debt) lines.push(`Nasiya: ${fmtAmt(s.cur, s.debt)}${s.due ? ` (muddat ${fmtDateTime(s.due).split(',')[0]})` : ''}`);
  lines.push('', `Chek: ${s.id.slice(0, 8).toUpperCase()}`);
  return lines.join('\n').replace(/ /g, ' ');
}

function SaleView({ id }: { id: string }) {
  const s = db.value.sales.find((x) => x.id === id);
  if (!s) return <Shell title="Sotuv"><Empty title="Sotuv topilmadi" /></Shell>;
  const r = role.value;
  const rets = live(db.value.returns).filter((x) => x.saleId === id);
  const doVoid = async () => {
    if (rets.length) { toast('Bu sotuvdan qaytarish bor. Avval qaytarishni bekor qiling.', true); return; }
    const reason = await ask({ title: 'Sotuvni bekor qilish', text: 'Sotuv o‘chirilmaydi: hisobdan chiqadi, mahsulot omborga, nasiya qarzdan qaytadi. Jurnalda qoladi.', input: 'Sababi', ok: 'Bekor qilish', danger: true });
    if (!reason) return;
    await voidDoc('sales', id, reason); await logEvent('bekor', `Sotuv bekor qilindi: ${fmtAmt(s.cur, s.total)}, ${reason}`); toast('Bekor qilindi');
  };
  const copy = async () => { try { await navigator.clipboard.writeText(receiptText(s)); toast('Chek nusxalandi'); } catch { toast('Nusxalab bo‘lmadi', true); } };
  return (
    <Shell title={`Sotuv ${s.id.slice(0, 6).toUpperCase()}`} sub={fmtDateTime(s.at)} actions={<button class="icon-btn" aria-label="Orqaga" onClick={() => back('sales')}><Icon name="chevL" /></button>}>
      {s.void && <div class="alert">Bekor qilingan: {s.voidReason}</div>}
      <div class="print-only"><h2>{settings.value.brandName}</h2></div>
      <div class="cols">
        <section class="stack" style="gap:0">
          <Kv k="Mijoz" v={s.clientId ? <a href={'#/clients/' + s.clientId}>{maps.value.clients.get(s.clientId)?.name}</a> : s.clientName || 'Oddiy xaridor'} />
          {s.items.map((it, i) => { const p = maps.value.products.get(it.productId); return <Kv key={i} k={`${p?.name || ''}: ${isGoods(p) ? fmtQ(p, it.dona) : `${it.dona} dona, ${fmtVol(it.vol, 3)}, ${fmtLen(it.len)}`}`} v={fmtAmt(s.cur, it.sum)} />; })}
          {s.discount > 0 && <Kv k="Chegirma" v={'−' + fmtAmt(s.cur, s.discount)} />}
          <div class="row between" style="padding:12px 0"><b>Jami</b><b class="big" style="font-size:34px">{fmtAmt(s.cur, s.total)}</b></div>
          {s.pays.map((p, i) => <Kv key={i} k={PAY_LABEL[p.method]} v={fmtAmt(s.cur, p.amt)} />)}
          <Kv k="Nasiya" v={fmtAmt(s.cur, s.debt)} cls={s.debt ? 'debt' : ''} />
          {s.due && s.debt > 0 && <Kv k="Muddat" v={fmtDateTime(s.due).split(',')[0]} />}
          <Kv k="Kurs" v={fmtRate(s.rate100)} />
          <Kv k="Ikkinchi valyutada" v={dual(s.cur, s.total, s.rate100)} />
          <Kv k="Sotuvchi" v={s.byName || ''} />
          {s.note && <Kv k="Izoh" v={s.note} />}
        </section>
        <section class="stack no-print">
          <button class="btn" onClick={() => window.print()}><Icon name="print" size={18} />Chop etish yoki PDF</button>
          <button class="btn" onClick={copy}><Icon name="copy" size={18} />Chekni nusxalash (Telegram uchun)</button>
          {can(r, 'returns') && !s.void && <button class="btn" onClick={() => go('returns/new?sale=' + s.id)}><Icon name="ret" size={18} />Qaytarish (vozvrat)</button>}
          {s.clientId && can(r, 'clientPays') && s.debt > 0 && <button class="btn pri" onClick={() => import('../ui/dialog').then((m) => m.openDialog('clientPay', { partyId: s.clientId }))}><Icon name="cash" size={18} />To‘lov qabul qilish</button>}
          {rets.length > 0 && <div><div class="muted small">Qaytarishlar</div>{rets.map((x) => <Kv key={x.id} k={fmtDateTime(x.at)} v={fmtAmt(x.cur, x.total)} />)}</div>}
          {isBoss(r) && !s.void && <button class="btn danger" onClick={doVoid}><Icon name="trash" size={18} />Sotuvni bekor qilish</button>}
        </section>
      </div>
    </Shell>
  );
}
