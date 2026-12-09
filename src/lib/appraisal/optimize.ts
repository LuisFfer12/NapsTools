/*
 * Decides where to buy each item.
 *
 * For every item and hub we walk the hub's sell orders from cheapest to most
 * expensive to get the real cost of buying the full quantity (not just the
 * top-of-book price), and how many units are available.
 *
 * Mode "single" (default): each item is bought in the hub with the lowest total
 * cost that has enough volume. If no hub alone has enough, the quantity is split
 * across hubs, cheapest orders first.
 * Mode "split": always takes the cheapest orders across all selected hubs,
 * even if that means buying one item in several hubs.
 */

import type { HubKey } from "../../data/tradeHubs";
import type { SellOrder } from "./esi";

export type HubQuote = {
  hub: HubKey;
  available: number;
  bestPrice: number | null;
  /** Cost to buy min(quantity, available) units walking the order book. */
  cost: number;
  filled: number;
  enough: boolean;
};

export type Allocation = { hub: HubKey; quantity: number; cost: number };

export type ItemResult = {
  typeId: number;
  name: string;
  quantity: number;
  unitVolume: number;
  quotes: HubQuote[];
  allocations: Allocation[];
  totalCost: number;
  bought: number;
  shortfall: number;
  /** Hub with the lowest best price, when it was skipped for lack of volume. */
  cheaperButShort: HubKey | null;
  split: boolean;
};

export type Mode = "single" | "split";

function walkBook(orders: SellOrder[], quantity: number) {
  let remaining = quantity;
  let cost = 0;
  for (const o of orders) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, o.volume_remain);
    cost += take * o.price;
    remaining -= take;
  }
  return { filled: quantity - remaining, cost };
}

export function evaluateItem(
  item: { typeId: number; name: string; quantity: number; unitVolume: number },
  ordersByHub: Map<HubKey, SellOrder[]>,
  mode: Mode,
): ItemResult {
  const books = new Map<HubKey, SellOrder[]>();
  for (const [hub, orders] of ordersByHub) {
    books.set(hub, [...orders].sort((a, b) => a.price - b.price));
  }

  const quotes: HubQuote[] = [...books].map(([hub, book]) => {
    const available = book.reduce((s, o) => s + o.volume_remain, 0);
    const { filled, cost } = walkBook(book, item.quantity);
    return {
      hub,
      available,
      bestPrice: book.length ? book[0].price : null,
      cost,
      filled,
      enough: filled >= item.quantity,
    };
  });

  const withStock = quotes.filter((q) => q.bestPrice !== null);
  const lowestTop = withStock.length
    ? withStock.reduce((a, b) => ((a.bestPrice as number) <= (b.bestPrice as number) ? a : b))
    : null;

  let allocations: Allocation[] = [];
  let split = false;

  const fullHubs = quotes.filter((q) => q.enough).sort((a, b) => a.cost - b.cost);

  if (mode === "single" && fullHubs.length) {
    const best = fullHubs[0];
    allocations = [{ hub: best.hub, quantity: item.quantity, cost: best.cost }];
  } else {
    // Merge every hub's book and take the cheapest units wherever they are.
    const merged = [...books].flatMap(([hub, book]) => book.map((o) => ({ hub, o })));
    merged.sort((a, b) => a.o.price - b.o.price);
    let remaining = item.quantity;
    const byHub = new Map<HubKey, Allocation>();
    for (const { hub, o } of merged) {
      if (remaining <= 0) break;
      const take = Math.min(remaining, o.volume_remain);
      const a = byHub.get(hub) ?? { hub, quantity: 0, cost: 0 };
      a.quantity += take;
      a.cost += take * o.price;
      byHub.set(hub, a);
      remaining -= take;
    }
    allocations = [...byHub.values()].sort((a, b) => b.quantity - a.quantity);
    split = allocations.length > 1;
  }

  const bought = allocations.reduce((s, a) => s + a.quantity, 0);
  const totalCost = allocations.reduce((s, a) => s + a.cost, 0);
  return {
    ...item,
    quotes,
    allocations,
    totalCost,
    bought,
    shortfall: item.quantity - bought,
    cheaperButShort: lowestTop && !lowestTop.enough ? lowestTop.hub : null,
    split,
  };
}

export type HubList = {
  hub: HubKey;
  lines: Array<{ typeId: number; name: string; quantity: number; cost: number; volume: number }>;
  total: number;
  volume: number;
};

export function groupByHub(items: ItemResult[]): HubList[] {
  const lists = new Map<HubKey, HubList>();
  for (const item of items) {
    for (const a of item.allocations) {
      const list = lists.get(a.hub) ?? { hub: a.hub, lines: [], total: 0, volume: 0 };
      const volume = a.quantity * item.unitVolume;
      list.lines.push({ typeId: item.typeId, name: item.name, quantity: a.quantity, cost: a.cost, volume });
      list.total += a.cost;
      list.volume += volume;
      lists.set(a.hub, list);
    }
  }
  for (const l of lists.values()) l.lines.sort((a, b) => b.cost - a.cost);
  return [...lists.values()].sort((a, b) => b.total - a.total);
}
