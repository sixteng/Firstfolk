/** The minimap over a made-up island, for the UI gallery (which draws no map). */
import { hexCss, ownerColour, type FrameBorder, type MapImage } from '@game/renderer';
import { networkCss } from '@game/renderer/networkColours';
import { hexDistance, offsetSteps, offsetToAxial } from '@game/world';
import { stories, type Story } from '../uidebug/stories';
import { el } from './dom';
import { createMinimap, MINIMAP_CSS, type MinimapMarks } from './minimap';

/** 2048 tiles a side: an island with a mountain, coarse, without any chunk seen yet. */
function island(): MapImage {
  const n = 128;
  const pixels = new Uint8ClampedArray(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const d = Math.hypot(x - 64, y - 64) + 6 * Math.sin(x / 7) + 5 * Math.cos(y / 5);
      const hex = d > 52 ? 0x2c5d8a : d > 47 ? 0x4c8dbf : d > 45 ? 0xd8c88e : d > 18 ? 0x86b35a : 0xb0aaa4;
      pixels.set([hex >> 16, (hex >> 8) & 255, hex & 255, 255], (y * n + x) * 4);
    }
  return { cellTiles: 16, w: n, h: n, pixels, chunks: new Map(), chunkPixels: 16, version: 0 };
}

/** The outline of an owner's land, made of claims. */
function landOf(owner: number, claims: { col: number; row: number; radius: number }[]): FrameBorder {
  const own = (col: number, row: number) =>
    claims.some((c) => hexDistance(offsetToAxial(c.col, c.row), offsetToAxial(col, row)) <= c.radius);
  const edges: number[] = [];
  for (let row = 1000; row < 1200; row++)
    for (let col = 800; col < 1100; col++)
      if (own(col, row))
        offsetSteps(row).forEach(([dc, dr], dir) => {
          if (!own(col + dc, row + dr)) edges.push(col, row, dir);
        });
  return { owner, edges: Int32Array.from(edges) };
}

const TOWN: MinimapMarks = {
  borders: [
    landOf(1, [
      { col: 900, row: 1100, radius: 30 },
      { col: 928, row: 1118, radius: 9 },
      { col: 1020, row: 1040, radius: 9 },
    ]),
    landOf(2, [{ col: 964, row: 1130, radius: 19 }]),
  ],
  areas: [
    { col: 900, row: 1100, radius: 12, colour: networkCss(0) },
    { col: 925, row: 1115, radius: 10, colour: networkCss(0) },
    { col: 1020, row: 1040, radius: 10, colour: networkCss(1) },
  ],
  depots: [
    { col: 900, row: 1100, colour: networkCss(0), hq: true },
    { col: 925, row: 1115, colour: networkCss(0), hq: false },
    { col: 1020, row: 1040, colour: networkCss(1), hq: false },
  ],
  buildings: [
    { col: 893, row: 1094, site: false },
    { col: 907, row: 1096, site: false },
    { col: 930, row: 1120, site: false },
    { col: 1014, row: 1046, site: true },
    { col: 964, row: 1130, site: false, colour: hexCss(ownerColour(2)) },
  ],
  starts: [],
  startRadius: 0,
  pins: [
    { col: 907, row: 1096, text: 'Mill: No workers', severity: 'warn' },
    { col: 1020, row: 1040, text: 'Depot 3 full', severity: 'danger' },
  ],
};

function map(name: string, notes: string, marks: MinimapMarks, then?: (root: HTMLElement) => void): Story {
  return {
    name,
    notes,
    // Smaller screens go without a minimap.
    width: 720,
    height: 540,
    async render({ root, action }) {
      localStorage.removeItem('firstfolk.minimap');
      const m = createMinimap({
        lookAt: (col, row) => action(`look at ${col} ${row}`),
        openPin: (pin) => action(`open "${pin.text}"`),
        keyHint: 'O',
      });
      root.append(el('div', { class: 'ff' }, el('style', {}, MINIMAP_CSS), m.element));
      m.setMarks(marks);
      const image = island();
      const draw = () => m.draw(() => image, { col: 905, row: 1100, width: 110, depth: 90 });
      draw();
      then?.(root);
      draw();
    },
  };
}

const press =
  (label: string, times = 1) =>
  (root: HTMLElement) => {
    for (let i = 0; i < times; i++) root.querySelector<HTMLElement>(`[aria-label="${label}"]`)?.click();
  };

export default stories(
  'Minimap',
  ['ui/minimap.ts'],
  [
    map('Around the settlement', 'Two networks in their colours, pins for warnings, the view’s frame.', TOWN),
    map(
      'Whole map',
      'Zoomed out all the way: single buildings are left out.',
      TOWN,
      press('Show more of the map', 4),
    ),
    map('Before founding', 'Where the headquarters may go.', {
      ...TOWN,
      borders: [],
      areas: [],
      depots: [],
      buildings: [],
      pins: [],
      starts: [{ col: 900, row: 1100 }],
      startRadius: 8,
    }),
    map('Folded', 'Only the title is left.', TOWN, (root) =>
      root.querySelector<HTMLElement>('.ff-title')?.click(),
    ),
  ],
);
