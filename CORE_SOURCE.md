# Core source

`core/src`, `shell/src` and `wasm/src` are copied unchanged from
[detychey/jiro-ikusu](https://github.com/detychey/jiro-ikusu) at commit `25b0bfe` (`core/src`,
`shell/src`, `web/wasm/src`), rules version 6, and `levels/*.bin` are its 16 curated levels (12 in
level format v1 and 4 twin-boss levels in v2). Only the `Cargo.toml` files differ: `core/` drops its
dev-dependencies, because its tests and the test vectors live in the main repository and run there,
and the release profile here is tuned for size. A rules change is made there first, then copied here
with the same bytes (`scripts/sync-core.sh`), so a journal verifies identically in both.

`src/tscore/` is a TypeScript port of `core/`, kept bit-exact by `test/parity.test.ts`; a change to
`core/` is copied there too, and the parity test fails until it matches.

The client code that follows the rules (`src/core.ts`, `src/level.ts`, `src/journal.ts`,
`src/errors.ts`, `src/input.ts`, `src/touch.ts`) is the main repository's `web/src`, merged by hand
where this repository changed it.
