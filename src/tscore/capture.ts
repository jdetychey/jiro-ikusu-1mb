// Capture (README §4.8): a cut that reaches `CLAIMED` claims every region no boss is in. A cut
// that leaves two bosses in different regions separates them, and both regions stay open.

import type { Bosses } from "./boss";
import { CAPTURE_PASS_WORK, W } from "./consts";
import type { Grid } from "./grid";
import { Cell } from "./types";

/** What a capture did. */
export interface Capture {
  /** The capture size: the cells that became `CLAIMED` [R4.8-4]. */
  size: number;
  /** The cells its fills marked `BOSS_ZONE` [R4.8-2, R4.8-3]. */
  bossZone: number;
  /** Boss 1's body was not reached by the fill from boss 0's [R4.8-5]. */
  separated: boolean;
}

/** The work the capture adds: 150 plus its `BOSS_ZONE` cells [R4.11-2]. */
export function captureWork({ bossZone }: Capture): number {
  return CAPTURE_PASS_WORK + bossZone;
}

/** Marks boss 0's body and the `EMPTY` cells 4-connected to it as `BOSS_ZONE`. If boss 1's
 *  top-left cell is not `BOSS_ZONE` then, the bosses are separated, and boss 1's body and its
 *  region are marked the same way. Then one pass: `BOSS_ZONE` becomes `EMPTY`, and `EMPTY` and
 *  `TRAIL` become `CLAIMED` [R4.8-1 to R4.8-5]. */
export function capture(grid: Grid, { first, second }: Bosses, stack: Uint16Array): Capture {
  const { cells } = grid;
  grid.markBossZone(first.bodyCells(), stack);
  const separated = second !== undefined && cells[second.y * W + second.x] !== Cell.BossZone;
  if (second !== undefined && separated) grid.markBossZone(second.bodyCells(), stack);
  const done: Capture = { size: 0, bossZone: 0, separated };
  for (let index = 0; index < cells.length; index += 1) {
    const cell = cells[index];
    if (cell === Cell.BossZone) {
      cells[index] = Cell.Empty;
      done.bossZone += 1;
    } else if (cell === Cell.Empty || cell === Cell.Trail) {
      cells[index] = Cell.Claimed;
      done.size += 1;
    }
  }
  return done;
}
