// Update notice (#532): the desktop app's newest release on GitHub, compared with the running version.
// Used by tools/electron/main.ts (the one request) and tools/play.js (the notice at the title).
// Idea: jjanow's OpenGoldBox (an update check at start, with UPDATE NOW and LATER).

/** The parts of a version such as 0.1.0-beta.4 or v1.2.3: numbers, then the pre-release ([] for none). */
function parts(version) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(String(version).trim());
  if (!match) return undefined;
  return { core: match.slice(1, 4).map(Number), pre: match[4] ? match[4].split(".") : [] };
}

/** True when `candidate` is a later version than `current` (semantic version order). */
export function isNewer(candidate, current) {
  const a = parts(candidate), b = parts(current);
  if (!a || !b) return false;
  for (let index = 0; index < 3; index++) if (a.core[index] !== b.core[index]) return a.core[index] > b.core[index];
  if (!a.pre.length || !b.pre.length) return !a.pre.length && b.pre.length > 0;
  for (let index = 0; index < Math.max(a.pre.length, b.pre.length); index++) {
    const x = a.pre[index], y = b.pre[index];
    if (x === undefined) return false;
    if (y === undefined) return true;
    if (x === y) continue;
    const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
    if (nx && ny) return Number(x) > Number(y);
    if (nx !== ny) return !nx;
    return x > y;
  }
  return false;
}

/** From the releases API's list, the newest published release later than `current`, or undefined. */
export function newerRelease(releases, current) {
  const published = (Array.isArray(releases) ? releases : []).filter((release) => !release.draft && parts(release.tag_name));
  const newest = published.reduce((best, release) => !best || isNewer(release.tag_name, best.tag_name) ? release : best, undefined);
  if (!newest || !isNewer(newest.tag_name, current)) return undefined;
  return { version: newest.tag_name.replace(/^v/, ""), notes: notesSummary(newest.body), url: newest.html_url };
}

/** The first few plain lines of a release's notes, for the game font. */
export function notesSummary(body, lines = 3) {
  return String(body ?? "").split(/\r?\n/).map((line) => line.replace(/[#*_`>]|\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\s*-\s*/, "").trim())
    .filter(Boolean).slice(0, lines).map((line) => line.length > 90 ? `${line.slice(0, 87)}...` : line);
}
