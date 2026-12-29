# wuwa-rotation — CLAUDE.md

Wuthering Waves team builder (roster charges → three-slot teams). Static page, no build step,
published on GitHub Pages: https://alwinvollmer.github.io/wuwa-rotation/ (public repo — everything
committed here is public). `index.html` is the whole app; the `*.js` data files are generated.

## Where the data comes from

| File(s) | Source | Regenerate with |
|---|---|---|
| `chars.js`, `img/<id>.webp`, `img/roster/*.webp`, `img/live/<id>.webm`, `live.js` | shared asset hub **`~/projects/game-assets`** (local project, crawls prydwen.gg + bakes the animated Spine portraits from ww.nanoka.cc) | `python3 tools/sync-assets.py` |
| `teams.js`, `builds.js` | phrololab.com (team DPS at 9 investments; weapons and assumed sequences) | `python3 tools/update-teams.py` (needs `chromium`, ~3 s) |

**Never crawl character images or build loops in this repo.** Characters, portraits, roster art and
the animated loops all come from `~/projects/game-assets` (its CLAUDE.md documents sources, sizes and
the loop pipeline). `tools/sync-assets.py` only copies/resizes from its `dist/`: square art 192 px,
tall roster art 200 px wide, loops = the bundle's 176x220 `small` variant. A character that is
missing or misnamed is fixed in the hub (`./assets.py wuwa`, aliases in `data/aliases.json`),
then synced here. Only the team data is crawled by this repo's own script.

## New patch

```bash
cd ~/projects/game-assets && ./assets.py wuwa faces loops     # hub: new characters + their loops
cd ~/projects/wuwa-rotation && python3 tools/sync-assets.py
python3 tools/update-teams.py      # after sync-assets: teams with a resonator missing from chars.js are skipped
git add -A chars.js live.js img teams.js builds.js && git commit -m "data: update for <version>" && git push
```

## Notes
- The four Rover forms share one roster card (`img/roster/rover.webp`) and stay static: the bundle
  has both a male and a female loop, the gender for the shared card is not decided yet.
- arabwuwa.com (team DPS, weapon and sequence comparisons until 2026-12) is frozen since 2026-10-07; do not go back to it.
- **phrololab data**: the site ships finished solves as static JSON (`dist/solves/`, one file per team cost), but the
  member names in there are NOT in slot order. Slots, main DPS, resonance modes and weapons come from the team list
  inside its JS bundle (docstring of `tools/update-teams.py`). Checked 2026-12-29 against the rendered page at all 9
  costs: DPS identical (< 0.002 %).
- `TEAMS[].c` is main DPS first; `d` follows `TIERS`; `null` = no figure at that investment (some teams need an S3/S6 main).
- The script skips resonators that are not in `chars.js` and prints them (phrololab also lists announced ones).
- Investment "Auto" = `invested()` in `index.html`: exact column where phrololab has one, otherwise `~` (rate taken from the S0 columns).
- `autoteams.js` `solveTeams()` is a pure function (also loads in node). Checked 2026-12-29 against HiGHS (scipy `milp`) on 60 random rosters: up to 12 charges each, repeats allowed: same optimum every time, max 0.3 s. Re-check that way after changing it.
- Evenness slider = `balanceTeams()` in the same file: same solver, team value `v^(1-a)/(1-a)` with `a` from `EVEN_CURVE`, team count fixed to that of the highest total. Checked the same way (468 plans, all optimal, max 1.2 s). "Raise the weakest team, then maximise the total" was tried and dropped: up to 6 s and it leaves the rest uneven.
- Animated portraits: `<video muted loop playsinline>`, only on-screen ones play (IntersectionObserver).
