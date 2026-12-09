import { describe, expect, it } from 'vitest';
import { parseGlb } from './glb';
import { FINISHED, NEVER, soupFromStages } from './soup';

// Node's fs, without depending on Node's types: the rest of the package runs in browsers.
const FS = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ FS)) as { readFileSync(path: URL): Uint8Array };
const art = new URL('../../../../art/models/', import.meta.url);
const load = (file: string) => {
  const b = readFileSync(new URL(file, art));
  return parseGlb(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
};

describe('construction stages from the art exports', () => {
  const stages = [0, 1, 2, 3, 4, 5].map((s) => load(`stages/woodcutter_hut_stage_${s}.glb`));
  const soup = soupFromStages(stages, 1);
  const tris = soup.positions.length / 9;
  const finalTris = stages[5]!.reduce(
    (n, p) => n + (p.indices ? p.indices.length : p.positions.length / 3) / 3,
    0,
  );

  it('keeps parts shared between stages once', () => {
    // Every stage export repeats all earlier parts; merged, only the extra parts remain.
    expect(tris).toBeLessThan(finalTris * 1.6);
  });

  it('shows exactly the finished building at the end', () => {
    let shown = 0;
    for (let v = 0; v < soup.stage.length / 3; v += 3) {
      const a = soup.stage[v * 3]!;
      const d = soup.stage[v * 3 + 1]!;
      if (a < FINISHED && FINISHED < d) shown++;
    }
    expect(shown).toBe(finalTris);
    expect(soup.stage.some((v, i) => i % 3 === 1 && v !== NEVER)).toBe(true);
  });
});
