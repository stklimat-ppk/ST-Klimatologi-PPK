import React, { useState, useEffect } from 'react';
import {
  Shield,
  Users,
  Mail,
  Check,
  X,
  AlertCircle,
  Clock,
  Calendar,
  Search,
  CheckCircle2,
  ShieldAlert,
  MessageSquareWarning,
  Cloud,
  RefreshCw,
  FileSpreadsheet,
  HardDrive,
  Save,
  ArrowUpRight,
  Trash2,
} from 'lucide-react';
import { getApps, initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, User } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  ADMIN_EMAIL,
  GuestUser,
  EmailLog,
  fetchAllGuestsFromFirestore,
  fetchAllEmailLogsFromFirestore,
  verifyGuestInFirestore,
  fetchKlimatologiRecordsOnce,
  deleteGuestFromFirestore,
  deleteEmailLogFromFirestore,
  deleteAllEmailLogsFromFirestore,
} from '../lib/firestoreService';

// Pakai instance sekunder agar popup Drive OAuth tidak mengganggu sesi login Admin utama
async function connectGoogleWorkspacePopup(scopes: string[]): Promise<{ user: User; accessToken: string }> {
  const appName = 'google-drive-sync';
  const app = getApps().find((a) => a.name === appName) || initializeApp(firebaseConfig, appName);
  const auth = getAuth(app);
  const provider = new GoogleAuthProvider();
  scopes.forEach((s) => provider.addScope(s));
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;
  if (!accessToken) {
    throw new Error('Gagal mendapatkan token akses dari Google OAuth.');
  }
  return { user: result.user, accessToken };
}

interface SyncLog {
  timestamp: string;
  type: 'sheets' | 'drive';
  status: 'success' | 'failed';
  detail: string;
  targetEmail: string;
  link?: string;
}

function extractReadableError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.error) {
      const detail = [
        parsed.operationType ? `op=${parsed.operationType}` : '',
        parsed.path ? `path=${parsed.path}` : '',
        parsed.authInfo?.email ? `email=${parsed.authInfo.email}` : '',
        parsed.authInfo?.emailVerified !== undefined
          ? `verified=${parsed.authInfo.emailVerified}`
          : '',
      ]
        .filter(Boolean)
        .join(', ');
      return detail ? `${parsed.error} (${detail})` : String(parsed.error);
    }
  } catch {
    // not JSON
  }
  return raw || fallback;
}

export default function KeamananStasiun() {
  const [guests, setGuests] = useState<GuestUser[]>([]);
  const [emailLogs, setEmailLogs] = useState<EmailLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [activeSubTab, setActiveSubTab] = useState<'guests' | 'email-logs' | 'google-sync'>('guests');
  const [successNotification, setSuccessNotification] = useState<string | null>(null);

  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [googleToken, setGoogleToken] = useState<string | null>(null);
  const [syncingSheets, setSyncingSheets] = useState(false);
  const [syncingDrive, setSyncingDrive] = useState(false);
  const [syncLogs, setSyncLogs] = useState<SyncLog[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'guest'; user: GuestUser }
    | { kind: 'email-log'; log: EmailLog }
    | { kind: 'all-email-logs' }
    | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  const loadKeamananData = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const [dataGuests, dataLogs] = await Promise.all([
        fetchAllGuestsFromFirestore(),
        fetchAllEmailLogsFromFirestore(),
      ]);

      setGuests(dataGuests);
      setEmailLogs(dataLogs);
      setError(null);
    } catch (err) {
      if (!silent) {
        console.error('Load keamanan error:', err);
        setError(extractReadableError(err, 'Gagal memuat pusat data administratif stasiun.'));
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadKeamananData(false);

    try {
      const stored = localStorage.getItem('sembawa_sync_logs');
      if (stored) {
        setSyncLogs(JSON.parse(stored));
      }
    } catch (e) {
      console.error(e);
    }
  }, []);

  const addSyncLog = (
    type: 'sheets' | 'drive',
    status: 'success' | 'failed',
    detail: string,
    targetEmail: string,
    link?: string
  ) => {
    const newLog: SyncLog = {
      timestamp: new Date().toISOString(),
      type,
      status,
      detail,
      targetEmail,
      link,
    };
    setSyncLogs((prev) => {
      const updated = [newLog, ...prev].slice(0, 50);
      try {
        localStorage.setItem('sembawa_sync_logs', JSON.stringify(updated));
      } catch (e) {
        console.error(e);
      }
      return updated;
    });
  };

  const handleConnectGoogle = async () => {
    try {
      setError(null);
      const { user, accessToken } = await connectGoogleWorkspacePopup([
        'https://www.googleapis.com/auth/drive.file',
        'https://www.googleapis.com/auth/spreadsheets',
      ]);

      setGoogleUser(user);
      setGoogleToken(accessToken);
      setSuccessNotification(`Sukses terhubung ke Google Workspace! Akun aktif: ${user.email}`);
    } catch (err: any) {
      console.error(err);
      if (err.code === 'auth/popup-closed-by-user' || err.message?.includes('popup-closed-by-user')) {
        setError('Jendela pop-up Google OAuth ditutup sebelum selesai.');
      } else {
        setError(err.message || 'Gagal menyambungkan akun Google.');
      }
    }
  };

  const handleDisconnectGoogle = () => {
    setGoogleUser(null);
    setGoogleToken(null);
    setSuccessNotification('Akun Google berhasil diputuskan dari sesi ini.');
  };

  const handleSheetsSync = async () => {
    if (!googleToken || !googleUser) return;
    setSyncingSheets(true);
    setError(null);
    try {
      const records = await fetchKlimatologiRecordsOnce();

      const searchUrl = `https://www.googleapis.com/drive/v3/files?q=name='Data-Klimatologi-Sembawa-Backup-Sheet' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false&fields=files(id)`;
      const searchRes = await fetch(searchUrl, {
        headers: { Authorization: `Bearer ${googleToken}` },
      });
      if (!searchRes.ok) {
        throw new Error(`Gagal mencari spreadsheet: ${searchRes.statusText}`);
      }
      const searchData = await searchRes.json();
      const existingFile = searchData.files && searchData.files[0];

      let spreadsheetId = '';
      if (existingFile) {
        spreadsheetId = existingFile.id;
      } else {
        const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${googleToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            properties: { title: 'Data-Klimatologi-Sembawa-Backup-Sheet' },
          }),
        });
        if (!createRes.ok) {
          throw new Error(`Gagal membuat spreadsheet baru: ${createRes.statusText}`);
        }
        const sheetData = await createRes.json();
        spreadsheetId = sheetData.spreadsheetId;
      }

      const headers = [
        'Tanggal', 'Lama Penyinaran (jam)', 'Suhu Maksimum (°C)', 'Suhu Minimum (°C)',
        'Suhu Rerata (°C)', 'Kelembaban Rerata (%)', 'Kecepatan Angin (km/jam)',
        'Curah Hujan (mm)', 'Evaporasi (mm)', 'Bola Kering Pagi (°C)', 'Bola Basah Pagi (°C)',
        'Bola Kering Siang (°C)', 'Bola Basah Siang (°C)', 'Bola Kering Sore (°C)', 'Bola Basah Sore (°C)',
        'Kelembaban Pagi (%)', 'Kelembaban Siang (%)', 'Kelembaban Sore (%)', 'Catatan',
      ];

      const sortedRecords = [...records].sort((a, b) => a.tanggal.localeCompare(b.tanggal));
      const rows = [
        headers,
        ...sortedRecords.map((r) => [
          r.tanggal || '',
          r.lamaPenyinaran ?? '',
          r.suhuMax ?? '',
          r.suhuMin ?? '',
          r.suhuRerata ?? '',
          r.kelembaban ?? '',
          r.kecepatanAngin ?? '',
          r.curahHujan ?? '',
          r.evaporasi ?? '',
          r.bolaKeringPagi ?? '',
          r.bolaBasahPagi ?? '',
          r.bolaKeringSiang ?? '',
          r.bolaBasahSiang ?? '',
          r.bolaKeringSore ?? '',
          r.bolaBasahSore ?? '',
          r.kelembabanPagi ?? '',
          r.kelembabanSiang ?? '',
          r.kelembabanSore ?? '',
          r.catatan || '',
        ]),
      ];

      await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/Sheet1!A1:Z5000:clear`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${googleToken}` },
        }
      );

      const updateRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/Sheet1!A1?valueInputOption=USER_ENTERED`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${googleToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            range: 'Sheet1!A1',
            majorDimension: 'ROWS',
            values: rows,
          }),
        }
      );

      if (!updateRes.ok) {
        throw new Error(`Gagal menulis sel spreadsheet: ${updateRes.statusText}`);
      }

      const fileLink = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
      addSyncLog(
        'sheets',
        'success',
        `Berhasil menyinkronkan ${records.length} baris observasi ke Google Sheets`,
        googleUser.email || 'Unknown Admin',
        fileLink
      );
      setSuccessNotification(`Sinkronisasi Sheets sukses! ${records.length} baris telah tersimpan.`);
    } catch (err: any) {
      console.error(err);
      addSyncLog('sheets', 'failed', err.message || 'Gagal sinkronisasi Sheets', googleUser.email || 'Unknown Admin');
      setError(`Kesalahan sinkronisasi Sheets: ${err.message}`);
    } finally {
      setSyncingSheets(false);
    }
  };

  const handleDriveSync = async () => {
    if (!googleToken || !googleUser) return;
    setSyncingDrive(true);
    setError(null);
    try {
      const records = await fetchKlimatologiRecordsOnce();
      const contentStr = JSON.stringify(records, null, 2);

      const searchUrl = `https://www.googleapis.com/drive/v3/files?q=name='data-klimatologi-sembawa-backup.json' and trashed=false&fields=files(id)`;
      const searchRes = await fetch(searchUrl, {
        headers: { Authorization: `Bearer ${googleToken}` },
      });
      if (!searchRes.ok) {
        throw new Error(`Gagal mencari arsip drive: ${searchRes.statusText}`);
      }
      const searchData = await searchRes.json();
      const existingFile = searchData.files && searchData.files[0];

      let fileId = '';
      if (existingFile) {
        fileId = existingFile.id;
      } else {
        const createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${googleToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            name: 'data-klimatologi-sembawa-backup.json',
            mimeType: 'application/json',
          }),
        });
        if (!createRes.ok) {
          throw new Error(`Gagal membuat metadata file backup: ${createRes.statusText}`);
        }
        const fileData = await createRes.json();
        fileId = fileData.id;
      }

      const updateRes = await fetch(
        `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${googleToken}`,
            'Content-Type': 'application/json',
          },
          body: contentStr,
        }
      );
      if (!updateRes.ok) {
        throw new Error(`Gagal mengunggah isi file backup JSON: ${updateRes.statusText}`);
      }

      addSyncLog(
        'drive',
        'success',
        `Mencadangkan arsip lengkap database klimatologi (${records.length} records) format JSON ke Google Drive`,
        googleUser.email || 'Unknown Admin'
      );
      setSuccessNotification('Database arsip JSON berhasil disimpan dan diunggah ke Google Drive Anda!');
    } catch (err: any) {
      console.error(err);
      addSyncLog('drive', 'failed', err.message || 'Gagal mencadangkan arsip JSON', googleUser.email || 'Unknown Admin');
      setError(`Kesalahan sinkronisasi Drive JSON: ${err.message}`);
    } finally {
      setSyncingDrive(false);
    }
  };

  const handleVerify = async (user: GuestUser, status: 'verified' | 'rejected') => {
    try {
      setSuccessNotification(null);
      setError(null);
      const updatedUser = (await verifyGuestInFirestore(
        user.uid,
        user.email,
        user.nama,
        status
      )) as GuestUser & { emailSent?: boolean; emailError?: string };

      setGuests((prev) => prev.map((g) => (g.uid === user.uid ? updatedUser : g)));

      if (status === 'verified') {
        if (updatedUser.emailSent) {
          setSuccessNotification(
            `Sukses menyetujui akun tamu! Email pemberitahuan ACC telah dikirim langsung ke ${user.email}.`
          );
        } else {
          setSuccessNotification(
            `Akun tamu disetujui, namun email gagal dikirim (${updatedUser.emailError || 'cek SMTP Vercel'}).`
          );
        }
      } else {
        if (updatedUser.emailSent) {
          setSuccessNotification(
            `Permohonan ${user.email} ditolak & email pemberitahuan telah dikirim.`
          );
        } else {
          setSuccessNotification(`Tamu dengan alamat email ${user.email} berhasil ditolak.`);
        }
      }

      const logs = await fetchAllEmailLogsFromFirestore();
      setEmailLogs(logs);
    } catch (err) {
      setError(extractReadableError(err, 'Gagal mengubah status verifikasi tamu.'));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setError(null);
    setSuccessNotification(null);
    try {
      if (deleteTarget.kind === 'guest') {
        await deleteGuestFromFirestore(deleteTarget.user.uid);
        setGuests((prev) => prev.filter((g) => g.uid !== deleteTarget.user.uid));
        setSuccessNotification(
          `Data tamu ${deleteTarget.user.nama} (${deleteTarget.user.email}) berhasil dihapus permanen.`
        );
      } else if (deleteTarget.kind === 'email-log') {
        await deleteEmailLogFromFirestore(deleteTarget.log.id);
        setEmailLogs((prev) => prev.filter((l) => l.id !== deleteTarget.log.id));
        setSuccessNotification('Log notifikasi email berhasil dihapus.');
      } else if (deleteTarget.kind === 'all-email-logs') {
        await deleteAllEmailLogsFromFirestore();
        setEmailLogs([]);
        setSuccessNotification('Seluruh log notifikasi email berhasil dihapus.');
      }
      setDeleteTarget(null);
    } catch (err) {
      setError(extractReadableError(err, 'Gagal menghapus data dari Firestore.'));
    } finally {
      setDeleting(false);
    }
  };

  const filteredGuests = guests.filter((g) => {
    const query = searchQuery.toLowerCase();
    const matchesSearch =
      g.nama.toLowerCase().includes(query) ||
      g.email.toLowerCase().includes(query) ||
      g.instansi.toLowerCase().includes(query);

    if (filterStatus === 'all') return matchesSearch;
    return matchesSearch && g.status === filterStatus;
  });

  const formatDate = (isoStr: string) => {
    try {
      const date = new Date(isoStr);
      return (
        date.toLocaleDateString('id-ID', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }) + ' WIB'
      );
    } catch {
      return isoStr;
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="rounded-2xl border border-emerald-100 dark:border-slate-800 bg-linear-to-br from-emerald-50 to-teal-50 dark:from-slate-900/40 dark:to-teal-950/10 p-5 md:p-6 shadow-xs leading-normal">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-600 to-teal-800 text-white shadow-md">
              <Shield className="h-6 w-6 stroke-[1.8]" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold tracking-tight text-slate-800 dark:text-slate-100 sm:text-xl">
                Administrasi Keamanan &amp; Verifikasi Tamu
              </h2>
              <p className="font-sans text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Verifikasi akses email pengunjung stasiun di bawah pengawasan langsung{' '}
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">{ADMIN_EMAIL}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => loadKeamananData(false)}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 transition hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer active:scale-95 shadow-xs"
          >
            Refresh Data
          </button>
        </div>
      </div>

      {/* Sub Tabs */}
      <div className="flex flex-wrap border-b border-slate-200 dark:border-slate-800/80 gap-1">
        <button
          onClick={() => setActiveSubTab('guests')}
          className={`px-4 py-2.5 font-display text-sm font-semibold border-b-2 transition duration-200 cursor-pointer ${
            activeSubTab === 'guests'
              ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400 font-bold'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <Users className="h-4.5 w-4.5" />
            <span>Permohonan Akses Tamu</span>
            {guests.filter((g) => g.status === 'pending').length > 0 && (
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-rose-500 text-[10px] font-bold text-white leading-none">
                {guests.filter((g) => g.status === 'pending').length}
              </span>
            )}
          </div>
        </button>

        <button
          onClick={() => setActiveSubTab('google-sync')}
          className={`px-4 py-2.5 font-display text-sm font-semibold border-b-2 transition duration-200 cursor-pointer ${
            activeSubTab === 'google-sync'
              ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400 font-bold'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <Cloud className="h-4.5 w-4.5 text-blue-500 animate-pulse" />
            <span>Google Drive &amp; Sheets Sync</span>
          </div>
        </button>

        <button
          onClick={() => setActiveSubTab('email-logs')}
          className={`px-4 py-2.5 font-display text-sm font-semibold border-b-2 transition duration-200 cursor-pointer ${
            activeSubTab === 'email-logs'
              ? 'border-emerald-600 text-emerald-600 dark:text-emerald-400 font-bold'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <Mail className="h-4.5 w-4.5" />
            <span>Log Notifikasi Email Gateway</span>
            <span className="rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-[10px] px-1.5 py-0.5">
              {emailLogs.length} Terkirim
            </span>
          </div>
        </button>
      </div>

      {successNotification && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 dark:bg-emerald-950/20 dark:border-emerald-900/30 p-3.5 flex items-center justify-between text-xs text-emerald-800 dark:text-emerald-400 font-medium">
          <div className="flex items-center gap-2 leading-relaxed">
            <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>{successNotification}</span>
          </div>
          <button
            onClick={() => setSuccessNotification(null)}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer font-bold font-mono px-1.5"
          >
            ✕
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50/50 dark:bg-rose-950/20 p-4 text-xs text-rose-800 dark:text-rose-400 font-medium">
          <div className="flex items-start gap-2 leading-relaxed">
            <AlertCircle className="h-4.5 w-4.5 shrink-0 text-rose-500 mt-0.5" />
            <div className="flex-1">
              <span className="font-bold">Galat Operasional:</span> {error}
            </div>
            <button
              onClick={() => setError(null)}
              className="text-slate-400 hover:text-slate-600 cursor-pointer font-mono font-bold px-1.5"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex h-48 w-full flex-col items-center justify-center gap-2">
          <RefreshCw className="animate-spin h-7 w-7 text-emerald-600" />
          <p className="text-xs font-semibold text-slate-500">Membuka log keamanan Sembawa...</p>
        </div>
      ) : activeSubTab === 'guests' ? (
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                <Search className="h-4.5 w-4.5" />
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari pengunjung berdasarkan Nama, Email, atau Instansi..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-4 text-xs font-medium focus:border-emerald-500 focus:outline-hidden"
              />
            </div>

            <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-1">
              {[
                { id: 'all', title: 'Semua Tamu' },
                { id: 'pending', title: 'Menunggu Verifikasi (Pending)' },
                { id: 'verified', title: 'Aktif (Disetujui)' },
                { id: 'rejected', title: 'Ditolak' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setFilterStatus(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                    filterStatus === tab.id
                      ? 'bg-slate-900 dark:bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
                  }`}
                >
                  {tab.title}
                </button>
              ))}
            </div>
          </div>

          {filteredGuests.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 p-12 text-center text-slate-500">
              <ShieldAlert className="h-10 w-10 mx-auto text-slate-400 mb-2.5" />
              <p className="text-sm font-bold">Tidak Ada Data Tamu</p>
              <p className="text-xs text-slate-400 mt-1">
                Tidak ditemukan tamu yang cocok dengan filter atau kata kunci terpilih.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {filteredGuests.map((user) => (
                <div
                  key={user.uid}
                  className={`relative flex flex-col justify-between rounded-2xl border bg-white dark:bg-slate-900 p-5 shadow-xs transition hover:shadow-md ${
                    user.status === 'pending'
                      ? 'border-amber-200 dark:border-amber-900/30 ring-1 ring-amber-500/10'
                      : user.status === 'verified'
                      ? 'border-emerald-100 dark:border-emerald-900/20'
                      : 'border-rose-100 dark:border-rose-900/20'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2.5">
                      <div>
                        <h4 className="font-display text-sm font-bold text-slate-800 dark:text-white leading-tight">
                          {user.nama}
                        </h4>
                        <p className="text-xs text-slate-500 font-mono mt-0.5 truncate max-w-64">
                          {user.email}
                        </p>
                      </div>

                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          user.status === 'pending'
                            ? 'bg-amber-50 dark:bg-amber-950/20 text-amber-700 dark:text-amber-400 ring-1 ring-amber-600/10'
                            : user.status === 'verified'
                            ? 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400 ring-1 ring-emerald-600/10'
                            : 'bg-rose-50 dark:bg-rose-950/20 text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {user.status === 'pending'
                          ? 'MENUNGGU ACC'
                          : user.status === 'verified'
                          ? 'AKTIF'
                          : 'DITOLAK'}
                      </span>
                    </div>

                    <div className="space-y-1.5 border-t border-slate-100 dark:border-slate-800 pt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      <div>
                        <span className="font-bold text-[10px] text-slate-400 block uppercase tracking-wider">
                          Instansi / Lembaga
                        </span>
                        <span className="font-medium text-slate-800 dark:text-slate-100">{user.instansi}</span>
                      </div>
                      <div>
                        <span className="font-bold text-[10px] text-slate-400 block uppercase tracking-wider">
                          Tujuan Akses Data
                        </span>
                        <span className="text-slate-500 dark:text-slate-400 italic font-mono">
                          &quot;{user.tujuan}&quot;
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 text-[10px] text-slate-400 pt-1.5">
                      <Calendar className="h-3.5 w-3.5" />
                      <span>Masuk Daftar: {formatDate(user.createdAt)}</span>
                    </div>
                  </div>

                  <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 dark:border-slate-800 pt-4">
                    {user.status === 'pending' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleVerify(user, 'verified')}
                          className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold py-2 px-3 transition active:scale-95 cursor-pointer shadow-xs"
                        >
                          <Check className="h-4 w-4" />
                          <span>Setujui (ACC Akun)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleVerify(user, 'rejected')}
                          className="flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-rose-50 dark:hover:bg-rose-950/20 hover:text-rose-600 text-xs font-semibold py-2 px-3 transition active:scale-95 cursor-pointer"
                        >
                          <X className="h-4 w-4" />
                          <span>Tolak</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ kind: 'guest', user })}
                          title="Hapus Data Tamu"
                          aria-label={`Hapus ${user.nama}`}
                          className="flex items-center justify-center gap-1 rounded-xl border border-rose-200 dark:border-rose-900/40 bg-rose-50/70 dark:bg-rose-950/20 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/40 text-xs font-semibold py-2 px-3 transition active:scale-95 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                          <span>Hapus</span>
                        </button>
                      </>
                    ) : (
                      <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 font-medium">
                        <span>
                          {user.status === 'verified' && user.verifiedAt ? (
                            <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1 font-semibold">
                              <CheckCircle2 className="h-4 w-4" />
                              Disetujui {formatDate(user.verifiedAt)}
                            </span>
                          ) : (
                            <span className="text-rose-600 flex items-center gap-1 font-semibold">
                              <X className="h-4 w-4 text-rose-500" />
                              Ditolak oleh Admin
                            </span>
                          )}
                        </span>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              handleVerify(user, user.status === 'verified' ? 'rejected' : 'verified')
                            }
                            className="rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-[10px] font-bold text-slate-500 hover:bg-slate-50 hover:text-slate-800 dark:hover:bg-slate-800 transition cursor-pointer"
                          >
                            Ubah Keputusan
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget({ kind: 'guest', user })}
                            title="Hapus Data Tamu"
                            aria-label={`Hapus ${user.nama}`}
                            className="flex items-center gap-1 rounded-lg border border-rose-200 dark:border-rose-900/40 bg-rose-50/70 dark:bg-rose-950/20 px-2.5 py-1.5 text-[10px] font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/40 transition cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Hapus</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : activeSubTab === 'google-sync' ? (
        <div className="space-y-6 leading-relaxed font-sans text-xs">
          <div className="rounded-2xl border border-blue-100 bg-blue-50/20 dark:bg-blue-950/10 dark:border-slate-800 p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="rounded-full bg-blue-100 dark:bg-blue-900/30 px-3 py-1 text-[10px] uppercase font-bold text-blue-600 dark:text-blue-400">
                Pusat Integrasi Awan Sembawa
              </span>
              <h3 className="text-sm font-bold text-slate-800 dark:text-white pt-1">
                Konektivitas Google Drive &amp; Spreadsheet
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Hubungkan akun Google Workspace untuk pencadangan ke Google Drive &amp; Sheets (dikelola Admin{' '}
                <strong className="font-semibold text-emerald-600">{ADMIN_EMAIL}</strong>).
              </p>
            </div>

            {googleToken ? (
              <div className="flex flex-col items-end gap-1.5 shrink-0">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 dark:bg-emerald-950/30 px-3.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                  Koneksi Aktif
                </span>
                <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                  {googleUser?.email}
                </span>
                <button
                  onClick={handleDisconnectGoogle}
                  className="mt-1 text-[10px] text-rose-500 hover:underline font-bold cursor-pointer"
                >
                  Putuskan Sambungan
                </button>
              </div>
            ) : (
              <button
                onClick={handleConnectGoogle}
                className="flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold py-2.5 px-4 cursor-pointer text-xs transition active:scale-95 shadow-md shrink-0"
              >
                <Cloud className="h-4 w-4" />
                <span>Hubungkan Google Drive</span>
              </button>
            )}
          </div>

          {googleToken ? (
            <div className="grid gap-6 md:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600">
                    <FileSpreadsheet className="h-5.5 w-5.5" />
                  </div>
                  <div>
                    <h4 className="font-display font-bold text-slate-800 dark:text-white text-sm">
                      Cadangkan Ke Google Sheets
                    </h4>
                    <p className="text-slate-500 dark:text-slate-400 text-xs mt-1 leading-normal">
                      Menulis seluruh data observasi harian ke Google Sheets bernama{' '}
                      <strong className="text-slate-700 dark:text-slate-300">
                        &quot;Data-Klimatologi-Sembawa-Backup-Sheet&quot;
                      </strong>
                      .
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-[10px] text-slate-400 font-medium">Auto-overwrite Sheet1</span>
                  <button
                    onClick={handleSheetsSync}
                    disabled={syncingSheets}
                    className="flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold py-2 px-3 text-xs transition cursor-pointer active:scale-95"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${syncingSheets ? 'animate-spin' : ''}`} />
                    <span>{syncingSheets ? 'Sinkronisasi...' : 'Mulai Cadangkan'}</span>
                  </button>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-950/20 text-blue-500">
                    <HardDrive className="h-5.5 w-5.5" />
                  </div>
                  <div>
                    <h4 className="font-display font-bold text-slate-800 dark:text-white text-sm">
                      Arsip Database JSON di Drive
                    </h4>
                    <p className="text-slate-500 dark:text-slate-400 text-xs mt-1 leading-normal">
                      Mengunggah cadangan file{' '}
                      <strong className="text-slate-700 dark:text-slate-300">
                        &quot;data-klimatologi-sembawa-backup.json&quot;
                      </strong>{' '}
                      ke Google Drive Anda.
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-[10px] text-slate-400 font-medium">Cadangan JSON penuh</span>
                  <button
                    onClick={handleDriveSync}
                    disabled={syncingDrive}
                    className="flex items-center gap-1.5 rounded-xl bg-slate-800 dark:bg-slate-700 hover:bg-slate-900 text-white font-bold py-2 px-3 text-xs transition cursor-pointer active:scale-95 disabled:opacity-50"
                  >
                    {syncingDrive ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    <span>{syncingDrive ? 'Menyimpan...' : 'Unggah Arsip JSON'}</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 p-12 text-center text-slate-500 space-y-3">
              <Cloud className="h-10 w-10 mx-auto text-slate-400 animate-pulse" />
              <div>
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  Koneksi Awan Belum Aktif
                </p>
                <p className="text-xs text-slate-400 mt-1 max-w-lg mx-auto leading-relaxed">
                  Hubungkan akun Google Drive Anda di atas untuk mencadangkan data ke Google Sheets &amp; Drive.
                </p>
              </div>
              <button
                onClick={handleConnectGoogle}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer shadow-xs"
              >
                <span>Hubungkan Sekarang</span>
              </button>
            </div>
          )}

          <div className="space-y-3">
            <h4 className="font-display font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5 border-b border-slate-100 dark:border-slate-800 pb-2">
              <Clock className="h-4.5 w-4.5 text-slate-400" />
              Log Histori Sinkronisasi Sesi Ini
            </h4>

            {syncLogs.length === 0 ? (
              <p className="text-xs text-slate-400 italic">Belum ada rekaman log backup.</p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {syncLogs.map((log, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="flex items-start gap-2.5">
                      <span
                        className={`rounded-full p-1.5 mt-0.5 ${
                          log.status === 'success'
                            ? 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600'
                            : 'bg-rose-50 dark:bg-rose-950/20 text-rose-500'
                        }`}
                      >
                        {log.type === 'sheets' ? (
                          <FileSpreadsheet className="h-3.5 w-3.5" />
                        ) : (
                          <HardDrive className="h-3.5 w-3.5" />
                        )}
                      </span>
                      <div className="space-y-0.5">
                        <p className="text-slate-800 dark:text-slate-200 font-semibold text-xs leading-normal">
                          {log.detail}
                        </p>
                        <p className="text-[10px] text-slate-400 font-mono">
                          Operator: {log.targetEmail} • {formatDate(log.timestamp)}
                        </p>
                      </div>
                    </div>
                    {log.link && (
                      <a
                        href={log.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        referrerPolicy="no-referrer"
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 hover:bg-slate-50 transition shrink-0 flex items-center gap-1"
                      >
                        <span>Buka Berkas</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4 leading-relaxed font-sans text-xs">
          <div className="rounded-xl border border-amber-200/60 bg-amber-50/50 dark:bg-amber-950/10 dark:border-amber-900/20 p-4 font-medium text-amber-800 dark:text-amber-400 leading-normal flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <MessageSquareWarning className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5 animate-pulse" />
              <div>
                <strong>Kotak Masuk Log Verifikasi:</strong> Mencatat seluruh aktivitas notifikasi registrasi tamu baru (ke Admin{' '}
                <strong>{ADMIN_EMAIL}</strong>) dan keputusan persetujuan/penolakan akun tamu di Firestore.
              </div>
            </div>
            {emailLogs.length > 0 && (
              <button
                type="button"
                onClick={() => setDeleteTarget({ kind: 'all-email-logs' })}
                className="flex items-center gap-1.5 self-end sm:self-center shrink-0 rounded-xl border border-rose-200 dark:border-rose-900/40 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer active:scale-95"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Hapus Semua Log</span>
              </button>
            )}
          </div>

          <div className="space-y-3">
            {emailLogs.map((log) => (
              <div
                key={log.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-900 text-slate-100 p-5 shadow-sm font-mono overflow-hidden transition"
              >
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b border-slate-800 pb-3 gap-2 text-[11px] text-slate-400">
                  <div className="space-y-1">
                    <div>
                      <strong className="text-emerald-400">KEPADA:</strong>{' '}
                      <span className="text-slate-100">{log.to}</span>
                    </div>
                    <div>
                      <strong className="text-blue-400">SUBJEK:</strong>{' '}
                      <span className="text-slate-100 font-semibold">{log.subject}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 font-sans text-[10px]">
                    <Clock className="h-3.5 w-3.5 text-slate-500" />
                    <span>{formatDate(log.sentAt)}</span>
                  </div>
                </div>

                <div className="py-4 text-xs whitespace-pre-wrap leading-relaxed text-slate-300 border-b border-slate-800">
                  {log.body}
                </div>

                <div className="pt-3 flex justify-between items-center gap-2 text-[10px] text-slate-500 font-sans">
                  <span>
                    Status Log Firestore: <strong className="text-emerald-500">TERCATAT</strong>
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="hidden sm:inline">ID: {log.id}</span>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget({ kind: 'email-log', log })}
                      title="Hapus Log Email"
                      className="flex items-center gap-1 rounded-lg border border-rose-900/50 bg-rose-950/30 px-2.5 py-1 text-[10px] font-bold text-rose-400 hover:bg-rose-950/60 transition cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Hapus</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {deleteTarget && (
        <div
          id="keamanan-delete-confirm-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 pb-safe-bottom backdrop-blur-xs animate-in fade-in duration-200"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 p-6 shadow-2xl border border-slate-100 dark:border-slate-800 animate-in zoom-in-95 duration-150 text-slate-800 dark:text-slate-100">
            <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400 mb-4">
              <div className="rounded-full bg-rose-50 dark:bg-rose-950/30 p-2.5 border border-rose-100 dark:border-rose-900/40 animate-pulse">
                <Trash2 className="h-5 w-5" />
              </div>
              <h4 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                {deleteTarget.kind === 'guest'
                  ? 'Konfirmasi Hapus Data Tamu'
                  : deleteTarget.kind === 'email-log'
                  ? 'Konfirmasi Hapus Log Email'
                  : 'Hapus Seluruh Log Email'}
              </h4>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed mb-6">
              {deleteTarget.kind === 'guest' ? (
                <>
                  Apakah Anda yakin ingin menghapus data tamu{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {deleteTarget.user.nama}
                  </strong>{' '}
                  ({deleteTarget.user.email})? Tindakan ini bersifat permanen di database.
                </>
              ) : deleteTarget.kind === 'email-log' ? (
                <>
                  Apakah Anda yakin ingin menghapus log email ke{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {deleteTarget.log.to}
                  </strong>
                  ? Tindakan ini bersifat permanen.
                </>
              ) : (
                <>
                  Apakah Anda yakin ingin menghapus <strong className="text-rose-600">SEMUA</strong>{' '}
                  log notifikasi email dari database? Tindakan ini tidak dapat dipulihkan.
                </>
              )}
            </p>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="flex-1 rounded-xl bg-slate-100 dark:bg-slate-800 py-2.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="flex-1 rounded-xl bg-rose-600 hover:bg-rose-700 py-2.5 text-xs font-bold text-white transition shadow-md cursor-pointer disabled:opacity-50"
              >
                {deleting ? 'Menghapus...' : 'Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
