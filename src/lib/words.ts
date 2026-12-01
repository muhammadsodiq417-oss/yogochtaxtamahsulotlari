/* Xom ashyo nomi: Sozlamalar → Mahsulot va stanok → "Xom ashyo nomi".
   Standart: "yog‘och". Egasi "g‘o‘la", "brus", "lafet" va hokazoga o‘zgartirishi mumkin.
   Qo‘shimchalar so‘zga to‘g‘ridan-to‘g‘ri qo‘shiladi: raw() + 'lar', raw() + 'ni'. */
import { signal } from '@preact/signals';

export const DEFAULT_RAW = 'yog‘och';
export const rawName = signal(DEFAULT_RAW);

export const cleanRawName = (s: string | undefined | null) => (s || '').trim().replace(/\s+/g, ' ').toLowerCase().slice(0, 24) || DEFAULT_RAW;
export const setRawName = (s: string | undefined | null) => { rawName.value = cleanRawName(s); };

/** "yog‘och" */
export const raw = () => rawName.value;
/** "Yog‘och" */
export const Raw = () => { const s = rawName.value; return s.charAt(0).toUpperCase() + s.slice(1); };
