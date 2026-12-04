// Мультяшные синтезированные звуки (WebAudio), без файлов
export class Sfx {
  constructor() { this.on = localStorage.getItem('ocdb-sound') !== 'off'; this.ctx = null; }
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.gain.value = 0.5;
      const comp = this.ctx.createDynamicsCompressor(); this.master.connect(comp); comp.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 1.5;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }
  toggle() { this.on = !this.on; localStorage.setItem('ocdb-sound', this.on ? 'on' : 'off'); return this.on; }
  ok() { return this.on && this.ctx && this.ctx.state === 'running'; }
  // тон с огибающей и (опционально) вибрато
  tone(f0, f1, dur, type = 'sine', vol = 0.3, delay = 0, vib = 0, vibF = 9) {
    if (!this.ok()) return;
    const c = this.ctx, t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    if (vib) { const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = vibF; lg.gain.value = vib; l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + dur + 0.05); }
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }
  noiseHit(dur, f0, f1, vol = 0.4, q = 1, type = 'lowpass', delay = 0) {
    if (!this.ok()) return;
    const c = this.ctx, t = c.currentTime + delay;
    const s = c.createBufferSource(); s.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  boing(v = 0.25, base = 180) { this.tone(base, base * 2.6, 0.32, 'sine', v, 0, base * 0.35, 22); }
  honk(v = 0.16, d = 0) { this.tone(330, 300, 0.22, 'sawtooth', v * 0.6, d); this.tone(415, 380, 0.22, 'square', v * 0.35, d); }
  crash(v = 0.4) {
    this.noiseHit(0.35, 3500, 400, v, 0.8);
    [523, 787, 1180].forEach((f, i) => this.tone(f, f * 0.96, 0.25, 'square', v * 0.07, 0.01 * i));
    this.tone(140, 45, 0.25, 'sine', v);
  }
  hit(str, ram) {
    if (ram || str > 10) { this.crash(Math.min(0.55, 0.2 + str * 0.02)); this.boing(0.16, 150 + Math.random() * 80); }
    else this.boing(Math.min(0.3, 0.08 + str * 0.02), 200 + Math.random() * 140);
  }
  dash() { this.noiseHit(0.32, 500, 5000, 0.28, 3, 'bandpass'); this.tone(300, 900, 0.18, 'triangle', 0.06); }
  fall() { this.tone(1400, 160, 1.5, 'sine', 0.2, 0, 18, 7); }  // свисток вниз
  warn() { this.honk(0.18, 0); this.honk(0.18, 0.28); }
  crumble() { this.noiseHit(1.2, 1400, 80, 0.5, 0.7); this.tone(90, 35, 1.0, 'sine', 0.35); [0, .12, .25].forEach(d => this.tone(1200 + Math.random() * 600, 900, 0.08, 'square', 0.04, d)); }
  bonus() { [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, f, 0.14, 'triangle', 0.13, i * 0.06)); }
  pick() { this.tone(400, 1600, 0.18, 'square', 0.08); [1047, 1319, 1568, 2093].forEach((f, i) => this.tone(f, f, 0.1, 'triangle', 0.1, 0.08 + i * 0.05)); }
  count(n) { if (n) this.tone(440, 460, 0.16, 'square', 0.1); else { this.honk(0.25); this.tone(880, 1760, 0.4, 'triangle', 0.15, 0.05); } }
  spawn() { this.boing(0.1, 260 + Math.random() * 200); }
  win() { [523, 659, 784, 1046, 784, 1046, 1318].forEach((f, i) => this.tone(f, f, 0.2, 'triangle', 0.17, i * 0.12)); this.honk(0.2, 0.9); this.honk(0.2, 1.05); }
  join() { this.boing(0.16, 300); }
}
