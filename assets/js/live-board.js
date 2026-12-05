// Live "Points this season" board on /hockey/leaders/: the page is built from a snapshot, this re-ranks the board
// from data/season_nhl.json (written hourly by jobs/lines). Any failure: leave the static board as it is.
(async () => {
  const card = [...document.querySelectorAll("article.lb-card")].find((a) => /points this season/i.test(a.querySelector("h3")?.textContent || ""));
  const ol = card?.querySelector("ol.lb-list");
  if (!ol) return;
  const COL = {"ANA": "#F47A38", "BOS": "#FFB81C", "BUF": "#2A6EC2", "CGY": "#D2001C", "CAR": "#CE1126", "CHI": "#CF0A2C", "COL": "#8A2B4A", "CBJ": "#2B5BAD", "DAL": "#00845A", "DET": "#CE1126", "EDM": "#FF4C00", "FLA": "#C8102E", "LAK": "#A2AAAD", "MIN": "#1F7A4D", "MTL": "#AF1E2D", "NSH": "#FFB81C", "NJD": "#CE1126", "NYI": "#F47D30", "NYR": "#2E5EBF", "OTT": "#C52032", "PHI": "#F74902", "PIT": "#FCB514", "SJS": "#008C96", "SEA": "#99D9D9", "STL": "#2E5CB8", "TBL": "#2E62B5", "TOR": "#2E5DA8", "UTA": "#71AFE5", "VAN": "#00843D", "VGK": "#B4975A", "WSH": "#C8102E", "WPG": "#4B6A9B"};
  try {
    const [S, X] = await Promise.all([
      fetch("/data/season_nhl.json?t=" + Math.floor(Date.now() / 60000), { cache: "no-store" }).then((r) => r.json()),
      fetch("/data/hockey_search.json").then((r) => r.json()),
    ]);
    const name = {};
    X.forEach((x) => { const m = (x.href || "").match(/^\/hockey\/players\/([^/]+)\/$/); if (m) name[m[1]] = x.name; });
    const top = Object.entries(S.players || {}).filter(([s, p]) => name[s] && p.gp > 0)
      .sort((a, b) => b[1].p - a[1].p || b[1].g - a[1].g || a[1].gp - b[1].gp || name[a[0]].localeCompare(name[b[0]])).slice(0, 10);
    if (top.length < 10) return;
    const esc = SS.esc;
    ol.innerHTML = top.map(([s, p], i) => `<li><i>${i + 1}</i><a href="/hockey/players/${s}/"><span class="sw" style="background:${COL[p.t] || "#888"}"></span><span class="nm">${esc(name[s])}</span></a><small>${p.gp} GP</small><b>${p.p}</b></li>`).join("");
    const h = Math.round((Date.now() - new Date(S.updated)) / 3600e3);
    const lab = card.querySelector(".card-label");
    if (lab) lab.textContent = "P · " + (S.season || "2026-27") + " so far · updated " + (h < 1 ? "within the hour" : h + "h ago");
  } catch (e) { /* keep the static board */ }
})();
