// ==========================================================================
// Interactive Synesthesia Audio Ridgeline (ematth.dev)
// Unboxed solid-line 3D sinusoidal terrain + B-major voice-led Web Audio synth
//
// Performance notes:
// - The simulation runs on a fixed 60 Hz step, decoupled from the display's refresh
//   rate; the canvas is redrawn only on frames where at least one step ran.
// - Rows glide back continuously between history shifts (no 10 Hz stepping).
// - Each ridge row is one occluder fill plus ONE stroke: the ink line and the palette
//   gradient line are pre-composited into a single gradient.
// - Steady state reuses every buffer, history row and palette snapshot; the only
//   per-frame garbage is the gradient objects and their color strings.
// - AudioParams are only rescheduled when their target actually changes.
// ==========================================================================
(function () {
  const canvas = document.getElementById('ridge-canvas');
  if (!canvas) return;

  // Opaque canvas: every frame repaints the full ground color, so the browser can skip alpha blending
  const ctx = canvas.getContext('2d', { alpha: false });
  const heroPlate = document.getElementById('hero-plate');
  const ridgeWrap = document.getElementById('ridge-wrap');
  const selectedWorkEl = document.getElementById('selected-work');
  const hintEl = document.getElementById('rd-hint');

  const ROWS = 30;
  // The live slice is snapshotted into history once every this many simulation steps
  const STEPS_PER_HISTORY_SHIFT = 6;

  // Peaks are shaped for a front ridge this wide (about a 1,100px window). Wider ridges narrow the
  // peaks so they keep the same on-screen sharpness, and add columns to keep the same point spacing.
  const REFERENCE_FRONT_SPAN_PX = 1000;
  const MIN_COLUMNS = 168;
  const MAX_COLUMNS = 320;
  const REFERENCE_COLUMN_SPACING_PX = REFERENCE_FRONT_SPAN_PX / (MIN_COLUMNS - 1);

  // Peak heights. The pointer's main peak grows by a further MAIN_PEAK_HOLD_LIFT while held.
  const MAIN_PEAK_HEIGHT_SCALE = 1.2;
  const MAIN_PEAK_HOLD_LIFT = 0.5;
  const SPUR_HEIGHT_SCALE = 1.15;
  // Row amplitude shrinks by this fraction from front (depth 0) to back (depth 1)
  const PERSPECTIVE_AMPLITUDE_FALLOFF = 0.55;
  // Peaks stay this far below the canvas top, which tucks 1rem under the hero copy
  const RIDGE_TOP_CLEARANCE_PX = 28;

  // Fixed 60 Hz simulation step, so every per-step smoothing constant below behaves the same on any display
  const SIMULATION_STEP_MS = 1000 / 60;
  const MAX_SIMULATION_STEPS_PER_FRAME = 4;
  const MAX_FRAME_GAP_MS = 250;
  const VSYNC_JITTER_SNAP_MS = SIMULATION_STEP_MS * 0.1;

  const GROUND_COLOR = '#0e0f11';
  const INK_RGB = [237, 234, 228]; // #edeae4
  const HISTORY_LINE_WIDTH = 1.45;

  const ANALYSER_FFT_SIZE = 512;
  const FREQ_BIN_COUNT = ANALYSER_FFT_SIZE / 2;

  // Analyser byte magnitude (0-255) -> ridge height contribution
  const SPECTRUM_LEVEL_BY_BYTE = new Float32Array(256);
  for (let b = 0; b < 256; b++) SPECTRUM_LEVEL_BY_BYTE[b] = Math.pow(b / 255, 1.3);

  function makePaletteSnapshot() {
    return { stops: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], midPos: 0.5 };
  }
  function copyPaletteInto(targetPalette, sourcePalette) {
    for (let s = 0; s < 3; s++) {
      for (let c = 0; c < 3; c++) targetPalette.stops[s][c] = sourcePalette.stops[s][c];
    }
    targetPalette.midPos = sourcePalette.midPos;
  }

  // Waterfall history: preallocated rows and palette snapshots, recycled on every shift
  const history = Array.from({ length: ROWS }, () => new Float32Array(MIN_COLUMNS));
  const glowHistory = new Float32Array(ROWS);
  const paletteHistory = Array.from({ length: ROWS }, makePaletteSnapshot);
  let liveSlice = new Float32Array(MIN_COLUMNS);
  const livePalette = makePaletteSnapshot();

  // Per-column arrays, rebuilt by setColumnCount() when the canvas width changes
  let columnCount = 0;
  let columnU = null;        // 0..1 across the ridge
  let columnWindow = null;   // taper to zero at both ends
  let columnFreqBin = null;  // analyser bin sampled by each column
  let rawSliceBuffer = null, smoothedSliceBuffer = null, projectedRowY = null; // reused per-step scratch
  // Temporally smoothed visual grain (analog ridge tremor without 60fps flicker)
  let grainField = new Float32Array(MIN_COLUMNS);
  let grainTarget = new Float32Array(MIN_COLUMNS);
  // Peak widths are multiplied by this; below 1 on ridges wider than REFERENCE_FRONT_SPAN_PX
  let peakWidthScale = 1;

  // Linear resample of a per-column array to a new column count (same 0..1 extent)
  function resampleColumns(source, targetCount) {
    const resampled = new Float32Array(targetCount);
    const lastSourceIndex = source.length - 1;
    for (let i = 0; i < targetCount; i++) {
      const position = (i / (targetCount - 1)) * lastSourceIndex;
      const leftIndex = Math.floor(position);
      const rightIndex = Math.min(lastSourceIndex, leftIndex + 1);
      resampled[i] = lerp(source[leftIndex], source[rightIndex], position - leftIndex);
    }
    return resampled;
  }

  // Rebuilds every per-column array; the terrain is resampled, so a resize doesn't reset it
  function setColumnCount(newColumnCount) {
    if (newColumnCount === columnCount) return;
    columnCount = newColumnCount;
    columnU = new Float32Array(columnCount);
    columnWindow = new Float32Array(columnCount);
    columnFreqBin = new Int16Array(columnCount);
    for (let i = 0; i < columnCount; i++) {
      const u = i / (columnCount - 1);
      columnU[i] = u;
      columnWindow[i] = Math.pow(Math.sin(u * Math.PI), 1.1);
      columnFreqBin[i] = Math.min(FREQ_BIN_COUNT - 1, Math.floor(Math.pow(u, 1.65) * (FREQ_BIN_COUNT * 0.55)));
    }
    for (let k = 0; k < ROWS; k++) history[k] = resampleColumns(history[k], columnCount);
    liveSlice = resampleColumns(liveSlice, columnCount);
    grainField = resampleColumns(grainField, columnCount);
    grainTarget = resampleColumns(grainTarget, columnCount);
    rawSliceBuffer = new Float32Array(columnCount);
    smoothedSliceBuffer = new Float32Array(columnCount);
    projectedRowY = new Float32Array(columnCount);
  }

  // Columns for a front ridge this wide: reference point spacing, in steps of 8 so small resizes don't resample
  function columnCountForSpan(frontSpanPx) {
    const columnsAtReferenceSpacing = frontSpanPx / REFERENCE_COLUMN_SPACING_PX + 1;
    const roundedToEight = Math.round(columnsAtReferenceSpacing / 8) * 8;
    return Math.max(MIN_COLUMNS, Math.min(MAX_COLUMNS, roundedToEight));
  }

  // Continuously smoothed RGB color stops for silky per-ridge transitions
  const smoothStops = [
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
  // Per-step spur values hoisted out of the per-column loop
  const spurCenter = new Float32Array(SPUR_COUNT);
  const spurInverseWidth = new Float32Array(SPUR_COUNT);
  const spurPeakAmp = new Float32Array(SPUR_COUNT);

  function resetSpur(sp, tight) {
    const spread = tight ? 0.48 : 0.62;
    sp.offset = (Math.random() - 0.5) * spread;
    sp.vel = (Math.random() - 0.5) * 0.0032;
    sp.width = 0.016 + Math.random() * 0.032;
    sp.amp = 0.22 + Math.random() * 0.76;
    sp.age = 0;
    sp.duration = 48 + Math.random() * 72;
  }

  function refreshGrainTarget() {
    for (let i = 0; i < columnCount; i++) grainTarget[i] = Math.random() - 0.48;
  }
  setColumnCount(MIN_COLUMNS);
  refreshGrainTarget();

  // Size-dependent ridge geometry, recomputed only on resize
  const ridgeLayout = { topY: 0, bottomY: 0, maxAmp: 0, margin: 0, insetRatio: 0, angleShift: 0 };

  let W = 0, H = 0, dpr = 1;
  let pointer = { x: 0.45, y: 0.42, active: false, down: false };
  let smoothPtr = { x: 0.45, y: 0.42 };
  let prevPtrX = 0.45, pointerVel = 0;
  let prevRawX = 0.45, prevRawY = 0.42;
  let vibY = 0, vibX = 0, hWiggle = 0, vWiggle = 0;
  let interactionMix = 0;
  let holdMix = 0;
  let scrollSilence = 1.0;
  let lastAppliedScrollY = null;
  let introFade = 0.0;
  let navFadingOut = false;
  let audioUnlocked = false;
  let isTabHidden = false;
  let rafId = null;
  let previousFrameTimestamp = null;
  let unsimulatedTimeMs = 0;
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

  // Reused result object: read it immediately, the next call overwrites it
  const sharedChordState = { idxA: 0, idxB: 1, blend: 0 };
  function getChordState() {
    const total = CHORDS.length;
    const phase = ((chordClock % total) + total) % total;
    const idxA = Math.floor(phase);
    const frac = phase - idxA;
    const glide = frac < 0.52 ? 0 : (frac - 0.52) / 0.48;
    sharedChordState.idxA = idxA;
    sharedChordState.idxB = (idxA + 1) % total;
    sharedChordState.blend = glide * glide * (3 - 2 * glide);
    return sharedChordState;
  }

  // Eases the shared smoothStops toward the chord's palette and writes the result into outPalette
  function computePalette(chordState, nx, ny, hold, outPalette) {
    const pA = CHORD_PALETTES[chordState.idxA];
    const pB = CHORD_PALETTES[chordState.idxB];
    const b = chordState.blend;
    const lift = (1 - ny) * 14 + hold * 16;
    const leadTint = (activeLeadColor && hold > 0.05) ? Math.min(0.88, hold * 0.88) : 0;

    for (let s = 0; s < 3; s++) {
      for (let c = 0; c < 3; c++) {
        let target = Math.min(255, lerp(pA[s][c], pB[s][c], b) + lift);
        if (s === 1 && leadTint > 0) target = lerp(target, activeLeadColor[c], leadTint);
        smoothStops[s][c] += (target - smoothStops[s][c]) * 0.055;
        outPalette.stops[s][c] = smoothStops[s][c];
      }
    }
    const targetMid = Math.max(0.14, Math.min(0.86, nx));
    smoothMidPos += (targetMid - smoothMidPos) * 0.08;
    outPalette.midPos = smoothMidPos;
    return outPalette;
  }

  // One gradient stop color: the palette stroke composited over the ink stroke ("source-over").
  // paletteWeight = gradientAlpha / combinedAlpha; the ink gets the remaining weight.
  function compositedStopColor(paletteRgb, paletteWeight) {
    const inkWeight = 1 - paletteWeight;
    const red = Math.round(paletteRgb[0] * paletteWeight + INK_RGB[0] * inkWeight);
    const green = Math.round(paletteRgb[1] * paletteWeight + INK_RGB[1] * inkWeight);
    const blue = Math.round(paletteRgb[2] * paletteWeight + INK_RGB[2] * inkWeight);
    return `rgb(${red}, ${green}, ${blue})`;
  }

  function setStyleIfChanged(element, property, value) {
    if (element && element.style[property] !== value) element.style[property] = value;
  }

  // ---------- Web Audio Engine ----------
  let audioCtx = null, analyser = null, masterGain = null, filter = null, fbGain = null;
  let leadOsc = null, leadSubOsc = null, leadGain = null;
  let lastLeadNoteIdx = -1, leadPluck = 0;
  let voices = [], freqBins = null;
  let audioOn = window.EmatthSite ? window.EmatthSite.getSoundPref() : true;

  // Last target scheduled on each AudioParam, so unchanged targets are not re-sent every step
  let lastScheduledParamTargets = new WeakMap();
  function setParamTargetIfChanged(audioParam, targetValue, timeConstant, now) {
    const previousTarget = lastScheduledParamTargets.get(audioParam);
    const tolerance = Math.max(1e-4, Math.abs(targetValue) * 0.002);
    if (previousTarget !== undefined && Math.abs(targetValue - previousTarget) <= tolerance) return;
    lastScheduledParamTargets.set(audioParam, targetValue);
    audioParam.setTargetAtTime(targetValue, now, timeConstant);
  }
  // Call before scheduling a param directly, so the next synth update re-sends its targets
  function forgetScheduledParamTargets() {
    lastScheduledParamTargets = new WeakMap();
  }

  // Matches the backing store to the canvas's own CSS box (not its padded parent, which would
  // stretch the image vertically and soften every line). Returns true when the backing store was
  // reallocated, which clears the canvas.
  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = rect.width;
    H = rect.height;

    // Ample top headroom so sharply peaked back ridges never clip at y = 0
    const isMobile = W < 600;
    ridgeLayout.topY = Math.max(115, H * 0.42);
    ridgeLayout.bottomY = H - 18;
    ridgeLayout.maxAmp = Math.min(168, H * 0.31);
    ridgeLayout.margin = Math.max(14, W * (isMobile ? 0.035 : 0.05));
    ridgeLayout.insetRatio = isMobile ? 0.125 : 0.17;
    ridgeLayout.angleShift = W * (isMobile ? 0.048 : 0.075);

    const frontSpanPx = W - 2 * ridgeLayout.margin;
    peakWidthScale = Math.min(1, REFERENCE_FRONT_SPAN_PX / frontSpanPx);
    setColumnCount(columnCountForSpan(frontSpanPx));

    // Hero height may have changed: re-apply the scroll fade on the next frame
    lastAppliedScrollY = null;

    const backingWidth = Math.round(W * dpr);
    const backingHeight = Math.round(H * dpr);
    if (canvas.width === backingWidth && canvas.height === backingHeight) return false;
    canvas.width = backingWidth;
    canvas.height = backingHeight;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return true;
  }

  // Resize callbacks run after this frame's animation callback already drew, so a cleared
  // canvas would be painted blank (the resize flicker): redraw immediately instead.
  function handleCanvasResize() {
    if (resizeCanvas() && scrollSilence > 0.002) draw();
  }

  function initAudio() {
    if (audioCtx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = new AC();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = ANALYSER_FFT_SIZE;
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

    for (let i = 0; i < voices.length; i++) {
      const v = voices[i];
      const fA = CHORDS[idxA][i];
      const fB = CHORDS[idxB][i];
      const freq = fA * Math.pow(fB / fA, blend);
      setParamTargetIfChanged(v.osc.frequency, freq, 0.18, now);
      const voiceVib = i >= 2 ? chordVibCents * (0.45 + 0.55 * (i / voices.length)) : 0;
      setParamTargetIfChanged(v.osc.detune, v.baseDetune + voiceVib, 0.018, now);

      const dist = Math.abs(i - focusVoice);
      const spotlight = Math.exp(-(dist * dist) / 2.2);
      const baseFloor = i < 2 ? 0.56 : (0.12 + brightness * 0.45);
      const velBoost = Math.min(0.45, vel * 2.8) * spotlight;
      const targetGain = v.baseWeight * (baseFloor + spotlight * (0.65 + brightness * 0.85) + velBoost);
      setParamTargetIfChanged(v.gain.gain, targetGain, 0.09, now);
    }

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
        setParamTargetIfChanged(leadOsc.frequency, noteFreq, 0.025, now);
        setParamTargetIfChanged(leadSubOsc.frequency, noteFreq * 0.5, 0.025, now);
        setParamTargetIfChanged(leadOsc.detune, leadDetune, 0.015, now);
        setParamTargetIfChanged(leadSubOsc.detune, -18 + (leadDetune + 24) * 0.7, 0.015, now);

        const highTame = noteFreq > 1400 ? Math.max(0.58, 1 - (noteFreq - 1400) / 2800) : 1.0;
        const tremolo = 1.0 + Math.min(0.45, (vWiggle + hWiggle) * 0.5);
        const leadVol = (0.14 + brightness * 0.09) * highTame * tremolo * (1.0 + leadPluck * 0.38);
        setParamTargetIfChanged(leadGain.gain, leadVol, 0.035, now);
      } else {
        lastLeadNoteIdx = -1;
        setParamTargetIfChanged(leadGain.gain, 0.0001, 0.22, now);
      }
    }
    leadPluck *= 0.86;

    const cutoff = 520 + brightness * 3100 + nx * 950 + Math.min(1200, (vel + hWiggle) * 4800);
    setParamTargetIfChanged(filter.frequency, Math.min(8200, cutoff), 0.08, now);
    setParamTargetIfChanged(filter.Q, 1.1 + brightness * 2.2 + Math.min(2.0, hWiggle * 2.5), 0.08, now);
    setParamTargetIfChanged(fbGain.gain, 0.30 + hold * 0.14, 0.14, now);

    const envGain = scrollSilence * introFade;
    const baseVol = 0.055 + (active ? 0.045 : 0) + Math.min(0.025, vel * 0.18);
    const targetVol = Math.max(0.0001, baseVol * envGain);
    setParamTargetIfChanged(masterGain.gain, targetVol, 0.12, now);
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
      forgetScheduledParamTargets();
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
      forgetScheduledParamTargets();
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
      forgetScheduledParamTargets();
      masterGain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.22);
    }
  });

  window.addEventListener('pagehide', () => {
    if (window.EmatthAudio && window.EmatthAudio.isPlaying()) {
      window.EmatthAudio.fadeOutForNavigation(80);
    }
  });

  // Smooth scroll-down fade of waves & gradual audio silencing across spacious buffer.
  // Called from the animation loop instead of a scroll listener, and does nothing unless the page scrolled.
  function updateScrollTransition() {
    const scrollY = window.scrollY;
    if (scrollY === lastAppliedScrollY) return;
    lastAppliedScrollY = scrollY;

    const heroH = heroPlate ? heroPlate.offsetHeight : 760;
    const ratio = Math.max(0, Math.min(1, scrollY / (heroH * 1.05)));
    const easeOut = 1 - (ratio * ratio * (3 - 2 * ratio));
    scrollSilence = Math.pow(Math.max(0, easeOut), 1.45);

    setStyleIfChanged(ridgeWrap, 'opacity', String(Math.max(0, easeOut)));
    setStyleIfChanged(ridgeWrap, 'transform', `translateY(${ratio * 36}px)`);
    if (selectedWorkEl) {
      const reveal = Math.min(1, Math.max(0.28, (scrollY - heroH * 0.22) / (heroH * 0.55)));
      setStyleIfChanged(selectedWorkEl, 'opacity', String(reveal));
    }
  }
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
    setStyleIfChanged(hintEl, 'opacity', '0');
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

  // Computes the next terrain slice. Returns a shared buffer: copy it before the next call.
  function computeSlice(chordState) {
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
    const sharp = 1.0 - holdMix * 0.24;
    const mainPeakInverseWidth = 1 / (0.036 * sharp * peakWidthScale);
    const mainPeakWeight = 0.82 * MAIN_PEAK_HEIGHT_SCALE * (1 + holdMix * MAIN_PEAK_HOLD_LIFT);
    const peakRichness = 0.4 + 0.6 * richness;

    for (let k = 0; k < SPUR_COUNT; k++) {
      const sp = spurs[k];
      sp.age += (pointer.down ? 1.35 : 0.75);
      sp.offset += sp.vel * (1 + holdMix * 0.8);
      if (sp.age >= sp.duration) {
        resetSpur(sp, pointer.down);
      }
      // Column-independent spur terms, computed once per step instead of once per column
      const lifeEnv = Math.sin((sp.age / sp.duration) * Math.PI);
      const weight = (k < 4 ? 0.62 : 0.38 + holdMix * 0.52) * peakRichness * lifeEnv;
      spurCenter[k] = cx + sp.offset;
      spurInverseWidth[k] = 1 / (sp.width * sharp * peakWidthScale);
      spurPeakAmp[k] = sp.amp * weight * SPUR_HEIGHT_SCALE;
    }

    for (let i = 0; i < columnCount; i++) {
      grainField[i] += (grainTarget[i] - grainField[i]) * 0.12;
    }

    const useSpectrum = audioOn && freqBins;
    const spectrumGain = 0.65 + holdMix * 0.35;

    for (let i = 0; i < columnCount; i++) {
      const u = columnU[i];

      const w1 = 0.5 + 0.5 * Math.sin(u * Math.PI * 3.5 - t * 1.15);
      const w2 = 0.5 + 0.5 * Math.sin(u * Math.PI * 6.0 + t * 0.82 + cx * 5.2);
      const w3 = 0.5 + 0.5 * Math.sin(u * Math.PI * 11.0 - t * 1.6 + richness * 3.6);
      const baseSine = 0.34 * (w1 * w1 * w1) + 0.24 * Math.pow(w2, 3.4) + 0.16 * Math.pow(w3, 2.8);

      const dMain = (u - cx) * mainPeakInverseWidth;
      let harmonicPeaks = mainPeakWeight * Math.exp(-dMain * dMain);

      for (let k = 0; k < SPUR_COUNT; k++) {
        const d = (u - spurCenter[k]) * spurInverseWidth[k];
        harmonicPeaks += spurPeakAmp[k] * Math.exp(-d * d);
      }
      harmonicPeaks *= amp;

      let v = baseSine * 0.52 + harmonicPeaks * 0.82;

      if (useSpectrum) {
        v = v * 0.74 + SPECTRUM_LEVEL_BY_BYTE[freqBins[columnFreqBin[i]]] * spectrumGain;
      }

      const noiseAmp = 0.034 + v * 0.075;
      const grain = grainField[i] * noiseAmp;

      rawSliceBuffer[i] = Math.max(0, (v + grain) * columnWindow[i]);
    }

    for (let i = 0; i < columnCount; i++) {
      const prev = rawSliceBuffer[i > 0 ? i - 1 : 0];
      const next = rawSliceBuffer[i < columnCount - 1 ? i + 1 : columnCount - 1];
      smoothedSliceBuffer[i] = prev * 0.18 + rawSliceBuffer[i] * 0.64 + next * 0.18;
    }

    return smoothedSliceBuffer;
  }

  // Vertical scale for a row whose tallest point would rise maxRawRise px above yBase. Rows that would
  // pass the knee are scaled down as a whole, so tall peaks keep their shape. The roll-off is gentle
  // (x / (1 + x), not tanh) so rows that overshoot by different amounts stay at different heights
  // instead of stacking into a flat cap under the canvas top.
  function rowFitScale(yBase, maxRawRise) {
    const maxAllowed = Math.max(16, yBase - RIDGE_TOP_CLEARANCE_PX);
    const knee = maxAllowed * 0.7;
    if (maxRawRise <= knee) return 1;
    const head = maxAllowed - knee;
    const overshoot = (maxRawRise - knee) / head;
    const fittedRise = knee + head * (overshoot / (1 + overshoot));
    return fittedRise / maxRawRise;
  }

  // Draws one ridge at a continuous depth (0 = front, 1 = back). Expects fillStyle to be the ground color.
  function drawRidgeRow(rowValues, depth, palette, rawGlow, lineWidth, fadeAlpha) {
    const yBase = ridgeLayout.bottomY - depth * (ridgeLayout.bottomY - ridgeLayout.topY);
    const inset = depth * W * ridgeLayout.insetRatio;
    const skew = (depth - 0.5) * ridgeLayout.angleShift;
    const leftX = ridgeLayout.margin + inset + skew;
    const rightX = W - ridgeLayout.margin - inset + skew;
    const span = rightX - leftX;
    const ampScale = (1 - depth * PERSPECTIVE_AMPLITUDE_FALLOFF) * ridgeLayout.maxAmp;

    let rowMaxValue = 0;
    for (let i = 0; i < columnCount; i++) if (rowValues[i] > rowMaxValue) rowMaxValue = rowValues[i];
    const risePerUnit = ampScale * rowFitScale(yBase, rowMaxValue * ampScale);
    for (let i = 0; i < columnCount; i++) projectedRowY[i] = yBase - rowValues[i] * risePerUnit;

    // Occluder: hides the rows behind this one
    ctx.beginPath();
    ctx.moveTo(leftX, yBase + 4);
    for (let i = 0; i < columnCount; i++) ctx.lineTo(leftX + columnU[i] * span, projectedRowY[i]);
    ctx.lineTo(rightX, yBase + 4);
    ctx.closePath();
    ctx.globalAlpha = 1;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(leftX, projectedRowY[0]);
    for (let i = 1; i < columnCount; i++) ctx.lineTo(leftX + columnU[i] * span, projectedRowY[i]);

    // One stroke equal to the ink line with the palette gradient line drawn over it:
    // combined alpha A = a_ink + a_grad - a_ink * a_grad, each stop = (palette * a_grad + ink * a_ink * (1 - a_grad)) / A
    const inkAlpha = 0.16 + (1 - depth) * 0.84;
    const gradientAlpha = Math.min(1.0, Math.max(0.44, rawGlow) * (1 - depth * 0.36));
    const combinedAlpha = inkAlpha + gradientAlpha - inkAlpha * gradientAlpha;
    const paletteWeight = gradientAlpha / combinedAlpha;

    const gradient = ctx.createLinearGradient(leftX, 0, rightX, 0);
    gradient.addColorStop(0.04, compositedStopColor(palette.stops[0], paletteWeight));
    gradient.addColorStop(palette.midPos, compositedStopColor(palette.stops[1], paletteWeight));
    gradient.addColorStop(0.96, compositedStopColor(palette.stops[2], paletteWeight));
    ctx.strokeStyle = gradient;
    ctx.lineWidth = lineWidth;
    ctx.globalAlpha = combinedAlpha * fadeAlpha;
    ctx.stroke();
  }

  function draw() {
    ctx.globalAlpha = 1;
    ctx.fillStyle = GROUND_COLOR;
    ctx.fillRect(0, 0, W, H);

    // History rows glide back continuously: each one moves a full row spacing between shifts.
    // Right after a shift, history[0] sits exactly under the live row; the farthest row fades out.
    const shiftPhase = (frame % STEPS_PER_HISTORY_SHIFT) / STEPS_PER_HISTORY_SHIFT;
    const glowAgeDecay = Math.pow(0.96, shiftPhase);
    const farthestRow = ROWS - 1;
    for (let k = farthestRow; k >= 0; k--) {
      const depth = (k + shiftPhase) / farthestRow;
      const fadeAlpha = k === farthestRow ? 1 - shiftPhase : 1;
      drawRidgeRow(history[k], depth, paletteHistory[k], glowHistory[k] * glowAgeDecay, HISTORY_LINE_WIDTH, fadeAlpha);
    }
    drawRidgeRow(liveSlice, 0, livePalette, interactionMix, 2.25 + holdMix * 0.65, 1);
    ctx.globalAlpha = 1;
  }

  function pushHistorySnapshot(sliceSource, paletteSource, glowValue) {
    const recycledRow = history.pop();
    recycledRow.set(sliceSource);
    history.unshift(recycledRow);
    const recycledPalette = paletteHistory.pop();
    copyPaletteInto(recycledPalette, paletteSource);
    paletteHistory.unshift(recycledPalette);
    for (let r = ROWS - 1; r > 0; r--) glowHistory[r] = glowHistory[r - 1] * 0.96;
    glowHistory[0] = glowValue;
  }

  // One fixed 60 Hz simulation step (motion, synth, palette, history)
  function simulateStep() {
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
    for (let i = 0; i < columnCount; i++) liveSlice[i] += (target[i] - liveSlice[i]) * followRate;
    computePalette(chordState, smoothPtr.x, smoothPtr.y, holdMix, livePalette);

    if (frame % STEPS_PER_HISTORY_SHIFT === 0) {
      refreshGrainTarget();
      pushHistorySnapshot(liveSlice, livePalette, interactionMix);
    }
  }

  // How many simulation steps this animation frame should run.
  // 60 Hz displays get exactly one per frame (vsync jitter and slight refresh drift are absorbed),
  // 120 Hz displays get one every other frame, and dropped frames are caught up (up to a cap).
  function simulationStepsDue(timestamp) {
    const elapsedMs = previousFrameTimestamp === null ? SIMULATION_STEP_MS : timestamp - previousFrameTimestamp;
    previousFrameTimestamp = timestamp;
    unsimulatedTimeMs += elapsedMs > MAX_FRAME_GAP_MS ? SIMULATION_STEP_MS : elapsedMs;

    if (unsimulatedTimeMs < SIMULATION_STEP_MS * 0.75) return 0;
    const stepCount = Math.min(MAX_SIMULATION_STEPS_PER_FRAME, Math.max(1, Math.round(unsimulatedTimeMs / SIMULATION_STEP_MS)));
    unsimulatedTimeMs -= stepCount * SIMULATION_STEP_MS;
    if (Math.abs(unsimulatedTimeMs) < VSYNC_JITTER_SNAP_MS) unsimulatedTimeMs = 0;
    // Hit the cap after a long stall: drop the backlog instead of fast-forwarding
    if (unsimulatedTimeMs > SIMULATION_STEP_MS) unsimulatedTimeMs = 0;
    return stepCount;
  }

  function onAnimationFrame(timestamp) {
    if (isTabHidden) {
      rafId = null;
      previousFrameTimestamp = null;
      unsimulatedTimeMs = 0;
      return;
    }

    updateScrollTransition();
    const stepCount = simulationStepsDue(timestamp);
    for (let s = 0; s < stepCount; s++) simulateStep();
    if (stepCount > 0 && scrollSilence > 0.002) {
      draw();
    }
    rafId = requestAnimationFrame(onAnimationFrame);
  }

  document.addEventListener('visibilitychange', () => {
    isTabHidden = document.hidden;
    if (isTabHidden) {
      if (masterGain && audioCtx) {
        forgetScheduledParamTargets();
        masterGain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.12);
      }
    } else {
      if (!rafId) rafId = requestAnimationFrame(onAnimationFrame);
    }
  });

  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(handleCanvasResize).observe(canvas);
  } else {
    window.addEventListener('resize', handleCanvasResize);
  }
  resizeCanvas();

  // Pre-seed waterfall history so frame 1 renders sculpted
  for (let k = 0; k < ROWS; k++) {
    t += 0.09;
    chordClock += 0.008;
    const seedChordState = getChordState();
    const seedSlice = computeSlice(seedChordState);
    computePalette(seedChordState, smoothPtr.x, smoothPtr.y, 0, livePalette);
    pushHistorySnapshot(seedSlice, livePalette, 0.44);
  }
  liveSlice.set(history[0]);
  rafId = requestAnimationFrame(onAnimationFrame);
})();
