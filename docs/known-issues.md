# Known issues

Found in playtests and not fixed yet. Remove an entry once it is fixed.

## From the 2026-12-09 playtests (depot areas, construction site panels)

1. **Depot can be placed inside a stone outcrop.** `can-build` / `build-spot` accept a grass tile that has a stone deposit (seen at 3330 2590 on seed 3). The site gets built there, but the boulders hide it almost completely. Either forbid buildings on deposit tiles (a deposit is a quarry resource) or clear the rocks off the site.

## From building food spoilage (2026-12-23)

1. **Traded fish and meat become fresh again.** Trade houses don't track how old their goods are: a caravan's cargo is unloaded as new, so its days in store start over. Food held in a trade house or on a caravan doesn't go bad either. Read in the code, not seen in a game. To fix it, trade has to carry each unit's day along, as porters do (`packages/logistics/src/freshness.ts`).

## From the 2026-12-23 test games (smaller deposits)

1. **A depot can be placed where no porter can get to it.** On a ledge or behind a cliff the site is accepted, but its goods never come and nothing says why (seen at 356 1793 on seed 7). The game looks for a way once a day. The placement check could refuse such a tile, or the site's panel could say that nobody can reach it.
