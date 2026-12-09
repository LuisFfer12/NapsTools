/*
 * Trade hubs used by the Appraisal tool.
 * Only sell orders placed in the hub's main NPC station are considered.
 */

export type HubKey = "jita" | "amarr" | "dodixie" | "rens" | "hek";

export type TradeHub = {
  key: HubKey;
  name: string;
  station: string;
  stationId: number;
  regionId: number;
  region: string;
};

export const TRADE_HUBS: TradeHub[] = [
  {
    key: "jita",
    name: "Jita",
    station: "Jita IV - Moon 4 - Caldari Navy Assembly Plant",
    stationId: 60003760,
    regionId: 10000002,
    region: "The Forge",
  },
  {
    key: "amarr",
    name: "Amarr",
    station: "Amarr VIII (Oris) - Emperor Family Academy",
    stationId: 60008494,
    regionId: 10000043,
    region: "Domain",
  },
  {
    key: "dodixie",
    name: "Dodixie",
    station: "Dodixie IX - Moon 20 - Federation Navy Assembly Plant",
    stationId: 60011866,
    regionId: 10000032,
    region: "Sinq Laison",
  },
  {
    key: "rens",
    name: "Rens",
    station: "Rens VI - Moon 8 - Brutor Tribe Treasury",
    stationId: 60004588,
    regionId: 10000030,
    region: "Heimatar",
  },
  {
    key: "hek",
    name: "Hek",
    station: "Hek VIII - Moon 12 - Boundless Creation Factory",
    stationId: 60005686,
    regionId: 10000042,
    region: "Metropolis",
  },
];

export const HUB_BY_KEY: Record<HubKey, TradeHub> = Object.fromEntries(
  TRADE_HUBS.map((h) => [h.key, h]),
) as Record<HubKey, TradeHub>;
