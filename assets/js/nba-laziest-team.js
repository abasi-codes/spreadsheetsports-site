// NBA: laziest team (/models/laziest-team.html). Reads data/nba_laziest_team.json (tools/page_nba_laziest_team.py).
document.addEventListener("DOMContentLoaded", async () => {
  const { data, $, esc, embed, table, newsletter, reveal, SUB } = SS;
  $("#sub-page").href = SUB; newsletter($("#nl-page"));
  const D = await data("nba_laziest_team");
  embed($("#video"), D.video);
  const g2 = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(2);
  table($("#rows"), [
    { key: "r", label: "#", num: true, asc: true },
    { key: "n", label: "Team", asc: true, fmt: (r) => `<a href="/teams/${r.s}/">${esc(r.n)}</a> <span class="dim mono lz-meta">${r.w}-${r.l}</span>` },
    { key: "g", label: "Effort gap", num: true, asc: true, fmt: (r) => `<b>${g2(r.g)}</b>` },
    ...[0, 1, 2, 3, 4].map((i) => ({ key: "v" + (i + 1), label: "V" + (i + 1), num: true, asc: true, sortVal: (r) => r.v[i], fmt: (r) => r.v[i] })),
    { key: "mi", label: "Miles/48", num: true, asc: true, fmt: (r) => r.mi.toFixed(1) },
    { key: "df", label: "Deflections", num: true, asc: true, fmt: (r) => r.df.toFixed(1) },
    { key: "ct", label: "Contested shots", num: true, asc: true, fmt: (r) => r.ct.toFixed(1) },
  ], D.board, { sort: "r", dir: 1 });
  reveal();
});
