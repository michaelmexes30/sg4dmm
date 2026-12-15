import React, { useEffect } from 'react';
import { X, Crown, Zap, Award, Dices, Sparkles, ChevronRight } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

export default function QuickBetSheet({ isOpen, onClose, onSelectGame, activeDraw }) {
  const { lang, formatDigits } = useLanguage();

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const games = [
    {
      key: '4D',
      title: lang === 'mm' ? 'စင်္ကာပူ 4D' : 'Singapore 4D',
      desc: lang === 'mm'
        ? `အဆ ၂,၀၀၀ • ${activeDraw?.draw_date ? formatDigits(activeDraw.draw_date) : 'Wed/Sat/Sun'}`
        : `Up to 2,000x • ${activeDraw?.draw_date || 'Wed/Sat/Sun'}`,
      badge: '4D',
      color: 'from-gold-950/70 to-dark-card border-gold-500/50 hover:border-gold-400',
      iconBg: 'bg-gold-500/20 border-gold-400/50 text-gold-300',
      icon: <Crown className="w-5 h-5" />,
    },
    {
      key: '2D',
      title: lang === 'mm' ? 'ထိုင်း 2D' : 'Thai 2D',
      desc: lang === 'mm' ? 'အဆ ၈၀ • မနက် (၁၂:၀၁) / ညနေ (၄:၃၀)' : '80x Payout • Morning & Evening',
      badge: '2D',
      color: 'from-emerald-950/60 to-dark-card border-emerald-500/45 hover:border-emerald-400',
      iconBg: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300',
      icon: <Zap className="w-5 h-5" />,
    },
    {
      key: '3D',
      title: lang === 'mm' ? 'ထိုင်း 3D' : 'Thai 3D',
      desc: lang === 'mm' ? 'အဆ ၇၀၀ (တည့်) • ၁၀ ဆ (တွတ်)' : '700x Straight • 10x Tote',
      badge: '3D',
      color: 'from-purple-950/60 to-dark-card border-purple-500/45 hover:border-purple-400',
      iconBg: 'bg-purple-500/20 border-purple-400/50 text-purple-300',
      icon: <Award className="w-5 h-5" />,
    },
    {
      key: 'GAMES',
      title: lang === 'mm' ? 'Mini Games' : 'Mini Games',
      desc: lang === 'mm' ? 'Royal Crown • Coin Flip • Dice Roll' : 'Instant Spin, Coin & Dice',
      badge: lang === 'mm' ? 'ကစားမည်' : 'PLAY',
      color: 'from-amber-950/60 to-dark-card border-amber-500/45 hover:border-amber-400',
      iconBg: 'bg-amber-500/20 border-amber-400/50 text-amber-300',
      icon: <Dices className="w-5 h-5" />,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'mm' ? 'ဂိမ်းရွေးချယ် ထိုးရန်' : 'Quick Bet — Choose Game'}
    >
      <div
        className="w-full sm:max-w-lg bg-dark-surface border-t sm:border border-gold-500/45 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 safe-area-bottom shadow-2xl space-y-4 animate-in slide-in-from-bottom-4 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-gold-700/30 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl gold-gradient-btn flex items-center justify-center text-dark-bg shadow-gold-sm">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-white">
                {lang === 'mm' ? 'ဂိမ်းရွေးချယ် ထိုးရန်' : 'Quick Bet — Choose Game'}
              </h3>
              <p className="text-[11px] text-gray-400">
                {lang === 'mm' ? 'ကစားလိုသည့် ထီ/ဂိမ်း အမျိုးအစားကို ရွေးပါ' : 'Select a lottery or mini-game to start'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-dark-card border border-white/10 text-gray-400 hover:text-white cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-1">
          {games.map((g) => (
            <button
              key={g.key}
              type="button"
              onClick={() => onSelectGame(g.key)}
              className={`group p-3.5 rounded-2xl bg-gradient-to-br ${g.color} border text-left flex items-center justify-between gap-3 transition-all active:scale-[0.98] cursor-pointer shadow-md`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${g.iconBg}`}>
                  {g.icon}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-white group-hover:text-gold-300 transition-colors">
                    {g.title}
                  </div>
                  <div className="text-[11px] text-gray-300/85 truncate mt-0.5">
                    {g.desc}
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-gold-400 shrink-0 group-hover:translate-x-0.5 transition-transform" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
