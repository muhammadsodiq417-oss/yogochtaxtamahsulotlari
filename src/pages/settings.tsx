import { useState, useEffect } from 'preact/hooks';
import { Shell } from '../ui/shell';
import { Field, NumInput, MoneyInput, Seg, Empty, Kv, toast, ask } from '../ui/kit';
import { Icon } from '../ui/icons';
import { db, update, put } from '../data/store';
import { role, session, logEvent, mode, deviceDocId } from '../data/auth';
import { isBoss } from '../data/perm';
import { settings, rate, initials, categories } from '../ui/hooks';
import { openDialog } from '../ui/dialog';
import { theme, setTheme } from '../ui/theme';
import { live, productPiece, recipeShare } from '../domain/calc';
import { fmtAmt, fmtRate, fmtVol, fmtScaled, fmtLen } from '../lib/num';
import { fmtDateTime, fmtRel } from '../lib/dates';
import { ROLE_LABEL } from '../data/types';
import { DEFAULT_RAW, cleanRawName } from '../lib/words';
import { DEFAULT_REPORT_TIME, askNotify } from '../ui/daily';
import { getFbConfig, parseFbConfig, setRuntimeConfig, BUILD_FB_CONFIG } from '../data/config';
import { raw, Raw } from '../lib/words';
import { go, route } from '../ui/router';
import { RESET_ALWAYS, RESET_OPTIONAL, RESET_LABEL, countReset, doReset } from '../data/reset';

type Tab = 'general' | 'catalog' | 'users' | 'money' | 'server' | 'test';

/** Logotipni 256 px gacha kichraytirib data URL qilish */
async function shrinkImage(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(file.type)) throw new Error('Faqat rasm fayli (PNG, JPG, WEBP, SVG)');
  if (file.size > 8 * 1024 * 1024) throw new Error('Rasm 8 MB dan katta');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('Rasmni o‘qib bo‘lmadi')); img.src = url; });
    const max = 256, k = Math.min(1, max / Math.max(img.width || max, img.height || max));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round((img.width || max) * k)); c.height = Math.max(1, Math.round((img.height || max) * k));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const out = c.toDataURL('image/png');
    if (out.length > 300_000) return c.toDataURL('image/webp', 0.85);
    return out;
  } finally { URL.revokeObjectURL(url); }
}

function Brand() {
  const s = settings.value;
  const [name, setName] = useState(s.brandName);
  const [logo, setLogo] = useState(s.brandLogo || '');
  const egasi = role.value === 'egasi';
  const save = async () => {
    if (name.trim().length < 2) { toast('Brend nomini kiriting', true); return; }
    await update('settings', 'main', { brandName: name.trim(), brandLogo: logo || '' });
    await logEvent('brend', `Brend o‘zgartirildi: ${name.trim()}${logo !== (s.brandLogo || '') ? ', logotip yangilandi' : ''}`);
    toast('Brend saqlandi');
  };
  return (
    <section class="panel stack">
      <h2 style="font-size:17px">Brend nomi va logotip</h2>
      {!egasi && <div class="alert warn">Brendni faqat egasi o‘zgartiradi.</div>}
      <div class="row" style="gap:16px;align-items:center">
        <div style="width:88px;height:88px;border-radius:18px;background:var(--pine);display:grid;place-items:center;overflow:hidden;flex:none">{logo ? <img src={logo} alt="Logotip" style="width:100%;height:100%;object-fit:contain" /> : <span style="font-family:var(--f-stencil);font-weight:800;font-size:28px;color:var(--pine-ink)">{initials(name)}</span>}</div>
        <div class="stack grow" style="gap:8px">
          <label class={'btn' + (egasi ? '' : ' disabled')} style={egasi ? '' : 'pointer-events:none;opacity:.5'}><Icon name="image" size={18} />Logotip yuklash<input type="file" accept="image/*" style="display:none" disabled={!egasi} onChange={async (e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return; try { setLogo(await shrinkImage(f)); } catch (er: any) { toast(er.message, true); } }} /></label>
          {logo && egasi && <button class="btn ghost danger sm" onClick={() => setLogo('')}>Logotipni olib tashlash</button>}
        </div>
      </div>
      <Field label="Brend nomi" hint="Ilova sarlavhasi, kirish oynasi, chek va hisobotlarda chiqadi"><input class="inp" value={name} disabled={!egasi} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></Field>
      {egasi && <button class="btn pri" onClick={save}>Brendni saqlash</button>}
    </section>
  );
}

function RawNameEditor() {
  const cur = settings.value.rawName || DEFAULT_RAW;
  const [v, setV] = useState(cur);
  const save = async (name: string) => {
    const n = cleanRawName(name);
    await update('settings', 'main', { rawName: n });
    await logEvent('sozlama', `Xom ashyo nomi: ${n}`);
    setV(n); toast('Saqlandi');
  };
  return (
    <section class="panel stack" style="gap:10px">
      <h2 style="font-size:17px">Xom ashyo nomi</h2>
      <span class="small muted">Yuk qabul, arra sexi, ombor va hisobotlarda shu so‘z ishlatiladi. Hozir: <b>{cur}</b></span>
      <div class="row" style="gap:6px">{[DEFAULT_RAW, 'g‘o‘la', 'brus', 'lafet', 'taxta'].map((x) => <button key={x} type="button" class={'chip ' + (cur === x ? 'saw' : 'neutral')} style="height:34px;padding:0 12px;cursor:pointer;border:0" onClick={() => save(x)}>{x}</button>)}</div>
      <div class="row"><input class="inp grow" value={v} maxLength={24} placeholder={DEFAULT_RAW} onInput={(e) => setV((e.target as HTMLInputElement).value)} /><button class="btn" disabled={cleanRawName(v) === cur} onClick={() => save(v)}>Qo‘llash</button></div>
    </section>
  );
}

function ReportTime() {
  const cur = settings.value.reportTime || DEFAULT_REPORT_TIME;
  const [v, setV] = useState(cur);
  const [perm, setPerm] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'denied');
  const save = async () => {
    if (!/^\d{2}:\d{2}$/.test(v)) { toast('Vaqtni kiriting, masalan 20:00', true); return; }
    await update('settings', 'main', { reportTime: v });
    await logEvent('sozlama', `Kunlik hisobot vaqti: ${v}`);
    toast('Saqlandi');
  };
  return (
    <section class="panel stack" style="gap:10px">
      <h2 style="font-size:17px">Kunlik hisobot</h2>
      <span class="small muted">Belgilangan vaqtda ilova ochiq bo‘lsa, “Kunlik hisobot tayyor” eslatmasi chiqadi va Bosh panelda hisobot ajratib ko‘rsatiladi. “Eshitish” tugmasi hisobotni ovoz chiqarib o‘qiydi. Hisobotni istalgan payt ko‘rish mumkin: Bosh panel yoki Hisobotlar → Kunlik.</span>
      <div class="row" style="gap:8px;align-items:end">
        <Field label="Eslatma vaqti"><input class="inp" type="time" style="max-width:150px" value={v} onInput={(e) => setV((e.target as HTMLInputElement).value)} /></Field>
        <button class="btn" disabled={v === cur} onClick={save}>Vaqtni saqlash</button>
      </div>
      {perm !== 'granted' ? <button class="btn ghost" style="align-self:flex-start" onClick={async () => { await askNotify(); setPerm(Notification.permission); }}><Icon name="bell" size={18} />Telefon bildirishnomasini yoqish</button> : <span class="small">Bildirishnoma yoqilgan: ilova orqa fonda ochiq tursa ham xabar chiqadi.</span>}
    </section>
  );
}

/** Sinov rejimi: sinov ma’lumotlarini tozalash va haqiqiy ishni boshlash (faqat egasi) */
function TestMode() {
  const s = settings.value;
  const live = (s.liveAt || 0) > 0;
  const [keys, setKeys] = useState<string[]>(RESET_OPTIONAL.filter((o) => o.def).map((o) => o.key));
  const [busy, setBusy] = useState('');
  const cols = [...RESET_ALWAYS, ...RESET_OPTIONAL.filter((o) => keys.includes(o.key)).flatMap((o) => o.cols)];
  const counts = countReset(cols).filter((x) => RESET_LABEL[x.col]);
  const total = counts.reduce((a, x) => a + x.n, 0);
  const run = async (goLive: boolean) => {
    const keepTxt = RESET_OPTIONAL.filter((o) => !keys.includes(o.key)).map((o) => o.label.toLowerCase()).join(', ');
    const text = `${goLive ? 'Sinov ma’lumotlari o‘chiriladi va ilova haqiqiy ishga o‘tadi. Bu qaytarilmaydi: shundan keyin hech qanday yozuvni o‘chirib bo‘lmaydi.' : 'Sinov ma’lumotlari hamma qurilmadan va serverdan o‘chiriladi. Sinov rejimi davom etadi.'} O‘chiriladi: ${total} ta yozuv (hamma amallar, jurnal, kurs tarixi${keys.length ? ', ' + RESET_OPTIONAL.filter((o) => keys.includes(o.key)).map((o) => o.label.toLowerCase()).join(', ') : ''}).${keepTxt ? ` Saqlanadi: ${keepTxt}, foydalanuvchilar, sozlamalar.` : ' Saqlanadi: foydalanuvchilar va sozlamalar.'}`;
    const ok = await ask(goLive
      ? { title: 'Haqiqiy ishni boshlash', text, input: 'Tasdiqlash uchun BOSHLASH deb yozing', placeholder: 'BOSHLASH', ok: 'Haqiqiy ishni boshlash', danger: true }
      : { title: 'Sinov ma’lumotlarini tozalash', text, ok: 'Tozalash', danger: true });
    if (!ok) return;
    if (goLive && ok.toUpperCase() !== 'BOSHLASH') { toast('Tasdiqlash so‘zi noto‘g‘ri: BOSHLASH deb yozing', true); return; }
    try {
      setBusy('Boshlanmoqda…');
      const r = await doReset({ keys, live: goLive }, setBusy);
      toast(goLive ? `Haqiqiy ish boshlandi. ${r.local} ta sinov yozuvi o‘chirildi` : `Tozalandi: ${r.local} ta yozuv${r.fail ? `. Serverda ${r.fail} tasi qoldi — ilova keyinroq o‘zi o‘chiradi` : ''}`);
    } catch (e: any) { toast(e?.message || 'Xato', true); } finally { setBusy(''); }
  };
  if (live) return (
    <section class="panel stack">
      <h2 style="font-size:17px">Haqiqiy ish</h2>
      <div class="alert info">Haqiqiy ish {fmtDateTime(s.liveAt!)} dan boshlangan. Sinov rejimi o‘chirilgan: yozuvlar endi o‘chirilmaydi, faqat sabab bilan bekor qilinadi.</div>
    </section>
  );
  return (
    <section class="stack">
      <div class="panel stack" style="gap:10px">
        <h2 style="font-size:17px">Sinov rejimi yoqilgan</h2>
        <p style="margin:0;line-height:1.5">Ilova hozir sinov rejimida: hamma qurilmada “SINOV REJIMI” yozuvi chiqadi. Sotuv, yuk, arra, kirim, to‘lovlarni bemalol sinab ko‘ring — hodimlar ham o‘z telefonidan sinashi mumkin.</p>
        <p style="margin:0;line-height:1.5">Haqiqiy ishga tayyor bo‘lganda <b>“Haqiqiy ishni boshlash”</b>ni bosing: sinov ma’lumotlari hamma qurilmadan va serverdan o‘chadi, keyin ilova haqiqiy rejimda ishlaydi.</p>
        {s.resetAt ? <span class="small muted">Oxirgi tozalash: {fmtDateTime(s.resetAt)}</span> : null}
      </div>
      <div class="panel stack" style="gap:8px">
        <b>Nimalar o‘chiriladi</b>
        <span class="small muted">Har doim: sotuv, qaytarish, yuk, arra partiyalari, tayyor mahsulot, tovar kirimi, to‘lovlar, harajat, ish haqi, davomat, sanoq, kassa, buyruqlar, audit, jurnal, kurs tarixi (joriy kurs qayta yoziladi). Kassa boshlang‘ich qoldig‘i ham nolga tushadi.</span>
        <b style="margin-top:4px">Tanlang: o‘chirilsinmi yoki saqlansinmi</b>
        {RESET_OPTIONAL.map((o) => {
          const on = keys.includes(o.key);
          const n = countReset(o.cols).reduce((a, x) => a + x.n, 0);
          return (
            <label key={o.key} class="check" style="justify-content:space-between">
              <span class="row" style="gap:10px"><input type="checkbox" checked={on} onChange={() => setKeys(on ? keys.filter((k) => k !== o.key) : [...keys, o.key])} />{o.label} <span class="muted small">({n} ta)</span></span>
              <span class={'chip ' + (on ? 'debt' : 'ok')} style="height:24px">{on ? 'o‘chiriladi' : 'saqlanadi'}</span>
            </label>
          );
        })}
        <span class="small muted">Foydalanuvchilar (loginlar), qurilmalar va sozlamalar har doim saqlanadi.</span>
        {counts.length > 0 && <div class="small">Jami o‘chiriladi: <b>{total} ta yozuv</b> — {counts.map((x) => `${RESET_LABEL[x.col]} ${x.n}`).join(', ')}</div>}
      </div>
      {busy ? <div class="alert info" role="status">{busy}</div> : (
        <div class="row" style="gap:8px">
          <button class="btn" onClick={() => run(false)}><Icon name="trash" size={18} />Sinov ma’lumotlarini tozalash</button>
          <button class="btn danger" onClick={() => run(true)}><Icon name="check" size={18} />Haqiqiy ishni boshlash</button>
        </div>
      )}
    </section>
  );
}

export function ListEditor({ title, items, onSave, placeholder }: { title: string; items: string[]; onSave: (v: string[]) => Promise<void>; placeholder: string }) {
  const [v, setV] = useState('');
  return (
    <section class="panel stack" style="gap:10px">
      <h2 style="font-size:17px">{title}</h2>
      <div class="row" style="gap:6px">{items.map((x) => <span key={x} class="chip neutral" style="height:34px">{x}<button aria-label={`${x} ni olib tashlash`} style="border:0;background:none;cursor:pointer;padding:0 0 0 4px;color:inherit" onClick={async () => { if (items.length <= 1) { toast('Kamida bittasi qolsin', true); return; } await onSave(items.filter((y) => y !== x)); }}><Icon name="close" size={14} /></button></span>)}</div>
      <div class="row"><input class="inp grow" value={v} placeholder={placeholder} onInput={(e) => setV((e.target as HTMLInputElement).value)} /><button class="btn" onClick={async () => { const t = v.trim(); if (!t || items.includes(t)) return; await onSave([...items, t]); setV(''); }}>Qo‘shish</button></div>
    </section>
  );
}

function Catalog() {
  const d = db.value;
  const s = settings.value;
  const machines = live(d.machines);
  const recipes = live(d.recipes);
  const toggle =async (col: 'products' | 'machines', id: string, active: boolean) => { await update(col, id, { active }); };
  return (
    <>
      <section class="panel row between" style="gap:10px">
        <div class="stack" style="gap:2px"><b>Mahsulotlar va kategoriyalar</b><span class="small muted">Yog‘och mahsulotlari va qurilish mollari alohida bo‘limda qo‘shiladi va tahrirlanadi.</span></div>
        <button class="btn pri" onClick={() => go('products')}><Icon name="box" size={18} />Mahsulotlar bo‘limi</button>
      </section>
      <section class="stack" style="gap:8px">
        <div class="sec-h"><h2>Andozalar: xom yog‘ochdan nima chiqadi</h2><button class="btn sm" onClick={() => openDialog('recipe')}><Icon name="plus" size={18} />Andoza</button></div>
        {recipes.length ? recipes.map((rc) => (
          <div key={rc.id} class="li" style="cursor:default">
            <span class="t" style={rc.active ? '' : 'color:var(--ink-3)'}>{rc.name}</span>
            <span class="v"><button class="icon-btn" aria-label="Tahrirlash" onClick={() => openDialog('recipe', { id: rc.id })}><Icon name="edit" size={18} /></button><button class="btn sm ghost" onClick={() => update('recipes', rc.id, { active: !rc.active })}>{rc.active ? 'Yashirish' : 'Qaytarish'}</button></span>
            <span class="s">1 m³ dan: {rc.outs.map((o) => `${d.products.find((p) => p.id === o.productId)?.name || '—'} ${fmtVol(o.per, 3)}`).join(' + ')} · {Math.round(recipeShare(rc.outs) * 1000) / 10}%</span>
          </div>
        )) : <Empty title="Andoza yo‘q" text="Masalan: 1 m³ qarag‘ay yog‘ochdan 0,40 m³ taxta va 0,20 m³ brus chiqadi. Bir marta yozing — arrachiga buyruq berganda miqdor o‘zi hisoblanadi." />}
      </section>
      <section class="stack" style="gap:8px">
        <div class="sec-h"><h2>Stanoklar</h2><button class="btn sm" onClick={() => openDialog('machine')}><Icon name="plus" size={18} />Stanok</button></div>
        {machines.map((m) => <div key={m.id} class="li" style="cursor:default"><span class="t" style={m.active ? '' : 'color:var(--ink-3)'}>{m.name}</span><span class="v"><button class="icon-btn" aria-label="Tahrirlash" onClick={() => openDialog('machine', { id: m.id })}><Icon name="edit" size={18} /></button><button class="btn sm ghost" onClick={() => toggle('machines', m.id, !m.active)}>{m.active ? 'O‘chirish' : 'Yoqish'}</button></span><span class="s">{m.kind}</span></div>)}
      </section>
      <div class="cols">
        <RawNameEditor />
        <ListEditor title="Yog‘och turlari" items={s.species || []} placeholder="Masalan: Qarag‘ay" onSave={async (v) => { await update('settings', 'main', { species: v }); }} />
        <ListEditor title="Harajat turlari" items={s.expenseCats || []} placeholder="Masalan: Arra tasmasi" onSave={async (v) => { await update('settings', 'main', { expenseCats: v }); }} />
      </div>
    </>
  );
}

function Users() {
  const d = db.value;
  const egasi = role.value === 'egasi';
  const users = d.users.filter((u) => !u.del);
  const devs = d.devices.filter((x) => !x.del).sort((a, b) => Number(a.ok) - Number(b.ok) || (b.lastSeen || 0) - (a.lastSeen || 0));
  const um = new Map(users.map((u) => [u.id, u]));
  const block = async (id: string, active: boolean) => {
    const u = um.get(id)!;
    if (u.role === 'egasi') { toast('Egasini to‘xtatib bo‘lmaydi', true); return; }
    if (!active && !(await ask({ title: 'Hisobni to‘xtatish', text: `${u.name} ilovaga kira olmaydi. Hozir ochiq bo‘lsa ham chiqarib yuboriladi.`, ok: 'To‘xtatish', danger: true }))) return;
    await update('users', id, { active }); await logEvent('foydalanuvchi', `${u.name}: ${active ? 'faollashtirildi' : 'to‘xtatildi'}`);
  };
  const approve = async (id: string, ok: boolean) => { const dv = d.devices.find((x) => x.id === id)!; await update('devices', id, { ok, okBy: session.value!.uid }); await logEvent('qurilma', `${um.get(dv.uid)?.name || ''}: ${dv.name} ${ok ? 'tasdiqlandi' : 'bloklandi'}`); };
  return (
    <>
      <section class="stack" style="gap:8px">
        <div class="sec-h"><h2>Foydalanuvchilar</h2>{egasi && <button class="btn pri sm" onClick={() => openDialog('user')}><Icon name="plus" size={18} />Foydalanuvchi</button>}</div>
        {users.map((u) => (
          <div key={u.id} class="li" style="cursor:default">
            <span class="t">{u.name} {!u.active && <span class="chip debt">to‘xtatilgan</span>}</span>
            <span class="v">{egasi && u.role !== 'egasi' && <><button class="icon-btn" aria-label="Tahrirlash" onClick={() => openDialog('user', { id: u.id })}><Icon name="edit" size={18} /></button><button class={'btn sm ' + (u.active ? 'ghost danger' : '')} onClick={() => block(u.id, !u.active)}>{u.active ? 'To‘xtatish' : 'Faollashtirish'}</button></>}</span>
            <span class="s">{ROLE_LABEL[u.role]}, login: {u.login}</span>
          </div>
        ))}
      </section>
      <section class="stack" style="gap:8px">
        <div class="sec-h"><h2>Qurilmalar</h2></div>
        <p class="small muted" style="margin:0">Yangi telefon yoki kompyuterdan kirilganda shu yerda tasdiqlanadi. Bloklangan qurilmadan ma’lumot yozib bo‘lmaydi.</p>
        {devs.map((x) => (
          <div key={x.id} class="li" style="cursor:default">
            <span class="t">{x.name} {x.id === deviceDocId(session.value!.uid) && <span class="chip neutral">shu qurilma</span>}</span>
            <span class="v">{egasi && x.id !== deviceDocId(session.value!.uid) && (x.ok ? <button class="btn sm ghost danger" onClick={() => approve(x.id, false)}>Bloklash</button> : <button class="btn sm pri" onClick={() => approve(x.id, true)}>Tasdiqlash</button>)}</span>
            <span class="s">{um.get(x.uid)?.name || '—'}, {x.ok ? 'tasdiqlangan' : 'kutilmoqda'}, oxirgi: {x.lastSeen ? fmtRel(x.lastSeen) : '—'}</span>
          </div>
        ))}
      </section>
      <section class="panel stack">
        <h2 style="font-size:17px">Qulf</h2>
        <Field label="Necha daqiqa ishlatilmasa PIN so‘raladi"><Seg value={String(settings.value.lockMinutes || 10)} onChange={async (v) => { await update('settings', 'main', { lockMinutes: Number(v) }); toast('Saqlandi'); }} options={[['3', '3'], ['5', '5'], ['10', '10'], ['30', '30'], ['60', '60']]} /></Field>
      </section>
    </>
  );
}

function Money() {
  const s = settings.value;
  const o = s.open || { cashUZS: 0, cashUSD: 0, bankUZS: 0, bankUSD: 0, at: Date.now() };
  const [cu, setCu] = useState<number | null>(o.cashUZS); const [cd, setCd] = useState<number | null>(o.cashUSD);
  const [bu, setBu] = useState<number | null>(o.bankUZS); const [bd, setBd] = useState<number | null>(o.bankUSD);
  const [tax, setTax] = useState<number | null>(s.taxBp ?? 0);
  const [low, setLow] = useState<number | null>(s.lowStockM3 ?? 0);
  const save = async () => {
    const changed = !s.open || s.open.cashUZS !== (cu || 0) || s.open.cashUSD !== (cd || 0) || s.open.bankUZS !== (bu || 0) || s.open.bankUSD !== (bd || 0);
    if (changed && s.open && !(await ask({ title: 'Boshlang‘ich qoldiqni o‘zgartirish', text: 'Yangi qoldiq bugundan amal qiladi. Oldingi yopilgan kunlar o‘zgarmaydi.', ok: 'Saqlash' }))) return;
    await update('settings', 'main', { open: { cashUZS: cu || 0, cashUSD: cd || 0, bankUZS: bu || 0, bankUSD: bd || 0, at: changed ? Date.now() : (s.open?.at || Date.now()) }, taxBp: tax || 0, lowStockM3: low || 0 });
    await logEvent('sozlash', `Kassa boshlang‘ich qoldiqlari / soliq o‘zgartirildi`); toast('Saqlandi');
  };
  return (
    <section class="panel stack">
      <h2 style="font-size:17px">Kassa boshlang‘ich qoldiqlari</h2>
      <p class="small muted" style="margin:0">Ilovani ishlata boshlagan kundagi naqd va bankdagi pul. Keyin kassa hisob bo‘yicha yuritiladi.</p>
      <div class="grid2"><Field label="Naqd, so‘m"><MoneyInput value={cu} onValue={setCu} cur="UZS" /></Field><Field label="Naqd, $"><MoneyInput value={cd} onValue={setCd} cur="USD" /></Field></div>
      <div class="grid2"><Field label="Bank, so‘m"><MoneyInput value={bu} onValue={setBu} cur="UZS" /></Field><Field label="Bank, $"><MoneyInput value={bd} onValue={setBd} cur="USD" /></Field></div>
      <Field label="Aylanmadan soliq" hint="Foyda hisobotida tushumdan ayiriladi. 0 bo‘lsa hisoblanmaydi."><NumInput value={tax} onValue={setTax} scale={2} unit="%" /></Field>
      <Field label="“Kam qoldi” chegarasi" hint="Mahsulot qoldig‘i shundan kam bo‘lsa belgilanadi"><NumInput value={low} onValue={setLow} unit="m³" /></Field>
      <div class="row"><button class="btn pri" onClick={save}>Saqlash</button><span class="small muted">Kurs: 1 $ = {fmtRate(rate.value)} so‘m <button class="btn sm" onClick={() => openDialog('rate')}>O‘zgartirish</button></span></div>
      <div class="small muted">Soliq: {fmtScaled(tax || 0, 2, 2, true)}%</div>
    </section>
  );
}

function Server() {
  const cfg = getFbConfig();
  const [text, setText] = useState('');
  const egasi = role.value === 'egasi';
  const connect = async () => {
    const c = parseFbConfig(text);
    if (!c) { toast('firebaseConfig matnini o‘qib bo‘lmadi', true); return; }
    if (!(await ask({ title: 'Serverni ulash', text: `Loyiha: ${c.projectId}. Ilova qayta ishga tushadi va server bilan ishlaydi. Shu qurilmadagi lokal ma’lumot alohida saqlanib qoladi; serverga o‘tkazish uchun avval zaxirani yuklab oling va keyin tiklang.`, ok: 'Ulash' }))) return;
    setRuntimeConfig(c); location.reload();
  };
  return (
    <section class="panel stack">
      <h2 style="font-size:17px">Server</h2>
      <Kv k="Rejim" v={mode.value === 'server' ? 'Server (Firebase)' : 'Lokal: faqat shu qurilmada'} />
      {cfg && <Kv k="Loyiha" v={cfg.projectId} />}
      <Kv k="Sozlama manbasi" v={BUILD_FB_CONFIG ? 'Ilovaga o‘rnatilgan' : cfg ? 'Shu qurilmada qo‘lda' : '—'} />
      {egasi && !BUILD_FB_CONFIG && (
        <>
          <Field label="firebaseConfig" hint="Firebase konsoli → Project settings → Web app"><textarea class="inp" value={text} onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} /></Field>
          <div class="row"><button class="btn pri" onClick={connect}>Serverni ulash</button>{cfg && <button class="btn ghost danger" onClick={() => { setRuntimeConfig(null); location.reload(); }}>Uzish</button>}</div>
        </>
      )}
    </section>
  );
}

export function SettingsPage() {
  const r = role.value;
  const boss = isBoss(r);
  const egasi = r === 'egasi';
  const [tab, setTab] = useState<Tab>(route.value.q.tab === 'test' && egasi ? 'test' : 'general');
  const qtab = route.value.q.tab;
  useEffect(() => { if (qtab === 'test' && egasi) setTab('test'); }, [qtab, egasi]);
  const tabs: [Tab, string][] = boss ? [['general', 'Umumiy'], ['catalog', 'Stanok va andoza'], ['users', 'Foydalanuvchilar'], ['money', 'Kassa va soliq'], ['server', 'Server'], ...(egasi ? [['test', 'Sinov rejimi'] as [Tab, string]] : [])] : [['general', 'Umumiy']];
  return (
    <Shell title="Sozlamalar">
      {tabs.length > 1 && <Seg value={tab} onChange={setTab} options={tabs} />}
      {tab === 'general' && (
        <>
          {boss && <Brand />}
          {boss && <ReportTime />}
          <section class="panel stack">
            <h2 style="font-size:17px">Ko‘rinish</h2>
            <Seg value={theme.value} onChange={setTheme} options={[['auto', 'Telefon bo‘yicha'], ['light', 'Kunduzgi'], ['dark', 'Tungi']]} />
          </section>
          <section class="panel stack">
            <h2 style="font-size:17px">Hisob</h2>
            <Kv k="Ism" v={session.value?.name} /><Kv k="Login" v={session.value?.login} /><Kv k="Rol" v={r ? ROLE_LABEL[r] : ''} />
            <button class="btn" onClick={() => openDialog('password')}><Icon name="lock" size={18} />Parolni o‘zgartirish</button>
          </section>
          <section class="panel stack">
            <h2 style="font-size:17px">Ilova</h2>
            <Kv k="Versiya" v={__APP_VERSION__} />
            <Kv k="Yangilangan" v={fmtDateTime(__BUILD_TIME__)} />
            <p class="small muted" style="margin:0">Telefonga o‘rnatish: Chrome menyusidan “Bosh ekranga qo‘shish”. Ilova internetsiz ham ochiladi.</p>
          </section>
        </>
      )}
      {tab === 'catalog' && boss && <Catalog />}
      {tab === 'test' && egasi && <TestMode />}
      {tab === 'users' && boss && <Users />}
      {tab === 'money' && boss && <Money />}
      {tab === 'server' && boss && <Server />}
    </Shell>
  );
}
export { put };
