# Plan

## The challenge ([1mbgame.com](https://www.1mbgame.com/))

Read again on 2026-12-01 (guide, terms, prizes): see [`SUBMISSION.md`](SUBMISSION.md).

- 1,048,576 bytes, the sum of every uncompressed file in the upload; a `.zip` with `index.html` at
  its root, or one `.html`. At most 64 files, of these extensions only: `.html .htm .js .mjs .css
  .svg .json .glsl .txt .png .webp .woff2`.
- Games run in `<iframe sandbox="allow-scripts allow-pointer-lock">`, an opaque origin, with
  `connect-src 'none'`: no network, and storage must be guarded. They are tested at 350 × 480.
- Monthly rounds close at 00:00 UTC on the 1st; the December round closes on 1 January 2027. Up to
  3 games per account per round, unlimited updates until then.
- Judged on Fun & Gameplay, Craft & Polish, Originality and 1 MB Cleverness, and optionally Mobile
  Friendly. The terms license the game as MIT and grant the organisers a broad licence.
- Not published: any AI-asset policy.

## Shape

The existing deterministic game, without the onchain and Challenge layer.

| Keep | Drop |
|---|---|
| `core/` as 26 KB wasm, the 16 levels, the renderer, input, tick loop and touch controls | `ethers`, `chain/`, season, settle, challenge, vectors, replay, editor, service worker, contracts, referee |

Two modes: **Training** (16 curated levels) and the **daily Run**.

## Daily Run

- Seed: the UTC date. Level `n` is `generateLevel(core, seed, n)`; the run nonce is
  keccak(`seed/n`), so everyone faces the same levels and the same boss.
- Generator (`src/generator.ts`): the knobs of `levels/README.md` ramped by depth (boss size and
  speed, minions, lives, target, up to 10 wall bars), redrawn until the core's own validity rules
  accept the level.
- A level is cleared when the target was reached without losing all lives. The Run goes on
  until one is not cleared. Level score = claim × weight, weight rising with depth.
- Run code: version, seed, journals. `verifyCode` regenerates the levels and has the core replay
  each journal, so a code is checked offline with no trust in the client.

## Rules version 6 (2026-11-30)

The main repository moved from rules version 2 to 6 while this edition was built: the fast cut is
always on (no A), the shield is gone (no B), a work budget ends a level, twin-boss levels exist
(level format v2, 478 bytes), and the commit is gone (no X). `scripts/sync-core.sh` copied the new
core, shell, wasm and levels (`CORE_SOURCE.md`), and the client follows:

- The only controls are the four directions (the arrow keys, or the touch stick). The A, B and X
  keys, the touch pads, the shield in the HUD and its sound cue are removed.
- A level ends only when it is cleared, at its time or work limit, or on the last life (which scores
  zero). A Run still ends on the first level that is not cleared. Without a way to bank a level,
  the paused screen can give a Run up: the levels already cleared make its code, and the level
  abandoned counts for nothing.
- Snapshots carry a list of bosses; the second boss of a twin-boss level is yellow, each boss has a
  dark core.
- The balance report was measured again with the new bots (`reports/balance.md`): the reference
  mix is now `bold` alone, and the curve keeps its shape, from 100 % at level 1 to about 10 % by
  level 45, so the generator's knobs did not change.
- Not done: generated twin-boss levels. They need gate layouts that the reference bots cannot play,
  so their difficulty could not be measured. Training still plays the four curated ones.

## Milestones

1. **Done:** repo, wasm core, build, size gate, generator, Run, codes.
2. **Done, balance:** `scripts/balance.sh` plays the main repository's reference bots (the reference mix, bold
   alone) on generated levels and writes `reports/balance.md`. The clear rate falls smoothly
   from 98-100 % at level 1 to about 8-15 % by level 45, with a rest level every fifth level (easier)
   and a boss level every tenth (a size-8 boss). Bots are weaker than people.
3. **Done, shell:** pause when the page is hidden or loses focus (and P or Escape), a tick cap per
   frame, one animation-frame chain, keys prevented only while playing and only the bound ones,
   audio unlocked on the first gesture, the daily seed read when a Run starts, a readable error
   page if the engine cannot start.
4. **Done, first minute:** title screen, level intro cards, a first-run tutorial on training
   level 1, score and depth in the HUD, juice (sparks, a floating gain, shake, flash), a blinking
   player while invulnerable, a boss with a core and minions with a center, so shapes tell them
   apart without colour.
5. **Done, phones:** the cell size is the largest whole number of pixels that fits (6 px on a
   390 px phone, a 360 px field), no banner, a sticky touch bar clear of the home bar, no scroll or
   pull-to-refresh while playing, a landscape layout.
6. **Done, sharing:** Copy code, Copy link (`#r=<code>` verifies on open), a Wordle-style result
   line, streak and best depth, a leaderboard from pasted codes, watch at 1×, 2× or 4×.
   `verifyCode` rejects a bad seed, a future day and bad base64.
7. **Done, packaging and CI:** `npm run pack` writes `pack/index.html` (everything inlined: no
   file is fetched, so even an opaque-origin sandbox cannot refuse one) and two deterministic zips;
   `.github/workflows/ci.yml` typechecks, tests, builds with the size gate and plays the build in
   Chromium and WebKit (`npm run e2e`), under a strict policy, a policy that allows only itself and a
   sandboxed frame.
8. **Done, TypeScript core fallback:** `src/tscore/` is a pure-TypeScript port of the Rust core
   (no BigInt; keccak on 32-bit halves), about 30 KB minified and about 3.7× slower than wasm per
   tick, which is far inside the 15 Hz budget. It follows rules version 6, twin bosses included. `bootEngine` falls back to it when WebAssembly is
   missing or refused, and `?engine=ts` forces it. `test/parity.test.ts` holds it to the wasm build
   tick by tick (state hash, snapshot, grid, journal, replay traces, twin-boss levels, and the error
   codes of 1,000 mutated levels and 150 mutated journals), and the e2e tests verify a wasm Run code on the port.
9. **Done, polish:** an attract mode (the first level plays itself from a short input script behind
   the title; a test holds the script to a good capture on both engines), a ghost of today's best
   Run on each level (a second engine replays its journal in step), and a looping synth music
   (bass and arpeggio, with its own switch). WebKit is verified: the e2e tests pass there too.
10. **Done, contest fit:** the upload is checked against the guide's extension list and file count,
    the single file names no URL, the build is tested at 350 × 480 in the contest's sandbox frame, and
    the start buttons wait for the engine. The first real upload still shows the host's policy for
    WebAssembly and inline scripts; the three upload forms and the TypeScript engine cover each
    case.
11. **Open:** smooth interpolation of entity movement
   (render only); a bigger curated campaign; ask the organisers whether they have an AI-asset policy.

## Risks

- The host's policy is unknown: inline scripts and `crossorigin` module scripts in an opaque origin
  may be refused (`pack` makes three forms for that), and wasm may be refused (the port covers it).
- Generated levels can be much easier or harder than their depth suggests: the bots measure it.
- The core is a copy: it must stay byte-identical to the main repo's (`CORE_SOURCE.md`).
