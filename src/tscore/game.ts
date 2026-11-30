// A level in play (README §4.4): the whole state, and one tick of its steps; step 2, the commit,
// is gone since rules version 6.

import { Bosses } from "./boss";
import { captureWork } from "./capture";
import { WORK_BUDGET } from "./consts";
import { claimBp, type Grid, newCaptureStack } from "./grid";
import { minionHits, resolve } from "./hits";
import { firstBoss, type Level, validate } from "./level";
import { Minions } from "./minion";
import { Moves, Player } from "./player";
import { levelSeed } from "./seed";
import { EndCode } from "./types";

export class Game {
  readonly grid: Grid;
  readonly player: Player;
  readonly bosses: Bosses;
  readonly minions: Minions;
  /** The mask in force, from the last journal event (R4.4-6). */
  mask = 0;
  /** The ticks processed so far, which is also the next tick to process (PIN-08). */
  ticksUsed = 0;
  /** The journal events applied so far. Every event changes the mask (README §6.2), so this
   *  counts the changes of mask. */
  eventsApplied = 0;
  /** The cells captured so far in the level. */
  captured = 0;
  /** The level's work so far [R4.11-1]. */
  work = 0;
  /** The cells `EMPTY` at level start [R4.1-8]. */
  readonly claimable: number;
  readonly targetBp: number;
  readonly timeLimit: number;
  /** The last capture's fills found the two bosses in different regions [R4.8-5]. */
  separated = false;
  end: EndCode | undefined = undefined;
  private readonly stack = newCaptureStack();
  private readonly moves = new Moves();

  /** The level before tick 0, with the boss starts and deflection keys of the level seed of
   *  `runNonce` and `levelIndex` (README §6.4). Rejects a level that fails validity (35 to 39,
   *  44 and 45). */
  constructor(level: Level, runNonce: Uint8Array, levelIndex: number) {
    const start = validate(level, this.stack);
    this.grid = start.grid;
    this.claimable = start.claimable;
    this.bosses = new Bosses(firstBoss(level), level.secondBoss, levelSeed(runNonce, levelIndex));
    this.minions = new Minions(level, this.grid);
    this.player = new Player(level.lives);
    this.targetBp = level.targetBp;
    this.timeLimit = level.timeLimit;
  }

  /** The claim in basis points: captured × 10,000 / claimable, rounded down [R4.1-8], raised to
   *  the target once the bosses are separated and the claim has reached the separation floor
   *  [R4.8-6]. */
  claimBp(): number {
    const claim = claimBp(this.captured, this.claimable);
    return this.separated && claim >= this.separationFloorBp() ? Math.max(claim, this.targetBp) : claim;
  }

  /** The claim at which separated bosses clear the level: half the target, rounded down
   *  [R4.8-6]. */
  separationFloorBp(): number {
    return Math.floor(this.targetBp / 2);
  }

  /** Processes the next tick with `mask` in force, steps 1 and 3 to 7, and returns how the level
   *  ended, if it did on this tick or before. An ended level does not change. */
  step(mask: number): EndCode | undefined {
    if (this.end === undefined) {
      const tick = this.ticksUsed;
      this.ticksUsed += 1;
      this.end = this.tick(tick, mask);
    }
    return this.end;
  }

  /** The steps of R4.4-5, stopping at the first that ends the level [R4.4-4]. */
  private tick(tick: number, mask: number): EndCode | undefined {
    this.input(mask);
    const { moves, player, grid, minions } = this;
    player.step(grid, this.bosses, mask, this.stack, moves);
    if (moves.captured !== undefined) {
      this.captured += moves.captured.size;
      this.work += captureWork(moves.captured);
      this.separated = moves.captured.separated;
      minions.afterCapture(grid);
      if (this.claimBp() >= this.targetBp) return EndCode.Cleared;
    }
    const bossHit = this.bosses.step(grid, tick);
    minions.step(grid, tick);
    this.work += minions.work;
    const hit = moves.hit || bossHit || minionHits(moves, minions);
    if (resolve(player, grid, hit) && player.lives === 0) return EndCode.OutOfLives;
    return this.timeAndWork(tick);
  }

  /** Step 7: the time limit, then the work budget [R4.4-12, R4.11-4]. */
  private timeAndWork(tick: number): EndCode | undefined {
    if (this.timeLimit - 1 === tick) return EndCode.TimeLimit;
    return this.work >= WORK_BUDGET ? EndCode.WorkBudget : undefined;
  }

  /** Step 1: the mask of this tick's event, if any, replaces the mask in force [R4.4-6]. */
  private input(mask: number): void {
    if (mask !== this.mask) this.eventsApplied += 1;
    this.mask = mask;
  }
}
