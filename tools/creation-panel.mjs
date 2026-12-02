// Races at character creation (#524), Enhanced: the race's ability ranges and its class level limits, from
// the frame's `creationInfo` (the game's own race and class tables), on Pick Race for the highlighted race
// and on Pick Class for the race chosen. Only text is added; what can be chosen is the game's.
import { highlightedList } from "./mouse-play.mjs";

const abilityNames = ["INT", "WIS", "DEX", "CON", "CHA"];

/** The race the screen is about, or undefined: the highlighted race row, or the chosen race at Pick Class. */
export function creationRace(info, text) {
  if (!info) return;
  const list = highlightedList(text);
  if (!list) return;
  const row = (text ?? []).filter(([cell]) => Math.floor(cell / 40) === list.selected)
    .sort(([a], [b]) => a - b).map(([, character]) => String.fromCharCode(character)).join("").trim();
  // Pick Race: the highlighted race. Pick Class: the race chosen, while a class is highlighted.
  const listed = info.races.find(({ name }) => name === row);
  if (listed) return listed;
  if (/^(?:Cleric|Druid|Fighter|Paladin|Ranger|Magic-User|Thief|Monk)\b/.test(row)) return info.races.find(({ race }) => race === info.race);
}

const range = ([low, high], exceptional = 0) => `${low}-${high}${high === 18 && exceptional ? `/${exceptional === 100 ? "00" : String(exceptional).padStart(2, "0")}` : ""}`;

/** Two lines of game text: the ranges, then the level limits. */
export function creationLines(race) {
  const { male, female } = race.strength;
  const strength = `STR ${range([male[0], male[1]], male[2])}` +
    (female[0] !== male[0] || female[1] !== male[1] || female[2] !== male[2] ? ` (women ${range([female[0], female[1]], female[2])})` : "");
  const abilities = race.abilities.map((pair, index) => `${abilityNames[index]} ${range(pair)}`).join("  ");
  const limits = race.limits.map(({ name, levels: [low, mid, high] }) => low === high ? `${name} ${low}` :
    mid === high ? `${name} ${low} (${mid} with STR 17 or more)` :
    `${name} ${low} (${mid !== low ? `${mid} with STR 17, ` : ""}${high} with 18)`).join(", ");
  return [`${race.name}: ${strength}  ${abilities}`, `Highest level: ${limits}`];
}
