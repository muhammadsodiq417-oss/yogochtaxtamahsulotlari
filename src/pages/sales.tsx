import { useState, useMemo } from 'preact/hooks';
import { Shell } from '../ui/shell';
import { Field, NumInput, MoneyInput, Seg, Select, Picker, Empty, SearchBox, useMore, toast, ask, Kv, RangePick, Fold } from '../ui/kit';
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
import { isGoods, unitOf, decOf, fmtQ, fmtKg, weightOf, fullName } from '../lib/units';
import { lotState, liveLots, lotPrice, costFor, type Lot } from '../domain/lots';
import type { Product } from '../data/types';

/** Mahsulot belgisi: yog‘och — taxta, qurilish mollari — quti */
export const PIcon = ({ p, size = 18 }: { p?: Product | null; size?: number }) => <span class={'p-ic ' + (isGoods(p) ? 'goods' : 'wood')} aria-hidden="true"><Icon name={isGoods(p) ? 'box' : 'plank'} size={size} /></span>;
/** Mahsulotning qisqa belgisi: tovarda — belgisi (M400, 50 kg), yog‘ochda — o‘lchami */
export const pSpec = (p?: Product | null) => {
  if (!p) return '';
  if (isGoods(p)) return p.spec || '';
  // o‘lchami nomida bo‘lsa takrorlanmaydi: yog‘och turi va 1 dona hajmi
  const size = p.t && p.w && p.l && !p.name.includes(`${p.t}×${p.w}`) ? `${p.t}×${p.w} mm, ${String(p.l / 1000).replace('.', ',')} m` : '';
  const pv = productPiece(p);
  return [p.species, size, pv ? `1 dona ${fmtVol(pv, 4)}` : ''].filter(Boolean).join(', ');
};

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
          <span class="s">{fmtRel(s.at)}, {s.items.map((i) => { const p = maps.value.products.get(i.productId); return `${fullName(p)} ${fmtQ(p, i.dona)}`; }).join('; ')}</span>
          <span class="vs">{s.void ? 'bekor' : s.debt ? <span class="debt">nasiya {fmtAmt(s.cur, s.debt)}</span> : 'to‘langan'}</span>
        </button>
      ))}</div>
      {more}
    </Shell>
  );
}

interface Line { key: string; productId: string; lot?: string; unit: SellUnit; qty: number | null; price: number | null }
/** Katalog kartochkasi: mahsulot yoki uning alohida partiyasi */
interface Tile { key: string; p: Product; lot?: Lot; lotNo?: number; newest?: boolean; qty: number; price: number }

function SaleNew() {
  const sets = settings.value;
  const rr = rate.value;
  const r = role.value;
  const prods = activeProducts.value;
  const stock = productStock(db.value);
  const ls = useMemo(() => lotState(db.value), [db.value]);
  const [clientId, setClientId] = useState('');
  const [walkName, setWalkName] = useState('');
  const [cur, setCur] = useState<Cur>(sets.defaultCur || 'UZS');
  // Tannarxi har xil partiyalar alohida kartochka bo‘lib chiqadi (har biri o‘z narxida)
  const tiles: Tile[] = useMemo(() => {
    const out: Tile[] = [];
    for (const p of prods) {
      const lots = liveLots(ls, p.id);
      if (lots.length >= 2) lots.forEach((l, i) => out.push({ key: p.id + '|' + l.id, p, lot: l, lotNo: i + 1, newest: i === lots.length - 1, qty: l.qty, price: lotPrice(p, l, i === lots.length - 1) }));
      else out.push({ key: p.id, p, qty: stock.get(p.id)?.dona || 0, price: p.price });
    }
    return out.sort((a, b) => (a.qty > 0 ? 0 : 1) - (b.qty > 0 ? 0 : 1) || (isGoods(a.p) ? 1 : 0) - (isGoods(b.p) ? 1 : 0) || a.p.name.localeCompare(b.p.name) || (a.lotNo || 0) - (b.lotNo || 0));
  }, [prods, ls, stock]);
  const tileOf = (pid: string, lot?: string) => tiles.find((t) => t.p.id === pid && (t.lot?.id || '') === (lot || ''));
  const defPrice = (pid: string, c: Cur, lot?: string) => { const t = tileOf(pid, lot); return t ? convert(t.price, t.p.cur, c, rr) : null; };
  const [lines, setLines] = useState<Line[]>([]);
  // Savatda faqat bitta qator ochiq (tahrirlanadi), qolganlari bir qatorda ko‘rinadi
  const [openKey, setOpenKey] = useState('');
  const [kind, setKind] = useState<'' | 'wood' | 'goods'>('');
  const [q, setQ] = useState('');
  const hasBoth = prods.some((p) => isGoods(p)) && prods.some((p) => !isGoods(p));
  const ql = q.trim().toLowerCase();
  const shownTiles = tiles.filter((t) => (!kind || (kind === 'goods') === isGoods(t.p)) && (!ql || `${t.p.name} ${t.p.spec || ''} ${t.p.cat || ''}`.toLowerCase().includes(ql)));
  const TILE_MAX = 24;
  const addTile = (t: Tile) => {
    const lot = t.lot?.id;
    if (t.qty <= 0) { toast(`${t.p.name}: omborda yo‘q, sotib bo‘lmaydi`, true); return; }
    if (lines.some((l) => l.productId === t.p.id && (l.lot || '') === (lot || ''))) { toast(`${t.p.name}${t.lotNo ? `, ${t.lotNo}-partiya` : ''} allaqachon ro‘yxatda`); return; }
    // Miqdor 1 dan boshlanadi (yog‘ochda 1 dona, tovarda 1 birlik) — keyin o‘zgartiriladi
    const key = uid();
    setLines([...lines, { key, productId: t.p.id, ...(lot ? { lot } : {}), unit: 'dona', qty: isGoods(t.p) ? 1000 : 1, price: convert(t.price, t.p.cur, cur, rr) }]);
    setOpenKey(key);
  };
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
  const lotShort = calc.filter((c) => c.q && c.l.lot).map((c) => ({ c, t: tileOf(c.l.productId, c.l.lot) })).filter((x) => x.t && x.c.q.dona > x.t.qty);
  const grams = sum(calc.filter((c) => c.q).map((c) => weightOf(c.p, c.q.dona)));
  const lowAfter = [...need.entries()].map(([pid, n]) => ({ p: maps.value.products.get(pid)!, left: (stock.get(pid)?.dona || 0) - n })).filter((x) => x.p?.min && x.left >= 0 && x.left <= x.p.min);
  const bal = clientId ? clientBalances(db.value).get(clientId) : undefined;
  const cl = clientId ? maps.value.clients.get(clientId) : undefined;
  const afterDebt = (bal ? balToUZS(bal, rr) : 0) + convert(Math.max(0, debt), cur, 'UZS', rr);
  const overLimit = !!(cl?.limit && debt > 0 && afterDebt > cl.limit);
  // Tannarxdan past hech kim sota olmaydi. Sotuvchi narxni faqat tushira oladi, tannarx unga ko‘rsatilmaydi; egasiga ko‘rsatiladi
  const seller = r === 'sotuvchi';
  const boss = isBoss(r);
  const lineCost = (c: (typeof calc)[number]) => (c.q && c.p ? costFor(ls, c.l.productId, c.q.dona, c.l.lot) : 0);
  const priceErr = (() => {
    if (cur !== 'UZS' && !rr) return '';
    let costAll = 0;
    for (const c of calc) {
      if (!c.q || !c.p || c.l.price === null) continue;
      if (seller) { const list = defPrice(c.l.productId, cur, c.l.lot); if (list !== null && c.l.price > list) return `${c.p.name}: narxni faqat tushirish mumkin (ko‘pi bilan ${fmtAmt(cur, list)})`; }
      const cost = lineCost(c);
      costAll += cost;
      if (cost > 0 && convert(c.sum, cur, 'UZS', rr) < cost) return seller ? `${c.p.name}: bu narxda sotib bo‘lmaydi, tannarxdan past` : `${c.p.name}: tannarxdan past sotib bo‘lmaydi (tannarxi ${fmtAmt(cur, convert(cost, 'UZS', cur, rr))})`;
    }
    if (costAll > 0 && convert(total, cur, 'UZS', rr) < costAll) return 'Chegirma bilan tannarxdan past bo‘lib qoladi: chegirmani kamaytiring';
    return '';
  })();
  const err = !lines.length ? 'Mahsulotni tanlang' : !calc.some((c) => c.q) ? 'Miqdorni kiriting' : calc.some((c) => c.l.qty && c.q && c.q.dona <= 0) ? 'Miqdor juda kam' : calc.some((c) => c.q && (c.l.price === null || c.l.price < 0)) ? 'Narxni kiriting' : priceErr ? priceErr : short.length ? `Omborda yetarli emas: ${short.map(([pid, n]) => { const pp = maps.value.products.get(pid); return `${pp?.name} (kerak ${fmtQ(pp, n)}, bor ${fmtQ(pp, stock.get(pid)?.dona || 0)})`; }).join('; ')}` : lotShort.length ? `Partiyada yetarli emas: ${lotShort.map((x) => `${x.c.p!.name}, ${x.t!.lotNo}-partiya (bor ${fmtQ(x.c.p, x.t!.qty)})`).join('; ')}` : disc < 0 || disc > itemsSum ? 'Chegirma noto‘g‘ri' : paid > total ? 'To‘lov summadan ko‘p' : debt > 0 && !clientId ? 'Nasiya uchun mijozni tanlang' : !rr ? 'Avval dollar kursini kiriting' : '';
  const setLine = (k: string, patch: Partial<Line>) => setLines(lines.map((l) => l.key === k ? { ...l, ...patch } : l));
  const save = async () => {
    if (err || busy) { if (err) toast(err, true); return; }
    if (overLimit) {
      if (!isBoss(r)) { toast(`Nasiya chegarasidan oshadi (${fmtAmt('UZS', cl!.limit!)}). Egasi ruxsati kerak.`, true); return; }
      if (!(await ask({ title: 'Nasiya chegarasidan oshadi', text: `${cl!.name} qarzi ${fmtAmt('UZS', afterDebt)} bo‘ladi, chegara ${fmtAmt('UZS', cl!.limit!)}. Davom etasizmi?`, ok: 'Ha, saqlash' }))) return;
    }
    const items = calc.filter((c) => c.q).map((c) => ({ productId: c.l.productId, dona: c.q.dona, vol: c.q.vol, len: c.q.len, unit: c.p!.unit, price: c.l.price!, sum: c.sum, ...(c.l.lot ? { lot: c.l.lot } : {}) }));
    const dup = live(db.value.sales).find((s) => s.clientId === (clientId || null) && s.total === total && s.cur === cur && Date.now() - (s.ct || s.at) < 120_000);
    if (dup && !(await ask({ title: 'Takroriy sotuv?', text: 'Xuddi shunday sotuv 2 daqiqa oldin kiritilgan. Baribir saqlaysizmi?', ok: 'Ha, saqlash' }))) return;
    setBusy(true);
    try {
      const payArr = (Object.entries(pays) as [PayMethod, number | null][]).filter(([, v]) => v && v > 0).map(([method, amt]) => ({ method, amt: amt! }));
      const doc = await put('sales', { at, clientId: clientId || null, clientName: clientId ? '' : walkName.trim(), items, cur, total, discount: disc, rate100: rr, pays: payArr, debt, due: debt > 0 ? due : undefined, note: note.trim() });
      toast('Sotuv saqlandi');
      go('sales/' + doc.id + '?yangi=1');
    } catch (e: any) { toast(e?.message || 'Xato', true); } finally { setBusy(false); }
  };
  if (!prods.length) return <Shell title="Yangi sotuv"><Empty title="Mahsulotlar yo‘q" text="Avval Mahsulotlar bo‘limida mahsulot qo‘shing." action={<button class="btn pri" onClick={() => go('products')}>Mahsulotlar</button>} /></Shell>;
  const clients = live(db.value.clients);
  const balsAll = clientBalances(db.value);
  return (
    <Shell title="Yangi sotuv" sub={`Kurs: 1 $ = ${fmtRate(rr)} so‘m`} actions={<button class="icon-btn" aria-label="Yopish" onClick={() => back('sales')}><Icon name="close" /></button>}>
      <div class="cols" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr))">
        <section class="stack">
          <Field label="Mijoz" hint={clientId ? '' : 'Tanlanmasa: oddiy xaridor, to‘liq to‘lov bilan'}>
            <Picker value={clientId} onChange={setClientId} items={clients.map((c) => { const b = balsAll.get(c.id); return { id: c.id, name: c.name, sub: [c.phone, b && (b.UZS || b.USD) ? 'qarz: ' + fmtBal(b) : ''].filter(Boolean).join(', ') }; })} placeholder="Mijoz ismi yoki telefon" addLabel="Yangi mijoz" onAdd={async (name) => { const d = await put('clients', { name, active: true }); setClientId(d.id); }} />
          </Field>
          {clientId && <div class="row between small"><span class={bal && (bal.UZS > 0 || bal.USD > 0) ? 'debt' : 'muted'}>Hozirgi qarzi: {fmtBal(bal || { UZS: 0, USD: 0 })}</span><button class="btn sm ghost" onClick={() => setClientId('')}>Mijozsiz</button></div>}
          <section class="panel stack" style="gap:8px" aria-label="Mahsulotlar katalogi">
            <div class="row between" style="gap:8px"><b>Mahsulotni tanlang</b><span class="small muted">{lines.length ? `savatda ${lines.length} ta` : 'bosing, savatga tushadi'}</span></div>
            <div class="row" style="gap:8px">{hasBoth && <Seg small value={kind} onChange={setKind} label="Turi" options={[['', 'Hammasi'], ['wood', 'Yog‘och'], ['goods', 'Qurilish mollari']]} />}<SearchBox value={q} onInput={setQ} placeholder="Qidirish" /></div>
            <div class="cat-grid">{shownTiles.slice(0, TILE_MAX).map((t) => {
              const on = lines.some((l) => l.productId === t.p.id && (l.lot || '') === (t.lot?.id || ''));
              const uLabel = isGoods(t.p) ? unitOf(t.p) : UNIT_LABEL[t.p.unit];
              const out = t.qty <= 0;
              return (
                <button type="button" key={t.key} class={'cat-tile' + (on ? ' on' : '') + (out ? ' out' : '')} onClick={() => addTile(t)} aria-pressed={on} disabled={out} aria-disabled={out} title={out ? 'Omborda yo‘q' : undefined}>
                  <span class="ct-top"><PIcon p={t.p} size={16} /><span class="ct-name"><span class="nm">{t.p.name}</span>{pSpec(t.p) && <span class="sp">{pSpec(t.p)}</span>}</span></span>
                  {t.lotNo && <span><span class={'lot-tag' + (t.newest ? ' new' : '')}><Icon name="layers" size={12} />{t.lotNo}-partiya{t.newest ? ', yangi' : ', eski'}</span></span>}
                  <span class="pr"><b>{fmtAmt(t.p.cur, t.price)} <span class="u">/ {uLabel}</span></b><span class={out ? 'debt' : 'muted'}>{out ? 'tugagan' : fmtQ(t.p, t.qty)}</span></span>
                  {on && <span class="tick" aria-hidden="true"><Icon name="check" size={14} stroke={3} /></span>}
                </button>
              );
            })}</div>
            {shownTiles.length > TILE_MAX && <span class="small muted">Yana {shownTiles.length - TILE_MAX} ta mahsulot: qidiruvdan foydalaning.</span>}
            {!shownTiles.length && <span class="small muted">Topilmadi.</span>}
          </section>
          {lines.length > 0 && <div class="row between cart-h" aria-live="polite"><b>Savat: {lines.length} ta mahsulot</b><b class="num">{fmtAmt(cur, itemsSum)}</b></div>}
          {calc.map((c, i) => {
            const tl = tileOf(c.l.productId, c.l.lot);
            const st = c.l.lot && tl ? { dona: tl.qty } : stock.get(c.l.productId);
            const pv = c.p ? productPiece(c.p) : 0;
            const open = lines.length === 1 || openKey === c.l.key || (openKey !== '__' && !lines.some((l) => l.key === openKey) && i === lines.length - 1);
            const cost = lineCost(c);
            const bad = !!c.q && (short.some(([pid]) => pid === c.l.productId) || lotShort.some((x) => x.c.l.key === c.l.key) || (cost > 0 && convert(c.sum, cur, 'UZS', rr) < cost));
            const qtyTxt = !c.q ? 'miqdor kiritilmagan' : isGoods(c.p) ? fmtQ(c.p, c.q.dona) : `${fmtInt(c.q.dona)} dona`;
            const priceTxt = c.l.price !== null ? `${fmtAmt(cur, c.l.price)} / ${isGoods(c.p) ? unitOf(c.p) : UNIT_LABEL[c.p?.unit || 'm3']}` : 'narx yo‘q';
            const remove = () => { const rest = lines.filter((l) => l.key !== c.l.key); setLines(rest); if (open) setOpenKey(rest[rest.length - 1]?.key || ''); };
            return (
              <div key={c.l.key} class={'cart-line sale-line' + (open ? ' open' : '') + (bad ? ' bad' : '')}>
                <div class="cl-h">
                  <button type="button" class="cl-tap" aria-expanded={open} onClick={() => setOpenKey(open && lines.length > 1 ? '__' : c.l.key)}>
                    <PIcon p={c.p} />
                    <span class="cl-t"><b>{i + 1}. {c.p?.name || '—'}</b><span class="small">{qtyTxt} × {priceTxt}{tl?.lotNo ? ` · ${tl.lotNo}-partiya` : ''}</span></span>
                    <b class="cl-sum num">{fmtAmt(cur, c.sum)}</b>
                  </button>
                  <button class="icon-btn" style="width:40px;height:40px;flex:none" aria-label="Qatorni o‘chirish" onClick={remove}><Icon name="trash" size={18} /></button>
                </div>
                {open && (
                  <div class="cl-b">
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
                      : <div class="small muted">= {fmtInt(c.q.dona)} dona, {fmtVol(c.q.vol, 3)}, {fmtLen(c.q.len)}{c.l.unit !== 'dona' ? ' (butun donaga yaxlitlandi)' : ''}. Omborda {fmtInt(st?.dona || 0)} dona{pv > 0 ? `, 1 dona = ${fmtVol(pv, 4)}` : ''}.</div>)}
                    {!c.q && c.p && <div class="small muted">Omborda {fmtQ(c.p, st?.dona || 0)}</div>}
                    <div class="grid2">
                      <Field label={`Narx, 1 ${isGoods(c.p) ? unitOf(c.p) : UNIT_LABEL[c.p?.unit || 'm3']}`}><MoneyInput value={c.l.price} onValue={(v) => setLine(c.l.key, { price: v })} cur={cur} /></Field>
                      <Field label="Summa"><div class="inp" style="display:flex;align-items:center;justify-content:flex-end;background:var(--surface-2);font-weight:700">{fmtAmt(cur, c.sum)}</div></Field>
                    </div>
                    {seller && <div class="small muted">Narxni faqat tushirish mumkin, tannarxdan pastga emas.</div>}
                    {boss && c.q && cost > 0 && <div class={'small ' + (convert(c.sum, cur, 'UZS', rr) < cost ? 'debt' : 'muted')}>Tannarxi: {fmtAmt(cur, convert(cost, 'UZS', cur, rr))}, undan past sotib bo‘lmaydi</div>}
                  </div>
                )}
              </div>
            );
          })}
          {!lines.length && <div class="small muted" style="text-align:center;padding:8px">Yuqoridagi katalogdan mahsulot tanlang.</div>}
        </section>
        <section class="stack">
          <div class="stack" style="gap:8px">
            <div class="row between"><b>To‘lov</b><button class="btn sm" onClick={() => setPays({ naqd: Math.max(0, total), karta: null, click: null, payme: null, otkazma: null })}>To‘liq naqd</button></div>
            <label class="field pay-row"><span>{PAY_LABEL.naqd}</span><MoneyInput value={pays.naqd} onValue={(v) => setPays({ ...pays, naqd: v })} cur={cur} /></label>
            <Fold id="sale-pay-more" title="Karta, Click, Payme, o‘tkazma" summary={(() => { const o = (['karta', 'click', 'payme', 'otkazma'] as PayMethod[]).filter((m) => pays[m]); return o.length ? o.map((m) => `${PAY_LABEL[m]} ${fmtAmt(cur, pays[m]!)}`).join(', ') : 'boshqa to‘lov turlari'; })()}>
              {(['karta', 'click', 'payme', 'otkazma'] as PayMethod[]).map((m) => (
                <label key={m} class="field pay-row"><span>{PAY_LABEL[m]}</span><MoneyInput value={pays[m]} onValue={(v) => setPays({ ...pays, [m]: v })} cur={cur} /></label>
              ))}
            </Fold>
          </div>
          {debt > 0 && clientId && <Field label="Nasiya muddati"><input class="inp" type="date" value={toDateInput(due)} onInput={(e) => setDue(fromDateInput((e.target as HTMLInputElement).value) || due)} /></Field>}
          <Fold id="sale-more" title="Qo‘shimcha: valyuta, chegirma, vaqt, izoh" summary={`${cur === 'UZS' ? 'so‘m' : 'dollar'}${disc ? ` · chegirma ${fmtAmt(cur, disc)}` : ''} · ${Math.abs(at - Date.now()) < 120_000 ? 'hozir' : fmtDateTime(at)}${note ? ' · izoh bor' : ''}`}>
            <Field label="Valyuta"><Seg value={cur} onChange={(c) => { setCur(c); setLines(lines.map((l) => ({ ...l, price: defPrice(l.productId, c, l.lot) }))); setPays({ naqd: null, karta: null, click: null, payme: null, otkazma: null }); setDiscount(0); }} options={[['UZS', 'so‘m'], ['USD', '$']]} /></Field>
            <Field label="Chegirma"><MoneyInput value={discount} onValue={setDiscount} cur={cur} /></Field>
            {!clientId && <Field label="Xaridor ismi (ixtiyoriy)"><input class="inp" value={walkName} onInput={(e) => setWalkName((e.target as HTMLInputElement).value)} /></Field>}
            <Field label="Vaqti"><input class="inp" type="datetime-local" value={toLocalInput(at)} onInput={(e) => setAt(fromLocalInput((e.target as HTMLInputElement).value))} /></Field>
            <Field label="Izoh"><input class="inp" value={note} onInput={(e) => setNote((e.target as HTMLInputElement).value)} /></Field>
          </Fold>
          {(grams > 0 || lowAfter.length > 0) && (
            <div class="panel tint stack" style="gap:4px">
              {grams > 0 && <Kv k="Jami og‘irligi" v={fmtKg(grams)} />}
              {lowAfter.length > 0 && <div class="small" style="font-weight:600">Sotuvdan keyin kam qoladi: {lowAfter.map((x) => `${x.p.name} (${fmtQ(x.p, x.left)})`).join(', ')}</div>}
            </div>
          )}
          <div class="panel sale-total" style="background:var(--pine);color:var(--pine-ink);border:0;position:sticky;bottom:calc(var(--nav-h) + 10px)">
            <Kv k="Mahsulotlar" v={fmtAmt(cur, itemsSum)} />
            {disc > 0 && <Kv k="Chegirma" v={'−' + fmtAmt(cur, disc)} />}
            <div class="row between" style="margin:8px 0"><span>Jami</span><b key={total} class="big bump" style="font-size:clamp(26px, 8vw, 36px)">{fmtAmt(cur, Math.max(0, total))}</b></div>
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
  for (const it of s.items) { const p = maps.value.products.get(it.productId); lines.push(`${fullName(p)}: ${isGoods(p) ? fmtQ(p, it.dona) : `${it.dona} dona, ${fmtVol(it.vol, 3)}`}`, `  ${fmtAmt(s.cur, it.price)} / ${it.unit === 'q' ? unitOf(p) : UNIT_LABEL[it.unit]} = ${fmtAmt(s.cur, it.sum)}`); }
  const g = sum(s.items.map((it) => weightOf(maps.value.products.get(it.productId), it.dona)));
  if (g) lines.push(`Og‘irligi: ${fmtKg(g)}`);
  if (s.discount) lines.push(`Chegirma: −${fmtAmt(s.cur, s.discount)}`);
  lines.push(`JAMI: ${fmtAmt(s.cur, s.total)}`);
  for (const p of s.pays) lines.push(`${PAY_LABEL[p.method]}: ${fmtAmt(s.cur, p.amt)}`);
  if (s.debt) lines.push(`Nasiya: ${fmtAmt(s.cur, s.debt)}${s.due ? ` (muddat ${fmtDateTime(s.due).split(',')[0]})` : ''}`);
  lines.push('', `Chek: ${s.id.slice(0, 8).toUpperCase()}`);
  return lines.join('\n').replace(/ /g, ' ');
}

/** Chek (qog‘oz chek ko‘rinishida): ekranda, chop etishda (80 mm) va ulashishda bir xil */
function Receipt({ s }: { s: Sale }) {
  const st = settings.value;
  const g = sum(s.items.map((it) => weightOf(maps.value.products.get(it.productId), it.dona)));
  return (
    <section class="receipt" aria-label="Chek">
      <div class="rc-brand">{st.brandLogo ? <img src={st.brandLogo} alt="" /> : null}<b>{st.brandName}</b></div>
      <div class="rc-sub">{fmtDateTime(s.at)} · Chek {s.id.slice(0, 8).toUpperCase()}</div>
      <div class="rc-sub">Mijoz: {s.clientId ? maps.value.clients.get(s.clientId)?.name : s.clientName || 'Oddiy xaridor'}</div>
      <div class="rc-sep" />
      {s.items.map((it, i) => {
        const p = maps.value.products.get(it.productId);
        return (
          <div key={i} class="rc-item">
            <div class="rc-name">{i + 1}. {fullName(p)}</div>
            <div class="rc-row"><span>{isGoods(p) ? fmtQ(p, it.dona) : `${it.dona} dona, ${fmtVol(it.vol, 3)}`} × {fmtAmt(s.cur, it.price)}/{it.unit === 'q' ? unitOf(p) : UNIT_LABEL[it.unit]}</span><b>{fmtAmt(s.cur, it.sum)}</b></div>
          </div>
        );
      })}
      <div class="rc-sep" />
      {g > 0 && <div class="rc-row"><span>Og‘irligi</span><span>{fmtKg(g)}</span></div>}
      {s.discount > 0 && <div class="rc-row"><span>Chegirma</span><span>−{fmtAmt(s.cur, s.discount)}</span></div>}
      <div class="rc-total"><span>JAMI</span><b>{fmtAmt(s.cur, s.total)}</b></div>
      {s.pays.map((p, i) => <div key={i} class="rc-row"><span>{PAY_LABEL[p.method]}</span><span>{fmtAmt(s.cur, p.amt)}</span></div>)}
      {s.debt > 0 && <div class="rc-row rc-debt"><span>Nasiya{s.due ? ` (muddat ${fmtDateTime(s.due).split(',')[0]})` : ''}</span><b>{fmtAmt(s.cur, s.debt)}</b></div>}
      <div class="rc-sep" />
      <div class="rc-sub">Kurs: 1 $ = {fmtRate(s.rate100)} so‘m · {dual(s.cur, s.total, s.rate100)}</div>
      {s.byName && <div class="rc-sub">Sotuvchi: {s.byName}</div>}
      {s.note && <div class="rc-sub">Izoh: {s.note}</div>}
      <div class="rc-foot">Xaridingiz uchun rahmat!</div>
    </section>
  );
}

function SaleView({ id }: { id: string }) {
  const s = db.value.sales.find((x) => x.id === id);
  if (!s) return <Shell title="Sotuv"><Empty title="Sotuv topilmadi" /></Shell>;
  const fresh = route.value.q.yangi === '1';
  const r = role.value;
  const rets = live(db.value.returns).filter((x) => x.saleId === id);
  const doVoid = async () => {
    if (rets.length) { toast('Bu sotuvdan qaytarish bor. Avval qaytarishni bekor qiling.', true); return; }
    const reason = await ask({ title: 'Sotuvni bekor qilish', text: 'Sotuv o‘chirilmaydi: hisobdan chiqadi, mahsulot omborga, nasiya qarzdan qaytadi. Jurnalda qoladi.', input: 'Sababi', ok: 'Bekor qilish', danger: true });
    if (!reason) return;
    await voidDoc('sales', id, reason); await logEvent('bekor', `Sotuv bekor qilindi: ${fmtAmt(s.cur, s.total)}, ${reason}`); toast('Bekor qilindi');
  };
  const copy = async () => { try { await navigator.clipboard.writeText(receiptText(s)); toast('Chek nusxalandi'); } catch { toast('Nusxalab bo‘lmadi', true); } };
  // Telefonda: Telegram, SMS va boshqalarga ulashish; bo‘lmasa nusxalanadi
  const share = async () => {
    const nav = navigator as Navigator & { share?: (d: { title?: string; text?: string }) => Promise<void> };
    if (nav.share) { try { await nav.share({ title: `Chek ${s.id.slice(0, 8).toUpperCase()}`, text: receiptText(s) }); return; } catch (e: any) { if (e?.name === 'AbortError') return; } }
    await copy();
  };
  // Faqat chek chop etiladi (80 mm lenta yoki A4/PDF)
  const printReceipt = () => {
    document.body.classList.add('print-receipt');
    const done = () => { document.body.classList.remove('print-receipt'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
    setTimeout(done, 1500);
  };
  return (
    <Shell title={`Sotuv ${s.id.slice(0, 6).toUpperCase()}`} sub={fmtDateTime(s.at)} actions={<button class="icon-btn" aria-label="Orqaga" onClick={() => back('sales')}><Icon name="chevL" /></button>}>
      {s.void && <div class="alert">Bekor qilingan: {s.voidReason}</div>}
      {fresh && !s.void && (
        <section class="sale-ok no-print" aria-live="polite">
          <span class="ok-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="30" height="30"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" /></svg></span>
          <span class="grow"><b>Sotuv saqlandi</b><span class="small">Chek tayyor: ulashing yoki chop eting</span></span>
          <b class="num">{fmtAmt(s.cur, s.total)}</b>
        </section>
      )}
      <div class="cols receipt-wrap">
        <Receipt s={s} />
        <section class="stack no-print">
          <div class="grid2">
            <button class="btn pri" onClick={share}><Icon name="share" size={18} />Chekni ulashish</button>
            <button class="btn" onClick={printReceipt}><Icon name="print" size={18} />Chop etish</button>
          </div>
          <button class="btn" onClick={copy}><Icon name="copy" size={18} />Chekni nusxalash (Telegram uchun)</button>
          {fresh && <button class="btn" onClick={() => go('sales/new')}><Icon name="plus" size={18} />Yangi sotuv</button>}
          {s.clientId && <a class="btn ghost" href={'#/clients/' + s.clientId}><Icon name="people" size={18} />Mijoz: {maps.value.clients.get(s.clientId)?.name}</a>}
          {can(r, 'returns') && !s.void && <button class="btn" onClick={() => go('returns/new?sale=' + s.id)}><Icon name="ret" size={18} />Qaytarish (vozvrat)</button>}
          {s.clientId && can(r, 'clientPays') && s.debt > 0 && <button class="btn pri" onClick={() => import('../ui/dialog').then((m) => m.openDialog('clientPay', { partyId: s.clientId }))}><Icon name="cash" size={18} />To‘lov qabul qilish</button>}
          {rets.length > 0 && <div><div class="muted small">Qaytarishlar</div>{rets.map((x) => <Kv key={x.id} k={fmtDateTime(x.at)} v={fmtAmt(x.cur, x.total)} />)}</div>}
          {isBoss(r) && !s.void && <button class="btn danger" onClick={doVoid}><Icon name="trash" size={18} />Sotuvni bekor qilish</button>}
        </section>
      </div>
    </Shell>
  );
}
