// WebSocket client with server clock sync.
export class Net {
  constructor() {
    this.handlers = {};
    this.offset = 0;          // serverTime - localTime
    this.samples = [];
    this.id = null;
    this.open = false;
  }
  connect() {
    return new Promise((resolve) => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      this.ws = new WebSocket(`${proto}://${location.host}/ws`);
      this.ws.onopen = () => {
        this.open = true;
        this.ping();
        this.pingTimer = setInterval(() => this.ping(), 2000);
      };
      this.ws.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.t === 'pong') return this.onPong(m);
        if (m.t === 'welcome') { this.id = m.id; resolve(); }
        (this.handlers[m.t] || []).forEach(fn => fn(m));
      };
      this.ws.onclose = () => {
        this.open = false;
        clearInterval(this.pingTimer);
        (this.handlers.close || []).forEach(fn => fn());
      };
    });
  }
  on(t, fn) { (this.handlers[t] ||= []).push(fn); }
  send(m) { if (this.open) this.ws.send(JSON.stringify(m)); }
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
