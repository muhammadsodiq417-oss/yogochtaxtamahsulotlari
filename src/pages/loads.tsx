import { useState } from 'preact/hooks';
import { Shell } from '../ui/shell';
import { Field, NumInput, MoneyInput, Seg, Select, Stepper, Picker, Empty, SearchBox, useMore, toast, ask, Kv } from '../ui/kit';
import { Icon } from '../ui/icons';
import { db, put, update, voidDoc, uid } from '../data/store';
import { role, logEvent } from '../data/auth';
import { can, isBoss } from '../data/perm';
import { maps, settings, rate, dual, activeProducts } from '../ui/hooks';
import { openDialog } from '../ui/dialog';
import { isGoods, unitOf, decOf, fmtQ, fmtKg, weightOf, fullName } from '../lib/units';
import { loadStats, live, batchStats, rawLabel, sizePiece, sizeText, rowText, loadOutcome, perPiece, productStock } from '../domain/calc';
import { raw, Raw } from '../lib/words';
import { GOST_DIAMETERS, GOST_LENGTHS, gostVolume } from '../lib/gost';
import { fmtVol, fmtAmt, fmtLen, fmtInt, priceByVol, fmtRate, mulDivRound, convert, sum, type Cur } from '../lib/num';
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
    <Shell title="Yuk qabul" sub={`Ta’minotchidan kelgan ${raw()}`} actions={can(r, 'loads') ? <button class="btn pri sm desk" onClick={() => go('loads/new')}><Icon name="plus" size={18} />Yuk qabul qilish</button> : null}>
      <div class="row"><SearchBox value={q} onInput={setQ} placeholder="Ta’minotchi yoki mashina raqami" />{can(r, 'loads') && <button class="btn pri mob" onClick={() => go('loads/new')}><Icon name="plus" size={18} />Yangi</button>}</div>
      {!list.length && <Empty title="Hali yuk qabul qilinmagan" text="Ta’minotchidan kelgan yuk mashinasini kiriting: uzunlik, eni, qalinligi va soni bo‘yicha hajm (m³) o‘zi hisoblanadi." action={can(r, 'loads') && <button class="btn pri" onClick={() => go('loads/new')}>Yuk qabul qilish</button>} />}
      <div class="list">
        {shown.map((l) => {
          const s = st.get(l.id);
          return (
            <button key={l.id} class={'li' + (l.void ? ' void' : '')} onClick={() => go('loads/' + l.id)}>
              <span class="t">{maps.value.suppliers.get(l.supplierId)?.name || '—'}{l.truck ? `, ${l.truck}` : ''}</span><span class="v">{fmtVol(l.vol)}</span>
              <span class="s">{fmtRel(l.at)}, {fmtInt(l.count)} dona, {rawLabel(l)}</span>
              <span class="vs">{l.void ? 'bekor qilingan' : s && s.restVol > 0 ? `qoldi ${fmtVol(s.restVol)}` : 'arralandi'}</span>
            </button>
          );
        })}
      </div>
      {more}
    </Shell>
  );
}

type Method = 'size' | 'gost' | 'manual';
type What = 'wood' | 'goods' | 'both';
interface GLine { key: string; productId: string; qty: number | null; price: number | null }

/** Yuk bilan kelgan qurilish mollari: tovar, miqdori (o‘z birligida), 1 birlik kirim narxi */
function GoodsLines({ lines, setLines, cur }: { lines: GLine[]; setLines: (f: (l: GLine[]) => GLine[]) => void; cur: Cur }) {
  const goods = activeProducts.value.filter((p) => isGoods(p)).sort((a, b) => a.name.localeCompare(b.name));
  const stock = productStock(db.value);
  const boss = isBoss(role.value);
  const rr = rate.value;
  const defCost = (pid: string) => { const p = maps.value.products.get(pid); return p?.cost ? convert(p.cost, p.cur, cur, rr) : null; };
  const setLine = (k: string, patch: Partial<GLine>) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...patch } : l)));
  const addProduct = (key: string) => openDialog('product', { goods: true, onSaved: (pid: string) => setLine(key, { productId: pid, qty: null, price: defCost(pid) }) });
  if (!goods.length) return <Empty title="Qurilish mollari ro‘yxati bo‘sh" text="Avval tovarni bir marta qo‘shing: nomi, o‘lchov birligi (qop, kg, list yoki o‘zingiz yozgan birlik), og‘irligi va narxi." action={boss && <button class="btn pri" onClick={() => openDialog('product', { goods: true, onSaved: (pid: string) => setLines((ls) => ls.length ? ls.map((l, i) => (i === 0 ? { ...l, productId: pid } : l)) : [{ key: uid(), productId: pid, qty: null, price: defCost(pid) }]) })}>Tovar qo‘shish</button>} />;
  return (
    <div class="stack" style="gap:10px">
      {lines.map((l, i) => {
        const p = maps.value.products.get(l.productId);
        const base = p && l.qty && l.qty > 0 ? Math.round(l.qty) : 0;
        const sm = base && l.price ? mulDivRound(l.price, base, 1000) : 0;
        return (
          <div key={l.key} class="panel stack line-ed" style="gap:8px">
            <div class="row between"><span class="row" style="gap:8px"><span class="p-ic goods" aria-hidden="true"><Icon name="box" size={16} /></span><b>{i + 1}-tovar</b></span>{lines.length > 1 && <button type="button" class="icon-btn" style="width:36px;height:36px" aria-label="Qatorni o‘chirish" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><Icon name="trash" size={18} /></button>}</div>
            <div class="row" style="gap:6px;flex-wrap:nowrap">
              <div class="grow" style="min-width:0"><Select value={l.productId} onChange={(v) => setLine(l.key, { productId: v, qty: null, price: defCost(v) })} placeholder="Tovarni tanlang" options={goods.map((g) => [g.id, `${fullName(g)} (qoldiq ${fmtQ(g, stock.get(g.id)?.dona || 0)})`])} /></div>
              {boss && <button type="button" class="btn" aria-label="Yangi tovar qo‘shish" onClick={() => addProduct(l.key)}><Icon name="plus" size={18} />Yangi</button>}
            </div>
            <div class="grid2">
              <Field label="Miqdor"><NumInput key={l.productId} value={l.qty} onValue={(v) => setLine(l.key, { qty: v })} scale={3} maxDec={decOf(p)} unit={unitOf(p)} /></Field>
              <Field label={`Kirim narxi, 1 ${unitOf(p)}`}><MoneyInput value={l.price} onValue={(v) => setLine(l.key, { price: v })} cur={cur} /></Field>
            </div>
            {sm > 0 && <div class="small">Summa: <b>{fmtAmt(cur, sm)}</b>{weightOf(p, base) ? `, og‘irligi ${fmtKg(weightOf(p, base))}` : ''}</div>}
          </div>
        );
      })}
      <button type="button" class="btn" onClick={() => setLines((ls) => [...ls, { key: uid(), productId: goods.find((g) => !ls.some((x) => x.productId === g.id))?.id || goods[0].id, qty: null, price: null }])}><Icon name="plus" size={18} />Yana tovar</button>
    </div>
  );
}

function LoadNew() {
  const sets = settings.value;
  const q0 = route.value.q;
  const [supplierId, setSupplierId] = useState(q0.s && maps.value.suppliers.has(q0.s) ? q0.s : '');
  const [what, setWhat] = useState<What>('wood');
  const hasWood = what !== 'goods', hasGoods = what !== 'wood';
  const firstGoods = activeProducts.value.find((p) => isGoods(p));
  const [gLines, setGLines] = useState<GLine[]>(() => [{ key: uid(), productId: firstGoods?.id || '', qty: null, price: firstGoods?.cost && firstGoods.cur === 'UZS' ? firstGoods.cost : null }]);
  const [gCur, setGCur] = useState<Cur>('UZS');
  const [gPaid, setGPaid] = useState<number | null>(null);
  const [truck, setTruck] = useState('');
  const [driver, setDriver] = useState('');
  const [species, setSpecies] = useState(sets.species?.[0] || 'Qarag‘ay');
  // Ro‘yxatda yo‘q yog‘och turi qo‘lda yoziladi (egasi/menejer saqlasa ro‘yxatga ham qo‘shiladi)
  const [spOther, setSpOther] = useState(!(sets.species || []).length);
  const sp = species.trim();
  const [method, setMethod] = useState<Method>('size');
  // O‘lcham bo‘yicha: uzunlik × eni × qalinligi × soni
  const [sizeRows, setSizeRows] = useState<LoadRow[]>([]);
  const [sL, setSL] = useState<number | null>(6000);
  const [sW, setSW] = useState<number | null>(null);
  const [sT, setST] = useState<number | null>(null);
  const [sN, setSN] = useState(1);
  // GOST va qo‘lda: umumiy uzunlik
  const [len, setLen] = useState(6000);
  const [lenOther, setLenOther] = useState<number | null>(null);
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
  const m: Method = method === 'gost' && !gostOk ? 'manual' : method;

  // O‘lcham: kiritilayotgan (hali "Qo‘shish" bosilmagan) qator ham hisobga kiradi
  const sizeErr = (l: number | null, w: number | null, t: number | null) =>
    !l || l < 500 || l > 15000 ? 'Uzunlik 0,5–15 m bo‘lsin' : !w || w < 5 || w > 1500 ? 'Enini kiriting (sm)' : !t || t < 5 || t > 1500 ? 'Qalinligini kiriting (sm)' : '';
  const pending: LoadRow | null = !sizeErr(sL, sW, sT) && sN > 0 ? { d: 0, l: sL!, w: sW!, t: sT!, n: sN, vol: sizePiece({ l: sL!, w: sW!, t: sT! }) * sN } : null;
  const mergeRow = (list: LoadRow[], r: LoadRow): LoadRow[] => {
    const same = list.find((x) => x.l === r.l && x.w === r.w && x.t === r.t);
    if (same) return list.map((x) => (x === same ? { ...x, n: x.n + r.n, vol: x.vol + r.vol } : x));
    return [...list, { ...r, d: list.reduce((a, x) => Math.max(a, x.d), 0) + 1 }];
  };
  const allSize = pending ? mergeRow(sizeRows, pending) : sizeRows;
  const addSize = () => {
    const e = sizeErr(sL, sW, sT);
    if (e) { toast(e, true); return; }
    if (sN <= 0) { toast('Sonini kiriting', true); return; }
    setSizeRows(allSize); setSW(null); setST(null); setSN(1);
  };

  const gostRows: LoadRow[] = Object.entries(tally).filter(([, n]) => n > 0).map(([d, n]) => ({ d: Number(d), n, vol: (gostVolume(Number(d), realLen) || 0) * n })).sort((a, b) => a.d - b.d);
  const rows: LoadRow[] = m === 'size' ? allSize : m === 'gost' ? gostRows : [];
  const cnt = m === 'manual' ? count : rows.reduce((a, r) => a + r.n, 0);
  const vol = m === 'manual' ? (manVol || 0) : rows.reduce((a, r) => a + r.vol, 0);
  const loadLen = m === 'size' ? rows.reduce((a, r) => Math.max(a, r.l || 0), 0) : realLen;
  const total = price ? priceByVol(price, vol) : 0;
  const r100 = rate.value;
  const lenErr = m === 'size' ? (!rows.length ? (sizeErr(sL, sW, sT) || 'Sonini kiriting') : '') : !realLen || realLen < 1000 || realLen > 15000 ? 'Uzunlikni kiriting' : '';
  // Qurilish mollari: asosiy miqdor 1/1000 birlik, summa = narx × miqdor
  const gCalc = gLines.map((l) => { const p = maps.value.products.get(l.productId); const base = p && l.qty && l.qty > 0 ? Math.round(l.qty) : 0; return { l, p, base, sum: base && l.price !== null && l.price >= 0 ? mulDivRound(l.price, base, 1000) : 0 }; });
  const gOk = gCalc.filter((c) => c.p && c.base > 0);
  const gTotal = sum(gOk.map((c) => c.sum));
  const gPd = gPaid ?? 0;
  const gGrams = sum(gOk.map((c) => weightOf(c.p, c.base)));
  const gErr = !gOk.length ? 'Qurilish mollari: tovar va miqdorni kiriting' : gOk.some((c) => c.l.price === null || c.l.price < 0) ? 'Qurilish mollari: kirim narxini kiriting' : new Set(gOk.map((c) => c.l.productId)).size !== gOk.length ? 'Bir tovar ikki qatorda: birlashtiring' : gPd < 0 || gPd > gTotal ? 'Tovar uchun to‘lov jami summadan oshmasin' : '';
  const wErr = sp.length < 2 ? 'Yog‘och turi nomini yozing' : sp.length > 40 ? 'Yog‘och turi nomi juda uzun' : lenErr ? lenErr : cnt <= 0 ? `${Raw()} sonini kiriting` : vol <= 0 ? 'Hajm 0' : price === null || price < 0 ? '1 m³ narxini kiriting' : (paid || 0) < 0 || (paid || 0) > total ? 'To‘langan summa jami summadan oshmasin' : '';
  const err = !supplierId ? 'Ta’minotchini tanlang' : hasWood && wErr ? wErr : hasGoods && gErr ? gErr : !r100 ? 'Avval dollar kursini kiriting' : '';
  const tap = (d: number) => setTally({ ...tally, [d]: Math.max(0, (tally[d] || 0) + (minus ? -1 : 1)) });
  const addRow = () => { if (!dIn || !gostVolume(dIn, realLen)) { toast(`${dIn || ''} sm diametr ${fmtLen(realLen)} uchun jadvalda yo‘q`, true); return; } setTally({ ...tally, [dIn]: (tally[dIn] || 0) + nIn }); setDIn(null); setNIn(1); };
  const save = async () => {
    if (err || busy) { if (err) toast(err, true); return; }
    const dup = hasWood && live(db.value.loads).find((l) => l.supplierId === supplierId && l.vol === vol && l.total === total && Date.now() - (l.ct || l.at) < 120_000);
    if (dup && !(await ask({ title: 'Takroriy yuk?', text: 'Xuddi shunday yuk 2 daqiqa oldin kiritilgan. Baribir saqlaysizmi?', ok: 'Ha, saqlash' }))) return;
    setBusy(true);
    try {
      const tr = truck.trim().toUpperCase(), dr = driver.trim(), nt = note.trim();
      const doc = hasWood ? await put('loads', { at, supplierId, truck: tr, driver: dr, species: sp, len: loadLen, method: m, rows, count: cnt, vol, price: price!, cur, total, rate100: r100, paid: paid || 0, payMethod, note: nt }) : null;
      const rc = hasGoods ? await put('receipts', { at, supplierId, ...(doc ? { loadId: doc.id } : {}), items: gOk.map((c) => ({ productId: c.l.productId, dona: c.base, price: c.l.price!, sum: c.sum })), cur: gCur, total: gTotal, rate100: r100, paid: gPd, payMethod, note: [tr && `Mashina ${tr}`, nt].filter(Boolean).join('. ') }) : null;
      if (doc && isBoss(role.value) && !(sets.species || []).includes(sp)) { try { await update('settings', 'main', { species: [...(sets.species || []), sp] }); } catch { /* ro‘yxatga qo‘shilmasa ham yuk saqlangan */ } }
      toast(doc && rc ? `Yuk qabul qilindi: ${fmtVol(vol)} va ${gOk.length} xil tovar` : doc ? `Yuk qabul qilindi: ${fmtVol(vol)}` : `Tovar kirimi saqlandi: ${gOk.length} xil, ${fmtAmt(gCur, gTotal)}`);
      go(doc ? 'loads/' + doc.id : 'supply/' + rc!.id);
    } catch (e: any) { toast(e?.message || 'Xato', true); } finally { setBusy(false); }
  };
  const suppliers = live(db.value.suppliers).filter((s) => s.active !== false);
  const delSize = (d: number) => setSizeRows(sizeRows.filter((x) => x.d !== d));
  return (
    <Shell title="Yuk qabul qilish" sub={`${Raw()}ni o‘lchash va hajmni hisoblash`} actions={<button class="icon-btn" aria-label="Orqaga" onClick={() => back('loads')}><Icon name="close" /></button>}>
      <div class="cols" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr))">
        <section class="stack">
          <Field label="Nima keldi"><Seg value={what} onChange={setWhat} options={[['wood', 'Yog‘och'], ['goods', 'Qurilish mollari'], ['both', 'Ikkalasi']]} /></Field>
          <Field label="Ta’minotchi"><Picker value={supplierId} onChange={setSupplierId} items={suppliers.map((s) => ({ id: s.id, name: s.name, sub: s.phone }))} placeholder="Nomini yozing" addLabel="Yangi ta’minotchi" onAdd={async (name) => { const d = await put('suppliers', { name, active: true }); setSupplierId(d.id); }} /></Field>
          <div class="grid2">
            <Field label="Mashina raqami"><input class="inp" value={truck} placeholder="40 123 ABC" onInput={(e) => setTruck((e.target as HTMLInputElement).value)} /></Field>
            <Field label="Haydovchi"><input class="inp" value={driver} onInput={(e) => setDriver((e.target as HTMLInputElement).value)} /></Field>
          </div>
          {hasWood && <>
          <Field label="Yog‘och turi"><Seg value={spOther ? '+' : species} onChange={(v) => { if (v === '+') { setSpOther(true); setSpecies(''); } else { setSpOther(false); setSpecies(v); } }} options={[...(sets.species || []).map((s) => [s, s] as [string, string]), ['+', '+ Qo‘lda yozish']]} /></Field>
          {spOther && <Field label="Yog‘och turi nomi" hint={isBoss(role.value) ? 'Saqlanganda ro‘yxatga ham qo‘shiladi, keyingi safar tanlanadi' : 'Faqat shu yuk uchun yoziladi'}><input class="inp" value={species} maxLength={40} placeholder="Masalan: Listvennitsa" autoFocus onInput={(e) => setSpecies((e.target as HTMLInputElement).value)} /></Field>}
          <Field label="Hajm qanday hisoblanadi">
            <Seg value={method} onChange={(v) => setMethod(v as Method)} options={[['size', 'O‘lcham bo‘yicha'], ['gost', 'Dumaloq (GOST)'], ['manual', 'Hajmni qo‘lda yozish']]} />
          </Field>
          {m === 'size' && (
            <div class="stack">
              <span class="muted small">Har o‘lcham uchun uzunlik, eni, qalinligi va sonini yozing: hajm (m³) o‘zi hisoblanadi. Boshqa o‘lcham bo‘lsa “Qo‘shish”ni bosing.</span>
              <div class="grid2">
                <Field label="Uzunlik"><NumInput value={sL} onValue={setSL} scale={3} unit="m" maxDec={2} /></Field>
                <Field label="Eni"><NumInput value={sW} onValue={setSW} scale={1} unit="sm" maxDec={1} placeholder="20" /></Field>
              </div>
              <div class="grid2">
                <Field label="Qalinligi"><NumInput value={sT} onValue={setST} scale={1} unit="sm" maxDec={1} placeholder="15" /></Field>
                <Field label="Soni"><Stepper value={sN} min={1} onValue={setSN} /></Field>
              </div>
              <div class="row between" style="gap:8px">
                <span class="small">{pending ? <>1 dona: <b>{fmtVol(sizePiece(pending), 4)}</b> × {fmtInt(pending.n)} = <b>{fmtVol(pending.vol, 3)}</b></> : <span class="muted">Uzunlik × eni × qalinligi × soni</span>}</span>
                <button type="button" class="btn dark" onClick={addSize}>Qo‘shish</button>
              </div>
              {allSize.length > 0 && (
                <div class="tbl-wrap"><table class="tbl"><thead><tr><th>O‘lcham</th><th class="r">1 dona</th><th class="r">Soni</th><th class="r">Hajm</th><th /></tr></thead>
                  <tbody>{allSize.map((r) => { const added = sizeRows.some((x) => x.d === r.d); return (
                    <tr key={r.d + '-' + r.l + '-' + r.w + '-' + r.t} class={added ? '' : 'muted'}><td><b>{fmtLen(r.l || 0)} × {sizeText(r)}</b>{!added && <div class="small muted">kiritilmoqda</div>}</td><td class="r">{fmtVol(sizePiece(r), 4)}</td><td class="r">{fmtInt(r.n)}</td><td class="r"><b>{fmtVol(r.vol, 3)}</b></td>
                      <td class="r">{added && <button type="button" class="icon-btn" style="width:36px;height:36px" aria-label={`${rowText({ method: 'size' }, r)} qatorini o‘chirish`} onClick={() => delSize(r.d)}><Icon name="trash" size={18} /></button>}</td></tr>
                  ); })}</tbody>
                  <tfoot><tr><td>Jami</td><td /><td class="r">{fmtInt(cnt)}</td><td class="r">{fmtVol(vol, 3)}</td><td /></tr></tfoot></table></div>
              )}
            </div>
          )}
          {m !== 'size' && <Field label="Uzunlik"><Seg value={String(len)} onChange={(v) => setLen(Number(v))} options={[...GOST_LENGTHS.map((l) => [String(l), fmtLen(l)] as [string, string]), ['-1', 'Boshqa']]} /></Field>}
          {m !== 'size' && len === -1 && <Field label="Boshqa uzunlik" hint={method === 'gost' && !gostOk ? 'Bu uzunlik GOST jadvalida yo‘q: hajm qo‘lda yoziladi' : undefined}><NumInput value={lenOther} onValue={setLenOther} scale={3} unit="m" maxDec={2} /></Field>}
          {m === 'gost' && (
            <div class="stack">
              <div class="row between"><span class="muted small">Har {raw()}ni o‘lchab, diametrini bosing (yuqori kesik, po‘stloqsiz, sm)</span><button type="button" class={'btn sm ' + (minus ? 'danger' : '')} onClick={() => setMinus(!minus)}>{minus ? '− ayirish rejimi' : '+ qo‘shish rejimi'}</button></div>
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
              {gostRows.length > 0 && (
                <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Diametr</th><th class="r">1 dona</th><th class="r">Soni</th><th class="r">Hajm</th><th /></tr></thead>
                  <tbody>{gostRows.map((r) => <tr key={r.d}><td><b>{r.d} sm</b></td><td class="r">{fmtVol(gostVolume(r.d, realLen)!, 3)}</td><td class="r">{r.n}</td><td class="r"><b>{fmtVol(r.vol, 3)}</b></td><td class="r"><button type="button" class="icon-btn" style="width:36px;height:36px" aria-label={`${r.d} sm qatorini o‘chirish`} onClick={() => { const t = { ...tally }; delete t[r.d]; setTally(t); }}><Icon name="trash" size={18} /></button></td></tr>)}</tbody>
                  <tfoot><tr><td>Jami</td><td /><td class="r">{cnt}</td><td class="r">{fmtVol(vol, 3)}</td><td /></tr></tfoot></table></div>
              )}
              <p class="small muted" style="margin:0">Hajm GOST 2708-75 “Yumaloq yog‘och. Hajm jadvallari” bo‘yicha. {GOST_DIAMETERS[0]}–{GOST_DIAMETERS[GOST_DIAMETERS.length - 1]} sm, 16 sm dan yuqori juft diametrlar.</p>
            </div>
          )}
          {m === 'manual' && (
            <div class="grid2">
              <Field label={`${Raw()} soni`}><Stepper value={count} onValue={setCount} /></Field>
              <Field label="Umumiy hajm"><NumInput value={manVol} onValue={setManVol} scale={9} maxDec={3} unit="m³" /></Field>
            </div>
          )}
          </>}
          {hasGoods && (
            <section class="stack" style="gap:8px">
              <h2 style="font-size:17px;margin:4px 0 0">Qurilish mollari</h2>
              <span class="small muted">Sement, mix, fanera va boshqalar: o‘z birligida (qop, kg, list…). Ombor qoldig‘i, tannarx va ta’minotchi qarzi o‘zi hisoblanadi.</span>
              <GoodsLines lines={gLines} setLines={setGLines} cur={gCur} />
            </section>
          )}
        </section>
        <section class="stack">
          {hasWood && <>
          {hasGoods && <b><Icon name="tree" size={16} /> {Raw()} uchun</b>}
          <div class="grid2"><Field label="Narx valyutasi"><Seg value={cur} onChange={(c) => { setCur(c); setPrice(null); setPaid(0); }} options={[['USD', '$'], ['UZS', 'so‘m']]} /></Field><Field label="1 m³ narxi"><MoneyInput value={price} onValue={setPrice} cur={cur} /></Field></div>
          <Field label="Hozir to‘landi"><MoneyInput value={paid} onValue={setPaid} cur={cur} /></Field>
          </>}
          {hasGoods && <>
          {hasWood && <b><Icon name="box" size={16} /> Qurilish mollari uchun</b>}
          <div class="grid2"><Field label="Valyuta"><Seg value={gCur} onChange={(c) => { setGCur(c); setGLines((ls) => ls.map((l) => ({ ...l, price: null }))); setGPaid(null); }} options={[['UZS', 'so‘m'], ['USD', '$']]} /></Field><Field label="Hozir to‘landi"><MoneyInput value={gPaid} onValue={setGPaid} cur={gCur} /></Field></div>
          </>}
          <Field label="To‘lov usuli"><Select value={payMethod} onChange={(v) => setPayMethod(v as PayMethod)} options={Object.entries(PAY_LABEL) as any} /></Field>
          <Field label="Qabul vaqti"><input class="inp" type="datetime-local" value={toLocalInput(at)} onInput={(e) => setAt(fromLocalInput((e.target as HTMLInputElement).value))} /></Field>
          <Field label="Izoh"><textarea class="inp" value={note} onInput={(e) => setNote((e.target as HTMLTextAreaElement).value)} /></Field>
          <div class="panel" style="background:var(--pine);color:var(--pine-ink);border:0;position:sticky;bottom:calc(var(--nav-h) + 10px)">
            {hasWood && <>
            <div class="row between"><span>{fmtInt(cnt)} dona {raw()}</span><b class="big" style="font-size:38px">{fmtVol(vol)}</b></div>
            <div class="row between small" style="margin:6px 0 10px"><span>{price ? `${fmtAmt(cur, price)} × ${fmtVol(vol)}` : 'Narx kiritilmagan'}</span><b>{total ? dual(cur, total, r100) : ''}</b></div>
            {total > 0 && <div class="row between small" style="margin-bottom:10px"><span>{Raw()} uchun qarz qoladi</span><b>{fmtAmt(cur, total - (paid || 0))}</b></div>}
            </>}
            {hasGoods && <>
            <div class="row between"><span>Qurilish mollari: {gOk.length} xil{gGrams ? `, ${fmtKg(gGrams)}` : ''}</span><b style="font-size:22px">{fmtAmt(gCur, gTotal)}</b></div>
            {gTotal > 0 && <div class="row between small" style="margin:6px 0 10px"><span>Tovar uchun qarz qoladi</span><b>{fmtAmt(gCur, gTotal - gPd)}</b></div>}
            </>}
            <button class="btn pri lg block" disabled={busy} onClick={save}>{busy ? 'Saqlanmoqda…' : hasWood ? 'Yukni qabul qilish' : 'Tovarni qabul qilish'}</button>
            {err && (cnt > 0 || gOk.length > 0) && <div class="small" style="margin-top:8px;font-weight:600">{err}</div>}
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
    const rcs = live(db.value.receipts).filter((x) => x.loadId === id);
    const reason = await ask({ title: 'Yukni bekor qilish', text: `Yuk o‘chirilmaydi: hisobdan chiqadi va jurnalda qoladi.${rcs.length ? ' Birga kelgan qurilish mollari kirimi alohida: kerak bo‘lsa uni ham Ta’minot bo‘limida bekor qiling.' : ''}`, input: 'Sababi', ok: 'Bekor qilish', danger: true });
    if (!reason) return;
    await voidDoc('loads', id, reason); await logEvent('bekor', `Yuk bekor qilindi: ${reason}`); toast('Bekor qilindi');
  };
  return (
    <Shell title={maps.value.suppliers.get(l.supplierId)?.name || 'Yuk'} sub={fmtDateTime(l.at)} actions={<button class="icon-btn" aria-label="Orqaga" onClick={() => back('loads')}><Icon name="chevL" /></button>}>
      {l.void && <div class="alert">Bekor qilingan: {l.voidReason}</div>}
      <section class="hero" style="padding-bottom:18px">
        <div class="row between"><span>{fmtInt(l.count)} dona, {rawLabel(l)}</span><span>{l.truck}</span></div>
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
          <Kv k="Hajm usuli" v={l.method === 'gost' ? 'GOST 2708 jadvali' : l.method === 'size' ? 'O‘lcham: uzunlik × eni × qalinligi' : 'Qo‘lda'} />
          <Kv k="1 m³ narxi" v={fmtAmt(l.cur, l.price)} />
          <Kv k="Jami summa" v={dual(l.cur, l.total, l.rate100)} />
          <Kv k="To‘langan" v={`${fmtAmt(l.cur, l.paid)} (${PAY_LABEL[(l.payMethod || 'naqd') as PayMethod]})`} />
          <Kv k="Qarz qoldi" v={fmtAmt(l.cur, l.total - l.paid)} cls={l.total - l.paid > 0 ? 'debt' : ''} />
          <Kv k="Kurs (qabulda)" v={fmtRate(l.rate100)} />
          <Kv k="Kiritdi" v={l.byName || ''} />
          {l.note && <Kv k="Izoh" v={l.note} />}
        </section>
        {l.method === 'size' && (
          <section class="stack" style="gap:8px">
            <h2 style="font-size:17px">O‘lchamlar</h2>
            <div class="tbl-wrap"><table class="tbl"><thead><tr><th>O‘lcham</th><th class="r">Kelgan</th><th class="r">Qoldi</th><th class="r">Hajm</th></tr></thead>
              <tbody>{l.rows.map((r) => <tr key={r.d}><td>{rowText(l, r)}</td><td class="r">{fmtInt(r.n)}</td><td class="r">{fmtInt(s?.restRows.find((x) => x.d === r.d)?.n || 0)}</td><td class="r">{fmtVol(r.vol, 3)}</td></tr>)}</tbody></table></div>
          </section>
        )}
        {l.method === 'gost' && (
          <section class="stack" style="gap:8px">
            <h2 style="font-size:17px">Diametrlar</h2>
            <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Diametr</th><th class="r">Kelgan</th><th class="r">Qoldi</th><th class="r">Hajm</th></tr></thead>
              <tbody>{l.rows.map((r) => <tr key={r.d}><td>{r.d} sm</td><td class="r">{r.n}</td><td class="r">{s?.restRows.find((x) => x.d === r.d)?.n || 0}</td><td class="r">{fmtVol(r.vol, 3)}</td></tr>)}</tbody></table></div>
          </section>
        )}
        <LoadGoods id={id} />
        <LoadResult id={id} />
        <section class="stack" style="gap:8px">
          <h2 style="font-size:17px">Arraga berilgan</h2>
          {batches.length ? batches.map((b) => { const st = bs.get(b.id)!; return (
            <div key={b.id} class="li" style="cursor:default">
              <span class="t">{maps.value.machines.get(b.machineId)?.name}: {fmtInt(b.count)} dona</span><span class="v">{fmtVol(b.vol)}</span>
              <span class="s">{fmtRel(b.at)}, chiqim {fmtVol(st.outVol)}</span><span class="vs">{b.status === 'done' ? <span class="chip ready">Tayyor</span> : <span class="chip saw">Arrada</span>}</span>
            </div>
          ); }) : <Empty title="Hali arraga berilmagan" />}
        </section>
      </div>
      {boss && !l.void && <div class="row"><button class="btn danger" onClick={doVoid}><Icon name="trash" size={18} />Yukni bekor qilish</button></div>}
    </Shell>
  );
}

/** Yuk bilan birga kelgan qurilish mollari (tovar kirimi) */
function LoadGoods({ id }: { id: string }) {
  const rcs = db.value.receipts.filter((x) => x.loadId === id);
  if (!rcs.length) return null;
  const pm = maps.value.products;
  return (
    <section class="stack" style="gap:8px">
      <h2 style="font-size:17px">Birga kelgan qurilish mollari</h2>
      {rcs.map((rc) => (
        <div key={rc.id} class="stack" style="gap:6px">
          {rc.void && <div class="alert">Bekor qilingan: {rc.voidReason}</div>}
          <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Tovar</th><th class="r">Miqdor</th><th class="r">Narx</th><th class="r">Summa</th></tr></thead>
            <tbody>{rc.items.map((it, i) => { const p = pm.get(it.productId); return <tr key={i}><td>{fullName(p) || '—'}</td><td class="r">{fmtQ(p, it.dona)}</td><td class="r">{fmtAmt(rc.cur, it.price)} / {unitOf(p)}</td><td class="r"><b>{fmtAmt(rc.cur, it.sum)}</b></td></tr>; })}</tbody>
            <tfoot><tr><td>Jami</td><td /><td /><td class="r">{fmtAmt(rc.cur, rc.total)}</td></tr></tfoot></table></div>
          <div class="row between small"><span>To‘landi {fmtAmt(rc.cur, rc.paid)}{rc.total - rc.paid > 0 ? <>, <span class="debt">qarz {fmtAmt(rc.cur, rc.total - rc.paid)}</span></> : ''}</span><button class="btn sm ghost" onClick={() => go('supply/' + rc.id)}>Kirimni ochish</button></div>
        </div>
      ))}
    </section>
  );
}

/** Yuk natijasi: kelgan → arraga berilgan → chiqqan mahsulot. Oddiy formula bilan. */
function LoadResult({ id }: { id: string }) {
  const o = loadOutcome(db.value, id);
  if (!o) return null;
  const st = o.stat;
  const pm = maps.value.products;
  const given = st.outCount, givenVol = st.outVol;
  const pp = perPiece(o.doneOuts, o.doneCount);
  return (
    <section class="stack" style="gap:8px">
      <h2 style="font-size:17px">Natija: kirdi → arraga → chiqdi</h2>
      <div class="panel tint stack" style="gap:2px">
        <Kv k="Kelgan" v={`${fmtInt(st.inCount)} dona, ${fmtVol(st.inVol)}`} />
        <Kv k="Arraga berilgan" v={`${fmtInt(given)} dona, ${fmtVol(givenVol)}`} />
        {st.openVol > 0 && <Kv k="Shundan hozir arrada" v={fmtVol(st.openVol)} />}
        <Kv k="Omborda qoldi" v={`${fmtInt(st.restCount)} dona, ${fmtVol(st.restVol)}`} />
      </div>
      {o.outs.length ? (
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Chiqqan mahsulot</th><th class="r">Dona</th><th class="r">Metr</th><th class="r">m³</th></tr></thead>
          <tbody>{o.outs.map((x) => <tr key={x.productId}><td>{pm.get(x.productId)?.name || '—'}</td><td class="r">{fmtInt(x.dona)}</td><td class="r">{fmtLen(x.len, false)}</td><td class="r">{fmtVol(x.vol, 3, false)}</td></tr>)}</tbody>
          <tfoot><tr><td>Jami</td><td class="r">{fmtInt(o.outDona)}</td><td class="r">{fmtLen(o.outs.reduce((a, x) => a + x.len, 0), false)}</td><td class="r">{fmtVol(o.outVol, 3, false)}</td></tr></tfoot></table></div>
      ) : <Empty title="Hali mahsulot chiqmagan" />}
      {o.doneVol > 0 && (
        <div class="panel stack" style="gap:2px">
          <Kv k="Yakunlangan partiyalar" v={`${fmtInt(o.doneCount)} dona, ${fmtVol(o.doneVol)}`} />
          <Kv k="Ulardan chiqqan mahsulot" v={fmtVol(o.doneOutVol)} />
          <Kv k="Chiqim" v={`${String(Math.round(o.yieldPct * 1000) / 10).replace('.', ',')}%`} />
          <Kv k="Otxod va qipiq" v={fmtVol(o.waste)} />
          {pp.length > 0 && <Kv k={`1 dona ${raw()}dan o‘rtacha`} v={pp.map((x) => `${String(x.dona).replace('.', ',')} dona ${pm.get(x.productId)?.name || ''}`).join(', ')} />}
        </div>
      )}
      <p class="small muted" style="margin:0">Formula: kelgan = arraga berilgan + omborda qolgan. Yakunlangan partiya: berilgan {raw()} = chiqqan mahsulot + otxod. Chiqim = mahsulot ÷ {raw()}.</p>
    </section>
  );
}

export { rate };
