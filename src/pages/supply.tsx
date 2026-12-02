/* Ta’minot bo‘limi: ta’minotchidan kelgan hamma narsa.
   - Tovar kirimi (qurilish mollari va sotib olingan mahsulot): miqdor, kirim narxi, to‘lov, qarz.
   - Yog‘och yuklari (Yuk qabul) ham shu yerda ko‘rinadi.
   Yangi kirim sahifasidan yangi tovar va yangi ta’minotchi qo‘shish mumkin. */
import { useState } from 'preact/hooks';
import { Shell } from '../ui/shell';
import { Field, NumInput, MoneyInput, Seg, Select, Picker, Empty, SearchBox, RangePick, useMore, toast, ask, Kv } from '../ui/kit';
import { Icon } from '../ui/icons';
import { db, put, voidDoc, uid } from '../data/store';
import { role, logEvent } from '../data/auth';
import { can, isBoss } from '../data/perm';
import { maps, rate, activeProducts } from '../ui/hooks';
import { openDialog } from '../ui/dialog';
import { go, back, route } from '../ui/router';
import { live, productStock } from '../domain/calc';
import { convert, fmtAmt, fmtUZS, fmtVol, mulDivRound, sum, type Cur } from '../lib/num';
import { isGoods, unitOf, decOf, fmtQ, fmtKg, weightOf } from '../lib/units';
import { fmtDateTime, fmtRel, rangeOf, toLocalInput, fromLocalInput } from '../lib/dates';
import { PAY_LABEL, type PayMethod } from '../data/types';
import { raw } from '../lib/words';

export function SupplyPage() {
  const sub = route.value.parts[1];
  if (sub === 'new') return <SupplyNew />;
  if (sub) return <SupplyView id={sub} />;
  return <SupplyList />;
}

function SupplyList() {
  const r = role.value;
  const d = db.value;
  const rr = rate.value;
  const [range, setRange] = useState(rangeOf('month'));
  const [q, setQ] = useState('');
  const ql = q.trim().toLowerCase();
  const pm = maps.value.products, sm = maps.value.suppliers;
  const inR = (t: number) => t >= range.from && t <= range.to;
  const rc = d.receipts.slice().reverse().filter((x) => inR(x.at) && (!ql || ((x.supplierId && sm.get(x.supplierId)?.name) || '').toLowerCase().includes(ql) || x.items.some((it) => (pm.get(it.productId)?.name || '').toLowerCase().includes(ql))));
  const loads = d.loads.slice().reverse().filter((l) => inR(l.at) && (!ql || (sm.get(l.supplierId)?.name || '').toLowerCase().includes(ql)));
  const liveR = rc.filter((x) => !x.void), liveL = loads.filter((x) => !x.void);
  const uzs = (a: number, c: Cur, r0: number) => convert(a, c, 'UZS', r0 || rr);
  const tot = sum(liveR.map((x) => uzs(x.total, x.cur, x.rate100))) + sum(liveL.map((x) => uzs(x.total, x.cur, x.rate100)));
  const paid = sum(liveR.map((x) => uzs(x.paid, x.cur, x.rate100))) + sum(liveL.map((x) => uzs(x.paid, x.cur, x.rate100)));
  const [shown, more] = useMore(rc, 30);
  return (
    <Shell title="Ta’minot (kirim)" sub={`${liveR.length} ta tovar kirimi, ${liveL.length} ta ${raw()} yuki`}
      actions={can(r, 'receipts') ? <button class="btn pri sm desk" onClick={() => go('supply/new')}><Icon name="plus" size={18} />Tovar kirimi</button> : null}>
      <div class="row" style="gap:8px">
        {can(r, 'receipts') && <button class="btn pri mob" onClick={() => go('supply/new')}><Icon name="plus" size={18} />Tovar kirimi</button>}
        {can(r, 'loads') && <button class="btn" onClick={() => go('loads/new')}><Icon name="truck" size={18} />Yuk qabul ({raw()})</button>}
        <button class="btn ghost" onClick={() => go('suppliers')}><Icon name="supply" size={18} />Ta’minotchilar</button>
      </div>
      <RangePick value={range} onChange={setRange} />
      <SearchBox value={q} onInput={setQ} placeholder="Ta’minotchi yoki mahsulot" />
      <div class="figs">
        <div class="fig"><span class="l">Kirim summasi</span><span class="b">{fmtUZS(tot)}</span><span class="n">tovar va {raw()}</span></div>
        <div class="fig"><span class="l">To‘landi</span><span class="b">{fmtUZS(paid)}</span></div>
        <div class="fig"><span class="l">Qarz qoldi</span><span class={'b' + (tot - paid > 0 ? ' debt' : '')}>{fmtUZS(tot - paid)}</span><span class="n">shu kirimlar bo‘yicha</span></div>
      </div>
      <section class="stack" style="gap:6px">
        <div class="sec-h"><h2>Tovar kirimlari</h2></div>
        {rc.length ? <div class="list">{shown.map((x) => (
          <button key={x.id} class={'li' + (x.void ? ' void' : '')} onClick={() => go('supply/' + x.id)}>
            <span class="t">{(x.supplierId && sm.get(x.supplierId)?.name) || 'Ta’minotchisiz'}</span><span class="v">{fmtAmt(x.cur, x.total)}</span>
            <span class="s">{fmtRel(x.at)}: {x.items.map((it) => `${pm.get(it.productId)?.name || ''} ${fmtQ(pm.get(it.productId), it.dona)}`).join('; ')}</span>
            <span class="vs">{x.void ? 'bekor' : x.total - x.paid > 0 ? <span class="debt">qarz {fmtAmt(x.cur, x.total - x.paid)}</span> : 'to‘langan'}</span>
          </button>
        ))}</div> : <Empty title="Bu davrda tovar kirimi yo‘q" text="Sement, mix, fanera kabi tovarlar kelganda kirim qiling: qoldiq oshadi, tannarx va ta’minotchi qarzi o‘zi hisoblanadi." action={can(r, 'receipts') && <button class="btn pri" onClick={() => go('supply/new')}>Tovar kirimi</button>} />}
        {more}
      </section>
      <section class="stack" style="gap:6px">
        <div class="sec-h"><h2>{raw()[0].toUpperCase() + raw().slice(1)} yuklari</h2>{can(r, 'loads', 'read') && <button class="btn sm" onClick={() => go('loads')}>Hammasi</button>}</div>
        {loads.length ? <div class="list">{loads.slice(0, 10).map((l) => (
          <button key={l.id} class={'li' + (l.void ? ' void' : '')} onClick={() => go('loads/' + l.id)}>
            <span class="t">{sm.get(l.supplierId)?.name || '—'}{l.truck ? `, ${l.truck}` : ''}</span><span class="v">{fmtAmt(l.cur, l.total)}</span>
            <span class="s">{fmtRel(l.at)}: {l.count} dona, {fmtVol(l.vol)}</span><span class="vs">{l.void ? 'bekor' : l.total - l.paid > 0 ? <span class="debt">qarz {fmtAmt(l.cur, l.total - l.paid)}</span> : 'to‘langan'}</span>
          </button>
        ))}</div> : <Empty title={`Bu davrda ${raw()} yuki yo‘q`} />}
      </section>
    </Shell>
  );
}

function SupplyView({ id }: { id: string }) {
  const r = role.value;
  const x = db.value.receipts.find((rc) => rc.id === id);
  if (!x) return <Shell title="Kirim"><Empty title="Topilmadi" /></Shell>;
  const pm = maps.value.products;
  const sup = x.supplierId ? maps.value.suppliers.get(x.supplierId) : undefined;
  const g = sum(x.items.map((it) => weightOf(pm.get(it.productId), it.dona)));
  const doVoid = async () => {
    const reason = await ask({ title: 'Kirimni bekor qilish', text: 'Kirim o‘chirilmaydi: hisobdan chiqadi va jurnalda qoladi. Mahsulot qoldig‘i kamayadi, ta’minotchi qarzi qaytadi.', input: 'Sababi', ok: 'Bekor qilish', danger: true });
    if (!reason) return;
    await voidDoc('receipts', id, reason); await logEvent('bekor', `Tovar kirimi bekor qilindi: ${reason}`); toast('Bekor qilindi');
  };
  return (
    <Shell title={sup?.name || 'Tovar kirimi'} sub={fmtDateTime(x.at)} actions={<button class="icon-btn" aria-label="Orqaga" onClick={() => back('supply')}><Icon name="chevL" /></button>}>
      {x.void && <div class="alert">Bekor qilingan: {x.voidReason}</div>}
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Mahsulot</th><th class="r">Miqdor</th><th class="r">Narx</th><th class="r">Summa</th></tr></thead>
        <tbody>{x.items.map((it, i) => { const p = pm.get(it.productId); return <tr key={i} style="cursor:pointer" onClick={() => go('products/' + it.productId)}><td>{p?.name || '—'}</td><td class="r">{fmtQ(p, it.dona)}</td><td class="r">{fmtAmt(x.cur, it.price)} / {unitOf(p)}</td><td class="r"><b>{fmtAmt(x.cur, it.sum)}</b></td></tr>; })}</tbody>
        <tfoot><tr><td>Jami</td><td /><td /><td class="r">{fmtAmt(x.cur, x.total)}</td></tr></tfoot></table></div>
      <section class="stack" style="gap:0">
        <Kv k="Ta’minotchi" v={sup ? sup.name : 'Ta’minotchisiz (to‘liq to‘langan)'} />
        <Kv k="To‘landi" v={`${fmtAmt(x.cur, x.paid)} (${PAY_LABEL[(x.payMethod || 'naqd') as PayMethod]})`} />
        <Kv k="Qarz qoldi" v={fmtAmt(x.cur, x.total - x.paid)} cls={x.total - x.paid > 0 ? 'debt' : ''} />
        {g > 0 && <Kv k="Og‘irligi" v={fmtKg(g)} />}
        {x.note && <Kv k="Izoh" v={x.note} />}
        <Kv k="Kiritdi" v={x.byName || ''} />
      </section>
      <div class="row">
        {sup && <button class="btn" onClick={() => go('suppliers/' + sup.id)}><Icon name="supply" size={18} />Ta’minotchi (akt sverka)</button>}
        {isBoss(r) && !x.void && <button class="btn danger" onClick={doVoid}><Icon name="trash" size={18} />Kirimni bekor qilish</button>}
      </div>
    </Shell>
  );
}

/* ---------- Yangi tovar kirimi ---------- */
interface RLine { key: string; productId: string; qty: number | null; price: number | null }
function SupplyNew() {
  const r = role.value;
  const q0 = route.value.q;
  const prods = activeProducts.value.slice().sort((a, b) => (isGoods(b) ? 1 : 0) - (isGoods(a) ? 1 : 0) || (a.cat || '').localeCompare(b.cat || '') || a.name.localeCompare(b.name));
  const rr = rate.value;
  const stock = productStock(db.value);
  const [supplierId, setSupplierId] = useState(q0.s && maps.value.suppliers.has(q0.s) ? q0.s : '');
  const [cur, setCur] = useState<Cur>('UZS');
  const defCost = (pid: string, c: Cur) => { const p = maps.value.products.get(pid); return p?.cost ? convert(p.cost, p.cur, c, rr) : null; };
  const first = (q0.p && maps.value.products.has(q0.p) ? q0.p : '') || prods.find((p) => isGoods(p))?.id || prods[0]?.id || '';
  const newLine = (pid = first): RLine => ({ key: uid(), productId: pid, qty: null, price: defCost(pid, cur) });
  const [lines, setLines] = useState<RLine[]>(() => [newLine()]);
  const [paid, setPaid] = useState<number | null>(null);
  const [method, setMethod] = useState<PayMethod>('naqd');
  const [at, setAt] = useState(Date.now());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const setLine = (k: string, patch: Partial<RLine>) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...patch } : l)));
  // asosiy miqdor: tovarda 1/1000 birlik, yog‘ochda dona; summa = narx × miqdor
  const calc = lines.map((l) => {
    const p = maps.value.products.get(l.productId);
    const base = p && l.qty && l.qty > 0 ? Math.round(l.qty) : 0;
    const sm = p && base && l.price !== null && l.price >= 0 ? (isGoods(p) ? mulDivRound(l.price, base, 1000) : l.price * base) : 0;
    return { l, p, base, sum: sm };
  });
  const total = calc.reduce((a, c) => a + c.sum, 0);
  const pd = paid ?? (supplierId ? 0 : total);
  const ok = calc.filter((c) => c.base > 0);
  const grams = sum(ok.map((c) => weightOf(c.p, c.base)));
  const err = !ok.length ? 'Mahsulot va miqdorni kiriting' : ok.some((c) => c.l.price === null || c.l.price < 0) ? 'Kirim narxini kiriting' : pd < 0 || pd > total ? 'To‘lov jami summadan oshmasin' : !supplierId && pd !== total ? 'Ta’minotchisiz kirimda to‘liq to‘lanadi (qarz yozib bo‘lmaydi)' : !rr ? 'Avval dollar kursini kiriting' : '';
  const save = async () => {
    if (err || busy) { if (err) toast(err, true); return; }
    setBusy(true);
    try {
      const items = ok.map((c) => ({ productId: c.l.productId, dona: c.base, price: c.l.price!, sum: c.sum }));
      const doc = await put('receipts', { at, ...(supplierId ? { supplierId } : {}), items, cur, total, rate100: rr, paid: pd, payMethod: method, note: note.trim() });
      toast(`Kirim saqlandi: ${items.length} xil, ${fmtAmt(cur, total)}`);
      go('supply/' + doc.id);
    } catch (e: any) { toast(e?.message || 'Xato', true); } finally { setBusy(false); }
  };
  // Yangi tovar: mahsulot oynasi ochiladi, saqlangach shu qatorga o‘zi tanlanadi
  const addProduct = (key: string) => openDialog('product', { goods: true, onSaved: (pid: string) => setLine(key, { productId: pid, qty: null, price: defCost(pid, cur) }) });
  const suppliers = live(db.value.suppliers).filter((x) => x.active !== false);
  const boss = isBoss(r);
  return (
    <Shell title="Tovar kirimi" sub="Ta’minotchidan kelgan mahsulot" actions={<button class="icon-btn" aria-label="Yopish" onClick={() => back('supply')}><Icon name="close" /></button>}>
      <div class="cols" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr))">
        <section class="stack">
          <Field label="Ta’minotchi" hint={supplierId ? 'To‘lanmagan qismi unga qarz bo‘lib yoziladi' : 'Tanlanmasa: to‘liq to‘langan kirim'}><Picker value={supplierId} onChange={(v) => { setSupplierId(v); setPaid(null); }} items={suppliers.map((x) => ({ id: x.id, name: x.name, sub: x.phone }))} placeholder="Nomini yozing" addLabel="Yangi ta’minotchi" onAdd={async (name) => { const d = await put('suppliers', { name, active: true }); setSupplierId(d.id); }} /></Field>
          <Field label="Valyuta"><Seg value={cur} onChange={(c) => { setCur(c); setLines((ls) => ls.map((l) => ({ ...l, price: defCost(l.productId, c) }))); setPaid(null); }} options={[['UZS', 'so‘m'], ['USD', '$']]} /></Field>
          {!prods.length && <Empty title="Mahsulot yo‘q" text="Avval tovar qo‘shing: nomi, birligi, narxi." action={boss && <button class="btn pri" onClick={() => openDialog('product', { goods: true })}>Tovar qo‘shish</button>} />}
          {prods.length > 0 && calc.map((c, i) => (
            <div key={c.l.key} class="panel stack line-ed" style="gap:8px">
              <div class="row between"><b>{i + 1}-mahsulot</b>{lines.length > 1 && <button class="icon-btn" style="width:36px;height:36px" aria-label="Qatorni o‘chirish" onClick={() => setLines((ls) => ls.filter((l) => l.key !== c.l.key))}><Icon name="trash" size={18} /></button>}</div>
              <div class="row" style="gap:6px;flex-wrap:nowrap">
                <div class="grow" style="min-width:0"><Select value={c.l.productId} onChange={(v) => setLine(c.l.key, { productId: v, qty: null, price: defCost(v, cur) })} options={prods.map((p) => [p.id, `${p.name}${p.cat ? ' · ' + p.cat : ''} (qoldiq ${fmtQ(p, stock.get(p.id)?.dona || 0)})`])} /></div>
                {boss && <button type="button" class="btn" title="Yangi tovar" aria-label="Yangi tovar qo‘shish" onClick={() => addProduct(c.l.key)}><Icon name="plus" size={18} />Yangi</button>}
              </div>
              <div class="grid2">
                <Field label="Miqdor">{isGoods(c.p) ? <NumInput key={c.l.productId} value={c.l.qty} onValue={(v) => setLine(c.l.key, { qty: v })} scale={3} maxDec={decOf(c.p)} unit={unitOf(c.p)} /> : <NumInput key={c.l.productId} value={c.l.qty} onValue={(v) => setLine(c.l.key, { qty: v })} unit="dona" />}</Field>
                <Field label={`Kirim narxi, 1 ${unitOf(c.p)}`}><MoneyInput value={c.l.price} onValue={(v) => setLine(c.l.key, { price: v })} cur={cur} /></Field>
              </div>
              {c.sum > 0 && <div class="small">Summa: <b>{fmtAmt(cur, c.sum)}</b>{c.p && c.p.price ? ` · sotuv narxi ${fmtAmt(c.p.cur, c.p.price)} / ${unitOf(c.p)}` : ''}{weightOf(c.p, c.base) ? ` · ${fmtKg(weightOf(c.p, c.base))}` : ''}</div>}
            </div>
          ))}
          {prods.length > 0 && <button class="btn" onClick={() => setLines((ls) => [...ls, newLine(prods.find((p) => !ls.some((l) => l.productId === p.id))?.id || first)])}><Icon name="plus" size={18} />Yana mahsulot</button>}
        </section>
        <section class="stack">
          <div class="grid2"><Field label="Hozir to‘landi"><MoneyInput value={pd} onValue={setPaid} cur={cur} /></Field><Field label="Usul"><Select value={method} onChange={(v) => setMethod(v as PayMethod)} options={Object.entries(PAY_LABEL) as any} /></Field></div>
          <Field label="Kirim vaqti"><input class="inp" type="datetime-local" value={toLocalInput(at)} onInput={(e) => setAt(fromLocalInput((e.target as HTMLInputElement).value))} /></Field>
          <Field label="Izoh"><input class="inp" value={note} placeholder="Masalan: faktura raqami" onInput={(e) => setNote((e.target as HTMLInputElement).value)} /></Field>
          {grams > 0 && <div class="panel tint"><Kv k="Jami og‘irligi" v={fmtKg(grams)} /></div>}
          <div class="panel" style="background:var(--pine);color:var(--pine-ink);border:0">
            <div class="row between"><span>Jami</span><b class="big" style="font-size:32px">{fmtAmt(cur, total)}</b></div>
            <Kv k="To‘landi" v={fmtAmt(cur, pd)} />
            {supplierId && total - pd > 0 && <Kv k="Ta’minotchiga qarz" v={fmtAmt(cur, total - pd)} cls="debt" />}
            <button class="btn pri lg block" style="margin-top:10px" disabled={busy} onClick={save}>{busy ? 'Saqlanmoqda…' : 'Kirimni saqlash'}</button>
            {err && ok.length > 0 && <div class="small" style="margin-top:8px;font-weight:600">{err}</div>}
          </div>
        </section>
      </div>
    </Shell>
  );
}
