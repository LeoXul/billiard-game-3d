// Dynamic Bar Crowd Reactions, Lounge Dance Easter Egg, AI Opponent Distractions & Emotes
// Track 4 companion to js/bar_scene.js — zero external URLs, fully procedural.

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const pick = arr => arr[Math.floor(Math.random() * arr.length)];

const DISTRACTION_LINES = [
  '「这球真的稳吗？」',
  '「手别抖哦～」',
  '「帮你瞄一眼～」',
  '「这杆有点悬呢」',
  '「别紧张，慢慢打」',
  '「要不要我借你瓶可乐？」',
];

const DANCE_LINES = [
  '「舞池开燥！」',
  '「这杆值得跳一段！」',
  '「音乐起来啦～」',
];

const CHEER_LINES = ['「好球！漂亮！」', '「进了！」', '「这杆太帅了！」'];
const GROAN_LINES = ['「哎哟…」', '「差一点啊！」', '「犯规～」'];

function isSpecialMood(mood) {
  return mood === 'cheer' || mood === 'clap' || mood === 'groan' || mood === 'dance' ||
    mood === 'distract' || mood === 'beer' || mood === 'fire' || mood === 'tease';
}

export function createBarEvents(barScene, scene) {
  const patrons = barScene.getPatrons?.() ?? [];
  const opponent = barScene.getOpponent?.() ?? patrons[patrons.length - 1];
  const dancefloor = barScene.getDancefloorCenter?.() ?? { x: 5.85, z: 4.15 };
  const tableCenter = { x: 0, y: 0.4, z: 0 };

  let distractionsEnabled = true;
  let activeEvent = null;
  let dance = null;
  let distraction = null;
  let autoTimer = 22 + Math.random() * 10;
  let eventClock = 0;

  function patronPos(p, y = 1.5) {
    return { x: p.x, y, z: p.z };
  }

  function setActiveEvent(type, message, worldPos, bpmBoost, swayBoost, duration) {
    activeEvent = {
      type,
      message: message || '',
      worldPos: worldPos || { x: 0, y: 1.2, z: 0 },
      bpmBoost: bpmBoost || 0,
      swayBoost: swayBoost || 0,
      remaining: duration,
      duration,
    };
    return activeEvent;
  }

  function clearActiveEvent() {
    activeEvent = null;
  }

  function setWatchMood(lookTarget, duration = 0.45) {
    for (const p of patrons) {
      if (p.isOpponent && distraction) continue;
      if (isSpecialMood(p.mood) && p.moodTimer > 0) continue;
      barScene.setPatronMood(p, 'watch', duration, lookTarget);
    }
  }

  // Keep a peripheral distraction spot in the safe perimeter ring and away from furniture
  function sanitizePeripheralSpot(x, z) {
    const first = barScene.clampSafePosition(x, z);
    let sx = first.x;
    let sz = first.z;

    // Avoid the South-East dancefloor & stage corner
    if (sx > 5.0 && sz > 3.2) {
      sx = 5.40;
      sz = 2.55;
    }
    // Avoid the barstool row: snap to the open gaps between stools
    if (sz < -3.75 && Math.abs(sx) < 3.15) {
      const gaps = [-3.40, -1.80, -0.60, 0.60, 1.80, 3.40];
      sx = gaps.reduce((best, g) => Math.abs(g - sx) < Math.abs(best - sx) ? g : best, gaps[0]);
      sz = -3.58;
    }
    // Avoid booth cocktail tables
    if (sz > 3.75 && Math.abs(sx) < 4.0) sz = 3.55;
    // Avoid side high-top tables
    if (Math.abs(sx) > 5.65 && Math.abs(Math.abs(sz) - 1.60) < 0.62) {
      sx = Math.sign(sx) * 5.40;
    }
    return barScene.clampSafePosition(sx, sz);
  }

  function computeSightlineTarget(cueBallPos, aimAngle) {
    const cx = Number.isFinite(cueBallPos?.x) ? cueBallPos.x : 0;
    const cz = Number.isFinite(cueBallPos?.z) ? cueBallPos.z : 0;
    const ang = Number.isFinite(aimAngle) ? aimAngle : 0;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    // Place the opponent in the player's peripheral sightline along the aim line,
    // but out near the lounge perimeter rather than on the table.
    const reach = 4.2 + (eventClock % 1.2);
    return sanitizePeripheralSpot(cx + dx * reach, cz + dz * reach);
  }

  function triggerDanceEasterEgg() {
    if (dance) return activeEvent;
    const candidates = patrons.filter(p => p.isFemale && !p.isOpponent &&
      !(isSpecialMood(p.mood) && p.moodTimer > 0));
    if (!candidates.length) return false;

    // Prefer the stylish patron nearest the dancefloor so the club lights frame her
    candidates.sort((a, b) =>
      Math.hypot(a.x - dancefloor.x, a.z - dancefloor.z) -
      Math.hypot(b.x - dancefloor.x, b.z - dancefloor.z)
    );
    const dancer = candidates[0];
    const duration = 7.5 + Math.random() * 2.2; // 7-10s lively lounge dance
    dance = {
      patron: dancer,
      elapsed: 0,
      duration,
      savedWpIndex: dancer.wpIndex,
      savedState: dancer.state,
      savedPauseTimer: dancer.pauseTimer,
      savedFacing: dancer.facing,
      clapRefresh: 0,
    };

    barScene.setPatronMood(dancer, 'dance', duration, null, 'lounge');
    barScene.setCrowdMood('clap', 3.2, patronPos(dancer, 1.3), true);
    barScene.pulseClubLights(1.9);
    return setActiveEvent('dance', pick(DANCE_LINES), patronPos(dancer, 1.65), 5, 0.08, duration);
  }

  function endDance() {
    if (!dance) return;
    const d = dance;
    d.patron.mood = 'idle';
    d.patron.moodTimer = 0;
    d.patron.lookTarget = null;
    d.patron.actionTag = '';
    d.patron.wpIndex = d.savedWpIndex;
    d.patron.state = 'pause';
    d.patron.pauseTimer = 1.0;
    d.patron.facing = d.savedFacing;
    dance = null;
    if (activeEvent?.type === 'dance') clearActiveEvent();
  }

  function triggerOpponentDistraction(cueBallPos, aimAngle) {
    if (!distractionsEnabled || !opponent) return false;
    if (distraction) return activeEvent;

    const target = computeSightlineTarget(cueBallPos, aimAngle);
    const message = pick(DISTRACTION_LINES);
    const duration = 6.4;
    distraction = {
      opponent,
      target,
      home: { x: opponent.homeX, z: opponent.homeZ },
      elapsed: 0,
      phase: 'approach',
      actionTag: 'wave',
      actTimer: 0,
      message,
      lookTarget: cueBallPos ? { x: cueBallPos.x, y: 0.1, z: cueBallPos.z } : { ...tableCenter },
    };

    barScene.setPatronMood(opponent, 'distract', duration, distraction.lookTarget, 'wave');
    barScene.pulseClubLights(0.65);
    return setActiveEvent('distraction', message, patronPos(opponent, 1.65), 9, 0.16, duration);
  }

  function endDistraction() {
    if (!distraction) return;
    const d = distraction;
    d.opponent.mood = 'idle';
    d.opponent.moodTimer = 0;
    d.opponent.lookTarget = null;
    d.opponent.actionTag = '';
    distraction = null;
    if (activeEvent?.type === 'distraction') clearActiveEvent();
  }

  function triggerSightlineBlock(cuePos, aimDir) {
    barScene.triggerSightlineWalkPast?.(cuePos, aimDir);
    return setActiveEvent('sightline', '「借过一下！」', cuePos, 7, 0.22, 2.8);
  }

  function triggerSpotlightSweep() {
    barScene.triggerSpotlightSweep?.();
    return setActiveEvent('spotlight', '「灯光秀开始！」', tableCenter, 6, 0.12, 2.2);
  }

  function triggerGlassSlam() {
    const event = setActiveEvent('glass_slam', '「砰！再来一杯！」', tableCenter, 0, 0, 1.3);
    return Object.assign(event, { shakeDuration: 0.38, shakeIntensity: 0.045, hrSpike: 18 });
  }

  function triggerChalkGift() {
    const patron = pick(patrons.filter(p => !isSpecialMood(p.mood)));
    if (patron) barScene.setPatronMood?.(patron, 'cheer', 1.8, tableCenter, 'wave');
    const event = setActiveEvent('chalk_gift', '「送你一块巧粉！」', patron && patronPos(patron), 0, 0, 2);
    return Object.assign(event, { chalkLevel: 1 });
  }

  function triggerWomanCelebration(mode = 'kiss', targetPos) {
    return barScene.triggerWomanCelebration?.(mode, targetPos);
  }

  function triggerAssistPatronWalk(cuePos, aimAngle, persona = 'pro') {
    return barScene.triggerPatronAssistWalk?.(cuePos, aimAngle, persona);
  }

  function triggerEmote(emoteId) {
    const focus = patrons.length ? patrons[Math.floor(Math.random() * patrons.length)] : null;
    const worldPos = focus ? patronPos(focus, 1.6) : { x: 0, y: 1.4, z: 3.5 };
    const cuePos = barScene.getBounds ? { x: 0, y: 0.1, z: 0 } : tableCenter;

    if (emoteId === 'clap') {
      barScene.setCrowdMood('clap', 2.5, tableCenter, true);
      barScene.pulseClubLights(0.5);
      return { icon: '', text: '漂亮！', worldPos };
    }
    if (emoteId === 'fire') {
      barScene.setCrowdMood('fire', 2.9, tableCenter, true);
      barScene.pulseClubLights(1.8);
      return { icon: '', text: '炸裂！', worldPos };
    }
    if (emoteId === 'beer') {
      barScene.setCrowdMood('beer', 2.7, tableCenter, true);
      barScene.pulseClubLights(0.8);
      return { icon: '', text: '干杯！', worldPos };
    }
    if (emoteId === 'tease') {
      if (opponent) barScene.setPatronMood(opponent, 'tease', 2.6, cuePos, 'tease');
      barScene.setCrowdMood('clap', 1.8, tableCenter, true);
      setActiveEvent('tease', '', opponent ? patronPos(opponent, 1.65) : worldPos, 5, 0.06, 2.4);
      return { icon: '', text: '别手抖～', worldPos: opponent ? patronPos(opponent, 1.65) : worldPos };
    }
    return false;
  }

  function onShotResult(info) {
    if (!info) return;
    const cuePos = info.potPos || tableCenter;
    const positive = (info.pottedCount || 0) > 0 || info.isGreatShot || info.isClutchPot;
    const negative = info.isFoul || info.isMiscue || info.isJawRattle;

    if (positive) {
      barScene.setCrowdMood(info.isClutchPot || info.isGreatShot ? 'cheer' : 'clap',
        info.isClutchPot ? 3.6 : 2.8, cuePos, true);
      barScene.pulseClubLights(info.isClutchPot ? 2.0 : 1.15);
      const message = info.isClutchPot ? '「绝杀！！」' : info.isGreatShot ? pick(CHEER_LINES) : pick(CHEER_LINES);
      setActiveEvent('cheer', message, { x: cuePos.x, y: 1.5, z: cuePos.z }, 0, 0, 2.1);
    } else if (negative) {
      barScene.setCrowdMood('groan', 2.3, cuePos, true);
      const message = info.isMiscue ? '「哎…呲杆了」' : info.isJawRattle ? '「差一点啊！」' : pick(GROAN_LINES);
      setActiveEvent('groan', message, { x: cuePos.x, y: 1.5, z: cuePos.z }, 0, 0, 2.0);
    }
  }

  function setDistractionsEnabled(enabled) {
    distractionsEnabled = !!enabled;
    if (!distractionsEnabled) {
      endDistraction();
      endDance();
      clearActiveEvent();
      autoTimer = 18 + Math.random() * 10;
    }
  }

  function getActiveEvent() {
    return activeEvent && activeEvent.remaining > 0 ? activeEvent : null;
  }

  function update(dt, context = null) {
    const safeDt = clamp(Number(dt) || 0, 0, 0.05);
    eventClock += safeDt;

    if (context && typeof context.distractionsEnabled === 'boolean' &&
        context.distractionsEnabled !== distractionsEnabled) {
      setDistractionsEnabled(context.distractionsEnabled);
    }

    if (activeEvent) {
      activeEvent.remaining -= safeDt;
      if (activeEvent.remaining <= 0 && !dance && !distraction) clearActiveEvent();
    }

    // 1. Advance the lounge dance Easter egg
    if (dance) {
      dance.elapsed += safeDt;
      dance.clapRefresh -= safeDt;
      if (dance.clapRefresh <= 0) {
        barScene.pulseClubLights(1.4 + Math.sin(dance.elapsed * 7.2) * 0.45);
        barScene.setCrowdMood('clap', 1.6, patronPos(dance.patron, 1.3), true);
        dance.clapRefresh = 1.5;
      }
      dance.patron.mood = 'dance';
      dance.patron.moodTimer = Math.max(0.2, dance.duration - dance.elapsed);
      if (activeEvent?.type === 'dance') {
        activeEvent.worldPos = patronPos(dance.patron, 1.65);
        activeEvent.remaining = dance.patron.moodTimer;
      }
      if (dance.elapsed >= dance.duration) endDance();
    }

    // 2. Advance the AI Opponent's peripheral distraction act
    if (distraction) {
      const d = distraction;
      d.elapsed += safeDt;
      const opp = d.opponent;
      opp.mood = 'distract';
      opp.moodTimer = Math.max(opp.moodTimer, 0.4);
      const speed = d.phase === 'return' ? 0.72 : 0.95;

      if (d.phase === 'approach' || d.phase === 'return') {
        const goal = d.phase === 'return' ? d.home : d.target;
        const dx = goal.x - opp.x;
        const dz = goal.z - opp.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.14 || (d.phase === 'approach' && d.elapsed > 3.4)) {
          if (d.phase === 'approach') {
            d.phase = 'act';
            d.opponent.moodTimer = 4.2;
            d.actTimer = 0;
          } else {
            endDistraction();
          }
        } else {
          const desired = Math.atan2(dx, dz);
          opp.facing = desired;
          const step = Math.min(dist, speed * safeDt);
          const safe = barScene.clampSafePosition(
            opp.x + (dx / dist) * step,
            opp.z + (dz / dist) * step
          );
          opp.x = safe.x;
          opp.z = safe.z;
          opp.walkCycle += safeDt * 6.0;
        }
      } else {
        // Act phase: wave -> stretch -> check phone, glancing back at the cue ball
        d.actTimer += safeDt;
        const act = d.actTimer < 1.45 ? 'wave' : d.actTimer < 2.9 ? 'stretch' : 'phone';
        if (d.actionTag !== act) {
          d.actionTag = act;
          opp.actionTag = act;
          opp.actionPhase = 0;
        }
        opp.moodTimer = Math.max(opp.moodTimer, 0.4);
        if (activeEvent?.type === 'distraction') {
          activeEvent.worldPos = patronPos(opp, 1.65);
          activeEvent.remaining = Math.max(0.4, 6.4 - d.elapsed);
        }
        if (d.actTimer >= 4.2) {
          d.phase = 'return';
          d.elapsed = 0;
          opp.actionTag = 'wave';
        }
      }
    }

    // 3. Ambient crowd watching during aiming / clutch / ball motion
    if (context) {
      const focus = context.cueBallPos && Number.isFinite(context.cueBallPos.x)
        ? { x: context.cueBallPos.x, y: 0.12, z: context.cueBallPos.z }
        : tableCenter;
      const tense = !!context.isClutch && !context.isMoving;
      if (context.isMoving || tense || context.isPlayerTurn || context.isClutch) {
        setWatchMood(focus, tense ? 0.35 : 0.5);
      }
    }

    // 4. Occasional organic distractions & dances when enabled
    if (!distractionsEnabled || dance || distraction || activeEvent || context?.isMoving ||
        context?.isPlayerTurn === false) return;
    autoTimer -= safeDt;
    if (autoTimer > 0) return;
    autoTimer = 18 + Math.random() * 16;

    const hype = clamp(context?.hypeLevel ?? 0, 0, 1);
    const roll = Math.random();
    const angle = context?.aimAngle ?? 0;
    if (roll < 0.19) triggerSightlineBlock(context?.cueBallPos, { x: Math.cos(angle), z: Math.sin(angle) });
    else if (roll < 0.35) triggerSpotlightSweep();
    else if (roll < 0.49) triggerGlassSlam();
    else if (roll < 0.65) triggerChalkGift();
    else if (roll < 0.76 + hype * 0.14) triggerDanceEasterEgg();
    else triggerOpponentDistraction(context?.cueBallPos, angle);
  }

  return {
    onShotResult,
    triggerDanceEasterEgg,
    triggerOpponentDistraction,
    triggerSightlineBlock, triggerSpotlightSweep, triggerGlassSlam, triggerChalkGift,
    triggerWomanCelebration, triggerAssistPatronWalk,
    triggerEmote,
    update,
    getActiveEvent,
    setDistractionsEnabled,
  };
}
