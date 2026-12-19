import {pieceMatrix} from './physics/debris.js';
import {fitPlane} from './meadow/fracture-math.js';
// A thing to break: a ruined watchtower and a length of wall, of dressed stone, every block a rigid body welded to
// the blocks it touches (Patch's destruction block: three-avbd by Steven Bobyn, MIT, and Timberfall's builder).
//
// The physics runs on a graphics device of its own (WebGPU compute), apart from the meadow's renderer (WebGL): it
// draws nothing. Every frame the blocks' poses are read back and the meadow draws them itself, as it paints
// everything else, so they take its sun, its shade, its haze and the light of its fires. Where there is no WebGPU
// there is no ruin, and the meadow is as it was.
//
// The physics has z up and its own origin at the foot of the tower: `toPhys` and the mesh's base matrix go between.
import * as THREE from 'three';
import { World } from 'three-avbd';
import { shadowed } from './air.js';
import { conj, qmul, rotate } from './physics/builder.ts';
import { ARENA, WEDGE, plan } from './structures.js';
import { DT, GRAVITY, GROUND_GROUP, ITERATIONS, Structure } from './physics/structure.ts';
import { MATS } from './physics/materials.ts';

const sleep = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

/** What each piece is painted as, and its colour: 0 stone, 1 timber, 2 plaster, 3 tile (8 the same, lying the other way), 4 boards, 5 brick, 6 paving, 7 hay, 9 cloth. */
function lookOf(p) {
  const r = p.role.replace(/-(root|top|lump)$/, ''), m = p.mat;
  if (m === 'earth') return [r === 'sod' ? 11 : 12, '#80603f'];
  if (r === 'paving') return [6, '#b7ab96'];
  if (r === 'footing') return [0, '#8d877b'];
  if (r === 'pillar') return [0, '#7d6c58'];
  if (m === 'stone') return [0, { fieldstone: '#9a9488', kerb: '#9a9488', base: '#958e80', band: '#8f897c', quoin: '#d8cfb9', ashlar: '#cdc3ac', drum: '#d2c8b1', foot: '#c3b9a2', cap: '#8f8a80', shaft: '#cfc6b0', voussoir: '#b7ae9b', boulder: '#cdc5b2' }[r] ?? '#b3a995'];
  if (m === 'timber') return [1, r === 'spar' || r === 'pole' ? '#6f5236' : '#553a26'];
  if (m === 'plaster') return [2, '#ece2c8'];
  if (m === 'tile') return [r.endsWith('-x') ? 8 : 3, r === 'ridge' ? '#9c4a2b' : '#c2643a'];
  if (m === 'brick') return [5, '#a45840'];
  if (r === 'pane') return [10, '#ffc66a'];
  if (r === 'sail' || r === 'sack') return [9, r === 'sack' ? '#d9cfb4' : '#efe6cf'];
  if (r === 'banner') return [9, '#b8322a'];
  if (r === 'hay') return [7, '#d8b85a'];
  return [4, { crate: '#b98a52', barrel: '#75502f', door: '#5f4128', shutter: '#3f6f60', floor: '#9c774a', cladding: '#8a6844' }[r] ?? '#8a6844'];
}

export async function createRuin({ air, meadow, scene, fx, say, turn, slowCard = 1, share0 = 2, rung0 = 0, still = false }) {
  // (`still`, in a duel: the arena's stones stand, drawn and in the way, and never move or break, for every player,
  // with or without WebGPU, so that the map is the same on both screens. There is no physics then at all. Elsewhere,
  // without WebGPU, there is nothing: the spells that break things need the physics.)
  const ctx = meadow.vale;
  const device = still && ARENA && !ctx ? null : await deviceFor(globalThis.navigator?.gpu);
  if (!device && (ctx || !(still && ARENA))) {
    if (ctx) ctx.nativeError = 'No compatible WebGPU device for the rigid-body solver';
    return null;
  }
  const options = { air, meadow, scene, fx, say, turn, slowCard, share0, rung0, device };
  if (!ctx) return build(options);
  const callbacks = { onDig: meadow.onDig, onDigSoon: meadow.onDigSoon, onCap: meadow.onCap };
  let native;
  try {
    const { prepareNativePlan, startNative } = await import('./vale/native-ruin.js');
    say?.('Welding the river towns');
    await turn?.();
    native = prepareNativePlan(ctx);
    return await build({ ...options, native, startNative });
  } catch (error) {
    ctx.nativeError = error?.message ?? String(error);
    console.error('[Bellwater] Could not initialize native destruction', ctx.nativeBudget, error);
    Object.assign(meadow, callbacks);
    try { native?.detach?.(); }
    catch (cleanup) { console.warn('[Bellwater] Native renderer cleanup failed', cleanup); }
    device.destroy();
    ctx.vegetation?.useFallback?.();
    return null;
  }
}

/** The graphics device the physics runs on, or null where there is none. */
async function deviceFor(gpu) {
  if (!gpu) return null;
  const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
  if (!adapter) return null;
  const most = 1 << 30;
  const requiredLimits = {
    maxStorageBufferBindingSize: Math.min(most, adapter.limits.maxStorageBufferBindingSize),
    maxBufferSize: Math.min(most, adapter.limits.maxBufferSize),
    maxStorageBuffersPerShaderStage: Math.min(10, adapter.limits.maxStorageBuffersPerShaderStage),
  };
  // (with the card's own clock, where it has one that can be read: it times the physics' steps, below)
  const device = (adapter.features.has('timestamp-query') ? await adapter.requestDevice({ requiredLimits, requiredFeatures: ['timestamp-query'] }).catch(() => null) : null)
    ?? await adapter.requestDevice({ requiredLimits }).catch(() => null);
  return device ?? null;
}

async function build({ air, meadow, scene, fx, say, turn, slowCard, share0, rung0, device, native, startNative }) {
  const still = !device;
  // the physics' measures: x as the meadow's, y the meadow's z the other way about, z up; the same origin
  const ox = 0, oy = 0, oz = 0, toPhys = (p) => [p.x, -p.z, p.y];
  // (still: without its trees, which the meadow goes on drawing and moving by itself)
  const { builder: built, floors } = native ?? plan((x, z) => meadow.ground(x, z), still ? [] : meadow.trees, still ? [] : meadow.parts);
  for (const f of floors) meadow.pave(f);
  const TILES = native?.tileCapacity ?? 2304, MAX = Math.ceil((built.pieces.length + 64 + TILES) / 256) * 256;
  // (still: no physics; the pieces are only drawn, and stand where they were built)
  let world, solver, s;
  async function setup(budget, checkDevice) {
    world = still ? null : await World.create({ device, maxBodies: MAX, gravity: [0, 0, -GRAVITY], iterations: ITERATIONS, dt: DT });
    if (world) world.maxSubsteps = 2;
    // (room for a collapse's contacts up front: grown in doublings while everything comes down, each is a hitch)
    solver = world?.solver;
    if (solver) solver.allocateContacts(Math.max(solver.contactCapacity, budget?.contacts ?? MAX * 40),
      Math.max(solver.pairCapacity, budget?.pairs ?? MAX * 12), Math.max(solver.manifoldCapacity, budget?.manifolds ?? MAX * 8));
    s = still ? { pieces: built.pieces, bodies: [] } : Structure.build(world, built, { strength: 0.6, density: 1, friction: 1 });
    // Settle without breakage before arming the load-dependent welds.
    if (device?.features.has('timestamp-query')) solver.profileNextStep(() => {});
    const began = performance.now();
    for (let guard = 0; !still && !s.settle(6); guard++) {
      if (s.settleError) throw s.settleError;
      if (native) {
        checkDevice();
        if (performance.now() - began > 60000) throw new Error('Timed out settling Bellwater physics at '+Math.round(100 * s.progress)+'%');
      } else if (guard >= 1200) break;
      if (guard % 6 === 0) say?.('Raising the walls');
      await sleep(1);
    }
    if (native && !s.armed) throw s.settleError ?? new Error('Incomplete Bellwater weld settlement');
    // Only Bellwater's live destruction mixes thousands of crater facets
    // with broad terrain slabs. Leave settlement and the Meadow unchanged.
    if (native && solver) {
      solver.denseDebrisGrid = true;
      solver.fuseSparseColors = true;
    }
  }
  if (native) await startNative(native, meadow.vale, device, MAX, setup);
  else await setup();
  // (every weld that has broken, in the order they went: the spell of time makes them again, last first)
  const breaks = s.order;
  // (welds seen broken within two seconds of the meadow being put back, between pieces that are held fast: made again, in `update`)
  const remend = [];
  let putBackAt = -1e9, remended = 0;
  world?.onBreak((joint) => {
    const i = s.markBroken(joint);
    if (i >= 0 && performance.now() - putBackAt < 2000 && heldFast(s.welds[i].a) && heldFast(s.welds[i].b)) { remend.push(i); return; }
    // (a puff of dust where a joint in masonry lets go, now and then)
    if (i < 0 || !fx || Math.random() > 0.3) return;
    const w = s.welds[i], pc = s.pieces[w.a], p = s.position(w.a);
    if (pc.mat === 'stone' || pc.mat === 'brick' || pc.mat === 'plaster') fx.spawn({ kind: 2, x: p[0], y: p[2], z: -p[1], vx: fx.rnd(0.6), vy: 0.5 + Math.random(), vz: fx.rnd(0.6), life: 1.2 + Math.random(), size: [0.3, 1.3], colour: pc.mat === 'brick' ? [0.72, 0.56, 0.48] : [0.8, 0.76, 0.68], alpha: 0.3, drag: 0.8 });
  });
  if (world) {
    world.readbackEvery = 1;
    world.reuseSnapshot = !!air.rift;
  }
  const splinters = (x, y, z, n) => {
    if (!fx) return;
    for (let q = 0; q < n; q++) fx.spawn({ kind: 4, x: x + fx.rnd(0.5), y: y + fx.rnd(0.5), z: z + fx.rnd(0.5), vx: fx.rnd(6), vy: 1 + 5 * Math.random(), vz: fx.rnd(6), life: 1.2 + Math.random(), size: [0.05, 0.12], colour: Math.random() < 0.5 ? [0.85, 0.7, 0.46] : [0.4, 0.26, 0.16], grav: -7, drag: 0.6, rot: Math.random() * 6.283, spin: fx.rnd(14) });
  };

  // --- drawn the meadow's way: every piece a box, painted as what it is made of ---
  const ids = [], terraces = [];
  s.pieces.forEach((p, i) => { if (!p.fixed || p.role === 'tree' || p.role.endsWith('-root')) ids.push(i); else if (p.role === 'paving' || p.role === 'footing') terraces.push(i); });
  const pieceLook = {
    key: 'piece', side: THREE.DoubleSide,
    vertexPars: 'varying vec3 vTrue; flat varying float vRound; flat varying vec3 vAxisW; flat varying vec3 vUpL; attribute float aRound; attribute float aLook; attribute vec3 aTint; attribute vec4 aCut; attribute vec4 aClip; flat varying vec4 vClip; flat varying vec3 vClipN; flat varying vec4 vCut; varying vec3 vLocal; flat varying vec3 vHalf; varying vec3 vNw; flat varying vec3 vNl; varying vec3 vWorld; flat varying vec3 vSeed; flat varying vec3 vTint; flat varying vec2 vLook;',
    vertex: /* glsl */ `#include <begin_vertex>
  if (dot(aClip.xyz, aClip.xyz) > 0.5) transformed *= 0.985;
  vec3 pScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  vLocal = position * pScale; vTrue = position * pScale; vHalf = pScale * 0.5; vNl = normal; vTint = aTint;
  vRound = aRound; vAxisW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * vec3(1.0, 0.0, 0.0)); vUpL = normalize((vec3(0.0, 1.0, 0.0) * (mat3(modelMatrix) * mat3(instanceMatrix))) / pScale); vCut = aCut; vClip = aClip; vClipN = mat3(modelMatrix) * mat3(instanceMatrix) * (-aClip.xyz / pScale);
  vNw = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * (normal / pScale));
  vWorld = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
  // (which way is down a slab of roof: its tiles overlap that way)
  vec3 pSlope = mat3(modelMatrix) * mat3(instanceMatrix) * (aLook > 7.5 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0));
  vLook = vec2(aLook, pSlope.y < 0.0 ? 1.0 : -1.0);
  float pId = float(gl_InstanceID) + aLook * 31.0; vSeed = fract(sin(vec3(pId * 12.9898, pId * 78.233, pId * 37.719)) * 43758.5453);
  if (aRound > 0.5 && aRound < 6.5) transformed *= 0.0;`,
    fragmentPars: 'varying vec3 vTrue; flat varying float vRound; flat varying vec3 vAxisW; flat varying vec3 vUpL; flat varying vec4 vClip; flat varying vec3 vClipN; flat varying vec4 vCut; varying vec3 vLocal; flat varying vec3 vHalf; varying vec3 vNw; flat varying vec3 vNl; varying vec3 vWorld; flat varying vec3 vSeed; flat varying vec3 vTint; flat varying vec2 vLook;\nfloat pHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    fragment: /* glsl */ `
  // (a piece the Cleave passed through is drawn only on its own side of the cut, and the cut is closed: what is seen
  // of its far faces through the opening is drawn as the flat face of the cut. For a box that is exactly the face.)
  bool pClipped = dot(vClip.xyz, vClip.xyz) > 0.5;
  if (pClipped ? dot(vClip.xyz, vTrue) < vClip.w : !gl_FrontFacing) discard;
  bool pCap = pClipped && !gl_FrontFacing;
  vec3 pN = pCap ? normalize(vClipN) : normalize(vNw), nl = abs(vNl);
  // the two ways across the face that is seen, in the piece's own measure (m); how near its edge; its long way, and the way across that
  vec2 uv = nl.x > 0.5 ? vLocal.yz : nl.y > 0.5 ? vLocal.xz : vLocal.xy;
  vec3 pE = vHalf - abs(vLocal);
  float pEdge = max(min(pE.x, pE.y), min(max(pE.x, pE.y), pE.z)), look = vLook.x;
  vec3 pLong = vHalf.x >= vHalf.y && vHalf.x >= vHalf.z ? vec3(1.0, 0.0, 0.0) : vHalf.y >= vHalf.z ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
  float along = dot(vLocal, pLong), across = dot(vLocal, max(vec3(1.0) - pLong - vec3(greaterThan(nl, vec3(0.5))), 0.0));
  vec3 pAlb = vTint * (0.9 + 0.2 * vSeed.y);
  float grey = 1.0, glow = 0.0;
  // how far above the ground this is: the foot of a wall is damp, and green
  float pUp = vWorld.y - texture2D(tHeight, mapUv(vWorld.xz)).r, damp = 1.0 - smoothstep(0.0, 1.5, pUp + (aNoise(vWorld.xz * 1.7 + vWorld.y) - 0.5) * 0.9);
  if (look > 10.5) {
    // earth broken out of the meadow: clods all through, a darker line of topsoil under the face that was uppermost,
    // and on a sod that face still has its turf, the green of the meadow where it lies
    pAlb = vTint * (0.78 + 0.4 * smoothstep(0.25, 0.75, aNoise3(vLocal * 3.2 + vSeed * 20.0))) * (0.9 + 0.2 * vSeed.x);
    float eTop = vHalf.z - vLocal.z + (aNoise(uv * 4.0 + vSeed.xy * 9.0) - 0.5) * 0.07;
    if (look < 11.5) {
      pAlb = mix(vec3(0.045, 0.028, 0.016), pAlb, smoothstep(0.07, 0.15, eTop));
      vec3 eRoot, eTip; meadow(vWorld.xz, eRoot, eTip);
      if (vNl.z > 0.5 && !pCap) pAlb = mix(eRoot * 1.5, eTip * 0.72, smoothstep(0.25, 0.75, aNoise(vLocal.xy * 6.0 + vSeed.xy * 30.0))) * (1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.06, pEdge)));
    }
    grey = 0.0;
  } else if (look > 9.5) {
    // a window with a light behind it: warm, brightest at its middle, crossed by its leading
    vec2 g = uv * vec2(7.0, 5.0); float lead = (1.0 - smoothstep(0.0, 0.07, min(fract(g.x), 1.0 - fract(g.x)))) + (1.0 - smoothstep(0.0, 0.07, min(fract(g.y), 1.0 - fract(g.y))));
    pAlb = vTint * 0.5; glow = (1.25 - 0.5 * length(uv * vec2(1.6, 3.0))) * (1.0 - 0.6 * min(lead, 1.0));
  } else if (look < 0.5) {
    // dressed stone: each its own shade, a few broad strokes across its face, worn darker along its edges, moss on what faces the sky
    pAlb = vTint * mix(0.78, 1.08, vSeed.x) * (0.9 + 0.2 * smoothstep(0.35, 0.65, aNoise(vec2(dot(vLocal, vec3(1.3, 1.1, 0.25)) * 2.4 + vSeed.z * 20.0, vLocal.z * 4.0 + vSeed.x * 9.0))));
    pAlb *= 0.9 + 0.1 * smoothstep(0.3, 0.7, aNoise(vWorld.xz * 2.5 + vWorld.y * 0.7));
    pAlb *= 1.0 - 0.42 * (1.0 - smoothstep(0.0, 0.045, pEdge));
    float pMoss = smoothstep(0.55, 0.9, pN.y) * smoothstep(0.42, 0.7, aNoise3(vWorld * 1.6 + vSeed.z * 5.0));
    pAlb = mix(pAlb, mix(uG4, uG2, aNoise3(vWorld * 3.0)) * 0.8, pMoss * 0.7);
    pAlb = mix(pAlb * (1.0 - 0.28 * damp), mix(uG4, uG2, 0.4) * 0.7, damp * smoothstep(0.35, 0.7, aNoise3(vWorld * 2.3 + 9.0)) * 0.6);
  } else if (look < 1.5) {
    // timber: its grain runs along it, dark in the furrow and pale beside it; darker at its edges
    float g = sin(across * 75.0 + sin(along * 5.0 + vSeed.x * 20.0) * 1.6 + vSeed.z * 30.0), furrow = smoothstep(0.7, 0.95, g);
    pAlb = mix(pAlb, vTint * 0.5, furrow * 0.7) + vTint * 0.2 * smoothstep(0.3, 0.7, g) * (1.0 - furrow);
    pAlb *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.025, pEdge));
    grey = 0.0;
  } else if (look < 2.5) {
    // plaster: limewash, laid on in broad strokes, a little stained toward the foot of each panel
    pAlb *= 0.92 + 0.1 * smoothstep(0.3, 0.7, aNoise(uv * 1.7 + vSeed.xy * 30.0));
    pAlb *= 0.9 + 0.1 * smoothstep(-0.9, 0.6, vLocal.z / max(vHalf.z, 0.01));
    pAlb *= 1.0 - 0.16 * (1.0 - smoothstep(0.0, 0.03, pEdge));
    pAlb = mix(pAlb, pAlb * vec3(0.78, 0.8, 0.7), damp * 0.7);
    grey = 0.3;
  } else if (look < 3.5 || look > 7.5 && look < 8.5) {
    // tiles: in rows down the slope, each row half a tile along from the last; every tile its own red, its foot rounded and in the shadow of the row above
    vec2 t = look > 7.5 ? vLocal.yx : vLocal.xy; float hs = look > 7.5 ? vHalf.x : vHalf.y;
    if (nl.z > 0.5 && hs > 0.3) {
      float row = (t.y * vLook.y + hs) / 0.3404, id = floor(row), fr = fract(row), col = t.x / 0.27 + 0.5 * mod(id, 2.0) + vSeed.x, fc = fract(col);
      pAlb = vTint * (0.78 + 0.42 * pHash(vec2(id + vSeed.y * 40.0, floor(col))));
      pAlb *= 1.0 - 0.5 * smoothstep(0.76, 0.9, fr + 0.17 * pow(abs(fc - 0.5) * 2.0, 2.0));
      pAlb *= 1.0 - 0.28 * (1.0 - smoothstep(0.0, 0.06, min(fc, 1.0 - fc))) * (1.0 - smoothstep(0.7, 0.9, fr));
      pAlb *= 1.0 + 0.16 * smoothstep(0.3, 0.0, fr);
    } else pAlb *= 0.8;
    grey = 0.0;
  } else if (look < 4.5) {
    // boards: planks side by side along its length, a dark line between them
    float pl = across / 0.2 + vSeed.x * 3.0, fp = fract(pl);
    pAlb *= 0.84 + 0.3 * pHash(vec2(floor(pl), vSeed.z * 50.0));
    pAlb *= 1.0 - 0.4 * (1.0 - smoothstep(0.0, 0.07, min(fp, 1.0 - fp)));
    pAlb *= 0.94 + 0.08 * sin(across * 140.0 + sin(along * 4.0) * 2.0);
    pAlb *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.02, pEdge));
    grey = 0.0;
  } else if (look < 5.5) {
    // brick, in bond, with its mortar
    float row = uv.y / 0.1 + 50.0, bx = uv.x / 0.27 + 0.5 * mod(floor(row), 2.0) + 20.0, fy = fract(row), fx2 = fract(bx);
    float mortar = 1.0 - smoothstep(0.06, 0.14, min(fy, 1.0 - fy)) * smoothstep(0.02, 0.06, min(fx2, 1.0 - fx2));
    pAlb = mix(vTint * (0.74 + 0.5 * pHash(vec2(floor(row), floor(bx)))), vec3(0.74, 0.7, 0.62), mortar * 0.85) * (1.0 - 0.25 * damp);
  } else if (look < 6.5) {
    // a terrace: flagstones on top, each its own grey and none square with the next; coursed stone down its sides
    vec2 c = nl.z > 0.5 ? uv / 0.95 : uv / vec2(0.9, 0.42); float row = floor(c.y); c.x += 0.5 * mod(row, 2.0) + 0.37 * pHash(vec2(row, 3.0));
    vec2 f = fract(c); float joint = min(min(f.x, 1.0 - f.x) * (nl.z > 0.5 ? 0.95 : 0.9), min(f.y, 1.0 - f.y) * (nl.z > 0.5 ? 0.95 : 0.42));
    pAlb = vTint * (0.8 + 0.34 * pHash(floor(c) + 7.0)) * (0.94 + 0.1 * smoothstep(0.3, 0.7, aNoise(vWorld.xz * 2.1)));
    pAlb *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 0.045, joint));
    pAlb = mix(pAlb, mix(uG4, uG2, 0.6) * 0.75, (1.0 - smoothstep(0.0, 0.03, joint)) * smoothstep(0.45, 0.6, aNoise(vWorld.xz * 0.9 + 5.0)) * 0.8 * step(0.5, nl.z));
  } else if (look < 7.5) {
    // hay: straw laid all one way, and the cord round the bale
    pAlb *= 0.8 + 0.4 * aNoise(vec2(across * 55.0, along * 2.5 + vSeed.x * 9.0));
    pAlb *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.02, abs(abs(along) - vHalf.y * 0.5)));
    grey = 0.0;
  } else {
    // cloth: plain, in soft folds
    pAlb *= 0.9 + 0.12 * sin(uv.x * 7.0 + vSeed.x * 6.0 + sin(uv.y * 3.0) * 1.2);
    grey = 0.0;
  }
  // (the face of a cut: the stuff of the piece, fresh, with none of its outside's weather or pattern)
  if (pCap) { pAlb = vTint * (look > 0.5 && look < 1.5 || look > 3.5 && look < 4.5 ? 1.3 : 1.1) * (0.93 + 0.12 * aNoise(vWorld.xz * 3.0 + vWorld.y * 2.0)); glow = 0.0; }
  float pL = smoothstep(-0.05, 0.5, dot(pN, uSun)) * outgoingLight.g;
  // (in shade stone is grey with a little of the sky in it; wood and tile keep more of the sky's blue; all take some warmth up from the grass)
  vec3 pSky = mix(uSkyCol, vec3(dot(uSkyCol, vec3(0.3333))), 0.6 * grey);
  vec3 pC = pAlb * (uSunCol * pL + pSky * (0.7 + 0.5 * (pN.y * 0.5 + 0.5)) + vec3(0.07, 0.09, 0.03) * (1.0 - pN.y) * 0.8);
  pC += pAlb * lamps(vWorld) * (0.4 + 0.6 * max(dot(pN, normalize(uLamp[0].xyz - vWorld)), 0.0));
  pC += vec3(1.9, 1.05, 0.42) * glow;
  // (the line of light where the cut was: it stands only while what was cut hangs over it, and is gone before that comes down through it)
  pC += cutSeam(vWorld);
  // (a face the Cleave cut glows hot, and cools: it goes with the piece, wherever it is thrown)
  if (dot(vCut.xyz, vCut.xyz) > 0.5) { float cf = (pCap ? 1.0 : pClipped ? 0.0 : smoothstep(0.5, 0.92, dot(vNl, vCut.xyz))) * exp(-max(uNow - vCut.w, 0.0) / 1.4); pC += mix(vec3(2.6, 0.75, 0.12), vec3(3.4, 2.4, 0.9), pCap ? 0.8 : smoothstep(0.0, 0.035, pEdge)) * cf; }
  gl_FragColor = vec4(air(pC, vWorld), 1.0);`,
  };
  // (in a fight's place what stands has stood long: more moss on it, on its sides as well as on what faces up)
  if (ARENA) pieceLook.fragment = pieceLook.fragment.replace('dot(pN, uSun)) * outgoingLight.g;', 'dot(pN, uSun)) * (pCap ? 1.0 : outgoingLight.g);').replace('    pAlb *= 1.0 - 0.42 * (1.0 - smoothstep(0.0, 0.045, pEdge));', '').replace('    float pMoss = smoothstep(0.55, 0.9, pN.y) * smoothstep(0.42, 0.7, aNoise3(vWorld * 1.6 + vSeed.z * 5.0));', '').replace('    pAlb = mix(pAlb, mix(uG4, uG2, aNoise3(vWorld * 3.0)) * 0.8, pMoss * 0.7);', '').replace('    pAlb = mix(pAlb * (1.0 - 0.28 * damp), mix(uG4, uG2, 0.4) * 0.7, damp * smoothstep(0.35, 0.7, aNoise3(vWorld * 2.3 + 9.0)) * 0.6);', `    // (a fight's place: stone long left. A drum is fluted, with a dark joint and a chipped lip where it meets the next
    // and streaks of weather down it; a block is cracked and worn at its edges; a boulder has a tone to each face. Moss,
    // in hard-edged clumps of two greens: on what faces the sky, over the edge under it, down in streaks, at the foot.)
    float aUpE = dot(vHalf, abs(vUpL)), aHgt = dot(vLocal, vUpL);
    float aFringe = (vRound < 0.5 || vRound > 2.5 && vRound < 5.5 ? 1.0 : 0.0) * smoothstep(aUpE - 0.22 - 0.3 * aNoise3(vWorld * 1.3), aUpE - 0.03, aHgt);
    vec3 aN = pN;
    if (vRound > 0.5 && vRound < 1.5 || vRound > 5.5 && vRound < 6.5) {
      if (!pCap && abs(vNl.x) < 0.5) {
        float aTh = atan(vLocal.z, vLocal.y), aFl = cos(aTh * 14.0);
        pAlb *= mix(0.8, 1.04, smoothstep(-0.8, 0.4, aFl));
        aN = normalize(pN + normalize(cross(vAxisW, pN)) * 0.45 * sin(aTh * 14.0));
        float aJ = vHalf.x - abs(vLocal.x);
        pAlb *= 1.0 - 0.6 * (1.0 - smoothstep(0.0, 0.03, aJ));
        pAlb *= 1.0 + 0.12 * (smoothstep(0.03, 0.06, aJ) - smoothstep(0.06, 0.15, aJ));
        pAlb *= 0.9 + 0.14 * smoothstep(0.3, 0.7, aNoise(vec2(aTh * 2.5 + vSeed.x * 9.0, vWorld.y * 0.22)));
      } else if (!pCap) pAlb *= 0.9;
    } else if (vRound > 1.5 && (vRound < 2.5 || vRound > 3.5) && vRound < 5.5) {
      pAlb *= 0.9 + 0.16 * pHash(floor(vNl.xy * 3.0 + vNl.z * 7.0) + floor(vSeed.xy * 13.0));
      pAlb *= 0.9 + 0.2 * smoothstep(0.3, 0.7, aNoise3(vWorld * 0.55 + vSeed.x * 3.0));
    } else {
      pAlb *= 1.0 - 0.42 * (1.0 - smoothstep(0.0, 0.05, pEdge));
      pAlb *= 1.0 + 0.1 * (smoothstep(0.05, 0.09, pEdge) - smoothstep(0.09, 0.2, pEdge));
      float aCr = abs(aNoise(uv * 0.9 + vSeed.xy * 17.0) - 0.5);
      pAlb *= 1.0 - 0.32 * (1.0 - smoothstep(0.0, 0.012, aCr)) * step(0.4, aNoise(uv * 0.4 + vSeed.yz * 5.0));
      // (and tooled: the marks of the chisel across each face, a little pitting; what faces down is in its own shade)
      pAlb *= 0.93 + 0.09 * smoothstep(0.35, 0.65, aNoise(vec2(dot(uv, vec2(0.5, 0.87)) * 26.0, dot(uv, vec2(0.87, -0.5)) * 2.2) + vSeed.xy * 31.0));
      pAlb *= 1.0 - 0.16 * smoothstep(0.62, 0.74, aNoise(uv * 5.5 + vSeed.zx * 23.0));
      pAlb *= mix(0.74, 1.0, smoothstep(-0.7, 0.15, pN.y));
      // (an arch's stone: on its faces, the inner band set back a step, a line of shade under the step, a fine line near the outside)
      if (vRound > 2.5 && !pCap && abs(vNl.z) > 0.5) { float aR = vLocal.y / vHalf.y; pAlb *= mix(0.8, 1.0, smoothstep(-0.2, -0.14, aR)); pAlb *= 1.0 - 0.5 * (smoothstep(-0.24, -0.2, aR) - smoothstep(-0.17, -0.12, aR)); pAlb *= 1.0 - 0.22 * (smoothstep(0.5, 0.54, aR) - smoothstep(0.56, 0.6, aR)); }
    }
    float aM = max(smoothstep(0.45, 0.8, pN.y) * smoothstep(0.4, 0.56, aNoise3(vWorld * 1.4 + vSeed.z * 5.0)), aFringe * smoothstep(0.46, 0.6, aNoise3(vWorld * 2.1 + 7.0)));
    aM = max(aM, 0.8 * smoothstep(0.66, 0.75, aNoise(vec2(dot(vWorld.xz, vec2(0.7, 0.71)) * 1.6 + vSeed.x * 20.0, vWorld.y * 0.16))) * smoothstep(0.5, 0.64, aNoise3(vWorld * 0.3 + 3.0)));
    aM = max(aM, damp * smoothstep(0.42, 0.6, aNoise3(vWorld * 2.3 + 9.0)));
    // (a column's highest drum: the moss hangs down it from the cap, further here and less there, hard-edged)
    if (vRound > 5.5 && vRound < 6.5 && abs(vNl.x) < 0.5) { float aTh2 = atan(vLocal.z, vLocal.y), aD = (vHalf.x - vLocal.x) / (2.0 * vHalf.x), aHang = aNoise(vec2(cos(aTh2), sin(aTh2)) * 2.4 + vSeed.xy * 7.0); aM = max(aM, 1.0 - smoothstep(0.0, 0.05, aD - (1.3 * aHang - 0.25) * (0.75 + 0.5 * aNoise(vec2(aTh2 * 9.0, vSeed.z * 5.0))))); }
    if (vRound > 3.5 && vRound < 5.5) { float aD = (vHalf.x - vLocal.x) / (2.0 * vHalf.x); aM = max(aM, 1.0 - smoothstep(0.0, 0.04, aD - (0.42 * aNoise3(vWorld * 1.1 + vSeed.y * 9.0) - 0.07))); }
    aM = pCap || vRound > 6.5 ? 0.0 : smoothstep(0.45, 0.6, aM);
    pAlb = mix(pAlb * (1.0 - 0.2 * damp), mix(vec3(0.15, 0.23, 0.07), vec3(0.31, 0.41, 0.12), smoothstep(0.4, 0.6, aNoise3(vWorld * 3.5 + 1.0))), aM * 0.9);
    pN = aN;`);
  // A column's drums are round. The physics has each as a block; it is drawn as a drum: a twin of the pieces' mesh,
  // of drums in place of boxes, in the same places, with the same cuts. `aRound` says which a piece is: the boxes'
  // mesh draws nothing for a round one, and the drums' mesh nothing for a square one.
  const material = shadowed(air, pieceLook), roundMat = native ? null : shadowed(air, { ...pieceLook, key: 'piece-round', vertex: pieceLook.vertex.replace('if (aRound > 0.5 && aRound < 6.5)', 'if (abs(aRound - 1.0) > 0.5 && abs(aRound - 6.0) > 0.5)') }), rockMat = native ? null : shadowed(air, { ...pieceLook, key: 'piece-rock', vertexPars: pieceLook.vertexPars + ' attribute float aShape;', vertex: pieceLook.vertex.replace('if (aRound > 0.5 && aRound < 6.5)', 'if (abs(aRound - aShape) > 0.5)') }), wedgeMat = native ? null : shadowed(air, { ...pieceLook, key: 'piece-wedge', vertex: pieceLook.vertex.replace('if (aRound > 0.5 && aRound < 6.5)', 'if (aRound < 2.5 || aRound > 3.5)').replace('vLocal = position * pScale;', `vLocal = position * pScale; vLocal.x /= 0.985 * (position.y > 0.0 ? ${WEDGE.toFixed(4)} : 1.0);`) });
  const dress = (mesh, list, spare = 0) => {
    const n = list.length + spare, look = new Float32Array(n), tint = new Float32Array(n * 3), c = new THREE.Color();
    list.forEach((i, k) => { const [l, hex] = lookOf(s.pieces[i]); look[k] = l; c.set(hex); const v = 0.92 + 0.16 * (s.pieces[i].shade || 0.5); tint.set([c.r * v, c.g * v, c.b * v], k * 3); });
    mesh.geometry.setAttribute('aLook', new THREE.InstancedBufferAttribute(look, 1)); mesh.geometry.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 3));
    const round = new Float32Array(n); list.forEach((i, k) => { const role = s.pieces[i].role, r = role.replace(/-(root|top|lump)$/, ''); round[k] = r === 'pillar' ? 7 : r === 'shaft' ? (role.endsWith('-top') ? 6 : 1) : r === 'voussoir' ? 3 : r !== 'boulder' ? 0 : role.endsWith('-top') ? 4 : role.endsWith('-lump') ? 5 : 2; });
    mesh.geometry.setAttribute('aRound', new THREE.InstancedBufferAttribute(round, 1));
    mesh.geometry.setAttribute('aCut', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4));
    mesh.geometry.setAttribute('aClip', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4));
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
    if (!native) scene.add(mesh);
    return mesh;
  };
  // (a piece the Cleave passes through is shown as two: itself, on the side its middle is on, and its other half,
  // which is only drawn (HALVES of them at most, after the pieces), and goes wherever a piece on that side goes)
  const HALVES = 1600, halves = [];
  // (what a walker is stopped by though it is turned: ruin.block)
  const turnedRoles = new Set(['shaft', 'voussoir', 'boulder', 'ashlar', 'pillar']), TQ = new THREE.Quaternion(), TL = new THREE.Vector3(), TW = new THREE.Vector3();
  const mesh = dress(new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, ids.length + HALVES), ids, HALVES);
  mesh.count = ids.length;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // (the drums: lying along each piece's own long way, x; their shadows are the boxes')
  const roundGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 18).rotateZ(Math.PI / 2);
  for (const a of ['aLook', 'aTint', 'aCut', 'aClip', 'aRound']) roundGeo.setAttribute(a, mesh.geometry.attributes[a]);
  const rounds = native ? mesh : new THREE.InstancedMesh(roundGeo, roundMat, ids.length + HALVES);
  if (!native) { rounds.instanceMatrix = mesh.instanceMatrix; rounds.count = mesh.count; rounds.receiveShadow = true; rounds.frustumCulled = false; scene.add(rounds); }
  // (and boulders are slabs of rock with their long corners struck off, each corner by its own amount: a length of
  // one (shape 2), its top, struck off at the far end as well (4), and a lump, struck off at both (5). Each lies
  // within its block: where a length meets the next their outlines are the same, so a slab is one stone to look at.)
  const prism = (shape, lo, hi) => {
    if (native) return mesh;
    const A = [0.2, 0.15, 0.25, 0.17, 0.22, 0.14, 0.18, 0.24], B = 0.26;
    const poly = [[0.5, -0.5 + A[0]], [0.5, 0.5 - A[1]], [0.5 - A[2], 0.5], [-0.5 + A[3], 0.5], [-0.5, 0.5 - A[4]], [-0.5, -0.5 + A[5]], [-0.5 + A[6], -0.5], [0.5 - A[7], -0.5]];
    const rings = [];
    if (lo) rings.push([-0.5, 0.58, 0.05, -0.04]);
    rings.push([lo ? -0.5 + B : -0.5, 1, 0, 0], [hi ? 0.5 - B : 0.5, 1, 0, 0]);
    if (hi) rings.push([0.5, 0.58, -0.06, 0.05]);
    const pt = (R, i) => [R[0], poly[i][0] * R[1] + R[2], poly[i][1] * R[1] + R[3]], vs = [], tri = (a, b, c) => vs.push(...a, ...b, ...c);
    for (let q = 0; q + 1 < rings.length; q++) for (let i = 0; i < 8; i++) { const k = (i + 1) % 8, a = pt(rings[q], i), b = pt(rings[q], k), c = pt(rings[q + 1], k), d = pt(rings[q + 1], i); tri(a, b, c); tri(a, c, d); }
    const R0 = rings[0], R1 = rings[rings.length - 1];
    for (let i = 0; i < 8; i++) { const k = (i + 1) % 8; tri([R0[0], R0[2], R0[3]], pt(R0, k), pt(R0, i)); tri([R1[0], R1[2], R1[3]], pt(R1, i), pt(R1, k)); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(vs, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((vs.length / 3) * 2), 2));
    g.setAttribute('aShape', new THREE.Float32BufferAttribute(new Float32Array(vs.length / 3).fill(shape), 1));
    g.computeVertexNormals();
    for (const a of ['aLook', 'aTint', 'aCut', 'aClip', 'aRound']) g.setAttribute(a, mesh.geometry.attributes[a]);
    const im = new THREE.InstancedMesh(g, rockMat, ids.length + HALVES);
    im.instanceMatrix = mesh.instanceMatrix; im.count = mesh.count; im.receiveShadow = true; im.frustumCulled = false; scene.add(im);
    return im;
  };
  const lumps = prism(2, false, false), lumpTops = prism(4, false, true), lumpAll = prism(5, true, true);
  // (and an arch's stones are wedges: a box, widened toward its outer edge, y, by WEDGE, and a hair short of its neighbours)
  const wedgeGeo = new THREE.BoxGeometry(1, 1, 1);
  { const q = wedgeGeo.attributes.position; for (let i = 0; i < q.count; i++) q.setX(i, q.getX(i) * 0.985 * (q.getY(i) > 0 ? WEDGE : 1)); wedgeGeo.computeVertexNormals(); }
  for (const a of ['aLook', 'aTint', 'aCut', 'aClip', 'aRound']) wedgeGeo.setAttribute(a, mesh.geometry.attributes[a]);
  const wedges = native ? mesh : new THREE.InstancedMesh(wedgeGeo, wedgeMat, ids.length + HALVES);
  if (!native) { wedges.instanceMatrix = mesh.instanceMatrix; wedges.count = mesh.count; wedges.receiveShadow = true; wedges.frustumCulled = false; scene.add(wedges); }
  const base = new THREE.Matrix4().makeRotationX(-Math.PI / 2), m = new THREE.Matrix4();
  const P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), inv = new THREE.Quaternion(), loc = new THREE.Vector3(), dl = new THREE.Vector3();
  // the terraces they stand on do not move: set once
  const ground = terraces.length ? dress(new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, terraces.length), terraces) : null;
  terraces.forEach((i, k) => { const pc = s.pieces[i]; ground.setMatrixAt(k, m.compose(P.set(...pc.pos), Q.set(0, 0, 0, 1), S.set(...pc.size)).premultiply(base)); });
  // (each piece's pose as last read, kept for aiming and for what a spell reaches)
  const pos = new Float32Array(ids.length * 3), rot = new Float32Array(ids.length * 4);
  // (pieces a spell has taken: carried by hand, out of the physics, until it lets them go)
  const cap = new Array(ids.length).fill(null);
  /** Keeps a walker at f out of the pieces that stand in the way (`partOf`: those that are a tree's, which do not). */
  function blockIn(f, partOf, list = null) {
    const r = 0.3;
    // (`at`: where it is and how it is turned, if not as the piece itself is: a cut stone's other half, carried by
    // a neighbour. `clip`: the cut, in its own frame: nothing stops them on the side of it that was cut away.)
    const TURNED = turnedRoles, turned = (k, pc, f, r, at = null, clip = null) => {
      const px = at ? at[0] : pos[k * 3], py = at ? at[1] : pos[k * 3 + 1], pz = at ? at[2] : pos[k * 3 + 2], reach = Math.hypot(pc.size[0], pc.size[1], pc.size[2]) / 2 + r + 0.1;
      if (Math.abs(f.x - px) > reach || Math.abs(-f.z - py) > reach) return;
      // (a village's: only where it was built. A fight's great stones: wherever they lie, as they lie.)
      if (!ARENA && Math.abs(px - pc.pos[0]) + Math.abs(py - pc.pos[1]) + Math.abs(pz - pc.pos[2]) > 0.15) return;
      const q = at ? at[3] : ARENA ? [rot[k * 4], rot[k * 4 + 1], rot[k * 4 + 2], rot[k * 4 + 3]] : pc.rot, hx = pc.size[0] / 2, hy = pc.size[1] / 2, hz = pc.size[2] / 2, round = pc.role.replace(/-(root|top|lump)$/, '') === 'shaft';
      // (their body at three heights: each, in the piece's own frame; pushed out the nearest way, along the ground)
      for (const up of [0.5, 1.0, 1.5]) {
        TQ.set(q[0], q[1], q[2], q[3]); TL.set(f.x - px, -f.z - py, f.y + up - pz).applyQuaternion(TQ.invert());
        if (clip && clip[0] * TL.x + clip[1] * TL.y + clip[2] * TL.z < clip[3] - r) continue;
        let out = null, deep = 0;
        if (round) { const d = Math.hypot(TL.y, TL.z); if (Math.abs(TL.x) < hx + r && d < hy + r && d > 1e-4) { const side = hy + r - d, end = hx + r - Math.abs(TL.x); if (side < end) { out = TW.set(0, TL.y / d, TL.z / d); deep = side; } else { out = TW.set(Math.sign(TL.x) || 1, 0, 0); deep = end; } } }
        else if (Math.abs(TL.x) < hx + r && Math.abs(TL.y) < hy + r && Math.abs(TL.z) < hz + r) { const ex = hx + r - Math.abs(TL.x), ey = hy + r - Math.abs(TL.y), ez = hz + r - Math.abs(TL.z); if (ex <= ey && ex <= ez) { out = TW.set(Math.sign(TL.x) || 1, 0, 0); deep = ex; } else if (ey <= ez) { out = TW.set(0, Math.sign(TL.y) || 1, 0); deep = ey; } else { out = TW.set(0, 0, Math.sign(TL.z) || 1); deep = ez; } }
        if (!out) continue;
        TQ.set(q[0], q[1], q[2], q[3]); out.applyQuaternion(TQ);
        // (the way out, laid along the ground: a face that leans is left the long way round, but never by more than a stride)
        const flat = Math.hypot(out.x, out.y);
        if (flat < 0.25) { const ax = f.x - px, ay = -f.z - py, al = Math.hypot(ax, ay) || 1; f.x += (ax / al) * Math.min(deep, 0.3); f.z -= (ay / al) * Math.min(deep, 0.3); }
        else { const push = Math.min(deep / flat, 0.6); f.x += (out.x / flat) * push; f.z -= (out.y / flat) * push; }
      }
    };
    const CA = mesh.geometry.attributes.aClip, clipOf = (g) => (CA.getX(g) ** 2 + CA.getY(g) ** 2 + CA.getZ(g) ** 2 > 0.5 ? [CA.getX(g), CA.getY(g), CA.getZ(g), CA.getW(g)] : null);
    // (a cut stone's other half: where the piece that carries it has taken it)
    if (ARENA) for (let i = 0; i < halves.length; i++) {
      const h = halves[i], pc = s.pieces[ids[h.src]];
      if (!pc.manual || !TURNED.has(pc.role.replace(/-(root|top|lump)$/, ''))) continue;
      let at;
      if (h.host < 0) at = [h.rp[0], h.rp[1], h.rp[2], h.rq];
      else { const a = h.host * 3, b = h.host * 4; TQ.set(rot[b], rot[b + 1], rot[b + 2], rot[b + 3]); TL.set(h.rp[0], h.rp[1], h.rp[2]).applyQuaternion(TQ); const hq2 = new THREE.Quaternion(h.rq[0], h.rq[1], h.rq[2], h.rq[3]).premultiply(TQ); at = [TL.x + pos[a], TL.y + pos[a + 1], TL.z + pos[a + 2], [hq2.x, hq2.y, hq2.z, hq2.w]]; }
      turned(h.src, pc, f, r, at, clipOf(ids.length + i));
    }
    for (let j = 0; j < (list?.length ?? ids.length); j++) {
      const k = list ? list[j] : j;
      const pc = s.pieces[ids[k]];
      if (partOf[k]) continue;
      // (a fight's stones are turned or round: each stops them as it lies, a drum as a drum)
      if (pc.manual) { if ((still || s.bodies[ids[k]]) && TURNED.has(pc.role.replace(/-(root|top|lump)$/, ''))) turned(k, pc, f, r, null, clipOf(k)); continue; }
      const hx = pc.size[0] / 2 + r, hy = pc.size[1] / 2 + r, dx = f.x - pos[k * 3], dy = -f.z - pos[k * 3 + 1];
      if (Math.abs(dx) >= hx || Math.abs(dy) >= hy) continue;
      if (Math.abs(pos[k * 3] - pc.pos[0]) + Math.abs(pos[k * 3 + 1] - pc.pos[1]) + Math.abs(pos[k * 3 + 2] - pc.pos[2]) > 0.15) continue;
      const top = pos[k * 3 + 2] + pc.size[2] / 2;
      if (top < f.y + 0.45 || top - pc.size[2] > f.y + 1.7) continue;
      const px = hx - Math.abs(dx), py = hy - Math.abs(dy);
      if (px < py) f.x += Math.sign(dx || 1) * px; else f.z -= Math.sign(dy || 1) * py;
    }
  }

  // Still (no WebGPU): every piece where it was built, drawn once, and in the way; nothing breaks or moves.
  if (still) {
    ids.forEach((i, k) => { const pc = s.pieces[i]; pos.set(pc.pos, k * 3); rot.set(pc.rot, k * 4); mesh.setMatrixAt(k, m.compose(P.set(...pc.pos), Q.set(...pc.rot), S.set(...pc.size)).premultiply(base)); });
    mesh.instanceMatrix.needsUpdate = true;
    const none = new Int32Array(ids.length);
    // (what stands in a spell's way: every stone but the ground's and the trees', and none too small to hide behind)
    const solid = ids.map((i, k) => k).filter((k) => { const pc = s.pieces[ids[k]]; return !/ground|tree|trunk|branch|leaf|crown|bough/.test(pc.role) && Math.max(...pc.size) > 0.5; });
    return {
      still: true, mesh, count: ids.length, broken: 0, fallen: 0, asleep: true,
      update() {}, reset() { return { mended: 0 }; },
      block(f) { blockIn(f, none); },
      /** How far along the way `d` (a unit) from `o` the first stone stands, up to `max`, or null: as the physics'
       *  `ray`, for the stones alone (not the ground, nor a tree's, which the meadow's `aim` has). A spell is stopped by it. */
      ray(o, d, max) {
        const po = toPhys(o), dp = [d.x, -d.z, d.y], LO = new THREE.Vector3(), DL = new THREE.Vector3(), IQ = new THREE.Quaternion();
        let best = max, any = false;
        for (const k of solid) {
          const h = s.pieces[ids[k]].size, px = po[0] - pos[k * 3], py = po[1] - pos[k * 3 + 1], pz = po[2] - pos[k * 3 + 2];
          // (a quick look first: is the line anywhere near it)
          const along = -(px * dp[0] + py * dp[1] + pz * dp[2]), reach = Math.hypot(h[0], h[1], h[2]) / 2;
          if (along < -reach || along > best + reach) continue;
          const cx = px + dp[0] * along, cy = py + dp[1] * along, cz = pz + dp[2] * along;
          if (cx * cx + cy * cy + cz * cz > reach * reach) continue;
          IQ.set(-rot[k * 4], -rot[k * 4 + 1], -rot[k * 4 + 2], rot[k * 4 + 3]);
          LO.set(px, py, pz).applyQuaternion(IQ); DL.set(dp[0], dp[1], dp[2]).applyQuaternion(IQ);
          let t0 = 0, t1 = best, hit = true;
          for (let a = 0; a < 3 && hit; a++) {
            const lo = LO.getComponent(a), dd = DL.getComponent(a), half = h[a] / 2;
            if (Math.abs(dd) < 1e-6) { if (Math.abs(lo) > half) hit = false; continue; }
            let ta = (-half - lo) / dd, tb = (half - lo) / dd;
            if (ta > tb) [ta, tb] = [tb, ta];
            t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
            if (t0 > t1) hit = false;
          }
          if (hit) { best = t0; any = true; }
        }
        return any ? best : null;
      },
      /** For looking into it: as the physics' `peek`. */
      peek(x, z, r) { const out = [], f = (v) => Math.round(v * 100) / 100; for (let k = 0; k < ids.length; k++) { const a = s.pieces[ids[k]].pos; if (s.pieces[ids[k]].role === 'ground' || Math.hypot(a[0] - x, a[1] + z) > r) continue; out.push({ role: s.pieces[ids[k]].role, was: [f(a[0]), f(a[2]), f(-a[1])], is: [f(a[0]), f(a[2]), f(-a[1])], w: f(rot[k * 4 + 3]) }); } return out; },
    };
  }

  // ================================================================================================================ the trees
  // A tree is not a thing of the physics. Its trunk stands in it, held fast, to be struck; but the tree is moved by rule, all of a piece: it falls about its foot and
  // lies on its trunk, its crown pressed against the ground and half its leaves shaken off; it is taken up whole and stripped bare as it is whirled; and when it is
  // destroyed its boughs go in leaves and splinters and its trunk is let go as logs, which the physics does well. The meadow draws it: it is told here where each part is.
  const kOf = new Map(); ids.forEach((i, k) => kOf.set(i, k));
  /** Whether a piece (as the structure numbers them) is held fast: it is the ground, or its company has not been let go. */
  const heldFast = (id) => { const k = kOf.get(id); if (k === undefined) return true; const C = comps[compOf[k]]; return !C || !C.live; };
  const partOfK = new Int32Array(ids.length), logK = new Uint8Array(ids.length), groves = [], PT = air.parts, PW = PT.W, Ph = (v) => [v[0], -v[2], v[1]];
  const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const spinOf = (ax, ang) => { const sh = Math.sin(ang / 2); return [ax[0] * sh, ax[1] * sh, ax[2] * sh, Math.cos(ang / 2)]; };
  for (const t of meadow.trees) {
    if (!t || !t.kind || !t.parts?.length) continue;
    const trunks = t.parts.map((id) => meadow.parts[id]).filter((p) => p.kind === 'trunk'), foot = Ph(trunks[0].a), tip = Ph(trunks[trunks.length - 1].b);
    const g = { tree: t, n: groves.length, state: 'stand', pivot: foot, O: [...foot], Q: [0, 0, 0, 1], strip: 0, stripTo: 0, flag: 0, shown: false, H: t.h, L: Math.hypot(tip[0] - foot[0], tip[1] - foot[1], tip[2] - foot[2]), rest: t.clumps.map((c) => [...c]), x0: t.x, z0: t.z, y0: t.y, move: null,
      parts: t.parts.map((id) => { const p = meadow.parts[id], k = p.piece !== undefined ? kOf.get(p.piece) : undefined, pc = k !== undefined ? s.pieces[ids[k]] : null; return { id, k: k ?? -1, rest: pc ? [...pc.pos] : Ph(p.c), rot0: pc ? [...pc.rot] : [0, 0, 0, 1], log: false }; }) };
    groves.push(g);
    g.clumps0 = t.clumps.map((c) => [...c]); g.home = [t.x, t.y, t.z];
    for (const p of g.parts) { PT.data.set([p.rest[0], p.rest[2], -p.rest[1], 0], p.id * 4); if (p.k >= 0) partOfK[p.k] = p.id; }
  }
  for (let k = 0; k < ids.length; k++) if (partOfK[k]) mesh.setMatrixAt(k, m.makeScale(0, 0, 0));
  let stirred = true;
  // A resting Bellwater grove can contain thousands of parts. Once the
  // two trunk poses stop changing there is no new part texture to upload.
  let treeMotion = false, handMotion = false, sleepFrames = 0;
  function unchangedLogs(g) {
    const last = g.lastPose ??= new Float32Array(g.parts.length * 7);
    let same = g.painted === 'logs' && g.strip === g.told, j = 0;
    for (const p of g.parts) if (p.k >= 0) {
      const a = p.k * 3, b = p.k * 4;
      for (let i = 0; i < 3; i++, j++) { if (last[j] !== pos[a + i]) same = false; last[j] = pos[a + i]; }
      for (let i = 0; i < 4; i++, j++) { if (last[j] !== rot[b + i]) same = false; last[j] = rot[b + i]; }
    }
    return same;
  }
  /** Where a point of a tree (given as it was grown) now is. */
  // (A tree the Gaze is crushing, `move.kind` 'squash', is not carried whole: each point of it comes straight down
  // toward the ground at its foot by as much of its height as the weight has left it, `move.rel`, and is pressed
  // outward from the trunk as it comes, so that the crown is spread flat over the place and the trunk is driven
  // into it.)
  const poseOf = (g, rest) => {
    const o = g.move;
    if (o?.kind !== 'squash') return add3(g.O, rotate(g.Q, sub3(rest, g.pivot)));
    const gone = 1 - o.rel, wide = 1 + 0.7 * gone, x = g.pivot[0] + (rest[0] - g.pivot[0]) * wide, y = g.pivot[1] + (rest[1] - g.pivot[1]) * wide;
    return [x, y, meadow.ground(x, -y) + 0.12 + Math.max(0, rest[2] - g.pivot[2]) * o.rel * o.rel];
  };
  const put = (p, at, q, flag) => { PT.data.set([at[0], at[2], -at[1], flag], (PW + p.id) * 4); const dq = qmul(q, conj(p.rot0)); PT.data.set([dq[0], dq[2], -dq[1], dq[3]], (2 * PW + p.id) * 4); };
  /** The meadow is told where each part of a tree is, and how much of its leaves are gone. */
  const show = (g) => {
    if (g.state === 'stand' && !g.shown && g.strip === g.told) return;
    if (native) {
      if (g.state === 'logs' && unchangedLogs(g)) return;
      if (g.state === 'lying' && g.painted === 'lying' && g.strip === g.told) return;
      g.painted = g.state;
    }
    for (const p of g.parts) {
      if (g.state === 'stand') PT.data[(PW + p.id) * 4 + 3] = 0;
      else if (p.log) put(p, [pos[p.k * 3], pos[p.k * 3 + 1], pos[p.k * 3 + 2]], [rot[p.k * 4], rot[p.k * 4 + 1], rot[p.k * 4 + 2], rot[p.k * 4 + 3]], 1);
      else if (g.state === 'logs') PT.data.set([0, -999, 0, 1], (PW + p.id) * 4);
      else if (g.stump?.has(p.id)) PT.data[(PW + p.id) * 4 + 3] = 0;
      else if (g.move?.kind === 'squash') { const gone = 1 - g.move.rel, a = p.id * 2.399; put(p, poseOf(g, p.rest), qmul(spinOf([Math.cos(a), Math.sin(a), 0], (0.25 + 0.9 * ((p.id * 0.618) % 1)) * gone), p.rot0), g.flag); }
      else put(p, poseOf(g, p.rest), qmul(g.Q, p.rot0), g.flag);
      PT.data[p.id * 4 + 3] = g.strip;
    }
    g.shown = g.state !== 'stand'; g.told = g.strip; stirred = true;
  };
  /** Its boughs, for whatever asks where they are (fire, aim, shade): where each now is. */
  const follow = (g) => {
    const t = g.tree; let sx = 0, sz = 0, sy = 0;
    t.clumps.forEach((c, i) => { const r = g.rest[i], v = poseOf(g, [r[0], -r[2], r[1]]); c[0] = v[0]; c[1] = v[2]; c[2] = -v[1]; sx += c[0]; sy += c[1]; sz += c[2]; });
    const n = Math.max(1, t.clumps.length);
    t.x = sx / n; t.z = sz / n; t.y = sy / n - t.h * 0.6;
  };
  const leafOf = (t) => (t.kind === 'pine' ? [0.1, 0.32 + 0.1 * Math.random(), 0.2] : [0.3 + 0.3 * Math.random(), 0.62, 0.12]);
  /** Leaves come off it: so many, from its boughs, going so (vx, vy, vz in the meadow's measures) and scattering. */
  const shed = (g, n, vx = 0, vy = 0, vz = 0, scatter = 2) => {
    const t = g.tree;
    if (!fx || !t.clumps.length || t.burnt > 0.8) return;
    for (let q = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); q > 0; q--) { const c = t.clumps[Math.floor(Math.random() * t.clumps.length)]; fx.spawn({ kind: 4, x: c[0] + fx.rnd(c[3]), y: c[1] + fx.rnd(c[3] * 0.6), z: c[2] + fx.rnd(c[3]), vx: vx + fx.rnd(scatter), vy: vy + fx.rnd(scatter * 0.6), vz: vz + fx.rnd(scatter), life: 2.2 + 1.6 * Math.random(), size: [0.13, 0.13], colour: leafOf(t), grav: -2.6, drag: 0.8, rot: Math.random() * 6.283, spin: fx.rnd(8) }); }
  };
  /** Its trunk in the physics is set aside (while the tree is moving), or put where the tree lies. */
  const park = (g) => { for (const p of g.parts) if (p.k >= 0 && !p.log && !g.stump?.has(p.id)) s.bodies[ids[p.k]]?.set({ position: [p.rest[0] + 700 + 90 * g.n, p.rest[1] + 700, p.rest[2] - 400] }); };
  const lay = (g) => { for (const p of g.parts) if (p.k >= 0 && !p.log && !g.stump?.has(p.id)) s.bodies[ids[p.k]]?.set({ position: poseOf(g, p.rest), rotation: qmul(g.Q, p.rot0) }); };
  /** It leaves the ground for the first time: the earth is torn where it stood. */
  const uproot = (g) => {
    const t = g.tree;
    if (t.down) return;
    t.down = true;
    meadow.bare(g.x0, g.z0, 1.5);
    if (!fx) return;
    for (let q = 0; q < 22; q++) { const a = Math.random() * 6.283, sp = 1 + 3 * Math.random(); fx.spawn({ kind: 2, x: g.x0 + Math.cos(a) * 0.7, y: g.y0 + 0.5, z: g.z0 + Math.sin(a) * 0.7, vx: Math.cos(a) * sp, vy: 1 + 2 * Math.random(), vz: Math.sin(a) * sp, life: 1.3 + Math.random(), size: [0.5, 2.2], colour: [0.42, 0.33, 0.25], alpha: 0.4, drag: 1 }); }
    for (let q = 0; q < 26; q++) { const a = Math.random() * 6.283, sp = 1.5 + 5 * Math.random(); fx.spawn({ kind: 4, x: g.x0, y: g.y0 + 0.4, z: g.z0, vx: Math.cos(a) * sp, vy: 2.5 + 5 * Math.random(), vz: Math.sin(a) * sp, life: 1.1 + Math.random(), size: [0.08, 0.12], colour: [0.3, 0.22, 0.15], grav: -9, drag: 0.5, rot: Math.random() * 6.283, spin: fx.rnd(10) }); }
  };
  /** A tree is cut through at c (the physics' measures): what is on the side of its top slides off along the cut and goes over; the rest stands where it grew. */
  const cutTree = (g, c, tipSide, side, slide, eye) => {
    wake();
    g.stump = new Set(g.parts.filter((p) => (side(p.rest) > 0) !== tipSide).map((p) => p.id));
    if (native) g.tree.down = true;
    const tip = poseOf(g, add3(g.pivot, [0, 0, g.H]));
    // (it goes over the way it slid, or else away from the eye)
    let dx = slide[0], dy = slide[1];
    if (Math.hypot(dx, dy) < 0.25) { dx = c[0] - eye[0]; dy = c[1] - eye[1]; }
    const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    g.pivot = [...c]; g.O = [...c]; g.Q = [0, 0, 0, 1];
    g.L = Math.max(0.5, Math.hypot(tip[0] - c[0], tip[1] - c[1], tip[2] - c[2]));
    const top = meadow.ground(c[0] + dx * g.L, -(c[1] + dy * g.L)) + 0.3;
    g.state = 'fall'; g.flag = 2;
    g.move = { ax: [-dy, dx, 0], dx, dy, t: 0, dur: 1.5 + g.H * 0.05, max: Math.acos(Math.max(-0.6, Math.min(0.6, (top - c[2]) / g.L))), lift: 0, hit: false, slide: [slide[0] * 0.8, slide[1] * 0.8, slide[2] * 0.8], hop: 1.6 + 0.8 * Math.random() };
    park(g);
    shed(g, 40, 0, 1, 0, 2);
    if (fx) for (let q = 0; q < 24; q++) fx.spawn({ kind: 4, x: c[0], y: c[2], z: -c[1], vx: fx.rnd(2.5), vy: 1 + 3 * Math.random(), vz: fx.rnd(2.5), life: 1 + Math.random(), size: [0.04, 0.09], colour: [0.85, 0.7, 0.45], grav: -6, drag: 0.6 });
  };
  /** A tree that stands begins to fall, away along (dx, dy). */
  const fall = (g, dx, dy) => {
    wake();
    if (g.state !== 'stand') return;
    const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    // (how far over it goes: until its top is on the ground there, whatever the slope)
    const lift = 0.45, top = meadow.ground(g.pivot[0] + dx * g.L, -(g.pivot[1] + dy * g.L)) + 0.3;
    g.state = 'fall'; g.flag = 2;
    g.move = { ax: [-dy, dx, 0], dx, dy, t: 0, dur: 1.25 + g.H * 0.055, max: Math.acos(Math.max(-0.45, Math.min(0.45, (top - g.pivot[2] - lift) / g.L))), lift, hit: false };
    park(g); uproot(g);
  };
  /** A tree is taken up, to be carried whole (from wherever it is: standing, falling or lying). */
  const seize = (g, kind) => {
    if (g.state === 'stand') uproot(g);
    park(g);
    const c0 = poseOf(g, add3(g.pivot, [0, 0, g.H * 0.5])), ax = [Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5], l = Math.hypot(...ax) || 1;
    g.state = 'held'; g.flag = 1;
    return (g.move = { kind, t: 0, c0, O0: [...g.O], Q0: [...g.Q], c: [...c0], v: [0, 0, 0], ax: ax.map((v) => v / l), spin: 0.35 + 0.6 * Math.random() });
  };
  /** A tree in hand is moved: its middle to C, turned by so much about its own axis since it was taken. */
  const carry = (g, C, dt) => {
    const o = g.move, Qs = spinOf(o.ax, o.spin * o.t);
    for (let a = 0; a < 3; a++) { if (dt > 0 && o.t > dt * 1.5) o.v[a] = (C[a] - o.c[a]) / dt; o.c[a] = C[a]; }
    g.Q = qmul(Qs, o.Q0); g.O = add3(C, rotate(Qs, sub3(o.O0, o.c0)));
  };
  /** A tree is destroyed: its boughs go in leaves and splinters, and each stretch of its trunk is a log, let go to the physics going as velOf(where it is) says. */
  const toLogs = (g, velOf) => {
    wake();
    if (g.state === 'logs') return;
    if (g.state === 'stand') uproot(g);
    follow(g);
    if (fx) {
      shed(g, 190 * (1 - g.strip), 0, 2, 0, 6);
      for (const c of g.tree.clumps) splinters(c[0], c[1], c[2], 7);
    }
    for (const p of g.parts) {
      if (p.k < 0) continue;
      const kept = g.stump?.has(p.id), body = s.bodies[ids[p.k]], at = kept ? [...p.rest] : poseOf(g, p.rest), q = kept ? [...p.rot0] : qmul(g.Q, p.rot0);
      p.log = true; logK[p.k] = 1; s.pieces[ids[p.k]].fixed = false;
      pos.set(at, p.k * 3); rot.set(q, p.k * 4); query?.move(p.k);
      if (!body) continue;
      body.setFixed(false);
      body.set({ position: at, rotation: q, velocity: velOf(at), angularVelocity: [(Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4] });
    }
    g.state = 'logs'; g.move = null; g.strip = g.stripTo = 1;
    g.tree.clumps.length = 0; g.tree.gone = true; g.tree.burning = 0;
    if (native) g.tree.down = true;
  };
  /** The trees go on with whatever they are doing. */
  const grow = (dt) => {
    treeMotion = false;
    for (const g of groves) {
      const o = g.move;
      if (native) {
        if (g.state === 'lying' && g.painted === 'lying' && g.strip === g.told && g.strip >= g.stripTo) continue;
        if (g.state === 'fall' || (g.state === 'held' && !o?.done) || g.strip < g.stripTo) treeMotion = true;
      }
      if (g.state === 'fall') {
        o.t += dt;
        const u = o.t / o.dur, after = o.t - o.dur, ang = u < 1 ? o.max * u ** 2.4 : o.max - 0.05 * Math.exp(-5 * after) * Math.abs(Math.sin(10 * after));
        g.Q = spinOf(o.ax, ang); g.O = add3(g.pivot, [0, 0, o.lift * Math.min(1, u * 1.5)]);
        // (cut through: first its top slides along the cut, then it goes over)
        if (o.slide) { const f = Math.min(1, (o.t / 0.7) ** 0.8), hu = Math.min(1, o.t / 1.1), hop = (o.hop ?? 0) * 4 * hu * (1 - hu); g.O = add3(g.O, [o.slide[0] * f, o.slide[1] * f, o.slide[2] * f + hop]); }
        // (as it goes over the air takes leaves off it; when it strikes, a great many, and dust along its whole length)
        if (u < 1) shed(g, 26 * dt * u, -o.dx * 2, 1, o.dy * 2, 1.5);
        else if (!o.hit) {
          o.hit = true; g.stripTo = Math.max(g.stripTo, 0.38 + 0.12 * Math.random());
          follow(g); shed(g, 150, o.dx * 3, 3.5, -o.dy * 3, 4.5);
          if (fx) for (let q = 0; q < 34; q++) { const f = Math.random(), at = poseOf(g, add3(g.pivot, [0, 0, g.H * f])), a = Math.random() * 6.283; fx.spawn({ kind: 2, x: at[0], y: meadow.ground(at[0], -at[1]) + 0.4, z: -at[1], vx: Math.cos(a) * 3, vy: 0.8 + 1.4 * Math.random(), vz: Math.sin(a) * 3, life: 1.5 + Math.random(), size: [0.7, 3.4], colour: [0.78, 0.72, 0.6], alpha: 0.3, drag: 1.2 }); }
        }
        if (after > 1.3) { g.state = 'lying'; g.move = null; lay(g); }
      }
      if (g.strip < g.stripTo) { const was = g.strip; g.strip = Math.min(g.stripTo, g.strip + dt * (g.state === 'held' ? 1 : 2.5) * Math.max(0.12, g.stripTo - g.strip)); if (g.state === 'held') shed(g, (g.strip - was) * 260, 0, 0, 0, 2); }
      if (g.state !== 'stand' && g.state !== 'logs') follow(g);
      show(g);
    }
    if (stirred) { PT.tex.needsUpdate = true; stirred = false; }
  };
  const middle = (g) => poseOf(g, add3(g.pivot, [0, 0, g.H * 0.45]));

  let replay = false, mendIn = 0, easing = 0, renewing = false;
  // What the Cleave has lifted off its cut and holds in the air (see `cleave` and `hang`).
  const hung = [], SNAP = 0.2, HANG = 1.0;
  let hungDone = false;
  // (pieces a fight's cut is carrying off along it: no other cut takes them up until they are let go)
  const gliding = new Set();
  // How many pieces may be in something's grip at once. With a castle and a village in reach a singularity took
  // 2,600 and gave them all back in one frame, packed together: the physics took 33 ms a frame over that, and 200 at
  // worst. With the hamlet alone it was about a thousand, and 11 ms. So it takes the nearest thousand and no more,
  // and gives them back a hundred and fifty a frame, the outermost first, so that they are never all in one place.
  const HOLD = 1000, OUT = 150, outgoing = [], moonWant = new Set();
  // (Doom: those that went into it. They are out of the world until the meadow is put back.)
  const eaten = new Set();
  let holeAt = null, holeFar = Infinity, moonFar = null;
  const holding = () => { let n = 0; for (let k = 0; k < cap.length; k++) if (cap[k]) n++; return n; };
  // ---- no more of the physics than the card can carry ----
  // The physics is worked by the graphics card, which also draws the picture. A step of it with a thousand stones
  // loose is five milliseconds of a fast card's time and many times that of a slow one; and a frame that has taken
  // long asks for two steps, so a card that was behind fell further behind: a few frames a second, on some, for as
  // long as a Gather was held and for a minute after it. So the card's time for a step is measured (by its own clock
  // where it has one that can be read, one step in a dozen; else by how long it is before the card says it has
  // done; the middle of the last five timings is taken), and where the steps a frame asks for would take more than its share of the frame, the solver first makes fewer passes over each step (eight for twelve, then six: what is built still stands), and then the steps are made longer:
  // forty-five a second, or thirty, in place of sixty, each of more of the world's time, so that the world keeps its
  // pace; and what moves is drawn between one step and the next (`draw`), so that it is not seen to go in jumps.
  // Only if thirty a second are still too many is the world itself slowed: what falls then falls slower
  // on such a machine, and its frames come as fast as the picture can be drawn. A card that keeps up is asked nothing. (`slowCard`: the card's time is taken to be so many times what it is, for looking into it.)
  // (`share`: how much of a frame the physics may take: all it asks for while frames come on time, down to a half
  // while they come late; kept from one waking to the next, and begun lower on a machine that is given less of the meadow. `best`: the shortest the frames have lately been, which is what on time is measured by.)
  const cardClock = device.features.has('timestamp-query');
  let share = share0, gradeShare = share0, best = 16.7;
  let stepMs = 0, frameMs = 16.7, frameAt = 0, timeIn = 0, timing = false, behind = 0;
  // (what it may do to cost the card less, a rung at a time: fewer passes of the solver over each step, then longer
  // steps; which rung it is on; and for how long the rung below would have done)
  const RUNGS = [[ITERATIONS, DT], [8, DT], [8, 1 / 45], [6, 1 / 45], [6, 1 / 30]];
  let rung = Math.min(RUNGS.length - 1, Math.max(0, rung0)), easy = 0;
  // (`known`: the card's time is of the rung it is on now: after a change of rung three new timings are waited for, taken every third step)
  const took = [];
  let known = true;
  const stepTook = (ms) => { took.push(ms); if (took.length > 5) took.shift(); if (took.length >= 3) { stepMs = took.slice().sort((a, b) => a - b)[took.length >> 1]; known = true; } };
  /** The physics' steps for this frame: all that it asks for, or as many as the card has time for. */
  const stepPhysics = (dt) => {
    const T = stepMs * slowCard;
    // (a second of the world should cost the card no more than its share. Over it: up a rung, once the card's time
    // on this rung is known (a timing comes every dozen steps: five frames are waited). Well under it for two
    // seconds: down a rung, to find whether the card can now do more)
    { const need = T / (share * 1000), step = RUNGS[rung][1];
      if (need > step * 1.05) { if (known && rung < RUNGS.length - 1 && (easy -= 1) < -5) { rung++; easy = 0; took.length = 0; known = false; timeIn = 0; } }
      else if (rung > 0 && need < step * 0.55) { if (easy < 0) easy = 0; if (known && (easy += frameMs) > 2000) { rung--; easy = 0; took.length = 0; known = false; timeIn = 0; } }
      else easy = 0;
      if (solver.params.iterations !== RUNGS[rung][0]) solver.params.iterations = RUNGS[rung][0];
      if (world.dt !== RUNGS[rung][1]) world.dt = RUNGS[rung][1]; }
    // (how fast the world may go: its own pace, if a second of it costs the card no more than its share; else so much slower)
    const pace = T > 0 ? Math.min(1, (share * world.dt * 1000) / T) : 1;
    behind += (1 - pace - behind) * 0.05;
    if (cardClock) { if (--timeIn <= 0) { timeIn = known ? 12 : 3; solver.profileNextStep((p) => stepTook(p.collision + p.adjacency + p.coloring + p.solve)); } world.update(dt * pace); return; }
    const n = world.update(dt * pace);
    // (the wait itself is some milliseconds on any card: they are taken off)
    if (n > 0 && !timing) { timing = true; const t0 = performance.now(); device.queue.onSubmittedWorkDone().then(() => { stepTook(Math.max(0, performance.now() - t0 - 5) / n); timing = false; }, () => { timing = false; }); }
  };
  // (asleep: nothing has moved for a while, so the physics is not stepped. `wake()` at anything that could move a piece.)
  let quiet = 0, asleep = false, stir = 0, pressTop = null, squashTop = 0;
  const wake = () => { quiet = 0; asleep = false; sleepFrames = 0; };
  const EASE = 1.6;
  // ---- only what is touched is live ----
  // Measured with the castle and village built (4,105 pieces): the physics cost 4.5 ms a frame with every piece
  // live, 1.7 ms with only those of one building live. So pieces are held fast (as a fixed body is) until they are
  // wanted. They are kept in companies: pieces joined to one another by welds that still hold, which is to say a
  // building, or what is left standing of one, or a single loose stone. A company is let go whole (a building
  // with only its near half live would leave the far half hanging in the air), when a spell reaches where it
  // stands, takes a piece of it, or something moving fast comes close to it. When the world has come to rest they
  // are sorted into companies afresh (what broke apart is now several) and all are held fast again.
  let comps = [], big = [], nearImpact = null;
  const IMPACT_WAKE = 1.4;
  const compOf = new Int32Array(ids.length).fill(-1);
  // ---- and what has come to rest is put to rest ----
  // A company that has been let go stays live until the whole world is still, and after a great spell that is a
  // long time: twelve seconds after a Gather had landed a dozen timbers were still rolling, and for them the
  // card went on working eight hundred stones that had not moved since they fell (three milliseconds of a fast
  // card's time a step, for half a minute more). So a loose piece (one that no weld holds) that has all but
  // stopped for longer than a second is held fast where it lies, by itself. It is let go again when anything
  // near it moves, when a spell reaches where it lies (`rouse`), or when its company is let go for any reason.
  // (`SLOW`: how far a piece may go in a frame and be counted as stopped, m; `REST`: for how long, s; `BED`: the
  // width of the squares the resting are kept by, m.)
  const SLOW = 8e-3, REST = 1.2, BED = 3;
  const abed = new Uint8Array(ids.length), restFor = new Float32Array(ids.length), wasP = new Float32Array(ids.length * 3).fill(1e9), beds = new Map();
  let abedN = 0, bedDt = 0;
  const unbed = (k) => { if (!abed[k]) return; abed[k] = 0; abedN--; restFor[k] = 0; const C = comps[compOf[k]]; if (C) C.abed = Math.max(0, (C.abed ?? 0) - 1); if (!cap[k]) s.bodies[ids[k]]?.setFixed(false); };
  const bed = (k, body) => {
    for (const i of s.weldsOf[ids[k]]) if (s.joints[i]) { restFor[k] = 0; return; }
    body.setFixed(true); abed[k] = 1; abedN++;
    const C = comps[compOf[k]]; C.abed = (C.abed ?? 0) + 1;
    const key = (Math.floor(pos[k * 3] / BED) + 512) * 2048 + Math.floor(pos[k * 3 + 1] / BED) + 512, list = beds.get(key);
    if (list) list.push(k); else beds.set(key, [k]);
  };
  /** Whatever lies at rest within r of a place is let go again (z null: at any height). */
  const stirBeds = (x, y, z, r) => {
    if (!abedN) return;
    if (r > 45) { for (let k = 0; k < abed.length; k++) if (abed[k] && Math.abs(pos[k * 3] - x) <= r && Math.abs(pos[k * 3 + 1] - y) <= r && (z === null || Math.abs(pos[k * 3 + 2] - z) <= r)) unbed(k); return; }
    const i0 = Math.floor((x - r) / BED), i1 = Math.floor((x + r) / BED), j0 = Math.floor((y - r) / BED), j1 = Math.floor((y + r) / BED);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const key = (i + 512) * 2048 + j + 512, list = beds.get(key);
      if (!list) continue;
      let n = 0;
      for (let q = 0; q < list.length; q++) {
        const k = list[q];
        // (one let go since by other means is only struck off)
        if (!abed[k]) continue;
        if (Math.abs(pos[k * 3] - x) <= r && Math.abs(pos[k * 3 + 1] - y) <= r && (z === null || Math.abs(pos[k * 3 + 2] - z) <= r)) unbed(k); else list[n++] = k;
      }
      if (n) list.length = n; else beds.delete(key);
    }
  };
  const noBeds = () => { abed.fill(0); restFor.fill(0); beds.clear(); abedN = 0; };
  const sortOut = () => {
    const parent = Int32Array.from({ length: s.pieces.length }, (_, i) => i), find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    s.welds.forEach((w, i) => { if (s.joints[i] && !s.pieces[w.a].fixed && !s.pieces[w.b].fixed) parent[find(w.a)] = find(w.b); });
    const byRoot = new Map();
    comps = [];
    for (let k = 0; k < ids.length; k++) {
      compOf[k] = -1;
      // (a root is in no group: nothing ever lets it go)
      if ((partOfK[k] && !logK[k]) || !s.bodies[ids[k]] || s.pieces[ids[k]].role.endsWith('-root')) continue;
      const r = find(ids[k]);
      let c = byRoot.get(r);
      if (c === undefined) { c = comps.length; byRoot.set(r, c); comps.push({ ks: [], lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9], live: true }); }
      compOf[k] = c;
      const C = comps[c], sz = s.pieces[ids[k]].size, reach = Math.max(sz[0], sz[1], sz[2]) * 0.6;
      C.ks.push(k);
      for (let a = 0; a < 3; a++) { C.lo[a] = Math.min(C.lo[a], pos[k * 3 + a] - reach); C.hi[a] = Math.max(C.hi[a], pos[k * 3 + a] + reach); }
    }
    big = comps.filter((C) => C.ks.length >= 6);
    nearImpact = native?.indexImpactWake(big, IMPACT_WAKE);
  };
  const letGo = (C) => {
    if (!C || renewing) return;
    if (C.live) { if (C.abed > 0) for (const k of C.ks) if (abed[k]) unbed(k); return; }
    C.live = true;
    const welds = new Set();
    for (const k of C.ks) { if (!cap[k]) s.bodies[ids[k]]?.setFixed(false); for (const i of s.weldsOf[ids[k]]) welds.add(i); }
    // (its welds are given back what they carried when it was put to rest: held fast, they had forgotten)
    s.recall(welds);
  };
  /** All are sorted into companies and held fast (the world is at rest). */
  const holdAll = () => {
    // (what each weld carries is kept: of those that were live, and of all of them the first time)
    if (!comps.length) s.keep(); else { const welds = new Set(); for (const C of comps) if (C.live) for (const k of C.ks) for (const i of s.weldsOf[ids[k]]) welds.add(i); s.keep(welds); }
    sortOut(); noBeds();
    for (const C of comps) { C.live = false; for (const k of C.ks) if (!cap[k]) s.bodies[ids[k]]?.setFixed(true); }
  };
  /** Whatever stands within r of a place (in the physics' measures; z left out: at any height) is let go. */
  const rouse = (x, y, z, r, list = comps) => { if (list === comps) stirBeds(x, y, z, r); for (const C of list) if (!C.live && x + r > C.lo[0] && x - r < C.hi[0] && y + r > C.lo[1] && y - r < C.hi[1] && (z === null || (z + r > C.lo[2] && z - r < C.hi[2]))) letGo(C); };
  const rouseAll = () => { for (const C of comps) letGo(C); };

  const seenP = new Float32Array(ids.length * 3).fill(1e9), seenQ = new Float32Array(ids.length * 4), hq = new THREE.Quaternion();
  let halvesNew = false;
  // (where every piece was at the step before the last that has been read back, and at the last: while the steps are
  // longer than a frame, a piece is drawn between the two)
  const snapAP = new Float32Array(ids.length * 3), snapAQ = new Float32Array(ids.length * 4), snapBP = new Float32Array(ids.length * 3), snapBQ = new Float32Array(ids.length * 4), drawP = new Float32Array(ids.length * 3), drawQ = new Float32Array(ids.length * 4);
  let snapAt = -1e9, snapEvery = 33, smoothing = false;
  // Bellwater's original architecture is bound to these poses. Keep the native
  // arrays for spells and submit only the active Earth and split faces.
  const bridge = native?.bind({ ids, pieces: s.pieces, bodies: s.bodies, mesh, halves, cap, pos: drawP, rot: drawQ, rawPos: pos, rawRot: rot });
  const binding = bridge?.binding, extras = binding?.extras;
  const query = native?.createExtraIndex(ids, s.pieces, pos, extras);
  // A spell may reach the end of a long wall while missing its center.
  // Bound the displayed hull by its half-diagonal plus the small allowance
  // for a wall resting in the static skin. The buried bank proxies have
  // independent geometry and always take the full test.
  const blastPad = binding ? Float32Array.from(ids, (id) =>
    native.bankIds.has(binding.idByPiece[id]) ? Infinity : 0.5 * Math.hypot(...s.pieces[id].size) + 0.05) : null;
  if (native) native.detach = () => {
    try { meadow.vale.destruction.bindNative(null); }
    finally { bridge.dispose(); mesh.geometry.dispose(); mesh.dispose(); material.dispose(); }
  };
  // Fixed native bodies keep their pose between solver steps. World.write
  // advances Body.written on set(), move and fixed/free transitions. Cache
  // only after interpolation finishes, never across a replay or reset.
  const frozen = native ? new Float64Array(ids.length).fill(-1) : null;
  function draw() {
    if (frozen && (replay || binding.reset)) frozen.fill(-1);
    let lo = Infinity, hi = -1;
    stir = 0;
    // (longer steps: every piece is read, and if any has moved a new step has come back)
    const tNow = performance.now(), smooth = !replay && !binding?.reset && (world.dt > DT * 1.01 || tNow - snapAt < 150);
    let between = 1;
    if (smooth) {
      let fresh = false;
      for (let k = 0; k < ids.length; k++) { const body = s.bodies[ids[k]]; if (cap[k] || !body || (frozen && frozen[k] === body.written && body.fixed)) continue; body.poseInto(pos, k * 3, rot, k * 4); if (!fresh && (pos[k * 3] !== snapBP[k * 3] || pos[k * 3 + 1] !== snapBP[k * 3 + 1] || pos[k * 3 + 2] !== snapBP[k * 3 + 2] || rot[k * 4] !== snapBQ[k * 4])) fresh = true; }
      if (!smoothing) { smoothing = true; snapBP.set(pos); snapBQ.set(rot); snapAP.set(pos); snapAQ.set(rot); snapAt = tNow; }
      else if (fresh) { snapAP.set(snapBP); snapAQ.set(snapBQ); snapBP.set(pos); snapBQ.set(rot); snapEvery = Math.min(70, Math.max(12, tNow - snapAt)); snapAt = tNow; }
      between = Math.min(1, (tNow - snapAt) / snapEvery);
    } else smoothing = false;
    for (let k = 0; k < ids.length; k++) {
      const piece = s.pieces[ids[k]];
      // (while time is gone back over they are drawn where they were, which the spell of time has written here)
      // (a body's own place and turn are read straight into these, with nothing made to carry them: there may be thousands, every frame)
      const p3 = k * 3, q4 = k * 4;
      if (!replay && !binding?.reset) {
        const body = s.bodies[ids[k]], own = cap[k];
        if (frozen) {
          if (body && !own && body.fixed && frozen[k] === body.written) continue;
          frozen[k] = -1;
          if (body && !own && body.fixed && (!smooth || between >= 1 ||
              (snapAP[p3] === snapBP[p3] && snapAP[p3 + 1] === snapBP[p3 + 1] && snapAP[p3 + 2] === snapBP[p3 + 2] &&
               snapAQ[q4] === snapBQ[q4] && snapAQ[q4 + 1] === snapBQ[q4 + 1] &&
               snapAQ[q4 + 2] === snapBQ[q4 + 2] && snapAQ[q4 + 3] === snapBQ[q4 + 3] &&
               // The fast snapshot check only observes quaternion X.
               // A hand-set turn around another axis can still be blending.
               snapAQ[q4 + 1] === rot[q4 + 1] && snapAQ[q4 + 2] === rot[q4 + 2] && snapAQ[q4 + 3] === rot[q4 + 3]))) {
            frozen[k] = body.written;
          }
        }
        if (!own && body) { if (!smooth) body.poseInto(pos, p3, rot, q4); } else { pos.set(own ? own.p : piece.pos, p3); rot.set(own ? own.q : piece.rot, q4); }
        // (put to rest, or let go again: see `abed`, above)
        if (own || !body) { if (abed[k]) { abed[k] = 0; abedN--; } restFor[k] = 0; }
        else if (bedDt > 0 && !(partOfK[k] && !logK[k])) {
          const went = Math.abs(pos[p3] - wasP[p3]) + Math.abs(pos[p3 + 1] - wasP[p3 + 1]) + Math.abs(pos[p3 + 2] - wasP[p3 + 2]);
          wasP[p3] = pos[p3]; wasP[p3 + 1] = pos[p3 + 1]; wasP[p3 + 2] = pos[p3 + 2];
          if (abed[k]) { if (!body.fixed) { abed[k] = 0; abedN--; restFor[k] = 0; } }
          else if (went > SLOW) { restFor[k] = 0; if (abedN && went > 0.03 && went < 5) stirBeds(pos[p3], pos[p3 + 1], pos[p3 + 2], 1.2 + 0.6 * Math.max(piece.size[0], piece.size[1], piece.size[2])); }
          else if ((restFor[k] += bedDt) > REST && !body.fixed && comps[compOf[k]]?.live && !renewing) bed(k, body);
        }
      }
      // Use the simulation pose even when the display interpolates.
      if (query && !binding.isOwner[k]) query.move(k);
      // (what has left the world, thrown off the edge of the ground or flung out of it, moves for ever, and the physics would never rest: far enough gone, it is held where it is)
      if (!replay && !cap[k] && (pos[p3 + 2] < -60 || pos[p3 + 2] > 900 || Math.abs(pos[p3]) > 520 || Math.abs(pos[p3 + 1]) > 520)) { const body = s.bodies[ids[k]]; if (body && !body.fixed) body.setFixed(true); }
      // (where it is drawn: where it is; or, while the steps are longer than a frame, between where it was a step ago
      // and where it is. Not one that is carried by hand, which is already moved every frame; nor one that was put
      // somewhere else in a step, which made no journey)
      let x = pos[p3], y = pos[p3 + 1], z = pos[p3 + 2], qx = rot[q4], qy = rot[q4 + 1], qz = rot[q4 + 2], qw = rot[q4 + 3];
      if (smooth && between < 1 && !cap[k]) {
        const ax = snapAP[p3], ay = snapAP[p3 + 1], az = snapAP[p3 + 2], dx = x - ax, dy = y - ay, dz = z - az;
        if (dx * dx + dy * dy + dz * dz < 9) {
          x = ax + dx * between; y = ay + dy * between; z = az + dz * between;
          const bx = snapAQ[q4], by = snapAQ[q4 + 1], bz = snapAQ[q4 + 2], bw = snapAQ[q4 + 3], sg = bx * qx + by * qy + bz * qz + bw * qw < 0 ? -1 : 1;
          qx = bx + (qx * sg - bx) * between; qy = by + (qy * sg - by) * between; qz = bz + (qz * sg - bz) * between; qw = bw + (qw * sg - bw) * between;
          const ql = Math.hypot(qx, qy, qz, qw) || 1; qx /= ql; qy /= ql; qz /= ql; qw /= ql;
        }
      }
      drawP[p3] = x; drawP[p3 + 1] = y; drawP[p3 + 2] = z; drawQ[q4] = qx; drawQ[q4 + 1] = qy; drawQ[q4 + 2] = qz; drawQ[q4 + 3] = qw;
      if (partOfK[k]) continue;
      // (most of them stand still: only one that has moved since it was last drawn is drawn again, and only that stretch of them is sent to the card)
      const moved = Math.abs(x - seenP[p3]) + Math.abs(y - seenP[p3 + 1]) + Math.abs(z - seenP[p3 + 2]);
      if (moved < 2e-5 && Math.abs(qx - seenQ[q4]) + Math.abs(qy - seenQ[q4 + 1]) + Math.abs(qz - seenQ[q4 + 2]) + Math.abs(qw - seenQ[q4 + 3]) < 2e-5) continue;
      seenP[p3] = x; seenP[p3 + 1] = y; seenP[p3 + 2] = z; seenQ[q4] = qx; seenQ[q4 + 1] = qy; seenQ[q4 + 2] = qz; seenQ[q4 + 3] = qw;
      pieceMatrix(mesh.instanceMatrix.array, k*16, x, y, z, qx, qy, qz, qw, piece.size);
      bridge?.mark(k);
      if (k < lo) lo = k; if (k > hi) hi = k;
      if (moved > stir) stir = moved;
      if (moved > 0.05 && moved < 5 && compOf[k] >= 0 && comps[compOf[k]]?.live) {
        const x = pos[p3], y = pos[p3 + 1];
        rouse(x, y, pos[p3 + 2], IMPACT_WAKE, nearImpact?.(x, y) ?? big);
      }
    }
    const im = mesh.instanceMatrix, moved = hi >= lo;
    if (moved) { im.clearUpdateRanges?.(); im.addUpdateRange?.(lo * 16, (hi - lo + 1) * 16); im.needsUpdate = true; }
    // (the other halves: each where the piece it goes with has carried it)
    if (halves.length && (moved || halvesNew)) {
      for (let i = 0; i < halves.length; i++) {
        const h = halves[i], sz = s.pieces[ids[h.src]].size;
        if (h.host < 0) { P.set(h.rp[0], h.rp[1], h.rp[2]); Q.set(h.rq[0], h.rq[1], h.rq[2], h.rq[3]); }
        else { const a = h.host * 3, b = h.host * 4; hq.set(drawQ[b], drawQ[b + 1], drawQ[b + 2], drawQ[b + 3]); P.set(h.rp[0], h.rp[1], h.rp[2]).applyQuaternion(hq); P.x += drawP[a]; P.y += drawP[a + 1]; P.z += drawP[a + 2]; Q.set(h.rq[0], h.rq[1], h.rq[2], h.rq[3]).premultiply(hq); }
        mesh.setMatrixAt(ids.length + i, m.compose(P, Q, S.set(sz[0], sz[1], sz[2])).premultiply(base));
      }
      if (!moved) im.clearUpdateRanges?.();
      im.addUpdateRange?.(ids.length * 16, halves.length * 16); im.needsUpdate = true; halvesNew = false;
    }
    bridge?.sync(replay, moved);
  }
  draw();
  // (as they stand now, newly raised: kept, so that all of it can be put back)
  const pos0 = pos.slice(), rot0 = rot.slice();
  let trees0 = null;
  // (they are raised and standing: all are held fast from the first, until something reaches them)
  holdAll(); asleep = true;
  // Upload the sleeping meadow while loading. Otherwise the first disturbance
  // also pays to pack every untouched building in the world.
  if (world.reuseSnapshot) world.commitEdits();

  // ================================================================================================ the ground, where it is dug
  // The physics' ground is flat squares, each at the height the meadow had there (structures.js). Where the meadow is
  // dug, the squares it was dug under are taken down below the hole, and the hole's own shape is laid over them in
  // tiles: each a box turned to lie along the ground there, big where the ground is even and small where it bends,
  // as many as follow it within a hand's breadth. So what falls into a hole rolls down its side and lies on its
  // floor. Filled again, the tiles are taken away and the squares put back.
  const lands = [], CELL = 4, SMALL = 1, NEAR = 0.05, THICK = 1.1, laid = new Map();
  s.pieces.forEach((pc, i) => { if (pc.mat === 'ground' && pc.role === 'ground' && s.bodies[i]) lands.push({ i, body: s.bodies[i], pos0: [...pc.pos], x0: pc.pos[0] - pc.size[0] / 2, x1: pc.pos[0] + pc.size[0] / 2, z0: -pc.pos[1] - pc.size[1] / 2, z1: -pc.pos[1] + pc.size[1] / 2, top: pc.pos[2] + pc.size[2] / 2, ...pc.bankBounds, group: s.bodies[i].group, mask: s.bodies[i].collidesWith, down: false }); });
  let tiles = 0;
  const tileOpts = { fixed: true, friction: Math.min(1.5, MATS.ground.friction), group: 1 | GROUND_GROUP };
  /** One tile: over (x0..x1, z0..z1) of the meadow, its top through height `a` at the middle and sloping bx, bz. */
  const groundTile = (list, x0, x1, z0, z1, a, bx, bz) => {
    const nl = Math.hypot(bx, bz, 1), n = [-bx / nl, bz / nl, 1 / nl], k = Math.min(1.45, 1 / n[2]), ql = Math.hypot(n[1], n[0], 1 + n[2]);
    const body = world.addBox({ ...tileOpts, size: [(x1 - x0) * k, (z1 - z0) * k, THICK], position: [(x0 + x1) / 2 - n[0] * THICK / 2, -(z0 + z1) / 2 - n[1] * THICK / 2, a - n[2] * THICK / 2], rotation: [-n[1] / ql, n[0] / ql, 0, (1 + n[2]) / ql] });
    if (body) { list.push(body); tiles++; }
    return Boolean(body);
  };
  const terrain = native?.createGround({
    meadow, structure: s, lands, laid, capacity: TILES, used: () => tiles,
    groundTile, remove(list) { for (const b of list) b.remove(); tiles -= list.length; },
    cell: CELL, near: NEAR,
  });
  /** The ground over a stretch is laid in tiles: one if one lies near enough to all of it, else four stretches each laid so. */
  const layGround = (list, x0, x1, z0, z1, small, cached) => {
    const cx = (x0+x1)/2, cz = (z0+z1)/2;
    const plane = cached === undefined ? fitPlane(meadow,x0,x1,z0,z1) : cached;
    if (!plane) {
      // (ground nobody has dug: as it was for the physics, level, at the height of the square that lay here)
      let top = -1e9; for (const L of lands) if (cx > L.x0 && cx < L.x1 && cz > L.z0 && cz < L.z1) top = Math.max(top, L.top);
      if (top > -1e8) groundTile(list, x0, x1, z0, z1, top, 0, 0);
      return;
    }
    const {a,bx,bz,off,children}=plane;
    if (off <= NEAR || x1 - x0 <= small + 1e-6 || tiles > TILES - 8) { groundTile(list, x0, x1, z0, z1, a, bx, bz); return; }
    layGround(list, x0, cx, z0, cz, small, children?.[0]); layGround(list, cx, x1, z0, cz, small, children?.[1]); layGround(list, x0, cx, cz, z1, small, children?.[2]); layGround(list, cx, x1, cz, z1, small, children?.[3]);
  };
  /** The meadow was dug (or filled again) somewhere in (x0, z0, x1, z1): the physics' ground there is laid again to fit it. */
  const relay = ([x0, z0, x1, z1], coarse = SMALL) => {
    wake();
    const near = lands.filter((L) => L.x1 > x0 && L.x0 < x1 && L.z1 > z0 && L.z0 < z1), cells = new Set();
    if (terrain) {
      for (const L of near) terrain.rebuild(L, coarse);
      rouse((x0 + x1) / 2, -(z0 + z1) / 2, null, Math.max(x1 - x0, z1 - z0) / 2 + 2);
      return;
    }
    for (const L of near) {
      // (how low the ground now lies anywhere over it, and whether any of it has been moved at all)
      // (whether any of the ground over it has been moved. If so it is not taken away, since things are welded to
      // some of them: it stays where it is and nothing touches it any more, the tiles laid over it standing in for it)
      let moved = false;
      for (let z = L.z0; z <= L.z1 + 1e-6 && !moved; z += 0.5) for (let x = L.x0; x <= L.x1 + 1e-6; x += 0.5) if (Math.abs(meadow.dugAt(x, z)) > 0.05) { moved = true; break; }
      if (moved !== L.down) { L.down = moved; if (moved) L.body.setCollisionGroups(0, 0); else L.body.setCollisionGroups(L.group, L.mask); }
      // (what was mortared to it over the hole is mortared to nothing now)
      if (moved) for (const wi of s.weldsOf[L.i]) { if (!s.joints[wi]) continue; const w = s.welds[wi], o = w.a === L.i ? w.b : w.a, pc = s.pieces[o]; if (meadow.dugAt(pc.pos[0], -pc.pos[1]) < -0.12) s.release(o); }
      for (let j = Math.floor(L.z0 / CELL); j * CELL < L.z1; j++) for (let i = Math.floor(L.x0 / CELL); i * CELL < L.x1; i++) cells.add(i + ',' + j);
    }
    // (the oldest holes give up their small tiles first, if there are too many: their ground is laid coarser)
    let small = coarse;
    for (const key of cells) { const old = laid.get(key); if (old) { for (const b of old) b.remove(); tiles -= old.length; laid.delete(key); } }
    if (tiles > TILES * 0.75) small = Math.max(small, 2);
    for (const key of cells) {
      const [i, j] = key.split(',').map(Number), cx = (i + 0.5) * CELL, cz = (j + 0.5) * CELL;
      // (only where a square that lay here has been taken down)
      if (!lands.some((L) => L.down && L.x1 > i * CELL && L.x0 < (i + 1) * CELL && L.z1 > j * CELL && L.z0 < (j + 1) * CELL)) continue;
      const list = [];
      layGround(list, i * CELL, (i + 1) * CELL, j * CELL, (j + 1) * CELL, small);
      if (list.length) laid.set(key, list);
      void cx; void cz;
    }
    // (and whatever stands or lies there is let go, to find its new footing)
    rouse((x0 + x1) / 2, -(z0 + z1) / 2, null, Math.max(x1 - x0, z1 - z0) / 2 + 2);
  };
  meadow.onDig = relay;
  // The same, not all in one frame: a square of the physics' ground at a time (each made whole as it is come to:
  // taken down, what was mortared to it let go, and its tiles laid), so many milliseconds of it a frame, until it
  // is done. For a great hole dug in an instant that is seen through frames the world all but stands still for.
  const relayQ = [];
  const relayLand = (L, small, done, until = Infinity, prepared, limit) => {
    let moved = false;
    for (let z = L.z0; z <= L.z1 + 1e-6 && !moved; z += 0.5) for (let x = L.x0; x <= L.x1 + 1e-6; x += 0.5) if (Math.abs(meadow.dugAt(x, z)) > 0.05) { moved = true; break; }
    if (moved !== L.down) { L.down = moved; if (moved) L.body.setCollisionGroups(0, 0); else L.body.setCollisionGroups(L.group, L.mask); }
    if (moved) for (const wi of s.weldsOf[L.i]) { if (!s.joints[wi]) continue; const w = s.welds[wi], o = w.a === L.i ? w.b : w.a, pc = s.pieces[o]; if (meadow.dugAt(pc.pos[0], -pc.pos[1]) < -0.12) s.release(o); }
    for (let j = Math.floor(L.z0 / CELL); j * CELL < L.z1; j++) for (let i = Math.floor(L.x0 / CELL); i * CELL < L.x1; i++) {
      const key = i + ',' + j;
      if (done.has(key)) continue;
      const old = laid.get(key); if (old) { for (const b of old) b.remove(); tiles -= old.length; laid.delete(key); }
      if (!lands.some((M) => M.down && M.x1 > i * CELL && M.x0 < (i + 1) * CELL && M.z1 > j * CELL && M.z0 < (j + 1) * CELL)) continue;
      const list = [];
      const ready = small===2 && prepared && prepared.revision===meadow.faultRevision();
      const cached = ready ? prepared.fits.get(key) : undefined;
      if (cached !== undefined) prepared.jobs.used++;
      layGround(list, i * CELL, (i + 1) * CELL, j * CELL, (j + 1) * CELL, tiles > TILES * 0.75 ? Math.max(small, 2) : small, cached);
      if (list.length) laid.set(key, list);
      done.add(key);
      // (out of time: this square is come back to next frame, and what of it is done is not done again)
      if (done.size >= limit || performance.now() > until) return false;
    }
    return true;
  };
  const relayWork = (ms) => {
    const t0 = performance.now();
    while (relayQ.length) {
      const job = relayQ[0], [x0, z0, x1, z1] = job.box;
      if (!job.near) { wake(); job.near = lands.filter((L) => L.x1 > x0 && L.x0 < x1 && L.z1 > z0 && L.z0 < z1); job.done = new Set(); }
      // Fitted tiles are cheap to consume but each can queue four new GPU bodies.
      // Bound the subsequent upload as well as the time spent on this loop.
      if (terrain) {
        let cells = 0;
        while (job.k < job.near.length) {
          cells += terrain.rebuild(job.near[job.k++], job.coarse, job.prepared);
          if ((job.prepared && cells >= 16) || performance.now() - t0 > ms) return;
        }
      }
      const limit = job.prepared ? job.done.size + 16 : Infinity;
      while (job.k < job.near.length) {
        if (!relayLand(job.near[job.k], job.coarse, job.done, t0 + ms, job.prepared, limit)) return;
        job.k++;
        if (performance.now() - t0 > ms) return;
      }
      rouse((x0 + x1) / 2, -(z0 + z1) / 2, null, Math.max(x1 - x0, z1 - z0) / 2 + 2);
      relayQ.shift();
    }
  };
  meadow.onDigSoon = (box, coarse = SMALL) => { relayQ.push({ box, coarse, prepared: meadow.takePreparedTiles?.(box), near: null, k: 0, done: null }); };
  // (a tree that stood on a top the Cleave took off the land has nothing under it: it comes down as logs, going the way the top goes)
  meadow.onCap = (inCap, way) => { for (const g of groves) if (g.state === 'stand' && inCap(g.x0, g.z0)) toLogs(g, () => [way.x * 3, -way.z * 3, 1 + Math.random()]); };

  // ================================================================================================ the ground, broken
  // Sods and clods (structures.js): put where the ground is broken, at the height it was, and thrown. Sods are laid
  // over the place like paving that has cracked, each with a corner broken off it; clods anywhere among them.
  const sodKs = [], clodKs = [], rockKs = [];
  for (let k = 0; k < ids.length; k++) { const pc = s.pieces[ids[k]]; if (pc.mat === 'stone' && pc.role === 'pillar') rockKs.push(k); }
  let rockNext = 0;
  // (the weld from each rock to the one before it, in the chain they were built in)
  // (and where each piece and each of those welds was built, to be given back when the meadow is put back)
  const rockHome = rockKs.map((k) => ({ pos: [...s.pieces[ids[k]].pos], rot: [...s.pieces[ids[k]].rot] }));
  const rockWeld = rockKs.map((k, q) => (q === 0 ? -1 : s.weldsOf[ids[k]].find((i) => { const w = s.welds[i]; return w.a === ids[rockKs[q - 1]] || w.b === ids[rockKs[q - 1]]; }) ?? -1));
  const rockAt = rockWeld.map((i) => (i >= 0 ? [...s.welds[i].at] : null));
  for (let k = 0; k < ids.length; k++) { const pc = s.pieces[ids[k]]; if (pc.mat === 'earth') (pc.role === 'sod' ? sodKs : clodKs).push(k); }
  let sodNext = 0, clodNext = 0;
  const lookAttr = mesh.geometry.attributes.aLook, clipAttr0 = mesh.geometry.attributes.aClip;
  const throwOut = (k, at, yaw, vel, spin) => {
    const body = s.bodies[ids[k]];
    if (!body) return;
    cap[k] = null;
    if (compOf[k] >= 0 && comps[compOf[k]]) comps[compOf[k]].live = true;
    body.setFixed(false);
    body.set({ position: at, rotation: [0, 0, Math.sin(yaw / 2), Math.cos(yaw / 2)], velocity: vel, angularVelocity: spin });
  };

  /** A point (or a direction) of the physics' own, into a block's own frame. */
  const local = (k, v, out) => out.copy(v).applyQuaternion(inv.set(-rot[k * 4], -rot[k * 4 + 1], -rot[k * 4 + 2], rot[k * 4 + 3]));
  const treeState = (g) => ({ state: g.state, flag: g.flag, O: [...g.O], Q: [...g.Q], strip: g.strip, stripTo: g.stripTo, move: g.move ? JSON.parse(JSON.stringify(g.move)) : null, pivot: [...g.pivot], L: g.L, stump: g.stump ? [...g.stump] : null, burnt: g.tree.burnt, frost: g.tree.frost, burning: g.tree.burning });
  function putBack(fromTime = false) {
    relayQ.length = 0;
    if (!fromTime) terrain?.reset();
    wake();
    outgoing.length = 0; holeAt = null; holeFar = Infinity; moonFar = null; moonWant.clear(); eaten.clear(); hung.length = 0; gliding.clear();
    easing = 0; mendIn = 0; world.gravity = [0, 0, -GRAVITY];
    if (!fromTime) for (const g of groves) api.memory.setTree(g.n, trees0[g.n], true);
    pos.set(pos0); rot.set(rot0);
    for (let k = 0; k < ids.length; k++) {
      cap[k] = null;
      const body = s.bodies[ids[k]];
      if (!body || partOfK[k]) continue;
      body.set({ position: [pos0[k * 3], pos0[k * 3 + 1], pos0[k * 3 + 2]], rotation: [rot0[k * 4], rot0[k * 4 + 1], rot0[k * 4 + 2], rot0[k * 4 + 3]], velocity: [0, 0, 0], angularVelocity: [0, 0, 0] });
      body.setFixed(true);
    }
    // (Earth's rock: each piece is the piece on its shelf again, and the shelf's welds lie where they were built)
    rockKs.forEach((k, q) => { const pc = s.pieces[ids[k]]; pc.pos = [...rockHome[q].pos]; pc.rot = [...rockHome[q].rot]; if (rockWeld[q] >= 0) s.welds[rockWeld[q]].at = [...rockAt[q]]; }); rockNext = 0;
    const mended = s.remakeAll();
    putBackAt = performance.now(); remend.length = 0;
    sortOut(); noBeds();
    for (const C of comps) C.live = false;
    // (the welds are given what they first carried once the physics has taken a step: until then nothing is let go)
    renewing = true;
    const cutAttr = mesh.geometry.attributes.aCut; cutAttr.array.fill(0); cutAttr.needsUpdate = true;
    const clipAttr = mesh.geometry.attributes.aClip; clipAttr.array.fill(0); clipAttr.needsUpdate = true;
    halves.length = 0; mesh.count = ids.length; rounds.count = lumps.count = lumpTops.count = lumpAll.count = wedges.count = mesh.count;
    seenP.fill(1e9);
    if (binding) {
      if (!fromTime) native.banks.reset();
      binding.reset = true; halvesNew = false; smoothing = false; snapAt = -1e9;
      draw();
      if (stirred) { PT.tex.needsUpdate = true; stirred = false; }
    }
    return { mended };
  }
  const treeByObject = native ? new Map(groves.map((g) => [g.tree, g])) : null;
  const api = {
    mesh, world, structure: s, count: ids.length,
    get broken() { return s.broken; },
    /** For looking into it: each piece raised within r of (x, z): its role, where it was raised and where it is now (x, height, z), and how far it has turned. */
    peek(x, z, r) { const out = [], f = (v) => Math.round(v * 100) / 100; for (let k = 0; k < ids.length; k++) { const P = s.pieces[ids[k]], a = P.pos; if (P.role === 'ground' || Math.hypot(a[0] - x, a[1] + z) > r) continue; out.push({ role: P.role, was: [f(a[0]), f(a[2]), f(-a[1])], is: [f(pos[k * 3]), f(pos[k * 3 + 2]), f(-pos[k * 3 + 1])], w: f(rot[k * 4 + 3]) }); } return out; },
    /** How many blocks have moved more than half a metre from where they were built. */
    get fallen() { let f = 0; for (let k = 0; k < ids.length; k++) { const a = s.pieces[ids[k]].pos; if (Math.hypot(pos[k * 3] - a[0], pos[k * 3 + 1] - a[1], pos[k * 3 + 2] - a[2]) > 0.5) f++; } return f; },
    update(dt) {
      hungDone = false;
      { const now = performance.now(); if (frameAt) frameMs += (Math.min(120, now - frameAt) - frameMs) * 0.08; frameAt = now; }
      // (on time: within an eighth of the shortest they have lately been. Late, the physics' share comes down a quarter to one a second; on time, it goes back up an eighth a second)
      if (frameMs < best) best = frameMs; else best += (frameMs - best) * 0.0005;
      if (asleep) { /* (kept as it was: a card that was behind will be behind again) */ } else if (frameMs > Math.max(8, best * 1.125)) share = Math.max(0.5, share - 0.004 * Math.min(4, frameMs / best)); else share = Math.min(2, share + 0.002);
      if (relayQ.length) relayWork(2.5);
      if (replay) { draw(); for (const g of groves) { if (g.state !== 'stand' && g.state !== 'logs') follow(g); show(g); } if (stirred) { PT.tex.needsUpdate = true; stirred = false; } return; }
      // Keep two final draw polls for pending readback. A tree can still be
      // falling by hand when the solver sleeps, and Gaze animates with no
      // physics step at all. Both paths continue to publish their poses.
      if (native && asleep && !binding.replay && !treeMotion && !handMotion && !stirred &&
          !renewing && !remend.length && !outgoing.length && mendIn <= 0 && easing <= 0 && ++sleepFrames > 2) {
        stir = 0; behind *= 0.95; return;
      }
      handMotion = false;
      if (easing > 0) { easing = Math.max(0, easing - dt); world.gravity = [0, 0, -GRAVITY * (1 - easing / EASE) ** 2]; }
      // (what a singularity held is given back to the physics, so many a frame: let go first, then set moving, as letting go stills a body)
      for (let n = 0; n < OUT && outgoing.length; n++) {
        const o = outgoing.pop(), own = cap[o.k], body = s.bodies[ids[o.k]];
        if (!own || !body) continue;
        body.setFixed(false);
        body.set({ position: [...own.p], rotation: [...own.q], velocity: o.vel, angularVelocity: own.ax.map((v) => v * own.spin) });
        cap[o.k] = null;
      }
      if (dt > 0 && !(asleep && mendIn <= 0 && easing <= 0)) stepPhysics(dt); else behind *= 0.95;
      // (welds seen broken just after everything was put back: made again, taken out of the tale of what has broken, and all given what they first carried once more)
      if (remend.length && dt > 0) { for (const i of remend.splice(0)) { if (s.reweld(i)) { remended++; const at = s.order.lastIndexOf(i); if (at >= 0) s.order.splice(at, 1); } } wake(); renewing = true; }
      if (renewing && dt > 0 && s.renew()) renewing = false;
      // (welds made again by the spell of time are unbreakable for a moment, then as strong as they were)
      if (dt > 0 && mendIn > 0 && (mendIn -= dt) <= 0 && s.rearm(350) > 0) mendIn = 1e-6;
      bedDt = dt; draw(); bedDt = 0; grow(dt);
      if (dt > 0) { if (stir > 1.5e-3 || cap.some((c) => c && !c.squash)) wake(); else if ((quiet += dt) > 2.5 && !asleep && !renewing && !hung.length && mendIn <= 0 && easing <= 0 && !outgoing.length) { asleep = true; holdAll(); } }
    },
    /** Whether the physics is resting (nothing has moved for a while), and how far the piece that moved most went last frame. */
    get asleep() { return asleep; },
    /** Match the same initial solver budget as main.js after Auto or a settings change. */
    regrade(name) {
      const low = name.startsWith('low'), next = low ? 0.6 : name === 'medium' ? 1 : 2;
      if (next === gradeShare) return;
      // If a sustained hit has already pushed us below Low's budget,
      // dropping visual quality must not make the solver more expensive.
      const reducing = next < gradeShare, seed = low ? 1 : 0;
      gradeShare = next;
      share = reducing ? Math.min(next, share) : next;
      rung = reducing ? Math.max(seed, rung) : seed;
      easy = timeIn = 0; took.length = 0; known = false;
    },
    /** The card and the physics: its time for a step (ms), the frame's length (ms), and how far the physics is being held back for it (0 not at all, toward 1). */
    get card() { return { step: stepMs * slowCard, frame: frameMs, behind, clock: cardClock, every: world.dt, passes: solver.params.iterations, rung, share, best }; },
    get behind() { return behind; },
    /** How many loose pieces have been put to rest by themselves. */
    get abed() { return abedN; },
    /** How many welds have been made again for being seen broken just after the meadow was put back. */
    get remended() { return remended; },
    /** Which they are (as the structure numbers its pieces): for looking into it. */
    get resting() { const out = []; for (let k = 0; k < abed.length; k++) if (abed[k]) out.push(ids[k]); return out; },
    /**
     * The ground about (x, z) is broken up and thrown out, as far as r: so many sods from where the turf was, laid as
     * it lay, and so many clods. `power`: how hard (1: a great blast). They go up and outward from the middle; what
     * was nearest the middle goes highest. (Call it once the hole is dug: they start from where the ground was.)
     */
    /**
     * A piece of rock off its shelf, set at p (the meadow's measures) lying along d, and held fast there as all that
     * stands is: until a spell reaches it, and then it falls as any stone does (earth.js raises its pillars of these).
     * The oldest is taken again once all have been used. Says which piece it is, or -1.
     */
    rock(p, d, join = false) {
      if (!rockKs.length) return -1;
      const q0 = rockNext++ % rockKs.length, k = rockKs[q0], body = s.bodies[ids[k]];
      if (!body) return -1;
      cap[k] = null;
      const P = toPhys(p), D = toPhys(d), l = Math.hypot(D[0], D[1], D[2]) || 1;
      let q = [-D[1] / l, D[0] / l, 0, 1 + D[2] / l];
      const ql = Math.hypot(...q); q = ql < 1e-4 ? [1, 0, 0, 0] : q.map((v) => v / ql);
      body.set({ position: P, rotation: q, velocity: [0, 0, 0], angularVelocity: [0, 0, 0] });
      body.setFixed(true);
      for (let a = 0; a < 3; a++) pos[k * 3 + a] = P[a];
      for (let a = 0; a < 4; a++) rot[k * 4 + a] = q[a];
      query?.move(k);
      // (it is that piece now, where it is: so a weld made to it is made as it lies)
      const pc = s.pieces[ids[k]]; pc.pos = [...P]; pc.rot = [...q];
      // (no longer joined to the next in the chain, which may be of some other pillar)
      const wn = rockWeld[(q0 + 1) % rockKs.length]; if (wn >= 0 && s.joints[wn]) s.cut(wn);
      // joined to the piece before it, if that is of the same pillar: welded where the two meet; else free of it
      const wp = rockWeld[q0];
      if (wp >= 0) {
        if (s.joints[wp]) s.cut(wp);
        if (join) { const half = (pc.size[2] / 2) / l; s.welds[wp].at = [P[0] - D[0] * half, P[1] - D[1] * half, P[2] - D[2] * half]; s.reweld(wp); }
      }
      // (its company: out of the shelf's, into its pillar's: that of the piece before it, if it is joined to that; else a new one)
      { const old = comps[compOf[k]]; if (old) { const i = old.ks.indexOf(k); if (i >= 0) old.ks.splice(i, 1); }
        const kp = rockKs[(q0 + rockKs.length - 1) % rockKs.length], cp = join && wp >= 0 ? comps[compOf[kp]] : null;
        let c = cp && cp.rock ? compOf[kp] : -1;
        if (c < 0) { c = comps.length; comps.push({ ks: [], lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9], live: false, rock: true }); }
        const C = comps[c]; compOf[k] = c; C.ks.push(k);
        for (let a = 0; a < 3; a++) { C.lo[a] = Math.min(C.lo[a], P[a] - 1.6); C.hi[a] = Math.max(C.hi[a], P[a] + 1.6); } }
      wake();
      return k;
    },
    /** Whether a piece has been let go (a spell reached it, or what it stood on). */
    loose(k) { const C = comps[compOf[k]]; return !C || C.live; },
    /** A piece is held fast again where it is (a pillar that smashed through something keeps its own pieces standing). */
    keep(k) { const C = comps[compOf[k]], body = s.bodies[ids[k]]; if (!C || !body || cap[k]) return; C.live = false; body.set({ velocity: [0, 0, 0], angularVelocity: [0, 0, 0] }); body.setFixed(true); },
    /** A piece is let go: what held it up is gone. */
    drop(k) { const C = comps[compOf[k]]; if (C && !C.live) { letGo(C); wake(); } },
    heave(x, z, r, { sods = 24, clods = 48, power = 1, up = 1 } = {}) {
      wake();
      const rnd = (v) => (Math.random() - 0.5) * 2 * v;
      for (let q = 0; q < sods && sodKs.length; q++) {
        const k = sodKs[sodNext++ % sodKs.length], sz = s.pieces[ids[k]].size;
        const a = q * 2.39996 + rnd(0.3), f = Math.sqrt((q + 0.5) / sods), rr = r * 0.92 * f, px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr;
        const turf = meadow.grassAt(px, pz) > 0.2 || meadow.dugAt(px, pz) < -0.05, h = meadow.ground(px, pz) - Math.min(0, meadow.dugAt(px, pz));
        // (a corner broken off it: no two the same)
        const t = Math.random() * 6.283, mx = Math.cos(t), my = Math.sin(t), reach = (Math.abs(mx) * sz[0] + Math.abs(my) * sz[1]) / 2;
        clipAttr0.setXYZW(k, -mx, -my, rnd(0.25), -reach * (0.45 + 0.3 * Math.random()));
        lookAttr.setX(k, turf ? 11 : 12);
        const out = (1.5 + 6 * f) * power * (0.6 + 0.7 * Math.random()), lift = (5 + 6 * (1 - f)) * power * up * (0.6 + 0.7 * Math.random());
        throwOut(k, [px, -pz, h + sz[2] / 2 + 0.1], Math.random() * 6.283, [Math.cos(a) * out, -Math.sin(a) * out, lift], [rnd(4), rnd(4), rnd(2.5)]);
      }
      for (let q = 0; q < clods && clodKs.length; q++) {
        const k = clodKs[clodNext++ % clodKs.length];
        const a = Math.random() * 6.283, f = Math.sqrt(Math.random()), rr = r * f, px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr, h = meadow.ground(px, pz) - Math.min(0, meadow.dugAt(px, pz));
        clipAttr0.setXYZW(k, 0, 0, 0, 0); lookAttr.setX(k, 12);
        const out = (2 + 9 * f) * power * (0.4 + Math.random()), lift = (6 + 9 * (1 - f)) * power * up * (0.4 + Math.random());
        throwOut(k, [px, -pz, h + 0.2 + 0.5 * Math.random()], Math.random() * 6.283, [Math.cos(a) * out, -Math.sin(a) * out, lift], [rnd(9), rnd(9), rnd(9)]);
      }
      lookAttr.needsUpdate = true; clipAttr0.needsUpdate = true;
    },
    /** How many tiles of dug ground are laid in the physics, and over how many squares. */
    get tiles() { return [tiles, laid.size, lands.filter((L) => L.down).length]; },
    /**
     * What the Cleave lifted is carried up off its cut (fast: it is there in a fifth of a second, by the clock on the
     * wall, not the world's slowed one), held, and after a second let go, turning over as it falls.
     */
    hang(realDt) {
      if (!hung.length) return 0;
      // (once a frame: in a fight there are two Cleaves, and each calls this)
      if (hungDone) return hung.length;
      hungDone = true;
      wake();
      for (let h = hung.length - 1; h >= 0; h--) {
        const H = hung[h];
        H.t += realDt;
        // (a glide: along the cut from rest, ever faster, for as long as it was given, and let go at the end of it)
        const u = Math.min(1, H.t / (H.glide ?? SNAP)), e = H.glide ? u * u : 1 - (1 - u) ** 3, done = H.t >= (H.glide ?? HANG);
        if (!H.put || done || H.glide) {
          for (let i = 0; i < H.ks.length; i++) {
            const k = H.ks[i], body = s.bodies[ids[k]];
            if (!body || cap[k]) continue;
            const p = [H.from[i][0] + H.D[0] * e, H.from[i][1] + H.D[1] * e, H.from[i][2] + H.D[2] * e];
            if (done) { body.setFixed(false); body.set({ position: p, rotation: H.q[i], velocity: H.v[i], angularVelocity: H.spin }); }
            else body.set({ position: p, rotation: H.q[i], velocity: [0, 0, 0], angularVelocity: [0, 0, 0] });
          }
          if (u >= 1) H.put = true;
        }
        if (done) { if (H.glide) for (const k of H.ks) gliding.delete(k); hung.splice(h, 1); }
      }
      return hung.length;
    },
    /** For looking into it: everything is let go at once, to stand by its welds alone. */
    rouseAll() { wake(); rouseAll(); },
    get stir() { return stir; },
    /**
     * All of it as it was raised: every piece where it stood and held fast, whatever a spell had hold of let out of
     * it, every weld whole and carrying what it first carried, every tree standing. (Nothing is worked out from how
     * things came to be as they are: it is all simply put back.)
     */
    reset() { return putBack(); },
    /** For the spell of time: where every piece is drawn (written to while time is gone back over), what has broken, and each tree as it is. */
    memory: {
      pos, rot, breaks, count: ids.length,
      /** Pieces built one inside another (boxes that lie square, by more than `by` every way): they burst apart when the physics starts. For looking into what goes wrong. */
      overlaps(by = 0.015, ground = false) {
        const P = s.pieces, sq = P.map((p) => Math.abs(p.rot[3]) > 0.9999), out = [];
        for (let i = 0; i < P.length; i++) if (sq[i] && (ground || P[i].mat !== 'ground')) for (let j = i + 1; j < P.length; j++) if (sq[j] && (ground ? (P[i].mat === 'ground') !== (P[j].mat === 'ground') : P[j].mat !== 'ground')) {
          let o = Infinity; for (let a = 0; a < 3; a++) o = Math.min(o, (P[i].size[a] + P[j].size[a]) / 2 - Math.abs(P[i].pos[a] - P[j].pos[a]));
          if (o > by) out.push(`${P[i].role}/${P[i].mat} in ${P[j].role}/${P[j].mat} by ${o.toFixed(2)} @${P[i].pos[0].toFixed(1)},${(-P[i].pos[1]).toFixed(1)},h${P[i].pos[2].toFixed(1)}`);
        }
        return out;
      },
      /** A trial: every piece further than r from (x, z) is held fast (or let go again), to see what the physics costs with only some of it live. */
      get live() { return comps.filter((C) => C.live).reduce((n, C) => n + C.ks.length, 0); },
      get companies() { return comps.length; },
      holdFar(x, z, r, on = true) { let n = 0; for (let k = 0; k < ids.length; k++) { const body = s.bodies[ids[k]]; if (!body || partOfK[k] || cap[k]) continue; if (Math.hypot(pos[k * 3] - x, -pos[k * 3 + 1] - z) > r) { body.setFixed(on); n++; } } wake(); return n; },
      /** What a piece is (for looking into what goes wrong). */
      what: (k) => { const p = s.pieces[ids[k]]; return `${p.role}/${p.mat}${p.manual ? '/manual' : ''} welds ${s.weldsOf[ids[k]].length} held ${s.weldsOf[ids[k]].filter((i) => s.joints[i]).length}`; },
      get replay() { return replay; },
      set replay(v) {
        // Time writes raw poses directly. Scan all extras during replay
        // and publish the final interpolation before the first live query.
        if (query && replay && !v) query.refresh();
        replay = v;
      },
      groves,
      treeAt(n) { return treeState(groves[n]); },
      trees() { return groves.map(treeState); },
      ...(bridge ? { native: binding, banks: native.banks, terrainStats: terrain.stats, cuts: bridge.cuts,
        // Time stores sparse pose deltas. On the final step back to a clean
        // world, use the settled building poses before drawing and rewelding.
        // Tree logs and loose spell objects have separate histories.
        rewindBuildings() {
          for (let k = 0; k < ids.length; k++) if (binding.isOwner[k]) {
            const p = 3 * k, q = 4 * k;
            for (let i = p; i < p + 3; i++) pos[i] = pos0[i];
            for (let i = q; i < q + 4; i++) rot[i] = rot0[i];
          }
        },
        setCuts(snapshot) { bridge.setCuts(snapshot); halvesNew = true; wake(); } } : {}),
      /** A tree is put back as it was. `live`: time is let go again there, so its trunk in the physics is put back too. */
      setTree(n, o, live) {
        const g = groves[n], t = g.tree, logs = o.state === 'logs';
        g.state = o.state; g.flag = o.flag; g.O = [...o.O]; g.Q = [...o.Q]; g.strip = o.strip; g.stripTo = o.stripTo; g.move = o.move ? JSON.parse(JSON.stringify(o.move)) : null;
        // (a tree the Cleave cut: where it was cut, and what of it stood)
        if (o.pivot) { g.pivot = [...o.pivot]; g.L = o.L; g.stump = o.stump ? new Set(o.stump) : null; }
        for (const p of g.parts) if (p.k >= 0) { p.log = logs; logK[p.k] = logs ? 1 : 0; s.pieces[ids[p.k]].fixed = !logs; }
        t.burnt = o.burnt; t.frost = o.frost; t.burning = o.burning;
        if (logs) { t.clumps.length = 0; t.gone = true; if (native) t.down = true; }
        else {
          if (!t.clumps.length) for (const c of g.clumps0) t.clumps.push([...c]);
          t.gone = false;
          if (o.state === 'stand') { t.clumps.forEach((c, i) => { c[0] = g.clumps0[i][0]; c[1] = g.clumps0[i][1]; c[2] = g.clumps0[i][2]; }); t.x = g.home[0]; t.y = g.home[1]; t.z = g.home[2]; t.down = false; }
          else { t.down = true; follow(g); }
        }
        meadow.treeChanged(t);
        if (native) g.painted = null;
        g.shown = true; show(g);
        if (!live) return;
        // (a tree that was in the air in something's grip has nothing holding it now: it comes down as logs)
        if (o.state === 'held') { const v = o.move?.v ?? [0, 0, 0]; toLogs(g, () => [v[0], v[1], v[2]]); return; }
        for (const p of g.parts) {
          const body = p.k >= 0 ? s.bodies[ids[p.k]] : null;
          if (!body || logs) continue;
          body.setFixed(true);
          if (o.state === 'stand') body.set({ position: [...p.rest], rotation: [...p.rot0] });
        }
        if (o.state === 'fall') park(g); else if (o.state === 'lying') lay(g);
      },
      /** The physics is put where the pieces are drawn, going as `vel` and `spin` say (three numbers a piece), and all but the first `kept` breaks are mended. */
      restore(vel, spin, kept) {
        // Fully restored structures are already balanced. Releasing them
        // and easing gravity onto new welds bends an entire district a
        // second time. Keep those original solver records and fixed poses.
        // Terrain, scorch marks and tree state belong to Time's own journal.
        if (bridge && kept === 0 && !relayQ.length && !bridge.cuts() &&
            groves.every((g) => g.state === 'stand') && bridge.atRest(pos0, rot0, vel, spin)) {
          const { mended } = putBack(true);
          return { set: ids.length, mended };
        }
        wake();
        let set = 0, mended = 0, moving = 0;
        const put = [], made = new Set();
        for (let k = 0; k < ids.length; k++) {
          if (partOfK[k] && !logK[k]) continue;
          const body = s.bodies[ids[k]];
          if (!body) continue;
          const bp = body.position, bq = body.rotation, held = cap[k] !== null;
          const going = Math.abs(vel[k * 3]) + Math.abs(vel[k * 3 + 1]) + Math.abs(vel[k * 3 + 2]) + Math.abs(spin[k * 3]) + Math.abs(spin[k * 3 + 1]) + Math.abs(spin[k * 3 + 2]) > 1e-4;
          const moved = Math.abs(bp[0] - pos[k * 3]) + Math.abs(bp[1] - pos[k * 3 + 1]) + Math.abs(bp[2] - pos[k * 3 + 2]) > 1e-3 || Math.abs(bq[0] * rot[k * 4] + bq[1] * rot[k * 4 + 1] + bq[2] * rot[k * 4 + 2] + bq[3] * rot[k * 4 + 3]) < 0.99999;
          if (!held && !going && !moved) continue;
          if (held) cap[k] = null;
          if (going) moving++;
          letGo(comps[compOf[k]]);
          body.setFixed(false);
          body.set({ position: [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]], rotation: [rot[k * 4], rot[k * 4 + 1], rot[k * 4 + 2], rot[k * 4 + 3]], velocity: [vel[k * 3], vel[k * 3 + 1], vel[k * 3 + 2]], angularVelocity: [spin[k * 3], spin[k * 3 + 1], spin[k * 3 + 2]] });
          set++; put.push(ids[k]);
        }
        while (breaks.length > kept) { const i = breaks.pop(); for (const id of [s.welds[i].a, s.welds[i].b]) { const k = kOf.get(id); if (k !== undefined) letGo(comps[compOf[k]]); } if (s.reweld(i)) { mended++; made.add(i); } }
        // (a weld that holds remembers how far it has bent: those of every piece put back are made afresh, or they would snap at finding it unbent)
        for (const id of put) for (const i of s.weldsOf[id]) if (s.joints[i] && !made.has(i)) { made.add(i); if (s.remake(i)) mended++; }
        // Welds made again carry nothing at first. If the world is at rest where time was let go, its weight is let
        // down on them gently (as it is when the buildings are first raised), or tall slender things whip and shed
        // their poles; if things are in the air, weight stays as it is and they fall as they were falling.
        if (mended) { s.holdAbout(); easing = moving === 0 ? EASE : 0; mendIn = 4 + easing; }
        return { set, mended };
      },
    },
    /** How many trees no longer stand. */
    get treesDown() { return groves.filter((g) => g.state !== 'stand').length; },
    treeFall(tree, dx, dz) {
      const g = treeByObject?.get(tree);
      if (g?.state !== 'stand') return false;
      const l = Math.hypot(dx, dz) || 1;
      fall(g, dx / l, -dz / l);
      return true;
    },
    /** Whoever walks is kept out of what still stands where it was built (f: their feet, moved if need be). What has fallen, or is only set down, they walk through. */
    block(f) {
      if (binding) meadow.vale.destruction.block(f);
      if (!query || replay || query.pillars(f)) blockIn(f, partOfK, binding?.pillars);
    },
    /** How far along a line from o (the meadow's own measures) the first block is, within `max`; or null. */
    /**
     * A thin cut from a to b (the Shrine's, domain.js): the blocks within `wide` of it are let go and thrown off to
     * either side of it, a tree it crosses is felled. Says how many blocks.
     */
    slash(a, b, wide, speed) {
      const A = toPhys(a), Bp = toPhys(b), E = [Bp[0] - A[0], Bp[1] - A[1], Bp[2] - A[2]], L2 = E[0] * E[0] + E[1] * E[1] + E[2] * E[2] || 1e-6;
      // across the cut: square to it and as level as may be
      let N = [-E[1], E[0], 0]; const nl = Math.hypot(...N); N = nl > 1e-4 ? N.map((v) => v / nl) : [1, 0, 0];
      let n = 0;
      for (const g of groves) {
        if (g.state !== 'stand') continue;
        // (its trunk, from its foot up: is the cut near it at a height the trunk is)
        const px = g.x0 - ox, py = -(g.z0 - oz), t = Math.max(0, Math.min(1, ((px - A[0]) * E[0] + (py - A[1]) * E[1]) / Math.max(1e-6, E[0] * E[0] + E[1] * E[1])));
        const qx = A[0] + E[0] * t, qy = A[1] + E[1] * t, qz = A[2] + E[2] * t;
        if (Math.hypot(qx - px, qy - py) > wide + 0.5 || qz < g.pivot[2] - 0.3 || qz > g.pivot[2] + g.H * 0.8) continue;
        const side = (px - qx) * N[0] + (py - qy) * N[1] >= 0 ? 1 : -1;
        fall(g, N[0] * side, N[1] * side);
      }
      for (let k = 0; k < ids.length; k++) {
        const body = s.bodies[ids[k]];
        if (!body || (partOfK[k] && !logK[k]) || cap[k]) continue;
        const x = pos[k * 3], y = pos[k * 3 + 1], z = pos[k * 3 + 2];
        if (z < -60) continue;
        const t = Math.max(0, Math.min(1, ((x - A[0]) * E[0] + (y - A[1]) * E[1] + (z - A[2]) * E[2]) / L2)), dx = x - A[0] - E[0] * t, dy = y - A[1] - E[1] * t, dz = z - A[2] - E[2] * t;
        const sz = s.pieces[ids[k]].size;
        if (Math.hypot(dx, dy, dz) > wide + Math.max(sz[0], sz[1], sz[2]) * 0.5) continue;
        s.release(ids[k]);
        const side = dx * N[0] + dy * N[1] >= 0 ? 1 : -1, m = s.mass[ids[k]], v = speed * (0.6 + 0.8 * Math.random());
        body.applyImpulse([N[0] * side * v * m, N[1] * side * v * m, (0.3 + Math.random()) * v * 0.4 * m]);
        body.applyAngularImpulse([(Math.random() - 0.5) * m * 2, (Math.random() - 0.5) * m * 2, (Math.random() - 0.5) * m * 2]);
        n++;
      }
      wake();
      rouse((A[0] + Bp[0]) / 2, (A[1] + Bp[1]) / 2, (A[2] + Bp[2]) / 2, Math.sqrt(L2) / 2 + 3);
      return n;
    },
    /** Where some block within r of c is (the meadow's measures), or null: one picked at random. */
    someNear(c, r) {
      const pc = toPhys(c);
      for (let tries = 0; tries < 40; tries++) {
        const k = Math.floor(Math.random() * ids.length);
        if (partOfK[k] && !logK[k]) continue;
        const x = pos[k * 3], y = pos[k * 3 + 1], z = pos[k * 3 + 2];
        if (z > -60 && Math.hypot(x - pc[0], y - pc[1]) < r) return { x: ox + x, y: z, z: oz - y };
      }
      return null;
    },
    ray(o, d, max) {
      const nearest = binding ? meadow.vale.destruction.ray(o, d, max) : null;
      const po = toPhys(o), best = { t: nearest ?? max, any: nearest != null };
      const scan = query && !replay;
      const n = scan ? query.ray(o, d, best.t) : (extras?.length ?? ids.length);
      const list = scan ? query.hits : extras;
      for (let j = 0; j < n; j++) {
        const k = list ? list[j] : j;
        const h = s.pieces[ids[k]].size;
        P.set(po[0] - pos[k * 3], po[1] - pos[k * 3 + 1], po[2] - pos[k * 3 + 2]);
        // (a quick look first: is the line anywhere near it)
        const along = -(P.x * d.x + P.y * -d.z + P.z * d.y);
        if (binding) {
          const reach2 = (h[0] ** 2 + h[1] ** 2 + h[2] ** 2) * 0.25;
          if (P.lengthSq() - along * along > reach2 || (along < 0 && along * along > reach2) || (along > best.t && (along - best.t) ** 2 > reach2)) continue;
        } else if (along < -1 || along > best.t + 1) continue;
        local(k, P, loc); local(k, P.set(d.x, -d.z, d.y), dl);
        let t0 = 0, t1 = best.t, hit = true;
        for (let a = 0; a < 3 && hit; a++) {
          const lo = loc.getComponent(a), dd = dl.getComponent(a), half = h[a] / 2;
          if (Math.abs(dd) < 1e-6) { if (Math.abs(lo) > half) hit = false; continue; }
          let ta = (-half - lo) / dd, tb = (half - lo) / dd;
          if (ta > tb) [ta, tb] = [tb, ta];
          t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
          if (t0 > t1) hit = false;
        }
        if (hit) { best.t = t0; best.any = true; }
      }
      return best.any ? best.t : null;
    },
    /** Whether a ball of radius r at p touches any block (`noRock`: earth's own rock is not counted). */
    touches(p, r, noRock = false) {
      if (binding && meadow.vale.destruction.touches(p, r)) return true;
      const pp = toPhys(p);
      const scan = query && !replay;
      const n = scan ? query.sphere(p, r) : (extras?.length ?? ids.length);
      const list = scan ? query.hits : extras;
      for (let j = 0; j < n; j++) {
        const k = list ? list[j] : j;
        const h = s.pieces[ids[k]].size;
        if (noRock && s.pieces[ids[k]].role === 'pillar') continue;
        if (binding) {
          const dx = pp[0] - pos[k * 3], dy = pp[1] - pos[k * 3 + 1], dz = pp[2] - pos[k * 3 + 2];
          if (dx * dx + dy * dy + dz * dz > (h[0] ** 2 + h[1] ** 2 + h[2] ** 2) * 0.5 + 2 * r * r) continue;
        }
        local(k, P.set(pp[0] - pos[k * 3], pp[1] - pos[k * 3 + 1], pp[2] - pos[k * 3 + 2]), loc);
        const dx = Math.max(Math.abs(loc.x) - h[0] / 2, 0), dy = Math.max(Math.abs(loc.y) - h[1] / 2, 0), dz = Math.max(Math.abs(loc.z) - h[2] / 2, 0);
        if (dx * dx + dy * dy + dz * dz < r * r) return true;
      }
      return false;
    },
    // One impulse per piece as the fault races forward. The physics uses (x,-z,y).
    // Freeze band membership before any impulse, so a flying block cannot be hit twice.
    wakeBank(origin, forward, mid) {
      wake();
      rouse(origin.x + forward.x * mid, -origin.z - forward.z * mid, null, Math.min(49, 17 + mid));
    },
    bankGrid() { return {cell:CELL,near:NEAR}; },
    bankSizes() {
      const sizes=new Float64Array(ids.length*3);
      for(let k=0;k<ids.length;k++) sizes.set(s.pieces[ids[k]].size,k*3);
      return sizes;
    },
    bankSnapshot(origin,forward,planner) { return planner.banks(pos,origin,forward); },
    crushBank(origin, forward, lo, hi, snapshot, energy, strip) {
      const forces=snapshot(strip);
      world.batchRemovals(() => this.crushStrip(origin, forward, lo, hi, energy, forces));
    },
    crushStrip(origin, forward, lo, hi, energy, forces) {
      native?.banks.rift?.(origin, forward, lo, hi);
      wake();
      const fx = forward.x,
        fy = -forward.z,
        rx = fy,
        ry = -fx;

      // Split trunks on the fault; uproot the next row so crowns come to rest over the rim.
      for (const tree of groves) {
        if(tree.state!=='stand')continue;
        const x=tree.pivot[0]-origin.x, y=tree.pivot[1]+origin.z;
        const dist=x*fx+y*fy, side=x*rx+y*ry;
        if(dist<lo || dist>=hi || Math.abs(side)>Math.min(54,12+dist))continue;
        const inward=-Math.sign(side||1);
        if(Math.abs(side)<12 || (Math.abs(side)<30 && Math.sin(7*side+dist)>.5)){
          toLogs(tree,()=>[fx*3+rx*inward*9,fy*3+ry*inward*9,4+Math.random()*8]);
        }else{
          const f=Math.sin(dist*2.23)*.7;
          fall(tree,rx*inward+fx*f,ry*inward+fy*f);
        }
      }
      for (let i=0; i<forces.length; i+=8) {
        const k=forces[i], id=ids[k], body=s.bodies[id];
        if (!body || (partOfK[k] && !logK[k])) continue;
        const mass = s.mass[id];
        s.release(id);
        const crush=forces[i+1]*energy*forces[i+2];
        const scatter=forces[i+4];
        const lift=(forces[i+3]+Math.random()*9*scatter-forces[i+5])*forces[i+6];
        const along = 2.8 + (Math.random() - 0.5) * 6 * scatter;
        body.applyImpulse([(rx * crush + fx * along) * mass, (ry * crush + fy * along) * mass, lift * mass]);
        const spin = mass * forces[i+7];
        body.applyAngularImpulse([
          (Math.random() - 0.5) * spin,
          (Math.random() - 0.5) * spin,
          (Math.random() - 0.5) * spin * 0.6,
        ]);
      }
    },
    /** Something bursts at p: the blocks nearest are torn from their welds, and all within `radius` are thrown from it.
     * (Thrown hard: a block low in a wall is pinned by the weight on it, and at under 10 m/s it stops within a hand's breadth.) */
    /** Infinite Void (merefield.js): every loose piece within `r` of p stops where it is and is held there, until
     * `voidRelease`. What stands held fast by its welds already is left as it is. Returns how many it holds. */
    voidHold(p, r) {
      const held = (this._voidHeld ??= new Set());
      const c = toPhys(p);
      for (let k = 0; k < ids.length; k++) {
        const body = s.bodies[ids[k]];
        if (!body || body.fixed || cap[k] || (partOfK[k] && !logK[k])) continue;
        const j = k * 3;
        if (Math.hypot(pos[j] - c[0], pos[j + 1] - c[1], pos[j + 2] - c[2]) > r) continue;
        body.set({ velocity: [0, 0, 0], angularVelocity: [0, 0, 0] });
        body.setFixed(true);
        held.add(body);
      }
      if (held.size) wake();
      return held.size;
    },
    /** ...and lets them all go again, to fall. */
    voidRelease() {
      const held = this._voidHeld;
      if (!held?.size) return;
      wake();
      for (const body of held) body.setFixed(false);
      held.clear();
    },
    blast(p, radius, power) {
      native?.banks.blast(p, radius, power);
      wake();
      const c = toPhys(p);
      rouse(c[0], c[1], c[2], radius + 3);
      let reached = 0;
      // (trees: those near are destroyed, their trunks thrown as logs; those further off are thrown down, away from it)
      for (const g of groves) {
        if (g.state === 'logs' || g.state === 'held') continue;
        // middle() is at most 0.45 tree heights from the current pivot.
        if (native && (Math.abs(g.O[0] - c[0]) > radius * 1.3 + g.H || Math.abs(g.O[1] - c[1]) > radius * 1.3 + g.H)) continue;
        const cg = middle(g), dx = cg[0] - c[0], dy = cg[1] - c[1], d = Math.hypot(dx, dy, (cg[2] - c[2]) * 0.5), f = 1 - d / (radius * 1.3);
        if (f > 0.5) toLogs(g, (at) => { const ex = at[0] - c[0], ey = at[1] - c[1], l = Math.hypot(ex, ey) || 1, sp = (7 + 12 * f) * (0.6 + 0.8 * Math.random()); return [(ex / l) * sp, (ey / l) * sp, 3 + 7 * Math.random()]; });
        else if (f > 0.06) fall(g, dx, dy);
      }

      for (let k = 0; k < ids.length; k++) {
        const body = s.bodies[ids[k]];
        if (!body || (partOfK[k] && !logK[k])) continue;
        const j = k * 3, dx = pos[j] - c[0], dy = pos[j + 1] - c[1];
        // Keep a hit if either the raw center or interpolated hull can
        // reach the sphere. Use the original exact distance for impulses.
        if (blastPad) {
          const limit = radius + blastPad[k];
          if ((Math.abs(dx) > radius && Math.abs(drawP[j] - c[0]) > limit) ||
              (Math.abs(dy) > radius && Math.abs(drawP[j + 1] - c[1]) > limit)) continue;
        }
        const dz = pos[j + 2] - c[2] + 0.3, d = Math.hypot(dx, dy, dz);
        const distance = bridge ? bridge.blastDistance(k, p, radius, d) : d;
        if (distance > radius) continue;
        // (a fight's great stones are heavy: less of it for the bigger)
        const sz = s.pieces[ids[k]].size, heavy = ARENA ? Math.min(1, Math.cbrt(0.8 / (sz[0] * sz[1] * sz[2]))) : 1;
        const f = 1 - distance / radius, mass = s.mass[ids[k]], v = (heavy * power * 12 * Math.pow(f, 1.5)) / Math.max(d, 0.3);
        if (f > 0.42) s.release(ids[k]);
        body.applyImpulse([dx * v * mass, dy * v * mass, dz * v * mass]);
        body.applyAngularImpulse([(Math.random() - 0.5) * mass * f, (Math.random() - 0.5) * mass * f, (Math.random() - 0.5) * mass * f]);
        reached++;
      }
      return reached;
    },
    /** Something draws them to it. Those within `reach` of c are taken, the nearest first: torn from their welds, lifted
     * out of the physics, and carried round it by hand, in the plane whose normal is n, between 1.5 and 4 of its radii
     * out, faster the nearer in. `shut` (0 to 1): it is closing, and they are drawn in and whipped round.
     * (Steering them with a push every step ran away: the solver takes a steady push for a gravity and adds to it.) */
    orbit(c, n, reach, radius, shut, dt) {
      wake();
      const pc = toPhys(c), N = [n.x, -n.z, n.y];
      // two ways across the plane
      let A = Math.abs(N[2]) < 0.9 ? [-N[1], N[0], 0] : [1, 0, 0]; const al = Math.hypot(...A); A = A.map((v) => v / al);
      const B = [N[1] * A[2] - N[2] * A[1], N[2] * A[0] - N[0] * A[2], N[0] * A[1] - N[1] * A[0]];
      // a tree is pulled out of the ground whole, goes round whole, and is stripped bare as it goes
      for (const g of groves) {
        let o = g.move;
        if (g.state !== 'held') {
          if (g.state === 'logs' || (g.state === 'fall' && !o.hit)) continue;
          const cg = middle(g), d = Math.hypot(cg[0] - pc[0], cg[1] - pc[1], cg[2] - pc[2]);
          if (d > reach || Math.random() > (shut > 0 ? 1 : dt * 1.6 * (1 - d / reach) ** 2)) continue;
          o = Object.assign(seize(g, 'orbit'), { rho: 2.2 + 1.6 * Math.random(), ang: Math.random() * 6.283, h: (Math.random() - 0.5) * 0.4, T: 2.4 + Math.random() });
        }
        if (o.kind !== 'orbit') continue;
        o.t += dt; o.ang += (dt * 3.2 * (1 + 7 * shut)) / o.rho ** 1.5;
        const r = radius * o.rho * (1 - 0.7 * shut), co = Math.cos(o.ang), si = Math.sin(o.ang), e = Math.min(1, o.t / o.T), ease = e * e * (3 - 2 * e);
        carry(g, [0, 1, 2].map((a) => o.c0[a] + (pc[a] + (A[a] * co + B[a] * si) * r + N[a] * o.h * radius - o.c0[a]) * ease), dt);
        g.stripTo = Math.min(1, g.stripTo + dt * 0.32);
      }
      const had = holding();
      if (had === 0 && (!holeAt || Math.hypot(holeAt[0] - pc[0], holeAt[1] - pc[1], holeAt[2] - pc[2]) > 1)) {
        const all = [];
        for (let k = 0; k < ids.length; k++) if (s.bodies[ids[k]] && !(partOfK[k] && !logK[k])) all.push(Math.hypot(pos[k * 3] - pc[0], pos[k * 3 + 1] - pc[1], pos[k * 3 + 2] - pc[2]));
        all.sort((a, b) => a - b);
        holeAt = [...pc]; holeFar = all.length > HOLD ? all[HOLD - 1] + 0.5 : Infinity;
      }
      reach = Math.min(reach, holeFar);
      let room = HOLD - had, reachNow = reach;
      if (shut > 0 && room > 0) {
        const ds = [];
        for (let k = 0; k < ids.length; k++) if (!cap[k] && s.bodies[ids[k]] && !(partOfK[k] && !logK[k])) { const d = Math.hypot(pos[k * 3] - pc[0], pos[k * 3 + 1] - pc[1], pos[k * 3 + 2] - pc[2]); if (d <= reach) ds.push(d); }
        if (ds.length > room) { ds.sort((a, b) => a - b); reachNow = ds[room - 1]; }
      }
      for (let k = 0; k < ids.length; k++) {
        const body = s.bodies[ids[k]];
        if (!body || (partOfK[k] && !logK[k])) continue;
        let own = cap[k];
        if (!own) {
          if (room <= 0) continue;
          const d = Math.hypot(pos[k * 3] - pc[0], pos[k * 3 + 1] - pc[1], pos[k * 3 + 2] - pc[2]);
          if (d > reachNow || Math.random() > (shut > 0 ? 1 : dt * 3.2 * (1 - d / reach) ** 2)) continue;
          room--;
          letGo(comps[compOf[k]]);
          s.release(ids[k]);
          stirBeds(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2], 2.5);
          const ax = [Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5], l = Math.hypot(...ax) || 1;
          own = cap[k] = { t: 0, from: [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]], q0: [rot[k * 4], rot[k * 4 + 1], rot[k * 4 + 2], rot[k * 4 + 3]], p: [0, 0, 0], q: [0, 0, 0, 1], v: [0, 0, 0],
            rho: 1.5 + 2.5 * Math.random() ** 1.4, ang: Math.random() * 6.283, h: (Math.random() - 0.5) * 0.5, ax: ax.map((v) => v / l), spin: 1 + 3 * Math.random(), T: 1.3 + 0.9 * Math.random() };
          // (parked where it meets nothing)
          body.setFixed(true); body.set({ position: [400 + k * 3, 400, -200], velocity: [0, 0, 0], angularVelocity: [0, 0, 0] });
        }
        own.t += dt; own.ang += (dt * 3.2 * (1 + 7 * shut)) / own.rho ** 1.5;
        const r = radius * own.rho * (1 - 0.7 * shut), co = Math.cos(own.ang), si = Math.sin(own.ang), e = Math.min(1, own.t / own.T), ease = e * e * (3 - 2 * e);
        for (let a = 0; a < 3; a++) {
          const there = pc[a] + (A[a] * co + B[a] * si) * r + N[a] * own.h * radius, was = own.p[a];
          own.p[a] = own.from[a] + (there - own.from[a]) * ease;
          if (dt > 0 && own.t > dt * 1.5) own.v[a] = (own.p[a] - was) / dt;
        }
        const half = own.spin * own.t * 0.5, sh = Math.sin(half);
        own.q = qmul([own.ax[0] * sh, own.ax[1] * sh, own.ax[2] * sh, Math.cos(half)], own.q0);
      }
    },
    /** A whirlwind (tw: where its foot is, how tall, how wide below and above, how it leans, how far it reaches). What
     * stands near its foot is taken, the nearest first, carried up and round it by hand, and thrown out when it has
     * climbed some way; what it throws lands, and may be taken again. `tw.on` false: all it carries is let go. */
    twist(tw, dt) {
      wake();
      let twRoom = HOLD - holding();
      const bx = tw.x - ox, by = -(tw.z - oz), bz = tw.y - oy;
      // a tree is torn up whole, carried up and round and stripped, and at the last thrown: and what is thrown is logs
      for (const g of groves) {
        let o = g.move;
        if (g.state !== 'held') {
          if (!tw.on || g.state === 'logs' || (g.state === 'fall' && !o.hit)) continue;
          const d = Math.hypot(g.O[0] - bx, g.O[1] - by), far = tw.reach + 1.5;
          if (d > far || Math.random() > dt * 1.5 * (1 - d / far)) continue;
          o = seize(g, 'twist');
          Object.assign(o, { hh: Math.max(1, o.c0[2] - bz), rise: 2.2 + 2 * Math.random(), top: tw.H * (0.42 + 0.3 * Math.random()), rho: 1.0 + 0.4 * Math.random(), ang: Math.atan2(o.c0[1] - by, o.c0[0] - bx), T: 1.4 });
        }
        if (o.kind !== 'twist') continue;
        let out = [0, 0];
        if (tw.on) {
          o.t += dt; o.hh += o.rise * dt;
          const h = Math.min(1, o.hh / tw.H), bend = h ** 1.6, sw = 1.4 * h * (1 - 0.3 * h), R = (tw.r0 + (tw.r1 - tw.r0) * h ** 1.8) * o.rho + 1.5;
          o.ang -= (dt * 9) / (1 + R * 0.5);
          out = [Math.cos(o.ang), Math.sin(o.ang)];
          const there = [bx + tw.lx * bend + Math.sin(h * 5 + tw.now * 0.9) * sw + out[0] * R, by - (tw.lz * bend + Math.cos(h * 4.2 + tw.now * 0.7) * sw) + out[1] * R, bz + o.hh], e = Math.min(1, o.t / o.T), ease = e * e * (3 - 2 * e);
          carry(g, [0, 1, 2].map((a) => o.c0[a] + (there[a] - o.c0[a]) * ease), dt);
          g.stripTo = Math.min(1, g.stripTo + dt * 0.28);
        }
        if (!tw.on || o.hh > o.top) { const v = [...o.v]; toLogs(g, () => [v[0] * 0.6 + out[0] * 6 + (Math.random() - 0.5) * 4, v[1] * 0.6 + out[1] * 6 + (Math.random() - 0.5) * 4, Math.min(v[2], 3) + 2 * Math.random()]); }
      }
      for (let k = 0; k < ids.length; k++) {
        const body = s.bodies[ids[k]];
        if (!body || (partOfK[k] && !logK[k])) continue;
        let own = cap[k];
        if (!own) {
          if (!tw.on) continue;
          const d = Math.hypot(pos[k * 3] - bx, pos[k * 3 + 1] - by), up = pos[k * 3 + 2] - bz;
          if (twRoom <= 0 || d > tw.reach || up > 9 || Math.random() > dt * 4 * (1 - d / tw.reach) ** 1.5) continue;
          twRoom--;
          letGo(comps[compOf[k]]);
          s.release(ids[k]);
          stirBeds(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2], 2.5);
          const ax = [Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5], l = Math.hypot(...ax) || 1;
          own = cap[k] = { tw: true, t: 0, from: [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]], q0: [rot[k * 4], rot[k * 4 + 1], rot[k * 4 + 2], rot[k * 4 + 3]], p: [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]], q: [0, 0, 0, 1], v: [0, 0, 0],
            hh: Math.max(0.4, up), rise: 2.5 + 3.5 * Math.random(), top: tw.H * (0.3 + 0.5 * Math.random()), rho: 0.9 + 0.6 * Math.random(), ang: Math.atan2(pos[k * 3 + 1] - by, pos[k * 3] - bx), ax: ax.map((v) => v / l), spin: 2 + 4 * Math.random(), T: 0.8 };
          body.setFixed(true); body.set({ position: [400 + k * 3, 400, -200], velocity: [0, 0, 0], angularVelocity: [0, 0, 0] });
        }
        if (!own.tw) continue;
        let out = [0, 0];
        if (tw.on) {
          own.t += dt; own.hh += own.rise * dt;
          const h = Math.min(1, own.hh / tw.H), bend = h ** 1.6, sw = 1.4 * h * (1 - 0.3 * h), R = (tw.r0 + (tw.r1 - tw.r0) * h ** 1.8) * own.rho + 0.6;
          // (the other way round from the meadow's own measures: these have its z turned about)
          own.ang -= (dt * 13) / (1 + R * 0.5);
          const cx = bx + tw.lx * bend + Math.sin(h * 5 + tw.now * 0.9) * sw, cy = by - (tw.lz * bend + Math.cos(h * 4.2 + tw.now * 0.7) * sw);
          out = [Math.cos(own.ang), Math.sin(own.ang)];
          const there = [cx + out[0] * R, cy + out[1] * R, bz + own.hh], e = Math.min(1, own.t / own.T), ease = e * e * (3 - 2 * e);
          for (let a = 0; a < 3; a++) { const was = own.p[a]; own.p[a] = own.from[a] + (there[a] - own.from[a]) * ease; if (dt > 0) own.v[a] = (own.p[a] - was) / dt; }
          const half = own.spin * own.t * 0.5, sh = Math.sin(half);
          own.q = qmul([own.ax[0] * sh, own.ax[1] * sh, own.ax[2] * sh, Math.cos(half)], own.q0);
        }
        if (!tw.on || own.hh > own.top) {
          // thrown: given back to the physics going as it was going, and outward
          body.setFixed(false);
          body.set({ position: [...own.p], rotation: [...own.q], velocity: [own.v[0] + out[0] * 5, own.v[1] + out[1] * 5, Math.min(own.v[2], 4) + 1], angularVelocity: own.ax.map((v) => v * own.spin) });
          cap[k] = null;
        }
      }
    },
    /** For looking into it: how many blocks are held in an orbit. */
    get held() { return cap.filter(Boolean).length; },
    /** What it held is let go, thrown out from c at about `speed`, mostly level; and what lies loose near c is thrown too. */
    /**
     * The Cleave: everything the sheet crosses comes apart along it. The sheet passes through `eye` (the meadow's
     * measures) with normal `n` (facing up), and only so much of it is the cut: what lies between the directions e1 and
     * e1 turned by theta about n, within `reach`. Every weld it crosses there is cut, what stands above it is set
     * sliding along it (`slide`), what is below is barely moved, and a tree whose trunk it crosses loses all of it above
     * the cut, which slides off and goes over. Says how much it cut.
     */
    cleave({ eye, n, e1, e2, theta, reach, slide, hang = true, shove = 1, near = 0 }) {
      native?.banks.cleave(eye, n, e1, e2, theta, reach, near);
      wake();
      const E = toPhys(eye), N = toPhys(n), A = toPhys(e1), B = toPhys(e2), SL = toPhys(slide);
      const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], d0 = dot(N, E);
      const side = (p) => dot(N, p) - d0;
      const inW = (p) => {
        const v = [p[0] - E[0], p[1] - E[1], p[2] - E[2]];
        const far = Math.hypot(v[0], v[1], v[2]);
        if (far > reach || far < near) return false;
        const a = Math.atan2(dot(v, B), dot(v, A));
        return a > -0.035 && a < theta + 0.035;
      };
      const at = (id) => { const k = kOf.get(id); return k !== undefined ? [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]] : s.position(id); };
      // (what the sheet passes through is let go: a building held at rest is let go whole; and each that it crosses is kept, to be moved)
      const crossed = new Set();
      for (let c = 0; c < comps.length; c++) {
        const C = comps[c];
        let lo = Infinity, hi = -Infinity, near = false;
        for (let q = 0; q < 8; q++) { const p = [q & 1 ? C.hi[0] : C.lo[0], q & 2 ? C.hi[1] : C.lo[1], q & 4 ? C.hi[2] : C.lo[2]], sd = side(p); lo = Math.min(lo, sd); hi = Math.max(hi, sd); near ||= inW(p); }
        if (lo < 0 && hi > 0 && (near || inW([(C.lo[0] + C.hi[0]) / 2, (C.lo[1] + C.hi[1]) / 2, (C.lo[2] + C.hi[2]) / 2]))) { letGo(C); crossed.add(c); }
      }
      let welds = 0, pieces = 0, trees = 0;
      s.welds.forEach((w, i) => {
        if (!s.joints[i]) return;
        const ka = kOf.get(w.a), kb = kOf.get(w.b);
        if ((ka !== undefined && partOfK[ka] && !logK[ka]) || (kb !== undefined && partOfK[kb] && !logK[kb])) return;
        const pa = at(w.a), pb = at(w.b), sa = side(pa), sb = side(pb);
        if (sa > 0 === sb > 0 || Math.abs(sa) > 3 || Math.abs(sb) > 3) return;
        if (!inW([(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2])) return;
        if (s.cut(i)) welds++;
      });
      // (how near the cut a piece is torn out of it: half its own thickness across the cut, and a little)
      const seamOf = (k) => { const sz = s.pieces[ids[k]].size; return Math.min(Math.max(sz[0], sz[1], sz[2]) * 0.5, 0.45) + 0.12; };
      // How far a piece reaches toward the cut from its middle (it is a box, turned as it is), and the cut's way in the piece's own frame.
      const cutAttr = mesh.geometry.attributes.aCut, clipAttr = mesh.geometry.attributes.aClip, nowT = air.uniforms.uNow.value, lv = new THREE.Vector3();
      const reachOf = (k) => { const sz = s.pieces[ids[k]].size; local(k, lv.set(N[0], N[1], N[2]), lv); return (Math.abs(lv.x) * sz[0] + Math.abs(lv.y) * sz[1] + Math.abs(lv.z) * sz[2]) * 0.5; };
      // A piece whose own face lies on the cut (the cut ran between two courses): that face glows, and the glow goes with the piece.
      for (let k = 0; k < ids.length; k++) {
        if (partOfK[k] && !logK[k]) continue;
        const p = [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]], sd = side(p);
        if (Math.abs(sd) > 1.6 || !inW(p) || clipAttr.getX(k) ** 2 + clipAttr.getY(k) ** 2 + clipAttr.getZ(k) ** 2 > 0.5) continue;
        const gap = Math.abs(sd) - reachOf(k);
        if (gap < 0 || gap > 0.07) continue;
        local(k, lv.set(-N[0] * Math.sign(sd), -N[1] * Math.sign(sd), -N[2] * Math.sign(sd)), lv);
        cutAttr.setXYZW(k, lv.x, lv.y, lv.z, nowT);
      }
      /**
       * A piece the cut passes through is shown as two halves with flat faces: itself on the side its middle is on,
       * and its other half drawn with whichever piece on the other side is nearest (`others`), to go where that goes.
       * (Its body is not cut: it is the whole box still, on its own side. What is seen is cut.)
       */
      const cleft = (k, others) => {
        if (halves.length >= HALVES || clipAttr.getX(k) ** 2 + clipAttr.getY(k) ** 2 + clipAttr.getZ(k) ** 2 > 0.5) return false;
        const p = [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]], sd = side(p), r = reachOf(k);
        if (Math.abs(sd) > r - 0.025) return false;
        const up = sd > 0, n = [lv.x, lv.y, lv.z];
        let host = -1, best = 2.5 ** 2;
        for (const o of others) { const d = (pos[o * 3] - p[0]) ** 2 + (pos[o * 3 + 1] - p[1]) ** 2 + (pos[o * 3 + 2] - p[2]) ** 2; if (d < best) { best = d; host = o; } }
        // (its other half would be the upper one, and there is nothing above to carry it: it is left whole)
        if (host < 0 && !up) return false;
        const q = [rot[k * 4], rot[k * 4 + 1], rot[k * 4 + 2], rot[k * 4 + 3]];
        let rp = p, rq = q;
        if (host >= 0) {
          inv.set(-rot[host * 4], -rot[host * 4 + 1], -rot[host * 4 + 2], rot[host * 4 + 3]);
          loc.set(p[0] - pos[host * 3], p[1] - pos[host * 3 + 1], p[2] - pos[host * 3 + 2]).applyQuaternion(inv); rp = [loc.x, loc.y, loc.z];
          Q.set(q[0], q[1], q[2], q[3]).premultiply(inv); rq = [Q.x, Q.y, Q.z, Q.w];
        }
        // (in the piece's own frame the cut is n.x = -sd: it keeps the side its middle is on, its other half the other)
        const o = up ? 1 : -1, g = ids.length + halves.length, look = mesh.geometry.attributes.aLook, tint = mesh.geometry.attributes.aTint;
        clipAttr.setXYZW(k, n[0] * o, n[1] * o, n[2] * o, -sd * o); cutAttr.setXYZW(k, n[0], n[1], n[2], nowT);
        clipAttr.setXYZW(g, -n[0] * o, -n[1] * o, -n[2] * o, sd * o); cutAttr.setXYZW(g, n[0], n[1], n[2], nowT);
        look.setX(g, look.getX(k)); tint.setXYZ(g, tint.getX(k), tint.getY(k), tint.getZ(k));
        look.needsUpdate = tint.needsUpdate = true;
        { const rd = mesh.geometry.attributes.aRound; rd.setX(g, rd.getX(k)); rd.needsUpdate = true; }
        halves.push({ src: k, host, rp, rq });
        return true;
      };
      // The halves. What is above the cut moves as one: it slides along the cut and tips over its far edge, every
      // piece given the velocity of one body turning (so its welds are not wrung); what is below is pressed a little
      // the other way. (Pushed alone it went a few centimetres: the stone's friction takes a metre a second at once.)
      // (which way it is lifted: straight off the cut, never downward; a steep cut parts its halves by less)
      const lz = Math.max(N[2], 0), ll = Math.hypot(N[0], N[1], lz) || 1, liftD = [N[0] / ll, N[1] / ll, lz / ll], liftL = 2.4 * (0.35 + 0.65 * Math.abs(N[2]));
      const steep = Math.abs(N[2]) < 0.5, tipAx = [N[1] * SL[2] - N[2] * SL[1], N[2] * SL[0] - N[0] * SL[2], N[0] * SL[1] - N[1] * SL[0]];
      for (const c of crossed) {
        const C = comps[c], up = [], down = [];
        for (const k of C.ks) {
          if (!s.bodies[ids[k]] || cap[k] || gliding.has(k) || (partOfK[k] && !logK[k])) continue;
          const p = [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]];
          if (!inW(p)) continue;
          (side(p) > 0 ? up : down).push(k);
        }
        // (it turns about the middle of what lies on the cut, pushed off toward the slide)
        let cx = 0, cy = 0, cz = 0, cn = 0;
        // (those nearest the cut, however far that is: a column's drum is long, and its middle may be well off the sheet)
        let nearest = Infinity;
        for (const k of up) nearest = Math.min(nearest, side([pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]]));
        for (const k of up) if (side([pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]]) < Math.max(1.2, nearest + 0.7)) { cx += pos[k * 3]; cy += pos[k * 3 + 1]; cz += pos[k * 3 + 2]; cn++; }
        if (cn) { cx /= cn; cy /= cn; cz /= cn; }
        // (the violence of it: what is above is thrown up off the cut, sliding and turning over as it goes; the
        // stones along the cut itself are torn loose from both halves and burst out of it; what is below jumps)
        // (lifted 2 to 3.5 m: it hangs over where it stood, in the slowed time after the cut, before it comes down)
        // (`shove`: a fight's Cleave neither lifts nor holds what it cuts: it is sent off along the cut, hard, turning)
        const w = (0.22 + 0.2 * Math.random()) * (shove > 1 ? 0.55 : 1), sp = (0.45 + 0.4 * Math.random()) * (shove > 1 ? 0.62 * shove : 1), rise = shove > 1 ? 1.5 : 0.9, wild = shove > 1 ? 0.15 : 0.6;
        const spinAx = [tipAx[0] + (Math.random() - 0.5) * wild, tipAx[1] + (Math.random() - 0.5) * wild, tipAx[2] + (Math.random() - 0.5) * wild];
        // What is above is not thrown: it is lifted off the cut all at once, every building the cut crossed by the
        // same amount, and held there, still, in the air; then it is let go, tipping, and comes down (`hang`).
        // (a fight's: which way it glides along the cut, how far, for how long, and how fast it is going when it is let go)
        let glide = null, GS = SL;
        if (shove > 1 && !steep && up.length && Math.hypot(SL[0], SL[1]) > 0.3) {
          const gv = new THREE.Vector3(), nearCut = up.filter((k) => side([pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]]) < Math.max(1.2, nearest + 0.7));
          const ext = (k, x, y, z) => { const sz = s.pieces[ids[k]].size; local(k, gv.set(x, y, z), gv); return (Math.abs(gv.x) * sz[0] + Math.abs(gv.y) * sz[1] + Math.abs(gv.z) * sz[2]) * 0.5; };
          // (its footing along a way: from where to where the pieces on the cut reach)
          const footing = (hx, hy) => { let lo = Infinity, hi = -Infinity; for (const k of nearCut) { const e = ext(k, hx, hy, 0), pr = pos[k * 3] * hx + pos[k * 3 + 1] * hy; lo = Math.min(lo, pr - e); hi = Math.max(hi, pr + e); } return [lo, hi]; };
          let room = Infinity;
          for (const k of up) room = Math.min(room, pos[k * 3 + 2] - ext(k, 0, 0, 1) - meadow.ground(pos[k * 3], -pos[k * 3 + 1]));
          // (down the sheet, if it slopes: until it is clear of what it stood on)
          let level = -SL[2] < 0.06, L = 0, fall = 0;
          if (!level) {
            const flat = Math.hypot(SL[0], SL[1]), hx = SL[0] / flat, hy = SL[1] / flat, [lo, hi] = footing(hx, hy);
            let maxDown = -Infinity;
            for (const k of down) if (side([pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]]) > -1.7) maxDown = Math.max(maxDown, pos[k * 3] * hx + pos[k * 3 + 1] * hy + ext(k, hx, hy, 0));
            fall = -SL[2]; L = Math.min(5, (Math.max(hi - lo, Math.min(maxDown - lo, (hi - lo) * 2)) + 0.12) / flat);
            // (no room to: it would be in the ground. Along the sheet's level line instead, away from the eye.)
            if (fall * L > room - 0.05) { level = true; const nl = Math.hypot(N[0], N[1]) || 1; GS = [N[1] / nl, -N[0] / nl, 0]; if (GS[0] * (cx - E[0]) + GS[1] * (cy - E[1]) < 0) GS = [-GS[0], -GS[1], 0]; }
          } else {
            // (flat: along the stroke; or, if what it stands on is long that way and shorter across, across, away from the eye)
            let PX = N[1] * SL[2] - N[2] * SL[1], PY = N[2] * SL[0] - N[0] * SL[2], PZ = N[0] * SL[1] - N[1] * SL[0];
            if (PX * (cx - E[0]) + PY * (cy - E[1]) < 0) { PX = -PX; PY = -PY; PZ = -PZ; }
            const fl = Math.hypot(SL[0], SL[1]), pl = Math.hypot(PX, PY) || 1, a = footing(SL[0] / fl, SL[1] / fl), b = footing(PX / pl, PY / pl);
            if ((a[1] - a[0]) / 2 > 2.2 && b[1] - b[0] < a[1] - a[0]) GS = [PX, PY, PZ];
          }
          // (flat, or as good as: until its middle is over the edge of what it stands on)
          if (level) { const flat = Math.hypot(GS[0], GS[1]) || 1, [lo, hi] = footing(GS[0] / flat, GS[1] / flat); fall = 0; L = Math.min(2.6, (hi - lo) / 2 + 0.15); }
          const acc = Math.max(1.3 * shove, 12 * fall), T = Math.sqrt((2 * L) / acc);
          glide = { L, T, v: acc * T };
          // (it tips the way it goes)
          if (GS !== SL) { spinAx[0] = N[1] * GS[2] - N[2] * GS[1]; spinAx[1] = N[2] * GS[0] - N[0] * GS[2]; spinAx[2] = N[0] * GS[1] - N[1] * GS[0]; }
        }
        const slab = { ks: [], from: [], q: [], v: [], spin: [spinAx[0] * w, spinAx[1] * w, spinAx[2] * w], t: 0, put: false };
        for (const k of up) {
          const p = [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]], r = [p[0] - cx, p[1] - cy, p[2] - cz];
          slab.ks.push(k); slab.from.push(p); slab.q.push([rot[k * 4], rot[k * 4 + 1], rot[k * 4 + 2], rot[k * 4 + 3]]);
          const go = glide ? glide.v : sp, hop = glide ? 0 : rise;
          slab.v.push([GS[0] * go + (spinAx[1] * r[2] - spinAx[2] * r[1]) * w, GS[1] * go + (spinAx[2] * r[0] - spinAx[0] * r[2]) * w, GS[2] * go + hop + (spinAx[0] * r[1] - spinAx[1] * r[0]) * w]);
          s.bodies[ids[k]].setFixed(true);
          pieces++;
        }
        if (slab.ks.length) {
          // (the Shrine's Cleaves, one on another: what each cuts falls at once, not lifted and held a second and let go late)
          if (glide) { slab.D = [GS[0] * glide.L + liftD[0] * 0.02, GS[1] * glide.L + liftD[1] * 0.02, GS[2] * glide.L + liftD[2] * 0.02]; slab.glide = glide.T; for (const k of slab.ks) gliding.add(k); }
          else if (hang) slab.D = [liftD[0] * liftL, liftD[1] * liftL, liftD[2] * liftL]; else { const clear = shove > 1 ? 0.1 : 0; slab.D = [liftD[0] * clear, liftD[1] * clear, liftD[2] * clear]; slab.t = HANG; }
          hung.push(slab);
        }
        // (what is below is left exactly as it stands. And every piece the cut passed through is shown cut, clean:
        // none is torn out of it. A little dust comes off the cut.)
        for (const k of up) if (cleft(k, down)) pieces++;
        for (const k of down) if (cleft(k, up)) { pieces++; if (fx && Math.random() < 0.3) { const look = lookOf(s.pieces[ids[k]])[1], c = new THREE.Color(typeof look === 'string' ? look : '#b3a995'); fx.spawn({ kind: 2, x: pos[k * 3], y: pos[k * 3 + 2], z: -pos[k * 3 + 1], vx: fx.rnd(1.5), vy: 0.6 + 1.2 * Math.random(), vz: fx.rnd(1.5), life: 1.4 + Math.random(), size: [0.4, 1.8], colour: [c.r * 0.9 + 0.1, c.g * 0.9 + 0.1, c.b * 0.9 + 0.1], alpha: 0.26 }); } }
      }
      cutAttr.needsUpdate = clipAttr.needsUpdate = true;
      mesh.count = ids.length + halves.length; rounds.count = lumps.count = lumpTops.count = lumpAll.count = wedges.count = mesh.count; halvesNew = true;
      // the trees: one whose trunk it crosses is cut there
      for (const g of groves) {
        if (g.state !== 'stand') continue;
        const trunks = g.tree.parts.map((id) => meadow.parts[id]).filter((p) => p.kind === 'trunk');
        const tip = Ph(trunks[trunks.length - 1].b), tipSide = side(tip) > 0;
        let c = null;
        for (const tr of trunks) {
          const a = Ph(tr.a), b = Ph(tr.b), sa = side(a), sb = side(b);
          if (sa > 0 === sb > 0) continue;
          const u = sa / (sa - sb), x = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
          if (inW(x)) { c = x; break; }
        }
        if (!c) {
          // (through its crown only: its leaves are shorn along the line)
          if (g.tree.clumps.some((cl) => { const p = Ph(cl); return Math.abs(side(p)) < cl[3] && inW(p); })) shed(g, 70, 0, 1, 0, 2.5);
          continue;
        }
        trees++;
        cutTree(g, c, tipSide, side, SL, E);
      }
      return { welds, pieces, trees };
    },
    /**
     * Gather (gather.js): a ball is being made in the sky at c, of radius R, turned by `turn` ([axis x, y, z, angle],
     * the meadow's measures). Whatever stands within `reach` of the ground under it (g) is taken, a share of it each
     * second (`rate`), the nearest sooner: torn from its welds, lifted out of the physics and carried by hand,
     * slowly at first and then faster and faster, up and over to a place of its own on the ball, where it stays and
     * turns with it. `hurry`: what is on its way arrives at once (the ball is about to fall). Says how many it has.
     */
    moon(c, R, turn, g, reach, rate, dt, hurry = false, loose = 1, inner = 0, most = HOLD, eat = false) {
      wake();
      // (`hurry`: true, what is on its way arrives at once; or how many times faster it comes. `loose`: R is the ball packed tight, and it is drawn so many times looser than that, outward from `inner`)
      const haste = hurry === true ? 6 : hurry || 1;
      const pc = toPhys(c), pg = toPhys(g), Qm = spinOf([turn[0], -turn[2], turn[1]], turn[3]), Qi = conj(Qm);
      if (moonFar === null) {
        const all = [];
        for (let k = 0; k < ids.length; k++) if (s.bodies[ids[k]] && !(partOfK[k] && !logK[k])) all.push(Math.hypot(pos[k * 3] - pg[0], pos[k * 3 + 1] - pg[1], pos[k * 3 + 2] - pg[2]));
        all.sort((a, b) => a - b);
        moonFar = all.length > HOLD ? all[HOLD - 1] + 0.5 : Infinity;
      }
      // (`eat`: Doom. What reaches the place is gone into it, and leaves room for the next: so there is no end to what it takes)
      if (!eat) reach = Math.min(reach, moonFar);
      // where one that was taken is now: on its way, or in its place
      const fly = (o, at0) => {
        if (!o.docked) { o.e = Math.min(1, o.e + (dt / o.T) * haste); if (o.e >= 1) { o.docked = true; o.rad = Math.max(0.5, R - o.sink); } }
        const ur = rotate(Qm, o.u), rad = inner + ((o.docked ? o.rad : Math.max(0.5, R - o.sink)) - inner) * loose;
        const C = [pc[0] + ur[0] * rad, pc[1] + ur[1] * rad, pc[2] + ur[2] * rad];
        if (o.docked) return C;
        // (it falls to the ball as a thing falls: slowly, then faster and faster, and at the last it is whipped in)
        const k = o.e ** 4.2, a = (1 - k) ** 2, b = 2 * k * (1 - k), cc = k * k, lift = Math.max(3, (pc[2] - at0[2]) * 0.42);
        return [a * at0[0] + b * (at0[0] + o.side[0] * lift) + cc * C[0], a * at0[1] + b * (at0[1] + o.side[1] * lift) + cc * C[1], a * at0[2] + b * (at0[2] + lift) + cc * C[2]];
      };
      // (its place: mostly on the side it comes from, which is underneath; the ball's turning brings the rest round)
      const place = (at) => { const v = [at[0] - pc[0] + (Math.random() - 0.5) * 60, at[1] - pc[1] + (Math.random() - 0.5) * 60, at[2] - pc[2] + (Math.random() - 0.35) * 60], l = Math.hypot(...v) || 1; return rotate(Qi, v.map((x) => x / l)); };
      // a tree is pulled out of the ground whole and goes up whole, losing its leaves as it goes, and stands out of the ball
      for (const gr of groves) {
        let o = gr.move;
        if (gr.state !== 'held') {
          if (rate <= 0 || gr.state === 'logs' || (gr.state === 'fall' && !o.hit)) continue;
          const cg = middle(gr), d = Math.hypot(cg[0] - pg[0], cg[1] - pg[1], cg[2] - pg[2]);
          if (d > reach || Math.random() > dt * rate * 0.45 * (1 - d / reach) ** 2) continue;
          o = Object.assign(seize(gr, 'moon'), { e: 0, T: 3.4 + 1.6 * Math.random(), u: place(cg), sink: -gr.H * 0.22, side: [(Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5], docked: false, rad: 0 });
        }
        if (o.kind !== 'moon') continue;
        if (!o.docked) o.t += dt;
        carry(gr, fly(o, o.c0), dt);
        gr.stripTo = Math.min(0.85, gr.stripTo + dt * 0.22);
        // (as it comes near the ball it is broken up: its boughs go in leaves and splinters, its trunk in lengths, and those are snatched in at once, as the stones are)
        if (o.e > 0.8 || o.docked) {
          const ks = gr.parts.filter((p) => p.k >= 0).map((p) => p.k);
          toLogs(gr, (at) => { const h = [pc[0] - at[0], pc[1] - at[1], pc[2] - at[2]], l = Math.hypot(...h) || 1; return h.map((v) => (v / l) * 8); });
          for (const k of ks) moonWant.add(k);
        }
      }
      // (`most`: no more than so many are carried at once)
      let room = Math.min(HOLD, most) - holding(), have = 0;
      for (let k = 0; k < ids.length; k++) {
        const body = s.bodies[ids[k]];
        if (!body || (partOfK[k] && !logK[k])) continue;
        if (eaten.has(k)) continue;
        let own = cap[k];
        if (!own) {
          // (what a tree was broken into is taken whatever else is true)
          const want = moonWant.has(k);
          if (!want && (room <= 0 || rate <= 0)) continue;
          const d = Math.hypot(pos[k * 3] - pg[0], pos[k * 3 + 1] - pg[1], pos[k * 3 + 2] - pg[2]);
          if (!want && (d > reach || Math.random() > dt * rate * (1 - d / reach) ** 2)) continue;
          if (want) moonWant.delete(k);
          room--;
          letGo(comps[compOf[k]]);
          s.release(ids[k]);
          stirBeds(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2], 2.5);
          const ax = [Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5], l = Math.hypot(...ax) || 1, at = [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]], sz = s.pieces[ids[k]].size;
          own = cap[k] = { moon: true, t: 0, e: 0, T: want ? 0.5 + 0.4 * Math.random() : 1.5 + 1.3 * Math.random(), from: at, q0: [rot[k * 4], rot[k * 4 + 1], rot[k * 4 + 2], rot[k * 4 + 3]], p: [...at], q: [rot[k * 4], rot[k * 4 + 1], rot[k * 4 + 2], rot[k * 4 + 3]], v: [0, 0, 0],
            u: place(at), sink: 0.1 + 0.45 * Math.random() * Math.max(sz[0], sz[1], sz[2]), side: [(Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5], ax: ax.map((v) => v / l), spin: 1.2 + 3 * Math.random(), docked: false, rad: 0, ql: null };
          // (parked where it meets nothing)
          body.setFixed(true); body.set({ position: [400 + k * 3, 400, -200], velocity: [0, 0, 0], angularVelocity: [0, 0, 0] });
        }
        if (!own.moon) continue;
        if (eat && own.docked) { cap[k] = null; eaten.add(k); continue; }
        have++;
        const was = own.p, at = fly(own, own.from);
        if (dt > 0) own.v = [(at[0] - was[0]) / dt, (at[1] - was[1]) / dt, (at[2] - was[2]) / dt];
        own.p = at;
        if (own.docked) { own.ql ??= qmul(Qi, own.q); own.q = qmul(Qm, own.ql); }
        else { own.t += dt; own.q = qmul(spinOf(own.ax, own.spin * own.t * Math.min(1, own.e * 4)), own.q0); }
      }
      return have;
    },
    /** The ball has struck the ground at c (or is let go, `speed` nothing): what it was made of is given back to the physics, going out from c, and its trees come out of it as logs. `keep`: how much of it is given back (1: all). */
    moonBurst(c, speed, keep = 1) {
      wake(); moonFar = null;
      const pc = toPhys(c);
      if (speed > 0) rouse(pc[0], pc[1], null, 30);
      const velOf = (at) => { let h = [at[0] - pc[0], at[1] - pc[1], at[2] - pc[2]]; const l = Math.hypot(...h) || 1, sp = speed * (0.35 + 0.9 * Math.random()); h = h.map((v) => v / l); return [h[0] * sp, h[1] * sp, Math.abs(h[2]) * sp * 0.6 + sp * 0.35]; };
      for (const gr of groves) if (gr.state === 'held' && gr.move.kind === 'moon') toLogs(gr, velOf);
      // (a thousand stones packed into a ball and half of it under the ground: given back so, the physics took 200 ms
      // over a frame pushing them apart. Each is put above the ground it is over, and a little further out, first)
      for (let k = 0; k < ids.length; k++) {
        const own = cap[k];
        if (!own?.moon) continue;
        // (`keep`: only so many of them in each hundred are given back: the rest stay where they were put aside, out of the world)
        if (speed > 0 && keep < 1 && Math.random() > keep) { cap[k] = null; continue; }
        if (speed > 0) { const hx = own.p[0] - pc[0], hy = own.p[1] - pc[1], f = 1.25 + 0.5 * Math.random(); own.p = [pc[0] + hx * f, pc[1] + hy * f, own.p[2]]; own.p[2] = Math.max(own.p[2], meadow.ground(own.p[0], -own.p[1]) + 0.5 + 3 * Math.random()); }
        outgoing.push({ k, d: Math.hypot(own.p[0] - pc[0], own.p[1] - pc[1], own.p[2] - pc[2]), vel: velOf(own.p) });
      }
      outgoing.sort((a, b) => a.d - b.d);
    },
    fling(c, speed) {
      wake();
      const pc = toPhys(c);
      rouse(pc[0], pc[1], pc[2], 17);
      // (the trees it held come out of it as logs; those that stood near are thrown down)
      for (const g of groves) {
        if (g.state === 'held' && g.move.kind === 'orbit') toLogs(g, (at) => { let hx = at[0] - pc[0], hy = at[1] - pc[1]; if (Math.hypot(hx, hy) < 0.3) { const a = Math.random() * 6.283; hx = Math.cos(a); hy = Math.sin(a); } const hr = Math.hypot(hx, hy), sp = speed * (0.5 + 0.7 * Math.random()); return [(hx / hr) * sp, (hy / hr) * sp, sp * (0.1 + 0.3 * Math.random())]; });
        else if (g.state === 'stand') { const cg = middle(g), dx = cg[0] - pc[0], dy = cg[1] - pc[1]; if (Math.hypot(dx, dy) < 26) fall(g, dx, dy); }
      }
      for (let k = 0; k < ids.length; k++) {
        const body = s.bodies[ids[k]], own = cap[k];
        if (!body || (partOfK[k] && !logK[k])) continue;
        const from = own ? own.p : [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]];
        let hx = from[0] - pc[0], hy = from[1] - pc[1];
        const d = Math.hypot(hx, hy, from[2] - pc[2]);
        if (!own && d > 16) continue;
        if (Math.hypot(hx, hy) < 0.3) { const a = Math.random() * 6.283; hx = Math.cos(a); hy = Math.sin(a); }
        const hr = Math.hypot(hx, hy), sp = speed * (0.6 + 0.8 * Math.random());
        if (own) outgoing.push({ k, d, vel: [own.v[0] * 0.25 + (hx / hr) * sp, own.v[1] * 0.25 + (hy / hr) * sp, sp * (0.1 + 0.3 * Math.random())] });
        else body.applyImpulse([(hx / hr) * sp * s.mass[ids[k]], (hy / hr) * sp * s.mass[ids[k]], sp * 0.3 * s.mass[ids[k]]]);
      }
      // (the outermost go first)
      outgoing.sort((a, b) => a.d - b.d);
    },
    /** A gust of so much power (0 to 1) passes (x, z), going along (dx, dz), so wide: with enough in it, what trees stand in its way are thrown down (a pine sooner than a broad tree). */
    gust(x, z, dx, dz, wide, power) {
      wake();
      rouse(x, -z, null, wide + 3);
      for (const g of groves) if (g.state === 'stand' && power >= (g.tree.kind === 'pine' ? 0.5 : 0.8) && Math.hypot(g.x0 - x, g.z0 - z) < wide * 0.7 + 1) fall(g, dx, -dz);
    },
    /**
     * Gather's landing: a wall of air goes out from p over the ground and breaks what it meets. Where its front has
     * just passed (between `from` and `to` metres of p): trees are torn up and thrown as logs, or further off thrown
     * down; what is built is torn from its welds (all of it near; further off only what stands high, so that a far
     * tower loses its top and keeps its foot) and thrown outward with what lies loose, so fast (m/s) at p and less
     * further off; nothing past `far`.
     */
    wave(p, from, to, far, speed, hold = 0.32) {
      native?.banks.wave(p, from, to, far, hold);
      const cx = p.x - ox, cy = -(p.z - oz);
      let n = 0;
      for (const g of groves) {
        if (g.state === 'logs' || g.state === 'held') continue;
        const dx = g.x0 - p.x, dz = g.z0 - p.z, d = Math.hypot(dx, dz);
        if (d < from || d >= to || d > far) continue;
        const f = 1 - d / far;
        if (f > 0.5) toLogs(g, (at) => { const ex = at[0] - cx, ey = at[1] - cy, l = Math.hypot(ex, ey) || 1, sp = speed * f * (0.5 + 0.8 * Math.random()); return [(ex / l) * sp, (ey / l) * sp, 3 + 8 * Math.random()]; });
        else if (g.state === 'stand') fall(g, dx / (d || 1), -dz / (d || 1));
        n++;
      }
      for (let k = 0; k < ids.length; k++) {
        const body = s.bodies[ids[k]];
        if (!body || cap[k] || (partOfK[k] && !logK[k])) continue;
        const dx = pos[k * 3] - cx, dy = pos[k * 3 + 1] - cy, d = Math.hypot(dx, dy);
        if (d < from || d >= to || d > far) continue;
        const f = 1 - d / far, welded = s.weldsOf[ids[k]].some((i) => s.joints[i]);
        // (`hold`: how near, as a share of `far` taken from one, everything is torn down whatever its height)
        if (welded && f < hold && pos[k * 3 + 2] - meadow.ground(pos[k * 3], -pos[k * 3 + 1]) < 1 + 16 * (hold - f)) continue;
        letGo(comps[compOf[k]]);
        if (welded) s.release(ids[k]);
        const m = s.mass[ids[k]], v = speed * Math.pow(f, 0.8) * (0.55 + 0.6 * Math.random()) * (s.pieces[ids[k]].mat === 'earth' ? 0.07 : 1), l = d || 1;
        body.applyImpulse([(dx / l) * v * m, (dy / l) * v * m, (0.22 + 0.36 * Math.random()) * v * m]);
        body.applyAngularImpulse([(Math.random() - 0.5) * m * 2 * f, (Math.random() - 0.5) * m * 2 * f, (Math.random() - 0.5) * m * 2 * f]);
        n++;
      }
      if (n) wake();
      return n;
    },
    /** A blast goes off at p: every tree standing within r of it is thrown down, away from it. (Nothing else is touched.) */
    flatten(p, r) {
      let n = 0;
      for (const g of groves) {
        if (g.state !== 'stand') continue;
        const dx = g.x0 - p.x, dz = g.z0 - p.z, d = Math.hypot(dx, dz);
        if (d > r) continue;
        fall(g, dx / (d || 1), -dz / (d || 1)); n++;
      }
      if (n) wake();
      return n;
    },
    /**
     * A blast of air goes out from p over the ground: what lies loose where its front has just passed (between `from`
     * and `to` metres of p) is thrown outward, so fast (m/s) at p and less further off, nothing past `far`. What is
     * held by a weld, or held fast, is left as it is: this breaks nothing.
     */
    puff(p, from, to, speed, far) {
      const cx = p.x - ox, cy = -(p.z - oz);
      let n = 0;
      for (let k = 0; k < ids.length; k++) {
        const body = s.bodies[ids[k]];
        if (!body || cap[k] || (partOfK[k] && !logK[k]) || !comps[compOf[k]]?.live) continue;
        const dx = pos[k * 3] - cx, dy = pos[k * 3 + 1] - cy, d = Math.hypot(dx, dy);
        if (d < from || d >= to || d > far) continue;
        if (s.weldsOf[ids[k]].some((i) => s.joints[i])) continue;
        // (earth just broken out of the ground is heavy, wet and low: the wind rolls it over, and does not carry it off)
        const f = speed * (1 - d / far) * s.mass[ids[k]] * (s.pieces[ids[k]].mat === 'earth' ? 0.07 : 1), l = d || 1;
        body.applyImpulse([(dx / l) * f, (dy / l) * f, 0.35 * f]);
        n++;
      }
      if (n) wake();
      return n;
    },
    /**
     * A well of weight is opened at a place (the Gaze: gaze.js). Everything within `r` of p, a ball about it, is drawn
     * to p so
     * hard (m/s², over and above its own weight). `crush` (0 to 1) is how far down from its top what stands there
     * has given way: the welds of the pieces above that line are let go, the highest first, and they are squeezed
     * out sideways, so a building goes storey by storey and not all at once. Trees in it lean and go over, and under the full weight are broken up.
     * Says how many pieces it bore on.
     */
    /** How high the tallest thing it last bore on stood (the meadow's measure), or null if there was nothing. */
    get pressTop() { return pressTop; },
    // ---- crushed by hand (the Gaze) ----
    // A weight that bears on everything under it for seconds is the dearest thing the physics can be asked for:
    // every piece live, every frame, for as long as it is held (on a strong card a frame took more than twice as
    // long; on a weak one the game stopped). And what it gave was not a crushing: pieces slid, bounced and churned.
    // So what the Gaze crushes is not given to the physics at all. Each piece under it is taken out (held fast and
    // parked, as a singularity's are) and carried by hand: straight down toward the ground under it as the weight
    // comes on, by as much of its height as the weight has left it (`squashTo`), squeezed a little outward, and
    // turned over as it goes; each a little behind or ahead of the rest. When the weight is lifted they are laid
    // where they are and left at rest, as loose pieces that have stopped are. The physics sleeps throughout.
    /** Whatever is built within r of p (on the ground, at any height) is taken to be crushed: `left` is how much of its height the weight has left things by now (1: all). Trees there go over toward the middle. */
    /** How high the tallest thing being crushed stood, m over its ground (0: nothing is). */
    get squashTall() { return squashTop; },
    squashTake(p, r, left = 1) {
      handMotion = true;
      const cx = p.x, cy = -p.z;
      if (!cap.some((c) => c?.squash)) squashTop = 0;
      let n = 0;
      for (let k = 0; k < ids.length; k++) {
        const body = s.bodies[ids[k]];
        if (!body || cap[k] || (partOfK[k] && !logK[k])) continue;
        const x = pos[k * 3], y = pos[k * 3 + 1], z = pos[k * 3 + 2], flat = Math.hypot(x - cx, y - cy);
        if (flat > r || z < -50) continue;
        if (abed[k]) unbed(k);
        s.release(ids[k]);
        const C = comps[compOf[k]]; if (C) C.squashed = (C.squashed ?? 0) + 1;
        const g = meadow.ground(x, -y), sz = s.pieces[ids[k]].size, ax = [Math.random() - 0.5, Math.random() - 0.5, (Math.random() - 0.5) * 0.4], l = Math.hypot(...ax) || 1, a = Math.random() * 6.283;
        // (outward from the middle, mostly; the higher it stood the further it may be squeezed out)
        const ux = flat > 0.3 ? (x - cx) / flat : Math.cos(a), uy = flat > 0.3 ? (y - cy) / flat : Math.sin(a), h = Math.max(0, z - g), far = (0.25 + 0.75 * Math.random()) * Math.min(3.2, 0.5 + h * 0.16);
        cap[k] = { squash: true, from: [x, y, z], q0: [rot[k * 4], rot[k * 4 + 1], rot[k * 4 + 2], rot[k * 4 + 3]], p: [x, y, z], q: [rot[k * 4], rot[k * 4 + 1], rot[k * 4 + 2], rot[k * 4 + 3]], v: [0, 0, 0],
          h, lie: 0.12 + 0.5 * Math.min(sz[0], sz[1], sz[2]), out: [ux * far + Math.cos(a) * 0.35, uy * far + Math.sin(a) * 0.35], ax: ax.map((v) => v / l), tilt: (0.5 + 1.3 * Math.random()) * (h > 0.6 ? 1 : 0.35), spin: 0,
          at0: left, at: left, quick: 9 + 16 * Math.random(), jit: Math.random() };
        body.setFixed(true); body.set({ position: [400 + k * 3, 400, -200], velocity: [0, 0, 0], angularVelocity: [0, 0, 0] });
        squashTop = Math.max(squashTop, h);
        n++;
      }
      // (trees: pressed down where they stand, as everything else is. Only one that stands whole: one already down, or cut, is left)
      for (const g of groves) {
        if (g.state !== 'stand' || g.stump || Math.hypot(g.x0 - p.x, g.z0 - p.z) > r) continue;
        park(g); g.tree.down = true;
        g.state = 'held'; g.flag = 1; g.Q = [0, 0, 0, 1];
        g.move = { kind: 'squash', rel: 1, at0: left, at: left, quick: 7 + 9 * Math.random(), v: [0, 0, 0] };
        n++;
      }
      return n;
    },
    /** They are carried: `left` is how much of its height the weight has left things now. Says how many it carries. */
    squashTo(left, dt) {
      handMotion = true;
      let n = 0;
      for (let k = 0; k < ids.length; k++) {
        const own = cap[k];
        if (!own?.squash) continue;
        n++;
        // (each comes after the weight at its own rate, so that they do not move as one thing)
        own.at += (left - own.at) * Math.min(1, dt * own.quick);
        // It is pressed from the top down, as under a thing coming down on it: nothing moves until the weight has
        // come down as far as where it stood (`lid`, which starts at the top of the tallest thing taken); then it
        // goes down under it, with all that stood above it, on top of what stands below and has not moved yet. So a
        // tower loses its top storey to the first beat, the next to the second, and its foot stands to the last.
        const lid = squashTop * own.at * (0.94 + 0.06 * own.jit), under = Math.min(own.h, Math.max(0, lid)), rel = own.h > 0.05 ? under / own.h : Math.min(1, own.at / own.at0), gone = 1 - rel, was = own.p;
        const x = own.from[0] + own.out[0] * gone, y = own.from[1] + own.out[1] * gone, g = meadow.ground(x, -y);
        const at = [x, y, g + own.lie * Math.min(1, 0.35 + gone) + under];
        if (dt > 0) own.v = [(at[0] - was[0]) / dt, (at[1] - was[1]) / dt, (at[2] - was[2]) / dt];
        own.p = at; own.q = qmul(spinOf(own.ax, own.tilt * gone), own.q0);
      }
      // (and the trees: their leaves are pressed off them as they go down)
      for (const g of groves) {
        const o = g.move;
        if (g.state !== 'held' || o?.kind !== 'squash' || o.done) continue;
        n++;
        o.at += (left - o.at) * Math.min(1, dt * o.quick);
        o.rel = Math.min(1, o.at / o.at0);
        g.stripTo = Math.max(g.stripTo, 0.7 * (1 - o.rel));
      }
      return n;
    },
    /** The weight is lifted: they are laid where they are, at rest. What stood joined to them and was not taken is let go, to fall as it will. */
    squashEnd() {
      handMotion = true;
      const part = new Set();
      let n = 0;
      for (let k = 0; k < ids.length; k++) {
        const own = cap[k], body = s.bodies[ids[k]];
        if (!own?.squash) continue;
        cap[k] = null; n++;
        if (!body) continue;
        body.set({ position: [...own.p], rotation: [...own.q], velocity: [0, 0, 0], angularVelocity: [0, 0, 0] }); body.setFixed(true);
        pos.set(own.p, k * 3); rot.set(own.q, k * 4); wasP.set(own.p, k * 3);
        if (query && !binding.isOwner[k]) query.move(k);
        const C = comps[compOf[k]];
        if (C) { if (!abed[k]) { abed[k] = 1; abedN++; C.abed = (C.abed ?? 0) + 1; const key = (Math.floor(own.p[0] / BED) + 512) * 2048 + Math.floor(own.p[1] / BED) + 512, list = beds.get(key); if (list) list.push(k); else beds.set(key, [k]); }
          if ((C.squashed ?? 0) < C.ks.length) part.add(C); }
      }
      // (a building only part of which was under it: the rest of it is let go; what was crushed stays lying)
      for (const C of part) { if (!C.live) { letGo(C); for (const k of C.ks) if (abed[k]) s.bodies[ids[k]]?.setFixed(true); wake(); } }
      for (const C of comps) C.squashed = 0;
      // (a tree that was pressed flat lies as it is)
      for (const g of groves) if (g.state === 'held' && g.move?.kind === 'squash') g.move.done = true;
      return n;
    },
    press(p, r, accel, crush, dt, way = null, drawn = 0.75, rousing = true) {
      if (rousing) wake();
      const cx = p.x - ox, cy = -(p.z - oz), cz = p.y;
      // (`rousing` false: what has come to rest under it is left at rest. A weight held on for seconds would else keep
      // every stone it has already laid flat live, and the card working them, for as long as it was held.)
      if (rousing) rouse(cx, cy, cz, r);
      // It is a well, and which way is down in it is `way` (the meadow's measures; straight down unless told). With down
      // being down, everything is also drawn in to its middle, p, which is on the ground: so what is built is packed
      // in on the middle in a heap. Turned any other way, things simply fall that way: sideways, or up.
      // What is nearest to where the weight comes from gives way first (`crush` is measured back along `way`).
      const W = way ? [way.x, -way.z, way.y] : [0, 0, -1], downness = Math.max(0, -W[2]);
      let top = -1e9, foot = 1e9, high = -1e9, n = 0, m = 0;
      for (let k = 0; k < ids.length; k++) {
        if (!s.bodies[ids[k]] || cap[k] || (partOfK[k] && !logK[k]) || Math.hypot(pos[k * 3] - cx, pos[k * 3 + 1] - cy, pos[k * 3 + 2] - cz) > r) continue;
        const h = (cx - pos[k * 3]) * W[0] + (cy - pos[k * 3 + 1]) * W[1] + (cz - pos[k * 3 + 2]) * W[2];
        top = Math.max(top, h); foot = Math.min(foot, h); high = Math.max(high, pos[k * 3 + 2]); m++;
      }
      pressTop = m ? high + oz : null;
      const line = top - crush * (top - foot + 0.5) * 1.05;
      for (let k = 0; k < ids.length; k++) {
        const body = s.bodies[ids[k]];
        if (!body || cap[k] || (partOfK[k] && !logK[k])) continue;
        const dx = cx - pos[k * 3], dy = cy - pos[k * 3 + 1], dz = cz - pos[k * 3 + 2], d = Math.hypot(dx, dy, dz);
        if (d > r) continue;
        // (as strong at its rim as at its middle, or nearly: it is a weight laid on, not a blow)
        const f = 1 - 0.35 * (d / r) ** 3, mass = s.mass[ids[k]], push = accel * f * dt * mass;
        // (inward, eased to nothing within two metres of the middle so that the heap does not churn: only as far as down is down)
        const flat = Math.hypot(dx, dy), inward = Math.min(1, flat / 2) * drawn * downness, l = flat || 1;
        let wx = (dx / l) * inward + W[0], wy = (dy / l) * inward + W[1], wz = W[2];
        const wl = Math.hypot(wx, wy, wz) || 1; wx /= wl; wy /= wl; wz /= wl;
        body.applyImpulse([wx * push, wy * push, wz * push]);
        if (crush > 0 && dx * W[0] + dy * W[1] + dz * W[2] > line && Math.random() < dt * 5) s.release(ids[k]);
        n++;
      }
      const side = Math.hypot(W[0], W[1]);
      for (const g of groves) {
        if (g.state === 'logs' || g.state === 'held') continue;
        // (a tree is in it if any of its trunk is)
        const dx = g.x0 - p.x, dz = g.z0 - p.z, d = Math.hypot(dx, dz, p.y - Math.max(g.y0, Math.min(g.y0 + g.H, p.y)));
        if (d > r) continue;
        // (it goes over the way things fall there: toward the middle, if down is down; under the whole weight it is broken up, and its logs go that way too)
        if (crush > 0.8 && Math.random() < dt * 2.5) toLogs(g, (at) => { const ex = cx - at[0], ey = cy - at[1], el = Math.hypot(ex, ey) || 1, sp = Math.min(6, el * 1.5) * downness; return [(ex / el) * sp + W[0] * 7, (ey / el) * sp + W[1] * 7, W[2] * 7 - 1 + 2 * Math.random()]; });
        else if (crush > 0.25 && g.state === 'stand' && Math.random() < dt * 1.2 * crush) { const fl = Math.hypot(dx, dz); if (side > 0.3) fall(g, W[0], W[1]); else if (fl > 0.5) fall(g, -dx, dz); else fall(g, Math.random() - 0.5, Math.random() - 0.5); }
      }
      return n;
    },
    /** Wind over the ground at (x, z), blowing along (dx, dz): what stands in it within `wide` is pushed so hard (m/s²). */
    push(x, z, dx, dz, wide, accel, dt) {
      wake();
      rouse(x, -z, null, wide + 3);
      for (let k = 0; k < ids.length; k++) {
        const body = s.bodies[ids[k]];
        if (!body) continue;
        const wx = ox + pos[k * 3], wz = oz - pos[k * 3 + 1], d = Math.hypot(wx - x, wz - z);
        if (d > wide || (partOfK[k] && !logK[k])) continue;
        const f = (1 - d / wide) * accel * dt * s.mass[ids[k]];
        body.applyImpulse([dx * f, -dz * f, 0.15 * f]);
      }
    },
  };
  if (native) {
    // Detach joints immediately, then submit the cleared solver slots in
    // adjacent runs. These calls never add or restore joints mid-batch.
    // Pillar placement and Time can do both and must stay synchronous.
    for (const name of ['slash', 'blast', 'orbit', 'twist', 'cleave', 'moon', 'wave', 'squashTake', 'press']) {
      const cast = api[name];
      api[name] = function (...args) {
        let result;
        world.batchRemovals(() => { result = cast.apply(this, args); });
        return result;
      };
    }
  }
  trees0 = api.memory.trees();
  return api;
}
