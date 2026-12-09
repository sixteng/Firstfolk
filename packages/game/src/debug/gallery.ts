/**
 * Graphics gallery: a debug page (debug.html, dev server only) that draws
 * every building in every state, every settler job in every clip, trees,
 * rocks and goods piles with the game's own renderer, and lets you reshape
 * the ground under any of them to hunt for clipping. No simulation runs: the
 * page hands the renderer snapshots and chunks the way the game does.
 */
import baseMod from '@game/mod-base/mod.json';
import { createThreeRenderer, type Highlight, type Renderer } from '@game/renderer';
import { GENERATED_TERRAINS, offsetSteps } from '@game/world';
import { gameCatalog } from '../catalog';
import { MANIFEST, modelUrl } from '../art';
import {
  BASE_HEIGHT,
  flatEdit,
  Gallery,
  PRESETS,
  withStandInLife,
  type GalleryItem,
  type TerrainEdit,
} from './galleryLayout';

declare global {
  interface Window {
    /** The gallery, for agents and devtools. */
    gallery?: GalleryApi;
  }
}

interface GalleryApi {
  renderer: Renderer;
  gallery: Gallery;
  select(id: string | null): void;
  /** Reshape the ground under an item (see TerrainEdit); null = flat again. */
  setTerrain(id: string, edit: Partial<TerrainEdit> | null): void;
  /** Centre the camera on an item and set the zoom. */
  focus(id: string, zoom?: number): void;
  pause(paused: boolean): void;
  step(ms?: number): void;
  /** Pause and set the animation clock; at 0 every pacing figure is at its own tile. */
  setClock(ms: number): void;
  setSeason(season: string | null): void;
  setHour(hour: number | null): void;
  setVariant(variant: number): void;
  /** Turn every building this many 60° steps (0..5), to see its sides and back. */
  setRotation(rotation: number): void;
  labels(on: boolean): void;
  /** Resolves once no chunk or model is still loading. */
  ready(): Promise<void>;
  /** Life effects (fire, smoke, light pools, sparks, moving parts) on or off. */
  life(on: boolean): void;
  /**
   * Frame cost with life effects on and off, here and now: mean frame interval and
   * CPU time of render() over `frames` frames, and the time per synchronous capture
   * (draw plus a GPU readback, so GPU work is counted too) over `captures`.
   * `overlay` picks what is switched: 'life' (default) or 'lanterns' alone.
   */
  bench(frames?: number, captures?: number, overlay?: string): Promise<Record<'on' | 'off', BenchResult>>;
}

interface BenchResult {
  frameMs: number;
  renderCpuMs: number;
  captureMs: number;
}

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const labelsRoot = document.querySelector<HTMLElement>('#labels')!;
const bar = document.querySelector<HTMLElement>('#bar')!;
const panel = document.querySelector<HTMLElement>('#terrain')!;
const status = document.querySelector<HTMLElement>('#status')!;

/** Steepest step to a neighbour the game's build rule still takes. */
const MAX_SLOPE =
  (baseMod as { config?: { world?: { build?: { maxSlope?: number } } } }).config?.world?.build?.maxSlope ?? 3;
const DIRECTIONS = ['E', 'ENE', 'NE', 'N', 'NW', 'WNW', 'W', 'WSW', 'SW', 'S', 'SE', 'ESE'];
const RING_NAMES = ['E', 'NE', 'NW', 'W', 'SW', 'SE'];
/** Labels show from this zoom in; further out they would cover everything. */
const LABEL_ZOOM = 1.6;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}

async function main(): Promise<void> {
  // The animation clock: runs with real time unless paused; step moves it by hand.
  let clockMs = 0;
  let paused = false;
  let speed = 1;
  let lastReal = performance.now();
  const tickClock = () => {
    const now = performance.now();
    if (!paused) clockMs += (now - lastReal) * speed;
    lastReal = now;
  };

  // ?stress=500 adds a town of that many working buildings for measuring frame time;
  // &walkers=5000 adds that many porters walking among them (lanterns at night);
  // &standin=1 gives buildings whose art has no life markers yet stand-in smoke, pools and sparks.
  const params = new URLSearchParams(location.search);
  const stress = Number(params.get('stress') ?? 0) || 0;
  const walkers = Number(params.get('walkers') ?? 0) || 0;
  const manifest = params.get('standin') === '1' ? withStandInLife(MANIFEST) : MANIFEST;
  const renderer = await createThreeRenderer(canvas, {
    assets: manifest,
    assetUrl: modelUrl,
    clock: () => clockMs,
  });
  const resize = () => renderer.resize(canvas.clientWidth, canvas.clientHeight);
  new ResizeObserver(resize).observe(canvas);
  resize();

  // Everything the loaded mods define: a mod's new building or good shows up by itself.
  const catalog = gameCatalog();
  const buildingTypes = catalog.buildings.map((b) => b.id);
  const goods = catalog.goods.map((g) => g.id);
  let variant = 0;
  let rotation = 0;
  let gallery = new Gallery({ manifest, buildingTypes, goods, variant, rotation, stress, walkers });
  let selected: GalleryItem | null = null;
  let showLabels = true;

  const sendWorld = (first: boolean) => {
    renderer.update({
      ...gallery.frame,
      world: {
        widthChunks: gallery.widthChunks,
        heightChunks: gallery.heightChunks,
        terrains: [...GENERATED_TERRAINS],
        overview: null,
        ...(first ? { starts: [gallery.start] } : {}),
        matureTreeStage: 4,
        chunks: [],
        rejections: [],
      },
    });
  };
  sendWorld(true);
  renderer.setZoom(2.2);

  // Labels: one element per item and heading, placed over its tile each frame.
  let labelEls: { col: number; row: number; el: HTMLElement; id: string | null; dy: number }[] = [];
  const buildLabels = () => {
    labelsRoot.replaceChildren();
    labelEls = [];
    for (const h of gallery.headings) {
      const e = el('div', { className: 'heading', textContent: h.label });
      labelsRoot.append(e);
      labelEls.push({ col: h.col, row: h.row, el: e, id: null, dy: 0 });
    }
    for (const item of gallery.items) {
      const e = el('div', { textContent: item.label });
      labelsRoot.append(e);
      labelEls.push({ col: item.col, row: item.row, el: e, id: item.id, dy: 22 });
    }
  };
  buildLabels();

  const placeLabels = () => {
    const show = showLabels && renderer.camera().zoom >= LABEL_ZOOM;
    labelsRoot.hidden = !show;
    if (!show) return;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    for (const l of labelEls) {
      const p = renderer.tileToScreen(l.col, l.row);
      const on = p !== null && p.x > -150 && p.x < w + 150 && p.y > -40 && p.y < h + 40;
      l.el.style.display = on ? '' : 'none';
      if (!on) continue;
      l.el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y + l.dy)}px) translate(-50%, 0)`;
      l.el.classList.toggle('selected', l.id !== null && l.id === selected?.id);
    }
  };

  const highlight = () => {
    const list: Highlight[] = [];
    if (selected) {
      list.push({ col: selected.col, row: selected.row, style: 'selected' });
      for (const [dc, dr] of offsetSteps(selected.row))
        list.push({ col: selected.col + dc, row: selected.row + dr, style: 'area' });
    }
    renderer.setHighlights(list);
  };

  const reload = (chunks: number[]) => {
    if (chunks.length > 0) renderer.loadChunks(chunks.map((i) => gallery.chunk(i)));
    if (selected) showPanel(selected);
  };

  // ---- Terrain panel ----------------------------------------------------------------
  const editOf = (item: GalleryItem): TerrainEdit => gallery.edits.get(item.id) ?? flatEdit();
  const setEdit = (item: GalleryItem, edit: TerrainEdit | null) => reload(gallery.edit(item.id, edit));

  const showPanel = (item: GalleryItem) => {
    panel.hidden = false;
    const e = editOf(item);
    const heights = gallery.ringHeights(item);
    const steepest = Math.max(...heights.ring.map((h) => Math.abs(h - heights.centre)));
    const slider = (
      label: string,
      value: number,
      min: number,
      max: number,
      set: (v: number) => TerrainEdit,
    ) => {
      const out = el('span', { textContent: String(value) });
      const input = el('input', { type: 'range', min: String(min), max: String(max), value: String(value) });
      input.addEventListener('input', () => {
        out.textContent = input.value;
        setEdit(item, set(Number(input.value)));
      });
      return [el('span', { textContent: label }), el('span', {}, [input, ' ', out])];
    };
    const direction = el(
      'select',
      {},
      DIRECTIONS.map((d, k) => el('option', { value: String(k), textContent: d })),
    );
    direction.value = String(e.direction);
    direction.addEventListener('change', () => setEdit(item, { ...e, direction: Number(direction.value) }));
    const ringInputs = RING_NAMES.map((name, d) => {
      const input = el('input', {
        type: 'number',
        value: String(heights.ring[d]! - BASE_HEIGHT),
        title: e.ring[d] === null ? 'follows the slope; type to pin it' : 'pinned',
      });
      input.style.fontWeight = e.ring[d] === null ? 'normal' : 'bold';
      input.addEventListener('change', () => {
        const ring = [...e.ring];
        ring[d] = input.value === '' ? null : Number(input.value);
        setEdit(item, { ...e, ring });
      });
      return el('span', {}, [`${name} `, input]);
    });
    const presets = el(
      'select',
      {},
      [el('option', { value: '', textContent: 'preset…' })].concat(
        Object.keys(PRESETS).map((p) => el('option', { value: p, textContent: p })),
      ),
    );
    presets.addEventListener('change', () => {
      if (presets.value) setEdit(item, PRESETS[presets.value]!(e));
    });
    const flatten = el('input', { type: 'checkbox', checked: e.flatten });
    flatten.addEventListener('change', () => setEdit(item, { ...e, flatten: flatten.checked }));
    const reset = el('button', { textContent: 'Reset' });
    reset.addEventListener('click', () => setEdit(item, null));
    const close = el('button', { textContent: '×' });
    close.style.float = 'right';
    close.addEventListener('click', () => api.select(null));

    panel.replaceChildren(
      close,
      el('h3', { textContent: item.label }),
      el('div', {
        className: 'note',
        textContent: `tile ${item.col},${item.row} · 1 step = 0.42 world units`,
      }),
      el('div', { className: 'grid' }, [
        ...slider('centre', e.centre, -12, 12, (v) => ({ ...e, centre: v })),
        el('span', { textContent: 'slope dir' }),
        direction,
        ...slider('slope/tile', e.slope, -8, 8, (v) => ({ ...e, slope: v })),
      ]),
      el('div', {}, ['neighbours (blank = follow slope):']),
      el('div', { className: 'grid' }, ringInputs),
      el('div', {}, [presets, ' ', reset]),
      el('label', {}, [flatten, ' level it as the game does (levelPad)']),
      el('div', { className: steepest > MAX_SLOPE ? 'note bad' : 'note' }, [
        `centre ${heights.centre - BASE_HEIGHT}, ring ${heights.ring.map((h) => h - BASE_HEIGHT).join(' ')}`,
        el('br'),
        `steepest step ${steepest}: ${steepest > MAX_SLOPE ? `the game refuses to build here (max ${MAX_SLOPE})` : 'the game allows building here'}`,
      ]),
    );
  };

  // ---- Top bar ----------------------------------------------------------------------
  const seasonSel = el(
    'select',
    {},
    ['follow', 'spring', 'summer', 'autumn', 'winter'].map((s) => el('option', { value: s, textContent: s })),
  );
  seasonSel.value = 'summer';
  renderer.setOverride('season', 'summer');
  seasonSel.addEventListener('change', () =>
    api.setSeason(seasonSel.value === 'follow' ? null : seasonSel.value),
  );
  const hourOut = el('span', { textContent: '11' });
  const hour = el('input', { type: 'range', min: '0', max: '24', step: '0.5', value: '11' });
  renderer.setOverride('hour', 11);
  hour.addEventListener('input', () => {
    hourOut.textContent = hour.value;
    renderer.setOverride('hour', Number(hour.value));
  });
  const play = el('button', { textContent: 'Pause' });
  play.addEventListener('click', () => api.pause(!paused));
  const step = el('button', { textContent: 'Step' });
  step.addEventListener('click', () => api.step());
  const speedSel = el(
    'select',
    {},
    ['0.1', '0.25', '0.5', '1', '2'].map((s) => el('option', { value: s, textContent: `${s}×` })),
  );
  speedSel.value = '1';
  speedSel.addEventListener('change', () => (speed = Number(speedSel.value)));
  const variantSel = el(
    'select',
    {},
    [0, 1, 2, 3, 4, 5].map((v) => el('option', { value: String(v), textContent: `variant ${v}` })),
  );
  variantSel.addEventListener('change', () => api.setVariant(Number(variantSel.value)));
  const rotationSel = el(
    'select',
    { title: 'Turn every building as a player may (R while placing), to see its sides and back' },
    [0, 1, 2, 3, 4, 5].map((r) => el('option', { value: String(r), textContent: `turned ${r * 60}°` })),
  );
  rotationSel.addEventListener('change', () => api.setRotation(Number(rotationSel.value)));
  const labelsBox = el('input', { type: 'checkbox', checked: true });
  labelsBox.addEventListener('change', () => api.labels(labelsBox.checked));
  const lifeBox = el('input', { type: 'checkbox', checked: true });
  lifeBox.addEventListener('change', () => api.life(lifeBox.checked));
  const gridBox = el('input', { type: 'checkbox' });
  gridBox.addEventListener('change', () => renderer.setOverlay('grid', gridBox.checked));
  const jump = el(
    'select',
    {},
    [el('option', { value: '', textContent: 'jump to…' })].concat(
      gallery.headings.map((h, k) => el('option', { value: String(k), textContent: h.label })),
    ),
  );
  jump.addEventListener('change', () => {
    const h = gallery.headings[Number(jump.value)];
    if (h) renderer.lookAt(h.col + 14, h.row + 10);
    jump.value = '';
  });
  const resetAll = el('button', { textContent: 'Flatten all' });
  resetAll.addEventListener('click', () => reload(gallery.resetAll()));
  bar.append(
    el('b', { textContent: 'Firstfolk graphics gallery' }),
    el('label', {}, ['season ', seasonSel]),
    el('label', {}, ['hour ', hour, ' ', hourOut]),
    el('span', {}, [play, ' ', step, ' ', speedSel]),
    variantSel,
    rotationSel,
    el('label', {}, [labelsBox, ' labels']),
    el('label', {}, [gridBox, ' hex grid']),
    el('label', { title: 'fire flicker, smoke, light pools, sparks, moving parts' }, [lifeBox, ' life']),
    jump,
    resetAll,
    el('span', {
      className: 'note',
      textContent: 'drag to pan · wheel to zoom · click a thing to edit its ground',
    }),
  );

  // ---- Input ------------------------------------------------------------------------
  let drag: { x: number; y: number; moved: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, moved: 0 };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    renderer.panBy(e.clientX - drag.x, e.clientY - drag.y);
    drag.moved += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y);
    drag.x = e.clientX;
    drag.y = e.clientY;
  });
  canvas.addEventListener('pointerup', (e) => {
    if (drag && drag.moved < 5) {
      const rect = canvas.getBoundingClientRect();
      const tile = renderer.pickTile(e.clientX - rect.left, e.clientY - rect.top);
      const item = tile ? gallery.itemAt(tile.col, tile.row) : null;
      api.select(item?.id ?? null);
    }
    drag = null;
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      renderer.zoomBy(Math.exp(-e.deltaY * 0.0015));
    },
    { passive: false },
  );

  // ---- API for agents ---------------------------------------------------------------
  /** Lay the gallery out again for a new variant or rotation: same tiles, and the ground edits that still have their item. */
  function relayout(): void {
    const edits = [...gallery.edits];
    gallery = new Gallery({ manifest, buildingTypes, goods, variant, rotation, stress, walkers });
    for (const [id, e] of edits) if (gallery.item(id)) gallery.edits.set(id, e);
    gallery.edit('', null);
    selected = selected ? (gallery.item(selected.id) ?? null) : null;
    sendWorld(false);
    renderer.loadChunks(
      Array.from({ length: gallery.widthChunks * gallery.heightChunks }, (_, i) => gallery.chunk(i)),
    );
    buildLabels();
    highlight();
  }

  const api: GalleryApi = {
    renderer,
    get gallery() {
      return gallery;
    },
    select(id) {
      selected = id ? (gallery.item(id) ?? null) : null;
      if (selected) showPanel(selected);
      else panel.hidden = true;
      highlight();
    },
    setTerrain(id, edit) {
      const item = gallery.item(id);
      if (!item) throw new Error(`No gallery item "${id}"`);
      reload(gallery.edit(id, edit ? { ...editOf(item), ...edit } : null));
    },
    focus(id, zoom) {
      const item = gallery.item(id);
      if (!item) throw new Error(`No gallery item "${id}"`);
      renderer.lookAt(item.col, item.row);
      if (zoom !== undefined) renderer.setZoom(zoom);
    },
    pause(p) {
      paused = p;
      play.textContent = p ? 'Play' : 'Pause';
    },
    step(ms = 50) {
      api.pause(true);
      clockMs += ms;
    },
    setClock(ms) {
      api.pause(true);
      clockMs = ms;
    },
    setSeason(season) {
      renderer.setOverride('season', season);
      seasonSel.value = season ?? 'follow';
    },
    setHour(h) {
      renderer.setOverride('hour', h);
      if (h !== null) {
        hour.value = String(h);
        hourOut.textContent = String(h);
      }
    },
    setVariant(v) {
      variant = v;
      variantSel.value = String(v);
      relayout();
    },
    setRotation(r) {
      rotation = r;
      rotationSel.value = String(r);
      relayout();
    },
    labels(on) {
      showLabels = on;
      labelsBox.checked = on;
    },
    life(on) {
      renderer.setOverlay('life', on);
      lifeBox.checked = on;
    },
    async bench(frames = 120, captures = 20, overlay = 'life') {
      const waitFrames = (n: number) =>
        new Promise<void>((resolve) => {
          const until = frameCount + n;
          const check = () => (frameCount >= until ? resolve() : requestAnimationFrame(check));
          check();
        });
      const run = async (): Promise<BenchResult> => {
        await waitFrames(30);
        const start = timings.length;
        await waitFrames(frames);
        const got = timings.slice(start);
        const mean = (k: 0 | 1) => got.reduce((a, t) => a + t[k], 0) / Math.max(1, got.length);
        renderer.capture();
        const t0 = performance.now();
        for (let i = 0; i < captures; i++) renderer.capture();
        const captureMs = (performance.now() - t0) / captures;
        return { frameMs: mean(0), renderCpuMs: mean(1), captureMs };
      };
      const set = (on: boolean) => (overlay === 'life' ? api.life(on) : renderer.setOverlay(overlay, on));
      const was = renderer.overlays()[overlay] ?? true;
      set(true);
      const on = await run();
      set(false);
      const off = await run();
      set(was);
      const round = (r: BenchResult) =>
        Object.fromEntries(
          Object.entries(r).map(([k, v]) => [k, Math.round(v * 100) / 100]),
        ) as unknown as BenchResult;
      return { on: round(on), off: round(off) };
    },
    ready: () =>
      new Promise<void>((resolve) => {
        const check = () => {
          if (renderer.wantedChunks(1).length === 0 && renderer.assetStatus().loading === 0) resolve();
          else setTimeout(check, 100);
        };
        check();
      }),
  };
  window.gallery = api;

  // ---- Frame loop -------------------------------------------------------------------
  let lastWalk = 0;
  /** Per frame: interval since the last frame and CPU time in render(), in ms (for bench). */
  const timings: [number, number][] = [];
  let frameCount = 0;
  let lastFrame = performance.now();
  const frame = () => {
    const begin = performance.now();
    frameCount++;
    tickClock();
    const wanted = renderer.wantedChunks(6);
    if (wanted.length > 0) renderer.loadChunks(wanted.map((i) => gallery.chunk(i)));
    // The game's walkers step a tile every ~0.7 s of the animation clock, as porters do.
    if (clockMs - lastWalk > 700 || clockMs < lastWalk) {
      lastWalk = clockMs;
      renderer.update(gallery.stepWalkers());
    }
    const r0 = performance.now();
    renderer.render(1);
    if (timings.length < 100_000) timings.push([begin - lastFrame, performance.now() - r0]);
    lastFrame = begin;
    placeLabels();
    const cam = renderer.camera();
    const assets = renderer.assetStatus();
    status.textContent =
      `${renderer.backend}  camera ${cam.col},${cam.row}  zoom ${cam.zoom.toFixed(2)}  ` +
      `${paused ? 'paused' : 'playing'}  t ${(clockMs / 1000).toFixed(2)} s` +
      (assets.loading > 0 ? `  models loading ${assets.loading}` : '') +
      (assets.failed.length > 0 ? `\nfailed: ${assets.failed.join(', ')}` : '');
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

main().catch((error: unknown) => {
  console.error(error);
  status.textContent = `The gallery failed: ${error instanceof Error ? error.message : String(error)}`;
});
