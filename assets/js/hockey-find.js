// Hockey player pages + the hockey Players page (/hockey/leaders/): player search (data/hockey_search.json, tools/hockey_pages.py)
(async () => {
  const el = document.getElementById("find"); if (!el) return;
  const { data, search, track } = SS;
  let list = await data("hockey_search");
  // data-only="players" (the Players/leaders page): players only, no teams
  if (el.dataset.only === "players") list = list.filter((n) => n.href.includes("/players/"));
  search(el, list, (n) => { track("search", { search_term: n.name }); location.href = n.href; }, el.dataset.ph || "Find any NHL player or team…", { big: !!el.dataset.big });
  const s = document.body.dataset.player;
  if (s) track("view_item", { items: [{ item_id: `hk-${s}`, item_name: document.querySelector("h1")?.textContent, item_category: "hockey player" }] });
})();
