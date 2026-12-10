import { useState, useEffect, useCallback } from 'react';
import Header from './components/Header';
import Sidebar from './components/Sidebar';
import FormInputData from './components/FormInputData';
import Beranda from './components/Beranda';
import Grafik from './components/Grafik';
import Asisten from './components/Asisten';
import UnduhData from './components/UnduhData';
import Pengaturan from './components/Pengaturan';
import KeamananStasiun from './components/KeamananStasiun';
import AuthModal from './components/AuthModal';
import LoginPage from './components/LoginPage';
import { KlimatologiRecord, ActiveTab } from './types';
import { apiJsonRequest, clearAuthToken } from './lib/authService';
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
  const [activeTab, setActiveTab] = useState<ActiveTab>('beranda');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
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

  // Authenticated session stored strictly in memory
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [userName, setUserName] = useState<string | null>(null);
  const [showAuthModal, setShowAuthModal] = useState(false);

  // Modal State
  const [showInputModal, setShowInputModal] = useState(false);
  const [editingRecord, setEditingRecord] = useState<KlimatologiRecord | null>(null);

  const loadKlimatologiRecords = useCallback(async (silent = false) => {
    if (!userEmail) return;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const data = await apiJsonRequest<KlimatologiRecord[]>('/api/klimatologi');
      setRecords(data);
      setError(null);
    } catch (err) {
      if (!silent) {
        setError(extractReadableError(err, 'Gagal memuat data klimatologi dari server.'));
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [userEmail]);

  useEffect(() => {
    if (!userEmail) {
      setRecords([]);
      setLoading(false);
      return;
    }
    loadKlimatologiRecords(false);
  }, [userEmail, loadKlimatologiRecords]);

  // Silent periodic sync so published dashboard updates automatically
  useEffect(() => {
    if (!userEmail || showInputModal) return;
    const interval = setInterval(() => {
      loadKlimatologiRecords(true);
    }, 10000);
    return () => clearInterval(interval);
  }, [userEmail, showInputModal, loadKlimatologiRecords]);

  const handleRetryFetch = useCallback(async () => {
    await loadKlimatologiRecords(false);
  }, [loadKlimatologiRecords]);

  const handleLoginToggle = async () => {
    if (userEmail) {
      clearAuthToken();
      setIsAdmin(false);
      setUserEmail(null);
      setUserName(null);
      setRecords([]);
      setError(null);
      if (activeTab === 'keamanan') {
        setActiveTab('beranda');
      }
    } else {
      setShowAuthModal(true);
    }
  };

  const handleLoginSuccess = (email: string, isUserAdmin: boolean, nama: string, _instansi?: string) => {
    setUserEmail(email);
    setIsAdmin(isUserAdmin);
    setUserName(nama);
    setError(null);

    if (isUserAdmin) {
      setActiveTab('keamanan');
    } else {
      setActiveTab('beranda');
    }
  };

  const handleSubmissionSuccess = (newRecord: KlimatologiRecord) => {
    setShowInputModal(false);
    setEditingRecord(null);

    setRecords((prev) => {
      const idx = prev.findIndex((item) => item.id === newRecord.id);
      if (idx >= 0) {
        const updated = [...prev];
        updated[idx] = newRecord;
        return updated;
      }
      return [newRecord, ...prev];
    });
  };

  const handleStartEdit = (record: KlimatologiRecord) => {
    setEditingRecord(record);
    setShowInputModal(true);
  };

  const handleDeleteRecord = async (id: string) => {
    try {
      await apiJsonRequest(`/api/klimatologi/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setRecords((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setError(extractReadableError(err, 'Error saat menghapus data.'));
    }
  };

  const handleDeleteAllRecords = async () => {
    try {
      await apiJsonRequest('/api/klimatologi', { method: 'DELETE' });
      setRecords([]);
    } catch (err) {
      setError(extractReadableError(err, 'Error saat menghapus semua data.'));
    }
  };

  const handleSeedSampleData = async () => {
    try {
      setLoading(true);
      await apiJsonRequest('/api/klimatologi/seed', { method: 'POST' });
      await loadKlimatologiRecords(false);
    } catch (err) {
      setError(extractReadableError(err, 'Gagal mengisi data contoh.'));
    } finally {
      setLoading(false);
    }
  };

  const renderTabContent = () => {
    switch (activeTab) {
      case 'beranda':
        return (
          <Beranda
            records={records}
            isAdmin={isAdmin}
            onEdit={handleStartEdit}
            onDelete={handleDeleteRecord}
            onDeleteAll={handleDeleteAllRecords}
            onSeedSampleData={handleSeedSampleData}
          />
        );
      case 'grafik':
        return <Grafik records={records} />;
      case 'asisten':
        return <Asisten records={records} />;
      case 'unduh':
        return <UnduhData records={records} />;
      case 'pengaturan':
        return <Pengaturan />;
      case 'keamanan':
        return isAdmin ? <KeamananStasiun /> : null;
      default:
        return null;
    }
  };

  if (!userEmail) {
    return (
      <LoginPage
        onLoginSuccess={handleLoginSuccess}
        isDarkMode={isDarkMode}
        onDarkModeToggle={() => setIsDarkMode(!isDarkMode)}
      />
    );
  }

  return (
    <div className="flex min-h-screen w-full flex-col bg-slate-50 dark:bg-slate-950 font-sans text-slate-800 dark:text-slate-100 antialiased">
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
          className="fixed inset-y-16 right-0 left-0 z-20 bg-slate-950/50 backdrop-blur-xs transition-all duration-300 cursor-pointer md:hidden animate-in fade-in"
          title="Tutup Menu"
        />
      )}

      <div className="flex h-[calc(100vh-4rem)] w-full overflow-hidden">
        <Sidebar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          isMobileMenuOpen={isMobileMenuOpen}
          onItemClick={() => setIsMobileMenuOpen(false)}
          isAdmin={isAdmin}
        />

        <main className="flex-1 overflow-y-auto bg-slate-50 dark:bg-slate-950 p-4 md:p-6 lg:p-8 flex flex-col justify-between">
          <div className="flex-1">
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
                <div className="rounded-full bg-rose-50 dark:bg-rose-955/20 p-4 border border-rose-100 dark:border-rose-900/30 text-rose-500 shadow-xs">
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
                {userName && (
                  <span className="sr-only">{userName}</span>
                )}
                {renderTabContent()}
              </div>
            )}
          </div>

          <footer className="mt-12 pt-6 border-t border-slate-200 dark:border-slate-800/80 text-center text-xs text-slate-500 dark:text-slate-400">
            <div className="flex flex-col lg:flex-row items-center justify-center gap-1.5 lg:gap-2 font-medium">
              <div className="flex flex-col lg:flex-row items-center gap-1 lg:gap-1.5 text-center">
                <span>© {new Date().getFullYear()} Stasiun Klimatologi Puslit Karet.</span>
                <span>Hak Cipta Dilindungi Undang-Undang.</span>
              </div>
              <span className="hidden lg:inline text-slate-300 dark:text-slate-800">|</span>
              <div className="flex items-center gap-1 text-center justify-center mt-1 lg:mt-0">
                Created by <span className="text-rose-500 animate-pulse">Arifin, S.P</span>
              </div>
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
        />
      )}

      {showAuthModal && (
        <AuthModal
          onClose={() => setShowAuthModal(false)}
          onLoginSuccess={handleLoginSuccess}
        />
      )}
    </div>
  );
}
