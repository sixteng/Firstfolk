/*
 * Events logistics exchanges with population. Population declares the same
 * entries in @game/population; TypeScript accepts identical duplicates, so
 * these can go once that package is on main.
 */
declare module '@game/sim' {
  interface SimEvents {
    /** Logistics → population: a depot (by its site id) houses this many porters; 0 = removed. `urgent`: a First site needs one there. */
    'workforce/depotBunks': {
      site: number;
      bunks: number;
      col?: number;
      row?: number;
      first?: boolean;
      urgent?: boolean;
    };
    /** Logistics → population: the HQ stands (its site, a finished depot); the first settlers move in. */
    'settlement/founded': { site: number; col: number; row: number };
    /** Population → logistics: how many porters a depot now has. */
    'workforce/porters': { site: number; porters: number };
    /** Population → logistics: which urgent depots were lent a porter, and by which (-1 = none had two). */
    'workforce/lent': { lent: { to: number; from: number }[] };
    /** Production → logistics: a building of its own stands. `tools`: its workers need tools first. */
    'production/built': { building: number; site: number; tools?: boolean };
    /** Production → logistics: every worker of a building now has a tool. */
    'production/equipped': { site: number };
    /** Population → logistics: people walking between two tiles, e.g. a daily commute. Wears paths. */
    'population/traffic': { fromCol: number; fromRow: number; toCol: number; toRow: number; amount: number };
  }
}

export {};
