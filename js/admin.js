// Standalone admin dashboard client. ES module, no build step, no external dependencies.

const TOKEN_KEY = 'pool_admin_token';
const LOCAL_API_BASE = 'http://127.0.0.1:8787';
const REFRESH_MS = 15000;
const PAGE_SIZE = 50;

const $ = id => document.getElementById(id);

const gate = $('admin-login-gate');
const app = $('admin-app');
const loginForm = $('admin-login-form');
const loginInput = $('admin-token-input');
const loginBtn = $('admin-login-btn');
const loginError = $('admin-login-error');
const statusEl = $('admin-status');
const autoRefreshEl = $('admin-autorefresh');
const refreshBtn = $('admin-refresh-btn');
const logoutBtn = $('admin-logout-btn');
const searchInput = $('user-search');
const configForm = $('config-form');
const clearChatBtn = $('btn-clear-global-chat');
const clearChatStatus = $('clear-chat-status');
const toastEl = $('admin-toast');

const beijingFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
  hour12: false,
});
const beijingTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
  hour12: false,
});

const state = {
  filter: 'all',
  query: '',
  refreshTimer: null,
  searchTimer: null,
  toastTimer: null,
  refreshing: false,
  loggedIn: false,
  configDirty: false,
};

// Same resolution strategy as js/net.js: ?api= > local dev server > same origin.
export function resolveApiBase(search = globalThis.location?.search ?? '', hostname = globalThis.location?.hostname ?? '') {
  const forced = new URLSearchParams(search).get('api');
  if (forced) return forced.replace(/\/+$/, '');
  if (hostname === '127.0.0.1' || hostname === 'localhost') return LOCAL_API_BASE;
  return globalThis.location?.origin ?? '';
}

function getToken() {
  try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
}

function setToken(token) {
  try { sessionStorage.setItem(TOKEN_KEY, token); } catch { /* storage unavailable */ }
}

function clearToken() {
  try { sessionStorage.removeItem(TOKEN_KEY); } catch { /* storage unavailable */ }
}

class AdminError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.status = status;
  }
}

async function adminFetch(path, { method = 'GET', body, token, skipUnauthorized = false } = {}) {
  const authToken = token ?? getToken();
  const headers = { Authorization: `Bearer ${authToken}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(`${resolveApiBase()}${path}`, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new AdminError('无法连接到后台服务，请检查网络或服务地址。', 0);
  }
  let data = null;
  try { data = await response.json(); } catch { /* non-JSON error body */ }
  if (response.status === 401) {
    if (!skipUnauthorized) onUnauthorized();
    throw new AdminError('登录已失效，请重新输入管理口令。', 401);
  }
  if (!response.ok) {
    throw new AdminError(data?.error || `请求失败 (${response.status})`, response.status);
  }
  return data;
}

function showToast(message, kind = '') {
  toastEl.textContent = message;
  toastEl.className = `toast show ${kind}`.trim();
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => { toastEl.className = 'toast'; }, 3600);
}

function setStatus(text) {
  statusEl.textContent = text;
}

function formatBeijing(value) {
  if (value === null || value === undefined || value === '') return '—';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : beijingFormatter.format(date);
}

function formatBeijingShort(value) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : beijingTimeFormatter.format(date);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function cell(text, className = '') {
  const td = el('td', className, text ?? '—');
  return td;
}

function emptyRow(colspan, message) {
  const tr = el('tr');
  const td = el('td', 'empty', message);
  td.colSpan = colspan;
  tr.append(td);
  return tr;
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString('zh-CN') : '0';
}

const VARIANTS = { '8ball': '美式8球', snooker: '斯诺克' };
const MODES = { online: '联机', pvp: '联机', ai: '人机' };
const DEVICES = { desktop: 'PC', mobile: '手机' };
const labelFor = (map, value) => map[value] || (value ? String(value) : '—');

function playerName(player) {
  if (player && typeof player === 'object') return player.name || '—';
  return player ? String(player) : '—';
}

function showGate(message = '') {
  stopAutoRefresh();
  state.loggedIn = false;
  state.configDirty = false;
  app.hidden = true;
  gate.hidden = false;
  loginError.textContent = message;
  loginInput.value = '';
  loginInput.focus();
}

function onUnauthorized() {
  clearToken();
  showGate('登录已失效，请重新输入管理口令。');
}

function enterApp() {
  state.loggedIn = true;
  gate.hidden = true;
  app.hidden = false;
  loginError.textContent = '';
  loginInput.value = '';
  startAutoRefresh();
  refreshAll();
}

function startAutoRefresh() {
  stopAutoRefresh();
  if (autoRefreshEl.checked) {
    state.refreshTimer = setInterval(() => { if (state.loggedIn) refreshAll(true); }, REFRESH_MS);
  }
}

function stopAutoRefresh() {
  clearInterval(state.refreshTimer);
  state.refreshTimer = null;
}

// ---------- Login ----------
loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  const token = loginInput.value.trim();
  if (!token) {
    loginError.textContent = '请输入管理口令。';
    loginInput.focus();
    return;
  }
  loginError.textContent = '';
  loginBtn.disabled = true;
  loginBtn.textContent = '登录中…';
  try {
    await adminFetch('/api/admin/overview', { token, skipUnauthorized: true });
    setToken(token);
    enterApp();
  } catch (err) {
    if (err.status === 401) loginError.textContent = '管理口令错误，请重新输入。';
    else if (err.status === 503) loginError.textContent = '管理服务暂不可用（ADMIN_TOKEN 未配置或服务异常），请稍后重试。';
    else loginError.textContent = '登录失败，请检查网络或后台服务地址。';
    loginInput.select();
  } finally {
    loginBtn.disabled = false;
    loginBtn.textContent = '登录后台';
  }
});

logoutBtn.addEventListener('click', () => {
  clearToken();
  showGate('');
});

autoRefreshEl.addEventListener('change', startAutoRefresh);
refreshBtn.addEventListener('click', () => refreshAll(false, true));

// ---------- Data loading ----------
async function refreshAll(silent = false, announce = false) {
  if (!state.loggedIn || state.refreshing) return;
  state.refreshing = true;
  if (!silent) setStatus('正在刷新…');
  try {
    const results = await Promise.allSettled([loadOverview(), loadUsers(), loadMatches()]);
    if (results.some(r => r.status === 'rejected' && r.reason?.status === 401)) return;
    setStatus(`已更新 · ${formatBeijingShort(Date.now())}（北京时间）`);
    if (announce) showToast('数据已刷新', 'success');
  } finally {
    state.refreshing = false;
  }
}

function renderKpis(data) {
  $('kpi-online').textContent = num(data.onlineCount);
  $('kpi-rooms').textContent = num(data.activeRooms);
  $('kpi-spectators').textContent = num(data.totalSpectators);
  $('kpi-registered').textContent = num(data.totalRegistered);
  $('kpi-guests').textContent = num(data.totalGuests);
  $('kpi-today-new').textContent = num((Number(data.todayNewUsers) || 0) + (Number(data.todayNewGuests) || 0));
  $('kpi-dau').textContent = num(data.todayDau);
  $('kpi-today-matches').textContent = num(data.todayMatches);
  $('kpi-total-matches').textContent = num(data.totalMatches);

  const devices = data.deviceBreakdown || {};
  const desktop = Number(devices.desktop) || 0;
  const mobile = Number(devices.mobile) || 0;
  const total = desktop + mobile;
  const pcPct = total ? Math.round(desktop / total * 100) : 0;
  $('kpi-device').textContent = total ? `${pcPct}% : ${100 - pcPct}%` : '—';
  $('kpi-device-detail').textContent = `PC ${num(desktop)} / 手机 ${num(mobile)}`;
  const bar = $('kpi-device-bar');
  bar.firstElementChild.style.width = `${pcPct}%`;
  bar.lastElementChild.style.width = `${total ? 100 - pcPct : 0}%`;

  renderTrend(Array.isArray(data.dailyTrend) ? data.dailyTrend : []);
  renderRooms(Array.isArray(data.rooms) ? data.rooms : []);
  if (!state.configDirty) fillConfig(data.config);
}

function renderTrend(rows) {
  const tbody = $('trend-body');
  if (!rows.length) {
    tbody.replaceChildren(emptyRow(6, '暂无趋势数据'));
    return;
  }
  const maxMatches = Math.max(1, ...rows.map(r => Number(r.matchesPlayed) || 0));
  const trList = rows.map(day => {
    const tr = el('tr');
    const date = String(day.date || '');
    const matches = Number(day.matchesPlayed) || 0;
    tr.append(
      cell(date.length >= 10 ? date.slice(5) : date, 'mono'),
      cell(num(day.dau), 'mono'),
      cell(num((Number(day.newUsers) || 0) + (Number(day.newGuests) || 0)), 'mono'),
      cell(num(matches), 'mono'),
      cell(num(day.peakOnline), 'mono'),
    );
    const barCell = el('td', 'trend-bar-cell');
    const wrap = el('div', 'trend-bar');
    const track = el('div', 'trend-bar-track');
    const fill = el('div', 'trend-bar-fill');
    fill.style.width = `${Math.round(matches / maxMatches * 100)}%`;
    track.append(fill);
    wrap.append(track, el('span', 'trend-bar-num', num(matches)));
    barCell.append(wrap);
    tr.append(barCell);
    return tr;
  });
  tbody.replaceChildren(...trList);
}

function renderRooms(rooms) {
  const tbody = $('rooms-body');
  $('rooms-count').textContent = `${rooms.length} 桌`;
  if (!rooms.length) {
    tbody.replaceChildren(emptyRow(6, '暂无活跃桌台'));
    return;
  }
  const rows = rooms.map(room => {
    const tr = el('tr');
    const roomId = String(room.roomId ?? '');
    tr.append(
      cell(roomId || '—', 'mono gold-text'),
      cell(labelFor(VARIANTS, room.variant)),
      cell(`${playerName(room.player1)}  vs  ${playerName(room.player2)}`),
      cell(num(room.winStreak), 'mono'),
      cell(`${num(room.spectators)} / ${num(room.queueCount)}`, 'mono'),
    );
    const action = el('td');
    const btn = el('button', 'btn btn-danger btn-xs', '移除');
    btn.type = 'button';
    btn.disabled = !roomId;
    btn.addEventListener('click', () => closeRoom(roomId, btn));
    action.append(btn);
    tr.append(action);
    return tr;
  });
  tbody.replaceChildren(...rows);
}

function renderUsers(users) {
  const tbody = $('users-body');
  $('users-count').textContent = `共 ${users.length} 条`;
  if (!users.length) {
    tbody.replaceChildren(emptyRow(7, '暂无匹配用户'));
    return;
  }
  const rows = users.map(user => {
    const id = String(user.id ?? '');
    const tr = el('tr');

    const nameCell = el('td');
    nameCell.append(el('span', 'user-main', user.nickname || user.username || '—'));
    if (user.username && user.nickname && user.username !== user.nickname) {
      nameCell.append(el('span', 'user-sub', `@${user.username}`));
    }
    tr.append(nameCell);

    const typeCell = el('td');
    typeCell.append(el('span', user.isGuest ? 'badge badge-guest' : 'badge badge-gold', user.isGuest ? '游客' : '注册'));
    tr.append(typeCell);

    const tier = user.tierLabel || user.tier || '—';
    tr.append(cell(`${tier} · ${num(user.points)}`, 'mono'));
    tr.append(cell(`${num(user.wins)} / ${num(user.losses)}`, 'mono'));
    tr.append(cell(labelFor(DEVICES, user.device)));
    tr.append(cell(formatBeijing(user.lastSeenAt), 'mono'));

    const action = el('td');
    const btn = el('button', 'btn btn-danger btn-xs', '删除');
    btn.type = 'button';
    btn.disabled = !id;
    btn.addEventListener('click', () => deleteUser(user, btn));
    action.append(btn);
    tr.append(action);
    return tr;
  });
  tbody.replaceChildren(...rows);
}

function renderMatches(matches) {
  const tbody = $('matches-body');
  if (!matches.length) {
    tbody.replaceChildren(emptyRow(7, '暂无对局记录'));
    return;
  }
  const rows = matches.map(match => {
    const tr = el('tr');
    const mode = String(match.mode || '').toLowerCase();
    const won = match.won === true;
    const delta = Number(match.pointsAwarded) || 0;
    const players = match.playerName || '—';
    const opponent = match.opponentName ? ` vs ${match.opponentName}` : '';
    tr.append(
      cell(formatBeijing(match.ts), 'mono'),
      cell(labelFor(MODES, mode)),
      cell(labelFor(VARIANTS, match.variant)),
      cell(`${players}${opponent}`),
    );
    const resultCell = el('td');
    resultCell.append(el('span', won ? 'win' : 'loss', won ? '胜' : '负'));
    tr.append(resultCell);
    tr.append(cell(`+${num(delta)}`, 'positive'));
    tr.append(cell(num(match.maxBreak), 'mono'));
    return tr;
  });
  tbody.replaceChildren(...rows);
}

async function loadOverview() {
  const data = await adminFetch('/api/admin/overview');
  renderKpis(data || {});
  return data;
}

async function loadUsers() {
  const params = new URLSearchParams();
  if (state.filter !== 'all') params.set('filter', state.filter);
  if (state.query) params.set('q', state.query);
  const query = params.toString();
  const data = await adminFetch(`/api/admin/users${query ? `?${query}` : ''}`);
  renderUsers(Array.isArray(data?.users) ? data.users : []);
  return data;
}

async function loadMatches() {
  const data = await adminFetch(`/api/admin/matches?limit=${PAGE_SIZE}`);
  renderMatches(Array.isArray(data?.matches) ? data.matches : []);
  return data;
}

// ---------- Actions ----------
async function closeRoom(roomId, btn) {
  btn.disabled = true;
  try {
    await adminFetch('/api/admin/close-room', { method: 'POST', body: { roomId } });
    showToast(`已移除房间 ${roomId}`, 'success');
    await loadOverview();
  } catch (err) {
    if (err.status !== 401) showToast(err.message || '移除房间失败', 'error');
    btn.disabled = false;
  }
}

async function deleteUser(user, btn) {
  const name = user.nickname || user.username || user.id || '该用户';
  if (!window.confirm(`确定删除用户「${name}」吗？删除后无法恢复。`)) return;
  btn.disabled = true;
  try {
    await adminFetch('/api/admin/delete-user', { method: 'POST', body: { id: user.id } });
    showToast(`已删除用户「${name}」`, 'success');
    await Promise.allSettled([loadUsers(), loadOverview()]);
  } catch (err) {
    if (err.status !== 401) showToast(err.message || '删除用户失败', 'error');
    btn.disabled = false;
  }
}

function fillConfig(config) {
  const cfg = config || {};
  const event = cfg.event || {};
  $('config-announcement').value = cfg.announcement || '';
  $('config-event-active').checked = event.active === true;
  $('config-event-name').value = event.name || '';
  $('config-event-multiplier').value = String(event.multiplier ?? 1);
  state.configDirty = false;
}

configForm.addEventListener('input', () => { state.configDirty = true; });
configForm.addEventListener('change', () => { state.configDirty = true; });

configForm.addEventListener('submit', async event => {
  event.preventDefault();
  const saveBtn = $('config-save-btn');
  saveBtn.disabled = true;
  try {
    const data = await adminFetch('/api/admin/config', {
      method: 'POST',
      body: {
        announcement: $('config-announcement').value,
        event: {
          active: $('config-event-active').checked,
          name: $('config-event-name').value,
          multiplier: Number($('config-event-multiplier').value),
        },
      },
    });
    fillConfig(data?.config || data);
    showToast('公告与赛事配置已生效', 'success');
  } catch (err) {
    if (err.status !== 401) showToast(err.message || '保存失败，请重试', 'error');
  } finally {
    saveBtn.disabled = false;
  }
});

if (clearChatBtn) {
  clearChatBtn.addEventListener('click', async () => {
    if (!window.confirm('确定清空全服公屏聊天记录吗？此操作无法撤销。')) return;
    clearChatBtn.disabled = true;
    if (clearChatStatus) clearChatStatus.textContent = '正在清空…';
    try {
      await adminFetch('/api/admin/clear-chat', { method: 'POST', body: {} });
      if (clearChatStatus) clearChatStatus.textContent = `已于 ${formatBeijingShort(Date.now())} 清空`;
      showToast('已清空全服公屏聊天记录', 'success');
    } catch (err) {
      if (clearChatStatus) clearChatStatus.textContent = '清空失败';
      if (err.status !== 401) showToast(err.message || '清空公屏失败，请重试', 'error');
    } finally {
      clearChatBtn.disabled = false;
    }
  });
}

// ---------- Filters ----------
document.querySelectorAll('.filter-tabs .tab').forEach(tab => {
  tab.addEventListener('click', () => {
    if (state.filter === tab.dataset.filter) return;
    state.filter = tab.dataset.filter || 'all';
    document.querySelectorAll('.filter-tabs .tab').forEach(item => {
      const active = item === tab;
      item.classList.toggle('active', active);
      item.setAttribute('aria-selected', String(active));
    });
    loadUsers().catch(() => {});
  });
});

searchInput.addEventListener('input', () => {
  clearTimeout(state.searchTimer);
  state.searchTimer = setTimeout(() => {
    state.query = searchInput.value.trim();
    loadUsers().catch(() => {});
  }, 250);
});

// ---------- Boot ----------
if (getToken()) {
  setStatus('正在验证登录…');
  adminFetch('/api/admin/overview')
    .then(() => enterApp())
    .catch(err => {
      if (err.status !== 401) showGate('后台服务暂不可用，请稍后重试或重新输入管理口令。');
    });
} else {
  showGate('');
}
