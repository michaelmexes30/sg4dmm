import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Scale,
  RefreshCw,
  Upload,
  Camera,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Lock,
  Plus,
  Trash2,
  Eye,
  RotateCcw,
  Send,
  ArrowRightLeft,
  Wallet,
  ChevronDown,
  ChevronUp,
  X,
  Image as ImageIcon
} from 'lucide-react';
import { apiClient } from '../../api/client';

const MOVEMENT_TYPE_LABELS = {
  CAPITAL_IN: { label: 'Capital In (အရင်းထည့်)', badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40', sign: '+' },
  PROFIT_OUT: { label: 'Profit Out (အမြတ်ထုတ်)', badge: 'bg-amber-500/20 text-amber-300 border-amber-500/40', sign: '-' },
  EXPENSE_OUT: { label: 'Operation Expense (လည်ပတ်စရိတ် / လစာ)', badge: 'bg-rose-500/20 text-rose-300 border-rose-500/40', sign: '-' },
  TRANSFER_KPAY_TO_BANK: { label: 'KPay → Bank (ဘဏ်ထဲပြောင်းထည့်)', badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40', sign: '⇄' },
  TRANSFER_WAVE_TO_BANK: { label: 'WavePay → Bank (ဘဏ်ထဲပြောင်းထည့်)', badge: 'bg-teal-500/20 text-teal-300 border-teal-500/40', sign: '⇄' },
  TRANSFER_BANK_TO_KPAY: { label: 'Bank → KPay (ဘဏ်မှ KPay ဖြည့်)', badge: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40', sign: '⇄' },
  TRANSFER_BANK_TO_WAVE: { label: 'Bank → WavePay (ဘဏ်မှ WavePay ဖြည့်)', badge: 'bg-amber-500/20 text-amber-300 border-amber-500/40', sign: '⇄' },
  TRANSFER_KPAY_TO_WAVE: { label: 'KPay → WavePay (အကောင့်ပြောင်း)', badge: 'bg-sky-500/20 text-sky-300 border-sky-500/40', sign: '⇄' },
  TRANSFER_WAVE_TO_KPAY: { label: 'WavePay → KPay (အကောင့်ပြောင်း)', badge: 'bg-purple-500/20 text-purple-300 border-purple-500/40', sign: '⇄' },
};

const TRANSFER_DIRECTION_LABELS = {
  TRANSFER_KPAY_TO_WAVE: 'KPay → WavePay',
  TRANSFER_WAVE_TO_KPAY: 'WavePay → KPay',
  TRANSFER_KPAY_TO_BANK: 'KPay → Bank',
  TRANSFER_WAVE_TO_BANK: 'WavePay → Bank',
  TRANSFER_BANK_TO_KPAY: 'Bank → KPay',
  TRANSFER_BANK_TO_WAVE: 'Bank → WavePay',
};

const OPEX_CATEGORIES = {
  SALARY_WAGES: { label: 'Wages / Salary (ဝန်ထမ်းလစာ)', short: 'Wages/Salary', badge: 'bg-rose-500/20 text-rose-300 border-rose-500/40' },
  SERVER_TECH: { label: 'Server / Hosting / Internet', short: 'Server/Tech', badge: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40' },
  MARKETING_ADS: { label: 'Marketing / Ads (ကြော်ငြာ)', short: 'Marketing/Ads', badge: 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/40' },
  OFFICE_UTILITY: { label: 'Office / Rent / Utilities', short: 'Office/Rent', badge: 'bg-orange-500/20 text-orange-300 border-orange-500/40' },
  BANK_FEE: { label: 'Bank / Transfer Fees', short: 'Bank Fee', badge: 'bg-amber-500/20 text-amber-300 border-amber-500/40' },
  OTHER_OPEX: { label: 'Other Operation Expense', short: 'Other Opex', badge: 'bg-slate-600/30 text-slate-300 border-slate-500/40' },
};

const fmtMmk = (val) => `${Number(val || 0).toLocaleString()} MMK`;
const fmtSignedMmk = (val) => {
  const n = Number(val || 0);
  if (Math.abs(n) < 1) return '0 MMK';
  return `${n > 0 ? '+' : '-'}${Math.abs(n).toLocaleString()} MMK`;
};

const fmtMmtDateTime = (iso) => {
  if (!iso) return '-';
  return String(iso).replace('T', ' ').slice(0, 19) + ' MMT';
};

function VarianceBadge({ variance }) {
  const v = Number(variance || 0);
  if (Math.abs(v) < 1) {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
        <CheckCircle2 className="w-3.5 h-3.5" />
        BALANCED (0 MMK)
      </span>
    );
  }
  if (v > 0) {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black bg-amber-500/20 text-amber-300 border border-amber-500/40">
        <AlertTriangle className="w-3.5 h-3.5" />
        SURPLUS (+{v.toLocaleString()} MMK)
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black bg-rose-500/20 text-rose-300 border border-rose-500/40">
      <XCircle className="w-3.5 h-3.5" />
      SHORTAGE (-{Math.abs(v).toLocaleString()} MMK)
    </span>
  );
}

export default function CashReconciliationView({ onNotify }) {
  const [liveData, setLiveData] = useState(null);
  const [loading, setLoading] = useState(true);

  // Actual balance inputs & uploaded OCR proofs (for main reconciliation workspace)
  const [actualKpay, setActualKpay] = useState('0');
  const [actualWave, setActualWave] = useState('0');
  const [actualBank, setActualBank] = useState('0');
  const [kpayProofB64, setKpayProofB64] = useState(null);
  const [waveProofB64, setWaveProofB64] = useState(null);
  const [bankProofB64, setBankProofB64] = useState(null);
  const [kpayCandidates, setKpayCandidates] = useState([]);
  const [waveCandidates, setWaveCandidates] = useState([]);
  const [bankCandidates, setBankCandidates] = useState([]);
  const [ocrLoadingGw, setOcrLoadingGw] = useState(null);

  // Snapshot save bar state
  const [periodType, setPeriodType] = useState('DAILY');
  const [snapshotNotes, setSnapshotNotes] = useState('');
  const [sendTelegram, setSendTelegram] = useState(true);
  const [savingSnapshot, setSavingSnapshot] = useState(false);

  // Initial Setup / Staging Reset Modal state
  const [showOpeningModal, setShowOpeningModal] = useState(false);
  const [openKpayInput, setOpenKpayInput] = useState('0');
  const [openWaveInput, setOpenWaveInput] = useState('0');
  const [openBankInput, setOpenBankInput] = useState('0');
  const [openKpayProofB64, setOpenKpayProofB64] = useState(null);
  const [openWaveProofB64, setOpenWaveProofB64] = useState(null);
  const [openBankProofB64, setOpenBankProofB64] = useState(null);
  const [openNotes, setOpenNotes] = useState('');
  const [resetStagingFlag, setResetStagingFlag] = useState(false);
  const [openSendTelegram, setOpenSendTelegram] = useState(true);
  const [savingOpening, setSavingOpening] = useState(false);

  // Owner Cash Movement form state
  const [mvType, setMvType] = useState('CAPITAL_IN');
  const [mvCategory, setMvCategory] = useState('SALARY_WAGES');
  const [mvGateway, setMvGateway] = useState('kpay');
  const [mvAmount, setMvAmount] = useState('');
  const [mvNotes, setMvNotes] = useState('');
  const [addingMv, setAddingMv] = useState(false);
  const [deletingId, setDeletingId] = useState(null);

  // Audit detail toggles & proof modal
  const [showAdjustList, setShowAdjustList] = useState(false);
  const [proofModalSnap, setProofModalSnap] = useState(null);
  const [loadingProofId, setLoadingProofId] = useState(null);

  const kpayFileRef = useRef(null);
  const waveFileRef = useRef(null);
  const bankFileRef = useRef(null);
  const openKpayFileRef = useRef(null);
  const openWaveFileRef = useRef(null);
  const openBankFileRef = useRef(null);

  useEffect(() => {
    loadLive();
  }, []);

  const loadLive = async () => {
    try {
      setLoading(true);
      const res = await apiClient.getAdminReconciliationLive();
      setLiveData(res);
      if (res?.live) {
        setActualKpay(String(Math.max(0, Number(res.live.expected_kpay ?? 0))));
        setActualWave(String(Math.max(0, Number(res.live.expected_wave ?? 0))));
        setActualBank(String(Math.max(0, Number(res.live.expected_bank ?? 0))));
      }
    } catch (err) {
      onNotify?.(err.message || 'Failed to load reconciliation data', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleOcrUpload = async (file, gateway, target = 'main') => {
    if (!file) return;
    const gwLabel = gateway === 'kpay' ? 'KPay' : gateway === 'wavepay' ? 'WavePay' : 'Bank';
    try {
      setOcrLoadingGw(`${target}-${gateway}`);
      const res = await apiClient.ocrAdminWalletBalance(file, gateway);
      const b64 = res?.compressed_b64 || null;
      const detected = res?.detected_amount;
      const cands = Array.isArray(res?.candidates) ? res.candidates : [];

      if (target === 'opening') {
        if (gateway === 'kpay') {
          if (b64) setOpenKpayProofB64(b64);
          if (detected !== null && detected !== undefined) setOpenKpayInput(String(detected));
        } else if (gateway === 'wavepay') {
          if (b64) setOpenWaveProofB64(b64);
          if (detected !== null && detected !== undefined) setOpenWaveInput(String(detected));
        } else {
          if (b64) setOpenBankProofB64(b64);
          if (detected !== null && detected !== undefined) setOpenBankInput(String(detected));
        }
      } else {
        if (gateway === 'kpay') {
          if (b64) setKpayProofB64(b64);
          setKpayCandidates(cands);
          if (detected !== null && detected !== undefined) setActualKpay(String(detected));
        } else if (gateway === 'wavepay') {
          if (b64) setWaveProofB64(b64);
          setWaveCandidates(cands);
          if (detected !== null && detected !== undefined) setActualWave(String(detected));
        } else {
          if (b64) setBankProofB64(b64);
          setBankCandidates(cands);
          if (detected !== null && detected !== undefined) setActualBank(String(detected));
        }
      }

      if (detected !== null && detected !== undefined) {
        onNotify?.(
          `${gwLabel} OCR ဖတ်ရှုပြီး: ${Number(detected).toLocaleString()} MMK (${res.confidence})`,
          'success'
        );
      } else {
        onNotify?.(
          `${gwLabel} ပုံသိမ်းပြီးပါပြီ (Amount ကို လက်ဖြင့် စစ်ဆေးရိုက်ထည့်ပေးပါ)`,
          'info'
        );
      }
    } catch (err) {
      onNotify?.(err.message || 'Screenshot OCR upload failed', 'error');
    } finally {
      setOcrLoadingGw(null);
    }
  };

  const handleOpenResetModal = () => {
    setOpenKpayInput('0');
    setOpenWaveInput('0');
    setOpenBankInput('0');
    setOpenKpayProofB64(null);
    setOpenWaveProofB64(null);
    setOpenBankProofB64(null);
    setOpenNotes('Production 0-Baseline Reset');
    setResetStagingFlag(Boolean(liveData?.has_baseline));
    setOpenSendTelegram(true);
    setShowOpeningModal(true);
  };

  const handleSaveOpening = async (e) => {
    e.preventDefault();
    const kAmt = parseFloat(openKpayInput || '0');
    const wAmt = parseFloat(openWaveInput || '0');
    const bAmt = parseFloat(openBankInput || '0');
    if (isNaN(kAmt) || kAmt < 0 || isNaN(wAmt) || wAmt < 0 || isNaN(bAmt) || bAmt < 0) {
      onNotify?.('Opening balance must be 0 or positive.', 'error');
      return;
    }

    try {
      setSavingOpening(true);
      await apiClient.setAdminReconciliationOpening({
        actual_kpay: kAmt,
        actual_wave: wAmt,
        actual_bank: bAmt,
        kpay_screenshot_b64: openKpayProofB64,
        wave_screenshot_b64: openWaveProofB64,
        bank_screenshot_b64: openBankProofB64,
        notes: openNotes,
        reset_staging: Boolean(liveData?.has_baseline ? resetStagingFlag : false),
        send_telegram: openSendTelegram,
      });
      setShowOpeningModal(false);
      setKpayProofB64(null);
      setWaveProofB64(null);
      setBankProofB64(null);
      setKpayCandidates([]);
      setWaveCandidates([]);
      setBankCandidates([]);
      onNotify?.('Opening Baseline သတ်မှတ်ပြီးပါပြီ (Baseline Active)', 'success');
      await loadLive();
    } catch (err) {
      onNotify?.(err.message || 'Failed to set opening baseline', 'error');
    } finally {
      setSavingOpening(false);
    }
  };

  const handleSaveSnapshot = async () => {
    const kAmt = parseFloat(actualKpay);
    const wAmt = parseFloat(actualWave);
    const bAmt = parseFloat(actualBank);
    if (isNaN(kAmt) || kAmt < 0 || isNaN(wAmt) || wAmt < 0 || isNaN(bAmt) || bAmt < 0) {
      onNotify?.('KPay, WavePay နှင့် Bank တကယ်ရှိငွေကို မှန်ကန်စွာ ထည့်သွင်းပါ', 'error');
      return;
    }

    try {
      setSavingSnapshot(true);
      const res = await apiClient.createAdminReconciliationSnapshot({
        period_type: periodType,
        actual_kpay: kAmt,
        actual_wave: wAmt,
        actual_bank: bAmt,
        kpay_screenshot_b64: kpayProofB64,
        wave_screenshot_b64: waveProofB64,
        bank_screenshot_b64: bankProofB64,
        notes: snapshotNotes,
        send_telegram: sendTelegram,
      });
      setSnapshotNotes('');
      setKpayProofB64(null);
      setWaveProofB64(null);
      setBankProofB64(null);
      setKpayCandidates([]);
      setWaveCandidates([]);
      setBankCandidates([]);
      const st = res?.snapshot?.status || 'SAVED';
      onNotify?.(
        `Reconciliation Snapshot သိမ်းဆည်းပြီး (${st})${res?.telegram_sent ? ' • Telegram ပို့ပြီး' : ''}`,
        st === 'SHORTAGE' ? 'error' : 'success'
      );
      await loadLive();
    } catch (err) {
      onNotify?.(err.message || 'Failed to save reconciliation snapshot', 'error');
    } finally {
      setSavingSnapshot(false);
    }
  };

  const handleAddMovement = async (e) => {
    e.preventDefault();
    const amt = parseFloat(mvAmount);
    if (isNaN(amt) || amt <= 0) {
      onNotify?.('Amount must be greater than 0 MMK', 'error');
      return;
    }

    const effectiveGw = mvType.startsWith('TRANSFER_') ? 'both' : mvGateway;

    try {
      setAddingMv(true);
      await apiClient.addAdminOwnerCashMovement({
        movement_type: mvType,
        category: mvType === 'EXPENSE_OUT' ? mvCategory : null,
        gateway: effectiveGw,
        amount: amt,
        notes: mvNotes,
      });
      setMvAmount('');
      setMvNotes('');
      onNotify?.('Owner Cash Movement မှတ်တမ်းထည့်ပြီးပါပြီ', 'success');
      await loadLive();
    } catch (err) {
      onNotify?.(err.message || 'Failed to add cash movement', 'error');
    } finally {
      setAddingMv(false);
    }
  };

  const handleDeleteMovement = async (id) => {
    if (deletingId === id) return;
    if (!window.confirm('ဤ Cash Movement မှတ်တမ်းကို ဖျက်ရန် သေချာပါသလား?')) {
      return;
    }
    try {
      setDeletingId(id);
      await apiClient.deleteAdminOwnerCashMovement(id);
      onNotify?.('Movement deleted', 'success');
      await loadLive();
    } catch (err) {
      onNotify?.(err.message || 'Cannot delete movement', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const handleViewProof = async (snapId) => {
    try {
      setLoadingProofId(snapId);
      const detail = await apiClient.getAdminReconciliationSnapshot(snapId);
      setProofModalSnap(detail);
    } catch (err) {
      onNotify?.(err.message || 'Failed to load snapshot proofs', 'error');
    } finally {
      setLoadingProofId(null);
    }
  };

  const live = liveData?.live || {};
  const hasBaseline = Boolean(liveData?.has_baseline);

  const parsedKpay = parseFloat(actualKpay || '0') || 0;
  const parsedWave = parseFloat(actualWave || '0') || 0;
  const parsedBank = parseFloat(actualBank || '0') || 0;
  const parsedTotal = parsedKpay + parsedWave + parsedBank;

  const varianceKpay = parsedKpay - Number(live.expected_kpay || 0);
  const varianceWave = parsedWave - Number(live.expected_wave || 0);
  const varianceBank = parsedBank - Number(live.expected_bank || 0);
  const varianceTotal = parsedTotal - Number(live.expected_total || 0);
  const netFreeCash = parsedTotal - Number(live.customer_wallet_total || 0);

  const isTransferType = mvType.startsWith('TRANSFER_');

  if (loading && !liveData) {
    return (
      <div className="p-12 rounded-2xl bg-navy-900/80 border border-gold-500/20 text-center text-slate-400">
        <RefreshCw className="w-7 h-7 animate-spin text-gold-400 mx-auto mb-3" />
        <p className="text-sm font-semibold">Loading KPay / WavePay / Bank Cash Reconciliation...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-navy-900/90 border border-gold-500/20 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 shadow-xl">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
              <Scale className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-white tracking-wide">
                Cash Reconciliation (KPay / WavePay / Bank ငွေစာရင်းကိုက်)
              </h2>
              <p className="text-xs text-slate-400 font-mono">
                {hasBaseline
                  ? `Active Period: ${fmtMmtDateTime(liveData?.period_start_mmt)}  →  Live (${fmtMmtDateTime(liveData?.as_of_mmt)})`
                  : 'No active Opening Baseline yet — set Opening Balance (0 or actual float) to begin'}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={loadLive}
            disabled={loading}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold transition-all cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-gold-400' : ''}`} />
            <span>Refresh Live</span>
          </button>

          {hasBaseline && (
            <button
              onClick={handleOpenResetModal}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 text-xs font-bold transition-all cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Staging Reset / New Baseline</span>
            </button>
          )}
        </div>
      </div>

      {/* Case A: No Active Baseline -> 1-Step Initial Opening Setup Card */}
      {!hasBaseline && (
        <form
          onSubmit={handleSaveOpening}
          className="bg-navy-900/90 border border-gold-500/30 rounded-2xl p-6 shadow-2xl space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <h3 className="text-base font-black text-gold-400">
                🏁 Initial Opening Balance Setup (အဖွင့်လက်ကျန် စတင်သတ်မှတ်ရန်)
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Staging စမ်းသပ်ရန် သို့မဟုတ် Production အသစ် (0 MMK) မှ စတင်ရန် KPay, WavePay နှင့် Bank လက်ရှိလက်ကျန် (0 သို့မဟုတ် အမှန်တကယ်ငွေပမာဏ) ကို ထည့်သွင်းပါ။
              </p>
            </div>
            <span className="px-3 py-1 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/30 text-[11px] font-bold self-start">
              1-Time Baseline Setup
            </span>
          </div>

          <div className="space-y-4">
            {/* Opening Bank (Top Master Treasury) */}
            <div className="bg-navy-950/90 border border-emerald-500/35 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-black text-emerald-300">🏛️ Bank Account (ဘဏ်) Opening</span>
                <input
                  ref={openBankFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleOcrUpload(e.target.files?.[0], 'bank', 'opening')}
                />
                <button
                  type="button"
                  onClick={() => openBankFileRef.current?.click()}
                  disabled={ocrLoadingGw === 'opening-bank'}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-xs font-bold cursor-pointer"
                >
                  {ocrLoadingGw === 'opening-bank' ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                  <span>Screenshot OCR</span>
                </button>
              </div>
              <input
                type="number"
                min="0"
                step="any"
                value={openBankInput}
                onChange={(e) => setOpenBankInput(e.target.value)}
                className="w-full bg-navy-900 border border-emerald-500/30 rounded-xl px-3.5 py-2.5 text-base font-mono font-black text-white focus:outline-none focus:border-emerald-400"
                placeholder="0"
              />
              {openBankProofB64 && (
                <img src={openBankProofB64} alt="Bank Opening Proof" className="max-h-36 rounded-xl border border-slate-700 object-contain" />
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Opening KPay */}
              <div className="bg-navy-950/90 border border-blue-500/30 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-black text-blue-300">💙 KBZPay (KPay) Opening</span>
                  <input
                    ref={openKpayFileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleOcrUpload(e.target.files?.[0], 'kpay', 'opening')}
                  />
                  <button
                    type="button"
                    onClick={() => openKpayFileRef.current?.click()}
                    disabled={ocrLoadingGw === 'opening-kpay'}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/40 text-xs font-bold cursor-pointer"
                  >
                    {ocrLoadingGw === 'opening-kpay' ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                    <span>Screenshot OCR</span>
                  </button>
                </div>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={openKpayInput}
                  onChange={(e) => setOpenKpayInput(e.target.value)}
                  className="w-full bg-navy-900 border border-blue-500/30 rounded-xl px-3.5 py-2.5 text-base font-mono font-black text-white focus:outline-none focus:border-blue-400"
                  placeholder="0"
                />
                {openKpayProofB64 && (
                  <img src={openKpayProofB64} alt="KPay Opening Proof" className="max-h-36 rounded-xl border border-slate-700 object-contain" />
                )}
              </div>

              {/* Opening WavePay */}
              <div className="bg-navy-950/90 border border-amber-500/30 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-black text-amber-300">💛 WavePay Opening</span>
                  <input
                    ref={openWaveFileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleOcrUpload(e.target.files?.[0], 'wavepay', 'opening')}
                  />
                  <button
                    type="button"
                    onClick={() => openWaveFileRef.current?.click()}
                    disabled={ocrLoadingGw === 'opening-wavepay'}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-bold cursor-pointer"
                  >
                    {ocrLoadingGw === 'opening-wavepay' ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                    <span>Screenshot OCR</span>
                  </button>
                </div>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={openWaveInput}
                  onChange={(e) => setOpenWaveInput(e.target.value)}
                  className="w-full bg-navy-900 border border-amber-500/30 rounded-xl px-3.5 py-2.5 text-base font-mono font-black text-white focus:outline-none focus:border-amber-400"
                  placeholder="0"
                />
                {openWaveProofB64 && (
                  <img src={openWaveProofB64} alt="WavePay Opening Proof" className="max-h-36 rounded-xl border border-slate-700 object-contain" />
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-2">
            <input
              type="text"
              value={openNotes}
              onChange={(e) => setOpenNotes(e.target.value)}
              placeholder="မှတ်ချက် (ဥပမာ - Staging Baseline / Production Launch 0 MMK)"
              className="flex-1 bg-navy-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-gold-400"
            />
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none px-2">
              <input
                type="checkbox"
                checked={openSendTelegram}
                onChange={(e) => setOpenSendTelegram(e.target.checked)}
                className="rounded border-slate-600"
              />
              <span>Send Telegram Alert</span>
            </label>
            <button
              type="submit"
              disabled={savingOpening}
              className="flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-gold-500 hover:bg-gold-400 text-navy-950 font-black text-xs shadow-lg cursor-pointer disabled:opacity-60"
            >
              {savingOpening ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              <span>Set Opening Baseline</span>
            </button>
          </div>
        </form>
      )}

      {/* Case B: Active Baseline Reconciliation Workspace */}
      {hasBaseline && (
        <>
          {/* 1. Primary Treasury: Bank Account (Full-Width Above KPay & WavePay) */}
          <div className="bg-navy-900/90 border border-emerald-500/35 rounded-2xl p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <span className="text-base font-black text-emerald-300">🏛️ Bank Account (ဘဏ် — Main Treasury)</span>
              </div>
              <VarianceBadge variance={varianceBank} />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
              <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs font-mono">
                <div className="bg-navy-950/90 p-3 rounded-xl border border-slate-800">
                  <p className="text-[10px] text-slate-400 font-sans">Opening</p>
                  <p className="font-bold text-white mt-0.5">{Number(live.opening_bank || 0).toLocaleString()}</p>
                </div>
                <div className="bg-navy-950/90 p-3 rounded-xl border border-emerald-500/20">
                  <p className="text-[10px] text-emerald-400 font-sans">+ Deposits</p>
                  <p className="font-bold text-emerald-300 mt-0.5">+{Number(live.deposits_bank || 0).toLocaleString()}</p>
                </div>
                <div className="bg-navy-950/90 p-3 rounded-xl border border-rose-500/20">
                  <p className="text-[10px] text-rose-400 font-sans">- Withdraws</p>
                  <p className="font-bold text-rose-300 mt-0.5">-{Number(live.withdrawals_bank || 0).toLocaleString()}</p>
                </div>
                <div className="bg-navy-950/90 p-3 rounded-xl border border-sky-500/20">
                  <p className="text-[10px] text-sky-400 font-sans">+/- Owner Move</p>
                  <p className="font-bold text-sky-300 mt-0.5">
                    {fmtSignedMmk((live.owner_in_bank || 0) - (live.owner_out_bank || 0)).replace(' MMK', '')}
                  </p>
                </div>
                <div className="bg-emerald-950/35 p-3 rounded-xl border border-emerald-500/40 col-span-2 sm:col-span-1">
                  <p className="text-[10px] text-emerald-300 font-sans font-bold">Expected</p>
                  <p className="font-black text-white mt-0.5">{Number(live.expected_bank || 0).toLocaleString()}</p>
                </div>
              </div>

              <div className="lg:col-span-5 bg-navy-950/80 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-300">
                    တကယ်ရှိငွေ (Actual Bank Balance - MMK)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      ref={bankFileRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleOcrUpload(e.target.files?.[0], 'bank', 'main')}
                    />
                    <button
                      type="button"
                      onClick={() => bankFileRef.current?.click()}
                      disabled={ocrLoadingGw === 'main-bank'}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 border border-emerald-500/40 text-xs font-bold cursor-pointer"
                    >
                      {ocrLoadingGw === 'main-bank' ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                      <span>Screenshot Upload (OCR)</span>
                    </button>
                  </div>
                </div>

                <input
                  type="number"
                  min="0"
                  step="any"
                  value={actualBank}
                  onChange={(e) => setActualBank(e.target.value)}
                  className="w-full bg-navy-900 border border-emerald-500/35 rounded-xl px-3.5 py-2 text-lg font-mono font-black text-white focus:outline-none focus:border-emerald-400"
                />

                {bankCandidates.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-slate-400">OCR Candidates:</span>
                    {bankCandidates.map((cand, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setActualBank(String(cand))}
                        className="px-2 py-0.5 rounded-md bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 font-mono cursor-pointer"
                      >
                        {Number(cand).toLocaleString()}
                      </button>
                    ))}
                  </div>
                )}

                {bankProofB64 && (
                  <div className="flex items-center gap-3 pt-1">
                    <img src={bankProofB64} alt="Bank Proof" className="h-16 rounded-lg border border-slate-700 object-contain" />
                    <button
                      type="button"
                      onClick={() => { setBankProofB64(null); setBankCandidates([]); }}
                      className="text-xs text-rose-400 hover:text-rose-300 font-bold cursor-pointer"
                    >
                      Remove Image
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 2. Payment Wallets: KPay & WavePay Side-by-Side Underneath */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            {/* KPay Card */}
            <div className="bg-navy-900/90 border border-blue-500/30 rounded-2xl p-5 shadow-xl space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <span className="text-base font-black text-blue-300">💙 KBZPay (KPay)</span>
                </div>
                <VarianceBadge variance={varianceKpay} />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-mono">
                <div className="bg-navy-950/90 p-2.5 rounded-xl border border-slate-800">
                  <p className="text-[10px] text-slate-400 font-sans">Opening</p>
                  <p className="font-bold text-white mt-0.5">{Number(live.opening_kpay || 0).toLocaleString()}</p>
                </div>
                <div className="bg-navy-950/90 p-2.5 rounded-xl border border-emerald-500/20">
                  <p className="text-[10px] text-emerald-400 font-sans">+ Deposits</p>
                  <p className="font-bold text-emerald-300 mt-0.5">+{Number(live.deposits_kpay || 0).toLocaleString()}</p>
                </div>
                <div className="bg-navy-950/90 p-2.5 rounded-xl border border-rose-500/20">
                  <p className="text-[10px] text-rose-400 font-sans">- Withdraws</p>
                  <p className="font-bold text-rose-300 mt-0.5">-{Number(live.withdrawals_kpay || 0).toLocaleString()}</p>
                </div>
                <div className="bg-navy-950/90 p-2.5 rounded-xl border border-sky-500/20">
                  <p className="text-[10px] text-sky-400 font-sans">+/- Owner Move</p>
                  <p className="font-bold text-sky-300 mt-0.5">
                    {fmtSignedMmk((live.owner_in_kpay || 0) - (live.owner_out_kpay || 0)).replace(' MMK', '')}
                  </p>
                </div>
                <div className="bg-blue-950/40 p-2.5 rounded-xl border border-blue-500/40 col-span-2 sm:col-span-1">
                  <p className="text-[10px] text-blue-300 font-sans font-bold">Expected</p>
                  <p className="font-black text-white mt-0.5">{Number(live.expected_kpay || 0).toLocaleString()}</p>
                </div>
              </div>

              <div className="bg-navy-950/80 border border-slate-800 rounded-xl p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-300">
                    တကယ်ရှိငွေ (Actual KPay Balance - MMK)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      ref={kpayFileRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleOcrUpload(e.target.files?.[0], 'kpay', 'main')}
                    />
                    <button
                      type="button"
                      onClick={() => kpayFileRef.current?.click()}
                      disabled={ocrLoadingGw === 'main-kpay'}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/35 text-blue-300 border border-blue-500/40 text-xs font-bold cursor-pointer"
                    >
                      {ocrLoadingGw === 'main-kpay' ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                      <span>Screenshot Upload (OCR)</span>
                    </button>
                  </div>
                </div>

                <input
                  type="number"
                  min="0"
                  step="any"
                  value={actualKpay}
                  onChange={(e) => setActualKpay(e.target.value)}
                  className="w-full bg-navy-900 border border-blue-500/35 rounded-xl px-3.5 py-2.5 text-lg font-mono font-black text-white focus:outline-none focus:border-blue-400"
                />

                {kpayCandidates.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-slate-400">OCR Candidates:</span>
                    {kpayCandidates.map((cand, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setActualKpay(String(cand))}
                        className="px-2 py-0.5 rounded-md bg-blue-500/15 hover:bg-blue-500/30 text-blue-300 border border-blue-500/30 font-mono cursor-pointer"
                      >
                        {Number(cand).toLocaleString()}
                      </button>
                    ))}
                  </div>
                )}

                {kpayProofB64 && (
                  <div className="flex items-center gap-3 pt-1">
                    <img src={kpayProofB64} alt="KPay Proof" className="h-20 rounded-lg border border-slate-700 object-contain" />
                    <button
                      type="button"
                      onClick={() => { setKpayProofB64(null); setKpayCandidates([]); }}
                      className="text-xs text-rose-400 hover:text-rose-300 font-bold cursor-pointer"
                    >
                      Remove Image
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* WavePay Card */}
            <div className="bg-navy-900/90 border border-amber-500/30 rounded-2xl p-5 shadow-xl space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <span className="text-base font-black text-amber-300">💛 WavePay</span>
                </div>
                <VarianceBadge variance={varianceWave} />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-mono">
                <div className="bg-navy-950/90 p-2.5 rounded-xl border border-slate-800">
                  <p className="text-[10px] text-slate-400 font-sans">Opening</p>
                  <p className="font-bold text-white mt-0.5">{Number(live.opening_wave || 0).toLocaleString()}</p>
                </div>
                <div className="bg-navy-950/90 p-2.5 rounded-xl border border-emerald-500/20">
                  <p className="text-[10px] text-emerald-400 font-sans">+ Deposits</p>
                  <p className="font-bold text-emerald-300 mt-0.5">+{Number(live.deposits_wave || 0).toLocaleString()}</p>
                </div>
                <div className="bg-navy-950/90 p-2.5 rounded-xl border border-rose-500/20">
                  <p className="text-[10px] text-rose-400 font-sans">- Withdraws</p>
                  <p className="font-bold text-rose-300 mt-0.5">-{Number(live.withdrawals_wave || 0).toLocaleString()}</p>
                </div>
                <div className="bg-navy-950/90 p-2.5 rounded-xl border border-sky-500/20">
                  <p className="text-[10px] text-sky-400 font-sans">+/- Owner Move</p>
                  <p className="font-bold text-sky-300 mt-0.5">
                    {fmtSignedMmk((live.owner_in_wave || 0) - (live.owner_out_wave || 0)).replace(' MMK', '')}
                  </p>
                </div>
                <div className="bg-amber-950/35 p-2.5 rounded-xl border border-amber-500/40 col-span-2 sm:col-span-1">
                  <p className="text-[10px] text-amber-300 font-sans font-bold">Expected</p>
                  <p className="font-black text-white mt-0.5">{Number(live.expected_wave || 0).toLocaleString()}</p>
                </div>
              </div>

              <div className="bg-navy-950/80 border border-slate-800 rounded-xl p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-300">
                    တကယ်ရှိငွေ (Actual WavePay Balance - MMK)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      ref={waveFileRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleOcrUpload(e.target.files?.[0], 'wavepay', 'main')}
                    />
                    <button
                      type="button"
                      onClick={() => waveFileRef.current?.click()}
                      disabled={ocrLoadingGw === 'main-wavepay'}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 text-amber-300 border border-amber-500/40 text-xs font-bold cursor-pointer"
                    >
                      {ocrLoadingGw === 'main-wavepay' ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                      <span>Screenshot Upload (OCR)</span>
                    </button>
                  </div>
                </div>

                <input
                  type="number"
                  min="0"
                  step="any"
                  value={actualWave}
                  onChange={(e) => setActualWave(e.target.value)}
                  className="w-full bg-navy-900 border border-amber-500/35 rounded-xl px-3.5 py-2.5 text-lg font-mono font-black text-white focus:outline-none focus:border-amber-400"
                />

                {waveCandidates.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-slate-400">OCR Candidates:</span>
                    {waveCandidates.map((cand, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setActualWave(String(cand))}
                        className="px-2 py-0.5 rounded-md bg-amber-500/15 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 font-mono cursor-pointer"
                      >
                        {Number(cand).toLocaleString()}
                      </button>
                    ))}
                  </div>
                )}

                {waveProofB64 && (
                  <div className="flex items-center gap-3 pt-1">
                    <img src={waveProofB64} alt="WavePay Proof" className="h-20 rounded-lg border border-slate-700 object-contain" />
                    <button
                      type="button"
                      onClick={() => { setWaveProofB64(null); setWaveCandidates([]); }}
                      className="text-xs text-rose-400 hover:text-rose-300 font-bold cursor-pointer"
                    >
                      Remove Image
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Total Cash & Solvency Summary + Audit Warnings */}
          <div className="bg-navy-900/90 border border-gold-500/25 rounded-2xl p-5 shadow-xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Wallet className="w-4 h-4 text-gold-400" />
                <h3 className="text-sm font-black text-white uppercase tracking-wider">
                  Combined Cash & Solvency Summary (စုစုပေါင်း ငွေစာရင်းနှင့် လုံလောက်မှု)
                </h3>
              </div>
              <VarianceBadge variance={varianceTotal} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 font-mono">
              <div className="bg-navy-950 p-3.5 rounded-xl border border-slate-800">
                <p className="text-[11px] text-slate-400 font-sans">Expected Total (ရှိသင့်စုစုပေါင်း)</p>
                <p className="text-base font-black text-white mt-1">{fmtMmk(live.expected_total)}</p>
              </div>
              <div className="bg-navy-950 p-3.5 rounded-xl border border-blue-500/30">
                <p className="text-[11px] text-blue-300 font-sans">Actual Total (တကယ်ရှိစုစုပေါင်း)</p>
                <p className="text-base font-black text-blue-300 mt-1">{fmtMmk(parsedTotal)}</p>
              </div>
              <div className="bg-navy-950 p-3.5 rounded-xl border border-slate-800">
                <p className="text-[11px] text-slate-400 font-sans">Total Variance (ကွာဟချက်)</p>
                <p className={`text-base font-black mt-1 ${Math.abs(varianceTotal) < 1 ? 'text-emerald-400' : varianceTotal > 0 ? 'text-amber-300' : 'text-rose-400'}`}>
                  {fmtSignedMmk(varianceTotal)}
                </p>
              </div>
              <div className="bg-navy-950 p-3.5 rounded-xl border border-slate-800">
                <p className="text-[11px] text-slate-400 font-sans">Customer Wallet Total (ပေးရန်)</p>
                <p className="text-base font-black text-slate-200 mt-1">{fmtMmk(live.customer_wallet_total)}</p>
              </div>
              <div className="bg-navy-950 p-3.5 rounded-xl border border-gold-500/30">
                <p className="text-[11px] text-gold-300 font-sans">Net Free Cash (Actual - Cust Bal)</p>
                <p className={`text-base font-black mt-1 ${netFreeCash >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {fmtSignedMmk(netFreeCash)}
                </p>
              </div>
            </div>

            {/* Audit Warnings: Pending Transactions & Admin Manual Adjusts */}
            {(live.pending_deposits_count > 0 || live.pending_withdrawals_count > 0 || Math.abs(live.admin_adjust_net || 0) >= 1) && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-1">
                {(live.pending_deposits_count > 0 || live.pending_withdrawals_count > 0) && (
                  <div className="bg-amber-950/30 border border-amber-500/35 rounded-xl p-3 text-xs text-amber-200 flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">⏳ စစ်ဆေးဆဲ (Manual Review) ငွေလွှဲများ ကျန်ရှိနေပါသည်</p>
                      <p className="text-[11px] text-amber-300/90 mt-0.5 font-mono">
                        Pending Deposit: {live.pending_deposits_count} ခု ({fmtMmk(live.pending_deposits_amount)}) • Pending Withdraw: {live.pending_withdrawals_count} ခု ({fmtMmk(live.pending_withdrawals_amount)})
                      </p>
                    </div>
                  </div>
                )}

                {Math.abs(live.admin_adjust_net || 0) >= 1 && (
                  <div className="bg-sky-950/35 border border-sky-500/35 rounded-xl p-3 text-xs text-sky-200 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-sky-400 shrink-0" />
                        <span className="font-bold">
                          🛠️ ကာလအတွင်း Admin Manual Adjust: <span className="font-mono">{fmtSignedMmk(live.admin_adjust_net)}</span>
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowAdjustList(!showAdjustList)}
                        className="flex items-center gap-1 text-[11px] font-bold text-sky-300 hover:text-white cursor-pointer"
                      >
                        <span>{showAdjustList ? 'Hide' : 'Details'}</span>
                        {showAdjustList ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    {showAdjustList && (liveData?.admin_adjust_items || []).length > 0 && (
                      <div className="space-y-1 max-h-40 overflow-y-auto pt-1 border-t border-sky-500/20 font-mono text-[11px]">
                        {liveData.admin_adjust_items.map((adj) => (
                          <div key={adj.id} className="flex items-center justify-between gap-2 text-slate-300">
                            <span className="truncate">{adj.reference_id}: {adj.description}</span>
                            <span className={`shrink-0 font-bold ${adj.amount >= 0 ? 'text-sky-300' : 'text-rose-400'}`}>
                              {fmtSignedMmk(adj.amount)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Save & Lock Snapshot Action Bar */}
            <div className="bg-navy-950/90 border border-slate-800 rounded-xl p-3.5 flex flex-col xl:flex-row xl:items-center gap-3">
              <div className="flex items-center gap-1.5">
                {['DAILY', 'WEEKLY', 'SHIFT'].map((pt) => (
                  <button
                    key={pt}
                    type="button"
                    onClick={() => setPeriodType(pt)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      periodType === pt
                        ? 'bg-gold-500 text-navy-950 font-black shadow'
                        : 'bg-navy-900 text-slate-400 hover:text-white border border-slate-700'
                    }`}
                  >
                    {pt === 'DAILY' ? 'Daily' : pt === 'WEEKLY' ? 'Weekly' : 'Shift'}
                  </button>
                ))}
              </div>

              <input
                type="text"
                value={snapshotNotes}
                onChange={(e) => setSnapshotNotes(e.target.value)}
                placeholder="စာရင်းပိတ် မှတ်ချက် (Notes / Shift Remark)..."
                className="flex-1 bg-navy-900 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-gold-400"
              />

              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none px-1">
                <input
                  type="checkbox"
                  checked={sendTelegram}
                  onChange={(e) => setSendTelegram(e.target.checked)}
                  className="rounded border-slate-600"
                />
                <Send className="w-3.5 h-3.5 text-sky-400" />
                <span>Send Telegram Summary</span>
              </label>

              <button
                type="button"
                onClick={handleSaveSnapshot}
                disabled={savingSnapshot}
                className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs shadow-lg cursor-pointer disabled:opacity-60"
              >
                {savingSnapshot ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                <span>Save & Lock Snapshot</span>
              </button>
            </div>
          </div>

          {/* Operation Expenses Breakdown + Owner Cash Movements Card */}
          <div className="bg-navy-900/90 border border-gold-500/20 rounded-2xl p-5 shadow-xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <ArrowRightLeft className="w-4 h-4 text-sky-400" />
                <h3 className="text-sm font-black text-white uppercase tracking-wider">
                  Owner Cash Movements & Operation Expenses (လစာ / လည်ပတ်စရိတ် / အရင်းအမြတ်)
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                <span className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-300 border border-rose-500/35 font-bold">
                  Period OPEX: {fmtMmk(live.opex_period_total || 0)}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-orange-500/15 text-orange-300 border border-orange-500/35 font-bold">
                  This Month OPEX: {fmtMmk(live.opex_month_total || 0)}
                </span>
              </div>
            </div>

            {/* Monthly Operation Expenses Category Breakdown */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              {Object.entries(OPEX_CATEGORIES).map(([catKey, catMeta]) => {
                const mAmt = Number((live.opex_month_by_category || {})[catKey] || 0);
                return (
                  <div key={catKey} className="bg-navy-950/90 border border-slate-800 rounded-xl p-2.5">
                    <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold border ${catMeta.badge}`}>
                      {catMeta.short}
                    </span>
                    <p className="font-mono text-xs font-black text-white mt-1.5">
                      {mAmt.toLocaleString()} MMK
                    </p>
                  </div>
                );
              })}
            </div>

            <form onSubmit={handleAddMovement} className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
              <div className={mvType === 'EXPENSE_OUT' ? 'md:col-span-3' : 'md:col-span-4'}>
                <select
                  value={mvType}
                  onChange={(e) => {
                    const next = e.target.value;
                    setMvType(next);
                    if (next !== 'EXPENSE_OUT' && mvGateway === 'cash_bank') {
                      setMvGateway('kpay');
                    }
                  }}
                  className="w-full bg-navy-950 border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-sky-400"
                >
                  {Object.entries(MOVEMENT_TYPE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </select>
              </div>

              {mvType === 'EXPENSE_OUT' && (
                <div className="md:col-span-2">
                  <select
                    value={mvCategory}
                    onChange={(e) => setMvCategory(e.target.value)}
                    className="w-full bg-navy-950 border border-rose-500/40 rounded-xl px-3 py-2 text-xs font-bold text-rose-200 focus:outline-none focus:border-rose-400"
                  >
                    {Object.entries(OPEX_CATEGORIES).map(([k, v]) => (
                      <option key={k} value={k}>{v.label}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="md:col-span-2">
                <select
                  value={isTransferType ? 'both' : mvGateway}
                  disabled={isTransferType}
                  onChange={(e) => setMvGateway(e.target.value)}
                  className="w-full bg-navy-950 border border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-white disabled:opacity-60 focus:outline-none focus:border-sky-400"
                >
                  {isTransferType ? (
                    <option value="both">{TRANSFER_DIRECTION_LABELS[mvType] || 'Transfer'}</option>
                  ) : (
                    <>
                      <option value="kpay">KPay</option>
                      <option value="wavepay">WavePay</option>
                      <option value="bank">Bank (ဘဏ်)</option>
                      {mvType === 'EXPENSE_OUT' && (
                        <option value="cash_bank">Physical Cash (ငွေသား - Wallet မထိ)</option>
                      )}
                    </>
                  )}
                </select>
              </div>

              <div className="md:col-span-2">
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={mvAmount}
                  onChange={(e) => setMvAmount(e.target.value)}
                  placeholder="Amount (MMK)"
                  className="w-full bg-navy-950 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono font-bold text-white focus:outline-none focus:border-sky-400"
                />
              </div>

              <div className={mvType === 'EXPENSE_OUT' ? 'md:col-span-2' : 'md:col-span-3'}>
                <input
                  type="text"
                  value={mvNotes}
                  onChange={(e) => setMvNotes(e.target.value)}
                  placeholder={mvType === 'EXPENSE_OUT' ? 'ဥပမာ - Staff Nov Salary...' : 'အကြောင်းရင်း (Notes)...'}
                  className="w-full bg-navy-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-400"
                />
              </div>

              <div className="md:col-span-1">
                <button
                  type="submit"
                  disabled={addingMv}
                  className="w-full flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add</span>
                </button>
              </div>
            </form>

            {(liveData?.open_movements || []).length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs whitespace-nowrap">
                  <thead className="bg-navy-950/80 text-slate-400 uppercase font-bold border-b border-slate-800 text-[11px]">
                    <tr>
                      <th className="py-2.5 px-3">Time (MMT)</th>
                      <th className="py-2.5 px-3">Type</th>
                      <th className="py-2.5 px-3">Category</th>
                      <th className="py-2.5 px-3">Gateway</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                      <th className="py-2.5 px-3">Notes</th>
                      <th className="py-2.5 px-3">Admin</th>
                      <th className="py-2.5 px-3 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 text-slate-300">
                    {liveData.open_movements.map((mv) => {
                      const meta = MOVEMENT_TYPE_LABELS[mv.movement_type] || { label: mv.movement_type, badge: 'bg-slate-700 text-slate-300' };
                      const catMeta = mv.category ? (OPEX_CATEGORIES[mv.category] || { short: mv.category, badge: 'bg-slate-700 text-slate-300 border-slate-600' }) : null;
                      return (
                        <tr key={mv.id} className="hover:bg-navy-800/40">
                          <td className="py-2 px-3 font-mono text-[11px] text-slate-400">{fmtMmtDateTime(mv.created_at_mmt)}</td>
                          <td className="py-2 px-3">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${meta.badge}`}>
                              {meta.label}
                            </span>
                          </td>
                          <td className="py-2 px-3">
                            {catMeta ? (
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${catMeta.badge}`}>
                                {catMeta.short}
                              </span>
                            ) : (
                              <span className="text-slate-500">-</span>
                            )}
                          </td>
                          <td className="py-2 px-3 font-mono uppercase font-bold text-slate-200">{mv.gateway}</td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-white">{fmtMmk(mv.amount)}</td>
                          <td className="py-2 px-3 text-slate-400 max-w-xs truncate">{mv.notes || '-'}</td>
                          <td className="py-2 px-3 text-slate-300">{mv.created_by}</td>
                          <td className="py-2 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => handleDeleteMovement(mv.id)}
                              disabled={deletingId === mv.id}
                              className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 disabled:opacity-40 text-rose-400 border border-rose-500/30 cursor-pointer disabled:cursor-not-allowed"
                              title="Delete Open-Period Movement"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-slate-500 text-center py-2">
                လက်ရှိကာလအတွင်း Owner Cash Movement မှတ်တမ်း မရှိသေးပါ။
              </p>
            )}
          </div>
        </>
      )}

      {/* Reconciliation History Table */}
      <div className="bg-navy-900/90 border border-gold-500/20 rounded-2xl shadow-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-black text-white uppercase tracking-wider">
            Reconciliation History (စာရင်းပိတ် မှတ်တမ်းများ - {(liveData?.history || []).length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead className="bg-navy-950/90 text-slate-400 uppercase font-bold border-b border-slate-800 text-[11px]">
              <tr>
                <th className="py-2.5 px-3">ID</th>
                <th className="py-2.5 px-3">Period</th>
                <th className="py-2.5 px-3">Reconciled At</th>
                <th className="py-2.5 px-3 text-right">Expected</th>
                <th className="py-2.5 px-3 text-right">Actual</th>
                <th className="py-2.5 px-3 text-right">Variance</th>
                <th className="py-2.5 px-3 text-center">Status</th>
                <th className="py-2.5 px-3">Admin</th>
                <th className="py-2.5 px-3">Notes</th>
                <th className="py-2.5 px-3 text-center">Proof</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 text-slate-300 font-mono text-[11px]">
              {(liveData?.history || []).length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-500 font-sans">
                    No reconciliation snapshots saved yet.
                  </td>
                </tr>
              ) : (
                liveData.history.map((snap) => (
                  <tr key={snap.id} className="hover:bg-navy-800/40">
                    <td className="py-2.5 px-3 text-gold-400 font-bold">#{snap.id}</td>
                    <td className="py-2.5 px-3">
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-200 font-bold text-[10px] border border-slate-700">
                        {snap.period_type}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-400">{fmtMmtDateTime(snap.reconciled_at_mmt)}</td>
                    <td className="py-2.5 px-3 text-right">{Number(snap.expected_total || 0).toLocaleString()}</td>
                    <td className="py-2.5 px-3 text-right font-bold text-white">{Number(snap.actual_total || 0).toLocaleString()}</td>
                    <td className={`py-2.5 px-3 text-right font-bold ${Math.abs(snap.variance_total || 0) < 1 ? 'text-emerald-400' : snap.variance_total > 0 ? 'text-amber-300' : 'text-rose-400'}`}>
                      {fmtSignedMmk(snap.variance_total).replace(' MMK', '')}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-black border ${
                        snap.status === 'BALANCED'
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                          : snap.status === 'SURPLUS'
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                          : snap.status === 'SHORTAGE'
                          ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                          : 'bg-blue-500/20 text-blue-300 border-blue-500/40'
                      }`}>
                        {snap.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-sans text-slate-200">{snap.created_by}</td>
                    <td className="py-2.5 px-3 font-sans text-slate-400 max-w-xs truncate">{snap.notes || '-'}</td>
                    <td className="py-2.5 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleViewProof(snap.id)}
                        disabled={loadingProofId === snap.id}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[10px] font-bold cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        <span>{snap.has_kpay_screenshot || snap.has_wave_screenshot || snap.has_bank_screenshot ? 'Proofs' : 'Details'}</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Staging Reset / New Baseline */}
      {showOpeningModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveOpening}
            className="w-full max-w-xl bg-[#0b1120] border border-amber-500/40 rounded-2xl p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-black text-amber-300 flex items-center gap-2">
                <RotateCcw className="w-4 h-4" />
                <span>Staging Reset / Start Fresh Baseline</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowOpeningModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Staging မှ Production သို့ ပြောင်းလဲစတင်လိုပါက ဤနေရာတွင် KPay / WavePay / Bank အဖွင့်လက်ကျန် (0 သို့မဟုတ် အမှန်တကယ်ငွေ) ထည့်သွင်းပြီး Baseline အသစ် စတင်နိုင်ပါသည်။ (ယခင် Staging မှတ်တမ်းများကို Archive လုပ်ထားပေးပါမည်)
            </p>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-emerald-300">🏛️ Bank Opening (MMK)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={openBankInput}
                  onChange={(e) => setOpenBankInput(e.target.value)}
                  className="w-full bg-navy-950 border border-emerald-500/35 rounded-xl px-3 py-2 text-sm font-mono font-bold text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-blue-300">💙 KPay Opening (MMK)</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={openKpayInput}
                    onChange={(e) => setOpenKpayInput(e.target.value)}
                    className="w-full bg-navy-950 border border-blue-500/30 rounded-xl px-3 py-2 text-sm font-mono font-bold text-white"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-amber-300">💛 WavePay Opening (MMK)</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={openWaveInput}
                    onChange={(e) => setOpenWaveInput(e.target.value)}
                    className="w-full bg-navy-950 border border-amber-500/30 rounded-xl px-3 py-2 text-sm font-mono font-bold text-white"
                  />
                </div>
              </div>
            </div>

            <input
              type="text"
              value={openNotes}
              onChange={(e) => setOpenNotes(e.target.value)}
              placeholder="Notes (e.g. Production Launch Baseline)"
              className="w-full bg-navy-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
            />

            <div className="space-y-2 bg-amber-950/25 border border-amber-500/30 rounded-xl p-3 text-xs">
              <label className="flex items-center gap-2 text-amber-200 font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={resetStagingFlag}
                  onChange={(e) => setResetStagingFlag(e.target.checked)}
                />
                <span>Staging Reset (Archive prior snapshots & owner movements, start fresh baseline)</span>
              </label>
              <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={openSendTelegram}
                  onChange={(e) => setOpenSendTelegram(e.target.checked)}
                />
                <span>Send Telegram notification for new baseline</span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowOpeningModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingOpening}
                className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black cursor-pointer disabled:opacity-60"
              >
                {savingOpening ? 'Resetting...' : 'Confirm & Start Baseline'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Snapshot Detail & Uploaded Screenshot Proofs */}
      {proofModalSnap && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-5xl max-h-[90vh] overflow-y-auto bg-[#0b1120] border border-gold-500/35 rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-black text-white">
                  Snapshot #{proofModalSnap.id} ({proofModalSnap.period_type}) — {proofModalSnap.status}
                </h3>
                <p className="text-xs text-slate-400 font-mono mt-0.5">
                  {fmtMmtDateTime(proofModalSnap.reconciled_at_mmt)} • By {proofModalSnap.created_by}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProofModalSnap(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 1. Bank Account (Top Row) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono">
              <div className="bg-navy-950 border border-emerald-500/30 rounded-xl p-3.5 space-y-1.5">
                <p className="font-sans font-black text-emerald-300">🏛️ Bank Breakdown</p>
                <p>Opening: {Number(proofModalSnap.opening_bank || 0).toLocaleString()}</p>
                <p className="text-emerald-300">+ Deposits: {Number(proofModalSnap.deposits_bank || 0).toLocaleString()}</p>
                <p className="text-rose-300">- Withdrawals: {Number(proofModalSnap.withdrawals_bank || 0).toLocaleString()}</p>
                <p className="text-sky-300">+/- Owner Move: {fmtSignedMmk((proofModalSnap.owner_in_bank || 0) - (proofModalSnap.owner_out_bank || 0))}</p>
                <p>Expected: <b>{fmtMmk(proofModalSnap.expected_bank)}</b></p>
                <p>Actual: <b>{fmtMmk(proofModalSnap.actual_bank)}</b></p>
                <p>Variance: <b>{fmtSignedMmk(proofModalSnap.variance_bank)}</b></p>
              </div>

              <div className="bg-navy-950 border border-slate-800 rounded-xl p-3 space-y-2">
                <p className="font-sans text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5" /> Bank Screenshot Proof
                </p>
                {proofModalSnap.bank_screenshot_b64 ? (
                  <img src={proofModalSnap.bank_screenshot_b64} alt="Bank Screenshot" className="w-full max-h-64 object-contain rounded-lg border border-slate-700" />
                ) : (
                  <p className="font-sans text-xs text-slate-500 py-8 text-center">No screenshot attached</p>
                )}
              </div>
            </div>

            {/* 2. KPay & WavePay Underneath */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono">
              <div className="bg-navy-950 border border-blue-500/30 rounded-xl p-3.5 space-y-2">
                <p className="font-sans font-black text-blue-300">💙 KPay Breakdown & Proof</p>
                <div className="space-y-1">
                  <p>Opening: {Number(proofModalSnap.opening_kpay || 0).toLocaleString()}</p>
                  <p className="text-emerald-300">+ Deposits: {Number(proofModalSnap.deposits_kpay || 0).toLocaleString()}</p>
                  <p className="text-rose-300">- Withdrawals: {Number(proofModalSnap.withdrawals_kpay || 0).toLocaleString()}</p>
                  <p className="text-sky-300">+/- Owner Move: {fmtSignedMmk((proofModalSnap.owner_in_kpay || 0) - (proofModalSnap.owner_out_kpay || 0))}</p>
                  <p>Expected: <b>{fmtMmk(proofModalSnap.expected_kpay)}</b></p>
                  <p>Actual: <b>{fmtMmk(proofModalSnap.actual_kpay)}</b></p>
                  <p>Variance: <b>{fmtSignedMmk(proofModalSnap.variance_kpay)}</b></p>
                </div>
                {proofModalSnap.kpay_screenshot_b64 ? (
                  <img src={proofModalSnap.kpay_screenshot_b64} alt="KPay Screenshot" className="w-full max-h-64 object-contain rounded-lg border border-slate-700" />
                ) : (
                  <p className="font-sans text-xs text-slate-500 py-4 text-center">No KPay screenshot attached</p>
                )}
              </div>

              <div className="bg-navy-950 border border-amber-500/30 rounded-xl p-3.5 space-y-2">
                <p className="font-sans font-black text-amber-300">💛 WavePay Breakdown & Proof</p>
                <div className="space-y-1">
                  <p>Opening: {Number(proofModalSnap.opening_wave || 0).toLocaleString()}</p>
                  <p className="text-emerald-300">+ Deposits: {Number(proofModalSnap.deposits_wave || 0).toLocaleString()}</p>
                  <p className="text-rose-300">- Withdrawals: {Number(proofModalSnap.withdrawals_wave || 0).toLocaleString()}</p>
                  <p className="text-sky-300">+/- Owner Move: {fmtSignedMmk((proofModalSnap.owner_in_wave || 0) - (proofModalSnap.owner_out_wave || 0))}</p>
                  <p>Expected: <b>{fmtMmk(proofModalSnap.expected_wave)}</b></p>
                  <p>Actual: <b>{fmtMmk(proofModalSnap.actual_wave)}</b></p>
                  <p>Variance: <b>{fmtSignedMmk(proofModalSnap.variance_wave)}</b></p>
                </div>
                {proofModalSnap.wave_screenshot_b64 ? (
                  <img src={proofModalSnap.wave_screenshot_b64} alt="WavePay Screenshot" className="w-full max-h-64 object-contain rounded-lg border border-slate-700" />
                ) : (
                  <p className="font-sans text-xs text-slate-500 py-4 text-center">No WavePay screenshot attached</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
