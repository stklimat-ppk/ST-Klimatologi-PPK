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
    uid: typeof payload.user_id === "string" ? payload.user_id : typeof payload.sub === "string" ? payload.sub : "",
    email: typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "",
    emailVerified: payload.email_verified === true,
  };
}

/**
 * Pastikan pengguna boleh membaca data klimatologi.
 * Admin: dicocokkan lewat email terverifikasi. Tamu: status users/{uid} dibaca dengan
 * kredensial service account; hanya status "verified" yang diizinkan.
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

  // Tamu: sama seperti isVerifiedGuest() di firestore.rules, yaitu email terverifikasi
  // dan dokumen users/{uid}.status == "verified".
  if (!decoded.emailVerified || !decoded.uid) {
    throw new Error("Email akun Anda belum terverifikasi.");
  }
  const url =
    `https://firestore.googleapis.com/v1/projects/${projectId}` +
    `/databases/${databaseId}/documents/users/${encodeURIComponent(decoded.uid)}`;
  const readDoc = async (bearer) => {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${bearer}` } });
    return { status: r.status, doc: r.ok ? await r.json() : null };
  };

  // 1) Token tamu sendiri: aturan Firestore mengizinkan pemilik membaca dokumennya (tanpa IAM).
  let res = await readDoc(idToken);
  let saInfo = "tidak dicoba";

  // 2) Cadangan: service account (hanya berhasil bila diberi peran Cloud Datastore Viewer).
  if (!res.doc && res.status !== 404) {
    try {
      const client = await getAuth().getClient();
      const saToken = (await client.getAccessToken())?.token;
      if (saToken) {
        const r2 = await readDoc(saToken);
        saInfo = `HTTP ${r2.status}`;
        if (r2.doc || r2.status === 404) res = r2;
      }
    } catch (e) {
      saInfo = `gagal (${e?.message || e})`;
    }
  }

  if (res.status === 404) {
    throw new Error("Akun Anda belum terdaftar sebagai tamu.");
  }
  if (!res.doc) {
    throw new Error(
      `Pemeriksaan akun tamu ditolak Firestore (token pengguna: HTTP ${res.status}; service account: ${saInfo}).`
    );
  }
  if (res.doc?.fields?.status?.stringValue !== "verified") {
    throw new Error("Akun tamu Anda belum diverifikasi admin.");
  }
}

// ===== Pembaca arsip Google Drive =====

const ROOT_FOLDER_ID = (
  process.env.DRIVE_FOLDER_ID || "1I2wC3wANiKJYn74CIlabjaEKknvmh6t0"
).trim();

const TTL_MS = 10 * 60 * 1000;
const MAX_WARNINGS = 60;
let memo = { at: 0, payload: null };

const FIELDS = [
  "tanggal", "lamaPenyinaran", "suhuMax", "suhuMin", "suhuRerata", "kelembaban",
  "kecepatanAngin", "arahAngin", "curahHujan", "evaporasi", "catatan",
];

const MONTHS = {
  jan: 1, januari: 1, january: 1,
  feb: 2, februari: 2, february: 2, pebruari: 2,
  mar: 3, maret: 3, march: 3,
  apr: 4, april: 4,
  mei: 5, mey: 5, may: 5,
  jun: 6, juni: 6, june: 6,
  jul: 7, juli: 7, july: 7,
  agu: 8, agt: 8, agus: 8, agustus: 8, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  okt: 10, oktober: 10, oct: 10, october: 10,
  nov: 11, nop: 11, nopember: 11, november: 11,
  des: 12, desember: 12, dec: 12, december: 12,
};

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
      "https://www.googleapis.com/auth/datastore",
    ],
  });
}

function pad(n) {
  return String(n).padStart(2, "0");
}

function validYmd(y, m, d) {
  y = Number(y); m = Number(m); d = Number(d);
  if (!(y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return "";
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCMonth() !== m - 1) return ""; // mis. 31 Februari
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** meta = { month, year } dari baris "Bulan"/"Tahun" di atas tabel (opsional). */
function toDateString(v, meta) {
  if (v === null || v === undefined || v === "") return "";
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return "";
    return validYmd(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  }
  // Nomor seri tanggal Google Sheets / Excel
  if (typeof v === "number" && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return validYmd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  // Hanya nomor hari (1-31): pakai Bulan/Tahun dari baris meta bila ada
  if (meta && meta.month && meta.year) {
    const dayOnly = typeof v === "number" ? v : /^\d{1,2}$/.test(String(v).trim()) ? Number(String(v).trim()) : NaN;
    if (Number.isInteger(dayOnly) && dayOnly >= 1 && dayOnly <= 31) {
      return validYmd(meta.year, meta.month, dayOnly);
    }
  }
  if (typeof v !== "string") return "";
  const s = v.trim();
  let m = s.match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})/);
  if (m) return validYmd(m[1], m[2], m[3]);
  m = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/); // DD/MM/YYYY (format Indonesia)
  if (m) return validYmd(m[3], m[2], m[1]);
  // "1-Jan-2025", "1 Januari 2017", "Senin, 1 Januari 2017", "01-Des-17"
  m = s.match(/(\d{1,2})[\s\-\/.]+([A-Za-z]{3,10})\.?[\s\-\/.,]+(\d{2,4})\b/);
  if (m) {
    const mon = MONTHS[m[2].toLowerCase()];
    if (mon) {
      let y = Number(m[3]);
      if (m[3].length === 2) y += y < 50 ? 2000 : 1900; // "91" = 1991, "17" = 2017
      return validYmd(y, mon, m[1]);
    }
  }
  return "";
}

function toValue(v) {
  if (v === null || v === undefined) return "-";
  if (typeof v === "number") return Number.isFinite(v) ? Math.round((v + Number.EPSILON) * 100) / 100 : "-";
  if (v instanceof Date) return "-";
  const s = String(v).trim();
  if (s === "" || s === "-") return "-";
  const n = s.replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(n) ? Math.round((parseFloat(n) + Number.EPSILON) * 100) / 100 : s;
}

// Cocokkan kolom berdasarkan kata kunci pada judul (judul bertingkat sudah digabung).
function classify(parts) {
  const joined = parts.join("|");
  const has = (...ks) => ks.some((k) => joined.includes(k));
  const exact = (...ks) => parts.some((p) => ks.includes(p));
  if (has("tanggal") || exact("tgl", "date")) return "tanggal";
  if (has("catatan", "keterangan") || exact("notes")) return "catatan";
  if (has("penyinaran", "sunshine")) return "lamaPenyinaran";
  if (has("lembab", "lembap", "humidity") || exact("rh", "rhrata")) return "kelembaban";
  if (has("arah") || exact("dd")) return "arahAngin";
  if (has("angin", "windspeed") || exact("ff")) return "kecepatanAngin";
  if (has("hujan", "rainfall") || exact("ch", "rr")) return "curahHujan";
  if (has("evapor", "penguapan")) return "evaporasi";
  if (has("maks", "max") || exact("tx", "tmax")) return "suhuMax";
  if (has("min") || exact("tn", "tmin")) return "suhuMin";
  if (has("ratarata", "rerata", "avg", "average") || exact("trata", "tavg", "suhu")) return "suhuRerata";
  return null;
}

const SUMMARY_LABEL = /^(jumlah|jml|total|sum|ratarata|rerata|rata|avg|average|maks|max|maksimum|min|minimum|ket|keterangan|catatan|note|notes)/;

function readMeta(rows, upTo) {
  const meta = { month: 0, year: 0 };
  for (let i = 0; i < upTo; i++) {
    const row = rows[i] || [];
    for (let k = 0; k < row.length; k++) {
      const cell = row[k];
      if (cell === null || cell === undefined || typeof cell === "object") continue;
      const text = String(cell).trim();
      const n = norm(text);
      const nextVal = () => {
        for (let j = k + 1; j < row.length; j++) {
          const c = row[j];
          if (c !== null && c !== undefined && String(c).trim() !== "" && String(c).trim() !== ":") {
            return String(c).replace(/^[\s:]+/, "").trim();
          }
        }
        return "";
      };
      let m = text.match(/^bulan\s*:?\s*([A-Za-z]+)/i);
      if (n === "bulan") {
        const mon = MONTHS[norm(nextVal())];
        if (mon && !meta.month) meta.month = mon;
      } else if (m && MONTHS[m[1].toLowerCase()] && !meta.month) {
        meta.month = MONTHS[m[1].toLowerCase()];
      }
      m = text.match(/^tahun\s*:?\s*(\d{4})/i);
      if (n === "tahun") {
        const y = parseInt(nextVal(), 10);
        if (y >= 1900 && y <= 2100 && !meta.year) meta.year = y;
      } else if (m && !meta.year) {
        meta.year = Number(m[1]);
      }
    }
  }
  return meta;
}

function tableToRecords(rows, warnings, label) {
  // 1) Cari baris judul: baris yang punya sel "Tanggal"
  let headerIdx = -1;
  for (let i = 0; i < Math.min(rows.length, 25); i++) {
    if ((rows[i] || []).some((c) => classify([norm(c)]) === "tanggal" && norm(c).length <= 25)) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx < 0) {
    warnings.push(`${label}: kolom Tanggal tidak ditemukan, dilewati.`);
    return [];
  }

  const meta = readMeta(rows, headerIdx);

  // kolom Tanggal = kolom pertama pada baris judul yang berisi "tanggal"
  const tglCol = (rows[headerIdx] || []).findIndex(
    (c) => classify([norm(c)]) === "tanggal" && norm(c).length <= 25
  );

  // 2) Awal data = baris pertama setelah judul yang kolom Tanggal-nya berupa tanggal
  let dataStart = -1;
  for (let r = headerIdx + 1; r < Math.min(rows.length, headerIdx + 7); r++) {
    if (toDateString((rows[r] || [])[tglCol], meta)) {
      dataStart = r;
      break;
    }
  }
  const headerRows = [];
  const lastHeader = dataStart > 0 ? dataStart - 1 : headerIdx;
  for (let r = headerIdx; r <= lastHeader; r++) headerRows.push(rows[r] || []);

  // 3) Gabungkan judul bertingkat per kolom, lalu cocokkan
  const width = Math.max(...headerRows.map((r) => r.length), 0);
  const col = {};
  for (let j = 0; j < width; j++) {
    const parts = [];
    for (const hr of headerRows) {
      const p = norm(hr[j]);
      if (p && parts[parts.length - 1] !== p) parts.push(p);
    }
    if (!parts.length) continue;
    const f = j === tglCol ? "tanggal" : classify(parts);
    if (f && col[f] === undefined) col[f] = j;
  }
  col.tanggal = tglCol;

  // 4) Baca baris data
  const out = [];
  let skipped = 0;
  let sample = "";
  for (let r = lastHeader + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const rawDate = row[col.tanggal];
    const tanggal = toDateString(rawDate, meta);
    if (!tanggal) {
      if (rawDate !== undefined && rawDate !== null && String(rawDate).trim() !== "") {
        const n = norm(rawDate);
        if (!SUMMARY_LABEL.test(n)) {
          skipped++;
          if (!sample) sample = String(rawDate).slice(0, 25);
        }
      }
      continue; // baris kosong / jumlah / keterangan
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

// Nilai sel exceljs -> nilai biasa (angka, teks, atau Date)
function cellVal(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === "object") {
    if ("result" in v) return cellVal(v.result);
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join("");
    if ("text" in v) return cellVal(v.text);
    return null; // error / hyperlink tanpa teks
  }
  return v;
}

// File .xlsx dibaca satu per satu agar memori fungsi Vercel tidak habis.
let xlsxQueue = Promise.resolve();
function runXlsx(fn) {
  const p = xlsxQueue.then(fn, fn);
  xlsxQueue = p.catch(() => {});
  return p;
}

async function readXlsx(drive, file, warnings) {
  let ExcelJS;
  try {
    const mod = await import("exceljs");
    ExcelJS = mod.default || mod;
  } catch {
    warnings.push(`${file.name}: paket exceljs tidak tersedia, file .xlsx dilewati.`);
    return [];
  }
  const res = await drive.files.get(
    { fileId: file.id, alt: "media", supportsAllDrives: true },
    { responseType: "arraybuffer" }
  );
  let wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(res.data));
  const out = [];
  wb.eachSheet((ws) => {
    const rows = [];
    ws.eachRow({ includeEmpty: true }, (row, rn) => {
      const vals = row.values || [];
      const arr = [];
      for (let c = 1; c < vals.length; c++) arr.push(cellVal(vals[c]));
      rows[rn - 1] = arr;
    });
    for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    out.push(...tableToRecords(rows, warnings, `${file.name} / ${ws.name}`));
  });
  wb = null;
  return out;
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
        const sub = path ? `${path}/${f.name}` : f.name;
        acc.folders.push(sub);
        if (depth < 5) await listFiles(drive, f.id, depth + 1, acc, sub);
      } else {
        acc.files.push({ ...f, path });
      }
    }
    pageToken = res.data.nextPageToken;
  } while (pageToken);
}

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function filePriority(file) {
  if (file.mimeType === "application/vnd.google-apps.spreadsheet") return 3; // Google Sheets
  if (file.mimeType === "text/csv" || /\.csv$/i.test(file.name)) return 2; // CSV
  return 1; // xlsx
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
    if (file.mimeType === XLSX_MIME || /\.xls[xm]$/i.test(file.name)) {
      return await runXlsx(() => readXlsx(drive, file, warnings));
    }
    if (file.mimeType === "application/vnd.ms-excel" || /\.xls$/i.test(file.name)) {
      warnings.push(`${file.name}: format .xls lama tidak didukung, simpan ulang sebagai .xlsx atau Google Sheets.`);
      return [];
    }
    warnings.push(`${file.name}: format tidak didukung (${file.mimeType})`);
  } catch (err) {
    warnings.push(`${file.name}: ${err?.message || "gagal dibaca"}`);
  }
  return [];
}

const filledCount = (r) =>
  FIELDS.filter((f) => !["tanggal", "arahAngin", "catatan"].includes(f) && r[f] !== "-").length;

// true bila `cand` lebih layak dipakai daripada `cur` untuk tanggal yang sama
function isBetter(cand, cur) {
  const cf = filledCount(cand.rec);
  const uf = filledCount(cur.rec);
  if ((cf > 0) !== (uf > 0)) return cf > 0; // yang berisi data menang atas yang kosong
  if (cand.prio !== cur.prio) return cand.prio > cur.prio; // Google Sheets > CSV > xlsx
  return cf > uf;
}

async function loadArchive() {
  const auth = getAuth();
  const drive = google.drive({ version: "v3", auth });
  const sheets = google.sheets({ version: "v4", auth });

  const acc = { files: [], folders: [] };
  await listFiles(drive, ROOT_FOLDER_ID, 0, acc);
  const files = acc.files.sort((a, b) =>
    `${a.path}/${a.name}`.localeCompare(`${b.path}/${b.name}`)
  );

  const warnings = [];
  const results = new Array(files.length);
  const CONCURRENCY = 5;
  let next = 0;
  async function worker() {
    while (next < files.length) {
      const i = next++;
      results[i] = await readFile(drive, sheets, files[i], warnings);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const byDate = new Map();
  const folderCount = {};
  files.forEach((f, i) => {
    const recs = results[i] || [];
    folderCount[f.path] = (folderCount[f.path] || 0) + recs.length;
    const prio = filePriority(f);
    for (const rec of recs) {
      const cand = { rec, prio };
      const cur = byDate.get(rec.tanggal);
      if (!cur || isBetter(cand, cur)) byDate.set(rec.tanggal, cand);
    }
  });

  // Folder yang tidak menghasilkan satu pun data (termasuk subfoldernya)
  const foldersWithoutData = acc.folders
    .filter((p) => {
      let total = 0;
      for (const [k, v] of Object.entries(folderCount)) {
        if (k === p || k.startsWith(p + "/")) total += v;
      }
      return total === 0;
    })
    .sort();

  const records = [...byDate.values()].map((x) => x.rec).sort((a, b) => b.tanggal.localeCompare(a.tanggal));
  const perYear = {};
  for (const r of records) perYear[r.tanggal.slice(0, 4)] = (perYear[r.tanggal.slice(0, 4)] || 0) + 1;

  if (foldersWithoutData.length) {
    warnings.unshift(`Folder tanpa data terbaca: ${foldersWithoutData.join(", ")}`);
  }
  const trimmed =
    warnings.length > MAX_WARNINGS
      ? [...warnings.slice(0, MAX_WARNINGS), `...dan ${warnings.length - MAX_WARNINGS} peringatan lainnya`]
      : warnings;

  return {
    records,
    fileCount: files.length,
    perYear,
    foldersWithoutData,
    warnings: trimmed,
    updatedAt: new Date().toISOString(),
  };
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
