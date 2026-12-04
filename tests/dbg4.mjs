import { chromium } from 'playwright-core';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox','--disable-features=WebRtcHideLocalIpsWithMdns'] });
const a = await browser.newPage();
a.on('console', m => console.log(m.text().slice(0,250)));
await a.goto('http://127.0.0.1:8817/play.html');
await a.evaluate(async () => {
  const p1 = new RTCPeerConnection(), p2 = new RTCPeerConnection();
  p1.onicecandidate = e => { if (e.candidate) { console.log('c1', e.candidate.candidate); p2.addIceCandidate(e.candidate); } };
  p2.onicecandidate = e => { if (e.candidate) { console.log('c2', e.candidate.candidate); p1.addIceCandidate(e.candidate); } };
  p1.oniceconnectionstatechange = () => console.log('p1 ice', p1.iceConnectionState);
  const dc = p1.createDataChannel('x'); dc.onopen = () => console.log('DC OPEN');
  const o = await p1.createOffer(); await p1.setLocalDescription(o); await p2.setRemoteDescription(o);
  const an = await p2.createAnswer(); await p2.setLocalDescription(an); await p1.setRemoteDescription(an);
});
await sleep(5000);
await browser.close();
