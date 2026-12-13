import crypto from "node:crypto";

const ADMIN_EMAIL = "stklimat.ppk@gmail.com";

async function verifyFirebaseIdToken(idToken, projectId) {
  const parts = idToken.split(".");
  if (parts.length !== 3) {
    throw new Error("Format token tidak valid.");
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8"));
  const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));

  if (header.alg !== "RS256" || typeof header.kid !== "string") {
    throw new Error("Algoritma token tidak didukung.");
  }

  const certsRes = await fetch(
    "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"
  );
  if (!certsRes.ok) {
    throw new Error("Gagal mengambil kunci publik Google.");
  }
  const certs = await certsRes.json();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error("Kunci tanda tangan token tidak ditemukan.");
  }

  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(`${headerB64}.${payloadB64}`);
  const isValid = verifier.verify(certPem, Buffer.from(sigB64, "base64url"));
  if (!isValid) {
    throw new Error("Tanda tangan token tidak sah.");
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= nowSec) {
    throw new Error("Sesi token sudah kedaluwarsa.");
  }
  if (payload.aud !== projectId || payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error("Token bukan milik proyek Firebase ini.");
  }

  return {
    email: typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "",
    emailVerified: payload.email_verified === true,
  };
}

export default async function handler(req, res) {
  try {
    if (req.method === "OPTIONS") {
      res.status(200).end();
      return;
    }
    if (req.method !== "POST") {
      res.status(405).json({ sent: false, error: "Method not allowed" });
      return;
    }

    const projectId = (process.env.FIREBASE_PROJECT_ID || "knotted-incentive-t6ppv").trim();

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
      const decoded = await verifyFirebaseIdToken(idToken, projectId);
      callerEmail = decoded.email;
      callerVerified = decoded.emailVerified;
      if (!callerVerified) {
        res.status(403).json({ sent: false, error: "Akun belum terverifikasi." });
        return;
      }
    } catch (authErr) {
      res.status(401).json({ sent: false, error: authErr?.message || "Token tidak valid." });
      return;
    }

    // 2. Validasi payload & izin pengirim
    let bodyObj = {};
    if (typeof req.body === "string") {
      bodyObj = JSON.parse(req.body || "{}");
    } else if (req.body && typeof req.body === "object") {
      bodyObj = req.body;
    }

    const toEmail = typeof bodyObj.to === "string" ? bodyObj.to.trim().toLowerCase() : "";
    const cleanSubject = typeof bodyObj.subject === "string" ? bodyObj.subject.trim().slice(0, 250) : "";
    const cleanBody = typeof bodyObj.body === "string" ? bodyObj.body.trim().slice(0, 4000) : "";

    if (!toEmail || !cleanSubject || !cleanBody || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
      res.status(400).json({ sent: false, error: "Data email tidak valid." });
      return;
    }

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

    // 4. Import nodemailer & kirim email
    const nodemailerMod = await import("nodemailer");
    const nodemailer = nodemailerMod.default || nodemailerMod;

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
  } catch (err) {
    console.error("Notify email error:", err);
    res.status(500).json({
      sent: false,
      error: err?.message || "Gagal mengirim email melalui server SMTP.",
    });
  }
}
