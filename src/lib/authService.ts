export const ADMIN_EMAIL = 'stklimat.ppk@gmail.com';

export interface GuestUserRecord {
  email: string;
  nama: string;
  instansi: string;
  tujuan: string;
  status: 'pending' | 'verified' | 'rejected';
  hasPassword?: boolean;
  createdAt: string;
  verifiedAt?: string;
}

export interface EmailLogRecord {
  id: string;
  to: string;
  subject: string;
  body: string;
  sentAt: string;
}

export interface LoginResult {
  success: boolean;
  token?: string;
  isAdmin: boolean;
  email: string;
  nama: string;
  instansi?: string;
}

export interface AdminStatusResponse {
  adminEmail: string;
  passwordConfigured: boolean;
  managedByEnv: boolean;
  canSelfReset: boolean;
}

export class AuthApiError extends Error {
  code?: string;
  status?: number;

  constructor(message: string, code?: string, status?: number) {
    super(message);
    this.name = 'AuthApiError';
    this.code = code;
    this.status = status;
  }
}

// Keep signed session token in memory only (never in localStorage)
let currentAuthToken: string | null = null;

export function setAuthToken(token: string | null) {
  currentAuthToken = token;
}

export function clearAuthToken() {
  currentAuthToken = null;
}

export function getAuthHeaders(): Record<string, string> {
  return currentAuthToken ? { Authorization: `Bearer ${currentAuthToken}` } : {};
}

export async function apiJsonRequest<T>(url: string, options: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);

  try {
    const mergedHeaders: Record<string, string> = {
      ...getAuthHeaders(),
      ...((options.headers as Record<string, string>) || {}),
    };

    const res = await fetch(url, {
      ...options,
      credentials: 'include',
      headers: mergedHeaders,
      signal: controller.signal,
    });

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      throw new AuthApiError(
        'Server tidak mengembalikan respon JSON yang valid.',
        'invalid_server_response',
        res.status
      );
    }

    const data = await res.json();
    if (!res.ok) {
      throw new AuthApiError(
        data?.message || data?.error || 'Permintaan gagal.',
        data?.error,
        res.status
      );
    }

    return data as T;
  } catch (err: any) {
    if (err instanceof AuthApiError) throw err;
    if (err?.name === 'AbortError') {
      throw new AuthApiError('Koneksi ke server kehabisan waktu. Silakan coba lagi.', 'timeout', 408);
    }
    throw new AuthApiError(err?.message || 'Gagal menghubungi server.', 'network_error');
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function fetchCurrentSession(): Promise<LoginResult | null> {
  try {
    const res = await apiJsonRequest<{
      authenticated: boolean;
      token?: string;
      isAdmin?: boolean;
      email?: string;
      nama?: string;
      instansi?: string;
    }>('/api/auth/me');
    if (res.authenticated && res.email) {
      if (res.token) {
        setAuthToken(res.token);
      }
      return {
        success: true,
        token: res.token,
        isAdmin: Boolean(res.isAdmin),
        email: res.email,
        nama: res.nama || res.email,
        instansi: res.instansi,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function logoutServerSession(): Promise<void> {
  clearAuthToken();
  try {
    await apiJsonRequest('/api/auth/logout', { method: 'POST' });
  } catch {
    // Ignore logout network error
  }
}

export async function fetchAdminStatus(): Promise<AdminStatusResponse> {
  return apiJsonRequest<AdminStatusResponse>('/api/auth/admin-status');
}

export async function setupAdminPassword(
  password: string,
  confirmPassword: string
): Promise<LoginResult> {
  const result = await apiJsonRequest<LoginResult>('/api/auth/admin-setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: ADMIN_EMAIL,
      password,
      confirmPassword,
    }),
  });
  if (result.token) {
    setAuthToken(result.token);
  }
  return result;
}

export async function loginWithPassword(
  rawEmail: string,
  password: string
): Promise<LoginResult> {
  const emailTrimmed = rawEmail.trim().toLowerCase();
  if (!emailTrimmed) {
    throw new AuthApiError('Email wajib diisi.', 'invalid_input', 400);
  }
  if (!password) {
    throw new AuthApiError('Kata sandi wajib diisi.', 'password_required', 400);
  }

  const result = await apiJsonRequest<LoginResult>('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: emailTrimmed,
      password,
    }),
  });

  if (result.token) {
    setAuthToken(result.token);
  }
  return result;
}

export async function signupGuest(payload: {
  email: string;
  nama: string;
  instansi: string;
  tujuan?: string;
  password: string;
  confirmPassword?: string;
}): Promise<{ success: boolean; message: string }> {
  const emailTrimmed = payload.email.trim().toLowerCase();
  const namaTrimmed = payload.nama.trim();
  const instansiTrimmed = payload.instansi.trim();
  const tujuanTrimmed = (payload.tujuan || 'Peninjauan data lapangan / Umum').trim();

  if (!emailTrimmed || !namaTrimmed || !instansiTrimmed || !payload.password) {
    throw new AuthApiError(
      'Email, Nama, Instansi, dan Kata Sandi wajib diisi.',
      'invalid_input',
      400
    );
  }
  if (payload.password.length < 6) {
    throw new AuthApiError('Kata sandi minimal 6 karakter.', 'invalid_password', 400);
  }
  if (payload.confirmPassword !== undefined && payload.password !== payload.confirmPassword) {
    throw new AuthApiError('Konfirmasi kata sandi tidak cocok.', 'password_mismatch', 400);
  }

  return apiJsonRequest<{ success: boolean; message: string }>('/api/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: emailTrimmed,
      nama: namaTrimmed,
      instansi: instansiTrimmed,
      tujuan: tujuanTrimmed,
      password: payload.password,
    }),
  });
}

export async function requestPasswordReset(rawEmail: string): Promise<{
  success: boolean;
  email: string;
  delivery: 'smtp' | 'gateway';
  message: string;
}> {
  const emailTrimmed = rawEmail.trim().toLowerCase();
  if (!emailTrimmed) {
    throw new AuthApiError('Alamat email wajib diisi.', 'invalid_input', 400);
  }

  return apiJsonRequest('/api/auth/forgot-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: emailTrimmed }),
  });
}

export async function confirmPasswordReset(payload: {
  email: string;
  code: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ success: boolean; message: string }> {
  const emailTrimmed = payload.email.trim().toLowerCase();
  const codeTrimmed = payload.code.trim();

  if (!emailTrimmed || !codeTrimmed || !payload.newPassword) {
    throw new AuthApiError('Email, kode OTP, dan kata sandi baru wajib diisi.', 'invalid_input', 400);
  }
  if (payload.newPassword.length < 6) {
    throw new AuthApiError('Kata sandi baru minimal 6 karakter.', 'invalid_password', 400);
  }
  if (payload.newPassword !== payload.confirmPassword) {
    throw new AuthApiError('Konfirmasi kata sandi baru tidak cocok.', 'password_mismatch', 400);
  }

  return apiJsonRequest('/api/auth/reset-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: emailTrimmed,
      code: codeTrimmed,
      newPassword: payload.newPassword,
      confirmPassword: payload.confirmPassword,
    }),
  });
}

export async function fetchGuestsList(): Promise<GuestUserRecord[]> {
  return apiJsonRequest<GuestUserRecord[]>('/api/auth/guests-list');
}

export async function fetchEmailLogs(): Promise<EmailLogRecord[]> {
  return apiJsonRequest<EmailLogRecord[]>('/api/auth/email-logs');
}

export async function verifyGuestStatus(
  rawEmail: string,
  status: 'verified' | 'rejected'
): Promise<{ success: boolean; user: GuestUserRecord }> {
  return apiJsonRequest<{ success: boolean; user: GuestUserRecord }>('/api/auth/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: rawEmail.trim().toLowerCase(),
      status,
    }),
  });
}
