import {
  abs,
  cameraPosition,
  clamp,
  cos,
  cross,
  float,
  floor,
  Fn,
  fract,
  If,
  instanceIndex,
  length,
  mix,
  mx_noise_float,
  normalize,
  positionGeometry,
  positionWorld,
  sin,
  smoothstep,
  varying,
  vec2,
  vec3,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { hash11 } from './materials';
import { sharedUniform } from './uniforms';

/** Uniforms the weather sets, read by the materials and by the falling rain, snow and leaves. */
export function weatherUniforms() {
  return {
    wet: sharedUniform(0),
    /** 0..1: rain falling now, for ripples in puddles and water. */
    rain: sharedUniform(0),
    freshSnow: sharedUniform(0),
    /** 1: snow lies thick on roofs and shores freeze in the winter snow; 0 leaves them as they are. */
    frost: sharedUniform(0),
    fog: sharedUniform(0),
    /** Height below which fog lies, in world units. */
    fogLow: sharedUniform(0),
    fogColour: sharedUniform(new THREE.Color(0xdfe6ea)),
    /** The sky's colour, for puddles. */
    sky: sharedUniform(new THREE.Color(0xa9cfe6)),
    clouds: sharedUniform(0),
    /** Seconds of wind so far, faster in a storm: cloud shadows and gusts move with it. */
    drift: sharedUniform(0),
    /** 0..1: how far trees and grass lean and sway. */
    sway: sharedUniform(0),
    /** Fine detail (ripples, puddles) fades as the view zooms out: 1 near, 0 far. */
    near: sharedUniform(1),
    seconds: sharedUniform(0),
  };
}
export type WeatherUniforms = ReturnType<typeof weatherUniforms>;

/** The way the wind blows over the ground: the same as chimney smoke. */
const WIND = vec2(0.915, -0.403);

/** Share of the sun's light at a spot: soft cloud shadows drifting with the wind. */
export const cloudShade = (w: WeatherUniforms): Node<'float'> =>
  Fn(() => {
    const share = float(1).toVar();
    If(w.clouds.greaterThan(0), () => {
      const p = positionWorld.xz.mul(0.042).sub(WIND.mul(w.drift.mul(0.05)));
      const n = mx_noise_float(p).add(mx_noise_float(p.mul(2.3).add(7.1)).mul(0.35));
      share.subAssign(smoothstep(-0.02, 0.2, n).mul(w.clouds).mul(0.92));
    });
    return share;
  })();

/** Fog in low ground, in drifting banks: treetops and roofs stand out of it. */
export const valleyFog = (w: WeatherUniforms): Node<'float'> =>
  Fn(() => {
    const amount = float(0).toVar();
    If(w.fog.greaterThan(0), () => {
      const p = positionWorld.xz.mul(0.05).sub(WIND.mul(w.drift.mul(0.05)));
      const bank = mx_noise_float(p).add(mx_noise_float(p.mul(2.7)).mul(0.4));
      const top = w.fogLow.add(2.6).add(bank.mul(2.2));
      const depth = smoothstep(0, 3.2, top.sub(positionWorld.y));
      amount.assign(clamp(depth.mul(float(0.5).add(bank.mul(0.45))), 0, 0.56).mul(w.fog));
    });
    return amount;
  })();

/** Rings spreading where raindrops land, on puddles and open water. */
export const rainRings = (w: WeatherUniforms): Node<'float'> => {
  const strength = w.rain.mul(w.near);
  const layer = (scale: number, shift: number) => {
    const p = positionWorld.xz.mul(scale).add(shift);
    const cell = floor(p);
    const seed = hash11(cell.x.mul(1.7).add(cell.y.mul(9.13)).add(shift));
    const beat = w.seconds.mul(1.3).add(seed.mul(7));
    const t = fract(beat);
    // Each drop lands somewhere else in its cell.
    const jump = hash11(floor(beat).mul(0.37).add(seed.mul(31)));
    const at = vec2(jump, hash11(jump.mul(5.3)))
      .mul(0.5)
      .sub(0.25);
    const d = length(fract(p).sub(0.5).sub(at));
    const ring = smoothstep(0.07, 0, abs(d.sub(t.mul(0.25))));
    return ring.mul(float(1).sub(t));
  };
  return Fn(() => {
    const rings = float(0).toVar();
    If(strength.greaterThan(0), () => {
      rings.assign(layer(1.9, 0).add(layer(2.7, 3.7)).mul(strength));
    });
    return rings;
  })();
};

/** How far a plant bends, at a height above its foot, standing at `at`: gusts cross the land. */
export const windSway = (w: WeatherUniforms, at: Node<'vec2'>, height: Node<'float'>): Node<'vec3'> => {
  const along = at.dot(WIND);
  const gust = sin(w.drift.mul(1.6).sub(along.mul(0.22)))
    .mul(0.5)
    .add(0.5);
  const shiver = sin(w.drift.mul(5.2).add(at.x.mul(3.1)).add(at.y.mul(2.3)));
  const bend = float(0.25).add(gust.mul(0.75)).add(shiver.mul(0.22));
  const reach = bend.mul(w.sway).mul(height.mul(height)).mul(0.045);
  return vec3(reach.mul(WIND.x), 0, reach.mul(WIND.y));
};

/** Standing corn is limber: it bends in waves that run over the field, stubble and furrows hardly. */
export const cropSway = (w: WeatherUniforms, at: Node<'vec2'>, height: Node<'float'>): Node<'vec3'> => {
  const wave = sin(
    w.drift
      .mul(2.4)
      .sub(at.dot(WIND).mul(1.7))
      .add(sin(at.y.mul(0.9)).mul(0.8)),
  );
  const reach = wave
    .mul(0.6)
    .add(0.4)
    .mul(w.sway)
    .mul(smoothstep(0.08, 0.5, height))
    .mul(0.09);
  return vec3(reach.mul(WIND.x), 0, reach.mul(WIND.y));
};

type Kind = 'rain' | 'snow' | 'leaf';
const COUNT: Record<Kind, number> = { rain: 2600, snow: 2400, leaf: 70 };

/** The view, for what falls through it. */
export interface FallView {
  target: THREE.Vector3;
  /** Half the ground in view, in world units. */
  hx: number;
  hz: number;
  /** World units per canvas pixel. */
  pixel: number;
}

/**
 * Rain, snow or leaves falling through the view: one draw call each, moved by
 * the graphics card alone. They keep their place over the land when the view
 * pans, and their size on the screen when it zooms.
 */
class Falling {
  readonly amount = sharedUniform(0);
  private readonly mesh: THREE.Mesh;
  private readonly centre = sharedUniform(new THREE.Vector3());
  private readonly size = sharedUniform(new THREE.Vector3(1, 1, 1));
  private readonly pixel = sharedUniform(0.05);

  constructor(
    private readonly scene: THREE.Scene,
    kind: Kind,
    w: WeatherUniforms,
    night: Node<'float'>,
  ) {
    const plane = new THREE.PlaneGeometry(2, 2);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', plane.getAttribute('position'));
    g.setIndex(plane.getIndex());
    g.instanceCount = COUNT[kind];

    const m = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    m.fog = false;
    const id = float(instanceIndex);
    const a = hash11(id.mul(0.613).add(0.17));
    const b = hash11(id.mul(0.377).add(0.71));
    const c = hash11(id.mul(0.119).add(0.43));
    // Falls from the top of the box to its floor, sideways with the wind, then again from the top.
    const speed = kind === 'rain' ? 1.5 : kind === 'snow' ? 0.13 : 0.1;
    const lean = kind === 'rain' ? 0.28 : 0.5;
    const phase = fract(w.seconds.mul(speed).mul(c.mul(0.4).add(0.8)).add(c.mul(13)));
    const height = this.size.y;
    const wander =
      kind === 'rain'
        ? vec2(0, 0)
        : vec2(sin(w.seconds.mul(0.9).add(a.mul(40))), cos(w.seconds.mul(0.7).add(b.mul(40))))
            .mul(this.pixel)
            .mul(kind === 'leaf' ? 26 : 12);
    const ground = vec2(a, b)
      .mul(this.size.xz)
      .add(WIND.mul(phase.mul(height).mul(lean)))
      .add(wander)
      .sub(this.centre.xz);
    // Wrapped round the view's centre, so a drop stays over its spot of land as the view pans.
    const wrapped = fract(ground.div(this.size.xz)).sub(0.5).mul(this.size.xz);
    const at = vec3(
      this.centre.x.add(wrapped.x),
      this.centre.y.add(float(0.75).sub(phase).mul(height)),
      this.centre.z.add(wrapped.y),
    );
    const toCamera = normalize(cameraPosition.sub(this.centre));
    const q = positionGeometry.xy;
    const near = c.mul(0.6).add(0.7);
    if (kind === 'rain') {
      const fall = normalize(vec3(WIND.x.mul(lean), -1, WIND.y.mul(lean)));
      const side = normalize(cross(fall, toCamera));
      m.positionNode = at
        .add(fall.mul(q.y.mul(this.pixel).mul(15).mul(near)))
        .add(side.mul(q.x.mul(this.pixel).mul(0.75)));
    } else {
      const right = vec3(1, 0, 0);
      const up = normalize(cross(toCamera, right));
      const px = this.pixel.mul(near).mul(kind === 'leaf' ? 5.5 : 2.5);
      if (kind === 'leaf') {
        // Leaves tumble: they turn in the view, and flip by growing narrow and wide.
        const turn = w.seconds.mul(1.1).add(a.mul(30));
        const flip = sin(w.seconds.mul(2.3).add(b.mul(30)));
        const x = q.x.mul(flip);
        const y = q.y.mul(0.6);
        m.positionNode = at
          .add(
            right.mul(
              x
                .mul(cos(turn))
                .sub(y.mul(sin(turn)))
                .mul(px),
            ),
          )
          .add(
            up.mul(
              x
                .mul(sin(turn))
                .add(y.mul(cos(turn)))
                .mul(px),
            ),
          );
      } else m.positionNode = at.add(right.mul(q.x.mul(px))).add(up.mul(q.y.mul(px)));
    }
    // Fewer fall when it falls lightly; all fade in at the top and out at the bottom.
    const order = hash11(id.mul(0.271).add(0.29));
    const falls = smoothstep(0, 0.08, this.amount.sub(order.mul(0.92)));
    const ends = smoothstep(0, 0.1, phase).mul(smoothstep(1, 0.88, phase));
    const shown = varying(falls.mul(ends));
    const dim = float(1).sub(night.mul(0.55));
    const look = varying(b);
    m.colorNode = Fn(() => {
      if (kind === 'rain') return vec3(0.72, 0.82, 0.92).mul(dim);
      if (kind === 'snow') return vec3(1, 1, 1).mul(dim);
      return mix(vec3(0.42, 0.1, 0.02), vec3(0.55, 0.27, 0.03), look).mul(dim);
    })();
    const r = length(q);
    const shape =
      kind === 'rain'
        ? float(1).sub(abs(q.y)).mul(0.5)
        : kind === 'snow'
          ? smoothstep(1, 0.35, r).mul(0.9)
          : smoothstep(1, 0.8, r);
    m.opacityNode = shape.mul(shown);

    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 10;
    scene.add(this.mesh);
  }

  update(amount: number, view: FallView): void {
    this.amount.value = amount;
    this.mesh.visible = amount > 0.001;
    if (!this.mesh.visible) return;
    this.centre.value.copy(view.target);
    // A little more ground than the view, as what falls stands above it.
    this.size.value.set(view.hx * 2.2, view.hz * 0.8, view.hz * 2.6);
    this.pixel.value = view.pixel;
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** Everything that falls from the sky. */
export class Precipitation {
  private readonly rain: Falling;
  private readonly snow: Falling;
  private readonly leaves: Falling;

  constructor(scene: THREE.Scene, w: WeatherUniforms, night: Node<'float'>) {
    this.rain = new Falling(scene, 'rain', w, night);
    this.snow = new Falling(scene, 'snow', w, night);
    this.leaves = new Falling(scene, 'leaf', w, night);
  }

  update(rain: number, snow: number, leaves: number, view: FallView): void {
    this.rain.update(rain, view);
    this.snow.update(snow, view);
    this.leaves.update(leaves, view);
  }

  dispose(): void {
    this.rain.dispose();
    this.snow.dispose();
    this.leaves.dispose();
  }
}
