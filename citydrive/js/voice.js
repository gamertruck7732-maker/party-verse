// Voice chat: peer-to-peer WebRTC audio. The server only tells us which players we may connect to
// (mutual friends in the same room, both with voice on and allowed), and relays the connection setup.
// Push-to-talk by default: hold V, or hold the mic button on touch screens.
const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];

export class Voice {
  constructor({ net, toast, onChange }) {
    Object.assign(this, { net, toast, onChange });
    this.on = false; this.mode = localStorage.getItem('pv-voice-mode') || 'ptt';
    this.peers = new Map();        // id -> { pc, audio, level }
    this.muted = new Set();        // ids you've muted
    this.talking = false; this.speaking = new Set();
    net.on('voicePeers', (m) => this.sync(m.ids || []));
    net.on('rtc', (m) => this.signal(m.from, m.d));
    setInterval(() => this.meter(), 120);
  }
  async enable(on) {
    if (on && !this.stream) {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      } catch { this.toast('Microphone permission is needed for voice chat'); return false; }
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.myLevel = this.analyser(this.stream);
    }
    this.on = !!on;
    if (!on) { for (const id of [...this.peers.keys()]) this.drop(id); this.stream?.getTracks().forEach(t => t.stop()); this.stream = null; }
    this.applyTalk();
    this.net.send({ t: 'voice', on: this.on });
    this.onChange?.();
    return true;
  }
  setMode(m) { this.mode = m; localStorage.setItem('pv-voice-mode', m); this.applyTalk(); this.onChange?.(); }
  setTalking(t) { this.talking = t; this.applyTalk(); this.onChange?.(); }
  applyTalk() { const live = this.on && (this.mode === 'open' || this.talking); this.stream?.getAudioTracks().forEach(t => { t.enabled = live; }); this.live = live; }
  mute(id, m) { m ? this.muted.add(id) : this.muted.delete(id); const p = this.peers.get(id); if (p?.audio) p.audio.muted = m; this.onChange?.(); }
  analyser(stream) {
    const a = this.ctx.createAnalyser(); a.fftSize = 256;
    this.ctx.createMediaStreamSource(stream).connect(a);
    const buf = new Uint8Array(a.frequencyBinCount);
    return () => { a.getByteTimeDomainData(buf); let s = 0; for (const v of buf) s += (v - 128) ** 2; return Math.sqrt(s / buf.length) / 128; };
  }
  meter() {
    const was = [...this.speaking].join();
    this.speaking.clear();
    if (this.live && this.myLevel && this.myLevel() > 0.04) this.speaking.add('me');
    for (const [id, p] of this.peers) if (p.level && !this.muted.has(id) && p.level() > 0.04) this.speaking.add(id);
    if ([...this.speaking].join() !== was) this.onChange?.();
  }
  // the server's list of who we should be connected to
  sync(ids) {
    this.allowed = new Set(ids);
    for (const id of [...this.peers.keys()]) if (!this.allowed.has(id)) this.drop(id);
    if (!this.on) return;
    for (const id of ids) if (!this.peers.has(id) && (this.net.id || '') < id) this.connect(id, true);   // lower id makes the offer
    this.onChange?.();
  }
  connect(id, offer) {
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const peer = { pc, audio: null, level: null };
    this.peers.set(id, peer);
    this.stream?.getTracks().forEach(t => pc.addTrack(t, this.stream));
    pc.onicecandidate = (e) => { if (e.candidate) this.net.send({ t: 'rtc', to: id, d: { ice: e.candidate } }); };
    pc.ontrack = (e) => {
      const a = new Audio(); a.srcObject = e.streams[0]; a.autoplay = true; a.muted = this.muted.has(id); a.play?.().catch(() => {});
      peer.audio = a; if (this.ctx) peer.level = this.analyser(e.streams[0]);
      this.onChange?.();
    };
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) this.drop(id); };
    if (offer) pc.createOffer().then(o => pc.setLocalDescription(o)).then(() => this.net.send({ t: 'rtc', to: id, d: { sdp: pc.localDescription } })).catch(() => this.drop(id));
    return peer;
  }
  async signal(from, d) {
    if (!this.on || !d) return;
    let p = this.peers.get(from);
    if (!p) { if (this.allowed && !this.allowed.has(from)) return; p = this.connect(from, false); }
    const pc = p.pc;
    try {
      if (d.sdp) {
        await pc.setRemoteDescription(d.sdp);
        if (d.sdp.type === 'offer') { await pc.setLocalDescription(await pc.createAnswer()); this.net.send({ t: 'rtc', to: from, d: { sdp: pc.localDescription } }); }
        for (const c of p.queued || []) await pc.addIceCandidate(c).catch(() => {});
        p.queued = null;
      } else if (d.ice) {
        if (!pc.remoteDescription) (p.queued ||= []).push(d.ice); else await pc.addIceCandidate(d.ice).catch(() => {});
      }
    } catch { /* a stale offer; the next sync retries */ }
  }
  drop(id) { const p = this.peers.get(id); if (!p) return; p.pc.close(); if (p.audio) p.audio.srcObject = null; this.peers.delete(id); this.onChange?.(); }
  connected() { return [...this.peers].filter(([, p]) => p.pc.connectionState === 'connected').map(([id]) => id); }
}
