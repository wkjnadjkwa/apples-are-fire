// The spells a duel's loadout may take beyond the kit as it was made (duel-loadout.js): the Gaze (gaze.js), Blendi's
// great shield (great-shield.js) and Earth's dragons (earth.js, earth-dragon.js), each as it is seen in the sandbox and
// fought by the duel's rules. As with the rest of the kit (duel-kit.js), whoever a spell reaches says what it did.
//
//   the Gaze          held: eyes open over where the look falls (no nearer than `near`, no further than `reach`), and
//                     whoever stands under them is struck as they open and at each beat, and goes slower under the
//                     weight; let go, or held its longest, they shut. (In the duel before the Chains took its key.)
//   the Great Shield  held: seven caps of gold glass stand before you, the nearest first. What comes at you from before
//                     you strikes the farthest cap that stands, and each cap takes `holds` before it gives. Let go with
//                     caps standing and something taken, they are thrown at him: `returns` of what they took, if he is
//                     before you and near enough. You go slowly behind it and cast nothing else.
//   Earth             held: the look writes circles on the ground (`most` at the most); let go, or the last written,
//                     and out of each a dragon breaks and goes after him. A dragon goes after where he was a moment
//                     ago, not where he is: one seen coming can be run or dashed from. Each that bites takes `bite`.
//   the Singularity   held: a hole opens in the sky over where the look falls, and whoever is within `field` of the
//                     ground under it is pulled toward it, harder the nearer (never as fast as a walk: he can walk
//                     out, and a dash takes him out at once). Let go, or held its longest, it shuts and bursts: what
//                     it takes is `most` at its middle and less out to `blast`, more for being held longer. A stone
//                     between keeps it off, as a ward does.
//   Blue              the ultimate: held, a blue star leaves the staff and is led by the look (no nearer than the
//                     sandbox has it); whoever it passes through is ground in it (`rub` a second); let go, or led its
//                     longest, it is crushed and bursts (`most` at its middle, less out to `blast`). Then a long wait.
//                     It breaks no ground and moves no stone: the arena is the same on every screen.
import * as THREE from 'three';
import { createGaze } from './gaze.js';
import { createGreatShield } from './great-shield.js';
import { createEarth } from './earth.js';
import { createHole } from './hole.js';
import { createLodestar } from './lodestar.js';
import { createMerefield } from './merefield.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = THREE.MathUtils.clamp;
const R = Math.random, rnd = (a = 1) => (R() - 0.5) * 2 * a, between = (a, b) => a + (b - a) * R();
const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => [r2(v.x), r2(v.y), r2(v.z)];

/** Their rules, as the kit's are (duel-kit.js KIT_RULES): each a wait after it (`every`), and what it takes. */
export const MORE_RULES = {
  // the Gaze: what its opening takes, and each beat; how much slower whoever is under it goes at its full weight;
  // how long it can be held; never nearer its caster than `near`, nor further than `reach`
  // (tuned down from 8, 9, 0.6, 4 s and 10 s: a full hold on one standing still took 26; now about 15, its eyes'
  // weight on him, slowing him for what comes after, being most of what it is for. It beats once a second)
  gaze: { wake: 6, pulse: 3, slows: 0.45, last: 3.2, near: 10, reach: 30, every: 11 },
  // the Great Shield: how many caps, what each takes before it gives; held so long at the most; how wide of where you
  // look it covers (rad either side); of what it took, how much goes back (no more than `most`), and how far, and how
  // wide of where you look he may be; the wait after it, and the least wait if it was let go at once
  shield: { layers: 7, holds: 6, lasts: 4, half: 1.25, returns: 0.75, most: 30, reach: 30, aim: 0.6, every: 14, least: 4 },
  // Earth: how many circles at the most, no further off than `reach`; what a dragon's bite takes, and how near its
  // head must come to a body; how fast where they go after follows him (a rate: the higher, the closer it keeps);
  // how big the dragons are (of the sandbox's); how long the rival writes his
  earth: { most: 4, reach: 40, bite: 9, near: 2.6, follows: 2.2, size: 0.4, writes: [0.5, 0.9], every: 9 },
  // the Singularity: no nearer its caster than `near`, no further than `reach`; how far from the ground under it it
  // pulls, and how fast at its middle (m/s: a walk is faster); held so long at the most; what its burst takes at its
  // middle, and at `blast` (of that, `edge`), and how much of it a hole let go at once has (`least`); the wait after
  singularity: { near: 8, reach: 30, field: 16, pull: 3, lasts: 3.5, most: 34, blast: 11, edge: 0.15, least: 0.4, every: 18 },
  // Blue, the ultimate: led so long at the most; what it grinds out of whoever is in it (a second), and how far past
  // its ball that reaches; its burst at its middle, and at `blast` (of that, `edge`); the long wait after it
  blue: { lasts: 4, rub: 6, touch: 1.6, most: 38, blast: 9, edge: 0.2, every: 45 },
  // Merefield's (merefield.js), each pressed once:
  // Black Verdict: where the look falls, between near and reach; after its 0.8 s it strikes: most at its middle,
  // edge of that at radius; the wait after
  verdict: { near: 5, reach: 30, radius: 4.5, most: 30, edge: 0.35, every: 10 },
  // Doomfall: marked where the look falls; 2.5 s later it lands, wider and harder, but long seen coming
  doomfall: { near: 6, reach: 36, radius: 6.5, most: 42, edge: 0.3, every: 16 },
  // Infinite Void: a domain of radius round its caster for lasts; whoever else is in it is all but stopped (slows
  // of his pace is taken) and worn down (wear a second). The long wait after: it is an ultimate
  void: { radius: 11, lasts: 3.5, slows: 0.85, wear: 4, every: 40 },
};
/** Merefield's three, and what each is called on the shared object merefield.js makes. */
const MERE = ['verdict', 'doomfall', 'void'];
export const MORE = Object.keys(MORE_RULES);

/**
 * `d`: the duel's own (as duel-kit.js has it). `h`: the kit's own ways of judging: { blow(v, by, from, kind),
 * covered(a, b), free(w), send(m), heard(what, o) }.
 */
export function createMore({ air, world, fx, fire, scene, camera, d, h }) {
  const { you, foe, both, game } = d, M = MORE_RULES;
  const tmp = V(), tmp2 = V(), look = V();

  // ---- what each wizard has of them: made when his loadout first holds one, or the other's page first casts one ----
  function make(w, k) {
    const kit = w.kit;
    if (kit[k]) return kit[k];
    if (k === 'gaze') {
      kit.gaze = createGaze({ air, world, fx, fire, ruin: null, scene, heard: (what, o) => { h.heard(what, o); gazeSaid(o, w); } });
      kit.gaze.last = M.gaze.last; kit.gaze.marks = false;
    } else if (k === 'shield') {
      kit.shield = createGreatShield({ scene, camera });
      kit.shield.onLayer = (i) => h.heard('shieldLayer', { i, n: M.shield.layers });
      w.sh = { up: false, t: 0, n: 0, dmg: 0, took: 0 };
    } else if (k === 'earth') {
      const e = kit.earth = createEarth({ scene, world, ruin: null, fx, camera, heard: h.heard, dragons: true, size: M.earth.size, lit: true });
      // (what they go after: where he was a moment ago, eased after him)
      const v = w.against, chase = w.chase = V().copy(v.feet);
      e.rival = { get present() { return !v.dead && game.phase === 'fight'; }, feet: chase, knock() {}, warded() {} };
      // (and where each bites: whoever it bit is judged on his own page)
      e.landed = (p) => bitten(w, p);
      if (w === you) { e.wrote = (p) => h.send({ k: 'ec', x: r2(p.x), z: r2(p.z) }); e.loosed = () => h.send({ k: 'el' }); e.dropped = () => h.send({ k: 'ed' }); }
      // (its dragons are drawn once out of sight, so that the first loosed is not made in the middle of a fight)
      e.warm(V(w.feet.x, world.ground(w.feet.x, w.feet.z), w.feet.z));
      w.earthN = 0;
    } else if (k === 'singularity') {
      // (lower and smaller than the sandbox's, where a duel's eye sees it: over the fight, not out of sight above it)
      const hl = kit.singularity = createHole({ air, world, fx, fire, ruin: null, scene }); hl.high = 8; hl.big = 0.8;
      hl.warm(V(w.feet.x, world.ground(w.feet.x, w.feet.z) + 13, w.feet.z));
      w.sg = { t: 0, was: 'idle', held: 0 };
    } else if (k === 'blue') {
      const b = kit.blue = createLodestar({ air, world, fx, ruin: null, scene, heard: h.heard }); b.near = 9; b.most = 2.6; b.tears = false;
      b.warm(V(w.feet.x, world.ground(w.feet.x, w.feet.z) - 30, w.feet.z));
      w.bl = { t: 0, was: 'idle', rub: 0, tip: V(), eye: V(), dir: V(0, 0, 1) };
    }
    else if (MERE.includes(k)) {
      // (one for each wizard, holding all three, at a duel's size; its strikes are judged here, mereStruck)
      kit.mere ??= Object.assign(createMerefield({ world, fx, fire, ruin: null, scene, heard: h.heard, sizes: { verdict: M.verdict.radius / 0.55, doomfall: M.doomfall.radius / 0.62, void: M.void.radius, voidLive: M.void.lasts } }), {});
      kit.mere.struck = (key, p) => mereStruck(w, key, p);
      kit[k] = kit.mere[k];
      w.vd ??= { wear: 0 };
    }
    if (w.wait[k] === undefined) w.wait[k] = 0;
    return kit[k];
  }

  // ---- the Gaze ----
  function gazeSaid(o, w) {
    if (!o || (o.what !== 'wake' && o.what !== 'pulse')) return;
    const g = w.kit.gaze, v = w.against;
    if (Math.hypot(v.feet.x - o.p.x, v.feet.z - o.p.z) > g.foot) return;
    h.blow(v, o.what === 'wake' ? M.gaze.wake : M.gaze.pulse, w, 'gaze');
  }
  /** Where the Gaze is opened: where it is aimed, no nearer than `near` and no further than `reach`. */
  function spotOf(w, at) {
    const G = M.gaze, p = V(at.x, 0, at.z);
    let dx = p.x - w.feet.x, dz = p.z - w.feet.z;
    const dd = Math.hypot(dx, dz);
    if (dd < 0.01) { dx = Math.sin(w.yaw); dz = Math.cos(w.yaw); } else { dx /= dd; dz /= dd; }
    const far = clamp(dd, G.near, G.reach);
    p.set(w.feet.x + dx * far, 0, w.feet.z + dz * far); p.y = Math.max(world.ground(p.x, p.z), world.water);
    return p;
  }

  // ---- the Great Shield ----
  /** Whether his shield is up and faces what comes from `from` (a wizard, or a place). */
  function faces(v, from) {
    if (!v.sh?.up || v.dead) return false;
    const p = from?.chest ?? from;
    if (!p) return true;
    tmp.subVectors(p, v.chest).setY(0); const l = tmp.length(); if (l < 0.3) return true;
    const ax = v.aim.x, az = v.aim.z, al = Math.hypot(ax, az) || 1;
    return Math.acos(clamp((tmp.x * ax + tmp.z * az) / (l * al), -1, 1)) <= M.shield.half;
  }
  /** A blow on whoever of this page's own it reached, his shield up before it: what of it is left to reach him. */
  function guard(v, by, from) {
    if (!faces(v, from)) return by;
    const S = M.shield, sh = v.sh, k = v.kit.shield, hx = rnd(0.6), hy = rnd(0.3);
    const room = sh.n * S.holds - sh.dmg, kept = Math.min(by, room);
    sh.dmg += kept; sh.took += kept;
    const gone = Math.min(sh.n, Math.floor(sh.dmg / S.holds + 1e-6));
    if (gone > 0) { k.take(gone, hx, hy); sh.n -= gone; sh.dmg -= gone * S.holds; h.heard('shieldBreak', { n: gone }); }
    else k.strain(sh.dmg / S.holds, hx, hy);
    d.sparks(tmp.copy(v.chest).addScaledVector(v.aim, 1.4), [1, 0.85, 0.45], 10 + 8 * gone, 5);
    game.heard.push(`${v.who} shield takes ${Math.round(kept)}${gone ? `, ${gone} give` : ''}`);
    if (v === you && d.net()) h.send({ k: 'sn', n: sh.n, g: gone });
    if (from === you && v === foe) d.hud.word('Shielded', v.chest);
    return by - kept;
  }
  function raise(w) {
    const sh = w.sh;
    Object.assign(sh, { up: true, t: 0, n: M.shield.layers, dmg: 0, took: 0 });
    w.kit.shield.raise(M.shield.layers); w.casting = 'shield'; d.count(w, 'shield', d.THROWN);
    h.heard('shieldUp', {}); game.heard.push(`${w.who} shield up`);
  }
  /** It is let go: with caps standing and something taken, they are thrown at him. */
  function lower(w) {
    const sh = w.sh, S = M.shield, thrown = sh.took > 0 && sh.n > 0;
    sh.up = false; w.kit.shield.lower(thrown); w.casting = null; w.kick = thrown ? 1.5 : 0.6;
    w.wait.shield = sh.t < 0.4 ? S.least : S.every;
    game.heard.push(`${w.who} shield ${thrown ? 'thrown' : 'down'}`);
    const back = thrown ? Math.min(S.most, sh.took * S.returns) : 0;
    if (w.remote) return;
    if (w === you) h.send({ k: 'sx', a: r2(back), f: [r2(w.aim.x), r2(w.aim.z)], p: r3(w.chest) });
    if (back > 0 && !w.against.remote) thrownAt(w.against, back, w.chest, w.aim, w);
  }
  /** Caps thrown from `p` along `f`: whether they find him (near enough, before them, nothing between), and what they take. */
  function thrownAt(v, a, p, f, by) {
    const S = M.shield;
    tmp.subVectors(v.chest, p); const l = tmp.length(), fl = Math.hypot(f.x, f.z) || 1;
    if (v.dead || l > S.reach || (tmp.x * f.x + tmp.z * f.z) / (Math.hypot(tmp.x, tmp.z) * fl || 1) < S.aim || h.covered(p, v.chest)) { game.heard.push(`${by.who} shield misses`); return; }
    h.blow(v, a, by, 'shield');
  }

  // ---- Earth ----
  function bitten(w, p) {
    const v = w.against;
    if (v.dead || v.remote || game.phase !== 'fight') return;
    if (p.distanceTo(v.chest) > M.earth.near && Math.hypot(p.x - v.feet.x, p.z - v.feet.z) > M.earth.near * 0.8) { game.heard.push(`${w.who} dragon misses`); return; }
    game.heard.push(`${w.who} dragon bites`);
    h.blow(v, M.earth.bite, w, 'earth');
  }
  /** Circles written by one who has no look to write with (the rival): about the way to whoever he goes after. */
  function writeFor(w, n) {
    const v = w.against, dx = v.feet.x - w.feet.x, dz = v.feet.z - w.feet.z, l = Math.hypot(dx, dz) || 1, ax = dx / l, az = dz / l;
    const along = Math.min(l * 0.45, 10) + 3.4 * Math.floor(n / 2), side = (n % 2 ? 1 : -1) * (1.8 + 1.6 * Math.floor(n / 2));
    const p = V(w.feet.x + ax * along - az * side, 0, w.feet.z + az * along + ax * side); p.y = world.ground(p.x, p.z);
    w.kit.earth.circleAt(p);
    if (w === you) h.send({ k: 'ec', x: r2(p.x), z: r2(p.z) });
  }
  const written = (w) => Math.round((w.kit.earth?.charge ?? 0) * 8);

  // ---- the Singularity ----
  /** Where it opens: over where the look falls, between `near` and `reach` of its caster. */
  function holeAt(w, at) {
    const S = M.singularity, p = V(at.x, 0, at.z);
    let dx = p.x - w.feet.x, dz = p.z - w.feet.z;
    const dd = Math.hypot(dx, dz);
    if (dd < 0.01) { dx = Math.sin(w.yaw); dz = Math.cos(w.yaw); } else { dx /= dd; dz /= dd; }
    const far = clamp(dd, S.near, S.reach);
    p.set(w.feet.x + dx * far, 0, w.feet.z + dz * far); p.y = world.ground(p.x, p.z);
    return p;
  }
  function holeOpen(w, at, eye) {
    const hl = w.kit.singularity;
    hl.begin(at, eye); w.casting = 'singularity'; w.sg.t = 0; w.sg.held = 0;
    d.count(w, 'singularity', d.THROWN); game.heard.push(`${w.who} singularity`);
  }
  function holeShut(w) {
    w.kit.singularity.release(); w.sg.held = w.sg.t; w.casting = null; w.wait.singularity = M.singularity.every; w.kick = 1.6;
    game.heard.push(`${w.who} singularity shuts`);
  }
  /** It bursts: whoever of this page's own is near the ground under it is struck, less the further out. */
  function holeBurst(w) {
    const S = M.singularity, v = w.against, g = w.kit.singularity.ground;
    game.heard.push(`${w.who} singularity bursts`);
    if (v.dead || v.remote || game.phase !== 'fight') return;
    const dd = Math.hypot(v.feet.x - g.x, v.feet.z - g.z);
    if (dd > S.blast) return;
    if (h.covered(tmp.set(g.x, world.ground(g.x, g.z) + 1.2, g.z), v.chest)) { game.heard.push(`${w.who} singularity covered`); return; }
    const full = S.least + (1 - S.least) * Math.min(1, w.sg.held / S.lasts);
    h.blow(v, S.most * full * THREE.MathUtils.lerp(1, S.edge, dd / S.blast), w, 'singularity');
  }
  /** How far the other's hole pulls him this frame: toward the ground under it, harder the nearer; not while he dashes. */
  function pullOf(v, dt) {
    const S = M.singularity, w = v.against, hl = w?.kit?.singularity;
    if (!hl || v.dead || v.dash > 0 || v.bound || game.phase !== 'fight' || (hl.phase !== 'open' && hl.phase !== 'shut')) return null;
    const g = hl.ground, dx = g.x - v.feet.x, dz = g.z - v.feet.z, dd = Math.hypot(dx, dz);
    if (dd > S.field || dd < 0.3) return null;
    const sp = S.pull * Math.min(1.25, hl.grip) * Math.sqrt(1 - dd / S.field) * dt;
    return [dx / dd * sp, dz / dd * sp];
  }

  // ---- Blue ----
  /** Where it is led from and toward: theirs by the look, the rival's at whoever he goes after. */
  function blueLead(w) {
    const b = w.kit.blue, l = w.bl, v = w.against;
    if (w === you) { l.eye.copy(camera.position); camera.getWorldDirection(l.dir); }
    else if (!w.remote) { l.eye.copy(w.chest); l.dir.subVectors(v.chest, w.chest).normalize(); }
    l.tip.copy(w.tip);
    // (as deep as whoever it goes after stands, on every page alike: the look says which way, he says how far)
    const far = Math.max(9, tmp.subVectors(v.chest, l.eye).length() + 1);
    b.lead(l.tip, l.eye, l.dir, { dist: far }, w.feet);
  }
  function blueBegin(w) {
    w.bl.t = 0; w.bl.rub = 0; w.bl.tip.copy(w.tip); w.kit.blue.begin(w.tip, w.chest); w.casting = 'blue';
    d.count(w, 'blue', d.THROWN); game.heard.push(`${w.who} blue`);
  }
  function blueLet(w) {
    w.kit.blue.release(); w.casting = null; w.wait.blue = M.blue.every; w.kick = 1.8; game.heard.push(`${w.who} blue crushed`);
  }
  /** Whoever of this page's own it passes through is ground in it; when it bursts, struck by it. */
  function blueTouch(w, dt) {
    const B = M.blue, b = w.kit.blue, v = w.against;
    if (v.dead || v.remote || game.phase !== 'fight' || b.phase !== 'out') return;
    if (b.centre.distanceTo(v.chest) > b.radius + B.touch) return;
    w.bl.rub += dt;
    if (w.bl.rub >= 0.25) { w.bl.rub -= 0.25; h.blow(v, B.rub * 0.25, w, 'blue'); }
  }
  function blueBurst(w) {
    const B = M.blue, b = w.kit.blue, v = w.against, c = b.centre;
    game.heard.push(`${w.who} blue bursts`);
    if (v.dead || v.remote || game.phase !== 'fight') return;
    const dd = c.distanceTo(v.chest);
    if (dd > B.blast + b.radius * 0.5) return;
    if (h.covered(c, v.chest)) { game.heard.push(`${w.who} blue covered`); return; }
    h.blow(v, B.most * THREE.MathUtils.lerp(1, B.edge, clamp(dd / B.blast, 0, 1)), w, 'blue');
  }

  // ---- Merefield's ----
  /** Where Black Verdict or Doomfall is put: where it is aimed, between its near and reach. */
  function mereAt(w, at, k) {
    const S = M[k], p = V(at.x, 0, at.z);
    let dx = p.x - w.feet.x, dz = p.z - w.feet.z;
    const dd = Math.hypot(dx, dz);
    if (dd < 0.01) { dx = Math.sin(w.yaw); dz = Math.cos(w.yaw); } else { dx /= dd; dz /= dd; }
    const far = clamp(dd, S.near, S.reach);
    p.set(w.feet.x + dx * far, 0, w.feet.z + dz * far); p.y = world.ground(p.x, p.z);
    return p;
  }
  function mereCast(w, k, at) {
    const s = make(w, k);
    if (k === 'void') s.begin(w.feet); else s.begin(at);
    w.wait[k] = M[k].every; w.kick = 1.2;
    d.count(w, k, d.THROWN); game.heard.push(`${w.who} ${k}`);
  }
  /** It strikes: whoever of this page's own is near enough is struck, less the further from its middle. */
  function mereStruck(w, k, p) {
    const S = M[k], v = w.against;
    if (v.dead || v.remote || game.phase !== 'fight') return;
    const dd = Math.hypot(v.feet.x - p.x, v.feet.z - p.z);
    if (dd > S.radius) { game.heard.push(`${w.who} ${k} misses`); return; }
    h.blow(v, S.most * THREE.MathUtils.lerp(1, S.edge, dd / S.radius), w, k);
  }
  /** Whether he is in the other's Infinite Void, while it holds. */
  function inVoid(v) {
    const s = v.against?.kit?.void;
    if (!s || s.strength < 0.5 || v.dead) return false;
    return Math.hypot(v.feet.x - s.centre.x, v.feet.z - s.centre.z) < M.void.radius;
  }

  /** What a wizard of this page's own does with them, by what is asked of him (`wants.gaze` and the rest, held). */
  function decide(w, dt, fight, has) {
    const want = w.wants, mine = w === you;
    // the Gaze
    const g = w.kit.gaze;
    if (g && w.casting === 'gaze') {
      let done = !fight || !want.gaze || w.dash > 0;
      if (!done) { if (mine) { camera.getWorldDirection(look); g.aim(look); } done = g.hold(dt); }
      if (done) { g.release(); w.casting = null; w.wait.gaze = M.gaze.every; w.kick = 1.4; if (mine) h.send({ k: 'gx' }); }
    } else if (g && has('gaze') && fight && want.gaze && !w.casting && w.wait.gaze <= 0 && !g.busy && h.free(w) && w.dash <= 0) {
      const at = spotOf(w, want.on), eye = mine ? camera.position : w.chest, dir = mine ? camera.getWorldDirection(look) : look.subVectors(at, w.chest).normalize();
      g.clear(); g.begin(at, eye, dir); w.casting = 'gaze'; game.heard.push(`${w.who} gaze`);
      d.count(w, 'gaze', d.THROWN);
      if (mine) h.send({ k: 'gb', c: r3(at), e: r3(eye), d: r3(dir) });
    }
    // the Great Shield
    if (w.kit.shield) {
      if (w.sh.up) { w.sh.t += dt; if (!fight || !want.shield || w.sh.t > M.shield.lasts || w.dash > 0 || w.bound) lower(w); }
      else if (has('shield') && fight && want.shield && !w.casting && w.wait.shield <= 0 && h.free(w) && w.dash <= 0) { raise(w); if (mine) h.send({ k: 'sb' }); }
    }
    // the Singularity: held open, then let go
    const hl = w.kit.singularity;
    if (hl && w.casting === 'singularity') {
      w.sg.t += dt;
      if (!fight || !want.singularity || w.sg.t >= M.singularity.lasts || w.dash > 0 || w.bound) { holeShut(w); if (mine) h.send({ k: 'qx', t: r2(w.sg.held) }); }
    } else if (hl && has('singularity') && fight && want.singularity && !w.casting && w.wait.singularity <= 0 && !hl.busy && h.free(w) && w.dash <= 0) {
      const at = holeAt(w, want.on), eye = mine ? camera.position : w.chest;
      holeOpen(w, at, eye);
      if (mine) h.send({ k: 'qb', c: r3(at), e: r3(eye) });
    }
    // Blue: led while held, then crushed
    const bl = w.kit.blue;
    if (bl && w.casting === 'blue') {
      w.bl.t += dt; blueLead(w);
      if (!fight || !want.blue || w.bl.t >= M.blue.lasts || w.bound) { blueLet(w); if (mine) h.send({ k: 'bx' }); }
    } else if (bl && has('blue') && fight && want.blue && !w.casting && w.wait.blue <= 0 && !bl.busy && h.free(w) && w.dash <= 0) {
      blueBegin(w); blueLead(w);
      if (mine) h.send({ k: 'bb' });
    }
    // Merefield's three
    mereDecide(w, fight, has);
    // Earth: theirs written by the look; the rival's by his plan
    const e = w.kit.earth;
    if (e) {
      if (mine) {
        const down = fight && want.earth && (w.casting === 'earth' || (has('earth') && !w.casting && w.wait.earth <= 0 && h.free(w) && w.dash <= 0));
        if (down || e.drawing) {
          e.hold(down && written(w) < M.earth.most, camera.position, camera.getWorldDirection(look));
          if (e.drawing) { w.casting = 'earth'; w.earthN = written(w); }
        }
        if (w.casting === 'earth' && !e.drawing) earthLoosed(w, w.earthN);
      } else if (w.earthPlan) {
        const p = w.earthPlan;
        if (!fight || w.dead) { w.earthPlan = null; e.drop(); if (w.casting === 'earth') w.casting = null; }
        else {
          p.t += dt;
          while (p.n < M.earth.most && p.t >= (p.n + 1) * p.until / M.earth.most) writeFor(w, p.n++);
          if (p.t >= p.until) { e.loose(); w.earthPlan = null; earthLoosed(w, p.n); }
        }
      }
    }
  }
  /** Merefield's: each one press, when the hands are free and its wait is out. */
  function mereDecide(w, fight, has) {
    const want = w.wants, mine = w === you;
    for (const k of MERE) {
      if (!has(k) || !fight || !want[k] || w.casting || (w.wait[k] ?? 0) > 0 || !h.free(w) || w.dash > 0) continue;
      if (w.kit[k]?.busy) continue;
      const at = k === 'void' ? null : mereAt(w, want.on, k);
      mereCast(w, k, at);
      if (mine) h.send({ k: 'mf', s: k, c: at ? r3(at) : r3(w.feet) });
      want[k] = false;
      break;
    }
  }
  function earthLoosed(w, n = 1) {
    // (let go with nothing written: nothing comes of it, and it is soon to be had again)
    if (!n) { w.casting = null; w.wait.earth = 0.6; return; }
    w.casting = null; w.wait.earth = M.earth.every; w.kick = 1.5; d.count(w, 'earth', d.THROWN); game.heard.push(`${w.who} earth loosed`);
  }

  /** The rival, where his loadout holds them: now and then one, when his hands are free. */
  function think(w, o, mind, dt, dd, handsFree, has) {
    const want = w.wants;
    for (const k of MORE) mind[k] = (mind[k] ?? 4 + 4 * R()) - dt;
    want.gaze = false; want.shield = false; want.earth = false; want.singularity = false; want.blue = false;
    if (w.casting === 'singularity') { mind.sgT += dt; want.singularity = mind.sgT < mind.sgFor; want.on.set(o.feet.x, 0, o.feet.z); return; }
    if (w.casting === 'blue') { mind.blT += dt; want.blue = mind.blT < mind.blFor && !(w.kit.blue.centre.distanceTo(o.chest) < w.kit.blue.radius + 1.2 && mind.blT > 1); return; }
    if (w.casting === 'gaze') { mind.gazeT += dt; want.gaze = mind.gazeT < mind.gazeFor; want.on.set(o.feet.x, 0, o.feet.z); return; }
    // (his shield: up against what he sees coming, for as long as it comes)
    if (w.casting === 'shield') { mind.shieldT += dt; want.shield = mind.shieldT < mind.shieldFor; return; }
    if (w.casting === 'earth') return;
    if (!handsFree) return;
    const yk = o.kit, coming = yk.con.phase === 'fire' || yk.cleave.phase === 'draw' || yk.smite.phase === 'charge' || o.casting === 'gaze' || o.casting === 'earth';
    // (against what he sees coming; and now and then, near you, to have something to throw back)
    if (has('shield') && w.wait.shield <= 0 && mind.shield <= 0 && ((coming && R() < d.skill() * 4 * dt + 0.02) || (dd < 22 && R() < 0.25 * dt))) { want.shield = true; mind.shieldT = 0; mind.shieldFor = between(0.8, 2.2); mind.shield = (8 + 6 * R()) * d.slack(); return; }
    if (has('gaze') && mind.gaze <= 0 && w.wait.gaze <= 0 && dd > 9 && dd < 26) { want.gaze = true; want.on.set(o.feet.x, 0, o.feet.z); mind.gazeT = 0; mind.gazeFor = between(2, 4); mind.gaze = (13 + 6 * R()) * d.slack(); return; }
    if (has('singularity') && mind.singularity <= 0 && w.wait.singularity <= 0 && dd > 9 && dd < 26) { want.singularity = true; want.on.set(o.feet.x + o.vel.x * 0.6, 0, o.feet.z + o.vel.z * 0.6); mind.sgT = 0; mind.sgFor = between(1.6, 3.4); mind.singularity = (10 + 6 * R()) * d.slack(); return; }
    if (has('blue') && mind.blue <= 0 && w.wait.blue <= 0 && dd > 6 && dd < 36) { want.blue = true; mind.blT = 0; mind.blFor = between(2.2, 3.8); mind.blue = (12 + 8 * R()) * d.slack(); return; }
    for (const k of MERE) want[k] = false;
    if (has('void') && mind.void <= 0 && w.wait.void <= 0 && dd < M.void.radius * 0.8) { make(w, 'void'); want.void = true; mind.void = (25 + 10 * R()) * d.slack(); return; }
    if (has('verdict') && mind.verdict <= 0 && w.wait.verdict <= 0 && dd > M.verdict.near && dd < M.verdict.reach) { make(w, 'verdict'); want.verdict = true; want.on.set(o.feet.x + o.vel.x * 0.8 * d.skill(), 0, o.feet.z + o.vel.z * 0.8 * d.skill()); mind.verdict = (9 + 5 * R()) * d.slack(); return; }
    if (has('doomfall') && mind.doomfall <= 0 && w.wait.doomfall <= 0 && dd > M.doomfall.near && dd < M.doomfall.reach) { make(w, 'doomfall'); want.doomfall = true; want.on.set(o.feet.x + o.vel.x * 1.5 * d.skill(), 0, o.feet.z + o.vel.z * 1.5 * d.skill()); mind.doomfall = (14 + 6 * R()) * d.slack(); return; }
    if (has('earth') && mind.earth <= 0 && w.wait.earth <= 0 && dd < M.earth.reach && w.kit.earth) {
      w.earthPlan = { t: 0, n: 0, until: between(M.earth.writes[0], M.earth.writes[1]) }; w.casting = 'earth'; mind.earth = (11 + 6 * R()) * d.slack(); game.heard.push(`${w.who} writes earth`);
    }
  }

  // ---- the other player's, as their page says ----
  function told(m) {
    const w = foe;
    if (m.k === 'gb') { const g = make(w, 'gaze'); g.clear(); g.begin(V(...m.c), V(...m.e), V(...m.d)); w.casting = 'gaze'; d.count(w, 'gaze', d.THROWN); }
    else if (m.k === 'gx') { w.kit.gaze?.release(); if (w.casting === 'gaze') w.casting = null; w.kick = 1.4; }
    else if (m.k === 'sb') { make(w, 'shield'); raise(w); }
    else if (m.k === 'sn') { if (w.sh && m.g > 0) w.kit.shield.take(m.g, rnd(0.6), rnd(0.3)); if (w.sh) w.sh.n = m.n; }
    else if (m.k === 'sx') { if (w.kit.shield && w.sh.up) lower(w); if (m.a > 0) thrownAt(you, m.a, V(...m.p), { x: m.f[0], z: m.f[1] }, w); }
    else if (m.k === 'ec') { const e = make(w, 'earth'); e.circleAt(V(m.x, world.ground(m.x, m.z), m.z)); w.casting = 'earth'; }
    else if (m.k === 'el') { const e = make(w, 'earth'); e.loose(); earthLoosed(w); }
    else if (m.k === 'ed') { w.kit.earth?.drop(); if (w.casting === 'earth') w.casting = null; }
    else if (m.k === 'qb') { make(w, 'singularity'); holeOpen(w, V(...m.c), V(...m.e)); }
    else if (m.k === 'qx') { if (w.kit.singularity && w.casting === 'singularity') { w.sg.t = m.t ?? w.sg.t; holeShut(w); } }
    else if (m.k === 'bb') { make(w, 'blue'); blueBegin(w); }
    else if (m.k === 'bx') { if (w.kit.blue && w.casting === 'blue') blueLet(w); }
    else if (m.k === 'mf' && MERE.includes(m.s)) { const s = make(w, m.s); if (!s.busy) mereCast(w, m.s, V(...m.c)); }
    else return false;
    return true;
  }

  return {
    make, told, decide, think, guard, faces,
    /** How much of his pace someone has under the other's Gaze (1: all of it). */
    slowOf(v) {
      if (inVoid(v)) return 1 - M.void.slows;
      const g = v.against.kit.gaze;
      if (!g || g.phase !== 'open' || g.foot <= 1 || v.dead || Math.hypot(v.feet.x - g.ground.x, v.feet.z - g.ground.z) > g.foot) return 1;
      return 1 - M.gaze.slows * Math.min(1, g.strength * 1.15);
    },
    /** What this page's own wizard says of them with how he is: which way his Gaze looks. */
    said(o) { if (you.casting === 'gaze') { camera.getWorldDirection(look); o.gd = r3(look); } if (you.casting === 'blue') { o.be = r3(you.bl.eye); o.bd = r3(you.bl.dir); } },
    /** How the other player is, as they last said it: their Gaze turned and held. */
    heard(m, dt) {
      const g = foe.kit.gaze; if (g && foe.casting === 'gaze' && g.phase === 'open') { if (m?.gd) g.aim(tmp.set(...m.gd)); g.hold(dt); }
      if (foe.casting === 'blue' && foe.bl) { if (m?.be) foe.bl.eye.set(...m.be); if (m?.bd) foe.bl.dir.set(...m.bd); blueLead(foe); }
    },
    pullOf,
    /** Struck while casting one: it is lost (the Gaze shut, the circles gone, the shield let fall). */
    drop(w) {
      if (w.casting === 'gaze') w.kit.gaze?.release();
      else if (w.casting === 'earth') { w.kit.earth?.drop(); w.earthPlan = null; }
      else if (w.casting === 'shield' && w.sh?.up) { w.sh.took = 0; lower(w); }
      // (a hole or a star let go of before its time is let go: it still bursts, as it would)
      else if (w.casting === 'singularity') { holeShut(w); if (w === you) h.send({ k: 'qx', t: r2(w.sg.held) }); }
      else if (w.casting === 'blue') { blueLet(w); if (w === you) h.send({ k: 'bx' }); }
    },
    /** How he is posed for them (duel.js `drive`): his arms out to the Gaze and his eyes on it; his eyes on the
     *  ground he writes Earth's circles on, the staff held out over it. */
    pose(w) {
      const g = w.kit.gaze, e = w.kit.earth;
      if (g?.phase === 'open') return { reach: true, focus: tmp2.copy(g.centre).setY(g.centre.y + 1.2) };
      if (w.casting === 'earth' && e) return { reach: true, focus: w === you ? tmp2.copy(w.wants.on) : tmp2.copy(w.against.feet) };
      // (the Singularity held open: the staff up at the hole; Blue led: at the star)
      const sg = w.kit.singularity, bl = w.kit.blue;
      if (w.casting === 'singularity' && sg && (sg.phase === 'open' || sg.phase === 'shut')) return { reach: true, focus: tmp2.copy(sg.centre) };
      if (w.casting === 'blue' && bl) return { reach: true, focus: tmp2.copy(bl.centre) };
      return null;
    },
    /** Whether the Gaze carries him up (it does, held open). */
    lifts: (w) => Boolean(w.kit.gaze?.lifts),
    clear() {
      for (const w of both) {
        const k = w.kit; k.gaze?.clear(); k.earth?.clear(); w.earthPlan = null; k.blue?.clear(); k.mere?.clear(); if (w.vd) w.vd.wear = 0;
        if (k.singularity?.busy) { k.singularity.release(); k.singularity.recall({ ...k.singularity.memory(), phase: 'idle' }); }
        if (w.sg) Object.assign(w.sg, { t: 0, was: 'idle', held: 0 }); if (w.bl) { w.bl.t = 0; w.bl.was = 'idle'; }
        if (k.shield) { if (w.sh.up) k.shield.lower(false); Object.assign(w.sh, { up: false, t: 0, n: 0, dmg: 0, took: 0 }); }
        for (const key of MORE) if (w.wait[key] !== undefined) w.wait[key] = 0;
        if (w.chase) w.chase.copy(w.against.feet);
      }
    },
    update(dt) {
      for (const w of both) {
        const k = w.kit;
        if (k.gaze) { if (k.gaze.busy) k.gaze.who(w.feet); k.gaze.update(dt, dt, camera, true); }
        if (k.shield) k.shield.update(dt, w.feet, w.tip, world.ground(w.feet.x, w.feet.z), w.aim);
        if (k.earth) { const v = w.against; w.chase.lerp(v.feet, 1 - Math.exp(-dt * M.earth.follows)); k.earth.update(dt, dt); }
        if (k.singularity) { k.singularity.update(dt, dt, camera.position); const ph = k.singularity.phase; if (ph === 'burst' && w.sg.was !== 'burst') holeBurst(w); w.sg.was = ph; }
        if (k.mere) {
          k.mere.update(dt, dt, camera);
          // (whoever of this page's own is in the other's Void is worn down, a little at a time)
          const v = w.against;
          if (!v.remote && game.phase === 'fight' && inVoid(v)) { w.vd.wear += dt; if (w.vd.wear >= 0.25) { w.vd.wear -= 0.25; h.blow(v, M.void.wear * 0.25, w, 'void'); } }
        }
        if (k.blue) { k.blue.update(dt, dt, camera); const ph = k.blue.phase; blueTouch(w, dt); if (w.bl.was === 'crush' && ph !== 'crush') blueBurst(w); w.bl.was = ph; }
      }
    },
    get shake() { let s = 0; for (const w of both) { const k = w.kit, f = w === you ? 1 : 0.5; s += ((k.gaze?.shake ?? 0) + (k.earth?.shake ?? 0) * 0.6 + (k.singularity?.shake ?? 0) * 0.5 + (k.blue?.shake ?? 0) * 0.5 + (k.mere?.kick ?? 0) * 0.35) * f; } return s; },
    get fov() { return (you.kit.gaze?.fov ?? 0) + (you.kit.singularity?.fov ?? 0) * 0.5; },
  };
}
