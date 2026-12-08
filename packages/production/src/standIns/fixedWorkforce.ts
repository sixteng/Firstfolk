import { defineModule } from '@game/sim';
import type { WorkforceService } from '../interfaces';

/** A stand-in for housing: one shared pool of a fixed number of workers. */
export interface FixedWorkforceConfig {
  pool: number;
}

export interface FixedWorkforceState {
  free: number;
}

export const fixedWorkforceModule = defineModule<FixedWorkforceState, FixedWorkforceConfig>({
  id: 'fixedWorkforce',
  provides: ['workforce'],
  defaults: { pool: 50 },

  init: (ctx) => ({ free: ctx.config.pool }),

  provide: (s) => ({
    workforce: {
      claim(_site, count) {
        const given = Math.max(0, Math.min(count, s.free));
        s.free -= given;
        return given;
      },
      release(_site, count) {
        s.free += Math.max(0, count);
      },
      efficiency: () => 100,
    } satisfies WorkforceService,
  }),

  hash: (s, h) => void h.i32(s.free),
});
