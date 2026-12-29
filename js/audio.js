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
  let ctx, compressor, output, noise, rolling, effects, barGain;
  let bgmEnabled = true, bgmTrack = 0, bgmVolume = 0.35, ducked = false;
  let music, ambience;
  const buffers = new Map(), failed = new Set();
  let lastBeat = -Infinity;
  let muted = false;
  const level = value => Math.max(0, Math.min(1, Number(value) || 0));
  const masterGain = 0.5;
  const balls = [], rails = [], pockets = [], crowds = [], pops = [];

  function getAudioStatus() {
    return { decodedCount: buffers.size, totalSamples: samples.length, loadedKeys: [...buffers.keys()],
      bgmEnabled, bgmTrack, bgmVolume, muted };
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
    effects = ctx.createGain();
    effects.connect(compressor);
    if (!ctx.createConvolver) return;
    const room = ctx.createConvolver(), wet = ctx.createGain();
    const impulse = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 0.38), ctx.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = impulse.getChannelData(channel);
      for (let i = Math.floor(0.012 * ctx.sampleRate); i < data.length; i++) {
        data[i] = (2 * Math.random() - 1) * (1 - i / data.length) ** 3;
      }
    }
    room.buffer = impulse;
    wet.gain.value = 0.13;
    effects.connect(room);
    room.connect(wet);
    wet.connect(compressor);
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
    if (buffer === noise) {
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
        compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -12;
        compressor.knee.value = 6;
        compressor.ratio.value = 12;
        compressor.attack.value = 0.001;
        compressor.release.value = 0.075;
        output = ctx.createGain();
        output.gain.value = masterGain;
        compressor.connect(output);
        output.connect(ctx.destination);
        createRoom();
        barGain = ctx.createGain();
        barGain.connect(compressor);
        barGain.gain.value = bgmVolume * (ducked ? 0.3 : 1);
        noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const data = noise.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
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
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(peak, start + attack);
    gain.gain.exponentialRampToValueAtTime(peak * 0.003, start + duration * 0.95);
    gain.gain.linearRampToValueAtTime(0, start + duration);
    node.connect(gain);
    gain.connect(destination);
  }

  function tone(time, hz, endHz, volume, duration, attack = 0.0004, destination = effects) {
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(hz, time);
    osc.frequency.exponentialRampToValueAtTime(endHz, time + duration * 0.65);
    envelope(osc, time, volume, duration, attack, destination);
    osc.start(time);
    osc.stop(time + duration);
  }

  function tap(time, hz, volume, duration, q = 1.4, attack = 0.0002, destination = effects) {
    const source = ctx.createBufferSource();
    source.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = Math.min(hz, ctx.sampleRate * 0.45);
    filter.Q.value = q;
    source.connect(filter);
    envelope(filter, time, volume, duration, attack, destination);
    source.start(time, Math.random() * (noise.duration - duration), duration);
  }

  function playCueStrike(power01, panX = 0) {
    if (!audible()) return;
    const t = ctx.currentTime, p = level(power01), a = 0.12 + 0.88 * Math.sqrt(p);
    const out = spatial(panX);
    if (sample('cue_strike', t, a, out)) return;
    tap(t, 1700 + 1450 * p, 0.55 * a, 0.007, 1.4, 0.0002, out);
    tone(t, 1060 + 120 * p, 980, 0.38 * a, 0.019, 0.0004, out);
    tone(t, 350, 305, 0.46 * a, 0.054, 0.001, out);
  }

  function playBallClack(intensity, panX = 0, isBreak = false) {
    const v = level(intensity);
    if (!audible() || v < 0.01) return;
    const t = reserve(balls, 10, 0.035, 0.0024);
    if (t === null) return;
    const a = v ** 0.65 / Math.sqrt(1 + 0.2 * (balls.length - 1));
    const pitch = 0.94 + 0.12 * Math.random(), out = spatial(panX);
    const key = isBreak ? 'ball_break' : v < 0.3 ? 'ball_hit_soft' : v < 0.68 ? 'ball_hit_med' : 'ball_hit_hard';
    if (sample(key, t, a, out, pitch)) return;
    tap(t, 3500 + 4000 * v, 0.85 * a, 0.0015 + 0.0013 * v, 1.4, 0.0002, out);
    tone(t, 2400 * pitch, 2380 * pitch, 0.4 * a, 0.033, 0.0004, out);
    tone(t, 4830 * pitch, 4780 * pitch, (0.16 + 0.18 * v) * a, 0.021, 0.0004, out);
    if (v > 0.5) tone(t + 0.002, 275, 235, 0.26 * (v - 0.5), 0.02, 0.001, out);
  }

  function playCushionThud(intensity, panX = 0) {
    const v = level(intensity);
    if (!audible() || v < 0.01) return;
    const t = reserve(rails, 4, 0.075, 0.006);
    if (t === null) return;
    const a = Math.sqrt(v), out = spatial(panX);
    if (sample('cushion_thud', t, 0.48 * a, out)) return;
    tone(t, 150 + 30 * v, 95, 0.65 * a, 0.05 + 0.025 * v, 0.002, out);
    tap(t, 450 + 420 * v, 0.52 * a, 0.025, 1.4, 0.0002, out);
  }

  function playPocketDrop(intensity, panX = 0) {
    if (!audible()) return;
    const t = reserve(pockets, 4, 0.21, 0.008);
    if (t === null) return;
    const a = 0.45 + 0.55 * level(intensity), out = spatial(panX);
    if (sample('pocket_drop', t, 1.4 * a, out)) return;
    const settle = t + 0.07 + 0.04 * Math.random();
    tone(t, 235, 192, 0.48 * a, 0.045, 0.0004, out);
    tap(t, 1250, 0.4 * a, 0.015, 1.4, 0.0002, out);
    tone(settle, 148, 110, 0.64 * a, 0.094, 0.002, out);
    tap(settle, 580, 0.5 * a, 0.042, 1.4, 0.0002, out);
    for (const delay of [0.024, 0.052]) {
      const gain = delay < 0.04 ? 0.14 : 0.07;
      tap(settle + delay, 1350 + 700 * Math.random(), gain * a, 0.016, 1.4, 0.0002, out);
      tone(settle + delay, 390, 315, gain * a, 0.023, 0.0004, out);
    }
  }

  function playJawRattle(intensity, panX = 0) {
    if (!audible()) return;
    const t = reserve(rails, 4, 0.075, 0.012);
    if (t === null) return;
    const a = Math.sqrt(level(intensity)), out = spatial(panX);
    for (const [delay, gain] of [[0, 1], [0.032, 0.58], [0.085, 0.28]]) {
      tone(t + delay, 420 + 60 * gain, 260, a * gain * 0.39, 0.055, 0.0004, out);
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
      const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
      source.buffer = noise;
      source.loop = true;
      filter.type = 'bandpass';
      filter.Q.value = 0.7;
      gain.gain.value = 0;
      source.connect(filter);
      filter.connect(gain);
      gain.connect(compressor);
      source.start();
      rolling = { source, filter, gain };
    }
    const grain = 1 - 0.16 * Math.max(-1, Math.min(1, Number(napDir) || 0));
    rolling.filter.frequency.setTargetAtTime((95 + v * 410) * grain, ctx.currentTime, 0.045);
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
