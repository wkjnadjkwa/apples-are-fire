// The wizard, as a player is seen from outside: a figure with recorded moves, lit as everything in the meadow is
// lit, with the staff in his right hand and his fingers closed round it.
//
// He is not played a move at a time. He is told each frame how whoever he stands for is moving and what they are
// doing with a spell, and makes of it the mix of moves that fits: his legs by how fast and which way he goes over
// the ground, his arms by the spell when there is one. So the same few numbers move him whether they come from the
// keys, from another player far away, or from a list of things to do.
//
// The figure and his moves are not in a copy of this repository (MISSING_ASSETS.md): without public/people/wizard.glb
// there is no wizard, and the game says so in the console and goes on.
import { Walker } from './player.js';
import { SANDBOX, VALE } from './vale/layout.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneFigure } from 'three/addons/utils/SkeletonUtils.js';
import { AIR, GROUND } from './air.js';
import { createHeld, GRIP } from './staff.js';

const V = () => new THREE.Vector3();
const RAD = Math.PI / 180;
const ramp = (x, a, b) => THREE.MathUtils.smoothstep(x, a, b);
// the staff where his hand closes on it: how thick its wrapped grip is (m, to its middle), and how thick his palm is
// under the line of his hand's bones
const SHAFT = 0.0285, PALM = 0.016;

// The moves he is made of, out of all that were recorded.
const WAYS = ['forward', 'back', 'left', 'right'];
const MOVES = {
  idle: 'standing idle',
  ...Object.fromEntries(WAYS.map((w) => [`walk ${w}`, `standing walk ${w}`])),
  ...Object.fromEntries(WAYS.map((w) => [`run ${w}`, `standing run ${w}`])),
  sprint: 'standing sprint forward',
  jump: 'standing jump running',
  // a spell thrown at once: the hand with the staff is drawn back and thrust out
  quick: 'standing 1h magic attack 01',
  // a spell gathered and let go: both arms go up and wide as it gathers, and are thrown forward
  big: 'standing 2h magic attack 01',
  // a ward held up before him; a blow taken; and the last of him
  block: 'standing block idle',
  react: 'standing react small from front',
  death: 'standing react death backward',
};
// Duels launch projectiles from the animated crystal. Keep all combat
// recordings and blends there unchanged, even while jumping or dashing.
const QUICK = SANDBOX ? { from: 0.69, to: 1.18, rate: 1.45 } : { from: 0.62, to: 1.5, rate: 1.7 };
const BIG = { low: 0.25, high: 1.05, to: 2.25, rate: 1.5 };
// how far his hips turn on his thighs when he is sunk to spring (radians; his knees, twice that)
const HIP = 1.12;
// A spell poured has no recorded move: his arms are stilled, his other arm stays at his side, and the hand with the
// staff is brought before him, the staff tipped forward at what it is poured on. Where that hand is held, as he
// faces (m forward, to his right, and above his hips), and how far the staff's head is raised from level (degrees).
const POUR = { forward: 0.42, right: 0.28, up: 0.22, raised: 40 };
// which joints are the arms' and which the legs': a spell takes his arms and leaves him his legs
const UPPER = /Spine[12]|Neck|Head|Shoulder|Arm|Hand/;

/** The meadow's paint on a figure that has a picture for its colours. */
function painted(air, map) {
  const m = new THREE.MeshLambertMaterial();
  const own = { tFigure: { value: map }, uStruck: { value: 0 }, uCharge: { value: 0 }, uChargeCol: { value: new THREE.Vector3(0.3, 0.7, 1.6) } };
  m.onBeforeCompile = (s) => {
    air.share(s);
    Object.assign(s.uniforms, own);
    s.vertexShader = 'varying vec3 vWorld; varying vec3 vNw; varying vec2 vAt;\n' + s.vertexShader
      .replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\n  vNw = normalize((vec4(transformedNormal, 0.0) * viewMatrix).xyz); vAt = uv;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  vWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = AIR + GROUND + 'uniform sampler2D tFigure; uniform float uStruck; uniform float uCharge; uniform vec3 uChargeCol; varying vec3 vWorld; varying vec3 vNw; varying vec2 vAt;\n' + s.fragmentShader
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  normal = directionalLights[0].direction;')
      .replace('#include <opaque_fragment>', /* glsl */ `
  vec3 fN = normalize(vNw), fA = texture2D(tFigure, vAt).rgb, fV = normalize(cameraPosition - vWorld);
  float fL = smoothstep(-0.1, 0.55, dot(fN, uSun)) * outgoingLight.g;
  vec3 fC = lit(fA, fL, 0.35 + 0.65 * (fN.y * 0.5 + 0.5));
  // (a light along his edges, as a painter puts on a round thing to turn it)
  // Normalized vectors can round past 1. A negative pow base can poison a whole glow mip.
  float fRim = max(0.0, 1.0 - abs(dot(fN, fV)));
  fC += fA * uSunCol * pow(fRim, 3.0) * 0.4 * outgoingLight.g;
  fC += fA * lamps(vWorld) * (0.4 + 0.6 * max(dot(fN, normalize(uLamp[0].xyz - vWorld)), 0.0));
  // (a spell gathered in all of him, not only in his staff: its light along his edges, and some of it over all of him)
  fC += (uChargeCol * pow(fRim, 1.8) * 1.5 + fA * uChargeCol * vec3(1.0, 0.786, 0.625) * 0.35) * uCharge;
  fC = mix(fC, vec3(1.0, 0.95, 0.9), uStruck);
  gl_FragColor = vec4(air(fC, vWorld), 1.0);`);
  };
  m.customProgramCacheKey = () => 'figure';
  m.own = own;
  return m;
}

/** Loads the figure once; `make()` then stands a wizard in the world, as many times as there are players. */
export async function loadWizard({ air, world, scene, url = './people/wizard.glb' }) {
  const gltf = await new GLTFLoader().loadAsync(url);
  let map = null;
  gltf.scene.traverse((o) => { if (o.isMesh && o.material.map) map = o.material.map; });
  if (map) map.anisotropy = 4;
  const material = painted(air, map);
  // His moves, made ready once. Those that cover ground as recorded are made on the spot, and how far one round of
  // them went is kept: that is what says how fast to play them so that his feet do not slide.
  const recorded = Object.fromEntries(gltf.animations.map((c) => [c.name, c]));
  const fingers = /RightHand(Thumb|Index|Middle|Ring|Pinky)/;
  let hipsName = null, hipsParent = null;
  gltf.scene.traverse((o) => { if (o.isBone && /Hips$/.test(o.name)) { hipsName = o.name; hipsParent = o.parent; } });
  gltf.scene.updateMatrixWorld(true);
  const armScale = hipsParent.getWorldScale(V()).x, armTurn = hipsParent.getWorldQuaternion(new THREE.Quaternion()), armBack = armTurn.clone().invert(), went = V();
  // How thick each finger of his right hand is (m, to its middle): from his skin, about the line of each finger's
  // middle bone. The staff is closed on by that much.
  const thick = {};
  gltf.scene.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    o.skeleton.update();
    const pos = o.geometry.attributes.position, si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight, v = V(), a = V(), b = V(), ab = V();
    for (const finger of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
      const from = o.skeleton.bones.findIndex((x) => new RegExp(`RightHand${finger}2$`).test(x.name)), to = o.skeleton.bones.find((x) => new RegExp(`RightHand${finger}3$`).test(x.name));
      if (from < 0 || !to) continue;
      o.skeleton.bones[from].getWorldPosition(a); to.getWorldPosition(b); ab.copy(b).sub(a);
      const far = [];
      for (let i = 0; i < pos.count; i++) {
        let w = 0;
        for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === from) w += sw.getComponent(i, k);
        if (w < 0.6) continue;
        o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld).sub(a);
        const along = THREE.MathUtils.clamp(v.dot(ab) / ab.lengthSq(), 0, 1);
        far.push(v.addScaledVector(ab, -along).length());
      }
      far.sort((x, y) => x - y);
      if (far.length > 8) thick[finger] = far[Math.floor(far.length * 0.8)];
    }
  });
  const moves = {};
  for (const [key, name] of Object.entries(MOVES)) {
    const clip = recorded[name];
    if (!clip) { console.warn('the wizard has no move called', name); continue; }
    clip.tracks = clip.tracks.filter((t) => !fingers.test(t.name));
    let stride = 0;
    if (/walk|run|sprint|jump/.test(key)) {
      const v = clip.tracks.find((t) => t.name === `${hipsName}.position`).values, n = v.length / 3;
      for (let i = n - 1; i >= 1; i--) {
        went.set(v[i * 3] - v[0], v[i * 3 + 1] - v[1], v[i * 3 + 2] - v[2]).applyQuaternion(armTurn);
        if (i === n - 1) stride = Math.hypot(went.x, went.z) * armScale;
        // The Walker already supplies the jump arc. Keep only a short lift
        // of the hips as he tucks his legs.
        went.x = 0; went.z = 0;
        if (SANDBOX && key === 'jump') went.y = Math.min(went.y, 0.1 / armScale);
        went.applyQuaternion(armBack);
        v[i * 3] = v[0] + went.x; v[i * 3 + 1] = v[1] + went.y; v[i * 3 + 2] = v[2] + went.z;
      }
    }
    const part = (up) => new THREE.AnimationClip(`${key}|${up ? 'up' : 'lo'}`, clip.duration, clip.tracks.filter((t) => UPPER.test(t.name.split('.')[0]) === up));
    moves[key] = { lo: part(false), up: part(true), seconds: clip.duration, stride };
  }

  function make() {
    // (each has his own paint, of the one kind: what a spell puts on one of them is not on the other)
    const figure = cloneFigure(gltf.scene), body = new THREE.Group(), mine = painted(air, map);
    body.add(figure);
    scene.add(body);
    const bones = {};
    figure.traverse((o) => {
      if (o.isBone) bones[o.name.replace(/^mixamorig:?/, '')] = o;
      if (o.isMesh) { o.material = mine; o.castShadow = o.receiveShadow = true; o.frustumCulled = false; }
    });

    // --- the staff, in his right hand ---
    // As he stands with his arms out: which way his fingers run, which way his thumb is, and which way his palm faces.
    // The staff lies across the palm at the root of the fingers, its head to the thumb's side.
    figure.updateMatrixWorld(true);
    const hand = bones.RightHand, at = (b) => b.getWorldPosition(V());
    // (a figure with fewer fingers, such as Peasant Man's thumb and first finger, is gripped by his first finger)
    const wrist = at(hand), knuckle = at(bones.RightHandMiddle1 ?? bones.RightHandIndex1), reach = knuckle.distanceTo(wrist);
    // (how long his leg is, hip to ankle, and where he stands in himself: for sinking him on his knees)
    const legLong = at(bones.LeftUpLeg).distanceTo(at(bones.LeftFoot)), figureY = figure.position.y, bend = new THREE.Quaternion(), ACROSS = V(1, 0, 0);
    const fingersWay = knuckle.clone().sub(wrist).normalize();
    const thumb = at(bones.RightHandThumb2).sub(wrist); thumb.addScaledVector(fingersWay, -thumb.dot(fingersWay)).normalize();
    const palm = V().crossVectors(fingersWay, thumb); if (palm.y > 0) palm.negate();
    const held = createHeld({ air, atlas: world.atlas }), holder = new THREE.Group(), turn = new THREE.Matrix4(), grip = V();
    // (how his hand is turned, for the staff to lie a given way: asked of how it was as he stood)
    let gripTurn = null;
    {
      const x = fingersWay.clone(), y = thumb.clone(), z = V().crossVectors(x, y);
      turn.makeBasis(x, y, z);
      gripTurn = new THREE.Quaternion().setFromRotationMatrix(turn).invert().multiply(hand.getWorldQuaternion(new THREE.Quaternion()));
      // (it lies in the fold of the hand: against the palm, and just short of the roots of the fingers)
      const where = wrist.clone().addScaledVector(fingersWay, reach * 0.74).addScaledVector(palm, SHAFT + PALM);
      grip.copy(where);
      // (so that the staff's grip, not its head, is what sits in the hand)
      where.sub(GRIP.clone().applyMatrix4(turn));
      turn.setPosition(where);
      holder.matrix.copy(hand.matrixWorld).invert().multiply(turn);
      holder.matrix.decompose(holder.position, holder.quaternion, holder.scale);
      holder.add(held.group);
      hand.add(holder);
    }
    // His fingers close round it, and stay closed whatever the rest of him does. Each joint in turn is bent round the
    // staff until the next joint along comes to rest on it: no nearer its middle than the staff and that finger are thick.
    {
      const q = new THREE.Quaternion(), axis = V(), p = V(), rest = new THREE.Quaternion();
      // (how far a point is from the line down the staff's middle)
      const off = (b) => { b.getWorldPosition(p).sub(grip); return p.addScaledVector(thumb, -p.dot(thumb)).length(); };
      const bend = (b, by) => { b.quaternion.copy(rest).premultiply(q.setFromAxisAngle(axis, by * RAD)); b.updateWorldMatrix(false, true); };
      const close = (b, next, about, room, most = 105) => {
        rest.copy(b.quaternion);
        b.parent.getWorldQuaternion(q).invert(); axis.copy(about).applyQuaternion(q).normalize();
        // (already within it as he stands: opened until it is out; else closed until it touches, or as near as it gets)
        let best = 0, least = Infinity;
        if (off(next) < room) { for (let d = 0; d >= -40; d--) { bend(b, d); best = d; if (off(next) >= room) break; } }
        else for (let d = 0; d <= most; d++) { bend(b, d); const o = off(next); if (o <= room) { best = d; break; } if (o < least) { least = o; best = d; } }
        bend(b, best);
        return best;
      };
      const curl = V().crossVectors(fingersWay, palm), told = [];
      for (const finger of ['Index', 'Middle', 'Ring', 'Pinky']) {
        const j = [1, 2, 3, 4].map((i) => bones[`RightHand${finger}${i}`]);
        if (j.some((b) => !b)) continue;
        const room = SHAFT + (thick[finger] ?? 0.011);
        told.push(`${finger} ${[0, 1, 2].map((i) => close(j[i], j[i + 1], curl, room)).join('/')}`);
      }
      // His thumb goes round the other way, beside his first finger: it is first laid across the staff, toward the far
      // side of it from his palm, and then bent round like the others.
      const t = [1, 2, 3, 4].map((i) => bones[`RightHandThumb${i}`]);
      if (t.every(Boolean)) {
        const room = SHAFT + (thick.Thumb ?? 0.012), from = at(t[0]), long = at(t[1]).distanceTo(from), way = V(), best = V();
        let score = -Infinity;
        for (let a = 0; a < 360; a += 2) {
          way.copy(fingersWay).multiplyScalar(Math.cos(a * RAD)).addScaledVector(palm, Math.sin(a * RAD)).multiplyScalar(0.94).addScaledVector(thumb, 0.34);
          p.copy(from).addScaledVector(way, long).sub(grip); p.addScaledVector(thumb, -p.dot(thumb));
          const sc = -Math.abs(p.length() - room) * 60 + way.dot(palm);
          if (sc > score) { score = sc; best.copy(way); }
        }
        rest.copy(t[0].quaternion);
        t[0].parent.getWorldQuaternion(q);
        const turnTo = new THREE.Quaternion().setFromUnitVectors(at(t[1]).sub(from).normalize(), best.normalize());
        t[0].quaternion.premultiply(q.clone().invert().multiply(turnTo).multiply(q)); t[0].updateWorldMatrix(false, true);
        const round = curl.clone().negate();
        told.push(`Thumb ${[1, 2].map((i) => close(t[i], t[i + 1], round, room, 80)).join('/')}`);
      }
      if (!loadWizard.told) { loadWizard.told = true; console.log(`the wizard's grip (degrees a joint): ${told.join(', ')}; fingers ${Object.entries(thick).map(([k, v]) => `${k} ${(v * 1000).toFixed(0)} mm`).join(' ')}`); }
    }

    // --- how he carries it ---
    // A hand closed round a staff holds it across the forearm, and the forearm can be rolled: whatever his arm is
    // doing, it is rolled so that the staff stands as near upright as that allows, leaning a little the way he faces.
    // Half the roll is his forearm's and half his wrist's, so that neither is wrung.
    const fore = bones.RightForeArm, carry = { roll: 0, lean: 0.3 };
    const a = V(), b = V(), along = V(), stands = V(), wanted = V(), cross = V(), pq = new THREE.Quaternion(), rq = new THREE.Quaternion();
    const rollBone = (bone, angle) => {
      bone.parent.getWorldQuaternion(pq);
      bone.quaternion.premultiply(rq.setFromAxisAngle(a.copy(along).applyQuaternion(pq.invert()), angle));
      bone.updateWorldMatrix(false, true);
    };
    function carryStaff(dt) {
      fore.getWorldPosition(a); hand.getWorldPosition(b);
      along.copy(b).sub(a).normalize();
      // (a fallen wizard does not hold his staff up: his arm is left rolled as it was when he was felled, and the staff
      // goes down with his hand. Stood up for all the way down and on the ground, it was thrown about by his wrist.)
      if (is.dead) { rollBone(fore, carry.roll * 0.5); rollBone(hand, carry.roll * 0.5); return; }
      stands.setFromMatrixColumn(held.group.matrixWorld, 1).normalize();
      wanted.set(Math.sin(body.rotation.y) * carry.lean, 1, Math.cos(body.rotation.y) * carry.lean).normalize();
      stands.addScaledVector(along, -stands.dot(along)); wanted.addScaledVector(along, -wanted.dot(along));
      // (an arm held straight up or down cannot stand a staff up at all: then it is left as the move has it)
      // (nor is it rolled while it is pointed: then his hand is turned to where the staff must lie)
      const can = ramp(wanted.length(), 0.12, 0.45) * (1 - got.aim) * (1 - hurlK);
      const want = Math.atan2(along.dot(cross.crossVectors(stands, wanted)), stands.dot(wanted)) * can;
      let d = want - carry.roll; d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
      carry.roll += d * (dt > 0 ? 1 - Math.exp(-dt * 14) : 1);
      rollBone(fore, carry.roll * 0.5); rollBone(hand, carry.roll * 0.5);
      // Upright alone can put the crook through the back of his head when the
      // forearm goes out. Bend the closed wrist a little as the staff crosses
      // inwards. Limit the bend to 39 degrees, yielding to an aimed grip.
      const ease = SANDBOX ? (1 - ramp(got.aim, .22, 1)) * (1 - hurlK) * (1 - got.ward) * (1 - reachK) : 0;
      if (ease > .003) {
        stands.setFromMatrixColumn(held.group.matrixWorld, 1).normalize();
        const sy = Math.sin(body.rotation.y), cy = Math.cos(body.rotation.y);
        wanted.set(sy * .25 - cy * .08, 1, cy * .25 + sy * .08).normalize();
        const crossBody = ramp(stands.x * cy - stands.z * sy, -0.05, .62);
        const lift = Math.min(.54, .68 / Math.max(.01, stands.angleTo(wanted)));
        turnBone(hand, dq.setFromUnitVectors(stands, wanted), lift * ease * crossBody);
      }
    }

    // --- how he points it ---
    // To pour a spell, the hand with the staff is brought before him and the staff tipped forward: his arm is bent to
    // put his wrist there, elbow down and out, and his hand turned so the staff lies as it must. (So much of it, 0 to 1.)
    const upper = bones.RightArm, upperLong = at(fore).distanceTo(at(upper)), foreLong = at(hand).distanceTo(at(fore));
    const T = V(), S = V(), E = V(), D = V(), dir = V(), pole = V(), cur = V(), bx = V(), bz = V(), dq = new THREE.Quaternion(), part = new THREE.Quaternion(), basis = new THREE.Matrix4();
    const turnBone = (bone, by, w) => {
      part.identity().slerp(by, w);
      bone.parent.getWorldQuaternion(pq);
      bone.quaternion.premultiply(rq.copy(pq).invert().multiply(part).multiply(pq));
      bone.updateWorldMatrix(false, true);
    };
    const swing = (bone, child, way, w) => { bone.getWorldPosition(a); child.getWorldPosition(b); turnBone(bone, dq.setFromUnitVectors(cur.copy(b).sub(a).normalize(), way), w); };
    // (`as`: held another way than to pour. Where his hand is, as POUR says it; which way the staff's head points; and
    // that his elbow is out to his side, not down.)
    function pointStaff(w, as = null) {
      const sy = Math.sin(body.rotation.y), cy = Math.cos(body.rotation.y), up = POUR.raised * RAD, P = as ?? POUR;
      // (`as.arm`: where his hand is is told from his shoulder, in arm's lengths, not from his hips in metres: so it is
      // never asked to be further off than his arm can reach, whatever his body is doing under it)
      const by = as?.arm ? upperLong + foreLong : 1;
      (as?.arm ? upper : bones.Hips).getWorldPosition(T);
      T.x += (sy * P.forward - cy * P.right) * by; T.z += (cy * P.forward + sy * P.right) * by; T.y += P.up * by;
      if (as) D.copy(as.dir); else D.set(sy * Math.cos(up), Math.sin(up), cy * Math.cos(up));
      upper.getWorldPosition(S);
      dir.copy(T).sub(S);
      const d = Math.min(dir.length(), (upperLong + foreLong) * 0.98), cosA = THREE.MathUtils.clamp((upperLong * upperLong + d * d - foreLong * foreLong) / (2 * upperLong * d), -1, 1);
      dir.normalize(); T.copy(S).addScaledVector(dir, d);
      if (as) pole.set(-cy * 1.0 - sy * 0.45, -0.3, sy * 1.0 - cy * 0.45); else pole.set(-cy * 0.7 - sy * 0.5, -1, sy * 0.7 - cy * 0.5);
      pole.addScaledVector(dir, -pole.dot(dir)).normalize();
      E.copy(S).addScaledVector(dir, upperLong * cosA).addScaledVector(pole, upperLong * Math.sqrt(1 - cosA * cosA));
      swing(upper, fore, E.sub(S).normalize(), w);
      fore.getWorldPosition(E);
      swing(fore, hand, E.subVectors(T, E).normalize(), w);
      // (his fingers go on the way his forearm does, as near as the staff's lie allows)
      fore.getWorldPosition(a); hand.getWorldPosition(b);
      bx.copy(b).sub(a).normalize(); bx.addScaledVector(D, -bx.dot(D)).normalize(); bz.crossVectors(bx, D);
      dq.setFromRotationMatrix(basis.makeBasis(bx, D, bz)).multiply(gripTurn).multiply(hand.getWorldQuaternion(part).invert());
      turnBone(hand, dq.clone(), w);
    }

    // --- carried through the air by a dash ---
    // (tip: how much of the way from upright to level he is tipped along it; in, out: how fast he is tipped and righted, a
    // second; casting: how much less he is tipped while a spell has his arms, and back: how much of what is left his back
    // is brought upright again for it; look: how far his neck and his head are each turned back up; arms: the moment of
    // his recorded jump his arms are held at, s)
    const FLY = { tip: 0.6, in: 16, out: 5, casting: 0.35, back: 0.55, look: 0.25, arms: 1.0 };
    // (his legs as they are let trail: each joint as he stood, bent so far about its hinge, radians: the left behind him
    // and all but straight, the right a little forward with its knee bent, and both feet pointed)
    const trail = [['LeftUpLeg', 0.25], ['LeftLeg', 0.35], ['LeftFoot', 0.6], ['RightUpLeg', -0.35], ['RightLeg', 0.95], ['RightFoot', 0.5]]
      .map(([n, by]) => ({ o: bones[n], q: bones[n].quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(ACROSS, by)) }));
    const tipQ = new THREE.Quaternion(), untip = new THREE.Quaternion(), tipAxis = V();
    function carried() {
      const arms = Math.min(1, got.share + got.aim + got.ward), alive = 1 - got.dead;
      for (const t of trail) t.o.quaternion.slerp(t.q, got.flyOn * alive);
      const tip = Math.hypot(got.flyX, got.flyZ) * (1 - FLY.casting * arms) * alive;
      if (tip < 0.003) return;
      tipQ.setFromAxisAngle(tipAxis.set(got.flyZ, 0, -got.flyX).normalize(), tip); untip.copy(tipQ).invert();
      turnBone(bones.Hips, tipQ, 1);
      for (const n of ['Spine', 'Spine1', 'Spine2']) turnBone(bones[n], untip, FLY.back * arms / 3);
      turnBone(bones.Neck, untip, FLY.look); turnBone(bones.Head, untip, FLY.look);
    }

    // --- his moves ---
    // Every move is held at a moment of our choosing and given a share; nothing runs by itself.
    const mixer = new THREE.AnimationMixer(figure), acts = {};
    for (const [key, m] of Object.entries(moves)) {
      const on = (clip) => { const act = mixer.clipAction(clip); act.play(); act.paused = true; act.setEffectiveWeight(0); return act; };
      acts[key] = { ...m, lo: on(m.lo), up: on(m.up) };
    }
    const giveAll = (key, lo, up, t) => { const k = acts[key]; if (!k) return; k.lo.setEffectiveWeight(lo); k.up.setEffectiveWeight(up); if (t !== undefined) k.lo.time = k.up.time = THREE.MathUtils.clamp(t, 0, k.seconds - 1e-3); };
    const round = (key, phase) => (((phase % 1) + 1) % 1) * acts[key].seconds;
    // (his standing move does not end quite as it begins, and looped his arm ticked each time round: it is played
    // forward and back again instead, at the same pace)
    const sway = (key, phase) => { const f = (((phase / 2) % 1) + 1) % 1; return (1 - Math.abs(2 * f - 1)) * acts[key].seconds; };

    // how he is: what is asked of him (set by `drive`), and what he has made of it so far
    const is = { vx: 0, vz: 0, grounded: true, levitating: false, circle: 0, kick: 0, pour: false, ward: false, struck: 0, dead: false, colour: new THREE.Color('#58d8ff'), power: 1, crouch: 0, charge: 0, reach: false, focus: null, push: 0, hurl: null, fly: null };
    const got = { f: 0, l: 0, step: 0, breath: 0, air: 0, off: 0, spell: null, last: 'quick', t: 0, share: 0, aim: 0, kicked: 0, gathered: 0, ward: 0, hurt: 9, seen: 0, dead: 0, fell: 0, flyX: 0, flyZ: 0, flyOn: 0, flyUp: 0 };
    let shown = null;
    // A release can skip a long wind-up, or interrupt the previous throw.
    // Blend from the last *sampled* pose, before grip, aim and other IK.
    const hipSample = bones.Hips.position.clone(), hipFrom = hipSample.clone();
    let blend = 1, blendTime = 0, blendDuration = 0, blendLegs = 0;
    function interruptCast(seconds) {
      if (!SANDBOX || got.share < 0.03 || is.dead) return;
      for (const j of joints) j.from.slerp(j.q, 1 - (1 - blend) * (j.upper ? 1 : blendLegs));
      hipFrom.lerp(hipSample, 1 - (1 - blend) * blendLegs);
      blendTime = 0; blendDuration = seconds; blend = 0;
    }
    // (His joints as the moves left them, before his staff was stood up, pointed or closed on. three's mixer writes a joint
    // only when the moves give it another value than last frame, and two frames of a move can be the same: then what
    // was done to the joint last frame would be done again on top, and the staff flicked over for a frame. So each frame
    // begins from the joints as the moves left them.)
    const joints = []; figure.traverse((o) => { if (o.isBone) joints.push({ o, q: o.quaternion.clone(), from: SANDBOX ? o.quaternion.clone() : null, upper: UPPER.test(o.name) }); });
    // His only idle take is braced for a duel. After a quiet spell on the
    // ground let him stand up over the planted front foot and bring his
    // rear foot in. Keep the recording underneath for breathing and sway.
    let quiet = 0, settled = 0, loose = 0;
    const atEase = SANDBOX && bones.Hips.position.clone(), resting = [];
    if (SANDBOX) {
      // Blend partway back to standing. The legs are weighted separately
      // to keep the front boot in place while his hips rise.
      for (const [name, share] of Object.entries({
        Hips: .06, Spine: .72, Spine1: .72, Spine2: .72, Neck: .36, Head: .23,
        LeftUpLeg: .42, RightUpLeg: .33, LeftLeg: .65, RightLeg: .33,
        LeftFoot: .82, RightFoot: .54, LeftShoulder: .6, RightShoulder: .6,
      })) {
        const bone = bones[name];
        if (bone) resting.push({ bone, target: bone.quaternion.clone(), share });
      }
      // Local rotations in radians. Drop the free hand and fold the staff
      // elbow, keeping the crystal near its usual launch position.
      const arm = (bone, x, y, z, share) => {
        const target = new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
        resting.push({ bone, target, share, arm: true });
      };
      arm(bones.LeftArm, .7, -.45, -.28, .88);
      arm(bones.LeftForeArm, .27, .38, .34, .88);
      arm(upper, .18, .92, .52, .93);
      arm(fore, .27, -.84, -1.61, .99);
      arm(hand, -.13, -.04, -.27, 1);
    }
    let grounding = 0;
    function settle(dt) {
      const free = is.grounded && !is.fly && !is.levitating &&
        !is.dead && !is.reach && !is.focus && !is.hurl && !is.ward && !is.pour && !is.push &&
        !got.spell && got.hurt > .42 && is.circle < .01 && is.kick < .01 && is.crouch < .01 && is.charge < .01;
      grounding = VALE && free && got.off < .01 ? ramp(Math.hypot(got.f, got.l), .03, .45) : 0;
      quiet = free && is.vx * is.vx + is.vz * is.vz < .0025 ? quiet + dt : 0;
      // Weight transfers over the first step. A spell or jump frees him sooner.
      settled = quiet > 3 ? Math.min(1, (quiet - 3) / .85) : Math.max(0, settled - dt * (free ? 6 : 7.25));
      const calm = ramp(settled, 0, 1);
      // Hands respond at once, while the feet are still following through.
      loose = quiet > 3 ? calm : Math.min(calm, Math.max(0, loose - dt * 10));
      if (!calm) { followStride(dt, free); return; }
      bones.Hips.position.lerp(atEase, .73 * calm);
      for (const j of resting) j.bone.quaternion.slerp(j.target, j.share * (j.arm ? loose : calm));
      bones.Spine1.rotateY(.36 * calm);
      // Lift the rear boot just for the middle of the step.
      const step = calm * (1 - calm);
      bones.RightUpLeg.rotateX(.27 * calm);
      bones.RightUpLeg.rotateY(-.24 * calm);
      bones.RightUpLeg.rotateZ(.4 * calm);
      bones.RightUpLeg.rotateX(.56 * step);
      bones.RightLeg.rotateX(-1.3 * step);
      bones.RightFoot.rotateX(.05 * calm + .74 * step);
      followStride(dt, free);
    }
    // Braking or reversing can sweep through the alert stance in a single
    // frame. Limit the change at the thigh in body space. Carry the lower
    // leg with it and lift the boot a little as it crosses under him.
    const feet = SANDBOX && ['Left', 'Right'].map(side => {
      const thigh = bones[side + 'UpLeg'], shin = bones[side + 'Leg'], boot = bones[side + 'Foot'];
      return { thigh, shin, boot,
        standing: VALE && boot.getWorldQuaternion(new THREE.Quaternion()),
        flat: VALE && bones[side + 'ToeBase']?.quaternion.clone(),
        toe: bones[side + 'ToeBase'], tip: bones[side + 'Toe_End'], a: thigh.quaternion.clone(), b: shin.quaternion.clone(), c: boot.quaternion.clone() };
    });
    const legFrom = SANDBOX && new THREE.Quaternion();
    let trackStride = false, braking = false;
    function followStride(dt, free) {
      // Once smoothing starts, finish it even if a cast interrupts the step.
      if ((!free && !braking) || !dt) { trackStride = braking = false; return; }
      braking = false;
      // Radians per second. Allow the faster swing of a run or jump.
      const limit = dt * (8 + 8 * Math.max(0, Math.hypot(got.f, got.l) - 1.4) + 14 * got.off);
      legFrom.copy(bones.Hips.quaternion).invert();
      for (const { thigh, shin, boot, a, b, c } of feet) {
        const amount = trackStride ? a.premultiply(legFrom).angleTo(thigh.quaternion) : 0;
        if (amount > limit) {
          braking = true;
          const weight = 1 - limit / amount;
          thigh.quaternion.slerp(a, weight);
          shin.quaternion.slerp(b, weight);
          boot.quaternion.slerp(c, weight);
        }
        // Save the uncurling leg before adding the temporary bend.
        a.multiplyQuaternions(bones.Hips.quaternion, thigh.quaternion);
        b.copy(shin.quaternion);
        c.copy(boot.quaternion);
        if (amount > limit) {
          const lift = Math.min(.45, amount - limit);
          thigh.rotateX(.5 * lift);
          shin.rotateX(-lift);
          boot.rotateX(.5 * lift);
        }
      }
      trackStride = true;
    }

    // Bellwater's level of support comes from the walker, including stairs.
    // Lift only a boot that would scrape through that plane. Its tilt, stride
    // and horizontal path come from the take, as do the pelvis and upper body.
    function clearSoles() {
      // As his momentum fades, let the swinging boot take his weight.
      // Clipping is corrected even when there is no extra swing height.
      const speed = Math.hypot(is.vx, is.vz);
      const forward = ramp(got.f / Math.max(.01, Math.hypot(got.f, got.l)), .5, .95) * ramp(speed, .28, .75);
      const blend = ramp(got.f, .2, 1.4);
      for (const { thigh, shin, boot, toe, tip } of feet) {
        if (!toe || !tip) continue;
        const low = soleY(boot, toe, tip);
        // The walk drags a toe through the forward swing. The initial
        // transition also brings the rear boot forward along the road.
        const phase = (got.step + (toe === bones.LeftToeBase ? .5 : 0)) % 1;
        const swing = stroll * ramp(got.f, .5, 1.4) * ramp(phase, .29, .42) * (1 - ramp(phase, .65, .755));
        const step = toe === bones.RightToeBase ? 4 * blend * (1 - blend) : 0;
        const depth = body.position.y - low + .038 * forward * Math.max(swing, step);
        if (depth <= 0) continue;

        fitLeg(thigh, shin, boot, depth, false);
      }
    }
    function soleY(boot, toe, tip) {
      // Project this boot's heel, sole edges and toe onto world Y. The
      // ankle's local units are cm and its world matrix includes the scale.
      const heel = boot.matrixWorld.elements, ball = toe.matrixWorld.elements;
      return Math.min(
        heel[13] - 2.75 * heel[5] - 11.86 * heel[9],
        heel[13] - .5 * heel[5] - 10 * heel[9] - 5 * Math.abs(heel[1]),
        ball[13] - 5 * Math.abs(ball[1]) - .004, tip.matrixWorld.elements[13] - .004,
      );
    }
    // Only Nadir supplies a glow while gathering. His casting stance is
    // staggered, so both knees must bend towards their own planted boots.
    const oldThigh = VALE && new THREE.Quaternion(), oldShin = VALE && new THREE.Quaternion(), oldBoot = VALE && new THREE.Quaternion();
    function braceBoots(weight, hip) {
      const base = body.position.y;
      // On a floor or bridge, stay at the walker's level. On a hillside
      // follow the ground at each toe within the reach of that leg.
      const terrain = world.ground && Math.abs(world.ground(body.position.x, body.position.z) - base) < .05;
      for (const { thigh, shin, boot, toe, tip } of feet) {
        if (!toe || !tip) continue;
        const ball = toe.matrixWorld.elements, low = soleY(boot, toe, tip);
        const ground = terrain ? world.ground(ball[12], ball[14]) : base;
        const y = base + THREE.MathUtils.clamp(ground - base, -.12, .12);
        if (weight < 1) {
          oldThigh.copy(thigh.quaternion).multiply(bend.setFromAxisAngle(ACROSS, -hip));
          oldShin.copy(shin.quaternion).multiply(bend.setFromAxisAngle(ACROSS, 2 * hip));
          oldBoot.copy(boot.quaternion).multiply(bend.setFromAxisAngle(ACROSS, -hip));
        }
        // Bend a little further while handing the boot back to the moving
        // take. Without this clearance it arcs under the road during the blend.
        fitLeg(thigh, shin, boot, y - low + .25 * (1 - weight) * is.crouch, true);
        if (weight < 1) {
          thigh.quaternion.slerp(oldThigh, 1 - weight);
          shin.quaternion.slerp(oldShin, 1 - weight);
          boot.quaternion.slerp(oldBoot, 1 - weight);
          thigh.updateMatrixWorld(true);
        }
      }
    }
    function fitLeg(thigh, shin, boot, lift, planting) {
      // Solve for a knee on the same side of the leg as the recorded one.
      // Reuse the arm solver's scratch vectors. Ease off near a straight leg
      // and round out the last few mm of contact to avoid a knee pop.
      const hip = S.setFromMatrixPosition(thigh.matrixWorld);
      const knee = E.setFromMatrixPosition(shin.matrixWorld).sub(hip);
      const ankle = T.setFromMatrixPosition(boot.matrixWorld).sub(hip);
      const upper2 = knee.lengthSq(), lower2 = ankle.distanceToSquared(knee);
      if (ankle.lengthSq() < .0001) return;
      pole.copy(knee).addScaledVector(ankle, -knee.dot(ankle) / ankle.lengthSq());
      const bend = ramp(pole.lengthSq(), .0001, .0016);
      if (!bend) return;
      ankle.y += planting ? lift : grounding * bend * lift * lift / (lift + .006);
      if (planting) {
        const reach = Math.sqrt(upper2) + Math.sqrt(lower2) - .003;
        ankle.y = Math.max(ankle.y, -Math.sqrt(Math.max(0, reach * reach - ankle.x * ankle.x - ankle.z * ankle.z)));
      }
      const d2 = ankle.lengthSq(), along = (upper2 + d2 - lower2) * .5 / d2;
      // Open the rear knee outward on a deep crouch, clear of the turf.
      if (planting && is.charge > 0 && boot === bones.RightFoot) pole.y *= 1 - 1.65 * ramp(is.crouch, .25, .95);
      pole.addScaledVector(ankle, -pole.dot(ankle) / d2).setLength(Math.sqrt(Math.max(0, upper2 - d2 * along * along)));
      knee.copy(ankle).multiplyScalar(along).add(pole);
      const lower = ankle.sub(knee).normalize();
      boot.getWorldQuaternion(dq);
      aimBone(thigh, shin, knee.normalize(), 1);
      aimBone(shin, boot, lower, 1);
      boot.quaternion.copy(shin.getWorldQuaternion(gp).invert()).multiply(dq);
      boot.updateMatrixWorld(true);
    }

    function move(dt) {
      // which way he goes, as he faces: forward and to his left (m/s), eased so that a change of mind is a change of step
      const sy = Math.sin(body.rotation.y), cy = Math.cos(body.rotation.y), k = dt > 0 ? 1 - Math.exp(-dt * 12) : 1;
      got.f += (is.vx * sy + is.vz * cy - got.f) * k; got.l += (is.vx * cy - is.vz * sy - got.l) * k;
      const speed = Math.hypot(got.f, got.l), going = ramp(speed, 0.2, 1.4), runs = ramp(speed, 1.7, 3.3), sum = Math.abs(got.f) + Math.abs(got.l) || 1;
      const way = { forward: Math.max(got.f, 0) / sum, back: Math.max(-got.f, 0) / sum, left: Math.max(got.l, 0) / sum, right: Math.max(-got.l, 0) / sum };
      if (SANDBOX) {
        // The settled stance has the left foot planted forward. Pick up
        // the forward take on that foot, regardless of the previous stride.
        const pace = Math.hypot(is.vx, is.vz);
        if (settled === 1 && is.grounded && pace >= .05 && way.forward > .9) got.step = .35;
        const walking = going * (1 - runs) * (1 - ramp(pace, 2, 3.8));
        stroll += (walking - stroll) * (dt > 0 ? 1 - Math.exp(-dt * 11) : 1);
      }
      // The sprint recording carries the staff behind his hip. Ease into that
      // grip across the acceleration, before the last few tenths of a sprint.
      const sprints = SANDBOX ? ramp(speed, 4.25, 6.55) : ramp(speed, 4.9, 6.0);
      const share = { idle: 1 - going, sprint: going * runs * way.forward * sprints };
      for (const w of WAYS) { share[`walk ${w}`] = going * (1 - runs) * way[w]; share[`run ${w}`] = going * runs * way[w] * (w === 'forward' ? 1 - sprints : 1); }
      // (one round of his step covers so much ground: he is stepped on by how far he has gone)
      let stride = 0, moving = 0;
      for (const [key, s] of Object.entries(share)) if (key !== 'idle' && acts[key]) { stride += s * acts[key].stride; moving += s; }
      got.step += dt * speed / Math.max(moving > 0.01 ? stride / moving : 2.6, 0.5);
      got.breath += dt / acts.idle.seconds;

      // off the ground
      if (is.grounded) got.off = Math.max(0, got.off - dt * 7); else { got.off = Math.min(1, got.off + dt * 10); got.air += dt; }
      if (is.grounded && got.off === 0) got.air = 0;
      // carried by a dash through the air (`fly`: the way it takes him, and how hard, 0 to 1): how far he is tipped that
      // way, and how far his legs are let trail
      {
        const f = is.fly, h = f ? Math.hypot(f[0], f[2]) : 0, on = f && !is.grounded && !is.dead ? Math.min(1, Math.hypot(h, f[1])) * (f[3] ?? 1) : 0;
        const tip = on > 0.01 ? Math.atan2(h, Math.abs(f[1])) * FLY.tip * on : 0, k2 = dt > 0 ? 1 - Math.exp(-dt * (on > got.flyOn ? FLY.in : FLY.out)) : 1;
        got.flyX += ((h > 1e-4 ? (f[0] / h) * tip : 0) - got.flyX) * k2; got.flyZ += ((h > 1e-4 ? (f[2] / h) * tip : 0) - got.flyZ) * k2; got.flyOn += (on - got.flyOn) * k2;
        // (and how much of it is straight up or down: for so much of it his arms are as he stands)
        got.flyUp += ((on > 0.01 ? (on * Math.abs(f[1])) / Math.hypot(h, f[1]) : 0) - got.flyUp) * k2;
      }

      // the spell: thrown at once, gathered and let go, or poured
      blendLegs = (1 - going) * (1 - got.off);
      const thrown = is.kick > got.kicked + 0.25 && !is.pour;
      got.kicked = is.kick;
      if (thrown) {
        // A light charge still has both hands out in front. Going straight
        // to the top of the two-handed wind-up snapped them back over a metre.
        const big = got.gathered > 0.35 && (!SANDBOX || (got.spell === 'gather' && got.t >= 0.72));
        if (!big || got.t < BIG.high - 0.1) interruptCast(big ? 0.12 : 0.15);
        got.spell = big ? 'let go' : 'quick';
        got.t = big ? Math.max(got.t, BIG.high - 0.1) : QUICK.from;
      }
      else if (is.circle > 0.04 && !is.pour && got.spell === null) {
        interruptCast(0.14);
        got.spell = 'gather'; got.t = BIG.low;
        if (SANDBOX) got.gathered = 0;
      }
      else if (got.spell === 'gather' && is.circle <= 0.04) got.spell = null;
      got.gathered = got.spell === 'gather' ? Math.max(got.gathered, is.circle) : Math.max(0, got.gathered - dt * 2);
      let key = null, want = 0;
      if (got.spell === 'quick') { key = 'quick'; got.t += dt * QUICK.rate; want = got.t < QUICK.to - 0.25 ? 1 : 0; if (got.t >= QUICK.to) got.spell = null; }
      else if (got.spell === 'gather') {
        key = 'big';
        // Keep a sustained charge alive with a little tension and release in
        // the actual take. Spell strength and timing come from the game.
        const breath = SANDBOX ? 0.012 * Math.sin(got.breath * 4.6) : 0;
        const to = THREE.MathUtils.lerp(BIG.low, BIG.high, ramp(is.circle, 0, 1)) + breath;
        got.t += (to - got.t) * (SANDBOX ? 1 - Math.exp(-dt * 10) : Math.min(1, dt * 10));
        want = 1;
      }
      else if (got.spell === 'let go') { key = 'big'; got.t += dt * BIG.rate; want = got.t < BIG.to - 0.3 ? 1 : 0; if (got.t >= BIG.to) got.spell = null; }
      if (key) got.last = key;
      got.share += (want - got.share) * (dt > 0 ? 1 - Math.exp(-dt * (want ? 22 : 9)) : 1);
      // (a spell poured: his arms are stilled as they are when he stands, and the staff is tipped forward)
      got.aim += ((is.pour ? 1 : 0) - got.aim) * (dt > 0 ? 1 - Math.exp(-dt * 10) : 1);
      // (a spell takes his arms; it takes his legs too only when he is standing still for it)
      got.ward += ((is.ward ? 1 : 0) - got.ward) * (dt > 0 ? 1 - Math.exp(-dt * 18) : 1);
      // Leave some of his stance under a snap cast: the recorded follow-through
      // on its own spins his torso ninety degrees away from the target.
      const casting = got.share * (SANDBOX && got.last === 'quick' ? 0.71 : 1);
      // Let the free arm and chest keep the runner's cadence under the pointing
      // arm. Blending standing shoulders over running hips turned his head away.
      const still = got.aim * (1 - casting) * (SANDBOX ? 1 - going : 1);
      const wards = got.ward * (1 - casting) * (1 - got.aim);
      const arms = casting + still + wards, legs = casting * (1 - going) * (1 - got.off);
      // (a blow taken goes through all of him for a moment; and when he falls, nothing else is left of what he was doing)
      if (is.struck !== got.seen) { got.seen = is.struck; got.hurt = 0; }
      got.hurt += dt;
      // (and he whitens for the moment of it: a blow is seen to land on him, wherever he is in the view)
      mine.own.uStruck.value = got.hurt < 0.15 && !is.dead ? 0.6 * (1 - got.hurt / 0.15) ** 1.4 : 0;
      got.dead += ((is.dead ? 1 : 0) - got.dead) * (dt > 0 ? 1 - Math.exp(-dt * 14) : 1);
      got.fell = is.dead ? got.fell + dt : 0;
      const blow = got.hurt < 0.42 ? Math.sin(Math.PI * got.hurt / 0.42) * 0.75 * (1 - got.dead) : 0, rest = (1 - blow) * (1 - got.dead);
      const give = (key, lo, up, t) => giveAll(key, lo * rest, up * rest, t);

      for (const [k2, s] of Object.entries(share)) give(k2, s * (1 - got.off) * (1 - legs), s * (1 - got.off) * (1 - arms) + (k2 === 'idle' ? still + got.off * (1 - arms) * got.flyUp : 0), k2 === 'idle' ? sway(k2, got.breath) : round(k2, got.step));
      // Skip the running lead-in, then untuck the trailing foot as he comes
      // down. The recording itself stops mid-jump, with both feet up.
      const jump = SANDBOX ? 0.67 + 0.35 * ramp(got.air, 0, 0.4) - 0.075 * ramp(got.air, 0.4, 0.92) : 0.22 + got.air * 0.9;
      give('jump', got.off * (1 - legs), got.off * (1 - arms) * (1 - got.flyUp), THREE.MathUtils.lerp(jump, FLY.arms, got.flyOn));
      for (const k2 of ['quick', 'big']) give(k2, k2 === got.last ? legs : 0, k2 === got.last ? casting : 0, k2 === got.last ? got.t : undefined);
      give('block', 0, wards, 0.6 + 0.4 * Math.sin(got.breath * 3));
      giveAll('react', blow, blow, 0.05 + got.hurt * 1.3);
      giveAll('death', got.dead, got.dead, got.fell);
    }

    // The Gaze: both arms stretched out before him, a little apart and a little raised, for as long as it is held.
    // Whatever move he is in, each arm and forearm is turned to lie along the way it should point (`w`: how far, 0 to 1).
    const gq = new THREE.Quaternion(), gp = new THREE.Quaternion(), gt = new THREE.Quaternion(), ga = V(), gb = V(), gd = V();
    let reachK = 0, focusK = 0, stroll = 0; const lastFocus = V();
    // The staff held as a spear to be thrown (Smite): his hand up beside and behind his head, the staff along the way
    // it is to go; and thrown, his hand comes through and forward and down. (How far he holds it so; how far through the throw.)
    let hurlK = 0, thrustK = 0; const hurlAs = { forward: 0, right: 0, up: 0, dir: V(), arm: true }, hurlDir = V(0, 0, 1);
    // His eyes on one place: his neck and head are turned to face it (as far as a neck goes), whatever else he does.
    const gf = V(), gh = V(), gi = new THREE.Quaternion();
    function fixOn(at, w) {
      const head = bones.Head, neck = bones.Neck;
      if (!head) return;
      head.getWorldPosition(ga); gd.copy(at).sub(ga);
      let turn = Math.atan2(gd.x, gd.z) - body.rotation.y; turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      turn = Math.max(-1.15, Math.min(1.15, turn));
      const tip = Math.max(-0.9, Math.min(0.7, Math.atan2(gd.y, Math.hypot(gd.x, gd.z)))), yaw = body.rotation.y;
      gf.set(Math.sin(yaw), 0, Math.cos(yaw));
      gh.set(Math.sin(yaw + turn) * Math.cos(tip), Math.sin(tip), Math.cos(yaw + turn) * Math.cos(tip));
      // (the neck takes a third of it, the head the rest)
      for (const [bone, share] of [[neck, 0.35], [head, 1]]) {
        if (!bone) continue;
        gt.setFromUnitVectors(gf, gh); if (share < 1) gt.slerp(gi.identity(), 1 - share);
        bone.getWorldQuaternion(gq); bone.parent.getWorldQuaternion(gp);
        bone.quaternion.slerp(gp.invert().multiply(gt.clone().multiply(gq)), w);
        bone.updateMatrixWorld(true);
        // (what is left for the head: from where the neck has brought his face to)
        gf.applyQuaternion(gt.slerp(gi.identity(), 1 - w));
      }
    }
    function aimBone(bone, child, dir, w) {
      bone.getWorldPosition(ga); child.getWorldPosition(gb); gb.sub(ga).normalize();
      bone.getWorldQuaternion(gq); bone.parent.getWorldQuaternion(gp);
      gt.setFromUnitVectors(gb, dir).multiply(gq);
      bone.quaternion.slerp(gp.invert().multiply(gt), w);
      bone.updateMatrixWorld(true);
    }
    // A spell can suspend him long after the take-off frames of his jump.
    // Let the boots drift below the hips. The spear's draw and release pull
    // the lead knee up briefly, without rotating the torso or changing aim.
    let liftTime = 0, dropTime = 0;
    function hangLimb(bone, child, forward, outward, sy, cy, weight) {
      if (!bone || !child) return;
      gd.set(sy * forward + cy * outward, -1, cy * forward - sy * outward).normalize();
      aimBone(bone, child, gd, weight);
    }
    function suspendLegs(dt) {
      if (!got.off || is.dead || is.fly) { liftTime = dropTime = 0; return; }
      if (is.levitating && !is.grounded) { liftTime += dt; dropTime = 0; }
      else if (liftTime > 0) dropTime += dt;
      const w = ramp(liftTime, 0.025, 0.4) * got.off;
      if (w <= 0.003) return;
      const sy = Math.sin(body.rotation.y), cy = Math.cos(body.rotation.y);
      const drift = Math.sin(got.air * 2.2), swing = Math.cos(got.air * 1.78);
      const settle = ramp(dropTime, 0, 0.6);
      const brace = hurlK * Math.sin(Math.PI * ramp(thrustK, 0, 0.82));
      hangLimb(bones.LeftUpLeg, bones.LeftLeg, 0.44 + 0.1 * drift + 0.26 * brace - 0.04 * settle, 0.15, sy, cy, w);
      hangLimb(bones.LeftLeg, bones.LeftFoot, -0.14 + 0.08 * swing, -0.035, sy, cy, w);
      hangLimb(bones.LeftFoot, bones.LeftToeBase, 0.44 + 0.56 * settle, 0.025, sy, cy, w);
      hangLimb(bones.RightUpLeg, bones.RightLeg, -0.1 + 0.07 * swing - 0.08 * brace, -0.11, sy, cy, w);
      hangLimb(bones.RightLeg, bones.RightFoot, -0.48 - 0.05 * drift - 0.12 * brace - 0.06 * settle, 0.015, sy, cy, w);
      hangLimb(bones.RightFoot, bones.RightToeBase, 0.32 + 0.72 * settle, -0.055, sy, cy, w);
    }
    function reachOut(w) {
      const sy = Math.sin(body.rotation.y), cy = Math.cos(body.rotation.y);
      for (const [side, s] of [['Left', 1], ['Right', -1]]) {
        const arm = bones[`${side}Arm`], fore = bones[`${side}ForeArm`], hand = bones[`${side}Hand`];
        if (!arm || !fore || !hand) continue;
        // (forward, out to its own side, and up a little)
        // (the arm thrown wide, out to its own side and a little forward and up; the forearm brought round toward
        // what he is working on, so that his open hands are spread before him, far apart)
        // (and on each pulse both are driven down, and come back)
        const dip = 0.55 * Math.min(1, is.push ?? 0);
        gd.set(sy * 0.42 + cy * 0.88 * s, 0.14 - dip, cy * 0.42 - sy * 0.88 * s).normalize();
        aimBone(arm, fore, gd, w);
        gd.set(sy * 0.8 + cy * 0.56 * s, 0.24 - dip * 1.3, cy * 0.8 - sy * 0.56 * s).normalize();
        aimBone(fore, hand, gd, w);
      }
    }

    const wizard = {
      body, figure, bones, held, mixer, carry, acts, got, is,
      // The legacy crouch scales the leg quaternions. Restore unit rotations
      // before Rift aims the legs, or the resulting stance varies with yaw.
      prepareRift() {
        if (!VALE || !is.grounded || !is.crouch) return;
        for (const { thigh, shin, boot } of feet) {
          thigh.quaternion.normalize();
          shin.quaternion.normalize();
          boot.quaternion.normalize();
        }
      },
      // Rift aims the thighs and shins into a wide stance after the normal
      // update. Turn the boots out a little, then settle the soles without
      // moving the hands that drive the light and the staff.
      braceRift(amount) {
        if (!VALE || !is.grounded || amount < .001) return;
        for (const { boot, shin, toe, standing, flat } of feet) {
          if (!toe || !flat) continue;
          const yaw = body.rotation.y + (boot === bones.LeftFoot ? .3 : -.3);
          dq.setFromAxisAngle(gd.set(0, 1, 0), yaw).multiply(standing);
          boot.quaternion.slerp(shin.getWorldQuaternion(gp).invert().multiply(dq), amount);
          toe.quaternion.slerp(flat, amount);
          boot.updateMatrixWorld(true);
        }
        // Take the weight early on the way in and keep it until release.
        braceBoots(ramp(amount, 0, .2), 0);
      },
      /** Puts him at (x, z) on the ground, facing along (sin yaw, cos yaw). */
      place(x, z, yaw) { body.position.set(x, world.ground(x, z), z); body.rotation.y = yaw; },
      /** How white a blow has turned him, this moment (0 to 0.6). */
      get flash() { return mine.own.uStruck.value; },
      /** How whoever he stands for is, this frame: where (x, y, z) and facing (yaw), how fast over the ground (vx, vz),
       *  whether on it, and the spell: how far gathered (circle, 0 to 1), the kick of one thrown, whether one is poured,
       *  and its colour and strength in the staff. */
      drive(to) {
        if (to.x !== undefined) body.position.set(to.x, to.y ?? world.ground(to.x, to.z), to.z);
        if (to.yaw !== undefined) body.rotation.y = to.yaw;
        // (how far he is tipped, forward and to his left, as by a gust that carries him)
        if (to.lean) { body.rotation.order = 'YXZ'; body.rotation.x = to.lean[0]; body.rotation.z = -to.lean[1]; }
        for (const k of ['vx', 'vz', 'grounded', 'levitating', 'circle', 'kick', 'pour', 'power', 'ward', 'struck', 'dead', 'crouch', 'charge', 'reach', 'focus', 'push', 'hurl', 'fly']) if (to[k] !== undefined) is[k] = to[k];
        if (to.colour) is.colour.set(to.colour);
      },
      /** For looking at one recorded move by itself, at a moment (seconds) into it; with no name, he is driven again. */
      show(name, t = 0) {
        if (shown) { shown.stop(); shown = null; }
        const clip = name && recorded[name];
        if (!clip) return;
        for (const k of Object.keys(acts)) giveAll(k, 0, 0);
        shown = mixer.clipAction(clip); shown.play(); shown.paused = true; shown.setEffectiveWeight(1); shown.time = Math.min(t, clip.duration - 1e-3);
      },
      names: Object.keys(recorded).sort(), seconds: (name) => recorded[name]?.duration ?? 0,
      update(dt, eye) {
        if (!shown) move(dt);
        for (const j of joints) j.o.quaternion.copy(j.q);
        bones.Hips.position.copy(hipSample);
        mixer.update(0);
        hipSample.copy(bones.Hips.position);
        for (const j of joints) j.q.copy(j.o.quaternion);
        if (blend < 1) {
          blendTime += dt;
          blend = shown || is.dead ? 1 : ramp(blendTime, 0, blendDuration);
          for (const j of joints) j.o.quaternion.slerp(j.from, (1 - blend) * (j.upper ? 1 : blendLegs));
          bones.Hips.position.lerp(hipFrom, (1 - blend) * blendLegs);
        }
        if (SANDBOX && !shown) settle(dt);
        if (!shown && (got.flyOn > 0.003 || Math.abs(got.flyX) + Math.abs(got.flyZ) > 0.003)) carried();
        // (sunk to spring, as far as is asked (`crouch`): his knees bent and his feet kept flat, his hips let down by as
        // much, and his back bowed over them. And a spell's light on him (`charge`).)
        const hip = is.crouch > 0.003 ? HIP * is.crouch : 0;
        const planted = VALE && !shown && is.charge > 0 && is.grounded && !is.dead && !is.fly && !is.levitating
          ? ramp(is.circle, .35, .7) * (1 - ramp(Math.hypot(got.f, got.l), .01, .68)) : 0;
        if (hip) {
          if (!planted) for (const side of ['Left', 'Right']) { bones[`${side}UpLeg`].quaternion.multiply(bend.setFromAxisAngle(ACROSS, -hip)); bones[`${side}Leg`].quaternion.multiply(bend.setFromAxisAngle(ACROSS, 2 * hip)); bones[`${side}Foot`].quaternion.multiply(bend.setFromAxisAngle(ACROSS, -hip)); }
          bones.Spine.quaternion.multiply(bend.setFromAxisAngle(ACROSS, 0.45 * hip));
        }
        figure.position.y = figureY - legLong * (1 - Math.cos(hip));
        mine.own.uCharge.value = is.charge;
        body.updateMatrixWorld(true);
        if (planted) braceBoots(planted, hip);
        if (grounding && !shown) clearSoles();
        reachK += ((is.reach ? 1 : 0) - reachK) * (dt > 0 ? 1 - Math.exp(-dt * (is.reach ? 12 : 9)) : 1);
        if (reachK > 0.003) reachOut(reachK * reachK * (3 - 2 * reachK));
        focusK += ((is.focus ? 1 : 0) - focusK) * (dt > 0 ? 1 - Math.exp(-dt * 10) : 1);
        if (is.focus) lastFocus.copy(is.focus);
        if (focusK > 0.003) fixOn(lastFocus, focusK * focusK * (3 - 2 * focusK));
        if (SANDBOX && !shown) {
          // This walk was recorded with his throwing arm cocked behind him.
          // Lower the elbow and carry the crook alongside his leading steps.
          const relax = .72 * stroll *
            (1 - got.share) * (1 - got.aim) * (1 - got.ward) * (1 - got.off) *
            (1 - reachK) * (1 - hurlK) * (1 - got.dead);
          if (relax > .003) {
            const sy = Math.sin(body.rotation.y), cy = Math.cos(body.rotation.y);
            const sway = .22 + .18 * Math.cos(got.step * Math.PI * 2);
            swing(upper, fore, dir.set(-cy * .6 - sy * sway, -.9, sy * .6 - cy * sway).normalize(), relax);
            swing(fore, hand, dir.set(-cy * .45 + sy, .21, sy * .45 + cy).normalize(), relax);
          }
        }
        if (got.aim > 0.003) pointStaff(ramp(got.aim, 0, 1));
        hurlK += ((is.hurl ? 1 : 0) - hurlK) * (dt > 0 ? 1 - Math.exp(-dt * (is.hurl ? 13 : 7)) : 1);
        if (is.hurl) { hurlDir.lerp(is.hurl.dir, dt > 0 ? 1 - Math.exp(-dt * 22) : 1).normalize(); thrustK = is.hurl.thrust; }
        if (hurlK > 0.003) {
          // A javelin's throw, in four parts (how far through, 0 to 1): held; drawn back, the chest turned open; brought
          // through and over the top, where it leaves the hand (the half); and on after it, down and across.
          // (where his hand is from his shoulder, in arm's lengths: forward, to his right, up; and how far his chest is
          // turned, right shoulder back. Held: beside his head, his elbow bent out at his shoulder's height. Drawn back:
          // behind him, his arm long. Let go: high before him. Then down and across his body.)
          // (Held, he is as a javelin thrower is at the top of his throw: his throwing arm long and straight behind him at
          // his shoulder's height, his chest turned side on, his other arm out before him at what he throws at, his legs
          // split, the one under that arm forward.)
          // (Held now over his head, not long behind him: his hand up beside his head and a little above it, his elbow bent
          // under it, the spear lying along past his head; drawn back from there no further than behind his ear.)
          const KEYS = [[-0.1, 0.3, 0.6, 0.45], [-0.42, 0.28, 0.58, 0.85], [0.5, 0.18, 0.72, -0.15], [0.62, -0.42, -0.4, -0.6], [0.45, -0.3, -0.5, -0.4]];
          const f = Math.min(3.999, Math.max(0, thrustK) * 4), i = Math.floor(f), e = f - i, ease = i === 1 ? e * e : e * e * (3 - 2 * e), key = (n) => KEYS[i][n] + (KEYS[i + 1][n] - KEYS[i][n]) * ease;
          hurlAs.forward = key(0); hurlAs.right = SANDBOX && thrustK > .5 ? .18 : key(1); hurlAs.up = key(2);
          const w = hurlK * hurlK * (3 - 2 * hurlK), turned = -key(3) * w;
          for (const name of ['Spine', 'Spine1', 'Spine2']) if (bones[name]) turnBone(bones[name], dq.setFromAxisAngle(pole.set(0, 1, 0), turned / 3).clone(), 1);
          // (his chest is turned away; his eyes are not: his head stays on what he throws at)
          if (bones.Neck) turnBone(bones.Neck, dq.setFromAxisAngle(pole.set(0, 1, 0), -turned * 0.8).clone(), 1);
          hurlAs.dir.copy(hurlDir); if (thrustK > 0.5) { hurlAs.dir.y -= 0.9 * (thrustK - 0.5); hurlAs.dir.normalize(); }
          pointStaff(hurlK * hurlK * (3 - 2 * hurlK), hurlAs);
          // (his other arm: out at what he throws at, a little under level; and drawn in as the throw comes through)
          const fy = Math.sin(body.rotation.y), fz = Math.cos(body.rotation.y), lead = w * (1 - ramp(thrustK, 0.45, 0.75));
          if (lead > 0.003 && bones.LeftArm && bones.LeftForeArm && bones.LeftHand) {
            gd.set(hurlDir.x + fz * 0.25, hurlDir.y * 0.4 - 0.08, hurlDir.z - fy * 0.25).normalize(); aimBone(bones.LeftArm, bones.LeftForeArm, gd, lead);
            gd.set(hurlDir.x + fz * 0.05, hurlDir.y * 0.4 - 0.02, hurlDir.z - fy * 0.05).normalize(); aimBone(bones.LeftForeArm, bones.LeftHand, gd, lead);
          }
          // (and his legs, in the air: split as in a stride, the left long before him, the right bent behind)
          const stride = SANDBOX || is.grounded ? 0 : w * (1 - 0.5 * ramp(thrustK, 0.5, 1));
          if (stride > 0.003) for (const [bone, child, f, u] of [['LeftUpLeg', 'LeftLeg', 0.72, -0.7], ['LeftLeg', 'LeftFoot', 0.5, -0.87], ['RightUpLeg', 'RightLeg', -0.5, -0.87], ['RightLeg', 'RightFoot', -0.9, -0.42]]) {
            if (!bones[bone] || !bones[child]) continue;
            gd.set(fy * f, u, fz * f).normalize(); aimBone(bones[bone], bones[child], gd, stride);
          }
        }
        if (SANDBOX && !shown) suspendLegs(dt);
        carryStaff(dt);
        held.cast(is.colour, is.power + 0.8 * is.circle, dt);
        held.update(dt, eye, world.sunAt?.(body.position) ?? 1);
      },
    };
    return wizard;
  }
  /**
   * The same figure many times his size, and not painted: written, in light. Only his edges are bright, as a thing
   * drawn in line is; runes are written over him in rows that climb, and rings of light go up him. He is written from
   * the ground up (`rise`: how far up him the writing has got, m), and goes the same way (`gone`). He stands in the
   * move of a great spell gathered and let go, at a moment of our choosing (`t`, seconds into it).
   */
  function giant(scale = 14) {
    const figure = cloneFigure(gltf.scene), body = new THREE.Group(), bones = {};
    body.add(figure); body.scale.setScalar(scale); body.visible = false;
    scene.add(body);
    const own = { uGiant: { value: new THREE.Vector4(0, 0, 0, 0) }, uGiantGo: { value: new THREE.Vector4(-1e3, 0, 0, 0) } };
    const light = new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false });
    light.onBeforeCompile = (s) => {
      air.share(s);
      Object.assign(s.uniforms, own);
      s.vertexShader = 'varying vec3 vWorld; varying vec3 vNw;\n' + s.vertexShader
        .replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\n  vNw = normalize((vec4(transformedNormal, 0.0) * viewMatrix).xyz);')
        .replace('#include <project_vertex>', '#include <project_vertex>\n  vWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      s.fragmentShader = AIR + GROUND + 'uniform vec4 uGiant; uniform vec4 uGiantGo; varying vec3 vWorld; varying vec3 vNw;\n' + s.fragmentShader
        .replace('#include <opaque_fragment>', /* glsl */ `
  vec3 gN = normalize(vNw), gV = normalize(cameraPosition - vWorld);
  float gUp = vWorld.y - uGiant.y;
  if (gUp > uGiant.z || gUp < uGiantGo.x) discard;
  // He is drawn, not lit: a line of gold round every edge of him, darkest ink at the very edge so that the gold is
  // read against a bright sky as well as a dark wood; a wash of gold within, thin enough to see the meadow through.
  float gF = 1.0 - abs(dot(gN, gV)), gRim = smoothstep(0.42, 0.72, gF), gInk = smoothstep(0.8, 0.93, gF);
  // (runes: on whichever upright side of him this faces, in rows that climb)
  vec3 gp = vWorld / 1.25; vec2 gq = abs(gN.x) > abs(gN.z) ? vec2(gp.z, gp.y) : vec2(gp.x, gp.y); gq.y -= uNow * 0.45;
  vec2 gc = floor(gq), gf = fract(gq); float gid = floor(aHash(gc) * 31.99);
  float gRune = texture2D(tRunes, (vec2(mod(gid, 8.0), 3.0 - floor(gid / 8.0)) + gf) / vec2(8.0, 4.0)).r * step(0.3, aHash(gc + 7.0)) * step(abs(gN.y), 0.8) * step(mod(gc.y, 2.0), 0.5);
  float gRing = pow(0.5 + 0.5 * sin(gUp * 0.9 - uNow * 2.6), 30.0);
  // (and he is hatched, as a figure in an old print is: fine level lines up the whole of him)
  float gHatch = (1.0 - smoothstep(0.02, 0.06, abs(fract(gUp / 0.62) - 0.5))) * 0.4;
  // (the line it is being written at, and the line it is going out at)
  float gEdge = exp(-(uGiant.z - gUp) * 0.9) + exp(-(gUp - uGiantGo.x) * 0.9) * step(-900.0, uGiantGo.x);
  vec3 gGold = vec3(0.95, 0.5, 0.08), gPale = vec3(1.0, 0.84, 0.46), gDark = vec3(0.1, 0.05, 0.13);
  float gHot = 1.0 + uGiantGo.y * 1.2;
  // (the wash within him is deeper toward his feet, as a thing seen through more of itself)
  vec3 gC = mix(gGold * (0.8 + 0.25 * smoothstep(0.0, 22.0, gUp)), gPale * 1.12, max(gRim, gHatch)) * gHot;
  gC = mix(gC, vec3(1.0, 0.93, 0.68) * 1.35, gRune);
  gC = mix(gC, gDark, gInk * 0.9);
  gC = mix(gC, vec3(1.0, 0.95, 0.75) * 1.7, clamp(gEdge + gRing * 0.5, 0.0, 1.0));
  float gA = clamp(0.42 + 0.1 * uGiantGo.y + gRim * 0.7 + gRune * 0.7 + gHatch * 0.4 + gRing * 0.3 + gEdge, 0.0, 1.0) * clamp(uGiant.w, 0.0, 1.0);
  gl_FragColor = vec4(air(gC, vWorld) , gA);`);
    };
    light.customProgramCacheKey = () => 'giant';
    // (what of him is nearest the eye is all of him that is drawn: he is laid into the depth of the picture first,
    // and nothing else is, so that an arm before his chest is a line on it and not a glow through it)
    const veil = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true });
    veil.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, own);
      s.vertexShader = 'varying vec3 vWorld;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      s.fragmentShader = 'uniform vec4 uGiant; uniform vec4 uGiantGo; varying vec3 vWorld;\n' + s.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  { float gUp = vWorld.y - uGiant.y; if (gUp > uGiant.z || gUp < uGiantGo.x) discard; }');
    };
    veil.customProgramCacheKey = () => 'giant-veil';
    const skins = [];
    figure.traverse((o) => {
      if (o.isBone) bones[o.name.replace(/^mixamorig:?/, '')] = o;
      if (o.isMesh) { o.material = light; o.castShadow = o.receiveShadow = false; o.frustumCulled = false; o.renderOrder = 31; if (o.isSkinnedMesh) skins.push(o); }
    });
    for (const o of skins) {
      const pre = new THREE.SkinnedMesh(o.geometry, veil);
      pre.position.copy(o.position); pre.quaternion.copy(o.quaternion); pre.scale.copy(o.scale);
      o.parent.add(pre); pre.bind(o.skeleton, o.bindMatrix);
      pre.frustumCulled = false; pre.renderOrder = 30;
    }
    // (he stands as a man stands, upright: only his arms and his back are the spell's)
    const mixer = new THREE.AnimationMixer(figure), act = mixer.clipAction(moves.big.up), legs = mixer.clipAction(moves.idle.lo), l = V(), r = V();
    act.play(); act.paused = true; act.setEffectiveWeight(1); legs.play(); legs.paused = true; legs.setEffectiveWeight(1); legs.time = 0.4;
    return {
      body, bones, scale, seconds: recorded[MOVES.big].duration, moment: BIG,
      /** Stood at a place, facing a way, at a moment of his move; written up to `rise` m, gone below `gone` m, so bright, and struck so hard. */
      set({ x, y, z, yaw, t, rise, gone = -1e3, power = 1, struck = 0 }) {
        body.position.set(x, y, z); body.rotation.y = yaw;
        act.time = THREE.MathUtils.clamp(t, 0, recorded[MOVES.big].duration - 1e-3);
        mixer.update(0);
        body.updateMatrixWorld(true);
        own.uGiant.value.set(0, y, rise, power); own.uGiantGo.value.set(gone, struck, 0, 0);
      },
      /** Where his two hands are, and half way between them. */
      hands(mid, left = l, right = r) { bones.LeftHand.getWorldPosition(left); bones.RightHand.getWorldPosition(right); return mid.copy(left).add(right).multiplyScalar(0.5); },
      head(out) { return bones.Head.getWorldPosition(out); },
    };
  }

  /**
   * His arm alone, for someone who sees through his eyes and holds their own hand up to a camera (hands.js): the rest
   * of him is not drawn. He stands with his back to the eye and that arm's shoulder below and beside it; the arm is
   * bent to bring its wrist where their wrist is, the hand is turned as theirs is turned, and each bone of each
   * finger is pointed the way theirs points. `set(camera, joints, right)` takes the 21 joints of their hand as they
   * are before the eye (the eye's own frame, metres) and says whether it could; `hide()` puts it away.
   */
  function arm() {
    const figure = cloneFigure(gltf.scene), body = new THREE.Group(), bones = {};
    body.add(figure); body.visible = false; body.matrixAutoUpdate = false; scene.add(body);
    // (his paint, kept to the one arm: every point of his skin knows how much of it is an arm's, the right as so much
    // and the left as so much less than nothing, and what is not the arm that is wanted is not drawn)
    const side = { value: 1 }, paint = painted(air, map), base = paint.onBeforeCompile;
    paint.onBeforeCompile = (s) => {
      base(s); s.uniforms.uArmSide = side;
      s.vertexShader = 'attribute float aArm; uniform float uArmSide; varying float vArm;\n' + s.vertexShader.replace('void main() {', 'void main() {\n  vArm = aArm * uArmSide;');
      s.fragmentShader = 'varying float vArm;\n' + s.fragmentShader.replace('void main() {', 'void main() {\n  if (vArm < 0.45) discard;');
    };
    paint.customProgramCacheKey = () => 'figure-arm';
    figure.traverse((o) => {
      if (o.isBone) bones[o.name.replace(/^mixamorig:?/, '')] = o;
      if (!o.isMesh) return;
      o.material = paint; o.castShadow = o.receiveShadow = false; o.frustumCulled = false;
      if (o.isSkinnedMesh && !o.geometry.attributes.aArm) {
        const idx = o.geometry.attributes.skinIndex, wt = o.geometry.attributes.skinWeight, names = o.skeleton.bones.map((b) => b.name), a = new Float32Array(idx.count);
        for (let i = 0; i < idx.count; i++) { let r = 0, l = 0; for (let k = 0; k < 4; k++) { const n = names[idx.getComponent(i, k)] ?? '', w = wt.getComponent(i, k); if (/Right(Arm|ForeArm|Hand)/.test(n)) r += w; else if (/Left(Arm|ForeArm|Hand)/.test(n)) l += w; } a[i] = r - l; }
        o.geometry.setAttribute('aArm', new THREE.BufferAttribute(a, 1));
      }
    });
    const rest = Object.values(bones).map((o) => ({ o, q: o.quaternion.clone() }));
    // (as he stands when nothing has been done to him: where each shoulder is, and how long the two bones of an arm are)
    body.matrix.identity(); body.updateMatrixWorld(true);
    const at0 = {}, long = {};
    for (const sd of ['Right', 'Left']) {
      if (!bones[sd + 'Arm'] || !bones[sd + 'ForeArm'] || !bones[sd + 'Hand']) continue;
      at0[sd] = bones[sd + 'Arm'].getWorldPosition(V());
      const e = bones[sd + 'ForeArm'].getWorldPosition(V()), h = bones[sd + 'Hand'].getWorldPosition(V());
      long[sd] = [at0[sd].distanceTo(e), e.distanceTo(h)];
    }
    const A = V(), B = V(), E = V(), T = V(), S = V(), cur = V(), dir = V(), pole = V(), tip = V(), X = V(), Y = V(), Z = V();
    const dq = new THREE.Quaternion(), wq = new THREE.Quaternion(), pq = new THREE.Quaternion(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), mB = new THREE.Matrix4(), mT = new THREE.Matrix4(), mR = new THREE.Matrix4().makeRotationY(Math.PI);
    const w = Array.from({ length: 21 }, () => V());
    // (a bone turned by so much, as the world sees it; and a bone turned to point from itself to the next along a way)
    const turn = (bone, q) => { bone.getWorldQuaternion(wq); bone.parent.getWorldQuaternion(pq); bone.quaternion.copy(pq.invert()).multiply(q).multiply(wq); bone.updateWorldMatrix(false, true); };
    const aim = (bone, child, to) => { bone.getWorldPosition(A); child.getWorldPosition(B); cur.subVectors(B, A).normalize(); turn(bone, dq.setFromUnitVectors(cur, to)); };
    // (how a hand lies: from its wrist to its middle knuckle, across its knuckles, and out of its back)
    const lie = (wrist, mid, index, pinky, out) => { X.subVectors(mid, wrist).normalize(); Y.subVectors(index, pinky); Z.crossVectors(X, Y).normalize(); Y.crossVectors(Z, X); return out.setFromRotationMatrix(mB.makeBasis(X, Y, Z)); };
    const FINGERS = [['Thumb', [1, 2, 3, 4]], ['Index', [5, 6, 7, 8]], ['Middle', [9, 10, 11, 12]], ['Ring', [13, 14, 15, 16]], ['Pinky', [17, 18, 19, 20]]];
    return {
      body,
      hide() { body.visible = false; },
      set(camera, joints, right = true) {
        const sd = right ? 'Right' : 'Left', s = right ? 1 : -1, b = (n) => bones[sd + n];
        if (!at0[sd] || !b('HandIndex1') || !b('HandMiddle1') || !b('HandPinky1')) return false;
        side.value = s;
        const [l1, l2] = long[sd], reach = (l1 + l2) * 0.97;
        // his shoulder: below and beside the eye, and brought toward the hand when the hand is further than his arm goes
        S.set(s * 0.2, -0.22, 0.04); dir.subVectors(joints[0], S);
        if (dir.length() > reach) S.copy(joints[0]).addScaledVector(dir.normalize(), -reach);
        camera.updateMatrixWorld();
        A.copy(at0[sd]).applyMatrix4(mR);
        body.matrix.copy(camera.matrixWorld).multiply(mT.makeTranslation(S.x - A.x, S.y - A.y, S.z - A.z)).multiply(mR);
        for (let i = 0; i < 21; i++) w[i].copy(joints[i]).applyMatrix4(camera.matrixWorld);
        T.copy(w[0]);
        // (twice: the second time his wrist is put where it has to be for the tip of his finger, not his wrist, to be where theirs is)
        for (let pass = 0; pass < 2; pass++) {
          for (const r of rest) r.o.quaternion.copy(r.q);
          body.updateMatrixWorld(true);
          b('Arm').getWorldPosition(A); dir.subVectors(T, A);
          const far = dir.length() || 1e-4, d = THREE.MathUtils.clamp(far, Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3), along = (l1 * l1 - l2 * l2 + d * d) / (2 * d), out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
          dir.divideScalar(far);
          // (his elbow goes down and out to its own side)
          pole.set(s * 0.3, -1, 0.2).transformDirection(camera.matrixWorld); pole.addScaledVector(dir, -pole.dot(dir)).normalize();
          E.copy(A).addScaledVector(dir, along).addScaledVector(pole, out);
          aim(b('Arm'), b('ForeArm'), cur.subVectors(E, A).normalize().clone());
          b('ForeArm').getWorldPosition(E); aim(b('ForeArm'), b('Hand'), X.subVectors(T, E).normalize().clone());
          // the hand turned as theirs is
          lie(w[0], w[9], w[5], w[17], qa);
          lie(b('Hand').getWorldPosition(V()), b('HandMiddle1').getWorldPosition(V()), b('HandIndex1').getWorldPosition(V()), b('HandPinky1').getWorldPosition(V()), qb);
          turn(b('Hand'), qa.multiply(qb.invert()));
          // and every bone of every finger pointed as theirs points
          for (const [name, j] of FINGERS) for (let k = 1; k <= 3; k++) { const bone = b('Hand' + name + k), next = b('Hand' + name + (k + 1)); if (bone && next) aim(bone, next, Y.subVectors(w[j[k]], w[j[k - 1]]).normalize().clone()); }
          if (pass === 0) { const end = b('HandIndex4') ?? b('HandIndex3'); end.getWorldPosition(tip); T.add(w[8]).sub(tip); }
        }
        body.visible = true;
        return true;
      },
    };
  }

  return { make, moves, giant, arm };
}

/** Someone to look at: a wizard who keeps his face to `eye` and goes through what a player does, by a list, round
 *  and round within a few paces of where he was stood. */
export function rehearse(wizard, world) {
  let flung = null;
  const home = wizard.body.position.clone(), at = home.clone(), vel = V();
  const LIST = [
    ['stand', 1.6], ['left', 1.6], ['right', 1.6], ['quick', 0.5], ['quick', 0.5], ['quick', 0.9], ['forward', 1.4], ['back', 1.4],
    ['gather', 1.6], ['let go', 1.4], ['left', 1.0, 'quick'], ['right', 1.0, 'quick'], ['pour', 2.4], ['stand', 0.6], ['sprint', 1.1, 'jump'], ['back', 1.6], ['walk', 2.2],
  ];
  const COLOURS = { quick: '#ff7a1c', gather: '#ff4a1c', pour: '#9fe6ff' };
  let i = 0, t = 0, kick = 0, vy = 0, y = 0, did = false, lain = 0, blows = 0;
  /** Blows of a spell aimed at him: how many, how close together (s), lay him flat, and for how long (s). */
  const FELL = 6, WITHIN = 2.5, FLAT = 3;
  let hits = 0, clock = 0;
  const recent = [];
  return {
    get doing() { return LIST[i][0]; },
    place(p) {
      home.copy(p); at.copy(p); flung = null;
      vel.set(0, 0, 0); i = t = kick = vy = y = lain = 0;
      did = false; recent.length = 0;
    },
    repel(dir, force) {
      this.hit(6);
      lain = FLAT;
      flung = new Walker(world);
      flung.feet.copy(wizard.body.position);
      flung.vel.copy(dir).setY(0).normalize().multiplyScalar(9+force*26);
      flung.vel.y=3+force*7;
    },
    /** Whether he is laid flat now. */
    get down() { return lain > 0; },
    /** A blow to him, or `n` at once (the sandbox's Constellation and Vermilion): he flinches, and enough of them close together lay him flat a while. */
    hit(n = 1) { if (lain > 0) return; wizard.drive({ struck: -(++hits) }); for (let k = 0; k < n; k++) recent.push(clock); if (recent.length >= FELL) { lain = FLAT; recent.length = 0; } },
    /** Where he is now. */
    get at() { return at; },
    /**
     * `held`: he is under the Gaze ({ beats, full }), or null. Under it he cannot go anywhere or cast anything: he is
     * stopped where he stands, staggered by each beat, and goes down with the ground as it is driven in; at the
     * full weight he is laid flat, and lies there until a few seconds after it is lifted.
     * `bound`: he is in the Chains ({ lift, yaw }), or null.
     */
    update(dt, eye, held = null, bound = null) {
      clock += dt;
      while (recent.length && clock - recent[0] > WITHIN) recent.shift();
      // (in the Chains, bind.js: he hangs where they have him, so high and turned so, and does nothing of his own)
      if(held || bound) flung=null;
      if(flung) {
        const w=flung;
        w.shove(w.vel.x*dt,w.vel.z*dt);
        w.vel.multiplyScalar(Math.exp(-dt*1.6));
        w.vel.y-=dt*20;
        const floor=world.vale ? world.walk(w.feet.x,w.feet.z,w.feet.y) : world.ground(w.feet.x,w.feet.z);
        w.feet.y=Math.max(floor,w.feet.y+w.vel.y*dt);
        at.copy(w.feet);
        wizard.drive({x:at.x,y:at.y,z:at.z,vx:0,vz:0,grounded:false,dead:true,circle:0,kick:0,pour:false,power:1});
        if(at.y<=floor && w.vel.y<=0){home.copy(at);flung=null}
        return;
      }
      if (world.vale) at.y = world.walk(at.x, at.z, at.y);
      if (bound) {
        vel.set(0, 0, 0); vy = 0; y = 0; kick = 0; t = 0; did = false;
        wizard.drive({ x: at.x, z: at.z, y: (world.vale ? at.y : world.ground(at.x, at.z)) + bound.lift, yaw: bound.yaw, vx: 0, vz: 0, grounded: bound.lift < 0.05, circle: 0, kick: 0, pour: false, power: 1, dead: false });
        return;
      }
      if (held || lain > 0) {
        if (held) { blows = 100 + held.beats; if (held.full) lain = 3; } else lain -= dt;
        vel.set(0, 0, 0); vy = 0; y = 0; kick = 0;
        wizard.drive({ x: at.x, z: at.z, y: (world.vale ? at.y : world.ground(at.x, at.z)), vx: 0, vz: 0, grounded: true, circle: 0, kick: 0, pour: false, struck: blows, dead: lain > 0, power: 1 });
        if (!held && lain <= 0) { t = 0; did = false; i = 0; }
        return;
      }
      const [what, seconds, also] = LIST[i];
      t += dt;
      const yaw = Math.atan2(eye.position.x - at.x, eye.position.z - at.z), sy = Math.sin(yaw), cy = Math.cos(yaw);
      // (forward, left) as he faces, and how fast
      const go = { left: [0, 1, 4.2], right: [0, -1, 4.2], forward: [1, 0, 4.2], back: [-1, 0, 4.2], sprint: [1, 0, 6.6], walk: [0.3, 1, 1.4] }[what] ?? [0, 0, 0];
      const wx = (go[0] * sy + go[1] * cy) * go[2], wz = (go[0] * cy - go[1] * sy) * go[2], k = 1 - Math.exp(-dt * 11);
      vel.x += (wx - vel.x) * k; vel.z += (wz - vel.z) * k;
      at.x += vel.x * dt; at.z += vel.z * dt;
      // (never far from where he was stood, nor too near whoever is looking)
      { const dx = at.x - home.x, dz = at.z - home.z, d = Math.hypot(dx, dz); if (d > 5) { at.x = home.x + dx / d * 5; at.z = home.z + dz / d * 5; } }
      { const dx = at.x - eye.position.x, dz = at.z - eye.position.z, d = Math.hypot(dx, dz); if (d < 2.5 && d > 1e-3) { at.x = eye.position.x + dx / d * 2.5; at.z = eye.position.z + dz / d * 2.5; } }
      if (world.vale) {
        world.blockers?.(at);
        at.y = world.walk(at.x, at.z, at.y);
      }
      const throws = (what === 'quick' || also === 'quick' || what === 'let go') && !did && t > (what === 'quick' || what === 'let go' ? 0.05 : seconds * 0.5);
      if (throws) { kick = what === 'let go' ? 1.6 : 0.9; did = true; }
      if (also === 'jump' && !did && t > seconds * 0.45) { vy = 4.6; did = true; }
      if (vy !== 0 || y > 0) { vy -= 12.5 * dt; y += vy * dt; if (y <= 0) { y = 0; vy = 0; } }
      kick = Math.max(0, kick - dt * 5);
      const key = what === 'let go' ? 'gather' : also === 'quick' ? 'quick' : what;
      wizard.drive({ x: at.x, z: at.z, y: (world.vale ? at.y : world.ground(at.x, at.z)) + y, yaw, vx: vel.x, vz: vel.z, grounded: y === 0, circle: what === 'gather' ? Math.min(1, t / (seconds * 0.8)) : 0, kick, pour: what === 'pour', colour: COLOURS[key] ?? '#58d8ff', power: 1, dead: false });
      if (t >= seconds) { t = 0; did = false; i = (i + 1) % LIST.length; }
    },
  };
}
