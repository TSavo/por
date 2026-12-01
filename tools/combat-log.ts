/**
 * The combat log (#512): the reports the game prints in a fight, in order, each with its round.
 *
 * Only what the screen showed goes in: the text the game wrote in the battlefield's report panel
 * (the right-hand panel below the actor's stats), taken where the host already takes each report
 * for the page. Rounds are counted where the game's own combat loop (GAME.OVR slice 8) starts one:
 * the call at 1.3 slice 8 00b3 (first release 00aa), before it walks the combatants for the round.
 * It reads the screen and counts calls; it changes nothing the game keeps.
 */
export type CombatLogEntry = [round: number, text: string];

export class CombatLog {
  private entries: CombatLogEntry[] = [];
  private round = 0;
  /** Changes with every entry, and with every new fight. */
  revision = 0;
  /** A fight begins: the history is the new fight's own. */
  begin(): void {
    this.entries = [];
    this.round = 0;
    this.shown = "";
    this.words = "";
    this.revision++;
  }
  /** The game's combat loop starts a round. */
  nextRound(): void {
    this.round++;
  }
  private shown = "";
  private words = "";
  private writes = 0;
  /**
   * A report the game showed. `shown` tells one showing from another: the panel's cells with the
   * actor's stats above them, so the same report still on screen is not taken twice, and the same
   * words for another combatant (a second kobold that misses) are.
   */
  add(text: string, shown: string, atPrompt = false, writes = 0): void {
    // At a prompt the stats above are the next actor's, and the report below can be the last one
    // still on screen: only words not yet taken count there.
    const words = shown.split(",").filter((cell) => Number(cell.split(":")[0]) >= 423).join(",");
    // The game writing the panel again (the next blow's report, though in the same words) is a new
    // showing; the same cells, unwritten since, are the same one.
    if (shown === this.shown && writes === this.writes || words === this.words && (atPrompt || writes === this.writes)) return;
    this.shown = shown;
    this.writes = writes;
    this.words = words;
    const line = text.replace(/\s+/g, " ").trim();
    // The game's clock (a time alone) is not a report.
    if (!line || /^\d\d:\d\d$/.test(line)) return;
    const round = Math.max(this.round, 1);
    const last = this.entries.at(-1);
    // The game adds to a report on screen ("... Hitting for 3 points of damage", then "KOBOLD goes
    // down"): the longer report takes the place of the one it continues.
    if (last && last[0] === round && line.startsWith(`${last[1]} `)) last[1] = line;
    else this.entries.push([round, line]);
    this.revision++;
  }
  view(): CombatLogEntry[] {
    return this.entries.map(([round, text]) => [round, text]);
  }
}

/**
 * The report panel's text as the player reads it: each text row of the panel (columns 23 to 39,
 * rows 10 to 21, the cells the host takes as the report), left to right, rows joined by a space.
 */
export function reportText(glyphs: readonly [cell: number, character: number, color: number][]): string {
  const report = panelRows(glyphs, 423, 860) as string;
  if (report) return report;
  // A combatant that ends its turn on guard: the game prints Guarding under its name and stats.
  const stats = panelRows(glyphs, 0, 423, true) as string[];
  return stats.includes("Guarding") ? `${stats[0]} Guarding` : "";
}

function panelRows(glyphs: readonly [number, number, number][], from: number, to: number, list = false): string | string[] {
  const rows = new Map<number, [number, number][]>();
  for (const [cell, character] of glyphs) {
    if (cell < from || cell >= to || cell % 40 < 23) continue;
    const row = Math.floor(cell / 40);
    rows.set(row, [...rows.get(row) ?? [], [cell % 40, character]]);
  }
  const lines = [...rows].sort(([a], [b]) => a - b).map(([, cells]) => {
    let line = "", column = -1;
    for (const [at, character] of cells.sort(([a], [b]) => a - b)) {
      if (column >= 0 && at > column + 1) line += " ";
      line += character > 32 ? String.fromCharCode(character) : " ";
      column = at;
    }
    return line.trim();
  }).filter(Boolean);
  return list ? lines : lines.join(" ");
}

/** What tells one showing of the report panel from another: its cells and the actor's stats above. */
export function reportShown(glyphs: readonly [cell: number, character: number, color: number][]): string {
  return glyphs.filter(([cell, character]) => cell < 860 && cell % 40 >= 23 && character > 32)
    .sort(([a], [b]) => a - b).map(([cell, character]) => `${cell}:${character}`).join(",");
}
