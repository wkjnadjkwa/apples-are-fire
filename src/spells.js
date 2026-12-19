// The spells, and casting them.
//
// The staff holds one spell at a time (1 to 4, or the wheel). The left button casts it: some are thrown when the
// button is let go, and are bigger the longer it was held; some pour for as long as it is held.
//   Fire    thrown. A bolt that bursts where it lands and sets light to what will burn. Held: a ball of it.
//   Frost   poured. Cold that whitens the grass, puts out fire, freezes water hard enough to walk on, rimes a tree.
//   Wind    thrown. A gust that lays the grass flat ahead, strips leaves, and drives fire on. Held: a longer, wider one.
//   Growth  poured. What was burnt or frozen comes back, and more: long grass, and flowers where there were none.
//   Tornado  called down over a place (twister.js), then led about by where the staff points for as long as the button is down.
//   Singularity  held open over a place for as long as the button is down (hole.js); let go, it shuts and throws out what it took.
//   Explosion  gathered: held for some seconds until it goes by itself (blast.js). Let go sooner and it comes to nothing.
//   Gather  held: a dark bead goes up before the sun, and for as long as the button is down the meadow goes up to it and is
//           made into a ball (gather.js); let go, the ball falls.
//   Zenith  held: a sun grows over the staff, then whoever cast it is carried into the sky and it swells over them
//           (zenith.js); let go, it is thrown at where they look.
//   Doom    said: pressed once. A word, an answer, and then a hole in the sky that takes the meadow, the other
//           wizard and whoever said it (doom.js). It cannot be stopped; afterwards the meadow is as it was.
//   Shrine  held, and then told which of its two it is to be (domain.js, pmar's): a dome of dark red closes over
//           everything near, and all that stands in it is cut, over and over, by the Cleave.
//   Cleave  drawn: held while the staff is swept across what is to be cut, let go to cut it (cleave.js): a line, a
//           frozen instant, and everything it crossed comes apart along it.
//   Gaze  held: a pair of eyes opens over a place and bears down on all that is in their circle, harder the longer
//         (gaze.js). Turning the look away from the middle while it is held widens the circle. Let go, they shut.
// Every spell is a light, and where a poured one works it draws its seal on the ground.
import { surfaceAt, waterLevel, nearbyTrees } from './spell-world.js';
import { SANDBOX } from './vale/layout.js';
import * as THREE from 'three';

/** A fight in the meadow (versus.js) is a trial: it and its spells are in the game only when the address says ?versus. */
export const RED_SANDBOX = SANDBOX;
export const VERSUS = new URLSearchParams(location.search).has('versus');
/** The boss (titan.js) is in the game only when the address says ?boss: Constellation and Earth are his sandbox's too. */
export const BOSS = new URLSearchParams(location.search).has('boss');
/** The Colossus is not finished: he is in the game only when the address says ?colossus. */
export const COLOSSUS = new URLSearchParams(location.search).has('colossus');
/** The spells of the boss fight: there are no others there, and the book of spells is for which key each is on. */
/** Hands (the title's own mode, ?sandbox&hands): the spells a hand held up to the camera can cast (hands.js). */
export const HAND_SPELLS = ['cleave', 'smite', 'explosion', 'zenith', 'vermilion', 'gaze'];
/** The move of the hand that begins each of them. */
export const HAND_MOVES = { cleave: 'Point', smite: 'Fist up', explosion: 'Fist low', zenith: 'Open hand up', vermilion: 'Flick', gaze: 'Two fingers' };
/** The arena's spells: its bar, and all its book offers (no Doom, Shrine or Time in a match: they take the meadow from both). */
export const ARENA_SPELLS = ['cleave', 'ward', 'constellation', 'explosion', 'zenith', 'earth', 'vermilion', 'smite', 'gaze'];
/** The night wizard's fight (?boss=night, the dev link only): the great shield stands in Gaze's place there (night-boss.js). */
const NIGHT = new URLSearchParams(location.search).get('boss') === 'night' && !new URLSearchParams(location.search).has('versus');
// (against the night wizard the Singularity is carried in the Shrine's place: it has him, if it is opened near enough)
export const BOSS_SPELLS = NIGHT ? ['cleave', 'constellation', 'vermilion', 'chains', 'earth', 'explosion', 'zenith', 'singularity'] : ['cleave', 'constellation', 'vermilion', 'smite', 'zenith', 'domain', 'gaze', 'explosion', 'time'];
// The bank: every spell there is. The staff carries as many of them as there are keys, one to a key (the bar); when
// there are more spells than keys, which are carried is the player's to choose, in the book of spells (book.js), and
// so is which key each is on.
// What the book says of each: `says`, what it does; `cast`, how (one line, or one for the keys and one for a pad
// where they differ). `art`: the number of its painted medallion in public/ui, where that is not its place in this
// list (each is given it here, so that a mode with fewer spells shows the same pictures). What the wizard wrote in its margins is in notes.js, and his drawing of it is public/book/study-<key>.webp.
export const SPELLS = [
  { key: 'fire', name: 'Fire', colour: '#ff7a1c', pour: false, sides: 3, says: 'A bolt that bursts where it lands, and sets light to what will burn.', cast: 'Hold for a ball of it, let go to throw' },
  { key: 'frost', name: 'Frost', colour: '#9fe6ff', pour: true, sides: 6, says: 'Cold that whitens the grass, puts out fire, and freezes water hard enough to walk on.', cast: 'Hold to pour it' },
  { key: 'wind', name: 'Wind', colour: '#dffff0', pour: false, sides: 4, says: 'A gust that lays the grass flat, strips the leaves, and drives fire on.', cast: 'Hold for a wider one, let go to throw' },
  { key: 'growth', name: 'Growth', colour: '#7dff5a', pour: true, sides: 5, says: 'What was burnt or frozen comes back, and more: long grass, and flowers where there were none.', cast: 'Hold to pour it' },
  { key: 'explosion', name: 'Explosion', colour: '#ff4a1c', pour: false, sides: 8, says: 'Circles gather in the sky over a place, and then nothing is left standing there.', cast: 'Hold until it goes; let go sooner and it comes to nothing' },
  { key: 'singularity', name: 'Singularity', colour: '#a06bff', pour: false, sides: 7, says: 'A black hole, held open over a place. It takes in whatever is near, and throws it all out as it shuts.', cast: 'Hold it open, let go to shut it' },
  { key: 'tornado', name: 'Tornado', colour: '#8fe0e4', pour: false, sides: 9, says: 'A whirlwind called down over a place, and led about by where the staff points.', cast: 'Hold to lead it, let go to leave it' },
  { key: 'time', name: 'Time', colour: '#ffd98a', pour: false, sides: 12, says: 'Everything stops where it is, and you walk on. Wound back, what was broken mends.', cast: 'Press to stop it, hold to wind it back, press again to let it go' },
  { key: 'cleave', name: 'Cleave', colour: '#fff1c9', pour: false, sides: 2, says: 'A line drawn across the view. Everything it crosses comes apart along it, the hill too.', cast: { keys: 'Click to stop time, drag up to three lines, tap to cut', pad: 'Press to stop time, hold and sweep up to three lines, tap to cut' } },
  { key: 'gather', name: 'Gather', colour: '#f1e6c8', pour: false, sides: 11, sandbox: true, says: 'A dark bead goes up before the sun, and the meadow goes up to it: stones, trees, the land. Then it falls.', cast: 'Hold, facing the sun; let go to drop it' },
  { key: 'zenith', name: 'Zenith', colour: '#ffb42a', pour: false, sides: 6, sandbox: true, says: 'A sun made over the staff. It carries you up into the sky under it, and is thrown at where you look.', cast: 'Hold, and it lifts you; look where it should go; let go to throw it' },
  { key: 'doom', name: 'Doom', colour: '#e8262a', pour: false, sides: 13, sandbox: true, says: 'One word, said as if it were nothing. Then a hole opens in the sky and takes everything: the meadow, the other wizard, and you.', cast: 'Press once. There is no stopping it' },
  { key: 'domain', name: 'Shrine', colour: '#ff3b3b', pour: false, sides: 5, sandbox: true, says: 'A dome of dark red closes over everything near, and all that stands in it is cut, over and over.', cast: { keys: 'Hold, then press 1 for the slow one, 2 for the fast', pad: 'Hold, then a shoulder or the d-pad: left for the slow one, right for the fast' } },
  { key: 'gaze', name: 'Gaze', colour: '#ff3d3d', pour: false, sides: 10, sandbox: true, art: 'gaze', says: 'A pair of great eyes opens over a place. What stands under them is pressed down, a storey to a beat, and the ground with it.', cast: 'Hold, and they open where you point; let go, and they shut. A quick press is one blow' },
  { key: 'smite', name: "Zeus's Spear", colour: '#3a9cff', pour: false, sides: 7, sandbox: true, art: 'smite', says: 'A spear of lightning, grown over your head and thrown. It plants itself where it lands; then the sky comes down it, with far more than was called for.', cast: 'Hold to grow the spear; let go to throw it where you look. The longer held, the worse it is' },
  { key: 'colossus', name: 'Colossus', colour: '#ffd27a', pour: false, sides: 10, sandbox: true, says: 'A giant written in light stands up behind you, and brings his staff down the way you face.', cast: 'Hold to raise him, let go for the blow' },
  { key: 'ward', name: 'Ward', art: 'ward', colour: '#8fe8ff', pour: false, sides: 6, sandbox: true, says: 'A ward drawn in the air, cell by cell. It stops what is small, and stands a while.', cast: 'Hold and draw it, let go to set it' },
  { key: 'constellation', name: 'Constellation', art: 'constellation', colour: '#c9a8ff', pour: false, sides: 8, sandbox: true, says: 'Circles written in the air, and from each a shot that turns after what it was aimed at.', cast: BOSS ? 'Hold and draw circles, let go to fire' : 'Hold and draw circles, let go to fire. The other button: the great one' },
  { key: 'earth', name: 'Earth', art: VERSUS ? '10' : 'dragons', colour: '#d9933f', pour: false, sides: 3, sandbox: true, says: BOSS || VERSUS ? 'Circles written on the ground, and out of each a pillar of rock that goes after them.' : 'Circles written on the ground, and out of each a dragon of rock. Let go with your eye on him and they go after him; else they go where you looked last.', cast: 'Hold and look over the ground, let go to raise them' },
  { key: 'vermilion', name: 'Vermilion', art: 'vermilion', colour: '#ff3b2f', pour: false, sides: 9, sandbox: true, says: BOSS ? 'A small red light for each press, eleven before a short wait. It goes after them.' : 'A small red light for each press, eleven before a short wait.', cast: 'Press, and press again' },
  { key: 'nadir', name: 'Nadir', colour: '#9fd6ff', pour: false, sides: 8, sandbox: true, art: 'nadir', says: 'Power is drawn in out of the meadow. It takes you up past the clouds, and you are what comes down.', cast: 'Hold to gather it and rise; look where to land; let go, or click again, to fall' },
  { key: 'lodestar', name: 'Blue', art: 'lodestar', colour: '#3aa8ff', pour: false, sides: 9, sandbox: true, says: 'A blue orb goes where you look, and what it passes goes into it.', cast: 'Hold, and lead it; let go to burst it' },
  { key: 'chains', name: 'Chains', colour: '#ffd27a', pour: false, sides: 5, sandbox: true, art: 'chains', says: 'Seals of light open round him, and a chain out of each takes a limb. He hangs between them until they give, one by one.', cast: 'Press while you look at him' },
  ...(RED_SANDBOX ? [{ key: 'red', name: 'Red', art: 'red', colour: '#ff1536', pour: false, sides: 7, sandbox: true, says: 'A little red star sits quite still at the end of the staff. Where it strikes, everything flies away from it.', cast: 'Tap to fire, or hold to aim and let go' },
    { key: 'purple', name: 'Purple', art: 'purple', colour: '#b660ff', pour: false, sides: 8, sandbox: true, says: 'Bring Red and Blue together at the tip of the staff. The star they make goes straight through every wall in its way.', cast: 'Tap to fire, or hold to aim and let go' },
    { key:'rift', name:'Rift', art:'rift', colour:'#b7f6ff', pour:false, sides:7, sandbox:true, says:'Plant the staff and take the sky in both hands. The meadow comes apart at the seam.', cast:'Hold and move the mouse to turn the split and tilt the banks. Release to bring them down.' }] : []),
  // (Merefield's three: merefield.js)
  { key: 'void', name: 'Infinite Void', art: 'lodestar', colour: '#7f9bff', pour: false, sides: 12, sandbox: true, says: 'A domain closes over everything near you: a sky of endless stars. All that is loose in it stops, and hangs there, until the void lets go.', cast: 'Press once. It opens where you stand' },
  { key: 'verdict', name: 'Black Verdict', art: 'red', colour: '#ff3d8b', pour: false, sides: 5, sandbox: true, says: 'Demonic pressure is drawn in to one point where you look, and passed on it all at once.', cast: 'Press: it falls where you look' },
  { key: 'doomfall', name: 'Doomfall', art: 'nadir', colour: '#b77bff', pour: false, sides: 13, sandbox: true, says: 'A circle written on the ground where you look. When it has closed, something falls into it from very high up.', cast: 'Press to mark the place, then stand clear' },
].map((s, i) => ({ art: String(i + 1), ...s })).filter((s) => (!BOSS || BOSS_SPELLS.includes(s.key)) && (s.key !== 'gaze' || !NIGHT) && (s.key !== 'colossus' || COLOSSUS) && (s.key !== 'ward' || VERSUS) && (!VERSUS || ARENA_SPELLS.includes(s.key)));
/** The keys spells are carried on, in their order: as each is written on a bead, and as a keyboard calls it. */
export const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'], CODES = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9'];
/** The spells the staff carries as made, in the order of their keys. (Fire, Frost, Wind and Growth are in the book.) */
export const AS_MADE = [RED_SANDBOX ? 'purple' : 'gaze', 'smite', 'domain', 'doom', RED_SANDBOX ? 'rift' : 'tornado', 'lodestar', 'cleave', 'gather', 'zenith'];
/**
 * How many the staff carries: one to a key, which is fewer than there are spells. (`?keys=8` in the address leaves it
 * so many keys and no more, for looking into the book of spells. Not for players.)
 */
export const CARRIED = ((n) => (n >= 1 && n < KEYS.length ? Math.floor(n) : KEYS.length))(Number(new URLSearchParams(location.search).get('keys')));
const V = (x, y, z) => new THREE.Vector3(x, y, z);

const smiteAt = new THREE.Vector3(), smiteFace = new THREE.Vector3(), sm1 = new THREE.Vector3(), sm2 = new THREE.Vector3(), smD = new THREE.Vector3();
export function createSpells({ world, air, fx, fire, staff, beam, ruin, blast, hole, twister, time, cleave, giant, gather, lodestar = null, red = null, purple = null, rift = null, zenith, nadir = null, doom = null, domain = null, ward = null, constellation = null, earth = null, vermilion = null, gaze = null, smite = null, merefield = null, camera, walker, dom, onSelect, carried, onBar, own = () => true, only = false }) {
  const U = air.uniforms, rnd = fx.rnd, cols = SPELLS.map((s) => new THREE.Color(s.colour));
  const dir = V(0, 0, -1), tip = V(0, 0, 0), tmp = V(0, 0, 0), flat = V(0, 0, 0);
  const bolts = [], gusts = [], flash = { x: 0, y: -999, z: 0, power: 0, r: 1, c: [1, 1, 1] }, shock = { x: 0, z: 0, r: 1, power: 0 };
  let aimed = null, origin = null, byHand = false;
  let selected = 0, down = false, hold = 0, sealPower = 0, cooldown = 0, kick = 0, beamPower = 0, beamKind = 'frost', channel = false, tether = false, leash = false, moon = false, star = false, noon = false, wrath = false, stare = false, spotting = false, armed = false, gazeDown = false, live = false, gripped = false, spent = false, dove = false;
  const beamTo = V(0, 0, -1);
  // The bar: the spells the staff carries, one to a key, out of all there are (`carried`: which, as they were left;
  // without it, those it carries as made, `AS_MADE`). A spell taken up that is not on it takes the place
  // of the one that was in hand.
  const bar = [...new Set((carried ?? AS_MADE.map((k) => SPELLS.findIndex((s) => s.key === k))).filter((i) => Number.isInteger(i) && i >= 0 && i < SPELLS.length))].slice(0, CARRIED);
  // (`only`: the bar is what was asked for and no more: a fight in the meadow has its own few, versus.js)
  if (!only) for (let i = 0; bar.length < Math.min(CARRIED, SPELLS.length); i++) if (!bar.includes(i)) bar.push(i);
  // (whoever is fought, as something a spell can be aimed at: titan-body.js. Given by the page, when there is one.)
  let foeBody = null;
  let orbTap = false;
  const select = (i) => { if (doom?.locked || nadir?.locked) return; ward?.cancel(); constellation?.cancel(); earth?.cancel(); if (i !== selected) { red?.cancel(); purple?.cancel(); rift?.cancel(); orbTap = false; } const was = selected; if (time && !time.only && time.phase !== 'idle' && ((i % SPELLS.length) + SPELLS.length) % SPELLS.length !== selected) time.end(); if (channel) { channel = false; blast.cancel(); } if (tether) { tether = false; hole.release(); } if (leash) { leash = false; twister.release(); } if (wrath) { wrath = false; smite.clear(); } if (stare) { stare = false; gaze.release(); } if (spotting) { spotting = false; gaze.mark(null); } gazeDown = false; if (moon) { moon = false; gather.release(); } if (noon) { noon = false; zenith.release(); } if (dove) { dove = false; if (nadir.phase === 'form') nadir.clear(); else nadir.release(); } cleave?.cancel(); domain?.cancel(); if (giant?.busy && giant.phase !== 'after') giant.clear(); selected = ((i % SPELLS.length) + SPELLS.length) % SPELLS.length; hold = 0; if (!bar.includes(selected)) { bar[Math.max(0, bar.indexOf(was))] = selected; onBar?.(bar); } onSelect?.(selected); };
  /** To the next spell carried, or the one before. */
  const step = (by) => select(bar[(bar.indexOf(selected) + Math.sign(by) + bar.length) % bar.length]);
  if (dom) {
    // (cast by hand, the mouse's buttons neither press nor let go)
    dom.addEventListener('mousedown', (e) => { if (e.button === 0 && document.pointerLockElement === dom && !byHand) { down = true; orbTap = ['red','purple','rift'].includes(SPELLS[selected].key); } });
    addEventListener('mouseup', (e) => { if (e.button === 0 && !byHand) down = false; });
    // (a key calls the spell on it, and the wheel goes round those carried; not while the book of spells has them: `own`)
    // (while the Shrine is held and waits to be told which of its two, a key says that, and calls no spell)
    addEventListener('keydown', (e) => { const n = CODES.indexOf(e.code); if (n >= 0 && own() && domain?.choose(n)) return; if (n >= 0 && n < bar.length && own() && !byHand) select(bar[n]); });
    dom.addEventListener('wheel', (e) => { if (own() && !byHand && domain?.phase !== 'choose') step(Math.sign(e.deltaY)); });
  }
  let lit = false;
  // A fight in the meadow, if there is one (versus.js): it says how long fire is held before there is anything to
  // throw, is asked whether a bolt has met someone, and is told where each bursts and whose it was.
  let fight = null, wardWas = 'idle', constellationWas = 'idle', alt = false, altWas = false, redWas = false, slashes = null, titan = null;
  // (what is drawn in the air is drawn from the wizard's own eye, so that it is before him seen from behind as well)
  const wizEye = V(0, 0, 0), wizFrame = { eye: wizEye, quat: camera.quaternion };
  // (pmar's waits, each its own: after a volley, after the great one, after a ward, after a sphere)
  const WAITS = { constellation: 2, great: 20, ward: 4, orb: 6, slash: 0.7, earth: 6, cleave: 0.9, explosion: 2.5, zenith: 3, smite: 7, gaze: 9 }, cd = { constellation: 0, great: 0, ward: 0, orb: 0, slash: 0, earth: 0, cleave: 0, explosion: 0, zenith: 0, smite: 0, gaze: 0 };
  // (in the arena the Cleave waits longer: it is quick and wide, and was the whole fight)
  if (VERSUS) WAITS.cleave = 1.6;
  // (against the boss each spell waits on itself too, `apart`: what a spell asks the whole bar to wait is kept under its
  // own key, for as long as APART says (or as long as it asked), and all that the others wait is AMONG. `shared` is what
  // all of them wait; `loud`, that it is a wait worth showing (a cast broken), not the moment between two spells.)
  const APART = { cleave: 3, explosion: 4, tornado: 4, singularity: NIGHT ? 30 : 5, chains: 25, zenith: 6, domain: 60, gather: 5, time: 60 }, AMONG = 0.35, mine = {};
  let apart = false, shared = 0, loud = false, before = 0, domainWas = 'idle', timeWas = 'idle';
  // (a fight's stop of time: these can be cast in it, at their own pace; the rest cannot be begun until it is let go)
  const IN_STOP = ['time', 'cleave', 'constellation', 'earth', 'vermilion', 'explosion', 'zenith'];
  // (`primed`: the Explosion gathered whole while time was stopped, kept so until it is let go)
  let primed = false;
  // (4 December: in a fight's stop the Cleave cuts at once, as every spell goes on as it does with time running)
  // (in a fight a spell waits on itself alone; in the sandbox the one wait is all of theirs)
  const lock = (k, secs) => { if (fight) cd[k] = secs; else cooldown = secs; }, free = (k) => cooldown <= 0 && cd[k] <= 0, chestAt = V(0, 0, 0);
  // (a thread of light from the staff's head to each of Constellation's circles as it is written)
  if (constellation) constellation.wrote = (c) => { for (let k = 1; k < 8; k++) { tmp.copy(tip).lerp(c, k / 8); fx.spawn({ kind: 3, x: tmp.x, y: tmp.y, z: tmp.z, vx: rnd(0.25), vy: rnd(0.25), vz: rnd(0.25), life: 0.2 + 0.1 * Math.random(), size: [0.055, 0.016], colour: [0.85, 0.7, 1] }); } };
  const boltFrom = V(0, 0, 0);
  // What is being cast, for whoever makes the sound of it: which spell; whether one is being gathered to throw and how far;
  // whether one is being poured, where it lands, how wide it has spread there, whether that is water. And `heard` is
  // told of what happens at an instant (a thing thrown, a thing landing, a tree shaken).
  let heard = null;
  // (told of each spell cast, by its key, for the game's numbers: spell-use.js. A cast is a press of the button with
  // the spell ready, that is not the next step of one already going: the Cleave's cut, Time let go, the Gaze shut)
  let used = null, downWas = false;
  const cast = { key: 'fire', holding: false, charge: 0, pour: null, target: null, spread: 0, water: false };
  // (a light held up from outside the spells: { x, y, z, r, c, power }. The great shield's.)
  let glow = null;
  let redOut = 0;   // (Vermilion: seconds more his staff is held out after a shot)
  // (the Chains: asked whether they took him, with the way you look. The night wizard's: night-boss.js)
  let chainsTake = null;
  const lamp = (i, x, y, z, r, c, power) => { if (power > 0.004) lit = true; U.uLamp.value[i].set(x, y, z, r); U.uLampCol.value[i].set(c[0] * power, c[1] * power, c[2] * power); };

  // --- fire ---
  function throwFire(charge, hit) {
    heard?.('fireThrow', { charge });
    const big = charge, speed = 36 - 12 * big, to = tmp.copy(hit.point).sub(tip), far = to.length();
    const v = to.normalize().multiplyScalar(speed); v.y += (far / speed) * 1.6;
    bolts.push({ p: tip.clone(), v: v.clone(), life: 0, big, by: 'you' });
    kick = 0.6 + 0.6 * big; cooldown = 0.25;
    for (let i = 0; i < 14; i++) fx.spawn({ kind: 1, x: tip.x, y: tip.y, z: tip.z, vx: dir.x * 6 + rnd(3), vy: dir.y * 6 + rnd(3), vz: dir.z * 6 + rnd(3), life: 0.3 + 0.3 * Math.random(), size: [0.03, 0.01], colour: [1, 0.6, 0.15], drag: 2 });
  }
  function burst(p, big, by = 'you') {
    const onWater = world.ground(p.x, p.z) < waterLevel(world, p.x, p.z), r = 1.5 + 2.3 * big;
    heard?.('fireBurst', { p, big, water: onWater });
    for (let i = 0, n = 70 + 150 * big; i < n; i++) {
      const a = Math.random() * 6.283, up = Math.random(), sp = (2 + 7 * Math.random()) * (1 + big);
      fx.spawn({ kind: 0, x: p.x + rnd(0.3), y: p.y + 0.2, z: p.z + rnd(0.3), vx: Math.cos(a) * sp * (1 - up * 0.6), vy: 1 + up * sp * 0.8, vz: Math.sin(a) * sp * (1 - up * 0.6), life: 0.35 + 0.55 * Math.random(), size: [0.5 + 0.6 * big, 1.0 + 1.3 * big], colour: [1, 1, 1], drag: 2.4 });
    }
    for (let i = 0, n = 40 + 90 * big; i < n; i++) { const a = Math.random() * 6.283, sp = 4 + 12 * Math.random(); fx.spawn({ kind: 1, x: p.x, y: p.y + 0.3, z: p.z, vx: Math.cos(a) * sp, vy: 3 + 9 * Math.random(), vz: Math.sin(a) * sp, life: 0.8 + 1.2 * Math.random(), size: [0.045, 0.012], colour: [1, 0.6, 0.15], grav: -9, drag: 0.6 }); }
    for (let i = 0, n = 7 + 9 * big; i < n; i++) fx.spawn({ kind: 2, x: p.x + rnd(r * 0.5), y: p.y + 0.6 + Math.random(), z: p.z + rnd(r * 0.5), vx: rnd(1.2), vy: 1.8 + 1.8 * Math.random(), vz: rnd(1.2), life: 2.6 + 2 * Math.random(), size: [0.9 + big, 3.2 + 2.4 * big], colour: onWater ? [0.9, 0.93, 1] : [0.1, 0.1, 0.13], alpha: onWater ? 0.5 : 0.5, wind: 1, drag: 0.5 });
    fx.spawn({ kind: 6, x: p.x, y: p.y + 0.8, z: p.z, life: 0.28, size: [2 + 2.5 * big, 5 + 7 * big], colour: [1, 0.86, 0.55], alpha: 0.7 });
    fx.spawn({ kind: 6, x: p.x, y: p.y + 1.2, z: p.z, life: 1.3, size: [3 + 3 * big, 6 + 7 * big], colour: [1, 0.4, 0.08], alpha: 0.16 });
    Object.assign(flash, { x: p.x, y: p.y + 1, z: p.z, power: 1, r: 10 + 10 * big, c: [2.2, 1.0, 0.3] });
    Object.assign(shock, { x: p.x, z: p.z, r: 3.5 + 5.5 * big, power: 1 });
    // what is built of blocks is torn open by it
    ruin?.blast(p, 1.7 + 2.1 * big, 1 + 0.9 * big);
    // it melts frost where it lands, and sets light to what will burn
    if (melt(p.x, p.z, r * 1.2) > 0) for (let i = 0; i < 10; i++) fx.spawn({ kind: 2, x: p.x + rnd(r), y: p.y + 0.5, z: p.z + rnd(r), vy: 2, life: 2, size: [0.8, 2.6], colour: [0.92, 0.95, 1], alpha: 0.4, wind: 0.6 });
    if (!onWater) fire.ignite(p.x, p.z, r, 0.6);
    for (const tree of nearbyTrees(world, p.x, p.z, 18)) { if (!tree) continue; if (tree.clumps.some(([x, y, z, cr]) => Math.hypot(x - p.x, y - p.y, z - p.z) < cr + 0.6 + 1.5 * big)) { tree.frost = 0; fire.kindle(tree); world.treeChanged(tree); } }
    fight?.burst(p, big, by);
  }
  /** Takes frost off the ground within r of a place. Says how much there was. */
  function melt(x, z, r) {
    const S = world.state; let had = 0;
    for (let j = Math.floor((z - r - S.z0) / S.cell); j <= (z + r - S.z0) / S.cell; j++) for (let i = Math.floor((x - r - S.x0) / S.cell); i <= (x + r - S.x0) / S.cell; i++) {
      if (i < 0 || j < 0 || i >= S.N || j >= S.N) continue;
      if (Math.hypot(S.x0 + (i + 0.5) * S.cell - x, S.z0 + (j + 0.5) * S.cell - z) < r) { had += S.data[(j * S.N + i) * 4 + 1]; S.data[(j * S.N + i) * 4 + 1] = 0; S.changed?.(j * S.N + i); }
    }
    if (had) S.touch();
    return had;
  }

  // --- wind ---
  function throwWind(charge) {
    heard?.('windThrow', { charge });
    flat.set(dir.x, 0, dir.z).normalize();
    gusts.push({ x: walker.feet.x + flat.x * 1.5, z: walker.feet.z + flat.z * 1.5, dx: flat.x, dz: flat.z, t: 0, life: 1.1 + 0.8 * charge, wide: 4.5 + 4.5 * charge, speed: 22, hit: new Set() });
    kick = 0.5 + 0.5 * charge; cooldown = 0.3;
    for (let i = 0; i < 26; i++) fx.spawn({ kind: 5, x: tip.x + rnd(0.3), y: tip.y + rnd(0.3), z: tip.z + rnd(0.3), vx: dir.x * 26 + rnd(7), vy: dir.y * 26 + rnd(5), vz: dir.z * 26 + rnd(7), life: 0.22 + 0.15 * Math.random(), size: [0.012, 0.012], colour: [0.92, 1, 0.96], alpha: 0.5, rot: 30 + 30 * Math.random() });
  }

  const api = {
    get selected() { return selected; }, select, step,
    /** The spells carried, by key. */
    get bar() { return bar; },
    /** Puts a spell on a key. One already carried changes places with what was there. If what was in hand is carried no longer, the new one is in hand. */
    carry(slot, i) {
      if (!(slot >= 0 && slot < bar.length && i >= 0 && i < SPELLS.length) || bar[slot] === i) return;
      const from = bar.indexOf(i);
      if (from >= 0) bar[from] = bar[slot];
      bar[slot] = i;
      onBar?.(bar);
      if (!bar.includes(selected)) select(i);
    },
    get cast() { return cast; }, set hear(fn) { heard = fn; }, set used(fn) { used = fn; },
    /** (`now`, for the Gaze: its mark is taken as already out, so that this press opens the eyes at once.) */
    press(now = false) { down = true; if (['red','purple','rift'].includes(SPELLS[selected].key)) orbTap = true; if (now && SPELLS[selected].key === 'gaze' && !stare) { spotting = true; armed = true; } }, release(paused = false) { down = false; if (paused) { gripped = orbTap = false; red?.cancel(); purple?.cancel(); rift?.cancel(); } },
    /** Whether the Gaze's mark is out; and it is put away. */
    get spotting() { return spotting; }, cancelSpot() { if (spotting) { spotting = false; gaze.mark(null); cooldown = 0.2; } },
    /** Spells go this way and not the way the eye looks (a hand held up to a camera: hands.js); nothing gives the eye its say back. */
    /** Cast by a hand held up to a camera (hands.js): the Explosion held whole waits to be let go, and let go sooner goes off the smaller. */
    set byHand(v) { byHand = Boolean(v); if (vermilion) vermilion.endless = byHand; },
    aimAt(v) { aimed = v ? (aimed ?? new THREE.Vector3()).copy(v) : null; },
    /** And they leave from here, not from the staff's head (their own hand: hands.js). */
    from(v) { origin = v ? (origin ?? new THREE.Vector3()).copy(v) : null; },
    get busy() { return bolts.length + gusts.length; },
    /** A fight in the meadow (versus.js: its `fight`), or none. */
    set versus(v) { fight = v; },
    /** Whether something is being gathered (a blow breaks it); and the bolts in the air, each with who threw it. */
    get gathering() { return (down && hold > 0) || (Boolean(fight) && (Boolean(cleave?.locked) || constellation?.phase === 'draw' || constellation?.phase === 'great' || Boolean(earth?.drawing) || channel || noon || wrath || stare)); }, get bolts() { return bolts; },
    /** A bolt thrown by someone else: from a place, at a speed, so big. */
    bolt(p, v, big, by) { heard?.('fireThrow', { charge: big }); bolts.push({ p: p.clone(), v: v.clone(), life: 0, big, by }); },
    /** What was being gathered is lost, the button is as good as let go, and nothing can be begun for so long. */
    broken(wait) {
      hold = 0; down = false; cooldown = Math.max(cooldown, wait); kick = 0.8; ward?.cancel(); cleave?.cancel(); constellation?.drop(); constellation?.cancel(); earth?.drop(); if (channel) { channel = false; blast.cancel(); } if (noon) { noon = false; zenith.drop(); }
      // (what is held open is let go, as if by them, and waits as if it had been; the Shrine not yet told which is put away)
      const let_ = (k) => { if (apart) mine[k] = Math.max(mine[k] ?? 0, APART[k]); };
      if (tether) { tether = false; hole.release(); let_('singularity'); } if (leash) { leash = false; twister.release(); let_('tornado'); } if (moon) { moon = false; gather.release(); let_('gather'); } if (star) { star = false; lodestar.release(); }
      domain?.cancel();
      if (wrath) { wrath = false; smite.clear(); } if (stare) { stare = false; gaze.release(); } if (spotting) { spotting = false; gaze.mark(null); }
      if (apart) { shared = Math.max(shared, wait); loud = true; }
    },
    /** Whether anything is being cast that a blow could break. */
    /** The Explosion is gathered whole and kept until time is let go. */
    get primed() { return primed; },
    get casting() { return (down && hold > 0) || cleave?.phase === 'draw' || cleave?.phase === 'aim' || constellation?.phase === 'draw' || constellation?.phase === 'great' || Boolean(earth?.drawing) || channel || noon || tether || leash || moon || wrath || stare || domain?.phase === 'choose'; },
    /** Whether this spell cannot be begun just now (a fight's time is stopped, and it is not one that can be cast in it). */
    barredNow() { return false; },
    /** Each spell waits on itself (the boss's fight). */
    set apart(v) { apart = Boolean(v); }, get apart() { return apart; }, get apartWaits() { return APART; },
    /** How long before this spell can be cast again (s): what its medallion shows. */
    waitOf(k) { const o = k === 'constellation' ? cd.constellation : k === 'earth' ? cd.earth : k === 'vermilion' ? vermilion?.wait ?? 0 : 0; return apart ? Math.max(mine[k] ?? 0, o, loud ? shared : 0) : Math.max(cooldown, o); },

    /** The other button (the right one; a pad's left trigger), as it is now: some spells have a second thing on it. */
    set alt(v) { alt = Boolean(v) && !byHand; },
    /** The flying slashes (slash.js): the Cleave's other button, in a fight. */
    set slashes(v) { slashes = v; },
    /** The boss, whose sun lights the place (titan.js). */
    set titan(v) { titan = v; },
    /** How long before each of a fight's spells can be cast again (s), and out of how long: { constellation, great, ward, orb }. */
    get waits() { return cd; }, get waitsOf() { return WAITS; },
    /** How long before anything at all can be cast (s): the wait a great spell leaves behind it. */
    get cooldown() { return cooldown; },
    /** The waits are over (a fight begun again). */
    rested() { for (const k of Object.keys(cd)) cd[k] = 0; for (const k of Object.keys(mine)) mine[k] = 0; shared = 0; timeWas = 'idle'; domainWas = 'idle'; vermilion?.rested(); },
    /** Whatever is being cast or is in the air comes to nothing (the world is being put back). */
    reset() {
      orbTap = false; red?.clear(); purple?.clear(); rift?.clear();
      bolts.length = 0; gusts.length = 0; vermilion?.clear();
      if (world.bounds) {
        // Reset is immediate in the sandbox. Releasing a singularity or
        // cancelling a charge would otherwise let it hit the rebuilt world.
        blast?.clear(); hole?.clear(); twister?.clear();
        ward?.clear(); constellation?.clear(); earth?.clear(); slashes?.clear?.();
        channel = primed = tether = leash = armed = gazeDown = live = gripped = spent = false;
        downWas = alt = altWas = redWas = lit = false;
        wardWas = constellationWas = domainWas = timeWas = 'idle';
        sealPower = kick = beamPower = redOut = 0;
        if (beam?.mesh) beam.mesh.visible = false;
        Object.assign(cast, { key: SPELLS[selected].key, holding: false, charge: 0, pour: null, target: null, spread: 0, water: false });
      } else {
        if (channel || primed) { channel = false; primed = false; blast.cancel(); }
        if (tether) { tether = false; hole.release(); }
        if (leash) { leash = false; twister.release(); }
      }
      moon = false; gather?.clear(); star = false; lodestar?.clear();
      noon = false; zenith?.clear(); dove = false; nadir?.clear(); doom?.clear(); domain?.clear(); merefield?.clear();
      wrath = false; smite?.clear(); stare = false; spotting = false; gaze?.mark(null); gaze?.clear(); cleave?.clear(); giant?.clear();
      down = false; hold = 0; cooldown = 0.4;
      if (apart) { shared = 0.4; loud = false; }
      flash.power = 0; shock.power = 0;
    },
    /** How bright the last burst still is to the eye, 0 to 1. */
    get glare() { return flash.power * flash.power * Math.max(0, 1 - Math.hypot(flash.x - camera.position.x, flash.z - camera.position.z) / 50); },
    blast, hole, twister, cleave, giant, gather, lodestar, zenith, nadir, doom, domain, gaze, smite,
    set foeBody(b) { foeBody = b; }, get foeBody() { return foeBody; },
    set glow(v) { glow = v; }, set chains(v) { chainsTake = v; },
    update(dt, realDt = dt) {
      const spell = SPELLS[selected], col = cols[selected];
      camera.getWorldDirection(dir);
      if (aimed) dir.copy(aimed);
      staff.tip(camera, tip);
      wizEye.set(walker.feet.x, walker.feet.y + 1.66, walker.feet.z);
      // (a fight's time stopped: `cdt`, the clock every spell is cast, waited for and played out by, is the real one: they go on as
      // they do with time running, and only he and the world are stopped. What they break hangs where it broke until time is let go.)
      const stopped = Boolean(time?.only) && time.phase === 'still', cdt = stopped ? realDt : dt, barred = false, held = down;
      if (barred) down = false;
      if (primed && !stopped) { primed = false; blast.fire(); kick = 1.6; if (apart) mine.explosion = APART.explosion; else cooldown = WAITS.explosion; }
      for (const k of Object.keys(cd)) cd[k] = Math.max(0, cd[k] - cdt);
      if (ward) { chestAt.set(walker.feet.x, walker.feet.y + 1.1, walker.feet.z); ward.sphereAt(chestAt); }
      if (origin) tip.copy(origin);
      const hit = world.aim(camera.position, dir, 70), reach = spell.key === 'frost' ? 17 : 34;
      // (a block of the ruin may stand nearer than the ground or a tree)
      const block = ruin ? ruin.ray(camera.position, dir, hit.dist) : null;
      if (block !== null) { hit.point.copy(camera.position).addScaledVector(dir, block); hit.dist = block; hit.ground = hit.water = hit.none = false; hit.tree = null; }
      if (apart) {
        shared = Math.max(0, shared - cdt); if (shared <= 0) loud = false;
        for (const k of Object.keys(mine)) mine[k] = Math.max(0, mine[k] - cdt);
        // (time's wait begins as it is let go)
        if (time?.only) { const ph = time.phase; if (ph === 'idle' && timeWas !== 'idle') mine.time = APART.time; timeWas = ph; }
        // (the Shrine ends by itself, whatever is in hand by then: its wait begins as it does)
        if (domain) { const ph = domain.phase; if (ph === 'idle' && domainWas !== 'idle' && domainWas !== 'choose') mine.domain = APART.domain; domainWas = ph; }
        cooldown = Math.max(shared, mine[spell.key] ?? 0);
      } else cooldown = Math.max(0, cooldown - dt);
      before = cooldown;
      if (used && down && !downWas && cooldown <= 0 && !(cd[spell.key] > 0) && !(spell.key === 'vermilion' && (vermilion?.wait ?? 0) > 0)) {
        const going = { cleave, time, domain, doom, nadir, constellation, ward, earth, gaze }[spell.key];
        if (!(going?.phase && going.phase !== 'idle')) used(spell.key);
      }
      downWas = down;
      let power = 1, circle = 0, seal = 0, target = null;
      const altNow = alt;
      if (down && cooldown <= 0) hold += cdt;
      const charge = Math.min(1, Math.max(0, (hold - (fight ? fight.least : 0.25)) / (fight ? fight.full : 1.1)));

      if (spell.key === 'time') {
        // Time: pressed it stops, held it is wound back, pressed again it is let go (time.js)
        time?.hold(down && (!time.only || cooldown <= 0), realDt, walker.feet, tip);
        // (a bolt or a gust that was on its way when time was wound back is unmade)
        if (time?.phase === 'back') { bolts.length = 0; gusts.length = 0; gather?.clear(); noon = false; zenith?.clear(); dove = false; nadir?.clear(); doom?.clear(); domain?.clear(); }
        hold = 0;
        // (the seal another spell left on the ground would stand there for as long as time did: it goes out)
        if (time && time.phase !== 'idle') { power = 1.6 + 0.5 * time.back; circle = 1; sealPower = Math.max(0, sealPower - realDt * 2.5); }
      } else if (spell.key === 'tornado') {
        if (down && cooldown <= 0 && (leash || !twister.busy)) {
          // where the staff points on the ground: it is called down there, and afterwards led toward there
          flat.set(dir.x, 0, dir.z).normalize();
          // (looking up at it, at the sky, leaves it where it is)
          const p = leash && hit.none ? tmp.copy(twister.base) : hit.none || hit.tree ? tmp.copy(camera.position).addScaledVector(flat, hit.tree ? hit.dist : 40) : tmp.copy(hit.point);
          if (!leash && Math.hypot(p.x - camera.position.x, p.z - camera.position.z) < 16) { p.x = camera.position.x + flat.x * 16; p.z = camera.position.z + flat.z * 16; }
          p.y = surfaceAt(world, p.x, p.z);
          if (!leash) { leash = true; twister.begin(p); }
          if (twister.steer(p, dt)) { twister.release(); leash = false; cooldown = 2.5; }
        } else if (leash) { leash = false; twister.release(); cooldown = 2.5; }
        // (its circle is on the ground from the first instant, and is gone once it has struck)
        if (leash) { power = 1.2 + 0.15 * Math.sin(U.uNow.value * 12); circle = 0.25; target = twister.base; seal = twister.mark; U.uSeal.value.z = 8; }
        hold = 0;
      } else if (spell.key === 'constellation' && constellation) {
        // Constellation: held, the look writes circles in the air before them; let go, each looses its shot. The other button: the great one (constellation.js)
        // (not against the boss: there it has no other button)
        if (!BOSS && alt && !altWas && constellation.phase === 'idle' && cooldown <= 0 && cd.great <= 0 && constellation.great(wizFrame)) { kick = 0.6; cd.great = WAITS.great; }
        constellation.hold(down && ((cooldown <= 0 && cd.constellation <= 0) || constellation.phase === 'draw'), cdt, wizFrame);
        if (constellation.phase === 'draw') { power = 1.4 + 0.9 * constellation.charge; circle = 0.5 + 0.5 * constellation.charge; }
        else if (constellation.phase === 'fire') { power = 2.4; circle = 1; kick = Math.max(kick, 0.5); if (constellationWas === 'draw') cd.constellation = WAITS.constellation; }
        else if (constellation.phase === 'great') { power = 2 + 1.5 * constellation.charge; circle = 1; }
        else if (constellationWas === 'great') kick = 1.8;
        constellationWas = constellation.phase;
        hold = 0;
      } else if (spell.key === 'earth' && earth) {
        // Earth: held, circles written on the ground where the look falls; let go, a pillar of rock out of each (earth.js)
        const wrote = earth.drawing;
        earth.hold(down && ((cooldown <= 0 && cd.earth <= 0) || earth.drawing), camera.position, dir);
        if (earth.drawing) { power = 1.3 + 0.9 * earth.charge; circle = 0.4 + 0.6 * earth.charge; } else if (wrote) { kick = 1; cd.earth = NIGHT ? 9 : WAITS.earth; }
        hold = 0;
      } else if (spell.key === 'vermilion' && vermilion) {
        // Vermilion: one for each press, of either button; eleven, and then a short wait (vermilion.js)
        if (((down && !redWas) || (altNow && !altWas)) && (cooldown <= 0 || byHand)) {
          const to = hit.none ? tmp.copy(camera.position).addScaledVector(dir, 200) : tmp.copy(hit.point);
          if (vermilion.shoot(tip, to.sub(tip))) { kick = Math.max(kick, vermilion.left === 0 ? 1.1 : 0.6); redOut = 0.45; }
        }
        // (his staff is held out while he is shooting, not for as long as this is the spell chosen)
        redOut = Math.max(0, redOut - realDt); if (redOut > 0) { power = 1.2 + 0.1 * vermilion.left; circle = 0.3; }
        hold = 0;
      } else if (spell.key === 'ward' && ward) {
        // A ward: held, the look draws it in the air; let go, it is set, and stands (ward.js)
        ward.hold(down && ((cooldown <= 0 && cd.ward <= 0) || ward.phase === 'draw'), dt, wizFrame);
        // (the other button: a small sphere of cells round them, that goes with them)
        if (alt && !altWas && cd.orb <= 0 && ward.sphere(chestAt)) { kick = Math.max(kick, 0.6); cd.orb = WAITS.orb; }
        if (ward.phase === 'draw') { power = 1.4 + 0.8 * ward.charge; circle = 0.5 + 0.5 * ward.charge; } else if (wardWas === 'draw') { kick = 0.8; cd.ward = WAITS.ward; }
        wardWas = ward.phase;
        hold = 0;
      } else if (spell.key === 'cleave' && cleave) {
        // The Cleave: held, the staff draws its line across the view; let go, everything it crossed is cut (cleave.js)
        // (the other button, in a fight: a flying slash, thrown at once where they look)
        if (slashes && fight && altNow && !altWas && cleave.phase === 'idle' && cd.slash <= 0) { cd.slash = WAITS.slash; camera.getWorldDirection(tmp); slashes.fire(wizEye.clone().addScaledVector(tmp, 3.5), tmp.clone(), (Math.random() - 0.5) * 1.4, 'me'); kick = 1; }
        const was = cleave.phase;
        cleave.hold(down && (free('cleave') || cleave.phase !== 'idle'), camera.position, dir);
        if (cleave.phase === 'aim') { power = 1.1; circle = 0.25; }
        else if (cleave.phase === 'draw') {
          power = 1.1 + 0.8 * cleave.charge; circle = 0.3 + 0.7 * cleave.charge;
          // (light gathers at the staff's head as it draws, and is drawn out along the way it is swept)
          const n = 30 * realDt;
          for (let q = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); q > 0; q--) fx.spawn({ kind: 3, x: tip.x + rnd(0.04), y: tip.y + rnd(0.04), z: tip.z + rnd(0.04), vx: rnd(0.3), vy: rnd(0.3), vz: rnd(0.3), life: 0.25 + 0.2 * Math.random(), size: [0.06, 0.02], colour: [1, 0.95, 0.8] });
        } else if (cleave.phase === 'strike') { power = 1.6; circle = 1; }
        if ((was === 'draw' || was === 'held') && cleave.phase === 'strike') { kick = 1.5; lock('cleave', WAITS.cleave); }
        hold = 0;
      } else if (spell.key === 'smite' && smite) {
        // Smite: held, red lightning gathers on them; let go, it is thrown where they look, and the sky answers (smite.js)
        // (looked at, he is what it is thrown at: the place on him the eye's line meets, however high, and nearly-on-him counts at his edges)
        const him = foeBody ? foeBody.ray(camera.position, dir, hit.none ? 160 : hit.dist, 0.035 * foeBody.tall) : null;
        const place = () => { if (him) return tmp.copy(him.point); const p = hit.none ? tmp.copy(camera.position).addScaledVector(dir, 60) : tmp.copy(hit.point); { const dx = p.x - walker.feet.x, dz = p.z - walker.feet.z, far = Math.hypot(dx, dz); if (far > 45) { p.x = walker.feet.x + dx * 45 / far; p.z = walker.feet.z + dz * 45 / far; p.y = -1e9; } } p.y = hit.none || hit.ground || hit.water ? surfaceAt(world, p.x, p.z) : Math.max(p.y, surfaceAt(world, p.x, p.z)); return p; };
        // (what is built is marked where it is aimed at: on the ground the ground's own circle is the mark)
        const built = (at) => { if (him) { smite.mark(at, camera); foeBody.mark(him, dir, wrath ? 1.3 : 0.8); return; } if (block === null || at.y - world.ground(at.x, at.z) < 1.2) smite.mark(null); else smite.mark(at, camera); };
        if (down && cooldown <= 0 && (wrath || (smite.free && (!fight || cd.smite <= 0)))) {
          if (!wrath) { wrath = true; smite.begin(); }
          smite.hold(cdt, place());
        } else if (wrath) { wrath = false; smite.release(place(), tip, him ? foeBody.pin(him) : null); cooldown = 0.05; if (fight) cd.smite = WAITS.smite; }
        if (wrath) { power = 2; circle = 0.5; target = smite.centre; seal = him ? 0 : smite.centre.y - world.ground(smite.centre.x, smite.centre.z) < 1.2 ? 0.7 : 0; U.uSeal.value.z = smite.reach; built(smite.centre, 3); }
        // (its mark lies where it would go, before it is called: so that it is aimed, and then thrown)
        else if (smite.free) { target = smiteAt.copy(place()); seal = him ? 0 : smiteAt.y - world.ground(smiteAt.x, smiteAt.z) < 1.2 ? 0.7 : 0; U.uSeal.value.z = 3; built(smiteAt, 3); }
        if (smite.kick > 0) kick = Math.max(kick, 1.7 * smite.kick);
        hold = 0;
      } else if (spell.key === 'gaze' && gaze) {
        // The Gaze, cast as the Cleave is. A press takes its mark out: the world all but stops (whoever is in the air
        // hangs there) and a mark lies on the ground where the staff points, to be carried anywhere. Pressed again and
        // held, the eyes open over the mark; while it is held, the look turned from there turns which way is down in it;
        // let go, they shut (gaze.js). Pressed and let go at once: one blow, and the mark stays out for another. The right button puts the mark away.
        flat.set(dir.x, 0, dir.z).normalize();
        const spot = () => {
          const p = hit.none ? tmp.copy(camera.position).addScaledVector(flat, 40) : tmp.copy(hit.point);
          // (never nearer than twelve metres: it is not a thing to stand in; and its middle is on the ground)
          if (Math.hypot(p.x - camera.position.x, p.z - camera.position.z) < 12) { p.x = camera.position.x + flat.x * 12; p.z = camera.position.z + flat.z * 12; }
          p.y = surfaceAt(world, p.x, p.z);
          return p;
        };
        // (As Zenith is cast: pressed and held, and let go. While it is chosen its mark lies on the ground where the
        // staff points, the world going on about it; pressed, the eyes open over the mark at once; held, they stay
        // open and the weight comes on; let go, they shut. Pressed and let go at once: one blow.)
        if (stare) {
          if (down) { if (gaze.hold(cdt)) { gaze.release(); stare = false; cooldown = 1.6; kick = 1.4; if (fight) cd.gaze = WAITS.gaze; } }
          else { stare = false; gaze.release(); kick = 1.4; cooldown = 0.7; if (fight) cd.gaze = WAITS.gaze; }
        } else if (cooldown <= 0 && !gaze.busy && (!fight || cd.gaze <= 0)) {
          spotting = true; live = true;
          gaze.mark(spot(), true);
          if (down && !gazeDown) { spotting = false; stare = true; gaze.mark(null); gaze.begin(spot(), camera.position, dir); }
        } else if (spotting) { spotting = false; gaze.mark(null); }
        gazeDown = down;
        // (the game's own circle is written on the ground at the foot of the ball; and, before it is cast, is its mark)
        if (stare) { power = 1.3 + 1.2 * gaze.strength + 0.15 * Math.sin(U.uNow.value * 14); circle = 0.3 + 0.7 * gaze.strength; target = gaze.ground; if (gaze.foot > 1) { seal = 0.75; U.uSeal.value.z = gaze.foot; } }
        else if (spotting) { power = 1.1; circle = 0.25; target = gaze.markAt; seal = 1; U.uSeal.value.z = gaze.foot; }
        hold = 0;
      } else if (spell.key === 'colossus' && giant) {
        // The Colossus: held, a giant is written behind them and raises his staff as they do; let go, his comes down (giant.js)
        giant.hold(down && (cooldown <= 0 || giant.busy), walker.feet, walker.yaw);
        if (giant.charge > 0) { power = 1.3 + 1.3 * giant.charge; circle = 0.35 + 0.65 * giant.charge; }
        if (giant.aiming) { target = giant.aim; seal = 0.4 + 0.6 * giant.charge; U.uSeal.value.z = 5.5; }
        if (giant.kick > 1.5) { kick = 1.7; cooldown = 3.2; }
        if (giant.phase === 'strike') { power = 2.6; circle = 1; }
        hold = 0;
      } else if (spell.key === 'domain' && domain) {
        // The Shrine: held, it waits to be told which of its two; told, it rises where they stand (domain.js)
        domain.hold(down && cooldown <= 0, walker.feet, cdt);
        // (against the boss there is no saying which: it is always the second, the quick one)
        if (BOSS && domain.phase === 'choose') domain.choose(1);
        if (domain.phase === 'choose') { power = 1.6 + 0.4 * Math.sin(U.uNow.value * 9); circle = 1; target = domain.centre; seal = 1; U.uSeal.value.z = 2.6; }
        else if (domain.phase === 'hush' || domain.phase === 'rise' || domain.phase === 'live' || domain.phase === 'finale') { power = 2.4; circle = 1; target = domain.centre; seal = domain.phase === 'live' || domain.phase === 'finale' ? 0.22 : 1; U.uSeal.value.z = Math.max(2.6, domain.radius * domain.spread); if (domain.phase === 'rise') kick = Math.max(kick, 1.2); }
        hold = 0;
      } else if (spell.key === 'doom' && doom) {
        // Doom: pressed once. It is said, and after that it is not theirs to stop (doom.js)
        if (down && cooldown <= 0 && !doom.busy) doom.begin(walker);
        if (doom.busy) { const h = doom.heat; power = 0.45 + 1.0 * h + (doom.strength > 0 ? 0.35 * Math.sin(U.uNow.value * 19) : 0); circle = 0; cooldown = 2.5; }
        hold = 0;
      } else if (spell.key === 'zenith' && zenith) {
        // Zenith: held, a sun grows over the staff and they are carried up with it; let go, it is thrown where they look (zenith.js)
        if (down && (noon ? cooldown <= 0 : free('zenith')) && (noon || (!zenith.busy && fight?.sunBy?.() !== 'foe'))) {
          if (!noon) { noon = true; zenith.begin(walker); }
          if (zenith.hold(cdt)) { zenith.release(); noon = false; lock('zenith', WAITS.zenith); }
        } else if (noon) { noon = false; zenith.release(); lock('zenith', WAITS.zenith); }
        if (noon) {
          const h = zenith.heat; power = 1.4 + 1.5 * h + 0.25 * Math.sin(U.uNow.value * 23); circle = 0.3 + 0.7 * h;
          // (its circle is on the ground where it will go, as wide as what it will burn)
          if (zenith.aiming) { target = zenith.aim; seal = 0.45 + 0.55 * h; U.uSeal.value.z = zenith.reach; }
        }
        if (zenith.kick > 0) kick = Math.max(kick, 1.7 * zenith.kick);
        hold = 0;
      } else if (spell.key === 'nadir' && nadir) {
        // Nadir: held, power is drawn in and they go up, and wait there. Let go then (having held all the way up), or
        // pressed again (having let go on the way), they come down where they look (nadir.js). Let go while it is
        // still being gathered: a leap, and a smaller blow. (A press that sent them down does not begin the next.)
        const pressed = down && !gripped, loosed = !down && gripped; gripped = down;
        if (!down) spent = false;
        if (!dove) { if (down && !spent && cooldown <= 0 && !nadir.busy) { dove = true; nadir.begin(walker); } }
        else if (nadir.phase === 'form') { if (!down) { dove = false; nadir.release(); cooldown = nadir.phase === 'idle' ? 0 : 3; } }
        else if (nadir.phase === 'aloft') { if (pressed || loosed || nadir.hold(dt)) { spent = down; dove = false; nadir.release(); cooldown = 3; } }
        else if (nadir.phase !== 'rise') dove = false;
        nadir.grip(down);
        if (dove || nadir.aiming) {
          const h = nadir.heat; power = 1.2 + 1.6 * h + 0.25 * Math.sin(U.uNow.value * 23); circle = nadir.phase === 'form' ? nadir.reach : 0.3 + 0.7 * h;
          // (its circle: under their feet while it is gathered, then on the ground where they will land, as wide as what it will break)
          if (nadir.aiming) { target = nadir.aim; seal = 0.45 + 0.55 * h; U.uSeal.value.z = nadir.mark; }
          else { target = nadir.under; seal = nadir.padOn; U.uSeal.value.z = nadir.pad; }
        }
        if (nadir.kick > 0) kick = Math.max(kick, 1.7 * nadir.kick);
        hold = 0;
      } else if ((spell.key === 'void' || spell.key === 'verdict' || spell.key === 'doomfall') && merefield) {
        // Merefield's three, each pressed once (merefield.js): the Void opens where they stand; the other two fall where they look
        const m = merefield[spell.key];
        const aimAt = () => {
          flat.set(dir.x, 0, dir.z).normalize();
          const p = hit.none ? tmp.copy(camera.position).addScaledVector(flat, 40) : tmp.copy(hit.point);
          const dx = p.x - walker.feet.x, dz = p.z - walker.feet.z, far = Math.hypot(dx, dz);
          if (far > 60) { p.x = walker.feet.x + dx * 60 / far; p.z = walker.feet.z + dz * 60 / far; }
          p.y = surfaceAt(world, p.x, p.z);
          return p;
        };
        if (down && cooldown <= 0 && !m.busy) {
          if (spell.key === 'void' ? m.begin(walker.feet) : m.begin(aimAt().clone())) { cooldown = m.wait; kick = Math.max(kick, 0.8); }
        }
        if (m.busy) { power = 1.6 + 0.3 * Math.sin(U.uNow.value * 13); circle = 1; if (spell.key !== 'void') { target = m.centre; seal = 1; U.uSeal.value.z = m.reach; } }
        else if (spell.key !== 'void' && cooldown <= 0) { target = aimAt().clone(); seal = 0.6; U.uSeal.value.z = m.reach; }
        hold = 0;
      } else if ((spell.key === 'red' && red) || (spell.key === 'purple' && purple) || (spell.key === 'rift' && rift)) {
        hold = 0;
      } else if (spell.key === 'lodestar' && lodestar) {
        // Lodestar: held, a blue star leaves the staff and is led about by where they look, and what it passes goes into it; let go, it bursts (lodestar.js)
        if (down && cooldown <= 0 && (star || (!lodestar.busy && !gather?.busy))) {
          if (!star) { star = true; lodestar.begin(tip, camera.position); }
          lodestar.lead(tip, camera.position, dir, hit, walker.feet);
          if (lodestar.hold(dt)) { lodestar.release(); star = false; cooldown = 3; kick = 1.4; }
        } else if (star) { star = false; lodestar.release(); cooldown = 3; kick = 1.4; }
        if (star) {
          const h = lodestar.heat; power = 1.3 + 1.2 * h; circle = 0.3 + 0.7 * h;
          kick = Math.max(kick, lodestar.tremble * (0.55 + 0.45 * Math.sin(U.uNow.value * 53) * Math.sin(U.uNow.value * 37)));
        }
        hold = 0;
      } else if (spell.key === 'gather' && gather) {
        // Gather: held, the meadow goes up to the bead before the sun; let go, what it has made falls (gather.js)
        if (down && cooldown <= 0 && (moon || !gather.busy)) {
          if (!moon) { moon = true; gather.begin(tip, camera.position); }
          if (gather.hold(dt)) { gather.release(); moon = false; cooldown = 5; kick = 1.4; }
        } else if (moon) { moon = false; gather.release(); cooldown = 5; kick = 1.4; }
        if (moon) {
          // (the staff shakes in the hand, harder as the ball grows)
          const h = gather.heat; power = 1.3 + 1.3 * h + 0.3 * h * Math.sin(U.uNow.value * 31); circle = 0.3 + 0.7 * h;
          kick = Math.max(kick, gather.tremble * (0.55 + 0.45 * Math.sin(U.uNow.value * 53) * Math.sin(U.uNow.value * 37)));
          // (its circle on the ground is under the ball only: drawn as wide as the ball reaches, its light bleached the grass for fifty metres)
          target = gather.ground; seal = 0.3 + 0.3 * h; U.uSeal.value.z = 6 + 8 * h;
        }
        hold = 0;
      } else if (spell.key === 'chains') {
        // Chains: pressed while he is looked at, they take him if he can be taken (night-boss.js, chains.js). Held, they are thrown the moment he can be.
        if (down && cooldown <= 0 && chainsTake?.(dir)) { cooldown = 1; kick = 1.3; }
        hold = 0;
      } else if (spell.key === 'singularity') {
        if (down && cooldown <= 0 && (tether || !hole.busy)) {
          if (!tether) {
            // over the place aimed at (never nearer than twenty-two metres)
            flat.set(dir.x, 0, dir.z).normalize();
            const p = hit.none ? tmp.copy(camera.position).addScaledVector(flat, 40) : tmp.copy(hit.point);
            if (Math.hypot(p.x - camera.position.x, p.z - camera.position.z) < 22) { p.x = camera.position.x + flat.x * 22; p.z = camera.position.z + flat.z * 22; }
            p.y = surfaceAt(world, p.x, p.z);
            tether = true; hole.begin(p, camera.position);
          }
          if (hole.hold(dt)) { hole.release(); tether = false; cooldown = 3; kick = 1.3; }
        } else if (tether) { tether = false; hole.release(); cooldown = 3; kick = 1.3; }
        if (tether) { power = 1.5 + 0.2 * Math.sin(U.uNow.value * 16); circle = 0.3; target = hole.ground; seal = hole.power; U.uSeal.value.z = 6 + 2.6 * hole.radius; }
        hold = 0;
      } else if (spell.key === 'explosion') {
        if (down && !primed && (channel ? cooldown <= 0 : free('explosion')) && !blast.busy && (channel || fight?.blastBy?.() !== 'foe')) {
          if (!channel) {
            // over the place aimed at (never nearer than sixteen metres: it is not a thing to stand under)
            flat.set(dir.x, 0, dir.z).normalize();
            const p = hit.none ? tmp.copy(camera.position).addScaledVector(flat, 45) : tmp.copy(hit.point);
            if (Math.hypot(p.x - camera.position.x, p.z - camera.position.z) < 16) { p.x = camera.position.x + flat.x * 16; p.z = camera.position.z + flat.z * 16; }
            p.y = surfaceAt(world, p.x, p.z);
            channel = true; blast.begin(p);
          }
          if (blast.gather(cdt) && !byHand) { channel = false; blast.fire(); lock('explosion', WAITS.explosion); kick = 1.6; }
        // (in a fight, let go part way it goes off as it is, the smaller for it; let go before it is anything, it comes to nothing)
        } else if (channel) { channel = false; if (byHand ? blast.charge >= 0.2 : fight && blast.charge >= fight.blastLeast) { kick = 0.8 + 0.8 * blast.charge; blast.fire(byHand ? blast.charge : null); lock('explosion', WAITS.explosion); } else blast.cancel(); }
        if (blast.charge > 0) { power = 2.4 + 0.4 * Math.sin(U.uNow.value * 18); circle = 0.4 + 0.6 * blast.charge; target = blast.centre; seal = blast.charge; U.uSeal.value.z = 4 + 8 * blast.charge; }
        hold = 0;
      } else if (!spell.pour) {
        // gathered while the button is held, and thrown when it is let go
        if (down && cooldown <= 0) {
          power = 1.3 + 1.7 * charge; circle = 0.35 + 0.65 * charge;
          if (spell.key === 'fire') {
            const n = (24 + 50 * charge) * dt;
            for (let q = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); q > 0; q--) fx.spawn({ kind: 0, x: tip.x + rnd(0.05), y: tip.y - 0.03, z: tip.z + rnd(0.05), vx: rnd(0.12), vy: 0.2 + 0.3 * Math.random(), vz: rnd(0.12), life: 0.2 + 0.18 * Math.random(), size: [0.022 + 0.04 * charge, 0.04 + 0.055 * charge], colour: [1, 1, 1], alpha: 0.9 });
            if (hit.ground && !hit.water) { seal = 0.5 + 0.5 * charge; target = hit.point; U.uSeal.value.z = 1.5 + 3.4 * charge; }
          } else {
            const n = 40 * dt * (0.4 + charge);
            for (let q = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); q > 0; q--) { const a = Math.random() * 6.283, r = 0.05 + 0.05 * Math.random(); fx.spawn({ kind: 5, x: tip.x + Math.cos(a) * r, y: tip.y + rnd(0.05), z: tip.z + Math.sin(a) * r, vx: -Math.sin(a) * 0.5, vy: rnd(0.1), vz: Math.cos(a) * 0.5, life: 0.3, size: [0.004, 0.004], colour: [0.9, 1, 0.95], alpha: 0.5 }); }
          }
        } else if (hold > 0) {
          // (in a fight, fire let go before it is anything is nothing)
          if (spell.key !== 'fire') throwWind(charge); else if (!fight || hold >= fight.least) throwFire(charge, hit);
          hold = 0;
        }
      } else if (down) {
        power = 2.2 + 0.3 * Math.sin(U.uNow.value * 14); circle = 0.7;
        if (!hit.none && hit.dist < reach) { target = hit.point; seal = 1; U.uSeal.value.z = spell.key === 'frost' ? 3.1 : 3.4; }
        if (spell.key === 'frost') {
          // Cold streams from the staff to the place in lines that show against anything, with ice in it. Where it
          // lands it rolls outward along the ground, and the frost spreads from there for as long as it is poured.
          const far = Math.min(hit.dist, reach), spread = 1.2 + 4.3 * (1 - Math.exp(-hold * 0.55)), n = 200 * dt;
          for (let q = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); q > 0; q--) {
            const sp = 16 + 6 * Math.random(), wide = sp * 0.055, pick = Math.random(), life = Math.min(1.1, far / sp);
            const vx = dir.x * sp + rnd(wide), vy = dir.y * sp + rnd(wide), vz = dir.z * sp + rnd(wide);
            if (pick < 0.36) fx.spawn({ kind: 1, x: tip.x, y: tip.y, z: tip.z, vx, vy, vz, life, size: [0.03, 0.06], colour: Math.random() < 0.5 ? [0.3, 0.72, 1] : [0.75, 0.95, 1] });
            else if (pick < 0.6) fx.spawn({ kind: 3, x: tip.x, y: tip.y, z: tip.z, vx: vx * 0.95, vy: vy * 0.95, vz: vz * 0.95, life, size: [0.05, 0.11], colour: [0.85, 0.97, 1], drag: 0.1 });
            else if (pick < 0.8) fx.spawn({ kind: 6, x: tip.x, y: tip.y, z: tip.z, vx, vy, vz, life, size: [0.12, 0.75], colour: [0.25, 0.65, 1], alpha: 0.2 });
            else fx.spawn({ kind: 2, x: tip.x, y: tip.y, z: tip.z, vx, vy, vz, life: Math.min(0.9, far / sp), size: [0.07, 0.8], colour: [0.42, 0.66, 1], alpha: 0.3, drag: 0.2 });
          }
          if (target) {
            U.uSeal.value.z = spread;
            const floor = (x, z) => surfaceAt(world, x, z);
            world.mark(target.x, target.z, spread, 1, dt * 1.3);
            if (fire.quench(target.x, target.z, spread * 0.9)) for (let i = 0; i < 3; i++) fx.spawn({ kind: 2, x: target.x + rnd(1.5), y: target.y + 0.4, z: target.z + rnd(1.5), vy: 2.2, life: 1.8, size: [0.6, 2.2], colour: [0.92, 0.95, 1], alpha: 0.4, wind: 0.5 });
            // cold rolling outward over the ground from where it lands: mist that keeps low, and lines of it
            const n2 = 46 * dt;
            for (let q = Math.floor(n2) + (Math.random() < n2 % 1 ? 1 : 0); q > 0; q--) {
              const a = Math.random() * 6.283, r = spread * 0.2 * Math.random(), x = target.x + Math.cos(a) * r, z = target.z + Math.sin(a) * r, sp = 2.4 + 3 * Math.random();
              fx.spawn({ kind: 2, x, y: floor(x, z) + 0.2, z, vx: Math.cos(a) * sp, vy: 0.15, vz: Math.sin(a) * sp, life: 0.8 + 0.6 * Math.random(), size: [0.25, 1.0], colour: [0.48, 0.7, 1], alpha: 0.2, drag: 0.9 });
            }
            const n3 = 34 * dt;
            for (let q = Math.floor(n3) + (Math.random() < n3 % 1 ? 1 : 0); q > 0; q--) {
              const a = Math.random() * 6.283, r = spread * 0.12, x = target.x + Math.cos(a) * r, z = target.z + Math.sin(a) * r, sp = 6 + 3 * Math.random();
              fx.spawn({ kind: 5, x, y: floor(x, z) + 0.14, z, vx: Math.cos(a) * sp, vy: 0, vz: Math.sin(a) * sp, life: Math.min(1.1, (spread * 0.9) / sp), size: [0.012, 0.012], colour: [0.35, 0.78, 1], alpha: 0.8, rot: 14 + 12 * Math.random() });
            }
            // and crystals glinting where the frost has just reached
            const n4 = 40 * dt;
            for (let q = Math.floor(n4) + (Math.random() < n4 % 1 ? 1 : 0); q > 0; q--) { const a = Math.random() * 6.283, r = spread * (0.75 + 0.25 * Math.random()), x = target.x + Math.cos(a) * r, z = target.z + Math.sin(a) * r; fx.spawn({ kind: 3, x, y: floor(x, z) + 0.1 + 0.4 * Math.random(), z, vy: 0.5, life: 0.6, size: [0.07, 0.02], colour: [0.8, 0.95, 1] }); }
            for (const tree of nearbyTrees(world, target.x, target.z, spread * .7, hit.tree)) { if (!tree) continue; if (tree === hit.tree || Math.hypot(tree.x - target.x, tree.z - target.z) < spread * 0.7) { tree.frost = Math.min(1, tree.frost + dt * (tree === hit.tree ? 0.7 : 0.35)); if (tree.frost > 0.4) tree.burning = 0; world.treeChanged(tree); } }
          }
        } else {
          // Growth: a stream of green and gold light arcs from the staff to the place, with leaves and petals borne
          // on it. Where it lands light wells up out of the ground, leaves wind upward round it, and the meadow
          // comes back, and more than back, in a ring that widens for as long as it is poured.
          if (target) {
            const far = tmp.copy(target).sub(tip).length(), spread = 1.4 + 4.4 * (1 - Math.exp(-hold * 0.5)), G = 7, n = 150 * dt;
            const PETALS = [[1, 0.55, 0.75], [1, 0.97, 0.9], [1, 0.85, 0.3], [0.35, 0.72, 0.16], [0.5, 0.82, 0.2]];
            U.uSeal.value.z = spread;
            for (let q = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); q > 0; q--) {
              // (lobbed, so that it arcs over and comes down on the place)
              const sp = 13 + 4 * Math.random(), T = far / sp, pick = Math.random(), c = Math.random() < 0.35 ? [1, 0.88, 0.4] : [0.45, 1, 0.3];
              const o = { x: tip.x, y: tip.y, z: tip.z, vx: (target.x - tip.x) / T + rnd(0.7), vy: (target.y - tip.y) / T + 0.5 * G * T + rnd(0.7), vz: (target.z - tip.z) / T + rnd(0.7), life: T, grav: -G };
              if (pick < 0.34) fx.spawn({ ...o, kind: 1, size: [0.03, 0.06], colour: c });
              else if (pick < 0.58) fx.spawn({ ...o, kind: 3, size: [0.05, 0.1], colour: c });
              else if (pick < 0.78) fx.spawn({ ...o, kind: 6, size: [0.1, 0.6], colour: [0.35, 0.9, 0.25], alpha: 0.16 });
              else fx.spawn({ ...o, kind: 4, size: [0.012, 0.085], colour: PETALS[Math.floor(Math.random() * PETALS.length)], rot: Math.random() * 6.283, spin: rnd(9) });
            }
            const n2 = 150 * dt;
            for (let q = Math.floor(n2) + (Math.random() < n2 % 1 ? 1 : 0); q > 0; q--) {
              const a = Math.random() * 6.283, r = spread * Math.sqrt(Math.random()), x = target.x + Math.cos(a) * r, z = target.z + Math.sin(a) * r, y = world.ground(x, z), pick = Math.random();
              const c = Math.random() < 0.4 ? [1, 0.9, 0.45] : [0.5, 1, 0.35];
              // light welling up in motes and in wavering threads; leaves and petals winding upward round the place;
              // lines of it running out along the ground; and a glow over all
              if (pick < 0.3) fx.spawn({ kind: 3, x, y: y + 0.1, z, vx: rnd(0.2), vy: 0.8 + 1.8 * Math.random(), vz: rnd(0.2), life: 1 + Math.random(), size: [0.13, 0.04], colour: c });
              else if (pick < 0.5) fx.spawn({ kind: 5, x, y: y + 0.3, z, vx: rnd(0.3), vy: 2.2 + 1.5 * Math.random(), vz: rnd(0.3), life: 0.9 + 0.6 * Math.random(), size: [0.02, 0.02], colour: c, alpha: 0.7, rot: 22 + 16 * Math.random() });
              else if (pick < 0.78) fx.spawn({ kind: 4, x, y: y + 0.2, z, vx: -Math.sin(a) * 2.4 + rnd(0.4), vy: 0.9 + 1.8 * Math.random(), vz: Math.cos(a) * 2.4 + rnd(0.4), life: 1.4 + Math.random(), size: [0.1, 0.15], colour: PETALS[Math.floor(Math.random() * PETALS.length)], grav: -0.6, drag: 0.5, rot: Math.random() * 6.283, spin: rnd(8) });
              else if (pick < 0.9) { const sp = 4 + 2.5 * Math.random(), r0 = spread * 0.12; fx.spawn({ kind: 5, x: target.x + Math.cos(a) * r0, y: world.ground(target.x + Math.cos(a) * r0, target.z + Math.sin(a) * r0) + 0.16, z: target.z + Math.sin(a) * r0, vx: Math.cos(a) * sp, vy: 0, vz: Math.sin(a) * sp, life: Math.min(1.2, (spread * 0.9) / sp), size: [0.02, 0.02], colour: c, alpha: 0.8, rot: 12 + 10 * Math.random() }); }
              else fx.spawn({ kind: 6, x, y: y + 0.6, z, life: 1 + 0.6 * Math.random(), size: [1.0, 2.4], colour: [0.6, 1, 0.3], alpha: 0.09 });
            }
            // where it has just reached, the flowers come out: a puff of petals and a wink of light at the edge of it
            const n3 = 22 * dt;
            for (let q = Math.floor(n3) + (Math.random() < n3 % 1 ? 1 : 0); q > 0; q--) {
              const a = Math.random() * 6.283, r = spread * (0.8 + 0.2 * Math.random()), x = target.x + Math.cos(a) * r, z = target.z + Math.sin(a) * r, y = world.ground(x, z), petal = PETALS[Math.floor(Math.random() * 3)];
              fx.spawn({ kind: 3, x, y: y + 0.35, z, life: 0.4, size: [0.3, 0.08], colour: [1, 0.95, 0.6] });
              for (let k = 0; k < 6; k++) fx.spawn({ kind: 4, x, y: y + 0.35, z, vx: rnd(1.3), vy: 1.4 + 1.6 * Math.random(), vz: rnd(1.3), life: 0.9 + 0.6 * Math.random(), size: [0.07, 0.1], colour: petal, grav: -4, drag: 0.6, rot: Math.random() * 6.283, spin: rnd(10) });
            }
            melt(target.x, target.z, spread * 0.9 * Math.min(1, hold));
            fire.regrow(target.x, target.z, spread, dt * 0.9);
            world.mark(target.x, target.z, spread, 3, dt * 0.7);
            for (const tree of nearbyTrees(world, target.x, target.z, spread * .8, hit.tree)) { if (!tree) continue; if (tree === hit.tree || Math.hypot(tree.x - target.x, tree.z - target.z) < spread * 0.8) { if (tree.burning <= 0) tree.burnt = Math.max(0, tree.burnt - dt * 0.3); tree.frost = Math.max(0, tree.frost - dt * 0.6); world.treeChanged(tree); } }
          }
        }
        hold += 0;
      } else hold = 0;

      // (apart: what this spell has just asked everything to wait is its own to wait, and the rest wait a moment)
      if (apart && cooldown > before + 1e-6) { mine[spell.key] = APART[spell.key] ?? cooldown; if (AMONG > shared) { shared = Math.min(cooldown, AMONG); loud = false; } }
      if (barred) down = held;
      if (rift) {
        if (!own()) rift.cancel();
        rift.update(cdt,spell.key==='rift' && own() && cooldown<=0 && (down||orbTap));
      }
      if (purple) {
        if (!own()) purple.cancel();
        const active = spell.key === 'purple' && cooldown <= 0 && own();
        const fired = purple.update(cdt, active && (down || orbTap), tip, dir, hit);
        if (active && purple.charge) { power = 1.48 + purple.charge; circle = .35 + .54 * purple.charge; }
        if (fired) { kick = 1.72; cooldown = 3.4; }
      }
      if (red) {
        const active = spell.key === 'red' && cooldown <= 0;
        const fired = red.update(cdt, active && (down || orbTap), tip, dir, hit);
        if (active && (red.phase === 'wind' || red.phase === 'pin')) {
          power = 1.6 + red.charge; circle = .38 + .54 * red.charge;
        }
        if (fired) { kick = 1.55; cooldown = 2.2; }
      }
      orbTap = false;
      cast.key = spell.key; cast.holding = (spell.key === 'fire' || spell.key === 'wind') && down && cooldown <= 0; cast.charge = cast.holding ? charge : 0;
      if(spell.key==='rift' && rift?.charge){cast.holding=true;cast.charge=rift.charge;}
      if (spell.key==='purple' && purple?.charge) { cast.holding=true; cast.charge=purple.charge; }
      if (spell.key==='red' && red?.charge) { cast.holding=true; cast.charge=red.charge; }
      // (in a fight the rival's sun has its circle on the ground as theirs does: where it will go)
      if (fight?.sunBy?.() === 'foe' && zenith?.aiming) { target = zenith.aim; seal = 0.45 + 0.55 * zenith.heat; U.uSeal.value.z = zenith.reach; }
      cast.pour = spell.pour && down ? spell.key : null; cast.target = cast.pour && target ? target : null;
      cast.spread = spell.key === 'frost' ? 1.2 + 4.3 * (1 - Math.exp(-hold * 0.55)) : 1.4 + 4.4 * (1 - Math.exp(-hold * 0.5));
      cast.water = Boolean(cast.target) && world.ground(target.x, target.z) < waterLevel(world, target.x, target.z);

      // --- what has been thrown ---
      let carried = null;
      for (let i = bolts.length - 1; i >= 0; i--) {
        const b = bolts[i];
        b.life += dt; b.v.y -= 3.2 * dt; boltFrom.copy(b.p); b.p.addScaledVector(b.v, dt);
        const n = (130 + 150 * b.big) * dt;
        for (let q = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); q > 0; q--) fx.spawn({ kind: 0, x: b.p.x + rnd(0.1 + 0.2 * b.big), y: b.p.y + rnd(0.1 + 0.2 * b.big), z: b.p.z + rnd(0.1 + 0.2 * b.big), vx: b.v.x * 0.12 + rnd(0.6), vy: b.v.y * 0.12 + 0.8, vz: b.v.z * 0.12 + rnd(0.6), life: 0.22 + 0.25 * Math.random(), size: [(0.13 + 0.2 * b.big) * Math.min(1, 0.25 + b.life * 3), (0.24 + 0.34 * b.big) * Math.min(1, 0.25 + b.life * 3)], colour: [1, 1, 1], rot: Math.random() * 6.283 });
        fx.spawn({ kind: 1, x: b.p.x, y: b.p.y, z: b.p.z, vx: b.v.x, vy: b.v.y, vz: b.v.z, life: 0.05, size: [(0.12 + 0.14 * b.big) * Math.min(1, 0.2 + b.life * 3), 0.1 + 0.1 * b.big], colour: [1, 0.72, 0.3], alpha: 0.9 });
        fx.spawn({ kind: 6, x: b.p.x, y: b.p.y, z: b.p.z, life: 0.07, size: [0.6 + 0.6 * b.big, 0.6 + 0.6 * b.big], colour: [1, 0.5, 0.12], alpha: 0.16 });
        if (Math.random() < 20 * dt) fx.spawn({ kind: 1, x: b.p.x, y: b.p.y, z: b.p.z, vx: rnd(3), vy: rnd(3), vz: rnd(3), life: 0.5 + 0.5 * Math.random(), size: [0.035, 0.01], colour: [1, 0.6, 0.15], grav: -4, drag: 1 });
        if (Math.random() < 14 * dt) fx.spawn({ kind: 2, x: b.p.x, y: b.p.y, z: b.p.z, life: 1.1, size: [0.25, 1.1 + b.big], colour: [0.12, 0.12, 0.15], alpha: 0.3, vy: 0.6 });
        carried = b;
        const floor = surfaceAt(world, b.p.x, b.p.z);
        const inTree = nearbyTrees(world, b.p.x, b.p.z, 16).some((t) => t && t.burnt < 0.9 && t.clumps.some(([x, y, z, r]) => Math.hypot(x - b.p.x, y - b.p.y, z - b.p.z) < r * 0.75));
        if (b.p.y <= floor + 0.1 || inTree || b.life > 4 || ruin?.touches(b.p, 0.25 + 0.2 * b.big) || fight?.stops(b, boltFrom)) { if (b.p.y < floor) b.p.y = floor; burst(b.p, b.big, b.by); bolts.splice(i, 1); carried = null; }
      }
      let blowing = null;
      for (let i = gusts.length - 1; i >= 0; i--) {
        const g = gusts[i];
        g.t += dt; g.x += g.dx * g.speed * dt; g.z += g.dz * g.speed * dt;
        const u = Math.min(1, g.t / g.life), fade = Math.min(1, g.t / 0.12) * (1 - Math.max(0, (u - 0.55) / 0.45) ** 2), y = world.ground(g.x, g.z);
        // lines of moving air, and what it tears loose: blades of grass, petals
        const n = 150 * dt * (0.3 + 0.7 * fade) * (g.wide / 4.5);
        for (let q = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); q > 0; q--) { const s = rnd(g.wide), back = 9 * Math.random(), up = Math.random(); fx.spawn({ kind: 5, x: g.x - g.dz * s - g.dx * back, y: y + 0.25 + 3.2 * up * up, z: g.z + g.dx * s - g.dz * back, vx: g.dx * g.speed * 1.15, vy: rnd(1.2), vz: g.dz * g.speed * 1.15, life: 0.35 + 0.3 * Math.random(), size: [0.03, 0.03], colour: [0.94, 1, 0.97], alpha: 0.5, rot: 55 + 70 * Math.random() }); }
        // (and the dust and pollen it lifts off the meadow)
        const n3 = 34 * dt * fade;
        for (let q = Math.floor(n3) + (Math.random() < n3 % 1 ? 1 : 0); q > 0; q--) { const s = rnd(g.wide); fx.spawn({ kind: 2, x: g.x - g.dz * s, y: y + 0.3 + 0.5 * Math.random(), z: g.z + g.dx * s, vx: g.dx * 11 + rnd(1.5), vy: 0.6 + Math.random(), vz: g.dz * 11 + rnd(1.5), life: 0.9 + 0.7 * Math.random(), size: [0.35, 1.7], colour: [0.97, 0.98, 0.9], alpha: 0.13, drag: 1.4 }); }
        const n2 = 90 * dt * world.grassAt(g.x, g.z);
        for (let q = Math.floor(n2) + (Math.random() < n2 % 1 ? 1 : 0); q > 0; q--) { const s = rnd(g.wide * 0.8), petal = Math.random() < 0.25; fx.spawn({ kind: 4, x: g.x - g.dz * s, y: y + 0.25, z: g.z + g.dx * s, vx: g.dx * (9 + 9 * Math.random()) + rnd(2), vy: 2 + 4 * Math.random(), vz: g.dz * (9 + 9 * Math.random()) + rnd(2), life: 1.2 + Math.random(), size: [petal ? 0.045 : 0.07, petal ? 0.045 : 0.07], colour: petal ? [[0.9, 0.2, 0.12], [0.2, 0.35, 0.9], [1, 0.95, 0.85], [0.95, 0.75, 0.1]][Math.floor(Math.random() * 4)] : [0.3, 0.62, 0.12], grav: -5, drag: 0.9, rot: Math.random() * 6.283, spin: rnd(9) }); }
        // it strips leaves off the trees it passes, and drives fire on ahead of it
        for (const tree of nearbyTrees(world, g.x, g.z, g.wide + 8)) {
          if (!tree) continue;
          const t = tree.id ?? tree;
          if (g.hit.has(t) || !tree.clumps.length || tree.burnt > 0.6 || Math.hypot(tree.x - g.x, tree.z - g.z) > g.wide + tree.r) continue;
          g.hit.add(t); tree.shake = 1; world.treeChanged(tree); heard?.('treeShake', { x: tree.x, z: tree.z });
          for (let q = 0; q < 130; q++) { const [x, cy, z, r] = tree.clumps[Math.floor(Math.random() * tree.clumps.length)]; fx.spawn({ kind: 4, x: x + rnd(r), y: cy + rnd(r * 0.6), z: z + rnd(r), vx: g.dx * (8 + 10 * Math.random()) + rnd(3), vy: 1 + 3 * Math.random(), vz: g.dz * (8 + 10 * Math.random()) + rnd(3), life: 1.6 + 1.4 * Math.random(), size: [0.13, 0.13], colour: tree.frost > 0.5 ? [0.85, 0.94, 1] : [0.3 + 0.3 * Math.random(), 0.62, 0.12], grav: -3.5, drag: 0.7, rot: Math.random() * 6.283, spin: rnd(9) }); }
        }
        fire.fan(g.x, g.z, g.dx, g.dz, g.wide);
        ruin?.push(g.x, g.z, g.dx, g.dz, g.wide, 20 * fade, dt);
        ruin?.gust(g.x, g.z, g.dx, g.dz, g.wide, (g.wide - 4.5) / 4.5);
        blowing = { g, fade };
        if (g.t >= g.life) gusts.splice(i, 1);
      }
      if (blowing) { U.uGust.value.set(blowing.g.x, blowing.g.z, blowing.g.wide * 1.4, 1.9 * blowing.fade); U.uGustDir.value.set(blowing.g.dx, blowing.g.dz); U.uGustTail.value = Math.min(blowing.g.t * blowing.g.speed, 16); } else U.uGust.value.w = 0;
      // (a tree a gust has struck goes on shaking for a moment)
      for (let t = 1; t < world.trees.length; t++) { const tree = world.trees[t]; if (tree.shake > 0) { tree.shake = Math.max(0, tree.shake - dt * 0.8); world.treeChanged(tree); } }

      // --- light, the seal, the shock in the grass, and the staff ---
      lit = false;
      flash.power = Math.max(0, flash.power - dt * 2.6); shock.power = Math.max(0, shock.power - dt * 2.2);
      U.uPush.value[1].set(shock.x, shock.z, shock.r * (1.3 - 0.5 * shock.power), 2.2 * shock.power);
      if (carried) lamp(0, carried.p.x, carried.p.y, carried.p.z, 5 + 5 * carried.big, [1.2, 0.5, 0.13], Math.min(1, carried.life * 2.5));
      else if (target && down) lamp(0, target.x, target.y + 1, target.z, 9, spell.key === 'growth' ? [0.8, 1, 0.42] : [col.r, col.g, col.b], spell.key === 'growth' ? 0.6 : spell.pour ? 0.9 : 0.5 * charge);
      else if (glow && glow.power > 0.004) lamp(0, glow.x, glow.y, glow.z, glow.r, glow.c, glow.power);
      else lamp(0, 0, -999, 0, 1, [0, 0, 0], 0);
      blast.update(cdt, realDt, camera.position);
      cleave?.update(realDt);
      altWas = altNow; redWas = down;
      giant?.update(realDt);
      hole.update(dt, realDt, camera.position);
      gather?.update(dt, realDt, camera);
      lodestar?.update(dt, realDt, camera);
      zenith?.update(cdt, realDt, camera);
      nadir?.update(cdt, realDt, camera, tip);
      doom?.update(dt, realDt, camera);
      merefield?.update(dt, realDt, camera);
      if (merefield?.kick > 0) kick = Math.max(kick, merefield.kick);
      domain?.update(cdt, realDt, camera.position, Boolean(time && time.phase !== 'idle' && !time.only), walker.feet);
      twister.update(dt, realDt, camera.position);
      gaze?.update(cdt, realDt, camera, !hole.busy);
      smite?.update(cdt, realDt);
      const hl = hole.light.power >= twister.light.power ? hole.light : twister.light, bl0 = blast.light.power >= hl.power ? blast.light : hl, bl1g = gather && gather.light.power > bl0.power ? gather.light : bl0, bl1 = lodestar && lodestar.light.power > bl1g.power ? lodestar.light : bl1g, bl2z = zenith && zenith.light.power > bl1.power ? zenith.light : bl1, bl2 = nadir && nadir.light.power > bl2z.power ? nadir.light : bl2z, bl3 = doom && doom.light.power > bl2.power ? doom.light : bl2, bl4 = domain && domain.light.power > bl3.power ? domain.light : bl3, bl5 = gaze && gaze.light.power > bl4.power ? gaze.light : bl4, bl6 = smite && smite.light.power > bl5.power ? smite.light : bl5, bl7 = titan && titan.light.power > bl6.power ? titan.light : bl6, bl = merefield && merefield.light.power > bl7.power ? merefield.light : bl7;
      if (bl.power > flash.power * flash.power) lamp(1, bl.x, bl.y, bl.z, bl.r, bl.c, bl.power); else lamp(1, flash.x, flash.y, flash.z, flash.r, flash.c, flash.power * flash.power);
      const [ground, tree] = fire.lamps();
      lamp(2, ground.x, ground.y, ground.z, 15, [2.2, 0.85, 0.2], ground.power);
      lamp(3, tree.x, tree.y, tree.z, 20, [2.2, 0.85, 0.22], tree.power);
      if (purple?.light) {
        const p = purple.centre;
        if (purple.poles[0].visible) {
          purple.poles.forEach(({position:v},i)=>lamp(i,v.x,v.y,v.z,6,i?[.01,.14,1]:[1,.007,.025],purple.light));
        } else lamp(0,p.x,p.y,p.z,purple.phase==='flight'||purple.phase==='after'?Math.max(24,purple.radius*2.3):10,[.54,.052,1],purple.light);
        if (purple.pull) U.uPush.value[1].set(p.x,p.z,11,purple.pull);
        else if (purple.shockP) U.uPush.value[1].set(p.x,p.z,purple.shockR,3*purple.shockP);
        if (purple.groundLight) lamp(purple.poles[0].visible ? 2 : 1,p.x,world.ground(p.x,p.z)+.55,p.z,13,[.38,.025,1],purple.groundLight);
      }
      if (red?.light) {
        const p = red.centre;
        lamp(0, p.x,p.y,p.z,red.phase === 'burst'?19:9,[1,.007,.022],red.light);
        if (red.shockP) U.uPush.value[1].set(p.x,p.z,red.shockR,3*red.shockP);
      }
      U.uLampOn.value = lit ? 1 : 0;
      // (a blast leaves its circle branded on the burnt ground for a while)
      let branded = false;
      if (seal <= 0 && blast.brand > 0) { branded = true; target = blast.centre; seal = blast.brand; U.uSeal.value.z = 12; }
      U.uSealSides.value = branded ? 8 : spell.key === 'nadir' ? -3 : spell.sides; U.uSealWritten.value = nadir ? nadir.padWritten : 1;
      sealPower += ((seal > 0 ? seal : 0) - sealPower) * Math.min(1, dt * (seal > 0 ? 8 : 5));
      if (target) { U.uSeal.value.x = target.x; U.uSeal.value.y = target.z; }
      U.uSeal.value.w = sealPower; if (branded) U.uSealCol.value.set(3.4, 0.75, 0.1); else if (spell.key === 'tornado' && twister.fire > 0.3) U.uSealCol.value.set(5, 1.4, 0.3); else if (spell.key === 'growth') U.uSealCol.value.set(0.85, 1.35, 0.4); else if (spell.key === 'explosion') U.uSealCol.value.set(7, 1.6, 0.3); else U.uSealCol.value.set(col.r * 2.4, col.g * 2.4, col.b * 2.4);
      staff.cast(col, power, circle, kick, dt, spell.sides);
      // the stream from the staff, for a spell that is poured
      // (a whirlwind is on a lead only once it stands: until then nothing goes from the staff, it all happens over there)
      const pouring = (spell.pour && down) || tether || moon || (star && lodestar.phase === 'out') || (leash && twister.down);
      beamPower += ((pouring ? 1 : 0) - beamPower) * Math.min(1, dt * (pouring ? 10 : 7));
      if (pouring) { beamKind = spell.key; if (star) beamTo.copy(lodestar.centre); else if (moon) beamTo.copy(gather.centre); else if (tether) beamTo.copy(hole.centre); else if (leash) beamTo.copy(twister.base).setY(twister.base.y + 5); else if (target) beamTo.copy(target); else beamTo.copy(tip).addScaledVector(dir, Math.min(hit.dist, reach)); }
      const span = tip.distanceTo(beamTo);
      if (beamKind === 'tornado') beam.set(tip, beamTo, 0, 0.012, 0.35, [0.25, 0.7, 0.75], [0.9, 1, 1], beamPower * 0.4);
      else if (beamKind === 'lodestar') beam.set(tip, beamTo, 0, 0.01, 0.2, [0.1, 0.45, 1], [0.8, 0.97, 1], beamPower * 0.6);
      else if (beamKind === 'gather') beam.set(tip, beamTo, 0, 0.01, 0.2, [0.75, 0.7, 0.55], [1, 0.98, 0.9], beamPower * 0.55);
      else if (beamKind === 'singularity') beam.set(tip, beamTo, 0, 0.012, 0.28, [0.3, 0.12, 1], [1, 0.8, 1], beamPower * 1.1);
      else if (beamKind === 'frost') beam.set(tip, beamTo, 0, 0.02, 0.5, [0.16, 0.5, 1], [0.75, 0.95, 1], beamPower * 1.3);
      else beam.set(tip, beamTo, (7 * (span / 15) ** 2) / 8, 0.02, 0.36, [0.25, 0.85, 0.15], [1, 0.9, 0.4], beamPower * 1.1);
      kick = Math.max(0, kick - dt * 5);
    },
  };
  select(bar[0]);
  return api;
}
