import { KNOWLEDGE_LAYER, EMPTY } from '@game/knowledge';
import { CHUNK_SIZE, hexDistance, offsetToAxial, type WorldChunkData } from '@game/world';
import { describe, expect, it } from 'vitest';
import { mineralItems, STAKE_SPACING } from './minerals';

/** A find of kind 0 ("coal"), size band 2, as the knowledge layer stores it. */
const FIND = 2 | (2 << 2) | (0 << 5);

function chunkWith(tiles: number[], empty: number[] = []): WorldChunkData {
  const known = new Uint16Array(CHUNK_SIZE * CHUNK_SIZE);
  for (const i of tiles) known[i] = FIND;
  for (const i of empty) known[i] = EMPTY;
  return {
    index: 0,
    layers: { [KNOWLEDGE_LAYER]: known },
    deposits: new Int32Array(0),
    hints: new Int32Array(0),
  } as unknown as WorldChunkData;
}

const view = { kinds: ['coal'], hidden: [true], revealAll: false };

describe('mineral markers', () => {
  it('puts one stake in every few tiles of a big find and small dots on the rest', () => {
    const tiles: number[] = [];
    for (let row = 2; row < 8; row++) for (let col = 2; col < 10; col++) tiles.push(row * CHUNK_SIZE + col);
    const items = mineralItems(chunkWith(tiles, [0]), view);
    const stakes = items.filter((i) => i.id.startsWith('stake-'));
    const dots = items.filter((i) => i.id === 'find-dot-coal');
    expect(stakes.length).toBeGreaterThan(1);
    expect(stakes.length).toBeLessThan(tiles.length / 4);
    expect(stakes.length + dots.length).toBe(tiles.length);
    expect(stakes[0]!.id).toBe('stake-coal-3');
    expect(items.some((i) => i.id === 'searched-dot')).toBe(true);
    const at = stakes.map((s) => offsetToAxial(s.local % CHUNK_SIZE, Math.floor(s.local / CHUNK_SIZE)));
    for (let a = 0; a < at.length; a++)
      for (let b = a + 1; b < at.length; b++)
        expect(hexDistance(at[a]!, at[b]!)).toBeGreaterThanOrEqual(STAKE_SPACING);
  });

  it('gives a lone find its stake', () => {
    expect(mineralItems(chunkWith([5 * CHUNK_SIZE + 5]), view).map((i) => i.id)).toEqual(['stake-coal-3']);
  });
});
