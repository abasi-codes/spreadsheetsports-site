"""Our pre-game win probability for the Lines page game preview (NBA + NHL). Stdlib only.

Method (same shape for both sports):
  1. Team rating = this season's average scoring margin per game, adjusted for opponent strength and home ice
     (a simple rating system: margin + average opponent rating, iterated), and pulled toward average (0) as if every
     team had also played K extra games at a 0 margin. Early in the season that keeps a 3-0 start from looking elite.
       NBA margin: points, each game capped at +/-CAP (garbage time adds little).
       NHL margin: W_GOALS x goal differential + (1 - W_GOALS) x expected-goal differential (our xG, jobs/lines/xg.py);
                   a shootout counts as a 0 margin (the extra "goal" is not real play).
  2. P(home win) = logistic(HOME + SLOPE x (home rating - away rating) + B2B x (away on a back-to-back - home on one)).
     NHL probabilities include overtime and shootouts (who wins the game).
  3. K, CAP / W_GOALS were chosen by grid search, and HOME, SLOPE, B2B by maximum likelihood, on the 2025-26 regular
     season, walk-forward: every game is predicted with ratings built only from games before its date.
     The 2026-27 season so far is a true out-of-sample check with the parameters frozen.

    python3 jobs/lines/winprob.py --backtest      # refit + write jobs/lines/winprob_backtest.json, print PARAMS
"""
import argparse
import json
import math
import os
from collections import defaultdict
from datetime import date

HERE = os.path.dirname(os.path.abspath(__file__))

# Fit by --backtest on 2025-26 (see winprob_backtest.json). Paste the printed values here after a refit.
PARAMS = {
    "nba": {"K": 6, "CAP": 0, "SRS": 1, "HOME": 0.2659, "SLOPE": 0.1478, "B2B": 0.1375},
    "nhl": {"K": 4, "W_GOALS": 0.25, "SRS": 1, "HOME": 0.0725, "SLOPE": 0.6911, "B2B": 0.2436},
}


def season_games(games, season):
    """Regular-season games of one season, oldest first."""
    return sorted((g for g in games if g["sy"] == season and g["st"] == 2), key=lambda g: (g["d"], g["id"]))


def margin(sport, g, P, nhl_games=None):
    m = g["hs"] - g["as"]
    if sport == "nba":
        cap = P.get("CAP")
        return max(-cap, min(cap, m)) if cap else m
    c = (nhl_games or {}).get(g["id"])
    if c and c[4] == "SO":
        m = 0
    if c is None:
        return m
    w = P["W_GOALS"]
    return w * m + (1 - w) * (c[0] - c[1])


def ratings(sport, prior, P, nhl_games=None, iters=12):
    """{team: rating in margin units} from the season's games before the target date."""
    rows = [(g["h"], g["a"], margin(sport, g, P, nhl_games)) for g in prior]
    if not rows:
        return {}
    hca = sum(m for _, _, m in rows) / len(rows)          # this season's average home margin so far
    games_of = defaultdict(list)                          # team -> [(home-adjusted margin, opponent)]
    for h, a, m in rows:
        games_of[h].append((m - hca, a))
        games_of[a].append((-m + hca, h))
    k = P["K"]
    r = {t: 0.0 for t in games_of}
    for _ in range(iters if P.get("SRS", 1) else 1):
        r = {t: (sum(m + (r[o] if P.get("SRS", 1) else 0) for m, o in L)) / (len(L) + k) for t, L in games_of.items()}
        mean = sum(r.values()) / len(r)
        r = {t: v - mean for t, v in r.items()}
    return r


def last_dates(prior):
    out = {}
    for g in prior:
        out[g["h"]] = g["d"]
        out[g["a"]] = g["d"]
    return out


def rest_days(last, day):
    """Days off before `day` (0 = back-to-back), None if no game yet this season."""
    if not last:
        return None
    return (date.fromisoformat(day) - date.fromisoformat(last)).days - 1


def prob(P, r_home, r_away, b2b_home, b2b_away):
    z = P["HOME"] + P["SLOPE"] * (r_home - r_away) + P["B2B"] * (int(b2b_away) - int(b2b_home))
    return 1 / (1 + math.exp(-z))


# ---------------- backtest ----------------
def walk_forward(sport, games, P, nhl_games=None):
    """[(rating diff, b2b diff (away - home), home won)] for every game, ratings from earlier dates only."""
    out, by_day = [], defaultdict(list)
    for g in games:
        by_day[g["d"]].append(g)
    prior = []
    for day in sorted(by_day):
        r = ratings(sport, prior, P, nhl_games)
        last = last_dates(prior)
        for g in by_day[day]:
            rh, ra = r.get(g["h"], 0.0), r.get(g["a"], 0.0)
            bh = rest_days(last.get(g["h"]), day) == 0
            ba = rest_days(last.get(g["a"]), day) == 0
            out.append((rh - ra, int(ba) - int(bh), int(g["hs"] > g["as"]), g))
        prior += by_day[day]
    return out


def fit_logistic(rows, iters=30):
    """Max-likelihood [HOME, SLOPE, B2B] by Newton's method (tiny ridge for stability)."""
    b = [0.0, 0.0, 0.0]
    for _ in range(iters):
        g = [0.0] * 3
        H = [[1e-6 if i == j else 0.0 for j in range(3)] for i in range(3)]
        for d, bb, y, _ in rows:
            x = (1.0, d, bb)
            p = 1 / (1 + math.exp(-sum(bi * xi for bi, xi in zip(b, x))))
            for i in range(3):
                g[i] += (y - p) * x[i]
                for j in range(3):
                    H[i][j] += p * (1 - p) * x[i] * x[j]
        step = solve3(H, g)
        b = [bi + si for bi, si in zip(b, step)]
        if max(abs(s) for s in step) < 1e-9:
            break
    return b


def solve3(A, y):
    M = [row[:] + [v] for row, v in zip(A, y)]
    n = 3
    for c in range(n):
        p = max(range(c, n), key=lambda r: abs(M[r][c]))
        M[c], M[p] = M[p], M[c]
        for r in range(n):
            if r != c:
                f = M[r][c] / M[c][c]
                M[r] = [a - f * b for a, b in zip(M[r], M[c])]
    return [M[i][n] / M[i][i] for i in range(n)]


def score(rows, P):
    ps = [(prob(P, d, 0.0, bb < 0, bb > 0), y) for d, bb, y, _ in rows]
    n = len(ps)
    ll = -sum(math.log(p if y else 1 - p) for p, y in ps) / n
    brier = sum((p - y) ** 2 for p, y in ps) / n
    acc = sum(1 for p, y in ps if (p >= 0.5) == bool(y)) / n
    bins = []
    for lo in (0.0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9):
        b = [(p, y) for p, y in ps if lo <= p < lo + 0.1 or (lo == 0.9 and p == 1.0)]
        if b:
            bins.append({"bin": f"{int(lo * 100)}-{int(lo * 100) + 10}%", "n": len(b), "pred": round(sum(p for p, _ in b) / len(b), 3),
                         "actual": round(sum(y for _, y in b) / len(b), 3)})
    home = sum(y for _, y in ps) / n
    base_home = -sum(math.log(home if y else 1 - home) for _, y in ps) / n
    return {"games": n, "log_loss": round(ll, 4), "brier": round(brier, 4), "picked_winner": round(acc, 3),
            "coin_flip_log_loss": round(math.log(2), 4), "home_rate_log_loss": round(base_home, 4), "home_win_rate": round(home, 3),
            "calibration": bins}


def record_baseline(rows):
    """Comparison: each team's win% so far (Laplace-smoothed) + home edge, no margins."""
    wins, gp = defaultdict(int), defaultdict(int)
    ll, n, day, pending = 0.0, 0, None, []
    for d, bb, y, g in rows:
        if g["d"] != day:
            for gg in pending:
                hw = gg["hs"] > gg["as"]
                wins[gg["h"]] += hw
                wins[gg["a"]] += not hw
                gp[gg["h"]] += 1
                gp[gg["a"]] += 1
            pending, day = [], g["d"]
        wh = (wins[g["h"]] + 5) / (gp[g["h"]] + 10)
        wa = (wins[g["a"]] + 5) / (gp[g["a"]] + 10)
        p = min(0.97, max(0.03, 0.5 + (wh - wa) + 0.04))
        ll -= math.log(p if y else 1 - p)
        n += 1
        pending.append(g)
    return round(ll / n, 4)


def backtest():
    import store
    out = {"method": __doc__.split("Method")[1].split("python3")[0].strip(), "sports": {}}
    nhl_games = load_nhl_games()
    for sport, grid in (("nba", [{"K": k, "CAP": c, "SRS": s} for k in (0, 2, 4, 6, 8, 10, 14, 20) for c in (0, 15, 20, 25) for s in (0, 1)]),
                        ("nhl", [{"K": k, "W_GOALS": w, "SRS": s} for k in (4, 8, 12, 16, 20, 30) for w in (0, 0.25, 0.5, 0.75, 1.0) for s in (0, 1)])):
        allg, _ = store.load(sport)
        train, test = season_games(allg, 2026), season_games(allg, 2027)
        best = None
        tried = []
        for G in grid:
            rows = walk_forward(sport, train, G, nhl_games)
            b = fit_logistic(rows)
            P = dict(G, HOME=b[0], SLOPE=b[1], B2B=b[2])
            s = score(rows, P)
            tried.append({**G, "log_loss": s["log_loss"]})
            if best is None or s["log_loss"] < best[0]["log_loss"]:
                best = (s, P, rows)
        s_train, P, rows = best
        P = {k: (round(v, 4) if isinstance(v, float) else v) for k, v in P.items()}
        s_train["record_only_log_loss"] = record_baseline(rows)
        trows = walk_forward(sport, test, P, nhl_games)
        s_test = score(trows, P)
        s_test["record_only_log_loss"] = record_baseline(trows)
        out["sports"][sport] = {"params": P, "fit_2025_26": s_train, "out_of_sample_2026_27": s_test,
                                "grid": sorted(tried, key=lambda t: t["log_loss"])[:8],
                                "test_through": test[-1]["d"] if test else None}
        print(sport, json.dumps(P))
        print("  2025-26 (fit):", {k: v for k, v in s_train.items() if k != "calibration"})
        print("  2026-27 (out of sample):", {k: v for k, v in s_test.items() if k != "calibration"})
        print("  calibration 2025-26:", [(c["bin"], c["n"], c["pred"], c["actual"]) for c in s_train["calibration"]])
    with open(os.path.join(HERE, "winprob_backtest.json"), "w") as f:
        json.dump(out, f, indent=1)
    return out


def load_nhl_games():
    try:
        return json.load(open(os.path.join(HERE, "state", "nhl_games.json")))
    except (OSError, ValueError):
        return {}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--backtest", action="store_true")
    if ap.parse_args().backtest:
        backtest()
