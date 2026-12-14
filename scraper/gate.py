#!/usr/bin/env python3
"""Decide se l'esecuzione del workflow deve aggiornare i dati.

Gli aggiornamenti automatici possono partire da due fonti: il cron di GitHub
(che usa l'ora UTC, quindi ha due orari per l'ora solare e legale e a volte
parte in ritardo) e l'avviatore esterno (workflow_dispatch con origine=esterno).
Ogni esecuzione viene ricondotta a uno "slot" in ora italiana; se lo slot è già
stato fatto (data/last_run.json) l'esecuzione termina senza fare nulla.

Uso:  python scraper/gate.py check   -> scrive run/mode/slot in $GITHUB_OUTPUT
      python scraper/gate.py done SLOT -> registra lo slot come fatto
"""
import datetime as dt
import json
import os
import sys
from pathlib import Path
from zoneinfo import ZoneInfo

ROME = ZoneInfo("Europe/Rome")
LAST = Path(__file__).resolve().parent.parent / "data" / "last_run.json"
# giorno della settimana (0 = lunedì) -> orari italiani
SLOTS = {0: ["09:30"], 2: ["21:15", "23:45"], 5: ["21:15", "23:45"], 6: ["21:15", "23:45"]}
EARLY, LATE = 10, 50   # minuti di tolleranza prima e dopo lo slot


def find_slot(now):
    for back in (0, 1):   # lo slot di ieri sera alle 23:45 può cadere dopo mezzanotte
        day = (now - dt.timedelta(days=back)).date()
        for hm in SLOTS.get(day.weekday(), []):
            h, m = map(int, hm.split(":"))
            s = dt.datetime(day.year, day.month, day.day, h, m, tzinfo=ROME)
            delta = (now - s).total_seconds() / 60
            if -EARLY <= delta <= LATE:
                return s.strftime("%Y-%m-%d %H:%M")
    return None


def load():
    try:
        return json.loads(LAST.read_text())
    except Exception:
        return {"slots": []}


def out(**kw):
    lines = [f"{k}={v}" for k, v in kw.items()]
    print("\n".join(lines))
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as f:
            f.write("\n".join(lines) + "\n")


def check():
    ev = os.environ.get("EVENT", "")
    origin = os.environ.get("ORIGINE", "") or "manuale"
    now = dt.datetime.now(ROME)
    print(f"Evento: {ev} (origine: {origin}) · ora italiana: {now:%a %d/%m %H:%M}")
    if ev == "push":
        return out(run="true", mode="build", slot="push", reason="modifica del sito: solo rigenerazione")
    if ev == "workflow_dispatch" and origin == "prova":
        return out(run="false", mode="none", slot="", reason="prova dell'avviatore esterno: partito correttamente, nessun aggiornamento")
    if ev == "workflow_dispatch" and origin != "esterno":
        return out(run="true", mode="full", slot="manuale", reason="avvio manuale")
    slot = find_slot(now)
    if not slot:
        return out(run="false", mode="none", slot="", reason="fuori orario (cron dell'altra ora legale/solare o avvio fuori fascia)")
    if slot in load().get("slots", []):
        return out(run="false", mode="none", slot=slot, reason=f"aggiornamento delle {slot} già eseguito")
    return out(run="true", mode="full", slot=slot, reason=f"aggiornamento programmato {slot}")


def done(slot):
    d = load()
    d["at"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    d["event"] = os.environ.get("EVENT", "")
    d["origine"] = os.environ.get("ORIGINE", "")
    if slot and slot not in ("manuale", "push"):
        d["slots"] = (d.get("slots", []) + [slot])[-30:]
    LAST.write_text(json.dumps(d, indent=1))


if __name__ == "__main__":
    if sys.argv[1] == "check":
        check()
    else:
        done(sys.argv[2] if len(sys.argv) > 2 else "")
