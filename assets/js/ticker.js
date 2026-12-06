// Scores ticker across the top of the home pages (/ NBA, /hockey/ NHL). Reads data/lines_<sport>.json (written hourly by
// jobs/lines/run.py, scores refreshed with it); each game links to that game on the Lines page.
(() => {
  const HOCKEY = location.pathname.startsWith("/hockey");
  const SPORT = HOCKEY ? "nhl" : "nba", LINES = HOCKEY ? "/hockey/lines/" : "/lines/";
  const LOGO = "https://assets.nhle.com/logos/nhl/svg/";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "/assets/css/ticker.css?v=1"; document.head.append(css);
  const bar = document.createElement("nav"); bar.className = "tk"; bar.setAttribute("aria-label", (HOCKEY ? "NHL" : "NBA") + " scores");
  const head = document.querySelector(".site-head"); if (!head) return;
  let D, timer;
  const mini = (t) => HOCKEY ? `<img src="${LOGO + esc(t)}_dark.svg" alt="" width="18" height="18" loading="lazy">`
    : `<span class="tk-dot" style="--c:${esc((D.teams[t] && D.teams[t].color) || "#888")}"></span>`;
  const when = (g) => g.state === "post" ? "Final" + (g.detail && /OT|SO/.test(g.detail) ? "/" + g.detail.match(/OT|SO/)[0] : "")
    : g.state === "in" ? (g.detail && g.detail !== "OFF" ? g.detail : "Live")
    : new Date(g.start).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const day = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const draw = () => {
    if (!D.games || !D.games.length) { bar.remove(); return; }
    const won = (g, side) => g.state === "post" && (side === "a" ? g.as > g.hs : g.hs > g.as);
    bar.innerHTML = `<div class="tk-row"><a class="tk-all" href="${LINES}">All games<small>${esc(day(D.slate_date))}</small></a>` + D.games.map((g) => `
      <a class="tk-g${g.state === "in" ? " live" : ""}" href="${LINES}?g=${encodeURIComponent(g.id)}">
        <span class="tm${won(g, "a") ? " w" : ""}">${mini(g.away)}${esc(g.away)}</span><span class="sc${won(g, "a") ? " w" : ""}">${g.state === "pre" ? "" : esc(g.as)}</span>
        <span class="tm${won(g, "h") ? " w" : ""}">${mini(g.home)}${esc(g.home)}</span><span class="sc${won(g, "h") ? " w" : ""}">${g.state === "pre" ? "" : esc(g.hs)}</span>
        <span class="when">${esc(when(g))}</span></a>`).join("") + `</div>`;
    if (!bar.isConnected) head.after(bar);
  };
  const load = () => fetch(`/data/lines_${SPORT}.json?t=${Math.floor(Date.now() / 60000)}`, { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (!d) return; D = d; draw();
      clearTimeout(timer); if (D.games.some((g) => g.state === "in")) timer = setTimeout(load, 120000);   // games on: check again in 2 min
    }).catch(() => {});
  load();
})();
