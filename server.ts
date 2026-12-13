import express, { Request, Response, NextFunction } from "express";
import path from "path";
import fs from "fs/promises";
import fsSync from "fs";
import crypto from "crypto";
import { DatabaseSync } from "node:sqlite";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";
import nodemailer from "nodemailer";
import { initializeApp as initializeFirebaseAdmin, getApp as getFirebaseAdminApp, getApps as getFirebaseAdminApps } from "firebase-admin/app";
import { getAuth as getFirebaseAdminAuth } from "firebase-admin/auth";
import firebaseAppletConfig from "./firebase-applet-config.json" with { type: "json" };

dotenv.config();

const firebaseAdminApp = getFirebaseAdminApps().length
  ? getFirebaseAdminApp()
  : initializeFirebaseAdmin({
      projectId: process.env.FIREBASE_PROJECT_ID || firebaseAppletConfig.projectId,
    });
const firebaseAdminAuth = getFirebaseAdminAuth(firebaseAdminApp);

const ADMIN_EMAIL = "stklimat.ppk@gmail.com";
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_COOLDOWN_MS = 30 * 1000;
const OTP_MAX_ATTEMPTS = 5;

const SESSION_SECRET =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString("hex");

// ==================== SQLite Database Setup ====================
const DB_PATH = path.join(process.cwd(), "klimatologi.db");
const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS admin_auth (
    email TEXT PRIMARY KEY,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS users (
    email TEXT PRIMARY KEY,
    nama TEXT NOT NULL,
    instansi TEXT NOT NULL,
    tujuan TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    verified_at TEXT
  );
  CREATE TABLE IF NOT EXISTS password_reset_otps (
    email TEXT PRIMARY KEY,
    otp_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_sent_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS email_logs (
    id TEXT PRIMARY KEY,
    to_email TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    sent_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS klimatologi (
    id TEXT PRIMARY KEY,
    tanggal TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

function generateDefaultData() {
  const data = [];
  const baseDate = new Date();
  baseDate.setDate(baseDate.getDate() - 30);

  for (let i = 0; i < 30; i++) {
    const currentDate = new Date(baseDate);
    currentDate.setDate(baseDate.getDate() + i);
    const dateString = currentDate.toISOString().split("T")[0];

    const isRainy = Math.random() < 0.4;
    const curahHujan = isRainy ? parseFloat((Math.random() * 25 + 1).toFixed(1)) : 0;
    const lamaPenyinaran = isRainy
      ? parseFloat((Math.random() * 3 + 1).toFixed(1))
      : parseFloat((Math.random() * 4 + 5).toFixed(1));
    const suhuMax = isRainy
      ? parseFloat((Math.random() * 2 + 29).toFixed(1))
      : parseFloat((Math.random() * 3 + 31).toFixed(1));
    const suhuMin = parseFloat((Math.random() * 2 + 22).toFixed(1));
    const suhuRerata = parseFloat(((suhuMax + suhuMin) / 2).toFixed(1));
    const kelembaban = isRainy
      ? Math.floor(Math.random() * 10 + 85)
      : Math.floor(Math.random() * 10 + 72);
    const kecepatanAngin = parseFloat((Math.random() * 8 + 4).toFixed(1));
    const hookAwal = parseFloat((Math.random() * 5 + 10).toFixed(1));
    const simulatedEvap = parseFloat((Math.random() * 3 + 2.5).toFixed(1));
    const hookAkhir = parseFloat((hookAwal + curahHujan - simulatedEvap).toFixed(1));
    const evaporasi = parseFloat((hookAwal - hookAkhir + curahHujan).toFixed(1));

    data.push({
      id: dateString,
      tanggal: dateString,
      lamaPenyinaran,
      suhuMax,
      suhuMin,
      suhuRerata,
      kelembaban,
      kecepatanAngin,
      curahHujan,
      evaporasi,
      hookAwal,
      hookAkhir,
      catatan: isRainy
        ? "Hujan sedang, kegiatan sadap karet terganggu di beberapa blok."
        : "Cerah, penyadapan berjalan lancar.",
    });
  }
  return data;
}

async function seedInitialKlimatologiIfEmpty() {
  const row = db.prepare("SELECT COUNT(*) AS cnt FROM klimatologi").get() as { cnt: number };
  if (row && row.cnt > 0) return;

  let records: any[] = [];
  const jsonPath = path.join(process.cwd(), "data-klimatologi.json");
  if (fsSync.existsSync(jsonPath)) {
    try {
      const raw = await fs.readFile(jsonPath, "utf-8");
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        records = parsed;
      }
    } catch {
      // ignore invalid seed json
    }
  }

  if (records.length === 0) {
    records = generateDefaultData();
  }

  const stmt = db.prepare(
    "INSERT OR IGNORE INTO klimatologi (id, tanggal, payload_json, updated_at) VALUES (?, ?, ?, ?)"
  );
  const nowIso = new Date().toISOString();
  for (const r of records) {
    const id = String(r.id || r.tanggal || "");
    const tanggal = String(r.tanggal || r.id || "");
    if (!id || !tanggal) continue;
    stmt.run(id, tanggal, JSON.stringify({ ...r, id, tanggal }), nowIso);
  }
}

// ==================== Crypto & Token Helpers ====================
function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, "hex");
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

function hashOtp(email: string, otp: string): string {
  return crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(`${email.toLowerCase()}:${otp}`)
    .digest("hex");
}

interface SessionPayload {
  email: string;
  isAdmin: boolean;
  nama: string;
  instansi?: string;
  iat: number;
  exp: number;
}

function signSessionToken(payload: Omit<SessionPayload, "iat" | "exp">): string {
  const now = Date.now();
  const fullPayload: SessionPayload = {
    ...payload,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(encoded)
    .digest("base64url");

  try {
    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }
    const decoded = JSON.parse(Buffer.from(encoded, "base64url").toString("utf-8")) as SessionPayload;
    if (!decoded || typeof decoded.email !== "string" || typeof decoded.exp !== "number") {
      return null;
    }
    if (Date.now() > decoded.exp) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

// ==================== SMTP Mail Helper ====================
let mailTransporter: nodemailer.Transporter | false | null = null;

function getMailTransporter(): nodemailer.Transporter | false {
  if (mailTransporter === null) {
    let host = process.env.SMTP_HOST;
    const port = process.env.SMTP_PORT ? parseInt(process.env.SMTP_PORT, 10) : 587;
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;

    if (host && user && pass) {
      host = host.trim();
      if (host.includes("@")) {
        host = host.replace(/@/g, ".");
      }
      mailTransporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass },
      });
      console.log(`SMTP Mail Transporter initialized at ${host}:${port}`);
    } else {
      mailTransporter = false;
    }
  }
  return mailTransporter;
}

async function sendActualEmail(to: string, subject: string, text: string): Promise<boolean> {
  try {
    const transporter = getMailTransporter();
    if (transporter) {
      const from =
        process.env.SMTP_FROM ||
        `"SiKlimat Sembawa" <${process.env.SMTP_USER || "no-reply@klimatologisembawa.id"}>`;
      await transporter.sendMail({ from, to, subject, text });
      return true;
    }
  } catch (err) {
    console.error(`Failed to send real email to ${to}:`, err);
  }
  return false;
}

function insertEmailLog(to: string, subject: string, body: string) {
  const id = `log_${Date.now()}_${crypto.randomInt(100, 999)}`;
  db.prepare(
    "INSERT INTO email_logs (id, to_email, subject, body, sent_at) VALUES (?, ?, ?, ?, ?)"
  ).run(id, to, subject, body, new Date().toISOString());
}

// ==================== Express App Setup ====================
const app = express();
const PORT = 3000;

// Strict same-origin / host-matched CORS (no wildcard '*' on authenticated endpoints)
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const hostHeader = (req.headers["x-forwarded-host"] || req.headers.host || "").toString().split(",")[0].trim();
  if (origin && hostHeader) {
    try {
      const parsedOrigin = new URL(origin);
      if (parsedOrigin.host === hostHeader) {
        res.header("Access-Control-Allow-Origin", origin);
        res.header("Access-Control-Allow-Credentials", "true");
        res.header("Vary", "Origin");
      }
    } catch {
      // ignore invalid origin
    }
  }
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept, Authorization");
  if (req.method === "OPTIONS") {
    return res.sendStatus(200);
  }
  next();
});

app.use(express.json({ limit: "1mb" }));

const SESSION_COOKIE_NAME = "siklimat_session";

function getCookieValue(req: Request, name: string): string | null {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const idx = pair.indexOf("=");
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === name) {
      try {
        return decodeURIComponent(pair.slice(idx + 1).trim());
      } catch {
        return pair.slice(idx + 1).trim();
      }
    }
  }
  return null;
}

function setSessionCookie(req: Request, res: Response, token: string) {
  const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "HttpOnly",
    "Path=/",
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    isHttps ? "SameSite=None; Secure" : "SameSite=Lax",
  ];
  res.setHeader("Set-Cookie", parts.join("; "));
}

function clearSessionCookie(req: Request, res: Response) {
  const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "HttpOnly",
    "Path=/",
    "Max-Age=0",
    isHttps ? "SameSite=None; Secure" : "SameSite=Lax",
  ];
  res.setHeader("Set-Cookie", parts.join("; "));
}

interface AuthenticatedRequest extends Request {
  session?: SessionPayload;
}

async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  const headerToken = authHeader && authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
  const cookieToken = getCookieValue(req, SESSION_COOKIE_NAME);
  const token = headerToken || cookieToken;
  if (!token) {
    return res.status(401).json({ error: "unauthorized", message: "Autentikasi diperlukan." });
  }
  const payload = verifySessionToken(token);
  if (payload) {
    req.session = payload;
    return next();
  }

  try {
    const decoded = await firebaseAdminAuth.verifyIdToken(token);
    if (!decoded.email || !decoded.email_verified) {
      return res.status(403).json({ error: "unverified_email", message: "Email akun belum terverifikasi." });
    }
    const emailLower = decoded.email.toLowerCase();
    if (emailLower === ADMIN_EMAIL) {
      req.session = {
        email: ADMIN_EMAIL,
        isAdmin: true,
        nama: decoded.name || "Administrator Klimatologi",
        iat: Date.now(),
        exp: Date.now() + SESSION_TTL_MS,
      };
      return next();
    }
    const userRow = db
      .prepare("SELECT email, nama, instansi, status FROM users WHERE email = ?")
      .get(emailLower) as { email: string; nama: string; instansi: string; status: string } | undefined;
    if (userRow?.status === "verified" || req.originalUrl.startsWith("/api/gemini/chat")) {
      req.session = {
        email: emailLower,
        isAdmin: false,
        nama: userRow?.nama || decoded.name || emailLower,
        instansi: userRow?.instansi,
        iat: Date.now(),
        exp: Date.now() + SESSION_TTL_MS,
      };
      return next();
    }
    return res.status(403).json({ error: "forbidden", message: "Akun belum diverifikasi oleh Administrator." });
  } catch {
    return res.status(401).json({ error: "invalid_token", message: "Sesi telah berakhir. Silakan login kembali." });
  }
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.session?.isAdmin) {
    return res.status(403).json({ error: "forbidden", message: "Hanya Administrator yang memiliki akses ini." });
  }
  next();
}

// ==================== Auth Routes ====================
app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/auth/admin-status", (_req, res) => {
  const envPassword = process.env.ADMIN_PASSWORD?.trim();
  const managedByEnv = Boolean(envPassword);
  const existingAdmin = db
    .prepare("SELECT email FROM admin_auth WHERE email = ?")
    .get(ADMIN_EMAIL) as { email: string } | undefined;
  const passwordConfigured = managedByEnv || Boolean(existingAdmin);

  res.json({
    adminEmail: ADMIN_EMAIL,
    passwordConfigured,
    managedByEnv,
    canSelfReset: false,
  });
});

app.post("/api/auth/admin-setup", (req, res) => {
  try {
    const envPassword = process.env.ADMIN_PASSWORD?.trim();
    if (envPassword) {
      return res.status(403).json({
        error: "managed_by_env",
        message: "Kata sandi Admin dikelola oleh environment variable server (ADMIN_PASSWORD).",
      });
    }

    const { email, password, confirmPassword } = req.body || {};
    const emailTrimmed = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (emailTrimmed !== ADMIN_EMAIL) {
      return res.status(400).json({ error: "invalid_email", message: `Email admin harus ${ADMIN_EMAIL}.` });
    }
    if (typeof password !== "string" || password.length < 6) {
      return res.status(400).json({ error: "invalid_password", message: "Kata sandi minimal 6 karakter." });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ error: "password_mismatch", message: "Konfirmasi kata sandi tidak cocok." });
    }

    const hash = hashPassword(password);
    const result = db
      .prepare("INSERT OR IGNORE INTO admin_auth (email, password_hash, created_at) VALUES (?, ?, ?)")
      .run(ADMIN_EMAIL, hash, new Date().toISOString());

    if (result.changes === 0) {
      return res.status(403).json({
        error: "already_configured",
        message: "Kata sandi Admin sudah pernah diatur. Silakan login menggunakan kata sandi Anda.",
      });
    }

    const token = signSessionToken({
      email: ADMIN_EMAIL,
      isAdmin: true,
      nama: "Administrator Klimatologi",
    });

    setSessionCookie(req, res, token);

    res.status(201).json({
      success: true,
      token,
      isAdmin: true,
      email: ADMIN_EMAIL,
      nama: "Administrator Klimatologi",
    });
  } catch (err: any) {
    res.status(500).json({ error: "server_error", message: err?.message || "Gagal mengatur sandi admin." });
  }
});

app.post("/api/auth/signup", async (req, res) => {
  try {
    const { email, nama, instansi, tujuan, password } = req.body || {};
    if (
      typeof email !== "string" ||
      typeof nama !== "string" ||
      typeof instansi !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !nama.trim() ||
      !instansi.trim() ||
      !password
    ) {
      return res.status(400).json({ error: "invalid_input", message: "Email, Nama, Instansi, dan Kata Sandi wajib diisi." });
    }

    const emailTrimmed = email.trim().toLowerCase();
    if (!isValidEmail(emailTrimmed)) {
      return res.status(400).json({ error: "invalid_email", message: "Format alamat email tidak valid." });
    }
    if (emailTrimmed === ADMIN_EMAIL) {
      return res.status(400).json({ error: "admin_email", message: "Email ini adalah email Admin dan tidak membutuhkan registrasi tamu." });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: "invalid_password", message: "Kata sandi minimal 6 karakter." });
    }

    const existingUser = db
      .prepare("SELECT email, status FROM users WHERE email = ?")
      .get(emailTrimmed) as { email: string; status: string } | undefined;

    if (existingUser) {
      if (existingUser.status === "verified") {
        return res.status(400).json({
          error: "already_verified",
          message: "Email sudah terdaftar dan berstatus Aktif. Silakan langsung masuk dengan kata sandi Anda.",
        });
      }
      if (existingUser.status === "pending") {
        return res.status(400).json({
          error: "pending",
          message: `Registrasi Anda sedang menunggu verifikasi oleh Admin (${ADMIN_EMAIL}).`,
        });
      }
      return res.status(400).json({
        error: "rejected",
        message: "Permohonan registrasi sebelumnya untuk email ini ditolak oleh admin.",
      });
    }

    const cleanNama = nama.trim().slice(0, 120);
    const cleanInstansi = instansi.trim().slice(0, 180);
    const cleanTujuan = (typeof tujuan === "string" && tujuan.trim() ? tujuan.trim() : "Peninjauan data lapangan / Umum").slice(0, 500);
    const passwordHash = hashPassword(password);
    const nowIso = new Date().toISOString();

    db.prepare(
      "INSERT INTO users (email, nama, instansi, tujuan, password_hash, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)"
    ).run(emailTrimmed, cleanNama, cleanInstansi, cleanTujuan, passwordHash, nowIso);

    const subject = `[DIREKTUR VERIFIKASI] Permohonan Registrasi Tamu Baru: ${cleanNama}`;
    const body = `Halo Admin STASIUN KLIMATOLOGI,\n\nPengunjung atas nama ${cleanNama} (${cleanInstansi}) telah mendaftar dengan email: ${emailTrimmed}.\n\nTujuan Akses: ${cleanTujuan}\n\nRegistrasi saat ini berstatus PENDING. Silakan lakukan verifikasi dan aktivasi akun tamu ini di panel Admin Keamanan agar ybs dapat masuk ke aplikasi.`;

    insertEmailLog(ADMIN_EMAIL, subject, body);
    await sendActualEmail(ADMIN_EMAIL, subject, body);

    res.status(201).json({
      success: true,
      message: `Registrasi berstatus pending tersimpan. Permohonan verifikasi telah dikirimkan ke admin (${ADMIN_EMAIL}).`,
    });
  } catch (err: any) {
    res.status(500).json({ error: "server_error", message: err?.message || "Registrasi gagal." });
  }
});

app.post("/api/auth/login", (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (typeof email !== "string" || !email.trim()) {
      return res.status(400).json({ error: "invalid_input", message: "Email wajib diisi." });
    }
    if (typeof password !== "string" || !password) {
      return res.status(400).json({ error: "password_required", message: "Kata sandi wajib diisi." });
    }

    const emailTrimmed = email.trim().toLowerCase();

    if (emailTrimmed === ADMIN_EMAIL) {
      const envPass = process.env.ADMIN_PASSWORD?.trim();
      if (envPass) {
        const expectedBuf = Buffer.from(envPass, "utf-8");
        const suppliedBuf = Buffer.from(password, "utf-8");
        const isValid =
          expectedBuf.length === suppliedBuf.length &&
          crypto.timingSafeEqual(expectedBuf, suppliedBuf);
        if (!isValid) {
          return res.status(401).json({ error: "invalid_credentials", message: "Kata sandi Admin salah." });
        }
      } else {
        const adminRow = db
          .prepare("SELECT password_hash FROM admin_auth WHERE email = ?")
          .get(ADMIN_EMAIL) as { password_hash: string } | undefined;

        if (!adminRow) {
          return res.status(428).json({
            error: "admin_setup_required",
            message: "Kata sandi Admin belum diatur. Silakan buat kata sandi Admin pertama kali.",
          });
        }
        if (!verifyPassword(password, adminRow.password_hash)) {
          return res.status(401).json({ error: "invalid_credentials", message: "Kata sandi Admin salah." });
        }
      }

      const token = signSessionToken({
        email: ADMIN_EMAIL,
        isAdmin: true,
        nama: "Administrator Klimatologi",
      });

      setSessionCookie(req, res, token);

      return res.json({
        success: true,
        token,
        isAdmin: true,
        email: ADMIN_EMAIL,
        nama: "Administrator Klimatologi",
      });
    }

    const user = db
      .prepare("SELECT email, nama, instansi, password_hash, status FROM users WHERE email = ?")
      .get(emailTrimmed) as
      | { email: string; nama: string; instansi: string; password_hash: string; status: string }
      | undefined;

    if (!user) {
      return res.status(404).json({
        error: "not_found",
        message: "Email ini belum terdaftar. Silakan lakukan 'Registrasi Tamu Baru' terlebih dahulu.",
      });
    }

    if (!verifyPassword(password, user.password_hash)) {
      return res.status(401).json({
        error: "invalid_credentials",
        message: "Kata sandi salah. Gunakan fitur 'Lupa Kata Sandi' jika Anda lupa.",
      });
    }

    if (user.status === "pending") {
      return res.status(403).json({
        error: "pending",
        message: `Akses ditolak. Email Anda belum diverifikasi oleh admin (${ADMIN_EMAIL}).`,
      });
    }

    if (user.status === "rejected") {
      return res.status(403).json({
        error: "rejected",
        message: "Akses ditolak. Mohon maaf, permohonan registrasi untuk email ini ditolak oleh stasiun admin.",
      });
    }

    const token = signSessionToken({
      email: user.email,
      isAdmin: false,
      nama: user.nama,
      instansi: user.instansi,
    });

    setSessionCookie(req, res, token);

    res.json({
      success: true,
      token,
      isAdmin: false,
      email: user.email,
      nama: user.nama,
      instansi: user.instansi,
    });
  } catch (err: any) {
    res.status(500).json({ error: "server_error", message: err?.message || "Gagal login." });
  }
});

app.get("/api/auth/me", (req, res) => {
  const authHeader = req.headers.authorization;
  const headerToken = authHeader && authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
  const cookieToken = getCookieValue(req, SESSION_COOKIE_NAME);
  const token = headerToken || cookieToken;
  if (!token) {
    return res.json({ authenticated: false });
  }
  const payload = verifySessionToken(token);
  if (!payload) {
    return res.json({ authenticated: false });
  }
  if (!payload.isAdmin) {
    const userRow = db
      .prepare("SELECT email, nama, instansi, status FROM users WHERE email = ?")
      .get(payload.email) as { email: string; nama: string; instansi: string; status: string } | undefined;
    if (!userRow || userRow.status !== "verified") {
      clearSessionCookie(req, res);
      return res.json({ authenticated: false });
    }
    return res.json({
      authenticated: true,
      token,
      isAdmin: false,
      email: userRow.email,
      nama: userRow.nama,
      instansi: userRow.instansi,
    });
  }
  return res.json({
    authenticated: true,
    token,
    isAdmin: true,
    email: payload.email,
    nama: payload.nama,
    instansi: payload.instansi,
  });
});

app.post("/api/auth/logout", (req, res) => {
  clearSessionCookie(req, res);
  res.json({ success: true });
});

app.post("/api/auth/forgot-password", async (req, res) => {
  try {
    const { email } = req.body || {};
    if (typeof email !== "string" || !email.trim()) {
      return res.status(400).json({ error: "invalid_input", message: "Alamat email wajib diisi." });
    }

    const emailTrimmed = email.trim().toLowerCase();
    if (!isValidEmail(emailTrimmed)) {
      return res.status(400).json({ error: "invalid_email", message: "Format alamat email tidak valid." });
    }
    if (emailTrimmed === ADMIN_EMAIL) {
      return res.status(403).json({
        error: "admin_not_allowed",
        message: "Reset sandi OTP hanya berlaku untuk akun tamu. Sandi Admin dikelola via environment/konfigurasi server.",
      });
    }

    const user = db
      .prepare("SELECT email, nama, status FROM users WHERE email = ?")
      .get(emailTrimmed) as { email: string; nama: string; status: string } | undefined;

    if (!user) {
      return res.status(404).json({
        error: "not_found",
        message: "Email tamu tidak ditemukan. Pastikan Anda sudah mendaftar terlebih dahulu.",
      });
    }

    const existingOtp = db
      .prepare("SELECT last_sent_at FROM password_reset_otps WHERE email = ?")
      .get(emailTrimmed) as { last_sent_at: number } | undefined;

    const now = Date.now();
    if (existingOtp && now - existingOtp.last_sent_at < OTP_COOLDOWN_MS) {
      const waitSec = Math.ceil((OTP_COOLDOWN_MS - (now - existingOtp.last_sent_at)) / 1000);
      return res.status(429).json({
        error: "rate_limited",
        message: `Mohon tunggu ${waitSec} detik sebelum meminta kode OTP baru.`,
      });
    }

    const otpCode = crypto.randomInt(100000, 1000000).toString();
    const otpHash = hashOtp(emailTrimmed, otpCode);
    const expiresAt = now + OTP_TTL_MS;

    db.prepare(
      `INSERT INTO password_reset_otps (email, otp_hash, expires_at, attempts, last_sent_at)
       VALUES (?, ?, ?, 0, ?)
       ON CONFLICT(email) DO UPDATE SET
         otp_hash = excluded.otp_hash,
         expires_at = excluded.expires_at,
         attempts = 0,
         last_sent_at = excluded.last_sent_at`
    ).run(emailTrimmed, otpHash, expiresAt, now);

    const subject = "[SIKLIMAT SEMBAWA] Kode OTP Reset Kata Sandi Akun Tamu";
    const emailBody = `Halo ${user.nama},\n\nAnda menerima email ini karena ada permintaan pengaturan ulang kata sandi untuk akun SiKlimat Sembawa Anda (${emailTrimmed}).\n\nKode OTP Verifikasi Anda: ${otpCode}\n\nKode ini berlaku selama 10 menit dan hanya boleh digunakan satu kali. Jangan bagikan kode ini kepada siapa pun.\n\nJika Anda tidak merasa mengajukan permintaan ini, abaikan email ini.\n\nSalam,\nStasiun Klimatologi Sembawa • Pusat Penelitian Karet`;

    const smtpSent = await sendActualEmail(emailTrimmed, subject, emailBody);
    const loggedBody = smtpSent
      ? `Kode OTP 6 digit telah dikirimkan ke ${emailTrimmed} melalui SMTP server (berlaku 10 menit).`
      : emailBody;
    insertEmailLog(emailTrimmed, subject, loggedBody);

    res.json({
      success: true,
      email: emailTrimmed,
      delivery: smtpSent ? "smtp" : "gateway",
      message: smtpSent
        ? `Kode OTP 6 digit telah dikirim ke email ${emailTrimmed}. Silakan cek kotak masuk atau folder spam Anda.`
        : `Kode OTP 6 digit untuk ${emailTrimmed} telah dibuat dan dicatat pada Log Mail Gateway Admin (SMTP belum dikonfigurasi pada Secrets).`,
    });
  } catch (err: any) {
    res.status(500).json({ error: "server_error", message: err?.message || "Gagal mengirim kode OTP." });
  }
});

app.post("/api/auth/reset-password", async (req, res) => {
  try {
    const { email, code, newPassword, confirmPassword } = req.body || {};
    if (
      typeof email !== "string" ||
      typeof code !== "string" ||
      typeof newPassword !== "string" ||
      typeof confirmPassword !== "string" ||
      !email.trim() ||
      !code.trim() ||
      !newPassword
    ) {
      return res.status(400).json({
        error: "invalid_input",
        message: "Email, kode OTP, dan kata sandi baru wajib diisi.",
      });
    }

    const emailTrimmed = email.trim().toLowerCase();
    const codeTrimmed = code.trim();

    if (emailTrimmed === ADMIN_EMAIL) {
      return res.status(403).json({ error: "admin_not_allowed", message: "Tidak berlaku untuk akun Admin." });
    }
    if (!/^\d{6}$/.test(codeTrimmed)) {
      return res.status(400).json({ error: "invalid_otp", message: "Kode OTP harus berupa 6 digit angka." });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: "invalid_password", message: "Kata sandi baru minimal 6 karakter." });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ error: "password_mismatch", message: "Konfirmasi kata sandi baru tidak cocok." });
    }

    const otpRow = db
      .prepare("SELECT otp_hash, expires_at, attempts FROM password_reset_otps WHERE email = ?")
      .get(emailTrimmed) as { otp_hash: string; expires_at: number; attempts: number } | undefined;

    if (!otpRow) {
      return res.status(400).json({
        error: "otp_not_found",
        message: "Kode OTP belum diminta atau sudah digunakan. Silakan minta kode OTP baru.",
      });
    }

    if (Date.now() > otpRow.expires_at) {
      db.prepare("DELETE FROM password_reset_otps WHERE email = ?").run(emailTrimmed);
      return res.status(400).json({
        error: "otp_expired",
        message: "Kode OTP telah kedaluwarsa. Silakan minta kode OTP baru.",
      });
    }

    if (otpRow.attempts >= OTP_MAX_ATTEMPTS) {
      db.prepare("DELETE FROM password_reset_otps WHERE email = ?").run(emailTrimmed);
      return res.status(429).json({
        error: "otp_locked",
        message: "Terlalu banyak percobaan OTP gagal. Silakan minta kode OTP baru.",
      });
    }

    const suppliedHash = hashOtp(emailTrimmed, codeTrimmed);
    const suppliedBuf = Buffer.from(suppliedHash, "hex");
    const storedBuf = Buffer.from(otpRow.otp_hash, "hex");
    const matches =
      suppliedBuf.length === storedBuf.length &&
      crypto.timingSafeEqual(suppliedBuf, storedBuf);

    if (!matches) {
      const nextAttempts = otpRow.attempts + 1;
      db.prepare("UPDATE password_reset_otps SET attempts = ? WHERE email = ?").run(nextAttempts, emailTrimmed);
      return res.status(400).json({
        error: "invalid_otp",
        message: `Kode OTP salah. Sisa percobaan: ${Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts)}.`,
      });
    }

    const newHash = hashPassword(newPassword);
    const updateRes = db
      .prepare("UPDATE users SET password_hash = ? WHERE email = ?")
      .run(newHash, emailTrimmed);

    db.prepare("DELETE FROM password_reset_otps WHERE email = ?").run(emailTrimmed);

    if (updateRes.changes === 0) {
      return res.status(404).json({ error: "not_found", message: "Akun tamu tidak ditemukan." });
    }

    const subject = "[SIKLIMAT SEMBAWA] Kata Sandi Akun Tamu Berhasil Diubah";
    const body = `Halo,\n\nKata sandi untuk akun SiKlimat Sembawa Anda (${emailTrimmed}) baru saja berhasil diubah melalui verifikasi OTP.\n\nJika Anda tidak melakukan perubahan ini, segera hubungi Admin (${ADMIN_EMAIL}).`;
    insertEmailLog(emailTrimmed, subject, body);
    await sendActualEmail(emailTrimmed, subject, body);

    res.json({
      success: true,
      message: "Kata sandi berhasil diperbarui. Silakan masuk menggunakan kata sandi baru Anda.",
    });
  } catch (err: any) {
    res.status(500).json({ error: "server_error", message: err?.message || "Gagal mereset kata sandi." });
  }
});

app.get("/api/auth/guests-list", requireAuth, requireAdmin, (_req, res) => {
  try {
    const rows = db
      .prepare(
        "SELECT email, nama, instansi, tujuan, status, created_at AS createdAt, verified_at AS verifiedAt FROM users WHERE email != ? ORDER BY created_at DESC"
      )
      .all(ADMIN_EMAIL);
    res.json(rows);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Gagal mengambil daftar tamu." });
  }
});

app.get("/api/auth/email-logs", requireAuth, requireAdmin, (_req, res) => {
  try {
    const rows = db
      .prepare(
        "SELECT id, to_email AS \"to\", subject, body, sent_at AS sentAt FROM email_logs ORDER BY sent_at DESC LIMIT 100"
      )
      .all();
    res.json(rows);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Gagal mengambil log email." });
  }
});

app.post("/api/auth/verify", requireAuth, requireAdmin, async (req, res) => {
  try {
    const { email, status } = req.body || {};
    if (typeof email !== "string" || !["verified", "rejected"].includes(status)) {
      return res.status(400).json({ error: "Email dan status valid wajib dikirimkan." });
    }

    const emailTrimmed = email.trim().toLowerCase();
    const user = db
      .prepare("SELECT email, nama, instansi, tujuan, status, created_at FROM users WHERE email = ?")
      .get(emailTrimmed) as any;

    if (!user) {
      return res.status(404).json({ error: "Pengunjung tidak ditemukan." });
    }

    const verifiedAt = status === "verified" ? new Date().toISOString() : null;
    db.prepare("UPDATE users SET status = ?, verified_at = ? WHERE email = ?").run(
      status,
      verifiedAt,
      emailTrimmed
    );

    const subject =
      status === "verified"
        ? "[SIKLIMAT SEMBAWA] Permohonan Akses Data Klimatologi Anda Telah DISETUJUI"
        : "[SIKLIMAT SEMBAWA] Permohonan Akses Data Klimatologi Anda DITOLAK";
    const body =
      status === "verified"
        ? `Halo ${user.nama},\n\nPermohonan pendaftaran akses Anda untuk Sistem SiKlimat Sembawa telah DISETUJUI oleh Administrator.\n\nSekarang Anda dapat masuk menggunakan email (${user.email}) dan kata sandi yang Anda daftarkan.`
        : `Halo ${user.nama},\n\nMohon maaf, permohonan pendaftaran akses Anda untuk Sistem SiKlimat Sembawa (${user.email}) saat ini DITOLAK oleh Administrator.\n\nSilakan hubungi ${ADMIN_EMAIL} untuk informasi lebih lanjut.`;

    insertEmailLog(user.email, subject, body);
    await sendActualEmail(user.email, subject, body);

    res.json({
      success: true,
      user: {
        email: user.email,
        nama: user.nama,
        instansi: user.instansi,
        tujuan: user.tujuan,
        status,
        createdAt: user.created_at,
        verifiedAt: verifiedAt || undefined,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Gagal memperbarui verifikasi tamu." });
  }
});

// ==================== Klimatologi Data Routes ====================
function readAllKlimatologiRecords(): any[] {
  const rows = db
    .prepare("SELECT payload_json FROM klimatologi ORDER BY tanggal DESC")
    .all() as Array<{ payload_json: string }>;
  return rows.map((r) => JSON.parse(r.payload_json));
}

app.get("/api/klimatologi", requireAuth, (_req, res) => {
  try {
    res.json(readAllKlimatologiRecords());
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Gagal membaca data klimatologi." });
  }
});

app.post("/api/klimatologi", requireAuth, requireAdmin, (req, res) => {
  try {
    const record = req.body;
    if (!record || typeof record.tanggal !== "string" || !record.tanggal.trim()) {
      return res.status(400).json({ error: "Tanggal wajib diisi" });
    }

    const tanggal = record.tanggal.trim();
    const parseField = (val: any): number | string => {
      if (val === undefined || val === null || val === "" || val === "-" || val === "null" || val === "undefined") {
        return "-";
      }
      const num = typeof val === "number" ? val : parseFloat(val);
      return Number.isNaN(num) ? "-" : num;
    };

    const suhuMax = parseField(record.suhuMax);
    const suhuMin = parseField(record.suhuMin);
    let suhuRerata = parseField(record.suhuRerata);
    if (suhuRerata === "-" && typeof suhuMax === "number" && typeof suhuMin === "number") {
      suhuRerata = parseFloat(((suhuMax + suhuMin) / 2).toFixed(1));
    }

    const curahHujan = parseField(record.curahHujan);
    let evaporasi = parseField(record.evaporasi);
    const hookAwal = record.hookAwal !== undefined ? parseField(record.hookAwal) : undefined;
    const hookAkhir = record.hookAkhir !== undefined ? parseField(record.hookAkhir) : undefined;

    const anemometerAwal = record.anemometerAwal !== undefined ? parseField(record.anemometerAwal) : undefined;
    const anemometerAkhir = record.anemometerAkhir !== undefined ? parseField(record.anemometerAkhir) : undefined;
    const bolaKering = record.bolaKering !== undefined ? parseField(record.bolaKering) : undefined;
    const bolaBasah = record.bolaBasah !== undefined ? parseField(record.bolaBasah) : undefined;

    const bolaKeringPagi = record.bolaKeringPagi !== undefined ? parseField(record.bolaKeringPagi) : undefined;
    const bolaBasahPagi = record.bolaBasahPagi !== undefined ? parseField(record.bolaBasahPagi) : undefined;
    const bolaKeringSiang = record.bolaKeringSiang !== undefined ? parseField(record.bolaKeringSiang) : undefined;
    const bolaBasahSiang = record.bolaBasahSiang !== undefined ? parseField(record.bolaBasahSiang) : undefined;
    const bolaKeringSore = record.bolaKeringSore !== undefined ? parseField(record.bolaKeringSore) : undefined;
    const bolaBasahSore = record.bolaBasahSore !== undefined ? parseField(record.bolaBasahSore) : undefined;

    let kelembabanPagi = record.kelembabanPagi !== undefined ? parseField(record.kelembabanPagi) : undefined;
    let kelembabanSiang = record.kelembabanSiang !== undefined ? parseField(record.kelembabanSiang) : undefined;
    let kelembabanSore = record.kelembabanSore !== undefined ? parseField(record.kelembabanSore) : undefined;

    if (typeof hookAwal === "number" && typeof hookAkhir === "number") {
      const chNum = typeof curahHujan === "number" ? curahHujan : 0;
      evaporasi = parseFloat((hookAwal - hookAkhir + chNum).toFixed(2));
    }

    let kecepatanAngin = parseField(record.kecepatanAngin);
    if (typeof anemometerAwal === "number" && typeof anemometerAkhir === "number") {
      const diff = anemometerAkhir >= anemometerAwal ? anemometerAkhir - anemometerAwal : 0;
      kecepatanAngin = parseFloat((diff / 24).toFixed(2));
    }

    const calcRH = (tDry?: number, tWet?: number): number | undefined => {
      if (tDry !== undefined && tWet !== undefined && tDry >= tWet && tDry > 0) {
        const eSw = 6.112 * Math.exp((17.67 * tWet) / (tWet + 243.5));
        const e = eSw - 0.668 * (1 + 0.00115 * tWet) * (tDry - tWet);
        const eSd = 6.112 * Math.exp((17.67 * tDry) / (tDry + 243.5));
        return Math.max(0, Math.min(100, Math.round((e / eSd) * 100)));
      }
      return undefined;
    };

    if (typeof bolaKeringPagi === "number" && typeof bolaBasahPagi === "number") {
      const calPagi = calcRH(bolaKeringPagi, bolaBasahPagi);
      if (calPagi !== undefined) kelembabanPagi = calPagi;
    }
    if (typeof bolaKeringSiang === "number" && typeof bolaBasahSiang === "number") {
      const calSiang = calcRH(bolaKeringSiang, bolaBasahSiang);
      if (calSiang !== undefined) kelembabanSiang = calSiang;
    }
    if (typeof bolaKeringSore === "number" && typeof bolaBasahSore === "number") {
      const calSore = calcRH(bolaKeringSore, bolaBasahSore);
      if (calSore !== undefined) kelembabanSore = calSore;
    }

    let kelembaban = parseField(record.kelembaban);
    if (
      (typeof kelembabanPagi === "number" && kelembabanPagi > 0) ||
      (typeof kelembabanSiang === "number" && kelembabanSiang > 0) ||
      (typeof kelembabanSore === "number" && kelembabanSore > 0)
    ) {
      let denom = 0;
      let sum = 0;
      if (typeof kelembabanPagi === "number" && kelembabanPagi > 0) { sum += kelembabanPagi; denom += 1; }
      if (typeof kelembabanSiang === "number" && kelembabanSiang > 0) { sum += kelembabanSiang; denom += 1; }
      if (typeof kelembabanSore === "number" && kelembabanSore > 0) { sum += kelembabanSore; denom += 1; }
      if (denom > 0) kelembaban = Math.round(sum / denom);
    } else if (typeof bolaKering === "number" && typeof bolaBasah === "number") {
      const legacyRH = calcRH(bolaKering, bolaBasah);
      if (legacyRH !== undefined) kelembaban = legacyRH;
    }

    const processedRecord = {
      id: tanggal,
      tanggal,
      lamaPenyinaran: parseField(record.lamaPenyinaran),
      suhuMax,
      suhuMin,
      suhuRerata,
      kelembaban,
      kecepatanAngin,
      curahHujan,
      evaporasi,
      hookAwal,
      hookAkhir,
      anemometerAwal,
      anemometerAkhir,
      bolaKering,
      bolaBasah,
      bolaKeringPagi,
      bolaBasahPagi,
      bolaKeringSiang,
      bolaBasahSiang,
      bolaKeringSore,
      bolaBasahSore,
      kelembabanPagi,
      kelembabanSiang,
      kelembabanSore,
      catatan: typeof record.catatan === "string" && record.catatan ? record.catatan : "-",
    };

    db.prepare(
      `INSERT INTO klimatologi (id, tanggal, payload_json, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         tanggal = excluded.tanggal,
         payload_json = excluded.payload_json,
         updated_at = excluded.updated_at`
    ).run(tanggal, tanggal, JSON.stringify(processedRecord), new Date().toISOString());

    res.status(201).json(processedRecord);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Gagal menyimpan data klimatologi." });
  }
});

app.post("/api/klimatologi/seed", requireAuth, requireAdmin, (_req, res) => {
  try {
    const sample = generateDefaultData().slice(0, 10);
    const stmt = db.prepare(
      `INSERT INTO klimatologi (id, tanggal, payload_json, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         payload_json = excluded.payload_json,
         updated_at = excluded.updated_at`
    );
    const nowIso = new Date().toISOString();
    for (const r of sample) {
      stmt.run(r.id, r.tanggal, JSON.stringify(r), nowIso);
    }
    res.json({ success: true, count: sample.length });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Gagal mengisi data contoh." });
  }
});

app.delete("/api/klimatologi", requireAuth, requireAdmin, (_req, res) => {
  try {
    db.prepare("DELETE FROM klimatologi").run();
    res.json({ success: true, message: "Semua data klimatologi berhasil dihapus" });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Gagal menghapus semua data." });
  }
});

app.delete("/api/klimatologi/:id", requireAuth, requireAdmin, (req, res) => {
  try {
    const id = String(req.params.id || "");
    db.prepare("DELETE FROM klimatologi WHERE id = ?").run(id);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Gagal menghapus data." });
  }
});

// ==================== Gemini AI Assistant Route ====================
app.post("/api/gemini/chat", requireAuth, async (req, res) => {
  try {
    const { message, history, records } = req.body || {};
    if (!message || typeof message !== "string") {
      return res.status(400).json({ error: "Pesan tidak boleh kosong" });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({
        error: "Kunci API Gemini (GEMINI_API_KEY) belum dikonfigurasi pada Settings > Secrets.",
      });
    }

    const sourceRecords =
      Array.isArray(records) && records.length > 0 ? records : readAllKlimatologiRecords();
    const recentRecords = [...sourceRecords]
      .sort((a: any, b: any) => String(b?.tanggal || "").localeCompare(String(a?.tanggal || "")))
      .slice(0, 7);

    const recordsText =
      recentRecords.length > 0
        ? recentRecords
            .map(
              (r: any) =>
                `- Tanggal: ${r.tanggal}, Penyinaran: ${r.lamaPenyinaran} jam, Suhu: ${r.suhuMin}°C s/d ${r.suhuMax}°C (Rata-rata: ${r.suhuRerata}°C), Kelembaban: ${r.kelembaban}%, Angin: ${r.kecepatanAngin} km/jam, Hujan: ${r.curahHujan} mm, Evaporasi: ${r.evaporasi} mm. Catatan: ${r.catatan || "-"}`
            )
            .join("\n")
        : "Belum ada data observasi klimatologi terbaru yang tersedia.";

    const systemInstruction = `Anda adalah Asisten Klimatologi cerdas untuk Stasiun Klimatologi Pusat Penelitian Karet (Puslit Karet), khususnya di Balai Penelitian Sembawa.
Tugas Anda adalah membantu peneliti, staf lapangan, dan petani karet dalam menganalisis data cuaca/klimatologi lapangan serta memberikan rekomendasi budidaya karet yang relevan.

Berikut adalah data pengamatan klimatologi lapangan terbaru (7 hari terakhir):
${recordsText}

Panduan memberikan tanggapan:
1. Berikan tanggapan yang profesional, informatif, ramah, dan solutif dalam Bahasa Indonesia yang baik dan benar.
2. Hubungkan analisis cuaca dengan aspek agronomis tanaman karet (Hevea brasiliensis).
3. Sebutkan data riil jika merujuk pada histori pengamatan di atas untuk mendukung argumen analisis klimatologi Anda.
4. Jawab pertanyaan umum klimatologi, pengisian evaporasi panci kelas A, atau saran agroklimatologi karet dengan nilai ilmiah praktis.`;

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });

    const formattedContents = [];
    if (Array.isArray(history)) {
      for (const turn of history) {
        if (turn && typeof turn.text === "string") {
          formattedContents.push({
            role: turn.role === "user" ? "user" : "model",
            parts: [{ text: turn.text }],
          });
        }
      }
    }
    formattedContents.push({ role: "user", parts: [{ text: message }] });

    const modelsToTry = ["gemini-3.5-flash", "gemini-3.1-flash-lite", "gemini-flash-latest"];
    let lastError: any = null;
    let responseText: string | undefined;

    for (const modelName of modelsToTry) {
      try {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: formattedContents,
          config: { systemInstruction, temperature: 0.7 },
        });
        if (response?.text) {
          responseText = response.text;
          break;
        }
      } catch (err: any) {
        lastError = err;
      }
    }

    if (!responseText) {
      const errorMessage = lastError?.message || JSON.stringify(lastError);
      if (
        errorMessage.includes("503") ||
        errorMessage.includes("UNAVAILABLE") ||
        errorMessage.includes("demand")
      ) {
        throw new Error(
          "Layanan model AI Google Gemini sedang mengalami lalu lintas padat secara global (503 Service Unavailable). Silakan coba beberapa saat lagi."
        );
      }
      throw lastError || new Error("Gagal memperoleh respon dari asisten Gemini.");
    }

    res.json({ text: responseText });
  } catch (err: any) {
    console.error("Gemini Error:", err);
    res.status(500).json({ error: err?.message || "Gagal mendapatkan analisis dari Asisten Gemini." });
  }
});

// Express 4/5 safe unmatched API handler
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Endpoint API tidak ditemukan (404)." });
});

app.use((err: any, _req: any, res: any, _next: any) => {
  console.error("Unhandled server error:", err);
  res.status(err?.status || 500).json({
    error: err?.name || "ServerError",
    message: err?.message || "Terjadi kesalahan internal pada server klimatologi.",
  });
});

async function startServer() {
  await seedInitialKlimatologiIfEmpty();

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.use((_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server Klimatologi berjalan di http://localhost:${PORT}`);
  });
}

startServer();
