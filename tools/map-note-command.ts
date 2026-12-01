/**
 * `:map-note X Y LABEL NOTE`: the page asks the runner to write the player's label and note on an
 * explored square of the party's current map (#396). Both texts are URI-encoded so a note's
 * line breaks travel on the runner's one-line input; either may be empty, which removes it.
 */
export const mapNoteCommandLimit = 1400;
// The runner's input line loses trailing spaces, so an empty note (and an empty label after it) may be absent.
const shape = /^:map-note (\d{1,2}) (\d{1,2})(?: ([A-Za-z0-9%._~!*'()-]{0,160}))?(?: ([A-Za-z0-9%._~!*'()-]{0,1220}))?$/;

export interface MapNote { x: number; y: number; label: string; note: string }

export function parseMapNoteCommand(command: string): MapNote | undefined {
  if (command.length > mapNoteCommandLimit) return;
  const match = shape.exec(command);
  if (!match) return;
  const x = Number(match[1]), y = Number(match[2]);
  if (x > 15 || y > 15) return;
  try {
    return { x, y, label: decodeURIComponent(match[3] ?? ""), note: decodeURIComponent(match[4] ?? "") };
  } catch {
    return undefined;
  }
}

export function mapNoteCommand({ x, y, label, note }: MapNote): string {
  return `:map-note ${x} ${y} ${encodeURIComponent(label)} ${encodeURIComponent(note)}`;
}
