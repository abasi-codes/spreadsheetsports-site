// Hockey: 2026-27 rookie board + Calder odds (/hockey/rookies.html). Reads data/hockey_rookies.json (tools/page_hockey_rookies.py).
document.addEventListener("DOMContentLoaded", async () => {
  const { data, $, $$, esc, embed, table, search, newsletter, reveal, SUB } = SS;
  const D = await data("hockey_rookies");
  $("#sub-page").href = SUB; newsletter($("#nl-page"));
  embed($("#video"), D.video);
  const link = (n, s) => (s ? `<a href="/hockey/players/${s}/">${esc(n)}</a>` : esc(n));
  const dash = `<span class="dim">–</span>`;
  const sg = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(2);
  const pc = (v) => (v == null ? dash : v < 0.001 ? `<span class="dim">&lt;0.1%</span>` : (100 * v).toFixed(1) + "%");
  const board = D.board;

  // ---------- offence vs defence chart ----------
  const pts = board.filter((r) => r.off != null);
  // drawn at the container's real width so text stays 11px on a phone (a fixed 920-wide viewBox shrinks to unreadable)
  let W = 920, H = 560;
  const M = { l: 58, r: 24, t: 24, b: 52 };
  const size = () => { W = Math.max(320, Math.min(1100, $("#chart").clientWidth || 920)); H = W < 640 ? Math.round(W * 1.25) : Math.round(Math.min(620, W * 0.6)); };
  const ext = (k) => { const v = pts.map((r) => r[k]); const lo = Math.min(...v, 0), hi = Math.max(...v, 0), pad = (hi - lo) * 0.08; return [lo - pad, hi + pad]; };
  const [x0, x1] = ext("off"), [y0, y1] = ext("de");
  const X = (v) => M.l + ((v - x0) / (x1 - x0)) * (W - M.l - M.r);
  const Y = (v) => H - M.b - ((v - y0) / (y1 - y0)) * (H - M.t - M.b);
  const ticks = (a, b) => { const out = []; const st = (b - a) > 1.6 ? 0.5 : 0.25; for (let t = Math.ceil(a / st) * st; t <= b + 1e-9; t += st) out.push(+t.toFixed(2)); return out; };
  // names always shown: the top 10 by Calder odds plus the 3 best and worst at each end
  const keyNames = new Set([...pts].sort((a, b) => (b.cal || 0) - (a.cal || 0)).slice(0, 10).map((r) => r.n));
  for (const k of ["off", "de"]) { const s = [...pts].sort((a, b) => a[k] - b[k]); [...s.slice(0, 2), ...s.slice(-2)].forEach((r) => keyNames.add(r.n)); }
  let sel = null;
  const chart = $("#chart");
  const short = (n) => n.replace(/^(\S)\S*\s/, "$1. ");
  // greedy label placement: selected first, then by Calder odds; each label tries right, left, above, below and
  // takes the first spot that hits no other label or dot (with "every name" on, the least-crowded spot instead)
  const place = (list, force) => {
    const boxes = [], out = [];
    const dotBox = pts.map((r) => [X(r.off) - 7, Y(r.de) - 7, X(r.off) + 7, Y(r.de) + 7]);
    const hit = (b, a) => !(b[2] < a[0] || b[0] > a[2] || b[3] < a[1] || b[1] > a[3]);
    for (const r of list) {
      const on = sel === r.n, t = short(r.n), w = t.length * (on ? 7.6 : 6.4) + 4, h = on ? 15 : 13, x = X(r.off), y = Y(r.de);
      const spots = [[x + 10, y - h / 2, "start"], [x - 10 - w, y - h / 2, "end"], [x - w / 2, y - 10 - h, "middle"], [x - w / 2, y + 10, "middle"]]
        .filter(([bx, by]) => bx > M.l - 4 && bx + w < W - 2 && by > 2 && by + h < H - M.b + 2);
      let best = null, bestN = 1e9;
      for (const [bx, by, anc] of spots) {
        const b = [bx, by, bx + w, by + h];
        const n = boxes.filter((a) => hit(b, a)).length * 3 + dotBox.filter((a) => hit(b, a)).length;
        if (n < bestN) { bestN = n; best = [b, anc]; } if (!n) break;
      }
      if (!best || (bestN && !force && !on)) continue;
      const [b, anc] = best; boxes.push(b);
      const tx = anc === "start" ? b[0] : anc === "end" ? b[2] : (b[0] + b[2]) / 2;
      out.push(`<text class="lbl${on ? " on" : ""}" x="${tx.toFixed(1)}" y="${(b[3] - 3).toFixed(1)}" text-anchor="${anc}">${esc(t)}</text>`);
    }
    return out.join("");
  };
  const draw = () => {
    size();
    const showAll = $("#all-names").checked;
    const order = [...pts].sort((a, b) => (b.n === sel) - (a.n === sel) || (keyNames.has(b.n) - keyNames.has(a.n)) || (b.cal || 0) - (a.cal || 0) || b.p - a.p);
    chart.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Rookie 5-on-5 offence vs defence">
      ${ticks(x0, x1).map((t) => `<line class="grid" x1="${X(t)}" x2="${X(t)}" y1="${M.t}" y2="${H - M.b}"/><text class="tick" x="${X(t)}" y="${H - M.b + 18}" text-anchor="middle">${sg(t)}</text>`).join("")}
      ${ticks(y0, y1).map((t) => `<line class="grid" y1="${Y(t)}" y2="${Y(t)}" x1="${M.l}" x2="${W - M.r}"/><text class="tick" x="${M.l - 8}" y="${Y(t) + 4}" text-anchor="end">${sg(t)}</text>`).join("")}
      <line class="zero" x1="${X(0)}" x2="${X(0)}" y1="${M.t}" y2="${H - M.b}"/><line class="zero" y1="${Y(0)}" y2="${Y(0)}" x1="${M.l}" x2="${W - M.r}"/>
      <text class="ql" x="${W - M.r - 6}" y="${M.t + 14}" text-anchor="end">${W < 640 ? "Both ends" : "Helps at both ends"}</text>
      <text class="ql" x="${M.l + 8}" y="${M.t + 14}">${W < 640 ? "Defence" : "Defence first"}</text>
      <text class="ql" x="${W - M.r - 6}" y="${H - M.b - 10}" text-anchor="end">${W < 640 ? "Offence" : "Offence first"}</text>
      <text class="ql" x="${M.l + 8}" y="${H - M.b - 10}">Underwater</text>
      <text class="axl" x="${(M.l + W - M.r) / 2}" y="${H - 10}" text-anchor="middle">${W < 640 ? "Offence →" : "Offence → more chances created with him on the ice"}</text>
      <text class="axl" transform="translate(16 ${(M.t + H - M.b) / 2}) rotate(-90)" text-anchor="middle">${W < 640 ? "Defence →" : "Defence → fewer chances allowed"}</text>
      ${pts.map((r) => `<circle class="dot ${r.pos === "D" ? "D" : "F"}${sel === r.n ? " on" : ""}" data-n="${esc(r.n)}" cx="${X(r.off)}" cy="${Y(r.de)}" r="${sel === r.n ? 9 : 6.5}"/>`).join("")}
      ${place(order.filter((r) => showAll || keyNames.has(r.n) || sel === r.n), showAll)}
    </svg><div class="rk-tip" hidden></div>`;
    const tip = $(".rk-tip", chart), svg = $("svg", chart);
    const show = (r, el) => {
      const b = svg.getBoundingClientRect(), c = el.getBoundingClientRect();
      tip.innerHTML = `<b>${esc(r.n)}</b><span>${r.pos} · ${r.team} · ${r.gp} GP · ${r.p} pts</span><span>Offence ${sg(r.off)} · Defence ${sg(r.de)}</span>${r.dr ? `<span>Deserves it: #${r.dr} of ${D.n_pool}</span>` : ""}`;
      tip.style.left = `${c.left - b.left + c.width / 2}px`; tip.style.top = `${c.top - b.top}px`; tip.hidden = false;
    };
    $$(".dot", chart).forEach((el) => {
      const r = pts.find((p) => p.n === el.dataset.n);
      el.addEventListener("mouseenter", () => show(r, el));
      el.addEventListener("mouseleave", () => { tip.hidden = true; });
      el.addEventListener("click", (e) => { e.stopPropagation(); sel = sel === r.n ? null : r.n; draw(); if (sel) show(r, $(`.dot[data-n="${CSS.escape(r.n)}"]`, chart)); });
    });
  };
  draw();
  $("#all-names").addEventListener("change", draw);
  let lastW = W; addEventListener("resize", () => { const w = $("#chart").clientWidth; if (Math.abs(w - lastW) > 30) { lastW = w; draw(); } });
  document.addEventListener("click", (e) => { if (sel && !chart.contains(e.target) && !$("#cfind").contains(e.target)) { sel = null; draw(); } });
  search($("#cfind"), pts.map((r) => ({ name: r.n, meta: `${r.pos} · ${r.team}` })), (p) => {
    sel = p.name; draw(); const el = $(`.dot[data-n="${CSS.escape(p.name)}"]`, chart); if (el) el.dispatchEvent(new Event("mouseenter"));
  }, "Find a rookie on the chart…");

  // ---------- skater table ----------
  const cols = [
    { key: "n", label: "Player", asc: true, fmt: (r) => `${link(r.n, r.s)} <span class="dim mono rk-meta">${esc(r.pos)} · ${esc(r.team)} · age ${r.age}</span>` },
    { key: "cal", label: "Calder odds", num: true, fmt: (r) => (r.cal != null ? `<b>${pc(r.cal)}</b>` : `<span class="dim">&lt;0.1%</span>`) },
    { key: "pp_", label: "Proj. points", num: true, fmt: (r) => (r.pp_ != null ? `${r.pp_} <span class="dim">${r.lo}–${r.hi}</span>` : dash) },
    { key: "gp", label: "GP", num: true },
    { key: "g", label: "G", num: true },
    { key: "a", label: "A", num: true },
    { key: "p", label: "P", num: true, fmt: (r) => `<b>${r.p}</b>` },
    { key: "pace", label: "84-game pace", num: true, fmt: (r) => (r.pace != null ? r.pace : dash) },
    { key: "toi", label: "TOI", num: true, fmt: (r) => r.toi.toFixed(1) },
    { key: "x5", label: "5v5 xG%", num: true, fmt: (r) => (r.x5 != null ? r.x5.toFixed(1) + "%" : dash) },
    { key: "off", label: "Offence", num: true, fmt: (r) => (r.off != null ? sg(r.off) : dash) },
    { key: "de", label: "Defence", num: true, fmt: (r) => (r.de != null ? sg(r.de) : dash) },
    { key: "dr", label: "Deserves", num: true, asc: true, fmt: (r) => (r.dr != null ? `#${r.dr}` : dash) },
    { key: "draft", label: "Drafted", asc: true, sortVal: (r) => (r.draft === "Undrafted" ? 9999 : +r.draft.split("#")[1]), fmt: (r) => `<span class="dim mono">${esc(r.draft)}</span>` },
  ];
  const all = () => { table($("#rows"), cols, board, { sort: "cal", dir: -1, limit: 25 }); $("#find-clear").hidden = true; };
  all();
  $("#find-clear").addEventListener("click", all);
  search($("#find"), board.map((r) => ({ name: r.n, meta: `${r.pos} · ${r.team} · ${r.p} pts` })), (p) => {
    table($("#rows"), cols, board.filter((r) => r.n === p.name), { sort: "cal" });
    $("#find-clear").hidden = false;
  }, `Find any of the ${D.n} rookies…`, { cycle: ["Gavin McKenna", "Ivar Stenberg", "Viggo Björck", "Porter Martone"] });

  // ---------- goalies ----------
  table($("#goalies"), [
    { key: "n", label: "Goalie", asc: true, fmt: (r) => `${link(r.n, r.s)} <span class="dim mono rk-meta">${esc(r.team)} · age ${r.age}</span>` },
    { key: "cal", label: "Calder odds", num: true, fmt: (r) => (r.cal != null ? `<b>${pc(r.cal)}</b>` : `<span class="dim">&lt;0.1%</span>`) },
    { key: "gp", label: "GP", num: true },
    { key: "w", label: "Record", num: true, fmt: (r) => `${r.w}-${r.l}-${r.otl}` },
    { key: "sv", label: "SV%", num: true, fmt: (r) => r.sv.toFixed(3).replace(/^0/, "") },
    { key: "gaa", label: "GAA", num: true, asc: true, fmt: (r) => r.gaa.toFixed(2) },
    { key: "so", label: "SO", num: true },
  ], D.goalies, { sort: "cal", dir: -1 });
  reveal();
});
