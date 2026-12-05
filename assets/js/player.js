// player pages without an MVP card (advanced stats only) + the Players page (/leaders/) + /teams/: site-wide search
(async () => {
  const el = document.getElementById("find"); if (!el) return;
  const { data, search, track } = SS;
  let list = await data("search");
  // data-only="players" (the Players/leaders page): players only, no teams
  if (el.dataset.only === "players") list = list.filter((n) => n.href.includes("/players/"));
  search(el, list, (n) => { track("search", { search_term: n.name }); location.href = n.href; }, el.dataset.ph || "Find any player or team…", { big: !!el.dataset.big });
  const s = document.body.dataset.adv, mv = document.body.dataset.player;
  if (s) track("view_item", { items: [{ item_id: `adv-${s}`, item_name: document.querySelector("h1")?.textContent, item_category: "advanced stats" }] });
  if (mv) track("view_item", { item_category: "player", item_id: mv, item_name: document.querySelector("h1")?.textContent });
})();
