"""Game previews for the Lines page: our win probability, each team's form, key numbers, injuries, rest and head-to-head.

build(...) -> {game_id: preview} goes into data/lines_<sport>.json under "previews" (new key; older readers ignore it).

Everything that describes a team "entering tonight" comes from games stored before the slate day (jobs/lines/state/),
so the numbers don't move while tonight's games are played. A preview built before a game starts is kept as-is
for the rest of the day (frozen at tip / puck drop): run.py passes the previous file's previews in.

Sources (all public, logged out):
  - records, last 10, streaks, home/road, rest, head-to-head, goal and point margins: the stored box scores (ESPN / NHL API)
  - NHL expected goals: our xG model on each game's play-by-play (xg.py), cached per game in state/nhl_games.json
  - NBA possessions (for offensive / defensive rating and pace): ESPN team statistics, fetched once per slate day
    and cached in state/nba_team_stats.json
  - NHL power play / penalty kill: the NHL stats API team summary (one call)
  - NHL goalies: data/season_nhl.json (written by this job's season step)
  - injuries: ESPN game summaries (NBA) and ESPN's league injury list (NHL)
"""
import json
import os
import urllib.parse

import engine
import nba
import nhl
import winprob
import xg
from net import Blocked, get_json

HERE = os.path.dirname(os.path.abspath(__file__))
STATE = os.path.join(HERE, "state")
DATA = os.path.abspath(os.path.join(HERE, "..", "..", "data"))
NHL_GAMES = os.path.join(STATE, "nhl_games.json")
NBA_STATS = os.path.join(STATE, "nba_team_stats.json")
INJ_ORDER = {"out": 0, "injured reserve": 1, "suspension": 2, "doubtful": 3, "questionable": 4, "day-to-day": 5}
NHL_BACKFILL_PER_RUN = 200       # pbp fetches per run for games missing from the xG cache (normally ~15 a day)


def _dump_lines(p, d):
    """One game per line, so the daily commit is a few added lines."""
    c = lambda x: json.dumps(x, separators=(",", ":"), ensure_ascii=False)
    tmp = p + ".tmp"
    with open(tmp, "w") as f:
        f.write("{\n" + ",\n".join(c(k) + ":" + c(v) for k, v in d.items()) + "\n}\n")
    json.load(open(tmp))
    os.replace(tmp, p)


# ---------------- NHL per-game xG cache ----------------
def load_nhl_games():
    return winprob.load_nhl_games()


def sync_nhl_games(games, season, log=print):
    """Add xG + how the game ended (REG / OT / SO) for every stored game of this season and last season that the
    cache doesn't have yet. Last season's games are only needed for the backtest, so they're kept, never fetched."""
    cache = load_nhl_games()
    todo = [g["id"] for g in sorted(games, key=lambda g: g["d"], reverse=True) if g["sy"] == season and g["id"] not in cache]
    n = 0
    for gid in todo[:NHL_BACKFILL_PER_RUN]:
        try:
            r = xg.game(nhl.pbp(gid))
        except Blocked:
            raise
        except Exception as e:
            log(f"[nhl] xG for {gid} skipped ({e!r})")
            continue
        if r:
            cache[gid] = r["x"] + r["x5"] + [r["pt"]]
            n += 1
    if n:
        keep = {str(season - 1), str(season)}       # game ids start with the season's first year
        cache = {k: cache[k] for k in sorted(cache) if str(int(k[:4]) + 1) in keep}
        _dump_lines(NHL_GAMES, cache)
    if len(todo) > NHL_BACKFILL_PER_RUN:
        log(f"[nhl] xG cache: {len(todo) - NHL_BACKFILL_PER_RUN} games left for the next run")
    return cache, n


# ---------------- NBA possessions (ESPN team statistics, once per slate day) ----------------
def nba_team_stats(slate_day, log=print):
    try:
        old = json.load(open(NBA_STATS))
    except (OSError, ValueError):
        old = {}
    if old.get("date") == slate_day and len(old.get("teams", {})) == 30:
        return old["teams"]
    try:
        d = get_json(f"{nba.BASE}/teams")
        ids = {nba.ab(t["team"]["abbreviation"]): t["team"]["id"] for t in d["sports"][0]["leagues"][0]["teams"]}
        teams = {}
        for ab, tid in sorted(ids.items()):
            if ab not in nba.TEAMS:
                continue
            s = get_json(f"{nba.BASE}/teams/{tid}/statistics")
            v = {x["name"]: x.get("value") for c in s["results"]["stats"]["categories"] for x in c["stats"]}
            teams[ab] = {k: round(float(v[src]), 3) for k, src in (("gp", "gamesPlayed"), ("pts", "avgPoints"), ("fga", "avgFieldGoalsAttempted"),
                                                                 ("fta", "avgFreeThrowsAttempted"), ("orb", "avgOffensiveRebounds"), ("tov", "avgTurnovers"))}
        assert len(teams) == 30, f"only {len(teams)} teams"
        _dump_lines(NBA_STATS, {"date": slate_day, "teams": teams})
        return teams
    except Blocked:
        raise
    except Exception as e:
        log(f"[nba] team stats skipped, using {old.get('date')} copy ({e!r})")
        return old.get("teams", {})


def nhl_special_teams(season, log=print):
    """{team: (PP%, PK%)} from the NHL stats API team summary."""
    try:
        sid = f"{season - 1}{season}"     # the API needs isAggregate/isGame, a sort ending in teamId and a season range (Dec 17 2026)
        d = get_json("https://api.nhle.com/stats/rest/en/team/summary?" + urllib.parse.urlencode({
            "isAggregate": "false", "isGame": "false", "start": 0, "limit": 50,
            "sort": '[{"property":"points","direction":"DESC"},{"property":"teamId","direction":"ASC"}]',
            "cayenneExp": f"gameTypeId=2 and seasonId<={sid} and seasonId>={sid}"}))
        by_name = {engine.fold(n): t for t, n in nhl.NAMES.items()}
        out = {}
        for r in d.get("data", []):
            t = by_name.get(engine.fold(r.get("teamFullName", "")))
            if t and r.get("powerPlayPct") is not None:
                out[t] = (round(100 * r["powerPlayPct"], 1), round(100 * r["penaltyKillPct"], 1))
        return out
    except Blocked:
        raise
    except Exception as e:
        log(f"[nhl] special teams skipped ({e!r})")
        return {}


# ---------------- injuries ----------------
def _inj_row(i, links, team):
    ath = i.get("athlete") or {}
    nm = ath.get("displayName") or ath.get("fullName") or ""
    det = i.get("details") or {}
    st = i.get("status") or (i.get("type") or {}).get("description", "")
    href = None
    if links is not None:
        c = links.get(engine.fold(nm), [])
        href = next((h for t, h in c if t == team), c[0][1] if len(c) == 1 else None)
    return [nm, st, det.get("type") or "", det.get("returnDate") or "", href]


def _sort_inj(rows):
    return sorted(rows, key=lambda r: (INJ_ORDER.get(r[1].lower(), 9), r[0]))


def nba_injuries(summ, links):
    out = {}
    for t in (summ or {}).get("injuries", []) or []:
        team = nba.ab((t.get("team") or {}).get("abbreviation", ""))
        rows = [_inj_row(i, links, team) for i in t.get("injuries", []) or []]
        out[team] = _sort_inj([r for r in rows if r[0] and r[1].lower() != "active"])
    return out


def nhl_injuries(links, log=print):
    try:
        d = get_json("https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/injuries")
    except Blocked:
        raise
    except Exception as e:
        log(f"[nhl] injuries skipped ({e!r})")
        return None
    by_name = {engine.fold(n): t for t, n in nhl.NAMES.items()}
    out = {}
    for t in (d or {}).get("injuries", []):
        team = by_name.get(engine.fold(t.get("displayName", "")))
        if team:
            out[team] = _sort_inj([_inj_row(i, links, team) for i in t.get("injuries", []) or []])
    return out


def nhl_goalies():
    try:
        g = json.load(open(os.path.join(DATA, "season_nhl.json")))["goalies"]
        names = {r["href"]: r["name"] for r in json.load(open(os.path.join(DATA, "hockey_search.json"))) if "/players/" in r.get("href", "")}
    except (OSError, ValueError, KeyError):
        return {}
    out = {}
    for slug, s in g.items():
        href = f"/hockey/players/{slug}/"
        out.setdefault(s["t"], []).append([names.get(href, slug.replace("-", " ").title()), s["gp"], s["gs"], s["w"], s["l"], s["otl"],
                                           round(s["sv"], 3) if s.get("sv") is not None else None,
                                           round(s["gaa"], 2) if s.get("gaa") is not None else None, href])
    return {t: sorted(L, key=lambda r: -r[2])[:2] for t, L in out.items()}


# ---------------- team form from the store ----------------
def _result(sport, g, team, nhl_games):
    home = g["h"] == team
    pf, pa = (g["hs"], g["as"]) if home else (g["as"], g["hs"])
    r = "W" if pf > pa else "L"
    ot = ""
    if sport == "nhl":
        c = nhl_games.get(g["id"])
        ot = c[4] if c and c[4] in ("OT", "SO") else ""
        if r == "L" and ot:
            r = "OTL"
    return r, pf, pa, ot


def _rec(rs, sport):
    w = rs.count("W")
    l = rs.count("L")
    return f"{w}-{l}-{rs.count('OTL')}" if sport == "nhl" else f"{w}-{l}"


def team_form(sport, team, cur, nhl_games):
    """Record, home/road, last 10 (oldest first), streak from this season's regular-season games."""
    mine = [g for g in cur if team in (g["h"], g["a"])]
    res = [(_result(sport, g, team, nhl_games), g) for g in mine]
    allr = [r[0] for r, _ in res]
    home = [r[0] for r, g in res if g["h"] == team]
    road = [r[0] for r, g in res if g["a"] == team]
    l10 = [[r, g["a"] if g["h"] == team else g["h"], int(g["h"] == team), f"{pf}-{pa}", ot, g["d"]] for (r, pf, pa, ot), g in res[-10:]]
    strk = ""
    if allr:
        k = allr[-1]
        n = 0
        for x in reversed(allr):
            if x != k:
                break
            n += 1
        strk = {"W": "W", "L": "L", "OTL": "OT"}[k] + str(n)
    return {"rec": _rec(allr, sport), "home": _rec(home, sport), "road": _rec(road, sport), "l10": l10, "strk": strk, "gp": len(allr)}


def _ranked(vals, higher_better=True):
    """{team: (value, rank)} with 1 = best."""
    order = sorted(vals, key=lambda t: -vals[t] if higher_better else vals[t])
    return {t: (vals[t], order.index(t) + 1) for t in vals}


def nba_numbers(cur, tstats):
    pf, pa, gp = {}, {}, {}
    for g in cur:
        for t, f, a in ((g["h"], g["hs"], g["as"]), (g["a"], g["as"], g["hs"])):
            pf[t] = pf.get(t, 0) + f
            pa[t] = pa.get(t, 0) + a
            gp[t] = gp.get(t, 0) + 1
    poss = {t: s["fga"] - s["orb"] + s["tov"] + 0.44 * s["fta"] for t, s in tstats.items() if s.get("fga")}
    teams = [t for t in gp if t in poss]
    if len(teams) < 30:
        return {}
    ortg = {t: round(100 * pf[t] / gp[t] / poss[t], 1) for t in teams}
    drtg = {t: round(100 * pa[t] / gp[t] / poss[t], 1) for t in teams}
    net = {t: round(ortg[t] - drtg[t], 1) for t in teams}
    pace = {t: round(poss[t], 1) for t in teams}
    R = {"net": _ranked(net), "ortg": _ranked(ortg), "drtg": _ranked(drtg, False), "pace": _ranked(pace)}
    return {t: [[k, R[k][t][0], R[k][t][1]] for k in ("net", "ortg", "drtg", "pace")] for t in teams}


def nhl_numbers(cur, nhl_games, special):
    gf, ga, gp, xf, xa = {}, {}, {}, {}, {}
    for g in cur:
        c = nhl_games.get(g["id"])
        for t, f, a, i in ((g["h"], g["hs"], g["as"], 0), (g["a"], g["as"], g["hs"], 1)):
            gf[t] = gf.get(t, 0) + f
            ga[t] = ga.get(t, 0) + a
            gp[t] = gp.get(t, 0) + 1
            if c:
                xf[t] = xf.get(t, 0) + c[2 + i]
                xa[t] = xa.get(t, 0) + c[3 - i]
    if len(gp) < 32:
        return {}
    R = {"gd": _ranked({t: gf[t] - ga[t] for t in gp}), "gf": _ranked({t: round(gf[t] / gp[t], 2) for t in gp}),
         "ga": _ranked({t: round(ga[t] / gp[t], 2) for t in gp}, False)}
    if len(xf) == 32:
        R["xg"] = _ranked({t: round(100 * xf[t] / (xf[t] + xa[t]), 1) for t in xf})
    if len(special) == 32:
        R["pp"] = _ranked({t: v[0] for t, v in special.items()})
        R["pk"] = _ranked({t: v[1] for t, v in special.items()})
    keys = [k for k in ("gd", "xg", "gf", "ga", "pp", "pk") if k in R]
    return {t: [[k, R[k][t][0], R[k][t][1]] for k in keys] for t in gp}


# ---------------- head-to-head ----------------
def h2h(sport, games, season, home, away, nhl_games):
    meet = [g for g in games if {g["h"], g["a"]} == {home, away}]
    meet.sort(key=lambda g: (g["d"], g["id"]))
    this = [g for g in meet if g["sy"] == season and g["st"] == 2]
    w = {home: 0, away: 0}
    rows = []
    for g in this:
        win = g["h"] if g["hs"] > g["as"] else g["a"]
        w[win] += 1
        rows.append([g["d"], g["h"], g["hs"], g["a"], g["as"], _ot(sport, g, nhl_games)])
    last = None
    if meet:
        g = meet[-1]
        last = [g["d"], g["h"], g["hs"], g["a"], g["as"], _ot(sport, g, nhl_games), int(g["st"] == 3)]
    return {"w": w, "games": rows}, last


def _ot(sport, g, nhl_games):
    if sport != "nhl":
        return ""
    c = nhl_games.get(g["id"])
    return c[4] if c and c[4] in ("OT", "SO") else ""


# ---------------- assemble ----------------
def build(sport, slate, games, season, slate_day, *, summaries=None, links=None, old=None, nhl_games=None, log=print):
    """games: stored games before the slate day (both seasons). summaries: {game_id: ESPN summary} (NBA)."""
    old = old or {}
    nhl_games = nhl_games or {}
    cur = winprob.season_games(games, season)
    P = winprob.PARAMS[sport]
    r = winprob.ratings(sport, cur, P, nhl_games)
    rank = {t: i + 1 for i, t in enumerate(sorted(r, key=lambda t: -r[t]))}
    last = winprob.last_dates([g for g in games if g["sy"] == season])
    pending = [g for g in slate if not (g["state"] != "pre" and g["id"] in old)]
    numbers, inj, goalies = {}, {}, {}
    if pending:
        if sport == "nba":
            numbers = nba_numbers(cur, nba_team_stats(slate_day, log=log))
        else:
            numbers = nhl_numbers(cur, nhl_games, nhl_special_teams(season, log=log))
            inj = nhl_injuries(links, log=log) or {}
            goalies = nhl_goalies()
    out = {}
    for g in slate:
        gid = g["id"]
        if g["state"] != "pre" and gid in old:
            out[gid] = old[gid]           # frozen at the start of the game
            continue
        h, a = g["home"], g["away"]
        rest = {t: winprob.rest_days(last.get(t), slate_day) for t in (h, a)}
        p = winprob.prob(P, r.get(h, 0.0), r.get(a, 0.0), rest[h] == 0, rest[a] == 0)
        if sport == "nba":
            gi = nba_injuries((summaries or {}).get(gid), links)
        else:
            gi = inj
        teams = {}
        for t in (h, a):
            f = team_form(sport, t, cur, nhl_games)
            f.update({"rest": rest[t], "stats": numbers.get(t, []), "inj": gi.get(t, []),
                      "rating": [round(r.get(t, 0.0), 2), rank.get(t)]})
            if sport == "nhl":
                f["goalies"] = goalies.get(t, [])
            teams[t] = f
        series, lastm = h2h(sport, games, season, h, a, nhl_games)
        out[gid] = {"p": round(p, 3), "teams": teams, "h2h": series, "last": lastm,
                    "inj_ok": bool(sport == "nhl" and inj) or bool(sport == "nba" and (summaries or {}).get(gid))}
    return out


def method_note(sport):
    """Numbers for the collapsed 'How it's calculated' note (from the backtest file, if present)."""
    try:
        b = json.load(open(os.path.join(HERE, "winprob_backtest.json")))["sports"][sport]
    except (OSError, ValueError, KeyError):
        return None
    f, t = b["fit_2025_26"], b["out_of_sample_2026_27"]
    keep = ("games", "log_loss", "brier", "picked_winner", "coin_flip_log_loss", "home_rate_log_loss", "record_only_log_loss")
    return {"params": b["params"], "fit": {k: f[k] for k in keep}, "test": {k: t[k] for k in keep}, "test_through": b.get("test_through"),
            "calibration": [[c["bin"], c["n"], c["pred"], c["actual"]] for c in f["calibration"]]}
