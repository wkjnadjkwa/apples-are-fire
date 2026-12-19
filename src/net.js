// Playing another player, on Patch: its rooms bring two players together (by an invite link, or a quick match of
// strangers) and pass their messages on, and a direct link between the two, where there is one, carries what is said
// many times a second without waiting on anything. Nothing here knows the duel's rules: it finds the other player,
// says when the first round begins, and carries what the duel has to say (duel.js: `online`, `told`).
//
// `window.patch` is only there when the game is played on Patch (or on a test link): anywhere else there is no
// online play, and the game is played against the rival it makes itself.
const GO_IN = 3000;       // how long after the second player comes the first round begins (ms)

import { track, topOf, secs } from './events.js';
import { MODE, CLASSIC, urlFor } from './mode.js';
/** A room this page left to be opened again in the other mode, its friend's: joined again as the page opens (main.js). */
export const ROOM_KEPT = 'small-magic.duel-room';

export function createNet({ duel, onChange = () => {}, onKept = () => {}, onEnded = () => {}, about = () => ({}) }) {
  const patch = window.patch?.rooms ? window.patch : null;
  // what the page is told of it: off (no Patch), idle, joining, waiting (for the other player), playing
  const state = { phase: patch ? 'idle' : 'off', mode: null, code: null, rival: null, why: null, direct: false, maker: false, again: { me: false, them: false }, gone: false };
  // (`again`: once a match is decided, whether each of the two has asked for another; it begins when both have. `gone`:
  // the rival left after the match was decided, and this player is left with its end, to go when they choose)
  // (`rules`: which of the duel's rule sets a room made here is fought by; whoever was in the room first says)
  let room = null, link = null, going = false, rules = 'duel';
  // (whose connection is there: a dropped one Patch gets back by itself, to the same seat, within a few seconds. The page
  // whose own connection went stands still (duel.js, `pause`) until both are back, at a moment whoever made the room
  // says; the other doesn't: it marks the rival gone (the bolt) and judges their wizard meanwhile, and tells them the
  // match as it stands when they are back (`sync`)
  // (`quiet`: nothing has come from them for 3 seconds, though Patch has not yet found their connection gone: they are
  // marked gone the same way, until they are heard again)
  // (`cutOff`: this page's own connection went, in a match: if the rival is gone when it comes back, the match was lost
  // by this side, and is said so, server/room.js)
  // (`judgedAt`: when this page last stopped judging a rival who had been gone)
  // (`dropped`: this page's own connection went, in the match being had: a room that takes it out after is the match
  // kept as lost by it, not a Quick match lock)
  let meUp = true, themUp = true, quiet = false, quietT = 0, backT = 0, cutOff = false, judgedAt = 0, dropped = false;
  const QUIET_MOST = 12000;
  let quietOf = null;
  function standStill() { if (going) duel.pause(!meUp && !themUp ? 'both' : !meUp ? 'you' : 'them'); }
  function goOn() {
    if (!going || (!duel.paused && !duel.rivalGone)) return;
    if (!meUp || !themUp || quiet) { standStill(); return; }
    cutOff = false;
    // (a page that judged its rival while they were gone tells them the match as it stands, `sync`. When both did, each
    // having heard nothing of the other, the word of whoever made the room is taken: it keeps its own (heard, below))
    if (duel.rivalGone) judgedAt = room.now();
    clearTimeout(backT);
    const them = other();
    if (state.maker && them) { const at = room.now() + 1500; try { room.send({ k: 'on', at }, { to: them.id }); } catch { /* said again as either comes back */ } duel.resume(at); return; }
    // (only the rival was gone, and is back: this page never stood still; it clears the bolt and tells them the match)
    if (!duel.paused) { duel.resume(room.now()); return; }
    // (and if the word never comes, the other page goes on by itself)
    else backT = setTimeout(() => { if (duel.paused && meUp && themUp && room) duel.resume(room.now() + 500); }, 2500);
  }
  const change = (next) => { Object.assign(state, next); onChange(state); };
  const other = () => room?.players.find((p) => p.id !== room.me.id) ?? null;
  // (for the game's numbers, events.js: when a quick match began looking, while it looks; and when the match being
  // fought had, or has, its first round begin, by this page's clock; and what this side's spells had taken from the
  // other wizard by then (duel.js, `dealt`), so that a match's duel_ended says its own top_spells)
  let seekFrom = 0, matchFrom = 0, dealt0 = {};
  const sought = (result) => { if (!seekFrom) return; track('quick_match', { result, seconds: secs((performance.now() - seekFrom) / 1000) }); seekFrom = 0; };
  // (a match, as this side saw it: won or lost by its rounds; left, if it was this player who went; if the other went,
  // or the way to them was lost, by the rounds so far, a draw to whoever stayed. One whose first round had not yet
  // begun is nothing)
  const matched = (result = null) => {
    const from = matchFrom; matchFrom = 0;
    if (!from || performance.now() < from) return;
    const w = duel.game.won, d = duel.dealt ?? {}, by = {};
    for (const k of Object.keys(d)) if (d[k] > (dealt0[k] ?? 0)) by[k] = d[k] - (dealt0[k] ?? 0);
    const res = result ?? (w.you >= w.foe ? 'won' : 'lost');
    track('duel_ended', { result: res, seconds: secs((performance.now() - from) / 1000), top_spells: topOf(by), match: state.mode, ...about() });
    onEnded(res);
  };
  const firstAt = (at) => performance.now() + Math.max(0, at - room.now());

  /** Says a thing to the other player: certainly and in order, or (`certain` false) at once or not at all. */
  function send(message, certain = true) {
    if (!room || !going) return;
    try {
      if (link) link.send(message, { reliable: certain });
      else { const to = other(); if (to) room.send(message, { to: to.id }); }
    } catch { /* more than the way to them can carry: this one is let go */ }
  }
  /** Said to the room itself, where its scorekeeper hears it (server/room.js): never by the direct link. */
  function report(message) { if (!room || !going) return; try { room.send(message); } catch { /* let go */ } }
  /** What comes by the room: the scorekeeper's word that a match was kept, a page's own report (nothing to the duel), the rival asking for another match, or the duel's. */
  function heard(m) { if (m?.k === 'sync' && state.maker && judgedAt && room && room.now() - judgedAt < 10000) return; if (m?.k === 'on') { clearTimeout(backT); duel.resume(m.at); } else if (m?.k === 'rec') { if (duel.game.forfeit && m.forfeit && m.why) duel.game.forfeit = m.why === 'lost' ? 'lost' : 'left'; if (duel.game.forfeit && m.winner && m.winner !== room?.me?.id) duel.unforfeit(m.rounds?.[1] ?? 0, m.rounds?.[0] ?? 0); onKept(m, room); } else if (m?.k === 'again') wanted('them'); else if (m?.k !== 'R' && m?.k !== 'E') duel.told(m); }
  /** One of the two has asked for another match: when both have, whoever made the room says when it begins, for both. */
  function wanted(who) {
    if (!going || state.again[who]) return;
    state.again = { ...state.again, [who]: true };
    const them = other();
    if (state.again.me && state.again.them && state.maker && them) {
      const at = room.now() + GO_IN;
      room.send({ k: 'go', at, set: rules }, { to: them.id });
      begin(at, rules);
      return;
    }
    onChange(state);
  }
  function use(l) {
    link = l; change({ direct: true });
    l.on('message', (m) => { if (m?.k === 'again') wanted('them'); else duel.told(m); });
    l.on('close', () => { if (link === l) { link = null; change({ direct: false }); } });
  }
  /** The round begins: both pages are told the same moment of the room's clock. */
  function begin(at, set, maker = false) {
    // (begun again, by the room's maker: the same match from its first round, by other rules perhaps)
    if (going && room) { state.again = { me: false, them: false }; duel.again(set ?? duel.set, at); matchFrom = firstAt(at); dealt0 = { ...(duel.dealt ?? {}) }; onChange(state); return; }
    if (going || !room) return;
    const them = other();
    if (!them) return;
    going = true;
    // (whoever was in the room first has the nearer end)
    const side = room.players.findIndex((p) => p.id === room.me.id) === 0 ? 0 : 1;
    sought('found'); matchFrom = firstAt(at); dealt0 = { ...(duel.dealt ?? {}) };
    // (a match decided: said. Another follows only if both ask for it, `rematch`)
    const done = () => matched();
    duel.online({ side, send, report, quiet: () => quietOf?.quiet(), heard: () => quietOf?.heard(), now: () => room.now(), rate: () => (link ? 30 : 15), fightAt: at, rival: them.name, set, done });
    if (room.isHost) try { room.setListed(false); } catch { /* not the host's any more */ }
    change({ phase: 'playing', rival: them.name, why: null, maker, again: { me: false, them: false }, gone: false });
  }
  // (the rival left before the match was decided: the room keeps it as theirs lost (server/room.js), and says so with
  // the ratings as they moved. That is waited for a moment, so this side hears its win, then the room is left)
  let forfeitT = 0;
  // (leaving a ranked match on purpose, once its fight has begun: it is lost, and Quick match is shut a while, server/room.js.
  // Kept here too, on this browser, so the page can say so at once; Patch's own word, `away.<id>`, says what it cost)
  const AWAY_KEPT = 'small-magic.away', AWAY_MS = 2 * 60 * 1000;
  const keptAway = () => { try { return JSON.parse(localStorage.getItem(AWAY_KEPT) ?? 'null'); } catch { return null; } };
  const keepAway = (a) => { try { localStorage.setItem(AWAY_KEPT, JSON.stringify(a)); } catch { /* this visit only */ } };
  let away = keptAway();
  // (a match whose fight has begun, of either duel: leaving it is said to the room as leaving, `bye`; only a ranked one,
  // the Arena's, costs Quick match a while)
  // (in a match, from the moment it is made, countdown and all: once you're in, you're in)
  const fighting = () => going && duel.game.phase !== 'done';
  // (only a Quick match in the Arena is ranked: a friend's room costs nothing to leave, and moves no rating)
  const stakes = () => fighting() && !CLASSIC && state.mode === 'quick';
  // (left while this page's own connection is gone: the room hears no bye and keeps it as a lost connection, so nothing
  // is shut here either)
  const bye = () => { try { room?.send({ k: 'bye' }); } catch { /* gone already */ } if (!stakes() || !meUp) return; const now = Date.now(); away = { until: now + AWAY_MS, at: now, value: null, change: null }; keepAway(away); };
  // (what leaving cost is in Patch's word once the room has kept the match: read a moment after)
  const readAwaySoon = () => { setTimeout(() => readAway().then(() => change({})), 2500); setTimeout(() => readAway().then(() => change({})), 6000); };
  async function readAway() {
    try {
      const me = await patch?.getPlayer?.(); if (!me?.id) return away;
      const a = await patch.shared.get(`away.${me.id}`);
      // (Patch's word on an older leaving, from before the one this browser just kept, says nothing of what this one cost)
      const older = away?.until && a?.until && a.until < away.until - 30000;
      if (a?.until && a.until > Date.now() - 60000 && !older) { away = { until: Math.max(away?.until ?? 0, a.until), at: a.at, value: a.value ?? null, change: a.change ?? null }; keepAway(away); }
    } catch { /* what this browser keeps is enough */ }
    return away;
  }
  function forfeitWait() { clearTimeout(forfeitT); forfeitT = setTimeout(() => end('left'), 3000); }
  function end(why) {
    clearTimeout(forfeitT); forfeitT = 0;
    const r = room, lost = why === 'lost' && fighting();
    room = null; link = null;
    const was = going; going = false;
    if (was) matched(why === null || why === 'bye' ? 'left' : null); else sought('gave_up');
    // (said `bye` just before: a moment for it to go before the room is left)
    if (why === 'bye') setTimeout(() => { try { r?.leave(); } catch { /* gone already */ } }, 250); else try { r?.leave(); } catch { /* gone already */ }
    if (lost) why = 'lost_match';
    if (was) duel.offline();
    change({ phase: patch ? 'idle' : 'off', mode: null, code: null, rival: null, why, direct: false, maker: false, again: { me: false, them: false }, gone: false });
  }
  /** The match begins: whoever was in the room first says when, for both. */
  function go(player) {
    // (only with someone in the room and there: one the room turned away as they came is gone, or held as if dropped,
    // before a match is had)
    const them = room?.players.find((p) => p.id === player.id);
    if (going || !room || !them) return;
    // (there, but its connection being got back: asked again in a moment, while they are still in the room)
    if (them.connected === false) { waiting = { player, t: setTimeout(() => { if (waiting?.player === player) { waiting = null; go(player); } }, 1000) }; return; }
    const at = room.now() + GO_IN;
    room.send({ k: 'go', at, set: rules }, { to: player.id });
    begin(at, rules, true);
    room.link(player.id).then(use, () => {});
  }
  let waiting = null;
  function enter(joined, mode) {
    room = joined; going = false; meUp = themUp = true; quiet = false; cutOff = false; dropped = false; judgedAt = 0; clearTimeout(backT); clearTimeout(quietT);
    room.on('message', (m) => {
      // (an arena's room, opened here by its invite link: the arena is opened with it, and joins it there: versus-net.js)
      if (m?.k === 'hi' && m.v === 'fight' && !going) { const r = room; room = null; try { sessionStorage.setItem('arena-room', r.code); } catch { /* nowhere to keep it */ } try { r.leave(); } catch { /* gone already */ } const u = new URL(location.href); u.searchParams.set('sandbox', ''); u.searchParams.set('versus', ''); location.href = u.toString().replace(/\b(sandbox|versus)=(?=&|$)/g, '$1'); return; }
      if (m?.k === 'go') begin(m.at, m.set);
      // (whoever came says which duel they chose; and is told the room's, if it is the other: they open the page again
      // in it, and come back to the same room)
      else if (m?.k === 'me') { if (!going && waiting) { clearTimeout(waiting.t); const p = waiting.player; waiting = null; if ((m.mode ?? 'arena') === MODE) go(p); else room.send({ k: 'mode', mode: MODE }, { to: p.id }); } }
      else if (m?.k === 'mode') { if (!going && m.mode !== MODE) { const r = room; room = null; try { sessionStorage.setItem(ROOM_KEPT, r.code); } catch { /* nowhere to keep it */ } try { r.leave(); } catch { /* gone already */ } location.href = urlFor(m.mode); } }
      else heard(m);
    });
    // (the second player has come: whoever was here says when it begins, and links the two directly if that can be)
    // (and waits a moment to hear which duel they chose: a page from before there were two says nothing, and is the Arena)
    room.on('join', (player) => {
      if (going || room.players.length < 2) return;
      clearTimeout(waiting?.t);
      waiting = { player, t: setTimeout(() => { if (waiting?.player === player) { waiting = null; go(player); } }, 5000) };
    });
    room.on('link', use);
    quietOf = { quiet() { if (quiet) return; quiet = true; standStill(); clearTimeout(quietT); quietT = setTimeout(() => { if (quiet && meUp && themUp && duel.paused && room) { quiet = false; duel.resume(room.now()); } }, QUIET_MOST); }, heard() { quiet = false; clearTimeout(quietT); goOn(); } };
    room.on('status', (s) => { meUp = s === 'connected'; if (!meUp) { if (going) cutOff = dropped = true; standStill(); } else goOn(); });
    room.on('player', (p) => { if (!p || p.id === room?.me?.id) return; themUp = p.connected !== false; if (!themUp) standStill(); else goOn(); });
    // (the rival gone once the match is decided: nothing is cut short, and this player leaves its end when they choose)
    room.on('leave', (p) => {
      if (!going) { clearTimeout(waiting?.t); waiting = null; return; }
      // (this page's own seat gone, Patch having held it and let it go: the room kept the match as lost by it)
      if (p?.id && p.id === room?.me?.id) { end('lost'); return; }
      if (duel.game.phase === 'done') { link = null; change({ gone: true, direct: false }); return; }
      // (this page was the one cut off: the room has kept the match as lost by it)
      if (cutOff) { end('lost'); return; }
      // (gone before the first fight began, as one the room turned away is: nothing was at stake; wait on for another)
      // (a rival the room turned away as they came (server/room.js, join), before anything of theirs was heard: no match
      // was had; this player waits on for another)
      if (state.mode === 'quick' && duel.game.round === 1 && duel.game.phase === 'ready' && !duel.heardRival) { going = false; matchFrom = 0; link = null; duel.offline(); change({ phase: 'waiting', rival: null, gone: false, direct: false, again: { me: false, them: false } }); return; }
      // (the rival left a match not yet decided: it ends here, as this side's victory, on its own end screen; the room
      // keeps it so, and its word on the rating comes after, `rec`. Said as left on purpose, or, if they had gone quiet
      // first, as their connection lost)
      if (!meUp) { end('lost'); return; }
      duel.forfeited(!themUp || duel.game.paused === 'them' ? 'lost' : 'left'); matched(); link = null; change({ gone: true, direct: false });
    });
    room.on('close', (why) => { if (room !== joined) return; if (why?.code === 'removed' && dropped && going) { end('lost'); return; } if (why?.code === 'removed') { readAway().then(() => end('away')); return; } end(why?.code === 'left' ? null : 'lost'); });
    change({ phase: 'waiting', mode, code: room.code, why: null });
    // (come to a room with someone in it: say which duel this is)
    const there = other();
    if (there) try { room.send({ k: 'me', mode: MODE }, { to: there.id }); } catch { /* said on the next */ }
  }
  const attempt = async (mode, make) => {
    if (!patch || room) return;
    if (mode === 'quick') seekFrom = performance.now();
    change({ phase: 'joining', mode, why: null });
    try { enter(await make(), mode); } catch (e) { seekFrom = 0; change({ phase: 'idle', mode: null, why: e?.code ?? 'failed' }); }
  };
  // (the page shut: this player has gone)
  addEventListener('pagehide', () => { if (fighting()) bye(); if (going) matched('left'); else sought('gave_up'); });

  return {
    state,
    get available() { return Boolean(patch); },
    get playing() { return going; },
    get room() { return room; },
    /** Says a thing to the room's server alone (server/room.js): what went wrong on this page, for its log. */
    report,
    /** The room an invite link opened the game with, if any. */
    async launched() { try { return patch ? (await patch.getLaunch()).room : null; } catch { return null; } },
    /** A room of your own, for a friend to be sent the link to. */
    friend: () => attempt('friend', () => patch.rooms.create({ max: 2 })),
    /** Whoever else is looking for a duel, or a room to wait in until someone is. */
    // (a Quick match room is `ranked`: the game server turns away whoever left one lately, server/room.js)
    // (Patch's word on it read first, so that one shut out is never put before someone waiting: the room turning them
    // away is for a page that didn't ask)
    quick: async () => { if (patch && !room) await readAway(); if ((away?.until ?? 0) > Date.now()) { change({ phase: patch ? 'idle' : 'off', why: 'away' }); return; } return attempt('quick', () => patch.rooms.quickMatch({ max: 2, mode: 'ranked' })); },
    join: (code) => attempt('friend', () => patch.rooms.join(code)),
    /** A LAN duel (lan.js): two pages already joined by their codes, with a room that answers as Patch's do. */
    lan(lanRoom) { if (room) return; enter(lanRoom, 'lan'); lanRoom.start(); },
    /** The link to send a friend (Patch copies it, where it can): { link, copied }. */
    invite: async () => { try { return room ? await room.invite() : null; } catch { return null; } },
    /** Whether leaving now would lose the match and shut Quick match a while (a ranked match, its fight begun). */
    get stakes() { return stakes(); },
    /** Whether a match is being had (either duel): leaving it now loses it. */
    get fighting() { return fighting(); },
    /** Leaves; a ranked match whose fight has begun is left on purpose: `bye` first, and Quick match shut a while. */
    leave: () => { if (stakes()) { bye(); end('bye'); readAwaySoon(); } else if (fighting()) { bye(); end('bye'); } else end(null); },
    /** Quick match shut, after leaving a ranked match: { left: ms, value: rating after, change: rating lost (each null
     *  until the room has kept it) } or null. */
    get away() { const left = (away?.until ?? 0) - Date.now(); return left > 0 ? { left, value: away.value ?? null, change: away.change ?? null } : null; },
    readAway,
    /** Asks for another match against the same rival, once this one is decided. */
    rematch() { if (!going || state.gone || duel.game.phase !== 'done') return; send({ k: 'again' }); wanted('me'); },
    /** Which rules: for the next room made here; and, said by the maker of the room being played in, the match
     *  begins again by them for both. */
    get rules() { return rules; },
    setRules(key) {
      rules = key;
      const them = other();
      if (!going || !state.maker || !them) return;
      const at = room.now() + GO_IN;
      room.send({ k: 'go', at, set: key }, { to: them.id });
      begin(at, key);
    },
  };
}
