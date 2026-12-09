# Known issues

Found in playtests and not fixed yet. Remove an entry once it is fixed.

## From the 2026-12-09 playtests (depot areas, construction site panels)

1. **Depot can be placed inside a stone outcrop.** `can-build` / `build-spot` accept a grass tile that has a stone deposit (seen at 3330 2590 on seed 3). The site gets built there, but the boulders hide it almost completely. Either forbid buildings on deposit tiles (a deposit is a quarry resource) or clear the rocks off the site.
