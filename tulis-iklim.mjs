// api/tulis-iklim.mjs
// Menulis satu hari data iklim ke Google Sheets "Data Iklim <tahun>".
// Hanya admin (email terverifikasi) yang boleh memanggil. Tanpa dependensi luar.
import crypto from "node:crypto";

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "knotted-incentive-t6ppv";
const ADMIN_EMAIL = "stklimat.ppk@gmail.com";
// ID spreadsheet per tahun. Tahun lain bisa ditambah lewat env SHEET_IDS, contoh: {"2028":"ID..."}
const SHEET_IDS = {
  "2026": "1j703ztyPKB3QZdsHw1INORuiX-FeMPpGHx6Yc5RDzms",
  "2027": "1S3BgMrTdGC_SQ72nsJYbRPNlUACLOUyqAPY6b9uoraU",
  ...(safeJson(process.env.SHEET_IDS) || {}),
};
const BULAN = ["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];
// Kolom yang boleh ditulis. Kolom E (rata-rata suhu) dan baris total berumus, tidak disentuh.
const KOLOM = { penyinaran: "B", suhuMax: "C", suhuMin: "D", lembab: "F", angin: "G", hujan: "H", evaporasi: "I" };

function safeJson(s) { try { return s ? JSON.parse(s) : null; } catch { return null; } }
const b64u = (x) => Buffer.from(x).toString("base64url");
const part = (s) => JSON.parse(Buffer.from(s, "base64url").toString("utf8"));
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

let certCache = { certs: null, exp: 0 };
async function getCerts() {
  if (certCache.certs && Date.now() < certCache.exp) return certCache.certs;
  const r = await fetch("https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com");
  if (!r.ok) throw new HttpError(500, "Gagal mengambil sertifikat verifikasi login (HTTP " + r.status + ")");
  certCache = { certs: await r.json(), exp: Date.now() + 3600 * 1000 };
  return certCache.certs;
}

async function verifyIdToken(token) {
  const p = String(token || "").split(".");
  if (p.length !== 3) throw new HttpError(401, "Token login tidak valid");
  let header, payload;
  try { header = part(p[0]); payload = part(p[1]); } catch { throw new HttpError(401, "Token login tidak terbaca"); }
  if (header.alg !== "RS256") throw new HttpError(401, "Algoritma token tidak didukung");
  const pem = (await getCerts())[header.kid];
  if (!pem) throw new HttpError(401, "Kunci token tidak dikenal, silakan login ulang");
  const pub = new crypto.X509Certificate(pem).publicKey;
  const ok = crypto.verify("RSA-SHA256", Buffer.from(p[0] + "." + p[1]), pub, Buffer.from(p[2], "base64url"));
  const now = Math.floor(Date.now() / 1000);
  if (!ok || payload.aud !== PROJECT_ID || payload.iss !== "https://securetoken.google.com/" + PROJECT_ID
      || !payload.sub || !(payload.exp > now)) throw new HttpError(401, "Login tidak valid atau kedaluwarsa");
  return payload;
}

let tokCache = { token: null, exp: 0 };
async function getAccessToken() {
  if (tokCache.token && Date.now() < tokCache.exp) return tokCache.token;
  const creds = safeJson(process.env.GOOGLE_CREDENTIALS);
  if (!creds || !creds.client_email || !creds.private_key) throw new HttpError(500, "GOOGLE_CREDENTIALS belum diisi atau bukan JSON yang benar");
  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." + b64u(JSON.stringify({
    iss: creds.client_email, scope: "https://www.googleapis.com/auth/spreadsheets",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
  }));
  const sig = crypto.sign("RSA-SHA256", Buffer.from(unsigned), creds.private_key).toString("base64url");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: unsigned + "." + sig }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new HttpError(500, "Gagal mendapat akses Google: " + (j.error_description || j.error || r.status));
  tokCache = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 - 60000 };
  return tokCache.token;
}

async function sheetsFetch(url, opts, token) {
  const r = await fetch(url, { ...opts, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = (j.error && j.error.message) || String(r.status);
    const hint = r.status === 403 ? " (pastikan file dibagikan ke service account sebagai Editor)" : r.status === 404 ? " (ID spreadsheet atau nama sheet salah)" : "";
    throw new HttpError(502, "Google Sheets: " + msg + hint);
  }
  return j;
}

function angka(v, nama) {
  if (v === null || v === "" || v === "-") return "";
  const n = typeof v === "number" ? v : Number(String(v).trim().replace(",", "."));
  if (!Number.isFinite(n)) throw new HttpError(400, "Nilai " + nama + " bukan angka: " + v);
  return n;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method !== "POST") throw new HttpError(405, "Gunakan metode POST");
    const auth = String(req.headers.authorization || req.headers.Authorization || "");
    if (!auth.startsWith("Bearer ")) throw new HttpError(401, "Belum login");
    const user = await verifyIdToken(auth.slice(7));
    if (!(user.email_verified === true && String(user.email || "").toLowerCase() === ADMIN_EMAIL))
      throw new HttpError(403, "Hanya admin yang boleh menulis data");

    const body = typeof req.body === "string" ? safeJson(req.body) : req.body;
    if (!body) throw new HttpError(400, "Isi permintaan kosong");
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(body.tanggal || ""));
    if (!m) throw new HttpError(400, "Tanggal harus berformat YYYY-MM-DD");
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) throw new HttpError(400, "Tanggal tidak ada di kalender");
    const sheetId = SHEET_IDS[String(y)];
    if (!sheetId) return res.status(200).json({ ok: true, skipped: true, reason: "Tahun " + y + " belum punya spreadsheet" });

    const data = [];
    const written = {};
    const sheet = BULAN[mo - 1];
    const row = 9 + d; // tanggal 1 = baris 10
    for (const [nama, kol] of Object.entries(KOLOM)) {
      if (!(nama in body)) continue; // field yang tidak dikirim tidak diubah
      const v = angka(body[nama], nama);
      written[nama] = v;
      data.push({ range: "'" + sheet + "'!" + kol + row, values: [[v]] });
    }
    if (!data.length) throw new HttpError(400, "Tidak ada nilai yang dikirim");

    const token = await getAccessToken();
    const base = "https://sheets.googleapis.com/v4/spreadsheets/" + sheetId;
    // Pengaman: sel tanggal di kolom A baris itu harus sama dengan tanggal yang dikirim.
    const cek = await sheetsFetch(base + "/values/" + encodeURIComponent("'" + sheet + "'!A" + row)
      + "?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER", { method: "GET" }, token);
    const serial = Math.round((Date.UTC(y, mo - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
    const ada = cek.values && cek.values[0] && cek.values[0][0];
    if (ada !== serial) throw new HttpError(409, "Baris tanggal di sheet " + sheet + " tidak cocok (A" + row + "). Template mungkin berubah.");

    await sheetsFetch(base + "/values:batchUpdate", {
      method: "POST", body: JSON.stringify({ valueInputOption: "RAW", data }),
    }, token);
    res.status(200).json({ ok: true, sheet, row, written });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    res.status(status).json({ ok: false, error: e.message || "Kesalahan tidak diketahui" });
  }
}
