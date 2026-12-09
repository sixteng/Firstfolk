import { Hasher } from '@game/sim';
import { chunkData, CHUNK_SHIFT, type WorldSnapshot, type WorldState } from '@game/world';
import { hashHex } from '../console/simConsole';
import { createGameSim, FOUND_AT_START } from './createGameSim';
import { mapConfig, NORMAL_MAP, type MapSettings } from './mapSettings';
import { startGame, type GameSetup } from './saveGame';

/**
 * Fixed setups whose maps are pinned in `worldFingerprints.json`. The test
 * checks them in Node, `/determinism.html` in a browser (main thread and
 * worker), and `npm run determinism` compares the browsers' played hashes with
 * Node's. Together they catch a world or sim that differs in another engine.
 */
export const FINGERPRINT_CASES: readonly { name: string; setup: GameSetup; ticks: number }[] = [
  { name: 'seed 1, normal map', setup: { seed: 1, map: { ...NORMAL_MAP } }, ticks: 3000 },
  {
    name: 'big seed, small wet mountainous scarce extreme rugged map',
    setup: {
      seed: 0xdeadbeef,
      map: { size: 0, water: 2, mountains: 3, minerals: 3, climate: 3, ruggedness: 2 },
    },
    ticks: 600,
  },
  {
    name: 'seed 0, huge dry flat rich mild gentle map',
    setup: { seed: 0, map: { size: 3, water: 0, mountains: 0, minerals: 0, climate: 0, ruggedness: 0 } },
    ticks: 300,
  },
];

export interface Fingerprint {
  /** Seed code plus map plan: what a new game starts with. */
  start: string;
  /** The 5×5 chunks around the first start position, generated in full. */
  chunks: string;
  /** State hash after the ticks, with the settlement founded at the start. */
  played: string;
}

const RADIUS = 2;

/** A world's fingerprint: the same setup must give the same one in every JS engine. */
export function worldFingerprint(setup: GameSetup, ticks: number): Fingerprint {
  // The world exactly as a new game in the browser or the headless runner starts it.
  const { game } = startGame(setup);
  const start = new Hasher().u32(game.sim.hash());
  const snap = game.sim.snapshot().modules['world'] as WorldSnapshot;
  const overview = snap.overview!;
  start.bytes(overview.terrain).bytes(overview.height).bytes(overview.river);
  for (const s of snap.starts ?? []) start.i32(s.col).i32(s.row);

  const world = game.sim.stateOf<WorldState>('world');
  const chunks = new Hasher();
  const first = snap.starts![0]!;
  const cc = first.col >> CHUNK_SHIFT;
  const cr = first.row >> CHUNK_SHIFT;
  for (let r = cr - RADIUS; r <= cr + RADIUS; r++) {
    for (let c = cc - RADIUS; c <= cc + RADIUS; c++) {
      if (r < 0 || c < 0 || r >= snap.heightChunks || c >= snap.widthChunks) continue;
      const data = chunkData(world, r * snap.widthChunks + c);
      chunks.u32(data.index);
      for (const layer of [data.height, data.terrain, data.trees]) {
        if (layer) chunks.bytes(layer);
        else chunks.u32(0xffffffff);
      }
      chunks.bytes(data.deposits).bytes(data.outcrops);
    }
  }

  // Play a little: porters, pathfinding, trees, population.
  const played = createGameSim(setup.seed, [], [mapConfig(setup.map), FOUND_AT_START]).sim;
  for (let i = 0; i < ticks; i++) played.step();

  return {
    start: hashHex(start.digest()),
    chunks: hashHex(chunks.digest()),
    played: hashHex(played.hash()),
  };
}

/**
 * The pinned part: the generated map. A change here means every seed code
 * gives a new world, so it fails a test until pinned again on purpose. The
 * played hash changes with any gameplay change, so it is compared live instead.
 */
export type PinnedMap = Pick<Fingerprint, 'start' | 'chunks'>;

export interface FingerprintResult {
  name: string;
  map: MapSettings;
  seed: number;
  expected: PinnedMap | undefined;
  actual: Fingerprint;
  ok: boolean;
}

/** Every case, checked against the pinned maps. */
export function checkFingerprints(pinned: Record<string, PinnedMap>): FingerprintResult[] {
  return FINGERPRINT_CASES.map(({ name, setup, ticks }) => {
    const actual = worldFingerprint(setup, ticks);
    const expected = pinned[name];
    const ok = expected !== undefined && expected.start === actual.start && expected.chunks === actual.chunks;
    return { name, map: setup.map, seed: setup.seed, expected, actual, ok };
  });
}
