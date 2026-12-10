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
  onLoginSuccess: (email: string, isAdmin: boolean, nama: string, instansi?: string) => void;
}

type AuthMode = 'login' | 'signup' | 'forgot' | 'admin-setup' | 'success';

export default function AuthModal({ onClose, onLoginSuccess }: AuthModalProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Signup fields
  const [nama, setNama] = useState('');
  const [instansi, setInstansi] = useState('');
  const [tujuan, setTujuan] = useState('');

  // Forgot OTP fields
  const [otpStep, setOtpStep] = useState<'request' | 'verify'>('request');
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  const [adminStatus, setAdminStatus] = useState<AdminStatusResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    fetchAdminStatus()
      .then((res) => setAdminStatus(res))
      .catch(() => {});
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
      onClose();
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
    setLoading(true);
    try {
      const result = await setupAdminPassword(password, confirmPassword);
      onLoginSuccess(result.email, result.isAdmin, result.nama, result.instansi);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengatur kata sandi Admin.');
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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="relative w-full max-w-md rounded-2xl border border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-2xl animate-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
          title="Tutup dialog"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="mb-5 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-700 text-white shadow-md mb-3">
            <ShieldCheck className="h-7 w-7" />
          </div>
          <h2 className="font-display text-lg font-bold text-slate-800 dark:text-white leading-tight">
            Sistem Keamanan &amp; Autentikasi
          </h2>
          <p className="font-sans text-xs text-slate-505 dark:text-slate-400 mt-1">
            Stasiun Klimatologi Sembawa • Pusat Penelitian Karet
          </p>
        </div>

        {error && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/25 dark:border-rose-900/30 p-3.5 text-xs text-rose-800 dark:text-rose-450">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
            <div className="leading-snug">{error}</div>
          </div>
        )}

        {infoMessage && mode !== 'success' && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/25 dark:border-emerald-900/30 p-3.5 text-xs text-emerald-800 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
            <div className="leading-snug">{infoMessage}</div>
          </div>
        )}

        {mode === 'login' && (
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            {adminStatus && !adminStatus.passwordConfigured && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-2.5 text-xs text-amber-800 flex items-center justify-between gap-2">
                <span>Sandi Admin belum diatur.</span>
                <button
                  type="button"
                  onClick={() => {
                    resetFeedback();
                    setEmail(ADMIN_EMAIL);
                    setMode('admin-setup');
                  }}
                  className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                >
                  Atur Sandi
                </button>
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-350">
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
                  placeholder={`${ADMIN_EMAIL} atau email tamu...`}
                  required
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-4 text-sm font-medium focus:border-emerald-500 focus:outline-hidden"
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-350">
                  Kata Sandi
                </label>
                <button
                  type="button"
                  onClick={() => {
                    resetFeedback();
                    setOtpStep('request');
                    setMode('forgot');
                  }}
                  className="text-[11px] font-semibold text-emerald-600 hover:underline cursor-pointer"
                >
                  Lupa Kata Sandi (OTP)?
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
                  required
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-10 text-sm font-medium focus:border-emerald-500 focus:outline-hidden"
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

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white py-2.5 text-sm font-bold shadow-md hover:bg-emerald-600 dark:hover:bg-emerald-700 transition cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Memeriksa Akun...' : (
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
                  resetFeedback();
                  setPassword('');
                  setConfirmPassword('');
                  setMode('signup');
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
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Atur kata sandi awal untuk Administrator <strong>{ADMIN_EMAIL}</strong>.
            </p>
            <input
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Kata sandi Admin (min. 6 karakter)"
              required
              minLength={6}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 px-4 text-xs font-medium"
            />
            <input
              type={showPassword ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Konfirmasi kata sandi Admin"
              required
              minLength={6}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 px-4 text-xs font-medium"
            />
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-emerald-600 text-white py-2.5 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Menyimpan...' : 'Simpan Sandi & Masuk Admin'}
            </button>
            <button
              type="button"
              onClick={() => {
                resetFeedback();
                setMode('login');
              }}
              className="w-full text-xs text-slate-500 underline cursor-pointer"
            >
              Kembali ke Login
            </button>
          </form>
        )}

        {mode === 'signup' && (
          <form onSubmit={handleSignupSubmit} className="space-y-3">
            <div className="rounded-xl bg-emerald-50/50 dark:bg-emerald-950/10 border border-emerald-100 dark:border-emerald-900/20 p-2.5 text-xs text-emerald-800 dark:text-emerald-400">
              <strong>Pendaftaran Tamu:</strong> Lengkapi data diri dan kata sandi Anda. Verifikasi akan disetujui oleh Admin.
            </div>

            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                <Mail className="h-4 w-4" />
              </span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email tamu..."
                required
                className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9 pr-4 text-xs font-medium"
              />
            </div>

            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                <User className="h-4 w-4" />
              </span>
              <input
                type="text"
                value={nama}
                onChange={(e) => setNama(e.target.value)}
                placeholder="Nama Lengkap..."
                required
                className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9 pr-4 text-xs font-medium"
              />
            </div>

            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                <Building className="h-4 w-4" />
              </span>
              <input
                type="text"
                value={instansi}
                onChange={(e) => setInstansi(e.target.value)}
                placeholder="Instansi / Universitas..."
                required
                className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9 pr-4 text-xs font-medium"
              />
            </div>

            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                <FileText className="h-4 w-4" />
              </span>
              <input
                type="text"
                value={tujuan}
                onChange={(e) => setTujuan(e.target.value)}
                placeholder="Tujuan akses (opsional)..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 pl-9 pr-4 text-xs font-medium"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Kata sandi (min 6)"
                required
                minLength={6}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 px-3 text-xs font-medium"
              />
              <input
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Ulangi sandi"
                required
                minLength={6}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 px-3 text-xs font-medium"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-emerald-600 text-white py-2.5 text-xs font-bold hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Mengirim...' : 'Ajukan Registrasi Keamanan Tamu'}
            </button>

            <div className="text-center">
              <button
                type="button"
                onClick={() => {
                  resetFeedback();
                  setMode('login');
                }}
                className="text-xs font-semibold text-slate-500 underline cursor-pointer"
              >
                Kembali ke Menu Masuk
              </button>
            </div>
          </form>
        )}

        {mode === 'forgot' && (
          <div className="space-y-4">
            <div className="rounded-xl bg-sky-50/70 border border-sky-200 p-3 text-xs text-sky-900 flex items-start gap-2">
              <KeyRound className="h-4 w-4 shrink-0 mt-0.5 text-sky-600" />
              <span>
                {otpStep === 'request'
                  ? 'Masukkan email tamu Anda untuk menerima kode OTP 6 digit.'
                  : `Masukkan kode OTP 6 digit yang dikirim ke ${email} dan kata sandi baru.`}
              </span>
            </div>

            {otpStep === 'request' ? (
              <form onSubmit={handleRequestOtp} className="space-y-3">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email tamu terdaftar..."
                  required
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 px-4 text-xs font-medium"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-xl bg-emerald-600 text-white py-2.5 text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {loading ? 'Mengirim OTP...' : 'Kirim Kode OTP'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleConfirmReset} className="space-y-3">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Kode OTP 6 digit"
                  required
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2.5 px-4 text-center font-mono text-sm font-bold tracking-widest"
                />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Kata sandi baru (min 6 karakter)"
                  required
                  minLength={6}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 px-4 text-xs font-medium"
                />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="Konfirmasi kata sandi baru"
                  required
                  minLength={6}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-2 px-4 text-xs font-medium"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-xl bg-emerald-600 text-white py-2.5 text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {loading ? 'Memverifikasi...' : 'Verifikasi OTP & Simpan Sandi'}
                </button>
              </form>
            )}

            <div className="text-center">
              <button
                type="button"
                onClick={() => {
                  resetFeedback();
                  setOtpStep('request');
                  setMode('login');
                }}
                className="text-xs font-semibold text-slate-500 underline cursor-pointer"
              >
                Kembali ke Login
              </button>
            </div>
          </div>
        )}

        {mode === 'success' && (
          <div className="text-center space-y-4 py-3">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-amber-500 border border-amber-200">
              <MailWarning className="h-8 w-8 text-amber-600" />
            </div>

            <div className="space-y-1">
              <h3 className="font-display font-bold text-slate-800 dark:text-white text-base">
                Menunggu Verifikasi Admin
              </h3>
              <p className="text-xs text-slate-505 dark:text-slate-400 leading-relaxed px-5">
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
              className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 px-5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 cursor-pointer"
            >
              <span>Kembali &amp; Masuk</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
