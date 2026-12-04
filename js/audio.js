// Синтезированные звуки (WebAudio), без файлов
export class Sfx {
  constructor() { this.on = localStorage.getItem('ocdb-sound') !== 'off'; this.ctx = null; }
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.gain.value = 0.55; this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 1.5;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }
  toggle() { this.on = !this.on; localStorage.setItem('ocdb-sound', this.on ? 'on' : 'off'); return this.on; }
  ok() { return this.on && this.ctx && this.ctx.state === 'running'; }
  tone(f0, f1, dur, type = 'sine', vol = 0.3, delay = 0) {
    if (!this.ok()) return;
    const c = this.ctx, t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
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
  hit(str) { const v = Math.min(0.6, 0.12 + str * 0.03); this.noiseHit(0.18, 2500, 300, v); this.tone(160, 50, 0.22, 'sine', v); }
  dash() { this.noiseHit(0.35, 600, 4000, 0.25, 2, 'bandpass'); }
  fall() { this.tone(900, 120, 1.6, 'triangle', 0.18); this.tone(910, 125, 1.6, 'sawtooth', 0.05); }
  warn() { [0, 0.25, 0.5].forEach(d => this.tone(880, 860, 0.12, 'square', 0.08, d)); }
  crumble() { this.noiseHit(1.4, 900, 60, 0.6, 0.7); this.tone(70, 30, 1.2, 'sine', 0.4); }
  bonus() { [523, 659, 784].forEach((f, i) => this.tone(f, f, 0.14, 'triangle', 0.15, i * 0.07)); }
  pick() { [660, 880, 1320].forEach((f, i) => this.tone(f, f * 1.02, 0.12, 'square', 0.09, i * 0.05)); }
  count(n) { this.tone(n ? 520 : 1040, n ? 520 : 1040, n ? 0.18 : 0.5, 'square', 0.12); }
  win() { [523, 659, 784, 1046, 784, 1046].forEach((f, i) => this.tone(f, f, 0.22, 'triangle', 0.18, i * 0.13)); }
  join() { this.tone(700, 1100, 0.12, 'sine', 0.15); }
}
