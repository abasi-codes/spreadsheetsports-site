// NBA awards (/awards/**) + NBA history (/history/); mirrors assets/js/hockey-awards.js (same markup hooks): sort and filter static tables, the award picker on the hub
// grid, and the history tab bar. All data is in the HTML; nothing is fetched.
(() => {
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const fold = (s) => (s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z ]/g, "");
  const val = (cell) => {
    const v = cell ? cell.getAttribute("data-v") : null;
    if (v === null) return cell ? cell.textContent.trim().toLowerCase() : "";
    const n = parseFloat(v);
    return v !== "" && !isNaN(n) && /^-?[\d.]+$/.test(v) ? n : v.toLowerCase();
  };
  const cmp = (a, b) => (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b)));

  // ---- sortable tables
  $$('table[data-aw="sort"]').forEach((tbl) => {
    const tb = tbl.tBodies[0];
    const rows = [...tb.rows];
    const ths = $$("thead th[data-k]", tbl);
    if (!ths.length) return;
    const sortBy = (k, dir) => {
      ths.forEach((x) => x.removeAttribute("aria-sort"));
      ths[k].setAttribute("aria-sort", dir);
      const sgn = dir === "ascending" ? 1 : -1;
      // a season-gap row (lockout, no decision) only makes sense in season order
      rows.forEach((r) => { if (r.classList.contains("aw-gap")) r.classList.toggle("aw-sorted-out", k !== 0); });
      rows.sort((a, b) => {
        const x = val(a.cells[k]), y = val(b.cells[k]);
        if ((x === "" || x === "–") && y !== "") return 1;
        if ((y === "" || y === "–") && x !== "") return -1;
        return sgn * cmp(x, y) || cmp(val(b.cells[0]), val(a.cells[0]));
      });
      rows.forEach((r) => tb.appendChild(r));
      $$("td.on", tbl).forEach((td) => td.classList.remove("on"));
      if (k > 0) rows.forEach((r) => r.cells[k] && !r.classList.contains("aw-gap") && r.cells[k].classList.add("on"));
      tbl.dispatchEvent(new Event("aw:refilter"));
    };
    ths.forEach((th) => {
      const btn = th.querySelector("button.sort");
      if (!btn) return;
      btn.addEventListener("click", () => {
        const cur = th.getAttribute("aria-sort");
        sortBy(+th.dataset.k, cur ? (cur === "descending" ? "ascending" : "descending") : th.dataset.desc ? "descending" : "ascending");
      });
    });
  });

  // ---- filters (decade, name search, award picker on the hub grid)
  $$(".aw-filters[data-for]").forEach((box) => {
    const tbl = document.getElementById(box.dataset.for);
    if (!tbl) return;
    const rows = [...tbl.tBodies[0].rows];
    const dec = box.querySelector('[data-f="dec"]'), q = box.querySelector('[data-f="q"]'), aw = box.querySelector('[data-f="award"]');
    const count = box.querySelector("[data-count]");
    const empty = box.parentNode.querySelector("[data-empty]");
    const word = count ? count.dataset.word || "rows" : "";
    const run = () => {
      const d = dec ? dec.value : "", s = q ? fold(q.value.trim()) : "", a = aw ? aw.value : "main";
      const one = a !== "main" && a !== "all";
      if (aw) {
        tbl.classList.toggle("aw-all", a === "all" || one);
        tbl.classList.toggle("aw-one", one);
        $$("[data-col]", tbl).forEach((c) => c.classList.toggle("aw-off", one && c.dataset.col !== a));
      }
      let n = 0;
      rows.forEach((r) => {
        const gap = r.classList.contains("aw-gap");
        let ok = !d || r.dataset.dec === d;
        if (ok && s) {
          const cell = one ? r.querySelector('[data-col="' + a + '"]') : null;
          ok = gap ? false : (one ? fold(cell ? cell.textContent : "").includes(s) : (r.dataset.name || "").includes(s));
        }
        if (ok && one && !gap) { const cell = r.querySelector('[data-col="' + a + '"]'); ok = !!(cell && cell.textContent.trim()); }
        if (ok && r.classList.contains("aw-sorted-out")) ok = false;
        r.hidden = !ok;
        if (ok && !gap) n++;
      });
      if (count) count.textContent = n + " " + (n === 1 ? word.replace(/s$/, "") : word);
      if (empty) empty.hidden = n > 0;
    };
    [dec, q, aw].forEach((el) => el && el.addEventListener(el.tagName === "INPUT" ? "input" : "change", run));
    tbl.addEventListener("aw:refilter", run);
    run();
  });

  // ---- tab bars (history page): buttons[aria-controls] show one panel; #hash opens a tab
  $$(".hs-tabs").forEach((bar) => {
    const btns = $$("button[aria-controls]", bar);
    const show = (b, push) => {
      btns.forEach((x) => {
        const on = x === b;
        x.setAttribute("aria-selected", on ? "true" : "false");
        x.tabIndex = on ? 0 : -1;
        const p = document.getElementById(x.getAttribute("aria-controls"));
        if (p) p.hidden = !on;
      });
      if (push && history.replaceState) history.replaceState(null, "", "#" + b.dataset.hash);
    };
    btns.forEach((b, i) => {
      b.addEventListener("click", () => show(b, true));
      b.addEventListener("keydown", (ev) => {
        if (ev.key !== "ArrowRight" && ev.key !== "ArrowLeft") return;
        const nb = btns[(i + (ev.key === "ArrowRight" ? 1 : btns.length - 1)) % btns.length];
        nb.focus(); show(nb, true);
      });
    });
    const h = location.hash.slice(1);
    const hit = btns.find((b) => b.dataset.hash === h);
    if (hit) show(hit, false);
  });
})();
