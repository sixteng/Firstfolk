/** The game shell's screens for the UI gallery (ui-debug.html). */
import { stories, type Story, type StoryContext } from '../uidebug/stories';
import { NORMAL_MAP } from '../sim/mapSettings';
import { DEFAULT_PREFS } from './prefs';
import { createShell, type Shell } from './shell';

const SETUP = { seed: 12345, map: { ...NORMAL_MAP } };

function shellIn(ctx: StoryContext): Shell {
  return createShell(
    ctx.root,
    {
      launch: (l) =>
        ctx.action(`launch ${l.kind === 'new' ? `new game, seed ${l.setup.seed}` : `load ${l.record.name}`}`),
      quitToMenu: () => ctx.action('quit to menu'),
      save: () => {
        ctx.action('save');
        return Promise.reject(new Error('The gallery has no game to save'));
      },
      setMenuOpen: (open) => ctx.action(open ? 'pause (menu open)' : 'resume (menu closed)'),
      prefsChanged: () => ctx.action('settings changed'),
    },
    structuredClone(DEFAULT_PREFS),
  );
}

const click = (ctx: StoryContext, text: string) => {
  const b = [...ctx.root.querySelectorAll<HTMLElement>('button')].find(
    (x) => !x.closest('[hidden]') && (x.textContent ?? '').trim() === text,
  );
  if (!b) throw new Error(`No button "${text}"`);
  b.click();
};

const screen = (
  name: string,
  then: (s: Shell, ctx: StoryContext) => void,
  notes?: string,
  width?: number,
): Story => ({
  name,
  ...(notes ? { notes } : {}),
  ...(width ? { width } : {}),
  render(ctx) {
    then(shellIn(ctx), ctx);
  },
});

const settingsTab = (tab: string) =>
  screen(`Settings: ${tab}`, (s, ctx) => {
    s.showStart();
    click(ctx, 'Settings');
    if (tab !== 'Graphics') click(ctx, tab);
  });

export default stories(
  'Menus and screens',
  ['shell/shell.ts', 'shell/shellCss.ts', 'shell/saveStore.ts'],
  [
    screen('Start screen', (s) => s.showStart(), 'Continue shows only when this browser has saves.'),
    screen('New game', (s, ctx) => {
      s.showStart();
      click(ctx, 'New game');
    }),
    screen(
      'Load game',
      (s, ctx) => {
        s.showStart();
        click(ctx, 'Load game');
      },
      'Lists this browser’s real saves: deleting here deletes them.',
    ),
    settingsTab('Graphics'),
    settingsTab('Audio'),
    settingsTab('Controls'),
    settingsTab('Game'),
    screen('Game menu', (s) => {
      s.setInGame(SETUP);
      s.openMenu();
    }),
    screen('Loading', (s) => s.showLoading('Building the world…', 0.4)),
    screen('Loading: almost done', (s) => s.showLoading('Placing the first settlers…', 0.95)),
    screen(
      'Message',
      (s) => {
        s.setInGame(SETUP);
        s.notify('Game saved');
      },
      'In game, the ☰ button sits in the corner.',
    ),
    screen('Message: problem', (s) => s.notify('That save is from a newer version', true)),
    screen('Start screen: narrow', (s) => s.showStart(), undefined, 600),
    screen(
      'New game: narrow',
      (s, ctx) => {
        s.showStart();
        click(ctx, 'New game');
      },
      undefined,
      600,
    ),
  ],
);
