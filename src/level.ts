// A level as the editor holds it (plan M2.5): its cells and its fields. The editor has no format
// of its own: the core's codec turns this model into level bytes v1 or v2 and back (README §5,
// P10), through jiro-wasm's edit buffers, and only the core says whether a level is valid.

/** Level bytes v2, a level with two bosses: the longest level bytes. */
export const LEVEL_V2_LEN = 478;
export const FIELD_CELLS = 60;
export const MINION_SLOTS = 3;

export interface Cell {
  x: number;
  y: number;
}

export interface Level {
  /** One byte per cell in row-major order: 1 for an obstacle, 0 for none. */
  cells: Uint8Array;
  bossSize: number;
  /** The top-left cells the boss body may start on, inclusive. */
  spawn: { x0: number; y0: number; x1: number; y1: number };
  bossPeriod: number;
  minionCount: number;
  /** All three slots; the slots past `minionCount` are (0, 0) in a valid level. */
  minionSpawns: Cell[];
  minionPeriod: number;
  respawnDelay: number;
  timeLimit: number;
  lives: number;
  targetBp: number;
  /** The second boss of level bytes v2; every field 0 on a level with one boss. */
  secondBoss: SecondBoss;
}

export interface SecondBoss {
  size: number;
  spawn: { x0: number; y0: number; x1: number; y1: number };
  period: number;
}

/** The second boss fields of a level with one boss. */
export function noSecondBoss(): SecondBoss {
  return { size: 0, spawn: { x0: 0, y0: 0, x1: 0, y1: 0 }, period: 0 };
}

export function hasSecondBoss({ secondBoss: { size, spawn, period } }: Level): boolean {
  return [size, spawn.x0, spawn.y0, spawn.x1, spawn.y1, period].some((value) => value !== 0);
}

/** The fields of `level` besides its cells, in the order of jiro-wasm's EDIT_FIELDS. */
export function editFields(level: Level): number[] {
  const { spawn, secondBoss } = level;
  return [
    level.bossSize,
    spawn.x0,
    spawn.y0,
    spawn.x1,
    spawn.y1,
    level.bossPeriod,
    level.minionCount,
    ...level.minionSpawns.flatMap(({ x, y }) => [x, y]),
    level.minionPeriod,
    level.respawnDelay,
    level.timeLimit,
    level.lives,
    level.targetBp,
    secondBoss.size,
    secondBoss.spawn.x0,
    secondBoss.spawn.y0,
    secondBoss.spawn.x1,
    secondBoss.spawn.y1,
    secondBoss.period,
  ];
}

export const EDIT_FIELDS = 24;

/** The level of `cells` and of `fields` in the order of jiro-wasm's EDIT_FIELDS. */
export function editedLevel(cells: Uint8Array, fields: number[]): Level {
  const field = (index: number) => fields[index] ?? 0;
  return {
    cells,
    bossSize: field(0),
    spawn: { x0: field(1), y0: field(2), x1: field(3), y1: field(4) },
    bossPeriod: field(5),
    minionCount: field(6),
    minionSpawns: Array.from({ length: MINION_SLOTS }, (_, slot) => ({ x: field(7 + 2 * slot), y: field(8 + 2 * slot) })),
    minionPeriod: field(13),
    respawnDelay: field(14),
    timeLimit: field(15),
    lives: field(16),
    targetBp: field(17),
    secondBoss: {
      size: field(18),
      spawn: { x0: field(19), y0: field(20), x1: field(21), y1: field(22) },
      period: field(23),
    },
  };
}

const index = ({ x, y }: Cell) => y * FIELD_CELLS + x;

export function setObstacle(level: Level, cell: Cell, obstacle: boolean): void {
  level.cells[index(cell)] = obstacle ? 1 : 0;
}

/** The spawn slot of `cell` among the first `minionCount`, or -1. */
export function minionAt(level: Level, cell: Cell): number {
  return level.minionSpawns.slice(0, level.minionCount).findIndex(({ x, y }) => x === cell.x && y === cell.y);
}

/** Gives the first `minionCount` spawns their slots in row-major order, as a level source does
 *  (README §5, P10), and sets the slots past the count to (0, 0). Returns the cell that two
 *  spawns share, if any: no source writes such a level. */
export function numberSpawns(level: Level): Cell | undefined {
  const spawns = level.minionSpawns.slice(0, level.minionCount).sort((a, b) => index(a) - index(b));
  level.minionSpawns = Array.from({ length: MINION_SLOTS }, (_, i) => spawns[i] ?? { x: 0, y: 0 });
  return spawns.find((spawn, i) => i > 0 && index(spawn) === index(spawns[i - 1] ?? spawn));
}

