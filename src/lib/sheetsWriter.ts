import { KlimatologiRecord } from '../types';
import { getFirebaseAuth } from './firebaseClient';

export interface SheetsWriteResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  sheet?: string;
  row?: number;
}

/** '-' atau kosong dikirim sebagai string kosong (sel dikosongkan di Sheets). */
function nilai(v: number | string | null | undefined): number | string {
  if (v === null || v === undefined || v === '-' || v === '') return '';
  return v;
}

/**
 * Menulis satu hari data ke Google Sheets "Data Iklim <tahun>" lewat /api/tulis-iklim.
 * Hanya admin yang diterima server. Tahun tanpa spreadsheet dilewati (skipped).
 * Melempar Error dengan pesan berbahasa Indonesia bila gagal.
 */
export async function tulisKeSheets(rec: KlimatologiRecord): Promise<SheetsWriteResult> {
  const user = getFirebaseAuth().currentUser;
  if (!user) throw new Error('Belum login.');
  const token = await user.getIdToken();

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25000);
  try {
    const res = await fetch('/api/tulis-iklim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        tanggal: rec.tanggal,
        penyinaran: nilai(rec.lamaPenyinaran),
        suhuMax: nilai(rec.suhuMax),
        suhuMin: nilai(rec.suhuMin),
        lembab: nilai(rec.kelembaban),
        angin: nilai(rec.kecepatanAngin),
        hujan: nilai(rec.curahHujan),
        evaporasi: nilai(rec.evaporasi),
      }),
      signal: ctrl.signal,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body?.ok === false) {
      throw new Error(body?.error || `HTTP ${res.status}`);
    }
    return body as SheetsWriteResult;
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') {
      throw new Error('Waktu tunggu habis.');
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
