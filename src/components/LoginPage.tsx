import React, { useState, useEffect } from 'react';
import {
  Mail,
  User,
  Building,
  FileText,
  AlertTriangle,
  ArrowRight,
  ShieldCheck,
  Droplets,
  Thermometer,
  Sun,
  Moon,
  Lock,
  MailWarning,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  ArrowLeft,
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
  onLoginSuccess: (
    email: string,
    isAdmin: boolean,
    nama: string,
    instansi?: string,
    token?: string
  ) => void;
  isDarkMode: boolean;
  onDarkModeToggle: () => void;
}

type AuthMode = 'login' | 'signup' | 'admin-setup' | 'forgot' | 'reset' | 'success';

export default function LoginPage({
  onLoginSuccess,
  isDarkMode,
  onDarkModeToggle,
}: LoginPageProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Signup fields
  const [nama, setNama] = useState('');
  const [instansi, setInstansi] = useState('');
  const [tujuan, setTujuan] = useState('');

  // Forgot / Reset password fields
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [resetInfoMessage, setResetInfoMessage] = useState<string | null>(null);

  // Admin setup status
  const [adminStatus, setAdminStatus] = useState<AdminStatusResponse | null>(null);

  // Feedback states
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    fetchAdminStatus()
      .then((status) => setAdminStatus(status))
      .catch(() => {
        // Ignore silent status check error
      });
  }, []);

  const clearFeedback = () => {
    setError(null);
    setErrorCode(null);
    setSuccessBanner(null);
  };

  const switchMode = (nextMode: AuthMode) => {
    clearFeedback();
    setShowPassword(false);
    setShowConfirmPassword(false);
    setMode(nextMode);
  };

  const isTypingAdminUnconfigured =
    mode === 'login' &&
    email.trim().toLowerCase() === ADMIN_EMAIL &&
    adminStatus !== null &&
    !adminStatus.passwordConfigured;

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;

    setLoading(true);
    clearFeedback();
    setStatusMessage(null);

    try {
      const data = await loginWithPassword(email.trim(), password);
      onLoginSuccess(data.email, data.isAdmin, data.nama, data.instansi, data.token);
    } catch (err: any) {
      if (!(err instanceof AuthApiError)) {
        console.error(err);
      }
      if (err instanceof AuthApiError && err.code === 'pending') {
        setStatusMessage(err.message);
        setMode('success');
      } else if (err instanceof AuthApiError && err.code === 'admin_password_not_set') {
        setPassword('');
        setConfirmPassword('');
        setMode('admin-setup');
        setError(err.message);
      } else {
        setError(err?.message || 'Gagal login. Silakan coba lagi.');
        setErrorCode(err instanceof AuthApiError ? err.code || null : null);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleAdminSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 6) {
      setError('Kata sandi Administrator minimal 6 karakter.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Konfirmasi kata sandi tidak cocok.');
      return;
    }

    setLoading(true);
    clearFeedback();

    try {
      const data = await setupAdminPassword(password, confirmPassword);
      setAdminStatus({
        adminEmail: ADMIN_EMAIL,
        passwordConfigured: true,
        managedByEnv: false,
        canSelfReset: true,
      });
      onLoginSuccess(data.email, data.isAdmin, data.nama, data.instansi, data.token);
    } catch (err: any) {
      if (!(err instanceof AuthApiError)) {
        console.error(err);
      }
      setError(err?.message || 'Gagal mengatur kata sandi Administrator.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !nama.trim() || !instansi.trim() || !password) {
      setError('Harap isi semua kolom wajib (Email, Nama, Instansi, dan Kata Sandi).');
      return;
    }
    if (password.length < 6) {
      setError('Kata sandi minimal 6 karakter.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Konfirmasi kata sandi tidak cocok.');
      return;
    }

    setLoading(true);
    clearFeedback();

    try {
      const data = await signupGuest({
        email: email.trim(),
        nama: nama.trim(),
        instansi: instansi.trim(),
        tujuan: tujuan.trim(),
        password,
        confirmPassword,
      });
      setPassword('');
      setConfirmPassword('');
      setStatusMessage(data.message);
      setMode('success');
    } catch (err: any) {
      if (!(err instanceof AuthApiError)) {
        console.error(err);
      }
      if (err instanceof AuthApiError && err.code === 'pending') {
        setStatusMessage(err.message);
        setMode('success');
      } else {
        setError(err?.message || 'Registrasi gagal. Silakan coba lagi.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRequestResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetEmail = resetEmail.trim().toLowerCase();
    if (!targetEmail) {
      setError('Masukkan alamat email terdaftar Anda.');
      return;
    }

    setLoading(true);
    clearFeedback();

    try {
      const res = await requestPasswordReset(targetEmail);
      setResetEmail(res.email);
      setResetInfoMessage(res.message);
      setResetCode('');
      setNewPassword('');
      setConfirmNewPassword('');
      setMode('reset');
    } catch (err: any) {
      if (!(err instanceof AuthApiError)) {
        console.error(err);
      }
      if (err instanceof AuthApiError && err.code === 'admin_password_not_set') {
        setMode('admin-setup');
      }
      setError(err?.message || 'Gagal mengirim permintaan reset kata sandi.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendCode = async () => {
    if (!resetEmail.trim() || loading) return;
    setLoading(true);
    clearFeedback();

    try {
      const res = await requestPasswordReset(resetEmail.trim());
      setResetInfoMessage(res.message);
    } catch (err: any) {
      setError(err?.message || 'Gagal mengirim ulang kode verifikasi.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(resetCode.trim())) {
      setError('Masukkan kode verifikasi 6 digit angka yang dikirim ke email Anda.');
      return;
    }
    if (newPassword.length < 6) {
      setError('Kata sandi baru minimal 6 karakter.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }

    setLoading(true);
    clearFeedback();

    try {
      const res = await confirmPasswordReset({
        email: resetEmail.trim(),
        code: resetCode.trim(),
        newPassword,
        confirmPassword: confirmNewPassword,
      });
      setEmail(resetEmail.trim());
      setPassword('');
      setResetCode('');
      setNewPassword('');
      setConfirmNewPassword('');
      setResetInfoMessage(null);
      setMode('login');
      setSuccessBanner(res.message);
    } catch (err: any) {
      if (!(err instanceof AuthApiError)) {
        console.error(err);
      }
      setError(err?.message || 'Gagal mengatur ulang kata sandi.');
    } finally {
      setLoading(false);
    }
  };

  const openForgotFlow = (prefillEmail?: string) => {
    const candidate = (prefillEmail ?? email).trim();
    setResetEmail(candidate);
    setResetInfoMessage(null);
    switchMode('forgot');
  };

  return (
    <div className="min-h-screen w-full flex bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 font-sans antialiased">
      {/* LEFT SIDEBAR PANEL: Branded Information Pane (Visible on Large screens and up) */}
      <div className="hidden lg:flex lg:w-1/2 relative bg-slate-900 border-r border-slate-800 overflow-hidden flex-col justify-between p-12 leading-relaxed">
        {/* Background Gradients & Patterns */}
        <div className="absolute inset-0 bg-gradient-to-tr from-emerald-950 via-slate-900 to-teal-950 opacity-90 z-0" />
        <div className="absolute top-[-20%] right-[-10%] w-[80%] h-[80%] rounded-full bg-emerald-500/10 blur-3xl z-0" />
        <div className="absolute bottom-[-10%] left-[-20%] w-[60%] h-[60%] rounded-full bg-teal-500/10 blur-3xl z-0" />

        {/* Abstract Isometric Weather Isobars SVG Pattern overlay */}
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

        {/* Brand Header */}
        <div className="relative z-10 flex items-center gap-3">
          <div className="relative shrink-0 select-none">
            <svg
              viewBox="0 0 100 100"
              className="h-12 w-12 drop-shadow-md transition transform hover:scale-105"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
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

        {/* Feature / Informational Grid Card Slider */}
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

          {/* Quick Metrics display widget in left column */}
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

        {/* Brand Footer Info */}
        <div className="relative z-10 text-xs text-slate-400 flex items-center justify-between">
          <span>Stasiun Klimatologi Sembawa • Puslit Karet</span>
          <span className="font-mono text-[10px] text-emerald-500">v1.3.0-secure</span>
        </div>
      </div>

      {/* RIGHT PANEL: Interactive Form & Gate Controller */}
      <div className="w-full lg:w-1/2 flex flex-col justify-between p-6 sm:p-12 relative overflow-y-auto">
        {/* Floating Utility Top bar: Darkmode Toggle */}
        <div className="flex items-center justify-between w-full">
          <div className="lg:hidden flex items-center gap-2">
            <div className="relative shrink-0 select-none">
              <svg
                viewBox="0 0 100 100"
                className="h-8 w-8 drop-shadow-xs"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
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
            <span className="font-display text-base font-extrabold tracking-tight text-slate-800 dark:text-white">
              SELAMAT DATANG
            </span>
          </div>
          <div className="hidden lg:block" />

          <button
            type="button"
            onClick={onDarkModeToggle}
            aria-label={isDarkMode ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap'}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition active:scale-95 cursor-pointer shadow-xs"
            title="Ubah Tema"
          >
            {isDarkMode ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        {/* Centered Form Wrapper Card */}
        <div className="my-auto mx-auto w-full max-w-sm py-8">
          {/* Header branding */}
          <div className="mb-6 lg:mb-7 text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-white dark:bg-slate-900 shadow-md mb-3 border border-slate-100 dark:border-slate-800 p-1 select-none">
              <svg
                viewBox="0 0 100 100"
                className="h-full w-full drop-shadow-xs"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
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
              {mode === 'admin-setup'
                ? 'Aktivasi Kata Sandi Admin'
                : mode === 'forgot'
                ? 'Lupa Kata Sandi'
                : mode === 'reset'
                ? 'Atur Ulang Kata Sandi'
                : 'Sistem Autentikasi Pengguna'}
            </h2>
            <p className="font-sans text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
              {mode === 'admin-setup'
                ? 'Buat kata sandi pertama kali untuk akun Administrator utama stasiun.'
                : mode === 'forgot'
                ? 'Masukkan email terdaftar Anda untuk menerima kode verifikasi 6 digit.'
                : mode === 'reset'
                ? 'Masukkan kode 6 digit dari email Anda dan buat kata sandi baru.'
                : 'Silakan masuk dengan email dan kata sandi Anda untuk mengakses database klimatologi.'}
            </p>
          </div>

          {/* Success Banner Inline */}
          {successBanner && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/20 dark:border-emerald-900/30 p-3.5 text-xs text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
              <div className="leading-snug">{successBanner}</div>
            </div>
          )}

          {/* Active Error Toast Inline */}
          {error && (
            <div className="mb-5 flex flex-col gap-2 rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/20 dark:border-rose-900/30 p-3.5 text-xs text-rose-800 dark:text-rose-400 animate-in shake">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                <div className="leading-snug">{error}</div>
              </div>
              {errorCode === 'password_not_set' && (
                <button
                  type="button"
                  onClick={() => openForgotFlow(email)}
                  className="self-start ml-6 rounded-lg bg-rose-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-rose-700 transition cursor-pointer"
                >
                  Buat Kata Sandi via Email Saya
                </button>
              )}
            </div>
          )}

          {/* Inline banner when Admin types email on first run before password setup */}
          {isTypingAdminUnconfigured && (
            <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-900/30 p-3.5 text-xs text-amber-800 dark:text-amber-300 space-y-2">
              <p className="leading-snug">
                Kata sandi Administrator (<strong>{ADMIN_EMAIL}</strong>) belum dibuat pada server ini.
              </p>
              <button
                type="button"
                onClick={() => {
                  setPassword('');
                  setConfirmPassword('');
                  switchMode('admin-setup');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700 transition cursor-pointer"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Atur Kata Sandi Administrator Sekarang</span>
              </button>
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
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 tracking-wide uppercase">
                    Alamat Email Masuk <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                      <Mail className="h-4.5 w-4.5" />
                    </span>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Masukkan email admin atau tamu..."
                      required
                      autoComplete="email"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10.5 pr-4 text-sm font-medium focus:border-emerald-500 focus:outline-hidden dark:text-white transition duration-150"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300 tracking-wide uppercase">
                      Kata Sandi <span className="text-rose-500">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => openForgotFlow(email)}
                      className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      Lupa kata sandi?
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
                      required={!isTypingAdminUnconfigured}
                      autoComplete="current-password"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10.5 pr-10.5 text-sm font-medium focus:border-emerald-500 focus:outline-hidden dark:text-white transition duration-150"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                      className="absolute inset-y-0 right-0 flex items-center pr-3.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white py-2.5 text-sm font-bold shadow-md hover:bg-emerald-600 dark:hover:bg-emerald-700 hover:text-white transition cursor-pointer active:scale-95 disabled:opacity-50"
                >
                  {loading ? (
                    <>
                      <svg className="animate-spin h-4 w-4 text-white" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                      </svg>
                      <span>Memverifikasi Akun...</span>
                    </>
                  ) : (
                    <>
                      <span>Masuk ke Dashboard</span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>

                <div className="border-t border-slate-100 dark:border-slate-800/80 pt-4 text-center space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPassword('');
                      setConfirmPassword('');
                      switchMode('signup');
                    }}
                    className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    Belum Terdaftar? Daftar Tamu Baru Di Sini
                  </button>
                </div>
              </motion.form>
            )}

            {/* VIEW 2: One-Time Admin Password Setup */}
            {mode === 'admin-setup' && (
              <motion.form
                key="admin-setup-form"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                onSubmit={handleAdminSetupSubmit}
                className="space-y-4"
              >
                <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/30 p-3 text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed">
                  <strong>Pengaturan Awal Administrator:</strong> Buat kata sandi permanen untuk <strong>{ADMIN_EMAIL}</strong>. Setelah tersimpan, form ini otomatis terkunci.
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase">
                    Email Administrator
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                      <ShieldCheck className="h-4.5 w-4.5 text-emerald-500" />
                    </span>
                    <input
                      type="email"
                      value={ADMIN_EMAIL}
                      readOnly
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800/70 py-2.5 pl-10.5 pr-4 text-xs font-mono font-bold text-slate-600 dark:text-slate-300"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase">
                    Kata Sandi Admin Baru <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                      <Lock className="h-4 w-4" />
                    </span>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimal 6 karakter..."
                      required
                      minLength={6}
                      autoComplete="new-password"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-10 text-xs font-semibold focus:border-emerald-500 focus:outline-hidden dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase">
                    Konfirmasi Kata Sandi Admin <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                      <Lock className="h-4 w-4" />
                    </span>
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Ulangi kata sandi admin..."
                      required
                      minLength={6}
                      autoComplete="new-password"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-10 text-xs font-semibold focus:border-emerald-500 focus:outline-hidden dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-white py-2.5 text-xs font-bold shadow-md hover:bg-emerald-700 transition cursor-pointer active:scale-95 disabled:opacity-50"
                >
                  {loading ? 'Menyimpan Kata Sandi...' : 'Simpan & Masuk sebagai Admin'}
                </button>

                <div className="text-center pt-1">
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-300 cursor-pointer"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Kembali ke Login Masuk</span>
                  </button>
                </div>
              </motion.form>
            )}

            {/* VIEW 3: Register Form */}
            {mode === 'signup' && (
              <motion.form
                key="signup-form"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                onSubmit={handleSignupSubmit}
                className="space-y-3.5"
              >
                <div className="rounded-xl bg-teal-50/50 dark:bg-emerald-950/10 border border-teal-100 dark:border-emerald-900/20 p-3 text-xs text-teal-800 dark:text-emerald-400 leading-normal">
                  <strong>Memo Registrasi:</strong> Pendaftaran Tamu memerlukan persetujuan Admin sebelum akun dapat digunakan untuk login.
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase">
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
                      placeholder="Nama Lengkap sesuai KTP/ID..."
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
                      placeholder="Universitas Sriwijaya (UNSRI)..."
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
                      placeholder="Penelitian evaporasi Balai Sembawa..."
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9.5 pr-4 text-xs font-semibold focus:border-emerald-500 focus:outline-hidden dark:text-white"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase">
                    Kata Sandi Akun <span className="text-rose-500">*</span>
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
                      autoComplete="new-password"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9.5 pr-9.5 text-xs font-semibold focus:border-emerald-500 focus:outline-hidden dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase">
                    Konfirmasi Kata Sandi <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                      <Lock className="h-4 w-4" />
                    </span>
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Ketik ulang kata sandi..."
                      required
                      minLength={6}
                      autoComplete="new-password"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9.5 pr-9.5 text-xs font-semibold focus:border-emerald-500 focus:outline-hidden dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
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
                    onClick={() => switchMode('login')}
                    className="text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-300 transition underline cursor-pointer"
                  >
                    Kembali ke Login Masuk
                  </button>
                </div>
              </motion.form>
            )}

            {/* VIEW 4: Forgot Password Request */}
            {mode === 'forgot' && (
              <motion.form
                key="forgot-form"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                onSubmit={handleRequestResetSubmit}
                className="space-y-4"
              >
                <div className="rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Kode verifikasi 6 digit akan dikirimkan langsung ke alamat email akun Anda (tamu menggunakan email tamu sendiri, berlaku 15 menit).
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase">
                    Email Akun Terdaftar <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                      <Mail className="h-4.5 w-4.5" />
                    </span>
                    <input
                      type="email"
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      placeholder="Masukkan email Anda..."
                      required
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10.5 pr-4 text-sm font-medium focus:border-emerald-500 focus:outline-hidden dark:text-white"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white py-2.5 text-xs font-bold shadow-md hover:bg-emerald-600 dark:hover:bg-emerald-700 transition cursor-pointer active:scale-95 disabled:opacity-50"
                >
                  <KeyRound className="h-4 w-4" />
                  <span>{loading ? 'Mengirim Kode Verifikasi...' : 'Kirim Kode Reset ke Email'}</span>
                </button>

                <div className="flex items-center justify-between pt-2 text-xs">
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="inline-flex items-center gap-1 font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-300 cursor-pointer"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Kembali ke Login</span>
                  </button>
                  {resetEmail.trim() && (
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      Sudah punya kode?
                    </button>
                  )}
                </div>
              </motion.form>
            )}

            {/* VIEW 5: Verify OTP & Set New Password */}
            {mode === 'reset' && (
              <motion.form
                key="reset-form"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                onSubmit={handleConfirmResetSubmit}
                className="space-y-3.5"
              >
                {resetInfoMessage && (
                  <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/30 p-3 text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed">
                    {resetInfoMessage}
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase">
                    Email Tujuan
                  </label>
                  <input
                    type="email"
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    required
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 py-2 px-3.5 text-xs font-mono font-semibold text-slate-700 dark:text-slate-200 focus:border-emerald-500 focus:outline-hidden"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase">
                    Kode Verifikasi 6 Digit <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Contoh: 482910"
                    required
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 px-3.5 text-center font-mono text-base font-bold tracking-[0.35em] focus:border-emerald-500 focus:outline-hidden dark:text-white"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase">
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
                      autoComplete="new-password"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9.5 pr-9.5 text-xs font-semibold focus:border-emerald-500 focus:outline-hidden dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase">
                    Konfirmasi Kata Sandi Baru <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                      <Lock className="h-4 w-4" />
                    </span>
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      placeholder="Ulangi kata sandi baru..."
                      required
                      minLength={6}
                      autoComplete="new-password"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9.5 pr-9.5 text-xs font-semibold focus:border-emerald-500 focus:outline-hidden dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-white py-2.5 text-xs font-bold shadow-md hover:bg-emerald-700 transition cursor-pointer active:scale-95 disabled:opacity-50"
                >
                  {loading ? 'Menyimpan Kata Sandi...' : 'Simpan Kata Sandi Baru'}
                </button>

                <div className="flex items-center justify-between pt-2 text-xs">
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="inline-flex items-center gap-1 font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-300 cursor-pointer"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Kembali ke Login</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResendCode}
                    disabled={loading}
                    className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer disabled:opacity-50"
                  >
                    Kirim Ulang Kode
                  </button>
                </div>
              </motion.form>
            )}

            {/* VIEW 6: Pending Approval Banner */}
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
                    {statusMessage ||
                      'Registrasi permohonan akses Anda telah berhasil diajukan dan sedang menunggu persetujuan.'}
                  </p>
                </div>

                <button
                  onClick={() => {
                    setStatusMessage(null);
                    switchMode('login');
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 px-5 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
                >
                  Kembali untuk Mencoba Masuk
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Footnote copyright bar inside right panel */}
        <div className="text-center font-semibold text-[11px] text-slate-500 dark:text-slate-400">
          Stasiun Klimatologi • Pusat Penelitian Karet • Sembawa
        </div>
      </div>
    </div>
  );
}
