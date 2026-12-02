/* Mahsulotlar bo‘limi: hamma mahsulot bir joyda — arradan chiqadigan yog‘och mahsulotlari va sotib olinadigan tovarlar.
   Qo‘shish, tahrirlash, yashirish, kategoriyalar; har mahsulot sahifasida qoldiq, narx, kirim va sotuv tarixi. */
import { useState } from 'preact/hooks';
import { Shell } from '../ui/shell';
import { Empty, Seg, SearchBox, Kv, toast } from '../ui/kit';
import { Icon } from '../ui/icons';
import { db, update } from '../data/store';
import { role, logEvent } from '../data/auth';
import { can, isBoss } from '../data/perm';
import { maps, categories } from '../ui/hooks';
import { openDialog } from '../ui/dialog';
import { go, back, route } from '../ui/router';
import { live, productStock, productPiece, lowStock } from '../domain/calc';
import { cogs } from '../domain/finance';
import { fmtAmt, fmtUZS, fmtVol, fmtLen, fmtInt, mulDivRound, convert, sum } from '../lib/num';
import { isGoods, unitOf, fmtQ, fmtKg, weightOf, gramPerUnit } from '../lib/units';
import { fmtDateTime, startOfMonth } from '../lib/dates';
import { rate } from '../ui/hooks';
import { ListEditor } from './settings';
import type { Product } from '../data/types';
import { PIcon } from './sales';
import { LotWarnings } from '../ui/lotWarn';
import { lotState, lotPrice, lotUnitCost } from '../domain/lots';

export function ProductsPage() {
  const id = route.value.parts[1];
  if (id) return <ProductView id={id} />;
  return <ProductList />;
}

const payUnit = (u: string) => (u === 'm3' ? 'm³' : u === 'metr' ? '1 metr' : u);
const sawPayTxt = (p: Product) => (p.sawPay?.rate ? `arrachiga ${fmtUZS(p.sawPay.rate)} / ${payUnit(p.sawPay.unit)}` : 'arrachi haqi belgilanmagan');
const sizeTxt = (p: Product) => (isGoods(p) ? `${p.spec ? p.spec + ', ' : ''}birligi: ${unitOf(p)}${gramPerUnit(p) && p.gunit !== 'kg' && p.gunit !== 'tonna' ? `, 1 ${unitOf(p)} = ${fmtKg(gramPerUnit(p))}` : ''}` : `${p.t}×${p.w}×${p.l} mm${p.species ? ', ' + p.species : ''}`);

function ProductList() {
  const r = role.value;
  const boss = isBoss(r);
  const d = db.value;
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'' | 'wood' | 'goods'>('');
  const [cat, setCat] = useState('');
  const [hidden, setHidden] = useState(false);
  const stock = productStock(d);
  const cg = boss ? cogs(d) : null;
  const lows = new Set(lowStock(d, stock).map((x) => x.product.id));
  const all = d.products.filter((p) => !p.del && !p.void);
  const ql = q.trim().toLowerCase();
  const list = all.filter((p) => (hidden ? p.active === false : p.active !== false) && (!kind || (kind === 'goods') === isGoods(p)) && (!cat || (p.cat || 'Boshqa') === cat) && (!ql || `${p.name} ${p.spec || ''} ${p.cat || ''}`.toLowerCase().includes(ql)));
  const cats = [...new Set(all.filter((p) => p.active !== false).map((p) => p.cat || 'Boshqa'))];
  const groups = new Map<string, Product[]>();
  for (const p of list.slice().sort((a, b) => a.name.localeCompare(b.name))) { const k = p.cat || 'Boshqa'; groups.set(k, [...(groups.get(k) || []), p]); }
  const nWood = all.filter((p) => p.active !== false && !isGoods(p)).length, nGoods = all.filter((p) => p.active !== false && isGoods(p)).length;
  const nHidden = all.filter((p) => p.active === false).length;
  const ls = lotState(d);
  const multi = new Map([...ls.lots.entries()].map(([pid, a]) => [pid, a.filter((l) => l.qty > 0).length] as [string, number]).filter(([, n]) => n > 1));
  const avgCost = (p: Product) => { if (!cg) return 0; const v = cg.prodValue.get(p.id) || 0, qy = cg.prodQty.get(p.id) || 0; return qy > 0 ? (isGoods(p) ? mulDivRound(v, 1000, qy) : Math.round(v / qy)) : 0; };
  return (
    <Shell title="Mahsulotlar" sub={`${nWood + nGoods} xil: yog‘och mahsuloti ${nWood}, qurilish mollari ${nGoods}`}
      actions={boss ? <div class="row" style="gap:6px"><button class="btn pri sm" onClick={() => openDialog('product')}><Icon name="plus" size={18} />Mahsulot</button><button class="btn sm" onClick={() => openDialog('product', { goods: true })}><Icon name="plus" size={18} />Tovar</button></div> : null}>
      <div class="row" style="gap:8px"><SearchBox value={q} onInput={setQ} placeholder="Nomi yoki kategoriya" /></div>
      <Seg value={kind} onChange={setKind} options={[['', 'Hammasi'], ['wood', 'Yog‘och mahsuloti'], ['goods', 'Qurilish mollari']]} label="Turi" />
      {cats.length > 1 && <Seg small value={cat} onChange={setCat} options={[['', 'Hamma kategoriya'], ...cats.map((c) => [c, c] as [string, string])]} label="Kategoriya" />}
      {lows.size > 0 && !hidden && <div class="alert warn">Kam qolgan: {[...lows].map((x) => d.products.find((p) => p.id === x)?.name).join(', ')}</div>}
      {!list.length && <Empty title={hidden ? 'Yashirilgan mahsulot yo‘q' : all.length ? 'Topilmadi' : 'Hali mahsulot yo‘q'} text={all.length ? undefined : 'Arradan chiqadigan taxta, brus kabi mahsulotlarni (o‘lchami bilan) va sotib olinadigan qurilish mollarini (kg, qop, litr…) qo‘shing.'} action={boss && !all.length && <div class="row" style="gap:8px;justify-content:center"><button class="btn pri" onClick={() => openDialog('product')}>Yog‘och mahsuloti</button><button class="btn" onClick={() => openDialog('product', { goods: true })}>Tovar</button></div>} />}
      {[...groups.entries()].map(([g, ps]) => (
        <section key={g} class="stack" style="gap:6px">
          <div class="sec-h"><h2>{g}</h2><span class="small muted">{ps.length} xil</span></div>
          <div class="tbl-wrap"><table class="tbl">
            <thead><tr><th>Mahsulot</th><th class="r">Sotuv narxi</th>{boss && <th class="r desk">Tannarx</th>}<th class="r">Qoldiq</th></tr></thead>
            <tbody>{ps.map((p) => {
              const st = stock.get(p.id)?.dona || 0;
              return (
                <tr key={p.id} style="cursor:pointer" onClick={() => go('products/' + p.id)}>
                  <td><div class="row" style="gap:10px;flex-wrap:nowrap;align-items:flex-start"><PIcon p={p} size={16} /><div style="min-width:0"><b>{p.name}</b>{lows.has(p.id) && <span class="chip debt" style="margin-left:6px;height:22px">kam qoldi</span>}{multi.has(p.id) && <span class="lot-tag" style="margin-left:6px">{multi.get(p.id)} partiya</span>}
                    <div class="small muted">{isGoods(p) ? 'Qurilish mollari' : 'Yog‘och'}, {sizeTxt(p)}{!isGoods(p) ? `, ${sawPayTxt(p)}` : ''}</div></div></div></td>
                  <td class="r nowrap">{fmtAmt(p.cur, p.price)} / {isGoods(p) ? unitOf(p) : p.unit === 'm3' ? 'm³' : p.unit}</td>
                  {boss && <td class="r desk nowrap">{avgCost(p) ? `${fmtUZS(avgCost(p))} / ${unitOf(p)}` : p.cost ? `${fmtAmt(p.cur, p.cost)} / ${unitOf(p)}` : '—'}</td>}
                  <td class="r nowrap"><b>{fmtQ(p, st)}</b>{!isGoods(p) && st > 0 && <div class="small muted">{fmtVol(st * productPiece(p))}</div>}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        </section>
      ))}
      {nHidden > 0 && <button class="btn ghost" style="align-self:flex-start" onClick={() => setHidden(!hidden)}>{hidden ? 'Faol mahsulotlar' : `Yashirilganlar (${nHidden})`}</button>}
      {boss && <ListEditor title="Kategoriyalar" items={categories.value} placeholder="Masalan: Mahkamlagichlar" onSave={async (v) => { await update('settings', 'main', { categories: v }); }} />}
    </Shell>
  );
}

function ProductView({ id }: { id: string }) {
  const r = role.value;
  const boss = isBoss(r);
  const d = db.value;
  const p = d.products.find((x) => x.id === id);
  if (!p) return <Shell title="Mahsulot"><Empty title="Topilmadi" /></Shell>;
  const st = productStock(d).get(id);
  const left = st?.dona || 0;
  const g = isGoods(p);
  const rr = rate.value;
  const cg = boss ? cogs(d) : null;
  const v = cg?.prodValue.get(id) || 0, qy = cg?.prodQty.get(id) || 0;
  const avg = qy > 0 ? (g ? mulDivRound(v, 1000, qy) : Math.round(v / qy)) : 0;
  const m0 = startOfMonth(Date.now());
  const sales = live(d.sales).flatMap((s) => s.items.filter((it) => it.productId === id).map((it) => ({ s, it }))).reverse();
  const monthQ = sum(sales.filter((x) => x.s.at >= m0).map((x) => x.it.dona));
  const monthSum = sum(sales.filter((x) => x.s.at >= m0).map((x) => convert(x.it.sum, x.s.cur, 'UZS', x.s.rate100 || rr)));
  const rcpts = live(d.receipts).flatMap((rc) => rc.items.filter((it) => it.productId === id).map((it) => ({ rc, it }))).reverse();
  const showCosts = boss || r === 'omborchi';
  const lots = showCosts ? lotState(d).lots.get(id) || [] : [];
  const toggle = async () => { await update('products', id, { active: p.active === false }); await logEvent('tahrir', `${p.name}: ${p.active === false ? 'qaytarildi' : 'yashirildi'}`); toast(p.active === false ? 'Qaytarildi' : 'Yashirildi'); };
  return (
    <Shell title={p.name} sub={`${p.cat || 'Boshqa'} · ${g ? 'Qurilish mollari (tovar)' : 'Yog‘och mahsuloti'}`} actions={<button class="icon-btn" aria-label="Orqaga" onClick={() => back('products')}><Icon name="chevL" /></button>}>
      {p.active === false && <div class="alert">Yashirilgan: sotuv va kirim ro‘yxatida ko‘rinmaydi.</div>}
      <LotWarnings productId={id} />
      <div class="figs">
        <div class="fig"><span class="l">Qoldiq</span><span class={'b' + (p.min && left <= p.min ? ' debt' : '')}>{fmtQ(p, left)}</span><span class="n">{g ? (weightOf(p, Math.max(0, left)) ? fmtKg(weightOf(p, Math.max(0, left))) : '') : fmtVol(left * productPiece(p))}{p.min ? ` · chegara ${fmtQ(p, p.min)}` : ''}</span></div>
        <div class="fig"><span class="l">Sotuv narxi</span><span class="b">{fmtAmt(p.cur, p.price)}</span><span class="n">1 {g ? unitOf(p) : p.unit === 'm3' ? 'm³' : p.unit} uchun</span></div>
        {boss && <div class="fig"><span class="l">Tannarx (o‘rtacha)</span><span class="b">{avg ? fmtUZS(avg) : '—'}</span><span class="n">1 {unitOf(p)} uchun{g && avg && p.price ? `, ustama ${Math.round((convert(p.price, p.cur, 'UZS', rr) / avg - 1) * 1000) / 10}%` : ''}</span></div>}
        <div class="fig"><span class="l">Shu oy sotildi</span><span class="b">{fmtQ(p, monthQ)}</span><span class="n">{fmtUZS(monthSum)}</span></div>
      </div>
      <div class="row">
        {boss && <button class="btn pri" onClick={() => openDialog('product', { id })}><Icon name="edit" size={18} />Tahrirlash</button>}
        {can(r, 'receipts') && <button class="btn" onClick={() => go('supply/new?p=' + id)}><Icon name="download" size={18} />Kirim qilish</button>}
        <button class="btn" onClick={() => go('stock/' + id)}><Icon name="stock" size={18} />Ombor harakati</button>
        {boss && <button class="btn ghost" onClick={toggle}>{p.active === false ? 'Qaytarish' : 'Yashirish'}</button>}
      </div>
      <div class="cols">
        <section class="stack" style="gap:0">
          <h2 style="font-size:17px;margin-bottom:6px">Ma’lumot</h2>
          <Kv k="Kategoriya" v={p.cat || 'Boshqa'} />
          {p.spec && <Kv k="Belgisi" v={p.spec} />}
          {g ? <>
            <Kv k="O‘lchov birligi" v={unitOf(p)} />
            {gramPerUnit(p) ? <Kv k={`1 ${unitOf(p)} og‘irligi`} v={fmtKg(gramPerUnit(p))} /> : null}
            {showCosts && p.cost ? <Kv k="Odatiy kirim narxi" v={`${fmtAmt(p.cur, p.cost)} / ${unitOf(p)}`} /> : null}
          </> : <>
            <Kv k="O‘lchami" v={`${p.t} × ${p.w} × ${p.l} mm`} />
            <Kv k="1 dona hajmi" v={fmtVol(productPiece(p), 4)} />
            <Kv k="1 dona uzunligi" v={fmtLen(p.l)} />
            {p.species && <Kv k="Yog‘och turi" v={p.species} />}
            {p.gram ? <Kv k="1 dona og‘irligi" v={fmtKg(p.gram)} /> : null}
            <Kv k="Arrachi haqi" v={p.sawPay?.rate ? `${fmtUZS(p.sawPay.rate)} / ${payUnit(p.sawPay.unit)}${p.sawPay.unit === 'metr' ? ` (1 dona ${fmtUZS(Math.round((p.sawPay.rate * p.l) / 1000))})` : ''}` : 'belgilanmagan'} />
          </>}
          <Kv k="Kam qolish chegarasi" v={p.min ? fmtQ(p, p.min) : '—'} />
          {st && <Kv k="Jami kirim / sotildi" v={`${fmtQ(p, st.inDona)} / ${fmtQ(p, st.soldDona)}`} />}
        </section>
        {showCosts && lots.length > 0 && (
          <section class="stack" style="gap:6px">
            <h2 style="font-size:17px">Partiyalar (tannarx bo‘yicha)</h2>
            <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Partiya</th><th class="r">Kirdi</th><th class="r">Qoldi</th><th class="r">Tannarx</th><th class="r">Sotuv narxi</th></tr></thead>
              <tbody>{lots.slice().reverse().slice(0, 8).map((l) => { const lv = lots.filter((x) => x.qty > 0); const newest = lv[lv.length - 1]?.id === l.id; return (
                <tr key={l.id} class={l.qty > 0 ? '' : 'muted'}><td><b>{l.no}-partiya</b><div class="small muted">{fmtDateTime(l.at)}</div></td><td class="r">{fmtQ(p, l.inQty)}</td><td class="r">{l.qty > 0 ? <b>{fmtQ(p, l.qty)}</b> : 'tugagan'}</td><td class="r nowrap">{fmtUZS(lotUnitCost(l, g))} / {unitOf(p)}</td><td class="r nowrap">{l.qty > 0 ? fmtAmt(p.cur, lotPrice(p, l, newest)) : '—'}</td></tr>
              ); })}</tbody></table></div>
            <span class="small muted">Yangi kirim tannarxi oldingisidan 0,5% dan ko‘p farq qilsa, alohida partiya ochiladi. Sotuvda avval eski partiya sarflanadi.</span>
          </section>
        )}
        {showCosts && (
          <section class="stack" style="gap:6px">
            <h2 style="font-size:17px">Kirimlar (ta’minotdan)</h2>
            {rcpts.length ? rcpts.slice(0, 12).map(({ rc, it }) => (
              <button key={rc.id} class={'li' + (rc.void ? ' void' : '')} onClick={() => go('supply/' + rc.id)}>
                <span class="t">{(rc.supplierId && maps.value.suppliers.get(rc.supplierId)?.name) || 'Ta’minotchisiz'}</span><span class="v">{fmtQ(p, it.dona)}</span>
                <span class="s">{fmtDateTime(rc.at)}, {fmtAmt(rc.cur, it.price)} / {unitOf(p)}</span><span class="vs">{fmtAmt(rc.cur, it.sum)}</span>
              </button>
            )) : <Empty title={g ? 'Hali kirim qilinmagan' : 'Arradan chiqadi (kirim shart emas)'} />}
          </section>
        )}
      </div>
      <section class="stack" style="gap:6px">
        <h2 style="font-size:17px">Oxirgi sotuvlar</h2>
        {sales.length ? <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Vaqt</th><th>Mijoz</th><th class="r">Miqdor</th><th class="r">Narx</th><th class="r">Summa</th></tr></thead>
          <tbody>{sales.slice(0, 15).map(({ s, it }, i) => <tr key={s.id + i} style="cursor:pointer" onClick={() => go('sales/' + s.id)}><td class="nowrap">{fmtDateTime(s.at)}</td><td>{s.clientId ? maps.value.clients.get(s.clientId)?.name || '' : s.clientName || 'Xaridor'}</td><td class="r">{fmtQ(p, it.dona)}</td><td class="r">{fmtAmt(s.cur, it.price)}</td><td class="r">{fmtAmt(s.cur, it.sum)}</td></tr>)}</tbody></table></div>
          : <Empty title="Hali sotilmagan" />}
      </section>
      <p class="small muted" style="margin:0">Jami sotilgan: {fmtInt(sales.length)} marta.</p>
    </Shell>
  );
}
