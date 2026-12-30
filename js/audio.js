export const BGM_TRACKS = [
  { id: 'jazz1', name: '爵士蓝调', url: './assets/audio/bgm_jazz_1.mp3' },
  { id: 'jazz2', name: '午夜微醺', url: './assets/audio/bgm_jazz_2.mp3' },
  { id: 'lounge3', name: '萨克斯吧台', url: './assets/audio/bgm_lounge_3.mp3' }
];
const sampleKeys = ['ball_hit_soft', 'ball_hit_med', 'ball_hit_hard', 'ball_break',
  'cue_strike', 'cushion_thud', 'pocket_drop', 'chalk_rub', 'crowd_cheer', 'bar_ambience'];
const trackKeys = BGM_TRACKS.map(({ url }) => url.split('/').pop().slice(0, -4));
const samples = [
  ...sampleKeys.map(key => [key, './assets/audio/' + key + '.mp3']),
  ...BGM_TRACKS.map(({ url }, index) => [trackKeys[index], url])
];

// Nothing creates or resumes an AudioContext until a user gesture calls unlock.
export function createAudioEngine() {
  let ctx, compressor, output, noise, rolling, effects, dryBus, wetSend, wetFilter, wetBus, reverbNode, barGain;
  let reverbReady = false;
  const reverbWetMix = 0.21;
  const reverbDecaySec = 0.42;
  let bgmEnabled = true, bgmTrack = 0, bgmVolume = 0.35, ducked = false;
  let music, ambience;
  const buffers = new Map(), failed = new Set();
  let lastBeat = -Infinity;
  let muted = false;
  const level = value => Math.max(0, Math.min(1, Number(value) || 0));
  const masterGain = 0.5;
  const balls = [], rails = [], pockets = [], crowds = [], pops = [];

  // Deterministic PRNG for reproducible physical synthesis and arena impulse response
  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rng = mulberry32(0x4f4e5958);
  const nextVar = () => rng();

  function getAudioStatus() {
    return {
      decodedCount: buffers.size,
      totalSamples: samples.length,
      loadedKeys: [...buffers.keys()],
      bgmEnabled,
      bgmTrack,
      bgmVolume,
      muted,
      reverbReady,
      reverbWetMix,
      reverbDecaySec,
      physicalSynth: true,
    };
  }

  async function loadSample(context, key, url) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error('Missing audio sample');
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      if (ctx !== context) return;
      buffers.set(key, buffer);
    } catch {
      if (ctx !== context) return;
      failed.add(key);
    }
    if (key === 'bar_ambience' || key.startsWith('bgm_')) syncBar();
  }

  function createRoom() {
    reverbReady = false;
    effects = ctx.createGain();
    dryBus = ctx.createGain();
    dryBus.gain.value = 1.0;
    effects.connect(dryBus);
    dryBus.connect(compressor);

    if (!ctx.createConvolver) return;
    const sr = ctx.sampleRate || 44100;
    const irLen = Math.floor(sr * 0.44);
    const impulse = ctx.createBuffer(2, irLen, sr);
    const irRng = mulberry32(0x71a83c5d);

    // Distinct championship hall early reflections (12-45ms) with stereo decorrelation
    const earlyReflections = [
      { ms: 12.4, gainL: 0.44, gainR: 0.32, offsetMs: 1.8 },
      { ms: 17.8, gainL: 0.28, gainR: 0.40, offsetMs: -2.1 },
      { ms: 23.5, gainL: 0.32, gainR: 0.26, offsetMs: 2.6 },
      { ms: 29.1, gainL: 0.20, gainR: 0.28, offsetMs: -1.9 },
      { ms: 35.6, gainL: 0.18, gainR: 0.16, offsetMs: 3.2 },
      { ms: 42.3, gainL: 0.13, gainR: 0.15, offsetMs: -3.5 },
    ];

    const tailStart = Math.floor(0.020 * sr);
    const fadeSamples = Math.floor(0.035 * sr);

    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (const ref of earlyReflections) {
        const delayMs = Math.max(12.0, Math.min(45.0, ref.ms + (ch === 1 ? ref.offsetMs : 0)));
        const idx = Math.floor((delayMs / 1000) * sr);
        const amp = ch === 0 ? ref.gainL : ref.gainR;
        if (idx >= 0 && idx + 2 < irLen) {
          data[idx] += amp;
          data[idx + 1] += -amp * 0.32;
          data[idx + 2] += amp * 0.14;
        }
      }

      // Smooth high-frequency damped diffuse tail (~20ms-440ms)
      let lpState = 0;
      for (let i = tailStart; i < irLen; i++) {
        const t = (i - tailStart) / sr;
        const progress = (i - tailStart) / Math.max(1, irLen - tailStart);
        const env = Math.exp(-t / 0.115);
        const attack = Math.min(1, t / 0.014);
        const white = irRng() * 2 - 1;
        // Progressive single-pole lowpass damping: highs decay faster than mids/lows
        const alpha = 0.56 - 0.42 * progress;
        lpState += alpha * (white - lpState);
        const endFade = i > irLen - fadeSamples ? (irLen - i) / fadeSamples : 1;
        data[i] += lpState * env * attack * endFade * 0.28;
      }
    }

    // RMS normalize impulse response so wet level stays predictable across sample rates
    let sumSq = 0;
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < irLen; i++) sumSq += data[i] * data[i];
    }
    const rms = Math.sqrt(sumSq / Math.max(1, irLen * 2));
    const norm = rms > 1e-6 ? 0.14 / rms : 1;
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < irLen; i++) data[i] *= norm;
    }

    reverbNode = ctx.createConvolver();
    reverbNode.buffer = impulse;
    wetSend = ctx.createGain();
    wetSend.gain.value = reverbWetMix;
    wetBus = ctx.createGain();
    wetBus.gain.value = 1.0;

    effects.connect(wetSend);
    if (ctx.createBiquadFilter) {
      wetFilter = ctx.createBiquadFilter();
      wetFilter.type = 'lowpass';
      wetFilter.frequency.value = 6800;
      wetSend.connect(wetFilter);
      wetFilter.connect(reverbNode);
    } else {
      wetSend.connect(reverbNode);
    }
    reverbNode.connect(wetBus);
    wetBus.connect(compressor);
    reverbReady = true;
  }

  function updateBarGain() {
    barGain?.gain.setTargetAtTime(bgmVolume * (ducked ? 0.3 : 1), ctx.currentTime, ducked ? 0.08 : 0.18);
  }

  // Crossfade only the changed loop. Late decodes always consult the current selection.
  function loop(previous, buffer, volume) {
    if (previous?.source.buffer === buffer) return previous;
    const now = ctx.currentTime;
    if (previous) {
      previous.gain.gain.setTargetAtTime(0, now, 0.045);
      previous.source.stop(now + 0.3);
    }
    if (!buffer) return null;
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = buffer;
    source.loop = true;
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(volume, now, 0.09);
    if (buffer === noise && ctx.createBiquadFilter) {
      // A low murmur when the recorded room is unavailable.
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 450;
      source.connect(filter);
      filter.connect(gain);
    } else source.connect(gain);
    gain.connect(barGain);
    source.start();
    return { source, gain };
  }

  function syncBar() {
    if (!barGain) return;
    const key = trackKeys[bgmTrack];
    const track = buffers.get(key) ?? (failed.has(key) && trackKeys.map(id => buffers.get(id)).find(Boolean));
    const room = buffers.get('bar_ambience') ?? (failed.has('bar_ambience') && noise);
    music = loop(music, bgmEnabled && track, 0.65);
    ambience = loop(ambience, bgmEnabled && room, 0.29);
  }

  function setBgmEnabled(enabled) {
    bgmEnabled = Boolean(enabled);
    syncBar();
    return bgmEnabled;
  }

  function setBgmTrack(indexOrId) {
    const index = typeof indexOrId === 'string' ? BGM_TRACKS.findIndex(t => t.id === indexOrId) : indexOrId;
    if (!Number.isInteger(index) || !BGM_TRACKS[index]) return false;
    bgmTrack = index;
    syncBar();
    return true;
  }

  function setBgmVolume(value) {
    bgmVolume = level(value);
    updateBarGain();
  }

  function setBgmDucked(value) {
    if (ducked === Boolean(value)) return;
    ducked = Boolean(value);
    updateBarGain();
  }

  function unlock() {
    if (muted || ctx?.state === 'running' || navigator.userActivation?.isActive === false) return;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    try {
      if (!ctx || ctx.state === 'closed') {
        ctx = new Audio({ latencyHint: 'interactive' });
        output = ctx.createGain();
        output.gain.value = masterGain;
        if (ctx.createDynamicsCompressor) {
          compressor = ctx.createDynamicsCompressor();
          compressor.threshold.value = -12;
          compressor.knee.value = 6;
          compressor.ratio.value = 12;
          compressor.attack.value = 0.001;
          compressor.release.value = 0.075;
          compressor.connect(output);
        } else {
          compressor = output;
        }
        output.connect(ctx.destination);
        createRoom();
        barGain = ctx.createGain();
        barGain.connect(compressor);
        barGain.gain.value = bgmVolume * (ducked ? 0.3 : 1);
        noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const data = noise.getChannelData(0);
        const noiseRng = mulberry32(0x13579bdf);
        for (let i = 0; i < data.length; i++) data[i] = noiseRng() * 2 - 1;
        balls.length = rails.length = pockets.length = crowds.length = pops.length = 0;
        rolling = music = ambience = null;
        lastBeat = -Infinity;
        buffers.clear();
        failed.clear();
        for (const [key, url] of samples) loadSample(ctx, key, url);
      }
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
    } catch {
      // Embedded browsers may deny audio even with a gesture.
    }
  }

  function setMuted(value) {
    muted = Boolean(value);
    if (muted) updateRollingSound(0);
    if (output) output.gain.setTargetAtTime(muted ? 0 : masterGain, ctx.currentTime, 0.004);
  }

  function audible() {
    return !muted && ctx?.state === 'running' && output && noise;
  }

  // Physics can report a whole rack in one frame. Space out the attacks on
  // the audio clock and cap overlapping sounds independently for each family.
  function reserve(voices, limit, lifetime, spacing) {
    const now = ctx.currentTime;
    while (voices.length && voices[0] + lifetime <= now) voices.shift();
    if (voices.length >= limit) return null;
    const time = Math.max(now, (voices.at(-1) ?? -1) + spacing);
    voices.push(time);
    return time;
  }

  function spatial(panX) {
    if (!ctx.createStereoPanner) return effects;
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-1, Math.min(1, Number(panX) || 0));
    pan.connect(effects);
    return pan;
  }

  function sample(key, time, volume, destination = effects, pitch = 1) {
    const buffer = buffers.get(key);
    if (!buffer) return false;
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = buffer;
    source.playbackRate.value = pitch;
    gain.gain.value = volume;
    source.connect(gain);
    gain.connect(destination);
    source.start(time);
    return true;
  }

  function envelope(node, start, peak, duration, attack, destination) {
    const safePeak = Math.max(0.0001, peak);
    const safeAttack = Math.min(Math.max(0.0001, attack), duration * 0.45);
    const floor = Math.max(0.0001, safePeak * 0.003);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(safePeak, start + safeAttack);
    gain.gain.exponentialRampToValueAtTime(floor, start + duration * 0.95);
    gain.gain.linearRampToValueAtTime(0, start + duration);
    node.connect(gain);
    gain.connect(destination);
  }

  function tone(time, hz, endHz, volume, duration, attack = 0.0004, destination = effects, type = 'sine') {
    const osc = ctx.createOscillator();
    osc.type = type;
    const nyquist = (ctx.sampleRate || 44100) * 0.45;
    const f0 = Math.max(20, Math.min(nyquist, hz));
    const f1 = Math.max(20, Math.min(nyquist, endHz));
    osc.frequency.setValueAtTime(f0, time);
    osc.frequency.exponentialRampToValueAtTime(f1, time + duration * 0.65);
    envelope(osc, time, volume, duration, attack, destination);
    osc.start(time);
    osc.stop(time + duration);
  }

  function filteredTap(time, hz, volume, duration, q = 1.4, attack = 0.0002, destination = effects, filterType = 'bandpass', endHz = null) {
    const source = ctx.createBufferSource();
    source.buffer = noise;
    const maxStart = Math.max(0, (noise.duration || 2) - duration - 0.01);
    const offset = nextVar() * maxStart;
    if (ctx.createBiquadFilter) {
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      const nyquist = (ctx.sampleRate || 44100) * 0.45;
      const f0 = Math.max(40, Math.min(nyquist, hz));
      filter.frequency.setValueAtTime(f0, time);
      if (Number.isFinite(endHz)) {
        filter.frequency.exponentialRampToValueAtTime(Math.max(40, Math.min(nyquist, endHz)), time + duration * 0.85);
      }
      filter.Q.value = q;
      source.connect(filter);
      envelope(filter, time, volume, duration, attack, destination);
    } else {
      envelope(source, time, volume, duration, attack, destination);
    }
    source.start(time, offset, duration);
  }

  function tap(time, hz, volume, duration, q = 1.4, attack = 0.0002, destination = effects) {
    filteredTap(time, hz, volume, duration, q, attack, destination, 'bandpass', null);
  }

  // Cue tip strike ("thwack"): dry leather transient + woody shaft mid-body + chalk snap + low-mid punch
  function playCueStrike(power01, panX = 0) {
    if (!audible()) return;
    const t = ctx.currentTime, p = level(power01), a = 0.14 + 0.86 * Math.sqrt(p);
    const pitch = 0.97 + 0.06 * nextVar();
    const out = spatial(panX);
    // Layer 1: Dry crisp leather-tip transient
    filteredTap(t, (1450 + 1650 * p) * pitch, 0.58 * a, 0.0045 + 0.0035 * p, 1.6, 0.00025, out, 'bandpass');
    // Layer 2: Woody shaft mid-body resonance (~340-750Hz)
    tone(t, (340 + 115 * p) * pitch, (285 + 75 * p) * pitch, 0.48 * a, 0.048 + 0.016 * p, 0.0006, out, 'triangle');
    tone(t, (610 + 140 * p) * pitch, (540 + 110 * p) * pitch, 0.24 * a, 0.026 + 0.008 * p, 0.0004, out, 'sine');
    // Layer 3: Subtle chalky high-mid snap
    filteredTap(t, (2600 + 2200 * p) * pitch, (0.16 + 0.24 * p) * a, 0.008 + 0.006 * p, 2.4, 0.0002, out, 'bandpass');
    // Layer 4: Low-mid punch on medium-heavy strokes
    if (p > 0.45) {
      const punch = (p - 0.45) / 0.55;
      tone(t + 0.0008, (190 + 40 * p) * pitch, 115 * pitch, 0.34 * punch * a, 0.038 + 0.014 * punch, 0.001, out, 'sine');
    }
  }

  // Ball-to-ball clack ("tock"): dense phenolic-resin multi-modal click (~2.6kHz, ~4.8kHz, ~7.4kHz) + body thump
  function playBallClack(intensity, panX = 0, isBreak = false) {
    const v = level(intensity);
    if (!audible() || v < 0.01) return;
    const t = reserve(balls, 12, 0.032, 0.0018);
    if (t === null) return;
    const a = v ** 0.62 / Math.sqrt(1 + 0.16 * Math.max(0, balls.length - 1));
    const pitch = 0.965 + 0.07 * nextVar();
    const out = spatial(panX);

    // Layer 1: Sharp <0.2ms phenolic impact transient
    filteredTap(t, (4200 + 3800 * v) * pitch, 0.88 * a, 0.0018 + 0.0014 * v, 1.1, 0.00018, out, 'bandpass');
    // Layer 2: Multi-modal spherical phenolic resonance peaks
    tone(t, 2580 * pitch, 2555 * pitch, 0.42 * a, 0.024 + 0.008 * v, 0.0003, out, 'sine');
    tone(t, 4820 * pitch, 4785 * pitch, (0.20 + 0.20 * v) * a, 0.015 + 0.006 * v, 0.0003, out, 'sine');
    tone(t, 7380 * pitch, 7320 * pitch, (0.10 + 0.14 * v) * a, 0.009 + 0.004 * v, 0.00025, out, 'sine');
    // Layer 3: Subtle solid body thump
    tone(t + 0.0008, (320 + 90 * v) * pitch, 210 * pitch, (0.14 + 0.16 * v) * a, 0.016 + 0.008 * v, 0.0006, out, 'triangle');

    // Rack-shatter micro-scatter clicks on heavy breaks
    if (isBreak && v > 0.55) {
      for (const [delay, gain] of [[0.005, 0.48], [0.012, 0.36], [0.021, 0.26]]) {
        const bp = 0.95 + 0.10 * nextVar();
        filteredTap(t + delay, 4900 * bp, 0.42 * gain * a, 0.0022, 1.2, 0.00018, out, 'bandpass');
        tone(t + delay, 2610 * bp, 2580 * bp, 0.28 * gain * a, 0.020, 0.0003, out, 'sine');
        tone(t + delay, 4860 * bp, 4815 * bp, 0.16 * gain * a, 0.014, 0.00025, out, 'sine');
      }
    }
  }

  // Cushion thud: muted deep rubbery low-frequency thump (~95-220Hz) + soft cloth-brush transient
  function playCushionThud(intensity, panX = 0) {
    const v = level(intensity);
    if (!audible() || v < 0.01) return;
    const t = reserve(rails, 4, 0.075, 0.006);
    if (t === null) return;
    const a = Math.sqrt(v);
    const pitch = 0.96 + 0.08 * nextVar();
    const out = spatial(panX);
    tone(t, (165 + 48 * v) * pitch, 96 * pitch, 0.68 * a, 0.068 + 0.030 * v, 0.0022, out, 'sine');
    tone(t, (215 + 30 * v) * pitch, 128 * pitch, 0.30 * a, 0.042 + 0.016 * v, 0.0018, out, 'triangle');
    filteredTap(t, (340 + 280 * v) * pitch, 0.44 * a, 0.026 + 0.012 * v, 0.9, 0.0008, out, 'bandpass');
  }

  // Pocket drop (3-stage layered): jaw graze -> leathery/cloth rustle -> heavy settled clonk in net
  function playPocketDrop(intensity, panX = 0) {
    if (!audible()) return;
    const t = reserve(pockets, 4, 0.22, 0.008);
    if (t === null) return;
    const v = level(intensity);
    const a = 0.48 + 0.52 * v;
    const pitch = 0.96 + 0.08 * nextVar();
    const out = spatial(panX);

    // Stage 1 (0-35ms): Brief jaw graze / rim tap
    tone(t, (390 + 80 * v) * pitch, 245 * pitch, 0.38 * a, 0.036, 0.0004, out, 'triangle');
    filteredTap(t, (1550 + 600 * v) * pitch, 0.42 * a, 0.018, 1.4, 0.0003, out, 'bandpass');
    if (v > 0.38) {
      const graze = t + 0.022 + 0.012 * nextVar();
      tone(graze, 430 * pitch, 260 * pitch, 0.24 * v * a, 0.028, 0.0004, out, 'triangle');
      filteredTap(graze, 1850 * pitch, 0.28 * v * a, 0.014, 1.6, 0.00025, out, 'bandpass');
    }

    // Stage 2 (42-95ms): Leathery / cloth & net rustle
    const rustle = t + 0.042 + 0.014 * nextVar();
    filteredTap(rustle, 980 * pitch, 0.32 * a, 0.068, 1.0, 0.008, out, 'bandpass', 420 * pitch);
    filteredTap(rustle + 0.012, 1850 * pitch, 0.16 * a, 0.045, 1.3, 0.006, out, 'bandpass');

    // Stage 3 (95-175ms): Heavy deep settled clonk in the net (~140-260Hz)
    const settle = t + 0.095 + 0.032 * nextVar();
    tone(settle, (195 + 45 * v) * pitch, 142 * pitch, 0.68 * a, 0.095, 0.0022, out, 'sine');
    tone(settle, (255 + 25 * v) * pitch, 178 * pitch, 0.32 * a, 0.068, 0.0018, out, 'triangle');
    filteredTap(settle, 460 * pitch, 0.44 * a, 0.046, 1.1, 0.0015, out, 'bandpass');
    // Subtle micro-settle bump in net
    tone(settle + 0.048, 168 * pitch, 132 * pitch, 0.20 * a, 0.052, 0.002, out, 'sine');
  }

  function playJawRattle(intensity, panX = 0) {
    if (!audible()) return;
    const t = reserve(rails, 4, 0.075, 0.012);
    if (t === null) return;
    const a = Math.sqrt(level(intensity)), out = spatial(panX);
    for (const [delay, gain] of [[0, 1], [0.032, 0.58], [0.085, 0.28]]) {
      tone(t + delay, 420 + 60 * gain, 260, a * gain * 0.39, 0.055, 0.0004, out, 'triangle');
      tap(t + delay, 2400, a * gain * 0.8, 0.015, 1.4, 0.0002, out);
    }
  }

  // One continuous filtered noise source for all rolling balls. Cross the
  // nap against its grain for a brighter, slightly louder rumble.
  function updateRollingSound(speedSum, napDir = 0) {
    const v = Math.sqrt(level(speedSum / 6));
    if (!audible() || !v) {
      if (rolling) {
        rolling.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.018);
        rolling.source.stop(ctx.currentTime + 0.1);
        rolling = null;
      }
      return;
    }
    if (!rolling) {
      const source = ctx.createBufferSource(), gain = ctx.createGain();
      source.buffer = noise;
      source.loop = true;
      gain.gain.value = 0;
      let filter = null;
      if (ctx.createBiquadFilter) {
        filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.value = 0.7;
        source.connect(filter);
        filter.connect(gain);
      } else {
        source.connect(gain);
      }
      gain.connect(compressor);
      source.start();
      rolling = { source, filter, gain };
    }
    const grain = 1 - 0.16 * Math.max(-1, Math.min(1, Number(napDir) || 0));
    rolling.filter?.frequency.setTargetAtTime((95 + v * 410) * grain, ctx.currentTime, 0.045);
    rolling.gain.gain.setTargetAtTime(0.19 * v * grain, ctx.currentTime, 0.035);
  }

  function playChalkRub() {
    if (!audible()) return;
    const t = ctx.currentTime;
    if (sample('chalk_rub', t, 0.75)) return;
    for (let i = 0; i < 5; i++) {
      const start = t + 0.11 + i * 0.145;
      tap(start, i % 2 ? 3300 : 2100, 0.22, 0.18, 0.8, 0.045);
      tap(start + 0.025, 6150, 0.065, 0.12, 1, 0.035);
    }
  }

  function playMiscue() {
    if (!audible()) return;
    const t = ctx.currentTime;
    tap(t, 4900, 0.85, 0.13);
    tone(t, 2850, 680, 0.25, 0.105);
    tone(t + 0.018, 320, 130, 0.26, 0.08);
  }

  function crowd(cheer, intensity) {
    if (!audible()) return;
    const t = reserve(crowds, 2, 1.3, 0.18);
    if (t === null) return;
    const a = 0.3 + 0.7 * level(intensity);
    if (cheer && sample('crowd_cheer', t, 0.42 * a)) return;
    tap(t, cheer ? 1450 : 500, 0.36 * a, 1.45, 0.6, 0.21);
    for (let i = 0; i < 9; i++) {
      const start = t + Math.random() * 0.21;
      const hz = (cheer ? 230 : 150) + Math.random() * 120;
      tone(start, hz, hz * (cheer ? 1.65 : 0.58), 0.037 * a, 0.85 + Math.random() * 0.45, 0.15);
      if (cheer) tap(start + i * 0.09, 1600 + Math.random() * 1400, 0.28 * a, 0.058);
    }
  }

  function playEmotePop() {
    if (!audible()) return;
    const t = reserve(pops, 4, 0.22, 0.045);
    if (t !== null) tone(t, 460, 1030, 0.18, 0.12, 0.008);
  }

  function playBottleClink(intensity = 0.8) {
    if (!audible()) return;
    const t = ctx.currentTime, a = 0.18 + 0.82 * Math.sqrt(level(intensity));
    const pitch = 0.96 + Math.random() * 0.08;
    tap(t, 5900, 0.55 * a, 0.012);
    for (const [hz, gain, length] of [[1320, 0.24, 0.46], [2670, 0.16, 0.32], [4150, 0.1, 0.19]]) {
      tap(t, hz * pitch, a, length, 48);
      tone(t, hz * pitch, hz * pitch, gain * a, length);
    }
    // The bottle lands on its side, then rolls to a stop.
    for (const [delay, gain] of [[0.14, 0.44], [0.23, 0.23], [0.29, 0.12]]) {
      tone(t + delay, 398, 326, gain * a, 0.056);
      tap(t + delay, 948, gain * a, 0.09);
    }
    tap(t + 0.26, 270, a * 0.36, 0.62, 0.9, 0.04);
  }

  function playKissChime() {
    if (!audible()) return;
    const t = ctx.currentTime;
    tap(t, 2250, 0.26, 0.17, 0.9, 0.09);
    tone(t + 0.1, 550, 1470, 0.19, 0.13, 0.008);
    for (const [i, hz] of [1490, 2240, 2990, 4490].entries()) {
      tone(t + 0.17 + i * 0.064, hz, hz * 1.005, 0.13 / (i + 1), 0.72, 0.006);
    }
  }

  function playAchievementChime() {
    if (!audible()) return;
    const start = ctx.currentTime;
    for (const [i, hz] of [880, 1320, 1760].entries()) {
      const time = start + i * 0.085;
      tone(time, hz, hz, 0.13, 0.65, 0.005);
      tone(time, hz * 2.01, hz * 2, 0.04, 0.36, 0.003);
    }
  }

  function playPartyCardFlip() {
    if (!audible()) return;
    const t = ctx.currentTime;
    tap(t, 1200, 0.46, 0.16, 0.8, 0.045);
    tap(t + 0.05, 5100, 0.32, 0.13, 0.7, 0.035);
    tap(t + 0.12, 2600, 0.6, 0.017);
    tone(t + 0.13, 1720, 1730, 0.16, 0.36);
  }

  function playGlassSlam() {
    if (!audible()) return;
    const t = ctx.currentTime;
    tone(t, 164, 56, 0.76, 0.22);
    tap(t, 415, 0.92, 0.13, 0.75);
    tap(t, 3300, 0.6, 0.022);
    tone(t + 0.004, 875, 870, 0.18, 0.24);
    tone(t + 0.048, 208, 125, 0.23, 0.1);
  }

  function playHeartbeat(bpm = 68) {
    if (!audible()) return;
    const start = ctx.currentTime;
    if (start - lastBeat < 60 / Math.max(68, Math.min(118, bpm))) return;
    lastBeat = start;
    tone(start, 90, 52, 0.14, 0.16, 0.015);
    tone(start + 0.18, 78, 48, 0.085, 0.19, 0.015);
  }

  return {
    BGM_TRACKS, getAudioStatus, setBgmEnabled, isBgmEnabled: () => bgmEnabled,
    setBgmTrack, getBgmTrack: () => bgmTrack, setBgmVolume, getBgmVolume: () => bgmVolume, setBgmDucked,
    unlock, setMuted, isMuted: () => muted, playCueStrike, playBallClack, playCushionThud, playPocketDrop,
    playJawRattle, updateRollingSound, playChalkRub, playMiscue, playHeartbeat, playFocus: playHeartbeat,
    playCrowdCheer: (intensity = 1) => crowd(true, intensity), playCrowdGroan: () => crowd(false, 0.8),
    playEmotePop, playBottleClink, playKissChime, playAchievementChime, playPartyCardFlip, playGlassSlam
  };
}
