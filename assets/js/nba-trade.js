// NBA Trade Machine (/trade-machine/ and /trade-machine/<team>/). Reads data/nba_trade.json (tools/page_nba_trade_machine.py).
// Rule checks: NBARules (assets/js/nba-trade-rules.js, a tested port of tools/nba_trade_rules.py) returns codes and numbers;
// this file turns them into plain English. Layout and interaction follow the NHL Trade Simulator (hockey-trade.js).
// Teams are plural everywhere ("the Celtics would be..."). No team logos or headshots: team colour swatches.
document.addEventListener("DOMContentLoaded", async () => {
  const { data, $, esc, track, reveal, newsletter, SUB } = SS;
  if (new URLSearchParams(location.search).get("t") && !document.querySelector('meta[name="robots"]')) document.head.append(Object.assign(document.createElement("meta"), { name: "robots", content: "noindex" }));
  const sub = $("#sub-page"); if (sub && SUB) sub.href = SUB;
  const nl = $("#nl-page"); if (nl) newsletter(nl);
  const root = $("#sim"); if (!root || !window.NBARules) return;
  const loading = root.querySelector(".ts-loading"); if (loading) loading.hidden = false;
  let D;
  for (;;) {
    try { D = await data("nba_trade"); if (!D || !D.teams || !D.players) throw new Error("bad data"); break; }
    catch {
      root.innerHTML = `<div class="ts-loading ts-loadfail" role="alert"><p>Couldn't load the contract data. Check your connection and reload. ${root.dataset.team ? "This team's full cap sheet is below." : "Every team's cap sheet is below."}</p><button class="ts-btn" type="button" data-retry>Retry</button></div>`;
      const btn = root.querySelector("[data-retry]");
      await new Promise((res) => btn.addEventListener("click", res, { once: true }));
      root.innerHTML = `<div class="ts-loading muted" role="status">Loading every NBA contract…</div>`;
    }
  }
  const RULES = window.NBARules;
  const C = D.cap, TEAMS = D.teams, CODES = Object.keys(TEAMS).sort((a, b) => TEAMS[a].n.localeCompare(TEAMS[b].n));
  const ALL = ["ATL", "BOS", "BKN", "CHA", "CHI", "CLE", "DAL", "DEN", "DET", "GSW", "HOU", "IND", "LAC", "LAL", "MEM", "MIA", "MIL", "MIN", "NOP", "NYK", "OKC", "ORL", "PHI", "PHX", "POR", "SAC", "SAS", "TOR", "UTA", "WAS"];
  const MAIN = "/trade-machine/";
  const STUB = !!(D.vmeta && D.vmeta.stub);
  const byId = Object.fromEntries(D.players.map((p) => [p.i, p]));
  const roster = {}; D.players.forEach((p) => (roster[p.t] ||= []).push(p));
  const RD = ["", "1st", "2nd"];

  // ---------- helpers (same money formats as the hockey simulator and the generator)
  const M = (v, d = 2) => {
    const a = Math.abs(v), z = +(a / 1e6).toFixed(d) === 0;
    if (a >= 500 && z) return (v < 0 ? "−" : "") + "$" + Math.round(a / 1e3) + "K";
    return (v < 0 && !z ? "−" : "") + "$" + (a / 1e6).toFixed(d) + "M";
  };
  const SV = (v) => (v > 0.05e6 ? "+" : v < -0.05e6 ? "−" : "") + "$" + (Math.abs(v) / 1e6).toFixed(1) + "M";
  const M1 = (v) => (v < 0 ? "−" : "") + "$" + (Math.abs(v) / 1e6).toFixed(Math.abs(v) >= 9.95e6 ? 0 : 1) + "M";
  const SR = (lo, hi) => `${lo > 0 ? "+" : ""}${M1(lo)} to ${hi > 0 ? "+" : ""}${M1(hi)}`;
  const nick = (t) => TEAMS[t].nick;
  const the = (t) => "the " + TEAMS[t].nick, The = (t) => "The " + TEAMS[t].nick;
  const poss = (n) => esc(n) + (/s$/.test(n) ? "'" : "'s");
  const sw = (t, cls = "ts-swb") => `<span class="${cls}" style="background:${TEAMS[t].c}" aria-hidden="true"></span>`;
  const day = (iso) => new Date(iso + "T12:00:00");
  const TODAY = new Date(); TODAY.setHours(12, 0, 0, 0);
  const TODAY_ISO = `${TODAY.getFullYear()}-${String(TODAY.getMonth() + 1).padStart(2, "0")}-${String(TODAY.getDate()).padStart(2, "0")}`;
  const fmtD = (iso) => day(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const pickKey = (y, r, o) => `${y}.${r}.${o}`;
  const pickName = (y, r, o, from) => (isSwap(o) ? `${y} ${RD[r]}-round swap rights (with ${isTeam(swapOf(o)) ? nick(swapOf(o)) : swapOf(o)})` : `${y} ${RD[r]}-round pick${o === from ? "" : ` (from ${isTeam(o) ? nick(o) : o})`}`);
  const own = (o, k) => typeof k === "string" && Object.hasOwn(o, k);
  const isTeam = (t) => own(TEAMS, t);
  const pickOf = (t, y, r, o) => TEAMS[t].picks.find((k) => k[0] === y && k[1] === r && k[2] === o);
  // values: rest-of-contract value (worth minus pay, today's cap dollars) and its 80% range; picks [v, lo, hi, slot]
  const value = (p) => (p.v == null ? null : p.v);
  const pickV = (y, r, o) => { const x = D.pv && D.pv[`${y}-${r}-${o}`]; return x ? { v: x[0], lo: x[1], hi: x[2], how: x[3] || "" } : null; };
  // swap rights travel as picks whose "orig" is "<TEAM>s" (never a team code, so the rules don't count them as owned picks)
  const isSwap = (o) => typeof o === "string" && o.length === 4 && o.endsWith("s");
  const swapOf = (o) => o.slice(0, 3);
  const BAND = (lo, hi) => `80% range ${SR(lo, hi)}`;
  const Z80 = 1.2816, sdOf = (lo, hi) => Math.max(0, hi - lo) / (2 * Z80);
  const crosses = (rg) => rg && rg[0] < 0 && rg[1] > 0;
  const QL = ["Uncertain", "Some doubt", "Solid"];
  const dot = (q) => `<i class="ts-dot q${q}" aria-hidden="true"></i>`;
  const stubTag = STUB ? `<span class="ts-stub" title="Placeholder value: the value model isn't finished">stub</span>` : "";
  const gradeOf = (net) => (D.grade.find(([, lo]) => net >= lo) || ["F"])[0];
  const estTip = (p) => p.why || "Not publicly reported: an estimate";
  const SY = 2026;
  const OPT = { PO: "player option", TO: "team option", ETO: "early termination option" };
  // apron status of a team salary
  const tier = (pay) => (pay <= C.cap ? ["t-room", "Under the cap"] : pay <= C.tax ? ["t-cap", "Over the cap"] : pay <= C.apron1 ? ["t-tax", "Taxpayer"] : pay <= C.apron2 ? ["t-a1", "Over 1st apron"] : ["t-a2", "Over 2nd apron"]);
  const tierChip = (pay) => { const [c, l] = tier(pay); return `<span class="ts-tier ${c}">${l}</span>`; };

  // ---------- state { teams: [TRI|""...], moves: [{k:"p", id, from, to} | {k:"k", y, rd, o, from, to} | {k:"c", from, to, amt}] }
  let S = { teams: ["", ""], moves: [] }, notice = "";
  const pre = isTeam(root.dataset.team) ? root.dataset.team : "";
  if (pre) S.teams = [pre, ""];
  const q = new URLSearchParams(location.search);
  if (isTeam(q.get("team"))) S.teams = [q.get("team"), ""];
  const HS = "ssNbaTrade", saved = history.state && history.state[HS];
  // URL format: ?t=1~BOS.LAL~Pjayson-tatum.LAL~K2027.1.BOS.BOS.LAL~CBOS.LAL.150 (cash in $10K)
  function encode() {
    const parts = ["1", S.teams.filter(Boolean).join(".")];
    S.moves.forEach((m) => parts.push(m.k === "p" ? `P${m.id}.${m.to}` : m.k === "c" ? `C${m.from}.${m.to}.${Math.round(m.amt / 1e4)}` : `K${m.y}.${m.rd}.${m.o}.${m.from}.${m.to}`));
    return parts.join("~");
  }
  function decode(s) {
    try {
      const all = String(s).split("~");
      if (all.shift() !== "1") return null;
      const [tm, ...rest] = all;
      const teams = [...new Set(tm.split(".").filter(isTeam))].slice(0, 3);
      if (teams.length < 2) return null;
      const moves = [], seenP = new Set(), seenK = new Set(), seenC = new Set();
      let bad = 0;
      for (const x of rest) {
        if (!x) continue;
        const f = x.slice(1).split(".");
        if (x[0] === "P") {
          const p = own(byId, f[0]) ? byId[f[0]] : null;
          if (!p || seenP.has(p.i) || !teams.includes(p.t) || !teams.includes(f[1]) || f[1] === p.t) { bad++; continue; }
          seenP.add(p.i); moves.push({ k: "p", id: p.i, from: p.t, to: f[1] });
        } else if (x[0] === "K") {
          const [y, rd, o, from, to] = [+f[0], +f[1], f[2], f[3], f[4]], key = pickKey(y, rd, o);
          if (!teams.includes(from) || !teams.includes(to) || from === to || seenK.has(key) || !pickOf(from, y, rd, o)) { bad++; continue; }
          seenK.add(key); moves.push({ k: "k", y, rd, o, from, to });
        } else if (x[0] === "C") {
          const [from, to, amt] = [f[0], f[1], Math.round(+f[2]) * 1e4];
          if (!teams.includes(from) || !teams.includes(to) || from === to || seenC.has(from) || !(amt > 0) || amt > C.cash_max) { bad++; continue; }
          seenC.add(from); moves.push({ k: "c", from, to, amt });
        } else bad++;
      }
      return { S: { teams, moves }, bad };
    } catch { return null; }
  }
  if (saved) {
    const d = saved.ts && decode(saved.ts);
    if (d) S = d.S;
    else if (Array.isArray(saved.tt)) {
      const tt = saved.tt.slice(0, 3).map((t, i, a) => (isTeam(t) && a.indexOf(t) === i ? t : ""));
      while (tt.length < 2) tt.push("");
      S = { teams: tt, moves: [] };
    }
  } else if (q.get("t")) {
    const d = decode(q.get("t"));
    if (d) {
      S = d.S;
      if (d.bad) notice = `${d.bad === 1 ? "1 piece" : `${d.bad} pieces`} of this shared trade ${d.bad === 1 ? "is" : "are"} no longer valid (a player moved, a pick was used or the data was updated), so ${d.bad === 1 ? "it's" : "they're"} left out below.`;
    } else notice = "This shared trade couldn't be loaded: its teams, players or picks are no longer valid, or the link is incomplete.";
  }
  const shareURL = () => location.origin + MAIN + "?t=" + encode();
  let synced = false;
  function sync() {
    if (!synced) { synced = true; return; }
    const st = { ts: S.teams.filter(Boolean).length >= 2 ? encode() : "", tt: S.teams.slice() };
    const u = new URLSearchParams(location.search);
    let url = location.href;
    if (u.has("t")) {
      const d = decode(u.get("t"));
      const keep = S; let same = false;
      if (d) { S = d.S; same = encode() === st.ts; S = keep; }
      if (!same) { u.delete("t"); const qs = u.toString(); url = location.pathname + (qs ? "?" + qs : "") + location.hash; }
    }
    try { history.replaceState({ ...(history.state || {}), [HS]: st }, "", url); } catch {}
  }
  window.addEventListener("hashchange", () => {
    const st = { ts: S.teams.filter(Boolean).length >= 2 ? encode() : "", tt: S.teams.slice() };
    try { history.replaceState({ ...(history.state || {}), [HS]: st }, ""); } catch {}
  });

  // ---------- evaluation: the rules engine gives codes; values and text are added here
  function evaluate() {
    const teams = S.teams.filter(Boolean), R = {};
    const input = { today: TODAY_ISO, teams: {}, moves: [] };
    for (const t of teams) {
      const X = TEAMS[t];
      input.teams[t] = { pay: X.pay, std: X.std, tw: X.tw, hard: X.hard || null, cash_out: X.cash_out ?? null, cash_in: X.cash_in ?? null,
        firsts: X.picks.filter((k) => k[1] === 1).map((k) => [k[0], k[2], k[3] ? 1 : 0]) };
      R[t] = { ins: [], outs: [], notes: [], vin: 0, vout: 0, nIn: 0, nOut: 0, ungraded: [], vr: 0, cin: 0, cout: 0 };
    }
    const book = (F, T, v, sd) => { T.vin += v; F.vout += v; T.nIn++; F.nOut++; T.vr += sd * sd; F.vr += sd * sd; };
    for (const m of S.moves) {
      const F = R[m.from], T = R[m.to]; if (!F || !T) continue;
      if (m.k === "c") {
        input.moves.push({ k: "c", from: m.from, to: m.to, amt: m.amt });
        F.outs.push({ lbl: `${M(m.amt)} cash`, cash: m.amt }); T.ins.push({ lbl: `${M(m.amt)} cash`, cash: m.amt });
        F.cout += m.amt; T.cin += m.amt;
        continue;
      }
      if (m.k === "k") {
        const k = pickOf(m.from, m.y, m.rd, m.o) || [m.y, m.rd, m.o, ""];
        if (!isSwap(m.o)) input.moves.push({ k: "k", y: m.y, rd: m.rd, o: m.o, from: m.from, to: m.to, prot: k[3] || "" });
        const lbl = pickName(m.y, m.rd, m.o, m.from);
        F.outs.push({ lbl, pick: 1 }); T.ins.push({ lbl, pick: 1 });
        const pv = pickV(m.y, m.rd, m.o);
        if (pv) book(F, T, pv.v, sdOf(pv.lo, pv.hi));
        else { F.ungraded.push(`the ${lbl} they trade away`); T.ungraded.push(`the ${lbl} they get`); }
        if (k[3] && !isSwap(m.o)) T.notes.push({ s: "info", t: `The ${esc(lbl)}: ${esc(k[3])}${pv && pv.how ? ` (valued as ${esc(pv.how)})` : ""}.` });
        continue;
      }
      const p = byId[m.id];
      input.moves.push({ k: "p", id: p.i, from: m.from, to: m.to, sal: p.cc, tw: p.tw ? 1 : 0, min: p.min ? 1 : 0, yrs: p.yrs || 1, acq: p.acq || null, fa: p.fa || null, fa_q: 1 });
      F.outs.push({ p }); T.ins.push({ p, from: m.from });
      const v = value(p);
      if (v == null) { F.ungraded.push(`${p.n} (no value in this build)`); T.ungraded.push(`${p.n} (no value in this build)`); }
      else book(F, T, v, p.b ? sdOf(p.b[0], p.b[1]) : 0);
      if (p.cf && !p.tw) T.notes.push({ s: "info", t: `${poss(p.n)} salary ${p.cf === "d" ? "is derived from the reported total and length" : "isn't publicly reported, so it's an estimate"} (${M(p.cc)}), so the salary check is approximate.`, d: p.cf === "d" ? "Marked derived" : "Marked est." });
      if (p.cc !== p.s && !p.tw) T.notes.push({ s: "info", t: `${esc(p.n)} is on a one-year minimum deal: he counts ${M(p.cc)} against the cap (the 2-year minimum), not his ${M(p.s)} salary.` });
    }
    const RR = RULES.evaluate(input, C);
    for (const t of teams) {
      const X = R[t], r = RR[t];
      X.b = { pay: TEAMS[t].pay, std: TEAMS[t].std, tw: TEAMS[t].tw };
      X.a = r ? { pay: r.after, std: r.std, tw: r.tw } : X.b;
      X.r = r;
      X.checks = r ? r.checks.map((c) => checkText(t, c, r)).concat(X.notes) : [];
      // order: fails first within the rules output is kept; estimated-salary notes last
      X.net = X.vin - X.vout;
      X.graded = X.nIn + X.nOut > 0;
      X.grade = X.graded ? gradeOf(Math.round(X.net / 1e5) * 1e5) : null;
      X.sd = Math.sqrt(X.vr); X.lo = X.net - Z80 * X.sd; X.hi = X.net + Z80 * X.sd;
      X.lowc = X.graded && Math.abs("ABCDF".indexOf(gradeOf(X.lo)) - "ABCDF".indexOf(gradeOf(X.hi))) >= 2;
      X.fail = X.checks.some((c) => c.s === "fail"); X.warn = X.checks.some((c) => c.s === "warn");
    }
    return R;
  }
  const TIER_WHY = {
    below1: "over the cap but under the 1st apron after the trade, so up to 200% + $250K back",
    above1: "over the 1st apron after the trade, so no more than 100% of what they send out",
    above2: "over the 2nd apron after the trade, so 100%, with one outgoing salary per incoming player",
  };
  const APRON = { apron1: "1st", apron2: "2nd" };
  function checkText(t, c, r) {
    const N = The(t), n = the(t);
    const o = { s: c.s };
    switch (c.c) {
      case "DEADLINE": o.t = `Not allowed right now: the trade deadline passed on ${fmtD(c.date)}. Teams can't trade again until the season is over.`; o.d = "NBA trade deadline"; break;
      case "SAL_NONE": o.t = `No salary coming in, so no matching needed (${M(r.after)} after the trade).`; break;
      case "SAL_MIN": o.t = `Only minimum contracts coming in: they fit the minimum-player exception, so no matching needed.`; o.d = "CBA VII 6(c)"; break;
      case "SAL_ROOM": o.t = c.room >= 0 ? `Fits under the cap: <b>${M(c.room)}</b> of room left after the trade.` : `Fits under the cap with the $250K allowance (${M(-c.room)} over the ${M(C.cap, 1)} cap).`; o.d = "CBA VII 6(j)(1)(v)"; break;
      case "SAL_MATCH": o.t = `Salary matches: <b>${M(c.inm)}</b> in for ${M(c.out)} out. They'd be ${TIER_WHY[c.tier]} (up to ${M(c.limit)}).`; o.d = "CBA VII 6(j)"; break;
      case "SAL_FAIL": o.t = `Salary doesn't match: ${n} would take in <b>${M(c.inm)}</b> for ${M(c.out)} out. They'd be ${TIER_WHY[c.tier]}: the most they can take back is <b>${M(c.limit)}</b>.${c.recent ? ` ${c.recent === 1 ? "One player" : c.recent + " players"} they send came in a trade in the past two months and can't be combined with other salaries yet.` : ""} They'd need to send out more salary or take back less.`; o.d = "CBA VII 6(j)"; break;
      case "SAL_FAIL_NONE": o.t = `${N} would take in <b>${M(c.inm)}</b> without sending salary out, and they'd be ${M(r.after - C.cap)} over the cap. They'd need to send salary back, or use a trade exception they already hold (not tracked here).`; o.d = "CBA VII 6(j)"; break;
      case "AGG_2ND": o.t = `${N} would be over the 2nd apron (${M(c.after)}) and need to combine salaries to bring this in. Above the 2nd apron each incoming player needs one outgoing salary at least as big.`; o.d = "CBA VII 2(e)(4), no aggregation"; break;
      case "HARD_AGG": o.t = `Combining salaries hard-caps ${n} at the 2nd apron (${M(c.level, 1)}) for the rest of the season.`; o.d = "CBA VII 2(e)(4)"; break;
      case "HARD_EXP": o.t = `Taking back more salary than they send out hard-caps ${n} at the 1st apron (${M(c.level, 1)}) for the rest of the season.`; o.d = "CBA VII 2(e)(4)"; break;
      case "HARD_CASH": o.t = `Sending cash hard-caps ${n} at the 2nd apron (${M(c.level, 1)}) for the rest of the season.`; o.d = "CBA VII 2(e)(4)"; break;
      case "HARD_OVER": o.t = c.old ? `${N} are hard-capped at the ${APRON[c.which]} apron this season (from an earlier move, such as using the mid-level exception), and this would put them <b>${M(c.after - c.level)} over</b> it.` : `This trade hard-caps ${n} at the ${APRON[c.which]} apron, and it would leave them <b>${M(c.after - c.level)} over</b> it.`; o.d = "Hard cap"; break;
      case "CASH_2ND": o.t = `Teams over the 2nd apron can't send cash in a trade.`; o.d = "CBA VII 2(e)(4)"; break;
      case "CASH_MAX": o.t = `${M(c.amt)} is more than the ${M(c.max)} a team can send in trades this season${c.used ? ` (they've sent ${M(c.used)} already)` : ""}.`; o.d = "CBA VII 8(a)"; break;
      case "CASH_LEFT": o.t = `Teams can send up to ${M(c.max)} in trades a season. Cash ${n} have already sent this season isn't tracked here.`; o.d = "CBA VII 8(a)"; break;
      case "CASH_IN_MAX": o.t = `That's more than the ${M(c.max)} a team can receive in trades this season${c.used ? ` (they've received ${M(c.used)} already)` : ""}.`; o.d = "CBA VII 8(a)"; break;
      case "CASH_IN_LEFT": o.t = `Teams can receive up to ${M(c.max)} in trades a season. Cash ${n} have already received isn't tracked here.`; o.d = "CBA VII 8(a)"; break;
      case "MIN_AGG": o.t = `Before December 15 (and after the deadline), a team sending three or more players for fewer back can include only one minimum-salary player. This trade has ${c.n}.`; o.d = "CBA VII 6(j)(4)"; break;
      case "FROZEN": o.t = `Over the 2nd apron, ${n} can't trade their own ${c.y} first-round pick (seven drafts out).`; o.d = "CBA VII 2(e)(2)"; break;
      case "STEPIEN": o.t = `${N} would have no first-round pick in ${c.y} or ${c.y + 1}. Teams can't go two straight future drafts without a 1st${c.s === "warn" ? ", so this only works if the pick's protection keeps it from conveying in one of those years" : ""}.`; o.d = "Stepien rule"; break;
      case "ROSTER_MAX": o.t = `Roster move needed: ${c.n} standard contracts (max ${C.roster_max}). They'd waive ${c.cut === 1 ? "a player" : c.cut + " players"} first.`; o.d = "CBA XXIX"; break;
      case "ROSTER_MIN": o.t = `Roster move needed: ${c.n} standard contracts (minimum ${C.roster_min}). They'd sign a player within two weeks.`; o.d = "CBA XXIX"; break;
      case "ROSTER_OK": o.t = `${c.n} of ${C.roster_max} roster spots.`; break;
      case "TW_MAX": o.t = `${c.n} two-way contracts (max ${C.tw_max}). They'd release one.`; o.d = "CBA XXIX"; break;
      case "TAX_IN": o.t = `Moves ${n} into the luxury tax (${M(c.over)} over the ${M(C.tax, 1)} line).`; break;
      case "TAX_OUT": o.t = `Gets ${n} under the luxury tax (${M(c.under)} under the ${M(C.tax, 1)} line).`; break;
      case "FA_WAIT": { const p = byId[c.id]; o.t = `${esc(p.n)} signed as a free agent (reported ${fmtD(p.fa)}), so he can't be traded until about ${fmtD(c.until)}.`; o.d = "CBA VII 8(d) · signing date from the report"; break; }
      default: o.t = esc(c.c);
    }
    return o;
  }

  // ---------- render
  const ui = { sort: {}, open: {} };
  const statOf = (p) => (p.st ? { gp: p.st[0], min: p.st[1], pts: p.st[2], reb: p.st[3], ast: p.st[4] } : null);
  const SORTS = {
    cap: (a, b) => b.cc - a.cc || a.n.localeCompare(b.n),
    "cap-asc": (a, b) => a.cc - b.cc || a.n.localeCompare(b.n),
    name: (a, b) => a.n.localeCompare(b.n),
    pts: (a, b) => ((b.st || [])[2] ?? -1) - ((a.st || [])[2] ?? -1) || b.cc - a.cc,
    val: (a, b) => (value(b) ?? -1e12) - (value(a) ?? -1e12) || b.cc - a.cc,
  };
  function valCell(p) {
    const v = value(p);
    if (v == null) return `<span class="ts-c-val dim" title="No value in this build">–</span>`;
    const rg = p.b, qq = p.q ?? 1;
    const tip = `${STUB ? "PLACEHOLDER (not a model): " : ""}value over the rest of his contract ${SV(v)}${rg ? ` (80% range ${SR(rg[0], rg[1])})` : ""}${p.vs ? `: contract surplus ${SV(p.vs[0])}, rights after the deal ${SV(p.vs[1])}` : ""}. Confidence: ${QL[qq]}${p.r26 ? ". 2026 rookie: valued mostly on his draft slot until he has played more, so the range is wide" : ""}`;
    if (crosses(rg)) return `<span class="ts-c-val rng" title="${esc(tip)}">${dot(0)}<span>${(rg[0] / 1e6).toFixed(0).replace("-", "−")}…${rg[1] >= 0 ? "+" : ""}${(rg[1] / 1e6).toFixed(0)}</span></span>`;
    return `<span class="ts-c-val ${v > 0.05e6 ? "up" : v < -0.05e6 ? "down" : ""}" title="${esc(tip)}">${dot(qq)}<span>${(v >= 0 ? "+" : "−") + (Math.abs(v) / 1e6).toFixed(1)}</span></span>`;
  }
  function teamSelect(i, cls = "") {
    const cur = S.teams[i], others = S.teams.filter((t, j) => t && j !== i);
    return `<select class="ts-sel ${cls}" data-team-i="${i}" aria-label="${cur ? `Team ${i + 1}: change team` : `Team ${i + 1}`}">
      <option value="">${i === 0 ? "Pick a team" : i === 1 ? "Trade with…" : "Third team…"}</option>
      ${CODES.filter((t) => !others.includes(t)).map((t) => `<option value="${t}" ${t === cur ? "selected" : ""}>${esc(TEAMS[t].n)}</option>`).join("")}
    </select>`;
  }
  function freePicks(t) {
    const pk = S.moves.filter((m) => m.k === "k" && m.from === t).map((m) => pickKey(m.y, m.rd, m.o));
    return TEAMS[t].picks.filter((k) => !pk.includes(pickKey(k[0], k[1], k[2])));
  }
  function destSelect(m, i) {
    const opts = S.teams.filter((t) => t && t !== m.from);
    if (opts.length < 2) return opts.length ? `<span class="ts-to">to ${sw(opts[0], "ts-swb sm")}${esc(nick(opts[0]))}</span>` : "";
    return `<label class="ts-to">To <select class="ts-sel sm" data-to="${i}">${opts.map((t) => `<option value="${t}" ${t === m.to ? "selected" : ""}>${esc(nick(t))}</option>`).join("")}</select></label>`;
  }
  function chip(v, rg, qq, what) {
    if (v == null) return `<span class="ts-chip">Not valued</span>`;
    const tip = `${STUB ? "PLACEHOLDER (not a model): " : ""}${what}: worth minus what the team that gets him would pay, over the rest of the contract${rg ? `. 80% range ${SR(rg[0], rg[1])}` : ""}. Confidence: ${QL[qq]}`;
    if (crosses(rg)) return `<span class="ts-chip rng" title="${esc(tip)}">${dot(0)}${SR(rg[0], rg[1])} value${stubTag}</span>`;
    return `<span class="ts-chip ${v > 0.05e6 ? "up" : v < -0.05e6 ? "down" : ""}" title="${esc(tip)}">${dot(qq)}${SV(v)} value${stubTag}</span>${rg ? `<span class="ts-band">${SR(rg[0], rg[1])}</span>` : ""}`;
  }
  const termTxt = (p) => `through ${esc(p.thr)}${p.x ? " " + esc(p.x) : ""}${p.o ? ` · ${esc(p.o[0])}${p.o[1] ? " " + esc(p.o[1]) : ""}` : ""}`;
  function awayItem(m, i) {
    if (m.k === "c") {
      const steps = []; for (let a = 250000; a <= C.cash_max; a += a < 1e6 ? 250000 : 500000) steps.push(a);
      if (!steps.includes(m.amt)) steps.push(m.amt);
      return `<li class="ts-away-item"><button type="button" class="ts-back" data-rm="${i}" aria-label="Take the cash out of the trade" title="Click to take it back">
        <span class="ts-back-main"><span class="ts-nm">Cash</span><span class="ts-ameta">Up to ${M(C.cash_max)} a season; not allowed above the 2nd apron</span></span><span class="ts-undo" aria-hidden="true">×</span></button>
        <div class="ts-actl"><label class="ts-ret">Amount <select class="ts-sel sm" data-amt="${i}" aria-label="Cash ${esc(nick(m.from))} send">${steps.sort((a, b) => a - b).map((a) => `<option value="${a}" ${a === m.amt ? "selected" : ""}>${M(a)}</option>`).join("")}</select></label>${destSelect(m, i)}</div></li>`;
    }
    if (m.k === "k") {
      const k = pickOf(m.from, m.y, m.rd, m.o) || [m.y, m.rd, m.o, ""];
      const sw_ = isSwap(m.o), lbl = sw_ ? `${m.y} ${RD[m.rd]}-round swap rights` : `${m.y} ${RD[m.rd]}-round pick`, pv = pickV(m.y, m.rd, m.o);
      const meta = sw_ ? `${esc(nick(m.from))} can swap their ${m.y} ${RD[m.rd]} with the ${isTeam(swapOf(m.o)) ? esc(TEAMS[swapOf(m.o)].n) : esc(swapOf(m.o))}'`
        : `${m.o === m.from ? `${poss(nick(m.from))} own pick` : isTeam(m.o) ? `Originally the ${poss(TEAMS[m.o].n)} pick` : `Acquired pick (originally ${esc(m.o)})`}${k[3] ? ` · <span title="${esc(k[3])}">${esc(k[3])}</span>` : ""}${TEAMS[m.from].pq && m.o === m.from ? " · own picks assumed" : ""}`;
      const ch = pv ? `<span class="ts-chip up" title="${esc(`${STUB ? "PLACEHOLDER (not a model): " : ""}value of the ${sw_ ? "swap right" : "pick"}${pv.how && !STUB ? ` (${pv.how})` : ""}. ${BAND(pv.lo, pv.hi)}`)}">${dot(STUB ? 0 : 1)}${SV(pv.v)} value${stubTag}</span><span class="ts-band">${SR(pv.lo, pv.hi)}</span>` : `<span class="ts-chip">Not valued</span>`;
      return `<li class="ts-away-item"><button type="button" class="ts-back" data-rm="${i}" aria-label="Take the ${esc(lbl)} out of the trade" title="Click to take it back">
        <span class="ts-back-main"><span class="ts-nm">${esc(lbl)}</span><span class="ts-ameta">${meta}</span></span>
        <span class="ts-undo" aria-hidden="true">×</span></button>
        <div class="ts-actl">${ch}${destSelect(m, i)}</div></li>`;
    }
    const p = byId[m.id], v = value(p);
    const tags = [p.tw ? "two-way" : "", p.min ? "minimum" : "", p.rk ? `rookie scale${p.rk[1] ? ` (#${p.rk[1]}, ${p.rk[0]})` : ""}` : ""].filter(Boolean).join(" · ");
    return `<li class="ts-away-item"><button type="button" class="ts-back" data-rm="${i}" aria-label="Take ${esc(p.n)} out of the trade" title="Click to send him back">
      <span class="ts-back-main"><span class="ts-nm">${esc(p.n)}</span>
      <span class="ts-ameta">${esc(p.p)}${p.a ? ` · ${p.a}` : ""} · <span class="mono"${p.cf ? ` title="${esc(estTip(p))}"` : ""}>${M(p.s)}${p.cf ? (p.cf === "d" ? " derived" : " est.") : ""}</span> ${termTxt(p)}${tags ? ` · ${tags}` : ""}</span></span>
      <span class="ts-undo" aria-hidden="true">×</span></button>
      <div class="ts-actl">${chip(v, p.b, p.q ?? 1, "Value for the team that gets him")}${destSelect(m, i)}${p.pg ? `<a class="ts-plink" href="/players/${p.pg}/">Player page</a>` : ""}</div>
      ${p.g ? `<p class="ts-nv">Guarantee: ${esc(p.g)}</p>` : ""}${p.cf ? `<p class="ts-nv ts-estb">${esc(estTip(p))}.</p>` : ""}${p.r26 && v != null && !STUB ? `<p class="ts-nv">2026 rookie: valued mostly on his draft slot until he has played more, so his range is wide.</p>` : ""}${v == null ? `<p class="ts-nv">No value for this contract in this model build.</p>` : ""}</li>`;
  }
  function statCells(p) {
    const x = statOf(p);
    if (!x) return `<span class="ts-c-g">–</span><span class="ts-c-pt">–</span>`;
    return `<span class="ts-c-g" title="${x.min} minutes a game this season">${Math.round(x.min)}</span><span class="ts-c-pt" title="${x.pts} points, ${x.reb} rebounds, ${x.ast} assists a game in ${x.gp} games this season">${x.pts.toFixed(1)}</span>`;
  }
  const recentAcq = (p) => p.acq && (TODAY - day(p.acq)) / 864e5 < 60;
  function rowBtn(p) {
    const tags = [];
    if (p.o) tags.push(`<span class="ts-tag" title="${OPT[p.o[0]] || p.o[0]}${p.o[1] ? " for " + p.o[1] : ""}">${esc(p.o[0])}</span>`);
    if (p.g) tags.push(`<span class="ts-tag" title="${esc(p.g)}">G?</span>`);
    if (recentAcq(p)) tags.push(`<span class="ts-tag" title="Acquired ${fmtD(p.acq)}: can't be combined with other salaries for two months">New</span>`);
    if (p.fa && TODAY_ISO < C.fa_open) tags.push(`<span class="ts-tag inj" title="Signed as a free agent (reported ${fmtD(p.fa)}): can't be traded until December 15 at the earliest">Dec 15</span>`);
    const y = p.yrs;
    return `<li><button type="button" class="ts-row" data-mv="${esc(p.i)}" title="${esc(p.n)}: ${M(p.s)}${p.cf ? ` (${esc(estTip(p))})` : ""} ${termTxt(p).replace(/<[^>]+>/g, "")}. Click to trade him">
      <span class="ts-c-name"><span class="ts-sr">Trade away </span><span class="ts-nm">${esc(p.n)}</span>${tags.join("")}</span>
      <span class="ts-c-pos">${esc(p.p || "–")}</span><span class="ts-c-age">${p.a || "–"}</span>${statCells(p)}
      <span class="ts-c-cap">${M(p.s)}${p.cf ? `<i class="ts-est" title="${esc(estTip(p))}">${p.cf === "d" ? "≈" : "*"}</i>` : ""}</span>
      <span class="ts-c-term"><span>${y ? `${y}<small> yr${y === 1 ? "" : "s"}</small>` : "–"}</span>${p.x || p.o ? `<small class="ts-fa">${esc(p.o ? p.o[0] : p.x)}</small>` : ""}</span>${valCell(p)}</button></li>`;
  }
  function rosterList(t) {
    const taken = new Set(S.moves.filter((m) => m.k === "p").map((m) => m.id));
    const ps = (roster[t] || []).filter((p) => !taken.has(p.i)).sort(SORTS[ui.sort[t] || "cap"]);
    const std = ps.filter((p) => !p.tw), tw = ps.filter((p) => p.tw);
    const so = ui.sort[t] || "cap";
    const sb = (k, lbl, cls, aria) => `<button type="button" class="ts-sort ${cls}${so === k || (k === "cap" && so === "cap-asc") ? " on" : ""}" data-sort="${t}:${k}" aria-label="${aria}" aria-pressed="${so === k || (k === "cap" && so === "cap-asc")}">${lbl}${k === "cap" && so.startsWith("cap") ? (so === "cap" ? " ↓" : " ↑") : (k === "pts" || k === "val") && so === k ? "↓" : ""}</button>`;
    const nk = esc(nick(t));
    const dead = TEAMS[t].dead || [];
    return `<div class="ts-list-head v2" role="group" aria-label="Sort the ${nk} roster">${sb("name", "Player", "c-name", "Sort by name")}<span class="ts-c-pos">Pos</span><span class="ts-c-age">Age</span><span class="ts-c-g" title="Minutes a game this season">MIN</span>${sb("pts", "PTS", "c-pt", "Sort by points a game this season")}${sb("cap", "Salary", "c-cap", so === "cap" ? "Sort by salary, lowest first" : "Sort by salary, highest first")}<span class="ts-c-term">Term</span>${sb("val", "Value", "c-val", "Sort by value over the rest of the contract")}</div>
      <div class="ts-list v2" data-list="${t}" role="group" aria-label="${nk} roster: click a player to trade him">
        ${std.length ? `<h4 class="ts-grp">Standard contracts<span>${std.length}</span></h4><ul class="ts-rows">${std.map(rowBtn).join("")}</ul>` : `<p class="ts-hint">Every standard contract is in the trade.</p>`}
        ${tw.length ? `<details class="ts-fold" data-fold="${t}:tw"${ui.open[t + ":tw"] ? " open" : ""}><summary><span>Two-way contracts</span><span class="ts-n">${tw.length}</span></summary><ul class="ts-rows">${tw.map(rowBtn).join("")}</ul></details>` : ""}
        ${dead.length ? `<details class="ts-fold" data-fold="${t}:dead"${ui.open[t + ":dead"] ? " open" : ""}><summary><span>Dead money (counts, can't be traded)</span><span class="ts-n">${M(dead.reduce((s, d) => s + d[2], 0))}</span></summary><ul class="ts-ul" style="margin:0;padding:6px 12px 10px 28px;font-size:13px">${dead.map((d) => `<li>${esc(d[0])}: ${M(d[2])} (${esc(d[1])}, through ${esc(d[3])})</li>`).join("")}</ul></details>` : ""}
      </div>`;
  }
  function pickList(t) {
    const picks = freePicks(t), X = TEAMS[t];
    const yrs = [...new Set(picks.map((k) => k[0]))];
    return `<div class="ts-picks"><h4 class="ts-grp">Draft picks<span>${picks.length}</span></h4>
      ${picks.length ? yrs.map((y) => `<div class="ts-pyr"><span class="ts-py">${y}</span>${picks.filter((k) => k[0] === y).map((k) => {
        const pv = pickV(k[0], k[1], k[2]);
        const sw_ = isSwap(k[2]);
        const lbl = sw_ ? pickName(y, k[1], k[2], t) : `${y} ${RD[k[1]]}-round pick${k[2] === t ? "" : ` (from ${isTeam(k[2]) ? nick(k[2]) : k[2]})`}${k[3] ? `, ${k[3]}` : ""}`;
        const tip = [pv ? `${STUB ? "Placeholder value " : "Worth about "}${M1(pv.v)} (80% range ${M1(pv.lo)} to ${M1(pv.hi)})` : "", k[3] ? (sw_ ? `Swap: ${k[3]}` : `Protection: ${k[3]}`) : ""].filter(Boolean).join(". ");
        return `<button type="button" class="ts-pk${k[2] === t ? "" : " acq"}" data-mk="${pickKey(k[0], k[1], k[2])}" data-from="${t}" aria-label="Trade the ${esc(lbl)}"${tip ? ` title="${esc(tip)}"` : ""}>${RD[k[1]]}${k[2] === t ? "" : `<small>${sw_ ? "swap " + esc(swapOf(k[2])) : esc(k[2])}</small>`}${k[3] && !sw_ ? `<small class="pr">prot.</small>` : ""}</button>`;
      }).join("")}</div>`).join("") : `<p class="ts-hint">${X.picks.length ? "Every pick is in the trade" : "No picks in the 2027 to 2033 drafts"}</p>`}
      ${X.pq && picks.length ? `<p class="ts-hint">Own picks assumed: this team's pick trades aren't compiled yet, so a pick they've traded may still show.</p>` : ""}</div>`;
  }
  // the team's salary after the trade: four numbers, the apron status and a meter with the cap, tax and apron lines
  const LO = 110e6, HI = Math.max(C.apron2 * 1.09, 240e6);
  const pctOf = (v) => Math.max(0, Math.min(100, ((v - LO) / (HI - LO)) * 100)).toFixed(1);
  function capBox(t, X) {
    const T = TEAMS[t], a = X.a, b = X.b, ch = S.moves.some((m) => m.from === t || m.to === t);
    const mk = T.est ? "~ " : "";
    const tip = T.est ? `About: ${T.est.length} salar${T.est.length === 1 ? "y isn't" : "ies aren't"} publicly reported and ${T.est.length === 1 ? "is" : "are"} counted at the minimum` : "";
    const r1 = C.apron1 - a.pay, rc = C.cap - a.pay;
    const bar = (n, max) => `<span class="ts-mini" aria-hidden="true"><i class="${n > max ? "over" : ""}" style="width:${Math.min(100, (n / max) * 100).toFixed(1)}%"></i></span>`;
    return `<div class="ts-capbox">
      <div class="ts-stat"${tip ? ` title="${esc(tip)}"` : ""}><span>Team salary</span><b>${mk}${M(a.pay)}</b>${ch && Math.abs(a.pay - b.pay) >= 500 ? `<small>was ${M(b.pay)}</small>` : ""}</div>
      <div class="ts-stat"><span>${rc >= 0 ? "Cap room" : "To 1st apron"}</span><b class="${rc < 0 && r1 < 0 ? "ts-neg" : ""}">${rc >= 0 ? M(rc) : r1 >= 0 ? M(r1) : "over"}</b>${rc < 0 && r1 < 0 ? `<small>by ${M(-r1)}</small>` : ""}</div>
      <div class="ts-stat"><span>Roster</span><b class="${a.std > C.roster_max ? "ts-neg" : ""}">${a.std}<i>/${C.roster_max}</i></b>${bar(a.std, C.roster_max)}</div>
      <div class="ts-stat"><span>Two-way</span><b class="${a.tw > C.tw_max ? "ts-neg" : ""}">${a.tw}<i>/${C.tw_max}</i></b>${bar(a.tw, C.tw_max)}</div>
      <div class="ts-tierrow">${tierChip(a.pay)}${ch && tier(a.pay)[1] !== tier(b.pay)[1] ? `<span>was ${tier(b.pay)[1].toLowerCase()}</span>` : ""}${T.hard ? `<span class="ts-tier t-a2" title="Hard-capped by a move earlier this season: they can't go over this apron">Hard cap: ${APRON[T.hard]} apron</span>` : ""}</div>
      <div class="ts-meter" role="img" aria-label="Team salary ${ch ? "after the trade " : ""}${M(a.pay)}: cap ${M(C.cap, 1)}, tax ${M(C.tax, 1)}, aprons ${M(C.apron1, 1)} and ${M(C.apron2, 1)}"><b style="width:${pctOf(b.pay)}%"></b><i class="${a.pay > C.apron2 ? "over" : ""}" style="width:${pctOf(a.pay)}%"></i><em class="m-cap" style="left:${pctOf(C.cap)}%"></em><em class="m-tax" style="left:${pctOf(C.tax)}%"></em><em class="m-a1" style="left:${pctOf(C.apron1)}%"></em><em class="m-a2" style="left:${pctOf(C.apron2)}%"></em></div>
      <div class="ts-meter-l" aria-hidden="true"><span style="left:${pctOf(C.cap)}%" title="Salary cap ${M(C.cap, 1)}">cap</span><span style="left:${pctOf(C.tax)}%" title="Luxury tax ${M(C.tax, 1)}">tax</span><span style="left:${pctOf(C.apron1)}%" title="1st apron ${M(C.apron1, 1)}">1st</span><span style="left:${pctOf(C.apron2)}%" title="2nd apron ${M(C.apron2, 1)}">2nd</span></div>
    </div>`;
  }
  function teamGrid(i) {
    const left = ALL.filter((t) => !S.teams.includes(t)).sort((a, b) => (TEAMS[a] ? TEAMS[a].n : a).localeCompare(TEAMS[b] ? TEAMS[b].n : b));
    return `<div class="ts-tgrid" role="group" aria-label="${i === 0 ? "Pick a team" : i === 1 ? "Pick who they're trading with" : "Pick a third team"}">${left.map((t) => isTeam(t)
      ? `<button type="button" class="ts-tm" data-pt="${t}" aria-label="${esc(TEAMS[t].n)}">${sw(t)}<span aria-hidden="true">${esc(nick(t))}</span></button>`
      : `<button type="button" class="ts-tm is-off" disabled title="Contracts not loaded yet" aria-label="${t}: contracts not loaded yet"><span class="ts-swb" style="background:#cfcfcf"></span><span aria-hidden="true">${t}</span></button>`).join("")}</div>`;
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
    const outSal = outs.reduce((s, [m]) => s + (m.k === "p" && !byId[m.id].tw ? byId[m.id].cc : 0), 0);
    const gets = X.ins.map((x) => (x.p ? esc(x.p.n) : esc(x.lbl)));
    const hasCash = outs.some(([m]) => m.k === "c");
    return `<div class="ts-col${outs.length ? " is-hot" : ""}" style="--tc:${T.c}">
      <div class="ts-col-head">${sw(t, "ts-swb lg")}${teamSelect(i, "big")}${drop}</div>
      ${capBox(t, X)}
      <section class="ts-away" aria-label="${esc(T.nick)} trade away">
        <div class="ts-away-head"><span class="ts-label">${esc(T.nick)} trade away</span>${outs.length ? `<span class="ts-away-sum">${outs.length} · ${M(outSal)} salary</span>` : ""}</div>
        ${outs.length ? `<ul class="ts-away-list">${outs.map(([m, j]) => awayItem(m, j)).join("")}</ul>` : `<p class="ts-empty">Click a player${freePicks(t).length ? " or pick" : ""} below to trade him. He jumps up here.</p>`}
        ${S.teams.filter(Boolean).length >= 2 && !hasCash ? `<div class="ts-cash"><button type="button" class="ts-linkbtn" data-addcash="${t}">+ Add cash</button></div>` : ""}
        ${gets.length ? `<p class="ts-gets-in"><span class="ts-label">Getting</span> ${gets.join(", ")}</p>` : ""}
      </section>
      ${rosterList(t)}
      ${pickList(t)}
    </div>`;
  }
  function resultCard(t, X) {
    const ins = X.ins.map((x) => (x.p ? esc(x.p.n) : esc(x.lbl)));
    const pctA = pctOf(X.a.pay);
    const icon = { pass: "✓", warn: "!", fail: "✕", info: "i" };
    const checks = X.checks.map((c) => `<li class="${c.s}"><span>${icon[c.s]}</span><span>${c.t}${c.d ? `<small>${esc(c.d)}</small>` : ""}</span></li>`).join("");
    const G = X.grade;
    const g = G ? `<div class="ts-letter g-${G}" aria-label="Grade ${G}">${G}</div>` : `<div class="ts-letter g-none" aria-label="No grade">–</div>`;
    const even = !(X.net > 0.05e6 || X.net < -0.05e6);
    const why = X.graded
      ? even ? `${The(t)} come out about even (within $0.1M) over the rest of the contracts.`
      : `${The(t)} ${X.net >= 0 ? "get" : "give up"} ${SV(Math.abs(X.net)).replace(/^[+−]/, "")} more value than ${X.net >= 0 ? "they give up" : "they get"}, over the rest of the contracts.`
      : X.ungraded.length ? `Nothing ${the(t)} move can be graded.` : X.cin || X.cout ? "Cash only: not graded." : "";
    const caveat = X.ungraded.length ? `<p class="ts-why warn">Not counted in the grade: ${esc(X.ungraded.join(", "))}.</p>` : "";
    const range = X.graded && X.sd > 0.05e6 ? `<p class="ts-why">80% range ${SR(X.lo, X.hi)}${X.lowc ? " (low confidence)" : ""}.</p>` : "";
    const stubNote = STUB && X.graded ? `<p class="ts-why warn">Placeholder values: the value model isn't finished, so this grade is a stand-in for testing.</p>` : "";
    return `<div class="ts-res"><div class="ts-res-head"><h3>${sw(t)}${esc(nick(t))}</h3><span class="ts-chip ${X.fail ? "down" : X.warn ? "warn" : "up"}">${X.fail ? "Doesn't work" : X.warn ? "Check" : "Works"}</span></div>
      <p class="ts-gets">Gets: <b>${ins.length ? ins.join(", ") : "nothing"}</b></p>
      <div class="ts-capviz"><div class="ts-capnums"><span>Salary <b>${M(X.b.pay)}</b> → <b class="${X.a.pay > C.apron2 ? "ts-neg" : ""}">${M(X.a.pay)}</b></span><span>${tierChip(X.a.pay)}</span></div>
        <div class="ts-track" role="img" aria-label="Team salary after the trade ${M(X.a.pay)}"><i class="${X.a.pay > C.apron2 ? "over" : ""}" style="width:${pctA}%"></i><em style="left:${pctOf(C.cap)}%"></em><em class="m-a1" style="left:${pctOf(C.apron1)}%"></em><em class="m-a2" style="left:${pctOf(C.apron2)}%"></em></div></div>
      <ul class="ts-checks">${checks}</ul>
      <div class="ts-grade">${g}<div class="ts-vals"><div>Value in<b>${X.graded ? SV(X.vin) : "–"}</b></div><div>Value out<b>${X.graded ? SV(X.vout) : "–"}</b></div><div>Net<b class="${X.net > 0.05e6 ? "ts-pos" : X.net < -0.05e6 ? "ts-neg" : ""}">${X.graded ? SV(X.net) : "–"}</b></div></div>
        ${why ? `<p class="ts-why">${why}</p>` : ""}${range}${stubNote}${caveat}</div></div>`;
  }
  function status(R) {
    const teams = S.teams.filter(Boolean);
    const fails = [...new Set(teams.flatMap((t) => R[t].checks.filter((c) => c.s === "fail").map((c) => c.t)))];
    const warns = [...new Set(teams.flatMap((t) => R[t].checks.filter((c) => c.s === "warn").map((c) => c.t)))];
    const cls = fails.length ? "bad" : warns.length ? "warn" : "ok";
    const short = fails.length ? "Doesn't work" : warns.length ? "Works, with a catch" : "Works";
    return { fails, warns, cls, short, icon: fails.length ? "✕" : warns.length ? "!" : "✓" };
  }
  function verdict(R) {
    const teams = S.teams.filter(Boolean);
    if (teams.length === 1) return `<div class="ts-verdict" id="ts-verdict" tabindex="-1"><p class="ts-verdict-title">Pick a team to trade with</p><p>Choose the other team above, then click players or picks on each side. <button type="button" class="ts-btn" data-example>Try an example trade</button></p></div>`;
    if (teams.length < 2) return `<div class="ts-verdict" id="ts-verdict" tabindex="-1"><p class="ts-verdict-title">Pick two teams to start</p><p>Choose a team above, then who they're trading with. Click players or picks on each side and the checks run as you go. <button type="button" class="ts-btn" data-example>Try an example trade</button></p></div>`;
    if (!S.moves.length) return `<div class="ts-verdict" id="ts-verdict" tabindex="-1"><p class="ts-verdict-title">Click players or picks to trade</p><p>Click a player or pick in either team's list and he jumps to the top, under "trade away". Each one goes to the other team${teams.length === 3 ? " (pick where with the To menu)" : ""}. Click him again to send him back.</p></div>`;
    const { fails, warns, cls } = status(R);
    const tiers = teams.map((t, i) => `${i ? the(t) : The(t)} end ${tier(R[t].a.pay)[1].toLowerCase()} (${M(R[t].a.pay)})`).join("; ");
    const ok = `Salaries match for every team, rosters stay within the limits and no hard cap is broken. ${tiers}.`;
    const h = fails.length ? `<span class="ts-icon" aria-hidden="true">✕</span>This trade doesn't work` : warns.length ? `<span class="ts-icon" aria-hidden="true">!</span>This trade works, with a catch` : `<span class="ts-icon" aria-hidden="true">✓</span>This trade works`;
    const list = (fails.length ? fails : warns).slice(0, 3).map((x) => `<li>${x}</li>`).join("");
    return `<div class="ts-verdict ${cls}" id="ts-verdict" tabindex="-1"><p class="ts-verdict-title">${h}</p>${list ? `<ul class="ts-ul" style="margin:0">${list}</ul>` : `<p>${ok}</p>`}
      <div class="ts-share"><button type="button" class="ts-btn primary" data-copy>Copy link to this trade</button>${navigator.share ? `<button type="button" class="ts-btn" data-native>Share</button>` : ""}<button type="button" class="ts-btn" data-reset>Start over</button></div></div>`;
  }
  function tray(R) {
    const teams = S.teams.filter(Boolean);
    if (teams.length < 2 || !S.moves.length) return "";
    const st = status(R);
    return `<div class="ts-tray ${st.cls}"><span class="ts-tray-v"><span class="ts-icon" aria-hidden="true">${st.icon}</span>${st.short}</span>
      <span class="ts-tray-g">${teams.map((t) => { const G = R[t].grade; return `<span title="${esc(nick(t))}: ${G ? "grade " + G : "no grade"}">${sw(t, "ts-swb sm")}<b class="g-${G || "none"}">${G || "–"}</b></span>`; }).join("")}</span>
      <button type="button" class="ts-btn sm" data-jump>Why<span class="ts-hide-sm"> and grades</span> ↓</button></div>`;
  }
  const live = Object.assign(document.createElement("div"), { className: "ts-sr" });
  live.setAttribute("role", "status"); live.setAttribute("aria-live", "polite");
  root.after(live);
  const KEYS = ["teamI", "pt", "mv", "mk", "sort", "to", "amt", "rm", "add3", "drop3", "example", "copy", "native", "reset", "jump", "addcash"];
  const keyOf = (el) => {
    if (!el || !root.contains(el)) return null;
    const k = KEYS.find((x) => el.dataset[x] != null);
    return k ? `[data-${k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}="${el.dataset[k]}"]` : null;
  };
  let rendering = false;
  function render(focus, said = "") {
    if (focus === undefined) focus = [keyOf(document.activeElement)];
    const on = S.teams.filter(Boolean);
    S.moves = S.moves.filter((m) => m.from !== m.to && on.includes(m.from) && on.includes(m.to));
    const n = Math.max(2, S.teams.length), R = evaluate(), teams = S.teams.filter(Boolean);
    const sc = {}; root.querySelectorAll("[data-list]").forEach((e) => (sc[e.dataset.list] = e.scrollTop));
    rendering = true;
    const miss = ALL.filter((t) => !isTeam(t));
    root.innerHTML = `<div class="ts-bar-actions">${S.teams.length < 3 && teams.length === 2 ? `<button type="button" class="ts-btn" data-add3>+ Add a third team</button>` : ""}
        <span class="muted ts-src">Contracts as of ${fmtD(D.src.as_of)}${miss.length ? ` · ${30 - miss.length} of 30 teams loaded` : ""}${STUB ? " · Values: placeholder" : D.vmeta.asof ? ` · Values as of ${fmtD(D.vmeta.asof)}` : ""} · <a href="${MAIN}#rules">How the rules work</a> · <a href="${MAIN}#grade">How the grade works</a></span></div>
      ${notice ? `<div class="ts-notice" role="note"><span>${esc(notice)}</span><button type="button" class="ts-x" data-dismiss aria-label="Dismiss this note">×</button></div>` : ""}
      <div class="ts-cols${n === 3 ? " n3" : ""}" style="--n:${n}">${S.teams.map((_, i) => teamCol(i, R)).join("")}</div>
      ${tray(R)}
      ${verdict(R)}
      ${teams.length >= 2 && S.moves.length ? `<div class="ts-results" style="--n:${teams.length}">${teams.map((t) => resultCard(t, R[t])).join("")}</div>` : ""}`;
    root.querySelectorAll("[data-list]").forEach((e) => { if (sc[e.dataset.list]) e.scrollTop = sc[e.dataset.list]; });
    rendering = false;
    for (const sel of focus || []) {
      const el = sel && root.querySelector(sel);
      if (el && !el.disabled) { el.focus({ preventScroll: el.matches("[data-mv], [data-mk], [data-rm]") && !said }); if (document.activeElement === el) break; }
    }
    let msg = "";
    if (teams.length >= 2 && S.moves.length) {
      const v = root.querySelector(".ts-verdict"), li = v && v.querySelector("li"), h = v && v.querySelector(".ts-verdict-title").cloneNode(true);
      if (h) h.querySelectorAll(".ts-icon").forEach((x) => x.remove());
      msg = [said, h && h.textContent, li && li.textContent, ...teams.map((t) => `${nick(t)}: ${R[t].grade ? "grade " + R[t].grade : "no grade"}`)].filter(Boolean).map((x) => x.trim().replace(/\.$/, "")).join(". ") + ".";
    } else if (said) msg = said + ".";
    if (live.textContent !== msg) live.textContent = msg;
    sync();
    if (root.querySelector(".reveal")) reveal();
  }

  // ---------- events
  function apply(el) {
    const d = el.dataset;
    if (d.teamI != null) {
      const i = +d.teamI, old = S.teams[i], t = el.value;
      S.teams[i] = t;
      if (old) S.moves = S.moves.filter((m) => m.from !== old && m.to !== old);
      if (t) track("select_content", { content_type: "nba_trade_team", item_id: t });
      return [`[data-team-i="${i}"]`];
    }
    if (d.to != null) { S.moves[+d.to].to = el.value; return [`[data-to="${d.to}"]`]; }
    if (d.amt != null) { S.moves[+d.amt].amt = +el.value; return [`[data-amt="${d.amt}"]`]; }
    return null;
  }
  let kbNav = null, pending = null, ptrBtn = null, stale = false;
  root.addEventListener("pointerdown", (e) => { ptrBtn = e.target.closest ? e.target.closest("button") : null; }, true);
  document.addEventListener("pointerup", () => setTimeout(() => { ptrBtn = null; if (stale) { stale = false; render(); } }, 0));
  const DEFER = (d) => d.teamI != null;
  function commit(el, next) {
    pending = null;
    const f = apply(el); if (!f) return;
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
    if (b && !(pending.dataset.teamI != null && b.dataset.rm != null)) { const el = pending; pending = null; if (apply(el)) stale = true; return; }
    commit(pending, e.relatedTarget);
  });
  root.addEventListener("change", (e) => {
    const el = e.target;
    if (kbNav === el && DEFER(el.dataset)) { pending = el; return; }
    if (pending === el) pending = null;
    const f = apply(el); if (f) render(f);
  });
  root.addEventListener("toggle", (e) => { const f = e.target.dataset && e.target.dataset.fold; if (f && !rendering) ui.open[f] = e.target.open; }, true);
  function nextInList(b, attr) {
    const box = b.closest(".ts-col"); if (!box) return [];
    const all = [...box.querySelectorAll(`[${attr}]`)].filter((x) => x.offsetParent), j = all.indexOf(b);
    const sel = (x) => x && `[${attr}="${x.getAttribute(attr)}"]`;
    return [sel(all[j + 1]), sel(all[j - 1])];
  }
  root.addEventListener("click", async (e) => {
    const b = e.target.closest("button"); if (!b || b.disabled) return;
    const d = b.dataset;
    let focus, said = "";
    const wasStale = stale; stale = false;
    if (d.mv != null) {
      const p = own(byId, d.mv) ? byId[d.mv] : null, to = p && S.teams.find((t) => t && t !== p.t);
      if (!p || !S.teams.includes(p.t) || !to || S.moves.some((m) => m.k === "p" && m.id === p.i)) { if (wasStale) render(); return; }
      focus = nextInList(b, "data-mv");
      S.moves.push({ k: "p", id: p.i, from: p.t, to });
      focus.push(`[data-rm="${S.moves.length - 1}"]`);
      said = `${p.n} added to the trade`;
    } else if (d.mk != null) {
      const from = d.from, [y, rd, o] = d.mk.split("."), to = S.teams.find((t) => t && t !== from);
      if (!isTeam(from) || !to || !pickOf(from, +y, +rd, o)) { if (wasStale) render(); return; }
      focus = nextInList(b, "data-mk");
      S.moves.push({ k: "k", y: +y, rd: +rd, o, from, to });
      focus.push(`[data-rm="${S.moves.length - 1}"]`);
      said = `${pickName(+y, +rd, o, from)} added to the trade`;
    } else if (d.addcash != null) {
      const from = d.addcash, to = S.teams.find((t) => t && t !== from);
      if (!isTeam(from) || !to || S.moves.some((m) => m.k === "c" && m.from === from)) return;
      S.moves.push({ k: "c", from, to, amt: 1e6 });
      focus = [`[data-amt="${S.moves.length - 1}"]`]; said = `Cash added to the trade`;
    } else if (d.rm != null) {
      const j = +d.rm, m = S.moves[j]; S.moves.splice(j, 1);
      const same = S.moves.map((x, k) => [x, k]).filter(([x]) => x.from === m.from).map(([, k]) => k);
      const nx = same.find((k) => k >= j), pv = same.filter((k) => k < j).pop();
      focus = [nx != null && `[data-rm="${nx}"]`, m.k === "p" ? `[data-mv="${m.id}"]` : m.k === "k" ? `[data-mk="${pickKey(m.y, m.rd, m.o)}"]` : `[data-addcash="${m.from}"]`, pv != null && `[data-rm="${pv}"]`, `[data-list="${m.from}"] [data-mv]`];
      said = `${m.k === "p" ? byId[m.id].n : m.k === "k" ? pickName(m.y, m.rd, m.o, m.from) : "Cash"} taken out of the trade`;
    } else if (d.pt != null) {
      const i = S.teams.indexOf(""); if (i < 0 || !isTeam(d.pt) || S.teams.includes(d.pt)) { if (wasStale) render(); return; }
      S.teams[i] = d.pt; track("select_content", { content_type: "nba_trade_team", item_id: d.pt });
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
      const gone = S.teams[2]; S.teams = S.teams.slice(0, 2);
      const lbl = (m) => (m.k === "p" ? byId[m.id].n : m.k === "c" ? `${nick(m.from)} cash` : `the ${nick(m.from)} ${pickName(m.y, m.rd, m.o, m.from)}`);
      const dropped = [], sent = [];
      S.moves = S.moves.map((m) => {
        if (gone && m.from === gone) { dropped.push(lbl(m)); return null; }
        if (!gone || m.to !== gone) return m;
        const to = S.teams.find((t) => t && t !== m.from);
        if (!to) { dropped.push(lbl(m)); return null; }
        sent.push(`${lbl(m)} now goes to the ${nick(to)}`);
        return { ...m, to };
      }).filter(Boolean);
      if (dropped.length || sent.length) notice = `Removed the ${nick(gone)}: ` + [dropped.length ? `${dropped.join(", ")} ${dropped.length === 1 ? "was" : "were"} taken out of the trade` : "", ...sent].filter(Boolean).join("; ") + ".";
      focus = ["[data-add3]", '[data-team-i="1"]'];
    } else if (d.dismiss != null) { notice = ""; focus = ['[data-team-i="0"]']; }
    else if (d.reset != null) { S = { teams: pre ? [pre, ""] : ["", ""], moves: [] }; notice = ""; focus = ["[data-pt]", `[data-team-i="${pre ? 1 : 0}"]`]; }
    else if (d.example != null) { const ex = example(); if (!ex) return; S = ex; notice = ""; focus = ["[data-copy]"]; }
    else if (d.copy != null) {
      const url = shareURL();
      let btn = b;
      if (wasStale) { render(["[data-copy]"]); btn = root.querySelector("[data-copy]") || b; }
      try { await navigator.clipboard.writeText(url); btn.textContent = "Link copied ✓"; } catch { prompt("Copy this link", url); }
      track("share", { method: "copy", content_type: "trade", item_id: "nba-trade-machine" });
      return;
    } else if (d.native != null) {
      if (wasStale) render(["[data-native]"]);
      navigator.share({ title: "NBA Trade Machine", text: "Does this trade work under the cap?", url: shareURL() })
        .then(() => track("share", { method: "native", content_type: "trade", item_id: "nba-trade-machine" })).catch(() => {});
      return;
    } else { if (wasStale) render(); return; }
    render(focus, said);
  });
  // example: a mid-salary player from each side whose salaries match (both teams stay legal), plus a 2nd-round pick
  function example() {
    const a = isTeam(S.teams[0]) ? S.teams[0] : CODES[0];
    if (!a) return null;
    const cands = (t) => (roster[t] || []).filter((p) => !p.tw && !p.fa && p.cc >= 8e6 && p.cc <= 30e6).sort((x, y) => (value(y) ?? 0) - (value(x) ?? 0));
    for (const pa of cands(a)) {
      for (const bt of CODES.filter((t) => t !== a)) {
        for (const pb of cands(bt)) {
          if (pb.cc < pa.cc * 0.85 || pb.cc > pa.cc) continue;
          const moves = [{ k: "p", id: pa.i, from: a, to: bt }, { k: "p", id: pb.i, from: bt, to: a }];
          const k = TEAMS[a].picks.find((x) => x[1] === 2 && x[2] === a);
          if (k) moves.push({ k: "k", y: k[0], rd: 2, o: a, from: a, to: bt });
          const keep = S; S = { teams: [a, bt], moves };
          const ok = Object.values(evaluate()).every((X) => !X.fail);
          S = keep;
          if (ok) return { teams: [a, bt], moves };
        }
      }
    }
    return null;
  }
  render();
  reveal();
});
