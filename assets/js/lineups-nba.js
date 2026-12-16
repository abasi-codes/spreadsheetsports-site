// NBA Best Lineups (/lineups/): every 5-, 3- and 2-man unit, sortable and filterable. Every setting lives in the URL.
// Data: data/lineups_nba_{season}_{size}.json (tools/page_nba_lineups.py, numbers from ~/nba-lineups/build.py).
document.addEventListener("DOMContentLoaded", async () => {
  const { $, $$, esc, track } = SS;
  const el = $("#lu"); if (!el) return;
  const CUR = el.dataset.cur, VER = el.dataset.v;
  const SEASONS = [CUR, "2025-26"];
  const cache = {};
  const load = (s, n) => (cache[s + n] ||= fetch(`/data/lineups_nba_${s}_${n}.json?v=${VER}`)
    .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .catch((e) => { delete cache[s + n]; throw e; }));
  const MINUS = "−";
  const sg = (v) => (v == null ? "–" : (v > 0 ? "+" : v < 0 ? MINUS : "") + Math.abs(v).toFixed(1));
  const f1 = (v) => (v == null ? "–" : v.toFixed(1));
  const pm = (v) => (v > 0 ? "+" : v < 0 ? MINUS : "") + Math.abs(v);
  const MINS = [10, 25, 50, 100, 150, 200, 300, 500];

  // columns: key, header, sub-label, lower-is-better, formatter, class
  const COLS = [
    { k: "adj", h: "Adj Net", s: "sample-adjusted", f: sg },
    { k: "net", h: "NetRtg", s: "off − def", f: sg },
    { k: "min", h: "MIN", s: "minutes", f: (v) => v.toFixed(0) },
    { k: "gp", h: "GP", s: "games" },
    { k: "ortg", h: "OffRtg", s: "pts/100 poss", f: f1 },
    { k: "drtg", h: "DefRtg", s: "allowed/100", low: 1, f: f1 },
    { k: "pace", h: "Pace", s: "poss/48", f: f1 },
    { k: "efg", h: "eFG%", s: "own", f: f1 },
    { k: "oefg", h: "Opp eFG%", s: "allowed", low: 1, f: f1 },
    { k: "poss", h: "Poss", s: "possessions", opt: 1 },
    { k: "pm", h: "+/-", s: "points", f: pm, opt: 1 },
  ];
  const CK = Object.fromEntries(COLS.map((c) => [c.k, c]));

  // ---------- state <-> URL ----------
  const DEF = { season: CUR, size: "5", team: "", min: "", q: "", sort: "adj", dir: "" };
  const st = { ...DEF };
  const P = new URLSearchParams(location.search);
  for (const k in DEF) if (P.has(k)) st[k] = P.get(k);
  if (!SEASONS.includes(st.season)) st.season = CUR;
  if (!["5", "3", "2"].includes(st.size)) st.size = "5";
  if (!CK[st.sort]) st.sort = "adj";
  const save = () => {
    const u = new URLSearchParams();
    for (const k in DEF) if (st[k] !== DEF[k] && st[k] !== "") u.set(k, st[k]);
    history.replaceState(null, "", location.pathname + (u.toString() ? "?" + u : "") + location.hash);
  };

  // ---------- controls ----------
  const opt = (v, lab, cur) => `<option value="${esc(v)}"${String(cur) === String(v) ? " selected" : ""}>${esc(lab)}</option>`;
  const label = { 5: "5-man lineups", 3: "3-man groups", 2: "2-man pairs" };
  el.innerHTML = `
    <div class="lx-controls lu-controls">
      <label class="lx-f"><span>Season</span><select data-k="season">${SEASONS.map((s) => opt(s, s === CUR ? `${s} (so far)` : s, st.season)).join("")}</select></label>
      <label class="lx-f"><span>Team</span><select data-k="team"><option value="">All teams</option></select></label>
      <label class="lx-f"><span>Min. minutes</span><select data-k="min"></select></label>
      <label class="lx-f wide search-f"><span>Player</span><input type="search" placeholder="Lineups with… e.g. Wembanyama" data-k="q" autocomplete="off"></label>
    </div>
    <div class="lx-bar"><div class="seg mx-seg lu-size" role="radiogroup" aria-label="Lineup size">${["5", "3", "2"].map((n) => `<button type="button" role="radio" data-n="${n}">${label[n]}</button>`).join("")}</div></div>
    <div class="lx-meta"><p class="lx-count" aria-live="polite">Loading…</p><button type="button" class="btn ghost sm lx-copy">Copy link to this view</button><button type="button" class="btn ghost sm lx-reset">Reset</button></div>
    <div class="stat-scroll lx-scroll" tabindex="0" role="region" aria-label="Lineups"><table class="stat-table lx-table lu-table"><thead></thead><tbody></tbody></table></div>
    <div class="lx-more-w"></div>`;
  $('[data-k="q"]', el).value = st.q;

  let D = null, shown = 50, rows = [];
  const teamName = {};
  async function setData() {
    $(".lx-count", el).textContent = "Loading…";
    try { D = await load(st.season, st.size); }
    catch { $(".lx-count", el).innerHTML = `Couldn't load the lineups. <button type="button" class="btn ghost sm lu-retry">Try again</button>`; return false; }
    const C = Object.fromEntries(D.cols.map((c, i) => [c, i]));
    rows = D.rows.map((r) => { const o = {}; for (const c of D.cols) o[c] = r[C[c]]; o.names = o.p.map((i) => D.players[i]); o.key = o.names.map((n) => SS.fold(n[0])).join("|"); return o; });
    // team + minutes menus follow the data file
    const teams = [...new Set(rows.map((r) => r.t))].sort();
    $('[data-k="team"]', el).innerHTML = `<option value="">All teams</option>` + teams.map((t) => opt(t, D.teams?.[t]?.n || t, st.team)).join("");
    if (st.team && !teams.includes(st.team)) st.team = "";
    const mins = MINS.filter((m) => m >= D.floor);
    $('[data-k="min"]', el).innerHTML = mins.map((m) => opt(m, m + "+" + (m === D.defmin ? " (default)" : ""), st.min || D.defmin)).join("");
    return true;
  }

  const better = (k) => !CK[k].low;
  const lineupCell = (r) => {
    // short names; if two players in a unit share one (A. Thompson twins), show full names
    const sh = r.names.map((n) => n[1]); const dup = sh.filter((s, i) => sh.indexOf(s) !== i);
    const nm = r.names.map((n) => { const t = dup.includes(n[1]) ? n[0] : n[1];
      return n[2] ? `<a href="/players/${n[2]}/" title="${esc(n[0])}">${esc(t)}</a>` : `<span title="${esc(n[0])}">${esc(t)}</span>`; });
    return `<span class="lu-names">${nm.join(" · ")}</span><small><span class="lu-sw" style="background:${esc(D.teams?.[r.t]?.c || "")}"></span>${esc(r.t)}</small>`;
  };

  function render() {
    if (!D) return;
    const min = +(st.min || D.defmin), q = SS.fold(st.q.trim());
    const dir = st.dir || (better(st.sort) ? "desc" : "asc"), m = dir === "asc" ? 1 : -1;
    const list = rows.filter((r) => r.min >= min && (!st.team || r.t === st.team) && (!q || r.key.includes(q)))
      .sort((a, b) => { const x = a[st.sort], y = b[st.sort]; if (x == null || y == null) return (x == null) - (y == null); return (x - y) * m || b.min - a.min; });
    $$("[data-k]", el).forEach((c) => { const v = c.dataset.k === "min" ? String(st.min || D.defmin) : st[c.dataset.k]; if (c.value !== v && document.activeElement !== c) c.value = v; });
    $$(".lu-size button", el).forEach((b) => b.setAttribute("aria-checked", b.dataset.n === st.size));
    const th = (c) => `<th scope="col" class="num${c.opt ? " opt" : ""}${c.k === st.sort ? " on" : ""}"${c.k === st.sort ? ` aria-sort="${dir === "asc" ? "ascending" : "descending"}"` : ""}><button type="button" class="sort" data-sort="${c.k}" title="${esc(c.s)}">${esc(c.h)}<small>${esc(c.s)}</small></button></th>`;
    $("thead", el).innerHTML = `<tr><th class="num" scope="col">#</th><th scope="col" class="pl-col lu-col">${st.size === "5" ? "Lineup" : st.size === "3" ? "Trio" : "Pair"}</th>${COLS.map(th).join("")}</tr>`;
    const cell = (r, c) => {
      const v = r[c.k], on = c.k === st.sort ? " on" : "";
      let txt = c.f ? c.f(v) : v == null ? "–" : String(v), tip = "";
      if (c.k === "adj" && v != null) tip = ` title="Raw ${sg(r.net)} · these players' other minutes ${sg(r.prior)} · the unit's own numbers count ${Math.round(100 * r.w)}%"`;
      if (c.k === "adj" || c.k === "net") txt = `<span class="${v > 0 ? "lu-pos" : v < 0 ? "lu-neg" : ""}">${txt}</span>`;
      return `<td class="num${c.opt ? " opt" : ""}${on}"${tip}>${c.k === st.sort ? `<b>${txt}</b>` : txt}</td>`;
    };
    $("tbody", el).innerHTML = list.slice(0, shown).map((r, i) => `<tr><td class="num rk">${i + 1}</td><th scope="row" class="pl-col lu-col">${lineupCell(r)}</th>${COLS.map((c) => cell(r, c)).join("")}</tr>`).join("")
      || `<tr><td colspan="${2 + COLS.length}" class="lx-empty">No ${label[st.size].toLowerCase()} match these filters. Try fewer minutes or another player.</td></tr>`;
    const thru = D.through ? ` · through ${new Date(D.through + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : " · full season";
    $(".lx-count", el).innerHTML = `<b>${list.length}</b> ${label[st.size].toLowerCase()} · ${esc(st.season)}${thru} · ${min}+ min · ranked by <b>${esc(CK[st.sort].h)}</b>`;
    $(".lx-more-w", el).innerHTML = list.length > shown ? `<button type="button" class="btn lx-more">Show ${Math.min(50, list.length - shown)} more of ${list.length}</button>` : "";
    save();
  }

  // ---------- events ----------
  let tmo;
  el.addEventListener("input", (e) => {
    const c = e.target.closest("input[data-k]"); if (!c) return;
    clearTimeout(tmo); tmo = setTimeout(() => { st.q = c.value; shown = 50; render(); }, 160);
  });
  el.addEventListener("change", async (e) => {
    const c = e.target.closest("select[data-k]"); if (!c) return;
    const k = c.dataset.k; shown = 50;
    if (k === "min") st.min = c.value === String(D?.defmin) ? "" : c.value; else st[k] = c.value;
    if (k === "season") { st.min = ""; if (await setData()) render(); return; }
    render();
  });
  el.addEventListener("click", async (e) => {
    const s = e.target.closest("[data-sort]");
    if (s) { const k = s.dataset.sort;
      if (k === st.sort) { const cur = st.dir || (better(k) ? "desc" : "asc"); st.dir = cur === "desc" ? "asc" : "desc"; } else { st.sort = k; st.dir = ""; }
      shown = 50; render(); track("select_content", { content_type: "lineups_sort", item_id: k }); return; }
    const z = e.target.closest(".lu-size button");
    if (z) { if (z.dataset.n !== st.size) { st.size = z.dataset.n; st.min = ""; shown = 50; if (await setData()) render(); } return; }
    if (e.target.closest(".lx-more")) { shown += 50; render(); return; }
    if (e.target.closest(".lu-retry")) { if (await setData()) render(); return; }
    if (e.target.closest(".lx-reset")) { Object.assign(st, DEF); $('[data-k="q"]', el).value = ""; shown = 50; if (await setData()) render(); return; }
    const cp = e.target.closest(".lx-copy");
    if (cp) {
      try { await navigator.clipboard.writeText(location.href); cp.textContent = "Copied ✓"; } catch { prompt("Copy this link", location.href); }
      track("share", { method: "copy", item_id: "nba-lineups" });
      setTimeout(() => (cp.textContent = "Copy link to this view"), 1600);
    }
  });
  track("view_item", { items: [{ item_id: "nba-lineups", item_name: "NBA Best Lineups", item_category: "lineups" }] });
  if (await setData()) render();
});
