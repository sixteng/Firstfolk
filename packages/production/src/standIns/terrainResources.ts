import { defineModule } from '@game/sim';
import type {} from '@game/world';
import type { ResourceService } from '../interfaces';

/**
 * A stand-in for the World's resources until the map module provides them:
 * a resource named like a terrain can be worked when that terrain lies within
 * `reach` tiles, and resources listed in `everywhere` can be worked anywhere.
 * Nothing runs out and nothing freezes.
 */
export interface TerrainResourcesConfig {
  reach: number;
  everywhere: string[];
}

export const terrainResourcesModule = defineModule<null, TerrainResourcesConfig>({
  id: 'terrainResources',
  needs: ['world'],
  provides: ['resources'],
  defaults: { reach: 4, everywhere: [] },

  init: () => null,

  provide: (_s, ctx) => ({
    resources: {
      canWork(resource, col, row) {
        if (ctx.config.everywhere.includes(resource)) return true;
        const world = ctx.service('world');
        let terrain: number;
        try {
          terrain = world.terrainId(resource);
        } catch {
          return false;
        }
        const layer = world.layers.denseLayer('terrain');
        const r = ctx.config.reach;
        for (let y = row - r; y <= row + r; y++) {
          for (let x = col - r; x <= col + r; x++) {
            if (world.layers.inBounds(x, y) && layer.get(x, y) === terrain) return true;
          }
        }
        return false;
      },
      take() {},
      placeCheck: () => null,
    } satisfies ResourceService,
  }),

  hash() {},
});
