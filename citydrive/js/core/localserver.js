// Solo mode: the PARTYVERSE game server running inside this page, for when the real one can't be reached.
// Same rooms, City Drive jobs, pay and shops (it's the same code), with progress saved on this device.
import { createCore } from './servercore.js';
import * as acct from './localaccounts.js';

// friends, voice and parental controls need the real server; in solo mode there's nobody else to talk to
const createSocial = () => ({
  handle: () => false, hello() {}, authed() {}, loggedOut() {}, closed() {},
  roomChanged() {},
  canQuick: () => null, canJoin: () => null, canSend: () => null, overLimit: () => false, chatTo: () => true,
});
let core = null;
// a pair of pretend sockets: what the game sends arrives at the core, and back
export function localSocket() {
  core ||= createCore({ acct, createSocial });
  const listeners = { message: [], close: [] };
  const client = { readyState: 1, onopen: null, onmessage: null, onclose: null,
    send(str) { setTimeout(() => listeners.message.forEach(f => f(str)), 0); },
    close() { client.readyState = 3; listeners.close.forEach(f => f()); client.onclose?.(); } };
  const server = { readyState: 1, player: null,
    send(str) { setTimeout(() => client.onmessage?.({ data: str }), 0); },
    on(ev, f) { (listeners[ev] ||= []).push(f); } };
  setTimeout(() => { core.connect(server); client.onopen?.(); }, 0);
  return client;
}
