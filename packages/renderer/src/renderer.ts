import type { WorldChunkData, WorldSnapshot } from '@game/world';

/** How a highlighted tile is drawn. */
export type HighlightStyle = 'hover' | 'valid' | 'invalid' | 'selected' | 'area' | 'site';

/** A tile the UI wants marked, for hover, placement previews and selection. */
export interface Highlight {
  col: number;
  row: number;
  style: HighlightStyle;
}

/** The parts of a simulation snapshot the renderer draws. */
export interface FrameSnapshot {
  tick: number;
  world?: WorldSnapshot;
}

/**
 * Draws the game. Reads snapshots only, never changes game state: anything the
 * player does goes to the simulation as a command. Any implementation (three.js
 * now, something custom or native later) can replace another without touching game code.
 */
export interface Renderer {
  /** Graphics backend in use, for display and bug reports. */
  readonly backend: string;
  /** A new simulation snapshot arrived. */
  update(snapshot: FrameSnapshot): void;
  /**
   * Map chunks the camera needs and doesn't have yet, nearest first. What is
   * drawn depends only on the camera; asking for chunks never changes the game.
   */
  wantedChunks(max: number): number[];
  /** Chunk data that arrived for a `wantedChunks` request. */
  loadChunks(chunks: readonly WorldChunkData[]): void;
  /** Draw a frame. `alpha` in [0, 1] is how far we are from the last snapshot towards the next. */
  render(alpha: number): void;
  /** Canvas size in CSS pixels. */
  resize(width: number, height: number): void;
  panBy(dxPixels: number, dyPixels: number): void;
  zoomBy(factor: number): void;
  /** Centre the camera on a tile. */
  lookAt(col: number, row: number): void;
  /** Set the zoom, clamped to `zoomRange`. 1 shows about 60 world units top to bottom. */
  setZoom(zoom: number): void;
  readonly zoomRange: { min: number; max: number; detail: number };
  /** The tile at the centre of the view, and the zoom. */
  camera(): { col: number; row: number; zoom: number };
  /** Debug overlays by name, and whether each is on. */
  overlays(): Record<string, boolean>;
  setOverlay(name: string, on: boolean): void;
  /** The tile under a canvas point (CSS pixels from the canvas's top left), or null if none is there. */
  pickTile(x: number, y: number): { col: number; row: number } | null;
  /** Replace the highlighted tiles. The UI decides what is marked; the renderer only draws it. */
  setHighlights(list: readonly Highlight[]): void;
  /** Draw a frame now and return it as a PNG data URL. Only the 3D view, no HTML on top. */
  capture(): string;
  dispose(): void;
}

export interface RendererOptions {
  /** Draw the hidden mineral deposits. A debug view: players never see this. */
  showDeposits?: boolean;
}
