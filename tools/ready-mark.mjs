// Characters ready to train (#522), Enhanced: on a party list the game drew, the names of the members the
// trainer would train now (the frame's `readyToTrain`, by the View sheet's own test) are drawn in the
// game's light magenta. The highlighted member keeps the game's own highlight. Only colours change.
import { highlightedList } from "./mouse-play.mjs";

export const readyColour = 13;
const highlight = 15;

/** The cells to draw in `readyColour`: each listed ready member's name, left of the list's other columns. */
export function readyCells(text, names) {
  const cells = new Set();
  if (!names?.length) return cells;
  const list = highlightedList(text);
  if (!list) return cells;
  const at = new Map((text ?? []).map(([cell, character, colour]) => [cell, [character, colour]]));
  for (let row = list.top; row <= list.bottom; row++) {
    for (const name of names) {
      for (const start of [list.column - 1, list.column]) {
        const span = [...name].map((_, index) => row * 40 + start + index);
        const matches = [...name].every((letter, index) => String.fromCharCode(at.get(span[index])?.[0] ?? 32) === letter);
        const after = at.get(row * 40 + start + name.length)?.[0] ?? 32;
        if (!matches || after > 32) continue;
        // The highlighted member keeps the game's highlight.
        if (span.some((cell) => at.get(cell)?.[1] === highlight)) continue;
        for (const cell of span) cells.add(cell);
      }
    }
  }
  return cells;
}
