"""Keeps data/videos.json (the home pages' "Latest videos" rows) in step with both YouTube channels, with no manual work.

Reads each channel's public RSS feed (anonymous, no API key), skips Shorts (their feed link is /shorts/<id>), and:
  - adds any new long-form video: id, title, kind (from the title), sport, date, publishAt, blurb (first line of the description)
  - refreshes the title of videos already listed (titles change during A/B tests); kind, blurb and page stay hand-curated
Runs from .github/workflows/lines.yml every hour. Never writes a broken file: if a feed fails, that channel is skipped.
Run locally: python3 jobs/videos.py [--dry]
"""
import html, json, os, re, sys, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "videos.json")
CHANNELS = {None: "UCjmBE1BxTrBKf_cWovk-srA",       # @spreadsheetsportsanalytics (NBA; sport is left unset, as in the file)
            "hockey": "UCyIxQMFCJOPSW4V9qcBtbrw"}   # @spreadsheetsportshockey
FEED = "https://www.youtube.com/feeds/videos.xml?channel_id="


def tag(block, name):
    m = re.search(rf"<{name}[^>]*>(.*?)</{name}>", block, re.S)
    return html.unescape(m.group(1)).strip() if m else ""


def kind_of(title):
    if re.search(r"\bmodel\b", title, re.I): return "Model"
    if re.search(r"\b(film|breakdown)\b", title, re.I): return "Film Breakdown"
    return "Deep Dive"


def blurb_of(desc, title):
    """First real sentence(s) of the description: no links, hashtags, chapters or calls to subscribe."""
    for line in desc.splitlines():
        s = line.strip()
        if len(s) < 25 or re.search(r"https?://|www\.|#\w|subscribe|newsletter|^\d+:\d+|sponsor|chapters|18\+|entertainment purposes|app store|promo|would mean the world|^\^", s, re.I): continue
        if len(s) > 170:
            cut = s[:170].rsplit(". ", 1)
            s = cut[0] + "." if len(cut) > 1 else s[:167].rsplit(" ", 1)[0] + "…"
        return s
    return title


def feed(sport, cid):
    req = urllib.request.Request(FEED + cid, headers={"User-Agent": "Mozilla/5.0 (site data job)"})
    xml = urllib.request.urlopen(req, timeout=30).read().decode("utf-8")
    rows = []
    for e in re.findall(r"<entry>(.*?)</entry>", xml, re.S):
        vid = tag(e, "yt:videoId")
        link = (re.search(r'<link rel="alternate" href="([^"]+)"', e) or [None, ""])[1]
        if not vid or "/shorts/" in link: continue
        pub = tag(e, "published")
        rows.append({"id": vid, "title": tag(e, "title"), "sport": sport, "date": pub[:10],
                     "publishAt": pub[:19] + "Z" if pub else None, "desc": tag(e, "media:description")})
    if not rows: raise ValueError("no long-form entries")
    return rows


def main():
    cur = json.load(open(OUT))
    assert isinstance(cur, list) and cur, "videos.json must be a non-empty list"
    by = {v["id"]: v for v in cur}
    added, retitled = [], []
    for sport, cid in CHANNELS.items():
        try: rows = feed(sport, cid)
        except Exception as ex:
            print(f"::warning::videos: {sport or 'nba'} feed failed ({ex}); keeping the current list")
            continue
        for r in rows:
            v = by.get(r["id"])
            if v:
                if r["title"] and v.get("title") != r["title"]: v["title"] = r["title"]; retitled.append(r["id"])
                continue
            v = {"id": r["id"], "title": r["title"], "kind": kind_of(r["title"])}
            if sport: v["sport"] = sport
            v.update({"date": r["date"], "publishAt": r["publishAt"], "blurb": blurb_of(r["desc"], r["title"]), "auto": True})
            by[r["id"]] = v; added.append(r["id"])
    out = sorted(by.values(), key=lambda v: (v.get("publishAt") or v.get("date") or ""), reverse=True)
    for v in out: assert v.get("id") and v.get("title") and v.get("date"), v
    print(f"videos: {len(out)} total, {len(added)} new {added}, {len(retitled)} retitled")
    if (added or retitled) and "--dry" not in sys.argv:
        tmp = OUT + ".tmp"
        json.dump(out, open(tmp, "w"), ensure_ascii=False, indent=1)
        json.load(open(tmp)); os.replace(tmp, OUT)


if __name__ == "__main__":
    main()
