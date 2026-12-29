#!/usr/bin/env python3
"""Regenerate teams.js and builds.js from phrololab.com (WuWa team damage calculations by Riley).

phrololab solves every team in the browser, but ships the finished solves as static JSON:
  dist/solves/index.json   {states: {"<filter state>": [files]}}; the plain state of a team cost
                           is ",<cost>,,,,,,,"
  dist/solves/<file>       {v, solves: [["t<n>|<cost>|<flags>", [picks, _, [solve, ...], ...]]]}
                           solve = [names, total damage, tenths of a second, per member,
                                    [damage per rotation], [per rotation per member],
                                    [frames per rotation], ...]
DPS as the site shows it = total damage / (sum of frames / 60).
t<n> indexes the team list inside the site's JS bundle. The names in a solve are NOT in slot order,
so slots, the main DPS, resonance modes and weapons are read from that list: headless Chromium
imports the bundle's chunk and the array is found by its shape (export names are minified).

  teams.js   const TIERS = [[key, label]...], TEAMS = [{c: [ids, main DPS first], m: modes, d: [DPS per tier]}]
  builds.js  const BUILDS = {id: {p: name on phrololab, s: signature, b: weapon at r0, q: assumed sequence}}

    python3 tools/update-teams.py
"""
import html
import json
import pathlib
import re
import subprocess
import sys
import tempfile
import urllib.request
from concurrent.futures import ThreadPoolExecutor

SITE = "https://phrololab.com/"
ROOT = pathlib.Path(__file__).resolve().parent.parent
UA = {"User-Agent": "Mozilla/5.0 (wuwa-rotation updater)"}
TIERS = [("s0r0", "S0R0 team"), ("s0r1mdps", "S0R1 main + R0 supports"), ("s0r1", "S0R1 team"),
         ("s2r1mdps", "S2R1 main + R1 supports"), ("s3r1mdps", "S3R1 main + R1 supports"),
         ("s6r1mdps", "S6R1 main + R1 supports"), ("s6r1mdps_s2r1", "S6R1 main + S2R1 supports"),
         ("s6r5mdps", "S6R5 main + S0R1 supports"), ("s6r5", "S6R5 team")]
FREE_SEQ = {1: 6, 2: 2}      # resonator tier -> sequences every calculation assumes (1 = 4-star / Rover)
PROBE = """<!doctype html><meta charset="utf-8"><body><script type="module">
const out = o => { const p = document.createElement("pre"); p.id = "out"; p.textContent = JSON.stringify(o); document.body.append(p); };
try {
  let teams;
  for (const url of %s) {
    const mod = await import(url).catch(() => ({}));     // the UI chunks need the site's own page
    teams = Object.values(mod).find(v => Array.isArray(v) && v.length > 500 && v[0]?.loadouts && v[0]?.mdps);
    if (teams) break;
  }
  out(teams ? teams.map(t => ({ mdps: t.mdps, m: t.loadouts.map(l => ({
    n: l.resonator.name, t: l.resonator.tier, mode: l.mode?.name || "",
    w: l.weapons.map(w => [w.name, w.tier]) })) })) : { err: "no team list in the bundle" });
} catch (e) { out({ err: String(e) }); }
</script>"""


def get(path):
    with urllib.request.urlopen(urllib.request.Request(SITE + path, headers=UA), timeout=60) as r:
        return r.read().decode("utf-8")


def norm(s):
    return re.sub(r"[^a-z0-9]", "", s.lower())


def team_list():
    entry = re.search(r'dist/bundle/index\.js[^"]*', get(""))
    if not entry:
        raise SystemExit("phrololab: bundle entry not found, page layout changed?")
    chunks = sorted(set(re.findall(r"chunk-[A-Z0-9]+\.js", get(entry.group(0)))))
    with tempfile.TemporaryDirectory(prefix="phrololab-") as tmp:
        page = pathlib.Path(tmp, "probe.html")
        page.write_text(PROBE % json.dumps([f"{SITE}dist/bundle/{c}" for c in chunks]), encoding="utf-8")
        dom = subprocess.run(["chromium", "--headless", "--disable-gpu", f"--user-data-dir={tmp}/profile",
                              "--virtual-time-budget=30000", "--dump-dom", page.as_uri()],
                             capture_output=True, text=True, timeout=90).stdout
    m = re.search(r'<pre id="out">(.*?)</pre>', dom, re.S)
    data = json.loads(html.unescape(m.group(1))) if m else {"err": "no output from Chromium"}
    if isinstance(data, dict):
        raise SystemExit("phrololab: " + data["err"])
    return data


def solves(files):
    """{team index: (names, DPS)}"""
    out = {}
    for f in files:
        for key, solve in json.loads(get("dist/solves/" + f))["solves"]:
            if solve[2]:                            # empty = the site could not solve that team at this cost
                s = solve[2][0]
                out[int(key.split("|")[0][1:])] = (set(s[0]) - {"Tune Break"}, s[1] / (sum(s[6]) / 60))
    return out


def js(name, value):
    return f"const {name}=" + json.dumps(value, ensure_ascii=False, separators=(",", ":")) + ";\n"


def main():
    chars = json.loads(re.search(r"=(\[.*\]);", (ROOT / "chars.js").read_text(encoding="utf-8")).group(1))
    ids = {norm(c["i"]): c["i"] for c in chars} | {norm(c["n"]): c["i"] for c in chars}

    def char_id(name):                              # "Electro Rover" -> rover-electro
        rover = re.fullmatch(r"(\w+) Rover", name)
        return ids.get(norm("rover" + rover.group(1) if rover else name))

    index = json.loads(get("dist/solves/index.json"))
    files = [index["states"].get(f",{k},,,,,,,") for k, _ in TIERS]
    if not all(files):
        raise SystemExit("phrololab: a team cost has no published solves, index.json layout changed?")
    with ThreadPoolExecutor(5) as pool:
        listing, *tiers = [f.result() for f in [pool.submit(team_list)] + [pool.submit(solves, f) for f in files]]

    teams, builds, unknown = {}, {}, {}
    for i, t in enumerate(listing):
        members = t["m"]
        for tier in tiers:                          # the two sources must describe the same team
            if i in tier and tier[i][0] != {m["n"] for m in members}:
                raise SystemExit(f"phrololab: team {i} differs between bundle and solves, retry later")
        dps = [round(tier[i][1]) if i in tier else None for tier in tiers]
        missing = [m["n"] for m in members if not char_id(m["n"])]
        for n in missing:
            unknown[n] = unknown.get(n, 0) + 1
        if missing or not any(dps):
            continue
        main_dps = members[t["mdps"].index(True)]
        # the site lists slot 3, 2, 1; the board wants the main DPS first
        order = [main_dps] + [m for m in reversed(members) if m is not main_dps]
        for m in order:
            sig, fallback = m["w"][0], next((w for w in m["w"] if w[1] != 0), m["w"][0])
            b = {"p": m["n"], "b": fallback[0], "q": FREE_SEQ.get(m["t"], 0)}
            if sig[1] == 0 and m["t"] == 0:         # tier 0 = limited, for resonators and weapons alike
                b["s"] = re.sub(r" R\d$", "", sig[0])
            builds.setdefault(char_id(m["n"]), b)
        modes = [m["mode"].replace("Resonance Mode - ", "") for m in order]
        key = (tuple(char_id(m["n"]) for m in order), tuple(modes))
        old = teams.get(key)                        # same team, other rotation: the better one per tier
        teams[key] = [max((x for x in p if x), default=None) for p in zip(old, dps)] if old else dps

    rows = sorted(({"c": list(c), "m": list(m) if any(m) else [], "d": d} for (c, m), d in teams.items()),
                  key=lambda t: -(t["d"][2] or 0))
    head = f"// Generated by tools/update-teams.py from phrololab.com (solves {index['stamp']}).\n"
    (ROOT / "teams.js").write_text(head + js("TIERS", TIERS) + js("TEAMS", rows), encoding="utf-8")
    (ROOT / "builds.js").write_text(head + js("BUILDS", builds), encoding="utf-8")
    print(f"teams.js: {len(rows)} teams from {len(listing)} listed; builds.js: {len(builds)} resonators")
    print("not in the roster, teams skipped:", ", ".join(f"{n} ({k})" for n, k in unknown.items()) or "-")
    print("no team:", ", ".join(c["n"] for c in chars if c["i"] not in builds) or "-")


if __name__ == "__main__":
    sys.exit(main())
