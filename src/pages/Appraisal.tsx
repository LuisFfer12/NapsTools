/*
 * React page for /appraisal.
 * Janice-style appraisal: paste a shopping list, compare live sell orders in the
 * five empire trade hubs (via public ESI) and get a per-hub shopping list.
 */

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, ClipboardCopy, Loader2, Scale } from "lucide-react";
import { ToolChrome } from "../components/tool-ui";
import { HUB_BY_KEY, TRADE_HUBS, type HubKey } from "../data/tradeHubs";
import { parseShoppingList } from "../lib/appraisal/parse";
import { fetchPackagedVolumes, fetchSellOrders, makeRunner, resolveTypeNames, type SellOrder } from "../lib/appraisal/esi";
import { evaluateItem, groupByHub, type ItemResult, type Mode } from "../lib/appraisal/optimize";

const INPUT_KEY = "napstools.appraisal.input";
const HUBS_KEY = "napstools.appraisal.hubs";
const MODE_KEY = "napstools.appraisal.mode";

const EXAMPLE = `Tritanium\t100000
Nanite Repair Paste x500
50x Hornet II
Large Micro Jump Drive 1`;

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

function writeStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

const iskFull = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const intFmt = new Intl.NumberFormat("en-US");
const m3Fmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

function iskShort(v: number) {
  const abs = Math.abs(v);
  if (abs >= 1e12) return `${(v / 1e12).toFixed(2)}t`;
  if (abs >= 1e9) return `${(v / 1e9).toFixed(2)}b`;
  if (abs >= 1e6) return `${(v / 1e6).toFixed(2)}m`;
  if (abs >= 1e3) return `${(v / 1e3).toFixed(2)}k`;
  return v.toFixed(2);
}

type Result = {
  items: ItemResult[];
  unresolved: string[];
  hubs: HubKey[];
  fetchedAt: Date;
};

function CopyButton({ text, label = "Copiar multibuy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          /* clipboard blocked */
        }
      }}
      className="inline-flex items-center gap-1 border border-[#30343c] bg-[#0b0d11] px-2 py-1 text-[10px] uppercase tracking-widest text-slate-300 hover:border-[#53b6ff]/70 hover:text-[#8bd3ff]"
    >
      {copied ? <Check className="h-3 w-3 text-[#45cf78]" /> : <ClipboardCopy className="h-3 w-3" />}
      {copied ? "Copiado" : label}
    </button>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="border border-[#262933] bg-[#0b0d11]/85 px-3 py-2">
      <div className="text-[9px] uppercase tracking-widest text-slate-500">{label}</div>
      <div className={`mt-0.5 font-mono text-[17px] ${tone ?? "text-slate-100"}`}>{value}</div>
      {sub ? <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500">{sub}</div> : null}
    </div>
  );
}

function HubListCard({ list }: { list: ReturnType<typeof groupByHub>[number] }) {
  const hub = HUB_BY_KEY[list.hub];
  const multibuy = list.lines.map((l) => `${l.name}\t${l.quantity}`).join("\n");
  return (
    <section className="border border-[#262933] bg-[#05070b]">
      <div className="flex items-start justify-between gap-3 border-b border-[#262933] bg-[#0b0d11] px-3 py-2">
        <div className="min-w-0">
          <div className="text-sm font-semibold uppercase tracking-widest text-[#8bd3ff]">{hub.name}</div>
          <div className="truncate text-[10px] text-slate-500">{hub.station}</div>
        </div>
        <CopyButton text={multibuy} />
      </div>
      <table className="w-full text-[12px]">
        <thead>
          <tr className="text-[9px] uppercase tracking-widest text-slate-500">
            <th className="px-3 py-1.5 text-left font-normal">Item</th>
            <th className="px-2 py-1.5 text-right font-normal">Qty</th>
            <th className="hidden px-2 py-1.5 text-right font-normal sm:table-cell">Unit. (média)</th>
            <th className="px-3 py-1.5 text-right font-normal">Total</th>
          </tr>
        </thead>
        <tbody>
          {list.lines.map((l) => (
            <tr key={l.typeId} className="border-t border-[#161a21]">
              <td className="px-3 py-1 text-slate-200">{l.name}</td>
              <td className="px-2 py-1 text-right font-mono text-slate-300">{intFmt.format(l.quantity)}</td>
              <td className="hidden px-2 py-1 text-right font-mono text-slate-400 sm:table-cell">
                {iskFull.format(l.cost / l.quantity)}
              </td>
              <td className="px-3 py-1 text-right font-mono text-slate-100">{iskShort(l.cost)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-[#262933] bg-[#0b0d11]">
            <td className="px-3 py-1.5 text-[10px] uppercase tracking-widest text-slate-400">
              {list.lines.length} {list.lines.length === 1 ? "item" : "itens"} · {m3Fmt.format(list.volume)} m³
            </td>
            <td colSpan={3} className="px-3 py-1.5 text-right font-mono text-[13px] text-[#45cf78]">
              {iskFull.format(list.total)} ISK
            </td>
          </tr>
        </tfoot>
      </table>
    </section>
  );
}

function ComparisonTable({ result }: { result: Result }) {
  const hubs = result.hubs;
  // Cost of the whole list in one hub, when that hub alone can fill everything
  const allIn = hubs.map((h) => {
    let total = 0;
    let ok = true;
    for (const item of result.items) {
      const q = item.quotes.find((x) => x.hub === h);
      if (!q || !q.enough) ok = false;
      total += q?.cost ?? 0;
    }
    return { hub: h, total, ok };
  });

  return (
    <div className="overflow-x-auto border border-[#262933] bg-[#05070b]">
      <table className="w-full min-w-[760px] text-[12px]">
        <thead>
          <tr className="bg-[#0b0d11] text-[9px] uppercase tracking-widest text-slate-500">
            <th className="px-3 py-2 text-left font-normal">Item</th>
            <th className="px-2 py-2 text-right font-normal">Qty</th>
            {hubs.map((h) => (
              <th key={h} className="px-2 py-2 text-right font-normal">
                {HUB_BY_KEY[h].name}
              </th>
            ))}
            <th className="px-3 py-2 text-left font-normal">Comprar em</th>
          </tr>
        </thead>
        <tbody>
          {result.items.map((item) => {
            const chosen = new Set(item.allocations.map((a) => a.hub));
            return (
              <tr key={item.typeId} className="border-t border-[#161a21] align-top">
                <td className="px-3 py-1.5 text-slate-200">
                  {item.name}
                  {item.shortfall > 0 ? (
                    <div className="text-[10px] text-[#f0d18b]">
                      faltam {intFmt.format(item.shortfall)} unidades em todos os hubs
                    </div>
                  ) : null}
                </td>
                <td className="px-2 py-1.5 text-right font-mono text-slate-300">{intFmt.format(item.quantity)}</td>
                {hubs.map((h) => {
                  const q = item.quotes.find((x) => x.hub === h);
                  if (!q || q.bestPrice === null) {
                    return (
                      <td key={h} className="px-2 py-1.5 text-right font-mono text-slate-600">
                        —
                      </td>
                    );
                  }
                  const isChosen = chosen.has(h);
                  return (
                    <td
                      key={h}
                      className={`px-2 py-1.5 text-right font-mono ${
                        isChosen ? "bg-[#0d2016] text-[#7ee2a0]" : q.enough ? "text-slate-300" : "text-slate-500"
                      }`}
                    >
                      <div>{iskShort(q.cost / Math.max(q.filled, 1))}</div>
                      <div className={`text-[10px] ${q.enough ? "text-slate-500" : "text-[#f0d18b]"}`}>
                        {q.enough ? iskShort(q.cost) : `só ${intFmt.format(q.available)}`}
                      </div>
                    </td>
                  );
                })}
                <td className="px-3 py-1.5 text-[11px]">
                  {item.allocations.map((a) => (
                    <div key={a.hub} className="whitespace-nowrap text-[#8bd3ff]">
                      {HUB_BY_KEY[a.hub].name}
                      {item.split ? <span className="text-slate-500"> × {intFmt.format(a.quantity)}</span> : null}
                    </div>
                  ))}
                  {item.cheaperButShort && !(item.allocations.length === 1 && item.allocations[0].hub === item.cheaperButShort) ? (
                    <div className="mt-0.5 max-w-[16rem] text-[10px] leading-snug text-[#f0d18b]">
                      Menor preço em {HUB_BY_KEY[item.cheaperButShort].name}, mas sem volume suficiente
                    </div>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="border-t border-[#262933] bg-[#0b0d11] text-[11px]">
            <td colSpan={2} className="px-3 py-2 text-[9px] uppercase tracking-widest text-slate-500">
              Tudo em um hub
            </td>
            {allIn.map((a) => (
              <td key={a.hub} className="px-2 py-2 text-right font-mono">
                {a.ok ? (
                  <span className="text-slate-200">{iskShort(a.total)}</span>
                ) : (
                  <span className="text-[10px] text-[#f0d18b]">sem volume</span>
                )}
              </td>
            ))}
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export default function Appraisal() {
  const [input, setInput] = useState<string>(() => readStorage(INPUT_KEY, ""));
  const [hubs, setHubs] = useState<HubKey[]>(() => readStorage(HUBS_KEY, TRADE_HUBS.map((h) => h.key)));
  const [mode, setMode] = useState<Mode>(() => readStorage(MODE_KEY, "single"));
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [raw, setRaw] = useState<{
    items: Array<{ typeId: number; name: string; quantity: number; unitVolume: number }>;
    orders: Map<number, Map<HubKey, SellOrder[]>>;
    unresolved: string[];
    hubs: HubKey[];
    fetchedAt: Date;
  } | null>(null);

  useEffect(() => writeStorage(INPUT_KEY, input), [input]);
  useEffect(() => writeStorage(HUBS_KEY, hubs), [hubs]);
  useEffect(() => writeStorage(MODE_KEY, mode), [mode]);

  const parsed = useMemo(() => parseShoppingList(input), [input]);

  // Re-evaluate locally when the mode changes, without refetching
  const result: Result | null = useMemo(() => {
    if (!raw) return null;
    const items = raw.items.map((it) => evaluateItem(it, raw.orders.get(it.typeId) ?? new Map(), mode));
    items.sort((a, b) => b.totalCost - a.totalCost);
    return { items, unresolved: raw.unresolved, hubs: raw.hubs, fetchedAt: raw.fetchedAt };
  }, [raw, mode]);

  const lists = useMemo(() => (result ? groupByHub(result.items) : []), [result]);

  async function appraise() {
    if (!parsed.length || !hubs.length) return;
    setLoading(true);
    setError(null);
    try {
      const resolved = await resolveTypeNames(parsed.map((p) => p.name));
      const unresolved: string[] = [];
      const items: Array<{ typeId: number; name: string; quantity: number; unitVolume: number }> = [];
      const byId = new Map<number, (typeof items)[number]>();
      for (const p of parsed) {
        const t = resolved.get(p.name.toLowerCase());
        if (!t) {
          unresolved.push(p.name);
          continue;
        }
        const existing = byId.get(t.id);
        if (existing) existing.quantity += p.quantity;
        else {
          const it = { typeId: t.id, name: t.name, quantity: p.quantity, unitVolume: 0 };
          byId.set(t.id, it);
          items.push(it);
        }
      }

      const selected = TRADE_HUBS.filter((h) => hubs.includes(h.key));
      const total = items.length * selected.length + items.length;
      setProgress({ done: 0, total });
      const run = makeRunner(8, (done) => setProgress({ done, total }));

      const orders = new Map<number, Map<HubKey, SellOrder[]>>();
      const tasks = items.flatMap((it) =>
        selected.map((hub) => async () => {
          const all = await fetchSellOrders(hub.regionId, it.typeId);
          const atHub = all.filter((o) => o.location_id === hub.stationId && !o.is_buy_order);
          const m = orders.get(it.typeId) ?? new Map<HubKey, SellOrder[]>();
          m.set(hub.key, atHub);
          orders.set(it.typeId, m);
        }),
      );
      await run(tasks);

      const volumes = await fetchPackagedVolumes(items.map((i) => i.typeId), run);
      for (const it of items) it.unitVolume = volumes.get(it.typeId) ?? 0;

      setRaw({ items, orders, unresolved, hubs: selected.map((h) => h.key), fetchedAt: new Date() });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
      setProgress(null);
    }
  }

  const totals = useMemo(() => {
    if (!result) return null;
    const total = result.items.reduce((s, i) => s + i.totalCost, 0);
    const volume = result.items.reduce((s, i) => s + i.bought * i.unitVolume, 0);
    const units = result.items.reduce((s, i) => s + i.bought, 0);
    // Best single-hub alternative for the whole list
    let bestSingle: { hub: HubKey; total: number } | null = null;
    for (const h of result.hubs) {
      let t = 0;
      let ok = true;
      for (const it of result.items) {
        const q = it.quotes.find((x) => x.hub === h);
        if (!q?.enough) ok = false;
        t += q?.cost ?? 0;
      }
      if (ok && (!bestSingle || t < bestSingle.total)) bestSingle = { hub: h, total: t };
    }
    const shortItems = result.items.filter((i) => i.shortfall > 0);
    return { total, volume, units, bestSingle, shortItems };
  }, [result]);

  const allMultibuy = lists
    .map((l) => `# ${HUB_BY_KEY[l.hub].name}\n${l.lines.map((x) => `${x.name}\t${x.quantity}`).join("\n")}`)
    .join("\n\n");

  return (
    <div className="tt-tool-v2 tt2-reference-page min-h-screen leading-snug text-slate-100">
      <div className="mx-auto max-w-[1320px] px-2 py-3 sm:px-4 sm:py-6">
        <div className="tt2-window">
          <ToolChrome
            section="Market"
            title="Appraisal"
            badge="Live ESI"
            context="Trade Hubs"
            status={
              result
                ? `Ordens de ${result.fetchedAt.toLocaleTimeString()} · ${result.items.length} itens`
                : "Jita · Amarr · Dodixie · Rens · Hek"
            }
          />

          <div className="space-y-4 p-3 sm:p-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
              <div className="flex flex-col border border-[#262933] bg-[#0b0d11]/80">
                <div className="flex items-center justify-between border-b border-[#262933] px-3 py-2">
                  <span className="text-[10px] uppercase tracking-widest text-slate-400">Lista de compras</span>
                  <span className="text-[10px] text-slate-500">
                    {parsed.length} {parsed.length === 1 ? "item" : "itens"} reconhecidos
                  </span>
                </div>
                <textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  spellCheck={false}
                  placeholder={`Cole aqui: inventário, multibuy, fit EFT ou "Nome quantidade" por linha\n\n${EXAMPLE}`}
                  className="block min-h-56 w-full flex-1 resize-y border-0 bg-transparent px-3 py-2 font-mono text-[12px] text-slate-200 outline-none"
                />
              </div>

              <div className="space-y-3 border border-[#262933] bg-[#0b0d11]/80 p-3">
                <div>
                  <div className="mb-1.5 text-[9px] uppercase tracking-widest text-slate-500">Trade hubs</div>
                  <div className="flex flex-wrap gap-1.5">
                    {TRADE_HUBS.map((h) => {
                      const on = hubs.includes(h.key);
                      return (
                        <button
                          key={h.key}
                          type="button"
                          title={h.station}
                          onClick={() => setHubs((prev) => (on ? prev.filter((k) => k !== h.key) : [...prev, h.key]))}
                          className={`border px-2 py-1 text-[11px] transition-colors ${
                            on
                              ? "border-[#53b6ff]/70 bg-[#08131d] text-[#8bd3ff]"
                              : "border-[#30343c] text-slate-500 hover:text-slate-300"
                          }`}
                        >
                          {h.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 text-[9px] uppercase tracking-widest text-slate-500">Estratégia</div>
                  <div className="grid grid-cols-1 gap-1.5">
                    {(
                      [
                        ["single", "Um hub por item", "Compra cada item inteiro no hub mais barato que tenha volume. Só divide se nenhum hub tiver tudo."],
                        ["split", "Menor custo absoluto", "Pega as ordens mais baratas de qualquer hub, mesmo que um item fique dividido."],
                      ] as const
                    ).map(([key, label, hint]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setMode(key)}
                        className={`border px-2 py-1.5 text-left transition-colors ${
                          mode === key ? "border-[#53b6ff]/70 bg-[#08131d]" : "border-[#30343c] hover:border-[#4a5160]"
                        }`}
                      >
                        <div className={`text-[11px] ${mode === key ? "text-[#8bd3ff]" : "text-slate-300"}`}>{label}</div>
                        <div className="text-[10px] leading-snug text-slate-500">{hint}</div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={appraise}
                    disabled={loading || !parsed.length || !hubs.length}
                    className="inline-flex flex-1 items-center justify-center gap-2 border border-[#438ec0] bg-[#146791] px-3 py-2 text-[11px] uppercase tracking-widest text-white hover:bg-[#1979aa] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Scale className="h-3.5 w-3.5" />}
                    {loading ? (progress ? `${progress.done}/${progress.total}` : "Resolvendo…") : "Appraise"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInput("");
                      setRaw(null);
                    }}
                    className="border border-[#30343c] px-3 py-2 text-[11px] uppercase tracking-widest text-slate-400 hover:text-slate-200"
                  >
                    Limpar
                  </button>
                </div>
                <p className="text-[10px] leading-relaxed text-slate-500">
                  Só ordens de venda na estação principal de cada hub. Preço = custo real percorrendo o book
                  até completar a quantidade. A ESI atualiza as ordens a cada ~5 min.
                </p>
              </div>
            </div>

            {error ? (
              <div className="flex items-center gap-2 border border-[#79404a] bg-[#2a1015] px-3 py-2 text-[12px] text-[#ffb4bd]">
                <AlertTriangle className="h-4 w-4" /> {error}
              </div>
            ) : null}

            {result && totals ? (
              <>
                <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                  <Stat
                    label="Total gasto"
                    value={`${iskShort(totals.total)} ISK`}
                    sub={`${iskFull.format(totals.total)} ISK`}
                    tone="text-[#45cf78]"
                  />
                  <Stat
                    label="Itens"
                    value={intFmt.format(totals.units)}
                    sub={`${result.items.length} tipos · ${lists.length} ${lists.length === 1 ? "hub" : "hubs"}`}
                  />
                  <Stat label="Volume" value={`${m3Fmt.format(totals.volume)} m³`} sub="empacotado" />
                  <Stat
                    label="Economia vs 1 hub"
                    value={
                      totals.bestSingle ? `${iskShort(Math.max(totals.bestSingle.total - totals.total, 0))} ISK` : "—"
                    }
                    sub={
                      totals.bestSingle
                        ? `tudo em ${HUB_BY_KEY[totals.bestSingle.hub].name}: ${iskShort(totals.bestSingle.total)}`
                        : "nenhum hub tem tudo sozinho"
                    }
                    tone={totals.bestSingle ? "text-[#8bd3ff]" : "text-slate-500"}
                  />
                </div>

                {result.unresolved.length ? (
                  <div className="border border-[#6b5628] bg-[#1a1408] px-3 py-2 text-[12px] text-[#f0d18b]">
                    <span className="font-semibold">Não reconhecidos ({result.unresolved.length}):</span>{" "}
                    {result.unresolved.join(", ")}
                    <span className="text-[#bfa56b]"> — confira se o nome está exatamente como no jogo (em inglês).</span>
                  </div>
                ) : null}

                {totals.shortItems.length ? (
                  <div className="border border-[#6b5628] bg-[#1a1408] px-3 py-2 text-[12px] text-[#f0d18b]">
                    <span className="font-semibold">Sem volume suficiente em nenhum hub:</span>{" "}
                    {totals.shortItems
                      .map((i) => `${i.name} (faltam ${intFmt.format(i.shortfall)})`)
                      .join(", ")}
                  </div>
                ) : null}

                {lists.length ? (
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[10px] uppercase tracking-widest text-slate-400">Lista por trade hub</span>
                      {lists.length > 1 ? <CopyButton text={allMultibuy} label="Copiar todas" /> : null}
                    </div>
                    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                      {lists.map((l) => (
                        <HubListCard key={l.hub} list={l} />
                      ))}
                    </div>
                  </div>
                ) : null}

                {result.items.length ? (
                  <div>
                    <div className="mb-2 text-[10px] uppercase tracking-widest text-slate-400">
                      Comparação entre hubs <span className="normal-case tracking-normal text-slate-500">(preço médio por unidade · total)</span>
                    </div>
                    <ComparisonTable result={result} />
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
