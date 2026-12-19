// The duel: two wizards, one meadow, first to fall loses the round.
//
// Both fight by the same rules with the same five things, and each has its answer:
//   fire         thrown at once, or held first to make it bigger: it flies in an arc to where it was aimed and bursts
//                there, so it need only land near; then there is a wait before the next; a ward stops it;
//   a ward       held up for a moment: it stops fire, and one raised just as fire strikes sends it back; but whoever
//                holds it can hardly move, so an explosion catches them;
//   an explosion gathered over a second and more on a circle everyone can see, then it goes off; being struck while
//                gathering it breaks it, so fire beats it; and so does not being there;
//   frost        poured where it is aimed for a breath: whoever stands in it is slowed, and goes on being slow a
//                while after, which is what lets fire and an explosion land; a ward keeps it off;
//   a dash       a bound on a gust, out of fire's way or out of a circle: it can be made in the air, and with a jump
//                asked for as well it goes upward.
// And they move as wizards might: a jump goes as high as it is held, and there is a second to be had in the air.
// Height takes him out of what lies on the ground (frost, and all but the middle of an
// explosion), at the price of being easy to see coming down.
// One wizard is told what to do by the keys. The other is told by `mind` below, or is another player's, far away
// (`online`): then each page runs its own wizard and says what he does, and shows the other's as it is told. What is
// thrown is flown on both pages, and whoever it reaches is the one who says what it did to them: so what you see
// coming at you is what you can get out of the way of. Rounds begin and end by the room's clock, the same for both.
import * as THREE from 'three';
import { SIGIL } from './sigil.js';
import { createDuelHud, SPELLS as SOCKETS, CLASSIC_SPELLS } from './duel-hud.js';
import { createStrokes } from './stroke.js';
import { createWalls } from './wall.js';
import { createDuelKit, KIT_RULES } from './duel-kit.js';
import { createDashMeter } from './dash-meter.js';
import { markFigure } from './rival-mark.js';
import { ARENA } from './structures.js';
import { SLOTS, MADE, POOL, POOLED, DRAWN, kept, sound as soundLoadout, said as sayLoadout, heard as hearLoadout, keysKept, soundKeys, keyCap } from './duel-loadout.js';
import { CLASSIC } from './mode.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/** The spells a match is counted by, in the order the room's scorekeeper has them (server/room.js). */
// (the room keeps the first nine, server/room.js: what is after them is counted on the page alone)
// (the Great Shield and Earth, which a loadout may hold, after the Chains: counted on the page alone until the room
// counts them and the game keeps them: stats.json would need chains-, shield- and earth- thrown, hits and damage)
/** Classic's kinds of blow (duel.js's own), which the kit's guard does not see on their way. */
const CLASSIC_KINDS = new Set(['fire', 'spark', 'blast', 'frost']);
export const SPELLS = ['fire', 'spark', 'blast', 'frost', 'spear', 'gaze', 'cleave', 'constellation', 'vermilion', 'chains', 'shield', 'earth', 'singularity', 'blue', 'verdict', 'doomfall', 'void'];
const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp, ramp = THREE.MathUtils.smoothstep;
const R = Math.random, rnd = (a = 1) => (R() - 0.5) * 2 * a;

export const RULES = {
  // (the Arena's wizards have 150; Classic's 100, as the duel had before the Arena)
  health: ARENA ? 150 : 100, rounds: 2,
  body: { r: 0.42, low: 0.25, high: 1.6 },
  // fire: held `free` seconds for nothing, then `full` more to be as big as it gets; small to big, how fast it flies,
  // how wide it bursts and what it takes at the middle of that (at the edge, `edge` of it; of whoever threw it, `self`)
  // (`fade`, where there is one: fire held at its biggest for `peak` seconds sinks back, over so long, to a small one)
  fire: { free: 0.25, full: 1.1, speed: [36, 24], wide: [1.6, 3.8], damage: [16, 36], edge: 0.4, self: 0.5, every: 0.8, broken: 0.4, r: 0.2, fall: 3.2, lasts: 4, peak: 0, fade: 0 },
  // lightning, where there is any: the left button pressed and let go at once. It is there the instant it is cast, as
  // far as it reaches, and takes little: but whoever it strikes loses the fire they hold and the explosion they gather
  spark: { on: false, damage: 8, every: 1.1, reach: 45, r: 0.1 },
  // (`tall`: an explosion is a dome, not as high as it is wide by so much: from far enough above it, it is escaped)
  // (`free`: whoever gathers one may hold fire and throw it meanwhile)
  blast: { gather: 1.25, radius: 4.6, damage: 46, edge: 18, self: 0.5, every: 6, broken: 2.5, dropped: 1, reach: 30, slow: 0.45, throw: 9, tall: 1.4, free: false },
  // a dash: how far along the ground, how far when it goes up, how many there are to spend (one) and how long it takes
  // to come back, and how much of its speed is kept as it ends
  // (three of them, each back in `every` after the last was spent: the stamina under your life)
  dash: { far: 7.5, up: 5.4, takes: 0.5, every: 1.2, charges: 3, hop: 0.32, carry: 6 },
  // moving: how hard a jump is and the one in the air, how he is pulled down rising and falling, and how early a jump
  // may be asked for before landing
  move: { jump: 6.4, airJump: 6.0, airJumps: 1, gravity: 17, fall: 24, early: 0.12 },
  // frost: how far it reaches and how wide it lands, how long a breath of it lasts and the wait after a whole one,
  // what it takes a second, how slow it makes whoever is in it and for how long after, how fast its landing can be swept
  frost: { reach: 13, wide: 2.6, lasts: 2.2, every: 5, damage: 9, slow: 0.5, chill: 1.5, sweep: 9, pouring: 0.7, high: 1.2 },
  ward: { lasts: 0.75, sharp: 0.22, every: 1.3, slow: 0.35 },
  // a wall of stone: raised no nearer than `near` and no further than `reach`; so wide, tall and thick; standing (and
  // stopping things) `rise` seconds after it is asked for, for `lasts`; the wait after one; what it takes before it is
  // knocked down (fire takes from it what it would from a wizard, lightning `spark`; an explosion knocks it down)
  wall: { reach: 5, near: 2.4, wide: 4.4, tall: 2.35, thick: 0.8, rise: 0.16, lasts: 7, every: 10, hp: 60, spark: 8 },
  // (`shown`: its edge is drawn)
  arena: { r: 26, shown: false },
  // (`breaks`: whether a blow on someone casting one of the four from the meadow loses it; off, every cast goes through)
  breaks: false,
};
// Rules being tried against one another: each is the rules above with a thing or two changed. Whoever makes a room
// picks one, and both players have it (net.js); the page shows which.
export const SETS = {
  now: { name: 'As now' },
  // (what is played for now: the small ring, and lightning in it)
  // (the ring is as wide as the old stones of the arena, all of them inside it, where the map is the arena's)
  duel: { name: 'Ring + lightning', arena: { r: ARENA ? 33 : 15, shown: true }, spark: { on: true } },
  ring: { name: 'Small ring', arena: { r: 15, shown: true } },
  fade: { name: 'Fading fire', fire: { peak: 0.45, fade: 0.8 } },
  spark: { name: 'Lightning', spark: { on: true } },
  // (an explosion to open with: too wide and too soon to be walked out of from its middle, so it has to be dashed out
  // of; and whoever set it goes on at their own pace, and may have fire grown by the time the other lands)
  blast: { name: 'Big blast', blast: { gather: 1.0, radius: 5.5, slow: 1, free: true } },
};
const GUST = { you: [0.75, 0.95, 1], foe: [1, 0.7, 0.95] }, FIRE = { you: [1, 1, 1], foe: [1.0, 0.5, 0.95] }, GLOW = { you: '#ff8a2c', foe: '#ff5cc8' }, WARD = { you: '#7fd8ff', foe: '#ff9ae0' }, SPARK = { you: [0.62, 0.78, 1], foe: [1, 0.6, 0.95] }, CHARGED = { you: '#9fc6ff', foe: '#ff9aea' };

// (how near two stretches come to each other)
const d1 = V(), d2 = V(), rr = V(), c1 = V(), c2 = V();
function near(p1, q1, p2, q2) {
  d1.subVectors(q1, p1); d2.subVectors(q2, p2); rr.subVectors(p1, p2);
  const a = d1.dot(d1) || 1e-9, e = d2.dot(d2) || 1e-9, f = d2.dot(rr), c = d1.dot(rr), b = d1.dot(d2), den = a * e - b * b;
  let u = den > 1e-9 ? clamp((b * f - c * e) / den, 0, 1) : 0;
  const v = clamp((b * u + f) / e, 0, 1);
  u = clamp((b * v - c) / a, 0, 1);
  return c1.copy(p1).addScaledVector(d1, u).distanceTo(c2.copy(p2).addScaledVector(d2, v));
}

export function createDuel({ world, air, fx, fire = null, scene, camera, walker, staff, me, other, sound, dom, view, skill = 0.5, calm = false, asleep = false, dev = false, set: set0 = 'duel' }) {
  const U = air.uniforms, Rl = structuredClone(RULES);
  const s0 = world.start, fwd = [Math.sin(s0.yaw), Math.cos(s0.yaw)];
  // (on the arena's map: the two begin 26 m apart, as in the arena, and the ring is about its middle, so that all of
  // its stones are in it. The small ring at the south end of it held a corner of them.)
  const [near0, far0, mid0] = ARENA ? [2, 28, 24] : [2, 20, 11];
  const spots = [{ x: s0.x + fwd[0] * near0, z: s0.z + fwd[1] * near0, yaw: s0.yaw }, { x: s0.x + fwd[0] * far0, z: s0.z + fwd[1] * far0, yaw: s0.yaw + Math.PI }];
  const middle = { x: s0.x + fwd[0] * mid0, z: s0.z + fwd[1] * mid0 };

  const wizardOf = (who, figure) => ({
    who, figure, hp: Rl.health, feet: V(), vel: V(), yaw: 0, grounded: true, lift: 0, rise: 0,
    aim: V(0, 0, 1), tip: V(), chest: V(), gazeAt: V(),
    wait: { bolt: 0, blast: 0, dash: 0, ward: 0, frost: 0, wall: 0 },
    gather: -1, circle: V(), ward: -1, dash: 0, dashWay: [0, 0], dashUp: 0, dashFar: 7.5, dashes: 1, vy: 0, kick: 0, struck: 0, sparked: 0, dead: false, hold: -1, frost: -1, cold: V(), chilled: 0, since: 9, sealed: 0, warded: false, remote: false,
    wants: { bolt: false, ward: false, blast: false, frost: false, wall: false, dash: false, up: false, cleave: false, con: false, spear: false, chains: false, ver: false, gaze: false, shield: false, earth: false, singularity: false, blue: false, at: V(), on: V(), way: [0, 0] },
    // (which spells he took into the duel, one to a slot: duel-loadout.js)
    loadout: [...MADE],
  });
  const r2 = (v) => Math.round(v * 100) / 100;
  const you = wizardOf('you', me), foe = wizardOf('foe', other), both = [you, foe];
  you.against = foe; foe.against = you;
  // (yours: as this device keeps it. His: the made kit, until the other player's page says theirs)
  you.loadout = kept();
  const has = (w, k) => w.loadout.includes(k);
  // (the game's own rival's: the made kit, unless a tool gives him another)
  let rivalLoadout = [...MADE];
  // (the rival, shown when he would be lost, in the way Settings has: rival-mark.js)
  const foeMark = markFigure(other, scene, (x, z) => world.ground(x, z), [me.figure]);
  const bolts = [];
  const game = { phase: 'ready', t: 0, paused: '', round: 1, won: { you: 0, foe: 0 }, said: '', shake: 0, white: 0, hurt: 0, hitMark: 0, heard: [], rival: null, set: 'now', rules: SETS.now.name };
  // (the other player, when there is one: how to tell them things, the room's clock, and what they last said of themselves)
  let net = null, clock = 0, resumeAt = 0, heardMs = 0, quiet = false, stillSaid = 0, boltN = 0, stateN = 0, bitUntil = 0, frostOwed = 0, frostSaid = 0, stateSaid = 0, loSaid = -9;
  // (a match against another player, counted for the room's scorekeeper (server/room.js): what you did to them
  // (`me`) and what they did to you (`took`), as this page saw it; and which match of this room it is. For each
  // spell, in SPELLS' order, three numbers: how many were thrown, how many landed, and what they took. A number is
  // added to as a thing happens and nothing more: all of it is said to the room once a round, never while it is fought.)
  const side0 = () => ({ n: new Array(SPELLS.length * 3).fill(0), reflects: 0 });
  let tally = { me: side0(), took: side0() }, matchN = 0;
  const THROWN = 0, LANDED = 1, TOOK = 2;
  const count = (w, kind, what, by = 1) => { const i = SPELLS.indexOf(kind); if (net && i >= 0) (w === you ? tally.me : tally.took).n[i * 3 + what] += by; };
  // (frost is poured, not thrown: a pour is one thrown, and it has landed once if it took anything)
  const pour = { you: { on: false, hit: false }, foe: { on: false, hit: false } };
  // (`game.rated`: { value, change }, how the match just won or lost moved your rating, once Patch has kept it: shown under who won;
  // `game.ranked`: { rank, by }, where that puts you on the Ranked board, and how many places it moved you, under that)
  // (the announcer: `called`, what the round is as it last looked; `spoken`, what has been said of this match, so that
  // nothing is said of it twice however the round's state comes and goes. A new match is begun with `fresh`)
  let called = '';
  const spoken = new Set(), fresh = () => spoken.clear();
  const newMatch = () => { tally = { me: side0(), took: side0() }; matchN++; game.rated = null; game.ranked = null; game.forfeit = null; };
  /** How the match stands, said to the room as a round ends: both pages say it, and what they agree on is kept. */
  const report = () => net?.report?.({ k: 'R', mode: CLASSIC ? 'classic' : 'arena', id: matchN, n: game.round, done: Math.max(game.won.you, game.won.foe) >= Rl.rounds ? 1 : 0, set: game.set, won: [game.won.you, game.won.foe], alone: foe.dc ? 1 : 0,
    me: tally.me.n.map(Math.round), took: tally.took.n.map(Math.round), rf: [tally.me.reflects, tally.took.reflects] });
  // (what tells you a spell has landed; kept, too, for whoever checks it without ears)
  const tell = (what, hard = 0) => { game.heard.push(`${what}${hard ? ` ${hard.toFixed(2)}` : ''}`); if (game.heard.length > 60) game.heard.shift(); sound?.cue(what, { hard }); };
  let biting = false, bit = false;

  // --- what is seen of it that is not a wizard ---
  const shieldOf = (colour) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uNow: U.uNow, tRunes: { value: world.atlas }, uGlow: { value: new THREE.Color(colour) }, uPower: { value: 0 }, uSides: { value: 6 } },
      vertexShader: /* glsl */ `varying vec2 vC; void main() { vC = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec2 vC; uniform sampler2D tRunes; uniform vec3 uGlow; uniform float uNow; uniform float uPower; uniform float uSides;
        ` + SIGIL + /* glsl */ `
        void main() {
          float r = length(vC), I = sigil(vC, uSides, uNow * 1.4, 1.0, length(fwidth(vC)));
          I += 0.3 * exp(-(r - 0.92) * (r - 0.92) * 60.0) + 0.1 * (1.0 - r);
          gl_FragColor = vec4(uGlow * min(I, 1.7) * uPower * step(r, 1.0), 1.0);
        }`,
    }));
    m.scale.setScalar(1.0); m.visible = false; m.frustumCulled = false; m.renderOrder = 9;
    scene.add(m);
    return m;
  };
  you.shield = shieldOf(WARD.you); foe.shield = shieldOf(WARD.foe);
  // The circle of an explosion being gathered stands up out of the grass as a low wall of light, so that it is seen
  // from anywhere, by both: bright at its foot, fading upward, and brighter as the explosion nears.
  const wallOf = (colour) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 96, 1, true).translate(0, 0.5, 0), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uNow: U.uNow, uGlow: { value: new THREE.Color(colour) }, uPower: { value: 0 } },
      vertexShader: /* glsl */ `varying vec2 vAt; void main() { vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec2 vAt; uniform vec3 uGlow; uniform float uNow; uniform float uPower;
        void main() {
          float up = vAt.y, round = vAt.x * 6.2832;
          float flame = 0.7 + 0.3 * sin(round * 31.0 + uNow * 5.0 + sin(round * 7.0 - uNow * 2.0) * 2.0);
          float I = exp(-up * 3.4) * flame * (1.0 - up) + 1.6 * exp(-up * 40.0);
          gl_FragColor = vec4(uGlow * I * uPower, 1.0);
        }`,
    }));
    m.visible = false; m.frustumCulled = false; m.renderOrder = 9;
    scene.add(m);
    return m;
  };
  you.wall = wallOf('#ff7a1c'); foe.wall = wallOf('#ff4fb8');
  // The edge of the ring, where it is drawn: a low hem of light along the ground, faint from far off and plain to
  // whoever comes near it, since nobody can go past it.
  const edge = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uNow: U.uNow },
    vertexShader: /* glsl */ `varying vec2 vAt; varying float vNear; void main() { vAt = uv; vNear = 1.0 - smoothstep(4.0, 22.0, distance(cameraPosition, position)); gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAt; varying float vNear; uniform float uNow;
      void main() {
        // (a bright line at the height of the grass's tips, and a veil rising from it that thins upward)
        float up = vAt.y, round = vAt.x * 6.2832, over = up - 0.26;
        float weave = 0.6 + 0.4 * sin(round * 120.0 - uNow * 1.4 + sin(round * 31.0 + uNow * 0.7) * 1.6);
        float line = exp(-over * over * 2600.0), veil = over > 0.0 ? exp(-over * 4.2) * (1.0 - up) * 1.35 : 0.55;
        float a = clamp(line * 0.95 + veil * weave * (0.16 + 0.34 * vNear), 0.0, 1.0);
        gl_FragColor = vec4(mix(vec3(0.5, 0.36, 1.0), vec3(0.93, 0.88, 1.0), line * 0.75), a);
      }`,
  }));
  edge.visible = false; edge.frustumCulled = false; edge.renderOrder = 8;
  scene.add(edge);
  function hem() {
    edge.visible = Boolean(Rl.arena.shown);
    if (!edge.visible) return;
    const N = 160, r = Rl.arena.r, pos = [], uv = [], index = [];
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * 6.2832, x = middle.x + Math.cos(a) * r, z = middle.z + Math.sin(a) * r, y = Math.max(world.ground(x, z), world.water) - 0.15;
      pos.push(x, y, z, x, y + 2.8, z); uv.push(i / N, 0, i / N, 1);
      if (i < N) { const k = i * 2; index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    edge.geometry.dispose();
    edge.geometry = new THREE.BufferGeometry();
    edge.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    edge.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    edge.geometry.setIndex(index);
  }
  // Lightning: the strokes of it, and for a moment after each the light it throws where it left and where it struck.
  const strokes = createStrokes(scene, (x, z) => Math.max(world.ground(x, z), world.water)), zaps = [];
  // Walls of stone (wall.js). They stop fire, lightning and frost, from either side; nobody walks through one, and
  // whoever comes down on one stands on it. Whose wall it is, their page says what it has left: a blow on it is seen
  // on both pages, and counted on that one.
  const walls = createWalls({ scene, world, fx, camera, rules: () => Rl.wall, sound, shake: (v) => { game.shake = Math.max(game.shake, v); } });
  { const had = world.blockers; world.blockers = (f) => { had?.(f); walls.push(f); }; world.walk = (x, z) => walls.floor(x, z, walker.feet.y, world.ground(x, z)); }
  let wallN = 0;
  function batter(wl, at, by, side) {
    walls.struck(wl, at, clamp(by / 40, 0.15, 1));
    if (wl.who.remote || wl.state !== 'up') return;
    walls.left(wl, wl.hp - by, side);
    if (net) net.send({ k: 'x', id: wl.id, hp: r2(wl.hp), side });
  }
  /** A wall, raised by him across the way to a place on the ground: at that place, if it is neither too near nor too far. */
  function raiseWall(w, on) {
    if (w === you) used?.('wall');
    const U = Rl.wall; let dx = on.x - w.feet.x, dz = on.z - w.feet.z, d = Math.hypot(dx, dz);
    if (d < 0.01) { dx = Math.sin(w.yaw); dz = Math.cos(w.yaw); d = 1; }
    const far = clamp(d, U.near, U.reach), x = w.feet.x + dx / d * far, z = w.feet.z + dz / d * far, yaw = Math.atan2(dx, dz), id = `${net ? net.side : w.who}w${++wallN}`;
    wallUp(w, id, x, z, yaw);
    if (net && w === you) net.send({ k: 'W', id, x: r2(x), z: r2(z), yaw: Math.round(yaw * 1000) / 1000 });
  }
  function wallUp(w, id, x, z, yaw) { walls.raise({ id, who: w, x, z, yaw }); w.wait.wall = Rl.wall.every; w.kick = 1.5; game.heard.push(`${w.who} wall`); }
  // Circles of runes on the ground: up to six at once, each its own colour. What is being gathered or poured, where
  // your own fire would land, and where fire in the air is going to.
  const rings = [];
  const ring = (x, z, r, power, colour, sides) => { if (rings.length < 6 && power > 0.01) rings.push([x, z, r, power, colour, sides]); };
  const RUNE = { wall: { you: [1.7, 1.15, 0.45], foe: [2.0, 0.55, 1.35] }, blast: { you: [2.2, 0.6, 0.16], foe: [2.2, 0.35, 1.3] }, fire: { you: [1.9, 0.75, 0.2], foe: [1.9, 0.4, 1.2] }, frost: { you: [0.5, 1.4, 2.4], foe: [1.3, 0.8, 2.4] } };
  const lamps = [];
  const light = (x, y, z, r, c, power) => { if (lamps.length < 4) lamps.push([x, y, z, r, c, power]); };

  function sparks(p, colour, n, speed, size = [0.04, 0.012]) { for (let i = 0; i < n; i++) fx.spawn({ kind: 1, x: p.x, y: p.y, z: p.z, vx: rnd(speed), vy: rnd(speed) + speed * 0.3, vz: rnd(speed), life: 0.25 + 0.45 * R(), size, colour, grav: -6, drag: 1.2 }); }
  // (fire landing, as it lands in the meadow: a ball of it taking, embers thrown up, smoke after; bigger for a bigger one)
  function burst(p, big, tint) {
    const r = 1.5 + 2.3 * big;
    for (let i = 0, n = 70 + 150 * big; i < n; i++) {
      const a = R() * 6.283, up = R(), sp = (2 + 7 * R()) * (1 + big);
      fx.spawn({ kind: 0, x: p.x + rnd(0.3), y: p.y + 0.2, z: p.z + rnd(0.3), vx: Math.cos(a) * sp * (1 - up * 0.6), vy: 1 + up * sp * 0.8, vz: Math.sin(a) * sp * (1 - up * 0.6), life: 0.35 + 0.55 * R(), size: [0.5 + 0.6 * big, 1.0 + 1.3 * big], colour: tint, drag: 2.4 });
    }
    for (let i = 0, n = 40 + 90 * big; i < n; i++) { const a = R() * 6.283, sp = 4 + 12 * R(); fx.spawn({ kind: 1, x: p.x, y: p.y + 0.3, z: p.z, vx: Math.cos(a) * sp, vy: 3 + 9 * R(), vz: Math.sin(a) * sp, life: 0.8 + 1.2 * R(), size: [0.045, 0.012], colour: [1, 0.6, 0.15], grav: -9, drag: 0.6 }); }
    // (its smoke is kept small and soon gone: a duel is fought through it)
    const smoke = Math.min(big, 0.8);
    for (let i = 0, n = 5 + 7 * smoke; i < n; i++) fx.spawn({ kind: 2, x: p.x + rnd(r * 0.5), y: p.y + 0.6 + R(), z: p.z + rnd(r * 0.5), vx: rnd(1.2), vy: 2.2 + 1.8 * R(), vz: rnd(1.2), life: 1.6 + 1.2 * R(), size: [0.9 + smoke, 2.6 + 2 * smoke], colour: [0.1, 0.1, 0.13], alpha: 0.38, wind: 1, drag: 0.5 });
    fx.spawn({ kind: 6, x: p.x, y: p.y + 0.8, z: p.z, life: 0.28, size: [2 + 2.5 * big, 5 + 7 * big], colour: [1, 0.86, 0.55], alpha: 0.7 });
    fx.spawn({ kind: 6, x: p.x, y: p.y + 1.2, z: p.z, life: 1.3, size: [3 + 3 * big, 6 + 7 * big], colour: [1, 0.4, 0.08], alpha: 0.16 });
    flash.at.copy(p); flash.power = 1; flash.r = 10 + 10 * big;
  }
  /** Fire lands at a place: it bursts, and takes from whoever is within its burst (less toward its edge; nothing through a ward). */
  function land(b, on = null) {
    const F = Rl.fire, wide = lerp(F.wide[0], F.wide[1], b.big), most = lerp(F.damage[0], F.damage[1], b.big) * (b.back ? 1.5 : 1);
    burst(b.p, b.big, FIRE[b.by.who]);
    world.mark(b.p.x, b.p.z, wide * 0.8, 0, 0.3 + 0.5 * b.big);
    sound?.cue('fireBurst', { p: b.p, big: b.big, water: false, level: 0.6 });
    const far = b.p.distanceTo(camera.position);
    game.shake = Math.max(game.shake, (0.25 + 0.6 * b.big) * (1 - ramp(far, 4, 30)));
    for (const w of both) {
      // (another player's wizard: theirs to say)
      if (w.dead || judgedThere(w)) continue;
      const d = w === on ? 0 : Math.hypot(w.feet.x - b.p.x, w.chest.y - 0.4 - b.p.y, w.feet.z - b.p.z);
      if (d > wide) continue;
      // (behind a wall from it: nothing)
      if (w !== on && walls.cross(b.p, w.chest)) continue;
      if (w.ward >= 0) { sparks(w.chest, [0.7, 0.9, 1], 18, 4); if (b.by === you && w === foe || w === you) tell('blocked'); if (b.by === you && w === foe) hud.word('Warded', w.chest); if (net && w === you && b.by === foe) net.send({ k: 'w' }); continue; }
      hurt(w, most * lerp(1, F.edge, d / wide) * (w === b.by ? F.self : 1), false, b.by);
    }
  }
  const flash = { at: V(), power: 0, r: 10 };

  // (for the game's numbers, events.js: each of this player's spells as it is cast, told by its key (`used`); and what
  // each of their spells has taken from the other wizard over the page's life, as the page that judged it said)
  let used = null;
  const dealt = {};
  // (another player's wizard is theirs to judge, as what reaches them is: but not while their connection is gone (`dc`):
  // then this page judges what reaches them, and tells them all of it when they are back, `sync`)
  const judgedThere = (w) => w.remote && !w.dc;
  const sync = () => net?.send({ k: 'sync', round: game.round, phase: game.phase, won: [game.won.you, game.won.foe], hp: [you.hp, foe.hp], dead: [you.dead ? 1 : 0, foe.dead ? 1 : 0], fightAt: net.fightAt, overAt: net.overAt });
  // --- what a wizard may do, and what becomes of it ---
  function hurt(w, by, quiet = false, from = null, kind = 'fire') {
    // (another player's wizard: theirs to say, and they will)
    if (w.dead || judgedThere(w) || game.phase !== 'fight') return;
    // (Classic's spells in the Arena reach him here and not through the kit: his Great Shield takes them as it does the kit's)
    if (!CLASSIC && CLASSIC_KINDS.has(kind)) { by = kit.guarded(w, by, from); if (by <= 0.001) { if (!quiet) tell('blocked'); return; } }
    harm(w, by, quiet, from, kind, Math.max(0, w.hp - by));
    if (!net || w.remote) return;
    // (said to the other player: a blow at once; cold, which comes every frame, a few times a second)
    if (quiet && !w.dead) { frostOwed += by; return; }
    net.send({ k: 'h', a: by, kind, q: 0, hp: w.hp, mine: from === foe ? 1 : 0, dead: w.dead ? 1 : 0, t: net.now() });
  }
  /** What becomes of a wizard who has taken so much: on the page that judged it, and on the other when it is told. */
  function harm(w, by, quiet, from, kind, hp, when = null) {
    if (w === foe && from === you && w.hp > hp) dealt[kind] = (dealt[kind] ?? 0) + (w.hp - hp);
    w.hp = hp;
    // (counted, where it was the other wizard's doing: cold is damage and not a blow)
    if (from && from !== w) {
      count(from, kind, TOOK, by);
      if (kind !== 'frost') count(from, kind, LANDED);
      else if (!pour[from.who].hit) { pour[from.who].hit = true; count(from, kind, LANDED); }
    }
    // (quiet: it wears him down without staggering him or breaking what he is doing, as cold does)
    if (w.hp <= 0) quiet = false;
    if (!quiet) { w.struck++; if (w === you) game.hurt = 1; else game.hitMark = 1; }
    // (shown: the number of it, the mark round the middle of the view if it was yours, and the life it came off)
    hud.harm({ who: w.who, amount: by, kind, at: w.chest, mine: from === you, quiet, slain: w.hp <= 0 });
    // (heard: your own spell landing on him, by how hard; what lands on you; and the one that ends the round)
    const hard = clamp(by / 40, 0.05, 1);
    if (w.hp <= 0) tell(w === foe ? 'slain' : 'fallen');
    else if (!quiet && w === you) tell('struck', hard);
    else if (!quiet && from === you) tell('hit', hard);
    // (struck while gathering: it is broken)
    if (!quiet && w.gather >= 0) { w.gather = -1; w.wait.blast = Rl.blast.broken; sparks(w.circle, [1, 0.5, 0.2], 30, 4); }
    // (and fire being held is lost)
    if (!quiet && w.hold >= 0) { w.hold = -1; w.wait.bolt = Rl.fire.broken; }
    // (and any of the four from the meadow being cast: but not by Vermilion's little lights, which come too often and
    // too lightly to stop anything, or a stream of them shut every other spell out)
    // (being tried: with `breaks` off, nothing loses it, and a cast begun is always finished)
    if (!quiet && w.casting && Rl.breaks && kind !== 'vermilion') kit.broken(w);
    if (w.hp <= 0) {
      w.dead = true; w.ward = -1; game.won[w.against.who]++;
      // (the round is over from the moment he fell, by the room's clock: the same moment on both pages)
      const at = when ?? net?.now() ?? 0;
      if (net) net.overAt = game.phase === 'over' ? Math.min(net.overAt, at) : at;
      game.phase = 'over'; game.t = 0;
      report();
    }
  }
  /** How big fire held for so long is, 0 to 1. */
  const bigness = (held) => {
    const F = Rl.fire, grown = clamp((held - F.free) / F.full, 0, 1), top = F.free + F.full + F.peak;
    // (where it fades: at its biggest for a moment, then it sinks back to a small fire, and stays one)
    return F.fade ? grown * (1 - ramp(held, top, top + F.fade)) : grown;
  };
  function throwFire(w) {
    if (w === you) used?.('fire');
    const F = Rl.fire, big = bigness(w.hold), speed = lerp(F.speed[0], F.speed[1], big);
    // (thrown a little high, by as much as it will fall on the way: it comes down where it was aimed)
    const v = V().subVectors(w.wants.at, w.tip), far = v.length();
    v.normalize().multiplyScalar(speed); v.y += (far / speed) * F.fall * 0.5;
    const b = { id: `${net ? net.side : 0}:${++boltN}`, p: w.tip.clone(), v, by: w, life: 0, back: false, big, to: w.wants.at.clone(), wide: lerp(F.wide[0], F.wide[1], big) };
    bolts.push(b);
    w.hold = -1; w.wait.bolt = F.every; w.kick = 0.6 + 0.9 * big;
    sparks(w.tip, [1, 0.6, 0.15], 14, 3, [0.03, 0.01]);
    sound?.cue('fireThrow', { charge: big });
    count(w, 'fire', THROWN);
    if (net && w === you) net.send({ k: 'f', id: b.id, p: b.p.toArray(), v: v.toArray(), big, to: b.to.toArray(), t: net.now() });
  }
  /** Lightning: from the staff to what is aimed at, at once. Whoever casts it says whether it struck: what they saw
   *  it strike, it struck. (Their own page says what it did to them, or that their ward stopped it.) */
  const bolt3 = V(), end3 = V();
  function strike(w) {
    if (w === you) used?.('spark');
    const S = Rl.spark, o = w.against;
    w.hold = -1; w.wait.bolt = S.every; w.kick = 0.9;
    bolt3.subVectors(w.wants.at, w.tip).normalize();
    end3.copy(w.tip).addScaledVector(bolt3, Math.min(S.reach, world.aim(w.tip, bolt3, S.reach).dist));
    // (a wall in its way: it goes no further than that)
    const stop = walls.cross(w.tip, end3), wl = stop?.wall, side = stop?.side ?? 1;
    if (stop) end3.copy(stop.point);
    low.set(o.feet.x, o.feet.y + Rl.body.low, o.feet.z); high.set(o.feet.x, o.feet.y + Rl.body.high, o.feet.z);
    const on = !o.dead && game.phase === 'fight' && !game.paused && near(w.tip, end3, low, high) < Rl.body.r + S.r;
    if (on) end3.copy(c1);
    flare(w, w.tip, end3, on);
    if (wl && !on) batter(wl, end3, Rl.wall.spark, side);
    if (w === you) count(w, 'spark', THROWN);
    if (net && w === you) net.send({ k: 'z', p: w.tip.toArray().map(r2), to: end3.toArray().map(r2), on: on ? 1 : 0, wall: wl && !on ? wl.id : 0, side });
    if (on && !judgedThere(o)) shock(o, w);
  }
  /** What lightning does to whoever of this page's own it has struck. */
  function shock(o, w) {
    if (o.ward >= 0) { sparks(o.chest, [0.7, 0.9, 1], 18, 4); tell('blocked'); if (w === you) hud.word('Warded', o.chest); if (net && o === you) net.send({ k: 'w' }); return; }
    hurt(o, Rl.spark.damage, false, w, 'spark');
    if (o === you) game.shake = Math.max(game.shake, 0.3);
  }
  /** A stroke of it, seen and heard, whoever's it is. */
  function flare(w, a, b, on) {
    const c = SPARK[w.who], o = w.against, floor = Math.max(world.ground(b.x, b.z), world.water);
    strokes.bolt(a, b, c, w.tip);
    zaps.push({ a: w.tip, b: b.clone(), t: 0, c });
    // (at the staff: it cracks out of it. The staff itself goes the colour of it at once, far brighter than it was,
    // with arcs of it over its head; and comes back to its own colour as they go)
    w.sparked = 0.7;
    w.figure.held.cast(col.set(CHARGED[w.who]), 4.5, 1);
    if (w === you) staff?.cast(col, 4.5, 0, w.kick, 1, 3);
    strokes.crawl(w.tip, c, { r: 0.13, low: -0.2, high: 0.13, lasts: 0.45, many: 4 });
    sparks(a, [0.8, 0.9, 1], 10, 3.5, [0.03, 0.01]);
    fx.spawn({ kind: 6, x: a.x, y: a.y, z: a.z, life: 0.1, size: [0.3, 0.6], colour: c, alpha: 0.45 });
    // (where it struck: a burst of light, sparks and motes thrown from it)
    sparks(b, on ? [0.85, 0.92, 1] : [0.7, 0.8, 1], on ? 30 : 14, on ? 7 : 4.5, [0.04, 0.012]);
    for (let i = 0, n = on ? 8 : 5; i < n; i++) fx.spawn({ kind: 3, x: b.x, y: b.y, z: b.z, vx: rnd(4), vy: rnd(4) + 1, vz: rnd(4), life: 0.25 + 0.3 * R(), size: [0.16, 0.03], colour: c, drag: 3 });
    fx.spawn({ kind: 6, x: b.x, y: b.y, z: b.z, life: 0.1, size: [0.6, 1.3], colour: [1, 1, 1], alpha: 0.5 });
    fx.spawn({ kind: 6, x: b.x, y: b.y, z: b.z, life: 0.4, size: [1.0, 1.8], colour: c, alpha: 0.12 });
    // (whoever it struck has it crawling over them, and it earths from their feet; struck into the ground, it runs
    // out along it and leaves it scorched)
    if (on && o.ward < 0 && !o.warded) {
      strokes.crawl(o.feet, c, { r: Rl.body.r, lasts: 0.55 });
      sound?.cue('shocked', { p: o.chest, mine: o === you });
      if (o.feet.y - floor < 0.3) strokes.earth(V(o.feet.x, floor, o.feet.z), c, { far: 1.3 });
    } else if (!on && b.y - floor < 0.45) { strokes.earth(V(b.x, floor, b.z), c, { far: 1.7, lasts: 0.32 }); world.mark(b.x, b.z, 0.55, 0, 0.3); }
    if (w === you) game.shake = Math.max(game.shake, 0.12);
    game.heard.push(`${w.who} spark${on ? ' on' : ''}`);
    sound?.cue('spark', { p: a, mine: w === you });
  }
  function goOff(w) {
    if (w === you) used?.('blast');
    const at = w.circle, B = Rl.blast;
    count(w, 'blast', THROWN);
    if (net && w === you) net.send({ k: 'B', at: at.toArray() });
    for (const o of both) {
      const d = Math.hypot(o.feet.x - at.x, o.feet.z - at.z, Math.max(0, o.feet.y - at.y) * B.tall);
      if (d > B.radius || o.dead || judgedThere(o)) continue;
      hurt(o, lerp(B.damage, B.edge, d / B.radius) * (o === w ? B.self : 1), false, w, 'blast');
      // (and thrown back from it)
      const k = B.throw * (1 - 0.5 * d / B.radius) / (d || 1);
      o.vel.x += (o.feet.x - at.x) * k; o.vel.z += (o.feet.z - at.z) * k;
      if (o === you) { walker.vel.x += (o.feet.x - at.x) * k; walker.vel.z += (o.feet.z - at.z) * k; }
    }
    // (a wall within it is knocked down, and stops none of it)
    for (const wl of walls.list) if (wl.on && wl.state === 'up' && Math.hypot(wl.x - at.x, wl.z - at.z) < B.radius + Rl.wall.wide * 0.35) batter(wl, V(wl.x, wl.base + 1, wl.z), 999, (at.x - wl.x) * wl.sin + (at.z - wl.z) * wl.cos < 0 ? -1 : 1);
    burst(V(at.x, at.y + 0.2, at.z), 1.7, FIRE[w.who]);
    world.mark(at.x, at.z, B.radius * 0.9, 0, 0.9);
    sound?.cue('fireBurst', { p: at, big: 1, water: false, level: 0.8 });
    const far = at.distanceTo(camera.position);
    game.shake = Math.max(game.shake, 1.1 * (1 - ramp(far, 6, 40))); game.white = Math.max(game.white, 0.5 * (1 - ramp(far, 3, 22)));
    w.gather = -1; w.wait.blast = B.every; w.kick = 1.6;
  }
  function act(w, dt) {
    const want = w.wants, B = Rl.blast, fight = game.phase === 'fight' && !game.paused && !w.dead, Fr = Rl.frost;
    w.kick = Math.max(0, w.kick - dt * 5);
    if (!w.remote) decide(w, dt, want, B, fight, Fr);
    // What is seen of it, whoever decided it.
    // (fire held: it grows at the staff)
    // (not in the first moment of it where a tap is lightning: no fire is seen of a tap)
    if (w.hold >= 0 && !(Rl.spark.on && w.hold < Rl.fire.free)) {
      const big = bigness(w.hold), n = (24 + 50 * big) * dt;
      for (let q = Math.floor(n) + (R() < n % 1 ? 1 : 0); q > 0; q--) fx.spawn({ kind: 0, x: w.tip.x + rnd(0.05), y: w.tip.y - 0.03, z: w.tip.z + rnd(0.05), vx: rnd(0.12), vy: 0.2 + 0.3 * R(), vz: rnd(0.12), life: 0.2 + 0.18 * R(), size: [0.05 + 0.1 * big, 0.09 + 0.14 * big], colour: FIRE[w.who] });
    }
    // (frost poured: whoever of this page's own stands in it is chilled and worn down; the stream of it, and where it lands)
    if (w.frost >= 0) {
      // (a wall between the staff and where it would land: it lands on the wall, and chills nobody)
      const stop = walls.cross(w.tip, lead.set(w.cold.x, w.cold.y + 0.3, w.cold.z)), shut = Boolean(stop);
      if (shut) cut.copy(stop.point);
      for (const o of both) if (!shut && o !== w && !judgedThere(o) && !o.dead && o.ward < 0 && Math.hypot(o.feet.x - w.cold.x, o.feet.z - w.cold.z) < Fr.wide && o.feet.y - world.ground(o.feet.x, o.feet.z) < Fr.high) { o.chilled = Fr.chill; hurt(o, Fr.damage * dt, true, w, 'frost'); if (w === you && !o.dead) { biting = true; game.hitMark = 0.7; } }
      if (!shut) world.mark(w.cold.x, w.cold.z, Fr.wide, 1, 0.9 * dt);
      // (cold streams from the staff to the place in lines that show against anything, with ice in it, and rolls out where it lands)
      if (shut) lead.copy(cut); else lead.set(w.cold.x, w.cold.y + 0.3, w.cold.z);
      lead.sub(w.tip);
      const run = lead.length(), n = 200 * dt; lead.normalize();
      for (let q = Math.floor(n) + (R() < n % 1 ? 1 : 0); q > 0; q--) {
        const sp = 16 + 6 * R(), wide = sp * 0.055, pick = R(), life = Math.min(1.1, run / sp), vx = lead.x * sp + rnd(wide), vy = lead.y * sp + rnd(wide), vz = lead.z * sp + rnd(wide);
        if (pick < 0.36) fx.spawn({ kind: 1, x: w.tip.x, y: w.tip.y, z: w.tip.z, vx, vy, vz, life, size: [0.03, 0.06], colour: R() < 0.5 ? [0.3, 0.72, 1] : [0.75, 0.95, 1] });
        else if (pick < 0.6) fx.spawn({ kind: 3, x: w.tip.x, y: w.tip.y, z: w.tip.z, vx: vx * 0.95, vy: vy * 0.95, vz: vz * 0.95, life, size: [0.05, 0.11], colour: [0.85, 0.97, 1], drag: 0.1 });
        else if (pick < 0.8) fx.spawn({ kind: 6, x: w.tip.x, y: w.tip.y, z: w.tip.z, vx, vy, vz, life, size: [0.12, 0.75], colour: [0.25, 0.65, 1], alpha: 0.2 });
        else fx.spawn({ kind: 2, x: w.tip.x, y: w.tip.y, z: w.tip.z, vx, vy, vz, life: Math.min(0.9, run / sp), size: [0.07, 0.8], colour: [0.42, 0.66, 1], alpha: 0.3, drag: 0.2 });
      }
      const m = 26 * dt;
      for (let q = Math.floor(m) + (R() < m % 1 ? 1 : 0); q > 0; q--) { const a = R() * 6.283, r = (shut ? 0.5 : Fr.wide) * Math.sqrt(R()), cx = shut ? cut.x : w.cold.x, cy = shut ? cut.y - 0.3 : w.cold.y, cz = shut ? cut.z : w.cold.z; fx.spawn({ kind: 2, x: cx + Math.cos(a) * r, y: cy + 0.3, z: cz + Math.sin(a) * r, vx: Math.cos(a) * 1.2, vy: 0.3 + 0.4 * R(), vz: Math.sin(a) * 1.2, life: 0.9 + 0.6 * R(), size: [0.5, 1.7], colour: [0.82, 0.93, 1], alpha: 0.32, drag: 1 }); }
      light(w.cold.x, w.cold.y + 0.8, w.cold.z, Fr.wide * 2.2, [0.5, 1.2, 2.2], 0.6);
    }
  }
  /** A gust takes him: where he left, a ring of runes and the grass's leaves thrown up. */
  function gustFrom(w) {
    for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283; fx.spawn({ kind: 7, x: w.feet.x + Math.cos(a) * 0.7, y: w.feet.y + 0.25, z: w.feet.z + Math.sin(a) * 0.7, vx: Math.cos(a) * 1.5, vy: 0.8, vz: Math.sin(a) * 1.5, life: 0.5, size: [0.2, 0.3], colour: GUST[w.who] }); }
    for (let i = 0; i < 14; i++) fx.spawn({ kind: 4, x: w.feet.x + rnd(0.5), y: w.feet.y + 0.2, z: w.feet.z + rnd(0.5), vx: -w.dashWay[0] * 3 + rnd(2), vy: 2 + 2 * R(), vz: -w.dashWay[1] * 3 + rnd(2), life: 0.9 + 0.6 * R(), size: [0.07, 0.07], colour: [0.36, 0.7, 0.24], grav: -6, drag: 1, spin: rnd(8) });
    sound?.cue('windThrow', { charge: 0 });
  }
  /** What a wizard of this page's own does with what is asked of him. */
  function decide(w, dt, want, B, fight, Fr) {
    for (const k of Object.keys(w.wait)) w.wait[k] = Math.max(0, w.wait[k] - dt);
    w.chilled = Math.max(0, w.chilled - dt);
    // (a dash spent comes back after a while, one at a time)
    if (w.dashes < Rl.dash.charges && w.wait.dash <= 0) { w.dashes++; if (w.dashes < Rl.dash.charges) w.wait.dash = Rl.dash.every; }
    // the ward: up while it is asked for, for so long at most
    if (w.ward >= 0) { w.ward += dt; if (!want.ward || w.ward > Rl.ward.lasts || !fight) { w.ward = -1; w.wait.ward = Rl.ward.every; } }
    else if (fight && want.ward && (CLASSIC || has(w, 'ward')) && w.wait.ward <= 0 && w.gather < 0 && !w.casting && !w.bound) { w.ward = 0; if (w === you) used?.('ward'); }
    // the wall: asked for once, it is raised at once (not with a spell in hand)
    if (fight && want.wall && w.wait.wall <= 0 && w.ward < 0 && w.gather < 0 && w.frost < 0 && w.hold < 0 && w.dash <= 0 && !w.casting) raiseWall(w, want.on);
    // the explosion: asked for once, it gathers by itself where it was meant, and goes off (a dash gives it up)
    if (w.gather >= 0) {
      if (!fight || w.dash > 0) { w.gather = -1; w.wait.blast = B.dropped; }
      else { w.gather += dt / B.gather; if (w.gather >= 1) goOff(w); }
    } else if (fight && want.blast && w.wait.blast <= 0 && w.ward < 0 && w.frost < 0 && !w.casting) {
      w.gather = 0; w.circle.copy(want.on);
      const dx = w.circle.x - w.feet.x, dz = w.circle.z - w.feet.z, d = Math.hypot(dx, dz);
      if (d > B.reach) { w.circle.x = w.feet.x + dx / d * B.reach; w.circle.z = w.feet.z + dz / d * B.reach; }
      w.circle.y = world.ground(w.circle.x, w.circle.z);
    }
    // fire: held for as long as it is asked for, growing, and thrown when it is let go
    if (w.hold >= 0) {
      if (!fight || w.ward >= 0 || w.gather >= 0 && !B.free) w.hold = -1;
      else if (want.bolt) {
        w.hold += dt;
        // (held past a tap: Zeus's Spear, if it is ready; if not, let go it is still lightning. Classic: fire, growing)
        if (w.hold >= Rl.fire.free && !CLASSIC && !has(w, 'fire')) { if (kit.spearReady(w)) { w.hold = -1; w.boltSpear = true; } else w.hold = Rl.fire.free - 0.001; }
      }
      // (let go at once, where there is lightning: that; let go later: fire, as big as it has grown)
      // (the Arena's Fireball, on a key of its own: never lightning, however short the press; that is not what the key is)
      else if (Rl.spark.on && w.hold < Rl.fire.free && (CLASSIC || !has(w, 'fire'))) strike(w);
      else throwFire(w);
    } else if (fight && want.bolt && w.wait.bolt <= 0 && (w.gather < 0 || B.free) && w.ward < 0 && w.frost < 0 && !w.casting) w.hold = 0;
    // frost: poured for as long as it is asked for and there is breath for it. Where it lands follows the aim, no
    // faster than it can be swept.
    if (w.frost >= 0) {
      if (!fight || !want.frost || w.frost > Fr.lasts || w.ward >= 0 || w.gather >= 0 || w.dash > 0) { w.wait.frost = Fr.every * Math.max(0.35, w.frost / Fr.lasts); w.frost = -1; }
      else {
        w.frost += dt;
        reachTo(w, want.on, Fr.reach, to);
        const far = to.sub(w.cold).setY(0).length(), most = Fr.sweep * dt;
        w.cold.addScaledVector(to, far > most ? most / far : 1); w.cold.y = world.ground(w.cold.x, w.cold.z);
      }
    } else if (fight && want.frost && w.wait.frost <= 0 && w.ward < 0 && w.gather < 0 && w.hold < 0 && w.dash <= 0 && !w.casting) { w.frost = 0; reachTo(w, want.on, Fr.reach, w.cold); if (w === you) used?.('frost'); }
    if (!want.bolt) w.boltSpear = false;
    // the dash
    if (fight && want.dash && w.dashes > 0 && w.dash <= 0 && w.casting !== 'cleave' && !w.bound) {
      const [x, z] = want.way, l = Math.hypot(x, z);
      // (the way he is pushing; with a jump asked for as well it goes up: steeply if he is pushing some way, straight up if not)
      if (want.up) { w.dashUp = l > 0.1 ? 0.87 : 1; w.dashWay = l > 0.1 ? [x / l * 0.5, z / l * 0.5] : [0, 0]; w.dashFar = Rl.dash.up; }
      else { w.dashUp = 0; w.dashWay = l > 0.1 ? [x / l, z / l] : [Math.sin(w.yaw), Math.cos(w.yaw)]; w.dashFar = Rl.dash.far; }
      // (under the other's Gaze, as short as his pace is slow)
      w.dashFar *= kit.slowOf(w);
      w.dash = Rl.dash.takes; w.dashes--; if (w.wait.dash <= 0) w.wait.dash = Rl.dash.every;
      gustFrom(w);
      if (net && w === you) net.send({ k: 'd', way: w.dashWay, up: w.dashUp, far: w.dashFar });
    }
    else if (fight && want.dash && w.dashes <= 0 && w === you) you.noDash = 0.35;
    want.dash = false; want.blast = false; want.wall = false;
    // (and the four from the meadow: duel-kit.js)
    kit.decide(w, dt, fight && !CLASSIC);
  }
  /** A place on the ground no further from him than he can reach, toward where he means (into `out`). */
  function reachTo(w, p, reach, out) {
    const dx = p.x - w.feet.x, dz = p.z - w.feet.z, d = Math.hypot(dx, dz) || 1, k = Math.min(1, reach / d);
    out.set(w.feet.x + dx * k, 0, w.feet.z + dz * k); out.y = world.ground(out.x, out.z);
    return out;
  }
  /** How much of his pace he has: less while a spell holds him, and less while he is chilled. */
  // (and while he casts one of the four: stood still drawing a Cleave, slowed with a Gaze open or a Spear or circles in hand; and slower under the other's Gaze)
  const CASTING = { cleave: 0, spear: 0.7, con: 0.55, gaze: 0.45, shield: 0.45, earth: 0.5, singularity: 0.55, blue: 0.6 };
  const paceOf = (w) => (w.gather >= 0 ? Rl.blast.slow : w.ward >= 0 ? Rl.ward.slow : w.frost >= 0 ? Rl.frost.pouring : w.casting ? CASTING[w.casting] : 1) * (w.chilled > 0 ? Rl.frost.slow : 1) * kit.slowOf(w);
  function within(p) {
    const dx = p.x - middle.x, dz = p.z - middle.z, d = Math.hypot(dx, dz);
    if (d > Rl.arena.r) { p.x = middle.x + dx / d * Rl.arena.r; p.z = middle.z + dz / d * Rl.arena.r; }
  }

  // --- the four from the meadow: the Cleave, the Constellation, Zeus's Spear and the Gaze (duel-kit.js) ---
  const kit = createDuelKit({ air, world, fx, fire, scene, camera, sound, d: {
    you, foe, both, game, rules: Rl, hurt, count, THROWN, tell, sparks, walls, batter, near, c1, has,
    get hud() { return hud; }, net: () => net, slack: () => slack, skill: () => skill, asleep: () => mind.asleep,
    shove: (x, z) => { walker.vel.x += x; walker.vel.z += z; },
  } });
  kit.ensure(you, you.loadout);
  /** A wizard takes these into the duel: what they need is made, and whatever he had in hand that is not one of them is put away. */
  function takeLoadout(w, list) {
    const l = soundLoadout(list);
    if (l.join() === w.loadout.join()) return;
    w.loadout = l; kit.ensure(w, l);
    if (w === you && hand && !has(you, hand)) { hand = null; drawing = latched = false; }
    // (Classic: its spells are its own, whatever the loadout)
    if (!CLASSIC) for (const k of POOLED) if (!has(w, k)) w.wants[k] = false;
    game.heard.push(`${w.who} loadout ${l.join(' ')}`);
  }

  // --- the other wizard's mind ---
  const mind = { asleep, calm, met: null, metFor: 0, side: 1, sideFor: 0, holdFor: -1, wall: 5 + 5 * R(), frost: 3 + 3 * R(), frostFor: 0, bolt: 1.4, blast: 5 + 3 * R(), wardFor: 0, plans: new Map(), spear: 6, chains: 9, cleave: 3, con: 5, castFor: 0, castT: 0, cutSeen: false, cutPlan: 'take', volleySeen: false };
  // (the less skilled he is, the longer he leaves between his greater spells)
  const to = V(), lead = V(), cut = V(), slack = lerp(1.9, 1, skill);
  function think(dt) {
    const w = foe, o = you, want = w.wants;
    want.up = false;
    // (asleep: for trying your own spells on him as he stands)
    // (the Chains drill, in Practise: he comes near, stands, and casts the Chains at you and nothing else, again and
    // again, to be struggled out of; and you are not let die of it)
    if (mind.drill && !net && game.phase === 'fight' && !w.dead) {
      want.ward = want.blast = want.bolt = want.frost = want.wall = want.spear = want.ver = false; want.chains = want.gaze = want.shield = want.earth = want.singularity = want.blue = false; mind.holdFor = -1;
      const dx = o.feet.x - w.feet.x, dz = o.feet.z - w.feet.z, d = Math.hypot(dx, dz) || 1;
      w.yaw = Math.atan2(dx, dz);
      if (o.hp < Rl.health * 0.5) o.hp = Rl.health;
      mind.drillT = (mind.drillT ?? 1.5) - dt;
      if (mind.drillT <= 0 && !o.bound && !w.bound && d < 18) { w.wait.chains = 0; want.chains = true; mind.drillT = 2.6; }
      return d > 13 ? [dx / d, dz / d] : [0, 0];
    }
    if (game.phase !== 'fight' || w.dead || mind.asleep) { want.ward = want.blast = want.bolt = want.frost = want.wall = want.spear = want.chains = want.ver = want.gaze = want.shield = want.earth = want.singularity = want.blue = false; mind.holdFor = -1; return [0, 0]; }
    const dx = o.feet.x - w.feet.x, dz = o.feet.z - w.feet.z, d = Math.hypot(dx, dz) || 1, tx = dx / d, tz = dz / d;
    w.yaw = Math.atan2(dx, dz);
    // he goes round you, now one way and now the other, and keeps his distance
    mind.sideFor -= dt;
    if (mind.sideFor <= 0) { mind.side = R() < 0.5 ? -1 : 1; mind.sideFor = 0.6 + 1.2 * R(); }
    let gx = -tz * mind.side + tx * (d > 15 ? 0.9 : d < 8.5 ? -0.9 : 0), gz = tx * mind.side + tz * (d > 15 ? 0.9 : d < 8.5 ? -0.9 : 0);
    // (calm: he goes about as he would and walks out of what you put down, and does nothing else: for trying things on him)
    const calm = mind.calm;
    if (calm) { want.ward = want.blast = want.bolt = want.frost = want.wall = want.spear = want.chains = want.ver = want.gaze = want.shield = want.earth = want.singularity = want.blue = false; mind.holdFor = -1; mind.wardFor = 0; w.hold = -1; }
    // (a wall between you: he keeps on round it the way he was going, and throws nothing at it)
    const shut = Boolean(walls.cross(w.chest, o.chest));
    if (shut) mind.sideFor = Math.max(mind.sideFor, 0.4);
    // (out of your circle, by the shortest way; and at once, if he has seen it in time)
    if (o.gather >= 0) {
      const cx = w.feet.x - o.circle.x, cz = w.feet.z - o.circle.z, cd = Math.hypot(cx, cz) || 1;
      if (cd < Rl.blast.radius + 1) { gx = cx / cd; gz = cz / cd; if (!calm && o.gather > lerp(0.75, 0.3, skill) && w.dashes > 0) { want.dash = true; want.way = [gx, gz]; want.up = cd < Rl.blast.radius - 2.2 && R() < 0.6; } }
    }
    // (and out of your frost)
    if (o.frost >= 0) { const cx = w.feet.x - o.cold.x, cz = w.feet.z - o.cold.z, cd = Math.hypot(cx, cz) || 1; if (cd < Rl.frost.wide + 1) { gx = cx / cd; gz = cz / cd; } }
    // (out from under your Gaze)
    const yk = o.kit, sm = yk.smite, G = yk.gaze;
    if (G?.phase === 'open') { const cx = w.feet.x - G.ground.x, cz = w.feet.z - G.ground.z, cd = Math.hypot(cx, cz) || 1; if (cd < G.foot + 1) { gx = cx / cd; gz = cz / cd; } }
    // (away from your Spear, standing where it was thrown until the sky answers it)
    if (sm.phase === 'thrown' || sm.phase === 'planted') {
      const c = sm.centre, cx = w.feet.x - c.x, cz = w.feet.z - c.z, cd = Math.hypot(cx, cz) || 1;
      if (cd < KIT_RULES.spear.wide[1] + 1) { gx = cx / cd; gz = cz / cd; if (!calm && sm.phase === 'planted' && cd < 3.5 && w.dashes > 0 && w.casting !== 'cleave' && R() < skill * 3 * dt) { want.dash = true; want.way = [gx, gz]; } }
    }
    if (calm) return [gx, gz];
    // what is flying at him: once for each, he makes up his mind what to do about it
    for (const b of bolts) {
      if (b.by === w) continue;
      to.subVectors(w.chest, b.p);
      const along = to.dot(b.v) / b.v.lengthSq();
      if (along < 0 || along > 0.5) continue;
      const miss = to.addScaledVector(b.v, -along).length();
      if (miss > 0.6 + lerp(Rl.fire.wide[0], Rl.fire.wide[1], b.big) * 0.8) continue;
      if (!mind.plans.has(b)) { const r = R(); mind.plans.set(b, r < 0.5 * skill ? 'dash' : r < 0.5 * skill + 0.42 * skill ? 'ward' : 'take'); }
      const plan = mind.plans.get(b);
      if (plan === 'dash' && along < 0.3 && w.dashes > 0 && w.gather < 0) { want.dash = true; want.way = [-tz * mind.side, tx * mind.side]; }
      else if (plan === 'ward' && along < 0.12 + 0.16 * (1 - skill) && w.wait.ward <= 0 && w.gather < 0) mind.wardFor = 0.35;
    }
    for (const b of mind.plans.keys()) if (!bolts.includes(b)) mind.plans.delete(b);
    // (your Cleave, seen being drawn: he means to ward it as it is let go, or to be out of its way, or reads it wrong)
    const yc = yk.cleave.phase;
    if (yc === 'draw' && !mind.cutSeen) { mind.cutSeen = true; const r = R(); mind.cutPlan = r < 0.35 * skill ? 'dash' : r < 0.35 * skill + 0.45 * skill ? 'ward' : 'take'; }
    else if (yc === 'idle') mind.cutSeen = false;
    if (yc === 'strike' && mind.cutPlan === 'ward' && w.wait.ward <= 0 && !w.casting) { mind.wardFor = 0.45; mind.cutPlan = 'done'; }
    if (yc === 'strike' && mind.cutPlan === 'dash' && w.dashes > 0 && w.casting !== 'cleave') { want.dash = true; want.way = [-tz * mind.side, tx * mind.side]; mind.cutPlan = 'done'; }
    // (your circles let loose at him: now and then a ward against them)
    if (yk.con.phase === 'fire' && !mind.volleySeen) { mind.volleySeen = true; if (R() < 0.7 * skill && w.wait.ward <= 0 && !w.casting) mind.wardFor = 0.6; }
    else if (yk.con.phase !== 'fire') mind.volleySeen = false;
    mind.wardFor -= dt; want.ward = mind.wardFor > 0;
    // he throws at where you will be, as well as he can judge it
    // (held a while first, now and then, to make it bigger; let go when he has held it as long as he meant to)
    mind.bolt -= dt;
    // (a wall of his own, now and then: sooner when he sees you with fire grown in your hand)
    mind.wall -= dt * (o.hold > Rl.fire.free + 0.3 ? 6 : 1);
    // (the wall of stone is no longer cast in the Arena: its own stones stand in for it. In Classic it is)
    want.wall = false;
    if (CLASSIC && mind.wall <= 0 && w.wait.wall <= 0 && !shut && w.hold < 0 && w.gather < 0 && w.frost < 0 && w.ward < 0 && d > 6) { want.on.set(w.feet.x + tx * 3.4, 0, w.feet.z + tz * 3.4); want.wall = true; mind.wall = (8 + 7 * R()) * slack; }
    if (mind.holdFor < 0 && mind.bolt <= 0 && !shut && w.wait.bolt <= 0 && w.ward < 0 && w.gather < 0 && w.frost < 0) mind.holdFor = CLASSIC && R() < 0.35 + 0.2 * skill ? Rl.fire.free + R() * Rl.fire.full : 0.05;
    if (mind.holdFor >= 0) {
      const big = bigness(Math.max(0, w.hold)), flight = d / lerp(Rl.fire.speed[0], Rl.fire.speed[1], big), off = (1.5 - 1.0 * skill) * d / 12;
      lead.copy(o.feet).addScaledVector(o.vel, flight * (0.45 + 0.55 * skill));
      want.at.set(lead.x + rnd(off), world.ground(lead.x, lead.z) + 0.1, lead.z + rnd(off));
      // (lightning is there at once: he aims it at you as you are, as well as he can)
      if (Rl.spark.on && mind.holdFor < Rl.fire.free) want.at.set(o.chest.x + rnd(off * 0.6), o.chest.y + rnd(off * 0.4), o.chest.z + rnd(off * 0.6));
      // (with a wall come between, he holds what he has until he is round it)
      want.bolt = w.hold < mind.holdFor || shut && w.hold >= Rl.fire.free;
      if (!want.bolt || w.hold < 0 && w.wait.bolt > 0) { mind.holdFor = -1; mind.bolt = lerp(2.8, 1.0, skill) * (0.7 + 0.6 * R()); }
    } else want.bolt = false;
    if (CLASSIC) {
      // Classic: fire and lightning as above; and now and then an explosion, where he thinks you are going
      mind.blast -= dt;
      if (w.gather < 0) want.blast = false;
      if (mind.blast <= 0 && !want.wall && w.wait.blast <= 0 && w.gather < 0 && w.ward < 0 && w.frost < 0 && d < 26) {
        want.on.set(o.feet.x + o.vel.x * 0.6 * skill, 0, o.feet.z + o.vel.z * 0.6 * skill); want.blast = true; mind.blast = (7 + 5 * R()) * slack;
      }
      // frost, when you are near enough: poured at where you are going, for a while
      mind.frost -= dt;
      if (w.frost >= 0) { want.on.set(o.feet.x + o.vel.x * 0.3 * skill, 0, o.feet.z + o.vel.z * 0.3 * skill); want.frost = w.frost < mind.frostFor; }
      else {
        want.frost = false;
        if (mind.frost <= 0 && w.wait.frost <= 0 && d < Rl.frost.reach - 1.5 && w.gather < 0 && w.hold < 0 && w.ward < 0 && mind.holdFor < 0) { want.on.set(o.feet.x, 0, o.feet.z); want.frost = true; mind.frostFor = 0.9 + 1.2 * R(); mind.frost = (5 + 5 * R()) * slack; }
      }
      want.ver = want.spear = want.chains = want.cleave = want.con = false;
    } else {
    // (lightning is no longer cast: Vermilion is his quick one now)
    want.bolt = false; mind.holdFor = -1;
    want.blast = want.frost = false;
    // Vermilion, now and then, in a burst: when nothing else is in hand and he can see you
    mind.ver -= dt; mind.verFor -= dt;
    if (mind.ver <= 0 && !shut && !w.casting && w.ward < 0 && d < 45) { mind.verFor = 0.35 + 0.9 * R(); mind.ver = (2.5 + 3 * R()) * slack; }
    want.ver = mind.verFor > 0 && !shut && !w.casting;
    // the four from the meadow: now and then one of them, when his hands are free; and what is in hand, held so long
    for (const k of ['spear', 'chains', 'cleave', 'con']) mind[k] -= dt;
    want.chains = false;
    // (and what else his loadout holds: the Gaze, the Great Shield, Earth, duel-more.js)
    const handsFree0 = w.hold < 0 && w.gather < 0 && w.frost < 0 && w.ward < 0 && !w.casting && mind.holdFor < 0 && !shut;
    kit.think(w, o, mind, dt, d, handsFree0);
    if (w.casting === 'spear') {
      mind.castT += dt;
      const lead2 = w.casting === 'spear' ? 0.9 * skill : 0;
      want.on.set(o.feet.x + o.vel.x * lead2 + rnd((1 - skill) * 2), 0, o.feet.z + o.vel.z * lead2 + rnd((1 - skill) * 2));
      want[w.casting] = mind.castT < mind.castFor;
    } else {
      want.spear = false;
      const handsFree = w.hold < 0 && w.gather < 0 && w.frost < 0 && w.ward < 0 && !w.casting && mind.holdFor < 0 && !shut && !want.blast && !want.frost && !want.gaze && !want.shield;
      if (handsFree) {
        if (has(w, 'cleave') && mind.cleave <= 0 && w.wait.cleave <= 0 && d < 22) { kit.cut(w, 0.3 * lerp(0.4, 1, skill), lerp(1.8, 0.5, skill)); mind.cleave = (6 + 5 * R()) * slack; }
        else if (has(w, 'spear') && mind.spear <= 0 && w.wait.spear <= 0 && d < 30) { want.spear = true; mind.castT = 0; mind.castFor = 0.5 + 1.2 * R(); mind.spear = (10 + 6 * R()) * slack; }
        else if (has(w, 'con') && mind.con <= 0 && w.wait.con <= 0 && d > 7) { kit.volley(w); mind.con = (8 + 5 * R()) * slack; }
        // (the Chains, at you when you are near enough and in sight: and not again for a while)
        else if (has(w, 'chains') && mind.chains <= 0 && w.wait.chains <= 0 && d < KIT_RULES.chains.reach - 3 && !o.bound) { want.chains = true; mind.chains = (14 + 6 * R()) * slack; }
      }
    }
    }
    // (up against a wall: along it to its nearer end, and a little off it)
    mind.metFor -= dt;
    if (mind.metFor > 0 && mind.met?.solid) {
      const m = mind.met, lx = (w.feet.x - m.x) * m.cos - (w.feet.z - m.z) * m.sin, lz = (w.feet.x - m.x) * m.sin + (w.feet.z - m.z) * m.cos, end = lx < 0 ? -1 : 1, off = lz < 0 ? -0.35 : 0.35;
      gx = m.cos * end + m.sin * off; gz = -m.sin * end + m.cos * off;
    }
    return [gx, gz];
  }
  /** How fast a dash carries him, at this moment of it: fastest as it takes him, easing as it sets him down. */
  const gust = (w) => (w.dashFar / Rl.dash.takes) * 3 * (w.dash / Rl.dash.takes) ** 2;
  function moveFoe(dt, go) {
    // (a Singularity's pull: he goes against it, and now and then dashes out of it)
    const pl = kit.pullOf(foe, dt), fights = pl && !mind.asleep && !mind.calm;
    if (fights) { go = [-pl[0], -pl[1]]; if (foe.dashes > 0 && R() < dt * 0.9 * skill) { const pll = Math.hypot(pl[0], pl[1]) || 1; foe.wants.dash = true; foe.wants.way = [-pl[0] / pll, -pl[1] / pll]; } }
    const w = foe, l = Math.hypot(go[0], go[1]) || 1, slow = paceOf(w);
    const top = (game.phase === 'fight' && !game.paused && !w.dead ? 4.2 : 0) * slow, k = 1 - Math.exp(-dt * 11);
    w.vel.x += (go[0] / l * top - w.vel.x) * k; w.vel.z += (go[1] / l * top - w.vel.z) * k;
    w.feet.x += w.vel.x * dt; w.feet.z += w.vel.z * dt;
    if (pl) { w.feet.x += pl[0]; w.feet.z += pl[1]; }
    // (Zeus's Spear carries him up as it gathers, as it does you (main.js): he hangs there, and throws it down from
    // there)
    // (and the Gaze, held open, carries him up five metres, and he hangs there while it is open)
    const spearUp = Boolean(w.kit?.smite.lifts), leaping = spearUp || kit.lifts(w), held = kit.liftOf(w);
    if (held != null) { w.heldFrom ??= w.lift; w.lift = w.heldFrom + held; w.vy = 0; w.vel.x = w.vel.z = 0; } else w.heldFrom = null;
    if (!leaping) w.leapFrom = null;
    if (leaping) {
      if (w.leapFrom == null) { w.leapFrom = w.lift; w.leapT = 0; }
      w.leapT = Math.min(1, w.leapT + dt / (spearUp ? 0.55 : 0.7));
      w.lift = w.leapFrom + ((spearUp ? KIT_RULES.spear.leap : 5) - w.leapFrom) * (1 - (1 - w.leapT) ** 3); w.vy = 0;
      w.vel.x *= Math.exp(-dt * 5); w.vel.z *= Math.exp(-dt * 5);
    } else if (held != null) { /* (held in the Chains: where they have him) */ } else if (w.dash > 0) { const sp = gust(w); w.feet.x += w.dashWay[0] * sp * dt; w.feet.z += w.dashWay[1] * sp * dt; w.lift += w.dashUp * sp * dt; w.vy = 0; }
    // (drawing a Cleave in the air he hangs, as you do)
    else if (w.lift > 0 && w.casting === 'cleave' && (w.hung = (w.hung ?? 0) + dt) < KIT_RULES.cleave.hang) w.vy = 0;
    // (off the ground he falls as you do)
    else if (w.lift > 0 || w.vy > 0) { w.vy -= (w.vy > 0 ? Rl.move.gravity : Rl.move.fall) * dt; w.lift += w.vy * dt; if (w.lift <= 0) { w.lift = 0; w.vy = 0; } }
    w.grounded = w.lift <= 0; if (w.grounded) w.hung = 0;
    for (const c of world.colliders) {
      if (c.tree?.down) continue;
      const dx = w.feet.x - c.x, dz = w.feet.z - c.z, d = Math.hypot(dx, dz), min = c.r + 0.32;
      if (d < min && d > 1e-4) { w.feet.x = c.x + dx / d * min; w.feet.z = c.z + dz / d * min; }
    }
    // (walked into a wall: he remembers it for a moment, and goes round its nearer end)
    world.stones?.(w.feet);
    const met = walls.push(w.feet); if (met && !w.remote) { mind.met = met; mind.metFor = 0.5; }
    within(w.feet);
    w.feet.y = world.ground(w.feet.x, w.feet.z) + w.lift;
  }

  // --- you ---
  const held = { bolt: false, ward: false, blast: false, frost: false, wall: false, tap: false, cleave: false, con: false, spear: false, chains: false, ver: false, gaze: false, shield: false, earth: false, singularity: false, blue: false }, dir = V(), eye = V();
  // (the two that are drawn, the Cleave and the Constellation, are taken into the hand by their keys, as in the sandbox:
  // then the left button held draws it, and let go casts it, and the hand goes back to lightning. Their key again puts
  // it away. Held on their own keys, they asked for the mouse to be drawn with while the left button was lightning.)
  // (a loadout fills the keys Q, E, 1 and 2 (duel-loadout.js SLOTS): a spell that is drawn is taken up by its key, any
  // other is held on it. With the made loadout that is as it always was: Q the Spear, E the Chains, 1 and 2 taken up)
  // (which key or button calls each slot: the player's own (duel-loadout.js `keysKept`), Q, E, 1, 2 and the right button as made)
  let keys = keysKept();
  const slotAt = (code) => keys.indexOf(code);
  // (a press of a key whose spell is cast by a press (Classic's), kept until a frame has seen it, however quick it was)
  const tapped = {}, padOnce = {};
  function slot(i, down) { const k = you.loadout[i]; if (!k) return; if (DRAWN.has(k)) { if (down) take(k); } else { held[k] = down; if (down) tapped[k] = true; } }
  // (drawn either way: held down, dragged and let go; or a click to begin, the mouse moved, and a click to cast. A press
  // let go within CLICK of being made, the mouse all but still (less than SLASH), is a click: the line goes on being
  // drawn with the button up. Moved, it is a slash however quick, and let go it casts.)
  const CLICK = 250, SLASH = 0.05;
  let travel = 0, hand = null, swallow = false, padWas = {}, drawing = false, latched = false, pressAt = 0, fireWas = false;
  function take(k) {
    if (CLASSIC || !has(you, k)) return;
    if (hand === k) { if (you.casting !== k) hand = null; return; }
    if (you.casting === 'cleave' || you.casting === 'con' || you.wait[k] > 0) return;
    hand = k;
  }
  if (dom) {
    // (Classic: the left button fire and lightning, the right the ward, the wheel an explosion; Q an explosion, E frost, F a
    // wall. The Arena: the loadout's slots, as made)
    dom.addEventListener('mousedown', (e) => { if (document.pointerLockElement !== dom) return; if (e.button === 0) { held.bolt = true; held.tap = true; } if (CLASSIC) { if (e.button === 2) held.ward = true; if (e.button === 1) { held.blast = true; e.preventDefault(); } return; } if (e.button >= 1) { const i = slotAt(`Mouse${e.button}`); if (i >= 0) slot(i, true); else if (e.button === 1) slot(0, true); e.preventDefault(); } });
    // (the wheel, pressed, is what Q is (Zeus's Spear, as made): for a hand that would sooner stay on the keys that move it)
    addEventListener('mouseup', (e) => { if (e.button === 0) held.bolt = false; if (CLASSIC) { if (e.button === 2) held.ward = false; return; } if (e.button >= 1) { const i = slotAt(`Mouse${e.button}`); if (i >= 0) slot(i, false); else if (e.button === 1) slot(0, false); if (e.button >= 3 && document.pointerLockElement === dom) e.preventDefault(); } });
    dom.addEventListener('auxclick', (e) => e.preventDefault());
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('keydown', (e) => { if (e.repeat || game.deaf) return; if (CLASSIC) { if (e.code === 'KeyQ') held.blast = true; if (e.code === 'KeyE') held.frost = true; if (e.code === 'KeyF') held.wall = true; } else { const i = slotAt(e.code); if (i >= 0) slot(i, true); } if (e.code === 'KeyT' && dev && !net) { if (mind.asleep) mind.asleep = false; else if (mind.calm) { mind.calm = false; mind.asleep = true; } else mind.calm = true; } if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') you.wants.dash = true; });
    addEventListener('keyup', (e) => { if (CLASSIC) { if (e.code === 'KeyE') held.frost = false; return; } const i = slotAt(e.code); if (i >= 0) slot(i, false); });
    addEventListener('blur', () => { held.bolt = held.ward = held.blast = held.frost = held.cleave = held.con = held.spear = held.chains = held.ver = false; for (const k of POOLED) held[k] = false; });
  }
  let classicWas = { blast: false, wall: false };
  let moved = [0, 0], upHeld = false, stepsSeen = 0, pad = null, hung = 0, hanging = false, heldFrom = null;
  /** Whether the pad holds down the button of the key this spell is on. */
  const padOn = (k) => { const i = you.loadout.indexOf(k); return i >= 0 && Boolean(pad?.[SLOTS[i].padIs]); };
  function aimYou() {
    const w = you, want = w.wants;
    camera.getWorldDirection(dir);
    // (what the middle of the view is on: the ground, a tree, or him)
    const hit = world.aim(camera.position, dir, 90);
    let far = hit.dist;
    eye.copy(camera.position).addScaledVector(dir, 90);
    const f = foe.feet;
    let onFoe = false;
    if (!foe.dead && near(camera.position, eye, V(f.x, f.y + Rl.body.low, f.z), V(f.x, f.y + Rl.body.high, f.z)) < Rl.body.r) { const d = c1.distanceTo(camera.position); if (d < far) { far = d; onFoe = true; } }
    // (or a wall)
    const stop = walls.cross(camera.position, eye); if (stop) far = Math.min(far, stop.t * 90);
    want.at.copy(camera.position).addScaledVector(dir, far);
    // (where on the ground: under him, when it is him the middle of the view is on. The ground behind him, which the
    // look goes on to, poured the frost past whoever it was aimed at.)
    if (onFoe) want.on.set(f.x, world.ground(f.x, f.z), f.z); else want.on.copy(hit.point);
    // (a press shorter than a frame is still a press: it is held for the one frame after it, and no longer. Kept until
    // a spell could begin, a click made in the count before a round was cast by itself as the round began.)
    // (the left button looses Vermilion; with the Cleave or the Constellation in hand, it draws that instead. Cast, or
    // broken, it is put away; and the press that cast it looses nothing, until it is let go.)
    if (CLASSIC) {
      // (Classic: the left button is fire, held to grow it, and lightning, tapped; Q, or the wheel, an explosion; E frost;
      // F a wall. A pad: its Vermilion is fire, its Spear an explosion, its Chains frost)
      const p = pad ?? {}, blastNow = Boolean(p.spear) && !classicWas.blast, wallNow = Boolean(p.cleave || p.con) && !classicWas.wall;
      classicWas = { blast: Boolean(p.spear), wall: Boolean(p.cleave || p.con) };
      want.bolt = held.bolt || held.tap || Boolean(p.fire); held.tap = false;
      want.ver = want.spear = want.chains = want.cleave = want.con = want.struggle = false; hand = null; w.hand = null;
      want.ward = held.ward || Boolean(p.ward); want.frost = held.frost || Boolean(p.gaze); want.up = upHeld;
      if (held.blast || blastNow) { want.blast = true; held.blast = false; }
      if (held.wall || wallNow) { want.wall = true; held.wall = false; }
      want.way = moved; w.aim.copy(dir);
      return;
    }
    const fire = held.bolt || Boolean(pad?.fire), now = performance.now(), down = fire || held.tap;
    const pressed = down && !fireWas, letGo = !fire && fireWas; fireWas = fire;
    if (hand && w.wait[hand] > 0) { hand = null; drawing = latched = false; swallow = fire; }
    if (!hand) drawing = latched = false;
    else if (!drawing) { if (pressed) { drawing = true; latched = !fire; pressAt = now; travel = 0; } }
    else if (latched) { if (pressed) { drawing = latched = false; swallow = true; } }
    else if (letGo) { if (now - pressAt < CLICK && travel < SLASH) latched = true; else drawing = false; }
    if (swallow && !fire) swallow = false;
    // (a press let go before the frame that saw it, a tap, is a click: begun, and latched)
    // (lightning is no longer cast: the left button is Vermilion's)
    want.bolt = false;
    want.ver = !hand && !swallow && down; want.struggle = down; held.tap = false;
    want.frost = false; want.up = upHeld;
    // (each held on its key, or on the pad's button for that key)
    for (const k of POOLED) if (!DRAWN.has(k)) want[k] = has(w, k) && (held[k] || padOn(k));
    // (Classic's, where the loadout holds them: the fireball held on its own key, never the left button's; the wall,
    // as the explosion, raised by one press)
    want.bolt = has(w, 'fire') && (Boolean(want.fire) || Boolean(tapped.fire)); want.fire = false;
    // (one press, one cast: a key's press as it is made, a pad's button as it goes down, never again for being held)
    for (const k of ['blast', 'wall']) { const pd = padOn(k); want[k] = has(w, k) && (Boolean(tapped[k]) || (pd && !padOnce[k])); padOnce[k] = pd; held[k] = false; }
    for (const k of Object.keys(tapped)) delete tapped[k];
    want.cleave = hand === 'cleave' && drawing; want.con = hand === 'con' && drawing;
    w.hand = hand;
    // (an explosion is asked for by one press)
    if (held.blast) { want.blast = has(w, 'blast'); held.blast = false; }
    want.way = moved;
    w.aim.copy(dir);
  }

  // --- the round ---
  function stand() {
    bolts.length = 0; walls.clear();
    for (const [i, w] of both.entries()) {
      // (two players: whoever made the room has the nearer end, and each page has its own player as `you`)
      const s = spots[net ? (i === 0 ? net.side : 1 - net.side) : i];
      Object.assign(w, { hp: Rl.health, dead: false, gather: -1, ward: -1, dash: 0, kick: 0, hold: -1, frost: -1, chilled: 0, dashes: Rl.dash.charges, dashUp: 0, lift: 0, vy: 0, yaw: s.yaw });
      for (const k of Object.keys(w.wait)) w.wait[k] = 0;
      w.vel.set(0, 0, 0); w.feet.set(s.x, world.ground(s.x, s.z), s.z);
    }
    walker.place(you.feet.x, you.feet.z, you.yaw); walker.pitch = 0.04; walker.hang = false; walker.vel.y = 0;
    if (net) net.last = null;
    mind.bolt = 1.2; mind.holdFor = -1; mind.wall = 5 + 5 * R(); mind.blast = 4 + 3 * R(); mind.frost = 3 + 3 * R(); mind.plans.clear();
    mind.spear = 5 + 5 * R(); mind.chains = 7 + 6 * R(); mind.cleave = 2 + 3 * R(); mind.con = 3 + 4 * R(); mind.ver = 2 + 3 * R(); mind.verFor = 0; mind.cutSeen = mind.volleySeen = false;
    kit.clear(); hand = null; swallow = false; drawing = latched = false; you.hand = null;
  }
  /** The rules the duel is fought by from now: one of SETS. */
  function use(key) {
    const set = SETS[key] ? key : 'duel';
    for (const k of Object.keys(RULES)) Rl[k] = typeof RULES[k] === 'object' ? { ...RULES[k], ...(SETS[set][k] ?? {}) } : RULES[k];
    game.set = set; game.rules = SETS[set].name;
    walker.kit = Rl.move;
    hem();
  }
  use(set0);
  stand();

  // --- the other player ---
  // What this page's own wizard is, said many times a second: where, how he moves, and what he is doing with a spell.
  function say() {
    const w = you;
    // (and, once a second, which spells he took into the duel: so that what he casts is seen and judged there)
    const lo = clock - loSaid >= 1 ? sayLoadout(w.loadout) : undefined; if (lo) loSaid = clock;
    net.send({ k: 's', n: ++stateN, r: game.round, lo, p: [r2(w.feet.x), r2(w.feet.y), r2(w.feet.z)], v: [r2(w.vel.x), r2(w.vel.z)], yaw: r2(w.yaw), g: w.grounded ? 1 : 0, hold: r2(w.hold), gather: r2(w.gather), on: [r2(w.circle.x), r2(w.circle.z)], ward: r2(w.ward), frost: w.frost >= 0 ? 1 : 0, cold: [r2(w.cold.x), r2(w.cold.z)], chill: r2(w.chilled), hp: r2(w.hp), ...kit.said() }, false);
  }
  /** The other player's wizard, shown as he was last said to be: moved on a little by how he was going, and eased to. */
  function show(dt) {
    const w = foe, m = net.last;
    if (!m || m.r !== game.round) return;
    const age = Math.min(0.16, (clock - m.at)), tx = m.p[0] + m.v[0] * age, tz = m.p[2] + m.v[1] * age, far = Math.hypot(tx - w.feet.x, tz - w.feet.z);
    const k = far > 6 ? 1 : 1 - Math.exp(-dt * 18);
    w.feet.x += (tx - w.feet.x) * k; w.feet.z += (tz - w.feet.z) * k; w.feet.y += (m.p[1] - w.feet.y) * (far > 6 ? 1 : 1 - Math.exp(-dt * 24));
    w.vel.set(m.v[0], 0, m.v[1]);
    let turn = m.yaw - w.yaw; turn -= Math.round(turn / (Math.PI * 2)) * Math.PI * 2; w.yaw += turn * (1 - Math.exp(-dt * 20));
    w.grounded = m.g === 1;
    w.hold = m.hold >= 0 ? m.hold + age : -1; w.ward = m.ward >= 0 ? m.ward + age : -1; w.chilled = m.chill;
    // (his explosion: gathered where he said, until he says it has gone off, or it is plain that it will not)
    if (m.gather >= 0 && !net.blown) { w.gather = Math.min(0.999, m.gather + age / Rl.blast.gather); w.circle.set(m.on[0], world.ground(m.on[0], m.on[1]), m.on[1]); } else w.gather = -1;
    if (m.frost) { const cy = world.ground(m.cold[0], m.cold[1]); if (w.frost < 0) w.cold.set(m.cold[0], cy, m.cold[1]); else { const kc = 1 - Math.exp(-dt * 16); w.cold.x += (m.cold[0] - w.cold.x) * kc; w.cold.z += (m.cold[1] - w.cold.z) * kc; w.cold.y = cy; } w.frost = Math.max(0, w.frost) + dt; } else w.frost = -1;
    if (!w.dead && game.phase === 'fight') w.hp = Math.min(w.hp, m.hp);
    kit.heard(m, dt);
  }
  /** Something the other player's page has said. */
  function told(m) {
    if (!net || !m) return;
    // (how he is: the newest only, for these may come out of their order, or not at all)
    if (m.k === 's' && m.lo) takeLoadout(foe, hearLoadout(m.lo));
    // (back from a connection gone: how the match stands, as the other page judged it meanwhile, is taken as it is)
    if (m.k === 'sync') {
      // (whatever this page judged of them meanwhile gives way to their word)
      foe.dc = false;
      const was = game.phase, newRound = m.round !== game.round;
      game.round = m.round; game.won.you = m.won[1]; game.won.foe = m.won[0]; net.fightAt = m.fightAt; net.overAt = m.overAt;
      if (newRound) stand();
      game.phase = m.phase; game.t = 0;
      you.hp = m.hp[1]; you.dead = Boolean(m.dead[1]); foe.hp = m.hp[0]; foe.dead = Boolean(m.dead[0]);
      if (m.phase === 'over' || m.phase === 'done') report();
      if (m.phase === 'done' && was !== 'done') net.done?.();
      return;
    }
    if (m.k === 's') { heardMs = performance.now(); if (quiet) { quiet = false; net.heard?.(); } if (net.last && m.r === net.last.r && m.n <= net.last.n) return; m.at = clock; if (m.gather < 0) net.blown = false; net.last = m; return; }
    const w = foe;
    // (said before this match was begun again: nothing now)
    if (game.phase === 'ready' && net.now() < net.fightAt - 150) return;
    if (m.k === 'z') {
      // his lightning: seen from his staff to where he says it went; if he says it struck you, it did
      end3.set(...m.to); if (m.on && !you.dead) end3.copy(you.chest);
      w.kick = 0.9; flare(w, w.tip, end3, Boolean(m.on)); count(w, 'spark', THROWN);
      if (m.on) shock(you, w);
      else if (m.wall) { const wl = walls.find(m.wall); if (wl) batter(wl, end3, Rl.wall.spark, m.side ?? 1); }
    } else if (m.k === 'W') wallUp(w, m.id, m.x, m.z, m.yaw);
    else if (m.k === 'x') { const wl = walls.find(m.id); if (wl) walls.left(wl, m.hp, m.side ?? 1); }
    else if (m.k === 'f') {
      count(w, 'fire', THROWN);
      // his fire: flown here too, from where he threw it, and moved on by as long as the word of it took to come
      const b = { id: m.id, p: V(...m.p), v: V(...m.v), by: w, life: 0, back: false, big: m.big, to: V(...m.to), wide: lerp(Rl.fire.wide[0], Rl.fire.wide[1], m.big) };
      for (let late = clamp((net.now() - m.t) / 1000, 0, 0.2); late > 0; late -= 1 / 60) { const step = Math.min(late, 1 / 60); b.v.y -= Rl.fire.fall * step; b.p.addScaledVector(b.v, step); b.life += step; }
      bolts.push(b); w.kick = 0.6 + 0.9 * m.big;
      sparks(w.tip, [1, 0.6, 0.15], 14, 3, [0.03, 0.01]); sound?.cue('fireThrow', { charge: m.big });
    } else if (m.k === 'B') { w.circle.set(...m.at); net.blown = true; goOff(w); }
    else if (m.k === 'd') { w.dashWay = m.way; w.dashUp = m.up; w.dashFar = m.far; w.dash = Rl.dash.takes; gustFrom(w); }
    else if (m.k === 'h') {
      // what a spell did to him, as his page judged it
      if (w.dead) return;
      if (m.q) bitUntil = clock + 0.4;
      harm(w, m.a, Boolean(m.q), m.mine ? you : w, m.kind, m.hp, m.dead ? m.t : null);
      if (m.q && m.mine) game.hitMark = 0.7;
    } else if (m.k === 'w') { tell('blocked'); hud.word('Warded', w.chest); }
    else if (kit.told(m)) { /* (the four from the meadow: duel-kit.js) */ }
    else if (m.k === 't') {
      // he turned your fire back at you
      const i = bolts.findIndex((b) => b.id === m.id); if (i >= 0) bolts.splice(i, 1);
      bolts.push({ id: m.id, p: V(...m.p), v: V(...m.v), by: w, life: 0, back: true, big: m.big, to: V(...m.to), wide: lerp(Rl.fire.wide[0], Rl.fire.wide[1], m.big) });
      tell('turned'); sparks(w.chest, [0.7, 0.9, 1], 26, 7); tally.took.reflects++; count(foe, 'fire', THROWN);
    }
  }

  // --- what you are shown (duel-hud.js): the lives, what is ready, what was said, and what says a spell has landed ---
  // (the sockets: Vermilion, the ward and the dash are every wizard's; the rest are your loadout's, each on its key)
  const hudList = [...SOCKETS, ...POOL.filter((p) => !SOCKETS.some((s) => s.k === p.k)).map((p) => ({ k: p.k, art: p.art, c: p.c, wait: p.wait }))];
  // (each with the key it is on now: the right button drawn as the mouse, any other key by its cap)
  // (`keyboard`: a key of the keyboard, so that R is the key R and not the mouse's right button)
  const at = (i) => ({ k: you.loadout[i], key: keys[i] === 'Mouse2' ? 'R' : keyCap(keys[i]), keyboard: !keys[i].startsWith('Mouse'), pad: SLOTS[i].pad }), RIGHT_AT = SLOTS.findIndex((s) => s.mouse === 2);
  // (Classic: its own spells, always the same; the Arena: the sockets of your loadout)
  const hud = CLASSIC ? createDuelHud({ rules: Rl, camera, spells: CLASSIC_SPELLS }) : createDuelHud({ rules: Rl, camera, spells: hudList, order: () => [{ k: 'ver' }, at(RIGHT_AT), at(0), at(1), { k: 'dash' }, at(2), at(3)] });
  // Your stamina: a bar under your life, a part of it for each dash, filling as each comes back (dash-meter.js)
  you.noDash = 0;
  const stamina = createDashMeter({ dashes: Rl.dash.charges, dash: () => ({ left: you.dashes + (you.dashes < Rl.dash.charges ? clamp(1 - you.wait.dash / Rl.dash.every, 0, 1) : 0), no: you.noDash }) });
  hud.el.appendChild(stamina.el);

  const low = V(), high = V(), was = V(), col = new THREE.Color();
  // What you are casting, as the meadow's sound wants it told (sound.js, `cast`): fire being held and how big it has
  // grown, frost being poured and where it lands. (`key` never changes: a change of it is heard as a spell being chosen.)
  const cast = { key: 'fire', holding: false, charge: 0, pour: null, target: null, spread: 0, water: false };
  // (and what the other is pouring, and from where: heard the same)
  const theirs = { pour: null, target: null, spread: 0, water: false, from: null };
  return {
    you, foe, bolts, game, mind, held, rules: Rl,
    /** Which spells you take into the duel, one to a key (duel-loadout.js SLOTS): set, and they are yours at once. */
    /** Which key or button calls each slot (duel-loadout.js): set, and they call them at once. */
    get keys() { return [...keys]; }, set keys(l) { keys = soundKeys(l); for (const k of POOLED) held[k] = false; },
    get loadout() { return [...you.loadout]; }, set loadout(l) { takeLoadout(you, l); loSaid = -9; },
    /** The other wizard's, as their page said it; or, against the game's own rival, his (for trying spells against). */
    get foeLoadout() { return [...foe.loadout]; }, set foeLoadout(l) { rivalLoadout = soundLoadout(l); if (!net) takeLoadout(foe, rivalLoadout); },
    set used(fn) { used = fn; }, get dealt() { return dealt; },
    get net() { return net; },
    /** Another player takes the other wizard. `link`: { side (0: made the room), send(message, certain), now() the
     *  room's clock in ms, fightAt: when by that clock the first round begins, rival: their name, done(at): told when a
     *  match is won, with when by that clock the next one's first round begins }. */
    online(link) {
      net = { ...link, last: null, overAt: 0, blown: false }; game.paused = ''; resumeAt = 0; heardMs = 0; quiet = false;
      foe.remote = true; game.rival = link.rival ?? 'Rival'; loSaid = -9; takeLoadout(foe, MADE);
      if (link.set) use(link.set);
      game.won.you = game.won.foe = 0; game.round = 1; game.phase = 'ready'; game.t = 0; boltN = 0; frostOwed = 0;
      matchN = 0; newMatch(); fresh(); foe.dc = false;
      stand();
      // (the room told at once that a match has begun: from here, whoever leaves it has lost it, server/room.js)
      report();
    },
    /** The match begins again from its first round, by these rules: at once against the game's own rival, or (two
     *  players) at `at` by the room's clock, the same for both. */
    again(set, at = null) {
      use(set);
      if (net) { net.fightAt = at ?? net.now() + 3000; net.overAt = 0; net.last = null; net.blown = false; frostOwed = 0; newMatch(); }
      game.won.you = game.won.foe = 0; game.round = 1; game.phase = 'ready'; game.t = 0; fresh(); foe.dc = false;
      stand();
      if (net) report();
    },
    sets: SETS, use,
    get set() { return game.set; },
    /** The rival left the match before it was decided: it ends here, as this side's victory (`why`: 'left', on purpose,
     *  or 'lost', their connection), said under it; the room keeps it so, and its rating comes in after (game.rated). */
    forfeited(why = 'left') {
      if (!net || game.phase === 'done') return;
      game.paused = ''; resumeAt = 0; foe.dc = false; game.say = undefined;
      game.forfeit = why === 'lost' ? 'lost' : 'left'; game.phase = 'done'; game.t = 0;
    },
    /** The room kept it otherwise (the rival had won it already, against this side while it was away): who won is put right. */
    unforfeit(mine, theirs) { if (!game.forfeit) return; game.forfeit = null; game.won.you = mine; game.won.foe = theirs; },
    /** The other player has gone: the other wizard is his own again. */
    offline() {
      if (!net) return;
      net = null; foe.remote = false; foe.dc = false; game.rival = null; game.paused = ''; resumeAt = 0; takeLoadout(foe, rivalLoadout);
      game.won.you = game.won.foe = 0; game.round = 1; game.phase = 'ready'; game.t = 0; fresh();
      stand();
    },
    told, walls,
    /** How what calls a spell is shown: 'keys', or a pad's kind ('ps', 'xbox'). */
    set device(v) { hud.device = v; },
    /** Deaf to the keys: a menu is over the game, and what is typed is the menu's. */
    get deaf() { return Boolean(game.deaf); }, set deaf(v) { game.deaf = Boolean(v); },
    /** Whatever was pressed is forgotten: keys struck while a menu was up are not spells to cast when it goes. */
    forget() { hand = null; swallow = false; drawing = latched = false; held.bolt = held.ward = held.blast = held.frost = held.wall = held.tap = held.cleave = held.con = held.spear = held.chains = held.ver = false; for (const k of POOLED) held[k] = false; you.wants.dash = you.wants.blast = you.wants.wall = false; },
    /** The mouse or stick moves the brush of a Cleave or a Constellation being drawn, and not the view (returns true). */
    steer: (dx, dy) => { const on = kit.steer(dx, dy); if (on && drawing && !latched) travel += Math.hypot(dx, dy); return on; }, kit,
    /** Held at the beginning of a round: for the title, where the two only stand. */
    get held() { return Boolean(game.held); }, set held(v) { game.held = Boolean(v); },
    /** Practice while a rival is looked for: fought as ever, but the announcer says nothing until the match. */
    set unsaid(v) { game.unsaid = Boolean(v); },
    get shake() { return game.shake + kit.shake; }, get white() { return game.white; }, cast, theirs,
    /** How much wider the eye is opened: by your own dash. */
    get fov() { return 9 * Math.sin(Math.PI * Math.min(1, you.dash / Rl.dash.takes)) + kit.fov; },
    /** How closely the eye behind you keeps to you (a rate; 0: fixed to you). In a dash it is left behind, and comes after: that you are seen to go. */
    get follow() { return you.since > 0.7 ? 0 : lerp(6, 45, ramp(you.since, 0, 0.7)); },
    /** What the keys say, before it moves you: nothing while a round is not on, and less while a spell holds you. */
    shape(inp) {
      const on = game.phase === 'fight' && !game.paused && !you.dead, slow = paceOf(you);
      inp.sprint = false;
      if (!on) { inp.move.x = inp.move.y = 0; inp.jump = false; } else { inp.move.x *= slow; inp.move.y *= slow; if (slow < 1) inp.jump = false; }
      if (kit.still || you.bound) inp.dash = false;
      // (which way you mean to go, in the world: a dash goes that way)
      const sy = Math.sin(walker.yaw), cy = Math.cos(walker.yaw);
      moved = [inp.move.y * sy - inp.move.x * cy, inp.move.y * cy + inp.move.x * sy];
      upHeld = on && Boolean(inp.jumpHeld);
      // (a pad: what it holds down, and what it has just pressed)
      pad = on && !game.deaf ? inp.duel ?? null : null;
      // (a spell that is drawn is taken up by its button, as by its key)
      if (pad) { if (pad.dash) you.wants.dash = true; SLOTS.forEach((sl, i) => { const k = you.loadout[i]; if (DRAWN.has(k) && pad[sl.padIs] && !padWas[sl.padIs]) take(k); }); }
      padWas = Object.fromEntries(SLOTS.map((sl) => [sl.padIs, Boolean(pad?.[sl.padIs])]));
    },
    /** For whoever plays it without hands: holds a thing down, or lets it go; 'dash' is done at once. */
    // ('cleave' and 'con': taken up by their key, then the left button held, as a hand does it; 'take' alone only takes one up)
    press(what, down = true) { if (what === 'dash') you.wants.dash = true; else if (what === 'take1') take(DRAWN.has(you.loadout[2]) ? you.loadout[2] : 'cleave'); else if (what === 'take2') take(DRAWN.has(you.loadout[3]) ? you.loadout[3] : 'con'); else if (what === 'cleave' || what === 'con') { if (down) { if (hand !== what) take(what); held.bolt = true; held.tap = true; } else held.bolt = false; } else if (what === 'ver' || what === 'bolt') { held.bolt = down; if (down) held.tap = true; } else { held[what] = down; if (down) tapped[what] = true; } },
    /** What the left button draws instead of lightning: the Cleave or the Constellation, taken up by its key (null: neither). */
    get hand() { return hand; },
    /** A connection dropped (`who`: 'you', your own; 'them', the rival's; 'both'): the fight stands still, as it is, until
     *  `resume`. Neither can do a thing meanwhile, and nothing that is in the air moves. */
    // (a connection gone: this page's own stands it still, 'you' or 'both'; the rival's alone, 'them', stands nothing still:
    // their wizard is marked (`dc`, the bolt on their face), stays where it was, and this page judges what reaches it)
    pause(who) {
      if (!net) return;
      // (only a page still connected marks its rival gone: one cut off itself can't tell, and judges nothing of theirs)
      // (and a page cut off itself stays still until the room says go on: it takes the other's word of the match, `sync`)
      if (who === 'them') { if (game.paused) return; if (!foe.dc) { foe.dc = true; game.heard.push('rival gone'); } return; }
      if (foe.dc) foe.dc = false;
      if (!game.paused) game.heard.push(`paused ${who}`); game.paused = who; resumeAt = 0;
    },
    /** Whether the rival's connection is gone, and this page judges their wizard. */
    get rivalGone() { return Boolean(foe.dc); },
    /** Whether anything of the rival's has come in this match (a player the room turned away before it began: no). */
    get heardRival() { return heardMs > 0; },
    /** Both are back: the fight goes on at `at` by the room's clock, the same on both pages; a round that was to begin
     *  meanwhile begins a little after it, and the pause between rounds is had again. */
    resume(at, tells = true) {
      if (!net) return;
      // (the rival back: told how the match stands now, as this page judged it while they were gone, by the one page whose
      // word is taken, net.js goOn)
      if (foe.dc) { foe.dc = false; game.heard.push('rival back'); if (!game.paused && tells) sync(); }
      if (!game.paused) return;
      resumeAt = at;
      if (game.phase === 'ready') net.fightAt = Math.max(net.fightAt, at + 1400);
      if (game.phase === 'over') net.overAt = Math.max(net.overAt, at - 1400);
    },
    get paused() { return game.paused; },
    update(dt) {
      // (stood still: a connection is being got back. By the room's clock it goes on, on both pages at once)
      if (game.paused && resumeAt && net && net.now() >= resumeAt) { game.paused = ''; resumeAt = 0; game.heard.push('resumed'); }
      // (and nothing heard from him for a little while in a fight: his connection has stalled, which Patch is slower to
      // find. It stands still at once; net.js decides when it goes on)
      if (net && !game.paused && !quiet && game.phase === 'fight' && heardMs && performance.now() - heardMs > 3000) { quiet = true; net.quiet?.(); }
      if (game.paused) dt = 0;
      lamps.length = 0; rings.length = 0; biting = false; clock += dt;
      for (const w of both) { const p = pour[w.who]; if (w.frost < 0) p.on = false; else if (!p.on) { p.on = true; p.hit = false; count(w, 'frost', THROWN); } }
      // the round (held at its beginning while the title is up: the two stand facing each other, and wait)
      game.t += dt;
      if (game.held) { game.phase = 'ready'; game.t = 0; }
      if (net && game.paused) { /* (nothing begins or ends while it stands still) */ } else if (net) {
        // (two players: it begins and ends by the room's clock, the same on both pages)
        const now = net.now(), next = net.overAt + 2800;
        // (the first round's fight begun, the room is told: from then on, whoever leaves has lost, server/room.js)
        if (game.phase === 'ready' && now >= net.fightAt) { game.phase = 'fight'; game.t = 0; if (game.round === 1 && !game.won.you && !game.won.foe) report(); }
        else if (game.phase === 'over' && now >= next) {
          if (Math.max(game.won.you, game.won.foe) >= Rl.rounds) { game.phase = 'done'; game.t = 0; net.done?.(); } else { game.round++; game.phase = 'ready'; game.t = 0; net.fightAt = next + 1400; stand(); }
        }
        // (a match decided stays so: another begins only when both ask for it, net.js `rematch`, by `again`)
        biting = clock < bitUntil;
      } else
      if (game.phase === 'ready' && game.t > 1.4) { game.phase = 'fight'; game.t = 0; }
      else if (game.phase === 'over' && game.t > 2.8) {
        if (Math.max(game.won.you, game.won.foe) >= Rl.rounds) { game.phase = 'done'; game.t = 0; } else { game.round++; game.phase = 'ready'; game.t = 0; stand(); }
      } else if (game.phase === 'done' && game.t > 4) { game.won.you = game.won.foe = 0; game.round = 1; game.phase = 'ready'; game.t = 0; fresh(); stand(); }

      // (the announcer: the round as it is made ready, the call as it begins, and who won as the match is decided)
      // (held for the title, nothing is said; practising while a rival is looked for, what would be said is passed over
      // as said, the whole of the round underway, so that the practice does not speak up if the looking comes to nothing)
      const now = game.phase === 'ready' ? `ready ${game.round}` : game.phase === 'fight' ? `fight ${game.round}` : game.phase === 'done' ? 'done' : '';
      if (game.unsaid && now) { spoken.add(`ready ${game.round}`); spoken.add(`fight ${game.round}`); if (now === 'done') spoken.add('done'); }
      const call = game.held || game.unsaid || spoken.has(now) ? '' : now;
      if (call !== called) {
        called = call; if (call) spoken.add(call);
        const last = game.won.you === Rl.rounds - 1 && game.won.foe === Rl.rounds - 1;
        const say = !call ? null : game.phase === 'ready' ? (last && game.round > 1 ? 'final-round' : game.round <= 3 ? `round-${game.round}` : null) : game.phase === 'fight' ? 'fight' : game.phase === 'done' ? (game.won.you > game.won.foe ? 'you-win' : 'you-lose') : null;
        if (say) { sound?.cue('announce', { say }); game.heard.push(`announce ${say}`); }
      }

      // you: where the walker has put you; your dash is added to it
      // (in short steps, each kept out of walls: added in one, a slow frame's step went past a wall's middle, and out its far side)
      // (drawing a Cleave in the air, you hang where you are, as on the ground you stand: what was aimed at is what is cut.
      // For KIT_RULES.cleave.hang in one time off the ground, and then you fall)
      if (walker.grounded) hung = 0;
      const hangs = kit.still && !walker.grounded && (hung += dt) < KIT_RULES.cleave.hang;
      if (hangs) { walker.hang = true; walker.vel.y = 0; hanging = true; } else if (hanging) { hanging = false; if (you.dash <= 0) walker.hang = false; }
      // (held in the Chains: hauled a little off the ground, where you stood, and hung there until they give)
      const heldUp = kit.liftOf(you);
      if (heldUp != null) { heldFrom ??= walker.feet.y; walker.hang = true; walker.vel.set(0, 0, 0); walker.feet.y = heldFrom + heldUp; walker.grounded = false; }
      else if (heldFrom != null) { heldFrom = null; if (you.dash <= 0) walker.hang = false; }
      if (you.dash > 0) { const sp = gust(you); walker.shove(you.dashWay[0] * sp * dt, you.dashWay[1] * sp * dt); walker.feet.y += you.dashUp * sp * dt; walker.hang = true; if (you.dashUp > 0) walker.grounded = false; }
      // (a jump made in the air is a step on a rune)
      if (walker.steps !== stepsSeen) { stepsSeen = walker.steps; for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.283; fx.spawn({ kind: 7, x: walker.feet.x + Math.cos(a) * 0.45, y: walker.feet.y - 0.05, z: walker.feet.z + Math.sin(a) * 0.45, vx: Math.cos(a) * 1.2, vy: -0.4, vz: Math.sin(a) * 1.2, life: 0.45, size: [0.16, 0.24], colour: GUST.you }); } fx.spawn({ kind: 6, x: walker.feet.x, y: walker.feet.y, z: walker.feet.z, life: 0.3, size: [0.9, 0.3], colour: GUST.you, alpha: 0.35 }); }

      if (you.dash > 0) you.since = 0; else you.since += dt;
      { const pl = kit.pullOf(you, dt); if (pl) { walker.feet.x += pl[0]; walker.feet.z += pl[1]; } }
      within(walker.feet);
      you.feet.copy(walker.feet); you.vel.set(walker.vel.x, 0, walker.vel.z); you.yaw = walker.yaw; you.grounded = walker.grounded;
      aimYou();
      if (foe.remote) show(dt); else moveFoe(dt, think(dt));
      for (const w of both) {
        // (the gust he rides is seen: a ribbon of light and moving air where he has just been)
        if (w.dash > 0) {
          const sp = gust(w), n = Math.max(2, sp * dt * 7);
          for (let q = 0; q < n; q++) {
            const back = R() * sp * dt, x = w.feet.x - w.dashWay[0] * back, z = w.feet.z - w.dashWay[1] * back, y = w.feet.y + 0.25 + 1.5 * R();
            fx.spawn({ kind: 3, x: x + rnd(0.25), y, z: z + rnd(0.25), vx: w.dashWay[0] * 2 + rnd(0.6), vy: rnd(0.6), vz: w.dashWay[1] * 2 + rnd(0.6), life: 0.45 + 0.4 * R(), size: [0.14, 0.03], colour: GUST[w.who] });
            if (q % 2 === 0) fx.spawn({ kind: 5, x, y, z, vx: w.dashWay[0] * 20, vy: 0, vz: w.dashWay[1] * 20, life: 0.22 + 0.15 * R(), size: [0.016, 0.016], colour: [0.92, 1, 0.96], alpha: 0.6, rot: 30 + 30 * R() });
          }
          fx.spawn({ kind: 6, x: w.feet.x, y: w.feet.y + 1.0, z: w.feet.z, life: 0.32, size: [1.5, 0.5], colour: GUST[w.who], alpha: 0.22 });
        }
        const rode0 = w.dash; w.dash = Math.max(0, w.dash - dt);
        // (as it sets him down he keeps some of its speed: a jump made then goes far)
        if (rode0 > 0 && w.dash <= 0) {
          if (w === you) { walker.vel.x += w.dashWay[0] * Rl.dash.carry; walker.vel.z += w.dashWay[1] * Rl.dash.carry; if (w.dashUp > 0) walker.vel.y = 2; walker.hang = false; }
          else { w.vel.x += w.dashWay[0] * Rl.dash.carry; w.vel.z += w.dashWay[1] * Rl.dash.carry; if (w.dashUp > 0) w.vy = 2; }
        }
        w.chest.set(w.feet.x, w.feet.y + 1.2, w.feet.z);
        // (where a spell leaves from: the crystal of the staff that is seen)
        if (w === you && !view()) staff?.tip(camera, w.tip); else w.figure.held.heart(w.tip);
        if (w === foe) w.aim.subVectors(you.chest, w.chest).normalize();
        act(w, dt);
      }
      kit.update(dt);

      // (heard: your frost beginning to bite him, and for as long as it does)
      if (biting !== bit) { bit = biting; game.heard.push(bit ? 'bite on' : 'bite off'); if (bit) tell('hitSoft'); sound?.cue('bite', { on: bit }); }
      // the bolts
      for (let i = bolts.length - 1; i >= 0; i--) {
        const b = bolts[i], tint = FIRE[b.by.who];
        was.copy(b.p); b.v.y -= Rl.fire.fall * dt; b.p.addScaledVector(b.v, dt); b.life += dt;
        // (a wall in its way: it bursts on it, and takes from the wall what it would from a wizard)
        const stop = walls.cross(was, b.p);
        if (stop) { const wl = stop.wall, side = stop.side; b.p.copy(stop.point).addScaledVector(b.v, -0.3 / b.v.length()); batter(wl, b.p, lerp(Rl.fire.damage[0], Rl.fire.damage[1], b.big), side); land(b); bolts.splice(i, 1); continue; }
        let gone = false, quiet = false;
        for (const w of both) {
          if (gone || w === b.by || w.dead) continue;
          low.set(w.feet.x, w.feet.y + Rl.body.low, w.feet.z); high.set(w.feet.x, w.feet.y + Rl.body.high, w.feet.z);
          if (near(was, b.p, low, high) > Rl.body.r + Rl.fire.r + 0.15 * b.big) continue;
          // (reaching another player's wizard behind his ward: he will say whether it was stopped or sent back)
          if (w.remote && w.ward >= 0) { sparks(b.p, [0.7, 0.9, 1], 18, 4); gone = true; quiet = true; continue; }
          if (w.ward >= 0 && w.ward <= Rl.ward.sharp) {
            // raised just in time: it is sent back the way it came, faster
            tell('turned'); b.to.copy(b.by.feet); b.v.subVectors(b.by.chest, b.p); const back = b.v.length(), sp = Rl.fire.speed[0] * 1.2; b.v.normalize().multiplyScalar(sp); b.v.y += (back / sp) * Rl.fire.fall * 0.5; b.by = w; b.life = 0; b.back = true;
            sparks(b.p, [0.7, 0.9, 1], 26, 7);
            if (net && w === you) { tally.me.reflects++; count(you, 'fire', THROWN); }
            if (net && w === you) net.send({ k: 't', id: b.id, p: b.p.toArray(), v: b.v.toArray(), big: b.big, to: b.to.toArray() });
          } else { b.p.copy(c1); land(b, w); gone = true; }
        }
        const floor = Math.max(world.ground(b.p.x, b.p.z), world.water);
        if (!gone && (b.p.y <= floor + 0.1 || b.life > Rl.fire.lasts)) { if (b.p.y < floor) b.p.y = floor; land(b); gone = true; }
        if (!gone) for (const c of world.colliders) { if (c.tree?.down) continue; if (Math.hypot(b.p.x - c.x, b.p.z - c.z) < c.r && b.p.y < world.ground(c.x, c.z) + 4) { land(b); gone = true; break; } }
        void quiet;
        if (gone) { bolts.splice(i, 1); continue; }
        // (a ball of fire with a tail of it, of sparks and of a little smoke: as the meadow's)
        const big = b.big, grown = Math.min(1, 0.25 + b.life * 3), n = (130 + 150 * big) * dt;
        for (let q = Math.floor(n) + (R() < n % 1 ? 1 : 0); q > 0; q--) fx.spawn({ kind: 0, x: b.p.x + rnd(0.1 + 0.2 * big), y: b.p.y + rnd(0.1 + 0.2 * big), z: b.p.z + rnd(0.1 + 0.2 * big), vx: b.v.x * 0.12 + rnd(0.6), vy: b.v.y * 0.12 + 0.8, vz: b.v.z * 0.12 + rnd(0.6), life: 0.22 + 0.25 * R(), size: [(0.13 + 0.2 * big) * grown, (0.24 + 0.34 * big) * grown], colour: tint, drag: 3 });
        fx.spawn({ kind: 1, x: b.p.x, y: b.p.y, z: b.p.z, vx: b.v.x, vy: b.v.y, vz: b.v.z, life: 0.05, size: [(0.12 + 0.14 * big) * grown, 0.1 + 0.1 * big], colour: [1 * tint[0], 0.72 * tint[1], 0.3 * tint[2]], alpha: 0.9 });
        fx.spawn({ kind: 6, x: b.p.x, y: b.p.y, z: b.p.z, life: 0.07, size: [0.6 + 0.6 * big, 0.6 + 0.6 * big], colour: [1 * tint[0], 0.5 * tint[1], 0.12 * tint[2]], alpha: 0.16 });
        if (R() < 20 * dt) fx.spawn({ kind: 1, x: b.p.x, y: b.p.y, z: b.p.z, vx: rnd(3), vy: rnd(3), vz: rnd(3), life: 0.5 + 0.5 * R(), size: [0.035, 0.01], colour: [1, 0.6, 0.15], grav: -4, drag: 1 });
        if (R() < 14 * dt) fx.spawn({ kind: 2, x: b.p.x, y: b.p.y, z: b.p.z, life: 1.1, size: [0.25, 1.1 + big], colour: [0.12, 0.12, 0.15], alpha: 0.3, vy: 0.6 });
        light(b.p.x, b.p.y, b.p.z, 6 + 4 * big, [2.0 * tint[0], 0.9 * tint[1], 0.35 * tint[2]], 0.8 + 0.6 * big);
      }

      // lightning: its strokes, and their light for a moment
      strokes.update(dt);
      walls.update(dt);
      // (a wall coming up: for a moment a circle of runes on the ground it comes through, its raiser's colour)
      for (const wl of walls.list) if (wl.on && wl.t < 0.7) ring(wl.x, wl.z, Rl.wall.wide * 0.62, 1.8 * (1 - wl.t / 0.7) ** 1.5, RUNE.wall[wl.who.who], 4);
      for (let i = zaps.length - 1; i >= 0; i--) {
        const z = zaps[i]; z.t += dt;
        if (z.t > strokes.lasts) { zaps.splice(i, 1); continue; }
        // (its light comes and goes as the stroke does)
        const p = 1.6 * strokes.glare(z.t);
        light(z.b.x, z.b.y + 0.3, z.b.z, 9, [z.c[0] * 1.6, z.c[1] * 1.6, z.c[2] * 2.2], p); light(z.a.x, z.a.y, z.a.z, 5, [z.c[0] * 1.6, z.c[1] * 1.6, z.c[2] * 2.2], p * 0.6);
      }

      // the circles of explosions being gathered, on the ground and in the air over them
      for (const w of both) {
        const on = w.gather >= 0;
        w.sealed = on ? 0.9 + 1.3 * w.gather : Math.max(0, w.sealed - dt * 4);
        ring(w.circle.x, w.circle.z, Rl.blast.radius, w.sealed, RUNE.blast[w.who], 8);
        if (w.frost >= 0) ring(w.cold.x, w.cold.z, Rl.frost.wide, 1.3, RUNE.frost[w.who], 6);
        const wall = w.wall.material.uniforms.uPower;
        wall.value += ((on ? 0.7 + 1.5 * w.gather + 0.25 * Math.sin(U.uNow.value * (8 + 22 * w.gather)) : 0) - wall.value) * Math.min(1, dt * 14);
        w.wall.visible = wall.value > 0.02;
        if (w.wall.visible) { w.wall.position.set(w.circle.x, w.circle.y - 0.4, w.circle.z); w.wall.scale.set(Rl.blast.radius, 2.6, Rl.blast.radius); }
        if (!on) continue;
        const n = (30 + 70 * w.gather) * dt;
        for (let q = Math.floor(n) + (R() < n % 1 ? 1 : 0); q > 0; q--) {
          const a = R() * 6.283, r = Rl.blast.radius * Math.sqrt(R()), x = w.circle.x + Math.cos(a) * r, z = w.circle.z + Math.sin(a) * r;
          fx.spawn({ kind: R() < 0.3 ? 7 : 1, x, y: world.ground(x, z) + 0.2, z, vy: 1.5 + 3 * w.gather + 2 * R(), life: 0.6 + 0.5 * R(), size: R() < 0.3 ? [0.22, 0.3] : [0.04, 0.015], colour: [1, 0.4 + 0.2 * R(), 0.15] });
        }
        light(w.circle.x, w.circle.y + 1.2, w.circle.z, Rl.blast.radius * 1.6, [2.2, 0.7, 0.2], 0.3 + 0.9 * w.gather);
      }
      // where your own fire would land now, while it is held, as wide as it would burst (only while it is held: the kit
      // has no fire, and a ring under the look whenever it was ready was a ring there always)
      if (game.phase === 'fight' && !you.dead && you.gather < 0 && you.ward < 0 && you.frost < 0 && you.hold >= 0) {
        const big = you.hold >= 0 ? bigness(you.hold) : 0;
        ring(you.wants.at.x, you.wants.at.z, lerp(Rl.fire.wide[0], Rl.fire.wide[1], big), you.hold >= 0 ? 0.9 + 0.8 * big : 0.45, RUNE.fire.you, 3);
      }
      // and where fire in the air is going to: yours and his
      for (const b of bolts) ring(b.to.x, b.to.z, b.wide, 1.2, RUNE.fire[b.by.who], 3);
      for (let i = 0; i < 6; i++) { const r = rings[i]; if (r) { U.uRing.value[i].set(r[0], r[1], r[2], r[3]); U.uRingCol.value[i].set(r[4][0], r[4][1], r[4][2]); U.uRingSides.value[i] = r[5]; } else U.uRing.value[i].w = 0; }
      if (flash.power > 0.01) { light(flash.at.x, flash.at.y + 1, flash.at.z, flash.r, [2.2, 1.0, 0.3], flash.power); flash.power *= Math.exp(-dt * 6); }
      for (let i = 0; i < 4; i++) { const l = lamps[i]; if (l) { U.uLamp.value[i].set(l[0], l[1], l[2], l[3]); U.uLampCol.value[i].set(l[4][0] * l[5], l[4][1] * l[5], l[4][2] * l[5]); } else { U.uLamp.value[i].set(0, -999, 0, 1); U.uLampCol.value[i].set(0, 0, 0); } }
      U.uLampOn.value = lamps.length ? 1 : 0;

      // the wizards themselves, and their wards
      for (const w of both) {
        w.sparked = Math.max(0, w.sparked - dt);
        const g = Math.max(0, w.gather), charged = w.sparked > 0.25, glow = col.set(w.gather >= 0 ? '#ff4a1c' : w.frost >= 0 ? '#9fe6ff' : w.ward >= 0 ? WARD[w.who] : charged ? CHARGED[w.who] : GLOW[w.who]);
        // (chilled: rime in the air about him)
        if (w.chilled > 0 && R() < 30 * dt) fx.spawn({ kind: 3, x: w.feet.x + rnd(0.45), y: w.feet.y + 0.2 + 1.5 * R(), z: w.feet.z + rnd(0.45), vy: -0.3, life: 0.7, size: [0.1, 0.03], colour: [0.8, 0.95, 1] });
        const rode = w.dash > 0 ? 1 - w.dash / Rl.dash.takes : 0, hop = w.dash > 0 && w.dashUp === 0 && w.grounded ? Rl.dash.hop * Math.sin(Math.PI * rode) : 0;
        w.figure.body.visible = w === foe || view();
        // (a fallen wizard lies as he fell: he is not turned about on the ground by where his player looks after)
        // (the Spear moves him as it does in the sandbox (main.js): held up over his shoulder, tipped back as it grows
        // and hurled forward when let go. Held in the Chains, he is turned to whoever cast them)
        const sm = w.kit.smite, bd = w.bound, posed = kit.poseOf(w), staring = Boolean(posed?.reach);
        if (!w.dead) w.faced = bd ? bd.yaw : w.yaw;
        const fire = w.hold >= 0 ? bigness(w.hold) : 0, sy = Math.sin(w.yaw), cy = Math.cos(w.yaw), tip = w.dash > 0 ? 0.5 * Math.sqrt(w.dash / Rl.dash.takes) : 0, tilt = Math.abs(sm.tilt) > 0.002 ? sm.tilt : 0;
        w.figure.drive({ x: w.feet.x, y: w.feet.y + hop, z: w.feet.z, yaw: w.faced, vx: w.vel.x + (w.dash > 0 ? w.dashWay[0] * 8 : 0), vz: w.vel.z + (w.dash > 0 ? w.dashWay[1] * 8 : 0), grounded: w.grounded && w.dash <= 0, lean: [(w.dashWay[0] * sy + w.dashWay[1] * cy) * tip + tilt, (w.dashWay[0] * cy - w.dashWay[1] * sy) * tip], hurl: sm.hurl ?? null, reach: staring, push: 0, focus: posed?.focus ? w.gazeAt.copy(posed.focus) : null, circle: w.gather >= 0 ? 0.08 + 0.92 * g : fire > 0 ? 0.08 + 0.8 * fire : 0, kick: w.kick, pour: w.frost >= 0, ward: w.ward >= 0 || w.casting === 'shield', struck: w.struck, dead: w.dead, colour: glow, power: 1 + (w.ward >= 0 ? 0.8 : 0) + 3.5 * Math.min(1, w.sparked / 0.45) });
        if (w.figure.body.visible) { w.figure.update(dt, camera); if (w.bound) kit.pose(w); }
        if (w === foe) foeMark.update(camera, innerHeight, !w.dead && (game.phase === 'ready' || game.phase === 'fight'), dt, w.feet);
        // (where the staff's heart is now that he has moved: what leaves the staff this frame leaves from there)
        if (w.figure.body.visible && !(w === you && !view())) w.figure.held.heart(w.tip);
        const sh = w.shield, up = w.ward >= 0;
        // (heard: it going up, singing while it is held, and coming down)
        if (up !== w.warded) { w.warded = up; game.heard.push(`${w.who} ward ${up ? 'up' : 'down'}`); sound?.cue('ward', { who: w.who, on: up, p: w.chest }); }
        sh.material.uniforms.uPower.value += ((up ? (w.ward <= Rl.ward.sharp ? 2.6 : 1.1) : 0) - sh.material.uniforms.uPower.value) * Math.min(1, dt * 22);
        sh.visible = sh.material.uniforms.uPower.value > 0.02;
        if (sh.visible) { const ax = w === you ? w.aim.x : Math.sin(w.yaw), az = w === you ? w.aim.z : Math.cos(w.yaw), l = Math.hypot(ax, az) || 1; sh.position.set(w.feet.x + ax / l * 0.95, w.feet.y + 1.15, w.feet.z + az / l * 0.95); sh.lookAt(w.feet.x + ax / l * 3, w.feet.y + 1.15, w.feet.z + az / l * 3); }
      }
      // (the staff before your own eye is told the same)
      staff?.cast(col.set(you.gather >= 0 ? '#ff4a1c' : you.frost >= 0 ? '#9fe6ff' : you.ward >= 0 ? WARD.you : you.sparked > 0.25 ? CHARGED.you : GLOW.you), 1 + 3.5 * Math.min(1, you.sparked / 0.45) + 1.5 * Math.max(0, you.gather, you.hold >= 0 ? bigness(you.hold) : 0), Math.max(0, you.gather, you.hold >= 0 ? 0.35 + 0.65 * bigness(you.hold) : 0), you.kick, dt, you.gather >= 0 ? 8 : 3);

      cast.holding = you.hold >= 0 && bigness(you.hold) > 0; cast.charge = cast.holding ? bigness(you.hold) : 0;
      cast.pour = you.frost >= 0 ? 'frost' : null; cast.target = you.frost >= 0 ? you.cold : null; cast.spread = Rl.frost.wide * 1.4; cast.water = you.frost >= 0 && you.cold.y < world.water + 0.05;
      theirs.pour = foe.frost >= 0 ? 'frost' : null; theirs.target = foe.frost >= 0 ? foe.cold : null; theirs.spread = Rl.frost.wide * 1.4; theirs.from = foe.chest; theirs.water = foe.frost >= 0 && foe.cold.y < world.water + 0.05;
      game.shake = Math.max(0, game.shake - dt * 2.2); game.white = Math.max(0, game.white - dt * 3); game.hurt = Math.max(0, game.hurt - dt * 2.5); game.hitMark = Math.max(0, game.hitMark - dt * 5);
      if (net) {
        // (cold taken, a few times a second; and how this page's wizard is, as often as the way to them allows)
        if (frostOwed > 0 && clock - frostSaid > 0.15) { net.send({ k: 'h', a: frostOwed, kind: 'frost', q: 1, hp: you.hp, mine: 1, dead: 0, t: net.now() }); frostOwed = 0; frostSaid = clock; }
        if (game.paused) { if (performance.now() - stillSaid >= 1000 / net.rate()) { stillSaid = performance.now(); say(); } }
        else if (clock - stateSaid >= 1 / net.rate() - 0.004) { stateSaid = clock; say(); }
      }
      hud.update(dt, { you, foe, game, mind, biting: bit, struggle: game.phase === 'fight' ? kit.struggleOf(you) : null, chainsOn: game.phase === 'fight' && kit.chainsWould() });
      you.noDash = Math.max(0, you.noDash - dt); stamina.update(dt);
    },
  };
}
