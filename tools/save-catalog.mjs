// The save catalog (#402): beside the game's own "Save Which Game" and "Load Which Game" prompts,
// Enhanced lists slots A-J with the party, the place it saved in and when it saved. The game still
// takes the letter: a row only presses that key for the player. Nothing here reads or writes a save.

/** "1 Dec 2026, 09:14" in the player's own time zone; slots from before dates were kept have none. */
export function savedWhen(savedAt) {
  if (!savedAt) return "";
  return new Date(savedAt).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function partyText(party) {
  if (!party.length) return "";
  return party.length <= 2 ? party.join(", ") : `${party.slice(0, 2).join(", ")} +${party.length - 2}`;
}

/** One row's words: letter, the player's own description, party, place, time; or Empty, or Unreadable. */
export function slotText(slot, placeName) {
  // A slot file that could not be read (#402): nothing loads from it, and a save over it keeps its text.
  if (slot.unreadable) return { letter: slot.letter, text: `Unreadable: ${slot.unreadable}`, empty: true, unreadable: true };
  if (!slot.party.length && !slot.savedAt) return { letter: slot.letter, text: "Empty", empty: true };
  const parts = [slot.description ? `"${slot.description}"` : "", partyText(slot.party),
    slot.place ? placeName(slot.place.area) : "", savedWhen(slot.savedAt)].filter(Boolean);
  return { letter: slot.letter, text: parts.join("  ·  ") || "Saved game", empty: false };
}

/**
 * Draw the list into `list` (an <ol>); `choose(letter)` presses the slot's key. At Load, a slot that
 * was saved over shows the save it replaced on a second line with Restore, `restore(letter)`. Each
 * saved slot has Name, which edits its description in place: `describe(letter, text)`.
 */
export function renderCatalog(list, catalog, { loading, placeName, choose, restore, describe, copies }) {
  const key = JSON.stringify([catalog, loading]);
  if (list.dataset.key === key) return;
  list.dataset.key = key;
  // Load lists the slots the game offers, and an unreadable one (not chosen); Save lists every slot.
  const shown = loading ? catalog.filter((slot) => { const row = slotText(slot, placeName); return !row.empty || row.unreadable; }) : catalog;
  list.replaceChildren(...shown.map((slot) => {
    const { letter, text, empty, unreadable } = slotText(slot, placeName);
    const item = document.createElement("li");
    if (unreadable) item.className = "slot-unreadable";
    const button = document.createElement("button");
    button.type = "button";
    button.disabled = loading && empty;
    button.dataset.slot = letter;
    const mark = document.createElement("span");
    mark.className = "slot-letter";
    mark.textContent = letter;
    button.append(mark, ` ${text}`);
    button.addEventListener("click", () => choose(letter));
    item.append(button);
    if (!empty && describe) {
      const name = document.createElement("button");
      name.type = "button";
      name.className = "slot-name";
      name.dataset.describe = letter;
      name.textContent = "Name";
      name.setAttribute("aria-label", `Name slot ${letter}`);
      name.addEventListener("click", () => editDescription(item, slot, describe));
      item.append(name);
    }
    // Copy (#402): keep a copy of this save beside the slot, up to five.
    if (!empty && copies && (slot.copies?.length ?? 0) < 5) item.append(command("Copy", `Keep a copy of slot ${letter}'s save`, { copy: letter }, () => copies.copy(letter)));
    if (loading && slot.backup) {
      const earlier = slotText({ letter, ...slot.backup }, placeName);
      const line = document.createElement("p");
      line.className = "slot-backup";
      const restoreButton = document.createElement("button");
      restoreButton.type = "button";
      restoreButton.dataset.restore = letter;
      restoreButton.textContent = "Restore";
      restoreButton.setAttribute("aria-label", `Restore slot ${letter}'s earlier save: ${earlier.text}`);
      restoreButton.addEventListener("click", () => restore(letter));
      line.append(`Earlier: ${earlier.text} `, restoreButton);
      item.append(line);
    }
    // The copies kept of this slot's saves: Restore (at Load) swaps one with the save in the slot.
    // Autosaves (#402) are copies the game made on entering a new area.
    for (const [index, kept] of (slot.copies ?? []).entries()) {
      const copy = slotText({ letter, ...kept }, placeName);
      const line = document.createElement("p");
      line.className = kept.auto ? "slot-backup slot-copy slot-autosave" : "slot-backup slot-copy";
      line.append(`${kept.fight ? "Autosave before a fight" : kept.auto ? "Autosave" : "Copy kept"} ${savedWhen(kept.keptAt)}: ${copy.text} `);
      if (loading) line.append(command("Restore", `Put this copy back in slot ${letter}`, { restoreCopy: `${letter} ${index}` }, () => copies.restore(letter, index)), " ");
      line.append(command("Forget", `Let go of this copy of slot ${letter}`, { forgetCopy: `${letter} ${index}` }, () => copies.forget(letter, index)));
      item.append(line);
    }
    return item;
  }));
}

function command(text, label, data, act) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "slot-name";
  button.textContent = text;
  button.setAttribute("aria-label", label);
  Object.assign(button.dataset, data);
  button.addEventListener("click", act);
  return button;
}

/** The row's description as a line of game text to type on; Enter keeps it, Escape leaves it as it was. */
function editDescription(item, slot, describe) {
  const form = document.createElement("form");
  form.className = "slot-describe";
  const label = document.createElement("label");
  label.textContent = `Name ${slot.letter}:`;
  const input = document.createElement("input");
  input.type = "text";
  input.maxLength = 40;
  input.value = slot.description ?? "";
  input.autocomplete = "off";
  input.spellcheck = false;
  label.append(" ", input);
  const keep = document.createElement("button");
  keep.type = "submit";
  keep.textContent = "Keep";
  const exit = document.createElement("button");
  exit.type = "button";
  exit.textContent = "Exit";
  form.append(label, " ", keep, " ", exit);
  const close = () => { form.remove(); item.querySelector(".slot-name")?.focus({ preventScroll: true }); };
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    describe(slot.letter, input.value.replace(/[^\x20-\x7e]/g, "").trim().slice(0, 40));
    close();
  });
  exit.addEventListener("click", close);
  // Typing here is the player's words, not keys for the game's prompt.
  form.addEventListener("keydown", (event) => {
    if (event.key === "F10") return;
    event.stopPropagation();
    if (event.key === "Escape") { event.preventDefault(); close(); }
  });
  item.querySelector(".slot-describe")?.remove();
  item.append(form);
  input.focus({ preventScroll: true });
}
