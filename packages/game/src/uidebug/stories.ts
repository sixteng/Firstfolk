/**
 * Stories for the UI gallery (ui-debug.html, dev server only): each UI part
 * shown in its states, Storybook style. A part's stories live beside it in a
 * `*.stories.ts` file that default-exports `stories(...)`; the gallery finds
 * every such file by itself, so a new panel only needs its stories file.
 */
import type { World, WorldName } from './worlds';

export interface StoryContext {
  /** The frame's body. Mount the UI here; it fills the frame like the game's window. */
  readonly root: HTMLElement;
  /** A played game to read data from (see worlds.ts). */
  world(name: WorldName): Promise<World>;
  /** Note something the UI did that a real game would act on (a command, a launch). */
  action(text: string): void;
}

export interface Story {
  /** Short state name: "Empty", "Under construction", "Narrow screen". */
  name: string;
  /** What to look for in this state. */
  notes?: string;
  /** Frame size in CSS pixels; the gallery's size picker can override the width. */
  width?: number;
  height?: number;
  render(ctx: StoryContext): void | Promise<void>;
}

export interface StoryGroup {
  /** The UI part: "Build menu", "Building panel · Depot". */
  title: string;
  /** Source files (from src/) these stories show, for the coverage test. */
  covers: string[];
  stories: Story[];
}

export function stories(title: string, covers: string[], list: Story[]): StoryGroup {
  return { title, covers, stories: list };
}

export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** A story's id in URLs: group/story. */
export const storyId = (group: StoryGroup, story: Story) => `${slug(group.title)}/${slug(story.name)}`;

export const DEFAULT_SIZE = { width: 1280, height: 800 };
