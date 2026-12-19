// Merefield's three: spells brought over from Merefield, the sandbox's own book. Each is pressed once.
//
//   Infinite Void  a domain closes over everything near whoever casts it: a sky of endless stars, blue-black. All that
//                  is loose inside it stops where it is and hangs there (ruin.js `voidHold`) until the void lets go.
//   Black Verdict  demonic pressure gathers to one point where they look, crimson and black, and is passed on it all at
//                  once: a column of it comes down, and what stood there is thrown out of the hole it leaves.
//   Doomfall       Merefield's Doom: a circle written on the ground where they look closes over two seconds and a half,
//                  and then something falls into it from very high up.
//
// Each is given its place by spells.js (`begin`), and is drawn and played out here (`update`).
import * as THREE from 'three';
import { surfaceAt, waterLevel, nearbyTrees } from './spell-world.js';

const VOID_R = 24, VOID_OPEN = 0.9, VOID_LIVE = 7, VOID_SHUT = 0.7;
const VERDICT_CHARGE = 0.8, VERDICT_R = 14;
const DOOM_MARK = 2.5, DOOM_FALL = 0.5, DOOM_R = 18;
const smooth = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

export function createMerefield({ world, fx, fire, ruin, scene, heard = () => {}, sizes = {} }) {
  // (a duel's are smaller than the sandbox's: duel-more.js)
  const vR = sizes.void ?? VOID_R, vLive = sizes.voidLive ?? VOID_LIVE, bR = sizes.verdict ?? VERDICT_R, dR = sizes.doomfall ?? DOOM_R;
  let struck = null;
  const rnd = fx.rnd;
  const light = { x: 0, y: -999, z: 0, r: 1, c: [1, 1, 1], power: 0 };
  let kick = 0;
  const shakeTrees = (x, z, r) => { for (const t of nearbyTrees(world, x, z, r)) if (t && Math.hypot(t.x - x, t.z - z) < r) { t.shake = 1; world.treeChanged?.(t); } };

  // A blow on the ground at p, of radius r: a hole, what is built thrown out of it, the ground burnt round it.
  function strike(p, r, power, colour, dig, key) {
    struck?.(key, p);
    const g = world.ground(p.x, p.z), wet = g < waterLevel(world, p.x, p.z);
    if (world.digs && !wet) world.dig(p.x, p.z, dig[0], dig[1]);
    ruin?.blast(new THREE.Vector3(p.x, p.y + 1, p.z), r, power);
    if (world.digs && !wet) ruin?.heave?.(p.x, p.z, dig[0], { sods: 20, clods: 44, power: 1.2 });
    if (!wet) { fire.scorch(p.x, p.z, r * 0.6); world.mark(p.x, p.z, r, 1, -1); world.mark(p.x, p.z, r * 0.7, 3, -1); }
    shakeTrees(p.x, p.z, r * 2.6);
    for (let i = 0; i < 260; i++) { const a = Math.random() * 6.283, sp = 10 + 40 * Math.random(); fx.spawn({ kind: 1, x: p.x, y: p.y + 1, z: p.z, vx: Math.cos(a) * sp, vy: 6 + 30 * Math.random(), vz: Math.sin(a) * sp, life: 1 + 2 * Math.random(), size: [0.12, 0.03], colour, grav: -14, drag: 0.4 }); }
    for (let i = 0; i < 40; i++) { const a = Math.random() * 6.283, sp = 3 + 9 * Math.random(); fx.spawn({ kind: 2, x: p.x + rnd(3), y: g + 0.8, z: p.z + rnd(3), vx: Math.cos(a) * sp, vy: 3 + 8 * Math.random(), vz: Math.sin(a) * sp, life: 2.5 + 2 * Math.random(), size: [2, 8], colour: [0.08, 0.05, 0.09], alpha: 0.55, drag: 0.8 }); }
    for (let i = 0; i < 120; i++) { const a = Math.random() * 6.283, sp = 5 + 18 * Math.random(); fx.spawn({ kind: 4, x: p.x + rnd(2), y: g + 0.3, z: p.z + rnd(2), vx: Math.cos(a) * sp, vy: 8 + 20 * Math.random(), vz: Math.sin(a) * sp, life: 2 + 1.5 * Math.random(), size: [0.1 + 0.1 * Math.random(), 0.1], colour: Math.random() < 0.5 ? [0.3, 0.2, 0.1] : [0.15, 0.1, 0.06], grav: -16, drag: 0.35, rot: Math.random() * 6.283, spin: rnd(12) }); }
    fx.spawn({ kind: 6, x: p.x, y: p.y + 3, z: p.z, life: 0.5, size: [r, r * 4], colour: [colour[0] * 0.9 + 0.1, colour[1] * 0.9 + 0.1, colour[2] * 0.9 + 0.1], alpha: 1.2 });
    heard('sunImpact', { x: p.x, y: p.y, z: p.z, R: r / 2.2 });
    kick = Math.max(kick, 1.7);
  }

  // A ring on the ground, for the circles of Black Verdict and Doomfall.
  const ringMat = (hue) => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uOn: { value: 0 }, uIn: { value: 0.8 }, uNow: { value: 0 }, uHue: { value: new THREE.Vector3(...hue) } },
    vertexShader: /* glsl */ `varying vec2 vC; void main() { vC = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vC; uniform float uOn; uniform float uIn; uniform float uNow; uniform vec3 uHue;
      void main() {
        float r = length(vC), a = atan(vC.y, vC.x);
        if (r > 1.0) discard;
        float rim = exp(-pow((r - 0.96) * 40.0, 2.0)), inner = exp(-pow((r - uIn) * 30.0, 2.0));
        float ticks = step(0.5, fract(a * 6.0 / 3.14159 + uNow * 0.4)) * smoothstep(0.8, 0.86, r) * (1.0 - smoothstep(0.9, 0.93, r));
        float star = 0.0; for (int i = 0; i < 5; i++) { float t = float(i) * 1.2566 + uNow * 0.2; vec2 d = vec2(cos(t), sin(t)); star += exp(-pow(abs(dot(vC, vec2(-d.y, d.x))) * 60.0, 2.0)) * step(r, 0.8); }
        float I = rim * 1.4 + inner * 1.2 + ticks * 0.8 + star * 0.35 + 0.08 * (1.0 - r);
        gl_FragColor = vec4(uHue * I * uOn, 1.0);
      }`,
  });
  const disc = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const makeRing = (hue) => { const m = new THREE.Mesh(disc, ringMat(hue)); m.visible = false; m.frustumCulled = false; m.renderOrder = 9; scene.add(m); return m; };

  // --- Infinite Void ---------------------------------------------------------------------------------------------
  const voidMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uOn: { value: 0 }, uNow: { value: 0 } },
    vertexShader: /* glsl */ `varying vec3 vD; varying vec3 vW; void main() { vD = normalize(position); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      varying vec3 vD; varying vec3 vW; uniform float uOn; uniform float uNow;
      float h(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      float stars(vec3 d, float n) { vec3 c = floor(d * n), f = fract(d * n) - 0.5; float s = h(c); float b = step(0.93, s) * exp(-dot(f, f) * 60.0 * (1.5 - s)); return b * (0.6 + 0.4 * sin(uNow * 3.0 + s * 40.0)); }
      void main() {
        vec3 d = normalize(vD);
        float sw = sin(atan(d.z, d.x) * 3.0 + d.y * 6.0 - uNow * 0.6) * 0.5 + 0.5;
        vec3 deep = mix(vec3(0.005, 0.01, 0.06), vec3(0.05, 0.08, 0.32), sw * 0.6 + 0.2 * d.y);
        float s = stars(d, 40.0) + stars(d.yzx, 90.0) * 0.6 + stars(d.zxy, 160.0) * 0.4;
        vec3 vdir = normalize(vW - cameraPosition);
        float rim = pow(1.0 - abs(dot(vdir, d)), 3.0);
        vec3 col = deep + vec3(0.75, 0.88, 1.0) * s * 2.2 + vec3(0.3, 0.5, 1.6) * rim * 0.9;
        float a = (0.62 + 0.3 * rim + 0.4 * s) * uOn;
        gl_FragColor = vec4(col, clamp(a, 0.0, 0.95));
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 40), voidMat);
  dome.visible = false; dome.frustumCulled = false; dome.renderOrder = 10;
  scene.add(dome);
  // (the screen goes blue-black at its edges while whoever is looking is inside it)
  const veil = document.createElement('div');
  Object.assign(veil.style, { position: 'fixed', inset: '0', pointerEvents: 'none', opacity: '0', zIndex: '3', background: 'radial-gradient(ellipse at center, rgba(0,0,0,0) 35%, rgba(6,12,60,0.55) 75%, rgba(2,4,24,0.85) 100%)', mixBlendMode: 'multiply' });
  document.body.appendChild(veil);
  const V = { phase: 'idle', t: 0, C: new THREE.Vector3(), held: 0, beat: 0 };
  const infiniteVoid = {
    reach: vR, wait: 4,
    get busy() { return V.phase !== 'idle'; },
    get centre() { return V.C; },
    get strength() { return V.phase === 'open' ? smooth(V.t / VOID_OPEN) : V.phase === 'live' ? 1 : V.phase === 'shut' ? 1 - smooth(V.t / VOID_SHUT) : 0; },
    begin(feet) {
      if (V.phase !== 'idle') return false;
      V.phase = 'open'; V.t = 0; V.beat = 0; V.C.set(feet.x, feet.y + 1, feet.z);
      for (let i = 0; i < 180; i++) { const a = Math.random() * 6.283, b = Math.random() * 3.1 - 1.55, sp = 8 + 20 * Math.random(); fx.spawn({ kind: 1, x: V.C.x, y: V.C.y, z: V.C.z, vx: Math.cos(a) * Math.cos(b) * sp, vy: Math.sin(b) * sp, vz: Math.sin(a) * Math.cos(b) * sp, life: 0.8 + 0.8 * Math.random(), size: [0.1, 0.03], colour: Math.random() < 0.5 ? [0.7, 0.85, 1] : [1, 1, 1], drag: 1.5 }); }
      fx.spawn({ kind: 6, x: V.C.x, y: V.C.y, z: V.C.z, life: 0.6, size: [6, 30], colour: [0.6, 0.75, 1], alpha: 1 });
      heard('sunClap', { x: V.C.x, y: V.C.y, z: V.C.z });
      kick = Math.max(kick, 1.1);
      return true;
    },
    clear() { if (V.phase !== 'idle') ruin?.voidRelease?.(); V.phase = 'idle'; dome.visible = false; veil.style.opacity = '0'; },
  };

  // --- Black Verdict ---------------------------------------------------------------------------------------------
  const vRing = makeRing([3.2, 0.35, 1.3]);
  const column = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 40, 1, true).translate(0, 0.5, 0), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uOn: { value: 0 }, uNow: { value: 0 } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; uniform float uOn; uniform float uNow;
      void main() {
        float streak = 0.5 + 0.5 * sin(vUv.x * 60.0 + vUv.y * 20.0 + uNow * 40.0);
        float edge = pow(abs(vUv.x * 2.0 - 1.0), 0.0);
        vec3 col = mix(vec3(0.02, 0.0, 0.02), vec3(2.6, 0.2, 0.9), streak * 0.55 * (1.0 - vUv.y));
        gl_FragColor = vec4(col * edge, uOn * (0.85 - 0.5 * vUv.y));
      }`,
  }));
  column.visible = false; column.frustumCulled = false; column.renderOrder = 10;
  scene.add(column);
  const B = { phase: 'idle', t: 0, C: new THREE.Vector3() };
  const verdict = {
    reach: bR * 0.55, wait: 3.5,
    get busy() { return B.phase !== 'idle'; },
    get centre() { return B.C; },
    begin(p) {
      if (B.phase !== 'idle') return false;
      B.phase = 'charge'; B.t = 0; B.C.copy(p);
      return true;
    },
    clear() { B.phase = 'idle'; vRing.visible = false; column.visible = false; },
  };

  // --- Doomfall --------------------------------------------------------------------------------------------------
  const dRing = makeRing([1.6, 0.7, 3.4]);
  const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshBasicMaterial({ color: 0x14081f }));
  const halo = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: 0x9b55ff, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }));
  for (const m of [rock, halo]) { m.visible = false; m.frustumCulled = false; scene.add(m); }
  const D = { phase: 'idle', t: 0, C: new THREE.Vector3(), from: new THREE.Vector3() };
  const doomfall = {
    reach: dR * 0.5, wait: 4,
    get busy() { return D.phase !== 'idle'; },
    get centre() { return D.C; },
    /** How far the circle has closed, 0 to 1. */
    get closing() { return D.phase === 'mark' ? D.t / DOOM_MARK : D.phase === 'idle' ? 0 : 1; },
    begin(p) {
      if (D.phase !== 'idle') return false;
      D.phase = 'mark'; D.t = 0; D.C.copy(p);
      D.from.set(p.x + 18, p.y + 140, p.z - 12);
      return true;
    },
    clear() { D.phase = 'idle'; dRing.visible = false; rock.visible = false; halo.visible = false; },
  };

  const lampTo = (x, y, z, r, c, power) => { if (power > light.power) Object.assign(light, { x, y, z, r, c, power }); };
  return {
    void: infiniteVoid, verdict, doomfall, light,
    /** Told where Black Verdict or Doomfall strikes, as it does: (key, place). */
    set struck(f) { struck = f; },
    get kick() { return kick; },
    clear() { infiniteVoid.clear(); verdict.clear(); doomfall.clear(); },
    update(dt, realDt, camera) {
      kick = Math.max(0, kick - realDt * 2.5);
      light.power = 0;
      const now = performance.now() / 1000;

      // Infinite Void
      if (V.phase !== 'idle') {
        V.t += realDt;
        if (V.phase === 'open' && V.t >= VOID_OPEN) { V.phase = 'live'; V.t = 0; }
        else if (V.phase === 'live' && V.t >= vLive) { V.phase = 'shut'; V.t = 0; ruin?.voidRelease?.(); kick = Math.max(kick, 0.8); }
        else if (V.phase === 'shut' && V.t >= VOID_SHUT) { infiniteVoid.clear(); }
        if (V.phase !== 'idle') {
          const k = infiniteVoid.strength, size = V.phase === 'open' ? vR * (0.15 + 0.85 * smooth(V.t / VOID_OPEN)) : V.phase === 'shut' ? vR * (1 - 0.85 * smooth(V.t / VOID_SHUT)) : vR;
          dome.visible = true; dome.position.copy(V.C); dome.scale.setScalar(size);
          voidMat.uniforms.uOn.value = k; voidMat.uniforms.uNow.value = now;
          // (everything loose inside it is caught, again and again, so that what falls into it is caught as well)
          if (V.phase === 'live') { V.beat -= realDt; if (V.beat <= 0) { V.beat = 0.2; ruin?.voidHold?.(V.C, vR); } }
          // (streams of what it knows go out from its middle, slowly, and stop)
          if (V.phase === 'live' && Math.random() < realDt * 40) { const a = Math.random() * 6.283, b = Math.random() * 2 - 0.6, sp = 2 + 5 * Math.random(); fx.spawn({ kind: 1, x: V.C.x, y: V.C.y, z: V.C.z, vx: Math.cos(a) * sp, vy: b * sp, vz: Math.sin(a) * sp, life: 2 + 2 * Math.random(), size: [0.08, 0.02], colour: [0.8, 0.9, 1], drag: 0.9 }); }
          const inside = camera.position.distanceTo(V.C) < size;
          veil.style.opacity = String((inside ? 1 : 0.25) * k);
          lampTo(V.C.x, V.C.y + 4, V.C.z, vR * 1.6, [0.35, 0.5, 1.8], 0.9 * k);
        }
      }

      // Black Verdict
      if (B.phase !== 'idle') {
        B.t += realDt;
        const p = B.C;
        if (B.phase === 'charge') {
          const u = B.t / VERDICT_CHARGE;
          vRing.visible = true; vRing.position.set(p.x, p.y + 0.15, p.z); vRing.scale.setScalar(bR * (1 - 0.45 * u));
          vRing.material.uniforms.uOn.value = smooth(u * 3); vRing.material.uniforms.uIn.value = 0.85 - 0.6 * u; vRing.material.uniforms.uNow.value = now * 4;
          // (pressure drawn in to the point from all round, crimson and black)
          for (let n = Math.floor(realDt * 220); n > 0; n--) { const a = Math.random() * 6.283, r = bR * (0.6 + 0.6 * Math.random()), y = p.y + 1 + 10 * Math.random(); const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r; fx.spawn({ kind: 1, x, y, z, vx: (p.x - x) * 2.2, vy: (p.y + 1 - y) * 2.2, vz: (p.z - z) * 2.2, life: 0.45, size: [0.12, 0.03], colour: Math.random() < 0.65 ? [1, 0.15, 0.5] : [0.12, 0.02, 0.1] }); }
          lampTo(p.x, p.y + 2, p.z, 14, [2.2, 0.2, 0.8], 0.4 + 0.6 * u);
          if (B.t >= VERDICT_CHARGE) { B.phase = 'strike'; B.t = 0; strike(p, bR, 4.2, [1, 0.2, 0.55], [5.2, 2.6], 'verdict'); }
        } else if (B.phase === 'strike') {
          const u = B.t / 0.9;
          column.visible = true; column.position.set(p.x, p.y - 1, p.z); column.scale.set(3.2 * (1 - 0.6 * u), 90, 3.2 * (1 - 0.6 * u));
          column.material.uniforms.uOn.value = 1 - smooth(u); column.material.uniforms.uNow.value = now;
          vRing.material.uniforms.uOn.value = 1 - smooth(u); vRing.scale.setScalar(bR * (0.55 + 0.9 * u));
          lampTo(p.x, p.y + 3, p.z, 30, [2.6, 0.25, 0.9], 1.4 * (1 - u));
          if (B.t >= 0.9) verdict.clear();
        }
      }

      // Doomfall
      if (D.phase !== 'idle') {
        D.t += realDt;
        const p = D.C;
        if (D.phase === 'mark' || D.phase === 'fall') {
          const u = Math.min(1, (D.phase === 'mark' ? D.t : DOOM_MARK + D.t) / DOOM_MARK);
          dRing.visible = true; dRing.position.set(p.x, p.y + 0.15, p.z); dRing.scale.setScalar(dR * 0.62);
          dRing.material.uniforms.uOn.value = smooth(u * 4) * (0.8 + 0.4 * Math.sin(now * (6 + 18 * u)));
          dRing.material.uniforms.uIn.value = 0.92 * (1 - u); dRing.material.uniforms.uNow.value = now * (1 + 3 * u);
          lampTo(p.x, p.y + 2, p.z, 16, [1.2, 0.5, 2.6], 0.3 + 0.5 * u);
          if (D.phase === 'mark' && D.t >= DOOM_MARK - DOOM_FALL) { D.phase = 'fall'; D.t = 0; heard('nadirDive', { x: p.x, y: p.y, z: p.z }); }
        }
        if (D.phase === 'fall') {
          const u = Math.min(1, D.t / DOOM_FALL), e = u * u;
          rock.visible = halo.visible = true;
          rock.position.lerpVectors(D.from, p, e); rock.scale.setScalar(2.6); rock.rotation.x += realDt * 5; rock.rotation.y += realDt * 3;
          halo.position.copy(rock.position); halo.scale.setScalar(4.5 + Math.random());
          for (let n = 0; n < 8; n++) fx.spawn({ kind: 0, x: rock.position.x + rnd(1.5), y: rock.position.y + rnd(1.5), z: rock.position.z + rnd(1.5), vx: rnd(2), vy: 8, vz: rnd(2), life: 0.5 + 0.4 * Math.random(), size: [1.2, 2.5], colour: [0.7, 0.35, 1], drag: 1.5 });
          for (let n = 0; n < 2; n++) fx.spawn({ kind: 2, x: rock.position.x, y: rock.position.y, z: rock.position.z, vx: rnd(1), vy: 2, vz: rnd(1), life: 2.5, size: [2, 6], colour: [0.12, 0.06, 0.16], alpha: 0.45, drag: 0.8 });
          lampTo(rock.position.x, rock.position.y, rock.position.z, 30, [1.4, 0.6, 3], 1);
          if (u >= 1) {
            D.phase = 'after'; D.t = 0; rock.visible = halo.visible = false;
            p.y = surfaceAt(world, p.x, p.z);
            strike(p, dR, 3.8, [0.75, 0.45, 1], [7.5, 3.2], 'doomfall');
          }
        } else if (D.phase === 'after') {
          const u = D.t / 1.2;
          dRing.material.uniforms.uOn.value = 1 - smooth(u); dRing.scale.setScalar(dR * (0.62 + 0.8 * u));
          lampTo(p.x, p.y + 3, p.z, 34, [1.4, 0.6, 3], 1.3 * (1 - u));
          if (D.t >= 1.2) doomfall.clear();
        }
      }
    },
  };
}
