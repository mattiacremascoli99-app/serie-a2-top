"""Nazionalità e "italiano ai fini del campionato", confrontando più fonti.

Fonti salvate separatamente nel profilo di ogni giocatore:
  naz_sport    rosa della squadra sul sito Lega, colonna "Naz. Sport"
  naz_scheda   scheda giocatore sul sito Lega (/giocatore/wp/Axxxx), campo "Nazionalità"
  naz_diretta  bandiera nella rosa della squadra su diretta.it (solo Serie A2)

Risultato (calcolato da decide()):
  nazionalita  paese del giocatore (una sigla) oppure None se le fonti non bastano
  ita_camp     1 = italiano per il campionato, 0 = straniero, None = nessuna fonte lo dice
  naz_verifica True se le fonti non sono d'accordo o lasciano un dubbio
  naz_note     cosa dice ogni fonte, in italiano
"""
import asyncio
import re
import time

import update as U
import profiles as PR

VERSION = 3   # cambiare per far ricontrollare tutti


# sigle diverse per lo stesso paese tra Lega e diretta.it
EQUIV = {"NIG": "NGR", "CGO": "COD", "ENG": "GBR", "SCO": "GBR", "WAL": "GBR", "BOS": "BIH", "SUD": "SSD"}


def parts(v):
    return [EQUIV.get(p, p) for p in (v or "").split("/") if p]


def decide(pr):
    S, C, D = pr.get("naz_sport"), pr.get("naz_scheda"), pr.get("naz_diretta")
    D = EQUIV.get(D, D) if D else D
    src = []
    if S: src.append(f"rosa Lega (Naz. Sport): {S}")
    if C: src.append(f"scheda Lega: {C}")
    if D: src.append(f"diretta.it: {D}")
    note = "; ".join(src) or "nessuna fonte"
    dubbi = []

    lega = S or C
    if S and C and set(parts(S)) != set(parts(C)):
        dubbi.append("rosa e scheda della Lega non coincidono")
    L = parts(lega)
    has_ita = "ITA" in L
    foreign = [p for p in L if p != "ITA"]

    # --- nazionalità (paese)
    naz = None
    if D:
        if not L or D in L:
            naz = D
        else:
            dubbi.append(f"diretta.it ({D}) non compare tra le nazionalità della Lega ({lega})")
    elif len(L) == 1:
        naz = L[0]
    elif L:
        dubbi.append(f"doppia nazionalità {lega} e nessuna seconda fonte che indichi il paese")

    # --- italiano ai fini del campionato
    ita = None
    if L == ["ITA"]:
        if D in (None, "ITA"):
            ita = 1                       # tesserato come italiano (nazionalità sportiva ITA)
        else:
            dubbi.append("la Lega lo tessera come italiano, diretta.it no")
    elif L and not has_ita:
        if D == "ITA":
            dubbi.append("diretta.it lo indica italiano, la Lega no")
        else:
            ita = 0
    elif has_ita and foreign:
        ita = 1                           # la Lega lo tessera con doppia nazionalità che comprende ITA:
                                          # passaporto italiano -> italiano per il campionato (regola LNP)
    if naz:   # mostra la sigla come la scrive la Lega (le equivalenze servono solo per confrontare)
        orig = [p for p in (lega or "").split("/") if p and EQUIV.get(p, p) == naz]
        naz = orig[0] if orig else naz
    pr["nazionalita"] = naz
    pr["ita_camp"] = ita
    pr["naz_verifica"] = bool(dubbi)
    pr["naz_note"] = note + (" → " + "; ".join(dubbi) if dubbi else "")
    return pr


def team_ids_from_games(arch):
    sets = {}
    for g in arch["games"].values():
        u = (g.get("diretta_url") or "").split("/partita/basket/")[-1]
        ids = set(re.findall(r"([a-z0-9\-]+)-([A-Za-z0-9]{8})(?=/)", u))
        if len(ids) != 2:
            continue
        for team in (g["home"], g["away"]):
            sets[team] = sets[team] & ids if team in sets else set(ids)
    return {t: next(iter(v)) for t, v in sets.items() if len(v) == 1}


async def diretta_rosters(teams, team_ids):
    from playwright.async_api import async_playwright
    out = {}
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(user_agent=U.UA, locale="it-IT")
        await ctx.route(re.compile(r".*\.(png|jpe?g|gif|webp|svg|woff2?)(\?.*)?$"), lambda r: r.abort())
        pg = await ctx.new_page()
        for team in teams:
            if team not in team_ids:
                continue
            slug, tid = team_ids[team]
            for attempt in range(2):
                try:
                    await pg.goto(f"https://www.diretta.it/squadra/{slug}/{tid}/rosa/", timeout=60000)
                    await U._reject_cookies(pg)
                    await pg.wait_for_selector(".lineupTable__row", state="attached", timeout=20000)
                    rows = await pg.evaluate("""[...document.querySelectorAll('.lineupTable__row')].map(x=>[
                        (x.querySelector('.flag')||{}).title||'', ((x.querySelector('a')||{}).textContent||'').trim(),
                        (x.querySelector('a')||{}).href||''])""")
                    uniq = {r[2]: r for r in rows if r[2]}
                    out[team] = [{"naz": r[0], "name": r[1], "toks": PR.toks(r[1])} for r in uniq.values()]
                    break
                except Exception:
                    await pg.wait_for_timeout(2000)
        await b.close()
    return out


def _surname_toks(dname):
    """'Mack T. S.' -> {'mack'}; 'Mabor Dut Biar A.' -> {'mabor','dut','biar'}"""
    return {t for t in PR.toks(dname) if len(t) > 1}


async def diretta_flags_from_games(wanted):
    """wanted: {pid: (nome Lega, [url partite diretta])} -> {pid: bandiera}"""
    from playwright.async_api import async_playwright
    out = {}
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(user_agent=U.UA, locale="it-IT")
        await ctx.route(re.compile(r".*\.(png|jpe?g|gif|webp|svg|woff2?)(\?.*)?$"), lambda r: r.abort())
        pg = await ctx.new_page()
        cache = {}
        for pid, (name, urls) in wanted.items():
            ltoks = set(PR.toks(name))
            for url in urls[:2]:
                if url not in cache:
                    base, mid = url.split("?")[0].rstrip("/"), url.split("mid=")[-1]
                    try:
                        await pg.goto(f"{base}/riassunto/statistiche-giocatore/generale/?mid={mid}", timeout=60000)
                        await U._reject_cookies(pg)
                        await pg.wait_for_selector(".playerStatsTable__row", timeout=20000)
                        cache[url] = await pg.evaluate("""[...document.querySelectorAll('.playerStatsTable__row')].map(x=>[
                            (x.querySelector('.flag')||{}).title||'', ((x.querySelector('.playerStatsTable__participantNameCell')||{}).textContent||'').trim()])""")
                    except Exception:
                        cache[url] = []
                hits = [r for r in cache[url] if r[0] and _surname_toks(r[1]) and _surname_toks(r[1]) <= ltoks]
                if len(hits) == 1:
                    out[pid] = hits[0][0]
                    break
        await b.close()
    return out


def lega_scheda_naz(pid):
    s = PR.BeautifulSoup(PR.U.get(f"{PR.LEGA}/giocatore/wp/{pid}").text, "lxml")
    for li in s.select(".player-mini-specs li"):
        lab, val = li.select_one(".spec-label"), li.select_one(".spec-value")
        if lab and val and lab.get_text(strip=True).rstrip(":") == "Nazionalità":
            return PR.norm_country(val.get_text(strip=True)) or None
    return None


def update(arch, cfg, anomalies, use_diretta=True, full=False):
    profiles = arch.setdefault("profiles", {})
    seen = {}
    for g in sorted(arch["games"].values(), key=lambda g: g["date"][6:] + g["date"][3:5] + g["date"][:2]):
        for t in g["teams"]:
            for p in t["players"]:
                if p.get("pid") and p["min"] > 0:
                    seen[p["pid"]] = (p["name"], t["name"])
    todo = [pid for pid in seen if full or profiles.get(pid, {}).get("naz_v") != VERSION]
    if not todo:
        return {"checked": 0}
    U.log(f"Nazionalità: controllo {len(todo)} giocatori")

    # 1) rosa Lega (Naz. Sport) per chi non l'ha ancora, 2) scheda Lega per tutti
    urls = PR.lega_team_urls(cfg["series"])
    rosters = {}
    for team in {seen[pid][1] for pid in todo if not profiles.get(pid, {}).get("naz_sport")}:
        path = urls.get(team) or next((v for k, v in urls.items() if U.norm(k) == U.norm(team)), None)
        try:
            rosters[team] = PR.lega_roster(path) if path else []
        except Exception:
            rosters[team] = []
    errors = 0
    for pid in todo:
        name, team = seen[pid]
        pr = profiles.setdefault(pid, {})
        if not pr.get("naz_sport"):
            r = PR.roster_lookup(rosters.get(team, []), name)
            if r and r["naz_sport"]:
                pr["naz_sport"] = r["naz_sport"]
        try:
            pr["naz_scheda"] = lega_scheda_naz(pid)
        except Exception:
            errors += 1
        time.sleep(0.12)

    # 3) diretta.it (solo dove c'è il campionato)
    if use_diretta:
        try:
            dr = asyncio.run(diretta_rosters(sorted({seen[pid][1] for pid in todo}), team_ids_from_games(arch)))
            # anche le partite: chi non è più in rosa si cerca nella rosa di tutte le squadre in cui ha giocato
            teams_of = {}
            for g in arch["games"].values():
                for t in g["teams"]:
                    for p in t["players"]:
                        if p.get("pid"):
                            teams_of.setdefault(p["pid"], set()).add(t["name"])
            for pid in todo:
                name = seen[pid][0]
                hit = None
                for team in teams_of.get(pid, {seen[pid][1]}):
                    hit = PR.roster_lookup(dr.get(team, []), name)
                    if hit:
                        break
                profiles[pid]["naz_diretta"] = PR.norm_country(hit["naz"]) if hit and hit["naz"] else None
            U.log(f"diretta.it: rose lette {len(dr)}")
            # chi non è più in rosa: bandiera nelle statistiche delle sue partite
            games_of = {}
            for g in sorted(arch["games"].values(), key=lambda g: g["date"][6:] + g["date"][3:5] + g["date"][:2], reverse=True):
                if not g.get("diretta_url"):
                    continue
                for t in g["teams"]:
                    for p in t["players"]:
                        if p.get("pid") and p["min"] > 0:
                            games_of.setdefault(p["pid"], []).append(g["diretta_url"])
            wanted = {pid: (seen[pid][0], games_of[pid]) for pid in todo
                      if not profiles[pid].get("naz_diretta") and games_of.get(pid)}
            if wanted:
                fl = asyncio.run(diretta_flags_from_games(wanted))
                for pid, f in fl.items():
                    profiles[pid]["naz_diretta"] = PR.norm_country(f)
                U.log(f"diretta.it: bandiere dalle partite {len(fl)}/{len(wanted)}")
        except Exception as e:
            anomalies.append(f"nazionalità: diretta.it non raggiungibile ({type(e).__name__})")

    for pid in todo:
        decide(profiles[pid])
        profiles[pid]["naz_v"] = VERSION
    if errors:
        anomalies.append(f"nazionalità: {errors} schede Lega non lette")
    return {"checked": len(todo), "verifica": sum(1 for pid in seen if profiles.get(pid, {}).get("naz_verifica"))}


# ----------------------------------------------------------------- formati in Italia
LIMITE_STRANIERI = 2      # regolamento LNP: al massimo 2 stranieri per squadra (A2 e B)
ETA_FORMATO = 19          # chi gioca nei campionati LNP già a 19 anni (o prima) è cresciuto nei settori giovanili italiani
ETA_FORMATO_SQUADRA = 21  # soglia usata solo quando la squadra risulterebbe sopra il limite


def lnp_first_season(pid):
    """Prima stagione del giocatore nei campionati LNP, dalla sua scheda sul sito della Lega (0 = nessuna)."""
    s = PR.BeautifulSoup(PR.U.get(f"{PR.LEGA}/giocatore/wp/{pid}").text, "lxml")
    years = set()
    for tb in s.select("table")[:1]:
        for tr in tb.select("tbody tr"):
            td = tr.find("td")
            m = td and re.search(r"(\d\d)/(\d\d)\s*:", td.get_text(" ", strip=True))
            if m:
                years.add(2000 + int(m.group(1)))
    return min(years) if years else 0


def _age_first(pr):
    y, b = pr.get("lnp_first"), (pr.get("nascita") or "")[:4]
    return y - int(b) if y and b.isdigit() else None


def formati(arch, anomalies):
    """Italiano ai fini del campionato anche per chi è formato in Italia.
    La Lega non pubblica chi è "formato": lo deduciamo dalla carriera (prima stagione nei campionati LNP
    da ragazzo) e controlliamo che ogni squadra non superi il limite di stranieri."""
    profiles = arch.setdefault("profiles", {})
    for pr in profiles.values():
        for k in ("ita_dedotto", "ita_note", "naz_squadra"):
            pr.pop(k, None)
        for k in ("naz_sport", "naz_scheda"):
            if pr.get(k):
                pr[k] = PR.norm_country(pr[k])
        if pr.get("naz_sport") or pr.get("naz_scheda"):
            decide(pr)
    games = sorted(arch["games"].values(), key=lambda g: g["date"][6:] + g["date"][3:5] + g["date"][:2])
    by_team, seen = {}, set()
    for g in games:
        for t in g["teams"]:
            by_team.setdefault(t["name"], []).append({p["pid"] for p in t["players"] if p.get("pid") and p["min"] > 0})
            seen |= by_team[t["name"]][-1]
    # 1) carriera: solo per chi risulta straniero e non è ancora stato controllato
    errors = 0
    for pid in seen:
        pr = profiles.get(pid)
        if pr and pr.get("ita_camp") == 0 and "lnp_first" not in pr:
            try:
                pr["lnp_first"] = lnp_first_season(pid)
            except Exception:
                errors += 1
            time.sleep(0.12)
    for pid in seen:
        pr = profiles.get(pid)
        if not pr or pr.get("ita_camp") != 0:
            continue
        a = _age_first(pr)
        if a is not None and a <= ETA_FORMATO:
            y = pr["lnp_first"]
            pr["ita_camp"], pr["ita_dedotto"] = 1, True
            pr["ita_note"] = (f"formato in Italia (dedotto): gioca nei campionati LNP dalla stagione "
                              f"{y}/{str(y + 1)[2:]}, a {a} anni")
    # 2) limite di stranieri per squadra (giocatori scesi in campo nelle ultime 3 partite)
    report = []
    for team, lst in sorted(by_team.items()):
        # conta partita per partita: tra una partita e l'altra uno straniero può essere sostituito
        per_game = [[pid for pid in g if profiles.get(pid, {}).get("ita_camp") == 0] for g in lst[-3:]]
        worst = max(per_game, key=len)
        if len(worst) <= LIMITE_STRANIERI:
            continue
        stran = worst
        cand = [pid for pid in stran if (_age_first(profiles[pid]) or 99) <= ETA_FORMATO_SQUADRA]
        if cand and len(stran) - len(cand) <= LIMITE_STRANIERI:
            for pid in cand:
                pr = profiles[pid]
                pr["ita_camp"], pr["ita_dedotto"], pr["naz_verifica"] = 1, True, True
                pr["ita_note"] = (f"probabile formato in Italia: nei campionati LNP dalla stagione {pr['lnp_first']}/"
                                  f"{str(pr['lnp_first'] + 1)[2:]}, a {_age_first(pr)} anni, e altrimenti la squadra "
                                  f"avrebbe {len(stran)} stranieri (limite {LIMITE_STRANIERI})")
            report.append((team, len(stran), "sistemata", cand))
            continue
        for pid in stran:
            pr = profiles[pid]
            pr["naz_verifica"] = True
            pr["naz_squadra"] = (f"la squadra risulta con {len(stran)} stranieri (limite {LIMITE_STRANIERI}): "
                                 "uno di loro potrebbe essere formato in Italia o avere il passaporto italiano")
        anomalies.append(f"stranieri: {team} risulta con {len(stran)} stranieri in campo nelle ultime partite "
                         f"(limite {LIMITE_STRANIERI}); nessuna fonte dice chi conta come italiano")
        report.append((team, len(stran), "da verificare", stran))
    if errors:
        anomalies.append(f"stranieri: {errors} schede Lega non lette per la carriera")
    return report
