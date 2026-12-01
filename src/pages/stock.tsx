import { useState } from 'preact/hooks';
import { Shell } from '../ui/shell';
import { Seg, Empty, RangePick, useMore, ask, toast } from '../ui/kit';
import { Icon } from '../ui/icons';
import { db, voidDoc } from '../data/store';
import { role, logEvent } from '../data/auth';
import { can, isBoss } from '../data/perm';
import { maps } from '../ui/hooks';
import { openDialog } from '../ui/dialog';
import { productStock, loadStats, live, productPiece, lowStock, type StockRow } from '../domain/calc';
import { cogs } from '../domain/finance';
import { fmtVol, fmtLen, fmtInt, fmtUZS, fmtAmt, fmtScaled, sum } from '../lib/num';
import { isGoods, fmtQ, fmtKg, weightOf } from '../lib/units';
import { fmtDateTime, fmtRel, rangeOf } from '../lib/dates';
import { go, route, back } from '../ui/router';
import { raw, Raw } from '../lib/words';

type U = 'm3' | 'metr' | 'dona';
const show = (u: U, dona: number, piece: number, l: number) => u === 'm3' ? fmtVol(dona * piece) : u === 'metr' ? fmtLen(dona * l) : fmtInt(dona) + ' dona';

export function StockPage() {
  const pid = route.value.parts[1];
  if (pid) return <ProductLedger id={pid} />;
  const r = role.value;
  const d = db.value;
  const [u, setU] = useState<U>('m3');
  const [catF, setCatF] = useState('');
  const stock = productStock(d);
  const all = [...stock.values()].filter((s) => !s.product.del && (s.product.active || s.dona !== 0));
  const cats = [...new Set(all.map((s) => s.product.cat || 'Boshqa'))];
  const inCat = (s: StockRow) => !catF || (s.product.cat || 'Boshqa') === catF;
  const wood = all.filter((s) => !isGoods(s.product) && inCat(s)).sort((a, b) => b.vol - a.vol);
  const goods = all.filter((s) => isGoods(s.product) && inCat(s)).sort((a, b) => (a.product.cat || '').localeCompare(b.product.cat || '') || a.product.name.localeCompare(b.product.name));
  const boss = isBoss(r);
  const cg = boss ? cogs(d) : null;
  const ls = [...loadStats(d).values()].filter((s) => s.restVol > 0).sort((a, b) => a.load.at - b.load.at);
  const open = live(d.batches).filter((b) => b.status === 'open');
  const totalVol = sum(all.filter((s) => !isGoods(s.product)).map((s) => Math.max(0, s.vol)));
  const lowM3 = d.settings.find((x) => x.id === 'main')?.lowStockM3 || 0;
  const rawRest = sum(ls.map((s) => s.restVol));
  const lows = lowStock(d, stock);
  const rawLow = lowM3 > 0 && rawRest < lowM3 * 1e9;
  const lowIds = new Set(lows.map((x) => x.product.id));
  const rcpts = live(d.receipts).slice().reverse().slice(0, 8);
  return (
    <Shell title="Ombor va qoldiq" sub={`Yog‘och mahsuloti: ${fmtVol(totalVol)} · tovar: ${all.filter((s) => isGoods(s.product) && s.dona > 0).length} xil`}>
      <div class="row" style="gap:8px">
        {can(r, 'receipts') && <button class="btn pri" onClick={() => openDialog('receipt')}><Icon name="truck" size={18} />Tovar kirimi</button>}
        {can(r, 'adjusts') && <button class="btn" onClick={() => openDialog('adjust')}><Icon name="check" size={18} />Qoldiqni sanash</button>}
        {boss && <button class="btn ghost" onClick={() => openDialog('product', { goods: true })}><Icon name="plus" size={18} />Tovar qo‘shish</button>}
      </div>
      {(lows.length > 0 || rawLow) && (
        <div class="alert warn stack" style="gap:4px" role="alert">
          <b>Kam qolgan: {lows.length + (rawLow ? 1 : 0)} ta</b>
          {rawLow && <span>{Raw()}: {fmtVol(rawRest)} (chegara {fmtScaled(lowM3, 0)} m³)</span>}
          {lows.map((x) => <span key={x.product.id}>{x.product.name}: <b>{fmtQ(x.product, x.left)}</b> qoldi (chegara {fmtQ(x.product, x.min)})</span>)}
        </div>
      )}
      {cats.length > 1 && <Seg value={catF} onChange={setCatF} options={[['', 'Hammasi'], ...cats.map((c) => [c, c] as [string, string])]} label="Kategoriya" />}
      {(wood.length > 0 || !goods.length) && (
        <section class="stack" style="gap:8px">
          <div class="sec-h"><h2>Yog‘och mahsulotlari</h2><Seg small value={u} onChange={setU} options={[['m3', 'm³'], ['metr', 'metr'], ['dona', 'dona']]} label="O‘lchov birligi" /></div>
          {wood.length ? (
            <div class="tbl-wrap"><table class="tbl">
              <thead><tr><th>Mahsulot</th><th class="r">Qoldiq</th><th class="r desk">Kirim</th><th class="r desk">Sotildi</th>{boss && <th class="r">Qiymati</th>}</tr></thead>
              <tbody>{wood.map((s) => {
                const pv = productPiece(s.product);
                return (
                  <tr key={s.product.id} style="cursor:pointer" onClick={() => go('stock/' + s.product.id)}>
                    <td><b>{s.product.name}</b>{lowIds.has(s.product.id) && <span class="chip debt" style="margin-left:6px;height:22px">kam qoldi</span>}{s.dona < 0 && <span class="chip debt" style="margin-left:6px;height:22px">manfiy</span>}{s.product.cat && <div class="small muted">{s.product.cat}</div>}</td>
                    <td class="r"><b>{show(u, s.dona, pv, s.product.l)}</b></td>
                    <td class="r desk">{show(u, s.inDona + s.retDona, pv, s.product.l)}</td>
                    <td class="r desk">{show(u, s.soldDona, pv, s.product.l)}</td>
                    {boss && <td class="r">{fmtUZS(cg!.prodValue.get(s.product.id) || 0)}</td>}
                  </tr>
                );
              })}</tbody>
            </table></div>
          ) : <Empty title="Mahsulotlar yo‘q" text="Sozlamalarda mahsulotlarni o‘lchami bilan qo‘shing." action={boss && <button class="btn pri" onClick={() => openDialog('product')}>Mahsulot qo‘shish</button>} />}
        </section>
      )}
      {goods.length > 0 && (
        <section class="stack" style="gap:8px">
          <div class="sec-h"><h2>Qurilish mollari</h2></div>
          <div class="tbl-wrap"><table class="tbl">
            <thead><tr><th>Tovar</th><th class="r">Qoldiq</th><th class="r desk">Kirim</th><th class="r desk">Sotildi</th><th class="r desk">Og‘irligi</th>{boss && <th class="r">Qiymati</th>}</tr></thead>
            <tbody>{goods.map((s) => (
              <tr key={s.product.id} style="cursor:pointer" onClick={() => go('stock/' + s.product.id)}>
                <td><b>{s.product.name}</b>{lowIds.has(s.product.id) && <span class="chip debt" style="margin-left:6px;height:22px">kam qoldi</span>}{s.dona < 0 && <span class="chip debt" style="margin-left:6px;height:22px">manfiy</span>}<div class="small muted">{s.product.cat || 'Boshqa'}</div></td>
                <td class="r"><b>{fmtQ(s.product, s.dona)}</b></td>
                <td class="r desk">{fmtQ(s.product, s.inDona + s.retDona)}</td>
                <td class="r desk">{fmtQ(s.product, s.soldDona)}</td>
                <td class="r desk">{weightOf(s.product, Math.max(0, s.dona)) ? fmtKg(weightOf(s.product, Math.max(0, s.dona))) : '—'}</td>
                {boss && <td class="r">{fmtUZS(cg!.prodValue.get(s.product.id) || 0)}</td>}
              </tr>
            ))}</tbody>
          </table></div>
        </section>
      )}
      {rcpts.length > 0 && can(r, 'receipts', 'read') && r !== 'sotuvchi' && (
        <section class="stack" style="gap:8px">
          <div class="sec-h"><h2>Oxirgi kirimlar</h2></div>
          {rcpts.map((x) => <ReceiptRow key={x.id} id={x.id} />)}
        </section>
      )}
      <div class="cols">
        <section class="stack" style="gap:8px">
          <div class="sec-h"><h2>{Raw()} qoldig‘i</h2><b class="num">{fmtVol(rawRest)}</b></div>
          {ls.length ? ls.map((s) => (
            <button key={s.load.id} class="li" onClick={() => go('loads/' + s.load.id)}>
              <span class="t">{maps.value.suppliers.get(s.load.supplierId)?.name}, {s.load.species}</span><span class="v">{fmtVol(s.restVol)}</span>
              <span class="s">{fmtRel(s.load.at)}: {s.restCount} ta{s.restRows.length ? ` (${s.restRows.map((x) => `${x.d}×${x.n}`).join(', ')})` : ''}</span>
            </button>
          )) : <Empty title={`Omborda ${raw()} yo‘q`} />}
        </section>
        <section class="stack" style="gap:8px">
          <div class="sec-h"><h2>Arrada (jarayonda)</h2><b class="num bluec">{fmtVol(sum(open.map((b) => b.vol)))}</b></div>
          {open.length ? open.map((b) => <div key={b.id} class="li" style="cursor:default"><span class="t">{maps.value.machines.get(b.machineId)?.name}: {b.count} dona</span><span class="v bluec">{fmtVol(b.vol)}</span><span class="s">{fmtRel(b.at)}</span></div>) : <Empty title="Arrada partiya yo‘q" />}
        </section>
      </div>
    </Shell>
  );
}

/** Kirim qatori: ta’minotchi, nimalar, summa; egasi bekor qila oladi */
function ReceiptRow({ id }: { id: string }) {
  const x = db.value.receipts.find((r) => r.id === id)!;
  const pm = maps.value.products;
  const doVoid = async () => {
    const reason = await ask({ title: 'Kirimni bekor qilish', text: 'Kirim o‘chirilmaydi: hisobdan chiqadi va jurnalda qoladi. Mahsulot qoldig‘i kamayadi.', input: 'Sababi', ok: 'Bekor qilish', danger: true });
    if (!reason) return;
    await voidDoc('receipts', id, reason); await logEvent('bekor', `Tovar kirimi bekor qilindi: ${reason}`); toast('Bekor qilindi');
  };
  return (
    <div class={'li' + (x.void ? ' void' : '')} style="cursor:default">
      <span class="t">{(x.supplierId && maps.value.suppliers.get(x.supplierId)?.name) || 'Ta’minotchisiz'}</span><span class="v">{fmtAmt(x.cur, x.total)}</span>
      <span class="s">{fmtRel(x.at)}: {x.items.map((it) => `${pm.get(it.productId)?.name || ''} ${fmtQ(pm.get(it.productId), it.dona)}`).join('; ')}{x.total - x.paid > 0 ? ` · qarz ${fmtAmt(x.cur, x.total - x.paid)}` : ''}</span>
      <span class="vs">{x.void ? 'bekor' : isBoss(role.value) ? <button class="btn sm ghost danger" onClick={doVoid}>Bekor</button> : ''}</span>
    </div>
  );
}

/** Mahsulot harakati: boshlang‘ich + kirim − sotuv + qaytarish ± tuzatish = yakuniy */
function ProductLedger({ id }: { id: string }) {
  const d = db.value;
  const p = d.products.find((x) => x.id === id);
  const [range, setRange] = useState(rangeOf('month'));
  if (!p) return <Shell title="Mahsulot"><Empty title="Topilmadi" /></Shell>;
  type M = { t: number; kind: string; text: string; dona: number };
  const mv: M[] = [];
  for (const o of live(d.outputs)) if (o.productId === id) mv.push({ t: o.at, kind: 'Kirim', text: `Arradan: ${maps.value.machines.get(o.machineId)?.name || ''}`, dona: o.dona });
  for (const rc of live(d.receipts)) for (const it of rc.items) if (it.productId === id) mv.push({ t: rc.at, kind: 'Kirim', text: `Ta’minotchidan: ${(rc.supplierId && maps.value.suppliers.get(rc.supplierId)?.name) || '—'}`, dona: it.dona });
  for (const s of live(d.sales)) for (const it of s.items) if (it.productId === id) mv.push({ t: s.at, kind: 'Sotuv', text: s.clientId ? maps.value.clients.get(s.clientId)?.name || '' : s.clientName || 'Xaridor', dona: -it.dona });
  for (const rr of live(d.returns)) for (const it of rr.items) if (it.productId === id) mv.push({ t: rr.at, kind: 'Qaytarish', text: rr.clientId ? maps.value.clients.get(rr.clientId)?.name || '' : 'Xaridor', dona: it.dona });
  for (const a of live(d.adjusts)) if (a.productId === id) mv.push({ t: a.at, kind: 'Sanoq', text: a.reason, dona: a.dona || 0 });
  mv.sort((a, b) => a.t - b.t);
  const opening = sum(mv.filter((m) => m.t < range.from).map((m) => m.dona));
  const inR = mv.filter((m) => m.t >= range.from && m.t <= range.to);
  const inc = sum(inR.filter((m) => m.kind === 'Kirim').map((m) => m.dona));
  const sold = -sum(inR.filter((m) => m.kind === 'Sotuv').map((m) => m.dona));
  const ret = sum(inR.filter((m) => m.kind === 'Qaytarish').map((m) => m.dona));
  const adj = sum(inR.filter((m) => m.kind === 'Sanoq').map((m) => m.dona));
  const closing = opening + inc - sold + ret + adj;
  let run = opening;
  const rows = inR.map((m) => ({ ...m, bal: (run += m.dona) })).reverse();
  const [shown, more] = useMore(rows, 50);
  const pv = productPiece(p);
  const qt = (n: number) => (isGoods(p) ? fmtQ(p, n) : fmtInt(n));
  const sub = (n: number) => (isGoods(p) ? (weightOf(p, n) ? fmtKg(weightOf(p, n)) : '') : fmtVol(n * pv));
  return (
    <Shell title={p.name} sub="Ombor harakati" actions={<button class="icon-btn" aria-label="Orqaga" onClick={() => back('stock')}><Icon name="chevL" /></button>}>
      <RangePick value={range} onChange={setRange} />
      <div class="figs">
        <div class="fig"><span class="l">Boshlang‘ich</span><span class="b">{qt(opening)}</span><span class="n">{sub(opening)}</span></div>
        <div class="fig"><span class="l">+ Kirim</span><span class="b">{qt(inc)}</span><span class="n">{sub(inc)}</span></div>
        <div class="fig"><span class="l">− Sotildi</span><span class="b">{qt(sold)}</span><span class="n">{sub(sold)}</span></div>
        <div class="fig"><span class="l">+ Qaytdi ± sanoq</span><span class="b">{qt(ret + adj)}</span><span class="n">{sub(ret + adj)}</span></div>
        <div class="fig"><span class="l">= Yakuniy</span><span class="b">{qt(closing)}</span><span class="n">{sub(closing)}</span></div>
      </div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Vaqt</th><th>Amal</th><th class="r">{isGoods(p) ? 'Miqdor' : 'Dona'}</th><th class="r">Qoldiq</th></tr></thead>
        <tbody>{shown.map((m, i) => <tr key={i}><td class="nowrap">{fmtDateTime(m.t)}</td><td>{m.kind}: {m.text}</td><td class={'r ' + (m.dona < 0 ? 'debt' : 'okc')}>{m.dona > 0 ? '+' : ''}{qt(m.dona)}</td><td class="r"><b>{qt(m.bal)}</b></td></tr>)}</tbody></table></div>
      {!rows.length && <Empty title="Bu davrda harakat yo‘q" />}
      {more}
    </Shell>
  );
}
