// Return thrown weapons (#534), Enhanced: the keys a player would press at the treasure after a won fight
// to take back each single weapon a member threw, and to ready it when that member has no weapon ready.
// What to take and ready comes from the game's memory (tools/thrown-return.ts, the frame's
// thrownReturns); every move is the game's own Take and Ready, one key at a time.
// Idea: Talonius's Brazen Crows (Retrieve Thrown).

export const treasureMenu = /View (?:Take )?Pool (?:Share )?Exit\s*$/;
const takeMenu = /Take: Money Items Exit\s*$/;
const lootList = /Items: Take Exit\s*$/;

/**
 * `game`: { press(key), view() (the frame's thrownReturns), screen() (the game's text) }.
 * Returns { taken: [names], readied: [names], stopped?: why }.
 */
export async function returnThrown(game, { limit = 24 } = {}) {
  const taken = [], readied = [];
  const at = (pattern) => pattern.test(game.screen());
  const back = async () => { for (let presses = 0; !at(treasureMenu) && presses < 5; presses++) await game.press("e"); };
  const choose = async (member) => {
    for (let presses = 0; game.view()?.actor !== member && presses < 12; presses++) await game.press("end");
    return game.view()?.actor === member;
  };
  for (let step = 0; step < limit; step++) {
    const view = game.view();
    if (!view || !at(treasureMenu)) break;
    const next = view.returns[0];
    if (next) {
      if (!(await choose(next.member))) return { taken, readied, stopped: `Could not choose ${next.name}.` };
      await game.press("t");
      if (!at(takeMenu)) { await back(); return { taken, readied, stopped: "Take did not open." }; }
      await game.press("i");
      if (!at(lootList)) { await back(); return { taken, readied, stopped: "The treasure's items did not open." }; }
      for (let row = 0; row < next.row; row++) await game.press("end");
      const before = JSON.stringify(game.view());
      await game.press("t");
      await back();
      if (JSON.stringify(game.view()) === before) return { taken, readied, stopped: `${next.name} could not take it back.` };
      taken.push(next.name);
      continue;
    }
    const ready = view.ready[0];
    if (!ready) break;
    if (!(await choose(ready.member))) return { taken, readied, stopped: `Could not choose ${ready.name}.` };
    await game.press("v");
    await game.press("i");
    if (!/Ready Trade/.test(game.screen())) { await back(); return { taken, readied, stopped: "The items did not open." }; }
    for (let row = 0; row < ready.row; row++) await game.press("end");
    await game.press("r");
    await back();
    readied.push(ready.name);
    if (game.view()?.ready.some((entry) => entry.member === ready.member)) return { taken, readied, stopped: `${ready.name} could not ready it.` };
  }
  return { taken, readied };
}

/** The native line after the returns: who took back a thrown weapon. */
export function returnLine({ taken, readied, stopped }) {
  const names = (list) => [...new Set(list)].join(", ");
  return [taken.length ? `Thrown weapons taken back: ${names(taken)}.` : "", readied.length ? `Readied again: ${names(readied)}.` : "", stopped ?? ""]
    .filter(Boolean).join(" ");
}
