import { useState } from 'preact/hooks';
import { Shell } from '../ui/shell';
import { Empty, RangePick, Kv, Seg, useMore, toast, ask } from '../ui/kit';
import { Icon } from '../ui/icons';
import { db, update, voidDoc } from '../data/store';
import { role, session, logEvent } from '../data/auth';
import { can, isBoss } from '../data/perm';
import { openDialog } from '../ui/dialog';
import { payroll, live } from '../domain/calc';
import { fmtUZS, fmtVol, fmtScaled, sum, fmtAmt, fmtInt } from '../lib/num';
import { maps } from '../ui/hooks';
import { rangeOf, fmtDateTime, fmtDate, dayKey } from '../lib/dates';
import { PAY_LABEL, ROLE_LABEL, type Role } from '../data/types';
import { go, back, route } from '../ui/router';

const PAY_TXT = { kunbay: 'Kunbay', ishbay: 'Ishbay', oylik: 'Oylik' };
/** Lavozimiga qarab ilovadagi roli (login berishda oldindan tanlanadi) */
const roleOf = (position?: string): Role => position === 'Sotuvchi' ? 'sotuvchi' : position === 'Omborchi' ? 'omborchi' : 'arrachi';
/** Hodim kartasiga bog‘langan login (bo‘lsa) */
const userOf = (empId: string) => db.value.users.find((u) => u.empId === empId && !u.del);

/** Hodimning ilovaga kirishi: login va paroli bor-yo‘qligi; egasi shu yerdan beradi */
function AppAccess({ empId, name, position }: { empId: string; name: string; position?: string }) {
  const r = role.value;
  const u = userOf(empId);
  const egasi = r === 'egasi';
  return (
    <section class="panel stack" style="gap:8px" aria-label="Ilovaga kirish">
      <h2 style="font-size:17px">Ilovaga kirish</h2>
      {u ? (
        <>
          <Kv k="Login" v={<b>{u.login}</b>} />
          <Kv k="Roli" v={ROLE_LABEL[u.role]} />
          <Kv k="Holati" v={u.active ? 'Faol' : 'To‘xtatilgan'} cls={u.active ? '' : 'debt'} />
          {egasi && <div class="row"><button class="btn sm" onClick={() => openDialog('user', { id: u.id })}><Icon name="edit" size={16} />Tahrirlash</button></div>}
        </>
      ) : (
        <>
          <span class="small muted">Hali login yo‘q. Login va parol berilsa, {name} o‘z telefonidan kirib ishlaydi: {roleOf(position) === 'sotuvchi' ? 'sotuv qiladi' : roleOf(position) === 'omborchi' ? 'yuk qabul qiladi, omborni yuritadi' : 'kelgan yukdan nechta olganini belgilaydi, tayyor mahsulotni kiritadi'}. Foyda va hisobotlarni ko‘rmaydi.</span>
          {egasi ? <div class="row"><button class="btn pri" onClick={() => openDialog('user', { empId, name, role: roleOf(position) })}><Icon name="lock" size={18} />Login va parol berish</button></div> : <span class="small">Login va parolni egasi beradi.</span>}
        </>
      )}
    </section>
  );
}

const units = (u: number, label: string) => label.startsWith('m³') ? fmtVol(u) : label.startsWith('dona') ? `${fmtScaled(Math.round(u * 10), 1, 1, true)} dona` : `${fmtScaled(Math.round(u * 10), 1, 1, true)} kun`;
/** Stavka nima uchun: "/ 1 dona yog‘och" va h.k. */
const rateUnit = (e: { pay: string; basis?: string }) => e.pay === 'kunbay' ? ' / kun' : e.pay === 'oylik' ? ' / oy' : e.basis === 'dona' ? ' / 1 dona mahsulot' : e.basis === 'log_dona' ? ' / 1 dona yog‘och' : e.basis === 'm3_out' ? ' / 1 m³ mahsulot' : ' / 1 m³ yog‘och';

export function StaffPage() {
  const id = route.value.parts[1];
  if (id) return <EmpView id={id} />;
  const r = role.value;
  const me = session.value!;
  const [range, setRange] = useState(rangeOf('month'));
  const boss = isBoss(r);
  let emps = live(db.value.employees).filter((e) => e.active);
  if (!boss && r !== 'omborchi') emps = emps.filter((e) => e.id === me.empId);
  const rows = emps.map((e) => ({ e, p: payroll(db.value, e, range.from, range.to) }));
  return (
    <Shell title="Hodimlar va ish haqi" actions={boss ? <button class="btn pri sm" onClick={() => openDialog('employee')}><Icon name="plus" size={18} />Hodim</button> : null}>
      <RangePick value={range} onChange={setRange} />
      <div class="row">
        {can(r, 'attendance') && <button class="btn" onClick={() => openDialog('attendance')}><Icon name="calendar" size={18} />Davomat</button>}
        {can(r, 'salaryPays') && <button class="btn" onClick={() => openDialog('salaryPay')}><Icon name="cash" size={18} />Avans yoki ish haqi berish</button>}
      </div>
      {boss && rows.length > 0 && <div class="figs"><div class="fig"><span class="l">Hisoblangan</span><span class="b">{fmtUZS(sum(rows.map((x) => x.p.earned)))}</span></div><div class="fig"><span class="l">Berildi</span><span class="b">{fmtUZS(sum(rows.map((x) => x.p.paid)))}</span></div><div class="fig"><span class="l">Berilishi kerak</span><span class="b debt">{fmtUZS(sum(rows.map((x) => x.p.balance)))}</span></div></div>}
      {!rows.length && <Empty title={boss ? 'Hodimlar qo‘shilmagan' : 'Hodim kartangiz bog‘lanmagan'} text={boss ? 'Arrachilar (ishbay), yordamchilar (kunbay) va oylikdagi xodimlarni qo‘shing.' : 'Egasidan foydalanuvchingizni hodim kartasiga bog‘lashni so‘rang.'} action={boss && <button class="btn pri" onClick={() => openDialog('employee')}>Hodim qo‘shish</button>} />}
      {rows.length > 0 && (
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>Hodim</th><th>Turi</th><th class="r">Ish</th><th class="r">Hisoblandi</th><th class="r">Berildi</th><th class="r">Qoldi</th></tr></thead>
          <tbody>{rows.map(({ e, p }) => <tr key={e.id} style="cursor:pointer" onClick={() => go('staff/' + e.id)}><td><b>{e.name}</b><div class="small muted">{e.position}{boss && userOf(e.id) ? `, login: ${userOf(e.id)!.login}` : ''}</div></td><td>{PAY_TXT[e.pay]}</td><td class="r">{units(p.units, p.unitLabel)}</td><td class="r">{fmtUZS(p.earned)}</td><td class="r">{fmtUZS(p.paid)}</td><td class={'r' + (p.balance > 0 ? ' debt' : '')}><b>{fmtUZS(p.balance)}</b></td></tr>)}</tbody>
        </table></div>
      )}
    </Shell>
  );
}

function EmpView({ id }: { id: string }) {
  const e = db.value.employees.find((x) => x.id === id);
  const r = role.value;
  const [range, setRange] = useState(rangeOf('month'));
  if (!e) return <Shell title="Hodim"><Empty title="Topilmadi" /></Shell>;
  const p = payroll(db.value, e, range.from, range.to);
  const pays = live(db.value.salaryPays).filter((x) => x.empId === id && x.at >= range.from && x.at <= range.to).reverse();
  const att = live(db.value.attendance).filter((a) => a.empId === id).filter((a) => { const t = new Date(a.day + 'T12:00').getTime(); return t >= range.from && t <= range.to; }).sort((a, b) => a.day < b.day ? 1 : -1);
  const work = e.pay === 'ishbay' ? live(db.value.batches).filter((b) => b.workers.includes(id) && b.status === 'done' && (b.doneAt || 0) >= range.from && (b.doneAt || 0) <= range.to).reverse() : [];
  const [shownW, moreW] = useMore(work, 20);
  const boss = isBoss(r);
  // Hisob qanday chiqdi: mahsulotga bog‘liq asosda mahsulot kiritilmay yopilgan partiyalar haq bermaydi — ogohlantiriladi
  const outBased = e.pay === 'ishbay' && (e.basis === 'dona' || e.basis === 'm3_out' || e.basis === 'product');
  const outsOf = new Set(live(db.value.outputs).map((o) => o.batchId));
  const emptyB = outBased ? work.filter((b) => !outsOf.has(b.id)) : [];
  const byProd = new Map<string, number>();
  if (e.pay === 'ishbay' && (e.basis === 'dona' || e.basis === 'm3_out')) for (const o of live(db.value.outputs)) if (o.at >= range.from && o.at <= range.to && o.workers.includes(id)) byProd.set(o.productId, (byProd.get(o.productId) || 0) + o.dona / (o.workers.length || 1));
  const formula = e.pay === 'ishbay' && e.basis !== 'product' ? `${units(p.units, p.unitLabel)}${e.basis === 'log_dona' ? ' yog‘och' : e.basis === 'dona' ? ' mahsulot' : ''} × ${fmtUZS(e.rate)} = ${fmtUZS(p.base)}` : e.pay === 'kunbay' ? `${units(p.units, 'kun')} × ${fmtUZS(e.rate)} = ${fmtUZS(p.base)}` : '';
  const voidPay = async (pid: string) => { const reason = await ask({ title: 'Bekor qilish', input: 'Sababi', ok: 'Bekor qilish', danger: true }); if (!reason) return; await voidDoc('salaryPays', pid, reason); await logEvent('bekor', `Ish haqi amali bekor qilindi: ${reason}`); toast('Bekor qilindi'); };
  const deactivate = async () => { if (!(await ask({ title: 'Ishdan bo‘shatish', text: `${e.name} ro‘yxatdan chiqadi, tarix saqlanadi.`, ok: 'Tasdiqlash', danger: true }))) return; await update('employees', id, { active: false }); back('staff'); };
  return (
    <Shell title={e.name} sub={`${e.position || ''}, ${PAY_TXT[e.pay]}: ${e.pay === 'ishbay' && e.basis === 'product' ? 'mahsulot turiga qarab' : fmtUZS(e.rate) + rateUnit(e)}`} actions={<button class="icon-btn" aria-label="Orqaga" onClick={() => back('staff')}><Icon name="chevL" /></button>}>
      <RangePick value={range} onChange={setRange} />
      <div class="figs">
        <div class="fig"><span class="l">Ish</span><span class="b">{units(p.units, p.unitLabel)}</span><span class="n">{p.unitLabel}</span></div>
        <div class="fig"><span class="l">Hisoblandi</span><span class="b">{fmtUZS(p.earned)}</span><span class="n">asosiy {fmtUZS(p.base)}{p.bonus ? `, bonus ${fmtUZS(p.bonus)}` : ''}{p.fine ? `, jarima ${fmtUZS(p.fine)}` : ''}</span></div>
        <div class="fig"><span class="l">Berildi</span><span class="b">{fmtUZS(p.paid)}</span></div>
        <div class="fig"><span class="l">Qoldi</span><span class={'b' + (p.balance > 0 ? ' debt' : '')}>{fmtUZS(p.balance)}</span></div>
      </div>
      {(formula || emptyB.length > 0) && (
        <section class="panel tint stack pay-calc" style="gap:6px" aria-label="Ish haqi hisobi">
          {formula && <div><span class="muted small">Hisob:</span> <b>{formula}</b>{p.bonus || p.fine ? <span class="small"> + bonus {fmtUZS(p.bonus)} − jarima {fmtUZS(p.fine)}</span> : null}</div>}
          {byProd.size > 0 && <div class="small">{[...byProd.entries()].map(([pid, n]) => `${maps.value.products.get(pid)?.name || '—'}: ${fmtScaled(Math.round(n * 10), 1, 1, true)} dona`).join(' · ')}</div>}
          {emptyB.length > 0 && <div class="alert warn">{emptyB.length} ta partiyadan ({fmtInt(emptyB.reduce((a, b) => a + b.count, 0))} dona yog‘och) mahsulot kiritilmagan, shuning uchun ular uchun haq hisoblanmadi. Arra sexi → Yakunlangan partiyalar → “Qayta ochish” va chiqqan mahsulotni kiriting.{boss ? ' Agar haq arralangan yog‘och uchun bo‘lsa: Tahrirlash → “Arralangan yog‘och, dona”.' : ''}</div>}
        </section>
      )}
      <div class="row">
        {can(r, 'salaryPays') && <button class="btn pri" onClick={() => openDialog('salaryPay', { empId: id })}><Icon name="cash" size={18} />Avans, ish haqi, bonus</button>}
        {boss && <button class="btn" onClick={() => openDialog('employee', { id })}><Icon name="edit" size={18} />Tahrirlash</button>}
        {boss && <button class="btn ghost danger" onClick={deactivate}>Ishdan bo‘shatish</button>}
      </div>
      {boss && <AppAccess empId={id} name={e.name} position={e.position} />}
      <div class="cols">
        {boss && <section class="stack" style="gap:6px"><h2 style="font-size:17px">To‘lovlar</h2>
          {pays.length ? pays.map((x) => <div key={x.id} class="li" style="cursor:default"><span class="t">{{ avans: 'Avans', oylik: 'Ish haqi', bonus: 'Bonus', jarima: 'Jarima' }[x.kind]}</span><span class="v">{fmtAmt('UZS', x.amt)}</span><span class="s">{fmtDateTime(x.at)}{x.kind === 'avans' || x.kind === 'oylik' ? `, ${PAY_LABEL[x.method]}` : ''}{x.note ? `, ${x.note}` : ''}</span><span class="vs"><button class="btn sm ghost danger" onClick={() => voidPay(x.id)}>Bekor</button></span></div>) : <Empty title="Bu davrda to‘lov yo‘q" />}
        </section>}
        {e.pay !== 'ishbay' && <section class="stack" style="gap:6px"><h2 style="font-size:17px">Davomat</h2>
          {att.length ? att.map((a) => <div key={a.id} class="kv"><span>{fmtDate(new Date(a.day + 'T12:00').getTime())}</span><span>{a.part === 1 ? 'Keldi' : a.part === 0.5 ? 'Yarim kun' : 'Kelmadi'}</span></div>) : <Empty title="Davomat belgilanmagan" />}
        </section>}
        {p.lines && <section class="stack" style="gap:6px"><h2 style="font-size:17px">Mahsulot bo‘yicha ish haqi</h2>
          {p.lines.length ? <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Mahsulot</th><th class="r">Dona</th><th class="r">Narx</th><th class="r">Haq</th></tr></thead>
            <tbody>{p.lines.map((l) => { const pr = maps.value.products.get(l.productId); return <tr key={l.productId}><td>{pr?.name || '—'}</td><td class="r">{fmtInt(Math.round(l.dona * 10) / 10)}</td><td class="r">{pr?.sawPay?.rate ? `${fmtUZS(pr.sawPay.rate)} / ${pr.sawPay.unit === 'm3' ? 'm³' : pr.sawPay.unit}` : '—'}</td><td class="r"><b>{fmtUZS(l.sum)}</b></td></tr>; })}</tbody>
            <tfoot><tr><td>Jami</td><td class="r">{fmtInt(Math.round(p.units))}</td><td /><td class="r">{fmtUZS(p.base)}</td></tr></tfoot></table></div> : <Empty title="Bu davrda mahsulot kiritilmagan" />}
          {p.missing && p.missing.length > 0 && <div class="alert warn">Arrachi haqi belgilanmagan mahsulotlar: {p.missing.map((id) => maps.value.products.get(id)?.name).join(', ')}. Ular uchun haq hisoblanmadi.</div>}
        </section>}
        {e.pay === 'ishbay' && <section class="stack" style="gap:6px"><h2 style="font-size:17px">Arralangan partiyalar</h2>
          {shownW.length ? shownW.map((b) => <div key={b.id} class="kv"><span>{fmtDateTime(b.doneAt || b.at)}, {b.workers.length} kishi{!outsOf.has(b.id) ? <b class="debt"> · mahsulot yo‘q</b> : null}</span><span>{fmtInt(b.count)} dona, {fmtVol(Math.round(b.vol / b.workers.length))}</span></div>) : <Empty title="Bu davrda ish yo‘q" />}
          {moreW}
        </section>}
      </div>
      <p class="small muted">Hisob formulasi: {e.pay === 'kunbay' ? 'kunlik haqi × kelgan kunlar (yarim kun = 0,5)' : e.pay === 'oylik' ? 'oylik maosh, to‘liq bo‘lmagan oy kunlar ulushi bo‘yicha' : e.basis === 'product' ? 'har mahsulotning arrachi haqi (1 dona, 1 metr yoki 1 m³ uchun) × chiqargan miqdori (partiyadagi ishchilar soniga teng bo‘linadi)' : e.basis === 'dona' ? '1 dona narxi × tayyor mahsulot (partiyadagi ishchilar soniga bo‘linadi)' : '1 m³ narxi × arralangan hajm (partiyadagi ishchilar soniga teng bo‘linadi)'}, + bonus − jarima. Bugun: {dayKey(Date.now())}.</p>
    </Shell>
  );
}

export function ExpensesPage() {
  const r = role.value;
  const [range, setRange] = useState(rangeOf('month'));
  const [cat, setCat] = useState('all');
  const list = db.value.expenses.filter((e) => e.at >= range.from && e.at <= range.to).reverse();
  const cats = [...new Set(list.filter((e) => !e.void).map((e) => e.cat))];
  const shown0 = list.filter((e) => cat === 'all' || e.cat === cat);
  const [shown, more] = useMore(shown0);
  const byCat = cats.map((c) => ({ c, uzs: sum(list.filter((e) => !e.void && e.cat === c && e.cur === 'UZS').map((e) => e.amt)), usd: sum(list.filter((e) => !e.void && e.cat === c && e.cur === 'USD').map((e) => e.amt)) })).sort((a, b) => b.uzs - a.uzs);
  const voidIt = async (id: string) => { const reason = await ask({ title: 'Harajatni bekor qilish', input: 'Sababi', ok: 'Bekor qilish', danger: true }); if (!reason) return; await voidDoc('expenses', id, reason); await logEvent('bekor', `Harajat bekor qilindi: ${reason}`); toast('Bekor qilindi'); };
  return (
    <Shell title="Harajatlar" actions={can(r, 'expenses') ? <button class="btn pri sm" onClick={() => openDialog('expense')}><Icon name="plus" size={18} />Harajat</button> : null}>
      <RangePick value={range} onChange={setRange} />
      {byCat.length > 0 && <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Turi</th><th class="r">so‘m</th><th class="r">$</th></tr></thead><tbody>{byCat.map((x) => <tr key={x.c}><td>{x.c}</td><td class="r">{fmtAmt('UZS', x.uzs)}</td><td class="r">{x.usd ? fmtAmt('USD', x.usd) : ''}</td></tr>)}</tbody><tfoot><tr><td>Jami</td><td class="r">{fmtAmt('UZS', sum(byCat.map((x) => x.uzs)))}</td><td class="r">{fmtAmt('USD', sum(byCat.map((x) => x.usd)))}</td></tr></tfoot></table></div>}
      {cats.length > 1 && <Seg small value={cat} onChange={setCat} options={[['all', 'Hammasi'], ...cats.map((c) => [c, c] as [string, string])]} />}
      {!list.length && <Empty title="Bu davrda harajat yo‘q" action={can(r, 'expenses') && <button class="btn pri" onClick={() => openDialog('expense')}>Harajat yozish</button>} />}
      <div class="list">{shown.map((e) => <div key={e.id} class={'li' + (e.void ? ' void' : '')} style="cursor:default"><span class="t">{e.cat}{e.note ? `: ${e.note}` : ''}</span><span class="v">{fmtAmt(e.cur, e.amt)}</span><span class="s">{fmtDateTime(e.at)}, {PAY_LABEL[e.method]}, {e.byName}</span><span class="vs">{e.void ? 'bekor' : isBoss(r) ? <button class="btn sm ghost danger" onClick={() => voidIt(e.id)}>Bekor</button> : ''}</span></div>)}</div>
      {more}
    </Shell>
  );
}
