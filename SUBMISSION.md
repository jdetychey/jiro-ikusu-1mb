# Submitting to 1mbgame.com

The contest's own pages, read on 2026-12-01: [guide](https://www.1mbgame.com/guide.html),
[terms](https://www.1mbgame.com/terms.html), [prizes](https://www.1mbgame.com/prizes.html).

## Upload

Build with `npm run pack` (or take `pack/` from CI's `contest-upload` artifact). Try the uploads
in this order; each is far under the limit (the largest is 385,456 of 1,048,576 bytes):

1. `pack/jiro-ikusu-1mb.zip`: `index.html` with everything inlined, plus the two licence files. No
   file is fetched at run time, so a sandbox with an opaque origin cannot refuse one. Use this one.
2. `pack/index.html`: the same single file, if the form prefers a bare `.html`.
3. `pack/jiro-ikusu-1mb-files.zip`: the build as separate files, for a host that forbids inline
   scripts.

The build is checked against the guide: at most 64 files, only the allowed extensions
(`.html .htm .js .mjs .css .svg .json .glsl .txt .png .webp .woff2`), `index.html` at the root,
no URL in the single file.

## The form

| Field | Answer |
|---|---|
| Mode | New Game |
| GitHub username | your own, then Verify (sign in with GitHub) |
| Game Name | Jiro-ikusu |
| Icon | optional: none |
| One-line pitch | Cut the field away from the boss. A Qix-style arcade game with a daily seeded run, in under 1 MB. |
| GitHub Repo | https://github.com/jdetychey/jiro-ikusu-1mb (then Detect) |
| Contact Email | yours; private, used for payouts |
| X Handle | optional |
| Terms | tick the box: you agree to the Terms & Rules and Privacy Policy, and that you are eligible and not in a sanctioned jurisdiction |

Only you can sign in and accept the terms.

## What the terms mean for the code

- The game is released under the MIT licence (this repository already is), and the organisers get
  a broad licence to use it, including in Ratspeak software and devices. You keep ownership.
- The terms forbid third-party material you cannot license. The only such material is the pixel
  font (Fusion Pixel, SIL Open Font License 1.1), which allows this; its licence travels with every
  upload (`LICENSE-fusion-pixel.txt`, and a notice in the single file).
- The terms forbid tracking scripts, crypto miners and frame-escape code, and the guide forbids any
  network request. The game has none of them.

## Dates and limits

- The December round closes at 00:00 UTC on 1 January 2027; an entry still awaiting approval then
  does not count, and judging takes up to a week. Updates are allowed until the round closes.
- Up to 3 games per GitHub account per round, with unlimited updates.
- Judges rate Fun & Gameplay, Craft & Polish, Originality and 1 MB Cleverness (0 to 5 each), and
  optionally Mobile Friendly.

## Checked against the guide

| Guide | Here |
|---|---|
| Sandbox `allow-scripts allow-pointer-lock`, opaque origin | an e2e test plays the single file in exactly that frame, with a policy that allows nothing but the file itself |
| `connect-src 'none'`, no CDN, no fonts or `fetch` | nothing is requested; the engine, levels, font and art are inline |
| Wrap `localStorage` in try/catch | every read and write is guarded; the page says when nothing is kept |
| Unlock audio on first input | the audio starts on the first key, tap or click |
| Relative paths | the files zip uses relative paths; the single file has none |
| Test at 350 × 480 | an e2e test plays and ends a Run at that size: no sideways scroll, every button reachable |
| WebAssembly is not mentioned | if the sandbox refuses it, the game runs on its TypeScript engine, which is checked against the wasm build tick by tick |
