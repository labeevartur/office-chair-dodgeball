import { chromium } from 'playwright-core';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('console', m => console.log('console', m.type(), m.text()));
await page.goto('http://127.0.0.1:8817/index.html?room=T1&bots=8');
await sleep(3000);
console.log(await page.evaluate(async () => {
  let n = 0; const t0 = performance.now();
  await new Promise(r => { const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else r(); }; requestAnimationFrame(f); });
  return { fps: n / 2, chips: document.querySelectorAll('.chip').length, pc: document.querySelector('#pCount').textContent, size: __game.players.size, ph: __game.phase };
}));
await browser.close();
