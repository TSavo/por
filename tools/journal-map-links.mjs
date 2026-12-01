// Journal and map links (#397). A journal marker on the discovered map remembers the journal leads the
// party learned on that square (tools/automap.ts). These helpers find a lead's square for the
// journal's Map command, and a square's leads for the map's Journal command. Only squares the party
// has explored carry markers, so nothing here can point at an undiscovered place.

/** Every floor of the discovered map, with the area and floor it belongs to. */
function* floors(maps) {
  for (const [area, map] of Object.entries(maps ?? {})) {
    yield { area: Number(area), mapId: undefined, floor: map };
    for (const [mapId, floor] of Object.entries(map.floors ?? {})) yield { area: Number(area), mapId: Number(mapId), floor };
  }
}

/** Lead id to the first square whose journal marker remembers it. */
export function leadSquares(maps) {
  const squares = new Map();
  for (const { area, mapId, floor } of floors(maps)) {
    for (const marker of floor.markers ?? []) {
      if (marker.kind !== "journal") continue;
      for (const id of marker.leads ?? []) {
        if (!squares.has(id)) squares.set(id, { area, mapId, x: marker.x, y: marker.y });
      }
    }
  }
  return squares;
}

/** The leads remembered on one square of a floor, limited to those the journal names. */
export function squareLeads(floor, { x, y }, named) {
  const marker = (floor?.markers ?? []).find((m) => m.kind === "journal" && m.x === x && m.y === y);
  return (marker?.leads ?? []).filter((id) => named?.[id]);
}

/** The line under the map naming a square's leads, in the game's own words. */
export function leadLine(ids, named) {
  if (!ids.length) return "";
  const titles = ids.map((id) => named[id].done ? `${named[id].title} (done)` : named[id].title);
  return `Learned here: ${titles.join("; ")}`;
}

export const sameMap = (a, b) => Boolean(a && b) && a.area === b.area && (a.mapId ?? undefined) === (b.mapId ?? undefined);

/**
 * Where each council commission is done (#397: area clues): the areas whose own script marks the
 * commission's objective (docs/design/phlan-restoration-flags.txt, both releases). The packet's is the
 * outpost it goes to; the river's is Yarash's island as well as the pyramid's lower level, which the
 * Region map does not draw. The journal offers Region only for those of them the party has discovered.
 */
export const commissionPlaces = {
  slums: [20], sokal: [21], rescue: [1], auction: [18], graveyard: [10], kovel: [14], river: [22, 23],
  zhentil: [28], lizardmen: [16], kobolds: [13], nomads: [17], gate: [9], castle: [3, 4, 5, 6, 7], bane: [24],
  // Errands the journal also files as commissions, at the places their own words name.
  records: [15], textile: [2], ohlo: [20], bottle: [13], "bottle-vampire": [10],
};

/** A commission lead's places that the Region map shows: discovered, and drawn there. */
export function leadRegionAreas(leadId, discovered, drawn) {
  const commission = /^commission-([a-z-]+)$/.exec(leadId ?? "")?.[1];
  return (commissionPlaces[commission] ?? []).filter((area) => discovered.has(area) && drawn(area));
}
