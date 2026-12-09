/*
 * Events the knowledge module sends. @game/unlocks declares the same entry;
 * TypeScript accepts identical duplicates, so this can go once both are on main.
 */
declare module '@game/sim' {
  interface SimEvents {
    /** Knowledge → anyone: a hidden deposit was found (kind = deposit config name). Unlocks its mine. */
    'deposit/found': { kind: string; col: number; row: number };
  }
}

export {};
