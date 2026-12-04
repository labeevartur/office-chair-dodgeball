// Полный прогон: проектор + боты + реальные пульты через PeerJS
import { chromium } from 'playwright-core';
const BASE = process.env.BASE || 'http://127.0.0.1:8817/';
const OUT = process.env.OUT || '/workspace/dodgeball-chairs/screens/';
const errors = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const watch = (p, tag) => {
  p.on('pageerror', e => errors.push(`[${tag}] pageerror: ${e.message}`));
  p.on('console', m => { if (m.type() === 'error') errors.push(`[${tag}] console.error: ${m.text()}`); });
};
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
// MOCK=1: PeerJS подменяется ретранслятором (WebRTC в песочнице запрещён политикой Chrome)
const MOCK = process.env.MOCK === '1';
const fs = await import('node:fs');
const mockSrc = fs.readFileSync(new URL('./mock-peer.js', import.meta.url), 'utf8');
const allPages = [];
async function prep(ctx) {
  if (!MOCK) return;
  await ctx.route('**/vendor/peerjs.min.js', r => r.fulfill({ contentType: 'application/javascript', body: mockSrc }));
  await ctx.exposeBinding('__mockSend', (src, msg) => {
    for (const p of allPages) if (p !== src.page) p.evaluate(m => window.__mockRecv && window.__mockRecv(m), msg).catch(() => {});
  });
}
const hostCtx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
await prep(hostCtx);
const host = await hostCtx.newPage(); watch(host, 'host'); allPages.push(host);
const room = 'Q' + Math.random().toString(36).slice(2, 6).toUpperCase().replace(/[^A-Z2-9]/g, 'X');
await host.goto(BASE + 'index.html?hq&room=' + room);
await host.waitForFunction(() => document.querySelector('#net').classList.contains('ok'), null, { timeout: 20000 });
console.log('host online, room', room);

// пульты
const phones = [];
const names = ['Артур', 'Начальник Петя', 'Маша'];
for (let i = 0; i < 3; i++) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await prep(ctx);
  const ph = await ctx.newPage(); watch(ph, 'phone' + i); allPages.push(ph);
  await ph.goto(BASE + 'play.html?room=' + room);
  await ph.fill('#nameIn', names[i]);
  if (i === 2) await ph.click('#modeSeg button[data-m="touch"]', { force: true });
  if (i === 0) await ph.screenshot({ path: OUT + '05-phone-join.png' });
  await ph.evaluate(() => {
    window.__tb = 35; window.__tg = 0;
    setInterval(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: window.__tb, gamma: window.__tg })), 30);
  });
  await ph.click('#goBtn', { force: true });
  phones.push(ph);
}
await host.waitForFunction(n => __game.players.size >= n, 3, { timeout: 30000 });
console.log('E2E: 3 phones joined (' + (MOCK ? 'mock transport' : 'real PeerJS/WebRTC') + ')');

// наклон вправо: проверяем, что кресло поехало
const x0 = await host.evaluate(() => [...__game.players.values()].find(p => p.name === 'Артур').x);
await phones[0].evaluate(() => { window.__tg = 22; });
await sleep(1500);
const st = await host.evaluate(() => { const p = [...__game.players.values()].find(p => p.name === 'Артур'); return { x: p.x, ix: p.input.x, iy: p.input.y }; });
console.log('tilt test: x0', x0.toFixed(2), '->', st.x.toFixed(2), 'input', st.ix.toFixed(2), st.iy.toFixed(2));
await phones[0].evaluate(() => { window.__tg = 0; });
// таран с телефона
await phones[0].locator('#dash').dispatchEvent('pointerdown');
await sleep(400);
const cd = await host.evaluate(() => { const p = [...__game.players.values()].find(p => p.name === 'Артур'); return __game.cooldownLeft(p); });
console.log('dash cooldown on host after phone press (ms):', Math.round(cd));
await phones[0].screenshot({ path: OUT + '06-phone-controller-cooldown.png' });
await phones[2].screenshot({ path: OUT + '07-phone-touch-fallback.png' });
await host.evaluate(() => { document.querySelector('#btnBots').click(); document.querySelector('#btnBots').click(); }); // +8 ботов
await sleep(2500);
await host.screenshot({ path: OUT + '01-host-lobby-qr.png' });

// старт
await host.keyboard.press('Space');
await sleep(1200);
await host.screenshot({ path: OUT + '02a-host-countdown.png' });
// ждём предупреждения об обвале (кольцо мигает) + бонус
await host.waitForFunction(() => __game.phase === 'play' && __game.rings.some(r => r.state === 'warn'), null, { timeout: 30000 });
await sleep(900);
await host.screenshot({ path: OUT + '02-host-gameplay-crumble-warning.png' });
await host.waitForFunction(() => __game.bonuses.some(b => b.landed) || __game.rings.filter(r => r.state === 'fallen').length >= 1, null, { timeout: 30000 });
await sleep(600);
await host.screenshot({ path: OUT + '03-host-gameplay-bonus-falling-ring.png' });
await host.waitForFunction(() => __game.phase === 'play' && __game.bonuses.some(b => b.landed), null, { timeout: 30000 }).catch(() => {});
await sleep(300);
await host.screenshot({ path: OUT + '03b-host-bonus-on-floor.png' });
// момент падения: сталкиваем бота с левого края (детерминированно, чтобы было видно в кадре)
await host.evaluate(() => { const p = [...__game.players.values()].find(p => p.isBot && p.alive); if (p) { p.x = -__game.radius + 0.3; p.y = 0.5; p.vx = -9; p.vy = 1; } });
let shotFall = false;
for (let i = 0; i < 100 && !shotFall; i++) {
  const f = await host.evaluate(() => [...__game.players.values()].some(p => p.state === 'falling' && p.fallT > 0.45 && p.fallT < 1.1));
  if (f) { await host.screenshot({ path: OUT + '04-host-fall-ragdoll.png' }); shotFall = true; }
  else await sleep(60);
}
console.log('fall shot:', shotFall);
// телефон вылетевшего
await host.evaluate(() => { const p = [...__game.players.values()].find(p => p.name === 'Маша'); if (p && p.alive) { p.x = 40; } });
await sleep(1500);
await phones[2].screenshot({ path: OUT + '08-phone-eliminated.png' });
await host.waitForFunction(() => __game.phase === 'over', null, { timeout: 180000 });
await sleep(1800);
await host.screenshot({ path: OUT + '09-host-winner.png' });
const res = await host.evaluate(() => ({ len: Math.round(window.__roundLen||0), winner: __game.winner && __game.winner.name, feed: __game.feed.map(f => f.txt) }));
console.log('round length (s):', res.len, 'winner', res.winner, 'feed', res.feed.slice(0, 3));
for (let i = 0; i < 3; i++) await phones[i].screenshot({ path: OUT + `10-phone${i}-end.png` });
// ещё раунд
await host.click('#btnAgain', { force: true });
await sleep(1500);
console.log('again phase', await host.evaluate(() => __game.phase));
console.log('ERRORS:\n' + (errors.join('\n') || 'none'));
await browser.close();
