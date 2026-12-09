import pinned from '../sim/worldFingerprints.json';
import { checkFingerprints, type PinnedMap } from '../sim/worldFingerprint';

// The same check as the page, in a worker: where the game's simulation runs.
self.postMessage(checkFingerprints(pinned as Record<string, PinnedMap>));
