import crypto from "node:crypto";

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

export default async function handler(req, res) {
  try {
    if (req.method === "OPTIONS") {
      res.status(200).end();
      return;
    }
    if (req.method !== "POST") {
      res.status(405).json({ error: "Method not allowed" });
      return;
    }

    const projectId = (process.env.FIREBASE_PROJECT_ID || "knotted-incentive-t6ppv").trim();

    // 1. Verifikasi Firebase ID Token
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      res.status(401).json({ error: "Autentikasi diperlukan untuk menggunakan Asisten Gemini." });
      return;
    }

    try {
      const idToken = authHeader.slice(7).trim();
      const decoded = await verifyFirebaseIdToken(idToken, projectId);
      if (!decoded.email || !decoded.emailVerified) {
        res.status(403).json({ error: "Email akun belum terverifikasi." });
        return;
      }
    } catch (authErr) {
      res.status(401).json({ error: authErr?.message || "Sesi login tidak valid." });
      return;
    }

    // 2. Parsing body dengan aman
    let bodyObj = {};
    if (typeof req.body === "string") {
      bodyObj = JSON.parse(req.body || "{}");
    } else if (req.body && typeof req.body === "object") {
      bodyObj = req.body;
    }

    const { message, history, records } = bodyObj;
    if (!message || typeof message !== "string") {
      res.status(400).json({ error: "Pesan tidak boleh kosong." });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
      res.status(500).json({
        error: "GEMINI_API_KEY belum dikonfigurasi pada Environment Variables Vercel.",
      });
      return;
    }

    // 3. Siapkan konteks 7 hari pengamatan terbaru
    const data = Array.isArray(records) ? [...records] : [];
    data.sort((a, b) => String(b?.tanggal || "").localeCompare(String(a?.tanggal || "")));
    const recentRecords = data.slice(0, 7);

    const recordsText = recentRecords
      .map(
        (r) =>
          `- Tanggal: ${r.tanggal}, Penyinaran: ${r.lamaPenyinaran} jam, Suhu: ${r.suhuMin}°C s/d ${r.suhuMax}°C (Rata-rata: ${r.suhuRerata}°C), Kelembaban: ${r.kelembaban}%, Angin: ${r.kecepatanAngin} km/jam (Arah: ${r.arahAngin || "-"}), Hujan: ${r.curahHujan} mm, Evaporasi: ${r.evaporasi} mm. Catatan: ${r.catatan || "-"}`
      )
      .join("\n");

    const systemInstruction = `Anda adalah Asisten Klimatologi cerdas untuk Stasiun Klimatologi Pusat Penelitian Karet (Puslit Karet), khususnya di Balai Penelitian Sembawa.
Tugas Anda adalah membantu peneliti, staf lapangan, dan petani karet dalam menganalisis data cuaca/klimatologi lapangan serta memberikan rekomendasi budidaya karet yang relevan.

Berikut adalah data pengamatan klimatologi lapangan terbaru (7 hari terakhir):
${recordsText || "(Belum ada data pengamatan terbaru)"}

Panduan memberikan tanggapan:
1. Berikan tanggapan yang profesional, informatif, ramah, dan solutif dalam Bahasa Indonesia yang baik dan benar.
2. Hubungkan analisis cuaca dengan aspek agronomis tanaman karet (Hevea brasiliensis).
3. Sebutkan data riil jika merujuk pada histori pengamatan di atas untuk mendukung argumen analisis klimatologi Anda.`;

    // 4. Panggil Gemini API
    const { GoogleGenAI } = await import("@google/genai");
    const ai = new GoogleGenAI({ apiKey });

    const formattedContents = [];
    if (Array.isArray(history)) {
      for (const turn of history) {
        if (turn && typeof turn.text === "string" && turn.text.trim()) {
          formattedContents.push({
            role: turn.role === "user" ? "user" : "model",
            parts: [{ text: turn.text }],
          });
        }
      }
    }
    formattedContents.push({
      role: "user",
      parts: [{ text: message }],
    });

    const modelsToTry = [
      "gemini-3.8-flash",
      "gemini-3.5-flash-lite",
      "gemini-3.6-flash",
      "gemini-flash-latest",
      "gemini-2.5-flash-lite",
    ];

    let responseText;
    let lastError = null;

    for (const modelName of modelsToTry) {
      try {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: formattedContents,
          config: { systemInstruction },
        });
        if (response?.text) {
          responseText = response.text;
          break;
        }
      } catch (err) {
        lastError = err;
      }
    }

    if (!responseText) {
      const errMsg = lastError?.message || "Gagal memperoleh respon dari Gemini.";
      if (errMsg.includes("503") || errMsg.includes("UNAVAILABLE")) {
        res.status(503).json({
          error: "Layanan Google Gemini sedang sibuk (503). Silakan coba sesaat lagi.",
        });
        return;
      }
      res.status(500).json({ error: errMsg });
      return;
    }

    res.status(200).json({ text: responseText });
  } catch (err) {
    console.error("Gemini API Error:", err);
    res.status(500).json({
      error: err?.message || "Terjadi kesalahan pada server Asisten Gemini.",
    });
  }
}
