// Симуляция арены: чистая логика, без отрисовки
import { COLORS, CHARACTERS, BOT_NAMES, DASH_COOLDOWN } from './shared.js';

const BASE_R = 0.85;
const RING_W = 2.1;
const R_MIN = 4.6;
export const CRUMBLE_EVERY = 10;
export const WARN_TIME = 2;
const BONUS_EVERY = 10;
const BONUS_OFFSET = 5;
const MASS_TIME = 8, TURBO_TIME = 4;
const DASH_ACTIVE = 0.38;

const SCREAMS = ['А-А-А-А!', 'Я ЖЕ НА СОВЕЩАНИИ!', 'КВАРТАЛЬНЫЙ ОТЧЁТ!', 'МАМА!', 'Я В ОТПУСК!',
  'ЭТО НЕ ПО KPI!', 'УВОЛЬНЯЮСЬ!', 'ПЕРЕЗВОНЮ!', 'СОЗВОН ОТМЕНЯЕТСЯ!', 'ДЕДЛАЙН!', 'ГДЕ МОЙ КОФЕ?!', 'Ы-Ы-Ы!',
  'ВСЕ НА ПЛАНЁРКУ!', 'Я ЗАПОМНИЛ!', 'ПРЕМИЮ ВЕРНИТЕ!', 'Я НА УДАЛЁНКУ!', 'ОТПИШИТЕСЬ ОТ РАССЫЛКИ!', 'ВИ-И-И!'];

const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Game {
  constructor(onEvent) {
    this.emit = onEvent || (() => {});
    this.players = new Map();
    this.phase = 'lobby';
    this.t = 0;          // время с начала фазы
    this.bonuses = [];
    this.bonusSeq = 0;
    this.feed = [];
    this.round = 0;
    this.usedColors = new Set();
    this.buildArena(12);
  }

  // ---------- игроки ----------
  addPlayer({ id, name, isBot = false, mode = 'tilt' }) {
    if (this.players.has(id)) return this.players.get(id);
    if (this.players.size >= 20) return null;
    const idx = this.freeIndex();
    const p = {
      id, name: (name || 'Игрок').slice(0, 16), isBot, mode,
      idx, color: COLORS[idx % COLORS.length], char: CHARACTERS[idx % CHARACTERS.length],
      connected: true,
      input: { x: 0, y: 0, steer: 0 },
      x: 0, y: 0, vx: 0, vy: 0, heading: 0, spin: 0,
      r: BASE_R, mass: 1, alive: false, state: 'waiting',
      dashReadyAt: 0, dashT: 0, massT: 0, turboT: 0,
      lastHitBy: null, lastHitAt: -99, kills: 0, place: 0, wins: 0,
      fallT: 0, z: 0, vz: 0, scream: '', killedBy: null,
      bot: isBot ? { target: null, retarget: 0, wobble: rnd(0, 6), skill: rnd(0.6, 1), calm: rnd(0.45, 0.8) } : null,
    };
    this.usedColors.add(idx);
    this.players.set(id, p);
    if (this.phase === 'lobby') this.spawnLobby(p);
    this.emit('roster');
    return p;
  }
  freeIndex() {
    const used = new Set([...this.players.values()].map(p => p.idx));
    for (let i = 0; i < 40; i++) if (!used.has(i)) return i;
    return this.players.size;
  }
  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    this.players.delete(id);
    this.emit('removed', { p });
    this.emit('roster');
    if (this.phase === 'play') this.checkWin();
  }
  setInput(id, inp) {
    const p = this.players.get(id);
    if (!p) return;
    p.input.x = clamp(+inp.x || 0, -1, 1);
    p.input.y = clamp(+inp.y || 0, -1, 1);
    p.input.steer = clamp(+inp.s || 0, -1, 1);
    if (inp.m) p.mode = inp.m === 'wheel' ? 'wheel' : 'tilt';
  }
  now() { return performance.now(); }
  tryDash(id) {
    const p = this.players.get(id);
    if (!p || p.state !== 'ride') return false;
    if (this.phase === 'countdown') return false;
    const n = this.now();
    if (n < p.dashReadyAt) return false;
    p.dashReadyAt = n + DASH_COOLDOWN;
    let dx, dy;
    if (p.mode === 'wheel') { dx = Math.cos(p.heading); dy = Math.sin(p.heading); }
    else {
      const m = Math.hypot(p.input.x, p.input.y);
      if (m > 0.15) { dx = p.input.x / m; dy = p.input.y / m; }
      else {
        const v = Math.hypot(p.vx, p.vy);
        if (v > 0.5) { dx = p.vx / v; dy = p.vy / v; } else { dx = Math.cos(p.heading); dy = Math.sin(p.heading); }
      }
    }
    const power = 13 * (p.turboT > 0 ? 1.25 : 1);
    p.vx = p.vx * 0.35 + dx * power;
    p.vy = p.vy * 0.35 + dy * power;
    p.heading = Math.atan2(dy, dx);
    p.dashT = DASH_ACTIVE;
    this.emit('dash', { p });
    return true;
  }
  cooldownLeft(p) { return Math.max(0, p.dashReadyAt - this.now()); }

  // ---------- арена ----------
  buildArena(R0) {
    this.R0 = R0;
    this.edges = [];
    for (let r = R0; r > R_MIN + 0.01; r -= RING_W) this.edges.push(r);
    this.edges.push(R_MIN);
    // rings[k] = кольцо между edges[k+1] и edges[k]
    this.rings = [];
    for (let k = 0; k < this.edges.length - 1; k++)
      this.rings.push({ k, rOut: this.edges[k], rIn: this.edges[k + 1], state: 'solid' });
    this.radius = R0;
    this.emit('arena', { R0 });
  }
  arenaSizeFor(n) { return clamp(9.6 + n * 0.5, 11.8, 19.5); }
  currentRing() { return this.rings.find(r => r.state !== 'fallen') || null; }

  spawnLobby(p) {
    const a = rnd(0, Math.PI * 2), d = rnd(0, this.radius * 0.7);
    p.x = Math.cos(a) * d; p.y = Math.sin(a) * d; p.vx = p.vy = 0;
    p.heading = rnd(0, 6.28); p.state = 'ride'; p.alive = true; p.z = 0; p.vz = 0;
    p.r = BASE_R; p.mass = 1; p.massT = p.turboT = 0;
    this.emit('spawn', { p });
  }

  // ---------- фазы ----------
  startRound() {
    const list = [...this.players.values()];
    if (list.length < 1) return false;
    this.round++;
    this.buildArena(this.arenaSizeFor(list.length));
    this.bonuses.forEach(b => this.emit('bonus_gone', { b }));
    this.bonuses = [];
    this.feed = [];
    const sr = this.R0 * 0.62;
    list.forEach((p, i) => {
      const a = (i / list.length) * Math.PI * 2 + Math.PI / 2;
      p.x = Math.cos(a) * sr; p.y = Math.sin(a) * sr;
      p.vx = p.vy = 0; p.heading = a + Math.PI; p.z = 0; p.vz = 0;
      p.state = 'ride'; p.alive = true; p.place = 0; p.kills = 0; p.killedBy = null;
      p.lastHitBy = null; p.lastHitAt = -99; p.r = BASE_R; p.mass = 1; p.massT = 0; p.turboT = 0; p.dashT = 0;
      p.dashReadyAt = 0;
      this.emit('spawn', { p });
    });
    this.startCount = list.length;
    this.setPhase('countdown');
    this.lastCount = 4;
    return true;
  }
  setPhase(ph) {
    this.phase = ph; this.t = 0;
    this.nextCrumble = CRUMBLE_EVERY; this.warned = false;
    this.nextBonus = BONUS_OFFSET;
    this.emit('phase', { phase: ph });
  }
  toLobby() {
    this.buildArena(this.arenaSizeFor(this.players.size));
    this.bonuses.forEach(b => this.emit('bonus_gone', { b }));
    this.bonuses = [];
    this.setPhase('lobby');
    for (const p of this.players.values()) this.spawnLobby(p);
  }

  // ---------- шаг симуляции ----------
  step(dt) {
    dt = Math.min(dt, 0.05);
    this.t += dt;
    const ph = this.phase;
    if (ph === 'countdown') {
      const n = Math.ceil(3 - this.t);
      if (n !== this.lastCount && n > 0) { this.lastCount = n; this.emit('count', { n }); }
      if (this.t >= 3) { this.setPhase('play'); this.emit('go'); }
    }
    if (ph === 'play') this.stepArena(dt);
    if (ph === 'lobby' && this.t > this.nextBonus && this.bonuses.length < 2) {
      this.nextBonus = this.t + 9; this.spawnBonus();
    }

    const frozen = ph === 'countdown';
    const list = [...this.players.values()];
    for (const p of list) {
      if (p.isBot && p.state === 'ride' && !frozen) this.botThink(p, dt);
      this.stepPlayer(p, dt, frozen);
    }
    if (!frozen) this.collide(list);
    this.stepBonuses(dt, list);
    if (ph === 'play') this.checkWin();
    if (ph === 'over') { /* ждём ведущего */ }
  }

  stepArena(dt) {
    const ring = this.currentRing();
    if (ring) {
      if (!this.warned && this.t >= this.nextCrumble - WARN_TIME) {
        this.warned = true; ring.state = 'warn'; ring.warnAt = this.t;
        this.emit('ring_warn', { ring });
      }
      if (this.t >= this.nextCrumble) {
        ring.state = 'fallen';
        this.radius = ring.rIn;
        this.emit('ring_fall', { ring });
        this.nextCrumble += CRUMBLE_EVERY; this.warned = false;
      }
    } else {
      // платформа минимальная — каждые 10 с усиливаем хаос бонусами
      if (this.t >= this.nextCrumble) { this.nextCrumble += CRUMBLE_EVERY; this.spawnBonus(); this.emit('sudden'); }
    }
    if (this.t >= this.nextBonus) { this.nextBonus += BONUS_EVERY; this.spawnBonus(); }
  }
  timeToCrumble() { return this.currentRing() ? Math.max(0, this.nextCrumble - this.t) : null; }

  stepPlayer(p, dt, frozen) {
    if (p.state === 'falling') {
      p.fallT += dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= Math.exp(-0.3 * dt); p.vy *= Math.exp(-0.3 * dt);
      p.vz -= (p.fallT < 0.6 ? 16 : 30) * dt; p.z += p.vz * dt;
      if (p.fallT > 3) {
        if (this.phase === 'lobby') this.spawnLobby(p);
        else { p.state = 'out'; this.emit('gone', { p }); }
      }
      return;
    }
    if (p.state !== 'ride') return;
    if (p.massT > 0) { p.massT -= dt; if (p.massT <= 0) { p.massT = 0; this.emit('buff_end', { p, type: 'mass' }); } }
    if (p.turboT > 0) { p.turboT -= dt; if (p.turboT <= 0) { p.turboT = 0; this.emit('buff_end', { p, type: 'turbo' }); } }
    const tR = p.massT > 0 ? BASE_R * 1.55 : BASE_R;
    p.r += (tR - p.r) * Math.min(1, dt * 6);
    p.mass = p.massT > 0 ? 2.8 : 1;
    if (p.dashT > 0) p.dashT -= dt;

    if (!frozen) {
      const turbo = p.turboT > 0;
      let acc = turbo ? 30 : 16;
      if (p.massT > 0) acc *= 0.85;
      let ax = 0, ay = 0;
      if (p.mode === 'wheel' && !p.isBot) {
        p.heading += p.input.steer * 3.4 * dt;
        const thr = 0.75 + 0.25 * clamp(p.input.y, -1, 1);
        ax = Math.cos(p.heading) * acc * thr; ay = Math.sin(p.heading) * acc * thr;
      } else {
        ax = p.input.x * acc; ay = p.input.y * acc;
      }
      p.vx += ax * dt; p.vy += ay * dt;
      if (turbo) this.emit('foam', { p });
    }
    const fr = p.dashT > 0 ? 0.6 : 1.45; // инерция кресла
    const k = Math.exp(-fr * dt);
    p.vx *= k; p.vy *= k;
    if (frozen) { p.vx = p.vy = 0; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    const sp = Math.hypot(p.vx, p.vy);
    if (sp > 1 && p.mode !== 'wheel') {
      const h = Math.atan2(p.vy, p.vx);
      let d = h - p.heading; d = Math.atan2(Math.sin(d), Math.cos(d));
      p.heading += d * Math.min(1, dt * 5);
    } else if (p.mode === 'wheel' && sp > 1) {
      // лёгкий снос — кресло не машина
    }
    p.spin += (sp * 0.6 + (p.dashT > 0 ? 18 : 0)) * dt;

    // край
    const d = Math.hypot(p.x, p.y);
    if (d > this.radius + p.r * 0.35) this.startFall(p);
  }

  startFall(p) {
    p.state = 'falling'; p.alive = false; p.fallT = 0;
    const d = Math.hypot(p.x, p.y) || 1;
    p.vx += (p.x / d) * 3; p.vy += (p.y / d) * 3;
    p.vz = 7.5;
    p.scream = SCREAMS[(Math.random() * SCREAMS.length) | 0];
    const by = (p.lastHitBy && this.t - p.lastHitAt < 5 && this.players.get(p.lastHitBy)) || null;
    if (this.phase === 'play') {
      const aliveNow = [...this.players.values()].filter(q => q.alive).length;
      p.place = aliveNow + 1;
      p.killedBy = by ? by.name : null;
      if (by && by.id !== p.id) by.kills++;
      const txt = by ? `${by.name} столкнул(а) ${p.name}!` : `${p.name} сам(а) укатил(ся) в пропасть`;
      this.feed.unshift({ txt, by: by && by.color, victim: p.color, t: performance.now() });
      if (this.feed.length > 6) this.feed.pop();
    }
    this.emit('fall', { p, by });
  }

  collide(list) {
    const act = list.filter(p => p.state === 'ride');
    for (let i = 0; i < act.length; i++) for (let j = i + 1; j < act.length; j++) {
      const a = act[i], b = act[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const rr = a.r + b.r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr || d2 === 0) continue;
      const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
      // разводим
      const pen = rr - d, im = 1 / a.mass + 1 / b.mass;
      a.x -= nx * pen * (1 / a.mass) / im; a.y -= ny * pen * (1 / a.mass) / im;
      b.x += nx * pen * (1 / b.mass) / im; b.y += ny * pen * (1 / b.mass) / im;
      const va = a.vx * nx + a.vy * ny, vb = b.vx * nx + b.vy * ny;
      const vrel = va - vb;
      if (vrel <= 0) continue;
      const e = 0.55;
      let J = (1 + e) * vrel / im;
      a.vx -= J / a.mass * nx; a.vy -= J / a.mass * ny;
      b.vx += J / b.mass * nx; b.vy += J / b.mass * ny;
      // таран: дополнительный пинок
      let ram = 0;
      if (a.dashT > 0) { const k = 6.5 * Math.sqrt(a.mass / b.mass); b.vx += nx * k; b.vy += ny * k; ram = Math.max(ram, k); a.dashT = 0; }
      if (b.dashT > 0) { const k = 6.5 * Math.sqrt(b.mass / a.mass); a.vx -= nx * k; a.vy -= ny * k; ram = Math.max(ram, k); b.dashT = 0; }
      // кто нападал
      const aggr = va > -vb ? a : b, vic = aggr === a ? b : a;
      vic.lastHitBy = aggr.id; vic.lastHitAt = this.t;
      aggr.lastHitBy = vic.id; aggr.lastHitAt = this.t;
      const strength = vrel + ram;
      this.emit('hit', { a: aggr, b: vic, x: a.x + nx * a.r, y: a.y + ny * a.r, strength, ram: ram > 0 });
    }
  }

  // ---------- бонусы ----------
  spawnBonus() {
    if (this.bonuses.length >= 3) return;
    const type = Math.random() < 0.5 ? 'mass' : 'turbo';
    const a = rnd(0, 6.283), d = rnd(0, Math.min(3, this.radius * 0.35));
    const b = { id: ++this.bonusSeq, type, x: Math.cos(a) * d, y: Math.sin(a) * d, z: 14, vz: 0, life: 14, landed: false };
    this.bonuses.push(b);
    this.emit('bonus_spawn', { b });
  }
  stepBonuses(dt, list) {
    for (const b of this.bonuses) {
      if (!b.landed) {
        b.vz -= 30 * dt; b.z += b.vz * dt;
        if (b.z <= 0) { b.z = 0; b.landed = true; this.emit('bonus_land', { b }); }
      }
      b.life -= dt;
      if (Math.hypot(b.x, b.y) > this.radius) { b.life = 0; }
      if (b.z < 1.6) for (const p of list) {
        if (p.state !== 'ride') continue;
        if (Math.hypot(p.x - b.x, p.y - b.y) < p.r + 0.75) {
          b.life = -1; b.taken = p;
          if (b.type === 'mass') p.massT = MASS_TIME; else p.turboT = TURBO_TIME;
          this.emit('bonus_pick', { b, p });
          break;
        }
      }
    }
    const keep = [];
    for (const b of this.bonuses) { if (b.life > 0) keep.push(b); else this.emit('bonus_gone', { b }); }
    this.bonuses = keep;
  }

  // ---------- победа ----------
  checkWin() {
    if (this.phase !== 'play') return;
    const all = [...this.players.values()];
    const alive = all.filter(p => p.alive);
    const falling = all.some(p => p.state === 'falling');
    const need = this.startCount >= 2 ? 1 : 0;
    if (alive.length <= need) {
      if (falling && alive.length === 0 && this.startCount >= 2) {
        // все упали одновременно — ждём конца падения
      }
      if (!this.winDelay) this.winDelay = this.t + 1.4;
      if (this.t >= this.winDelay) {
        this.winDelay = 0;
        let winner = alive[0] || null;
        if (!winner && this.startCount >= 2) {
          // все вылетели — побеждает упавший последним
          winner = all.filter(p => p.place).sort((x, y) => x.place - y.place)[0] || null;
        }
        if (winner) { winner.place = 1; winner.wins++; }
        this.winner = winner;
        this.setPhase('over');
        this.emit('win', { p: winner });
      }
    } else this.winDelay = 0;
  }

  // ---------- боты ----------
  botThink(p, dt) {
    const B = p.bot;
    B.retarget -= dt;
    const others = [...this.players.values()].filter(q => q !== p && q.state === 'ride');
    if (B.retarget <= 0 || !B.target || B.target.state !== 'ride') {
      B.retarget = rnd(1.5, 3.5);
      if (others.length) {
        others.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
        B.target = Math.random() < 0.65 ? others[0] : others[(Math.random() * others.length) | 0];
      } else B.target = null;
    }
    let tx = 0, ty = 0;
    const bonus = this.bonuses.find(b => b.landed);
    if (bonus && Math.random() < 0.02) B.goBonus = bonus;
    if (B.goBonus && !this.bonuses.includes(B.goBonus)) B.goBonus = null;
    const T = B.goBonus || B.target;
    if (T) { tx = T.x - p.x; ty = T.y - p.y; }
    else { tx = -p.x; ty = -p.y; }
    let m = Math.hypot(tx, ty) || 1;
    let ix = tx / m, iy = ty / m;
    B.wobble += dt * 2;
    ix += Math.sin(B.wobble) * 0.35; iy += Math.cos(B.wobble * 1.3) * 0.35;
    // от края
    const d = Math.hypot(p.x, p.y);
    const danger = this.radius - d;
    const ringWarn = this.currentRing() && this.currentRing().state === 'warn';
    const safeR = ringWarn ? this.currentRing().rIn : this.radius;
    if (d > safeR - 2.2 * B.skill) {
      const w = clamp((d - (safeR - 2.2)) / 1.5, 0, 2.2) * B.skill;
      ix -= (p.x / d) * w * 1.6; iy -= (p.y / d) * w * 1.6;
    }
    // тормозим, если летим к краю
    const vOut = (p.vx * p.x + p.vy * p.y) / (d || 1);
    if (danger < 3 && vOut > 4) { ix -= (p.x / d) * B.skill * 1.5; iy -= (p.y / d) * B.skill * 1.5; }
    m = Math.hypot(ix, iy);
    if (m > 1) { ix /= m; iy /= m; }
    p.input.x = ix * B.calm; p.input.y = iy * B.calm;
    if (T && T === B.target && m) {
      const dist = Math.hypot(T.x - p.x, T.y - p.y);
      if (dist < 3.6 && Math.random() < 0.012 * B.skill) {
        // целимся прямо в цель
        const sx = p.input.x, sy = p.input.y;
        p.input.x = (T.x - p.x) / dist; p.input.y = (T.y - p.y) / dist;
        this.tryDash(p.id);
        p.input.x = sx; p.input.y = sy;
      }
    }
  }
}
