import { defineModule, intArg, isInt, maxArgs, wordArg } from '@game/sim';
import type { NetworkService } from '../interfaces';

/**
 * A stand-in for logistics: goods move instantly, with no porters or paths.
 * Used to test production on its own, and to prove the Network interface can
 * really be swapped. Offers of a good the network wants (Max above 0) are
 * picked up the next tick; a good with Max 0 stays on the doorstep. Requests
 * are filled from network stock as soon as there is any, in request order.
 */
export interface InstantNetworkConfig {
  /** Sites are split into networks by column: floor(col / width). 0 = one network for the whole map. */
  networkWidth: number;
  /** Max for every good until a 'network/setLine' command changes it. */
  defaultMax: number;
  /** Stock network 0 starts with. */
  startStock: { good: string; amount: number }[];
}

export interface InstantNetworkState {
  siteNetwork: number[];
  /** Pending requests, in the order they were made. */
  reqSite: number[];
  reqGood: string[];
  reqAmount: number[];
  /** Offers waiting for the next pickup, in order. */
  offerSite: number[];
  offerGood: string[];
  offerAmount: number[];
  /** Key: `${network}|${good}`. */
  stock: Map<string, number>;
  /** Key as for stock: the Max set by a line. */
  max: Map<string, number>;
  /** The turn each site was added with (undefined = none), for tests. Not hashed: it changes nothing here. */
  siteRotation?: (number | undefined)[];
}

const key = (network: number, good: string) => `${network}|${good}`;

function readGoods(d: unknown): { network: number; good: string; amount: number } | null {
  if (typeof d !== 'object' || d === null) return null;
  const { network, good, amount } = d as Record<string, unknown>;
  if (!isInt(network) || network < 0 || typeof good !== 'string' || !isInt(amount)) return null;
  return { network, good, amount };
}

export const instantNetworkModule = defineModule<InstantNetworkState, InstantNetworkConfig>({
  id: 'instantNetwork',
  provides: ['network'],
  defaults: { networkWidth: 0, defaultMax: 0, startStock: [] },

  init(ctx) {
    const state: InstantNetworkState = {
      siteNetwork: [],
      reqSite: [],
      reqGood: [],
      reqAmount: [],
      offerSite: [],
      offerGood: [],
      offerAmount: [],
      stock: new Map(),
      max: new Map(),
    };
    for (const { good, amount } of ctx.config.startStock) {
      state.stock.set(key(0, good), (state.stock.get(key(0, good)) ?? 0) + amount);
    }
    return state;
  },

  provide: (s, ctx) => ({
    network: {
      addSite(col, _row, rotation) {
        const width = ctx.config.networkWidth;
        (s.siteRotation ??= [])[s.siteNetwork.length] = rotation;
        s.siteNetwork.push(width > 0 ? Math.floor(col / width) : 0);
        return s.siteNetwork.length - 1;
      },
      removeSite(site) {
        if (site < 0 || site >= s.siteNetwork.length) return;
        s.siteNetwork[site] = -1;
        for (let i = s.reqSite.length - 1; i >= 0; i--) {
          if (s.reqSite[i] !== site) continue;
          s.reqSite.splice(i, 1);
          s.reqGood.splice(i, 1);
          s.reqAmount.splice(i, 1);
        }
        for (let i = s.offerSite.length - 1; i >= 0; i--) {
          if (s.offerSite[i] !== site) continue;
          s.offerSite.splice(i, 1);
          s.offerGood.splice(i, 1);
          s.offerAmount.splice(i, 1);
        }
      },
      networkOf: (site) => s.siteNetwork[site] ?? -1,
      stock: (network, good) => s.stock.get(key(network, good)) ?? 0,
      target: (network, good) => s.max.get(key(network, good)) ?? ctx.config.defaultMax,
      request(site, good, amount) {
        s.reqSite.push(site);
        s.reqGood.push(good);
        s.reqAmount.push(amount);
      },
      withdraw(site, good, amount) {
        let left = amount;
        for (let i = s.reqSite.length - 1; i >= 0 && left > 0; i--) {
          if (s.reqSite[i] !== site || s.reqGood[i] !== good) continue;
          const n = Math.min(left, s.reqAmount[i]!);
          s.reqAmount[i]! -= n;
          left -= n;
        }
        return amount - left;
      },
      waiting: (site, good) =>
        s.reqSite.reduce((n, x, i) => (x === site && s.reqGood[i] === good ? n + s.reqAmount[i]! : n), 0),
      before(site, good, anyRank) {
        const mine = s.reqSite.findIndex(
          (x, i) => x === site && s.reqGood[i] === good && s.reqAmount[i]! > 0,
        );
        return s.reqSite.reduce(
          (n, x, i) =>
            x !== site &&
            s.reqGood[i] === good &&
            s.siteNetwork[x] === s.siteNetwork[site] &&
            (anyRank || mine < 0 || i < mine)
              ? n + s.reqAmount[i]!
              : n,
          0,
        );
      },
      offer(site, good, amount) {
        s.offerSite.push(site);
        s.offerGood.push(good);
        s.offerAmount.push(amount);
      },
      take(network, good, amount) {
        const have = s.stock.get(key(network, good)) ?? 0;
        const n = Math.max(0, Math.min(have, amount));
        if (n > 0) s.stock.set(key(network, good), have - n);
        return n;
      },
    } satisfies NetworkService,
  }),

  tick(s, ctx) {
    // Goods only move when a stock line pulls them: a good with Max 0 stays on the doorstep.
    for (let i = 0; i < s.offerSite.length; i++) {
      const site = s.offerSite[i]!;
      const network = s.siteNetwork[site]!;
      const good = s.offerGood[i]!;
      if ((s.max.get(key(network, good)) ?? ctx.config.defaultMax) === 0) continue;
      const k = key(network, good);
      s.stock.set(k, (s.stock.get(k) ?? 0) + s.offerAmount[i]!);
      ctx.emit('network/pickedUp', { site, good, amount: s.offerAmount[i]! });
      s.offerAmount[i] = 0;
    }
    for (let i = s.offerSite.length - 1; i >= 0; i--) {
      if (s.offerAmount[i] !== 0) continue;
      s.offerSite.splice(i, 1);
      s.offerGood.splice(i, 1);
      s.offerAmount.splice(i, 1);
    }

    for (let i = 0; i < s.reqSite.length; i++) {
      const site = s.reqSite[i]!;
      const k = key(s.siteNetwork[site]!, s.reqGood[i]!);
      const n = Math.min(s.reqAmount[i]!, s.stock.get(k) ?? 0);
      if (n === 0) continue;
      s.stock.set(k, s.stock.get(k)! - n);
      s.reqAmount[i]! -= n;
      ctx.emit('network/delivered', { site, good: s.reqGood[i]!, amount: n });
    }
    for (let i = s.reqSite.length - 1; i >= 0; i--) {
      if (s.reqAmount[i] !== 0) continue;
      s.reqSite.splice(i, 1);
      s.reqGood.splice(i, 1);
      s.reqAmount.splice(i, 1);
    }
  },

  commands: {
    /** { network, good, min, max }: only the Max matters here, where production stops. */
    'network/setLine'(s, d) {
      const g = readGoods({ ...(d as object), amount: (d as { max?: unknown } | null)?.max });
      if (g && g.amount >= 0) s.max.set(key(g.network, g.good), g.amount);
    },
    /** { network, good, amount } — add (or with a negative amount, remove) stock. For tests and cheats. */
    'network/addStock'(s, d) {
      const g = readGoods(d);
      if (!g) return;
      const k = key(g.network, g.good);
      s.stock.set(k, Math.max(0, (s.stock.get(k) ?? 0) + g.amount));
    },
  },

  console: {
    line: {
      help: 'Set the stock line for a good: production stops at Max',
      usage: '<good> <min> <max> [network=0]',
      command: 'network/setLine',
      parse(args) {
        maxArgs(args, 4);
        return {
          good: wordArg(args, 0, 'good'),
          min: intArg(args, 1, 'min'),
          max: intArg(args, 2, 'max'),
          network: intArg(args, 3, 'network', 0),
        };
      },
    },
    'add-stock': {
      help: 'Add (or with a negative amount, remove) network stock. A cheat',
      usage: '<good> <amount> [network=0]',
      command: 'network/addStock',
      parse(args) {
        maxArgs(args, 3);
        return {
          good: wordArg(args, 0, 'good'),
          amount: intArg(args, 1, 'amount'),
          network: intArg(args, 2, 'network', 0),
        };
      },
    },
  },

  queries: {
    stock: {
      help: 'Stock and Max per good in a network',
      usage: '[network=0]',
      run(s, args, ctx) {
        maxArgs(args, 1);
        const network = intArg(args, 0, 'network', 0);
        const goods = new Set<string>();
        for (const map of [s.stock, s.max]) {
          for (const k of map.keys()) if (k.startsWith(`${network}|`)) goods.add(k.slice(k.indexOf('|') + 1));
        }
        return [...goods].sort().map((good) => ({
          good,
          stock: s.stock.get(key(network, good)) ?? 0,
          max: s.max.get(key(network, good)) ?? ctx.config.defaultMax,
        }));
      },
    },
    'network-stats': {
      help: 'Total stock in all networks, by good',
      stat: true,
      run(s) {
        const totals: Record<string, number> = {};
        for (const k of [...s.stock.keys()].sort()) {
          const good = k.slice(k.indexOf('|') + 1);
          totals[good] = (totals[good] ?? 0) + s.stock.get(k)!;
        }
        return { stock: totals, openRequests: s.reqSite.length, waitingOffers: s.offerSite.length };
      },
    },
  },

  hash(s, h) {
    h.u32(s.siteNetwork.length);
    for (const n of s.siteNetwork) h.i32(n);
    h.u32(s.reqSite.length);
    for (let i = 0; i < s.reqSite.length; i++)
      h.u32(s.reqSite[i]!).string(s.reqGood[i]!).i32(s.reqAmount[i]!);
    h.u32(s.offerSite.length);
    for (let i = 0; i < s.offerSite.length; i++) {
      h.u32(s.offerSite[i]!).string(s.offerGood[i]!).i32(s.offerAmount[i]!);
    }
    for (const map of [s.stock, s.max]) {
      const keys = [...map.keys()].sort();
      h.u32(keys.length);
      for (const k of keys) h.string(k).i32(map.get(k)!);
    }
  },
});
