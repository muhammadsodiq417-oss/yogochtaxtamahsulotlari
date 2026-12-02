/* Firebase bilan ishlash — faqat server sozlangan bo‘lsa yuklanadi (alohida bo‘lak) */
import { initializeApp, deleteApp, type FirebaseApp } from 'firebase/app';
import {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, onAuthStateChanged, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, signOut, updatePassword, reauthenticateWithCredential, EmailAuthProvider, getAuth, type Auth, type User
} from 'firebase/auth';
import {
  initializeFirestore, memoryLocalCache, collection, doc, setDoc, getDoc, getDocs, deleteDoc, onSnapshot, query, where, orderBy, Timestamp,
  serverTimestamp, runTransaction, type Firestore, type Unsubscribe
} from 'firebase/firestore';
import type { FbConfig } from './config';

let app: FirebaseApp, auth: Auth, fs: Firestore;

export function init(cfg: FbConfig) {
  app = initializeApp(cfg);
  auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
  fs = initializeFirestore(app, { localCache: memoryLocalCache(), ignoreUndefinedProperties: true });
  return { auth, fs };
}

export const onUser = (cb: (u: User | null) => void) => onAuthStateChanged(auth, cb);
export const signIn = (email: string, pass: string) => signInWithEmailAndPassword(auth, email, pass);
export const signUp = (email: string, pass: string) => createUserWithEmailAndPassword(auth, email, pass);
export const logout = () => signOut(auth);
export const currentUser = () => auth.currentUser;

export async function changeOwnPassword(oldPass: string, newPass: string) {
  const u = auth.currentUser;
  if (!u || !u.email) throw new Error('auth/no-user');
  await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, oldPass));
  await updatePassword(u, newPass);
}

/** Boshqa foydalanuvchi uchun hisob ochish (egasining sessiyasi buzilmasligi uchun ikkinchi nusxada) */
export async function createAccount(cfg: FbConfig, email: string, pass: string): Promise<string> {
  const second = initializeApp(cfg, 'second-' + Date.now());
  try {
    const a = getAuth(second);
    const cred = await createUserWithEmailAndPassword(a, email, pass);
    const id = cred.user.uid;
    await signOut(a);
    return id;
  } finally { await deleteApp(second).catch(() => {}); }
}

export async function getOne(col: string, id: string): Promise<any | null> {
  const s = await getDoc(doc(fs, col, id));
  return s.exists() ? s.data() : null;
}

/** Egasi faqat bitta bo‘ladi: meta/owner ni tranzaksiya bilan egallaymiz */
export async function claimOwner(uid: string): Promise<boolean> {
  return runTransaction(fs, async (tx) => {
    const ref = doc(fs, 'meta', 'owner');
    const s = await tx.get(ref);
    if (s.exists()) return s.data().uid === uid;
    tx.set(ref, { uid, at: Date.now() });
    return true;
  });
}
export async function ownerExists(): Promise<boolean | null> {
  try { const s = await getDoc(doc(fs, 'meta', 'owner')); return s.exists(); } catch { return null; }
}

export async function pushDoc(col: string, data: any) {
  const clean = JSON.parse(JSON.stringify(data));
  await setDoc(doc(fs, col, data.id), { ...clean, sv: serverTimestamp() });
}

/** Serverdagi "field < before" bo‘lgan yozuvlar (sinov tozalash uchun) */
export async function oldIds(col: string, field: 'ct' | 'at', before: number): Promise<string[]> {
  const snap = await getDocs(query(collection(fs, col), where(field, '<', before)));
  return snap.docs.map((d) => d.id);
}
/** Serverdagi namuna yozuvlari (demo: true), "before" dan oldin kiritilganlari */
export async function demoIds(col: string, before: number): Promise<string[]> {
  const snap = await getDocs(query(collection(fs, col), where('demo', '==', true)));
  return snap.docs.filter((d) => ((d.data().ct ?? d.data().at) || 0) < before).map((d) => d.id);
}
/** Sinov yozuvlarini serverdan o‘chirish (faqat egasi, faqat tozalash vaqtidan oldingilari — server qoidasi tekshiradi) */
export async function deleteDocs(items: { col: string; id: string }[], onProgress?: (done: number) => void): Promise<{ ok: number; fail: number }> {
  let ok = 0, fail = 0, i = 0;
  const worker = async () => {
    while (i < items.length) {
      const it = items[i++];
      try { await deleteDoc(doc(fs, it.col, it.id)); ok++; } catch { fail++; }
      onProgress?.(ok + fail);
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, items.length) }, worker));
  return { ok, fail };
}

export function listen(col: string, sinceMs: number, onDocs: (docs: any[], maxSv: number) => void, onErr: (e: any) => void): Unsubscribe {
  const q = query(collection(fs, col), where('sv', '>', Timestamp.fromMillis(Math.max(0, sinceMs))), orderBy('sv'));
  return onSnapshot(q, { includeMetadataChanges: false }, (snap) => {
    const docs: any[] = [];
    let max = 0;
    for (const ch of snap.docChanges()) {
      if (ch.type === 'removed') continue;
      if (ch.doc.metadata.hasPendingWrites) continue;
      const d = ch.doc.data();
      const sv = d.sv && typeof d.sv.toMillis === 'function' ? d.sv.toMillis() : 0;
      if (sv > max) max = sv;
      delete d.sv;
      docs.push(d);
    }
    onDocs(docs, max);
  }, onErr);
}

export function errCode(e: any): string { return (e && (e.code || e.message)) || String(e); }
