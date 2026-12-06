import express from "express";
import crypto from "crypto";
import path from "path";
import fs from "fs/promises";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";
import nodemailer from "nodemailer";
import { initializeApp, getApps, getApp } from "firebase/app";
import {
  getFirestore,
  collection,
  getDocs,
  doc,
  setDoc,
  deleteDoc,
  getDoc,
  Firestore
} from "firebase/firestore/lite";

dotenv.config();

const ADMIN_EMAIL = "stklimat.ppk@gmail.com";
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 jam
const RESET_OTP_TTL_MS = 15 * 60 * 1000; // 15 menit
const RESET_COOLDOWN_MS = 60 * 1000; // 60 detik antar permintaan OTP
const MAX_RESET_ATTEMPTS = 5;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");

function isValidEmailFormat(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(secret, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifySecret(secret: string, storedHash?: string | null): boolean {
  if (!secret || !storedHash || !storedHash.includes(":")) return false;
  const [salt, keyHex] = storedHash.split(":");
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, "hex");
    const derivedBuf = crypto.scryptSync(secret, salt, keyBuf.length);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

function verifyPlainSecretConstantTime(input: string, expected: string): boolean {
  const inputHash = crypto.createHash("sha256").update(input).digest();
  const expectedHash = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(inputHash, expectedHash);
}

interface SessionPayload {
  email: string;
  isAdmin: boolean;
  nama: string;
  exp: number;
}

function signSessionToken(payload: Omit<SessionPayload, "exp">): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(fullPayload), "utf-8").toString("base64url");
  const signature = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(encodedPayload)
    .digest("base64url");
  return `${encodedPayload}.${signature}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  if (!token || !token.includes(".")) return null;
  const [encodedPayload, signature] = token.split(".");
  if (!encodedPayload || !signature) return null;

  const expectedSig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(encodedPayload)
    .digest("base64url");

  try {
    const sigBuf = Buffer.from(signature, "utf-8");
    const expBuf = Buffer.from(expectedSig, "utf-8");
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const decoded = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf-8")) as SessionPayload;
    if (!decoded || typeof decoded.email !== "string" || typeof decoded.exp !== "number") {
      return null;
    }
    if (decoded.exp <= Date.now()) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

function sanitizeUserForClient(user: any) {
  if (!user) return user;
  const {
    passwordHash,
    resetCodeHash,
    resetCodeExpiresAt,
    resetCodeRequestedAt,
    resetAttempts,
    ...safeFields
  } = user;
  return {
    ...safeFields,
    hasPassword: Boolean(passwordHash),
  };
}

function extractBearerToken(req: express.Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  return authHeader.slice(7).trim() || null;
}

function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
  const token = extractBearerToken(req);
  const payload = token ? verifySessionToken(token) : null;
  if (!payload) {
    return res.status(401).json({
      error: "unauthorized",
      message: "Sesi login Anda tidak valid atau telah berakhir. Silakan masuk kembali.",
    });
  }
  (req as any).authUser = payload;
  next();
}

function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
  requireAuth(req, res, () => {
    const authUser = (req as any).authUser as SessionPayload | undefined;
    if (!authUser?.isAdmin || authUser.email !== ADMIN_EMAIL) {
      return res.status(403).json({
        error: "forbidden",
        message: "Akses ditolak. Endpoint ini khusus Administrator.",
      });
    }
    next();
  });
}

// Lazy-loaded SMTP transporter to prevent crash if variables are not yet loaded
let mailTransporter: any = null;

function getMailTransporter() {
  if (mailTransporter === null) {
    let host = process.env.SMTP_HOST;
    const port = process.env.SMTP_PORT ? parseInt(process.env.SMTP_PORT) : 587;
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;

    if (host && user && pass) {
      // Auto-correct common typos where users might write smtp@gmail.com instead of smtp.gmail.com
      host = host.trim();
      if (host.includes("@")) {
        console.warn(`Warning: SMTP_HOST "${host}" contains '@'. Auto-correcting to use '.' instead.`);
        host = host.replace(/@/g, ".");
      }

      mailTransporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465, // true for 465, false for other ports (like 587)
        auth: {
          user,
          pass,
        },
      });
      console.log(`SMTP Mail Transporter initialized successfully at ${host}:${port}`);
    } else {
      console.log("SMTP environment variables not configured. Email notifications will run in simulation mode.");
      mailTransporter = false;
    }
  }
  return mailTransporter;
}

async function sendActualEmail(to: string, subject: string, text: string) {
  try {
    const transporter = getMailTransporter();
    if (transporter) {
      const from = process.env.SMTP_FROM || `"SiKlimat Sembawa" <${process.env.SMTP_USER || "no-reply@klimatologisembawa.id"}>`;
      await transporter.sendMail({
        from,
        to,
        subject,
        text,
      });
      console.log(`Successfully sent email notification to ${to}`);
      return true;
    }
  } catch (err) {
    console.error(`Failed to send real email to ${to}:`, err);
  }
  return false;
}

const app = express();
const PORT = 3000;

// Origin-scoped CORS for iframe & preview environments
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    const allowedOrigins = [
      process.env.APP_URL,
      "http://localhost:3000",
      "http://127.0.0.1:3000",
    ].filter(Boolean);

    let isAllowed = allowedOrigins.includes(origin);
    if (!isAllowed) {
      try {
        const parsed = new URL(origin);
        isAllowed =
          parsed.protocol === "https:" &&
          (parsed.hostname.endsWith(".run.app") ||
            parsed.hostname.endsWith(".aistudio.google.com") ||
            parsed.hostname.endsWith(".vercel.app"));
      } catch {
        isAllowed = false;
      }
    }

    if (isAllowed) {
      res.header("Access-Control-Allow-Origin", origin);
      res.header("Vary", "Origin");
    }
  }
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept, Authorization");
  if (req.method === "OPTIONS") {
    return res.sendStatus(200);
  }
  next();
});

app.use(express.json());

// Path to persist data
const DATA_FILE_PATH = path.join(process.cwd(), "data-klimatologi.json");

// Helper to generate realistic historical data
function generateDefaultData() {
  const data = [];
  const baseDate = new Date();
  baseDate.setDate(baseDate.getDate() - 30); // 30 days ago

  for (let i = 0; i < 30; i++) {
    const currentDate = new Date(baseDate);
    currentDate.setDate(baseDate.getDate() + i);
    const dateString = currentDate.toISOString().split("T")[0];

    // Seed variables with logical dependencies, e.g., rainy days have lower sun, lower max temp, high humidity
    const isRainy = Math.random() < 0.4; // 40% chance of rain in Sembawa rubber area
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

    // Evaporasi Panci Kelas A BMKG calculation helper:
    // If dry: Hook gauge difference (e.g. 10mm starting to 6.2mm = 3.8mm evaporation).
    // Let's create realistic hook values:
    const hookAwal = parseFloat((Math.random() * 5 + 10).toFixed(1)); // 10.0 - 15.0 mm
    // When it rains, level goes up, so hookAkhir can be higher or lower depending on (Evaporasi - CurahHujan)
    // Evaporation is typically 2.5 - 5.5 mm per day
    const simulatedEvap = parseFloat((Math.random() * 3 + 2.5).toFixed(1));
    // hookAwal - hookAkhir + curahHujan = evaporasi -> hookAkhir = hookAwal + curahHujan - evaporasi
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
      catatan: isRainy ? "Hujan sedang, kegiatan sadap karet terganggu di beberapa blok." : "Cerah, penyadapan berjalan lancar."
    });
  }

  return data;
}

// Lazy-loaded Firestore DB helper to prevent load-time crashes
let db: Firestore | null = null;
let firestoreDisabledDueToPermissions = false;

function handleFirestoreFailure(context: string, err: any) {
  const msg = String(err?.message || "");
  if (err?.code === "permission-denied" || /missing or insufficient permissions/i.test(msg)) {
    if (!firestoreDisabledDueToPermissions) {
      firestoreDisabledDueToPermissions = true;
      console.warn(
        `Firestore permissions unavailable for unauthenticated server client (${context}); using local JSON file persistence.`
      );
    }
    return;
  }
  console.error(`Firestore ${context} error, falling back to local file:`, msg);
}

async function getFirestoreDB(): Promise<Firestore | null> {
  if (firestoreDisabledDueToPermissions) return null;
  if (db !== null) return db;
  try {
    const firebaseConfigPath = path.join(process.cwd(), "firebase-applet-config.json");
    if (!(await fs.access(firebaseConfigPath).then(() => true).catch(() => false))) {
      console.log("firebase-applet-config.json not present at root, using local files.");
      return null;
    }
    const firebaseConfigRaw = await fs.readFile(firebaseConfigPath, "utf-8");
    const firebaseConfig = JSON.parse(firebaseConfigRaw);

    const fbApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    const databaseId = firebaseConfig.firestoreDatabaseId || "(default)";
    db = getFirestore(fbApp, databaseId);
    return db;
  } catch (err: any) {
    console.warn("Firebase Client SDK couldn't be initialized. Falling back to local files:", err.message);
    return null;
  }
}

// Helper to remove any undefined values recursively for Firestore compatibility
function sanitizeForFirestore(obj: any): any {
  if (obj === undefined) {
    return null;
  }
  if (obj === null) {
    return null;
  }
  if (Array.isArray(obj)) {
    return obj.map(sanitizeForFirestore);
  }
  if (typeof obj === "object") {
    const sanitized: any = {};
    for (const key of Object.keys(obj)) {
      if (obj[key] !== undefined) {
        sanitized[key] = sanitizeForFirestore(obj[key]);
      }
    }
    return sanitized;
  }
  return obj;
}

// Read or initialize data
async function readData() {
  const firestoreDb = await getFirestoreDB();
  if (firestoreDb) {
    try {
      const querySnapshot = await getDocs(collection(firestoreDb, "klimatologi"));
      const records: any[] = [];
      querySnapshot.forEach((doc) => {
        records.push({ id: doc.id, ...doc.data() });
      });

      const seedDocRef = doc(firestoreDb, "system_state", "seeding_klimatologi");
      const seedDocSnap = await getDoc(seedDocRef);
      const isSeeded = seedDocSnap.exists() && seedDocSnap.data()?.seeded;

      if (isSeeded || records.length > 0) {
        if (!isSeeded) {
          // Self-heal the seed status in Firebase so it doesn't run seeding triggers again
          await setDoc(seedDocRef, { seeded: true, initializedAt: new Date().toISOString() }).catch(() => {});
        }
        return records;
      } else {
        // First run on a pristine database: pre-seed with 30 historical records so the dashboard looks loaded
        console.log("Pristine Firestore. Pre-seeding database with 30-day historical klimatologi data...");
        const defaultData = generateDefaultData();
        await Promise.all(defaultData.map((item: any) => setDoc(doc(firestoreDb, "klimatologi", item.id), sanitizeForFirestore(item))));
        await setDoc(seedDocRef, { seeded: true, initializedAt: new Date().toISOString() });
        return defaultData;
      }
    } catch (fbErr: any) {
      handleFirestoreFailure("readData", fbErr);
    }
  }

  // Fallback to local file system
  try {
    const content = await fs.readFile(DATA_FILE_PATH, "utf-8");
    return JSON.parse(content);
  } catch (error) {
    const defaultData = generateDefaultData();
    await fs.writeFile(DATA_FILE_PATH, JSON.stringify(defaultData, null, 2), "utf-8");
    return defaultData;
  }
}

// Write data
async function writeData(data: any) {
  const firestoreDb = await getFirestoreDB();
  if (firestoreDb) {
    try {
      // 1. Fetch current IDs in Firestore
      const querySnapshot = await getDocs(collection(firestoreDb, "klimatologi"));
      const currentIds = new Set<string>();
      querySnapshot.forEach((doc) => {
        currentIds.add(doc.id);
      });

      // 2. Add or update items in Firestore
      const dataIds = new Set(data.map((item: any) => item.id));
      const upsertPromises = data.map((item: any) => setDoc(doc(firestoreDb, "klimatologi", item.id), sanitizeForFirestore(item)));

      // 3. Delete items from Firestore that are no longer in local memory list
      const deletePromises: Promise<void>[] = [];
      currentIds.forEach((id) => {
        if (!dataIds.has(id)) {
          deletePromises.push(deleteDoc(doc(firestoreDb, "klimatologi", id)));
        }
      });

      await Promise.all([...upsertPromises, ...deletePromises]);
      console.log(`Synced ${data.length} records successfully to Firestore.`);
    } catch (fbErr: any) {
      handleFirestoreFailure("writeData", fbErr);
    }
  }

  // Local file sync fallback
  try {
    await fs.writeFile(DATA_FILE_PATH, JSON.stringify(data, null, 2), "utf-8");
  } catch (err: any) {
    console.error("Failed to write offline local data JSON backup:", err);
  }
}

// Path to persist users
const USERS_FILE_PATH = path.join(process.cwd(), "users-klimatologi.json");

// Helper to generate default guests/users
function generateDefaultUsers() {
  return [
    {
      email: "budi.gunawan@gmail.com",
      nama: "Budi Gunawan",
      instansi: "Universitas Sriwijaya (UNSRI)",
      tujuan: "Penelitian Tugas Akhir Kajian Evaporasi Balai Sembawa",
      status: "pending",
      createdAt: "2026-06-14T08:30:00.000Z"
    },
    {
      email: "citra.lestari@puslitkaret.id",
      nama: "Dr. Citra Lestari",
      instansi: "Pusat Penelitian Karet Sembawa",
      tujuan: "Evaluasi Agroklimatologi Blok Penyadapan Karet Baru",
      status: "verified",
      createdAt: "2026-06-12T09:15:00.000Z",
      verifiedAt: "2026-06-12T10:00:00.000Z"
    },
    {
      email: "andika.dewa@unud.ac.id",
      nama: "Andika Dewa Pradana",
      instansi: "Fakultas Pertanian Universitas Udayana",
      tujuan: "Studi Banding Pengaruh Cuaca Terhadap Kualitas Lateks",
      status: "pending",
      createdAt: "2026-06-15T02:10:00.000Z"
    }
  ];
}

// Read or initialize users data
async function readUsers() {
  const firestoreDb = await getFirestoreDB();
  if (firestoreDb) {
    try {
      const querySnapshot = await getDocs(collection(firestoreDb, "users"));
      const records: any[] = [];
      querySnapshot.forEach((doc) => {
        records.push({ email: doc.id, ...doc.data() });
      });

      const seedDocRef = doc(firestoreDb, "system_state", "seeding_users");
      const seedDocSnap = await getDoc(seedDocRef);
      const isSeeded = seedDocSnap.exists() && seedDocSnap.data()?.seeded;

      if (isSeeded || records.length > 0) {
        if (!isSeeded) {
          // Self-heal seed status in Firebase
          await setDoc(seedDocRef, { seeded: true, initializedAt: new Date().toISOString() }, { merge: true }).catch(() => {});
        }
        return records;
      } else {
        // Pre-seed clean Firestore with preconfigured users
        console.log("Pristine Firestore. Pre-seeding default database users...");
        const defaultUsers = generateDefaultUsers();
        await Promise.all(defaultUsers.map((user: any) => setDoc(doc(firestoreDb, "users", user.email), sanitizeForFirestore(user))));
        await setDoc(seedDocRef, { seeded: true, initializedAt: new Date().toISOString() }, { merge: true });
        return defaultUsers;
      }
    } catch (fbErr: any) {
      handleFirestoreFailure("readUsers", fbErr);
    }
  }

  // Fallback to local file system
  try {
    const content = await fs.readFile(USERS_FILE_PATH, "utf-8");
    return JSON.parse(content);
  } catch (error) {
    const defaultUsers = generateDefaultUsers();
    await fs.writeFile(USERS_FILE_PATH, JSON.stringify(defaultUsers, null, 2), "utf-8");
    return defaultUsers;
  }
}

// Write users data
async function writeUsers(users: any) {
  const firestoreDb = await getFirestoreDB();
  if (firestoreDb) {
    try {
      const querySnapshot = await getDocs(collection(firestoreDb, "users"));
      const currentEmails = new Set<string>();
      querySnapshot.forEach((doc) => {
        currentEmails.add(doc.id);
      });

      const userEmails = new Set(users.map((u: any) => u.email));
      const upsertPromises = users.map((u: any) => setDoc(doc(firestoreDb, "users", u.email), sanitizeForFirestore(u)));

      const deletePromises: Promise<void>[] = [];
      currentEmails.forEach((email) => {
        if (!userEmails.has(email)) {
          deletePromises.push(deleteDoc(doc(firestoreDb, "users", email)));
        }
      });

      await Promise.all([...upsertPromises, ...deletePromises]);
      console.log(`Synced ${users.length} users successfully to Firestore.`);
    } catch (fbErr: any) {
      handleFirestoreFailure("writeUsers", fbErr);
    }
  }

  // Backup fallback
  try {
    await fs.writeFile(USERS_FILE_PATH, JSON.stringify(users, null, 2), "utf-8");
  } catch (err: any) {
    console.error("Failed to write offline local users JSON backup:", err);
  }
}

// Keep trace of simulated administrative emails dispatched to stklimat.ppk@gmail.com
const EMAIL_LOGS_FILE_PATH = path.join(process.cwd(), "email-logs-klimatologi.json");

async function readEmailLogs() {
  const firestoreDb = await getFirestoreDB();
  if (firestoreDb) {
    try {
      const querySnapshot = await getDocs(collection(firestoreDb, "emailLogs"));
      const records: any[] = [];
      querySnapshot.forEach((doc) => {
        records.push({ id: doc.id, ...doc.data() });
      });

      const seedDocRef = doc(firestoreDb, "system_state", "seeding_email_logs");
      const seedDocSnap = await getDoc(seedDocRef);
      const isSeeded = seedDocSnap.exists() && seedDocSnap.data()?.seeded;

      if (isSeeded || records.length > 0) {
        if (!isSeeded) {
          // Self-heal seed status in Firebase
          await setDoc(seedDocRef, { seeded: true, initializedAt: new Date().toISOString() }, { merge: true }).catch(() => {});
        }
        return records;
      } else {
        // Seed default email logs in empty database
        console.log("Pristine Firestore. Pre-seeding default email logs...");
        const defaultLogs = [
          {
            id: "log_default_1",
            to: "stklimat.ppk@gmail.com",
            subject: "[DIREKTUR VERIFIKASI] Permohonan Registrasi Tamu Baru: Budi Gunawan",
            body: "Halo Admin STASIUN KLIMATOLOGI,\n\nPengunjung atas nama Budi Gunawan (Universitas Sriwijaya (UNSRI)) telah mendaftar dengan email: budi.gunawan@gmail.com.\n\nTujuan Akses: Penelitian Tugas Akhir Kajian Evaporasi Balai Sembawa\n\nRegistrasi saat ini berstatus PENDING. Silakan lakukan verifikasi dan aktivasi akun tamu ini di panel Admin Keamanan agar ybs dapat masuk ke aplikasi.",
            sentAt: "2026-06-14T08:30:05.000Z"
          },
          {
            id: "log_default_2",
            to: "stklimat.ppk@gmail.com",
            subject: "[DIREKTUR VERIFIKASI] Permohonan Registrasi Tamu Baru: Dr. Citra Lestari",
            body: "Halo Admin STASIUN KLIMATOLOGI,\n\nPengunjung atas nama Dr. Citra Lestari (Pusat Penelitian Karet Sembawa) telah mendaftar dengan email: citra.lestari@puslitkaret.id.\n\nTujuan Akses: Evaluasi Agroklimatologi Blok Penyadapan Karet Baru\n\nRegistrasi saat ini berstatus PENDING. Silakan lakukan verifikasi dan aktivasi.",
            sentAt: "2026-06-12T09:15:05.000Z"
          },
          {
            id: "log_default_3",
            to: "stklimat.ppk@gmail.com",
            subject: "[DIREKTUR VERIFIKASI] Permohonan Registrasi Tamu Baru: Andika Dewa Pradana",
            body: "Halo Admin STASIUN KLIMATOLOGI,\n\nPengunjung atas nama Andika Dewa Pradana (Fakultas Pertanian Universitas Udayana) telah mendaftar dengan email: andika.dewa@unud.ac.id.\n\nTujuan Akses: Studi Banding Pengaruh Cuaca Terhadap Kualitas Lateks\n\nRegistrasi saat ini berstatus PENDING. Silakan lakukan verifikasi dan aktivasi akun tamu ini di panel Admin Keamanan agar ybs dapat masuk ke aplikasi.",
            sentAt: "2026-06-15T02:10:05.000Z"
          }
        ];
        await Promise.all(defaultLogs.map((log: any) => setDoc(doc(firestoreDb, "emailLogs", log.id), sanitizeForFirestore(log))));
        await setDoc(seedDocRef, { seeded: true, initializedAt: new Date().toISOString() }, { merge: true });
        return defaultLogs;
      }
    } catch (fbErr: any) {
      handleFirestoreFailure("readEmailLogs", fbErr);
    }
  }

  // Fallback to local file system
  try {
    const content = await fs.readFile(EMAIL_LOGS_FILE_PATH, "utf-8");
    return JSON.parse(content);
  } catch (error) {
    const defaultLogs = [
      {
        id: "log_default_1",
        to: "stklimat.ppk@gmail.com",
        subject: "[DIREKTUR VERIFIKASI] Permohonan Registrasi Tamu Baru: Budi Gunawan",
        body: "Halo Admin STASIUN KLIMATOLOGI,\n\nPengunjung atas nama Budi Gunawan (Universitas Sriwijaya (UNSRI)) telah mendaftar dengan email: budi.gunawan@gmail.com.\n\nTujuan Akses: Penelitian Tugas Akhir Kajian Evaporasi Balai Sembawa\n\nRegistrasi saat ini berstatus PENDING. Silakan lakukan verifikasi dan aktivasi akun tamu ini di panel Admin Keamanan agar ybs dapat masuk ke aplikasi.",
        sentAt: "2026-06-14T08:30:05.000Z"
      },
      {
        id: "log_default_2",
        to: "stklimat.ppk@gmail.com",
        subject: "[DIREKTUR VERIFIKASI] Permohonan Registrasi Tamu Baru: Dr. Citra Lestari",
        body: "Halo Admin STASIUN KLIMATOLOGI,\n\nPengunjung atas nama Dr. Citra Lestari (Pusat Penelitian Karet Sembawa) telah mendaftar dengan email: citra.lestari@puslitkaret.id.\n\nTujuan Akses: Evaluasi Agroklimatologi Blok Penyadapan Karet Baru\n\nRegistrasi saat ini berstatus PENDING. Silakan lakukan verifikasi dan aktivasi.",
        sentAt: "2026-06-12T09:15:05.000Z"
      },
      {
        id: "log_default_3",
        to: "stklimat.ppk@gmail.com",
        subject: "[DIREKTUR VERIFIKASI] Permohonan Registrasi Tamu Baru: Andika Dewa Pradana",
        body: "Halo Admin STASIUN KLIMATOLOGI,\n\nPengunjung atas nama Andika Dewa Pradana (Fakultas Pertanian Universitas Udayana) telah mendaftar dengan email: andika.dewa@unud.ac.id.\n\nTujuan Akses: Studi Banding Pengaruh Cuaca Terhadap Kualitas Lateks\n\nRegistrasi saat ini berstatus PENDING. Silakan lakukan verifikasi dan aktivasi akun tamu ini di panel Admin Keamanan agar ybs dapat masuk ke aplikasi.",
        sentAt: "2026-06-15T02:10:05.000Z"
      }
    ];
    await fs.writeFile(EMAIL_LOGS_FILE_PATH, JSON.stringify(defaultLogs, null, 2), "utf-8");
    return defaultLogs;
  }
}

async function writeEmailLogs(emailLogs: any) {
  const firestoreDb = await getFirestoreDB();
  if (firestoreDb) {
    try {
      const querySnapshot = await getDocs(collection(firestoreDb, "emailLogs"));
      const currentIds = new Set<string>();
      querySnapshot.forEach((doc) => {
        currentIds.add(doc.id);
      });

      const emailIds = new Set(emailLogs.map((log: any) => log.id));
      const upsertPromises = emailLogs.map((log: any) => setDoc(doc(firestoreDb, "emailLogs", log.id), sanitizeForFirestore(log)));

      const deletePromises: Promise<void>[] = [];
      currentIds.forEach((id) => {
        if (!emailIds.has(id)) {
          deletePromises.push(deleteDoc(doc(firestoreDb, "emailLogs", id)));
        }
      });

      await Promise.all([...upsertPromises, ...deletePromises]);
      console.log(`Synced ${emailLogs.length} email logs successfully to Firestore.`);
    } catch (fbErr: any) {
      handleFirestoreFailure("writeEmailLogs", fbErr);
    }
  }

  // Backup fallback
  try {
    await fs.writeFile(EMAIL_LOGS_FILE_PATH, JSON.stringify(emailLogs, null, 2), "utf-8");
  } catch (err: any) {
    console.error("Failed to write offline local email logs JSON backup:", err);
  }
}

// Path to persist Admin credential record
const ADMIN_AUTH_FILE_PATH = path.join(process.cwd(), "admin-auth-klimatologi.json");

interface AdminAuthRecord {
  email: string;
  passwordHash?: string;
  updatedAt?: string;
  resetCodeHash?: string;
  resetCodeExpiresAt?: string;
  resetCodeRequestedAt?: string;
  resetAttempts?: number;
}

async function readAdminAuth(): Promise<AdminAuthRecord> {
  const firestoreDb = await getFirestoreDB();
  if (firestoreDb) {
    try {
      const snap = await getDoc(doc(firestoreDb, "admin_auth", ADMIN_EMAIL));
      if (snap.exists()) {
        return { email: ADMIN_EMAIL, ...(snap.data() as Omit<AdminAuthRecord, "email">) };
      }
    } catch (fbErr: any) {
      handleFirestoreFailure("readAdminAuth", fbErr);
    }
  }

  try {
    const raw = await fs.readFile(ADMIN_AUTH_FILE_PATH, "utf-8");
    const parsed = JSON.parse(raw);
    return { email: ADMIN_EMAIL, ...parsed };
  } catch {
    return { email: ADMIN_EMAIL };
  }
}

async function writeAdminAuth(record: AdminAuthRecord): Promise<void> {
  const cleanRecord: AdminAuthRecord = {
    email: ADMIN_EMAIL,
    ...(record.passwordHash ? { passwordHash: record.passwordHash } : {}),
    ...(record.updatedAt ? { updatedAt: record.updatedAt } : {}),
    ...(record.resetCodeHash ? { resetCodeHash: record.resetCodeHash } : {}),
    ...(record.resetCodeExpiresAt ? { resetCodeExpiresAt: record.resetCodeExpiresAt } : {}),
    ...(record.resetCodeRequestedAt ? { resetCodeRequestedAt: record.resetCodeRequestedAt } : {}),
    ...(typeof record.resetAttempts === "number" ? { resetAttempts: record.resetAttempts } : {}),
  };

  const firestoreDb = await getFirestoreDB();
  if (firestoreDb) {
    try {
      await setDoc(doc(firestoreDb, "admin_auth", ADMIN_EMAIL), sanitizeForFirestore(cleanRecord));
    } catch (fbErr: any) {
      handleFirestoreFailure("writeAdminAuth", fbErr);
    }
  }

  try {
    await fs.writeFile(ADMIN_AUTH_FILE_PATH, JSON.stringify(cleanRecord, null, 2), "utf-8");
  } catch (err: any) {
    console.error("Failed to write local admin auth backup:", err);
  }
}

/* API Endpoints */

// Admin status check (returns booleans only, never exposes secrets or hashes)
app.get("/api/auth/admin-status", async (_req, res) => {
  try {
    const envPassword = (process.env.ADMIN_PASSWORD || "").trim();
    const adminAuth = await readAdminAuth();
    const hasEnvPassword = envPassword.length > 0;
    const hasStoredHash = Boolean(adminAuth.passwordHash);

    res.json({
      adminEmail: ADMIN_EMAIL,
      passwordConfigured: hasEnvPassword || hasStoredHash,
      managedByEnv: hasEnvPassword,
      canSelfReset: !hasEnvPassword && hasStoredHash,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// One-time first-run Admin password claim (locked permanently once configured)
app.post("/api/auth/admin-setup", async (req, res) => {
  try {
    const { email, password, confirmPassword } = req.body || {};
    const emailTrimmed = String(email || ADMIN_EMAIL).trim().toLowerCase();

    if (emailTrimmed !== ADMIN_EMAIL) {
      return res.status(400).json({ error: "Email Administrator tidak valid." });
    }

    const envPassword = (process.env.ADMIN_PASSWORD || "").trim();
    if (envPassword.length > 0) {
      return res.status(409).json({
        error: "admin_already_configured",
        message: "Kata sandi Administrator dikelola melalui secret environment server (ADMIN_PASSWORD).",
      });
    }

    const adminAuth = await readAdminAuth();
    if (adminAuth.passwordHash) {
      return res.status(409).json({
        error: "admin_already_configured",
        message: "Kata sandi Administrator sudah diatur sebelumnya. Gunakan form Login atau Lupa Kata Sandi.",
      });
    }

    const passwordStr = typeof password === "string" ? password : "";
    if (passwordStr.length < 6 || passwordStr.length > 128) {
      return res.status(400).json({
        error: "invalid_password",
        message: "Kata sandi Administrator minimal 6 karakter dan maksimal 128 karakter.",
      });
    }

    if (confirmPassword !== undefined && passwordStr !== confirmPassword) {
      return res.status(400).json({
        error: "password_mismatch",
        message: "Konfirmasi kata sandi tidak cocok.",
      });
    }

    await writeAdminAuth({
      email: ADMIN_EMAIL,
      passwordHash: hashSecret(passwordStr),
      updatedAt: new Date().toISOString(),
    });

    const token = signSessionToken({
      email: ADMIN_EMAIL,
      isAdmin: true,
      nama: "Administrator Klimatologi",
    });

    res.status(201).json({
      success: true,
      token,
      isAdmin: true,
      email: ADMIN_EMAIL,
      nama: "Administrator Klimatologi",
      message: "Kata sandi Administrator berhasil dibuat dan Anda langsung masuk ke sistem.",
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Verify active session token
app.get("/api/auth/session", requireAuth, (req, res) => {
  const authUser = (req as any).authUser as SessionPayload;
  res.json({
    authenticated: true,
    email: authUser.email,
    isAdmin: authUser.isAdmin,
    nama: authUser.nama,
  });
});

// Sign up guest endpoint - requires password & sends notification email to "stklimat.ppk@gmail.com"
app.post("/api/auth/signup", async (req, res) => {
  try {
    const { email, nama, instansi, tujuan, password } = req.body || {};
    if (!email || !nama || !instansi || !password) {
      return res.status(400).json({ error: "Email, Nama, Instansi, dan Kata Sandi wajib diisi." });
    }

    const emailTrimmed = String(email).trim().toLowerCase();
    if (!isValidEmailFormat(emailTrimmed)) {
      return res.status(400).json({ error: "Format alamat email tidak valid." });
    }

    const passwordStr = typeof password === "string" ? password : "";
    if (passwordStr.length < 6 || passwordStr.length > 128) {
      return res.status(400).json({ error: "Kata sandi minimal 6 karakter dan maksimal 128 karakter." });
    }

    const users = await readUsers();

    // Check if user is trying to register admin email
    if (emailTrimmed === ADMIN_EMAIL) {
      return res.status(400).json({ error: "Email ini adalah email Admin dan tidak membutuhkan registrasi ulang." });
    }

    // Check pre-existing registration
    const existingUser = users.find((u: any) => u.email === emailTrimmed);
    if (existingUser) {
      if (existingUser.status === "verified") {
        return res.status(400).json({ error: "Email sudah terdaftar dan berstatus Aktif. Silakan langsung masuk." });
      } else if (existingUser.status === "pending") {
        return res.status(400).json({
          error: "pending",
          message: `Registrasi Anda sedang menunggu verifikasi oleh Admin. Notifikasi persetujuan pendaftaran telah dikirimkan ke email admin: ${ADMIN_EMAIL}.`
        });
      } else {
        return res.status(400).json({ error: "Permohonan registrasi sebelumnya untuk email ini ditolak oleh admin." });
      }
    }

    // Create guest registration with salted scrypt password hash
    const newUser = {
      email: emailTrimmed,
      nama: String(nama).trim(),
      instansi: String(instansi).trim(),
      tujuan: String(tujuan || "Peninjauan data lapangan / Umum").trim(),
      status: "pending",
      passwordHash: hashSecret(passwordStr),
      createdAt: new Date().toISOString()
    };

    users.push(newUser);
    await writeUsers(users);

    // Create notification log entry representing the email sent to admin stklimat.ppk@gmail.com
    const emailLogs = await readEmailLogs();
    const newLog = {
      id: "log_" + Date.now(),
      to: ADMIN_EMAIL,
      subject: `[DIREKTUR VERIFIKASI] Permohonan Registrasi Tamu Baru: ${newUser.nama}`,
      body: `Halo Admin STASIUN KLIMATOLOGI,\n\nPengunjung atas nama ${newUser.nama} (${newUser.instansi}) telah mendaftar dengan email: ${newUser.email}.\n\nTujuan Akses: ${newUser.tujuan}\n\nRegistrasi saat ini berstatus PENDING. Silakan lakukan verifikasi dan aktivasi akun tamu ini di panel Admin Keamanan agar ybs dapat masuk ke aplikasi.\n\nTindakan: Klik tombol Setujui di Tab Administratif Keamanan aplikasi.`,
      sentAt: new Date().toISOString()
    };
    emailLogs.push(newLog);
    await writeEmailLogs(emailLogs);

    // Send real email if SMTP is configured
    await sendActualEmail(newLog.to, newLog.subject, newLog.body);

    res.status(201).json({
      success: true,
      message: `Registrasi berstatus pending tersimpan. Notifikasi email verifikasi telah terkirim ke ${ADMIN_EMAIL}.`
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Login endpoint with mandatory password verification for BOTH Admin and Guests
app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email) {
      return res.status(400).json({ error: "Email wajib diisi." });
    }

    const emailTrimmed = String(email).trim().toLowerCase();
    const passwordStr = typeof password === "string" ? password : "";

    // Check if Admin
    if (emailTrimmed === ADMIN_EMAIL) {
      const envPassword = (process.env.ADMIN_PASSWORD || "").trim();
      const adminAuth = await readAdminAuth();

      if (!envPassword && !adminAuth.passwordHash) {
        return res.status(403).json({
          error: "admin_password_not_set",
          message: "Kata sandi Administrator belum diatur. Silakan buat kata sandi Administrator terlebih dahulu.",
        });
      }

      if (!passwordStr) {
        return res.status(400).json({
          error: "password_required",
          message: "Kata sandi Administrator wajib diisi.",
        });
      }

      const isValidAdmin = envPassword
        ? verifyPlainSecretConstantTime(passwordStr, envPassword)
        : verifySecret(passwordStr, adminAuth.passwordHash);

      if (!isValidAdmin) {
        return res.status(401).json({
          error: "invalid_credentials",
          message: "Kata sandi Administrator tidak sesuai.",
        });
      }

      const token = signSessionToken({
        email: ADMIN_EMAIL,
        isAdmin: true,
        nama: "Administrator Klimatologi",
      });

      return res.json({
        success: true,
        token,
        isAdmin: true,
        email: ADMIN_EMAIL,
        nama: "Administrator Klimatologi"
      });
    }

    // Check guests database
    if (!passwordStr) {
      return res.status(400).json({
        error: "password_required",
        message: "Kata sandi wajib diisi.",
      });
    }

    const users = await readUsers();
    const user = users.find((u: any) => u.email === emailTrimmed);

    if (!user) {
      return res.status(404).json({
        error: "not_found",
        message: "Email ini belum terdaftar. Silakan lakukan 'Registrasi Tamu Baru' terlebih dahulu."
      });
    }

    if (user.status === "pending") {
      return res.status(403).json({
        error: "pending",
        message: `Akses ditolak. Email Anda belum diverifikasi oleh admin. Permohonan verifikasi telah dikirim ke email admin: ${ADMIN_EMAIL}.`
      });
    }

    if (user.status === "rejected") {
      return res.status(403).json({
        error: "rejected",
        message: "Akses ditolak. Mohon maaf, permohonan registrasi bagi email ini ditolak oleh stasiun admin."
      });
    }

    if (!user.passwordHash) {
      return res.status(403).json({
        error: "password_not_set",
        message: "Akun Anda belum memiliki kata sandi. Klik 'Lupa kata sandi?' untuk membuat kata sandi melalui kode verifikasi ke email Anda."
      });
    }

    if (!verifySecret(passwordStr, user.passwordHash)) {
      return res.status(401).json({
        error: "invalid_credentials",
        message: "Email atau kata sandi tidak sesuai. Gunakan 'Lupa kata sandi?' jika Anda lupa kata sandi."
      });
    }

    const token = signSessionToken({
      email: user.email,
      isAdmin: false,
      nama: user.nama,
    });

    res.json({
      success: true,
      token,
      isAdmin: false,
      email: user.email,
      nama: user.nama,
      instansi: user.instansi
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Request 6-digit password reset code sent to user's own email (supports Guests and non-env Admin)
app.post("/api/auth/forgot-password", async (req, res) => {
  try {
    const { email } = req.body || {};
    const emailTrimmed = String(email || "").trim().toLowerCase();

    if (!emailTrimmed || !isValidEmailFormat(emailTrimmed)) {
      return res.status(400).json({ error: "Masukkan alamat email yang valid." });
    }

    const nowMs = Date.now();
    const otpCode = crypto.randomInt(100000, 1000000).toString();
    const otpHash = hashSecret(otpCode);
    const expiresAt = new Date(nowMs + RESET_OTP_TTL_MS).toISOString();
    const requestedAt = new Date(nowMs).toISOString();

    // Admin self-reset via SMTP email
    if (emailTrimmed === ADMIN_EMAIL) {
      const envPassword = (process.env.ADMIN_PASSWORD || "").trim();
      if (envPassword.length > 0) {
        return res.status(400).json({
          error: "env_managed",
          message: "Kata sandi Administrator dikelola oleh secret server ADMIN_PASSWORD. Ubah nilai ADMIN_PASSWORD di pengaturan Secrets/Environment."
        });
      }

      const adminAuth = await readAdminAuth();
      if (!adminAuth.passwordHash) {
        return res.status(400).json({
          error: "admin_password_not_set",
          message: "Kata sandi Administrator belum dibuat. Silakan buat kata sandi Administrator terlebih dahulu."
        });
      }

      if (adminAuth.resetCodeRequestedAt) {
        const elapsed = nowMs - new Date(adminAuth.resetCodeRequestedAt).getTime();
        if (elapsed < RESET_COOLDOWN_MS) {
          const waitSec = Math.ceil((RESET_COOLDOWN_MS - elapsed) / 1000);
          return res.status(429).json({
            error: "cooldown",
            message: `Tunggu ${waitSec} detik sebelum meminta kode reset baru.`
          });
        }
      }

      const subject = "[SIKLIMAT SEMBAWA] Kode Reset Kata Sandi Administrator";
      const body = `Halo Administrator Stasiun Klimatologi Sembawa,\n\nKami menerima permintaan pengaturan ulang kata sandi untuk akun Administrator (${ADMIN_EMAIL}).\n\nKode Verifikasi Reset Anda: ${otpCode}\nKode ini berlaku selama 15 menit.\n\nJika Anda tidak meminta reset kata sandi, abaikan email ini.\n\nSalam,\nSistem Keamanan SiKlimat Sembawa`;
      const sentViaSmtp = await sendActualEmail(ADMIN_EMAIL, subject, body);

      if (!sentViaSmtp) {
        return res.status(503).json({
          error: "smtp_required",
          message: "Reset kata sandi Administrator memerlukan konfigurasi email SMTP aktif (SMTP_HOST, SMTP_USER, SMTP_PASS) agar kode OTP hanya terkirim ke inbox Administrator."
        });
      }

      await writeAdminAuth({
        ...adminAuth,
        resetCodeHash: otpHash,
        resetCodeExpiresAt: expiresAt,
        resetCodeRequestedAt: requestedAt,
        resetAttempts: 0,
      });

      // Audit log without exposing Admin OTP
      try {
        const emailLogs = await readEmailLogs();
        emailLogs.push({
          id: "log_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
          to: ADMIN_EMAIL,
          subject,
          body: "Permintaan kode OTP reset kata sandi Administrator telah dikirimkan ke inbox email Administrator (kode disembunyikan demi keamanan).",
          sentAt: requestedAt,
        });
        await writeEmailLogs(emailLogs);
      } catch {
        // Non-blocking audit log failure
      }

      return res.json({
        success: true,
        email: ADMIN_EMAIL,
        delivery: "smtp",
        message: `Kode verifikasi 6 digit telah dikirimkan ke email ${ADMIN_EMAIL}. Periksa kotak masuk Anda.`
      });
    }

    // Guest self-reset via guest's own email
    const users = await readUsers();
    const userIndex = users.findIndex((u: any) => u.email === emailTrimmed);
    if (userIndex === -1) {
      return res.status(404).json({
        error: "not_found",
        message: "Email tersebut belum terdaftar. Silakan lakukan registrasi tamu terlebih dahulu."
      });
    }

    const user = users[userIndex];
    if (user.status === "rejected") {
      return res.status(403).json({
        error: "rejected",
        message: "Akun dengan email ini ditolak oleh Administrator sehingga tidak dapat mereset kata sandi."
      });
    }

    if (user.resetCodeRequestedAt) {
      const elapsed = nowMs - new Date(user.resetCodeRequestedAt).getTime();
      if (elapsed < RESET_COOLDOWN_MS) {
        const waitSec = Math.ceil((RESET_COOLDOWN_MS - elapsed) / 1000);
        return res.status(429).json({
          error: "cooldown",
          message: `Tunggu ${waitSec} detik sebelum meminta kode verifikasi baru.`
        });
      }
    }

    users[userIndex] = {
      ...user,
      resetCodeHash: otpHash,
      resetCodeExpiresAt: expiresAt,
      resetCodeRequestedAt: requestedAt,
      resetAttempts: 0,
    };
    await writeUsers(users);

    const subject = "[SIKLIMAT SEMBAWA] Kode Reset Kata Sandi Akun Anda";
    const smtpBody = `Halo ${user.nama},\n\nKami menerima permintaan untuk mengatur ulang kata sandi akun SiKlimat Sembawa Anda (${user.email}).\n\nKode Verifikasi Reset Anda: ${otpCode}\nKode ini berlaku selama 15 menit.\n\nMasukkan kode tersebut di halaman Lupa Kata Sandi untuk membuat kata sandi baru.\n\nSalam,\nStasiun Klimatologi Sembawa • Pusat Penelitian Karet`;
    const sentViaSmtp = await sendActualEmail(user.email, subject, smtpBody);

    // Save email log (mask OTP if delivered via live SMTP; otherwise record in admin Email Gateway log for non-SMTP setups)
    try {
      const emailLogs = await readEmailLogs();
      emailLogs.push({
        id: "log_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
        to: user.email,
        subject,
        body: sentViaSmtp
          ? `Halo ${user.nama},\n\nKode verifikasi reset kata sandi 6 digit telah dikirimkan langsung ke email ${user.email} melalui SMTP (kode disembunyikan dari log).`
          : smtpBody,
        sentAt: requestedAt,
      });
      await writeEmailLogs(emailLogs);
    } catch (logErr) {
      console.error("Failed to record forgot-password email log:", logErr);
    }

    return res.json({
      success: true,
      email: user.email,
      delivery: sentViaSmtp ? "smtp" : "gateway",
      message: sentViaSmtp
        ? `Kode verifikasi 6 digit telah dikirim ke email Anda (${user.email}). Silakan cek kotak masuk atau folder spam.`
        : `Permintaan reset diproses untuk ${user.email}. Karena SMTP belum aktif di server, hubungi Admin untuk melihat kode di Log Email Gateway atau aktifkan konfigurasi SMTP.`
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Complete password reset with 6-digit OTP verification
app.post("/api/auth/reset-password", async (req, res) => {
  try {
    const { email, code, newPassword, confirmPassword } = req.body || {};
    const emailTrimmed = String(email || "").trim().toLowerCase();
    const codeStr = String(code || "").trim();
    const passwordStr = typeof newPassword === "string" ? newPassword : "";

    if (!emailTrimmed || !isValidEmailFormat(emailTrimmed)) {
      return res.status(400).json({ error: "Alamat email tidak valid." });
    }
    if (!/^\d{6}$/.test(codeStr)) {
      return res.status(400).json({ error: "Kode verifikasi harus berupa 6 digit angka." });
    }
    if (passwordStr.length < 6 || passwordStr.length > 128) {
      return res.status(400).json({ error: "Kata sandi baru minimal 6 karakter dan maksimal 128 karakter." });
    }
    if (confirmPassword !== undefined && passwordStr !== confirmPassword) {
      return res.status(400).json({ error: "Konfirmasi kata sandi baru tidak cocok." });
    }

    // Admin password reset
    if (emailTrimmed === ADMIN_EMAIL) {
      const envPassword = (process.env.ADMIN_PASSWORD || "").trim();
      if (envPassword.length > 0) {
        return res.status(400).json({
          error: "Kata sandi Administrator dikelola melalui secret server ADMIN_PASSWORD."
        });
      }

      const adminAuth = await readAdminAuth();
      if (!adminAuth.resetCodeHash || !adminAuth.resetCodeExpiresAt) {
        return res.status(400).json({ error: "Tidak ada permintaan reset kata sandi aktif. Silakan minta kode baru." });
      }
      if (new Date(adminAuth.resetCodeExpiresAt).getTime() <= Date.now()) {
        return res.status(400).json({ error: "Kode verifikasi telah kedaluwarsa. Silakan minta kode baru." });
      }

      const attempts = adminAuth.resetAttempts || 0;
      if (attempts >= MAX_RESET_ATTEMPTS) {
        return res.status(429).json({
          error: "Terlalu banyak percobaan kode yang salah. Silakan minta kode verifikasi baru."
        });
      }

      if (!verifySecret(codeStr, adminAuth.resetCodeHash)) {
        const nextAttempts = attempts + 1;
        await writeAdminAuth({
          ...adminAuth,
          resetAttempts: nextAttempts,
          ...(nextAttempts >= MAX_RESET_ATTEMPTS
            ? { resetCodeHash: undefined, resetCodeExpiresAt: undefined }
            : {}),
        });
        const remaining = Math.max(0, MAX_RESET_ATTEMPTS - nextAttempts);
        return res.status(400).json({
          error: remaining > 0
            ? `Kode verifikasi salah. Sisa percobaan: ${remaining}.`
            : "Batas percobaan tercapai. Silakan minta kode verifikasi baru."
        });
      }

      await writeAdminAuth({
        email: ADMIN_EMAIL,
        passwordHash: hashSecret(passwordStr),
        updatedAt: new Date().toISOString(),
      });

      await sendActualEmail(
        ADMIN_EMAIL,
        "[SIKLIMAT SEMBAWA] Kata Sandi Administrator Berhasil Diubah",
        "Kata sandi Administrator SiKlimat Sembawa baru saja berhasil diperbarui."
      );

      return res.json({
        success: true,
        message: "Kata sandi Administrator berhasil diperbarui. Silakan masuk dengan kata sandi baru Anda."
      });
    }

    // Guest password reset
    const users = await readUsers();
    const userIndex = users.findIndex((u: any) => u.email === emailTrimmed);
    if (userIndex === -1) {
      return res.status(404).json({ error: "Akun tidak ditemukan." });
    }

    const user = users[userIndex];
    if (!user.resetCodeHash || !user.resetCodeExpiresAt) {
      return res.status(400).json({ error: "Belum ada kode reset aktif untuk email ini. Silakan minta kode baru." });
    }
    if (new Date(user.resetCodeExpiresAt).getTime() <= Date.now()) {
      return res.status(400).json({ error: "Kode verifikasi telah kedaluwarsa. Silakan minta kode verifikasi baru." });
    }

    const attempts = user.resetAttempts || 0;
    if (attempts >= MAX_RESET_ATTEMPTS) {
      return res.status(429).json({
        error: "Terlalu banyak percobaan kode yang salah. Silakan minta kode verifikasi baru."
      });
    }

    if (!verifySecret(codeStr, user.resetCodeHash)) {
      const nextAttempts = attempts + 1;
      users[userIndex] = {
        ...user,
        resetAttempts: nextAttempts,
        ...(nextAttempts >= MAX_RESET_ATTEMPTS
          ? { resetCodeHash: undefined, resetCodeExpiresAt: undefined }
          : {}),
      };
      await writeUsers(users);
      const remaining = Math.max(0, MAX_RESET_ATTEMPTS - nextAttempts);
      return res.status(400).json({
        error: remaining > 0
          ? `Kode verifikasi salah. Sisa percobaan: ${remaining}.`
          : "Batas percobaan tercapai. Silakan minta kode verifikasi baru."
      });
    }

    const {
      resetCodeHash: _h,
      resetCodeExpiresAt: _e,
      resetCodeRequestedAt: _r,
      resetAttempts: _a,
      ...restUser
    } = user;

    users[userIndex] = {
      ...restUser,
      passwordHash: hashSecret(passwordStr),
    };
    await writeUsers(users);

    const confirmSubject = "[SIKLIMAT SEMBAWA] Kata Sandi Akun Anda Berhasil Diperbarui";
    const confirmBody = `Halo ${user.nama},\n\nKata sandi akun SiKlimat Sembawa Anda (${user.email}) telah berhasil diperbarui.\n\nSilakan masuk kembali menggunakan kata sandi baru Anda.\n\nSalam,\nStasiun Klimatologi Sembawa • Pusat Penelitian Karet`;
    await sendActualEmail(user.email, confirmSubject, confirmBody);

    return res.json({
      success: true,
      message: "Kata sandi berhasil diperbarui. Silakan masuk dengan kata sandi baru Anda."
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Get all guests (Admin only, stripped of hashes & OTP metadata)
app.get("/api/auth/guests-list", requireAdmin, async (_req, res) => {
  try {
    const users = await readUsers();
    users.sort((a: any, b: any) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    res.json(users.map(sanitizeUserForClient));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Get admin email notification logs (Admin only)
app.get("/api/auth/email-logs", requireAdmin, async (_req, res) => {
  try {
    const logs = await readEmailLogs();
    logs.sort((a: any, b: any) => String(b.sentAt || "").localeCompare(String(a.sentAt || "")));
    res.json(logs);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Verify Guest registration status (Admin only)
app.post("/api/auth/verify", requireAdmin, async (req, res) => {
  try {
    const { email, status } = req.body || {};
    if (!email || !status || !["verified", "rejected"].includes(status)) {
      return res.status(400).json({ error: "Email dan status valid wajib dikirimkan." });
    }

    const emailTrimmed = String(email).trim().toLowerCase();
    const users = await readUsers();
    const userIndex = users.findIndex((u: any) => u.email === emailTrimmed);

    if (userIndex === -1) {
      return res.status(404).json({ error: "Pengunjung tidak ditemukan." });
    }

    users[userIndex].status = status;
    if (status === "verified") {
      users[userIndex].verifiedAt = new Date().toISOString();

      try {
        const emailLogs = await readEmailLogs();
        const guestName = users[userIndex].nama;
        const guestEmail = users[userIndex].email;
        const subject = "[SIKLIMAT SEMBAWA] Permohonan Akses Data Klimatologi Anda Telah DISETUJUI";
        const body = `Halo ${guestName},\n\nKami menginfokan bahwa permohonan pendaftaran akses Anda untuk Sistem SiKlimat Sembawa telah DISETUJUI oleh Administrator.\n\nSekarang Anda dapat masuk ke dasbor pemantauan data klimatologi real-time menggunakan email (${guestEmail}) dan kata sandi yang Anda buat saat pendaftaran.\n\nSalam,\nStasiun Klimatologi Sembawa • Pusat Penelitian Karet`;

        const guestLog = {
          id: "log_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
          to: guestEmail,
          subject,
          body,
          sentAt: new Date().toISOString()
        };
        emailLogs.push(guestLog);
        await writeEmailLogs(emailLogs);
        await sendActualEmail(guestEmail, subject, body);
      } catch (logErr) {
        console.error("Failed to generate guest notification log:", logErr);
      }
    } else if (status === "rejected") {
      try {
        const emailLogs = await readEmailLogs();
        const guestName = users[userIndex].nama;
        const guestEmail = users[userIndex].email;
        const subject = "[SIKLIMAT SEMBAWA] Permohonan Akses Data Klimatologi Anda DITOLAK";
        const body = `Halo ${guestName},\n\nTerima kasih atas ketertarikan Anda untuk mengakses data klimatologi di stasiun Sembawa.\n\nMohon maaf, permohonan pendaftaran akses Anda untuk Sistem SiKlimat Sembawa saat ini DITOLAK atau ditangguhkan oleh Administrator.\n\nJika menurut Anda hal ini disebabkan oleh kesalahan data atau jika Anda ingin mengajukan permohonan kembali, silakan hubungi kami melalui email di: ${ADMIN_EMAIL}.\n\nSalam,\nStasiun Klimatologi Sembawa • Pusat Penelitian Karet`;

        const guestLog = {
          id: "log_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
          to: guestEmail,
          subject,
          body,
          sentAt: new Date().toISOString()
        };
        emailLogs.push(guestLog);
        await writeEmailLogs(emailLogs);
        await sendActualEmail(guestEmail, subject, body);
      } catch (logErr) {
        console.error("Failed to generate guest rejection log:", logErr);
      }
    }

    await writeUsers(users);
    res.json({ success: true, user: sanitizeUserForClient(users[userIndex]) });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Initial data check (authenticated users)
app.get("/api/klimatologi", requireAuth, async (_req, res) => {
  try {
    const data = await readData();
    // Sort by Date descending
    data.sort((a: any, b: any) => b.tanggal.localeCompare(a.tanggal));
    res.json(data);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Add new observation record (Admin only)
app.post("/api/klimatologi", requireAdmin, async (req, res) => {
  try {
    const record = req.body;
    if (!record.tanggal) {
      return res.status(400).json({ error: "Tanggal wajib diisi" });
    }

    const data = await readData();
    // Check if record with this date already exists, update or fail
    const existingIndex = data.findIndex((item: any) => item.tanggal === record.tanggal);
    
    // Helper to parse input: preserve '-' if passed or empty, otherwise parse float
    const parseField = (val: any): number | string => {
      if (val === undefined || val === null || val === '' || val === '-' || val === 'null' || val === 'undefined') {
        return '-';
      }
      const num = typeof val === 'number' ? val : parseFloat(val);
      return isNaN(num) ? '-' : num;
    };

    const suhuMax = parseField(record.suhuMax);
    const suhuMin = parseField(record.suhuMin);
    let suhuRerata = parseField(record.suhuRerata);
    if (suhuRerata === '-' && typeof suhuMax === 'number' && typeof suhuMin === 'number') {
      suhuRerata = parseFloat(((suhuMax + suhuMin) / 2).toFixed(1));
    }
    
    let curahHujan = parseField(record.curahHujan);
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

    // Calc evaporation via BMKG hook gauge formula if hook values are provided
    if (hookAwal !== undefined && hookAkhir !== undefined && typeof hookAwal === 'number' && typeof hookAkhir === 'number') {
      const chNum = typeof curahHujan === 'number' ? curahHujan : 0;
      evaporasi = parseFloat((hookAwal - hookAkhir + chNum).toFixed(2));
    }

    // Calc wind speed via BMKG cup counter formula if values are provided
    let kecepatanAngin = parseField(record.kecepatanAngin);
    if (anemometerAwal !== undefined && anemometerAkhir !== undefined && typeof anemometerAwal === 'number' && typeof anemometerAkhir === 'number') {
      const diff = anemometerAkhir >= anemometerAwal ? (anemometerAkhir - anemometerAwal) : 0;
      kecepatanAngin = parseFloat((diff / 24).toFixed(2));
    }

    // Helper function for RH calculation
    const calcRH = (tDry?: number, tWet?: number): number | undefined => {
      if (tDry !== undefined && tWet !== undefined && tDry >= tWet && tDry > 0) {
        const e_sw = 6.112 * Math.exp((17.67 * tWet) / (tWet + 243.5));
        const e = e_sw - 0.668 * (1 + 0.00115 * tWet) * (tDry - tWet);
        const e_sd = 6.112 * Math.exp((17.67 * tDry) / (tDry + 243.5));
        return Math.max(0, Math.min(100, Math.round((e / e_sd) * 100)));
      }
      return undefined;
    };

    // Calculate RH for each period if psychrometer data is provided
    if (typeof bolaKeringPagi === 'number' && typeof bolaBasahPagi === 'number') {
      const calPagi = calcRH(bolaKeringPagi, bolaBasahPagi);
      if (calPagi !== undefined) kelembabanPagi = calPagi;
    }
    if (typeof bolaKeringSiang === 'number' && typeof bolaBasahSiang === 'number') {
      const calSiang = calcRH(bolaKeringSiang, bolaBasahSiang);
      if (calSiang !== undefined) kelembabanSiang = calSiang;
    }
    if (typeof bolaKeringSore === 'number' && typeof bolaBasahSore === 'number') {
      const calSore = calcRH(bolaKeringSore, bolaBasahSore);
      if (calSore !== undefined) kelembabanSore = calSore;
    }

    // Calc relative humidity via BMKG psychrometer wet/dry bulb or weighted observation formula (1.1.1)
    let kelembaban = parseField(record.kelembaban);
    if ((typeof kelembabanPagi === 'number' && kelembabanPagi > 0) || 
        (typeof kelembabanSiang === 'number' && kelembabanSiang > 0) || 
        (typeof kelembabanSore === 'number' && kelembabanSore > 0)) {
      let denom = 0;
      let sum = 0;
      if (typeof kelembabanPagi === 'number' && kelembabanPagi > 0) { sum += kelembabanPagi; denom += 1; }
      if (typeof kelembabanSiang === 'number' && kelembabanSiang > 0) { sum += kelembabanSiang; denom += 1; }
      if (typeof kelembabanSore === 'number' && kelembabanSore > 0) { sum += kelembabanSore; denom += 1; }
      if (denom > 0) {
        kelembaban = Math.round(sum / denom);
      }
    } else if (typeof bolaKering === 'number' && typeof bolaBasah === 'number') {
      const legacyRH = calcRH(bolaKering, bolaBasah);
      if (legacyRH !== undefined) kelembaban = legacyRH;
    }

    const processedRecord = {
      id: record.tanggal,
      tanggal: record.tanggal,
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
      catatan: record.catatan || "-"
    };

    if (existingIndex >= 0) {
      data[existingIndex] = processedRecord;
    } else {
      data.push(processedRecord);
    }

    await writeData(data);
    res.status(201).json(processedRecord);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Delete all records (Admin only)
app.delete("/api/klimatologi", requireAdmin, async (_req, res) => {
  try {
    await writeData([]);
    res.json({ success: true, message: "Semua data klimatologi berhasil dihapus" });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Delete record (Admin only)
app.delete("/api/klimatologi/:id", requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const data = await readData();
    const updatedData = data.filter((item: any) => item.id !== id);
    await writeData(updatedData);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Climatology Assistant (Asisten Klimatologi) powered by Google Gemini
app.post("/api/gemini/chat", requireAuth, async (req, res) => {
  try {
    const { message, history, records: clientRecords } = req.body;
    if (!message) {
      return res.status(400).json({ error: "Pesan tidak boleh kosong" });
    }

    // Retrieve API Key
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === "MY_GEMINI_API_KEY" || apiKey.trim() === "") {
      return res.status(400).json({
        error: "Kunci API Gemini belum dikonfigurasi atau masih menggunakan placeholder. Silakan atur atau pilih API Key Anda di panel Settings > Secrets AI Studio."
      });
    }

    // Get current records (prefer latest synced Google Sheets records from client, fallback to server store)
    const data = Array.isArray(clientRecords) && clientRecords.length > 0
      ? [...clientRecords]
      : await readData();
    data.sort((a: any, b: any) => String(b.tanggal || '').localeCompare(String(a.tanggal || '')));
    const recentRecords = data.slice(0, 7); // Let's send the last 7 days of field observations

    // Format the records for the system instructions
    const recordsText = recentRecords.map((r: any) => {
      return `- Tanggal: ${r.tanggal}, Penyinaran: ${r.lamaPenyinaran} jam, Suhu: ${r.suhuMin}°C s/d ${r.suhuMax}°C (Rata-rata: ${r.suhuRerata}°C), Kelembaban: ${r.kelembaban}%, Angin: ${r.kecepatanAngin} km/jam, Hujan: ${r.curahHujan} mm, Evaporasi: ${r.evaporasi} mm. Catatan: ${r.catatan || '-'}`;
    }).join("\n");

    const systemInstruction = `Anda adalah Asisten Klimatologi cerdas untuk Stasiun Klimatologi Pusat Penelitian Karet (Puslit Karet), khususnya di Balai Penelitian Sembawa.
Tugas Anda adalah membantu peneliti, staf lapangan, dan petani karet dalam menganalisis data cuaca/klimatologi lapangan serta memberikan rekomendasi budidaya karet yang relevan.

Berikut adalah data pengamatan klimatologi lapangan terbaru (7 hari terakhir):
${recordsText}

Panduan memberikan tanggapan:
1. Berikan tanggapan yang profesional, informatif, ramah, dan solutif dalam Bahasa Indonesia yang baik dan benar.
2. Hubungkan analisis cuaca dengan aspek agronomis tanaman karet (Hevea brasiliensis). Contoh dampak agronomi karet:
   - Curah hujan tinggi (>10-20 mm per hari atau hujan berturut-turut) dapat menghambat penyadapan karet (tapping) karena bidang sadap basah dapat memicu infeksi jamur bidang sadap (Mati Alur Sadap / MAS, Bark rot/mulas sadap) dan mengencerkan atau menghanyutkan lateks.
   - Suhu yang terlalu panas dilapisi dengan kelembaban rendah dapat meningkatkan laju transpirasi dan mengurangi tekanan turgor sel penghasil lateks, sehingga hasil lateks menurun di siang hari. Sadap karet paling baik dilakukan pagi-pagi sekali (jam 5-7 pagi).
   - Penyinaran matahari yang stabil mendukung fotosintesis untuk pembentukan lateks.
   - Kelembaban tinggi (>85%) ditambah kabut/mendung rentan memicu penyakit gugur daun karet yang disebabkan oleh patogen Colletotrichum gloeosporioides atau Oidium heveae.
3. Sebutkan data ril jika merujuk pada histori pengamatan di atas untuk mendukung argumen analisis klimatologi Anda.
4. Jawab pertanyaan umum klimatologi, pengisian evaporasi panci kelas A, atau saran agroklimatologi karet dengan sangat antusias dan bernilai ilmiah praktis.
5. Jika pengguna memberikan sapaan atau obrolan santai (seperti "Halo", "Hai", "Selamat pagi", "Assalamu'alaikum", dsb.), sapa balik mereka secara alami, hangat, ramah dan profesional seperti interaksi manusia langsung atau asisten pintar modern (ChatGPT/Gemini), lalu tawarkan bantuan Anda terkait klimatologi Balai Penelitian Sembawa secara ringkas.`;

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });

    // Format message chat history for Gemini API
    const formattedContents = [];
    if (history && Array.isArray(history)) {
      for (const turn of history) {
        formattedContents.push({
          role: turn.role === "user" ? "user" : "model",
          parts: [{ text: turn.text }]
        });
      }
    }
    // Append the latest user message
    formattedContents.push({
      role: "user",
      parts: [{ text: message }]
    });

    // Define fallback models stack compliant with @google/genai guidelines
    const modelsToTry = [
      {
        name: "gemini-4-hydrogen",
        config: {
          systemInstruction,
        }
      },
      {
        name: "gemini-3.1-flash-lite",
        config: {
          systemInstruction,
          temperature: 0.7
        }
      }
    ];

    let lastError: any = null;
    let responseText: string | undefined = undefined;

    for (const modelOption of modelsToTry) {
      try {
        console.log(`Mencoba menghubungi model Gemini: ${modelOption.name}...`);
        const response = await ai.models.generateContent({
          model: modelOption.name,
          contents: formattedContents,
          config: modelOption.config
        });

        if (response && response.text) {
          responseText = response.text;
          console.log(`Sukses ditanggapi oleh model: ${modelOption.name}`);
          break; // Exit loop on successful response
        }
      } catch (err: any) {
        console.log(`[Transition Info] Model ${modelOption.name} currently resting. Trying alternative options...`);
        lastError = err;
      }
    }

    if (!responseText) {
      const errorMessage = lastError?.message || JSON.stringify(lastError || "");
      if (errorMessage.includes("API_KEY_INVALID") || errorMessage.includes("API key not valid") || errorMessage.includes("INVALID_ARGUMENT")) {
        return res.status(400).json({
          error: "Kunci API Gemini tidak valid atau belum diatur. Silakan pilih atau perbarui API Key Anda di panel Settings > Secrets AI Studio."
        });
      }
      if (errorMessage.includes("503") || errorMessage.includes("UNAVAILABLE") || errorMessage.includes("demand")) {
        return res.status(503).json({
          error: "Layanan model AI Google Gemini sedang mengalami lalu lintas padat secara global (503 Service Unavailable). Silakan coba kirim analisis beberapa saat lagi."
        });
      }
      return res.status(500).json({
        error: lastError?.message || "Gagal memperoleh respon dari model klimatologi pendukung."
      });
    }

    res.json({
      text: responseText,
    });
  } catch (err: any) {
    console.error("Gemini Error:", err);
    const msg = err?.message || String(err);
    if (msg.includes("API_KEY_INVALID") || msg.includes("API key not valid")) {
      return res.status(400).json({
        error: "Kunci API Gemini tidak valid. Silakan periksa atau pilih API Key Anda di panel Settings > Secrets AI Studio."
      });
    }
    res.status(500).json({ error: msg || "Gagal mendapatkan analisis dari Asisten Gemini." });
  }
});

// Explicitly handle unmatched API routes as 404 JSON to prevent falling back to index.html (causing "Unexpected token <")
app.use("/api", (req, res) => {
  res.status(404).json({ error: "Endpoint API tidak ditemukan (404)." });
});

// General server error-handling middleware to ensure all errors are returned as JSON
app.use((err: any, req: any, res: any, next: any) => {
  console.error("Unhandled server error:", err);
  res.status(err.status || 500).json({
    error: err.name || "ServerError",
    message: err.message || "Terjadi kesalahan internal pada server klimatologi."
  });
});

// Vite server integrations
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.use((req, res, next) => {
      if (req.method === "GET") {
        return res.sendFile(path.join(distPath, "index.html"));
      }
      next();
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server Klimatologi berjalan di http://localhost:${PORT}`);
  });
}

startServer();
