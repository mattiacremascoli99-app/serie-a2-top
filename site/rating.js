/* Rating 0-100, fasce, profili di gioco ed etichette.
   Funzioni pure: ricevono i dati di un campionato (docs/data/<campionato>.json)
   e restituiscono un riepilogo per giocatore. Usate da app.js (classifiche, schede)
   e dall'advisor (che carica A2 e B insieme). */
(function () {
"use strict";

/* ===== FASCE: unico punto in cui si cambiano le soglie ===== */
const TIERS = [   // fasce: soglie di rating, nomi, colori (style.css, classi t-<key>) e frase breve. Un solo punto da cambiare.
  {min: 90, key: "top",  label: "Fuoriclasse",       short: "Fuoriclasse", desc: "il meglio del campionato: fa la differenza da solo"},
  {min: 75, key: "alto", label: "Stella",            short: "Stella",      desc: "tra i migliori del campionato nel suo ruolo"},
  {min: 55, key: "tit",  label: "Titolare",          short: "Titolare",    desc: "giocatore affidabile, da quintetto"},
  {min: 35, key: "rot",  label: "Uomo di rotazione", short: "Rotazione",   desc: "utile a partita in corso, entrando dalla panchina"},
  {min: 0,  key: "pan",  label: "Fine panchina",     short: "Panchina",    desc: "per ora gioca poco o incide poco"},
];
const tierOf = r => TIERS.find(t => r >= t.min) || TIERS[TIERS.length - 1];

/* ===== pesi del rating (spiegati in "Come si calcola") ===== */
const RW = {voto: 0.50, val: 0.15, ts: 0.13, sporco: 0.12, forma: 0.05, min: 0.05};
const PRIOR_GAMES = 4;      // "partite piene" (25') di stima prudente aggiunte a tutti
const PRIOR_SHOTS = 40;     // tiri (FGA + 0,44×TL) di stima prudente per la TS%
const PRIOR_3PA = 30;       // tiri da tre di stima prudente per la % da tre
const PRIOR_Q = 0.25;       // la stima prudente è il 25° percentile dei giocatori "regolari"

const PROFILES = [
  {k: "scorer",  label: "Realizzatore efficiente",           noun: "realizzatore efficiente",      also: "al tiro"},
  {k: "creator", label: "Creatore di gioco",                 noun: "creatore di gioco",            also: "negli assist"},
  {k: "dirty",   label: "Lavoratore sporco",                 noun: "lavoratore sporco",            also: "nel lavoro sporco"},
  {k: "rim",     label: "Rimbalzista / protettore del ferro", noun: "rimbalzista e protettore del ferro", also: "a rimbalzo"},
  {k: "stl",     label: "Difensore sulle linee di passaggio", noun: "difensore sulle linee di passaggio", also: "nei recuperi"},
  {k: "three",   label: "Tiratore da tre",                   noun: "tiratore da tre",              also: "nel tiro da tre"},
  {k: "team",    label: "Uomo squadra (+/−)",                noun: "uomo squadra",                 also: "nel +/−", pmOnly: true},
];

const votoDef = r => r.pts + 1.5 * r.ast + (r.oreb + r.dreb) + 0.5 * r.pm + r.stl + r.blk - 1.5 * r.tov
  - 0.75 * ((r.t2a - r.t2m) + (r.t3a - r.t3m)) - 0.5 * (r.fta - r.ftm);
const sporcoOf = r => 1.5 * r.oreb + r.dreb + 1.5 * r.stl + 1.5 * r.blk + 0.5 * r.pm - r.tov;

function quantile(arr, q) {
  const a = arr.filter(x => x != null && isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return 0;
  const i = (a.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return a[lo] + (a[hi] - a[lo]) * (i - lo);
}
function stats(arr) {
  const a = arr.filter(x => x != null && isFinite(x));
  const m = a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);
  const sd = Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, a.length - 1)) || 1;
  return {m, sd};
}
// percentile 0-100 di ogni valore nell'elenco (pari merito = media dei ranghi)
function percentiles(vals) {
  const idx = vals.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
  const out = new Array(vals.length), n = vals.length;
  let i = 0;
  while (i < n) {
    let j = i; while (j + 1 < n && idx[j + 1][0] === idx[i][0]) j++;
    const pr = n > 1 ? ((i + j) / 2) / (n - 1) * 100 : 50;
    for (let k = i; k <= j; k++) out[idx[k][1]] = pr;
    i = j + 1;
  }
  return out;
}

/* Riepilogo di stagione per ogni giocatore di un campionato. */
function compute(data) {
  const cols = data.cols, pc = data.pcols;
  const P = data.players.map(p => { const o = {}; pc.forEach((c, k) => o[c] = p[k]); return o; });
  const acc = new Map();
  for (const raw of data.rows) {
    const r = {}; cols.forEach((c, i) => r[c] = raw[i]);
    r.reb = r.oreb + r.dreb; r.fga = r.t2a + r.t3a; r.fgm = r.t2m + r.t3m;
    let a = acc.get(r.p);
    if (!a) { a = {p: r.p, gp: 0, min: 0, pts: 0, reb: 0, oreb: 0, dreb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pm: 0, val: 0,
                   fga: 0, fta: 0, ftm: 0, t2m: 0, t2a: 0, t3m: 0, t3a: 0, voto: 0, sporco: 0, seq: [], g: []}; acc.set(r.p, a); }
    const v = votoDef(r);
    a.gp++; a.voto += v; a.sporco += sporcoOf(r); a.seq.push([r.g, v]);
    for (const k of ["min", "pts", "reb", "oreb", "dreb", "ast", "stl", "blk", "tov", "pm", "val", "fga", "fta", "ftm", "t2m", "t2a", "t3m", "t3a"]) a[k] += r[k];
  }
  const L = [...acc.values()].map(a => {
    const n = a.gp, pl = P[a.p];
    a.seq.sort((x, y) => x[0] - y[0]);
    const last = a.seq.slice(-5).map(x => x[1]);
    return {
      p: a.p, key: pl.pid || ("i" + a.p), name: pl.name, team: pl.team, role: pl.role, birth: pl.birth,
      ita: pl.ita, naz: pl.naz, nv: pl.nv, nsrc: pl.nsrc, gp: n, totMin: a.min,
      min: a.min / n, voto: a.voto / n, sporco: a.sporco / n, val: a.val / n,
      pts: a.pts / n, reb: a.reb / n, oreb: a.oreb / n, dreb: a.dreb / n, ast: a.ast / n, stl: a.stl / n,
      blk: a.blk / n, tov: a.tov / n, pm: a.pm / n, t3m: a.t3m, t3a: a.t3a, t3pg: a.t3a / n,
      tsa: a.fga + 0.44 * a.fta, ts: (a.fga + 0.44 * a.fta) > 0 ? a.pts / (2 * (a.fga + 0.44 * a.fta)) * 100 : null,
      forma: last.reduce((s, x) => s + x, 0) / last.length, nForma: last.length,
      totAst: a.ast, totTov: a.tov, tot: {min: a.min, pts: a.pts, reb: a.reb, oreb: a.oreb, ast: a.ast, stl: a.stl, blk: a.blk, tov: a.tov,
        fga: a.fga, fta: a.fta, ftm: a.ftm, t2m: a.t2m, t2a: a.t2a, t3m: a.t3m, t3a: a.t3a, sporco: a.sporco, voto: a.voto, pm: a.pm},
      vsd: (() => { const v = a.seq.map(x => x[1]), m = a.voto / n; return n > 1 ? Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (n - 1)) : null; })(),
      lastG: a.seq.length ? a.seq[a.seq.length - 1][0] : null,
    };
  });
  if (!L.length) return {list: [], byKey: new Map(), ref: {}};

  // giocatori "regolari": base per medie, deviazioni e stima prudente
  const reg = L.filter(r => r.gp >= 3 && r.min >= 10);
  const base = reg.length >= 20 ? reg : L;
  const prior = k => quantile(base.map(r => r[k]), PRIOR_Q);
  const PRI = {};
  for (const k of ["voto", "val", "sporco", "min", "pts", "reb", "oreb", "dreb", "ast", "stl", "blk", "tov", "pm", "t3pg"]) PRI[k] = prior(k);
  PRI.ts = quantile(base.filter(r => r.ts != null).map(r => r.ts), PRIOR_Q);
  const t3all = base.reduce((s, r) => s + r.t3a, 0);
  PRI.p3 = t3all ? base.reduce((s, r) => s + r.t3m, 0) / t3all * 100 : 30;
  PRI.p3 = quantile(base.filter(r => r.t3a >= 10).map(r => r.t3m / r.t3a * 100), PRIOR_Q) || PRI.p3;
  PRI.atr = quantile(base.map(r => (r.totAst + 1) / (r.totTov + 1)), PRIOR_Q);

  // stima prudente: media pesata tra il dato del giocatore e il 25° percentile
  for (const r of L) {
    const nEff = r.totMin / 25, w = nEff / (nEff + PRIOR_GAMES);
    r.w = w;
    r.s = {};
    for (const k of ["voto", "val", "sporco", "min", "pts", "reb", "oreb", "dreb", "ast", "stl", "blk", "tov", "pm", "t3pg"])
      r.s[k] = w * r[k] + (1 - w) * PRI[k];
    r.s.ts = r.ts == null ? PRI.ts : (r.tsa * r.ts + PRIOR_SHOTS * PRI.ts) / (r.tsa + PRIOR_SHOTS);
    r.s.p3 = (r.t3m * 100 + PRIOR_3PA * PRI.p3) / (r.t3a + PRIOR_3PA);
    r.s.atr = w * ((r.totAst + 1) / (r.totTov + 1)) + (1 - w) * PRI.atr;
    const kf = 3;   // la forma pesa poco: si avvicina al voto (prudente) del giocatore
    r.s.forma = (r.nForma * r.forma + kf * r.s.voto) / (r.nForma + kf);
  }
  const Z = {};
  for (const k of ["voto", "val", "sporco", "min", "pts", "reb", "oreb", "ast", "stl", "blk", "pm", "t3pg", "ts", "p3", "atr", "forma"])
    Z[k] = stats(base.map(r => r.s[k]));
  const z = (r, k) => (r.s[k] - Z[k].m) / Z[k].sd;

  // indice composto -> percentile nel campionato
  const comp = L.map(r => RW.voto * z(r, "voto") + RW.val * z(r, "val") + RW.ts * z(r, "ts") + RW.sporco * z(r, "sporco")
                         + RW.forma * z(r, "forma") + RW.min * z(r, "min"));
  const pr = percentiles(comp);
  L.forEach((r, i) => { r.comp = comp[i]; r.rating = Math.round(pr[i]); r.tier = tierOf(r.rating); });

  // profili di gioco: punteggio grezzo -> percentile nel campionato e nel ruolo
  const raw = {
    scorer: r => 0.55 * z(r, "pts") + 0.45 * z(r, "ts"),
    creator: r => 0.6 * z(r, "ast") + 0.4 * z(r, "atr"),
    dirty: r => z(r, "sporco"),
    rim: r => 0.4 * z(r, "reb") + 0.3 * z(r, "oreb") + 0.3 * z(r, "blk"),
    stl: r => z(r, "stl"),
    three: r => 0.5 * z(r, "p3") + 0.5 * z(r, "t3pg"),
    team: r => z(r, "pm"),
  };
  const profs = PROFILES.filter(p => !p.pmOnly || data.pm_available);
  for (const pf of profs) {
    const vals = L.map(raw[pf.k]), pL = percentiles(vals);
    L.forEach((r, i) => { (r.prof = r.prof || {})[pf.k] = Math.round(pL[i]); (r.raw = r.raw || {})[pf.k] = vals[i]; });
    for (const role of ["PM", "G", "AP", "AG", "C"]) {
      const sub = L.filter(r => r.role === role); if (!sub.length) continue;
      const pR = percentiles(sub.map(r => r.raw[pf.k]));
      sub.forEach((r, i) => { (r.profRole = r.profRole || {})[pf.k] = Math.round(pR[i]); });
    }
  }
  // etichette e frase
  const ptsP = percentiles(L.map(r => r.s.pts)), spP = percentiles(L.map(r => r.s.sporco));
  L.forEach((r, i) => {
    r.labels = [];
    if (r.nForma >= 3 && r.gp >= 6 && r.forma - r.voto >= Math.max(5, 0.35 * Math.abs(r.voto)))
      r.labels.push({k: "up", t: "In crescita", d: `forma ${r.forma.toFixed(1)} contro media ${r.voto.toFixed(1)}`});
    if (r.rating >= 70 && r.min < 20)
      r.labels.push({k: "under", t: "Sottovalutato", d: `rating ${r.rating} con soli ${r.min.toFixed(1)} minuti di media`});
    if (ptsP[i] >= 75 && r.ts != null && r.ts < 50 && spP[i] < 40)
      r.labels.push({k: "pts", t: "Solo punti", d: `tanti punti ma TS% ${r.ts.toFixed(1)} e poco lavoro sporco`});
    r.phrase = phrase(r, profs);
  });
  const rounds = Math.max(1, ...data.games.map(g => g[0]));
  L.forEach(r => { r.value = valueOf(r, data.league, rounds, data.updated && data.updated.slice(0, 10)); r.fair = fairOf(r, data.league); r.deal = r.fair / r.value; });
  const byKey = new Map(L.map(r => [r.key, r]));
  return {list: L, byKey, profs, prior: PRI, base: base.length, Z};
}

/* Valore di mercato in crediti: stima dalle statistiche, NON lo stipendio reale.
   Scala: il miglior giocatore di A2 vale circa 30 crediti, uno di fine panchina 1-2. */
const VAL = {max: 25, exp: 3, minFull: 28, minFloor: 0.35, gpShare: 0.7, str: 1.15, unk: 1.05, b: 0.72,
  age: [[19, 0.8], [22, 0.9], [32, 1], [34, 0.9], [99, 0.8]]};
function ageAt(birth, ref) {
  if (!birth) return null;
  const b = new Date(birth), d = ref ? new Date(ref) : new Date();
  let a = d.getFullYear() - b.getFullYear();
  if (d.getMonth() < b.getMonth() || (d.getMonth() === b.getMonth() && d.getDate() < b.getDate())) a--;
  return a;
}
function valueOf(r, lk, rounds, ref) {
  // Serie B: il rating vale il 72% di quello di A2 (avversari più deboli), quindi costa come un giocatore di A2 con quel rating
  const q = (r.rating || 0) / 100 * (lk === "b" ? VAL.b : 1);
  const base = 1 + VAL.max * Math.pow(q, VAL.exp);
  const fMin = Math.min(1.05, Math.max(VAL.minFloor, VAL.minFloor + (1 - VAL.minFloor) * r.min / VAL.minFull));
  const fGp = 0.55 + 0.45 * Math.min(1, r.gp / Math.max(1, VAL.gpShare * rounds));
  const age = ageAt(r.birth, ref);
  const fAge = age == null ? 1 : VAL.age.find(([lim]) => age <= lim)[1];
  // stranieri più cari solo in A2 (2 posti); in Serie B non ce ne sono
  const fStr = lk === "b" ? 1 : r.ita === 0 ? VAL.str : r.ita == null ? VAL.unk : 1;
  const fLg = 1;
  const v = base * fMin * fGp * fAge * fStr * fLg;
  r.vf = {base, fMin, fGp, fAge, fStr, fLg, age};
  return Math.max(1, Math.round(v * 2) / 2);
}
// "affare": quanto vale il suo rendimento (solo rating, minutaggio pieno, nel suo campionato) rispetto a quanto costa
const fairOf = (r, lk) => 1 + VAL.max * Math.pow((r.rating || 0) / 100 * (lk === "b" ? VAL.b : 1), VAL.exp);

function phrase(r, profs) {
  const sorted = profs.map(p => [p, r.prof[p.k]]).sort((a, b) => b[1] - a[1]);
  const [a, b] = sorted;
  let s = r.tier.label + ": ";
  if (a && a[1] >= 70) {
    s += a[0].noun;
    if (b && b[1] >= 60) s += `, sopra la media anche ${b[0].also}`;
  } else if (a && a[1] >= 55) {
    s += `profilo equilibrato, il punto più forte è come ${a[0].noun}`;
  } else {
    s += "nessun punto di forza statistico netto";
  }
  return s;
}

window.LNPR = {VAL, valueOf, ageAt, TIERS, tierOf, RW, PRIOR_GAMES, PRIOR_SHOTS, PRIOR_3PA, PRIOR_Q, PROFILES, compute, percentiles, quantile, votoDef};
})();
