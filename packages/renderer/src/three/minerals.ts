import { decodeFind, EMPTY, KNOWLEDGE_LAYER } from '@game/knowledge';
import { CHUNK_SHIFT, CHUNK_SIZE, hexDistance, offsetToAxial, type WorldChunkData } from '@game/world';
import * as THREE from 'three/webgpu';
import { colourOf, type AssetManifest } from '../assets';
import type { Model } from './models';
import { NEVER } from './soup';

/**
 * What prospecting puts on the map, drawn as nature: marker stakes on finds
 * (coloured by kind, 1 to 3 notches for the size band), faint grey dots on
 * searched empty tiles, and surface hints over a share of hidden deposits.
 * Catalog models by nature id when the art exists (stake-<kind>-<notches>,
 * searched-dot, hint-<kind>); simple stand-ins until then.
 *
 * A big deposit would be a field of stakes, so a stake stands on one find in
 * every STAKE_SPACING tiles of a kind (scanning the chunk row by row); the
 * other finds get a small coloured dot (find-dot-<kind>).
 */

/** Tiles between two stakes of the same kind within a chunk. */
export const STAKE_SPACING = 3;

/** Mineral colours by deposit kind, for stand-in stakes, hints and the logistics map's Minerals layer. */
const MINERAL_COLOURS: Record<string, number> = {
  coal: 0x1e1e1e,
  'iron-ore': 0xb5562e,
  salt: 0xf4f1e8,
  stone: 0xa29c90,
  clay: 0xc4793e,
};
const OTHER_MINERAL = 0xd6c13b;

/** A deposit kind's colour: the palette's `mineral-<kind>` if the art sets one. */
export function mineralColour(manifest: AssetManifest, kind: string): number {
  return colourOf(
    manifest,
    manifest.palette[`mineral-${kind}`] ? `mineral-${kind}` : undefined,
    MINERAL_COLOURS[kind] ?? OTHER_MINERAL,
  );
}

/** How prospecting knowledge is shown: what the game says about hidden deposits. */
export interface MineralView {
  /** Deposit kind names, by index, and which are hidden. */
  kinds: readonly string[];
  hidden: readonly boolean[];
  /** A game without hidden deposits: every hidden deposit shows a stake, no prospecting needed. */
  revealAll: boolean;
}

/** One thing to draw on a tile: a nature id, the stand-in to use without its model, and its tile. */
export interface MineralItem {
  id: string;
  local: number;
  /** Stand-in key: `stake:<kind>:<band>`, `dot`, `fdot:<kind>`, or `hint:<kind>`. */
  standIn: string;
}

/** The markers, dots and hints of a chunk. */
export function mineralItems(chunk: WorldChunkData, view: MineralView): MineralItem[] {
  const out: MineralItem[] = [];
  const kindName = (k: number) => view.kinds[k] ?? String(k);
  const known = chunk.layers?.[KNOWLEDGE_LAYER];
  const staked = new Set<number>();
  const stakes: { kind: number; at: ReturnType<typeof offsetToAxial> }[] = [];
  if (known) {
    for (let i = 0; i < known.length; i++) {
      const v = known[i]!;
      if (v === 0) continue;
      if (v === EMPTY) {
        out.push({ id: 'searched-dot', local: i, standIn: 'dot' });
        continue;
      }
      const find = decodeFind(v);
      if (!find) continue;
      const kind = kindName(find.kind);
      staked.add(i);
      const at = offsetToAxial(i & (CHUNK_SIZE - 1), i >> CHUNK_SHIFT);
      if (stakes.some((s) => s.kind === find.kind && hexDistance(s.at, at) < STAKE_SPACING)) {
        out.push({ id: `find-dot-${kind}`, local: i, standIn: `fdot:${kind}` });
        continue;
      }
      stakes.push({ kind: find.kind, at });
      out.push({ id: `stake-${kind}-${find.band + 1}`, local: i, standIn: `stake:${kind}:${find.band}` });
    }
  }
  if (view.revealAll) {
    const d = chunk.deposits;
    for (let k = 0; k + 1 < d.length; k += 2) {
      const i = d[k]!;
      const kind = d[k + 1]! >>> 16;
      if (!view.hidden[kind] || staked.has(i)) continue;
      out.push({ id: `stake-${kindName(kind)}-2`, local: i, standIn: `stake:${kindName(kind)}:1` });
    }
  } else {
    const h = chunk.hints ?? new Int32Array(0);
    for (let k = 0; k + 1 < h.length; k += 2) {
      const kind = kindName(h[k + 1]!);
      out.push({ id: `hint-${kind}`, local: h[k]!, standIn: `hint:${kind}` });
    }
  }
  return out;
}

/** Tile of a chunk-local index. */
export function localTile(
  chunk: WorldChunkData,
  widthChunks: number,
  local: number,
): { col: number; row: number } {
  return {
    col: (chunk.index % widthChunks) * CHUNK_SIZE + (local & (CHUNK_SIZE - 1)),
    row: Math.floor(chunk.index / widthChunks) * CHUNK_SIZE + (local >> CHUNK_SHIFT),
  };
}

/** Merge coloured parts into one stand-in model with the attributes nature models carry. */
function model(parts: { g: THREE.BufferGeometry; colour: number }[]): Model {
  const geos = parts.map(({ g, colour }) => {
    const flat = g.index ? g.toNonIndexed() : g;
    const n = flat.getAttribute('position').count;
    const c = new THREE.Color().setHex(colour);
    const colours = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colours.set([c.r, c.g, c.b], i * 3);
    flat.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    return flat;
  });
  const total = geos.reduce((n, g) => n + g.getAttribute('position').count, 0);
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let o = 0;
  let top = 0;
  for (const g of geos) {
    g.computeVertexNormals();
    const p = g.getAttribute('position').array as Float32Array;
    pos.set(p, o * 3);
    nor.set(g.getAttribute('normal').array as Float32Array, o * 3);
    col.set(g.getAttribute('color').array as Float32Array, o * 3);
    for (let i = 1; i < p.length; i += 3) top = Math.max(top, p[i]!);
    o += g.getAttribute('position').count;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const stage = new Float32Array(total * 3);
  for (let i = 0; i < total; i++) stage.set([0, NEVER, 0], i * 3);
  geometry.setAttribute('stage', new THREE.BufferAttribute(stage, 3));
  geometry.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(total), 1));
  geometry.computeBoundingSphere();
  return { geometry, height: top, final: false };
}

const WOOD = 0x9c7234;
const NOTCH = 0xf2e8cf;

/** Stand-in models, made on first use. */
export class MineralStandIns {
  private readonly made = new Map<string, Model>();
  constructor(private readonly manifest: AssetManifest) {}

  get(key: string): Model {
    let m = this.made.get(key);
    if (!m) this.made.set(key, (m = this.make(key)));
    return m;
  }

  private make(key: string): Model {
    const [what, kind = '', bandText = '0'] = key.split(':');
    if (what === 'dot') {
      return model([
        { g: new THREE.CylinderGeometry(0.16, 0.16, 0.03, 8).translate(0, 0.02, 0), colour: 0x8d8a84 },
      ]);
    }
    const colour = mineralColour(this.manifest, kind);
    if (what === 'fdot') {
      // A find without its own stake: a small coloured chip with a pale rim.
      return model([
        { g: new THREE.CylinderGeometry(0.2, 0.2, 0.03, 8).translate(0, 0.02, 0), colour: NOTCH },
        { g: new THREE.CylinderGeometry(0.15, 0.15, 0.05, 8).translate(0, 0.04, 0), colour },
      ]);
    }
    if (what === 'hint') {
      // Three small stained stones.
      return model(
        [
          [0.0, 0.0, 0.22],
          [0.32, 0.12, 0.16],
          [-0.24, 0.26, 0.14],
        ].map(([x, z, r]) => ({
          g: new THREE.DodecahedronGeometry(r!, 0).scale(1, 0.55, 1).translate(x!, r! * 0.4, z!),
          colour,
        })),
      );
    }
    // A stake: wooden post, a coloured cap, 1 to 3 pale notches.
    const band = Number(bandText);
    const parts = [
      { g: new THREE.BoxGeometry(0.1, 0.8, 0.1).translate(0, 0.4, 0), colour: WOOD },
      { g: new THREE.BoxGeometry(0.2, 0.18, 0.2).translate(0, 0.86, 0), colour },
    ];
    for (let n = 0; n <= band; n++) {
      parts.push({
        g: new THREE.BoxGeometry(0.13, 0.04, 0.13).translate(0, 0.62 - n * 0.11, 0),
        colour: NOTCH,
      });
    }
    return model(parts);
  }

  dispose(): void {
    for (const m of this.made.values()) m.geometry.dispose();
    this.made.clear();
  }
}
