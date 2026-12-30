// Hockey: softest player in the NHL (/hockey/softest.html). Reads data/hockey_softest.json (tools/page_hockey_softest.py).
// /hockey/softest.html#Artemi-Panarin opens that player's card (any case, with or without accents and dots).
document.addEventListener("DOMContentLoaded", async () => {
  const { data, $, esc, ord, fold, embed, table, search, newsletter, reveal, track, SUB } = SS;
  $("#sub-page").href = SUB; newsletter($("#nl-page"));
  const D = await data("hockey_softest");
  embed($("#video"), D.video);
  const obj = (cols) => (a) => Object.fromEntries(cols.map((k, i) => [k, a[i]]));
  const board = D.board.map(obj(D.cols)), defence = D.d.map(obj(D.dcols)), short = D.short.map(obj(D.scols));
  const key = (r) => r.key || r.n.replace(/\s+/g, "-");
  const norm = (s) => fold(s).replace(/[^a-z0-9]/g, "");
  const link = (r) => (r.s ? `<a href="/hockey/players/${r.s}/">${esc(r.n)}</a>` : esc(r.n));
  const why = (r) => `<a class="sf-why" href="#${esc(key(r))}">why?</a>`;
  const g2 = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(2);
  const num = (v) => v.toLocaleString("en-US");
  const list = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
  const PARTS = ["Hits thrown", "Hits taken", "Shots blocked", "Shots from in front"];
  const low = PARTS.map((t) => t.toLowerCase());

  const place = (r) => (r.r === 1 ? "The softest forward for his job in the final model."
    : r.r === D.n ? "The least soft forward for his job in the final model."
    : `${r.r - 1} ${r.r === 2 ? "forward is softer for his" : "forwards are softer for their"} job, and ${D.n - r.r} ${D.n - r.r === 1 ? "is" : "are"} less soft.`);
  const forward = (r) => {
    const less = low.filter((_, i) => r.a[i] < r.e[i] * 0.95), more = low.filter((_, i) => r.a[i] > r.e[i] * 1.05);
    const count = (i) => `${num(r.c[i])}${i === 2 && r.pk ? ` + ${r.pk} on the penalty kill` : ""} · ${r.p[i].toFixed(2)} per 60 (average ${D.avg[i].toFixed(2)})`;
    return `<div class="card"><div class="sf-top"><div class="sf-big">#${r.r}<small>of ${D.n}</small></div>
      <div><h2>${link(r)}</h2><p class="dim mono">${r.pos} · ${r.team} · ${r.gp} games · ${num(r.min)} min at 5-on-5</p></div></div>
      <p class="sf-say">${place(r)}${less.length || more.length ? ` Next to what his job asks, he's ${[less.length && `low on ${list(less)}`, more.length && `high on ${list(more)}`].filter(Boolean).join(", but ")}.` : ""}</p>
      <div class="table-wrap"><table class="sf-parts"><thead><tr><th>100% = average forward</th><th class="num">He does</th><th class="num">Job asks</th><th class="num">Softness rank</th></tr></thead><tbody>
      ${PARTS.map((t, i) => `<tr><td><b>${t}</b><small>${count(i)}</small></td><td class="num"><b>${r.a[i]}%</b></td><td class="num">${r.e[i]}%</td><td class="num">#${r.k[i]}</td></tr>`).join("")}</tbody></table></div>
      <p class="sf-foot dim">Counts are since October 2024. The percentages adjust for the arena, puck time and team, and recent seasons count more. Softness rank = that part alone, for his job, out of ${D.n}.
      Before I adjusted for his job he was ${ord(r.r5)}. On this season's games only, he's ${ord(r.r26)}.</p></div>`;
  };
  // 1,000+ minutes since October 2024 but under 200 this season: plain counts only, no rank and no job numbers
  const unranked = (r) => `<div class="card"><div class="sf-top"><div class="sf-big">–<small>not ranked</small></div>
      <div><h2>${link(r)}</h2><p class="dim mono">${r.pos} · ${r.team} · ${r.gp} games · ${num(r.min)} min at 5-on-5</p></div></div>
      <p class="sf-say"><b>Not ranked: hasn't played enough this season.</b> The model needs 200 minutes at 5-on-5 this season, and he had ${r.cur} through December 28. ${esc(r.note)}</p>
      <div class="table-wrap"><table class="sf-parts"><thead><tr><th>Since October 2024</th><th class="num">Total</th><th class="num">Per 60</th><th class="num">Average forward</th></tr></thead><tbody>
      ${PARTS.map((t, i) => `<tr><td><b>${t}</b>${i === 2 && r.pk ? `<small>plus ${r.pk} on the penalty kill</small>` : ""}</td><td class="num">${num(r.c[i])}</td><td class="num"><b>${r.p[i].toFixed(2)}</b></td><td class="num">${D.avg[i].toFixed(2)}</td></tr>`).join("")}</tbody></table></div>
      <p class="sf-foot dim">Plain 5-on-5 counts, before any adjustment for his arena, team or job.</p></div>`;
  const defender = (r) => `<div class="card"><div class="sf-top"><div class="sf-big">D<small>not ranked</small></div>
      <div><h2>${link(r)}</h2><p class="dim mono">D · ${r.team} · ${r.gp} games</p></div></div>
      <p class="sf-say">Not ranked: the final version only ranks forwards, because a defenceman's job is so different. ${r.r1 ? `In version 1, which only counts hits thrown, he had the ${r.r1 === 1 ? "fewest" : `${ord(r.r1)} fewest`} of ${D.nv1} skaters. ` : ""}He's thrown ${num(r.h)} hits since October 2024, or ${r.h60.toFixed(2)} for every 60 minutes.</p></div>`;

  const all = [...board, ...short, ...defence];
  const open = (r, { scroll = true, push = true, jump = false } = {}) => {
    $("#card").innerHTML = r.r ? forward(r) : r.c ? unranked(r) : defender(r);
    if (push) history.replaceState(null, "", "#" + key(r));
    if (scroll) $("#card").scrollIntoView({ block: "start", behavior: jump || matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    track("select_content", { content_type: "softest_player", item_id: key(r) });
  };
  const find = (h) => { let k = h; try { k = decodeURIComponent(h); } catch {} k = norm(k.replace(/^#/, "")); return k && all.find((r) => norm(key(r)) === k); };

  search($("#find"), all.map((r) => ({ name: r.n, meta: r.r ? `#${r.r} of ${D.n} · ${r.team}` : r.c ? `${r.team} · not ranked` : `D · ${r.team} · not ranked`, row: r })), (p) => open(p.row, { scroll: false }),
    "Find any NHL player…", { big: true, cycle: ["Artemi Panarin", "Connor McDavid", "Auston Matthews", "Elias Pettersson"] });
  const none = SS.h(`<p class="muted" id="none" style="font-size:14px;margin:12px 2px 0" hidden>Not in the ranking. It only covers forwards with 1,000 minutes at 5-on-5 since October 2024, including 200 this season.</p>`);
  $("#find").after(none);
  $("#find input").addEventListener("input", (e) => { const q = fold(e.target.value.trim()); none.hidden = !q || all.some((r) => fold(r.n).includes(q)); });

  const p60 = (i, label) => ({ key: "p" + i, label, num: true, asc: true, sortVal: (r) => r.p[i], fmt: (r) => r.p[i].toFixed(2) });
  table($("#rows"), [
    { key: "r", label: "#", num: true, asc: true },
    { key: "n", label: "Player", asc: true, fmt: (r) => `${link(r)} <span class="dim mono lz-meta">${r.pos} · ${r.team} · ${why(r)}</span>` },
    { key: "sc", label: "Score", num: true, fmt: (r) => `<b>${g2(r.sc)}</b>` },
    p60(0, "Hits thrown/60"), p60(1, "Hits taken/60"), p60(2, "Blocks/60"), p60(3, "Shots in front/60"),
    { key: "r5", label: "Before job", num: true, asc: true, fmt: (r) => "#" + r.r5 },
    { key: "r26", label: "This season", num: true, asc: true, fmt: (r) => "#" + r.r26 },
  ], board, { sort: "r", dir: 1, limit: 25 });

  document.addEventListener("click", (e) => { const a = e.target.closest("a.sf-why"); const r = a && find(a.getAttribute("href")); if (r) { e.preventDefault(); open(r); } });
  addEventListener("hashchange", () => { const r = find(location.hash); if (r) open(r, { push: false }); });
  const hit = find(location.hash);
  if (hit) {
    open(hit, { push: false, jump: true });
    document.fonts?.ready.then(() => { if (scrollY < innerHeight) $("#card").scrollIntoView({ block: "start", behavior: "instant" }); });   // the headline font can move the card
  }
  reveal();   // cards are added after site.js's first reveal pass
});
