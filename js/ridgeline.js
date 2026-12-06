// ==========================================================================
// Interactive Synesthesia Audio Ridgeline (ematth.dev)
// Unboxed solid-line 3D sinusoidal terrain + B-major voice-led Web Audio synth
// ==========================================================================
(function () {
  const canvas = document.getElementById('ridge-canvas');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  const heroPlate = document.getElementById('hero-plate');
  const ridgeWrap = document.getElementById('ridge-wrap');
  const selectedWorkEl = document.getElementById('selected-work');
  const hintEl = document.getElementById('rd-hint');

  const ROWS = 30;
  const COLS = 168;
  const history = Array.from({ length: ROWS }, () => new Float32Array(COLS));
  const glowHistory = new Float32Array(ROWS);
  const paletteHistory = Array.from({ length: ROWS }, () => null);
  let liveSlice = new Float32Array(COLS);
  let livePalette = null;

  // Continuously smoothed RGB color stops for silky per-ridge transitions
  let smoothStops = [
    [48, 224, 232],
    [255, 206, 44],
    [248, 52, 178]
  ];
  let smoothMidPos = 0.45;

  // Stochastic peak pool with smooth 0 -> 1 -> 0 sine lifecycle envelopes (full randomness, zero jumpiness)
  const SPUR_COUNT = 9;
  function makeSpur(randomPhase) {
    const duration = 55 + Math.random() * 80;
    return {
      offset: (Math.random() - 0.5) * 0.58,
      vel: (Math.random() - 0.5) * 0.0028,
      width: 0.017 + Math.random() * 0.032,
      amp: 0.24 + Math.random() * 0.72,
      age: randomPhase ? Math.random() * duration : 0,
      duration
    };
  }
  const spurs = Array.from({ length: SPUR_COUNT }, () => makeSpur(true));

  function resetSpur(sp, tight) {
    const spread = tight ? 0.48 : 0.62;
    sp.offset = (Math.random() - 0.5) * spread;
    sp.vel = (Math.random() - 0.5) * 0.0032;
    sp.width = 0.016 + Math.random() * 0.032;
    sp.amp = 0.22 + Math.random() * 0.76;
    sp.age = 0;
    sp.duration = 48 + Math.random() * 72;
  }

  // Temporally smoothed visual grain (analog ridge tremor without 60fps flicker)
  const grainField = new Float32Array(COLS);
  const grainTarget = new Float32Array(COLS);
  function refreshGrainTarget() {
    for (let i = 0; i < COLS; i++) grainTarget[i] = Math.random() - 0.48;
  }
  refreshGrainTarget();

  let W = 0, H = 0, dpr = 1;
  let pointer = { x: 0.45, y: 0.42, active: false, down: false };
  let smoothPtr = { x: 0.45, y: 0.42 };
  let prevPtrX = 0.45, pointerVel = 0;
  let prevRawX = 0.45, prevRawY = 0.42;
  let vibY = 0, vibX = 0, hWiggle = 0, vWiggle = 0;
  let interactionMix = 0;
  let holdMix = 0;
  let scrollSilence = 1.0;
  let introFade = 0.0;
  let navFadingOut = false;
  let audioUnlocked = false;
  let isTabHidden = false;
  let rafId = null;
  let t = 0;
  let chordClock = 0;
  let frame = 0;
  let touchStartPos = null;
  const isCoarsePointer = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  if (isCoarsePointer && hintEl) {
    hintEl.textContent = 'tap or drag across plate';
  }

  // 8-chord voice-led progression in B major with descending bass, 1st inversions, and 7th/9th/11th/#11/13th extensions:
  // Bmaj13 -> F#6/9/A# -> G#m11 -> D#m11/F# -> Emaj13(#11) -> Bmaj9/D# -> C#m11(13) -> F#13sus4 -> Bmaj13
  const CHORDS = [
    [123.47, 185.00, 233.08, 277.18, 311.13, 415.30, 466.16, 622.25], // I:    Bmaj13
    [116.54, 185.00, 207.65, 277.18, 311.13, 369.99, 466.16, 554.37], // V6:   F#6/9 / A#
    [103.83, 155.56, 185.00, 233.08, 277.18, 369.99, 466.16, 493.88], // vi:   G#m11
    [92.50,  155.56, 185.00, 233.08, 277.18, 349.23, 415.30, 466.16], // iii6: D#m11 / F# (9th E#)
    [82.41,  123.47, 185.00, 207.65, 233.08, 277.18, 311.13, 466.16], // IV:   Emaj13(#11)
    [77.78,  123.47, 185.00, 233.08, 277.18, 311.13, 369.99, 554.37], // I6:   Bmaj9 / D#
    [69.30,  138.59, 164.81, 207.65, 246.94, 311.13, 369.99, 466.16], // ii:   C#m11(add13)
    [92.50,  138.59, 164.81, 207.65, 246.94, 311.13, 369.99, 493.88]  // V:    F#13sus4
  ];

  // 18-degree consonant upper scales (F#4 up to D#7) per chord for left-click-hold melodic dragging
  const CHORD_SCALES = [
    [369.99, 415.30, 466.16, 493.88, 554.37, 622.25, 739.99, 830.61, 932.33, 987.77, 1108.73, 1244.51, 1479.98, 1661.22, 1864.66, 1975.53, 2217.46, 2489.02],
    [369.99, 415.30, 466.16, 493.88, 554.37, 622.25, 739.99, 830.61, 932.33, 987.77, 1108.73, 1244.51, 1479.98, 1661.22, 1864.66, 1975.53, 2217.46, 2489.02],
    [369.99, 415.30, 466.16, 493.88, 554.37, 622.25, 659.25, 739.99, 830.61, 932.33, 987.77, 1108.73, 1244.51, 1318.51, 1479.98, 1661.22, 1975.53, 2217.46],
    [369.99, 415.30, 466.16, 493.88, 554.37, 622.25, 698.46, 739.99, 830.61, 932.33, 987.77, 1108.73, 1244.51, 1396.91, 1479.98, 1661.22, 1975.53, 2217.46],
    [369.99, 415.30, 466.16, 493.88, 554.37, 622.25, 659.25, 739.99, 830.61, 932.33, 987.77, 1108.73, 1244.51, 1318.51, 1479.98, 1864.66, 1975.53, 2489.02],
    [369.99, 415.30, 466.16, 493.88, 554.37, 622.25, 739.99, 830.61, 932.33, 987.77, 1108.73, 1244.51, 1479.98, 1661.22, 1864.66, 1975.53, 2217.46, 2489.02],
    [369.99, 415.30, 466.16, 493.88, 554.37, 622.25, 659.25, 739.99, 830.61, 932.33, 987.77, 1108.73, 1244.51, 1318.51, 1479.98, 1661.22, 1975.53, 2217.46],
    [369.99, 415.30, 466.16, 493.88, 554.37, 622.25, 659.25, 739.99, 830.61, 987.77, 1108.73, 1244.51, 1318.51, 1479.98, 1661.22, 1975.53, 2217.46, 2489.02]
  ];

  // Evan's pitch-class synesthesia map (0=C through 11=B)
  const SYNESTHESIA = [
    [42, 134, 255],  // 0:  C  = blue
    [34, 72, 204],   // 1:  C# = dark blue / navy
    [255, 136, 32],  // 2:  D  = orange
    [255, 206, 44],  // 3:  D# = gold
    [108, 242, 132], // 4:  E  = light green
    [172, 74, 255],  // 5:  F  = purple
    [248, 52, 178],  // 6:  F# = magenta
    [34, 212, 102],  // 7:  G  = green
    [196, 38, 76],   // 8:  G# = maroon
    [250, 54, 54],   // 9:  A  = red
    [246, 246, 250], // 10: A# = white
    [48, 224, 232]   // 11: B  = light blue / teal
  ];

  function freqToPitchClass(hz) {
    const midi = Math.round(69 + 12 * Math.log2(hz / 440));
    return ((midi % 12) + 12) % 12;
  }

  const CHORD_PALETTES = [
    [SYNESTHESIA[11], SYNESTHESIA[3],  SYNESTHESIA[6]],  // Bmaj13:      B (teal) -> D# (gold) -> F# (magenta)
    [SYNESTHESIA[10], SYNESTHESIA[6],  SYNESTHESIA[3]],  // F#6/9 / A#:  A# (white) -> F# (magenta) -> D# (gold)
    [SYNESTHESIA[8],  SYNESTHESIA[11], SYNESTHESIA[1]],  // G#m11:       G# (maroon) -> B (teal) -> C# (navy)
    [SYNESTHESIA[6],  SYNESTHESIA[3],  SYNESTHESIA[5]],  // D#m11 / F#:  F# (magenta) -> D# (gold) -> E#/F (purple)
    [SYNESTHESIA[4],  SYNESTHESIA[10], SYNESTHESIA[11]], // Emaj13(#11): E (light green) -> A# (white) -> B (teal)
    [SYNESTHESIA[3],  SYNESTHESIA[11], SYNESTHESIA[1]],  // Bmaj9 / D#:  D# (gold) -> B (teal) -> C# (navy)
    [SYNESTHESIA[1],  SYNESTHESIA[4],  SYNESTHESIA[10]], // C#m11(13):   C# (navy) -> E (light green) -> A# (white)
    [SYNESTHESIA[6],  SYNESTHESIA[4],  SYNESTHESIA[11]]  // F#13sus4:    F# (magenta) -> E (light green) -> B (teal)
  ];

  let activeLeadColor = null;

  function lerp(a, b, k) { return a + (b - a) * k; }
  function rgbStr(c) { return `rgb(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])})`; }

  function getChordState() {
    const total = CHORDS.length;
    const phase = ((chordClock % total) + total) % total;
    const idxA = Math.floor(phase);
    const idxB = (idxA + 1) % total;
    const frac = phase - idxA;
    const glide = frac < 0.52 ? 0 : (frac - 0.52) / 0.48;
    const blend = glide * glide * (3 - 2 * glide);
    return { idxA, idxB, blend };
  }

  function computePalette(chordState, nx, ny, hold) {
    const pA = CHORD_PALETTES[chordState.idxA];
    const pB = CHORD_PALETTES[chordState.idxB];
    const b = chordState.blend;
    const lift = (1 - ny) * 14 + hold * 16;
    const targetStops = [0, 1, 2].map(s => [
      Math.min(255, lerp(pA[s][0], pB[s][0], b) + lift),
      Math.min(255, lerp(pA[s][1], pB[s][1], b) + lift),
      Math.min(255, lerp(pA[s][2], pB[s][2], b) + lift)
    ]);
    if (activeLeadColor && hold > 0.05) {
      const k = Math.min(0.88, hold * 0.88);
      targetStops[1] = [
        lerp(targetStops[1][0], activeLeadColor[0], k),
        lerp(targetStops[1][1], activeLeadColor[1], k),
        lerp(targetStops[1][2], activeLeadColor[2], k)
      ];
    }
    const targetMid = Math.max(0.14, Math.min(0.86, nx));

    for (let s = 0; s < 3; s++) {
      for (let c = 0; c < 3; c++) {
        smoothStops[s][c] += (targetStops[s][c] - smoothStops[s][c]) * 0.055;
      }
    }
    smoothMidPos += (targetMid - smoothMidPos) * 0.08;

    return {
      stops: smoothStops.map(rgb => [rgb[0], rgb[1], rgb[2]]),
      midPos: smoothMidPos
    };
  }

  function blendPalettes(palA, palB, k) {
    if (!palA) return palB;
    if (!palB) return palA;
    const stops = [0, 1, 2].map(s => [
      lerp(palA.stops[s][0], palB.stops[s][0], k),
      lerp(palA.stops[s][1], palB.stops[s][1], k),
      lerp(palA.stops[s][2], palB.stops[s][2], k)
    ]);
    return {
      c0: rgbStr(stops[0]),
      c1: rgbStr(stops[1]),
      c2: rgbStr(stops[2]),
      midPos: lerp(palA.midPos, palB.midPos, k)
    };
  }

  // ---------- Web Audio Engine ----------
  let audioCtx = null, analyser = null, masterGain = null, filter = null, fbGain = null;
  let leadOsc = null, leadSubOsc = null, leadGain = null;
  let lastLeadNoteIdx = -1, leadPluck = 0;
  let voices = [], freqBins = null;
  let audioOn = window.EmatthSite ? window.EmatthSite.getSoundPref() : true;

  function resizeCanvas() {
    const rect = canvas.parentElement.getBoundingClientRect();
    if (!rect.width) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = rect.width;
    H = rect.height;
    canvas.width = Math.floor(W * dpr);
    canvas.height = Math.floor(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function initAudio() {
    if (audioCtx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = new AC();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.80;
    freqBins = new Uint8Array(analyser.frequencyBinCount);

    function makeWave(partials) {
      const real = new Float32Array(partials.length);
      const imag = new Float32Array(partials);
      return audioCtx.createPeriodicWave(real, imag, { disableNormalization: false });
    }
    const bassWave = makeWave([0, 0.85, 0.42, 0.16, 0.05]);
    const midWave = makeWave([0, 1.0, 0.16, 0.03, 0.09, 0.02]);
    const highWave = makeWave([0, 1.0, 0.06, 0.14, 0.02, 0.04]);
    const leadWave = makeWave([0, 1.0, 0.14, 0.07]);

    const hpFilter = audioCtx.createBiquadFilter();
    hpFilter.type = 'highpass';
    hpFilter.frequency.value = 68;

    const mudCut = audioCtx.createBiquadFilter();
    mudCut.type = 'peaking';
    mudCut.frequency.value = 240;
    mudCut.Q.value = 1.1;
    mudCut.gain.value = -4.8;

    filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 2000;
    filter.Q.value = 1.4;

    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.0001;

    const delayHp = audioCtx.createBiquadFilter();
    delayHp.type = 'highpass';
    delayHp.frequency.value = 380;

    const delay = audioCtx.createDelay(1.0);
    delay.delayTime.value = 0.42;
    fbGain = audioCtx.createGain();
    fbGain.gain.value = 0.30;
    const wet = audioCtx.createGain();
    wet.gain.value = 0.30;
    const delayFilter = audioCtx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.value = 2400;

    const lfo = audioCtx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 3.8;
    const lfoGain = audioCtx.createGain();
    lfoGain.gain.value = 2.0;
    lfo.connect(lfoGain);
    lfo.start();

    const GLOBAL_DETUNE = -24;
    const baseWeights = [0.22, 0.18, 0.18, 0.17, 0.16, 0.14, 0.12, 0.09];
    voices = baseWeights.map((w, idx) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.setPeriodicWave(idx < 2 ? bassWave : (idx < 5 ? midWave : highWave));
      osc.frequency.value = CHORDS[0][idx];
      const spread = idx < 2 ? (idx * 1.2) : ((idx % 2 === 0 ? 1 : -1) * (2.5 + idx * 1.35));
      const baseDetune = GLOBAL_DETUNE + spread;
      osc.detune.value = baseDetune;
      if (idx >= 3) lfoGain.connect(osc.detune);
      gain.gain.value = w;
      osc.connect(gain);
      gain.connect(hpFilter);
      osc.start();
      return { osc, gain, baseWeight: w, baseDetune };
    });

    hpFilter.connect(mudCut);
    mudCut.connect(filter);

    leadOsc = audioCtx.createOscillator();
    leadSubOsc = audioCtx.createOscillator();
    leadGain = audioCtx.createGain();
    const leadSubGain = audioCtx.createGain();
    leadOsc.setPeriodicWave(leadWave);
    leadSubOsc.type = 'sine';
    leadOsc.frequency.value = CHORD_SCALES[0][5];
    leadSubOsc.frequency.value = CHORD_SCALES[0][5] * 0.5;
    leadOsc.detune.value = GLOBAL_DETUNE;
    leadSubOsc.detune.value = GLOBAL_DETUNE + 6.0;
    leadSubGain.gain.value = 0.20;
    leadGain.gain.value = 0.0001;

    leadOsc.connect(leadGain);
    leadSubOsc.connect(leadSubGain);
    leadSubGain.connect(leadGain);
    leadGain.connect(masterGain);
    leadGain.connect(delayHp);
    leadOsc.start();
    leadSubOsc.start();

    filter.connect(masterGain);
    filter.connect(delayHp);
    delayHp.connect(delay);
    delay.connect(delayFilter);
    delayFilter.connect(fbGain);
    fbGain.connect(delay);
    delayFilter.connect(wet);
    wet.connect(masterGain);

    masterGain.connect(analyser);
    analyser.connect(audioCtx.destination);
  }

  function updateChordSynth(chordState, nx, ny, active, hold, vel) {
    if (!audioOn || !audioCtx || isTabHidden || navFadingOut) return;
    const now = audioCtx.currentTime;
    const { idxA, idxB, blend } = chordState;

    const brightness = Math.max(0, Math.min(1, 1 - ny));
    const focusVoice = nx * (voices.length - 1);
    const chordVibCents = vibY * 42 + vibX * 24;

    voices.forEach((v, i) => {
      const fA = CHORDS[idxA][i];
      const fB = CHORDS[idxB][i];
      const freq = fA * Math.pow(fB / fA, blend);
      v.osc.frequency.setTargetAtTime(freq, now, 0.18);
      const voiceVib = i >= 2 ? chordVibCents * (0.45 + 0.55 * (i / voices.length)) : 0;
      v.osc.detune.setTargetAtTime(v.baseDetune + voiceVib, now, 0.018);

      const dist = Math.abs(i - focusVoice);
      const spotlight = Math.exp(-(dist * dist) / 2.2);
      const baseFloor = i < 2 ? 0.56 : (0.12 + brightness * 0.45);
      const velBoost = Math.min(0.45, vel * 2.8) * spotlight;
      const targetGain = v.baseWeight * (baseFloor + spotlight * (0.65 + brightness * 0.85) + velBoost);
      v.gain.gain.setTargetAtTime(targetGain, now, 0.09);
    });

    if (leadOsc && leadGain) {
      if (pointer.down) {
        const activeChordIdx = blend > 0.5 ? idxB : idxA;
        const scale = CHORD_SCALES[activeChordIdx];
        const scaledPos = Math.max(0, Math.min(scale.length - 0.001, nx * scale.length));
        const noteIdx = Math.floor(scaledPos);
        const stepFrac = (scaledPos - noteIdx) - 0.5;
        const noteFreq = scale[noteIdx];
        activeLeadColor = SYNESTHESIA[freqToPitchClass(noteFreq)];

        if (noteIdx !== lastLeadNoteIdx) {
          lastLeadNoteIdx = noteIdx;
          leadPluck = 1.0;
        }

        const leadDetune = -24 + vibY * 95 + vibX * 48 + stepFrac * 24 * Math.min(1, hWiggle * 3.5);
        leadOsc.frequency.setTargetAtTime(noteFreq, now, 0.025);
        leadSubOsc.frequency.setTargetAtTime(noteFreq * 0.5, now, 0.025);
        leadOsc.detune.setTargetAtTime(leadDetune, now, 0.015);
        leadSubOsc.detune.setTargetAtTime(-18 + (leadDetune + 24) * 0.7, now, 0.015);

        const highTame = noteFreq > 1400 ? Math.max(0.58, 1 - (noteFreq - 1400) / 2800) : 1.0;
        const tremolo = 1.0 + Math.min(0.45, (vWiggle + hWiggle) * 0.5);
        const leadVol = (0.14 + brightness * 0.09) * highTame * tremolo * (1.0 + leadPluck * 0.38);
        leadGain.gain.setTargetAtTime(leadVol, now, 0.035);
      } else {
        lastLeadNoteIdx = -1;
        leadGain.gain.setTargetAtTime(0.0001, now, 0.22);
      }
    }
    leadPluck *= 0.86;

    const cutoff = 520 + brightness * 3100 + nx * 950 + Math.min(1200, (vel + hWiggle) * 4800);
    filter.frequency.setTargetAtTime(Math.min(8200, cutoff), now, 0.08);
    filter.Q.setTargetAtTime(1.1 + brightness * 2.2 + Math.min(2.0, hWiggle * 2.5), now, 0.08);
    fbGain.gain.setTargetAtTime(0.30 + hold * 0.14, now, 0.14);

    const envGain = scrollSilence * introFade;
    const baseVol = 0.055 + (active ? 0.045 : 0) + Math.min(0.025, vel * 0.18);
    const targetVol = Math.max(0.0001, baseVol * envGain);
    masterGain.gain.setTargetAtTime(targetVol, now, 0.12);
  }

  function tryStartAudio() {
    if (!audioOn) return;
    initAudio();
    if (!audioCtx) return;
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().then(() => {
        if (audioCtx.state === 'running') {
          audioUnlocked = true;
          if (hintEl) hintEl.style.opacity = '0';
        }
      }).catch(() => {});
    } else if (audioCtx.state === 'running') {
      audioUnlocked = true;
    }
  }

  tryStartAudio();
  setTimeout(() => {
    if (audioOn && audioCtx && audioCtx.state === 'suspended' && hintEl) {
      hintEl.textContent = 'click anywhere to fade in sound · hold & drag to play';
      hintEl.style.opacity = '1';
    }
  }, 260);

  function unlockOnFirstGesture() {
    if (audioOn) {
      tryStartAudio();
      if (hintEl) hintEl.style.opacity = '0';
    }
    if (audioUnlocked) {
      window.removeEventListener('pointerdown', unlockOnFirstGesture);
      window.removeEventListener('keydown', unlockOnFirstGesture);
      window.removeEventListener('touchstart', unlockOnFirstGesture);
    }
  }
  window.addEventListener('pointerdown', unlockOnFirstGesture, { passive: true });
  window.addEventListener('touchend', unlockOnFirstGesture, { passive: true });
  window.addEventListener('click', unlockOnFirstGesture, { passive: true });
  window.addEventListener('keydown', unlockOnFirstGesture, { passive: true });

  // Expose smooth navigation fade-out API for js/site.js
  window.EmatthAudio = {
    isPlaying() {
      return Boolean(audioOn && audioCtx && audioCtx.state === 'running' && masterGain && scrollSilence > 0.01);
    },
    fadeOutForNavigation(durationMs) {
      if (!audioCtx || !masterGain) return;
      navFadingOut = true;
      pointer.down = false;
      const now = audioCtx.currentTime;
      const sec = Math.max(0.08, (durationMs || 300) / 1000);
      try {
        const curMaster = Math.max(0.0001, masterGain.gain.value);
        masterGain.gain.cancelScheduledValues(now);
        masterGain.gain.setValueAtTime(curMaster, now);
        masterGain.gain.exponentialRampToValueAtTime(0.0001, now + sec * 0.92);
        if (leadGain) {
          const curLead = Math.max(0.0001, leadGain.gain.value);
          leadGain.gain.cancelScheduledValues(now);
          leadGain.gain.setValueAtTime(curLead, now);
          leadGain.gain.exponentialRampToValueAtTime(0.0001, now + sec * 0.75);
        }
      } catch (_) {
        masterGain.gain.setTargetAtTime(0.0001, now, 0.06);
      }
    },
    resumeFromBfcache() {
      navFadingOut = false;
      audioOn = window.EmatthSite ? window.EmatthSite.getSoundPref() : true;
      if (audioOn) {
        introFade = 0.0;
        tryStartAudio();
      }
    }
  };

  window.addEventListener('ematth:soundchange', (e) => {
    audioOn = e.detail.audioOn;
    if (audioOn) {
      introFade = 0.0;
      tryStartAudio();
    } else if (masterGain && audioCtx) {
      masterGain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.22);
    }
  });

  window.addEventListener('pagehide', () => {
    if (window.EmatthAudio && window.EmatthAudio.isPlaying()) {
      window.EmatthAudio.fadeOutForNavigation(80);
    }
  });

  // Smooth scroll-down fade of waves & gradual audio silencing across spacious buffer
  function updateScrollTransition() {
    const heroH = heroPlate ? heroPlate.offsetHeight : 760;
    const ratio = Math.max(0, Math.min(1, window.scrollY / (heroH * 1.05)));
    const easeOut = 1 - (ratio * ratio * (3 - 2 * ratio));
    scrollSilence = Math.pow(Math.max(0, easeOut), 1.45);

    if (ridgeWrap) {
      ridgeWrap.style.opacity = String(Math.max(0, easeOut));
      ridgeWrap.style.transform = `translateY(${ratio * 36}px)`;
    }
    if (selectedWorkEl) {
      const reveal = Math.min(1, Math.max(0.28, (window.scrollY - heroH * 0.22) / (heroH * 0.55)));
      selectedWorkEl.style.opacity = String(reveal);
    }
  }
  window.addEventListener('scroll', updateScrollTransition, { passive: true });
  updateScrollTransition();

  function onPointer(e) {
    const rect = canvas.getBoundingClientRect();
    const cx = e.touches ? e.touches[0].clientX : e.clientX;
    const cy = e.touches ? e.touches[0].clientY : e.clientY;
    const nextX = Math.max(0.02, Math.min(0.98, (cx - rect.left) / rect.width));
    const nextY = Math.max(0.04, Math.min(0.96, (cy - rect.top) / rect.height));

    const rawDx = nextX - prevRawX;
    const rawDy = prevRawY - nextY;
    prevRawX = nextX;
    prevRawY = nextY;

    vibY = Math.max(-1.6, Math.min(1.6, vibY * 0.62 + rawDy * 26));
    vibX = Math.max(-1.4, Math.min(1.4, vibX * 0.62 + rawDx * 20));
    vWiggle = Math.min(1.8, vWiggle * 0.86 + Math.abs(rawDy) * 16);
    hWiggle = Math.min(1.8, hWiggle * 0.86 + Math.abs(rawDx) * 16);

    pointer.x = nextX;
    pointer.y = nextY;
    pointer.active = true;
    if (hintEl) hintEl.style.opacity = '0';
  }
  function releasePointer() {
    pointer.down = false;
    pointer.active = false;
    touchStartPos = null;
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') {
      touchStartPos = { x: e.clientX, y: e.clientY };
    }
    pointer.down = true;
    onPointer(e);
  });

  canvas.addEventListener('pointermove', (e) => {
    // On mobile touch, if user swipes primarily vertically, release melody hold so scrolling feels natural
    if (e.pointerType === 'touch' && touchStartPos) {
      const dx = Math.abs(e.clientX - touchStartPos.x);
      const dy = Math.abs(e.clientY - touchStartPos.y);
      if (dy > 14 && dy > dx * 1.25) {
        pointer.down = false;
        return;
      }
    }
    onPointer(e);
  });

  window.addEventListener('pointerup', () => { pointer.down = false; touchStartPos = null; });
  window.addEventListener('pointercancel', releasePointer);
  window.addEventListener('blur', releasePointer);
  canvas.addEventListener('pointerleave', releasePointer);

  function computeSlice(chordState) {
    const s = new Float32Array(COLS);
    if (audioOn && analyser) analyser.getByteFrequencyData(freqBins);

    const targetX = pointer.active ? pointer.x : (0.5 + 0.20 * Math.sin(t * 0.26));
    const targetY = pointer.active ? pointer.y : (0.46 + 0.14 * Math.cos(t * 0.20));
    smoothPtr.x += (targetX - smoothPtr.x) * (pointer.active ? 0.16 : 0.05);
    smoothPtr.y += (targetY - smoothPtr.y) * (pointer.active ? 0.16 : 0.05);

    vibY *= 0.84;
    vibX *= 0.84;
    vWiggle *= 0.90;
    hWiggle *= 0.90;

    const dx = Math.abs(smoothPtr.x - prevPtrX);
    prevPtrX = smoothPtr.x;
    pointerVel = pointerVel * 0.84 + dx * 1.4;

    if (audioOn) {
      updateChordSynth(chordState, smoothPtr.x, smoothPtr.y, pointer.active, holdMix, pointerVel);
    }

    if (pointer.down) {
      const activeChordIdx = chordState.blend > 0.5 ? chordState.idxB : chordState.idxA;
      const scale = CHORD_SCALES[activeChordIdx];
      const noteIdx = Math.max(0, Math.min(scale.length - 1, Math.floor(smoothPtr.x * scale.length)));
      activeLeadColor = SYNESTHESIA[freqToPitchClass(scale[noteIdx])];
    }

    const cx = smoothPtr.x;
    const richness = 1 - smoothPtr.y;
    const velSurge = Math.min(0.32, pointerVel * 2.6);
    const vibRipple = vibY * 0.06 + vibX * 0.04;
    const holdSurge = 1.0 + holdMix * 0.52 + vibRipple;
    const amp = (pointer.active ? (0.76 + richness * 0.58 + velSurge) : 0.72) * holdSurge;

    for (let k = 0; k < SPUR_COUNT; k++) {
      const sp = spurs[k];
      sp.age += (pointer.down ? 1.35 : 0.75);
      sp.offset += sp.vel * (1 + holdMix * 0.8);
      if (sp.age >= sp.duration) {
        resetSpur(sp, pointer.down);
      }
    }

    for (let i = 0; i < COLS; i++) {
      grainField[i] += (grainTarget[i] - grainField[i]) * 0.12;
    }

    const sharp = 1.0 - holdMix * 0.24;

    for (let i = 0; i < COLS; i++) {
      const u = i / (COLS - 1);
      const win = Math.pow(Math.sin(u * Math.PI), 1.1);

      const w1 = 0.5 + 0.5 * Math.sin(u * Math.PI * 3.5 - t * 1.15);
      const w2 = 0.5 + 0.5 * Math.sin(u * Math.PI * 6.0 + t * 0.82 + cx * 5.2);
      const w3 = 0.5 + 0.5 * Math.sin(u * Math.PI * 11.0 - t * 1.6 + richness * 3.6);
      const baseSine = 0.34 * Math.pow(w1, 3.0) + 0.24 * Math.pow(w2, 3.4) + 0.16 * Math.pow(w3, 2.8);

      const dMain = (u - cx) / (0.036 * sharp);
      let harmonicPeaks = 0.82 * Math.exp(-dMain * dMain);

      for (let k = 0; k < SPUR_COUNT; k++) {
        const sp = spurs[k];
        const lifeEnv = Math.sin((sp.age / sp.duration) * Math.PI);
        const center = cx + sp.offset;
        const d = (u - center) / (sp.width * sharp);
        const weight = (k < 4 ? 0.62 : 0.38 + holdMix * 0.52) * (0.4 + 0.6 * richness) * lifeEnv;
        harmonicPeaks += sp.amp * weight * Math.exp(-d * d);
      }
      harmonicPeaks *= amp;

      let v = baseSine * 0.52 + harmonicPeaks * 0.82;

      if (audioOn && freqBins) {
        const b = Math.min(freqBins.length - 1, Math.floor(Math.pow(u, 1.65) * (freqBins.length * 0.55)));
        v = v * 0.74 + Math.pow(freqBins[b] / 255, 1.3) * (0.65 + holdMix * 0.35);
      }

      const noiseAmp = 0.034 + v * 0.075;
      const grain = grainField[i] * noiseAmp;

      s[i] = Math.max(0, Math.min(1.65, (v + grain) * win));
    }

    const out = new Float32Array(COLS);
    for (let i = 0; i < COLS; i++) {
      const prev = s[Math.max(0, i - 1)];
      const next = s[Math.min(COLS - 1, i + 1)];
      out[i] = prev * 0.18 + s[i] * 0.64 + next * 0.18;
    }

    return out;
  }

  function projectY(yBase, rawRise) {
    const maxAllowed = Math.max(16, yBase - 10);
    const knee = maxAllowed * 0.84;
    if (rawRise <= knee) return yBase - rawRise;
    const head = maxAllowed - knee;
    return yBase - (knee + head * Math.tanh((rawRise - knee) / Math.max(1, head)));
  }

  function draw() {
    const ground = '#0e0f11';
    const ink = '#edeae4';
    ctx.fillStyle = ground;
    ctx.fillRect(0, 0, W, H);

    // Ample top headroom so sharply peaked back ridges never clip at y = 0
    const topY = Math.max(115, H * 0.42);
    const bottomY = H - 18;
    const maxAmp = Math.min(168, H * 0.31);
    const isMobile = W < 600;
    const angleShift = W * (isMobile ? 0.048 : 0.075);

    for (let r = ROWS - 1; r >= 0; r--) {
      const depth = r / (ROWS - 1);
      const yBase = bottomY - depth * (bottomY - topY);

      const margin = Math.max(14, W * (isMobile ? 0.035 : 0.05));
      const inset = depth * W * (isMobile ? 0.125 : 0.17);
      const skew = (depth - 0.5) * angleShift;
      const leftX = margin + inset + skew;
      const rightX = W - margin - inset + skew;
      const span = rightX - leftX;

      const row = r === 0 ? liveSlice : history[r];
      const ampScale = (1 - depth * 0.40) * maxAmp;

      ctx.beginPath();
      ctx.moveTo(leftX, yBase + 4);
      for (let i = 0; i < COLS; i++) {
        ctx.lineTo(leftX + (i / (COLS - 1)) * span, projectY(yBase, row[i] * ampScale));
      }
      ctx.lineTo(rightX, yBase + 4);
      ctx.closePath();
      ctx.fillStyle = ground;
      ctx.fill();

      ctx.beginPath();
      for (let i = 0; i < COLS; i++) {
        const x = leftX + (i / (COLS - 1)) * span;
        const y = projectY(yBase, row[i] * ampScale);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }

      const baseAlpha = 0.16 + (1 - depth) * 0.84;
      ctx.lineWidth = r === 0 ? 1.65 : 1.05;
      ctx.strokeStyle = ink;
      ctx.globalAlpha = baseAlpha;
      ctx.stroke();

      const subPhase = (frame % 6) / 6;
      const palCurr = r === 0 ? livePalette : paletteHistory[r];
      const palNext = r === 0 ? paletteHistory[0] : (paletteHistory[r - 1] || livePalette);
      const pal = blendPalettes(palCurr, palNext, r === 0 ? 0 : subPhase * 0.55);
      const rawGlow = r === 0 ? interactionMix : glowHistory[r];
      const glow = Math.max(0.44, rawGlow) * (1 - depth * 0.36);
      if (pal && glow > 0.03) {
        const grad = ctx.createLinearGradient(leftX, 0, rightX, 0);
        grad.addColorStop(0.04, pal.c0);
        grad.addColorStop(pal.midPos, pal.c1);
        grad.addColorStop(0.96, pal.c2);
        ctx.strokeStyle = grad;
        ctx.lineWidth = r === 0 ? (2.25 + holdMix * 0.65) : 1.45;
        ctx.globalAlpha = Math.min(1.0, glow);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  }

  function tick() {
    if (isTabHidden) {
      rafId = null;
      return;
    }

    t += 0.017;
    chordClock += 0.0018;
    frame++;

    if (audioOn && audioCtx && audioCtx.state === 'running') {
      audioUnlocked = true;
      introFade = Math.min(1.0, introFade + 0.0075);
    }

    const chordState = getChordState();
    holdMix += ((pointer.down ? 1 : 0) - holdMix) * 0.12;
    const targetMix = pointer.down ? 1.0 : (pointer.active || audioOn ? 0.90 : 0.30);
    interactionMix += (targetMix - interactionMix) * 0.09;

    const target = computeSlice(chordState);
    const followRate = pointer.down ? 0.14 : (pointer.active ? 0.16 : 0.12);
    for (let i = 0; i < COLS; i++) liveSlice[i] += (target[i] - liveSlice[i]) * followRate;
    livePalette = computePalette(chordState, smoothPtr.x, smoothPtr.y, holdMix);

    if (frame % 6 === 0) {
      refreshGrainTarget();
      history.pop();
      history.unshift(Float32Array.from(liveSlice));
      paletteHistory.pop();
      paletteHistory.unshift({
        stops: livePalette.stops.map(rgb => [rgb[0], rgb[1], rgb[2]]),
        midPos: livePalette.midPos
      });
      for (let r = ROWS - 1; r > 0; r--) glowHistory[r] = glowHistory[r - 1] * 0.96;
      glowHistory[0] = interactionMix;
    }

    if (scrollSilence > 0.002) {
      draw();
    }
    rafId = requestAnimationFrame(tick);
  }

  document.addEventListener('visibilitychange', () => {
    isTabHidden = document.hidden;
    if (isTabHidden) {
      if (masterGain && audioCtx) {
        masterGain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.12);
      }
    } else {
      if (!rafId) rafId = requestAnimationFrame(tick);
    }
  });

  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(resizeCanvas).observe(canvas.parentElement);
  } else {
    window.addEventListener('resize', resizeCanvas);
  }
  resizeCanvas();

  // Pre-seed waterfall history so frame 1 renders sculpted
  for (let k = 0; k < ROWS; k++) {
    t += 0.09;
    chordClock += 0.008;
    const cs = getChordState();
    const s = computeSlice(cs);
    const p = computePalette(cs, smoothPtr.x, smoothPtr.y, 0);
    history.pop();
    history.unshift(s);
    paletteHistory.pop();
    paletteHistory.unshift({
      stops: p.stops.map(rgb => [rgb[0], rgb[1], rgb[2]]),
      midPos: p.midPos
    });
    glowHistory[k] = 0.44;
  }
  liveSlice = Float32Array.from(history[0]);
  livePalette = paletteHistory[0];
  rafId = requestAnimationFrame(tick);
})();
