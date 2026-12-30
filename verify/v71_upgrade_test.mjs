import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');

function makeParam(initial = 0) {
  return {
    value: initial,
    events: [],
    setValueAtTime(v, t) { this.value = v; this.events.push(['set', v, t]); },
    linearRampToValueAtTime(v, t) { this.value = v; this.events.push(['lin', v, t]); },
    exponentialRampToValueAtTime(v, t) {
      assert.ok(v > 0, `exponentialRampToValueAtTime requires > 0, got ${v}`);
      this.value = v;
      this.events.push(['exp', v, t]);
    },
    setTargetAtTime(v, t, tc) { this.value = v; this.events.push(['target', v, t, tc]); },
  };
}

function makeMockAudioContext({ full = true } = {}) {
  const stats = {
    gains: [],
    oscillators: [],
    filters: [],
    bufferSources: [],
    panners: [],
    convolvers: [],
    compressors: [],
    buffers: [],
  };

  class MockAudioContext {
    constructor() {
      this.sampleRate = 48000;
      this.currentTime = 0.5;
      this.state = 'running';
      this.destination = { id: 'destination', connect() {} };
    }
    resume() { this.state = 'running'; return Promise.resolve(); }
    decodeAudioData() { return Promise.resolve({ duration: 0.4, decodedFake: true }); }
    createGain() {
      const node = { type: 'gain', gain: makeParam(1), connections: [], connect(d) { this.connections.push(d); return d; } };
      stats.gains.push(node);
      return node;
    }
    createOscillator() {
      const node = {
        type: 'sine',
        frequency: makeParam(440),
        started: null,
        stopped: null,
        connect(d) { return d; },
        start(t = 0) { node.started = t; },
        stop(t = 0) { node.stopped = t; },
      };
      stats.oscillators.push(node);
      return node;
    }
    createBuffer(channels, length, sampleRate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      const buf = {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: ch => data[ch],
      };
      stats.buffers.push(buf);
      return buf;
    }
    createBufferSource() {
      const node = {
        type: 'bufferSource',
        buffer: null,
        loop: false,
        playbackRate: makeParam(1),
        started: null,
        stopped: null,
        connect(d) { return d; },
        start(t = 0, offset = 0, dur) { node.started = { t, offset, dur }; },
        stop(t = 0) { node.stopped = t; },
      };
      stats.bufferSources.push(node);
      return node;
    }
  }

  if (full) {
    MockAudioContext.prototype.createDynamicsCompressor = function () {
      const node = {
        type: 'compressor',
        threshold: makeParam(-12),
        knee: makeParam(6),
        ratio: makeParam(12),
        attack: makeParam(0.001),
        release: makeParam(0.075),
        connect(d) { return d; },
      };
      stats.compressors.push(node);
      return node;
    };
    MockAudioContext.prototype.createBiquadFilter = function () {
      const node = {
        type: 'lowpass',
        frequency: makeParam(1000),
        Q: makeParam(1),
        connect(d) { return d; },
      };
      stats.filters.push(node);
      return node;
    };
    MockAudioContext.prototype.createConvolver = function () {
      const node = { type: 'convolver', buffer: null, connect(d) { return d; } };
      stats.convolvers.push(node);
      return node;
    };
    MockAudioContext.prototype.createStereoPanner = function () {
      const node = { type: 'panner', pan: makeParam(0), connect(d) { return d; } };
      stats.panners.push(node);
      return node;
    };
  }

  return { MockAudioContext, stats };
}

async function testAudioEngine() {
  const { createAudioEngine } = await import(pathToFileURL(path.join(root, 'js/audio.js')).href);

  // 1. Full mock AudioContext with missing mp3s (fetch rejects)
  const origWindow = globalThis.window;
  const origNavigator = globalThis.navigator;
  const origFetch = globalThis.fetch;

  const fullMock = makeMockAudioContext({ full: true });
  globalThis.window = { AudioContext: fullMock.MockAudioContext };
  Object.defineProperty(globalThis, 'navigator', { value: { userActivation: { isActive: true } }, configurable: true });
  globalThis.fetch = async () => ({ ok: false });

  try {
    const engine = createAudioEngine();
    engine.unlock();
    await new Promise(r => setTimeout(r, 20));

    const status = engine.getAudioStatus();
    for (const key of ['decodedCount', 'totalSamples', 'loadedKeys', 'bgmEnabled', 'bgmTrack', 'bgmVolume', 'muted']) {
      assert.ok(key in status, `getAudioStatus missing key: ${key}`);
    }
    assert.equal(status.reverbReady, true, 'Convolver arena reverb should be ready');
    assert.ok(status.reverbWetMix >= 0.18 && status.reverbWetMix <= 0.24, `wet mix ${status.reverbWetMix} must be in 0.18-0.24`);
    assert.ok(Math.abs(status.reverbDecaySec - 0.42) < 0.03, `reverbDecaySec ${status.reverbDecaySec} should be ~0.42s`);
    assert.equal(status.physicalSynth, true);

    // Check generated stereo arena impulse response
    assert.equal(fullMock.stats.convolvers.length, 1);
    const ir = fullMock.stats.convolvers[0].buffer;
    assert.equal(ir.numberOfChannels, 2, 'Arena IR must be stereo');
    assert.ok(ir.duration >= 0.40 && ir.duration <= 0.50, `IR duration ${ir.duration}s out of range`);

    const left = ir.getChannelData(0);
    const right = ir.getChannelData(1);
    const sr = ir.sampleRate;
    const earlyStart = Math.floor(0.012 * sr);
    const earlyEnd = Math.floor(0.045 * sr);
    let earlyEnergy = 0, lateEnergy = 0, midEnergy = 0;
    let diffEnergy = 0;
    for (let i = earlyStart; i < earlyEnd; i++) {
      earlyEnergy += left[i] * left[i] + right[i] * right[i];
      diffEnergy += (left[i] - right[i]) ** 2;
    }
    for (let i = Math.floor(0.06 * sr); i < Math.floor(0.18 * sr); i++) {
      midEnergy += left[i] * left[i] + right[i] * right[i];
    }
    for (let i = Math.floor(0.30 * sr); i < ir.length; i++) {
      lateEnergy += left[i] * left[i] + right[i] * right[i];
    }
    assert.ok(earlyEnergy > 0.01, 'IR should have distinct early reflections in 12-45ms');
    assert.ok(diffEnergy > 0.005, 'IR early reflections should be stereo decorrelated');
    assert.ok(midEnergy > lateEnergy * 2.5, 'IR diffuse tail should decay cleanly over time');

    // Exercise wet send gain value
    const wetGainNode = fullMock.stats.gains.find(g => Math.abs(g.gain.value - status.reverbWetMix) < 1e-6);
    assert.ok(wetGainNode, 'Dry/wet bus must have dedicated wet send gain matching reverbWetMix');

    // Exercise physical voices
    const oscBefore = fullMock.stats.oscillators.length;
    const srcBefore = fullMock.stats.bufferSources.length;

    engine.playCueStrike(0.25, -0.4);
    engine.playCueStrike(0.92, 0.2);
    engine.playBallClack(0.2, 0.0, false);
    engine.playBallClack(0.88, 0.3, true);
    engine.playCushionThud(0.65, -0.6);
    engine.playPocketDrop(0.25, 0.8);
    engine.playPocketDrop(0.95, -0.8);
    engine.playJawRattle(0.7, 0.9);
    engine.updateRollingSound(2.5, 0.3);
    engine.updateRollingSound(0, 0);
    engine.playChalkRub();
    engine.playMiscue();

    assert.ok(fullMock.stats.oscillators.length - oscBefore >= 20, 'Physical synthesis should emit layered modal oscillators');
    assert.ok(fullMock.stats.bufferSources.length - srcBefore >= 12, 'Physical synthesis should emit filtered noise transients');

    // Verify 3-stage pocket drop spans jaw graze -> rustle -> deep net settle
    const dropOscStart = fullMock.stats.oscillators.length;
    engine.playPocketDrop(0.9, 0.1);
    const dropOscs = fullMock.stats.oscillators.slice(dropOscStart);
    assert.ok(dropOscs.length >= 4, 'Pocket drop should emit jaw graze + deep settle + micro-settle tones');
    const times = dropOscs.map(o => o.started);
    const maxGap = Math.max(...times) - Math.min(...times);
    assert.ok(maxGap >= 0.09 && maxGap <= 0.20, `Pocket drop timing spread ${maxGap.toFixed(3)}s should be ~90-200ms`);

    // Verify ball-to-ball clack modal peaks cover ~2.6kHz, ~4.8kHz, ~7.4kHz
    const clackOscStart = fullMock.stats.oscillators.length;
    engine.playBallClack(0.8, 0, false);
    const clackFreqs = fullMock.stats.oscillators.slice(clackOscStart).map(o => o.frequency.events[0][1]);
    assert.ok(clackFreqs.some(f => f > 2350 && f < 2850), `Expected ~2.6kHz modal peak, got ${clackFreqs}`);
    assert.ok(clackFreqs.some(f => f > 4500 && f < 5200), `Expected ~4.8kHz modal peak, got ${clackFreqs}`);
    assert.ok(clackFreqs.some(f => f > 6900 && f < 7900), `Expected ~7.4kHz modal peak, got ${clackFreqs}`);

    // Mute guard
    engine.setMuted(true);
    const oscMutedBefore = fullMock.stats.oscillators.length;
    engine.playCueStrike(1, 0);
    engine.playBallClack(1, 0, true);
    assert.equal(fullMock.stats.oscillators.length, oscMutedBefore, 'Muted engine must not spawn audio nodes');
    engine.setMuted(false);

    // 2. Verify decoded mp3 samples do NOT bypass physical synthesis
    const sampleMock = makeMockAudioContext({ full: true });
    globalThis.window = { AudioContext: sampleMock.MockAudioContext };
    globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(16) });
    const sampleEngine = createAudioEngine();
    sampleEngine.unlock();
    await new Promise(r => setTimeout(r, 25));
    assert.ok(sampleEngine.getAudioStatus().decodedCount > 0, 'Fake samples should decode');
    const sOscBefore = sampleMock.stats.oscillators.length;
    sampleEngine.playCueStrike(0.7, 0);
    sampleEngine.playBallClack(0.7, 0, false);
    sampleEngine.playCushionThud(0.7, 0);
    sampleEngine.playPocketDrop(0.7, 0);
    assert.ok(sampleMock.stats.oscillators.length - sOscBefore >= 10, 'Physical synth must layer even when mp3 buffers are loaded');

    // 3. Minimal mock AudioContext (no convolver, panner, biquadFilter, compressor)
    const minMock = makeMockAudioContext({ full: false });
    globalThis.window = { AudioContext: minMock.MockAudioContext };
    globalThis.fetch = async () => ({ ok: false });
    const minEngine = createAudioEngine();
    minEngine.unlock();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(minEngine.getAudioStatus().reverbReady, false);
    minEngine.playCueStrike(0.5, 0);
    minEngine.playBallClack(0.6, 0, true);
    minEngine.playCushionThud(0.5, 0);
    minEngine.playPocketDrop(0.8, 0);
    minEngine.updateRollingSound(1.2, 0);
    minEngine.updateRollingSound(0, 0);
  } finally {
    globalThis.window = origWindow;
    Object.defineProperty(globalThis, 'navigator', { value: origNavigator, configurable: true });
    globalThis.fetch = origFetch;
  }
  console.log('PASS  Audio engine  Stereo 0.42s arena reverb (21% wet), early reflections, HF damping & layered physical synth');
}

function testSourceContracts() {
  const textures = fs.readFileSync(path.join(root, 'js/textures.js'), 'utf8');
  const table = fs.readFileSync(path.join(root, 'js/table.js'), 'utf8');
  const controls = fs.readFileSync(path.join(root, 'js/controls.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');

  // Dimension 1: Ball gloss, twin lightboxes, contact shadow, cloth contrast
  assert.match(table, /clearcoat:\s*1\.0/);
  assert.match(table, /clearcoatRoughness:\s*0\.0(3\d|4\d|5)/);
  assert.match(table, /roughness:\s*0\.(09|1[0-4])/);
  assert.match(table, /metalness:\s*0\.0/);
  assert.match(table, /ior:\s*1\.58/);
  assert.match(table, /reflectivity:\s*0\.95/);
  assert.match(table, /envMapIntensity:\s*isCueBall\s*\?\s*1\.42\s*:\s*\(isBlackBall\s*\?\s*1\.52\s*:\s*1\.48\)/);
  assert.match(table, /feltBed[\s\S]*roughness:\s*0\.(8[89]|9[0-5])/);
  assert.match(table, /feltCushion[\s\S]*roughness:\s*0\.(8[89]|9[0-5])/);
  assert.match(textures, /for\s*\(const sz of \[-1\.28,\s*1\.28\]\)/, 'Twin parallel overhead rectangular light banks');
  assert.match(textures, /baffle/);
  assert.match(textures, /pmrem\.fromScene\(envScene,\s*0\.008\)/);
  assert.match(textures, /disposedGeos/);
  assert.match(textures, /rgba\(1,\s*4,\s*2,\s*0\.98\)/, 'Enhanced contact shadow core');
  assert.match(textures, /Math\.max\(224,\s*Math\.min\(252,/);
  console.log('PASS  Visual PBR    Phenolic resin balls, twin overhead lightboxes, contact AO & matte baize contrast');

  // Dimension 3: Elastic cue shaft, feathering, impact resistance, camera pulse, mobile haptics
  assert.match(table, /cueRearGroup/);
  assert.match(table, /cueMidShaftGroup/);
  assert.match(table, /cueTipShaftGroup/);
  assert.match(table, /flexYaw/);
  assert.match(table, /flexPitch/);
  assert.match(controls, /featherBlend/);
  assert.match(controls, /featherOffset/);
  assert.match(controls, /impactDur\s*=\s*0\.022\s*\+\s*0\.012\s*\*\s*power01/);
  assert.match(controls, /cameraPulse/);
  assert.match(controls, /0\.004\s*\+\s*0\.008\s*\*\s*Math\.pow\(cameraPulse\.power/);
  assert.match(controls, /const camRight = new THREE\.Vector3\(\), camFwd = new THREE\.Vector3\(\), pulseDir = new THREE\.Vector3\(\)/);
  assert.match(app, /navigator\.vibrate\(Math\.round\(8\s*\+\s*clamp\(power01,\s*0,\s*1\)\s*\*\s*14\)\)/);
  console.log('PASS  Cue & feel    2-joint shaft flex, feathering, contact resistance, FOV punch-in & 8-22ms haptics');
}

await testAudioEngine();
testSourceContracts();
console.log('All v7.1 upgrade checks passed.');
