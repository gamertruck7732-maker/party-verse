// Appwrite sign-in for the browser. The game server verifies identity with a short-lived JWT
// and does every write itself, so players can't edit their own coins or unlocks.
import { Client, Account, ID } from '/vendor/appwrite.js';

const friendly = (e) => {
  const m = e?.message || String(e);
  if (/Invalid credentials/i.test(m)) return 'Wrong email or password.';
  if (/already exists/i.test(m)) return 'An account with this email already exists. Try signing in.';
  if (/password/i.test(m) && /8/.test(m)) return 'Password must be at least 8 characters.';
  if (/Rate limit/i.test(m)) return 'Too many attempts. Wait a minute and try again.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Could not reach the account server. Check this site is added as a Web platform in Appwrite.';
  return m;
};

export class Auth {
  constructor() { this.enabled = false; this.user = null; }
  async init() {
    try {
      const cfg = globalThis.PV_CONFIG || await fetch('/api/config').then(r => r.json());
      if (!cfg.auth) return this;
      this.cfg = cfg;
      this.client = new Client().setEndpoint(cfg.endpoint).setProject(cfg.project);
      this.account = new Account(this.client);
      this.enabled = true;
      try { this.user = await this.account.get(); } catch { this.user = null; }
      // a guest's anonymous session (Live London uses one so guests can meet friends) isn't a signed-in account
      if (this.user && !this.user.email && !this.user.phone) { this.guestUser = this.user; this.user = null; }
      this.share();
    } catch (e) { console.warn('auth init failed', e); }
    return this;
  }
  // Live London guests: an anonymous Appwrite session, so they can find friends in a city without an account
  async ensureSession() {
    if (!this.enabled) return null;
    if (this.user || this.guestUser) return this.user || this.guestUser;
    try { await this.account.createAnonymousSession(); this.guestUser = await this.account.get(); } catch (e) { console.warn('guest session failed', e?.message); }
    return this.guestUser;
  }
  async dropGuest() { if (this.guestUser) { try { await this.account.deleteSession({ sessionId: 'current' }); } catch {} this.guestUser = null; } }
  async signIn(email, password) {
    await this.dropGuest();
    try {
      await this.account.createEmailPasswordSession({ email, password });
      this.user = await this.account.get();
      this.share();
    } catch (e) { throw new Error(friendly(e)); }
  }
  async signUp(name, email, password) {
    await this.dropGuest();
    try {
      await this.account.create({ userId: ID.unique(), email, password, name });
    } catch (e) { throw new Error(friendly(e)); }
    await this.signIn(email, password);
  }
  async signOut() {
    try { await this.account.deleteSession({ sessionId: 'current' }); } catch { /* already gone */ }
    this.user = null; this.share();
  }
  // solo mode (no game server) signs in with the same account and reads the player's own profile to start from
  share() {
    globalThis.__pvAuthUser = this.user;
    globalThis.__pvReadProfile = this.user ? async (id) => {
      const db = this.cfg.db || 'partyverse', table = this.cfg.table || 'profiles';
      return this.client.call('get', new URL(`${this.cfg.endpoint}/tablesdb/${db}/tables/${table}/rows/${encodeURIComponent(id)}`), { 'content-type': 'application/json', 'X-Appwrite-Project': this.cfg.project });
    } : null;
    // Live London saves each player's progress to their own row in ll_profiles (only they can read or change it)
    const row = (id) => new URL(`${this.cfg.endpoint}/tablesdb/${this.cfg.db || 'partyverse'}/tables/ll_profiles/rows/${encodeURIComponent(id)}`);
    globalThis.__llCloud = this.user && this.cfg.live ? {
      get: (id) => this.client.call('get', row(id), { 'content-type': 'application/json', 'X-Appwrite-Project': this.cfg.project }),
      put: (id, data) => this.client.call('put', row(id), { 'content-type': 'application/json', 'X-Appwrite-Project': this.cfg.project }, { data, permissions: [`read("user:${id}")`, `update("user:${id}")`, `delete("user:${id}")`] }),
    } : null;
  }
  async jwt() {
    const r = await this.account.createJWT();
    return r.jwt;
  }
}
