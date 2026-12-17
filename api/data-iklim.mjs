import crypto from "node:crypto";
import { google } from "googleapis";

// ===== Pemeriksaan login & izin (sebelumnya api/_lib/auth.mjs) =====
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
  if (
    payload.aud !== projectId ||
    payload.iss !== `https://securetoken.google.com/${projectId}`
  ) {
    throw new Error("Token bukan milik proyek Firebase ini.");
  }

  return {
    email: typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "",
    emailVerified: payload.email_verified === true,
  };
}

/**
 * Pastikan pengguna boleh membaca data klimatologi.
 * Token login pengguna diteruskan ke Firestore, sehingga aturan di firestore.rules
 * (admin atau tamu terverifikasi) yang memutuskan. Pengguna "pending" akan ditolak.
 */
async function assertCanReadKlimatologi(idToken) {
  const projectId = (process.env.FIREBASE_PROJECT_ID || "knotted-incentive-t6ppv").trim();
  const databaseId = (
    process.env.FIRESTORE_DATABASE_ID || "ai-studio-d59b0db5-5b8b-4fe3-98a8-a271b5213de5"
  ).trim();

  const decoded = await verifyFirebaseIdToken(idToken, projectId);

  // Admin: email terverifikasi yang sama dengan aturan di firestore.rules.
  const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || "stklimat.ppk@gmail.com").trim().toLowerCase();
  if (decoded.emailVerified && decoded.email === ADMIN_EMAIL) {
    return;
  }

  // Selain admin: biarkan Firestore memutuskan lewat aturannya (tamu berstatus verified).

  const url =
    `https://firestore.googleapis.com/v1/projects/${projectId}` +
    `/databases/${databaseId}/documents/klimatologi?pageSize=1`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${idToken}` } });
  if (!r.ok) {
    let detail = "";
    try {
      const b = await r.json();
      detail = b?.error?.message || b?.error?.status || "";
    } catch {
      /* abaikan */
    }
    throw new Error(
      `Akun Anda belum diizinkan membaca data klimatologi (Firestore HTTP ${r.status}${detail ? ": " + detail : ""}).`
    );
  }
}

// ===== Pembaca arsip Google Drive =====

const ROOT_FOLDER_ID = (
  process.env.DRIVE_FOLDER_ID || "1I2wC3wANiKJYn74CIlabjaEKknvmh6t0"
).trim();

const TTL_MS = 10 * 60 * 1000;
let memo = { at: 0, payload: null };

const ALIAS = {
  tanggal: ["tanggal", "tgl", "date", "tanggalpengamatan"],
  lamaPenyinaran: ["lamapenyinaran", "penyinaran", "penyinaranmatahari", "sunshine", "lamapenyinaranjam"],
  suhuMax: ["suhumax", "suhumaks", "suhumaksimum", "tmax", "tx"],
  suhuMin: ["suhumin", "suhuminimum", "tmin", "tn"],
  suhuRerata: ["suhurata", "suhurerata", "tavg", "trata", "suhu"],
  kelembaban: ["rhrata", "rh", "kelembaban", "kelembapan", "kelembabanrata", "kelembabannisbi"],
  kecepatanAngin: ["kecepatanangin", "angin", "windspeed", "ff"],
  arahAngin: ["arahangin", "winddirection", "dd"],
  curahHujan: ["curahhujan", "hujan", "ch", "rr", "rainfall"],
  evaporasi: ["evaporasi", "penguapan", "evap", "evaporation"],
  catatan: ["catatan", "keterangan", "notes"],
};
const FIELDS = Object.keys(ALIAS);

const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

function getAuth() {
  const raw = process.env.GOOGLE_CREDENTIALS;
  if (!raw) throw new Error("GOOGLE_CREDENTIALS belum diatur di Environment Variables Vercel.");
  let creds;
  try {
    creds = JSON.parse(raw);
  } catch {
    throw new Error("GOOGLE_CREDENTIALS bukan JSON yang valid.");
  }
  return new google.auth.GoogleAuth({
    credentials: creds,
    scopes: [
      "https://www.googleapis.com/auth/drive.readonly",
      "https://www.googleapis.com/auth/spreadsheets.readonly",
    ],
  });
}

function pad(n) {
  return String(n).padStart(2, "0");
}

function toDateString(v) {
  if (v === null || v === undefined || v === "") return "";
  // Nomor seri tanggal Google Sheets / Excel
  if (typeof v === "number" && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})/);
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/); // DD/MM/YYYY (format Indonesia)
  if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  return "";
}

function toValue(v) {
  if (v === null || v === undefined) return "-";
  if (typeof v === "number") return Number.isFinite(v) ? Math.round((v + Number.EPSILON) * 100) / 100 : "-";
  const s = String(v).trim();
  if (s === "" || s === "-") return "-";
  const n = s.replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(n) ? Math.round((parseFloat(n) + Number.EPSILON) * 100) / 100 : s;
}

function tableToRecords(rows, warnings, label) {
  let headerIdx = -1;
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    if ((rows[i] || []).some((c) => ALIAS.tanggal.includes(norm(c)))) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx < 0) {
    warnings.push(`${label}: kolom Tanggal tidak ditemukan, dilewati.`);
    return [];
  }
  const head = rows[headerIdx].map(norm);
  const col = {};
  for (const f of FIELDS) {
    const idx = head.findIndex((h) => ALIAS[f].includes(h));
    if (idx >= 0) col[f] = idx;
  }

  const out = [];
  let skipped = 0;
  let sample = "";
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const tanggal = toDateString(row[col.tanggal]);
    if (!tanggal) {
      const raw = row[col.tanggal];
      if (raw !== undefined && raw !== null && String(raw).trim() !== "") {
        skipped++;
        if (!sample) sample = String(raw).slice(0, 25);
      }
      continue; // baris kosong / total / keterangan
    }
    const rec = { id: tanggal, tanggal, sumber: "drive" };
    for (const f of FIELDS) {
      if (f === "tanggal") continue;
      const raw = col[f] === undefined ? undefined : row[col[f]];
      rec[f] = f === "arahAngin" || f === "catatan" ? (raw ? String(raw).trim() || "-" : "-") : toValue(raw);
    }
    out.push(rec);
  }
  if (skipped > 0) {
    warnings.push(`${label}: ${skipped} baris tanggal tak terbaca (contoh: "${sample}")`);
  }
  if (out.length === 0) {
    warnings.push(`${label}: 0 baris data terbaca`);
  }
  return out;
}

// Parser CSV sederhana (mendukung tanda kutip, pemisah koma atau titik koma)
function parseCsv(text) {
  const clean = text.replace(/^\uFEFF/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] || "";
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ";" : ",";
  const rows = [];
  let row = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (q) {
      if (ch === '"' && clean[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      rows.push(row); row = [];
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

async function listFiles(drive, folderId, depth, acc, path = "") {
  let pageToken;
  do {
    const res = await drive.files.list({
      q: `'${folderId}' in parents and trashed = false`,
      fields: "nextPageToken, files(id, name, mimeType)",
      pageSize: 1000,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    for (const f of res.data.files || []) {
      if (f.mimeType === "application/vnd.google-apps.folder") {
        if (depth < 3) await listFiles(drive, f.id, depth + 1, acc, path ? `${path}/${f.name}` : f.name);
      } else {
        acc.push({ ...f, path });
      }
    }
    pageToken = res.data.nextPageToken;
  } while (pageToken);
}

async function readFile(drive, sheets, file0, warnings) {
  const file = { ...file0, name: file0.path ? `${file0.path}/${file0.name}` : file0.name };
  try {
    if (file.mimeType === "application/vnd.google-apps.spreadsheet") {
      const meta = await sheets.spreadsheets.get({
        spreadsheetId: file.id,
        fields: "sheets.properties.title",
      });
      const ranges = (meta.data.sheets || []).map((s) => `'${s.properties.title.replace(/'/g, "''")}'`);
      if (!ranges.length) return [];
      const res = await sheets.spreadsheets.values.batchGet({
        spreadsheetId: file.id,
        ranges,
        valueRenderOption: "UNFORMATTED_VALUE",
        dateTimeRenderOption: "SERIAL_NUMBER",
      });
      const out = [];
      (res.data.valueRanges || []).forEach((vr, i) => {
        out.push(...tableToRecords(vr.values || [], warnings, `${file.name} / ${ranges[i]}`));
      });
      return out;
    }
    if (file.mimeType === "text/csv" || /\.csv$/i.test(file.name)) {
      const res = await drive.files.get(
        { fileId: file.id, alt: "media", supportsAllDrives: true },
        { responseType: "text" }
      );
      return tableToRecords(parseCsv(String(res.data)), warnings, file.name);
    }
    warnings.push(`${file.name}: format tidak didukung (${file.mimeType})`);
  } catch (err) {
    warnings.push(`${file.name}: ${err?.message || "gagal dibaca"}`);
  }
  return [];
}

async function loadArchive() {
  const auth = getAuth();
  const drive = google.drive({ version: "v3", auth });
  const sheets = google.sheets({ version: "v4", auth });

  const files = [];
  await listFiles(drive, ROOT_FOLDER_ID, 0, files);

  const warnings = [];
  const byDate = new Map();
  const CONCURRENCY = 5;
  let next = 0;
  async function worker() {
    while (next < files.length) {
      const f = files[next++];
      const recs = await readFile(drive, sheets, f, warnings);
      for (const r of recs) byDate.set(r.tanggal, r);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const records = [...byDate.values()].sort((a, b) => b.tanggal.localeCompare(a.tanggal));
  const perYear = {};
  for (const r of records) perYear[r.tanggal.slice(0, 4)] = (perYear[r.tanggal.slice(0, 4)] || 0) + 1;
  return { records, fileCount: files.length, perYear, warnings, updatedAt: new Date().toISOString() };
}

export default async function handler(req, res) {
  try {
    if (req.method !== "GET") {
      res.status(405).json({ error: "Method not allowed" });
      return;
    }

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      res.status(401).json({ error: "Autentikasi diperlukan." });
      return;
    }
    try {
      await assertCanReadKlimatologi(authHeader.slice(7).trim());
    } catch (e) {
      res.status(403).json({ error: e?.message || "Akses ditolak." });
      return;
    }

    const refresh = req.query?.refresh === "1";
    if (!refresh && memo.payload && Date.now() - memo.at < TTL_MS) {
      res.setHeader("Cache-Control", "private, max-age=300");
      res.status(200).json(memo.payload);
      return;
    }

    const payload = await loadArchive();
    memo = { at: Date.now(), payload };
    res.setHeader("Cache-Control", "private, max-age=300");
    res.status(200).json(payload);
  } catch (err) {
    console.error("data-iklim error:", err);
    res.status(500).json({ error: err?.message || "Gagal membaca data dari Google Drive." });
  }
}
