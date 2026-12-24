// Social layer: friends, presence, invites, voice-chat signalling and parental controls.
//
// Safety rules enforced here, not just in the browser:
//  - Voice only ever connects two players who are mutual friends, in the same room, both with voice on,
//    and both allowed voice by their parental settings.
//  - Friend requests can be switched off by parental controls (both sending and receiving).
//  - Chat is filtered per receiver: "quick chat only" hides typed messages, "off" hides all player chat.
//  - Public matchmaking can be switched off; then only private rooms and rooms a friend is in.
//  - Daily time limit counted on the server for accounts.
// Signed-in players keep friends and parental settings on their Appwrite profile; guests keep them on their device.
import crypto from 'node:crypto';

export const DEFAULT_PARENTAL = { chat: 'full', voice: true, friends: true, publicPlay: true, limit: 0 };
const CHAT_LEVELS = ['full', 'quick', 'off'];
const today = () => new Date().toISOString().slice(0, 10);

function cleanPar(s) {
  s = s && typeof s === 'object' ? s : {};
  return {
    chat: CHAT_LEVELS.includes(s.chat) ? s.chat : 'full',
    voice: s.voice !== false, friends: s.friends !== false, publicPlay: s.publicPlay !== false,
    limit: Math.max(0, Math.min(600, Math.round(+s.limit || 0))),
  };
}
const hashPin = (pin, salt) => crypto.scryptSync(String(pin), salt, 32).toString('hex');
// six-character friend code from the player's id (no I, O, 0 or 1 so it reads clearly)
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function codeOf(uid) {
  const h = crypto.createHash('sha256').update('pv-friend:' + uid).digest();
  let s = ''; for (let i = 0; i < 6; i++) s += ALPHA[h[i] % ALPHA.length];
  return s;
}

export function createSocial({ wss, acct, GAMES, clean }) {
  const online = new Map();          // uid -> player
  const uidOf = (p) => p.user ? 'u:' + p.user.id : p.gid ? 'g:' + p.gid : null;
  const send = (p, m) => p?.ws?.readyState === 1 && p.ws.send(JSON.stringify(m));
  const par = (p) => p.par || DEFAULT_PARENTAL;
  const mutual = (a, b) => !!(a && b && a.uid && b.uid && a.friends?.has(b.uid) && b.friends?.has(a.uid) && !a.blocked?.has(b.uid) && !b.blocked?.has(a.uid));

  function register(p) {
    const old = p.uid, uid = uidOf(p);
    if (old && old !== uid && online.get(old) === p) online.delete(old);
    p.uid = uid; p.code = uid ? codeOf(uid) : null;
    if (uid) online.set(uid, p);
  }
  // friends and blocks for this player: from the account, or from the guest's device
  function loadLists(p, fromHello) {
    p.reqs ||= new Map();
    if (p.user) {
      const s = p.user.social || { f: [], b: [] };
      p.friends = new Map((s.f || []).map(f => [f.u, f.n]));
      p.blocked = new Set(s.b || []);
      p.parStore = p.user.parental || null;
      p.par = cleanPar(p.parStore?.settings);
    } else {
      const f = Array.isArray(fromHello?.friends) ? fromHello.friends.slice(0, 200) : [];
      p.friends = new Map(f.filter(x => x && typeof x.u === 'string' && /^[ug]:[\w-]{4,64}$/.test(x.u)).map(x => [x.u, clean(x.n, 16) || 'Friend']));
      p.blocked = new Set((Array.isArray(fromHello?.blocked) ? fromHello.blocked : []).filter(x => typeof x === 'string').slice(0, 200));
      p.par = cleanPar(fromHello?.parental);
      p.guestUsed = Math.max(0, +fromHello?.usedToday || 0);
    }
  }
  function persist(p) {
    if (!p.user) return;
    p.user.social = { f: [...p.friends].map(([u, n]) => ({ u, n })), b: [...p.blocked] };
    acct.save(p.user);
  }
  function statusOf(f) {
    if (!f) return { online: false, status: 'Offline' };
    const r = f.room;
    if (!r) return { online: true, status: 'Online' };
    const playing = r.round && !r.round.ended ? `Playing ${GAMES[r.round.game]?.name || 'a game'}` : r.isPublic ? 'In a public lobby' : 'In a private room';
    const joinable = r.humans().length < 16;
    return { online: true, status: playing, code: joinable ? r.code : null };
  }
  function listFor(p) {
    const list = [...p.friends].map(([u, n]) => {
      const f = online.get(u), mut = mutual(p, f);
      const st = mut ? statusOf(f) : { online: false, status: f ? 'Waiting for them to add you back' : 'Offline' };
      return { u, n: f?.name || n, ...st, voice: !!(mut && f.voiceOn && f.room && f.room === p.room) };
    }).sort((a, b) => (b.online - a.online) || a.n.localeCompare(b.n));
    return { t: 'friends', code: p.code, list, reqs: [...p.reqs].map(([u, n]) => ({ u, n })), blocked: [...p.blocked], parental: publicPar(p), used: usedToday(p) };
  }
  function pushFriends(p) {
    if (!p?.uid) return;
    const m = listFor(p), key = JSON.stringify(m);
    if (key !== p.lastFriends) { p.lastFriends = key; send(p, m); }
  }
  function publicPar(p) { return { ...par(p), locked: p.user ? !!p.parStore?.pin : false, account: !!p.user }; }
  function usedToday(p) {
    if (!p.user) return p.guestUsed || 0;
    const u = p.parStore?.used; return u && u.d === today() ? u.m : 0;
  }
  const overLimit = (p) => par(p).limit > 0 && usedToday(p) >= par(p).limit;

  // ---- voice: who each player should be connected to ----
  function voiceOk(a, b) {
    return a !== b && a.room && a.room === b.room && a.voiceOn && b.voiceOn && par(a).voice && par(b).voice && mutual(a, b);
  }
  function pushVoice(room) {
    if (!room) return;
    const people = [...room.players.values()].filter(x => !x.bot);
    for (const a of people) {
      const ids = people.filter(b => voiceOk(a, b)).map(b => b.id).sort();
      const key = ids.join(',');
      if (key !== a.lastVoice) { a.lastVoice = key; send(a, { t: 'voicePeers', ids }); }
    }
  }
  function refresh(p) {
    pushFriends(p);
    for (const u of p.friends?.keys() || []) pushFriends(online.get(u));
    pushVoice(p.room);
  }
  // keep friend lists and voice links fresh (status changes when rounds start and end)
  setInterval(() => {
    for (const c of wss.clients) if (c.player?.uid) pushFriends(c.player);
    const rooms = new Set([...wss.clients].map(c => c.player?.room).filter(Boolean));
    for (const r of rooms) pushVoice(r);
  }, 3000);

  function addFriend(p, q) {
    if (!p.uid || !q?.uid || p === q) return send(p, { t: 'socialErr', text: 'That player could not be found. They need to be online.' });
    if (!par(p).friends) return send(p, { t: 'socialErr', text: 'Friend requests are turned off in parental controls.' });
    if (p.friends.has(q.uid) && mutual(p, q)) return send(p, { t: 'socialErr', text: `You are already friends with ${q.name}.` });
    if (p.blocked.has(q.uid) || q.blocked?.has(p.uid) || !par(q).friends) return send(p, { t: 'socialErr', text: `${q.name} can't receive friend requests right now.` });
    // if they already asked you, this accepts
    if (p.reqs.has(q.uid)) return accept(p, q.uid);
    if (now() - (p.lastReq || 0) < 1500) return;
    p.lastReq = now();
    q.reqs ||= new Map(); q.reqs.set(p.uid, p.name);
    p.friends.set(q.uid, q.name); persist(p);                 // your side is saved now; it becomes mutual when they accept
    send(q, { t: 'friendReq', u: p.uid, n: p.name });
    send(p, { t: 'socialOk', text: `Friend request sent to ${q.name}.` });
    refresh(p); pushFriends(q);
  }
  function accept(p, u) {
    const q = online.get(u);
    if (!p.reqs.has(u)) return;
    p.reqs.delete(u);
    if (!par(p).friends) return send(p, { t: 'socialErr', text: 'Friend requests are turned off in parental controls.' });
    const name = q?.name || 'Friend';
    p.friends.set(u, name); persist(p);
    if (q) { q.friends.set(p.uid, p.name); persist(q); send(q, { t: 'socialOk', text: `${p.name} accepted your friend request.` }); }
    send(p, { t: 'socialOk', text: `You and ${name} are now friends.` });
    refresh(p); if (q) refresh(q);
  }
  const now = () => Date.now();

  return {
    par, overLimit, mutual,
    // the client says hello with its device id and (for guests) its saved lists
    hello(p, m) {
      if (!p.user && typeof m.gid === 'string' && /^[\w-]{8,64}$/.test(m.gid)) p.gid = m.gid;
      if (!p.user) loadLists(p, m);
      register(p); refresh(p);
    },
    authed(p) { loadLists(p); register(p); refresh(p); },
    loggedOut(p, m) { loadLists(p, m); register(p); refresh(p); },
    roomChanged(p) { refresh(p); },
    closed(p) {
      if (p.uid && online.get(p.uid) === p) online.delete(p.uid);
      for (const u of p.friends?.keys() || []) pushFriends(online.get(u));
    },
    // who may see a chat message from `from`
    chatTo(from, to, quick) {
      if (to.blocked?.has(from.uid) || from.blocked?.has(to.uid)) return false;
      const lv = par(to).chat;
      return lv === 'full' || (lv === 'quick' && quick);
    },
    canSend(p, quick) {
      const lv = par(p).chat;
      if (lv === 'off') return 'Chat is turned off in parental controls.';
      if (lv === 'quick' && !quick) return 'Only quick chat is allowed by parental controls.';
      return null;
    },
    canQuick(p) {
      if (overLimit(p)) return "Today's play time is used up. Ask a parent for more time.";
      if (!par(p).publicPlay) return 'Public games are turned off in parental controls. Create a private room, or join a friend.';
      return null;
    },
    canJoin(p, room) {
      if (overLimit(p)) return "Today's play time is used up. Ask a parent for more time.";
      if (room.isPublic && !par(p).publicPlay && ![...room.players.values()].some(q => mutual(p, q))) return 'Public games are turned off in parental controls. You can join rooms your friends are in.';
      return null;
    },
    handle(p, m) {
      switch (m.t) {
        case 'frAdd': {
          if (m.code) { const code = clean(m.code, 8).toUpperCase().replace(/[^A-Z0-9]/g, ''); addFriend(p, [...online.values()].find(q => q.code === code)); }
          else if (m.id) addFriend(p, p.room?.players.get(m.id));
          return true;
        }
        case 'frAccept': accept(p, String(m.u)); return true;
        case 'frDecline': p.reqs?.delete(String(m.u)); refresh(p); return true;
        case 'frRemove': {
          const u = String(m.u), q = online.get(u);
          p.friends.delete(u); persist(p);
          if (q) { q.friends.delete(p.uid); persist(q); refresh(q); }
          refresh(p); return true;
        }
        case 'frBlock': {
          const u = String(m.u), q = online.get(u);
          p.friends.delete(u); p.reqs?.delete(u); p.blocked.add(u); persist(p);
          if (q) { q.friends.delete(p.uid); q.reqs?.delete(p.uid); persist(q); refresh(q); }
          send(p, { t: 'socialOk', text: 'Blocked. They can no longer message, add or talk to you.' });
          refresh(p); return true;
        }
        case 'frUnblock': p.blocked.delete(String(m.u)); persist(p); refresh(p); return true;
        case 'invite': {
          const q = online.get(String(m.u));
          if (!q || !mutual(p, q) || !p.room) return true;
          if (now() - (p.lastInvite || 0) < 2000) return true;
          p.lastInvite = now();
          send(q, { t: 'invited', u: p.uid, n: p.name, code: p.room.code, status: statusOf(p).status });
          send(p, { t: 'socialOk', text: `Invite sent to ${q.name}.` });
          return true;
        }
        case 'voice': {
          p.voiceOn = !!m.on && par(p).voice;
          if (m.on && !par(p).voice) send(p, { t: 'socialErr', text: 'Voice chat is turned off in parental controls.' });
          pushVoice(p.room); return true;
        }
        case 'rtc': {
          const q = p.room?.players.get(String(m.to));
          if (q && voiceOk(p, q)) send(q, { t: 'rtc', from: p.id, d: m.d });
          return true;
        }
        case 'tick': {                              // one minute of play
          if (p.user) {
            p.parStore ||= {}; const u = p.parStore.used;
            p.parStore.used = u && u.d === today() ? { d: u.d, m: u.m + 1 } : { d: today(), m: 1 };
            p.user.parental = p.parStore; if (p.parStore.used.m % 5 === 0) acct.save(p.user);
          } else p.guestUsed = (p.guestUsed || 0) + 1;
          if (overLimit(p)) send(p, { t: 'timesUp' });
          pushFriends(p);
          return true;
        }
        case 'parental': {
          // accounts: settings live on the server and need the PIN once one is set
          if (p.user) {
            const st = p.parStore || {};
            if (st.pin && hashPin(m.pin || '', st.salt) !== st.pin) { send(p, { t: 'parentalErr', text: 'That PIN is not right.' }); return true; }
            if (m.check) { send(p, { t: 'parentalOk', check: true }); return true; }
            const next = { ...st, settings: cleanPar(m.settings || st.settings) };
            if (m.newPin !== undefined) {
              if (m.newPin === '') { delete next.pin; delete next.salt; }
              else if (/^\d{4,8}$/.test(String(m.newPin))) { next.salt = crypto.randomBytes(12).toString('hex'); next.pin = hashPin(m.newPin, next.salt); }
              else { send(p, { t: 'parentalErr', text: 'Use 4 to 8 digits for the PIN.' }); return true; }
            }
            p.parStore = next; p.user.parental = next; p.par = cleanPar(next.settings); acct.save(p.user);
          } else {
            p.par = cleanPar(m.settings);           // guests: the PIN is checked on the device
          }
          if (!par(p).voice) p.voiceOn = false;
          send(p, { t: 'parentalOk', parental: publicPar(p) });
          refresh(p); return true;
        }
      }
      return false;
    },
  };
}
