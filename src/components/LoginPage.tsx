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
  Lock,
  Eye,
  EyeOff,
  KeyRound,
  MailWarning,
  ShieldCheck,
  CheckCircle2,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ADMIN_EMAIL,
  AdminStatusResponse,
  AuthApiError,
  confirmPasswordReset,
  fetchAdminStatus,
  loginWithPassword,
  requestPasswordReset,
  setupAdminPassword,
  signupGuest,
} from '../lib/authService';

interface LoginPageProps {
  onLoginSuccess: (email: string, isAdmin: boolean, nama: string, instansi?: string) => void;
  isDarkMode: boolean;
  onDarkModeToggle: () => void;
}

type AuthMode = 'login' | 'signup' | 'forgot' | 'admin-setup' | 'success';

export default function LoginPage({ onLoginSuccess, isDarkMode, onDarkModeToggle }: LoginPageProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Signup fields
  const [nama, setNama] = useState('');
  const [instansi, setInstansi] = useState('');
  const [tujuan, setTujuan] = useState('');

  // Forgot Password OTP fields
  const [otpStep, setOtpStep] = useState<'request' | 'verify'>('request');
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  // Admin setup status
  const [adminStatus, setAdminStatus] = useState<AdminStatusResponse | null>(null);

  // Feedback states
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    fetchAdminStatus()
      .then((res) => setAdminStatus(res))
      .catch(() => {
        // Ignore silent status check failure
      });
  }, []);

  const resetFeedback = () => {
    setError(null);
    setInfoMessage(null);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetFeedback();
    setLoading(true);

    try {
      const result = await loginWithPassword(email, password);
      onLoginSuccess(result.email, result.isAdmin, result.nama, result.instansi);
    } catch (err) {
      if (err instanceof AuthApiError) {
        if (err.code === 'pending') {
          setStatusMessage(err.message);
          setMode('success');
        } else if (err.code === 'admin_setup_required') {
          setEmail(ADMIN_EMAIL);
          setPassword('');
          setConfirmPassword('');
          setInfoMessage(err.message);
          setMode('admin-setup');
        } else {
          setError(err.message);
        }
      } else {
        setError('Kesalahan jaringan. Gagal menghubungi server.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleAdminSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetFeedback();
    if (password.length < 6) {
      setError('Kata sandi Admin minimal 6 karakter.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Konfirmasi kata sandi Admin tidak cocok.');
      return;
    }

    setLoading(true);
    try {
      const result = await setupAdminPassword(password, confirmPassword);
      onLoginSuccess(result.email, result.isAdmin, result.nama, result.instansi);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan kata sandi Admin.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetFeedback();
    setLoading(true);

    try {
      const result = await signupGuest({
        email,
        nama,
        instansi,
        tujuan,
        password,
        confirmPassword,
      });
      setStatusMessage(result.message);
      setMode('success');
    } catch (err) {
      if (err instanceof AuthApiError && err.code === 'pending') {
        setStatusMessage(err.message);
        setMode('success');
      } else {
        setError(err instanceof Error ? err.message : 'Registrasi gagal.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    resetFeedback();
    setLoading(true);

    try {
      const result = await requestPasswordReset(email);
      setInfoMessage(result.message);
      setOtpCode('');
      setNewPassword('');
      setConfirmNewPassword('');
      setOtpStep('verify');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim kode OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    resetFeedback();
    setLoading(true);

    try {
      const result = await confirmPasswordReset({
        email,
        code: otpCode,
        newPassword,
        confirmPassword: confirmNewPassword,
      });
      setPassword('');
      setOtpCode('');
      setNewPassword('');
      setConfirmNewPassword('');
      setOtpStep('request');
      setMode('login');
      setInfoMessage(result.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mereset kata sandi.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 font-sans antialiased">
      {/* LEFT SIDEBAR PANEL */}
      <div className="hidden lg:flex lg:w-1/2 relative bg-slate-900 border-r border-slate-800 overflow-hidden flex-col justify-between p-12 leading-relaxed">
        <div className="absolute inset-0 bg-gradient-to-tr from-emerald-950 via-slate-900 to-teal-950 opacity-90 z-0" />
        <div className="absolute top-[-20%] right-[-10%] w-[80%] h-[80%] rounded-full bg-emerald-500/10 blur-3xl z-0" />
        <div className="absolute bottom-[-10%] left-[-20%] w-[60%] h-[60%] rounded-full bg-teal-500/10 blur-3xl z-0" />

        <div className="absolute inset-0 opacity-5 mix-blend-overlay pointer-events-none z-0">
          <svg className="w-full h-full" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
                <path d="M 40 0 L 0 0 0 40" fill="none" stroke="white" strokeWidth="1" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#grid)" />
          </svg>
        </div>

        <div className="relative z-10 flex items-center gap-3">
          <div className="relative shrink-0 select-none">
            <svg viewBox="0 0 100 100" className="h-12 w-12 drop-shadow-md transition transform hover:scale-105" fill="none" xmlns="http://www.w3.org/2000/svg">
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

        <div className="relative z-10 my-auto max-w-md space-y-6">
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="space-y-3"
          >
            <span className="inline-flex rounded-full bg-emerald-500/10 border border-emerald-500/30 px-3 py-1 text-xs font-semibold text-emerald-400">
              Pusat Data Lapangan &amp; Evaporasi
            </span>
            <h2 className="font-display text-3xl font-extrabold tracking-tight text-white leading-tight">
              Sistem Pemantauan Terpadu Pusat Penelitian Karet Sembawa
            </h2>
            <p className="text-sm text-slate-300">
              Akses instan data pemantauan real-time stasiun klimatologi karet Sembawa. Membantu peneliti, dosen, mahasiswa, dan peninjau umum mengambil keputusan agroklimatologis yang akurat.
            </p>
          </motion.div>

          <div className="grid grid-cols-2 gap-4 pt-4">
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

        <div className="relative z-10 text-xs text-slate-400 flex items-center justify-between">
          <span>Stasiun Klimatologi Sembawa • Puslit Karet</span>
          <span className="font-mono text-[10px] text-emerald-500">v2.1.0-secure</span>
        </div>
      </div>

      {/* RIGHT PANEL */}
      <div className="w-full lg:w-1/2 flex flex-col justify-between p-6 sm:p-12 relative overflow-y-auto">
        <div className="flex items-center justify-between w-full">
          <div className="lg:hidden flex items-center gap-2">
            <div className="relative shrink-0 select-none">
              <svg viewBox="0 0 100 100" className="h-8 w-8 drop-shadow-xs" fill="none" xmlns="http://www.w3.org/2000/svg">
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
            <span className="font-display text-base font-extrabold tracking-tight text-slate-800 dark:text-white">SELAMAT DATANG</span>
          </div>
          <div className="hidden lg:block" />

          <button
            type="button"
            onClick={onDarkModeToggle}
            className="rounded-xl border border-slate-200 dark:border-slate-805 bg-white dark:bg-slate-900 p-2.5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition active:scale-95 cursor-pointer shadow-xs"
            title="Ubah Tema"
          >
            {isDarkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        <div className="my-auto mx-auto w-full max-w-sm py-8">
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
            <h2 className="font-display text-xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight">
              Sistem Autentikasi Pengguna
            </h2>
            <p className="font-sans text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed"></p>
          </div>

          {error && (
            <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/20 dark:border-rose-900/30 p-3.5 text-xs text-rose-800 dark:text-rose-400 animate-in shake">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
              <div className="leading-snug">{error}</div>
            </div>
          )}

          {infoMessage && mode !== 'success' && (
            <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/20 dark:border-emerald-900/30 p-3.5 text-xs text-emerald-800 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
              <div className="leading-snug">{infoMessage}</div>
            </div>
          )}

          <AnimatePresence mode="wait">
            {/* VIEW 1: Login Form */}
            {mode === 'login' && (
              <motion.form
                key="login-form"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                onSubmit={handleLoginSubmit}
                className="space-y-4"
              >
                {adminStatus && !adminStatus.passwordConfigured && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 dark:bg-amber-950/20 dark:border-amber-900/40 p-3 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
                    <span>Sandi Admin belum diatur untuk akses pertama.</span>
                    <button
                      type="button"
                      onClick={() => {
                        resetFeedback();
                        setEmail(ADMIN_EMAIL);
                        setPassword('');
                        setConfirmPassword('');
                        setMode('admin-setup');
                      }}
                      className="shrink-0 rounded-lg bg-amber-600 hover:bg-amber-700 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                    >
                      Atur Sandi
                    </button>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-350 tracking-wide uppercase">
                    Alamat Email <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                      <Mail className="h-4.5 w-4.5" />
                    </span>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Masukkan Email Anda"
                      required
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10.5 pr-4 text-sm font-medium focus:border-emerald-500 focus:outline-hidden dark:text-white transition"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-350 tracking-wide uppercase">
                      Kata Sandi <span className="text-rose-500">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        resetFeedback();
                        setOtpStep('request');
                        setMode('forgot');
                      }}
                      className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      Lupa Kata Sandi (OTP)?
                    </button>
                  </div>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                      <Lock className="h-4.5 w-4.5" />
                    </span>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Masukkan kata sandi..."
                      required
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10.5 pr-10 text-sm font-medium focus:border-emerald-500 focus:outline-hidden dark:text-white transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label={showPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white py-2.5 text-sm font-bold shadow-md hover:bg-emerald-600 dark:hover:bg-emerald-700 transition cursor-pointer active:scale-95 disabled:opacity-50"
                >
                  {loading ? (
                    <span>Memverifikasi Akun...</span>
                  ) : (
                    <>
                      <span>Masuk ke Dashboard</span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>

                <div className="border-t border-slate-100 dark:border-slate-800/80 pt-4 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      resetFeedback();
                      setPassword('');
                      setConfirmPassword('');
                      setMode('signup');
                    }}
                    className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    Belum Terdaftar? Daftar Tamu Baru Di Sini
                  </button>
                </div>
              </motion.form>
            )}

            {/* VIEW 2: First-Run Admin Password Setup */}
            {mode === 'admin-setup' && (
              <motion.form
                key="admin-setup-form"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                onSubmit={handleAdminSetupSubmit}
                className="space-y-4"
              >
                <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/40 p-3 text-xs text-emerald-900 dark:text-emerald-300 flex items-start gap-2">
                  <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
                  <span>Buat kata sandi awal untuk akun Administrator <strong>{ADMIN_EMAIL}</strong>. Pengaturan ini hanya dilakukan sekali.</span>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-350 uppercase">
                    Kata Sandi Admin Baru <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                      <Lock className="h-4 w-4" />
                    </span>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimal 6 karakter..."
                      required
                      minLength={6}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-9.5 pr-10 text-xs font-semibold focus:border-emerald-500 focus:outline-hidden dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-350 uppercase">
                    Konfirmasi Kata Sandi Admin <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                      <Lock className="h-4 w-4" />
                    </span>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Ulangi kata sandi Admin..."
                      required
                      minLength={6}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-9.5 pr-4 text-xs font-semibold focus:border-emerald-500 focus:outline-hidden dark:text-white"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-white py-2.5 text-xs font-bold shadow-md hover:bg-emerald-700 transition cursor-pointer disabled:opacity-50"
                >
                  {loading ? 'Menyimpan...' : 'Simpan Sandi & Masuk sebagai Admin'}
                </button>

                <div className="text-center pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      resetFeedback();
                      setMode('login');
                    }}
                    className="text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-300 underline cursor-pointer"
                  >
                    Kembali ke Login
                  </button>
                </div>
              </motion.form>
            )}

            {/* VIEW 3: Register Guest Form */}
            {mode === 'signup' && (
              <motion.form
                key="signup-form"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                onSubmit={handleSignupSubmit}
                className="space-y-3"
              >
                <div className="rounded-xl bg-teal-50/50 dark:bg-emerald-950/10 border border-teal-100 dark:border-emerald-900/20 p-2.5 text-xs text-teal-800 dark:text-emerald-400 leading-normal">
                  <strong>Memo Registrasi:</strong> Daftarkan email &amp; kata sandi Anda. Akun tamu akan aktif setelah disetujui oleh Admin.
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-350 uppercase">
                    Alamat Email <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                      <Mail className="h-4 w-4" />
                    </span>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="budi.gunawan@gmail.com..."
                      required
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9.5 pr-4 text-xs font-semibold focus:border-emerald-500 focus:outline-hidden dark:text-white"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-350 uppercase">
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
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-350 uppercase">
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
                      placeholder="Universitas Sriwijaya (UNSRI)..."
                      required
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9.5 pr-4 text-xs font-semibold focus:border-emerald-500 focus:outline-hidden dark:text-white"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-350 uppercase">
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
                      placeholder="Penelitian evaporasi Puslit Karet..."
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9.5 pr-4 text-xs font-semibold focus:border-emerald-500 focus:outline-hidden dark:text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-350 uppercase">
                      Kata Sandi <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                        <Lock className="h-3.5 w-3.5" />
                      </span>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Min. 6 karakter"
                        required
                        minLength={6}
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-8.5 pr-8 text-xs font-semibold focus:border-emerald-500 focus:outline-hidden dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute inset-y-0 right-0 flex items-center pr-2.5 text-slate-400 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-350 uppercase">
                      Ulangi Sandi <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                        <Lock className="h-3.5 w-3.5" />
                      </span>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Konfirmasi sandi"
                        required
                        minLength={6}
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-8.5 pr-3 text-xs font-semibold focus:border-emerald-500 focus:outline-hidden dark:text-white"
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-white py-2.5 text-xs font-bold shadow-md hover:bg-emerald-700 transition cursor-pointer active:scale-95 disabled:opacity-50"
                >
                  {loading ? 'Mengajukan Permohonan...' : 'Kirim Pengajuan Akses Tamu'}
                </button>

                <div className="text-center pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      resetFeedback();
                      setMode('login');
                    }}
                    className="text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-300 transition underline cursor-pointer"
                  >
                    Kembali ke Login Masuk
                  </button>
                </div>
              </motion.form>
            )}

            {/* VIEW 4: Forgot Password via Email OTP (Guest Only) */}
            {mode === 'forgot' && (
              <motion.div
                key="forgot-form"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                className="space-y-4"
              >
                <div className="rounded-xl bg-sky-50/70 dark:bg-sky-950/20 border border-sky-200 dark:border-sky-900/30 p-3 text-xs text-sky-900 dark:text-sky-300 flex items-start gap-2">
                  <KeyRound className="h-4 w-4 shrink-0 mt-0.5 text-sky-600" />
                  <span>
                    {otpStep === 'request'
                      ? 'Masukkan email anda yang terdaftar. Sistem akan mengirimkan kode OTP 6 digit ke email tersebut.'
                      : `Masukkan kode OTP 6 digit yang dikirim ke ${email} beserta kata sandi baru Anda.`}
                  </span>
                </div>

                {otpStep === 'request' ? (
                  <form onSubmit={handleRequestOtp} className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-350 uppercase">
                        Email Tamu Terdaftar <span className="text-rose-500">*</span>
                      </label>
                      <div className="relative">
                        <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                          <Mail className="h-4 w-4" />
                        </span>
                        <input
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="Masukkan email anda..."
                          required
                          className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-4 text-sm font-medium focus:border-emerald-500 focus:outline-hidden dark:text-white"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-white py-2.5 text-xs font-bold shadow-md hover:bg-emerald-700 transition cursor-pointer disabled:opacity-50"
                    >
                      {loading ? 'Mengirim Kode OTP...' : 'Kirim Kode OTP ke Email'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleConfirmReset} className="space-y-3.5">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-350 uppercase">
                        Kode OTP (6 Digit) <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="Contoh: 482910"
                        required
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 px-4 text-center font-mono text-base font-bold tracking-[0.35em] focus:border-emerald-500 focus:outline-hidden dark:text-white"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-350 uppercase">
                        Kata Sandi Baru <span className="text-rose-500">*</span>
                      </label>
                      <div className="relative">
                        <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                          <Lock className="h-4 w-4" />
                        </span>
                        <input
                          type={showPassword ? 'text' : 'password'}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Minimal 6 karakter..."
                          required
                          minLength={6}
                          className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9.5 pr-10 text-xs font-semibold focus:border-emerald-500 focus:outline-hidden dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-350 uppercase">
                        Konfirmasi Kata Sandi Baru <span className="text-rose-500">*</span>
                      </label>
                      <div className="relative">
                        <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                          <Lock className="h-4 w-4" />
                        </span>
                        <input
                          type={showPassword ? 'text' : 'password'}
                          value={confirmNewPassword}
                          onChange={(e) => setConfirmNewPassword(e.target.value)}
                          placeholder="Ulangi kata sandi baru..."
                          required
                          minLength={6}
                          className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9.5 pr-4 text-xs font-semibold focus:border-emerald-500 focus:outline-hidden dark:text-white"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-white py-2.5 text-xs font-bold shadow-md hover:bg-emerald-700 transition cursor-pointer disabled:opacity-50"
                    >
                      {loading ? 'Memverifikasi OTP...' : 'Verifikasi OTP & Ubah Sandi'}
                    </button>

                    <div className="text-center">
                      <button
                        type="button"
                        disabled={loading}
                        onClick={handleRequestOtp}
                        className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        Kirim Ulang Kode OTP
                      </button>
                    </div>
                  </form>
                )}

                <div className="text-center pt-1 border-t border-slate-100 dark:border-slate-800/80">
                  <button
                    type="button"
                    onClick={() => {
                      resetFeedback();
                      setOtpStep('request');
                      setMode('login');
                    }}
                    className="text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-300 underline cursor-pointer mt-2"
                  >
                    Kembali ke Login Masuk
                  </button>
                </div>
              </motion.div>
            )}

            {/* VIEW 5: Pending Approval Banner */}
            {mode === 'success' && (
              <motion.div
                key="success-card"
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
                    {statusMessage || 'Registrasi permohonan akses Anda telah berhasil diajukan dan sedang menunggu persetujuan.'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    resetFeedback();
                    setStatusMessage(null);
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 px-5 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-805 transition cursor-pointer"
                >
                  Kembali untuk Mencoba Masuk
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="text-center font-semibold text-[11px] text-slate-500 dark:text-slate-400">
          Stasiun Klimatologi • Pusat Penelitian Karet • Sembawa
        </div>
      </div>
    </div>
  );
}
