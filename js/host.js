// Проектор: лобби, сеть (PeerJS), игра, интерфейс
import { Game, CRUMBLE_EVERY } from './game.js';
import { Renderer } from './render.js';
import { Sfx } from './audio.js';
import { PEER_PREFIX, PEER_OPTS, BOT_NAMES, SKINS, makeRoomCode, cleanRoom } from './shared.js';

const $ = s => document.querySelector(s);
const qs = new URLSearchParams(location.search);
const sfx = new Sfx();
const R = new Renderer($('#gl'));
const conns = new Map();   // playerId -> conn
let botSeq = 0;
let gameReady = false, roundStartAt = 0, slowMo = 0;

// ---------- события игры ----------
const game = new Game((type, e) => {
  switch (type) {
    case 'arena': if (gameReady) R.buildArena(game); break;
    case 'spawn': R.onSpawn(e.p); if (game.phase === 'lobby' && gameReady) sfx.spawn(); break;
    case 'removed': R.removePlayer(e.p.id); break;
    case 'roster': rosterDirty = true; break;
    case 'hit': R.hit(e); sfx.hit(e.strength, e.ram);
      if (e.strength > 4) { send(e.a.id, { t: 'vib', ms: e.ram ? [60, 30, 60] : [35] }); send(e.b.id, { t: 'vib', ms: [90, 40, 90] }); }
      break;
    case 'dash': R.dashFx(e.p); sfx.dash(); break;
    case 'foam': R.foamAt(e.p); break;
    case 'fall': R.onFall(e.p); sfx.fall();
      if (game.phase === 'play') {
        const aliveLeft = [...game.players.values()].filter(q => q.alive).length;
        if (aliveLeft <= 1 && game.startCount >= 2) { R.focusOn(e.p, 2.2, true); slowMo = 1.8; banner('💥 ФИНАЛЬНЫЙ ТАРАН!', '#ff3d7f'); }
        else R.focusOn(e.p, 0.9);
        send(e.p.id, { t: 'out', by: e.by ? e.by.name : null, place: e.p.place, vib: [300, 80, 300] });
        if (e.by) send(e.by.id, { t: 'kill', name: e.p.name, vib: [40, 40, 40, 40, 120] });
        renderFeed();
      }
      break;
    case 'ring_warn': R.ringWarn(e.ring); sfx.warn(); banner('⚠ КРАЙ ОБВАЛИВАЕТСЯ!', '#ff2e4f'); break;
    case 'ring_fall': R.ringFall(e.ring); sfx.crumble(); break;
    case 'sudden': banner('🔥 ВНЕЗАПНАЯ СМЕРТЬ: БОНУСЫ!', '#ff2e88'); break;
    case 'bonus_spawn': R.addBonus(e.b); sfx.bonus();
      if (game.phase === 'play') banner(e.b.type === 'mass' ? '🏋️ В центр упало «Увеличение массы»!' : '🧯 В центр упал «Турбо-огнетушитель»!', e.b.type === 'mass' ? '#ffd400' : '#ff3b3b');
      break;
    case 'bonus_gone': R.removeBonus(e.b); break;
    case 'bonus_pick': R.pickBonus(e.b, e.p); sfx.pick(); send(e.p.id, { t: 'buff', type: e.b.type, vib: [30, 30, 30] }); break;
    case 'count': showCount(String(e.n)); sfx.count(1); break;
    case 'go': showCount('ВПЕРЁД!', true); sfx.count(0); roundStartAt = performance.now(); break;
    case 'phase': onPhase(e.phase); break;
    case 'win': sfx.win(); showWinner(e.p); window.__roundLen = (performance.now() - roundStartAt) / 1000;
      for (const p of game.players.values()) send(p.id, { t: 'end', winner: e.p ? e.p.name : null, you: e.p === p, place: p.place, kills: p.kills, vib: e.p === p ? [100, 50, 100, 50, 300] : [60] });
      break;
  }
});
gameReady = true;
R.buildArena(game);
window.__game = game; window.__R = R;
if (qs.has('hq')) R.noAuto = true;
if (qs.has('lq')) { R.r.shadowMap.enabled = false; R.bloom.enabled = false; R.noAuto = true; }

// ---------- комната и сеть ----------
let room = cleanRoom(qs.get('room')) || sessionStorage.getItem('ocdb-room') || makeRoomCode();
let peer = null, netState = 'wait';
function setNet(state, text) {
  netState = state;
  const n = $('#net'); n.className = 'net ' + state; n.querySelector('span').textContent = text;
}
function playUrl() {
  const base = location.origin + location.pathname.replace(/index\.html?$/, '');
  return base + 'play.html?room=' + room;
}
function drawQR(canvas, text) {
  const qr = qrcode(0, 'M'); qr.addData(text); qr.make();
  const n = qr.getModuleCount(), m = 2, size = canvas.width, cell = size / (n + m * 2);
  const g = canvas.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, size, size); g.fillStyle = '#0a0820';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c))
    g.fillRect(Math.floor((c + m) * cell), Math.floor((r + m) * cell), Math.ceil(cell), Math.ceil(cell));
}
function showRoom() {
  sessionStorage.setItem('ocdb-room', room);
  const url = playUrl();
  drawQR($('#qr'), url); drawQR($('#qr2'), url);
  $('#roomCode').textContent = room; $('#roomCode2').textContent = room;
  $('#shortUrl').textContent = url.replace(/^https?:\/\//, '').replace(/\?room=.*/, '');
  const u = new URL(location.href); u.searchParams.set('room', room); history.replaceState(null, '', u);
}
function startPeer() {
  if (typeof Peer === 'undefined') { setNet('bad', 'Нет PeerJS — играть можно только с ботами'); return; }
  showRoom();
  setNet('wait', 'Подключаюсь к сети…');
  try { if (peer) peer.destroy(); } catch (_) {}
  peer = new Peer(PEER_PREFIX + room, PEER_OPTS);
  peer.on('open', () => setNet('ok', 'Онлайн — можно подключаться'));
  peer.on('connection', c => handleConn(c));
  peer.on('disconnected', () => { setNet('wait', 'Связь с сервером потеряна, переподключаюсь…'); setTimeout(() => { try { if (!peer.destroyed) peer.reconnect(); } catch (_) {} }, 1200); });
  peer.on('error', err => {
    console.warn('peer', err.type, err.message);
    if (err.type === 'unavailable-id') { room = makeRoomCode(); startPeer(); }
    else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) {
      setNet('bad', 'Нет связи с сервером, пробую снова…'); setTimeout(() => { if (peer.disconnected && !peer.destroyed) try { peer.reconnect(); } catch (_) { startPeer(); } else if (peer.destroyed) startPeer(); }, 3000);
    } else if (err.type === 'browser-incompatible') setNet('bad', 'Браузер не поддерживает WebRTC');
  });
}

function send(pid, msg) {
  const c = conns.get(pid);
  if (c && c.open) { try { c.send(msg); } catch (_) {} }
}

function handleConn(c) {
  let pid = null;
  c.on('data', msg => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'hello') {
      pid = 'c:' + String(msg.cid || c.peer).slice(0, 40);
      const old = conns.get(pid);
      if (old && old !== c) { try { old.close(); } catch (_) {} }
      conns.set(pid, c);
      let p = game.players.get(pid);
      const name = String(msg.name || 'Игрок').trim().slice(0, 16) || 'Игрок';
      if (!p) {
        p = game.addPlayer({ id: pid, name, mode: msg.mode });
        if (!p) { c.send({ t: 'full' }); return; }
        sfx.join();
      } else {
        if (p.name !== name) { p.name = name; if (p.state === 'ride') R.onSpawn(p); }
        p.connected = true; rosterDirty = true;
      }
      p.mode = msg.mode === 'wheel' ? 'wheel' : 'tilt';
      p.connected = true; p.lostAt = 0;
      c.send({ t: 'welcome', name: p.name, color: p.color, skin: SKINS[p.idx % SKINS.length], char: { id: p.char.id, acc: p.char.acc, name: p.char.name, emoji: p.char.emoji }, room });
      sendStatus(p);
    } else if (!pid) return;
    else if (msg.t === 'in') game.setInput(pid, msg);
    else if (msg.t === 'dash') {
      const ok = game.tryDash(pid); const p = game.players.get(pid);
      if (p) send(pid, { t: 'cd', ok, left: game.cooldownLeft(p) });
    } else if (msg.t === 'bye') { conns.delete(pid); game.removePlayer(pid); }
    else if (msg.t === 'ping') send(pid, { t: 'pong', ts: msg.ts });
  });
  c.on('close', () => markLost(pid, c));
  c.on('error', () => markLost(pid, c));
}
function markLost(pid, c) {
  if (!pid || conns.get(pid) !== c) return;
  conns.delete(pid);
  const p = game.players.get(pid);
  if (p) { p.connected = false; p.lostAt = performance.now(); p.input.x = p.input.y = p.input.steer = 0; rosterDirty = true; }
}

function statusOf(p) {
  const alive = [...game.players.values()].filter(q => q.alive).length;
  return { t: 'st', ph: game.phase, st: p.state, alive, total: game.players.size, cd: game.cooldownLeft(p),
    mass: p.massT > 0 ? p.massT : 0, turbo: p.turboT > 0 ? p.turboT : 0, place: p.place, kills: p.kills,
    win: game.phase === 'over' && game.winner ? game.winner.name : null, crumble: game.timeToCrumble() };
}
function sendStatus(p) { send(p.id, statusOf(p)); }
setInterval(() => {
  for (const p of game.players.values()) if (!p.isBot) sendStatus(p);
  // удаляем потерявшихся в лобби через 15 с
  const now = performance.now();
  for (const p of [...game.players.values()]) {
    if (!p.isBot && !p.connected && p.lostAt && now - p.lostAt > 15000 && game.phase !== 'play' && game.phase !== 'countdown') game.removePlayer(p.id);
  }
}, 200);

// ---------- боты ----------
function addBots(n) {
  const names = new Set([...game.players.values()].map(p => p.name));
  for (let i = 0; i < n && game.players.size < 20; i++) {
    let name = BOT_NAMES.find(x => !names.has(x)) || ('Бот ' + (botSeq + 1));
    names.add(name);
    game.addPlayer({ id: 'bot:' + (++botSeq), name, isBot: true });
  }
}
function removeBots() { for (const p of [...game.players.values()]) if (p.isBot) game.removePlayer(p.id); }

// ---------- интерфейс ----------
let rosterDirty = true;
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function renderRoster() {
  rosterDirty = false;
  const list = [...game.players.values()];
  $('#pCount').textContent = list.length;
  $('#pList').innerHTML = list.length ? list.map(p => `<div class="chip ${p.connected || p.isBot ? '' : 'off'}" style="--c:${p.color}"><span class="em">${p.char.emoji}</span>${esc(p.name)}${p.isBot ? ' <span class="bot">бот</span>' : ''}${p.state === 'waiting' ? ' <span class="bot">ждёт</span>' : ''}</div>`).join('')
    : '<div class="empty">Пока никого. Сканируй QR — и твоё кресло появится на крыше!</div>';
  $('#btnStart').disabled = list.length < 1;
  $('#btnStart').firstChild.textContent = list.length === 1 ? '▶ СТАРТ (соло) ' : '▶ СТАРТ ';
}
function renderFeed() {
  $('#feed').innerHTML = game.feed.map((f, i) => {
    const html = esc(f.txt);
    return `<div class="${i === 0 ? 'new' : ''}" style="--c:${f.by || f.victim}">${f.by ? '💥 ' : '🤦 '}${html}</div>`;
  }).join('');
}
let bannerTimer = 0;
function banner(text, color) {
  if (game.phase !== 'play') return;
  const b = $('#banner'); b.textContent = text; b.style.setProperty('--c', color); b.classList.add('on');
  clearTimeout(bannerTimer); bannerTimer = setTimeout(() => b.classList.remove('on'), 2200);
}
function showCount(t, go) {
  const c = $('#count'); c.textContent = t; c.className = 'count' + (go ? ' go' : ' n' + t);
  void c.offsetWidth; c.classList.add('anim');
}
function onPhase(ph) {
  document.body.classList.toggle('lobby', ph === 'lobby');
  document.body.classList.toggle('ingame', ph !== 'lobby');
  $('#lobby').classList.toggle('on', ph === 'lobby');
  $('#hud').classList.toggle('on', ph === 'countdown' || ph === 'play');
  $('#over').classList.toggle('on', ph === 'over');
  if (ph === 'lobby') { rosterDirty = true; $('#feed').innerHTML = ''; }
  if (ph === 'countdown') renderFeed();
}
function showWinner(w) {
  const wn = $('#winName');
  if (w) { wn.textContent = '🏆 ' + w.name; wn.style.setProperty('--c', w.color); $('#winRole').textContent = `${w.char.emoji} ${w.char.name} · вытолкнул(а): ${w.kills} · побед: ${w.wins}`; }
  else { wn.textContent = 'Никто не выжил'; wn.style.setProperty('--c', '#ff3d7f'); $('#winRole').textContent = 'Крыша победила всех'; }
  const rows = [...game.players.values()].filter(p => p.place).sort((a, b) => a.place - b.place).slice(0, 10);
  // смешные титулы
  const all = [...game.players.values()].filter(p => p.place);
  const titles = [];
  if (w) titles.push(['🏅', 'Сотрудник месяца', w]);
  const killer = all.slice().sort((a, b) => b.kills - a.kills)[0];
  if (killer && killer.kills > 0) titles.push(['💥', 'Главный таранщик', killer]);
  const second = all.find(p => p.place === 2);
  if (second) titles.push(['🥈', 'Выжил после планёрки', second]);
  const first = all.slice().sort((a, b) => b.place - a.place)[0];
  if (first && first !== w && all.length > 2) titles.push(['🍜', 'Первым ушёл на обед', first]);
  const selfie = all.find(p => p.place > 1 && !p.killedBy && p !== first);
  if (selfie) titles.push(['🤦', 'Сам себе KPI', selfie]);
  $('#titles').innerHTML = titles.slice(0, 4).map(([e, t, p], i) => `<div class="title" style="--c:${p.color};--i:${i}"><em>${e}</em><b>${t}</b><span>${esc(p.name)}</span></div>`).join('');
  $('#statsBody').innerHTML = rows.map(p => `<tr class="${p.place === 1 ? 'first' : ''}"><td>${p.place}</td><td><span class="dot" style="--c:${p.color}"></span>${esc(p.name)}</td><td class="k">${p.kills}</td><td class="by">${p.place === 1 ? '—' : esc(p.killedBy || 'сам(а)')}</td></tr>`).join('');
  R.celebrate(w);
}
function start() {
  sfx.unlock();
  if (game.phase === 'lobby' || game.phase === 'over') {
    for (const p of game.players.values()) if (p.state === 'waiting') p.state = 'ride';
    game.startRound();
  }
}
$('#btnStart').onclick = start;
$('#btnAgain').onclick = start;
$('#btnLobby').onclick = () => game.toLobby();
$('#btnBots').onclick = () => { sfx.unlock(); addBots(4); };
$('#btnNoBots').onclick = removeBots;
const updSound = () => { $('#btnSound').textContent = sfx.on ? '🔊' : '🔇'; };
$('#btnSound').onclick = () => { sfx.unlock(); sfx.toggle(); updSound(); };
updSound();
const fs = () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {}); else document.exitFullscreen?.(); };
$('#btnFs').onclick = fs;
addEventListener('pointerdown', () => { sfx.unlock(); $('#unlock').classList.add('hide'); });
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  sfx.unlock(); $('#unlock').classList.add('hide');
  const k = e.key.toLowerCase();
  if (e.code === 'Space') { e.preventDefault(); start(); }
  else if (k === 'b' || k === 'и') addBots(4);
  else if (k === 'f' || k === 'а') fs();
  else if (k === 'm' || k === 'ь') { sfx.toggle(); updSound(); }
  else if (k === 'l' || k === 'д') game.toLobby();
});

// ---------- HUD ----------
function updHud() {
  if (rosterDirty && game.phase === 'lobby') renderRoster();
  if (game.phase === 'play' || game.phase === 'countdown') {
    const all = [...game.players.values()].filter(p => p.state !== 'waiting');
    $('#aliveN').textContent = all.filter(p => p.alive).length;
    $('#aliveOf').textContent = 'из ' + all.length;
    const cr = $('#crumble');
    const t = game.phase === 'countdown' ? CRUMBLE_EVERY : game.timeToCrumble();
    if (t == null) { cr.classList.add('done'); cr.classList.remove('warn'); cr.querySelector('span').textContent = 'Последний островок!'; $('#crumbleT').textContent = 'БОНУСЫ'; cr.querySelector('small').textContent = ''; }
    else {
      const warn = game.currentRing() && game.currentRing().state === 'warn';
      cr.classList.toggle('warn', !!warn); cr.classList.remove('done');
      cr.querySelector('span').textContent = warn ? '⚠ Край рушится!' : 'Обвал края через';
      const n = String(Math.ceil(t));
      if ($('#crumbleT').textContent !== n) { $('#crumbleT').textContent = n; cr.classList.remove('tick'); void cr.offsetWidth; cr.classList.add('tick'); }
      cr.querySelector('small').textContent = 'с';
    }
  }
}

// ---------- цикл ----------
let last = performance.now(), hudT = 0, acc = 0;
const STEP = 1 / 60;
function frame(now) {
  const el = Math.min(0.25, (now - last) / 1000); last = now;
  // стоп-кадр на сильном таране и замедление на финальном вылете
  let scale = 1;
  if (R.hitStopReq > 0) { R.hitStopReq -= el; scale = 0.04; }
  else if (slowMo > 0) { slowMo -= el; scale = 0.3; }
  const sel = el * scale;
  acc += sel;
  while (acc >= STEP) { game.step(STEP); acc -= STEP; }
  R.update(Math.min(0.1, sel), game, Math.min(0.1, el));
  hudT += el; if (hudT > 0.1) { hudT = 0; updHud(); }
  requestAnimationFrame(frame);
}
onPhase('lobby');
startPeer();
if (qs.get('bots')) addBots(Math.min(20, +qs.get('bots') || 4));
if (qs.has('autostart')) setTimeout(start, +qs.get('autostart') || 1500);
requestAnimationFrame(frame);
