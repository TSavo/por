// Temple Repair (#526), shared by the page and its check: from the temple menu, buy what the party needs
// one service at a time through the temple's own Heal, with the keys a player presses: End to the member,
// Heal, End to the row, Heal, Yes to the price. The needs come from the runner (tools/temple-care.ts);
// a purchase that changes nothing (the temple wanted more money than the party has) is skipped after.
// Idea: Talonius / Brazen Crows (temple Repair).

export const templeMenu = /Heal View (?:Take )?Pool (?:Share )?Appraise Exit\s*$/;
export const lightWounds = { row: 2, name: "Cure Light Wounds", price: 100 };

/** The next purchase: a member's services in the temple's order, then wounds; none when all is done. */
export function nextRepair(care, skip = new Set()) {
  if (!care) return;
  for (const [member, { needs }] of care.members.entries()) {
    const need = needs.find(({ row }) => !skip.has(`${member}:${row}`));
    if (need) return { member, ...need };
  }
  // Wounds once a member's services are done: not for one the money left dead or stoned.
  for (const [member, { needs, wounds }] of care.members.entries()) {
    if (wounds > 0 && !needs.length && !skip.has(`${member}:${lightWounds.row}`)) return { member, ...lightWounds };
  }
}

const number = (value) => value.toLocaleString("en-US");
/** The quote, in the game's words: the services by name and count, their total, and the wounds. */
export function repairQuote(care) {
  if (!care) return "";
  const counts = new Map();
  for (const { needs } of care.members) for (const { name, price } of needs) counts.set(name, { price, count: (counts.get(name)?.count ?? 0) + 1 });
  const services = [...counts].map(([name, { count }]) => (count > 1 ? `${name} x${count}` : name));
  const wounded = care.members.filter(({ wounds }) => wounds > 0).length;
  if (!services.length && !wounded) return "Nobody needs healing.";
  const parts = [];
  if (services.length) parts.push(`${services.join(", ")}: ${number(care.total)} gp`);
  if (wounded) parts.push(`${care.wounds} hp of wounds, Cure Light Wounds at 100 gp each (about ${number(Math.ceil(care.wounds / 4.5) * 100)} gp)`);
  return parts.join("; then ");
}

/**
 * Buy everything `nextRepair` names. `game` has press(key) (resolves once the game took the key),
 * care() (the runner's templeCare, at the temple menu) and screen() (the game's text). Returns what was
 * bought and what was skipped for want of money.
 */
export async function repair(game, { limit = 300 } = {}) {
  const bought = [], skip = new Set(), refused = [];
  const at = (pattern) => pattern.test(game.screen());
  for (let step = 0; step < limit; step++) {
    const before = game.care();
    const next = nextRepair(before, skip);
    if (!next) return { bought, refused, done: true };
    if (!at(templeMenu)) return { bought, refused, stopped: "The temple menu is not showing." };
    for (let presses = 0; game.care()?.actor !== next.member && presses < 12; presses++) await game.press("end");
    if (game.care()?.actor !== next.member) return { bought, refused, stopped: `Could not choose ${before.members[next.member].name}.` };
    const member = JSON.stringify(game.care().members[next.member]);
    await game.press("h");
    for (let row = 0; row < next.row; row++) await game.press("end");
    await game.press("h");
    if (!/will only cost \d+ gold pieces/i.test(game.screen().replace(/\s+/g, " ")) || !/Yes No\s*$/.test(game.screen())) {
      // The temple asked something else (a member who does not need it): No, and stop.
      await game.press("n");
      for (let presses = 0; !at(templeMenu) && presses < 4; presses++) await game.press(/Heal Exit\s*$/.test(game.screen()) ? "e" : "enter");
      return { bought, refused, stopped: `The temple did not offer ${next.name} for ${before.members[next.member].name}.` };
    }
    await game.press("y");
    for (let presses = 0; !at(templeMenu) && presses < 6; presses++) await game.press(/Heal Exit\s*$/.test(game.screen()) ? "e" : "enter");
    if (JSON.stringify(game.care()?.members[next.member]) === member) {
      skip.add(`${next.member}:${next.row}`);
      refused.push(next);
    } else bought.push(next);
  }
  return { bought, refused, stopped: "Too many purchases." };
}
