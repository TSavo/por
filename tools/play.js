// The game's own requests: the Node server answers them, or in the browser build the page beside the
// engine's worker (tools/web/play-page.ts, #228).
const gameFetch = window.porGameHost?.fetch ?? ((...request) => fetch(...request));
// The update notice's keys come first (#532); set where the notice is made.
let updateNoticeKeys;
window.addEventListener("keydown", (event) => updateNoticeKeys?.(event), true);
// Members ready to train (#522): tools/ready-mark.mjs picks their names' cells on the party list.
let readyMark;
void import("/ready-mark.mjs").then((module) => { readyMark = module; });
// Races at creation (#524): tools/creation-panel.mjs words the frame's creationInfo.
let creationPanel;
void import("/creation-panel.mjs").then((module) => { creationPanel = module; });
const screen = document.querySelector("#screen");
const bootWheel = document.querySelector("#boot-wheel");
let wheelStartup = false;
const tileArt = document.querySelector("#tile-art");
const gameText = document.querySelector("#game-text");
const choiceMenu = document.querySelector("#menu-choices");
const journal = document.querySelector("#journal");
const closeJournal = document.querySelector("#close-journal");
const autoTrack = document.querySelector("#auto-track");
const objective = document.querySelector("#objective");
const leads = document.querySelector("#leads");
const status = document.querySelector("#status");
const automap = document.querySelector("#automap");
const automapSvg = document.querySelector("#automap-svg");
const automapTitle = document.querySelector("#automap-title");
const mapToggle = document.querySelector("#map-toggle");
const closeMap = document.querySelector("#close-map");
const markMap = document.querySelector("#mark-map");
// The Local map's note editor (#396), tools/map-notes.mjs: a selected explored square takes a label and a note.
let mapNoteView;
let mapNotes;
let mapSelection;
void import("/map-notes.mjs").then((module) => {
  mapNoteView = module;
  const field = (id) => document.querySelector(`#map-note-${id}`);
  mapNotes = module.createMapNoteEditor({
    form: field("editor"), heading: field("heading"), label: field("label"), note: field("text"),
    remove: field("remove"), cancel: field("cancel"), status: field("status"), commands: document.querySelector("#map-commands"),
    send: (command) => sendToGameInTurn(command), explored: exploredMapSquare,
    closed: () => { if (!automap.hidden) automapSvg.focus({ preventScroll: true }); },
  });
});
// Journal and map links (#397), tools/journal-map-links.mjs: a lead's square on the map, a square's leads.
let mapLinks;
/** Another area's or floor's Local map shown for a journal lead: { area, mapId }, or undefined for the party's. */
let mapFocus;
/** The Region map's highlighted places, from a journal lead's Region command (#397). */
let regionFocus;
/** Titles of the leads the map's journal markers remember, as the runner sends them with the map. */
let linkedLeadNames = {};
/** Areas the council has reclaimed: their commission reported at the clerk (#401). */
let reclaimedAreas = new Set();
/** Leads to mark when the journal next opens from the map's Journal command. */
let pendingJournalLeads;
/** The leads marked in the open journal. */
let journalMarks;
void import("/journal-map-links.mjs").then((module) => { mapLinks = module; });
const mapJournal = document.querySelector("#map-journal");
// The map's Picture command (#396), tools/map-picture.mjs: the Local or Region map saved as a PNG.
const mapPictureButton = document.querySelector("#map-picture");
async function saveMapPicture() {
  if (mapPictureButton.hidden || mapPictureButton.disabled) return;
  mapPictureButton.disabled = true;
  try {
    const { mapPicture, pictureName, savePicture } = await import("/map-picture.mjs");
    const title = document.querySelector("#automap-title").textContent;
    savePicture(await mapPicture(automapSvg), pictureName(title));
  } finally {
    mapPictureButton.disabled = false;
  }
}
const mapLeadLine = document.querySelector("#map-leads");
const localMap = document.querySelector("#local-map");
const regionMap = document.querySelector("#region-map");
const atlasMap = document.querySelector("#atlas-map");
const atlasView = document.querySelector("#atlas-view");
const atlasSheet = document.querySelector("#atlas-sheet");
const atlasImageLink = document.querySelector("#atlas-image-link");
const atlasImage = document.querySelector("#atlas-image");
const atlasError = document.querySelector("#atlas-error");
const atlasReclaimed = document.querySelector("#atlas-reclaimed");
const travelMap = document.querySelector("#travel-map");
const travelArt = document.querySelector("#travel-art");
const closeTravelMap = document.querySelector("#close-travel-map");
const travelLandmarks = [...travelMap.querySelectorAll("[data-destination]")];
const phlanLandmark = travelMap.querySelector('[data-destination="phlan"]');
const phlanApproaches = document.querySelector("#phlan-approaches");
const approachButtons = [...phlanApproaches.querySelectorAll("[data-approach]")];
const travelPainting = travelMap.querySelector("svg");
const phlanMoreOptions = document.querySelector("#phlan-more-options");
const choosePhlan = document.querySelector("#choose-phlan");
const chooseApproach = document.querySelector("#choose-approach");
const phlanMore = document.querySelector("#phlan-more");
const closePhlanList = document.querySelector("#close-phlan-approaches");
let chosenApproach;
const presentation = document.querySelector("#presentation");
const journalToggle = document.querySelector("#journal-toggle");
const audioToggle = document.querySelector("#audio-toggle");
const partyMaterialColors = [
  [0, 0, 0], [0, 0, 170], [0, 170, 0], [0, 170, 170],
  [170, 0, 0], [170, 0, 170], [170, 85, 0], [170, 170, 170],
  [85, 85, 85], [85, 85, 255], [85, 255, 85], [85, 255, 255],
  [255, 85, 85], [255, 85, 255], [255, 255, 85], [255, 255, 255],
];
const partyPaletteImages = new Map();

function recolorPartySprite(image, id) {
  const palette = id.split(":palette:")[1];
  if (!palette) return;
  if (!partyPaletteImages.has(id)) {
    if (partyPaletteImages.size >= 256) partyPaletteImages.delete(partyPaletteImages.keys().next().value);
    partyPaletteImages.set(id, (async () => {
      const response = await fetch(`/art-materials/${id}`);
      if (response.status === 204) return;
      if (!response.ok) throw new Error("Could not load party material mask");
      const mask = await createImageBitmap(await response.blob());
      try {
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext("2d");
        context.drawImage(mask, 0, 0);
        const materials = context.getImageData(0, 0, canvas.width, canvas.height).data;
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0);
        const art = context.getImageData(0, 0, canvas.width, canvas.height);
        for (let pixel = 0; pixel < art.data.length; pixel += 4) {
          const material = materials[pixel];
          if (!materials[pixel + 3] || !material || material >= partyMaterialColors.length) continue;
          const target = Number.parseInt(palette[material], 16);
          if (target === material) continue;
          const rgb = partyMaterialColors[target];
          const peak = Math.max(...rgb);
          const value = Math.max(art.data[pixel], art.data[pixel + 1], art.data[pixel + 2]);
          const tint = peak ? rgb.map(color => color / peak) : [0.26, 0.26, 0.26];
          const exposure = peak ? peak / Math.max(...partyMaterialColors[material]) : 1;
          for (let channel = 0; channel < 3; channel++) {
            art.data[pixel + channel] = value * exposure * tint[channel];
          }
        }
        context.putImageData(art, 0, 0);
        return canvas.toDataURL();
      } finally {
        mask.close();
      }
    })().catch(error => {
      partyPaletteImages.delete(id);
      throw error;
    }));
  }
  return partyPaletteImages.get(id);
}
// The page's settings: the sound, and in a release the player's own original files (#74).
const settingsPanel = document.querySelector("#settings");
const originalFiles = {
  panel: document.querySelector("#original-files"), status: document.querySelector("#original-files-status"),
  path: document.querySelector("#original-files-path"), use: document.querySelector("#original-files-use"),
  restore: document.querySelector("#original-files-restore"),
  restart: document.querySelector("#original-files-restart"),
  proceed: document.querySelector("#original-files-continue"),
  cancel: document.querySelector("#original-files-cancel"),
  stop: document.querySelector("#original-files-stop"), message: document.querySelector("#original-files-message"),
};
const audioControls = {
  hardware: document.querySelector("#audio-hardware"), master: document.querySelector("#audio-master"),
  effects: document.querySelector("#audio-effects"),
  narration: document.querySelector("#audio-narration"), muted: document.querySelector("#audio-muted"),
};
// No Dialogue level: one narrator performs every character, so every spoken line is narration.
const defaultAudioPreferences = { hardware: "pc-speaker", master: 0.8, effects: 1,
  narration: 1, muted: false };
let audioPreferences = defaultAudioPreferences;
try { audioPreferences = { ...defaultAudioPreferences, ...JSON.parse(localStorage.getItem("por.audio.v1") ?? "{}") }; } catch {}
let currentEffect;
let enhancedScorePlaying = false;
let titleCueStarted = false;
let lastSoundId = null;
let blockedEffect;
let voiceManifest = { lines: [] };
const partyGuide = document.querySelector("#party-guide");
const partyGuideKey = "por.narration.party-setup.v1";
let partyGuidePlayed = false;
let partyGuideRequested = false;
try { partyGuidePlayed = localStorage.getItem(partyGuideKey) === "1"; } catch {}
let soundManifest = { events: [] };
let currentVoice;
let blockedVoice;
let narrationQueue = [];
let keyEndsVoice;
let pendingVoiceStop;
let visibilityPausedEffect;
let visibilityPausedVoice;
let lastTextId = null;
let initialNarrationId = null;
let paintedNarrationView;
let paintedNarrationCue;
let pendingNarrationKey;
let narrationKey;
const narratedViews = new WeakMap();
const narratedClassResponses = new WeakSet();
let narrationHeldClip;
const narratedScenes = new Set();
let state = { sequence: -1 };
let posting = false;
let quickPollAfter = 0;
let enhanced = false;
let streetUnavailable = false;
let streetLoading;
let streetViewport;
let streetModule;
let streetAtlas;
let overlandViewport;
let overlandLoading;
let travelArtReady = false;
let travelExpanded = false;
let travelMapDismissed = false;
let activeTravel;
const failedSurfaces = new Set();
// The game runner records the discovered map and keeps it in the save slot.
let discoveredMaps = {};
let automapRevision;
let automapLoading = false;
let legacyAutomapPending = false;
let geographyModel = { areas: [] };
let atlas = [];
let mapMode = "local";
async function syncAutomap() {
  if (automapLoading || state.automapRevision === undefined || state.automapRevision === automapRevision) return;
  automapLoading = true;
  try {
    const { revision, maps, leads, reclaimed } = await (await gameFetch("/automap.json")).json();
    discoveredMaps = maps;
    linkedLeadNames = leads ?? {};
    reclaimedAreas = new Set(reclaimed ?? []);
    automapRevision = revision;
    if (!automap.hidden) renderAutomap();
  } catch {
    // The next poll asks again.
  } finally {
    automapLoading = false;
  }
}

// Earlier versions kept the map in this browser. Hand a loaded slot's copy to the runner once.
function offerLegacyAutomap() {
  const slot = state.saveSlot;
  if (legacyAutomapPending || !slot || state.saveSlotAction !== "load" || !state.ready || posting ||
    state.stopped || state.journal) return;
  const moved = `por.automap.moved.${slot}`;
  let stored;
  try {
    if (localStorage.getItem(moved)) return;
    stored = localStorage.getItem(`por.automap.v2.${slot}`);
  } catch { return; }
  if (!stored) return;
  legacyAutomapPending = true;
  gameFetch("/automap", { method: "POST", body: stored }).then(response => {
    if (!response.ok) return;
    localStorage.setItem(moved, "1");
    state.ready = false;
  }).catch(() => {}).finally(() => { legacyAutomapPending = false; });
}
const areaNames = {
  0: "New Phlan", 3: "Valjevo Castle", 5: "Valjevo Castle",
  17: "Nomad Camp", 18: "Podal Plaza", 26: "West Overland", 27: "East Overland",
};
let animationFrame;
let animationTimer;
let advanceAnimation;
// The clips still to play. The next batch of an animation the game plays by itself joins the end.
let animationQueue = [];
let screenRender = 0;
let renderingSequence;
let displayedFrame;
const failedSceneArt = new WeakSet();
const failedEnhancedFrames = new WeakSet();

function syncAudioControls() {
  for (const key of ["hardware", "master", "effects", "narration"])
    audioControls[key].value = String(audioPreferences[key]);
  // Each volume reads like the game, "Master: 8", over a ten-segment meter.
  for (const key of ["master", "effects", "narration"]) {
    const level = Math.round(audioPreferences[key] * 10);
    audioControls[key].style.setProperty("--level", `${level * 10}%`);
    const output = audioControls[key].parentElement.querySelector("output");
    if (output) output.value = String(level);
  }
  audioControls.muted.checked = audioPreferences.muted;
  if (currentEffect) currentEffect.volume = audioPreferences.muted ? 0 : audioPreferences.master * audioPreferences.effects;
  if (currentVoice) currentVoice.volume = audioPreferences.muted ? 0 :
    audioPreferences.master * audioPreferences.narration;
}

function saveAudioPreferences() {
  localStorage.setItem("por.audio.v1", JSON.stringify(audioPreferences));
  syncAudioControls();
}

function stopEffect() {
  if (!currentEffect) return;
  currentEffect.pause();
  currentEffect.removeAttribute("src");
  currentEffect = undefined;
  enhancedScorePlaying = false;
  blockedEffect = undefined;
  visibilityPausedEffect = undefined;
}

function playSound(sound) {
  if (sound.index === 0 || sound.index === 0xff) { stopEffect(); return; }
  if (sound.index < 1 || sound.index > 20) return;
  const entry = soundManifest.events.find((candidate) => candidate.index === sound.index);
  const replacement = enhanced && entry?.enhancedFile;
  // Silent is the Classic hardware choice: it silences the original's sounds, not Enhanced ones.
  if (!replacement && audioPreferences.hardware === "silent") return;
  if (sound.enhancedOnly && !replacement) return;
  // The server marks events whose Classic file does not belong to the running build.
  if (!replacement && entry?.classic === false) return;
  if (sound.index === 13 && replacement && !sound.enhancedOnly) return;
  stopEffect();
  const source = replacement ? `/enhanced-audio/${replacement}`
    : `/audio/${audioPreferences.hardware}-${String(sound.index).padStart(2, "0")}.mp3`;
  const effect = new Audio(source);
  effect.volume = audioPreferences.muted ? 0 : audioPreferences.master * audioPreferences.effects;
  effect.loop = !replacement && (entry?.loop ?? [13, 14, 15].includes(sound.index));
  enhancedScorePlaying = Boolean(replacement && entry.kind === "score");
  currentEffect = effect;
  effect.play().then(() => { blockedEffect = undefined; }).catch(() => { if (currentEffect === effect) blockedEffect = sound; });
}

// The game's name fades in over the title art, then SPECIAL EDITION under it (the owner, 2026-11-22).
// Each is its own picture with a transparent background (scene:title-name, scene:title-edition);
// without them the title art shows alone.
const titleLayers = [["#title-name", "/art/scene:title-name"], ["#title-edition", "/art/scene:title-edition"]].map(([selector, source]) => {
  const image = document.querySelector(selector);
  const layer = { image, source };
  image.addEventListener("load", () => { if (titleLayersShown) requestAnimationFrame(() => image.classList.add("shown")); });
  image.addEventListener("error", () => { image.hidden = true; layer.missing = true; });
  return layer;
});
let titleLayersShown = false;
// The runner passes the publisher screen before the page sees its first frame (it runs ahead to
// POR_LIVE_AT), so the page shows the publisher art itself, once, before the title: about three
// seconds at full brightness, then a fade to the harbour, and only then do the title's name and SPECIAL EDITION fade in.
// Presentation only: the game is already at its title and waits there. So a key pressed while the
// publisher screen is up must not reach the game, which would leave its title before the player saw
// it (#127): the key brings the title up instead (publisherSplashUp, leavePublisherSplash).
const publisherSplash = document.querySelector("#publisher-splash");
let publisherSplashDone = false;
let publisherSplashLeaving = false;
let publisherSplashTimer;
/** The publisher screen is up, or fading out over the title: from the title's first frame until it is gone. */
function publisherSplashUp() {
  return !publisherSplashDone && Boolean(publisherSplash.getAttribute("src"));
}
function leavePublisherSplash() {
  if (publisherSplashDone || publisherSplashLeaving) return;
  publisherSplashLeaving = true;
  clearTimeout(publisherSplashTimer);
  publisherSplash.classList.remove("shown");
  publisherSplash.classList.add("leaving");
  publisherSplashTimer = setTimeout(() => { publisherSplash.hidden = true; publisherSplashDone = true; showTitleName(); }, 1200);
}
/**
 * The splash is Enhanced's: switching to Classic ends it at once, wherever it is in its fade (#153),
 * so nothing of it shows over the game's own title. Switching back finds it done and shows the title.
 */
function endPublisherSplash() {
  if (publisherSplashDone || !publisherSplash.getAttribute("src")) return;
  publisherSplashLeaving = true;
  publisherSplashDone = true;
  clearTimeout(publisherSplashTimer);
  publisherSplash.classList.remove("shown");
  publisherSplash.hidden = true;
}
function showPublisherSplash() {
  if (publisherSplashDone) return false;
  if (state.scene === "scene:publisher" || !enhanced || state.scene !== "scene:title") {
    if (state.scene === "scene:publisher") publisherSplashDone = true;
    return false;
  }
  if (!publisherSplash.getAttribute("src")) {
    publisherSplash.hidden = false;
    publisherSplash.addEventListener("load", () => {
      if (publisherSplashLeaving || publisherSplashDone) return;
      requestAnimationFrame(() => { if (!publisherSplashLeaving) publisherSplash.classList.add("shown"); });
      publisherSplashTimer = setTimeout(leavePublisherSplash, 4500);
    }, { once: true });
    publisherSplash.addEventListener("error", () => { publisherSplash.hidden = true; publisherSplashDone = true; showTitleName(); }, { once: true });
    publisherSplash.src = "/art/scene:publisher";
  }
  return true;
}
function showTitleName() {
  if (showPublisherSplash()) return;
  const showing = enhanced && state.scene === "scene:title";
  if (showing === titleLayersShown) return;
  titleLayersShown = showing;
  for (const { image, source, missing } of titleLayers) {
    image.classList.remove("shown");
    image.hidden = !showing || Boolean(missing);
    if (!showing || missing) continue;
    if (image.getAttribute("src")) {
      if (image.complete && image.naturalWidth) requestAnimationFrame(() => image.classList.add("shown"));
    } else image.src = source;
  }
}

const buildVersionLabel = document.querySelector("#build-version");
function showBuildVersion() {
  // Presentation only: the same label in Classic and Enhanced, only while the title is up.
  const label = state.buildVersion;
  const showing = Boolean(label) && state.scene === "scene:title";
  buildVersionLabel.hidden = !showing;
  if (showing && buildVersionLabel.textContent !== label) buildVersionLabel.textContent = label;
}

function playTitleCue() {
  showTitleName();
  showBuildVersion();
  if (!enhanced || (state.scene !== "scene:title" && state.scene !== "scene:publisher")) {
    titleCueStarted = false;
    return;
  }
  if (titleCueStarted || !soundManifest.events.some(entry => entry.index === 13 && entry.enhancedFile)) return;
  titleCueStarted = true;
  playSound({ index: 13, enhancedOnly: true });
}

function playPendingSounds() {
  for (const sound of state.sounds ?? []) {
    if (sound.id <= lastSoundId) continue;
    lastSoundId = sound.id;
    playSound(sound);
  }
}

function resumeBlockedAudio() {
  if (blockedEffect) {
    const sound = blockedEffect;
    blockedEffect = undefined;
    playSound(sound);
  }
  if (blockedVoice && enhanced && (!blockedVoice.cue || sameNarrationCue(blockedVoice.cue))) {
    const line = blockedVoice;
    blockedVoice = undefined;
    beginVoice(line);
  }
}

syncAudioControls();
fetch("/voice-manifest.json").then((response) => response.json()).then((manifest) => { voiceManifest = manifest; void showScreen(); }).catch(() => {});
fetch("/sound-manifest.json").then((response) => response.json()).then((manifest) => {
  soundManifest = manifest;
  playTitleCue();
}).catch(() => {});
fetch("/geography-model.json").then((response) => response.json()).then((model) => {
  geographyModel = model;
  if (!automap.hidden && mapMode === "region") renderAutomap();
}).catch(() => {});
fetch("/atlas.json").then((response) => response.ok ? response.json() : []).then((sheets) => {
  atlas = sheets;
  if (!automap.hidden) renderAutomap();
}).catch(() => {});
atlasImage.addEventListener("error", () => {
  atlasImageLink.hidden = true;
  atlasError.hidden = false;
});
let combatCodeKeys = "";
function toggleSettings() {
  combatCodeKeys = "";
  settingsPanel.hidden = !settingsPanel.hidden;
  audioToggle.setAttribute("aria-expanded", String(!settingsPanel.hidden));
  if (settingsPanel.hidden) (journal.hidden ? screen : closeJournal).focus({ preventScroll: true });
  else audioControls.hardware.focus({ preventScroll: true });
  resumeBlockedAudio();
}
audioToggle.addEventListener("click", toggleSettings);
document.querySelector("#settings-exit").addEventListener("click", toggleSettings);
if (window.porGameHost) {
  const panel = document.querySelector("#save-import");
  const button = document.querySelector("#save-import-button");
  const input = document.querySelector("#save-import-folder");
  const status = document.querySelector("#save-import-status");
  panel.hidden = false;
  button.addEventListener("click", () => input.click());
  input.addEventListener("change", async () => {
    const files = [...input.files].filter(file =>
      file.webkitRelativePath.split("/").length === 2 && /^(?:[A-J]|roster)\.json$/i.test(file.name));
    input.value = "";
    button.disabled = true;
    try {
      const records = await Promise.all(files.map(async file => {
        const name = file.name.slice(0, -5);
        return [name.length === 1 ? name.toUpperCase() : "roster", await file.text()];
      }));
      const response = await gameFetch("/save-import", { method: "POST", body: JSON.stringify(records) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.problem);
      const names = records => records.map(id => id.slice(5)).sort().join(", ");
      status.textContent = [
        result.imported.length ? `Imported ${names(result.imported)}. Restart the game to use these saves.` : "",
        result.kept.length ? `Existing records kept: ${names(result.kept)}.` : "",
      ].filter(Boolean).join(" ");
    } catch (error) {
      status.textContent = `Could not import saves. ${error.message}`;
    } finally {
      button.disabled = false;
    }
  });
}
function toggleJournal() {
  void send("j");
  if (journal.hidden) screen.focus({ preventScroll: true });
}
journalToggle.addEventListener("click", toggleJournal);
function originalFilesNeedConfirmation() {
  return !state.stopped && state.scene !== "scene:publisher" && state.scene !== "scene:title";
}
function gameTextCells(view) {
  const cells = Array(1000).fill(" ");
  for (const [cell, character] of view.text ?? []) cells[cell] = String.fromCharCode(character);
  return cells;
}

function gameMenuText(view = state) {
  return gameTextCells(view).join("").replace(/ +/g, " ");
}

const maxCharacterButton = document.querySelector("#max-character");
const maxCharacterStatus = document.querySelector("#max-character-status");
let characterMaximization;

function modifyingCharacter(view = state) {
  return enhanced && !view.stopped && !view.journal && gameMenuText(view).trimEnd().endsWith("Modify character: Keep Exit");
}

function renderMaxCharacter(view) {
  maxCharacterButton.hidden = !modifyingCharacter(view);
  if (maxCharacterButton.hidden) {
    maxCharacterStatus.textContent = "";
    return;
  }
  // Leave one text cell after Exit, and use the native menu and shortcut colors.
  const last = view.text.reduce((end, glyph) => glyph[0] >= 960 && glyph[1] > 32 && glyph[0] > end[0] ? glyph : end, [959]);
  maxCharacterButton.style.left = `${(last[0] - 960 + 2) * 2.5}%`;
  maxCharacterButton.style.color = `rgb(${state.textColors[last[2]].join(",")})`;
  maxCharacterButton.style.setProperty("--shortcut-color", `rgb(${state.textColors[15].join(",")})`);
}

function modifyFields() {
  const cells = gameTextCells(state);
  const fields = [];
  for (let start = 0; start < 960; start += 40) {
    const row = cells.slice(start, start + 40).join("");
    const match = /^\s*(?:STR|INT|WIS|DEX|CON|CHA|HP)\s+(-?\d+(?:\(\d+\))?)/.exec(row);
    if (!match) continue;
    const valueCell = start + match[0].length - match[1].length;
    fields.push({
      value: match[1],
      selected: state.text.find(([cell]) => cell === valueCell)?.[2] === 13,
    });
  }
  return fields;
}

async function maximizeCharacter() {
  if (characterMaximization || !modifyingCharacter()) return;
  const attempt = new AbortController();
  characterMaximization = attempt;
  maxCharacterButton.disabled = true;
  maxCharacterStatus.textContent = "Maximizing attributes and HP… Esc to stop.";
  screen.focus({ preventScroll: true });
  let completed = false;
  try {
    const allowed = () => !attempt.signal.aborted && modifyingCharacter();
    const step = async (key) => await sendToGameInTurn(key, allowed) && allowed() ? modifyFields() : [];
    if (!await waitForGameTurn(allowed, performance.now() + 15_000)) return;
    let fields = modifyFields();
    // The native editor applies the caps, including exceptional Strength and class-specific HP.
    for (let index = 0; index < 7; index++) {
      let selected = fields.findIndex(field => field.selected);
      while (fields.length === 7 && selected >= 0 && selected !== index) {
        const direction = selected < index ? 1 : -1;
        fields = await step(direction === 1 ? "down" : "up");
        selected += direction;
        if (!fields[selected]?.selected) return;
      }
      if (fields.length !== 7 || selected !== index) return;
      let unchanged = 0;
      for (let presses = 0; presses < 140 && unchanged < 2; presses++) {
        const before = fields[index].value;
        fields = await step("right");
        if (!fields[index]?.selected) return;
        unchanged = fields[index].value === before ? unchanged + 1 : 0;
      }
      if (unchanged < 2) return;
    }
    completed = true;
  } finally {
    if (!modifyingCharacter()) maxCharacterStatus.textContent = "";
    else maxCharacterStatus.textContent = completed
      ? "Attributes and HP are at their maximum. Choose Keep to save."
      : "Maximizing stopped. Review the current values before choosing Keep.";
    characterMaximization = undefined;
    maxCharacterButton.disabled = false;
  }
}
maxCharacterButton.addEventListener("click", () => void maximizeCharacter());

const spellPreparationPanel = document.querySelector("#spell-preparation");
function collapseSpellPlan() {
  spellPreparationPanel.open = false;
  spellPreparationPanel.querySelector("summary").focus({ preventScroll: true });
}
function updateSpellPlanOverflow() {
  const content = document.querySelector("#spell-plan-content");
  document.querySelector("#spell-plan-more").hidden = !spellPreparationPanel.open ||
    content.scrollTop + content.clientHeight >= content.scrollHeight - 1;
}
document.querySelector("#spell-plan-close").addEventListener("click", collapseSpellPlan);
spellPreparationPanel.addEventListener("toggle", updateSpellPlanOverflow);
document.querySelector("#spell-plan-content").addEventListener("scroll", updateSpellPlanOverflow);
new ResizeObserver(updateSpellPlanOverflow).observe(document.querySelector("#spell-plan-content"));
spellPreparationPanel.addEventListener("keydown", event => {
  if (!spellPreparationPanel.open && event.key !== "Enter" && event.key !== " ") return;
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    collapseSpellPlan();
    return;
  }
  if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
  if (event.key !== "F10") event.stopPropagation();
});
spellPreparationPanel.addEventListener("keyup", event => {
  if (!spellPreparationPanel.open && event.key !== "Enter" && event.key !== " ") return;
  if (event.key !== "F10") event.stopPropagation();
});
let lastPreparation;
function renderSpellPreparation(view) {
  const preparation = enhanced && !state.journal && !view.journal ? view.spellPreparation : undefined;
  spellPreparationPanel.hidden = !preparation;
  if (preparation === lastPreparation) return;
  lastPreparation = preparation;
  const content = document.querySelector("#spell-plan-content");
  const focusedCommand = content.contains(document.activeElement) ? document.activeElement.dataset.command : undefined;
  content.replaceChildren();
  if (!preparation) return;
  spellPreparationPanel.querySelector("summary").textContent = preparation.character + "'s spell plan";
  const action = (label, command) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.dataset.command = command;
    button.addEventListener("click", () => void sendToGameInTurn(command, () =>
      enhanced && !state.journal && state.spellPreparation?.character === preparation.character));
    return button;
  };
  content.append(action("Remember current spells", ":plan remember"), action("Restore usual spells", ":plan restore"));
  const table = document.createElement("table");
  const heading = table.insertRow();
  for (const label of ["Spell", "Ready", "Queued", "Usual", "Change usual"]) {
    const cell = document.createElement("th"); cell.textContent = label; heading.append(cell);
  }
  for (const [pool, slots] of Object.entries(preparation.slots)) {
    const group = table.insertRow().insertCell();
    group.colSpan = 5;
    const [kind, level] = pool.split(":");
    group.textContent = (kind === "0" ? "Cleric" : "Magic-user") + " level " + level +
      " — " + Math.max(0, slots.capacity - slots.occupied) + " slots remaining";
    for (const spell of preparation.spells.filter(spell => spell.pool === pool)) {
      const row = table.insertRow();
      row.dataset.spellId = String(spell.id);
      for (const value of [spell.name, spell.ready, spell.queued, spell.usual]) row.insertCell().textContent = String(value);
      const controls = row.insertCell();
      const remove = action("−", ":plan remove " + spell.id), add = action("+", ":plan add " + spell.id);
      remove.setAttribute("aria-label", "Prepare fewer " + spell.name);
      add.setAttribute("aria-label", "Prepare more " + spell.name);
      remove.disabled = spell.usual === 0;
      const plannedInPool = preparation.spells.filter(other => other.pool === pool).reduce((count, other) => count + other.usual, 0);
      const plannedTotal = preparation.spells.reduce((count, other) => count + other.usual, 0);
      add.disabled = plannedInPool >= slots.capacity || plannedTotal >= 21;
      controls.append(remove,add);
    }
  }
  content.append(table);
  if (focusedCommand) {
    const enabled = [...content.querySelectorAll("button:not(:disabled)")];
    const opposite = /^:plan (add|remove) (\d+)$/.exec(focusedCommand);
    const otherCommand = opposite && ":plan " + (opposite[1] === "add" ? "remove" : "add") + " " + opposite[2];
    const target = enabled.find(button => button.dataset.command === focusedCommand)
      ?? enabled.find(button => button.dataset.command === otherCommand)
      ?? enabled[0];
    target?.focus({ preventScroll: true });
  }
}
const weaponPanel = document.querySelector("#weapon-controls");
function renderWeaponControls(view) {
  const controls = enhanced && !state.journal && !view.journal && !view.stopped ? view.weaponControls : undefined;
  weaponPanel.hidden = !controls;
  weaponPanel.replaceChildren();
  if (!controls) return;
  weaponPanel.dataset.combat = String(controls.combat);
  for (const mode of ["melee", "missile"]) {
    const select = document.createElement("select");
    select.setAttribute("aria-label", mode === "melee" ? "Melee weapon" : "Missile weapon");
    select.add(new Option(mode === "melee" ? "Choose melee weapon" : "Choose missile weapon", ""));
    controls.choices.forEach((item,index) => {
      if (item.mode === mode) select.add(new Option(item.name,String(index),false,item.selected));
    });
    select.addEventListener("change", () => { if (select.value !== "") void sendToGameInTurn(":weapon " + select.value); });
    const label = document.createElement("label");
    label.textContent = mode === "melee" ? "Melee" : "Missile";
    label.append(select);
    weaponPanel.append(label);
  }
  if (controls.combat) for (const [label,command,enabled] of [["Fire",":fire",controls.missile],["Melee",":melee",controls.melee]]) {
    const button=document.createElement("button");button.type="button";button.textContent=label;button.disabled=!enabled;
    button.addEventListener("click",()=>void sendToGameInTurn(command));weaponPanel.append(button);
  }
}
weaponPanel.addEventListener("keydown",event=>{ if (event.key !== "F10") event.stopPropagation(); });
const spellInformationPanel = document.querySelector("#spell-information");
const spellSummary = document.querySelector("#spell-summary");
const spellInfoToggle = document.querySelector("#spell-info-toggle");
const spellInfoPage = document.querySelector("#spell-info-page");
const spellInfoContent = document.querySelector("#spell-info-content");
const spellInfoClose = document.querySelector("#spell-info-close");
function closeSpellInfo() {
  spellInfoPage.hidden = true;
  screen.focus({ preventScroll: true });
}
function openSpellInfo() {
  if (spellInformationPanel.hidden || spellInfoToggle.hidden) return;
  spellInfoPage.hidden = false;
  spellInfoClose.focus({ preventScroll: true });
}
spellInfoToggle.addEventListener("click", openSpellInfo);
spellInfoClose.addEventListener("click", closeSpellInfo);
spellInformationPanel.addEventListener("keydown", event => {
  if (event.key === "F10") return;
  event.stopPropagation();
  if (event.key === "Escape") { event.preventDefault(); closeSpellInfo(); }
});
window.addEventListener("keydown", event => {
  if (!enhanced || spellInformationPanel.hidden) return;
  if (!spellInfoPage.hidden) {
    if (event.key === "F10") { closeSpellInfo(); return; }
    event.stopImmediatePropagation();
    if (event.key === "Tab") { event.preventDefault(); spellInfoClose.focus(); return; }
    if (event.key === "Escape") { event.preventDefault(); closeSpellInfo(); }
    else if (event.key !== "Tab" && event.target !== spellInfoClose) event.preventDefault();
    return;
  }
  if (event.key.toLowerCase() === "i" && !spellInfoToggle.hidden) {
    event.preventDefault(); event.stopImmediatePropagation(); openSpellInfo();
  }
}, true);
let spellInformationId;
// Walking to a selected square at Move (#408): one native step at a time, each the key a player would
// press, re-checked against the game's own preview after every step. It stops at anything unexpected
// (an attack, a free attack's result, a prompt, the turn's end), at Escape, and at F10.
const stepKeys = { "0,-1": "up", "1,-1": "pageup", "1,0": "right", "1,1": "pagedown", "0,1": "down", "-1,1": "end", "-1,0": "left", "-1,-1": "home" };
let walking;
function routeTo(preview, target) {
  const via = new Map(preview.cells.map(([x, y], index) => [`${x},${y}`, preview.via[index]]));
  const route = [target];
  for (let square = target; `${square}` !== `${preview.from}`; ) {
    square = via.get(`${square}`);
    if (!square || route.length > 64) return;
    route.unshift(square);
  }
  return route;
}
async function walkTo(target) {
  const preview = state.movePreview;
  const route = preview && routeTo(preview, target);
  if (!route || walking) return;
  const walk = walking = { stopped: false };
  try {
    for (let index = 1; index < route.length && !walk.stopped && enhanced; index++) {
      const here = state.movePreview?.from, next = route[index];
      if (!here || `${here}` !== `${route[index - 1]}`) break;
      // The rest of the route must still be reachable by the game's rules as they stand now.
      if (!route.slice(index).every(([x, y]) => state.movePreview.cells.some((cell) => cell[0] === x && cell[1] === y))) break;
      const key = stepKeys[`${next[0] - here[0]},${next[1] - here[1]}`];
      if (!key || !await sendToGameInTurn(key, () => Boolean(state.movePreview))) break;
      if (`${state.movePreview?.from}` !== `${next}`) break;
    }
  } finally {
    if (walking === walk) walking = undefined;
  }
}
// Escape stops the walk and goes no further: the game's Escape at Move would end the move as well.
// F10 stops it and still changes the presentation.
window.addEventListener("keydown", (event) => {
  if (!walking || event.key !== "Escape" && event.key !== "F10") return;
  walking.stopped = true;
  if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); }
}, true);
function squareAt(event) {
  const preview = state.movePreview, canvas = document.querySelector("#spell-preview-cells");
  if (!preview || canvas.hidden) return;
  const box = canvas.getBoundingClientRect();
  const column = Math.floor((event.clientX - box.left) / box.width * 176 / 24);
  const row = Math.floor((event.clientY - box.top) / box.height * 176 / 24);
  if (column < 0 || row < 0 || column > 6 || row > 6) return;
  const square = [preview.viewportOrigin[0] + column, preview.viewportOrigin[1] + row];
  return preview.cells.some(([x, y]) => x === square[0] && y === square[1]) ? square : undefined;
}
document.querySelector("#spell-preview-cells").addEventListener("click", (event) => {
  const square = squareAt(event);
  if (square) void walkTo(square);
});
// Go to (#408), from the keyboard: G at Move puts a cursor on the battlefield; the step keys move it
// over the squares in view and out to any reachable square beyond them, Enter walks to it as a click
// would, and Escape or G puts it away. While it is out, those keys move the cursor and never reach the game.
let moveCursor;
const cursorSteps = { ArrowUp: [0, -1], PageUp: [1, -1], ArrowRight: [1, 0], PageDown: [1, 1], ArrowDown: [0, 1], End: [-1, 1], ArrowLeft: [-1, 0], Home: [-1, -1] };
/** Where the cursor may go: the squares in view and every square the preview lists, beyond them too. */
function cursorBounds(preview) {
  const [ox, oy] = preview.viewportOrigin;
  const xs = [ox, ox + 6, ...preview.cells.map(([x]) => x)], ys = [oy, oy + 6, ...preview.cells.map(([, y]) => y)];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
/** How far beyond the view a square lies, in the game's compass words, or "" when it is in view. */
function beyondView(preview, [x, y]) {
  const [ox, oy] = preview.viewportOrigin;
  const parts = [];
  if (y < oy) parts.push(`${oy - y} north`);
  if (y > oy + 6) parts.push(`${y - oy - 6} south`);
  if (x > ox + 6) parts.push(`${x - ox - 6} east`);
  if (x < ox) parts.push(`${ox - x} west`);
  return parts.join(" and ");
}
const moveReachable = (square) => Boolean(square && state.movePreview?.cells.some(([x, y]) => x === square[0] && y === square[1]));
window.addEventListener("keydown", (event) => {
  const preview = enhanced && !walking && !spellPreviewCanvas.hidden && state.movePreview;
  if (!preview) { moveCursor = undefined; return; }
  if (event.ctrlKey || event.metaKey || event.altKey || event.key === "F10") return;
  if (!moveCursor) {
    if (event.key.toLowerCase() !== "g") return;
    event.preventDefault(); event.stopImmediatePropagation();
    moveCursor = [...preview.from];
    renderSpellInformation(state);
    return;
  }
  event.preventDefault(); event.stopImmediatePropagation();
  const step = cursorSteps[event.key];
  if (step) {
    // The cursor may leave the 7 by 7 squares in view to reach a square the preview lists beyond them.
    const [left, top, right, bottom] = cursorBounds(preview);
    const x = Math.min(right, Math.max(left, moveCursor[0] + step[0])), y = Math.min(bottom, Math.max(top, moveCursor[1] + step[1]));
    moveCursor = [x, y];
  } else if (event.key === "Enter" || event.key === " ") {
    const target = moveCursor;
    if (!moveReachable(target)) return;
    moveCursor = undefined;
    void walkTo(target);
  } else if (event.key === "Escape" || event.key.toLowerCase() === "g") moveCursor = undefined;
  renderSpellInformation(state);
}, true);
const spellPreviewCanvas = document.querySelector("#spell-preview-cells");
const diceText = ([count, size, bonus]) => `${count}d${size}${bonus > 0 ? `+${bonus}` : bonus < 0 ? bonus : ""}`;
/** One line in the game's words: what any item of this kind does, then a bonus only once identified. */
function equipmentSummary(item) {
  const parts = [item.buyer ? `${item.buyer} looks at ${item.name}` : item.name];
  if (item.damage) parts.push(`Damage ${diceText(item.damage.small)} man-sized, ${diceText(item.damage.large)} large`);
  if (item.range) parts.push(`Range ${item.range}, ${item.rate} per round`);
  if (item.armorClass !== undefined) parts.push(`Armor class ${item.armorClass}`);
  if (item.shield) parts.push(`Improves armor class by ${item.shield}`);
  if (item.kind === "weapon" || item.kind === "shield") parts.push(item.hands === 2 ? "Two hands" : item.hands === 1 ? "One hand" : "No hands");
  if (item.weight !== undefined) parts.push(`Weight ${item.weight}`);
  if (item.identifiedBonus) parts.push(`Identified ${item.identifiedBonus > 0 ? "+" : ""}${item.identifiedBonus}`);
  if (item.usable === false) parts.push(item.buyer ? `Not usable by ${item.buyer}'s class` : "Not usable by this class");
  // At a shop (#407): what the buyer has readied of the same kind, by the same known rules.
  if (item.readied) {
    const readied = item.readied;
    const known = readied.damage ? `${diceText(readied.damage.small)} man-sized, ${diceText(readied.damage.large)} large`
      : readied.armorClass !== undefined ? `armor class ${readied.armorClass}` : readied.shield ? `improves armor class by ${readied.shield}` : "";
    parts.push(`Readied: ${readied.name}${known ? `, ${known}` : ""}`);
  } else if (item.buyer) parts.push("Nothing of this kind readied");
  // And which of the buyer's readied things already take hands, for a weapon or shield (#407).
  if (item.handsInUse?.length) {
    const total = item.handsInUse.reduce((sum, held) => sum + held.hands, 0);
    parts.push(`Hands in use: ${total} (${item.handsInUse.map((held) => held.name).join(", ")})`);
  }
  return parts.join(" · ");
}
function renderSpellInformation(view) {
  const preview = enhanced && !state.journal && !view.journal && view.spellPreview;
  const info = enhanced && !state.journal && !view.journal && view.spellInformation;
  spellInformationPanel.classList.toggle("combat-spell-info", Boolean(preview || info?.combat));
  spellInformationPanel.classList.toggle("equipment-info", Boolean(!preview && !info && view.equipmentInformation));
  spellPreviewCanvas.hidden = !preview;
  if (preview) {
    const context = spellPreviewCanvas.getContext("2d");
    context.clearRect(0,0,176,176);
    const [ox,oy] = preview.viewportOrigin;
    for (const [x,y] of preview.cells) {
      const left=(x-ox)*24, top=(y-oy)*24;
      context.fillStyle="rgba(255,190,45,.20)";
      context.strokeStyle="rgba(255,215,90,.90)";
      context.fillRect(left,top,24,24);
      context.strokeRect(left+.5,top+.5,23,23);
    }
  }
  if (preview) {
    spellInformationPanel.hidden = false;
    spellInformationId = undefined;
    const summary = document.createElement("p");
    const allies = preview.targets.filter(target => target.ally).length;
    summary.textContent = `${preview.spell.name} · ${allies} allies and ${preview.targets.length-allies} enemies in area`;
    const targets = document.createElement("p");
    targets.textContent = `Before saves and immunities: ${preview.targets.map(target => target.name).join(", ") || "No creatures"}`;
    spellInfoPage.hidden = true;
    spellInfoToggle.hidden = true;
    spellSummary.textContent = [summary.textContent,targets.textContent].join(" · ");
    return;
  }
  // A combatant's Move (#408): the squares the game's step rules let it reach this turn.
  const moving = enhanced && !state.journal && !view.journal && !info && view.movePreview;
  spellPreviewCanvas.classList.toggle("move-destinations", Boolean(moving));
  if (!moving) moveCursor = undefined;
  if (moving) {
    spellPreviewCanvas.hidden = false;
    const context = spellPreviewCanvas.getContext("2d");
    context.clearRect(0,0,176,176);
    const [ox,oy] = moving.viewportOrigin;
    // A square in a cloud is tinted the cloud's own sickly yellow instead, and routes keep out of clouds.
    const clouded = new Set((moving.clouds ?? []).map(([x, y]) => `${x},${y}`));
    for (const [x,y] of moving.cells) {
      const left=(x-ox)*24, top=(y-oy)*24;
      // The battlefield shows 7 by 7 squares; the canvas's last few pixels are the frame.
      if (left < 0 || top < 0 || left >= 168 || top >= 168) continue;
      const cloud = clouded.has(`${x},${y}`);
      context.fillStyle = cloud ? "rgba(210,200,80,.2)" : "rgba(120,220,150,.16)";
      context.strokeStyle = cloud ? "rgba(230,215,90,.8)" : "rgba(150,235,170,.75)";
      context.fillRect(left,top,24,24);
      context.strokeRect(left+.5,top+.5,23,23);
    }
    spellInformationPanel.classList.add("combat-spell-info");
    spellInformationPanel.hidden = false;
    spellInformationId = undefined;
    spellInfoPage.hidden = true;
    spellInfoToggle.hidden = true;
    if (moveCursor) {
      // Beyond the view the cursor rides the view's edge, drawn dashed, and the line says how far out it is.
      const beyond = beyondView(moving, moveCursor);
      const left = Math.min(144, Math.max(0, (moveCursor[0]-ox)*24)), top = Math.min(144, Math.max(0, (moveCursor[1]-oy)*24));
      context.lineWidth = 2;
      if (beyond) context.setLineDash([4, 3]);
      context.strokeStyle = moveReachable(moveCursor) ? "rgba(255,240,140,1)" : "rgba(235,120,90,.95)";
      context.strokeRect(left+1.5,top+1.5,21,21);
      context.setLineDash([]);
      context.lineWidth = 1;
      const where = beyond ? `${beyond} beyond the view, ` : "";
      spellSummary.textContent = moveReachable(moveCursor)
        ? `Go to: ${where}the step keys choose a square · Enter walks there step by step · Escape returns`
        : `Go to: ${where}that square cannot be reached this turn · the step keys choose another · Escape returns`;
      return;
    }
    const fog = clouded.size ? ` · ${clouded.size} in a cloud, marked yellow; routes keep out of clouds where they can` : "";
    spellSummary.textContent = `Reachable this turn: ${moving.cells.length} squares${fog} · Select one, or G to choose with the keys, to walk there step by step · Leaving an enemy still draws its free attack`;
    return;
  }
  const equipment = enhanced && !state.journal && !view.journal && !info && view.equipmentInformation;
  if (equipment) {
    // Ordinary weapons, shields and armor at Items (#406): the base rules from the game's kind table.
    spellInformationPanel.hidden = false;
    spellInformationId = undefined;
    spellInfoPage.hidden = true;
    spellInfoToggle.hidden = true;
    spellSummary.textContent = equipmentSummary(equipment);
    return;
  }
  spellInformationPanel.hidden = !info;
  if (!info) { spellInformationId = undefined; spellInfoPage.hidden = true; return; }
  const key = JSON.stringify(info);
  if (spellInformationId === key) return;
  spellInformationId = key;
  const { spell, casterLevel, range } = info;
  const summary = document.createElement("p");
  summary.textContent = `${info.itemName ? `${info.itemName} · ` : ""}${spell.name} · Level ${spell.level} · Range ${range} squares · ${["Camp", "Combat", "Camp or combat"][spell.when]}`;
  const content = document.createDocumentFragment();
  for (const entry of info.itemSpells ?? [spell]) {
    const duration = entry.durationFixed + entry.durationPerLevel * casterLevel;
    const exceptions = { 40: "1d6 × 10 minutes", 57: "5d4 minutes", 61: "5d4 minutes", 59: "1d4 × 10 + 40 minutes", 63: "2d10 × 10 minutes in combat; (1d10 + 10) × 10 minutes in camp", 67: "24 hours" };
    const durationText = exceptions[entry.id] ?? (duration ? `${duration} minutes` : "instantaneous");
    const mode = entry.area & 15;
    const area = entry.id === 34 ? "2 × 2 squares" : entry.id === 47 || entry.id === 64 ? "radius 2 squares" : entry.id === 51 ? "lightning path, 8 squares beyond the aim" : entry.id === 60 ? "lightning path, 3 squares beyond the aim" : mode >= 8 && mode <= 14 ? `radius ${entry.area & 7} squares` : mode === 0 ? "caster" : mode === 15 ? "chosen creature or square" : `up to ${(entry.area & 3) + 1} chosen creatures`;
    const facts = document.createElement("p");
    const saves = ["paralysis", "petrification", "wands", "breath", "spells"];
    facts.textContent = `${entry.name}. ${entry.description} Caster level ${casterLevel}.${info.fromItem && info.rangeCasterLevel !== casterLevel ? ` Item range uses level ${info.rangeCasterLevel}.` : ""} Area ${area}. Duration ${durationText}. Casting time ${entry.castingTime}. ${entry.savingThrow ? `Saving throw against ${saves[entry.saveColumn] ?? "spells"}.` : "No saving throw."}`;
    content.append(facts);
  }
  spellInfoToggle.hidden = false;
  spellSummary.textContent = summary.textContent;
  spellInfoContent.replaceChildren(content);
}

const paladinPanel = document.querySelector("#paladin-powers");
const paladinHeal = document.querySelector("#paladin-heal");
const paladinCure = document.querySelector("#paladin-cure");
const paladinTargets = document.querySelector("#paladin-targets");
const paladinCancel = document.querySelector("#paladin-cancel");
const paladinStatus = document.querySelector("#paladin-status");
let paladinChoosing;
let paladinPending = false;
let paladinSaid = "";

// The save catalog (#402), tools/save-catalog.mjs.
let saveCatalogView;
void import("/save-catalog.mjs").then((module) => { saveCatalogView = module; });
const saveCatalogPanel = document.querySelector("#save-catalog");

/** Beside the game's Save and Load prompts, Enhanced lists the slots; the game still takes the letter. */
// The character library (#404), tools/roster-library.mjs: the roster beside the game's own Add list.
let rosterLibraryView;
void import("/roster-library.mjs").then((module) => { rosterLibraryView = module; });
const rosterLibraryPanel = document.querySelector("#roster-library");
function saveTextFile(name, text) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
// Import (#404): an exported character file joins the roster, unless that character is already here
// (the runner decides and says so on the status line, kept here under the title).
const rosterImportButton = document.querySelector("#roster-import");
const rosterImportFile = document.querySelector("#roster-import-file");
const rosterImportStatus = document.querySelector("#roster-import-status");
rosterImportButton.addEventListener("click", () => rosterImportFile.click());
rosterImportFile.addEventListener("change", async () => {
  const [file] = rosterImportFile.files;
  rosterImportFile.value = "";
  if (!file) return;
  let command;
  try { command = `:roster-import ${JSON.stringify(JSON.parse(await file.text()))}`; } catch { command = ":roster-import {}"; }
  // The game takes it at its party menu: from the Add list, Exit first (the game writes its list), and
  // Add again after, so the list it reads shows the newcomer.
  const partyMenu = () => Array.isArray(state.rosterLibrary) && /Add Character to Party/.test(gameMenuText()) && !/Add a character:/.test(gameMenuText());
  const fromList = /Add a character: Add Exit/.test(gameMenuText());
  if (fromList && !await sendToGameInTurn("e", () => /Add a character: Add Exit/.test(gameMenuText()))) return;
  if (!await sendToGameInTurn(command, partyMenu)) return;
  const said = state.notice ?? "";
  if (fromList) await sendToGameInTurn("a", partyMenu);
  rosterImportStatus.textContent = said;
  rosterImportStatus.hidden = !said;
});
// Export saves the character the game's own Add list highlights.
const rosterExportButton = document.querySelector("#roster-export");
const rosterLibraryLabel = document.querySelector("#roster-library .command-label");
let rosterHighlighted;
rosterExportButton.addEventListener("click", () => {
  if (rosterHighlighted) saveTextFile(`${rosterHighlighted.file}.por-character.json`, rosterLibraryView.exportFile(rosterHighlighted));
});
/** The name on the white (highlighted) row of the game's own list, as it draws it. */
function highlightedListName(view) {
  const rows = new Map();
  for (const [cell, character, colour] of view.text ?? []) {
    const row = Math.floor(cell / 40);
    if (!rows.has(row)) rows.set(row, { text: Array(40).fill(" "), white: false });
    rows.get(row).text[cell % 40] = String.fromCharCode(character);
    if (colour === 15 && character > 32 && cell % 40 < 17) rows.get(row).white = true;
  }
  const white = [...rows.values()].filter((row) => row.white).map((row) => row.text.slice(0, 17).join("").trim());
  return white.length === 1 ? white[0].split(/\s+/)[0] : undefined;
}
// Curse of the Azure Bonds (#404): cUrse previews what Curse's own import does with the highlighted character;
// Save then hands over its Pool files under the name Curse looks for, and Cancel goes back.
const rosterCurseButton = document.querySelector("#roster-curse");
const rosterCurseSave = document.querySelector("#roster-curse-save");
const rosterCurseCancel = document.querySelector("#roster-curse-cancel");
let rosterCursing, rosterLastView;
function saveBinaryFile(name, bytes) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
const showCurse = (file) => { rosterCursing = file; if (rosterLastView) renderRosterLibrary(rosterLastView); };
rosterCurseButton.addEventListener("click", () => { if (rosterHighlighted) showCurse(rosterHighlighted.file); });
rosterCurseCancel.addEventListener("click", () => showCurse(undefined));
rosterCurseSave.addEventListener("click", () => {
  if (!rosterHighlighted || rosterCursing !== rosterHighlighted.file) return;
  for (const [name, bytes] of Object.entries(rosterLibraryView.curseFiles(rosterHighlighted))) saveBinaryFile(name, bytes);
  showCurse(undefined);
});
function renderRosterLibrary(view) {
  rosterLastView = view;
  const library = enhanced && rosterLibraryView && !view.stopped && !view.journal ? view.rosterLibrary : undefined;
  rosterLibraryPanel.hidden = !library;
  if (!library) { rosterImportStatus.hidden = true; rosterHighlighted = undefined; rosterCursing = undefined; return; }
  const atList = /Add a character: Add Exit/.test(gameMenuText(view));
  const highlighted = atList ? highlightedListName(view) : undefined;
  rosterHighlighted = rosterLibraryView.renderLibrary(document.querySelector("#roster-characters"), library,
    { highlighted, curse: Boolean(rosterCursing) && library.some((entry) => entry.file === rosterCursing && (entry.file === highlighted || entry.name.startsWith(highlighted ?? "\0"))) });
  if (rosterCursing && rosterHighlighted?.file !== rosterCursing) rosterCursing = undefined;
  const cursing = Boolean(rosterCursing);
  rosterExportButton.hidden = !rosterHighlighted || cursing;
  rosterCurseButton.hidden = !rosterHighlighted || cursing;
  rosterImportButton.hidden = cursing;
  rosterCurseSave.hidden = rosterCurseCancel.hidden = !cursing;
  rosterLibraryLabel.textContent = cursing ? "Curse:" : "Library:";
}
// I, X and U at the library (S and C at Curse's preview), as the game's own command letters; the game's Add
// list keeps A and E.
window.addEventListener("keydown", (event) => {
  if (rosterLibraryPanel.hidden || event.ctrlKey || event.metaKey || event.altKey) return;
  const key = event.key.toLowerCase();
  const button = rosterCursing
    ? { s: rosterCurseSave, c: rosterCurseCancel, escape: rosterCurseCancel }[key]
    : { i: rosterImportButton, x: rosterExportButton, u: rosterCurseButton }[key];
  if (!button || button.hidden) return;
  event.preventDefault(); event.stopImmediatePropagation(); button.click();
}, true);
function renderSaveCatalog(view) {
  const catalog = enhanced && saveCatalogView && !view.stopped && !view.journal ? view.saveCatalog : undefined;
  saveCatalogPanel.hidden = !catalog;
  if (!catalog) return;
  renderQuickSaveLine(view);
  const loading = /Load Which Game:/i.test(gameMenuText(view));
  document.querySelector("#save-catalog-title").textContent = loading ? "Load a saved game" : "Save the game";
  saveCatalogView.renderCatalog(document.querySelector("#save-slots"), catalog, {
    loading,
    placeName: (area) => geographyModel.areas?.find((entry) => entry.id === area)?.label ?? areaNames[area] ?? `Area ${area}`,
    choose: (letter) => void sendToGameInTurn(letter.toLowerCase(), () => Boolean(state.saveCatalog)),
    // The runner swaps the slot and its backup; the game's prompt is unchanged and still takes the letter.
    restore: (letter) => void sendToGameInTurn(`:restore-save ${letter}`, () => Boolean(state.saveCatalog)),
    // The slot's own words: kept in its record beside the save; the game's prompt is unchanged.
    describe: (letter, text) => void sendToGameInTurn(`:describe-save ${letter} ${text}`.trimEnd(), () => Boolean(state.saveCatalog)),
    // Copies of a slot's saves, kept in the slot's own record; Restore swaps one with the slot's save.
    copies: {
      copy: (letter) => void sendToGameInTurn(`:copy-save ${letter}`, () => Boolean(state.saveCatalog)),
      restore: (letter, index) => void sendToGameInTurn(`:restore-copy ${letter} ${index}`, () => Boolean(state.saveCatalog)),
      forget: (letter, index) => void sendToGameInTurn(`:forget-copy ${letter} ${index}`, () => Boolean(state.saveCatalog)),
    },
  });
}

const characterProgressLine = document.querySelector("#character-progress");
const thiefSkillsLine = document.querySelector("#thief-skills");
const turnUndeadLine = document.querySelector("#turn-undead");
const effectsLine = document.querySelector("#character-effects");
const savesLine = document.querySelector("#character-saves");
// Undead types 1-10 as the game's monsters carry them (record +0x76); 4 and 6 are in the table only.
const undeadNames = ["Skeleton", "Zombie", "Ghoul", "Shadow", "Wight", "Ghast", "Wraith", "Mummy", "Spectre", "Vampire"];
const undeadInGame = [0, 1, 2, 4, 6, 7, 8, 9];
const thiefSkillNames = ["Pick Pockets", "Open Locks", "Traps", "Move Silently", "Hide", "Hear", "Climb", "Read"];

/** Each class's next level on the View sheet, by the trainer's own rule (#398), Enhanced only. */
function renderCharacterProgress(view) {
  const progress = enhanced && !state.journal && !view.stopped && !view.journal ? view.characterProgress : undefined;
  const text = progress ? characterProgressText(progress) : "";
  characterProgressLine.hidden = !text;
  if (characterProgressLine.textContent !== text) characterProgressLine.textContent = text;
  // The thief's own percentages, as the game keeps and tests them.
  const skills = progress?.thiefSkills;
  const thief = skills ? `Thief: ${skills.map((value, index) => `${thiefSkillNames[index]} ${value}%`).join("  ")}` : "";
  thiefSkillsLine.hidden = !thief;
  if (thiefSkillsLine.textContent !== thief) thiefSkillsLine.textContent = thief;
  // A cleric's Turn Undead: the d20 score the game rolls against, as a chance (1 is 100%); 0 or less destroys.
  const turn = progress?.turnUndead;
  const turning = turn ? `Turn: ${undeadInGame.map((type) => `${undeadNames[type]} ${turnChance(turn[type])}`).join("  ")}` : "";
  turnUndeadLine.hidden = !turning;
  if (turnUndeadLine.textContent !== turning) turnUndeadLine.textContent = turning;
  // Active effects the game's spell and item tables name, with the game minutes left, or "lasting"
  // when the game never ends it.
  const effects = progress?.effects;
  // Levels lost to energy drain, by the game's own count; training gives them back one at a time.
  const drained = progress?.drained ? `Drained ${progress.drained} level${progress.drained > 1 ? "s" : ""}` : "";
  const listed = (effects ?? []).map(({ name, lasting, minutes }) => lasting ? `${name} (lasting)` : minutes ? `${name} (${durationText(minutes)})` : name);
  const affected = listed.length || drained ? `Effects: ${[...listed, drained].filter(Boolean).join(", ")}` : "";
  effectsLine.hidden = !affected;
  if (effectsLine.textContent !== affected) effectsLine.textContent = affected;
  // The roll each saving throw needs and attacks a round (#521), as the game's own save routine reads them.
  const saves = progress?.saves ? `Saves: ${progress.saves.map((roll, kind) => `${saveNames[kind]} ${roll}`).join("  ")}  Attacks ${attacksText(progress.halfAttacks)}` : "";
  savesLine.hidden = !saves;
  if (savesLine.textContent !== saves) savesLine.textContent = saves;
}

// The five saving throws in the game's order: paralysis, poison or death; petrification or polymorph;
// rod, staff or wand; breath weapon; spell.
const saveNames = ["Paralyze", "Petrify", "Wand", "Breath", "Spell"];
/** Attacks a round from the record's half attacks: 2 is "1", 3 is "3/2". */
function attacksText(halves = 2) {
  return halves % 2 ? `${halves}/2` : `${halves / 2}`;
}

/** Races at creation (#524), Enhanced: the race's ability ranges and level limits under Pick Race or Pick Class. */
function renderCreationInfo(view) {
  const info = enhanced && !view.journal && !view.stopped ? view.creationInfo : undefined;
  const race = info && creationPanel ? creationPanel.creationRace(info, view.text) : undefined;
  const lines = race ? creationPanel.creationLines(race) : [];
  const element = document.querySelector("#creation-info");
  element.hidden = !lines.length;
  if (element.textContent !== lines.join("\n")) element.textContent = lines.join("\n");
}

/** Game minutes as the sheet shows them: "6 min", "2 h 10 min", "3 days". */
function durationText(minutes) {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return minutes % 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes / 60} h`;
  const days = Math.floor(minutes / 1440), hours = Math.floor((minutes % 1440) / 60);
  return `${days} day${days > 1 ? "s" : ""}${hours ? ` ${hours} h` : ""}`;
}

// A character's record (#399): kills and damage counted from the game's own damage routine.
const recordCommand = document.querySelector("#record-command");
const recordPanel = document.querySelector("#character-record");
const recordExit = document.querySelector("#record-exit");
function closeRecord() {
  if (recordPanel.hidden) return;
  recordPanel.hidden = true;
  screen.focus({ preventScroll: true });
}
function openRecord() {
  if (recordCommand.hidden) return;
  recordPanel.hidden = false;
  recordExit.focus({ preventScroll: true });
}
recordCommand.addEventListener("click", openRecord);
recordExit.addEventListener("click", closeRecord);
window.addEventListener("keydown", (event) => {
  if (!enhanced || recordCommand.hidden) return;
  if (!recordPanel.hidden) {
    if (event.key === "F10") { closeRecord(); return; }
    event.stopImmediatePropagation();
    if (event.key === "Escape" || event.key.toLowerCase() === "e") { event.preventDefault(); closeRecord(); }
    return;
  }
  if (event.key.toLowerCase() === "r" && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault(); event.stopImmediatePropagation(); openRecord();
  }
}, true);
// The combat log (#512): F7 in a fight opens the fight's reports by round, from the frame's combatLog.
// While it is open no key and no poll goes to the game, so the fight waits.
const combatLogPanel = document.querySelector("#combat-log");
const combatLogLines = document.querySelector("#combat-log-lines");
const combatLogSetting = document.querySelector("#combat-log-setting");
let combatLogView;
void import("/combat-log-panel.mjs").then((module) => { combatLogView = module; });
try { combatLogSetting.checked = localStorage.getItem("por.combat-log.v1") !== "off"; } catch {}
combatLogSetting.addEventListener("input", () => {
  try { localStorage.setItem("por.combat-log.v1", combatLogSetting.checked ? "on" : "off"); } catch {}
  if (!combatLogSetting.checked) closeCombatLog();
});
const combatLogOffered = () => enhanced && combatLogSetting.checked && Boolean(state.combatLog) && !state.journal && !state.stopped;
function closeCombatLog() {
  if (combatLogPanel.hidden) return;
  combatLogPanel.hidden = true;
  screen.focus({ preventScroll: true });
  // The fight goes on from where it waited.
  if (state.automaticCombat || state.battleEntryPolling) void send(":poll");
}
function openCombatLog() {
  if (!combatLogOffered() || !combatLogView) return;
  combatLogView.renderCombatLog(combatLogLines, state.combatLog);
  combatLogPanel.hidden = false;
  combatLogLines.scrollTop = combatLogLines.scrollHeight;
  document.querySelector("#combat-log-exit").focus({ preventScroll: true });
}
function renderCombatLogPanel() {
  if (combatLogPanel.hidden) return;
  if (!combatLogOffered()) { closeCombatLog(); return; }
  const atEnd = combatLogLines.scrollTop + combatLogLines.clientHeight >= combatLogLines.scrollHeight - 2;
  if (combatLogView?.renderCombatLog(combatLogLines, state.combatLog) && atEnd) combatLogLines.scrollTop = combatLogLines.scrollHeight;
}
document.querySelector("#combat-log-exit").addEventListener("click", closeCombatLog);
window.addEventListener("keydown", (event) => {
  if (!combatLogPanel.hidden) {
    if (event.key === "F10") { closeCombatLog(); return; }
    event.stopImmediatePropagation();
    if (event.key === "Escape" || event.key === "F7" || event.key.toLowerCase() === "e") { event.preventDefault(); closeCombatLog(); return; }
    // Enter on Exit closes it; no other key does anything but scroll.
    if (event.key === "Enter" || event.key === "Tab") return;
    event.preventDefault();
    const step = combatLogView?.scrollStep(event.key, combatLogLines);
    if (step !== undefined) combatLogLines.scrollBy({ top: step });
    return;
  }
  if (event.key === "F7" && combatLogOffered()) { event.preventDefault(); event.stopImmediatePropagation(); openCombatLog(); }
}, true);
// Quick save and quick load (#513), Enhanced: F5 runs the game's own Save into the quick save beside the
// slots, where the game itself could save; F8 restarts the game and loads it with the game's own Load,
// asking first in a native line when play has gone on since a save. Neither key reaches the game.
const quickLoadAsk = document.querySelector("#quick-load-ask");
let playSinceSave = false;
let quickLoadRequested = sessionStorage.getItem("por-quick-load") === "1";
sessionStorage.removeItem("por-quick-load");
function quickLoadNow() {
  quickLoadAsk.hidden = true;
  sessionStorage.setItem("por-quick-load", "1");
  location.reload();
}
function closeQuickLoadAsk() {
  quickLoadAsk.hidden = true;
  screen.focus({ preventScroll: true });
}
document.querySelector("#quick-load-yes").addEventListener("click", quickLoadNow);
document.querySelector("#quick-load-no").addEventListener("click", closeQuickLoadAsk);
async function quickSaveNow() {
  if (await sendToGameInTurn(":quick-save") && state.notice === "Quick saved.") playSinceSave = false;
}
function quickLoad() {
  if (!state.quickSave) { status.textContent = "There is no quick save yet."; return; }
  if (!playSinceSave) { quickLoadNow(); return; }
  quickLoadAsk.hidden = false;
  document.querySelector("#quick-load-no").focus({ preventScroll: true });
}
/** After the restart: at Load Saved Game, arm the quick save, then the game's own Load and its letter. */
async function advanceQuickLoad() {
  if (!quickLoadRequested || !state.ready || posting || renderingSequence !== undefined || animationFrame) return;
  if (/Load Saved Game/i.test(gameMenuText())) {
    if (!enhanced) { quickLoadRequested = false; return; }
    quickLoadRequested = false;
    await sendToGameInTurn(":quick-load");
    const letter = state.quickLoadLetter;
    if (!letter) return;
    await sendToGameInTurn("l");
    await sendToGameInTurn(letter.toLowerCase());
    playSinceSave = false;
  } else if (state.scene === "scene:title" && !publisherSplashUp()) {
    await send("enter");
  }
}
window.addEventListener("keydown", (event) => {
  if (!quickLoadAsk.hidden) {
    if (event.key === "F10") { closeQuickLoadAsk(); return; }
    event.stopImmediatePropagation();
    if (event.key.toLowerCase() === "y") { event.preventDefault(); quickLoadNow(); }
    else if (event.key.toLowerCase() === "n" || event.key === "Escape") { event.preventDefault(); closeQuickLoadAsk(); }
    return;
  }
  if (event.key !== "F5" && event.key !== "F8") return;
  // Neither key reaches the game, nor reloads the page; in Classic they do nothing.
  event.preventDefault();
  event.stopImmediatePropagation();
  if (!enhanced || !state.ready || state.journal || state.stopped) return;
  if (event.key === "F5") void quickSaveNow(); else quickLoad();
}, true);
function renderQuickSaveLine(view) {
  const line = document.querySelector("#quick-save-line");
  const quick = view.quickSave;
  line.hidden = !quick || !saveCatalogView;
  if (line.hidden) return;
  const row = saveCatalogView.slotText(quick, (area) => geographyModel.areas?.find((entry) => entry.id === area)?.label ?? areaNames[area] ?? `Area ${area}`);
  line.textContent = `Quick save (F8): ${row.text}`;
}
// The mouse plays the game's own screens (#514), Enhanced: a click is the key the player would press,
// from the text the game drew (tools/mouse-play.mjs). Right-click is Escape; the wheel moves a list.
let mousePlay;
void import("/mouse-play.mjs").then((module) => { mousePlay = module; });
const playArea = document.querySelector("#play");
const mouseWord = document.querySelector("#mouse-word");
const mouseTargets = new Set([screen, gameText, tileArt, playArea]);
let mouseSending = false;
function mouseReady(event) {
  return enhanced && mousePlay && (mouseTargets.has(event.target) || tileArt.contains(event.target)) && state.ready && !state.journal && !state.stopped &&
    (automap.hidden || !exploringMenu()) && !travelExpanded && combatLogPanel.hidden && recordPanel.hidden && quickLoadAsk.hidden && keyCardPanel.hidden;
}
function mouseCell(event) {
  const rect = (gameText.hidden ? screen : gameText).getBoundingClientRect();
  return mousePlay.cellAt(rect, event.clientX, event.clientY);
}
// The original moves a list's highlight with Home (the one before) and End (the next), on every list.
function listKeys() {
  return { up: "home", down: "end" };
}
async function sendMouseKeys(keys) {
  if (mouseSending || !keys.length) return;
  mouseSending = true;
  try { for (const key of keys) if (!await sendToGameInTurn(key)) break; } finally { mouseSending = false; }
}
playArea.addEventListener("click", (event) => {
  if (!mouseReady(event)) return;
  const exploring = /(?:Area )?Cast View Encamp Search Look$/.test(commandRow());
  const keys = mousePlay.clickKeys(state.text, mouseCell(event), { exploring, ...listKeys() });
  if (keys.length) { event.preventDefault(); void sendMouseKeys(keys); }
});
playArea.addEventListener("contextmenu", (event) => {
  if (!mouseReady(event)) return;
  event.preventDefault();
  void sendMouseKeys(["escape"]);
});
playArea.addEventListener("wheel", (event) => {
  if (!mouseReady(event) || !mousePlay.highlightedList(state.text)) return;
  event.preventDefault();
  const { up, down } = listKeys();
  void sendMouseKeys([event.deltaY > 0 ? down : up]);
}, { passive: false });
playArea.addEventListener("mousemove", (event) => {
  const word = mouseReady(event) ? mousePlay.wordAt(state.text, mouseCell(event)) : undefined;
  mouseWord.hidden = !word;
  if (!word) return;
  Object.assign(mouseWord.style, { left: `${word.start * 2.5}%`, width: `${(word.end - word.start) * 2.5}%` });
});
playArea.addEventListener("mouseleave", () => { mouseWord.hidden = true; });
// Touch (#529), Enhanced: on a coarse pointer, a key strip under the game (tools/touch-keys.mjs) presses the
// keys a tap cannot, as the gamepad does; a long press, the browser's context menu, is Escape above.
let showTouchKeys = () => {};
// A phone keyboard commits a whole word at once: its letters go one at a time, each once the game has taken
// the one before, as typed keys would.
let touchTyping = Promise.resolve();
function touchPress({ key, code }) {
  touchTyping = touchTyping.then(async () => {
    const sequence = state.sequence;
    const deadline = performance.now() + 5_000;
    while (performance.now() < deadline && !state.stopped && (!state.ready || posting)) await waitForGamePoll();
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true }));
    while (performance.now() < deadline && !state.stopped && state.sequence === sequence) await waitForGamePoll();
  });
}
void import("/touch-keys.mjs").then(({ startTouchKeys }) => {
  showTouchKeys = startTouchKeys({
    strip: document.querySelector("#touch-keys"), field: document.querySelector("#touch-typing"),
    enabled: () => enhanced,
    press: touchPress,
  });
});
// A gamepad (#515), Enhanced: its buttons press the keys the page already takes (tools/gamepad.mjs).
const padCodes = { ArrowUp: "ArrowUp", ArrowDown: "ArrowDown", ArrowLeft: "ArrowLeft", ArrowRight: "ArrowRight", Enter: "Enter", Escape: "Escape", Home: "Home", End: "End" };
void import("/gamepad.mjs").then(({ startGamepad }) => startGamepad({
  enabled: () => enhanced && document.visibilityState === "visible",
  press: (key) => {
    if (key === "Start") { toggleSettings(); return; }
    const target = document.activeElement instanceof HTMLElement ? document.activeElement : document.body;
    // A focused command button (a panel's Exit, Yes, No) takes A as its own click, as Enter does.
    if (key === "Enter" && target instanceof HTMLButtonElement) { target.click(); return; }
    target.dispatchEvent(new KeyboardEvent("keydown", { key, code: padCodes[key], bubbles: true, cancelable: true }));
  },
}));
// The keys for this screen (#516), Enhanced: F1 opens the card's tables that apply (tools/key-card.mjs).
// While it is open no key and no poll reaches the game.
const keyCardPanel = document.querySelector("#key-card");
let keyCardModule;
void import("/key-card.mjs").then((module) => { keyCardModule = module; });
function keyCardScreen() {
  const menu = commandRow();
  return { menu, view: state, mapOpen: !automap.hidden, fighting: Boolean(state.combatLog) || /^(?:Move|Aim|Target)/.test(menu),
    list: arrowSelects() || Boolean(mousePlay?.highlightedList(state.text)), modifying: modifyingCharacter(), asking: !quickLoadAsk.hidden };
}
function closeKeyCard() {
  if (keyCardPanel.hidden) return;
  keyCardPanel.hidden = true;
  screen.focus({ preventScroll: true });
  if (state.automaticCombat || state.battleEntryPolling) void send(":poll");
}
function openKeyCard() {
  if (!enhanced || !keyCardModule) return;
  const tables = keyCardModule.cardFor(keyCardScreen());
  document.querySelector("#key-card-tables").replaceChildren(...tables.flatMap(({ title, keys }) => {
    const heading = document.createElement("h3"), list = document.createElement("dl");
    heading.textContent = title;
    list.replaceChildren(...keys.flatMap(([key, what]) => {
      const term = document.createElement("dt"), detail = document.createElement("dd");
      term.textContent = key; detail.textContent = what;
      return [term, detail];
    }));
    return [heading, list];
  }));
  keyCardPanel.hidden = false;
  document.querySelector("#key-card-exit").focus({ preventScroll: true });
}
document.querySelector("#key-card-exit").addEventListener("click", closeKeyCard);
// Alt+1 to Alt+8 (Option on a Mac) open that member's Items (#520), Enhanced, with the game's own keys
// (tools/alt-items.mjs): Home or End to the member, View, then Items where the game offers it. Escape goes back with the game's own
// Escape until the screen it was opened from is back.
let altItems, altItemsOrigin, altItemsBusy = false;
const panelsClosed = () => !state.journal && !state.stopped && automap.hidden && !travelExpanded && combatLogPanel.hidden &&
  recordPanel.hidden && quickLoadAsk.hidden && keyCardPanel.hidden;
void import("/alt-items.mjs").then((module) => { altItems = module; });
window.addEventListener("keydown", (event) => {
  if (!enhanced || !altItems || !panelsClosed()) return;
  const member = altItems.altMember(event);
  if (member !== undefined) {
    event.preventDefault(); event.stopImmediatePropagation();
    const keys = altItemsBusy ? undefined : altItems.itemsKeys(state.text, member);
    if (!keys) return;
    const origin = commandRow();
    altItemsBusy = true;
    void sendMouseKeys(keys).then(() => sendMouseKeys(altItems.itemsKey(state.text)))
      .then(() => { if (commandRow() !== origin) altItemsOrigin = origin; }).finally(() => { altItemsBusy = false; });
    return;
  }
  if (event.key !== "Escape" || !altItemsOrigin || altItemsBusy) return;
  if (commandRow() === altItemsOrigin) { altItemsOrigin = undefined; return; }
  event.preventDefault(); event.stopImmediatePropagation();
  altItemsBusy = true;
  void (async () => {
    for (let presses = 0; presses < 4 && altItemsOrigin && commandRow() !== altItemsOrigin; presses++) {
      if (!await sendToGameInTurn("escape")) break;
    }
    altItemsOrigin = undefined;
  })().finally(() => { altItemsBusy = false; });
}, true);
window.addEventListener("keydown", (event) => {
  if (!keyCardPanel.hidden) {
    if (event.key === "F10") { closeKeyCard(); return; }
    event.stopImmediatePropagation();
    if (event.key === "Enter" || event.key === "Tab") return;
    event.preventDefault();
    if (event.key === "Escape" || event.key === "F1" || event.key.toLowerCase() === "e") { closeKeyCard(); return; }
    const scroll = { ArrowUp: -40, ArrowDown: 40, PageUp: -200, PageDown: 200 }[event.key];
    if (scroll) document.querySelector("#key-card-tables").scrollBy({ top: scroll });
    return;
  }
  if (event.key === "F1" && enhanced) { event.preventDefault(); event.stopImmediatePropagation(); openKeyCard(); }
}, true);
// The whole battlefield (#517), Enhanced: F6 in a fight shows the arena from the frame's `battlefield`
// (the game's own map and combatant table), and the Settings row remembers the choice.
const battlefieldPanel = document.querySelector("#battlefield-overview");
// Aim at enemies first (#518): on unless the Settings row is cleared; the runner is told with each key.
// Typed-answer reminders (#528), off until chosen: the runner names, under a typed prompt, the words it
// checks there that the party was told. Idea: wicanr2's Pool-of-Radiance-cht (password hints).
// Translated game text (#530), Enhanced: Settings' Language row draws the game's text in another language
// where tools/translations/<language>.mjs knows it (tools/translate-text.mjs); English stays the default.
const languageSetting = document.querySelector("#language-setting");
let translation, translator;
void import("/translate-text.mjs").then((module) => { translator = module; void chooseLanguage(); });
async function chooseLanguage() {
  const language = languageSetting.value;
  try { localStorage.setItem("por.language.v1", language); } catch {}
  translation = language === "en" || !translator ? undefined
    : translator.phraseTable((await import(`/translation-${language}.mjs`)).default);
  if (enhanced) void showScreen(false);
}
try { languageSetting.value = localStorage.getItem("por.language.v1") ?? "en"; } catch {}
if (!languageSetting.value) languageSetting.value = "en";
languageSetting.addEventListener("change", () => void chooseLanguage());
// The original's stack names ("5 Dart +1s", #535) are drawn right in Enhanced, in English too.
function translatedText(cells) {
  return enhanced && translator ? translator.translateScreen(cells, translation, { stackNames: true }) : { kept: cells, runs: [] };
}
function translatedRun({ row, cell, width, text, colour, key, keyColour }) {
  const run = document.createElement("span");
  run.className = "translated-run";
  run.style.left = `${(cell % 40) * 2.5}%`;
  run.style.top = `${row * 4}%`;
  run.style.width = `${width * 2.5}%`;
  run.style.color = `rgb(${state.textColors[colour].join(",")})`;
  const inner = document.createElement("span");
  const parts = key ? translator.keyedWord(text, key) : [text];
  inner.append(...parts.map((part, index) => {
    if (index !== 1) return document.createTextNode(part);
    const letter = document.createElement("b");
    letter.textContent = part;
    letter.style.color = `rgb(${state.textColors[keyColour].join(",")})`;
    return letter;
  }));
  run.append(inner);
  return run;
}
// A longer translation is narrowed to the English text's cells.
function fitTranslatedRuns() {
  requestAnimationFrame(() => {
    for (const run of gameText.querySelectorAll(".translated-run")) {
      const inner = run.firstElementChild;
      inner.style.transform = "";
      const scale = run.clientWidth / Math.max(1, inner.scrollWidth);
      if (scale < 1) inner.style.transform = `scaleX(${scale})`;
    }
  });
}
// Art packs (#531), Enhanced: Settings' Art pack loads a folder of PNG pictures by art key, kept in the
// browser and served in place of the shipped art (tools/art-pack.mjs); a restart shows it everywhere.
let artPack = { keys: [], enabled: false };
const artPackSetting = document.querySelector("#art-pack-setting");
const artPackStatus = document.querySelector("#art-pack-status");
const artPackFolder = document.querySelector("#art-pack-folder");
void import("/art-pack.mjs").then(async (pack) => {
  const showPack = async (message) => {
    artPack = await pack.packState().catch(() => ({ keys: [], enabled: false }));
    artPackSetting.disabled = !artPack.keys.length;
    artPackSetting.checked = artPack.enabled && artPack.keys.length > 0;
    if (message !== undefined) artPackStatus.textContent = message;
    else artPackStatus.textContent = artPack.keys.length ? `${artPack.keys.length} pictures${artPack.enabled ? ", in use" : ", not in use"}.` : "No pack loaded.";
  };
  if (!(await pack.startArtPack())) { artPackStatus.textContent = "Art packs need a browser with service workers."; return; }
  await showPack();
  document.querySelector("#art-pack-load").addEventListener("click", () => artPackFolder.click());
  artPackFolder.addEventListener("change", async () => {
    const files = [...artPackFolder.files];
    artPackFolder.value = "";
    if (!files.length) return;
    artPackStatus.textContent = "Reading the pack...";
    try {
      const { count, problems } = await pack.loadPack(files);
      const shown = problems.slice(0, 6).join("; ") + (problems.length > 6 ? `; and ${problems.length - 6} more` : "");
      await showPack(`${count ? `${count} pictures loaded and in use; restart to see them everywhere.` : "Nothing loaded."}${problems.length ? ` Problems: ${shown}.` : ""}`);
    } catch { await showPack("The pack could not be read."); }
  });
  artPackSetting.addEventListener("change", async () => {
    await pack.setPackEnabled(artPackSetting.checked);
    await showPack(artPackSetting.checked ? "Pack in use; restart to see it everywhere." : "Pack not in use; restart to see the shipped art everywhere.");
  });
  document.querySelector("#art-pack-remove").addEventListener("click", async () => {
    await pack.removePack();
    await showPack("Pack removed; restart to see the shipped art everywhere.");
  });
}).catch(() => {});
/** The pack's portrait for the character on the View screen, when there is one. */
function packCharacterPortrait(view) {
  if (!artPack.enabled || !view.characterSheet) return undefined;
  // The name is the sheet's first line of text.
  const cells = (view.text ?? []).filter(([cell, character]) => cell < 960 && character > 32);
  const row = Math.min(...cells.map(([cell]) => Math.floor(cell / 40)));
  const line = Array(40).fill(" ");
  for (const [cell, character] of cells) if (Math.floor(cell / 40) === row) line[cell % 40] = String.fromCharCode(character);
  const name = line.join("").trim();
  const key = `character:${name}`;
  return artPack.keys.includes(key) ? key : undefined;
}
// Update notice (#532), the desktop app, Enhanced: a newer release on GitHub is shown at the title only,
// never during a game, with Open (the release page), Later and Ignore (this version). Settings turns the
// check off. The request is the app's (tools/electron/main.ts); a dev build, no network or an up-to-date
// app shows nothing. Idea: jjanow's OpenGoldBox (an update check at start, UPDATE NOW and LATER).
const updateNotice = document.querySelector("#update-notice");
const updateCheckSetting = document.querySelector("#update-check-setting");
let updateRelease, updateDismissed = false, gameBegun = false;
try { updateCheckSetting.checked = localStorage.getItem("por.update-check.v1") !== "off"; } catch {}
updateCheckSetting.addEventListener("change", () => {
  try { localStorage.setItem("por.update-check.v1", updateCheckSetting.checked ? "on" : "off"); } catch {}
  if (!updateCheckSetting.checked) closeUpdateNotice();
});
if (window.porElectron?.checkUpdate) {
  document.querySelector("#update-check-row").hidden = false;
  if (updateCheckSetting.checked) void window.porElectron.checkUpdate().then((release) => {
    let ignored;
    try { ignored = localStorage.getItem("por.update-ignored.v1"); } catch {}
    if (release && release.version !== ignored) { updateRelease = release; renderUpdateNotice(); }
  }).catch(() => {});
}
const cellText = (view, from, to) => (view.text ?? []).filter(([cell]) => cell >= from && cell < to).sort(([a], [b]) => a - b)
  .map(([, character]) => String.fromCharCode(character)).join("");
const menuText = (view) => cellText(view, 960, 1000);
const screenText = (view) => cellText(view, 0, 1000);
function closeUpdateNotice() {
  updateDismissed = true;
  updateNotice.hidden = true;
  screen.focus({ preventScroll: true });
}
function renderUpdateNotice() {
  if (/Cast\s*View\s*Encamp|Camp:/.test(menuText(state))) gameBegun = true;
  const atTitle = enhanced && !gameBegun && /Load\s*Saved\s*Game/.test(screenText(state));
  const show = Boolean(updateRelease) && !updateDismissed && updateCheckSetting.checked && atTitle;
  if (show && updateNotice.hidden) {
    document.querySelector("#update-notice-title").textContent = `Version ${updateRelease.version} is out.`;
    document.querySelector("#update-notice-notes").replaceChildren(...updateRelease.notes.map((note) => {
      const item = document.createElement("li");
      item.textContent = note;
      return item;
    }));
    updateNotice.hidden = false;
    document.querySelector("#update-open").focus({ preventScroll: true });
  } else if (!show && !updateNotice.hidden) updateNotice.hidden = true;
}
document.querySelector("#update-open").addEventListener("click", () => {
  void window.porElectron?.openUpdate?.(updateRelease.url);
  closeUpdateNotice();
});
document.querySelector("#update-later").addEventListener("click", closeUpdateNotice);
document.querySelector("#update-ignore").addEventListener("click", () => {
  try { localStorage.setItem("por.update-ignored.v1", updateRelease.version); } catch {}
  closeUpdateNotice();
});
// While it shows, its keys are its own wherever the focus is (the first key listener, near the top);
// F10 still switches the presentation.
updateNoticeKeys = (event) => {
  if (updateNotice.hidden || event.key === "F10") return;
  if (event.key === "Enter" || event.key === " ") {
    if (event.target instanceof HTMLButtonElement && updateNotice.contains(event.target)) { event.stopImmediatePropagation(); return; }
  }
  const button = { o: "#update-open", l: "#update-later", escape: "#update-later", i: "#update-ignore" }[event.key.toLowerCase()];
  if (button) { event.preventDefault(); document.querySelector(button).click(); }
  event.stopImmediatePropagation();
};
const typedAnswersSetting = document.querySelector("#typed-answers-setting");
try { typedAnswersSetting.checked = localStorage.getItem("por.typed-answers.v1") === "on"; } catch {}
typedAnswersSetting.addEventListener("change", () => {
  try { localStorage.setItem("por.typed-answers.v1", typedAnswersSetting.checked ? "on" : "off"); } catch {}
});
// Continue (#533), Enhanced: at the menu after the title, O (or the line) loads the most recent save (a
// slot, an autosave or the quick save) with the game's own Load (tools/continue-save.ts).
// Idea: tomtombombadil's APK Gold Box Game Engine (Continue from Last Save on the game chooser).
const continueLine = document.querySelector("#continue-line");
let continuing = false;
function renderContinueLine(view) {
  const save = enhanced && !view.stopped && !view.journal && saveCatalogView ? view.continueSave : undefined;
  continueLine.hidden = !save || continuing;
  if (!save) return;
  const where = { slot: `Slot ${save.letter}`, autosave: `Autosave of slot ${save.letter}`, quick: "Quick save", crash: "Crash recovery save" }[save.kind];
  const place = save.place ? geographyModel.areas?.find((entry) => entry.id === save.place.area)?.label ?? areaNames[save.place.area] : "";
  const text = [where, save.description ? `"${save.description}"` : "", saveCatalogView.partyText(save.party), place, saveCatalogView.savedWhen(save.savedAt)]
    .filter(Boolean).join("  ·  ");
  const words = continueLine.querySelector(".continue-save");
  if (words.textContent !== text) words.textContent = text;
}
async function continueGame() {
  const save = state.continueSave;
  if (!save || continuing || !enhanced) return;
  continuing = true;
  continueLine.hidden = true;
  try {
    if (save.kind === "quick" || save.kind === "crash") {
      await sendToGameInTurn(save.kind === "crash" ? ":crash-load" : ":quick-load");
      const letter = state.quickLoadLetter;
      if (!letter) return;
      await sendToGameInTurn("l");
      await sendToGameInTurn(letter.toLowerCase());
      playSinceSave = false;
      return;
    }
    await sendToGameInTurn("l");
    if (save.kind === "autosave") await sendToGameInTurn(`:restore-copy ${save.letter} ${save.index}`);
    await sendToGameInTurn(save.letter.toLowerCase());
  } finally { continuing = false; }
}
document.querySelector("#continue-button").addEventListener("click", () => void continueGame());
window.addEventListener("keydown", (event) => {
  if (event.key.toLowerCase() !== "o" || event.ctrlKey || event.altKey || event.metaKey || continueLine.hidden) return;
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  void continueGame();
}, true);
// Return thrown weapons (#534), Enhanced: at the treasure after a won fight, each single weapon a member
// threw is taken back with the game's own Take and readied with its Ready (tools/thrown-return.mjs).
const returnThrownSetting = document.querySelector("#return-thrown-setting");
try { returnThrownSetting.checked = localStorage.getItem("por.return-thrown.v1") !== "off"; } catch {}
returnThrownSetting.addEventListener("change", () => {
  try { localStorage.setItem("por.return-thrown.v1", returnThrownSetting.checked ? "on" : "off"); } catch {}
  void sendToGameInTurn(":presentation");
});
// Once per treasure: a weapon the game would not take or ready is left as it is.
let thrownReturn, returningThrown = false, thrownTried = false, thrownMessage = "";
void import("/thrown-return.mjs").then((module) => { thrownReturn = module; });
async function returnThrownWeapons() {
  returningThrown = true;
  thrownTried = true;
  try {
    const result = await thrownReturn.returnThrown({
      press: (key) => sendToGameInTurn(key),
      view: () => state.thrownReturns,
      screen: () => gameMenuText(),
    });
    thrownMessage = thrownReturn.returnLine(result);
  } finally {
    returningThrown = false;
    renderThrownLine(state);
  }
}
function renderThrownLine(view) {
  if (!enhanced || /Cast\s*View\s*Encamp/.test(gameMenuText(view))) { thrownMessage = ""; thrownTried = false; }
  const line = document.querySelector("#thrown-line");
  if (line.textContent !== thrownMessage) line.textContent = thrownMessage;
  if (enhanced && view === state && view.thrownReturns && !returningThrown && !thrownTried && thrownReturn && view.ready &&
      thrownReturn.treasureMenu.test(gameMenuText(view))) void returnThrownWeapons();
}
function renderTypedAnswers(view) {
  const answers = enhanced && typedAnswersSetting.checked && !view.stopped && !view.journal ? view.typedAnswers : undefined;
  const text = answers?.length ? `You were told: ${answers.map(({ word, told }) => `${word} (${told})`).join("; ")}` : "";
  const line = document.querySelector("#typed-answers");
  if (line.textContent !== text) line.textContent = text;
}
const aimEnemiesSetting = document.querySelector("#aim-enemies-setting");
try { aimEnemiesSetting.checked = localStorage.getItem("por.aim-enemies.v1") !== "off"; } catch {}
aimEnemiesSetting.addEventListener("input", () => {
  try { localStorage.setItem("por.aim-enemies.v1", aimEnemiesSetting.checked ? "on" : "off"); } catch {}
});
const battlefieldSetting = document.querySelector("#battlefield-setting");
let battlefieldModule;
void import("/battlefield-panel.mjs").then((module) => { battlefieldModule = module; });
try { battlefieldSetting.checked = localStorage.getItem("por.battlefield.v1") === "on"; } catch {}
function rememberBattlefield() {
  try { localStorage.setItem("por.battlefield.v1", battlefieldSetting.checked ? "on" : "off"); } catch {}
  renderBattlefield(state);
}
battlefieldSetting.addEventListener("input", rememberBattlefield);
function renderBattlefield(view) {
  const field = enhanced && battlefieldSetting.checked && !view.journal && !view.stopped ? view.battlefield : undefined;
  battlefieldPanel.hidden = !field || !battlefieldModule;
  if (battlefieldPanel.hidden) return;
  battlefieldModule.drawBattlefield(document.querySelector("#battlefield-canvas"), field);
  const { party, enemies, fallen } = battlefieldModule.battlefieldCounts(field);
  document.querySelector("#battlefield-line").textContent = `${party} party ${enemies} foes ${fallen} down`;
}
window.addEventListener("keydown", (event) => {
  if (event.key !== "F6" || !enhanced) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  battlefieldSetting.checked = !battlefieldSetting.checked;
  rememberBattlefield();
}, true);
// Sort (#406): the viewed character's items, readied first and then by kind, for the game's Items list.
const sortCommand = document.querySelector("#sort-command");
const sortViewedItems = () => {
  if (sortCommand.hidden) return;
  sortCommand.hidden = true;
  void sendToGameInTurn(":sort-items", () => Boolean(state.itemSort));
};
sortCommand.addEventListener("click", sortViewedItems);
window.addEventListener("keydown", (event) => {
  if (!enhanced || sortCommand.hidden || !recordPanel.hidden) return;
  // O, as the game marks a key inside a word: S is the game's own Spells on this menu.
  if (event.key.toLowerCase() === "o" && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault(); event.stopImmediatePropagation(); sortViewedItems();
  }
}, true);

// The buyer at a shop's Buy list (#407): next bUyer goes back to the shop menu, picks the next
// character there as the game's own roster choice does (End), opens Buy again and returns to the
// same row: the keys a player would press, one at a time, so the game's own rules decide everything.
const shopBuyerLine = document.querySelector("#shop-buyer");
let switchingBuyer = false;
async function nextBuyer() {
  const shop = state.shopBuy;
  if (!enhanced || !shop || switchingBuyer) return;
  switchingBuyer = true;
  try {
    const atMenu = () => shopMenuPattern.test(gameMenuText());
    if (!await sendToGameInTurn("e") || !atMenu()) return;
    if (!await sendToGameInTurn("end") || !atMenu()) return;
    if (!await sendToGameInTurn("b") || !state.shopBuy) return;
    for (let row = 0; row < shop.index && state.shopBuy && state.shopBuy.index < shop.index; row++) {
      if (!await sendToGameInTurn("end", () => Boolean(state.shopBuy))) return;
    }
  } finally {
    switchingBuyer = false;
  }
}
document.querySelector("#buyer-command").addEventListener("click", () => void nextBuyer());
window.addEventListener("keydown", (event) => {
  if (!enhanced || shopBuyerLine.hidden || event.ctrlKey || event.metaKey || event.altKey) return;
  // U, as the game marks a key inside a word: the Buy list's own keys are B, N, P and E.
  if (event.key.toLowerCase() === "u") { event.preventDefault(); event.stopImmediatePropagation(); void nextBuyer(); }
}, true);
// The Buy list filter (#525): Filter steps through the kinds and Show Usable keeps what the buyer's
// classes can ready. The runner relinks the game's own stock as the list opens, so the list leaves and
// opens again (Exit, Buy: the keys a player would press) to show the new choice; prices and the purchase
// are the game's. Idea: Talonius / Brazen Crows (new Buy screen: tabs and Show Usable).
const shopMenuPattern = /Buy View (?:Take )?Pool (?:Share )?Appraise Exit\s*$/;
const shopKinds = ["all", "melee", "ranged", "armor", "ammo", "misc"];
const shopFilter = { kind: "all", usable: false };
function shopFilterWords() {
  return enhanced ? [shopFilter.kind === "all" ? "" : `shop-${shopFilter.kind}`, shopFilter.usable ? "shop-usable" : ""].filter(Boolean) : [];
}
async function refilterShop(change) {
  if (!enhanced || !state.shopBuy || switchingBuyer) return;
  switchingBuyer = true;
  try {
    change();
    if (!await sendToGameInTurn("e") || !shopMenuPattern.test(gameMenuText())) return;
    await sendToGameInTurn("b");
  } finally {
    switchingBuyer = false;
  }
}
const nextKind = () => { shopFilter.kind = shopKinds[(shopKinds.indexOf(shopFilter.kind) + 1) % shopKinds.length]; };
const toggleUsable = () => { shopFilter.usable = !shopFilter.usable; };
document.querySelector("#filter-command").addEventListener("click", () => void refilterShop(nextKind));
document.querySelector("#usable-command").addEventListener("click", () => void refilterShop(toggleUsable));
window.addEventListener("keydown", (event) => {
  if (!enhanced || shopBuyerLine.hidden || event.ctrlKey || event.metaKey || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key !== "f" && key !== "s") return;
  event.preventDefault(); event.stopImmediatePropagation();
  void refilterShop(key === "f" ? nextKind : toggleUsable);
}, true);
function shopFilterText(filter) {
  const name = (kind) => kind === "all" ? "All" : kind[0].toUpperCase() + kind.slice(1);
  if (!filter) return "All";
  const words = filter.usable ? `Usable ${filter.kind === "all" ? "items" : name(filter.kind)}` : name(filter.kind);
  if (filter.empty) return `No ${filter.usable ? "usable " : ""}${filter.kind === "all" ? "items" : name(filter.kind)} here`;
  return filter.kind === "all" && !filter.usable ? "All" : `${words} ${filter.shown} of ${filter.total}`;
}
// Temple Repair (#526, tools/temple-repair.mjs): the temple menu names what the party needs and what it
// costs; R asks, Yes buys each service through the temple's own Heal with a player's keys.
// Idea: Talonius / Brazen Crows (temple Repair).
let templeRepair;
void import("/temple-repair.mjs").then((module) => { templeRepair = module; });
const templeRepairLine = document.querySelector("#temple-repair");
let repairAsking = false, repairing = false, repairResult = "";
async function runTempleRepair() {
  if (!templeRepair || repairing) return;
  repairAsking = false;
  repairing = true;
  repairResult = "";
  renderTempleRepair(state);
  try {
    const result = await templeRepair.repair({
      press: (key) => sendToGameInTurn(key),
      care: () => state.templeCare,
      screen: () => gameMenuText(),
    });
    const spent = result.bought.reduce((sum, { price }) => sum + price, 0);
    const names = (steps) => steps.map(({ member, name }) => `${name} for ${state.templeCare?.members[member]?.name ?? "?"}`).join(", ");
    repairResult = `Bought ${result.bought.length} for ${spent.toLocaleString("en-US")} gp.` +
      (result.refused.length ? ` Not enough money for ${names(result.refused)}.` : "") + (result.stopped ? ` ${result.stopped}` : "");
  } finally {
    repairing = false;
    renderTempleRepair(state);
  }
}
document.querySelector("#repair-command").addEventListener("click", () => { repairAsking = true; renderTempleRepair(state); });
window.addEventListener("keydown", (event) => {
  if (!enhanced || templeRepairLine.hidden || event.ctrlKey || event.metaKey || event.altKey) return;
  const key = event.key.toLowerCase();
  if (repairing) { event.preventDefault(); event.stopImmediatePropagation(); return; }
  if (repairAsking && (key === "y" || key === "n" || key === "escape")) {
    event.preventDefault(); event.stopImmediatePropagation();
    if (key === "y") void runTempleRepair(); else { repairAsking = false; renderTempleRepair(state); }
    return;
  }
  // R, which the temple menu does not use (Heal View Take Pool Share Appraise Exit).
  if (key === "r" && templeRepair?.nextRepair(state.templeCare)) {
    event.preventDefault(); event.stopImmediatePropagation();
    repairAsking = true; repairResult = ""; renderTempleRepair(state);
  }
}, true);
function renderTempleRepair(view) {
  const care = enhanced && !state.journal && !view.stopped && !view.journal ? view.templeCare : undefined;
  templeRepairLine.hidden = !care && !repairing;
  if (templeRepairLine.hidden || !templeRepair) return;
  const quote = care ? templeRepair.repairQuote(care) : "";
  const text = repairing ? "Repairing..." : repairAsking ? `${quote}\nRepair? Yes No` : [repairResult, quote].filter(Boolean).join("\n");
  document.querySelector("#temple-repair-text").textContent = text;
  document.querySelector("#repair-command").hidden = repairing || repairAsking || !templeRepair.nextRepair(care);
}

function renderShopBuyer(view) {
  const shop = enhanced && !state.journal && !view.stopped && !view.journal ? view.shopBuy : undefined;
  shopBuyerLine.hidden = !shop;
  if (!shop) return;
  document.querySelector("#shop-buyer-name").textContent = shop.buyer;
  document.querySelector("#shop-filter-shown").textContent = shopFilterText(shop.filter);
  document.querySelector("#usable-command").lastChild.textContent = shopFilter.usable ? "how All" : "how Usable";
}

function renderCharacterRecord(view) {
  sortCommand.hidden = !(enhanced && !state.journal && !view.stopped && !view.journal && view.itemSort);
  const record = enhanced && !state.journal && !view.stopped && !view.journal ? view.characterRecord : undefined;
  recordCommand.hidden = !record;
  if (!record) { closeRecord(); return; }
  document.querySelector("#character-record-title").textContent = `${record.name}'s Record`;
  const lines = [["Kills", record.kills], ["Damage dealt", record.dealt], ["Damage taken", record.taken],
    ["Healing given", record.healed], ["Healing received", record.mended], ["Spells cast", record.cast ?? 0], ["Items looted", record.looted ?? 0]];
  const list = document.querySelector("#character-record-lines");
  const text = lines.map(([label, value]) => `${label} ${value}`).join("|");
  if (list.dataset.shown === text) return;
  list.dataset.shown = text;
  list.replaceChildren(...lines.flatMap(([label, value]) => {
    const term = document.createElement("dt"), detail = document.createElement("dd");
    term.textContent = label; detail.textContent = value.toLocaleString("en-US");
    return [term, detail];
  }));
}

function turnChance(score) {
  if (score <= 0) return "Destroy";
  if (score > 20) return "No";
  return `${(21 - score) * 5}%`;
}

function characterProgressText({ experience, classes }) {
  const number = (value) => value.toLocaleString("en-US");
  const parts = classes.map(({ name, level, next, ready, closed }) => {
    if (closed) return `${name} ${level}: ${closed === "race" ? "highest level for race" : "highest level"}`;
    return `${name} ${level + 1} at ${number(next)}${ready ? ", ready to train" : `, ${number(next - experience)} to go`}`;
  });
  return parts.length ? `Next level: ${parts.join("; ")}` : "";
}

/** A paladin's Heal and Cure, Enhanced only, on the character sheet (#380). */
function renderPaladinPowers(view) {
  const powers = enhanced && !state.journal && !view.stopped && !view.journal ? view.paladinPowers : undefined;
  if (!powers) {
    if (paladinPanel.contains(document.activeElement)) screen.focus({ preventScroll: true });
    paladinChoosing = undefined;
    paladinSaid = "";
  } else if (view.paladinMessage) paladinSaid = view.paladinMessage;
  paladinPanel.hidden = !powers;
  paladinTargets.hidden = paladinCancel.hidden = !paladinChoosing;
  paladinHeal.hidden = paladinCure.hidden = Boolean(paladinChoosing);
  paladinHeal.disabled = !powers?.heal;
  paladinCure.disabled = !powers?.cure;
  paladinCancel.disabled = paladinPending;
  if (powers) paladinCure.textContent = `Cure (${powers.curesLeft})`;
  const message = paladinChoosing ? (paladinChoosing === "heal" ? "Heal whom?" : "Cure whom?") : paladinSaid;
  if (paladinStatus.textContent !== message) paladinStatus.textContent = message;
}

function choosePaladinTarget(power) {
  if (!enhanced || !state.paladinPowers?.[power] || paladinChoosing || paladinPending) return;
  paladinChoosing = power;
  paladinTargets.replaceChildren(...state.paladinPowers.party.map((name, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = name;
    button.addEventListener("click", async () => {
      if (paladinChoosing !== power || paladinPending || !button.isConnected) return;
      paladinPending = true;
      // Keep focus in the group while every target is disabled, including for
      // a second activation before the worker returns the new game frame.
      paladinPanel.focus({ preventScroll: true });
      for (const target of paladinTargets.children) target.disabled = true;
      paladinCancel.disabled = true;
      try {
        const command = power === "heal" ? ":lay-on-hands" : ":cure-disease";
        await sendToGameInTurn(`${command} ${index}`, () => enhanced && paladinChoosing === power &&
          state.paladinPowers?.party[index] === name);
      } finally {
        paladinPending = false;
        paladinChoosing = undefined;
        renderPaladinPowers(state);
        if (document.activeElement === paladinPanel) {
          const next = paladinPanel.querySelector("button:not([hidden]):not(:disabled)");
          (next ?? screen).focus({ preventScroll: true });
        }
      }
    });
    return button;
  }));
  renderPaladinPowers(state);
  paladinTargets.firstElementChild?.focus({ preventScroll: true });
}

paladinHeal.addEventListener("click", () => choosePaladinTarget("heal"));
paladinCure.addEventListener("click", () => choosePaladinTarget("cure"));
paladinCancel.addEventListener("click", () => {
  if (paladinPending || !paladinChoosing) return;
  const origin = paladinChoosing === "heal" ? paladinHeal : paladinCure;
  paladinChoosing = undefined;
  renderPaladinPowers(state);
  origin.focus({ preventScroll: true });
});
paladinPanel.addEventListener("keydown", event => {
  if (event.key === "F10") return;
  // Native Enter/Space and Tab operate these controls. The game's window
  // handler must not treat a target-selection keystroke as a game command.
  event.stopPropagation();
  if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
  if (event.key === "Escape") {
    event.preventDefault();
    if (paladinChoosing) paladinCancel.click();
    else screen.focus({ preventScroll: true });
  }
});

const fixPartyButton = document.querySelector("#fix-party");
let partyFix;

/** Fix (#379), Enhanced only: offered on the Camp menu while the runner says it would heal someone. */
function campFixOffered(view = state) {
  return enhanced && !view.stopped && !view.journal && Boolean(view.fixAvailable) &&
    /Camp: Save View Magic Rest Alter Exit$/.test(gameMenuText(view).trimEnd());
}

// Fix explains itself (#527): on the Camp menu the word stays when Fix would do nothing, and F says why,
// from the runner's own tests; after a Fix the line says who cast and whom it healed.
// Idea: Talonius / Brazen Crows (Fix explains itself); amberfolio's Amber Folio (Encamp Fix report).
const fixReportLine = document.querySelector("#fix-report");
let fixWhyAsked = false;
function campFixExplained(view = state) {
  return enhanced && !view.stopped && !view.journal && Boolean(view.fixReason) &&
    /Camp: Save View Magic Rest Alter Exit$/.test(gameMenuText(view).trimEnd());
}
function explainFix() {
  fixWhyAsked = true;
  renderFixParty(state);
}

function renderFixParty(view) {
  const atCamp = enhanced && !view.stopped && !view.journal && /Camp: Save View Magic Rest Alter Exit$/.test(gameMenuText(view).trimEnd());
  if (!campFixExplained(view)) fixWhyAsked = false;
  const report = !atCamp ? "" : fixWhyAsked && view.fixReason ? `Fix: ${view.fixReason}` : view.fixReport ?? "";
  if (fixReportLine.textContent !== report) fixReportLine.textContent = report;
  fixPartyButton.hidden = !campFixOffered(view) && !campFixExplained(view) && !partyFix;
  fixPartyButton.classList.toggle("unavailable", !campFixOffered(view) && !partyFix);
  if (fixPartyButton.hidden) return;
  // After Exit, with one text cell between, in the native menu and shortcut colors.
  const last = view.text.reduce((end, glyph) => glyph[0] >= 960 && glyph[1] > 32 && glyph[0] > end[0] ? glyph : end, [959]);
  fixPartyButton.style.left = `${(last[0] - 960 + 2) * 2.5}%`;
  if (last[2] !== undefined) fixPartyButton.style.color = `rgb(${state.textColors[last[2]].join(",")})`;
  fixPartyButton.style.setProperty("--shortcut-color", `rgb(${state.textColors[15].join(",")})`);
}

/**
 * One Fix: the runner chooses the cures and opens the spell menu (":fix"); its Rest sets the time they
 * take and rests it, as a player would press it. The runner hands out the cures when the rest is over.
 */
async function fixParty() {
  if (partyFix || !campFixOffered()) return;
  partyFix = true;
  fixPartyButton.disabled = true;
  screen.focus({ preventScroll: true });
  try {
    const menu = () => gameMenuText().trimEnd();
    if (!await sendToGameInTurn(":fix") || !/Cast Memorize Scribe Display Rest Exit$/.test(menu())) return;
    if (!await sendToGameInTurn("r") || !/Rest\s+daYs Hours Mins\s+Inc Dec\s+Exit$/.test(menu())) return;
    if (!await sendToGameInTurn("r")) return;
    // The rest plays out on the Rest menu, minute by minute; wait until the game has left it.
    const resting = /Rest\s+daYs Hours Mins\s+Inc Dec\s+Exit$/;
    while (!state.stopped && (resting.test(menu()) || !state.ready)) await waitForGamePoll();
    // Back on the spell menu the rest ran its course: Exit to the Camp menu, which shows the party healed.
    if (/Cast Memorize Scribe Display Rest Exit$/.test(menu())) await sendToGameInTurn("e");
  } finally {
    partyFix = undefined;
    fixPartyButton.disabled = false;
    renderFixParty(state);
  }
}
fixPartyButton.addEventListener("click", () => { if (campFixOffered()) void fixParty(); else if (campFixExplained()) explainFix(); });

async function saveGame() {
  if (document.querySelector("dialog[open]")) return;
  if (!state.journal && /(?:Area )?Cast View Encamp Search Look\s*$/i.test(gameMenuText())) {
    await sendToGameInTurn("e");
  }
  if (!state.journal && /Camp: Save View Magic Rest Alter Exit\s*$/i.test(gameMenuText())) {
    await sendToGameInTurn("s");
  } else if (!/Save Which Game:/i.test(gameMenuText())) {
    window.alert("You can save when the party can encamp.");
  }
}

let loadRequested = sessionStorage.getItem("por-load-on-start") === "1";
sessionStorage.removeItem("por-load-on-start");

function restartGame(load = false) {
  if (document.querySelector("dialog[open]") || !document.querySelector("#storage-status").hidden) return;
  if (originalFilesNeedConfirmation() && !window.confirm(load
    ? "Leave this game and load a save? Unsaved progress will be lost."
    : "Restart the game? Unsaved progress will be lost.")) return;
  if (load) sessionStorage.setItem("por-load-on-start", "1");
  location.reload();
}
function loadGame() {
  if (document.querySelector("dialog[open]") || /Load Which Game:/i.test(gameMenuText())) return;
  if (/Load Saved Game/i.test(gameMenuText()) || state.scene === "scene:title") loadRequested = true;
  else restartGame(true);
}
async function advanceLoadRequest() {
  if (!loadRequested || !state.ready || posting || state.stopped || renderingSequence !== undefined ||
      animationFrame || codeWheelTool() || !bootWheel.hidden || document.querySelector("dialog[open]")) return;
  if (/Load Saved Game/i.test(gameMenuText())) {
    if (await send("l")) loadRequested = false;
  } else if (state.scene === "scene:title" && !publisherSplashUp()) {
    await send("enter");
  }
}

window.porShell = { saveGame, loadGame, restartGame, settings: toggleSettings, journal: toggleJournal, map: toggleAutomap, originalFilesNeedConfirmation };

// "Use my original files" (#74). Only a release offers it: the server answers /original-files when the
// launcher names the setting's file. The launcher reads the setting when the game starts, so a change
// takes effect at the next start, and the page says so.
const releaseNames = { "1.3": "version 1.3", first: "the first release" };
function describeOriginalFiles({ inUse, path, problem, picker, remembered }) {
  const now = !inUse ? "Not in use: the game runs from its own data, and the Classic display is not available."
    : inUse.release === "1.3" ? `In use: ${inUse.folder} (version 1.3). The Classic display is available (F10).`
    : `In use: ${inUse.folder} (the first release). The Classic display is available (F10), with its pictures; the game is version 1.3.`;
  const next = problem ? ` The setting cannot be used (${problem}).`
    : picker ? "" : (path ?? null) !== (inUse?.folder ?? null) ? (path ? ` From the next start: ${path}.` : " From the next start: none.") : "";
  originalFiles.status.textContent = now + next;
  originalFiles.restore.hidden = !remembered;
  originalFiles.stop.hidden = picker ? !inUse && !remembered : !path;
  if (!originalFiles.path.value) originalFiles.path.value = path ?? "";
}
let originalFilesState;
async function syncOriginalFiles() {
  const response = await gameFetch("/original-files");
  const setting = response.ok ? await response.json() : undefined;
  if (!setting) return;
  originalFilesState = setting;
  originalFiles.path.placeholder = setting.example ?? "";
  // The browser build has the player pick the folder (#226): there is no path to type.
  if (setting.picker) {
    originalFiles.path.closest("p").hidden = true;
    originalFiles.use.textContent = "Choose";
  }
  describeOriginalFiles(setting);
  originalFiles.panel.hidden = false;
}
const refreshOriginalFiles = () => { void syncOriginalFiles().catch(() => {}); };
refreshOriginalFiles();
window.addEventListener("por-original-files-changed", refreshOriginalFiles);
async function chooseOriginalFiles(selection) {
  originalFiles.use.disabled = originalFiles.restore.disabled = originalFiles.stop.disabled = true;
  originalFiles.message.textContent = selection.path === null ? "" : "Checking the folder…";
  try {
    const response = await gameFetch("/original-files", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(selection),
    });
    const reply = await response.json().catch(() => ({}));
    if (reply.cancelled) { originalFiles.message.textContent = ""; return; }
    if (response.ok && reply.started) {
      // The browser build starts the game again with the folder chosen, from its title.
      originalFilesState = { ...originalFilesState, inUse: reply.path ? { folder: reply.path, release: reply.release } : null, problem: null, remembered: null };
      describeOriginalFiles(originalFilesState);
      originalFiles.message.textContent = reply.path
        ? `In use: ${reply.path} (${releaseNames[reply.release]}). The game started again with them.`
        : "No original files: the game started again from its own data, without the Classic display.";
      return;
    }
    if (!response.ok) {
      originalFiles.message.textContent = `Not saved: ${reply.problem ?? `the game answered ${response.status}`}.`;
      return;
    }
    originalFilesState = { ...originalFilesState, path: reply.path, problem: null };
    describeOriginalFiles(originalFilesState);
    if (reply.path) originalFiles.path.value = reply.path;
    originalFiles.message.textContent = reply.path
      ? `Saved: ${reply.path} (${releaseNames[reply.release]}). It takes effect the next time the game starts: close the game and start it again.`
      : "Saved: no original files. From the next start the game runs from its own data, without the Classic display.";
  } catch (error) {
    originalFiles.message.textContent = `Not saved: ${error.message}.`;
  } finally {
    originalFiles.use.disabled = originalFiles.restore.disabled = originalFiles.stop.disabled = false;
  }
}
let originalFilesChange;
function requestOriginalFiles(selection) {
  if (!originalFiles.restart.hidden) return;
  if (originalFilesState?.picker && originalFilesNeedConfirmation()) {
    originalFilesChange = selection;
    // A native message box over the game's text window: "Restart the game? Yes No".
    originalFiles.restart.hidden = false;
    originalFiles.cancel.focus();
  } else void chooseOriginalFiles(selection);
}
function closeOriginalFilesRestart() {
  originalFiles.restart.hidden = true;
  originalFilesChange = undefined;
}
function confirmOriginalFilesRestart() {
  const selection = originalFilesChange;
  if (!selection) return;
  closeOriginalFilesRestart();
  // Open the folder picker from this key or click so it has a user gesture.
  void chooseOriginalFiles(selection);
}
originalFiles.cancel.addEventListener("click", closeOriginalFilesRestart);
originalFiles.proceed.addEventListener("click", confirmOriginalFilesRestart);
/** Keys for the restart message box, as the game's own Yes/No prompts take them. True when handled. */
function originalFilesRestartKey(event) {
  if (originalFiles.restart.hidden) return false;
  const key = event.key.toLowerCase();
  if (key === "y") confirmOriginalFilesRestart();
  else if (key === "n" || key === "escape") closeOriginalFilesRestart();
  else if (key.startsWith("arrow") || key === "tab") {
    // Like the modal dialog it replaces, focus stays on Yes and No.
    (document.activeElement === originalFiles.proceed ? originalFiles.cancel : originalFiles.proceed).focus();
  } else if ((key === "enter" || key === " ") && originalFiles.restart.contains(document.activeElement)) return true;
  event.preventDefault();
  return true;
}
// While a message box is up, the pointer answers only the box, as with the modal dialogs these replaced.
for (const type of ["pointerdown", "mousedown", "click"]) {
  document.addEventListener(type, (event) => {
    const box = document.querySelector(".message-box:not([hidden])");
    if (!box || box.contains(event.target)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
}
originalFiles.use.addEventListener("click", () => {
  if (originalFilesState?.picker) { requestOriginalFiles({ pick: true }); return; }
  const path = originalFiles.path.value.trim();
  if (path) requestOriginalFiles({ path });
  else originalFiles.message.textContent = "Name the folder first.";
});
originalFiles.path.addEventListener("keydown", (event) => {
  if (event.key === "Enter") originalFiles.use.click();
});
originalFiles.restore.addEventListener("click", () => requestOriginalFiles({ restore: true }));
originalFiles.stop.addEventListener("click", () => requestOriginalFiles({ path: null }));
// Autosaves (#402 stage 3): off until the player turns them on; the setting rides on each key.
const autosaveControl = document.querySelector("#autosave");
try { autosaveControl.checked = localStorage.getItem("por.autosave.v1") === "on"; } catch {}
autosaveControl.addEventListener("input", () => {
  try { localStorage.setItem("por.autosave.v1", autosaveControl.checked ? "on" : "off"); } catch {}
});
for (const key of ["hardware", "master", "effects", "narration", "muted"]) {
  audioControls[key].addEventListener("input", () => {
    audioPreferences = { ...audioPreferences, [key]: key === "muted"
      ? audioControls[key].checked : key === "hardware" ? audioControls[key].value : Number(audioControls[key].value) };
    if (key === "hardware") {
      stopEffect();
      titleCueStarted = false;
      playTitleCue();
    }
    saveAudioPreferences();
  });
}

function finishAnimation() {
  clearTimeout(animationTimer);
  animationTimer = undefined;
  advanceAnimation = undefined;
  animationFrame = undefined;
  narrationHeldClip = undefined;
  animationQueue = [];
}

// The narration playback log: what the page was told to narrate and what the audio element then
// did. It observes only and never changes what plays. window.porNarrationPlayback() returns it
// to the Chrome checks. docs/NARRATION-QA.md describes the fields.
const narrationPlayback = [];
const voiceLines = new WeakMap();
const soundingVoices = new Map();
let shownArtwork = null;
const playbackSeconds = () => Math.round(performance.now()) / 1000;
function logNarrationQueued(narration, expectedArt, caption) {
  const entry = { id: narration.id, unitId: narration.unitId, ...(narration.variantId ? { variantId: narration.variantId } : {}),
    asset: narration.asset, expectedArt, caption, queuedAt: playbackSeconds(), queuedFrame: state.sequence,
    ...(narration.captionSelection ? { captionSelection: narration.captionSelection } : {}),
    // Lines sounding or waiting when this one was queued: it has to wait its turn behind them.
    ...(currentVoice || blockedVoice || narrationQueue.length ? { ahead: narrationQueue.length + (currentVoice || blockedVoice ? 1 : 0) } : {}),
    // A recording from voices.json is speaking: the page matched it to the text this narration reads.
    ...(currentVoice && currentVoice.dataset.queuedNarration !== "true" ? { behindVoiceLine: currentVoice.getAttribute("src") } : {}) };
  narrationPlayback.push(entry);
  if (narrationPlayback.length > 2048) narrationPlayback.shift();
  return entry;
}
function closeNarrationLog(entry, outcome, reason, voice) {
  if (!entry || entry.outcome) return;
  Object.assign(entry, { outcome, ...(reason ? { reason } : {}), endedAt: playbackSeconds(), endFrame: state.sequence,
    ...(voice ? { position: voice.currentTime } : {}), artAtEnd: shownArtwork });
}
function logVoice(voice, line) {
  const entry = line.log;
  voiceLines.set(voice, line);
  voice.addEventListener("playing", () => {
    // A cancelled request can still have a media event waiting to dispatch.
    if (voice !== currentVoice || entry?.outcome) return;
    const others = [...soundingVoices].filter(([other]) => other !== voice && !other.paused && !other.ended);
    soundingVoices.set(voice, entry);
    for (const [, other] of others) if (other && !other.outcome) other.talkedOverBy = entry?.id ?? "a voice line";
    if (!entry || entry.startedAt !== undefined) return;
    if (entry.unitId === "party-setup") {
      partyGuidePlayed = true;
      try { localStorage.setItem(partyGuideKey, "1"); } catch {}
    }
    Object.assign(entry, { startedAt: playbackSeconds(), startFrame: state.sequence, duration: voice.duration,
      artAtStart: shownArtwork, artSeen: [shownArtwork], artTimes: [0] });
    if (others.length) entry.startedOver = others.map(([, other]) => other?.id ?? "a voice line");
  });
  voice.addEventListener("pause", () => {
    if (entry && !entry.outcome && !voice.ended) entry.pauses = (entry.pauses ?? 0) + 1;
  });
  voice.addEventListener("ended", () => { soundingVoices.delete(voice); closeNarrationLog(entry, "ended", undefined, voice); });
  voice.addEventListener("error", () => { soundingVoices.delete(voice); closeNarrationLog(entry, "stopped", "load error", voice); });
}
function logVoiceStopped(voice, blocked, queued, reason) {
  const playing = voice && voiceLines.get(voice)?.log;
  if (voice) soundingVoices.delete(voice);
  if (playing) closeNarrationLog(playing, playing.startedAt === undefined ? "never-started" : "stopped",
    playing.startedAt === undefined ? `${reason}, before the recording had loaded` : reason, voice);
  closeNarrationLog(blocked?.log, "never-started", `play() was refused (${blocked?.log?.refused}), then ${reason}`);
  for (const line of queued) {
    if (playing && line.log && !line.log.outcome) line.log.behind = playing.id;
    closeNarrationLog(line.log, "never-started", `queue cleared: ${reason}`);
  }
}
function logShownArtwork(key) {
  shownArtwork = key;
  for (const [voice, entry] of soundingVoices) {
    if (entry && !entry.outcome && !voice.paused && entry.artSeen.at(-1) !== key && entry.artSeen.length < 16) {
      entry.artSeen.push(key);
      entry.artTimes.push(Math.round((playbackSeconds() - entry.startedAt) * 1000) / 1000);
    }
  }
}
window.porNarrationPlayback = () => ({ at: playbackSeconds(), frame: state.sequence, queued: narrationQueue.length,
  sounding: [...soundingVoices.keys()].filter(voice => !voice.paused && !voice.ended).length,
  lines: narrationPlayback.map(entry => entry.outcome ? entry
    : { ...entry, position: [...soundingVoices].find(([, sounding]) => sounding === entry)?.[0].currentTime }) });

function stopVoice(clearNarrationQueue = true, reason = "replaced") {
  logVoiceStopped(currentVoice, blockedVoice, clearNarrationQueue ? narrationQueue : [], reason);
  if (currentVoice) currentVoice.pause();
  currentVoice = undefined;
  blockedVoice = undefined;
  visibilityPausedVoice = undefined;
  if (clearNarrationQueue) narrationQueue = [];
}

function beginVoice(line) {
  if (!enhanced) return;
  const voice = new Audio(line.url ?? `/voice/${line.file}`);
  voice.preload = "auto";
  voice.dataset.voiceType = line.type;
  if (line.queuedNarration) voice.dataset.queuedNarration = "true";
  voice.volume = audioPreferences.muted ? 0 : audioPreferences.master * audioPreferences.narration;
  currentVoice = voice;
  logVoice(voice, line);
  const finish = () => {
    if (currentVoice !== voice) return;
    currentVoice = undefined;
    visibilityPausedVoice = undefined;
    playNextNarration();
  };
  voice.addEventListener("ended", finish, { once: true });
  voice.addEventListener("error", finish, { once: true });
  voice.play().catch((error) => {
    if (line.log && !line.log.outcome) line.log.refused = error?.name ?? "refused";
    if (currentVoice !== voice) return;
    currentVoice = undefined;
    blockedVoice = line;
  });
}

function playVoice(line) {
  stopVoice(true, "a voice line replaced it");
  beginVoice(line);
}

function sameNarrationCue(cue) {
  return cue.frame === paintedNarrationCue?.frame && cue.artwork === paintedNarrationCue?.artwork;
}

function retireUnstartedNarration() {
  const reason = narrationKey ? `key ${narrationKey}: picture advanced before narration started`
    : "picture advanced before narration started";
  function stillVisible(line) {
    if (!line.cue || sameNarrationCue(line.cue)) return true;
    closeNarrationLog(line.log, "never-started", reason);
    return false;
  }
  narrationQueue = narrationQueue.filter(stillVisible);
  if (blockedVoice && !stillVisible(blockedVoice)) blockedVoice = undefined;
  const voice = currentVoice;
  const requested = voice && voiceLines.get(voice);
  if (requested?.cue && requested.log.startedAt === undefined && !sameNarrationCue(requested.cue)) {
    stopVoice(false, reason);
    // Abort a pending fetch or decode as well as pausing the audio element.
    voice.removeAttribute("src");
    voice.load();
  }
}

function playNextNarration() {
  if (!enhanced || currentVoice || blockedVoice || paintedNarrationView !== (animationFrame ?? state)) return;
  const line = narrationQueue.shift();
  if (line) beginVoice(line);
}

function enqueueNarration(narration, expectedArt, caption) {
  const log = logNarrationQueued(narration, expectedArt, caption);
  narrationQueue.push({ type: "narration", queuedNarration: true, log,
    cue: paintedNarrationCue, url: `/narration/${encodeURIComponent(narration.asset)}` });
  playNextNarration();
  return log;
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    if (currentEffect && !currentEffect.paused) {
      currentEffect.pause();
      visibilityPausedEffect = currentEffect;
    }
    if (currentVoice && !currentVoice.paused) {
      currentVoice.pause();
      visibilityPausedVoice = currentVoice;
    }
    return;
  }
  if (visibilityPausedEffect && visibilityPausedEffect === currentEffect) {
    const effect = visibilityPausedEffect;
    visibilityPausedEffect = undefined;
    effect.play().catch(() => {});
  }
  if (enhanced && visibilityPausedVoice && visibilityPausedVoice === currentVoice) {
    const voice = visibilityPausedVoice;
    visibilityPausedVoice = undefined;
    voice.play().catch(() => {});
  }
});

function playPendingVoice() {
  if (lastTextId === null) lastTextId = state.textId ?? 0;
  for (const message of state.messages ?? []) {
    if (message.id <= lastTextId) continue;
    lastTextId = message.id;
    const normalized = message.message.replace(/\s+/g, " ").toUpperCase();
    const line = voiceManifest.lines.find((candidate) => candidate.match && normalized.includes(candidate.match));
    if (line) playVoice(line);
  }
  if (enhanced && state.scene && !narratedScenes.has(state.scene)) {
    const line = voiceManifest.lines.find((candidate) => candidate.scene === state.scene);
    if (line) { narratedScenes.add(state.scene); playVoice(line); }
  }
}

function presentPartyGuide(view) {
  const line = voiceManifest.lines.find(line => line.menu === "party-setup");
  const visible = enhanced && !view.scene && line && /Add Character to Party/i.test(gameMenuText(view));
  partyGuide.hidden = !visible;
  if (!visible) {
    partyGuideRequested = false;
    return;
  }
  partyGuide.textContent = line.subtitle;
  if (partyGuidePlayed || partyGuideRequested || audioPreferences.muted ||
      !audioPreferences.master || !audioPreferences.narration) return;
  partyGuideRequested = true;
  const log = logNarrationQueued({ id: line.id, unitId: line.menu, asset: line.file }, null, line.subtitle);
  narrationQueue.push({ ...line, queuedNarration: true, cue: paintedNarrationCue, log });
}

// A power or Add attempt returns its response on just the action frame. A redraw,
// including an F10 switch, must not make that same response speak again.
function presentClassResponse(view) {
  const caption = view.paladinMessage ?? view.partyRefusal;
  if (!caption || narratedClassResponses.has(view)) return;
  const line = voiceManifest.lines.find(line => line.classResponse && caption.endsWith(line.classResponse));
  if (!line) return;
  narratedClassResponses.add(view);
  if (!enhanced || audioPreferences.muted || !audioPreferences.master || !audioPreferences.narration) return;
  const log = logNarrationQueued({ id: view.sequence, unitId: line.id, asset: line.file }, null, caption);
  narrationQueue.push({ ...line, queuedNarration: true, cue: paintedNarrationCue, log });
}

function presentNarration(view, expectedArt) {
  paintedNarrationView = view;
  // The same native picture can arrive at a new sequence after an ignored key.
  paintedNarrationCue = { frame: view.frame, artwork: shownArtwork };
  retireUnstartedNarration();
  presentPartyGuide(view);
  presentClassResponse(view);
  if (view.narrations?.length && !narratedViews.has(view)) {
    const entries = [];
    narratedViews.set(view, entries);
    if (enhanced) {
      const cells = Array(360).fill(" ");
      for (const [cell, character] of view.text ?? []) {
        if (cell >= 640 && cell < 1000) cells[cell - 640] = String.fromCharCode(character);
      }
      const caption = cells.join("").replace(/\s+/g, " ").trim();
      for (const narration of view.narrations) {
        if (narration.id > (initialNarrationId ?? 0)) entries.push(enqueueNarration(narration, expectedArt, caption));
      }
    }
  }
  playNextNarration();
}

function narrationHoldsView(view) {
  if (!enhanced || blockedVoice || !view?.narrations?.length) return false;
  const entries = narratedViews.get(view);
  // Automatic advancement may be due before the view has finished decoding.
  return entries ? entries.some(entry => !entry.outcome)
    : view.narrations.some(narration => narration.id > (initialNarrationId ?? 0));
}

// The Classic title (#152). The game's title loop only looks at the keyboard, runs five seconds by the
// DOS clock and flashes its lightning (palette clips Classic holds as long as the game pauses) every
// second or two. While no key is given the page lets it go on: the runner runs a million instructions
// a poll, some 6,800 passes of the loop, which the DOS clock counts as about a third of a second under
// DOSBox, so the page asks that often and the title ends by its own clock, as on DOS. Enhanced shows
// its own title, which waits for a key.
const titlePollMs = 330;
let titlePollTimer;
function scheduleTitlePoll() {
  if (titlePollTimer !== undefined) return;
  const sequence = state.sequence;
  titlePollTimer = setTimeout(() => {
    titlePollTimer = undefined;
    if (enhanced || !state.titlePolling || state.sequence !== sequence || !state.ready || posting || animationFrame ||
      state.journal || codeWheelTool() || !bootWheel.hidden || document.querySelector("dialog[open]")) {
      if (!enhanced && state.titlePolling) scheduleTitlePoll();
      return;
    }
    void send(":travel-poll");
  }, titlePollMs);
}

// When the last batch of an animation the game plays by itself arrived, or the key that began it was sent.
let selfPlayingBatchAt;
/** The clips each mode can show, including Classic palette holds and Enhanced illustrations. */
function presentedClips() {
  const frames = state.animation ?? [];
  return frames.filter(frame => enhanced ? !frame.classicOnly : !frame.enhancedOnly);
}
function playAnimation(continues = false) {
  let frames = presentedClips();
  if (state.presentationPolling || continues) {
    // The runner draws such an animation several times slower than the original showed it (its DOS
    // clock moves one hundredth per reading). The page asks for the next batch at once, so the time
    // this batch took to arrive is what drawing it cost. Each batch is spread over the time the next
    // one will take, which the frame names by its size, up to 0.9 s a picture, so the poses keep
    // moving while it is drawn, rather than playing at once and then holding for seconds (#125). The
    // game's own timing is untouched.
    const now = performance.now();
    const next = typeof state.presentationPolling === "number" ? state.presentationPolling : frames.length;
    const perPicture = frames.length ? (now - (selfPlayingBatchAt ?? now)) / frames.length : 0;
    // Poses cost the runner unevenly (each is drawn as many times as the original holds it), so a batch
    // can take half as long again as the last one foretold: spreading by that much more keeps the
    // pictures running into the next batch, at the cost of a slower animation, never a stop.
    const spread = frames.length ? Math.min(900, 1.5 * perPicture * next / frames.length) : 0;
    selfPlayingBatchAt = state.presentationPolling ? now : undefined;
    if (state.presentationPolling) {
      frames = frames.map(frame => ({ ...frame, gameMs: frame.durationMs ?? 120, durationMs: Math.max(frame.durationMs ?? 120, spread) }));
    } else {
      // The game has gone on to its next prompt (the castle departure): the poses still to come play
      // at the original's pace, and all within a second, so the next picture is not kept waiting
      // behind them (#125).
      const rest = [...animationQueue, ...frames.map(frame => ({ ...frame, gameMs: frame.durationMs ?? 120 }))];
      const total = rest.reduce((sum, frame) => sum + (frame.gameMs ?? frame.durationMs ?? 120), 0);
      const scale = Math.min(1, 1000 / Math.max(total, 1));
      for (const frame of rest) frame.durationMs = Math.max(16, (frame.gameMs ?? frame.durationMs ?? 120) * scale);
      animationQueue.length = 0;
      frames = rest;
    }
  }
  // The game's next batch of an animation it plays by itself (#121) follows the clips still playing,
  // so the pictures run on while the game draws the batch after (#125).
  if (continues && advanceAnimation) {
    animationQueue.push(...frames);
    return;
  }
  finishAnimation();
  if (!frames.length) {
    void showScreen();
    return;
  }
  animationQueue = [...frames];
  advanceAnimation = () => {
    animationFrame = animationQueue.shift();
    if (!animationFrame) finishAnimation();
    void showScreen();
  };
  advanceAnimation();
}

// Enhanced holds each picture of an approaching encounter at least this long. On 1990 hardware the
// drawing itself took visible time; the port draws at once, and at game speed 1 the scripted pause
// is 225 ms, too quick to take in (#129). Classic keeps the original's pause exactly.
const enhancedApproachMs = 800;
const decodedArtImages = new Map();
const failedOverlandTerrain = new WeakSet();
function decodedArtImage(id) {
  let image = decodedArtImages.get(id);
  if (!image) {
    const tile = new Image();
    tile.src = `/art/${id}`;
    image = tile.decode().then(() => tile).catch(error => {
      decodedArtImages.delete(id);
      throw new Error(`Could not decode ${id}`, { cause: error });
    });
    decodedArtImages.set(id, image);
  }
  return image;
}

function holdAnimationFrame(view) {
  if (view !== animationFrame || animationTimer !== undefined || !advanceAnimation || narrationHeldClip === view) return;
  const ms = view.durationMs ?? 120;
  animationTimer = setTimeout(() => {
    animationTimer = undefined;
    if (narrationHoldsView(view)) narrationHeldClip = view;
    else advanceAnimation?.();
  }, enhanced && view.approach ? Math.max(enhancedApproachMs, ms) : ms);
}

// The shipped game has no original pictures, so it has no Classic switch. The player's own original
// files make Classic available (ROADMAP.md, "The release shape").
// The game always starts in Enhanced (the owner, 2026-11-22). With the player's own files the switch
// to Classic is there; without them it is hidden. The checks open the page with ?display=classic to
// start where they were written to start.
const startInClassic = new URLSearchParams(location.search).get("display") === "classic";
let classicAvailable;
function settlePresentation() {
  const available = state.classicAvailable;
  if (available === undefined || available === classicAvailable) return;
  const first = classicAvailable === undefined;
  classicAvailable = available;
  presentation.hidden = !available;
  if (!enhanced && (!available || (first && !startInClassic))) togglePresentation();
}

function togglePresentation() {
  if (enhanced && state.classicAvailable === false) return;
  enhanced = !enhanced;
  if (!enhanced) characterMaximization?.abort();
  if (!enhanced) activeTravel = undefined;
  if (!enhanced) endPublisherSplash();
  document.documentElement.dataset.presentation = enhanced ? "enhanced" : "classic";
  presentation.setAttribute("aria-pressed", String(enhanced));
  // Refresh an open native picker immediately, before its next Enter or click.
  if (state.classPickerOpen || state.spellInspectionAvailable) void sendToGameInTurn(":presentation", () => state.classPickerOpen || state.spellInspectionAvailable);
  mapToggle.hidden = !enhanced;
  renderTravelMap();
  journalToggle.hidden = !enhanced;
  showTouchKeys();
  document.querySelector("#bestiary").hidden = !enhanced;
  if (!enhanced && !automap.hidden) toggleAutomap();
  if (!enhanced) stopVoice(true, "switched to Classic");
  if (!enhanced && enhancedScorePlaying) stopEffect();
  playTitleCue();
  if (animationFrame) {
    // Let the new presentation finish decoding before timing the frame again.
    clearTimeout(animationTimer);
    animationTimer = undefined;
    narrationHeldClip = undefined;
  }
  showScreen();
  renderCodeWheel();
  playPendingVoice();
}

function explorationSurface(view) {
  if (view.art || view.portrait || view.classicPortrait || view.characterSheet ||
    view.combatArt?.length || view.battleTiles?.length || view.battleProps?.length) return;
  if (view.overlandMap) return { materialId: "overland" };
  if (!view.perspective || view.areaView) return;
  if (view.scenery) return view.scenery;
  // Some old title/tour handoffs report position before the draw hook fires.
  const pose = view.exploration;
  if (pose?.area === 0 && [pose.cameraX, pose.cameraY].every(value => Number.isInteger(value) && value >= 0 && value < 16)) {
    return { materialId: "phlan", x: pose.cameraX, y: pose.cameraY, facing: pose.facing };
  }
}

travelArt.addEventListener("load", () => {
  travelArtReady = true;
  renderTravelMap();
});
travelArt.setAttribute("href", "/atlas/phlan-region-concept-v2-geography.png");

function renderTravelMap(view = animationFrame ?? state) {
  const overland = enhanced && view.overlandMap && !view.journal && !view.classicPortrait && !view.combatArt?.length;
  // Only the native travel menu offers destinations. Encounters and dialogue
  // need their own art and the game's text panel, including during a route.
  const picker = overland && view.travel && !view.encounter?.length && !animationFrame &&
    !view.portrait && !view.scene && !view.art;
  if (!overland) travelMapDismissed = false;
  const visible = Boolean(picker && travelArtReady && !travelMapDismissed);
  if (visible !== travelExpanded) setTravelExpanded(visible, false);
  travelMap.hidden = !visible;
  const routes = visible && !activeTravel && state.ready && !state.stopped ? view.travel.routes : {};
  for (const landmark of travelLandmarks) {
    const enabled = Boolean(phlanApproaches.hidden && routes[landmark.dataset.destination]);
    landmark.setAttribute("aria-disabled", String(!enabled));
    landmark.setAttribute("tabindex", enabled ? "0" : "-1");
  }
  for (const button of approachButtons) button.disabled = !routes[button.dataset.approach];
  choosePhlan.disabled = phlanLandmark.getAttribute("aria-disabled") !== "false";
  if (chosenApproach?.disabled) highlightApproach(undefined);
  chooseApproach.disabled = !chosenApproach;
}

function setTravelExpanded(expanded, focus = true) {
  travelExpanded = expanded;
  if (!expanded) setPhlanApproaches(false);
  travelMap.classList.toggle("expanded", expanded);
  mapToggle.setAttribute("aria-expanded", String(expanded));
  if (focus) (expanded ? closeTravelMap : screen).focus({ preventScroll: true });
}

/** Phlan's list takes the painting's place in the frame, with its own native command line. */
function setPhlanApproaches(open) {
  phlanApproaches.hidden = !open;
  phlanLandmark.setAttribute("aria-expanded", String(open));
  travelPainting.classList.toggle("covered", open);
  choosePhlan.hidden = open;
  for (const command of [chooseApproach, phlanMore, closePhlanList]) command.hidden = !open;
  if (!open) setPhlanMore(false);
  highlightApproach(undefined);
}

/** The highlighted destination, as the game's menus highlight their current line. */
function highlightApproach(button) {
  chosenApproach?.removeAttribute("aria-current");
  chosenApproach = button;
  button?.setAttribute("aria-current", "true");
  chooseApproach.disabled = !button || button.disabled;
}

/** More: the entrances and ferry docks, as the old disclosure held them. */
function setPhlanMore(open) {
  phlanMoreOptions.hidden = !open;
  phlanMore.setAttribute("aria-expanded", String(open));
}

/** Up and Down move through the listed destinations that have a route, as the game's menus do. */
function stepApproach(step) {
  const shown = approachButtons.filter(button => !button.disabled && button.getClientRects().length);
  if (!shown.length) return;
  const index = shown.indexOf(chosenApproach);
  const next = shown[index < 0 ? (step > 0 ? 0 : shown.length - 1) : (index + step + shown.length) % shown.length];
  next.focus({ preventScroll: true });
  highlightApproach(next);
  next.scrollIntoView({ block: "nearest" });
}

function closePhlanApproaches() {
  setPhlanApproaches(false);
  renderTravelMap();
  phlanLandmark.focus({ preventScroll: true });
}

function selectTravel(destination, label) {
  if (!state.travel?.routes[destination] || activeTravel || posting || !state.ready || state.stopped) return;
  resumeBlockedAudio();
  activeTravel = { destination, label };
  setPhlanApproaches(false);
  renderTravelMap();
  followTravel();
}

for (const landmark of travelLandmarks) {
  const activate = () => {
    if (landmark.getAttribute("aria-disabled") !== "false") return;
    if (landmark === phlanLandmark) {
      setTravelExpanded(true);
      setPhlanApproaches(true);
      renderTravelMap();
      stepApproach(1);
    } else {
      selectTravel(landmark.dataset.destination, landmark.getAttribute("aria-label"));
    }
  };
  landmark.addEventListener("click", activate);
  landmark.addEventListener("keydown", event => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    event.stopPropagation();
    activate();
  });
}
for (const button of approachButtons) {
  button.addEventListener("click", () => selectTravel(button.dataset.approach, button.textContent));
  button.addEventListener("focus", () => highlightApproach(button));
  // The pointer moves focus with the highlight, so Enter always travels where the highlight is.
  button.addEventListener("pointerenter", () => {
    if (button.disabled) return;
    button.focus({ preventScroll: true });
    highlightApproach(button);
  });
}
choosePhlan.addEventListener("click", () => phlanLandmark.dispatchEvent(new MouseEvent("click")));
// Choose travels to the highlighted destination; the pointer leaves the highlight where it was.
chooseApproach.addEventListener("mousedown", event => event.preventDefault());
chooseApproach.addEventListener("click", () => chosenApproach?.click());
phlanMore.addEventListener("click", () => {
  setPhlanMore(phlanMoreOptions.hidden);
  // Collapsing More never leaves the highlight on a destination it just hid.
  if (phlanMoreOptions.hidden && phlanMoreOptions.contains(chosenApproach)) highlightApproach(undefined);
  const first = phlanMoreOptions.hidden ? chosenApproach : phlanMoreOptions.querySelector("button:not(:disabled)");
  if (first) highlightApproach(first);
  if (first) first.focus({ preventScroll: true });
  else if (phlanMoreOptions.hidden) stepApproach(1);
  if (!chosenApproach) phlanMore.focus({ preventScroll: true });
});

function turnToward(facing, direction) {
  return (direction - facing + 8) % 8 === 6 ? -2 : 2;
}

function ferryStep(route) {
  const atHarbor = route.ferry === "quay" && route.atHarbor && route.quayPose === "11,0";
  if (route.ferry === "harbor" || (atHarbor && state.sokalPrompt)) {
    if (state.sokalPrompt === "fare") {
      route.ferry = "payer";
      return "s";
    }
    if (state.sokalPrompt === "directions") {
      route.ferry = "ticket";
      return "enter";
    }
    return;
  }
  if (route.ferry === "landing") return;
  // The native script can begin boarding on the final step or after Enter.
  if (route.quayPose === "15,2" && state.sokalPrompt === "boarding") {
    route.ferry = "landing";
    route.handoffBudget = 3;
    return "enter";
  }
  if (route.ferry === "boarding") return;

  const quay = state.sokalQuay;
  if (!quay || quay.ticket === "other" || (route.ferry !== "quay" && quay.ticket !== "sokal") ||
    route.quayPose !== `${quay.x},${quay.facing}`) return;
  const { x, facing, ticket } = quay;
  const east = ticket === "sokal";
  if (east && x === 15 && facing === 2) {
    route.ferry = "boarding";
    return "enter";
  }
  const direction = east ? 2 : x === 11 ? 0 : 6;
  if (facing !== direction) {
    const turn = turnToward(facing, direction);
    route.quayPose = `${x},${(facing + turn + 8) % 8}`;
    return turn === 2 ? "right" : "left";
  }
  if (!east && x === 11) {
    // Facing the harbor office, a forward input sets up the native interaction.
    if (!route.atHarbor) {
      route.atHarbor = true;
      return "up";
    }
    route.ferry = "harbor";
    return "enter";
  }
  route.quayPose = `${x + (east ? 1 : -1)},${facing}`;
  return "up";
}

const podolWestEntrance = "18,0,4,6";
const roadToStojanow = { entry: podolWestEntrance, waypoints: [[4, 4], [4, 0]], exitFacing: 0 };
const harborEntrance = "0,15,1,6";
const roadFromHarbor = [[11, 1], [11, 2], [10, 2]];
const districtRoads = {
  stojanow: [roadToStojanow],
  valjevo: [roadToStojanow, { entry: "9,4,15,0", waypoints: [[4, 11], [7, 11], [7, 4], [4, 4], [4, 0]], exitFacing: 0 }],
  kutoWell: [{ entry: podolWestEntrance,
    waypoints: [[2, 4], [2, 3], [8, 3], [8, 2], [13, 2], [13, 3], [14, 3], [14, 4], [15, 4]], exitFacing: 2 }],
  slums: [{ entry: harborEntrance, waypoints: [...roadFromHarbor, [10, 3], [3, 3], [3, 4], [0, 4]], exitFacing: 6 }],
  cityHall: [{ entry: harborEntrance, waypoints: [...roadFromHarbor, [10, 3], [4, 3], [4, 4]] }],
  trainingHall: [{ entry: harborEntrance, waypoints: [...roadFromHarbor, [10, 3], [5, 3], [5, 2], [6, 2]] }],
  mendorLibrary: [{ entry: "2,0,4,6", waypoints: [[2, 4], [2, 5], [13, 5], [13, 4], [15, 4]], exitFacing: 2 }],
};

function districtStep(route) {
  if (!state.districtRoad || !state.scenery) return;
  const { mapId, x, y, facing } = state.scenery;
  if (route.roadPose !== `${mapId},${x},${y},${facing}`) return;
  const legs = districtRoads[route.destination];
  const { waypoints, exitFacing } = legs[route.leg];
  const target = waypoints[route.waypoint];
  if (target && target[0] === x && target[1] === y) {
    route.waypoint++;
  }
  if (route.waypoint === waypoints.length && exitFacing === undefined) return;
  const [targetX, targetY] = waypoints[route.waypoint] ?? [x, y];
  const dx = Math.sign(targetX - x), dy = Math.sign(targetY - y);
  const direction = dx ? (dx > 0 ? 2 : 6) : dy ? (dy > 0 ? 4 : 0) : exitFacing;
  if (facing !== direction) {
    const turn = turnToward(facing, direction);
    route.roadPose = `${mapId},${x},${y},${(facing + turn + 8) % 8}`;
    return turn === 2 ? "right" : "left";
  }
  if (route.waypoint === waypoints.length) {
    route.leg++;
    route.roadPose = legs[route.leg]?.entry;
    route.waypoint = 0;
    route.handoffBudget = 3;
  } else {
    route.roadPose = `${mapId},${x + dx},${y + dy},${facing}`;
    if (exitFacing === undefined && route.waypoint === waypoints.length - 1) route.handoffBudget = 3;
  }
  return "up";
}

function overlandStep(route) {
  const { travel } = state;
  const next = travel?.routes[route.destination];
  const here = travel && `${travel.x},${travel.y},${travel.sector}`;
  if (route.arrival && route.arrival.approach === state.phlanArrival) {
    const { key } = route.arrival;
    route.arrival = undefined;
    route.arrivalSent = true;
    route.handoffBudget = 3;
    if (route.destination === "sokal") {
      route.ferry = "quay";
      route.quayPose = "15,6";
    } else if (districtRoads[route.destination]) {
      route.roadPose = districtRoads[route.destination][0].entry;
      route.leg = 0;
      route.waypoint = 0;
    }
    return key;
  }
  if (route.arrivalSent || !next || route.expected && here !== route.expected) return;
  route.expected = `${next.x},${next.y},${next.sector}`;
  route.arrivalSent = next.key === "enter";
  route.arrival = next.arrival;
  route.handoffBudget = next.arrival || next.sector !== travel.sector ? 3 : 0;
  return next.key;
}

function waitingForFerryPayer(route) {
  return route?.ferry === "payer" && state.sokalPrompt === "payer";
}

function travelStep(route) {
  if (state.travelPolling && route.handoffBudget > 0) {
    route.handoffBudget--;
    return ":travel-poll";
  }
  if (route.ferry) return ferryStep(route);
  if (route.roadPose) return districtStep(route);
  return overlandStep(route);
}

function followTravel() {
  const route = activeTravel;
  if (!route || posting || !state.ready || state.sequence === route.sequence || renderingSequence !== undefined || animationFrame) return;
  if (waitingForFerryPayer(route)) return;
  // Story prompts, encounters, and unexpected movement return control to the player.
  const key = enhanced && !state.stopped && !state.animation?.length && travelStep(route);
  if (!key) {
    activeTravel = undefined;
    renderTravelMap();
    return;
  }
  route.sequence = state.sequence;
  void send(key).then(sent => {
    if (sent || activeTravel !== route) return;
    activeTravel = undefined;
    renderTravelMap();
  });
}

function disposeStreetViewport() {
  if (moveViewport === streetViewport) {
    moveViewport = undefined;
    moveScene = undefined;
  }
  streetViewport?.renderer.dispose();
  streetViewport = undefined;
}

function disableStreetPreview(error) {
  streetUnavailable = true;
  disposeStreetViewport();
  console.warn("WebGL exploration is unavailable", error);
}

function rendererModule() {
  return streetModule ??= import("/renderer.js");
}

async function loadStreetAtlas(materialId) {
  const [module, materials] = await Promise.all([
    rendererModule(),
    gameFetch(`/exploration-materials/${materialId}`).then(response => {
      if (!response.ok) throw new Error("Exploration materials could not be loaded");
      return response.json();
    }),
  ]);
  const atlas = await module.createExplorationAtlas(materials, art => `/art/${art.key}`, false, state.textColors);
  const layout = materials.layout ?? (materialId === "phlan" ? "phlan" : "local");
  const wallRows = Object.fromEntries(materials.wallFaces.map(({type, rows = 8}) => [type, rows]));
  return {materialId, module, atlas, walls: materials.walls, layout, wallRows};
}

function makeViewportCanvas(className, width, height) {
  const canvas = document.createElement("canvas");
  canvas.className = className;
  canvas.width = width;
  canvas.height = height;
  canvas.addEventListener("webglcontextlost", () => {
    // Resources in the lost context cannot be reused. Keep the decoded
    // materials and rebuild only the viewport that owned the context.
    if (streetViewport?.canvas === canvas) {
      if (moveViewport === streetViewport) {
        moveViewport = undefined;
        moveScene = undefined;
      }
      streetViewport = undefined;
    }
    else if (overlandViewport?.canvas === canvas) overlandViewport = undefined;
    else return;
    void showScreen();
  }, {once: true});
  return canvas;
}

function ensureStreetViewport(surface) {
  const {materialId, walls: packed} = surface;
  if (failedSurfaces.has(materialId)) return;
  if (materialId === "overland") {
    if (!overlandViewport && !overlandLoading) {
      overlandLoading = rendererModule().then(module => {
        const canvas = makeViewportCanvas("overland-viewport", 352, 352);
        overlandViewport = {canvas, renderer:module.createOverlandViewport(canvas)};
      }).catch(error => {
        failedSurfaces.add(materialId);
        console.warn(error);
      }).finally(() => {
        overlandLoading = undefined;
        void showScreen();
      });
    }
    return overlandViewport;
  }
  if (streetAtlas?.materialId !== materialId) {
    if (!streetLoading) {
      streetLoading = loadStreetAtlas(materialId).then(atlas => {
        streetAtlas = atlas;
      }).catch(error => {
        failedSurfaces.add(materialId);
        console.warn(error);
      }).finally(() => {
        streetLoading = undefined;
        void showScreen();
      });
    }
    return;
  }
  if (streetViewport?.materialId !== materialId || streetViewport.packed !== packed) {
    const canvas = streetViewport?.canvas ?? makeViewportCanvas("street-viewport", 480, 576);
    disposeStreetViewport();
    const bytes = packed && atob(packed);
    const walls = bytes ? Array.from({length:256}, (_, i) => {
      const a = bytes.charCodeAt(i), b = bytes.charCodeAt(i+256);
      return [a >> 4, a & 15, b >> 4, b & 15];
    }) : streetAtlas.walls;
    if (!walls) return;
    const renderer = streetAtlas.module.createExplorationViewport(canvas, walls, streetAtlas.atlas, streetAtlas.layout, streetAtlas.wallRows);
    streetViewport = {canvas, renderer, materialId, packed};
  }
  return streetViewport;
}


// The game still steps one square at a time. The exploration camera and the
// automap party arrow share one tween from the last pose to the new one, and
// discovered squares are painted when that step lands.
const moveDurationMs = 180;
let moveTween;
let moveFrame;
let lastMovePose;
let shownDiscoveredMaps = discoveredMaps;
let moveViewport;
let moveScene;

function shortestFacingDelta(from, to) {
  let delta = (to - from) % 8;
  if (delta > 4) delta -= 8;
  if (delta < -4) delta += 8;
  return delta;
}

function easeMove(t) {
  return t * t * (3 - 2 * t);
}

function interpolateMovePose(from, to, t) {
  const e = easeMove(Math.min(1, Math.max(0, t)));
  return {
    x: from.x + (to.x - from.x) * e,
    y: from.y + (to.y - from.y) * e,
    facing: from.facing + shortestFacingDelta(from.facing, to.facing) * e,
    roofed: to.roofed,
  };
}

function movePose(at = performance.now()) {
  if (!moveTween) return lastMovePose;
  const t = (at - moveTween.started) / moveTween.duration;
  return interpolateMovePose(moveTween.from, moveTween.to, t);
}

function sameMovePose(a, b) {
  return a && b && a.x === b.x && a.y === b.y && a.facing === b.facing && sameMoveSpace(a, b);
}

function sameMoveSpace(a, b) {
  if (a.materialId && b.materialId && a.materialId !== b.materialId) return false;
  if (a.area !== undefined && b.area !== undefined && a.area !== b.area) return false;
  if (a.mapId !== undefined && b.mapId !== undefined && a.mapId !== b.mapId) return false;
  return true;
}

function canTweenMove(from, to) {
  if (!from || !to || !sameMoveSpace(from, to)) return false;
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  const turn = Math.abs(shortestFacingDelta(from.facing, to.facing));
  // A one-square step, a bump back, or a turn. A longer teleport snaps.
  return distance <= 1.01 && (distance > 0.001 || turn > 0.001);
}

function discreteExplorationPose(view = state) {
  const scene = explorationSurface(view);
  if (scene && Number.isFinite(scene.x) && Number.isFinite(scene.y) && Number.isFinite(scene.facing)) {
    return {
      x: scene.x, y: scene.y, facing: scene.facing,
      materialId: scene.materialId, area: scene.area, mapId: scene.mapId,
      roofed: scene.roofed,
    };
  }
  const pose = view.exploration;
  if (!pose || !Number.isFinite(pose.x)) return;
  return { x: pose.x, y: pose.y, facing: pose.facing, area: pose.area, mapId: pose.mapId, roofed: pose.roofed };
}


function paintMovePose(pose) {
  if (!pose) return;
  if (moveViewport && moveScene) {
    const roofed = Boolean(pose.roofed ?? moveScene.roofed);
    moveViewport.renderer.draw({ ...moveScene, x: pose.x, y: pose.y, facing: pose.facing, roofed });
  }
  const marker = automapSvg.querySelector("path.party");
  if (marker) {
    marker.setAttribute("transform", `translate(${pose.x} ${pose.y}) rotate(${pose.facing * 45} .5 .5)`);
  }
  if (typeof window.__onMovePaint === "function") window.__onMovePaint(pose, moveTween);
}

function stopMoveFrame() {
  if (moveFrame !== undefined) {
    cancelAnimationFrame(moveFrame);
    moveFrame = undefined;
  }
}

function finishMove() {
  stopMoveFrame();
  const ended = moveTween;
  moveTween = undefined;
  shownDiscoveredMaps = discoveredMaps;
  if (ended) {
    lastMovePose = ended.to;
    paintMovePose(ended.to);
  }
  if (!automap.hidden) renderAutomap();
}

function tickMove() {
  if (!moveTween) return;
  const t = Math.min(1, (performance.now() - moveTween.started) / moveTween.duration);
  paintMovePose(interpolateMovePose(moveTween.from, moveTween.to, t));
  if (t < 1) moveFrame = requestAnimationFrame(tickMove);
  else finishMove();
}

function startMove(from, to) {
  stopMoveFrame();
  moveTween = { from, to, started: performance.now(), duration: moveDurationMs };
  lastMovePose = to;
  moveFrame = requestAnimationFrame(tickMove);
}

function syncMoveTarget(target) {
  if (!target) {
    if (moveTween) finishMove();
    return;
  }
  if (moveTween && sameMovePose(moveTween.to, target)) return;
  if (sameMovePose(lastMovePose, target) && !moveTween) return;
  if (moveTween) finishMove();
  const from = lastMovePose;
  if (from && canTweenMove(from, target)) startMove(from, target);
  else {
    lastMovePose = target;
    paintMovePose(target);
  }
}

function bindMoveView(viewport, scene) {
  moveViewport = viewport;
  moveScene = scene;
  const pose = movePose();
  if (pose) paintMovePose(pose);
  else viewport.renderer.draw(scene);
}

function discoveredCells(position, maps) {
  const map = maps[position.area];
  const floor = position.mapId === undefined ? map : map?.floors?.[position.mapId];
  return floor ?? { cells: {} };
}

function discoveredLocalMap({ area, mapId }) {
  const map = discoveredMaps[area];
  return mapId === undefined ? map : map?.floors?.[mapId];
}


// ovl29 0x0350: an open side always passes; a wall passes when its two passage bits are not 0.
const automapSides = [
  { x1: 0, y1: 0, x2: 1, y2: 0, ix: 0, iy: 1 },
  { x1: 1, y1: 0, x2: 1, y2: 1, ix: -1, iy: 0 },
  { x1: 0, y1: 1, x2: 1, y2: 1, ix: 0, iy: -1 },
  { x1: 0, y1: 0, x2: 0, y2: 1, ix: 1, iy: 0 },
];

function addAutomapSide(lines, x, y, side, walls, passage) {
  if (!walls[side]) return;
  const s = automapSides[side];
  const x1 = x + s.x1, y1 = y + s.y1, x2 = x + s.x2, y2 = y + s.y2;
  // A nonzero wall is a door when this side's passage bits are set.
  if (passage && passage[side]) {
    const dx = s.x2 - s.x1, dy = s.y2 - s.y1, jamb = 0.28;
    lines.push(`<line class="wall" x1="${x1}" y1="${y1}" x2="${x1 + dx * jamb}" y2="${y1 + dy * jamb}"/>`);
    lines.push(`<line class="wall" x1="${x2 - dx * jamb}" y1="${y2 - dy * jamb}" x2="${x2}" y2="${y2}"/>`);
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, leaf = 0.34, hinge = 0.08;
    lines.push(`<line class="door" x1="${mx}" y1="${my}" x2="${mx + s.ix * leaf}" y2="${my + s.iy * leaf}"/>`);
    lines.push(`<line class="door" x1="${mx - dx * hinge}" y1="${my - dy * hinge}" x2="${mx + dx * hinge}" y2="${my + dy * hinge}"/>`);
    return;
  }
  lines.push(`<line class="wall" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
}

function automapMarkerGlyph(kind) {
  switch (kind) {
    case "temple":
      return `<path class="marker-temple" d="M.5.78 C.5.78.16.5.16.34 C.16.2.32.14.5.34 C.68.14.84.2.84.34 C.84.5.5.78.5.78Z"/>`;
    case "shop":
      return `<circle class="marker-shop" cx=".5" cy=".5" r=".3"/><circle class="marker-shop-inner" cx=".5" cy=".5" r=".16"/>`;
    case "tavern":
      return `<rect class="marker-tavern" x=".3" y=".26" width=".38" height=".46" rx=".06"/><path class="marker-tavern" fill="none" d="M.68.32 C.86.36.86.62.68.66"/>`;
    case "training":
      return `<path class="marker-training" d="M.5.16 L.8.34 L.74.7 L.5.86 L.26.7 L.2.34Z"/>`;
    case "place":
      return `<path class="marker-place" d="M.2.8 L.2.42 L.5.16 L.8.42 L.8.8Z"/><rect class="marker-place-door" x=".4" y=".56" width=".2" height=".24"/>`;
    case "journal":
      return `<rect class="marker-journal" x=".22" y=".22" width=".56" height=".56" rx=".1"/><path class="marker-journal-lines" d="M.34.4 H.66 M.34.52 H.66 M.34.64 H.54"/>`;
    case "hazard":
      return `<path class="marker-hazard" d="M.5.16 L.86.82 L.14.82Z"/><path class="marker-hazard-bang" d="M.5.4 V.62 M.5.7 V.76"/>`;
    case "theft":
      return `<path class="marker-theft" d="M.28.7 L.28.46 C.28.3.72.3.72.46 L.72.7 C.72.8.62.86.5.86 C.38.86.28.8.28.7Z M.34.44 V.28 M.42.42 V.22 M.5.42 V.2 M.58.42 V.22 M.66.44 V.28"/>`;
    default:
      return "";
  }
}

function automapMarkerIcon(kind, x, y, index = 0, count = 1) {
  const glyph = automapMarkerGlyph(kind);
  if (!glyph) return "";
  let ox = 0, oy = 0, scale = 0.72;
  if (count > 1) {
    scale = 0.5;
    const cols = Math.min(count, 2);
    const col = index % cols;
    const row = Math.floor(index / cols);
    const rows = Math.ceil(count / cols);
    ox = (col - (cols - 1) / 2) * 0.42;
    oy = (row - (rows - 1) / 2) * 0.42;
  }
  const tx = x + 0.5 - 0.5 * scale + ox;
  const ty = y + 0.5 - 0.5 * scale + oy;
  return `<g class="map-marker" transform="translate(${tx} ${ty}) scale(${scale})">${glyph}</g>`;
}

function automapLegend() {
  const item = (x, y, glyph, label) =>
    `${glyph}<text class="legend-label" x="${x + 0.85}" y="${y + 0.7}">${label}</text>`;
  const at = (x, y, kind) =>
    `<g transform="translate(${x} ${y}) scale(0.78)">${automapMarkerGlyph(kind)}</g>`;
  return [
    `<g class="map-legend" transform="translate(0.05 16.2)">`,
    `<rect class="legend-back" x="-0.15" y="-0.12" width="16.4" height="2.45" rx="0.15"/>`,
    `<line class="wall" x1="0.15" y1="0.5" x2="1.05" y2="0.5"/>`,
    `<text class="legend-label" x="1.2" y="0.68">Wall</text>`,
    `<line class="wall" x1="2.85" y1="0.5" x2="3.08" y2="0.5"/>`,
    `<line class="wall" x1="3.52" y1="0.5" x2="3.75" y2="0.5"/>`,
    `<line class="door" x1="3.3" y1="0.5" x2="3.3" y2="0.82"/>`,
    `<line class="door" x1="3.22" y1="0.5" x2="3.38" y2="0.5"/>`,
    `<text class="legend-label" x="3.95" y="0.68">Door</text>`,
    `<path class="entrance" d="M .5 .16 L .82 .5 L .5 .84 L .18 .5 Z" transform="translate(5.7 0.08) scale(0.78)"/>`,
    `<text class="legend-label" x="6.65" y="0.68">Entrance</text>`,
    item(8.55, 0, at(8.55, 0.02, "temple"), "Temple"),
    item(11.15, 0, at(11.15, 0.02, "shop"), "Shop"),
    item(13.55, 0, at(13.55, 0.02, "tavern"), "Tavern"),
    item(0.05, 1.15, at(0.05, 1.17, "training"), "Training"),
    item(3.15, 1.15, at(3.15, 1.17, "place"), "Place"),
    item(5.85, 1.15, at(5.85, 1.17, "journal"), "Journal"),
    item(8.55, 1.15, at(8.55, 1.17, "hazard"), "Hazard"),
    item(11.15, 1.15, at(11.15, 1.17, "theft"), "Theft"),
    `</g>`,
  ].join("");
}

/** The map the Local view shows: the party's own, or the one a journal lead was opened on (#397). */
function shownLocalPosition() {
  const party = state.exploration;
  if (!party) return;
  return mapFocus && !mapLinks?.sameMap(mapFocus, party) ? { ...mapFocus, x: -1, y: -1, facing: 0 } : party;
}

function renderAutomap() {
  const position = shownLocalPosition();
  if (!position) return;
  const partyHere = position === state.exploration;
  const sheets = atlas.filter(sheet => sheet.areas.some(area => sheet.mapId === undefined
    ? area === position.area || discoveredMaps[area]
    : discoveredMaps[area]?.floors?.[sheet.mapId] || (area === position.area && sheet.mapId === position.mapId)));
  atlasMap.hidden = !sheets.length;
  if (mapMode === "atlas" && !sheets.length) mapMode = "local";
  localMap.setAttribute("aria-pressed", String(mapMode === "local"));
  regionMap.setAttribute("aria-pressed", String(mapMode === "region"));
  atlasMap.setAttribute("aria-pressed", String(mapMode === "atlas"));
  atlasView.hidden = mapMode !== "atlas";
  automapSvg.toggleAttribute("hidden", mapMode === "atlas");
  markMap.hidden = mapMode !== "local" || !partyHere;
  mapPictureButton.hidden = mapMode === "atlas";
  if (mapMode !== "local" || !shownMapSelection()) mapNotes?.open && mapNotes.close();
  automapSvg.tabIndex = mapMode === "local" ? 0 : -1;
  if (mapMode === "atlas") {
    // The plate names the selected square's leads too, with the way back to the journal (#397).
    renderMapLeads(discoveredCells(position, discoveredMaps), shownMapSelection());
    renderAtlas(sheets, position);
    return;
  }
  if (mapMode === "region") { renderMapLeads(); renderRegionMap(position); return; }
  automapSvg.setAttribute("viewBox", "-0.5 -0.5 17 19.3");
  automapSvg.setAttribute("aria-label", "Discovered area map");
  if (!moveTween) shownDiscoveredMaps = discoveredMaps;
  const map = discoveredCells(position, moveTween ? shownDiscoveredMaps : discoveredMaps);
  const title = preferredAtlasSheet(sheets, position)?.title;
  automapTitle.textContent = `${title ?? areaNames[position.area] ?? `Area ${position.area}`} — discovered map`;
  const lines = [];
  for (const cell of Object.values(map.cells)) {
    const { x, y, walls, passage } = cell;
    lines.push(`<rect class="floor" x="${x}" y="${y}" width="1" height="1"/>`);
    for (let side = 0; side < 4; side++) addAutomapSide(lines, x, y, side, walls, passage);
    if (cell.label) {
      lines.push(`<circle class="landmark" cx="${x + .5}" cy="${y + .5}" r=".18"/>`);
      lines.push(`<text class="landmark-label" x="${x + .75}" y="${y + .37}">${escapeMapText(cell.label)}</text>`);
    }
    if (cell.note && mapNoteView) lines.push(mapNoteView.noteMarkup(cell));
  }
  for (const entrance of map.entrances ?? []) {
    const { x, y, to } = entrance;
    lines.push(`<path class="entrance" d="M .5 .16 L .82 .5 L .5 .84 L .18 .5 Z" transform="translate(${x} ${y})"/>`);
    if (to?.name) {
      const hasLabel = map.cells[`${x},${y}`]?.label;
      const ty = hasLabel ? y + 0.92 : y + 0.38;
      lines.push(`<text class="entrance-label" x="${x + .75}" y="${ty}">${escapeMapText(to.name)}</text>`);
    }
  }
  const markersByTile = new Map();
  for (const marker of map.markers ?? []) {
    const key = `${marker.x},${marker.y}`;
    const list = markersByTile.get(key) ?? [];
    list.push(marker);
    markersByTile.set(key, list);
  }
  for (const group of markersByTile.values()) {
    group.forEach((marker, index) => {
      lines.push(automapMarkerIcon(marker.kind, marker.x, marker.y, index, group.length));
    });
  }
  if (partyHere) {
    const logical = map.position ?? position;
    const p = movePose() ?? logical;
    const angle = p.facing * 45;
    lines.push(`<path class="party" d="M .5 .12 L .82 .82 L .5 .68 L .18 .82 Z" transform="translate(${p.x} ${p.y}) rotate(${angle} .5 .5)"/>`);
  }
  const selected = shownMapSelection();
  renderMapLeads(map, selected);
  if (selected && mapNoteView) lines.push(mapNoteView.selectionMarkup(selected, Boolean(map.cells[`${selected.x},${selected.y}`])));
  automapSvg.setAttribute("aria-label", selected
    ? `Discovered area map, square ${selected.x}, ${selected.y} selected${map.cells[`${selected.x},${selected.y}`] ? "" : " (unexplored)"}`
    : "Discovered area map");
  lines.push(automapLegend());
  automapSvg.innerHTML = lines.join("");
}

function preferredAtlasSheet(sheets, { area, mapId }) {
  return sheets.find(sheet => sheet.areas.includes(area) && sheet.mapId === mapId &&
    (mapId !== undefined || sheet.areas.length === 1));
}

/** The plate for a place: its own floor's, else its area's (#397). */
function atlasPlate(sheets, position) {
  return preferredAtlasSheet(sheets, position) ??
    sheets.find(sheet => sheet.areas.includes(position.area) && sheet.mapId === undefined);
}

function renderAtlas(sheets, position) {
  const selection = atlasSheet.value;
  if (atlasSheet.options.length !== sheets.length || sheets.some((sheet, index) =>
    atlasSheet.options[index].value !== sheet.file)) {
    atlasSheet.replaceChildren(...sheets.map(({ title, file }) => new Option(title, file)));
  }
  const sheet = sheets.find(({ file }) => file === selection) ?? atlasPlate(sheets, position) ?? sheets[0];
  atlasSheet.value = sheet.file;
  automapTitle.textContent = "Illustrated atlas";
  atlasReclaimed.textContent = reclaimedLine(sheet);
  atlasReclaimed.hidden = !atlasReclaimed.textContent;
  const url = `/atlas/${encodeURIComponent(atlasFile(sheet))}`;
  if (atlasImage.getAttribute("src") === url) return;
  atlasError.hidden = true;
  atlasImageLink.hidden = false;
  atlasImageLink.href = url;
  atlasImage.alt = `${sheet.title} illustrated map. Open full-size image in a new tab.`;
  atlasImage.src = url;
}

function renderRegionMap(position) {
  automapTitle.textContent = "The lands surrounding Phlan";
  automapSvg.setAttribute("viewBox", "0 0 100 100");
  automapSvg.setAttribute("aria-label", "Discovered regional map");
  const known = new Set(Object.keys(discoveredMaps).map(Number));
  known.add(position.area);
  const areas = geographyModel.areas ?? [];
  const byId = new Map(areas.map((area) => [area.id, area]));
  const visible = areas.filter((area) => known.has(area.id) && !["travel-window", "interior", "building"].includes(area.role));
  const lines = [
    '<rect class="region-paper" width="100" height="100"/>',
    '<path class="region-coast" d="M0 78 C18 72 31 82 46 76 C62 69 74 78 100 68 L100 100 L0 100Z"/>',
    '<path class="region-land" d="M0 0H100V68 C74 78 62 69 46 76 C31 82 18 72 0 78Z"/>',
    '<path class="region-river" d="M48 -2 C45 13 52 24 47 39 C43 51 51 62 48 76"/>',
    '<path class="region-road" d="M7 30 C22 35 32 43 43 55 C53 60 62 54 77 42"/>',
    '<path class="region-road" d="M48 62 C57 48 62 34 67 26"/>',
    '<path class="region-wall" d="M34 72 L34 49 L46 26 L58 26 L62 49 L62 72Z"/>',
    '<text class="terrain-label" x="5" y="17">Western hills</text>',
    '<text class="terrain-label" x="68" y="16">Northern highlands</text>',
    '<text class="terrain-label" x="73" y="62">Eastern swamp</text>',
    '<text class="terrain-label" x="39" y="94">THE MOONSEA</text>',
    '<text class="terrain-label" x="50" y="20" transform="rotate(78 50 20)">Barren River</text>',
    '<text class="map-compass" x="93" y="9">N</text>',
    '<path class="region-wall" d="M93 11V20 M90 14L93 11L96 14"/>'
  ];
  const routeKeys = new Set();
  for (const area of visible) {
    const targets = [...(area.touches ?? []), ...(area.routes ?? []).map((route) => route.to)];
    for (const target of targets) {
      if (!known.has(target)) continue;
      const other = byId.get(target);
      if (!other || ["travel-window", "interior", "building"].includes(other.role)) continue;
      const key = [area.id, target].sort((a, b) => a - b).join(":");
      if (routeKeys.has(key)) continue;
      routeKeys.add(key);
      const boat = (area.routes ?? []).some((route) => route.to === target && route.mode === "boat");
      lines.push(`<line class="region-route${boat ? " boat" : ""}" x1="${area.position.x}" y1="${area.position.y}" x2="${other.position.x}" y2="${other.position.y}"/>`);
    }
  }
  for (const area of visible) {
    const width = Math.max(3.5, Math.min(9, area.footprint.width * .65));
    const height = Math.max(2.8, Math.min(6.5, area.footprint.height * .55));
    const current = area.id === position.area;
    const x = area.position.x - width / 2, y = area.position.y - height / 2;
    const reclaimed = reclaimedAreas.has(area.id);
    const focused = regionFocus?.has(area.id);
    lines.push(`<rect class="region-area ${escapeMapText(area.role)}${current ? " current" : ""}${reclaimed ? " reclaimed" : ""}${focused ? " focus" : ""}" x="${x}" y="${y}" width="${width}" height="${height}" rx="${area.role === "district" ? 0.8 : 2}"/>`);
    lines.push(`<text class="region-label" x="${area.position.x}" y="${y - 1.2}">${escapeMapText(placeName(area))}</text>`);
    if (focused) lines.push(`<circle class="region-focus" cx="${area.position.x}" cy="${area.position.y}" r="${Math.max(width, height) * .75 + 1.5}"/>`);
    if (reclaimed) lines.push(`<text class="region-reclaimed" x="${area.position.x}" y="${y + height + 2.2}">Reclaimed</text>`);
  }
  automapSvg.innerHTML = lines.join("");
}

/** A place's name on the maps: the castle's quarters are one castle. */
function placeName(area) {
  return area.label.replace(/(?:, (?:southern approach|southwest|northwest|northeast\/southeast)| maze and Pool)$/i, "");
}

/** The plate as the city now stands (#401): a variant drawn for a place once it is reclaimed, else the plate. */
function atlasFile(sheet) {
  return sheet.variants?.find((variant) => reclaimedAreas.has(variant.reclaimed))?.file ?? sheet.file;
}

/** The plate's reclaimed places, named once each (#401). */
function reclaimedLine(sheet) {
  const names = [...new Set((geographyModel.areas ?? [])
    .filter((area) => sheet.areas.includes(area.id) && reclaimedAreas.has(area.id)).map(placeName))];
  return names.length ? `Reclaimed for the council: ${names.join("; ")}` : "";
}

function escapeMapText(text) {
  return String(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

/** The selected square's journal leads: a line under the map and the Journal command (#397). */
function renderMapLeads(map, selected) {
  const ids = selected && mapLinks ? mapLinks.squareLeads(map, selected, linkedLeadNames) : [];
  mapLeadLine.hidden = !ids.length;
  mapLeadLine.textContent = ids.length ? mapLinks.leadLine(ids, linkedLeadNames) : "";
  mapJournal.hidden = !ids.length;
  mapJournal.disabled = journalToggle.disabled;
  mapJournal.dataset.leads = ids.join(" ");
}

/** The journal's Map command: close the journal, then show the lead's square on its Local map. */
async function showLeadOnMap(square) {
  if (state.journal && !await sendToGameInTurn("j", () => Boolean(state.journal))) return;
  if (state.journal || !state.exploration || !enhanced) return;
  mapMode = "local";
  mapFocus = mapLinks.sameMap(square, state.exploration) ? undefined : { area: square.area, mapId: square.mapId };
  mapSelection = { ...square };
  if (automap.hidden) toggleAutomap();
  else renderAutomap();
  automapSvg.focus({ preventScroll: true });
}

/** The journal's Atlas command: close the journal, then show the plate of the lead's place (#397). */
/** A commission lead's Region command (#397): close the journal and show its discovered places on the Region map. */
async function showLeadOnRegion(areas) {
  if (state.journal && !await sendToGameInTurn("j", () => Boolean(state.journal))) return;
  if (state.journal || !state.exploration || !enhanced) return;
  mapMode = "region";
  mapFocus = undefined;
  regionFocus = new Set(areas);
  if (automap.hidden) toggleAutomap();
  else renderAutomap();
  closeMap.focus({ preventScroll: true });
}

async function showLeadOnAtlas(square) {
  if (state.journal && !await sendToGameInTurn("j", () => Boolean(state.journal))) return;
  if (state.journal || !state.exploration || !enhanced) return;
  mapMode = "atlas";
  mapFocus = mapLinks.sameMap(square, state.exploration) ? undefined : { area: square.area, mapId: square.mapId };
  mapSelection = { ...square };
  atlasSheet.selectedIndex = -1;
  if (automap.hidden) toggleAutomap();
  else renderAutomap();
  atlasSheet.focus({ preventScroll: true });
}

/** The map's Journal command: close the map and open the journal with the square's leads marked. */
async function showSquareInJournal() {
  const ids = mapJournal.dataset.leads.split(" ").filter(Boolean);
  if (!ids.length) return;
  toggleAutomap();
  pendingJournalLeads = ids;
  if (!await sendToGameInTurn("j", () => !state.journal)) pendingJournalLeads = undefined;
}

/** The explored cell of the shown Local map at a square, or undefined (#396). */
function exploredMapSquare({ x, y }) {
  const position = shownLocalPosition();
  if (!enhanced || !position || mapMode !== "local") return;
  return discoveredLocalMap(position)?.cells?.[`${x},${y}`];
}

/** Select a square of the Local map; a selection belongs to the map it was made on. */
function selectMapSquare(square) {
  const { area, mapId } = shownLocalPosition() ?? {};
  mapSelection = square && { ...square, area, mapId };
  renderAutomap();
}

function shownMapSelection() {
  const position = shownLocalPosition();
  if (!mapSelection || !position || mapSelection.area !== position.area || mapSelection.mapId !== position.mapId) return;
  return mapSelection;
}

/** Mark location: open the note editor on the party's own square. */
function markCurrentLocation() {
  const position = state.exploration;
  if (!position || !mapNotes) return;
  mapFocus = undefined;
  selectMapSquare({ x: position.x, y: position.y });
  // The runner labels the square and saves it with the slot.
  mapNotes.edit(position);
}

function editMapSquare(square) {
  if (!square || !mapNotes) return;
  selectMapSquare(square);
  // Notes are written on the party's own map; another map shown for a journal lead is only looked at.
  if (shownLocalPosition() !== state.exploration) return;
  mapNotes.edit(square);
}

automapSvg.addEventListener("click", (event) => {
  if (mapMode !== "local" || !mapNoteView) return;
  editMapSquare(mapNoteView.squareAt(automapSvg, event.clientX, event.clientY));
});
automapSvg.addEventListener("keydown", (event) => {
  if (mapMode !== "local" || !mapNoteView || event.altKey || event.ctrlKey || event.metaKey) return;
  const position = shownLocalPosition();
  if (!position) return;
  if (event.key.startsWith("Arrow")) {
    // While the map itself has focus the arrows choose a square instead of walking.
    event.preventDefault();
    event.stopPropagation();
    selectMapSquare(mapNoteView.stepSquare(shownMapSelection() ?? position, event.key));
    return;
  }
  if (event.key === "Enter" && shownMapSelection()) {
    event.preventDefault();
    event.stopPropagation();
    editMapSquare(shownMapSelection());
    return;
  }
  if (event.key === "Escape" && shownMapSelection()) {
    event.preventDefault();
    event.stopPropagation();
    selectMapSquare(undefined);
  }
});

function toggleAutomap() {
  if (enhanced && state.travel && !animationFrame) {
    travelMapDismissed = travelExpanded;
    renderTravelMap();
    (travelExpanded ? closeTravelMap : screen).focus({ preventScroll: true });
    return;
  }
  if (automap.hidden && (!enhanced || !state.exploration)) return;
  automap.hidden = !automap.hidden;
  if (automap.hidden) {
    mapNotes?.close();
    mapSelection = undefined;
    mapFocus = undefined;
    regionFocus = undefined;
  }
  mapToggle.setAttribute("aria-expanded", String(!automap.hidden));
  if (!automap.hidden) {
    atlasSheet.selectedIndex = -1;
    renderAutomap();
  }
  (automap.hidden ? screen : closeMap).focus({ preventScroll: true });
}

async function drawPanelFrame(stamps) {
  const [horizontal, vertical, stud] = await Promise.all(
    ["panel:rail-x", "panel:rail-y", "panel:stud"].map(decodedArtImage));
  const canvas = document.createElement("canvas");
  canvas.className = "panel-frame";
  canvas.width = 1280;
  canvas.height = 800;
  const brush = canvas.getContext("2d");
  const directions = new Map(stamps.map(([x, y, kind]) => [`${x},${y}`, kind]));
  brush.fillStyle = "#0f0e12";
  for (const [x, y, kind] of stamps) {
    const left = x * 4, top = y * 4;
    brush.fillRect(left, top, 32, 32);
    if (kind !== "stud") {
      brush.drawImage(kind === "rail-x" ? horizontal : vertical, left, top);
      continue;
    }
    // Continue each adjacent rail beneath the fitting, including at T junctions.
    if (directions.get(`${x - 8},${y}`) === "rail-x") brush.drawImage(horizontal, 0, 0, 16, 32, left, top, 16, 32);
    if (directions.get(`${x + 8},${y}`) === "rail-x") brush.drawImage(horizontal, 16, 0, 16, 32, left + 16, top, 16, 32);
    if (directions.get(`${x},${y - 8}`) === "rail-y") brush.drawImage(vertical, 0, 0, 32, 16, left, top, 32, 16);
    if (directions.get(`${x},${y + 8}`) === "rail-y") brush.drawImage(vertical, 0, 16, 32, 16, left, top + 16, 32, 16);
    brush.drawImage(stud, left, top);
  }
  return canvas;
}

const portraitLoopBindings = import("/held-portrait-loops.mjs");

let heldPoseAtInput;
let battleNoticePose;
let retainedMenuPose;

function retainedPittMenuPose(source, target) {
  const transition = /^portrait:area:18:ecl:b240:caller:(ab51|abde):PIC1\.DAX:2:([01]):0$/.exec(source);
  if (!transition) return undefined;
  const [, caller, member] = transition;
  const cursor = caller === "ab51" ? "ab8d" : "ac22";
  const prefix = `portrait:area:18:ecl:${cursor}:PIC1.DAX:2:`;
  if (target === `${prefix}0:0` || target === `${prefix}1:0`) return `${prefix}${member}:0`;
  return undefined;
}

const retainedAuctionMenus = new Map([
  ["a333", "a378"], ["a3dc", "a413"], ["a4d8", "a51e"],
]);

function retainedAuctionMenuPose(source, target) {
  const incoming = /^portrait:area:18:ecl:b240:caller:(a333|a3dc|a4d8):PIC1\.DAX:16:([0-5]):0$/.exec(source);
  if (!incoming) return undefined;
  const [, caller, member] = incoming;
  const prefix = `portrait:area:18:ecl:${retainedAuctionMenus.get(caller)}:PIC1.DAX:16:`;
  return target?.startsWith(prefix) ? `${prefix}${member}:0` : undefined;
}

function retainedCaptivePenMenuPose(source, target) {
  const incoming = /^portrait:area:1:ecl:(b5f7:caller:9f20|9f5d):PIC6\.DAX:42:([0-4]):0$/.exec(source);
  if (!incoming) return undefined;
  const [, cursor, member] = incoming;
  const nextCursor = cursor === "9f5d" ? "a26d" : "9f5d";
  const prefix = `portrait:area:1:ecl:${nextCursor}:PIC6.DAX:42:`;
  return target?.startsWith(prefix) ? `${prefix}${member}:0` : undefined;
}

async function animateHeldPortrait(image, view) {
  const { portrait: id, text } = view;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const { portraitLoopsFor } = await portraitLoopBindings;
  const caption = text.map(([, char]) => String.fromCharCode(char)).join("").replace(/[^a-z]/gi, "");
  const loop = portraitLoopsFor(id).find(({ cue }) => !cue || cue.test(caption));
  if (!loop) return;
  const { phases, phaseTimes } = loop;
  const frames = phases.map(phase => {
    const frame = new Image();
    frame.alt = image.alt;
    frame.className = image.className;
    frame.style.cssText = image.style.cssText;
    frame.dataset.heldPose = phase;
    frame.src = `/art/${phase}`;
    return frame;
  });
  try {
    await Promise.all(frames.map(frame => frame.decode()));
  } catch {
    return;
  }
  let index = loop.entryAliases?.get(id) ?? phases.indexOf(id);
  const hold = () => phaseTimes?.[index] ?? 400;
  let nextPhaseAt = performance.now() + hold();
  function paintPhase(now) {
    if (view !== state || !image.isConnected || tileArt.hidden) return;
    if (now >= nextPhaseAt) {
      if (state.ready && !posting) {
        index = (index + 1) % frames.length;
        // Reuse the decoded element. Assigning src on the displayed image
        // starts another load and can consume an entire short pose.
        const nextImage = frames[index];
        image.replaceWith(nextImage);
        image = nextImage;
        // Keep the guest's cadence when a paint lands between refreshes.
        // After a long stall, give the new pose a full hold.
        nextPhaseAt += hold();
        if (nextPhaseAt <= now) nextPhaseAt = now + hold();
      } else {
        nextPhaseAt = now + hold();
      }
    }
    requestAnimationFrame(paintPhase);
  }
  requestAnimationFrame(paintPhase);
}

// Character creation and temple healing offer vertical lists. Each option occupies
// one native text row, and the game draws the selected option in white (15).
function menuChoices(view) {
  if (!enhanced || view.scene || view.journal) return [];
  const labels = new Map();
  for (const [cell, glyph, color] of view.text ?? []) {
    if (glyph <= 32) continue;
    const row = Math.floor(cell / 40);
    if (!labels.has(row)) labels.set(row, { row, chars: Array(40).fill(" "), selected: color === 15 });
    labels.get(row).chars[cell % 40] = String.fromCharCode(glyph);
  }
  const command = labels.get(24)?.chars.join("").trim().replace(/ +/g, " ");
  if (command !== "Exit" && command !== "Heal Exit") return [];
  labels.delete(24);
  const choices = [...labels.values()].sort((a, b) => a.row - b.row).map(({ row, chars, selected }) => ({
    row, label: chars.join("").trim(), column: chars.findIndex(c => c !== " "), selected,
  }));
  if (command === "Heal Exit") {
    // Beneath the named patient's greeting are the services and the list's own Exit row.
    return /how can we help you\?$/i.test(choices[0]?.label) ? choices.slice(1) : [];
  }
  // With a party member present DOS also prints a heading above the same options.
  if (/^Pick (Race|Gender|Class|Alignment)$/.test(choices[0]?.label)) choices.shift();
  if (!choices.length || !choices.every(({ row }, i) => row === choices[0].row + i)) return [];
  const names = choices.map(({ label }) => label);
  const classes = /^(Cleric|Fighter|Paladin|Ranger|Magic-User|Thief)$/;
  const alignment = /^(True Neutral|(Lawful|Neutral|Chaotic) (Good|Neutral|Evil))$/;
  return names.join("|") === "Dwarf|Elf|Gnome|Half-Elf|Halfling|Human" || names.join("|") === "Male|Female" ||
    names.every(name => name.split("/").every(part => classes.test(part))) ||
    names.every(name => alignment.test(name)) ? choices : [];
}

let choosingMenuRow = false;
async function chooseMenuRow(label) {
  if (choosingMenuRow) return;
  choosingMenuRow = true;
  try {
    const choices = menuChoices(state);
    const target = choices.findIndex(choice => choice.label === label);
    let current = choices.findIndex(choice => choice.selected);
    if (target < 0 || current < 0) return;
    while (current !== target) {
      const step = Math.sign(target - current);
      if (!await sendToGameInTurn(step > 0 ? "end" : "home")) return;
      current += step;
      const updated = menuChoices(state);
      if (updated[target]?.label !== label || !updated[current]?.selected) return;
    }
    await sendToGameInTurn("enter");
  } finally {
    choosingMenuRow = false;
  }
}

function choiceButtons(choices) {
  return choices.map(({ row, column, label, selected }) => {
    const button = document.createElement("button");
    button.type = "button";
    button.tabIndex = -1;
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-pressed", String(selected));
    Object.assign(button.style, {
      top: `${row * 4}%`, left: `${column * 2.5}%`, width: `${label.length * 2.5}%`,
    });
    button.addEventListener("click", () => {
      screen.focus({ preventScroll: true });
      void chooseMenuRow(label);
    });
    return button;
  });
}

async function showScreen(retryEnhanced = true) {
  if (!state.frame) return;
  const render = ++screenRender;
  renderingSequence = state.sequence;
  const view = animationFrame ?? state;
  const portraitId = view === state ? battleNoticePose ?? retainedMenuPose ?? view.portrait : view.portrait;
  // The wheel prompt uses a custom DOS font whose glyph codes are not letters.
  const useEnhanced = enhanced && !Number.isInteger(view.codeWheelQuestion) && !failedEnhancedFrames.has(view);
  const frame = useEnhanced ? view.enhancedFrame ?? view.frame : view.frame;
  const sceneArt = useEnhanced && !failedSceneArt.has(view) && view.art;
  const source = sceneArt || `data:image/png;base64,${frame}`;
  const showArt = useEnhanced && !sceneArt;
  const menu = (view.text ?? []).filter(([cell]) => cell >= 960).sort(([a], [b]) => a - b)
    .map(([, character]) => String.fromCharCode(character)).join("");
  const manualAim = /^\(USE\s*CURSOR\s*KEYS\)/i.test(menu);
  const aimMenu = manualAim || /^AIM\s*:/i.test(menu);
  const manualAimOnCell = manualAim && !view.combatArt?.some(([, , , , highlighted]) => highlighted);
  function pictureBackdrop() {
    const backdrop = document.createElement("div");
    backdrop.className = "perspective-backdrop";
    backdrop.style.backgroundImage = `url("data:image/png;base64,${frame}")`;
    return backdrop;
  }
  function spriteBackdrop(image, sourceRect) {
    const backdrop = document.createElement("div");
    backdrop.className = "sprite-fallback";
    const displayWidth = image.style.width || "7.5%";
    const displayHeight = image.style.height || "12%";
    const [left, top, width, height] = sourceRect ??
      [image.style.left, image.style.top, displayWidth, displayHeight].map(parseFloat);
    Object.assign(backdrop.style, { left: image.style.left, top: image.style.top, width: displayWidth, height: displayHeight });
    if (image.dataset.combatClip) backdrop.style.clipPath = image.dataset.combatClip;
    backdrop.style.backgroundImage = `url("data:image/png;base64,${view.frame}")`;
    backdrop.style.backgroundSize = `${10000 / width}% ${10000 / height}%`;
    backdrop.style.backgroundPosition = `${left * 100 / (100 - width)}% ${top * 100 / (100 - height)}%`;
    return backdrop;
  }
  let layers = [];
  let streetCanvas;
  let overland;
  const streetScene = showArt && !streetUnavailable && explorationSurface(view);
  if (streetScene) {
    let viewport;
    try {
      viewport = ensureStreetViewport(streetScene);
      if (viewport && streetScene.materialId === "overland") {
        moveViewport = undefined;
        moveScene = undefined;
        overland = viewport;
      }
      else if (viewport) {
        syncMoveTarget({
          x: streetScene.x, y: streetScene.y, facing: streetScene.facing,
          materialId: streetScene.materialId, area: streetScene.area, mapId: streetScene.mapId,
          roofed: streetScene.roofed,
        });
        bindMoveView(viewport, streetScene);
        streetCanvas = viewport.canvas;
      } else if (streetScene.materialId === "overland" ? overlandLoading : streetLoading) {
        // The pending viewport will redraw when its assets settle. Keep the
        // complete previous view visible in the meantime.
        return;
      }
    } catch (error) {
      if (viewport?.canvas.getContext("webgl")?.isContextLost()) return;
      disableStreetPreview(error);
    }
  } else {
    moveViewport = undefined;
    moveScene = undefined;
  }
  let overlandTerrain;
  if (overland && view.overlandTerrain && !failedOverlandTerrain.has(view)) {
    try {
      const { slots, center, detailSlots, landmarkSlots } = view.overlandTerrain;
      function loadLayer(name, ids) {
        if (!ids) return;
        const present = new Set(ids);
        return Promise.all(slots.map(slot => present.has(slot) ? decodedArtImage(`overland-${name}:${slot}`) : undefined));
      }
      const [materials, tiles, details, landmarks] = await Promise.all([
        decodedArtImage("overland-materials"),
        Promise.all(slots.map(slot => decodedArtImage(`overland-tile:${slot}`))),
        loadLayer("detail", detailSlots),
        loadLayer("landmark", landmarkSlots),
      ]);
      overlandTerrain = { materials, tiles, details, landmarks, center };
    } catch { failedOverlandTerrain.add(view); }
    if (render !== screenRender) return;
  }
  const selectionArt = (view.combatSelections ?? []).map(([x, y, id]) =>
    [x, y, id, undefined, manualAimOnCell, 24, 24]);
  const placements = [...(view.battleTiles ?? []), ...(view.battleProps ?? []), ...selectionArt, ...(view.combatArt ?? [])];
  if (view.combatEffect) placements.push([...view.combatEffect, undefined, undefined, 24, 24]);
  const packPortrait = packCharacterPortrait(view);
  if (view.characterSheet && packPortrait) {
    // The player's own picture for this character (#531), over the sheet's portrait box.
    const parts = view.characterSheet;
    const left = Math.min(...parts.map(([x]) => x)), top = Math.min(...parts.map(([, y]) => y));
    const right = Math.max(...parts.map(([x, , , width]) => x + width)), bottom = Math.max(...parts.map(([, y, , , height]) => y + height));
    placements.push([left, top, packPortrait, undefined, undefined, right - left, bottom - top]);
  } else if (view.characterSheet) {
    const [head, body] = view.characterSheet;
    placements.push([body[0], body[1], body[2], undefined, undefined, body[3], body[4]]);
    // Seat the transparent neck inside the collar rather than cutting the
    // assembled portrait on the original bitmap boundary.
    placements.push([head[0], head[1] + 6, head[2], undefined, undefined, head[3], head[4]]);
  }
  // The treasure screen keeps the native reward text above the illustration.
  const rewardIllustration =
    view.portrait === "scene-illustration:area:8:ecl:9f3f:caller:9a4a:cue:council-victory-award" ||
    view.portrait === "scene-illustration:area:20:ecl:ab42";
  if (view.portrait) {
    const [x, y] = rewardIllustration ? [100, 72] : [8, 8];
    placements.push([x, y, portraitId, undefined, undefined, 120, 120]);
  }
  if (view.encounter) placements.push(view.encounter.slice(0, 3));
  const perspective = view.perspective && !view.portrait;
  if (showArt) {
    const terrain = perspective && !streetCanvas && !overland ? view.tiles ?? [] : [];
    if (streetCanvas || overland) layers.push(streetCanvas ?? overland.canvas);
    else if (perspective || view.classicPortrait) layers.push(pictureBackdrop());
    layers.push(...[...terrain, ...placements].map(([x, y, id, reflected, highlighted, width, height]) => {
      const tile = document.createElement("img");
      tile.alt = "";
      const terrainTile = id.startsWith("tile:");
      if (terrainTile) tile.className = "terrain-tile";
      if (id === portraitId) tile.className = rewardIllustration ? "reward-illustration" : "encounter-portrait";
      if (id.startsWith("character-sheet:")) tile.className = "character-sheet-part";
      if (id.startsWith("character:")) tile.className = "pack-portrait";
      if (id === view.encounter?.[2]) {
        tile.className = "encounter-sprite";
        width = view.encounter[3];
        height = view.encounter[4];
      }
      if (id.startsWith("battle-tile:")) tile.className = "battle-tile";
      if (id.startsWith("combat-selection:")) tile.className = "combat-selection";
      if (id.startsWith("combat-effect:")) tile.className = "combat-effect";
      if (id === "combat-effect:COMSPR.DAX:139") tile.style.filter = "brightness(1.35)";
      if (reflected !== undefined) {
        tile.className = "combat-sprite";
        const spriteWidth = width ?? 24;
        const spriteHeight = height ?? 24;
        const topCut = Math.max(0, 8 - y) * 100 / spriteHeight;
        const rightCut = Math.max(0, x + spriteWidth - 176) * 100 / spriteWidth;
        const bottomCut = Math.max(0, y + spriteHeight - 176) * 100 / spriteHeight;
        const leftCut = Math.max(0, 8 - x) * 100 / spriteWidth;
        if (topCut || rightCut || bottomCut || leftCut) {
          tile.dataset.combatClip = `inset(${topCut}% ${rightCut}% ${bottomCut}% ${leftCut}%)`;
          // The CSS transform flips the image after clipping its source bounds.
          tile.style.clipPath = reflected
            ? `inset(${topCut}% ${leftCut}% ${bottomCut}% ${rightCut}%)` : tile.dataset.combatClip;
        }
      }
      if (reflected !== undefined && id.startsWith("combat:party:") && id.includes(":palette:")) {
        tile.dataset.partyPalette = id;
      }
      if (aimMenu && highlighted) tile.classList.add("combat-aimed");
      if ((perspective || overlandTerrain) && (terrainTile || id === view.encounter?.[2])) {
        const scale = 120 / 88;
        if (streetCanvas) y += view.encounter[5] ?? 0;
        x = 8 + (x - 24) * scale;
        y = 8 + (y - 24) * scale;
        width = (width ?? 8) * scale;
        height = (height ?? 8) * scale;
      }
      if (width !== undefined && height !== undefined) {
        tile.style.width = `${width / 3.2}%`;
        tile.style.height = `${height / 2}%`;
      }
      if (reflected || terrainTile && state.reflectedTiles?.includes(id)) tile.style.transform = "scaleX(-1)";
      tile.style.left = `${x / 3.2}%`;
      tile.style.top = `${y / 2}%`;
      tile.src = `/art/${id}`;
      return tile;
    }));
  }
  // Keep the last complete view on screen until the replacement layers
  // are ready. The raw framebuffer can still contain the original art.
  try {
    if (showArt && view.panelFrame?.length) {
      const panelFrame = await drawPanelFrame(view.panelFrame);
      // The expanded view fills the outer panel, including its native inner frame.
      if ((view.portrait && !rewardIllustration) || view.classicPortrait || perspective || streetCanvas || overlandTerrain) {
        panelFrame.getContext("2d").clearRect(8 * 4, 8 * 4, 120 * 4, 120 * 4);
      }
      layers.push(panelFrame);
    }
    const nextFrame = new Image();
    nextFrame.src = source;
    const decodeLayer = async layer => {
      if (!(layer instanceof HTMLImageElement)) return layer;
      try {
        try {
          await layer.decode();
        } catch (error) {
          // Chrome can cancel a pending image request before receiving its first bytes. Read
          // the asset once directly and decode those bytes while preserving the logical src.
          if (render !== screenRender) throw error;
          const response = await fetch(layer.src);
          if (!response.ok) throw error;
          const bytes = new Uint8Array(await response.arrayBuffer());
          layer.srcset = "data:image/png;base64," + bytes.toBase64();
          await layer.decode();
        }
        if (layer.dataset.partyPalette) {
          const colorized = await recolorPartySprite(layer, layer.dataset.partyPalette);
          if (colorized) {
            layer.removeAttribute("srcset");
            layer.src = colorized;
            await layer.decode();
          }
        }
        return layer;
      } catch (error) {
        if (layer.matches(".terrain-tile, .battle-tile, .combat-selection, .reward-illustration")) return null;
        if (layer.matches(".character-sheet-part, .pack-portrait")) return null;
        if (layer.matches(".combat-effect")) return spriteBackdrop(layer);
        if (layer.matches(".encounter-portrait")) return pictureBackdrop();
        if (layer.matches(".combat-sprite")) return spriteBackdrop(layer);
        if (layer.matches(".encounter-sprite")) {
          const [x, y, , width, height] = view.encounter;
          return spriteBackdrop(layer, [x / 3.2, y / 2, width / 3.2, height / 2]);
        }
        throw error;
      }
    };
    const [, decodedLayers] = await Promise.all([nextFrame.decode(), Promise.all(layers.map(decodeLayer))]);
    if (render !== screenRender) return;
    if (showArt && view.characterSheet) {
      const firstPart = layers.findIndex(layer => layer.matches(".character-sheet-part"));
      const partCount = view.characterSheet.length;
      if (firstPart !== -1 && decodedLayers.slice(firstPart, firstPart + partCount).includes(null)) {
        // The parts share a painted collar. When either fails, replace just
        // the portrait as a unit, leaving the Enhanced sheet and text intact.
        const parts = view.characterSheet;
        const left = Math.min(...parts.map(([x]) => x));
        const top = Math.min(...parts.map(([, y]) => y));
        const right = Math.max(...parts.map(([x, , , width]) => x + width));
        const bottom = Math.max(...parts.map(([, y, , , height]) => y + height));
        const box = layers[firstPart];
        Object.assign(box.style, {
          left: `${left / 3.2}%`, top: `${top / 2}%`,
          width: `${(right - left) / 3.2}%`, height: `${(bottom - top) / 2}%`,
        });
        decodedLayers.splice(firstPart, partCount, state.classicAvailable ? spriteBackdrop(box) : null);
      }
    }
    if (overland) {
      try {
        overland.renderer.draw(nextFrame, overlandTerrain);
        overland.canvas.classList.toggle("local-overland-encounter", Boolean(overlandTerrain));
      } catch (error) {
        if (overland.canvas.getContext("webgl")?.isContextLost()) return;
        if (overlandTerrain) {
          failedOverlandTerrain.add(view);
          void showScreen();
          return;
        }
        failedSurfaces.add("overland");
        decodedLayers.splice(decodedLayers.indexOf(overland.canvas),1);
        console.warn(error);
      }
    }
    layers = [];
    for (const layer of decodedLayers) {
      if (!layer) continue;
      if (layer.matches(".combat-aimed")) {
        const reticle = document.createElement("div");
        reticle.className = "combat-aim-reticle";
        Object.assign(reticle.style, {
          left: layer.style.left, top: layer.style.top,
          width: layer.style.width || "7.5%", height: layer.style.height || "12%",
        });
        const selectionBacking = layer.matches(".combat-selection");
        if (selectionBacking || layers.some(backing => backing.matches(".combat-selection") &&
          backing.style.left === layer.style.left && backing.style.top === layer.style.top)) {
          reticle.classList.add("combat-aim-reticle-backed");
        }
        if (selectionBacking) layers.push(layer);
        layers.push(reticle);
        if (selectionBacking) continue;
      }
      layers.push(layer);
    }
  } catch (error) {
    if (render !== screenRender) return;
    console.warn("Game frame could not be drawn", { sequence: state.sequence, scene: view.scene, portrait: portraitId }, error);
    if (useEnhanced && retryEnhanced) {
      // Keep the previous complete picture while retrying a transient draw or decode failure.
      await new Promise(resolve => requestAnimationFrame(resolve));
      if (render === screenRender) void showScreen(false);
      return;
    }
    if (sceneArt) failedSceneArt.add(view);
    else if (useEnhanced) failedEnhancedFrames.add(view);
    else {
      renderingSequence = undefined;
      holdAnimationFrame(view);
      return;
    }
    void showScreen();
    return;
  }
  if (render !== screenRender) return;
  // The next guest state can arrive while its artwork is still decoding.
  displayedFrame = { view, enhanced, sequence: renderingSequence, animation: view !== state };
  screen.src = source;
  document.querySelector("#screen-loading").hidden = true;
  tileArt.replaceChildren(...layers);
  tileArt.hidden = !showArt;
  renderTravelMap(view);
  if (view === state && view.ready && view.portrait && !battleNoticePose && !view.automaticCombat) {
    const portrait = tileArt.querySelector(".encounter-portrait");
    if (portrait) void animateHeldPortrait(portrait, view);
  }
  gameText.hidden = !useEnhanced || Boolean(sceneArt);
  if (!gameText.hidden) {
    // Members ready to train (#522): their names on the party list in the game's light magenta.
    const ready = readyMark && view.readyToTrain ? readyMark.readyCells(view.text, view.readyToTrain) : undefined;
    const shown = translatedText(view.text ?? []);
    gameText.replaceChildren(...shown.kept.map(([cell, character, color]) => {
      const glyph = document.createElement("span");
      glyph.textContent = String.fromCharCode(character);
      glyph.style.left = `${(cell % 40) * 2.5}%`;
      glyph.style.top = `${Math.floor(cell / 40) * 4}%`;
      glyph.style.color = `rgb(${state.textColors[ready?.has(cell) ? readyMark.readyColour : color].join(",")})`;
      return glyph;
    }), ...shown.runs.map(translatedRun), ...gameRunes(view));
    if (shown.runs.length) fitTranslatedRuns();
  }
  renderMaxCharacter(view);
  renderFixParty(view);
  document.querySelector("#party-refusal").textContent = view.partyRefusal ?? "";
  renderSpellPreparation(view);
  renderWeaponControls(view);
  renderSpellInformation(view);
  renderPaladinPowers(view);
  renderCharacterProgress(view);
  renderCreationInfo(view);
  renderCharacterRecord(view);
  renderCombatLogPanel();
  renderBattlefield(view);
  renderSaveCatalog(view);
  renderRosterLibrary(view);
  renderShopBuyer(view);
  renderTypedAnswers(view);
  renderContinueLine(view);
  renderThrownLine(view);
  renderUpdateNotice();
  renderTempleRepair(view);
  const choices = !gameText.hidden && /^(?:Heal\s*)?Exit$/.test(menu.trim()) ? menuChoices(view) : [];
  choiceMenu.hidden = !choices.length;
  if (choices.length || choiceMenu.childElementCount) choiceMenu.replaceChildren(...choiceButtons(choices));
  // Record the layers that decoded and made it to the page.
  const portraitShown = layers.some(layer => layer.matches(".encounter-portrait, .reward-illustration"));
  const encounterShown = layers.some(layer => layer.matches(".encounter-sprite"));
  const runesShown = !gameText.hidden && view.runes?.some(([cell]) => cell % 40 < 16 && cell < 16 * 40);
  const streetShown = layers.some(layer => layer === streetCanvas || layer.matches(".terrain-tile"));
  const picture = portraitShown ? portraitId : encounterShown ? view.encounter?.[2] : undefined;
  const mapArt = "the Moonsea travel map";
  const terrainArt = "the overland terrain";
  const overlandShown = !travelMap.hidden ? mapArt : overland && layers.includes(overland.canvas) ? terrainArt : null;
  logShownArtwork(sceneArt ? view.scene ?? view.art : picture ?? (runesShown ? "runes in the picture window"
    : overlandShown ?? (streetShown ? "the first-person view" : null)));
  const expectedArt = view.scene ?? portraitId ?? view.encounter?.[2] ??
    (runesShown ? "runes in the picture window" : view.overlandMap ? (travelExpanded ? mapArt : terrainArt)
      : streetScene ? "the first-person view" : null);
  renderingSequence = undefined;
  presentNarration(view, expectedArt);
  holdAnimationFrame(view);
}

function renderBestiary() {
  document.querySelector("#bestiary").hidden = !enhanced;
  const list = document.querySelector("#bestiary-entries");
  const book = state.bestiary;
  document.querySelector("#bestiary-status").textContent = state.partyRefusal ?? "";
  const entries = book?.entries ?? [];
  document.querySelector("#bestiary-empty").hidden = entries.length > 0;
  list.replaceChildren(...entries.map(entry => {
    const item = document.createElement("li");
    const heading = document.createElement("strong");
    heading.textContent = entry.name;
    const facts = document.createElement("p");
    facts.textContent = entry.observations.join(" ") || "Encountered by the party.";
    item.append(heading, facts);
    if (entry.lore) {
      const lore = document.createElement("p");
      lore.textContent = "Purchased lore — attacks " + (entry.lore.attacks.join(", ") || "none recorded") + ".";
      item.append(lore);
    } else if (book.loreAvailable) {
      const buy = document.createElement("button");
      buy.type = "button";
      buy.textContent = "Ask about " + entry.name + " — " + book.price + " gold";
      buy.addEventListener("click", () => {
        const confirm = document.createElement("button");
        confirm.type = "button";
        confirm.textContent = "Pay " + book.price + " gold";
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.textContent = "Cancel";
        confirm.addEventListener("click", () => {
          confirm.disabled = true;
          cancel.disabled = true;
          void sendToGameInTurn(":bestiary-buy " + entry.id);
        });
        cancel.addEventListener("click", renderBestiary);
        buy.replaceWith(confirm, cancel);
        cancel.focus();
      });
      item.append(buy);
    }
    return item;
  }));
}

function renderJournal() {
  renderBestiary();
  const focused = document.activeElement;
  const wasOpen = !journal.hidden;
  const open = Boolean(state.journal);
  journal.hidden = !open;
  if (!open) {
    journalMarks = undefined;
    if (journal.contains(focused)) screen.focus();
    return;
  }
  if (!wasOpen || (autoTrack === focused && !state.journal.trackedId)) closeJournal.focus();
  autoTrack.hidden = !state.journal.trackedId;
  const heading = document.createElement("strong");
  const directions = document.createElement("p");
  heading.textContent = state.journal.objective.title;
  directions.textContent = state.journal.objective.nextStep;
  objective.replaceChildren(heading, directions);
  const focusedLead = leads.contains(focused) ? focused.dataset.leadId : undefined;
  const firstMarking = Boolean(pendingJournalLeads);
  if (pendingJournalLeads) journalMarks = pendingJournalLeads;
  pendingJournalLeads = undefined;
  const marked = journalMarks;
  const squares = enhanced && state.exploration && mapLinks ? mapLinks.leadSquares(discoveredMaps) : new Map();
  // The Region map draws discovered places that are not interiors or buildings (renderRegionMap).
  const regionKnown = new Set([...Object.keys(discoveredMaps).map(Number), state.exploration?.area]);
  const regionRoles = new Map((geographyModel.areas ?? []).map((area) => [area.id, area.role]));
  const regionDrawn = (area) => regionRoles.has(area) && !["travel-window", "interior", "building"].includes(regionRoles.get(area));
  let markedFirst;
  leads.replaceChildren();
  let restoredFocus;
  let index = 0;
  for (const lead of state.journal.leads) {
    const item = document.createElement("li");
    const title = document.createElement("strong");
    const detail = document.createElement("p");
    title.textContent = lead.title;
    detail.textContent = lead.detail;
    item.append(title);
    if (lead.status && lead.status !== "turned-in") {
      const number = ++index;
      const track = document.createElement("button");
      track.type = "button";
      track.dataset.leadId = lead.id;
      const selected = lead.id === state.journal.trackedId;
      track.textContent = selected ? "Tracking" : "Track";
      track.setAttribute("aria-label", `${track.textContent} ${lead.title}`);
      track.setAttribute("aria-disabled", String(selected));
      track.addEventListener("click", () => { if (!selected) void send(`track ${number}`); });
      if (focusedLead === lead.id) restoredFocus = track;
      item.append(track);
    }
    const square = squares.get(lead.id);
    if (square) {
      // The map is the party's record: a lead links only to the explored square where it was learned.
      const map = document.createElement("button");
      map.type = "button";
      map.className = "lead-map";
      map.dataset.mapLeadId = lead.id;
      map.textContent = "Map";
      map.setAttribute("aria-label", `Show ${lead.title} on the map`);
      map.addEventListener("click", () => void showLeadOnMap(square));
      item.append(map);
      const plate = atlasPlate(atlas, square);
      if (plate) {
        const atlasCommand = document.createElement("button");
        atlasCommand.type = "button";
        atlasCommand.className = "lead-atlas";
        atlasCommand.dataset.atlasLeadId = lead.id;
        atlasCommand.textContent = "Atlas";
        atlasCommand.setAttribute("aria-label", `Show ${lead.title} on the ${plate.title} plate of the atlas`);
        atlasCommand.addEventListener("click", () => void showLeadOnAtlas(square));
        item.append(atlasCommand);
      }
    }
    // A council commission names where it is done: Region shows those of its places the party knows.
    const regionAreas = mapLinks?.leadRegionAreas(lead.id, regionKnown, regionDrawn) ?? [];
    if (regionAreas.length) {
      const region = document.createElement("button");
      region.type = "button";
      region.className = "lead-region";
      region.dataset.regionLeadId = lead.id;
      region.textContent = "Region";
      region.setAttribute("aria-label", `Show where ${lead.title} is done on the Region map`);
      region.addEventListener("click", () => void showLeadOnRegion(regionAreas));
      item.append(region);
    }
    if (marked?.includes(lead.id)) {
      item.classList.add("map-linked");
      markedFirst ??= item;
    }
    item.append(detail);
    leads.append(item);
  }
  if (markedFirst && firstMarking) {
    markedFirst.scrollIntoView({ block: "nearest" });
    (markedFirst.querySelector("button") ?? closeJournal).focus({ preventScroll: true });
  } else if (focusedLead) (restoredFocus ?? closeJournal).focus({ preventScroll: true });
}

// The Enhanced code wheel.
//
// While the game asks its code-wheel question, Enhanced display shows the whole translation
// wheel and takes the word itself. Classic display shows the game's own prompt, and the game
// takes any word, as the version 1.3 program does.
//
// What Enhanced enforces is what the first release's program does (overlay slice 2): after a
// wrong word it prints "Sorry, that's incorrect." and asks again, drawing a new question with
// Random(13) each time, and on the third wrong word it leaves the program. Version 1.3 has the
// same code with the branch after the comparison replaced by a jump to the routine's exit.
//
// None of this changes the game. The game still holds the one question it drew. A new question
// after a wrong word is drawn here, on the page, and the game is sent a word only once it is right.
//
// The wheel behaves like the cardboard one beside the keyboard. At the question it can be put
// away, which leaves the game's own question screen in view with the question's card on it, and
// brought back. For the rest of the game the Code wheel control, or W at the menus where the
// game does not use that letter, opens it as a tool with nothing to answer: the game shows
// runes to translate more than once (qa/research/code-wheel.md). Open as a tool it takes Left,
// Right, T, W and Escape, and every other key is dropped, as it is while the Journal is open.
const codeWheel = {
  /** src/codewheel/wheel.json. */
  data: undefined,
  /** The question the Enhanced prompt is asking: an entry of `data.questions`. */
  question: undefined,
  /** How many positions the inner disc is turned clockwise, 0 to 35. */
  turn: 0,
  /** While the disc is being dragged, how far it is from `turn`, in positions and fractions. */
  dragged: 0,
  /** Draws the wheel, once its pictures are loaded. */
  paint: undefined,
  word: "",
  tries: 0,
  /** True after the third wrong word. Nothing more reaches the game until the page is reloaded. */
  ended: false,
  /** False only in the check that shows the wrong-word test failing without enforcement. */
  enforce: true,
  /** Characters typed into the game's own input line, which happens in Classic display. */
  forwarded: 0,
  /** True while keys are on their way to the game. */
  busy: false,
  message: "",
  /** At the question: the player has put the wheel away. */
  away: false,
  /** After start-up: the player has the wheel open as a tool. */
  tool: false,
};
const codeWheelTurnKey = "por.codeWheel.turn";
try {
  // The disc stays where the player left it. Without storage it starts at the top.
  const kept = Number(localStorage.getItem(codeWheelTurnKey));
  if (Number.isInteger(kept) && kept >= 0 && kept < 36) codeWheel.turn = kept;
} catch { /* Storage is a convenience. */ }
const codeWheelTries = 3;
const codeWheelLetters = 6;
const wheelSection = document.querySelector("#code-wheel");
const wheel = document.querySelector("#wheel");
const wheelCanvas = document.querySelector("#wheel-canvas");
const wheelToggle = document.querySelector("#wheel-toggle");
// The wheel is drawn by the code the standalone /code-wheel page uses.
void import("/code-wheel-draw.js").then(async ({ loadCodeWheel, wheelPainter }) => {
  const { layout, pictures } = await loadCodeWheel();
  codeWheel.paint = wheelPainter(wheelCanvas, layout, pictures);
  codeWheel.data = layout;
  renderCodeWheel();
}).catch(() => { /* Without the wheel's layout the game's own prompt stays in view. */ });

// The runes the game writes for the player to translate (state.runes) are drawn in Enhanced from
// the wheel's own rune pictures, so the player matches the shapes the wheel shows. The shipped
// game's font has no pixels, so the picture has no runes of its own; with the player's original
// files the game's rune is under the drawing, whose dark outline covers it. Each picture's gold
// stroke is drawn in the game's colour for its cell (the wheel's pictures are gold strokes with a
// dark outline, tools/build-code-wheel-runes.py). The table is tools/rune-glyphs.js
// (npm run verify:rune-glyphs).
let runePictures;
void import("/rune-glyphs.js").then((module) => {
  runePictures = module.runePictures;
  if (state.runes?.length) void showScreen();
}).catch(() => { /* Without the table the runes are what the game's picture holds. */ });
const runeTiles = new Map();
const RUNE_GOLD = [246, 200, 120], RUNE_OUTLINE = [92, 52, 20];

/** A rune picture's pixels, loaded once. */
function runeTile(picture) {
  if (!runeTiles.has(picture)) runeTiles.set(picture, (async () => {
    const image = new Image();
    image.src = `/code-wheel/${picture}.png`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const brush = canvas.getContext("2d", { willReadFrequently: true });
    brush.drawImage(image, 0, 0);
    return brush.getImageData(0, 0, canvas.width, canvas.height);
  })());
  return runeTiles.get(picture);
}

/** The runes on screen, as elements of the Enhanced text layer. */
function gameRunes(view) {
  if (!runePictures || !view.runes?.length) return [];
  return runePictures(view.runes).map(({ cell, width, picture, part, color }) => {
    const rune = document.createElement("canvas");
    rune.className = "game-rune";
    rune.dataset.picture = picture;
    rune.dataset.part = part;
    Object.assign(rune.style, {
      position: "absolute", left: `${(cell % 40) * 2.5}%`, top: `${Math.floor(cell / 40) * 4}%`,
      width: `${width * 2.5}%`, height: "4%",
    });
    const fill = state.textColors[color];
    void runeTile(picture).then((tile) => {
      // A whole picture, or the eight of its sixteen columns this cell shows.
      const columns = part === "all" ? tile.width : tile.width / 2;
      const from = part === "middle" ? tile.width / 4 : part === "right" ? tile.width / 2 : 0;
      const pixels = new ImageData(columns, tile.height);
      for (let y = 0; y < tile.height; y++) for (let x = 0; x < columns; x++) {
        const at = (y * tile.width + from + x) * 4, to = (y * columns + x) * 4;
        const gold = Math.min(1, Math.max(0, (tile.data[at] - RUNE_OUTLINE[0]) / (RUNE_GOLD[0] - RUNE_OUTLINE[0])));
        for (let channel = 0; channel < 3; channel++) {
          pixels.data[to + channel] = RUNE_OUTLINE[channel] + (fill[channel] - RUNE_OUTLINE[channel]) * gold;
        }
        pixels.data[to + 3] = tile.data[at + 3];
      }
      rune.width = columns;
      rune.height = tile.height;
      rune.getContext("2d").putImageData(pixels, 0, 0);
    }).catch(() => { /* A picture that does not load leaves its cell as the game's picture has it. */ });
    return rune;
  });
}

/** The game is asking its question, and the page takes the word. */
function codeWheelAsking() {
  return Boolean(enhanced && state.codeWheel && codeWheel.data && !state.journal);
}

/**
 * The game has runic writing to translate: runes on screen, or a word the game asks for that the
 * printed Journal gives only in runes (state.codeWheelHint). The moments a player of the original
 * reached for the wheel.
 */
function runesOnScreen() {
  return Boolean(state.runes?.length || Number.isInteger(state.codeWheelHint));
}

/** The wheel is open to translate runes on screen, with nothing to answer. */
function codeWheelTool() {
  return Boolean(enhanced && codeWheel.tool && codeWheel.data && runesOnScreen() && !state.codeWheel && !state.journal);
}

/** The disc is in view. */
function codeWheelShown() {
  return codeWheel.ended || (codeWheelAsking() ? !codeWheel.away : codeWheelTool());
}

/**
 * Put the wheel away or bring it back. The wheel is there only when the game needs it: at the start-up
 * question, and while runes are on screen. It comes up by itself at both; the Code wheel control and
 * Escape put it away and bring it back. At any other time there is no control and no shortcut.
 */
function toggleCodeWheel() {
  if (!enhanced || codeWheel.ended || !codeWheel.data) return;
  if (!state.codeWheel && !runesOnScreen()) return;
  if (state.codeWheel) codeWheel.away = !codeWheel.away;
  else codeWheel.tool = !codeWheel.tool;
  renderCodeWheel();
  screen.focus({ preventScroll: true });
}

/**
 * Turn the inner disc until the two TRANSLATE FROM tabs meet, the position the Cluebook starts
 * translating from. The player turns on from there and reads the wheel: nothing is read out.
 */
function codeWheelTranslate() {
  const { outer, inner } = codeWheel.data;
  turnCodeWheel(outer.runes.indexOf("translate-tab") - inner.runes.indexOf("translate-tab") - codeWheel.turn);
}

function codeWheelStatus() {
  if (codeWheelAsking()) {
    return codeWheel.away ? "Type the code word and press Enter. Esc shows the wheel."
      : "Left and Right turn the inner disc. Type the code word and press Enter. Esc puts the wheel away.";
  }
  return codeWheelTool() ? "Left and Right turn the inner disc. T lines up the tabs. W or Esc puts the wheel away." : undefined;
}

/** The address of the picture for a slot of one disc. Each disc has one slot that is its tab. */
function codeWheelArt(disc, slot) {
  return `/code-wheel/${slot === "translate-tab" ? `${disc}-translate-tab` : slot}.png`;
}

/**
 * The word the wheel gives for a question. With the inner disc turned so the question's Dethek
 * rune sits against its Espruar rune, each window of the path shows one letter of the outer
 * disc; the word is those letters from the innermost ring outward.
 */
function codeWheelWord(question) {
  const { outer, inner, positions } = codeWheel.data;
  const espruar = outer.runes.indexOf(question.espruar), dethek = inner.runes.indexOf(question.dethek);
  const path = inner.paths.find(({ id }) => id === question.path);
  return path.windows.map((window, ring) =>
    outer.rings[ring][(((window - dethek + espruar) % positions) + positions) % positions]).join("");
}

/** Draw the wheel, if it has changed since it was last drawn. */
function paintCodeWheel() {
  const turn = codeWheel.turn + codeWheel.dragged, path = codeWheel.question?.path;
  if (!codeWheel.paint || codeWheel.painted === `${turn} ${path}`) return;
  codeWheel.paint(turn, path);
  codeWheel.painted = `${turn} ${path}`;
}

function turnCodeWheel(positions) {
  const all = codeWheel.data.positions;
  codeWheel.turn = (((codeWheel.turn + positions) % all) + all) % all;
  paintCodeWheel();
  try { localStorage.setItem(codeWheelTurnKey, String(codeWheel.turn)); } catch { /* Storage is a convenience. */ }
}

function renderCodeWheel() {
  if (!state.codeWheel && !codeWheel.ended) {
    // The prompt is over. The next one starts afresh.
    Object.assign(codeWheel, { question: undefined, word: "", tries: 0, forwarded: 0, message: "", away: false });
  } else if (state.codeWheel && !codeWheel.question && codeWheel.data) {
    codeWheel.question = codeWheel.data.questions.find(({ number }) => number === state.codeWheel.number);
  }
  // A word the Journal gives in runes: the card shows those runes and their path.
  if (!state.codeWheel && Number.isInteger(state.codeWheelHint) && codeWheel.data) {
    codeWheel.question = codeWheel.data.questions.find(({ number }) => number === state.codeWheelHint);
  }
  // Runes coming onto the screen bring the wheel up by itself; their leaving closes it.
  const runesNow = runesOnScreen();
  if (runesNow && !codeWheel.runesSeen) codeWheel.tool = true;
  if (!runesNow) codeWheel.tool = false;
  codeWheel.runesSeen = runesNow;
  // Classic has no wheel.
  if (!enhanced) codeWheel.tool = false;
  const mode = codeWheel.ended ? "ended" : codeWheelAsking() ? (codeWheel.away ? "away" : "question")
    : codeWheelTool() ? "tool" : undefined;
  wheelToggle.hidden = !enhanced || !(codeWheelAsking() || runesOnScreen());
  wheelToggle.disabled = codeWheel.ended || !codeWheel.data || Boolean(state.stopped) || Boolean(state.journal);
  wheelToggle.setAttribute("aria-expanded", String(mode === "question" || mode === "tool"));
  wheelSection.hidden = !mode;
  if (!mode) {
    delete wheelSection.dataset.mode;
    return;
  }
  wheelSection.dataset.mode = mode;
  document.querySelector("#wheel-ended").hidden = !codeWheel.ended;
  wheel.hidden = codeWheel.ended;
  document.querySelector("#wheel-panel").hidden = codeWheel.ended;
  if (codeWheel.ended) return;
  paintCodeWheel();
  document.querySelector("#wheel-question").style.display = codeWheel.question ? "" : "none";
  document.querySelector("#wheel-hint").style.display = mode === "tool" && codeWheel.question ? "" : "none";
  if (!codeWheel.question) return;
  const { espruar, dethek, path } = codeWheel.question;
  for (const [id, source] of [["#wheel-espruar", codeWheelArt("espruar", espruar)],
    ["#wheel-dethek", codeWheelArt("dethek", dethek)], ["#wheel-path", `/code-wheel/path-${path}.png`]]) {
    const image = document.querySelector(id);
    if (image.getAttribute("src") === source) continue;
    image.src = source;
  }
  // Put away, the card says whether its runes are the ones on the game's screen above it.
  document.querySelector("#wheel-asked").textContent = codeWheel.tries ? "A new question:" : "The question:";
  document.querySelector("#wheel-word").textContent = codeWheel.word;
  document.querySelector("#wheel-message").textContent = codeWheel.message;
}

function waitForGamePoll() {
  return new Promise(done => setTimeout(done, characterMaximization ? 12 : 40));
}

async function waitForGameTurn(allowed, deadline) {
  while (performance.now() < deadline && !state.stopped && allowed()) {
    if (state.ready && !posting && renderingSequence === undefined) return true;
    await waitForGamePoll();
  }
  return false;
}

/** Give the game one key, once it is waiting for one, and wait until it has taken it. */
async function sendToGameInTurn(key, allowed = () => true) {
  const deadline = performance.now() + 15_000;
  while (await waitForGameTurn(allowed, deadline) && allowed()) {
    const sequence = state.sequence;
    if (await send(key)) {
      while (state.sequence === sequence && performance.now() < deadline && !state.stopped && allowed()) await waitForGamePoll();
      return state.sequence !== sequence;
    }
    await waitForGamePoll();
  }
  return false;
}

async function sendKeysToGame(keys) {
  codeWheel.busy = true;
  try {
    for (const key of keys) if (!await sendToGameInTurn(key)) return false;
    return true;
  } finally {
    codeWheel.busy = false;
  }
}

async function submitCodeWord() {
  const typed = codeWheel.word;
  if (!typed) return;
  // Whatever was typed into the game's own input line in Classic display is rubbed out first.
  const rubOut = Array(codeWheel.forwarded).fill("backspace");
  if (!codeWheel.enforce || typed.toUpperCase() === codeWheelWord(codeWheel.question)) {
    codeWheel.message = "";
    renderCodeWheel();
    // The game reads the word as typed keys and then Enter, and goes on.
    await sendKeysToGame([...rubOut, ...[...typed.toLowerCase()].map(letter => letter === "j" ? "key j" : letter), "enter"]);
    return;
  }
  codeWheel.tries++;
  codeWheel.word = "";
  codeWheel.message = "Sorry, that's incorrect.";
  if (codeWheel.tries >= codeWheelTries) {
    codeWheel.ended = true;
  } else {
    // The first release draws a new question for each try.
    const { questions } = codeWheel.data;
    codeWheel.question = questions[Math.floor(Math.random() * questions.length)];
  }
  renderCodeWheel();
  if (rubOut.length && !codeWheel.ended) {
    await sendKeysToGame(rubOut);
    codeWheel.forwarded = 0;
  }
}

/**
 * A key pressed while the wheel is in view, or while the page is taking the code word with the
 * wheel put away. Returns true when the wheel took it.
 */
function codeWheelKey(event) {
  if (event.target instanceof HTMLButtonElement && ["Enter", " "].includes(event.key)) return false;
  // F10 still changes the display.
  if (event.key === "F10") return false;
  const turning = event.key === "ArrowLeft" || event.key === "ArrowRight";
  const letter = /^[a-z0-9]$/i.test(event.key);
  if (!codeWheel.ended && event.key === "Escape") {
    // Escape puts the wheel away. At the question, where every letter belongs to the word, it also brings it back.
    event.preventDefault();
    if (!event.repeat) toggleCodeWheel();
    return true;
  }
  if (!codeWheel.ended && !codeWheelAsking()) {
    // Up beside runes on screen. Left and Right turn the disc; every other key goes to the game, so the
    // player can type the word the runes spell while the wheel is still up.
    if (!turning) return false;
    turnCodeWheel(event.key === "ArrowLeft" ? -1 : 1);
    event.preventDefault();
    return true;
  }
  // No other key reaches the game's input line from here.
  if (!turning && !letter && event.key !== "Backspace" && event.key !== "Enter") return true;
  event.preventDefault();
  if (codeWheel.ended || codeWheel.busy || !codeWheel.question) return true;
  if (turning) turnCodeWheel(event.key === "ArrowLeft" ? -1 : 1);
  else if (event.key === "Backspace") codeWheel.word = codeWheel.word.slice(0, -1);
  else if (event.key === "Enter") { if (!event.repeat) void submitCodeWord(); }
  else if (!event.repeat && codeWheel.word.length < codeWheelLetters) codeWheel.word += event.key.toUpperCase();
  if (!turning) renderCodeWheel();
  return true;
}

for (const control of ["#wheel-toggle", "#wheel-close", "#wheel-open"]) {
  document.querySelector(control).addEventListener("click", toggleCodeWheel);
}
document.querySelector("#wheel-translate").addEventListener("click", () => {
  codeWheelTranslate();
  screen.focus({ preventScroll: true });
});

{
  // Dragging turns the inner disc with the pointer, and it settles on the nearest position.
  let drag;
  const pointerAngle = event => {
    const box = wheel.getBoundingClientRect();
    return Math.atan2(event.clientY - box.top - box.height / 2, event.clientX - box.left - box.width / 2) * 180 / Math.PI;
  };
  wheel.addEventListener("pointerdown", event => {
    if (codeWheel.busy) return;
    drag = { last: pointerAngle(event), turned: 0 };
    wheel.setPointerCapture(event.pointerId);
    wheel.classList.add("turning");
  });
  wheel.addEventListener("pointermove", event => {
    if (!drag) return;
    const now = pointerAngle(event);
    // Add up small steps, so a drag across the left side does not jump a whole turn.
    drag.turned += ((now - drag.last + 540) % 360) - 180;
    drag.last = now;
    codeWheel.dragged = drag.turned / 10;
    paintCodeWheel();
  });
  const release = () => {
    if (!drag) return;
    wheel.classList.remove("turning");
    codeWheel.dragged = 0;
    turnCodeWheel(Math.round(drag.turned / 10));
    drag = undefined;
  };
  wheel.addEventListener("pointerup", release);
  wheel.addEventListener("pointercancel", release);
  wheel.addEventListener("wheel", event => {
    event.preventDefault();
    if (!codeWheel.busy && event.deltaY) turnCodeWheel(Math.sign(event.deltaY));
  }, { passive: false });
}

async function send(key) {
  const endsVoice = keyEndsVoice;
  keyEndsVoice = undefined;
  if (codeWheel.ended) return;
  if (!state.ready || posting || state.stopped) return;
  if (!key.startsWith(":")) playSinceSave = true;
  // Movement can be sent while the last step is still being painted, so the
  // next camera tween can start before the previous paint finishes.
  const journalInput = state.journal && (key === "j" || key.startsWith("track "));
  if (renderingSequence === state.sequence && !repeatingKeys.has(key) && !journalInput) return;
  heldPoseAtInput = !animationFrame && !tileArt.hidden
    ? tileArt.querySelector(".encounter-portrait")?.dataset.heldPose : undefined;
  if (endsVoice && currentVoice) {
    pendingVoiceStop = { voice: currentVoice, reason: endsVoice, frame: state.frame, queued: [...narrationQueue] };
  }
  // An approaching encounter plays out: on DOS the game is busy drawing it and acts on no key (#129).
  if (animationFrame?.approach) return;
  pendingNarrationKey = key.startsWith(":") || activeTravel ? undefined : key.replace(/^key /, "");
  // Asking for more of an animation the game plays by itself leaves the clips playing (#125).
  if (animationFrame && !(key === ":poll" && state.presentationPolling)) {
    narrationKey = pendingNarrationKey;
    finishAnimation();
    showScreen();
  }
  posting = true;
  if (!(key === ":poll" && state.presentationPolling)) selfPlayingBatchAt = performance.now();
  const sequence = state.sequence;
  try {
    // On this branch the page checks the word and shows the wheel over the game picture, so the
    // game's own check and the wheel frame below the picture are never switched on. Their code
    // is kept so the two approaches can be compared.
    const startWheel = false;
    const headers = { "X-POR-Frame": String(sequence), "X-POR-Page": pageId, "X-POR-Presentation": enhanced ? "enhanced" : "classic",
      "X-POR-Autosave": autosaveControl.checked ? "on" : "off", "X-POR-Options-Off": [aimEnemiesSetting.checked ? "" : "aim-enemies", typedAnswersSetting.checked ? "typed-answers" : "", returnThrownSetting.checked ? "" : "return-thrown", ...shopFilterWords()].filter(Boolean).join(",") };
    if (startWheel) headers["X-POR-Code-Wheel"] = "enhanced";
    const result = await gameFetch("/key", {
      method: "POST", headers, body: startWheel ? "backspace" : key,
    });
    if (startWheel && result.ok) wheelStartup = true;
    if (state.sequence === sequence && (result.ok || result.status === 409)) state.ready = false;
    if (result.ok && state.codeWheel) {
      // Keep count of what the game's own input line holds while it asks for the code word.
      if (key === "backspace") codeWheel.forwarded = Math.max(0, codeWheel.forwarded - 1);
      else if (/^(?:key )?[a-z0-9]$/i.test(key)) codeWheel.forwarded++;
    }
    if (!result.ok) {
      pendingVoiceStop = undefined;
      pendingNarrationKey = undefined;
      heldPoseAtInput = undefined;
    }
    return result.ok;
  } catch {
    heldPoseAtInput = undefined;
    pendingNarrationKey = undefined;
    status.textContent = "Waiting for the local game runner…";
  } finally {
    posting = false;
  }
}

// This window's name for the game server. The newest window to start plays the game; an older one
// is told it has been superseded and stops, so nothing plays twice.
const pageId = Math.random().toString(36).slice(2) + Date.now().toString(36);
let pageClaimed = false;
let superseded = false;
function showSuperseded() {
  if (superseded) return;
  superseded = true;
  stopVoice(true, "superseded by another window");
  stopEffect();
  document.body.innerHTML = '<main style="height:100vh;display:grid;place-items:center;background:#0b0d16;color:#f1dfae;font:1.3rem Georgia,serif;text-align:center">'
    + '<p>Pool of Radiance is open in another window.<br>You can close this one.</p></main>';
}

async function poll() {
  try {
    const response = await gameFetch(`/state?after=${state.sequence}`, { headers: { "X-POR-Page": pageId, ...(pageClaimed ? {} : { "X-POR-Claim": "1" }) } });
    pageClaimed = true;
    const next = await response.json();
    if (next.superseded) { showSuperseded(); return; }
    if (lastSoundId === null) lastSoundId = next.soundId ?? 0;
    if (lastTextId === null) lastTextId = next.textId ?? 0;
    if (initialNarrationId === null) initialNarrationId = next.narrationId ?? 0;
    const changed = next.sequence !== state.sequence;
    // A frame that follows one of an animation the game plays by itself carries the clips after it.
    const continuesAnimation = changed && Boolean(state.presentationPolling);
    if (changed) {
      narrationKey = pendingNarrationKey;
      pendingNarrationKey = undefined;
      // The guest leaves its picture in place for this notice. Keep the pose the player acted on.
      const previousPose = heldPoseAtInput ?? battleNoticePose;
      const samePortrait = next.portrait === state.portrait ||
        (state.portraitAssetKey && next.portraitAssetKey === state.portraitAssetKey);
      const battleNotice = previousPose && samePortrait &&
        /^ABATTLEBEGINS[.!]*$/i.test(next.text?.filter(([cell]) => cell >= 960)
          .map(([, character]) => String.fromCharCode(character)).join("").replace(/\s/g, ""));
      battleNoticePose = battleNotice ? previousPose : undefined;
      const incomingPose = previousPose ?? retainedMenuPose ?? state.portrait;
      retainedMenuPose = next.portrait === state.portrait ? retainedMenuPose :
        retainedPittMenuPose(incomingPose, next.portrait) ?? retainedCaptivePenMenuPose(incomingPose, next.portrait) ??
        retainedAuctionMenuPose(incomingPose, next.portrait);
      heldPoseAtInput = undefined;
      state = next;
    } else Object.assign(state, next);
    settlePresentation();
    syncMoveTarget(discreteExplorationPose(state));
    const showWheel = wheelStartup && Number.isInteger(state.codeWheelQuestion) && !state.stopped;
    if (showWheel) {
      const url = `/code-wheel?challenge=1&question=${state.codeWheelQuestion + 1}`;
      if (bootWheel.getAttribute("src") !== url) bootWheel.src = url;
    }
    const restoreGameFocus = !showWheel && document.activeElement === bootWheel;
    bootWheel.hidden = !showWheel;
    document.documentElement.classList.toggle("code-wheel-open", showWheel);
    if (restoreGameFocus) screen.focus({ preventScroll: true });
    // Opening the map focuses Exit. An encounter with the map still open needs Enter and the
    // menu letters on the game, not on that button (#588).
    if (!automap.hidden && !exploringMenu() && document.activeElement instanceof HTMLElement && automap.contains(document.activeElement)) {
      screen.focus({ preventScroll: true });
    }
    closeJournal.disabled = !state.ready || Boolean(state.presentationPolling) || Boolean(state.stopped);
    autoTrack.disabled = closeJournal.disabled;
    mapToggle.disabled = !state.exploration && !(enhanced && state.travel && travelArtReady);
    journalToggle.disabled = closeJournal.disabled;
    void syncAutomap();
    offerLegacyAutomap();
    renderCodeWheel();
    if (changed && pendingVoiceStop) {
      const { voice, reason, frame, queued } = pendingVoiceStop;
      pendingVoiceStop = undefined;
      if (voice === currentVoice && frame !== state.frame) {
        // The game acted on the key: the line ends, with the lines that were waiting behind it at the
        // key press. A narration the game has sent since then is the new screen's and plays next.
        const since = narrationQueue.filter(line => !queued.includes(line));
        narrationQueue = narrationQueue.filter(line => queued.includes(line));
        stopVoice(true, reason);
        narrationQueue = since;
        playNextNarration();
      }
    }
    if (changed) {
      renderJournal();
      playAnimation(continuesAnimation);
      if (state.automaticCombat || state.battleEntryPolling || state.presentationPolling) {
        quickPollAfter = performance.now() + 160 +
          presentedClips().reduce((total, frame) => total + (frame.durationMs ?? 120), 0);
      }
    }
    // Show the battle notice or automatic turn before asking the game for the next frame. A
    // self-playing animation (#121) can ask immediately, while the current clips play (#125).
    if (narrationHeldClip && !narrationHoldsView(narrationHeldClip)) {
      narrationHeldClip = undefined;
      advanceAnimation?.();
    }
    const shown = !animationFrame && performance.now() >= quickPollAfter;
    const battlePoll = (state.automaticCombat || state.battleEntryPolling) && shown;
    if ((battlePoll || state.presentationPolling) && !narrationHoldsView(animationFrame) &&
      !narrationHoldsView(state) && !state.journal && !codeWheelTool() && state.ready && combatLogPanel.hidden && keyCardPanel.hidden) {
      void send(":poll");
    }
    if (!enhanced && state.titlePolling) scheduleTitlePoll();
    // A long rest goes on by itself on the Rest menu (#379).
    if (state.restPolling && state.ready && !state.journal) void send(":travel-poll");

    void advanceLoadRequest();
    void advanceQuickLoad();
    followTravel();
    if (renderingSequence === undefined) renderTravelMap();
    playPendingSounds();
    playTitleCue();
    playPendingVoice();
    if (state.crash) showCrash(state.crash);
    status.textContent = state.crash?.notice ?? state.stopped ?? state.notice ??
      (codeWheel.ended ? "The game has ended. Reload the page to start again." : undefined) ??
      codeWheelStatus() ??
      (waitingForFerryPayer(activeTravel) ? "Choose who pays 1 platinum for Sokal Keep. Esc to stop travel." : undefined) ??
      (activeTravel && `Traveling toward ${activeTravel.label}… Esc to stop.`) ??
      (!travelMap.hidden && state.ready && state.travel ? "Select a highlighted destination or use the arrow keys." : undefined) ??
      (state.ready && state.developerVictoryAvailable ? "F9 wins the fight (developer mode)." : undefined) ??
      ((state.automaticCombat || state.battleEntryPolling) && !state.journal ? "Combat in progress…"
        : state.ready && !state.presentationPolling ? "Arrows or keypad to move. Enter to confirm." : "Game running…");
  } catch {
    status.textContent = "Waiting for the local game runner…";
  }
  setTimeout(poll, characterMaximization ? 18 : 100);
}

// J and M belong to the game wherever it reads letters: Move, Magic, Mins, a typed name,
// jewelry, Join. The journal and map shortcuts apply only at these original command
// menus, and only for a letter the menu does not use. The buttons work everywhere.
const hostShortcutMenus = new Set([
  "Area Cast View Encamp Search Look",
  "Cast View Encamp Search Look",
  "Camp: Save View Magic Rest Alter Exit",
]);
function commandRow() {
  const row = Array(40).fill(" ");
  for (const [cell, character] of state.text ?? []) if (cell >= 960) row[cell - 960] = String.fromCharCode(character);
  return row.join("").replace(/\s+/g, " ").trim();
}
/** The original exploration command line. The automap keeps its own keys only while this is up. */
function exploringMenu(menu = commandRow()) {
  return /(?:Area )?Cast View Encamp Search Look$/.test(menu);
}
/**
 * Enhanced Up and Down in the original's selection screens. There the original moves the highlight
 * with Home (the one before, from the first to the last) and End (the next, from the last to the
 * first) and ignores the arrows, so Enhanced sends Home and End for them. Classic sends the arrows
 * as they are, and the walking and combat menus are on neither list, so there the arrows still move.
 *
 * A roster menu picks a party member from the list under "Name AC HP" (the main party menu, Camp,
 * Magic, the treasure and Take menus, shops, temples, and the questions that ask who). The command
 * rows are the original's own strings; the words in brackets are the ones it leaves out when they
 * do not apply. A selection menu picks a row of its own list: a character to add, a coin type, a
 * spell (Cast, also in combat, Memorize, Scribe or Learn), or an item of the loot.
 */
const arrowRosterMenus = [
  /^Choose a function$/,
  /^Camp: Save View Magic Rest Alter Exit$/,
  /^Cast Memorize Scribe Display Rest Exit$/,
  /^View (?:Take )?Pool (?:Share )?Exit$/,
  /^Take: (?:Money )?(?:Items )?Exit$/,
  /^(?:Buy|Heal) View (?:Take )?Pool (?:Share )?Appraise Exit$/,
  /^(?:WHO WILL (?:PAY|GAMBLE)\? |Cast Spell on whom )Select(?: Exit)?$/,
];
const arrowSelectionMenus = [
  /^Add a character: Add Exit$/,
  /^Select type of coin Exit$/,
  /^Choose Spell: (?:Cast|Memorize|Scribe|Learn) (?:Next )?(?:Prev )?Exit$/,
];
function arrowSelects(menu = commandRow(), screen = gameMenuText()) {
  if (arrowSelectionMenus.some(pattern => pattern.test(menu))) return true;
  if (/^Items: Take (?:Next )?(?:Prev )?Exit$/.test(menu)) return screen.trimStart().startsWith("Loot ");
  return arrowRosterMenus.some(pattern => pattern.test(menu)) && / Name AC HP /.test(` ${screen} `);
}
function hostShortcutFree(letter) {
  const menu = commandRow();
  return hostShortcutMenus.has(menu) &&
    !menu.split(" ").some(word => word[0].toLowerCase() === letter);
}

const commands = {
  ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
  Home: "home", PageUp: "pageup", End: "end", PageDown: "pagedown",
  Enter: "enter", Escape: "escape", " ": "space", Backspace: "backspace",
  ",": ",", ".": ".",
};
const keypadDirections = {
  Numpad1: "end", Numpad2: "down", Numpad3: "pagedown",
  Numpad4: "left", Numpad6: "right",
  Numpad7: "home", Numpad8: "up", Numpad9: "pageup",
};
/** The keys whose repeats reach the game: moving, turning and stepping through a list. */
const repeatingKeys = new Set(["up", "down", "left", "right", "home", "end", "pageup", "pagedown"]);
/**
 * True when a held key's repeat goes to the game: only a movement key, and never into the page's
 * own windows. A held Enter is one press: in Chrome, Enter held on Rolf's first passage also
 * skipped the second the moment it appeared (#77), and the narration of every passage matters.
 */
function repeatsToGame(event) {
  if (event.altKey || !bootWheel.hidden || activeTravel || !phlanApproaches.hidden || state.journal) return false;
  return repeatingKeys.has(keypadDirections[event.code] ?? commands[event.key]);
}
closeJournal.addEventListener("click", () => send("j"));
autoTrack.addEventListener("click", () => send("track auto"));
presentation.addEventListener("click", () => {
  togglePresentation();
  if (journal.hidden) screen.focus({ preventScroll: true });
});
mapToggle.addEventListener("click", toggleAutomap);
closeMap.addEventListener("click", toggleAutomap);
closeTravelMap.addEventListener("click", toggleAutomap);
document.querySelector("#close-phlan-approaches").addEventListener("click", closePhlanApproaches);
markMap.addEventListener("click", markCurrentLocation);
localMap.addEventListener("click", () => {
  // Local always comes back to the party's own map.
  if (mapFocus) { mapFocus = undefined; mapSelection = undefined; }
  mapMode = "local";
  renderAutomap();
});
mapJournal.addEventListener("click", () => void showSquareInJournal());
regionMap.addEventListener("click", () => { mapMode = "region"; renderAutomap(); });
mapPictureButton.addEventListener("click", () => void saveMapPicture());
atlasMap.addEventListener("click", () => { mapMode = "atlas"; renderAutomap(); });
atlasSheet.addEventListener("change", renderAutomap);
window.addEventListener("keydown", (event) => {
  if (originalFilesRestartKey(event) || !document.querySelector("#storage-error").hidden) return;
  if (characterMaximization && event.key !== "F10") {
    if (event.key === "Escape") characterMaximization.abort();
    if (!event.ctrlKey && !event.metaKey && !event.altKey) event.preventDefault();
    return;
  }
  resumeBlockedAudio();
  if (!settingsPanel.hidden) {
    if (event.key === "Escape") {
      event.preventDefault();
      toggleSettings();
      return;
    }
    if (!event.repeat && !event.isComposing && !event.ctrlKey && !event.altKey && !event.metaKey &&
        /^[a-z]$/i.test(event.key)) {
      const code = "idspispopd";
      combatCodeKeys = (combatCodeKeys + event.key.toLowerCase()).slice(-code.length);
      if (combatCodeKeys === code) {
        combatCodeKeys = "";
        const notice = document.querySelector("#combat-code-status");
        void send(":idspispopd").then(ok => {
          notice.hidden = false;
          notice.textContent = ok ? "F9 combat victory enabled for this session." : "Wait for the game prompt and enter the code again.";
        });
      }
      if (!(event.target instanceof HTMLElement && event.target.closest("#settings"))) event.preventDefault();
      return;
    }
    if (event.key !== "Shift" && !event.repeat) combatCodeKeys = "";
  }
  if (event.key !== "F10" && event.target instanceof HTMLElement && event.target.closest("#settings")) return;
  // On the publisher screen a key goes to the title, and no further: the game is at its title
  // already, and a key sent to it there leaves the title unseen (#127). The browser keeps its own keys.
  if (publisherSplashUp() && event.key !== "F10" && !event.ctrlKey && !event.metaKey) {
    event.preventDefault();
    leavePublisherSplash();
    return;
  }
  const advancingCoveredPrint = currentVoice?.dataset.queuedNarration === "true" && ["Enter", " "].includes(event.key);
  // A key ends the line only when the game acts on it. The key press names the reason; send() notes
  // the screen when the key goes to the game, and poll() ends the voice if the game's next frame
  // differs. A key that is never sent, or that the game ignores, leaves the narration alone.
  keyEndsVoice = currentVoice && event.key !== "F10" && !advancingCoveredPrint ? `key ${event.key}` : undefined;
  queueMicrotask(() => { keyEndsVoice = undefined; });
  // While the Enhanced code wheel is in view it takes the arrows, the word and Enter.
  // A held arrow keeps turning the disc.
  // With runes on screen Escape brings the put-away wheel back.
  if (enhanced && runesOnScreen() && !codeWheelShown() && !codeWheelAsking() && event.key === "Escape" && !event.repeat) {
    event.preventDefault();
    toggleCodeWheel();
    return;
  }
  if ((codeWheelShown() || codeWheelAsking()) && !event.ctrlKey && !event.metaKey && !event.altKey && codeWheelKey(event)) return;
  // Ctrl keys stay with the browser. The original acts on Ctrl-S (sound on and off), which the
  // page's own sound settings offer, and on Ctrl-D and Ctrl-C only when started as STING (#77).
  if (event.ctrlKey || event.metaKey) return;
  // A held movement key repeats, as the BIOS repeats it on DOS. send() drops a press while one is
  // in flight, so holding a key never stacks presses up (#77). Other keys are one press per hold.
  if (event.repeat && !repeatsToGame(event)) return;
  if (!bootWheel.hidden && event.key !== "F10") {
    const key = wheelKey(event.key);
    if (key) {
      event.preventDefault();
      void send(key);
    }
    return;
  }
  if (activeTravel && (event.key === "Escape" || keypadDirections[event.code] || commands[event.key] || /^[a-z0-9]$/i.test(event.key))) {
    if (event.key === "Escape" || !waitingForFerryPayer(activeTravel)) {
      activeTravel = undefined;
      renderTravelMap();
      if (event.key === "Escape") { event.preventDefault(); return; }
    }
  }
  if (event.altKey) {
    if (!event.shiftKey && !state.journal && (event.code === "KeyQ" || event.code === "KeyM")) {
      event.preventDefault();
      void send(event.code === "KeyQ" ? "alt-q" : "alt-m");
    }
    return;
  }
  if (event.key === "F10") {
    event.preventDefault();
    togglePresentation();
    return;
  }
  if (event.key === "F9" && state.developerVictoryAvailable && automap.hidden) {
    event.preventDefault();
    void send(":win-combat");
    return;
  }
  // On Phlan's list, M is its own More command.
  if (enhanced && event.key.toLowerCase() === "m" && !event.shiftKey && phlanApproaches.hidden &&
      (!automap.hidden || travelExpanded || !travelMap.hidden || hostShortcutFree("m"))) {
    event.preventDefault();
    toggleAutomap();
    return;
  }
  if (travelExpanded) {
    if (event.key === "Escape") {
      event.preventDefault();
      if (phlanApproaches.hidden) toggleAutomap();
      else closePhlanApproaches();
      return;
    }
    if (!phlanApproaches.hidden) {
      const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
      const command = { c: chooseApproach, m: phlanMore, b: closePhlanList, e: closeTravelMap }[event.key.toLowerCase()];
      if (step) stepApproach(step);
      else if (command && !event.ctrlKey && !event.metaKey && !command.disabled) command.click();
      else return;
      event.preventDefault();
      return;
    }
  }
  if (!automap.hidden) {
    if (event.key === "Escape") {
      event.preventDefault();
      toggleAutomap();
      return;
    }
    // While exploring, the map keeps P and swallows keys that are not movement, so notes and
    // walking stay on the map. An encounter, a fight, or any other prompt is the original game's:
    // those keys (and Parlay's P) reach it with the map still open (#588).
    if (exploringMenu()) {
      if (event.key.toLowerCase() === "p" && !event.shiftKey && !(event.target instanceof HTMLElement && event.target.closest("#map-note-editor"))) {
        event.preventDefault();
        void saveMapPicture();
        return;
      }
      // Movement still reaches the game so the party arrow can tween while the map is open.
      const move = keypadDirections[event.code] ?? commands[event.key];
      if (repeatingKeys.has(move)) {
        event.preventDefault();
        void send(move);
      }
      return;
    }
  }
  if (event.target instanceof HTMLButtonElement && ["Enter", " "].includes(event.key)) return;
  // In Classic, J reaches the original game like any other key.
  if (event.key.toLowerCase() === "j" && !event.shiftKey && (state.journal || enhanced && hostShortcutFree("j"))) {
    event.preventDefault();
    void send("j");
    return;
  }
  if (state.journal) {
    if (event.key === "Escape") void send("j");
    return;
  }
  if (choosingMenuRow) { event.preventDefault(); return; }
  const key = keypadDirections[event.code] ?? commands[event.key] ?? (/^[a-z0-9]$/i.test(event.key) ? event.key : null);
  if (!key) return;
  event.preventDefault();
  if (key.toLowerCase() === "x" && modifyingCharacter()) {
    void maximizeCharacter();
    return;
  }
  if (key.toLowerCase() === "f" && campFixOffered()) {
    void fixParty();
    return;
  }
  if (key.toLowerCase() === "f" && campFixExplained()) {
    explainFix();
    return;
  }
  if (enhanced && (key === "up" || key === "down") && (arrowSelects() || menuChoices(state).length)) {
    void send(key === "down" ? "end" : "home");
    return;
  }
  void send(key.toLowerCase() === "j" ? `key ${key}` : key);
});
function wheelKey(key) {
  return key === "Enter" ? "enter" : key === "Backspace" ? "backspace" :
    typeof key === "string" && /^[a-z0-9]$/i.test(key) ? `key ${key}` : undefined;
}
window.addEventListener("message", ({ source, origin, data }) => {
  if (bootWheel.hidden || source !== bootWheel.contentWindow || origin !== location.origin) return;
  const key = wheelKey(data?.codeWheelKey);
  if (key) void send(key);
});
const crashBox = document.querySelector("#crash-error");
const crashMessage = document.querySelector("#crash-message");
const crashPath = document.querySelector("#crash-path");
const crashSaveButton = document.querySelector("#crash-save");
let crashShown;
function downloadCrashReport(crash) {
  const blob = new Blob([crash.report], { type: "text/plain" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = crash.name || "por-crash.txt";
  link.click();
  URL.revokeObjectURL(link.href);
}
async function keepCrashReport(crash) {
  if (crash.reportPath) return crash.reportPath;
  if (window.porElectron?.writeCrashReport) {
    try { return await window.porElectron.writeCrashReport(crash.name, crash.report); }
    catch (error) { console.error("Cannot write the crash report", error); }
  }
  try {
    const key = "por.crash-report.v1";
    localStorage.setItem(key, JSON.stringify({ name: crash.name, report: crash.report }));
  } catch {}
  downloadCrashReport(crash);
  return crash.name ? `your download folder, as ${crash.name}` : "your download folder";
}
function showCrash(crash) {
  if (!crashBox || crashShown === crash.report) return;
  crashShown = crash.report;
  crashMessage.textContent = crash.notice || "The game stopped because of an error.";
  crashPath.textContent = crash.reportPath ? `Error report: ${crash.reportPath}` : "The error report is being saved.";
  crashSaveButton.hidden = !/recovery save/i.test(crash.recovery || "");
  crashBox.hidden = false;
  crashSaveButton.hidden ? document.querySelector("#crash-download").focus({ preventScroll: true })
    : crashSaveButton.focus({ preventScroll: true });
  void keepCrashReport(crash).then((path) => {
    if (path) crashPath.textContent = `Error report: ${path}. Attach that file to a GitHub issue.`;
  });
}
document.querySelector("#crash-save")?.addEventListener("click", () => {
  crashMessage.textContent = state.crash?.recovery || "The recovery save is ready. Restart the game and choose Continue.";
});
document.querySelector("#crash-download")?.addEventListener("click", () => {
  if (state.crash) downloadCrashReport(state.crash);
});
document.querySelector("#crash-close")?.addEventListener("click", () => { crashBox.hidden = true; screen.focus({ preventScroll: true }); });
window.addEventListener("keydown", (event) => {
  if (crashBox?.hidden) return;
  if (event.key === "Escape" || event.key === "Enter") {
    event.preventDefault();
    crashBox.hidden = true;
  }
}, true);
void poll();
