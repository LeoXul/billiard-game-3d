// Nothing creates or resumes an AudioContext until a user gesture calls unlock.
export function createAudioEngine() {
  let ctx, output, noise;
  let muted = false;
  let lastBall = -1, lastRail = -1;
  const level = value => Math.max(0, Math.min(1, Number(value) || 0));

  function unlock() {
    if (muted || ctx?.state === 'running' || navigator.userActivation?.isActive === false) return;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    try {
      if (!ctx || ctx.state === 'closed') {
        ctx = new Audio();
        output = ctx.createGain();
        output.gain.value = 0.65;
        output.connect(ctx.destination);
        noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.1), ctx.sampleRate);
        const samples = noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
        lastBall = lastRail = -1;
      }
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
    } catch {
      // Embedded browsers may deny audio even with a gesture.
    }
  }

  function setMuted(value) {
    muted = Boolean(value);
    if (output) output.gain.setTargetAtTime(muted ? 0 : 0.65, ctx.currentTime, 0.004);
  }

  function audible() {
    return !muted && ctx?.state === 'running' && output && noise;
  }

  function envelope(source, start, peak, duration, filter) {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(peak, start + 0.0008);
    gain.gain.exponentialRampToValueAtTime(0.00001, start + duration);
    (filter || source).connect(gain);
    gain.connect(output);
    source.start(start);
    source.stop(start + duration);
  }

  function tone(time, hz, endHz, volume, duration) {
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(hz, time);
    osc.frequency.exponentialRampToValueAtTime(endHz, time + duration);
    envelope(osc, time, volume, duration);
  }

  function tap(time, hz, volume, duration) {
    const source = ctx.createBufferSource();
    source.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = Math.min(hz, ctx.sampleRate * 0.45);
    source.connect(filter);
    envelope(source, time, volume, duration, filter);
  }

  function playCueStrike(power01) {
    if (!audible()) return;
    const t = ctx.currentTime, p = 0.2 + 0.8 * level(power01);
    tap(t, 1800 + 2400 * p, 0.55 * p, 0.014);
    tone(t, 490, 155, 0.52 * p, 0.047);
    tone(t, 1390, 1290, 0.21 * p, 0.025);
  }

  function playBallClack(intensity) {
    if (!audible()) return;
    const t = ctx.currentTime, v = level(intensity);
    // Coalesce persistent contact reports within a physics substep burst.
    if (!v || t - lastBall < 0.006) return;
    lastBall = t;
    const a = v ** 0.65, pitch = 0.97 + 0.06 * Math.random();
    tap(t, 2400 + 5100 * v, 0.55 * a, 0.01);
    tone(t, 1860 * pitch, 1830 * pitch, 0.35 * a, 0.034);
    tone(t, 3190 * pitch, 3150 * pitch, 0.43 * a, 0.024);
    tone(t, 5010 * pitch, 4950 * pitch, 0.3 * v, 0.015);
  }

  function playCushionThud(intensity) {
    if (!audible()) return;
    const t = ctx.currentTime, a = Math.sqrt(level(intensity));
    if (!a || t - lastRail < 0.02) return;
    lastRail = t;
    tone(t, 175, 66, 0.58 * a, 0.085);
    tap(t, 850, 0.28 * a, 0.032);
  }

  function playPocketDrop(intensity) {
    if (!audible()) return;
    const t = ctx.currentTime, a = 0.45 + 0.55 * level(intensity);
    for (const [delay, hz, gain] of [[0, 360, 0.42], [0.07, 230, 0.35], [0.123, 290, 0.2], [0.16, 175, 0.13]]) {
      tone(t + delay, hz, hz * 0.5, a * gain, 0.069);
      tap(t + delay, hz * 5, a * gain, 0.038);
    }
  }

  return { unlock, setMuted, isMuted: () => muted, playCueStrike, playBallClack, playCushionThud, playPocketDrop };
}
