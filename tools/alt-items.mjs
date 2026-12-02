// Alt+1 to Alt+8 open a party member's Items (#520), Enhanced. The keys are the game's own: Home or End
// to move the party list's highlight to that member, View, then Items where the game offers it. Escape
// goes back with the game's own Exit until the screen it was opened from is back.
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
 * The keys that open member `index` (0 for the first)'s sheet from this screen, or undefined where the
 * screen has no View for the party (a fight, a conversation, Camp's Magic or Alter, a View already open).
 * Items follows with `itemsKey` once the sheet is up: the game offers it only to a member who carries
 * something (at the treasure an empty-handed member's View is "Trade Drop Exit").
 */
export function itemsKeys(text, index) {
  const words = menuWords(text);
  if (!words.some(({ word, key }) => word === "View" && key === "v")) return;
  const list = partyRows(text);
  if (!list || index < 0 || list.top + index > list.bottom) return;
  const steps = list.top + index - list.selected;
  return [...Array(Math.abs(steps)).fill(steps > 0 ? "end" : "home"), "v"];
}

/** On the sheet View opened: ["i"] where the game offers Items, else [] (the sheet is as far as it goes). */
export function itemsKey(text) {
  // The sheet's line runs its prompt into the first word ("View:Items Trade Drop Exit"), so it is read whole.
  const line = Array(40).fill(" ");
  for (const [cell, character] of text ?? []) if (Math.floor(cell / 40) === 24) line[cell % 40] = String.fromCharCode(character);
  return /(?:^|[\s:])Items\b/.test(line.join("")) ? ["i"] : [];
}

/** Alt+1 to Alt+8 (Option on a Mac), on the number row or the keypad: the member's index, else undefined. */
export function altMember(event) {
  if (!event.altKey || event.ctrlKey || event.metaKey) return;
  const digit = /^(?:Digit|Numpad)([1-8])$/.exec(event.code ?? "");
  return digit ? Number(digit[1]) - 1 : undefined;
}
