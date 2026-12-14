#!/usr/bin/env python3
"""Aggiorna l'archivio JSON delle partite di un campionato LNP 2026/27 (Serie A2 o Serie B).

Fonti:
  - Lega Nazionale Pallacanestro (calendario via API JSON + boxscore HTML)
  - diretta.it (solo per il +/-, pagina caricata in JavaScript -> Playwright)

Uso:  python scraper/update.py --league a2|b [--no-diretta] [--full]
La prima volta scarica tutte le partite giocate; le volte successive solo quelle
nuove (e riprova il +/- per le partite che ne sono ancora prive).
"""
import argparse
import asyncio
import datetime as dt
import json
import re
import sys
import time
import unicodedata
from pathlib import Path

import requests
from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parent.parent
YEAR = "x2627"

# campionati gestiti: codici dell'API della Lega (uno per girone)
LEAGUES = {
    "a2": {"name": "Serie A2", "series": 1, "groups": {"ita2": None}, "rounds": 38, "per_round": 10,
           "diretta": "https://www.diretta.it/basket/italia/serie-a2/risultati/"},
    "b": {"name": "Serie B Nazionale", "series": 4, "groups": {"ita3_a": "A", "ita3_b": "B"}, "rounds": 34,
          "per_round": 9, "diretta": None},
}
CFG = LEAGUES["a2"]
ARCHIVE = ROOT / "data" / "a2" / "archive.json"
DIRETTA_RESULTS = CFG["diretta"]


def configure(key):
    global CFG, ARCHIVE, DIRETTA_RESULTS
    CFG = LEAGUES[key]
    ARCHIVE = ROOT / "data" / key / "archive.json"
    DIRETTA_RESULTS = CFG["diretta"]
SCHEDULE_URL = "https://lnpstat.domino.it/getstatisticsfiles?task=schedule&year={y}&league={l}&round={r}"
STANDINGS_URL = "https://lnpstat.domino.it/getstatisticsfiles?task=standings&year={y}&league={l}&round={r}"
BOX_URL = "https://www.legapallacanestro.com/wp/match/{gid}/{l}/{y}"
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/130.0 Safari/537.36")

S = requests.Session()
S.headers["User-Agent"] = UA


def log(*a):
    print(*a, flush=True)


def get(url, tries=3):
    for i in range(tries):
        try:
            r = S.get(url, timeout=30)
            r.raise_for_status()
            return r
        except Exception as e:  # noqa
            if i == tries - 1:
                raise
            time.sleep(2 * (i + 1))


def norm(s):
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[^a-z]", "", s.lower())


def num(x):
    x = (x or "").strip()
    if x in ("", "-"):
        return 0
    try:
        return int(x)
    except ValueError:
        return int(float(x.replace(",", ".")))


# ----------------------------------------------------------------- Lega
def fetch_schedule():
    games = []
    for code, group in CFG["groups"].items():
      for r in range(1, CFG["rounds"] + 1):
        data = get(SCHEDULE_URL.format(y=YEAR, l=code, r=r)).json()
        if isinstance(data, dict):  # errore / giornata vuota
            continue
        for g in data:
            games.append({
                "id": g["gameid"], "round": int(g["round"]), "group": group, "code": code,
                "date": g["date"], "time": g.get("time"),
                "home": g["teamname_home"], "away": g["teamname_away"],
                "home_id": g["teamid_home"], "away_id": g["teamid_away"],
                "score_home": num(g.get("score_home")), "score_away": num(g.get("score_away")),
                "status": g.get("game_status"), "arena": g.get("arena"),
            })
    return games


# colonne della tabella destra del boxscore Lega
LEGA_COLS = ["pts", "min", "pf", "fd", "t2m", "t2a", "t2p", "t3m", "t3a", "t3p",
             "ftm", "fta", "ftp", "oreb", "dreb", "reb", "blk", "blka", "tov",
             "stl", "ast", "val", "oer"]


PERIODS = {}   # gid -> parziali [[a, b], ...] come sono nella pagina (orientamento deciso dopo)


def parse_periods(soup):
    t = soup.select_one(".match-result-periods table")
    if not t:
        return None
    out = []
    for tr in t.find_all("tr"):
        td = [x.get_text(strip=True) for x in tr.find_all("td")]
        if len(td) == 2 and all(re.fullmatch(r"\d+", x) for x in td):
            out.append([int(td[0]), int(td[1])])
    return out or None


def orient_periods(per, sh, sa):
    """La tabella dei parziali ha intestazioni poco affidabili: si orienta con il risultato finale."""
    if not per:
        return None
    a, b = sum(x[0] for x in per), sum(x[1] for x in per)
    if (a, b) == (sh, sa):
        return per
    if (b, a) == (sh, sa):
        return [[y, x] for x, y in per]
    return None


def fetch_boxscore(gid, code):
    html = get(BOX_URL.format(gid=gid, l=code, y=YEAR)).text
    soup = BeautifulSoup(html, "lxml")
    try:
        PERIODS[gid] = parse_periods(soup)
    except Exception:
        PERIODS[gid] = None
    wrap = soup.select_one("#boxscore-ajax-wrapper")
    if not wrap:
        raise RuntimeError("boxscore non trovato")
    names = [h.get_text(strip=True) for h in wrap.find_all("h3")]
    teams = []
    for k, outer in enumerate(wrap.select("div.table-wrapper-evo > table")):
        left = outer.select_one("td.table-left table")
        right = outer.select_one("td.table-right table")
        L = [[td for td in tr.find_all("td")] for tr in left.select("tbody tr")]
        R = [[td.get_text(strip=True) for td in tr.find_all("td")] for tr in right.select("tbody tr")]
        players, total = [], None
        for l, r in zip(L, R):
            if not l or not r:
                continue
            label = l[2].get_text(strip=True)
            if label == "Squadra":
                continue
            stats = {c: num(v) for c, v in zip(LEGA_COLS, r) if not c.endswith("p") or c == "pts"}
            if label == "Totali":
                total = stats
                continue
            a = l[2].find("a")
            players.append({
                "name": label,
                "pid": clean_pid(a["href"]) if a else None,
                "num": l[0].get_text(strip=True),
                "starter": l[1].get_text(strip=True) == "*",
                **{c: stats[c] for c in ["pts", "min", "pf", "fd", "blka", "t2m", "t2a", "t3m", "t3a",
                                          "ftm", "fta", "oreb", "dreb", "reb", "blk",
                                          "tov", "stl", "ast", "val"]},
                "pm": None,
            })
        teams.append({"name": names[k] if k < len(names) else None,
                      "players": players, "total": total})
    if len(teams) != 2:
        raise RuntimeError(f"attese 2 squadre, trovate {len(teams)}")
    return teams


def clean_pid(href):
    """id giocatore Lega (A12345); a volte il link ha caratteri spuri in coda."""
    m = re.search(r"/(A\d+)", href or "")
    return m.group(1) if m else (href or "").rsplit("/", 1)[-1] or None


def fill_names(arch):
    """Nome mancante nel boxscore: lo prende da altre partite o dal profilo dello stesso giocatore."""
    names = {}
    for g in arch["games"].values():
        for t in g["teams"]:
            for p in t["players"]:
                if p.get("name") and p.get("pid"):
                    names.setdefault(p["pid"], p["name"])
    for g in arch["games"].values():
        for t in g["teams"]:
            for p in t["players"]:
                p["pid"] = clean_pid("/" + p["pid"]) if p.get("pid") else p.get("pid")
                if not p.get("name") and p.get("pid") in names:
                    p["name"] = names[p["pid"]]


# ----------------------------------------------------------------- diretta.it
async def _reject_cookies(page):
    try:
        await page.click("#onetrust-reject-all-handler", timeout=6000)
    except Exception:
        pass


async def diretta_list(ctx, oldest_needed):
    """Elenco partite su diretta.it: [{mid, url, day, month, home, away, sh, sa}]"""
    page = await ctx.new_page()
    await page.goto(DIRETTA_RESULTS, wait_until="domcontentloaded", timeout=60000)
    await _reject_cookies(page)
    await page.wait_for_selector("[id^='g_3_']", timeout=30000)

    async def rows():
        for _ in range(3):
            await page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
            await page.wait_for_timeout(800)
        await page.evaluate("window.scrollTo(0, 0)")
        return await page.eval_on_selector_all("[id^='g_3_']", """els => els.map(e => ({
            mid: e.id.slice(4),
            url: (e.querySelector('a.eventRowLink')||{}).href,
            date: (e.querySelector('.event__time, [class*=dateContent]')||{}).textContent,
            home: (e.querySelector('.event__homeParticipant')||{}).textContent,
            away: (e.querySelector('.event__awayParticipant')||{}).textContent,
            sh: (e.querySelector('.event__score--home')||{}).textContent,
            sa: (e.querySelector('.event__score--away')||{}).textContent }))""")

    out = await rows()
    for _ in range(15):  # "Mostra altri" finche' non copriamo la data piu' vecchia necessaria
        dates = [_dd(r["date"]) for r in out if _dd(r["date"])]
        if not oldest_needed or (dates and min(dates) <= oldest_needed):
            break
        more = page.locator("[data-testid='wcl-buttonLink']", has_text="Mostra più incontri")
        if await more.count() == 0:
            break
        try:
            await more.first.scroll_into_view_if_needed()
            await more.first.click(timeout=5000)
            await page.wait_for_timeout(3000)
        except Exception:
            break
        new = await rows()
        if len(new) == len(out):
            break
        out = new
    await page.close()
    return [r for r in out if r["url"]]


def _dd(s):
    """'06.12. 18:00' -> (mese, giorno) ordinabile nella stagione (set->giu)."""
    m = re.search(r"(\d{2})\.(\d{2})\.", s or "")
    if not m:
        return None
    d, mo = int(m.group(1)), int(m.group(2))
    return ((mo - 8) % 12, d)


async def diretta_stats(ctx, url, sem):
    """Statistiche giocatori di una partita (dict con 'teams' e 'rows')."""
    async with sem:
        page = await ctx.new_page()
        try:
            base = url.split("?")[0].rstrip("/")
            mid = url.split("mid=")[-1]
            target = f"{base}/riassunto/statistiche-giocatore/generale/?mid={mid}"
            await page.goto(target, wait_until="domcontentloaded", timeout=60000)
            await _reject_cookies(page)
            await page.wait_for_selector(".playerStatsTable__row", timeout=25000)
            await page.wait_for_timeout(800)
            header = await page.eval_on_selector_all(
                ".playerStatsTable__headerCell", "e=>e.map(x=>x.textContent.trim())")
            rows = await page.eval_on_selector_all(".playerStatsTable__row", """rs => rs.map(r => {
                const a = r.querySelector('a');
                return {name: (r.querySelector('.playerStatsTable__participantNameCell')||{}).textContent,
                        href: a ? a.getAttribute('href') : null,
                        cells: [...r.querySelectorAll('.playerStatsTable__cell')].slice(1).map(c=>c.textContent.trim())};
            })""")
            return {"header": header, "rows": rows}
        finally:
            await page.close()


def parse_diretta(raw):
    hdr = raw["header"]
    # le intestazioni GIOCATORE/TEAM hanno classi diverse: le celle partono da TEAM
    cols = ["TEAM"] + [h for h in hdr if h not in ("GIOCATORE", "TEAM")]
    out = []
    for r in raw["rows"]:
        d = dict(zip(cols, r["cells"]))
        slug = (r["href"] or "").strip("/").split("/")
        out.append({
            "name": (r["name"] or "").strip(),
            "slug": slug[1] if len(slug) >= 2 else "",
            "team": d.get("TEAM", ""),
            "pts": num(d.get("PNT")),
            "pm": num(d.get("+/-")) if d.get("+/-") not in (None, "") else 0,
            "min": d.get("MIN", ""),
        })
    return out


def surname_parts(dname):
    """'Tio T. W.' -> ['tio'] ; 'Mabor Dut Biar A.' -> ['mabor','dut','biar']"""
    parts = re.split(r"[\s\-]+", dname.strip())
    while len(parts) > 1 and re.fullmatch(r"[^\W\d_]{1,2}\.", parts[-1]):
        parts = parts[:-1]
    return [norm(p) for p in parts if norm(p)]


def surname_of(dname):
    return "".join(surname_parts(dname))


def name_tokens(n):
    return {norm(t) for t in re.split(r"[\s\-']+", n) if norm(t)}


def _cand(dp, roster):
    sur = surname_of(dp["name"])
    slug = norm(dp["slug"])
    init = norm(dp["name"].split()[-1])[:1] if dp["name"] else ""
    c = [p for p in roster if sur and sur in norm(p["name"])]
    if not c:
        sp = set(surname_parts(dp["name"]))
        c = [p for p in roster if sp and sp <= name_tokens(p["name"])]
    if not c and slug:
        c = [p for p in roster if norm(p["name"]) == slug or sorted(norm(x) for x in p["name"].split())
             == sorted(norm(x) for x in dp["slug"].split("-"))]
    if len(c) > 1 and init:
        c2 = [p for p in c if norm(p["name"])[:1] == init]
        c = c2 or c
    if len(c) > 1:
        c2 = [p for p in c if p["pts"] == dp["pts"]]
        c = c2 or c
    return c


def merge_pm(game, drows, anomalies):
    """Assegna il +/- di diretta ai giocatori Lega. Ritorna True se ok."""
    sides = {"home": game["teams"][0]["players"], "away": game["teams"][1]["players"]}
    abbrs = []
    for d in drows:
        if d["team"] not in abbrs:
            abbrs.append(d["team"])
    if len(abbrs) != 2:
        anomalies.append(f"{game['id']}: diretta ha {len(abbrs)} sigle squadra")
        return False
    score = {}
    for ab in abbrs:
        for side, roster in sides.items():
            score[(ab, side)] = sum(1 for d in drows if d["team"] == ab and _cand(d, roster))
    if score[(abbrs[0], "home")] + score[(abbrs[1], "away")] >= score[(abbrs[0], "away")] + score[(abbrs[1], "home")]:
        amap = {abbrs[0]: "home", abbrs[1]: "away"}
    else:
        amap = {abbrs[0]: "away", abbrs[1]: "home"}
    matched = 0
    for r in sides.values():
        for p in r:
            p["pm"] = None
            p.pop("pts_diretta", None)
    flagged = set()
    for d in drows:
        roster = sides[amap[d["team"]]]
        c = _cand(d, roster)
        if len(c) != 1:
            anomalies.append(f"{game['id']} ({game['home']}-{game['away']}): giocatore diretta "
                             f"'{d['name']}' non abbinato ({len(c)} candidati)")
            continue
        p = c[0]
        if p["pts"] != d["pts"]:
            p["pts_diretta"] = d["pts"]
            flagged.add(p["name"])
            anomalies.append(f"{game['id']} ({game['home']}-{game['away']}): punti diversi per "
                             f"{p['name']} (Lega {p['pts']}, diretta.it {d['pts']}) - +/- non usato")
            continue
        p["pm"] = d["pm"]
        p["diretta_slug"] = d["slug"]
        matched += 1
    # chi ha giocato almeno 5' ma non e' su diretta.it: +/- conta 0
    missing = [p["name"] for r in sides.values() for p in r
               if p["min"] >= 5 and p["pm"] is None and p["name"] not in flagged]
    if missing:
        anomalies.append(f"{game['id']} ({game['home']}-{game['away']}): assenti su diretta.it "
                         f"(+/- = 0): {', '.join(missing)}")
    return matched > 0


GENERIC = {"basket", "pallacanestro", "club"}


def team_ok(dname, lname):
    toks = [norm(t) for t in (dname or "").split()]
    toks = [t for t in toks if len(t) >= 4 and t not in GENERIC]
    ln = norm(lname)
    return bool(toks) and all(t in ln for t in toks)


def match_diretta(game, dlist, anomalies):
    """Trova la partita su diretta.it: stesse squadre casa/trasferta (unico in stagione
    regolare); data e punteggio servono da verifica."""
    cands = [r for r in dlist if team_ok(r["home"], game["home"]) and team_ok(r["away"], game["away"])]
    if len(cands) > 1:
        d, m, _ = game["date"].split("/")
        c2 = [r for r in cands if (r["date"] or "").startswith(f"{d}.{m}.")]
        cands = c2 or cands
    if len(cands) != 1:
        return None
    r = cands[0]
    tag = f"{game['id']} ({game['home']}-{game['away']})"
    if r["sh"] and (num(r["sh"]) != game["score_home"] or num(r["sa"]) != game["score_away"]):
        anomalies.append(f"{tag}: punteggio diverso tra Lega {game['score_home']}-{game['score_away']} "
                         f"e diretta.it {r['sh']}-{r['sa']}")
    d, m, _ = game["date"].split("/")
    if r["date"] and not r["date"].startswith(f"{d}.{m}."):
        anomalies.append(f"{tag}: data diversa tra Lega {game['date']} e diretta.it {r['date']}")
    return r


async def fill_pm(games, anomalies):
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        ctx = await browser.new_context(user_agent=UA, locale="it-IT",
                                        viewport={"width": 1280, "height": 900})
        # blocca risorse pesanti
        await ctx.route(re.compile(r".*\.(png|jpe?g|gif|webp|svg|woff2?)(\?.*)?$"), lambda r: r.abort())
        oldest = min(_dd(g["date"][:5].replace("/", ".") + ".") for g in games)
        dlist = await diretta_list(ctx, oldest)
        log(f"diretta.it: {len(dlist)} partite in elenco")
        sem = asyncio.Semaphore(4)
        jobs = []
        for g in games:
            row = match_diretta(g, dlist, anomalies)
            if not row:
                anomalies.append(f"{g['id']} ({g['date']} {g['home']}-{g['away']}): non trovata su diretta.it")
                continue
            g["diretta_mid"] = row["mid"]
            g["diretta_url"] = row["url"]
            jobs.append((g, asyncio.create_task(diretta_stats(ctx, row["url"], sem))))
        ok = 0
        for g, t in jobs:
            try:
                raw = await t
                if merge_pm(g, parse_diretta(raw), anomalies):
                    g["pm_source"] = "diretta"
                    ok += 1
            except Exception as e:
                anomalies.append(f"{g['id']}: errore diretta.it ({type(e).__name__}: {str(e)[:80]})")
        await browser.close()
        return ok


# ----------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--league", default="a2", choices=list(LEAGUES))
    ap.add_argument("--refresh-box", action="store_true",
                    help="riscarica i boxscore Lega delle partite gia' in archivio (tiene +/- e profili)")
    ap.add_argument("--no-profiles", action="store_true", help="non cercare ruoli/nazionalita'/eta'")
    ap.add_argument("--naz-full", action="store_true", help="ricontrolla la nazionalità di tutti")
    ap.add_argument("--no-diretta", action="store_true", help="usa solo i dati della Lega")
    ap.add_argument("--full", action="store_true", help="riscarica tutto")
    ap.add_argument("--redo-diretta", action="store_true", help="ricalcola il +/- di tutte le partite")
    args = ap.parse_args()
    configure(args.league)
    log(f"=== {CFG['name']} ===")

    arch = {"season": YEAR, "league": args.league, "games": {}}
    if ARCHIVE.exists() and not args.full:
        arch = json.loads(ARCHIVE.read_text())
    games = arch["games"]
    anomalies = []

    sched = fetch_schedule()
    finished = [g for g in sched if g["status"] == "finished"]
    log(f"Calendario: {len(sched)} partite, {len(finished)} giocate, in archivio {len(games)}")

    if args.refresh_box:
        for gid, rec in games.items():
            try:
                fresh = fetch_boxscore(gid, rec.get("code") or next(iter(CFG["groups"])))
            except Exception as e:
                anomalies.append(f"{gid}: boxscore non riscaricato ({e})")
                continue
            for old_t, new_t in zip(rec["teams"], fresh):
                old = {p["pid"] or p["name"]: p for p in old_t["players"]}
                for np_ in new_t["players"]:
                    op = old.get(np_["pid"] or np_["name"])
                    if op:
                        for k, v in np_.items():
                            if k not in ("pm",):
                                op.setdefault(k, v) if k not in ("fd", "blka") else op.__setitem__(k, v)
            time.sleep(0.2)
        log(f"Boxscore riscaricati: {len(games)}")

    new = []
    for g in finished:
        if g["id"] in games:
            games[g["id"]]["round"] = g["round"]  # aggiorna eventuale spostamento
            games[g["id"]]["group"] = g["group"]
            games[g["id"]]["code"] = g["code"]
            continue
        try:
            teams = fetch_boxscore(g["id"], g["code"])
        except Exception as e:
            anomalies.append(f"{g['id']} ({g['home']}-{g['away']}): boxscore non scaricabile ({e})")
            continue
        rec = {k: g[k] for k in ("id", "round", "group", "code", "date", "time", "home", "away",
                                 "home_id", "away_id", "score_home", "score_away")}
        rec["teams"] = teams
        rec["periods"] = orient_periods(PERIODS.get(g["id"]), g["score_home"], g["score_away"])
        rec["pm_source"] = None
        games[g["id"]] = rec
        new.append(rec)
        log(f"  + G{g['round']:>2} {g['id']} {g['home']} {g['score_home']}-{g['score_away']} {g['away']}")
        time.sleep(0.3)

    # parziali per quarto delle partite già in archivio (una volta sola)
    miss = [g for g in games.values() if "periods" not in g or (g["periods"] is None and g.get("per_tries", 0) < 2)]
    if miss:
        log(f"Parziali per quarto: {len(miss)} partite")
        for g in miss:
            try:
                soup = BeautifulSoup(get(BOX_URL.format(gid=g["id"], l=g.get("code") or next(iter(CFG["groups"])), y=YEAR)).text, "lxml")
                g["periods"] = orient_periods(parse_periods(soup), g["score_home"], g["score_away"])
            except Exception:
                g["periods"] = None
            if g["periods"] is None:
                g["per_tries"] = g.get("per_tries", 0) + 1
            time.sleep(0.15)
        bad = [g["id"] for g in miss if g["periods"] is None]
        if bad:
            anomalies.append(f"parziali per quarto non disponibili o non coerenti col risultato: {', '.join(bad[:15])}")

    # classifica ufficiale della Lega (per girone)
    st = {}
    for code, group in CFG["groups"].items():
        rds = [g["round"] for g in finished if g["code"] == code]
        if not rds:
            continue
        try:
            data = get(STANDINGS_URL.format(y=YEAR, l=code, r=max(rds))).json()
            rows = sorted(data.values(), key=lambda x: int(x["position"])) if isinstance(data, dict) else data
            st[group or "_"] = [{"pos": int(x["position"]), "team": x["teamname"], "g": int(x["games"]), "w": int(x["win"]),
                                 "l": int(x["loss"]), "pf": int(x["score"]), "pa": int(x["against"]), "pts": int(x["points"]),
                                 "wh": int(x["winhome"]), "lh": int(x["losshome"]), "wa": int(x["winaway"]), "la": int(x["lossaway"]),
                                 "last5": x.get("last5")} for x in rows]
        except Exception as e:
            anomalies.append(f"classifica ufficiale non scaricata ({code}): {type(e).__name__}")
    if st:
        arch["standings"] = st
        arch["standings_round"] = {grp: max(g["round"] for g in finished if (g["group"] or "_") == grp) for grp in st}

    diretta_ok = None
    if args.redo_diretta:
        for g in games.values():
            g["pm_source"] = None
            g["pm_tries"] = 0

    def incomplete(g):
        if not g.get("pm_source"):
            return True
        return any(p["min"] >= 5 and p["pm"] is None and "pts_diretta" not in p
                   for t in g["teams"] for p in t["players"])
    todo = [g for g in games.values() if incomplete(g) and g.get("pm_tries", 0) < 3]
    if not DIRETTA_RESULTS:
        args.no_diretta = True
    if todo and not args.no_diretta:
        for g in todo:
            g["pm_tries"] = g.get("pm_tries", 0) + 1
        log(f"Cerco il +/- su diretta.it per {len(todo)} partite...")
        try:
            diretta_ok = asyncio.run(fill_pm(todo, anomalies))
            log(f"  +/- ottenuto per {diretta_ok}/{len(todo)} partite")
        except Exception as e:
            diretta_ok = 0
            anomalies.append(f"diretta.it non raggiungibile: {type(e).__name__}: {str(e)[:150]}")
            log("  diretta.it non disponibile: uso solo i dati della Lega")

    arch["updated"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    fill_names(arch)
    for k in [k for k in arch.get("profiles", {}) if not re.fullmatch(r"A\d+", k)]:
        arch["profiles"].pop(k)
    arch["pm_available"] = DIRETTA_RESULTS is not None   # Serie B: diretta.it non la copre -> +/- = 0
    arch["schedule"] = [{k: g.get(k) for k in ("id", "round", "group", "date", "time", "home", "away", "status",
                                                "score_home", "score_away", "arena")} for g in sched]
    prof_stats = None
    if not args.no_profiles:
        import profiles
        try:
            prof_stats = profiles.update(arch, CFG, anomalies, use_diretta=bool(DIRETTA_RESULTS) and not args.no_diretta)
        except Exception as e:
            anomalies.append(f"profili giocatori non aggiornati: {type(e).__name__}: {str(e)[:150]}")
        import nationality
        try:
            nat = nationality.update(arch, CFG, anomalies, use_diretta=bool(DIRETTA_RESULTS) and not args.no_diretta,
                                     full=args.naz_full)
            prof_stats = dict(prof_stats or {}, nazionalita=nat)
            nat_rep = nationality.formati(arch, anomalies)
            prof_stats["formati"] = [[t, n, esito, ids] for t, n, esito, ids in nat_rep]
        except Exception as e:
            anomalies.append(f"nazionalità non controllate: {type(e).__name__}: {str(e)[:150]}")
    arch["last_run"] = {"new_games": len(new), "diretta_tried": len(todo) if not args.no_diretta else 0,
                        "diretta_ok": diretta_ok, "profiles": prof_stats, "anomalies": anomalies}
    ARCHIVE.parent.mkdir(parents=True, exist_ok=True)
    ARCHIVE.write_text(json.dumps(arch, ensure_ascii=False, indent=1))
    log(f"Archivio salvato: {len(games)} partite ({len(new)} nuove)")
    if anomalies:
        log(f"\nAnomalie in fase di scaricamento ({len(anomalies)}):")
        for a in anomalies:
            log("  - " + a)


if __name__ == "__main__":
    sys.exit(main())
