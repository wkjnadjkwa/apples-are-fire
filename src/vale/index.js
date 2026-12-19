// Bellwater map composition, loaded for the sandbox only.
import { Vector3, Vector4 } from 'three';
import { SITES } from './layout.js';
import { setupTravel } from './travel.js';
import { createDestruction } from './destruction.js';
import { finishGardens } from './architecture-sprigs.js';
import { createRoomSun } from './room-sun.js';
import { createBuildings } from './buildings.js';
import { createRoads } from './roads.js';
import { createVegetation } from './vegetation.js';
import { createWater } from './water.js';
import { createCoastmarks } from './coastmarks.js';
import { createWindpump } from './windpump.js';
import { createMeadowWings } from './meadow-wings.js';
import { createKite } from './kite.js';
import { createBootContacts } from './boot-contact.js';
import { createSeabirds } from './seabirds.js';
import { createPerf } from './perf.js';
import { rolls } from './gameplay.js';

export async function createVale(ctx) {
  const { world, q, turn, say, lap } = ctx;
  world.vale = ctx;
  const seed = q.has('seed') ? Number(q.get('seed')) >>> 0 : q.get('site') === 'random' ? Math.random() * 4294967296 >>> 0 : 1157;
  ctx.seed = seed;
  ctx.explore = true;
  const sites = Object.keys(SITES);
  ctx.startSite = q.get('site') === 'random'
    ? sites[Math.floor(rolls(seed ^ 0xeec7f021)(0, sites.length))]
    : Object.hasOwn(SITES, q.get('site')) ? q.get('site') : 'bellbridge';
  ctx.boom = { back: 3.95, side: 1.03, lift: .12 };
  ctx.mill = [-188.5, -177];
  // A handrail is cosmetic and can cross the shoulder camera on descent.
  // Only the chase view requests a cutaway between the lens and the wizard.
  ctx.railMask = new Vector4(0, 0, 0, 0);
  ctx.air.uniforms.uRailMask = { value: ctx.railMask };
  ctx.destruction = createDestruction(ctx);
  lap('vale init');
  const layers = [
    ['buildings', 'Raising the river towns', createBuildings],
    ['roads', 'Laying the old roads', createRoads],
    ['vegetation', 'Planting orchards', createVegetation],
    ['water', 'Turning the waterwheel', createWater],
    ['seabirds', 'Over the harbour', createSeabirds],
    ['coastmarks', 'Setting sail', createCoastmarks],
  ];
  for (const [name, label, make] of layers) {
    say(label);
    await turn();
    ctx[name] = await make(ctx);
    lap('vale ' + name);
  }
  finishGardens(ctx);
  ctx.destruction.finalize();
  // These pieces rely on real tree and wall owners and keep their
  // rendering state outside the map's physics and match data.
  if (!ctx.headless && !q.has('noWayside')) {
    const details = [
      ['windpump', createWindpump],
      ['kite', createKite],
      ['butterflies', createMeadowWings],
    ];
    for (const [name, make] of details) {
      ctx[name] = make(ctx);
      layers.push([name]);
    }
  }
  if (!q.has('noRoomSun')) ctx.roomSun = createRoomSun(ctx);
  if (ctx.post && !q.has('noBootShade')) ctx.boots = ctx.post.setContacts((stage, uniforms) => createBootContacts(ctx,stage,uniforms));
  world.prepareTerrain?.();
  const walk = world.walk ?? world.ground;
  world.walk = (x,z,y) => ctx.destruction.floor(x,z,y,walk(x,z,y));
  world.ceiling = (x,z,y) => ctx.destruction.ceiling(x,z,y);
  const changing = layers.map(([name]) => ctx[name]).filter(layer => layer?.update);
  ctx.update = (dt, camera, rewound = 0) => {
    ctx.rewound = rewound;
    ctx.railMask.w = ctx.shoulderView ? 1 : 0;
    ctx.shoulderView = false;
    for (const layer of changing) layer.update(dt, camera);
  };
  ctx.reset = () => {
    for (const [name] of layers) ctx[name]?.reset?.();
  };
  setupTravel(ctx);
  setupCamera(ctx);
  ctx.perf = createPerf(ctx);
  lap('vale finalize');
  return ctx;
}

function setupCamera(ctx) {
  const { camera, world } = ctx;
  const dir = new Vector3();
  // Obstruction should be immediate. On clearing the obstruction, ease out again.
  let distance = Infinity;
  const probe = new Vector3(), arm = new Vector3();
  ctx.resetCamera = () => { distance = Infinity; };
  ctx.follow = (origin, dt) => {
    dir.subVectors(camera.position, origin);
    const wanted = dir.length();
    if (!wanted) return true;
    dir.divideScalar(wanted);
    // Probe the edges of the near plane too. A centre ray alone lets the
    // edges clip through a narrow lintel or a pillar at a glancing angle.
    let reach = wanted + .24;
    const sx = Math.min(.24,camera.near / camera.projectionMatrix.elements[0]);
    const sy = Math.min(.15,camera.near / camera.projectionMatrix.elements[5]);
    for (let i=0; i<5 && reach>.2; i++) {
      probe.copy(origin);
      if (i) {
        arm.setFromMatrixColumn(camera.matrixWorld,0);
        probe.addScaledVector(arm, i & 1 ? sx : -sx);
        arm.setFromMatrixColumn(camera.matrixWorld,1);
        probe.addScaledVector(arm, i>2 ? sy : -sy);
      }
      reach = world.stoneRay?.(probe,dir,reach) ?? reach;
      reach = world.coverRay?.(probe,dir,reach) ?? reach;
    }
    let allowed = Math.max(0, Math.min(wanted,reach-.24));
    // Keep an intervening crater lip out of the chase camera, even when the
    // destination itself is above ground on the far side of a narrow ridge.
    for (let t=.26; t<=allowed+.24; t+=.25) {
      probe.copy(origin).addScaledVector(dir,Math.min(t,allowed));
      if (probe.y < Math.max(world.ground(probe.x,probe.z),world.waterAt(probe.x,probe.z))+.20) {
        allowed = Math.max(0,t-.29);
        break;
      }
    }
    distance = Math.min(allowed,distance + Math.max(0,allowed-distance)*(1-Math.exp(-dt*15)));
    if (distance < wanted) camera.position.copy(origin).addScaledVector(dir,distance);
    ctx.railMask.set(origin.x, origin.y - .31, origin.z, 0);
    ctx.shoulderView = true;
    return distance < .9;
  };
}
