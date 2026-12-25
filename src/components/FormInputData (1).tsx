import React, { useState, useEffect, useRef } from 'react';
import { X, HelpCircle, Activity, Info, Calendar, RotateCcw } from 'lucide-react';
import { KlimatologiRecord } from '../types';
import { saveKlimatologiRecordToFirestore } from '../lib/firestoreService';
import { tulisKeSheets } from '../lib/sheetsWriter';

const NO_RECORDS: KlimatologiRecord[] = [];

interface FormInputDataProps {
  onClose: () => void;
  onSubmitSuccess: (newRecord: KlimatologiRecord) => void;
  editingRecord?: KlimatologiRecord | null;
  existingRecords?: KlimatologiRecord[]; // dipakai untuk auto-isi kolom Ke-n dari data hari sebelumnya
}

export default function FormInputData({ onClose, onSubmitSuccess, editingRecord, existingRecords = NO_RECORDS }: FormInputDataProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form Fields - Default '-' for observation columns when no data is entered
  const [tanggal, setTanggal] = useState('');
  const [lamaPenyinaran, setLamaPenyinaran] = useState('-');
  const [suhuMax, setSuhuMax] = useState('-');
  const [suhuMin, setSuhuMin] = useState('-');
  const [suhuRerata, setSuhuRerata] = useState('-');
  const [kelembaban, setKelembaban] = useState('-');
  const [kecepatanAngin, setKecepatanAngin] = useState('-');
  const [curahHujan, setCurahHujan] = useState('-');
  
  // Kelembaban entry mode ('psikrometer' | 'tiga_waktu' | 'langsung')
  const [humidityInputMode, setHumidityInputMode] = useState<'psikrometer' | 'tiga_waktu' | 'langsung'>('psikrometer');
  
  // Psikrometer BK/BB states (3 observation times) - default '-'
  const [bolaKeringPagi, setBolaKeringPagi] = useState('-');
  const [bolaBasahPagi, setBolaBasahPagi] = useState('-');
  const [bolaKeringSiang, setBolaKeringSiang] = useState('-');
  const [bolaBasahSiang, setBolaBasahSiang] = useState('-');
  const [bolaKeringSore, setBolaKeringSore] = useState('-');
  const [bolaBasahSore, setBolaBasahSore] = useState('-');

  // Directly input relative humidity states (3 observation times) - default '-'
  const [kelembabanPagi, setKelembabanPagi] = useState('-');
  const [kelembabanSiang, setKelembabanSiang] = useState('-');
  const [kelembabanSore, setKelembabanSore] = useState('-');

  // Evaporasi entry mode (direct vs hook gauge) - default '-'
  const [useHookCalculator, setUseHookCalculator] = useState(true);
  const [hookAwal, setHookAwal] = useState('-');
  const [hookAkhir, setHookAkhir] = useState('-');
  const [evaporasi, setEvaporasi] = useState('-');

  // Kecepatan Angin entry mode (direct vs anemometer counter) - default '-'
  const [useAnemometerCalculator, setUseAnemometerCalculator] = useState(true);
  const [anemometerAwal, setAnemometerAwal] = useState('-');
  const [anemometerAkhir, setAnemometerAkhir] = useState('-');

  // Penanda kolom Ke-n yang terisi otomatis dari data hari sebelumnya (berisi tanggal sumber YYYY-MM-DD)
  const [anemometerAuto, setAnemometerAuto] = useState<string | null>(null);
  const [hookAuto, setHookAuto] = useState<string | null>(null);
  // Pemicu manual untuk tombol "Reset otomatis"
  const [autoFillTick, setAutoFillTick] = useState(0);
  const forceAutoFill = useRef(false);

  const [catatan, setCatatan] = useState('-');

  // Helper to ensure empty or undefined fields become '-'
  const toDash = (val: any): string => {
    if (val === undefined || val === null || val === '' || val === '-') return '-';
    return String(val);
  };

  // Quick reset all observation fields to '-'
  const handleSetAllToDash = () => {
    setLamaPenyinaran('-');
    setSuhuMax('-');
    setSuhuMin('-');
    setSuhuRerata('-');
    setBolaKeringPagi('-');
    setBolaBasahPagi('-');
    setBolaKeringSiang('-');
    setBolaBasahSiang('-');
    setBolaKeringSore('-');
    setBolaBasahSore('-');
    setKelembabanPagi('-');
    setKelembabanSiang('-');
    setKelembabanSore('-');
    setKelembaban('-');
    // Kolom Ke-n yang terisi otomatis dari data kemarin tidak ikut dikosongkan
    if (!anemometerAuto) setAnemometerAwal('-');
    setAnemometerAkhir('-');
    setKecepatanAngin('-');
    setCurahHujan('-');
    if (!hookAuto) setHookAwal('-');
    setHookAkhir('-');
    setEvaporasi('-');
    setCatatan('-');
  };

  // Numeric input handler that allows typing digits, decimal point, and '-'
  const handleNumberInput = (setter: React.Dispatch<React.SetStateAction<string>>) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (val === '' || val === '-' || /^-?\d*\.?\d*$/.test(val)) {
      setter(val);
    }
  };

  // Auto-select text when focusing on an input with '-' so user can type immediately
  const handleFocus = (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.target.value === '-') {
      e.target.select();
    }
  };

  // Restore '-' if input is left blank upon blur
  const handleBlur = (setter: React.Dispatch<React.SetStateAction<string>>) => (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const v = e.target.value.trim();
    if (v === '' || v === '-') {
      setter('-');
    }
  };

  // Set initial state if editing or new
  useEffect(() => {
    if (editingRecord) {
      setTanggal(editingRecord.tanggal);
      setLamaPenyinaran(toDash(editingRecord.lamaPenyinaran));
      setSuhuMax(toDash(editingRecord.suhuMax));
      setSuhuMin(toDash(editingRecord.suhuMin));
      setSuhuRerata(toDash(editingRecord.suhuRerata));
      setKelembaban(toDash(editingRecord.kelembaban));
      setKecepatanAngin(toDash(editingRecord.kecepatanAngin));
      setCurahHujan(toDash(editingRecord.curahHujan));
      setCatatan(editingRecord.catatan && editingRecord.catatan !== '-' ? editingRecord.catatan : '-');
      
      if (editingRecord.bolaKeringPagi !== undefined && editingRecord.bolaKeringPagi !== null && editingRecord.bolaKeringPagi !== '-' &&
          editingRecord.bolaBasahPagi !== undefined && editingRecord.bolaBasahPagi !== null && editingRecord.bolaBasahPagi !== '-') {
        setHumidityInputMode('psikrometer');
        setBolaKeringPagi(toDash(editingRecord.bolaKeringPagi));
        setBolaBasahPagi(toDash(editingRecord.bolaBasahPagi));
        setBolaKeringSiang(toDash(editingRecord.bolaKeringSiang));
        setBolaBasahSiang(toDash(editingRecord.bolaBasahSiang));
        setBolaKeringSore(toDash(editingRecord.bolaKeringSore));
        setBolaBasahSore(toDash(editingRecord.bolaBasahSore));
        setKelembabanPagi(toDash(editingRecord.kelembabanPagi));
        setKelembabanSiang(toDash(editingRecord.kelembabanSiang));
        setKelembabanSore(toDash(editingRecord.kelembabanSore));
      } else if (editingRecord.kelembabanPagi !== undefined && editingRecord.kelembabanPagi !== null && editingRecord.kelembabanPagi !== '-' &&
                 editingRecord.kelembabanSiang !== undefined && editingRecord.kelembabanSiang !== null && editingRecord.kelembabanSiang !== '-') {
        setHumidityInputMode('tiga_waktu');
        setKelembabanPagi(toDash(editingRecord.kelembabanPagi));
        setKelembabanSiang(toDash(editingRecord.kelembabanSiang));
        setKelembabanSore(toDash(editingRecord.kelembabanSore));
      } else {
        setHumidityInputMode('langsung');
        setKelembaban(toDash(editingRecord.kelembaban));
      }

      if (editingRecord.hookAwal !== undefined && editingRecord.hookAwal !== null && editingRecord.hookAwal !== '-' &&
          editingRecord.hookAkhir !== undefined && editingRecord.hookAkhir !== null && editingRecord.hookAkhir !== '-') {
        setUseHookCalculator(true);
        setHookAwal(toDash(editingRecord.hookAwal));
        setHookAkhir(toDash(editingRecord.hookAkhir));
        setEvaporasi(toDash(editingRecord.evaporasi));
      } else {
        setUseHookCalculator(false);
        setEvaporasi(toDash(editingRecord.evaporasi));
      }

      if (editingRecord.anemometerAwal !== undefined && editingRecord.anemometerAwal !== null && editingRecord.anemometerAwal !== '-' &&
          editingRecord.anemometerAkhir !== undefined && editingRecord.anemometerAkhir !== null && editingRecord.anemometerAkhir !== '-') {
        setUseAnemometerCalculator(true);
        setAnemometerAwal(toDash(editingRecord.anemometerAwal));
        setAnemometerAkhir(toDash(editingRecord.anemometerAkhir));
        setKecepatanAngin(toDash(editingRecord.kecepatanAngin));
      } else {
        setUseAnemometerCalculator(false);
        setKecepatanAngin(toDash(editingRecord.kecepatanAngin));
      }
    } else {
      const today = new Date().toISOString().split('T')[0];
      setTanggal(today);
      handleSetAllToDash();
    }
  }, [editingRecord]);

  // ===== Auto-isi kolom Ke-n dari data hari sebelumnya =====
  // Nilai Ke-(n+1) pada record hari sebelumnya = nilai Ke-n untuk hari yang diinput.
  const isFilledNum = (v: unknown): boolean =>
    v !== undefined && v !== null && v !== '' && v !== '-' && !isNaN(parseFloat(String(v)));

  const formatTanggalID = (iso: string): string => {
    const [y, m, d] = iso.split('-');
    return y && m && d ? `${d}/${m}/${y}` : iso;
  };

  const daysBetween = (fromIso: string, toIso: string): number => {
    const [fy, fm, fd] = fromIso.split('-').map(Number);
    const [ty, tm, td] = toIso.split('-').map(Number);
    return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);
  };

  // Cari record terbaru sebelum tanggal input (maks. 31 hari ke belakang) yang nilai akhirnya terisi
  const findPrevious = (field: 'anemometerAkhir' | 'hookAkhir'): KlimatologiRecord | null => {
    let best: KlimatologiRecord | null = null;
    for (const r of existingRecords) {
      if (!r.tanggal || r.tanggal >= tanggal) continue;
      if (!isFilledNum(r[field])) continue;
      if (daysBetween(r.tanggal, tanggal) > 31) continue;
      if (!best || r.tanggal > best.tanggal) best = r;
    }
    return best;
  };

  useEffect(() => {
    // Saat mengedit data tersimpan, tampilkan nilai tersimpan apa adanya
    if (editingRecord || !tanggal) return;

    const prevAnemo = findPrevious('anemometerAkhir');
    const prevHook = findPrevious('hookAkhir');
    const forced = forceAutoFill.current; // tombol Reset otomatis menimpa nilai manual
    forceAutoFill.current = false;

    if (prevAnemo) {
      if (forced || anemometerAuto || anemometerAwal === '-' || anemometerAwal === '') {
        setAnemometerAwal(String(prevAnemo.anemometerAkhir));
        setAnemometerAuto(prevAnemo.tanggal);
      }
    } else if (anemometerAuto) {
      setAnemometerAwal('-');
      setAnemometerAuto(null);
    }

    if (prevHook) {
      if (forced || hookAuto || hookAwal === '-' || hookAwal === '') {
        setHookAwal(String(prevHook.hookAkhir));
        setHookAuto(prevHook.tanggal);
      }
    } else if (hookAuto) {
      setHookAwal('-');
      setHookAuto(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tanggal, existingRecords, editingRecord, autoFillTick]);

  // Input manual oleh petugas menghapus penanda "otomatis"
  const handleAnemometerAwalChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    handleNumberInput(setAnemometerAwal)(e);
    setAnemometerAuto(null);
  };
  const handleHookAwalChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    handleNumberInput(setHookAwal)(e);
    setHookAuto(null);
  };

  const renderAutoBadge = (source: string | null, onReset: () => void) => {
    if (source) {
      return (
        <p className="mt-1 text-[10px] font-medium text-emerald-700">
          Otomatis dari data {formatTanggalID(source)}
        </p>
      );
    }
    if (editingRecord || !tanggal) return null;
    return (
      <p className="mt-1 text-[10px] text-slate-400">
        Belum ada data hari sebelumnya.{' '}
        <button type="button" onClick={onReset} className="underline">Coba lagi</button>
      </p>
    );
  };

  // Handle auto calculations for Average Temperature (Rerata Suhu)
  useEffect(() => {
    if (suhuMax !== '-' && suhuMin !== '-' && suhuMax !== '' && suhuMin !== '') {
      const max = parseFloat(suhuMax);
      const min = parseFloat(suhuMin);
      if (!isNaN(max) && !isNaN(min)) {
        setSuhuRerata(((max + min) / 2).toFixed(1));
        return;
      }
    }
    setSuhuRerata('-');
  }, [suhuMax, suhuMin]);

  const calcRH = (tDryStr: string, tWetStr: string): number | null => {
    if (tDryStr === '-' || tWetStr === '-' || tDryStr === '' || tWetStr === '') return null;
    const tDry = parseFloat(tDryStr);
    const tWet = parseFloat(tWetStr);
    if (isNaN(tDry) || isNaN(tWet) || tDry < tWet || tDry <= 0 || tWet <= 0) return null;
    const e_sw = 6.112 * Math.exp((17.67 * tWet) / (tWet + 243.5));
    const e = e_sw - 0.668 * (1 + 0.00115 * tWet) * (tDry - tWet);
    const e_sd = 6.112 * Math.exp((17.67 * tDry) / (tDry + 243.5));
    const calculatedRH = Math.round((e / e_sd) * 100);
    return Math.max(0, Math.min(100, calculatedRH));
  };

  // Handle auto calculations for Kelembaban (BMKG 3-time Psychrometer or weighted entry method)
  useEffect(() => {
    if (humidityInputMode === 'psikrometer') {
      const rhPagi = calcRH(bolaKeringPagi, bolaBasahPagi);
      const rhSiang = calcRH(bolaKeringSiang, bolaBasahSiang);
      const rhSore = calcRH(bolaKeringSore, bolaBasahSore);
      
      setKelembabanPagi(rhPagi !== null ? String(rhPagi) : '-');
      setKelembabanSiang(rhSiang !== null ? String(rhSiang) : '-');
      setKelembabanSore(rhSore !== null ? String(rhSore) : '-');

      const validRHs: number[] = [];
      if (rhPagi !== null) validRHs.push(rhPagi);
      if (rhSiang !== null) validRHs.push(rhSiang);
      if (rhSore !== null) validRHs.push(rhSore);

      if (validRHs.length > 0) {
        const sum = validRHs.reduce((a, b) => a + b, 0);
        setKelembaban(String(Math.round(sum / validRHs.length)));
      } else {
        setKelembaban('-');
      }
    } else if (humidityInputMode === 'tiga_waktu') {
      const validRHs: number[] = [];
      const p = parseFloat(kelembabanPagi);
      const s = parseFloat(kelembabanSiang);
      const so = parseFloat(kelembabanSore);
      if (kelembabanPagi !== '-' && !isNaN(p)) validRHs.push(p);
      if (kelembabanSiang !== '-' && !isNaN(s)) validRHs.push(s);
      if (kelembabanSore !== '-' && !isNaN(so)) validRHs.push(so);

      if (validRHs.length > 0) {
        const sum = validRHs.reduce((a, b) => a + b, 0);
        setKelembaban(String(Math.round(sum / validRHs.length)));
      } else {
        setKelembaban('-');
      }
    }
  }, [
    bolaKeringPagi, bolaBasahPagi, 
    bolaKeringSiang, bolaBasahSiang, 
    bolaKeringSore, bolaBasahSore, 
    kelembabanPagi, kelembabanSiang, kelembabanSore, 
    humidityInputMode
  ]);

  // Handle auto calculations for Evaporasi (BMKG hook gauge method)
  useEffect(() => {
    if (useHookCalculator) {
      if (hookAwal !== '-' && hookAkhir !== '-' && hookAwal !== '' && hookAkhir !== '') {
        const awal = parseFloat(hookAwal);
        const akhir = parseFloat(hookAkhir);
        if (!isNaN(awal) && !isNaN(akhir)) {
          const rain = (curahHujan !== '-' && curahHujan !== '' && !isNaN(parseFloat(curahHujan))) ? parseFloat(curahHujan) : 0;
          const calculatedEvap = awal - akhir + rain;
          setEvaporasi((calculatedEvap >= 0 ? calculatedEvap : 0).toFixed(2));
          return;
        }
      }
      setEvaporasi('-');
    }
  }, [hookAwal, hookAkhir, curahHujan, useHookCalculator]);

  // Handle auto calculations for Kecepatan Angin (BMKG Cup Counter Anemometer method)
  useEffect(() => {
    if (useAnemometerCalculator) {
      if (anemometerAwal !== '-' && anemometerAkhir !== '-' && anemometerAwal !== '' && anemometerAkhir !== '') {
        const awal = parseFloat(anemometerAwal);
        const akhir = parseFloat(anemometerAkhir);
        if (!isNaN(awal) && !isNaN(akhir)) {
          const diff = akhir >= awal ? (akhir - awal) : 0;
          setKecepatanAngin((diff / 24).toFixed(2));
          return;
        }
      }
      setKecepatanAngin('-');
    }
  }, [anemometerAwal, anemometerAkhir, useAnemometerCalculator]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    if (!tanggal) {
      setError('Tanggal pengamatan wajib dipilih.');
      setLoading(false);
      return;
    }

    // Helper to format values: '-' if empty/unfilled, otherwise number or '-'
    const parseVal = (val: string): number | string => {
      if (val === '' || val === '-' || val === undefined || val === null) return '-';
      const n = parseFloat(val);
      return isNaN(n) ? '-' : n;
    };

    // Validation checks for filled numeric values
    const pLama = parseVal(lamaPenyinaran);
    if (typeof pLama === 'number' && (pLama < 0 || pLama > 24)) {
      setError('Lama penyinaran harus di antara 0 dan 24 jam.');
      setLoading(false);
      return;
    }
    const pSMin = parseVal(suhuMin);
    const pSMax = parseVal(suhuMax);
    if (typeof pSMin === 'number' && typeof pSMax === 'number' && pSMin > pSMax) {
      setError('Suhu minimum tidak boleh melebihi suhu maksimum.');
      setLoading(false);
      return;
    }
    const pRH = parseVal(kelembaban);
    if (typeof pRH === 'number' && (pRH < 0 || pRH > 100)) {
      setError('Kelembaban udara harus di antara 0% dan 100%.');
      setLoading(false);
      return;
    }

    const payload = {
      tanggal,
      lamaPenyinaran: parseVal(lamaPenyinaran),
      suhuMax: parseVal(suhuMax),
      suhuMin: parseVal(suhuMin),
      suhuRerata: parseVal(suhuRerata),
      kelembaban: parseVal(kelembaban),
      kecepatanAngin: parseVal(kecepatanAngin),
      curahHujan: parseVal(curahHujan) === '-' ? 0 : parseVal(curahHujan), // kosong / '-' = tidak ada hujan (0 mm)
      evaporasi: parseVal(evaporasi),
      hookAwal: useHookCalculator ? parseVal(hookAwal) : undefined,
      hookAkhir: useHookCalculator ? parseVal(hookAkhir) : undefined,
      anemometerAwal: useAnemometerCalculator ? parseVal(anemometerAwal) : undefined,
      anemometerAkhir: useAnemometerCalculator ? parseVal(anemometerAkhir) : undefined,
      bolaKeringPagi: humidityInputMode === 'psikrometer' ? parseVal(bolaKeringPagi) : undefined,
      bolaBasahPagi: humidityInputMode === 'psikrometer' ? parseVal(bolaBasahPagi) : undefined,
      bolaKeringSiang: humidityInputMode === 'psikrometer' ? parseVal(bolaKeringSiang) : undefined,
      bolaBasahSiang: humidityInputMode === 'psikrometer' ? parseVal(bolaBasahSiang) : undefined,
      bolaKeringSore: humidityInputMode === 'psikrometer' ? parseVal(bolaKeringSore) : undefined,
      bolaBasahSore: humidityInputMode === 'psikrometer' ? parseVal(bolaBasahSore) : undefined,
      kelembabanPagi: humidityInputMode !== 'langsung' ? parseVal(kelembabanPagi) : undefined,
      kelembabanSiang: humidityInputMode !== 'langsung' ? parseVal(kelembabanSiang) : undefined,
      kelembabanSore: humidityInputMode !== 'langsung' ? parseVal(kelembabanSore) : undefined,
      catatan: catatan.trim() === '' ? '-' : catatan.trim()
    };

    try {
      const result = await saveKlimatologiRecordToFirestore(payload);
      try {
        await tulisKeSheets(result);
      } catch (sheetErr: unknown) {
        const m = sheetErr instanceof Error ? sheetErr.message : String(sheetErr);
        setError(
          `Data sudah tersimpan di Firestore, tetapi gagal ditulis ke Google Sheets: ${m} Tekan Simpan lagi untuk mencoba ulang.`
        );
        return;
      }
      onSubmitSuccess(result);
    } catch (err: unknown) {
      let msg = err instanceof Error ? err.message : 'Gagal menyimpan data klimatologi ke Firestore.';
      try {
        const parsed = JSON.parse(msg);
        if (parsed?.error) msg = String(parsed.error);
      } catch {
        // plain error message
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 pb-safe-bottom backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-2xl rounded-2xl bg-white shadow-2xl ring-1 ring-black/5 animate-in zoom-in-95 duration-200 overflow-hidden max-h-90dvh flex flex-col">
        
        {/* Modal Header */}
        <div className="flex items-center justify-between bg-emerald-800 px-6 py-4 text-white">
          <div>
            <h2 className="font-display text-lg font-bold">
              {editingRecord ? 'Edit Data Pengamatan' : 'Form Pengisian Data Lapangan'}
            </h2>
            <p className="font-sans text-xs text-emerald-100">
              Pengisian parameter observasi harian klimatologi standard BMKG
            </p>
          </div>
          <button 
            onClick={onClose}
            className="rounded-full p-1.5 text-emerald-100 hover:bg-emerald-700/50 hover:text-white transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Modal Form body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5 text-slate-700">
          
          <div className="rounded-xl bg-emerald-50/90 border border-emerald-200/80 p-3 text-xs text-emerald-900 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 shadow-2xs">
            <div className="flex items-center gap-2">
              <Info className="h-4.5 w-4.5 text-emerald-600 shrink-0" />
              <span>Seluruh kolom pengamatan yang belum ada data ditandai dengan <strong>-</strong> (strip).</span>
            </div>
            <button
              type="button"
              onClick={handleSetAllToDash}
              className="self-start sm:self-auto inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-700 shadow-2xs border border-emerald-300 hover:bg-emerald-100/60 transition"
              title="Isi tanda - pada seluruh kolom pengamatan"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Terapkan (-) Seluruh Kolom
            </button>
          </div>

          {error && (
            <div className="rounded-lg bg-rose-50 p-3 text-xs font-semibold text-rose-800 border border-rose-200 flex items-center gap-2">
              <Info className="h-4.5 w-4.5 text-rose-600 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Tanggal & Penyinaran */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="flex items-center gap-1.5 text-xs font-bold text-slate-500 mb-1.5">
                <Calendar className="h-3.5 w-3.5 text-slate-400" />
                Tanggal Pengamatan <span className="text-rose-500">*</span>
              </label>
              <input
                type="date"
                required
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
                disabled={!!editingRecord}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-800 shadow-xs focus:border-emerald-500 focus:bg-white focus:outline-hidden disabled:opacity-60"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-500 mb-1.5 block">
                Lama Penyinaran <span className="text-slate-400 font-normal">(jam)</span>
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={lamaPenyinaran}
                onChange={handleNumberInput(setLamaPenyinaran)}
                onFocus={handleFocus}
                onBlur={handleBlur(setLamaPenyinaran)}
                placeholder="-"
                className="w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm shadow-xs focus:border-emerald-500 focus:outline-hidden font-medium"
              />
            </div>
          </div>

          {/* Suhu Section */}
          <div className="rounded-xl border border-slate-100 bg-slate-50/50 p-4 space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-800">Suhu Udara (°C)</h3>
            
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="text-xs font-bold text-slate-500 mb-1 block">Suhu Maksimum</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={suhuMax}
                  onChange={handleNumberInput(setSuhuMax)}
                  onFocus={handleFocus}
                  onBlur={handleBlur(setSuhuMax)}
                  placeholder="-"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm shadow-xs focus:border-emerald-500 focus:outline-hidden font-medium"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 mb-1 block">Suhu Minimum</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={suhuMin}
                  onChange={handleNumberInput(setSuhuMin)}
                  onFocus={handleFocus}
                  onBlur={handleBlur(setSuhuMin)}
                  placeholder="-"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm shadow-xs focus:border-emerald-500 focus:outline-hidden font-medium"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-400 mb-1 block flex items-center gap-1">
                  Suhu Rerata (Rata-rata)
                  <span className="rounded-sm bg-emerald-100 px-1 text-[9px] font-bold text-emerald-800">Auto</span>
                </label>
                <input
                  type="text"
                  readOnly
                  value={suhuRerata !== '-' && suhuRerata !== '' ? `${suhuRerata} °C` : '-'}
                  placeholder="-"
                  className="w-full rounded-lg border border-emerald-100 bg-emerald-50/60 px-3.5 py-2 text-sm font-semibold text-emerald-900 shadow-xs focus:border-emerald-500 focus:outline-hidden"
                />
              </div>
            </div>
          </div>

          {/* Kelembaban Section */}
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/20 p-4 space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-indigo-100/50 pb-3">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-800">
                  Kelembaban Udara <span className="text-indigo-600">(%)</span>
                </h3>
                <p className="text-[10px] text-slate-500 mt-0.5">Pengamatan Pagi (07:00), Siang (13:00), Sore (18:00)</p>
              </div>
              
              {/* Input Mode Select */}
              <div className="flex bg-indigo-50 p-1 rounded-lg self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setHumidityInputMode('psikrometer')}
                  className={`px-2 py-1 text-[10px] font-bold rounded-md transition-all ${humidityInputMode === 'psikrometer' ? 'bg-indigo-600 text-white shadow-xs' : 'text-indigo-700 hover:bg-indigo-100'}`}
                >
                  Psikrometer (BK/BB)
                </button>
                <button
                  type="button"
                  onClick={() => setHumidityInputMode('tiga_waktu')}
                  className={`px-2 py-1 text-[10px] font-bold rounded-md transition-all ${humidityInputMode === 'tiga_waktu' ? 'bg-indigo-600 text-white shadow-xs' : 'text-indigo-700 hover:bg-indigo-100'}`}
                >
                  3 Waktu (%)
                </button>
                <button
                  type="button"
                  onClick={() => setHumidityInputMode('langsung')}
                  className={`px-2 py-1 text-[10px] font-bold rounded-md transition-all ${humidityInputMode === 'langsung' ? 'bg-indigo-600 text-white shadow-xs' : 'text-indigo-700 hover:bg-indigo-100'}`}
                >
                  Rerata Langsung
                </button>
              </div>
            </div>

            {humidityInputMode === 'psikrometer' && (
              <div className="space-y-4">
                {/* 3 times observation inputs */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  {/* Pagi */}
                  <div className="rounded-lg border border-slate-200/60 bg-white p-3 space-y-2.5">
                    <span className="block text-[10px] font-bold uppercase text-indigo-700">Pagi (07:00)</span>
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-semibold text-slate-500 block">Suhu BK (°C)</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="-"
                        value={bolaKeringPagi}
                        onChange={handleNumberInput(setBolaKeringPagi)}
                        onFocus={handleFocus}
                        onBlur={handleBlur(setBolaKeringPagi)}
                        className="w-full rounded-md border border-slate-200 px-2.5 py-1 text-xs shadow-xs focus:border-indigo-500 focus:outline-hidden font-medium"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-semibold text-slate-500 block">Suhu BB (°C)</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="-"
                        value={bolaBasahPagi}
                        onChange={handleNumberInput(setBolaBasahPagi)}
                        onFocus={handleFocus}
                        onBlur={handleBlur(setBolaBasahPagi)}
                        className="w-full rounded-md border border-slate-200 px-2.5 py-1 text-xs shadow-xs focus:border-indigo-500 focus:outline-hidden font-medium"
                      />
                    </div>
                    <div className="pt-1.5 border-t border-dashed border-slate-100 flex items-center justify-between text-[11px] font-medium text-slate-500">
                      <span>RH Pagi:</span>
                      <span className="font-bold text-indigo-800">{kelembabanPagi !== '-' && kelembabanPagi !== '' ? `${kelembabanPagi}%` : '-'}</span>
                    </div>
                  </div>

                  {/* Siang */}
                  <div className="rounded-lg border border-slate-200/60 bg-white p-3 space-y-2.5">
                    <span className="block text-[10px] font-bold uppercase text-indigo-700">Siang (13:00)</span>
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-semibold text-slate-500 block">Suhu BK (°C)</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="-"
                        value={bolaKeringSiang}
                        onChange={handleNumberInput(setBolaKeringSiang)}
                        onFocus={handleFocus}
                        onBlur={handleBlur(setBolaKeringSiang)}
                        className="w-full rounded-md border border-slate-200 px-2.5 py-1 text-xs shadow-xs focus:border-indigo-500 focus:outline-hidden font-medium"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-semibold text-slate-500 block">Suhu BB (°C)</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="-"
                        value={bolaBasahSiang}
                        onChange={handleNumberInput(setBolaBasahSiang)}
                        onFocus={handleFocus}
                        onBlur={handleBlur(setBolaBasahSiang)}
                        className="w-full rounded-md border border-slate-200 px-2.5 py-1 text-xs shadow-xs focus:border-indigo-500 focus:outline-hidden font-medium"
                      />
                    </div>
                    <div className="pt-1.5 border-t border-dashed border-slate-100 flex items-center justify-between text-[11px] font-medium text-slate-500">
                      <span>RH Siang:</span>
                      <span className="font-bold text-indigo-800">{kelembabanSiang !== '-' && kelembabanSiang !== '' ? `${kelembabanSiang}%` : '-'}</span>
                    </div>
                  </div>

                  {/* Sore */}
                  <div className="rounded-lg border border-slate-200/60 bg-white p-3 space-y-2.5">
                    <span className="block text-[10px] font-bold uppercase text-indigo-700">Sore (18:00)</span>
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-semibold text-slate-500 block">Suhu BK (°C)</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="-"
                        value={bolaKeringSore}
                        onChange={handleNumberInput(setBolaKeringSore)}
                        onFocus={handleFocus}
                        onBlur={handleBlur(setBolaKeringSore)}
                        className="w-full rounded-md border border-slate-200 px-2.5 py-1 text-xs shadow-xs focus:border-indigo-500 focus:outline-hidden font-medium"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-semibold text-slate-500 block">Suhu BB (°C)</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="-"
                        value={bolaBasahSore}
                        onChange={handleNumberInput(setBolaBasahSore)}
                        onFocus={handleFocus}
                        onBlur={handleBlur(setBolaBasahSore)}
                        className="w-full rounded-md border border-slate-200 px-2.5 py-1 text-xs shadow-xs focus:border-indigo-500 focus:outline-hidden font-medium"
                      />
                    </div>
                    <div className="pt-1.5 border-t border-dashed border-slate-100 flex items-center justify-between text-[11px] font-medium text-slate-500">
                      <span>RH Sore:</span>
                      <span className="font-bold text-indigo-800">{kelembabanSore !== '-' && kelembabanSore !== '' ? `${kelembabanSore}%` : '-'}</span>
                    </div>
                  </div>
                </div>

                <div className="rounded-md bg-white border border-indigo-50 p-2.5 flex items-center justify-between text-xs font-medium text-indigo-900">
                  <div className="flex flex-col">
                    <span className="font-semibold">Rumus Rerata BMKG (1.1.1):</span>
                    <span className="text-slate-500 font-normal font-mono">RH = (RH_pagi + RH_siang + RH_sore) / 3</span>
                  </div>
                  <div className="text-right">
                    <span className="block text-[10px] uppercase text-indigo-600 font-bold tracking-wider">Hasil Rerata</span>
                    <span className="text-base font-bold text-indigo-800">
                      {kelembaban !== '-' && kelembaban !== '' ? `${kelembaban}%` : '-'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {humidityInputMode === 'tiga_waktu' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="text-xs font-medium text-slate-500 mb-1 block">Kelembaban Pagi (07:00) %</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="-"
                      value={kelembabanPagi}
                      onChange={handleNumberInput(setKelembabanPagi)}
                      onFocus={handleFocus}
                      onBlur={handleBlur(setKelembabanPagi)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm shadow-xs focus:border-indigo-500 focus:outline-hidden font-medium"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-500 mb-1 block">Kelembaban Siang (13:00) %</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="-"
                      value={kelembabanSiang}
                      onChange={handleNumberInput(setKelembabanSiang)}
                      onFocus={handleFocus}
                      onBlur={handleBlur(setKelembabanSiang)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm shadow-xs focus:border-indigo-500 focus:outline-hidden font-medium"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-500 mb-1 block">Kelembaban Sore (18:00) %</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="-"
                      value={kelembabanSore}
                      onChange={handleNumberInput(setKelembabanSore)}
                      onFocus={handleFocus}
                      onBlur={handleBlur(setKelembabanSore)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm shadow-xs focus:border-indigo-500 focus:outline-hidden font-medium"
                    />
                  </div>
                </div>

                <div className="rounded-md bg-white border border-indigo-50 p-2.5 flex items-center justify-between text-xs font-medium text-indigo-900">
                  <div className="flex flex-col">
                    <span className="font-semibold">Rumus Rerata BMKG (1.1.1):</span>
                    <span className="text-slate-500 font-normal font-mono">RH = (RH_pagi + RH_siang + RH_sore) / 3</span>
                  </div>
                  <div className="text-right">
                    <span className="block text-[10px] uppercase text-indigo-600 font-bold tracking-wider">Hasil Rerata</span>
                    <span className="text-base font-bold text-indigo-800">
                      {kelembaban !== '-' && kelembaban !== '' ? `${kelembaban}%` : '-'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {humidityInputMode === 'langsung' && (
              <div>
                <label className="text-xs font-medium text-slate-500 mb-1 block">Masukkan Kelembaban Rerata Langsung (%)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={kelembaban}
                  onChange={handleNumberInput(setKelembaban)}
                  onFocus={handleFocus}
                  onBlur={handleBlur(setKelembaban)}
                  placeholder="-"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm shadow-xs focus:border-indigo-500 focus:outline-hidden font-medium"
                />
              </div>
            )}
          </div>

          {/* Kecepatan Angin Section */}
          <div className="rounded-xl border border-sky-100 bg-sky-50/20 p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-sky-800">
                Kecepatan Angin (Cup Counter Anemometer) <span className="text-sky-600">(km/jam)</span>
              </h3>
              
              {/* Anemometer Toggle Switch */}
              <label className="flex items-center gap-1.5 text-xs text-sky-900 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={useAnemometerCalculator}
                  onChange={(e) => setUseAnemometerCalculator(e.target.checked)}
                  className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                />
                Kalkulator Cup Counter BMKG
              </label>
            </div>

            {useAnemometerCalculator ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-semibold text-slate-500 mb-1 block">Counter Anemometer Hari Ke-n (km)</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={anemometerAwal}
                      onChange={handleAnemometerAwalChange}
                      onFocus={handleFocus}
                      onBlur={handleBlur(setAnemometerAwal)}
                      placeholder="-"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm shadow-xs focus:border-sky-500 focus:outline-hidden font-medium"
                    />
                    {renderAutoBadge(anemometerAuto, () => { forceAutoFill.current = true; setAutoFillTick((t) => t + 1); })}
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-500 mb-1 block">Counter Anemometer Hari Ke-(n+1) (km)</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={anemometerAkhir}
                      onChange={handleNumberInput(setAnemometerAkhir)}
                      onFocus={handleFocus}
                      onBlur={handleBlur(setAnemometerAkhir)}
                      placeholder="-"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm shadow-xs focus:border-sky-500 focus:outline-hidden font-medium"
                    />
                  </div>
                </div>

                {isFilledNum(anemometerAwal) && isFilledNum(anemometerAkhir) && parseFloat(anemometerAkhir) < parseFloat(anemometerAwal) && (
                  <p className="text-[11px] font-medium text-amber-600">
                    Counter akhir lebih kecil dari counter awal. Periksa kembali (abaikan jika counter direset atau diganti).
                  </p>
                )}

                <div className="rounded-md bg-white border border-sky-50 p-2.5 flex items-center justify-between text-xs font-medium text-sky-900">
                  <div className="flex flex-col">
                    <span className="font-semibold">Rumus BMKG:</span>
                    <span className="text-slate-500 font-normal">Laju Rerata = (Counter Akhir - Counter Awal) / 24 Jam</span>
                    <span className="text-slate-400 text-[10px] font-normal">
                      ({anemometerAkhir !== '-' && anemometerAkhir !== '' ? anemometerAkhir : '-'} - {anemometerAwal !== '-' && anemometerAwal !== '' ? anemometerAwal : '-'}) / 24
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="block text-[10px] uppercase text-sky-600 font-bold tracking-wider">Laju Angin</span>
                    <span className="text-base font-bold text-sky-800">
                      {kecepatanAngin !== '-' && kecepatanAngin !== '' ? `${kecepatanAngin} km/jam` : '-'}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div>
                <label className="text-xs font-medium text-slate-500 mb-1 block">Masukkan Laju Angin Langsung (km/jam)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={kecepatanAngin}
                  onChange={handleNumberInput(setKecepatanAngin)}
                  onFocus={handleFocus}
                  onBlur={handleBlur(setKecepatanAngin)}
                  placeholder="-"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm shadow-xs focus:border-sky-500 focus:outline-hidden font-medium"
                />
              </div>
            )}
          </div>

          {/* Curah Hujan Section */}
          <div className="rounded-xl border border-emerald-100 bg-emerald-50/5 p-4 space-y-3">
            <label className="text-xs font-bold text-slate-500 block">
              Curah Hujan <span className="text-slate-400 font-normal">(mm)</span>
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={curahHujan}
              onChange={handleNumberInput(setCurahHujan)}
              onFocus={handleFocus}
              onBlur={handleBlur(setCurahHujan)}
              placeholder="-"
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm shadow-xs focus:border-emerald-500 focus:outline-hidden font-medium"
            />
          </div>

          {/* Evaporasi Section */}
          <div className="rounded-xl border border-teal-100 bg-teal-50/20 p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-teal-800">
                Evaporasi Panci Kelas A <span className="text-teal-600">(mm)</span>
              </h3>
              
              {/* Calculator Toggle Switch */}
              <label className="flex items-center gap-1.5 text-xs text-teal-900 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={useHookCalculator}
                  onChange={(e) => setUseHookCalculator(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                Kalkulator Hook Gauge BMKG
              </label>
            </div>

            {useHookCalculator ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-semibold text-slate-500 mb-1 block">Hook Gauge Hari Ke-n (mm)</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={hookAwal}
                      onChange={handleHookAwalChange}
                      onFocus={handleFocus}
                      onBlur={handleBlur(setHookAwal)}
                      placeholder="-"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm shadow-xs focus:border-teal-500 focus:outline-hidden font-medium"
                    />
                    {renderAutoBadge(hookAuto, () => { forceAutoFill.current = true; setAutoFillTick((t) => t + 1); })}
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-500 mb-1 block">Hook Gauge Hari Ke-(n+1) (mm)</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={hookAkhir}
                      onChange={handleNumberInput(setHookAkhir)}
                      onFocus={handleFocus}
                      onBlur={handleBlur(setHookAkhir)}
                      placeholder="-"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm shadow-xs focus:border-teal-500 focus:outline-hidden font-medium"
                    />
                  </div>
                </div>

                <div className="rounded-md bg-white border border-teal-50 p-2.5 flex items-center justify-between text-xs font-medium text-teal-900">
                  <div className="flex flex-col">
                    <span className="font-semibold">Rumus BMKG:</span>
                    <span className="text-slate-500 font-normal">Evaporasi = (Hook Awal - Hook Akhir) + Curah Hujan</span>
                    <span className="text-slate-400 text-[10px] font-normal">
                      ({hookAwal !== '-' && hookAwal !== '' ? hookAwal : '-'} - {hookAkhir !== '-' && hookAkhir !== '' ? hookAkhir : '-'}) + {curahHujan !== '-' && curahHujan !== '' ? `${curahHujan} mm` : '-'}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="block text-[10px] uppercase text-teal-600 font-bold tracking-wider">Hasil Hitung</span>
                    <span className="text-base font-bold text-teal-800">
                      {evaporasi !== '-' && evaporasi !== '' ? `${evaporasi} mm` : '-'}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div>
                <label className="text-xs font-medium text-slate-500 mb-1 block">Masukkan Nilai Evaporasi Langsung (mm)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={evaporasi}
                  onChange={handleNumberInput(setEvaporasi)}
                  onFocus={handleFocus}
                  onBlur={handleBlur(setEvaporasi)}
                  placeholder="-"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm shadow-xs focus:border-teal-500 focus:outline-hidden font-medium"
                />
              </div>
            )}
          </div>

          {/* Catatan Lapangan */}
          <div>
            <label className="text-xs font-bold text-slate-500 mb-1.5 block">Catatan Pengamatan Lapangan / Kondisi Kebun Karet</label>
            <textarea
              rows={2}
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              onFocus={handleFocus}
              onBlur={handleBlur(setCatatan)}
              placeholder="-"
              className="w-full rounded-lg border border-slate-200 px-3.5 py-2 text-sm shadow-xs focus:border-emerald-500 focus:outline-hidden font-medium"
            />
          </div>

          {/* Form Actions */}
          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-5 pb-safe-bottom">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex items-center justify-center rounded-lg bg-emerald-600 px-6 py-2 text-xs font-bold text-white shadow-md transition hover:bg-emerald-700 active:scale-98 disabled:opacity-50"
            >
              {loading ? 'Menyimpan...' : 'Simpan Data'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
