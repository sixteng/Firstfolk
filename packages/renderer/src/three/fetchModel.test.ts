import { afterEach, expect, it, vi } from 'vitest';
import { fetchModel } from './fetchModel';

const bytes = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 1, 2, 3, 3, 3, 3]);

function serve(body: BodyInit | null, status = 200): void {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(body, { status })));
}

afterEach(() => vi.unstubAllGlobals());

it('reads a plain model file as it is', async () => {
  serve(bytes);
  expect(new Uint8Array(await fetchModel('a.glb'))).toEqual(bytes);
});

it('unpacks a gzipped model file', async () => {
  serve(
    await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(),
  );
  expect(new Uint8Array(await fetchModel('a.glb'))).toEqual(bytes);
});

it('fails on a missing file', async () => {
  serve(null, 404);
  await expect(fetchModel('a.glb')).rejects.toThrow('HTTP 404');
});
