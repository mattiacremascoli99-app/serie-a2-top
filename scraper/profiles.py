"""Ruolo, nazionalita' e data di nascita dei giocatori.

Ordine delle fonti (per ogni dato si prende la prima che ce l'ha):
  1. rosa della squadra sul sito della Lega (ruolo, data di nascita, altezza,
     nazionalita' SPORTIVA "Naz. Sport" = quella che conta per italiani/stranieri);
  2. pagina giocatore della Lega /giocatore/wp/<id> (ruolo, nascita, nazionalita');
  3. diretta.it: rosa della squadra (nazionalita', eta') e scheda giocatore
     (data di nascita, ruolo).
Si cercano solo i giocatori nuovi (o con dati mancanti, al massimo 3 tentativi).
"""
import asyncio
import re
import time

from bs4 import BeautifulSoup

import update as U

LEGA = "https://www.legapallacanestro.com"

# ruoli della Lega -> 5 ruoli del sito. "Ala" senza altra indicazione:
# piccola se sotto i 203 cm, grande da 203 cm in su (vedi "Come si calcola").
ROLE_MAP = {"play": "PM", "playmaker": "PM", "play/guardia": "G", "guardia": "G",
            "guardia/ala": "AP", "ala piccola": "AP", "ala grande": "AG",
            "ala/centro": "AG", "centro": "C", "pivot": "C"}
ALA_SPLIT_CM = 203

# nazionalita' (sigle Lega e nomi diretta.it) -> sigla a 3 lettere
COUNTRY = {"italia": "ITA", "stati uniti": "USA", "usa": "USA", "argentina": "ARG", "montenegro": "MNE",
           "lituania": "LTU", "bosnia ed erzegovina": "BIH", "senegal": "SEN", "serbia": "SRB",
           "croazia": "CRO", "slovenia": "SLO", "francia": "FRA", "spagna": "ESP", "grecia": "GRE",
           "canada": "CAN", "brasile": "BRA", "nigeria": "NGR", "mali": "MLI", "camerun": "CMR",
           "estonia": "EST", "lettonia": "LAT", "irlanda": "IRL", "belgio": "BEL", "albania": "ALB",
           "sud sudan": "SSD", "benin": "BEN", "germania": "GER", "polonia": "POL", "ucraina": "UKR",
           "georgia": "GEO", "macedonia del nord": "MKD", "costa d'avorio": "CIV", "olanda": "NED",
           "paesi bassi": "NED", "gran bretagna": "GBR", "inghilterra": "GBR", "australia": "AUS",
           "repubblica ceca": "CZE", "rd del congo": "COD", "congo": "CGO", "guinea": "GUI",
           "romania": "ROU", "bulgaria": "BUL", "ungheria": "HUN", "finlandia": "FIN", "svezia": "SWE",
           "uruguay": "URU", "venezuela": "VEN", "portorico": "PUR", "puerto rico": "PUR", "turchia": "TUR",
           "israele": "ISR", "russia": "RUS", "slovacchia": "SVK", "austria": "AUT", "svizzera": "SUI",
           "danimarca": "DEN", "norvegia": "NOR", "islanda": "ISL", "cuba": "CUB", "rep. dominicana": "DOM",
           "repubblica dominicana": "DOM", "ghana": "GHA", "angola": "ANG", "egitto": "EGY",
           "marocco": "MAR", "tunisia": "TUN", "capo verde": "CPV", "gambia": "GAM", "kosovo": "KOS",
           "bosnia & herzegovina": "BIH", "bosnia-erzegovina": "BIH", "sudan sud": "SSD", "sudan del sud": "SSD",
           "stati uniti d'america": "USA", "gran bretagna e irlanda del nord": "GBR", "regno unito": "GBR",
           "rd congo": "COD", "repubblica democratica del congo": "COD", "malta": "MLT", "bielorussia": "BLR",
           "lussemburgo": "LUX", "nuova zelanda": "NZL", "messico": "MEX", "cile": "CHI", "colombia": "COL",
           "peru": "PER", "perù": "PER", "giamaica": "JAM", "bahamas": "BAH", "haiti": "HAI", "cina": "CHN",
           "giappone": "JPN", "filippine": "PHI", "corea del sud": "KOR", "iran": "IRI", "libano": "LBN",
           "giordania": "JOR", "armenia": "ARM", "azerbaigian": "AZE", "kazakistan": "KAZ", "moldavia": "MDA",
           "cipro": "CYP", "portogallo": "POR", "scozia": "SCO", "galles": "WAL", "irlanda del nord": "NIR",
           "togo": "TOG", "burkina faso": "BUR", "niger": "NIG", "ciad": "CHA", "sudan": "SUD", "kenya": "KEN",
           "uganda": "UGA", "tanzania": "TAN", "ruanda": "RWA", "gabon": "GAB", "guinea equatoriale": "GEQ",
           "sierra leone": "SLE", "liberia": "LBR", "etiopia": "ETH", "sudafrica": "RSA", "zimbabwe": "ZIM"}


def norm_country(s):
    s = (s or "").strip()
    if not s:
        return None
    k = s.lower()
    if k in COUNTRY:
        return COUNTRY[k]
    parts = [p.strip().upper() for p in re.split(r"[/\-,]", s) if p.strip()]
    parts = ["ITA" if p in ("ITALIA", "ITALIANA", "ITALIANO") else p for p in parts]
    # sigle doppie scritte attaccate ("ITAARG") -> "ITA/ARG"
    parts = [q for p in parts for q in ([p[:3], p[3:]] if len(p) == 6 and p.isalpha() else [p])]
    return "/".join(parts) if parts else None


def map_role(raw, height):
    r = (raw or "").strip().lower()
    if not r:
        return None
    if r == "ala":
        if height:
            return "AG" if height >= ALA_SPLIT_CM else "AP"
        return None
    return ROLE_MAP.get(r)


def parse_date(s):
    m = re.match(r"\s*(\d{1,2})[/.](\d{1,2})[/.](\d{4})", s or "")
    if not m:
        return None
    d, mo, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
    if y < 1960 or y > 2015:
        return None
    return f"{y:04d}-{mo:02d}-{d:02d}"


def toks(n):
    return frozenset(U.norm(t) for t in re.split(r"[\s\-']+", n or "") if U.norm(t))


def roster_lookup(rows, name):
    t = toks(name)
    c = [r for r in rows if r["toks"] == t]
    if not c:
        c = [r for r in rows if r["toks"] and (r["toks"] <= t or t <= r["toks"])]
    return c[0] if len(c) == 1 else None


# ----------------------------------------------------------------- Lega
def lega_team_urls(series):
    s = BeautifulSoup(U.get(f"{LEGA}/serie/{series}/squadre").text, "lxml")
    out = {}
    for a in s.select("a[href]"):
        t = a.get_text(" ", strip=True)
        if t and re.match(r"^/serie-[a-z0-9]+/[^/?#]+$", a["href"]):
            out[t] = a["href"]
    return out


def lega_roster(path):
    s = BeautifulSoup(U.get(LEGA + path).text, "lxml")
    t = s.select_one("#roster-wrapper table")
    if not t:
        return []
    head = [th.get_text(strip=True) for th in t.select("thead th")]
    rows = []
    for tr in t.select("tbody tr"):
        d = dict(zip(head, [td.get_text(" ", strip=True) for td in tr.find_all("td")]))
        h = d.get("Alt. (cm)", "")
        rows.append({"name": d.get("Atleta", ""), "toks": toks(d.get("Atleta", "")),
                     "ruolo": d.get("Ruolo", ""), "nascita": parse_date(d.get("Anno Nasc.", "")),
                     "alt": int(h) if h.isdigit() and 150 < int(h) < 240 else None,
                     "naz_sport": norm_country(d.get("Naz. Sport", ""))})
    return rows


def lega_player(pid):
    s = BeautifulSoup(U.get(f"{LEGA}/giocatore/wp/{pid}").text, "lxml")
    d = {"ruolo": (s.select_one(".player-data .ruolo").get_text(strip=True)
                   if s.select_one(".player-data .ruolo") else "")}
    for li in s.select(".player-mini-specs li"):
        lab, val = li.select_one(".spec-label"), li.select_one(".spec-value")
        if lab and val:
            d[lab.get_text(strip=True).rstrip(":")] = val.get_text(strip=True)
    h = re.match(r"(\d+)", d.get("Altezza", ""))
    return {"ruolo": d["ruolo"], "nascita": parse_date(d.get("Data di nascita", "")),
            "alt": int(h.group(1)) if h and 150 < int(h.group(1)) < 240 else None,
            "naz": norm_country(d.get("Nazionalità", ""))}


# ----------------------------------------------------------------- diretta.it
async def diretta_fill(missing, team_ids):
    """missing: {pid: {"name", "team", "prof"}}; team_ids: {nome squadra Lega: (slug, id)}"""
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(user_agent=U.UA, locale="it-IT")
        await ctx.route(re.compile(r".*\.(png|jpe?g|gif|webp|svg|woff2?)(\?.*)?$"), lambda r: r.abort())
        pg = await ctx.new_page()
        rosters = {}
        for team in {m["team"] for m in missing.values()}:
            if team not in team_ids:
                continue
            slug, tid = team_ids[team]
            try:
                await pg.goto(f"https://www.diretta.it/squadra/{slug}/{tid}/rosa/", timeout=60000)
                await U._reject_cookies(pg)
                await pg.wait_for_selector(".lineupTable__row", state="attached", timeout=20000)
                rows = await pg.evaluate("""[...document.querySelectorAll('.lineupTable__row')].map(x=>[
                    (x.querySelector('.flag')||{}).title||'', ((x.querySelector('a')||{}).textContent||'').trim(),
                    (x.querySelector('a')||{}).href||'', ((x.querySelector('.lineupTable__cell--age')||{}).textContent||'').trim()])""")
                uniq = {r[2]: r for r in rows if r[2]}
                rosters[team] = [{"naz": r[0], "name": r[1], "toks": toks(r[1]), "url": r[2], "eta": r[3]}
                                 for r in uniq.values()]
            except Exception:
                rosters[team] = []
        for pid, m in missing.items():
            r = roster_lookup(rosters.get(m["team"], []), m["name"])
            if not r:
                continue
            prof = m["prof"]
            if not prof.get("naz"):
                prof["naz"] = norm_country(r["naz"])
                prof["naz_src"] = "diretta.it"
            # scheda giocatore: data di nascita e ruolo
            try:
                await pg.goto(r["url"], timeout=60000)
                await pg.wait_for_timeout(2500)
                txt = await pg.inner_text("body")
                if not prof.get("nascita"):
                    mm = re.search(r"\((\d{2}\.\d{2}\.\d{4})\)", txt)
                    if mm:
                        prof["nascita"] = parse_date(mm.group(1))
                        prof["nascita_src"] = "diretta.it"
                if not prof.get("ruolo"):
                    k = txt.find("Età")
                    seg = txt[max(0, k - 120):k] if k > 0 else ""
                    mm = re.search(r"\b(Playmaker|Guardia|Ala piccola|Ala grande|Ala|Centro)\b", seg)
                    if mm:
                        prof["ruolo_fonte"] = mm.group(1) + " (diretta.it)"
                        prof["ruolo"] = map_role(mm.group(1), prof.get("alt"))
            except Exception:
                pass
        await b.close()


# ----------------------------------------------------------------- principale
def update(arch, cfg, anomalies, use_diretta=True):
    profiles = arch.setdefault("profiles", {})
    seen = {}  # pid -> (nome, squadra piu' recente)
    for g in sorted(arch["games"].values(), key=lambda g: g["date"][6:] + g["date"][3:5] + g["date"][:2]):
        for t in g["teams"]:
            for p in t["players"]:
                if p.get("pid") and p["min"] > 0:
                    seen[p["pid"]] = (p["name"], t["name"])

    def complete(pr):
        return pr.get("ruolo") and pr.get("nascita") and (pr.get("naz_sport") or pr.get("naz"))

    todo = [pid for pid in seen if not (pid in profiles and complete(profiles[pid]))
            and profiles.get(pid, {}).get("tries", 0) < 3]
    if not todo:
        return {"new": 0, "total": len(profiles)}
    U.log(f"Profili: cerco {len(todo)} giocatori")

    urls = lega_team_urls(cfg["series"])
    rosters = {}
    for team in {seen[pid][1] for pid in todo}:
        path = urls.get(team)
        if not path:
            cand = [v for k, v in urls.items() if U.norm(k) == U.norm(team)]
            path = cand[0] if cand else None
        try:
            rosters[team] = lega_roster(path) if path else []
        except Exception:
            rosters[team] = []
        time.sleep(0.2)

    missing = {}
    for pid in todo:
        name, team = seen[pid]
        prof = profiles.setdefault(pid, {})
        prof["tries"] = prof.get("tries", 0) + 1
        r = roster_lookup(rosters.get(team, []), name)
        if r:
            for k in ("nascita", "alt", "naz_sport"):
                if r[k] and not prof.get(k):
                    prof[k] = r[k]
            if r["ruolo"] and not prof.get("ruolo_lega"):
                prof["ruolo_lega"] = r["ruolo"]
        if not complete_lega(prof):
            try:
                d = lega_player(pid)
                time.sleep(0.15)
                if d["ruolo"] and not prof.get("ruolo_lega"):
                    prof["ruolo_lega"] = d["ruolo"]
                for k in ("nascita", "alt", "naz"):
                    if d[k] and not prof.get(k):
                        prof[k] = d[k]
            except Exception:
                pass
        if prof.get("ruolo_lega"):
            prof["ruolo"] = map_role(prof["ruolo_lega"], prof.get("alt"))
        if not complete(prof):
            missing[pid] = {"name": name, "team": team, "prof": prof}

    if missing and use_diretta:
        # id squadra su diretta.it = quello presente in tutte le partite di quella squadra
        sets = {}
        for g in arch["games"].values():
            u = (g.get("diretta_url") or "").split("/partita/basket/")[-1]
            ids = set(re.findall(r"([a-z0-9\-]+)-([A-Za-z0-9]{8})(?=/)", u))
            if len(ids) != 2:
                continue
            for team in (g["home"], g["away"]):
                sets[team] = sets[team] & ids if team in sets else set(ids)
        fixed = {t: next(iter(v)) for t, v in sets.items() if len(v) == 1}
        U.log(f"Profili: {len(missing)} incompleti, provo diretta.it")
        try:
            asyncio.run(diretta_fill(missing, fixed))
        except Exception as e:
            anomalies.append(f"profili: diretta.it non raggiungibile ({type(e).__name__})")

    for pid, prof in profiles.items():
        if complete(prof):
            prof.pop("tries", None)
    n_ok = sum(1 for pid in seen if complete(profiles.get(pid, {})))
    return {"new": len(todo), "total": len(seen), "complete": n_ok}


def complete_lega(pr):
    return pr.get("ruolo_lega") and pr.get("nascita") and (pr.get("naz_sport") or pr.get("naz")) and pr.get("alt")
