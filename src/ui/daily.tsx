/* Kunlik hisobot kartasi: bosh panelda va Hisobotlar → Kunlik bo‘limida.
   "Eshitish" — ovoz chiqarib o‘qiydi, "Nusxa olish" — Telegram va boshqa joyga yuborish uchun matn. */
import { useEffect, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { db } from '../data/store';
import { session } from '../data/auth';
import { isBoss } from '../data/perm';
import { settings } from './hooks';
import { toast } from './kit';
import { Icon } from './icons';
import { dailyReport, dailyLines, dailyText } from '../domain/daily';
import { speakLines, stopSpeaking, speechSupported, type VoicePick } from '../lib/speech';
import { DAY, fmtLong, startOfDay, dayKey } from '../lib/dates';

export const DEFAULT_REPORT_TIME = '20:00';
/** "20:00" → bugun shu vaqt (ms) */
export function reportTimeToday(hhmm: string | undefined, now = Date.now()): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || DEFAULT_REPORT_TIME) || /^(\d{1,2}):(\d{2})$/.exec(DEFAULT_REPORT_TIME)!;
  return startOfDay(now) + (Number(m[1]) * 60 + Number(m[2])) * 60_000;
}

/** Hisobot vaqti keldi (bugun, ilova ochiq bo‘lsa): bosh panelda ajratib ko‘rsatiladi */
export const reportDue = signal(false);

export function DailyCard({ day, compact }: { day: number; compact?: boolean }) {
  const isToday = day === startOfDay(Date.now());
  const rep = dailyReport(db.value, day, day + DAY - 1);
  const title = `${settings.value.brandName}: ${isToday ? 'bugungi hisobot' : fmtLong(day) + ' hisoboti'}`;
  const [speaking, setSpeaking] = useState(false);
  const [voice, setVoice] = useState<VoicePick | null>(null);
  useEffect(() => () => stopSpeaking(), []);
  const listen = async () => {
    if (speaking) { stopSpeaking(); setSpeaking(false); return; }
    if (!speechSupported()) { toast('Bu brauzerda ovozli o‘qish yo‘q. Chrome yoki Edge’da oching.', true); return; }
    setSpeaking(true);
    const v = await speakLines(dailyLines(rep, title), () => setSpeaking(false));
    setVoice(v);
    if (isToday) reportDue.value = false;
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(dailyText(rep, title)); toast('Hisobot matni nusxalandi'); } catch { toast('Nusxa olib bo‘lmadi', true); }
  };
  const due = isToday && reportDue.value;
  return (
    <section class={'panel stack daily' + (due ? ' due' : '')} style="gap:10px" aria-label="Kunlik hisobot">
      <div class="sec-h" style="gap:8px;flex-wrap:wrap">
        <h2 style="font-size:17px">{isToday ? 'Kunlik hisobot: bugun' : `Kunlik hisobot: ${fmtLong(day)}`}{due && <span class="chip saw" style="margin-left:8px">Tayyor</span>}</h2>
        <div class="row" style="gap:6px">
          <button class={'btn sm' + (speaking ? ' danger' : ' pri')} onClick={listen} aria-pressed={speaking}><Icon name={speaking ? 'close' : 'speaker'} size={16} />{speaking ? 'To‘xtatish' : 'Eshitish'}</button>
          <button class="btn sm" onClick={copy}><Icon name="copy" size={16} />Nusxa olish</button>
        </div>
      </div>
      {rep.empty && <div class="muted">Bu kunda hech qanday amal kiritilmagan.</div>}
      <div class={compact ? 'daily-grid' : 'stack'} style="gap:10px">
        {rep.sections.map((s) => (
          <div key={s.title} class="daily-sec">
            <b class="small" style="text-transform:uppercase;letter-spacing:.04em;color:var(--ink-2)">{s.title}</b>
            {s.lines.map((l, i) => <div key={i} style="margin-top:2px">{l}</div>)}
          </div>
        ))}
      </div>
      {voice && voice.kind !== 'uz' && <div class="small muted">{voice.kind === 'none' ? 'Qurilmada ovoz topilmadi.' : `O‘zbekcha ovoz topilmadi, “${voice.name}” ovozida o‘qildi.`} Eng yaxshi o‘zbekcha ovoz: kompyuterda Microsoft Edge brauzeri (Madina yoki Sardor).</div>}
    </section>
  );
}

/* ---------- Eslatma: admin belgilagan vaqtda (ilova ochiq bo‘lsa) ---------- */
const SHOWN_KEY = 'yh-report-shown';
let timer: ReturnType<typeof setInterval> | null = null;

function check() {
  if (!isBoss(session.value?.role)) return;
  const at = reportTimeToday(settings.value.reportTime);
  const now = Date.now();
  if (now < at) { reportDue.value = false; return; }
  const today = dayKey(now);
  let shown = '';
  try { shown = localStorage.getItem(SHOWN_KEY) || ''; } catch { /* */ }
  reportDue.value = true;
  if (shown === today) return;
  try { localStorage.setItem(SHOWN_KEY, today); } catch { /* */ }
  toast('Kunlik hisobot tayyor: Bosh panelda “Eshitish”ni bosing');
  void notify(`${settings.value.brandName}: kunlik hisobot tayyor`, 'Ilovani oching va “Eshitish” tugmasini bosing.');
}

async function notify(title: string, body: string) {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const reg = await navigator.serviceWorker?.getRegistration?.();
    if (reg) await reg.showNotification(title, { body, icon: './icon-192.png', tag: 'daily-report' });
    else new Notification(title, { body, icon: './icon-192.png' });
  } catch { /* */ }
}

export function startReportReminder() {
  if (timer) clearInterval(timer);
  check();
  timer = setInterval(check, 30_000);
}

/** Telefon/kompyuterda bildirishnomaga ruxsat so‘rash (tugma bosilganda) */
export async function askNotify(): Promise<boolean> {
  if (!('Notification' in window)) { toast('Bu brauzer bildirishnoma ko‘rsatmaydi', true); return false; }
  const r = await Notification.requestPermission();
  if (r === 'granted') { toast('Bildirishnoma yoqildi'); return true; }
  toast('Bildirishnomaga ruxsat berilmadi', true);
  return false;
}
