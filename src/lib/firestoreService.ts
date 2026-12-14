import {
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  orderBy,
  query,
  limit,
  serverTimestamp,
  writeBatch,
  Timestamp,
  Unsubscribe,
} from 'firebase/firestore';
import {
  getFirebaseAuth,
  getFirebaseDb,
  handleFirestoreError,
  OperationType,
} from './firebaseClient';
import { KlimatologiRecord } from '../types';

export const ADMIN_EMAIL = 'stklimat.ppk@gmail.com';

export interface GuestUser {
  uid: string;
  email: string;
  nama: string;
  instansi: string;
  tujuan: string;
  status: 'pending' | 'verified' | 'rejected';
  createdAt: string;
  updatedAt?: string;
  verifiedAt?: string;
}

export interface EmailLog {
  id: string;
  to: string;
  subject: string;
  body: string;
  createdByUid?: string;
  sentAt: string;
}

export interface SessionResolution {
  status: 'admin' | 'verified' | 'pending' | 'rejected' | 'unregistered';
  isAdmin: boolean;
  uid: string;
  email: string;
  nama: string;
  instansi?: string;
}

function timestampToIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string') {
    return val;
  }
  return new Date().toISOString();
}

async function notifyEmailBestEffort(
  to: string,
  subject: string,
  body: string
): Promise<{ sent: boolean; error?: string }> {
  try {
    const token = await getFirebaseAuth().currentUser?.getIdToken();
    if (!token) {
      return { sent: false, error: 'Token login tidak ditemukan.' };
    }

    const res = await fetch('/api/notify-email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ to, subject, body }),
    });

    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.sent) {
      return { sent: false, error: data?.error || `HTTP ${res.status}` };
    }
    return { sent: true };
  } catch (err: any) {
    return { sent: false, error: err?.message || 'Gagal menghubungi server email.' };
  }
}

export async function signInWithGooglePopup(extraScopes: string[] = []): Promise<{
  user: FirebaseUser;
  accessToken: string | null;
}> {
  const auth = getFirebaseAuth();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  for (const scope of extraScopes) {
    provider.addScope(scope);
  }
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  return {
    user: result.user,
    accessToken: credential?.accessToken ?? null,
  };
}

export async function signOutFirebase(): Promise<void> {
  const auth = getFirebaseAuth();
  await signOut(auth);
}

export async function resolveAuthenticatedSession(fbUser: FirebaseUser): Promise<SessionResolution> {
  const email = (fbUser.email || '').trim().toLowerCase();
  if (email === ADMIN_EMAIL && fbUser.emailVerified) {
    return {
      status: 'admin',
      isAdmin: true,
      uid: fbUser.uid,
      email,
      nama: fbUser.displayName || 'Administrator Klimatologi',
    };
  }

  const db = getFirebaseDb();
  const path = `users/${fbUser.uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', fbUser.uid));
    if (!snap.exists()) {
      return {
        status: 'unregistered',
        isAdmin: false,
        uid: fbUser.uid,
        email,
        nama: fbUser.displayName || '',
      };
    }

    const data = snap.data();
    const userStatus = (data.status as GuestUser['status']) || 'pending';
    return {
      status: userStatus,
      isAdmin: false,
      uid: fbUser.uid,
      email: (data.email as string) || email,
      nama: (data.nama as string) || fbUser.displayName || 'Pengguna Tamu',
      instansi: (data.instansi as string) || undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function registerGuestInFirestore(params: {
  nama: string;
  instansi: string;
  tujuan?: string;
}): Promise<{ status: 'pending'; message: string }> {
  const auth = getFirebaseAuth();
  let currentUser = auth.currentUser;

  if (!currentUser) {
    const signInResult = await signInWithGooglePopup();
    currentUser = signInResult.user;
  }

  const uid = currentUser.uid;
  const email = (currentUser.email || '').trim().toLowerCase();
  if (!email) {
    throw new Error('Akun Google Anda tidak memiliki alamat email yang valid.');
  }

  if (email === ADMIN_EMAIL) {
    throw new Error('Email ini adalah email Admin dan tidak membutuhkan registrasi ulang.');
  }

  const db = getFirebaseDb();
  const userPath = `users/${uid}`;
  let existingSnap;
  try {
    existingSnap = await getDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (existingSnap.exists()) {
    const existingData = existingSnap.data();
    if (existingData.status === 'verified') {
      throw new Error('Akun Google Anda sudah terdaftar dan berstatus Aktif. Silakan langsung masuk.');
    }
    if (existingData.status === 'pending') {
      return {
        status: 'pending',
        message: `Registrasi Anda sedang menunggu verifikasi oleh Admin (${ADMIN_EMAIL}).`,
      };
    }
    throw new Error('Permohonan registrasi sebelumnya untuk akun Google ini ditolak oleh admin.');
  }

  const trimmedNama = params.nama.trim().slice(0, 120);
  const trimmedInstansi = params.instansi.trim().slice(0, 180);
  const trimmedTujuan = (params.tujuan?.trim() || 'Peninjauan data lapangan / Umum').slice(0, 500);

  try {
    await setDoc(doc(db, 'users', uid), {
      uid,
      email,
      nama: trimmedNama,
      instansi: trimmedInstansi,
      tujuan: trimmedTujuan,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, userPath);
  }

  const logId = `log_${Date.now()}_${uid.slice(0, 8)}`;
  const logPath = `emailLogs/${logId}`;
  const subject = `[DIREKTUR VERIFIKASI] Permohonan Registrasi Tamu Baru: ${trimmedNama}`.slice(0, 250);
  const body = `Halo Admin STASIUN KLIMATOLOGI,\n\nPengunjung atas nama ${trimmedNama} (${trimmedInstansi}) telah mendaftar dengan email: ${email}.\n\nTujuan Akses: ${trimmedTujuan}\n\nRegistrasi saat ini berstatus PENDING. Silakan lakukan verifikasi dan aktivasi akun tamu ini di panel Admin Keamanan agar ybs dapat masuk ke aplikasi.`;

  try {
    await setDoc(doc(db, 'emailLogs', logId), {
      id: logId,
      to: ADMIN_EMAIL,
      subject,
      body,
      createdByUid: uid,
      sentAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, logPath);
  }

  await notifyEmailBestEffort(ADMIN_EMAIL, subject, body);

  return {
    status: 'pending',
    message: `Registrasi berstatus pending tersimpan. Notifikasi verifikasi telah dikirimkan ke ${ADMIN_EMAIL}.`,
  };
}

function mapDocToKlimatologi(docId: string, data: Record<string, unknown>): KlimatologiRecord {
  return {
    id: (data.id as string) || docId,
    tanggal: (data.tanggal as string) || docId,
    lamaPenyinaran: (data.lamaPenyinaran as number | string | null) ?? '-',
    suhuMax: (data.suhuMax as number | string | null) ?? '-',
    suhuMin: (data.suhuMin as number | string | null) ?? '-',
    suhuRerata: (data.suhuRerata as number | string | null) ?? '-',
    kelembaban: (data.kelembaban as number | string | null) ?? '-',
    kecepatanAngin: (data.kecepatanAngin as number | string | null) ?? '-',
    curahHujan: (data.curahHujan as number | string | null) ?? '-',
    evaporasi: (data.evaporasi as number | string | null) ?? '-',
    hookAwal: data.hookAwal as number | string | undefined,
    hookAkhir: data.hookAkhir as number | string | undefined,
    anemometerAwal: data.anemometerAwal as number | string | undefined,
    anemometerAkhir: data.anemometerAkhir as number | string | undefined,
    bolaKering: data.bolaKering as number | string | undefined,
    bolaBasah: data.bolaBasah as number | string | undefined,
    bolaKeringPagi: data.bolaKeringPagi as number | string | undefined,
    bolaBasahPagi: data.bolaBasahPagi as number | string | undefined,
    bolaKeringSiang: data.bolaKeringSiang as number | string | undefined,
    bolaBasahSiang: data.bolaBasahSiang as number | string | undefined,
    bolaKeringSore: data.bolaKeringSore as number | string | undefined,
    bolaBasahSore: data.bolaBasahSore as number | string | undefined,
    kelembabanPagi: data.kelembabanPagi as number | string | undefined,
    kelembabanSiang: data.kelembabanSiang as number | string | undefined,
    kelembabanSore: data.kelembabanSore as number | string | undefined,
    catatan: (data.catatan as string) || '-',
  };
}

export function subscribeKlimatologiRecords(
  onData: (records: KlimatologiRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const auth = getFirebaseAuth();
  if (!auth.currentUser?.uid) {
    return () => {};
  }

  const db = getFirebaseDb();
  const path = 'klimatologi';
  const q = query(collection(db, path), orderBy('tanggal', 'desc'), limit(200));

  return onSnapshot(
    q,
    (snapshot) => {
      const records = snapshot.docs.map((d) =>
        mapDocToKlimatologi(d.id, d.data() as Record<string, unknown>)
      );
      onData(records);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrappedErr) {
        onError(wrappedErr instanceof Error ? wrappedErr : new Error(String(wrappedErr)));
      }
    }
  );
}

export async function fetchKlimatologiRecordsOnce(): Promise<KlimatologiRecord[]> {
  const auth = getFirebaseAuth();
  if (!auth.currentUser?.uid) return [];
  const db = getFirebaseDb();
  const path = 'klimatologi';
  try {
    const q = query(collection(db, path), orderBy('tanggal', 'desc'), limit(200));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) =>
      mapDocToKlimatologi(d.id, d.data() as Record<string, unknown>)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

function parseObservationField(val: unknown): number | string {
  if (val === undefined || val === null || val === '' || val === '-' || val === 'null' || val === 'undefined') {
    return '-';
  }
  const num = typeof val === 'number' ? val : parseFloat(String(val));
  return Number.isNaN(num) ? '-' : num;
}

function calcPsychrometerRH(tDry?: number, tWet?: number): number | undefined {
  if (tDry !== undefined && tWet !== undefined && tDry >= tWet && tDry > 0) {
    const eSw = 6.112 * Math.exp((17.67 * tWet) / (tWet + 243.5));
    const e = eSw - 0.668 * (1 + 0.00115 * tWet) * (tDry - tWet);
    const eSd = 6.112 * Math.exp((17.67 * tDry) / (tDry + 243.5));
    return Math.max(0, Math.min(100, Math.round((e / eSd) * 100)));
  }
  return undefined;
}

export async function saveKlimatologiRecordToFirestore(
  input: Partial<KlimatologiRecord> & { tanggal: string }
): Promise<KlimatologiRecord> {
  const auth = getFirebaseAuth();
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Autentikasi diperlukan untuk menyimpan data.');
  }

  const tanggal = input.tanggal.trim();
  const suhuMax = parseObservationField(input.suhuMax);
  const suhuMin = parseObservationField(input.suhuMin);
  let suhuRerata = parseObservationField(input.suhuRerata);
  if (suhuRerata === '-' && typeof suhuMax === 'number' && typeof suhuMin === 'number') {
    suhuRerata = parseFloat(((suhuMax + suhuMin) / 2).toFixed(1));
  }

  const curahHujan = parseObservationField(input.curahHujan);
  let evaporasi = parseObservationField(input.evaporasi);
  const hookAwal = input.hookAwal !== undefined ? parseObservationField(input.hookAwal) : undefined;
  const hookAkhir = input.hookAkhir !== undefined ? parseObservationField(input.hookAkhir) : undefined;
  if (typeof hookAwal === 'number' && typeof hookAkhir === 'number') {
    const chNum = typeof curahHujan === 'number' ? curahHujan : 0;
    evaporasi = parseFloat((hookAwal - hookAkhir + chNum).toFixed(2));
  }

  const anemometerAwal = input.anemometerAwal !== undefined ? parseObservationField(input.anemometerAwal) : undefined;
  const anemometerAkhir = input.anemometerAkhir !== undefined ? parseObservationField(input.anemometerAkhir) : undefined;
  let kecepatanAngin = parseObservationField(input.kecepatanAngin);
  if (typeof anemometerAwal === 'number' && typeof anemometerAkhir === 'number') {
    const diff = anemometerAkhir >= anemometerAwal ? anemometerAkhir - anemometerAwal : 0;
    kecepatanAngin = parseFloat((diff / 24).toFixed(2));
  }

  const bolaKering = input.bolaKering !== undefined ? parseObservationField(input.bolaKering) : undefined;
  const bolaBasah = input.bolaBasah !== undefined ? parseObservationField(input.bolaBasah) : undefined;
  const bolaKeringPagi = input.bolaKeringPagi !== undefined ? parseObservationField(input.bolaKeringPagi) : undefined;
  const bolaBasahPagi = input.bolaBasahPagi !== undefined ? parseObservationField(input.bolaBasahPagi) : undefined;
  const bolaKeringSiang = input.bolaKeringSiang !== undefined ? parseObservationField(input.bolaKeringSiang) : undefined;
  const bolaBasahSiang = input.bolaBasahSiang !== undefined ? parseObservationField(input.bolaBasahSiang) : undefined;
  const bolaKeringSore = input.bolaKeringSore !== undefined ? parseObservationField(input.bolaKeringSore) : undefined;
  const bolaBasahSore = input.bolaBasahSore !== undefined ? parseObservationField(input.bolaBasahSore) : undefined;

  let kelembabanPagi = input.kelembabanPagi !== undefined ? parseObservationField(input.kelembabanPagi) : undefined;
  let kelembabanSiang = input.kelembabanSiang !== undefined ? parseObservationField(input.kelembabanSiang) : undefined;
  let kelembabanSore = input.kelembabanSore !== undefined ? parseObservationField(input.kelembabanSore) : undefined;

  if (typeof bolaKeringPagi === 'number' && typeof bolaBasahPagi === 'number') {
    const rh = calcPsychrometerRH(bolaKeringPagi, bolaBasahPagi);
    if (rh !== undefined) kelembabanPagi = rh;
  }
  if (typeof bolaKeringSiang === 'number' && typeof bolaBasahSiang === 'number') {
    const rh = calcPsychrometerRH(bolaKeringSiang, bolaBasahSiang);
    if (rh !== undefined) kelembabanSiang = rh;
  }
  if (typeof bolaKeringSore === 'number' && typeof bolaBasahSore === 'number') {
    const rh = calcPsychrometerRH(bolaKeringSore, bolaBasahSore);
    if (rh !== undefined) kelembabanSore = rh;
  }

  let kelembaban = parseObservationField(input.kelembaban);
  if (
    (typeof kelembabanPagi === 'number' && kelembabanPagi > 0) ||
    (typeof kelembabanSiang === 'number' && kelembabanSiang > 0) ||
    (typeof kelembabanSore === 'number' && kelembabanSore > 0)
  ) {
    let denom = 0;
    let sum = 0;
    if (typeof kelembabanPagi === 'number' && kelembabanPagi > 0) { sum += kelembabanPagi; denom += 1; }
    if (typeof kelembabanSiang === 'number' && kelembabanSiang > 0) { sum += kelembabanSiang; denom += 1; }
    if (typeof kelembabanSore === 'number' && kelembabanSore > 0) { sum += kelembabanSore; denom += 1; }
    if (denom > 0) kelembaban = Math.round(sum / denom);
  } else if (typeof bolaKering === 'number' && typeof bolaBasah === 'number') {
    const legacyRh = calcPsychrometerRH(bolaKering, bolaBasah);
    if (legacyRh !== undefined) kelembaban = legacyRh;
  }

  const baseRecord: KlimatologiRecord = {
    id: tanggal,
    tanggal,
    lamaPenyinaran: parseObservationField(input.lamaPenyinaran),
    suhuMax,
    suhuMin,
    suhuRerata,
    kelembaban,
    kecepatanAngin,
    curahHujan,
    evaporasi,
    catatan: (input.catatan || '-').slice(0, 1000),
  };

  const optionalEntries: Array<[keyof KlimatologiRecord, number | string | undefined]> = [
    ['hookAwal', hookAwal],
    ['hookAkhir', hookAkhir],
    ['anemometerAwal', anemometerAwal],
    ['anemometerAkhir', anemometerAkhir],
    ['bolaKering', bolaKering],
    ['bolaBasah', bolaBasah],
    ['bolaKeringPagi', bolaKeringPagi],
    ['bolaBasahPagi', bolaBasahPagi],
    ['bolaKeringSiang', bolaKeringSiang],
    ['bolaBasahSiang', bolaBasahSiang],
    ['bolaKeringSore', bolaKeringSore],
    ['bolaBasahSore', bolaBasahSore],
    ['kelembabanPagi', kelembabanPagi],
    ['kelembabanSiang', kelembabanSiang],
    ['kelembabanSore', kelembabanSore],
  ];

  const payloadForFirestore: Record<string, unknown> = {
    ...baseRecord,
    updatedByUid: uid,
    updatedAt: serverTimestamp(),
  };

  for (const [k, v] of optionalEntries) {
    if (v !== undefined) {
      payloadForFirestore[k] = v;
      (baseRecord as unknown as Record<string, unknown>)[k] = v;
    }
  }

  const db = getFirebaseDb();
  const docPath = `klimatologi/${tanggal}`;
  const docRef = doc(db, 'klimatologi', tanggal);

  let existingSnap;
  try {
    existingSnap = await getDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }

  if (existingSnap.exists()) {
    payloadForFirestore.createdAt = existingSnap.data().createdAt;
    try {
      await setDoc(docRef, payloadForFirestore);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, docPath);
    }
  } else {
    payloadForFirestore.createdAt = serverTimestamp();
    try {
      await setDoc(docRef, payloadForFirestore);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, docPath);
    }
  }

  return baseRecord;
}

export async function deleteKlimatologiRecordFromFirestore(id: string): Promise<void> {
  const db = getFirebaseDb();
  const path = `klimatologi/${id}`;
  try {
    await deleteDoc(doc(db, 'klimatologi', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteAllKlimatologiRecordsFromFirestore(): Promise<void> {
  const db = getFirebaseDb();
  const path = 'klimatologi';
  try {
    const snapshot = await getDocs(query(collection(db, path), limit(200)));
    const batch = writeBatch(db);
    snapshot.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function seedSampleKlimatologiData(): Promise<number> {
  const auth = getFirebaseAuth();
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Hanya Admin terautentikasi yang dapat mengisi data contoh.');
  }

  const db = getFirebaseDb();
  const batch = writeBatch(db);
  const baseDate = new Date();
  baseDate.setDate(baseDate.getDate() - 10);
  const totalDays = 10;

  for (let i = 0; i < totalDays; i++) {
    const currentDate = new Date(baseDate);
    currentDate.setDate(baseDate.getDate() + i);
    const dateString = currentDate.toISOString().split('T')[0];

    const isRainy = i % 3 === 1;
    const curahHujan = isRainy ? parseFloat((8 + (i * 2.3)).toFixed(1)) : 0;
    const lamaPenyinaran = isRainy ? parseFloat((2.5 + (i % 2)).toFixed(1)) : parseFloat((6.2 + (i % 3) * 0.6).toFixed(1));
    const suhuMax = isRainy ? 30.2 : 33.1;
    const suhuMin = 22.8;
    const suhuRerata = parseFloat(((suhuMax + suhuMin) / 2).toFixed(1));
    const kelembaban = isRainy ? 89 : 77;
    const kecepatanAngin = 5.4;
    const hookAwal = 12.0;
    const simEvap = isRainy ? 2.6 : 4.3;
    const hookAkhir = parseFloat((hookAwal + curahHujan - simEvap).toFixed(1));
    const evaporasi = parseFloat((hookAwal - hookAkhir + curahHujan).toFixed(1));

    const ref = doc(db, 'klimatologi', dateString);
    batch.set(ref, {
      id: dateString,
      tanggal: dateString,
      lamaPenyinaran,
      suhuMax,
      suhuMin,
      suhuRerata,
      kelembaban,
      kecepatanAngin,
      curahHujan,
      evaporasi,
      hookAwal,
      hookAkhir,
      catatan: isRainy
        ? 'Hujan sedang, kegiatan sadap karet terganggu di beberapa blok.'
        : 'Cerah, penyadapan berjalan lancar.',
      updatedByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'system_state', 'seeding_klimatologi'), {
    seeded: true,
    updatedByUid: uid,
    initializedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'klimatologi');
  }

  return totalDays;
}

export async function fetchAllGuestsFromFirestore(): Promise<GuestUser[]> {
  const db = getFirebaseDb();
  const path = 'users';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(200));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => {
      const data = d.data();
      return {
        uid: (data.uid as string) || d.id,
        email: (data.email as string) || '',
        nama: (data.nama as string) || '',
        instansi: (data.instansi as string) || '',
        tujuan: (data.tujuan as string) || '',
        status: (data.status as GuestUser['status']) || 'pending',
        createdAt: timestampToIso(data.createdAt),
        updatedAt: data.updatedAt ? timestampToIso(data.updatedAt) : undefined,
        verifiedAt: data.verifiedAt ? timestampToIso(data.verifiedAt) : undefined,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllEmailLogsFromFirestore(): Promise<EmailLog[]> {
  const db = getFirebaseDb();
  const path = 'emailLogs';
  try {
    const q = query(collection(db, path), orderBy('sentAt', 'desc'), limit(100));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => {
      const data = d.data();
      return {
        id: (data.id as string) || d.id,
        to: (data.to as string) || '',
        subject: (data.subject as string) || '',
        body: (data.body as string) || '',
        createdByUid: data.createdByUid as string | undefined,
        sentAt: timestampToIso(data.sentAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function verifyGuestInFirestore(
  guestUid: string,
  guestEmail: string,
  guestName: string,
  status: 'verified' | 'rejected'
): Promise<GuestUser & { emailSent?: boolean; emailError?: string }> {
  const auth = getFirebaseAuth();
  const adminUid = auth.currentUser?.uid;
  if (!adminUid) {
    throw new Error('Autentikasi Admin diperlukan.');
  }

  const db = getFirebaseDb();
  const userPath = `users/${guestUid}`;
  const userRef = doc(db, 'users', guestUid);

  try {
    if (status === 'verified') {
      await updateDoc(userRef, {
        status: 'verified',
        verifiedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        status: 'rejected',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }

  const logId = `log_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const logPath = `emailLogs/${logId}`;
  const subject =
    status === 'verified'
      ? '[SIKLIMAT SEMBAWA] Permohonan Akses Data Klimatologi Anda Telah DISETUJUI'
      : '[SIKLIMAT SEMBAWA] Permohonan Akses Data Klimatologi Anda DITOLAK';
  const body =
    status === 'verified'
      ? `Halo ${guestName},\n\nKami menginfokan bahwa permohonan pendaftaran akses Anda untuk Sistem SiKlimat Sembawa telah DISETUJUI oleh Administrator.\n\nSekarang Anda dapat masuk menggunakan akun Google terdaftar Anda (${guestEmail}).\n\nSalam,\nStasiun Klimatologi Sembawa • Pusat Penelitian Karet`
      : `Halo ${guestName},\n\nMohon maaf, permohonan pendaftaran akses Anda untuk Sistem SiKlimat Sembawa (${guestEmail}) saat ini DITOLAK oleh Administrator.\n\nJika ingin mengajukan ulang, silakan hubungi ${ADMIN_EMAIL}.\n\nSalam,\nStasiun Klimatologi Sembawa • Pusat Penelitian Karet`;

  try {
    await setDoc(doc(db, 'emailLogs', logId), {
      id: logId,
      to: guestEmail,
      subject: subject.slice(0, 250),
      body: body.slice(0, 4000),
      createdByUid: adminUid,
      sentAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, logPath);
  }

  const emailResult = await notifyEmailBestEffort(guestEmail, subject, body);

  const updatedSnap = await getDoc(userRef);
  const updatedData = updatedSnap.data() || {};
  return {
    uid: guestUid,
    email: (updatedData.email as string) || guestEmail,
    nama: (updatedData.nama as string) || guestName,
    instansi: (updatedData.instansi as string) || '',
    tujuan: (updatedData.tujuan as string) || '',
    status,
    createdAt: timestampToIso(updatedData.createdAt),
    updatedAt: timestampToIso(updatedData.updatedAt),
    verifiedAt: updatedData.verifiedAt ? timestampToIso(updatedData.verifiedAt) : undefined,
    emailSent: emailResult.sent,
    emailError: emailResult.error,
  } as GuestUser & { emailSent?: boolean; emailError?: string };
}

export async function deleteGuestFromFirestore(guestUid: string): Promise<void> {
  const auth = getFirebaseAuth();
  if (!auth.currentUser?.uid) {
    throw new Error('Autentikasi Admin diperlukan.');
  }
  const db = getFirebaseDb();
  const path = `users/${guestUid}`;
  try {
    await deleteDoc(doc(db, 'users', guestUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteEmailLogFromFirestore(logId: string): Promise<void> {
  const auth = getFirebaseAuth();
  if (!auth.currentUser?.uid) {
    throw new Error('Autentikasi Admin diperlukan.');
  }
  const db = getFirebaseDb();
  const path = `emailLogs/${logId}`;
  try {
    await deleteDoc(doc(db, 'emailLogs', logId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteAllEmailLogsFromFirestore(): Promise<void> {
  const auth = getFirebaseAuth();
  if (!auth.currentUser?.uid) {
    throw new Error('Autentikasi Admin diperlukan.');
  }
  const db = getFirebaseDb();
  const path = 'emailLogs';
  try {
    const snapshot = await getDocs(query(collection(db, path), limit(200)));
    const batch = writeBatch(db);
    snapshot.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
