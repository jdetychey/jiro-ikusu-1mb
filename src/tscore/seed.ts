// Derivations from the run nonce (README §6.4, §8.2). keccak256 runs once per level and once per
// draw step, never per tick.

import { RUN_LEVELS } from "../core";
import { floorDiv, readU32 } from "./int";
import { keccak256 } from "./keccak";
import { SEASON_LEVELS } from "./consts";
import type { Rect } from "./level";

const textEncoder = new TextEncoder();

/** The boss's top-left cell and diagonal direction at level start (R4.6-5). */
export interface BossStart {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/** keccak256("jiro.level" ‖ runNonce ‖ levelIndex), packed as `abi.encodePacked` does. */
export function levelSeed(runNonce: Uint8Array, levelIndex: number): Uint8Array<ArrayBuffer> {
  return keccak256(textEncoder.encode("jiro.level"), runNonce, Uint8Array.of(levelIndex));
}

/** Where a boss's seed material lies in the level seed (README §6.4). */
export interface SeedBytes {
  /** The first of the 4 bytes of the start index. */
  start: number;
  /** The bit of seed byte 4 that sets vx = +1; the next bit sets vy = +1. */
  directionBit: number;
  /** The first of the 4 bytes of the deflection key. */
  key: number;
}

/** Boss 0: the start index from bytes 0 to 3, vx and vy from bits 0 and 1 of byte 4, the key from
 *  bytes 5 to 8. */
export const FIRST_BOSS_SEED: SeedBytes = { start: 0, directionBit: 0, key: 5 };

/** Boss 1: the start index from bytes 21 to 24, vx and vy from bits 2 and 3 of byte 4, the key
 *  from bytes 25 to 28. */
export const SECOND_BOSS_SEED: SeedBytes = { start: 21, directionBit: 2, key: 25 };

/** The candidate whose row-major index in the spawn rectangle is the big-endian u32 of the boss's
 *  4 start bytes modulo the number of candidates; vx = +1 if the boss's direction bit of seed
 *  byte 4 is set, and vy = +1 if the next bit is. */
export function bossStart(spawn: Rect, seed: Uint8Array, bytes: SeedBytes): BossStart {
  const width = spawn.x1 - spawn.x0 + 1;
  const height = spawn.y1 - spawn.y0 + 1;
  const index = readU32(seed, bytes.start) % (width * height);
  const flags = seed[4] ?? 0;
  return {
    x: spawn.x0 + (index % width),
    y: spawn.y0 + floorDiv(index, width),
    vx: flags & (1 << bytes.directionBit) ? 1 : -1,
    vy: flags & (2 << bytes.directionBit) ? 1 : -1,
  };
}

/** The key of a boss's deflections: the big-endian u32 of its 4 key bytes (R4.6-7). */
export function deflectionKey(seed: Uint8Array, bytes: SeedBytes): number {
  return readU32(seed, bytes.key);
}

/** The run's draw slots: a forward partial Fisher–Yates shuffle of the 16 season levels, where
 *  step i swaps deck[i] with deck[i + h mod (16 − i)] and h is keccak256("jiro.draw" ‖ runNonce
 *  ‖ i) read as a big-endian integer (README §8.2). */
export function draw(runNonce: Uint8Array): number[] {
  const deck = Array.from({ length: SEASON_LEVELS }, (_, slot) => slot);
  for (let step = 0; step < RUN_LEVELS; step += 1) {
    const modulus = SEASON_LEVELS - step;
    const hash = keccak256(textEncoder.encode("jiro.draw"), runNonce, Uint8Array.of(step));
    const offset = hash.reduce((rest, byte) => ((rest << 8) | byte) % modulus, 0);
    const swapped = deck[step + offset] ?? 0;
    deck[step + offset] = deck[step] ?? 0;
    deck[step] = swapped;
  }
  return deck.slice(0, RUN_LEVELS);
}
