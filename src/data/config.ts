/* Firebase sozlamasi. Yig‘ishda (build) shu yerga yoziladi.
   Agar bo‘sh bo‘lsa, egasi ilova ichida "Sozlamalar → Server" dan qo‘yishi mumkin (shu qurilma uchun). */
export interface FbConfig { apiKey: string; authDomain: string; projectId: string; storageBucket?: string; messagingSenderId?: string; appId: string }

export const BUILD_FB_CONFIG: FbConfig | null = null;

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
