import crypto from "node:crypto";

export async function verifyFirebaseIdToken(idToken, projectId) {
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
export async function assertCanReadKlimatologi(idToken) {
  const projectId = (process.env.FIREBASE_PROJECT_ID || "knotted-incentive-t6ppv").trim();
  const databaseId = (
    process.env.FIRESTORE_DATABASE_ID || "ai-studio-d59b0db5-5b8b-4fe3-98a8-a271b5213de5"
  ).trim();

  await verifyFirebaseIdToken(idToken, projectId);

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
