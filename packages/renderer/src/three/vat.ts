import {
  attribute,
  cos,
  float,
  Fn,
  int,
  ivec2,
  mix,
  mx_noise_float,
  positionLocal,
  positionWorld,
  sin,
  textureLoad,
  transformNormalToView,
  varying,
  vec3,
  vec4,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { CATALOG_PREFIX } from '../assets';
import { fetchModel } from './fetchModel';
import { parseGlb } from './glb';
import type { SharedUniforms } from './materials';

/** One animation clip of the bake: a run of texture rows. */
export interface VatClip {
  name: string;
  firstRow: number;
  frames: number;
  fps: number;
  loop: boolean;
  /** Walk clips: world units covered per loop, so feet don't slide. */
  unitsPerLoop?: number;
}

/** The bake's description (vat.json), as the art pipeline writes it. */
interface VatJson {
  clips: VatClip[];
  variants: {
    variant: number;
    vertexCount: number;
    rows: number;
    pos: string;
    nrm: string;
    /** Per socket, per row: px, py, pz, qx, qy, qz, qw. */
    sockets: Record<string, number[][]>;
  }[];
}

export interface VatVariant {
  /** The settler's mesh, indexed, with `vid` (its column in the textures). */
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardNodeMaterial;
  sockets: Record<string, number[][]>;
}

/** Where in the bake a settler is: two rows and the blend between them. */
export interface VatFrame {
  row0: number;
  row1: number;
  frac: number;
}

/**
 * The settler as vertex animation textures: every frame of every clip is a
 * row of vertex positions (and normals) in a half-float texture, so thousands
 * of settlers animate on the GPU in one draw per variant. Per instance, `inst`
 * holds the two rows to blend, the blend, and the settler's turn about y.
 */
export function vatMaterial(
  u: SharedUniforms,
  pos: THREE.DataTexture,
  nrm: THREE.DataTexture,
  /** The scale the instances are drawn at, so the animated offsets grow with them. */
  scale: number,
): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0 });
  const inst = attribute('inst', 'vec4');
  const vid = int(attribute('vid', 'float'));
  const rest = attribute('position', 'vec3');
  const c = cos(inst.w);
  const s = sin(inst.w);
  const turn = (v: Node<'vec3'>) => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
  const at = (tex: THREE.DataTexture) =>
    mix(textureLoad(tex, ivec2(vid, int(inst.x))).xyz, textureLoad(tex, ivec2(vid, int(inst.y))).xyz, inst.z);
  // The instance matrix has already placed the rest pose: move each vertex by its animated offset.
  m.positionNode = positionLocal.add(turn(at(pos).sub(rest)).mul(scale));
  m.normalNode = varying(transformNormalToView(turn(at(nrm))));
  const colour = attribute('color', 'vec3');
  m.colorNode = Fn(() => {
    const grain = float(1).add(mx_noise_float(positionWorld.mul(28)).mul(0.05));
    // Settlers stay readable at night: a touch of their own colour lifts them off the ground.
    return vec4(colour.mul(grain).mul(float(1).add(u.night.mul(0.15))), 1);
  })();
  return m;
}

function halfTexture(data: ArrayBuffer, width: number, height: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(
    new Uint16Array(data),
    width,
    height,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

async function fetchBuffer(url: string | null, what: string): Promise<ArrayBuffer> {
  if (!url) throw new Error(`${what} (missing)`);
  try {
    return await fetchModel(url);
  } catch (error) {
    throw new Error(`${what} (${error instanceof Error ? error.message : String(error)})`, { cause: error });
  }
}

/** The rows of a clip `phase` loops in (see VatSettler.frame). */
export function clipFrame(clip: VatClip, phase: number, out: VatFrame): VatFrame {
  const last = clip.frames - 1;
  const f = clip.loop ? (phase - Math.floor(phase)) * clip.frames : Math.min(1, Math.max(0, phase)) * last;
  const i = Math.floor(f);
  out.row0 = clip.firstRow + i;
  out.row1 = clip.firstRow + (clip.loop ? (i + 1) % clip.frames : Math.min(last, i + 1));
  out.frac = f - i;
  return out;
}

/** The animated settler: its clips and its variants, ready to draw. */
export class VatSettler {
  private constructor(
    readonly clips: Map<string, VatClip>,
    readonly variants: VatVariant[],
    private readonly textures: THREE.DataTexture[],
  ) {}

  /** Load the bake at `path` (a catalog path to vat.json) and its variants' models and textures. */
  static async load(
    path: string,
    url: (file: string) => string | null,
    uniforms: SharedUniforms,
    scale: number,
  ): Promise<VatSettler> {
    const json = JSON.parse(new TextDecoder().decode(await fetchBuffer(url(path), path))) as VatJson;
    const dir = path.replace(/[^/]*$/, '');
    const textures: THREE.DataTexture[] = [];
    const variants = await Promise.all(
      json.variants.map(async (v) => {
        const [glb, pos, nrm] = await Promise.all([
          fetchBuffer(url(`${dir}v${v.variant}.glb`), `${dir}v${v.variant}.glb`),
          fetchBuffer(url(CATALOG_PREFIX + v.pos), v.pos),
          fetchBuffer(url(CATALOG_PREFIX + v.nrm), v.nrm),
        ]);
        const prim = parseGlb(glb)[0];
        if (!prim?.vid) throw new Error(`${dir}v${v.variant}.glb has no _VID attribute`);
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(prim.positions, 3));
        g.setAttribute(
          'normal',
          new THREE.BufferAttribute(prim.normals ?? new Float32Array(prim.positions.length), 3),
        );
        g.setAttribute(
          'color',
          new THREE.BufferAttribute(prim.colours ?? new Float32Array(prim.positions.length).fill(0.8), 3),
        );
        // The bake's texture column is the glTF vertex index (art/tools/vat.py), not _VID: _VID only
        // maps the exported vertices back to the procedural body inside the bake.
        const column = new Float32Array(prim.positions.length / 3);
        for (let i = 0; i < column.length; i++) column[i] = i;
        g.setAttribute('vid', new THREE.BufferAttribute(column, 1));
        if (prim.indices) g.setIndex(new THREE.BufferAttribute(prim.indices, 1));
        g.computeBoundingSphere();
        const posTex = halfTexture(pos, v.vertexCount, v.rows);
        const nrmTex = halfTexture(nrm, v.vertexCount, v.rows);
        textures.push(posTex, nrmTex);
        return { geometry: g, material: vatMaterial(uniforms, posTex, nrmTex, scale), sockets: v.sockets };
      }),
    );
    return new VatSettler(new Map(json.clips.map((c) => [c.name, c])), variants, textures);
  }

  /**
   * The rows to show for a clip, `phase` loops in (any real; the fraction is
   * what counts). A one-off clip plays once from 0 to 1 and holds its last row.
   */
  frame(clipName: string, phase: number, out: VatFrame = { row0: 0, row1: 0, frac: 0 }): VatFrame {
    const clip = this.clips.get(clipName) ?? this.clips.get('idle') ?? [...this.clips.values()][0]!;
    return clipFrame(clip, phase, out);
  }

  /**
   * A socket's place on a settler (variant, frame) as a matrix in the
   * settler's own space, or false if the variant has no such socket.
   */
  socket(variant: number, name: string, frame: VatFrame, out: THREE.Matrix4): boolean {
    const rows = this.variants[variant % this.variants.length]!.sockets[name];
    const a = rows?.[frame.row0];
    const b = rows?.[frame.row1];
    if (!a || !b) return false;
    const t = frame.frac;
    const lerp = (k: number) => a[k]! + (b[k]! - a[k]!) * t;
    // Quaternions: blend the short way round.
    const sign = a[3]! * b[3]! + a[4]! * b[4]! + a[5]! * b[5]! + a[6]! * b[6]! < 0 ? -1 : 1;
    const q = (k: number) => a[k]! + (b[k]! * sign - a[k]!) * t;
    quat.set(q(3), q(4), q(5), q(6)).normalize();
    out.compose(vec.set(lerp(0), lerp(1), lerp(2)), quat, one);
    return true;
  }

  /** Just where a socket is (no turn), in the settler's own space: cheaper, for lanterns. */
  socketPoint(
    variant: number,
    name: string,
    frame: VatFrame,
    out: { x: number; y: number; z: number },
  ): boolean {
    const rows = this.variants[variant % this.variants.length]!.sockets[name];
    const a = rows?.[frame.row0];
    const b = rows?.[frame.row1];
    if (!a || !b) return false;
    const t = frame.frac;
    out.x = a[0]! + (b[0]! - a[0]!) * t;
    out.y = a[1]! + (b[1]! - a[1]!) * t;
    out.z = a[2]! + (b[2]! - a[2]!) * t;
    return true;
  }

  /** How long a clip's loop lasts in seconds, and how far a walk clip goes per loop. */
  loop(clipName: string): { seconds: number; units: number } {
    const clip = this.clips.get(clipName);
    if (!clip) return { seconds: 1, units: 0.25 };
    return { seconds: clip.frames / clip.fps, units: clip.unitsPerLoop ?? 0 };
  }

  dispose(): void {
    for (const v of this.variants) {
      v.geometry.dispose();
      v.material.dispose();
    }
    for (const t of this.textures) t.dispose();
  }
}

const quat = new THREE.Quaternion();
const vec = new THREE.Vector3();
const one = new THREE.Vector3(1, 1, 1);
