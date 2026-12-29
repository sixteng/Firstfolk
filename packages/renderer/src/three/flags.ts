import { offsetToWorld } from '@game/world';
import * as THREE from 'three/webgpu';
import type { FrameBuilding } from '../renderer';
import { ownerColour } from './borders';

/** Where a flag stands beside its building: on the camera's side, clear of the usual door. */
const BESIDE = { x: 0.95, z: 0.75 };
const HEIGHT = 2.1;
const CLOTH = { width: 0.85, height: 0.5 };

/** The pennant a soldier carries on their back: its pole's height above the ground, and its cloth. */
const PENNANT = { pole: 1.75, from: 0.55, back: 0.2, width: 0.46, height: 0.27 };

/** A pennant in their owner's colour on the back of every soldier that isn't the player's. Laid anew every frame. */
export class Pennants {
  private room = 0;
  private n = 0;
  private poles: THREE.InstancedMesh | null = null;
  private cloths: THREE.InstancedMesh | null = null;
  private readonly pole = new THREE.CylinderGeometry(0.018, 0.018, PENNANT.pole - PENNANT.from, 5).translate(
    0,
    (PENNANT.pole + PENNANT.from) / 2,
    -PENNANT.back,
  );
  private readonly cloth = new THREE.BoxGeometry(PENNANT.width, PENNANT.height, 0.03).translate(
    PENNANT.width / 2,
    PENNANT.pole - PENNANT.height / 2,
    -PENNANT.back,
  );
  private readonly wood = new THREE.MeshStandardNodeMaterial({ color: 0x5a4030, roughness: 1, metalness: 0 });
  private readonly dyed = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
  private readonly at = new THREE.Matrix4();
  private readonly colour = new THREE.Color();

  constructor(private readonly scene: THREE.Scene) {}

  begin(): void {
    this.n = 0;
  }

  add(x: number, y: number, z: number, yaw: number, owner: number): void {
    if (this.n === this.room) this.grow();
    this.at.makeRotationY(yaw).setPosition(x, y, z);
    this.poles!.setMatrixAt(this.n, this.at);
    this.cloths!.setMatrixAt(this.n, this.at);
    this.cloths!.setColorAt(this.n, this.colour.setHex(ownerColour(owner)));
    this.n++;
  }

  end(): void {
    for (const m of [this.poles, this.cloths]) {
      if (!m) continue;
      m.count = this.n;
      m.visible = this.n > 0;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  private grow(): void {
    const [poles, cloths] = [this.poles, this.cloths];
    this.room = this.room * 2 || 32;
    this.poles = new THREE.InstancedMesh(this.pole, this.wood, this.room);
    this.cloths = new THREE.InstancedMesh(this.cloth, this.dyed, this.room);
    this.cloths.setColorAt(0, this.colour);
    if (poles && cloths) {
      this.poles.instanceMatrix.array.set(poles.instanceMatrix.array);
      this.cloths.instanceMatrix.array.set(cloths.instanceMatrix.array);
      this.cloths.instanceColor!.array.set(cloths.instanceColor!.array);
    }
    for (const m of [this.poles, this.cloths]) {
      m.frustumCulled = false;
      m.castShadow = true;
      this.scene.add(m);
    }
    this.drop(poles, cloths);
  }

  private drop(...meshes: (THREE.InstancedMesh | null)[]): void {
    for (const m of meshes) {
      if (!m) continue;
      this.scene.remove(m);
      m.dispose();
    }
  }

  dispose(): void {
    this.drop(this.poles, this.cloths);
    for (const x of [this.pole, this.cloth, this.wood, this.dyed]) x.dispose();
  }
}

/** A flag in their owner's colour beside every building that isn't the player's, so it is plain whose it is. */
export class Flags {
  private flagged: readonly FrameBuilding[] = [];
  private key = '';
  /** The ground they were planted on: planted again when chunks arrive or land is levelled. */
  private ground = -1;
  private room = 0;
  private poles: THREE.InstancedMesh | null = null;
  private cloths: THREE.InstancedMesh | null = null;
  private readonly pole = new THREE.CylinderGeometry(0.035, 0.045, HEIGHT, 6).translate(0, HEIGHT / 2, 0);
  private readonly cloth = new THREE.BoxGeometry(CLOTH.width, CLOTH.height, 0.04).translate(
    CLOTH.width / 2,
    HEIGHT - CLOTH.height / 2 - 0.05,
    0,
  );
  private readonly wood = new THREE.MeshStandardNodeMaterial({ color: 0x5a4030, roughness: 1, metalness: 0 });
  private readonly dyed = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });

  constructor(
    private readonly scene: THREE.Scene,
    private readonly groundAt: (x: number, z: number) => number,
  ) {}

  set(buildings: readonly FrameBuilding[]): void {
    const flagged = buildings.filter((b) => (b.owner ?? 1) > 1);
    const key = flagged.map((b) => `${b.owner}:${b.col},${b.row}`).join(';');
    if (key === this.key) return;
    this.key = key;
    this.flagged = flagged;
    this.ground = -1;
  }

  draw(visible: boolean, groundVersion: number): void {
    const n = this.flagged.length;
    if (n > this.room) {
      this.clear();
      this.room = n + 16;
      this.poles = new THREE.InstancedMesh(this.pole, this.wood, this.room);
      this.cloths = new THREE.InstancedMesh(this.cloth, this.dyed, this.room);
      for (const m of [this.poles, this.cloths]) {
        m.frustumCulled = false;
        m.castShadow = true;
        this.scene.add(m);
      }
      this.ground = -1;
    }
    const { poles, cloths } = this;
    if (!poles || !cloths) return;
    poles.visible = cloths.visible = visible && n > 0;
    if (!poles.visible || this.ground === groundVersion) return;
    this.ground = groundVersion;
    const at = new THREE.Matrix4();
    const colour = new THREE.Color();
    this.flagged.forEach((b, i) => {
      const p = offsetToWorld(b.col, b.row);
      const x = p.x + BESIDE.x;
      const z = p.y + BESIDE.z;
      at.makeTranslation(x, this.groundAt(x, z), z);
      poles.setMatrixAt(i, at);
      cloths.setMatrixAt(i, at);
      cloths.setColorAt(i, colour.setHex(ownerColour(b.owner!)));
    });
    poles.count = cloths.count = n;
    poles.instanceMatrix.needsUpdate = cloths.instanceMatrix.needsUpdate = true;
    if (cloths.instanceColor) cloths.instanceColor.needsUpdate = true;
  }

  private clear(): void {
    for (const m of [this.poles, this.cloths]) {
      if (!m) continue;
      this.scene.remove(m);
      m.dispose();
    }
    this.poles = this.cloths = null;
  }

  dispose(): void {
    this.clear();
    for (const x of [this.pole, this.cloth, this.wood, this.dyed]) x.dispose();
  }
}
