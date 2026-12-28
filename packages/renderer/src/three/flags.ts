import { offsetToWorld } from '@game/world';
import * as THREE from 'three/webgpu';
import type { FrameBuilding } from '../renderer';
import { ownerColour } from './borders';

/** Where a flag stands beside its building: on the camera's side, clear of the usual door. */
const BESIDE = { x: 0.95, z: 0.75 };
const HEIGHT = 2.1;
const CLOTH = { width: 0.85, height: 0.5 };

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
