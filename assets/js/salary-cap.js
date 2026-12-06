// NHL Salary Cap pages: sortable static tables (the data is in the HTML; this only re-orders rows).
// Team sheets sort inside each group (Forwards, Defense, ...); group headers and subtotal rows stay put.
(() => {
  const val = (td) => {
    // data-v when the text isn't the sort value; otherwise the cell's text (the free-agents table keeps its markup lean)
    let v = td ? (td.hasAttribute("data-v") ? td.getAttribute("data-v") : td.textContent.trim()) : "";
    if (v === "–") v = "-1";                                   // an empty cell sinks like data-v="-1"
    const n = parseFloat(v);
    return v !== null && v !== "" && !isNaN(n) && /^-?[\d.]+$/.test(v) ? n : (v || "").toLowerCase();
  };
  const cmp = (a, b) => (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b)));
  document.querySelectorAll("table.sc-sort").forEach((tbl) => {
    const ths = [...tbl.querySelectorAll("thead th[data-k]")];
    ths.forEach((th) => {
      const btn = th.querySelector("button.sort");
      if (!btn) return;
      btn.addEventListener("click", () => {
        const k = +th.dataset.k;
        const cur = th.getAttribute("aria-sort");
        const dir = cur ? (cur === "descending" ? "ascending" : "descending") : (th.dataset.desc ? "descending" : "ascending");
        ths.forEach((x) => x.removeAttribute("aria-sort"));
        th.setAttribute("aria-sort", dir);
        const sgn = dir === "ascending" ? 1 : -1;
        tbl.querySelectorAll("tbody").forEach((tb) => {
          const rows = [...tb.querySelectorAll("tr.sc-r")];
          if (rows.length < 2) return;
          const tail = tb.querySelector("tr.sc-st-row");
          rows.sort((a, b) => {
            const x = val(a.children[k]), y = val(b.children[k]);
            // empty seasons (-1) always sink to the bottom
            if (x === -1 && y !== -1) return 1;
            if (y === -1 && x !== -1) return -1;
            return sgn * cmp(x, y) || cmp(val(a.children[0]), val(b.children[0]));
          });
          rows.forEach((r) => tb.insertBefore(r, tail));
        });
        tbl.querySelectorAll("td.on").forEach((td) => td.classList.remove("on"));
        if (k > 0) tbl.querySelectorAll("tbody tr.sc-r").forEach((r) => r.children[k] && r.children[k].classList.add("on"));
      });
    });
    // initial highlight for the column the page was rendered sorted by
    const on = tbl.querySelector("thead th[aria-sort]");
    if (on && +on.dataset.k > 0) tbl.querySelectorAll("tbody tr.sc-r").forEach((r) => r.children[+on.dataset.k] && r.children[+on.dataset.k].classList.add("on"));
  });
})();
