/**
 * UI gallery: a debug page (ui-debug.html, dev server only) that shows every
 * part of the player UI in its states, Storybook style, from the stories
 * files beside each part (see stories.ts). Each story runs in its own frame
 * (ui-debug.html?frame=<id>) at a chosen screen size, so media queries,
 * fixed positions and window listeners behave as in the game. The page plays
 * the stories' worlds once and lends them to the frames.
 */
import '../ui/theme.css';
import { ENTRIES, GROUPS, groupId, type StoryEntry } from './registry';
import { DEFAULT_SIZE, type StoryContext } from './stories';
import { getWorld, localWorld } from './worlds';

/** What a story frame tells the gallery. */
type FrameNews = { type: 'ready' } | { type: 'error'; text: string } | { type: 'action'; text: string };
type FrameMessage = FrameNews & { source: 'ui-debug'; id: string };

declare global {
  interface Window {
    /** The gallery, for agents: list stories, open one, see which failed. */
    uiDebug?: {
      list(): { id: string; group: string; story: string }[];
      /** Show one story; `width` in CSS pixels or 0 for its own size. */
      open(id: string, width?: number): void;
      /** Show every story of a part side by side. */
      openAll(group: string): void;
      /** Stories that loaded (ok) or threw (the error), so far. */
      status(): Record<string, string>;
    };
  }
}

// ---------------------------------------------------------------- frame ----

async function runFrame(id: string): Promise<void> {
  const post = (m: FrameNews) => window.parent.postMessage({ source: 'ui-debug', id, ...m }, location.origin);
  document.head.append(
    Object.assign(document.createElement('style'), {
      textContent: `
html, body { margin: 0; height: 100%; overflow: hidden; font-family: system-ui, sans-serif; }
/* Where the map would be: a quiet meadow so panels read as they do over the game. */
body { background: radial-gradient(ellipse at 40% 35%, #7d9a5c 0%, #5c7a45 45%, #3f5a35 100%); }
.gallery-map { display: block; position: fixed; inset: 0; width: 100%; height: 100%; }
.gallery-error { position: fixed; inset: 12px; z-index: 99; padding: 12px; overflow: auto; white-space: pre-wrap;
  background: #2b0f0f; color: #ffb4a8; border: 2px solid #c0392b; font: 12px/1.5 ui-monospace, monospace; }
.gallery-loading { position: fixed; left: 12px; bottom: 12px; color: #fff6e0; font: 12px system-ui; opacity: 0.8; }`,
    }),
  );
  const fail = (error: unknown) => {
    const text = error instanceof Error ? `${error.message}\n\n${error.stack ?? ''}` : String(error);
    document.body.append(
      Object.assign(document.createElement('pre'), { className: 'gallery-error', textContent: text }),
    );
    document.body.dataset['story'] = 'error';
    post({ type: 'error', text: error instanceof Error ? error.message : String(error) });
  };
  window.addEventListener('error', (e) => fail(e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => fail(e.reason));

  freezeForStills(post);

  const entry = ENTRIES.find((e) => e.id === id);
  if (!entry) {
    fail(new Error(`No story "${id}"`));
    return;
  }
  document.title = `${entry.group.title} · ${entry.story.name}`;
  const loading = Object.assign(document.createElement('div'), {
    className: 'gallery-loading',
    textContent: 'Playing the world…',
  });
  document.body.append(loading);
  const ctx: StoryContext = {
    root: document.body,
    world: getWorld,
    action: (text) => post({ type: 'action', text }),
  };
  try {
    await entry.story.render(ctx);
    loading.remove();
    document.body.dataset['story'] = 'ready';
    post({ type: 'ready' });
  } catch (error) {
    loading.remove();
    fail(error);
  }
}

/**
 * A story is a still: toasts that hide after a few seconds stay up, and
 * settings the UI saves don't reach the game's real preferences (same origin,
 * same storage), they are logged instead.
 */
function freezeForStills(post: (m: { type: 'action'; text: string }) => void): void {
  const realTimeout = window.setTimeout.bind(window);
  const STILL_MS = 2000;
  window.setTimeout = ((handler: TimerHandler, ms?: number, ...args: unknown[]) =>
    (ms ?? 0) >= STILL_MS ? 0 : realTimeout(handler, ms, ...args)) as typeof window.setTimeout;
  Storage.prototype.setItem = function (key: string) {
    post({ type: 'action', text: `(not saved: gallery) storage ${key}` });
  };
}

// -------------------------------------------------------------- gallery ----

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}

const GALLERY_CSS = `
html, body { margin: 0; height: 100%; overflow: hidden; background: #1d2329; color: #e8e2d4; font: 13px/1.45 system-ui, sans-serif; }
#g { display: grid; grid-template: "side bar" auto "side stage" 1fr "side log" auto / 270px 1fr; height: 100%; }
#side { grid-area: side; overflow: auto; background: #161b20; border-right: 1px solid #333c45; padding: 10px 0; }
#side h1 { font-size: 15px; margin: 0 12px 8px; color: #f2ead8; }
#side input { margin: 0 12px 8px; width: calc(100% - 24px); box-sizing: border-box; padding: 5px 8px; background: #0f1317;
  color: inherit; border: 1px solid #3a444e; border-radius: 4px; font: inherit; }
#side .group { margin-top: 6px; }
#side .group > button { all: unset; display: block; box-sizing: border-box; width: 100%; padding: 3px 12px; cursor: pointer;
  font-weight: 600; color: #d9c39a; font-size: 12px; text-transform: uppercase; letter-spacing: 0.03em; }
#side .group > button:hover { color: #fff; }
#side a { display: flex; align-items: center; gap: 6px; padding: 2px 12px 2px 22px; color: #c9d1d9; text-decoration: none; }
#side a:hover { background: #222a32; }
#side a.current { background: #b8861b; color: #fff; }
#side .dot { width: 7px; height: 7px; border-radius: 50%; background: #4a5560; flex: none; }
#side .dot.ok { background: #6fbf6a; }
#side .dot.error { background: #ff6b5e; }
#side .count { margin: 8px 12px; color: #8b949e; font-size: 11px; }
#bar { grid-area: bar; display: flex; flex-wrap: wrap; gap: 6px 14px; align-items: center; padding: 8px 12px; border-bottom: 1px solid #333c45; background: #1a2026; }
#bar .title { font-weight: 600; color: #f2ead8; margin-right: auto; }
#bar .title small { font-weight: 400; color: #8b949e; margin-left: 8px; }
#bar select, #bar button, #bar a { font: inherit; color: inherit; background: #262e36; border: 1px solid #3a444e; border-radius: 4px; padding: 3px 8px; text-decoration: none; cursor: pointer; }
#bar button.on { background: #b8861b; border-color: #e0a92c; color: #fff; }
#stage { grid-area: stage; overflow: auto; padding: 14px; position: relative; }
#stage .frame { position: relative; overflow: hidden; border: 1px solid #3a444e; box-shadow: 0 4px 18px rgb(0 0 0 / 0.4); background: #000; }
#stage iframe { border: 0; transform-origin: 0 0; position: absolute; left: 0; top: 0; background: transparent; }
#stage .size { color: #8b949e; font-size: 11px; margin-top: 4px; }
#stage .grid { display: flex; flex-wrap: wrap; gap: 18px; align-items: flex-start; }
#stage .card { display: flex; flex-direction: column; gap: 4px; }
#stage .card button { all: unset; cursor: pointer; color: #d9c39a; font-weight: 600; }
#stage .card button:hover { color: #fff; }
#stage .notes { color: #b9c1c9; max-width: 900px; margin-bottom: 10px; }
#stage .card .notes { max-width: none; font-size: 12px; margin: 0; }
#log { grid-area: log; max-height: 22vh; overflow: auto; border-top: 1px solid #333c45; background: #12161a;
  font: 12px/1.5 ui-monospace, monospace; padding: 6px 12px; }
#log .head { color: #8b949e; font-family: system-ui; }
#log .error { color: #ff8a80; }
#log .action { color: #8fb8de; }
`;

function runGallery(): void {
  // Frames borrow the page's worlds, so each is played once however many frames show it.
  window.uiDebugWorlds = localWorld;
  document.head.append(h('style', {}, GALLERY_CSS));

  const WIDTHS = [0, 1920, 1600, 1280, 1024, 800, 600];
  const status = new Map<string, string>();
  const log: { id: string; kind: 'action' | 'error'; text: string }[] = [];
  let current: StoryEntry | null = null;
  /** Showing every story of the current part. */
  let all: string | null = null;
  let width = Number(localStorage.getItem('uiDebug.width') ?? '0') || 0;
  let filter = '';

  const side = h('nav', { id: 'side' });
  const bar = h('div', { id: 'bar' });
  const stage = h('main', { id: 'stage' });
  const logBox = h('div', { id: 'log' });
  document.body.append(h('div', { id: 'g' }, side, bar, stage, logBox));

  const search = h('input', { type: 'search', placeholder: 'Filter stories…' });
  search.oninput = () => {
    filter = search.value.toLowerCase();
    renderSide();
  };

  const frameUrl = (id: string) => `${location.pathname}?frame=${encodeURIComponent(id)}`;
  const sizeOf = (e: StoryEntry) => ({
    w: width || e.story.width || DEFAULT_SIZE.width,
    h: e.story.height ?? DEFAULT_SIZE.height,
  });

  function renderSide(): void {
    const list: Node[] = [h('h1', {}, 'Firstfolk UI gallery'), search];
    let shown = 0;
    for (const group of GROUPS) {
      const entries = ENTRIES.filter(
        (e) =>
          e.group === group && (!filter || `${group.title} ${e.story.name}`.toLowerCase().includes(filter)),
      );
      if (entries.length === 0) continue;
      shown += entries.length;
      const head = h('button', { title: 'Show every state of this part' }, group.title);
      head.onclick = () => go(entries[0]!.id, groupId(group));
      list.push(
        h(
          'div',
          { class: 'group' },
          head,
          ...entries.map((e) => {
            const a = h(
              'a',
              {
                href: `#${e.id}`,
                class: current?.id === e.id && !all ? 'current' : '',
                title: e.story.notes ?? '',
              },
              h('span', {
                class: `dot ${status.has(e.id) ? (status.get(e.id) === 'ok' ? 'ok' : 'error') : ''}`,
              }),
              e.story.name,
            );
            return a;
          }),
        ),
      );
    }
    list.push(h('div', { class: 'count' }, `${shown} of ${ENTRIES.length} stories · ${GROUPS.length} parts`));
    const scroll = side.scrollTop;
    side.replaceChildren(...list);
    side.scrollTop = scroll;
    if (document.activeElement !== search && filter) search.focus();
  }

  function renderBar(): void {
    if (!current) {
      bar.replaceChildren(h('span', { class: 'title' }, 'Pick a story'));
      return;
    }
    const size = h('select', { title: 'Screen width' });
    for (const w of WIDTHS) {
      const o = h('option', { value: String(w) }, w === 0 ? 'Story’s own size' : `${w} px wide`);
      if (w === width) o.selected = true;
      size.append(o);
    }
    size.onchange = () => {
      width = Number(size.value);
      localStorage.setItem('uiDebug.width', String(width));
      renderStage();
    };
    const allButton = h(
      'button',
      { class: all ? 'on' : '', title: 'Every state of this part side by side' },
      'All states',
    );
    allButton.onclick = () => go(current!.id, all ? null : groupId(current!.group));
    const reload = h('button', { title: 'Run the story again' }, 'Reload');
    reload.onclick = () => renderStage();
    const open = h(
      'a',
      { href: frameUrl(current.id), target: '_blank', title: 'The story alone, full window' },
      'Open alone ↗',
    );
    bar.replaceChildren(
      h(
        'span',
        { class: 'title' },
        all ? current.group.title : `${current.group.title} · ${current.story.name}`,
        h('small', {}, current.file),
      ),
      size,
      allButton,
      reload,
      open,
    );
  }

  /** A story's frame, scaled down to fit `maxWidth` (and `maxHeight`). */
  function frame(e: StoryEntry, maxWidth: number, maxHeight = Infinity): HTMLElement {
    const { w, h: ht } = sizeOf(e);
    const scale = Math.min(1, maxWidth / w, maxHeight / ht);
    const iframe = h('iframe', { src: frameUrl(e.id), title: e.id });
    iframe.style.width = `${w}px`;
    iframe.style.height = `${ht}px`;
    iframe.style.transform = `scale(${scale})`;
    const box = h('div', { class: 'frame' }, iframe);
    box.style.width = `${Math.round(w * scale)}px`;
    box.style.height = `${Math.round(ht * scale)}px`;
    return box;
  }

  function renderStage(): void {
    log.length = 0;
    renderLog();
    if (!current) {
      stage.replaceChildren(h('div', { class: 'notes' }, 'Pick a story on the left.'));
      return;
    }
    const room = stage.clientWidth - 30;
    if (all) {
      const entries = ENTRIES.filter((e) => e.group === current!.group);
      stage.replaceChildren(
        h(
          'div',
          { class: 'grid' },
          ...entries.map((e) => {
            const title = h('button', { title: 'Open this state' }, e.story.name);
            title.onclick = () => go(e.id, null);
            const { w, h: ht } = sizeOf(e);
            const preview = frame(e, Math.min(room, 560));
            const card = h(
              'div',
              { class: 'card' },
              title,
              preview,
              h('div', { class: 'size' }, `${w} × ${ht}`),
              ...(e.story.notes ? [h('p', { class: 'notes' }, e.story.notes)] : []),
            );
            // As wide as its preview, so long notes don't stretch it across the page.
            card.style.width = preview.style.width;
            return card;
          }),
        ),
      );
      return;
    }
    const { w, h: ht } = sizeOf(current);
    const fitted = frame(current, room, Math.max(300, stage.clientHeight - 80));
    stage.replaceChildren(
      ...(current.story.notes ? [h('div', { class: 'notes' }, current.story.notes)] : []),
      fitted,
      h(
        'div',
        { class: 'size' },
        `${w} × ${ht}${fitted.style.width !== `${w}px` ? ' · shown smaller to fit' : ''}`,
      ),
    );
  }

  function renderLog(): void {
    const name = (id: string) => ENTRIES.find((e) => e.id === id)?.story.name ?? id;
    logBox.replaceChildren(
      h(
        'div',
        { class: 'head' },
        'What the UI did (commands are logged, not sent; the world stays as it is):',
      ),
      ...log.map((l) =>
        h(
          'div',
          { class: l.kind },
          `${all ? `[${name(l.id)}] ` : ''}${l.kind === 'error' ? '✕ ' : '→ '}${l.text}`,
        ),
      ),
    );
    logBox.scrollTop = logBox.scrollHeight;
  }

  function go(id: string, group: string | null): void {
    const hash = group ? `#all/${group}` : `#${id}`;
    if (location.hash !== hash) history.pushState(null, '', hash);
    route();
  }

  function route(): void {
    const hash = decodeURIComponent(location.hash.slice(1));
    if (hash.startsWith('all/')) {
      all = hash.slice(4);
      current = ENTRIES.find((e) => groupId(e.group) === all) ?? null;
      if (!current) all = null;
    } else {
      all = null;
      current = ENTRIES.find((e) => e.id === hash) ?? ENTRIES[0] ?? null;
    }
    renderSide();
    renderBar();
    renderStage();
  }

  window.addEventListener('message', (event: MessageEvent<FrameMessage>) => {
    const m = event.data;
    if (event.origin !== location.origin || m?.source !== 'ui-debug') return;
    if (m.type === 'ready') {
      if (status.get(m.id) !== 'ok') {
        status.set(m.id, 'ok');
        renderSide();
      }
      return;
    }
    if (m.type === 'error') {
      status.set(m.id, m.text);
      renderSide();
    }
    log.push({ id: m.id, kind: m.type, text: m.text });
    renderLog();
  });
  window.addEventListener('popstate', route);
  window.addEventListener('hashchange', route);
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(renderStage, 200);
  });

  window.uiDebug = {
    list: () => ENTRIES.map((e) => ({ id: e.id, group: e.group.title, story: e.story.name })),
    open(id, w) {
      if (w !== undefined) width = w;
      go(id, null);
    },
    openAll(group) {
      const e = ENTRIES.find((x) => groupId(x.group) === group || x.group.title === group);
      if (e) go(e.id, groupId(e.group));
    },
    status: () => Object.fromEntries(status),
  };

  route();
  // Start playing the settled world while the first frame loads.
  void getWorld('settled');
}

// Last, once everything above is defined.
const frameId = new URLSearchParams(location.search).get('frame');
if (frameId !== null) void runFrame(frameId);
else runGallery();
