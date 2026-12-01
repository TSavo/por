// The combat log panel (#512): the fight's reports, grouped by round, newest at the bottom.
// Pure DOM from the frame's `combatLog` ([round, text] pairs); play.js opens, scrolls and closes it.

/** Fill `list` with "Round N" headings and the reports under each; returns whether it changed. */
export function renderCombatLog(list, entries) {
  const shown = JSON.stringify(entries);
  if (list.dataset.shown === shown) return false;
  list.dataset.shown = shown;
  const rows = [];
  let round;
  for (const [number, text] of entries) {
    if (number !== round) {
      round = number;
      const heading = document.createElement("li");
      heading.className = "log-round";
      heading.textContent = `Round ${number}`;
      rows.push(heading);
    }
    const line = document.createElement("li");
    line.textContent = text;
    rows.push(line);
  }
  if (!rows.length) {
    const empty = document.createElement("li");
    empty.textContent = "Nothing has happened yet.";
    rows.push(empty);
  }
  list.replaceChildren(...rows);
  return true;
}

/** How far a scroll key moves the panel: a line, a page, or to an end. */
export function scrollStep(key, panel) {
  const line = parseFloat(getComputedStyle(panel).lineHeight) || 16;
  const page = Math.max(line, panel.clientHeight - line * 2);
  return { ArrowUp: -line, ArrowDown: line, PageUp: -page, PageDown: page,
    Home: -panel.scrollHeight, End: panel.scrollHeight }[key];
}
