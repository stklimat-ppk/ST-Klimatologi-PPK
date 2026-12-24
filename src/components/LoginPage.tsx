import React, { useState, useEffect } from 'react';
import {
  Mail,
  User,
  Building,
  FileText,
  AlertTriangle,
  ArrowRight,
  Thermometer,
  Droplets,
  Sun,
  Moon,
  MailWarning,
  LogOut,
  XCircle,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { getFirebaseAuth } from '../lib/firebaseClient';
import {
  ADMIN_EMAIL,
  signInWithGooglePopup,
  signOutFirebase,
  resolveAuthenticatedSession,
  registerGuestInFirestore,
} from '../lib/firestoreService';

interface LoginPageProps {
  onLoginSuccess: (email: string, isAdmin: boolean, nama: string, instansi?: string) => void;
  isDarkMode: boolean;
  onDarkModeToggle: () => void;
}

type AuthView = 'login' | 'signup' | 'pending' | 'rejected';

export default function LoginPage({ onLoginSuccess, isDarkMode, onDarkModeToggle }: LoginPageProps) {
  const [view, setView] = useState<AuthView>('login');
  const [showIntro, setShowIntro] = useState(true);
  const [email, setEmail] = useState('');
  const [nama, setNama] = useState('');
  const [instansi, setInstansi] = useState('');
  const [tujuan, setTujuan] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Cek jika user sudah login Google di tab ini tapi statusnya belum aktif (pending/unregistered/rejected)
  useEffect(() => {
    const currentUser = getFirebaseAuth().currentUser;
    if (!currentUser) return;

    resolveAuthenticatedSession(currentUser)
      .then((session) => {
        setEmail(session.email);
        if (session.nama) setNama(session.nama);
        if (['unregistered', 'pending', 'rejected'].includes(session.status)) setShowIntro(false);
        if (session.status === 'unregistered') {
          setView('signup');
        } else if (session.status === 'pending') {
          setStatusMessage(`Akun ${session.email} masih menunggu persetujuan Admin (${ADMIN_EMAIL}).`);
          setView('pending');
        } else if (session.status === 'rejected') {
          setStatusMessage(`Permohonan akses untuk ${session.email} ditolak oleh Admin.`);
          setView('rejected');
        }
      })
      .catch(() => {
        // biarkan di halaman login default
      });
  }, []);

  const handleGoogleSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      const { user } = await signInWithGooglePopup();
      const session = await resolveAuthenticatedSession(user);

      setEmail(session.email);
      if (session.nama) setNama(session.nama);

      if (session.status === 'admin' || session.status === 'verified') {
        onLoginSuccess(session.email, session.isAdmin, session.nama, session.instansi);
      } else if (session.status === 'unregistered') {
        setView('signup');
      } else if (session.status === 'pending') {
        setStatusMessage(
          `Akses belum aktif. Email ${session.email} sedang menunggu verifikasi Admin (${ADMIN_EMAIL}).`
        );
        setView('pending');
      } else {
        setStatusMessage(`Mohon maaf, permohonan akses untuk ${session.email} ditolak oleh Admin.`);
        setView('rejected');
      }
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setError('Jendela login Google ditutup sebelum selesai.');
      } else if (code === 'auth/unauthorized-domain') {
        setError(`Domain "${window.location.hostname}" belum terdaftar di Firebase Authorized Domains.`);
      } else {
        setError(err?.message || 'Gagal masuk menggunakan akun Google.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const result = await registerGuestInFirestore({
        nama,
        instansi,
        tujuan,
      });
      setStatusMessage(result.message);
      setView('pending');
    } catch (err: any) {
      setError(err?.message || 'Gagal mengajukan registrasi tamu.');
    } finally {
      setLoading(false);
    }
  };

  const handleSwitchAccount = async () => {
    setError(null);
    setStatusMessage(null);
    await signOutFirebase();
    setEmail('');
    setNama('');
    setInstansi('');
    setTujuan('');
    setView('login');
  };

  return (
    <div className="min-h-dvh-safe w-full flex bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 font-sans antialiased">
      {/* HALAMAN SAMBUTAN */}
      {showIntro && (
      <div className="flex w-full min-h-dvh-safe relative bg-slate-900 overflow-hidden flex-col justify-between gap-8 portrait:gap-4 portrait:bg-teal-950 p-6 sm:p-12 md:portrait:px-[calc((100%-49rem)/2)] md:portrait:gap-8! pb-safe-scroll leading-relaxed">
        {/* Foto stasiun di belakang seluruh isi */}
        <div className="absolute inset-0 z-0">
          <div
            role="img"
            aria-label="Stasiun Klimatologi Sembawa"
            className="absolute inset-0 bg-no-repeat bg-[size:165%_auto] bg-[position:48%_0] portrait:[mask-image:linear-gradient(to_bottom,black_75vw,transparent_112vw)] landscape:bg-cover landscape:bg-center md:portrait:bg-[size:200%_auto]! md:portrait:bg-[position:60%_0]! md:portrait:[mask-image:linear-gradient(to_bottom,black_100vw,transparent_136vw)]!"
            style={{ backgroundImage: "url('/stasiun-full.jpg')" }}
          />
          {/* Rumput melanjutkan foto sampai bawah layar tegak */}
          <div
            className="landscape:hidden absolute inset-x-0 bottom-0 h-1/2 bg-[size:400%_auto] bg-bottom [mask-image:linear-gradient(to_bottom,transparent,black_60%)]"
            style={{ backgroundImage: "url('/stasiun-full.jpg')" }}
          />
          <div className="absolute inset-0 portrait:bg-gradient-to-r portrait:from-teal-950/85 portrait:via-teal-950/45 portrait:to-teal-900/20 landscape:bg-gradient-to-b landscape:from-slate-950/80 landscape:via-slate-950/10 landscape:to-slate-950/80" />
        </div>

        <div className="relative z-10 flex items-center gap-3 md:landscape:justify-center md:portrait:[zoom:1.75]">
          <div className="relative shrink-0 select-none">
            <svg viewBox="0 0 100 100" className="h-12 w-12 drop-shadow-md" fill="none" xmlns="http://www.w3.org/2000/svg">
              <circle cx="50" cy="50" r="46" stroke="#0018f9" strokeWidth="5.5" fill="white" />
              <rect x="36" y="12" width="28" height="76" fill="#0018f9" />
              <g stroke="white" strokeWidth="3" strokeLinecap="square" strokeLinejoin="miter">
                <line x1="40" y1="27" x2="56" y2="41.5" />
                <line x1="40" y1="33" x2="56" y2="47.5" />
                <line x1="40" y1="39" x2="56" y2="53.5" />
                <line x1="40" y1="45" x2="56" y2="59.5" />
                <line x1="40" y1="51" x2="56" y2="65.5" />
                <line x1="56" y1="65" x2="56" y2="72.5" />
              </g>
              <path d="M 51 72.5 A 5 5 0 0 0 61 72.5 Z" fill="white" />
            </svg>
          </div>
          <div>
            <h1 className="font-display text-xl font-extrabold tracking-tight text-white">
              SELAMAT DATANG
            </h1>
            <p className="text-[10px] font-mono tracking-widest text-emerald-400 uppercase font-semibold">
              Klimatologi &amp; Agroklimatologi
            </p>
          </div>
        </div>

        <div className="relative z-10 my-auto max-w-md space-y-6 md:landscape:my-0 md:landscape:mx-auto md:landscape:w-full md:landscape:max-w-2xl md:landscape:flex-1 md:landscape:flex md:landscape:flex-col md:landscape:justify-between md:landscape:text-center portrait:my-0 portrait:space-y-3 md:portrait:mt-auto! md:portrait:[zoom:1.75]">
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="space-y-3"
          >
            <span className="inline-flex rounded-full bg-emerald-500/10 border border-emerald-500/30 px-3 py-1 text-xs font-semibold text-emerald-400">
              Pusat Data Lapangan &amp; Evaporasi
            </span>
            <h2 className="font-display text-3xl portrait:text-2xl font-extrabold tracking-tight text-white leading-tight">
              Sistem Pemantauan Terpadu Pusat Penelitian Karet Sembawa
            </h2>
            <p className="text-sm text-slate-300">
              Akses instan data pemantauan harian Stasiun Klimatologi Pusat Penelitian Karet. Membantu peneliti, staf kebun, mahasiswa, dan peninjau umum mengambil keputusan agroklimatologis yang akurat.
            </p>
          </motion.div>

          <div className="grid grid-cols-2 gap-4 pt-4 md:landscape:w-full md:landscape:max-w-md md:landscape:mx-auto">
            <div className="rounded-xl border border-slate-800 bg-slate-950/40 backdrop-blur-xs p-4">
              <div className="flex items-center gap-2 text-emerald-400 mb-1">
                <Thermometer className="h-4 w-4" />
                <span className="text-xs font-mono font-medium">Suhu Udara</span>
              </div>
              <p className="font-display text-lg font-bold text-white">Suhu Ekstrim &amp; Rata-Rata</p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/40 backdrop-blur-xs p-4">
              <div className="flex items-center gap-2 text-teal-400 mb-1">
                <Droplets className="h-4 w-4" />
                <span className="text-xs font-mono font-medium">Kelembaban &amp; Evaporasi</span>
              </div>
              <p className="font-display text-lg font-bold text-white">Kajian Evaporasi Blok</p>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowIntro(false)}
          className="relative z-10 portrait:mt-auto portrait:rounded-2xl md:landscape:mx-auto md:portrait:mt-0! md:portrait:[zoom:1.75] flex w-full max-w-md items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white shadow-md hover:bg-emerald-700 transition cursor-pointer active:scale-95"
        >
          <span>Login</span>
          <ArrowRight className="h-4 w-4" />
        </button>

        <div className="relative z-10 md:portrait:[zoom:1.75] md:portrait:max-w-md text-xs text-slate-400 flex items-center justify-center text-center">
          <span>Stasiun Klimatologi • Pusat Penelitian Karet • Sembawa</span>
        </div>
      </div>

      )}

      {/* HALAMAN AUTENTIKASI */}
      {!showIntro && (
      <div className="w-full flex flex-col justify-between p-6 sm:p-12 pb-safe-scroll relative overflow-y-auto">
        <div className="flex items-center justify-between w-full">
          <button
            type="button"
            onClick={() => setShowIntro(true)}
            className="text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer py-2"
          >
            ← Kembali
          </button>

          <button
            type="button"
            onClick={onDarkModeToggle}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition active:scale-95 cursor-pointer shadow-xs"
            title="Ubah Tema"
          >
            {isDarkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        <div
          className={`my-auto mx-auto w-full max-w-sm ${
            view === 'login'
              ? 'relative isolate overflow-hidden rounded-3xl shadow-xl flex flex-col min-h-[28rem] px-4 pt-10 pb-24 bg-teal-900 bg-cover bg-center'
              : 'py-8'
          }`}
          style={
            view === 'login'
              ? { backgroundImage: "linear-gradient(to bottom, rgba(4,47,46,0.45), rgba(4,47,46,0.4) 55%, rgba(15,118,110,0.6)), url('/stasiun-auth.jpg')" }
              : undefined
          }
        >
          <div className="mb-6 text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-white dark:bg-slate-900 shadow-md mb-3 border border-slate-100 dark:border-slate-800 p-1 select-none">
              <svg viewBox="0 0 100 100" className="h-full w-full drop-shadow-xs" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="50" cy="50" r="46" stroke="#0018f9" strokeWidth="5.5" fill="white" />
                <rect x="36" y="12" width="28" height="76" fill="#0018f9" />
                <g stroke="white" strokeWidth="3" strokeLinecap="square" strokeLinejoin="miter">
                  <line x1="40" y1="27" x2="56" y2="41.5" />
                  <line x1="40" y1="33" x2="56" y2="47.5" />
                  <line x1="40" y1="39" x2="56" y2="53.5" />
                  <line x1="40" y1="45" x2="56" y2="59.5" />
                  <line x1="40" y1="51" x2="56" y2="65.5" />
                  <line x1="56" y1="65" x2="56" y2="72.5" />
                </g>
                <path d="M 51 72.5 A 5 5 0 0 0 61 72.5 Z" fill="white" />
              </svg>
            </div>
            <h2 className={`font-display text-xl font-extrabold tracking-tight leading-tight ${view === 'login' ? 'text-white drop-shadow-md' : 'text-slate-900 dark:text-white'}`}>
              Sistem Autentikasi Pengguna
            </h2>
            <p className={`font-sans text-xs mt-1.5 leading-relaxed ${view === 'login' ? 'text-white drop-shadow-md' : 'text-slate-500 dark:text-slate-400'}`}>
              Masuk dengan akun Google terverifikasi untuk mengakses database klimatologi.
            </p>
          </div>

          {error && (
            <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/20 dark:border-rose-900/30 p-3.5 text-xs text-rose-800 dark:text-rose-400">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
              <div className="leading-snug">{error}</div>
            </div>
          )}

          <AnimatePresence mode="wait">
            {/* VIEW 1: Google Login */}
            {view === 'login' && (
              <motion.div
                key="login-view"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                className="space-y-4 mt-auto"
              >
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2.5 rounded-2xl bg-teal-950/90 border border-cyan-300 text-white py-3.5 text-sm font-bold shadow-lg hover:bg-teal-900 transition cursor-pointer active:scale-95 disabled:opacity-50"
                >
                  {loading ? (
                    <span>Menghubungkan ke Google...</span>
                  ) : (
                    <>
                      <span>Masuk / Daftar dengan Google</span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </motion.div>
            )}

            {/* VIEW 2: Guest Registration Form after Google Sign-In */}
            {view === 'signup' && (
              <motion.form
                key="signup-view"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                onSubmit={handleSignupSubmit}
                className="space-y-3.5"
              >
                <div className="rounded-xl bg-teal-50/60 dark:bg-emerald-950/20 border border-teal-200 dark:border-emerald-900/30 p-3 text-xs text-teal-800 dark:text-emerald-300 leading-normal">
                  <strong>Registrasi Tamu Baru:</strong> Akun Google Anda belum terdaftar. Lengkapi profil di bawah agar Admin dapat menyetujui akses Anda.
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase">
                    Email Google Terdeteksi
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                      <Mail className="h-4 w-4" />
                    </span>
                    <input
                      type="email"
                      value={email}
                      readOnly
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800 py-2 pl-9.5 pr-4 text-xs font-semibold text-slate-600 dark:text-slate-300"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase">
                    Nama Lengkap <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                      <User className="h-4 w-4" />
                    </span>
                    <input
                      type="text"
                      value={nama}
                      onChange={(e) => setNama(e.target.value)}
                      placeholder="Nama Lengkap sesuai ID..."
                      required
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9.5 pr-4 text-xs font-semibold focus:border-emerald-500 focus:outline-hidden dark:text-white"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase">
                    Instansi / Universitas <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                      <Building className="h-4 w-4" />
                    </span>
                    <input
                      type="text"
                      value={instansi}
                      onChange={(e) => setInstansi(e.target.value)}
                      placeholder="Universitas / Balai Penelitian..."
                      required
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9.5 pr-4 text-xs font-semibold focus:border-emerald-500 focus:outline-hidden dark:text-white"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase">
                    Tujuan Penggunaan Data <span className="text-slate-400 font-normal">(Opsional)</span>
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                      <FileText className="h-4 w-4" />
                    </span>
                    <input
                      type="text"
                      value={tujuan}
                      onChange={(e) => setTujuan(e.target.value)}
                      placeholder="Penelitian agroklimatologi karet..."
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9.5 pr-4 text-xs font-semibold focus:border-emerald-500 focus:outline-hidden dark:text-white"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-white py-2.5 text-xs font-bold shadow-md hover:bg-emerald-700 transition cursor-pointer active:scale-95 disabled:opacity-50"
                >
                  {loading ? 'Mengajukan Permohonan...' : 'Kirim Pengajuan Akses Tamu'}
                </button>

                <button
                  type="button"
                  onClick={handleSwitchAccount}
                  className="flex w-full items-center justify-center gap-1.5 text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-300 underline cursor-pointer pt-1"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Gunakan Akun Google Lain</span>
                </button>
              </motion.form>
            )}

            {/* VIEW 3: Pending Approval */}
            {view === 'pending' && (
              <motion.div
                key="pending-view"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                className="text-center space-y-4 py-2"
              >
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 dark:bg-amber-950/20 text-amber-500 border border-amber-200 dark:border-amber-900/30">
                  <MailWarning className="h-8 w-8 text-amber-600 dark:text-amber-400" />
                </div>

                <div className="space-y-1">
                  <h3 className="font-display font-bold text-slate-800 dark:text-white text-base">
                    Menunggu Verifikasi Admin
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {statusMessage || 'Permohonan akses Anda sedang menunggu persetujuan Admin.'}
                  </p>
                </div>

                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={loading}
                    className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 py-2.5 text-xs font-bold text-white transition cursor-pointer"
                  >
                    Cek Status Persetujuan Sekarang
                  </button>
                  <button
                    type="button"
                    onClick={handleSwitchAccount}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-800 px-5 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
                  >
                    Ganti Akun Google
                  </button>
                </div>
              </motion.div>
            )}

            {/* VIEW 4: Rejected */}
            {view === 'rejected' && (
              <motion.div
                key="rejected-view"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                className="text-center space-y-4 py-2"
              >
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-rose-50 dark:bg-rose-950/20 text-rose-500 border border-rose-200 dark:border-rose-900/30">
                  <XCircle className="h-8 w-8 text-rose-600 dark:text-rose-400" />
                </div>

                <div className="space-y-1">
                  <h3 className="font-display font-bold text-slate-800 dark:text-white text-base">
                    Permohonan Akses Ditolak
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {statusMessage || `Silakan hubungi ${ADMIN_EMAIL} untuk informasi lebih lanjut.`}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleSwitchAccount}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 px-5 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
                >
                  Gunakan Akun Google Lain
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="text-center font-semibold text-[11px] text-slate-500 dark:text-slate-400">
          Stasiun Klimatologi • Pusat Penelitian Karet • Sembawa
        </div>
      </div>
      )}
    </div>
  );
}
