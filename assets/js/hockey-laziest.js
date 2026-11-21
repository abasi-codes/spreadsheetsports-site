// Hockey: laziest player in the NHL (/hockey/laziest.html). Reads data/hockey_laziest.json (tools/page_hockey_laziest.py).
document.addEventListener("DOMContentLoaded", async () => {
  const { data, $, esc, embed, table, search, newsletter, reveal, SUB } = SS;
  const D = await data("hockey_laziest");
  $("#sub-page").href = SUB; newsletter($("#nl-page"));
  embed($("#video"), D.video);
  const link = (n, s) => (s ? `<a href="/hockey/players/${s}/">${esc(n)}</a>` : esc(n));
  const board = D.board.map((a) => Object.fromEntries(D.cols.map((k, i) => [k, a[i]])));
  const g2 = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(2);
  const dash = `<span class="dim">–</span>`;
  // one V5 season: [gap, GP, flag] with flag 0 = full weight, 1 = injury season (half weight), 2 = too few games to count
  const season = (s) => !s ? dash
    : s[2] === 2 ? `<span class="dim" title="${s[1]} GP: too few games to count">${s[1]} GP</span>`
    : `<span title="${s[1]} GP${s[2] === 1 ? ", injury season: half weight" : ""}">${g2(s[0])}${s[2] === 1 ? "*" : ""}</span>`;
  const sv = (s) => (s && s[2] !== 2 ? s[0] : null);   // seasons that don't count sort last (site.js table)

  const cols = [
    { key: "r", label: "#", num: true, asc: true },
    { key: "n", label: "Player", asc: true, fmt: (r) => `${link(r.n, r.s)} <span class="dim mono lz-meta">${esc(r.pos)} · ${esc(r.team)} · age ${r.age}</span>` },
    { key: "sc", label: "Effort gap", num: true, asc: true, fmt: (r) => `<b>${g2(r.sc)}</b>` },
    { key: "s1", label: "23-24", num: true, asc: true, sortVal: (r) => sv(r.s1), fmt: (r) => season(r.s1) },
    { key: "s2", label: "24-25", num: true, asc: true, sortVal: (r) => sv(r.s2), fmt: (r) => season(r.s2) },
    { key: "s3", label: "25-26", num: true, asc: true, sortVal: (r) => sv(r.s3), fmt: (r) => season(r.s3) },
    { key: "cg", label: "This season", num: true, asc: true, sortVal: (r) => r.cg,
      fmt: (r) => (r.cg != null ? `${g2(r.cg)} <span class="dim">${r.cgp} GP</span>` : dash) },
    { key: "es", label: "ES miles/60", num: true, asc: true, fmt: (r) => (r.es != null ? r.es.toFixed(2) : dash) },
    { key: "ts", label: "Top speed", num: true, asc: true, fmt: (r) => (r.ts != null ? `${r.ts.toFixed(1)} mph` : dash) },
    { key: "b22", label: "22+ mph bursts", num: true, asc: true, fmt: (r) => (r.b22 != null ? r.b22 : dash) },
  ];
  const all = () => { table($("#rows"), cols, board, { sort: "r", dir: 1, limit: 25 }); $("#find-clear").hidden = true; };
  all();
  $("#find-clear").addEventListener("click", all);
  search($("#find"), board.map((r) => ({ name: r.n, meta: `#${r.r} of ${D.n} · ${r.team}` })), (p) => {
    table($("#rows"), cols, board.filter((r) => r.n === p.name), { sort: "r", dir: 1 });
    $("#find-clear").hidden = false;
  }, "Find any of the " + D.n + " forwards…", { cycle: ["Alex Ovechkin", "Zach Hyman", "Brady Tkachuk", "Auston Matthews"] });
  reveal();   // cards are added after site.js's first reveal pass
});
