import { KlimatologiRecord } from '../types';

export interface DriveArchive {
  records: KlimatologiRecord[];
  fileCount: number;
  warnings: string[];
  updatedAt: string;
}

export async function fetchDriveArchive(idToken: string, refresh = false): Promise<DriveArchive> {
  const res = await fetch(`/api/data-iklim${refresh ? '?refresh=1' : ''}`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body?.error || `Gagal memuat arsip Google Drive (HTTP ${res.status}).`);
  }
  return body as DriveArchive;
}

/** Gabungkan arsip Drive dengan data Firestore. Jika tanggal sama, Firestore yang dipakai. */
export function mergeRecords(
  firestore: KlimatologiRecord[],
  archive: KlimatologiRecord[]
): KlimatologiRecord[] {
  const map = new Map<string, KlimatologiRecord>();
  for (const r of archive) map.set(r.tanggal, r);
  for (const r of firestore) map.set(r.tanggal, r);
  return [...map.values()].sort((a, b) => b.tanggal.localeCompare(a.tanggal));
}
