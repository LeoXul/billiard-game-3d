import { RANK_TIERS, getRankTier, ACHIEVEMENTS, AVATAR_OPTIONS } from './config.js';
import { apiRegister, apiLogin, apiGuest, apiMe, apiReportMatch, apiLeaderboard } from './net.js';
import { computeMatchAward } from '../worker/src/accounts.js';

const STORAGE_KEY = 'billiard.profile.v6';
const defaultApi = { apiRegister, apiLogin, apiGuest, apiMe, apiReportMatch, apiLeaderboard };
const achievementById = new Map(ACHIEVEMENTS.map(a => [a.id, a]));

function browserStorage() {
  try { return globalThis.window?.localStorage; }
  catch { return null; } // Storage can be disabled by the browser.
}

function localDate(date) {
  const pad = n => String(n).padStart(2, '0');
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
}

function guest() {
  return { id: null, username: '', nickname: '游客', avatar: AVATAR_OPTIONS[0], isGuest: true,
    points: 0, wins: 0, losses: 0, games: 0, bestBreak: 0 };
}

export function createProfileManager(options = {}) {
  const api = { ...defaultApi, ...options.api };
  const now = options.now ?? Date.now;
  const storage = options.storage ?? browserStorage();
  const listeners = new Set();
  let restored = false;
  let state = { account: guest(), token: null, lastBonusDate: null, progress: {} };

  // Server snapshots omit daily rewards, offline matches and unlocked IDs.
  // Keep those separately per account so a refresh never discards or re-adds them.
  function local() {
    const key = state.account.id ?? 'guest';
    return state.progress[key] ??= { points: 0, wins: 0, losses: 0, games: 0, bestBreak: 0, achievements: [] };
  }

  function getProfile() {
    const { id, username, nickname, avatar, isGuest, points, wins, losses, games, bestBreak } = state.account;
    const extra = local();
    const total = points + extra.points;
    const tier = getRankTier(total);
    const nextTier = RANK_TIERS[RANK_TIERS.indexOf(tier) + 1] ?? null;
    const progressPct = nextTier ? 100 * (total - tier.minPoints) / (nextTier.minPoints - tier.minPoints) : 100;
    return { id, username, nickname, avatar, isGuest, token: state.token, points: total, tier, nextTier, progressPct,
      wins: wins + extra.wins, losses: losses + extra.losses, games: games + extra.games,
      bestBreak: Math.max(bestBreak, extra.bestBreak), achievements: [...extra.achievements] };
  }

  function publish() {
    const profile = getProfile();
    try { storage?.setItem(STORAGE_KEY, JSON.stringify(state)); }
    catch { /* Keep playing in memory when storage is unavailable or full. */ }
    for (const fn of listeners) fn(profile);
    return profile;
  }

  function onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function setAccount({ profile, token = state.token }, keepGuest = false) {
    const previous = keepGuest ? getProfile() : null;
    state.token = token;
    state.account = { ...guest(), ...profile };
    const extra = local();
    // The guest endpoint creates a new ID. Registration with an upgrade token
    // normally keeps the old ID and all its server-side stats.
    if (previous) {
      if (previous.id !== profile.id) delete state.progress[previous.id ?? 'guest'];
      for (const key of ['points', 'wins', 'losses', 'games']) {
        extra[key] = Math.max(extra[key], previous[key] - state.account[key]);
      }
      extra.bestBreak = previous.bestBreak;
      extra.achievements = previous.achievements;
    }
    if (Array.isArray(profile.achievements)) {
      extra.achievements = [...new Set([...extra.achievements, ...profile.achievements])];
    }
  }

  function resetGuest() {
    if (state.account.isGuest) delete state.progress[state.account.id ?? 'guest'];
    state.account = guest();
    state.token = null;
    delete state.progress.guest;
  }

  async function init() {
    if (!restored) {
      restored = true;
      try {
        const saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null');
        if (saved?.account && saved.progress) state = saved;
      } catch { /* An unreadable save starts a fresh local guest. */ }
    }
    const token = state.token;
    if (token) {
      try {
        const response = await api.apiMe(token);
        if (state.token === token) setAccount(response);
      } catch (error) {
        // A network outage must not sign the player out.
        if (state.token === token && error?.status === 401) resetGuest();
      }
    }
    const today = localDate(new Date(now()));
    const dailyBonusAwarded = state.lastBonusDate !== today;
    if (dailyBonusAwarded) {
      local().points += 50;
      state.lastBonusDate = today;
    }
    return { profile: publish(), dailyBonusAwarded };
  }

  async function register({ username, password, nickname, avatar }) {
    const { account, token } = state;
    const data = { username, password, nickname, avatar };
    if (account.isGuest) {
      if (token) data.upgradeToken = token;
      if (!nickname && account.nickname !== '游客') data.nickname = account.nickname;
      if (!avatar) data.avatar = account.avatar;
    }
    const response = await api.apiRegister(data);
    setAccount(response, account.isGuest);
    return publish();
  }

  async function login({ username, password }) {
    setAccount(await api.apiLogin({ username, password }));
    return publish();
  }

  async function updateGuest({ nickname, avatar }) {
    const account = state.account;
    if (!account.isGuest) return getProfile();
    account.nickname = nickname?.trim() || account.nickname;
    account.avatar = avatar || account.avatar;
    try {
      const response = await api.apiGuest({ nickname: account.nickname, avatar: account.avatar });
      if (state.account === account) setAccount(response, true);
    } catch { /* The local identity is usable offline. */ }
    return publish();
  }

  function logout() {
    resetGuest();
    return publish();
  }

  function unlockAchievement(id) {
    const achievement = achievementById.get(id);
    const extra = local();
    if (!achievement || extra.achievements.includes(id)) return null;
    extra.achievements.push(id);
    extra.points += achievement.points;
    publish();
    return achievement;
  }

  function evaluateShotAchievements(ctx = {}) {
    if (ctx.isFoul || ctx.isMiscue || ctx.bottleHit) return [];
    const pot = ctx.legalPot ?? (ctx.legalPotCount ?? ctx.pottedCount) > 0;
    const trick = ctx.trickShotId ?? ctx.challengeId;
    const snooker = ctx.variant === 'snooker';
    const earned = {
      first_pot: pot,
      streak_3: pot && ctx.streak >= 3,
      streak_5: pot && ctx.streak >= 5,
      masse_bottle: pot && (trick === 'bottle_masse' || trick === 'masse_bottle'),
      jump_bottle: pot && (trick === 'bottle_jump' || trick === 'jump_bottle'),
      snooker_30: snooker && ctx.currentBreak >= 30,
      snooker_50: snooker && ctx.currentBreak >= 50,
      chalk_master: pot && (ctx.chalkLevel === 1 || ctx.chalkLevel === 100),
      spotlight_clutch: pot && (ctx.isClutchPot ?? ctx.spotlight),
      party_king: pot && ctx.partyMode,
      challenge_clear: ctx.challengeCleared || (ctx.challengeId && ctx.won),
    };
    return Object.keys(earned).filter(id => earned[id]).map(unlockAchievement).filter(Boolean);
  }

  async function recordMatchResult(matchStats) {
    const { won, variant, mode, opponentType, difficulty, maxStreak, maxBreak, trickShotId, bonusPoints } = matchStats;
    const online = matchStats.online ?? matchStats.isOnline ??
      (mode === 'online' || opponentType === 'online' || opponentType === 'human');
    const extra = local();
    const firstWin = won && online && !extra.achievements.includes('online_first_win');
    const newAchievements = firstWin ? [achievementById.get('online_first_win')] : [];
    const payload = { won, variant, mode, opponentType, difficulty, maxStreak, maxBreak, trickShotId,
      bonusPoints: (Number(bonusPoints) || 0) + (newAchievements[0]?.points ?? 0),
      achievements: [...extra.achievements, ...newAchievements.map(a => a.id)] };
    const token = state.token;
    let result;
    if (token) {
      try { result = await api.apiReportMatch(token, payload); }
      catch { /* Score this game locally using the same formula as the server. */ }
    }
    const awarded = result?.awarded ?? computeMatchAward(payload);
    if (state.token !== token) return { awarded, newAchievements: [], profile: getProfile() };
    // The first-win bonus is already included in the award.
    if (firstWin) extra.achievements.push('online_first_win');
    if (result?.profile) {
      setAccount(result);
    } else {
      extra.points += awarded;
      extra.games++;
      if (won) extra.wins++;
      else extra.losses++;
      extra.bestBreak = Math.max(extra.bestBreak, Math.floor(Number(maxBreak) || 0));
    }
    return { awarded, newAchievements, profile: publish() };
  }

  async function fetchLeaderboard() {
    try {
      const { leaderboard } = await api.apiLeaderboard();
      return { leaderboard, offline: false };
    } catch {
      const { username, nickname, avatar, points, tier, wins, games, bestBreak } = getProfile();
      const player = { rank: 1, username, nickname, avatar, points, tier: tier.label, wins, games, bestBreak };
      return { leaderboard: [player], offline: true };
    }
  }

  return { init, getProfile, register, login, updateGuest, logout, unlockAchievement, evaluateShotAchievements,
    recordMatchResult, fetchLeaderboard, onChange };
}
