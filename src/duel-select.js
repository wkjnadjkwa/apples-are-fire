// The duels' page of the title: for duels against other players what the boss fights' page (boss-select.js) is for the
// bosses. A page of the title's menu that draws itself (menu.js `own`): the menu hands it the keys, a pad's the same.
// Laid as the boss fights' page is with its boards: on the left a card for each way of fighting (`MODES`: the Arena,
// among the old stones with the spell book's spells; and Classic, the open meadow with fire, frost, the explosion and
// the wall), the chosen one lit; on the right, for the chosen one, its name, your rating in it and the rank that has
// reached, the way into a duel to choose (Quick match, Play a friend or Practise) and Play under it, and its boards, laid
// as a boss's are (boss-board.js): Ranked, this week's wins and all time's. Only the Arena is ranked and has Quick match:
// Classic is played with a friend or in practice, so the players who look for a match are never split between the two.
// The arrows choose the card, Q and E the way into it, Tab the board; Enter (or Play) plays; Esc goes back. The card
// (src/mode.js, KEPT) and the way chosen are kept on this device. A way taken on the other duel's card opens the page
// again in it (main.js, takeWay), since the page is made for one.
import { createBossBoard, BOARD_CSS } from './boss-board.js';
import { BACK_BUTTON, BACK_CSS } from './back-button.js';
import { RANKS } from './badges.js';
import { MODE } from './mode.js';

const n = (v) => Math.round(v ?? 0).toLocaleString('en');
/** The ways of fighting a duel: `id`, its `name`, what is said under it (`kicker`), its card's picture, and where its
 *  numbers are kept on Patch (`stat`: the stat's key for one of BOARDS' or 'rating'). The Arena's are the game's
 *  first, kept as they were; Classic's are its own. */
export const MODES = [
  { id: 'arena', name: 'Arena', kicker: 'The old stones', art: 'ui/duel-arena.webp', stat: (k) => k },
  { id: 'classic', name: 'Classic', kicker: 'The open meadow', art: 'ui/duel-classic.webp', ranked: false },
];
const KEPT = 'small-magic.duel-mode';
export const keptMode = () => { try { const m = localStorage.getItem(KEPT); return MODES.some((x) => x.id === m) ? m : 'arena'; } catch { return 'arena'; } };
/** The duels' boards on Patch: [what is kept, name]; each mode's key is its `stat` of it. */
const BOARDS = [['rating', 'Ranked'], ['wins-week', 'Wins this week'], ['wins', 'Wins']];
/** The ways into a duel: [what the title's menu does for it, its name]. */
const WAYS = [['quick', 'Quick match'], ['friend', 'Play a friend'], ['lan', 'LAN duel'], ['practise', 'Practise']];
/** Where the way chosen is kept, from one visit to the next. */
const WAY_KEPT = 'small-magic.duel-way';
const keptWay = () => { try { return Math.max(0, WAYS.findIndex(([id]) => id === localStorage.getItem(WAY_KEPT))); } catch { return 0; } };

const CSS = `
  #duels { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; opacity: 0; pointer-events: none; transition: opacity .5s ease; --h: 41vh; }
  #duels::before { content: ''; position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 46%, rgba(10,7,22,.5), rgba(10,7,22,.86) 78%); }
  #duels.on { opacity: 1; pointer-events: auto; }
  #duels .row { position: relative; display: flex; align-items: flex-start; gap: 4vw; height: 94vh; margin-top: -2vh; }
  /* (the right side as tall as the view allows, and the board in what is left of it, scrolled, fading out at its foot) */
  #duels .row > .side { width: max-content; min-width: min(30vw, 56vh); height: 94vh; padding-top: 9vh; box-sizing: border-box; display: flex; flex-direction: column; }
  /* (the board in what is left of the view: as many of the first rows as fit, then the dots and you, fit() below) */
  #duels .row > .side .list { flex: 1 1 auto; min-height: 0; overflow: hidden; }
  #lobby #duels .side li.cut { display: none; }
  #duels .row > .side .list::-webkit-scrollbar { display: none; }
  /* (a card for each way of fighting, as the bosses' are: the chosen one lit) */
  #duels .grid { display: grid; grid-template-columns: repeat(2, auto); gap: 2vh 2.4vh; padding: 7vh 2.6vh 3vh; box-sizing: border-box; align-self: center; }
  #lobby #duels button.card { all: unset; position: relative; height: var(--h); aspect-ratio: 2 / 3; cursor: pointer; transform: scale(.94); filter: brightness(.45) saturate(.7); transition: transform .35s cubic-bezier(.2,.7,.2,1), filter .35s ease; }
  #lobby #duels button.card::before { display: none; }
  #lobby #duels button.card:hover { filter: brightness(.7) saturate(.85); }
  #lobby #duels button.card.at { transform: scale(1); filter: none; }
  #duels .card img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; pointer-events: none; filter: drop-shadow(0 calc(var(--h) * .02) calc(var(--h) * .04) rgba(4,2,10,.75)); }
  #duels .card .plate { position: absolute; left: 0; right: 0; top: 88.6%; transform: translateY(-50%); text-align: center; font-size: calc(var(--h) * .036); letter-spacing: .12em; text-indent: .12em; color: #f6e3b4; text-shadow: 0 .15vh .5vh rgba(8,4,14,.95), 0 0 1.4vh rgba(8,4,14,.8); pointer-events: none; }
  #duels .card.at .plate { color: #fff3d6; }
  #duels .side .ttl:empty { display: none; }
  #duels .head { margin: 0 0 2.2vh; font-size: 2vh; letter-spacing: .42em; text-transform: uppercase; color: #f1d9a4; opacity: .8; }
  #duels .name b { display: block; font-weight: 400; font-size: 6vh; line-height: 1.05; color: #fff3d6; }
  #duels .name i b { display: inline; font-size: inherit; color: #fff3d6; font-style: normal; font-variant-numeric: tabular-nums; }
  #duels .name i { display: block; margin: .5vh 0 0 .2vh; font-size: 2vh; color: #e9c987; min-height: 1.2em; }
  /* (the way into a duel: one of three, drawn as the title's own lines are, the chosen one lit with its diamond) */
  #duels .ways { display: flex; flex-wrap: wrap; align-items: center; gap: .4vh 1.2vh; margin: 2vh 0 0 -1.6vh; }
  #lobby #duels button.way { all: unset; position: relative; cursor: pointer; padding: .55vh 2vh .55vh 4.4vh; font-size: 2.7vh; letter-spacing: .1em; color: #f6ead0; opacity: .62; text-shadow: 0 .2vh 1.3vh rgba(10,7,22,.85); transition: opacity .14s, transform .16s cubic-bezier(.2,.7,.2,1), color .14s; }
  #lobby #duels button.way::before { content: ''; position: absolute; left: 1.2vh; top: 50%; width: 1.15vh; height: 1.15vh; margin-top: -.58vh; transform: rotate(45deg) scale(0); background: #ffe2a0; box-shadow: 0 0 1.6vh .35vh rgba(255,200,110,.8); transition: transform .2s cubic-bezier(.2,.7,.2,1.5); }
  #lobby #duels button.way:hover { opacity: .9; }
  #lobby #duels button.way.on { opacity: 1; color: #fff6dc; transform: translateX(.7vh); }
  #lobby #duels button.way.on::before { transform: rotate(45deg) scale(1); }
  #lobby #duels button.way[disabled] { opacity: .3; cursor: default; }
  /* (Play: the boss fights' Fight, in gold) */
  #duels .go-row { display: flex; align-items: center; margin: 2.2vh 0 2.6vh; }
  #lobby #duels button.play { all: unset; cursor: pointer; position: relative; padding: 1.5vh 5.4vh; border: 1px solid #fff0c4; border-radius: 99px; font-size: 2.5vh; letter-spacing: .32em; text-indent: .32em; text-transform: uppercase; white-space: nowrap; font-weight: 600; color: #2a1606; background: linear-gradient(180deg, #ffe7a8, #e9b65a 55%, #c98a2e); box-shadow: 0 0 2.4vh rgba(255,196,92,.55), 0 .5vh 1.4vh rgba(10,7,22,.6), inset 0 .2vh 0 rgba(255,255,255,.6); text-shadow: 0 1px 0 rgba(255,240,200,.5); animation: ds-go 2.4s ease-in-out infinite; transition: transform .15s ease, filter .2s ease; }
  #lobby #duels button.play::before { display: none; }
  #lobby #duels button.play:hover { transform: scale(1.05); filter: brightness(1.08); }
  #lobby #duels button.play:active { transform: scale(.97); }
  @keyframes ds-go { 50% { box-shadow: 0 0 3.6vh rgba(255,196,92,.85), 0 .5vh 1.4vh rgba(10,7,22,.6), inset 0 .2vh 0 rgba(255,255,255,.6); } }
  #lobby #duels button.play[disabled] { opacity: .3; cursor: default; animation: none; box-shadow: none; filter: grayscale(.7); }
  /* (a duel not ranked has no boards) */
  #lobby #duels.unranked .mine, #lobby #duels.unranked .when, #lobby #duels.unranked .list { display: none; }
  #duels .note { margin: -1vh 0 2.2vh; font-size: 1.7vh; font-style: italic; color: #f6ead0; opacity: .6; }
`;

/**
 * `root`: the title's menu. `play(way, mode)`: a way into a duel is taken ('quick', 'friend', 'practise'), as the title's
 * menu takes it, in the way of fighting chosen (MODES' id). `online()`: whether duels against other players can be played here. `back()`: it is left.
 * `hear(what)`: 'move', 'back'. `chose(mode)`: a card is chosen by the player ('arena' or 'classic').
 */
export function createDuelSelect({ root, play, back, online = () => true, hear = () => {}, chose = () => {}, away = () => null }) {
  const el = document.createElement('div'); el.id = 'duels';
  el.innerHTML = `<style>${CSS}${BOARD_CSS.replaceAll('#bosses', '#duels')}${BACK_CSS}</style>${BACK_BUTTON}`;
  root.appendChild(el);
  // (the card first chosen is the duel the page was opened in: src/mode.js)
  let shown = false, at = 0, me, stats = null, reading = null, mode = Math.max(0, MODES.findIndex((m) => m.id === MODE));
  const M = () => MODES[mode];
  let ticking = 0;
  const mine = (when, m, total) => {
    const of = m ? ` · #${m.rank}${total ? ` of ${n(total)}` : ''}` : '';
    if (when === 'rating') return m ? `Your place #${m.rank}${total ? ` of ${n(total)}` : ''}` : 'Not ranked yet';
    if (when === 'wins-week') return m ? `Your wins this week ${n(m.value)}${of}` : 'No wins this week';
    return m ? `Your wins ${n(m.value)}${of}` : 'No wins yet';
  };
  // (a board read for the Arena may come back after Classic is chosen, and is drawn hidden: Classic has none of its own)
  const board = createBossBoard({ boss: () => ({ id: `duel-${M().id}` }), whens: BOARDS, key: (w) => (M().stat ?? MODES[0].stat)(w), value: n, mine, hear, none: (w) => (w === 'wins-week' ? 'Nobody has won this week. Be the first.' : 'Nobody is on it yet. Be the first.') });
  const row = document.createElement('div'); row.className = 'row';
  row.innerHTML = `<div class="grid">${MODES.map((m, i) => `<button class="card" data-i="${i}"><img src="${m.art}" alt="" draggable="false"><span class="plate">${m.name}</span></button>`).join('')}</div>`;
  row.appendChild(board.el); el.appendChild(row);
  // (the board fitted to the room it has: the first rows that fit, and your own row always, with the dots before it when
  // rows between are left out)
  const listEl = board.el.querySelector('.list');
  function fit() {
    const ol = listEl?.querySelector('ol'); if (!ol) return;
    ol.querySelectorAll('li.cut').forEach((li) => li.classList.remove('cut'));
    ol.querySelectorAll('li.fitgap').forEach((li) => li.remove());
    if (listEl.scrollHeight <= listEl.clientHeight + 1) return;
    const me = ol.querySelector('li.me'), rows = [...ol.querySelectorAll('li:not(.me):not(.gap)')];
    const above = me ? rows.filter((li) => li.compareDocumentPosition(me) & Node.DOCUMENT_POSITION_FOLLOWING) : rows;
    // (rows after you, when you are among the first, go first, the last of them first; then rows just above you, with the
    // dots in their place)
    for (const li of rows.filter((li) => !above.includes(li)).reverse()) { if (listEl.scrollHeight <= listEl.clientHeight + 1) break; li.classList.add('cut'); }
    let dots = ol.querySelector('li.gap');
    for (let i = above.length - 1; i >= 0 && listEl.scrollHeight > listEl.clientHeight + 1; i--) {
      above[i].classList.add('cut');
      if (me && !dots) { dots = document.createElement('li'); dots.className = 'gap fitgap'; dots.innerHTML = '&middot; &middot; &middot;'; me.before(dots); }
    }
  }
  if (listEl) new MutationObserver(() => requestAnimationFrame(fit)).observe(listEl, { childList: true });
  addEventListener('resize', () => requestAnimationFrame(fit));
  const cards = [...el.querySelectorAll('.card')];
  const top = document.createElement('div');
  top.innerHTML = `<div class="head">Duels</div><div class="name"><b></b><i></i></div><div class="ways">${WAYS.map(([id, name]) => `<button class="way" data-way="${id}">${name}</button>`).join('')}</div><div class="go-row"><button class="play">Play</button></div><div class="note" hidden>Duels against other players are played on Patch</div>`;
  board.el.prepend(...top.children);
  const ways = [...el.querySelectorAll('.way')], playBtn = el.querySelector('.play');
  // (a way that can't be taken: against other players where there is no Patch; Quick match, in a duel not ranked)
  const ranked = () => M().ranked !== false;
  // (and Quick match, a while after leaving a ranked match on purpose: server/room.js)
  // (a LAN duel needs no Patch: lan.js)
  const off = (i) => (WAYS[i][0] !== 'practise' && WAYS[i][0] !== 'lan' && !online()) || (WAYS[i][0] === 'quick' && (!ranked() || Boolean(away())));
  const first = () => Math.max(0, WAYS.findIndex((_, i) => !off(i)));

  // (your rating, and the rank it has reached: read when the page is first shown, and again once a match is kept)
  function readMe() {
    const p = window.patch;
    if (!p?.getPlayer) { me = null; return Promise.resolve(); }
    return p.getPlayer().then((x) => { me = x ?? null; return me ? p.stats().catch(() => ({})) : null; }, () => { me = null; }).then((s) => { stats = s ?? null; });
  }
  function drawName() {
    const nm = el.querySelector('.name'), r = ranked() ? stats?.[M().stat('rating')] : null;
    const rank = r == null ? null : RANKS.filter(([from]) => r >= from).pop();
    nm.querySelector('b').textContent = M().name;
    nm.querySelector('i').innerHTML = !ranked() ? 'Friends and practice' : r != null ? `Rating <b>${n(r)}</b> · ${rank[2]}` : me === null && window.patch ? 'Sign in to play ranked' : 'Unranked';
  }
  function mark() {
    for (const [i, c] of cards.entries()) c.classList.toggle('at', i === mode);
    for (const [i, b] of ways.entries()) { b.classList.toggle('on', i === at); b.disabled = off(i); }
    playBtn.disabled = off(at);
    const a = ranked() ? away() : null, note = el.querySelector('.note');
    note.hidden = online() && !a;
    note.textContent = a ? `Quick match locked · open again in ${Math.floor(Math.ceil(a.left / 1000) / 60)}:${String(Math.ceil(a.left / 1000) % 60).padStart(2, '0')}` : 'Duels against other players are played on Patch';
    el.classList.toggle('unranked', !ranked());
  }
  const go = (to) => { to = Math.min(ways.length - 1, Math.max(0, to)); while (off(to) && to < ways.length - 1) to++; if (to === at) return; at = to; try { localStorage.setItem(WAY_KEPT, WAYS[at][0]); } catch { /* not kept */ } mark(); hear('move'); };
  const take = (i = at) => { if (off(i)) return; play(WAYS[i][0], M().id); };
  const pick = (to) => {
    to = (to + MODES.length) % MODES.length; if (to === mode) return;
    mode = to; try { localStorage.setItem(KEPT, M().id); } catch { /* nowhere to keep it */ }
    if (off(at)) at = first();
    chose(M().id);
    mark(); drawName(); if (ranked()) board.draw(); hear('move');
  };

  el.addEventListener('click', (e) => {
    if (e.target.closest?.('.back-btn')) { e.stopPropagation(); hear('back'); back(); return; }
    if (e.target.closest?.('.play')) { e.stopPropagation(); take(); return; }
    const w = e.target.closest?.('.way'); if (w) { e.stopPropagation(); if (!w.disabled) go(ways.indexOf(w)); return; }
    const c = e.target.closest?.('.card'); if (c) { e.stopPropagation(); pick(cards.indexOf(c)); }
  });

  return {
    el,
    get shown() { return shown; },
    /** The way of fighting chosen: 'arena' or 'classic'. */
    get mode() { return M().id; },
    show() {
      if (shown) return; shown = true; clearInterval(ticking); ticking = setInterval(() => { if (!shown) return clearInterval(ticking); const was = off(at); mark(); if (was !== off(at) && off(at)) at = first(); }, 1000); at = keptWay(); if (off(at)) at = first(); mark(); drawName(); if (ranked()) board.draw();
      reading ??= readMe(); reading.then(() => { if (shown) drawName(); });
      void el.offsetWidth; el.classList.add('on');
    },
    hide() { if (!shown) return; shown = false; el.classList.remove('on'); },
    /** A match was kept: your rating and the boards are read again when next shown. */
    stale() { reading = null; board.stale(); },
    /** A key (or a pad's, as one): true if it was taken. */
    key(e) {
      if (!shown) return false;
      const c = e.code;
      if (c === 'ArrowLeft' || c === 'KeyA' || c === 'ArrowUp' || c === 'KeyW') pick(mode - 1);
      else if (c === 'ArrowRight' || c === 'KeyD' || c === 'ArrowDown' || c === 'KeyS') pick(mode + 1);
      else if (c === 'KeyQ') go(at - 1);
      else if (c === 'KeyE') go(at + 1);
      else if (c === 'Tab') { e.preventDefault?.(); if (ranked()) board.step(e.shiftKey ? -1 : 1); }
      else if (c === 'Enter' || c === 'NumpadEnter' || c === 'Space') { if (!e.repeat) take(); }
      else if (c === 'Escape' || c === 'Backspace') { if (!e.repeat) { hear('back'); back(); } }
      else return false;
      return true;
    },
  };
}
