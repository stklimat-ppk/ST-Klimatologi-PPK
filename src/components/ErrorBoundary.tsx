import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export default class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let displayMessage = error?.message || 'Terjadi kesalahan tidak terduga pada aplikasi.';
    try {
      const parsed = JSON.parse(displayMessage);
      if (parsed && typeof parsed === 'object' && parsed.error) {
        if (String(parsed.error).toLowerCase().includes('insufficient permissions')) {
          displayMessage = `Akses database ditolak (${parsed.operationType || 'read'} pada ${parsed.path || 'koleksi'}). Pastikan akun Google Anda sudah terverifikasi oleh admin.`;
        } else {
          displayMessage = String(parsed.error);
        }
      }
    } catch {
      // keep raw message
    }
    return { hasError: true, errorMessage: displayMessage };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error('Uncaught application error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh-safe pb-safe-bottom w-full flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6 font-sans">
          <div className="w-full max-w-md rounded-2xl border border-rose-200 dark:border-rose-900/40 bg-white dark:bg-slate-900 p-6 shadow-xl text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Terjadi Gangguan Aplikasi
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {this.state.errorMessage}
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-5 py-2.5 text-xs font-bold text-white shadow-md transition cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Muat Ulang Halaman</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
