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

/** One row's words: letter, party, place, time; or Empty. */
export function slotText(slot, placeName) {
  if (!slot.party.length && !slot.savedAt) return { letter: slot.letter, text: "Empty", empty: true };
  const parts = [partyText(slot.party), slot.place ? placeName(slot.place.area) : "", savedWhen(slot.savedAt)].filter(Boolean);
  return { letter: slot.letter, text: parts.join("  ·  ") || "Saved game", empty: false };
}

/** Draw the list into `list` (an <ol>); `choose(letter)` presses the slot's key. */
export function renderCatalog(list, catalog, { loading, placeName, choose }) {
  const key = JSON.stringify([catalog, loading]);
  if (list.dataset.key === key) return;
  list.dataset.key = key;
  // Load lists only the slots the game offers; Save lists every slot, Empty ones included.
  const shown = loading ? catalog.filter((slot) => !slotText(slot, placeName).empty) : catalog;
  list.replaceChildren(...shown.map((slot) => {
    const { letter, text, empty } = slotText(slot, placeName);
    const item = document.createElement("li");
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
    return item;
  }));
}
