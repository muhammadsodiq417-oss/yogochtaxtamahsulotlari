import { useEffect, useState } from 'preact/hooks';
import { Shell } from '../ui/shell';
import { Sheet, Field, MoneyInput, Seg, Empty, Kv, toast, ask } from '../ui/kit';
import { Icon } from '../ui/icons';
import { db, put, update } from '../data/store';
import { logEvent, session } from '../data/auth';
import { runAndSave, auditBusy } from '../data/auditRunner';
import { lastBackup, downloadBackup, verifyBackup, restoreBackup, listLocalBackups, getLocalBackup, loadBackupInfo } from '../data/backup';
import { CHECKS } from '../domain/audit';
import { tills, profit, TILL_LABEL } from '../domain/finance';
import { clientBalances, supplierBalances, balToUZS, currentRate, live } from '../domain/calc';
import { rate } from '../ui/hooks';
import { fmtAmt, fmtUZS, fmtInt, fmtVol, convert, sum, type Cur } from '../lib/num';
import { dayKey, fmtDateTime, fmtLong, parseDayKey, DAY, startOfWeek, startOfMonth, startOfNextMonth, toDateInput, fromDateInput } from '../lib/dates';
import type { Issue, Till } from '../data/types';

import { STATUS, auditStatus } from '../ui/auditBanner';
import { raw, Raw } from '../lib/words';

function CountSheet({ onClose }: { onClose: () => void }) {
  const [till, setTill] = useState<'cash' | 'bank'>('cash');
  const [cur, setCur] = useState<Cur>('UZS');
  const [counted, setCounted] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const expected = tills(db.value)[till][cur];
  const diff = counted === null ? 0 : counted - expected;
  const save = async () => {
    if (counted === null) return;
    await put('cashCounts', { till, cur, expected, counted, diff, note: note.trim() });
    await logEvent('kassa', `Kassa sanog‘i: ${TILL_LABEL[till]}, farq ${fmtAmt(cur, diff)}`);
    if (diff !== 0) await runAndSave(dayKey(Date.now()), true);
    toast(diff ? 'Farq nomuvofiqlik sifatida yozildi' : 'Kassa to‘g‘ri'); onClose();
  };
  return (
    <Sheet title="Kassani sanash" onClose={onClose} footer={<><button class="btn" onClick={onClose}>Bekor qilish</button><button class="btn pri" disabled={counted === null} onClick={save}>Saqlash</button></>}>
      <Seg value={till} onChange={setTill} options={[['cash', 'Naqd kassa'], ['bank', 'Bank']]} />
      <Seg value={cur} onChange={(c) => { setCur(c); setCounted(null); }} options={[['UZS', 'so‘m'], ['USD', '$']]} />
      <Kv k="Hisob bo‘yicha bo‘lishi kerak" v={fmtAmt(cur, expected)} />
      <Field label="Haqiqatda sanaldi"><MoneyInput value={counted} onValue={setCounted} cur={cur} /></Field>
      {counted !== null && <div class={'alert ' + (diff === 0 ? 'info' : '')}>{diff === 0 ? 'Farq yo‘q' : `Farq: ${fmtAmt(cur, diff)}. Bu jimgina tuzatilmaydi, nomuvofiqlik sifatida yoziladi.`}</div>}
      <Field label="Izoh"><input class="inp" value={note} onInput={(e) => setNote((e.target as HTMLInputElement).value)} /></Field>
    </Sheet>
  );
}

function TransferSheet({ onClose }: { onClose: () => void }) {
  const [from, setFrom] = useState<Till>('cash');
  const [to, setTo] = useState<Till>('bank');
  const [cur, setCur] = useState<Cur>('UZS');
  const [amt, setAmt] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const err = from === to ? 'Qayerdan va qayerga bir xil' : !amt || amt <= 0 ? 'Summani kiriting' : !note.trim() ? 'Izoh yozing' : '';
  const save = async () => { if (err) { toast(err, true); return; } await put('transfers', { from, to, cur, amt: amt!, note: note.trim() }); await logEvent('kassa', `Kassa amali: ${TILL_LABEL[from]} → ${TILL_LABEL[to]}, ${fmtAmt(cur, amt!)}`); toast('Saqlandi'); onClose(); };
  const opts: [Till, string][] = [['cash', 'Naqd kassa'], ['bank', 'Bank'], ['owner', 'Egasi']];
  return (
    <Sheet title="Kassa amali" onClose={onClose} footer={<><button class="btn" onClick={onClose}>Bekor qilish</button><button class="btn pri" disabled={!!err} onClick={save}>Saqlash</button></>}>
      <Field label="Qayerdan"><Seg value={from} onChange={setFrom} options={opts} /></Field>
      <Field label="Qayerga"><Seg value={to} onChange={setTo} options={opts} /></Field>
      <div class="small muted">Masalan: naqdni bankka topshirish, egasi kassadan pul oldi yoki kassaga qo‘ydi.</div>
      <Seg value={cur} onChange={(c) => { setCur(c); setAmt(null); }} options={[['UZS', 'so‘m'], ['USD', '$']]} />
      <Field label="Summa"><MoneyInput value={amt} onValue={setAmt} cur={cur} /></Field>
      <Field label="Izoh"><input class="inp" value={note} onInput={(e) => setNote((e.target as HTMLInputElement).value)} /></Field>
    </Sheet>
  );
}

function IssueRow({ i }: { i: Issue }) {
  const resolve = async () => {
    const note = await ask({ title: 'Nomuvofiqlikni yopish', text: 'Sabab aniqlangan va tuzatilganini yoki qabul qilinganini yozing. Izohsiz yopib bo‘lmaydi.', input: 'Izoh', ok: 'Hal qilindi' });
    if (!note) return;
    const s = session.value!;
    await update('issues', i.id, { status: 'resolved', resolvedBy: s.uid, resolvedByName: s.name, resolvedAt: Date.now(), resolveNote: note });
    await logEvent('audit', `Nomuvofiqlik yopildi: ${i.title}. ${note}`);
  };
  return (
    <div class="panel stack" style={`gap:6px;border-color:${i.status === 'open' ? (i.severity === 'critical' ? 'var(--debt)' : 'var(--pine-2)') : 'var(--line)'}`}>
      <div class="row between" style="align-items:flex-start;flex-wrap:nowrap">
        <b style="font-size:15px">{i.title}</b>
        <span class={'chip ' + (i.status === 'resolved' ? 'ok' : i.severity === 'critical' ? 'debt' : 'neutral')}>{i.status === 'resolved' ? 'Hal qilingan' : i.severity === 'critical' ? 'Kritik' : 'Ogohlantirish'}</span>
      </div>
      <div style="font-size:14px;line-height:1.45">{i.text}</div>
      {i.diff && <div class="small">Farq: <b>{i.diff}</b></div>}
      <div class="small muted">Topildi: {fmtDateTime(i.ct || i.at)}{i.day ? `, kun: ${i.day}` : ''}. Yozuvlar: {i.refs.slice(0, 6).map((r) => r.slice(0, 8)).join(', ')}{i.refs.length > 6 ? '…' : ''}</div>
      {i.gone && i.status === 'open' && <div class="small muted">Oxirgi tekshiruvda takrorlanmadi, lekin admin yopmaguncha ochiq turadi.</div>}
      {i.status === 'resolved' ? <div class="small">Yopdi: {i.resolvedByName}, {fmtDateTime(i.resolvedAt || 0)}. {i.resolveNote}</div> : <div><button class="btn sm" onClick={resolve}>Hal qilindi deb belgilash</button></div>}
    </div>
  );
}

export function AuditPage() {
  const d = db.value;
  const [day, setDay] = useState(dayKey(Date.now()));
  const [sheet, setSheet] = useState<'' | 'count' | 'transfer'>('');
  const [showResolved, setShowResolved] = useState(false);
  const [local, setLocal] = useState<string[]>([]);
  const [verify, setVerify] = useState<string>('');
  useEffect(() => { void loadBackupInfo(); listLocalBackups().then(setLocal); }, []);
  const st = auditStatus();
  const run = d.audits.find((a) => a.day === day);
  const rr = rate.value || currentRate(d);
  const t = tills(d);
  const from = parseDayKey(day), to = from + DAY - 1;
  const wk = profit(d, startOfWeek(from), to), mo = profit(d, startOfMonth(from), Math.min(startOfNextMonth(from) - 1, Date.now()));
  const cDebt = sum([...clientBalances(d).values()].map((b) => Math.max(0, balToUZS(b, rr))));
  const sDebt = sum([...supplierBalances(d).values()].map((b) => Math.max(0, balToUZS(b, rr))));
  const issues = d.issues.filter((i) => !i.void).sort((a, b) => (a.status === b.status ? 0 : a.status === 'open' ? -1 : 1) || (a.severity === b.severity ? 0 : a.severity === 'critical' ? -1 : 1) || b.seenAt - a.seenAt);
  const openI = issues.filter((i) => i.status === 'open'), resolved = issues.filter((i) => i.status === 'resolved');
  const manual = async () => { const r = await runAndSave(day, true); await logEvent('audit', `Qo‘lda audit: ${day}, ${r.findings.length} ta topilma`); toast(r.findings.length ? `${r.findings.length} ta topilma` : 'Nomuvofiqlik topilmadi'); };
  const test = async (text: string, label: string) => {
    const v = await verifyBackup(text);
    setVerify(v.ok ? `${label}: tiklash sinovi o‘tdi. ${fmtInt(v.count)} ta yozuv, nazorat summasi va yopilish qoldiqlari mos.` : `${label}: XATO. ${v.problems.join('; ')}`);
    await logEvent('zaxira', `Tiklash sinovi (${label}): ${v.ok ? 'o‘tdi' : 'o‘tmadi'}`);
  };
  const onFile = async (e: Event) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    const text = await f.text();
    const v = await verifyBackup(text);
    if (!v.ok) { setVerify('Fayl tekshiruvdan o‘tmadi: ' + v.problems.join('; ')); return; }
    if (!(await ask({ title: 'Zaxiradan tiklash', text: `Faylda ${fmtInt(v.count)} ta yozuv (${fmtDateTime(v.at)}). Mavjud ma’lumot o‘chirilmaydi: yetishmagan yozuvlar qo‘shiladi, yangiroqlari saqlanadi.`, ok: 'Tiklash' }))) return;
    const r = await restoreBackup(text);
    await logEvent('zaxira', `Zaxiradan tiklandi: ${r.n} ta yozuv`);
    toast(`Tiklandi: ${r.n} ta yozuv qo‘shildi yoki yangilandi`);
    (e.target as HTMLInputElement).value = '';
  };
  const lvl = run ? (run.status as keyof typeof STATUS) : st.level;
  return (
    <Shell title="Audit va kassa" sub="Mustaqil tekshiruv, nomuvofiqliklar, zaxira">
      <section class="panel" style={`background:${STATUS[st.level].bg};border:0`}>
        <div class="row between">
          <div class="row" style="gap:12px"><span class="sync-dot" style={`width:18px;height:18px;background:${STATUS[st.level].c}`} /><div><b style="font-size:18px">{STATUS[st.level].t}</b><div class="small">Ochiq: {st.open.length} ({st.crit} kritik). Oxirgi audit: {run ? fmtDateTime(run.v) : 'hali yo‘q'}, {CHECKS.length} ta tekshiruv.</div></div></div>
          <div class="row"><input class="inp" type="date" style="height:44px;max-width:170px" value={day} max={toDateInput(Date.now())} onInput={(e) => setDay(dayKey(fromDateInput((e.target as HTMLInputElement).value) || Date.now()))} /><button class="btn pri" disabled={auditBusy.value} onClick={manual}><Icon name="check" size={18} />{auditBusy.value ? 'Tekshirilmoqda…' : 'Hozir tekshirish'}</button></div>
        </div>
      </section>

      <section class="stack" style="gap:8px">
        <div class="sec-h"><h2>Kunlik audit hisoboti: {fmtLong(from)}</h2>{run && <span class="chip" style={`background:${STATUS[lvl].bg}`}>{run.found} topilma</span>}</div>
        {run ? (
          <div class="figs">
            <div class="fig"><span class="l">Tushum</span><span class="b">{fmtUZS(run.totals.revenue || 0)}</span><span class="n">{run.totals.sales || 0} sotuv</span></div>
            <div class="fig"><span class="l">Yalpi foyda</span><span class="b">{fmtUZS(run.totals.gross || 0)}</span><span class="n">tannarx {fmtUZS(run.totals.cogs || 0)}</span></div>
            <div class="fig"><span class="l">Sof foyda</span><span class={'b' + ((run.totals.net || 0) < 0 ? ' debt' : '')}>{fmtUZS(run.totals.net || 0)}</span><span class="n">harajat {fmtUZS(run.totals.expenses || 0)}, ish haqi {fmtUZS(run.totals.payroll || 0)}</span></div>
            <div class="fig"><span class="l">Kun yakunida kassa</span><span class="b">{fmtUZS(run.closing.cashUZS || 0)}</span><span class="n">bank {fmtUZS(run.closing.bankUZS || 0)}{run.closing.cashUSD ? `, $ ${fmtAmt('USD', run.closing.cashUSD)}` : ''}</span></div>
            <div class="fig"><span class="l">Ombor</span><span class="b">{fmtVol(run.closing.stockVol || 0)}</span><span class="n">{raw()} {fmtVol(run.closing.logsRest || 0)}, qiymat {fmtUZS(run.totals.invValue || 0)}</span></div>
            <div class="fig"><span class="l">Qarzlar</span><span class="b debt">{fmtUZS(run.closing.clientUZS || 0)}</span><span class="n">ta’minotchiga {fmtUZS(run.closing.supplierUZS || 0)}</span></div>
          </div>
        ) : <Empty title="Bu kun uchun audit o‘tkazilmagan" action={<button class="btn pri" onClick={manual}>Tekshirish</button>} />}
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Davr</th><th class="r">Tushum</th><th class="r">Yalpi foyda</th><th class="r">Harajat + ish haqi</th><th class="r">Sof foyda</th></tr></thead>
          <tbody><tr><td>Hafta</td><td class="r">{fmtUZS(wk.revenue)}</td><td class="r">{fmtUZS(wk.gross)}</td><td class="r">{fmtUZS(wk.expenses + wk.payroll)}</td><td class="r"><b>{fmtUZS(wk.net)}</b></td></tr>
            <tr><td>Oy</td><td class="r">{fmtUZS(mo.revenue)}</td><td class="r">{fmtUZS(mo.gross)}</td><td class="r">{fmtUZS(mo.expenses + mo.payroll)}</td><td class="r"><b>{fmtUZS(mo.net)}</b></td></tr></tbody></table></div>
      </section>

      <section class="stack" style="gap:10px">
        <div class="sec-h"><h2>Nomuvofiqliklar</h2><label class="check" style="min-height:0"><input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved((e.target as HTMLInputElement).checked)} />Yopilganlarni ko‘rsatish ({resolved.length})</label></div>
        {openI.length ? openI.map((i) => <IssueRow key={i.id} i={i} />) : <Empty title="Ochiq nomuvofiqlik yo‘q" />}
        {showResolved && resolved.map((i) => <IssueRow key={i.id} i={i} />)}
      </section>

      <div class="cols">
        <section class="stack" style="gap:8px">
          <div class="sec-h"><h2>Kassa va bank</h2></div>
          <Kv k="Naqd kassa" v={`${fmtAmt('UZS', t.cash.UZS)}${t.cash.USD ? ' + ' + fmtAmt('USD', t.cash.USD) : ''}`} cls={t.cash.UZS < 0 || t.cash.USD < 0 ? 'debt' : ''} />
          <Kv k="Bank" v={`${fmtAmt('UZS', t.bank.UZS)}${t.bank.USD ? ' + ' + fmtAmt('USD', t.bank.USD) : ''}`} cls={t.bank.UZS < 0 || t.bank.USD < 0 ? 'debt' : ''} />
          <Kv k="Mijozlar qarzi" v={fmtUZS(cDebt)} />
          <Kv k="Ta’minotchilarga qarz" v={fmtUZS(sDebt)} />
          <div class="row"><button class="btn" onClick={() => setSheet('count')}><Icon name="cash" size={18} />Kassani sanash</button><button class="btn" onClick={() => setSheet('transfer')}><Icon name="ret" size={18} />Kassa amali</button></div>
          <div class="small muted">Boshlang‘ich qoldiqlar: Sozlamalar → Kassa. Naqd: “Naqd” usulidagi amallar; bank: karta, Click, Payme, o‘tkazma.</div>
          {live(d.cashCounts).slice(-5).reverse().map((k) => <Kv key={k.id} k={`${fmtDateTime(k.at)}, ${TILL_LABEL[k.till]}`} v={`farq ${fmtAmt(k.cur, k.diff)}`} cls={k.diff ? 'debt' : 'okc'} />)}
        </section>
        <section class="stack" style="gap:8px">
          <div class="sec-h"><h2>Zaxira nusxa</h2></div>
          <Kv k="Oxirgi zaxira" v={lastBackup.value ? fmtDateTime(lastBackup.value.at) : 'hali yo‘q'} cls={lastBackup.value && Date.now() - lastBackup.value.at < 2 * DAY ? 'okc' : 'debt'} />
          {lastBackup.value && <Kv k="Yozuvlar / nazorat summasi" v={`${fmtInt(lastBackup.value.count)} / ${lastBackup.value.hash.slice(0, 12)}`} />}
          <div class="row">
            <button class="btn pri" onClick={async () => { const i = await downloadBackup(); await logEvent('zaxira', `Zaxira yuklab olindi: ${i.count} yozuv`); toast('Zaxira fayli saqlandi'); }}><Icon name="download" size={18} />Zaxirani yuklab olish</button>
            <label class="btn"><Icon name="upload" size={18} />Fayldan tiklash<input type="file" accept="application/json,.json" style="display:none" onChange={onFile} /></label>
          </div>
          {local.length > 0 && <div class="stack" style="gap:4px"><span class="small muted">Qurilmadagi kunlik nusxalar (tiklash sinovi):</span>{local.map((k) => <button key={k} class="li" onClick={async () => { const txt = await getLocalBackup(k); if (txt) await test(txt, k); }}><span class="t">{k}</span><span class="v small">Sinash</span></button>)}</div>}
          {verify && <div class={'alert ' + (verify.includes('o‘tdi') ? 'info' : '')}>{verify}</div>}
        </section>
      </div>

      <details><summary class="muted" style="cursor:pointer">Audit nimalarni tekshiradi ({CHECKS.length})</summary><ul style="line-height:1.7">{CHECKS.map((c) => <li key={c}>{c}</li>)}</ul></details>
      {sheet === 'count' && <CountSheet onClose={() => setSheet('')} />}
      {sheet === 'transfer' && <TransferSheet onClose={() => setSheet('')} />}
    </Shell>
  );
}
export { convert };
