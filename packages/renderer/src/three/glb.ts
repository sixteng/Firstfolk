/**
 * A minimal glTF binary reader for the art pipeline's exports: meshes with
 * POSITION, NORMAL and COLOR_0, triangles, no textures. Node transforms are
 * ignored on purpose: each exported piece sits at its own origin, and the
 * nodes only lay pieces out side by side in the source scene.
 */

export interface GlbPrimitive {
  /** Name of the node that holds the mesh, such as "hut_windows_3". */
  node: string;
  positions: Float32Array;
  normals: Float32Array | null;
  /** Linear RGB per vertex, or null. */
  colours: Float32Array | null;
  indices: Uint32Array | null;
  /**
   * Art spec construction attributes, if the export has them: a vertex shows
   * while _STAGE <= progress < _UNTIL (finished = 5). _EMIT marks lit windows.
   */
  stage: Float32Array | null;
  until: Float32Array | null;
  emit: Float32Array | null;
  /** _FIRE: live fire 0..1 (flickers while the building works). _MOVE: n moves with hub_<n-1>, 0 still. */
  fire: Float32Array | null;
  move: Float32Array | null;
  /** _VID: the vertex's column in the settler's vertex animation textures. */
  vid: Float32Array | null;
}

interface Json {
  nodes?: { name?: string; mesh?: number }[];
  meshes: {
    name?: string;
    primitives: { attributes: Record<string, number>; indices?: number; mode?: number }[];
  }[];
  accessors: {
    bufferView?: number;
    byteOffset?: number;
    componentType: number;
    normalized?: boolean;
    count: number;
    type: string;
  }[];
  bufferViews: { byteOffset?: number; byteLength: number; byteStride?: number }[];
}

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

export function parseGlb(data: ArrayBuffer): GlbPrimitive[] {
  const view = new DataView(data);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error('Not a glTF binary');
  let offset = 12;
  let json: Json | null = null;
  let bin: DataView | null = null;
  while (offset < data.byteLength) {
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    if (type === 0x4e4f534a)
      json = JSON.parse(new TextDecoder().decode(new Uint8Array(data, offset + 8, length)));
    else if (type === 0x004e4942) bin = new DataView(data, offset + 8, length);
    offset += 8 + length;
  }
  if (!json || !bin) throw new Error('glTF binary without JSON or BIN chunk');
  const j = json;
  const b = bin;

  const read = (index: number): Float32Array | Uint32Array => {
    const acc = j.accessors[index]!;
    const n = COMPONENTS[acc.type]!;
    const bv = j.bufferViews[acc.bufferView ?? 0]!;
    const size =
      acc.componentType === 5126 || acc.componentType === 5125 ? 4 : acc.componentType === 5123 ? 2 : 1;
    const stride = bv.byteStride ?? size * n;
    const start = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const isIndex = acc.componentType !== 5126 && !acc.normalized;
    const out = isIndex ? new Uint32Array(acc.count * n) : new Float32Array(acc.count * n);
    for (let i = 0; i < acc.count; i++) {
      for (let k = 0; k < n; k++) {
        const at = start + i * stride + k * size;
        let v: number;
        switch (acc.componentType) {
          case 5126:
            v = b.getFloat32(at, true);
            break;
          case 5125:
            v = b.getUint32(at, true);
            break;
          case 5123:
            v = b.getUint16(at, true);
            if (acc.normalized) v /= 65535;
            break;
          case 5121:
            v = b.getUint8(at);
            if (acc.normalized) v /= 255;
            break;
          default:
            throw new Error(`Unsupported glTF component type ${acc.componentType}`);
        }
        out[i * n + k] = v;
      }
    }
    return out;
  };

  const out: GlbPrimitive[] = [];
  const nodes = j.nodes ?? j.meshes.map((m, i) => ({ name: m.name, mesh: i }));
  for (const node of nodes) {
    if (node.mesh === undefined) continue;
    for (const prim of j.meshes[node.mesh]!.primitives) {
      if ((prim.mode ?? 4) !== 4) continue;
      const a = prim.attributes;
      const positions = read(a['POSITION']!) as Float32Array;
      let colours: Float32Array | null = null;
      if (a['COLOR_0'] !== undefined) {
        const raw = read(a['COLOR_0']) as Float32Array;
        const n = COMPONENTS[j.accessors[a['COLOR_0']]!.type]!;
        colours = new Float32Array((raw.length / n) * 3);
        for (let i = 0; i < raw.length / n; i++) {
          colours[i * 3] = raw[i * n]!;
          colours[i * 3 + 1] = raw[i * n + 1]!;
          colours[i * 3 + 2] = raw[i * n + 2]!;
        }
      }
      out.push({
        node: node.name ?? '',
        positions,
        normals: a['NORMAL'] !== undefined ? (read(a['NORMAL']) as Float32Array) : null,
        colours,
        indices: prim.indices !== undefined ? (read(prim.indices) as Uint32Array) : null,
        stage: a['_STAGE'] !== undefined ? (read(a['_STAGE']) as Float32Array) : null,
        until: a['_UNTIL'] !== undefined ? (read(a['_UNTIL']) as Float32Array) : null,
        emit: a['_EMIT'] !== undefined ? (read(a['_EMIT']) as Float32Array) : null,
        fire: a['_FIRE'] !== undefined ? (read(a['_FIRE']) as Float32Array) : null,
        move: a['_MOVE'] !== undefined ? (read(a['_MOVE']) as Float32Array) : null,
        vid: a['_VID'] !== undefined ? (read(a['_VID']) as Float32Array) : null,
      });
    }
  }
  return out;
}
