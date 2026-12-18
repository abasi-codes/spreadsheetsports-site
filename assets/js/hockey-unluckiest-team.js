// Hockey: unluckiest NHL team ever (/hockey/unluckiest-team.html). Reads data/hockey_unluckiest_team.json (tools/page_hockey_unluckiest_team.py).
document.addEventListener("DOMContentLoaded", async () => {
  const { data, $, esc, embed, table, newsletter, SUB } = SS;
  const D = await data("hockey_unluckiest_team");
  $("#sub-page").href = SUB; newsletter($("#nl-page"));
  embed($("#video"), D.video);
  const logo = (t) => (t ? `<img src="https://assets.nhle.com/logos/nhl/svg/${t}_dark.svg" alt="" width="30" height="20" loading="lazy" decoding="async">` : `<span class="ut-nologo"></span>`);
  const team = (r) => `<span class="ut-nm">${logo(r.t)}${esc(r.n)}</span>`;

  table($("#rows"), [
    { key: "r", label: "#", num: true, asc: true, fmt: (r) => `${r.r}` },
    { key: "n", label: "Franchise", asc: true, fmt: team },
    { key: "lost", label: "Cups lost to luck", num: true, fmt: (r) => `<b>${r.lost.toFixed(2)}</b>` },
    { key: "ps", label: "Lost per season", num: true, sortVal: (r) => r.lost / r.seasons, fmt: (r) => `${(r.lost / r.seasons).toFixed(3)}` },
    { key: "won", label: "Cups won", num: true, fmt: (r) => `${r.won}` },
    { key: "seasons", label: "Seasons", num: true, fmt: (r) => `${r.seasons}` },
    { key: "po", label: "Playoff years", num: true, fmt: (r) => `${r.po}` },
  ], D.board, { sort: "lost", dir: -1 });

  table($("#uni"), [
    { key: "n", label: "Franchise", asc: true, fmt: team },
    { key: "win", label: "#1 in", num: true, fmt: (u) => `<b>${u.win.toFixed(1)}%</b>` },
    { key: "top3", label: "Top 3", num: true, fmt: (u) => `${u.top3.toFixed(1)}%` },
    { key: "med", label: "Median rank", num: true, asc: true, fmt: (u) => `${u.med}` },
  ], D.universes, { sort: "win", dir: -1 });
});
