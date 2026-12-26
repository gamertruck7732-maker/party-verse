// WebSocket client with server clock sync.
export class Net {
  constructor() {
    this.handlers = {};
    this.offset = 0;          // serverTime - localTime
    this.samples = [];
    this.id = null;
    this.open = false;
  }
  // The PARTYVERSE server by default. The City Drive website sets PV_SERVER and PV_SOLO: if the server can't be
  // reached (asleep, suspended, offline), the game runs its own copy of the server code in the page instead.
  connect() {
    return new Promise((resolve) => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const url = globalThis.PV_SERVER || `${proto}://${location.host}/ws`;
      let settled = false;
      const solo = async () => {
        if (settled || this.solo) return; settled = true;
        try { this.ws.onclose = null; this.ws.close(); } catch {}
        const { localSocket } = await import('./core/localserver.js');
        this.solo = true; this.wire(localSocket(), resolve);
        (this.handlers.solo || []).forEach(fn => fn());
      };
      // Live London: the game always runs in the page; friends connect browser to browser (core/peers.js)
      if (globalThis.PV_LOCAL) return import('./core/localserver.js').then(({ localSocket }) => { this.local = true; this.wire(localSocket(), resolve); });
      try { this.ws = new WebSocket(url); } catch { return solo(); }
      if (globalThis.PV_SOLO) {
        const t = setTimeout(solo, 9000);            // a sleeping free server takes a while to wake; a suspended one never answers
        this.ws.addEventListener('error', () => { if (!this.open) { clearTimeout(t); solo(); } });
        this.ws.addEventListener('open', () => { clearTimeout(t); settled = true; });
      }
      this.wire(this.ws, resolve);
    });
  }
  wire(ws, resolve) {
    this.ws = ws;
    {
      this.ws.onopen = () => {
        this.open = true;
        this.ping();
        this.pingTimer = setInterval(() => this.ping(), 2000);
      };
      this.ws.onmessage = (e) => {
        let m = JSON.parse(e.data);
        if (m.t === 'pong') return this.onPong(m);
        if (this.mix) m = this.mix.in(m);
        if (m.t === 'welcome') { this.id = m.id; resolve(); }
        (this.handlers[m.t] || []).forEach(fn => fn(m));
      };
      this.ws.onclose = () => {
        this.open = false;
        clearInterval(this.pingTimer);
        (this.handlers.close || []).forEach(fn => fn());
      };
    }
  }
  on(t, fn) { (this.handlers[t] ||= []).push(fn); }
  send(m) { if (this.mix?.out(m)) return; if (this.open) this.ws.send(JSON.stringify(m)); }
  ping() { this.send({ t: 'ping', c: performance.now() }); }
  onPong(m) {
    const t1 = performance.now();
    const rtt = t1 - m.c;
    this.rtt = rtt;
    // server time at the moment we received = s + rtt/2
    const off = m.s + rtt / 2 - (performance.timeOrigin + t1);
    this.samples.push({ off, rtt });
    if (this.samples.length > 8) this.samples.shift();
    const best = [...this.samples].sort((a, b) => a.rtt - b.rtt).slice(0, 3);
    this.offset = best.reduce((s, x) => s + x.off, 0) / best.length;
  }
  serverNow() { return performance.timeOrigin + performance.now() + this.offset; }
}
