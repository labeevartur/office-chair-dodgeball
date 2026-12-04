// Тестовая замена PeerJS: те же события/методы, транспорт — через ретранслятор Playwright.
(function () {
  class Em {
    constructor() { this._h = {}; }
    on(e, f) { (this._h[e] = this._h[e] || []).push(f); return this; }
    emit(e, ...a) { (this._h[e] || []).forEach(f => { try { f(...a); } catch (err) { console.error(err); } }); }
  }
  const peers = new Map(), conns = new Map();
  const post = m => window.__mockSend(m);
  window.__mockRecv = m => {
    if (m.type === 'connect') {
      const p = peers.get(m.to); if (!p) return;
      const c = new DataConnection(p, m.from, m.connId); c.open = true;
      p.emit('connection', c); post({ type: 'accept', connId: m.connId, to: m.from });
      setTimeout(() => c.emit('open'), 5);
    } else if (m.type === 'accept') {
      const c = conns.get(m.connId); if (c && !c.open) { c.open = true; clearTimeout(c._to); c.emit('open'); }
    } else if (m.type === 'data') {
      const c = conns.get(m.connId); if (c && c.peerObj.id === m.to && c.open) c.emit('data', JSON.parse(m.payload));
    } else if (m.type === 'close') {
      const c = conns.get(m.connId); if (c && c.peerObj.id === m.to && c.open) { c.open = false; c.emit('close'); }
    }
  };
  class DataConnection extends Em {
    constructor(peerObj, remote, connId) { super(); this.peerObj = peerObj; this.peer = remote; this.connId = connId; this.open = false; conns.set(connId + ':' + peerObj.id, this); conns.set(connId, this); }
    send(d) { if (!this.open) return; post({ type: 'data', connId: this.connId, to: this.peer, payload: JSON.stringify(d) }); }
    close() { if (!this.open) return; this.open = false; post({ type: 'close', connId: this.connId, to: this.peer }); this.emit('close'); }
  }
  // у входящего и исходящего соединения один connId, но разные владельцы
  const origRecv = window.__mockRecv;
  window.__mockRecv = m => {
    if (m.type === 'data' || m.type === 'close') {
      const c = conns.get(m.connId + ':' + m.to);
      if (!c) return;
      if (m.type === 'data' && c.open) c.emit('data', JSON.parse(m.payload));
      if (m.type === 'close' && c.open) { c.open = false; c.emit('close'); }
      return;
    }
    if (m.type === 'accept') { const c = conns.get(m.connId + ':' + m.to); if (c && !c.open) { c.open = true; clearTimeout(c._to); c.emit('open'); } return; }
    origRecv(m);
  };
  class Peer extends Em {
    constructor(id, opts) {
      super();
      if (typeof id !== 'string') id = 'anon-' + Math.random().toString(36).slice(2);
      this.id = id; this.destroyed = false; this.disconnected = false;
      peers.set(id, this);
      setTimeout(() => this.emit('open', id), 50);
    }
    connect(to) {
      const connId = Math.random().toString(36).slice(2);
      const c = new DataConnection(this, to, connId);
      post({ type: 'connect', from: this.id, to, connId });
      c._to = setTimeout(() => { if (!c.open) this.emit('error', { type: 'peer-unavailable', message: 'no peer ' + to }); }, 3000);
      return c;
    }
    reconnect() {} destroy() { this.destroyed = true; peers.delete(this.id); }
  }
  window.Peer = Peer;
})();
