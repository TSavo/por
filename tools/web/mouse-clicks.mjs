// Mouse clicks for the Chrome checks of mouse play (#514): a click on a text cell of the game, and the
// keys the game then took, read from the runner's key trace (POR_KEY lines in the server's output).
import assert from "node:assert/strict";

const delay = (ms) => new Promise((done) => setTimeout(done, ms));

/** `output()` gives the server's output so far. Returns click helpers that assert the keys each click sent. */
export function mouseClicks(chrome, output) {
  const keys = () => (output().match(/^POR_KEY .*$/gm) ?? []).map((line) => { const key = line.slice(8).trim(); try { return JSON.parse(key); } catch { return key; } });
  const point = async (column, row) => JSON.parse(await chrome.evaluate(`(() => {
    const r = (gameText.hidden ? screen : gameText).getBoundingClientRect();
    return JSON.stringify([r.left + (${column} + .5) * r.width / 40, r.top + (${row} + .5) * r.height / 25]);
  })()`));
  const sent = [];
  /** Click text cell (column, row); the game must take exactly `want`. */
  async function click(column, row, want, seconds = 60) {
    const before = keys().length, sequence = await chrome.evaluate("state.sequence");
    const [x, y] = await point(column, row);
    await chrome.command("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await chrome.command("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await chrome.command("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
    await chrome.until("the game's answer", `state.sequence > ${sequence} && state.ready && !mouseSending && !choosingMenuRow`, seconds).catch(() => {});
    await delay(200);
    const taken = keys().slice(before);
    assert.deepEqual(taken, want, `the click at ${column},${row} sends ${want}`);
    sent.push(...want);
  }
  const word = async (name) => JSON.parse(await chrome.evaluate(`JSON.stringify(mousePlay.menuWords(state.text).find((e) => e.word === ${JSON.stringify(name)}) ?? null)`));
  /** Click a word of the command line; it must send that word's key. */
  async function clickWord(name, seconds) {
    const found = await word(name);
    assert.ok(found, `${name} is on the command line: ${await chrome.evaluate("commandRow()")}`);
    await click(found.start, 24, [found.key], seconds);
  }
  /** The first row (column, row) whose text matches `pattern`, or null. */
  const rowOf = async (pattern) => JSON.parse(await chrome.evaluate(`(() => { for (let row = 0; row < 24; row++) {
    const chars = Array(40).fill(" "); for (const [cell, c] of state.text) if (Math.floor(cell / 40) === row) chars[cell % 40] = String.fromCharCode(c);
    const line = chars.join(""); if (${pattern}.test(line)) return JSON.stringify([line.search(/\\S/), row]); } return "null"; })()`));
  return { keys, click, clickWord, word, rowOf, sent };
}
