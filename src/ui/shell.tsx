import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { Icon } from './icons';
import { route, go } from './router';
import { openDialog } from './dialog';
import { settings, rate, initials } from './hooks';
import { session, role, lock, signOutAll, mode } from '../data/auth';
import { canPage, type Page } from '../data/perm';
import { sync } from '../data/sync';
import { outboxCount } from '../data/store';
import { fmtRate } from '../lib/num';
import { ROLE_LABEL } from '../data/types';
import { Sheet } from './kit';
import { theme, setTheme } from './theme';
import { AuditBanner } from './auditBanner';
import { isBoss } from '../data/perm';

interface NavItem { page: Page; label: string; icon: string; path: string }
const GROUPS: { title: string; items: NavItem[] }[] = [
  { title: 'Ishlab chiqarish', items: [
    { page: 'home', label: 'Bosh panel', icon: 'home', path: 'home' },
    { page: 'loads', label: 'Yuk qabul', icon: 'truck', path: 'loads' },
    { page: 'saw', label: 'Arra sexi', icon: 'saw', path: 'saw' },
    { page: 'stock', label: 'Ombor va qoldiq', icon: 'stock', path: 'stock' }
  ] },
  { title: 'Savdo', items: [
    { page: 'sales', label: 'Sotuv', icon: 'sale', path: 'sales' },
    { page: 'returns', label: 'Qaytarish', icon: 'ret', path: 'returns' },
    { page: 'clients', label: 'Mijozlar', icon: 'people', path: 'clients' },
    { page: 'debts', label: 'Nasiya va qarzlar', icon: 'debt', path: 'debts' }
  ] },
  { title: 'Mahsulot va ta’minot', items: [
    { page: 'products', label: 'Mahsulotlar', icon: 'box', path: 'products' },
    { page: 'supply', label: 'Ta’minot (kirim)', icon: 'download', path: 'supply' },
    { page: 'suppliers', label: 'Ta’minotchilar', icon: 'supply', path: 'suppliers' }
  ] },
  { title: 'Moliya', items: [
    { page: 'expenses', label: 'Harajatlar', icon: 'cost', path: 'expenses' },
    { page: 'staff', label: 'Hodimlar va ish haqi', icon: 'staff', path: 'staff' },
    { page: 'reports', label: 'Hisobotlar', icon: 'report', path: 'reports' }
  ] },
  { title: 'Boshqaruv', items: [
    { page: 'journal', label: 'Amallar jurnali', icon: 'journal', path: 'journal' },
    { page: 'settings', label: 'Sozlamalar', icon: 'gear', path: 'settings' }
  ] }
];

export function Brand({ small }: { small?: boolean }) {
  const s = settings.value;
  return (
    <div class="brand" style={small ? 'padding:0' : ''}>
      {s.brandLogo && <img src={s.brandLogo} alt="" />}
      <span class={'word' + (s.brandName.length > 10 ? ' long' : '')} style={small ? 'font-size:22px' : ''}>{s.brandName}</span>
    </div>
  );
}

function syncInfo() {
  const st = sync.value;
  const pend = outboxCount.value;
  if (mode.value === 'local') return { color: 'var(--ink-3)', text: 'Lokal rejim: ma’lumot shu qurilmada', problem: false, err: '' };
  const color = st.status === 'online' && !pend ? 'var(--ok)' : st.status === 'error' ? 'var(--debt)' : 'var(--pine-2)';
  const text = st.status === 'offline' ? `Internetsiz${pend ? `, ${pend} ta navbatda` : ''}` : st.status === 'error' ? 'Server xatosi' : pend ? `${pend} ta yuborilmoqda` : 'Serverga yozildi';
  return { color, text, problem: st.status === 'offline' || st.status === 'error', err: st.err || '' };
}

/** Server holati (Sozlamalarda ko‘rsatiladi) */
export function SyncStatus() {
  const i = syncInfo();
  return <span class="row nowrap" style="gap:6px" title={i.err || i.text}><span class="sync-dot" style={`background:${i.color}`} />{i.text}</span>;
}

/** Dollar kursi (Sozlamalarda ko‘rsatiladi) */
export function RateLine() {
  const r = rate.value;
  return (
    <div class="row rate-line" style="justify-content:space-between">
      <span>Dollar kursi: <b>{r ? <>1 $ = {fmtRate(r)} so‘m</> : 'kiritilmagan'}</b></span>
      {isBoss(role.value) && <button class="btn sm" onClick={() => openDialog('rate')}><Icon name="edit" size={14} />O‘zgartirish</button>}
    </div>
  );
}

/** Tepada odatda hech narsa yo‘q. Faqat muammo bo‘lsa chiqadi: internet yo‘q, server xatosi yoki kurs kiritilmagan. */
function TopAlerts() {
  const i = syncInfo();
  const noRate = !rate.value && isBoss(role.value);
  return (
    <>
      {i.problem && <a href="#/settings" class="row nowrap" style="gap:6px;font-size:13px;color:var(--ink-2);text-decoration:none" title={i.err || i.text}><span class="sync-dot" style={`background:${i.color}`} /><span class="desk">{i.text}</span></a>}
      {noRate && <button class="rate-chip missing" onClick={() => openDialog('rate')} aria-label="Dollar kursi">Kurs yo‘q<Icon name="edit" size={14} /></button>}
    </>
  );
}

function alertPending() { import('./kit').then((k) => k.toast('Hali serverga yuborilmagan yozuvlar bor. Internetni yoqing va kuting.', true)); }

function UserMenu({ onClose }: { onClose: () => void }) {
  const s = session.value!;
  return (
    <Sheet title={s.name} onClose={onClose}>
      <div class="muted">{ROLE_LABEL[s.role]}, login: {s.login}</div>
      <div class="stack" style="gap:8px">
        <button class="btn block" onClick={() => { onClose(); lock(); }}><Icon name="lock" size={18} />Ilovani qulflash</button>
        <button class="btn block" onClick={() => { onClose(); openDialog('password'); }}><Icon name="lock" size={18} />Parolni o‘zgartirish</button>
        <div class="row" style="justify-content:space-between"><span>Ko‘rinish</span>
          <div class="seg sm">{([['auto', 'Avto'], ['light', 'Kunduzgi'], ['dark', 'Tungi']] as const).map(([k, l]) => <button key={k} class={theme.value === k ? 'on' : ''} onClick={() => setTheme(k)}>{l}</button>)}</div>
        </div>
        <button class="btn block danger" onClick={() => { onClose(); void signOutAll(); }}><Icon name="logout" size={18} />Chiqish</button>
        {mode.value === 'server' && <button class="btn block ghost danger" onClick={async () => { onClose(); const { outboxCount, wipeLocal } = await import('../data/store'); if (outboxCount.value) { alertPending(); return; } await signOutAll(); await wipeLocal(); }}><Icon name="trash" size={18} />Chiqish va shu qurilmadagi nusxani o‘chirish</button>}
      </div>
    </Sheet>
  );
}

export function Shell({ title, sub, children, actions, flush }: { title: string; sub?: string; children: ComponentChildren; actions?: ComponentChildren; flush?: boolean }) {
  const r = role.value;
  const cur = route.value.parts[0];
  const [menu, setMenu] = useState(false);
  const s = session.value;
  const mobNav: NavItem[] = [
    { page: 'home', label: 'Bosh', icon: 'home', path: 'home' },
    canPage(r, 'sales') ? { page: 'sales', label: 'Savdo', icon: 'sale', path: 'sales' } : { page: 'saw', label: 'Arra', icon: 'saw', path: 'saw' }
  ];
  const mobNav2: NavItem[] = [canPage(r, 'sales') ? (canPage(r, 'loads') ? { page: 'saw', label: 'Arra', icon: 'saw', path: 'saw' } : { page: 'clients', label: 'Mijozlar', icon: 'people', path: 'clients' }) : canPage(r, 'stock') ? { page: 'stock', label: 'Ombor', icon: 'stock', path: 'stock' } : { page: 'staff', label: 'Ish haqi', icon: 'staff', path: 'staff' }];
  return (
    <div class="shell">
      <nav class="side" aria-label="Bo‘limlar">
        <Brand />
        {GROUPS.map((g) => {
          const items = g.items.filter((i) => canPage(r, i.page));
          if (!items.length) return null;
          return <div key={g.title}><div class="grp">{g.title}</div>{items.map((i) => <a key={i.path} href={'#/' + i.path} class={cur === i.path ? 'on' : ''}><Icon name={i.icon} size={19} stroke={1.8} />{i.label}</a>)}</div>;
        })}
        {s && <button class="me" style="background:none;border-left:0;border-right:0;border-bottom:0;cursor:pointer;text-align:left;color:var(--ink)" onClick={() => setMenu(true)}><span class="avatar" style="width:34px;height:34px;font-size:13px">{initials(s.name)}</span><span style="display:flex;flex-direction:column;line-height:1.3"><b style="font-size:15px">{s.name}</b><span class="small muted">{ROLE_LABEL[s.role]}</span></span></button>}
      </nav>
      <div class="main">
        <header class="top">
          <div class="title"><b>{title}</b>{sub && <span class="small muted">{sub}</span>}</div>
          {actions}
          <TopAlerts />
          {s && <button class="avatar mob" onClick={() => setMenu(true)} aria-label="Foydalanuvchi menyusi">{initials(s.name)}</button>}
        </header>
        <main class={'content' + (flush ? ' flush' : '')}><TestBanner />{isBoss(r) && cur !== 'audit' && !flush && <AuditBanner />}{children}</main>
      </div>
      <nav class="bnav" aria-label="Asosiy menyu">
        {mobNav.map((i) => <a key={i.path} href={'#/' + i.path} class={cur === i.path ? 'on' : ''}><Icon name={i.icon} size={22} stroke={cur === i.path ? 2.2 : 1.8} />{i.label}</a>)}
        <button class="fab" aria-label="Yangi amal" onClick={() => openDialog('quick')}><Icon name="plus" size={26} stroke={2.4} /></button>
        {mobNav2.map((i) => <a key={i.path} href={'#/' + i.path} class={cur === i.path ? 'on' : ''}><Icon name={i.icon} size={22} stroke={1.8} />{i.label}</a>)}
        <a href="#/menu" class={cur === 'menu' ? 'on' : ''}><Icon name="menu" size={22} stroke={1.8} />Bo‘limlar</a>
      </nav>
      {menu && <UserMenu onClose={() => setMenu(false)} />}
    </div>
  );
}

/** Telefon uchun barcha bo‘limlar ro‘yxati */
export function MenuPage() {
  const r = role.value;
  return (
    <Shell title="Bo‘limlar">
      {GROUPS.map((g) => {
        const items = g.items.filter((i) => canPage(r, i.page));
        if (!items.length) return null;
        return (
          <section key={g.title} class="stack" style="gap:8px">
            <h2 style="font-size:15px;color:var(--ink-3);font-weight:500">{g.title}</h2>
            <div class="qa">{items.map((i) => <a key={i.path} href={'#/' + i.path}><span class="ic"><Icon name={i.icon} /></span>{i.label}</a>)}</div>
          </section>
        );
      })}
    </Shell>
  );
}

export const navGo = go;

/** Sinov rejimi: haqiqiy ish boshlanmaguncha hamma sahifada ko‘rinadi */
export function TestBanner() {
  if ((settings.value.liveAt || 0) > 0) return null;
  const manage = role.value === 'egasi' || role.value === 'dasturchi';
  return (
    <div class="test-banner no-print" role="note">
      <b>SINOV REJIMI</b>
      <span class="grow">Bemalol sinab ko‘ring. Qayta ishga tushirilganda bu ma’lumotlar o‘chiriladi.</span>
      {manage && <a href="#/settings?tab=test" class="btn sm">Boshqarish</a>}
    </div>
  );
}
