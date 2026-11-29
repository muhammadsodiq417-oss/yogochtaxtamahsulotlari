/* Auditni ishga tushirish va natijani saqlash (egasi va menejer qurilmalarida) */
import { signal } from '@preact/signals';
import { db, put, update } from './store';
import { session } from './auth';
import { isBoss } from './perm';
import { runAudit, mergeIssues, type AuditResult } from '../domain/audit';
import { dayKey, parseDayKey, DAY } from '../lib/dates';

export const lastAudit = signal<AuditResult | null>(null);
export const auditBusy = signal(false);

export async function runAndSave(day = dayKey(Date.now()), manual = false): Promise<AuditResult> {
  auditBusy.value = true;
  try {
    const res = runAudit(db.value, day);
    // Yopilgan kun snapshoti hech qachon qayta yozilmaydi: aks holda keyingi o‘zgarishlar yashirinib qoladi
    const prev = db.value.audits.find((a) => a.id === 'day-' + day);
    const closed = prev && prev.at > parseDayKey(day) + DAY - 1;
    const data = { day, status: res.status, checks: res.checks, found: res.findings.length, totals: res.totals, closing: closed ? prev!.closing : res.closing, manual };
    if (prev) await update('audits', prev.id, closed ? data : { ...data, at: Date.now() });
    else await put('audits', { id: 'day-' + day, ...data });
    const m = mergeIssues(db.value.issues, res.findings);
    for (const c of m.create) await put('issues', c as any);
    for (const u of m.update) await update('issues', u.id, u.patch);
    if (day === dayKey(Date.now())) lastAudit.value = res;
    return res;
  } finally { auditBusy.value = false; }
}

let timer: any = null;
/** Har kuni avtomatik: kechagi kunni yopadi, bugungini kuzatadi, 30 daqiqada bir yangilaydi */
export async function startAutoAudit() {
  if (!isBoss(session.value?.role)) return;
  const today = dayKey(Date.now());
  const y = dayKey(Date.now() - DAY);
  const yEnd = parseDayKey(y) + DAY - 1;
  const ya = db.value.audits.find((a) => a.day === y);
  // Ilova kechadan oldin ishlatilgan bo‘lsagina kechagi kun yopiladi
  const startedAt = db.value.settings.find((s) => s.id === 'main')?.at ?? Date.now();
  if (startedAt <= yEnd && (!ya || ya.at <= yEnd)) await runAndSave(y).catch(() => {});
  await runAndSave(today).catch(() => {});
  if (timer) clearInterval(timer);
  timer = setInterval(() => { if (isBoss(session.value?.role)) runAndSave(dayKey(Date.now())).catch(() => {}); }, 30 * 60_000);
}
