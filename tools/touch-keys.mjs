// Touch (#529), Enhanced: on a phone or tablet (a coarse pointer) a key strip in the game's frame under
// the game offers the keys a tap cannot: Escape, the arrows, Enter, and Type, which opens the device's
// keyboard for a name or a typed answer. Each button presses the key the page already takes, as the
// gamepad does; taps on the game itself are clicks (tools/mouse-play.mjs) and a long press is Escape.
// Ideas: tomtombombadil's APK Gold Box Game Engine (Android touch interface), huntergdavis's
// poolrad-macmaps (a tap Enter shortcut) and PortMaster Gold Box Game Engine (handhelds).

/** The strip's buttons: label, the key's name and its code, as a keyboard sends them. */
export const touchKeys = [
  ["Esc", "Escape", "Escape"], ["←", "ArrowLeft", "ArrowLeft"], ["↑", "ArrowUp", "ArrowUp"],
  ["↓", "ArrowDown", "ArrowDown"], ["→", "ArrowRight", "ArrowRight"], ["Enter", "Enter", "Enter"],
];

/** The key events to send for what the device keyboard typed into the strip's field. */
export function typedKeys(text) {
  return [...text].filter((character) => /^[\x20-\x7e]$/.test(character)).map((character) =>
    ({ key: character, code: /^[a-z]$/i.test(character) ? `Key${character.toUpperCase()}` : /^\d$/.test(character) ? `Digit${character}` : character === " " ? "Space" : "" }));
}

export function startTouchKeys({ strip, field, enabled, press }) {
  const coarse = matchMedia("(pointer: coarse)");
  const show = () => { strip.hidden = !(coarse.matches && enabled()); };
  coarse.addEventListener?.("change", show);
  for (const [label, key, code] of touchKeys) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.dataset.key = key;
    button.setAttribute("aria-label", key === "Escape" ? "Escape" : key === "Enter" ? "Enter" : key.replace("Arrow", "Arrow "));
    // Keep the game focused (and the device keyboard closed) while a key is tapped.
    button.addEventListener("pointerdown", (event) => event.preventDefault());
    button.addEventListener("click", () => press({ key, code }));
    strip.append(button);
  }
  const type = document.createElement("button");
  type.type = "button";
  type.textContent = "Type";
  type.setAttribute("aria-label", "Type with the device keyboard");
  type.addEventListener("click", () => { field.value = ""; field.focus(); });
  strip.append(type);
  // A phone keyboard (Gboard, SwiftKey) composes a word before it commits it, and its Backspace on an empty
  // field comes as an input event, not a key. So composed text is sent once, when it is committed, and an
  // empty field's delete is Backspace; the field is emptied after each send.
  let composing = false;
  const send = () => { for (const event of typedKeys(field.value)) press(event); field.value = ""; };
  field.addEventListener("compositionstart", () => { composing = true; });
  field.addEventListener("compositionend", () => { composing = false; send(); });
  field.addEventListener("beforeinput", (event) => {
    if (composing || event.isComposing) return;
    if (event.inputType === "deleteContentBackward") { event.preventDefault(); press({ key: "Backspace", code: "Backspace" }); }
    else if (event.inputType === "insertLineBreak" || event.inputType === "insertParagraph") { event.preventDefault(); press({ key: "Enter", code: "Enter" }); field.blur(); }
  });
  field.addEventListener("input", (event) => { if (!composing && !event.isComposing) send(); });
  field.addEventListener("keydown", (event) => {
    // Enter and Backspace come as keys, not as text, from a keyboard that sends them (keyCode 229 is an IME's).
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter" || event.key === "Backspace") { event.preventDefault(); press({ key: event.key, code: event.key }); }
    if (event.key === "Enter") field.blur();
  });
  show();
  return show;
}
