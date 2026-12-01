// The whole battlefield (#517): draws a frame's `battlefield` (tools/battlefield-overview.ts) into a canvas,
// one square a cell: walls, floor, clouds, the party, enemies, the fallen, whose turn it is, and the
// part of the field the game's own view shows.

const colours = { wall: "#6b5a3a", floor: "#1c1a20", cloud: "#b8a830", party: "#4fc3f7", enemy: "#e05050", down: "#777", current: "#fff0cf", view: "#ad8545" };

export function drawBattlefield(canvas, field, scale = 4) {
  const { width, height, map, combatants, viewportOrigin } = field;
  canvas.width = width * scale;
  canvas.height = height * scale;
  const g = canvas.getContext("2d");
  g.clearRect(0, 0, canvas.width, canvas.height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const square = map[y * width + x];
    if (square === " ") continue;
    g.fillStyle = square === "#" ? colours.wall : square === "~" ? colours.cloud : colours.floor;
    g.fillRect(x * scale, y * scale, scale, scale);
  }
  for (const [x, y, size, party, down, current] of combatants) {
    g.fillStyle = down ? colours.down : party ? colours.party : colours.enemy;
    const side = Math.max(1, Math.min(size, 2)) * scale;
    g.fillRect(x * scale, y * scale, side, side);
    if (current) {
      g.strokeStyle = colours.current;
      g.lineWidth = 1;
      g.strokeRect(x * scale - 1.5, y * scale - 1.5, side + 3, side + 3);
    }
  }
  // The squares the game's battlefield shows now (7 by 7 from its origin).
  const [ox, oy] = viewportOrigin;
  g.strokeStyle = colours.view;
  g.lineWidth = 1;
  g.strokeRect(ox * scale + .5, oy * scale + .5, 7 * scale - 1, 7 * scale - 1);
}

/** The counts the panel's line gives: the party standing, enemies standing, the fallen. */
export function battlefieldCounts(field) {
  const standing = (party) => field.combatants.filter(([, , , side, down]) => side === party && !down).length;
  return { party: standing(1), enemies: standing(0), fallen: field.combatants.filter(([, , , , down]) => down).length };
}
