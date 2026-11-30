// Levels with two bosses for the parity tests, built from a level with one boss through the wasm
// codec: valid ones with the bosses on opposite sides, ones with bosses anywhere, which the
// separation floor and the validity rules may reject, and the input that separates the bosses.

import type { Core } from "../src/core";
import type { Level } from "../src/level";
import { between, type Random } from "../src/rng";
import { DOWN, LEFT, type MaskAt, RIGHT, UP } from "./parity-support";

export const CODE_SECOND_BOSS_SIZE = 40;
export const CODE_SECOND_SPAWN_ORDER = 41;
export const CODE_SECOND_SPAWN_BOUNDS = 42;
export const CODE_SECOND_BOSS_PERIOD = 43;
export const CODE_SECOND_BOSS_SPAWN = 44;
export const CODE_BOSS_SPAWNS_OVERLAP = 45;

const MAX_ATTEMPTS = 200;

export function editorLevelOf(core: Core, bytes: Uint8Array): Level {
  const decoded = core.decodeLevel(bytes);
  if ("code" in decoded) throw new Error(`level bytes do not decode: code ${decoded.code}`);
  return decoded;
}

function spawnRect(random: Random, [xLow, xHigh]: readonly [number, number], [yLow, yHigh]: readonly [number, number]): Level["spawn"] {
  const x0 = between(random, xLow, xHigh);
  const y0 = between(random, yLow, yHigh);
  return { x0, y0, x1: x0 + between(random, 0, 4), y1: y0 + between(random, 0, 8) };
}

/** A valid level with two bosses, the first spawning on the left and the second on the right,
 *  with `targetBp`. */
export function twinLevelOnSides(core: Core, random: Random, base: Uint8Array, targetBp: number): Uint8Array {
  const model = editorLevelOf(core, base);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const bytes = core.encodeLevel({
      ...model,
      bossSize: between(random, 2, 5),
      spawn: spawnRect(random, [2, 14], [2, 25]),
      bossPeriod: between(random, 1, 4),
      secondBoss: { size: between(random, 2, 5), spawn: spawnRect(random, [38, 50], [2, 25]), period: between(random, 1, 4) },
      targetBp,
    });
    if (core.validateLevel(bytes) === 0) return bytes;
  }
  throw new Error("no valid twin level on two sides was found");
}

/** A level with two bosses of any size, spawn and period, valid or not. */
export function twinLevelAnywhere(core: Core, random: Random, base: Uint8Array): Uint8Array {
  const model = editorLevelOf(core, base);
  return core.encodeLevel({
    ...model,
    secondBoss: { size: between(random, 1, 9), spawn: spawnRect(random, [1, 50], [1, 50]), period: between(random, 0, 6) },
  });
}

/** The cut that closes a rectangle of `width` × `height` on the bottom edge, to the left of the
 *  player's start, and then a straight cut from its top edge to the top of the grid, which
 *  separates bosses that are on either side of it. */
export function separating(width: number, height: number): MaskAt {
  const legs = [
    ...Array<number>(height).fill(UP),
    ...Array<number>(width).fill(LEFT),
    ...Array<number>(height).fill(DOWN),
    ...Array<number>(width).fill(RIGHT),
    ...Array<number>(70).fill(UP),
  ];
  return (tick) => legs[tick] ?? 0;
}
