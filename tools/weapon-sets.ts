import type { Cpu } from "../src/cpu/machine.js";
import { code, data, segment } from "../src/runtime/bindings.js";
import { callOriginal, type Character } from "./original-call.js";

export type WeaponMode = "melee" | "missile";
export interface WeaponChoice extends Character {
  id: string;
  name: string;
  mode: WeaponMode;
  ready: boolean;
}
type Selection = Partial<Record<WeaponMode | "shield", string>>;
export type WeaponSetsData = Record<string, Selection>;
const byte = (m: Cpu, who: Character, at: number) =>
  m.read8(who.segment, (who.offset + at) & 0xffff);

export function weaponCharacterKey(m: Cpu, who: Character): string {
  const name = Array.from({ length: Math.min(15, byte(m, who, 0)) }, (_, i) =>
    String.fromCharCode(byte(m, who, i + 1)),
  )
    .join("")
    .trim();
  return JSON.stringify([name, byte(m, who, 0x2e), byte(m, who, 0x9e)]);
}

function permittedWeapons(m: Cpu, who: Character): number {
  const mask = byte(m, who, 0xb0);
  return byte(m, who, 0x9a) ? mask | 0x40 : mask;
}

function inventory(m: Cpu, who: Character): Character[] {
  const found: Character[] = [];
  let link = { segment: who.segment, offset: who.offset + 0xc8 };
  const seen = new Set<number>();
  for (;;) {
    const offset = m.read16(link.segment, link.offset),
      seg = m.read16(link.segment, link.offset + 2);
    if (!offset && !seg) return found;
    const address = m.linear(seg, offset);
    if (seen.has(address) || found.length >= 64)
      throw new Error("Invalid character inventory links");
    seen.add(address);
    found.push({ segment: seg, offset });
    link = { segment: seg, offset: offset + 0x2a };
  }
}

/** Identities omit the mutable label, pointers, quantity and Ready flag. Identical copies are interchangeable. */
function identifiedInventory(
  m: Cpu,
  who: Character,
): (Character & {
  id: string;
  name: string;
  ready: boolean;
  category: number;
  range: number;
})[] {
  const copies = new Map<string, number>();
  return inventory(m, who).map((item) => {
    const kind = byte(m, item, 0x2e),
      table = data.itemKinds + kind * 16;
    const category = m.read8(segment.data, table);
    const base = [
      kind,
      ...[0x2f, 0x30, 0x31, 0x32, 0x33, 0x3d, 0x3e].map((at) =>
        byte(m, item, at),
      ),
    ].join("-");
    const ordinal = copies.get(base) ?? 0;
    copies.set(base, ordinal + 1);
    const id = base + ":" + ordinal;
    const name = Array.from(
      { length: Math.min(39, byte(m, item, 0)) },
      (_, i) => String.fromCharCode(byte(m, item, i + 1)),
    )
      .join("")
      .trim()
      .replace(/^(?:Yes|No)\s+/, "");
    const choice = { ...item, id, name, ready: byte(m, item, 0x34) !== 0 };
    return { ...choice, category, range: m.read8(segment.data, table + 12) };
  });
}

/** One store per running game. Native record formats stay unchanged. */
export class WeaponSets {
  private sets: WeaponSetsData = {};
  snapshot(): WeaponSetsData {
    return structuredClone(this.sets);
  }
  restore(raw?: unknown): void {
    this.sets = {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
    for (const [key, value] of Object.entries(raw)) {
      if (!value || typeof value !== "object" || Array.isArray(value)) continue;
      const saved: Selection = {};
      for (const mode of ["melee", "missile", "shield"] as const) {
        const id = (value as Record<string, unknown>)[mode];
        if (typeof id === "string" && /^\d+(?:-\d+){7}:\d+$/.test(id))
          saved[mode] = id;
      }
      this.sets[key] = saved;
    }
  }
  choices(m: Cpu, who: Character): WeaponChoice[] {
    return identifiedInventory(m, who)
      .filter(
        (item) =>
          item.category === 0 &&
          (m.read8(
            segment.data,
            data.itemKinds + byte(m, item, 0x2e) * 16 + 13,
          ) &
            permittedWeapons(m, who)) !==
            0,
      )
      .flatMap<WeaponChoice>((item) => {
        const kind = byte(m, item, 0x2e);
        const choices: WeaponChoice[] = [];
        // The native kind sequence 0..40 is the hand weapons, with darts at 9.
        // Bows/crossbows 41..46 and sling 47 supply missile attacks only.
        if (kind <= 40 && kind !== 9) choices.push({ ...item, mode: "melee" });
        if (item.range > 0) choices.push({ ...item, mode: "missile" });
        return choices;
      });
  }
  selected(m: Cpu, who: Character): Partial<Record<WeaponMode, string>> {
    const key = weaponCharacterKey(m, who),
      saved = this.sets[key] ?? {};
    const choices = this.choices(m, who);
    for (const mode of ["melee", "missile"] as const)
      if (
        saved[mode] &&
        !choices.some((item) => item.id === saved[mode] && item.mode === mode)
      )
        delete saved[mode];
    return { ...saved };
  }
  /**
   * After identical stacks join (#405), a designation of a later copy (`…:1`) points at the copy that
   * remains (`…:0`): identical copies are interchangeable.
   */
  compact(m: Cpu, who: Character): void {
    const saved = this.sets[weaponCharacterKey(m, who)];
    if (!saved) return;
    const choices = this.choices(m, who);
    for (const mode of ["melee", "missile"] as const) {
      const id = saved[mode];
      if (!id || choices.some((item) => item.id === id && item.mode === mode)) continue;
      const first = id.replace(/:\d+$/, ":0");
      if (choices.some((item) => item.id === first && item.mode === mode)) saved[mode] = first;
    }
  }
  designate(m: Cpu, who: Character, id: string, mode?: WeaponMode): boolean {
    const choice = this.choices(m, who).find(
      (item) => item.id === id && (!mode || item.mode === mode),
    );
    if (!choice) return false;
    const key = weaponCharacterKey(m, who);
    (this.sets[key] ??= {})[choice.mode] = id;
    return true;
  }
  /** Native Ready enforces permissions, cursed items and hands. It never takes an attack. */
  activate(m: Cpu, who: Character, mode: WeaponMode): boolean {
    const id = this.selected(m, who)[mode];
    const selected = this.choices(m, who).find((item) => item.id === id);
    if (!selected) return false;
    if (selected.ready) return true;
    const memory = m.mem.slice();
    const selections = this.snapshot();
    let committed = false;
    const actor = [
      m.read16(segment.data, data.actor),
      m.read16(segment.data, data.actor + 2),
    ];
    m.write16(segment.data, data.actor, who.offset);
    m.write16(segment.data, data.actor + 2, who.segment);
    try {
      const all = inventory(m, who);
      const gear = identifiedInventory(m, who);
      const key = weaponCharacterKey(m, who);
      const shield = gear.find((item) => item.category === 1 && item.ready);

      const hands = m.read8(
        segment.data,
        data.itemKinds + byte(m, selected, 0x2e) * 16 + 1,
      );
      const permitted = permittedWeapons(m, who);
      if (
        !(
          permitted &
          m.read8(
            segment.data,
            data.itemKinds + byte(m, selected, 0x2e) * 16 + 13,
          )
        )
      )
        return false;
      const blocking = all.filter((item) => {
        const category = m.read8(
          segment.data,
          data.itemKinds + byte(m, item, 0x2e) * 16,
        );
        return (
          byte(m, item, 0x34) &&
          (category === 0 || (hands === 2 && category === 1))
        );
      });
      if (blocking.some((item) => byte(m, item, 0x36) !== 0)) return false;
      if (mode === "missile" && shield)
        (this.sets[key] ??= {}).shield = shield.id;
      for (const item of all) {
        if (!byte(m, item, 0x34)) continue;
        const category = m.read8(
          segment.data,
          data.itemKinds + byte(m, item, 0x2e) * 16,
        );
        if (category !== 0 && !(hands === 2 && category === 1)) continue;
        callOriginal(m, code.readyItem, [item.segment, item.offset]);
        callOriginal(m, code.rebuildEquipment, [who.segment, who.offset]);
        if (byte(m, item, 0x34)) return false;
      }
      callOriginal(m, code.readyItem, [selected.segment, selected.offset]);
      callOriginal(m, code.rebuildEquipment, [who.segment, who.offset]);
      const activated = byte(m, selected, 0x34) !== 0;
      if (activated && mode === "melee" && hands < 2) {
        const remembered = gear.find(
          (item) => item.category === 1 && item.id === this.sets[key]?.shield,
        );
        if (remembered && !byte(m, remembered, 0x34)) {
          callOriginal(m, code.readyItem, [
            remembered.segment,
            remembered.offset,
          ]);
          callOriginal(m, code.rebuildEquipment, [who.segment, who.offset]);
        }
      }
      committed = activated;
      return activated;
    } finally {
      if (!committed) {
        m.mem.set(memory);
        this.restore(selections);
      }
      m.write16(segment.data, data.actor, actor[0]!);
      m.write16(segment.data, data.actor + 2, actor[1]!);
    }
  }
}

const stores = new WeakMap<Cpu, WeaponSets>();
export function weaponSets(cpu: Cpu): WeaponSets {
  let store = stores.get(cpu);
  if (!store) {
    store = new WeaponSets();
    stores.set(cpu, store);
  }
  return store;
}
export interface WeaponControls {
  choices: { name: string; mode: WeaponMode; selected: boolean }[];
  melee: boolean;
  missile: boolean;
  combat: boolean;
}
export function weaponControls(
  cpu: Cpu,
  menu: string,
): WeaponControls | undefined {
  const combat = cpu.read8(segment.data, data.gameState) === 5;
  if (
    combat
      ? !menu.includes("AIM") || !menu.includes("QUICK")
      : !menu.startsWith("VIEW:") && !menu.startsWith("READYUSE")
  )
    return;
  const who = {
    offset: cpu.read16(segment.data, data.actor),
    segment: cpu.read16(segment.data, data.actor + 2),
  };
  if (!who.segment) return;
  const store = weaponSets(cpu),
    choices = store.choices(cpu, who),
    selected = store.selected(cpu, who);
  return {
    combat,
    choices: choices.map((item) => ({
      name: item.name,
      mode: item.mode,
      selected: selected[item.mode] === item.id,
    })),
    melee: Boolean(selected.melee),
    missile: Boolean(selected.missile),
  };
}
export function weaponCommand(
  cpu: Cpu,
  menu: string,
  command: string,
): "aim" | "changed" | undefined {
  const controls = weaponControls(cpu, menu);
  if (!controls) return;
  const who = {
    offset: cpu.read16(segment.data, data.actor),
    segment: cpu.read16(segment.data, data.actor + 2),
  };
  const match = /^:weapon (\d{1,2})$/.exec(command),
    store = weaponSets(cpu);
  if (match) {
    const item = store.choices(cpu, who)[+match[1]!];
    return item && store.designate(cpu, who, item.id, item.mode)
      ? "changed"
      : undefined;
  }
  if (!controls.combat) return;
  const mode =
    command === ":fire"
      ? "missile"
      : command === ":melee"
        ? "melee"
        : undefined;
  return mode && store.activate(cpu, who, mode) ? "aim" : undefined;
}
