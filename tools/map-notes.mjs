// The Local map's note editor (#396): select an explored square with the mouse or the keyboard and
// write a short label and a longer note on it. The runner keeps the notes in the discovered map
// (tools/automap.ts) and saves them with the slot; this page only asks it with `:map-note`.
// Squares the party has not explored can be neither selected for writing nor described.

export const labelLimit = 40;
export const noteLimit = 400;
export const noteLineLimit = 8;

/** As tools/automap.ts cleanLabel: printable ASCII on one line. */
export function cleanLabel(label) {
  return String(label).replace(/[^\x20-\x7e]/g, " ").replace(/\s+/g, " ").trim().slice(0, labelLimit);
}

/** As tools/automap.ts cleanNote: printable ASCII, line breaks kept, bounded in length and lines. */
export function cleanNote(note) {
  const lines = String(note).replace(/\r\n?/g, "\n").split("\n")
    .map((line) => line.replace(/[^\x20-\x7e]/g, " ").replace(/\s+/g, " ").trim());
  while (lines.length && !lines[0]) lines.shift();
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  return lines.slice(0, noteLineLimit).join("\n").slice(0, noteLimit).trim();
}

/** As tools/map-note-command.ts mapNoteCommand. */
export function mapNoteCommand({ x, y, label, note }) {
  return `:map-note ${x} ${y} ${encodeURIComponent(label)} ${encodeURIComponent(note)}`;
}

/** The map square under a pointer on the Local map, or undefined outside the 16-by-16 map. */
export function squareAt(svg, clientX, clientY) {
  const matrix = svg.getScreenCTM?.();
  if (!matrix) return;
  const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
  const x = Math.floor(point.x), y = Math.floor(point.y);
  return x >= 0 && x <= 15 && y >= 0 && y <= 15 ? { x, y } : undefined;
}

/** The next square in a direction, kept on the map. */
export function stepSquare({ x, y }, key) {
  const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key] ?? [0, 0];
  return { x: Math.min(15, Math.max(0, x + dx)), y: Math.min(15, Math.max(0, y + dy)) };
}

const escape = (text) => String(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** The selection outline, drawn apart from the party arrow. */
export function selectionMarkup(square, explored) {
  if (!square) return "";
  return `<rect class="map-selection${explored ? "" : " unexplored"}" x="${square.x + .06}" y="${square.y + .06}" width=".88" height=".88"/>`;
}

/** A small folded-page glyph and a tooltip for a square that carries a note. */
export function noteMarkup(cell) {
  if (!cell.note) return "";
  const { x, y } = cell;
  const title = escape(cell.label ? `${cell.label}\n${cell.note}` : cell.note);
  return `<g class="map-note"><title>${title}</title>` +
    `<path class="map-note-glyph" d="M${x + .62} ${y + .08}h.3v.3l-.1.1h-.2Z"/></g>`;
}

/**
 * The editor, in the map's own pane. `elements` are the form and its fields; `send` posts a command to the runner
 * and answers whether the runner took it; `explored(square)` gives the explored cell or undefined.
 */
export function createMapNoteEditor({ form, heading, label, note, remove, cancel, status, send, explored, closed, commands }) {
  let square;
  label.maxLength = labelLimit;
  note.maxLength = noteLimit;
  // Like the game's own prompts, the editor's command line takes the place of the map's while it is open.
  const close = () => {
    form.hidden = true;
    if (commands) commands.hidden = false;
    square = undefined;
    closed?.();
  };
  const write = async (labelText, noteText) => {
    if (!square || !explored(square)) { status.textContent = "Only an explored square takes a note."; return; }
    // A slow write must not close or annotate a panel since opened on another square.
    const editing = square;
    const command = mapNoteCommand({ ...square, label: cleanLabel(labelText), note: cleanNote(noteText) });
    status.textContent = "Writing…";
    const sent = await send(command);
    if (square !== editing) return;
    if (sent) close();
    else status.textContent = "The game is busy. Try again in a moment.";
  };
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void write(label.value, note.value);
  });
  remove.addEventListener("click", () => void write("", ""));
  cancel.addEventListener("click", close);
  form.addEventListener("keydown", (event) => {
    if (event.key === "F10") { close(); return; }
    // Typing stays in the panel: M, J and the movement keys must not reach the map or the game.
    event.stopPropagation();
    if (event.key === "Escape") { event.preventDefault(); close(); }
    // Enter on the label line writes the note, as Enter answers the game's own input lines.
    if (event.key === "Enter" && event.target === label) { event.preventDefault(); form.requestSubmit(); }
  });
  return {
    get square() { return square; },
    get open() { return !form.hidden; },
    /** Open the panel on an explored square; answers false for an unexplored one. */
    edit(target) {
      const cell = explored(target);
      if (!cell) return false;
      square = { x: target.x, y: target.y };
      heading.textContent = `Square ${target.x}, ${target.y}`;
      label.value = cell.label ?? "";
      note.value = cell.note ?? "";
      remove.disabled = !cell.label && !cell.note;
      status.textContent = "";
      form.hidden = false;
      if (commands) commands.hidden = true;
      label.focus({ preventScroll: true });
      return true;
    },
    close,
  };
}
