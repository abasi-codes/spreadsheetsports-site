// Top 100 NHL prospects, farm systems and team prospect pages: sort + filter a static table (all data is in the HTML).
(() => {
  const tbl = document.getElementById("tp-table");
  if (!tbl) return;
  const tb = tbl.tBodies[0];
  const rows = [...tb.rows];
  const ths = [...tbl.querySelectorAll("thead th[data-k]")];
  const count = document.getElementById("tp-count");
  const empty = document.getElementById("tp-empty");
  const sel = (id) => document.getElementById(id);
  const org = sel("tp-org"), lg = sel("tp-lg"), age = sel("tp-age"), eta = sel("tp-eta"), q = sel("tp-q");
  const chips = [...document.querySelectorAll(".tp-filters .pr-chip")];
  const word = count ? count.dataset.word || "prospects" : "";
  let pos = "";
  let sorted = { k: 0, dir: "ascending" };

  const val = (cell) => {
    const v = cell ? cell.getAttribute("data-v") : "";
    const n = parseFloat(v);
    return v !== null && v !== "" && !isNaN(n) && /^-?[\d.]+$/.test(v) ? n : (v || "").toLowerCase();
  };
  const cmp = (a, b) => (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b)));
  const fold = (s) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z ]/g, "");

  const cut = () => {
    const full = rows.every((r) => !r.hidden);
    tbl.classList.toggle("cut-on", full && sorted.k === 0 && sorted.dir === "ascending");
  };

  const sortBy = (k, dir) => {
    sorted = { k, dir };
    ths.forEach((x) => x.removeAttribute("aria-sort"));
    ths[k].setAttribute("aria-sort", dir);
    const sgn = dir === "ascending" ? 1 : -1;
    rows.sort((a, b) => {
      const x = val(a.cells[k]), y = val(b.cells[k]);
      // missing numbers (-1: a goalie's goals) always sink to the bottom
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
    const o = org ? org.value : "", l = lg ? lg.value : "", a = age ? age.value : "", t = eta ? eta.value : "";
    const s = q ? fold(q.value.trim()) : "";
    let n = 0;
    rows.forEach((r) => {
      const d = r.dataset;
      let ok = !pos || (pos === "F" ? d.fpos === "F" : d.pos === pos);
      if (ok && o) ok = d.org === o;
      if (ok && l) ok = d.grp === l;
      if (ok && a) ok = d.age === a;
      if (ok && t) ok = d.eta === t;
      if (ok && s) ok = d.name.includes(s);
      r.hidden = !ok;
      if (ok) n++;
    });
    if (count) count.textContent = n + " " + (n === 1 ? word.replace(/s$/, "") : word);
    if (empty) empty.hidden = n > 0;
    cut();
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
  [org, lg, age, eta].forEach((x) => x && x.addEventListener("change", filter));
  if (q) q.addEventListener("input", filter);
  // ?team=TOR preselects an organization on the Top 100
  try {
    const t = new URLSearchParams(location.search).get("team");
    if (t && org && [...org.options].some((x) => x.value === t.toUpperCase())) { org.value = t.toUpperCase(); filter(); }
  } catch (err) { /* ignore */ }
  cut();
})();
