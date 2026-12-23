# Production data format

Every mod may ship `mods/<id>/production.json` with goods, buildings, recipes and ration tiers. The base game's file is `mods/base/production.json`. Tuning numbers (tool life, meal length, buffer sizes, feature switches) are not here: they are config, in `mod.json` under `config.production`.

Code that reads and writes this format lives in `src/data.ts` (`parseProduction`, `serializeProduction`, `mergeProduction`), and the checks in `src/validate.ts` (`validateProduction`). The game and the chain design tool both use these, so this file and those functions are the contract.

## Rules

- All numbers are whole numbers.
- Each list is sorted by `id`. Ids are lowercase with dashes, such as `iron-ore`.
- Mods load in dependency order. A later mod's entry **replaces** an earlier entry with the same id, whole. To change one field, copy the entry and change it.
- Optional fields can be left out; the defaults are shown below.

## File

```jsonc
{
  "goods": [Good],
  "buildings": [Building],
  "recipes": [Recipe],
  "rationTiers": [RationTier],
}
```

### Good

| Field       | Type    | Default | Meaning                                                                                                |
| ----------- | ------- | ------- | ------------------------------------------------------------------------------------------------------ |
| `id`        | string  |         |                                                                                                        |
| `name`      | string  | id      | Shown to players                                                                                       |
| `group`     | string  | `""`    | Free-form, for sorting and colour, e.g. `food`                                                         |
| `endUse`    | boolean | false   | Used outside recipes (rations, tools, construction, military), so the tool does not flag it as unused  |
| `spoilDays` | integer | 0       | Days a unit keeps in a building's buffer before it rots. 0 = never. Only applies when `spoilage` is on |

### Building

| Field        | Type      | Default    | Meaning                                                                                                                                                           |
| ------------ | --------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`         | string    |            |                                                                                                                                                                   |
| `name`       | string    | id         |                                                                                                                                                                   |
| `maxWorkers` | integer   | 1          | Max workers, before an extra-workplace extension adds more                                                                                                        |
| `extraction` | boolean   | false      | Limited by a resource area, not by inputs. Gets fewer extension slots                                                                                             |
| `rations`    | boolean   | false      | Workers here eat rations delivered to the building, and work faster on better food. With `production.everyoneEats` on (the base game) every building's workers do |
| `cost`       | Amount[]  | []         | Goods porters bring to the construction site before it is finished. Count as a use of the good                                                                    |
| `buildTicks` | integer   | 0          | Builder-ticks of work to put it up. 0 = the defaults in `config.production` (`defaultBuildCost`, `defaultBuildTicks`) apply                                       |
| `doorstep`   | integer   | 0          | Goods its doorstep holds before work stops, extensions apart. 0 = the game's `production.doorstepLimit`                                                           |
| `noTools`    | boolean   | false      | Workers here need no tools (the woodworker), so tools can always be made again                                                                                    |
| `builders`   | boolean   | false      | A builders' hut: its workers are builders kept ready for the network's construction sites. Needs no recipe                                                        |
| `unlock`     | see below | `"inputs"` | When a player may first build it                                                                                                                                  |

**Unlocks.** `unlock` is one of:

- `"inputs"` (the default): the first time the player holds every input of one of its recipes in a depot, one alternative per slot. A building whose recipes take nothing is open from the start.
- `"start"`: open from the start.
- `{ "deposit": "clay" }`: once a deposit of that kind (a `world.deposits` name) is seen near a depot (kinds with `visible`) or found by prospecting.
- `{ "event": "military" }`: when the game reaches that milestone.

Unlocks are permanent and per player. Things that are not production buildings get their rules from `config.unlocks.rules` (the trade house opens with a second depot network).

Every active worker, except in `noTools` buildings, also needs one unit of the tool good (`config.production.toolGood`). That is not a per-building field. `config.production.fallbackTools` lists makeshift tools (best first, each with its own `lifeTicks`): a building asks for them only for workers the network has no better tools for, and its workers use the best tools they hold.

### Recipe

A building can have several recipes. Between cycles it starts the first one, in id order, that can run.

| Field        | Type    | Default | Meaning                                                                                                                                                                                                                                                           |
| ------------ | ------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`         | string  |         |                                                                                                                                                                                                                                                                   |
| `building`   | string  |         | The building id that runs it                                                                                                                                                                                                                                      |
| `workTicks`  | integer | 100     | Ticks one worker needs for one cycle, without a ration bonus. 10 ticks = 1 second                                                                                                                                                                                 |
| `inputs`     | slots   | `[]`    | Taken at the start of each cycle: one alternative from every slot                                                                                                                                                                                                 |
| `outputs`    | amounts |         | Put on the doorstep at the end. The first output's Max (the network's stock line) decides whether the recipe runs. May be empty only when `resource` is set: such a recipe works the map (a forester planting trees) and runs whenever the resource can be worked |
| `byproducts` | amounts | `[]`    | Also put on the doorstep, but never a reason to work. Piles up and stops the building if unused                                                                                                                                                                   |
| `resource`   | string  | `""`    | Map resource the recipe works, e.g. `forest`. Whether it can be worked is the world's call                                                                                                                                                                        |
| `season`     | string  | `""`    | The only season it runs in, e.g. `summer`. Empty = all year                                                                                                                                                                                                       |

**Amounts** are `[{ "good": "logs", "amount": 1 }]`.

**Slots** are a list of slots; each slot is a list of alternatives in order of preference:

```json
"inputs": [
  [{ "good": "flour", "amount": 1 }],
  [{ "good": "coal", "amount": 1 }, { "good": "charcoal", "amount": 1 }, { "good": "firewood", "amount": 2 }]
]
```

The bakery needs flour and one kind of fuel. It uses the first alternative it holds enough of, skipping any the player has blocked for this building type in this network. Efficiency is expressed through the amounts: here coal bakes twice as much bread per unit as firewood.

Things like freezing rivers belong to the resource, not the recipe: the world says the fishing water can't be worked in winter.

### Ration tier

| Field        | Type    | Default | Meaning                                                |
| ------------ | ------- | ------- | ------------------------------------------------------ |
| `id`         | string  |         |                                                        |
| `name`       | string  | id      |                                                        |
| `rank`       | integer | 0       | Higher is better. Each tier needs a different rank     |
| `speedBonus` | integer | 0       | Extra work speed in percent while eating this tier     |
| `meal`       | slots   |         | One meal: one alternative from every slot, like inputs |

A building with `rations` eats the best tier it holds food for, up to its cap, falling back to lower tiers. The cap is set per network and building type, with a per-building override; new networks start at `config.production.defaultRationCap`. One meal lasts `mealTicks` worker-ticks.

## Checks

`validateProduction(data, { maxChainSteps })` returns issues and the chain steps of every good.

Errors (the game refuses to start): unknown goods or buildings, duplicate ids or ranks, amounts below 1, `workTicks` or `maxWorkers` below 1, negative numbers, recipes without outputs or a resource, empty slots or meals, and goods that need a longer chain than `maxChainSteps` (4 by default; 0 = no limit).

Warnings (for the design tool): goods nothing produces, goods nothing uses (unless `endUse`), buildings without recipes, and goods only made in a loop with no way in.

**Chain steps** count buildings in a row: a recipe with no inputs is 1 step, and any other is 1 more than its slowest slot, where each slot takes its quickest alternative. Iron ore is 1, iron 2, tools 3.
