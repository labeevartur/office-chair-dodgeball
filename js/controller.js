// Пульт на телефоне: наклон / руль / палец + кнопка ТАРАН
import { PEER_PREFIX, PEER_OPTS, DASH_COOLDOWN, cleanRoom } from './shared.js';

const $ = s => document.querySelector(s);
const qs = new URLSearchParams(location.search);
let room = cleanRoom(qs.get('room'));
let cid = localStorage.getItem('ocdb-cid');
if (!cid) { cid = Math.random().toString(36).slice(2, 10) + Date.now().toString(36); localStorage.setItem('ocdb-cid', cid); }
let mode = localStorage.getItem('ocdb-mode') || 'tilt';
$('#nameIn').value = localStorage.getItem('ocdb-name') || '';
if (room) { document.body.classList.add('has-room'); $('#roomLbl').textContent = room; }

const vib = p => { try { navigator.vibrate && navigator.vibrate(p); } catch (_) {} };

// ---------- выбор режима ----------
function setMode(m) {
  mode = m; localStorage.setItem('ocdb-mode', m);
  document.querySelectorAll('#modeSeg button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
}
document.querySelectorAll('#modeSeg button').forEach(b => b.onclick = () => setMode(b.dataset.m));
setMode(mode);

// ---------- датчики ----------
let ori = null;          // последнее {beta, gamma}
let gotOri = false;
let neutral = null;      // {x, y, ang}
const inp = { x: 0, y: 0, s: 0 };

function screenAngle() {
  const a = (screen.orientation && typeof screen.orientation.angle === 'number') ? screen.orientation.angle : (window.orientation || 0);
  return (a * Math.PI) / 180;
}
// вектор «вниз» в координатах экрана (x вправо, y вверх)
function downVec() {
  if (!ori) return null;
  const b = ori.beta * Math.PI / 180, g = ori.gamma * Math.PI / 180;
  const dx = Math.sin(g) * Math.cos(b), dy = -Math.sin(b);
  const th = screenAngle();
  return { x: dx * Math.cos(th) - dy * Math.sin(th), y: dx * Math.sin(th) + dy * Math.cos(th) };
}
function calibrate() {
  const d = downVec(); if (!d) return;
  neutral = { x: d.x, y: d.y, ang: Math.atan2(d.x, -d.y) };
  vib(30);
}
addEventListener('deviceorientation', e => {
  if (e.beta == null || e.gamma == null) return;
  ori = { beta: e.beta, gamma: e.gamma };
  if (!gotOri) { gotOri = true; if (!neutral) calibrate(); }
});
addEventListener('orientationchange', () => setTimeout(calibrate, 400));
screen.orientation && screen.orientation.addEventListener && screen.orientation.addEventListener('change', () => setTimeout(calibrate, 400));

const DEAD = 0.07, FULL = 0.36;
function readTilt() {
  const d = downVec(); if (!d || !neutral) return;
  if (mode === 'wheel') {
    let a = Math.atan2(d.x, -d.y) - neutral.ang; a = Math.atan2(Math.sin(a), Math.cos(a));
    const full = 40 * Math.PI / 180;
    let s = a / full; if (Math.abs(s) < 0.06) s = 0;
    inp.s = Math.max(-1, Math.min(1, s)); inp.x = 0; inp.y = 0;
  } else {
    let x = (d.x - neutral.x) / FULL, y = (d.y - neutral.y) / FULL;
    const m = Math.hypot(x, y);
    if (m < DEAD / FULL) { x = 0; y = 0; }
    else { const k = Math.min(1, (m - DEAD / FULL) / (1 - DEAD / FULL)) / m; x *= k; y *= k; }
    inp.x = x; inp.y = y; inp.s = 0;
  }
}

// ---------- палец ----------
const stick = $('#stick');
let touchId = null, touchC = null;
stick.addEventListener('pointerdown', e => {
  if (mode !== 'touch') return;
  touchId = e.pointerId; stick.setPointerCapture(e.pointerId);
  const r = $('.ring').getBoundingClientRect(); touchC = { x: r.left + r.width / 2, y: r.top + r.height / 2, R: r.width / 2 };
  moveTouch(e);
});
stick.addEventListener('pointermove', e => { if (e.pointerId === touchId) moveTouch(e); });
const endTouch = e => { if (e.pointerId === touchId) { touchId = null; inp.x = inp.y = 0; } };
stick.addEventListener('pointerup', endTouch); stick.addEventListener('pointercancel', endTouch);
function moveTouch(e) {
  let x = (e.clientX - touchC.x) / touchC.R, y = -(e.clientY - touchC.y) / touchC.R;
  const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
  if (m < 0.12) { x = 0; y = 0; }
  inp.x = x; inp.y = y; inp.s = 0;
}

// ---------- сеть ----------
let peer = null, conn = null, connected = false, joined = false, retryT = 0, fails = 0;
let me = { name: '', color: '#00e5ff' }, phase = 'lobby', myState = 'waiting';
function setConn(st) { $('#conn').className = 'conn ' + st; }
function showLost(on, title, text) {
  $('#ovLost').classList.toggle('on', on);
  if (title) $('#lostTitle').textContent = title;
  if (text) $('#lostText').textContent = text;
}
function connectPeer() {
  if (typeof Peer === 'undefined') { showLost(true, 'Нет сети', 'Не загрузилась библиотека связи. Обнови страницу.'); return; }
  if (peer && !peer.destroyed) { if (peer.disconnected) { try { peer.reconnect(); } catch (_) {} } else openConn(); return; }
  peer = new Peer(PEER_OPTS);
  peer.on('open', () => openConn());
  peer.on('disconnected', () => { setTimeout(() => { try { if (!peer.destroyed && peer.disconnected) peer.reconnect(); } catch (_) {} }, 1000); });
  peer.on('error', err => {
    console.warn('peer', err.type);
    if (err.type === 'peer-unavailable') { showLost(true, 'Комната не найдена', `Проверь, что проектор открыт, и код ${room} верный. Пробую снова…`); scheduleRetry(2500); }
    else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) { showLost(true, 'Нет связи', 'Проблема с интернетом, переподключаюсь…'); scheduleRetry(3000); }
  });
}
function scheduleRetry(ms) { clearTimeout(retryT); retryT = setTimeout(() => { if (!connected) { if (peer && peer.destroyed) peer = null; connectPeer(); } }, ms); }
function openConn() {
  if (conn) { try { conn.close(); } catch (_) {} }
  setConn(''); 
  const c = conn = peer.connect(PEER_PREFIX + room, { serialization: 'json', reliable: false });
  const to = setTimeout(() => {
    if (c.open) return;
    fails++;
    if (fails >= 2) showLost(true, 'Не получается соединиться', 'Проверь, что проектор открыт. Помогает: одна Wi-Fi сеть с ноутбуком, выключенный VPN или мобильный интернет вместо офисного Wi-Fi. Пробую снова…');
    try { c.close(); } catch (_) {} if (conn === c) scheduleRetry(500);
  }, 8000);
  c.on('open', () => {
    clearTimeout(to); connected = true; fails = 0; setConn('ok'); showLost(false);
    c.send({ t: 'hello', cid, name: me.name, mode: mode === 'wheel' ? 'wheel' : 'tilt' });
  });
  c.on('data', onMsg);
  c.on('close', () => { if (conn !== c) return; connected = false; setConn('bad'); showLost(true, 'Нет связи', 'Переподключаюсь к проектору…'); scheduleRetry(1000); });
  c.on('error', () => { if (conn !== c) return; connected = false; setConn('bad'); scheduleRetry(1500); });
}
function send(m) { if (conn && conn.open) { try { conn.send(m); } catch (_) {} } }

let readyAt = 0, buffs = { mass: 0, turbo: 0 }, aliveTxt = '';
function onMsg(m) {
  if (!m || !m.t) return;
  if (m.vib) vib(m.vib);
  switch (m.t) {
    case 'welcome':
      joined = true; me.name = m.name; me.color = m.color;
      document.documentElement.style.setProperty('--c', m.color);
      $('#ava').textContent = m.char.emoji; $('#meName').textContent = m.name; $('#meRole').textContent = m.char.name;
      break;
    case 'full': showLost(true, 'Мест нет', 'В комнате уже 20 игроков. Подожди следующую игру.'); break;
    case 'st': phase = m.ph; myState = m.st; buffs.mass = m.mass; buffs.turbo = m.turbo; aliveTxt = m.alive;
      if (m.cd > 0 && performance.now() + m.cd > readyAt + 150) readyAt = performance.now() + m.cd;
      if (m.ph !== 'play' && m.ph !== 'over') { $('#ovOut').classList.remove('on'); }
      if (m.ph !== 'over') $('#ovWin').classList.remove('on');
      if (m.ph === 'countdown' && !neutralAtStart) { neutralAtStart = true; calibrate(); }
      if (m.ph !== 'countdown') neutralAtStart = false;
      updStatus(m);
      break;
    case 'cd': readyAt = performance.now() + (m.left || 0); break;
    case 'out':
      $('#outBy').textContent = m.by ? `Тебя столкнул(а) ${m.by}` : 'Ты сам укатился в пропасть 🤦';
      $('#outPlace').textContent = m.place ? `Место: ${m.place}` : '';
      $('#ovOut').classList.add('on'); break;
    case 'kill': flash(`💥 Ты столкнул(а) ${m.name}!`); break;
    case 'buff': flash(m.type === 'mass' ? '🏋️ МАССА ×3! Ты танк!' : '🧯 ТУРБО! Жми газ!'); break;
    case 'end':
      $('#ovOut').classList.remove('on');
      if (m.you) { $('#winKills').textContent = `Вытолкнул(а): ${m.kills}`; $('#ovWin').classList.add('on'); }
      else flash(m.winner ? `🏆 Победил(а) ${m.winner}` : 'Никто не выжил!', 4000);
      break;
  }
}
let neutralAtStart = false, flashUntil = 0, flashTxt = '';
function flash(t, ms = 1800) { flashTxt = t; flashUntil = performance.now() + ms; $('#status').textContent = t; $('#status').classList.add('hot'); }
function updStatus(m) {
  if (performance.now() < flashUntil) return;
  const st = $('#status'); st.classList.remove('hot');
  let t = '';
  if (myState === 'waiting') t = 'Раунд уже идёт — ты в следующем ⏳';
  else if (phase === 'lobby') t = 'Ты на крыше! Разминайся, ждём старта';
  else if (phase === 'countdown') { t = 'Приготовься! Держи телефон ровно'; st.classList.add('hot'); }
  else if (phase === 'play' && myState === 'ride') { t = `ТОЛКАЙ ВСЕХ! Осталось ${m.alive}`; st.classList.add('hot'); }
  else if (phase === 'play') t = 'Ты вылетел. Болей за своих!';
  else if (phase === 'over') t = m.win ? `🏆 Победил(а) ${m.win}` : 'Раунд окончен';
  st.textContent = t;
  $('#buffs').innerHTML = (buffs.mass ? `<span>🏋️ МАССА ${Math.ceil(buffs.mass)}с</span>` : '') + (buffs.turbo ? `<span class="t">🧯 ТУРБО ${Math.ceil(buffs.turbo)}с</span>` : '');
}

// ---------- кнопка ТАРАН ----------
const dashBtn = $('#dash');
function doDash(e) {
  e.preventDefault();
  dashBtn.classList.add('press'); setTimeout(() => dashBtn.classList.remove('press'), 120);
  const now = performance.now();
  if (now < readyAt) { vib(15); return; }
  readyAt = now + DASH_COOLDOWN;
  send({ t: 'dash' }); vib(50);
}
dashBtn.addEventListener('pointerdown', doDash);
dashBtn.addEventListener('contextmenu', e => e.preventDefault());
$('#recal').onclick = () => { calibrate(); flash('Выровнено! Это положение — «стоп»'); };

// ---------- старт ----------
let wakeLock = null;
async function keepAwake() { try { wakeLock = await navigator.wakeLock?.request('screen'); } catch (_) {} }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { keepAwake(); if (joined && !connected) connectPeer(); } });

$('#goBtn').onclick = async () => {
  if (!room) { room = cleanRoom($('#roomIn').value); if (!room) { $('#roomIn').focus(); return; } }
  me.name = ($('#nameIn').value.trim() || 'Игрок').slice(0, 16);
  localStorage.setItem('ocdb-name', me.name);
  // iOS: разрешение на датчики только по тапу
  if (mode !== 'touch') {
    try {
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        const r = await DeviceOrientationEvent.requestPermission();
        if (r !== 'granted') { setMode('touch'); alert('Без доступа к датчику управление будет пальцем'); }
      }
    } catch (_) { /* старые браузеры */ }
  }
  keepAwake();
  $('#join').classList.remove('on'); $('#play').classList.add('on');
  $('#meName').textContent = me.name;
  applyModeUi();
  showLost(true, 'Подключаюсь…', `Комната ${room}`);
  connectPeer();
  // нет гироскопа — переключаемся на палец
  setTimeout(() => { if (mode !== 'touch' && !gotOri) { setMode('touch'); applyModeUi(); flash('Гироскоп не найден — управляй пальцем', 3000); } }, 1500);
};
function applyModeUi() {
  document.body.classList.toggle('touchmode', mode === 'touch');
  $('#stickHint').textContent = mode === 'touch' ? 'Веди пальцем по кругу' : mode === 'wheel' ? 'Держи телефон боком и крути как руль' : 'Держи как удобно — наклоняй, куда ехать';
  $('#recal').style.visibility = mode === 'touch' ? 'hidden' : 'visible';
}

// ---------- цикл: 30 Гц ----------
let lastSent = 0, lastKey = '';
setInterval(() => {
  if (mode !== 'touch') readTilt();
  // индикатор
  const dot = $('#dot');
  const vx = mode === 'wheel' ? inp.s : inp.x, vy = mode === 'wheel' ? 0 : inp.y;
  dot.style.transform = `translate(${vx * 115}%, ${-vy * 115}%)`;
  if (!connected) return;
  const key = `${inp.x.toFixed(2)},${inp.y.toFixed(2)},${inp.s.toFixed(2)}`;
  const now = performance.now();
  if (key !== lastKey || now - lastSent > 250) {
    lastKey = key; lastSent = now;
    send({ t: 'in', x: +inp.x.toFixed(3), y: +inp.y.toFixed(3), s: +inp.s.toFixed(3), m: mode === 'wheel' ? 'wheel' : 'tilt' });
  }
}, 33);

function anim() {
  const left = Math.max(0, readyAt - performance.now());
  const p = 1 - left / DASH_COOLDOWN;
  dashBtn.style.setProperty('--p', p.toFixed(3));
  dashBtn.classList.toggle('cool', left > 0);
  $('#dashSub').textContent = left > 0 ? (left / 1000).toFixed(1) + ' с' : 'РЫВОК!';
  dashBtn.disabled = !(myState === 'ride');
  requestAnimationFrame(anim);
}
anim();
window.__ctl = { inp, calibrate, get connected() { return connected; } };
