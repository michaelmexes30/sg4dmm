import React, { useState, useRef, useEffect, useMemo } from 'react';
import { apiClient } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { 
  ChevronLeft, 
  Volume2, 
  VolumeX, 
  RotateCcw, 
  Flame, 
  Trophy, 
  Sparkles, 
  Crown, 
  Info, 
  X,
  HelpCircle
} from 'lucide-react';

// =========================================================================
// 24 SLOTS FOR ROYAL CROWN (CARD ROULETTE)
// Strictly 2 Full Sets Clockwise:
// Set 1: 0 (Red), 2, 3, 4, 5, 6, 7, 8, 9, J, Q, K (Green)
// Set 2: 0 (Red), 2, 3, 4, 5, 6, 7, 8, 9, J, Q, K (Green)
// =========================================================================
export const ROYAL_CROWN_SECTORS = [
  // Set 1 (0 to 11) - 0 (Red), 2..9 (Green), J, Q, K (Royal Blue)
  { index: 0, rank: '0', label: '0', color: 'red', bg: '#dc2626', is_cush: true },
  { index: 1, rank: '2', label: '2', color: 'green', bg: '#15803d', is_cush: false },
  { index: 2, rank: '3', label: '3', color: 'green', bg: '#15803d', is_cush: false },
  { index: 3, rank: '4', label: '4', color: 'green', bg: '#15803d', is_cush: false },
  { index: 4, rank: '5', label: '5', color: 'green', bg: '#15803d', is_cush: false },
  { index: 5, rank: '6', label: '6', color: 'green', bg: '#15803d', is_cush: false },
  { index: 6, rank: '7', label: '7', color: 'green', bg: '#15803d', is_cush: false },
  { index: 7, rank: '8', label: '8', color: 'green', bg: '#15803d', is_cush: false },
  { index: 8, rank: '9', label: '9', color: 'green', bg: '#15803d', is_cush: false },
  { index: 9, rank: 'J', label: 'J', color: 'blue', bg: '#1d4ed8', is_cush: false },
  { index: 10, rank: 'Q', label: 'Q', color: 'blue', bg: '#1d4ed8', is_cush: false },
  { index: 11, rank: 'K', label: 'K', color: 'blue', bg: '#1d4ed8', is_cush: false },
  // Set 2 (12 to 23)
  { index: 12, rank: '0', label: '0', color: 'red', bg: '#dc2626', is_cush: true },
  { index: 13, rank: '2', label: '2', color: 'green', bg: '#15803d', is_cush: false },
  { index: 14, rank: '3', label: '3', color: 'green', bg: '#15803d', is_cush: false },
  { index: 15, rank: '4', label: '4', color: 'green', bg: '#15803d', is_cush: false },
  { index: 16, rank: '5', label: '5', color: 'green', bg: '#15803d', is_cush: false },
  { index: 17, rank: '6', label: '6', color: 'green', bg: '#15803d', is_cush: false },
  { index: 18, rank: '7', label: '7', color: 'green', bg: '#15803d', is_cush: false },
  { index: 19, rank: '8', label: '8', color: 'green', bg: '#15803d', is_cush: false },
  { index: 20, rank: '9', label: '9', color: 'green', bg: '#15803d', is_cush: false },
  { index: 21, rank: 'J', label: 'J', color: 'blue', bg: '#1d4ed8', is_cush: false },
  { index: 22, rank: 'Q', label: 'Q', color: 'blue', bg: '#1d4ed8', is_cush: false },
  { index: 23, rank: 'K', label: 'K', color: 'blue', bg: '#1d4ed8', is_cush: false },
];

const CHIP_DENOMINATIONS = [
  { value: 100, label: '100', color: '#1e293b', border: '#e2e8f0', text: '#ffffff' },
  { value: 500, label: '500', color: '#7e22ce', border: '#f3e8ff', text: '#ffffff' },
  { value: 1000, label: '1K', color: '#047857', border: '#a7f3d0', text: '#ffffff' },
  { value: 5000, label: '5K', color: '#b91c1c', border: '#fef08a', text: '#ffffff' },
];

const LONG_PRESS_CLEAR_MS = 800;

// Web Audio API Synthesizer
class ArcadeAudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
  }

  init() {
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  playChip() {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(600, this.ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(120, this.ctx.currentTime + 0.05);
      gain.gain.setValueAtTime(0.3, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.05);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      osc.stop(this.ctx.currentTime + 0.05);
    } catch (e) {}
  }

  playTick(frequency = 800) {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(frequency, this.ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(frequency * 0.5, this.ctx.currentTime + 0.03);
      gain.gain.setValueAtTime(0.15, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.03);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      osc.stop(this.ctx.currentTime + 0.03);
    } catch (e) {}
  }

  playFretClick(pitch = 500) {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      // Realistic wood/metal fret impact clack
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(pitch, this.ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(100, this.ctx.currentTime + 0.04);
      gain.gain.setValueAtTime(0.35, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.04);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      osc.stop(this.ctx.currentTime + 0.04);
    } catch (e) {}
  }

  playBallSnap() {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(250, this.ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(80, this.ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.4, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.12);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      osc.stop(this.ctx.currentTime + 0.12);
    } catch (e) {}
  }

  playWin(isStreak = false) {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;
    try {
      const notes = isStreak ? [523, 659, 784, 1046, 1318, 1568] : [523, 659, 784, 1046];
      notes.forEach((freq, idx) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = isStreak ? 'sawtooth' : 'triangle';
        osc.frequency.setValueAtTime(freq, this.ctx.currentTime + idx * 0.08);
        gain.gain.setValueAtTime(0.25, this.ctx.currentTime + idx * 0.08);
        gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + idx * 0.08 + 0.3);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(this.ctx.currentTime + idx * 0.08);
        osc.stop(this.ctx.currentTime + idx * 0.08 + 0.3);
      });
    } catch (e) {}
  }

  playClear() {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;
    try {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(400, this.ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(150, this.ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.2, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.08);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      osc.stop(this.ctx.currentTime + 0.08);
    } catch (e) {}
  }
}

const audio = new ArcadeAudioEngine();

export default function CardWheelGame({ onOpenDeposit, onBack, onBalanceChange }) {
  const { user, refreshProfile } = useAuth();
  const { lang } = useLanguage();

  // Selected chip amount for placing bets
  const [selectedChip, setSelectedChip] = useState(100);

  // Bets map: { "9": 1000, "K": 500, "CUSH": 100 }
  const [bets, setBets] = useState({});
  const [previousBets, setPreviousBets] = useState(null);

  // Spin & Animation state
  const [spinning, setSpinning] = useState(false);
  const [spinStage, setSpinStage] = useState('idle'); // 'idle' | 'spin1' | 'pause' | 'spin2' | 'finished'
  const [currentSpinInfo, setCurrentSpinInfo] = useState({ round: 0, rank: null, index: null });

  // High-performance direct DOM refs (Zero React re-render during 15s RAF spin)
  const wheelDishRef = useRef(null);
  const ballElemRef = useRef(null);
  const ballShadowRef = useRef(null);
  const ballGlintRef = useRef(null);

  // Persistent geometry coordinates stored in refs
  const currentWheelRotRef = useRef(0);
  const currentBallAngleRef = useRef(0);
  const currentBallRadiusRef = useRef(95);

  // Direct GPU DOM updater (Bypasses React Virtual DOM reconciliation completely)
  const updateWheelAndBallDOM = (wheelDeg, bAngleDeg, bRadiusPx) => {
    if (wheelDishRef.current) {
      wheelDishRef.current.style.transform = `rotate(${wheelDeg}deg) translateZ(0)`;
    }
    const rad = (bAngleDeg * Math.PI) / 180;
    const bx = 150 + bRadiusPx * Math.sin(rad);
    const by = 150 - bRadiusPx * Math.cos(rad);

    if (ballElemRef.current) {
      ballElemRef.current.setAttribute('cx', bx);
      ballElemRef.current.setAttribute('cy', by);
    }
    if (ballShadowRef.current) {
      ballShadowRef.current.setAttribute('cx', bx + 1.8);
      ballShadowRef.current.setAttribute('cy', by + 2.5);
    }
    if (ballGlintRef.current) {
      ballGlintRef.current.setAttribute('cx', bx - 1.8);
      ballGlintRef.current.setAttribute('cy', by - 1.8);
    }
  };

  // Results & History
  const [history, setHistory] = useState(['9', 'K', '0', '4', '9']);
  const [lastWinResult, setLastWinResult] = useState(null);
  const [soundOn, setSoundOn] = useState(true);
  const [showRuleModal, setShowRuleModal] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  // Side Arcade Bulbs blinking stage
  const [bulbPhase, setBulbPhase] = useState(0);

  // Wheel animation refs
  const animFrameRef = useRef(null);
  const pauseTimerRef = useRef(null);
  const spinStartRef = useRef(0);

  // Long-press to clear individual cell bet
  const [pressingCell, setPressingCell] = useState(null);
  const longPressTimerRef = useRef(null);
  const longPressTriggeredRef = useRef(false);
  const pressStartPosRef = useRef(null);

  // Initial DOM synchronization on mount
  useEffect(() => {
    updateWheelAndBallDOM(
      currentWheelRotRef.current,
      currentBallAngleRef.current,
      currentBallRadiusRef.current
    );
  }, []);

  // Load history from backend
  useEffect(() => {
    const loadHistory = async () => {
      try {
        const res = await apiClient.getCardWheelHistory(8);
        if (res?.history && res.history.length > 0) {
          setHistory(res.history);
        }
      } catch (e) {
        // Fallback default history
      }
    };
    loadHistory();
  }, []);

  // Bulb cycling animation timer during idle only (never during spin so 0 re-renders occur)
  useEffect(() => {
    if (spinning) return;
    const interval = setInterval(() => {
      setBulbPhase((p) => (p + 1) % 4);
    }, 700);
    return () => clearInterval(interval);
  }, [spinning]);

  // Total current staked MMK
  const totalStake = useMemo(() => {
    return Object.values(bets).reduce((sum, amt) => sum + (Number(amt) || 0), 0);
  }, [bets]);

  // Toggle Sound
  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    audio.enabled = next;
    if (next) audio.playChip();
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressStartPosRef.current = null;
    setPressingCell(null);
  };

  const handleCellPointerDown = (choice, e) => {
    if (spinning || (e.pointerType === 'mouse' && e.button !== 0)) return;
    longPressTriggeredRef.current = false;
    cancelLongPress();

    if ((bets[choice] || 0) <= 0) return;

    pressStartPosRef.current = { x: e.clientX, y: e.clientY };
    setPressingCell(choice);

    longPressTimerRef.current = setTimeout(() => {
      longPressTriggeredRef.current = true;
      longPressTimerRef.current = null;
      pressStartPosRef.current = null;
      setPressingCell(null);
      audio.playClear();
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        try {
          navigator.vibrate(30);
        } catch (_) {}
      }
      setBets((prev) => {
        if (!prev[choice]) return prev;
        const next = { ...prev };
        delete next[choice];
        return next;
      });
      setErrorMessage('');
    }, LONG_PRESS_CLEAR_MS);
  };

  const handleCellPointerMove = (e) => {
    if (!longPressTimerRef.current || !pressStartPosRef.current) return;
    if (Math.hypot(e.clientX - pressStartPosRef.current.x, e.clientY - pressStartPosRef.current.y) > 10) {
      cancelLongPress();
    }
  };

  const getCellPressProps = (choice) => ({
    onPointerDown: (e) => handleCellPointerDown(choice, e),
    onPointerMove: handleCellPointerMove,
    onPointerUp: cancelLongPress,
    onPointerLeave: cancelLongPress,
    onPointerCancel: cancelLongPress,
    onContextMenu: (e) => e.preventDefault(),
    style: { WebkitTouchCallout: 'none', touchAction: 'manipulation' },
  });

  // Add chip to cell
  const handleCellClick = (choice) => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    if (spinning) return;
    audio.playChip();
    setErrorMessage('');
    setBets((prev) => {
      const current = prev[choice] || 0;
      return {
        ...prev,
        [choice]: current + selectedChip,
      };
    });
  };

  // Clear all bets
  const handleClearBets = () => {
    if (spinning) return;
    audio.playClear();
    if (totalStake > 0) {
      setPreviousBets({ ...bets });
    }
    setBets({});
    setErrorMessage('');
  };

  // Double current bets or Re-bet
  const handleDoubleOrRebet = () => {
    if (spinning) return;
    audio.playChip();
    if (totalStake > 0) {
      // Double existing bets
      setBets((prev) => {
        const next = {};
        Object.keys(prev).forEach((k) => {
          next[k] = prev[k] * 2;
        });
        return next;
      });
    } else if (previousBets && Object.keys(previousBets).length > 0) {
      // Re-bet previous layout
      setBets({ ...previousBets });
    }
  };

  // Trigger Wheel Spin (2 consecutive spins per bet)
  const handleSpin = async () => {
    if (spinning) return;
    if (totalStake <= 0) {
      setErrorMessage(
        lang === 'mm'
          ? 'ကျေးဇူးပြု၍ လောင်းကြေး အရင်ရွေးချယ်ပါ (Place a bet first)'
          : 'Please place a bet first'
      );
      return;
    }

    const currentBal = Number(user?.balance || 0);
    if (currentBal < totalStake) {
      setErrorMessage(lang === 'mm' ? 'လက်ကျန်ငွေ မလုံလောက်ပါ (Insufficient balance)' : 'Insufficient balance');
      if (onOpenDeposit) onOpenDeposit();
      return;
    }

    cancelLongPress();
    setErrorMessage('');
    setSpinning(true);
    setSpinStage('spin1');
    setCurrentSpinInfo({ round: 1, rank: null, index: null });
    setLastWinResult(null);
    setPreviousBets({ ...bets });

    // Format bets for API
    const betsPayload = Object.entries(bets).map(([choice, stake]) => ({
      choice,
      stake,
    }));

    try {
      const res = await apiClient.spinCardWheel({ bets: betsPayload });

      if (res && res.status === 'success') {
        const spin1 = res.spin_1 || { sector: res.sector || {}, hit_rank: res.hit_rank || '0' };
        const hasSecondSpin = Boolean(res.has_second_spin ?? res.spin_2);
        const spin2 = hasSecondSpin ? res.spin_2 : null;

        const winIndex1 = spin1.sector?.index ?? 0;
        const winRank1 = spin1.hit_rank || '0';

        // 1. Run 1st Spin Animation (15 seconds)
        runRouletteAnimation(winIndex1, () => {
          // Spin 1 completed!
          audio.playBallSnap();
          setCurrentSpinInfo({ round: 1, rank: winRank1, index: winIndex1 });

          // RULE: If 1st Spin lands on CUSH (0), game ends immediately — NO 2nd Spin!
          if (!hasSecondSpin || !spin2) {
            setSpinStage('finished');
            setSpinning(false);
            setLastWinResult(res);

            // Update history strip with Spin 1 (CUSH 0) only
            setHistory((prev) => [String(winRank1), ...prev.slice(0, 7)]);

            if (res.is_win) {
              audio.playWin(false);
            }
            if (onBalanceChange) onBalanceChange();
            if (refreshProfile) refreshProfile();
            return;
          }

          const winIndex2 = spin2.sector?.index ?? 0;
          const winRank2 = spin2.hit_rank || '0';

          setSpinStage('pause');

          // 1.2s suspense pause before 2nd spin launch
          pauseTimerRef.current = setTimeout(() => {
            setSpinStage('spin2');
            setCurrentSpinInfo({ round: 2, rank: null, index: null });

            // 2. Run 2nd Spin Animation (15 seconds)
            runRouletteAnimation(winIndex2, () => {
              // Spin 2 completed!
              audio.playBallSnap();
              setCurrentSpinInfo({ round: 2, rank: winRank2, index: winIndex2 });
              setSpinStage('finished');
              setSpinning(false);
              setLastWinResult(res);

              // Update history strip with both spins!
              setHistory((prev) => [String(winRank2), String(winRank1), ...prev.slice(0, 6)]);

              // Sound celebration (fanfare if tie 49x)
              if (res.is_win) {
                audio.playWin(res.is_tie);
              }

              if (onBalanceChange) onBalanceChange();
              if (refreshProfile) refreshProfile();
            });
          }, 1200);
        });
      } else {
        setSpinning(false);
        setSpinStage('idle');
        setErrorMessage(res.message || 'Spin failed. Please try again.');
      }
    } catch (err) {
      setSpinning(false);
      setSpinStage('idle');
      setErrorMessage(err.message || 'Spin failed. Network error.');
    }
  };

  // High-performance authentic physics animation for Wheel & Ball (15-second suspense)
  const runRouletteAnimation = (targetPocketIndex, onComplete) => {
    const anglePerPocket = 360 / 24; // 15 degrees per pocket
    const pocketOffsetAngle = targetPocketIndex * anglePerPocket;

    const DURATION = 15000; // Strictly 15 seconds
    const startTime = performance.now();
    spinStartRef.current = startTime;

    // Wheel initial state:
    // Heavy brass flywheel rotating clockwise (+) with gentle bearing friction
    const initialWheelRot = currentWheelRotRef.current % 360;
    const totalWheelRevs = 6;
    const wheelTravel = 360 * totalWheelRevs;
    const finalWheelRot = initialWheelRot + wheelTravel;

    // Ball initial state:
    // Ball launched Counter-Clockwise (-) opposite to the wheel rotation
    // Total relative travel against the oncoming wheel pocket: 18 revolutions
    const totalBallRevs = 18;
    const totalRelativeTravel = 360 * totalBallRevs;

    let lastTickAngle = null;
    let lastTickTime = startTime;
    let hasPlayedSnap = false;

    const animate = (now) => {
      const elapsed = Math.max(0, now - startTime);
      const u = Math.min(1, elapsed / DURATION);

      // ---------------------------------------------------------------------
      // 1. WHEEL PHYSICS (Clockwise, high inertia flywheel with smooth friction)
      // ---------------------------------------------------------------------
      const wheelProgress = (u - 0.15 * u * u) / 0.85;
      const curWheelRot = initialWheelRot + wheelTravel * wheelProgress;

      // Exact world angle of the target pocket on the wheel
      const targetPocketWorldAngle = curWheelRot + pocketOffsetAngle;

      // ---------------------------------------------------------------------
      // 2. BALL ORBITAL ANGLE (Counter-Clockwise with C^2 Hermite Deceleration)
      // ---------------------------------------------------------------------
      // Smooth continuous Hermite curve: f(0)=0, f(1)=1, f'(1)=0, f''(1)=0 (zero jerks!)
      const f_u = 1 - Math.pow(1 - u, 3) * (1 + 2 * u);
      const relAngle = -totalRelativeTravel * (1 - f_u);

      // Pocket Fret Bouncing (13.0s to 14.7s / u in [0.86, 0.98])
      // When ball strikes oncoming brass frets, it deflects and rattles
      let bounceAngle = 0;
      let bounceRadius = 0;
      if (u >= 0.86 && u < 0.98) {
        const tau = (u - 0.86) / 0.12; // 0 to 1
        const decay = Math.pow(1 - tau, 2);
        // Angular hop back and forth across frets
        bounceAngle = 10 * decay * Math.sin(tau * Math.PI * 3);
        // Micro vertical hop over fret divider
        bounceRadius = 3.5 * decay * Math.abs(Math.sin(tau * Math.PI * 3));
      }

      // Ball World Angle = Target Pocket World Angle + Relative Travel + Fret Bounce
      const curBallAngle = targetPocketWorldAngle + relAngle + bounceAngle;

      // ---------------------------------------------------------------------
      // 3. BALL RADIUS (Track Descent from Outer Rim to Pocket Center)
      // ---------------------------------------------------------------------
      // u < 0.70 (0 - 10.5s): Centrifugal force holds ball on outer rim track (121px)
      // 0.70 <= u <= 0.88 (10.5s - 13.2s): Smooth descent from 121px down to 95px
      // u > 0.88 (13.2s - 15.0s): Ball is inside pocket ring (95px + fret micro-hops)
      let curRadius = 121;
      if (u >= 0.70 && u < 0.88) {
        const s = (u - 0.70) / 0.18;
        const h_s = 3 * s * s - 2 * s * s * s; // Smoothstep
        curRadius = 121 - (121 - 95) * h_s;
      } else if (u >= 0.88) {
        curRadius = 95 + bounceRadius;
      }

      // ---------------------------------------------------------------------
      // DIRECT HARDWARE GPU DOM UPDATE (Zero React state re-render overhead!)
      // ---------------------------------------------------------------------
      updateWheelAndBallDOM(curWheelRot, curBallAngle, curRadius);

      // ---------------------------------------------------------------------
      // 4. REALISTIC ARCADE AUDIO SYNC
      // ---------------------------------------------------------------------
      if (lastTickAngle === null) lastTickAngle = curBallAngle;
      const angleMoved = Math.abs(curBallAngle - lastTickAngle);
      const timeSinceTick = now - lastTickTime;

      if (u < 0.86) {
        // Upper Track Ticks (interval widens as ball decelerates: 40ms -> 300ms)
        const minInterval = 40 + Math.pow(u / 0.86, 2.5) * 320;
        if (angleMoved >= 12 && timeSinceTick >= minInterval) {
          const tickPitch = 750 - (u / 0.86) * 250 + Math.random() * 80;
          audio.playTick(tickPitch);
          lastTickAngle = curBallAngle;
          lastTickTime = now;
        }
      } else if (u < 0.98) {
        // Pocket Fret Clatter / Rattling as ball hits dividers
        if (timeSinceTick >= 85) {
          const fretPitch = 480 + Math.random() * 140;
          audio.playFretClick(fretPitch);
          lastTickAngle = curBallAngle;
          lastTickTime = now;
        }
      } else if (u >= 0.98 && !hasPlayedSnap) {
        // Final solid pocket snap
        hasPlayedSnap = true;
        audio.playBallSnap();
      }

      // ---------------------------------------------------------------------
      // 5. ANIMATION COMPLETION
      // ---------------------------------------------------------------------
      if (u < 1) {
        animFrameRef.current = requestAnimationFrame(animate);
      } else {
        // Snap locked directly to pocket in refs and DOM
        currentWheelRotRef.current = finalWheelRot % 360;
        currentBallAngleRef.current = (finalWheelRot + pocketOffsetAngle) % 360;
        currentBallRadiusRef.current = 95;
        updateWheelAndBallDOM(currentWheelRotRef.current, currentBallAngleRef.current, 95);
        if (onComplete) onComplete();
      }
    };

    animFrameRef.current = requestAnimationFrame(animate);
  };

  useEffect(() => {
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      if (pauseTimerRef.current) clearTimeout(pauseTimerRef.current);
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    };
  }, []);

  return (
    <div className="w-full max-w-[420px] mx-auto select-none font-sans text-slate-100">
      {/* =========================================================================
          ARCADE CABINET OUTER SHELL (Dark Walnut Wood + Brass Metallic Bevel)
          ========================================================================= */}
      <div className="relative rounded-3xl p-3 sm:p-4 shadow-2xl overflow-hidden border-4 border-[#8e6827] bg-gradient-to-b from-[#1b110a] via-[#2a180e] to-[#120b06] shadow-[0_15px_40px_rgba(0,0,0,0.9)]">
        
        {/* Vintage Brass Corner Rivets */}
        <div className="absolute top-2 left-2 w-2.5 h-2.5 rounded-full bg-gradient-to-br from-amber-200 to-amber-700 shadow-sm border border-amber-900/60" />
        <div className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-gradient-to-br from-amber-200 to-amber-700 shadow-sm border border-amber-900/60" />
        <div className="absolute bottom-2 left-2 w-2.5 h-2.5 rounded-full bg-gradient-to-br from-amber-200 to-amber-700 shadow-sm border border-amber-900/60" />
        <div className="absolute bottom-2 right-2 w-2.5 h-2.5 rounded-full bg-gradient-to-br from-amber-200 to-amber-700 shadow-sm border border-amber-900/60" />

        {/* 1. TOP HEADER BAR */}
        <div className="flex items-center justify-between gap-2 mb-2 px-1">
          {/* Back Button */}
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="w-8 h-8 rounded-lg bg-gradient-to-b from-[#3a2213] to-[#1f120a] border border-[#d4af37]/60 flex items-center justify-center text-amber-300 hover:text-white shadow-md active:scale-95 transition-transform cursor-pointer"
              title="Back"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}

          {/* Ornate Gold Banner Title: "ROYAL CROWN" */}
          <div className="flex-1 flex justify-center">
            <div className="relative px-4 py-1 rounded-xl bg-gradient-to-b from-[#2a170b] via-[#3a2213] to-[#1a0e07] border-2 border-[#d4af37] shadow-[0_2px_10px_rgba(212,175,55,0.3)]">
              {/* Filigree corner accents */}
              <span className="absolute -top-1 -left-1 text-[10px] text-amber-400">❖</span>
              <span className="absolute -top-1 -right-1 text-[10px] text-amber-400">❖</span>
              <h1 className="text-sm sm:text-base font-serif font-black tracking-widest text-transparent bg-clip-text bg-gradient-to-b from-[#fff2a8] via-[#e5b338] to-[#916b18] drop-shadow-[0_2px_3px_rgba(0,0,0,0.9)] uppercase">
                ROYAL CROWN
              </h1>
            </div>
          </div>

          {/* Digital LED Balance Display */}
          <div className="bg-[#0a0604] border border-[#d4af37]/80 rounded-lg px-2.5 py-0.5 text-right shadow-inner min-w-[90px]">
            <span className="text-[9px] text-amber-400/90 font-bold tracking-wider block leading-none">
              BALANCE:
            </span>
            <span className="text-xs sm:text-sm font-mono font-black text-amber-300 drop-shadow-[0_0_6px_rgba(251,191,36,0.6)]">
              {Number(user?.balance ?? 0).toLocaleString()}
            </span>
          </div>
        </div>

        {/* 2. HISTORY SUB-BAR */}
        <div className="flex items-center justify-between bg-[#150d08] border border-amber-900/60 rounded-xl px-2 py-1 mb-2.5 shadow-inner">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setShowRuleModal(true)}
              className="text-amber-400/80 hover:text-amber-300 p-1 cursor-pointer transition-colors"
              title="Game Rules & Multipliers"
            >
              <HelpCircle className="w-4 h-4" />
            </button>
            <span className="text-[10px] font-black text-amber-300/80 tracking-wider">
              HISTORY:
            </span>
          </div>

          {/* Mini Playing Cards History Strip */}
          <div className="flex items-center gap-1.5 overflow-hidden">
            {history.slice(0, 6).map((card, idx) => {
              const isZero = card === '0' || card === 'CUSH';
              const isRoyal = ['K', 'Q', 'J'].includes(card);
              return (
                <div
                  key={idx}
                  className={`w-6 h-7 rounded sm:rounded-md flex items-center justify-center font-mono font-black text-xs shadow-md transition-all ${
                    idx === 0 ? 'scale-105 ring-1 ring-amber-400' : 'opacity-85'
                  } ${
                    isZero
                      ? 'bg-rose-950 text-rose-300 border border-rose-500'
                      : isRoyal
                      ? 'bg-blue-950 text-blue-300 border border-blue-500'
                      : 'bg-emerald-950 text-emerald-300 border border-emerald-600'
                  }`}
                >
                  {isZero ? '0' : card}
                </div>
              );
            })}
          </div>

          {/* Sound Toggle */}
          <button
            onClick={toggleSound}
            className="text-amber-400/80 hover:text-amber-300 p-1 cursor-pointer transition-colors"
            title={soundOn ? 'Sound Mute' : 'Sound On'}
          >
            {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
        </div>

        {/* Double-Spin Status Tracker Pill */}
        {spinning && (
          <div className="flex justify-center mb-1 animate-fade-in">
            {spinStage === 'spin1' && (
              <div className="px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400 text-amber-300 font-mono text-xs font-black animate-pulse flex items-center gap-1.5 shadow-[0_0_10px_rgba(245,158,11,0.5)]">
                <RotateCcw className="w-3.5 h-3.5 animate-spin" />
                <span>SPIN 1 OF 2 IN PROGRESS...</span>
              </div>
            )}
            {spinStage === 'pause' && (
              <div className="px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400 text-emerald-300 font-mono text-xs font-black flex items-center gap-1.5 shadow-[0_0_10px_rgba(16,185,129,0.5)]">
                <span>✓ 1st SPIN: <strong className="text-white text-sm bg-black/50 px-1.5 py-0.5 rounded">[{currentSpinInfo.rank}]</strong> ➔ LAUNCHING 2nd SPIN...</span>
              </div>
            )}
            {spinStage === 'spin2' && (
              <div className="px-3 py-1 rounded-full bg-blue-500/20 border border-blue-400 text-blue-300 font-mono text-xs font-black animate-pulse flex items-center gap-1.5 shadow-[0_0_10px_rgba(59,130,246,0.5)]">
                <RotateCcw className="w-3.5 h-3.5 animate-spin" />
                <span>SPIN 2 OF 2 IN PROGRESS...</span>
              </div>
            )}
          </div>
        )}

        {/* 3. CENTRAL ROULETTE WHEEL CONTAINER */}
        <div className="relative flex justify-center items-center my-1">
          {/* Wheel SVG Component */}
          <div className="relative w-[280px] h-[280px] sm:w-[300px] sm:h-[300px] flex items-center justify-center">
            
            {/* Outer Walnut Wood Bezel + Brass Rivet Ring */}
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none"
              viewBox="0 0 300 300"
            >
              <defs>
                <radialGradient id="walnutWood" cx="50%" cy="50%" r="50%">
                  <stop offset="60%" stopColor="#25140b" />
                  <stop offset="85%" stopColor="#442614" />
                  <stop offset="100%" stopColor="#150a04" />
                </radialGradient>
                <linearGradient id="brassMetallic" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#fff3b0" />
                  <stop offset="40%" stopColor="#d4af37" />
                  <stop offset="70%" stopColor="#8c6d1d" />
                  <stop offset="100%" stopColor="#5c450c" />
                </linearGradient>
                <radialGradient id="feltGreenGrad" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#0a3317" />
                  <stop offset="70%" stopColor="#0f4821" />
                  <stop offset="100%" stopColor="#082b13" />
                </radialGradient>
              </defs>

              {/* Outer Wood Ring */}
              <circle cx="150" cy="150" r="148" fill="url(#walnutWood)" stroke="#8e6827" strokeWidth="3" />
              {/* Outer Brass Lip */}
              <circle cx="150" cy="150" r="140" fill="none" stroke="url(#brassMetallic)" strokeWidth="2.5" />
              <circle cx="150" cy="150" r="136" fill="none" stroke="#25140b" strokeWidth="1" />

              {/* 24 Brass Rivet Studs around the wood ring */}
              {Array.from({ length: 24 }).map((_, i) => {
                const angle = (i * 15 * Math.PI) / 180;
                const rx = 150 + Math.cos(angle) * 144;
                const ry = 150 + Math.sin(angle) * 144;
                return (
                  <circle
                    key={i}
                    cx={rx}
                    cy={ry}
                    r="2.2"
                    fill="url(#brassMetallic)"
                    stroke="#422e06"
                    strokeWidth="0.5"
                  />
                );
              })}

              {/* Inner Ball Track (Felt Green) */}
              <circle cx="150" cy="150" r="132" fill="url(#feltGreenGrad)" stroke="#1a532d" strokeWidth="2" />
            </svg>

            {/* Rotating Wheel Dish (Carries the 24 Pockets & Central Spindle) */}
            <div
              ref={wheelDishRef}
              className="absolute w-[240px] h-[240px] rounded-full"
              style={{
                transform: 'rotate(0deg) translateZ(0)',
                willChange: 'transform',
              }}
            >
              <svg className="w-full h-full" viewBox="0 0 240 240">
                <defs>
                  <linearGradient id="goldSpoke" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#fff1a8" />
                    <stop offset="50%" stopColor="#d4af37" />
                    <stop offset="100%" stopColor="#7a5a12" />
                  </linearGradient>
                  <radialGradient id="centerDome" cx="40%" cy="35%" r="60%">
                    <stop offset="0%" stopColor="#ffffff" />
                    <stop offset="30%" stopColor="#fff3b0" />
                    <stop offset="70%" stopColor="#d4af37" />
                    <stop offset="100%" stopColor="#5c440d" />
                  </radialGradient>
                </defs>

                {/* 24 Radial Pockets */}
                {ROYAL_CROWN_SECTORS.map((sec, idx) => {
                  const angle = idx * 15; // 15 degrees per pocket
                  const radStart = ((angle - 7.5 - 90) * Math.PI) / 180;
                  const radEnd = ((angle + 7.5 - 90) * Math.PI) / 180;
                  const R_OUT = 118;
                  const R_IN = 72;

                  const x1 = 120 + R_OUT * Math.cos(radStart);
                  const y1 = 120 + R_OUT * Math.sin(radStart);
                  const x2 = 120 + R_OUT * Math.cos(radEnd);
                  const y2 = 120 + R_OUT * Math.sin(radEnd);
                  const x3 = 120 + R_IN * Math.cos(radEnd);
                  const y3 = 120 + R_IN * Math.sin(radEnd);
                  const x4 = 120 + R_IN * Math.cos(radStart);
                  const y4 = 120 + R_IN * Math.sin(radStart);

                  const pathD = `M ${x1} ${y1} A ${R_OUT} ${R_OUT} 0 0 1 ${x2} ${y2} L ${x3} ${y3} A ${R_IN} ${R_IN} 0 0 0 ${x4} ${y4} Z`;

                  // Center position for label text
                  const midRad = ((angle - 90) * Math.PI) / 180;
                  const textR = 95;
                  const tx = 120 + textR * Math.cos(midRad);
                  const ty = 120 + textR * Math.sin(midRad);

                  const isWinningPocket = !spinning
                    ? (lastWinResult?.spin_1?.sector?.index === sec.index || lastWinResult?.spin_2?.sector?.index === sec.index || lastWinResult?.sector?.index === sec.index)
                    : (spinStage === 'pause' && currentSpinInfo?.index === sec.index);

                  const isRoyal = ['J', 'Q', 'K'].includes(sec.rank);

                  return (
                    <g key={sec.index}>
                      {/* Pocket Background */}
                      <path
                        d={pathD}
                        fill={isWinningPocket ? '#ca8a04' : sec.is_cush ? '#b91c1c' : isRoyal ? '#1d4ed8' : '#14532d'}
                        stroke={isWinningPocket ? '#fde047' : 'url(#goldSpoke)'}
                        strokeWidth={isWinningPocket ? '2.5' : '1.2'}
                      />
                      {/* Card Rank Label */}
                      <text
                        x={tx}
                        y={ty}
                        fill={sec.is_cush ? '#ffffff' : isRoyal ? '#bfdbfe' : '#fef08a'}
                        stroke={sec.is_cush ? '#7f1d1d' : isRoyal ? '#1e3a8a' : '#062810'}
                        strokeWidth="0.4"
                        fontSize="11.5"
                        fontWeight="900"
                        fontFamily="Outfit, Noto Sans Myanmar, sans-serif"
                        textAnchor="middle"
                        dominantBaseline="central"
                        transform={`rotate(${angle}, ${tx}, ${ty})`}
                      >
                        {sec.label}
                      </text>
                    </g>
                  );
                })}

                {/* Inner Brass Rim */}
                <circle cx="120" cy="120" r="72" fill="none" stroke="url(#goldSpoke)" strokeWidth="2.5" />
                <circle cx="120" cy="120" r="68" fill="#0f4821" stroke="#082912" strokeWidth="2" />

                {/* 4-Spoke Central Brass Crossbar / Turret Spinner */}
                <g transform="translate(120, 120)">
                  {/* Crossbar 4 arms */}
                  {[0, 90, 180, 270].map((armAngle) => (
                    <g key={armAngle} transform={`rotate(${armAngle})`}>
                      <rect
                        x="-3.5"
                        y="-48"
                        width="7"
                        height="48"
                        rx="3.5"
                        fill="url(#goldSpoke)"
                        stroke="#4a3608"
                        strokeWidth="0.8"
                      />
                      {/* Turned brass knob */}
                      <circle cx="0" cy="-48" r="5" fill="url(#centerDome)" stroke="#5c440d" strokeWidth="1" />
                    </g>
                  ))}
                  {/* Center Polished Brass Dome */}
                  <circle cx="0" cy="0" r="16" fill="url(#centerDome)" stroke="#4a3608" strokeWidth="1.5" />
                  <circle cx="-3" cy="-3" r="4" fill="#ffffff" opacity="0.6" />
                </g>
              </svg>
            </div>

            {/* Realistically Shaded 3D Ivory White Ball in SVG Coordinates (Zero CSS Scale Error) */}
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none z-20"
              viewBox="0 0 300 300"
            >
              <defs>
                <radialGradient id="ballIvory3D" cx="35%" cy="30%" r="65%">
                  <stop offset="0%" stopColor="#ffffff" />
                  <stop offset="35%" stopColor="#f8fafc" />
                  <stop offset="70%" stopColor="#cbd5e1" />
                  <stop offset="100%" stopColor="#64748b" />
                </radialGradient>
                <radialGradient id="ballShadow3D" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="rgba(0,0,0,0.85)" />
                  <stop offset="60%" stopColor="rgba(0,0,0,0.4)" />
                  <stop offset="100%" stopColor="rgba(0,0,0,0)" />
                </radialGradient>
              </defs>

              {/* Realistic Contact Shadow on Track */}
              <ellipse
                ref={ballShadowRef}
                cx="150"
                cy={150 - 95 + 2.5}
                rx="6.5"
                ry="4.5"
                fill="url(#ballShadow3D)"
              />

              {/* 3D Ivory Ball Body */}
              <circle
                ref={ballElemRef}
                cx="150"
                cy={150 - 95}
                r="6.5"
                fill="url(#ballIvory3D)"
                stroke="#ffffff"
                strokeWidth="0.8"
                style={{
                  filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.7))',
                }}
              />

              {/* Specular Glint Highlight */}
              <circle
                ref={ballGlintRef}
                cx="148.2"
                cy={150 - 95 - 1.8}
                r="1.8"
                fill="#ffffff"
                opacity="0.9"
              />
            </svg>
          </div>
        </div>

        {/* 4. RETRO NEON-GREEN LED BETTING GRID SECTION */}
        <div className="relative my-2 flex items-stretch gap-1.5 sm:gap-2">
          
          {/* Left Arcade Bulbs Column */}
          <div className="flex flex-col justify-between py-1 px-0.5 bg-[#170e08] border border-amber-900/60 rounded-lg shadow-inner">
            {['#eab308', '#f97316', '#22c55e', '#3b82f6', '#f8fafc', '#ef4444'].map((color, i) => {
              const active = (bulbPhase + i) % 2 === 0;
              return (
                <div
                  key={i}
                  className="w-2.5 h-2.5 rounded-full transition-all duration-150"
                  style={{
                    backgroundColor: active ? color : '#3a2717',
                    boxShadow: active ? `0 0 6px ${color}` : 'none',
                  }}
                />
              );
            })}
          </div>

          {/* Center Neon-Green Grid Panel */}
          <div className="flex-1 flex flex-col relative rounded-2xl p-2 bg-[#05130b] border-2 border-[#00ff66] shadow-[0_0_15px_rgba(0,255,102,0.4),inset_0_0_12px_rgba(0,255,102,0.2)]">
            
            {/* Main Grid Structure */}
            <div className="grid grid-cols-5 gap-1.5 flex-1">
              
              {/* Left 4 Columns: Rows 1, 2, 3 */}
              <div className="col-span-4 flex flex-col gap-1.5">
                
                {/* ROW 1: [2, 3, 4, 5] */}
                <div className="grid grid-cols-4 gap-1.5">
                  {['2', '3', '4', '5'].map((card) => {
                    const betAmt = bets[card] || 0;
                    const isPressing = pressingCell === card;
                    const isWinningCell = (spinning && spinStage === 'pause')
                      ? currentSpinInfo?.rank === card
                      : (!spinning && (lastWinResult?.spin_1?.hit_rank === card || lastWinResult?.spin_2?.hit_rank === card || lastWinResult?.hit_rank === card));
                    return (
                      <button
                        key={card}
                        onClick={() => handleCellClick(card)}
                        {...getCellPressProps(card)}
                        disabled={spinning}
                        className={`relative h-11 sm:h-12 rounded-lg flex flex-col items-center justify-center font-mono transition-all cursor-pointer border ${
                          isPressing
                            ? 'bg-rose-600/45 border-rose-400 shadow-[0_0_20px_rgba(244,63,94,0.95)] ring-2 ring-rose-400/80 scale-95 animate-pulse'
                            : isWinningCell
                            ? 'bg-amber-400/40 border-amber-300 shadow-[0_0_15px_#f59e0b] scale-105'
                            : betAmt > 0
                            ? 'bg-[#0f381e] border-[#00ff66] shadow-[0_0_8px_rgba(0,255,102,0.6)]'
                            : 'bg-[#062012]/80 hover:bg-[#0b331c] border-[#00ff66]/60 active:scale-95'
                        }`}
                      >
                        {/* Card Digit */}
                        <span className="text-base sm:text-lg font-black text-[#fef08a] drop-shadow-[0_0_5px_rgba(254,240,138,0.8)]">
                          {card}
                        </span>

                        {/* Placed Chip Badge */}
                        {betAmt > 0 && (
                          <div className="absolute -bottom-1 text-[9px] font-mono font-black px-1.5 py-0.2 rounded-full bg-amber-500 text-slate-950 shadow-md">
                            {betAmt >= 1000 ? `${betAmt / 1000}K` : betAmt}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* ROW 2: [6, 7, 8, 9] */}
                <div className="grid grid-cols-4 gap-1.5">
                  {['6', '7', '8', '9'].map((card) => {
                    const betAmt = bets[card] || 0;
                    const isPressing = pressingCell === card;
                    const isWinningCell = (spinning && spinStage === 'pause')
                      ? currentSpinInfo?.rank === card
                      : (!spinning && (lastWinResult?.spin_1?.hit_rank === card || lastWinResult?.spin_2?.hit_rank === card || lastWinResult?.hit_rank === card));
                    return (
                      <button
                        key={card}
                        onClick={() => handleCellClick(card)}
                        {...getCellPressProps(card)}
                        disabled={spinning}
                        className={`relative h-11 sm:h-12 rounded-lg flex flex-col items-center justify-center font-mono transition-all cursor-pointer border ${
                          isPressing
                            ? 'bg-rose-600/45 border-rose-400 shadow-[0_0_20px_rgba(244,63,94,0.95)] ring-2 ring-rose-400/80 scale-95 animate-pulse'
                            : isWinningCell
                            ? 'bg-amber-400/40 border-amber-300 shadow-[0_0_15px_#f59e0b] scale-105'
                            : betAmt > 0
                            ? 'bg-[#0f381e] border-[#00ff66] shadow-[0_0_8px_rgba(0,255,102,0.6)]'
                            : 'bg-[#062012]/80 hover:bg-[#0b331c] border-[#00ff66]/60 active:scale-95'
                        }`}
                      >
                        <span className="text-base sm:text-lg font-black text-[#fef08a] drop-shadow-[0_0_5px_rgba(254,240,138,0.8)]">
                          {card}
                        </span>

                        {betAmt > 0 && (
                          <div className="absolute -bottom-1 text-[9px] font-mono font-black px-1.5 py-0.2 rounded-full bg-amber-500 text-slate-950 shadow-md">
                            {betAmt >= 1000 ? `${betAmt / 1000}K` : betAmt}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* ROW 3: [J, Q, K] (Royal Blue Theme) */}
                <div className="grid grid-cols-3 gap-1.5">
                  {['J', 'Q', 'K'].map((card) => {
                    const betAmt = bets[card] || 0;
                    const isPressing = pressingCell === card;
                    const isWinningCell = (spinning && spinStage === 'pause')
                      ? currentSpinInfo?.rank === card
                      : (!spinning && (lastWinResult?.spin_1?.hit_rank === card || lastWinResult?.spin_2?.hit_rank === card || lastWinResult?.hit_rank === card));
                    return (
                      <button
                        key={card}
                        onClick={() => handleCellClick(card)}
                        {...getCellPressProps(card)}
                        disabled={spinning}
                        className={`relative h-11 sm:h-12 rounded-lg flex flex-col items-center justify-center font-mono transition-all cursor-pointer border ${
                          isPressing
                            ? 'bg-rose-600/45 border-rose-400 shadow-[0_0_20px_rgba(244,63,94,0.95)] ring-2 ring-rose-400/80 scale-95 animate-pulse'
                            : isWinningCell
                            ? 'bg-amber-400/40 border-amber-300 shadow-[0_0_15px_#f59e0b] scale-105'
                            : betAmt > 0
                            ? 'bg-[#1e3a8a] border-[#3b82f6] shadow-[0_0_10px_rgba(59,130,246,0.8)]'
                            : 'bg-[#0f172a]/90 hover:bg-[#1e293b] border-[#3b82f6]/70 active:scale-95'
                        }`}
                      >
                        <span className="text-base sm:text-lg font-black text-[#93c5fd] drop-shadow-[0_0_5px_rgba(147,197,253,0.8)]">
                          {card}
                        </span>

                        {betAmt > 0 && (
                          <div className="absolute -bottom-1 text-[9px] font-mono font-black px-1.5 py-0.2 rounded-full bg-amber-500 text-slate-950 shadow-md">
                            {betAmt >= 1000 ? `${betAmt / 1000}K` : betAmt}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right Vertical Box: CUSH (0 / House) */}
              <button
                onClick={() => handleCellClick('CUSH')}
                {...getCellPressProps('CUSH')}
                disabled={spinning}
                className={`relative col-span-1 rounded-lg flex flex-col items-center justify-center font-mono transition-all cursor-pointer border ${
                  pressingCell === 'CUSH'
                    ? 'bg-rose-600/45 border-rose-400 shadow-[0_0_20px_rgba(244,63,94,0.95)] ring-2 ring-rose-400/80 scale-95 animate-pulse'
                    : ((spinning && spinStage === 'pause' && currentSpinInfo?.rank === '0') ||
                   (!spinning && (lastWinResult?.spin_1?.hit_rank === '0' || lastWinResult?.spin_2?.hit_rank === '0' || lastWinResult?.hit_rank === '0')))
                    ? 'bg-rose-500/40 border-rose-400 shadow-[0_0_15px_#ef4444] scale-105'
                    : bets['CUSH'] > 0
                    ? 'bg-[#220d0d] border-rose-500 shadow-[0_0_8px_rgba(239,68,68,0.6)]'
                    : 'bg-[#180909]/80 hover:bg-[#250d0d] border-[#00ff66]/60 active:scale-95'
                }`}
              >
                <div className="flex flex-col items-center leading-tight">
                  <span className="text-xs sm:text-sm font-black text-[#fef08a]">C</span>
                  <span className="text-xs sm:text-sm font-black text-[#fef08a]">U</span>
                  <span className="text-xs sm:text-sm font-black text-[#fef08a]">S</span>
                  <span className="text-xs sm:text-sm font-black text-[#fef08a]">H</span>
                </div>
                <span className="text-[9px] text-amber-400/80 font-bold mt-1">(0)</span>
                {bets['CUSH'] > 0 && (
                  <div className="mt-1 text-[8px] font-mono font-black px-1 rounded-full bg-amber-500 text-slate-950 shadow">
                    {bets['CUSH'] >= 1000 ? `${bets['CUSH'] / 1000}K` : bets['CUSH']}
                  </div>
                )}
              </button>
            </div>

            <div className="mt-1.5 text-center text-[9px] text-emerald-300/70 font-sans tracking-wide">
              {lang === 'mm'
                ? '💡 ထိုးထားသော အကွက်ကို 0.8 စက္ကန့် ဖိထားလျှင် ထိုအကွက်၏ ထိုးကြေးကို ဖျက်နိုင်ပါသည်'
                : '💡 Long-press any bet cell (0.8s) to clear its bet'}
            </div>
          </div>

          {/* Right Arcade Bulbs Column */}
          <div className="flex flex-col justify-between py-1 px-0.5 bg-[#170e08] border border-amber-900/60 rounded-lg shadow-inner">
            {['#22c55e', '#ef4444', '#f8fafc', '#3b82f6', '#f97316', '#eab308'].map((color, i) => {
              const active = (bulbPhase + i + 1) % 2 === 0;
              return (
                <div
                  key={i}
                  className="w-2.5 h-2.5 rounded-full transition-all duration-150"
                  style={{
                    backgroundColor: active ? color : '#3a2717',
                    boxShadow: active ? `0 0 6px ${color}` : 'none',
                  }}
                />
              );
            })}
          </div>
        </div>

        {/* Floating Win Notification Banner */}
        {lastWinResult && !spinning && (
          <div
            className={`my-1.5 p-2 rounded-xl text-center border shadow-lg animate-fade-in ${
              lastWinResult.is_win
                ? lastWinResult.is_tie
                  ? 'bg-gradient-to-r from-amber-500 via-rose-600 to-amber-500 text-white border-amber-300 shadow-[0_0_25px_rgba(245,158,11,0.9)] scale-102'
                  : 'bg-emerald-950 text-emerald-200 border-emerald-500/60'
                : 'bg-rose-950/70 text-rose-300 border-rose-800/40 text-xs'
            }`}
          >
            {/* Round Summary Badges */}
            {lastWinResult.spin_2 ? (
              <div className="flex items-center justify-center gap-2 mb-1">
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-black/50 border border-slate-700 text-slate-300">
                  1st Spin: <strong className="text-amber-300">{lastWinResult.spin_1?.hit_rank || lastWinResult.hit_rank}</strong>
                </span>
                <span className="text-xs text-amber-400 font-bold">➔</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-black/50 border border-slate-700 text-slate-300">
                  2nd Spin: <strong className="text-amber-300">{lastWinResult.spin_2?.hit_rank || lastWinResult.hit_rank}</strong>
                </span>
              </div>
            ) : (
              <div className="flex items-center justify-center gap-2 mb-1">
                <span className="text-[10px] font-mono px-2.5 py-0.5 rounded bg-rose-950/80 border border-rose-500/70 text-rose-200 font-bold">
                  {lang === 'mm'
                    ? '🔴 1st Spin: CUSH (0) — 2nd Spin မရှိပါ (Round Ended)'
                    : '🔴 1st Spin: CUSH (0) — No 2nd Spin (Round Ended)'}
                </span>
              </div>
            )}

            {lastWinResult.is_win ? (
              <div>
                <div className="text-xs font-black tracking-wider uppercase">
                  {lastWinResult.is_tie ? (
                    <span className="flex items-center justify-center gap-1.5 text-yellow-200">
                      <Flame className="w-4 h-4 text-rose-300 animate-bounce" />
                      🔥 DOUBLE TIE 49x MEGA WINNER! 🔥
                      <Flame className="w-4 h-4 text-rose-300 animate-bounce" />
                    </span>
                  ) : !lastWinResult.spin_2 ? (
                    '🔴 CUSH (0) 1st SPIN WINNER! 🎉'
                  ) : (
                    '🎉 CONGRATULATIONS! WINNER! 🎉'
                  )}
                </div>
                <div className="text-base sm:text-lg font-mono font-black text-amber-200">
                  +{Number(lastWinResult.payout).toLocaleString()} MMK ({lastWinResult.multiplier}x)
                </div>
              </div>
            ) : (
              <div>
                {!lastWinResult.spin_2 ? (
                  lang === 'mm' ? (
                    <>1st Spin တွင် <span className="font-bold text-rose-300">[CUSH 0]</span> ကျသွားပါသဖြင့် 2nd Spin မရှိပါ။ CUSH ထိုးထားမှသာ အနိုင်ရပါမည်။</>
                  ) : (
                    <>1st Spin landed on <span className="font-bold text-rose-300">[CUSH 0]</span>, ending the round immediately. Only CUSH bets win.</>
                  )
                ) : (
                  <>Spins landed on <span className="font-bold text-white">[{lastWinResult.spin_1?.hit_rank || '-'}]</span> and <span className="font-bold text-white">[{lastWinResult.spin_2?.hit_rank || '-'}]</span>. Better luck next spin!</>
                )}
              </div>
            )}
          </div>
        )}

        {/* Error message */}
        {errorMessage && (
          <div className="my-1 py-1 px-3 bg-rose-950/90 border border-rose-700/60 rounded-lg text-rose-200 text-xs text-center font-bold">
            {errorMessage}
          </div>
        )}

        {/* 5. BOTTOM CONTROLS & CHIPS */}
        <div className="mt-2.5 pt-2 border-t border-[#8e6827]/40 space-y-2.5">
          
          {/* 4 Casino Chips Selector */}
          <div className="flex items-center justify-center gap-3 sm:gap-4 px-2">
            {CHIP_DENOMINATIONS.map((chip) => {
              const isSelected = selectedChip === chip.value;
              return (
                <button
                  key={chip.value}
                  onClick={() => {
                    audio.playChip();
                    setSelectedChip(chip.value);
                  }}
                  disabled={spinning}
                  className={`relative w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                    isSelected
                      ? 'scale-110 -translate-y-1 shadow-[0_0_15px_#f59e0b] ring-2 ring-amber-300'
                      : 'opacity-85 hover:opacity-100 hover:scale-105'
                  }`}
                  style={{
                    backgroundColor: chip.color,
                    border: `3px dashed ${chip.border}`,
                    boxShadow: isSelected
                      ? '0 6px 15px rgba(0,0,0,0.8), 0 0 12px #f59e0b'
                      : '0 4px 10px rgba(0,0,0,0.7)',
                  }}
                >
                  {/* Inner chip ring */}
                  <div
                    className="w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center border"
                    style={{
                      borderColor: chip.border,
                      backgroundColor: 'rgba(0,0,0,0.3)',
                    }}
                  >
                    <span
                      className="font-mono font-black text-xs sm:text-sm drop-shadow"
                      style={{ color: chip.text }}
                    >
                      {chip.label}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* 3 Arcade Pushbuttons: [BET/CLEAR] [SPIN] [DOUBLE/REBET] */}
          <div className="grid grid-cols-3 gap-2 px-1">
            
            {/* CLEAR BETS */}
            <button
              onClick={handleClearBets}
              disabled={spinning || totalStake <= 0}
              className="py-2.5 rounded-xl bg-gradient-to-b from-[#3a2213] to-[#1c1008] border-2 border-amber-800/80 hover:border-amber-600 text-amber-300 font-black text-xs uppercase tracking-wider shadow-lg active:scale-95 disabled:opacity-40 cursor-pointer transition-all"
            >
              CLEAR
            </button>

            {/* GOLD ILLUMINATED SPIN BUTTON */}
            <button
              onClick={handleSpin}
              disabled={spinning}
              className={`py-2.5 rounded-xl font-black text-sm uppercase tracking-widest shadow-xl transition-all cursor-pointer border-2 ${
                spinning
                  ? 'bg-amber-600/50 text-slate-400 border-amber-800 animate-pulse cursor-not-allowed'
                  : 'bg-gradient-to-b from-[#ffe58f] via-[#d4af37] to-[#8c6d1d] text-slate-950 border-amber-200 hover:brightness-110 active:scale-95 shadow-[0_4px_15px_rgba(212,175,55,0.6)]'
              }`}
            >
              {spinning
                ? (spinStage === 'spin1' ? 'SPIN 1/2...' : spinStage === 'pause' ? 'PAUSE (1st DONE)...' : 'SPIN 2/2...')
                : totalStake > 0 ? `SPIN (${totalStake.toLocaleString()})` : 'SPIN'}
            </button>

            {/* DOUBLE OR REBET */}
            <button
              onClick={handleDoubleOrRebet}
              disabled={spinning || (totalStake <= 0 && (!previousBets || Object.keys(previousBets).length === 0))}
              className="py-2.5 rounded-xl bg-gradient-to-b from-[#3a2213] to-[#1c1008] border-2 border-amber-800/80 hover:border-amber-600 text-amber-300 font-black text-xs uppercase tracking-wider shadow-lg active:scale-95 disabled:opacity-40 cursor-pointer transition-all"
            >
              {totalStake > 0 ? 'DOUBLE' : 'REBET'}
            </button>
          </div>
        </div>

      </div>

      {/* =========================================================================
          GAME RULES MODAL
          ========================================================================= */}
      {showRuleModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-sm rounded-3xl bg-gradient-to-b from-[#24150b] to-[#120a05] border-2 border-amber-500/80 p-5 shadow-2xl text-slate-200">
            <div className="flex items-center justify-between pb-3 border-b border-amber-900/60">
              <div className="flex items-center gap-2">
                <Crown className="w-5 h-5 text-amber-400" />
                <h3 className="font-serif font-black text-base text-amber-300 tracking-wider">
                  ROYAL CROWN RULES
                </h3>
              </div>
              <button
                onClick={() => setShowRuleModal(false)}
                className="p-1 rounded-lg bg-amber-950/60 text-amber-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="py-4 space-y-3 text-xs leading-relaxed text-slate-300">
              <div className="p-2.5 rounded-xl bg-black/40 border border-amber-900/40 space-y-1">
                <span className="font-bold text-amber-300 block">
                  {lang === 'mm' ? '🎰 ၂၄ ကွက် Roulette ဘီး:' : '🎰 24-Slot Royal Wheel:'}
                </span>
                <p>
                  {lang === 'mm'
                    ? 'ဘီးပေါ်တွင် [0] အနီရောင် ၂ ကွက်၊ [2 မှ 9] အစိမ်းရောင် နှင့် [J, Q, K] တော်ဝင်အပြာရောင် (Royal Blue) စုစုပေါင်း ၂၄ ကွက် တိတိ ပါဝင်ပါသည်။'
                    : 'Features 24 slots: two red [0] CUSH slots, emerald [2–9] cards, and royal blue [J, Q, K] cards.'}
                </p>
              </div>

              <div className="p-2.5 rounded-xl bg-black/40 border border-amber-900/40 space-y-1">
                <span className="font-bold text-sky-400 block">
                  {lang === 'mm' ? '🔄 ၁ ကြိမ်ထိုးလျှင် ၂ ကြိမ် လှည့်ပေးခြင်း (Double Spin):' : '🔄 Double Spin Per Bet:'}
                </span>
                <p>
                  {lang === 'mm'
                    ? <>ပထမအလှည့် (Spin 1) တွင် ရိုးရိုးကတ် (2 မှ K) ကျပါက <strong>ဒုတိယအလှည့် (Spin 2)</strong> ကို အလိုအလျောက် ဆက်လက်လှည့်ပေးပါမည်။</>
                    : <>If Spin 1 lands on a regular card (2–K), an automatic <strong>Spin 2</strong> follows right away.</>}
                </p>
              </div>

              <div className="p-2.5 rounded-xl bg-black/40 border border-amber-900/40 space-y-1">
                <span className="font-bold text-emerald-400 block">
                  {lang === 'mm' ? '⭐ ရိုးရိုး ၁ ကြိမ် ပေါက်ဆု (Standard 5x):' : '⭐ Standard Single Hit (5x):'}
                </span>
                <p>
                  {lang === 'mm'
                    ? <>လှည့်ပေးသော ၂ ကြိမ်အနက် ၁ ကြိမ် မိမိထိုးထားသော ကတ်ဂဏန်း ပေါက်ပါက ထိုးကြေး၏ <strong>၅ ဆ (5x)</strong> ရရှိပါမည်။</>
                    : <>Matching your chosen card on one of the two spins pays <strong>5x</strong> your stake.</>}
                </p>
              </div>

              <div className="p-2.5 rounded-xl bg-black/40 border border-amber-900/40 space-y-1">
                <span className="font-bold text-amber-400 block">
                  {lang === 'mm' ? '🔥 TIE ပေါက်ဆု (Double Hit 49x):' : '🔥 Double TIE Hit (49x):'}
                </span>
                <p>
                  {lang === 'mm'
                    ? <>လှည့်ပေးသော ၂ ကြိမ်စလုံး မိမိထိုးထားသော ကတ်ဂဏန်းအတိုင်း <strong>ထပ်တူ အတူတူကျပါက (ဥပမာ: 7-7)</strong> အလျော်ငွေသည် <strong>၄၉ ဆ (49x)</strong> အပြည့် ရရှိပါမည်!</>
                    : <>If BOTH spins land on your chosen card (e.g. <strong>7-7</strong>), you win the mega <strong>49x</strong> payout!</>}
                </p>
              </div>

              <div className="p-2.5 rounded-xl bg-black/40 border border-amber-900/40 space-y-1">
                <span className="font-bold text-rose-400 block">
                  {lang === 'mm' ? '🛡️ CUSH (0) စည်းမျဉ်း:' : '🛡️ CUSH (0) Rule:'}
                </span>
                <p>
                  {lang === 'mm'
                    ? <><strong>ပထမအလှည့် (Spin 1) တွင် CUSH (0) ကျသွားပါက 2nd Spin မရှိတော့ဘဲ ပွဲပြီးဆုံးပါမည်။</strong> CUSH အကွက် ထိုးထားသူများသာ ထိုးထားသည့်အဆ (<strong>11x</strong>) ရရှိပါမည်။ (2nd Spin တွင် 0 ကျပါက 1st Spin ကတ် 5x နှင့် CUSH 11x ရရှိပါမည်။)</>
                    : <><strong>If Spin 1 lands on CUSH (0), the round ends immediately with no 2nd spin.</strong> Only CUSH bets win (<strong>11x</strong>). If 0 lands on Spin 2, Spin 1 (5x) and CUSH (11x) both pay.</>}
                </p>
              </div>
            </div>

            <button
              onClick={() => setShowRuleModal(false)}
              className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider shadow-lg transition-all"
            >
              {lang === 'mm' ? 'နားလည်ပါပြီ (GOT IT)' : 'GOT IT'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
