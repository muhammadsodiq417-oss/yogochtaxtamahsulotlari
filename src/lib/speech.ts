/* Ovozli o‘qish: hisobot matnini brauzer ovozi bilan o‘qitish.
   1) Raqamlar o‘zbekcha so‘z bilan aytiladi ("12,5 m³" → "o‘n ikki butun besh kub metr").
   2) O‘zbekcha ovoz bo‘lsa (Microsoft Edge: Madina, Sardor) — lotin matn.
      Bo‘lmasa rus ovozi kirill yozuvida o‘qiydi (o‘zbekcha so‘zlar, rus talaffuzi).
   Qurilmada ovoz umuman bo‘lmasa, tugma xabar beradi. */

const ONES = ['nol', 'bir', 'ikki', 'uch', 'to‘rt', 'besh', 'olti', 'yetti', 'sakkiz', 'to‘qqiz'];
const TENS = ['', 'o‘n', 'yigirma', 'o‘ttiz', 'qirq', 'ellik', 'oltmish', 'yetmish', 'sakson', 'to‘qson'];
const BIG: [number, string][] = [[1e12, 'trillion'], [1e9, 'milliard'], [1e6, 'million'], [1e3, 'ming']];

function under1000(n: number): string {
  const out: string[] = [];
  const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), o = n % 10;
  if (h) out.push(ONES[h], 'yuz');
  if (t) out.push(TENS[t]);
  if (o) out.push(ONES[o]);
  return out.join(' ');
}

/** Butun son → so‘z: 2025 → "ikki ming yigirma besh" */
export function numWords(n: number): string {
  n = Math.round(n);
  if (n === 0) return 'nol';
  if (n < 0) return 'minus ' + numWords(-n);
  const out: string[] = [];
  let rest = n;
  for (const [v, w] of BIG) {
    if (rest >= v) { out.push(under1000(Math.floor(rest / v)), w); rest %= v; }
  }
  if (rest) out.push(under1000(rest));
  return out.join(' ');
}

/** "12 500,75" → "o‘n ikki ming besh yuz butun yetmish besh" */
export function decWords(s: string): string {
  const [ip, fp] = s.replace(/[\s  ]/g, '').split(',');
  const i = numWords(Number(ip) || 0);
  if (!fp || /^0+$/.test(fp)) return i;
  // 0,05 → "nol butun nol besh": oldingi nollar alohida aytiladi
  const lead = fp.match(/^0*/)![0].length;
  const tail = fp.slice(lead).replace(/0+$/, '');
  return `${i} butun ${'nol '.repeat(lead)}${numWords(Number(tail))}`.replace(/\s+/g, ' ').trim();
}

/** Ko‘rsatiladigan matnni o‘qish uchun matnga aylantirish */
export function speakText(s: string): string {
  return s
    .replace(/−/g, 'minus ')
    .replace(/\$\s?(\d[\d\s  ]*(?:,\d+)?)/g, (_, n) => `${n.trim()} dollar`)
    .replace(/m³/g, ' kub metr')
    .replace(/(\d)\s*×\s*(?=\d)/g, '$1 ga ')
    .replace(/×/g, ' ga ')
    .replace(/(\d)\s?%/g, '$1 foiz')
    .replace(/(\d)[\s ]sm\b/g, '$1 santimetr')
    .replace(/(\d)[\s ]m\b/g, '$1 metr')
    .replace(/\d{1,3}(?:[\s  ]\d{3})+(?:,\d+)?|\d+(?:,\d+)?/g, (m) => decWords(m))
    .replace(/[—–]/g, ', ')
    .replace(/[:;]/g, ',')
    .replace(/[\s  ]+/g, ' ')
    .trim();
}

/* O‘zbek lotin → kirill (rus ovozi uchun: ў→у, қ→к, ғ→г, ҳ→х — rus ovozi o‘qiy oladigan harflar) */
const APOS = /[‘’'ʻʼ`]/;
export function toCyrillic(s: string): string {
  const t = s.toLowerCase();
  let out = '';
  for (let i = 0; i < t.length; i++) {
    const c = t[i], n = t[i + 1] || '', prev = i ? t[i - 1] : ' ';
    const start = !/[a-zа-я‘’'ʻ]/i.test(prev);
    if ((c === 'o' || c === 'g') && APOS.test(n)) { out += c === 'o' ? 'у' : 'г'; i++; continue; }
    if (c === 's' && n === 'h') { out += 'ш'; i++; continue; }
    if (c === 'c' && n === 'h') { out += 'ч'; i++; continue; }
    if (c === 'y' && 'oaue'.includes(n) && !APOS.test(t[i + 2] || '')) { out += ({ o: 'ё', a: 'я', u: 'ю', e: 'е' } as any)[n]; i++; continue; }
    if (APOS.test(c)) { out += ''; continue; }
    const map: Record<string, string> = { a: 'а', b: 'б', d: 'д', e: start ? 'э' : 'е', f: 'ф', g: 'г', h: 'х', i: 'и', j: 'ж', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п', q: 'к', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', x: 'х', y: 'й', z: 'з', c: 'с', w: 'в' };
    out += map[c] ?? c;
  }
  return out;
}

export type VoiceKind = 'uz' | 'ru' | 'other' | 'none';
export interface VoicePick { voice: SpeechSynthesisVoice | null; kind: VoiceKind; name: string }

export const speechSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

/** Eng mos ovoz: o‘zbekcha → ruscha → boshqa */
export function pickVoice(): VoicePick {
  if (!speechSupported()) return { voice: null, kind: 'none', name: '' };
  const vs = window.speechSynthesis.getVoices();
  const by = (re: RegExp) => vs.find((v) => re.test(v.lang)) || null;
  const uz = by(/^uz/i);
  if (uz) return { voice: uz, kind: 'uz', name: uz.name };
  const ru = by(/^ru/i);
  if (ru) return { voice: ru, kind: 'ru', name: ru.name };
  if (vs.length) return { voice: vs[0], kind: 'other', name: vs[0].name };
  return { voice: null, kind: 'other', name: '' };
}

/** Ovozlar ro‘yxati kech yuklanadi (Chrome): bir oz kutib olamiz */
export function voicesReady(timeout = 1500): Promise<void> {
  if (!speechSupported()) return Promise.resolve();
  if (window.speechSynthesis.getVoices().length) return Promise.resolve();
  return new Promise((res) => {
    const done = () => { window.speechSynthesis.removeEventListener?.('voiceschanged', done); res(); };
    window.speechSynthesis.addEventListener?.('voiceschanged', done);
    setTimeout(done, timeout);
  });
}

/** Qatorlarni ketma-ket o‘qish (uzun matn Chrome'da uzilib qolmasligi uchun har qator alohida) */
export async function speakLines(lines: string[], onEnd?: () => void): Promise<VoicePick> {
  if (!speechSupported()) { onEnd?.(); return { voice: null, kind: 'none', name: '' }; }
  await voicesReady();
  const pick = pickVoice();
  const ss = window.speechSynthesis;
  ss.cancel();
  const parts = lines.map(speakText).filter(Boolean);
  parts.forEach((p, i) => {
    const u = new SpeechSynthesisUtterance(pick.kind === 'ru' ? toCyrillic(p) : p);
    if (pick.voice) { u.voice = pick.voice; u.lang = pick.voice.lang; } else u.lang = 'uz-UZ';
    u.rate = pick.kind === 'uz' ? 1 : 0.92;
    if (i === parts.length - 1) { u.onend = () => onEnd?.(); u.onerror = () => onEnd?.(); }
    ss.speak(u);
  });
  if (!parts.length) onEnd?.();
  return pick;
}

export function stopSpeaking() { if (speechSupported()) window.speechSynthesis.cancel(); }
