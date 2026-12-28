import type { Hasher } from '@game/sim';

/** What a place command puts down. Vetoes may treat them differently (a house needs a depot area). */
export const BUILD_KINDS = ['hq', 'house', 'depot', 'building'] as const;
export type BuildKind = (typeof BUILD_KINDS)[number];

/**
 * The building type to ask the rules with for "could a mine go here?" when
 * the exact type isn't known: any building mountain ground takes.
 */
export const ANY_MOUNTAIN_BUILDING = '*';

/**
 * One rule of "can I build here?". Any veto can say no. Vetoes run by
 * priority, then id, never in registration order, so every machine gets the
 * same first reason. The reason is a short code such as "occupied"; the UI
 * turns it into words.
 */
export interface BuildVeto {
  id: string;
  /** Lower runs first. World's ground rules are 0. */
  priority: number;
  /**
   * It is about the ground and what stands there, so it holds for everyone who
   * builds. Left out: a rule for the player only (their land, what they unlocked).
   */
  anyone?: boolean;
  /**
   * `type` names what exactly goes up (a building type, "trade-house"), when the caller knows it: unlocks and mountain ground care.
   * `rotation` (0..5 steps of 60°) is the way the player turned it; left out, World picks the door.
   */
  check(col: number, row: number, kind: BuildKind, type?: string, rotation?: number): string | null;
}

export interface BuildConfig {
  /** Terrain names nothing can be built on. */
  unbuildableTerrains: string[];
  /** Steepest height step to any neighbour that still takes a building. */
  maxSlope: number;
  /**
   * Mountain ground: only these building types (kind "building") go on these
   * terrains, and they may stand on steeper ground. No terrains: no such rule.
   */
  mountain: {
    terrains: string[];
    /**
     * Types allowed there: mines, quarries, the prospector's hut, the mountain
     * depot. Any kind may name its type (a depot names "mountain-depot").
     */
    buildings: string[];
    /** Types that go ONLY on these terrains (the mountain depot). Must be in `buildings` too. */
    only: string[];
    /** Steepest height step to a neighbour there (instead of maxSlope). */
    maxSlope: number;
  };
  /**
   * The HQ must stand within this many tiles of a start position: the area
   * the map's fair start was made for. 0 or left out: anywhere (sandbox).
   */
  startZoneRadius?: number;
}

/** A place command the rules turned down, for the player's HUD. */
export interface BuildRejection {
  /** Counts up from 1 over the game, so the UI can tell new rejections from old. */
  seq: number;
  tick: number;
  kind: BuildKind;
  col: number;
  row: number;
  reason: string;
}

/** How many recent rejections the snapshot carries. */
const KEEP_REJECTIONS = 8;

export class BuildRules {
  private readonly vetoes: BuildVeto[] = [];
  readonly rejections: BuildRejection[] = [];
  private seq = 0;

  add(veto: BuildVeto): void {
    if (this.vetoes.some((v) => v.id === veto.id)) throw new Error(`Build veto "${veto.id}" added twice`);
    if (!Number.isInteger(veto.priority))
      throw new Error(`Build veto "${veto.id}": priority must be an integer`);
    this.vetoes.push(veto);
    this.vetoes.sort((a, b) => a.priority - b.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  /** The first veto's reason, or null if the tile takes it. `others`: for someone who is not the player. */
  check(
    col: number,
    row: number,
    kind: BuildKind,
    type?: string,
    rotation?: number,
    others = false,
  ): string | null {
    for (const veto of this.vetoes) {
      if (others && !veto.anyone) continue;
      const reason = veto.check(col, row, kind, type, rotation);
      if (reason !== null) return reason;
    }
    return null;
  }

  reject(tick: number, kind: BuildKind, col: number, row: number, reason: string): void {
    this.rejections.push({ seq: ++this.seq, tick, kind, col, row, reason });
    if (this.rejections.length > KEEP_REJECTIONS) this.rejections.shift();
  }

  hash(h: Hasher): void {
    h.u32(this.seq).u32(this.rejections.length);
    for (const r of this.rejections) h.u32(r.tick).string(r.kind).i32(r.col).i32(r.row).string(r.reason);
  }
}

export const isBuildKind = (v: unknown): v is BuildKind =>
  typeof v === 'string' && (BUILD_KINDS as readonly string[]).includes(v);
