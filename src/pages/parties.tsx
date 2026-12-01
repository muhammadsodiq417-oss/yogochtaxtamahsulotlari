import { useState } from 'preact/hooks';
import { Shell } from '../ui/shell';
import { Empty, SearchBox, useMore, Seg, RangePick, Kv, toast, ask } from '../ui/kit';
import { Icon } from '../ui/icons';
import { db, update } from '../data/store';
import { role, logEvent } from '../data/auth';
import { can, isBoss } from '../data/perm';
import { rate, fmtBal, maps } from '../ui/hooks';
import { openDialog } from '../ui/dialog';
import { clientBalances, supplierBalances, live, balToUZS, overdue } from '../domain/calc';
import { fmtAmt, fmtUZS, fmtVol, sum, type Cur, fmtInt } from '../lib/num';
import { fmtDateTime, fmtDate, rangeOf } from '../lib/dates';
import { PAY_LABEL } from '../data/types';
import { go, back, route } from '../ui/router';
import { raw, Raw } from '../lib/words';
import { fmtQ, unitOf } from '../lib/units';

export function PartyList({ kind }: { kind: 'client' | 'supplier' }) {
  const id = route.value.parts[1];
  if (id) return <PartyView kind={kind} id={id} />;
  const isC = kind === 'client';
  const r = role.value;
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'debt' | 'name'>('debt');
  const rr = rate.value;
  const bals = isC ? clientBalances(db.value) : supplierBalances(db.value);
  const od = isC ? new Set(overdue(db.value).map((o) => o.clientId)) : new Set<string>();
  const ql = q.trim().toLowerCase();
  const all = (isC ? live(db.value.clients) : live(db.value.suppliers)) as any[];
  const list = all.filter((x) => !ql || x.name.toLowerCase().includes(ql) || (x.phone || '').includes(ql)).map((x) => ({ x, b: bals.get(x.id) || { UZS: 0, USD: 0 } })).sort((a, b) => sort === 'name' ? a.x.name.localeCompare(b.x.name) : balToUZS(b.b, rr) - balToUZS(a.b, rr));
  const [shown, more] = useMore(list);
  const totalDebt = sum(list.map((x) => Math.max(0, balToUZS(x.b, rr))));
  const title = isC ? 'Mijozlar' : 'Ta’minotchilar';
  const canAdd = can(r, isC ? 'clients' : 'suppliers');
  return (
    <Shell title={title} sub={`${all.length} ta, ${isC ? 'qarzi' : 'bizning qarz'}: ${fmtUZS(totalDebt)}`} actions={canAdd ? <button class="btn pri sm" onClick={() => openDialog(kind)}><Icon name="plus" size={18} />Qo‘shish</button> : null}>
      <div class="row"><SearchBox value={q} onInput={setQ} placeholder="Ism yoki telefon" /><Seg small value={sort} onChange={setSort} options={[['debt', 'Qarz bo‘yicha'], ['name', 'Ism bo‘yicha']]} /></div>
      {!all.length && <Empty title={isC ? 'Mijozlar bazasi bo‘sh' : 'Ta’minotchilar yo‘q'} action={canAdd && <button class="btn pri" onClick={() => openDialog(kind)}>Qo‘shish</button>} />}
      <div class="list">{shown.map(({ x, b }) => (
        <button key={x.id} class="li" onClick={() => go((isC ? 'clients/' : 'suppliers/') + x.id)}>
          <span class="t">{x.name}</span><span class={'v' + (b.UZS > 0 || b.USD > 0 ? ' debt' : '')}>{fmtBal(b, '—')}</span>
          <span class="s">{x.phone || ''}{od.has(x.id) ? ' · muddati o‘tgan' : ''}</span>
        </button>
      ))}</div>
      {more}
    </Shell>
  );
}

interface Row { t: number; text: string; cur: Cur; plus: number; minus: number; id: string }

function PartyView({ kind, id }: { kind: 'client' | 'supplier'; id: string }) {
  const isC = kind === 'client';
  const d = db.value;
  const x: any = (isC ? d.clients : d.suppliers).find((c) => c.id === id);
  const r = role.value;
  const [range, setRange] = useState(rangeOf('month'));
  const [cur, setCur] = useState<Cur>('UZS');
  if (!x) return <Shell title={isC ? 'Mijoz' : 'Ta’minotchi'}><Empty title="Topilmadi" /></Shell>;
  const b = (isC ? clientBalances(d) : supplierBalances(d)).get(id) || { UZS: 0, USD: 0 };
  const rows: Row[] = [];
  if (isC) {
    for (const s of live(d.sales)) if (s.clientId === id) rows.push({ t: s.at, id: s.id, cur: s.cur, plus: s.total, minus: s.total - s.debt, text: `Sotuv: ${s.items.length} xil mahsulot${s.total !== s.debt ? `, to‘landi ${fmtAmt(s.cur, s.total - s.debt)}` : ''}` });
    for (const rt of live(d.returns)) if (rt.clientId === id) rows.push({ t: rt.at, id: rt.id, cur: rt.cur, plus: rt.refund, minus: rt.total, text: `Qaytarish${rt.refund ? `, pul qaytarildi ${fmtAmt(rt.cur, rt.refund)}` : ''}` });
    for (const p of live(d.clientPays)) if (p.clientId === id) rows.push({ t: p.at, id: p.id, cur: p.applyCur, plus: 0, minus: p.applyAmt, text: `To‘lov: ${fmtAmt(p.cur, p.amt)} (${PAY_LABEL[p.method]})${p.note ? ', ' + p.note : ''}` });
  } else {
    for (const l of live(d.loads)) if (l.supplierId === id) rows.push({ t: l.at, id: l.id, cur: l.cur, plus: l.total, minus: l.paid, text: `Yuk: ${l.count} dona ${raw()}, ${fmtVol(l.vol)}${l.paid ? `, to‘landi ${fmtAmt(l.cur, l.paid)}` : ''}` });
    for (const r of live(d.receipts)) if (r.supplierId === id) rows.push({ t: r.at, id: r.id, cur: r.cur, plus: r.total, minus: r.paid, text: `Tovar kirimi: ${r.items.map((it) => `${maps.value.products.get(it.productId)?.name || ''} ${fmtQ(maps.value.products.get(it.productId), it.dona)}`).join(', ')}${r.paid ? `, to‘landi ${fmtAmt(r.cur, r.paid)}` : ''}` });
    for (const p of live(d.supplierPays)) if (p.supplierId === id) rows.push({ t: p.at, id: p.id, cur: p.applyCur, plus: 0, minus: p.applyAmt, text: `To‘lov: ${fmtAmt(p.cur, p.amt)} (${PAY_LABEL[p.method]})${p.note ? ', ' + p.note : ''}` });
  }
  const mine = rows.filter((r0) => r0.cur === cur).sort((a, b2) => a.t - b2.t);
  const opening = sum(mine.filter((m) => m.t < range.from).map((m) => m.plus - m.minus));
  let run = opening;
  const inR = mine.filter((m) => m.t >= range.from && m.t <= range.to).map((m) => ({ ...m, bal: (run += m.plus - m.minus) }));
  const closing = run;
  const deactivate = async () => {
    if (b.UZS || b.USD) { toast('Qarzi bor yozuvni o‘chirib bo‘lmaydi', true); return; }
    if (!(await ask({ title: 'Ro‘yxatdan olib tashlash', text: `${x.name} ro‘yxatdan yashiriladi. Tarix saqlanadi.`, ok: 'Olib tashlash', danger: true }))) return;
    await update(isC ? 'clients' : 'suppliers', id, { del: true, active: false }); await logEvent('tahrir', `Olib tashlandi: ${x.name}`); back(isC ? 'clients' : 'suppliers');
  };
  return (
    <Shell title={x.name} sub={x.phone || (isC ? 'Mijoz' : 'Ta’minotchi')} actions={<button class="icon-btn" aria-label="Orqaga" onClick={() => back(isC ? 'clients' : 'suppliers')}><Icon name="chevL" /></button>}>
      <div class="figs">
        <div class="fig"><span class="l">{isC ? 'Mijoz qarzi' : 'Bizning qarzimiz'}</span><span class={'b' + (b.UZS > 0 || b.USD > 0 ? ' debt' : '')}>{fmtBal(b)}</span><span class="n">{b.UZS < 0 || b.USD < 0 ? 'Manfiy: oldindan to‘langan' : ''}</span></div>
        {isC && x.limit ? <div class="fig"><span class="l">Nasiya chegarasi</span><span class="b">{fmtUZS(x.limit)}</span></div> : null}
      </div>
      <div class="row no-print">
        {isC && can(r, 'clientPays') && <button class="btn pri" onClick={() => openDialog('clientPay', { partyId: id })}><Icon name="cash" size={18} />To‘lov qabul qilish</button>}
        {!isC && can(r, 'supplierPays') && <button class="btn pri" onClick={() => openDialog('supplierPay', { partyId: id })}><Icon name="cash" size={18} />To‘lov qilish</button>}
        {!isC && can(r, 'receipts') && <button class="btn" onClick={() => go('supply/new?s=' + id)}><Icon name="download" size={18} />Tovar kirimi</button>}
        {!isC && can(r, 'loads') && <button class="btn" onClick={() => go('loads/new?s=' + id)}><Icon name="truck" size={18} />Yuk qabul</button>}
        {isC && can(r, 'sales') && <button class="btn" onClick={() => go('sales/new')}><Icon name="sale" size={18} />Sotuv</button>}
        {can(r, isC ? 'clients' : 'suppliers') && <button class="btn" onClick={() => openDialog(kind, { id })}><Icon name="edit" size={18} />Tahrirlash</button>}
        <button class="btn" onClick={() => window.print()}><Icon name="print" size={18} />Akt sverka (PDF)</button>
        {isBoss(r) && <button class="btn ghost danger" onClick={deactivate}>Olib tashlash</button>}
      </div>
      {x.address && <Kv k="Manzil" v={x.address} />}
      {x.note && <Kv k="Izoh" v={x.note} />}
      {!isC && <SupplierGoods id={id} />}
      <section class="stack">
        <div class="sec-h"><h2>Hisob-kitob (akt sverka)</h2><Seg small value={cur} onChange={setCur} options={[['UZS', 'so‘m'], ['USD', '$']]} /></div>
        <RangePick value={range} onChange={setRange} />
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>Sana</th><th>Amal</th><th class="r">{isC ? 'Qarz +' : 'Qarzimiz +'}</th><th class="r">To‘landi −</th><th class="r">Qoldiq</th></tr></thead>
          <tbody>
            <tr><td colSpan={4}><b>Boshlang‘ich qoldiq, {fmtDate(range.from)}</b></td><td class="r"><b>{fmtAmt(cur, opening)}</b></td></tr>
            {inR.map((m) => <tr key={m.id + m.t}><td class="nowrap">{fmtDateTime(m.t)}</td><td>{m.text}</td><td class="r">{m.plus ? fmtAmt(cur, m.plus) : ''}</td><td class="r">{m.minus ? fmtAmt(cur, m.minus) : ''}</td><td class="r">{fmtAmt(cur, m.bal)}</td></tr>)}
          </tbody>
          <tfoot><tr><td colSpan={2}>Yakuniy qoldiq</td><td class="r">{fmtAmt(cur, sum(inR.map((m) => m.plus)))}</td><td class="r">{fmtAmt(cur, sum(inR.map((m) => m.minus)))}</td><td class="r">{fmtAmt(cur, closing)}</td></tr></tfoot>
        </table></div>
      </section>
    </Shell>
  );
}

/** Ta’minotchidan olingan mahsulotlar: jami miqdor, oxirgi narx va sana; yog‘och yuklari jamlanmasi */
function SupplierGoods({ id }: { id: string }) {
  const d = db.value;
  const pm = maps.value.products;
  const by = new Map<string, { q: number; sum: number; n: number; last: number; price: number; cur: Cur }>();
  for (const rc of live(d.receipts)) if (rc.supplierId === id) for (const it of rc.items) {
    const x = by.get(it.productId) || { q: 0, sum: 0, n: 0, last: 0, price: 0, cur: rc.cur };
    x.q += it.dona; x.n++;
    if (rc.at >= x.last) { x.last = rc.at; x.price = it.price; x.cur = rc.cur; }
    by.set(it.productId, x);
  }
  const loads = live(d.loads).filter((l) => l.supplierId === id);
  const rows = [...by.entries()].sort((a, b) => b[1].last - a[1].last);
  if (!rows.length && !loads.length) return null;
  return (
    <section class="stack" style="gap:6px">
      <div class="sec-h"><h2>Shu ta’minotchidan olingan mahsulotlar</h2></div>
      {rows.length > 0 && <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Mahsulot</th><th class="r">Jami olingan</th><th class="r">Oxirgi narx</th><th class="r">Oxirgi kirim</th></tr></thead>
        <tbody>{rows.map(([pid, x]) => { const p = pm.get(pid); return <tr key={pid} style="cursor:pointer" onClick={() => go('products/' + pid)}><td>{p?.name || '—'}{p?.cat ? <div class="small muted">{p.cat}</div> : null}</td><td class="r">{fmtQ(p, x.q)}<div class="small muted">{x.n} marta</div></td><td class="r">{fmtAmt(x.cur, x.price)} / {unitOf(p)}</td><td class="r nowrap">{fmtDate(x.last)}</td></tr>; })}</tbody></table></div>}
      {loads.length > 0 && <div class="kv"><span>{raw()[0].toUpperCase() + raw().slice(1)} yuklari: {loads.length} ta, {fmtInt(sum(loads.map((l) => l.count)))} dona</span><b>{fmtVol(sum(loads.map((l) => l.vol)))}</b></div>}
    </section>
  );
}

export function DebtsPage() {
  const [tab, setTab] = useState<'c' | 's' | 'o'>('c');
  const rr = rate.value;
  const r = role.value;
  const cb = [...clientBalances(db.value).entries()].filter(([, b]) => b.UZS > 0 || b.USD > 0).sort((a, b) => balToUZS(b[1], rr) - balToUZS(a[1], rr));
  const sb = isBoss(r) ? [...supplierBalances(db.value).entries()].filter(([, b]) => b.UZS > 0 || b.USD > 0).sort((a, b) => balToUZS(b[1], rr) - balToUZS(a[1], rr)) : [];
  const od = overdue(db.value);
  const cm = new Map(db.value.clients.map((c) => [c.id, c])), sm = new Map(db.value.suppliers.map((c) => [c.id, c]));
  const tc = sum(cb.map(([, b]) => balToUZS(b, rr))), ts = sum(sb.map(([, b]) => balToUZS(b, rr)));
  return (
    <Shell title="Nasiya va qarzlar">
      <div class="figs">
        <div class="fig"><span class="l">Mijozlar bizga qarz</span><span class="b debt">{fmtUZS(tc)}</span><span class="n">{cb.length} mijoz</span></div>
        {isBoss(r) && <div class="fig"><span class="l">Biz ta’minotchilarga</span><span class="b">{fmtUZS(ts)}</span><span class="n">{sb.length} ta</span></div>}
        <div class="fig"><span class="l">Muddati o‘tgan</span><span class="b debt">{od.length}</span><span class="n">sotuv</span></div>
      </div>
      <Seg value={tab} onChange={setTab} options={isBoss(r) ? [['c', 'Mijozlar'], ['o', 'Muddati o‘tgan'], ['s', 'Ta’minotchilar']] : [['c', 'Mijozlar'], ['o', 'Muddati o‘tgan']]} />
      {tab === 'c' && (cb.length ? <div class="list">{cb.map(([id, b]) => <button key={id} class="li" onClick={() => go('clients/' + id)}><span class="t">{cm.get(id)?.name}</span><span class="v debt">{fmtBal(b)}</span><span class="s">{cm.get(id)?.phone || ''}</span></button>)}</div> : <Empty title="Mijozlarda qarz yo‘q" />)}
      {tab === 's' && (sb.length ? <div class="list">{sb.map(([id, b]) => <button key={id} class="li" onClick={() => go('suppliers/' + id)}><span class="t">{sm.get(id)?.name}</span><span class="v">{fmtBal(b)}</span></button>)}</div> : <Empty title="Ta’minotchilarga qarz yo‘q" />)}
      {tab === 'o' && (od.length ? <div class="list">{od.map((o) => <button key={o.saleId} class="li" onClick={() => go('sales/' + o.saleId)}><span class="t">{cm.get(o.clientId)?.name}</span><span class="v debt">{fmtAmt(o.cur, o.left)}</span><span class="s debt">Muddat: {fmtDate(o.due)}</span></button>)}</div> : <Empty title="Muddati o‘tgan nasiya yo‘q" />)}
    </Shell>
  );
}
