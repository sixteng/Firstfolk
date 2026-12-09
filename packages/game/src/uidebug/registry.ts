import { slug, storyId, type Story, type StoryGroup } from './stories';

/**
 * Every `*.stories.ts` under src/, found at build time: a new file shows up in
 * the gallery by itself. Each default-exports one group or a list of them.
 */
const files = import.meta.glob<{ default: StoryGroup | StoryGroup[] }>('../**/*.stories.ts', { eager: true });

export interface StoryEntry {
  id: string;
  group: StoryGroup;
  story: Story;
  /** The stories file, from src/. */
  file: string;
}

export const GROUPS: StoryGroup[] = [];
export const ENTRIES: StoryEntry[] = [];

for (const path of Object.keys(files).sort()) {
  const exported = files[path]!.default;
  for (const group of Array.isArray(exported) ? exported : [exported]) {
    if (!group?.stories) throw new Error(`${path} must default-export stories(...)`);
    GROUPS.push(group);
    for (const story of group.stories) {
      ENTRIES.push({ id: storyId(group, story), group, story, file: path.replace(/^\.\.\//, '') });
    }
  }
}
GROUPS.sort((a, b) => (a.title < b.title ? -1 : 1));
ENTRIES.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group));

export const groupId = (group: StoryGroup) => slug(group.title);
