# Serie A2 · Top giocatori (2026/27)

Sito installabile (PWA) con la classifica dei migliori giocatori della Serie A2 di basket.
Si aggiorna da solo ogni lunedì alle 9:30 (ora italiana) con GitHub Actions.

- `scraper/update.py` scarica le partite nuove dalla Lega (boxscore) e il +/- da diretta.it → `data/archive.json`
- `scraper/build.py` controlla i dati (`data/anomalie.txt`), genera il sito in `docs/` e `classifica_stagione.csv`
- `site/` contiene la pagina, il manifest, il service worker e le icone
- `.github/workflows/aggiorna.yml` è l'aggiornamento automatico (si può lanciare a mano da *Actions → Run workflow*)

Voto = punti + 1,5×assist + rimbalzi + 0,5×(+/−) + recuperi + stoppate − 1,5×palle perse (pesi regolabili nella pagina).
