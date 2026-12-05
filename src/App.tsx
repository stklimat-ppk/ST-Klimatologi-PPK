import { useState, useEffect } from 'react';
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
import { Leaf, Info, RefreshCw, AlertCircle } from 'lucide-react';

export default function App() {
  const [records, setRecords] = useState<KlimatologiRecord[]>([]);
  const [activeTab, setActiveTab] = useState<ActiveTab>('beranda');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Dark Mode State with localStorage persistence
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('theme');
    return saved === 'dark';
  });

  // Apply dark mode class to documentElement
  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('theme', 'light');
    }
  }, [isDarkMode]);

  // Credentials & Permanent Session Persistence (Sekali Login Selamanya)
  const ADMIN_EMAIL = 'stklimat.ppk@gmail.com';
  const [userEmail, setUserEmail] = useState<string | null>(() => {
    return localStorage.getItem('userEmail');
  });
  const [isAdmin, setIsAdmin] = useState<boolean>(() => {
    return localStorage.getItem('isAdmin') === 'true';
  });
  const [userName, setUserName] = useState<string | null>(() => {
    return localStorage.getItem('userName');
  });
  const [showAuthModal, setShowAuthModal] = useState(false);

  // Modal State
  const [showInputModal, setShowInputModal] = useState(false);
  const [editingRecord, setEditingRecord] = useState<KlimatologiRecord | null>(null);

  // Fetch all observations from backend Express database API with auto-retry
  const fetchRecords = async (silent = false) => {
    let attempt = 0;
    const maxAttempts = silent ? 1 : 3;

    while (attempt < maxAttempts) {
      try {
        if (!silent && attempt === 0) setLoading(true);
        const res = await fetch('/api/klimatologi');
        if (!res.ok) {
          throw new Error('Gagal memuat data klimatologi dari server.');
        }
        const data = await res.json();
        setRecords(data);
        setError(null);
        if (!silent) setLoading(false);
        return;
      } catch (err: any) {
        attempt++;
        if (attempt < maxAttempts) {
          // Wait 1 second before retrying (e.g., if dev server was starting or momentarily busy)
          await new Promise((resolve) => setTimeout(resolve, 1000));
        } else {
          // Only log and show UI error on deliberate/foreground loads when no records exist
          if (!silent) {
            console.error('Fetch klimatologi error:', err);
            setError(err.message || 'Koneksi ke server terputus. Pastikan server dev berjalan.');
            setLoading(false);
          }
        }
      }
    }
  };

  useEffect(() => {
    fetchRecords(false);

    // Set up silent polling for real-time synchronization between admins and guests (every 5 seconds)
    const intervalId = setInterval(() => {
      fetchRecords(true);
    }, 5000);

    return () => clearInterval(intervalId);
  }, []);

  // Handle Login/Logout Toggle or Auth Modal
  const handleLoginToggle = () => {
    if (userEmail) {
      // Logout - Clear permanent session from localStorage
      setIsAdmin(false);
      setUserEmail(null);
      setUserName(null);
      localStorage.removeItem('userEmail');
      localStorage.removeItem('isAdmin');
      localStorage.removeItem('userName');
      localStorage.removeItem('userInstansi');
      if (activeTab === 'keamanan') {
        setActiveTab('beranda');
      }
    } else {
      // Trigger login dialog
      setShowAuthModal(true);
    }
  };

  const handleLoginSuccess = (email: string, isUserAdmin: boolean, nama: string, instansi?: string) => {
    setUserEmail(email);
    setIsAdmin(isUserAdmin);
    setUserName(nama);

    // Persist login credentials in localStorage for permanent session (sekali login selamanya)
    localStorage.setItem('userEmail', email);
    localStorage.setItem('isAdmin', isUserAdmin ? 'true' : 'false');
    if (nama) localStorage.setItem('userName', nama);
    if (instansi) localStorage.setItem('userInstansi', instansi);

    if (isUserAdmin) {
      setActiveTab('keamanan');
    } else {
      setActiveTab('beranda');
    }
  };

  // Add or Update success callback
  const handleSubmissionSuccess = (newRecord: KlimatologiRecord) => {
    setShowInputModal(false);
    setEditingRecord(null);
    
    // Refresh records list
    setRecords(prev => {
      const idx = prev.findIndex(item => item.id === newRecord.id);
      if (idx >= 0) {
        // Update
        const updated = [...prev];
        updated[idx] = newRecord;
        return updated;
      } else {
        // Add
        return [newRecord, ...prev];
      }
    });
  };

  // Trigger editing record
  const handleStartEdit = (record: KlimatologiRecord) => {
    setEditingRecord(record);
    setShowInputModal(true);
  };

  // Delete observation record matching ID
  const handleDeleteRecord = async (id: string) => {
    try {
      const res = await fetch(`/api/klimatologi/${id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        throw new Error('Gagal menghapus data.');
      }
      setRecords(prev => prev.filter(item => item.id !== id));
    } catch (err: any) {
      alert(err.message || 'Error saat menghapus data.');
    }
  };

  // Delete all observation records
  const handleDeleteAllRecords = async () => {
    try {
      const res = await fetch('/api/klimatologi', {
        method: 'DELETE',
      });
      if (!res.ok) {
        throw new Error('Gagal menghapus semua data klimatologi.');
      }
      setRecords([]);
    } catch (err: any) {
      alert(err.message || 'Error saat menghapus semua data.');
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
          />
        );
      case 'grafik':
        return <Grafik records={records} />;
      case 'asisten':
        return <Asisten />;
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
      {/* Master Top Header */}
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

      {/* Backdrop overlay layer for mobile sidebar drawer */}
      {isMobileMenuOpen && (
        <div 
          onClick={() => setIsMobileMenuOpen(false)}
          className="fixed inset-y-16 right-0 left-0 z-20 bg-slate-950/50 backdrop-blur-xs transition-all duration-300 cursor-pointer md:hidden animate-in fade-in"
          title="Tutup Menu"
        />
      )}

      <div className="flex h-[calc(100vh-4rem)] w-full overflow-hidden">
        {/* Left Side Navigation bar */}
        <Sidebar 
          activeTab={activeTab} 
          setActiveTab={setActiveTab} 
          isMobileMenuOpen={isMobileMenuOpen}
          onItemClick={() => setIsMobileMenuOpen(false)}
          isAdmin={isAdmin}
        />

        {/* Master Right Panel Workspace */}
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
                  <h3 className="font-display text-base font-bold text-slate-800 dark:text-slate-100">Gangguan Koneksi Server</h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Gagal menghubungkan sistem stasiun klimatologi ke database server. Silakan muat ulang halaman atau tanyakan ke developer.
                  </p>
                </div>
                <button 
                  onClick={fetchRecords}
                  className="rounded-xl bg-slate-900 dark:bg-slate-800 px-5 py-2 text-xs font-bold text-white shadow-md hover:bg-emerald-600 dark:hover:bg-emerald-700 transition"
                >
                  Coba Hubungkan Kembali
                </button>
              </div>
            ) : (
              <div className="animate-in fade-in duration-300">
                {renderTabContent()}
              </div>
            )}
          </div>

          {/* Institutional Copyright & Attribution Footer */}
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

      {/* Input / Edit Modal overlay layer */}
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

      {/* Auth Modal overlay layer */}
      {showAuthModal && (
        <AuthModal
          onClose={() => setShowAuthModal(false)}
          onLoginSuccess={handleLoginSuccess}
        />
      )}
    </div>
  );
}
