// NBA trade rules (2023 CBA, 2026-27) for the Trade Machine (/trade-machine/).
// A line-for-line port of tools/nba_trade_rules.py (the reference; its docstring explains every rule). Both run the same
// test vectors (tools/nba_trade_rules_vectors.json) through tools/test_nba_trade_rules.py. Change one, change both.
// No DOM; loaded before nba-trade.js (window.NBARules) and by node for the tests (module.exports).
(function (root) {
  const AGG_DAYS = 60, FA_DAYS = 90;
  const day = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
  const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
  const days = (a, b) => Math.round((day(a) - day(b)) / 864e5);

  function expanded(out, figs) {
    const add = figs.tpe_add, buf = figs.buf;
    if (out <= 0) return 0;
    return Math.max(Math.min(2 * out + buf, out + add), Math.floor((125 * out) / 100) + buf);
  }
  const limitFor = (out, tier, figs) => (tier === "below1" ? expanded(out, figs) : out);

  function fits(incoming, groups, capOf) {
    const caps = groups.map(capOf), inc = incoming.slice().sort((a, b) => b - a);
    if (!inc.length) return true;
    if (!caps.length) return false;
    const load = caps.map(() => 0);
    function go(i) {
      if (i === inc.length) return true;
      const seen = new Set();
      for (let j = 0; j < caps.length; j++) {
        const k = load[j] + ":" + caps[j];
        if (seen.has(k)) continue;
        seen.add(k);
        if (load[j] + inc[i] <= caps[j]) {
          load[j] += inc[i];
          if (go(i + 1)) return true;
          load[j] -= inc[i];
        }
      }
      return false;
    }
    return go(0);
  }
  // set partitions, same order as the Python generator
  function* partitions(items) {
    if (!items.length) { yield []; return; }
    const [first, ...rest] = items;
    for (const p of partitions(rest)) {
      yield [[first], ...p];
      for (let i = 0; i < p.length; i++) yield [...p.slice(0, i), [first, ...p[i]], ...p.slice(i + 1)];
    }
  }
  function matching(incoming, outgoing, tier, figs) {
    const cap = (g) => limitFor(g.reduce((s, o) => s + o[0], 0), tier, figs);
    if (fits(incoming, outgoing.map((o) => [o]), cap)) return [true, false];
    if (tier === "above2" || outgoing.length < 2) return [false, false];
    if (outgoing.length > 8) {
      const pool = outgoing.filter((o) => !o[1]);
      const groups = (pool.length ? [pool] : []).concat(outgoing.filter((o) => o[1]).map((o) => [o]));
      const ok = fits(incoming, groups, cap);
      return [ok, ok];
    }
    for (const p of partitions(outgoing.slice())) {
      if (p.every((g) => g.length === 1)) continue;
      if (p.some((g) => g.length > 1 && g.some((o) => o[1]))) continue;
      if (fits(incoming, p, cap)) return [true, true];
    }
    return [false, false];
  }
  function tierOf(pay, figs) {
    if (pay <= figs.cap + figs.buf) return "room";
    if (pay <= figs.apron1) return "below1";
    if (pay <= figs.apron2) return "above1";
    return "above2";
  }

  function recent(m, today, figs) {
    const a = m.acq;
    if (!a || days(today, a) >= AGG_DAYS) return false;
    const dl = figs.deadline;
    if (dl && a <= figs.agg_open && today >= iso(day(dl) - 864e5)) return false;
    return true;
  }
  function evaluate(trade, figs) {
    const today = trade.today, T = trade.teams, R = {};
    for (const [t, x] of Object.entries(T)) {
      R[t] = { before: x.pay, after: x.pay, in: 0, out: 0, inm: 0, outs: [], ins_m: [], std: x.std, tw: x.tw, cash_out: 0, cash_in: 0, checks: [],
        agg: false, hard_new: null, tier: null, limit: null, moved: false, firsts: (x.firsts || []).map((f) => f.slice()), picks_out: [], n_out: 0, n_in: 0, min_out: 0 };
    }
    for (const m of trade.moves) {
      const F = R[m.from], G = R[m.to];
      F.moved = G.moved = true;
      if (m.k === "p") {
        const s = m.tw ? 0 : m.sal;
        F.after -= s; G.after += s; F.out += s; G.in += s;
        F.n_out += 1; G.n_in += 1; F.min_out += m.min ? 1 : 0;
        if (m.tw) { F.tw -= 1; G.tw += 1; } else { F.std -= 1; G.std += 1; }
        if (s) {
          F.outs.push([s, recent(m, today, figs)]);
          if (!(m.min && (m.yrs || 1) <= 2)) { G.ins_m.push(s); G.inm += s; }
        }
        if (m.fa) {
          const open = iso(Math.max(day(figs.fa_open), day(m.fa) + FA_DAYS * 864e5));
          if (today < open) F.checks.push({ s: m.fa_q ? "warn" : "fail", c: "FA_WAIT", id: m.id, until: open });
        }
      } else if (m.k === "k") {
        F.picks_out.push(m);
        if (m.rd === 1) {
          F.firsts = F.firsts.filter((f) => !(f[0] === m.y && f[1] === m.o));
          G.firsts.push([m.y, m.o, m.prot ? 1 : 0]);
        }
      } else if (m.k === "c") { F.cash_out += m.amt; G.cash_in += m.amt; }
    }
    const deadline = figs.deadline;
    for (const [t, X] of Object.entries(R)) {
      if (!X.moved) continue;
      const x = T[t], C = X.checks, pay = X.after, before = X.before;
      const tier = tierOf(pay, figs);
      X.tier = tier;
      if (deadline && today > deadline) C.unshift({ s: "fail", c: "DEADLINE", date: deadline });
      if (X.inm === 0) C.push({ s: "pass", c: X.in === 0 ? "SAL_NONE" : "SAL_MIN" });
      else if (tier === "room") C.push({ s: "pass", c: "SAL_ROOM", room: figs.cap - pay });
      else {
        const [ok, agg] = matching(X.ins_m, X.outs, tier, figs);
        const out = X.outs.reduce((s, o) => s + o[0], 0);
        X.limit = limitFor(out, tier, figs);
        X.agg = agg;
        if (ok) {
          C.push({ s: "pass", c: "SAL_MATCH", tier, inm: X.inm, out, limit: X.limit });
          if (agg) { X.hard_new = "apron2"; C.push({ s: "info", c: "HARD_AGG", level: figs.apron2 }); }
          if (tier === "below1" && X.inm > out) { X.hard_new = "apron1"; C.push({ s: "info", c: "HARD_EXP", level: figs.apron1 }); }
        } else if (tier === "above2" && X.outs.length > 1 && matching(X.ins_m, X.outs, "above1", figs)[0]) {
          C.push({ s: "fail", c: "AGG_2ND", after: pay, apron2: figs.apron2 });
        } else {
          C.push({ s: "fail", c: X.outs.length ? "SAL_FAIL" : "SAL_FAIL_NONE", tier, inm: X.inm, out, limit: X.limit, recent: X.outs.filter((o) => o[1]).length });
        }
      }
      if (X.cash_out) {
        if (before > figs.apron2 || pay > figs.apron2) C.push({ s: "fail", c: "CASH_2ND" });
        else {
          if (X.hard_new !== "apron1") X.hard_new = "apron2";
          C.push({ s: "info", c: "HARD_CASH", level: figs.apron2 });
        }
        const used = x.cash_out;
        if (X.cash_out + (used || 0) > figs.cash_max) C.push({ s: "fail", c: "CASH_MAX", amt: X.cash_out, max: figs.cash_max, used: used == null ? null : used });
        else if (used == null) C.push({ s: "info", c: "CASH_LEFT", max: figs.cash_max });
      }
      if (X.cash_in) {
        if (X.cash_in + (x.cash_in || 0) > figs.cash_max) C.push({ s: "fail", c: "CASH_IN_MAX", amt: X.cash_in, max: figs.cash_max, used: x.cash_in == null ? null : x.cash_in });
        else if (x.cash_in == null) C.push({ s: "info", c: "CASH_IN_LEFT", max: figs.cash_max });
      }
      const window = today >= figs.fa_open && (!deadline || today <= deadline);
      if (!window && X.n_out >= 3 && X.n_in < X.n_out && X.min_out > 1) C.push({ s: "fail", c: "MIN_AGG", n: X.min_out });
      const lv = { apron1: figs.apron1, apron2: figs.apron2 };
      for (const h of [x.hard, X.hard_new]) {
        if (h && pay > lv[h]) { C.push({ s: "fail", c: "HARD_OVER", which: h, level: lv[h], after: pay, old: h === x.hard }); break; }
      }
      for (const m of X.picks_out) {
        if (m.rd === 1 && m.y === figs.frozen_year && m.o === t && (before > figs.apron2 || pay > figs.apron2)) C.push({ s: "fail", c: "FROZEN", y: m.y });
      }
      const sent = new Set(X.picks_out.filter((m) => m.rd === 1).map((m) => m.y));
      if (sent.size) {
        const have = {};
        for (const f of X.firsts) have[f[0]] = (have[f[0]] || 0) + 1;
        const y0 = +today.slice(0, 4) + (today.slice(5) > "06-30" ? 1 : 0);
        for (let y = y0; y < figs.frozen_year; y++) {
          if ((sent.has(y) || sent.has(y + 1)) && !have[y] && !have[y + 1]) {
            const prot = X.picks_out.some((m) => m.rd === 1 && (m.y === y || m.y === y + 1) && m.prot);
            C.push({ s: prot ? "warn" : "fail", c: "STEPIEN", y });
            break;
          }
        }
      }
      if (X.std > figs.roster_max && X.std > x.std) C.push({ s: "warn", c: "ROSTER_MAX", n: X.std, cut: X.std - Math.max(figs.roster_max, x.std) });
      else if (X.std < figs.roster_min && X.std < x.std) C.push({ s: "warn", c: "ROSTER_MIN", n: X.std });
      else C.push({ s: "pass", c: "ROSTER_OK", n: X.std });
      if (X.tw > figs.tw_max && X.tw > x.tw) C.push({ s: "warn", c: "TW_MAX", n: X.tw });
      if (before <= figs.tax && figs.tax < pay) C.push({ s: "info", c: "TAX_IN", over: pay - figs.tax });
      else if (pay <= figs.tax && figs.tax < before) C.push({ s: "info", c: "TAX_OUT", under: figs.tax - pay });
      for (const k of ["outs", "ins_m", "picks_out", "firsts", "n_out", "n_in", "min_out"]) delete X[k];
    }
    return R;
  }
  function summary(R) {
    const cs = Object.values(R).flatMap((X) => X.checks);
    return { ok: !cs.some((c) => c.s === "fail"), warn: cs.some((c) => c.s === "warn") };
  }
  const API = { evaluate, summary, expanded, matching, tierOf, limitFor };
  if (typeof module === "object" && module.exports) module.exports = API;
  else root.NBARules = API;
})(typeof window !== "undefined" ? window : globalThis);
