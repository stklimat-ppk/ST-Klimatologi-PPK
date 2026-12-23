import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import Header from './components/Header';
import Sidebar from './components/Sidebar';
import FormInputData from './components/FormInputData';
import Beranda from './components/Beranda';
import Grafik from './components/Grafik';
import Asisten from './components/Asisten';
import UnduhData from './components/UnduhData';
import Pengaturan from './components/Pengaturan';
import KeamananStasiun from './components/KeamananStasiun';
import LoginPage from './components/LoginPage';
import TrakteerButton from './components/TrakteerButton';
import MobileFullscreenButton from './components/MobileFullscreenButton';
import { KlimatologiRecord, ActiveTab } from './types';
import { getFirebaseAuth } from './lib/firebaseClient';
import { fetchDriveArchive, mergeRecords } from './lib/driveArchive';
import {
  resolveAuthenticatedSession,
  subscribeKlimatologiRecords,
  fetchKlimatologiRecordsOnce,
  deleteKlimatologiRecordFromFirestore,
  deleteAllKlimatologiRecordsFromFirestore,
  signOutFirebase,
} from './lib/firestoreService';
import { Leaf, RefreshCw, AlertCircle } from 'lucide-react';

function extractReadableError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.error) {
      return String(parsed.error);
    }
  } catch {
    // not JSON
  }
  return raw || fallback;
}

export default function App() {
  const [records, setRecords] = useState<KlimatologiRecord[]>([]);
  const [archiveRecords, setArchiveRecords] = useState<KlimatologiRecord[]>([]);
  const [archiveStatus, setArchiveStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const allRecords = useMemo(() => mergeRecords(records, archiveRecords), [records, archiveRecords]);
  // Beranda: baris Sheets/Drive yang kosong atau bertanggal ke depan tidak ditampilkan,
  // agar "Kondisi Terbaru" tidak mengambil baris templat yang belum diisi.
  const berandaRecords = useMemo(() => {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const fields = ['lamaPenyinaran', 'suhuMax', 'suhuMin', 'suhuRerata', 'kelembaban', 'kecepatanAngin', 'curahHujan', 'evaporasi'] as const;
    const filled = archiveRecords.filter(
      (r) => r.tanggal <= today && fields.some((f) => r[f] !== null && r[f] !== undefined && r[f] !== '' && r[f] !== '-')
    );
    return mergeRecords(records, filled);
  }, [records, archiveRecords]);
  const [activeTab, setActiveTab] = useState<ActiveTab>('beranda');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [authChecking, setAuthChecking] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Dark Mode State with localStorage persistence
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('theme');
    return saved === 'dark';
  });

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('theme', 'light');
    }
  }, [isDarkMode]);

  // Authenticated session state
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [userName, setUserName] = useState<string | null>(null);
  const userEmailRef = useRef<string | null>(null);

  useEffect(() => {
    userEmailRef.current = userEmail;
  }, [userEmail]);

  // Modal State
  const [showInputModal, setShowInputModal] = useState(false);
  const [editingRecord, setEditingRecord] = useState<KlimatologiRecord | null>(null);

  // Listen to Firebase Auth state & subscribe to Firestore real-time data
  useEffect(() => {
    const auth = getFirebaseAuth();
    let unsubscribeRecords: (() => void) | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (unsubscribeRecords) {
        unsubscribeRecords();
        unsubscribeRecords = null;
      }

      if (!fbUser) {
        setUserEmail(null);
        setIsAdmin(false);
        setUserName(null);
        setRecords([]);
        setArchiveRecords([]);
        setArchiveStatus(null);
        setLoading(false);
        setAuthChecking(false);
        return;
      }

      try {
        const session = await resolveAuthenticatedSession(fbUser);
        if (session.status === 'admin' || session.status === 'verified') {
          const isFreshLogin = userEmailRef.current !== session.email;
          setUserEmail(session.email);
          setIsAdmin(session.isAdmin);
          setUserName(session.nama);
          setError(null);

          if (isFreshLogin && session.isAdmin) {
            setActiveTab('keamanan');
          }

          fbUser
            .getIdToken()
            .then((tok) => fetchDriveArchive(tok))
            .then((arc) => {
              setArchiveRecords(arc.records);
              const py = (arc as { perYear?: Record<string, number> }).perYear;
              const tahun = py
                ? ' Per tahun: ' + Object.keys(py).sort().map((y) => `${y}=${py[y]}`).join(', ') + '.'
                : '';
              const w = arc.warnings?.length
                ? ` ${arc.warnings.length} peringatan: ${arc.warnings.slice(0, 6).join(' | ')}`
                : '';
              setArchiveStatus({
                ok: arc.records.length > 0,
                text: `Arsip Google Drive: ${arc.records.length} hari dari ${arc.fileCount} file.${tahun}${w}`,
              });
            })
            .catch((e) => {
              console.warn('Arsip Google Drive tidak dimuat:', e);
              setArchiveStatus({ ok: false, text: `Arsip Google Drive gagal dimuat: ${e?.message || e}` });
            });

          setLoading(true);
          unsubscribeRecords = subscribeKlimatologiRecords(
            (data) => {
              setRecords(data);
              setError(null);
              setLoading(false);
            },
            (err) => {
              setError(extractReadableError(err, 'Gagal memuat data klimatologi dari Firestore.'));
              setLoading(false);
            }
          );
        } else {
          setUserEmail(null);
          setIsAdmin(false);
          setUserName(null);
          setRecords([]);
          setLoading(false);
        }
      } catch (err) {
        setError(extractReadableError(err, 'Gagal memverifikasi sesi akun Google.'));
        setUserEmail(null);
        setIsAdmin(false);
        setLoading(false);
      } finally {
        setAuthChecking(false);
      }
    });

    return () => {
      unsubscribeAuth();
      if (unsubscribeRecords) unsubscribeRecords();
    };
  }, []);

  const handleRetryFetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchKlimatologiRecordsOnce();
      setRecords(data);
    } catch (err) {
      setError(extractReadableError(err, 'Gagal memuat data klimatologi dari Firestore.'));
    } finally {
      setLoading(false);
    }
  }, []);

  const handleLoginToggle = async () => {
    if (userEmail) {
      await signOutFirebase();
      setIsAdmin(false);
      setUserEmail(null);
      setUserName(null);
      setRecords([]);
      setError(null);
      setActiveTab('beranda');
    }
  };

  const handleLoginSuccess = (email: string, isUserAdmin: boolean, nama: string, _instansi?: string) => {
    setUserEmail(email);
    setIsAdmin(isUserAdmin);
    setUserName(nama);
    setError(null);
    setActiveTab(isUserAdmin ? 'keamanan' : 'beranda');
  };

  const handleSubmissionSuccess = (newRecord: KlimatologiRecord) => {
    setShowInputModal(false);
    setEditingRecord(null);

    setRecords((prev) => {
      const idx = prev.findIndex((item) => item.id === newRecord.id);
      const next = idx >= 0
        ? prev.map((item, i) => (i === idx ? newRecord : item))
        : [newRecord, ...prev];
      return [...next].sort((a, b) => (b.tanggal || '').localeCompare(a.tanggal || ''));
    });
  };

  const handleStartEdit = (record: KlimatologiRecord) => {
    setEditingRecord(record);
    setShowInputModal(true);
  };

  const handleDeleteRecord = async (id: string) => {
    try {
      await deleteKlimatologiRecordFromFirestore(id);
      setRecords((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setError(extractReadableError(err, 'Error saat menghapus data.'));
    }
  };

  const handleDeleteAllRecords = async () => {
    try {
      await deleteAllKlimatologiRecordsFromFirestore();
      setRecords([]);
    } catch (err) {
      setError(extractReadableError(err, 'Error saat menghapus semua data.'));
    }
  };

  const renderTabContent = () => {
    switch (activeTab) {
      case 'beranda':
        return (
          <Beranda
            records={berandaRecords}
            isAdmin={isAdmin}
            onEdit={handleStartEdit}
            onDelete={handleDeleteRecord}
            onDeleteAll={handleDeleteAllRecords}
          />
        );
      case 'grafik':
        return <Grafik records={allRecords} isAdmin={isAdmin} />;
      case 'asisten':
        return <Asisten records={allRecords} />;
      case 'unduh':
        return <UnduhData records={allRecords} isAdmin={isAdmin} />;
      case 'pengaturan':
        return <Pengaturan isAdmin={isAdmin} recordsCount={allRecords.length} />;
      case 'keamanan':
        return isAdmin ? <KeamananStasiun /> : null;
      default:
        return null;
    }
  };

  if (authChecking) {
    return (
      <div className="flex min-h-dvh-safe pb-safe-bottom w-full flex-col items-center justify-center gap-3 bg-slate-50 dark:bg-slate-950">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-lg animate-bounce">
          <Leaf className="h-8 w-8" />
        </div>
        <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800 dark:text-emerald-400">
          <RefreshCw className="h-4 w-4 animate-spin" />
          <span>Memeriksa sesi Stasiun Klimatologi...</span>
        </div>
      </div>
    );
  }

  if (!userEmail) {
    return (
      <>
        <LoginPage
          onLoginSuccess={handleLoginSuccess}
          isDarkMode={isDarkMode}
          onDarkModeToggle={() => setIsDarkMode(!isDarkMode)}
        />
        <MobileFullscreenButton variant="login" />
      </>
    );
  }

  return (
    <div className="flex min-h-dvh-safe w-full flex-col bg-slate-50 dark:bg-slate-950 font-sans text-slate-800 dark:text-slate-100 antialiased">
      <MobileFullscreenButton variant="app" />
      <Header
        isAdmin={isAdmin}
        userEmail={userEmail}
        onLoginToggle={handleLoginToggle}
        onOpenInputModal={() => {
          setEditingRecord(null);
          setShowInputModal(true);
        }}
        isMobileMenuOpen={isMobileMenuOpen}
        onMobileMenuToggle={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
        isDarkMode={isDarkMode}
        onDarkModeToggle={() => setIsDarkMode(!isDarkMode)}
      />

      {isMobileMenuOpen && (
        <div
          onClick={() => setIsMobileMenuOpen(false)}
          className="fixed top-[68px] bottom-0 right-0 left-0 z-20 bg-slate-950/50 backdrop-blur-xs transition-all duration-300 cursor-pointer md:hidden animate-in fade-in"
          title="Tutup Menu"
        />
      )}

      <div className="flex h-shell-dvh w-full items-stretch overflow-hidden">
        <Sidebar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          isMobileMenuOpen={isMobileMenuOpen}
          onItemClick={() => setIsMobileMenuOpen(false)}
          isAdmin={isAdmin}
        />

        <main className="flex-1 h-full overflow-y-auto bg-slate-50 dark:bg-slate-950 px-4 pt-4 md:px-6 md:pt-6 lg:px-8 lg:pt-8 pb-0 flex flex-col">
          <div className="flex-1 pb-6 md:pb-8">
            {isAdmin && archiveStatus && (activeTab === 'grafik' || activeTab === 'unduh' || activeTab === 'pengaturan' || (activeTab === 'beranda' && !archiveStatus.ok)) && (
              <div
                className={`mb-3 rounded-xl border px-3 py-2 text-[11px] leading-relaxed ${
                  archiveStatus.ok
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/40 dark:bg-emerald-950/20 dark:text-emerald-300'
                    : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/20 dark:text-amber-300'
                }`}
              >
                {archiveStatus.text}
              </div>
            )}
            {loading && records.length === 0 ? (
              <div className="flex h-full w-full flex-col items-center justify-center gap-3">
                <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-lg animate-bounce">
                  <Leaf className="h-8 w-8" />
                </div>
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800 dark:text-emerald-400">
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  <span>Memuat data klimatologi Sembawa...</span>
                </div>
              </div>
            ) : error && records.length === 0 ? (
              <div className="mx-auto flex max-w-md h-full flex-col items-center justify-center text-center p-6 space-y-4">
                <div className="rounded-full bg-rose-50 dark:bg-rose-950/20 p-4 border border-rose-100 dark:border-rose-900/30 text-rose-500 shadow-xs">
                  <AlertCircle className="h-10 w-10" />
                </div>
                <div>
                  <h3 className="font-display text-base font-bold text-slate-800 dark:text-slate-100">
                    Gangguan Koneksi Database
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {error}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleRetryFetch}
                  className="rounded-xl bg-slate-900 dark:bg-slate-800 px-5 py-2 text-xs font-bold text-white shadow-md hover:bg-emerald-600 dark:hover:bg-emerald-700 transition cursor-pointer"
                >
                  Coba Hubungkan Kembali
                </button>
              </div>
            ) : (
              <div className="animate-in fade-in duration-300">
                {userName && <span className="sr-only">{userName}</span>}
                {renderTabContent()}
              </div>
            )}
          </div>

          <footer className="app-aligned-footer -mx-4 md:-mx-6 lg:-mx-8 flex items-center justify-center border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
            <div className="flex flex-col lg:flex-row items-center justify-center gap-1 lg:gap-2 font-medium">
              <div className="flex flex-col lg:flex-row items-center gap-0.5 lg:gap-1.5 text-center">
                <span>© {new Date().getFullYear()} Stasiun Klimatologi Puslit Karet.</span>
                <span>Hak Cipta Dilindungi Undang-Undang.</span>
              </div>
              <span className="hidden lg:inline text-slate-300 dark:text-slate-800">|</span>
              <div className="flex items-center gap-1 text-center justify-center">
                Created by <span className="text-rose-500 animate-pulse">Arifin, S.P</span>
              </div>
              <span className="hidden lg:inline text-slate-300 dark:text-slate-800">|</span>
              <TrakteerButton />
            </div>
          </footer>
        </main>
      </div>

      {showInputModal && (
        <FormInputData
          onClose={() => {
            setShowInputModal(false);
            setEditingRecord(null);
          }}
          onSubmitSuccess={handleSubmissionSuccess}
          editingRecord={editingRecord}
          existingRecords={allRecords}
        />
      )}
    </div>
  );
}
