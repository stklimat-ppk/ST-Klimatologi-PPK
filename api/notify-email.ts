import nodemailer from "nodemailer";
import { initializeApp, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

if (!getApps().length) {
  initializeApp({
    projectId: process.env.FIREBASE_PROJECT_ID || "knotted-incentive-t6ppv",
  });
}

const adminAuth = getAuth();
const ADMIN_EMAIL = "stklimat.ppk@gmail.com";

export default async function handler(req: any, res: any) {
  if (req.method === "OPTIONS") {
    res.status(200).end();
    return;
  }
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  // 1. Verifikasi Firebase ID Token
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ sent: false, error: "Autentikasi diperlukan." });
    return;
  }

  let callerEmail = "";
  let callerVerified = false;
  try {
    const idToken = authHeader.slice(7).trim();
    const decoded = await adminAuth.verifyIdToken(idToken);
    callerEmail = (decoded.email || "").trim().toLowerCase();
    callerVerified = decoded.email_verified === true;
    if (!callerVerified) {
      res.status(403).json({ sent: false, error: "Akun belum terverifikasi." });
      return;
    }
  } catch {
    res.status(401).json({ sent: false, error: "Token tidak valid." });
    return;
  }

  // 2. Validasi payload & izin pengirim
  const { to, subject, body } = req.body || {};
  const toEmail = typeof to === "string" ? to.trim().toLowerCase() : "";
  const cleanSubject = typeof subject === "string" ? subject.trim().slice(0, 250) : "";
  const cleanBody = typeof body === "string" ? body.trim().slice(0, 4000) : "";

  if (!toEmail || !cleanSubject || !cleanBody || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
    res.status(400).json({ sent: false, error: "Data email tidak valid." });
    return;
  }

  // Hanya Admin yang boleh kirim ke email tamu; tamu hanya boleh kirim notifikasi pendaftaran ke Admin
  const isAdmin = callerEmail === ADMIN_EMAIL && callerVerified;
  if (!isAdmin && toEmail !== ADMIN_EMAIL) {
    res.status(403).json({ sent: false, error: "Hanya Admin yang dapat mengirim email ke tamu." });
    return;
  }

  // 3. Cek konfigurasi SMTP
  const host = process.env.SMTP_HOST?.trim();
  const port = process.env.SMTP_PORT ? parseInt(process.env.SMTP_PORT, 10) : 465;
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  const from =
    process.env.SMTP_FROM?.trim() ||
    `"Stasiun Klimatologi Puslit Karet" <${user || ADMIN_EMAIL}>`;

  if (!host || !user || !pass) {
    res.status(200).json({
      sent: false,
      error: "Variabel SMTP (SMTP_HOST/SMTP_USER/SMTP_PASS) belum diisi di Vercel.",
    });
    return;
  }

  // 4. Kirim email langsung via SMTP (wajib await sebelum res.json di Vercel)
  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    });

    await transporter.sendMail({
      from,
      to: toEmail,
      subject: cleanSubject,
      text: cleanBody,
    });

    res.status(200).json({ sent: true });
  } catch (err: any) {
    console.error("SMTP sendMail error:", err);
    res.status(500).json({
      sent: false,
      error: err?.message || "Gagal mengirim email melalui server SMTP.",
    });
  }
}
