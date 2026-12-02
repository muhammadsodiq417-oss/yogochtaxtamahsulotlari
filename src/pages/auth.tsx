/* Kirish ekranlari: birinchi sozlash, login, PIN, qurilma tasdig‘i */
import { useEffect, useState } from 'preact/hooks';
import { phase, session, setupOwner, signIn, setPin, unlock, signOutAll, bootError, mode, devName, loginBlockedUntil } from '../data/auth';
import { settings } from '../ui/hooks';
import { Field, NumInput } from '../ui/kit';
import { Icon } from '../ui/icons';
import { setRuntimeConfig, parseFbConfig, validLogin } from '../data/config';

function seeded(seed: number) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

function Top({ sub }: { sub?: string }) {
  const s = settings.value;
  const rnd = seeded(777);
  const logs: string[] = [];
  [[10, 0], [9, 23]].forEach(([n, off], i) => {
    for (let j = 0; j < n; j++) {
      const d = Math.round(40 + rnd() * 6);
      const ra = (2.6 + rnd() * 1.4).toFixed(1);
      logs.push(`left:${off - 12 + j * 46 + (46 - d) / 2}px;bottom:${12 + i * 40 + (40 - d) / 2}px;width:${d}px;height:${d}px;--cx:${Math.round(40 + rnd() * 20)}%;--cy:${Math.round(40 + rnd() * 20)}%;--ra:${ra}px;--rb:${(Number(ra) + 1.2).toFixed(1)}px;top:auto`);
    }
  });
  return (
    <div class="auth-top">
      {s.brandLogo && <img src={s.brandLogo} alt="" />}
      <span class="word">{s.brandName || 'Torets'}</span>
      <span style="font-size:16px;position:relative;z-index:1">{sub || 'Yog‘och sexi va savdo hisobi'}</span>
      <div style="height:110px" />
      <div aria-hidden="true" style="position:absolute;left:0;right:0;bottom:0;height:104px">
        {logs.map((st, i) => <span key={i} class="log raw" style={st} />)}
        <span style="position:absolute;left:0;right:0;bottom:0;height:12px;background:var(--pine-ink)" />
      </div>
    </div>
  );
}

function Pass({ value, onInput, id, auto }: { value: string; onInput: (v: string) => void; id: string; auto: string }) {
  const [show, setShow] = useState(false);
  return (
    <div class="unit-inp">
      <input id={id} class="inp" type={show ? 'text' : 'password'} autoComplete={auto} value={value} onInput={(e) => onInput((e.target as HTMLInputElement).value)} style="padding-right:52px" />
      <button type="button" class="icon-btn" style="position:absolute;right:2px" aria-label={show ? 'Parolni yashirish' : 'Parolni ko‘rsatish'} onClick={() => setShow(!show)}><Icon name={show ? 'eyeOff' : 'eye'} /></button>
    </div>
  );
}

export function Setup() {
  const [brand, setBrand] = useState('');
  const [owner, setOwner] = useState('');
  const [login, setLogin] = useState('');
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [rate, setRate] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [srv, setSrv] = useState(false);
  const [cfgText, setCfgText] = useState('');
  const check = () => owner.trim().length < 2 ? 'Ismingizni kiriting' : !validLogin(login) ? 'Login 3–32 ta lotin harfi, raqam yoki nuqtadan iborat bo‘lsin' : p1.length < 8 ? 'Parol kamida 8 belgi bo‘lsin' : p1 !== p2 ? 'Parollar bir xil emas' : !rate || rate < 100_00 ? 'Dollar kursini kiriting' : '';
  const submit = async (e: Event) => {
    e.preventDefault();
    const c = check();
    if (c) { setErr(c); return; }
    setBusy(true); setErr('');
    const r = await setupOwner({ brandName: brand, ownerName: owner, login, password: p1, rate100: rate! });
    setBusy(false);
    if (r) setErr(r);
  };
  const connect = () => {
    const c = parseFbConfig(cfgText);
    if (!c) { setErr('Firebase sozlamasini o‘qib bo‘lmadi. firebaseConfig matnini to‘liq qo‘ying.'); return; }
    setRuntimeConfig(c); location.reload();
  };
  return (
    <div class="auth">
      <Top sub="Birinchi sozlash: egasining hisobi" />
      <form class="auth-form" onSubmit={submit}>
        <div class={'alert ' + (mode.value === 'server' ? 'info' : 'warn')}>{mode.value === 'server' ? 'Server ulangan. Bu hisob egasi (admin) bo‘ladi, keyin hodimlarga login berasiz.' : 'Server hali ulanmagan: ma’lumot shu qurilmada saqlanadi. Server keyin ulanadi.'}</div>
        <Field label="Biznes nomi" hint="Keyin sozlamalarda logotip bilan almashtirasiz"><input class="inp" value={brand} placeholder="Masalan: Farg‘ona Yog‘och" onInput={(e) => setBrand((e.target as HTMLInputElement).value)} /></Field>
        <Field label="Ismingiz"><input class="inp" value={owner} autoComplete="name" onInput={(e) => setOwner((e.target as HTMLInputElement).value)} /></Field>
        <Field label="Login" hint="Lotin harflari, masalan: abdulla"><input class="inp" value={login} autoCapitalize="none" autoComplete="username" onInput={(e) => setLogin((e.target as HTMLInputElement).value.toLowerCase())} /></Field>
        <Field label="Parol" hint="Kamida 8 belgi"><Pass id="p1" value={p1} onInput={setP1} auto="new-password" /></Field>
        <Field label="Parolni takrorlang"><Pass id="p2" value={p2} onInput={setP2} auto="new-password" /></Field>
        <Field label="Bugungi dollar kursi" hint="1 $ necha so‘m. Keyin istalgan payt o‘zgartirasiz."><NumInput value={rate} onValue={setRate} scale={2} unit="so‘m" /></Field>
        {err && <div class="alert" role="alert">{err}</div>}
        <button class="btn pri lg block" disabled={busy}>{busy ? 'Sozlanmoqda…' : 'Boshlash'}</button>
        {mode.value === 'local' && (
          <details open={srv} onToggle={(e) => setSrv((e.target as HTMLDetailsElement).open)}>
            <summary class="muted" style="cursor:pointer;padding:8px 0">Firebase serverni ulash</summary>
            <div class="stack">
              <Field label="firebaseConfig matni" hint="Firebase konsolidagi Web app sozlamasini to‘liq qo‘ying"><textarea class="inp" value={cfgText} onInput={(e) => setCfgText((e.target as HTMLTextAreaElement).value)} /></Field>
              <button type="button" class="btn block" onClick={connect}>Serverni ulash</button>
            </div>
          </details>
        )}
      </form>
    </div>
  );
}

export function Login() {
  const [login, setLogin] = useState('');
  const [pass, setPass] = useState('');
  const [err, setErr] = useState(bootError.value);
  const [busy, setBusy] = useState(false);
  const submit = async (e: Event) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr('');
    const r = await signIn(login, pass);
    setBusy(false);
    if (r) { setErr(r); setPass(''); return; }
    // Yangi kirish: oldingi foydalanuvchi qolgan sahifada emas, Bosh panelda ochiladi
    if (location.hash && location.hash !== '#/home') location.hash = '#/home';
  };
  const blocked = loginBlockedUntil();
  return (
    <div class="auth">
      <Top />
      <form class="auth-form" onSubmit={submit}>
        <Field label="Login"><input id="login" class="inp" value={login} autoCapitalize="none" autoComplete="username" onInput={(e) => setLogin((e.target as HTMLInputElement).value.toLowerCase())} /></Field>
        <Field label="Parol"><Pass id="pass" value={pass} onInput={setPass} auto="current-password" /></Field>
        {err && <div class="alert" role="alert">{err}</div>}
        <button class="btn pri lg block" disabled={busy || !!blocked}>{busy ? 'Tekshirilmoqda…' : 'Kirish'}</button>
        <div class="stack" style="gap:10px;margin-top:6px">
          <div class="notice"><Icon name="phone" size={20} /><span>Yangi telefon yoki kompyuterdan kirilsa, egasi tasdiqlamaguncha ilova ochilmaydi.</span></div>
          <div class="notice"><Icon name="lock" size={20} /><span>Ilova ishlatilmasa o‘zi qulflanadi va PIN so‘raydi. 5 marta noto‘g‘ri parol kiritilsa, kirish 15 daqiqaga yopiladi.</span></div>
        </div>
        <p class="muted" style="text-align:center;margin:auto 0 0;font-size:14px">Parolni unutdingizmi? Egasi yangi parol beradi.</p>
      </form>
    </div>
  );
}

function Keypad({ onDigit, onDel }: { onDigit: (d: string) => void; onDel: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (/^\d$/.test(e.key)) onDigit(e.key); else if (e.key === 'Backspace') onDel(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onDigit, onDel]);
  return (
    <div class="keypad">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button type="button" key={d} onClick={() => onDigit(d)}>{d}</button>)}
      <span />
      <button type="button" onClick={() => onDigit('0')}>0</button>
      <button type="button" aria-label="O‘chirish" onClick={onDel}><Icon name="chevL" /></button>
    </div>
  );
}

export function PinScreen({ setting }: { setting?: boolean }) {
  const [pin, setPinV] = useState('');
  const [first, setFirst] = useState('');
  const [err, setErr] = useState('');
  const [shake, setShake] = useState(false);
  const s = session.value;
  const title = setting ? (first ? 'PINni takrorlang' : 'Shu qurilma uchun 4 xonali PIN o‘ylab toping') : `${s?.name || ''}, PINni kiriting`;
  const fail = (m: string) => { setErr(m); setShake(true); setTimeout(() => setShake(false), 400); setPinV(''); };
  const digit = async (d: string) => {
    if (pin.length >= 4) return;
    const p = pin + d;
    setPinV(p); setErr('');
    if (p.length < 4) return;
    if (setting) {
      if (!first) { setFirst(p); setPinV(''); return; }
      if (p !== first) { setFirst(''); fail('PINlar bir xil emas, qaytadan'); return; }
      await setPin(p);
    } else {
      const r = await unlock(p);
      if (r) fail(r);
    }
  };
  return (
    <div class="auth">
      <Top sub={setting ? 'Tez kirish uchun PIN' : 'Ilova qulflangan'} />
      <div class="auth-form" style="align-items:stretch;text-align:center">
        <b style="font-size:17px">{title}</b>
        <div class={'pin-dots' + (shake ? ' shake' : '')}>{[0, 1, 2, 3].map((i) => <i key={i} class={i < pin.length ? 'on' : ''} />)}</div>
        {err && <div class="alert" role="alert">{err}</div>}
        <Keypad onDigit={digit} onDel={() => setPinV(pin.slice(0, -1))} />
        {!setting && <button class="btn ghost" onClick={() => signOutAll()}>PINni unutdim: login bilan kirish</button>}
      </div>
    </div>
  );
}

export function DeviceWait() {
  const s = session.value;
  return (
    <div class="auth">
      <Top sub="Qurilma tasdig‘i" />
      <div class="auth-form">
        <div class="alert info">Bu qurilma ({devName()}) hali tasdiqlanmagan. So‘rov egasiga yuborildi: u Sozlamalar → Qurilmalar bo‘limida tasdiqlaydi.</div>
        <p class="muted">Tasdiqlangach ilova o‘zi ochiladi. Internet yoqilgan bo‘lsin.</p>
        <div class="muted small">Foydalanuvchi: {s?.name} ({s?.login})</div>
        <button class="btn" onClick={() => signOutAll()}>Boshqa login bilan kirish</button>
      </div>
    </div>
  );
}

export function Blocked() {
  return (
    <div class="auth">
      <Top />
      <div class="auth-form">
        <div class="alert">{bootError.value || 'Kirish mumkin emas.'}</div>
        <button class="btn pri" onClick={() => { phase.value = 'login'; }}>Login sahifasiga</button>
      </div>
    </div>
  );
}

export function BootError() {
  return (
    <div class="auth"><Top /><div class="auth-form"><div class="alert">{bootError.value}</div><button class="btn pri" onClick={() => location.reload()}>Qayta urinish</button></div></div>
  );
}
