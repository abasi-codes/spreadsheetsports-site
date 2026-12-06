// NHL free agents hub: filters (class, status, position, team, age, name, minor-leaguers) over the static table, kept in the URL
// (?class=2028&status=UFA&pos=D&team=TOR&age=26-29&q=name&all=1), zebra stripes for visible rows, and this season's stats
// refreshed from the hourly data/season_nhl.json. Sorting is salary-cap.js (table.sc-sort).
(() => {
  const tbl = document.querySelector("table.fa-table[data-hub]");
  if (!tbl) return;
  const bar = document.querySelector(".fa-bar");
  const rows = [...tbl.querySelectorAll("tbody tr.sc-r")];
  const tb = tbl.querySelector("tbody");
  const count = document.querySelector(".fa-count");
  const $ = (s) => bar.querySelector(s);
  const ctl = { cls: $("[data-f=cls]"), status: $("[data-f=status]"), pos: $("[data-f=pos]"), team: $("[data-f=team]"), age: $("[data-f=age]"), q: $("[data-f=q]"), all: $("[data-f=all]") };
  const fold = (s) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z ]/g, "");
  const empty = document.createElement("tr");
  empty.className = "fa-empty";
  empty.innerHTML = `<td colspan="${tbl.querySelectorAll("thead th").length}">No pending free agents match these filters.</td>`;

  // ---- state <-> URL
  const P = new URLSearchParams(location.search);
  const hashTeam = /^#[A-Z]{3}$/.test(location.hash) ? location.hash.slice(1) : "";
  const setSeg = (v) => ctl.cls.querySelectorAll("button").forEach((b) => b.setAttribute("aria-selected", b.dataset.v === v ? "true" : "false"));
  setSeg(P.get("class") === "2028" ? "2028" : "2027");
  const pick = (sel, v) => { if (v && [...sel.options].some((o) => o.value === v)) sel.value = v; };
  pick(ctl.status, (P.get("status") || "").toUpperCase());
  pick(ctl.pos, (P.get("pos") || "").toUpperCase());
  pick(ctl.team, (P.get("team") || hashTeam).toUpperCase());
  pick(ctl.age, P.get("age") || "");
  ctl.q.value = P.get("q") || "";
  ctl.all.checked = P.get("all") === "1";

  const state = () => ({
    cls: ctl.cls.querySelector('[aria-selected="true"]').dataset.v, status: ctl.status.value, pos: ctl.pos.value,
    team: ctl.team.value, age: ctl.age.value, q: fold(ctl.q.value).trim(), all: ctl.all.checked,
  });
  const writeUrl = (s) => {
    const u = new URLSearchParams();
    if (s.cls !== "2027") u.set("class", s.cls);
    if (s.status) u.set("status", s.status);
    if (s.pos) u.set("pos", s.pos);
    if (s.team) u.set("team", s.team);
    if (s.age) u.set("age", s.age);
    if (s.q) u.set("q", ctl.q.value.trim());
    if (s.all) u.set("all", "1");
    const qs = u.toString();
    history.replaceState(null, "", location.pathname + (qs ? "?" + qs : ""));
  };

  const zebra = () => { let i = 0; [...tb.querySelectorAll("tr.sc-r")].forEach((r) => { if (!r.hidden) r.classList.toggle("z", i++ % 2 === 1); }); };

  function apply(push = true) {
    const s = state();
    const [lo, hi] = s.age ? s.age.split("-").map(Number) : [0, 99];
    let n = 0, ufa = 0, rfa = 0, minors = 0;
    for (const r of rows) {
      const d = r.dataset;
      const base = d.c === s.cls && (!s.status || d.s === s.status) && (!s.pos || d.g === s.pos) && (!s.team || d.t === s.team)
        && (+d.a >= lo && +d.a <= hi) && (!s.q || fold(r.firstElementChild.textContent).includes(s.q));
      const show = base && (s.all || d.r === "nhl" || !!s.q);
      if (base && !show) minors++;
      r.hidden = !show;
      if (show) { n++; if (d.s === "UFA") ufa++; else if (d.s === "RFA") rfa++; }
    }
    if (n) empty.remove(); else tb.appendChild(empty);
    tbl.classList.toggle("fa-only-g", s.pos === "G");
    tbl.classList.toggle("fa-only-sk", s.pos !== "G");       // W and SV% only in the Goalies view (keeps the sheet inside 1280)
    zebra();
    const tname = s.team ? ctl.team.selectedOptions[0].textContent : "";
    count.innerHTML = `Showing <b>${n}</b> pending ${s.cls} free agent${n === 1 ? "" : "s"}${tname ? " for the " + tname : ""}: <b>${ufa}</b> UFA, <b>${rfa}</b> RFA`
      + (minors ? ` · ${minors} in the minors or junior hidden (tick “Include minor-leaguers”)` : "");
    if (push) writeUrl(s);
  }

  ctl.cls.addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (!b) return; setSeg(b.dataset.v); apply(); });
  for (const k of ["status", "pos", "team", "age", "all"]) ctl[k].addEventListener("change", () => apply());
  let t0; ctl.q.addEventListener("input", () => { clearTimeout(t0); t0 = setTimeout(apply, 120); });
  // sorting (salary-cap.js) re-orders rows: re-stripe afterwards
  tbl.querySelectorAll("thead button.sort").forEach((b) => b.addEventListener("click", () => setTimeout(zebra, 0)));
  apply(false);

  // ---- this season's stats: the HTML has the numbers from the build; refresh them from the hourly file
  fetch("/data/season_nhl.json?t=" + Math.floor(Date.now() / 3.6e6), { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((S) => {
      if (!S) return;
      for (const r of rows) {
        const pg = r.dataset.pg;
        if (!pg) continue;
        const g = r.dataset.g === "G";
        const x = ((g ? S.goalies : S.players) || {})[pg];
        if (!x) continue;
        // stat cells by column: 9 GP, 10 G, 11 A, 12 P, 13 W, 14 SV%
        const set = (i, v, txt) => { const td = r.children[i]; if (td && v != null) { td.removeAttribute("data-v"); if (txt != null) td.dataset.v = v; td.textContent = txt != null ? txt : v; } };
        set(9, x.gp);
        if (g) { set(13, x.w); if (x.sv != null) set(14, x.sv.toFixed(3), x.sv.toFixed(3).replace(/^0/, "")); }
        else { set(10, x.g); set(11, x.a); set(12, x.p); }
      }
    })
    .catch(() => {});
})();
