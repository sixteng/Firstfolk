import { historyModule } from '@game/history';
import { knowledgeModule } from '@game/knowledge';
import { logisticsModule } from '@game/logistics';
import { merchantModule } from '@game/merchant';
import { militaryModule } from '@game/military';
import { outcomeModule } from '@game/outcome';
import { pathfindingModule } from '@game/pathfinding';
import { populationModule } from '@game/population';
import { createProductionModule, mergeProduction, parseProduction } from '@game/production';
import { raidersModule } from '@game/raiders';
import { resourcesModule } from '@game/resources';
import { createRivalsModule } from '@game/rivals';
import { seasonsModule } from '@game/seasons';
import { modListHash, orderMods, Simulation, type AnyModule, type ConfigLayer } from '@game/sim';
import { timeModule } from '@game/time';
import { tradeModule } from '@game/trade';
import { createUnlocksModule } from '@game/unlocks';
import { charterModule } from '@game/charter';
import { roadsModule } from '@game/roads';
import { territoryModule } from '@game/territory';
import { erasModule } from '@game/eras';
import { worldModule } from '@game/world';
import { craftsOf } from './crafts';
import { baseGameMods, type GameMod } from './gameMods';
import { unlockRules } from './unlockRules';

export { baseGameMods, type GameMod } from './gameMods';

/**
 * The game's modules in tick order. The order is part of the rules, so it is
 * fixed here and never depends on load order: Time, Seasons, World, Knowledge, Resources,
 * Pathfinding, Logistics, Population, Production, Trade, then mod event handlers. A
 * module can only use services from modules before it: Logistics walks porters
 * with Pathfinding and provides Network; Population needs Network (which
 * network a house is in, firewood deliveries); Production needs both. Logistics
 * gets its porters from Population through events, so it needs nothing from it.
 * both ask Seasons whether the year is a bad one.
 * Map resources come from World's deposits, trees and water bodies through the
 * Resources module, which asks Knowledge what the player has prospected (a
 * prospector's hut searches through it; mines need a known find). Trade comes last: it moves goods between networks with
 * Network, the stock lines logistics provides, and drivers from Workforce.
 * Unlocks last: it watches what the player's depots hold (Stores, from
 * logistics) and turns down place commands for buildings not open yet.
 * Outcome after that: it reads the day's stock and settlers (People, from
 * population) for days-left warnings and defeat.
 * The Charter after trade: it orders goods from the HQ's network (Network,
 * stock lines) and checks where it may stand (Stores, Homes).
 * Eras last: an era's rank-up waits for its milestones, its Charter tier among
 * them (People, Homes, Meals, Stores, Charter).
 * Roads after that: it paves the ways porters relay goods over (Relays, from
 * logistics), with goods from Network and builders from Workforce, once
 * Milestones (from unlocks) says the era has come.
 * Territory right after Population: it mans guard towers (Network, Workforce)
 * and tells the modules whose buildings stand on lost land through events.
 * Military late: it orders weapons and food from Network, takes recruits from
 * Workforce, claims land for watchtowers through Land (from territory) and
 * opens once Milestones says so.
 * Raiders after that: they look at the player's land, stores and workplaces (Land,
 * Storerooms, Workplaces) and grow once Milestones says the town has.
 * The merchant after that: goods come and go over an open site by the HQ (Homes,
 * Storerooms, Relays, Network).
 * The neighbours last: they settle where nobody holds land (Land), build by the
 * World's own rules, dig out of the same ground (Resources) and fight the
 * player's soldiers (Soldiers, from military).
 */
export function gameModules(mods: readonly GameMod[]): AnyModule[] {
  const parsed = [];
  for (const mod of mods) {
    if (mod.production === undefined) continue;
    const { data, problems } = parseProduction(mod.production);
    if (problems.length > 0) throw new Error(`Mod "${mod.id}" production.json:\n  ${problems.join('\n  ')}`);
    parsed.push(data);
  }
  const production = mergeProduction(parsed);
  return [
    timeModule,
    seasonsModule,
    worldModule,
    knowledgeModule,
    resourcesModule,
    pathfindingModule,
    logisticsModule,
    populationModule,
    // Before production: a guard tower's guard comes before a workplace's next worker.
    territoryModule,
    createProductionModule(production),
    tradeModule,
    charterModule,
    createUnlocksModule(unlockRules(production)),
    outcomeModule,
    historyModule,
    erasModule,
    roadsModule,
    militaryModule,
    raidersModule,
    merchantModule,
    createRivalsModule(craftsOf(production)),
  ];
}

export interface GameSim {
  sim: Simulation;
  mods: GameMod[];
  /** Checked between players before a multiplayer game starts. Production data is in the state hash. */
  modHash: number;
}

/**
 * Settings that found the settlement on the map's start position as the game
 * begins. A player's game waits for them to place the headquarters; headless
 * runs and tests that skip that step use this.
 */
export const FOUND_AT_START: ConfigLayer = { logistics: { foundAtStart: true } };

/**
 * A new game from a seed. The base game loads as a mod, like any other.
 * `settings` are config layers put over the mods, such as the map settings a
 * player picked: they are part of the game, so a save stores them too.
 */
export function createGameSim(
  seed: number,
  extraMods: readonly GameMod[] = [],
  settings: readonly ConfigLayer[] = [],
): GameSim {
  const mods = orderMods([...baseGameMods(), ...extraMods]) as GameMod[];
  const sim = new Simulation({
    seed,
    modules: gameModules(mods),
    config: [...mods.map((mod) => mod.config ?? {}), ...settings],
  });
  return { sim, mods, modHash: modListHash(mods) };
}
