// Shared by the parity tests: sizes from the environment, seeded input patterns, and a play of
// one level on both engines that compares them tick by tick.

import { expect } from "vitest";
import { type Core, CoreError, type EndReason, hex } from "../src/core";
import type { Engine } from "../src/engine-api";
import { mulberry32, type Random } from "../src/rng";

export const UP = 1;
export const DOWN = 2;
export const LEFT = 4;
export const RIGHT = 8;
/** Bits 4 to 6 were A, B and X before rules version 6; the rules ignore them. */
const IGNORED_BITS_SHIFT = 4;
const DIRECTIONS = [UP, DOWN, LEFT, RIGHT];

export function envCount(name: string, fallback: number): number {
  const text = process.env[name];
  if (text === undefined) return fallback;
  const value = Number(text);
  if (!Number.isInteger(value) || value < 0) throw new Error(`${name} must be a non-negative integer, got ${text}`);
  return value;
}

/** What `action` throws, as "call:code" for a CoreError, or "none". Other errors propagate. */
export function failureOf(action: () => unknown): string {
  try {
    action();
    return "none";
  } catch (error) {
    if (error instanceof CoreError) return `${error.call}:${error.code}`;
    throw error;
  }
}

export const SEED = envCount("PARITY_SEED", 1);

export function seededRandom(...labels: (string | number)[]): Random {
  const text = [SEED, ...labels].join("/");
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return mulberry32(hash >>> 0);
}

export function randomBytes(random: Random, length: number): Uint8Array {
  return Uint8Array.from({ length }, () => Math.floor(random() * 256));
}

/** The controls held at each tick. */
export type MaskAt = (tick: number) => number;

/** A held mask for a random spell of ticks, then another: directions that mostly persist. */
function wandering(random: Random): MaskAt {
  let until = 0;
  let mask = 0;
  return (tick) => {
    if (tick >= until) {
      until = tick + 1 + Math.floor(random() * 25);
      const direction = DIRECTIONS[Math.floor(random() * 4)] ?? UP;
      const second = random() < 0.15 ? (DIRECTIONS[Math.floor(random() * 4)] ?? UP) : 0;
      mask = direction | second;
      if (random() < 0.1) mask = 0;
    }
    return mask;
  };
}

/** `wandering` with random bits 4 to 6 on top, which change the journal and the mask in the state
 *  hash but nothing else. */
function ignoredBits(random: Random): MaskAt {
  const base = wandering(random);
  let until = 0;
  let extra = 0;
  return (tick) => {
    if (tick >= until) {
      until = tick + 1 + Math.floor(random() * 9);
      extra = Math.floor(random() * 8) << IGNORED_BITS_SHIFT;
    }
    return base(tick) | extra;
  };
}

/** Rectangles cut from the bottom edge and closed on it, at a random size, again and again: the
 *  way a game gets captures. */
function looping(random: Random): MaskAt {
  const legs: number[] = [];
  for (let round = 0; round < 60; round += 1) {
    const side = random() < 0.5 ? LEFT : RIGHT;
    const height = 3 + Math.floor(random() * 25);
    const width = 3 + Math.floor(random() * 25);
    for (const [direction, length] of [[UP, height], [side, width], [DOWN, height + 1], [side === LEFT ? RIGHT : LEFT, width + 2]] as const) {
      for (let step = 0; step < length; step += 1) legs.push(direction);
    }
  }
  return (tick) => legs[tick] ?? 0;
}

/** One-cell cuts along the bottom edge, one capture every 3 ticks and sweep after sweep, a row
 *  higher each time: every capture adds its work, so the level ends on the work budget. */
function nibbling(random: Random): MaskAt {
  const legs: number[] = [];
  let side = random() < 0.5 ? LEFT : RIGHT;
  for (let sweep = 0; sweep < 8; sweep += 1) {
    for (let column = 0; column < 28; column += 1) legs.push(UP, DOWN, side);
    legs.push(UP);
    side = side === LEFT ? RIGHT : LEFT;
  }
  return (tick) => legs[tick] ?? 0;
}

function holding(mask: number): MaskAt {
  return () => mask;
}

export const PATTERNS: Record<string, (random: Random) => MaskAt> = {
  idle: () => holding(0),
  wandering,
  looping,
  nibbling,
  "ignored bits": ignoredBits,
  "up held": () => holding(UP),
  "right held": () => holding(RIGHT),
};

/** What a play got to, for checking that the plays cover the rules. */
export interface Play {
  levelBytes: Uint8Array;
  journal: Uint8Array;
  endReason: EndReason | undefined;
  captured: boolean;
  lifeLost: boolean;
  minionDestroyed: boolean;
  /** The claim was raised to the target by separated bosses (R4.8-6). */
  separationRaisedClaim: boolean;
}

const EMPTY_CELL = 0;
const CLAIMED_CELL = 1;

function countCells(grid: Uint8Array, cell: number): number {
  return grid.reduce((count, other) => count + (other === cell ? 1 : 0), 0);
}

export interface Start {
  levelBytes: Uint8Array;
  runNonce: Uint8Array;
  mode: number;
  levelIndex: number;
}

function assertSameBytes(label: string, tick: number, actual: Uint8Array, expected: Uint8Array): void {
  const same = actual.length === expected.length && actual.every((byte, index) => byte === expected[index]);
  if (!same) expect(hex(actual), `${label} at tick ${tick}`).toBe(hex(expected));
}

/** Plays `maskAt` on the loaded level of both engines until the level ends, and then a few ticks
 *  more, asserting after every tick that the state hash, the end and the snapshot agree. */
export function playBoth(wasm: Core, ts: Engine, { levelBytes, runNonce, mode, levelIndex }: Start, maskAt: MaskAt): Play {
  expect(ts.loadLevel(levelBytes)).toBe(wasm.loadLevel(levelBytes));
  wasm.start(runNonce, mode, levelIndex);
  ts.start(runNonce, mode, levelIndex);
  assertSameBytes("the state hash before any tick", -1, ts.stateHash(), wasm.stateHash());
  expect(ts.dirtyCells()).toEqual(wasm.dirtyCells());
  const { ticksLeft: timeLimit, lives: startLives } = wasm.snapshot();
  const startGrid = wasm.grid();
  const claimable = countCells(startGrid, EMPTY_CELL);
  const claimedAtStart = countCells(startGrid, CLAIMED_CELL);
  const played = { captured: false, lifeLost: false, minionDestroyed: false, separationRaisedClaim: false };
  let ended: number | undefined;
  let lastClaimBp = 0;
  for (let tick = 0; tick < timeLimit + 3; tick += 1) {
    const mask = maskAt(tick);
    const expected = wasm.tick(mask);
    const actual = ts.tick(mask);
    if (actual !== expected) expect(actual, `the end at tick ${tick}`).toBe(expected);
    assertSameBytes("the state hash", tick, ts.stateHash(), wasm.stateHash());
    const snapshot = ts.snapshot();
    const expectedSnapshot = wasm.snapshot();
    if (JSON.stringify(snapshot) !== JSON.stringify(expectedSnapshot)) expect(snapshot, `the snapshot at tick ${tick}`).toEqual(expectedSnapshot);
    played.lifeLost ||= expectedSnapshot.lives < startLives;
    played.minionDestroyed ||= expectedSnapshot.minions.some((minion) => minion.state === "destroyed");
    if (expectedSnapshot.claimBp !== lastClaimBp) {
      lastClaimBp = expectedSnapshot.claimBp;
      played.captured = true;
      const capturedCells = countCells(wasm.grid(), CLAIMED_CELL) - claimedAtStart;
      played.separationRaisedClaim ||= expectedSnapshot.claimBp > Math.floor((capturedCells * 10_000) / claimable);
    }
    if (tick % 16 === 0) {
      assertSameBytes("the grid", tick, ts.grid(), wasm.grid());
      expect(ts.dirtyCells(), `the dirty cells at tick ${tick}`).toEqual(wasm.dirtyCells());
    }
    if (expected !== undefined) ended ??= tick;
    if (ended !== undefined && tick >= ended + 3) break;
  }
  assertSameBytes("the grid", -1, ts.grid(), wasm.grid());
  expect(ts.dirtyCells()).toEqual(wasm.dirtyCells());
  expect(ts.endReason()).toBe(wasm.endReason());
  assertSameBytes("the journal", -1, ts.journal(), wasm.journal());
  return { levelBytes, journal: wasm.journal(), endReason: wasm.endReason(), ...played };
}
