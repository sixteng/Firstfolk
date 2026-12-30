import * as THREE from 'three/webgpu';
import {
  artSeasons,
  colourOf,
  modelPath,
  type AssetManifest,
  type GoodSpec,
  type ModelSpec,
  type PlaceholderSpec,
} from '../assets';
import { fetchModel } from './fetchModel';
import { parseGlb, type GlbPrimitive } from './glb';
import { hubMotions } from './life';
import { NEVER, SoupBuilder, soupFromGlb, soupFromStages, type Soup } from './soup';

/** A drawable model: geometry with `stage` and `glow` attributes, shared by every mesh that draws it. */
export interface Model {
  geometry: THREE.BufferGeometry;
  height: number;
  /** False for a placeholder that a real model will replace once it loads. */
  final: boolean;
}

/**
 * The same triangles, with each corner that several of them share stored once
 * and an index to pick them: the graphics card then works out every corner
 * once, not once per triangle. Only corners alike in every attribute are
 * joined, so hard edges and colour borders stay exactly as they were.
 */
export function weld(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const names = Object.keys(g.attributes);
  const from = names.map((n) => g.getAttribute(n) as THREE.BufferAttribute);
  const count = from[0]?.count ?? 0;
  // Compared bit by bit through a plain hash table: this runs while the game draws, on up to 50,000 corners.
  const bits = from.map((a) => {
    const array = a.array as Float32Array;
    return { of: new Uint32Array(array.buffer, array.byteOffset, array.length), size: a.itemSize };
  });
  const same = (i: number, j: number): boolean => {
    for (const { of, size } of bits)
      for (let c = 0; c < size; c++) if (of[i * size + c] !== of[j * size + c]) return false;
    return true;
  };
  const slots = 1 << Math.ceil(Math.log2(Math.max(2, count * 2)));
  /** By hash: a kept corner's number + 1, or 0. */
  const table = new Uint32Array(slots);
  const kept: number[] = [];
  const index = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    let h = 0;
    for (const { of, size } of bits)
      for (let c = 0; c < size; c++) h = Math.imul(h ^ of[i * size + c]!, 0x9e3779b1) ^ (h >>> 15);
    let slot = (h ^ (h >>> 13)) & (slots - 1);
    while (table[slot] !== 0 && !same(kept[table[slot]! - 1]!, i)) slot = (slot + 1) & (slots - 1);
    if (table[slot] === 0) {
      kept.push(i);
      table[slot] = kept.length;
    }
    index[i] = table[slot]! - 1;
  }
  const out = new THREE.BufferGeometry();
  names.forEach((name, k) => {
    const { array, itemSize } = from[k]!;
    const values = new Float32Array(kept.length * itemSize);
    kept.forEach((i, v) => {
      for (let c = 0; c < itemSize; c++) values[v * itemSize + c] = array[i * itemSize + c]!;
    });
    out.setAttribute(name, new THREE.BufferAttribute(values, itemSize));
  });
  out.setIndex(new THREE.BufferAttribute(kept.length < 65536 ? Uint16Array.from(index) : index, 1));
  out.boundingSphere = g.boundingSphere;
  return out;
}

function toGeometry(soup: Soup): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(soup.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(soup.normals, 3));
  g.setAttribute('color', new THREE.BufferAttribute(soup.colours, 3));
  g.setAttribute('stage', new THREE.BufferAttribute(soup.stage, 3));
  g.setAttribute('glow', new THREE.BufferAttribute(soup.glow, 1));
  const vertices = soup.positions.length / 3;
  g.setAttribute('spin', new THREE.BufferAttribute(soup.spin ?? new Float32Array(vertices * 4), 4));
  g.computeBoundingSphere();
  return weld(g);
}

const linear = (hex: number): number[] => {
  const c = new THREE.Color().setHex(hex);
  return [c.r, c.g, c.b];
};

/**
 * A placeholder building: stakes (stage 0), stone plinth (1), corner posts (2),
 * walls with a door (3), a pitched roof (4) and a ridge sign (5). It follows
 * the construction stages like real art, so construction can be seen before
 * the art exists.
 */
function placeholderHouse(manifest: AssetManifest, spec: PlaceholderSpec, scale: number): Soup {
  const [w, h, d] = (spec.size ?? [2.2, 1.2, 1.8]).map((v) => v * scale) as [number, number, number];
  const x = w / 2;
  const z = d / 2;
  const b = new SoupBuilder();
  const stone = linear(colourOf(manifest, 'stone', 0xa29c90));
  const beam = linear(colourOf(manifest, 'beam', 0x5a3b24));
  const plank = linear(colourOf(manifest, 'plank', 0xc08a55));
  const walls = linear(colourOf(manifest, spec.walls ?? 'plaster', 0xefe3c6));
  const roof = linear(colourOf(manifest, spec.roof ?? 'thatch', 0xc99b4d));
  const door = linear(colourOf(manifest, 'door', 0x7a4e2c));
  const plinth = 0.12 * scale;
  const post = 0.09 * scale;
  // 0: stakes at the corners, gone once the walls stand.
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) {
    const cx = sx * (x + 0.1 * scale);
    const cz = sz * (z + 0.1 * scale);
    b.box(
      cx - 0.03 * scale,
      0,
      cz - 0.03 * scale,
      cx + 0.03 * scale,
      0.35 * scale,
      cz + 0.03 * scale,
      plank,
      0,
      3,
    );
  }
  // 0-4: a material pile beside the site that is used up.
  b.box(x + 0.15 * scale, 0, -z, x + 0.55 * scale, 0.3 * scale, -z + 0.7 * scale, plank, 0, 5);
  // 1: plinth.
  b.box(-x - 0.05 * scale, 0, -z - 0.05 * scale, x + 0.05 * scale, plinth, z + 0.05 * scale, stone, 1);
  // 2: corner posts and a top beam.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx = sx * (x - post);
      const cz = sz * (z - post);
      b.box(cx - post, plinth, cz - post, cx + post, plinth + h, cz + post, beam, 2);
    }
  }
  b.box(-x, plinth + h - post, -z, x, plinth + h, -z + post * 2, beam, 2);
  b.box(-x, plinth + h - post, z - post * 2, x, plinth + h, z, beam, 2);
  // 3: walls, slightly inside the posts, and a door on the south side.
  const inset = post * 0.6;
  b.box(-x + inset, plinth, -z + inset, x - inset, plinth + h - post, z - inset, walls, 3);
  b.box(
    -0.18 * scale,
    plinth,
    z - inset,
    0.18 * scale,
    plinth + 0.62 * scale,
    z - inset + 0.02 * scale,
    door,
    3,
  );
  // Windows either side of the door: they light up at night when someone is in.
  const glass = linear(colourOf(manifest, 'window', 0x3a3f4a));
  for (const side of [-1, 1]) {
    const cx = side * Math.min(x * 0.55, 0.55 * scale);
    const wy = plinth + h * 0.45;
    b.box(
      cx - 0.13 * scale,
      wy,
      z - inset,
      cx + 0.13 * scale,
      wy + 0.22 * scale,
      z - inset + 0.025 * scale,
      glass,
      3,
      NEVER,
      1,
    );
  }
  // 4: pitched roof, ridge along x, with overhang.
  const eave = plinth + h;
  const ridge = eave + d * 0.55;
  const o = 0.15 * scale;
  const rc = roof;
  b.quad([-x - o, eave, z + o], [x + o, eave, z + o], [x + o, ridge, 0], [-x - o, ridge, 0], rc, 4, NEVER);
  b.quad([x + o, eave, -z - o], [-x - o, eave, -z - o], [-x - o, ridge, 0], [x + o, ridge, 0], rc, 4, NEVER);
  const gable = [...walls, ...walls, ...walls];
  b.tri([x, eave, z, x, eave, -z, x, ridge, 0], null, gable, 4, NEVER);
  b.tri([-x, eave, -z, -x, eave, z, -x, ridge, 0], null, gable, 4, NEVER);
  // 5: a sign on the ridge in the building's colour.
  if (spec.sign) {
    const sign = linear(colourOf(manifest, spec.sign));
    b.box(-0.12 * scale, ridge, -0.04 * scale, 0.12 * scale, ridge + 0.28 * scale, 0.04 * scale, sign, 5);
  }
  return b.finish();
}

/** A chunky placeholder settler about 1 m tall, facing +z. */
function placeholderFigure(manifest: AssetManifest, spec: PlaceholderSpec, scale: number): Soup {
  const b = new SoupBuilder();
  const s = scale;
  const body = linear(colourOf(manifest, spec.body ?? 'tunic_green', 0x7d9a4a));
  b.box(
    -0.12 * s,
    0,
    -0.08 * s,
    -0.02 * s,
    0.35 * s,
    0.08 * s,
    linear(colourOf(manifest, 'trousers', 0x6b5440)),
    0,
  );
  b.box(
    0.02 * s,
    0,
    -0.08 * s,
    0.12 * s,
    0.35 * s,
    0.08 * s,
    linear(colourOf(manifest, 'trousers', 0x6b5440)),
    0,
  );
  b.box(-0.17 * s, 0.35 * s, -0.11 * s, 0.17 * s, 0.7 * s, 0.11 * s, body, 0);
  b.box(
    -0.14 * s,
    0.7 * s,
    -0.13 * s,
    0.14 * s,
    0.98 * s,
    0.13 * s,
    linear(colourOf(manifest, 'skin', 0xeab48a)),
    0,
  );
  b.box(
    -0.15 * s,
    0.94 * s,
    -0.14 * s,
    0.15 * s,
    1.04 * s,
    0.14 * s,
    linear(colourOf(manifest, 'hair', 0x7a4a25)),
    0,
  );
  return b.finish();
}

/**
 * A building's stone foundation on uneven ground: a unit box from y = -1 to 0,
 * x and z from -0.5 to 0.5, stretched under the building to reach the ground.
 * There from the first construction stage.
 */
function plinthSoup(manifest: AssetManifest): Soup {
  const b = new SoupBuilder();
  const stone = linear(colourOf(manifest, 'stone', 0xa29c90));
  const top = stone.map((c) => c * 1.08);
  b.box(-0.5, -1, -0.5, 0.5, -0.04, 0.5, stone, 0);
  // A lighter cap course, so the step up to the floor reads.
  b.box(-0.52, -0.04, -0.52, 0.52, 0, 0.52, top, 0);
  return b.finish();
}

/** A carried or piled good, about 0.3 m, in white: the instance colour paints it. */
export function goodSoup(shape: GoodSpec['shape'], scale: number): Soup {
  const b = new SoupBuilder();
  const s = scale;
  const w = [1, 1, 1];
  const end = [0.82, 0.78, 0.72];
  switch (shape) {
    case 'log': {
      // An octagonal log lying along x.
      const r = 0.09 * s;
      const len = 0.24 * s;
      const n = 8;
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2;
        const a1 = ((i + 1) / n) * Math.PI * 2;
        const y0 = r + Math.sin(a0) * r;
        const z0 = Math.cos(a0) * r;
        const y1 = r + Math.sin(a1) * r;
        const z1 = Math.cos(a1) * r;
        b.quad([-len, y0, z0], [-len, y1, z1], [len, y1, z1], [len, y0, z0], w, 0, NEVER);
        b.tri([len, r, 0, len, y0, z0, len, y1, z1], null, [...end, ...end, ...end], 0, NEVER);
        b.tri([-len, r, 0, -len, y1, z1, -len, y0, z0], null, [...end, ...end, ...end], 0, NEVER);
      }
      break;
    }
    case 'plank':
      b.box(-0.26 * s, 0, -0.08 * s, 0.26 * s, 0.05 * s, 0.08 * s, w, 0);
      b.box(-0.24 * s, 0.05 * s, -0.07 * s, 0.24 * s, 0.1 * s, 0.07 * s, w, 0);
      break;
    case 'block':
      b.box(-0.13 * s, 0, -0.11 * s, 0.13 * s, 0.18 * s, 0.11 * s, w, 0);
      break;
    case 'barrel':
      b.box(-0.11 * s, 0, -0.11 * s, 0.11 * s, 0.28 * s, 0.11 * s, w, 0);
      b.box(-0.125 * s, 0.06 * s, -0.125 * s, 0.125 * s, 0.22 * s, 0.125 * s, end, 0);
      break;
    case 'lump':
      b.box(-0.12 * s, 0, -0.1 * s, 0.1 * s, 0.12 * s, 0.12 * s, w, 0);
      b.box(-0.06 * s, 0.08 * s, -0.06 * s, 0.07 * s, 0.17 * s, 0.05 * s, w, 0);
      break;
    case 'sack':
    default:
      b.box(-0.12 * s, 0, -0.1 * s, 0.12 * s, 0.22 * s, 0.1 * s, w, 0);
      b.box(-0.05 * s, 0.22 * s, -0.04 * s, 0.05 * s, 0.27 * s, 0.04 * s, end, 0);
      break;
  }
  return b.finish();
}

/**
 * Loads the manifest's models and hands out what is ready: the real model once
 * it has loaded, a placeholder until then (or for good if it fails). `version`
 * goes up whenever a model arrives, so meshes know to swap geometry.
 */
export class ModelLibrary {
  version = 0;
  loading = 0;
  readonly failed: string[] = [];
  private readonly files = new Map<string, GlbPrimitive[] | null>();
  private readonly pending = new Set<string>();
  private readonly models = new Map<string, Model>();

  constructor(
    readonly manifest: AssetManifest,
    private readonly url: (file: string) => string | null,
  ) {}

  /** Start loading every model in the manifest for every season. */
  preload(): void {
    const m = this.manifest;
    const specs: ModelSpec[] = [...Object.values(m.buildings), m.depot, m.house, m.hq, m.porter, m.worker];
    for (const season of artSeasons(m)) {
      for (const spec of specs) {
        this.spec(spec, season);
        // Every variant, so none pops in late.
        for (let v = 1; v < (spec.variants?.length ?? 0); v++) this.spec(spec, season, v);
      }
      if (m.trees.leafy) this.file(modelPath(m, m.trees.leafy, season));
      if (m.trees.pine) this.file(modelPath(m, m.trees.pine, season));
      for (const good of Object.values(m.goods)) if (good.pile) this.file(modelPath(m, good.pile, season));
    }
    // The terrace pieces under buildings on slopes, so no foundation pops from box to stone.
    for (const id of ['foundation-cap', 'foundation-course', 'foundation-steps'])
      for (const file of m.props?.[id] ?? []) this.file(file);
  }

  /** Parsed file, or undefined while loading (and null if it failed). Starts loading on first ask. */
  private file(path: string): GlbPrimitive[] | null | undefined {
    if (this.files.has(path)) return this.files.get(path);
    if (this.pending.has(path)) return undefined;
    const url = this.url(path);
    if (!url) {
      this.files.set(path, null);
      this.failed.push(`${path} (missing)`);
      return null;
    }
    this.pending.add(path);
    this.loading++;
    fetchModel(url)
      .then((data) => this.files.set(path, parseGlb(data)))
      .catch((error: unknown) => {
        this.files.set(path, null);
        this.failed.push(`${path} (${error instanceof Error ? error.message : String(error)})`);
        console.warn(`[renderer] could not load ${path}`, error);
      })
      .finally(() => {
        this.pending.delete(path);
        this.loading--;
        this.version++;
      });
    return undefined;
  }

  private cached(key: string, make: () => Soup | null, final: boolean): Model | null {
    const have = this.models.get(key);
    if (have) return have;
    const soup = make();
    if (!soup) return null;
    const model = { geometry: toGeometry(soup), height: soup.height, final };
    this.models.set(key, model);
    return model;
  }

  /** The model for a spec in a season (and tile hash, for variants): real if loaded, else its placeholder. */
  spec(spec: ModelSpec, season: string, hash = 0): Model {
    const m = this.manifest;
    const scale = (spec.hexUnits ? 1 : m.scale) * (spec.scale ?? 1);
    if (spec.variants && spec.variants.length > 0) {
      const variant = hash % spec.variants.length;
      const path = modelPath(m, spec.variants[variant]!, season);
      const file = this.file(path);
      if (file) {
        // Moving parts turn or pump about the hubs the catalog names for this variant;
        // a mill whose art has no _MOVE yet turns its sails about `sail_hub`.
        const sockets = spec.sockets?.[variant];
        const model = this.cached(
          `model:${path}:${scale}:life`,
          () =>
            soupFromGlb(file, scale, {
              hubs: hubMotions(sockets, spec.effects, scale),
              sail: sockets?.['sail_hub'],
            }),
          true,
        );
        if (model) return model;
      }
    } else if (spec.stages) {
      const paths = [0, 1, 2, 3, 4, 5].map((s) => modelPath(m, spec.stages!, season, s));
      const files = paths.map((p) => this.file(p));
      if (files.every((f) => f)) {
        const model = this.cached(
          `stages:${paths[0]}:${scale}`,
          () => soupFromStages(files as GlbPrimitive[][], scale),
          true,
        );
        if (model) return model;
      }
    } else if (spec.model) {
      const path = modelPath(m, spec.model, season);
      const file = this.file(path);
      if (file) {
        const model = this.cached(`model:${path}:${scale}`, () => soupFromGlb(file, scale), true);
        if (model) return model;
      }
    }
    const ph = spec.placeholder ?? { shape: 'house' as const };
    const key = `ph:${JSON.stringify(ph)}:${scale}`;
    return this.cached(
      key,
      () => (ph.shape === 'figure' ? placeholderFigure(m, ph, scale) : placeholderHouse(m, ph, scale)),
      !spec.model && !spec.stages && !spec.variants,
    )!;
  }

  /** A plain model file (trees, piles), or null if it isn't loaded (yet). */
  plain(path: string, scale: number): Model | null {
    if (!path) return null;
    const file = this.file(path);
    if (!file) return null;
    return this.cached(`model:${path}:${scale}`, () => soupFromGlb(file, scale), true);
  }

  /** The stone foundation under buildings on slopes (see plinthSoup). */
  plinth(): Model {
    return this.cached('plinth', () => plinthSoup(this.manifest), true)!;
  }

  good(shape: GoodSpec['shape']): Model {
    return this.cached(`good:${shape}`, () => goodSoup(shape, this.manifest.scale), true)!;
  }

  dispose(): void {
    for (const model of this.models.values()) model.geometry.dispose();
    this.models.clear();
  }
}
