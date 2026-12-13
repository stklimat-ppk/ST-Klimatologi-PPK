import { GoogleGenAI } from "@google/genai";
import { initializeApp, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

// Inisialisasi Firebase Admin TANPA import file JSON
if (!getApps().length) {
  initializeApp({
    projectId: process.env.FIREBASE_PROJECT_ID || "knotted-incentive-t6ppv",
  });
}

const adminAuth = getAuth();

export default async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.status(200).end();
    return;
  }
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  // === PENGAMANAN BARU: Cek apakah user sudah login via Firebase ===
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Anda harus login terlebih dahulu untuk memakai Asisten Gemini." });
    return;
  }

  try {
    const idToken = authHeader.slice(7).trim(); // Ambil token setelah kata "Bearer "
    const decoded = await adminAuth.verifyIdToken(idToken);
    if (!decoded.email_verified) {
      res.status(403).json({ error: "Email akun belum terverifikasi." });
      return;
    }
  } catch {
    res.status(401).json({ error: "Sesi login tidak valid atau kedaluwarsa. Silakan login ulang." });
    return;
  }
  // =================================================================

  try {
    let bodyObj = {};
    if (typeof req.body === "string") {
      bodyObj = JSON.parse(req.body || "{}");
    } else if (req.body && typeof req.body === "object") {
      bodyObj = req.body;
    }

    const { message, history, records } = bodyObj;
    if (!message || typeof message !== "string") {
      res.status(400).json({ error: "Pesan tidak boleh kosong" });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
      res.status(500).json({
        error: "GEMINI_API_KEY belum dikonfigurasi pada Vercel Environment Variables.",
      });
      return;
    }

    const data = Array.isArray(records) ? [...records] : [];
    data.sort((a, b) => String(b.tanggal || "").localeCompare(String(a.tanggal || "")));
    const recentRecords = data.slice(0, 7);

    const recordsText = recentRecords
      .map(
        (r) =>
          `- Tanggal: ${r.tanggal}, Penyinaran: ${r.lamaPenyinaran} jam, Suhu: ${r.suhuMin}°C s/d ${r.suhuMax}°C (Rata-rata: ${r.suhuRerata}°C), Kelembaban: ${r.kelembaban}%, Angin: ${r.kecepatanAngin} km/jam, Hujan: ${r.curahHujan} mm, Evaporasi: ${r.evaporasi} mm. Catatan: ${r.catatan || "-"}`
      )
      .join("\n");

    const systemInstruction = `Anda adalah Asisten Klimatologi cerdas untuk Stasiun Klimatologi Pusat Penelitian Karet (Puslit Karet), khususnya di Balai Penelitian Sembawa.
Tugas Anda adalah membantu peneliti, staf lapangan, dan petani karet dalam menganalisis data cuaca/klimatologi lapangan serta memberikan rekomendasi budidaya karet yang relevan.

Berikut adalah data pengamatan klimatologi lapangan terbaru (7 hari terakhir):
${recordsText || "(Belum ada data pengamatan terbaru)"}

Berikan tanggapan yang profesional, informatif, ramah, dan solutif dalam Bahasa Indonesia yang baik dan benar.`;

    const ai = new GoogleGenAI({ apiKey });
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
    formattedContents.push({
      role: "user",
      parts: [{ text: message }],
    });

    const modelsToTry = ["gemini-2.5-flash", "gemini-2.5-flash-lite"];
    let responseText;
    let lastError = null;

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
      } catch (err) {
        lastError = err;
      }
    }

    if (!responseText) {
      res.status(500).json({ error: lastError?.message || "Gagal memperoleh respon dari Gemini." });
      return;
    }

    res.status(200).json({ text: responseText });
  } catch (err) {
    res.status(500).json({ error: err?.message || "Terjadi kesalahan pada server Asisten Gemini." });
  }
}
