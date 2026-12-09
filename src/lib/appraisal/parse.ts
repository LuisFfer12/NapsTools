/*
 * Parses a free-form shopping list into { name, quantity } entries.
 *
 * Accepted line formats (mixed in the same paste is fine):
 *   Tritanium\t1000            (inventory / multibuy copy, extra columns ignored)
 *   Tritanium x1000 | Tritanium x 1000
 *   1000x Tritanium | 1000 x Tritanium
 *   Tritanium 1,000
 *   1000 Tritanium
 *   Tritanium                  (quantity 1)
 *   EFT fits: [Golem, My fit] -> 1 Golem; "Module, Charge" -> 1 module (charge ignored);
 *             "Hornet II x5"  -> 5 drones
 * Duplicated names are merged (case-insensitive).
 */

export type ParsedLine = { name: string; quantity: number };

export function parseQuantity(raw: string): number | null {
  const cleaned = raw.trim().replace(/[\s,.'_]/g, "");
  if (!/^\d+$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function parseLine(line: string): ParsedLine | null {
  const text = line.trim();
  if (!text) return null;

  // EFT header: [Ship, Fit name]
  const header = /^\[([^,\]]+),[^\]]*\]$/.exec(text);
  if (header) return { name: header[1].trim(), quantity: 1 };
  // EFT empty slot markers: [Empty High slot] etc.
  if (/^\[.*\]$/.test(text)) return null;

  if (text.includes("\t")) {
    const cols = text.split("\t").map((c) => c.trim());
    const name = cols[0];
    if (!name) return null;
    const qty = cols.length > 1 ? parseQuantity(cols[1]) : null;
    return { name, quantity: qty ?? 1 };
  }

  let m = /^(.+?)\s+x\s?([\d][\d\s,.']*)$/i.exec(text);
  if (m) {
    const q = parseQuantity(m[2]);
    if (q) return { name: m[1].trim(), quantity: q };
  }

  m = /^([\d][\d,.']*)\s?x\s+(.+)$/i.exec(text);
  if (m) {
    const q = parseQuantity(m[1]);
    if (q) return { name: m[2].trim(), quantity: q };
  }

  m = /^(.+?)\s+([\d][\d,.']*)$/.exec(text);
  if (m) {
    const q = parseQuantity(m[2]);
    if (q) return { name: m[1].trim(), quantity: q };
  }

  m = /^([\d][\d,.']*)\s+(.+)$/.exec(text);
  if (m) {
    const q = parseQuantity(m[1]);
    if (q) return { name: m[2].trim(), quantity: q };
  }

  // EFT module with loaded charge: "Large Micro Jump Drive, Scourge Fury Heavy Missile"
  if (text.includes(", ")) {
    const [module] = text.split(", ");
    return { name: module.trim(), quantity: 1 };
  }

  return { name: text, quantity: 1 };
}

export function parseShoppingList(input: string): ParsedLine[] {
  const merged = new Map<string, ParsedLine>();
  for (const raw of input.split(/\r?\n/)) {
    const parsed = parseLine(raw);
    if (!parsed) continue;
    const name = parsed.name.replace(/\s+/g, " ");
    const key = name.toLowerCase();
    const existing = merged.get(key);
    if (existing) existing.quantity += parsed.quantity;
    else merged.set(key, { name, quantity: parsed.quantity });
  }
  return [...merged.values()];
}
