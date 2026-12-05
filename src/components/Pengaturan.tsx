import { Clipboard, BookOpen, Clock, Info, CheckCircle2 } from 'lucide-react';

export default function Pengaturan() {
  const parametersInfo = [
    {
      name: 'Lama Penyinaran (jam)',
      method: 'Kartu Campbell Stokes',
      formula: 'Panjang kartu hangus terbakar sinar surya diukur dalam pecahan desimal jam.',
      agronomy: 'Lama penyinaran minimal harian yang stabil diperlukan tumbuhan karet untuk melangsungkan fotosintesis guna menghasilkan glukosa penyusun utama sel lateks.'
    },
    {
      name: 'Suhu Udara (°C)',
      method: 'Termometer Bola Kering & Bola Basah',
      formula: 'Pengukuran ekstrem harian tertinggi, terendah, dan formula rerata otomatis.',
      agronomy: 'Suhu lingkungan optimal berkisar antara 24°C - 28°C. Suhu dingin di pagi hari (~22°C) mengoptimalkan turgor pembuluh lateks, memberikan curahan getah maksimal saat disadap pukul 5-6 pagi.'
    },
    {
      name: 'Kelembaban Nisbi (%)',
      method: 'Psikrometer Assmann / Sangkar Meteorologi',
      formula: 'Rasio uap air udara dihitung otomatis dalam persentase (%).',
      agronomy: 'Kelembaban tinggi (>85%) yang disertai kabut rentan memicu penyakit gugur daun karet akibat jamur Colletotrichum gloeosporioides atau penyakit bidang sadap basah.'
    },
    {
      name: 'Kecepatan Angin (km/jam)',
      method: 'Cup Anemometer',
      formula: 'Laju putaran mangkuk angin dikonversi menjadi satuan kilometer per jam.',
      agronomy: 'Kecepatan angin tinggi berisiko mematahkan dahan rentan klon karet tertentu, serta mempercepat penguapan tanah.'
    },
    {
      name: 'Curah Hujan (mm)',
      method: 'Penakar Hujan Observatorium (Ombrometer)',
      formula: 'Volume air hujan yang tertampung dibagi luas corong penangkar (ukur air dalam gelas ukur).',
      agronomy: 'Hujan >10 mm membasahi kulit sadap (batang basah), sehingga dilarang menyadap agar tidak memicu infeksi penyakit kulit kayu (Bark rot) atau mengencerkan lateks.'
    },
    {
      name: 'Evaporasi (mm)',
      method: 'Hook Gauge Pancuran Evaporimeter Kelas A',
      formula: 'Selisih ketinggian jarum Hook Gauge harian disesuaikan dengan curah hujan hari yang bersangkutan.',
      agronomy: 'Nilai evaporasi krusial untuk menghitung neraca air tanah perkebunan rubber demi menghindari cekaman stres air.'
    }
  ];

  return (
    <div className="space-y-6">
      {/* Title */}
      <div>
        <h2 className="font-display text-base font-bold text-slate-800 md:text-lg flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-emerald-600" />
          Metodologi Pengamatan Parameter Lapangan
        </h2>
        <p className="font-sans text-xs text-slate-500">
          Spesifikasi parameter klimatologi Sembawa dan agronomis komoditi tanaman karet (Hevea brasiliensis)
        </p>
      </div>

      <div className="rounded-2xl border border-slate-100 bg-white p-5 md:p-6 shadow-sm space-y-5">
        <h3 className="font-display text-xs font-bold uppercase tracking-wider text-slate-400 border-b border-slate-50 pb-2.5 flex items-center gap-1.5">
          <Info className="h-4.5 w-4.5 text-slate-500" />
          Metode &amp; Instrumen Pengamatan Parameter Klimatologi
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {parametersInfo.map((p, idx) => (
            <div key={idx} className="p-4 bg-slate-50 border border-slate-100 dark:border-slate-800/10 rounded-xl space-y-3 leading-normal flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
                  <span className="font-display text-xs font-bold text-slate-800">{p.name}</span>
                  <span className="rounded-full bg-emerald-100 dark:bg-emerald-950/40 px-2.5 py-0.5 text-[9px] font-bold text-emerald-800 dark:text-emerald-400 self-start sm:self-auto uppercase tracking-wide">
                    Alat: {p.method}
                  </span>
                </div>
                
                <div className="text-[11px] text-slate-650 space-y-1">
                  <p>
                    <span className="font-bold text-slate-500">Metode &amp; Rumus:</span> {p.formula}
                  </p>
                </div>
              </div>

              <div className="italic bg-white border border-slate-100 rounded-lg p-3 text-emerald-900 border-l-3 border-l-emerald-600 mt-2 text-[11px] leading-relaxed">
                <span className="font-semibold not-italic text-slate-550 block mb-0.5 font-sans">Dampak bagi Tanaman Karet:</span>
                "{p.agronomy}"
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
