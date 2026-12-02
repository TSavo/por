/**
 * The original's slip (#535): at "How much Platinum will you trade?" and the other amount prompts,
 * Backspace takes the last digit out of the amount but blanks the cell after it, so the digit stays
 * on screen. Typing 3, 5, Backspace shows "35" and trades 3. Enhanced blanks the digits past the
 * amount the game holds; the amount itself, and every key, are the game's. Idea: Talonius's Brazen
 * Crows (Fixes) and jjanow's OpenGoldBox (original bugs list).
 *
 * The game redraws the whole amount when a digit is typed (clamped to what can be given), so after a
 * digit the screen is right and its digits are the amount. Each Backspace then takes one digit off.
 */
const prompt = /^How much .+\? ?(\d*) *$/;

/** The amount prompt on the bottom row of the game's text cells: the cells of its digits, in order. */
export function amountDigits(cells: readonly (readonly [number, number, number])[]): number[] | undefined {
  const row = Array<string>(40).fill(" ");
  for (const [cell, character] of cells) if (cell >= 960 && cell < 1000) row[cell - 960] = String.fromCharCode(character);
  const line = row.join("");
  const match = prompt.exec(line.trim());
  if (!match) return;
  const end = line.trimEnd().length;
  const digits = match[1]!.length;
  return Array.from({ length: digits }, (_, index) => 960 + end - digits + index);
}

/** Follows one amount prompt: give it each key the game read and the cells it then shows. */
export function amountEntry() {
  let held: number | undefined;
  return {
    /**
     * After `key` (the key the game was given, or undefined), with `cells` on screen: the cells of
     * digits the game no longer holds, for Enhanced to blank. Empty when the screen is right.
     */
    settle(key: string | undefined, cells: readonly (readonly [number, number, number])[]): number[] {
      const digits = amountDigits(cells);
      if (!digits) { held = undefined; return []; }
      if (held === undefined || key === undefined || /^[0-9]$/.test(key)) held = digits.length;
      else if (key === "backspace") held = Math.max(0, held - 1);
      return digits.slice(held);
    },
  };
}
