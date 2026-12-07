// Live 2026-27 boards on /analytics/ (NBA Analytics Explained). The page ships a server-rendered snapshot
// (tools/page_nba_analytics.py); this re-ranks every table[data-live] from data/season_nba.json and data/standings_nba.json
// (both written hourly by jobs/lines) with the same filters, sort and columns as the generator's live_sort().
// Names come from data/search.json. Any failure, or fewer than 10 rows: keep the static table.
(async () => {
  const tables = [...document.querySelectorAll("table[data-live]")];
  if (!tables.length || typeof SS === "undefined") return;
  const COL = {"ATL": "#E03A3E", "BOS": "#007A33", "BKN": "#777D84", "CHA": "#00788C", "CHI": "#CE1141", "CLE": "#860038", "DAL": "#0064B1", "DEN": "#FEC524", "DET": "#C8102E", "GSW": "#FFC72C", "HOU": "#CE1141", "IND": "#FDBB30", "LAC": "#C8102E", "LAL": "#FDB927", "MEM": "#5D76A9", "MIA": "#98002E", "MIL": "#00471B", "MIN": "#236192", "NOP": "#85714D", "NYK": "#F58426", "OKC": "#007AC1", "ORL": "#0077C0", "PHI": "#006BB6", "PHX": "#E56020", "POR": "#E03A3E", "SAC": "#5A2D81", "SAS": "#C4CED4", "TOR": "#CE1141", "UTA": "#F9A01B", "WAS": "#E31837"};
  const MIN_GP = 10;
  try {
    const stamp = "?t=" + Math.floor(Date.now() / 60000);
    const [S, ST, X] = await Promise.all([
      fetch("/data/season_nba.json" + stamp, { cache: "no-store" }).then((r) => r.json()),
      fetch("/data/standings_nba.json" + stamp, { cache: "no-store" }).then((r) => r.json()),
      fetch("/data/search.json").then((r) => r.json()),
    ]);
    const name = {};
    X.forEach((x) => { const m = (x.href || "").match(/^\/players\/([^/]+)\/$/); if (m) name[m[1]] = x.name; });
    const esc = SS.esc;
    const f1 = (x) => (x == null ? "—" : Number(x).toFixed(1));
    const sgn = (x) => { const s = Math.abs(x).toFixed(1); return Number(s) === 0 ? s : (x > 0 ? "+" : "−") + s; };
    const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);   // same order as Python's str sort
    const players = Object.entries(S.players || {}).filter(([s, p]) => name[s] && p.gp > 0).map(([s, p]) => ({
      slug: s, name: name[s], team: p.t || "", gp: p.gp, mpg: p.min || 0, ppg: p.pts || 0, rpg: p.reb || 0, apg: p.ast || 0, spg: p.stl || 0,
      bpg: p.blk || 0, tpg: p.tov || 0, fg3: p.fg3, fg3m: p.fg3m || 0, fg3a: p.fg3 && p.fg3m ? p.fg3m / (p.fg3 / 100) : 0 }));
    const teams = [];
    (ST.conferences || []).forEach((c) => c.teams.forEach((t) => teams.push({
      code: t.t, name: t.name, tslug: (S.teams || {})[t.t], w: t.w, l: t.l, diff: t.diff, ppg: parseFloat(t.ppg), opp: parseFloat(t.opp) })));
    const gp = (r) => r.gp >= MIN_GP;
    const SPEC = {
      pts: { rows: players, filter: gp, sort: (a, b) => b.ppg - a.ppg || b.gp - a.gp || byName(a, b),
             cols: [[(r) => r.gp, 0], [(r) => f1(r.mpg), 0], [(r) => f1(r.ppg), 1], [(r) => (r.mpg ? f1(r.ppg / r.mpg * 36) : "—"), 0]] },
      p36: { rows: players, filter: (r) => gp(r) && r.mpg >= 15, sort: (a, b) => b.ppg / b.mpg - a.ppg / a.mpg || b.gp - a.gp || byName(a, b),
             cols: [[(r) => r.gp, 0], [(r) => f1(r.mpg), 0], [(r) => f1(r.ppg), 0], [(r) => f1(r.ppg / r.mpg * 36), 1]] },
      reb: { rows: players, filter: gp, sort: (a, b) => b.rpg - a.rpg || b.gp - a.gp || byName(a, b),
             cols: [[(r) => r.gp, 0], [(r) => f1(r.mpg), 0], [(r) => f1(r.rpg), 1], [(r) => (r.mpg ? f1(r.rpg / r.mpg * 36) : "—"), 0]] },
      ast: { rows: players, filter: gp, sort: (a, b) => b.apg - a.apg || b.gp - a.gp || byName(a, b),
             cols: [[(r) => r.gp, 0], [(r) => f1(r.apg), 1], [(r) => f1(r.tpg), 0], [(r) => (r.tpg ? (r.apg / r.tpg).toFixed(2) : "—"), 0]] },
      stocks: { rows: players, filter: gp,
                sort: (a, b) => Math.round((b.spg + b.bpg) * 10) - Math.round((a.spg + a.bpg) * 10) || b.bpg - a.bpg || byName(a, b),
                cols: [[(r) => r.gp, 0], [(r) => f1(r.spg), 0], [(r) => f1(r.bpg), 0], [(r) => f1(r.spg + r.bpg), 1]] },
      fg3: { rows: players, filter: (r) => gp(r) && r.fg3a >= 4 && r.fg3 != null, sort: (a, b) => b.fg3 - a.fg3 || b.fg3a - a.fg3a || byName(a, b),
             cols: [[(r) => r.gp, 0], [(r) => f1(r.fg3m), 0], [(r) => f1(r.fg3a), 0], [(r) => f1(r.fg3) + "%", 1]] },
      diff: { rows: teams, team: true, sort: (a, b) => Math.round(b.diff * 10) - Math.round(a.diff * 10) || b.w - a.w || byName(a, b),
              cols: [[(r) => r.w + "-" + r.l, 0], [(r) => f1(r.ppg), 0], [(r) => f1(r.opp), 0], [(r) => sgn(r.diff), 1]] },
    };
    const h = Math.round((Date.now() - new Date(S.updated)) / 3600e3);
    const ago = h < 1 ? "within the hour" : h + "h ago";
    for (const t of tables) {
      const sp = SPEC[t.dataset.live];
      if (!sp) continue;
      const top = sp.rows.filter(sp.filter || (() => true)).sort(sp.sort).slice(0, 10);
      if (top.length < 10) continue;
      t.querySelector("tbody").innerHTML = top.map((r, i) => {
        const col = COL[sp.team ? r.code : r.team] || "#555";
        const sw = '<span class="sw" style="background:' + col + '"></span>';
        const href = sp.team ? (r.tslug ? "/teams/" + r.tslug + "/" : "") : "/players/" + r.slug + "/";
        const nm = href ? '<a href="' + href + '">' + sw + esc(r.name) + "</a>" : sw + esc(r.name);
        return '<tr><td class="num rk">' + (i + 1) + '</td><th scope="row">' + nm + "</th>" +
          (sp.team ? "" : '<td class="tm">' + esc(r.team) + "</td>") +
          sp.cols.map(([k, on]) => '<td class="num' + (on ? " on" : "") + '">' + esc(k(r)) + "</td>").join("") + "</tr>";
      }).join("");
      const box = t.closest(".an-board, details");
      const lab = box && box.querySelector("[data-asof]");
      if (lab) lab.textContent = (S.season || "2026-27") + " so far · updated " + ago + (sp.team ? "" : " · " + MIN_GP + "+ games");
    }
    if (SS.reveal) SS.reveal();
  } catch (e) { /* keep the static tables */ }
})();
