// NBA free agents hub (/free-agents/): filters (type, position, team, name, two-way) over the static table, kept in the URL
// (?type=PO&pos=G&team=BOS&q=name&tw=1), zebra stripes for visible rows and a live count. Sorting is salary-cap.js (table.sc-sort).
(() => {
  const tbl = document.querySelector("table.nfa-hub[data-hub]");
  if (!tbl) return;
  const bar = document.querySelector(".fa-bar");
  const rows = Array.from(tbl.querySelectorAll("tbody tr.sc-r"));
  const tb = tbl.querySelector("tbody");
  const count = document.querySelector(".fa-count");
  const $ = (s) => bar.querySelector(s);
  const ctl = { type: $("[data-f=type]"), pos: $("[data-f=pos]"), team: $("[data-f=team]"), q: $("[data-f=q]"), tw: $("[data-f=tw]") };
  const fold = (s) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z ]/g, "");
  const empty = document.createElement("tr");
  empty.className = "fa-empty";
  const td = document.createElement("td");
  td.colSpan = tbl.querySelectorAll("thead th").length;
  td.textContent = "No 2027 free agents match these filters.";
  empty.appendChild(td);

  const P = new URLSearchParams(location.search);
  const pick = (sel, v) => { if (v && Array.from(sel.options).some((o) => o.value === v)) sel.value = v; };
  pick(ctl.type, (P.get("type") || P.get("status") || "").toUpperCase());
  pick(ctl.pos, (P.get("pos") || "").toUpperCase());
  pick(ctl.team, (P.get("team") || "").toUpperCase());
  ctl.q.value = P.get("q") || "";
  ctl.tw.checked = P.get("tw") === "1";

  const state = () => ({ type: ctl.type.value, pos: ctl.pos.value, team: ctl.team.value, q: fold(ctl.q.value).trim(), tw: ctl.tw.checked });
  const writeUrl = (s) => {
    const u = new URLSearchParams();
    if (s.type) u.set("type", s.type);
    if (s.pos) u.set("pos", s.pos);
    if (s.team) u.set("team", s.team);
    if (s.q) u.set("q", ctl.q.value.trim());
    if (s.tw) u.set("tw", "1");
    const qs = u.toString();
    history.replaceState(null, "", location.pathname + (qs ? "?" + qs : ""));
  };
  const zebra = () => { let i = 0; Array.from(tb.querySelectorAll("tr.sc-r")).forEach((r) => { if (!r.hidden) r.classList.toggle("z", i++ % 2 === 1); }); };
  const OPT = ["PO", "TO", "ETO"];

  function apply(push = true) {
    const s = state();
    let n = 0, hiddenTw = 0;
    const by = {};
    for (const r of rows) {
      const d = r.dataset;
      const typeOk = !s.type || (s.type === "OPT" ? OPT.includes(d.y) : d.y === s.type);
      const base = typeOk && (!s.pos || d.g === s.pos) && (!s.team || d.t === s.team) && (!s.q || fold(r.firstElementChild.textContent).includes(s.q));
      const show = base && (s.tw || d.w !== "1" || !!s.q);
      if (base && !show) hiddenTw++;
      r.hidden = !show;
      if (show) { n++; by[d.y] = (by[d.y] || 0) + 1; }
    }
    if (n) empty.remove(); else tb.appendChild(empty);
    zebra();
    const tname = s.team ? ctl.team.selectedOptions[0].textContent : "";
    const parts = [["UFA", "UFA"], ["RFA", "RFA"], ["PO", "player option"], ["TO", "team option"], ["ETO", "ETO"], ["FA", "status not reported"]]
      .filter(([k]) => by[k]).map(([k, l]) => by[k] + " " + l + (by[k] > 1 && l.endsWith("option") ? "s" : ""));
    count.textContent = "Showing " + n + " player" + (n === 1 ? "" : "s") + (tname ? " for the " + tname : "") + (parts.length ? ": " + parts.join(", ") : "")
      + (hiddenTw ? " · " + hiddenTw + " two-way hidden" : "");
    if (push) writeUrl(s);
  }
  for (const k of ["type", "pos", "team", "tw"]) ctl[k].addEventListener("change", () => apply());
  let t0; ctl.q.addEventListener("input", () => { clearTimeout(t0); t0 = setTimeout(apply, 120); });
  tbl.querySelectorAll("thead button.sort").forEach((b) => b.addEventListener("click", () => setTimeout(zebra, 0)));
  apply(false);
  if (typeof SS !== "undefined" && typeof SS.reveal === "function") SS.reveal();   // site.js (deferred, loads first)
})();
