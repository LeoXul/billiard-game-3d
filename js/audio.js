// Nothing creates or resumes an AudioContext until a user gesture calls unlock.
export function createAudioEngine() {
  let ctx, compressor, output, noise, rolling;
  let lastBeat = -Infinity;
  let muted = false;
  const level = value => Math.max(0, Math.min(1, Number(value) || 0));
  const masterGain = 0.5;
  const balls = [], rails = [], pockets = [], crowds = [], pops = [];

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
        noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const samples = noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
        balls.length = rails.length = pockets.length = crowds.length = pops.length = 0;
        rolling = null;
        lastBeat = -Infinity;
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

  function envelope(node, start, peak, duration, attack) {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(peak, start + attack);
    gain.gain.exponentialRampToValueAtTime(peak * 0.003, start + duration * 0.95);
    gain.gain.linearRampToValueAtTime(0, start + duration);
    node.connect(gain);
    gain.connect(compressor);
  }

  function tone(time, hz, endHz, volume, duration, attack = 0.0004) {
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(hz, time);
    osc.frequency.exponentialRampToValueAtTime(endHz, time + duration * 0.65);
    envelope(osc, time, volume, duration, attack);
    osc.start(time);
    osc.stop(time + duration);
  }

  function tap(time, hz, volume, duration, q = 1.4, attack = 0.0002) {
    const source = ctx.createBufferSource();
    source.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = Math.min(hz, ctx.sampleRate * 0.45);
    filter.Q.value = q;
    source.connect(filter);
    envelope(filter, time, volume, duration, attack);
    source.start(time, Math.random() * (noise.duration - duration), duration);
  }

  function playCueStrike(power01) {
    if (!audible()) return;
    const t = ctx.currentTime, p = level(power01), a = 0.12 + 0.88 * Math.sqrt(p);
    tap(t, 1700 + 1450 * p, 0.55 * a, 0.007);
    tone(t, 1060 + 120 * p, 980, 0.38 * a, 0.019);
    tone(t, 350, 305, 0.46 * a, 0.054, 0.001);
  }

  function playBallClack(intensity) {
    const v = level(intensity);
    if (!audible() || v < 0.01) return;
    const t = reserve(balls, 10, 0.035, 0.0024);
    if (t === null) return;
    const a = v ** 0.65 / Math.sqrt(1 + 0.2 * (balls.length - 1));
    const pitch = (0.96 + 0.08 * Math.random()) * (0.975 + 0.05 * v);
    tap(t, 3500 + 4000 * v, 0.85 * a, 0.0015 + 0.0013 * v);
    tone(t, 2400 * pitch, 2380 * pitch, 0.4 * a, 0.033);
    tone(t, 4830 * pitch, 4780 * pitch, (0.16 + 0.18 * v) * a, 0.021);
    if (v > 0.5) tone(t + 0.002, 275, 235, 0.26 * (v - 0.5), 0.02, 0.001);
  }

  function playCushionThud(intensity) {
    const v = level(intensity);
    if (!audible() || v < 0.01) return;
    const t = reserve(rails, 4, 0.075, 0.006);
    if (t === null) return;
    const a = Math.sqrt(v);
    tone(t, 150 + 30 * v, 95, 0.65 * a, 0.05 + 0.025 * v, 0.002);
    tap(t, 450 + 420 * v, 0.52 * a, 0.025);
  }

  function playPocketDrop(intensity) {
    if (!audible()) return;
    const t = reserve(pockets, 4, 0.21, 0.008);
    if (t === null) return;
    const a = 0.45 + 0.55 * level(intensity);
    const settle = t + 0.07 + 0.04 * Math.random();
    tone(t, 235, 192, 0.48 * a, 0.045);
    tap(t, 1250, 0.4 * a, 0.015);
    tone(settle, 148, 110, 0.64 * a, 0.094, 0.002);
    tap(settle, 580, 0.5 * a, 0.042);
    for (const delay of [0.024, 0.052]) {
      const gain = delay < 0.04 ? 0.14 : 0.07;
      tap(settle + delay, 1350 + 700 * Math.random(), gain * a, 0.016);
      tone(settle + delay, 390, 315, gain * a, 0.023);
    }
  }

  function playJawRattle(intensity) {
    if (!audible()) return;
    const t = reserve(rails, 4, 0.075, 0.012);
    if (t === null) return;
    const a = Math.sqrt(level(intensity));
    for (const [delay, gain] of [[0, 1], [0.032, 0.58], [0.085, 0.28]]) {
      tone(t + delay, 420 + 60 * gain, 260, a * gain * 0.39, 0.055);
      tap(t + delay, 2400, a * gain * 0.8, 0.015);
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

  function playHeartbeat(bpm = 68) {
    if (!audible()) return;
    const start = ctx.currentTime;
    if (start - lastBeat < 60 / Math.max(68, Math.min(118, bpm))) return;
    lastBeat = start;
    tone(start, 90, 52, 0.14, 0.16, 0.015);
    tone(start + 0.18, 78, 48, 0.085, 0.19, 0.015);
  }

  return {
    unlock, setMuted, isMuted: () => muted, playCueStrike, playBallClack, playCushionThud, playPocketDrop,
    playJawRattle, updateRollingSound, playChalkRub, playMiscue, playHeartbeat, playFocus: playHeartbeat,
    playCrowdCheer: (intensity = 1) => crowd(true, intensity), playCrowdGroan: () => crowd(false, 0.8),
    playEmotePop
  };
}
