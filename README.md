# Wuthering Waves Team Builder

A small single-page web app for the Wuthering Waves game modes that ask for **many distinct teams**, where each resonator can only be used a limited number of times per season — and where that limit changes from season to season.

Mark which resonators you own, set how many **charges** (uses) each one has this season, then drag them into three-slot teams. Everything is stored in your browser.

**Live:** https://alwinvollmer.github.io/wuwa-rotation/

## What it does

- **Roster** — all resonators, portraits included. Click a portrait to own it (starts at 1 charge); the `−` / `+` stepper sets charges from 0 to 12. Dropping to 0 removes the resonator and clears it from every team.
- **Teams** — three slots each. Drag a portrait from the roster into a slot, drag a slot onto another slot to swap, or click a portrait and then click a slot (works on touch). A resonator cannot appear twice in one team, and cannot be placed with no charges left.
- **Rover counts once** — the four Rover forms share a single charge pool, and only one form can sit in a team. Own or step any of them and all four follow.
- **Team DPS on the board** — a full team whose trio is calculated on [phrololab.com](https://phrololab.com/) gets a strip under its slots with its rank, DPS (average of four rotations) and the investment that figure is for. Matching ignores slot order and folds the Rover forms together; where a trio is calculated in several variants (another resonance mode or main DPS) the strongest is credited.
- **Investment** — the selector above the teams picks one of phrololab's nine team costs, from *S0R0 team* to *S6R5 team*. **Auto** (default) picks per team, from the sequences and signature flags in your roster.
- **Signature weapons** — every limited resonator is assumed to hold their signature. The crossed-swords badge on an owned portrait (and the weapon line in the detail modal) flags that you *don't* have it; their teams then count as R0.
- **Sequences** — the `S0` badge on an owned portrait steps 0 → 6 (shift-click steps back). phrololab calculates a main DPS at S0, S2, S3 and S6; anything between counts as the next lower one. 4-stars and Rover are always calculated at S6, so they have no badge.
- **Estimates** — figures that are not a calculated column are prefixed `~`. That is a sequenced main DPS in a team with a missing signature (reduced by what that signature costs the same team at S0), and a team that is not calculated itself but shares its first two slots (or first and third) with one that is: the lowest of those is shown, marked **estimate**, less a flat **5%** / **25%** for the slot that differs.
- **needs S3R1 or more** — some teams only work from a certain sequence on and have no figure below it.
- **Auto teams** — builds the set of teams with the highest total DPS that your owned resonators and their charges allow, at the chosen investment. Charges are the only limit, so the same trio can appear more than once; optionally cap the number of teams or keep the full teams already on the board. Shows a preview first, and **Undo** brings the old board back until the next change. Only calculated teams are considered, no estimates. The result is the proven optimum (not "best team first", which wastes shared supports); if the 1.5 s limit is ever hit, the dialog says so.
- **Evenness** — the slider in the Auto teams dialog trades some total DPS for stronger weak teams, from *highest total* to *most even*. The number of teams stays the same and the weakest team never gets weaker; the dialog shows what it costs. If nothing changes, your roster has no better option for the weaker teams.
- **Premium teams** — the crest in a team header flags it as one of your heavy-lifting teams: gold frame, filed corner, `premium` micro-label, gold slot borders and one slow pass of light across the header (suppressed under `prefers-reduced-motion`). A **Premium** tile in the stats row counts them. The flag rides with the team when you reorder, and survives export/import.
- **Reorder teams** — drag a team by its header, or use the `‹` `›` buttons.
- **Recommended teams** — the `i` button on any portrait, in the roster *or* in a team slot, opens that resonator's teams from phrololab.com: rank, DPS and investment, main DPS first. Every team lands in one of three groups, filterable by chips that carry their counts:
  - **On the board** — that exact trio is already placed; the row names which team it is. **Add again** places it once more if all three have a charge to spare.
  - **Ready now** — you own all three with a charge to spare; one click on **Add team** places it and spends the charges.
  - **Needs a charge** — you own the whole team, but its charges are committed to teams already on the board; free one and it moves up.
  - **Missing units** — you do not have these resonators, named individually on the member chips.
- **Charges left** — everything owned but not yet placed, so you can see what is still spendable.
- **Filters** — search, element, rarity, owned only, has charges.
- **Export / Import** — a JSON payload you can copy to another browser.

State lives in `localStorage` under `wuwa.rotation.v1`:

```json
{ "owned": { "camellya": 2 }, "teams": [{ "c": ["camellya", null, null], "p": false }] }
```

`p` is the premium flag. Saves written before it existed stored each team as a bare
`["camellya", null, null]`; those are upgraded on load.

The first visit loads an example roster so the board is not empty; **Reset all** wipes it.

## Files

| Path | Purpose |
| --- | --- |
| `index.html` | The whole app — markup, styles and logic, no build step |
| `chars.js` | Generated character list (`id`, `name`, `element`, `weapon`, `stars`) |
| `img/<id>.webp` | Generated square art, 192 px — used in the detail modal |
| `img/roster/<id>.webp` | Generated tall art, 200 px wide — used in the roster, team slots and bench (all four Rover forms share `rover.webp`, as upstream does) |
| `teams.js` | Generated teams with their DPS at nine investments (1,200+) |
| `img/live/<id>.webm` + `live.js` | Generated animated roster portraits (WebM VP9 + alpha, 176×220) |
| `tools/sync-assets.py` | Regenerates `chars.js`, `img/`, `img/live/` and `live.js` from the shared asset bundle |
| `autoteams.js` | Auto teams solver: simplex + branch and bound, no dependencies |
| `builds.js` | Generated signature / R0 weapon and assumed sequence per resonator |
| `tools/update-teams.py` | Regenerates `teams.js` and `builds.js` |
| `favicon.svg` / `favicon.ico` / `apple-touch-icon.png` | Three team slots, the lead in gold |

## Updating for a new patch

Character data and portraits come from [prydwen.gg](https://www.prydwen.gg/wuthering-waves/characters) and the animated portraits from the game's own Spine portraits (via [nanoka](https://ww.nanoka.cc)). Both are crawled and baked by a separate local asset project (`game-assets`, shared with other tools); this repo only syncs from its bundle:

```bash
python3 tools/sync-assets.py        # after `./assets.py wuwa loops` in game-assets
python3 tools/update-teams.py
git add -A chars.js live.js teams.js builds.js img && git commit -m "data: update for <version>" && git push
```

Team figures are calculated by Riley and published on [phrololab.com](https://phrololab.com/). `tools/update-teams.py`
reads the finished solves the site ships as JSON, plus its team list (through headless Chromium) for slots, main DPS,
resonance modes and weapons. Teams with a resonator that is not in `chars.js` yet are skipped and reported.

Pushing to `main` redeploys GitHub Pages automatically.

## License

MIT — see `LICENSE`.
