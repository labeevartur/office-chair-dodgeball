import { chromium } from 'playwright-core';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox','--disable-features=WebRtcHideLocalIpsWithMdns'] });
const a = await browser.newPage(); const b = await (await browser.newContext()).newPage();
for (const [p,t] of [[a,'A'],[b,'B']]) { p.on('console', m => console.log(t, m.text().slice(0,200))); await p.goto('http://127.0.0.1:8817/play.html'); }
await a.evaluate(() => { window.pa = new Peer('ocdb-test-zz91', { debug: 2 }); pa.on('open', id => console.log('A open', id)); pa.on('connection', c => { console.log('A got conn'); c.on('open', () => console.log('A conn open')); c.on('data', d => console.log('A data', JSON.stringify(d))); }); pa.on('error', e => console.log('A err', e.type)); });
await sleep(3000);
await b.evaluate(() => { window.pb = new Peer({ debug: 2 }); pb.on('open', id => { console.log('B open', id); const c = pb.connect('ocdb-test-zz91', { serialization: 'json', reliable: false }); c.on('open', () => { console.log('B conn open'); c.send({ hi: 1 }); }); c.on('error', e => console.log('B cerr', e)); }); pb.on('error', e => console.log('B err', e.type)); });
await sleep(10000);
await browser.close();
