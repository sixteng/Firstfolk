import { BORDER_CASING, BORDER_COLOUR, hexCss, type MapImage } from '@game/renderer';
import { offsetToWorld } from '@game/world';
import { el } from './dom';

/**
 * The minimap: the map from above in the bottom left corner, with networks in
 * their map colours, buildings, pins where a warning is about, and a frame
 * around what the view shows. Click or drag on it to move the view; the wheel
 * or its buttons show more or less of the map. It only reads: the renderer
 * paints the land, the player UI passes the marks.
 */
export interface MinimapPin {
  col: number;
  row: number;
  /** What is wrong there, as the pin's tip. */
  text: string;
  severity: 'warn' | 'danger';
}

export interface MinimapMarks {
  areas: { col: number; row: number; radius: number; colour: string }[];
  /** The player's land; one border goes around all of it. */
  claims: { col: number; row: number; radius: number }[];
  depots: { col: number; row: number; colour: string; hq: boolean }[];
  /** Everything else that was built. `site`: still being built. */
  buildings: { col: number; row: number; site: boolean }[];
  /** Where the headquarters may go, before there is one. */
  starts: { col: number; row: number }[];
  startRadius: number;
  pins: MinimapPin[];
}

/** The tile in the middle of the view, and how much ground the view covers in world units. */
export interface MinimapView {
  col: number;
  row: number;
  width: number;
  depth: number;
}

export interface MinimapHost {
  lookAt(col: number, row: number): void;
  /** A click on a pin. */
  openPin(pin: MinimapPin): void;
  keyHint: string;
}

export interface Minimap {
  readonly element: HTMLElement;
  setMarks(marks: MinimapMarks): void;
  /** Draw if anything changed. `image` is asked for only while the minimap shows, at most twice a second. */
  draw(image: () => MapImage | null, view: MinimapView): void;
  /** Fold it away or bring it back. */
  toggle(): void;
}

/** A piece of the map in world units (as `offsetToWorld`). */
export interface MapWindow {
  x: number;
  y: number;
  w: number;
  h: number;
}

const SQRT3 = Math.sqrt(3);
/** The canvas in CSS pixels: a square map's shape (its rows are closer than its columns). */
const WIDTH = 230;
const HEIGHT = 200;
/** How near a pin, in pixels, a click counts as on it. */
const PIN_REACH = 7;
const STORE = 'firstfolk.minimap';

/** How many tiles across the minimap may show: doubling steps, then the whole map. */
export function minimapSpans(cols: number): number[] {
  const spans: number[] = [];
  for (let span = 128; span < cols; span *= 2) spans.push(span);
  return [...spans, cols];
}

/**
 * The piece of the map to show: `w` by `h`, never past the map's edge, moved
 * from where it was only as far as it takes to keep the view's middle within
 * the inner half. So a click near the middle doesn't move the map under the pointer.
 */
export function minimapWindow(
  before: MapWindow | null,
  centre: { x: number; y: number },
  size: { w: number; h: number },
  world: { w: number; h: number },
): MapWindow {
  const axis = (from: number | null, at: number, span: number, whole: number): number => {
    if (span >= whole) return (whole - span) / 2;
    const start =
      from === null ? at - span / 2 : Math.min(at - span / 4, Math.max(at - (span * 3) / 4, from));
    return Math.min(whole - span, Math.max(0, start));
  };
  const same = before && before.w === size.w && before.h === size.h ? before : null;
  return {
    x: axis(same?.x ?? null, centre.x, size.w, world.w),
    y: axis(same?.y ?? null, centre.y, size.h, world.h),
    ...size,
  };
}

/** The tile under a point of the minimap (0..1 across and down), kept on the map. */
export function minimapTile(
  window: MapWindow,
  fx: number,
  fy: number,
  cols: number,
  rows: number,
): { col: number; row: number } {
  const clamp = (n: number, max: number) => Math.min(max - 1, Math.max(0, n));
  const row = clamp(Math.round((window.y + fy * window.h) / 1.5), rows);
  const col = clamp(Math.round((window.x + fx * window.w) / SQRT3 - 0.5 * (row & 1)), cols);
  return { col, row };
}

/** The corners after the first (east) of a hexagon of radius 1. */
const HEX_CORNERS = [
  [0.5, SQRT3 / 2],
  [-0.5, SQRT3 / 2],
  [-1, 0],
  [-0.5, -SQRT3 / 2],
  [0.5, -SQRT3 / 2],
] as const;

const NO_MARKS: MinimapMarks = {
  areas: [],
  claims: [],
  depots: [],
  buildings: [],
  starts: [],
  startRadius: 0,
  pins: [],
};

/** A picture on a canvas of its own, so it can be drawn scaled. */
function picture(pixels: Uint8ClampedArray<ArrayBuffer>, w: number, h: number): HTMLCanvasElement {
  const canvas = el('canvas', { width: w, height: h });
  canvas.getContext('2d')!.putImageData(new ImageData(pixels, w, h), 0, 0);
  return canvas;
}

export function createMinimap(host: MinimapHost): Minimap {
  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem(STORE) ?? '{}') as { folded?: unknown; span?: unknown };
    } catch {
      return {};
    }
  })();
  let folded = saved.folded === true;
  /** Tiles across; the nearest step the map has. */
  let span = typeof saved.span === 'number' ? saved.span : 256;
  const save = () => {
    try {
      localStorage.setItem(STORE, JSON.stringify({ folded, span }));
    } catch {
      // Storage is off: it opens as usual next time.
    }
  };

  const element = el('div', { id: 'ui-minimap', class: 'ff-panel', hidden: true });
  const canvas = el('canvas', { role: 'img', 'aria-label': 'Minimap: click to move the view' });
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = WIDTH * ratio;
  canvas.height = HEIGHT * ratio;
  const name = el('span', { class: 'name' });
  const nearer = el('button', { class: 'small quiet', 'aria-label': 'Show less of the map' }, '+');
  const farther = el('button', { class: 'small quiet', 'aria-label': 'Show more of the map' }, '−');
  const title = el('div', { class: 'ff-title' }, name, el('span', { class: 'steps' }, farther, nearer));
  element.append(title, canvas);

  let marks = NO_MARKS;
  let marksVersion = 0;
  let marksKey = '';
  let image: MapImage | null = null;
  let imageAt = -Infinity;
  let land: HTMLCanvasElement | null = null;
  let landOf: MapImage['pixels'] | null = null;
  const squares = new Map<number, { of: Uint8ClampedArray; canvas: HTMLCanvasElement }>();
  let shown: MapWindow | null = null;
  let drawn = '';
  let dragging = false;
  /** The pin under the button while it is down. */
  let pressed: { pin: MinimapPin; x: number; y: number } | null = null;

  const cols = () => (image ? image.w * image.cellTiles : 0);
  const rows = () => (image ? image.h * image.cellTiles : 0);
  const steps = () => minimapSpans(cols());
  /** The step in use: the largest that is no wider than what was picked. */
  const step = () => {
    const all = steps();
    return Math.max(
      0,
      all.findLastIndex((s) => s <= span),
    );
  };
  const zoom = (by: number) => {
    if (!image) return;
    const all = steps();
    span = all[Math.min(all.length - 1, Math.max(0, step() + by))]!;
    save();
    head();
  };
  const head = () => {
    name.textContent = `${folded ? '▸' : '▾'} Map`;
    title.title = `Click to ${folded ? 'unfold' : 'fold'} (${host.keyHint})`;
    element.classList.toggle('folded', folded);
    nearer.disabled = step() === 0;
    farther.disabled = step() === steps().length - 1;
    nearer.title = 'Show less of the map, closer';
    farther.title = 'Show more of the map';
  };
  const toggle = () => {
    folded = !folded;
    drawn = '';
    save();
    head();
  };
  title.onclick = toggle;
  for (const [button, by] of [
    [nearer, -1],
    [farther, 1],
  ] as const)
    button.onclick = (e) => {
      e.stopPropagation();
      // Space would press it again instead of pausing.
      button.blur();
      zoom(by);
    };

  const at = (e: MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    return { fx: (e.clientX - r.left) / r.width, fy: (e.clientY - r.top) / r.height };
  };
  const pinAt = (e: MouseEvent): MinimapPin | null => {
    if (!shown) return null;
    const { fx, fy } = at(e);
    let best: MinimapPin | null = null;
    let near = PIN_REACH;
    for (const pin of marks.pins) {
      const p = offsetToWorld(pin.col, pin.row);
      const away = Math.hypot(
        ((p.x - shown.x) / shown.w - fx) * WIDTH,
        ((p.y - shown.y) / shown.h - fy) * HEIGHT,
      );
      if (away > near) continue;
      near = away;
      best = pin;
    }
    return best;
  };
  const go = (e: MouseEvent) => {
    if (!shown || !image) return;
    const { fx, fy } = at(e);
    const tile = minimapTile(shown, fx, fy, cols(), rows());
    host.lookAt(tile.col, tile.row);
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    // On a pin: a click opens it, a drag still moves the view.
    const pin = pinAt(e);
    pressed = pin ? { pin, x: e.clientX, y: e.clientY } : null;
    if (pin) return;
    dragging = true;
    go(e);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (pressed && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > PIN_REACH) {
      pressed = null;
      dragging = true;
    }
    if (dragging) return go(e);
    if (pressed) return;
    const pin = pinAt(e);
    canvas.title = pin ? pin.text : 'Click or drag to move the view, wheel to show more or less';
    canvas.classList.toggle('on-pin', pin !== null);
  });
  const drop = () => {
    dragging = false;
    pressed = null;
  };
  canvas.addEventListener('pointerup', () => {
    const pin = pressed?.pin;
    drop();
    if (pin) host.openPin(pin);
  });
  canvas.addEventListener('pointercancel', drop);
  canvas.addEventListener('lostpointercapture', drop);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (e.deltaY !== 0) zoom(e.deltaY > 0 ? 1 : -1);
    },
    { passive: false },
  );

  /** The border's own canvas: the land's outline is what is left after cutting a smaller copy out of a bigger one. */
  const outline = el('canvas', { width: WIDTH * ratio, height: HEIGHT * ratio });
  function border(g: CanvasRenderingContext2D, X: (x: number) => number, Y: (y: number) => number): void {
    if (marks.claims.length === 0) return;
    const b = outline.getContext('2d')!;
    const fill = (grow: number, colour: string) => {
      b.fillStyle = colour;
      b.beginPath();
      for (const c of marks.claims) {
        const p = offsetToWorld(c.col, c.row);
        // Every tile within so many steps makes a big hexagon with corners east and west.
        const r = (c.radius + 0.5) * SQRT3;
        const rx = Math.max(1, X(p.x + r) - X(p.x) + grow);
        const ry = Math.max(1, Y(p.y + r) - Y(p.y) + grow);
        b.moveTo(X(p.x) + rx, Y(p.y));
        for (const [cx, cy] of HEX_CORNERS) b.lineTo(X(p.x) + cx * rx, Y(p.y) + cy * ry);
        b.closePath();
      }
      b.fill();
    };
    b.setTransform(ratio, 0, 0, ratio, 0, 0);
    b.globalCompositeOperation = 'source-over';
    b.clearRect(0, 0, WIDTH, HEIGHT);
    fill(1, hexCss(BORDER_CASING));
    fill(0.2, hexCss(BORDER_COLOUR));
    b.globalCompositeOperation = 'destination-out';
    fill(-1.4, '#000');
    g.drawImage(outline, 0, 0, WIDTH, HEIGHT);
  }

  function paint(map: MapImage, win: MapWindow, view: MinimapView): void {
    const g = canvas.getContext('2d')!;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.fillStyle = '#2c5d8a';
    g.fillRect(0, 0, WIDTH, HEIGHT);
    const sx = WIDTH / win.w;
    const sy = HEIGHT / win.h;
    const X = (x: number) => (x - win.x) * sx;
    const Y = (y: number) => (y - win.y) * sy;
    g.imageSmoothingEnabled = true;

    if (landOf !== map.pixels) {
      land = picture(map.pixels, map.w, map.h);
      landOf = map.pixels;
      squares.clear();
    }
    const cellW = map.cellTiles * SQRT3;
    const cellH = map.cellTiles * 1.5;
    g.drawImage(land!, X(0), Y(0), map.w * cellW * sx, map.h * cellH * sy);

    // Chunks the view has been to are sharper.
    const chunkTiles = 64;
    const across = cols() / chunkTiles;
    for (const [index, pixels] of map.chunks) {
      const x = X((index % across) * chunkTiles * SQRT3);
      const y = Y(Math.floor(index / across) * chunkTiles * 1.5);
      const w = chunkTiles * SQRT3 * sx;
      const h = chunkTiles * 1.5 * sy;
      if (x + w < 0 || y + h < 0 || x > WIDTH || y > HEIGHT) continue;
      let square = squares.get(index);
      if (!square || square.of !== pixels) {
        square = { of: pixels, canvas: picture(pixels, map.chunkPixels, map.chunkPixels) };
        squares.set(index, square);
      }
      // Whole pixels, or hairlines show between squares.
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      g.drawImage(square.canvas, x0, y0, Math.ceil(x + w) - x0, Math.ceil(y + h) - y0);
    }

    const dot = (col: number, row: number, r: number, fill: string, rim?: string) => {
      const p = offsetToWorld(col, row);
      g.beginPath();
      g.arc(X(p.x), Y(p.y), r, 0, Math.PI * 2);
      g.fillStyle = fill;
      g.fill();
      if (!rim) return;
      g.strokeStyle = rim;
      g.lineWidth = 1.5;
      g.stroke();
    };
    const ring = (col: number, row: number, radius: number, colour: string, fill: number) => {
      const p = offsetToWorld(col, row);
      const r = (radius + 0.5) * SQRT3;
      g.beginPath();
      g.ellipse(X(p.x), Y(p.y), Math.max(3, r * sx), Math.max(3, r * sy), 0, 0, Math.PI * 2);
      g.globalAlpha = fill;
      g.fillStyle = colour;
      g.fill();
      g.globalAlpha = 1;
      g.strokeStyle = colour;
      g.lineWidth = 1.5;
      g.stroke();
    };
    for (const s of marks.starts) ring(s.col, s.row, marks.startRadius, '#e3c35a', 0.3);
    for (const a of marks.areas) ring(a.col, a.row, a.radius, a.colour, 0.28);
    border(g, X, Y);
    // Single buildings only where they don't run together into one blot.
    if (sx * SQRT3 > 0.3)
      for (const b of marks.buildings) dot(b.col, b.row, 1.4, b.site ? '#c9b48c' : '#fff6e0');
    for (const d of marks.depots) dot(d.col, d.row, d.hq ? 4 : 2.8, d.colour, '#fff6e0');
    for (const p of marks.pins)
      dot(p.col, p.row, 3, p.severity === 'danger' ? '#c8402a' : '#f0b429', '#2b1a0c');

    // What the view shows, at least big enough to see.
    const c = offsetToWorld(view.col, view.row);
    const w = Math.max(6, view.width * sx);
    const h = Math.max(5, view.depth * sy);
    const x = X(c.x) - w / 2;
    const y = Y(c.y) - h / 2;
    g.strokeStyle = 'rgb(43 26 12 / 0.7)';
    g.lineWidth = 3.5;
    g.strokeRect(x, y, w, h);
    g.strokeStyle = '#fff6e0';
    g.lineWidth = 1.5;
    g.strokeRect(x, y, w, h);
  }

  return {
    element,
    toggle,
    setMarks(next) {
      const key = JSON.stringify(next);
      if (key === marksKey) return;
      marksKey = key;
      marks = next;
      marksVersion++;
    },
    draw(ask, view) {
      if (folded && image) return;
      const now = performance.now();
      if (now - imageAt >= 500) {
        imageAt = now;
        const first = image === null;
        image = ask();
        element.hidden = image === null;
        if (first && image) head();
      }
      if (!image || folded || element.offsetWidth === 0) return;
      const world = { w: cols() * SQRT3, h: rows() * 1.5 };
      const across = steps()[step()]! * SQRT3;
      // While dragging the map holds still, or it would run away under the pointer.
      if (!dragging || !shown)
        shown = minimapWindow(
          shown,
          offsetToWorld(view.col, view.row),
          { w: across, h: (across * HEIGHT) / WIDTH },
          world,
        );
      const key = [
        image.version,
        marksVersion,
        ...[shown.x, shown.y, shown.w, view.col, view.row, view.width, view.depth].map((n) => n.toFixed(2)),
      ].join();
      if (key === drawn && landOf === image.pixels) return;
      drawn = key;
      paint(image, shown, view);
    },
  };
}

export const MINIMAP_CSS = `
#ui-minimap {
  position: fixed; left: 10px; bottom: var(--ui-left-bottom, 10px); width: 250px; padding: 8px; box-sizing: border-box; z-index: 2;
}
#ui-minimap[hidden] { display: none; }
/* like the goals: under the network panel and the Storage window there is no room for it */
#ui-network:not([hidden]) ~ #ui-minimap, #ui-stock:not([hidden]) ~ #ui-minimap { display: none; }
/* the open build menu reaches over this corner unless the screen is wide */
@media (max-width: 1640px) { #ui-palette:not([hidden]) ~ #ui-minimap { visibility: hidden; } }
#ui-minimap .ff-title { margin: -8px -8px 6px; padding: 5px 10px 6px; cursor: pointer; font-size: 15px; }
#ui-minimap .steps { display: inline-flex; gap: 4px; }
#ui-minimap .steps button { padding: 1px 8px 2px; min-width: 26px; }
#ui-minimap canvas { display: block; width: 100%; aspect-ratio: ${WIDTH} / ${HEIGHT}; border-radius: 4px; cursor: crosshair; touch-action: none; }
#ui-minimap canvas.on-pin { cursor: pointer; }
#ui-minimap.folded canvas, #ui-minimap.folded .steps { display: none; }
#ui-minimap.folded .ff-title { margin-bottom: -8px; border-radius: calc(var(--ff-radius) - 4px); }
@media (max-width: 700px), (max-height: 520px) { #ui-minimap { display: none; } }
`;
