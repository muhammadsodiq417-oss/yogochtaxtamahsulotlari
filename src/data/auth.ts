/* Kirish nazorati: login va parol, rollar, qurilma tasdig‘i, PIN qulf, urinishlar cheklovi */
import { signal, computed } from '@preact/signals';
import { db, metaGet, metaSet, metaDel, openStore, put, setActor, update, uid as newId } from './store';
import { getFbConfig, loginToEmail, type FbConfig } from './config';
import { setFbModule, startSync, stopSync } from './sync';
import type { Role, UserDoc, DeviceDoc, Settings } from './types';

export type Phase = 'boot' | 'setup' | 'login' | 'device-wait' | 'blocked' | 'pin-set' | 'locked' | 'app' | 'error';
export interface Session { uid: string; login: string; name: string; role: Role; empId?: string; machineIds?: string[] }

export const phase = signal<Phase>('boot');
export const session = signal<Session | null>(null);
export const bootError = signal('');
export const mode = signal<'local' | 'server'>('local');
export const role = computed(() => session.value?.role);

let fbm: typeof import('./fb') | null = null;
let cfg: FbConfig | null = null;
let settingUp = false;
let justLoggedIn = false;

/* ---------- Kriptografiya ---------- */
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
export async function hashSecret(secret: string, salt: string, iter = 120_000): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: iter }, key, 256);
  return hex(bits);
}
const randSalt = () => hex(crypto.getRandomValues(new Uint8Array(16)).buffer);

/* ---------- Qurilma ---------- */
export function devId(): string {
  let d = '';
  try { d = localStorage.getItem('yh-dev') || ''; } catch { /* */ }
  if (!d) { d = newId().slice(0, 12); try { localStorage.setItem('yh-dev', d); } catch { /* */ } }
  return d;
}
export function devName(): string {
  const ua = navigator.userAgent;
  const m = ua.match(/Android [\d.]+; ([^;)]+)/);
  if (m) return m[1].replace(/ Build.*/, '').trim();
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Windows/.test(ua)) return 'Windows kompyuter';
  if (/Mac OS/.test(ua)) return 'Mac kompyuter';
  if (/Linux/.test(ua)) return 'Linux kompyuter';
  return 'Qurilma';
}
export const deviceDocId = (u: string) => `${u}_${devId()}`;

/* ---------- Kirish urinishlari ---------- */
const FAIL_KEY = 'yh-fails';
export function loginBlockedUntil(): number {
  try { const f = JSON.parse(localStorage.getItem(FAIL_KEY) || '{}'); return f.until && f.until > Date.now() ? f.until : 0; } catch { return 0; }
}
function noteFail(): number {
  let f: any = {};
  try { f = JSON.parse(localStorage.getItem(FAIL_KEY) || '{}'); } catch { /* */ }
  f.n = (f.n || 0) + 1;
  if (f.n >= 5) { f.until = Date.now() + 15 * 60_000; f.n = 0; }
  try { localStorage.setItem(FAIL_KEY, JSON.stringify(f)); } catch { /* */ }
  return f.until ? 0 : 5 - f.n;
}
const clearFails = () => { try { localStorage.removeItem(FAIL_KEY); } catch { /* */ } };

/* ---------- Boshlash ---------- */
export async function boot() {
  cfg = getFbConfig();
  mode.value = cfg ? 'server' : 'local';
  try {
    await openStore(cfg ? cfg.projectId : 'local');
  } catch (e: any) {
    bootError.value = 'Telefon xotirasiga yozib bo‘lmadi. Brauzerning “maxfiy rejimi”da ochilgan bo‘lishi mumkin.';
    phase.value = 'error';
    return;
  }
  if (!cfg) {
    const users = db.value.users.filter((u) => !u.del);
    if (!users.length) { phase.value = 'setup'; return; }
    const ses = await metaGet<{ uid: string }>('session');
    if (!ses) { phase.value = 'login'; return; }
    await afterAuth(ses.uid);
    return;
  }
  try {
    fbm = await import('./fb');
  } catch {
    // Server kutubxonasi yuklanmadi (birinchi ochilishda internet yo‘q)
    const ses = await metaGet<{ uid: string }>('session');
    if (ses && db.value.users.some((u) => u.id === ses.uid)) { await afterAuth(ses.uid, true); return; }
    bootError.value = 'Birinchi marta ochish uchun internet kerak.';
    phase.value = 'error';
    return;
  }
  fbm.init(cfg);
  setFbModule(fbm);
  let first = true;
  fbm.onUser(async (u) => {
    if (settingUp) return;
    if (!u) {
      stopSync();
      session.value = null;
      await metaDel('session');
      phase.value = first && !(await ownerKnown()) ? 'setup' : 'login';
      first = false;
      return;
    }
    first = false;
    await afterAuth(u.uid);
  });
}

async function ownerKnown(): Promise<boolean> {
  if (db.value.users.some((u) => u.role === 'egasi')) return true;
  if (!fbm) return true;
  const r = await Promise.race([fbm.ownerExists(), new Promise<null>((res) => setTimeout(() => res(null), 6000))]);
  return r !== false;
}

async function findUser(id: string): Promise<UserDoc | null> {
  const local = db.value.users.find((u) => u.id === id);
  if (local) return local;
  if (fbm && navigator.onLine) {
    try {
      const d = await Promise.race([fbm.getOne('users', id), new Promise<null>((r) => setTimeout(() => r(null), 8000))]);
      if (d) { const { sv, ...rest } = d; return rest as UserDoc; }
    } catch { /* */ }
  }
  return null;
}

let watching = false;
async function afterAuth(id: string, offlineOnly = false) {
  const u = await findUser(id);
  if (!u) {
    bootError.value = 'Hisobingiz topilmadi yoki hali serverdan kelmadi. Internetni tekshirib, qayta kiring.';
    phase.value = 'blocked';
    return;
  }
  if (!u.active || u.del) {
    bootError.value = 'Hisobingiz egasi tomonidan to‘xtatilgan.';
    phase.value = 'blocked';
    if (fbm) await fbm.logout().catch(() => {});
    await metaDel('session');
    return;
  }
  const s: Session = { uid: u.id, login: u.login, name: u.name, role: u.role, empId: u.empId, machineIds: u.machineIds };
  session.value = s;
  setActor({ uid: u.id, name: u.name, dev: devId() });
  await metaSet('session', { uid: u.id });
  if (fbm && !offlineOnly) startSync(u.role, onUsersChanged);
  // qurilma
  const did = deviceDocId(u.id);
  let dev = db.value.devices.find((d) => d.id === did);
  if (!dev) {
    dev = await put('devices', { id: did, uid: u.id, devId: devId(), name: devName(), ok: u.role === 'egasi', lastSeen: Date.now() }) as DeviceDoc;
  } else if (!dev.lastSeen || Date.now() - dev.lastSeen > 6 * 3600_000) {
    await update('devices', did, { lastSeen: Date.now() }).catch(() => {});
  }
  if (!watching) { watching = true; db.subscribe(() => recheck()); }
  if (justLoggedIn) { justLoggedIn = false; await logEvent('kirish', `Kirdi: ${devName()}`); }
  await gate();
}

async function gate() {
  const s = session.value;
  if (!s) return;
  const dev = db.value.devices.find((d) => d.id === deviceDocId(s.uid));
  if (!dev || !dev.ok) { phase.value = 'device-wait'; return; }
  const pin = await metaGet('pin:' + s.uid);
  if (!pin) { phase.value = 'pin-set'; return; }
  if (phase.value !== 'app') phase.value = 'locked';
}

/** Baza o‘zgarganda: foydalanuvchi to‘xtatildimi, qurilma tasdiqlandimi */
function recheck() {
  const s = session.value;
  if (!s) return;
  const u = db.value.users.find((x) => x.id === s.uid);
  if (u && (!u.active || u.del) && phase.value !== 'blocked') { void signOutAll('Hisobingiz egasi tomonidan to‘xtatildi.'); return; }
  const dev = db.value.devices.find((d) => d.id === deviceDocId(s.uid));
  if (phase.value === 'device-wait' && dev?.ok) void gate();
  if (dev && !dev.ok && (phase.value === 'app' || phase.value === 'locked')) phase.value = 'device-wait';
}

function onUsersChanged() {
  const s = session.value;
  if (!s) return;
  const u = db.value.users.find((x) => x.id === s.uid);
  if (u && u.role !== s.role) location.reload();
}

/* ---------- Kirish / chiqish ---------- */
export async function signIn(login: string, password: string): Promise<string | null> {
  const blocked = loginBlockedUntil();
  if (blocked) return `Ko‘p noto‘g‘ri urinish. Kirish ${new Date(blocked).toTimeString().slice(0, 5)} gacha yopiq.`;
  if (!login.trim() || !password) return 'Login va parolni kiriting';
  if (fbm) {
    try {
      justLoggedIn = true;
      await fbm.signIn(loginToEmail(login), password);
      clearFails();
      return null;
    } catch (e) {
      const code = fbm.errCode(e);
      justLoggedIn = false;
      if (code.includes('network')) return 'Internet yo‘q. Birinchi kirish uchun internet kerak.';
      if (code.includes('too-many')) return 'Server ko‘p urinish sababli vaqtincha yopdi. Birozdan keyin urining.';
      const left = noteFail();
      return left ? `Login yoki parol noto‘g‘ri. Yana ${left} ta urinish qoldi, keyin kirish 15 daqiqaga yopiladi.` : 'Kirish 15 daqiqaga yopildi.';
    }
  }
  const creds = (await metaGet<Record<string, { uid: string; salt: string; hash: string }>>('cred')) || {};
  const c = creds[login.trim().toLowerCase()];
  const ok = c && (await hashSecret(password, c.salt)) === c.hash;
  if (!ok) {
    const left = noteFail();
    return left ? `Login yoki parol noto‘g‘ri. Yana ${left} ta urinish qoldi, keyin kirish 15 daqiqaga yopiladi.` : 'Kirish 15 daqiqaga yopildi.';
  }
  clearFails();
  justLoggedIn = true;
  await afterAuth(c.uid);
  return null;
}

export async function signOutAll(reason = '') {
  const s = session.value;
  if (s) await logEvent('chiqish', reason || 'Chiqdi').catch(() => {});
  stopSync();
  await metaDel('session');
  if (s) await metaDel('pin:' + s.uid);
  session.value = null;
  bootError.value = reason;
  if (fbm) await fbm.logout().catch(() => {});
  phase.value = reason ? 'blocked' : 'login';
  if (reason) setTimeout(() => { if (phase.value === 'blocked') phase.value = 'login'; }, 4000);
}

/* ---------- Birinchi sozlash (egasi) ---------- */
export interface SetupInput { brandName: string; ownerName: string; login: string; password: string; rate100: number }
export async function setupOwner(inp: SetupInput): Promise<string | null> {
  const login = inp.login.trim().toLowerCase();
  let id = '';
  settingUp = true;
  try {
  if (fbm) {
    try {
      const cred = await fbm.signUp(loginToEmail(login), inp.password);
      id = cred.user.uid;
      const ok = await fbm.claimOwner(id);
      if (!ok) { await fbm.logout(); return 'Bu serverda egasi allaqachon bor. Egasi bergan login bilan kiring.'; }
    } catch (e) {
      const code = fbm.errCode(e);
      if (code.includes('email-already')) return 'Bu login band. “Kirish”ni tanlang.';
      if (code.includes('weak-password')) return 'Parol kamida 8 belgi bo‘lsin.';
      if (code.includes('network')) return 'Internet yo‘q. Birinchi sozlash uchun internet kerak.';
      if (code.includes('operation-not-allowed')) return 'Serverda Email/Password kirish usuli yoqilmagan.';
      return 'Server xatosi: ' + code;
    }
  } else {
    id = newId();
    const salt = randSalt();
    await metaSet('cred', { [login]: { uid: id, salt, hash: await hashSecret(inp.password, salt) } });
  }
  setActor({ uid: id, name: inp.ownerName, dev: devId() });
  await put('users', { id, name: inp.ownerName.trim(), login, role: 'egasi', active: true });
  await put('devices', { id: `${id}_${devId()}`, uid: id, devId: devId(), name: devName(), ok: true, lastSeen: Date.now() });
  const st: Partial<Settings> = {
    id: 'main', brandName: inp.brandName.trim() || 'Torets',
    species: ['Qarag‘ay', 'Archa', 'Terak', 'Qayin', 'Eman', 'Yong‘oq'],
    expenseCats: ['Elektr energiya', 'Yoqilg‘i', 'Arra tasmasi va charxlash', 'Ta’mirlash', 'Transport', 'Ijara', 'Oziq-ovqat', 'Soliq', 'Boshqa'],
    lockMinutes: 10, defaultCur: 'UZS'
  };
  await put('settings', st as any);
  if (inp.rate100 > 0) await put('rates', { rate100: inp.rate100, note: 'Boshlang‘ich kurs' });
  await put('machines', { name: 'Stanok 1', kind: 'Lentali arra', active: true });
  await logEvent('sozlash', 'Ilova birinchi marta sozlandi');
  } finally { settingUp = false; }
  if (id) await afterAuth(id);
  return null;
}

/* ---------- Foydalanuvchi qo‘shish (egasi) ---------- */
export async function createUser(inp: { name: string; login: string; password: string; role: Role; empId?: string; machineIds?: string[] }): Promise<string | null> {
  const login = inp.login.trim().toLowerCase();
  if (db.value.users.some((u) => u.login === login && !u.del)) return 'Bu login band';
  let id = '';
  if (fbm && cfg) {
    try { id = await fbm.createAccount(cfg, loginToEmail(login), inp.password); }
    catch (e) {
      const code = fbm.errCode(e);
      if (code.includes('email-already')) return 'Bu login serverda band';
      if (code.includes('network')) return 'Yangi hodim hisobini ochish uchun internet kerak';
      return 'Server xatosi: ' + code;
    }
  } else {
    id = newId();
    const creds = (await metaGet<Record<string, any>>('cred')) || {};
    const salt = randSalt();
    creds[login] = { uid: id, salt, hash: await hashSecret(inp.password, salt) };
    await metaSet('cred', creds);
  }
  await put('users', { id, name: inp.name.trim(), login, role: inp.role, active: true, empId: inp.empId || '', machineIds: inp.machineIds || [] });
  await logEvent('foydalanuvchi', `Yangi foydalanuvchi: ${inp.name} (${inp.role})`);
  return null;
}

/** Lokal rejimda boshqa foydalanuvchi parolini almashtirish (serverda — o‘z parolini) */
export async function setLocalPassword(login: string, password: string) {
  const creds = (await metaGet<Record<string, any>>('cred')) || {};
  const c = creds[login];
  if (!c) return 'Foydalanuvchi topilmadi';
  const salt = randSalt();
  creds[login] = { ...c, salt, hash: await hashSecret(password, salt) };
  await metaSet('cred', creds);
  return null;
}
export async function changeOwnPassword(oldP: string, newP: string): Promise<string | null> {
  const s = session.value;
  if (!s) return 'Kirilmagan';
  if (fbm) {
    try { await fbm.changeOwnPassword(oldP, newP); return null; }
    catch (e) { const c = fbm.errCode(e); return c.includes('credential') || c.includes('password') ? 'Eski parol noto‘g‘ri' : 'Xato: ' + c; }
  }
  const creds = (await metaGet<Record<string, any>>('cred')) || {};
  const c = creds[s.login];
  if (!c || (await hashSecret(oldP, c.salt)) !== c.hash) return 'Eski parol noto‘g‘ri';
  return setLocalPassword(s.login, newP);
}

/* ---------- PIN va qulf ---------- */
let pinFails = 0;
export async function setPin(pin: string) {
  const s = session.value!;
  const salt = randSalt();
  await metaSet('pin:' + s.uid, { salt, hash: await hashSecret(pin, salt, 60_000) });
  phase.value = 'app';
}
export async function unlock(pin: string): Promise<string | null> {
  const s = session.value;
  if (!s) return 'Kirilmagan';
  const p = await metaGet<{ salt: string; hash: string }>('pin:' + s.uid);
  if (p && (await hashSecret(pin, p.salt, 60_000)) === p.hash) { pinFails = 0; phase.value = 'app'; return null; }
  pinFails++;
  if (pinFails >= 5) { pinFails = 0; await signOutAll('PIN 5 marta noto‘g‘ri kiritildi. Login va parol bilan qayta kiring.'); return 'Chiqarildi'; }
  return `PIN noto‘g‘ri. Yana ${5 - pinFails} ta urinish.`;
}
export function lock() { if (phase.value === 'app') phase.value = 'locked'; }

/** Harakatsizlikda avtomatik qulf */
export function watchIdle() {
  let last = Date.now();
  let hiddenAt = 0;
  const minutes = () => (db.value.settings.find((x) => x.id === 'main')?.lockMinutes || 10);
  const touch = () => { last = Date.now(); };
  ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((e) => window.addEventListener(e, touch, { passive: true }));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > minutes() * 60_000) lock();
  });
  setInterval(() => { if (Date.now() - last > minutes() * 60_000) lock(); }, 20_000);
}

/* ---------- Jurnal ---------- */
export async function logEvent(kind: string, text: string) {
  if (!session.value && kind !== 'sozlash') return;
  await put('log', { kind, text });
}

export function isServer() { return !!fbm; }
