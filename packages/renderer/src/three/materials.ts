import {
  abs,
  attribute,
  clamp,
  cos,
  cross,
  Discard,
  dot,
  float,
  floor,
  Fn,
  fract,
  instanceIndex,
  If,
  length,
  max,
  min,
  mix,
  mod,
  mx_noise_float,
  mx_worley_noise_vec2,
  normalLocal,
  normalWorld,
  positionGeometry,
  positionLocal,
  positionWorld,
  select,
  sin,
  smoothstep,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { AMOUNT_STEP, BUILDING_WORKING, SPEED_STEP, SWAY_STEP, WIND_YAW } from './life';
import { FIRE_GLOW } from './soup';
import { sharedUniform, steady } from './uniforms';
import { cropSway, rainRings, weatherUniforms, windSway } from './weatherEffects';

/** Uniforms every material reads: light, season and view mode. Set once per frame. */
export function sharedUniforms() {
  return {
    /** 0 at full day, 1 at deepest night. */
    night: sharedUniform(0),
    /** Colour vegetation shifts towards with the season, and how far. */
    seasonColour: sharedUniform(new THREE.Color(0xffffff)),
    seasonMix: sharedUniform(0),
    /** 0..1: how far a dry summer has dried out the crops. */
    parched: sharedUniform(0),
    /** 0..1: how deep a hard winter's snow lies on roofs and fields, and how far its ice reaches. Only with frost. */
    deepSnow: sharedUniform(0),
    /** 0 no snow, 1 the whole map down to the snow cap's southern limit, above that further (a hard winter). */
    snowCover: sharedUniform(0),
    /** Map depth (z) in world units, for latitude. */
    mapDepth: sharedUniform(1),
    /** 0 normal view, 1 logistics map: the land fades back so flows stand out. */
    mapMode: sharedUniform(0),
    /** Where the light comes from, flat on the ground (unit length): terrain relief shading leans on it. */
    lightXZ: sharedUniform(new THREE.Vector2(-0.7, 0.7)),
    /** 0..1: how strongly hex tile outlines are drawn on the terrain. */
    grid: sharedUniform(0),
    /** Animation clock in seconds (sails, bobbing, water), from the renderer's clock so a debug view can pause it. */
    seconds: sharedUniform(0),
    /** 1 draws life effects (fire flicker, moving parts); 0 leaves buildings still, for comparisons. */
    life: sharedUniform(1),
    weather: weatherUniforms(),
  };
}
export type SharedUniforms = ReturnType<typeof sharedUniforms>;

/**
 * Per-instance data for models, in a `vec4` instanced attribute named `inst`:
 * x construction progress in stages (6 = finished), y someone in: windows lit at night, fires burning (0..1),
 * z animation phase (buildings: their yaw in [0, 2pi), plus BUILDING_WORKING while working: moving
 * parts move, windward parts face the wind), w walking (0..1).
 */
export const INST_ITEM_SIZE = 4;
export { BUILDING_WORKING };

/** Warm orange of live fire's glow (linear). */
export const FIRE_COLOUR = vec3(1.0, 0.46, 0.14);
/** Crops and soil dried out (linear). */
const PARCHED = vec3(0.56, 0.42, 0.15);
/** What an idle fire's faces darken towards. */
const EMBER_DARK = vec3(0.32, 0.12, 0.06);

/** A cheap hash of a float to 0..1. */
export const hash11 = (x: Node<'float'>) => fract(sin(x.mul(12.9898)).mul(43758.5453));

/**
 * Fire brightness over time, 0.45..1, never dark: three sine octaves and a
 * smoothed random step, offset by a seed (0..1) so neighbouring fires differ.
 */
export const flicker = (t: Node<'float'>, seed: Node<'float'>) => {
  const a = sin(t.mul(7.3).add(seed.mul(6.28)));
  const b = sin(t.mul(13.1).add(seed.mul(17.0)));
  const c = sin(t.mul(23.7).add(seed.mul(41.0)));
  const x = t.mul(6).add(seed.mul(50));
  const k = floor(x);
  const r = mix(hash11(k), hash11(k.add(1)), smoothstep(0, 1, fract(x)));
  return clamp(float(0.62).add(a.mul(0.11)).add(b.mul(0.07)).add(c.mul(0.04)).add(r.mul(0.2)), 0.45, 1);
};

/** An idle hearth: a dim, slow glow. */
export const embers = (t: Node<'float'>, seed: Node<'float'>) =>
  float(0.07).add(sin(t.mul(0.9).add(seed.mul(6.28))).mul(0.025));

/** The season's snow at a fragment: 1 north of the snow line, fading over a short band. */
const seasonSnow = (u: SharedUniforms, noise: ReturnType<typeof mx_noise_float>) => {
  const north = float(1).sub(positionWorld.z.div(u.mapDepth));
  // At full cover the snow reaches 70% of the way south: the far south stays green.
  const snowLine = float(1).sub(u.snowCover.mul(0.7));
  return smoothstep(0, 0.06, north.add(noise.mul(0.05)).sub(snowLine));
};

/** Whether a fragment can have snow: in the warm months only the map's northern edge can (see seasonSnow's noise). */
const maySnow = (u: SharedUniforms) =>
  u.snowCover
    .greaterThan(0)
    .or(u.weather.freshSnow.greaterThan(0))
    .or(positionWorld.z.lessThan(u.mapDepth.mul(0.06)));

/** Snow cover at a fragment: the season's, and what has just fallen. */
const snowAt = (u: SharedUniforms, noise: ReturnType<typeof mx_noise_float>) => {
  // Snow that fell just now lies everywhere, in patches while there is little of it.
  const fresh = u.weather.freshSnow;
  return max(
    seasonSnow(u, noise),
    smoothstep(0, 0.35, fresh.mul(1.6).sub(0.6).add(noise.mul(0.15))).mul(fresh),
  );
};

/**
 * A model's colour with the snow on it: it settles on what faces up, as far
 * south as the terrain's snow reaches. `reach` 0..1 keeps low things clear.
 * Where there can be none, nothing of it is worked out.
 */
const snowed = (u: SharedUniforms, snowColour: THREE.Color, base: Node<'vec3'>, reach: Node<'float'>) => {
  const colour = vec3(base).toVar();
  If(maySnow(u), () => {
    // With frost, sloping roofs carry it in patches too: enough to look wintry, thin enough to tell them apart.
    const patches = smoothstep(-0.25, 0.3, mx_noise_float(positionWorld.xz.mul(2.7)));
    const deep = u.deepSnow.mul(u.weather.frost);
    const sloping = smoothstep(0.35, 0.6, normalWorld.y)
      .mul(max(patches, deep.mul(0.75)))
      .mul(u.weather.frost)
      .mul(deep.mul(0.4).add(0.6));
    const snow = max(smoothstep(0.55, 0.85, normalWorld.y), sloping)
      .mul(snowAt(u, mx_noise_float(positionWorld.xz.mul(1.1))))
      .mul(reach);
    colour.assign(mix(colour, vec3(snowColour.r, snowColour.g, snowColour.b), snow.mul(0.9)));
  });
  return colour;
};

/** Fine world-space grain the art direction asks for on every surface. */
const grain = (scale: number, amount: number) =>
  float(1).add(mx_noise_float(positionWorld.mul(scale)).mul(amount));

/**
 * Material for every model: vertex colours, construction stages, lit windows,
 * a walking bob, and the world-space grain. One material for all models, so
 * any model in the manifest draws the same way. `sways`: a plant, which bends
 * in the wind; a field is draped over the ground (see drape.ts).
 */
export function modelMaterial(
  u: SharedUniforms,
  snowColour: THREE.Color,
  sways: 'plant' | 'field' | null = null,
): THREE.MeshStandardNodeMaterial {
  // Vertex colours are read by hand below, so snow can replace them; instance colours still multiply.
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.88, metalness: 0 });
  const vertexColour = attribute('color', 'vec3');
  if (sways === 'plant') {
    // Trees and grass are most of the triangles on screen, drawn twice with shadows. They
    // are never under construction, never burn and have no moving parts, so they skip all
    // that: only the bend in the wind, and the colours every model has.
    m.positionNode = positionLocal.add(windSway(u.weather, positionLocal.xz, positionGeometry.y));
    m.colorNode = Fn(() => {
      const g = grain(28, 0.07);
      const base = vertexColour.mul(g).mul(float(1).sub(u.weather.wet.mul(0.18)));
      return vec4(snowed(u, snowColour, base, smoothstep(0.08, 0.3, positionGeometry.y)), 1);
    })();
    return steady(m);
  }
  const inst = attribute('inst', 'vec4');
  const stage = attribute('stage', 'vec3');
  const glow = attribute('glow', 'float');
  const progress = inst.x;

  const shown = progress.greaterThan(stage.x).and(progress.lessThan(stage.y));
  const bob = abs(sin(u.seconds.mul(11).add(inst.z)))
    .mul(0.05)
    .mul(inst.w);
  // Moving parts turn about their hub or pump along its axis while the building works
  // (see packMotion). Windward parts (a mill's cap and sails) then turn about the model's
  // vertical axis to undo the building's yaw, so they face the wind whatever its turn.
  // inst.z is the building's yaw, plus BUILDING_WORKING while it works. The move is
  // worked out in the model's own space and added, turned by the yaw, to the placed
  // position (positionLocal is already placed by the instance matrix here).
  const spin = attribute('spin', 'vec4');
  const hub = spin.xyz;
  const code = spin.w.sub(1);
  const bits = (shift: number, n: number) => mod(floor(code.div(2 ** shift)), 2 ** n);
  const facing = bits(0, 7).mul((Math.PI * 2) / 128);
  const up = bits(7, 1);
  const pump = bits(8, 1);
  const speed = bits(9, 6).mul(SPEED_STEP);
  const amount = bits(15, 6).mul(AMOUNT_STEP);
  const phase = bits(21, 3).div(8);
  // Spins carry no travel: their lowest travel bit marks a windward part.
  const windward = spin.w.greaterThan(0.5).and(pump.lessThan(0.5)).and(bits(15, 1).greaterThan(0.5));
  const axis = mix(vec3(sin(facing), 0, cos(facing)), vec3(0, 1, 0), up);
  const working = inst.z.greaterThan(BUILDING_WORKING - 0.5);
  const cycle = u.seconds
    .mul(speed)
    .add(phase)
    .mul(Math.PI * 2);
  const c = cos(cycle);
  const s = sin(cycle);
  const rodrigues = (v: Node<'vec3'>) =>
    v
      .mul(c)
      .add(cross(axis, v).mul(s))
      .add(axis.mul(dot(axis, v).mul(float(1).sub(c))));
  const arm = positionGeometry.sub(hub);
  // Pump: out along the axis and back, from rest to `amount`.
  const delta = select(
    pump.greaterThan(0.5),
    axis.mul(amount.mul(float(0.5).sub(c.mul(0.5)))),
    rodrigues(arm).sub(arm),
  );
  const yaw = inst.z.sub(select(working, float(BUILDING_WORKING), float(0)));
  /** v turned by angle a about the vertical (three's y), as the instance matrix turns a model. */
  const turnY = (v: Node<'vec3'>, a: Node<'float'>) =>
    vec3(v.x.mul(cos(a)).add(v.z.mul(sin(a))), v.y, v.z.mul(cos(a)).sub(v.x.mul(sin(a))));
  // Fires and lanterns burn while someone is in (inst.y: occupied or working), not only while working.
  const alight = inst.y.greaterThan(0.5);
  const moving = spin.w.greaterThan(0.5).and(working).and(u.life.greaterThan(0.5));
  const wind = float(WIND_YAW).sub(yaw);
  // Flags swing about their pole, the tip a little after the part by the pole, so cloth
  // seems to ripple. It is the wind that moves them: they swing while nobody works, too.
  const sway = select(windward.and(u.life.greaterThan(0.5)), bits(16, 5).mul(SWAY_STEP), float(0));
  const swing = Fn(() => {
    const angle = float(0).toVar();
    If(sway.greaterThan(0), () => {
      const t = u.seconds.add(hash11(float(instanceIndex).mul(0.413)).mul(20));
      const out = length(arm.xz);
      angle.assign(
        sway.mul(
          sin(t.mul(2.3).sub(out.mul(7)))
            .mul(0.6)
            .add(sin(t.mul(5.1).sub(out.mul(12))).mul(0.4)),
        ),
      );
    });
    return angle;
  });
  m.positionNode = Fn(() => {
    const angle = swing().toVar();
    const swung = turnY(arm, angle).sub(arm);
    const moved = positionGeometry.add(select(moving, delta, vec3(0, 0, 0))).add(swung);
    const total = select(windward, turnY(moved, wind), moved).sub(positionGeometry);
    // Normals turn with the part, so a windward cap is lit like the one at turn 0.
    const n0 = turnY(turnY(normalLocal, yaw.negate()), angle);
    const spun = select(moving.and(pump.lessThan(0.5)), rodrigues(n0), n0);
    const n1 = select(windward, turnY(spun, wind), spun);
    normalLocal.assign(turnY(n1, yaw));
    const still = positionLocal.add(turnY(total, yaw));
    const placed =
      sways === 'field'
        ? still.add(cropSway(u.weather, positionLocal.xz, attribute('stand', 'float')))
        : still;
    return select(shown, placed.add(vec3(0, bob, 0)), vec3(0, -1000, 0));
  })();

  // Live fire (see Soup.glow): its strength, and window glow without it.
  const isFire = glow.greaterThan(FIRE_GLOW);
  const fireAmount = select(isFire, glow.sub(1), float(0));
  const window = select(isFire, float(0), glow);

  m.colorNode = Fn(() => {
    // The stage being built rises from the ground: parts above the progress line are not there yet.
    If(progress.lessThan(stage.x.add(1)).and(stage.z.greaterThan(progress.sub(stage.x).mul(1.02))), () => {
      Discard();
    });
    const g = grain(28, 0.07);
    // Low things stand clear of the snow, except the bare fields in a hard winter.
    const clear = smoothstep(0.08, 0.3, positionGeometry.y);
    const deep = u.deepSnow.mul(u.weather.frost);
    const reach = sways === 'field' ? max(clear, deep.mul(0.75)) : clear;
    // Live fire that isn't burning (nobody in) dulls to embers.
    const cold = select(alight, float(0), fireAmount).mul(0.75);
    const base = mix(vertexColour.mul(g), EMBER_DARK, cold)
      .mul(float(1).sub(u.weather.wet.mul(0.18)))
      .toVar();
    // A dry summer: the green of the crops goes to straw.
    if (sways === 'field') base.assign(mix(base, PARCHED.mul(g), u.parched.mul(0.6)));
    // Rain on roofs: the sky shines in the wet, and drops splash.
    const top = smoothstep(0.35, 0.7, normalWorld.y).mul(smoothstep(0.25, 0.5, positionGeometry.y));
    if (!sways) {
      base.assign(mix(base, u.weather.sky, top.mul(u.weather.wet).mul(0.16)));
      base.addAssign(rainRings(u.weather).mul(top).mul(0.16));
    }
    return vec4(snowed(u, snowColour, base, reach), 1);
  })();

  // Windows glow at night where someone is in; fire flickers while the building works
  // and glows brighter at night, and idle hearths keep a dim ember.
  const lit = inst.y.mul(u.night).mul(window);
  const seed = hash11(float(instanceIndex).mul(0.731));
  const burning = select(alight, flicker(u.seconds, seed), embers(u.seconds, seed)).mul(u.life);
  const fire = fireAmount.mul(burning).mul(float(0.55).add(u.night.mul(1.6)));
  m.emissiveNode = vec3(1.0, 0.72, 0.32).mul(lit.mul(1.6)).add(FIRE_COLOUR.mul(fire));
  return steady(m);
}

/** Animation of a placeholder settler, in `inst.x`. */
export const POSE_STAND = 0;
export const POSE_WALK = 1;
export const POSE_WORK = 2;

/**
 * Material for placeholder settlers (until the animated settler loads): the
 * model material's colours, moved by hand. Per instance in `inst`: x pose
 * (stand, walk, work), y loop phase 0..1, z the settler's turn about y.
 * Walking bobs; working bends the upper body forward and back.
 */
export function placeholderSettlerMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.88, metalness: 0 });
  const inst = attribute('inst', 'vec4');
  const rest = attribute('position', 'vec3');
  const angle = inst.y.mul(Math.PI * 2);
  const walk = select(inst.x.equal(POSE_WALK), float(1), float(0));
  const work = select(inst.x.equal(POSE_WORK), float(1), float(0));
  // Bend about a hip line at about 40% of the figure's height.
  const hip = float(0.2);
  const bend = float(0.35)
    .add(sin(angle).mul(0.3))
    .mul(work)
    .mul(smoothstep(0.16, 0.26, rest.y));
  const above = rest.y.sub(hip);
  const bent = vec3(
    0,
    above
      .mul(cos(bend))
      .sub(rest.z.mul(sin(bend)))
      .add(hip)
      .sub(rest.y),
    above
      .mul(sin(bend))
      .add(rest.z.mul(cos(bend)))
      .sub(rest.z),
  );
  const bob = vec3(
    0,
    abs(sin(angle.mul(2)))
      .mul(0.03)
      .mul(walk),
    0,
  );
  const offset = bent.add(bob);
  const c = cos(inst.z);
  const s = sin(inst.z);
  m.positionNode = positionLocal.add(
    vec3(offset.x.mul(c).add(offset.z.mul(s)), offset.y, offset.z.mul(c).sub(offset.x.mul(s))),
  );
  m.colorNode = Fn(() => vec4(attribute('color', 'vec3').mul(grain(28, 0.07)), 1))();
  return steady(m);
}

/** Unit directions from a hex centre to its six neighbours, matching the world's direction order. */
const NEIGHBOUR_DIRS: readonly [number, number][] = [
  [1, 0],
  [0.5, -0.8660254],
  [-0.5, -0.8660254],
  [-1, 0],
  [-0.5, 0.8660254],
  [0.5, 0.8660254],
];

/** Base of the packed `ground` attribute: each band is a digit of this base. */
export const GROUND_BASE = 8;
/** Flag bits sit above the seven band digits. */
export const GROUND_FLAGS = GROUND_BASE ** 7;
export const FLAG_LAND = 1;
export const FLAG_VEGETATED = 2;

export interface PathColours {
  bands: THREE.Color[];
  mud: THREE.Color;
  mudFrom: number;
  /** A digit of `mudFrom` (mud on unworn ground, which never happens) is a paved tile. */
  paved: THREE.Color;
  snow: THREE.Color;
  slush: THREE.Color;
}

/**
 * Material for the smooth hex terrain (see terrain.ts). Per vertex: `tint`
 * (terrain colour, blended at corners), `local` (offset from the tile centre)
 * and `ground`, packing the tile's path band, its six neighbours' bands, and
 * land/vegetation flags. The top face blends the bands smoothly across tile
 * edges with noise, so worn paths read as paths and not as coloured hexes:
 * grass to trodden to dirt to worn dirt, and mud where the layer says so.
 * Paved tiles carry a strip of cobbles from tile to tile, on worn dirt.
 * Seasons tint vegetation, snow spreads from the north, and the logistics map
 * fades it all back.
 */
export function terrainMaterial(u: SharedUniforms, paths: PathColours): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  const tint = attribute('tint', 'vec3');
  const local = attribute('local', 'vec2');
  // The same on every corner of a tile. Not interpolated: rounding would garble the packed digits.
  const ground = varying(attribute('ground', 'float')).setInterpolation('flat');
  const mudFrom = float(paths.mudFrom);
  const bandCol = paths.bands.map((c) => vec3(c.r, c.g, c.b));
  const mudCol = vec3(paths.mud.r, paths.mud.g, paths.mud.b);
  const pavedCol = vec3(paths.paved.r, paths.paved.g, paths.paved.b);
  const snowCol = vec3(paths.snow.r, paths.snow.g, paths.snow.b);
  const slushCol = vec3(paths.slush.r, paths.slush.g, paths.slush.b);
  const rockCol = vec3(0.47, 0.42, 0.36);

  m.colorNode = Fn(() => {
    const digit = (k: number) => mod(floor(ground.div(GROUND_BASE ** k)), GROUND_BASE);
    const isPaved = (b: ReturnType<typeof digit>) => abs(b.sub(mudFrom)).lessThan(0.5);
    // A road lies on worn, dry ground, so its shoulders join the paths around it.
    const levelOf = (b: ReturnType<typeof digit>) =>
      select(isPaved(b), float(1.6), select(b.greaterThanEqual(mudFrom), b.sub(mudFrom), b));
    const mudOf = (b: ReturnType<typeof digit>) =>
      select(b.greaterThan(mudFrom.add(0.5)), float(1), float(0));
    const flags = floor(ground.div(GROUND_FLAGS));
    const land = mod(flags, 2);
    const vegetated = mod(floor(flags.div(2)), 2);

    // Blend bands across edges: weight 1 for this tile, up to 1 for each neighbour at the shared edge.
    const own = digit(0);
    const level = levelOf(own).toVar();
    const mud = mudOf(own).toVar();
    const weight = float(1).toVar();
    // How far this spot is from the middle of the road: from the tile's centre and the lines to its paved neighbours.
    const offRoad = length(local).toVar();
    NEIGHBOUR_DIRS.forEach(([dx, dz], i) => {
      const t = dot(local, vec2(dx, dz)).div(0.8660254);
      const w = smoothstep(0.1, 1.0, t);
      const n = digit(i + 1);
      const along = vec2(dx, dz).mul(clamp(t, 0, 1).mul(0.8660254));
      offRoad.assign(select(isPaved(n), min(offRoad, length(local.sub(along))), offRoad));
      level.addAssign(levelOf(n).mul(w));
      mud.addAssign(mudOf(n).mul(w));
      weight.addAssign(w);
    });
    level.divAssign(weight);
    mud.divAssign(weight);

    const broad = mx_noise_float(positionWorld.xz.mul(1.1));
    const fine = mx_noise_float(positionWorld.xz.mul(5.3));

    // Season tint on grass and forest floor.
    const colour = mix(tint, u.seasonColour, u.seasonMix.mul(vegetated)).toVar();
    colour.mulAssign(float(1).add(broad.mul(0.06).mul(land)));

    // Meadows vary: sunny dry patches and lush hollows, at a few hundred metres' scale.
    const macro = mx_noise_float(positionWorld.xz.mul(0.045));
    const macro2 = mx_noise_float(positionWorld.xz.mul(0.12).add(vec2(17.3, -4.1)));
    const dry = smoothstep(0.05, 0.55, macro).mul(vegetated);
    colour.assign(mix(colour, colour.mul(vec3(1.2, 1.1, 0.68)), dry.mul(0.6)));
    const lush = smoothstep(0.15, 0.6, macro2.negate()).mul(vegetated);
    colour.assign(mix(colour, colour.mul(vec3(0.82, 1.04, 0.78)), lush.mul(0.55)));
    // Clumps: lighter and darker tufts at about a metre's scale, so grass has texture.
    const clump = mx_noise_float(positionWorld.xz.mul(2.6)).add(
      mx_noise_float(positionWorld.xz.mul(0.7)).mul(0.8),
    );
    colour.mulAssign(float(1).add(clump.mul(0.11).mul(vegetated)));
    colour.assign(mix(colour, colour.mul(vec3(0.86, 0.8, 0.58)), vegetated));
    // A touch less saturated: a meadow in sunlight, not a lawn.
    const luma = dot(colour, vec3(0.3, 0.55, 0.15));
    colour.assign(mix(colour, vec3(luma).mul(0.95), vegetated.mul(0.12)));
    // Clover and wild flower specks in the grass.
    const speck = smoothstep(0.62, 0.7, mx_noise_float(positionWorld.xz.mul(9.0))).mul(vegetated);
    colour.assign(mix(colour, colour.mul(vec3(1.25, 1.22, 0.95)), speck.mul(0.45)));
    // Steep slopes show bare earth and rock.
    const steep = smoothstep(0.2, 0.45, float(1).sub(normalWorld.y)).mul(land);
    colour.assign(mix(colour, rockCol.mul(float(0.9).add(fine.mul(0.2))), steep.mul(0.8)));

    // Relief: slopes turned to the light brighten, slopes turned away fall into shade,
    // stronger than the sun alone gives, so hills and valleys read from above.
    const relief = clamp(dot(normalWorld.xz, u.lightXZ).mul(1.3), -0.3, 0.3).mul(land);
    colour.mulAssign(float(1).add(relief));
    // Higher ground is a little lighter and drier, hollows a little deeper in colour.
    const rise = smoothstep(-0.5, 14, positionWorld.y).mul(land);
    colour.mulAssign(float(0.92).add(rise.mul(0.16)));

    // Worn paths.
    const worn = level.add(broad.mul(0.28)).add(fine.mul(0.12));
    const pathCol = mix(
      mix(bandCol[0]!, bandCol[1]!, clamp(worn.sub(1.2), 0, 1)),
      bandCol[2]!,
      clamp(worn.sub(2.3), 0, 1),
    );
    const cover = smoothstep(0.45, 0.95, worn).mul(land);
    colour.assign(mix(colour, pathCol, cover));
    const muddy = smoothstep(0.35, 0.7, mud.add(fine.mul(0.15))).mul(cover);
    colour.assign(mix(colour, mudCol, muddy));

    // Paved road: cobbles with dark joints and an uneven edge.
    const stones = float(0).toVar();
    If(isPaved(own), () => {
      stones.assign(float(1).sub(smoothstep(0.5, 0.6, offRoad.add(fine.mul(0.05)))));
      const cell = mx_worley_noise_vec2(positionWorld.xz.mul(4.2), 0.75);
      const joint = smoothstep(0.02, 0.14, cell.y.sub(cell.x));
      const shade = float(0.9).add(mx_noise_float(floor(positionWorld.xz.mul(4.2)).mul(7.7)).mul(0.22));
      const cobbles = mix(bandCol[2]!.mul(0.85), pavedCol.mul(shade.add(broad.mul(0.06))), joint);
      colour.assign(mix(colour, cobbles, stones));
    });

    // Rain darkens the ground, bare earth most, and stands in puddles on flat paths.
    const wet = u.weather.wet;
    colour.mulAssign(float(1).sub(wet.mul(float(0.16).add(cover.mul(0.24)))));
    If(wet.greaterThan(0).and(cover.greaterThan(0.75)), () => {
      const hollow = mx_noise_float(positionWorld.xz.mul(0.8).add(vec2(31.7, 11.9))).add(fine.mul(0.18));
      const puddle = smoothstep(0.26, 0.36, hollow)
        .mul(smoothstep(0.75, 0.95, cover))
        .mul(smoothstep(0.985, 0.995, normalWorld.y))
        .mul(wet);
      const mirror = u.weather.sky.mul(0.42).add(rainRings(u.weather).mul(0.3));
      colour.assign(mix(colour, mirror, puddle.mul(0.7)));
    });

    // Snow from the north (row 0 is north); worn paths stay as slush.
    // Feet keep worn paths half clear of fresh snow.
    const trodden = float(1).sub(cover.mul(u.weather.freshSnow).mul(0.3));
    const snow = snowAt(u, broad).mul(land).mul(trodden);
    const snowy = mix(snowCol, slushCol, cover.mul(0.3).add(stones.mul(0.35)));
    colour.assign(mix(colour, snowy, snow));

    // Hex outlines, for placing buildings: darken towards each tile's edge.
    const edge = float(0).toVar();
    NEIGHBOUR_DIRS.forEach(([dx, dz]) => {
      edge.assign(max(edge, dot(local, vec2(dx, dz)).div(0.8660254)));
    });
    colour.mulAssign(float(1).sub(smoothstep(0.9, 0.985, edge).mul(u.grid).mul(0.35)));

    // Logistics map: fade towards a pale grey so depots and flows stand out.
    const grey = dot(colour, vec3(0.3, 0.55, 0.15));
    colour.assign(mix(colour, vec3(grey.mul(0.55).add(0.35)), u.mapMode.mul(0.75)));
    // Roads stay on that map as clean light lines.
    colour.assign(mix(colour, vec3(0.93, 0.88, 0.76), stones.mul(u.mapMode)));
    return vec4(colour.mul(float(1).add(fine.mul(0.04))), 1);
  })();
  return steady(m);
}

/**
 * Material for the water surface (see buildWater): shallow water is clear and
 * light, deep water dark and blue; foam runs along the shore and drifts; a slow
 * shimmer moves over it all. Night and the logistics map dim it like the land.
 */
export function waterMaterial(
  u: SharedUniforms,
  colours: { shallow: THREE.Color; deep: THREE.Color; foam: THREE.Color },
): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({
    roughness: 0.25,
    metalness: 0,
    transparent: true,
  });
  const floor = attribute('floor', 'float');
  const shallowCol = vec3(colours.shallow.r, colours.shallow.g, colours.shallow.b);
  const deepCol = vec3(colours.deep.r, colours.deep.g, colours.deep.b);
  const foamCol = vec3(colours.foam.r, colours.foam.g, colours.foam.b);
  const xz = positionWorld.xz;
  const drift = vec2(u.seconds.mul(0.07), u.seconds.mul(0.05));
  const ripple = mx_noise_float(xz.mul(0.9).add(drift)).add(mx_noise_float(xz.mul(2.3).sub(drift)).mul(0.5));
  // How deep the water is here: its surface above the ground below.
  const below = positionWorld.y.sub(floor);
  // Foam: a thin line where the ground comes up to the surface, breathing in and out.
  const swell = sin(u.seconds.mul(1.1).add(xz.x.mul(0.6)).add(xz.y.mul(0.4))).mul(0.04);
  const foam = float(1).sub(smoothstep(0.02, 0.16, below.add(ripple.mul(0.05)).add(swell)));
  // Thin ice grows out from the shore where the winter's snow lies, never far: boats and fishers go on as ever.
  const cold = seasonSnow(u, mx_noise_float(xz.mul(1.1)))
    .mul(u.snowCover)
    .mul(u.deepSnow.mul(0.4).add(1))
    .mul(u.weather.frost);
  const rim = below.add(mx_noise_float(xz.mul(0.8)).mul(0.07)).add(mx_noise_float(xz.mul(3.1)).mul(0.03));
  const ice = smoothstep(0.03, -0.03, rim.sub(cold.mul(0.24))).mul(smoothstep(0.02, 0.15, cold));
  m.colorNode = Fn(() => {
    const colour = mix(shallowCol, deepCol, smoothstep(0.1, 1.2, below)).toVar();
    colour.mulAssign(float(1).add(ripple.mul(0.06)));
    colour.assign(mix(colour, foamCol, foam.mul(0.8)));
    colour.addAssign(rainRings(u.weather).mul(0.22).mul(float(1).sub(ice)));
    // Ice: pale and dull, whitest at its broken edge and where snow has blown over it.
    const rime = smoothstep(-0.1, 0.5, mx_noise_float(xz.mul(1.6))).mul(0.35);
    const edge = ice.mul(float(1).sub(ice)).mul(1.6);
    colour.assign(mix(colour, mix(vec3(0.62, 0.74, 0.8), vec3(0.9, 0.94, 0.96), rime.add(edge)), ice));
    const grey = dot(colour, vec3(0.3, 0.55, 0.15));
    colour.assign(mix(colour, vec3(grey.mul(0.55).add(0.35)), u.mapMode.mul(0.75)));
    return vec4(colour, 1);
  })();
  // Clear in the shallows, so the shore shows through; opaque out deep.
  m.opacityNode = max(
    mix(float(0.35), float(0.92), smoothstep(0.05, 1.0, below)),
    foam.mul(0.85),
    ice.mul(0.8),
  );
  m.roughnessNode = mix(float(0.25), float(0.75), ice);
  return steady(m);
}
