#!/usr/bin/env python3
"""Controlla l'archivio, genera il sito (docs/) e la classifica CSV.

Uso: python scraper/build.py
"""
import csv
import datetime as dt
import json
import shutil
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ARCHIVE = ROOT / "data" / "archive.json"
SITE_SRC = ROOT / "site"
OUT = ROOT / "docs"
MIN_MINUTES = 5
GAMES_PER_ROUND = 10

SHORT = {
    "Banco di Sardegna Sassari": "Sassari", "CMT Orange Tools Pesaro": "Pesaro",
    "Crifo Wines Ruvo di Puglia": "Ruvo di Puglia", "Dole Basket Rimini": "Rimini",
    "Elachem Vigevano 1955": "Vigevano", "Ferraroni Juvi Cremona 1952": "Juvi Cremona",
    "Flats Service Fortitudo Bologna": "Fortitudo Bologna", "Gemini Mestre": "Mestre",
    "Halley Campania Avellino Basket": "Avellino", "La T Tecnica Gema Montecatini": "Montecatini",
    "Libertas Livorno 1947": "Livorno", "Lumos Pistoia Basket": "Pistoia",
    "ProValue Juvecaserta 2021": "Caserta", "RSR Sebastiani Rieti": "Rieti",
    "Reale Mutua Torino": "Torino", "Sella Cento": "Cento", "UEB Gesteco Cividale": "Cividale",
    "Unieuro Forlì": "Forlì", "Valtur Brindisi": "Brindisi", "Wegreenit Urania Milano": "Urania Milano",
}

# pesi di partenza (uguali a quelli della pagina)
W = {"pts": 1, "ast": 1.5, "reb": 1, "pm": 0.5, "stl": 1, "blk": 1, "tov": 1.5}


def short(n):
    return SHORT.get(n, n)


def name_fix(n):
    """'Alleia ivan Mobio' -> 'Alleia Ivan Mobio'"""
    def cap(w):
        if w.upper() in ("II", "III", "IV", "V"):
            return w.upper()
        return "-".join("'".join(x[:1].upper() + x[1:] for x in part.split("'")) for part in w.split("-"))
    return " ".join(cap(w) for w in n.split())


# ----------------------------------------------------------------- controlli
def check(arch):
    an = []
    games = arch["games"]
    for g in games.values():
        tag = f"G{g['round']} {short(g['home'])}-{short(g['away'])} ({g['id']})"
        for k, t in enumerate(g["teams"]):
            score = g["score_home"] if k == 0 else g["score_away"]
            tot = sum(p["pts"] for p in t["players"])
            if tot != score:
                an.append(f"{tag}: somma punti giocatori {short(t['name'])} = {tot}, risultato = {score}")
            for p in t["players"]:
                calc = 2 * p["t2m"] + 3 * p["t3m"] + p["ftm"]
                if calc != p["pts"]:
                    an.append(f"{tag}: {p['name']} 2×T2+3×T3+TL = {calc} ma punti = {p['pts']}")
                if p["oreb"] + p["dreb"] != p["reb"]:
                    an.append(f"{tag}: {p['name']} rimb. off {p['oreb']} + dif {p['dreb']} ≠ totali {p['reb']}")
                for m, a in (("t2m", "t2a"), ("t3m", "t3a"), ("ftm", "fta")):
                    if p[m] > p[a]:
                        an.append(f"{tag}: {p['name']} {m} > {a}")
                if p["min"] >= MIN_MINUTES and p["pm"] is None and g.get("pm_source"):
                    an.append(f"{tag}: {p['name']} senza +/-")
        if not g.get("pm_source"):
            an.append(f"{tag}: +/- non disponibile (solo dati Lega, +/- = 0)")
    # partite per giornata
    per_round = Counter(g["round"] for g in games.values())
    sched = arch.get("schedule", [])
    sched_round = defaultdict(list)
    for s in sched:
        sched_round[s["round"]].append(s)
    for r in sorted(per_round):
        if per_round[r] != GAMES_PER_ROUND:
            missing = [f"{short(s['home'])}-{short(s['away'])} ({s['date']}, {s['status']})"
                       for s in sched_round[r] if s["id"] not in games]
            an.append(f"Giornata {r}: {per_round[r]} partite invece di {GAMES_PER_ROUND}"
                      + (f" — mancano: {'; '.join(missing)}" if missing else ""))
    # doppioni
    pairs = Counter((g["home"], g["away"]) for g in games.values())
    for (h, a), n in pairs.items():
        if n > 1:
            an.append(f"Partita doppia: {short(h)}-{short(a)} compare {n} volte")
    team_round = Counter((g["round"], t) for g in games.values() for t in (g["home"], g["away"]))
    for (r, t), n in team_round.items():
        if n > 1:
            an.append(f"Giornata {r}: {short(t)} gioca {n} partite")
    sig = Counter((g["date"], g["score_home"], g["score_away"], g["home"]) for g in games.values())
    for k, n in sig.items():
        if n > 1:
            an.append(f"Possibile duplicato con id diversi: {k}")
    return an


# ----------------------------------------------------------------- dati per il sito
def site_data(arch):
    games = sorted(arch["games"].values(), key=lambda g: (g["round"], g["date"][6:] + g["date"][3:5] + g["date"][:2]))
    teams = sorted({g["home"] for g in games} | {g["away"] for g in games})
    tix = {t: i for i, t in enumerate(teams)}
    players, pix = [], {}
    rows = []
    G = []
    for gi, g in enumerate(games):
        G.append([g["round"], g["date"], tix[g["home"]], tix[g["away"]], g["score_home"], g["score_away"],
                  1 if g.get("pm_source") else 0])
        for k, t in enumerate(g["teams"]):
            team = tix[g["home"] if k == 0 else g["away"]]
            for p in t["players"]:
                if p["min"] < MIN_MINUTES:
                    continue
                key = p["pid"] or f"{p['name']}|{team}"
                if key not in pix:
                    pix[key] = len(players)
                    players.append([name_fix(p["name"]), team])
                players[pix[key]][1] = team  # squadra piu' recente
                rows.append([pix[key], gi, team, p["min"], p["pts"], p["t2m"], p["t2a"], p["t3m"], p["t3a"],
                             p["ftm"], p["fta"], p["oreb"], p["dreb"], p["ast"], p["stl"], p["tov"], p["blk"],
                             p["pm"] if p["pm"] is not None else 0])
    return {
        "updated": arch.get("updated"),
        "teams": [[t, short(t)] for t in teams],
        "players": players,
        "games": G,
        "cols": ["p", "g", "t", "min", "pts", "t2m", "t2a", "t3m", "t3a", "ftm", "fta",
                 "oreb", "dreb", "ast", "stl", "tov", "blk", "pm"],
        "rows": rows,
    }


# ----------------------------------------------------------------- classifica stagione
def voto(r):
    return (r["pts"] + W["ast"] * r["ast"] + W["reb"] * (r["oreb"] + r["dreb"]) + W["pm"] * r["pm"]
            + W["stl"] * r["stl"] + W["blk"] * r["blk"] - W["tov"] * r["tov"])


def sporco(r):
    return 1.5 * r["oreb"] + r["dreb"] + 1.5 * r["stl"] + 1.5 * r["blk"] + 0.5 * r["pm"] - r["tov"]


def season_table(d):
    cols = d["cols"]
    acc = defaultdict(lambda: defaultdict(float))
    for row in d["rows"]:
        r = dict(zip(cols, row))
        a = acc[r["p"]]
        a["gp"] += 1
        a["voto"] += voto(r)
        a["sporco"] += sporco(r)
        for c in cols[3:]:
            a[c] += r[c]
    out = []
    for p, a in acc.items():
        n = a["gp"]
        fga = a["t2a"] + a["t3a"]
        den = 2 * (fga + 0.44 * a["fta"])
        out.append({
            "giocatore": d["players"][p][0], "squadra": d["teams"][d["players"][p][1]][1],
            "partite": int(n), "voto": a["voto"] / n, "sporco": a["sporco"] / n,
            "ts": (a["pts"] / den * 100) if den else None,
            "min": a["min"] / n, "pts": a["pts"] / n, "reb": (a["oreb"] + a["dreb"]) / n,
            "oreb": a["oreb"] / n, "dreb": a["dreb"] / n, "ast": a["ast"] / n, "stl": a["stl"] / n,
            "blk": a["blk"] / n, "tov": a["tov"] / n, "pm": a["pm"] / n,
            "t2": f"{int(a['t2m'])}/{int(a['t2a'])}", "t3": f"{int(a['t3m'])}/{int(a['t3a'])}",
            "tl": f"{int(a['ftm'])}/{int(a['fta'])}",
        })
    out.sort(key=lambda x: -x["voto"])
    return out


def write_csv(table, path):
    def f(x, nd=1):
        return "" if x is None else f"{x:.{nd}f}".replace(".", ",")
    with open(path, "w", newline="", encoding="utf-8-sig") as fh:
        w = csv.writer(fh, delimiter=";")
        w.writerow(["Pos", "Giocatore", "Squadra", "Partite", "Voto medio", "Lavoro sporco", "TS%",
                    "Minuti", "Punti", "Rimbalzi", "Rimb. off.", "Rimb. dif.", "Assist", "Recuperi",
                    "Stoppate", "Palle perse", "+/-", "Tiri da 2 (tot.)", "Tiri da 3 (tot.)", "Liberi (tot.)"])
        for i, r in enumerate(table, 1):
            w.writerow([i, r["giocatore"], r["squadra"], r["partite"], f(r["voto"], 2), f(r["sporco"], 2),
                        f(r["ts"]), f(r["min"]), f(r["pts"]), f(r["reb"]), f(r["oreb"]), f(r["dreb"]),
                        f(r["ast"]), f(r["stl"]), f(r["blk"]), f(r["tov"]), f(r["pm"]),
                        r["t2"], r["t3"], r["tl"]])


def main():
    arch = json.loads(ARCHIVE.read_text())
    an = check(arch)
    fetch_an = arch.get("last_run", {}).get("anomalies", [])
    report = ROOT / "data" / "anomalie.txt"
    now = dt.datetime.now().strftime("%d/%m/%Y %H:%M")
    report.write_text(f"Controllo dati del {now}\n\n"
                      + "Controlli sull'archivio:\n" + ("\n".join("- " + a for a in an) or "- nessuna anomalia")
                      + "\n\nUltimo scaricamento:\n" + ("\n".join("- " + a for a in fetch_an) or "- nessuna anomalia")
                      + "\n", encoding="utf-8")

    d = site_data(arch)
    OUT.mkdir(exist_ok=True)
    html = (SITE_SRC / "index.html").read_text(encoding="utf-8")
    blob = json.dumps(d, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    html = html.replace("/*__DATA__*/null", blob)
    (OUT / "index.html").write_text(html, encoding="utf-8")
    for f in SITE_SRC.iterdir():
        if f.name != "index.html" and f.is_file():
            shutil.copy(f, OUT / f.name)
    # versione della cache del service worker = data aggiornamento
    sw = OUT / "sw.js"
    if sw.exists():
        sw.write_text(sw.read_text().replace("__VERSION__", (arch.get("updated") or now).replace(":", "")))
    (OUT / ".nojekyll").write_text("")

    table = season_table(d)
    write_csv(table, ROOT / "classifica_stagione.csv")

    rounds = sorted({g["round"] for g in arch["games"].values()})
    print(f"Giornate: {len(rounds)} (ultima {max(rounds) if rounds else '-'}), partite: {len(arch['games'])}, "
          f"giocatori: {len(d['players'])}, prestazioni ≥{MIN_MINUTES}': {len(d['rows'])}")
    print(f"Anomalie: {len(an)} (dettaglio in data/anomalie.txt)")
    for a in an:
        print("  - " + a)


if __name__ == "__main__":
    main()
