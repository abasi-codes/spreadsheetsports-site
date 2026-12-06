// Hockey: NHL Trade Simulator (/hockey/trade-simulator/ and /hockey/trade-simulator/<team>/).
// Reads data/hockey_trade.json (tools/page_hockey_trade_sim.py). Every rule check runs here; the static cap sheets on the
// page are built by the generator from the same numbers (charge() below = charge() in the generator).
// Grades: hockey-value-v2. The data file carries each player's neutral ("any team") value; /hockey/trade-simulator/model.json
// (loaded right after) feeds HV2() below, the team-context grade ("For the [team]") and "Would a typical GM do it?";
// /hockey/trade-simulator/detail.json is fetched on the first player-detail open.
// ---------------------------------------------------------------------------------------------------------------------
// hockey-value-v2 trade engine: a JS port of engine/ai/utility.py (team value of a trade, ΔU, with its terms),
// engine/context/{teamstate,lineup}.py (lineup slots, injury waterfall) and engine/ai/accept.py (would a typical GM do it).
// Pure functions over the model file (data/hockey_trade_model.json); no DOM. Parity with the Python reference is checked
// on golden trades (~/research/hockey-value-v2/wp11/tests/parity.mjs).
// Money in dollars of 2026-27 cap share; rates in GAR per 60 above replacement; strength in GAR per game.
function HV2(MD, core, today) {
  const K = MD.K, TM = MD.teams, P = K.P, A0 = K.arch, NOW = K.now, H = 6;
  const day = (iso) => new Date(iso + "T12:00:00");
  const T0 = today || day(K.asof);
  const S0 = day(K.s0), S1 = day(K.s1), DL = day(K.deadline);
  // share of the regular season left (same formula as value.common.frac_left: equals K.frac on the build date)
  const FRAC = T0 <= S0 ? 1 : T0 >= S1 ? 0 : Math.round((S1 - T0) / 864e5) / Math.round((S1 - S0) / 864e5);
  const BEFORE_DL = T0 <= DL;
  const DAYS_DL = Math.max(0, Math.round((DL - T0) / 864e5));
  // ---- players: core row (team, status, group, clause) + model record
  const PL = {}, ROST = {};
  for (const r of core.players) {
    const m = MD.players[r.i];
    if (!m) continue;
    const cl = r.cl || "";
    const p = Object.assign({ id: r.i, t: r.t, g: r.g, st: r.st, x: r.x || "UFA", nmc: cl.includes("NMC") ? 1 : 0,
      ntc: cl.includes("NTC") && !cl.includes("M-") ? 1 : 0, mntc: cl.includes("M-NTC") ? 1 : 0, cap0: r.cap || 0,
    }, m);
    p.kind = m.k === 1 ? "prospect" : "player";
    PL[r.i] = p;
    (ROST[r.t] ||= []).push(r.i);
  }
  const PV = core.picks || {};                // pick values by key "2027-1-TOR" ($1K)
  const pickOwn = {};                         // team -> pick keys owned (the simulator's own lists)
  for (const [t, X] of Object.entries(core.teams)) pickOwn[t] = (X.picks || []).map((k) => `${k[0]}-${k[1]}-${k[2]}`).filter((k) => PV[k]);
  const RT = {};
  for (const r of core.rights || []) RT[r[0]] = { id: r[0], team: r[3], v: r[6] * 1e3 };
  const k1 = (x) => (x || 0) * 1e3;
  const inYear = (p, y) => y >= (p.y0 || 0) && y < (p.y0 || 0) + p.ny;
  const charge = (p, y) => k1((p.ch || [])[y]);
  const capfull = (p, y) => k1((p.cf || p.ch || [])[y]);
  // ---- team context, with the "Plays as" override (spec §9.9)
  const override = {};
  function tc(t) {
    const c = TM[t], o = override[t];
    if (o && o !== c.auto) {
      const pr = K.presets[o];
      return Object.assign({}, c, { m0s: c.m0 > 1e-6 ? pr[0] / Math.max(1e-6, c.m0) : pr[0], mb: [pr[1], pr[2], pr[3], pr[3], pr[3], pr[3]], dl: pr[4], cls: o });
    }
    return Object.assign({}, c, { m0s: 1 });
  }
  // ---- lineup model (context/lineup.py)
  const PEN = 0.15;
  const pen = (r, pct) => r - pct * Math.max(Math.abs(r), PEN);
  const FWD = ["C", "L", "R"];
  function adjF(p, s) {
    const pos = p[1], r = p[3];
    if (pos === "D") return pen(r, P.pen_emergency);
    if (pos === FWD[s]) return r;
    if (s === 0) return pen(r, P.pen_w_at_c);
    if (pos === "C") return pen(r, P.pen_c_at_w);
    return pen(r, P.pen_w_other_side);
  }
  function adjD(p, s) {
    const pos = p[1], sh = p[2], r = p[3];
    if (pos !== "D") return pen(r, P.pen_emergency);
    return sh === (s === 0 ? "L" : "R") ? r : pen(r, P.pen_offside_d);
  }
  function assign(Am, types, weights, order) {
    const n = types.length, m = Am.length;
    const used = new Array(m).fill(false), asg = new Array(n).fill(null);
    for (const k of order) {
      const t = types[k]; let best = 0, bi = null;
      for (let i = 0; i < m; i++) if (!used[i]) { const a = Am[i][t]; if (a > best) { best = a; bi = i; } }
      if (bi !== null) { asg[k] = bi; used[bi] = true; }
    }
    let bench = []; for (let i = 0; i < m; i++) if (!used[i]) bench.push(i);
    const val = (i, t) => { if (i === null) return 0; const a = Am[i][t]; return a > 0 ? a : 0; };
    for (let it = 0; it < 4; it++) {
      let improved = false;
      for (let a = 0; a < n; a++) {
        const ta = types[a], wa = weights[a];
        for (let b = a + 1; b < n; b++) {
          const tb = types[b]; if (ta === tb) continue;
          const ia = asg[a], ib = asg[b];
          if (ia === null && ib === null) continue;
          const wb = weights[b];
          if (val(ib, ta) * wa + val(ia, tb) * wb > val(ia, ta) * wa + val(ib, tb) * wb + 1e-12) { asg[a] = ib; asg[b] = ia; improved = true; }
        }
      }
      for (let k = 0; k < n; k++) {
        const ik = asg[k], t = types[k];
        let bv = val(ik, t), bb = null;
        for (const j of bench) { const v = Am[j][t]; if (v > bv + 1e-12) { bb = j; bv = v; } }
        if (bb !== null) { bench.splice(bench.indexOf(bb), 1); if (ik !== null) bench.push(ik); asg[k] = bb; improved = true; }
      }
      if (!improved) break;
    }
    let tot = 0;
    for (let k = 0; k < n; k++) {
      const i = asg[k];
      if (i !== null) { const a = Am[i][types[k]]; if (a > 0) tot += a * weights[k]; else { bench.push(i); asg[k] = null; } }
    }
    return [tot, asg, bench];
  }
  const SL = {};
  for (const ph of ["RS", "PO"]) {
    const s = K.slots[ph], ft = [], fw = [], dt = [], dw = [];
    for (const m of s.l) for (let k = 0; k < 3; k++) { ft.push(k); fw.push(m); }
    for (const m of s.pr) for (let k = 0; k < 2; k++) { dt.push(k); dw.push(m); }
    const ord = (w) => [...w.keys()].sort((a, b) => w[b] - w[a]);   // slots by minutes (stable, as Python's sorted)
    SL[ph] = { ft, fw, dt, dw, pp: s.pp, pk: s.pk, g1: s.g1, fo: ord(fw), do: ord(dw),
      fws: [...fw].sort((a, b) => b - a), dws: [...dw].sort((a, b) => b - a) };
  }
  function optimize(sk, gk, S, F, D) {
    const vf = assign(F.map((p) => [adjF(p, 0), adjF(p, 1), adjF(p, 2)]), S.ft, S.fw, S.fo)[0];
    const vd = assign(D.map((p) => [adjD(p, 0), adjD(p, 1)]), S.dt, S.dw, S.do)[0];
    const pps = sk.map((p) => p[4]).sort((a, b) => b - a).slice(0, S.pp.length);
    const pks = sk.map((p) => p[5]).sort((a, b) => b - a).slice(0, S.pk.length);
    let vpp = 0, vpk = 0;
    pps.forEach((x, i) => { if (x > 0) vpp += x * S.pp[i]; });
    pks.forEach((x, i) => { if (x > 0) vpk += x * S.pk[i]; });
    const gs = gk.map((g) => g[1]).sort((a, b) => b - a);
    const g1 = gs.length ? Math.max(gs[0], 0) : 0, g2 = gs.length > 1 ? Math.max(gs[1], 0) : 0;
    return (vf + vd + vpp + vpk) / 60 + S.g1 * g1 + (1 - S.g1) * g2;
  }
  // E[Σ_k w_k × (k-th best AVAILABLE rate)] under independent availability (lineup.py _waterfall): exact Poisson-binomial
  // DP over the depth chart, rates floored at replacement (0). In place, from the top of the distribution down.
  const WD = new Float64Array(64);
  function waterfall(rates, avail, weights) {
    const order = [...rates.keys()].sort((a, b) => rates[b] - rates[a]);
    const Kn = weights.length, dist = WD;
    dist.fill(0, 0, Kn + 1); dist[0] = 1;
    let tot = 0, hi = 0;
    for (const i of order) {
      const r = rates[i]; if (r <= 0) break;
      const a = avail[i];
      let sw = 0; const top = Math.min(hi, Kn - 1);
      for (let j = 0; j <= top; j++) sw += dist[j] * weights[j];
      tot += a * r * sw;
      if (a === 0) continue;
      const up = Math.min(hi + 1, Kn);
      if (up === Kn) dist[Kn] += dist[Kn - 1] * a;              // "K or more" absorbs
      for (let j = Math.min(hi + 1, Kn - 1); j >= 1; j--) dist[j] = dist[j] * (1 - a) + dist[j - 1] * a;
      dist[0] *= 1 - a;
      hi = up;
    }
    return tot;
  }
  // the same with everyone available: the top-K rates on the K slots
  function healthy(rates, weights) {
    const r = rates.filter((x) => x > 0).sort((a, b) => b - a);
    let t = 0; for (let j = 0; j < weights.length && j < r.length; j++) t += weights[j] * r[j];
    return t;
  }
  function wfLoss(sk, gk, pm, S, F, D) {
    let loss = 0;
    for (const [grp, w] of [[F, S.fws], [D, S.dws]]) {
      const r = grp.map((p) => p[3]);
      loss += (healthy(r, w) - waterfall(r, grp.map((p) => 1 - (pm[p[0]] || 0)), w)) / 60;
    }
    const av = sk.map((p) => 1 - (pm[p[0]] || 0));
    for (const [col, w] of [[4, S.pp], [5, S.pk]]) {
      const r = sk.map((p) => p[col]);
      loss += (healthy(r, w) - waterfall(r, av, w)) / 60;
    }
    const gw = [S.g1, 1 - S.g1], r = gk.map((g) => g[1]);
    loss += healthy(r, gw) - waterfall(r, gk.map((g) => 1 - (pm[g[0]] || 0)), gw);
    return loss;
  }
  function expected(sk, gk, pm, S) {
    const F = sk.filter((p) => p[1] !== "D"), D = sk.filter((p) => p[1] === "D");
    return optimize(sk, gk, S, F, D) - wfLoss(sk, gk, pm, S, F, D);
  }
  // ---- team strength (context/teamstate.py)
  const PO_RECALLS = 4;
  function pool(ids, y, phase) {
    let out = [];
    for (const i of ids) {
      const p = PL[i];
      if (!p || p.kind !== "player") continue;
      if (y === 0) { if (p.st === "LOAN" || p.st === "JUNIOR") continue; }
      else if (!inYear(p, y)) continue;
      out.push(p);
    }
    if (phase === "PO") {
      const base = out.filter((p) => p.po !== 0 && ["NHL", "IR", "LTIR"].includes(p.st));
      let minors = out.filter((p) => p.po !== 0 && p.st === "MINORS" && p.g !== "G").sort((a, b) => b.ev[0] - a.ev[0]).slice(0, PO_RECALLS);
      const mg = out.filter((p) => p.po !== 0 && p.st === "MINORS" && p.g === "G");
      if (base.filter((p) => p.g === "G").length < 2 && mg.length) minors = minors.concat(mg.sort((a, b) => b.gs[0] - a.gs[0]).slice(0, 1));
      out = base.concat(minors);
    }
    return out;
  }
  // perc: PERCEIVED mode, each rate scaled by the player's perceived/true ratio for that season (r_p; 1 when absent)
  const rpOf = (p, y) => (p.rp ? p.rp[Math.min(y, 7)] ?? 1 : 1);
  function tuples(pl, y, perc) {
    const sk = [], gk = [], pm = {};
    for (const p of pl) {
      const s = perc ? rpOf(p, y) : 1;
      if (p.g === "G") gk.push([p.id, p.gs[y] * s]);
      else sk.push([p.id, p.ps, p.sh, p.ev[y] * s, p.pp[y] * s, p.pk[y] * s]);
      pm[p.id] = p.pm;
    }
    return [sk, gk, pm];
  }
  // banker's rounding, as Python's round()
  const pround = (x) => { const f = Math.floor(x), d = x - f; return d > 0.5 ? f + 1 : d < 0.5 ? f : (f % 2 === 0 ? f : f + 1); };
  const bucket = (o) => Math.min(1, pround(o / 0.05) * 0.05);
  function phases(pl) {
    const cuts = [...new Set([0, 1, ...pl.filter((p) => (p.o0 || 0) > 0.02).map((p) => bucket(p.o0))])].sort((a, b) => a - b);
    const segs = [];
    for (let k = 0; k + 1 < cuts.length; k++) {
      const a = cuts[k], b = cuts[k + 1];
      if (b - a <= 1e-9) continue;
      segs.push([a, b, new Set(pl.filter((p) => (p.o0 || 0) > 0.02 && bucket(p.o0) > a + 1e-9).map((p) => p.id))]);
    }
    return segs;
  }
  const memo = new Map(), lru = new Map();
  function strength(ids, y, phase, perc, mk) {
    if (mk) { const v = memo.get(mk + "|" + y + "|" + phase); if (v !== undefined) return v; }
    // any other roster: a bounded cache keyed by the roster itself, so retention, destination and "Plays as" edits (which
    // don't change who is in the lineup) and undo/redo cost nothing
    const lk = (perc ? "p" : "t") + y + phase + "|" + ids.join(",");
    if (!mk) { const v = lru.get(lk); if (v !== undefined) return v; }
    const val = strength0(ids, y, phase, perc);
    if (mk) memo.set(mk + "|" + y + "|" + phase, val);
    else { lru.set(lk, val); if (lru.size > 3000) lru.delete(lru.keys().next().value); }
    return val;
  }
  function strength0(ids, y, phase, perc) {
    const S = SL[phase], pl = pool(ids, y, phase);
    let val;
    if (y === 0 && phase === "RS") {
      val = 0;
      for (const [a, b, out] of phases(pl)) { const [sk, gk, pm] = tuples(pl.filter((p) => !out.has(p.id)), 0, perc); val += (b - a) * expected(sk, gk, pm, S); }
    } else { const [sk, gk, pm] = tuples(pl, y, perc); val = expected(sk, gk, pm, S); }
    return val;
  }
  // ---- utility (ai/utility.py)
  function interp(xs, ys, d) {
    const n = xs.length;
    if (d <= xs[0]) { const s = (ys[1] - ys[0]) / (xs[1] - xs[0]); return Math.max(0, ys[0] + s * (d - xs[0])); }
    if (d >= xs[n - 1]) { const s = (ys[n - 1] - ys[n - 2]) / (xs[n - 1] - xs[n - 2]); return Math.min(1, ys[n - 1] + s * (d - xs[n - 1])); }
    let i = 1; while (xs[i] < d) i++;
    const t = (d - xs[i - 1]) / (xs[i] - xs[i - 1]);
    return ys[i - 1] + t * (ys[i] - ys[i - 1]);
  }
  const ubar = (c, drs, dpo) => { const p = interp(K.grid, c.pc, drs), q = interp(K.grid, c.cc, dpo); return p + K.B * p * q; };
  function mult(c, y, a) {
    if (y <= 0) return 1;
    const m = y <= H ? c.mb[Math.min(y, H) - 1] : 1;
    const st = a && y >= 3 ? 1 - a.shortTermism : 1;
    return m * Math.pow(c.dl / 0.952, y) * st;
  }
  const pickYear = (key) => +key.split("-")[0], pickRound = (key) => +key.split("-")[1], pickOrig = (key) => key.split("-")[2];
  function pickPV(c, key, a, perc) {
    const pk = PV[key]; if (!pk) return 0;
    let v = 0; pk.ps.forEach((x, j) => { v += k1(x) * mult(c, pickYear(key) + j - NOW, a); });
    if (perc && a && pickRound(key) === 1) v *= 1 + a.firstRoundLabel;
    return v;
  }
  const prospectPV = (c, p, a) => (p.pps || [p.pv || 0]).reduce((s, x, j) => s + k1(x) * mult(c, j, a), 0);
  const rightsPV = (c, r, a) => r.v * ((mult(c, 2, a) + mult(c, 3, a) + mult(c, 4, a)) / 3);
  const arch = (mode) => (mode === "PERCEIVED" ? A0 : Object.assign({}, A0, { shortTermism: 0, firstRoundLabel: 0 }));
  const rel = (age) => (P.buyout_reluctance.find(([amax]) => age < amax) || [0, 1])[1];
  const baseIds = (t) => ROST[t] || [];
  function rosterAfter(t, tr) {
    const out = new Set(tr.assets.filter((x) => x.kind === "player" && x.from === t).map((x) => x.id));
    return baseIds(t).filter((i) => !out.has(i)).concat(tr.assets.filter((x) => x.kind === "player" && x.to === t).map((x) => x.id));
  }
  function phiDecay(t, moved, y, phi3, perc) {
    const inc = {};
    for (const x of moved) { const p = PL[x.id]; if (x.to === t && inYear(p, y)) inc[p.g] = (inc[p.g] || 0) + 1; }
    let tot = 0;
    for (const x of moved) {
      const p = PL[x.id]; if (!inYear(p, y)) continue;
      let war = y < (p.wr || []).length ? p.wr[y] : 0;
      if (perc) war *= rpOf(p, y);
      const fb = p.fb;
      let ph = phi3 === null ? fb : fb + (Math.max(0, Math.min(1.2, phi3)) - fb) * Math.pow(0.5, y - 3);
      if (x.to === t) { if (inc[p.g] > 1) ph *= 1 / (1 + P.group_phi_k * (inc[p.g] - 1)); tot += ph * Math.max(0, war); }
      else tot -= ph * Math.max(0, war);
    }
    return tot;
  }
  function frictions(t, tr, before, after) {
    let f = 0;
    const dc = tr.assets.filter((x) => (x.kind === "player" || x.kind === "prospect") && x.to === t).length
      - tr.assets.filter((x) => (x.kind === "player" || x.kind === "prospect") && x.from === t).length;
    const c0 = TM[t] ? TM[t].ncon : 0, c1 = c0 + dc;
    f += P.fr_contract * (Math.max(0, c1 - 47) - Math.max(0, c0 - 47));
    f += P.fr_piece * Math.max(0, tr.assets.filter((x) => x.to === t).length - 3);
    for (const x of tr.assets) if (x.kind === "player" && x.from === t && (x.retain || 0) > 0) f += P.fr_retention_slot[BEFORE_DL ? "pre_deadline" : "other"];
    const act0 = before.filter((i) => PL[i] && PL[i].st === "NHL").length;
    const inN = tr.assets.filter((x) => x.kind === "player" && x.to === t && PL[x.id].st === "NHL").length;
    const outN = tr.assets.filter((x) => x.kind === "player" && x.from === t && PL[x.id].st === "NHL").length;
    const R = P.roster_max, over = Math.max(0, act0 + inN - outN - R) - Math.max(0, act0 - R);
    if (over > 0) {
      const cand = after.map((i) => PL[i]).filter((p) => p && p.st === "NHL" && p.g !== "G").sort((a, b) => (a.tv || 0) - (b.tv || 0));
      for (const p of cand.slice(0, over)) { if (p.wx) continue; f += P.p_claim * Math.max(0, k1(p.tv)); }
    }
    return f;
  }
  function utility(t, tr, mode = "TRUE") {
    const a = arch(mode), perc = mode === "PERCEIVED", c = tc(t);
    const before = baseIds(t), after = rosterAfter(t, tr);
    const incoming = tr.assets.filter((x) => x.to === t), outgoing = tr.assets.filter((x) => x.from === t);
    const moved = tr.assets.filter((x) => x.kind === "player" && (x.to === t || x.from === t));
    const terms = {}; const add = (k, v) => { terms[k] = (terms[k] || 0) + v; };
    const dS = [];
    const mk = (perc ? "p|" : "t|") + t;
    let drs = 0, dpo = 0;
    if (moved.length) {
      drs = strength(after, 0, "RS", perc) - strength(before, 0, "RS", perc, mk);
      if (BEFORE_DL && c.ppo > 1e-4) dpo = strength(after, 0, "PO", perc) - strength(before, 0, "PO", perc, mk);
    }
    const u0 = ubar(c, 0, 0);
    if (BEFORE_DL) {
      const k = c.kap * c.m0s, rs = k * (ubar(c, drs, 0) - u0), both = k * (ubar(c, drs, dpo) - u0);
      add("onIceNow", rs); add("playoffRun", both - rs);
    }
    dS.push(drs);
    let phi3 = null;
    const gl = Math.max(1, c.gl);
    for (let y = 1; y <= H; y++) {
      if (!moved.length) { dS.push(0); continue; }
      let dwar, ds;
      if (y <= 3) {
        // nobody who moves is under contract that season: same lineup pool before and after, so ΔS is exactly 0
        ds = moved.some((x) => inYear(PL[x.id], y)) ? strength(after, y, "RS", perc) - strength(before, y, "RS", perc, mk) : 0;
        dwar = ds * 84 / K.gpw;
        if (y === 3) {
          const raw = moved.reduce((s, x) => s + (inYear(PL[x.id], 3) ? PL[x.id].wr[3] * (x.to === t ? 1 : -1) : 0), 0);
          phi3 = Math.abs(raw) > 0.05 ? dwar / raw : null;
        }
      } else { dwar = phiDecay(t, moved, y, phi3, perc); ds = dwar * K.gpw / 84; }
      dS.push(ds);
      add("future", dwar * K.P_win * c.mb[y - 1] * Math.pow(c.dl, y) * (y >= 3 ? 1 - a.shortTermism : 1));
    }
    const dCap = [];
    for (let y = 0; y <= H; y++) {
      let dc = 0;
      const msal = K.ms[y];
      for (const x of moved) {
        const p = PL[x.id];
        if (capfull(p, y) <= 0) continue;
        const r = x.retain || 0;
        const on = y === 0 ? (["NHL", "IR", "LTIR"].includes(p.st) ? 1 : 0) : (p.pn ? p.pn[Math.min(y, p.pn.length - 1)] : 1);
        const net = charge(p, y) * (1 - r) - msal * on;
        dc += x.to === t ? net : -net;
      }
      if (y === 0) dc *= FRAC;
      dc *= K.cs[y];
      dCap.push(dc);
      const lam = c.lam[Math.min(y, c.lam.length - 1)];
      const v = Math.pow(c.dl, y) * lam * dc * (y >= 3 ? 1 - a.shortTermism : 1);
      add(y === 0 ? "capNow" : "capLater", -v);
    }
    for (const [L, sg] of [[incoming, 1], [outgoing, -1]]) {
      for (const x of L) {
        if (x.kind === "pick") add("picks", sg * pickPV(c, x.id, a, perc));
        else if (x.kind === "prospect") add("prospects", sg * prospectPV(c, PL[x.id], a));
        else if (x.kind === "rights") add("prospects", sg * rightsPV(c, RT[x.id], a));
      }
    }
    if (BEFORE_DL) {
      const outPicks = new Set(outgoing.filter((x) => x.kind === "pick").map((x) => x.id));
      const dpts0 = drs * gl * K.ppg, dpts1 = (dS.length > 1 ? dS[1] : 0) * 84 * K.ppg;
      for (const key of pickOwn[t] || []) {
        const pk = PV[key];
        if (pickOrig(key) !== t || outPicks.has(key) || pk.dvp == null) continue;
        if (pickYear(key) === NOW + 1) add("ownPickChange", pk.dvp * dpts0);
        else if (pickYear(key) === NOW + 2) add("ownPickChange", pk.dvp * dpts1 * 0.5);
      }
    }
    for (const x of moved) {
      const p = PL[x.id], sg = x.to === t ? 1 : -1;
      const yk = p.ny ? (p.y0 || 0) + p.ny : 1;
      if (p.ctl) add("control", sg * k1(p.ctl) * mult(c, yk, a) / Math.pow(0.95, yk) * Math.pow(0.952, yk));
      if (p.pd) { const m = Math.max(2, yk); add("control", sg * k1(p.pd) * mult(c, m, a) / Math.pow(0.95, m) * Math.pow(0.952, m)); }
      const ov = p.ov || [0, 0], r = x.retain || 0;
      const ovr = x.to === t ? k1(ov[0]) + (k1(ov[1]) - k1(ov[0])) * Math.min(1, r / 0.5) : k1(ov[0]);
      add("exitOptions", sg * ovr * rel(p.ag));
    }
    add("frictions", -frictions(t, tr, before, after));
    const dU = Object.values(terms).reduce((s, v) => s + v, 0);
    return { team: t, dU, terms, dS, dCap, d_rs: drs, d_po: dpo, mode, cls: c.cls, m0: c.m0 * c.m0s };
  }
  // ---- neutral ("any team") value and market value (utility.neutral_value / market_value)
  function neutral(x) {
    if (x.kind === "pick") return k1((PV[x.id] || {}).v);
    if (x.kind === "rights") return (RT[x.id] || {}).v || 0;
    const p = PL[x.id];
    if (!p) return 0;
    if (x.kind === "prospect" || p.kind === "prospect") return k1(p.pv);
    let tot = k1(p.tv);
    const r = x.retain || 0;
    if (r && p.cs != null) tot += r * k1(p.cs) + (k1((p.ov || [0, 0])[1]) - k1((p.ov || [0, 0])[0])) * Math.min(1, r / 0.5);
    return tot;
  }
  function market(x) {
    if (x.kind === "pick") return k1((PV[x.id] || {}).v) * (1 + (pickRound(x.id) === 1 ? A0.firstRoundLabel : 0));
    if (x.kind === "rights") return (RT[x.id] || {}).v || 0;
    const p = PL[x.id];
    if (p.kind === "prospect") return k1(p.pv);
    if (!p.mv) return neutral(x);
    return k1(p.mv[0]) + (x.retain || 0) * k1(p.mv[1]);
  }
  // ---- acceptance (ai/accept.py, trade-sim options: no noise, θ0 = 0, the balanced archetype)
  const crc = (() => { const T = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; T.push(c >>> 0); } return (s) => { let c = 0xffffffff; for (const ch of new TextEncoder().encode(s)) c = T[(c ^ ch) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }; })();
  const u01 = (s) => crc(s) / 2 ** 32;
  const c6 = {};
  function core6(t) {
    return c6[t] ||= baseIds(t).map((i) => PL[i]).filter((p) => p.kind === "player" && p.w0 != null).sort((a, b) => b.w0 - a.w0).slice(0, 6).map((p) => p.id);
  }
  const unt = {};
  function untouchables(t) {
    const uk = t + "|" + (override[t] || "");
    if (unt[uk]) return unt[uk];
    const c = tc(t);
    let pl = baseIds(t).map((i) => PL[i]).filter((p) => p.kind === "player" && p.w0 != null);
    if (c.cls === "REBUILD") pl = pl.filter((p) => p.ag <= 25.5);
    pl.sort((a, b) => ((b.tv || 0) + 0.5 * b.w0) - ((a.tv || 0) + 0.5 * a.w0));
    const out = pl.slice(0, 2).map((p) => p.id);
    const pros = baseIds(t).map((i) => PL[i]).filter((p) => p.kind === "prospect").sort((a, b) => (b.pv || 0) - (a.pv || 0));
    if (c.cls === "REBUILD" && pros.length && k1(pros[0].pv) > 5e6) out.push(pros[0].id);
    return (unt[uk] = out);
  }
  const keepCache = new Map();
  function keepValue(t, id) {
    // precomputed for his own team at the model's class (kv); recomputed when "Plays as" overrides it
    if (!override[t] && PL[id] && PL[id].kv != null && PL[id].t === t) return k1(PL[id].kv);
    const key = t + "|" + id + "|" + (override[t] || "");
    if (!keepCache.has(key)) keepCache.set(key, -utility(t, { assets: [{ kind: "player", id, from: t, to: "_X" }] }, "PERCEIVED").dU);
    return keepCache.get(key);
  }
  function resale(seller, id) {
    if (!BEFORE_DL) return 0;
    const p = PL[id], c = TM[seller], v2 = k1(p.v2 || 0);
    const eps = P.deadline_eps * Math.min(1, DAYS_DL / 85);
    const keep = keepValue(seller, id);
    const gl = Math.max(1, c.gl), s = Math.min(1, (c.gld || 0) / gl);
    const ptr = P.p_tradable * (1 - Math.min(0.9, p.o0 || 0));
    return ptr * Math.max(0, v2) * (1 - eps) - P.hold_injury_risk * Math.max(0, v2) - keep * (1 - s);
  }
  const posType = (p) => (p.g === "G" ? "G" : p.ps === "C" ? "C" : p.ps === "L" ? "LW" : p.ps === "R" ? "RW" : p.sh === "R" ? "RD" : "LD");
  function theta(t, tr, wants) {
    const th = { base: 0 }, a = A0; const add = (k, v) => { th[k] = (th[k] || 0) + v; };
    const core = new Set(core6(t));
    const out = tr.assets.filter((x) => x.from === t);
    let Vout = 0;
    const partner = (out[0] || {}).to || (tr.assets.find((x) => x.to === t) || {}).from;
    const sameDiv = TM[partner] && TM[partner].div === TM[t].div && partner !== t;
    th.endowment = 0;
    for (const x of out) {
      let v;
      if (x.kind === "player" && PL[x.id].kind === "player") {
        v = Math.max(0, keepValue(t, x.id));
        // "wants out" (what-if): the seller's reservation drops (spec §6.5): no endowment, 15% off his keep value
        const wo = wants && wants.has(x.id);
        if (wo) add("wantsOut", -0.15 * v);
        add("endowment", (wo ? 0 : a.endowment.nhl) * v);
        const pl = PL[x.id];
        const sellerRental = ["REBUILD", "RETOOL"].includes(tc(t).cls) && pl.ag >= 29 && pl.ny <= 1;
        if (core.has(x.id) && !wo && !sellerRental) add("star", P.alpha_star);
        if (BEFORE_DL) add("resale", Math.max(0, resale(t, x.id)));
      } else {
        v = Math.max(0, neutral(x));
        if (x.kind === "prospect" || x.kind === "rights" || x.kind === "player") add("endowment", a.endowment.prospect * v);
      }
      Vout += v;
      if (sameDiv) add("divRival", a.divRivalTax * v);
    }
    if (BEFORE_DL) {
      for (const x of tr.assets) {
        if (x.to !== t || x.kind !== "player") continue;
        const pl = PL[x.id];
        if (pl.ny === 1 && (pl.y0 || 0) === 0 && pl.x === "UFA" && ["REBUILD", "RETOOL"].includes(tc(pl.t).cls) && pl.t !== t) {
          const ok = "own|" + t + "|" + x.id + "|" + (override[t] || "") + "|" + (x.retain || 0);
          if (!keepCache.has(ok)) keepCache.set(ok, utility(t, { assets: [Object.assign({}, x, { from: pl.t })] }, "PERCEIVED").dU);
          const own = keepCache.get(ok);
          add("market", Math.max(0, own - k1(pl.v2 || 0)));
        }
      }
    }
    th.annoy = 0;
    if (DAYS_DL >= 0 && DAYS_DL <= 7 && BEFORE_DL) {
      const needs = new Set(TM[t].needs || []);
      if (tr.assets.some((x) => x.to === t && x.kind === "player" && needs.has(posType(PL[x.id])))) add("urgency", -P.urgency);
    }
    return [th, Vout];
  }
  function legal(t, tr) {
    const msgs = [];
    const d = tr.assets.filter((x) => (x.kind === "player" || x.kind === "prospect") && x.to === t).length
      - tr.assets.filter((x) => (x.kind === "player" || x.kind === "prospect") && x.from === t).length;
    if (TM[t].ncon + d > 50) msgs.push("over the 50-contract limit");
    if (BEFORE_DL || T0 <= S1) {
      let addc = 0;
      for (const x of tr.assets) {
        if (x.kind !== "player") continue;
        const ch = charge(PL[x.id], 0) * (1 - (x.retain || 0));
        if (x.to === t) addc += ch; else if (x.from === t) addc -= ch;
      }
      const room = k1(TM[t].acq0);
      if (addc > 0 && addc > room + 1) msgs.push("not enough cap room");
    }
    const ret = tr.assets.filter((x) => x.kind === "player" && x.from === t && (x.retain || 0) > 0);
    if (ret.length) {
      if (ret.some((x) => x.retain > 0.5 + 1e-9)) msgs.push("retention above 50%");
      if (TM[t].rn + ret.length > 3) msgs.push("more than 3 retained contracts");
      if (k1(TM[t].ramt) + ret.reduce((s, x) => s + capfull(PL[x.id], 0) * x.retain, 0) > 0.15 * K.cap0) msgs.push("retained total above 15% of the cap");
    }
    return msgs;
  }
  function consent(tr) {
    const out = {};
    for (const x of tr.assets) {
      if (x.kind !== "player") continue;
      const p = PL[x.id];
      if (!(p.nmc || p.ntc || p.mntc)) continue;
      const cls = TM[x.to] ? tc(x.to).cls.toLowerCase() : "bubble";
      let pr = P.consent_base[cls] ?? 0.45;
      if (p.mntc && u01(`mntc|${p.id}|${x.to}|${NOW}`) < 0.4) pr = 0;
      out[p.id] = pr;
    }
    return out;
  }
  function vetoes(t, tr, res, th, wants) {
    const c = tc(t), v = [];
    const outP = tr.assets.filter((x) => x.from === t && (x.kind === "player" || x.kind === "prospect")).map((x) => x.id);
    const un = new Set(untouchables(t));
    const hit = outP.filter((i) => un.has(i));
    if (hit.length && !outP.some((i) => wants && wants.has(i))) v.push(["untouchable", hit]);
    for (const i of outP) {
      const p = PL[i];
      if (p.ra != null && p.ra < 15 && !(c.cls === "CONTENDER" && BEFORE_DL && DAYS_DL <= 7)) v.push(["recently_acquired", [i]]);
    }
    const ice0 = (res.terms.onIceNow || 0) + (res.terms.playoffRun || 0);
    if (c.cls === "CONTENDER" && ice0 < -1e6 && res.dU < 2 * Math.max(th, 1e5)) v.push(["contender_weaker", []]);
    if (c.cls !== "REBUILD") { const core = new Set(core6(t)); if (outP.filter((i) => core.has(i)).length >= 3) v.push(["sell_core", []]); }
    if (c.cls === "REBUILD" || c.cls === "RETOOL") {
      for (const x of tr.assets) {
        if (x.to !== t || x.kind !== "player") continue;
        const p = PL[x.id], yrs = p.ny;
        const paid = (res.terms.picks || 0) + (res.terms.prospects || 0) >= Math.max(1e6, 0.5 * res.dU);
        if (p.ag >= 30 && yrs >= 3 && !(paid && res.dU >= 2 * Math.max(th, 1e6))) v.push(["rebuild_old_term", [x.id]]);
      }
    }
    for (const [pid, pr] of Object.entries(consent(tr))) if (pr < 0.5) v.push(["clause", [pid]]);
    if (c.cls === "CONTENDER" && BEFORE_DL) {
      const po = rosterAfter(t, tr).map((i) => PL[i]).filter((p) => p && p.kind === "player" && p.po !== 0 && (p.st === "NHL" || p.st === "IR"))
        .reduce((s, p) => s + charge(p, 0), 0);
      if (po > K.cap0 + 1) v.push(["playoff_cap", []]);
    }
    return v;
  }
  function accept(t, tr, wants) {
    const res = utility(t, tr, "PERCEIVED");
    const [thT, Vout] = theta(t, tr, wants);
    const th = Object.values(thT).reduce((s, v) => s + v, 0);
    const Vin = tr.assets.filter((x) => x.to === t).reduce((s, x) => s + Math.max(0, neutral(x)), 0);
    const tau = P.tau_k * Math.max(Vin, Vout, P.tau_floor);
    const lg = legal(t, tr), vet = vetoes(t, tr, res, th, wants);
    const mOut = tr.assets.filter((x) => x.from === t).reduce((s, x) => s + market(x), 0);
    const mIn = tr.assets.filter((x) => x.to === t).reduce((s, x) => s + market(x), 0);
    const fleece = mOut - mIn >= A0.fleeceGuard;
    const z = (res.dU - th) / tau;
    let I = 1 / (1 + Math.exp(-Math.max(-50, Math.min(50, z))));
    if (vet.length || lg.length || fleece) I = Math.min(I, 0.05);
    const word = K.words.find(([thr]) => I >= thr)[1];
    return { team: t, dU: res.dU, theta: th, thetaTerms: thT, interest: I, word, vetoes: vet, legal: lg, fleece, mOut, mIn, tau, utility: res };
  }
  return { utility, accept, neutral, market, tc, override, core6, untouchables, resale, keepValue, strength, PL, ROST, pickOwn, FRAC, BEFORE_DL,
    clearCache: () => keepCache.clear() };
}
if (typeof module === "object" && module.exports) module.exports = { HV2 };

if (typeof document !== "undefined") document.addEventListener("DOMContentLoaded", async () => {
  const { data, $, $$, esc, track, reveal, newsletter, SUB } = SS;
  // shared trade links (?t=) are never indexed; the page head already does this inline, this is the fallback for older
  // HTML. It runs before the 400 KB data fetch, so a slow or failed load can't leave a ?t= URL without it
  if (new URLSearchParams(location.search).get("t") && !document.querySelector('meta[name="robots"]')) document.head.append(Object.assign(document.createElement("meta"), { name: "robots", content: "noindex" }));
  const sub = $("#sub-page"); if (sub) sub.href = SUB;
  const nl = $("#nl-page"); if (nl) newsletter(nl);
  const root = $("#sim"); if (!root) return;
  const loading = root.querySelector(".ts-loading"); if (loading) loading.hidden = false;   // static HTML keeps it hidden for no-JS readers
  // the data can fail to load (offline, blocked, a bad deploy): say so in plain English, point to the static cap sheets
  // below, and offer a retry (site.js data() doesn't cache a failed load)
  let D;
  for (;;) {
    try { D = await data("hockey_trade"); if (!D || !D.teams || !D.players) throw new Error("bad data"); break; }
    catch {
      root.innerHTML = `<div class="ts-loading ts-loadfail" role="alert"><p>Couldn't load the contract data. Check your connection and reload. ${root.dataset.team
        ? "This team's full cap sheet is below; every other team's is linked at the bottom of the page."
        : "Every team's cap sheet is below."}</p><button class="ts-btn" type="button" data-retry>Retry</button></div>`;
      const btn = root.querySelector("[data-retry]");
      await new Promise((res) => btn.addEventListener("click", res, { once: true }));
      root.innerHTML = `<div class="ts-loading muted" role="status">Loading every NHL contract…</div>`;
    }
  }
  // 2026-27 so far: goals/points (goalies: wins/SV%) from the hourly season file the player pages use. Optional extra.
  let SEASON = { sk: {}, gk: {} };
  try {
    const r = await fetch("/data/season_nhl.json?t=" + Math.floor(Date.now() / 3.6e6), { cache: "no-store" });
    if (r.ok) { const s = await r.json(); SEASON = { sk: s.players || {}, gk: s.goalies || {}, lbl: s.season }; }
  } catch {}
  const statOf = (p) => (p.pg ? (p.g === "G" ? SEASON.gk[p.pg] : SEASON.sk[p.pg]) : null);
  const ptsOf = (p) => { const x = statOf(p); return x ? (p.g === "G" ? x.w : x.p) : -1; };
  // hockey-value-v2: money in the data file is in $10K units (vmeta.units); convert once
  const V2 = D.v === 2 && D.vmeta ? D.vmeta : null;
  if (V2) {
    const u = V2.units || 1e4;
    for (const p of D.players) {
      for (const k of ["w", "c", "b", "ov"]) if (p[k]) p[k] = p[k].map((x) => x * u);
      for (const k of ["tot", "ctl", "pd", "mkt", "tm"]) if (p[k] != null) p[k] *= u;
    }
  }
  const C = D.cap, TEAMS = D.teams, CODES = Object.keys(TEAMS).sort((a, b) => TEAMS[a].n.localeCompare(TEAMS[b].n));
  const MAIN = "/hockey/trade-simulator/";
  const byId = Object.fromEntries(D.players.map((p) => [p.i, p]));
  const roster = {}; D.players.forEach((p) => (roster[p.t] ||= []).push(p));
  const COUNTS = ["NHL", "IR", "LTIR", "SEIR"];
  const ST = { IR: "Injured", LTIR: "LTIR", SEIR: "Season-ending IR", SOIR: "Injured", MINORS: "Minors", JUNIOR: "Junior", LOAN: "Loaned", OTHER: "Other" };
  const RD = ["", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th"];

  // ---------- helpers
  // $X.XXM. Never a sign on an amount that rounds to zero: a nonzero one that would show as $0.00M is given in thousands
  // ($4K over the cap reads "−$4K", not "−$0.00M"); same rule as M() in the generator
  const M = (v, d = 2) => {
    const a = Math.abs(v), z = +(a / 1e6).toFixed(d) === 0;
    if (a >= 500 && z) return (v < 0 ? "−" : "") + "$" + Math.round(a / 1e3) + "K";
    return (v < 0 && !z ? "−" : "") + "$" + (a / 1e6).toFixed(d) + "M";
  };
  const SV = (v) => (v > 0.05e6 ? "+" : v < -0.05e6 ? "−" : "") + "$" + (Math.abs(v) / 1e6).toFixed(1) + "M";
  const nick = (t) => TEAMS[t].nick;
  // teams are plural ("the Oilers would be…"); the() mid-sentence, The() to start one
  const the = (t) => "the " + TEAMS[t].nick, The = (t) => "The " + TEAMS[t].nick;
  const poss = (n) => esc(n) + (/s$/.test(n) ? "'" : "'s");
  const CLAUSE = { NMC: "no-movement clause", NTC: "no-trade clause", "M-NTC": "modified no-trade clause" };
  const clauseTxt = (c) => c.split(",").map((x) => CLAUSE[x.trim()] || x.trim()).join(" and a ");
  const sw = (t) => `<span class="sw" style="background:${TEAMS[t].c}"></span>`;
  const day = (iso) => new Date(iso + "T12:00:00");
  const TODAY = new Date(); TODAY.setHours(12, 0, 0, 0);
  const fmtD = (iso) => day(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const fmtShort = (iso) => day(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  // share of the 2026-27 regular season still to play (this season's value and retained cap only count for what's left)
  const S0 = day(D.season.start), S1 = day(D.season.end);
  const FRAC = TODAY <= S0 ? 1 : TODAY > S1 ? 0 : (S1 - TODAY) / (S1 - S0);
  // regular-season days between two dates (75-day retention rule); approximate: every day inside a season's first and last game dates
  const rsDays = (from) => D.rs_windows.reduce((n, [a, b]) => {
    const lo = Math.max(day(a), day(from)), hi = Math.min(day(b), TODAY);
    return n + Math.max(0, Math.round((hi - lo) / 864e5));
  }, 0);
  const calDays = (from) => Math.round((TODAY - day(from)) / 864e5);
  // when trades are allowed (by date, not the hour). Holiday roster freeze, CBA 16.5(d): players on the NHL roster or
  // injured reserve can't be traded from 11:59 p.m. Dec 19 to 12:01 a.m. Dec 28. Trade deadline: no trades after it
  // until a team's season is over (fail through the regular season; after it, only teams still playing are blocked).
  const FREEZE = TODAY.getMonth() === 11 && TODAY.getDate() >= 20 && TODAY.getDate() <= 27;
  const FROZEN = ["NHL", "IR", "LTIR", "SEIR", "SOIR"];
  const DL = D.season.deadline ? day(D.season.deadline) : null;
  const AFTER_DL = DL && TODAY > DL ? (TODAY <= S1 ? "season" : TODAY.getFullYear() === DL.getFullYear() && TODAY.getMonth() < 6 ? "playoffs" : "") : "";
  // what a contract costs a team against this season's cap, given where the player is
  const charge = (st, tw, share) => (COUNTS.includes(st) ? share : st === "MINORS" && !tw ? Math.max(0, share - C.bury) : 0);
  const pickKey = (y, r, o) => `${y}.${r}.${o}`;
  const pickName = (y, r, o, from) => `${y} ${RD[r]}-round pick${o === from ? "" : ` (from ${o})`}`;
  // share of the season left as the value model counts it (value.common.frac_left; equals vmeta.frac on the build date)
  const VS0 = V2 ? day(V2.s0) : S0, VS1 = V2 ? day(V2.s1) : S1;
  const VF = !V2 ? FRAC : TODAY <= VS0 ? 1 : TODAY >= VS1 ? 0 : Math.round((VS1 - TODAY) / 864e5) / Math.round((VS1 - VS0) / 864e5);
  // neutral ("any team") value of a contract to whoever holds it, after retention r (0-0.5): what his play is worth minus
  // what the holder pays over the rest of the deal, plus control after it (RFA years), draft pedigree and the exit option.
  // v2: tot is the engine's total at the build date; retention moves r x the remaining charge to the seller.
  const value = (p, r, thisSeason) => {
    if (V2) {
      if (p.tot == null) return null;
      if (p.m === "prospect") return thisSeason ? 0 : p.tot;
      const w = p.w || [0], c = p.c || [0];
      if (thisSeason) return VF * (w[0] - (1 - r) * c[0]);
      const ov = p.ov || [0, 0];
      return p.tot + (VF - V2.frac) * (w[0] - c[0]) + r * (VF * c[0] + c.slice(1).reduce((s, x) => s + x, 0)) + (ov[1] - ov[0]) * Math.min(1, r / 0.5);
    }
    if (!p.w) return null;
    let v = 0;
    for (let i = 0; i < p.w.length; i++) { const f = i === 0 ? FRAC : thisSeason ? 0 : 1; v += f * (p.w[i] - (1 - r) * p.c[i]); }
    return v;
  };
  // 80% range of that value (b = engine P10/P90 at 0% retained, shifted by the retention), and its sd for the trade band
  const vrange = (p, r) => { if (!V2 || !p.b) return null; const d = value(p, r) - p.tot; return [p.b[0] + d, p.b[1] + d]; };
  const Z80 = 1.2816;
  const sdOf = (lo, hi) => Math.max(0, hi - lo) / (2 * Z80);
  // draft picks: [value, 80% low, high, expected slot, slot change per standings point] ($1K); unsigned draft rights
  const pickV = (y, r, o) => { const x = V2 && D.pv && D.pv[`${y}-${r}-${o}`]; return x ? { v: x[0] * 1e3, lo: x[1] * 1e3, hi: x[2] * 1e3, sl: x[3], dsl: x[4] } : null; };
  const RIGHTS = {}, RBT = {};
  for (const r of D.rights || []) { const x = { id: r[0], n: r[1], pos: r[2], t: r[3], dy: r[4], rd: r[5], v: r[6] * 1e3, lg: r[7], pn: r[8] }; RIGHTS[x.id] = x; (RBT[x.t] ||= []).push(x); }
  Object.values(RBT).forEach((L) => L.sort((a, b) => b.v - a.v));
  // confidence: 2 Solid, 1 Some doubt, 0 Uncertain; a range that crosses zero is always shown as a range (ring dot)
  const QL = ["Uncertain", "Some doubt", "Solid"];
  const dot = (q) => `<i class="ts-dot q${q}" aria-hidden="true"></i>`;
  const M1 = (v) => (v < 0 ? "−" : "") + "$" + (Math.abs(v) / 1e6).toFixed(Math.abs(v) >= 9.95e6 ? 0 : 1) + "M";
  const SR = (lo, hi) => `${lo > 0 ? "+" : ""}${M1(lo)} to ${hi > 0 ? "+" : ""}${M1(hi)}`;
  const crosses = (rg) => rg && rg[0] < 0 && rg[1] > 0;
  // a team the data has over the cap by more than its LTIR (inc): the most cap hit a trade can add before it fails
  // instead of "can't be checked" (its real LTIR room is unknown)
  const INC_ALLOW = 2e6;
  const gradeOf = (net) => (D.grade.find(([, lo]) => net >= lo) || ["F"])[0];

  // ---------- state  { teams: [TRI|""...], moves: [{k:"p", id, from, to, r} | {k:"k", y, rd, o, from, to}] }
  // URL and history values are only used as keys when they're real entries (a code like "constructor" is not a team)
  const own = (o, k) => typeof k === "string" && Object.hasOwn(o, k);
  const isTeam = (t) => own(TEAMS, t);
  const VER = V2 ? 2 : 1;   // share-link format version (see encode)
  const MODES = ["CONTENDER", "PLAYOFF", "BUBBLE", "RETOOL", "REBUILD"], MCH = "cpbtr";
  let S = { teams: ["", ""], moves: [], modes: {} }, notice = "";
  const pre = isTeam(root.dataset.team) ? root.dataset.team : "";
  if (pre) S.teams = [pre, ""];
  const q = new URLSearchParams(location.search);
  if (isTeam(q.get("team"))) S.teams = [q.get("team"), ""];
  const HS = "ssTrade", saved = history.state && history.state[HS];
  if (saved) {
    // the trade being built before a refresh or Back (kept in history.state, not the URL: see sync())
    const d = saved.ts && decode(saved.ts);
    if (d) S = d.S;
    else if (Array.isArray(saved.tt)) {
      const tt = saved.tt.slice(0, 3).map((t, i, a) => (isTeam(t) && a.indexOf(t) === i ? t : ""));
      while (tt.length < 2) tt.push("");
      S = { teams: tt, moves: [], modes: {} };
    }
  } else if (q.get("t")) {
    const d = decode(q.get("t"));
    if (d) {
      S = d.S;
      if (d.bad) notice = `${d.bad === 1 ? "1 piece" : `${d.bad} pieces`} of this shared trade ${d.bad === 1 ? "is" : "are"} no longer valid (a player moved, a pick was used or the data was updated), so ${d.bad === 1 ? "it's" : "they're"} left out below.`;
      // the values (not the trade) moved on since the link was made
      if (V2 && d.date && d.date !== V2.asof) notice = (notice ? notice + " " : "") + `Values updated since this link was made (${fmtShort(d.date)} → ${fmtShort(V2.asof)}).`;
    } else notice = "This shared trade couldn't be loaded: its teams, players or picks are no longer valid, or the link is incomplete.";
  }

  let MD = null, E = null, DET = null, detLoading = null;   // the team model (model.json), its engine, the detail file
  // URL format: ?t=2~TOR.CHI~Mac.20261206~P8478483.CHI.25~K2027.1.TOR.TOR.CHI~R8484389.CHI.TOR
  // (format version ~ teams ~ M + one "Plays as" letter per team (a = auto, c/p/b/t/r = contender, playoff, bubble,
  // retool, rebuild) . values build date ~ player id.to.retain% ~ pick year.round.orig.from.to ~ draft rights id.from.to).
  // Version 1 links (no M part, no rights) still open: every team plays as Auto. Links without a version are version 1.
  function encode() {
    const tm = S.teams.filter(Boolean), parts = [VER, tm.join(".")];
    if (VER >= 2) parts.push("M" + tm.map((t) => (S.modes[t] ? MCH[MODES.indexOf(S.modes[t])] : "a")).join("") + "." + V2.asof.replace(/-/g, ""));
    S.moves.forEach((m) => parts.push(m.k === "p" ? `P${m.id}.${m.to}${m.r ? "." + m.r : ""}` : m.k === "r" ? `R${m.id.slice(1)}.${m.from}.${m.to}` : `K${m.y}.${m.rd}.${m.o}.${m.from}.${m.to}`));
    return parts.join("~");
  }
  // returns { S, bad } (bad = pieces skipped: unknown or moved player, used pick, repeats) or null when no trade can be loaded
  function decode(s) {
    try {
      const all = String(s).split("~");
      const ver = /^\d+$/.test(all[0]) ? +all.shift() : 1;
      if (ver !== 1 && ver !== 2) return null;
      const [tm, ...rest] = all;
      const teams = [...new Set(tm.split(".").filter(isTeam))].slice(0, 3);
      if (teams.length < 2) return null;
      const moves = [], seenP = new Set(), seenK = new Set(), seenR = new Set(), modes = {};
      let bad = 0, date = null;
      for (const x of rest) {
        if (!x) continue;
        const f = x.slice(1).split(".");
        if (x[0] === "M") {
          // one mode letter per team, in the order of the teams part (which may have dropped an unknown team: then skip)
          const L = f[0] || "", raw = tm.split(".");
          if (raw.length === teams.length) teams.forEach((t, i) => { const k = MCH.indexOf(L[i]); if (k >= 0 && V2) modes[t] = MODES[k]; });
          if (/^\d{8}$/.test(f[1] || "")) date = `${f[1].slice(0, 4)}-${f[1].slice(4, 6)}-${f[1].slice(6)}`;
          continue;
        }
        if (x[0] === "R") {
          const id = "r" + f[0], r = own(RIGHTS, id) ? RIGHTS[id] : null;
          if (!r || seenR.has(id) || r.t !== f[1] || !teams.includes(f[1]) || !teams.includes(f[2]) || f[1] === f[2]) { bad++; continue; }
          seenR.add(id); moves.push({ k: "r", id, from: f[1], to: f[2] });
          continue;
        }
        if (x[0] === "P") {
          const p = own(byId, f[0]) ? byId[f[0]] : null;
          if (!p || seenP.has(p.i) || !teams.includes(p.t) || !teams.includes(f[1]) || f[1] === p.t) { bad++; continue; }
          seenP.add(p.i);
          // the Retain menu goes in steps of 5%: snap to it so the math always matches what the menu shows
          moves.push({ k: "p", id: p.i, from: p.t, to: f[1], r: Math.min(C.ret_pct, Math.max(0, Math.round((+f[2] || 0) / 5) * 5)) });
        } else if (x[0] === "K") {
          const [y, rd, o, from, to] = [+f[0], +f[1], f[2], f[3], f[4]], key = pickKey(y, rd, o);
          if (!teams.includes(from) || !teams.includes(to) || from === to || seenK.has(key)
            || !TEAMS[from].picks.some((k) => k[0] === y && k[1] === rd && k[2] === o)) { bad++; continue; }
          seenK.add(key);
          moves.push({ k: "k", y, rd, o, from, to });
        } else bad++;
      }
      return { S: { teams, moves, modes }, bad, date };
    } catch { return null; }
  }
  const shareURL = () => location.origin + MAIN + "?t=" + encode();
  // Keeps the trade being built in history.state, so a refresh or Back doesn't lose it, without rewriting the address on
  // every edit: GA4 counts each URL change as a new page_view. The first render leaves the URL alone, so UTM tags, ?team=
  // and #anchors reach the first page_view. Once a trade loaded from ?t= is edited, that stale ?t= is dropped (other
  // parameters and the hash stay); "Copy link" always gives the current trade.
  let synced = false;
  function sync() {
    if (!synced) { synced = true; return; }
    const st = { ts: S.teams.filter(Boolean).length >= 2 ? encode() : "", tt: S.teams.slice() };
    const u = new URLSearchParams(location.search);
    let url = location.href;
    if (u.has("t")) {
      const d = decode(u.get("t"));
      if (!d || encodeS(d.S) !== st.ts) { u.delete("t"); const qs = u.toString(); url = location.pathname + (qs ? "?" + qs : "") + location.hash; }
    }
    try { history.replaceState({ ...(history.state || {}), [HS]: st }, "", url); } catch {}
  }
  // an in-page jump (the "How the rules work" / "How the grade works" links, or Back/Forward between #anchors) moves to a
  // history entry without that state: copy the trade on screen into it, so a refresh there still keeps the trade
  window.addEventListener("hashchange", () => {
    const st = { ts: S.teams.filter(Boolean).length >= 2 ? encode() : "", tt: S.teams.slice() };
    try { history.replaceState({ ...(history.state || {}), [HS]: st }, ""); } catch {}
  });
  function encodeS(x) { const keep = S; S = x; try { return encode(); } finally { S = keep; } }

  // ---------- evaluation
  function base(t) {
    const x = TEAMS[t];
    return { pay: x.pay, contracts: x.contracts, active: x.active, sk: x.sk, gk: x.gk, retN: x.retN, retAmt: x.retAmt };
  }
  function evaluate() {
    const teams = S.teams.filter(Boolean), R = {};
    teams.forEach((t) => (R[t] = { b: base(t), a: base(t), ins: [], outs: [], checks: [], vin: 0, vout: 0, sin: 0, sout: 0, nIn: 0, nOut: 0, ungraded: [], ltd: 0, ltOut: [], frozen: [], vr: 0 }));
    // a piece's value counts for both sides; its uncertainty (80% range -> sd) adds to both sides' trade band
    const book = (F, T, v, sd) => { T.vin += v; F.vout += v; T.nIn++; F.nOut++; T.vr += sd * sd; F.vr += sd * sd; };
    for (const m of S.moves) {
      const F = R[m.from], T = R[m.to]; if (!F || !T) continue;
      if (m.k === "k") {
        const lbl = pickName(m.y, m.rd, m.o, m.from);
        const cond = (TEAMS[m.from].picks.find((k) => k[0] === m.y && k[1] === m.rd && k[2] === m.o) || [])[3];
        F.outs.push({ lbl, pick: 1 }); T.ins.push({ lbl, pick: 1 });
        const pv = pickV(m.y, m.rd, m.o);
        if (pv) book(F, T, pv.v, sdOf(pv.lo, pv.hi));
        else { F.ungraded.push(`the ${lbl} they trade away`); T.ungraded.push(`the ${lbl} they get`); }
        if (cond) T.checks.push({ s: "info", t: `The ${esc(lbl)} has conditions: ${esc(cond)}${pv ? " (valued as an unconditional pick)" : ""}` });
        continue;
      }
      if (m.k === "r") {
        // unsigned draft rights: no contract and no cap hit until he signs, so no rule check; valued like a prospect
        const x = RIGHTS[m.id], lbl = `${x.n} (unsigned draft pick)`;
        F.outs.push({ lbl, pick: 1 }); T.ins.push({ lbl, pick: 1 });
        book(F, T, x.v, x.v * 0.9);
        continue;
      }
      const p = byId[m.id], r = m.r / 100, kept = r * p.sh;
      F.a.pay += -p.cc + kept; T.a.pay += charge(p.st, p.tw, p.sh * (1 - r));
      if (!p.ex) { F.a.contracts--; T.a.contracts++; }
      if (p.st === "NHL") { F.a.active--; T.a.active++; if (p.g === "G") { F.a.gk--; T.a.gk++; } else { F.a.sk--; T.a.sk++; } }
      // LTIR relief (CBA 50.10(d)) only exists while the injured player is on the club: it leaves with him, and comes in with
      // an injured player the other team gets (bounded by the part of his cap hit they carry)
      if (p.st === "LTIR" || p.st === "SEIR") { F.ltd -= p.sh; F.ltOut.push(p.n); T.ltd += p.sh * (1 - r); }
      if (FREEZE && FROZEN.includes(p.st)) F.frozen.push(p.n);
      F.outs.push({ p, r }); T.ins.push({ p, r, from: m.from });
      const v = value(p, r), vs = value(p, r, true);
      if (v == null) { F.ungraded.push(`${p.n} (${V2 ? "no value in this build" : p.g === "G" ? "goalie" : "not graded"})`); T.ungraded.push(`${p.n} (${V2 ? "no value in this build" : p.g === "G" ? "goalie" : "not graded"})`); }
      else { const rg = vrange(p, r); book(F, T, v, rg ? sdOf(rg[0], rg[1]) : 0); T.sin += vs; F.sout += vs; }
      // retained salary rules (the team trading him keeps paying part)
      if (r > 0) {
        F.a.retN++; F.a.retAmt += kept;
        const rb = p.rb || [];
        if (r > C.ret_pct / 100) F.checks.push({ s: "fail", t: `${The(m.from)} can't retain more than 50% of ${poss(p.n)} contract.`, d: "CBA 50.5(e)(iii)(A)" });
        if (rb.length >= 2) F.checks.push({ s: "fail", t: `${poss(p.n)} contract has already been retained on twice, which is the limit.`, d: "CBA 50.5(e)(iii)(C)(5)" });
        else if (rb.length === 1) {
          if (p.rd) {
            const n = rsDays(p.rd);
            if (n <= 75) F.checks.push({ s: "fail", t: `${The(rb[0][0])} already retained part of ${poss(p.n)} deal on ${fmtD(p.rd)}. A second retention has to wait more than 75 regular-season days; it's been about ${n}.`, d: "2025 MOU (75-day rule, approximate count)" });
            else F.checks.push({ s: "pass", t: `${esc(p.n)} would be retained on for the second time, the most allowed (first by ${the(rb[0][0])}, ${fmtD(p.rd)}, about ${n} regular-season days ago).`, d: "CBA 50.5(e)(iii)(C)(5), 2025 MOU" });
          } else F.checks.push({ s: "warn", t: `${The(rb[0][0])} already retain part of ${poss(p.n)} deal, so this would be the second (and last allowed) retention. It only works if the first one was more than 75 regular-season days ago; the data doesn't have that date.`, d: "2025 MOU" });
        }
        F.checks.push({ s: "info", t: `${The(m.from)} keep paying ${m.r}% of ${esc(p.n)}: ${M(kept)} a season through ${p.thr}.` });
      }
      // a team can't reacquire, within a year, a contract it retained salary on
      const mine = (p.rb || []).find((x) => x[0] === m.to);
      if (mine) {
        if (p.rd && calDays(p.rd) < 365) T.checks.push({ s: "fail", t: `${The(m.to)} retained salary on ${esc(p.n)} on ${fmtD(p.rd)} and can't reacquire him until a year after that trade.`, d: "CBA 50.5(e)(iii)(C)(3)" });
        else if (!p.rd) T.checks.push({ s: "warn", t: `${The(m.to)} already retain part of ${poss(p.n)} deal. They can't reacquire him within a year of that trade; check its date.`, d: "CBA 50.5(e)(iii)(C)(3)" });
      }
      // CBA 50.5(e)(iii)(C)(4): no retention when the player goes back to a club that had him within the past calendar year
      if (r > 0) {
        if (p.mv === m.to) {
          // he left that club after the contract snapshot, so he was theirs on or after that date
          if (calDays(D.src.as_of) < 365) T.checks.push({ s: "fail", t: `${The(m.to)} can't take ${esc(p.n)} back with salary retained: he was on their roster within the past year (until after ${fmtD(D.src.as_of)}). Sending him back is only allowed with no retention.`, d: "CBA 50.5(e)(iii)(C)(4)" });
          else T.checks.push({ s: "warn", t: `${esc(p.n)} was on ${poss(TEAMS[m.to].nick)} roster after ${fmtD(D.src.as_of)}. If that was within the past year, they can't take him back with salary retained.`, d: "CBA 50.5(e)(iii)(C)(4)" });
        } else if (p.af && p.af[0] === m.to) {
          if (!p.af[1]) T.checks.push({ s: "warn", t: `${The(m.to)} traded ${esc(p.n)} away. If that was within the past year, they can't take him back with salary retained; the data doesn't have the date.`, d: "CBA 50.5(e)(iii)(C)(4)" });
          else if (calDays(p.af[1]) < 365) T.checks.push({ s: "fail", t: `${The(m.to)} traded ${esc(p.n)} away on ${fmtD(p.af[1])}, less than a year ago, so they can't take him back with salary retained. Sending him back is only allowed with no retention.`, d: "CBA 50.5(e)(iii)(C)(4)" });
        }
      }
      if (p.cl) {
        // a full NMC or NTC needs his consent for any trade; a modified clause (M-NTC, M-NMC) only for the teams on his list
        const full = p.cl.split(",").some((x) => ["NMC", "NTC"].includes(x.trim()));
        const ns = [...new Set([...(p.cn || "").matchAll(/(\d+)[\s-]*team/gi)].map((x) => x[1]))];
        F.checks.push({ s: "info", t: `${esc(p.n)} has a ${clauseTxt(p.cl)}${p.cn && p.cn !== p.cl ? ` (${esc(p.cn.replace(/\.$/, ""))})` : ""}, ${full
          ? "so he'd have to agree to the trade."
          : `so he can block trades to the teams on his ${ns.length === 1 ? ns[0] + "-team " : ""}list. The list isn't public, so he may have to agree.`}` });
      }
      if (p.mv) T.checks.push({ s: "info", t: `${esc(p.n)} joined ${the(p.t)} after the contract snapshot. Salary retained in that trade (if any) isn't in the data.` });
    }
    // team context (hockey-value-v2): ΔU for each team ("For the [team]") and the typical-GM meter, once the model is in
    if (E && S.moves.length) {
      const tr = { assets: [] }, skip = [];
      for (const m of S.moves) {
        if (m.k === "p") { const q = E.PL[m.id]; if (q) tr.assets.push({ kind: q.kind, id: m.id, from: m.from, to: m.to, retain: m.r / 100 }); else skip.push(m); }
        else if (m.k === "k") { const key = `${m.y}-${m.rd}-${m.o}`; if (pickV(m.y, m.rd, m.o)) tr.assets.push({ kind: "pick", id: key, from: m.from, to: m.to, retain: 0 }); }
        else if (m.k === "r") tr.assets.push({ kind: "rights", id: m.id, from: m.from, to: m.to, retain: 0 });
      }
      const wants = new Set(S.moves.filter((m) => m.k === "p" && m.wo).map((m) => m.id));
      for (const t of teams) {
        if (!tr.assets.some((x) => x.from === t || x.to === t)) continue;
        try { R[t].u = E.utility(t, tr); R[t].acc = E.accept(t, tr, wants); R[t].tr = tr; }
        catch (e) { console.warn("trade model", e); }
      }
    }
    for (const t of teams) {
      const X = R[t], a = X.a, b = X.b, N = The(t), U = C.upper, moved = X.ins.length + X.outs.length > 0;
      // who could retain salary to help: the one other team, or (three teams) whichever one sends them a player
      const rest = teams.filter((x) => x !== t), oth = rest.length === 1 ? the(rest[0]) : "a team sending them a player";
      const cap = [], lt0 = TEAMS[t].ltir || 0, lt = Math.max(0, lt0 + X.ltd), inc = TEAMS[t].inc, over = a.pay - U;
      const gone = X.ltOut.length ? `${esc(X.ltOut.join(" and "))}, who ${X.ltOut.length === 1 ? "is" : "are"} on LTIR` : "";
      // upper limit: CBA 50.5(c)(ii)(A); a club can only be over through the LTIR exception (50.10), bounded by the LTIR total
      // of the injured players it still has after the trade (lt)
      if (a.pay <= U) cap.push({ s: "pass", t: `Under the cap with <b>${M(U - a.pay)}</b> of space after the trade (${M(U - b.pay)} before).` });
      else if (b.pay > U && a.pay <= b.pay + 1) {
        if (inc && gone) cap.push({ s: "warn", t: `Over the cap before and after: ${M(b.pay - U)} over before the trade in this data, ${lt0 > 0 ? `more than their ${M(lt0)} on LTIR` : "with nothing on LTIR"}, so the data is missing something (likely an unrecorded LTIR placement or retained salary). This trade sends away ${gone}, leaving ${M(lt)} on LTIR against ${M(over)} over, and a team can only be over the cap through LTIR relief for injured players it still has, so it can't be checked.`, d: "CBA 50.5(c)(ii)(A), 50.10(d)", u: 1 });
        else if (inc) cap.push({ s: "pass", t: `Over the cap before and after (${M(b.pay - U)} over before the trade in this data, ${lt0 > 0 ? `more than their ${M(lt0)} on LTIR` : "with nothing on LTIR"}, so the data is missing something, likely an unrecorded LTIR placement or retained salary). This trade doesn't add cap hit or move anyone on LTIR, so it's allowed.`, d: "CBA 50.5(c)(ii)(A), 50.10" });
        else if (over <= lt && !gone) cap.push({ s: "pass", t: `Over the cap before and after (${M(over)} over, within their ${M(lt)} on LTIR). Teams can only be over with long-term injury (LTIR) relief, and this trade doesn't add cap hit or move anyone on LTIR, so it's allowed.`, d: "CBA 50.5(c)(ii)(A), 50.10" });
        else if (over <= lt) cap.push({ s: "warn", t: `${N} would still be ${M(over)} over the ${M(U, 1)} cap after sending away ${gone}. Their LTIR relief only counts injured players they still have (${M(lt)} after the trade), so this only works if that leaves enough LTIR room, which this tool doesn't calculate.`, d: "CBA 50.5(c)(ii)(A), 50.10(d)" });
        else cap.push({ s: "fail", t: `${N} would still be <b>${M(over)} over</b> the ${M(U, 1)} cap, ${lt > 0 ? `with only ${M(lt)} left on LTIR` : "with nothing left on LTIR"}${gone ? ` after sending away ${gone}` : ""}. A team can only be over the cap through LTIR relief for injured players it still has, so even though the trade doesn't add cap hit it isn't allowed. They'd need to send out more salary, or ${oth} would need to retain some.`, d: "CBA 50.5(c)(ii)(A), 50.10(d)" });
      }
      else if (inc) {
        // the data has them over the cap by more than their LTIR, so it's missing something and their real LTIR room is
        // unknown. A small addition can't be checked; anything over INC_ALLOW is treated as not fitting.
        const add = a.pay - b.pay, was = `already ${M(b.pay - U)} over the ${M(U, 1)} cap in this data${lt0 > 0 ? `, more than their ${M(lt0)} on LTIR` : " with nothing on LTIR"}`;
        if (add <= INC_ALLOW) cap.push({ s: "warn", u: 1, t: `${N} would add ${M(add)} while ${was}. The data is missing something (likely an unrecorded LTIR placement or retained salary), so this can't be checked: it only works if they have that much LTIR room left.`, d: "CBA 50.5(c)(ii)(A), 50.10" });
        else cap.push({ s: "fail", t: `${N} would add <b>${M(add)}</b> while ${was}. The data is missing something (likely an unrecorded LTIR placement or retained salary), but a team over the cap can only add cap hit with LTIR room it has left, and this simulator doesn't assume more than ${M(INC_ALLOW, 1)} of room it can't see. They'd need to send out more salary, or ${oth} would need to retain some.`, d: "CBA 50.5(c)(ii)(A), 50.10" });
      }
      else if (lt > 0 && over <= lt) cap.push({ s: "warn", t: `${N} would be ${M(over)} over the ${M(U, 1)} cap. With ${M(lt)} on LTIR${gone ? ` after sending away ${gone}` : ""} that only works if they have enough LTIR room, which this tool doesn't calculate.`, d: "CBA 50.5(c)(ii)(A), 50.10" });
      else cap.push({ s: "fail", t: `${N} would be <b>${M(over)} over</b> the ${M(U, 1)} cap${lt > 0 ? `, more than the ${M(lt)} they'd have on LTIR` : gone ? ", with nothing left on LTIR" : ""}${gone ? ` after sending away ${gone}` : ""}. They'd need to send out more salary, or ${oth} would need to retain some.`, d: "CBA 50.5(c)(ii)(A)" + (lt > 0 || gone ? ", 50.10" : "") });
      // players on the roster with no cap hit in the data (gaps: space is an upper bound), and cap hits that aren't public
      // and are estimated (est: space is approximate). Long name lists fold into a <details>
      const gp = TEAMS[t].gaps || [], es = TEAMS[t].est || [], near = a.pay <= U && U - a.pay < 2e6 ? "warn" : "info";
      const names = (L) => (L.length > 3 ? ` <details class="ts-names"><summary>Show the ${L.length} players</summary>${esc(L.join(", "))}</details>` : "");
      if (gp.length) cap.push({ s: near, t: `${poss(N)} payroll here leaves out the cap hit of ${gp.length > 3 ? `${gp.length} players` : esc(gp.join(", "))} on their NHL roster who ${gp.length === 1 ? "isn't" : "aren't"} in the contract data, so their real cap space is lower than shown.${names(gp)}`, d: "On the NHL.com roster but not in the contract data" });
      if (es.length) cap.push({ s: near, t: `${es.length === 1 ? `${esc(es[0])}'s cap hit isn't` : `${es.length} of ${poss(the(t))} cap hits aren't`} publicly reported and ${es.length === 1 ? "is" : "are"} estimated from similar contracts, so their cap space is approximate.${names(es)}`, d: "Estimated cap hits are marked est." });
      // lower limit: in season a club can't drop below the floor (CBA 50.5(c)(i))
      if (a.pay < C.lower && a.pay < b.pay) cap.push({ s: "fail", t: `${N} would drop to ${M(a.pay)}, <b>${M(C.lower - a.pay)} under</b> the ${M(C.lower, 1)} salary floor. During the season a team can't go below the floor, so they'd need to take back salary.`, d: "CBA 50.5(c)(i)" });
      // to pass they need to get back to 50, or (already over before the trade) to no more than they had
      const nx = a.contracts - Math.max(C.contracts, b.contracts);
      if (nx > 0) cap.push({ s: "fail", t: `${N} would have ${a.contracts} contracts. The limit is 50, minor leaguers included, so they'd need to send back ${nx === 1 ? "another contract" : `${nx} more contracts`}.`, d: "CBA Article 1, Reserve List" });
      else cap.push({ s: "pass", t: `${a.contracts} of 50 contracts.` });
      // the data's count is outside the CBA 16.4 limits before the trade, so it's off: say so, never pass or fail it
      if (TEAMS[t].rq) cap.push({ s: "info", t: `Roster count not checked: ${b.active} players are on NHL.com's roster and not on injured reserve before the trade (${b.sk} skaters, ${b.gk} goalie${b.gk === 1 ? "" : "s"}). That's outside the limits of 23 players and at least 18 skaters and 2 goalies, so it isn't the official active roster.${a.active > b.active ? ` This trade adds ${a.active - b.active}, which may need a roster move.` : ""}`, d: "CBA 16.4 · roster counts use NHL.com rosters and today's injury list" });
      else if (a.active > C.roster && a.active > b.active) cap.push({ s: "warn", t: `Roster move needed: ${a.active} on the active roster (max 23). They'd send a player to the minors or waive one.`, d: "CBA 16.4(a) · roster counts use NHL.com rosters and today's injury list" });
      else if (moved && (a.sk < C.min_sk && a.sk < b.sk || a.gk < C.min_g && a.gk < b.gk)) cap.push({ s: "warn", t: `Call-up likely needed: about ${a.sk} skaters and ${a.gk} goalie${a.gk === 1 ? "" : "s"} on the active roster (minimum 18 and 2).`, d: "CBA 16.4(b) · roster counts use NHL.com rosters and today's injury list" });
      else cap.push({ s: "pass", t: `About ${a.active} players on the active roster (max 23).` });
      if (a.retN > C.ret_n && a.retN > b.retN) X.checks.unshift({ s: "fail", t: `${N} would have ${a.retN} retained contracts. The maximum is 3 (they already have ${b.retN}).`, d: "CBA 50.5(e)(iii)(C)(1)" });
      if (a.retAmt > C.ret_amt && a.retAmt > b.retAmt) X.checks.unshift({ s: "fail", t: `${N} would be retaining ${M(a.retAmt)} in total, over the limit of 15% of the cap (${M(C.ret_amt)}).`, d: "CBA 50.5(e)(iii)(C)(2)" });
      // when trades are allowed: listed first, since no other check matters until the window opens
      const when = [];
      if (X.frozen.length) when.push({ s: "fail", t: `Not allowed right now: the holiday roster freeze runs until 12:01 a.m. December 28, and ${esc(X.frozen.join(", "))} ${X.frozen.length === 1 ? "is" : "are"} on their NHL roster or injured reserve, so ${X.frozen.length === 1 ? "he" : "they"} can't be traded until then.`, d: "CBA 16.5(d)" });
      if (AFTER_DL === "season" && moved) when.push({ s: "fail", t: `Not allowed right now: the trade deadline passed on ${fmtD(D.season.deadline)}, and teams can't make trades again until their season is over.`, d: "NHL trade deadline" });
      else if (AFTER_DL === "playoffs" && moved) when.push({ s: "warn", t: `The trade deadline passed on ${fmtD(D.season.deadline)}. A team still in the playoffs can't make trades until its season is over.`, d: "NHL trade deadline" });
      X.checks = [...when, ...cap, ...X.checks];
      X.net = X.vin - X.vout; X.snet = X.sin - X.sout;
      X.graded = X.nIn + X.nOut > 0;
      // graded on the net as shown ($0.1M steps), so a net that reads +$10.0M is an A, not a B
      X.grade = X.graded ? gradeOf(Math.round(X.net / 1e5) * 1e5) : null;
      // 80% band of the trade: per-piece variances added (independence assumption, see the FAQ)
      X.sd = Math.sqrt(X.vr);
      if (X.u) { X.cnet = X.u.dU; X.cgrade = gradeOf(Math.round(X.cnet / 1e5) * 1e5); }
      const head = X.u ? X.cnet : X.net;
      X.lo = head - Z80 * X.sd; X.hi = head + Z80 * X.sd;
      X.lowc = X.graded && Math.abs("ABCDF".indexOf(gradeOf(X.lo)) - "ABCDF".indexOf(gradeOf(X.hi))) >= 2;
      X.fail = X.checks.some((c) => c.s === "fail"); X.warn = X.checks.some((c) => c.s === "warn"); X.unchk = X.checks.some((c) => c.u);
    }
    return R;
  }

  // ---------- render
  // Layout: up to three team columns side by side (stacked on phones). Each column is a light cap sheet: team header with
  // logo, a live cap summary, the "trade away" section at the top, then the whole roster (F / D / G, minors folded) and the
  // team's draft picks. Clicking a player or pick moves him into "trade away"; clicking him there sends him back.
  // NHL logos: _light on the white sheets, _dark on the site's dark panels
  const LOGO_URL = "https://assets.nhle.com/logos/nhl/svg/";
  const logo = (t, v = "light", h = 32, cls = "ts-logo") => `<img class="${cls}" src="${LOGO_URL}${t}_${v}.svg" alt="${esc(TEAMS[t].n)}" width="${Math.round(h * 1.5)}" height="${h}" loading="lazy" decoding="async">`;
  const ACTIVE = ["NHL", "IR", "LTIR", "SEIR", "SOIR"];
  // an estimated cap hit (p.est): 1, or the estimate's basis ("est.: 2026 1st-rd #1 3-yr ELC, CBA max $1,075.0K")
  const estTip = (p) => (typeof p.est === "string" && p.est ? p.est : "Not publicly reported: estimated from similar contracts");
  const SY = +String(C.label).slice(0, 4);   // first year of the cap season (2026 for 2026-27)
  const yrsLeft = (p) => { const y = parseInt(p.thr, 10); return y ? Math.max(1, y - SY + 1) : null; };
  // per-viewer view state, not part of the trade or the link: sort order and which folded groups are open
  const ui = { sort: {}, open: {}, det: {}, more: {} };
  const SORTS = {
    cap: (a, b) => b.sh - a.sh || a.n.localeCompare(b.n),
    "cap-asc": (a, b) => a.sh - b.sh || a.n.localeCompare(b.n),
    name: (a, b) => a.n.localeCompare(b.n),
    age: (a, b) => (a.a || 99) - (b.a || 99) || b.sh - a.sh,
    pts: (a, b) => ptsOf(b) - ptsOf(a) || b.sh - a.sh,
    val: (a, b) => (value(b, 0) ?? -1e12) - (value(a, 0) ?? -1e12) || b.sh - a.sh,
  };
  // the value cell of a roster row: $M with a confidence dot, or the range when it crosses zero
  function valCell(p) {
    const v = value(p, 0);
    if (v == null) return `<span class="ts-c-val dim" title="${esc(p.nv || "No value in this build")}">–</span>`;
    const rg = vrange(p, 0), q = p.q ?? 2;
    // v2.2: the value is what GMs pay for him (box score, role and pedigree, plus a little of the on-ice data); tm is the
    // on-ice model's own total, shipped only where it falls outside the 80% range
    const tip = `Value over the rest of his contract: ${SV(v)}${rg ? ` (80% range ${SR(rg[0], rg[1])})` : ""}. Confidence: ${QL[q]}${p.tm != null ? `. On his on-ice numbers alone the model would say ${SV(p.tm)}` : p.mkt != null ? `: the on-ice model and the contract market disagree about him, so this leans on the market view (${SV(p.mkt)})` : ""}`;
    if (crosses(rg)) return `<span class="ts-c-val rng" title="${esc(tip)}">${dot(0)}<span>${(rg[0] / 1e6).toFixed(0).replace("-", "−")}…${rg[1] >= 0 ? "+" : ""}${(rg[1] / 1e6).toFixed(0)}</span></span>`;
    return `<span class="ts-c-val ${v > 0.05e6 ? "up" : v < -0.05e6 ? "down" : ""}" title="${esc(tip)}">${dot(q)}<span>${(v >= 0 ? "+" : "−") + (Math.abs(v) / 1e6).toFixed(1)}</span></span>`;
  }

  function teamSelect(i, cls = "") {
    const cur = S.teams[i], others = S.teams.filter((t, j) => t && j !== i);
    return `<select class="ts-sel ${cls}" data-team-i="${i}" aria-label="${cur ? `Team ${i + 1}: change team` : `Team ${i + 1}`}">
      <option value="">${i === 0 ? "Pick a team" : i === 1 ? "Trade with…" : "Third team…"}</option>
      ${CODES.filter((t) => !others.includes(t)).map((t) => `<option value="${t}" ${t === cur ? "selected" : ""}>${esc(TEAMS[t].n)}</option>`).join("")}
    </select>`;
  }
  // a team's picks not already in the trade
  function freePicks(t) {
    const pk = S.moves.filter((m) => m.k === "k" && m.from === t).map((m) => pickKey(m.y, m.rd, m.o));
    return TEAMS[t].picks.filter((k) => !pk.includes(pickKey(k[0], k[1], k[2])));
  }
  // empty pick list: every pick is in the trade, the source has no pick data for the team (pn), or it really has none
  const noPicks = (t) => (TEAMS[t].picks.length ? "Every pick is in the trade" : TEAMS[t].pn ? "Draft picks not loaded for this team yet" : "No picks in the next three drafts");
  function destSelect(m, i) {
    const opts = S.teams.filter((t) => t && t !== m.from);
    if (opts.length < 2) return opts.length ? `<span class="ts-to">to ${logo(opts[0], "light", 16, "ts-logo xs")}${esc(TEAMS[opts[0]].nick)}</span>` : "";
    return `<label class="ts-to">To <select class="ts-sel sm" data-to="${i}">${opts.map((t) => `<option value="${t}" ${t === m.to ? "selected" : ""}>${esc(TEAMS[t].nick)}</option>`).join("")}</select></label>`;
  }
  // the value chip of a piece in "trade away": $ with a confidence dot, or the 80% range when it crosses zero
  function chip(v, rg, q, what) {
    if (v == null) return `<span class="ts-chip">Not valued</span>`;
    const tip = `${what}: worth minus what the team that gets him would pay, over the rest of the contract${rg ? `. 80% range ${SR(rg[0], rg[1])}` : ""}. Confidence: ${QL[q]}`;
    if (crosses(rg)) return `<span class="ts-chip rng" title="${esc(tip)}">${dot(0)}${SR(rg[0], rg[1])} value</span>`;
    return `<span class="ts-chip ${v > 0.05e6 ? "up" : v < -0.05e6 ? "down" : ""}" title="${esc(tip)}">${dot(q)}${SV(v)} value</span>`;
  }
  // player detail (detail.json, fetched on the first open): worth, what GMs would pay, comps, season table, components
  const GC = { EVO: "even-strength offence", EVD: "even-strength defence", PPO: "the power play", SHD: "penalty killing", FIN: "finishing (goals above expected)",
    PEN: "drawing more penalties than he takes", FO: "faceoffs", GSAx: "goals saved above expected" };
  function detailPanel(p, m, i) {
    if (!ui.det[p.i]) return "";
    if (!DET) return `<div class="ts-det" role="region" aria-label="${esc(p.n)}: value details"><p class="ts-nv">${DET === false ? "Couldn't load the details." : "Loading…"}</p></div>`;
    const d = DET[p.i];
    const q = p.q ?? 0, rg = vrange(p, m.r / 100), lines = [];
    if (!d) return `<div class="ts-det"><p class="ts-nv">No details for this player in this build.</p></div>`;
    const u = 1e4;
    if (p.w && p.m !== "prospect") lines.push(`<li><span>Worth this season</span><b>${M1(p.w[0])}</b><small>a full season at his projected level</small></li>`);
    if (d.fa) lines.push(`<li><span>Fair cap hit</span><b>${M1(d.fa * u)}</b><small>what his play is worth a season over his contract</small></li>`);
    if (d.mk) lines.push(`<li><span>GMs would pay about</span><b>${M1(d.mk * u)}</b><small>${d.mkr && d.mkr.length === 2 ? `range ${M1(d.mkr[0] * u)} to ${M1(d.mkr[1] * u)}, ` : ""}on a new deal today</small></li>`);
    const cmp = (d.cmp || []).map((c) => `${esc(c[0])} ${M1(c[1] * u)} (${c[2]})`).join(" · ");
    // value components with their sign (per game above replacement): the biggest pluses, and a real minus if there is one
    const plus = (d.gcs || []).filter((c) => c[1] > 0.004 && GC[c[0]]).slice(0, 2).map((c) => GC[c[0]]);
    const minus = (d.gcs || []).filter((c) => c[1] < -0.004 && GC[c[0]]).slice(0, 1).map((c) => GC[c[0]]);
    const gc = d.gcs ? [] : (d.gc || []).map((g) => GC[Array.isArray(g) ? g[0] : g]).filter(Boolean);
    const al = V2 && V2.alpha != null ? Math.round((1 - V2.alpha) * 100) : null;
    const mv = p.tm != null
      ? `Model view: on his on-ice impact alone (shot and goal differential with him on the ice, special teams, finishing) he'd be worth ${SV(p.tm)} over the deal. ${p.tm < (value(p, 0) ?? 0) ? "GMs pay more for his production, role and draft pedigree than that impact shows" : "GMs pay less for his box score than that impact suggests"}, and real trades and signings give the on-ice data only about ${al ?? 5}% of the weight, so the value shown follows what GMs pay.`
      : "";
    const mt = mv || (d.mt ? (d.mt > 1.3 ? "His box score undersells him: the on-ice model rates his play above what GMs pay for similar players." : d.mt < 1 / 1.3 ? "His box score oversells him: GMs pay more for players like him than the on-ice model thinks the play is worth." : "") : "");
    const tbl = (d.tbl || []).length ? `<table class="ts-dtbl"><thead><tr><th>Season</th><th>Worth</th><th>Cap</th><th>Surplus</th></tr></thead><tbody>${d.tbl.map((r) => `<tr><td>${r[0]}-${String(r[0] + 1).slice(2)}${r[0] === SY ? "*" : ""}</td><td>${M1(r[1] * u)}</td><td>${M1(r[2] * u)}</td><td class="${r[3] > 0 ? "ts-pos" : r[3] < 0 ? "ts-neg" : ""}">${M1(r[3] * u)}</td></tr>`).join("")}</tbody></table><p class="ts-nv">* rest of this season only. Later seasons in today's cap dollars, discounted 5% a year.</p>` : "";
    return `<div class="ts-det" role="region" aria-label="${esc(p.n)}: value details">
      <p class="ts-nv"><b>${QL[q]}</b>${p.mkt != null && p.tm == null ? `: the on-ice model and the contract market disagree a lot about him, so the value shown leans on what GMs pay for players like him (about ${SV(p.mkt)} on that view). The range covers both views` : d.cause ? `: ${esc(d.cause)}` : ""}${rg ? `. 80% range: ${SR(rg[0], rg[1])}` : ""}.</p>
      ${lines.length ? `<ul class="ts-dlist">${lines.join("")}</ul>` : ""}
      ${cmp ? `<p class="ts-nv">Similar signings: ${cmp}</p>` : ""}
      ${plus.length || minus.length ? `<p class="ts-nv">${plus.length ? `His value comes mostly from ${plus.join(" and ")}.` : ""}${minus.length ? ` His biggest minus: ${minus[0]}.` : ""}</p>` : gc.length ? `<p class="ts-nv">Value mostly comes from ${gc.join(" and ")}.</p>` : ""}
      ${mt ? `<p class="ts-nv">${mt}</p>` : ""}${tbl}
      ${p.m !== "prospect" ? `<label class="ts-wo"><input type="checkbox" data-wo="${i}"${m.wo ? " checked" : ""}> He wants out (what-if: his team asks for less)</label>` : ""}</div>`;
  }
  // one player, pick or draft right in a team's "trade away" section
  function awayItem(m, i) {
    if (m.k === "k" || m.k === "r") {
      const r = m.k === "r" ? RIGHTS[m.id] : null;
      const cond = r ? "" : (TEAMS[m.from].picks.find((k) => k[0] === m.y && k[1] === m.rd && k[2] === m.o) || [])[3];
      const lbl = r ? `${r.n} (draft rights)` : `${m.y} ${RD[m.rd]}-round pick`;
      const pv = r ? { v: r.v, lo: 0, hi: r.v * 2.5 } : pickV(m.y, m.rd, m.o);
      const meta = r ? `${esc(r.pos)} · drafted ${r.dy}${r.rd ? `, round ${r.rd}` : ""}${r.lg ? ` · ${esc(r.lg)}` : ""} · unsigned`
        : `${m.o === m.from ? `${poss(TEAMS[m.from].nick)} own pick` : isTeam(m.o) ? `Originally the ${poss(TEAMS[m.o].n)} pick` : `Acquired pick (originally ${esc(m.o)})`}${pv && pv.sl ? ` · projected about #${Math.round(pv.sl)}` : ""}${cond ? ` · <span title="${esc(cond)}">conditions apply</span>` : ""}`;
      const ch = pv ? `<span class="ts-chip up" title="${esc(r ? "Value of his rights: what he's expected to be worth once signed, weighted by his chance to make it" : `Value of the pick: what the players picked around #${Math.round(pv.sl)} have been worth on their first contracts, in today's dollars. 80% range ${M1(pv.lo)} to ${M1(pv.hi)}`)}">${dot(r ? 0 : 1)}${SV(pv.v)} value</span>` : `<span class="ts-chip">Not valued</span>`;
      return `<li class="ts-away-item"><button type="button" class="ts-back" data-rm="${i}" aria-label="Take the ${esc(lbl)} out of the trade" title="Click to take it back">
        <span class="ts-back-main"><span class="ts-nm">${esc(lbl)}</span>
        <span class="ts-ameta">${meta}</span></span>
        <span class="ts-undo" aria-hidden="true">×</span></button>
        <div class="ts-actl">${ch}${destSelect(m, i)}</div></li>`;
    }
    const p = byId[m.id], v = value(p, m.r / 100), rg = vrange(p, m.r / 100);
    const opts = Array.from({ length: C.ret_pct / 5 + 1 }, (_, j) => j * 5);
    return `<li class="ts-away-item${m.r ? " is-ret" : ""}"><button type="button" class="ts-back" data-rm="${i}" aria-label="Take ${esc(p.n)} out of the trade" title="Click to send him back">
      <span class="ts-back-main"><span class="ts-nm">${esc(p.n)}</span>
      <span class="ts-ameta">${esc(p.p || p.g)}${p.a ? ` · ${p.a}` : ""} · <span class="mono"${p.est ? ` title="${esc(estTip(p))}"` : ""}>${M(p.sh)}${p.est ? " est." : ""}</span> through ${esc(p.thr)}${p.x ? " " + esc(p.x) : ""}${p.cl ? ` · ${esc(p.cl)}` : ""}${ST[p.st] ? ` · ${ST[p.st]}` : ""}</span></span>
      <span class="ts-undo" aria-hidden="true">×</span></button>
      <div class="ts-actl">${V2 ? chip(v, rg, p.q ?? 2, "Value for the team that gets him") : v == null ? `<span class="ts-chip">Not graded</span>` : `<span class="ts-chip ${v > 0.05e6 ? "up" : v < -0.05e6 ? "down" : ""}" title="Model surplus for the team that gets him: what his play is worth minus what they'd pay, over the rest of his contract">${SV(v)} value</span>`}<label class="ts-ret">Retain <select class="ts-sel sm" data-ret="${i}" aria-label="Salary retained by ${esc(TEAMS[m.from].nick)} on ${esc(p.n)}">${opts.map((o) => `<option value="${o}" ${o === m.r ? "selected" : ""}>${o}%</option>`).join("")}</select></label>${destSelect(m, i)}${V2 && v != null ? `<button type="button" class="ts-dbtn" data-det="${esc(p.i)}" aria-expanded="${ui.det[p.i] ? "true" : "false"}">${ui.det[p.i] ? "Hide details" : "Value details"}</button>` : ""}${p.pg ? `<a class="ts-plink" href="/hockey/players/${p.pg}/">Player page</a>` : ""}</div>
      ${typeof p.est === "string" && p.est ? `<p class="ts-nv ts-estb">${esc(p.est)}</p>` : ""}${m.r ? `<p class="ts-nv">${esc(TEAMS[m.from].nick)} keep ${M(m.r / 100 * p.sh)} of his cap hit${p.thr !== C.label ? ` through ${esc(p.thr)}` : ""}.</p>` : ""}${v == null ? `<p class="ts-nv">${esc((p.nv || (p.g === "G" ? "Goalie: the model grades skaters only" : "No model value for this contract")).replace(/\.?$/, "."))}</p>` : ""}${V2 && v != null ? detailPanel(p, m, i) : ""}</li>`;
  }
  // one roster row: the whole row is a button that moves him into the trade
  // G and P this season (goalies: W and SV%); "–" when he hasn't played or has no player page
  function statCells(p) {
    const x = statOf(p);
    if (!x || !x.gp) return `<span class="ts-c-g">–</span><span class="ts-c-pt">–</span>`;
    if (p.g === "G") return `<span class="ts-c-g" title="${x.w} wins in ${x.gp} games this season">${x.w}</span><span class="ts-c-pt" title="Save % this season">${x.sv != null ? x.sv.toFixed(3).replace(/^0/, "") : "–"}</span>`;
    return `<span class="ts-c-g" title="${x.g} goals in ${x.gp} games this season">${x.g}</span><span class="ts-c-pt" title="${x.p} points (${x.g} G, ${x.a} A) in ${x.gp} games this season">${x.p}</span>`;
  }
  function rowBtn(p) {
    const y = yrsLeft(p), tags = [];
    if (["IR", "LTIR", "SEIR", "SOIR"].includes(p.st)) tags.push(`<span class="ts-tag inj" title="${ST[p.st]}">${p.st === "SOIR" ? "IR" : p.st === "SEIR" ? "SEIR" : p.st}</span>`);
    if (["JUNIOR", "LOAN", "OTHER"].includes(p.st)) tags.push(`<span class="ts-tag" title="${ST[p.st]}">${p.st === "JUNIOR" ? "Jr" : ST[p.st]}</span>`);
    if (p.cl) tags.push(`<span class="ts-tag" title="${esc(clauseTxt(p.cl))}">${esc(p.cl.split(",")[0].trim())}</span>`);
    if ((p.rb || []).length) tags.push(`<span class="ts-tag" title="Already retained on ${p.rb.length === 1 ? "once" : "twice"}">Ret.</span>`);
    return `<li><button type="button" class="ts-row" data-mv="${p.i}" title="${esc(p.n)}: ${M(p.sh)}${p.est ? ` (${typeof p.est === "string" ? esc(p.est) : "estimated"})` : ""} through ${esc(p.thr)}${p.x ? " " + esc(p.x) : ""}. Click to trade him">
      <span class="ts-c-name"><span class="ts-sr">Trade away </span><span class="ts-nm">${esc(p.n)}</span>${tags.join("")}</span>
      <span class="ts-c-pos">${esc(p.p || p.g)}</span><span class="ts-c-age">${p.a || "–"}</span>${statCells(p)}
      <span class="ts-c-cap">${M(p.sh)}${p.est ? `<i class="ts-est" title="${esc(estTip(p))}">*</i>` : ""}</span>
      <span class="ts-c-term"><span>${y ? `${y}<small> yr${y === 1 ? "" : "s"}</small>` : "–"}</span>${p.x ? `<small class="ts-fa">${esc(p.x)}</small>` : ""}</span>${V2 ? valCell(p) : ""}</button></li>`;
  }
  function rosterList(t) {
    const taken = new Set(S.moves.filter((m) => m.k === "p").map((m) => m.id));
    const ps = (roster[t] || []).filter((p) => !taken.has(p.i)).sort(SORTS[ui.sort[t] || "cap"]);
    const act = ps.filter((p) => ACTIVE.includes(p.st)), res = ps.filter((p) => !ACTIVE.includes(p.st));
    const grp = (lbl, L) => (L.length ? `<h4 class="ts-grp">${lbl}<span>${L.length}</span></h4><ul class="ts-rows">${L.map(rowBtn).join("")}</ul>` : "");
    const so = ui.sort[t] || "cap";
    const sb = (k, lbl, cls, aria) => `<button type="button" class="ts-sort ${cls}${so === k || (k === "cap" && so === "cap-asc") ? " on" : ""}" data-sort="${t}:${k}" aria-label="${aria}" aria-pressed="${so === k || (k === "cap" && so === "cap-asc")}">${lbl}${k === "cap" && so.startsWith("cap") ? (so === "cap" ? " ↓" : " ↑") : (k === "pts" || k === "val") && so === k ? "↓" : ""}</button>`;
    const nick_ = esc(TEAMS[t].nick);
    return `<div class="ts-list-head${V2 ? " v2" : ""}" role="group" aria-label="Sort the ${nick_} roster">${sb("name", "Player", "c-name", "Sort by name")}<span class="ts-c-pos">Pos</span><span class="ts-c-age">Age</span><span class="ts-c-g" title="Goals this season (goalies: wins)">G</span>${sb("pts", "P", "c-pt", "Sort by points this season (goalies: wins)")}${sb("cap", "Cap hit", "c-cap", so === "cap" ? "Sort by cap hit, lowest first" : "Sort by cap hit, highest first")}<span class="ts-c-term">Term</span>${V2 ? sb("val", "Value", "c-val", "Sort by value over the rest of the contract") : ""}</div>
      <div class="ts-list${V2 ? " v2" : ""}" data-list="${t}" role="group" aria-label="${nick_} roster: click a player to trade him">
        ${grp("Forwards", act.filter((p) => p.g === "F"))}${grp("Defense", act.filter((p) => p.g === "D"))}${grp("Goalies <small class=\"ts-gnote\">G = wins · P = save %</small>", act.filter((p) => p.g === "G"))}
        ${!act.length ? `<p class="ts-hint">Everyone on the NHL roster is in the trade.</p>` : ""}
        ${res.length ? `<details class="ts-fold" data-fold="${t}:res"${ui.open[t + ":res"] ? " open" : ""}><summary><span>Minors and reserve</span><span class="ts-n">${res.length}</span></summary><ul class="ts-rows">${res.map(rowBtn).join("")}</ul></details>` : ""}
      </div>`;
  }
  function pickList(t) {
    const picks = freePicks(t), X = TEAMS[t];
    const notes = [picks.length && X.pq ? "Own picks assumed: an older pick trade may be missing." : "", X.ks ? `May be out of date: ${esc(X.ks.join(", "))} moved since ${fmtD(D.src.as_of)}.` : ""].filter(Boolean);
    const yrs = [...new Set(picks.map((k) => k[0]))];
    return `<div class="ts-picks"><h4 class="ts-grp">Draft picks<span>${picks.length}</span></h4>
      ${picks.length ? yrs.map((y) => `<div class="ts-pyr"><span class="ts-py">${y}</span>${picks.filter((k) => k[0] === y).map((k) => {
        const pv = pickV(k[0], k[1], k[2]);
        const lbl = `${y} ${RD[k[1]]}-round pick${k[2] === t ? "" : ` (from ${k[2]})`}${k[3] ? ", conditional" : ""}`;
        const tip = [pv ? `Worth about ${M1(pv.v)} (${M1(pv.lo)} to ${M1(pv.hi)}); projected pick about #${Math.round(pv.sl)}` : "", k[3] || ""].filter(Boolean).join(". ");
        return `<button type="button" class="ts-pk${k[2] === t ? "" : " acq"}" data-mk="${pickKey(k[0], k[1], k[2])}" data-from="${t}" aria-label="Trade the ${esc(lbl)}${pv ? `, worth about ${M1(pv.v)}` : ""}"${tip ? ` title="${esc(tip)}"` : ""}>${RD[k[1]]}${k[2] === t ? "" : `<small>${esc(k[2])}</small>`}${k[3] ? "*" : ""}</button>`;
      }).join("")}</div>`).join("") : `<p class="ts-hint">${noPicks(t)}</p>`}
      ${notes.length ? `<p class="ts-hint">${notes.join(" ")}${picks.some((k) => k[3]) ? " * = conditions attached." : ""}</p>` : picks.some((k) => k[3]) ? `<p class="ts-hint">* = conditions attached.</p>` : ""}${rightsList(t)}</div>`;
  }
  // unsigned draft picks (the team holds their rights; no contract, no cap hit), folded under the picks
  function rightsList(t) {
    const taken = new Set(S.moves.filter((m) => m.k === "r").map((m) => m.id));
    const L = (RBT[t] || []).filter((x) => !taken.has(x.id));
    if (!V2 || !L.length) return "";
    const row = (x) => `<li><button type="button" class="ts-row ts-rrow" data-mr="${esc(x.id)}" title="${esc(x.n)}: drafted ${x.dy}${x.rd ? `, round ${x.rd}` : ""}${x.lg ? `, plays in the ${esc(x.lg)}` : ""}. Worth about ${M1(x.v)}${x.pn ? ` (about a ${Math.round(x.pn * 100)}% chance he becomes a regular NHL player)` : ""}. Click to trade his rights">
      <span class="ts-c-name"><span class="ts-sr">Trade the rights to </span><span class="ts-nm">${esc(x.n)}</span></span><span class="ts-c-pos">${esc(x.pos)}</span>
      <span class="ts-c-dy">${x.dy}${x.rd ? ` R${x.rd}` : ""}</span><span class="ts-c-val">${dot(0)}<span>${M1(x.v).replace("$", "").replace("M", "")}</span></span></button></li>`;
    return `<details class="ts-fold ts-rfold" data-fold="${t}:rights"${ui.open[t + ":rights"] ? " open" : ""}><summary><span>Unsigned draft picks</span><span class="ts-n">${L.length}</span></summary>
      <p class="ts-hint">Players the team drafted but hasn't signed. Their rights can be traded; they have no contract or cap hit yet.</p><ul class="ts-rows">${L.map(row).join("")}</ul></details>`;
  }
  // a team's cap summary after the trade (before → after when it changes), with small bars
  function capBox(t, X) {
    const T = TEAMS[t], U = C.upper, a = X.a, b = X.b, ch = X.ins.length + X.outs.length > 0;
    const mk = T.inc ? "" : (T.gaps || []).length ? "≤ " : T.est ? "~ " : "";
    const tip = T.inc ? "Over the cap by more than their LTIR in this data, so something is missing (likely an unrecorded LTIR placement or retained salary)"
      : (T.gaps || []).length ? `At most: some roster players have no cap hit in this data (${T.gaps.join(", ")})`
      : T.est ? `About: ${T.est.length} cap ${T.est.length === 1 ? "hit isn't" : "hits aren't"} publicly reported and ${T.est.length === 1 ? "is" : "are"} estimated` : "";
    const sa = U - a.pay, sb_ = U - b.pay, top = U * 1.12;
    const pct = (v) => Math.max(0, Math.min(100, (v / top) * 100)).toFixed(1);
    const bar = (n, max) => `<span class="ts-mini" aria-hidden="true"><i class="${n > max ? "over" : ""}" style="width:${Math.min(100, (n / max) * 100).toFixed(1)}%"></i></span>`;
    return `<div class="ts-capbox">
      <div class="ts-stat wide"${tip ? ` title="${esc(tip)}"` : ""}><span>Cap space${T.inc ? " (data incomplete)" : ""}</span><b class="${sa < 0 ? "ts-neg" : ""}">${mk}${M(sa)}</b>${ch && Math.abs(sa - sb_) >= 500 ? `<small>was ${mk}${M(sb_)}</small>` : ""}</div>
      <div class="ts-stat"><span>Cap hit</span><b>${M(a.pay)}</b>${ch && Math.abs(a.pay - b.pay) >= 500 ? `<small>was ${M(b.pay)}</small>` : ""}</div>
      <div class="ts-stat"><span>Contracts</span><b class="${a.contracts > C.contracts ? "ts-neg" : ""}">${a.contracts}<i>/${C.contracts}</i></b>${bar(a.contracts, C.contracts)}</div>
      <div class="ts-stat"${T.rq ? ` title="Players on NHL.com's roster and not on injured reserve. It's outside the CBA limits, so it isn't the official 23-man active roster"` : ""}><span>${T.rq ? "NHL.com roster" : "Active roster"}</span><b class="${a.active > C.roster && !T.rq ? "ts-neg" : ""}">${a.active}<i>/${C.roster}</i></b>${bar(a.active, C.roster)}</div>
      <div class="ts-meter" role="img" aria-label="Cap hit ${ch ? "after the trade " : ""}${M(a.pay)} of a ${M(U, 1)} cap"><b style="width:${pct(b.pay)}%"></b><i class="${a.pay > U ? "over" : ""}" style="width:${pct(a.pay)}%"></i><em style="left:${pct(U)}%"></em></div>
      <div class="ts-meter-l"><span>${M(C.lower, 1)} floor</span>${T.ltir ? `<span title="Long-term injured reserve">LTIR ${M(T.ltir)}</span>` : ""}<span>${M(U, 1)} cap</span></div>
    </div>`;
  }
  // the logo grid for the first empty team slot
  function teamGrid(i) {
    const left = CODES.filter((t) => !S.teams.includes(t));
    return `<div class="ts-tgrid" role="group" aria-label="${i === 0 ? "Pick a team" : i === 1 ? "Pick who they're trading with" : "Pick a third team"}">${left.map((t) => `<button type="button" class="ts-tm" data-pt="${t}" aria-label="${esc(TEAMS[t].n)}">${logo(t, "light", 32)}<span aria-hidden="true">${esc(TEAMS[t].nick)}</span></button>`).join("")}</div>`;
  }
  // "Plays as": what the team is trying to do this season (Auto = the model's read from standings, roster age and contracts)
  const CLS = { CONTENDER: "Contender", PLAYOFF: "Playoff team", BUBBLE: "Bubble team", RETOOL: "Retooling", REBUILD: "Rebuilding" };
  const CLS_TIP = { CONTENDER: "This season counts most", PLAYOFF: "Wants a playoff spot", BUBBLE: "Fighting for a playoff spot", RETOOL: "Wants to compete again within 1-2 years", REBUILD: "Builds through picks and prospects" };
  function modeSelect(t) {
    if (!MD || !MD.teams[t]) return "";
    const auto = MD.teams[t].auto, cur = S.modes[t] || "";
    return `<div class="ts-mode"><label>Plays as <select class="ts-sel sm" data-mode="${t}" aria-label="How the ${esc(TEAMS[t].nick)} play: what they're trying to do this season">
      <option value=""${cur ? "" : " selected"}>Auto (model): ${CLS[auto]}</option>${MODES.map((k) => `<option value="${k}"${cur === k ? " selected" : ""} title="${CLS_TIP[k]}">${CLS[k]}${k === auto ? " (auto)" : ""}</option>`).join("")}</select></label>
      ${cur ? `<button type="button" class="ts-linkbtn" data-mreset="${t}">Reset to Auto</button>` : `<span class="ts-mtip">${CLS_TIP[cur || auto]}</span>`}</div>`;
  }
  function teamCol(i, R) {
    const t = S.teams[i], drop = i === 2 ? `<button type="button" class="ts-x" data-drop3 aria-label="Remove the third team">×</button>` : "";
    if (!t) {
      const first = S.teams.indexOf("") === i;
      return `<div class="ts-col is-empty"><div class="ts-col-head"><span class="ts-logo-ph" aria-hidden="true"></span>${teamSelect(i, "big")}${drop}</div>
        ${first ? `<p class="ts-hint">${i === 0 ? "Start with the team you root for." : i === 1 ? "Pick who they're trading with." : "Pick a third team, or remove this slot with ×."}</p>${teamGrid(i)}` : `<p class="ts-hint">${i === 1 ? "Then pick who they're trading with." : "Pick a third team above, or remove this slot with ×."}</p>`}</div>`;
    }
    const X = R[t], T = TEAMS[t];
    const outs = S.moves.map((m, j) => [m, j]).filter(([m]) => m.from === t);
    const outCap = outs.reduce((s, [m]) => s + (m.k === "p" ? byId[m.id].sh * (1 - m.r / 100) : 0), 0);
    const gets = X.ins.map((x) => (x.pick ? esc(x.lbl) : `${esc(x.p.n)}${x.r ? ` <span class="ts-dim">(${Math.round(x.r * 100)}% retained)</span>` : ""}`));
    return `<div class="ts-col${outs.length ? " is-hot" : ""}" style="--tc:${T.c}">
      <div class="ts-col-head">${logo(t, "light", 40)}${teamSelect(i, "big")}${drop}</div>${modeSelect(t)}
      ${capBox(t, X)}
      <section class="ts-away" aria-label="${esc(T.nick)} trade away">
        <div class="ts-away-head"><span class="ts-label">${esc(T.nick)} trade away</span>${outs.length ? `<span class="ts-away-sum">${outs.length} · ${M(outCap)} cap hit</span>` : ""}</div>
        ${outs.length ? `<ul class="ts-away-list">${outs.map(([m, j]) => awayItem(m, j)).join("")}</ul>` : `<p class="ts-empty">Click a player${freePicks(t).length ? " or pick" : ""} below to trade him. He jumps up here.</p>`}
        ${gets.length ? `<p class="ts-gets-in"><span class="ts-label">Getting</span> ${gets.join(", ")}</p>` : ""}
      </section>
      ${rosterList(t)}
      ${pickList(t)}
    </div>`;
  }
  // ---- why, per side (spec §10.5): the ΔU terms grouped into plain words; numbers only from the model's own fields
  const CLS_NOUN = { CONTENDER: "a contender", PLAYOFF: "a playoff team", BUBBLE: "a bubble team", RETOOL: "a retooling team", REBUILD: "a rebuilding team" };
  const NAMEOF = (id) => (byId[id] ? byId[id].n : RIGHTS[id] ? RIGHTS[id].n : "");
  function whySide(t, X) {
    const u = X.u, tm = u.terms, out = [];
    const g = (k) => tm[k] || 0;
    const parts = [
      ["now", g("onIceNow") + g("playoffRun")], ["fut", g("future")], ["cap", g("capNow") + g("capLater")],
      ["pick", g("picks") + g("prospects") + g("ownPickChange")], ["ctl", g("control") + g("exitOptions")], ["fr", g("frictions")]];
    const top = parts.filter(([, v]) => Math.abs(v) >= 0.25e6).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1])).slice(0, 2);
    const m0 = u.m0, cls = u.cls;
    const words = {
      now: (v) => v > 0 ? `better this season (${SV(v)}${m0 >= 1.4 && g("playoffRun") > 0 ? ", most of it for the playoff run" : ""})` : `weaker this season (${SV(v)})`,
      fut: (v) => v > 0 ? `better in later seasons (${SV(v)})` : `weaker in later seasons (${SV(v)})`,
      cap: (v) => v > 0 ? `frees cap room worth ${SV(v).replace("+", "")} to them` : `uses cap room worth ${SV(-v).replace("+", "")} to them`,
      pick: (v) => v > 0 ? `picks and prospects add ${SV(v).replace("+", "")}` : `picks and prospects cost ${SV(-v).replace("+", "")}`,
      ctl: (v) => v > 0 ? `control after the contract adds ${SV(v).replace("+", "")}` : `control after the contract costs ${SV(-v).replace("+", "")}`,
      fr: (v) => `roster spots and retention slots cost ${SV(-v).replace("+", "")}`,
    };
    if (X.grade && X.cgrade && Math.abs("ABCDF".indexOf(X.grade) - "ABCDF".indexOf(X.cgrade)) >= 2) {
      const yr0 = Math.abs(g("onIceNow") + g("playoffRun")) >= Math.abs(g("future"));
      out.push(`${X.grade} on value alone, ${X.cgrade} for ${the(t)}: ${yr0 ? `this season counts about ${Math.max(0, m0).toFixed(1)}× for ${CLS_NOUN[cls]}` : (g("future") >= 0 ? "they need what he adds in later seasons more than most teams" : "they'd miss what he adds in later seasons more than most teams")}.`);
    }
    if (top.length) out.push("Why: " + top.map(([k, v]) => words[k](v)).join("; ") + ".");
    return out;
  }
  // "Fills: RD" when an incoming player plays one of the team's top-2 needs (lineup model, spec §9.5)
  const needType = (p) => (p.g === "G" ? "G" : p.g === "D" ? null : { C: "C", LW: "LW", RW: "RW", L: "LW", R: "RW" }[p.p] || null);
  function fills(t, X) {
    if (!MD) return [];
    const needs = new Set(MD.teams[t].needs || []);
    const typ = (q, p) => (p.g === "D" ? (q && q.sh === "R" ? "RD" : "LD") : needType(p));
    return [...new Set(X.ins.filter((x) => x.p).map((x) => typ(E && E.PL[x.p.i], x.p)).filter((k) => k && needs.has(k)))];
  }
  // their own next 1st moves on the board when the trade changes how many points they'll get (sl, dsl)
  function ownPick(t, X) {
    if (!E || !E.BEFORE_DL || !X.u) return "";
    const y = SY + 1, key = `${y}-1-${t}`, pv = pickV(y, 1, t);
    if (!pv || pv.dsl == null || !TEAMS[t].picks.some((k) => k[0] === y && k[1] === 1 && k[2] === t) || S.moves.some((m) => m.k === "k" && m.from === t && `${m.y}-${m.rd}-${m.o}` === key)) return "";
    const dpts = X.u.d_rs * Math.max(1, MD.teams[t].gl) * MD.K.ppg, to = Math.min(32, Math.max(1, pv.sl + pv.dsl * dpts));
    return Math.abs(to - pv.sl) >= 0.75 ? `Their own ${y} 1st moves from about #${Math.round(pv.sl)} to #${Math.round(to)}.` : "";
  }
  // when the typical-GM meter disagrees with the team grade, the main reason in words
  const VETO = { untouchable: (ids) => `they'd call ${ids.map(NAMEOF).join(" and ")} untouchable`, contender_weaker: () => "contenders don't get weaker this season",
    sell_core: () => "they won't sell 3 of their top 6 players", rebuild_old_term: () => "rebuilding teams avoid players over 30 with 3 or more years left",
    clause: (ids) => `${ids.map(NAMEOF).join(" and ")} has a trade clause and would likely say no`, recently_acquired: (ids) => `they just got ${ids.map(NAMEOF).join(" and ")}`,
    playoff_cap: () => "it would put them over the cap for the playoffs, where long-term injury relief doesn't count" };
  function perception(t, X) {
    const a = X.acc; if (!a) return "";
    const yes = a.word === "Likely" || a.word === "Maybe";
    const good = X.cnet > 0.5e6, bad = X.cnet < -0.5e6;
    if (!(good && !yes) && !(bad && yes)) return "";
    let why = "";
    if (a.vetoes.length) why = VETO[a.vetoes[0][0]](a.vetoes[0][1]);
    else if (a.legal.length) why = "a GM would see a cap or roster problem the way it's built";
    else if (a.fleece) why = `it looks lopsided in market terms (about ${M1(a.mOut - a.mIn)} more going out)`;
    else if (!yes) {
      const th = a.thetaTerms, k = ["resale", "market", "star", "endowment"].sort((x, y) => (th[y] || 0) - (th[x] || 0))[0];
      why = { resale: `contenders will pay more for ${X.outs.length === 1 ? "him" : "them"} closer to the deadline (about ${M1(th.resale)} more)`, market: "rentals like him go for less on the deadline market",
        star: "they're giving up one of their core players", endowment: "GMs value what they already have a bit more than the model does" }[k];
      if ((a.dU || 0) < 0) why = "GMs read these players differently than the model: scoring stats count for more";
    } else why = "GMs read these players differently than the model: scoring stats count for more";
    return `${good ? "A good deal for them on the model's numbers, but a typical GM would probably pass" : "Not a good deal on the model's numbers, but a typical GM might still do it"}: ${why}.`;
  }
  const MW = { Likely: "yes", Maybe: "maybe", "Probably not": "pn", No: "no" };
  function resultCard(t, X) {
    const ins = X.ins.map((x) => (x.pick ? esc(x.lbl) : `${esc(x.p.n)}${x.r ? ` <span class="muted">(${x.r * 100}% retained by ${esc(nick(x.from))})</span>` : ""}`));
    const U = C.upper, pctA = Math.min(100, (X.a.pay / (U * 1.12)) * 100), mark = (U / (U * 1.12)) * 100;
    const icon = { pass: "✓", warn: "!", fail: "✕", info: "i" };
    const checks = X.checks.map((c) => `<li class="${c.s}"><span>${icon[c.s]}</span><span>${c.t}${c.d ? `<small>${esc(c.d)}</small>` : ""}</span></li>`).join("");
    const pickOnly = !X.graded && X.ungraded.length;
    const ctx = !!X.u, G = ctx ? X.cgrade : X.grade, net = ctx ? X.cnet : X.net;
    const g = G
      ? `<div class="ts-letter g-${G}" aria-label="Grade ${G}${ctx ? ` for the ${esc(nick(t))}` : ""}">${G}</div>`
      : `<div class="ts-letter g-none" aria-label="No grade">–</div>`;
    // same threshold SV() uses for its sign: a net that shows as $0.0M reads "about even", not "get/give up $0.0M more"
    const even = !(X.net > 0.05e6 || X.net < -0.05e6);
    const whyV1 = X.graded
      ? even ? `${The(t)} come out about even (within $0.1M) over the rest of the contracts (this season alone: ${SV(X.snet)}).`
      : `${The(t)} ${X.net >= 0 ? "get" : "give up"} ${SV(Math.abs(X.net)).replace(/^[+−]/, "")} more value than ${X.net >= 0 ? "they give up" : "they get"}, over the rest of the contracts (this season alone: ${SV(X.snet)}).`
      : pickOnly ? `Nothing ${the(t)} move can be graded.` : "";
    const caveat = X.ungraded.length ? `<p class="ts-why warn">Not counted in the grade: ${esc(X.ungraded.join(", "))}.${!V2 && X.ungraded.some((u) => / they get$/.test(u)) ? " Picks have real value, so this grade is harsher on " + the(t) + " than it should be." : ""}</p>` : "";
    const head = `<div class="ts-res-head"><h3>${logo(t, "dark", 24, "ts-logo sm")}${esc(TEAMS[t].nick)}</h3><span class="ts-chip ${X.fail ? "down" : X.warn ? "warn" : "up"}">${X.fail ? "Doesn't work" : X.unchk ? "Can't check" : X.warn ? "Check" : "Works"}</span></div>
      <p class="ts-gets">Gets: <b>${ins.length ? ins.join(", ") : "nothing"}</b></p>
      <div class="ts-capviz"><div class="ts-capnums"><span>Cap hit <b>${M(X.b.pay)}</b> → <b class="${X.a.pay > U ? "ts-neg" : ""}">${M(X.a.pay)}</b></span><span>Space after <b class="${U - X.a.pay < 0 ? "ts-neg" : ""}">${M(U - X.a.pay)}</b></span></div>
        <div class="ts-track" role="img" aria-label="Cap hit after the trade ${M(X.a.pay)} of a ${M(U, 1)} cap"><i class="${X.a.pay > U ? "over" : ""}" style="width:${pctA}%"></i><em style="left:${mark}%"></em></div></div>
      <ul class="ts-checks">${checks}</ul>`;
    if (!V2) return `<div class="ts-res">${head}
      <div class="ts-grade">${g}<div class="ts-vals"><div>Value in<b>${X.graded ? SV(X.vin) : "–"}</b></div><div>Value out<b>${X.graded ? SV(X.vout) : "–"}</b></div><div>Net<b class="${X.net > 0.05e6 ? "ts-pos" : X.net < -0.05e6 ? "ts-neg" : ""}">${X.graded ? SV(X.net) : "–"}</b></div></div>
        ${whyV1 ? `<p class="ts-why">${whyV1}</p>` : ""}${caveat}</div></div>`;
    const range = X.graded && X.sd > 0.05e6 ? `80% range ${SR(X.lo, X.hi)}${X.lowc ? " (low confidence)" : ""}` : "";
    const meter = X.acc ? (X.fail ? `<div class="ts-mw"><span>Would a typical GM do it?</span><b class="mw-na">Fix the rule problems first</b></div>`
      : `<div class="ts-mw"><span>Would a typical GM do it?</span><b class="mw-${MW[X.acc.word]}">Model: ${X.acc.word}</b></div>`) : E ? "" : `<div class="ts-mw"><span>Would a typical GM do it?</span><b class="mw-na">Loading the team model…</b></div>`;
    const why = ctx ? whySide(t, X) : [];
    const fl = ctx ? fills(t, X) : [], op = ctx ? ownPick(t, X) : "", pc = ctx ? perception(t, X) : "";
    const open = !!ui.more[t];
    return `<div class="ts-res">${head}
      <div class="ts-grade v2">${g}<div class="ts-gmain">
          <div class="ts-glbl">${ctx ? `For the ${esc(nick(t))}` : "Any-team value"}${ctx && S.modes[t] ? ` <small>(as ${CLS_NOUN[S.modes[t]]})</small>` : ""}</div>
          <b class="ts-gnet ${net > 0.05e6 ? "ts-pos" : net < -0.05e6 ? "ts-neg" : ""}">${X.graded || ctx ? SV(net) : "–"}</b>
          ${meter}</div>
        <button type="button" class="ts-btn sm ts-morebtn" data-more="${t}" aria-expanded="${open}">${open ? "Hide details" : "Details"}</button>
        <div class="ts-more${open ? " open" : ""}">
          ${range ? `<p class="ts-why">${range}</p>` : ""}
          ${why.map((x) => `<p class="ts-why">${esc(x)}</p>`).join("")}
          ${pc ? `<p class="ts-why ts-perc">${esc(pc)}</p>` : ""}
          ${fl.length || op ? `<p class="ts-why">${fl.length ? `<span class="ts-fill">Fills: ${fl.join(" · ")}</span> ` : ""}${esc(op)}</p>` : ""}
          ${ctx ? `<p class="ts-why ts-anyteam">Any-team value: <b class="g-${X.grade || "none"}">${X.grade || "–"}</b> (${X.graded ? SV(X.net) : "–"})</p>` : whyV1 ? `<p class="ts-why">${whyV1}</p>` : ""}
          <div class="ts-vals"><div>Value in<b>${X.graded ? SV(X.vin) : "–"}</b></div><div>Value out<b>${X.graded ? SV(X.vout) : "–"}</b></div><div>This season<b>${X.graded ? SV(X.snet) : "–"}</b></div></div>
          ${caveat}
        </div></div>
    </div>`;
  }
  // headline state shared by the verdict panel and the sticky trade bar
  function status(R) {
    const teams = S.teams.filter(Boolean);
    const fails = [...new Set(teams.flatMap((t) => R[t].checks.filter((c) => c.s === "fail").map((c) => c.t)))];
    const warns = [...new Set(teams.flatMap((t) => R[t].checks.filter((c) => c.s === "warn").map((c) => c.t)))];
    const unchk = teams.flatMap((t) => R[t].checks.filter((c) => c.u).map((c) => c.t));
    const cls = fails.length ? "bad" : warns.length ? "warn" : "ok";
    const short = fails.length ? "Doesn't work" : unchk.length ? "Can't check" : warns.length ? "Works, with a catch" : "Works";
    return { fails, warns, unchk, cls, short, icon: fails.length ? "✕" : unchk.length || warns.length ? "!" : "✓" };
  }
  function verdict(R) {
    const teams = S.teams.filter(Boolean);
    if (teams.length === 1) return `<div class="ts-verdict" id="ts-verdict" tabindex="-1"><p class="ts-verdict-title">Pick a team to trade with</p><p>Choose the other team from the logos above, then click players or picks on each side. <button type="button" class="ts-btn" data-example>Try an example trade</button></p></div>`;
    if (teams.length < 2) return `<div class="ts-verdict" id="ts-verdict" tabindex="-1"><p class="ts-verdict-title">Pick two teams to start</p><p>Choose a team from the logos above, then who they're trading with. Click players or picks on each side and the checks run as you go. <button type="button" class="ts-btn" data-example>Try an example trade</button></p></div>`;
    const anyPick = teams.some((t) => freePicks(t).length);
    if (!S.moves.length) return `<div class="ts-verdict" id="ts-verdict" tabindex="-1"><p class="ts-verdict-title">Click players${anyPick ? " or picks" : ""} to trade</p><p>Click a player${anyPick ? " or pick" : ""} in either team's list and he jumps to the top, under "trade away". Each one goes to the other team${teams.length === 3 ? " (pick where with the To menu)" : ""}. Click him again to send him back.</p></div>`;
    const { fails, warns, unchk, cls } = status(R);
    // teams still over the cap after the trade (allowed only when it passed the LTIR checks above)
    const overs = teams.filter((t) => R[t].a.pay > C.upper), unders = teams.filter((t) => !overs.includes(t));
    const ok = overs.length
      ? overs.map((t) => (TEAMS[t].inc
        ? `${The(t)} are over the cap in this data (it's missing something, likely an unrecorded LTIR placement), and the trade doesn't add to it.`
        : `${The(t)} stay over the cap on LTIR relief, and the trade doesn't add to it.`)).join(" ")
        + (unders.length ? ` ${unders.map(The).join(" and ").replace(/ and The /g, " and the ")} ${unders.length === 1 ? "stay" : "both stay"} under the cap.` : "")
        + " Every team stays above the floor, at or under 50 contracts, and within the retained-salary rules."
      : "Every team stays under the cap (and above the floor), at or under 50 contracts, and within the retained-salary rules.";
    // "can't be checked" (data incomplete) comes first: it isn't a trade that works with a catch
    if (!fails.length && unchk.length) warns.sort((x, y) => unchk.includes(y) - unchk.includes(x));
    const h = fails.length ? `<span class="ts-icon" aria-hidden="true">✕</span>This trade doesn't work` : unchk.length ? `<span class="ts-icon" aria-hidden="true">!</span>Can't check this trade` : warns.length ? `<span class="ts-icon" aria-hidden="true">!</span>This trade works, with a catch` : `<span class="ts-icon" aria-hidden="true">✓</span>This trade works${overs.length ? "" : " under the cap"}`;
    // a "works, with a catch" verdict also says which team is leaning on LTIR relief (the catch people most need to see)
    const ltir = !fails.length && warns.length ? overs.filter((t) => !TEAMS[t].inc).map((t) => `${The(t)} stay over the cap on LTIR relief, and the trade doesn't add to it.`) : [];
    const list = [...ltir, ...(fails.length ? fails : warns)].slice(0, 3).map((t) => `<li>${t}</li>`).join("");
    const dl = V2 && AFTER_DL ? `<p class="ts-dlb">Deadline passed: graded as an off-season trade. This season's games and the playoff run count for nothing here (players acquired now can't play in the playoffs).</p>` : "";
    return `<div class="ts-verdict ${cls}" id="ts-verdict" tabindex="-1"><p class="ts-verdict-title">${h}</p>${list ? `<ul class="ts-ul" style="margin:0">${list}</ul>` : `<p>${ok}</p>`}${dl}
      <div class="ts-share"><button type="button" class="ts-btn primary" data-copy>Copy link to this trade</button>${navigator.share ? `<button type="button" class="ts-btn" data-native>Share</button>` : ""}<button type="button" class="ts-btn" data-reset>Start over</button></div></div>`;
  }
  // sticky bar under the columns: the verdict and grades stay in sight while picking players
  function tray(R) {
    const teams = S.teams.filter(Boolean);
    if (teams.length < 2 || !S.moves.length) return "";
    const st = status(R);
    return `<div class="ts-tray ${st.cls}"><span class="ts-tray-v"><span class="ts-icon" aria-hidden="true">${st.icon}</span>${st.short}</span>
      <span class="ts-tray-g">${teams.map((t) => { const G = R[t].cgrade || R[t].grade; return `<span title="${esc(TEAMS[t].nick)}: ${G ? "grade " + G : "no grade"}">${logo(t, "dark", 18, "ts-logo xs")}<b class="g-${G || "none"}">${G || "–"}</b></span>`; }).join("")}</span>
      <button type="button" class="ts-btn sm" data-jump>Why<span class="ts-hide-sm"> and grades</span> ↓</button></div>`;
  }
  // one live region that stays in the page (the builder below is rebuilt on every change), so screen readers hear the verdict
  const live = Object.assign(document.createElement("div"), { className: "ts-sr" });
  live.setAttribute("role", "status"); live.setAttribute("aria-live", "polite");
  root.after(live);
  // focus survives re-renders: each control is found again by its data attribute
  const KEYS = ["teamI", "pt", "mv", "mk", "mr", "sort", "ret", "to", "rm", "add3", "drop3", "example", "copy", "native", "reset", "jump", "mode", "mreset", "det", "more", "wo"];
  const keyOf = (el) => {
    if (!el || !root.contains(el)) return null;
    const k = KEYS.find((x) => el.dataset[x] != null);
    return k ? `[data-${k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}="${el.dataset[k]}"]` : null;
  };
  let rendering = false;
  // focus: CSS selectors to try in order (first focusable match wins); default = the control that had focus.
  // said: what just happened, read out before the verdict ("Morgan Frost added to the trade")
  function render(focus, said = "") {
    if (focus === undefined) focus = [keyOf(document.activeElement)];
    // a move only exists while both of its teams are in the trade, so nothing can show as traded away without being evaluated
    const on = S.teams.filter(Boolean);
    S.moves = S.moves.filter((m) => m.from !== m.to && on.includes(m.from) && on.includes(m.to));
    const t0 = performance.now();
    const n = Math.max(2, S.teams.length), R = evaluate(), teams = S.teams.filter(Boolean);
    root.dataset.evalMs = (performance.now() - t0).toFixed(1);   // recompute time of the last edit (V-X2 check)
    // each roster list keeps its scroll position across the rebuild
    const sc = {}; root.querySelectorAll("[data-list]").forEach((e) => (sc[e.dataset.list] = e.scrollTop));
    rendering = true;
    root.innerHTML = `<div class="ts-bar-actions">${S.teams.length < 3 && teams.length === 2 ? `<button type="button" class="ts-btn" data-add3>+ Add a third team</button>` : ""}
        <span class="muted ts-src">Contracts as of ${fmtD(D.src.as_of)} · NHL rosters ${fmtD(D.src.rosters)}${D.src.rosters_at ? `, ${D.src.rosters_at} UTC` : ""}${V2 ? ` · Values as of ${fmtShort(V2.asof)}` : ""} · <a href="${MAIN}#rules">How the rules work</a> · <a href="${MAIN}#grade">How the grade works</a></span></div>
      ${notice ? `<div class="ts-notice" role="note"><span>${esc(notice)}</span><button type="button" class="ts-x" data-dismiss aria-label="Dismiss this note">×</button></div>` : ""}
      <div class="ts-cols${n === 3 ? " n3" : ""}" style="--n:${n}">${S.teams.map((_, i) => teamCol(i, R)).join("")}</div>
      ${tray(R)}
      ${verdict(R)}
      ${teams.length >= 2 && S.moves.length ? `<div class="ts-results" style="--n:${teams.length}">${teams.map((t) => resultCard(t, R[t])).join("")}</div>${V2 ? `<p class="ts-asof muted">Values as of ${fmtD(V2.asof)} (model build ${esc(V2.build)}). Grades: <a href="${MAIN}#grade">how they work</a>.</p>` : ""}` : ""}`;
    root.querySelectorAll("[data-list]").forEach((e) => { if (sc[e.dataset.list]) e.scrollTop = sc[e.dataset.list]; });
    rendering = false;
    for (const sel of focus || []) {
      const el = sel && root.querySelector(sel);
      if (el && !el.disabled) { el.focus({ preventScroll: el.matches("[data-mv], [data-mk], [data-rm]") && !said }); if (document.activeElement === el) break; }
    }
    // announce the verdict (only when it changes): what just happened, headline, first reason, each team's grade
    let msg = "";
    if (teams.length >= 2 && S.moves.length) {
      const v = root.querySelector(".ts-verdict"), li = v && v.querySelector("li"), h = v && v.querySelector(".ts-verdict-title").cloneNode(true);
      if (h) h.querySelectorAll(".ts-icon").forEach((x) => x.remove());
      msg = [said, h && h.textContent, li && li.textContent,
        ...teams.map((t) => { const G = R[t].cgrade || R[t].grade; return `${nick(t)}: ${G ? "grade " + G : "no grade"}${R[t].acc && !R[t].fail ? `, typical GM: ${R[t].acc.word}` : ""}`; })].filter(Boolean).map((x) => x.trim().replace(/\.$/, "")).join(". ") + ".";
    } else if (said) msg = said + ".";
    if (live.textContent !== msg) live.textContent = msg;
    sync();
  }

  // ---------- events (delegated; the whole builder re-renders on every change, render() puts focus back)
  // apply a select's value to the state; returns where focus should go after the re-render (null = not ours)
  function apply(el) {
    const d = el.dataset;
    if (d.teamI != null) {
      const i = +d.teamI, old = S.teams[i], t = el.value;
      S.teams[i] = t;
      if (old) { S.moves = S.moves.filter((m) => m.from !== old && m.to !== old); delete S.modes[old]; }
      if (t) track("select_content", { content_type: "trade_team", item_id: t });
      return [`[data-team-i="${i}"]`];
    }
    if (d.ret != null) { S.moves[+d.ret].r = +el.value; return [`[data-ret="${d.ret}"]`]; }
    if (d.mode != null && isTeam(d.mode)) { setMode(d.mode, MODES.includes(el.value) ? el.value : ""); return [`[data-mode="${d.mode}"]`]; }
    if (d.wo != null) { const m = S.moves[+d.wo]; if (m) m.wo = el.checked; return [`[data-wo="${d.wo}"]`]; }
    if (d.to != null) { S.moves[+d.to].to = el.value; return [`[data-to="${d.to}"]`]; }
    return null;
  }
  // On Windows and Linux, arrow keys (and type-ahead letters) on a closed <select> fire "change" on every key. For the team
  // menus that would switch teams per key press, so a keyboard change waits for Enter or for focus to leave the menu.
  // Mouse picks and macOS pop-up menus fire "change" once, with no key down just before.
  let kbNav = null, pending = null;
  // A mouse press on a builder button while a keyboard pick is pending: focusout fires during mousedown, and re-rendering
  // there would replace the button before mouseup, so the click would be lost. Apply the pick to the state only and let the
  // click handler re-render (or pointerup, if the press never becomes a click). Index-based buttons (×) are excluded
  // when a team change could renumber the moves: those still commit + re-render, which drops that click but never mis-aims it.
  let ptrBtn = null, stale = false;
  root.addEventListener("pointerdown", (e) => { ptrBtn = e.target.closest ? e.target.closest("button") : null; }, true);
  document.addEventListener("pointerup", () => setTimeout(() => { ptrBtn = null; if (stale) { stale = false; render(); } }, 0));
  const DEFER = (d) => d.teamI != null;
  function commit(el, next) {
    pending = null;
    const f = apply(el); if (!f) return;
    // focus left the menu: follow it if it moved within the builder, otherwise leave it where it went. The control it moved
    // to may not exist after the re-render: then that team's first roster row, else where apply() would put it
    const d = el.dataset, nt = d.teamI != null && el.value;
    render(next === undefined ? f : next && root.contains(next) ? [keyOf(next), ...(nt ? [`[data-list="${nt}"] [data-mv]`] : []), ...f] : []);
  }
  root.addEventListener("keydown", (e) => {
    const el = e.target; if (el.tagName !== "SELECT") return;
    if (e.key === "Enter" && pending === el) { e.preventDefault(); commit(el); return; }
    if (/^(Arrow(Up|Down|Left|Right)|Home|End|PageUp|PageDown)$/.test(e.key) || (e.key.length === 1 && e.key !== " " && !e.metaKey && !e.ctrlKey && !e.altKey)) {
      kbNav = el; setTimeout(() => { if (kbNav === el) kbNav = null; }, 0);
    }
  });
  root.addEventListener("focusout", (e) => {
    if (rendering || !pending || e.target !== pending) return;
    const b = ptrBtn && root.contains(ptrBtn) ? ptrBtn : null;
    if (b && !(pending.dataset.teamI != null && b.dataset.rm != null)) {
      const el = pending; pending = null;
      if (apply(el)) stale = true;
      return;
    }
    commit(pending, e.relatedTarget);
  });
  root.addEventListener("change", (e) => {
    const el = e.target;
    if (kbNav === el && DEFER(el.dataset)) { pending = el; return; }
    if (pending === el) pending = null;
    const f = apply(el); if (f) render(f);
  });
  // folded groups (minors and reserve) stay open or closed across re-renders ("toggle" doesn't bubble: capture it)
  root.addEventListener("toggle", (e) => { const f = e.target.dataset && e.target.dataset.fold; if (f && !rendering) ui.open[f] = e.target.open; }, true);
  // the row (or pick) next to one that's about to leave a list, so keyboard users can keep going down the roster
  function nextInList(b, attr) {
    const box = b.closest(".ts-col"); if (!box) return [];
    const all = [...box.querySelectorAll(`[${attr}]`)].filter((x) => x.offsetParent), j = all.indexOf(b);
    const sel = (x) => x && `[${attr}="${x.getAttribute(attr)}"]`;
    return [sel(all[j + 1]), sel(all[j - 1])];
  }
  root.addEventListener("click", async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const d = b.dataset;
    let focus, said = "";
    // a pending keyboard pick applied on this press (see focusout): the copy/share branches re-render themselves
    const wasStale = stale; stale = false;
    if (d.mv != null) {
      const p = own(byId, d.mv) ? byId[d.mv] : null;
      const to = p && S.teams.find((t) => t && t !== p.t);
      if (!p || !S.teams.includes(p.t) || !to || S.moves.some((m) => m.k === "p" && m.id === p.i)) { if (wasStale) render(); return; }
      focus = nextInList(b, "data-mv");
      S.moves.push({ k: "p", id: p.i, from: p.t, to, r: 0 });
      focus.push(`[data-rm="${S.moves.length - 1}"]`);
      said = `${p.n} added to the trade`;
    } else if (d.mk != null) {
      const from = d.from, [y, rd, o] = d.mk.split("."), to = S.teams.find((t) => t && t !== from);
      if (!isTeam(from) || !to || !TEAMS[from].picks.some((k) => k[0] === +y && k[1] === +rd && k[2] === o)) { if (wasStale) render(); return; }
      focus = nextInList(b, "data-mk");
      S.moves.push({ k: "k", y: +y, rd: +rd, o, from, to });
      focus.push(`[data-rm="${S.moves.length - 1}"]`);
      said = `${pickName(+y, +rd, o, from)} added to the trade`;
    } else if (d.mr != null) {
      const x = own(RIGHTS, d.mr) ? RIGHTS[d.mr] : null, to = x && S.teams.find((t) => t && t !== x.t);
      if (!x || !S.teams.includes(x.t) || !to || S.moves.some((m) => m.k === "r" && m.id === x.id)) { if (wasStale) render(); return; }
      focus = nextInList(b, "data-mr");
      S.moves.push({ k: "r", id: x.id, from: x.t, to });
      focus.push(`[data-rm="${S.moves.length - 1}"]`);
      said = `The rights to ${x.n} added to the trade`;
    } else if (d.det != null) {
      ui.det[d.det] = !ui.det[d.det];
      if (ui.det[d.det] && !DET) loadDetail();
      focus = [`[data-det="${d.det}"]`];
    } else if (d.more != null) { ui.more[d.more] = !ui.more[d.more]; focus = [`[data-more="${d.more}"]`]; }
    else if (d.mreset != null) { setMode(d.mreset, ""); focus = [`[data-mode="${d.mreset}"]`]; said = `The ${nick(d.mreset)} play as the model's read again`; }
    else if (d.rm != null) {
      const j = +d.rm, m = S.moves[j]; S.moves.splice(j, 1);
      // next remove button on the same team, else the one he went back to in the roster, else the previous one
      const same = S.moves.map((x, k) => [x, k]).filter(([x]) => x.from === m.from).map(([, k]) => k);
      const nx = same.find((k) => k >= j), pv = same.filter((k) => k < j).pop();
      focus = [nx != null && `[data-rm="${nx}"]`, m.k === "p" ? `[data-mv="${m.id}"]` : m.k === "r" ? `[data-mr="${m.id}"]` : `[data-mk="${pickKey(m.y, m.rd, m.o)}"]`, pv != null && `[data-rm="${pv}"]`, `[data-list="${m.from}"] [data-mv]`];
      said = `${m.k === "p" ? byId[m.id].n : m.k === "r" ? `The rights to ${RIGHTS[m.id].n}` : pickName(m.y, m.rd, m.o, m.from)} taken out of the trade`;
    } else if (d.pt != null) {
      const i = S.teams.indexOf(""); if (i < 0 || !isTeam(d.pt) || S.teams.includes(d.pt)) { if (wasStale) render(); return; }
      S.teams[i] = d.pt; track("select_content", { content_type: "trade_team", item_id: d.pt });
      focus = ["[data-pt]", `[data-list="${d.pt}"] [data-mv]`, `[data-team-i="${i}"]`];
    } else if (d.sort != null) {
      const [t, k] = d.sort.split(":"), cur = ui.sort[t] || "cap";
      ui.sort[t] = k === "cap" ? (cur === "cap" ? "cap-asc" : "cap") : k;
      root.querySelectorAll(`[data-list="${t}"]`).forEach((x) => (x.scrollTop = 0));
      focus = [`[data-sort="${d.sort}"]`];
    } else if (d.jump != null) {
      const v = root.querySelector("#ts-verdict");
      if (v) { v.scrollIntoView({ block: "start" }); v.focus({ preventScroll: true }); }
      return;
    } else if (d.add3 != null) { S.teams.push(""); focus = ["[data-pt]", '[data-team-i="2"]']; }
    else if (d.drop3 != null) {
      const gone = S.teams[2]; S.teams = S.teams.slice(0, 2); if (gone) delete S.modes[gone];
      // its own pieces are dropped; pieces headed to it go to the other remaining team (dropped if there isn't one). Either
      // can flip the verdict, so a notice says what changed (plain text: render() escapes it)
      const pp = (n) => n + (/s$/.test(n) ? "'" : "'s");
      const and = (L) => (L.length < 2 ? L.join("") : L.slice(0, -1).join(", ") + " and " + L[L.length - 1]);
      const lbl = (m) => (m.k === "p" ? byId[m.id].n : m.k === "r" ? `the rights to ${RIGHTS[m.id].n}` : `${pp(nick(m.from))} ${pickName(m.y, m.rd, m.o, m.from)}`);
      const dropped = [], sent = [];
      S.moves = S.moves.map((m) => {
        if (gone && m.from === gone) { dropped.push(lbl(m)); return null; }
        if (!gone || m.to !== gone) return m;
        const to = S.teams.find((t) => t && t !== m.from);
        if (!to) { dropped.push(lbl(m)); return null; }
        sent.push(`${lbl(m)} now goes to the ${nick(to)}${m.r ? ` (still ${m.r}% retained by the ${nick(m.from)})` : ""}`);
        return { ...m, to };
      }).filter(Boolean);
      if (dropped.length || sent.length) notice = `Removed the ${nick(gone)}: ` + [dropped.length ? `${and(dropped)} ${dropped.length === 1 ? "was" : "were"} taken out of the trade` : "", ...sent].filter(Boolean).join("; ") + ".";
      focus = ["[data-add3]", '[data-team-i="1"]'];
    } else if (d.dismiss != null) { notice = ""; focus = ['[data-team-i="0"]']; }
    else if (d.reset != null) { S = { teams: pre ? [pre, ""] : ["", ""], moves: [], modes: {} }; notice = ""; focus = ["[data-pt]", `[data-team-i="${pre ? 1 : 0}"]`]; }
    else if (d.example != null) { S = example(); notice = ""; focus = ["[data-copy]"]; }
    else if (d.copy != null) {
      const url = shareURL();
      let btn = b;
      if (wasStale) { render(["[data-copy]"]); btn = root.querySelector("[data-copy]") || b; }
      try { await navigator.clipboard.writeText(url); btn.textContent = "Link copied ✓"; } catch { prompt("Copy this link", url); }
      track("share", { method: "copy", content_type: "trade", item_id: "trade-simulator" });
      return;
    } else if (d.native != null) {
      if (wasStale) render(["[data-native]"]);
      navigator.share({ title: "NHL Trade Simulator", text: "Does this trade work under the cap?", url: shareURL() })
        .then(() => track("share", { method: "native", content_type: "trade", item_id: "trade-simulator" })).catch(() => {});
      return;
    } else { if (wasStale) render(); return; }
    render(focus, said);
  });
  // example: the two highest-value skaters on two teams with room, straight swap
  function example() {
    const a = isTeam(S.teams[0]) ? S.teams[0] : "VAN";
    const b = CODES.filter((t) => t !== a).sort((x, y) => TEAMS[y].pay - TEAMS[x].pay).find((t) => C.upper - TEAMS[t].pay > 3e6) || CODES.find((t) => t !== a);
    const pickP = (t) => (roster[t] || []).filter((p) => p.st === "NHL" && p.w && p.sh > 2e6 && p.sh < 6e6).sort((x, y) => value(y, 0) - value(x, 0))[0];
    const pa = pickP(a), pb = pickP(b), moves = [];
    if (pa) moves.push({ k: "p", id: pa.i, from: a, to: b, r: 0 });
    if (pb) moves.push({ k: "p", id: pb.i, from: b, to: a, r: 0 });
    const k = TEAMS[a].picks.find((x) => x[0] === 2028 && x[1] === 2 && x[2] === a);
    if (k) moves.push({ k: "k", y: k[0], rd: k[1], o: k[2], from: a, to: b });
    return { teams: [a, b], moves, modes: {} };
  }
  // ---------- the team model (hockey-value-v2): load after the first paint, then grade again
  function setMode(t, cls) {
    if (cls && MD && cls !== MD.teams[t].auto) S.modes[t] = cls; else delete S.modes[t];
    if (E) { for (const k of Object.keys(E.override)) delete E.override[k]; Object.assign(E.override, S.modes); }
  }
  function loadDetail() {
    if (detLoading) return;
    detLoading = fetch("/hockey/trade-simulator/detail.json?v=" + encodeURIComponent(V2.build)).then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((d) => { DET = d; }).catch(() => { DET = false; detLoading = null; }).finally(() => render());
  }
  render();
  reveal();
  if (V2) {
    try {
      const r = await fetch("/hockey/trade-simulator/model.json?v=" + encodeURIComponent(V2.build));
      if (r.ok) MD = await r.json();
    } catch {}
    if (MD) {
      const picks = {};
      for (const [k, x] of Object.entries(D.pv || {})) picks[k] = { v: x[0], ps: (MD.picks[k] || {}).ps || [], dvp: (MD.picks[k] || {}).dvp };
      try { E = HV2(MD, { players: D.players, teams: TEAMS, picks, rights: D.rights }, TODAY); } catch (e) { console.warn("trade model", e); E = null; }
      for (const t of Object.keys(S.modes)) if (!MD.teams[t] || S.modes[t] === MD.teams[t].auto) delete S.modes[t];
      if (E) Object.assign(E.override, S.modes);
      render(null);
    }
  }
});
