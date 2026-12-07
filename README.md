# spreadsheetsports.com

Static site (plain HTML/CSS/JS, no build step). Every number comes from the real model outputs.

## Run locally
    python3 -m http.server 8790   # then open http://127.0.0.1:8790

## Update the numbers
    python3 tools/export_data.py  # re-reads ~/mvp-video, ~/title-video, ~/underrated, ~/cursed-video → data/*.json
## NBA player stats refresh (this season + career)
    tools/nba_refresh.sh          # daily; ~10-20 min (ESPN calls are paced >= 1 s apart)
1. `tools/nba_stats_fetch.py` reads ESPN's public, logged-out JSON (no keys, no browser): current rosters
   (`site.api.espn.com/.../nba/teams/<id>/roster`) and every player's career, regular season and playoffs
   (`site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/<id>/stats[?seasontype=3]`). Raw responses are cached
   gzipped in `tools/raw/espn_nba/`; a file is only refetched once stale (10 h for active players, 7 days otherwise, playoffs 30 days
   outside Apr-Jun). Page slug -> ESPN id map: `tools/nba_espn_ids.json`; fix a wrong or missing match in `tools/nba_espn_overrides.json`
   (`{"slug": "espn id"}`). `--force` refetches everything.
2. `tools/build_pages.py --players-only` rewrites every `/players/<slug>/` page (2026-27 so far card, collapsible career card,
   header chips on 2026-27), the team pages (roster links) and `data/search.json`, and adds a page for each roster player without one
   (mostly rookies). It does not touch `sitemap.xml`, the leaders pages or share images; a full `build_pages.py` run lists the new
   pages in the sitemap. Renderer: `tools/nba_career.py`; styles: `assets/css/nba-career.css` (+ the hockey `career.css`).
Between refreshes, `assets/js/season-live.js` keeps the header chips current from `data/season_nba.json` (hourly Lines job).

New videos: add a row to `data/videos.json` (`kind`: Model / Film Breakdown / Documentary; `publishAt` hides a scheduled video until it's public).

## Structure
- `index.html` home · `models/*.html` model pages · `videos.html` · `report-card.html` · `404.html`
- `assets/css/site.css` design system · `assets/js/site.js` shared (nav, bars, tables, search, embeds) · `curse.js` player breakdown · `home.js`
- `tools/og.html` → `assets/img/og.png` share image (render with headless Chrome at 1200×630)

## Deploy (recommended: Cloudflare Pages, free)
1. Push this folder to a GitHub repo.
2. Cloudflare Pages → Create project → connect repo → framework "None", build command empty, output dir `/`.
3. Custom domain → spreadsheetsports.com (point the domain's nameservers to Cloudflare, or add the CNAME it gives you).
Netlify / Vercel work the same way (static, no build).

## Newsletter
Set `NEWSLETTER_ACTION` in `assets/js/site.js` to your provider's form URL (Buttondown, Beehiiv, ConvertKit) to switch the signup on.

## Data note
Historical stats are from Basketball-Reference and are used here only as inputs to our own models (rankings, percentiles, model odds). The NBA player pages' this-season and career tables come from ESPN's public stats feed (see above), not Basketball-Reference. A full raw stats database would need a licensed source.
