import React, { useState, useEffect, useMemo } from 'react';
import {
  Wallet,
  ArrowDownToLine,
  ArrowUpFromLine,
  Sparkles,
  Clock,
  Dices,
  Flame,
  RefreshCw,
  Award,
  Gift,
  Users,
  ChevronRight,
  Trophy,
  ShieldCheck,
  Crown,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { apiClient } from '../api/client';

const DEFAULT_HOT_4D = ['7787', '8829', '1688', '2026', '5959', '4321'];
const DEFAULT_HOT_2D = ['68', '05', '66', '37', '88', '25'];

function generateRandom4D() {
  return String(Math.floor(Math.random() * 10000)).padStart(4, '0');
}

function generateRandom2D() {
  return String(Math.floor(Math.random() * 100)).padStart(2, '0');
}

export default function HomeView({
  activeDraw,
  availableDraws = [],
  onSelectGame,
  onQuickPickBet,
  onOpenDeposit,
  onNavigateTab,
}) {
  const { user } = useAuth();
  const { lang, t, num, formatMoney, formatDigits } = useLanguage();

  const [twoDInfo, setTwoDInfo] = useState(null);
  const [threeDInfo, setThreeDInfo] = useState(null);
  const [recentWinners, setRecentWinners] = useState([]);
  const [loadingWinners, setLoadingWinners] = useState(true);

  const [hotTab, setHotTab] = useState('4D'); // '4D' | '2D'
  const [hot4DList, setHot4DList] = useState(DEFAULT_HOT_4D);
  const [hot2DList, setHot2DList] = useState(DEFAULT_HOT_2D);

  useEffect(() => {
    let mounted = true;

    async function loadHomeData() {
      try {
        setLoadingWinners(true);
        const [r2d, r3d, res4d, res2d, res3d] = await Promise.allSettled([
          apiClient.get2DActiveDraw(),
          apiClient.get3DActiveDraw(),
          apiClient.getDraws(),
          apiClient.get2DResults(4),
          apiClient.get3DResults(4),
        ]);

        if (!mounted) return;

        if (r2d.status === 'fulfilled') {
          setTwoDInfo(r2d.value);
        }
        if (r3d.status === 'fulfilled') {
          setThreeDInfo(r3d.value);
        }

        const merged = [];
        if (res4d.status === 'fulfilled' && Array.isArray(res4d.value)) {
          res4d.value.slice(0, 2).forEach((d) => {
            (d.winners || []).slice(0, 3).forEach((w) => {
              merged.push({
                game: '4D',
                badgeClass: 'bg-gold-500/20 text-gold-300 border-gold-500/50',
                masked_name: w.masked_name || w.username || 'Player',
                masked_phone: w.masked_phone || '',
                winning_number: w.winning_number || d.first_prize || '----',
                payout_amount: Number(w.payout_amount || 0),
                tier: lang === 'mm' ? (w.prize_tier_mm || w.prize_tier || '4D') : (w.prize_tier || '4D'),
              });
            });
          });
        }
        if (res2d.status === 'fulfilled' && Array.isArray(res2d.value)) {
          res2d.value.slice(0, 2).forEach((d) => {
            (d.winners || []).slice(0, 2).forEach((w) => {
              merged.push({
                game: '2D',
                badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50',
                masked_name: w.masked_name || w.username || 'Player',
                masked_phone: w.masked_phone || '',
                winning_number: w.winning_number || d.winning_number || '--',
                payout_amount: Number(w.payout_amount || 0),
                tier: lang === 'mm' ? (w.prize_tier_mm || '၂ လုံးတည့်') : (w.prize_tier || '2D'),
              });
            });
          });
        }
        if (res3d.status === 'fulfilled' && Array.isArray(res3d.value)) {
          res3d.value.slice(0, 2).forEach((d) => {
            (d.winners || []).slice(0, 2).forEach((w) => {
              merged.push({
                game: '3D',
                badgeClass: 'bg-purple-500/20 text-purple-300 border-purple-500/50',
                masked_name: w.masked_name || w.username || 'Player',
                masked_phone: w.masked_phone || '',
                winning_number: w.winning_number || d.winning_number || '---',
                payout_amount: Number(w.payout_amount || 0),
                tier: lang === 'mm' ? (w.prize_tier_mm || '၃ လုံးတည့်') : (w.prize_tier || '3D'),
              });
            });
          });
        }

        merged.sort((a, b) => b.payout_amount - a.payout_amount);
        setRecentWinners(merged.slice(0, 6));
      } catch (err) {
        console.error('HomeView load notice:', err);
      } finally {
        if (mounted) setLoadingWinners(false);
      }
    }

    loadHomeData();
    return () => {
      mounted = false;
    };
  }, [lang]);

  const handleRandomizeHot = () => {
    if (hotTab === '4D') {
      const next = new Set();
      while (next.size < 6) next.add(generateRandom4D());
      setHot4DList(Array.from(next));
    } else {
      const next = new Set();
      while (next.size < 6) next.add(generateRandom2D());
      setHot2DList(Array.from(next));
    }
  };

  const twoDSession = twoDInfo?.active_session;
  const twoDStatus = twoDSession?.status || twoDInfo?.market_status || 'OPEN';
  const threeDDraw = threeDInfo?.draw;

  const isAgentCredit = user?.role === 'AGENT' && user?.is_agent_credit_enabled;
  const availableCredit = Math.max(0, (user?.credit_limit || 0) - (user?.used_credit || 0));

  const gameCards = useMemo(
    () => [
      {
        key: '4D',
        title: lang === 'mm' ? 'စင်္ကာပူ 4D' : 'Singapore 4D',
        subtitle: lang === 'mm' ? 'အဆ ၂,၀၀၀ • Wed/Sat/Sun' : 'Up to 2,000x • Wed/Sat/Sun',
        badge: activeDraw?.status === 'OPEN'
          ? (lang === 'mm' ? 'ဖွင့်နေသည်' : 'OPEN')
          : (lang === 'mm' ? 'ပိတ်ချိန် ၄:၃၀' : '4:30 PM'),
        badgeColor: 'bg-gold-500/20 text-gold-300 border-gold-400/50',
        meta: activeDraw?.draw_date
          ? `${formatDigits(activeDraw.draw_date)} • ${availableDraws.length || 1} ${lang === 'mm' ? 'ပွဲ' : 'Draw'}`
          : (lang === 'mm' ? 'ညနေ ၄:၃၀ ပိတ်မည်' : 'Cutoff 4:30 PM'),
        cardStyle: 'from-gold-950/60 via-dark-card to-dark-surface border-gold-500/40 hover:border-gold-400',
        icon: <Crown className="w-5 h-5 text-gold-400" />,
      },
      {
        key: '2D',
        title: lang === 'mm' ? 'ထိုင်း 2D' : 'Thai 2D',
        subtitle: lang === 'mm' ? 'အဆ ၈၀ • မနက် / ညနေ' : '80x Payout • AM & PM',
        badge: twoDStatus === 'OPEN'
          ? (lang === 'mm' ? 'ထိုးနိုင်သည်' : 'OPEN')
          : (lang === 'mm' ? 'ပိတ်ထားသည်' : twoDStatus),
        badgeColor:
          twoDStatus === 'OPEN'
            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50'
            : 'bg-slate-700/40 text-gray-300 border-slate-600/50',
        meta: twoDSession
          ? `${twoDSession.session === 'morning' ? (lang === 'mm' ? 'မနက် (၁၂:၀၁)' : 'Morning 12:01') : (lang === 'mm' ? 'ညနေ (၄:၃၀)' : 'Evening 04:30')}`
          : (lang === 'mm' ? 'တနင်္လာ - သောကြာ' : 'Mon - Fri Live'),
        cardStyle: 'from-emerald-950/50 via-dark-card to-dark-surface border-emerald-500/35 hover:border-emerald-400',
        icon: <Zap className="w-5 h-5 text-emerald-400" />,
      },
      {
        key: '3D',
        title: lang === 'mm' ? 'ထိုင်း 3D' : 'Thai 3D',
        subtitle: lang === 'mm' ? 'အဆ ၇၀၀ • တွတ် ၁၀ ဆ' : '700x Straight • 10x Tote',
        badge: threeDDraw?.status === 'OPEN'
          ? (lang === 'mm' ? 'ဖွင့်နေသည်' : 'OPEN')
          : (lang === 'mm' ? 'လစဉ် ၁ / ၁၆' : '1st & 16th'),
        badgeColor: 'bg-purple-500/20 text-purple-300 border-purple-400/50',
        meta: threeDDraw?.draw_date
          ? `${formatDigits(threeDDraw.draw_date)}`
          : (lang === 'mm' ? 'ထိုင်းအစိုးရထီ' : 'Thai Gov Lottery'),
        cardStyle: 'from-purple-950/50 via-dark-card to-dark-surface border-purple-500/35 hover:border-purple-400',
        icon: <Award className="w-5 h-5 text-purple-400" />,
      },
      {
        key: 'GAMES',
        title: lang === 'mm' ? 'Mini Games' : 'Mini Games',
        subtitle: lang === 'mm' ? 'ဘီးလှည့် • ခေါင်း/ပန်း • အန်စာ' : 'Wheel • Coin • Dice',
        badge: lang === 'mm' ? 'ချက်ချင်းနိုင်' : 'INSTANT',
        badgeColor: 'bg-amber-500/20 text-amber-300 border-amber-400/50',
        meta: lang === 'mm' ? '၂၄ နာရီ ကစားနိုင်' : 'Play 24/7 Instant',
        cardStyle: 'from-amber-950/50 via-dark-card to-dark-surface border-amber-500/35 hover:border-amber-400',
        icon: <Dices className="w-5 h-5 text-amber-400" />,
      },
    ],
    [lang, activeDraw, availableDraws.length, twoDStatus, twoDSession, threeDDraw, formatDigits]
  );

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* 1. Compact Wallet & Greeting Quick Strip */}
      <section className="glass-panel-gold rounded-2xl p-4 sm:p-5 border border-gold-500/35 shadow-gold-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3.5">
          <div className="flex items-center space-x-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-gold-500/25 to-gold-700/15 border border-gold-500/50 flex items-center justify-center shrink-0">
              {isAgentCredit ? (
                <ShieldCheck className="w-5 h-5 text-gold-400" />
              ) : (
                <Wallet className="w-5 h-5 text-gold-400" />
              )}
            </div>
            <div>
              <p className="text-xs text-gray-400 font-medium">
                {lang === 'mm' ? 'မင်္ဂလာပါ၊' : 'Welcome,'}{' '}
                <span className="text-gold-300 font-bold">
                  {user?.nickname || user?.full_name || user?.username || 'Player'}
                </span>
              </p>
              {isAgentCredit ? (
                <div className="flex flex-wrap items-baseline gap-2 mt-0.5">
                  <span className="text-lg sm:text-xl font-extrabold font-mono text-gold-200">
                    {num(availableCredit.toLocaleString())} {t('currencySymbol')}
                  </span>
                  <span className="text-[11px] text-emerald-400 font-semibold">
                    ({lang === 'mm' ? 'Agent Credit' : 'Available Credit'})
                  </span>
                </div>
              ) : (
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="text-xl sm:text-2xl font-extrabold font-mono text-gold-200 tracking-wide">
                    {num((user?.balance || 0).toLocaleString())}{' '}
                    <span className="text-xs sm:text-sm font-sans text-gold-400 font-bold">
                      {t('currencySymbol')}
                    </span>
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenDeposit}
              className="flex items-center justify-center space-x-1.5 px-4 py-2.5 rounded-xl gold-gradient-btn text-dark-bg font-extrabold text-xs sm:text-sm shadow-gold-sm active:scale-95 transition-transform cursor-pointer"
            >
              <ArrowDownToLine className="w-4 h-4" />
              <span>{lang === 'mm' ? 'ငွေသွင်း' : 'Top Up'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenDeposit}
              className="flex items-center justify-center space-x-1.5 px-4 py-2.5 rounded-xl bg-dark-bg border border-gold-500/45 hover:border-gold-400 text-gold-300 font-bold text-xs sm:text-sm active:scale-95 transition-all cursor-pointer"
            >
              <ArrowUpFromLine className="w-4 h-4" />
              <span>{lang === 'mm' ? 'ငွေထုတ်' : 'Withdraw'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* 2. Game Hub Cards (2x2 Grid) */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm sm:text-base font-extrabold text-gold-300 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-gold-400" />
            <span>{lang === 'mm' ? 'ကစားမည့် ဂိမ်းရွေးချယ်ရန်' : 'Choose Your Game'}</span>
          </h2>
          <button
            type="button"
            onClick={() => onNavigateTab('results')}
            className="text-xs text-gold-400 hover:text-gold-300 font-bold flex items-center gap-0.5 cursor-pointer"
          >
            <span>{lang === 'mm' ? 'ပေါက်စဉ်ကြည့်ရန်' : 'Results'}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {gameCards.map((g) => (
            <button
              key={g.key}
              type="button"
              onClick={() => onSelectGame(g.key)}
              className={`group text-left p-3.5 sm:p-4 rounded-2xl bg-gradient-to-br ${g.cardStyle} border transition-all duration-200 shadow-lg hover:shadow-gold-sm active:scale-[0.98] cursor-pointer flex flex-col justify-between min-h-[126px]`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="w-9 h-9 rounded-xl bg-dark-bg/80 border border-white/10 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  {g.icon}
                </div>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${g.badgeColor} whitespace-nowrap`}>
                  {g.badge}
                </span>
              </div>

              <div className="mt-3">
                <div className="text-sm sm:text-base font-extrabold text-white group-hover:text-gold-300 transition-colors leading-tight">
                  {g.title}
                </div>
                <div className="text-[11px] text-gray-300/90 mt-0.5 leading-snug">
                  {g.subtitle}
                </div>
                <div className="mt-2 pt-2 border-t border-white/10 flex items-center justify-between text-[10px] text-gray-400 font-mono">
                  <span className="truncate flex items-center gap-1">
                    <Clock className="w-3 h-3 shrink-0 text-gold-400/80" />
                    <span>{g.meta}</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-gold-400 shrink-0 group-hover:translate-x-0.5 transition-transform" />
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* 3. Hot Numbers / Quick Pick Widget */}
      <section className="glass-panel-gold rounded-2xl p-4 sm:p-5 border border-gold-600/30 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
              <Flame className="w-4 h-4 text-amber-400" />
              <span>{lang === 'mm' ? 'ဟော့ဂဏန်းများ & Quick Pick' : 'Hot Numbers & Quick Pick'}</span>
            </h3>
            <p className="text-[11px] text-gray-400 mt-0.5">
              {lang === 'mm'
                ? 'ကြိုက်နှစ်သက်ရာ ဂဏန်းကို နှိပ်ပြီး ချက်ချင်းထိုးနိုင်ပါသည်'
                : 'Tap any lucky number to pre-fill and place your bet instantly'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex bg-dark-bg p-1 rounded-xl border border-gold-700/40">
              {['4D', '2D'].map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setHotTab(tab)}
                  className={`px-3 py-1 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
                    hotTab === tab
                      ? 'bg-gold-500 text-dark-bg shadow-gold-sm'
                      : 'text-gray-400 hover:text-gold-300'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleRandomizeHot}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-dark-bg border border-gold-600/40 hover:border-gold-400 text-gold-300 text-xs font-bold active:scale-95 transition-all cursor-pointer"
              title={lang === 'mm' ? 'နံပါတ်အသစ် ပြောင်းရန်' : 'Shuffle Lucky Numbers'}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{lang === 'mm' ? 'ကံစမ်းဂဏန်း' : 'Lucky'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
          {(hotTab === '4D' ? hot4DList : hot2DList).map((rawNum) => (
            <button
              key={`${hotTab}-${rawNum}`}
              type="button"
              onClick={() => onQuickPickBet(hotTab, rawNum)}
              className="group py-2.5 px-3 rounded-xl bg-dark-bg/90 border border-gold-500/35 hover:border-gold-400 hover:bg-gold-500/15 transition-all active:scale-95 text-center cursor-pointer shadow-sm"
            >
              <div className="text-base sm:text-lg font-extrabold font-mono tracking-widest text-gold-300 group-hover:text-gold-200">
                {num(rawNum)}
              </div>
              <div className="text-[10px] text-gray-400 group-hover:text-gold-400 mt-0.5 font-medium">
                {lang === 'mm' ? 'တန်းထိုးရန်' : 'Bet Now'} →
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* 4. Promo Cards & Recent Winners Showcase */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Promo Banners */}
        <div className="lg:col-span-5 space-y-3">
          <div
            onClick={() => onSelectGame('4D')}
            className="p-4 rounded-2xl bg-gradient-to-br from-amber-950/60 via-dark-card to-dark-bg border border-gold-500/40 hover:border-gold-400 transition-all cursor-pointer flex items-center justify-between gap-3"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-gold-500/20 border border-gold-400/50 flex items-center justify-center shrink-0">
                <Gift className="w-5 h-5 text-gold-400" />
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300 bg-amber-500/15 px-2 py-0.5 rounded-full border border-amber-500/30">
                  {lang === 'mm' ? 'အပတ်စဉ် ဘောနပ်စ်' : 'WEEKLY BONUS'}
                </span>
                <h4 className="text-sm font-extrabold text-white mt-1.5">
                  {lang === 'mm' ? '4D တစ်ပတ်ပြည့် ၁၀% ဘောနပ်စ်' : '10% Weekly Cashback Bonus'}
                </h4>
                <p className="text-[11px] text-gray-400 mt-0.5 leading-snug">
                  {lang === 'mm'
                    ? 'ဗုဒ္ဓဟူး၊ စနေ၊ တနင်္ဂနွေ ၃ ရက်ဆက်ထိုးပြီး အင်္ဂါနေ့ ၁၁:၀၀ AM တွင် ဘောနပ်စ်ရယူပါ။'
                    : 'Play Wed+Sat+Sun to earn 10% bonus settled every Tuesday 11:00 AM.'}
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-gold-400 shrink-0" />
          </div>

          <div
            onClick={() => onNavigateTab('profile')}
            className="p-4 rounded-2xl bg-gradient-to-br from-emerald-950/45 via-dark-card to-dark-bg border border-emerald-500/35 hover:border-emerald-400 transition-all cursor-pointer flex items-center justify-between gap-3"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center shrink-0">
                <Users className="w-5 h-5 text-emerald-400" />
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 bg-emerald-500/15 px-2 py-0.5 rounded-full border border-emerald-500/30">
                  {lang === 'mm' ? 'မိတ်ဆက်ကော်မရှင်' : 'AGENT PROGRAM'}
                </span>
                <h4 className="text-sm font-extrabold text-white mt-1.5">
                  {lang === 'mm' ? 'Agent မိတ်ဆက် ကော်မရှင် ၃၀% အထိ' : 'Up to 30% Agent Commission'}
                </h4>
                <p className="text-[11px] text-gray-400 mt-0.5 leading-snug">
                  {lang === 'mm'
                    ? 'မိတ်ဆွေများဖိတ်ခေါ်ပြီး အပတ်စဉ် Turnover အလိုက် ကော်မရှင် ခံစားခွင့်ရယူပါ။'
                    : 'Invite friends with your Agent code and earn tiered weekly commissions.'}
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-emerald-400 shrink-0" />
          </div>
        </div>

        {/* Recent Winners Feed */}
        <div className="lg:col-span-7 glass-panel-gold rounded-2xl p-4 sm:p-5 border border-gold-600/30 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
                <Trophy className="w-4 h-4 text-gold-400" />
                <span>{lang === 'mm' ? 'လတ်တလော ထီပေါက်သူများ' : 'Recent Winners'}</span>
              </h3>
              <button
                type="button"
                onClick={() => onNavigateTab('results')}
                className="text-xs font-bold text-gold-400 hover:text-gold-300 cursor-pointer"
              >
                {lang === 'mm' ? 'အားလုံးကြည့်ရန်' : 'View All'} →
              </button>
            </div>

            {loadingWinners ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-16 rounded-xl bg-dark-bg/70 border border-white/5 animate-pulse" />
                ))}
              </div>
            ) : recentWinners.length === 0 ? (
              <div className="py-8 text-center text-xs text-gray-400 bg-dark-bg/50 rounded-xl border border-gold-700/20">
                {lang === 'mm'
                  ? 'မကြာမီ ထွက်ရှိမည့် ပွဲစဉ်များတွင် ကံထူးရှင်ဖြစ်နိုင်ပါပြီ!'
                  : 'Place a bet now to be featured in our next winners showcase!'}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {recentWinners.map((w, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl bg-dark-bg/85 border border-gold-700/25 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded border ${w.badgeClass}`}>
                          {w.game}
                        </span>
                        <span className="text-xs font-bold text-white truncate">{w.masked_name}</span>
                      </div>
                      <div className="text-[11px] text-gray-400 mt-1 flex items-center gap-1.5">
                        <span>{w.tier}:</span>
                        <span className="font-mono font-extrabold text-gold-300 tracking-wider">
                          {num(w.winning_number)}
                        </span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-extrabold font-mono text-emerald-400">
                        +{formatMoney(w.payout_amount)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
