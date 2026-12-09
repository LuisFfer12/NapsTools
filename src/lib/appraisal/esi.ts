/*
 * Minimal public ESI client (no auth) used by the Appraisal tool.
 * ESI sends CORS headers, so everything runs straight from the browser.
 */

export const ESI_BASE = "https://esi.evetech.net/latest";
const DATASOURCE = "datasource=tranquility";
const PAGE_SIZE = 1000;

export type ResolvedType = { id: number; name: string };

export type SellOrder = {
  order_id: number;
  location_id: number;
  price: number;
  volume_remain: number;
  min_volume: number;
  is_buy_order: boolean;
  type_id: number;
};

async function esiFetch(url: string, init?: RequestInit): Promise<Response> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, init);
    if (res.ok || res.status === 404) return res;
    // 420 = ESI error limit, 5xx = transient; back off and retry
    if (res.status === 420 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      continue;
    }
    throw new Error(`ESI ${res.status} em ${url}`);
  }
  throw new Error(`ESI indisponível (${url})`);
}

/** Resolves exact item names to type IDs (POST /universe/ids, max 500 names per call). */
export async function resolveTypeNames(names: string[]): Promise<Map<string, ResolvedType>> {
  const out = new Map<string, ResolvedType>();
  for (let i = 0; i < names.length; i += 500) {
    const chunk = names.slice(i, i + 500);
    const res = await esiFetch(`${ESI_BASE}/universe/ids/?${DATASOURCE}&language=en`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(chunk),
    });
    if (!res.ok) continue;
    const data = (await res.json()) as { inventory_types?: ResolvedType[] };
    for (const t of data.inventory_types ?? []) out.set(t.name.toLowerCase(), t);
  }
  return out;
}

/** All sell orders for a type in a region (follows pagination). */
export async function fetchSellOrders(regionId: number, typeId: number): Promise<SellOrder[]> {
  const orders: SellOrder[] = [];
  let page = 1;
  let pages = 1;
  do {
    const res = await esiFetch(
      `${ESI_BASE}/markets/${regionId}/orders/?${DATASOURCE}&order_type=sell&type_id=${typeId}&page=${page}`,
    );
    if (!res.ok) break;
    const batch = (await res.json()) as SellOrder[];
    orders.push(...batch);
    const header = Number(res.headers.get("x-pages"));
    // X-Pages may not be exposed via CORS; fall back to "full page means there may be more"
    pages = header > 0 ? header : batch.length >= PAGE_SIZE ? page + 1 : page;
    page++;
  } while (page <= pages && page <= 20);
  return orders;
}

const VOLUME_CACHE_KEY = "napstools.appraisal.volumes.v1";

function loadVolumeCache(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(VOLUME_CACHE_KEY) ?? "{}") as Record<string, number>;
  } catch {
    return {};
  }
}

function saveVolumeCache(cache: Record<string, number>) {
  try {
    localStorage.setItem(VOLUME_CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* storage unavailable: ignore */
  }
}

/** Packaged volume (m³) per unit; cached in localStorage since it never changes. */
export async function fetchPackagedVolumes(
  typeIds: number[],
  run: <T>(tasks: Array<() => Promise<T>>) => Promise<T[]>,
): Promise<Map<number, number>> {
  const cache = loadVolumeCache();
  const missing = typeIds.filter((id) => cache[id] === undefined);
  await run(
    missing.map((id) => async () => {
      try {
        const res = await esiFetch(`${ESI_BASE}/universe/types/${id}/?${DATASOURCE}&language=en`);
        if (!res.ok) return;
        const t = (await res.json()) as { packaged_volume?: number; volume?: number };
        cache[id] = t.packaged_volume ?? t.volume ?? 0;
      } catch {
        /* volume is informative only */
      }
    }),
  );
  saveVolumeCache(cache);
  return new Map(typeIds.map((id) => [id, cache[id] ?? 0]));
}

/** Runs async tasks with a concurrency limit, reporting progress. */
export function makeRunner(limit: number, onProgress?: (done: number) => void) {
  let done = 0;
  return async function run<T>(tasks: Array<() => Promise<T>>): Promise<T[]> {
    const results: T[] = new Array(tasks.length);
    let next = 0;
    async function worker() {
      while (next < tasks.length) {
        const i = next++;
        results[i] = await tasks[i]();
        done++;
        onProgress?.(done);
      }
    }
    await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
    return results;
  };
}
