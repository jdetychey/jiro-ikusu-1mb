// Level bytes (README §5): v1, 472 big-endian bytes for a level with one boss, and v2, the same
// fields and then a second boss's 6 bytes; the range rules checked while decoding, then the
// validity of the level itself.

import { LEVEL_V2_LEN, MINION_SLOTS } from "../level";
import { keccak256 } from "./keccak";
import { readU16 } from "./int";
import { CELLS, LEVEL_LEN, LEVEL_V1, LEVEL_V2, MAX_BOSS_SIZE, MAX_TICKS, MIN_BOSS_SIZE, MIN_OPEN_AREA, OBSTACLE_BYTES, PLAYER_START, BP, W } from "./consts";
import { ErrorCode, reject } from "./error";
import { Grid } from "./grid";
import { Cell } from "./types";

export interface Spawn {
  x: number;
  y: number;
}

/** The cells the top-left cell of a boss's body may start on, inclusive. */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A boss's fields in the level bytes: body size B, spawn rectangle and move period. */
export interface BossRecord {
  size: number;
  spawn: Rect;
  period: number;
}

/** The fields of the level bytes, in byte order: v1's, then v2's second boss. */
export interface Level {
  obstacles: Uint8Array;
  bossSize: number;
  spawn: Rect;
  bossPeriod: number;
  minionCount: number;
  minionSpawns: Spawn[];
  minionPeriod: number;
  respawnDelay: number;
  timeLimit: number;
  lives: number;
  targetBp: number;
  /** The second boss of level bytes v2. */
  secondBoss: BossRecord | undefined;
}

/** What validity establishes at level start. */
export interface LevelStart {
  grid: Grid;
  /** The cells `EMPTY` at level start, the denominator of `claimBp` [R4.1-8]. */
  claimable: number;
}

/** The spawns of the level's minions: its first `minionCount` slots. */
export function minionsOf(level: Level): Spawn[] {
  return level.minionSpawns.slice(0, level.minionCount);
}

/** Boss 0's record: the boss of level bytes v1. */
export function firstBoss(level: Level): BossRecord {
  return { size: level.bossSize, spawn: level.spawn, period: level.bossPeriod };
}

/** Reads level bytes v1 or v2, checking the rules of README §5's table in order (20 to 34, then
 *  40 to 43) and rejecting with the first broken rule's code. */
export function decode(bytes: Uint8Array): Level {
  if (bytes.length !== LEVEL_LEN && bytes.length !== LEVEL_V2_LEN) reject(ErrorCode.LevelLength);
  const twin = bytes.length === LEVEL_V2_LEN;
  if (bytes[0] !== (twin ? LEVEL_V2 : LEVEL_V1)) reject(ErrorCode.LevelVersion);
  const at = (index: number) => bytes[index] ?? 0;
  const fields = 1 + OBSTACLE_BYTES;
  const second = LEVEL_LEN;
  const level: Level = {
    obstacles: bytes.slice(1, fields),
    bossSize: at(fields),
    spawn: { x0: at(fields + 1), y0: at(fields + 2), x1: at(fields + 3), y1: at(fields + 4) },
    bossPeriod: at(fields + 5),
    minionCount: at(fields + 6),
    minionSpawns: Array.from({ length: MINION_SLOTS }, (_, slot) => ({ x: at(fields + 7 + 2 * slot), y: at(fields + 8 + 2 * slot) })),
    minionPeriod: at(fields + 13),
    respawnDelay: readU16(bytes, fields + 14),
    timeLimit: readU16(bytes, fields + 16),
    lives: at(fields + 18),
    targetBp: readU16(bytes, fields + 19),
    secondBoss: twin ? { size: at(second), spawn: { x0: at(second + 1), y0: at(second + 2), x1: at(second + 3), y1: at(second + 4) }, period: at(second + 5) } : undefined,
  };
  checkRanges(level);
  return level;
}

/** The level bytes of `level`, without checking it: v1 with one boss, v2 with two. */
export function encode(level: Level): Uint8Array<ArrayBuffer> {
  const { spawn, secondBoss } = level;
  const bytes = new Uint8Array(secondBoss === undefined ? LEVEL_LEN : LEVEL_V2_LEN);
  const fields = 1 + OBSTACLE_BYTES;
  bytes[0] = secondBoss === undefined ? LEVEL_V1 : LEVEL_V2;
  bytes.set(level.obstacles, 1);
  bytes.set([level.bossSize, spawn.x0, spawn.y0, spawn.x1, spawn.y1, level.bossPeriod, level.minionCount], fields);
  bytes.set(
    level.minionSpawns.flatMap(({ x, y }) => [x, y]),
    fields + 7,
  );
  bytes.set(
    [level.minionPeriod, level.respawnDelay >> 8, level.respawnDelay & 0xff, level.timeLimit >> 8, level.timeLimit & 0xff, level.lives, level.targetBp >> 8, level.targetBp & 0xff],
    fields + 13,
  );
  if (secondBoss !== undefined) bytes.set([secondBoss.size, secondBoss.spawn.x0, secondBoss.spawn.y0, secondBoss.spawn.x1, secondBoss.spawn.y1, secondBoss.period], LEVEL_LEN);
  return bytes;
}

/** keccak256 of the level bytes (README §5). */
export function levelId(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  return keccak256(bytes);
}

/** Checks the validity of a level that `decode` accepted, in README §5's order (35 to 39, then 44
 *  and 45), and returns its level-start state. The region search runs on `stack`. */
export function validate(level: Level, stack: Uint16Array): LevelStart {
  const grid = Grid.levelStart(level.obstacles);
  const open = grid.count(Cell.Empty);
  const start = grid.cells.indexOf(Cell.Empty);
  if (start < 0) reject(ErrorCode.OpenAreaSplit);
  grid.markBossZone([start], stack);
  const reached = grid.count(Cell.BossZone);
  grid.replace(Cell.BossZone, Cell.Empty);
  if (reached !== open) reject(ErrorCode.OpenAreaSplit);
  if (open < MIN_OPEN_AREA) reject(ErrorCode.OpenAreaSmall);
  const first = firstBoss(level);
  if (!bodyAreaOpen(first, grid)) reject(ErrorCode.BossSpawn);
  if (minionsOf(level).some(({ x, y }) => !grid.isRail(x, y))) reject(ErrorCode.MinionSpawnRail);
  if (!grid.isRail(PLAYER_START.x, PLAYER_START.y)) reject(ErrorCode.PlayerStartRail);
  const { secondBoss } = level;
  if (secondBoss !== undefined) {
    if (!bodyAreaOpen(secondBoss, grid)) reject(ErrorCode.SecondBossSpawn);
    if (footprintsOverlap(first, secondBoss)) reject(ErrorCode.BossSpawnsOverlap);
  }
  return { grid, claimable: open };
}

function checkRanges(level: Level): void {
  for (let index = 0; index < CELLS; index += 1) {
    const obstacle = (((level.obstacles[index >> 3] ?? 0) << (index & 7)) & 0x80) !== 0;
    const x = index % W;
    const y = (index - x) / W;
    if (obstacle && (x === 0 || y === 0 || x === W - 1 || y === W - 1)) reject(ErrorCode.BorderObstacle);
  }
  checkBoss(firstBoss(level), [ErrorCode.BossSize, ErrorCode.SpawnOrder, ErrorCode.SpawnBounds, ErrorCode.BossPeriod]);
  if (level.minionCount > MINION_SLOTS) reject(ErrorCode.MinionCount);
  level.minionSpawns.forEach(({ x, y }, slot) => {
    if (slot < level.minionCount) {
      if (x >= W || y >= W) reject(ErrorCode.MinionSpawn);
    } else if (x !== 0 || y !== 0) reject(ErrorCode.MinionSlot);
  });
  const hasMinions = level.minionCount > 0;
  if (level.minionPeriod > 0 !== hasMinions) reject(ErrorCode.MinionPeriod);
  if (level.respawnDelay > 0 !== hasMinions) reject(ErrorCode.RespawnDelay);
  if (level.timeLimit < 1 || level.timeLimit > MAX_TICKS) reject(ErrorCode.TimeLimit);
  if (level.lives === 0) reject(ErrorCode.Lives);
  if (level.targetBp < 1 || level.targetBp > BP) reject(ErrorCode.Target);
  if (level.secondBoss !== undefined) {
    checkBoss(level.secondBoss, [ErrorCode.SecondBossSize, ErrorCode.SecondSpawnOrder, ErrorCode.SecondSpawnBounds, ErrorCode.SecondBossPeriod]);
  }
}

/** The range rules of a boss's fields, in byte order, each with its code in `codes`: the body
 *  size B, the spawn rectangle's order, its bounds, and the move period. */
function checkBoss({ size, spawn, period }: BossRecord, [sizeCode, orderCode, boundsCode, periodCode]: readonly [number, number, number, number]): void {
  if (size < MIN_BOSS_SIZE || size > MAX_BOSS_SIZE) reject(sizeCode);
  const { x0, y0, x1, y1 } = spawn;
  if (x0 > x1 || y0 > y1) reject(orderCode);
  const bodyInside = (start: number) => start + size < W;
  if (x0 < 1 || y0 < 1 || !bodyInside(x1) || !bodyInside(y1)) reject(boundsCode);
  if (period === 0) reject(periodCode);
}

/** The cells some start of the B × B body covers: the spawn rectangle grown by B − 1 to the right
 *  and down. */
function footprint({ size, spawn }: BossRecord): Rect {
  return { ...spawn, x1: spawn.x1 + size - 1, y1: spawn.y1 + size - 1 };
}

function footprintsOverlap(first: BossRecord, second: BossRecord): boolean {
  const a = footprint(first);
  const b = footprint(second);
  return a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;
}

/** Whether every cell some start in the boss's spawn rectangle puts the B × B body on is
 *  `EMPTY`. */
function bodyAreaOpen(boss: BossRecord, grid: Grid): boolean {
  const { x0, y0, x1, y1 } = footprint(boss);
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      if (grid.at(x, y) !== Cell.Empty) return false;
    }
  }
  return true;
}
