// Live 2026-27 boards on /hockey/analytics/ (points, shots on goal, time on ice per game). The page ships a server-rendered
// snapshot (tools/page_hockey_analytics.py); this re-ranks every table[data-live] from data/season_nhl.json (written hourly by
// jobs/lines) with the same sort and columns as the generator. Names come from data/hockey_search.json (same as live-board.js).
// Any failure, or fewer than 10 players: keep the static table.
(async () => {
  const tables = [...document.querySelectorAll("table[data-live]")];
  if (!tables.length || typeof SS === "undefined") return;
  const COL = {"ANA": "#F47A38", "BOS": "#FFB81C", "BUF": "#2A6EC2", "CGY": "#D2001C", "CAR": "#CE1126", "CHI": "#CF0A2C", "COL": "#8A2B4A", "CBJ": "#2B5BAD", "DAL": "#00845A", "DET": "#CE1126", "EDM": "#FF4C00", "FLA": "#C8102E", "LAK": "#A2AAAD", "MIN": "#1F7A4D", "MTL": "#AF1E2D", "NSH": "#FFB81C", "NJD": "#CE1126", "NYI": "#F47D30", "NYR": "#2E5EBF", "OTT": "#C52032", "PHI": "#F74902", "PIT": "#FCB514", "SJS": "#008C96", "SEA": "#99D9D9", "STL": "#2E5CB8", "TBL": "#2E62B5", "TOR": "#2E5DA8", "UTA": "#71AFE5", "VAN": "#00843D", "VGK": "#B4975A", "WSH": "#C8102E", "WPG": "#4B6A9B"};
  const MIN_GP_TOI = 10;
  try {
    const [S, X] = await Promise.all([
      fetch("/data/season_nhl.json?t=" + Math.floor(Date.now() / 60000), { cache: "no-store" }).then((r) => r.json()),
      fetch("/data/hockey_search.json").then((r) => r.json()),
    ]);
    const name = {};
    X.forEach((x) => { const m = (x.href || "").match(/^\/hockey\/players\/([^/]+)\/$/); if (m) name[m[1]] = x.name; });
    const esc = SS.esc;
    const toi = (t) => { const m = String(t || "").match(/^(\d+):(\d+)$/); return m ? +m[1] + +m[2] / 60 : null; };
    const mmss = (m) => { const s = Math.round(m * 60); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
    const pm = (x) => (x > 0 ? "+" + x : x < 0 ? "−" + Math.abs(x) : "0");
    const rows = Object.entries(S.players || {}).filter(([s, p]) => name[s] && p.gp > 0).map(([s, p]) => ({
      slug: s, name: name[s], team: String(p.t || "").split(",").pop(), gp: p.gp, g: p.g || 0, a: p.a || 0, p: p.p || 0, pm: p.pm || 0,
      sog: p.sog || 0, sh: p.sh, toi: toi(p.toi) }));
    const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);   // same order as Python's str sort
    const SPEC = {
      p: { sort: (a, b) => b.p - a.p || b.g - a.g || a.gp - b.gp || byName(a, b),
           cols: [["gp", 0], ["g", 0], ["a", 0], ["p", 1], [(r) => pm(r.pm), 0]] },
      sog: { sort: (a, b) => b.sog - a.sog || b.g - a.g || a.gp - b.gp || byName(a, b),
             cols: [["gp", 0], ["sog", 1], ["g", 0], [(r) => (r.sh != null && r.sog ? r.sh.toFixed(1) + "%" : "—"), 0]] },
      toi: { filter: (r) => r.gp >= MIN_GP_TOI && r.toi != null, sort: (a, b) => b.toi - a.toi || b.gp - a.gp || byName(a, b),
             cols: [["gp", 0], [(r) => mmss(r.toi), 1], ["p", 0]] },
    };
    const h = Math.round((Date.now() - new Date(S.updated)) / 3600e3);
    for (const t of tables) {
      const sp = SPEC[t.dataset.live];
      if (!sp) continue;
      const top = rows.filter(sp.filter || (() => true)).sort(sp.sort).slice(0, 10);
      if (top.length < 10) continue;
      t.querySelector("tbody").innerHTML = top.map((r, i) =>
        `<tr><td class="num rk">${i + 1}</td><th scope="row"><a href="/hockey/players/${r.slug}/"><span class="sw" style="background:${COL[r.team] || "#555"}"></span>${esc(r.name)}</a></th>` +
        `<td class="tm">${esc(r.team)}</td>` + sp.cols.map(([k, on]) => `<td class="num${on ? " on" : ""}">${esc(typeof k === "function" ? k(r) : r[k])}</td>`).join("") + "</tr>").join("");
      const lab = t.closest(".an-board")?.querySelector("[data-asof]");
      if (lab) lab.textContent = (S.season || "2026-27") + " so far · updated " + (h < 1 ? "within the hour" : h + "h ago") + (t.dataset.live === "toi" ? " · " + MIN_GP_TOI + "+ games" : "");
    }
  } catch (e) { /* keep the static tables */ }
})();
