// The typed loader of jiro-wasm (plan M1.11): the raw extern "C" exports, and a thin wrapper
// that moves bytes through wasm memory. A call that returns a non-zero code throws, so a misuse
// of the interface never goes unnoticed.

import type { Engine } from "./engine-api";
import { MAX_JOURNAL_LEN } from "./journal";
import { EDIT_FIELDS, editedLevel, editFields, FIELD_CELLS, type Level, LEVEL_V2_LEN, MINION_SLOTS } from "./level";

export const MISUSE = 255;
export const HASH_LEN = 32;
export const GRID_CELLS = FIELD_CELLS * FIELD_CELLS;
export const OUTCOME_LEN = 110;
/** The levels of a Challenge run (README §8.2). */
export const RUN_LEVELS = 6;

/** README §4.10 and the Outcome's endReason (§7.3), codes 2 to 5; code 1, Committed, ended a level
 *  on X until rules version 6. */
export const END_REASONS = ["Cleared", "Out of lives", "Time limit", "Work budget"] as const;
export type EndReason = (typeof END_REASONS)[number];

interface Exports {
  memory: WebAssembly.Memory;
  input_ptr(): number;
  input_capacity(): number;
  rules_version(): number;
  validate_level(len: number): number;
  level_id(len: number): number;
  level_id_ptr(): number;
  draw(): number;
  draw_ptr(): number;
  journal_hash(len: number): number;
  run_commitment(): number;
  digest_ptr(): number;
  decode_level(len: number): number;
  encode_level(): number;
  edit_cells_ptr(): number;
  edit_fields_ptr(): number;
  level_out_ptr(): number;
  level_out_len(): number;
  load_level(len: number): number;
  start(mode: number, levelIndex: number): number;
  tick(rawMask: number): number;
  end_reason(): number;
  grid_ptr(): number;
  dirty_cells(): number;
  dirty_ptr(): number;
  player_x(): number;
  player_y(): number;
  player_cutting(): number;
  lives(): number;
  invulnerable(): number;
  boss_x(boss: number): number;
  boss_y(boss: number): number;
  boss_size(boss: number): number;
  minion_state(slot: number): number;
  minion_x(slot: number): number;
  minion_y(slot: number): number;
  minion_heading(slot: number): number;
  claim_bp(): number;
  target_bp(): number;
  ticks_used(): number;
  ticks_left(): number;
  state_hash(): number;
  journal_ptr(): number;
  journal_len(): number;
  replay(levelLen: number, journalLen: number, weightBp: number): number;
  outcome_ptr(): number;
  trace_ptr(): number;
  trace_ticks(): number;
}

export interface Minion {
  state: "live" | "destroyed";
  x: number;
  y: number;
  /** 0 N, 1 E, 2 S, 3 W. */
  heading: number;
}

export interface Boss {
  x: number;
  y: number;
  size: number;
}

export interface Snapshot {
  player: { x: number; y: number; cutting: boolean };
  lives: number;
  invulnerable: number;
  /** Boss 0, then boss 1 on a level with two (README §4.6). */
  bosses: Boss[];
  minions: Minion[];
  claimBp: number;
  targetBp: number;
  ticksUsed: number;
  ticksLeft: number;
}

/** README §7.3's Outcome, field for field, byte strings as 0x-prefixed hex. */
export interface Outcome {
  journalHash: string;
  levelId: string;
  runNonce: string;
  levelIndex: number;
  drawSlot: number;
  mode: number;
  rulesVersion: number;
  endReason: EndReason;
  claimBp: number;
  ticksUsed: number;
  levelScore: number;
}

/** What replay returns: the Outcome, or the code of the first broken rule (README §6.3), and
 *  either way the state hash of every tick played, in tick order. */
export type Replayed = { outcome: Outcome; trace: Uint8Array } | { code: number; trace: Uint8Array };

export class CoreError extends Error {
  constructor(
    readonly call: string,
    readonly code: number,
  ) {
    super(`${call} returned code ${code}${code === MISUSE ? " (misuse of the interface)" : ""}`);
  }
}

export class Core implements Engine {
  private constructor(private readonly wasm: Exports) {}

  static async load(source: BufferSource): Promise<Core> {
    const { instance } = await WebAssembly.instantiate(source, {});
    return new Core(instance.exports as unknown as Exports);
  }

  get rulesVersion(): number {
    return this.wasm.rules_version();
  }

  /** Checks `level` (README §5); returns 0 for a valid level, otherwise its error code. */
  validateLevel(level: Uint8Array): number {
    // The length is checked first, so bytes past one more than a level cannot change the code.
    const checked = level.subarray(0, LEVEL_V2_LEN + 1);
    this.input(checked);
    return this.wasm.validate_level(checked.length);
  }

  /** keccak256 of `level`, its level id (README §5), whether or not it is valid. */
  levelId(level: Uint8Array): Uint8Array<ArrayBuffer> {
    this.input(level);
    this.check("level_id", this.wasm.level_id(level.length));
    return this.view(this.wasm.level_id_ptr(), HASH_LEN).slice();
  }

  /** The six draw slots of `runNonce` (README §8.2): the level at levelIndex k plays slot k. */
  draw(runNonce: Uint8Array): number[] {
    if (runNonce.length !== HASH_LEN) throw new Error(`a run nonce is ${HASH_LEN} bytes`);
    this.input(runNonce);
    this.check("draw", this.wasm.draw());
    return Array.from(this.view(this.wasm.draw_ptr(), RUN_LEVELS));
  }

  /** keccak256 of journal bytes, as the run commitment uses it (README §6.4). */
  journalHash(journal: Uint8Array): Uint8Array<ArrayBuffer> {
    this.input(journal);
    this.check("journal_hash", this.wasm.journal_hash(journal.length));
    return this.view(this.wasm.digest_ptr(), HASH_LEN).slice();
  }

  /** The run commitment of six journals in levelIndex order (README §6.4). */
  runCommitment(journals: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
    if (journals.length !== RUN_LEVELS) throw new Error(`a run has ${RUN_LEVELS} journals`);
    const hashes = journals.map((journal) => this.journalHash(journal));
    this.input(...hashes);
    this.check("run_commitment", this.wasm.run_commitment());
    return this.view(this.wasm.digest_ptr(), HASH_LEN).slice();
  }

  /** The editor's model of level bytes, decoded by the core's codec (README §5), or the code of
   *  the first rule the decoder checks that they break (20 to 34, 40 to 43). */
  decodeLevel(bytes: Uint8Array): Level | { code: number } {
    // The length is checked first, so bytes past one more than a level cannot change the code.
    const checked = bytes.subarray(0, LEVEL_V2_LEN + 1);
    this.input(checked);
    const code = this.wasm.decode_level(checked.length);
    if (code === MISUSE) throw new CoreError("decode_level", code);
    if (code !== 0) return { code };
    const fields = this.editFields();
    return editedLevel(
      this.view(this.wasm.edit_cells_ptr(), GRID_CELLS).slice(),
      Array.from({ length: EDIT_FIELDS }, (_, i) => fields.getUint32(4 * i, true)),
    );
  }

  /** The level bytes of the editor's model, encoded by the core's codec (README §5), valid or
   *  not. A cell other than 0 or 1, or a field its bytes cannot hold, throws. */
  encodeLevel(level: Level): Uint8Array<ArrayBuffer> {
    const values = editFields(level);
    if (level.cells.length !== GRID_CELLS || values.some((value) => !Number.isInteger(value) || value < 0 || value > 0xffff_ffff)) {
      throw new CoreError("encode_level", MISUSE);
    }
    this.view(this.wasm.edit_cells_ptr(), GRID_CELLS).set(level.cells);
    const fields = this.editFields();
    values.forEach((value, i) => fields.setUint32(4 * i, value, true));
    this.check("encode_level", this.wasm.encode_level());
    return this.view(this.wasm.level_out_ptr(), this.wasm.level_out_len()).slice();
  }

  /** The editor's fields in wasm memory: EDIT_FIELDS u32 values, little-endian like all of it. */
  private editFields(): DataView {
    return new DataView(this.wasm.memory.buffer, this.wasm.edit_fields_ptr(), 4 * EDIT_FIELDS);
  }

  /** Validates `level` (README §5) and keeps it for `start`; returns 0 or its error code. */
  loadLevel(level: Uint8Array): number {
    this.input(level);
    return this.wasm.load_level(level.length);
  }

  /** Starts the loaded level with `runNonce` (32 bytes) at `levelIndex`, in `mode` (0 Training,
   *  1 Challenge). */
  start(runNonce: Uint8Array, mode: number, levelIndex: number): void {
    if (runNonce.length !== HASH_LEN) throw new Error(`a run nonce is ${HASH_LEN} bytes`);
    this.input(runNonce);
    this.check("start", this.wasm.start(mode, levelIndex));
  }

  /** Processes the next tick with the controls held now (README §6.1 bits), through the
   *  Recorder; returns how the level ended, if it did. */
  tick(mask: number): EndReason | undefined {
    this.check("tick", this.wasm.tick(mask));
    return this.endReason();
  }

  endReason(): EndReason | undefined {
    const code = this.wasm.end_reason();
    return code === 0 ? undefined : endReasonOf(code);
  }

  /** The 3,600 cell values, row-major, as a view valid until the next call. */
  grid(): Uint8Array {
    return this.view(this.wasm.grid_ptr(), GRID_CELLS);
  }

  /** The indices of the cells changed since the last call (every cell after `start`). */
  dirtyCells(): Uint16Array {
    const count = this.wasm.dirty_cells();
    return new Uint16Array(this.wasm.memory.buffer, this.wasm.dirty_ptr(), count);
  }

  snapshot(): Snapshot {
    const w = this.wasm;
    const minions: Minion[] = [];
    for (let slot = 0; slot < MINION_SLOTS; slot += 1) {
      const state = w.minion_state(slot);
      if (state === 0) continue;
      minions.push({
        state: state === 1 ? "live" : "destroyed",
        x: w.minion_x(slot),
        y: w.minion_y(slot),
        heading: w.minion_heading(slot),
      });
    }
    return {
      player: { x: w.player_x(), y: w.player_y(), cutting: w.player_cutting() === 1 },
      lives: w.lives(),
      invulnerable: w.invulnerable(),
      bosses: [0, 1]
        .map((boss) => ({ x: w.boss_x(boss), y: w.boss_y(boss), size: w.boss_size(boss) }))
        .filter((boss) => boss.size > 0),
      minions,
      claimBp: w.claim_bp(),
      targetBp: w.target_bp(),
      ticksUsed: w.ticks_used(),
      ticksLeft: w.ticks_left(),
    };
  }

  /** The state hash v1 after the last tick (README §6.4). */
  stateHash(): Uint8Array<ArrayBuffer> {
    return this.view(this.wasm.state_hash(), HASH_LEN).slice();
  }

  /** The journal bytes so far (README §6.3). */
  journal(): Uint8Array<ArrayBuffer> {
    return this.view(this.wasm.journal_ptr(), this.wasm.journal_len()).slice();
  }

  /** Replays `journal` on `level`, scored with `weightBp`, as the referee does (README §7.3).
   *  The level in play is left as it was. */
  replay(level: Uint8Array, journal: Uint8Array, weightBp: number): Replayed {
    if (!Number.isInteger(weightBp) || weightBp < 0 || weightBp > 0xffff) throw new CoreError("replay", MISUSE);
    // Bytes past one more than the longest valid level or journal cannot change replay's result,
    // so longer inputs are cut to fit the input buffer.
    const [levelPart, journalPart] = [level.subarray(0, LEVEL_V2_LEN + 1), journal.subarray(0, MAX_JOURNAL_LEN + 1)];
    this.input(levelPart, journalPart);
    const code = this.wasm.replay(levelPart.length, journalPart.length, weightBp);
    if (code === MISUSE) throw new CoreError("replay", code);
    const trace = this.view(this.wasm.trace_ptr(), this.wasm.trace_ticks() * HASH_LEN).slice();
    if (code !== 0) return { code, trace };
    return { outcome: decodeOutcome(this.view(this.wasm.outcome_ptr(), OUTCOME_LEN)), trace };
  }

  /** Writes `parts` side by side at the start of the input buffer. */
  private input(...parts: Uint8Array[]): void {
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    if (total > this.wasm.input_capacity()) throw new CoreError("input", MISUSE);
    let at = this.wasm.input_ptr();
    for (const part of parts) {
      this.view(at, part.length).set(part);
      at += part.length;
    }
  }

  private view(ptr: number, len: number): Uint8Array<ArrayBuffer> {
    return new Uint8Array(this.wasm.memory.buffer, ptr, len);
  }

  private check(call: string, code: number): void {
    if (code !== 0) throw new CoreError(call, code);
  }
}

/** The Outcome bytes of jiro-wasm: the fields of README §7.3 in order, integers big-endian. */
function decodeOutcome(bytes: Uint8Array): Outcome {
  let at = 0;
  const take = (len: number) => bytes.subarray(at, (at += len));
  const int = (len: number) => take(len).reduce((value, byte) => value * 256 + byte, 0);
  return {
    journalHash: hex(take(HASH_LEN)),
    levelId: hex(take(HASH_LEN)),
    runNonce: hex(take(HASH_LEN)),
    levelIndex: int(1),
    drawSlot: int(1),
    mode: int(1),
    rulesVersion: int(2),
    endReason: endReasonOf(int(1)),
    claimBp: int(2),
    ticksUsed: int(2),
    levelScore: int(4),
  };
}

/** The end reason of an Outcome's endReason code. */
export function endReasonOf(code: number): EndReason {
  const reason = END_REASONS[code - 2];
  if (reason === undefined) throw new Error(`the core returned end reason ${code}`);
  return reason;
}

/** The Outcome's endReason code of an end reason. */
export function endReasonCode(reason: EndReason): number {
  return END_REASONS.indexOf(reason) + 2;
}

export function hex(bytes: Uint8Array): string {
  return "0x" + Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

