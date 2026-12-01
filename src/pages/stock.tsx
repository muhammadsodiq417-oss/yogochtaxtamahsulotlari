import { useState } from 'preact/hooks';
import { Shell } from '../ui/shell';
import { Seg, Empty, RangePick, useMore } from '../ui/kit';
import { Icon } from '../ui/icons';
import { db } from '../data/store';
import { role } from '../data/auth';
import { can, isBoss } from '../data/perm';
import { maps } from '../ui/hooks';
import { openDialog } from '../ui/dialog';
import { productStock, loadStats, live, productPiece } from '../domain/calc';
import { cogs } from '../domain/finance';
import { fmtVol, fmtLen, fmtInt, fmtUZS, sum } from '../lib/num';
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
  const st = [...productStock(d).values()].filter((s) => !s.product.del && (s.product.active || s.dona !== 0)).sort((a, b) => b.vol - a.vol);
  const boss = isBoss(r);
  const cg = boss ? cogs(d) : null;
  const ls = [...loadStats(d).values()].filter((s) => s.restVol > 0).sort((a, b) => a.load.at - b.load.at);
  const open = live(d.batches).filter((b) => b.status === 'open');
  const totalVol = sum(st.map((s) => Math.max(0, s.vol)));
  const low = d.settings.find((x) => x.id === 'main')?.lowStockM3 || 0;
  return (
    <Shell title="Ombor va qoldiq" sub={`Tayyor mahsulot: ${fmtVol(totalVol)}`}>
      <div class="row between">
        <Seg value={u} onChange={setU} options={[['m3', 'm³'], ['metr', 'metr'], ['dona', 'dona']]} label="O‘lchov birligi" />
        {can(r, 'adjusts') && <button class="btn" onClick={() => openDialog('adjust')}><Icon name="check" size={18} />Qoldiqni sanash</button>}
      </div>
      <section class="stack" style="gap:8px">
        <div class="sec-h"><h2>Tayyor mahsulot</h2></div>
        {st.length ? (
          <div class="tbl-wrap"><table class="tbl">
            <thead><tr><th>Mahsulot</th><th class="r">Qoldiq</th><th class="r desk">Kirim</th><th class="r desk">Sotildi</th>{boss && <th class="r">Qiymati</th>}</tr></thead>
            <tbody>{st.map((s) => {
              const pv = productPiece(s.product);
              const isLow = low > 0 && s.vol < low * 1e9;
              return (
                <tr key={s.product.id} style="cursor:pointer" onClick={() => go('stock/' + s.product.id)}>
                  <td><b>{s.product.name}</b>{isLow && <span class="chip debt" style="margin-left:6px;height:22px">kam qoldi</span>}{s.dona < 0 && <span class="chip debt" style="margin-left:6px;height:22px">manfiy</span>}</td>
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
      <div class="cols">
        <section class="stack" style="gap:8px">
          <div class="sec-h"><h2>{Raw()} qoldig‘i</h2><b class="num">{fmtVol(sum(ls.map((s) => s.restVol)))}</b></div>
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

/** Mahsulot harakati: boshlang‘ich + kirim − sotuv + qaytarish ± tuzatish = yakuniy */
function ProductLedger({ id }: { id: string }) {
  const d = db.value;
  const p = d.products.find((x) => x.id === id);
  const [range, setRange] = useState(rangeOf('month'));
  if (!p) return <Shell title="Mahsulot"><Empty title="Topilmadi" /></Shell>;
  type M = { t: number; kind: string; text: string; dona: number };
  const mv: M[] = [];
  for (const o of live(d.outputs)) if (o.productId === id) mv.push({ t: o.at, kind: 'Kirim', text: `Arradan: ${maps.value.machines.get(o.machineId)?.name || ''}`, dona: o.dona });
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
  return (
    <Shell title={p.name} sub="Ombor harakati" actions={<button class="icon-btn" aria-label="Orqaga" onClick={() => back('stock')}><Icon name="chevL" /></button>}>
      <RangePick value={range} onChange={setRange} />
      <div class="figs">
        <div class="fig"><span class="l">Boshlang‘ich</span><span class="b">{fmtInt(opening)}</span><span class="n">{fmtVol(opening * pv)}</span></div>
        <div class="fig"><span class="l">+ Kirim</span><span class="b">{fmtInt(inc)}</span><span class="n">{fmtVol(inc * pv)}</span></div>
        <div class="fig"><span class="l">− Sotildi</span><span class="b">{fmtInt(sold)}</span><span class="n">{fmtVol(sold * pv)}</span></div>
        <div class="fig"><span class="l">+ Qaytdi ± sanoq</span><span class="b">{fmtInt(ret + adj)}</span><span class="n">{fmtVol((ret + adj) * pv)}</span></div>
        <div class="fig"><span class="l">= Yakuniy</span><span class="b">{fmtInt(closing)}</span><span class="n">{fmtVol(closing * pv)}</span></div>
      </div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Vaqt</th><th>Amal</th><th class="r">Dona</th><th class="r">Qoldiq</th></tr></thead>
        <tbody>{shown.map((m, i) => <tr key={i}><td class="nowrap">{fmtDateTime(m.t)}</td><td>{m.kind}: {m.text}</td><td class={'r ' + (m.dona < 0 ? 'debt' : 'okc')}>{m.dona > 0 ? '+' : ''}{fmtInt(m.dona)}</td><td class="r"><b>{fmtInt(m.bal)}</b></td></tr>)}</tbody></table></div>
      {!rows.length && <Empty title="Bu davrda harakat yo‘q" />}
      {more}
    </Shell>
  );
}
