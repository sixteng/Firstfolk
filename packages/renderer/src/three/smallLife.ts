import {
  attribute,
  cos,
  float,
  floor,
  Fn,
  fract,
  instanceIndex,
  length,
  mix,
  normalize,
  positionGeometry,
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

const FLOCKS = 9;
const FLOCK_BIRDS = 6;
/** Birds fly over a square of land this wide, in world units, that goes with the view. */
const BIRD_RANGE = 170;
const BIRD_SPEED = 4.5;

/**
 * Small flocks crossing the land: one draw call, moved by the graphics card
 * alone. They fly on over their own patch of land while the view pans.
 */
export class Birds {
  private readonly mesh: THREE.Mesh;
  private readonly amount = sharedUniform(0);
  private readonly centre = sharedUniform(new THREE.Vector3());

  constructor(
    private readonly scene: THREE.Scene,
    seconds: Node<'float'>,
    night: Node<'float'>,
  ) {
    const g = new THREE.InstancedBufferGeometry();
    // Seen from above, nose along z: a slim body, and a wing on each side in two parts, so it folds as it beats.
    // prettier-ignore
    const points = [
      0, 0, 0.42,  -0.07, 0, 0,  0.07, 0, 0,  0, 0, -0.42,
      0.06, 0, 0.14,  0.06, 0, -0.14,  0.36, 0, 0.17,  0.36, 0, -0.1,  0.72, 0, -0.08,
      -0.06, 0, 0.14,  -0.06, 0, -0.14,  -0.36, 0, 0.17,  -0.36, 0, -0.1,  -0.72, 0, -0.08,
    ];
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    g.setIndex([0, 1, 2, 1, 3, 2, 4, 5, 6, 5, 7, 6, 6, 7, 8, 9, 11, 10, 10, 11, 12, 11, 13, 12]);
    g.instanceCount = FLOCKS * FLOCK_BIRDS;

    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    m.fog = false;
    const id = float(instanceIndex);
    const flock = floor(id.div(FLOCK_BIRDS));
    const roll = (of: Node<'float'>, k: number) => hash11(of.mul(0.317).add(k));
    // A flock flies one way, swinging slowly from side to side.
    const angle = roll(flock, 0.11).mul(Math.PI * 2);
    const ahead = vec2(sin(angle), cos(angle));
    const aside = vec2(ahead.y, ahead.x.negate());
    const turn = seconds.mul(0.22).add(roll(flock, 0.37).mul(20));
    const way = normalize(ahead.mul(BIRD_SPEED).add(aside.mul(cos(turn).mul(7 * 0.22))));
    const gone = ahead.mul(seconds.mul(BIRD_SPEED)).add(aside.mul(sin(turn).mul(7)));
    const from = vec2(roll(flock, 0.53), roll(flock, 0.79)).mul(BIRD_RANGE);
    const place = fract(from.add(gone).sub(this.centre.xz).div(BIRD_RANGE)).sub(0.5).mul(BIRD_RANGE);
    // Birds of a flock keep loosely together, each drifting a little.
    const own = vec2(roll(id, 0.23), roll(id, 0.61)).sub(0.5).mul(vec2(6.5, 6.5));
    const drift = vec2(sin(seconds.mul(0.6).add(id.mul(1.7))), cos(seconds.mul(0.5).add(id.mul(2.9)))).mul(
      0.5,
    );

    // They beat their wings for a while, then glide.
    const beat = smoothstep(-0.3, 0.4, sin(seconds.mul(0.8).add(roll(id, 0.83).mul(6.28))));
    const flap = sin(seconds.mul(11).add(roll(id, 0.47).mul(6.28)))
      .mul(beat)
      .mul(0.65)
      .add(0.15);
    const p = positionGeometry;
    const reach = p.x.abs();
    const lift = reach.mul(flap);
    // Fewer flocks when there is less to live from, each growing in rather than popping up.
    const here = smoothstep(0, 0.1, this.amount.sub(flock.add(0.5).div(FLOCKS).mul(0.9)));
    const size = roll(id, 0.19).mul(0.25).add(0.8).mul(here);
    const x = p.x.mul(size);
    const z = p.z.mul(size);
    m.positionNode = vec3(
      this.centre.x.add(place.x).add(own.x).add(drift.x).add(way.y.mul(x)).add(way.x.mul(z)),
      this.centre.y.add(roll(id, 0.71).mul(1.6)).add(lift.mul(size)),
      this.centre.z.add(place.y).add(own.y).add(drift.y).sub(way.x.mul(x)).add(way.y.mul(z)),
    );
    // Some flocks are pale gulls with dark wing tips, some dark rooks.
    const pale = varying(smoothstep(0.45, 0.46, roll(flock, 0.97)));
    const tip = varying(smoothstep(0.4, 0.72, reach));
    const shade = varying(lift.mul(p.x.sign()).mul(0.35).add(0.9));
    m.colorNode = Fn(() => {
      const gull = mix(vec3(0.82, 0.83, 0.82), vec3(0.2, 0.21, 0.23), tip.mul(0.8));
      const rook = vec3(0.045, 0.045, 0.055);
      return mix(rook, gull, pale)
        .mul(shade)
        .mul(float(1).sub(night.mul(0.7)));
    })();
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** `amount` 0..1: how many flocks are about. `centre`: the middle of the view, at the height they fly. */
  update(amount: number, x: number, y: number, z: number): void {
    this.amount.value = amount;
    this.mesh.visible = amount > 0.01;
    this.centre.value.set(x, y, z);
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

export const MAX_FIREFLIES = 500;

/** Glowing dots that wander over the spots they are given and slowly light up and go dark. */
export class Fireflies {
  /** x, y, z of each one's spot on the ground. Fill it, then call `placed`. */
  readonly spots = new Float32Array(MAX_FIREFLIES * 3);
  private readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly attribute = new THREE.InstancedBufferAttribute(this.spots, 3);
  private readonly amount = sharedUniform(0);
  private readonly pixel = sharedUniform(0.05);

  constructor(
    private readonly scene: THREE.Scene,
    seconds: Node<'float'>,
  ) {
    const plane = new THREE.PlaneGeometry(2, 2);
    this.geometry.setAttribute('position', plane.getAttribute('position'));
    this.geometry.setIndex(plane.getIndex());
    this.geometry.setAttribute('spot', this.attribute);
    this.geometry.instanceCount = 0;

    const m = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    m.fog = false;
    const spot = attribute('spot', 'vec3');
    // By place, not by number: each stays itself when the list is filled again.
    const a = hash11(spot.x.mul(0.73).add(spot.z.mul(0.19)));
    const b = hash11(a.mul(7.7).add(0.31));
    const t = seconds.mul(b.mul(0.3).add(0.35)).add(a.mul(50));
    const at = spot.add(
      vec3(
        sin(t)
          .add(sin(t.mul(2.3)))
          .mul(0.5),
        sin(t.mul(1.7).add(b.mul(9)))
          .mul(0.25)
          .add(b.mul(0.5))
          .add(0.55),
        cos(t.mul(0.8))
          .add(sin(t.mul(1.9).add(2)))
          .mul(0.5),
      ),
    );
    const q = positionGeometry.xy;
    // Flat to the screen near enough: the camera looks down at about 45 degrees from the south.
    const size = this.pixel.mul(5.5);
    m.positionNode = at.add(vec3(q.x, q.y.mul(0.7), q.y.mul(-0.7)).mul(size));
    const pulse = smoothstep(0.1, 0.9, sin(seconds.mul(b.mul(0.8).add(0.9)).add(a.mul(40))));
    const r = length(q);
    const core = smoothstep(0.34, 0.12, r);
    const halo = smoothstep(1, 0, r);
    m.colorNode = vec3(0.75, 1, 0.28);
    m.opacityNode = core.add(halo.mul(halo).mul(0.35)).mul(varying(pulse)).mul(this.amount);
    this.mesh = new THREE.Mesh(this.geometry, m);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 9;
    scene.add(this.mesh);
  }

  /** The first `count` spots were filled in. */
  placed(count: number): void {
    this.geometry.instanceCount = count;
    this.attribute.needsUpdate = true;
  }

  /** `amount` 0..1: how bright they are. `pixel`: world units per canvas pixel. */
  update(amount: number, pixel: number): void {
    this.amount.value = amount;
    this.pixel.value = pixel;
    this.mesh.visible = amount > 0.01 && this.geometry.instanceCount > 0;
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
