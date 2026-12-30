import * as THREE from 'three';
import * as config from './config.js';
import { createBilliardScene } from './table.js';
import { createPhysicsWorld } from './physics.js';
import * as ruleApi from './rules.js';
import { createControls, editingField } from './controls.js';
import { createProfileManager } from './profile.js';
import { createAudioEngine } from './audio.js';
import { createLobbyUI } from './lobby_ui.js';
import { createDanmakuOverlay } from './danmaku.js';
import { createNetClient, apiLobby, apiPublicConfig, apiGlobalChat, apiSendGlobalChat, safeUuid } from './net.js';

const $ = id => document.getElementById(id);
const {
  ACHIEVEMENTS, AVATAR_OPTIONS, QUICK_CHAT_PHRASES, RANK_TIERS, getRankTier,
  BALL_COLORS, GAME_MODES, CAMERA_MODES, GAME_VARIANTS, AI_DIFFICULTY_PROFILES,
  CUES, getCueById, isStripe, SNOOKER_BALL_INFO, getVariantSpec,
  CHALLENGE_PRESETS, encodeChallenge, decodeChallenge, BOTTLE_CHALLENGES = [], PARTY_CARDS = []
} = config;
const { createRulesEngine, computeAIShot, computeSpectatorAssistShot } = ruleApi;
const cameraNames = { fpv: '第一人称', aim: '瞄准视角', top: '俯视全局', free: '自由环绕' };

function show(el, visible) {
  if (!visible && el.contains(document.activeElement)) document.activeElement.blur();
  el.hidden = !visible;
  el.classList.toggle('hidden', !visible);
  el.setAttribute('aria-hidden', String(!visible));
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function tierBadge({ tier, points }) {
  const rank = RANK_TIERS.find(t => t.id === tier?.id || t.id === tier || t.label === tier) ?? getRankTier(points);
  const badge = element('span', rank.label, 'tier-badge');
  badge.style.setProperty('--tier', rank.color);
  return badge;
}

function renderProgress(container, profile) {
  const { nextTier, points, progressPct } = profile;
  const label = element('div', null, 'rank-label');
  label.append(tierBadge(profile), element('strong', points + ' 分'),
    element('small', nextTier ? '距' + nextTier.label + '还差 ' + (nextTier.minPoints - points) + ' 分' : '已达最高段位'));
  const progress = element('progress');
  progress.max = 100;
  progress.value = progressPct;
  progress.setAttribute('aria-label', '段位进度');
  container.replaceChildren(label, progress);
}

function renderStats(container, values) {
  container.replaceChildren(...Object.entries(values).map(([label, value]) => {
    const cell = element('div');
    cell.append(element('strong', value), element('small', label));
    return cell;
  }));
}

const winRate = p => (p.games ? Math.round(100 * p.wins / p.games) : 0) + '%';

function setupAccounts(profiles, beforeOpen) {
  const account = $('account-modal'), leaderboard = $('leaderboard-modal');
  const form = $('account-form'), status = $('account-status'), tabs = [...$('account-tabs').children];
  const password = $('account-password'), nickname = $('account-nickname'), username = $('account-username');
  let tab, avatar, leaderboardRequest = 0;

  function renderProfile(p) {
    const name = element('strong', p.nickname);
    $('btn-account').replaceChildren(element('span', p.avatar), name, tierBadge(p), element('b', p.points + '分'));
    $('btn-account').title = p.nickname + ' · 账号与成就';
    $('online-name').placeholder = p.nickname;
    if (account.hidden) return;
    $('account-title').textContent = p.avatar + ' ' + p.nickname;
    renderProgress($('account-rank'), p);
    renderStats($('career-stats'), { 总场次: p.games, 胜场: p.wins, 负场: p.losses, 胜率: winRate(p), 最高单杆: p.bestBreak });
    $('achievement-count').textContent = '成就墙 · ' + p.achievements.length + ' / ' + ACHIEVEMENTS.length;
    $('achievement-grid').replaceChildren(...ACHIEVEMENTS.map(a => {
      const unlocked = p.achievements.includes(a.id);
      const item = element('article', null, 'achievement ' + (unlocked ? 'unlocked' : 'locked'));
      item.dataset.id = a.id;
      item.append(element('strong', a.icon + ' ' + a.title), element('small', a.desc),
        element('b', (unlocked ? '已解锁' : '未解锁') + ' · +' + a.points + '分'));
      return item;
    }));
  }

  function selectTab(value) {
    const p = profiles.getProfile();
    tab = tabs.some(btn => btn.dataset.tab === value) ? value : 'stats';
    if (tab === 'guest' && !p.isGuest) tab = 'stats';
    for (const btn of tabs) {
      btn.hidden = btn.dataset.tab === 'guest' && !p.isGuest;
      btn.setAttribute('aria-pressed', String(btn.dataset.tab === tab));
    }
    status.textContent = '';
    show($('account-stats'), tab === 'stats');
    show(form, tab !== 'stats');
    const credentials = tab === 'login' || tab === 'register';
    const customize = tab === 'guest' || tab === 'register';
    for (const field of [username, password, nickname]) {
      field.disabled = field === nickname ? !customize : !credentials;
      show(field.parentElement, !field.disabled);
    }
    username.value = password.value = '';
    password.autocomplete = tab === 'register' ? 'new-password' : 'current-password';
    nickname.value = p.isGuest && p.nickname !== '游客' ? p.nickname : '';
    nickname.required = tab === 'guest';
    avatar = p.avatar;
    show($('avatar-options'), customize);
    for (const btn of $('avatar-options').children) btn.setAttribute('aria-pressed', String(btn.textContent === avatar));
    show($('logout-note'), tab === 'logout');
    $('logout-note').textContent = p.isGuest ? '登出后将清除当前游客进度。注册账号可以保留战绩。' : '确认登出当前账号？';
    $('account-submit').textContent = { login: '登录', register: '注册', guest: '保存昵称与头像', logout: '确认登出' }[tab] ?? '';
  }

  for (const icon of AVATAR_OPTIONS) {
    const btn = element('button', icon);
    btn.type = 'button';
    btn.onclick = () => {
      avatar = icon;
      for (const item of $('avatar-options').children) item.setAttribute('aria-pressed', String(item === btn));
    };
    $('avatar-options').append(btn);
  }
  for (const btn of tabs) btn.onclick = () => selectTab(btn.dataset.tab);
  form.onsubmit = async e => {
    e.preventDefault();
    if ($('account-submit').disabled || tab === 'stats') return;
    const action = tab, previous = profiles.getProfile();
    const data = { username: username.value, password: password.value, nickname: nickname.value.trim(), avatar };
    if (action === 'guest' && !data.nickname) {
      status.textContent = '请输入昵称';
      return;
    }
    $('account-submit').disabled = true;
    status.textContent = '处理中…';
    try {
      if (action === 'logout') profiles.logout();
      else if (action === 'guest') await profiles.updateGuest(data);
      else if (action === 'register') await profiles.register(data);
      else await profiles.login(data);
      if (profiles.getProfile().id !== previous.id || action === 'guest') $('online-name').value = '';
      if (account.hidden || action !== tab) return;
      selectTab('stats');
      status.textContent = { logout: '已登出', guest: '游客资料已保存', login: '已登录', register: '注册成功' }[action];
    } catch (error) {
      if (account.hidden || action !== tab) return;
      status.textContent = ({ username_taken: '用户名已被使用', invalid_credentials: '用户名或密码有误' })[error.message] ??
        '暂时无法连接账号服务，请稍后重试';
    } finally {
      $('account-submit').disabled = false;
    }
  };

  function closeAccountModal() {
    password.value = '';
    show(account, false);
  }
  function closeLeaderboard() {
    leaderboardRequest++;
    show(leaderboard, false);
  }
  function openAccountModal(value = 'stats') {
    beforeOpen();
    closeLeaderboard();
    show(account, true);
    renderProfile(profiles.getProfile());
    selectTab(value);
    $('btn-account-close').focus();
  }
  async function openLeaderboard() {
    beforeOpen();
    closeAccountModal();
    const request = ++leaderboardRequest;
    const rows = $('leaderboard-rows'), note = $('leaderboard-status');
    rows.replaceChildren();
    note.textContent = '正在加载…';
    show(leaderboard, true);
    $('btn-leaderboard-close').focus();
    const result = await profiles.fetchLeaderboard();
    if (request !== leaderboardRequest) return;
    note.textContent = result.offline ? '离线模式 · 仅展示本机战绩' : result.leaderboard.length ? '' : '暂无排名';
    for (const player of result.leaderboard.slice(0, 20)) {
      const tr = element('tr'), tier = element('td');
      tier.append(tierBadge(player));
      tr.append(element('td', ['🥇', '🥈', '🥉'][player.rank - 1] ?? player.rank),
        element('td', (player.avatar || '🎱') + ' ' + (player.nickname || player.username)), tier,
        element('td', player.points), element('td', winRate(player)), element('td', player.bestBreak));
      rows.append(tr);
    }
  }

  $('btn-account').onclick = () => openAccountModal();
  $('btn-leaderboard').onclick = openLeaderboard;
  $('btn-account-close').onclick = closeAccountModal;
  $('btn-leaderboard-close').onclick = closeLeaderboard;
  account.onclick = e => { if (e.target === account) closeAccountModal(); };
  leaderboard.onclick = e => { if (e.target === leaderboard) closeLeaderboard(); };
  profiles.onChange(renderProfile);
  profiles.init();
  renderProfile(profiles.getProfile());
  return { openAccountModal, closeAccountModal, openLeaderboard, closeLeaderboard };
}

function setupFullscreen(announce, refreshViewport) {
  const root = document.documentElement, button = $('btn-fullscreen');
  const nativeActive = () => !!(document.fullscreenElement || document.webkitFullscreenElement || document.webkitIsFullScreen);
  let pending = false, fallbackTimer;
  function sync() {
    if (nativeActive()) {
      clearTimeout(fallbackTimer);
      root.classList.remove('pseudo-fullscreen');
    }
    const active = nativeActive() || root.classList.contains('pseudo-fullscreen');
    button.setAttribute('aria-pressed', String(active));
    button.setAttribute('aria-label', active ? '退出全屏' : '全屏');
    button.title = button.getAttribute('aria-label') + ' (F)';
    button.querySelector('use').setAttribute('href', active ? '#restore' : '#expand');
    requestAnimationFrame(refreshViewport);
    return active;
  }
  function fallback() {
    if (!nativeActive()) {
      root.classList.add('pseudo-fullscreen');
      announce('浏览器限制全屏，已切换到沉浸模式');
    }
    return sync();
  }
  async function toggleFullscreen() {
    if (pending) return;
    clearTimeout(fallbackTimer);
    if (root.classList.contains('pseudo-fullscreen')) {
      root.classList.remove('pseudo-fullscreen');
      return sync();
    }
    const exiting = nativeActive();
    pending = true;
    try {
      if (exiting) await (document.exitFullscreen ?? document.webkitExitFullscreen).call(document);
      else {
        const request = root.requestFullscreen ?? root.webkitRequestFullscreen;
        if (!request || document.fullscreenEnabled === false || document.webkitFullscreenEnabled === false) return fallback();
        await request.call(root);
        // Older WebKit returns void and may silently ignore the request.
        if (!nativeActive()) fallbackTimer = setTimeout(fallback, 600);
      }
    } catch {
      if (!exiting) return fallback();
      announce('请使用浏览器的退出全屏按钮');
    } finally {
      pending = false;
    }
    return sync();
  }
  button.onclick = toggleFullscreen;
  for (const name of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(name, sync);
  return toggleFullscreen;
}

function setupGyro(controls, announce) {
  const button = $('btn-gyro');
  let timer;
  function setGyroEnabled(enabled) {
    clearTimeout(timer);
    return controls.setGyroEnabled(enabled);
  }
  button.onclick = async () => {
    if (controls.getAimState().gyroEnabled) return setGyroEnabled(false);
    const orientation = window.DeviceOrientationEvent;
    if (!orientation) return announce('此设备不支持陀螺仪，请使用拖动瞄准');
    button.disabled = true;
    try {
      if (typeof orientation.requestPermission === 'function' && await orientation.requestPermission() !== 'granted') {
        return announce('未获运动权限，仍可拖动瞄准');
      }
      setGyroEnabled(true);
      announce('陀螺仪已开启 · 握稳手机，轻轻转动瞄准');
      timer = setTimeout(() => {
        if (!controls.hasGyroSample()) {
          setGyroEnabled(false);
          announce('未检测到方向数据，请检查运动权限或使用拖动瞄准');
        }
      }, 3500);
    } catch {
      setGyroEnabled(false);
      announce('无法使用陀螺仪，请检查运动权限与安全连接');
    } finally {
      button.disabled = false;
    }
  };
  $('btn-gyro-recenter').onclick = () => {
    controls.recenterGyro();
    announce('已按当前姿势校准');
  };
  return { setGyroEnabled, recenterGyro: controls.recenterGyro, injectGyroSample: controls.injectGyroSample };
}

function setupChat({ transmitRoom, transmitGlobal, getSendDanmaku, getDanmakuColor, announce }) {
  const panel = $('chat-panel'), button = $('btn-chat'), input = $('chat-input');
  const badge = $('chat-unread'), toast = $('chat-toast'), feed = $('chat-feed');
  const titleEl = $('chat-panel-title');
  const tabGlobal = $('tab-chat-global'), tabRoom = $('tab-chat-room');
  let roomHistory = [], globalHistory = [], renderedChannel = null, renderedIds = [];
  let activeChannel = 'global', roomAvailable = false;
  let unread = 0, toastTimer, lastSent = -Infinity;

  function clearUnread() {
    unread = 0;
    clearTimeout(toastTimer);
    show(badge, false);
    show(toast, false);
  }
  function sizeChat() {
    if (panel.hidden || !window.visualViewport) return;
    const { height, offsetTop } = window.visualViewport;
    panel.style.top = (offsetTop + height / 2) + 'px';
    panel.style.maxHeight = Math.max(0, height - 12) + 'px';
  }
  window.visualViewport?.addEventListener('resize', sizeChat);
  window.visualViewport?.addEventListener('scroll', sizeChat);

  function renderRow(message) {
    const row = element('div', null, 'chat-message');
    const name = message.nickname || message.name || '游客';
    row.append(element('strong', (message.avatar || '🎱') + ' ' + name));
    if (message.role === 'spectator') {
      row.append(element('span', '观战', 'spectator-badge'));
    }
    if (message.tier || Number.isFinite(message.points)) {
      row.append(tierBadge(message));
    }
    row.append(element('span', message.text, 'chat-text'));
    return row;
  }

  function renderActiveFeed() {
    const list = activeChannel === 'room' ? roomHistory : globalHistory;
    const atBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 24;
    const sameChannel = renderedChannel === activeChannel;
    const start = sameChannel && list.length ? renderedIds.indexOf(list[0].id) : -1;
    if (!sameChannel || start < 0) {
      feed.replaceChildren();
      renderedIds = [];
      renderedChannel = activeChannel;
    } else {
      for (let i = 0; i < start; i++) feed.firstElementChild?.remove();
      renderedIds = renderedIds.slice(start);
    }
    for (const message of list.slice(renderedIds.length)) {
      feed.append(renderRow(message));
      renderedIds.push(message.id);
    }
    if (atBottom) feed.scrollTop = feed.scrollHeight;
  }

  function syncTabs() {
    if (tabGlobal) tabGlobal.setAttribute('aria-selected', String(activeChannel === 'global'));
    if (tabRoom) {
      tabRoom.disabled = !roomAvailable;
      tabRoom.setAttribute('aria-selected', String(activeChannel === 'room'));
    }
    if (titleEl) titleEl.textContent = activeChannel === 'room' ? '房间聊天' : '全服公屏';
  }

  function setChannel(channel) {
    const next = channel === 'room' && roomAvailable ? 'room' : 'global';
    if (next === activeChannel) {
      syncTabs();
      return;
    }
    activeChannel = next;
    syncTabs();
    renderActiveFeed();
    feed.scrollTop = feed.scrollHeight;
  }

  function setRoomAvailable(available) {
    const wasAvailable = roomAvailable;
    roomAvailable = Boolean(available);
    if (roomAvailable && !wasAvailable) {
      activeChannel = 'room';
    } else if (!roomAvailable) {
      roomHistory = [];
      activeChannel = 'global';
    }
    syncTabs();
    renderActiveFeed();
  }

  function openChat() {
    clearUnread();
    show(panel, true);
    syncTabs();
    renderActiveFeed();
    sizeChat();
    button.setAttribute('aria-expanded', 'true');
    feed.scrollTop = feed.scrollHeight;
    input.focus({ preventScroll: true });
  }
  function closeChat() {
    show(panel, false);
    button.setAttribute('aria-expanded', 'false');
  }
  function notifyUnread(senderName, text) {
    if (!panel.hidden) return;
    badge.textContent = ++unread;
    show(badge, true);
    toast.textContent = senderName + '：' + text;
    show(toast, true);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => show(toast, false), 3400);
  }
  function onChatHistory(messages) {
    roomHistory = (messages || []).slice(-30);
    if (activeChannel === 'room') renderActiveFeed();
  }
  function onChat(message, clientId) {
    if (!message) return;
    if (!roomHistory.some(m => m.id === message.id)) {
      roomHistory = [...roomHistory, message].slice(-30);
      if (activeChannel === 'room') renderActiveFeed();
    }
    if (message.senderId !== clientId) {
      notifyUnread(message.nickname || message.name || '游客', message.text);
    }
  }
  function appendGlobalMessage(message, { notify = false } = {}) {
    if (!message || globalHistory.some(m => m.id === message.id)) return false;
    globalHistory = [...globalHistory, message].slice(-50);
    if (activeChannel === 'global') renderActiveFeed();
    if (notify) notifyUnread(message.name || message.nickname || '游客', message.text);
    return true;
  }
  function sendChat(text, phraseId) {
    const value = String(text ?? '').replace(/[<>\x00-\x1f\x7f]/g, '').trim().slice(0, 160);
    if (!value) return false;
    const now = performance.now();
    if (now - lastSent < 400) {
      announce('发送太快，请稍等一下');
      return false;
    }
    const opts = { danmaku: Boolean(getSendDanmaku?.() ?? true), color: getDanmakuColor?.() || '#ffffff' };
    if (activeChannel === 'room') {
      if (!transmitRoom(value, phraseId, opts)) {
        announce('请先加入联机房间');
        return false;
      }
      lastSent = now;
      return true;
    }
    lastSent = now;
    transmitGlobal(value, opts);
    return true;
  }
  for (const phrase of QUICK_CHAT_PHRASES) {
    const chip = element('button', phrase.text);
    chip.type = 'button';
    chip.onclick = () => sendChat(phrase.text, phrase.id);
    $('chat-phrases').append(chip);
  }
  if (tabGlobal) tabGlobal.onclick = () => setChannel('global');
  if (tabRoom) tabRoom.onclick = () => setChannel('room');
  $('chat-form').onsubmit = e => {
    e.preventDefault();
    if (sendChat(input.value)) input.value = '';
    input.focus({ preventScroll: true });
  };
  button.onclick = () => panel.hidden ? openChat() : closeChat();
  toast.onclick = openChat;
  $('btn-chat-close').onclick = closeChat;
  function resetChat() {
    closeChat();
    clearUnread();
    input.value = '';
    lastSent = -Infinity;
    roomHistory = [];
    setRoomAvailable(false);
  }
  syncTabs();
  return {
    onChatHistory, onChat, appendGlobalMessage, setRoomAvailable, setChannel,
    resetChat, openChat, closeChat, sendChat,
    getActiveChannel: () => activeChannel,
    getChatMessages: () => structuredClone(activeChannel === 'room' ? roomHistory : globalHistory),
    getGlobalMessages: () => structuredClone(globalHistory),
  };
}

function ballDot(id) {
  const dot = document.createElement('span');
  const color = BALL_COLORS[id];
  dot.className = 'ball-dot ' + (isStripe(id) ? 'stripe' : id === 8 ? 'eight' : 'solid');
  dot.dataset.ballId = id;
  dot.textContent = id;
  dot.title = id + ' 号球';
  dot.style.setProperty('--ball', color);
  return dot;
}

const sampleRate = 60;
const { lerp, smoothstep, clamp } = THREE.MathUtils;

function classifyHighlight(telemetry, rulesBefore, rulesAfter, pocketEvents) {
  const pots = pocketEvents.filter(e => e.ballId !== 0);
  if (!pots.length) return null;
  const highlight = (label, event) => ({ label, event });
  const last = pots.at(-1);
  if (rulesBefore.variant === GAME_VARIANTS.EIGHT_BALL) {
    const eight = pots.find(e => e.ballId === 8);
    if (eight) return highlight(rulesAfter.winner === rulesBefore.currentPlayer ? '黑八绝杀' : '黑八进袋', eight);
  } else {
    if (rulesAfter.gameOver && !rulesAfter.foulMessage) return highlight('黑球制胜', last);
    const color = pots.find(e => [19, 20, 21].includes(e.ballId));
    if (color) return highlight('高分彩球', color);
  }
  if (pots.length >= 2) return highlight(pots.length === 2 ? '一杆双响' : '连进多球', last);
  const info = telemetry.pocketedDetails.find(p => p.ballId === last.ballId);
  if (info?.bankHit || info?.comboHit) return highlight('翻袋/传球神技', last);
  if (info?.cutAngleDeg >= 48) return highlight('薄切神球', last);
  if (info?.travelDist >= 1.15 || telemetry.firstContactDistance >= 1.15) return highlight('远台长进', last);
  return null;
}

// Only the current shot is retained. Replay interpolates into a separate pool,
// leaving the live physics world (including any respotted colors) untouched.
function snapshot(t, states) {
  const balls = states.map(({ id, x, y, z, qx, qy, qz, qw, pocketed }) =>
    ({ id, x, y, z, qx, qy, qz, qw, pocketed }));
  return { t, balls };
}

function interpolate(frames, t, output) {
  const i = Math.min(Math.floor(t * sampleRate), frames.length - 2);
  const a = frames[i], b = frames[i + 1];
  const k = clamp((t - a.t) / (b.t - a.t), 0, 1);
  const q = new THREE.Quaternion(), end = new THREE.Quaternion();
  for (let j = 0; j < output.length; j++) {
    const from = a.balls[j], to = b.balls[j], ball = output[j];
    ball.x = lerp(from.x, to.x, k);
    ball.y = lerp(from.y, to.y, k);
    ball.z = lerp(from.z, to.z, k);
    ball.pocketed = k < 1 ? from.pocketed : to.pocketed;
    q.set(from.qx, from.qy, from.qz, from.qw);
    q.slerp(end.set(to.qx, to.qy, to.qz, to.qw), k);
    ball.qx = q.x; ball.qy = q.y; ball.qz = q.z; ball.qw = q.w;
  }
}

function frameReplay(camera, replay, dt) {
  const { event, balls, t, direction, tracking, spec } = replay;
  if (!replay.closeUp) {
    // Orient the long rail along the longest screen dimension.
    const portrait = camera.aspect < 1;
    const w = spec.halfW + 0.17, h = spec.halfH + 0.17;
    const dist = Math.max((portrait ? h : w) / camera.aspect, (portrait ? w : h) / 0.71);
    camera.position.set(portrait ? -0.001 : 0, dist / Math.tan(camera.fov * Math.PI / 360), portrait ? 0 : 0.001);
    camera.lookAt(0, 0, 0);
    return;
  }
  const pocket = spec.pockets[event.pocketId];
  const ball = balls.find(b => b.id === event.ballId);
  const drop = smoothstep(t - event.t, -0.075, 0.16);
  const x = lerp(ball.x, pocket.x, drop), z = lerp(ball.z, pocket.z, drop);
  const push = smoothstep(t - event.t, -1.6, 0.14);
  const finish = smoothstep(t - event.t, 0, 0.7);
  const back = lerp(0.51, 0.275, push) - 0.04 * finish;
  const side = lerp(0.16, 0.075, push) - 0.05 * finish;
  const { x: dx, y: dz } = direction;
  // Ease the camera through banks without delaying the point of interest.
  if (!tracking) replay.tracking = new THREE.Vector2(x, z);
  else {
    tracking.x = THREE.MathUtils.damp(tracking.x, x, 18, dt);
    tracking.y = THREE.MathUtils.damp(tracking.y, z, 18, dt);
  }
  camera.position.set(replay.tracking.x - back * dx - side * dz, lerp(0.21, 0.128, push),
    replay.tracking.y - back * dz + side * dx);
  const lead = (1 - drop) * 0.05;
  camera.lookAt(x + dx * lead, lerp(0.028, 0, drop), z + dz * lead);
}

window.__game = { ready: false };

async function init() {
  const canvas = $('webgl-canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.015, 80);
  camera.position.set(-2, 2, 0);

  function resize() {
    const width = canvas.clientWidth || innerWidth, height = canvas.clientHeight || innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  resize();
  window.addEventListener('resize', resize);
  const sceneApi = createBilliardScene(scene, renderer);
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const physics = await createPhysicsWorld();
  const rules = createRulesEngine(GAME_MODES.AI);
  const audio = createAudioEngine();
  const help = $('help-modal'), gameover = $('scorecard-modal'), toast = $('toast-banner');
  show(help, false);
  show(gameover, false);
  show(toast, false);
  const controls = createControls({ canvas, camera, physics, rules, sceneApi, audio, onShoot,
    onChalkComplete: () => setChalkLevel(1) });
  const cuePanel = $('cue-panel'), replayOverlay = $('replay-overlay');
  const challengePanel = $('challenge-modal'), distractions = $('distractions-enabled');
  const getTableSpec = () => physics.getTableSpec?.() ?? getVariantSpec(physics.getVariant());
  const coatings = { 1: 1, 2: 1 };
  let challenge = null, spotlight = false, hype = 0, streak = 0;
  let jawRattle = false, miscue = false, lastEvent = null;
  let inFlight = false, ai = null, toastTimer, hudKey, replay = null;
  let lastShotFrames = [], pocketEvents = [], shotTime = 0, rulesBefore, highlight;
  let breakAttack = null;
  const onlineModal = $('online-modal'), assistPrompt = $('assist-prompt'), cardBanner = $('party-card-banner');
  let offer = null, assist = null, assistDue = false, celebration = null, pendingCelebration = null;
  let shake = null, crazySway = null, cardTimer, pendingCard = false;
  let localCrazyUsed = false, aiCrazyPenaltyShots = 0;
  let net = null, room = null, onlineShot = null, matchTimer, connecting = false;
  let historyRows = [], previousMode, previousVariant, previousPartyMode, syncUntil = 0;
  const computerTurn = s => room ? !!room.players?.['player' + s.currentPlayer]?.isAI :
    s.mode === GAME_MODES.AI && s.currentPlayer === 2;
  const playerName = (s, n) => {
    const player = room?.players?.['player' + n];
    if (player?.isAI || (n === 2 && s.mode === GAME_MODES.AI)) return '电脑';
    return player?.name?.slice(0, 6) || '玩家 ' + n;
  };
  const roomReady = () => !!room?.aiBackfill || !!(room?.players?.player1 && room.players.player2);
  const ownsTurn = s => !room || (roomReady() && room.role !== 'spectator' && room.activeTurn === s.currentPlayer - 1 &&
    (room.role === 'player' + s.currentPlayer || computerTurn(s)));
  const panelsClosed = () => help.hidden && cuePanel.hidden && challengePanel.hidden && onlineModal.hidden &&
    $('lobby-modal').hidden && $('account-modal').hidden && $('leaderboard-modal').hidden && gameover.hidden;
  const inputBlocked = s => !!(assist || celebration || pendingCelebration || onlineShot || !ownsTurn(s) || computerTurn(s));
  const header = document.querySelector('.hud-top');
  const dock = document.querySelector('.play-panel');
  function frameTable() {
    const height = canvas.clientHeight;
    if (!height || !canvas.clientWidth || replay) return;
    // Reserve the toast lane even when empty so announcements never move the camera.
    const top = header.getBoundingClientRect().bottom + 32;
    const bottom = height - dock.getBoundingClientRect().top;
    controls.setViewport(canvas.clientWidth, height, top + 6, bottom + 18);
  }
  const hudObserver = new ResizeObserver(frameTable);
  for (const element of [canvas, header, dock]) hudObserver.observe(element);

  function announce(message, foul = false) {
    clearTimeout(toastTimer);
    toast.textContent = message || '';
    toast.classList.toggle('foul', foul);
    show(toast, !!message);
    if (message) toastTimer = setTimeout(() => show(toast, false), 2600);
  }

  const profiles = createProfileManager();
  const accounts = setupAccounts(profiles, dismissAssist);
  const gyro = setupGyro(controls, announce);
  const toggleFullscreen = setupFullscreen(announce, () => { resize(); frameTable(); });
  const danmaku = createDanmakuOverlay($('danmaku-layer'));
  let selectedDanmakuColor = '#ffffff';
  let lastLocalDanmakuEvent = { text: '', at: 0 };
  const globalClientId = safeUuid();
  const seenGlobalIds = new Set();
  const ownGlobalIds = new Set();
  let lastGlobalTs = 0;
  let globalHydrated = false;
  let globalPollPending = false;

  const danmakuToggleBtn = $('btn-danmaku-toggle');
  const sendDanmakuCheckbox = $('chat-send-danmaku');
  const crazyDanmakuBtn = $('btn-crazy-danmaku');

  function syncDanmakuToggle() {
    if (!danmakuToggleBtn) return;
    const on = danmaku.isEnabled();
    danmakuToggleBtn.textContent = on ? '弹幕 开' : '弹幕 关';
    danmakuToggleBtn.setAttribute('aria-pressed', String(on));
  }
  syncDanmakuToggle();
  if (danmakuToggleBtn) {
    danmakuToggleBtn.onclick = () => {
      danmaku.toggle();
      syncDanmakuToggle();
    };
  }
  const danmakuColorBar = $('danmaku-colors');
  if (danmakuColorBar) {
    const colorDots = [...danmakuColorBar.querySelectorAll('.danmaku-color-dot')];
    for (const dot of colorDots) {
      dot.onclick = () => {
        selectedDanmakuColor = dot.dataset.color || '#ffffff';
        for (const item of colorDots) item.setAttribute('aria-pressed', String(item === dot));
      };
    }
  }
  function emitCelebrationDanmaku(text, style = 'gold') {
    if (!text) return;
    lastLocalDanmakuEvent = { text, at: performance.now() };
    danmaku.emitEvent(text, style);
    if (room && net) net.sendDanmakuEvent(text, style);
  }
  function receiveDanmakuEvent(msg) {
    const text = msg?.text;
    if (!text) return;
    if (text === lastLocalDanmakuEvent.text && performance.now() - lastLocalDanmakuEvent.at < 1800) return;
    danmaku.emitEvent(text, msg.style || 'gold');
  }

  function updateCrazyButton() {
    if (!crazyDanmakuBtn) return;
    if (room) {
      const isSpectator = room.role === 'spectator';
      show(crazyDanmakuBtn, !isSpectator);
      if (isSpectator) {
        crazyDanmakuBtn.disabled = true;
        return;
      }
      const used = Boolean(room.crazyUsed?.[room.role]);
      crazyDanmakuBtn.disabled = used;
      crazyDanmakuBtn.textContent = used ? '🔥 疯狂弹幕 (0/1 已用)' : '🔥 疯狂弹幕 (1/1)';
      return;
    }
    show(crazyDanmakuBtn, true);
    crazyDanmakuBtn.disabled = localCrazyUsed;
    crazyDanmakuBtn.textContent = localCrazyUsed ? '🔥 疯狂弹幕 (0/1 已用)' : '🔥 疯狂弹幕 (1/1)';
  }

  function applyAICrazyPenaltyToPlan(plan) {
    if (!plan || !Number.isFinite(plan.angleRad)) return;
    const dir = Math.random() < 0.5 ? -1 : 1;
    plan.angleRad += dir * (0.045 + Math.random() * 0.035);
  }

  function triggerCrazyDanmaku() {
    if (room) {
      if (room.role === 'spectator') return false;
      if (room.crazyUsed?.[room.role]) {
        announce('本局疯狂弹幕已使用', true);
        return false;
      }
      net?.sendCrazyDanmaku?.();
      return true;
    }
    if (localCrazyUsed) {
      announce('本局疯狂弹幕已使用', true);
      return false;
    }
    localCrazyUsed = true;
    updateCrazyButton();
    const me = profiles.getProfile();
    danmaku.triggerCrazyDanmakuStorm({ isTarget: false, fromName: me.nickname });
    if (rules.getState().mode === GAME_MODES.AI) {
      if (ai && !ai.penalized) {
        applyAICrazyPenaltyToPlan(ai.plan);
        ai.penalized = true;
      } else {
        aiCrazyPenaltyShots = 1;
      }
      announce('AI 被你的疯狂弹幕晃神了！');
    } else {
      announce('已释放疯狂弹幕！');
    }
    return true;
  }
  if (crazyDanmakuBtn) crazyDanmakuBtn.onclick = triggerCrazyDanmaku;

  function spawnGlobalMessageDanmaku(message) {
    if (!message || message.danmaku === false || !danmaku.isEnabled()) return;
    danmaku.emit(message.text, {
      color: message.color,
      author: message.name,
      tier: message.tier,
      role: message.role,
    });
  }

  const chat = setupChat({
    transmitRoom: (text, phraseId, opts) => {
      if (!room || !net) return false;
      net.sendChat(text, phraseId, opts);
      return true;
    },
    transmitGlobal: (text, opts) => {
      const profile = profiles.getProfile();
      const payload = {
        clientId: globalClientId,
        name: profile.nickname || '游客',
        tier: profile.tier?.label || '',
        avatar: profile.avatar || '🎱',
        role: room?.role === 'spectator' ? 'spectator' : 'player',
        text,
        color: opts.color,
        danmaku: opts.danmaku,
      };
      apiSendGlobalChat(payload, profile.token).then(res => {
        const message = res?.message;
        if (!message) return;
        seenGlobalIds.add(message.id);
        ownGlobalIds.add(message.id);
        if (message.ts > lastGlobalTs) lastGlobalTs = message.ts;
        chat.appendGlobalMessage(message, { notify: false });
        spawnGlobalMessageDanmaku(message);
      }).catch(err => {
        if (err?.status === 429) announce('发送太快，请稍等一下');
        else announce('公屏发送失败，请稍后重试');
      });
    },
    getSendDanmaku: () => sendDanmakuCheckbox?.checked ?? true,
    getDanmakuColor: () => selectedDanmakuColor,
    announce,
  });

  async function pollGlobalChat() {
    if (document.hidden || globalPollPending) return;
    globalPollPending = true;
    try {
      const data = await apiGlobalChat(globalHydrated && lastGlobalTs > 0 ? lastGlobalTs : undefined);
      const list = Array.isArray(data?.messages) ? data.messages : [];
      const silent = !globalHydrated;
      globalHydrated = true;
      for (const message of list) {
        if (!message?.id) continue;
        if (message.ts > lastGlobalTs) lastGlobalTs = message.ts;
        if (seenGlobalIds.has(message.id)) continue;
        seenGlobalIds.add(message.id);
        if (seenGlobalIds.size > 200) {
          const first = seenGlobalIds.values().next().value;
          if (first) seenGlobalIds.delete(first);
        }
        const fromOther = !ownGlobalIds.has(message.id);
        chat.appendGlobalMessage(message, { notify: !silent && fromOther });
        if (!silent && fromOther) spawnGlobalMessageDanmaku(message);
      }
    } catch {
      // Transient offline / local server absence must stay quiet.
    } finally {
      globalPollPending = false;
    }
  }
  pollGlobalChat();
  setInterval(pollGlobalChat, 3000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) pollGlobalChat();
  });

  function getChalkLevel() {
    return coatings[rules.getState().currentPlayer];
  }

  function setChalkLevel(value) {
    if (!Number.isFinite(value)) return false;
    coatings[rules.getState().currentPlayer] = clamp(value, 0, 1);
    updateChalk();
    return true;
  }

  function updateChalk() {
    const level = getChalkLevel();
    $('chalk-gauge').value = 100 * level;
    $('chalk-label').textContent = controls.getAimState().chalking ? '上粉中' : Math.round(100 * level) + '%';
    $('btn-chalk').classList.toggle('low', level < 0.25);
  }

  function updateBio() {
    const { bpm, breathPhase, holdingBreath, hypoxia01 } = controls.getBioState();
    const label = hypoxia01 > 0 ? '缺氧抖动' : holdingBreath ? '屏息' :
      { inhale: '吸气', exhale: '呼气', pause: '静息' }[breathPhase];
    if ($('bpm-value').textContent !== String(bpm)) $('bpm-value').textContent = bpm;
    if ($('breath-label').textContent !== label) $('breath-label').textContent = label;
    $('btn-focus').classList.toggle('hypoxia', hypoxia01 > 0);
  }

  function updateSpotlight() {
    const balls = physics.getBallStates();
    const clutch = rules.isClutchMoment?.(balls);
    spotlight = Boolean(clutch?.active ?? clutch);
    audio.setBgmDucked(spotlight || !!replay);
    const id = clutch?.reason === 'pink' ? 20 : clutch?.reason === 'black' ? 21 : 8;
    const target = spotlight && balls.find(b => b.id === id && !b.pocketed);
    sceneApi.setSpotlightMode?.(spotlight, target ? new THREE.Vector3(target.x, target.y, target.z) : null);
    $('clutch-badge').hidden = !spotlight;
  }

  function setHype(level, count) {
    hype = clamp(level, 0, 1);
    streak = count;
    sceneApi.barScene?.setHypeLevel?.(hype);
    $('hype-gauge').value = hype;
    $('streak-label').textContent = streak >= 4 ? 'ON FIRE' : '×' + streak;
    $('hype-meter').classList.toggle('hot', streak >= 4);
  }

  function bubble(message, pos) {
    if (!message) return;
    const layer = $('lounge-bubbles'), el = document.createElement('span');
    if (layer.childElementCount >= 6) layer.firstElementChild.remove();
    const p = pos && new THREE.Vector3(pos.x, pos.y ?? 0.8, pos.z).project(camera);
    const visible = p && Math.abs(p.z) <= 1 && Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1;
    const x = visible ? (1 + p.x) * 50 : 36 + (layer.childElementCount % 3) * 14;
    const y = visible ? (1 - p.y) * 50 : 65;
    el.style.left = clamp(x, 20, 80) + '%';
    el.style.top = clamp(y, 32, 70) + '%';
    el.textContent = message;
    layer.append(el);
    setTimeout(() => el.remove(), 2200);
  }

  function triggerEmote(id, received = false) {
    const button = [...$('emote-bar').children].find(el => el.dataset.emote === id);
    if (!button) return false;
    if (room && !received) {
      net?.sendEmote?.({ emoteId: id, label: button.title, emoji: button.firstChild.textContent });
      return true;
    }
    const reaction = sceneApi.barEvents?.triggerEmote?.(id);
    bubble(reaction?.text ? [reaction.icon, reaction.text].join(' ') : button.textContent, reaction?.worldPos);
    audio.playEmotePop();
    return reaction ?? true;
  }

  function triggerDance() {
    if (!distractions.checked) return false;
    return handleBarEvent(sceneApi.barEvents?.triggerDanceEasterEgg?.());
  }

  function triggerDistraction() {
    if (!distractions.checked) return false;
    const angle = controls.getAimState().effectiveAngle;
    return handleBarEvent(sceneApi.barEvents?.triggerOpponentDistraction?.(physics.getBall(0), angle));
  }

  function handleBarEvent(event) {
    if (event && event !== lastEvent) {
      bubble(event.message, event.worldPos);
      if (event.hrSpike) controls.addHeartRateSpike(event.hrSpike);
      if (event.shakeDuration) {
        shake = { elapsed: 0, duration: event.shakeDuration, intensity: event.shakeIntensity };
        audio.playGlassSlam();
      }
      if (event.chalkLevel) setChalkLevel(event.chalkLevel);
    }
    lastEvent = event;
    controls.setExternalStress({ bpmBoost: (event?.bpmBoost || 0) + (spotlight ? 18 : 0),
      swayBoost: event?.swayBoost || 0 });
    return event ?? false;
  }

  function triggerSightlineBlock() {
    const angle = controls.getAimState().effectiveAngle;
    return handleBarEvent(sceneApi.barEvents?.triggerSightlineBlock?.(physics.getBall(0),
      { x: Math.cos(angle), z: Math.sin(angle) }));
  }

  function triggerSpotlightSweep() {
    return handleBarEvent(sceneApi.barEvents?.triggerSpotlightSweep?.());
  }

  function triggerGlassSlam() {
    return handleBarEvent(sceneApi.barEvents?.triggerGlassSlam?.());
  }

  function dismissAssist() {
    clearTimeout(offer?.timer);
    offer = null;
    show(assistPrompt, false);
  }

  function canAssist() {
    const state = rules.getState(), aim = controls.getAimState();
    return !inFlight && !replay && !inputBlocked(state) && !state.gameOver && !state.ballInHand &&
      !aim.striking && !aim.chalking && panelsClosed() && !physics.getBall(0)?.pocketed;
  }

  function triggerAssistOffer(forcedPersona = null) {
    if (!canAssist()) return false;
    dismissAssist();
    assistDue = false;
    offer = { forcedPersona, elapsed: 0, start: performance.now(), timer: setTimeout(dismissAssist, 3000) };
    $('assist-countdown').style.transform = 'scaleX(1)';
    show(assistPrompt, true);
    return true;
  }

  function acceptAssist(forcedPersona = null) {
    if (!canAssist()) return false;
    const plan = computeSpectatorAssistShot?.(physics.getBallStates(), rules.getState(), physics,
      forcedPersona ?? offer?.forcedPersona ?? null);
    dismissAssist();
    if (!plan || ![plan.angle, plan.power, plan.spinX, plan.spinY].every(Number.isFinite)) return false;
    assistDue = false;
    show(cardBanner, false);
    assist = { plan, start: controls.getAimState(), elapsed: 0 };
    controls.setInputLocked(true);
    if (sceneApi.triggerPatronAssistWalk) sceneApi.triggerPatronAssistWalk(physics.getBall(0), plan.angle, plan.persona);
    else sceneApi.barEvents?.triggerAssistPatronWalk?.(physics.getBall(0), plan.angle, plan.persona);
    controls.setElevation(plan.elevationDeg);
    announce(plan.name + ' 来代打！');
    return plan;
  }

  function updateAssist(dt) {
    if (offer) {
      offer.elapsed = Math.max(offer.elapsed + dt, (performance.now() - offer.start) / 1000);
      $('assist-countdown').style.transform = 'scaleX(' + Math.max(0, 1 - offer.elapsed / 3) + ')';
      if (offer.elapsed >= 3 || !canAssist()) dismissAssist();
    }
    if (!assist) return;
    const { plan, start } = assist;
    assist.elapsed += dt;
    const k = smoothstep(assist.elapsed, 0.32, 1.65), delta = plan.angle - start.angleRad;
    controls.setAimAngle(start.angleRad + k * Math.atan2(Math.sin(delta), Math.cos(delta)), {
      power01: lerp(start.power01, plan.power, k), spinX: lerp(start.spinX, plan.spinX, k),
      spinY: lerp(start.spinY, plan.spinY, k)
    });
    if (assist.elapsed < 2.05) return;
    assist = null;
    controls.triggerCueStrikeAnim(plan.power, () => hit(plan.angle, plan.power, plan.spinX, plan.spinY,
      plan.elevationDeg, { chalkLevel: plan.chalkLevel / 100, forceMiscue: plan.forceMiscue }));
  }
  $('btn-accept-assist').onclick = () => acceptAssist();
  $('btn-decline-assist').onclick = dismissAssist;

  function triggerWomanCelebration(mode = 'kiss') {
    if (replay) {
      pendingCelebration = mode;
      return true;
    }
    dismissAssist();
    const target = physics.getBall(0);
    if (sceneApi.triggerWomanCelebration) sceneApi.triggerWomanCelebration(mode, target);
    else sceneApi.barEvents?.triggerWomanCelebration?.(mode, target);
    audio.playKissChime();
    audio.playCrowdCheer();
    hudKey = null;
    if (!sceneApi.getCelebrationFocus) return false;
    celebration = { mode, elapsed: 0, camera: camera.clone(), weight: 0 };
    controls.setInputLocked(true);
    return true;
  }

  // Controls compute a fresh gameplay pose every frame. Blend from that live
  // pose so a camera change or resize during the close-up also returns cleanly.
  function frameEffects(dt) {
    if (replay) return;
    if (celebration) {
      // Controls refresh the player's cue and grip before each camera blend.
      sceneApi.updateCue({ visible: false });
      sceneApi.updateHands?.({ visible: false });
      const c = celebration, focus = sceneApi.getCelebrationFocus?.();
      const valid = p => p && [p.x, p.y, p.z].every(Number.isFinite);
      if (focus?.active && valid(focus.cameraPos) && valid(focus.lookAt)) {
        c.camera.position.copy(focus.cameraPos);
        c.camera.lookAt(focus.lookAt.x, focus.lookAt.y, focus.lookAt.z);
        c.weight = smoothstep(c.elapsed, 0.12, 1.02) * (1 - smoothstep(c.elapsed, 3.55, 4.5));
      } else c.weight = Math.max(0, c.weight - dt * 1.6);
      camera.position.lerp(c.camera.position, c.weight);
      camera.quaternion.slerp(c.camera.quaternion, c.weight);
    }
    if (shake) {
      const amount = shake.intensity * (1 - shake.elapsed / shake.duration) ** 2;
      camera.translateX(amount * Math.sin(90 * shake.elapsed + 1));
      camera.translateY(amount * Math.cos(73 * shake.elapsed) * 0.6);
    }
    if (crazySway) {
      const fade = 1 - smoothstep(crazySway.elapsed, crazySway.duration * 0.65, crazySway.duration);
      const t = crazySway.elapsed;
      camera.translateX(0.011 * fade * Math.sin(t * 7.2));
      camera.translateY(0.006 * fade * Math.cos(t * 5.8));
    }
  }

  function showPartyCard(card) {
    $('party-icon').textContent = card.icon;
    $('party-name').textContent = card.name;
    $('party-desc').textContent = card.desc;
    show(cardBanner, true);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      cardBanner.animate?.([{ opacity: 0, transform: 'translateX(-50%) perspective(400px) rotateX(-75deg)' },
        { opacity: 1, transform: 'translateX(-50%) perspective(400px) rotateX(0)' }],
      { duration: 420, easing: 'ease-out' });
    }
    audio.playPartyCardFlip();
    cardTimer = setTimeout(() => show(cardBanner, false), 2900);
  }

  function applyPartyCard(card) {
    clearTimeout(cardTimer);
    show(cardBanner, false);
    const id = card?.id;
    controls.setBlindMode(id === 'blind_shot');
    controls.setTipsyMode(id === 'tipsy_vision');
    document.body.classList.toggle('tipsy', id === 'tipsy_vision');
    sceneApi.setGoldenPocket?.(id === 'golden_pocket' ? card.goldenPocketIndex : null);
    physics.setShotModifiers?.(id === 'super_cushion' ? { cushionCOR: 0.95 } : null);
    if (id === 'free_chalk') {
      setChalkLevel(1);
      controls.calmBreath();
    }
    $('btn-party').textContent = card ? card.name : '派对抽卡';
    $('btn-party').title = card?.desc ?? '每打完三杆，下一杆抽取一张派对卡';
    pendingCard = !!card && !!(replay || celebration || pendingCelebration);
    if (card && !pendingCard) showPartyCard(card);
    return card;
  }

  function setPartyMode(enabled) {
    rules.setPartyMode?.(!!enabled);
    $('btn-party').setAttribute('aria-pressed', String(!!enabled));
    if (!enabled) {
      rules.clearActivePartyCard?.();
      applyPartyCard(null);
    }
    return !!enabled;
  }

  function drawPartyCard(forceId = null) {
    return applyPartyCard(rules.drawPartyCard?.(forceId) ?? null);
  }

  function syncPartyCard(id, pocket) {
    const card = PARTY_CARDS.find(c => c.id === id);
    const extra = id === 'golden_pocket' && Number.isInteger(pocket) && pocket >= 0 && pocket < 6 ?
      { goldenPocketIndex: pocket } : {};
    rules.setActivePartyCard?.(card ?? null, extra);
    applyPartyCard(rules.getActivePartyCard?.());
  }

  $('btn-party').onclick = () => {
    const enabled = setPartyMode(!rules.isPartyMode?.());
    announce(enabled ? '派对抽卡已开启 · 每三杆抽一张' : '派对抽卡已关闭');
  };

  // The review belongs to the original shot, even after balls move or respot.
  const review = $('shot-analysis-pill');
  const path = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({
    color: 0xffd478, dashSize: 0.045, gapSize: 0.018, transparent: true, opacity: 0.95, toneMapped: false
  }));
  const ghost = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0xffdf8e, transparent: true, opacity: 0.48, depthWrite: false }));
  const guide = new THREE.Group();
  guide.add(path, ghost);
  guide.visible = false;
  scene.add(guide);
  let lastAnalysis = null, reviewTimer, guideTimer;
  function hideReview() {
    clearTimeout(reviewTimer);
    clearTimeout(guideTimer);
    guide.visible = false;
    show(review, false);
  }
  function reviewMiss(shot) {
    lastAnalysis = ruleApi.analyzeShotDeviation(shot);
    if (!lastAnalysis) return;
    const { ghostPos, pocketPos, tipText } = lastAnalysis, r = physics.getBallRadius();
    const points = [shot.cuePos, ghostPos, pocketPos].map(p => new THREE.Vector3(p.x, r, p.z));
    path.geometry.setFromPoints(points);
    path.geometry.computeBoundingSphere();
    path.computeLineDistances();
    ghost.scale.setScalar(r);
    ghost.position.copy(points[1]);
    review.querySelector('span').textContent = tipText;
    show(review, true);
    reviewTimer = setTimeout(hideReview, 8500);
  }
  $('btn-analysis-close').onclick = hideReview;
  $('btn-ideal-line').onclick = () => {
    clearTimeout(guideTimer);
    guide.visible = true;
    guideTimer = setTimeout(() => { guide.visible = false; }, 2400);
  };

  const unlockQueue = [];
  function queueUnlocks(achievements) {
    const banner = $('achievement-toast');
    unlockQueue.push(...achievements);
    if (!banner.hidden || !unlockQueue.length) return;
    function next() {
      const a = unlockQueue.shift();
      if (!a) return show(banner, false);
      banner.textContent = a.icon + '  成就解锁 · ' + a.title + '  +' + a.points + '分';
      show(banner, true);
      audio.playAchievementChime();
      setTimeout(next, 2400);
    }
    next();
  }

  let match, shotContext, scorecard, scorecardDismissed;
  const localSeat = () => !room || room.role === 'player1' ? 1 : room.role === 'player2' ? 2 : null;

  function trackShot(after, outcome, legalPot, isClutchPot) {
    if (!shotContext) return;
    if (!legalPot && !shotContext.opening) reviewMiss(shotContext);
    if (rulesBefore.currentPlayer !== localSeat()) return;
    match.shots++;
    if (legalPot) match.pots++;
    match.streak = legalPot ? match.streak + 1 : 0;
    match.maxStreak = Math.max(match.maxStreak, match.streak);
    match.maxBreak = Math.max(match.maxBreak, after.highBreak[localSeat()]);
    const trickShotId = challenge?.obstacles?.length ? challenge.id : null;
    if (trickShotId && legalPot) match.trickShotId = trickShotId;
    const achievements = profiles.evaluateShotAchievements({
      legalPot, isClutchPot, isFoul: outcome.isFoul, isMiscue: miscue, bottleHit: outcome.bottleHit,
      variant: after.variant, streak: match.streak, currentBreak: after.currentBreak,
      chalkLevel: shotContext.chalkLevel, partyMode: rulesBefore.partyMode,
      trickShotId, challengeId: challenge?.id, challengeCleared: !!challenge && after.gameOver && legalPot
    });
    // Shot rewards have already been credited locally by evaluateShotAchievements.
    for (const a of achievements) match.bonus += a.points;
    queueUnlocks(achievements);
  }

  function renderScorecard(card) {
    const { title, description, accuracy, maxStreak, maxBreak, earned, profile, demo } = card;
    $('gameover-title').textContent = title;
    $('gameover-desc').textContent = description;
    renderStats($('scorecard-stats'), { 命中率: accuracy + '%', 最高连进: maxStreak,
      最高单杆: maxBreak, 获得积分: earned == null ? '结算中' : '+' + earned });
    renderProgress($('scorecard-rank'), profile);
    $('btn-final-replay').hidden = !!demo || lastShotFrames.length < 2;
    $('btn-play-again').textContent = room?.role === 'spectator' ? '离开房间' : '再来一局';
    $('btn-copy-scorecard').disabled = earned == null;
    $('scorecard-status').textContent = '';
    $('scorecard-text').hidden = true;
    $('scorecard-text').value = [profile.nickname, title, '命中率 ' + accuracy + '%', '最高连进 ' + maxStreak,
      '最高单杆 ' + maxBreak, '积分 +' + earned, profile.tier.label].join(' · ');
  }

  async function finishMatch(state, restored = false) {
    if (!state.gameOver || match.finished) return;
    match.finished = true;
    const seat = localSeat();
    const won = state.winner ? state.winner === seat : !state.foulMessage;
    const { shots, pots, maxStreak, maxBreak, bonus, trickShotId } = match;
    const card = scorecard = {
      title: state.winner ? playerName(state, state.winner) + ' 获胜' : '本局结束',
      description: state.winReason || state.turnMessage,
      accuracy: shots ? Math.round(100 * pots / shots) : 0, maxStreak, maxBreak,
      earned: null, profile: profiles.getProfile()
    };
    scorecardDismissed = false;
    if (!seat || restored) card.earned = 0;
    renderScorecard(card);
    if (!seat || restored) return;
    const result = await profiles.recordMatchResult({
      won, variant: state.variant, mode: room ? 'online' : state.mode, online: !!room,
      opponentType: room ? 'online' : state.mode, difficulty: state.mode === GAME_MODES.AI ? state.difficulty : undefined,
      maxStreak, maxBreak, trickShotId
    });
    queueUnlocks(result.newAchievements);
    if (scorecard !== card) return;
    card.earned = result.awarded + bonus;
    card.profile = result.profile;
    renderScorecard(card);
  }

  function showScorecardDemo() {
    scorecard = { demo: true, title: '本局战绩 · 示例', description: '美式 8 球 · 玩家 1 获胜',
      accuracy: 80, maxStreak: 4, maxBreak: 0, earned: 70, profile: profiles.getProfile() };
    renderScorecard(scorecard);
    show(gameover, true);
  }
  function closeScorecard() {
    scorecardDismissed = true;
    show(gameover, false);
    if (scorecard?.demo) scorecard = null;
  }
  $('btn-scorecard-close').onclick = closeScorecard;
  gameover.onclick = e => { if (e.target === gameover) closeScorecard(); };
  $('btn-copy-scorecard').onclick = async () => {
    const field = $('scorecard-text');
    try {
      await navigator.clipboard.writeText(field.value);
      $('scorecard-status').textContent = '已复制战绩';
    } catch {
      field.hidden = false;
      field.select();
      $('scorecard-status').textContent = '请选择并复制上方战绩';
    }
  };

  function reactToShot(telemetry, outcome) {
    const pots = telemetry.pocketedIds.filter(id => id !== 0);
    const targets = shotContext?.legalIds ?? rulesBefore.legalTargets;
    const scored = pots.some(id => targets.includes(id) || (id === 8 && rulesBefore.isBreakShot && !challenge));
    const legalPot = pots.length > 0 && scored && !outcome.isFoul;
    const isClutchPot = spotlight && legalPot && pots.some(id => [8, 20, 21].includes(id));
    const isGreatShot = legalPot && !!highlight;
    const pot = pocketEvents.findLast(e => e.ballId !== 0);
    const potPos = pot && new THREE.Vector3(pot.x, 0, pot.z);
    sceneApi.barEvents?.onShotResult?.({ pottedCount: pots.length, isGreatShot, isClutchPot,
      isFoul: outcome.isFoul, isMiscue: miscue, isJawRattle: jawRattle, potPos });
    if (legalPot) {
      setHype(hype + 0.24 + (isGreatShot ? 0.15 : 0) + (isClutchPot || outcome.bonusHype ? 0.35 : 0), streak + 1);
      audio.playCrowdCheer(0.3 + hype * 0.7);
      if (isClutchPot && !outcome.gameOver) triggerDance();
    } else {
      setHype(hype * 0.45, 0);
      if (outcome.isFoul || miscue || jawRattle) audio.playCrowdGroan();
    }
    const after = rules.getState();
    trackShot(after, outcome, legalPot, isClutchPot);
    finishMatch(after);
    const won = after.gameOver && (after.winner || legalPot);
    const fifty = after.variant === GAME_VARIANTS.SNOOKER && rulesBefore.currentBreak < 50 && after.currentBreak >= 50;
    if (won || fifty || streak >= 3) pendingCelebration = won ? 'hug' : 'kiss';
    const actor = playerName(rulesBefore, rulesBefore.currentPlayer);
    const actorWon = after.gameOver && (after.winner === rulesBefore.currentPlayer || (!after.winner && legalPot));
    if (actorWon && after.variant === GAME_VARIANTS.EIGHT_BALL && pots.includes(8)) {
      emitCelebrationDanmaku(`🎱 ${actor} 黑八绝杀获胜！`, 'gold');
    } else if (actorWon && after.variant === GAME_VARIANTS.SNOOKER && !outcome.isFoul) {
      emitCelebrationDanmaku(`🏆 ${actor} 黑球制胜！`, 'gold');
    } else if (after.variant === GAME_VARIANTS.SNOOKER && legalPot && after.currentBreak >= 50 && rulesBefore.currentBreak < 50) {
      emitCelebrationDanmaku(`👑 ${actor} 斯诺克单杆破 ${after.currentBreak} 分！`, 'gold');
    } else if (after.variant === GAME_VARIANTS.SNOOKER && legalPot && after.currentBreak >= 30 && rulesBefore.currentBreak < 30) {
      emitCelebrationDanmaku(`👑 ${actor} 斯诺克高分单杆 ${after.currentBreak} 分！`, 'gold');
    } else if (rulesBefore.isBreakShot && legalPot && !challenge) {
      emitCelebrationDanmaku(`💥 ${actor} 开球直接进球！`, 'gold');
    } else if (legalPot && streak >= 3) {
      emitCelebrationDanmaku(`🔥 ${actor} 豪取 ${streak} 连进！`, 'gold');
    }
    if (distractions.checked && !after.gameOver && (!legalPot || spotlight) && Math.random() < 0.22) {
      assistDue = true;
    }
  }

  function updateHUD() {
    const s = rules.getState();
    const { striking, chalking } = controls.getAimState();
    const key = [s.mode, s.variant, s.difficulty, s.shotCount, s.currentPlayer, s.ballInHand,
      s.gameOver, inFlight, !!replay, striking, chalking, !!celebration, !!assist, !!onlineShot, room?.activeTurn].join('/');
    if (key === hudKey) return;
    hudKey = key;
    const practice = s.mode === GAME_MODES.PRACTICE;
    const snooker = s.variant === GAME_VARIANTS.SNOOKER;
    updateChalk();
    if (!inFlight) updateSpotlight();
    // Rules reconstruct partial racks on their first evaluation. Show the
    // actual starting layout while the player lines up that first shot.
    if (challenge && !s.shotCount) {
      const live = challenge.balls.filter(b => !b.pocketed && b.id).map(b => b.id).sort((a, b) => a - b);
      s.remainingSolids = live.filter(id => id < 8);
      s.remainingStripes = live.filter(id => id > 8);
      if (snooker) s.snookerTargetIds = live;
    }
    $('mode-select').value = room ? 'online' : s.mode;
    $('variant-select').value = s.variant;
    $('difficulty-select').value = s.difficulty;
    $('difficulty-select').disabled = s.mode !== GAME_MODES.AI;
    $('p2-card').hidden = practice;
    const busy = inFlight || striking || chalking || !!assist || !!celebration || !!onlineShot;
    $('btn-replay').disabled = busy || lastShotFrames.length < 2;
    $('btn-cue').disabled = busy || (!!room && inputBlocked(s));
    $('btn-challenge').disabled = busy || !!room;
    $('btn-party').disabled = busy || (!!room && (room.role !== 'player1' || room.activeTurn !== 0));
    $('mode-select').disabled = $('variant-select').disabled = $('btn-restart').disabled = !!room;
    $('btn-online').disabled = !room && busy;
    if ($('btn-lobby')) $('btn-lobby').disabled = !room && busy;
    $('shot-number').textContent = '第 ' + (s.shotCount + (s.gameOver ? 0 : 1)) + ' 杆';
    for (const n of [1, 2]) {
      const prefix = 'p' + n + '-';
      $(prefix + 'name').textContent = playerName(s, n);
      $(prefix + 'card').classList.toggle('active', n === s.currentPlayer && !s.gameOver);
      $(prefix + 'balls').hidden = snooker;
      $(prefix + 'break').hidden = !snooker;
      if (snooker) {
        $(prefix + 'group').textContent = s.scores[n] + ' 分';
        $(prefix + 'break').textContent = '单杆 ' + (n === s.currentPlayer ? s.currentBreak : 0) +
          ' · 最高 ' + s.highBreak[n];
        continue;
      }
      const group = s.groups[n];
      const solids = group ? group === 'solid' : n === 1;
      let ids = solids ? s.remainingSolids : s.remainingStripes;
      let title = group ? (solids ? '全色球' : '花色球') : '未分组';
      if (practice && n === 1 && !spotlight) {
        ids = [...s.remainingSolids, ...s.remainingStripes];
        title = '自由练习';
      }
      if ((!ids.length || (spotlight && n === s.currentPlayer)) && !s.eightPocketed && (group || practice)) {
        ids = [8];
        title = '黑 8';
      }
      $(prefix + 'group').textContent = title;
      $(prefix + 'balls').replaceChildren(...ids.map(ballDot));
    }
    const target = $('target-badge');
    target.hidden = !snooker || s.gameOver;
    $('shot-number').hidden = !target.hidden;
    if (!target.hidden) {
      const ball = SNOOKER_BALL_INFO[s.snookerTargetIds[0]];
      const choice = s.snookerTarget === 'color';
      target.textContent = '目标 ' + (choice ? '彩球' : ball?.name ?? '红球');
      target.style.setProperty('--target', choice ? 'linear-gradient(120deg,#faa618,#df5988,#426ae9)' : ball?.color ?? '#da2328');
    }
    const actor = playerName(s, s.currentPlayer);
    let banner = actor + ' 击球';
    if (s.gameOver) banner = '本局结束';
    else if (inFlight) banner = actor + ' · 击球中';
    else if (assist) banner = '观众代打';
    else if (computerTurn(s)) banner = '电脑瞄准中';
    else if (room && !roomReady()) banner = '等待对手';
    else if (room && !ownsTurn(s)) banner = room.role === 'spectator' ? '观战中' : '对方击球';
    else if (s.ballInHand) banner = s.dZoneOnly ? 'D 区摆球' : s.kitchenOnly ? '开球线后摆球' : '自由摆球';
    else if (challenge && !s.shotCount) banner = '残局挑战';
    else if (s.isBreakShot) banner = actor + ' 开球';
    $('turn-banner').textContent = banner;
    if (s.gameOver) show(help, false);
    if (!scorecard?.demo) show(gameover, s.gameOver && !scorecardDismissed && !replay && !celebration && !pendingCelebration);
  }

  function panAt(x) {
    return clamp((x ?? 0) / getTableSpec().halfW, -1, 1);
  }

  function impact({ type, intensity, speed, jaw, ballA, ballB, pocketId, x, z, obstacleId }) {
    intensity ??= 1 - Math.exp(-(speed ?? 0) / 2);
    const panX = panAt(x);
    if (type === 'bottle_hit') {
      const bottle = physics.getObstacles?.()?.find(o => o.id === obstacleId);
      sceneApi.knockBottle?.(obstacleId, bottle?.fallDirX ?? 0, bottle?.fallDirZ ?? 1, speed);
      audio.playBottleClink(intensity);
      rules.recordBottleHit?.(obstacleId);
    }
    if (type === 'ball') {
      // A second distinct contact in the rack confirms a break, even across frames.
      let rackHit = false;
      if (breakAttack) {
        if (breakAttack.t === undefined) {
          breakAttack = { t: shotTime, ballA, ballB, intensity };
        } else if (shotTime - breakAttack.t > 0.08) {
          breakAttack = null;
        } else if (ballA !== breakAttack.ballA || ballB !== breakAttack.ballB) {
          rackHit = breakAttack.intensity >= 0.65;
          if (rackHit) intensity = Math.max(breakAttack.intensity, intensity);
          breakAttack = null;
        }
      }
      audio.playBallClack(intensity, panX, rackHit);
    }
    if (type === 'cushion') {
      if (jaw) {
        jawRattle = true;
        audio.playJawRattle(intensity, panX);
      } else audio.playCushionThud(intensity, panX);
    }
    if (type === 'pocket') {
      audio.playPocketDrop(intensity, panX);
      pocketEvents.push({ t: shotTime, ballId: ballA, pocketId, x, z });
    }
  }

  function hit(angleRad, power01, spinX, spinY, elevationDeg, options = {}) {
    const cue = getCueById(options.cueId ?? controls.getCueId());
    const state = rules.getState();
    const computer = computerTurn(state);
    const chalkLevel = options.chalkLevel ?? (computer ? 1 : getChalkLevel());
    const { x, z } = physics.getBall(0);
    const before = snapshot(0, physics.getBallStates());
    const result = physics.shootCueBall(angleRad, power01, spinX, spinY,
      { maxSpeed: cue.maxSpeed, spinScale: cue.spinControl, chalkLevel, squirt: cue.squirt, cueId: cue.id,
        elevationDeg, forceMiscue: options.forceMiscue });
    if (!result.speed) return result;
    rulesBefore = state;
    lastShotFrames = [before];
    shotContext = null;
    guide.visible = false;
    if (!computer && !options.remote) {
      hideReview();
      lastAnalysis = null;
      const { variant, legalTargets } = state;
      const live = before.balls.filter(b => !b.pocketed).map(b => b.id);
      const partial = state.isBreakShot && live.length < getTableSpec().ballCount;
      let legalIds = legalTargets;
      // Partial racks acquire their starting groups only during evaluateShot.
      if (partial && variant === '8ball' && spotlight) legalIds = [8];
      if (partial && variant === 'snooker' && !legalTargets.some(id => live.includes(id))) {
        legalIds = [Math.min(...live.filter(id => id > 0))];
      }
      shotContext = { cuePos: { x, z }, angleRad, balls: before.balls, variant, legalIds,
        opening: state.isBreakShot && !partial, chalkLevel };
    }
    pocketEvents = [];
    shotTime = 0;
    highlight = null;
    inFlight = true;
    ai = null;
    jawRattle = false;
    miscue = !!result.miscue;
    if (room && !options.remote) {
      const shotId = room.role + '-' + Date.now();
      onlineShot = { shotId, remote: false };
      net?.sendShotCommit?.({ shotId, angle: angleRad, power: power01, spinX, spinY, elevationDeg,
        chalkLevel, cueId: cue.id, partyCardId: state.activePartyCard?.id,
        goldenPocketIndex: state.activePartyCard?.goldenPocketIndex, cuePos: { x, z }, miscue });
    }
    breakAttack = state.isBreakShot && !challenge && !miscue && power01 >= 0.78 ? {} : null;
    if (!computer) {
      const wear = (0.075 + power01 * 0.12 + Math.hypot(spinX, spinY) * 0.15) / (cue.chalkRetention ?? 1);
      setChalkLevel(chalkLevel - wear);
      if (!options.remote && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function' && navigator.userActivation?.hasBeenActive !== false) {
        try { navigator.vibrate(Math.round(8 + clamp(power01, 0, 1) * 14)); } catch { /* Embedded browser policy. */ }
      }
    }
    if (miscue) {
      audio.playMiscue();
      announce('呲杆！请按 C 打巧粉', true);
    } else audio.playCueStrike(power01, panAt(physics.getBall(0).x));
    return result;
  }

  function onShoot(angleRad, power01, spinX, spinY, elevationDeg = 0) {
    if (replay || inFlight || physics.isMoving() || rules.getState().gameOver || !ownsTurn(rules.getState())) return;
    controls.triggerCueStrikeAnim(power01, () => hit(angleRad, power01, spinX, spinY, elevationDeg));
  }

  function updateAI(dt, state) {
    if (!ai) {
      const plan = computeAIShot(physics.getBallStates(), state, physics, state.difficulty);
      let penalized = false;
      if (aiCrazyPenaltyShots > 0) {
        aiCrazyPenaltyShots = 0;
        applyAICrazyPenaltyToPlan(plan);
        penalized = true;
      }
      ai = { plan, start: controls.getAimState(), elapsed: 0, penalized };
    }
    ai.elapsed += dt;
    const delay = AI_DIFFICULTY_PROFILES[state.difficulty].thinkDelayMs / 1000;
    if (ai.elapsed < delay) return;
    const { plan, start } = ai;
    if (state.ballInHand) {
      const p = plan.placePos;
      if (!p || !physics.placeCueBall(p.x, p.z, state.kitchenOnly, state.dZoneOnly)) {
        ai = null;
        return;
      }
      rules.consumeBallInHand();
    }
    const k = smoothstep(ai.elapsed - delay, 0, 0.68);
    const delta = plan.angleRad - start.angleRad;
    controls.setAimAngle(start.angleRad + k * Math.atan2(Math.sin(delta), Math.cos(delta)), {
      power01: lerp(start.power01, plan.power01, k), spinX: plan.spinX * k, spinY: plan.spinY * k
    });
    if (ai.elapsed >= delay + 0.88) {
      ai = null;
      onShoot(plan.angleRad, plan.power01, plan.spinX, plan.spinY);
    }
  }

  function startReplay(info, automatic = false) {
    const { striking, chalking } = controls.getAimState();
    if (replay || inFlight || assist || celebration || lastShotFrames.length < 2 || striking || chalking) return false;
    dismissAssist();
    guide.visible = false;
    const spec = getTableSpec();
    const event = info?.event ?? pocketEvents.find(e => e.ballId !== 0) ?? pocketEvents[0];
    const closeStart = event ? Math.max(0, event.t - 1.8) : Infinity;
    const closeEnd = event ? event.t + 0.7 : Infinity;
    const start = automatic ? closeStart : 0;
    const end = automatic ? closeEnd : Math.max(shotTime, event ? closeEnd : 0);
    const direction = new THREE.Vector2();
    if (event) {
      const earlier = lastShotFrames[Math.max(0, Math.floor((event.t - 0.14) * sampleRate))];
      const before = earlier.balls.find(b => b.id === event.ballId);
      const pocket = spec.pockets[event.pocketId];
      direction.set(pocket.x - before.x, pocket.z - before.z).normalize();
    }
    replay = { start, end, t: start, event, direction, spec, closeStart, closeEnd, closeUp: start >= closeStart,
      balls: lastShotFrames[0].balls.map(b => ({ ...b })) };
    controls.setReplayActive(true);
    camera.clearViewOffset();
    $('replay-tag').textContent = info?.label ?? (event ? '进袋回放' : '上一杆');
    document.body.classList.add('replaying');
    document.querySelector('.hud-root').inert = true;
    show(replayOverlay, true);
    show(help, false);
    show(cuePanel, false);
    show(challengePanel, false);
    show(onlineModal, false);
    lobbyUI.close();
    announce('');
    updateHUD();
    updateReplay(0);
    return true;
  }

  function stopReplay() {
    if (!replay) return false;
    replay = null;
    document.body.classList.remove('replaying');
    document.querySelector('.hud-root').inert = false;
    show(replayOverlay, false);
    controls.setReplayActive(false);
    updateHUD();
    frameTable();
    controls.update(0);
    sceneApi.updateBalls(physics.getBallStates());
    const s = rules.getState();
    if (!s.gameOver) announce(s.foulMessage || s.turnMessage, !!s.foulMessage);
    return true;
  }

  function updateReplay(dt) {
    const r = replay;
    const t0 = r.t;
    r.t += dt * (r.closeUp ? 0.35 : 1);
    if (r.t >= r.end) return stopReplay();
    r.closeUp = r.t >= r.closeStart && r.t < r.closeEnd;
    if (r.event && t0 < r.event.t && r.t >= r.event.t) audio.playPocketDrop(0.65, panAt(r.event.x));
    interpolate(lastShotFrames, r.t, r.balls);
    frameReplay(camera, r, dt);
    $('replay-speed').textContent = r.closeUp ? '0.35×' : '1.0×';
    $('replay-progress').style.transform = 'scaleX(' + (r.t - r.start) / (r.end - r.start) + ')';
  }

  function finishShot() {
    inFlight = false;
    // The shooter owns scoring. A faster peer can finish rendering first.
    if (onlineShot?.remote) return;
    const telemetry = physics.getShotTelemetry();
    const outcome = rules.evaluateShot(telemetry, physics.getBallStates());
    const rulesState = rules.getState();
    if (rulesState.variant === GAME_VARIANTS.SNOOKER && rulesState.respotIds?.length) {
      for (const id of rulesState.respotIds) physics.respotBall(id);
    }
    controls.syncForNewTurn();
    highlight = classifyHighlight(telemetry, rulesBefore, rulesState, pocketEvents);
    reactToShot(telemetry, outcome);
    if (highlight && !room) startReplay(highlight, true);
    else if (!miscue || outcome.bottleHit) announce(outcome.goldenPocketHit ? '黄金袋命中！' + outcome.message :
      outcome.message || rulesState.foulMessage, outcome.isFoul);
    applyPartyCard(null);
    if (rules.isPartyMode?.() && !rulesState.gameOver && (rulesState.shotCounter ?? rulesState.shotCount) % 3 === 0) {
      drawPartyCard();
    }
    if (room && onlineShot) {
      publishShotResult(telemetry, outcome);
      if (rulesState.gameOver && rulesState.winner && (room.role === 'player1' || room.role === 'player2')) {
        net?.sendMatchComplete?.('player' + rulesState.winner);
      }
    }
  }

  function advance(dt) {
    if (replay) {
      controls.update(dt);
      return updateReplay(dt);
    }
    dt = controls.consumeHitStop(dt);
    if (shake && (shake.elapsed += dt) >= shake.duration) shake = null;
    if (crazySway && (crazySway.elapsed += dt) >= crazySway.duration) crazySway = null;
    if (celebration && (celebration.elapsed += dt) >= 4.5) celebration = null;
    if (!celebration && pendingCelebration) {
      triggerWomanCelebration(pendingCelebration);
      pendingCelebration = null;
    }
    if (!celebration && pendingCard) {
      pendingCard = false;
      const card = rules.getActivePartyCard?.();
      if (card) showPartyCard(card);
    }
    if (inFlight) {
      // Split at sample boundaries even on slower displays. Never advance the
      // simulation twice or retain a second full physics world for playback.
      let dtRemaining = dt;
      while (dtRemaining > 1e-9 && inFlight) {
        const next = lastShotFrames.length / sampleRate;
        const step = Math.min(next - shotTime, dtRemaining);
        shotTime += step;
        physics.step(step, impact);
        dtRemaining -= step;
        const stopped = !physics.isMoving();
        if (stopped || shotTime >= next - 1e-9) lastShotFrames.push(snapshot(shotTime, physics.getBallStates()));
        if (stopped) finishShot();
      }
    } else {
      const state = rules.getState();
      if (!celebration && !onlineShot && !state.gameOver && ownsTurn(state) && panelsClosed()) {
        if (computerTurn(state) && !controls.getAimState().striking) updateAI(dt, state);
        else if (assistDue && distractions.checked && canAssist()) triggerAssistOffer();
      }
      updateAssist(dt);
    }
    controls.setInputLocked(inputBlocked(rules.getState()));
    controls.update(dt);
    updateBio();
    updateHUD();
  }

  function draw(dt = 0) {
    sceneApi.updateBalls(replay?.balls ?? physics.getBallStates());
    const { halfW, halfH } = getTableSpec(), state = rules.getState();
    const { speedSum = 0, napDir = 0 } = inFlight ? physics.getRollingSpeedSum?.() ?? {} : {};
    audio.updateRollingSound(speedSum, napDir);
    sceneApi.updateEnvironment(dt, camera.position, {
      tableHalfW: halfW, tableHalfH: halfH, cueBallPos: physics.getBall(0),
      aimAngle: controls.getAimState().effectiveAngle,
      isPlayerTurn: !replay && !state.gameOver && !inputBlocked(state) && panelsClosed() && !offer,
      isClutch: spotlight, hypeLevel: hype, distractionsEnabled: distractions.checked, isMoving: inFlight || !!replay
    });
    handleBarEvent(distractions.checked && sceneApi.barEvents?.getActiveEvent?.());
    frameEffects(dt);
    if (room && ownsTurn(state) && !onlineShot && !replay && !state.gameOver) {
      const { x, z } = physics.getBall(0);
      // Include a settled board briefly when the roster changes. This also
      // catches spectators joining between shots on relays with no history.
      const board = state.shotCount > 0 && performance.now() < syncUntil ? roomSnapshot(state) : undefined;
      net?.sendAim?.({ ...controls.getAimSnapshot(), cuePos: state.ballInHand ? undefined : { x, z },
        partyMode: state.partyMode, board });
    }
    renderer.render(scene, camera);
  }

  function playable(layout) {
    return Array.isArray(layout?.balls) && layout.balls.some(b => b.id === 0 && !b.pocketed) &&
      layout.balls.some(b => b.id !== 0 && !b.pocketed);
  }

  function reset(mode = rules.getState().mode, variant = rules.getState().variant, layout = null) {
    if (!Object.values(GAME_MODES).includes(mode) || !Object.values(GAME_VARIANTS).includes(variant)) return false;
    const changed = variant !== physics.getVariant();
    if (layout && (!playable(layout) || !physics.loadCustomState)) return false;
    stopReplay();
    if (layout && physics.loadCustomState(variant, layout.balls) === false) return false;
    dismissAssist();
    hideReview();
    lastAnalysis = shotContext = scorecard = null;
    scorecardDismissed = false;
    match = { shots: 0, pots: 0, streak: 0, maxStreak: 0, maxBreak: 0, bonus: 0 };
    show(gameover, false);
    assist = celebration = pendingCelebration = shake = crazySway = onlineShot = null;
    assistDue = false;
    localCrazyUsed = false;
    aiCrazyPenaltyShots = 0;
    historyRows = [];
    applyPartyCard(null);
    challenge = layout;
    coatings[1] = coatings[2] = 1;
    setHype(0, 0);
    $('lounge-bubbles').replaceChildren();
    ai = null;
    inFlight = false;
    lastShotFrames = [];
    pocketEvents = [];
    highlight = null;
    hudKey = null;
    if (!layout) physics.resetRack(variant);
    if (changed) sceneApi.setVariant?.(variant);
    physics.setObstacles?.(layout?.obstacles ?? []);
    sceneApi.setObstacles?.(layout?.obstacles ?? []);
    rules.reset(mode, variant, rules.getState().difficulty);
    controls.syncForNewTurn();
    if (layout) controls.setAimAngle(0);
    if (Number.isFinite(layout?.recommendedElevation)) {
      controls.setElevation(layout.recommendedElevation);
      controls.setAimAngle(0, { power01: 0.8, spinX: layout.recommendedSpinX ?? 0, spinY: 0 });
    }
    announce(layout?.recommendedElevation ? layout.description : layout?.title || layout?.name || '');
    show(help, false);
    show(cuePanel, false);
    show(challengePanel, false);
    updateCrazyButton();
    updateHUD();
    frameTable();
    advance(0);
    draw();
    return true;
  }

  function loadChallengePreset(id) {
    const preset = [...CHALLENGE_PRESETS, ...BOTTLE_CHALLENGES].find(p => p.id === id);
    return !room && !!preset && reset(GAME_MODES.PRACTICE, preset.variant, preset);
  }

  function loadBottleChallenge(id) {
    return BOTTLE_CHALLENGES.some(p => p.id === id) && loadChallengePreset(id);
  }

  function getChallengeUrl() {
    if (inFlight || replay || controls.getAimState().striking) return null;
    const layout = physics.exportState?.();
    if (!playable(layout)) return null;
    try {
      const url = new URL(location.href);
      url.searchParams.delete('room');
      url.searchParams.set('challenge', encodeChallenge({ v: 1, ...layout, seed: challenge?.seed ?? null,
        title: challenge?.title ?? challenge?.name }));
      return url.href;
    } catch {
      return null;
    }
  }

  for (const preset of new Map([...CHALLENGE_PRESETS, ...BOTTLE_CHALLENGES].map(p => [p.id, p])).values()) {
    const item = document.createElement('button');
    item.dataset.id = preset.id;
    const title = document.createElement('strong'), description = document.createElement('span');
    title.textContent = preset.name;
    description.textContent = preset.description;
    item.append(title, description);
    item.onclick = () => loadChallengePreset(preset.id);
    $(preset.obstacles?.length ? 'bottle-list' : 'challenge-list').append(item);
  }

  $('btn-copy-challenge').onclick = async () => {
    const url = getChallengeUrl(), status = $('challenge-status'), field = $('challenge-url');
    field.hidden = true;
    if (!url) {
      status.textContent = '请先摆好母球，等球停稳后再分享。';
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      status.textContent = '已复制挑战链接';
    } catch {
      field.value = url;
      field.hidden = false;
      field.select();
      status.textContent = '请手动复制上方挑战链接。';
    }
  };

  for (const button of $('emote-bar').children) button.onclick = () => triggerEmote(button.dataset.emote);
  distractions.onchange = () => {
    sceneApi.barEvents?.setDistractionsEnabled?.(distractions.checked);
    if (!distractions.checked) {
      handleBarEvent(null);
      assistDue = false;
      dismissAssist();
      shake = null;
    }
  };
  distractions.onchange();

  // Online rooms use the same PvP rules engine. The human in the remaining
  // seat drives an AI substitute, so spectators never originate a stroke.
  const roleLabels = { player1: '玩家 1', player2: '玩家 2', spectator: '观众' };
  const onlineStatus = $('online-status'), roomWait = $('room-wait');

  function openOnlineModal(open = true) {
    if (open && replay) return false;
    dismissAssist();
    show(onlineModal, open);
    $('btn-online').setAttribute('aria-expanded', String(open));
    if (open) $('btn-online-close').focus();
    return open;
  }

  function getOnlineState() {
    return { connected: !!room, status: connecting ? 'connecting' : 'disconnected', ...(room ?? {}),
      ...net?.getState?.() };
  }

  function shareUrl() {
    const url = new URL(location.href);
    url.searchParams.delete('challenge');
    url.searchParams.set('room', room.roomId);
    return url.href;
  }

  async function copyRoom() {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(shareUrl());
      onlineStatus.textContent = '邀请链接已复制';
      if (onlineModal.hidden) announce(onlineStatus.textContent);
    } catch {
      openOnlineModal();
      $('room-url').select();
      onlineStatus.textContent = '请选择并复制上方邀请链接';
    }
  }

  function queued() {
    const list = room?.challengerQueue ?? room?.coinQueue ?? [];
    return list.some(entry => (entry.clientId ?? entry.id) === room?.clientId);
  }

  function renderRoom() {
    show($('room-pill'), !!room);
    show($('lobby-options'), !room);
    show($('lobby-connected'), !!room);
    updateCrazyButton();
    if (!room) return;
    const spectator = room.role === 'spectator';
    $('room-code').textContent = room.roomId;
    $('room-role').textContent = roleLabels[room.role];
    $('room-spectators').textContent = '观众 ' + (room.spectatorCount ?? 0);
    $('room-url').value = shareUrl();
    $('room-summary').textContent = '房间 ' + room.roomId + ' · ' + roleLabels[room.role];
    show($('btn-coin-queue'), spectator);
    show($('spectator-tools'), spectator);
    $('btn-coin-queue').textContent = queued() ? '退出排队' : '压硬币排队';
    const filled = roomReady();
    if (filled) {
      clearInterval(matchTimer);
      matchTimer = null;
    }
    if (!matchTimer) roomWait.textContent = room.aiBackfill ? '电脑补位' : filled ? '' : '等待对手';
    hudKey = null;
    updateHUD();
  }

  function receiveRoom(state) {
    if (!state?.roomId || !roleLabels[state.role]) return;
    const prevRoom = room;
    const first = !room || room.roomId !== state.roomId;
    if (first) {
      previousMode = rules.getState().mode;
      previousVariant = rules.getState().variant;
      previousPartyMode = !!rules.isPartyMode?.();
      if (state.role !== 'player1') setPartyMode(false);
      chat.setRoomAvailable(true);
    }
    if (!first && (state.spectatorCount > room.spectatorCount || state.players?.player1?.id !== room.players?.player1?.id ||
        state.players?.player2?.id !== room.players?.player2?.id)) syncUntil = performance.now() + 450;
    room = { ...state, activeTurn: state.activeTurn ?? 0 };
    const promoted = !first && prevRoom?.role === 'spectator' && (state.role === 'player1' || state.role === 'player2');
    const kothRotated = !first && rules.getState().gameOver && !state.lastShotResult &&
      (promoted || (state.players?.player2?.id && state.players.player2.id !== prevRoom?.players?.player2?.id));
    if (first || kothRotated || (state.variant && state.variant !== physics.getVariant())) {
      reset(GAME_MODES.PVP, state.variant === 'snooker' ? 'snooker' : '8ball');
      openOnlineModal(false);
      if (first && state.lastShotResult) receiveResult(state.lastShotResult, true);
    }
    if (promoted) announce('轮到你上台攻擂！');
    if (!computerTurn(rules.getState())) ai = null;
    if (ownsTurn(rules.getState())) controls.applyRemoteAim(null);
    controls.setInputLocked(inputBlocked(rules.getState()));
    renderRoom();
    lobbyUI.updateRoomState({ ...net?.getState?.(), ...state, connected: true, status: 'connected' });
  }

  function disconnectOnline() {
    const client = net, wasPlaying = !!room;
    clearInterval(matchTimer);
    matchTimer = null;
    net = room = null;
    connecting = false;
    client?.disconnect?.();
    chat.resetChat();
    renderRoom();
    lobbyUI.updateRoomState({ connected: false, status: 'disconnected' });
    onlineStatus.textContent = '';
    openOnlineModal(false);
    if (wasPlaying) {
      const url = new URL(location.href);
      url.searchParams.delete('room');
      window.history.replaceState(null, '', url);
      setPartyMode(previousPartyMode);
      reset(previousMode, previousVariant);
      announce('已断开连接');
    }
  }

  function receiveAim(aim) {
    if (!room || ownsTurn(rules.getState()) || onlineShot || replay || aim?.fromRole === room.role) return;
    if (aim?.board) receiveResult(aim.board);
    const s = rules.getState();
    if (typeof aim?.partyMode === 'boolean' && aim.partyMode !== s.partyMode) setPartyMode(aim.partyMode);
    if (s.ballInHand && aim?.cuePos && physics.placeCueBall(aim.cuePos.x, aim.cuePos.z, s.kitchenOnly, s.dZoneOnly)) {
      rules.consumeBallInHand();
    }
    controls.applyRemoteAim(aim);
  }

  function receiveCommit(shot) {
    if (!room || !shot || onlineShot || shot.fromRole === room.role || shot.fromRole === 'spectator' ||
        ![shot.angle, shot.power, shot.spinX, shot.spinY].every(Number.isFinite)) return;
    stopReplay();
    dismissAssist();
    assist = ai = celebration = pendingCelebration = null;
    const state = rules.getState();
    if (state.ballInHand && shot.cuePos &&
        physics.placeCueBall(shot.cuePos.x, shot.cuePos.z, state.kitchenOnly, state.dZoneOnly)) rules.consumeBallInHand();
    if (state.activePartyCard?.id !== shot.partyCardId) syncPartyCard(shot.partyCardId, shot.goldenPocketIndex);
    onlineShot = { shotId: shot.shotId, remote: true };
    controls.setInputLocked(true);
    controls.applyRemoteAim(shot);
    const power = clamp(shot.power, 0.05, 1);
    controls.setAimAngle(shot.angle, { power01: power, spinX: shot.spinX, spinY: shot.spinY });
    controls.setElevation(shot.elevationDeg ?? 0);
    controls.triggerCueStrikeAnim(power, () => hit(shot.angle, power, shot.spinX, shot.spinY,
      shot.elevationDeg ?? 0, { remote: true, cueId: shot.cueId, chalkLevel: shot.chalkLevel,
        forceMiscue: shot.miscue }), true);
  }

  function roomSnapshot(state) {
    return { balls: physics.exportState().balls, rulesSnapshot: { ...state, historyRows, coatings, hype, streak },
      nextTurn: state.currentPlayer - 1 };
  }

  function publishShotResult(telemetry, outcome) {
    // A compact record of scoring inputs lets a late spectator rebuild the
    // engine's private groups, red-ball set and break without replaying physics.
    historyRows.push([telemetry.firstContactBallId, telemetry.pocketedIds, +telemetry.cushionHit,
      +telemetry.cueScratched, outcome.goldenPocketHit ? rulesBefore.activePartyCard?.goldenPocketIndex : null]);
    const result = roomSnapshot(rules.getState());
    net?.sendShotResult?.({ shotId: onlineShot.shotId, ...result });
    room.activeTurn = result.nextTurn;
    onlineShot = null;
  }

  function receiveResult(result, restored = false) {
    if (!room || !result || result.fromRole === room.role || result.fromRole === 'spectator' ||
        (onlineShot && onlineShot.shotId !== result.shotId)) return;
    const data = result.rulesSnapshot;
    if (result.rematch && data?.shotCount === 0 && rules.getState().gameOver) {
      room.activeTurn = 0;
      reset(GAME_MODES.PVP, physics.getVariant());
      return;
    }
    if (!data || !Array.isArray(result.balls) || !Number.isInteger(data.shotCount) ||
        data.shotCount <= rules.getState().shotCount) return;
    const telemetry = physics.getShotTelemetry();
    if (!physics.loadCustomState?.(physics.getVariant(), result.balls)) return;
    stopReplay();
    inFlight = false;
    onlineShot = ai = null;
    const rows = data.historyRows;
    if (Array.isArray(rows) && rows.length === data.shotCount &&
        rows.every(row => Array.isArray(row) && Array.isArray(row[1]))) {
      for (let i = rules.getState().shotCount; i < rows.length; i++) {
        const [firstContactBallId, pocketedIds, cushionHit, cueScratched, golden] = rows[i];
        if (Number.isInteger(golden)) rules.setActivePartyCard?.({ id: 'golden_pocket', goldenPocketIndex: golden });
        rules.evaluateShot({ firstContactBallId, pocketedIds, cushionHit, cueScratched,
          pocketedDetails: pocketedIds.map(ballId => ({ ballId, pocketId: golden })) });
      }
      historyRows = rows;
    } else {
      rules.evaluateShot(telemetry, result.balls);
    }
    controls.syncForNewTurn();
    room.activeTurn = result.nextTurn ?? data.currentPlayer - 1;
    for (const n of [1, 2]) {
      if (Number.isFinite(data.coatings?.[n])) coatings[n] = clamp(data.coatings[n], 0, 1);
    }
    if (Number.isFinite(data.hype) && Number.isFinite(data.streak)) setHype(data.hype, data.streak);
    if (data.gameOver || streak >= 3 || (data.currentBreak >= 50 && rulesBefore?.currentBreak < 50)) {
      pendingCelebration = data.gameOver ? 'hug' : 'kiss';
    }
    finishMatch(rules.getState(), restored);
    setPartyMode(data.partyMode);
    syncPartyCard(data.activePartyCard?.id, data.activePartyCard?.goldenPocketIndex);
    controls.setInputLocked(inputBlocked(rules.getState()));
    hudKey = null;
    updateHUD();
    announce(data.foulMessage || data.turnMessage, !!data.foulMessage);
  }

  function receiveNudge({ kind }) {
    if (kind === 'cheer') {
      audio.playCrowdCheer();
      triggerEmote('clap', true);
    } else if (kind === 'chalk_gift') handleBarEvent(sceneApi.barEvents?.triggerChalkGift?.());
    else if (kind === 'distract' && distractions.checked) triggerSightlineBlock();
  }

  function receiveTakeover({ slot, roomState }) {
    if (!room) return;
    const players = { ...(roomState?.players ?? room.players) };
    players[slot] = { ...players[slot], isAI: true };
    receiveRoom({ ...room, ...roomState, role: room.role, clientId: room.clientId, aiBackfill: true, players });
    if (onlineShot?.remote && ownsTurn(rules.getState())) {
      onlineShot.remote = false;
      if (!inFlight) finishShot();
    }
    announce('电脑已补位，比赛继续');
  }

  async function connectOnline(action, name, code) {
    if (connecting || room) return false;
    code = String(code ?? '').trim().toUpperCase();
    if (action === 'join' && !/^[A-Z0-9]{4}$/.test(code)) {
      onlineStatus.textContent = '请输入 4 位字母或数字房间码';
      return false;
    }
    connecting = true;
    onlineStatus.textContent = '正在连接…';
    $('lobby-options').inert = true;
    let client;
    try {
      client = net = createNetClient({
        onChatHistory: chat.onChatHistory,
        onChat: message => {
          chat.onChat(message, room?.clientId);
          if (message && message.danmaku !== false) {
            danmaku.emit(message.text, {
              color: message.color,
              author: message.nickname,
              tier: message.tier,
              role: message.role,
            });
          }
        },
        onDanmakuEvent: receiveDanmakuEvent,
        onCrazyDanmaku: msg => {
          const isTarget = !!room && (
            (room.role === 'player1' && msg.fromRole === 'player2') ||
            (room.role === 'player2' && msg.fromRole === 'player1')
          );
          danmaku.triggerCrazyDanmakuStorm({ isTarget, fromName: msg.fromName });
          if (isTarget) {
            crazySway = { elapsed: 0, duration: 4.0 };
            announce('对手向你释放了疯狂弹幕！');
          } else if (room && msg.fromRole === room.role) {
            announce('已向对手释放疯狂弹幕！');
          } else {
            announce((msg.fromName || '选手') + ' 释放了疯狂弹幕！');
          }
        },
        onError: msg => {
          if (msg?.message) announce(msg.message, true);
        },
        onRematch: () => {
          if (room) {
            room.crazyUsed = { player1: false, player2: false };
            updateCrazyButton();
          }
        },
        onRoomState: receiveRoom, onAimSync: receiveAim, onShotCommit: receiveCommit, onShotResult: receiveResult,
        onEmote: msg => triggerEmote(msg.emoteId, true), onSpectatorNudge: receiveNudge, onAITakeover: receiveTakeover,
        onStatusChange: status => {
          if (client === net && room && ['disconnected', 'closed', 'error'].includes(status?.status ?? status)) {
            disconnectOnline();
          }
        }
      });
      const { nickname, avatar, points, tier, username } = profiles.getProfile();
      const options = { name: String(name || $('online-name').value).trim().slice(0, 16) || nickname,
        variant: physics.getVariant(), avatar, points, tier: tier.label, username };
      // Use the full join payload for quick matches too. The visible countdown
      // below owns the single AI backfill request.
      const result = await (action === 'join' ? client.joinRoom(code, options) : client.createRoom(options));
      if (client !== net) return false;
      if (!room) receiveRoom({ ...client.getState?.(), ...result });
      if (!room) throw new Error('Room unavailable');
      onlineStatus.textContent = '';
      if (action === 'create') await copyRoom();
      if (action === 'quick' && !room.players?.player2 && !room.aiBackfill) {
        const end = performance.now() + 10000;
        const countdown = () => {
          const seconds = Math.max(0, Math.ceil((end - performance.now()) / 1000));
          roomWait.textContent = seconds ? '匹配中 ' + seconds + ' 秒' : '等待电脑补位';
          if (!seconds) {
            clearInterval(matchTimer);
            matchTimer = null;
            if (client === net && !roomReady()) client.requestAITakeover();
          }
        };
        matchTimer = setInterval(countdown, 250);
        countdown();
      }
      return result;
    } catch {
      if (client && client !== net) return false;
      disconnectOnline();
      openOnlineModal();
      onlineStatus.textContent = '无法连接房间，请检查网络或联机服务后重试。';
      return false;
    } finally {
      connecting = false;
      $('lobby-options').inert = false;
    }
  }

  const createOnlineRoom = name => connectOnline('create', name);
  const joinOnlineRoom = (roomId, name) => connectOnline('join', name, roomId);
  const lobbyUI = createLobbyUI({
    getProfile: () => {
      const p = profiles.getProfile();
      return { ...p, name: p.nickname };
    },
    getVariant: () => physics.getVariant(),
    onJoinRoom: async (roomId, opts = {}) => {
      if (room && room.roomId === roomId) {
        if (opts.autoQueue && room.role === 'spectator') net?.sendQueueJoin?.();
        return;
      }
      if (room) disconnectOnline();
      const joined = await joinOnlineRoom(roomId);
      if (joined && opts.autoQueue && room?.role === 'spectator') {
        net?.sendQueueJoin?.();
        announce('已进入观战并加入攻擂队列');
      } else if (joined && opts.spectate && room?.role === 'spectator') {
        announce('已进入房间观战');
      }
    },
    onStartQuickAIMatch: variant => {
      if (room) disconnectOnline();
      reset(GAME_MODES.AI, variant || physics.getVariant());
    },
    onSelectCamera: mode => {
      const targetMode = mode === 'top' ? CAMERA_MODES.TOP : mode === 'free' ? CAMERA_MODES.FREE : CAMERA_MODES.FPV;
      setCamera(targetMode);
    },
    onQueueToggle: wantJoin => {
      if (!room || !net) return;
      if (wantJoin) net.sendQueueJoin();
      else net.sendQueueLeave();
    },
    onShowToast: message => announce(message),
  });
  lobbyUI.refreshConfig();
  if ($('btn-lobby')) {
    $('btn-lobby').onclick = () => {
      if (replay) return;
      dismissAssist();
      lobbyUI.open();
    };
  }
  $('btn-online').onclick = () => openOnlineModal();
  $('btn-online-close').onclick = () => openOnlineModal(false);
  onlineModal.onclick = e => { if (e.target === onlineModal) openOnlineModal(false); };
  $('btn-create-room').onclick = () => createOnlineRoom();
  if ($('btn-online-quick-match')) $('btn-online-quick-match').onclick = () => connectOnline('quick');
  $('join-room').onsubmit = e => {
    e.preventDefault();
    joinOnlineRoom($('online-code').value);
  };
  $('room-code').onclick = $('btn-copy-room').onclick = copyRoom;
  $('btn-coin-queue').onclick = () => net?.toggleCoinQueue?.(!queued());
  $('btn-disconnect').onclick = $('btn-leave-room').onclick = disconnectOnline;
  for (const button of document.querySelectorAll('[data-nudge]')) {
    button.onclick = () => {
      net?.sendSpectatorNudge?.(button.dataset.nudge);
      openOnlineModal(false);
    };
  }

  function setVariant(variant) {
    return reset(rules.getState().mode, variant);
  }

  function setDifficulty(difficulty) {
    if (!Object.hasOwn(AI_DIFFICULTY_PROFILES, difficulty)) return false;
    rules.setDifficulty(difficulty);
    ai = null;
    updateHUD();
    return true;
  }

  function setCamera(mode) {
    if (!Object.values(CAMERA_MODES).includes(mode)) return false;
    controls.setCameraMode(mode);
    $('camera-label').textContent = cameraNames[mode];
    const bar = $('spectator-cam-bar');
    if (bar) {
      const mapped = mode === CAMERA_MODES.AIM ? CAMERA_MODES.FPV : mode;
      for (const btn of bar.querySelectorAll('button[data-cam]')) {
        btn.setAttribute('aria-pressed', String(btn.dataset.cam === mapped));
      }
    }
    return true;
  }

  function setCue(id) {
    if (!controls.setCue(id)) return false;
    $('cue-label').textContent = getCueById(id).name;
    for (const item of $('cue-list').children) item.setAttribute('aria-pressed', String(item.dataset.id === id));
    show(cuePanel, false);
    return true;
  }

  for (const cue of CUES) {
    const item = document.createElement('button');
    item.className = 'cue-choice';
    item.dataset.id = cue.id;
    const stats = { 力度: cue.maxSpeed / 7.8, 瞄准: cue.aimLength / 2.4,
      加塞: cue.spinControl / 1.15, 稳定: 0.45 / cue.swayFactor };
    for (const [key, color] of Object.entries(cue.style)) item.style.setProperty('--' + key, color);
    item.innerHTML = '<strong>' + cue.name + '</strong><small>' + cue.tag + '</small>' +
      '<i class="cue-preview"></i><span class="cue-stats">' + Object.entries(stats).map(([name, value]) =>
        '<span>' + name + '<meter min="0" max="1" value="' + value + '"></meter></span>').join('') + '</span>';
    item.onclick = () => setCue(cue.id);
    $('cue-list').append(item);
  }

  function updateAudioButton() {
    const button = $('btn-audio');
    button.setAttribute('aria-pressed', String(!audio.isMuted()));
    button.title = audio.isMuted() ? '开启所有声音' : '静音';
    button.setAttribute('aria-label', button.title);
  }
  $('btn-audio').onclick = () => {
    audio.setMuted(!audio.isMuted());
    if (!audio.isMuted()) audio.unlock();
    updateAudioButton();
  };
  const bgmButton = $('btn-bgm'), trackSelect = $('bgm-track-select'), volume = $('bgm-volume');
  for (const { id, name } of audio.BGM_TRACKS) trackSelect.add(new Option(name, id));
  function setBgmEnabled(on) {
    const enabled = audio.setBgmEnabled(on);
    bgmButton.setAttribute('aria-pressed', String(enabled));
    bgmButton.title = enabled ? '关闭背景音乐与环境音' : '开启背景音乐与环境音';
    return enabled;
  }
  function setBgmTrack(indexOrId) {
    if (!audio.setBgmTrack(indexOrId)) return false;
    trackSelect.selectedIndex = audio.getBgmTrack();
    return true;
  }
  bgmButton.onclick = () => setBgmEnabled(!audio.isBgmEnabled());
  trackSelect.onchange = () => {
    setBgmTrack(trackSelect.value);
    trackSelect.blur();
  };
  volume.value = Math.round(audio.getBgmVolume() * 100);
  volume.oninput = () => {
    audio.setBgmVolume(volume.valueAsNumber / 100);
    volume.style.setProperty('--progress', volume.value + '%');
    volume.title = '背景音量 ' + volume.value + '%';
    volume.setAttribute('aria-valuetext', volume.value + '%');
  };
  volume.oninput();
  setBgmEnabled(audio.isBgmEnabled());
  $('btn-camera').onclick = () => {
    const modes = [CAMERA_MODES.FPV, CAMERA_MODES.AIM, CAMERA_MODES.TOP, CAMERA_MODES.FREE];
    setCamera(modes[(modes.indexOf(controls.getCameraMode()) + 1) % modes.length]);
  };
  for (const [id, change] of [['variant-select', setVariant], ['mode-select', reset], ['difficulty-select', setDifficulty]]) {
    $(id).onchange = e => { change(e.target.value); e.target.blur(); };
  }
  $('btn-restart').onclick = $('btn-play-again').onclick = () => {
    if (!room) return reset(undefined, undefined, challenge);
    if (room.role === 'spectator') return disconnectOnline();
    if (!rules.getState().gameOver) return closeScorecard();
    // Send the fresh board through the same room snapshot channel as a turn.
    room.activeTurn = 0;
    reset(GAME_MODES.PVP, physics.getVariant());
    net.sendShotResult({ ...roomSnapshot(rules.getState()), rematch: true });
  };
  $('btn-replay').onclick = $('btn-final-replay').onclick = () => startReplay(highlight);
  $('btn-skip-replay').onclick = stopReplay;
  for (const [panel, open, close] of [[help, 'btn-help', 'btn-help-close'], [cuePanel, 'btn-cue', 'btn-cue-close'],
    [challengePanel, 'btn-challenge', 'btn-challenge-close']]) {
    $(open).onclick = () => {
      dismissAssist();
      if (panel === challengePanel) {
        $('challenge-url').hidden = true;
        $('challenge-status').textContent = '分享链接后，对方可以从相同的球位开始练习。';
      }
      show(panel, true);
      $(close).focus();
    };
    $(close).onclick = () => show(panel, false);
    panel.onclick = e => { if (e.target === panel) show(panel, false); };
  }
  let lastLobbyEscapeAt = -Infinity;
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !$('lobby-modal').hidden) lastLobbyEscapeAt = performance.now();
  }, true);
  window.addEventListener('keydown', e => {
    if (editingField(e) && e.key !== 'Escape') return;
    const fullscreenKey = e.code === 'KeyF' || (!e.code && e.key?.toLowerCase() === 'f');
    if (fullscreenKey && !e.altKey && !e.ctrlKey && !e.metaKey && !e.defaultPrevented) {
      e.preventDefault();
      if (!e.repeat) toggleFullscreen();
    } else if (replay && (e.code === 'Space' || e.key === 'Escape')) {
      e.preventDefault();
      if (!e.repeat) stopReplay();
    } else if (e.key === 'Escape' && !e.isComposing) {
      if (!$('lobby-modal').hidden || performance.now() - lastLobbyEscapeAt < 50) return;
      if (!$('account-modal').hidden) return accounts.closeAccountModal();
      if (!$('leaderboard-modal').hidden) return accounts.closeLeaderboard();
      if (!gameover.hidden) return closeScorecard();
      if (!$('chat-panel').hidden) return chat.closeChat();
      if (document.documentElement.classList.contains('pseudo-fullscreen')) return toggleFullscreen();
      dismissAssist();
      openOnlineModal(false);
      show(help, false);
      show(cuePanel, false);
      show(challengePanel, false);
    }
  });

  function getState() {
    const state = rules.getState();
    return structuredClone({
      ...state, rules: state, balls: physics.getBallStates(), telemetry: physics.getShotTelemetry(),
      moving: physics.isMoving(), inFlight, aim: controls.getAimState(), cueId: controls.getCueId(),
      cameraMode: controls.getCameraMode(), fpZoom: controls.getFpZoom(), muted: audio.isMuted(), replaying: !!replay,
      chalkLevel: getChalkLevel(), bio: controls.getBioState(), hype, streak, spotlight,
      distractionsEnabled: distractions.checked, obstacles: physics.getObstacles?.() ?? [],
      assistOffered: !!offer, assistPersona: assist?.plan.persona ?? null,
      celebration: celebration?.mode ?? null, shaking: !!shake,
      recordedFrames: lastShotFrames.length, highlight: highlight?.label ?? null, pocketEvents
    });
  }

  function shoot(angleRad, power01, spinX = 0, spinY = 0) {
    const state = rules.getState();
    const { striking, chalking } = controls.getAimState();
    if (replay || inFlight || physics.isMoving() || striking || chalking || state.gameOver ||
        state.ballInHand || inputBlocked(state) || ![angleRad, power01, spinX, spinY].every(Number.isFinite)) return false;
    dismissAssist();
    controls.setAimAngle(angleRad, { power01, spinX, spinY });
    const aim = controls.getAimState();
    const result = controls.triggerCueStrikeAnim(aim.power01,
      () => hit(aim.angleRad, aim.power01, aim.spinX, aim.spinY, aim.elevationDeg), true);
    controls.update(0);
    updateHUD();
    return result;
  }

  function stepPhysics(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError('Invalid time interval');
    const elapsed = seconds;
    while (seconds > 1e-9) {
      const dt = Math.min(seconds, 1 / sampleRate);
      advance(dt);
      seconds -= dt;
    }
    draw(elapsed);
    return getState();
  }

  updateAudioButton();
  setCue(controls.getCueId());
  setCamera(CAMERA_MODES.AIM);
  const code = new URL(location.href).searchParams.get('challenge');
  if (code === null) reset(GAME_MODES.AI);
  else if (!loadChallengePreset(code)) {
    const layout = decodeChallenge(code);
    if (!layout || !reset(GAME_MODES.PRACTICE, layout.variant, layout)) {
      reset(GAME_MODES.AI);
      announce('挑战码无效，已重新开局', true);
    }
  }
  Object.assign(window.__game, {
    ...accounts, ...gyro, toggleFullscreen, getProfile: profiles.getProfile,
    openChat: chat.openChat, closeChat: chat.closeChat, sendChat: chat.sendChat,
    getChatMessages: chat.getChatMessages, getGlobalMessages: chat.getGlobalMessages,
    setChatChannel: chat.setChannel, triggerCrazyDanmaku,
    getLastShotAnalysis: () => structuredClone(lastAnalysis), showScorecardDemo,
    ready: true, getState, shoot, stepPhysics, setMode: reset, setVariant, setDifficulty, setCue, setCamera,
    reset: () => reset(), triggerReplay: () => startReplay(highlight), skipReplay: stopReplay,
    isReplaying: () => !!replay, getPatronCount: () => sceneApi.getPatronCount?.() ?? 0,
    getChalkLevel, setChalkLevel, chalkCue: controls.triggerChalk, getBioState: controls.getBioState,
    setElevation: controls.setElevation, getElevation: controls.getElevation,
    getFpZoom: controls.getFpZoom, setFpZoom: controls.setFpZoom,
    getAudioStatus: audio.getAudioStatus, setBgmEnabled, setBgmTrack,
    loadChallengePreset, getChallengeUrl, triggerDance, triggerDistraction, triggerEmote,
    triggerAssistOffer, acceptAssist, triggerWomanCelebration, triggerGlassSlam, triggerSightlineBlock,
    triggerSpotlightSweep, loadBottleChallenge, setPartyMode, drawPartyCard,
    getActivePartyCard: () => rules.getActivePartyCard?.() ?? null,
    openOnlineModal, createOnlineRoom, joinOnlineRoom, getOnlineState,
    danmaku, lobbyUI, openLobby: () => lobbyUI.open(), closeLobby: () => lobbyUI.close(),
    apiLobby, apiPublicConfig,
    getTableSpec, getHype: () => hype, isSpotlightActive: () => spotlight
  });
  show($('loading-overlay'), false);
  const autoRoom = new URL(location.href).searchParams.get('room');
  if (/^[a-z0-9]{4}$/i.test(autoRoom ?? '')) joinOnlineRoom(autoRoom);
  let previous = performance.now();
  function frame(now) {
    const dt = clamp((now - previous) / 1000, 0, 0.1);
    previous = now;
    advance(dt);
    draw(dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

init().catch(error => {
  $('loading-overlay').textContent = '初始化失败 · ' + error.message;
  console.error(error);
});
