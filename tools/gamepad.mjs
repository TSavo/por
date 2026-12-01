// A standard gamepad plays the game (#515), Enhanced: each button is a key the page already takes, sent
// as that key's keydown, so every screen's own keyboard handling (and the game's) applies unchanged.
// D-pad (or left stick): the cursor keys. A: Enter. B: Escape. LB / RB: Home / End, the original's keys
// that step a menu's highlight and the party member. Start: Settings. Held directions repeat.

export const padKeys = { 12: "ArrowUp", 13: "ArrowDown", 14: "ArrowLeft", 15: "ArrowRight", 0: "Enter", 1: "Escape", 4: "Home", 5: "End", 9: "Start" };
const stick = (axes) => {
  const [x = 0, y = 0] = axes;
  if (Math.abs(x) < .6 && Math.abs(y) < .6) return undefined;
  return Math.abs(x) > Math.abs(y) ? (x < 0 ? "ArrowLeft" : "ArrowRight") : (y < 0 ? "ArrowUp" : "ArrowDown");
};
const repeating = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"]);

/** The keys held on the first connected pad: its pressed buttons' keys and the stick's direction. */
export function heldKeys(pads) {
  const pad = [...pads ?? []].find((entry) => entry?.connected);
  if (!pad) return new Set();
  const held = new Set(pad.buttons.flatMap((button, index) => button?.pressed && padKeys[index] ? [padKeys[index]] : []));
  const direction = stick(pad.axes ?? []);
  if (direction) held.add(direction);
  return held;
}

/**
 * Poll the pads each animation frame while `enabled()` and call `press(key)` once for each newly held
 * key, then again every 150 ms after 400 ms for a held direction. Unplugging lets go of everything.
 */
export function startGamepad({ enabled, press, now = () => performance.now(), pads = () => navigator.getGamepads?.() ?? [] }) {
  const since = new Map();
  const tick = () => {
    const held = enabled() ? heldKeys(pads()) : new Set();
    for (const key of [...since.keys()]) if (!held.has(key)) since.delete(key);
    for (const key of held) {
      const at = since.get(key);
      if (at === undefined) { since.set(key, now() + 400); press(key); }
      else if (repeating.has(key) && now() >= at) { since.set(key, now() + 150); press(key); }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
