#!/usr/bin/env python3
"""Controlla gli archivi, genera il sito (docs/) e le classifiche CSV.

Uso: python scraper/build.py [--league a2 b]
Ogni campionato e' indipendente: se l'archivio di uno manca o ha un errore,
gli altri vengono generati lo stesso (il codice di uscita segnala il problema).
"""
import argparse
import csv
import datetime as dt
import json
import shutil
import sys
import traceback
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE_SRC = ROOT / "site"
OUT = ROOT / "docs"
MIN_MINUTES = 5

LEAGUES = {
    "a2": {"name": "Serie A2", "per_round": 10, "csv": "classifica_a2.csv"},
    "b": {"name": "Serie B Nazionale", "per_round": 9, "csv": "classifica_b.csv"},
}

SHORT = {
    # Serie A2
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
SHORT_FILE = ROOT / "scraper" / "short_names.json"   # nomi brevi aggiuntivi (es. Serie B)
if SHORT_FILE.exists():
    SHORT.update(json.loads(SHORT_FILE.read_text(encoding="utf-8")))

# pesi di partenza (uguali a quelli della pagina)
W = {"pts": 1, "ast": 1.5, "reb": 1, "pm": 0.5, "stl": 1, "blk": 1, "tov": 1.5, "fgx": 0.75, "ftx": 0.5}
ROLE_ORDER = ["PM", "G", "AP", "AG", "C"]
U21_FROM = "2006-01-01"


def short(n):
    return SHORT.get(n, n)


def name_fix(n):
    """'Alleia ivan Mobio' -> 'Alleia Ivan Mobio'"""
    def cap(w):
        if w.upper() in ("II", "III", "IV", "V"):
            return w.upper()
        return "-".join("'".join(x[:1].upper() + x[1:] for x in part.split("'")) for part in w.split("-"))
    return " ".join(cap(w) for w in n.split())


def gdate(g):
    return g["date"][6:] + g["date"][3:5] + g["date"][:2]


def is_italian(prof):
    """Italiano ai fini del campionato se una fonte lo dice (scraper/nationality.py);
    altrimenti decide la nazionalità. None = non si può dire (giocatore "da verificare")."""
    if "ita_camp" in prof:
        if prof["ita_camp"] is not None:
            return prof["ita_camp"]
        n = prof.get("nazionalita")
        if not n or "/" in n:
            return None
        return 1 if n == "ITA" else 0
    n = prof.get("naz_sport") or prof.get("naz")
    if not n or "/" in n:
        return None
    return 1 if n == "ITA" else 0


def naz_full_note(pr):
    return " · ".join(x for x in (pr.get("naz_note"), pr.get("ita_note"), pr.get("naz_squadra")) if x)


def naz_sources(pr):
    src = []
    if pr.get("naz_sport"): src.append(f"rosa Lega {pr['naz_sport']}")
    if pr.get("naz_scheda"): src.append(f"scheda Lega {pr['naz_scheda']}")
    if pr.get("naz_diretta"): src.append(f"diretta.it {pr['naz_diretta']}")
    return ", ".join(src) or None


def da_verificare(arch, name):
    prof = arch.get("profiles", {})
    seen = {}
    for g in arch["games"].values():
        for t in g["teams"]:
            for p in t["players"]:
                if p["min"] >= MIN_MINUTES and p.get("pid"):
                    seen[p["pid"]] = (name_fix(p["name"]), short(t["name"]))
    out = []
    for pid, (n, t) in sorted(seen.items(), key=lambda x: x[1]):
        pr = prof.get(pid, {})
        if pr.get("naz_verifica"):
            cls = {1: "italiano", 0: "straniero"}.get(is_italian(pr), "escluso dal filtro Italiani/Stranieri")
            out.append(f"- {n} ({t}, {pid}) – nel sito: {cls}\n    {naz_full_note(pr)}")
    ded = []
    for pid, (n, t) in sorted(seen.items(), key=lambda x: x[1]):
        pr = prof.get(pid, {})
        if pr.get("ita_dedotto") and not pr.get("naz_verifica"):
            ded.append(f"- {n} ({t}, {pid}), {naz_shown(pr) or '–'}: {pr.get('ita_note')}")
    # Serie B: possono giocare solo italiani e formati in Italia, quindi uno "straniero" è da verificare
    strb = []
    if name != "Serie A2":
        for pid, (n, t) in sorted(seen.items(), key=lambda x: x[1]):
            pr = prof.get(pid, {})
            if is_italian(pr) == 0 and not pr.get("naz_verifica"):
                strb.append(f"- {n} ({t}, {pid}), {naz_shown(pr) or '–'}: {naz_full_note(pr)}")
    now = dt.datetime.now().strftime("%d/%m/%Y %H:%M")
    return (f"{name} – nazionalità da verificare ({len(out)} giocatori con almeno 5'), {now}\n"
            "Fonti: rosa della squadra e scheda giocatore sul sito della Lega"
            + (", rosa e statistiche partita su diretta.it" if name == "Serie A2" else " (diretta.it non copre la Serie B)")
            + ".\nSe una fonte dice che è italiano/straniero per il campionato si usa quella; altrimenti la nazionalità;"
            "\nse nemmeno la nazionalità è certa il giocatore non compare né tra gli italiani né tra gli stranieri.\n\n"
            + ("\n".join(out) or "- nessuno") + "\n"
            + f"\nContano come italiani perché formati in Italia (dedotto dalla carriera, {len(ded)} giocatori):\n"
            + ("\n".join(ded) or "- nessuno") + "\n"
            + (f"\nStranieri non formati in Italia ({len(strb)} giocatori): in Serie B dovrebbero giocare solo italiani e formati,\n"
               "quindi va verificato se sono formati in Italia, hanno il passaporto italiano o contano come comunitari.\n"
               "Nel sito restano stranieri e non sono proposti in «Costruisci squadra» per una squadra di Serie B.\n"
               + ("\n".join(strb) or "- nessuno") + "\n" if name != "Serie A2" else ""))


def naz_shown(prof):
    return prof.get("nazionalita") or prof.get("naz_sport") or prof.get("naz_scheda") or prof.get("naz")


# ----------------------------------------------------------------- controlli
def check(arch, per_round):
    an = []
    games = arch["games"]
    for g in games.values():
        tag = f"G{g['round']}{' gir. ' + g['group'] if g.get('group') else ''} {short(g['home'])}-{short(g['away'])} ({g['id']})"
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
                    an.append(f"{tag}: {p['name']} senza +/- (vale 0)")
        if not g.get("pm_source") and arch.get("pm_available", True):
            an.append(f"{tag}: +/- non disponibile (solo dati Lega, +/- = 0)")
    # partite per giornata (per girone)
    per = Counter((g.get("group"), g["round"]) for g in games.values())
    sched = defaultdict(list)
    for s in arch.get("schedule", []):
        sched[(s.get("group"), s["round"])].append(s)
    for (grp, r) in sorted(per, key=lambda x: (x[0] or "", x[1])):
        if per[(grp, r)] != per_round:
            missing = [f"{short(s['home'])}-{short(s['away'])} ({s['date']}, {s['status']})"
                       for s in sched[(grp, r)] if s["id"] not in games]
            an.append(f"Giornata {r}{' girone ' + grp if grp else ''}: {per[(grp, r)]} partite invece di "
                      f"{per_round}" + (f" — mancano: {'; '.join(missing)}" if missing else ""))
    # classifica ufficiale contro i risultati in archivio
    rec = defaultdict(lambda: [0, 0, 0, 0])
    for g in games.values():
        h, a = g["home"], g["away"]
        hw = g["score_home"] > g["score_away"]
        rec[h][0 if hw else 1] += 1; rec[a][1 if hw else 0] += 1
        rec[h][2] += g["score_home"]; rec[h][3] += g["score_away"]
        rec[a][2] += g["score_away"]; rec[a][3] += g["score_home"]
    for grp, rows_ in arch.get("standings", {}).items():
        for r in rows_:
            mine = rec.get(r["team"])
            if not mine:
                an.append(f"Classifica: {short(r['team'])} non trovata nei risultati")
            elif (r["w"], r["l"], r["pf"], r["pa"]) != tuple(mine):
                an.append(f"Classifica ufficiale{' girone ' + grp if grp != '_' else ''}: {short(r['team'])} "
                          f"{r['w']}V {r['l']}P {r['pf']}-{r['pa']}, dai risultati {mine[0]}V {mine[1]}P {mine[2]}-{mine[3]}")
    # doppioni
    pairs = Counter((g["home"], g["away"]) for g in games.values())
    for (h, a), n in pairs.items():
        if n > 1:
            an.append(f"Partita doppia: {short(h)}-{short(a)} compare {n} volte")
    team_round = Counter((g.get("group"), g["round"], t) for g in games.values() for t in (g["home"], g["away"]))
    for (grp, r, t), n in team_round.items():
        if n > 1:
            an.append(f"Giornata {r}: {short(t)} gioca {n} partite")
    sig = Counter((g["date"], g["score_home"], g["score_away"], g["home"]) for g in games.values())
    for k, n in sig.items():
        if n > 1:
            an.append(f"Possibile duplicato con id diversi: {k}")
    return an


def check_profiles(arch):
    """Elenco dei giocatori (con almeno 5') a cui manca ruolo, nazionalita' o data di nascita."""
    prof = arch.get("profiles", {})
    seen = {}
    for g in arch["games"].values():
        for t in g["teams"]:
            for p in t["players"]:
                if p["min"] >= MIN_MINUTES and p.get("pid"):
                    seen[p["pid"]] = (name_fix(p["name"]), short(t["name"]))
    out = []
    for pid, (n, t) in sorted(seen.items(), key=lambda x: x[1]):
        pr = prof.get(pid, {})
        miss = []
        if not pr.get("ruolo"):
            miss.append("ruolo" + (f" (Lega: '{pr['ruolo_lega']}')" if pr.get("ruolo_lega") else ""))
        if not naz_shown(pr):
            miss.append("nazionalità")
        if not pr.get("nascita"):
            miss.append("data di nascita")
        if miss:
            out.append(f"{n} ({t}, {pid}): manca {', '.join(miss)}")
    return out, len(seen)


# ----------------------------------------------------------------- dati per il sito
def site_data(arch, key):
    games = sorted(arch["games"].values(), key=lambda g: (g["round"], gdate(g)))
    teams = sorted({g["home"] for g in games} | {g["away"] for g in games})
    tgroup = {}
    for g in games:
        tgroup[g["home"]] = g.get("group")
        tgroup[g["away"]] = g.get("group")
    tix = {t: i for i, t in enumerate(teams)}
    profs = arch.get("profiles", {})
    players, pix, rows, G, low = [], {}, [], [], []
    for gi, g in enumerate(games):
        G.append([g["round"], g["date"], tix[g["home"]], tix[g["away"]], g["score_home"], g["score_away"],
                  1 if g.get("pm_source") else 0, g.get("group"), g.get("periods"), g.get("time"), g["id"]])
        for k, t in enumerate(g["teams"]):
            team = tix[g["home"] if k == 0 else g["away"]]
            for p in t["players"]:
                if p["min"] < MIN_MINUTES:
                    # sotto i 5': solo per i tabellini delle partite
                    low.append([name_fix(p["name"]), p["pid"], gi, team, p["min"], p["pts"], p["t2m"], p["t2a"],
                                p["t3m"], p["t3a"], p["ftm"], p["fta"], p["oreb"], p["dreb"], p["ast"], p["stl"],
                                p["tov"], p["blk"], p["pm"] if p["pm"] is not None else 0, p.get("val", 0), p.get("pf", 0)])
                    continue
                pkey = p["pid"] or f"{p['name']}|{team}"
                if pkey not in pix:
                    pr = profs.get(p["pid"], {}) if p["pid"] else {}
                    pix[pkey] = len(players)
                    players.append([name_fix(p["name"]), team, pr.get("ruolo"), pr.get("nascita"),
                                    naz_shown(pr), is_italian(pr),
                                    pr.get("ruolo_lega") or pr.get("ruolo_fonte"), p["pid"],
                                    pr.get("alt"), 1 if pr.get("naz_verifica") else 0,
                                    naz_full_note(pr) if pr.get("naz_verifica") else
                                    " · ".join(x for x in (naz_sources(pr), pr.get("ita_note")) if x)])
                players[pix[pkey]][1] = team  # squadra piu' recente
                rows.append([pix[pkey], gi, team, p["min"], p["pts"], p["t2m"], p["t2a"], p["t3m"], p["t3a"],
                             p["ftm"], p["fta"], p["oreb"], p["dreb"], p["ast"], p["stl"], p["tov"], p["blk"],
                             p["pm"] if p["pm"] is not None else 0, p.get("val", 0), p.get("pf", 0),
                             p.get("fd", 0), p.get("blka", 0), 1 if p["pm"] is not None else 0])
    return {
        "league": key, "name": LEAGUES[key]["name"],
        "updated": arch.get("updated"),
        "pm_available": arch.get("pm_available", True),
        "groups": sorted({g.get("group") for g in games if g.get("group")}),
        "u21_from": U21_FROM,
        "teams": [[t, short(t), tgroup.get(t)] for t in teams],
        "players": players,
        "pcols": ["name", "team", "role", "birth", "naz", "ita", "role_src", "pid", "alt", "nv", "nsrc"],
        "games": G,
        "cols": ["p", "g", "t", "min", "pts", "t2m", "t2a", "t3m", "t3a", "ftm", "fta",
                 "oreb", "dreb", "ast", "stl", "tov", "blk", "pm", "val", "pf", "fd", "blka", "pmok"],
        "rows": rows,
        "low": low,
        "lowcols": ["name", "pid", "g", "t", "min", "pts", "t2m", "t2a", "t3m", "t3a", "ftm", "fta",
                    "oreb", "dreb", "ast", "stl", "tov", "blk", "pm", "val", "pf"],
        # partite non ancora giocate (calendario): [giornata, data, ora, casa, ospite, stato, girone, palazzetto]
        "upcoming": [[x["round"], x["date"], x.get("time"), tix.get(x["home"], x["home"]), tix.get(x["away"], x["away"]),
                      x["status"], x.get("group"), x.get("arena"), x.get("score_home"), x.get("score_away"), x["id"]]
                     for x in arch.get("schedule", []) if x["id"] not in arch["games"]],
        "standings": {grp: [dict(r, t=tix.get(r["team"])) for r in rows_]
                      for grp, rows_ in arch.get("standings", {}).items()},
        "standings_round": arch.get("standings_round", {}),
        "codes": {(g.get("group") or "_"): g["code"] for g in arch["games"].values() if g.get("code")},
    }


# ----------------------------------------------------------------- classifica stagione
def voto(r):
    return (r["pts"] + W["ast"] * r["ast"] + W["reb"] * (r["oreb"] + r["dreb"]) + W["pm"] * r["pm"]
            + W["stl"] * r["stl"] + W["blk"] * r["blk"] - W["tov"] * r["tov"]
            - W["fgx"] * ((r["t2a"] - r["t2m"]) + (r["t3a"] - r["t3m"])) - W["ftx"] * (r["fta"] - r["ftm"]))


def sporco(r):
    return 1.5 * r["oreb"] + r["dreb"] + 1.5 * r["stl"] + 1.5 * r["blk"] + 0.5 * r["pm"] - r["tov"]


def season_table(d):
    cols = d["cols"]
    acc = defaultdict(lambda: defaultdict(float))
    for row in sorted(d["rows"], key=lambda r: r[1]):
        r = dict(zip(cols, row))
        a = acc[r["p"]]
        a["gp"] += 1
        a["voto"] += voto(r)
        a["sporco"] += sporco(r)
        a.setdefault("seq", []).append(voto(r))
        for c in cols[3:]:
            a[c] += r[c]
    out = []
    for p, a in acc.items():
        n = a["gp"]
        fga = a["t2a"] + a["t3a"]
        den = 2 * (fga + 0.44 * a["fta"])
        pl = dict(zip(d["pcols"], d["players"][p]))
        last5 = a["seq"][-5:]
        out.append({
            "giocatore": pl["name"], "squadra": d["teams"][pl["team"]][1],
            "girone": d["teams"][pl["team"]][2] or "",
            "ruolo": pl["role"] or "–", "naz": pl["naz"] or "–",
            "ita": {1: "Italiano", 0: "Straniero"}.get(pl["ita"], "Da verificare" if pl.get("nv") else "–"),
            "nascita": pl["birth"] or "–",
            "u21": ("sì" if pl["birth"] >= U21_FROM else "no") if pl["birth"] else "–",
            "partite": int(n), "voto": a["voto"] / n, "forma": sum(last5) / len(last5),
            "sporco": a["sporco"] / n, "val": a["val"] / n,
            "ts": (a["pts"] / den * 100) if den else None,
            "min": a["min"] / n, "pts": a["pts"] / n, "reb": (a["oreb"] + a["dreb"]) / n,
            "oreb": a["oreb"] / n, "dreb": a["dreb"] / n, "ast": a["ast"] / n, "stl": a["stl"] / n,
            "blk": a["blk"] / n, "tov": a["tov"] / n, "pm": a["pm"] / n,
            "t2": f"{int(a['t2m'])}/{int(a['t2a'])}", "t3": f"{int(a['t3m'])}/{int(a['t3a'])}",
            "tl": f"{int(a['ftm'])}/{int(a['fta'])}",
        })
    out.sort(key=lambda x: -x["voto"])
    return out


def write_csv(table, path, groups):
    def f(x, nd=1):
        return "" if x is None else f"{x:.{nd}f}".replace(".", ",")
    with open(path, "w", newline="", encoding="utf-8-sig") as fh:
        w = csv.writer(fh, delimiter=";")
        w.writerow(["Pos", "Giocatore", "Squadra"] + (["Girone"] if groups else []) +
                   ["Ruolo", "Nazionalità", "Italiano/Straniero", "Nascita", "Under 21", "Partite",
                    "Voto medio", "Forma (ult. 5)", "Voto - Val", "Val (Lega)", "Lavoro sporco", "TS%",
                    "Minuti", "Punti", "Rimbalzi", "Rimb. off.", "Rimb. dif.", "Assist", "Recuperi",
                    "Stoppate", "Palle perse", "+/-", "Tiri da 2 (tot.)", "Tiri da 3 (tot.)", "Liberi (tot.)"])
        for i, r in enumerate(table, 1):
            w.writerow([i, r["giocatore"], r["squadra"]] + ([r["girone"]] if groups else []) +
                       [r["ruolo"], r["naz"], r["ita"], r["nascita"], r["u21"], r["partite"],
                        f(r["voto"], 2), f(r["forma"], 2), f(r["voto"] - r["val"], 2), f(r["val"], 2),
                        f(r["sporco"], 2), f(r["ts"]), f(r["min"]), f(r["pts"]), f(r["reb"]), f(r["oreb"]),
                        f(r["dreb"]), f(r["ast"]), f(r["stl"]), f(r["blk"]), f(r["tov"]), f(r["pm"]),
                        r["t2"], r["t3"], r["tl"]])


def build_league(key):
    cfg = LEAGUES[key]
    arch_path = ROOT / "data" / key / "archive.json"
    arch = json.loads(arch_path.read_text())
    an = check(arch, cfg["per_round"])
    pan, nplayers = check_profiles(arch)
    fetch_an = arch.get("last_run", {}).get("anomalies", [])
    now = dt.datetime.now().strftime("%d/%m/%Y %H:%M")
    (ROOT / "data" / key / "anomalie.txt").write_text(
        f"{cfg['name']} – controllo dati del {now}\n\n"
        + "Controlli sull'archivio:\n" + ("\n".join("- " + a for a in an) or "- nessuna anomalia")
        + f"\n\nProfili giocatori incompleti ({len(pan)} su {nplayers} con almeno 5'; nel sito: \"–\"):\n"
        + ("\n".join("- " + a for a in pan) or "- nessuno")
        + "\n\nUltimo scaricamento:\n" + ("\n".join("- " + a for a in fetch_an) or "- nessuna anomalia")
        + "\n", encoding="utf-8")

    (ROOT / "data" / key / "nazionalita_da_verificare.txt").write_text(da_verificare(arch, cfg["name"]), encoding="utf-8")
    d = site_data(arch, key)
    (OUT / "data").mkdir(parents=True, exist_ok=True)
    (OUT / "data" / f"{key}.json").write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")),
                                              encoding="utf-8")
    table = season_table(d)
    write_csv(table, ROOT / cfg["csv"], d["groups"])
    rounds = sorted({g["round"] for g in arch["games"].values()})
    print(f"[{cfg['name']}] giornate: {len(rounds)} (ultima {max(rounds) if rounds else '-'}), "
          f"partite: {len(arch['games'])}, giocatori: {len(d['players'])}, "
          f"profili completi: {nplayers - len(pan)}/{nplayers}, anomalie: {len(an)}")
    return d


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--league", nargs="*", default=list(LEAGUES))
    args = ap.parse_args()
    OUT.mkdir(exist_ok=True)
    built, failed = {}, []
    for key in args.league:
        if not (ROOT / "data" / key / "archive.json").exists():
            print(f"[{key}] archivio assente: salto")
            continue
        try:
            d = build_league(key)
            built[key] = {"name": d["name"], "updated": d["updated"], "games": len(d["games"])}
        except Exception:
            failed.append(key)
            print(f"[{key}] ERRORE nella generazione:")
            traceback.print_exc()
    # elenco campionati disponibili (anche quelli non rigenerati ora, se il file c'e')
    index = {}
    for key in LEAGUES:
        f = OUT / "data" / f"{key}.json"
        if f.exists():
            dd = json.loads(f.read_text(encoding="utf-8"))
            index[key] = {"name": dd["name"], "short": {"a2": "Serie A2", "b": "Serie B"}.get(key, dd["name"]),
                          "updated": dd["updated"], "v": (dd["updated"] or "")[:19]}
    (OUT / "data" / "leagues.json").write_text(json.dumps(index, ensure_ascii=False), encoding="utf-8")
    for f in SITE_SRC.iterdir():
        if f.is_file():
            shutil.copy(f, OUT / f.name)
    sw = OUT / "sw.js"
    stamp = "-".join(v["v"] for v in index.values()).replace(":", "")
    sw.write_text(sw.read_text().replace("__VERSION__", stamp or "0"))
    (OUT / ".nojekyll").write_text("")
    if failed:
        print(f"Campionati con errori: {', '.join(failed)}")
        sys.exit(1)


if __name__ == "__main__":
    main()
