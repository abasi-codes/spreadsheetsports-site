// Scores ticker across the top of the home pages (/ NBA, /hockey/ NHL): yesterday's, today's and tomorrow's games from
// data/lines_scores.json (written hourly by jobs/lines/run.py). Today's games link to that game on the Lines page.
(() => {
  const HOCKEY = location.pathname.startsWith("/hockey");
  const SPORT = HOCKEY ? "nhl" : "nba", LINES = HOCKEY ? "/hockey/lines/" : "/lines/";
  const LOGO = "https://assets.nhle.com/logos/nhl/svg/";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "/assets/css/ticker.css?v=3"; document.head.append(css);
  const bar = document.createElement("nav"); bar.className = "tk"; bar.setAttribute("aria-label", (HOCKEY ? "NHL" : "NBA") + " scores");
  const head = document.querySelector(".site-head"); if (!head) return;
  let D, timer;
  const mini = (t, c) => HOCKEY ? `<img src="${LOGO + esc(t)}_dark.svg" alt="" width="18" height="18" loading="lazy">`
    : `<span class="tk-dot" style="--c:${esc(c || "#888")}"></span>`;
  const when = (g) => g.state === "post" ? "Final" + (g.detail && /OT|SO/.test(g.detail) ? "/" + g.detail.match(/OT|SO/)[0] : "")
    : g.state === "in" ? (g.detail && g.detail !== "OFF" ? g.detail : "Live")
    : new Date(g.start).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const day = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const LBL = { "-1": "Yesterday", "0": "Today", "1": "Tomorrow" };
  const card = (g, today) => {
    const won = (side) => g.state === "post" && (side === "a" ? g.as > g.hs : g.hs > g.as);
    const tag = today ? "a" : "div", href = today ? ` href="${LINES}?g=${encodeURIComponent(g.id)}"` : "";
    return `<${tag} class="tk-g${g.state === "in" ? " live" : ""}"${href}>
        <span class="tm${won("a") ? " w" : ""}">${mini(g.away, g.ac)}${esc(g.away)}</span><span class="sc${won("a") ? " w" : ""}">${g.state === "pre" ? "" : esc(g.as)}</span>
        <span class="tm${won("h") ? " w" : ""}">${mini(g.home, g.hc)}${esc(g.home)}</span><span class="sc${won("h") ? " w" : ""}">${g.state === "pre" ? "" : esc(g.hs)}</span>
        <span class="when">${esc(when(g))}</span></${tag}>`;
  };
  const draw = () => {
    const games = D[SPORT] || [];
    if (!games.length) { bar.remove(); return; }
    const t0 = new Date(D.today + "T12:00:00");
    const groups = {};
    for (const g of games) (groups[g.d] = groups[g.d] || []).push(g);
    const html = Object.keys(groups).sort().map((d) => {
      const off = String(Math.round((new Date(d + "T12:00:00") - t0) / 864e5));
      const today = off === "0";
      return `<div class="tk-day${today ? " today" : ""}"><b>${LBL[off] || ""}</b><small>${esc(day(d))}</small>${today ? `<a href="${LINES}">All games</a>` : ""}</div>` + groups[d].map((g) => card(g, today)).join("");
    }).join("");
    const keep = bar.querySelector(".tk-row")?.scrollLeft;
    bar.innerHTML = `<button class="tk-arr prev" type="button" aria-label="Earlier games">‹</button><div class="tk-row">${html}</div><button class="tk-arr next" type="button" aria-label="Later games">›</button>`;
    if (!bar.isConnected) head.after(bar);
    const r = bar.querySelector(".tk-row");
    if (keep != null) r.scrollLeft = keep;
    const arrows = () => { bar.querySelector(".prev").disabled = r.scrollLeft < 4; bar.querySelector(".next").disabled = r.scrollLeft + r.clientWidth > r.scrollWidth - 4; };
    r.addEventListener("scroll", () => requestAnimationFrame(arrows), { passive: true });
    bar.querySelectorAll(".tk-arr").forEach((btn) => btn.addEventListener("click", () => r.scrollBy({ left: (btn.classList.contains("prev") ? -1 : 1) * r.clientWidth * 0.8, behavior: "smooth" })));
    requestAnimationFrame(arrows);
    if (!drawn) { drawn = true; const r = bar.querySelector(".tk-row"), t = bar.querySelector(".tk-day.today"); if (r && t) r.scrollLeft = Math.max(0, t.offsetLeft - r.offsetLeft - 8); }
  };
  let drawn = false;
  const load = () => fetch(`/data/lines_scores.json?t=${Math.floor(Date.now() / 60000)}`, { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (!d) return; D = d; draw();
      clearTimeout(timer); if ((D[SPORT] || []).some((g) => g.state === "in")) timer = setTimeout(load, 120000);   // games on: check again in 2 min
    }).catch(() => {});
  load();
})();
