import { defineModule, type Rng } from '@game/sim';
import { LayerRegistry, type DenseLayerWriter, type LayerArray, type MapSize } from './layers';

export interface WorldConfig {
  widthChunks: number;
  heightChunks: number;
  /** Terrain type names. A tile's terrain layer value is an index into this list. */
  terrains: string[];
}

/** What other modules get from World. Grows as real callers need more. */
export interface WorldService {
  readonly size: MapSize;
  readonly layers: LayerRegistry;
  terrainId(name: string): number;
}

declare module '@game/sim' {
  interface Services {
    world: WorldService;
  }
}

export interface WorldState {
  layers: LayerRegistry;
  height: DenseLayerWriter;
  terrain: DenseLayerWriter;
}

export interface WorldChunkData {
  index: number;
  height: LayerArray | null;
  terrain: LayerArray | null;
}

export interface WorldSnapshot {
  widthChunks: number;
  heightChunks: number;
  /** Chunks whose layers changed since the previous snapshot. */
  chunks: WorldChunkData[];
}

function terrainId(config: WorldConfig, name: string): number {
  const id = config.terrains.indexOf(name);
  if (id < 0) throw new Error(`Unknown terrain "${name}"`);
  return id;
}

/**
 * Flat test map: grassland with scattered forest from the seed.
 * Stands in until the real generator plug-in exists.
 */
function generateFlatTestMap(state: WorldState, config: WorldConfig, rng: Rng): void {
  const grass = terrainId(config, 'grass');
  const forest = terrainId(config, 'forest');
  const { widthTiles, heightTiles } = state.layers;
  for (let row = 0; row < heightTiles; row++) {
    for (let col = 0; col < widthTiles; col++) {
      state.terrain.set(col, row, rng.chance(1, 12) ? forest : grass);
      state.height.set(col, row, 0);
    }
  }
}

/** Owns the base map layers: height and terrain for now; water, fertility and deposits later. */
export const worldModule = defineModule<WorldState, WorldConfig>({
  id: 'world',
  provides: ['world'],
  defaults: {
    widthChunks: 2,
    heightChunks: 2,
    terrains: ['grass', 'forest'],
  },

  init(ctx) {
    const { widthChunks, heightChunks } = ctx.config;
    if (widthChunks < 1 || heightChunks < 1) throw new Error('World must be at least one chunk');
    const layers = new LayerRegistry({ widthChunks, heightChunks });
    const state: WorldState = {
      layers,
      height: layers.registerDense({ id: 'height', owner: 'world', type: 'i16' }),
      terrain: layers.registerDense({ id: 'terrain', owner: 'world', type: 'u8' }),
    };
    generateFlatTestMap(state, ctx.config, ctx.rng);
    return state;
  },

  provide: (state, ctx) => ({
    world: {
      size: state.layers.size,
      layers: state.layers,
      terrainId: (name) => terrainId(ctx.config, name),
    },
  }),

  hash: (state, h) => state.layers.hash(h),

  snapshot(state): WorldSnapshot {
    const { widthChunks, heightChunks } = state.layers.size;
    return {
      widthChunks,
      heightChunks,
      chunks: state.layers.takeDirtyChunks().map((index) => ({
        index,
        height: state.height.chunk(index)?.slice() ?? null,
        terrain: state.terrain.chunk(index)?.slice() ?? null,
      })),
    };
  },
});
