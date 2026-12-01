/* Firebase sozlamasi. Yig‘ishda (build) shu yerga yoziladi.
   Agar bo‘sh bo‘lsa, egasi ilova ichida "Sozlamalar → Server" dan qo‘yishi mumkin (shu qurilma uchun). */
export interface FbConfig { apiKey: string; authDomain: string; projectId: string; storageBucket?: string; messagingSenderId?: string; appId: string }

/* Asosiy server: Firebase loyihasi "yogochsavdosi" (Firestore eur3).
   Bu qiymatlar maxfiy emas: brauzer ilovasi uchun ochiq identifikator, himoya firestore.rules da. */
const PROD_FB_CONFIG: FbConfig = {
  apiKey: 'AIzaSyBEzqZHislMfwDL0Bv-peY6Ou5Xtj83a48',
  authDomain: 'yogochsavdosi.firebaseapp.com',
  projectId: 'yogochsavdosi',
  storageBucket: 'yogochsavdosi.firebasestorage.app',
  messagingSenderId: '338619165713',
  appId: '1:338619165713:web:eda034b3f298afe4abd5b0',
};

/* Faqat asosiy yig‘ishda (npm run build) server ulanadi.
   npm run dev, unit testlar va VITE_LOCAL_ONLY=1 bilan yig‘ilgan sinov nusxasi lokal rejimda ishlaydi,
   shunda brauzer sinovi haqiqiy serverda hisob ochmaydi. */
export const BUILD_FB_CONFIG: FbConfig | null =
  import.meta.env.PROD && import.meta.env.VITE_LOCAL_ONLY !== '1' ? PROD_FB_CONFIG : null;

export const LOGIN_DOMAIN = 'yogoch-hisob.app';
const LS_KEY = 'yh-fb-config';

export function getFbConfig(): FbConfig | null {
  if (BUILD_FB_CONFIG) return BUILD_FB_CONFIG;
  try { const s = localStorage.getItem(LS_KEY); if (s) return JSON.parse(s); } catch { /* */ }
  return null;
}
export function setRuntimeConfig(c: FbConfig | null) {
  try { if (c) localStorage.setItem(LS_KEY, JSON.stringify(c)); else localStorage.removeItem(LS_KEY); } catch { /* */ }
}
/** Firebase konsolidan nusxa qilingan matndan sozlamani ajratib olish */
export function parseFbConfig(text: string): FbConfig | null {
  const pick = (k: string) => { const m = text.match(new RegExp('["\']?' + k + '["\']?\\s*:\\s*["\']([^"\']+)["\']')); return m ? m[1] : ''; };
  const c: FbConfig = { apiKey: pick('apiKey'), authDomain: pick('authDomain'), projectId: pick('projectId'), storageBucket: pick('storageBucket'), messagingSenderId: pick('messagingSenderId'), appId: pick('appId') };
  return c.apiKey && c.projectId && c.appId ? { ...c, authDomain: c.authDomain || c.projectId + '.firebaseapp.com' } : null;
}
export const loginToEmail = (login: string) => {
  const s = login.trim().toLowerCase().replace(/\s+/g, '');
  return s.includes('@') ? s : `${s}@${LOGIN_DOMAIN}`;
};
export const validLogin = (login: string) => /^[a-z0-9._-]{3,32}$/.test(login.trim().toLowerCase());
