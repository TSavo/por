import type { Cpu } from "../src/cpu/machine.js";
import { code, data, segment as unit, type Where } from "../src/runtime/bindings.js";
import { loadedSlices } from "../src/runtime/overlay.js";

/**
 * Buy list filter (#525), Enhanced. A shop's Buy (slice 6 0361 in 1.3, 034f in the first release) asks
 * its selector (slice 6 0030) for an item: the selector writes each stock row's price, runs the game's
 * list menu over data.treasureItems and returns the chosen item itself (not a row number), and Buy then
 * sells that item at its own price. Here, as the selector starts, only the stock's links are changed so
 * the list holds the wanted kind (Melee, Ranged, Armor, Ammo, Misc) and, with Usable, only what the
 * buyer's classes may ready (the game's own Ready test: the kind table's byte 13 against the record's
 * +0xb0). Every link is put back as the selector returns, before Buy acts, so prices, stock and the
 * purchase are the game's own. A filter that would leave nothing shows the whole list and says so.
 * Idea: Talonius / Brazen Crows (new Buy screen: tabs and Show Usable).
 */
export type ShopKind = "all" | "melee" | "ranged" | "armor" | "ammo" | "misc";
export const shopKinds: ShopKind[] = ["all", "melee", "ranged", "armor", "ammo", "misc"];
export interface ShopFilter { kind: ShopKind; usable: boolean }
export interface ShopFilterState extends ShopFilter { shown: number; total: number; empty: boolean }

let enabled = false;
let filter: ShopFilter = { kind: "all", usable: false };
let last: ShopFilterState | undefined;
export function setShopFilter(on: boolean, wanted: ShopFilter): void { enabled = on; filter = wanted; }
/** What the selector showed last time it ran: the filter, how many rows of how many. */
export function shopFilterState(): ShopFilterState | undefined { return enabled ? last : undefined; }

/** The filter from the page's options words: shop-melee (or ranged, armor, ammo, misc) and shop-usable. */
export function shopFilterFrom(words: Set<string>): ShopFilter {
  const kind = shopKinds.find((name) => name !== "all" && words.has(`shop-${name}`)) ?? "all";
  return { kind, usable: words.has("shop-usable") };
}

interface Far { offset: number; segment: number }
const next = 0x2a;
const far = (cpu: Cpu, at: Far): Far => ({ offset: cpu.read16(at.segment, at.offset & 0xffff), segment: cpu.read16(at.segment, (at.offset + 2) & 0xffff) });
const put = (cpu: Cpu, at: Far, value: Far) => { cpu.write16(at.segment, at.offset & 0xffff, value.offset); cpu.write16(at.segment, (at.offset + 2) & 0xffff, value.segment); };
const isNull = (at: Far) => !at.offset && !at.segment;
const same = (a: Far, b: Far) => a.offset === b.offset && a.segment === b.segment;

/** The kind of a stock item by the game's kind table: category 0 weapons (hand weapons 0..40 melee, darts and bows ranged), 10 ammunition (with damage dice; else misc), 1 and 2 shields and armor. */
export function stockKind(cpu: Cpu, item: Far): Exclude<ShopKind, "all"> {
  const kindId = cpu.read8(item.segment, (item.offset + 0x2e) & 0xffff);
  const category = cpu.read8(unit.data, data.itemKinds + kindId * 16);
  if (category === 0) return kindId <= 40 && kindId !== 9 ? "melee" : "ranged";
  if (category === 10) return cpu.read8(unit.data, data.itemKinds + kindId * 16 + 2) ? "ammo" : "misc";
  if (category === 1 || category === 2) return "armor";
  return "misc";
}

/** The game's Ready test (slice 19 162a in 1.3): the kind's classes (byte 13) against the record's +0xb0. */
export function usableBy(cpu: Cpu, who: Far, item: Far): boolean {
  const kindId = cpu.read8(item.segment, (item.offset + 0x2e) & 0xffff);
  return (cpu.read8(unit.data, data.itemKinds + kindId * 16 + 13) & cpu.read8(who.segment, (who.offset + 0xb0) & 0xffff)) !== 0;
}

export function stockItems(cpu: Cpu): Far[] {
  const items: Far[] = [];
  for (let at = far(cpu, { segment: unit.data, offset: data.treasureItems }); !isNull(at) && items.length < 128; at = far(cpu, { ...at, offset: at.offset + next })) items.push(at);
  return items;
}

/** Relink the stock to the wanted items; what to put back, or undefined when the list stands. */
export function filterStock(cpu: Cpu, wanted: ShopFilter, current: Far, index: Far): { links: [Far, Far][]; head: Far } | undefined {
  const who = far(cpu, { segment: unit.data, offset: data.actor });
  const items = stockItems(cpu);
  const kept = items.filter((item) => (wanted.kind === "all" || stockKind(cpu, item) === wanted.kind) && (!wanted.usable || usableBy(cpu, who, item)));
  last = { ...wanted, shown: kept.length || items.length, total: items.length, empty: !kept.length };
  if (!kept.length || kept.length === items.length) return;
  const head = far(cpu, { segment: unit.data, offset: data.treasureItems });
  const saved = { links: items.map((item): [Far, Far] => [item, far(cpu, { ...item, offset: item.offset + next })]), head };
  put(cpu, { segment: unit.data, offset: data.treasureItems }, kept[0]!);
  kept.forEach((item, i) => put(cpu, { ...item, offset: item.offset + next }, kept[i + 1] ?? { offset: 0, segment: 0 }));
  // The list menu starts on the current item and row: the first wanted one when it was left out.
  const row = cpu.read16(index.segment, index.offset);
  const at = kept.findIndex((item) => same(item, far(cpu, current)));
  if (at < 0 || row < 1 || row > kept.length) { put(cpu, current, kept[0]!); cpu.write16(index.segment, index.offset, 1); }
  return saved;
}

export function restoreStock(cpu: Cpu, saved: { links: [Far, Far][]; head: Far }): void {
  for (const [item, link] of saved.links) put(cpu, { ...item, offset: item.offset + next }, link);
  put(cpu, { segment: unit.data, offset: data.treasureItems }, saved.head);
}

export function installShopFilter(cpu: Cpu): void {
  const where = code.shopStockMenu as Where & { slice: number };
  const buy = code.shopBuy as Where & { slice: number; end: number };
  const slice = loadedSlices.find(({ index }) => index === where.slice);
  if (!slice) return;
  const wrap = (original: (m: Cpu) => void) => Object.assign((m: Cpu) => {
    // push cs; call: the return, then the row's index, the current item, the chosen item, the key.
    const from = m.read16(m.ss, m.sp);
    if (m !== cpu || from < buy.at || from >= buy.end) return original(m);
    if (!enabled) { last = undefined; return original(m); }
    const arg = (at: number): Far => ({ offset: m.read16(m.ss, (m.sp + at) & 0xffff), segment: m.read16(m.ss, (m.sp + at + 2) & 0xffff) });
    const saved = filterStock(m, filter, arg(8), arg(4));
    if (!saved) return original(m);
    try { original(m); } finally { restoreStock(m, saved); }
  }, { shopFilter: true });
  for (const table of new Set([slice.procs, slice.near])) {
    const original = table.get(where.at);
    if (original && !(original as { shopFilter?: boolean }).shopFilter) table.set(where.at, wrap(original));
  }
}
