// A LAN duel: two players on the same network, joined by codes they pass to each other, with no server between them.
//
// One hosts: the page makes an invitation code (a WebRTC offer, packed small). The other pastes it and gets a reply
// code back, which the host pastes. Then the two pages talk directly over a data channel. What they say goes through
// an object that answers to the same calls as one of Patch's rooms (net.js: `send`, `on`, `now`, `players`...), so the
// duel neither knows nor cares that there is no Patch behind it.
//
// No ICE servers are named: the two find each other by the addresses they have on the network they share. Nothing
// leaves that network.

const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function squeeze(bytes, how) {
  if (typeof CompressionStream === 'undefined') return bytes;
  const stream = new Blob([bytes]).stream().pipeThrough(how === 'in' ? new CompressionStream('deflate-raw') : new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
/** A thing said, as a code a person can copy: SM1. then packed JSON. */
async function pack(o) { return 'SM1.' + b64(await squeeze(enc.encode(JSON.stringify(o)), 'in')); }
async function unpack(code) {
  const s = String(code ?? '').trim().replace(/\s+/g, '');
  if (!s.startsWith('SM1.')) throw new Error('That is not a Small Magic LAN code');
  return JSON.parse(dec.decode(await squeeze(unb64(s.slice(4)), 'out')));
}
const wall = () => performance.timeOrigin + performance.now();
/** Waits for the page's own addresses to be found, so that the code carries them all. */
const gathered = (pc) => new Promise((done) => {
  if (pc.iceGatheringState === 'complete') return done();
  const t = setTimeout(done, 4000);
  pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); done(); } });
});

/** The room the duel is given: the two players, a clock they share, and what they say to each other. */
function makeRoom(pc, ch, host, myName, theirName) {
  const ears = {}, queued = [];
  let offset = 0, started = false, closed = false;
  const me = { id: host ? 'lan-host' : 'lan-guest', name: myName, connected: true };
  const them = { id: host ? 'lan-guest' : 'lan-host', name: theirName, connected: true };
  const emit = (ev, ...a) => { for (const f of ears[ev] ?? []) try { f(...a); } catch (e) { console.error(e); } };
  const raw = (o) => { if (ch.readyState === 'open') ch.send(JSON.stringify(o)); };
  let synced = null;
  const samples = [];
  ch.onmessage = (e) => {
    let o; try { o = JSON.parse(e.data); } catch { return; }
    if (o.t === 'ping') raw({ t: 'pong', a: o.a, h: wall() });
    else if (o.t === 'pong') { const now = wall(), rtt = now - o.a; samples.push([rtt, o.h + rtt / 2 - now]); if (samples.length >= 6) synced?.(); else raw({ t: 'ping', a: wall() }); }
    else if (o.t === 'm') { if (started) emit('message', o.d, them); else queued.push(o.d); }
    else if (o.t === 'bye') gone();
  };
  function gone() {
    if (closed) return;
    closed = true; them.connected = false;
    if (started) { emit('player', them); emit('leave', them); }
  }
  ch.onclose = gone;
  pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'failed' || pc.connectionState === 'closed') gone(); });
  const room = {
    code: 'LAN',
    isHost: host,
    get me() { return me; },
    // (whoever hosted is first: they have the nearer end, as whoever made a Patch room has)
    get players() { return them.connected ? (host ? [me, them] : [them, me]) : [me]; },
    now: () => wall() + offset,
    on(ev, f) { (ears[ev] ??= []).push(f); },
    send(message, opts = {}) {
      // (said to the room alone is said to Patch's scorekeeper, server/room.js: there is none here)
      if (!opts.to) return;
      raw({ t: 'm', d: message });
    },
    link: () => Promise.reject(new Error('the LAN link is already direct')),
    invite: async () => null,
    setListed() {},
    leave() { if (closed) return; raw({ t: 'bye' }); closed = true; setTimeout(() => { try { ch.close(); pc.close(); } catch { /* gone */ } }, 200); },
    /** The guest finds out how far its clock is from the host's, which is the room's. */
    sync() {
      if (host) return Promise.resolve();
      return new Promise((done) => {
        synced = () => { synced = null; samples.sort((a, b) => a[0] - b[0]); offset = samples[0][1]; done(); };
        raw({ t: 'ping', a: wall() });
        setTimeout(() => synced?.(), 3000);
      });
    },
    /** Once net.js is listening: the host hears that the guest has come, and what was said meanwhile is heard. */
    start() {
      started = true;
      if (host) emit('join', them);
      for (const d of queued.splice(0)) emit('message', d, them);
    },
  };
  return room;
}

const CSS = `
  #lan { position: fixed; inset: 0; z-index: 50; display: none; align-items: center; justify-content: center; background: radial-gradient(ellipse at 50% 46%, rgba(10,7,22,.6), rgba(10,7,22,.9) 78%); font-family: inherit; color: #f4ead8; }
  #lan.on { display: flex; }
  #lan .box { width: min(560px, 92vw); padding: 28px 32px; border: 1px solid rgba(255,226,170,.35); border-radius: 14px; background: rgba(20,14,34,.92); box-shadow: 0 20px 60px rgba(0,0,0,.5); }
  #lan h2 { margin: 0 0 6px; font-size: 26px; letter-spacing: .04em; }
  #lan p { margin: 8px 0; line-height: 1.45; opacity: .9; }
  #lan .small { font-size: 13px; opacity: .65; }
  #lan textarea, #lan input { width: 100%; box-sizing: border-box; margin: 6px 0 10px; padding: 9px 10px; border-radius: 8px; border: 1px solid rgba(255,226,170,.3); background: rgba(0,0,0,.35); color: #fff; font: 13px/1.35 ui-monospace, Consolas, monospace; }
  #lan textarea { height: 84px; resize: none; word-break: break-all; }
  #lan .btns { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 8px; }
  #lan button { padding: 10px 18px; border-radius: 8px; border: 1px solid rgba(255,226,170,.45); background: rgba(255,226,170,.1); color: #f4ead8; font: inherit; font-size: 16px; cursor: pointer; }
  #lan button:hover { background: rgba(255,226,170,.22); }
  #lan button.go { background: rgba(255,190,90,.3); }
  #lan button:disabled { opacity: .4; cursor: default; }
  #lan .err { color: #ff9c8a; min-height: 1.2em; }
`;

/**
 * The page a LAN duel is set up on, laid over the title. `onRoom(room)`: the two pages are joined, and this is the
 * room to fight in. `onClose()`: it was shut without joining.
 */
export function createLanPanel({ onRoom, onClose = () => {} }) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  const el = document.createElement('div'); el.id = 'lan'; document.body.appendChild(el);
  let pc = null, step = 0;
  const NAME_KEPT = 'small-magic.lan-name';
  const name = () => { const v = el.querySelector('.nm')?.value?.trim(); return (v || 'Wizard').slice(0, 20); };
  const keepName = () => { try { localStorage.setItem(NAME_KEPT, name()); } catch { /* not kept */ } };
  const kept = () => { try { return localStorage.getItem(NAME_KEPT) ?? ''; } catch { return ''; } };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const err = (m) => { const e = el.querySelector('.err'); if (e) e.textContent = m ?? ''; };
  const copy = async (ta, btn) => { ta.select(); try { await navigator.clipboard.writeText(ta.value); btn.textContent = 'Copied'; } catch { document.execCommand?.('copy'); btn.textContent = 'Copied'; } };
  function drop() { try { pc?.close(); } catch { /* gone */ } pc = null; step++; }
  function draw(html) { el.innerHTML = `<div class="box">${html}<p class="err"></p></div>`; }
  function home() {
    drop();
    draw(`<h2>LAN duel</h2><p>Duel someone on the same Wi-Fi or network. One of you hosts, the other joins, and you swap two codes (paste them in chat, or read them off each other's screen).</p>
      <p class="small">Your name</p><input class="nm" maxlength="20" placeholder="Wizard" value="${esc(kept())}">
      <div class="btns"><button class="go" data-a="host">Host</button><button data-a="join">Join</button><button data-a="close">Back</button></div>`);
  }
  const fresh = () => new RTCPeerConnection({ iceServers: [] });
  async function host() {
    keepName(); drop(); const my = step, me = name();
    draw('<h2>Hosting</h2><p>Making your code…</p>');
    pc = fresh();
    const ch = pc.createDataChannel('duel', { ordered: true });
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    if (my !== step) return;
    const code = await pack({ sdp: pc.localDescription.sdp, name: me });
    draw(`<h2>Hosting</h2><p><b>1.</b> Send this code to the other player:</p><textarea class="mine" readonly>${code}</textarea>
      <div class="btns"><button data-a="copy">Copy code</button></div>
      <p><b>2.</b> Paste their reply code here:</p><textarea class="theirs" placeholder="SM1.…"></textarea>
      <div class="btns"><button class="go" data-a="connect">Connect</button><button data-a="home">Cancel</button></div>`);
    el.querySelector('[data-a="connect"]').onclick = async () => {
      err();
      try {
        const reply = await unpack(el.querySelector('.theirs').value);
        await pc.setRemoteDescription({ type: 'answer', sdp: reply.sdp });
        el.querySelector('[data-a="connect"]').disabled = true; err('Connecting…');
        opened(ch, true, me, reply.name || 'Wizard', my);
      } catch (e) { err(e?.message?.includes('LAN code') ? e.message : 'That reply code did not work. Check it was copied whole.'); }
    };
  }
  function join() {
    keepName(); drop(); const my = step, me = name();
    draw(`<h2>Joining</h2><p><b>1.</b> Paste the host's code:</p><textarea class="theirs" placeholder="SM1.…"></textarea>
      <div class="btns"><button class="go" data-a="reply">Make reply code</button><button data-a="home">Cancel</button></div>`);
    el.querySelector('[data-a="reply"]').onclick = async () => {
      err();
      try {
        const offer = await unpack(el.querySelector('.theirs').value);
        pc = fresh();
        pc.ondatachannel = (e) => opened(e.channel, false, me, offer.name || 'Wizard', my);
        await pc.setRemoteDescription({ type: 'offer', sdp: offer.sdp });
        await pc.setLocalDescription(await pc.createAnswer());
        await gathered(pc);
        if (my !== step) return;
        const code = await pack({ sdp: pc.localDescription.sdp, name: me });
        draw(`<h2>Joining</h2><p><b>2.</b> Send this reply code back to the host:</p><textarea class="mine" readonly>${code}</textarea>
          <div class="btns"><button data-a="copy">Copy code</button><button data-a="home">Cancel</button></div><p class="small">The duel starts when the host pastes it.</p>`);
      } catch (e) { err(e?.message?.includes('LAN code') ? e.message : "That host code did not work. Check it was copied whole."); }
    };
  }
  function opened(ch, isHost, me, them, my) {
    const go = async () => {
      if (my !== step) return;
      const conn = pc; pc = null;
      const room = makeRoom(conn, ch, isHost, me, them);
      await room.sync();
      el.classList.remove('on');
      onRoom(room);
    };
    if (ch.readyState === 'open') go(); else ch.addEventListener('open', go, { once: true });
    setTimeout(() => { if (my === step && ch.readyState !== 'open') err('Could not reach the other player. Are you both on the same network?'); }, 12000);
  }
  el.addEventListener('click', (e) => {
    const a = e.target.closest?.('[data-a]')?.dataset.a; if (!a) return;
    e.stopPropagation();
    if (a === 'host') host().catch((x) => err(String(x?.message ?? x)));
    else if (a === 'join') join();
    else if (a === 'home') home();
    else if (a === 'copy') copy(el.querySelector('.mine'), e.target);
    else if (a === 'close') { drop(); el.classList.remove('on'); onClose(); }
  });
  // (keys typed here are the panel's, not the game's)
  for (const t of ['keydown', 'keyup']) el.addEventListener(t, (e) => { e.stopPropagation(); if (e.key === 'Escape' && t === 'keydown') { drop(); el.classList.remove('on'); onClose(); } });
  return {
    get shown() { return el.classList.contains('on'); },
    open() { home(); el.classList.add('on'); el.querySelector('.nm')?.focus(); },
  };
}
