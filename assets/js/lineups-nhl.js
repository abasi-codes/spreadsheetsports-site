// Best NHL Lines (/hockey/lineups/): 5v5 forward lines, D pairs and 5-man units. Filters + sort live in the URL (shareable).
// Data: data/lineups_nhl_<season>.json (tools/page_hockey_lineups.py). Row = [team, [player idx], gp, toi, cf, ca, xgf, xga, gf, ga, adj, px, an].
document.addEventListener("DOMContentLoaded", () => {
  const { $, $$, esc, fold, track } = SS;
  const el = $("#lu"); if (!el) return;
  const CFG = JSON.parse(el.dataset.cfg);
  const SEASONS = CFG.seasons.map((s) => s[0]), URLS = Object.fromEntries(CFG.seasons);
  const KIND = Object.fromEntries(CFG.kinds.map(([k, n, one, pl]) => [k, { n, one, pl }]));
  const LOGO = "https://assets.nhle.com/logos/nhl/svg/";
  const NARROW = matchMedia("(max-width: 640px)");
  const SEP = "\u00a0– ";   // dash stays with the name before it, so phone rows wrap after a dash
  const cache = {};
  const load = (s) => (cache[s] ||= fetch(URLS[s]).then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .catch((e) => { delete cache[s]; throw e; }));

  // ---------- columns ----------
  const pct = (f, a) => (f + a > 0 ? (100 * f) / (f + a) : null);
  const p60 = (x, t) => (t > 0 ? (x * 60) / t : null);
  const C = [
    { id: "gp", a: "GP", n: "Games together", f: (u) => u[2], d: 0, cls: " opt" },
    { id: "toi", a: "TOI", n: "Minutes at 5v5", f: (u) => u[3], d: 1 },
    { id: "anet", a: "Adj Net", n: "Adjusted net expected goals per 60 (xGF/60 minus xGA/60, small samples pulled toward the players' ratings)", f: (u) => u[12], d: 2, sg: true },
    { id: "xnet", a: "xG Net/60", n: "Expected goals for minus against, per 60", v: "r", f: (u) => (u[3] > 0 ? ((u[6] - u[7]) * 60) / u[3] : null), d: 2, sg: true },
    { id: "gnet", a: "G Net/60", n: "Goals for minus against, per 60", v: "r", f: (u) => (u[3] > 0 ? ((u[8] - u[9]) * 60) / u[3] : null), d: 2, sg: true },
    { id: "xnett", a: "xG +/-", n: "Expected goals for minus against", v: "t", f: (u) => u[6] - u[7], d: 1, sg: true },
    { id: "gnett", a: "+/-", n: "Goals for minus against", v: "t", f: (u) => u[8] - u[9], d: 0, sg: true },
    { id: "adj", a: "Adj xGF%", n: "Adjusted", f: (u) => u[10], d: 1, tip: true },
    { id: "xgp", a: "xGF%", n: "Expected goals", f: (u) => pct(u[6], u[7]), d: 1 },
    { id: "cfp", a: "CF%", n: "Shot attempts", f: (u) => pct(u[4], u[5]), d: 1 },
    { id: "gfp", a: "GF%", n: "Goals", f: (u) => pct(u[8], u[9]), d: 1 },
    { id: "xgf60", a: "xGF/60", v: "r", f: (u) => p60(u[6], u[3]), d: 2 },
    { id: "xga60", a: "xGA/60", v: "r", f: (u) => p60(u[7], u[3]), d: 2, lo: true },
    { id: "cf60", a: "CF/60", v: "r", f: (u) => p60(u[4], u[3]), d: 1 },
    { id: "ca60", a: "CA/60", v: "r", f: (u) => p60(u[5], u[3]), d: 1, lo: true },
    { id: "gf60", a: "GF/60", v: "r", f: (u) => p60(u[8], u[3]), d: 2 },
    { id: "ga60", a: "GA/60", v: "r", f: (u) => p60(u[9], u[3]), d: 2, lo: true },
    { id: "xgf", a: "xGF", v: "t", f: (u) => u[6], d: 1 },
    { id: "xga", a: "xGA", v: "t", f: (u) => u[7], d: 1, lo: true },
    { id: "cf", a: "CF", v: "t", f: (u) => u[4], d: 0 },
    { id: "ca", a: "CA", v: "t", f: (u) => u[5], d: 0, lo: true },
    { id: "gf", a: "GF", v: "t", f: (u) => u[8], d: 0 },
    { id: "ga", a: "GA", v: "t", f: (u) => u[9], d: 0, lo: true },
  ];
  const CI = Object.fromEntries(C.map((c) => [c.id, c]));
  const fmt = (c, v) => (v == null ? "–" : (c.sg && v > 0 ? "+" : "") + (c.sg && Math.abs(v) < 0.005 ? (0).toFixed(c.d) : v.toFixed(c.d)));

  // ---------- state <-> URL ----------
  const DEF = { s: SEASONS[0], k: "f", t: "", m: "", o: "anet", d: "", q: "", v: "r" };
  const st = { ...DEF };
  const P = new URLSearchParams(location.search);
  for (const k in DEF) if (P.has(k)) st[k] = P.get(k);
  if (!SEASONS.includes(st.s)) st.s = DEF.s;
  if (!KIND[st.k]) st.k = DEF.k;
  if (!CI[st.o]) st.o = DEF.o;
  if (!["r", "t"].includes(st.v)) st.v = DEF.v;
  if (CI[st.o].v && CI[st.o].v !== st.v) st.v = CI[st.o].v;
  const save = () => {
    const u = new URLSearchParams();
    for (const k in DEF) if (st[k] !== DEF[k] && st[k] !== "") u.set(k, st[k]);
    history.replaceState(null, "", location.pathname + (u.toString() ? "?" + u : ""));
  };

  // ---------- controls ----------
  const opt = (v, lab, cur) => `<option value="${esc(v)}"${String(cur) === String(v) ? " selected" : ""}>${esc(lab)}</option>`;
  el.innerHTML = `
    <div class="lu-top">
      <div class="seg mx-seg lu-kind" role="radiogroup" aria-label="Unit type">${CFG.kinds.map(([k, n]) => `<button type="button" role="radio" data-kind="${k}">${esc(n)}</button>`).join("")}</div>
    </div>
    <div class="lx-controls lu-controls">
      <label class="lx-f"><span>Season</span><select data-k="s">${SEASONS.map((s) => opt(s, s, st.s)).join("")}</select></label>
      <label class="lx-f"><span>Team</span><select data-k="t"><option value="">All teams</option></select></label>
      <label class="lx-f"><span>Min. TOI</span><select data-k="m"></select></label>
      <label class="lx-f search-f"><span>Player</span><input type="search" placeholder="Find a player" data-k="q" value="${esc(st.q)}" autocomplete="off"></label>
    </div>
    <div class="lx-meta"><p class="lx-count" aria-live="polite">Loading…</p>
      <div class="seg mx-seg lu-view" role="radiogroup" aria-label="Columns"><button type="button" role="radio" data-v="r">Per 60</button><button type="button" role="radio" data-v="t">Totals</button></div>
      <button type="button" class="btn ghost sm lx-copy">Copy link</button><button type="button" class="btn ghost sm lx-reset">Reset</button></div>
    <div class="stat-scroll lx-scroll lu-scroll" tabindex="0" role="region" aria-label="NHL lines"><table class="stat-table lx-table lu-table"><thead></thead><tbody></tbody></table></div>
    <div class="lx-more-w"></div>`;

  let D = null, shown = 50, err = "";
  const minOf = () => (st.m !== "" ? +st.m : D ? D.def_min[st.k] : 0);

  function controls() {
    $$(".lu-kind button", el).forEach((b) => b.setAttribute("aria-checked", b.dataset.kind === st.k));
    $$(".lu-view button", el).forEach((b) => b.setAttribute("aria-checked", b.dataset.v === st.v));
    if (!D) return;
    const teams = [...new Set(Object.values(D.u).flat().map((u) => u[0]))].sort((a, b) => (CFG.teams[a] || a).localeCompare(CFG.teams[b] || b));
    const ts = $('[data-k="t"]', el), ms = $('[data-k="m"]', el);
    const th = `<option value="">All teams</option>` + teams.map((t) => opt(t, CFG.teams[t] || t, st.t)).join("");
    if (ts.dataset.h !== th) { ts.innerHTML = th; ts.dataset.h = th; }
    ts.value = teams.includes(st.t) ? st.t : "";
    const fl = D.floor[st.k], mo = [...new Set([...CFG.min_opts, D.def_min[st.k]])].filter((m) => m >= fl).sort((a, b) => a - b);
    ms.innerHTML = mo.map((m) => opt(m, m + "+ min", minOf())).join("");
    $('[data-k="s"]', el).value = st.s;
    const q = $('[data-k="q"]', el); if (document.activeElement !== q) q.value = st.q;
  }

  const plName = (i, hit) => {
    const p = D.pl[i], nm = esc(p[0]), t = `${esc(p[1])} · ${esc(p[3])}`;
    const inner = hit ? `<mark>${nm}</mark>` : nm;
    return p[2] ? `<a href="/hockey/players/${p[2]}/" title="${t}">${inner}</a>` : `<span title="${t}">${inner}</span>`;
  };

  function render() {
    controls();
    if (!D) { $(".lx-count", el).innerHTML = err ? `Couldn't load the data (${esc(err)}). <button type="button" class="btn ghost sm lu-retry">Retry</button>` : "Loading…"; return; }
    const col = CI[st.o], dir = st.d || (col.lo ? "asc" : "desc"), m = dir === "asc" ? 1 : -1;
    const q = fold(st.q.trim()), min = minOf();
    const hits = q ? new Set(D.pl.map((p, i) => (fold(p[1]).includes(q) ? i : -1)).filter((i) => i >= 0)) : null;
    const list = D.u[st.k].filter((u) => u[3] >= min && (!st.t || u[0] === st.t) && (!hits || u[1].some((i) => hits.has(i))))
      .map((u) => [u, col.f(u)]).filter((x) => x[1] != null).sort((a, b) => (a[1] - b[1]) * m || b[0][3] - a[0][3]).map((x) => x[0]);
    let cols = C.filter((c) => !c.v || c.v === st.v);
    // phones: the ranking column comes right after the unit, so it's on screen without scrolling sideways
    if (NARROW.matches) cols = [...cols.filter((c) => c.id === st.o), ...cols.filter((c) => c.id !== st.o)];
    const thead = $("thead", el);
    const hh = `<tr><th class="num" scope="col">#</th><th scope="col" class="pl-col">${esc(KIND[st.k].one[0].toUpperCase() + KIND[st.k].one.slice(1))}</th><th scope="col">Team</th>${cols.map((c) =>
      `<th scope="col" class="num${c.cls || ""}" data-col="${c.id}"><button type="button" class="sort" data-sort="${c.id}" title="${esc(c.n || c.a)}${c.lo ? " (lower is better)" : ""}">${esc(c.a)}</button></th>`).join("")}</tr>`;
    if (thead.dataset.h !== hh) { thead.innerHTML = hh; thead.dataset.h = hh; }
    $$("th[data-col]", thead).forEach((t) => {
      const on = t.dataset.col === st.o; t.classList.toggle("on", on);
      if (on) t.setAttribute("aria-sort", dir === "asc" ? "ascending" : "descending"); else t.removeAttribute("aria-sort");
    });
    const unit = (u) => {
      const ids = u[1];
      if (st.k !== "u") return ids.map((i) => plName(i, hits && hits.has(i))).join(SEP);
      const F = ids.filter((i) => D.pl[i][3] !== "D"), Dm = ids.filter((i) => D.pl[i][3] === "D");
      return `${F.map((i) => plName(i, hits && hits.has(i))).join(SEP)}<small>${Dm.map((i) => plName(i, hits && hits.has(i))).join(SEP)}</small>`;
    };
    const cell = (u, c) => {
      const v = c.f(u), on = c.id === st.o ? " on" : "";
      if (c.tip) return `<td class="num${on}" title="Own xGF% ${fmt(c, pct(u[6], u[7]))} · players' ratings predict ${u[11].toFixed(1)}">${on ? `<b>${fmt(c, v)}</b>` : fmt(c, v)}</td>`;
      return `<td class="num${c.cls || ""}${on}">${on ? `<b>${fmt(c, v)}</b>` : fmt(c, v)}</td>`;
    };
    $("tbody", el).innerHTML = list.slice(0, shown).map((u, i) => `<tr><td class="num rk">${i + 1}</td><th scope="row" class="pl-col">${unit(u)}</th>
      <td class="lu-tm"><img src="${LOGO}${u[0]}_light.svg" alt="${esc(u[0])}" width="24" height="16" loading="lazy"><span class="lu-ab">${esc(u[0])}</span></td>${cols.map((c) => cell(u, c)).join("")}</tr>`).join("")
      || `<tr><td colspan="${3 + cols.length}" class="lx-empty">No ${esc(KIND[st.k].pl)} match these filters${min > D.floor[st.k] ? `. Try a lower minimum TOI` : ""}.</td></tr>`;
    const nm = KIND[st.k].pl, one = KIND[st.k].one;
    $(".lx-count", el).innerHTML = `<b>${list.length.toLocaleString()}</b> ${list.length === 1 ? one : nm} · ${esc(st.s)}${st.t ? " · " + esc(CFG.teams[st.t] || st.t) : ""} · ${min}+ min together · sorted by <b>${esc(col.a)}</b>${dir === (col.lo ? "asc" : "desc") ? "" : " (reversed)"}`;
    $(".lx-more-w", el).innerHTML = list.length > shown ? `<button type="button" class="btn lx-more">Show ${Math.min(50, list.length - shown)} more of ${list.length.toLocaleString()}</button>` : "";
    save();
  }

  const fmtDay = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  async function setSeason(s) {
    st.s = s; D = null; err = ""; render();
    try {
      const d = await load(s);
      if (st.s !== s) return;
      D = d; render();
      const ls = $("#lu-season"), lt = $("#lu-thru");
      if (ls) ls.textContent = s;
      if (lt) lt.textContent = s === SEASONS[0] ? `Through ${fmtDay(d.through)}.` : "Full regular season.";
    }
    catch (e) { err = e.message; render(); }
  }

  // ---------- events ----------
  let tmo;
  el.addEventListener("input", (e) => {
    const c = e.target.closest("input[data-k]"); if (!c) return;
    clearTimeout(tmo);
    tmo = setTimeout(() => { st[c.dataset.k] = c.value; shown = 50; render(); }, 160);
  });
  el.addEventListener("change", (e) => {
    const c = e.target.closest("select[data-k]"); if (!c) return;
    shown = 50;
    if (c.dataset.k === "s") { st.m = ""; setSeason(c.value); return; }
    st[c.dataset.k] = c.dataset.k === "m" && D && +c.value === D.def_min[st.k] ? "" : c.value;
    render();
  });
  el.addEventListener("click", async (e) => {
    const s = e.target.closest("[data-sort]");
    if (s) {
      const id = s.dataset.sort, c = CI[id];
      if (id === st.o) { const cur = st.d || (c.lo ? "asc" : "desc"); st.d = cur === "desc" ? "asc" : "desc"; if (st.d === (c.lo ? "asc" : "desc")) st.d = ""; }
      else { st.o = id; st.d = ""; }
      shown = 50; render(); return;
    }
    const k = e.target.closest("[data-kind]");
    if (k) { st.k = k.dataset.kind; st.m = ""; shown = 50; track("select_content", { content_type: "nhl_lineups_kind", item_id: st.k }); render(); return; }
    const v = e.target.closest(".lu-view [data-v]");
    if (v) { st.v = v.dataset.v; if (CI[st.o].v && CI[st.o].v !== st.v) { st.o = DEF.o; st.d = ""; } render(); return; }
    if (e.target.closest(".lx-more")) { shown += 50; render(); return; }
    if (e.target.closest(".lu-retry")) { setSeason(st.s); return; }
    if (e.target.closest(".lx-reset")) { const s0 = st.s; Object.assign(st, DEF); shown = 50; if (s0 !== st.s) setSeason(st.s); else render(); return; }
    const cp = e.target.closest(".lx-copy");
    if (cp) {
      try { await navigator.clipboard.writeText(location.href); cp.textContent = "Copied ✓"; } catch { prompt("Copy this link", location.href); }
      track("share", { method: "copy", item_id: "nhl-lineups" });
      setTimeout(() => (cp.textContent = "Copy link"), 1600);
    }
  });
  NARROW.addEventListener?.("change", () => D && render());
  track("view_item", { items: [{ item_id: "nhl-lineups", item_name: "Best NHL lines", item_category: "hockey" }] });
  setSeason(st.s);
});
