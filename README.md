# Jiro-ikusu 1MB

Draw the line. Claim the field. [Jiro-ikusu](https://github.com/detychey/jiro-ikusu) in under 1 MB
(1,048,576 bytes), for [1mbgame.com](https://www.1mbgame.com/): pure offline HTML, JS and CSS, no
network calls, no chain.

- **Training:** the 16 curated levels.
- **Daily Run:** endless generated levels, the same for everyone on a UTC day, harder with each
  level, until a level is not cleared. A Run ends with a code that anyone can verify offline.

Balance is measured with the main repository's playtest bots (`scripts/balance.sh`,
[`reports/balance.md`](reports/balance.md)). The game rules are the deterministic Rust core of the main repository, compiled to a 26 KB wasm
module embedded in the page ([`CORE_SOURCE.md`](CORE_SOURCE.md)). [`PLAN.md`](PLAN.md) has the plan and [`SUBMISSION.md`](SUBMISSION.md) the contest form and checks.

```bash
npm install --legacy-peer-deps
npm test
npm run build   # dist/, and fails above 1,048,576 bytes
npm run pack    # pack/: index.html with everything inlined, and two zips for the upload form
npm run e2e     # plays the build in a browser under strict content policies
```

Needs Rust (see `rust-toolchain.toml`) and Node 22.

## Controls

The arrow keys, or the touch stick on a phone: the four directions are the only controls. You
move one cell a tick along the edge and two while you cut. A level ends when you claim its target,
run out of lives, or reach its time or work limit; there is no key to bank a level, and losing the
last life scores zero. P or Escape pauses, and a paused Run can be given up.

## Licence

MIT ([`LICENSE`](LICENSE)). Entering the contest accepts its terms of service, which license the
game as MIT and let the organisers use it as they please. The pixel font in `public/` is the
Fusion Pixel font under the SIL Open Font License 1.1, which stays with it
([`public/LICENSE-fusion-pixel.txt`](public/LICENSE-fusion-pixel.txt)).
