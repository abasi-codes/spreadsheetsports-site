"""Team expected goals (xG) for one NHL game, from the NHL's public play-by-play. Stdlib only.

This is the site's own xG model (Spreadsheet Sports xG v1, built in ~/nhl-pages/model/xg.py): a logistic regression on
unblocked shot attempts with distance, angle, shot type, rebound, rush and strength. The coefficients below are its
"final" fit (2024-25 + 2025-26) with the 2025-26 season shift, copied here so the hourly job needs no numpy.
Excluded, as in the model: blocked shots, empty-net shots, shootouts and penalty shots (fewer than 3 skaters a side).

game(pbp) -> {"x": [home xG, away xG], "x5": [home 5v5 xG, away 5v5 xG], "pt": "REG" | "OT" | "SO"}
"""
import math

TYPES = ["snap", "slap", "backhand", "tip-in", "deflected", "wrap-around"]       # base = wrist; rare types -> "other"
COEF = [0.1699, -1.6412, 1.5237, -0.5582, -0.0853, 0.3465, -0.1987, -0.5926, -0.0851, 0.2898, 0.4612, -0.3976, -0.9212,
        -0.5214, -0.9679, -0.4243, -0.5571, -0.2867, 0.2316, 0.2024, 0.3078]
SHIFT = -0.0237          # season calibration (2025-26; 2026-27 reuses it, same as the site's model)
SHOTS = {"goal", "shot-on-goal", "missed-shot", "blocked-shot"}


def _secs(s):
    if not s:
        return None
    m, x = s.split(":")
    return int(m) * 60 + int(x)


def _feats(dist, ang, st, reb, rush, own_sk, opp_sk):
    d, a = dist, ang
    st = st if st in TYPES else ("" if st in ("wrist", "") else "other")
    return ([1.0, d / 10, max(0, d - 10) / 10, max(0, d - 20) / 10, max(0, d - 35) / 10, max(0, d - 55) / 10,
             a / 30, max(0, a - 30) / 30, max(0, a - 60) / 30]
            + [float(st == t) for t in TYPES] + [float(st == "other")]
            + [float(reb), float(rush), float(own_sk > opp_sk), float(own_sk < opp_sk), reb * a / 30])


def shot_xg(dist, ang, st, reb, rush, own_sk, opp_sk):
    z = sum(c * f for c, f in zip(COEF, _feats(dist, ang, st, reb, rush, own_sk, opp_sk))) + SHIFT
    return 1 / (1 + math.exp(-z))


def game(g):
    """Team xG for a finished game's play-by-play payload (same shot parsing as the site's model)."""
    if not g or not g.get("plays"):
        return None
    hid, aid = g["homeTeam"]["id"], g["awayTeam"]["id"]
    x, x5 = {hid: 0.0, aid: 0.0}, {hid: 0.0, aid: 0.0}
    prev, last_shot, maxper, so = None, {}, 0, False
    for p in sorted(g["plays"], key=lambda p: p.get("sortOrder", 0)):
        typ = p.get("typeDescKey")
        per = p["periodDescriptor"]["number"]
        ptype = p["periodDescriptor"].get("periodType")
        maxper, so = max(maxper, per), so or ptype == "SO"
        if ptype == "SO" or per > 4:
            prev = None
            continue
        t = _secs(p.get("timeInPeriod"))
        d = p.get("details") or {}
        own = d.get("eventOwnerTeamId")
        sit = p.get("situationCode") or ""
        if typ in SHOTS and own in (hid, aid) and len(sit) == 4 and t is not None:
            home = own == hid
            ag, ask, hsk, hg = int(sit[0]), int(sit[1]), int(sit[2]), int(sit[3])
            own_sk, opp_sk, opp_g = (hsk, ask, ag) if home else (ask, hsk, hg)
            xc, yc = d.get("xCoord"), d.get("yCoord")
            side = p.get("homeTeamDefendingSide")
            dist = ang = None
            if xc is not None and yc is not None:
                if side in ("left", "right"):
                    home_net = -89 if side == "left" else 89
                    net = -home_net if home else home_net
                else:
                    zc = d.get("zoneCode")
                    net = (89 if xc >= 0 else -89) if zc != "D" else (-89 if xc >= 0 else 89)
                dx = abs(net - xc)
                dist = math.hypot(dx, yc)
                behind = (xc > 89) if net > 0 else (xc < -89)
                ang = math.degrees(math.atan2(abs(yc), dx))
                if behind:
                    ang = 180 - ang
            ls = last_shot.get(own)
            reb = int(ls is not None and ls[0] == per and 0 <= t - ls[1] <= 3)
            rush = 0
            if prev is not None and prev[0] == per and 0 <= t - prev[1] <= 4 and prev[2]:
                pz = prev[2] if prev[3] == own else {"O": "D", "D": "O"}.get(prev[2], prev[2])
                rush = int(pz in ("N", "D"))
            en = opp_g == 0 and typ != "blocked-shot"
            if typ != "blocked-shot" and not en and dist is not None and own_sk >= 3 and opp_sk >= 3 and dist <= 190:
                v = shot_xg(dist, ang, d.get("shotType") or "", reb, rush, own_sk, opp_sk)
                x[own] += v
                if sit == "1551":
                    x5[own] += v
            last_shot[own] = (per, t)
        if t is not None and typ not in ("period-start", "period-end", "stoppage", "game-end", "delayed-penalty"):
            prev = (per, t, d.get("zoneCode"), own)
        if typ in ("period-start", "period-end"):
            prev = None
    pt = (g.get("gameOutcome") or {}).get("lastPeriodType")
    if pt not in ("REG", "OT", "SO"):
        pt = "SO" if so else "OT" if maxper > 3 else "REG"
    r = lambda v: round(v, 2)
    return {"x": [r(x[hid]), r(x[aid])], "x5": [r(x5[hid]), r(x5[aid])], "pt": pt}
