import { useState } from 'preact/hooks';
import { Shell } from '../ui/shell';
import { Field, MoneyInput, Seg, Select, Stepper, Picker, Empty, useMore, toast, ask, Kv, NumInput } from '../ui/kit';
import { Icon } from '../ui/icons';
import { db, put, voidDoc } from '../data/store';
import { role, logEvent } from '../data/auth';
import { can, isBoss } from '../data/perm';
import { maps, rate, activeProducts } from '../ui/hooks';
import { live, lineSum, qtyFrom, productPiece } from '../domain/calc';
import { fmtAmt, fmtVol, convert, sum, type Cur } from '../lib/num';
import { fmtDateTime, fmtRel } from '../lib/dates';
import { PAY_LABEL, type PayMethod, type ReturnItem } from '../data/types';
import { go, back, route } from '../ui/router';
import { isGoods, unitOf, decOf, fmtQ } from '../lib/units';

export function ReturnsPage() {
  const sub = route.value.parts[1];
  if (sub === 'new') return <ReturnNew saleId={route.value.q.sale} />;
  return <ReturnList />;
}

function ReturnList() {
  const r = role.value;
  const list = db.value.returns.slice().reverse();
  const [shown, more] = useMore(list);
  const voidIt = async (id: string) => {
    const reason = await ask({ title: 'Qaytarishni bekor qilish', input: 'Sababi', ok: 'Bekor qilish', danger: true });
    if (!reason) return;
    await voidDoc('returns', id, reason); await logEvent('bekor', `Qaytarish bekor qilindi: ${reason}`); toast('Bekor qilindi');
  };
  return (
    <Shell title="Qaytarish (vozvrat)" actions={can(r, 'returns') ? <button class="btn pri sm" onClick={() => go('returns/new')}><Icon name="plus" size={18} />Qaytarish</button> : null}>
      <p class="muted" style="margin:0">Sotuv sahifasidan “Qaytarish” tugmasi bilan ochsangiz, mahsulot va narx o‘sha sotuvdan olinadi.</p>
      {!list.length && <Empty title="Qaytarish yo‘q" />}
      <div class="list">{shown.map((x) => (
        <div key={x.id} class={'li' + (x.void ? ' void' : '')} style="cursor:default">
          <span class="t">{x.clientId ? maps.value.clients.get(x.clientId)?.name : 'Oddiy xaridor'}</span><span class="v">{fmtAmt(x.cur, x.total)}</span>
          <span class="s">{fmtRel(x.at)}: {x.items.map((i) => { const p = maps.value.products.get(i.productId); return `${p?.name} ${fmtQ(p, i.dona)}`; }).join('; ')}{x.refund ? `, pul qaytarildi ${fmtAmt(x.cur, x.refund)}` : ''}</span>
          <span class="vs">{x.void ? 'bekor' : isBoss(r) ? <button class="btn sm ghost danger" onClick={() => voidIt(x.id)}>Bekor</button> : ''}</span>
        </div>
      ))}</div>
      {more}
    </Shell>
  );
}

function ReturnNew({ saleId }: { saleId?: string }) {
  const sale = saleId ? db.value.sales.find((s) => s.id === saleId && !s.void) : undefined;
  const already = new Map<string, number>();
  if (sale) for (const r of live(db.value.returns).filter((x) => x.saleId === sale.id)) for (const it of r.items) already.set(it.productId, (already.get(it.productId) || 0) + it.dona);
  const saleItems = sale ? sale.items.map((it) => ({ ...it, max: it.dona - (already.get(it.productId) || 0) })).filter((x) => x.max > 0) : [];
  const prods = activeProducts.value;
  const [clientId, setClientId] = useState(sale?.clientId || '');
  const [cur, setCur] = useState<Cur>(sale?.cur || 'UZS');
  const [qty, setQty] = useState<Record<string, number>>({});
  const [pid, setPid] = useState(prods[0]?.id || '');
  const [dona, setDona] = useState(0);
  const [gq, setGq] = useState<number | null>(null);   // tovar: miqdor 1/1000 birlikda
  const [price, setPrice] = useState<number | null>(null);
  const [refund, setRefund] = useState<number | null>(null);
  const [method, setMethod] = useState<PayMethod>('naqd');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  // Saqlangach sotuv chekiga o‘tiladi: o‘tish paytida "hammasi qaytarilgan" bo‘sh oynasi ko‘rinmasin
  const [saved, setSaved] = useState(false);
  let items: ReturnItem[] = [];
  if (sale) {
    items = saleItems.filter((it) => (qty[it.productId] || 0) > 0).map((it) => {
      const d = qty[it.productId];
      const q = { dona: d, vol: (it.vol / it.dona) * d, len: (it.len / it.dona) * d };
      return { productId: it.productId, dona: d, vol: q.vol, len: q.len, unit: it.unit, price: it.price, sum: lineSum(it.unit, it.price, q) };
    });
  } else {
    const p = maps.value.products.get(pid);
    const eff = price ?? (p ? convert(p.price, p.cur, cur, rate.value) : null);
    const base = isGoods(p) ? Math.round(gq || 0) : dona;
    if (p && base > 0 && eff !== null && eff >= 0) { const q = isGoods(p) ? { dona: base, vol: 0, len: 0 } : qtyFrom(p, 'dona', dona); items = [{ productId: pid, dona: base, vol: q.vol, len: q.len, unit: p.unit, price: eff, sum: lineSum(p.unit, eff, q) }]; }
  }
  const total = sum(items.map((i) => i.sum));
  const ref = refund ?? (clientId ? 0 : total);
  const err = !items.length ? 'Qaytariladigan mahsulot va sonini kiriting' : ref < 0 || ref > total ? 'Qaytariladigan pul summadan oshmasin' : !clientId && ref !== total ? 'Mijozsiz qaytarishda pul to‘liq qaytariladi' : '';
  const save = async () => {
    if (err || busy) { if (err) toast(err, true); return; }
    setBusy(true);
    try {
      setSaved(true);
      await put('returns', { clientId: clientId || null, saleId: sale?.id, items, cur, total, rate100: sale?.rate100 || rate.value, refund: ref, refundMethod: method, note: note.trim() });
      toast('Qaytarish saqlandi. Mahsulot omborga qaytdi.');
      go(sale ? 'sales/' + sale.id : 'returns');
    } catch (e: any) { setSaved(false); toast(e?.message || 'Xato', true); } finally { setBusy(false); }
  };
  return (
    <Shell title="Qaytarish" sub={sale ? `Sotuv ${fmtDateTime(sale.at)}` : 'Mahsulotni omborga qaytarish'} actions={<button class="icon-btn" aria-label="Yopish" onClick={() => back('returns')}><Icon name="close" /></button>}>
      <div class="cols">
        <section class="stack">
          {sale ? (
            <>
              <Kv k="Mijoz" v={sale.clientId ? maps.value.clients.get(sale.clientId)?.name : sale.clientName || 'Oddiy xaridor'} />
              {saleItems.length ? saleItems.map((it) => (
                <div key={it.productId} class="panel stack" style="gap:8px">
                  {(() => { const p = maps.value.products.get(it.productId); return (<>
                  <div class="row between"><b>{p?.name}</b><span class="small muted">qaytarish mumkin: {fmtQ(p, it.max)}</span></div>
                  {isGoods(p)
                    ? <NumInput value={qty[it.productId] ?? null} onValue={(v) => setQty({ ...qty, [it.productId]: Math.min(Math.round(v || 0), it.max) })} scale={3} maxDec={decOf(p)} unit={unitOf(p)} />
                    : <Stepper value={qty[it.productId] || 0} onValue={(v) => setQty({ ...qty, [it.productId]: Math.min(v, it.max) })} />}
                  <span class="small muted">Narx: {fmtAmt(sale.cur, it.price)} / {it.unit === 'q' ? unitOf(p) : it.unit === 'm3' ? 'm³' : it.unit}</span>
                  </>); })()}
                </div>
              )) : saved ? <Empty title="Qaytarish saqlandi" /> : <Empty title="Bu sotuvdagi hamma mahsulot qaytarilgan" action={<button class="btn" onClick={() => go('sales/' + sale.id)}>Sotuvga qaytish</button>} />}
            </>
          ) : (
            <>
              <Field label="Mijoz (ixtiyoriy)"><Picker value={clientId} onChange={setClientId} items={live(db.value.clients).map((c) => ({ id: c.id, name: c.name, sub: c.phone }))} placeholder="Mijoz ismi" /></Field>
              <Field label="Valyuta"><Seg value={cur} onChange={(c) => { setCur(c); setPrice(null); setRefund(null); }} options={[['UZS', 'so‘m'], ['USD', '$']]} /></Field>
              <Field label="Mahsulot"><Select value={pid} onChange={(v) => { setPid(v); setPrice(null); }} options={prods.map((p) => [p.id, p.name])} /></Field>
              {isGoods(maps.value.products.get(pid))
                ? <Field label="Miqdor"><NumInput value={gq} onValue={setGq} scale={3} maxDec={decOf(maps.value.products.get(pid))} unit={unitOf(maps.value.products.get(pid))} /></Field>
                : <Field label="Soni"><Stepper value={dona} onValue={setDona} /></Field>}
              {(() => { const p = maps.value.products.get(pid); return p ? <Field label={`Narx, 1 ${isGoods(p) ? unitOf(p) : p.unit === 'm3' ? 'm³' : p.unit}`} hint={`Ro‘yxatda: ${fmtAmt(p.cur, p.price)}`}><MoneyInput value={price ?? convert(p.price, p.cur, cur, rate.value)} onValue={setPrice} cur={cur} /></Field> : null; })()}
            </>
          )}
        </section>
        <section class="stack">
          <Field label="Pul qaytarildi" hint={clientId ? 'Qolgani mijoz qarzidan ayiriladi' : 'Mijozsiz: to‘liq qaytariladi'}><MoneyInput value={ref} onValue={setRefund} cur={cur} /></Field>
          <Field label="Qanday qaytarildi"><Select value={method} onChange={(v) => setMethod(v as PayMethod)} options={Object.entries(PAY_LABEL) as any} /></Field>
          <Field label="Sababi yoki izoh"><input class="inp" value={note} onInput={(e) => setNote((e.target as HTMLInputElement).value)} /></Field>
          <div class="panel tint stack" style="gap:2px">
            {items.map((i) => { const p = maps.value.products.get(i.productId); return <Kv key={i.productId} k={`${p?.name}: ${isGoods(p) ? fmtQ(p, i.dona) : `${i.dona} dona, ${fmtVol(i.vol, 3)}`}`} v={fmtAmt(cur, i.sum)} />; })}
            <Kv k="Jami qaytarish" v={fmtAmt(cur, total)} />
            {clientId && <Kv k="Qarzdan ayiriladi" v={fmtAmt(cur, total - ref)} />}
          </div>
          <button class="btn pri lg" disabled={busy || !!err} onClick={save}>Qaytarishni saqlash</button>
          {err && items.length > 0 && <div class="alert">{err}</div>}
        </section>
      </div>
    </Shell>
  );
}
