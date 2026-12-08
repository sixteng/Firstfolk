import type { WorldChunkData, WorldSnapshot } from '@game/world';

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
  dispose(): void;
}

export interface RendererOptions {
  /** Draw the hidden mineral deposits. A debug view: players never see this. */
  showDeposits?: boolean;
}
