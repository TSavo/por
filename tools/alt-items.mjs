// Alt+1 to Alt+8 open a party member's Items (#520), Enhanced. The keys are the game's own: Home or End
// to move the party list's highlight to that member, View, then Items. Escape goes back with the game's
// own Exit until the screen it was opened from is back.
import { highlightedList, menuWords } from "./mouse-play.mjs";

/** The party list's rows on this screen, top to bottom, or undefined; the "Name AC HP" heading is not one. */
function partyRows(text) {
  const list = highlightedList(text);
  if (!list) return;
  let { top } = list;
  const heading = (text ?? []).filter(([cell]) => Math.floor(cell / 40) === top)
    .sort(([a], [b]) => a - b).map(([, character]) => String.fromCharCode(character)).join("");
  if (/^\s*Name/.test(heading)) top++;
  return { ...list, top };
}

/**
 * The keys that open member `index` (0 for the first)'s Items from this screen, or undefined where the
 * screen has no View for the party (a fight, a conversation, Camp's Magic or Alter, a View already open).
 */
export function itemsKeys(text, index) {
  const words = menuWords(text);
  if (!words.some(({ word, key }) => word === "View" && key === "v")) return;
  const list = partyRows(text);
  if (!list || index < 0 || list.top + index > list.bottom) return;
  const steps = list.top + index - list.selected;
  return [...Array(Math.abs(steps)).fill(steps > 0 ? "end" : "home"), "v", "i"];
}

/** Alt+1 to Alt+8 (Option on a Mac), on the number row or the keypad: the member's index, else undefined. */
export function altMember(event) {
  if (!event.altKey || event.ctrlKey || event.metaKey) return;
  const digit = /^(?:Digit|Numpad)([1-8])$/.exec(event.code ?? "");
  return digit ? Number(digit[1]) - 1 : undefined;
}
