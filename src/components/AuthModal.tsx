import React, { useState, useEffect } from 'react';
import {
  X,
  Mail,
  User,
  Building,
  FileText,
  AlertTriangle,
  ArrowRight,
  ShieldCheck,
  MailWarning,
  Lock,
  Eye,
  EyeOff,
  KeyRound,
  ArrowLeft,
  CheckCircle2,
} from 'lucide-react';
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

interface AuthModalProps {
  onClose: () => void;
  onLoginSuccess: (
    email: string,
    isAdmin: boolean,
    nama: string,
    instansi?: string,
    token?: string
  ) => void;
}

type AuthMode = 'login' | 'signup' | 'admin-setup' | 'forgot' | 'reset' | 'success';

export default function AuthModal({ onClose, onLoginSuccess }: AuthModalProps) {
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

  // Forgot / Reset fields
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [resetInfoMessage, setResetInfoMessage] = useState<string | null>(null);

  // Admin status
  const [adminStatus, setAdminStatus] = useState<AdminStatusResponse | null>(null);

  // States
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
      onClose();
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
      onLoginSuccess(data.email, data.isAdmin, data.nama, data.instansi, data.token);
      onClose();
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
      setError('Masukkan kode verifikasi 6 digit angka.');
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
    setResetEmail((prefillEmail ?? email).trim());
    setResetInfoMessage(null);
    switchMode('forgot');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="relative w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-2xl animate-in zoom-in-95 duration-200">
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 dark:text-slate-500 transition active:scale-95 cursor-pointer"
          title="Tutup dialog"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Modal Branding Header */}
        <div className="mb-5 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-700 text-white shadow-md mb-3">
            <ShieldCheck className="h-7 w-7" />
          </div>
          <h2 className="font-display text-lg font-bold text-slate-800 dark:text-white leading-tight">
            {mode === 'admin-setup'
              ? 'Aktivasi Kata Sandi Admin'
              : mode === 'forgot'
              ? 'Lupa Kata Sandi'
              : mode === 'reset'
              ? 'Atur Ulang Kata Sandi'
              : 'Sistem Keamanan & Autentikasi'}
          </h2>
          <p className="font-sans text-xs text-slate-500 dark:text-slate-400 mt-1">
            Stasiun Klimatologi Sembawa • Pusat Penelitian Karet
          </p>
        </div>

        {/* Success Banner */}
        {successBanner && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/25 dark:border-emerald-900/30 p-3 text-xs text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
            <div className="leading-snug">{successBanner}</div>
          </div>
        )}

        {/* Display System Error Notification */}
        {error && (
          <div className="mb-4 flex flex-col gap-2 rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/25 dark:border-rose-900/30 p-3 text-xs text-rose-800 dark:text-rose-400 animate-in shake">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
              <div className="leading-snug">{error}</div>
            </div>
            {errorCode === 'password_not_set' && (
              <button
                type="button"
                onClick={() => openForgotFlow(email)}
                className="self-start ml-6 rounded-lg bg-rose-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-rose-700 transition cursor-pointer"
              >
                Buat Kata Sandi via Email Saya
              </button>
            )}
          </div>
        )}

        {isTypingAdminUnconfigured && (
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-900/30 p-3 text-xs text-amber-800 dark:text-amber-300 space-y-2">
            <p className="leading-snug">
              Kata sandi Administrator (<strong>{ADMIN_EMAIL}</strong>) belum diatur pada server ini.
            </p>
            <button
              type="button"
              onClick={() => {
                setPassword('');
                setConfirmPassword('');
                switchMode('admin-setup');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-amber-700 transition cursor-pointer"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Atur Kata Sandi Admin</span>
            </button>
          </div>
        )}

        {/* MAIN VIEWS */}

        {mode === 'login' && (
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Alamat Email Pengguna
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                  <Mail className="h-4.5 w-4.5" />
                </span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="stklimat.ppk@gmail.com atau email tamu..."
                  required
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-4 text-sm font-medium focus:border-emerald-500 focus:outline-hidden"
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Kata Sandi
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
                <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                  <Lock className="h-4.5 w-4.5" />
                </span>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan kata sandi..."
                  required={!isTypingAdminUnconfigured}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-10 text-sm font-medium focus:border-emerald-500 focus:outline-hidden"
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

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white py-2.5 text-sm font-bold shadow-md hover:bg-emerald-600 dark:hover:bg-emerald-700 hover:text-white transition cursor-pointer active:scale-95 disabled:opacity-50"
            >
              {loading ? (
                <span>Memeriksa Akun...</span>
              ) : (
                <>
                  <span>Masuk Sistem</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>

            <div className="border-t border-slate-100 dark:border-slate-800/80 pt-4 text-center">
              <button
                type="button"
                onClick={() => {
                  setPassword('');
                  setConfirmPassword('');
                  switchMode('signup');
                }}
                className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                Belum Terdaftar? Klik di Sini untuk Registrasi Tamu
              </button>
            </div>
          </form>
        )}

        {mode === 'admin-setup' && (
          <form onSubmit={handleAdminSetupSubmit} className="space-y-3.5">
            <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/30 p-2.5 text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed">
              Buat kata sandi permanen untuk <strong>{ADMIN_EMAIL}</strong>.
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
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
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9 pr-9 text-xs font-medium focus:border-emerald-500 focus:outline-hidden"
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
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Konfirmasi Kata Sandi Admin <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                  <Lock className="h-4 w-4" />
                </span>
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Ulangi kata sandi..."
                  required
                  minLength={6}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9 pr-9 text-xs font-medium focus:border-emerald-500 focus:outline-hidden"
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
              {loading ? 'Menyimpan...' : 'Simpan & Masuk sebagai Admin'}
            </button>

            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-300 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Kembali ke Menu Masuk</span>
              </button>
            </div>
          </form>
        )}

        {mode === 'signup' && (
          <form onSubmit={handleSignupSubmit} className="space-y-3">
            <div className="rounded-xl bg-emerald-50/50 dark:bg-emerald-950/10 border border-emerald-100 dark:border-emerald-900/20 p-2.5 text-xs text-emerald-800 dark:text-emerald-400 leading-normal">
              <strong>Pendaftaran Tamu:</strong> Masukkan data diri dan kata sandi Anda. Akun membutuhkan verifikasi Admin sebelum dapat masuk.
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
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
                  placeholder="budi@gmail.com, citra@univ.ac.id..."
                  required
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9 pr-4 text-xs font-medium focus:border-emerald-500 focus:outline-hidden"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Nama Lengkap Penerima Akses <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                  <User className="h-4 w-4" />
                </span>
                <input
                  type="text"
                  value={nama}
                  onChange={(e) => setNama(e.target.value)}
                  placeholder="Nama Lengkap sesuai Tanda Pengenal..."
                  required
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9 pr-4 text-xs font-medium focus:border-emerald-500 focus:outline-hidden"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Nama Instansi / Perusahaan / Lembaga <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                  <Building className="h-4 w-4" />
                </span>
                <input
                  type="text"
                  value={instansi}
                  onChange={(e) => setInstansi(e.target.value)}
                  placeholder="cth: Universitas Sriwijaya, Kelompok Tani..."
                  required
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9 pr-4 text-xs font-medium focus:border-emerald-500 focus:outline-hidden"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Tujuan Akses Data Lapangan <span className="text-slate-400 font-normal">(Opsional)</span>
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                  <FileText className="h-4 w-4" />
                </span>
                <input
                  type="text"
                  value={tujuan}
                  onChange={(e) => setTujuan(e.target.value)}
                  placeholder="cth: Riset skripsi tentang evaporasi BMKG Sembawa"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9 pr-4 text-xs font-medium focus:border-emerald-500 focus:outline-hidden"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Kata Sandi <span className="text-rose-500">*</span>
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
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9 pr-9 text-xs font-medium focus:border-emerald-500 focus:outline-hidden"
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
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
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
                  placeholder="Ulangi kata sandi..."
                  required
                  minLength={6}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9 pr-9 text-xs font-medium focus:border-emerald-500 focus:outline-hidden"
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
              {loading ? 'Mengirim Pengajuan...' : 'Ajukan Registrasi Keamanan Tamu'}
            </button>

            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-300 transition underline cursor-pointer"
              >
                Kembali ke Menu Masuk
              </button>
            </div>
          </form>
        )}

        {mode === 'forgot' && (
          <form onSubmit={handleRequestResetSubmit} className="space-y-4">
            <div className="rounded-xl bg-slate-100 dark:bg-slate-800/70 p-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Masukkan email terdaftar Anda. Kode verifikasi 6 digit akan dikirim langsung ke alamat email Anda sendiri.
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Email Terdaftar <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                  <Mail className="h-4.5 w-4.5" />
                </span>
                <input
                  type="email"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="Masukkan email Anda..."
                  required
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-4 text-sm font-medium focus:border-emerald-500 focus:outline-hidden"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white py-2.5 text-xs font-bold shadow-md hover:bg-emerald-600 dark:hover:bg-emerald-700 transition cursor-pointer active:scale-95 disabled:opacity-50"
            >
              <KeyRound className="h-4 w-4" />
              <span>{loading ? 'Mengirim Kode...' : 'Kirim Kode Reset ke Email'}</span>
            </button>

            <div className="flex items-center justify-between pt-2 text-xs">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="inline-flex items-center gap-1 font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-300 cursor-pointer"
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
          </form>
        )}

        {mode === 'reset' && (
          <form onSubmit={handleConfirmResetSubmit} className="space-y-3.5">
            {resetInfoMessage && (
              <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/30 p-3 text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed">
                {resetInfoMessage}
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Kode Verifikasi 6 Digit <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="482910"
                required
                className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 px-3 text-center font-mono text-base font-bold tracking-[0.35em] focus:border-emerald-500 focus:outline-hidden"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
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
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9 pr-9 text-xs font-medium focus:border-emerald-500 focus:outline-hidden"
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
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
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
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9 pr-9 text-xs font-medium focus:border-emerald-500 focus:outline-hidden"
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
              {loading ? 'Menyimpan...' : 'Simpan Kata Sandi Baru'}
            </button>

            <div className="flex items-center justify-between pt-1 text-xs">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="inline-flex items-center gap-1 font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-300 cursor-pointer"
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
          </form>
        )}

        {mode === 'success' && (
          <div className="text-center space-y-4 py-3 animate-in fade-in duration-200">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 dark:bg-amber-950/20 text-amber-500 border border-amber-200 dark:border-amber-900/30">
              <MailWarning className="h-8 w-8 text-amber-600 dark:text-amber-400 animate-bounce" />
            </div>

            <div className="space-y-1">
              <h3 className="font-display font-bold text-slate-800 dark:text-white text-base">
                Menunggu Verifikasi Admin
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed px-5">
                {statusMessage ||
                  'Registrasi permohonan akses Anda telah berhasil diajukan dan sedang menunggu persetujuan.'}
              </p>
            </div>

            <button
              onClick={() => {
                setStatusMessage(null);
                switchMode('login');
              }}
              className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 px-5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              <span>Kembali &amp; Masuk</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
