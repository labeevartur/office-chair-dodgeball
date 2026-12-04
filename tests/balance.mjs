import { Game } from '../js/game.js';
const n = +process.argv[2] || 10;
const lens = [];
for (let r = 0; r < 12; r++) {
  let t = 0; const g = new Game(() => {});
  // fake time
  for (let i = 0; i < n; i++) g.addPlayer({ id: 'b' + i, name: 'B' + i, isBot: true });
  let now = 0; g.now = () => now;
  g.startRound();
  while (g.phase !== 'over' && t < 300) { g.step(1 / 60); t += 1 / 60; now += 1000 / 60; }
  lens.push(Math.round(t));
}
console.log(n, 'bots, round lengths:', lens.join(' '));
