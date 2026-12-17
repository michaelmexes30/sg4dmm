import React, { useState, useEffect, useRef } from 'react';
import { 
  Award, Calendar, Trophy, Sparkles, RefreshCw, Layers, 
  Globe, CheckCircle2, Users, Coins, Flame, AlertCircle, ChevronRight, Crown,
  Medal, Star, Gift, Search
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { apiClient } from '../api/client';

export default function ResultsBoard() {
  const { t, lang, num, formatDigits, formatMoney } = useLanguage();
  const [draws, setDraws] = useState([]);
  const [recentWinners, setRecentWinners] = useState([]);
  const [selectedDrawIndex, setSelectedDrawIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState(null);
  const [winnerTierFilter, setWinnerTierFilter] = useState('ALL');
  const [activeGameResult, setActiveGameResult] = useState('4D'); // '4D' | '2D' | '3D'
  const [results2D, setResults2D] = useState([]);
  const [results3D, setResults3D] = useState([]);
  const [selected2DIndex, setSelected2DIndex] = useState(0);
  const [selected3DIndex, setSelected3DIndex] = useState(0);
  const [search2D, setSearch2D] = useState('');
  const [search3D, setSearch3D] = useState('');
  const [loading2D, setLoading2D] = useState(false);
  const [loading3D, setLoading3D] = useState(false);
  const [live2D, setLive2D] = useState(null);
  const [live2DTickPulse, setLive2DTickPulse] = useState(false);
  const [liveBlink, setLiveBlink] = useState(false);
  const [liveChanged, setLiveChanged] = useState({ set: false, val: false, twod: false });
  const [refreshingLive, setRefreshingLive] = useState(false);
  const prevLiveValuesRef = useRef({ set: null, val: null, twod: null });
  const isLiveActiveRef = useRef(false);
  const liveFetchingRef = useRef(false);
  const liveMountedRef = useRef(false);
  const livePulseTimerRef = useRef(null);
  const liveBlinkCapTimerRef = useRef(null);

  useEffect(() => {
    if (activeGameResult === '2D') {
      load2DResults();
    } else if (activeGameResult === '3D') {
      load3DResults();
    } else if (activeGameResult === '4D' && draws.length > 0) {
      loadDraws();
    }
  }, [activeGameResult]);

  const fetchLiveTick = async (manual = false) => {
    if (liveFetchingRef.current) return;
    liveFetchingRef.current = true;
    if (manual) setRefreshingLive(true);

    const shouldBlink = manual || isLiveActiveRef.current;
    const blinkStartedAt = Date.now();
    if (shouldBlink && liveMountedRef.current) {
      setLiveBlink(true);
      if (liveBlinkCapTimerRef.current) clearTimeout(liveBlinkCapTimerRef.current);
      liveBlinkCapTimerRef.current = setTimeout(() => {
        if (liveMountedRef.current) setLiveBlink(false);
      }, 240);
    }

    try {
      const res = await apiClient.get2DLive();
      if (!liveMountedRef.current || !res) return;

      if (shouldBlink) {
        const elapsed = Date.now() - blinkStartedAt;
        if (elapsed < 160) {
          await new Promise((resolve) => setTimeout(resolve, 160 - elapsed));
        }
        if (!liveMountedRef.current) return;
      }

      if (liveBlinkCapTimerRef.current) {
        clearTimeout(liveBlinkCapTimerRef.current);
        liveBlinkCapTimerRef.current = null;
      }
      setLiveBlink(false);

      const nextSet = res.set_index || '';
      const nextVal = res.set_value || '';
      const nextTwod = res.twod || '--';
      const prev = prevLiveValuesRef.current;
      const changed = {
        set: prev.set !== null && prev.set !== nextSet,
        val: prev.val !== null && prev.val !== nextVal,
        twod: prev.twod !== null && prev.twod !== nextTwod,
      };

      prevLiveValuesRef.current = { set: nextSet, val: nextVal, twod: nextTwod };
      const wasLive = isLiveActiveRef.current;
      const nowLive = Boolean(res.is_live);
      isLiveActiveRef.current = nowLive;
      setLive2D(res);
      if (wasLive && !nowLive) {
        load2DResults();
      }

      if (changed.set || changed.val || changed.twod) {
        setLiveChanged(changed);
        setLive2DTickPulse(true);
        if (livePulseTimerRef.current) clearTimeout(livePulseTimerRef.current);
        livePulseTimerRef.current = setTimeout(() => {
          if (liveMountedRef.current) {
            setLive2DTickPulse(false);
            setLiveChanged({ set: false, val: false, twod: false });
          }
        }, 480);
      }
    } catch (err) {
      console.debug('2D live ticker poll note:', err?.message || err);
    } finally {
      if (liveBlinkCapTimerRef.current) {
        clearTimeout(liveBlinkCapTimerRef.current);
        liveBlinkCapTimerRef.current = null;
      }
      if (liveMountedRef.current) {
        setLiveBlink(false);
      }
      liveFetchingRef.current = false;
      if (manual && liveMountedRef.current) setRefreshingLive(false);
    }
  };

  useEffect(() => {
    if (activeGameResult !== '2D') {
      liveMountedRef.current = false;
      return;
    }
    liveMountedRef.current = true;

    fetchLiveTick();

    const intervalId = setInterval(() => {
      if (!document.hidden) {
        fetchLiveTick();
      }
    }, 1000);

    const handleVisibility = () => {
      if (!document.hidden) {
        fetchLiveTick();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      liveMountedRef.current = false;
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (livePulseTimerRef.current) clearTimeout(livePulseTimerRef.current);
      if (liveBlinkCapTimerRef.current) clearTimeout(liveBlinkCapTimerRef.current);
    };
  }, [activeGameResult]);

  const renderHighlightedSet = (rawSet) => {
    if (!rawSet) return '-';
    const s = String(rawSet).trim();
    const dotIdx = s.lastIndexOf('.');
    if (dotIdx === -1 || dotIdx === s.length - 1) return formatDigits(s);
    const prefix = s.slice(0, s.length - 1);
    const targetDigit = s.slice(s.length - 1);
    return (
      <>
        <span>{formatDigits(prefix)}</span>
        <span className="text-amber-300 font-black underline decoration-amber-400/70 underline-offset-4">
          {formatDigits(targetDigit)}
        </span>
      </>
    );
  };

  const renderHighlightedVal = (rawVal) => {
    if (!rawVal) return '-';
    const s = String(rawVal).trim();
    const dotIdx = s.indexOf('.');
    if (dotIdx <= 0) return formatDigits(s);
    const intPart = s.slice(0, dotIdx);
    const decPart = s.slice(dotIdx);
    const prefix = intPart.slice(0, -1);
    const targetDigit = intPart.slice(-1);
    return (
      <>
        <span>{formatDigits(prefix)}</span>
        <span className="text-amber-300 font-black underline decoration-amber-400/70 underline-offset-4">
          {formatDigits(targetDigit)}
        </span>
        <span>{formatDigits(decPart)}</span>
      </>
    );
  };

  const latest2DFallback = results2D[0] || null;
  const liveDisplayTwod = live2D?.twod ?? latest2DFallback?.winning_number ?? '--';
  const liveDisplaySet = live2D?.set_index ?? latest2DFallback?.set_index ?? null;
  const liveDisplayVal = live2D?.set_value ?? latest2DFallback?.set_value ?? null;
  const is2DLiveActive = Boolean(live2D?.is_live);
  const marketPhase = live2D?.market_phase || 'CLOSED';
  const isResultOutPhase = marketPhase === 'RESULT_OUT' || marketPhase === 'MORNING_RESULT_OUT';
  const livePhaseLabel = is2DLiveActive
    ? (lang === 'mm' ? 'တိုက်ရိုက်ဖွင့်နေသည်' : 'LIVE')
    : marketPhase === 'RESULT_OUT'
    ? (lang === 'mm' ? 'ပေါက်ဂဏန်း ထွက်ပြီးပါပြီ' : 'RESULT ANNOUNCED')
    : marketPhase === 'MORNING_RESULT_OUT'
    ? (lang === 'mm' ? 'မနက်ပိုင်း ပေါက်ဂဏန်း ထွက်ပြီးပါပြီ' : 'MORNING RESULT OUT')
    : (lang === 'mm' ? 'ဈေးကွက် ပိတ်ချိန်' : 'MARKET CLOSED');

  const load2DResults = async () => {
    try {
      setLoading2D(true);
      const res = await apiClient.get2DResults(60);
      setResults2D(res || []);
      setSelected2DIndex(0);
    } catch (err) {
      console.error('Failed to load 2D results:', err);
    } finally {
      setLoading2D(false);
    }
  };

  const load3DResults = async () => {
    try {
      setLoading3D(true);
      const res = await apiClient.get3DResults(30);
      setResults3D(res || []);
      setSelected3DIndex(0);
    } catch (err) {
      console.error('Failed to load 3D results:', err);
    } finally {
      setLoading3D(false);
    }
  };

  useEffect(() => {
    loadDraws();
    loadRecentWinners();
  }, []);

  const loadDraws = async () => {
    try {
      setLoading(true);
      const res = await apiClient.getDraws();
      const completedDraws = (res || []).filter(d => Boolean(d.first_prize));
      setDraws(completedDraws);
      setSelectedDrawIndex(0);
    } catch (err) {
      console.error('Failed to load draws:', err);
    } finally {
      setLoading(false);
    }
  };

  const loadRecentWinners = async () => {
    try {
      const rw = await apiClient.getRecentWinners(20);
      setRecentWinners(rw || []);
    } catch (err) {
      console.error('Failed to load recent winners:', err);
    }
  };

  const handleSyncWithSingaporePools = async () => {
    try {
      setSyncing(true);
      setSyncMessage(null);
      const res = await apiClient.syncSingaporePools();
      if (res && res.message) {
        setSyncMessage(res.message);
      }
      await loadDraws();
      await loadRecentWinners();
    } catch (err) {
      setSyncMessage(err.message || 'Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  const currentDraw = draws[selectedDrawIndex] || null;
  const drawWinners = currentDraw?.winners || [];
  const totalWinnersCount = drawWinners.length;
  const totalDrawPayout = drawWinners.reduce((sum, w) => sum + (w.payout_amount || 0), 0);

  // Filter winners by tier
  const filteredWinners = drawWinners.filter((w) => {
    if (winnerTierFilter === 'ALL') return true;
    if (winnerTierFilter === '1ST') return w.prize_tier === '1st Prize';
    if (winnerTierFilter === '2ND') return w.prize_tier === '2nd Prize';
    if (winnerTierFilter === '3RD') return w.prize_tier === '3rd Prize';
    if (winnerTierFilter === 'STARTER') return w.prize_tier === 'Starter Prize';
    if (winnerTierFilter === 'CONSOLATION') return w.prize_tier === 'Consolation Prize';
    return true;
  });

  const getWinnerTierRank = (tier) => {
    if (!tier) return 99;
    const lower = tier.toLowerCase();
    if (lower.includes('1st') || lower.includes('ပထမ')) return 1;
    if (lower.includes('2nd') || lower.includes('ဒုတိယ')) return 2;
    if (lower.includes('3rd') || lower.includes('တတိယ')) return 3;
    if (lower.includes('starter') || lower.includes('အထူး')) return 4;
    if (lower.includes('consolation') || lower.includes('consolidation') || lower.includes('နှစ်သိမ့်')) return 5;
    return 6;
  };

  // Sort winners strictly by prize tier rank (1st -> 2nd -> 3rd -> Starter -> Consolation),
  // then payout amount descending, then winning number
  const sortedWinners = [...filteredWinners].sort((a, b) => {
    const rankA = getWinnerTierRank(a.prize_tier || a.prize_tier_mm);
    const rankB = getWinnerTierRank(b.prize_tier || b.prize_tier_mm);
    if (rankA !== rankB) return rankA - rankB;
    if ((b.payout_amount || 0) !== (a.payout_amount || 0)) {
      return (b.payout_amount || 0) - (a.payout_amount || 0);
    }
    return String(a.winning_number || '').localeCompare(String(b.winning_number || ''));
  });

  // Check if a specific tier has NIL winner
  const has1stWinner = drawWinners.some(w => w.prize_tier === '1st Prize');
  const has2ndWinner = drawWinners.some(w => w.prize_tier === '2nd Prize');
  const has3rdWinner = drawWinners.some(w => w.prize_tier === '3rd Prize');

  // 2D search & featured 2-card selection
  const q2D = search2D.trim().toLowerCase();
  const filtered2DResults = q2D
    ? results2D.filter((r) =>
        `${r.draw_date || ''} ${r.winning_number || ''} ${r.session_label || ''} ${r.session || ''}`
          .toLowerCase()
          .includes(q2D)
      )
    : results2D;
  const safe2DIndex = filtered2DResults.length > 0 ? Math.min(selected2DIndex, filtered2DResults.length - 1) : 0;
  const current2DDraw = filtered2DResults[safe2DIndex] || null;
  const featured2DCards =
    filtered2DResults.length <= 2
      ? filtered2DResults.map((item, idx) => ({ item, idx }))
      : safe2DIndex >= 2
      ? [
          { item: filtered2DResults[safe2DIndex], idx: safe2DIndex },
          { item: filtered2DResults[0], idx: 0 },
        ]
      : [
          { item: filtered2DResults[0], idx: 0 },
          { item: filtered2DResults[1], idx: 1 },
        ];
  const winners2D = [...(current2DDraw?.winners || [])].sort((a, b) => (b.payout_amount || 0) - (a.payout_amount || 0));
  const total2DWinnerCount = winners2D.length;
  const total2DPayout = winners2D.reduce((sum, w) => sum + (w.payout_amount || 0), 0);
  const recent2DWinnerFeed = results2D.slice(0, 3).flatMap((d) => d.winners || []).slice(0, 18);

  // 3D search & featured 2-card selection
  const q3D = search3D.trim().toLowerCase();
  const filtered3DResults = q3D
    ? results3D.filter((r) =>
        `${r.draw_date || ''} ${r.winning_number || ''} ${r.thai_first_prize || ''}`
          .toLowerCase()
          .includes(q3D)
      )
    : results3D;
  const safe3DIndex = filtered3DResults.length > 0 ? Math.min(selected3DIndex, filtered3DResults.length - 1) : 0;
  const current3DDraw = filtered3DResults[safe3DIndex] || null;
  const featured3DCards =
    filtered3DResults.length <= 2
      ? filtered3DResults.map((item, idx) => ({ item, idx }))
      : safe3DIndex >= 2
      ? [
          { item: filtered3DResults[safe3DIndex], idx: safe3DIndex },
          { item: filtered3DResults[0], idx: 0 },
        ]
      : [
          { item: filtered3DResults[0], idx: 0 },
          { item: filtered3DResults[1], idx: 1 },
        ];
  const winners3D = [...(current3DDraw?.winners || [])].sort((a, b) => (b.payout_amount || 0) - (a.payout_amount || 0));
  const total3DWinnerCount = winners3D.length;
  const total3DPayout = winners3D.reduce((sum, w) => sum + (w.payout_amount || 0), 0);
  const recent3DWinnerFeed = results3D.slice(0, 3).flatMap((d) => d.winners || []).slice(0, 15);

  const renderGrandWinnersShowcase = (winnersList, theme = 'gold') => {
    if (!winnersList || winnersList.length === 0) return null;
    const champion = winnersList[0];
    const rankedRest = winnersList.slice(1);

    const themeMap = {
      gold: {
        heroCard: 'first-prize-radiant-card border-2 border-yellow-400 shadow-gold-lg',
        heroBadge: 'first-prize-shimmer-badge text-amber-950 border-amber-300',
        heroNum: 'text-yellow-300 drop-shadow-[0_0_16px_rgba(255,215,0,0.75)]',
        heroMoney: 'text-green-300 drop-shadow-[0_0_10px_rgba(74,222,128,0.65)]',
        rowHover: 'hover:border-gold-500/60',
        numPill: 'bg-gold-500/15 text-gold-300 border-gold-500/40',
        tierText: 'text-gold-300',
      },
      emerald: {
        heroCard: 'bg-gradient-to-br from-emerald-950/85 via-[#07261c] to-amber-950/35 border-2 border-emerald-400 shadow-xl shadow-emerald-950/60',
        heroBadge: 'bg-gradient-to-r from-emerald-400 via-teal-300 to-amber-300 text-slate-950 border-emerald-200',
        heroNum: 'text-emerald-300 drop-shadow-[0_0_14px_rgba(52,211,153,0.75)]',
        heroMoney: 'text-emerald-300 drop-shadow-[0_0_10px_rgba(52,211,153,0.6)]',
        rowHover: 'hover:border-emerald-400/60',
        numPill: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
        tierText: 'text-emerald-300',
      },
      purple: {
        heroCard: 'bg-gradient-to-br from-purple-950/90 via-[#1f0a35] to-amber-950/35 border-2 border-purple-400 shadow-xl shadow-purple-950/60',
        heroBadge: 'bg-gradient-to-r from-purple-400 via-fuchsia-300 to-amber-300 text-slate-950 border-purple-200',
        heroNum: 'text-purple-200 drop-shadow-[0_0_14px_rgba(192,132,252,0.8)]',
        heroMoney: 'text-green-300 drop-shadow-[0_0_10px_rgba(74,222,128,0.6)]',
        rowHover: 'hover:border-purple-400/60',
        numPill: 'bg-purple-500/15 text-purple-300 border-purple-500/40',
        tierText: 'text-purple-300',
      },
    };
    const st = themeMap[theme] || themeMap.gold;

    return (
      <div className="space-y-3 pt-2">
        {/* #1 Champion Hero Spotlight Card */}
        <div className={`rounded-2xl p-4 sm:p-5 relative overflow-hidden ${st.heroCard}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`inline-flex items-center gap-1.5 text-[11px] font-black uppercase px-3 py-1 rounded-full border shadow-md ${st.heroBadge}`}>
                <Crown className="w-3.5 h-3.5" />
                <span>{lang === 'mm' ? '#၁ အမြင့်ဆုံး ကံထူးရှင်' : '#1 CHAMPION WINNER'}</span>
              </span>
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-dark-bg/80 border border-white/15 text-white">
                {lang === 'mm' ? champion.prize_tier_mm : champion.prize_tier}
              </span>
              {champion.is_simulated === false && (
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-500/25 border border-emerald-400 text-emerald-200">
                  ✓ VERIFIED
                </span>
              )}
            </div>
            <span className="text-xs font-mono text-gray-300">{champion.masked_phone}</span>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-amber-300 shrink-0 animate-pulse" />
                <span className="text-lg sm:text-xl font-black text-white truncate">
                  {champion.masked_name}
                </span>
              </div>
              <div className="mt-2 inline-flex items-center gap-2 px-3 py-1 rounded-xl bg-dark-bg/75 border border-white/10">
                <span className="text-[11px] text-gray-300">{t('winnerTicketNumber')}:</span>
                <span className={`text-xl sm:text-2xl prize-num-display tracking-widest ${st.heroNum}`}>
                  {formatDigits(champion.winning_number)}
                </span>
              </div>
            </div>

            <div className="sm:text-right bg-dark-bg/65 sm:bg-transparent p-3 sm:p-0 rounded-xl border sm:border-0 border-white/10">
              <span className="text-[11px] text-gray-300 uppercase tracking-wider font-bold block">
                {t('winnerWonAmount')}
              </span>
              <span className={`text-2xl sm:text-3xl font-black font-mono ${st.heroMoney}`}>
                +{formatMoney(champion.payout_amount)}
              </span>
            </div>
          </div>
        </div>

        {/* Ranked Winners List (#2 .. #N) */}
        {rankedRest.length > 0 && (
          <div className="divide-y divide-white/10 rounded-2xl bg-dark-bg/75 border border-white/10 overflow-hidden">
            {rankedRest.map((w, idx) => {
              const rank = idx + 2;
              const rankBadgeClass =
                rank === 2
                  ? 'bg-gradient-to-br from-slate-200 to-slate-400 text-slate-950 border-slate-100 shadow-sm'
                  : rank === 3
                  ? 'bg-gradient-to-br from-amber-500 to-orange-700 text-white border-amber-300/70 shadow-sm'
                  : 'bg-dark-card text-gray-300 border-white/15';

              return (
                <div
                  key={`${rank}-${w.masked_phone}-${w.winning_number}-${idx}`}
                  className={`px-3.5 py-3 sm:px-4 flex items-center justify-between gap-3 transition-colors hover:bg-white/[0.03] ${st.rowHover}`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full border text-xs font-black font-mono flex items-center justify-center shrink-0 ${rankBadgeClass}`}
                    >
                      #{num(rank)}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs sm:text-sm font-extrabold text-white truncate">
                          {w.masked_name}
                        </span>
                        {w.is_simulated === false && (
                          <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-emerald-500/20 border border-emerald-400/60 text-emerald-300">
                            ✓
                          </span>
                        )}
                        <span className={`text-[10px] font-bold ${st.tierText}`}>
                          • {lang === 'mm' ? w.prize_tier_mm : w.prize_tier}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 text-[11px] text-gray-400 font-mono">
                        <span>{w.masked_phone}</span>
                        <span className={`px-1.5 py-0.2 rounded border text-[11px] font-bold tracking-wider ${st.numPill}`}>
                          {formatDigits(w.winning_number)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <span className="text-xs sm:text-sm font-black font-mono text-emerald-400 block">
                      +{formatMoney(w.payout_amount)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-10 sm:pb-6">

      {/* Game Results Selector Bar: 4D (Gold), 2D (Emerald), 3D (Purple) */}
      <div className="bg-dark-card/90 backdrop-blur-xl border border-dark-border p-1.5 sm:p-2 rounded-3xl shadow-xl flex items-center justify-between gap-1.5 sm:gap-2">
        <button
          onClick={() => setActiveGameResult('4D')}
          className={`flex-1 py-3 px-3 rounded-2xl flex items-center justify-center gap-2 transition-all cursor-pointer relative overflow-hidden ${
            activeGameResult === '4D'
              ? 'bg-gradient-to-r from-amber-500 via-gold-400 to-amber-600 text-dark-bg font-black shadow-lg shadow-amber-500/30 scale-[1.01] border border-amber-300'
              : 'bg-dark-bg/60 text-slate-400 hover:text-amber-300 hover:bg-dark-card border border-slate-800'
          }`}
        >
          <span className="text-base sm:text-lg">🦚</span>
          <div className="text-left leading-tight">
            <span className="block text-xs sm:text-sm font-black tracking-wide">Singapore 4D</span>
            <span className={`text-[9px] sm:text-[10px] font-bold block ${activeGameResult === '4D' ? 'text-black/80' : 'text-amber-400/80'}`}>
              {lang === 'mm' ? '၄လုံးထီ ပေါက်စဉ်' : '4D Results'}
            </span>
          </div>
        </button>

        <button
          onClick={() => setActiveGameResult('2D')}
          className={`flex-1 py-3 px-3 rounded-2xl flex items-center justify-center gap-2 transition-all cursor-pointer relative overflow-hidden ${
            activeGameResult === '2D'
              ? 'bg-gradient-to-r from-emerald-500 via-teal-400 to-emerald-600 text-dark-bg font-black shadow-lg shadow-emerald-500/30 scale-[1.01] border border-emerald-300'
              : 'bg-dark-bg/60 text-slate-400 hover:text-emerald-300 hover:bg-dark-card border border-slate-800'
          }`}
        >
          <span className="text-base sm:text-lg">📈</span>
          <div className="text-left leading-tight">
            <span className="block text-xs sm:text-sm font-black tracking-wide">Thai 2D (SET)</span>
            <span className={`text-[9px] sm:text-[10px] font-bold block ${activeGameResult === '2D' ? 'text-black/80' : 'text-emerald-400/80'}`}>
              {lang === 'mm' ? 'ထိုင်း ၂ လုံးထီ ပေါက်စဉ်' : '2D Results'}
            </span>
          </div>
        </button>

        <button
          onClick={() => setActiveGameResult('3D')}
          className={`flex-1 py-3 px-3 rounded-2xl flex items-center justify-center gap-2 transition-all cursor-pointer relative overflow-hidden ${
            activeGameResult === '3D'
              ? 'bg-gradient-to-r from-purple-600 via-fuchsia-500 to-purple-700 text-white font-black shadow-lg shadow-purple-600/30 scale-[1.01] border border-purple-300'
              : 'bg-dark-bg/60 text-slate-400 hover:text-purple-300 hover:bg-dark-card border border-slate-800'
          }`}
        >
          <span className="text-base sm:text-lg">🎲</span>
          <div className="text-left leading-tight">
            <span className="block text-xs sm:text-sm font-black tracking-wide">Thai 3D (Gov)</span>
            <span className={`text-[9px] sm:text-[10px] font-bold block ${activeGameResult === '3D' ? 'text-purple-200' : 'text-purple-400/80'}`}>
              {lang === 'mm' ? 'ထိုင်း ၃ လုံးထီ ပေါက်စဉ်' : '3D Results'}
            </span>
          </div>
        </button>
      </div>

      {/* 2D Results View (Emerald Green Theme) */}
      {activeGameResult === '2D' && (
        <div className="space-y-5">
          {/* Live 2D Winners Ticker Banner */}
          {recent2DWinnerFeed.length > 0 && (
            <div className="bg-gradient-to-r from-emerald-950 via-dark-card to-emerald-950 border border-emerald-500/50 rounded-xl p-2 overflow-hidden flex items-center space-x-3 text-xs shadow-lg relative">
              <span className="shrink-0 z-10 flex items-center space-x-1 font-extrabold text-emerald-300 uppercase tracking-wider text-[11px] bg-gradient-to-r from-emerald-900 to-teal-950 px-2.5 py-1 rounded-lg border border-emerald-400/70 shadow-md">
                <Flame className="w-3.5 h-3.5 text-emerald-300 animate-pulse" />
                <span>{t('recentWinnersTicker')}</span>
              </span>
              <div className="overflow-hidden w-full relative flex-1">
                <div className="animate-marquee-slow flex items-center space-x-4 text-gray-200 font-mono text-[11px]">
                  {[...recent2DWinnerFeed, ...recent2DWinnerFeed].map((rw, idx) => (
                    <span
                      key={idx}
                      className="flex items-center space-x-2 shrink-0 px-3 py-1 rounded-lg border bg-dark-bg/90 border-emerald-800/60"
                    >
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-black text-[10px]">
                        2D: {formatDigits(rw.winning_number)}
                      </span>
                      <span className="font-bold text-white">{rw.masked_name}</span>
                      <span className="text-emerald-400 font-extrabold">+{formatMoney(rw.payout_amount)}</span>
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Live 2D Real-Time Ticker Card (Compact & 1s Live) */}
          <div className="rounded-2xl bg-gradient-to-br from-[#062b1f] via-[#071c15] to-dark-card border border-emerald-500/50 shadow-lg shadow-emerald-950/50 px-3.5 py-2.5 sm:px-4 sm:py-3 relative overflow-hidden">
            <div className="pointer-events-none absolute -top-12 -right-12 w-32 h-32 rounded-full bg-emerald-500/10 blur-2xl" />
            <div className="pointer-events-none absolute -bottom-12 -left-12 w-32 h-32 rounded-full bg-amber-400/10 blur-2xl" />

            {/* Slim Card Header */}
            <div className="relative flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-emerald-800/40">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-xs sm:text-sm font-black text-white tracking-tight">
                  {lang === 'mm' ? '2D တိုက်ရိုက် ထွက်ဂဏန်း' : '2D Live Result'}
                </h3>
                {/* Pulsing Green Indicator while Live, Gold when Result Out */}
                <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
                  {is2DLiveActive && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  )}
                  <span
                    className={`relative inline-flex rounded-full h-2.5 w-2.5 border ${
                      is2DLiveActive
                        ? 'bg-emerald-400 border-emerald-200 shadow-[0_0_8px_rgba(52,211,153,0.9)]'
                        : isResultOutPhase
                        ? 'bg-amber-400 border-amber-200 shadow-[0_0_8px_rgba(251,191,36,0.75)]'
                        : 'bg-slate-500 border-slate-300'
                    }`}
                  />
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider border ${
                    is2DLiveActive
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/70 shadow-sm shadow-emerald-950/60'
                      : isResultOutPhase
                      ? 'bg-amber-500/20 text-amber-300 border-amber-400/60'
                      : 'bg-slate-800/80 text-slate-300 border-slate-600/60'
                  }`}
                >
                  {livePhaseLabel}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <div className="text-[10px] font-mono text-emerald-300/85 bg-dark-bg/70 px-2 py-0.5 rounded-md border border-emerald-700/40">
                  <span className="text-emerald-100 font-semibold">
                    {formatDigits(
                      live2D?.updated_at_mmt
                        ? live2D.updated_at_mmt.replace(/^\d{4}-\d{2}-\d{2}\s+/, '')
                        : '--'
                    )}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => fetchLiveTick(true)}
                  className="p-1 rounded-md bg-emerald-950/80 border border-emerald-600/40 text-emerald-300 hover:text-white transition-colors cursor-pointer"
                  title={lang === 'mm' ? 'ပြန်စစ်မည်' : 'Refresh Live 2D'}
                >
                  <RefreshCw className={`w-3 h-3 ${refreshingLive ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {/* Compact SET / VAL + Result Row */}
            <div className="relative pt-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="grid grid-cols-2 gap-2 flex-1">
                <div
                  className={`bg-dark-bg/85 border rounded-xl px-3 py-1.5 shadow-inner transition-colors duration-200 ${
                    liveChanged.set ? 'border-amber-400/70' : 'border-emerald-500/30'
                  }`}
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400/80 block">
                    SET
                  </span>
                  <div
                    className={`text-sm sm:text-base font-mono font-extrabold tracking-wide break-all transition-all duration-150 ${
                      liveBlink
                        ? 'opacity-20 scale-[0.97] text-white'
                        : liveChanged.set
                        ? 'opacity-100 scale-[1.03] text-amber-200'
                        : 'opacity-100 text-white'
                    }`}
                  >
                    {renderHighlightedSet(liveDisplaySet)}
                  </div>
                </div>

                <div
                  className={`bg-dark-bg/85 border rounded-xl px-3 py-1.5 shadow-inner transition-colors duration-200 ${
                    liveChanged.val ? 'border-amber-400/70' : 'border-emerald-500/30'
                  }`}
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400/80 block">
                    VAL
                  </span>
                  <div
                    className={`text-sm sm:text-base font-mono font-extrabold tracking-wide break-all transition-all duration-150 ${
                      liveBlink
                        ? 'opacity-20 scale-[0.97] text-white'
                        : liveChanged.val
                        ? 'opacity-100 scale-[1.03] text-amber-200'
                        : 'opacity-100 text-white'
                    }`}
                  >
                    {renderHighlightedVal(liveDisplayVal)}
                  </div>
                </div>
              </div>

              <div
                className={`bg-gradient-to-br from-emerald-950/90 via-[#062419] to-dark-bg border rounded-xl px-3.5 py-1 flex items-center justify-between sm:justify-center gap-3 shrink-0 transition-all duration-200 ${
                  liveChanged.twod || live2DTickPulse
                    ? 'border-amber-300 shadow-[0_0_18px_rgba(251,191,36,0.35)] scale-[1.02]'
                    : 'border-emerald-400/50 shadow-md shadow-emerald-950/60'
                }`}
              >
                <div className="text-left">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-300/90 block">
                    {lang === 'mm' ? 'ထွက်ဂဏန်း' : 'Result'}
                  </span>
                  <span className="text-[9px] font-mono text-emerald-400/75 block">
                    {is2DLiveActive
                      ? (lang === 'mm' ? 'တိုက်ရိုက်' : 'Live')
                      : isResultOutPhase
                      ? (lang === 'mm' ? 'ထွက်ပြီး' : 'Settled')
                      : (lang === 'mm' ? 'နောက်ဆုံး' : 'Latest')}
                  </span>
                </div>
                <div
                  className={`text-2xl sm:text-3xl prize-num-display tracking-wider text-transparent bg-clip-text bg-gradient-to-b from-amber-200 via-emerald-300 to-teal-400 transition-all duration-150 ${
                    liveBlink
                      ? 'opacity-15 scale-90'
                      : liveChanged.twod
                      ? 'opacity-100 scale-110 brightness-125'
                      : 'opacity-100'
                  }`}
                >
                  {formatDigits(liveDisplayTwod)}
                </div>
              </div>
            </div>

            {/* Ultra-Slim Today Sessions Strip */}
            <div className="relative mt-2 pt-2 border-t border-emerald-800/35 flex items-center justify-between gap-2 text-[11px]">
              <div className="flex-1 flex items-center justify-between px-2.5 py-1 rounded-lg bg-dark-bg/70 border border-emerald-800/50">
                <span className="text-emerald-300/85 font-bold">
                  {lang === 'mm' ? 'မနက် ၁၂:၀၁' : '12:01 PM'}
                </span>
                <span className="font-mono font-black text-xs text-amber-300">
                  {formatDigits(live2D?.today_morning?.winning_number || '--')}
                </span>
              </div>
              <div className="flex-1 flex items-center justify-between px-2.5 py-1 rounded-lg bg-dark-bg/70 border border-emerald-800/50">
                <span className="text-emerald-300/85 font-bold">
                  {lang === 'mm' ? 'ညနေ ၀၄:၃၀' : '04:30 PM'}
                </span>
                <span className="font-mono font-black text-xs text-amber-300">
                  {formatDigits(live2D?.today_evening?.winning_number || '--')}
                </span>
              </div>
            </div>
          </div>

          {/* 2D Header Banner with Draw History Dropdown + Search */}
          <div className="rounded-3xl bg-gradient-to-br from-emerald-950 via-[#062419] to-dark-bg border border-emerald-500/40 p-5 sm:p-6 shadow-xl shadow-emerald-950/40 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 text-emerald-300 border border-emerald-400/50 flex items-center justify-center font-black text-xl font-mono shrink-0">
                  2D
                </div>
                <div>
                  <h3 className="text-lg font-black text-white">
                    {lang === 'mm' ? 'Thai 2D Official Results (ထိုင်း ၂ လုံးထီ ပေါက်စဉ်)' : 'Thai 2D Official Results'}
                  </h3>
                  <p className="text-xs text-emerald-400/85 mt-0.5">
                    {lang === 'mm'
                      ? 'မနက် ၁၂:၀၁ / ညနေ ၀၄:၃၀ • ရက်စွဲ/ဂဏန်း ရွေးချယ် ရှာဖွေနိုင်ပါသည်'
                      : 'Morning 12:01 PM & Evening 04:30 PM • Select or search historical draws'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 sm:flex-initial">
                  <Search className="w-3.5 h-3.5 text-emerald-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={search2D}
                    onChange={(e) => {
                      setSearch2D(e.target.value);
                      setSelected2DIndex(0);
                    }}
                    placeholder={lang === 'mm' ? 'ရက်စွဲ / ဂဏန်း ရှာရန်...' : 'Search date or 2D...'}
                    className="w-full sm:w-44 bg-dark-card border border-emerald-600/50 text-emerald-100 placeholder-emerald-400/50 text-xs font-medium rounded-xl pl-8 pr-3 py-2 focus:outline-none focus:border-emerald-400"
                  />
                </div>

                {filtered2DResults.length > 0 && (
                  <select
                    value={safe2DIndex}
                    onChange={(e) => setSelected2DIndex(Number(e.target.value))}
                    className="bg-dark-card border border-emerald-600/60 text-emerald-200 text-xs font-bold rounded-xl px-3 py-2 focus:outline-none focus:border-emerald-400 max-w-full"
                  >
                    {filtered2DResults.map((r, idx) => (
                      <option key={r.id} value={idx}>
                        {formatDigits(r.draw_date)} • {r.session === 'morning' ? (lang === 'mm' ? 'မနက်' : 'AM') : (lang === 'mm' ? 'ညနေ' : 'PM')} — {formatDigits(r.winning_number || '--')}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  onClick={load2DResults}
                  className="p-2.5 rounded-xl bg-emerald-950 border border-emerald-500/40 text-emerald-300 hover:text-white transition-colors cursor-pointer"
                  title="Refresh 2D Results"
                >
                  <RefreshCw className={`w-4 h-4 ${loading2D ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>
          </div>

          {/* 2 Grand Featured 2D Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {loading2D && results2D.length === 0 ? (
              <div className="col-span-full py-12 text-center text-emerald-400 font-mono">
                <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2" />
                2D Results Loading...
              </div>
            ) : featured2DCards.length === 0 ? (
              <div className="col-span-full py-12 text-center text-slate-400 text-xs bg-dark-card rounded-2xl border border-emerald-900/40">
                {q2D
                  ? (lang === 'mm' ? 'ရှာဖွေထားသော 2D ပေါက်စဉ် မတွေ့ပါ' : 'No matching 2D results found')
                  : (lang === 'mm' ? 'ထွက်ရှိထားသော 2D ပေါက်စဉ်များ မရှိသေးပါ' : 'No 2D results available yet')}
              </div>
            ) : (
              featured2DCards.map(({ item: res, idx }) => {
                const isSelected = idx === safe2DIndex;
                const wCount = res.total_winners_count ?? (res.winners?.length || 0);
                const cardPayout = (res.winners || []).reduce((s, w) => s + (w.payout_amount || 0), 0);
                return (
                  <button
                    type="button"
                    key={res.id}
                    onClick={() => setSelected2DIndex(idx)}
                    className={`text-left rounded-3xl p-5 sm:p-6 space-y-4 transition-all cursor-pointer relative overflow-hidden ${
                      isSelected
                        ? 'bg-gradient-to-br from-emerald-950/90 via-[#07261c] to-teal-950/60 border-2 border-emerald-400 shadow-xl shadow-emerald-500/20 scale-[1.01]'
                        : 'bg-gradient-to-br from-dark-card to-dark-bg border border-emerald-500/30 hover:border-emerald-400/70 shadow-lg'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-emerald-800/50">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-black text-white text-sm">{formatDigits(res.draw_date)}</span>
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                          res.session === 'morning'
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                            : 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40'
                        }`}>
                          {res.session_label}
                        </span>
                      </div>
                      {isSelected && (
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-400 text-slate-950 text-[10px] font-black uppercase tracking-wider">
                          {lang === 'mm' ? 'ရွေးချယ်ထား' : 'SELECTED'}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-4">
                      <div className="space-y-2">
                        <div className="text-xs font-mono text-slate-300">
                          SET Index: <strong className="text-white">{res.set_index || '-'}</strong>
                        </div>
                        <div className="text-xs font-mono text-slate-300">
                          SET Value: <strong className="text-white">{res.set_value || '-'}</strong>
                        </div>
                        <div className="flex items-center gap-2 pt-1 flex-wrap">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 text-[10px] font-bold">
                            <Trophy className="w-3 h-3 text-amber-300" />
                            {num(wCount)} {lang === 'mm' ? 'ဦး' : 'Winners'}
                          </span>
                          {cardPayout > 0 && (
                            <span className="text-[11px] font-mono font-bold text-green-400">
                              +{formatMoney(cardPayout)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="text-center shrink-0">
                        <span className="text-[10px] text-emerald-300/90 font-bold block mb-1">
                          {lang === 'mm' ? 'ထွက်ဂဏန်း' : 'WINNING 2D'}
                        </span>
                        <div className="min-w-[5.25rem] px-4 py-1.5 rounded-2xl bg-gradient-to-tr from-emerald-500 via-teal-400 to-emerald-300 text-slate-950 text-4xl sm:text-5xl prize-num-display flex items-center justify-center shadow-lg shadow-emerald-950/70 tracking-wider">
                          {formatDigits(res.winning_number || '--')}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* 2D Official Grand Winners Showcase */}
          {current2DDraw && winners2D.length > 0 && (
            <div className="rounded-2xl bg-gradient-to-b from-emerald-950/35 via-dark-card/95 to-dark-bg p-4 sm:p-6 border-2 border-emerald-500/50 shadow-xl shadow-emerald-950/30 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-emerald-900/50">
                <div>
                  <h3 className="text-lg font-black text-white flex items-center space-x-2">
                    <Trophy className="w-5 h-5 text-emerald-400" />
                    <span className="text-emerald-300">
                      {lang === 'mm' ? '2D ကံထူးရှင်များ စာရင်း' : 'Official 2D Winners'}
                    </span>
                  </h3>
                  <p className="text-xs text-emerald-400/80 mt-0.5">
                    {formatDigits(current2DDraw.draw_date)} • {current2DDraw.session_label} • {lang === 'mm' ? 'ထွက်ဂဏန်း' : 'Result'}{' '}
                    <strong className="text-white font-mono">{formatDigits(current2DDraw.winning_number)}</strong>
                  </p>
                </div>

                <div className="flex items-center space-x-3">
                  <div className="px-3 py-1.5 rounded-xl bg-dark-bg border border-emerald-700/60 text-right">
                    <span className="text-[10px] text-gray-400 uppercase font-semibold block">{t('totalWinnersLabel')}</span>
                    <span className="font-mono font-black text-emerald-300 text-sm">
                      {num(total2DWinnerCount)} {lang === 'mm' ? 'ဦး' : 'Winners'}
                    </span>
                  </div>
                  <div className="px-3 py-1.5 rounded-xl bg-dark-bg border border-emerald-700/60 text-right">
                    <span className="text-[10px] text-gray-400 uppercase font-semibold block">{t('totalPaidOutLabel')}</span>
                    <span className="font-mono font-black text-green-400 text-sm">
                      {formatMoney(total2DPayout)}
                    </span>
                  </div>
                </div>
              </div>

              {renderGrandWinnersShowcase(winners2D, 'emerald')}
            </div>
          )}
        </div>
      )}

      {/* 3D Results View (Purple Theme) */}
      {activeGameResult === '3D' && (
        <div className="space-y-5">
          {/* Live 3D Winners Ticker Banner */}
          {recent3DWinnerFeed.length > 0 && (
            <div className="bg-gradient-to-r from-purple-950 via-dark-card to-purple-950 border border-purple-500/50 rounded-xl p-2 overflow-hidden flex items-center space-x-3 text-xs shadow-lg relative">
              <span className="shrink-0 z-10 flex items-center space-x-1 font-extrabold text-purple-300 uppercase tracking-wider text-[11px] bg-gradient-to-r from-purple-900 to-fuchsia-950 px-2.5 py-1 rounded-lg border border-purple-400/70 shadow-md">
                <Flame className="w-3.5 h-3.5 text-fuchsia-300 animate-pulse" />
                <span>{t('recentWinnersTicker')}</span>
              </span>
              <div className="overflow-hidden w-full relative flex-1">
                <div className="animate-marquee-slow flex items-center space-x-4 text-gray-200 font-mono text-[11px]">
                  {[...recent3DWinnerFeed, ...recent3DWinnerFeed].map((rw, idx) => (
                    <span
                      key={idx}
                      className="flex items-center space-x-2 shrink-0 px-3 py-1 rounded-lg border bg-dark-bg/90 border-purple-800/60"
                    >
                      <span className="px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 font-black text-[10px]">
                        3D: {formatDigits(rw.winning_number)}
                      </span>
                      <span className="font-bold text-white">{rw.masked_name}</span>
                      <span className="text-green-400 font-extrabold">+{formatMoney(rw.payout_amount)}</span>
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 3D Header Banner with Draw History Dropdown + Search */}
          <div className="rounded-3xl bg-gradient-to-br from-purple-950 via-[#1c082e] to-dark-bg border border-purple-500/40 p-5 sm:p-6 shadow-xl shadow-purple-950/40 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-purple-500/20 text-purple-300 border border-purple-400/50 flex items-center justify-center font-black text-xl font-mono shrink-0">
                  3D
                </div>
                <div>
                  <h3 className="text-lg font-black text-white">
                    {lang === 'mm' ? 'Thai 3D Official Results (ထိုင်း ၃ လုံးထီ ပေါက်စဉ်)' : 'Thai 3D Official Results'}
                  </h3>
                  <p className="text-xs text-purple-400/85 mt-0.5">
                    {lang === 'mm'
                      ? 'လစဉ် ၁ ရက် / ၁၆ ရက် ၀၃:၃၀ PM • ရက်စွဲ/ဂဏန်း ရွေးချယ် ရှာဖွေနိုင်ပါသည်'
                      : '1st & 16th at 03:30 PM MMT • Select or search historical draws'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 sm:flex-initial">
                  <Search className="w-3.5 h-3.5 text-purple-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={search3D}
                    onChange={(e) => {
                      setSearch3D(e.target.value);
                      setSelected3DIndex(0);
                    }}
                    placeholder={lang === 'mm' ? 'ရက်စွဲ / ဂဏန်း ရှာရန်...' : 'Search date or 3D...'}
                    className="w-full sm:w-44 bg-dark-card border border-purple-600/50 text-purple-100 placeholder-purple-400/50 text-xs font-medium rounded-xl pl-8 pr-3 py-2 focus:outline-none focus:border-purple-400"
                  />
                </div>

                {filtered3DResults.length > 0 && (
                  <select
                    value={safe3DIndex}
                    onChange={(e) => setSelected3DIndex(Number(e.target.value))}
                    className="bg-dark-card border border-purple-600/60 text-purple-200 text-xs font-bold rounded-xl px-3 py-2 focus:outline-none focus:border-purple-400 max-w-full"
                  >
                    {filtered3DResults.map((r, idx) => (
                      <option key={r.id} value={idx}>
                        {formatDigits(r.draw_date)} • 3D {formatDigits(r.winning_number || '---')}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  onClick={load3DResults}
                  className="p-2.5 rounded-xl bg-purple-950 border border-purple-500/40 text-purple-300 hover:text-white transition-colors cursor-pointer"
                  title="Refresh 3D Results"
                >
                  <RefreshCw className={`w-4 h-4 ${loading3D ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>
          </div>

          {/* 2 Grand Featured 3D Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {loading3D && results3D.length === 0 ? (
              <div className="col-span-full py-12 text-center text-purple-400 font-mono">
                <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2" />
                3D Results Loading...
              </div>
            ) : featured3DCards.length === 0 ? (
              <div className="col-span-full py-12 text-center text-slate-400 text-xs bg-dark-card rounded-2xl border border-purple-900/40">
                {q3D
                  ? (lang === 'mm' ? 'ရှာဖွေထားသော 3D ပေါက်စဉ် မတွေ့ပါ' : 'No matching 3D results found')
                  : (lang === 'mm' ? 'ထွက်ရှိထားသော 3D ပေါက်စဉ်များ မရှိသေးပါ' : 'No 3D results available yet')}
              </div>
            ) : (
              featured3DCards.map(({ item: res, idx }) => {
                const isSelected = idx === safe3DIndex;
                const wCount = res.total_winners_count ?? (res.winners?.length || 0);
                const cardPayout = (res.winners || []).reduce((s, w) => s + (w.payout_amount || 0), 0);
                return (
                  <button
                    type="button"
                    key={res.id}
                    onClick={() => setSelected3DIndex(idx)}
                    className={`text-left rounded-3xl p-5 sm:p-6 space-y-4 transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-gradient-to-br from-purple-950/90 via-[#1c082e] to-fuchsia-950/55 border-2 border-purple-400 shadow-xl shadow-purple-500/25 scale-[1.01]'
                        : 'bg-dark-card border border-purple-500/30 hover:border-purple-400/70 shadow-lg shadow-purple-950/20'
                    }`}
                  >
                    <div className="flex items-center justify-between pb-3 border-b border-purple-900/40 gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-black text-white text-sm">{formatDigits(res.draw_date)}</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/20 text-purple-300 border border-purple-500/40">
                          {res.draw_time_mmt}
                        </span>
                      </div>
                      {isSelected && (
                        <span className="px-2.5 py-0.5 rounded-full bg-purple-400 text-slate-950 text-[10px] font-black uppercase tracking-wider">
                          {lang === 'mm' ? 'ရွေးချယ်ထား' : 'SELECTED'}
                        </span>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <span className="text-[11px] text-slate-400 block">
                        {lang === 'mm' ? 'ထိုင်း ပထမဆုကြီး (၆ လုံး):' : 'Thai 1st Prize (6 Digits):'}
                      </span>
                      <div className="text-xl font-mono font-bold leading-[1.5] text-slate-200 tracking-widest bg-slate-950 px-2 py-2 rounded-xl text-center border border-slate-800">
                        {formatDigits(res.thai_first_prize || '------')}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-purple-900/40 flex items-center justify-between gap-3">
                      <div className="space-y-1">
                        <span className="text-xs text-purple-300 font-bold block">
                          {lang === 'mm' ? '3D အမြီး ၃ လုံး ထွက်ဂဏန်း' : '3D Winning Last 3 Digits'}
                        </span>
                        <span className="text-[11px] text-slate-400 block">
                          {lang === 'mm' ? 'တည့် ၇၀၀ ဆ • အာ ၁၀ ဆ' : '700x Straight • 10x Tote'}
                        </span>
                        <div className="flex items-center gap-2 pt-0.5 flex-wrap">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-200 border border-purple-400/40 text-[10px] font-bold">
                            <Trophy className="w-2.5 h-2.5 text-amber-300" />
                            {num(wCount)} {lang === 'mm' ? 'ဦး' : 'Winners'}
                          </span>
                          {cardPayout > 0 && (
                            <span className="text-[11px] font-mono font-bold text-green-400">
                              +{formatMoney(cardPayout)}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="px-4 py-2 rounded-2xl bg-gradient-to-tr from-purple-600 to-fuchsia-500 text-white text-4xl sm:text-5xl prize-num-display shadow-lg shadow-purple-950 tracking-widest shrink-0">
                        {formatDigits(res.winning_number || '---')}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* 3D Official Grand Winners Showcase */}
          {current3DDraw && winners3D.length > 0 && (
            <div className="rounded-2xl bg-gradient-to-b from-purple-950/35 via-dark-card/95 to-dark-bg p-4 sm:p-6 border-2 border-purple-500/50 shadow-xl shadow-purple-950/30 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-purple-900/50">
                <div>
                  <h3 className="text-lg font-black text-white flex items-center space-x-2">
                    <Trophy className="w-5 h-5 text-purple-300" />
                    <span className="text-purple-300">
                      {lang === 'mm' ? '3D ကံထူးရှင်များ စာရင်း' : 'Official 3D Winners'}
                    </span>
                  </h3>
                  <p className="text-xs text-purple-300/80 mt-0.5">
                    {formatDigits(current3DDraw.draw_date)} • 1st Prize {formatDigits(current3DDraw.thai_first_prize || '------')} • 3D{' '}
                    <strong className="text-white font-mono">{formatDigits(current3DDraw.winning_number)}</strong>
                  </p>
                </div>

                <div className="flex items-center space-x-3">
                  <div className="px-3 py-1.5 rounded-xl bg-dark-bg border border-purple-700/60 text-right">
                    <span className="text-[10px] text-gray-400 uppercase font-semibold block">{t('totalWinnersLabel')}</span>
                    <span className="font-mono font-black text-purple-300 text-sm">
                      {num(total3DWinnerCount)} {lang === 'mm' ? 'ဦး' : 'Winners'}
                    </span>
                  </div>
                  <div className="px-3 py-1.5 rounded-xl bg-dark-bg border border-purple-700/60 text-right">
                    <span className="text-[10px] text-gray-400 uppercase font-semibold block">{t('totalPaidOutLabel')}</span>
                    <span className="font-mono font-black text-green-400 text-sm">
                      {formatMoney(total3DPayout)}
                    </span>
                  </div>
                </div>
              </div>

              {renderGrandWinnersShowcase(winners3D, 'purple')}
            </div>
          )}
        </div>
      )}

      {/* 4D Results Board Content (Gold Theme) */}
      {activeGameResult === '4D' && (
        <div className="space-y-6">
      
      {/* 1. Live Winners Ticker Banner (Marquee) */}
      {recentWinners.length > 0 && (
        <div className="bg-gradient-to-r from-gold-950 via-dark-card to-gold-950 border border-gold-600/60 rounded-xl p-2 overflow-hidden flex items-center space-x-3 text-xs shadow-gold-sm relative group">
          <span className="shrink-0 z-10 flex items-center space-x-1 font-extrabold text-gold-300 uppercase tracking-wider text-[11px] bg-gradient-to-r from-gold-900 to-amber-950 px-2.5 py-1 rounded-lg border border-gold-500/80 shadow-md">
            <Flame className="w-3.5 h-3.5 text-yellow-400 animate-pulse" />
            <span>{t('recentWinnersTicker')}</span>
          </span>
          <div className="overflow-hidden w-full relative flex-1">
            <div className="animate-marquee-slow flex items-center space-x-4 text-gray-200 font-mono text-[11px]">
              {[...recentWinners, ...recentWinners].map((rw, idx) => (
                <span 
                  key={idx} 
                  className={`flex items-center space-x-2 shrink-0 px-3 py-1 rounded-lg border transition-all ${
                    rw.prize_tier === '1st Prize'
                      ? 'bg-gradient-to-r from-amber-950/90 to-yellow-950/90 border-yellow-400/90 shadow-[0_0_12px_rgba(255,215,0,0.4)]'
                      : 'bg-dark-bg/90 border-gold-900/50'
                  }`}
                >
                  {rw.prize_tier === '1st Prize' && <Crown className="w-3.5 h-3.5 text-yellow-400 inline" />}
                  <span className={`font-semibold ${rw.prize_tier === '1st Prize' ? 'text-yellow-200 font-black' : 'text-white'}`}>
                    {rw.masked_name}
                  </span>
                  <span className="text-gold-400 font-bold">
                    ({lang === 'mm' ? rw.prize_tier_mm : rw.prize_tier})
                  </span>
                  <span className="text-green-400 font-black">
                    +{formatMoney(rw.payout_amount)}
                  </span>
                  <span className="text-gray-400 font-bold">
                    ({formatDigits(rw.winning_number)})
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 2. Main Draw Header Banner */}
      <div className="glass-panel-gold rounded-2xl p-6 border border-gold-600/50 relative overflow-hidden shadow-gold">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-gold-900/50">
          <div>
            <div className="flex items-center space-x-2">
              <Trophy className="w-6 h-6 text-gold-400" />
              <h2 className="text-2xl font-black text-white tracking-wide gold-gradient-text">
                {t('resultsTitle')}
              </h2>
            </div>
            <p className="text-xs text-gold-400/90 mt-1 font-medium">
              {t('resultsSub')}
            </p>
          </div>

          <div className="flex items-center space-x-2 sm:space-x-3">
            {draws.length > 0 && (
              <select
                value={selectedDrawIndex}
                onChange={(e) => {
                  setSelectedDrawIndex(Number(e.target.value));
                  setWinnerTierFilter('ALL');
                }}
                className="bg-dark-card border border-gold-700 text-gold-200 text-xs font-bold rounded-xl px-3 py-2 focus:outline-none focus:border-gold-400"
              >
                {draws.map((d, idx) => (
                  <option key={d.id} value={idx}>
                    {lang === 'mm' ? `အကြိမ် #${num(d.draw_number)} (${formatDigits(d.draw_date)})` : `Draw #${d.draw_number} (${d.draw_date})`}
                  </option>
                ))}
              </select>
            )}

            <button
              onClick={handleSyncWithSingaporePools}
              disabled={syncing}
              title={t('syncSgPoolsBtn')}
              className="flex items-center space-x-1.5 px-3 py-2 bg-gold-950/80 hover:bg-gold-900 border border-gold-600 text-gold-300 font-bold text-xs rounded-xl transition-all shadow-gold-sm cursor-pointer disabled:opacity-50"
            >
              <Globe className={`w-3.5 h-3.5 text-gold-400 ${syncing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{syncing ? t('syncingLabel') : t('syncSgPoolsBtn')}</span>
            </button>

            <button
              onClick={() => { loadDraws(); loadRecentWinners(); }}
              className="p-2 bg-dark-card hover:bg-gold-950 border border-gold-700 text-gold-300 rounded-xl transition-colors shadow-gold-sm cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Sync Feedback Message */}
        {syncMessage && (
          <div className="mt-3 p-2.5 rounded-lg bg-gold-950/60 border border-gold-600/60 text-gold-200 text-xs flex items-center space-x-2">
            <CheckCircle2 className="w-4 h-4 text-gold-400 shrink-0" />
            <span>{syncMessage}</span>
          </div>
        )}

        {currentDraw && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between pt-4 gap-2 text-xs text-gray-400">
            <div className="flex items-center space-x-3">
              <span className="flex items-center space-x-1">
                <Calendar className="w-4 h-4 text-gold-400" />
                <span>
                  {t('drawDateLabel')}: <strong className="text-white">{formatDigits(currentDraw.draw_date)}</strong>
                </span>
              </span>
              <span className="text-gray-600">•</span>
              <span className="text-gold-300/80 font-mono text-[11px]">
                {t('sgPoolsSourceLabel')}
              </span>
            </div>
            <div>
              {t('drawStatusLabel')}: <span className="font-bold text-gold-400 uppercase">
                {currentDraw.status === 'COMPLETED' || currentDraw.status === 'SETTLED' ? t('drawCompleted') : t('drawPending')}
              </span>
            </div>
          </div>
        )}
      </div>

      {currentDraw && (
        <div className="space-y-6">
          
          {/* Top 3 Prizes Card */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            
            {/* 1st Prize */}
            <div className="first-prize-radiant-card rounded-2xl p-6 text-center relative overflow-hidden shadow-gold-lg transform hover:scale-[1.01] transition-all">
              <div className="inline-flex items-center space-x-1.5 px-3.5 py-1 rounded-full first-prize-shimmer-badge text-xs font-black tracking-wider uppercase mb-3 shadow-lg">
                <Crown className="w-4 h-4 text-amber-950 inline" />
                <span>{t('firstPrize')}</span>
                <Sparkles className="w-3.5 h-3.5 text-amber-950 inline" />
              </div>
              <div className="text-5xl md:text-6xl prize-num-display text-transparent bg-clip-text bg-gradient-to-r from-yellow-200 via-amber-300 to-yellow-100 tracking-[0.22em] my-1 drop-shadow-[0_0_25px_rgba(255,215,0,0.85)]">
                {currentDraw.first_prize ? formatDigits(currentDraw.first_prize) : '----'}
              </div>
              <p className="text-base font-black text-yellow-300 drop-shadow">
                {t('firstPrizePayout')}
              </p>
              <p className="text-[11px] text-amber-200/90 mt-1 font-mono font-bold">
                {t('firstPrizeDesc')}
              </p>
            </div>

            {/* 2nd Prize */}
            <div className="glass-panel-gold rounded-2xl p-6 border border-gold-600/70 bg-gradient-to-b from-dark-card to-dark-bg text-center relative overflow-hidden shadow-gold-sm">
              <div className="inline-block px-3 py-1 rounded-full bg-gold-600/20 border border-gold-600/60 text-gold-200 text-xs font-black tracking-wider uppercase mb-3">
                {t('secondPrize')}
              </div>
              <div className="text-5xl prize-num-display text-gold-200 tracking-[0.2em] my-1 drop-shadow-md">
                {currentDraw.second_prize ? formatDigits(currentDraw.second_prize) : '----'}
              </div>
              <p className="text-sm font-black text-gold-400">
                {t('secondPrizePayout')}
              </p>
              <p className="text-[10px] text-gray-400 mt-1 font-mono">
                {t('secondPrizeDesc')}
              </p>
            </div>

            {/* 3rd Prize */}
            <div className="glass-panel-gold rounded-2xl p-6 border border-gold-700/70 bg-gradient-to-b from-dark-card to-dark-bg text-center relative overflow-hidden shadow-gold-sm">
              <div className="inline-block px-3 py-1 rounded-full bg-gold-700/20 border border-gold-700/60 text-gold-300 text-xs font-black tracking-wider uppercase mb-3">
                {t('thirdPrize')}
              </div>
              <div className="text-5xl prize-num-display text-gold-300 tracking-[0.2em] my-1 drop-shadow-md">
                {currentDraw.third_prize ? formatDigits(currentDraw.third_prize) : '----'}
              </div>
              <p className="text-sm font-black text-gold-500">
                {t('thirdPrizePayout')}
              </p>
              <p className="text-[10px] text-gray-400 mt-1 font-mono">
                {t('thirdPrizeDesc')}
              </p>
            </div>

          </div>

          {/* Permutation Box Roll Multiplier Banner */}
          <div className="p-4 rounded-xl bg-gold-950/70 border border-gold-600/60 flex items-center justify-between text-xs text-gold-200 shadow-gold-sm">
            <div className="flex items-center space-x-2">
              <Layers className="w-4 h-4 text-gold-400 shrink-0" />
              <span>
                {t('boxRollBonusBanner')}
              </span>
            </div>
            <span className="font-mono font-bold text-gold-400">{t('boxMultiplierBadge')}</span>
          </div>

          {/* Starter Prizes */}
          <div className="glass-panel-gold rounded-2xl p-6 border border-gold-800/60 shadow-gold-sm">
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-gold-900/50">
              <h3 className="font-bold text-white text-base flex items-center space-x-2">
                <Sparkles className="w-4 h-4 text-gold-400" />
                <span>{t('starterPrizes')}</span>
              </h3>
              <span className="text-xs text-emerald-400 font-mono font-bold bg-dark-bg px-2.5 py-1 rounded-lg border border-gold-700/60">
                {t('starterPrizePayout')}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {(currentDraw.starter_prizes || []).map((prizeNum, i) => (
                <div
                  key={i}
                  className="bg-dark-card border border-gold-900/80 hover:border-gold-600 py-3 rounded-xl text-center font-mono font-extrabold text-xl text-gold-200 tracking-widest transition-all"
                >
                  {formatDigits(prizeNum)}
                </div>
              ))}
            </div>
          </div>

          {/* Consolidation Prizes */}
          <div className="glass-panel-gold rounded-2xl p-6 border border-gold-800/60 shadow-gold-sm">
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-gold-900/50">
              <h3 className="font-bold text-white text-base flex items-center space-x-2">
                <Award className="w-4 h-4 text-gold-400" />
                <span>{t('consolationPrizes')}</span>
              </h3>
              <span className="text-xs text-emerald-400 font-mono font-bold bg-dark-bg px-2.5 py-1 rounded-lg border border-gold-700/60">
                {t('consolationPrizePayout')}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {(currentDraw.consolidation_prizes || []).map((prizeNum, i) => (
                <div
                  key={i}
                  className="bg-dark-card border border-gold-900/80 hover:border-gold-600 py-3 rounded-xl text-center font-mono font-bold text-xl text-gray-300 tracking-widest transition-all"
                >
                  {formatDigits(prizeNum)}
                </div>
              ))}
            </div>
          </div>

          {/* 3. Official Winners Section (ဆုရရှိသူများ စာရင်း) */}
          <div className="glass-panel-gold rounded-2xl p-6 border-2 border-gold-600/70 shadow-gold">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-gold-900/50">
              <div>
                <h3 className="text-lg font-black text-white flex items-center space-x-2">
                  <Trophy className="w-5 h-5 text-yellow-400" />
                  <span className="gold-gradient-text">{t('winnersSectionTitle')}</span>
                </h3>
                <p className="text-xs text-gold-400/80 mt-0.5">
                  {t('winnersSubtitle')} • Draw #{currentDraw.draw_number} ({formatDigits(currentDraw.draw_date)})
                </p>
              </div>

              {/* Summary Stats Badges */}
              <div className="flex items-center space-x-3">
                <div className="px-3 py-1.5 rounded-xl bg-dark-card border border-gold-700/70 text-right">
                  <span className="text-[10px] text-gray-400 uppercase font-semibold block">{t('totalWinnersLabel')}</span>
                  <span className="font-mono font-black text-gold-300 text-sm">
                    {num(totalWinnersCount)} {lang === 'mm' ? 'ဦး' : 'Winners'}
                  </span>
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-dark-card border border-gold-700/70 text-right">
                  <span className="text-[10px] text-gray-400 uppercase font-semibold block">{t('totalPaidOutLabel')}</span>
                  <span className="font-mono font-black text-green-400 text-sm">
                    {formatMoney(totalDrawPayout)}
                  </span>
                </div>
              </div>
            </div>

            {/* Filter Category Tabs */}
            <div className="flex flex-wrap items-center gap-1.5 pt-4 pb-2">
              {[
                { id: 'ALL', label: t('all') },
                { id: '1ST', label: t('firstPrize') },
                { id: '2ND', label: t('secondPrize') },
                { id: '3RD', label: t('thirdPrize') },
                { id: 'STARTER', label: t('starterPrizes') },
                { id: 'CONSOLATION', label: t('consolationPrizes') },
              ].map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setWinnerTierFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    winnerTierFilter === tab.id
                      ? 'gold-gradient-btn text-dark-bg font-extrabold shadow-gold-sm'
                      : 'bg-dark-card text-gray-400 hover:text-white border border-dark-border'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* NIL Prize Alert if filtered tier has no winners */}
            {winnerTierFilter === '3RD' && !has3rdWinner && (
              <div className="mt-3 p-4 rounded-xl bg-dark-card border border-gold-900/60 text-center">
                <AlertCircle className="w-8 h-8 text-gold-400/60 mx-auto mb-2" />
                <h4 className="font-bold text-gold-300 text-sm">{t('nilWinner')}</h4>
                <p className="text-xs text-gray-400 mt-1">{t('nilWinnerSub')}</p>
              </div>
            )}
            {winnerTierFilter === '1ST' && !has1stWinner && (
              <div className="mt-3 p-4 rounded-xl bg-dark-card border border-gold-900/60 text-center">
                <AlertCircle className="w-8 h-8 text-gold-400/60 mx-auto mb-2" />
                <h4 className="font-bold text-gold-300 text-sm">{t('nilWinner')}</h4>
                <p className="text-xs text-gray-400 mt-1">{t('nilWinnerSub')}</p>
              </div>
            )}
            {winnerTierFilter === '2ND' && !has2ndWinner && (
              <div className="mt-3 p-4 rounded-xl bg-dark-card border border-gold-900/60 text-center">
                <AlertCircle className="w-8 h-8 text-gold-400/60 mx-auto mb-2" />
                <h4 className="font-bold text-gold-300 text-sm">{t('nilWinner')}</h4>
                <p className="text-xs text-gray-400 mt-1">{t('nilWinnerSub')}</p>
              </div>
            )}

            {/* 4D Grand Winners Spotlight + Ranked List */}
            {renderGrandWinnersShowcase(sortedWinners, 'gold')}

            {filteredWinners.length === 0 && winnerTierFilter !== '3RD' && winnerTierFilter !== '1ST' && winnerTierFilter !== '2ND' && (
              <div className="text-center py-8 text-gray-400 text-xs">
                {t('nilWinner')}
              </div>
            )}
          </div>

        </div>
      )}

        </div>
      )}

    </div>
  );
}
