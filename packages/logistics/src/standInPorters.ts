import { defineModule } from '@game/sim';
import './events';

/**
 * A stand-in for population's side of the porter contract: every bunk a depot
 * offers is filled at once. Used until the population module is in the game,
 * and in tests that don't care where porters come from.
 */
export const fullBunksModule = defineModule<object, object>({
  id: 'fullBunks',
  defaults: {},
  init: () => ({}),
  on: {
    'workforce/depotBunks'(_s, { site, bunks }, ctx) {
      ctx.emit('workforce/porters', { site, porters: bunks });
    },
  },
  hash: () => {},
});
