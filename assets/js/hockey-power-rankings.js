// Hockey: NHL power rankings model (/hockey/power-rankings.html). Reads data/hockey_power_rankings.json (tools/page_hockey_power_rankings.py).
document.addEventListener("DOMContentLoaded", async () => {
  const { data, $, esc, embed, table, newsletter, reveal, ord, SUB } = SS;
  const D = await data("hockey_power_rankings");
  $("#sub-page").href = SUB; $("#sub-top").href = SUB; newsletter($("#nl-page"));
  embed($("#video"), D.video);
  const board = D.board.map((a) => Object.fromEntries(D.cols.map((k, i) => [k, a[i]])));
  board.forEach((r) => (r.mv = r.s - r.r));
  const logo = (t) => `<img src="https://assets.nhle.com/logos/nhl/svg/${t}_dark.svg" alt="" width="30" height="20" loading="lazy" decoding="async">`;
  const team = (r, short) => `<span class="pr-tm">${logo(r.t)}<span class="pr-nm">${esc(r.n)}</span>${short ? `<b class="pr-ab">${r.t}</b>` : ""}</span>`;
  const move = (m) => (m > 0 ? `<span class="pr-mv up" title="${m} spots higher than the standings">▲ ${m}</span>`
    : m < 0 ? `<span class="pr-mv down" title="${-m} spots lower than the standings">▼ ${-m}</span>` : `<span class="pr-mv eq" title="Same as the standings">—</span>`);
  // 10,000 simulated seasons: 0 or all of them is shown as a bound, not as 0% / 100%
  const odds = (p) => (p >= 100 ? ">99.9%" : p <= 0 ? "<0.1%" : `${p.toFixed(1)}%`);

  const cols = [
    { key: "r", label: "#", num: true, asc: true, fmt: (r) => `<b>${r.r}</b>` },
    { key: "n", label: "Team", asc: true, fmt: (r) => team(r, true) },
    { key: "s", label: "Standings", num: true, asc: true, fmt: (r) => ord(r.s) },
    { key: "mv", label: "Move", num: true, fmt: (r) => move(r.mv) },
    { key: "rec", label: "Record", num: true, sortVal: (r) => r.pp, fmt: (r) => `<span title="${r.gp} games played">${esc(r.rec)}</span>` },
    { key: "pts", label: "Points", num: true },
    { key: "proj", label: "Proj. points", num: true, fmt: (r) => `<span title="Middle 80% of simulations: ${r.p10}–${r.p90}">${r.proj}</span>` },
    { key: "po", label: "Playoffs", num: true, fmt: (r) => `<b>${odds(r.po)}</b>` },
  ];
  table($("#rows"), cols, board, { sort: "r", dir: 1 });

  // model rank vs standings rank: one row per team, 32nd on the left, 1st on the right
  const x = (k) => ((32 - k) / 31) * 100;
  const chart = (all) => {
    const list = board.filter((r) => all || Math.abs(r.mv) >= 4).sort((a, b) => b.mv - a.mv || a.r - b.r);
    const row = (r) => {
      const c = r.mv > 0 ? "up" : r.mv < 0 ? "down" : "eq";
      const a = Math.min(x(r.s), x(r.r)), b = Math.max(x(r.s), x(r.r));
      const tip = `${r.n}: ${ord(r.s)} in the standings, ${ord(r.r)} in my model`;
      return `<div class="pr-row" title="${esc(tip)}">${team(r, true)}
        <div class="pr-track" role="img" aria-label="${esc(tip)}">${r.mv ? `<span class="pr-seg ${c}" style="left:${a}%;width:${b - a}%"></span>` : ""}
          <i class="pr-dot std" style="left:${x(r.s)}%"></i><i class="pr-dot ${c}" style="left:${x(r.r)}%"></i></div>
        <div class="pr-lab">${r.mv > 0 ? "+" : r.mv < 0 ? "−" : ""}${Math.abs(r.mv) || "0"}<small>${ord(r.s)} → ${ord(r.r)}</small></div></div>`;
    };
    const ticks = [32, 24, 16, 8, 1].map((k, i, a) => `<span class="${i === 0 ? "first" : i === a.length - 1 ? "last" : k === 16 ? "" : "mid"}" style="left:${x(k)}%">${ord(k)}</span>`).join("");
    $("#chart").innerHTML = `<div class="pr-chart">${list.map(row).join("")}</div>
      <div class="pr-axis"><span></span><div class="pr-ticks">${ticks}<em>← worse</em><em class="r">better →</em></div><span></span></div>`;
    $("#chart-all").textContent = all ? `Show the ${board.filter((r) => Math.abs(r.mv) >= 4).length} biggest moves` : "Show all 32";
  };
  let all = false;
  chart(all);
  $("#chart-all").addEventListener("click", () => chart((all = !all)));
  reveal();   // cards are added after site.js's first reveal pass
});
