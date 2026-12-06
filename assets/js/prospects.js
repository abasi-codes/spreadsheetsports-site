// 2027 NHL Draft consensus big board: sort + filter a static table (all data is in the HTML; this only re-orders / hides rows).
(() => {
  const tbl = document.getElementById("pr-table");
  if (!tbl) return;
  const tb = tbl.tBodies[0];
  const rows = [...tb.rows];
  const ths = [...tbl.querySelectorAll("thead th[data-k]")];
  const count = document.getElementById("pr-count");
  const empty = document.getElementById("pr-empty");
  const lg = document.getElementById("pr-lg");
  const ct = document.getElementById("pr-ct");
  const q = document.getElementById("pr-q");
  const chips = [...document.querySelectorAll(".pr-chip")];
  let pos = "";
  let sorted = { k: 0, dir: "ascending" };

  const val = (cell) => {
    const v = cell ? cell.getAttribute("data-v") : "";
    const n = parseFloat(v);
    return v !== null && v !== "" && !isNaN(n) && /^-?[\d.]+$/.test(v) ? n : (v || "").toLowerCase();
  };
  const cmp = (a, b) => (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b)));
  const fold = (s) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z ]/g, "");

  const sortBy = (k, dir) => {
    sorted = { k, dir };
    ths.forEach((x) => x.removeAttribute("aria-sort"));
    ths[k].setAttribute("aria-sort", dir);
    const sgn = dir === "ascending" ? 1 : -1;
    rows.sort((a, b) => {
      const x = val(a.cells[k]), y = val(b.cells[k]);
      // missing numbers (-1, e.g. a goalie's goals) always sink to the bottom
      if (x === -1 && y !== -1) return 1;
      if (y === -1 && x !== -1) return -1;
      return sgn * cmp(x, y) || val(a.cells[0]) - val(b.cells[0]);
    });
    rows.forEach((r) => tb.appendChild(r));
    tbl.querySelectorAll("td.on").forEach((td) => td.classList.remove("on"));
    if (k > 0) rows.forEach((r) => r.cells[k] && r.cells[k].classList.add("on"));
    cut();
  };

  const filter = () => {
    const l = lg ? lg.value : "";
    const c = ct ? ct.value : "";
    const s = q ? fold(q.value.trim()) : "";
    let n = 0;
    rows.forEach((r) => {
      const d = r.dataset;
      let ok = !pos || (pos === "F" ? d.fpos === "F" : d.pos === pos);
      if (ok && l) ok = l.startsWith("grp:") ? d.grp === l.slice(4) : d.lg === l.slice(3);
      if (ok && c) ok = d.ctry === c;
      if (ok && s) ok = d.name.includes(s);
      r.hidden = !ok;
      if (ok) n++;
    });
    if (count) count.textContent = n + (n === 1 ? " prospect" : " prospects");
    if (empty) empty.hidden = n > 0;
    cut();
  };

  // the first-round line only means something on the full board in consensus order
  const cut = () => {
    const full = rows.every((r) => !r.hidden);
    tbl.classList.toggle("cut-on", full && sorted.k === 0 && sorted.dir === "ascending");
  };

  ths.forEach((th) => {
    const btn = th.querySelector("button.sort");
    if (!btn) return;
    btn.addEventListener("click", () => {
      const k = +th.dataset.k;
      const cur = th.getAttribute("aria-sort");
      const dir = cur ? (cur === "descending" ? "ascending" : "descending") : (th.dataset.desc ? "descending" : "ascending");
      sortBy(k, dir);
    });
  });
  chips.forEach((b) => b.addEventListener("click", () => {
    pos = b.dataset.pos;
    chips.forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
    filter();
  }));
  if (lg) lg.addEventListener("change", filter);
  if (ct) ct.addEventListener("change", filter);
  if (q) q.addEventListener("input", filter);
  cut();
})();
