import { chromium } from 'playwright-core';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const a = await browser.newPage(); const b = await (await browser.newContext()).newPage();
for (const [p,t] of [[a,'A'],[b,'B']]) { p.on('console', m => console.log(t, m.text().slice(0,200))); await p.goto('http://127.0.0.1:8817/play.html'); }
const cfg = { iceServers: [{ urls: ['turn:eu-0.turn.peerjs.com:3478?transport=tcp','turn:eu-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' }] };
await a.evaluate((cfg) => { window.pa = new Peer('ocdb-test-zz92', { debug: 1, config: cfg }); pa.on('open', id => console.log('A open', id)); pa.on('connection', c => { console.log('A got conn'); c.on('open', () => console.log('A conn open')); c.on('data', d => console.log('A data', JSON.stringify(d))); }); });
await sleep(3000);
await b.evaluate((cfg) => { window.pb = new Peer({ debug: 1, config: cfg }); pb.on('open', id => { const c = pb.connect('ocdb-test-zz92', { serialization: 'json' }); c.on('open', () => { console.log('B conn open'); c.send({ hi: 1 }); }); }); }, cfg);
await sleep(15000);
await browser.close();
