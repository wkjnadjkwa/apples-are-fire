// The profile's Duel loadout tab (standings.js, its id still 'spells'): which spells you take into a duel, and on which key (duel-loadout.js).
//
// It is the wizard's notebook, as the sandbox's book is (book.js, public/book): open across the tab. Its left page has
// your keys along the top, each with what is on it, and under them every spell a duel may hold. Its right page is
// the page of whichever spell is pointed at (or, with nothing pointed at, the one on the key picked): a few seconds of
// it in a duel, playing over and over, what it does there, how it is cast, and what it takes and how long it waits.
// A spell is dragged onto a key, and it is on that key (if it was on another, the two change places: the Great
// Shield onto the right button puts the Ward where the Shield was); a key dragged onto another changes them over.
// A click only opens a page. What is chosen is kept on this device, signed in or not,
// and is yours in every duel you play here until it is changed. The arrow keys go through the spells, Enter puts
// the one pointed at on the key picked, and a key's own key picks it.
import { SLOTS, POOL, MADE, spellOf, kept, keep, keysKept, keepKeys, keyCap, takenFor, KEYS_MADE, KEYS_NEAR } from './duel-loadout.js';
import { KIT_RULES as K } from './duel-kit.js';
import { MORE_RULES as M } from './duel-more.js';
import { RULES } from './duel.js';

/** What each spell does in a duel, in the book's words: `says`, a line or two; `cast`, its steps; its damage, part by part, is HITS below. Its clip is public/duel-spells/<k>.mp4. */
const r = (v) => (Math.round(v * 10) / 10).toString();
const wait = (s) => `wait ${r(s)} s`;
const PAGES = {
  spear: { says: 'A leap, and a spear of lightning thrown from the top of it. Where it plants, the sky comes down; planted in him, the strike follows him.', cast: ['Hold to leap and grow it', 'Let go to throw it where you look'] },
  chains: { says: 'Chains out of the ground take him and haul him up, held for a few seconds: long enough to land something big. He can struggle free sooner.', cast: ['Look at him, within reach', 'Press'] },
  cleave: { says: 'A line drawn across the view. Everything it crosses comes apart along it.', cast: ['Take it up with its key', 'Draw a line across him with the left button'] },
  con: { says: 'Circles written in the air, each one a star. Let go and they all come down on him at once.', cast: ['Take it up with its key', 'Hold the left button and write circles', 'Let go to fire'] },
  gaze: { says: 'Eyes open over him and weigh him down: he slows, and takes a blow with every beat.', cast: ['Hold, looking at where he is', 'Let go to shut them'] },
  shield: { says: 'Caps of gold glass before you take what comes. Let go and what they took goes back at him.', cast: ['Hold to raise it', 'Let go to throw it back'] },
  earth: { says: 'Circles written on the ground. Dragons rise out of them and go after him.', cast: [`Hold and look over the ground: up to ${M.earth.most} circles`, 'Let go'] },
  ward: { says: 'A ward that stops whatever comes. Raised just as it strikes, it sends it back.', cast: ['Hold to raise it'] },
  singularity: { says: 'A hole opens over him and pulls him in. He can walk or dash out; if he is still near when it bursts, it takes more the nearer he is.', cast: ['Hold where you look', 'Let go and it bursts'] },
  fire: { says: 'A ball of fire, grown in the hand for as long as it is held. It flies slower the bigger it is, and bursts where it lands.', cast: ['Hold to grow it', 'Let go to throw it where you look'] },
  blast: { says: 'Circles gather on the ground where you look, then it goes off. Slow to come, and hard to stand in.', cast: ['Press where you look', 'Step away: it gathers by itself'] },
  frost: { says: 'Cold poured over the ground. Whoever is in it is slowed and worn down for as long as it pours.', cast: ['Hold where you look', 'Sweep it after him'] },
  wall: { says: 'A wall of stone rises before you. It stops what comes at you until it is broken or falls.', cast: ['Press', 'It rises where you face'] },
  blue: { says: 'Your ultimate. A star you lead into him grinds him down, then bursts.', cast: ['Hold and lead the star into him', 'Let go and it bursts'] },
  verdict: { says: 'Demonic pressure drawn to one point where you look, and passed on it all at once. Quick to come: hard to see in time.', cast: ['Press where you look', 'It strikes 0.8 s later'] },
  doomfall: { says: 'A circle closes on the ground where you look; then something falls into it from very high up. It hits hard, if he is still there.', cast: ['Press where you look', 'It lands 2.5 s later'] },
  void: { says: 'Your ultimate. A domain of endless stars closes round you. Whoever else is inside all but stops, and is worn down while it holds.', cast: ['Press, near him', 'It holds for a few seconds'] },
};
/** Each spell's numbers as tiles: [kind, label, value], kind being 'hit' (what it takes), 'wait', 'time' (how long
 *  it lasts or holds) or 'does' (what else it does); `most`, the most one cast can take (for the bar of a life under
 *  them). Worked out from the rules, so that they are always so. A range is by how long it was held, or how near. */
const sec = (v) => `${r(v)}s`;
const F = RULES.fire, B = RULES.blast, Fr = RULES.frost, Wl = RULES.wall, Wd = RULES.ward;
const HITS = {
  spear: { most: K.spear.into[1] + K.spear.strike[1], tiles: [['hit', 'Going in', `${K.spear.into[0]}–${K.spear.into[1]}`], ['hit', 'Sky strike', `${K.spear.strike[0]}–${K.spear.strike[1]}`], ['wait', 'Cooldown', sec(K.spear.every)]] },
  chains: { most: K.chains.bite, tiles: [['hit', 'Bite', `${K.chains.bite}`], ['time', 'Holds', sec(K.chains.holds)], ['wait', 'Cooldown', sec(K.chains.every)]] },
  cleave: { most: K.cleave.damage, tiles: [['hit', 'Cut', `${K.cleave.damage}`], ['wait', 'Cooldown', sec(K.cleave.every)]] },
  con: { most: K.con.most, tiles: [['hit', 'Each star', r(K.con.shot)], ['hit', 'Volley', `≤${K.con.most}`], ['wait', 'Cooldown', sec(K.con.every)]] },
  gaze: { most: M.gaze.wake + M.gaze.pulse * Math.floor(M.gaze.last), tiles: [['hit', 'Opens', `${M.gaze.wake}`], ['hit', 'Each beat', `${M.gaze.pulse}`], ['does', 'Slows', `${Math.round(M.gaze.slows * 100)}%`], ['wait', 'Cooldown', sec(M.gaze.every)]] },
  shield: { most: M.shield.most, tiles: [['does', 'Caps', `${M.shield.layers}×${M.shield.holds}`], ['hit', 'Sends back', `${Math.round(M.shield.returns * 100)}%`], ['wait', 'Cooldown', sec(M.shield.every)]] },
  earth: { most: M.earth.most * M.earth.bite, tiles: [['does', 'Dragons', `≤${M.earth.most}`], ['hit', 'Each bite', `${M.earth.bite}`], ['wait', 'Cooldown', sec(M.earth.every)]] },
  ward: { most: 0, tiles: [['does', 'Stops', 'All'], ['time', 'Up for', sec(Wd.lasts)], ['wait', 'Cooldown', sec(Wd.every)]] },
  singularity: { most: M.singularity.most, tiles: [['does', 'Pull', `${M.singularity.pull} m/s`], ['hit', 'Burst', `≤${M.singularity.most}`], ['wait', 'Cooldown', sec(M.singularity.every)]] },
  verdict: { most: M.verdict.most, tiles: [['hit', 'Middle', `${M.verdict.most}`], ['time', 'Strikes in', '0.8s'], ['wait', 'Cooldown', sec(M.verdict.every)]] },
  doomfall: { most: M.doomfall.most, tiles: [['hit', 'Middle', `${M.doomfall.most}`], ['time', 'Lands in', '2.5s'], ['wait', 'Cooldown', sec(M.doomfall.every)]] },
  void: { most: Math.round(M.void.wear * M.void.lasts), tiles: [['does', 'Slows', `${Math.round(M.void.slows * 100)}%`], ['hit', 'Per second', `${M.void.wear}`], ['time', 'Holds', sec(M.void.lasts)], ['wait', 'Cooldown', sec(M.void.every)]] },
  blue: { most: M.blue.rub * M.blue.lasts + M.blue.most, tiles: [['hit', 'Grind', `${M.blue.rub}/s`], ['hit', 'Burst', `≤${M.blue.most}`], ['wait', 'Cooldown', sec(M.blue.every)]] },
  fire: { most: F.damage[1], tiles: [['hit', 'Burst', `${F.damage[0]}–${F.damage[1]}`], ['time', 'Full in', sec(F.free + F.full)], ['wait', 'Cooldown', sec(F.every)]] },
  blast: { most: B.damage, tiles: [['hit', 'Middle', `${B.damage}`], ['hit', 'Edge', `${B.edge}`], ['time', 'Gathers', sec(B.gather)], ['wait', 'Cooldown', sec(B.every)]] },
  frost: { most: Math.round(Fr.damage * Fr.lasts), tiles: [['hit', 'Per second', `${Fr.damage}`], ['does', 'Slows', `${Math.round(Fr.slow * 100)}%`], ['time', 'Pours', sec(Fr.lasts)], ['wait', 'Cooldown', sec(Fr.every)]] },
  wall: { most: 0, tiles: [['does', 'Takes', `${Wl.hp}`], ['time', 'Stands', sec(Wl.lasts)], ['wait', 'Cooldown', sec(Wl.every)]] },
};
/** The glyph for each kind of tile, drawn in his ink. */
const GLYPH = {
  hit: '<path d="M12 2.5l2.3 6.2 6.6.4-5.1 4.2 1.7 6.4L12 16.1l-5.5 3.6 1.7-6.4L3.1 9.1l6.6-.4z"/>',
  wait: '<path d="M6.5 3h11M6.5 21h11M7.5 3c0 5.2 9 5.6 9 9s-9 3.8-9 9M16.5 3c0 5.2-9 5.6-9 9s9 3.8 9 9"/>',
  time: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2.2"/>',
  does: '<path d="M12 12c0-1.2 1.6-1.4 2-.2.6 1.8-1.4 3.4-3.2 2.8-2.6-.8-2.6-4.4-.4-5.8 3-1.9 7 .3 7 3.8 0 4.4-5.4 6.6-8.8 4.2C4.8 14.6 5 8.4 9 6.2c4.6-2.5 10.6.3 11 5.6"/>',
};
/** Spells new to the duel, marked as such. */
const NEW = new Set(['gaze', 'shield', 'earth', 'singularity', 'verdict', 'doomfall', 'void']);
/** Classic's, brought in: marked so. */
const CLASSIC_K = new Set(['fire', 'blast', 'frost', 'wall']);
/** A clip's file, where it is not the spell's own name ('con' is a name Windows keeps for itself, and Patch refuses it). */
const clipOf = (k) => `duel-spells/${k === 'con' ? 'constellation' : k}.mp4`;
/** Which keys a spell may go on, where it may not go on every one ({ spell: [slot, ...] }, by SLOTS' `slot`). Every
 *  spell fits every key today; a spell kept off a key is shown so as it is dragged (greyed, and why). */
const ONLY = {};
const fits = (k, i) => !ONLY[k] || ONLY[k].includes(SLOTS[i].slot);
/** The right button's cap says so in a word. */
/** His hand (book.js loads it too, in the sandbox). */
const HAND = 'Small Magic Hand';
let handAsked = false;
function hand() {
  if (handAsked || typeof FontFace === 'undefined') return;
  handAsked = true;
  if ([...document.fonts].some((f) => f.family.replace(/"/g, '') === HAND)) return;
  const f = new FontFace(HAND, 'url(book/DrSugiyama-Regular.ttf)');
  f.load().then((x) => document.fonts.add(x)).catch(() => { /* the page's own letters, then */ });
}

const INK = '#35261a', INK2 = '#6a5138', RED = '#8e2f1b';
const CSS = `
  .loadout { position: fixed; left: 0; right: 0; top: 21vh; bottom: 7vh; container-type: size; display: flex; align-items: center; justify-content: center; user-select: none; }
  /* the book: 157 of its measure across and 87.62 down, as the sandbox's is, as big as the tab lets it be */
  .loadout .lo-book { --u: min(calc(100cqh / 89), calc(100cqw / 172)); --hand: '${HAND}', 'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif; position: relative; width: calc(var(--u) * 157); height: calc(var(--u) * 87.62); font-family: 'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif; color: ${INK}; }
  .loadout .lo-book::before { content: ''; position: absolute; inset: 4% 2% 1% 2%; border-radius: calc(var(--u) * 3); box-shadow: 0 calc(var(--u) * 2) calc(var(--u) * 4.5) calc(var(--u) * 1) rgba(4,2,12,.85); }
  .loadout .lo-plate { position: absolute; inset: 0; background: url(book/book.webp) center / 100% 100% no-repeat; clip-path: inset(1.9% 0.75% 1.2% 0.75% round calc(var(--u) * 2.4)); }
  .loadout .lo-pg { position: absolute; top: 8.4%; height: 82%; display: flex; flex-direction: column; }
  .loadout .lo-pg.l { left: 6.2%; width: 39.6%; }
  .loadout .lo-pg.r { left: 54.4%; width: 39.2%; }
  .loadout .lo-hd { font-style: italic; font-size: calc(var(--u) * 2); letter-spacing: .2em; text-transform: uppercase; color: ${INK2}; text-align: center; }
  .loadout .lo-deck b { font-size: calc(var(--u) * 3.6); }
  .loadout .lo-sub { margin: calc(var(--u) * .4) 0 calc(var(--u) * 1.4); text-align: center; font-style: italic; font-size: calc(var(--u) * 1.7); color: ${INK2}; }
  /* dragging: spells and keys are picked up; every key it may go on is ringed and turning, the one under it glows
     and says what dropping it there does; a key it may not go on is greyed */
  .loadout .lo-sp, .loadout .lo-slot { cursor: grab; touch-action: none; }
  .loadout.lo-dragging, .loadout.lo-dragging * { cursor: grabbing !important; }
  .loadout .lo-ghost { position: fixed; z-index: 20; pointer-events: none; transform: translate(-50%, -50%) scale(1.18) rotate(-6deg); filter: drop-shadow(0 calc(var(--gu, 8px) * 1.2) calc(var(--gu, 8px) * 1.6) rgba(20,10,4,.55)); }
  .loadout .lo-ghost .lo-med { --s: 9vh; box-shadow: none; }
  .loadout .lo-from { opacity: .35; }
  .loadout .lo-ghost.lo-hid { opacity: 0; }
  .loadout .lo-ghost { transition: opacity .08s; }
  .loadout .lo-slot .lo-med::before { content: ''; position: absolute; inset: calc(var(--u) * -.9); border-radius: 50%; border: calc(var(--u) * .35) dashed #a0681a; opacity: 0; transition: opacity .15s; }
  .loadout.lo-dragging .lo-slot.lo-can .lo-med::before { opacity: .85; animation: lo-turn 7s linear infinite; }
  .loadout.lo-dragging .lo-slot.lo-over .lo-med { transform: scale(1.14); box-shadow: 0 0 0 calc(var(--u) * .35) #f3e5c2, 0 0 0 calc(var(--u) * .7) #a0681a, 0 0 calc(var(--u) * 3) rgba(255,190,80,.9); }
  .loadout.lo-dragging .lo-slot.lo-over .lo-med::before { opacity: 0; }
  .loadout.lo-dragging .lo-slot.lo-no { opacity: .35; filter: grayscale(1); }
  .loadout .lo-slot .lo-med { transition: transform .12s; }
  .loadout .lo-hint { position: absolute; bottom: calc(var(--u) * -.2); left: 50%; transform: translateX(-50%); white-space: nowrap; padding: calc(var(--u) * .25) calc(var(--u) * .9); border-radius: 99px; background: #35261a; color: #f3e5c2; font-size: calc(var(--u) * 1.35); font-style: italic; opacity: 0; pointer-events: none; }
  .loadout.lo-dragging .lo-slot.lo-over .lo-nm { opacity: 0; }
  .loadout.lo-dragging .lo-slot.lo-no.lo-over .lo-hint { background: #8e2f1b; }
  .loadout.lo-dragging .lo-slot.lo-over .lo-hint { opacity: 1; }
  .loadout .lo-slot.lo-just .lo-med { animation: lo-pop .35s cubic-bezier(.2,.7,.2,1.4); }
  @keyframes lo-turn { to { transform: rotate(360deg); } }
  @keyframes lo-pop { 0% { transform: scale(.8); } 60% { transform: scale(1.15); } 100% { transform: scale(1); } }
  /* the way out of the book, into a duel with it: at the foot of the view, to the right, in the menus' gold */
  #lobby .loadout button.lo-go, .loadout button.lo-go { all: unset; position: fixed; right: 4.5vh; bottom: 3vh; display: flex; align-items: center; gap: 1vh; padding: 1.3vh 2.4vh 1.3vh 3vh; border-radius: 99px; cursor: pointer; font-family: 'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif; font-size: 2vh; letter-spacing: .2em; text-transform: uppercase; color: #2a1a08; background: linear-gradient(180deg, #f8dc95, #d9a64a); box-shadow: 0 .5vh 1.6vh rgba(6,4,16,.55), inset 0 0 0 .15vh rgba(255,246,220,.7); }
  #lobby .loadout button::before { content: none; }
  #lobby .loadout button.lo-go:hover { filter: brightness(1.08); transform: translateY(-.15vh); }
  #lobby .loadout button.lo-go svg { width: 2.2vh; height: 2.2vh; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
  .loadout .lo-hand { font-family: var(--hand); font-size: 130%; }
  /* your keys */
  .loadout .lo-keys { display: flex; justify-content: space-between; margin: calc(var(--u) * 1.2) calc(var(--u) * .6) 0; }
  .loadout .lo-slot { position: relative; width: calc(var(--u) * 11); display: flex; flex-direction: column; align-items: center; cursor: pointer; padding-top: calc(var(--u) * 2.4); }
  .loadout .lo-cap { position: absolute; top: 0; left: 50%; transform: translateX(-50%); min-width: calc(var(--u) * 2.6); text-align: center; padding: calc(var(--u) * .15) calc(var(--u) * .6); border-radius: calc(var(--u) * .5); border: calc(var(--u) * .18) solid ${INK2}; font-size: calc(var(--u) * 1.5); line-height: 1.2; color: ${INK}; font-style: normal; background: rgba(255,248,226,.4); }
  .loadout .lo-cap { cursor: pointer; }
  .loadout .lo-cap:hover { border-color: ${INK}; background: rgba(255,248,226,.8); }
  .loadout .lo-cap.lo-listen { background: #f8dc95; border-color: #8a5a12; color: ${INK}; font-style: italic; white-space: nowrap; animation: lo-pulse 1s ease-in-out infinite; }
  @keyframes lo-pulse { 50% { box-shadow: 0 0 0 calc(var(--u) * .5) rgba(214,160,60,.45); } }
  .loadout .lo-keyopts { margin-top: calc(var(--u) * 1.1); text-align: center; font-style: italic; font-size: calc(var(--u) * 1.75); color: ${INK2}; min-height: calc(var(--u) * 1.8); }
  #lobby .loadout .lo-keyopts button { all: unset; cursor: pointer; color: #8a5a12; border-bottom: calc(var(--u) * .12) solid currentColor; font-style: italic; }
  #lobby .loadout .lo-keyopts button:hover { color: ${INK}; }
  .loadout .lo-no-key { color: #8e2f1b; font-style: normal; }
  .loadout .lo-slot.lo-at .lo-cap { background: ${INK}; color: #f3e5c2; border-color: ${INK}; }
  .loadout .lo-med { position: relative; display: block; width: var(--s); height: var(--s); border-radius: 50%; --s: calc(var(--u) * 8.2); box-shadow: 0 calc(var(--u) * .3) calc(var(--u) * .7) rgba(40,24,8,.5); }
  .loadout .lo-med img { width: 100%; height: 100%; display: block; }
  .loadout .lo-slot .lo-med { margin-top: calc(var(--u) * .9); }
  .loadout .lo-slot.lo-at .lo-med { box-shadow: 0 0 0 calc(var(--u) * .35) #f3e5c2, 0 0 0 calc(var(--u) * .7) ${INK}, 0 0 calc(var(--u) * 2.4) var(--c); }
  .loadout .lo-nm { margin-top: calc(var(--u) * .9); font-style: italic; font-size: calc(var(--u) * 1.7); white-space: nowrap; text-align: center; }
  /* (a rule in his ink between your keys and the rest) */
  .loadout .lo-rule { height: calc(var(--u) * .25); margin: calc(var(--u) * 1.4) calc(var(--u) * 3) calc(var(--u) * 1.2); background: linear-gradient(90deg, transparent, ${INK2} 12%, ${INK2} 88%, transparent); opacity: .55; border-radius: 99px; }
  /* every spell */
  .loadout .lo-pool { display: grid; grid-template-columns: repeat(5, 1fr); row-gap: calc(var(--u) * .5); margin-top: calc(var(--u) * 1); }
  .loadout .lo-sp { display: flex; flex-direction: column; align-items: center; cursor: pointer; padding: calc(var(--u) * .7) 0; border-radius: calc(var(--u) * 1); }
  .loadout .lo-sp .lo-med { --s: calc(var(--u) * 6.8); }
  .loadout .lo-sp .lo-nm { font-size: calc(var(--u) * 1.75); margin-top: calc(var(--u) * .7); }
  .loadout .lo-sp.lo-pt { background: rgba(120,80,30,.12); }
  .loadout .lo-sp.lo-pt .lo-med img { filter: drop-shadow(0 0 calc(var(--u) * .9) var(--c)); }
  .loadout .lo-tag { min-height: calc(var(--u) * 1.6); margin-top: calc(var(--u) * .2); font-size: calc(var(--u) * 1.15); letter-spacing: .16em; text-transform: uppercase; font-style: normal; color: ${INK2}; }
  .loadout .lo-tag.new { color: ${RED}; }
  .loadout .lo-tag.ult { color: #2f4f9a; }
  .loadout .lo-tag.cl { color: #8a5a12; }
  #lobby .loadout .lo-pool button.lo-made { all: unset; display: flex; flex-direction: column; align-items: center; cursor: pointer; padding: calc(var(--u) * .7) 0; border-radius: calc(var(--u) * 1); color: ${INK}; font-family: 'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, serif; }
  #lobby .loadout .lo-pool button.lo-made:hover { background: rgba(120,80,30,.12); }
  .loadout .lo-reset { display: grid; place-items: center; width: calc(var(--u) * 6.8); height: calc(var(--u) * 6.8); border-radius: 50%; box-shadow: inset 0 0 0 calc(var(--u) * .22) ${INK2}; opacity: .75; }
  .loadout .lo-reset svg { width: 45%; height: 45%; fill: none; stroke: ${INK}; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  #lobby .loadout .lo-made .lo-nm { font-size: calc(var(--u) * 1.75); margin-top: calc(var(--u) * .7); font-style: italic; }
  .loadout .lo-foot { margin-top: auto; display: flex; justify-content: center; }
  /* the spell's own page */
  .loadout .lo-title { display: flex; align-items: baseline; justify-content: center; gap: calc(var(--u) * 1.6); }
  .loadout .lo-title b { font-weight: normal; font-style: italic; font-size: calc(var(--u) * 4.2); line-height: 1; white-space: nowrap; }
  .loadout .lo-title .lo-tag { font-size: calc(var(--u) * 1.3); }
  /* (its clip, pasted in at a slant with two strips over its corners) */
  .loadout .lo-clip { position: relative; align-self: center; width: 80%; aspect-ratio: 16 / 9; margin-top: calc(var(--u) * 2.4); transform: rotate(-1.2deg); background: #1b1424; padding: calc(var(--u) * .7); box-shadow: 0 calc(var(--u) * .5) calc(var(--u) * 1.4) rgba(40,24,8,.55); }
  .loadout .lo-clip video, .loadout .lo-clip .lo-none { display: block; width: 100%; height: 100%; object-fit: cover; }
  .loadout .lo-clip .lo-none { display: flex; align-items: center; justify-content: center; color: #f3e5c2; opacity: .6; font-style: italic; font-size: calc(var(--u) * 1.6); }
  .loadout .lo-clip::before, .loadout .lo-clip::after { content: ''; position: absolute; width: calc(var(--u) * 7); height: calc(var(--u) * 2.2); background: rgba(236,220,182,.82); box-shadow: 0 calc(var(--u) * .15) calc(var(--u) * .3) rgba(40,24,8,.25); }
  .loadout .lo-clip::before { left: calc(var(--u) * -2); top: calc(var(--u) * -.6); transform: rotate(-32deg); }
  .loadout .lo-clip::after { right: calc(var(--u) * -2); bottom: calc(var(--u) * -.6); transform: rotate(-32deg); }
  .loadout .lo-clip { cursor: zoom-in; }
  /* (clicked, it is shown large over the book; clicked again, or Esc, back) */
  .loadout .lo-big { position: absolute; inset: 0; z-index: 3; display: flex; align-items: center; justify-content: center; background: rgba(10,7,22,.82); cursor: zoom-out; }
  .loadout .lo-big video { width: min(92cqw, calc(86cqh * 16 / 9)); aspect-ratio: 16 / 9; object-fit: cover; box-shadow: 0 1vh 4vh rgba(0,0,0,.7); border: .5vh solid #1b1424; }
  .loadout .lo-says { margin-top: calc(var(--u) * 2.4); font-size: calc(var(--u) * 2.05); line-height: 1.4; text-align: center; text-wrap: balance; }
  .loadout .lo-cast { margin: calc(var(--u) * 1.4) auto 0; font-style: italic; font-size: calc(var(--u) * 1.85); line-height: 1.5; color: ${INK2}; }
  .loadout .lo-cast div::before { content: counter(step, lower-roman) '. '; counter-increment: step; color: ${RED}; }
  .loadout .lo-cast { counter-reset: step; }
  /* his numbers: a row of tiles, each a glyph, its figure and what it is, in the ink of its kind */
  .loadout .lo-takes { margin-top: auto; display: flex; flex-direction: column; gap: calc(var(--u) * 1.4); }
  .loadout .lo-tiles { display: flex; gap: calc(var(--u) * 1); justify-content: center; }
  .loadout .lo-tile { flex: 1 1 0; max-width: calc(var(--u) * 13); display: flex; flex-direction: column; align-items: center; padding: calc(var(--u) * 1) calc(var(--u) * .4) calc(var(--u) * .8); border-radius: calc(var(--u) * .9); background: color-mix(in srgb, var(--k) 9%, rgba(255,248,226,.5)); box-shadow: inset 0 0 0 calc(var(--u) * .18) color-mix(in srgb, var(--k) 45%, transparent); }
  .loadout .lo-tile svg { width: calc(var(--u) * 2.8); height: calc(var(--u) * 2.8); fill: none; stroke: var(--k); stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
  .loadout .lo-tile b { margin-top: calc(var(--u) * .4); font-weight: normal; font-size: calc(var(--u) * 3); line-height: 1; color: var(--k); white-space: nowrap; font-variant-numeric: lining-nums; }
  .loadout .lo-tile small { margin-top: calc(var(--u) * .5); font-size: calc(var(--u) * 1.05); letter-spacing: .16em; text-transform: uppercase; color: ${INK2}; white-space: nowrap; }
  /* the most one cast can take, as a bar of a life (a wizard's 200) */
  .loadout .lo-life { display: flex; align-items: center; gap: calc(var(--u) * 1.2); margin: 0 calc(var(--u) * 1.5); }
  .loadout .lo-life .lo-bar { position: relative; flex: 1; height: calc(var(--u) * 1.5); border-radius: 99px; background: rgba(53,38,26,.14); box-shadow: inset 0 0 0 calc(var(--u) * .18) rgba(53,38,26,.45); overflow: hidden; }
  .loadout .lo-life .lo-bar i { position: absolute; left: 0; top: 0; bottom: 0; width: var(--p); background: linear-gradient(90deg, #b8432a, #d9603c); border-radius: 99px; }
  .loadout .lo-life .lo-bar i::after { content: ''; position: absolute; inset: 0; background: repeating-linear-gradient(90deg, transparent 0 calc(var(--u) * 2.9), rgba(255,240,210,.35) calc(var(--u) * 2.9) calc(var(--u) * 3.05)); }
  .loadout .lo-life span { font-style: italic; font-size: calc(var(--u) * 1.6); color: ${INK2}; white-space: nowrap; }
  .loadout .lo-life span b { font-style: normal; font-weight: normal; color: #8e2f1b; font-size: 1.15em; }
`;

/** `set(list)`: told the loadout chosen, each time it changes. `hear(what)`: 'move' or 'choose', for the menu's sounds. */
export function createLoadoutPick({ set = () => {}, setKeys = () => {}, hear = () => {} } = {}) {
  // (the keys the slots are on, the player's own; `listening`: the slot whose key is being chosen, and what was refused)
  let keys = keysKept(), listening = -1, refused = '';
  const capAt = (i) => keyCap(keys[i]);
  // (`pointed`: the spell under the pointer, shown on the right page while it is; `pinned`: the one last clicked,
  // shown when nothing is pointed at; and with neither, the one on the key picked)
  let list = kept(), at = 0, pointed = null, pinned = null, shown = null, view = null, drag = null, dragged = false, act = null;
  const medOf = (s) => `<span class="lo-med" style="--c:${s.c}"><img src="ui/${s.art}.webp" alt="" draggable="false"></span>`;
  const tagOf = (s, i) => (i >= 0 ? `<div class="lo-tag">On ${capAt(i)}</div>` : s.ult ? '<div class="lo-tag ult">Ultimate</div>' : CLASSIC_K.has(s.k) ? '<div class="lo-tag cl">Classic</div>' : `<div class="lo-tag new">${NEW.has(s.k) ? 'New' : ''}</div>`);
  /** Spell `k` put on the key of slot `i`: where it was on another, the two change places. */
  function equip(k, i) {
    if (!fits(k, i)) return false;
    const was = list.indexOf(k), next = [...list];
    if (was >= 0) next[was] = next[i];
    next[i] = k;
    list = keep(next); set([...list]); hear('choose');
    draw();
    // (the key it went to, and the one the other went to, pop as they take them)
    for (const j of [i, was]) view.querySelector(`.lo-slot[data-slot="${j}"]`)?.classList.add('lo-just');
    return true;
  }
  /** The spell pointed at put on the key picked (the keyboard's Enter), and the next key picked. */
  function put(k) { if (equip(k, at)) { at = (at + 1) % SLOTS.length; draw(); } }
  function draw() {
    if (!view?.isConnected) return;
    const near = keys.join() === KEYS_NEAR.join(), made = keys.join() === KEYS_MADE.join();
    view.querySelector('.lo-keyopts').innerHTML = refused ? `<span class="lo-no-key">${refused}</span>` : listening >= 0 ? '<span>Press a key or a mouse button · Esc to keep it</span>'
      : `<span>Click a key to change it</span>${near ? '' : ' · <button type="button" data-keyset="near">R and F for 1 and 2</button>'}${made ? '' : ' · <button type="button" data-keyset="made">Default keys</button>'}`;
    view.querySelector('.lo-keys').innerHTML = SLOTS.map((sl, i) => { const s = spellOf(list[i]); return `<div class="lo-slot${i === at ? ' lo-at' : ''}" data-slot="${i}"><span class="lo-cap${i === listening ? ' lo-listen' : ''}" data-keycap="${i}" title="Change key">${i === listening ? 'Press a key' : capAt(i)}</span>${medOf(s)}<div class="lo-nm">${s.name}</div><div class="lo-hint"></div></div>`; }).join('');
    view.querySelector('.lo-pool').innerHTML = POOL.map((s) => `<div class="lo-sp${s.k === (pointed ?? pinned) ? ' lo-pt' : ''}" data-k="${s.k}">${medOf(s)}<div class="lo-nm">${s.name}</div>${tagOf(s, list.indexOf(s.k))}</div>`).join('')
      + '<button type="button" class="lo-made" data-made><span class="lo-reset"><svg viewBox="0 0 24 24"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4v4.5H9"/></svg></span><span class="lo-nm">As made</span><div class="lo-tag">Reset</div></button>';
    page();
  }
  /** The right page: the spell pointed at, or the one on the key picked. Its clip is only changed when the spell is. */
  function page() {
    const k = pointed ?? pinned ?? list[at], s = spellOf(k), p = PAGES[k], R = view.querySelector('.lo-pg.r');
    R.querySelector('.lo-title').innerHTML = `<b>${s.name}</b>${tagOf(s, list.indexOf(k))}`;
    R.querySelector('.lo-says').textContent = p.says;
    R.querySelector('.lo-cast').innerHTML = p.cast.map((c) => `<div>${c}</div>`).join('');
    const h = HITS[k], KIND = { hit: '#9c2f1a', wait: '#33508f', time: '#6a5138', does: '#3f6b2c' }, LIFE = RULES.health;
    R.querySelector('.lo-takes').innerHTML = `<div class="lo-tiles">${h.tiles.map(([kind, label, v]) => `<div class="lo-tile" style="--k:${KIND[kind]}"><svg viewBox="0 0 24 24">${GLYPH[kind]}</svg><b>${v}</b><small>${label}</small></div>`).join('')}</div>`
      + (h.most > 0 ? `<div class="lo-life"><div class="lo-bar" style="--p:${(100 * Math.min(1, h.most / LIFE)).toFixed(1)}%"><i></i></div><span>Up to <b>${h.most}</b> of ${LIFE}</span></div>` : '');
    if (shown === k) return;
    shown = k;
    const clip = R.querySelector('.lo-clip');
    clip.innerHTML = `<video src="${clipOf(k)}" muted loop playsinline autoplay preload="auto" disablepictureinpicture></video>`;
    const v = clip.querySelector('video');
    v.muted = true;
    v.addEventListener('error', () => { if (shown === k) clip.innerHTML = '<div class="lo-none">No clip yet</div>'; }, { once: true });
    v.play?.().catch(() => { /* (it shows its first frame, then) */ });
  }
  /** The clip shown large, or put back. */
  function big(on) {
    const box = view.querySelector('.loadout'), was = box.querySelector('.lo-big');
    was?.remove();
    if (!on) return;
    const b = document.createElement('div'); b.className = 'lo-big';
    b.innerHTML = `<video src="${clipOf(shown)}" muted loop playsinline autoplay disablepictureinpicture></video>`;
    box.appendChild(b); b.querySelector('video').muted = true; b.querySelector('video').play?.().catch(() => {});
  }
  // A click opens a page: a spell's in the list, or a key's (and picks that key, for the keyboard). What goes on a
  // key is dragged there: a spell from the list onto a key, or one key onto another to change them over.
  /** The slot being listened for takes `code`: refused, said why, if the game has it for something else; if another
   *  slot had it, the two change keys. */
  function bindKey(code) {
    const i = listening; if (i < 0) return;
    const why = takenFor(code);
    if (why) { refused = `${keyCap(code)} is for ${why}`; hear('back'); draw(); return; }
    const next = [...keys], j = keys.indexOf(code);
    if (j >= 0 && j !== i) next[j] = keys[i];
    next[i] = code;
    keys = keepKeys(next); listening = -1; refused = ''; stopListening(); setKeys([...keys]); hear('choose'); draw();
  }
  // (a mouse's button, while a key is listened for: any but the left, which is Vermilion's, or a click away, which keeps it)
  function heardMouse(e) {
    if (listening < 0) return;
    const cap = e.target.closest?.('[data-keycap]');
    if (e.button === 0) { if (cap) return; e.preventDefault(); e.stopPropagation(); listening = -1; refused = ''; stopListening(); hear('back'); draw(); return; }
    e.preventDefault(); e.stopPropagation(); bindKey(`Mouse${e.button}`);
  }
  const noMenu = (e) => { if (listening >= 0) e.preventDefault(); };
  function listen(i) {
    listening = i; refused = ''; at = i; hear('move'); draw();
    addEventListener('mousedown', heardMouse, true); addEventListener('contextmenu', noMenu, true); addEventListener('auxclick', noMenu, true);
  }
  function stopListening() { removeEventListener('mousedown', heardMouse, true); setTimeout(() => { removeEventListener('contextmenu', noMenu, true); removeEventListener('auxclick', noMenu, true); }, 0); }
  function click(e) {
    const cap = e.target.closest('[data-keycap]');
    if (cap) { e.stopPropagation(); const i = Number(cap.dataset.keycap); if (listening === i) { listening = -1; refused = ''; stopListening(); draw(); } else listen(i); return; }
    const set_ = e.target.closest('[data-keyset]');
    if (set_) { e.stopPropagation(); keys = keepKeys(set_.dataset.keyset === 'near' ? KEYS_NEAR : KEYS_MADE); listening = -1; refused = ''; setKeys([...keys]); hear('choose'); draw(); return; }
    if (dragged) { dragged = false; e.stopPropagation(); return; }
    if (e.target.closest('.lo-big')) { e.stopPropagation(); big(false); return; }
    if (e.target.closest('.lo-clip')) { e.stopPropagation(); big(true); hear('move'); return; }
    if (e.target.closest('[data-go]')) { e.stopPropagation(); hear('choose'); act?.go(); return; }
    const t = e.target.closest('[data-slot],[data-k],[data-made]'); if (!t) return;
    e.stopPropagation();
    if (t.dataset.slot !== undefined) { at = Number(t.dataset.slot); pinned = null; pointed = null; hear('move'); draw(); }
    else if (t.dataset.k) { pinned = t.dataset.k; hear('move'); draw(); }
    else if (t.dataset.made !== undefined) { list = keep(MADE); set([...list]); hear('choose'); at = 0; pinned = null; draw(); }
  }
  function over(e) {
    if (drag?.moving) return;
    const t = e.target.closest('[data-k]'), k = t?.dataset.k ?? null;
    if (k === pointed) return;
    if (k) { pointed = k; draw(); }
    else if (pointed && !e.target.closest('.lo-pool')) { pointed = null; draw(); }
  }
  /** What dropping the dragged spell on slot `i` would do, in a few words. */
  function outcome(k, i) {
    if (!fits(k, i)) return `Not on ${capAt(i)}`;
    if (list[i] === k) return 'Already here';
    const was = list.indexOf(k);
    return was >= 0 ? `${spellOf(list[i]).name} → ${capAt(was)}` : `Replaces ${spellOf(list[i]).name}`;
  }
  function down(e) {
    if (e.button !== 0 || drag) return;
    const t = e.target.closest('.lo-sp[data-k], .lo-slot[data-slot]'); if (!t) return;
    const from = t.dataset.slot !== undefined ? Number(t.dataset.slot) : -1, k = from >= 0 ? list[from] : t.dataset.k;
    drag = { k, from, x0: e.clientX, y0: e.clientY, moving: false, ghost: null, over: -1 };
    e.preventDefault();
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }
  function move(e) {
    if (!drag) return;
    if (!drag.moving) {
      if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 6) return;
      drag.moving = true; pointed = drag.k; draw();
      const box = view.querySelector('.loadout'), s = spellOf(drag.k), g = document.createElement('div');
      g.className = 'lo-ghost'; g.innerHTML = medOf(s); box.appendChild(g); drag.ghost = g;
      box.classList.add('lo-dragging');
      view.querySelectorAll('.lo-slot').forEach((el, i) => el.classList.add(fits(drag.k, i) ? 'lo-can' : 'lo-no'));
      if (drag.from >= 0) view.querySelector(`.lo-slot[data-slot="${drag.from}"]`)?.classList.add('lo-from');
      else view.querySelector(`.lo-sp[data-k="${drag.k}"]`)?.classList.add('lo-from');
      hear('move');
    }
    drag.ghost.style.left = `${e.clientX}px`; drag.ghost.style.top = `${e.clientY}px`;
    const under = document.elementFromPoint(e.clientX, e.clientY)?.closest('.lo-slot'), i = under ? Number(under.dataset.slot) : -1;
    if (i === drag.over) return;
    // (the key it is over shows what it would hold: the spell dragged, in its place, and what becomes of the one there)
    view.querySelectorAll('.lo-slot.lo-over').forEach((el) => { el.classList.remove('lo-over'); const im = el.querySelector('.lo-med img'), m = el.querySelector('.lo-med'); if (im.dataset.was) { im.src = im.dataset.was; m.style.setProperty('--c', m.dataset.was); delete im.dataset.was; } });
    drag.over = i;
    drag.ghost.classList.toggle('lo-hid', i >= 0 && fits(drag.k, i));
    if (i >= 0) {
      under.classList.add('lo-over'); under.querySelector('.lo-hint').textContent = outcome(drag.k, i);
      if (fits(drag.k, i)) { const im = under.querySelector('.lo-med img'), m = under.querySelector('.lo-med'), s = spellOf(drag.k); im.dataset.was = im.getAttribute('src'); m.dataset.was = m.style.getPropertyValue('--c'); im.src = `ui/${s.art}.webp`; m.style.setProperty('--c', s.c); }
    }
  }
  function up() {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
    const d = drag; drag = null;
    if (!d?.moving) return;
    dragged = true; setTimeout(() => { dragged = false; }, 0);
    d.ghost?.remove();
    view.querySelector('.loadout')?.classList.remove('lo-dragging');
    pointed = null;
    if (d.over >= 0 && list[d.over] !== d.k && equip(d.k, d.over)) { at = d.over; pinned = null; draw(); return; }
    draw();
  }
  /** The arrows go through the spells, five to a row, as they are laid out. */
  function step(dx, dy) {
    const i = POOL.findIndex((s) => s.k === (pointed ?? pinned ?? list[at])), n = POOL.length;
    let j = i < 0 ? 0 : i + dx + dy * 5;
    j = ((j % n) + n) % n;
    pinned = POOL[j].k; pointed = null; hear('move'); draw();
  }
  return {
    /** Drawn into the profile's view. */
    /** `go`: the button at the foot of the view, `{ text, go() }` (on the profile, into practice with it; over a practice,
     *  back to it); without one, the profile's (`act`, set by main.js). */
    act: null,
    mount(el, { go } = {}) {
      act = go ?? this.act;
      list = kept(); view = el; pointed = null; pinned = null; shown = null; drag = null; hand();
      el.innerHTML = `<style>${CSS}</style><div class="loadout"><div class="lo-book"><div class="lo-plate"></div>
        <div class="lo-pg l"><div class="lo-title lo-deck"><b>Duel loadout</b></div><div class="lo-sub">What you take into every Arena duel</div><div class="lo-hd">Your keys</div><div class="lo-keys"></div><div class="lo-keyopts"></div><div class="lo-rule"></div><div class="lo-hd">Drag a spell onto a key</div><div class="lo-pool"></div></div>
        <div class="lo-pg r"><div class="lo-title"></div><div class="lo-clip"></div><div class="lo-says"></div><div class="lo-cast"></div><div class="lo-takes"></div></div>
      </div>${act ? `<button type="button" class="lo-go" data-go>${act.text}<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>` : ''}</div>`;
      const box = el.querySelector('.loadout');
      box.addEventListener('click', click);
      box.addEventListener('mouseover', over);
      box.addEventListener('pointerdown', down);
      draw();
    },
    /** A key (the profile's own, while this tab is shown): a slot's key picks it; the arrows go through the spells;
     *  Enter puts the one pointed at on the key picked. True if it was taken. */
    key(e) {
      // (a key being listened for: whatever is pressed is what it is to be, but Esc, which keeps it as it was)
      if (listening >= 0) { if (e.code === 'Escape') { listening = -1; refused = ''; stopListening(); hear('back'); draw(); } else if (!e.repeat) bindKey(e.code); e.preventDefault?.(); return true; }
      const open = view?.querySelector('.lo-big');
      if (open) { if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space' || e.code === 'Backspace') { big(false); return true; } return true; }
      const i = keys.indexOf(e.code);
      if (i >= 0) { at = i; pointed = null; hear('move'); draw(); return true; }
      const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.code];
      if (way) { step(...way); return true; }
      if ((e.code === 'Enter' || e.code === 'Space') && (pointed ?? pinned)) { put(pointed ?? pinned); return true; }
      return false;
    },
    get list() { return [...list]; },
    /** The slots' keys; and whether one is being chosen (its keys are all the picker's then). */
    get keys() { return [...keys]; }, get listening() { return listening >= 0; },
    /** The spell whose page is open. */
    get shown() { return pointed ?? pinned ?? list[at]; },
    /** (for tools: the spell `k` put on the key of slot `i`; or `k`'s page opened) */
    pick(i, k) { if (equip(k, i)) { at = i; draw(); } },
    point(k) { pinned = k; draw(); },
  };
}
