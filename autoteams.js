// Picks the set of teams with the highest summed value that the charges allow.
//   cands  [{v: value, g: [resource index, ...]}]   a candidate can be picked as often as the charges allow
//   caps   [charges per resource]                   limit = most teams to pick (Infinity = no limit)
// Returns {picks: [candidate index, repeated per use], value, bound}: no selection can be worth more than
// bound, so value === bound is a proven optimum (to half a DPS). Stops after ms with the best so far.
//
// Branch and bound: the linear relaxation (fractions of teams allowed, solved by simplex) gives the upper
// bound; a fractional team is then split into "at least the next whole number" and "at most the one below".
function solveTeams(cands, caps, limit = Infinity, ms = 1000) {
  const end = Date.now() + ms, EPS = 1e-9, WORTH = 0.5;
  const M = caps.length;                                       // the team limit is one more resource
  const cap0 = [...caps, Math.min(limit, caps.reduce((a, b) => a + b, 0))];
  let best = { value: 0, picks: [] }, timedOut = false, openBound = 0;

  const room = (c, cap, u = c.u) => { for (const g of c.g) if (cap[g] < u) u = cap[g]; return u; };
  const take = (c, cap, n) => { for (const g of c.g) cap[g] -= n; };
  const keep = (value, chosen, used) => {
    if (value > best.value + 1e-6) best = { value, picks: chosen.concat([...used].flatMap(([c, n]) => Array(n).fill(c.i))) };
  };

  // max sum(v x) with every resource within cap and x <= u. Condensed tableau: rows = basic, columns = nonbasic.
  // Returns null when out of time.
  function relax(vars, cap) {
    const n = vars.length, rows = [];
    for (let g = 0; g <= M; g++) {
      const row = new Float64Array(n + 1);
      let any = false;
      vars.forEach((c, j) => { if (c.g.includes(g)) { row[j] = 1; any = true; } });
      if (any) { row[n] = cap[g]; rows.push(row); }
    }
    vars.forEach((c, j) => {                                   // only bounds tighter than the charges need a row
      if (c.u < room(c, cap, Infinity)) { const row = new Float64Array(n + 1); row[j] = 1; row[n] = c.u; rows.push(row); }
    });
    const m = rows.length, obj = new Float64Array(n + 1);
    vars.forEach((c, j) => { obj[j] = -c.v; });
    const col = vars.map((_, j) => j), basic = rows.map((_, i) => n + i);     // labels: < n team, else slack
    for (let it = 0; ; it++) {
      if (it % 32 === 31 && Date.now() > end) return null;
      let s = -1;
      if (it < 2000) { let low = -1e-7; for (let j = 0; j < n; j++) if (obj[j] < low) { low = obj[j]; s = j; } }
      else for (let j = 0; j < n; j++) if (obj[j] < -1e-7 && (s < 0 || col[j] < col[s])) s = j;     // Bland: no cycling
      if (s < 0) break;
      let r = -1, ratio = Infinity;
      for (let i = 0; i < m; i++) if (rows[i][s] > EPS) {
        const q = rows[i][n] / rows[i][s];
        if (q < ratio - EPS || (q < ratio + EPS && basic[i] < basic[r])) { ratio = q; r = i; }
      }
      const R = rows[r], p = R[s];
      for (let j = 0; j <= n; j++) R[j] = j === s ? 1 / p : R[j] / p;
      for (const T of [...rows, obj]) {
        if (T === R || !T[s]) continue;
        const f = T[s];
        T[s] = 0;
        for (let j = 0; j <= n; j++) if (R[j]) T[j] -= f * R[j];
      }
      [col[s], basic[r]] = [basic[r], col[s]];
    }
    const x = new Float64Array(n), cost = new Float64Array(n);   // cost: what one use of an unused team loses
    basic.forEach((k, i) => { if (k < n) x[k] = rows[i][n]; });
    col.forEach((k, j) => { if (k < n) cost[k] = obj[j]; });
    return { value: obj[n], x, cost };
  }

  // A real selection from the relaxed one: whole parts first, then fill up, then swap single teams.
  function round(vars, cap, base, chosen, lp, polish) {
    cap = cap.slice();
    const used = new Map(), byValue = vars.slice().sort((a, b) => b.v - a.v);
    let value = base;
    const add = (map, c, free, want) => {
      const n = Math.min(want, room(c, free, c.u - (map.get(c) || 0)));
      if (n > 0) { take(c, free, n); map.set(c, (map.get(c) || 0) + n); }
      return n > 0 ? n * c.v : 0;
    };
    vars.forEach((c, j) => { value += add(used, c, cap, Math.floor(lp.x[j] + 1e-6)); });
    const order = vars.map((c, j) => [lp.x[j] - Math.floor(lp.x[j] + 1e-6), -lp.cost[j], c]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    for (const [, , c] of order) value += add(used, c, cap, Infinity);
    for (let again = polish; again && Date.now() < end;) {
      again = false;
      for (const out of used.keys()) {
        const map = new Map(used), free = cap.slice();
        if (map.get(out) > 1) map.set(out, map.get(out) - 1); else map.delete(out);
        take(out, free, -1);
        let gain = -out.v;
        for (const c of byValue) if (c !== out) gain += add(map, c, free, Infinity);
        if (gain > 1e-6) { used.clear(); map.forEach((n, c) => used.set(c, n)); cap = free; value += gain; again = true; break; }
      }
    }
    keep(value, chosen, used);
  }

  function node(vars, cap, base, chosen, parentBound) {
    vars = vars.map(c => ({ ...c, u: room(c, cap) })).filter(c => c.u > 0);
    if (!vars.length) { keep(base, chosen, []); return; }
    const lp = Date.now() > end ? null : relax(vars, cap);
    if (!lp) { timedOut = true; openBound = Math.max(openBound, parentBound); return; }
    const bound = base + lp.value;
    if (bound <= best.value + WORTH) return;
    round(vars, cap, base, chosen, lp, !chosen.length);
    const gap = bound - best.value;
    if (gap <= WORTH) return;
    let pick = -1, most = 1e-6;
    lp.x.forEach((x, j) => { const f = Math.abs(x - Math.round(x)); if (f > most) { most = f; pick = j; } });
    if (pick < 0) return;                                      // whole teams only: round() has taken it
    const x = Math.floor(lp.x[pick]), c = vars[pick];
    // a team that costs more than the gap cannot be in a better selection
    const rest = vars.map((o, j) => lp.cost[j] > EPS ? { ...o, u: Math.min(o.u, Math.floor(gap / lp.cost[j])) } : o)
      .filter((o, j) => j !== pick && o.u > 0);
    if (c.u > x) {
      const less = cap.slice(); take(c, less, x + 1);
      node(rest.concat({ ...c, u: c.u - x - 1 }), less, base + (x + 1) * c.v, chosen.concat(Array(x + 1).fill(c.i)), bound);
    }
    node(x ? rest.concat({ ...c, u: x }) : rest, cap, base, chosen, bound);
  }

  const all = cands.map((c, i) => ({ i, v: c.v, g: [...c.g, M], u: Infinity })).filter(c => c.v > 0);
  if (!all.length || cap0[M] <= 0) return { picks: [], value: 0, bound: 0 };
  node(all, cap0, 0, [], Infinity);
  return { picks: best.picks, value: best.value, bound: timedOut ? Math.max(openBound, best.value) : best.value };
}

// Same input, but trades total for evenness: 0 = highest total ... EVEN_CURVE.length - 1 = as even as it gets.
// A team counts v^(1-a) / (1-a) instead of v, so the higher a, the more a gain for a weak team outweighs
// the same gain for a strong one. More DPS always counts for something: no team is made weaker for nothing.
// The number of teams stays that of the highest total (otherwise the evenest set would be a single team),
// and no team is weaker than the weakest one there.
// Returns {picks, total, best: the highest total, proven}.
const EVEN_CURVE = [0, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 12, 16];
function balanceTeams(cands, caps, limit = Infinity, even = 0, ms = 1000) {
  const top = solveTeams(cands, caps, limit, ms), n = top.picks.length, a = EVEN_CURVE[even];
  const plain = { picks: top.picks, total: top.value, best: top.value, proven: top.bound - top.value < 1 };
  if (!a || n < 2) return plain;
  const floor = Math.min(...top.picks.map(i => cands[i].v)), max = Math.max(...cands.map(c => c.v));
  const worth = v => a === 1 ? Math.log(v / max) : (1 - Math.pow(v / max, 1 - a)) / (a - 1);     // 0 at max, below it negative
  const low = worth(floor), idx = cands.map((_, i) => i).filter(i => cands[i].v >= floor);
  if (!(low < 0)) return plain;                                // every team is equally strong
  const SCALE = 1e8;                                           // each team's base of n * SCALE makes n teams beat any n - 1
  const res = solveTeams(idx.map(i => ({ v: (1 - worth(cands[i].v) / low + n) * SCALE, g: cands[i].g })), caps, n, ms);
  if (res.picks.length < n) return { ...plain, proven: false };
  const picks = res.picks.map(k => idx[k]);
  return { picks, total: picks.reduce((s, i) => s + cands[i].v, 0), best: top.value, proven: plain.proven && res.bound - res.value < 1 };
}
if (typeof module !== "undefined") module.exports = { solveTeams, balanceTeams, EVEN_CURVE };
