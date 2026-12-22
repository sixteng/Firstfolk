import { BORDER_CASING, BORDER_COLOUR, hexCss } from '@game/renderer';
import { el } from './dom';

/**
 * The logistics map's legend: shown while the view is zoomed out far enough
 * for the map to take over. It names what the marks mean and each network's
 * colour.
 */
export interface MapLegendData {
  /** Networks with their colour swatch and name. */
  networks: { tag: Node; key: string }[];
  trade: boolean;
  /** The player's border is drawn. */
  borders: boolean;
  /** The Minerals layer: null when the game has no hidden deposits. */
  minerals: { on: boolean; toggle: () => void; keyHint: string } | null;
}

export interface MapLegend {
  readonly element: HTMLElement;
  /** Show for this data, or hide with null. */
  render(data: MapLegendData | null): void;
}

const mark = (cls: string) => el('i', { class: `mk ${cls}`, 'aria-hidden': 'true' });

export function createMapLegend(): MapLegend {
  const element = el('div', { id: 'ui-legend', class: 'ff-panel', hidden: true, role: 'note' });
  let drawn = '';
  return {
    element,
    render(data) {
      element.hidden = data === null;
      if (!data) {
        drawn = '';
        return;
      }
      const key = JSON.stringify([
        data.networks.map((n) => n.key),
        data.trade,
        data.borders,
        data.minerals?.on ?? null,
      ]);
      if (key === drawn) return;
      drawn = key;
      const rows: Node[] = [
        el('div', { class: 'h' }, 'Logistics map'),
        ...data.networks.map((n) => el('div', { class: 'lg' }, n.tag)),
        ...(data.borders ? [el('div', { class: 'lg' }, mark('border'), 'Your border')] : []),
        el('div', { class: 'lg' }, mark('area'), 'Depot area; a line joins depots of one network'),
        el('div', { class: 'lg' }, mark('depot'), 'Depot, in its network’s colour'),
        el('div', { class: 'lg' }, mark('sq working'), 'Building at work'),
        el('div', { class: 'lg' }, mark('sq stopped'), 'Building not working'),
        el('div', { class: 'lg' }, mark('sq site'), 'Being built'),
        el('div', { class: 'lg' }, mark('sq home'), 'Home lived in', mark('sq empty'), 'empty'),
        el('div', { class: 'lg' }, mark('dot'), 'Porter with goods (colour of the good)'),
        el('div', { class: 'lg' }, mark('dot empty'), 'Porter walking empty'),
      ];
      if (data.trade)
        rows.push(el('div', { class: 'lg' }, mark('link'), 'Trade link (dashed until you link them)'));
      if (data.minerals) {
        const box = el('input', { type: 'checkbox', checked: data.minerals.on }) as HTMLInputElement;
        box.checked = data.minerals.on;
        box.addEventListener('change', () => data.minerals?.toggle());
        rows.push(
          el(
            'label',
            { class: 'lg toggle', title: `Minerals layer (${data.minerals.keyHint})` },
            box,
            'Minerals: finds and hints',
          ),
        );
      }
      element.replaceChildren(...rows);
    },
  };
}

export const LEGEND_CSS = `
#ui-legend {
  position: fixed; right: 10px; bottom: 10px; z-index: 2; padding: 8px 12px; font-size: 12px; max-width: 260px;
  display: flex; flex-direction: column; gap: 4px;
}
#ui-legend[hidden] { display: none; }
#ui-legend .h { font: 800 11px/1 var(--ff-font); text-transform: uppercase; letter-spacing: .06em; color: var(--ff-ink-soft); margin-bottom: 2px; }
#ui-legend .lg { display: flex; align-items: center; gap: 7px; }
#ui-legend .toggle { cursor: pointer; margin-top: 4px; }
#ui-legend .mk { flex: none; display: inline-block; width: 14px; height: 14px; }
#ui-legend .mk.area { border-radius: 50%; background: rgb(64 120 200 / .25); border: 2px solid rgb(64 120 200 / .8); }
#ui-legend .mk.depot { width: 13px; height: 13px; background: rgb(64 120 200); clip-path: polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%); }
#ui-legend .mk.sq { width: 9px; height: 9px; margin: 0 2px; }
#ui-legend .mk.working { background: #5fbf4a; } #ui-legend .mk.stopped { background: #e0a030; }
#ui-legend .mk.site { background: #b0a080; } #ui-legend .mk.home { background: #f0e6c8; box-shadow: 0 0 0 1px rgb(0 0 0 / .25); }
#ui-legend .mk.empty { background: #9a9488; }
#ui-legend .mk.dot { width: 8px; height: 8px; margin: 0 3px; border-radius: 50%; background: #e0662a; box-shadow: -6px 0 0 -1px rgb(224 102 42 / .4); }
#ui-legend .mk.dot.empty { background: #fff; box-shadow: 0 0 0 1px rgb(0 0 0 / .3); }
#ui-legend .mk.border { height: 7px; background: ${hexCss(BORDER_COLOUR)}; border: solid ${hexCss(BORDER_CASING)}; border-width: 2px 0; }
#ui-legend .mk.link { height: 3px; background: repeating-linear-gradient(90deg, #f2c230 0 5px, transparent 5px 8px); border-radius: 2px; }
`;
