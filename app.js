(() => {
  'use strict';

  const STATES = ['idle', 'listening', 'tuning', 'in-tune', 'hold'];
  const LAYOUTS = ['linear', 'radial'];
  const IN_TUNE_THRESHOLD = 2.0001;

  // Standard 6-string guitar tuning cycle for "Simula corda" (E A D G B E)
  const STRING_PRESETS = [
    { letter: 'E', accidental: '', octave: '2', startCents: -35.0, endCents: 0.2 },
    { letter: 'A', accidental: '', octave: '2', startCents: -33.5, endCents: -0.3 },
    { letter: 'D', accidental: '', octave: '3', startCents: -36.5, endCents: 0.4 },
    { letter: 'G', accidental: '', octave: '3', startCents: -31.5, endCents: -0.2 },
    { letter: 'B', accidental: '', octave: '3', startCents: -34.0, endCents: 0.1 },
    { letter: 'E', accidental: '', octave: '4', startCents: -32.5, endCents: 0.2 }
  ];

  const GUITAR_SEQUENCE = ['E', 'A', 'D', 'G', 'B', 'E'];

  const CHROMATIC_NOTES = [
    { letter: 'C', accidental: '' },
    { letter: 'C', accidental: 'sharp' },
    { letter: 'D', accidental: '' },
    { letter: 'E', accidental: 'flat' },
    { letter: 'E', accidental: '' },
    { letter: 'F', accidental: '' },
    { letter: 'F', accidental: 'sharp' },
    { letter: 'G', accidental: '' },
    { letter: 'A', accidental: 'flat' },
    { letter: 'A', accidental: '' },
    { letter: 'B', accidental: 'flat' },
    { letter: 'B', accidental: '' }
  ];

  // YIN & live microphone detection constants
  const A4_HZ = 440;
  const MIN_FREQ = 40;
  const MAX_FREQ = 1350;
  const RMS_ON = 0.012;
  const RMS_OFF = 0.0065;
  const YIN_THRESHOLD = 0.14;
  const YIN_SECONDARY_THRESHOLD = 0.19;
  const MIC_LOCK_ENTER_CENTS = 2.0;
  const MIC_LOCK_EXIT_CENTS = 2.35;
  const MIC_PROCESS_INTERVAL_MS = 30;
  const MIC_SILENCE_TO_HOLD_SEC = 0.24;
  const MIC_HOLD_TO_LISTEN_SEC = 3.2;
  const MIC_EGG_HOLD_SEC = 0.35;

  const ACHIEVEMENT_ICON_SVG =
    '<svg viewBox="0 0 40 40" width="28" height="28" fill="none" aria-hidden="true">' +
    '<path d="M20 4.5C29 4.5 34.5 9.8 33.4 17.8C32.2 26.2 25.4 32.8 20 35.8C14.6 32.8 7.8 26.2 6.6 17.8C5.5 9.8 11 4.5 20 4.5Z" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round"/>' +
    '<path d="M22.2 10.5L14.8 20.6H20.4L17.8 29.2L25.4 18.8H19.8L22.2 10.5Z" fill="currentColor"/>' +
    '</svg>';

  const ACCIDENTAL_SVGS = {
    sharp:
      '<svg viewBox="0 0 24 38" fill="none" aria-hidden="true">' +
      '<path d="M8.6 3L7 35M17.2 2L15.6 34M2.4 14.5L21.8 11.2M2 25.8L21.4 22.5" stroke="currentColor" stroke-width="2.6" stroke-linecap="square"/>' +
      '</svg>',
    flat:
      '<svg viewBox="0 0 22 38" fill="none" aria-hidden="true">' +
      '<path d="M5.5 2V32.5C5.5 32.5 16.5 28.4 16.5 21.8C16.5 17.5 13 15.8 8.8 17.8L5.5 19.6" stroke="currentColor" stroke-width="2.7" stroke-linecap="square" stroke-linejoin="round"/>' +
      '</svg>'
  };

  const LINEAR_ICON_SVG =
    '<svg viewBox="0 0 18 18" fill="none" aria-hidden="true">' +
    '<path d="M2 12H16M9 7V15M5 10V12M13 10V12" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/>' +
    '</svg>';

  const RADIAL_ICON_SVG =
    '<svg viewBox="0 0 18 18" fill="none" aria-hidden="true">' +
    '<path d="M4.2 13.8A6.5 6.5 0 1 1 13.8 13.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/>' +
    '<path d="M9 2.5V5.3" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/>' +
    '<circle cx="9" cy="9.4" r="1.4" fill="currentColor"/>' +
    '</svg>';

  const params = new URLSearchParams(window.location.search);
  const isDemo = params.get('demo') === '1';

  // DOM references
  const appEl = document.getElementById('app');
  const stageEl = document.getElementById('tuner-stage');
  const noteLetterEl = document.getElementById('note-letter');
  const noteAccidentalEl = document.getElementById('note-accidental');
  const noteOctaveEl = document.getElementById('note-octave');
  const centsSignEl = document.getElementById('cents-sign');
  const centsIntEl = document.getElementById('cents-int');
  const centsFracEl = document.getElementById('cents-frac');
  const idleCueEl = document.getElementById('idle-cue');
  const srStatusEl = document.getElementById('sr-status');
  const canvas = document.getElementById('gauge-canvas');
  const ctx = canvas.getContext('2d', { alpha: true });

  // Application state
  const state = {
    mode: 'idle',
    source: isDemo ? 'demo' : 'mic',
    layout: 'linear',
    note: { letter: 'A', accidental: '', octave: '2' },
    targetCents: -24.0,
    displayCents: 0,
    centsVel: 0,
    lastCents: 0,
    lastRenderKey: '',
    hasActiveNote: false,

    // Smooth GPU physics channels
    lockAmount: 0,
    lockSpring: 0,
    lockSpringVel: 0,
    lockPulse: 0,
    lockPulseActive: false,
    lockStability: 0,
    lockTime: 0,

    wakeAmount: 0,
    wakePulse: 0,
    wakePulseActive: false,

    signalAmount: 0,
    holdAmount: 0,
    inTuneMemory: 0,
    notePop: 1,
    notePopVel: 0,
    breathPhase: 0,

    // String simulation state
    simActive: false,
    simElapsed: 0,
    simDuration: 6.85,
    simIndex: 0,
    simPreset: STRING_PRESETS[0],
    simEnteredLock: false,
    simEnteredHold: false,

    // Material grain & acoustic power channels
    grain: 0.24,
    energy: 0,
    energyTarget: 0,
    energyPeak: 0,
    manualPower: false,

    // Easter egg tracking (classic E A D G B E sequence)
    eggIndex: 0,
    eggLastNoteKey: '',
    toastEl: null,
    toastHideTimer: null,
    toastRemoveTimer: null
  };

  // Real microphone engine state (pre-allocated DSP buffers)
  const mic = {
    active: false,
    starting: false,
    audioCtx: null,
    stream: null,
    sourceNode: null,
    hpFilter: null,
    lpFilter: null,
    analyser: null,
    timeBuf: null,
    yinBuf: null,
    lastProcessTs: 0,
    freqRing: [],
    jumpCount: 0,
    activeMidi: null,
    candidateMidi: null,
    candidateCount: 0,
    signalPresent: false,
    silenceTime: 0,
    holdTime: 0,
    inTuneHoldSec: 0,
    lockRecordedForMidi: false,
    errorMsg: ''
  };

  // Optional demo dock references (populated strictly when ?demo=1)
  const demoUI = {
    dock: null,
    stateBtns: new Map(),
    layoutBtns: new Map(),
    slider: null,
    sliderReadout: null,
    simBtn: null,
    grainSlider: null,
    grainVal: null,
    powerSlider: null,
    powerVal: null
  };

  // Canvas metrics
  const metrics = {
    width: 0,
    height: 0,
    dpr: 1
  };

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function easeOutCubic(t) {
    const u = 1 - clamp(t, 0, 1);
    return 1 - u * u * u;
  }

  function easeOutExpo(t) {
    const c = clamp(t, 0, 1);
    return c >= 1 ? 1 : 1 - Math.pow(2, -10 * c);
  }

  // Non-linear scale expanding ±2¢ and ±10¢ for effortless peripheral readability
  function warpCents(c) {
    const clamped = clamp(c, -50, 50);
    const norm = Math.abs(clamped) / 50;
    const warped = 0.42 * norm + 0.58 * Math.pow(norm, 0.72);
    return Math.sign(clamped) * warped;
  }

  function mixRgb(a, b, t) {
    const k = clamp(t, 0, 1);
    return [
      Math.round(lerp(a[0], b[0], k)),
      Math.round(lerp(a[1], b[1], k)),
      Math.round(lerp(a[2], b[2], k))
    ];
  }

  const RGB_EMERALD = [42, 232, 158];
  const RGB_AMBER = [245, 185, 66];
  const RGB_CORAL = [242, 95, 92];
  const RGB_SLATE = [152, 163, 179];
  const RGB_MUTED = [88, 99, 117];
  const RGB_BRIGHT = [236, 255, 247];

  function getAccentRgb(absCents, isLocked, isHold, holdWasInTune) {
    if (isHold) {
      return holdWasInTune
        ? mixRgb(RGB_MUTED, RGB_EMERALD, 0.55)
        : mixRgb(RGB_MUTED, RGB_SLATE, 0.75);
    }
    if (isLocked) {
      return RGB_EMERALD;
    }
    // Crisp continuous warning gradient from amber (close) to coral (far)
    const t = smoothstep(2, 28, absCents);
    return mixRgb(RGB_AMBER, RGB_CORAL, t);
  }

  function rgba(rgb, alpha) {
    return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha.toFixed(4)})`;
  }

  function vibrate(ms) {
    try {
      if (navigator && typeof navigator.vibrate === 'function') {
        navigator.vibrate(ms);
      }
    } catch (_) {
      // Silently ignore unsupported vibration environments
    }
  }

  function formatCentsCompact(c) {
    const rounded = Math.abs(c) < 0.05 ? 0 : c;
    const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : '';
    return `${sign}${Math.abs(rounded).toFixed(1)}`;
  }

  function updateDomReadout(force = false) {
    const active = state.mode === 'tuning' || state.mode === 'in-tune' || state.mode === 'hold';
    const showNote = active && state.hasActiveNote;
    const letter = showNote ? state.note.letter : '—';
    const accidental = showNote ? state.note.accidental : '';
    const octave = showNote ? state.note.octave : '';

    const rounded = Math.abs(state.targetCents) < 0.05 ? 0 : state.targetCents;
    const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : '';
    const parts = Math.abs(rounded).toFixed(1).split('.');
    const key = `${state.mode}|${letter}|${accidental}|${octave}|${sign}${parts[0]}.${parts[1]}`;

    if (!force && key === state.lastRenderKey) {
      return;
    }
    state.lastRenderKey = key;

    noteLetterEl.textContent = letter;

    if (accidental && ACCIDENTAL_SVGS[accidental]) {
      if (noteAccidentalEl.dataset.acc !== accidental) {
        noteAccidentalEl.innerHTML = ACCIDENTAL_SVGS[accidental];
        noteAccidentalEl.dataset.acc = accidental;
      }
      noteAccidentalEl.classList.add('is-visible');
    } else {
      noteAccidentalEl.classList.remove('is-visible');
    }

    if (octave) {
      noteOctaveEl.textContent = octave;
      noteOctaveEl.classList.add('is-visible');
    } else {
      noteOctaveEl.classList.remove('is-visible');
    }

    if (active) {
      centsSignEl.textContent = sign;
      centsIntEl.textContent = parts[0];
      centsFracEl.textContent = parts[1];
    }

    if (isDemo && demoUI.sliderReadout) {
      demoUI.sliderReadout.textContent = `${formatCentsCompact(state.targetCents)}¢`;
    }

    // Minimal accessible announcements
    if (state.mode === 'idle') {
      stageEl.setAttribute('role', 'button');
      stageEl.setAttribute('tabindex', '0');
      stageEl.setAttribute('aria-label', "Tocca per avviare l'ascolto");
      srStatusEl.textContent = 'In attesa. Tocca per attivare.';
    } else {
      stageEl.setAttribute('role', 'region');
      stageEl.setAttribute('tabindex', '-1');
      stageEl.setAttribute('aria-label', 'Accordatore cromatico attivo');
      if (state.mode === 'listening') {
        srStatusEl.textContent = 'In ascolto';
      } else if (state.mode === 'in-tune') {
        srStatusEl.textContent = `${letter}${accidental === 'sharp' ? ' diesis' : accidental === 'flat' ? ' bemolle' : ''} ${octave} intonata`;
      } else if (state.mode === 'hold') {
        srStatusEl.textContent = `Ultima nota stabile: ${letter}${octave}, ${formatCentsCompact(rounded)} cent`;
      }
    }
  }

  function triggerLockPulse() {
    state.lockPulse = 0.001;
    state.lockPulseActive = true;
    state.lockTime = 0;
    state.notePopVel += 1.45;
    vibrate(10);
  }

  function triggerWakePulse() {
    state.wakePulse = 0.001;
    state.wakePulseActive = true;
    vibrate(8);
  }

  function showAchievementToast() {
    if (state.toastHideTimer) {
      clearTimeout(state.toastHideTimer);
      state.toastHideTimer = null;
    }
    if (state.toastRemoveTimer) {
      clearTimeout(state.toastRemoveTimer);
      state.toastRemoveTimer = null;
    }
    if (state.toastEl) {
      state.toastEl.remove();
      state.toastEl = null;
    }

    const toast = document.createElement('div');
    toast.className = 'achievement-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.innerHTML =
      `<div class="achievement-badge" aria-hidden="true">${ACHIEVEMENT_ICON_SVG}<span class="achievement-sheen"></span></div>` +
      '<div class="achievement-copy">' +
      '<span class="achievement-kicker">ACHIEVEMENT UNLOCKED</span>' +
      '<span class="achievement-title">ready to rock!</span>' +
      '<span class="achievement-sub">E · A · D · G · B · E</span>' +
      '</div>' +
      '<span class="achievement-timer" aria-hidden="true"></span>';

    appEl.appendChild(toast);
    state.toastEl = toast;

    // Force layout flush so entrance slide and 4.6s timer bar animate cleanly
    void toast.offsetWidth;
    requestAnimationFrame(() => {
      if (state.toastEl === toast) {
        toast.classList.add('is-visible');
      }
    });

    vibrate([14, 55, 22]);
    srStatusEl.textContent = 'Achievement unlocked: ready to rock!';

    state.toastHideTimer = setTimeout(() => {
      state.toastHideTimer = null;
      if (state.toastEl !== toast) return;
      toast.classList.remove('is-visible');
      toast.classList.add('is-leaving');
      state.toastRemoveTimer = setTimeout(() => {
        state.toastRemoveTimer = null;
        if (state.toastEl === toast) {
          toast.remove();
          state.toastEl = null;
        }
      }, 450);
    }, 4600);
  }

  function recordTunedNote(note) {
    if (!note || !note.letter) return;
    const noteKey = `${note.letter}|${note.accidental || ''}|${note.octave || ''}`;
    if (state.eggIndex > 0 && noteKey === state.eggLastNoteKey) return;

    if (!note.accidental && note.letter === GUITAR_SEQUENCE[state.eggIndex]) {
      state.eggIndex += 1;
      state.eggLastNoteKey = noteKey;
      if (state.eggIndex === GUITAR_SEQUENCE.length) {
        state.eggIndex = 0;
        state.eggLastNoteKey = '';
        showAchievementToast();
      }
    } else if (!note.accidental && note.letter === GUITAR_SEQUENCE[0]) {
      state.eggIndex = 1;
      state.eggLastNoteKey = noteKey;
    } else {
      state.eggIndex = 0;
      state.eggLastNoteKey = '';
    }
  }

  function setMode(nextMode, options = {}) {
    if (!STATES.includes(nextMode)) return;
    const prevMode = state.mode;
    state.mode = nextMode;
    appEl.dataset.state = nextMode;

    if (prevMode === 'idle' && nextMode !== 'idle') {
      triggerWakePulse();
    }

    let shouldRecordLock = false;

    if (nextMode === 'idle' || nextMode === 'listening') {
      state.lockStability = 0;
      state.lockTime = 0;
      if (nextMode === 'idle') {
        state.inTuneMemory = 0;
        state.eggIndex = 0;
        state.eggLastNoteKey = '';
      }
    } else if (nextMode === 'tuning') {
      state.hasActiveNote = true;
      state.inTuneMemory = 0;
      state.lockStability = 0;
      state.lockTime = 0;
      if (prevMode === 'idle' || prevMode === 'listening') {
        state.notePop = 0.94;
        state.notePopVel = 0.85;
      }
    } else if (nextMode === 'in-tune') {
      state.hasActiveNote = true;
      state.inTuneMemory = 1;
      if (prevMode !== 'in-tune' || options.forcePulse) {
        triggerLockPulse();
        shouldRecordLock = true;
      }
    } else if (nextMode === 'hold') {
      state.hasActiveNote = true;
      if (prevMode === 'in-tune') {
        state.inTuneMemory = 1;
      } else if (prevMode === 'tuning') {
        state.inTuneMemory = Math.abs(state.targetCents) <= IN_TUNE_THRESHOLD ? 1 : 0;
      }
    }

    syncDemoButtons();
    updateDomReadout(true);

    if (shouldRecordLock && state.source === 'demo') {
      recordTunedNote(state.note);
    }
  }

  function setLayout(nextLayout) {
    if (!LAYOUTS.includes(nextLayout) || nextLayout === state.layout) return;
    state.layout = nextLayout;
    appEl.dataset.layout = nextLayout;
    syncDemoButtons();
    resizeCanvas();
  }

  function stopSimulation() {
    if (!state.simActive) return;
    state.simActive = false;
    state.simElapsed = 0;
    if (demoUI.simBtn) {
      demoUI.simBtn.classList.remove('is-running');
      demoUI.simBtn.textContent = 'Simula corda';
      demoUI.simBtn.style.setProperty('--sim-progress', '0');
    }
  }

  function startSimulation() {
    state.source = 'demo';
    stopSimulation();
    const preset = STRING_PRESETS[state.simIndex % STRING_PRESETS.length];
    state.simIndex = (state.simIndex + 1) % STRING_PRESETS.length;

    state.simPreset = preset;
    state.simActive = true;
    state.simElapsed = 0;
    state.simEnteredLock = false;
    state.simEnteredHold = false;

    state.note = {
      letter: preset.letter,
      accidental: preset.accidental,
      octave: preset.octave
    };
    state.hasActiveNote = true;
    state.targetCents = preset.startCents;
    state.displayCents = preset.startCents - 3.5;
    state.centsVel = 0;
    state.lockStability = 0;

    setMode('tuning');

    if (demoUI.slider) {
      demoUI.slider.value = state.targetCents.toFixed(1);
    }
    if (demoUI.simBtn) {
      demoUI.simBtn.classList.add('is-running');
      demoUI.simBtn.textContent = `${preset.letter}${preset.accidental === 'sharp' ? '♯' : preset.accidental === 'flat' ? '♭' : ''}${preset.octave} · Stop`;
      demoUI.simBtn.style.setProperty('--sim-progress', '0');
    }
  }

  function syncPowerReadout(energy01) {
    if (!isDemo) return;
    const pct = Math.round(clamp(energy01, 0, 1) * 100);
    if (demoUI.powerSlider) {
      demoUI.powerSlider.value = String(pct);
    }
    if (demoUI.powerVal) {
      demoUI.powerVal.textContent = `${pct}%`;
    }
  }

  function stepSimulation(dt) {
    if (!state.simActive) return;
    state.simElapsed += dt;
    const t = state.simElapsed;
    const p = state.simPreset;
    const progress = clamp(t / state.simDuration, 0, 1);

    if (demoUI.simBtn) {
      demoUI.simBtn.style.setProperty('--sim-progress', progress.toFixed(3));
    }

    let c = p.startCents;
    let simEnergy = 0;

    if (t < 1.25) {
      // Phase 1: Pluck attack (flat), sharp initial pitch drop settling into natural vibrato
      const u = t / 1.25;
      const attackDip = Math.sin(u * Math.PI) * -4.2 * Math.exp(-u * 1.4);
      const decayVib = Math.sin(t * 11.2) * 1.35 * Math.exp(-u * 1.7);
      c = p.startCents + attackDip + decayVib;
      const envIn = clamp(t / 0.08, 0, 1);
      simEnergy = envIn * lerp(0.95, 0.56, easeOutCubic(u));
      if (state.mode !== 'tuning') {
        setMode('tuning');
      }
    } else if (t < 3.55) {
      // Phase 2: Human peg adjustment with brief pause to check pitch
      const u = (t - 1.25) / 2.30;
      if (u < 0.48) {
        const k = easeOutCubic(u / 0.48);
        c = lerp(p.startCents, -11.0, k) + Math.sin(t * 9.0) * 0.45 * (1 - k);
      } else if (u < 0.64) {
        const k = (u - 0.48) / 0.16;
        c = lerp(-11.0, -9.4, k) + Math.sin(t * 7.5) * 0.22;
      } else {
        const k = easeOutCubic((u - 0.64) / 0.36);
        c = lerp(-9.4, -2.06, k);
      }
      simEnergy = lerp(0.56, 0.36, u) + Math.sin(t * 7.0) * 0.04;
      if (state.mode !== 'tuning') {
        setMode('tuning');
      }
    } else if (t < 5.25) {
      // Phase 3: Crosses -2.0¢, magnetic snap lock with subtle live shimmer
      const u = (t - 3.55) / 1.70;
      const k = easeOutCubic(clamp(u / 0.28, 0, 1));
      const settle = lerp(-1.88, p.endCents, k);
      const shimmer = Math.sin((t - 3.55) * 5.2) * 0.22 * (1 - u * 0.65);
      c = clamp(settle + shimmer, -1.9, 1.9);
      simEnergy = lerp(0.50, 0.28, u);
      if (!state.simEnteredLock) {
        state.simEnteredLock = true;
        setMode('in-tune', { forcePulse: true });
      }
    } else if (t < state.simDuration) {
      // Phase 4: Volume drops, graceful attenuation into hold preserving final reading
      const u = (t - 5.25) / (state.simDuration - 5.25);
      c = p.endCents;
      simEnergy = lerp(0.24, 0, easeOutCubic(u));
      if (!state.simEnteredHold) {
        state.simEnteredHold = true;
        setMode('hold');
      }
    } else {
      c = p.endCents;
      state.targetCents = c;
      state.energyTarget = 0;
      syncPowerReadout(0);
      if (demoUI.slider) demoUI.slider.value = c.toFixed(1);
      updateDomReadout();
      stopSimulation();
      return;
    }

    state.targetCents = clamp(c, -50, 50);
    state.energyTarget = clamp(simEnergy, 0, 1);
    syncPowerReadout(state.energyTarget);
    if (demoUI.slider) {
      demoUI.slider.value = state.targetCents.toFixed(1);
    }
    updateDomReadout();
  }

  function applyDemoState(targetState) {
    state.source = 'demo';
    stopSimulation();
    if (idleCueEl && idleCueEl.classList.contains('is-error')) {
      idleCueEl.textContent = 'TOCCA';
      idleCueEl.classList.remove('is-error');
    }
    if (targetState === 'idle') {
      state.manualPower = false;
      state.energyTarget = 0;
      syncPowerReadout(0);
      setMode('idle');
    } else if (targetState === 'listening') {
      state.manualPower = false;
      state.energyTarget = 0;
      syncPowerReadout(0);
      setMode('listening');
    } else if (targetState === 'tuning') {
      if (!state.hasActiveNote) {
        state.note = { letter: 'A', accidental: '', octave: '2' };
      }
      if (Math.abs(state.targetCents) <= IN_TUNE_THRESHOLD) {
        state.targetCents = -24.0;
        if (demoUI.slider) demoUI.slider.value = '-24.0';
      }
      if (!state.manualPower) {
        state.energyTarget = 0.42;
        syncPowerReadout(0.42);
      }
      setMode('tuning');
    } else if (targetState === 'in-tune') {
      if (!state.hasActiveNote) {
        state.note = { letter: 'A', accidental: '', octave: '2' };
      }
      state.targetCents = 0.0;
      if (demoUI.slider) demoUI.slider.value = '0.0';
      if (!state.manualPower) {
        state.energyTarget = 0.48;
        syncPowerReadout(0.48);
      }
      setMode('in-tune', { forcePulse: true });
    } else if (targetState === 'hold') {
      if (state.mode === 'idle' || state.mode === 'listening') {
        state.note = { letter: 'E', accidental: '', octave: '2' };
        state.targetCents = 0.2;
        state.displayCents = 0.2;
        state.inTuneMemory = 1;
        state.lockStability = 0.92;
        if (demoUI.slider) demoUI.slider.value = '0.2';
      }
      state.manualPower = false;
      state.energyTarget = 0.04;
      syncPowerReadout(0.04);
      setMode('hold');
    }
  }

  function handleSliderInput(rawVal) {
    state.source = 'demo';
    stopSimulation();
    const val = clamp(parseFloat(rawVal) || 0, -50, 50);
    state.targetCents = val;
    if (!state.hasActiveNote) {
      state.note = { letter: 'A', accidental: '', octave: '2' };
      state.hasActiveNote = true;
    }

    const insideLock = Math.abs(val) <= IN_TUNE_THRESHOLD;
    if (insideLock) {
      setMode('in-tune');
    } else {
      setMode('tuning');
    }
    updateDomReadout();
  }

  function syncDemoButtons() {
    if (!isDemo) return;
    for (const [k, btn] of demoUI.stateBtns.entries()) {
      btn.classList.toggle('is-active', k === state.mode);
    }
    for (const [k, btn] of demoUI.layoutBtns.entries()) {
      btn.classList.toggle('is-active', k === state.layout);
    }
  }

  function mountDemoDock() {
    if (!isDemo) return;
    appEl.classList.add('is-demo');

    const dock = document.createElement('aside');
    dock.className = 'demo-dock';
    dock.setAttribute('aria-label', 'Controlli di simulazione');

    // Row 1: 5 state force buttons + 2 layout buttons
    const row1 = document.createElement('div');
    row1.className = 'demo-row';

    const statesWrap = document.createElement('div');
    statesWrap.className = 'demo-states';
    const stateLabels = {
      idle: 'Idle',
      listening: 'Listen',
      tuning: 'Tune',
      'in-tune': 'In-Tune',
      hold: 'Hold'
    };

    for (const s of STATES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'demo-btn';
      btn.dataset.stateBtn = s;
      btn.textContent = stateLabels[s];
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        applyDemoState(s);
      });
      statesWrap.appendChild(btn);
      demoUI.stateBtns.set(s, btn);
    }

    const divider = document.createElement('span');
    divider.className = 'demo-divider';

    const layoutsWrap = document.createElement('div');
    layoutsWrap.className = 'demo-layouts';
    const layoutDefs = [
      { id: 'linear', label: 'Lineare', icon: LINEAR_ICON_SVG },
      { id: 'radial', label: 'Radiale', icon: RADIAL_ICON_SVG }
    ];

    for (const def of layoutDefs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'demo-btn demo-layout-btn';
      btn.dataset.layoutBtn = def.id;
      btn.title = def.label;
      btn.setAttribute('aria-label', `Layout ${def.label}`);
      btn.innerHTML = `${def.icon}<span class="demo-layout-label">${def.label}</span>`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        setLayout(def.id);
      });
      layoutsWrap.appendChild(btn);
      demoUI.layoutBtns.set(def.id, btn);
    }

    row1.append(statesWrap, divider, layoutsWrap);

    // Row 2: Cents slider (-50..+50) + live tabular readout + Simula corda button
    const row2 = document.createElement('div');
    row2.className = 'demo-row';

    const sliderWrap = document.createElement('div');
    sliderWrap.className = 'demo-slider-wrap';

    const zeroTick = document.createElement('span');
    zeroTick.className = 'demo-slider-zero';
    zeroTick.setAttribute('aria-hidden', 'true');

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.className = 'demo-slider';
    slider.min = '-50';
    slider.max = '50';
    slider.step = '0.1';
    slider.value = state.targetCents.toFixed(1);
    slider.setAttribute('aria-label', 'Scostamento in cent');
    slider.addEventListener('input', (e) => {
      handleSliderInput(e.target.value);
    });

    sliderWrap.append(zeroTick, slider);

    const readout = document.createElement('span');
    readout.className = 'demo-cents-value';
    readout.textContent = `${formatCentsCompact(state.targetCents)}¢`;

    const simBtn = document.createElement('button');
    simBtn.type = 'button';
    simBtn.className = 'demo-btn demo-sim-btn';
    simBtn.textContent = 'Simula corda';
    simBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (state.simActive) {
        stopSimulation();
      } else {
        startSimulation();
      }
    });

    row2.append(sliderWrap, readout, simBtn);

    // Row 3: Material grain & acoustic power controls for visual tuning
    const row3 = document.createElement('div');
    row3.className = 'demo-row demo-tune-row';

    const grainField = document.createElement('label');
    grainField.className = 'demo-mini-field';
    const grainLbl = document.createElement('span');
    grainLbl.className = 'demo-mini-label';
    grainLbl.textContent = 'Grana';
    const grainSlider = document.createElement('input');
    grainSlider.type = 'range';
    grainSlider.className = 'demo-slider demo-mini-slider';
    grainSlider.min = '0';
    grainSlider.max = '100';
    grainSlider.step = '1';
    grainSlider.value = String(Math.round(state.grain * 100));
    grainSlider.setAttribute('aria-label', 'Intensità grana di sfondo');
    const grainVal = document.createElement('span');
    grainVal.className = 'demo-mini-val';
    grainVal.textContent = `${Math.round(state.grain * 100)}%`;
    grainSlider.addEventListener('input', (e) => {
      const pct = clamp(parseInt(e.target.value, 10) || 0, 0, 100);
      state.grain = pct / 100;
      grainVal.textContent = `${pct}%`;
    });
    grainField.append(grainLbl, grainSlider, grainVal);

    const powerField = document.createElement('label');
    powerField.className = 'demo-mini-field';
    const powerLbl = document.createElement('span');
    powerLbl.className = 'demo-mini-label';
    powerLbl.textContent = 'Potenza';
    const powerSlider = document.createElement('input');
    powerSlider.type = 'range';
    powerSlider.className = 'demo-slider demo-mini-slider';
    powerSlider.min = '0';
    powerSlider.max = '100';
    powerSlider.step = '1';
    powerSlider.value = '0';
    powerSlider.setAttribute('aria-label', 'Potenza del suono simulata');
    const powerVal = document.createElement('span');
    powerVal.className = 'demo-mini-val';
    powerVal.textContent = '0%';
    powerSlider.addEventListener('input', (e) => {
      state.source = 'demo';
      state.manualPower = true;
      const pct = clamp(parseInt(e.target.value, 10) || 0, 0, 100);
      state.energyTarget = pct / 100;
      powerVal.textContent = `${pct}%`;
    });
    powerField.append(powerLbl, powerSlider, powerVal);

    row3.append(grainField, powerField);

    dock.append(row1, row2, row3);
    appEl.appendChild(dock);

    demoUI.dock = dock;
    demoUI.slider = slider;
    demoUI.sliderReadout = readout;
    demoUI.simBtn = simBtn;
    demoUI.grainSlider = grainSlider;
    demoUI.grainVal = grainVal;
    demoUI.powerSlider = powerSlider;
    demoUI.powerVal = powerVal;

    syncDemoButtons();

    // Helpful demo keyboard shortcuts (1-5 states, L layout toggle, S simulate)
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if (e.key === '1') applyDemoState('idle');
      else if (e.key === '2') applyDemoState('listening');
      else if (e.key === '3') applyDemoState('tuning');
      else if (e.key === '4') applyDemoState('in-tune');
      else if (e.key === '5') applyDemoState('hold');
      else if (e.key === 'l' || e.key === 'L') setLayout(state.layout === 'linear' ? 'radial' : 'linear');
      else if (e.key === 's' || e.key === 'S') startSimulation();
    });
  }

  // =========================================================================
  // REAL MICROPHONE ENGINE (Web Audio API + YIN Pitch Detection)
  // =========================================================================
  function frequencyToPitch(freq) {
    const midiFloat = 69 + 12 * Math.log2(freq / A4_HZ);
    const midi = Math.round(midiFloat);
    const cents = clamp((midiFloat - midi) * 100, -50, 50);
    const pc = ((midi % 12) + 12) % 12;
    const noteInfo = CHROMATIC_NOTES[pc];
    const octave = String(Math.floor(midi / 12) - 1);
    return {
      midi,
      letter: noteInfo.letter,
      accidental: noteInfo.accidental,
      octave,
      cents
    };
  }

  function detectPitchYIN(buffer, sampleRate, yinBuf) {
    const n = buffer.length;
    if (n < 64 || !sampleRate) {
      return { rms: 0, freq: null, clarity: 0 };
    }

    // DC-removed RMS energy gate (without mutating buffer)
    let mean = 0;
    for (let i = 0; i < n; i++) {
      mean += buffer[i];
    }
    mean /= n;

    let sumSq = 0;
    for (let i = 0; i < n; i++) {
      const v = buffer[i] - mean;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / n);
    if (rms < RMS_OFF) {
      return { rms, freq: null, clarity: 0 };
    }

    const minTau = Math.max(2, Math.floor(sampleRate / MAX_FREQ));
    const maxTau = Math.min(yinBuf.length - 1, Math.floor(sampleRate / MIN_FREQ));
    const windowSize = Math.min(1280, n - maxTau - 1);
    if (windowSize < 64 || maxTau <= minTau) {
      return { rms, freq: null, clarity: 0 };
    }

    // Difference function & cumulative mean normalized difference (CMNDF)
    yinBuf[0] = 1;
    let runningSum = 0;
    for (let tau = 1; tau <= maxTau; tau++) {
      let diff = 0;
      for (let i = 0; i < windowSize; i++) {
        const delta = buffer[i] - buffer[i + tau];
        diff += delta * delta;
      }
      runningSum += diff;
      yinBuf[tau] = runningSum > 0 ? (diff * tau) / runningSum : 1;
    }

    // Absolute threshold dip search (first valley below YIN_THRESHOLD)
    let bestTau = -1;
    for (let tau = minTau; tau <= maxTau; tau++) {
      if (yinBuf[tau] < YIN_THRESHOLD) {
        while (tau + 1 <= maxTau && yinBuf[tau + 1] < yinBuf[tau]) {
          tau++;
        }
        bestTau = tau;
        break;
      }
    }

    // Secondary relaxed dip for decaying acoustic tails
    if (bestTau === -1) {
      let minVal = YIN_SECONDARY_THRESHOLD;
      for (let tau = minTau; tau <= maxTau; tau++) {
        if (yinBuf[tau] < minVal) {
          minVal = yinBuf[tau];
          bestTau = tau;
        }
      }
      if (bestTau === -1) {
        return { rms, freq: null, clarity: 0 };
      }
    }

    // Parabolic interpolation around bestTau for sub-sample cent accuracy
    let shift = 0;
    if (bestTau > 0 && bestTau < maxTau) {
      const s0 = yinBuf[bestTau - 1];
      const s1 = yinBuf[bestTau];
      const s2 = yinBuf[bestTau + 1];
      const denom = 2 * s1 - s2 - s0;
      if (Math.abs(denom) > 1e-9) {
        shift = clamp((s2 - s0) / (2 * denom), -0.5, 0.5);
      }
    }

    const refinedTau = bestTau + shift;
    const freq = sampleRate / refinedTau;
    if (!Number.isFinite(freq) || freq < MIN_FREQ || freq > MAX_FREQ) {
      return { rms, freq: null, clarity: 0 };
    }

    return {
      rms,
      freq,
      clarity: clamp(1 - yinBuf[bestTau], 0, 1)
    };
  }

  function computeMedian(arr) {
    const sorted = arr.slice().sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5;
  }

  function setIdleCueError(msg) {
    mic.errorMsg = msg || '';
    if (!idleCueEl) return;
    if (msg) {
      idleCueEl.textContent = msg;
      idleCueEl.classList.add('is-error');
      srStatusEl.textContent = msg;
    } else {
      idleCueEl.textContent = 'TOCCA';
      idleCueEl.classList.remove('is-error');
    }
  }

  function resetMicTracking() {
    mic.freqRing.length = 0;
    mic.jumpCount = 0;
    mic.activeMidi = null;
    mic.candidateMidi = null;
    mic.candidateCount = 0;
    mic.signalPresent = false;
    mic.silenceTime = 0;
    mic.holdTime = 0;
    mic.inTuneHoldSec = 0;
    mic.lockRecordedForMidi = false;
  }

  function stopMic() {
    mic.active = false;
    mic.starting = false;
    resetMicTracking();

    if (mic.sourceNode) {
      try { mic.sourceNode.disconnect(); } catch (_) {}
      mic.sourceNode = null;
    }
    if (mic.hpFilter) {
      try { mic.hpFilter.disconnect(); } catch (_) {}
      mic.hpFilter = null;
    }
    if (mic.lpFilter) {
      try { mic.lpFilter.disconnect(); } catch (_) {}
      mic.lpFilter = null;
    }
    if (mic.analyser) {
      try { mic.analyser.disconnect(); } catch (_) {}
      mic.analyser = null;
    }
    if (mic.stream) {
      try {
        for (const track of mic.stream.getTracks()) {
          track.stop();
        }
      } catch (_) {}
      mic.stream = null;
    }
    if (mic.audioCtx) {
      try { mic.audioCtx.close(); } catch (_) {}
      mic.audioCtx = null;
    }
  }

  function mapMicErrorMessage(err) {
    const name = err && err.name ? err.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return 'MIC NEGATO · TOCCA PER RIPROVARE';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return 'NESSUN MICROFONO';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return 'MIC OCCUPATO · RIPROVA';
    }
    if (name === 'SecurityError') {
      return 'RICHIEDE HTTPS';
    }
    return 'ERRORE MIC · TOCCA PER RIPROVARE';
  }

  async function requestMicStream() {
    const media = navigator.mediaDevices;
    try {
      return await media.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1
        }
      });
    } catch (err) {
      if (err && (err.name === 'OverconstrainedError' || err.name === 'TypeError')) {
        try {
          return await media.getUserMedia({
            audio: {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false
            }
          });
        } catch (err2) {
          if (err2 && (err2.name === 'OverconstrainedError' || err2.name === 'TypeError')) {
            return await media.getUserMedia({ audio: true });
          }
          throw err2;
        }
      }
      throw err;
    }
  }

  async function startMic() {
    if (mic.starting) return;
    if (mic.active && mic.audioCtx) {
      state.source = 'mic';
      setIdleCueError('');
      if (mic.audioCtx.state === 'suspended') {
        try { await mic.audioCtx.resume(); } catch (_) {}
      }
      resetMicTracking();
      setMode('listening');
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!window.isSecureContext && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
      setIdleCueError('RICHIEDE HTTPS');
      return;
    }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function' || !AudioCtx) {
      setIdleCueError('MIC NON SUPPORTATO');
      return;
    }

    mic.starting = true;
    setIdleCueError('');

    // Synchronous AudioContext unlock inside user gesture (critical for iOS Safari & Brave)
    let ctxInstance = null;
    try {
      ctxInstance = new AudioCtx();
      if (ctxInstance.state === 'suspended') {
        ctxInstance.resume().catch(() => {});
      }
      mic.audioCtx = ctxInstance;
    } catch (err) {
      mic.starting = false;
      setIdleCueError(mapMicErrorMessage(err));
      return;
    }

    try {
      const stream = await requestMicStream();
      mic.stream = stream;

      if (ctxInstance.state === 'suspended') {
        await ctxInstance.resume().catch(() => {});
      }

      // Raw musical bandpass chain (35–1800 Hz), never connected to speakers
      const sourceNode = ctxInstance.createMediaStreamSource(stream);
      const hpFilter = ctxInstance.createBiquadFilter();
      hpFilter.type = 'highpass';
      hpFilter.frequency.value = 35;
      hpFilter.Q.value = 0.707;

      const lpFilter = ctxInstance.createBiquadFilter();
      lpFilter.type = 'lowpass';
      lpFilter.frequency.value = 1800;
      lpFilter.Q.value = 0.707;

      const analyser = ctxInstance.createAnalyser();
      analyser.fftSize = 4096;
      analyser.smoothingTimeConstant = 0;

      sourceNode.connect(hpFilter);
      hpFilter.connect(lpFilter);
      lpFilter.connect(analyser);

      mic.sourceNode = sourceNode;
      mic.hpFilter = hpFilter;
      mic.lpFilter = lpFilter;
      mic.analyser = analyser;

      if (!mic.timeBuf || mic.timeBuf.length !== analyser.fftSize) {
        mic.timeBuf = new Float32Array(analyser.fftSize);
      }
      if (!mic.yinBuf || mic.yinBuf.length !== analyser.fftSize >> 1) {
        mic.yinBuf = new Float32Array(analyser.fftSize >> 1);
      }

      mic.active = true;
      mic.starting = false;
      mic.lastProcessTs = 0;
      resetMicTracking();
      state.source = 'mic';
      setMode('listening');
    } catch (err) {
      stopMic();
      setIdleCueError(mapMicErrorMessage(err));
      if (state.mode !== 'idle') {
        setMode('idle');
      }
    }
  }

  function stepMic(nowTs) {
    if (state.source !== 'mic' || !mic.active || !mic.analyser || !mic.audioCtx || state.mode === 'idle') {
      return;
    }
    if (mic.audioCtx.state !== 'running') {
      return;
    }

    const elapsedMs = mic.lastProcessTs ? nowTs - mic.lastProcessTs : MIC_PROCESS_INTERVAL_MS;
    if (elapsedMs < MIC_PROCESS_INTERVAL_MS) {
      return;
    }
    mic.lastProcessTs = nowTs;
    const stepDt = clamp(elapsedMs / 1000, 0.01, 0.15);

    mic.analyser.getFloatTimeDomainData(mic.timeBuf);
    const det = detectPitchYIN(mic.timeBuf, mic.audioCtx.sampleRate, mic.yinBuf);
    const rawPower = det.rms > RMS_OFF
      ? clamp(Math.log10(det.rms / RMS_OFF) / Math.log10(0.26 / RMS_OFF), 0, 1)
      : 0;
    state.energyTarget = rawPower;
    const gate = mic.signalPresent ? RMS_OFF : RMS_ON;

    if (det.rms >= gate && det.freq !== null) {
      mic.signalPresent = true;
      mic.silenceTime = 0;
      mic.holdTime = 0;

      // Reset median buffer cleanly when a genuine string change (>1.5 semitones) persists
      if (mic.freqRing.length > 0) {
        const prevMedian = computeMedian(mic.freqRing);
        const semitoneJump = Math.abs(12 * Math.log2(det.freq / prevMedian));
        if (semitoneJump > 1.5) {
          mic.jumpCount += 1;
          if (mic.jumpCount >= 2) {
            mic.freqRing.length = 0;
            mic.jumpCount = 0;
          } else {
            return;
          }
        } else {
          mic.jumpCount = 0;
        }
      }

      mic.freqRing.push(det.freq);
      if (mic.freqRing.length > 5) {
        mic.freqRing.shift();
      }

      const medianFreq = computeMedian(mic.freqRing);
      const pitch = frequencyToPitch(medianFreq);

      // Note switch hysteresis: immediate from listening/hold, 2 frames for live switches
      if (mic.activeMidi === null || state.mode === 'listening' || state.mode === 'hold') {
        mic.activeMidi = pitch.midi;
        mic.candidateMidi = null;
        mic.candidateCount = 0;
        mic.inTuneHoldSec = 0;
        mic.lockRecordedForMidi = false;
        state.note = { letter: pitch.letter, accidental: pitch.accidental, octave: pitch.octave };
      } else if (pitch.midi !== mic.activeMidi) {
        if (pitch.midi === mic.candidateMidi) {
          mic.candidateCount += 1;
          if (mic.candidateCount >= 2) {
            mic.activeMidi = pitch.midi;
            mic.candidateMidi = null;
            mic.candidateCount = 0;
            mic.inTuneHoldSec = 0;
            mic.lockRecordedForMidi = false;
            state.note = { letter: pitch.letter, accidental: pitch.accidental, octave: pitch.octave };
          }
        } else {
          mic.candidateMidi = pitch.midi;
          mic.candidateCount = 1;
        }
      } else {
        mic.candidateMidi = null;
        mic.candidateCount = 0;
      }

      state.hasActiveNote = true;
      state.targetCents = pitch.cents;

      // Hysteresis lock threshold (enter ±2.0¢, leave > ±2.35¢)
      const absCents = Math.abs(pitch.cents);
      const wantsLock = state.mode === 'in-tune'
        ? absCents <= MIC_LOCK_EXIT_CENTS
        : absCents <= MIC_LOCK_ENTER_CENTS;

      if (wantsLock) {
        if (state.mode !== 'in-tune') {
          setMode('in-tune');
          mic.inTuneHoldSec = 0;
        }
        mic.inTuneHoldSec += stepDt;
        if (!mic.lockRecordedForMidi && mic.inTuneHoldSec >= MIC_EGG_HOLD_SEC) {
          mic.lockRecordedForMidi = true;
          recordTunedNote(state.note);
        }
      } else {
        mic.inTuneHoldSec = 0;
        if (state.mode !== 'tuning') {
          setMode('tuning');
        }
      }

      updateDomReadout();
    } else {
      mic.silenceTime += stepDt;
      if (mic.silenceTime >= MIC_SILENCE_TO_HOLD_SEC) {
        mic.signalPresent = false;
        mic.freqRing.length = 0;
        mic.jumpCount = 0;
        mic.candidateMidi = null;
        mic.candidateCount = 0;
        mic.inTuneHoldSec = 0;
        mic.lockRecordedForMidi = false;

        if (state.mode === 'tuning' || state.mode === 'in-tune') {
          mic.holdTime = 0;
          setMode('hold');
        } else if (state.mode === 'hold') {
          mic.holdTime += stepDt;
          if (mic.holdTime >= MIC_HOLD_TO_LISTEN_SEC) {
            mic.holdTime = 0;
            mic.activeMidi = null;
            setMode('listening');
          }
        }
      }
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (!mic.active || !mic.audioCtx) return;
    if (document.hidden) {
      if (mic.audioCtx.state === 'running') {
        mic.audioCtx.suspend().catch(() => {});
      }
    } else if (state.source === 'mic' && state.mode !== 'idle' && mic.audioCtx.state === 'suspended') {
      mic.audioCtx.resume().catch(() => {});
    }
  });

  // Stage tap-to-unlock interaction (synchronously wakes AudioContext & requests mic)
  function handleStageActivate() {
    if (state.mode === 'idle') {
      startMic();
    }
  }

  stageEl.addEventListener('click', handleStageActivate);
  stageEl.addEventListener('keydown', (e) => {
    if (state.mode === 'idle' && (e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault();
      handleStageActivate();
    }
  });

  // Canvas resizing with capped DPR for sharp 60fps mobile rendering
  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

    if (w !== metrics.width || h !== metrics.height || dpr !== metrics.dpr) {
      metrics.width = w;
      metrics.height = h;
      metrics.dpr = dpr;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
  }

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(resizeCanvas);
    ro.observe(canvas);
  }
  window.addEventListener('resize', resizeCanvas);

  // =========================================================================
  // PHYSICS STEP
  // =========================================================================
  function stepPhysics(dt) {
    state.breathPhase += dt;

    // 1. Display cents second-order spring with subtle magnetic pull inside ±2¢
    const isLocked = state.mode === 'in-tune';
    const isActiveSignal = state.mode === 'tuning' || state.mode === 'in-tune';
    const targetVisualCents = isActiveSignal
      ? isLocked
        ? state.targetCents * 0.22 // magnetic center pull while numeric readout stays exact
        : state.targetCents
      : state.mode === 'hold'
        ? state.inTuneMemory > 0.5
          ? state.targetCents * 0.22
          : state.targetCents
        : 0;

    const kCents = isLocked ? 270 : 220;
    const dCents = isLocked ? 26 : 25;
    const accCents = (targetVisualCents - state.displayCents) * kCents - state.centsVel * dCents;
    state.centsVel += accCents * dt;
    state.displayCents += state.centsVel * dt;
    if (Math.abs(targetVisualCents - state.displayCents) < 0.004 && Math.abs(state.centsVel) < 0.01) {
      state.displayCents = targetVisualCents;
      state.centsVel = 0;
    }

    // 2. Exponential state channels
    const lockTarget = state.mode === 'in-tune' ? 1 : 0;
    const wakeTarget = state.mode === 'idle' ? 0 : 1;
    const sigTarget = state.mode === 'tuning' || state.mode === 'in-tune' ? 1 : 0;
    const holdTarget = state.mode === 'hold' ? 1 : 0;

    state.lockAmount = lerp(state.lockAmount, lockTarget, 1 - Math.exp(-(lockTarget > state.lockAmount ? 18 : 10) * dt));
    state.wakeAmount = lerp(state.wakeAmount, wakeTarget, 1 - Math.exp(-8.5 * dt));
    state.signalAmount = lerp(state.signalAmount, sigTarget, 1 - Math.exp(-10 * dt));
    state.holdAmount = lerp(state.holdAmount, holdTarget, 1 - Math.exp(-(holdTarget > state.holdAmount ? 4.2 : 12) * dt));

    // 3. Underdamped spring for tactile elastic lock snap (~8% overshoot)
    const accLock = (lockTarget - state.lockSpring) * 340 - state.lockSpringVel * 20;
    state.lockSpringVel += accLock * dt;
    state.lockSpring += state.lockSpringVel * dt;

    // 4. Micro scale pop on note entrance / lock snap
    const popTarget = 1;
    const accPop = (popTarget - state.notePop) * 300 - state.notePopVel * 19;
    state.notePopVel += accPop * dt;
    state.notePop += state.notePopVel * dt;

    // 5. One-shot lock entry shockwave (0 -> 1 in 440ms)
    if (state.lockPulseActive) {
      state.lockPulse += dt / 0.44;
      if (state.lockPulse >= 1) {
        state.lockPulse = 0;
        state.lockPulseActive = false;
      }
    }

    // 6. One-shot wake wave from idle tap (0 -> 1 in 520ms)
    if (state.wakePulseActive) {
      state.wakePulse += dt / 0.52;
      if (state.wakePulse >= 1) {
        state.wakePulse = 0;
        state.wakePulseActive = false;
      }
    }

    // 7. Lock stability fill over 650ms of continuous in-tune
    if (state.mode === 'in-tune') {
      state.lockTime += dt;
      state.lockStability = lerp(state.lockStability, 1, 1 - Math.exp(-5.0 * dt));
    } else if (state.mode === 'hold') {
      // Gently preserve stability bar at slightly attenuated level
    } else {
      state.lockStability = lerp(state.lockStability, 0, 1 - Math.exp(-9.0 * dt));
    }

    // 8. Acoustic power smoothing & peak transient for HUD distortion
    const eTarget = state.mode === 'idle' ? 0 : clamp(state.energyTarget, 0, 1);
    const eRate = eTarget > state.energy ? 22 : 6.5;
    state.energy = lerp(state.energy, eTarget, 1 - Math.exp(-eRate * dt));
    if (state.energy < 0.002 && eTarget === 0) state.energy = 0;

    if (state.energy > state.energyPeak) {
      state.energyPeak = state.energy;
    } else {
      state.energyPeak = lerp(state.energyPeak, state.energy * 0.65, 1 - Math.exp(-9.5 * dt));
    }
    if (state.energyPeak < 0.002 && state.energy === 0) state.energyPeak = 0;

    // Push smooth CSS channels to root container
    const rootStyle = appEl.style;
    const absCents = Math.abs(state.targetCents);
    const accent = getAccentRgb(absCents, state.mode === 'in-tune', state.mode === 'hold', state.inTuneMemory > 0.5);
    const pulseFade = state.lockPulseActive ? Math.sin(state.lockPulse * Math.PI) * (1 - state.lockPulse) : 0;
    const showDir = state.mode === 'tuning' || (state.mode === 'hold' && state.inTuneMemory < 0.5);
    const flatStrength = showDir && state.targetCents < -IN_TUNE_THRESHOLD ? clamp((absCents - 2) / 14, 0.35, 1) : 0;
    const sharpStrength = showDir && state.targetCents > IN_TUNE_THRESHOLD ? clamp((absCents - 2) / 14, 0.35, 1) : 0;

    rootStyle.setProperty('--lock', state.lockAmount.toFixed(4));
    rootStyle.setProperty('--lock-spring', state.lockSpring.toFixed(4));
    rootStyle.setProperty('--lock-pulse', pulseFade.toFixed(4));
    rootStyle.setProperty('--signal', state.signalAmount.toFixed(4));
    rootStyle.setProperty('--wake', state.wakeAmount.toFixed(4));
    rootStyle.setProperty('--wake-pulse', (state.wakePulseActive ? 1 - easeOutExpo(state.wakePulse) : 0).toFixed(4));
    rootStyle.setProperty('--hold', state.holdAmount.toFixed(4));
    rootStyle.setProperty('--in-tune-mem', state.inTuneMemory.toFixed(4));
    rootStyle.setProperty('--stability', state.lockStability.toFixed(4));
    rootStyle.setProperty('--note-pop', state.notePop.toFixed(4));
    rootStyle.setProperty('--grain', state.grain.toFixed(3));
    rootStyle.setProperty('--energy', state.energy.toFixed(4));
    rootStyle.setProperty('--energy-peak', state.energyPeak.toFixed(4));
    rootStyle.setProperty('--dir-flat', flatStrength.toFixed(3));
    rootStyle.setProperty('--dir-sharp', sharpStrength.toFixed(3));
    rootStyle.setProperty(
      '--cents-color',
      state.mode === 'idle' || state.mode === 'listening'
        ? '#586375'
        : `rgb(${accent[0]}, ${accent[1]}, ${accent[2]})`
    );
  }

  // =========================================================================
  // CANVAS RENDERERS
  // =========================================================================
  const TICK_MARKS = (() => {
    const arr = [];
    for (let c = -50; c <= 50; c += 2) {
      const abs = Math.abs(c);
      const isMajor = c === 0 || abs === 2 || abs === 10 || abs === 20 || abs === 30 || abs === 40 || abs === 50;
      const isMedium = abs === 5 || abs === 15 || abs === 25 || abs === 35 || abs === 45;
      arr.push({ c, abs, w: warpCents(c), isMajor, isMedium });
    }
    return arr;
  })();

  function drawLinearGauge(w, h) {
    const cx = w * 0.5;
    const cy = h * 0.44;
    const maxTrackW = Math.min(w - Math.max(32, w * 0.08), 720);
    // Poised contracted horizon in idle expanding on wake
    const trackScale = 0.72 + state.wakeAmount * 0.28;
    const halfTrack = maxTrackW * 0.5 * trackScale;
    const locked = state.mode === 'in-tune';
    const isHold = state.mode === 'hold';
    const holdInTune = state.inTuneMemory > 0.5;
    const active = state.mode === 'tuning' || locked || isHold;
    const absTarget = Math.abs(state.targetCents);
    const accent = getAccentRgb(absTarget, locked, isHold, holdInTune);
    const dimFactor = isHold ? lerp(1, 0.48, state.holdAmount) : 1;

    // 1. Subtle calibrated baseline horizon (vibrates like a taut wire with acoustic energy)
    const energy = state.energy;
    const baseAlpha = (0.18 + state.wakeAmount * 0.24 + energy * 0.22) * dimFactor;
    ctx.strokeStyle = energy > 0.04
      ? rgba(mixRgb([50, 60, 76], accent, clamp(energy * 0.55, 0, 0.55)), baseAlpha)
      : `rgba(50, 60, 76, ${baseAlpha.toFixed(4)})`;
    ctx.lineWidth = 1 + energy * 0.9;
    ctx.beginPath();
    if (energy > 0.015) {
      const segs = 64;
      const amp = energy * 8.5;
      const phase = state.breathPhase * (18 + energy * 14);
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const x = cx - halfTrack + u * halfTrack * 2;
        const env = Math.sin(u * Math.PI);
        const y = cy + Math.sin(u * Math.PI * 5 + phase) * amp * env * env;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    } else {
      ctx.moveTo(cx - halfTrack, cy);
      ctx.lineTo(cx + halfTrack, cy);
    }
    ctx.stroke();

    // 2. Wake ripple on idle -> listening transition
    if (state.wakePulseActive) {
      const p = easeOutExpo(state.wakePulse);
      const rw = lerp(40, maxTrackW * 0.54, p);
      ctx.strokeStyle = rgba(RGB_EMERALD, (1 - state.wakePulse) * 0.45);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - rw, cy);
      ctx.lineTo(cx + rw, cy);
      ctx.stroke();
    }

    // 3. Calm harmonic breath line in listening state
    const listenVis = state.wakeAmount * (1 - Math.max(state.signalAmount, state.holdAmount));
    if (listenVis > 0.01) {
      const breath = 0.5 + 0.5 * Math.sin(state.breathPhase * 2.1);
      const span = halfTrack * (0.28 + breath * 0.22);
      const grad = ctx.createLinearGradient(cx - span, cy, cx + span, cy);
      grad.addColorStop(0, rgba(RGB_SLATE, 0));
      grad.addColorStop(0.5, rgba(RGB_SLATE, (0.22 + breath * 0.20) * listenVis));
      grad.addColorStop(1, rgba(RGB_SLATE, 0));
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - span, cy);
      ctx.lineTo(cx + span, cy);
      ctx.stroke();
    }

    // 4. Center ±2¢ magnetic cradle band
    const gateHalfX = Math.abs(warpCents(2)) * halfTrack;
    const cradleH = 26 + state.lockSpring * 10;
    const cradleAlpha = (0.05 + state.lockAmount * 0.19 + (isHold && holdInTune ? 0.07 : 0)) * dimFactor;
    ctx.fillStyle = rgba(RGB_EMERALD, cradleAlpha);
    ctx.fillRect(cx - gateHalfX, cy - cradleH * 0.5, gateHalfX * 2, cradleH);

    // 5. Non-linear Vernier tick marks (proximity-brightened near pointer)
    const pointerX = cx + warpCents(state.displayCents) * halfTrack;
    for (let i = 0; i < TICK_MARKS.length; i++) {
      const tk = TICK_MARKS[i];
      const tx = cx + tk.w * halfTrack;
      const dist = active ? Math.abs(tx - pointerX) : 9999;
      const prox = active ? Math.exp(-Math.pow(dist / (maxTrackW * 0.095), 2)) : 0;

      let tickH = tk.isMajor ? 20 : tk.isMedium ? 12 : 6;
      if (tk.c === 0) tickH = 28;
      if (tk.abs === 2) tickH = 18;
      tickH += prox * 6;

      let color = [52, 62, 78];
      let alpha = (tk.isMajor ? 0.58 : tk.isMedium ? 0.34 : 0.18) * (0.35 + state.wakeAmount * 0.65);
      if (tk.c === 0 || tk.abs === 2) {
        color = mixRgb(RGB_SLATE, RGB_EMERALD, 0.45 + state.lockAmount * 0.55);
        alpha = (0.42 + state.wakeAmount * 0.32 + state.lockAmount * 0.26);
      }
      if (prox > 0.04) {
        color = mixRgb(color, accent, prox * 0.85);
        alpha = Math.min(1, alpha + prox * 0.48);
      }

      ctx.strokeStyle = rgba(color, alpha * dimFactor);
      ctx.lineWidth = tk.c === 0 ? 2 : tk.isMajor ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(tx, cy - tickH * 0.5);
      ctx.lineTo(tx, cy + tickH * 0.5);
      ctx.stroke();
    }

    // 6. Dual optical lock jaws at ±2¢ that clamp tight on in-tune
    const jawOffset = gateHalfX + (1 - state.lockSpring) * 16;
    const jawH = 24 + state.lockSpring * 14;
    const jawColor = mixRgb(RGB_MUTED, RGB_EMERALD, 0.30 + state.lockAmount * 0.70 + (isHold && holdInTune ? 0.35 : 0));
    const jawAlpha = (0.30 + state.wakeAmount * 0.32 + state.lockAmount * 0.60) * dimFactor;
    ctx.strokeStyle = rgba(jawColor, jawAlpha);
    ctx.lineWidth = 2;

    // Left jaw [
    ctx.beginPath();
    ctx.moveTo(cx - jawOffset + 5, cy - jawH * 0.5);
    ctx.lineTo(cx - jawOffset, cy - jawH * 0.5);
    ctx.lineTo(cx - jawOffset, cy + jawH * 0.5);
    ctx.lineTo(cx - jawOffset + 5, cy + jawH * 0.5);
    ctx.stroke();

    // Right jaw ]
    ctx.beginPath();
    ctx.moveTo(cx + jawOffset - 5, cy - jawH * 0.5);
    ctx.lineTo(cx + jawOffset, cy - jawH * 0.5);
    ctx.lineTo(cx + jawOffset, cy + jawH * 0.5);
    ctx.lineTo(cx + jawOffset - 5, cy + jawH * 0.5);
    ctx.stroke();

    // 7. Dynamic center-to-pointer tension ribbon & directional micro-chevron
    if (active) {
      const span = Math.abs(pointerX - cx);
      if (span > 2 && state.lockAmount < 0.92) {
        const x0 = Math.min(cx, pointerX);
        const x1 = Math.max(cx, pointerX);
        const grad = ctx.createLinearGradient(cx, cy, pointerX, cy);
        grad.addColorStop(0, rgba(accent, 0.08 * dimFactor));
        grad.addColorStop(1, rgba(accent, 0.52 * dimFactor));
        ctx.fillStyle = grad;
        ctx.fillRect(x0, cy - 3, x1 - x0, 6);

        // Directional micro-chevron guiding toward center lock
        if (!isHold && span > 18) {
          const dirToCenter = pointerX < cx ? 1 : -1;
          const chX = pointerX + dirToCenter * 13;
          ctx.strokeStyle = rgba(accent, 0.85);
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(chX - dirToCenter * 4.5, cy - 5);
          ctx.lineTo(chX, cy);
          ctx.lineTo(chX - dirToCenter * 4.5, cy + 5);
          ctx.stroke();
        }
      }

      // 8. Expanding emerald shockwave on lock entry
      if (state.lockPulseActive) {
        const p = easeOutExpo(state.lockPulse);
        const waveW = lerp(gateHalfX * 0.8, halfTrack * 0.96, p);
        const alpha = (1 - state.lockPulse) * 0.72;
        ctx.strokeStyle = rgba(RGB_EMERALD, alpha);
        ctx.lineWidth = lerp(3.2, 1.0, p);
        ctx.beginPath();
        ctx.moveTo(cx - waveW, cy);
        ctx.lineTo(cx + waveW, cy);
        ctx.stroke();
      }

      // 9. Velocity-proportional motion wake behind pointer blade
      const speedPx = (state.centsVel / 50) * halfTrack;
      const wakeLen = clamp(Math.abs(speedPx) * 0.06, 0, 38);
      if (wakeLen > 2 && state.lockAmount < 0.9) {
        const wakeDir = speedPx >= 0 ? -1 : 1;
        const wGrad = ctx.createLinearGradient(pointerX, cy, pointerX + wakeDir * wakeLen, cy);
        wGrad.addColorStop(0, rgba(accent, 0.45 * dimFactor));
        wGrad.addColorStop(1, rgba(accent, 0));
        ctx.fillStyle = wGrad;
        const wx = Math.min(pointerX, pointerX + wakeDir * wakeLen);
        ctx.fillRect(wx, cy - 12, wakeLen, 24);
      }

      // 10. Sharp kinetic pointer blade
      const bladeH = lerp(36, 48, state.lockSpring);
      const bladeW = lerp(3.2, 5.2, state.lockAmount);
      const bladeColor = mixRgb(accent, RGB_BRIGHT, state.lockAmount * 0.65);

      ctx.fillStyle = rgba(bladeColor, (0.98) * dimFactor);
      ctx.fillRect(pointerX - bladeW * 0.5, cy - bladeH * 0.5, bladeW, bladeH);

      // Subtle crisp lock halo behind center blade when in-tune
      if (state.lockAmount > 0.04) {
        ctx.fillStyle = rgba(RGB_EMERALD, 0.24 * state.lockAmount * dimFactor);
        ctx.fillRect(pointerX - 11, cy - bladeH * 0.58, 22, bladeH * 1.16);
      }
    }

    // 11. Minimal numeric end-cap references (±50) subtly anchored for scale clarity
    if (h >= 78 && state.wakeAmount > 0.15) {
      ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = rgba(RGB_MUTED, 0.56 * state.wakeAmount * dimFactor);
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      ctx.fillText('−50', cx - halfTrack, cy + 30);
      ctx.textAlign = 'center';
      ctx.fillStyle = rgba(mixRgb(RGB_MUTED, RGB_EMERALD, state.lockAmount), 0.72 * state.wakeAmount * dimFactor);
      ctx.fillText('0', cx, cy + 30);
      ctx.textAlign = 'right';
      ctx.fillStyle = rgba(RGB_MUTED, 0.56 * state.wakeAmount * dimFactor);
      ctx.fillText('+50', cx + halfTrack, cy + 30);
    }
  }

  let lastRadialCy = -1;
  let lastRadialWash = -1;

  function drawRadialGauge(w, h) {
    const cx = w * 0.5;
    const isShort = h < 380;
    const topReserve = isShort ? 30 : Math.max(36, h * 0.06);
    const bottomReserve = isShort ? 52 : h < 560 ? 74 : Math.max(108, h * 0.165);
    const maxDiameter = Math.max(120, h - topReserve - bottomReserve);
    const baseRadius = Math.min(w * 0.43, maxDiameter * 0.5);
    const cy = isShort
      ? topReserve + baseRadius + (maxDiameter - baseRadius * 2) * 0.36
      : Math.min(h * 0.46, h - bottomReserve - baseRadius);

    // Keep DOM note-stage and lock-field aperture dead-center inside the drawn ring
    const washSize = Math.round(baseRadius * 2.24);
    const roundedCy = Math.round(cy * 10) / 10;
    if (roundedCy !== lastRadialCy || washSize !== lastRadialWash) {
      lastRadialCy = roundedCy;
      lastRadialWash = washSize;
      appEl.style.setProperty('--radial-cy', `${roundedCy}px`);
      appEl.style.setProperty('--radial-wash-size', `${washSize}px`);
    }

    // Collimator breathes gently contracted in idle, expanding smoothly on wake
    const idleBreath = state.mode === 'idle' ? Math.sin(state.breathPhase * 1.7) * 3 : 0;
    const radius = baseRadius * (0.86 + state.wakeAmount * 0.14) + idleBreath;

    const locked = state.mode === 'in-tune';
    const isHold = state.mode === 'hold';
    const holdInTune = state.inTuneMemory > 0.5;
    const active = state.mode === 'tuning' || locked || isHold;
    const absTarget = Math.abs(state.targetCents);
    const accent = getAccentRgb(absTarget, locked, isHold, holdInTune);
    const dimFactor = isHold ? lerp(1, 0.48, state.holdAmount) : 1;

    // -120° to +120° centered at 12 o'clock (-Math.PI / 2)
    const TOP = -Math.PI * 0.5;
    const MAX_ARC = (120 * Math.PI) / 180;
    const startAngle = TOP - MAX_ARC;
    const endAngle = TOP + MAX_ARC;

    // 1. Subtle inner optical aperture ring (undulates softly with acoustic energy)
    const energy = state.energy;
    const innerR = radius * (0.78 + energy * 0.032);
    ctx.strokeStyle = energy > 0.04
      ? rgba(mixRgb([35, 42, 53], accent, clamp(energy * 0.6, 0, 0.6)), (0.28 + state.wakeAmount * 0.25 + energy * 0.28) * dimFactor)
      : rgba([35, 42, 53], (0.28 + state.wakeAmount * 0.25) * dimFactor);
    ctx.lineWidth = 1 + energy * 1.1;
    ctx.beginPath();
    if (energy > 0.015) {
      const segs = 72;
      const amp = energy * 4.5;
      const phase = state.breathPhase * (14 + energy * 10);
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const r = innerR + Math.sin(a * 6 + phase) * amp + Math.cos(a * 3 - phase * 0.7) * amp * 0.45;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else {
      ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    }
    ctx.stroke();

    // 2. Wake pulse ring expanding outward on idle -> listening tap
    if (state.wakePulseActive) {
      const p = easeOutExpo(state.wakePulse);
      ctx.strokeStyle = rgba(RGB_EMERALD, (1 - state.wakePulse) * 0.42);
      ctx.lineWidth = lerp(2.6, 0.8, p);
      ctx.beginPath();
      ctx.arc(cx, cy, lerp(baseRadius * 0.72, baseRadius * 1.18, p), 0, Math.PI * 2);
      ctx.stroke();
    }

    // 3. Base arc rail (-120° to +120°)
    ctx.strokeStyle = rgba([50, 60, 76], (0.22 + state.wakeAmount * 0.34) * dimFactor);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startAngle, endAngle);
    ctx.stroke();

    // 4. Calm orbital presence arc in listening mode
    const listenVis = state.wakeAmount * (1 - Math.max(state.signalAmount, state.holdAmount));
    if (listenVis > 0.01) {
      const sweep = Math.sin(state.breathPhase * 1.2) * 0.6;
      const orbStart = TOP + sweep - 0.36;
      const orbEnd = TOP + sweep + 0.36;
      ctx.strokeStyle = rgba(RGB_SLATE, (0.28 + 0.16 * Math.sin(state.breathPhase * 2.4)) * listenVis);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, radius - 8, orbStart, orbEnd);
      ctx.stroke();
    }

    // 5. Radial tick marks across -120°..+120°
    const pointerAngle = TOP + warpCents(state.displayCents) * MAX_ARC;
    for (let i = 0; i < TICK_MARKS.length; i++) {
      const tk = TICK_MARKS[i];
      const ang = TOP + tk.w * MAX_ARC;
      const angDist = active ? Math.abs(ang - pointerAngle) : 99;
      const prox = active ? Math.exp(-Math.pow(angDist / 0.28, 2)) : 0;

      const rInner = radius - (tk.c === 0 ? 15 : tk.isMajor ? 11 : tk.isMedium ? 7 : 4);
      const rOuter = radius + (tk.c === 0 ? 5 : tk.isMajor ? 3 : 0) + prox * 3.5;

      let color = [52, 62, 78];
      let alpha = (tk.isMajor ? 0.56 : tk.isMedium ? 0.34 : 0.18) * (0.35 + state.wakeAmount * 0.65);
      if (tk.c === 0 || tk.abs === 2) {
        color = mixRgb(RGB_SLATE, RGB_EMERALD, 0.45 + state.lockAmount * 0.55);
        alpha = 0.46 + state.wakeAmount * 0.28 + state.lockAmount * 0.26;
      }
      if (prox > 0.04) {
        color = mixRgb(color, accent, prox * 0.85);
        alpha = Math.min(1, alpha + prox * 0.48);
      }

      ctx.strokeStyle = rgba(color, alpha * dimFactor);
      ctx.lineWidth = tk.c === 0 ? 2.2 : tk.isMajor ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * rInner, cy + Math.sin(ang) * rInner);
      ctx.lineTo(cx + Math.cos(ang) * rOuter, cy + Math.sin(ang) * rOuter);
      ctx.stroke();
    }

    // 6. 12 o'clock ±2¢ magnetic gate jaws
    const gateHalfAng = Math.abs(warpCents(2)) * MAX_ARC;
    const jawPad = (1 - state.lockSpring) * 0.055;
    const jawColor = mixRgb(RGB_MUTED, RGB_EMERALD, 0.32 + state.lockAmount * 0.68 + (isHold && holdInTune ? 0.35 : 0));
    const jawAlpha = (0.34 + state.wakeAmount * 0.3 + state.lockAmount * 0.56) * dimFactor;
    ctx.strokeStyle = rgba(jawColor, jawAlpha);
    ctx.lineWidth = 2;

    for (const sgn of [-1, 1]) {
      const a = TOP + sgn * (gateHalfAng + jawPad);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (radius - 18), cy + Math.sin(a) * (radius - 18));
      ctx.lineTo(cx + Math.cos(a) * (radius + 9), cy + Math.sin(a) * (radius + 9));
      ctx.stroke();
    }

    // 7. Four quadrant collimator clamps snapping inward with elastic lockSpring
    const clampR = radius * (0.94 - state.lockSpring * 0.08 + (1 - state.wakeAmount) * 0.04);
    const clampSpan = 0.095 + state.lockSpring * 0.025;
    const clampColor = mixRgb(RGB_MUTED, RGB_EMERALD, state.lockAmount * 0.95 + (isHold && holdInTune ? 0.45 : 0));
    ctx.strokeStyle = rgba(clampColor, (0.20 + state.wakeAmount * 0.22 + state.lockAmount * 0.56) * dimFactor);
    ctx.lineWidth = lerp(1.5, 2.8, state.lockAmount);

    for (const qDeg of [45, 135, 225, 315]) {
      const qa = (qDeg * Math.PI) / 180;
      ctx.beginPath();
      ctx.arc(cx, cy, clampR, qa - clampSpan, qa + clampSpan);
      ctx.stroke();
    }

    // 8. Full 360° seamless emerald lock halo
    if (state.lockAmount > 0.02 || (isHold && holdInTune)) {
      const haloStrength = Math.max(state.lockAmount, isHold && holdInTune ? 0.32 * state.holdAmount : 0);
      ctx.strokeStyle = rgba(RGB_EMERALD, 0.72 * haloStrength * dimFactor);
      ctx.lineWidth = lerp(1.5, 3.8, haloStrength);
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = rgba(RGB_EMERALD, 0.16 * haloStrength * dimFactor);
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 9. Expanding radial shockwave on lock entry
    if (state.lockPulseActive) {
      const p = easeOutExpo(state.lockPulse);
      ctx.strokeStyle = rgba(RGB_EMERALD, (1 - state.lockPulse) * 0.72);
      ctx.lineWidth = lerp(3.8, 0.9, p);
      ctx.beginPath();
      ctx.arc(cx, cy, lerp(radius * 0.88, radius * 1.26, p), 0, Math.PI * 2);
      ctx.stroke();
    }

    // 10. Dynamic arc ribbon & razor kinetic blade pointer
    if (active) {
      const diffAng = Math.abs(pointerAngle - TOP);
      if (diffAng > 0.015 && state.lockAmount < 0.92) {
        const a0 = Math.min(TOP, pointerAngle);
        const a1 = Math.max(TOP, pointerAngle);
        ctx.strokeStyle = rgba(accent, 0.52 * dimFactor);
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, a0, a1);
        ctx.stroke();
      }

      // Pointer wake arc
      const angVel = (state.centsVel / 50) * MAX_ARC;
      const wakeArc = clamp(Math.abs(angVel) * 0.045, 0, 0.22);
      if (wakeArc > 0.012 && state.lockAmount < 0.9) {
        const wDir = angVel >= 0 ? -1 : 1;
        const wa0 = Math.min(pointerAngle, pointerAngle + wDir * wakeArc);
        const wa1 = Math.max(pointerAngle, pointerAngle + wDir * wakeArc);
        ctx.strokeStyle = rgba(accent, 0.28 * dimFactor);
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.arc(cx, cy, radius - 4, wa0, wa1);
        ctx.stroke();
      }

      // Razor cursor blade sitting radially across the arc
      const bladeColor = mixRgb(accent, RGB_BRIGHT, state.lockAmount * 0.65);
      ctx.strokeStyle = rgba(bladeColor, 0.98 * dimFactor);
      ctx.lineWidth = lerp(3.4, 5.2, state.lockAmount);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(pointerAngle) * (radius - 20), cy + Math.sin(pointerAngle) * (radius - 20));
      ctx.lineTo(cx + Math.cos(pointerAngle) * (radius + 10), cy + Math.sin(pointerAngle) * (radius + 10));
      ctx.stroke();

      // Tiny triangular lock pip right above 12 o'clock
      const pipOffset = 15 + (1 - state.lockSpring) * 6;
      const pipY = cy - radius - pipOffset;
      ctx.fillStyle = rgba(bladeColor, (0.35 + state.lockAmount * 0.65) * dimFactor);
      ctx.beginPath();
      ctx.moveTo(cx, pipY + 7);
      ctx.lineTo(cx - 5, pipY);
      ctx.lineTo(cx + 5, pipY);
      ctx.closePath();
      ctx.fill();
    }
  }

  function renderFrame() {
    const w = metrics.width;
    const h = metrics.height;
    if (w <= 0 || h <= 0) return;

    ctx.setTransform(metrics.dpr, 0, 0, metrics.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (state.layout === 'radial') {
      drawRadialGauge(w, h);
    } else {
      drawLinearGauge(w, h);
    }
  }

  // Main 60fps animation loop
  let lastTs = 0;
  function tick(ts) {
    if (!lastTs) lastTs = ts;
    const dt = clamp((ts - lastTs) / 1000, 0.001, 0.05);
    lastTs = ts;

    stepMic(ts);
    stepSimulation(dt);
    stepPhysics(dt);
    renderFrame();

    requestAnimationFrame(tick);
  }

  // Boot
  mountDemoDock();
  updateDomReadout(true);
  resizeCanvas();
  requestAnimationFrame(tick);
})();
