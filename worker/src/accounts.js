// Account system + points/leaderboard core shared by BOTH transports:
//   - Cloudflare Durable Object `Accounts` (worker/src/index.js)
//   - local Node server (server/local_ws_server.mjs)
//
// All rules, validation, salted SHA-256 password hashing, points and tier
// calculations live here; only the persistence hooks differ.

export const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
};

export const TIERS = [
  { id: 'bronze', label: '青铜', minPoints: 0 },
  { id: 'silver', label: '白银', minPoints: 300 },
  { id: 'gold', label: '黄金', minPoints: 700 },
  { id: 'platinum', label: '铂金', minPoints: 1300 },
  { id: 'diamond', label: '钻石', minPoints: 2100 },
  { id: 'master', label: '147宗师', minPoints: 3200 },
];

export const MATCH_POINTS = { win: 30, draw: 12, loss: 5 };
export const MAX_BONUS_POINTS = 500;
export const MAX_POINTS_PER_REPORT = 1000;
const MAX_ACHIEVEMENT_BONUS = 500;

export function tierForPoints(points) {
  const value = Number.isFinite(Number(points)) ? Number(points) : 0;
  let tier = TIERS[0];
  for (const entry of TIERS) if (value >= entry.minPoints) tier = entry;
  return tier;
}

export function tierLabelForPoints(points) {
  return tierForPoints(points).label;
}

export function tierIdForPoints(points) {
  return tierForPoints(points).id;
}

function toHex(bytes) {
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function randomHex(byteLength = 16) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

// Web Crypto digest used by the Cloudflare Worker (and also available in modern Node).
export async function webDigest(password, salt) {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  return toHex(await crypto.subtle.digest('SHA-256', data));
}

function equalHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function emptyData() {
  return { users: {}, byName: {}, tokens: {} };
}

function normalizeData(raw) {
  const data = emptyData();
  if (!raw || typeof raw !== 'object') return data;
  data.users = raw.users && typeof raw.users === 'object' ? raw.users : {};
  data.byName = raw.byName && typeof raw.byName === 'object' ? raw.byName : {};
  data.tokens = raw.tokens && typeof raw.tokens === 'object' ? raw.tokens : {};
  // Rebuild the username index and fill in any fields missing from older files.
  for (const user of Object.values(data.users)) {
    if (!user || typeof user !== 'object') continue;
    user.nickname = cleanText(user.nickname) || (!user.isGuest && user.username ? user.username : '游客');
    user.avatar = cleanText(user.avatar) || '🎱';
    user.points = Math.max(0, Math.floor(Number(user.points) || 0));
    user.wins = Math.max(0, Math.floor(Number(user.wins) || 0));
    user.losses = Math.max(0, Math.floor(Number(user.losses) || 0));
    user.games = Math.max(0, Math.floor(Number(user.games ?? user.matches) || 0));
    user.bestBreak = Math.max(0, Math.floor(Number(user.bestBreak) || 0));
    if (!Array.isArray(user.achievements)) user.achievements = [];
    if (!user.createdAt) user.createdAt = new Date().toISOString();
    if (!user.isGuest && user.username) data.byName[user.username.toLowerCase()] = user.id;
  }
  return data;
}

export function publicUser(user) {
  const tier = tierForPoints(user.points);
  return {
    id: user.id,
    username: user.username,
    nickname: user.nickname || (!user.isGuest && user.username ? user.username : '游客'),
    avatar: user.avatar || '🎱',
    isGuest: !!user.isGuest,
    points: user.points,
    tier: tier.label,
    tierId: tier.id,
    wins: user.wins,
    losses: user.losses,
    games: user.games,
    bestBreak: user.bestBreak,
    createdAt: user.createdAt,
  };
}

function cleanText(value, maxLength = 24) {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, maxLength)
    : '';
}

const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;

function parseBody(text) {
  if (text === '' || text === undefined || text === null) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function bearerToken(header) {
  if (typeof header !== 'string') return '';
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match ? match[1] : '';
}

function userForToken(data, header) {
  const token = bearerToken(header);
  if (!token) return null;
  const id = data.tokens[token];
  return id && data.users[id] ? { token, user: data.users[id] } : null;
}

function normalizeResult(body) {
  const raw = body.result ?? body.outcome ?? body.won;
  if (raw === true || raw === 'win' || raw === 'won' || raw === 'victory') return 'win';
  if (raw === false || raw === 'loss' || raw === 'lose' || raw === 'lost') return 'loss';
  if (raw === 'draw' || raw === 'tie') return 'draw';
  return null;
}

function positiveInt(value) {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? Math.floor(num) : 0;
}

// Verified server-side award: base win/loss + online/difficulty multiplier +
// streak/break/trick-shot bonuses + capped achievement bonusPoints.
export function computeMatchAward(body = {}) {
  const result = normalizeResult(body) || 'loss';
  let base = MATCH_POINTS[result] ?? MATCH_POINTS.loss;
  let multiplier = 1;
  const mode = String(body.mode ?? '').toLowerCase();
  const opponentType = String(body.opponentType ?? '').toLowerCase();
  if (mode === 'online' || mode === 'pvp' || opponentType === 'human' || opponentType === 'online') {
    multiplier *= 1.5;
  }
  const difficulty = String(body.difficulty ?? '').toLowerCase();
  if (difficulty === 'amateur') multiplier *= 1.2;
  else if (difficulty === 'pro') multiplier *= 1.5;
  else if (difficulty === 'master') multiplier *= 2;

  const bonus = Math.min(
    MAX_ACHIEVEMENT_BONUS,
    Math.min(120, positiveInt(body.maxStreak) * 10) +
    Math.min(120, positiveInt(body.maxBreak) * 8) +
    (body.trickShotId ? 25 : 0) +
    positiveInt(body.bonusPoints),
  );
  return Math.min(MAX_POINTS_PER_REPORT, Math.round(base * multiplier) + bonus);
}

function response(status, body) {
  return { status, body: status === 204 ? null : body };
}

export class AccountsCore {
  constructor({ load, save, digest = webDigest }) {
    this.load = load;
    this.save = save;
    this.digest = digest;
    this.data = null;
    this.initializing = null;
  }

  async ready() {
    if (!this.initializing) {
      this.initializing = Promise.resolve().then(async () => {
        if (!this.data) this.data = normalizeData(await this.load());
        return this.data;
      });
    }
    return this.initializing;
  }

  // Every mutation is serialized so concurrent requests cannot clobber storage.
  async mutate(fn) {
    const previous = this.queue || Promise.resolve();
    const run = previous.then(async () => {
      const data = await this.ready();
      const result = await fn(data);
      if (result.changed) await this.save(data);
      return result.response;
    });
    this.queue = run.then(() => {}, () => {});
    return run;
  }

  async handle(method, pathname, rawBody, authHeader) {
    const methodUpper = String(method || 'GET').toUpperCase();
    const path = pathname.replace(/\/+$/, '') || '/';
    if (methodUpper === 'OPTIONS') return response(204, null);
    if (path === '/api/auth/guest' && methodUpper === 'POST') return this.guest(rawBody);
    if (path === '/api/auth/register' && methodUpper === 'POST') return this.register(rawBody, authHeader);
    if (path === '/api/auth/login' && methodUpper === 'POST') return this.login(rawBody);
    if (path === '/api/auth/me' && methodUpper === 'GET') return this.me(authHeader);
    if (path === '/api/match/report' && methodUpper === 'POST') return this.reportMatch(rawBody, authHeader);
    if (path === '/api/leaderboard' && methodUpper === 'GET') return this.leaderboard();
    return response(404, { error: 'not_found' });
  }

  guest(rawBody) {
    return this.mutate(async data => {
      const body = parseBody(rawBody) || {};
      const user = {
        id: randomHex(16),
        username: `guest_${randomHex(3)}`,
        nickname: cleanText(body.nickname) || '游客',
        avatar: cleanText(body.avatar, 32) || '🎱',
        isGuest: true,
        salt: '',
        passwordHash: '',
        points: 0,
        wins: 0,
        losses: 0,
        games: 0,
        bestBreak: 0,
        achievements: [],
        createdAt: new Date().toISOString(),
      };
      const token = randomHex(24);
      data.users[user.id] = user;
      data.tokens[token] = user.id;
      return { changed: true, response: response(200, { token, profile: publicUser(user) }) };
    });
  }

  register(rawBody, authHeader) {
    return this.mutate(async data => {
      const body = parseBody(rawBody);
      if (!body) return { changed: false, response: response(400, { error: 'invalid_json' }) };
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      const password = typeof body.password === 'string' ? body.password : '';
      if (!USERNAME_RE.test(username) || password.length < 4) {
        return { changed: false, response: response(400, { error: 'invalid_credentials' }) };
      }

      const auth = bearerToken(authHeader) ? userForToken(data, authHeader) : null;
      if (bearerToken(authHeader) && !auth) {
        return { changed: false, response: response(401, { error: 'unauthorized' }) };
      }
      if (auth && !auth.user.isGuest) {
        return { changed: false, response: response(409, { error: 'already_registered' }) };
      }

      const key = username.toLowerCase();
      if (data.byName[key]) return { changed: false, response: response(409, { error: 'username_taken' }) };

      const salt = randomHex(16);
      const passwordHash = await this.digest(password, salt);
      let user;
      let token;
      if (auth) {
        // Guest upgrade: keep the id, token, points, stats and achievements.
        user = auth.user;
        Object.assign(user, {
          username,
          nickname: cleanText(body.nickname) || user.nickname || username,
          avatar: cleanText(body.avatar, 32) || user.avatar || '🎱',
          salt,
          passwordHash,
          isGuest: false,
        });
        token = auth.token;
      } else {
        user = {
          id: randomHex(16),
          username,
          nickname: cleanText(body.nickname) || username,
          avatar: cleanText(body.avatar, 32) || '🎱',
          isGuest: false,
          salt,
          passwordHash,
          points: 0,
          wins: 0,
          losses: 0,
          games: 0,
          bestBreak: 0,
          achievements: [],
          createdAt: new Date().toISOString(),
        };
        data.users[user.id] = user;
        token = randomHex(24);
      }
      data.byName[key] = user.id;
      data.tokens[token] = user.id;
      return { changed: true, response: response(200, { token, profile: publicUser(user) }) };
    });
  }

  login(rawBody) {
    return this.mutate(async data => {
      const body = parseBody(rawBody);
      if (!body) return { changed: false, response: response(400, { error: 'invalid_json' }) };
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      const password = typeof body.password === 'string' ? body.password : '';
      const id = data.byName[username.toLowerCase()];
      const user = id ? data.users[id] : null;
      if (!user || user.isGuest || !user.passwordHash) {
        return { changed: false, response: response(401, { error: 'invalid_credentials' }) };
      }
      const candidate = await this.digest(password, user.salt);
      if (!equalHex(candidate, user.passwordHash)) {
        return { changed: false, response: response(401, { error: 'invalid_credentials' }) };
      }
      const token = randomHex(24);
      data.tokens[token] = user.id;
      return { changed: true, response: response(200, { token, profile: publicUser(user) }) };
    });
  }

  me(authHeader) {
    return this.mutate(async data => {
      const auth = userForToken(data, authHeader);
      if (!auth) return { changed: false, response: response(401, { error: 'unauthorized' }) };
      return { changed: false, response: response(200, { profile: publicUser(auth.user) }) };
    });
  }

  reportMatch(rawBody, authHeader) {
    return this.mutate(async data => {
      const auth = userForToken(data, authHeader);
      if (!auth) return { changed: false, response: response(401, { error: 'unauthorized' }) };
      const body = parseBody(rawBody);
      if (!body) return { changed: false, response: response(400, { error: 'invalid_json' }) };
      const result = normalizeResult(body);
      if (!result) return { changed: false, response: response(400, { error: 'invalid_result' }) };

      const user = auth.user;
      const awarded = computeMatchAward(body);
      const explicit = Number(body.points ?? body.pointsDelta ?? body.delta);
      const delta = Number.isFinite(explicit)
        ? Math.min(MAX_POINTS_PER_REPORT, Math.max(0, Math.floor(explicit)))
        : awarded;
      user.points = Math.max(0, user.points + delta);
      user.games += 1;
      if (result === 'win') user.wins += 1;
      if (result === 'loss') user.losses += 1;
      const maxBreak = positiveInt(body.maxBreak);
      if (maxBreak > user.bestBreak) user.bestBreak = maxBreak;
      const fields = Array.isArray(body.achievements) ? body.achievements.filter(id => typeof id === 'string') : [];
      if (fields.length) {
        const unlocked = new Set(user.achievements);
        for (const id of fields) unlocked.add(id);
        user.achievements = [...unlocked];
      }
      return {
        changed: true,
        response: response(200, { awarded: delta, profile: publicUser(user) }),
      };
    });
  }

  leaderboard() {
    return this.mutate(async data => {
      const leaderboard = Object.values(data.users)
        .filter(user => user && !user.isGuest)
        .sort((a, b) => b.points - a.points || b.wins - a.wins ||
          String(a.createdAt).localeCompare(String(b.createdAt)) ||
          String(a.username).localeCompare(String(b.username)))
        .slice(0, 20)
        .map((user, index) => {
          const tier = tierForPoints(user.points);
          return {
            rank: index + 1,
            username: user.username,
            nickname: user.nickname || user.username,
            avatar: user.avatar || '🎱',
            points: user.points,
            tier: tier.label,
            tierId: tier.id,
            wins: user.wins,
            games: user.games,
            bestBreak: user.bestBreak,
          };
        });
      return { changed: false, response: response(200, { leaderboard }) };
    });
  }
}

export function jsonResponse(body, status = 200) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

// Cloudflare Durable Object: a single instance owns every account.
export class Accounts {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.core = new AccountsCore({
      load: () => this.state.storage.get('data'),
      save: data => this.state.storage.put('data', data),
    });
  }

  async fetch(request) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
    return this.state.blockConcurrencyWhile(async () => {
      const url = new URL(request.url);
      const rawBody = request.method === 'POST' ? await request.text() : '';
      const result = await this.core.handle(request.method, url.pathname, rawBody, request.headers.get('Authorization'));
      return jsonResponse(result.body, result.status);
    });
  }
}
