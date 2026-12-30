import * as THREE from 'three/webgpu';
import type { FrameTime, ViewOverrides } from '../renderer';
import { daylight } from './daylight';
import type { SharedUniforms } from './materials';
import { CLEAR, type WeatherLook } from './weather';
import { sharedUniform } from './uniforms';
import { cloudShade } from './weatherEffects';

/** The calendar as the renderer sees it: hour 0..24, season name, 0..1 through the season. */
export interface Sky {
  hour: number;
  season: string;
  /** 0 at the first day of the season, 1 at its end. */
  through: number;
  /** 'dry-summer' or 'hard-winter' while it is one. */
  bad: string | null;
}

/** The season a bad one is, for views that ask for it by name. */
const BAD_SEASONS: Readonly<Record<string, string>> = { 'dry-summer': 'summer', 'hard-winter': 'winter' };

/** The plain season a view override asks for, or null. */
export const overriddenSeason = (overrides: ViewOverrides): string | null =>
  overrides.season === null ? null : (BAD_SEASONS[overrides.season] ?? overrides.season);

export function skyAt(time: FrameTime | undefined, overrides: ViewOverrides, tickFraction: number): Sky {
  const ticksPerDay = time?.ticksPerDay ?? 600;
  const tickOfDay = (time?.tickOfDay ?? ticksPerDay * 0.25) + tickFraction;
  // Each game day starts at dawn.
  const clockHour = (6 + (tickOfDay / ticksPerDay) * 24) % 24;
  const days = time?.daysPerSeason ?? 8;
  return {
    hour: overrides.hour ?? clockHour,
    season: overriddenSeason(overrides) ?? time?.season ?? 'summer',
    through: overrides.season !== null ? 0.5 : ((time?.day ?? 0) + tickOfDay / ticksPerDay) / days,
    bad:
      overrides.season === null
        ? (time?.bad ?? null)
        : overrides.season in BAD_SEASONS
          ? overrides.season
          : null,
  };
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const DAY_SKY = new THREE.Color(0xa9cfe6);
const DUSK_SKY = new THREE.Color(0xe9b88a);
const BLUE_HOUR_SKY = new THREE.Color(0x3f5688);
const NIGHT_SKY = new THREE.Color(0x2a3a5e);
const SUN_DAY = new THREE.Color(0xffe9c8);
const SUN_LOW = new THREE.Color(0xffb46a);
const MOON = new THREE.Color(0x9fb4e8);
const HEMI_DAY = new THREE.Color(0xfff6e6);
const HEMI_GOLD = new THREE.Color(0xffdcb4);
const HEMI_NIGHT = new THREE.Color(0x8ea6e0);

/** Season looks: the colour vegetation leans towards, and how far. */
const SEASON_TINT: Record<string, [number, number]> = {
  spring: [0x9cc45c, 0.14],
  summer: [0x6fa83b, 0],
  autumn: [0xc9a640, 0.42],
  winter: [0x8f9a7a, 0.45],
};

/** Dry grass: what a dry summer's land leans to instead, once it has set in. */
const DRY_TINT: [number, number] = [0xcdb35a, 0.5];

/**
 * How far a dry summer or a hard winter has set in, 0..1: nothing on its first
 * morning, so the season before has nothing to blend towards, all of it after two days.
 */
export const setIn = (sky: Pick<Sky, 'through'>): number => smooth(0, 0.25, sky.through);

/** Light under a grey sky. */
const HEMI_GREY = new THREE.Color(0xd5dfe8);
const GREY_SKY = new THREE.Color(0x9aa9b4);

const UP = new THREE.Vector3(0, 1, 0);
/** Height range round the view's centre that the shadow map covers (hills and trees). */
const SHADOW_RELIEF = 4;
/** Extra shadow map round the view, in world units, so nothing pops at the edge. */
const SHADOW_MARGIN = 1;

/**
 * Sun, moon and sky for the hour, and the season uniforms. Night is
 * blue-tinted and never too dark to play; dusk and dawn turn golden.
 */
export class Lighting {
  readonly hemi = new THREE.HemisphereLight(0xfff6e6, 0x5a5a3a, 1.1);
  readonly sun = new THREE.DirectionalLight(0xfff4e0, 2.6);
  private readonly sky = new THREE.Color();
  private readonly tmp = new THREE.Color();

  /** The sun's colour times its strength, as the cloud shadows take over its light. */
  private readonly sunlight = sharedUniform(new THREE.Color());

  constructor(
    private readonly scene: THREE.Scene,
    u: SharedUniforms,
  ) {
    // Clouds shade the sun's light only, so what they pass over keeps the sky's.
    (this.sun as { colorNode?: unknown }).colorNode = this.sunlight.mul(cloudShade(u.weather));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.03;
    scene.add(this.hemi, this.sun, this.sun.target);
    scene.background = this.sky;
  }

  private readonly sunDir = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly corner = new THREE.Vector3();
  private readonly moonDir = new THREE.Vector3(-30, 80, 45).normalize();

  /** `weather` null: none. `flash` 0..1: lightning now. */
  apply(sky: Sky, u: SharedUniforms, target: THREE.Vector3, weather: WeatherLook | null, flash = 0): void {
    const grey = (weather ?? CLEAR).overcast;
    // Everything eases over a couple of hours round sunrise and sunset (see daylight.ts):
    // golden hour, blue hour, then night, with no step anywhere.
    const d = daylight(sky.hour);
    const angle = ((sky.hour - 6) / 12) * Math.PI;

    // The sun swings east to west; at night a moon lights from high in the south-west.
    // Not too high even at noon, so the land keeps some modelling. The key light turns
    // from the sun to the moon as the sun goes down, rather than jumping.
    this.sunDir.set(-Math.cos(angle) * 60, Math.max(0.15, d.elevation) * 58 + 10, 38).normalize();
    const dir = this.sunDir.lerp(this.moonDir, 1 - d.sun).setLength(200);
    u.lightXZ.value.set(dir.x, dir.z).normalize();
    this.sun.position.copy(target).add(dir);
    this.sun.target.position.copy(target);
    this.sun.target.updateMatrixWorld();

    const sunColour = this.tmp.copy(SUN_DAY).lerp(SUN_LOW, d.gold);
    this.sun.color.copy(MOON).lerp(sunColour, d.sun);
    const sunIntensity = 0.7 + 2.2 * d.day;
    this.sun.intensity = 0.55 + (sunIntensity - 0.55) * d.sun;
    this.hemi.color
      .copy(HEMI_DAY)
      .lerp(HEMI_GOLD, d.gold * 0.5)
      .lerp(HEMI_NIGHT, d.night);
    this.hemi.intensity = 1.15 - 0.3 * d.night;
    // A grey sky: less sun, more even light from above. Lightning lights everything from above.
    this.sun.intensity *= 1 - 0.72 * grey;
    this.hemi.color.lerp(HEMI_GREY, grey * 0.7 * d.day);
    this.hemi.intensity *= 1 + 0.12 * grey;
    this.hemi.intensity += 2.2 * flash;
    this.sunlight.value.copy(this.sun.color).multiplyScalar(this.sun.intensity);

    this.sky
      .copy(DAY_SKY)
      .lerp(DUSK_SKY, d.gold * 0.7)
      .lerp(BLUE_HOUR_SKY, d.blue * 0.8)
      .lerp(NIGHT_SKY, d.night * d.night);
    this.sky.lerp(this.tmp.copy(GREY_SKY).multiplyScalar(0.25 + 0.75 * d.day), grey * 0.8);
    u.weather.sky.value.copy(this.sky);
    // Fog takes the light of the hour: pale by day, gold at dawn, dark blue at night.
    u.weather.fogColour.value
      .setHex(0xdfe6ea)
      .lerp(DUSK_SKY, d.gold * 0.55)
      .lerp(BLUE_HOUR_SKY, d.night * 0.85);
    u.night.value = d.glow;

    // Season tint, blended into the next season over the last fifth of this one.
    const order = ['spring', 'summer', 'autumn', 'winter'];
    const usual = SEASON_TINT[sky.season] ?? SEASON_TINT['summer']!;
    const dry = sky.bad === 'dry-summer' ? setIn(sky) : 0;
    const now: [number, number] = dry > 0 ? [DRY_TINT[0], DRY_TINT[1] * dry] : usual;
    // The crops stand parched until the harvest is in sight.
    u.parched.value = dry * (1 - smooth(0.85, 1, sky.through));
    const nextName = order[(order.indexOf(sky.season) + 1) % 4]!;
    const next = SEASON_TINT[nextName] ?? now;
    const blend = smooth(0.8, 1, sky.through);
    const a = new THREE.Color().setHex(now[0]);
    const b = new THREE.Color().setHex(next[0]);
    // Mix amounts are applied as colour weight; a zero mix leaves the hue irrelevant.
    const mixA = now[1];
    const mixB = next[1];
    const mix = mixA + (mixB - mixA) * blend;
    u.seasonColour.value.copy(
      mix > 0
        ? a
            .multiplyScalar(mixA * (1 - blend))
            .add(b.multiplyScalar(mixB * blend))
            .multiplyScalar(1 / mix)
        : a,
    );
    u.seasonMix.value = mix;

    u.deepSnow.value = sky.bad === 'hard-winter' ? setIn(sky) * (1 - smooth(0.85, 1, sky.through)) : 0;

    // Snow: grows through winter from the north, melts early in spring.
    let snow = 0;
    if (sky.bad === 'hard-winter')
      // Sooner, and further south than any usual winter's; spring starts as ever.
      snow = Math.min(0.25 + 1.05 * setIn(sky), 1.3 - 0.85 * smooth(0.85, 1, sky.through));
    else if (sky.season === 'winter')
      snow = Math.min(0.25 + 0.75 * smooth(0, 0.5, sky.through), 1 - 0.55 * smooth(0.8, 1, sky.through));
    else if (sky.season === 'spring') snow = 0.45 * (1 - smooth(0, 0.2, sky.through));
    else if (sky.season === 'autumn') snow = 0.2 * smooth(0.85, 1, sky.through);
    u.snowCover.value = snow;
  }

  /**
   * Shadows cover the ground in view and no more: `halfW` and `halfD` are half
   * its width and depth in world units, round the sun's target. The shadow map
   * is fitted to that rectangle as the sun sees it (a point and anything that
   * shades it share the same spot there, so casters outside the view are kept).
   * `relief` covers hills above and below the target. Far out shadows would be
   * too coarse to help, so they switch off.
   */
  fitShadows(halfW: number, halfD: number, on: boolean): void {
    this.sun.castShadow = on;
    if (!on) return;
    const t = this.sun.target.position;
    const f = this.forward.copy(t).sub(this.sun.position).normalize();
    const right = this.right.crossVectors(f, UP).normalize();
    const up = this.up.crossVectors(right, f);
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const dx of [-halfW, halfW])
      for (const dz of [-halfD, halfD])
        for (const dy of [-SHADOW_RELIEF, SHADOW_RELIEF]) {
          const p = this.corner.set(dx, dy, dz);
          const x = p.dot(right);
          const y = p.dot(up);
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
        }
    const cam = this.sun.shadow.camera;
    cam.left = x0 - SHADOW_MARGIN;
    cam.right = x1 + SHADOW_MARGIN;
    cam.bottom = y0 - SHADOW_MARGIN;
    cam.top = y1 + SHADOW_MARGIN;
    cam.near = 1;
    cam.far = 600;
    cam.updateProjectionMatrix();
  }

  /** Which art season (summer, autumn, winter models) fits this sky. */
  static artSeason(sky: Sky): string {
    if (sky.season === 'winter') return 'winter';
    if (sky.season === 'spring') return 'summer';
    return sky.season;
  }

  dispose(): void {
    this.scene.remove(this.hemi, this.sun, this.sun.target);
  }
}
