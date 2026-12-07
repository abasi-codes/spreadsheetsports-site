// Home pages (NBA "/" and hockey "/hockey/"): search, prediction headlines, latest videos. Newsletter: site.js [data-nl].
(async () => {
  const { data, $, esc, pct, videos, videoCard, reveal, search, track, YT_CHANNEL, HOCKEY } = SS;
  $("#all-yt").href = YT_CHANNEL + "/videos";

  // the main job: find a player or team. The search also finds the other sport's players and teams (tagged NBA / NHL,
  // listed after this sport's matches); that index loads on first focus, or when the other-sport strip comes into view.
  const list = await data(HOCKEY ? "hockey_search" : "search"), OTHER = HOCKEY ? "NBA" : "NHL";
  const names = [...list];
  let otherP;
  const loadOther = () => (otherP ||= data(HOCKEY ? "search" : "hockey_search").then((l) => { names.push(...l.map((n) => ({ ...n, sport: OTHER }))); return l; })
    .catch(() => { otherP = null; return []; }));
  search($("#find-home"), names, (n) => { track("search", { search_term: n.name, sport: n.sport || (HOCKEY ? "NHL" : "NBA") }); location.href = n.href; },
    "Find any player or team…",
    { big: true, cycle: HOCKEY ? ["Connor McDavid", "Edmonton Oilers", "Macklin Celebrini", "Toronto Maple Leafs", "Cale Makar", "Victor Wembanyama"]
                               : ["Wembanyama", "New York Knicks", "LeBron James", "Toronto Raptors", "Jalen Brunson", "Connor McDavid"] });
  const inp = $("#find-home input");
  inp.addEventListener("focus", () => loadOther().then(() => { if (inp.value && document.activeElement === inp) inp.dispatchEvent(new Event("input")); }), { once: true });

  // the other sport's strip under the hero: its top 3 title / Cup odds (from that sport's search index: teams come first,
  // sorted by odds, meta "Team · 22.8% Cup"); the links in it are static HTML
  const xs = $("#xsport-odds");
  if (xs) new IntersectionObserver((es, io) => { if (!es[0].isIntersecting) return; io.disconnect();
    loadOther().then((l) => { const top = l.filter((n) => n.meta.startsWith("Team")).slice(0, 3);
      // wide screens show the nickname ("Hurricanes"), phones the full name (one row each)
      const nick = (t) => { const w = t.split(" "), two = w.slice(-2).join(" "); return /^(Golden Knights|Maple Leafs|Blue Jackets|Red Wings|Trail Blazers)$/.test(two) ? two : w[w.length - 1]; };
      if (top.length) xs.innerHTML = top.map((n, i) => `<a href="${n.href}" title="${esc(n.name)}"><i>${i + 1}</i><span><em class="xs-full">${esc(n.name)}</em><em class="xs-nick">${esc(nick(n.name))}</em></span><b>${esc((n.meta.match(/[<\d.]+%/) || [""])[0])}</b></a>`).join(""); });
  }, { rootMargin: "300px 0px" }).observe(xs);

  // prediction headlines (top 3 each)
  const row = (i, name, p, href) => `<a href="${href}"><i>${i}</i><span>${esc(name)}</span><b>${pct(p)}</b></a>`;
  if (HOCKEY) {
    const D = await data("hockey"), T = D.teams, NM = Object.fromEntries(list.filter((x) => x.meta.startsWith("Team")).map((x) => [x.href.split("#")[1], x.name]));
    const ks = Object.keys(T).sort((a, b) => T[b].cup - T[a].cup).slice(0, 3);
    $("#pred-odds").innerHTML = `<span class="k">2027 Stanley Cup</span>` + ks.map((k, i) => row(i + 1, NM[k] || k, T[k].cup, `/hockey/cup.html#${k}`)).join("");
  } else {
    const [mvp, title, teams] = await Promise.all([data("mvp"), data("title"), data("teams")]);
    const tt = Object.entries(title.titles).sort((a, b) => b[1] - a[1]).slice(0, 3);
    $("#pred-odds").innerHTML = `<span class="k">2027 MVP</span>` + mvp.odds.slice(0, 3).map(([n, p], i) => row(i + 1, n, p, `/models/mvp.html#${encodeURIComponent(n.replace(/ /g, "-"))}`)).join("")
      + `<span class="k">2027 title</span>` + tt.map(([t, p], i) => row(i + 1, teams[t].name, p, "/teams/" + SS.slug(teams[t].name) + "/")).join("");
  }

  // doors: a sample player's glance + two live leader boards (data/home.json, written by the build)
  const H = await data(HOCKEY ? "hockey_home" : "home"), P = HOCKEY ? "/hockey" : "";
  if (H.sample) $("#door-sample").innerHTML = `<span class="k">Example: ${esc(H.sample.n)} · ${H.sample.y}</span>` + H.sample.cats.map(([n, v, c]) =>
    `<a href="${P}/players/${H.sample.s}/" class="smp"><span>${esc(n)}</span><span class="pbar"><i class="${c}" style="width:${Math.max(2, v)}%"></i></span><b>${v}</b></a>`).join("");
  $("#door-leaders").innerHTML = H.leaders.map((b) => `<span class="k">${esc(b.t)}</span>` + b.rows.map(([n, s, t, v], i) =>
    `<a href="${P}/players/${s}/"><i>${i + 1}</i><span>${esc(n)}</span><b>${esc(v)}</b></a>`).join("")).join("");

  $("#latest").innerHTML = (await videos()).slice(0, 3).map(videoCard).join("");
  reveal();
})();
