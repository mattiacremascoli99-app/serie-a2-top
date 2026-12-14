/* "Costruisci squadra": advisor da direttore sportivo.
   Usa i dati di Serie A2 e Serie B insieme (rating.js per rating, fasce e profili). */
(function () {
"use strict";
const ROLE_KEYS = ["PM", "G", "AP", "AG", "C"];
// 10 posti: 2 PM, 3 tra guardie e ali piccole, 3 ali grandi, 2 centri
const RGROUPS = [{k: "PM", roles: ["PM"], n: 2, l: "Playmaker"}, {k: "G/AP", roles: ["G", "AP"], n: 3, l: "Guardie e ali piccole"},
                 {k: "AG", roles: ["AG"], n: 3, l: "Ali grandi"}, {k: "C", roles: ["C"], n: 2, l: "Centri"}];
const grpOf = role => RGROUPS.find(g => g.roles.includes(role)) || null;
const SLOTS = {PM: 2, G: 3, AP: 3, AG: 3, C: 2};   // compatibilità (posti per ruolo singolo)
const B_BUDGET = 0.36;   // in Serie B i valori sono più bassi: i budget di partenza si riducono in proporzione
const presetVal = (k, target) => Math.round(S.presets[k] * (target === "b" ? B_BUDGET : 1) / 5) * 5;
const BUDGETS = [{k: "salv", l: "Salvezza", v: 80}, {k: "meta", l: "Metà classifica", v: 110}, {k: "po", l: "Playoff", v: 140}, {k: "promo", l: "Promozione", v: 180}];
const MAX_ROSTER = 10;
const B_DISCOUNT = 0.72;   // profili e rating di un giocatore di B valutati per la A2: -28% (avversari più deboli); è lo stesso sconto usato per il suo valore in crediti
const MAX_STR = 2;   // regolamento LNP: al massimo 2 stranieri
const DEF_CONS = {maxStr: 2, fewerStr: false, minU21: 1, minMin: 10, minGp: 5, maxTop: "", budget: 110, preset: "meta", v: 3};
const LS = "a2-adv", LS_SAVED = "a2-adv-saved";

let X = null;          // helper passati da app.js
let S = null;          // stato
let POOL = null;       // {id -> giocatore}
let LG = {};           // dati per campionato: {data, rt, teams}

function load() {
  try { S = JSON.parse(localStorage.getItem(LS)); } catch (e) { S = null; }
  if (!S || !S.cons) S = {target: "a2", roster: [], cons: Object.assign({}, DEF_CONS), filt: {u21: false, ita: false, onlyB: false, maxAge: "", tier: ""}, name: ""};
  S.cons = Object.assign({}, DEF_CONS, S.cons);
  S.filt = Object.assign({u21: false, ita: false, onlyB: false, maxAge: "", tier: ""}, S.filt || {});
  if (!S.cons.v) { S.cons.maxStr = DEF_CONS.maxStr; S.cons.v = 2; }   // regolamento: 2 stranieri (prima il valore di partenza era 3)
  if (S.cons.v < 3) { S.cons.budget = DEF_CONS.budget; S.cons.preset = DEF_CONS.preset; S.cons.v = 3; }   // budget in crediti
  S.cons.maxStr = Math.min(MAX_STR, S.cons.maxStr == null ? MAX_STR : +S.cons.maxStr);   // regolamento LNP: non più di 2
  S.presets = Object.assign(Object.fromEntries(BUDGETS.map(b => [b.k, b.v])), S.presets || {});
}
const save = () => localStorage.setItem(LS, JSON.stringify(S));
const savedAll = () => { try { return JSON.parse(localStorage.getItem(LS_SAVED)) || {}; } catch (e) { return {}; } };

async function ensureData() {
  for (const k of Object.keys(X.IDX)) {
    if (LG[k]) continue;
    const data = await X.getLeague(k);
    const rt = X.getRT(k);
    LG[k] = {data, rt, name: data.name, short: X.IDX[k].short || data.name};
  }
  if (POOL) return;
  POOL = new Map();
  for (const [k, L] of Object.entries(LG)) {
    for (const r of L.rt.list) {
      const id = k + ":" + r.key;
      POOL.set(id, Object.assign({}, r, {id, lk: k, teamName: L.data.teams[r.team][1], teamFull: L.data.teams[r.team][0], age: X.age(r.birth),
        u21: !!(r.birth && r.birth >= L.data.u21_from)}));
    }
  }
}
const get = id => POOL.get(id);
const isStr = p => p.ita === 0;
/* Stranieri per campionato (vale il campionato della squadra che costruisci, anche per i giocatori presi dall'altro):
   Serie A2 esattamente 2 (o meno, se lo permetti); Serie B nessuno: solo italiani e formati in Italia. */
const strRule = (target, cons) => target === "b" ? {min: 0, max: 0} : {min: cons.fewerStr ? 0 : MAX_STR, max: MAX_STR};
// "Salvezza" in A2: stranieri da titolare o stella bassa, non fuoriclasse
const SALV_STR_MAX = 82;
const strCap = (target, cons) => target === "a2" && cons.budget <= 90 ? SALV_STR_MAX : 100;
const itaNote = p => p.ita !== 1 ? "" : /formato/.test(p.nsrc || "") ? "formato in Italia, conta come italiano" : (p.naz && !/ITA/.test(p.naz)) || /ITA\//.test(p.nsrc || "") || /\/ITA/.test(p.nsrc || "") ? "passaporto italiano, conta come italiano" : "";
const isIta = p => p.ita === 1;
const spent = pl => pl.reduce((s, p) => s + p.value, 0);
const cr = v => X.fmt(v, v % 1 ? 1 : 0).replace(/,0$/, "");

/* ---- punteggio dei profili di una squadra: media pesata come una rotazione.
   I giocatori si ordinano per rating: i primi 5 pesano 1 (quintetto), poi 0,7 0,5 0,4 0,25 0,15 (panchina).
   Posto vuoto = 0, quindi un roster incompleto ha profili più bassi. ---- */
const ROT_W = [1, 1, 1, 1, 1, 0.7, 0.5, 0.4, 0.25, 0.15];
const ROT_SUM = ROT_W.reduce((s, x) => s + x, 0);
function profVal(p, k, target) {
  const v = p.prof[k];
  if (v == null) return null;
  return p.lk === "b" && target === "a2" ? v * B_DISCOUNT : v;
}
const effRating = (p, target) => p.lk === "b" && target === "a2" ? p.rating * B_DISCOUNT : p.rating;
function teamProfile(players, target, profs) {
  const ord = players.slice().sort((a, b) => effRating(b, target) - effRating(a, target)).slice(0, ROT_W.length);
  const out = {};
  for (const pf of profs)
    out[pf.k] = ord.reduce((s, p, i) => s + ROT_W[i] * (profVal(p, pf.k, target) || 0), 0) / ROT_SUM;
  return out;
}
// roster attuale di una squadra reale: chi ha giocato almeno una delle ultime 5 partite della squadra
function currentRoster(k, i) {
  const d = LG[k].data;
  const gi = d.games.map((g, j) => [g, j]).filter(([g]) => g[2] === i || g[3] === i).sort((a, b) => a[0][0] - b[0][0]).slice(-5).map(x => x[1]);
  const set = new Set(gi);
  return [...POOL.values()].filter(p => p.lk === k && p.team === i && p.lastG != null && set.has(p.lastG)).sort((a, b) => b.totMin - a.totMin);
}
function profsFor(target) { return LG[target].rt.profs; }

// squadre reali del campionato: profilo, media e prime 4 (per vittorie)
function leagueRef(target) {
  const L = LG[target];
  if (L.ref) return L.ref;
  const d = L.data, profs = profsFor(target);
  const wins = d.teams.map(() => 0), played = d.teams.map(() => 0);
  for (const g of d.games) { played[g[2]]++; played[g[3]]++; if (g[4] > g[5]) wins[g[2]]++; else wins[g[3]]++; }
  const teams = d.teams.map((t, i) => {
    const pl = currentRoster(target, i).filter(p => p.gp >= 3);
    return {i, name: t[1], group: t[2], wins: wins[i], played: played[i], prof: teamProfile(pl, target, profs)};
  });
  const avg = {}, top = {};
  const top4 = teams.slice().sort((a, b) => b.wins / Math.max(1, b.played) - a.wins / Math.max(1, a.played)).slice(0, 4);
  for (const pf of profs) {
    avg[pf.k] = teams.reduce((s, t) => s + t.prof[pf.k], 0) / teams.length;
    top[pf.k] = top4.reduce((s, t) => s + t.prof[pf.k], 0) / top4.length;
  }
  return (L.ref = {teams, avg, top, top4});
}

/* ---- vincoli ---- */
function checkCons(players, cons) {
  const w = [], ok = [];
  const nStr = players.filter(isStr).length, nUnk = players.filter(p => p.ita == null).length;
  const nU = players.filter(p => p.u21).length, nTop = players.filter(p => p.tier.key === "top").length;
  if (players.length > MAX_ROSTER) w.push(`Roster di ${players.length}: il massimo è ${MAX_ROSTER}.`);
  const SR = strRule(S.target, cons);
  if (S.target === "b") { if (nStr) w.push(`In Serie B possono giocare solo italiani e formati in Italia: ${nStr} ${nStr == 1 ? "giocatore è straniero" : "giocatori sono stranieri"}.`); else ok.push("Solo italiani e formati in Italia (regola della Serie B)."); }
  else if (nStr > SR.max) w.push(`Troppi stranieri: ${nStr}. In Serie A2 sono 2: chi è formato in Italia o ha il passaporto italiano conta come italiano.`);
  else if (nStr < SR.min && players.length >= MAX_ROSTER) w.push(`Stranieri: ${nStr}. In Serie A2 le squadre ne schierano 2 (puoi permettere meno stranieri nei vincoli).`);
  else ok.push(`Stranieri: ${nStr} su ${SR.max}.`);
  if (nUnk) w.push(`${nUnk} ${nUnk == 1 ? "giocatore ha" : "giocatori hanno"} nazionalità da verificare: controlla se contano come stranieri.`);
  if (nU < cons.minU21) w.push(`Under 21: ${nU}, ne servono almeno ${cons.minU21}.`); else ok.push(`Under 21: ${nU} (minimo ${cons.minU21}).`);
  if (cons.maxTop !== "" && nTop > +cons.maxTop) w.push(`Fuoriclasse: ${nTop}, il limite impostato è ${cons.maxTop}.`);
  const sp = spent(players);
  if (sp > cons.budget) w.push(`Budget superato: ${cr(sp)} crediti spesi su ${cr(cons.budget)}.`); else ok.push(`Budget: ${cr(sp)} crediti spesi su ${cr(cons.budget)}, ne restano ${cr(cons.budget - sp)}.`);
  for (const g of RGROUPS) {
    const n = players.filter(p => g.roles.includes(p.role)).length;
    if (!n) w.push(`Nessun giocatore nel ruolo ${g.k} (${g.l.toLowerCase()}).`);
    else if (n > g.n) w.push(`${n} giocatori nel ruolo ${g.k}: i posti sono ${g.n}.`);
  }
  const L5 = lineup(players, S.target);
  if (players.length >= 5) for (const m of L5.miss) w.push(m);
  const noRole = players.filter(p => !p.role).length;
  if (noRole) w.push(`${noRole} giocatore senza ruolo noto.`);
  return {w, ok, nStr, nU, nTop};
}
function eligible(p, players, cons, filt, target) {
  if (players.some(q => q.id === p.id || (q.key === p.key))) return false;
  if (S.removed && S.removed.includes(p.id)) return false;   // tolto a mano: non riproporlo
  if (p.min < cons.minMin || p.gp < cons.minGp) return false;
  if (p.value > cons.budget - spent(players) - Math.max(0, MAX_ROSTER - players.length - 1)) return false;
  if (p.value > starCap(cons)) return false;   // troppo caro per questo budget   // budget: resta almeno 1 credito per ogni posto libero
  const g = grpOf(p.role); if (g && players.filter(q => g.roles.includes(q.role)).length >= g.n) return false;
  const SR = strRule(target, cons);
  if (isStr(p) && (players.filter(isStr).length >= SR.max || p.rating > strCap(target, cons))) return false;
  if (p.ita == null) return false;   // nazionalità da verificare: non suggerito
  if (cons.maxTop !== "" && p.tier.key === "top" && players.filter(q => q.tier.key === "top").length >= +cons.maxTop) return false;
  if (filt.u21 && !p.u21) return false;
  if (filt.ita && !isIta(p)) return false;
  if (filt.onlyB && p.lk !== "b") return false;
  if (filt.maxAge && (p.age == null || p.age > +filt.maxAge)) return false;
  if (filt.tier && p.tier.key !== filt.tier) return false;
  return true;
}

/* ---- analisi ---- */
function analyse(players, target) {
  const profs = profsFor(target), ref = leagueRef(target), tp = teamProfile(players, target, profs);
  const strengths = [], gaps = [];
  for (const pf of profs) {
    const v = tp[pf.k], best = players.slice().sort((a, b) => (profVal(b, pf.k, target) || 0) - (profVal(a, pf.k, target) || 0))[0];
    const bestTxt = best ? `${best.name} (${Math.round(profVal(best, pf.k, target))}° percentile)` : "nessuno";
    if (v >= ref.top[pf.k] + 3) strengths.push({k: pf.k, t: `${pf.label}: punto di forza (${Math.round(v)} contro ${Math.round(ref.top[pf.k])} delle prime 4).`});
    else if (v < ref.avg[pf.k] - 3) gaps.push({k: pf.k, d: ref.avg[pf.k] - v,
      t: `Manca un ${pf.noun}: la squadra è a ${Math.round(v)} contro ${Math.round(ref.avg[pf.k])} della media; il migliore è ${bestTxt}.`});
  }
  gaps.sort((a, b) => b.d - a.d);
  return {tp, ref, strengths, gaps, profs};
}
function impact(p, players, target, k, profs) {
  const before = teamProfile(players, target, profs), after = teamProfile(players.concat([p]), target, profs);
  const dk = after[k] - before[k];
  const dAll = profs.reduce((s, pf) => s + after[pf.k] - before[pf.k], 0);
  const roleFull = false;
  const rat = p.lk === "b" && target === "a2" ? p.rating * B_DISCOUNT : p.rating;
  return dk * 1.0 + dAll * 0.25 + rat * 0.12 - (roleFull ? 8 : 0) - (p.role ? 0 : 5);
}
function suggest(players, target, k, cons, filt, n = 5) {
  const profs = profsFor(target);
  return [...POOL.values()].filter(p => eligible(p, players, cons, filt, target))
    .map(p => ({p, imp: impact(p, players, target, k, profs)}))
    .sort((a, b) => b.imp - a.imp).slice(0, n);
}
function why(p, k, players, target) {
  const profs = profsFor(target), pf = profs.find(x => x.k === k);
  const before = teamProfile(players, target, profs)[k], after = teamProfile(players.concat([p]), target, profs)[k];
  const nums = {
    scorer: `${X.fmt(p.pts)} punti con TS% ${X.fmt(p.ts)}%`,
    creator: `${X.fmt(p.ast)} assist e ${X.fmt(p.tov)} perse a partita`,
    dirty: `${X.fmt(p.sporco)} di lavoro sporco a partita`,
    rim: `${X.fmt(p.reb)} rimbalzi (${X.fmt(p.oreb)} offensivi) e ${X.fmt(p.blk)} stoppate`,
    stl: `${X.fmt(p.stl)} recuperi a partita`,
    three: `${p.t3m}/${p.t3a} da tre (${p.t3a ? X.fmt(p.t3m / p.t3a * 100) : "–"}%)`,
    team: `+/− medio ${X.sgn(p.pm)}`,
  }[k];
  return `Porta il profilo "${pf.label.toLowerCase()}" da ${Math.round(before)} a ${Math.round(after)}: ${nums}.`;
}
/* ---- quintetto e squadra con budget ---- */
const eff = (p, target) => effRating(p, target);
const isCreator = p => (p.prof.creator || 0) >= 60;
const isShooter = p => (p.prof.three || 0) >= 60;
const isBig = p => (p.role === "AG" || p.role === "C") && (p.prof.rim || 0) >= 60;
const onlyPts = p => p.labels.some(l => l.k === "pts") || ((p.prof.scorer || 0) >= 70 && (p.prof.creator || 0) < 40 && (p.prof.dirty || 0) < 40 && (p.prof.rim || 0) < 40);
// miglior quintetto: 1 PM, 2 tra G e AP, 1 AG, 1 C, con profili complementari
function lineup(pl, target) {
  const by = r => pl.filter(p => r.includes(p.role)).sort((a, b) => eff(b, target) - eff(a, target)).slice(0, 4);
  const pm = by(["PM"]), wg = by(["G", "AP"]), ag = by(["AG"]), c = by(["C"]);
  let best = null;
  const score = five => {
    let sc = five.reduce((s, p) => s + eff(p, target), 0);
    const miss = [];
    if (!five.some(isCreator)) { sc -= 12; miss.push("Nel quintetto manca un creatore di gioco."); }
    if (!five.some(isShooter)) { sc -= 12; miss.push("Nel quintetto manca un tiratore da tre."); }
    if (!five.some(isBig)) { sc -= 12; miss.push("Nel quintetto manca un lungo che prende rimbalzi o protegge il ferro."); }
    const op = five.filter(onlyPts).length; if (op > 2) { sc -= 12 * (op - 2); miss.push(`Nel quintetto ci sono ${op} giocatori che vivono solo di punti.`); }
    return {sc, miss};
  };
  const try5 = five => { const r = score(five); if (!best || r.sc > best.sc) best = {five, sc: r.sc, miss: r.miss}; };
  for (const a of pm.length ? pm : [null]) for (let i = 0; i < Math.max(1, wg.length); i++) for (let j = i + 1; j < Math.max(2, wg.length); j++)
    for (const d of ag.length ? ag : [null]) for (const e of c.length ? c : [null])
      try5([a, wg[i], wg[j], d, e].filter(Boolean));
  if (!best) best = {five: [], sc: 0, miss: []};
  const bench = pl.filter(p => !best.five.includes(p)).sort((a, b) => eff(b, target) - eff(a, target));
  return {five: best.five, bench, sc: best.sc, miss: best.miss};
}
const BENCH_W = [0.55, 0.5, 0.4, 0.3, 0.25];
function teamScore(pl, target, cons) {
  const L = lineup(pl, target);
  let sc = L.sc - 15 * Math.max(0, 5 - L.five.length);
  L.bench.forEach((p, i) => { sc += (BENCH_W[i] || 0.2) * eff(p, target); if (p.min < 14) sc -= 4; if (p.tier.key === "pan") sc -= 6; });
  sc -= 40 * Math.max(0, cons.minU21 - pl.filter(p => p.u21).length);
  sc -= 60 * Math.max(0, strRule(target, cons).min - pl.filter(isStr).length);
  // distribuzione realistica del budget: stranieri + stella ~45-55%, titolari 30-35%, panchina il resto
  if (pl.length >= MAX_ROSTER) {
    const D = budgetSplit(pl, target, cons);
    const out = (x, lo, hi) => x < lo ? lo - x : x > hi ? x - hi : 0;
    sc -= 700 * (out(D.core / cons.budget, 0.45, 0.55) + out(D.start / cons.budget, 0.30, 0.35) + out(D.bench / cons.budget, 0.10, 0.25));
  }
  return sc;
}
// "nucleo": i 2 stranieri e il giocatore più caro (in B, senza stranieri: i 3 più cari); poi gli altri titolari e la panchina
function budgetSplit(pl, target, cons) {
  const strs = pl.filter(isStr).sort((a, b) => b.value - a.value).slice(0, 2);
  const rest = pl.filter(p => !strs.includes(p)).sort((a, b) => b.value - a.value);
  const core = strs.concat(rest.slice(0, target === "b" ? 3 : Math.max(1, 3 - strs.length)));
  const L = lineup(pl, target), starters = L.five.filter(p => !core.includes(p));
  const bench = pl.filter(p => !core.includes(p) && !starters.includes(p));
  const sum = a => a.reduce((s, p) => s + p.value, 0);
  return {coreP: core, startP: starters, benchP: bench, core: sum(core), start: sum(starters), bench: sum(bench)};
}
// tetto per singolo giocatore: una squadra da salvezza non spende un terzo del budget su una stella
const STAR_SHARE = 0.2;
const starCap = cons => cons.budget * STAR_SHARE;
function feasible(pl, cons, locked) {
  if (spent(pl) > Math.max(cons.budget, spent(locked))) return false;
  if (pl.filter(isStr).length > Math.max(strRule(S.target, cons).max, locked.filter(isStr).length)) return false;
  if (cons.maxTop !== "" && pl.filter(p => p.tier.key === "top").length > Math.max(+cons.maxTop, locked.filter(p => p.tier.key === "top").length)) return false;
  for (const g of RGROUPS) { const n = pl.filter(p => g.roles.includes(p.role)).length; if (n > Math.max(g.n, locked.filter(p => g.roles.includes(p.role)).length)) return false; }
  return true;
}
function complete(players, target, cons) {
  const locked = players.slice(), free = MAX_ROSTER - locked.length;
  if (free <= 0) return {chosen: [], log: [], expl: null};
  const nf = {u21: false, ita: false, onlyB: false, maxAge: "", tier: ""};
  const cap = starCap(cons);
  const SR = strRule(target, cons), sCap = strCap(target, cons);
  const base = [...POOL.values()].filter(p => p.role && p.ita != null && p.min >= cons.minMin && p.gp >= cons.minGp && p.value <= cap && !(S.removed || []).includes(p.id)
    && (!isStr(p) || (SR.max > 0 && p.rating <= sCap))
    && !locked.some(q => q.key === p.key || q.id === p.id));
  // candidati: per gruppo di ruolo i più forti e quelli che rendono di più per quello che costano
  const candAll = new Set();
  for (const g of RGROUPS) {
    const gp = base.filter(p => g.roles.includes(p.role));
    gp.slice().sort((a, b) => eff(b, target) - eff(a, target)).slice(0, 35).forEach(p => candAll.add(p));
    gp.slice().sort((a, b) => eff(b, target) / b.value - eff(a, target) / a.value).slice(0, 35).forEach(p => candAll.add(p));
    gp.filter(p => p.u21).sort((a, b) => eff(b, target) - eff(a, target)).slice(0, 8).forEach(p => candAll.add(p));
    gp.filter(isStr).sort((a, b) => eff(b, target) / b.value - eff(a, target) / a.value).slice(0, 12).forEach(p => candAll.add(p));
  }
  let C = [...candAll];
  const grpCount = (pl, g) => pl.filter(p => g.roles.includes(p.role)).length;
  // partenza: riempi i posti per gruppo con chi rende di più per credito, restando nel budget
  function greedy(noise) {
    const pl = locked.slice();
    while (pl.length < MAX_ROSTER) {
      const left = MAX_ROSTER - pl.length, rem = cons.budget - spent(pl), per = rem / left;
      const need = RGROUPS.map(g => [g, g.n - grpCount(pl, g)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
      const g = need.length ? need[0][0] : null;
      const opts = C.filter(p => !pl.includes(p) && (!g || g.roles.includes(p.role)) && p.value <= rem - (left - 1) && feasible(pl.concat([p]), cons, locked));
      if (!opts.length) break;
      const sc = p => eff(p, target) - 3 * Math.max(0, p.value - per) + (noise ? Math.random() * noise : 0) + (p.u21 && pl.filter(q => q.u21).length < cons.minU21 ? 15 : 0) + (isStr(p) && pl.filter(isStr).length < SR.min ? 25 : 0);
      pl.push(opts.sort((a, b) => sc(b) - sc(a))[0]);
    }
    return pl;
  }
  // miglioramento: scambia un giocatore non bloccato con un candidato se la squadra migliora
  function improve(pl) {
    let cur = teamScore(pl, target, cons);
    for (let it = 0; it < 40; it++) {
      let best = null;
      for (let i = locked.length; i < pl.length; i++) for (const c of C) {
        if (pl.includes(c)) continue;
        const nx = pl.slice(); nx[i] = c;
        if (!feasible(nx, cons, locked)) continue;
        const v = teamScore(nx, target, cons);
        if (v > cur + 0.01 && (!best || v > best.v)) best = {nx, v};
      }
      if (!best) break;
      pl = best.nx; cur = best.v;
    }
    return {pl, v: cur};
  }
  // più tentativi, ognuno con una parte dei candidati e un po' di casualità: poi si sceglie a caso
  // tra le squadre quasi equivalenti (entro il 3% della migliore), così ogni volta la proposta cambia
  const all = C, sols = [], t0 = Date.now();
  for (let k = 0; k < 8 && (k < 3 || Date.now() - t0 < 2500); k++) {
    C = all.filter(() => Math.random() < 0.75);
    const r = improve(greedy(4 + Math.random() * 16));
    if (r.pl.length === MAX_ROSTER || !sols.length) sols.push(r);
  }
  C = all;
  sols.sort((a, b) => b.v - a.v);
  const sig = r => r.pl.slice(locked.length).map(p => p.id).sort().join(",");
  const good = sols.filter(r => r.v >= sols[0].v - Math.abs(sols[0].v) * 0.03);
  const fresh = good.filter(r => sig(r) !== S.lastSig);
  const pick = (fresh.length ? fresh : good)[Math.floor(Math.random() * (fresh.length || good.length))];
  S.lastSig = sig(pick);
  const best = pick;
  const chosen = best.pl.slice(locked.length);
  return {chosen, log: [], expl: explain(best.pl, target, cons, chosen)};
}
// spiegazione in parole semplici
function explain(pl, target, cons, chosen) {
  if (!pl.length) return null;
  const L = lineup(pl, target), A = analyse(pl, target), sp = spent(pl);
  const nm = p => `${p.name} (${p.role}, ${cr(p.value)} crediti)`;
  const star = pl.slice().sort((a, b) => b.value - a.value)[0];
  const out = [];
  out.push(`La spesa più grossa è ${nm(star)}: ${star.tier.label.toLowerCase()} con rating ${star.rating}, ${star.phrase.split(": ").slice(1).join(": ") || "il giocatore più forte che il budget permette"}.`);
  const cheap = pl.filter(p => p !== star).sort((a, b) => a.value / Math.max(8, a.min) - b.value / Math.max(8, b.min)).slice(0, 3);
  const cheapCost = cheap.reduce((s, p) => s + p.value, 0), cheapMin = cheap.reduce((s, p) => s + p.min, 0) / Math.max(1, cheap.length);
  if (cheap.length) out.push(`Il risparmio è su ${cheap.map(p => `${p.name} (${p.role})`).join(", ")}: costano ${cr(cheapCost)} crediti in tutto ma giocano in media ${X.fmt(cheapMin)} minuti a partita: giocano davvero, a un prezzo basso.`);
  const deals = pl.filter(p => p !== star && p.rating >= 50).sort((a, b) => b.deal - a.deal).slice(0, 2);
  if (deals.length) out.push(`${deals.length > 1 ? "Gli affari sono" : "L'affare è"} ${deals.map(p => `${p.name} (rating ${p.rating} per ${cr(p.value)} crediti${p.u21 ? ", Under 21" : p.lk === "b" && target === "a2" ? ", dalla Serie B" : p.min < 20 ? ", gioca pochi minuti" : ""})`).join(" e ")}: rendono come giocatori che costerebbero di più.`);
  const tight = cons.budget - sp < 3;
  if (A.gaps.length) {
    const wp = A.profs.find(x => x.k === A.gaps[0].k);
    out.push(`Il punto debole è il profilo «${wp.label}»: la squadra è a ${Math.round(A.tp[wp.k])} contro ${Math.round(A.ref.avg[wp.k])} della media del campionato${tight ? ", e con questo budget non restano crediti per migliorarlo" : ""}.`);
  } else {
    const wp = A.profs.slice().sort((a, b) => (A.tp[a.k] - A.ref.top[a.k]) - (A.tp[b.k] - A.ref.top[b.k]))[0];
    if (wp && A.tp[wp.k] < A.ref.top[wp.k]) out.push(`Nessun profilo è sotto la media del campionato; rispetto alle prime 4 il più debole è «${wp.label}» (${Math.round(A.tp[wp.k])} contro ${Math.round(A.ref.top[wp.k])})${tight ? ", e per salire servirebbero altri crediti" : ""}.`);
    else out.push("Tutti i profili della squadra sono all'altezza delle prime 4 del campionato.");
  }
  if (L.miss.length) out.push(L.miss.join(" "));
  const D = budgetSplit(pl, target, cons), pc = x => Math.round(x / Math.max(1, sp) * 100) + "%";
  const strs = pl.filter(isStr);
  out.push(`Come è diviso il budget: ${target === "b" ? "i 3 giocatori più pagati" : strs.length ? `${strs.length == 1 ? "lo straniero" : "i 2 stranieri"} (${strs.map(p => p.name).join(" e ")}) e il giocatore più pagato` : "i 3 giocatori più pagati"} ${cr(D.core)} crediti (${pc(D.core)}), gli altri titolari ${cr(D.start)} (${pc(D.start)}), la panchina ${cr(D.bench)} (${pc(D.bench)}).`);
  out.push(`Spesi ${cr(sp)} crediti su ${cr(cons.budget)}; ${target === "b" ? "nessuno straniero (in Serie B solo italiani e formati)" : `${strs.length} stranieri`}, ${pl.filter(p => p.u21).length} Under 21.`);
  return out;
}

/* ---- grafico radar ---- */
function radar(series, profs) {
  const W = 340, H = 300, cx = W / 2, cy = 150, R = 105, n = profs.length;
  const pt = (i, v) => { const a = -Math.PI / 2 + i * 2 * Math.PI / n; return [cx + Math.cos(a) * R * v / 100, cy + Math.sin(a) * R * v / 100]; };
  let s = `<svg viewBox="0 0 ${W} ${H}" class="radar" role="img" aria-label="Profili della squadra">`;
  for (const lv of [25, 50, 75, 100]) s += `<polygon class="rg" points="${profs.map((_, i) => pt(i, lv).join(",")).join(" ")}"/>`;
  profs.forEach((pf, i) => {
    const [x, y] = pt(i, 100), [lx, ly] = pt(i, 122);
    s += `<line class="rg" x1="${cx}" y1="${cy}" x2="${x}" y2="${y}"/>`;
    const anchor = Math.abs(lx - cx) < 10 ? "middle" : lx > cx ? "start" : "end";
    s += `<text class="rl" x="${lx}" y="${ly + 4}" text-anchor="${anchor}">${X.esc(pf.short || pf.label.split(" ")[0])}</text>`;
  });
  for (const se of series) {
    s += `<polygon class="rp ${se.cls}" points="${profs.map((pf, i) => pt(i, se.v[pf.k] || 0).join(",")).join(" ")}"/>`;
    if (se.dots) profs.forEach((pf, i) => { const [x, y] = pt(i, se.v[pf.k] || 0); s += `<circle class="rd ${se.cls}" cx="${x}" cy="${y}" r="3.5"/>`; });
  }
  return s + `</svg>`;
}
const SHORTP = {scorer: "Realizzatore", creator: "Creatore", dirty: "Sporco", rim: "Rimbalzi/ferro", stl: "Recuperi", three: "Tiro da 3", team: "+/−"};

/* ---- rendering ---- */
function rosterPlayers() { return S.roster.map(get).filter(Boolean); }
function pRow(p, target, opts = {}) {
  const lg = LG[p.lk].short;
  return `<div class="ap">
    <div class="ap-main">${X.tierBadge(p.tier, p.rating)}<a class="pl" href="#${p.lk}/giocatore-${p.key}">${X.esc(p.name)}</a>
      <small>${X.roleTag(p.role)}${X.esc(p.teamName)} · ${X.esc(lg)} · ${p.age != null ? p.age + " anni" : "età –"} · ${X.esc(p.naz || "–")}${isStr(p) ? " (straniero)" : p.ita == null ? " (da verificare)" : ""}${itaNote(p) ? ` <span class="itan">${itaNote(p)}</span>` : ""}${p.u21 ? " · <b>U21</b>" : ""}</small>
      <small><b class="cost">${cr(p.value)} crediti</b> · rating <b>${p.rating}</b> · ${p.gp} partite · ${X.fmt(p.min)} minuti · voto ${X.fmt(p.voto)} · ${X.fmt(p.pts)} punti · ${X.fmt(p.reb)} rimbalzi · ${X.fmt(p.ast)} assist</small>
      ${opts.why ? `<small class="why">${X.esc(opts.why)}</small>` : ""}
      ${p.lk === "b" && target === "a2" ? `<small class="warnb">Numeri ottenuti in Serie B, contro avversari più deboli.</small>` : ""}
    </div>
    ${opts.add ? `<button class="btn sm" data-add="${p.id}">Aggiungi</button>` : `<button class="btn sm ghost" data-del="${p.id}" aria-label="Togli ${X.esc(p.name)}">Togli</button>`}
  </div>`;
}

function render(app, helpers) {
  X = helpers;
  if (!S) load();
  app.innerHTML = `<div class="loading">Carico Serie A2 e Serie B…</div>`;
  ensureData().then(() => {
    if (X.arg) applyLink(X.arg);
    if (!LG[S.target]) S.target = Object.keys(LG)[0];
    draw(app);
  }).catch(e => { app.innerHTML = `<div class="card empty">Errore nel caricare i dati (${X.esc(e.message)}).</div>`; console.error(e); });
}
function applyLink(arg) {
  // formato: t=a2;r=a2.A123,b.A456;n=Nome
  const o = {}; arg.split(";").forEach(kv => { const i = kv.indexOf("="); if (i > 0) o[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); });
  if (o.r == null) return;
  S.target = LG[o.t] ? o.t : S.target;
  S.roster = o.r.split(",").filter(Boolean).map(x => x.replace(".", ":")).filter(id => POOL.has(id)).slice(0, MAX_ROSTER);
  S.name = o.n || "";
  save();
  history.replaceState(null, "", "#" + X.LKEY + "/costruisci");
}
function shareLink() {
  const r = S.roster.map(x => x.replace(":", ".")).join(",");
  return location.origin + location.pathname + "#" + X.LKEY + "/costruisci-" + `t=${S.target};r=${r}` + (S.name ? `;n=${encodeURIComponent(S.name)}` : "");
}

function draw(app) {
  const target = S.target, players = rosterPlayers(), cons = S.cons, A = analyse(players, target), C = checkCons(players, cons);
  const profs = A.profs.map(pf => Object.assign({}, pf, {short: SHORTP[pf.k]}));
  const tierCount = X.TIERS.map(t => [t, players.filter(p => p.tier.key === t.key).length]);
  const saved = savedAll();
  const teamOpts = Object.entries(LG).map(([k, L]) => `<optgroup label="${X.esc(L.short)}">${L.data.teams.map((t, i) => [t[1], i]).sort((a, b) => a[0].localeCompare(b[0], "it"))
    .map(([n, i]) => `<option value="${k}|${i}">${X.esc(n)} (${X.esc(L.short)})</option>`).join("")}</optgroup>`).join("");
  const byRole = RGROUPS.map(g => [g, players.filter(p => g.roles.includes(p.role))]);
  const sp = spent(players), L5 = lineup(players, target), left = cons.budget - sp;
  const noRole = players.filter(p => !grpOf(p.role));
  const gapKeys = (A.gaps.length ? A.gaps.slice(0, 3).map(g => g.k)
    : profs.map(pf => pf.k).sort((a, b) => (A.tp[a] - A.ref.avg[a]) - (A.tp[b] - A.ref.avg[b])).slice(0, 2));

  app.innerHTML = `
  <div class="card warn">I suggerimenti si basano <b>solo sulle statistiche</b>: niente stipendi, contratti né disponibilità dei giocatori.</div>
  <div class="card"><h2>Costruisci squadra</h2><p class="lead">Fai il direttore sportivo: scegli 10 giocatori di A2 e B con un budget in crediti e guarda punti di forza e lacune della tua squadra.</p>
    <div class="advgrid">
      <label class="ctl">Campionato <select id="a-target">${Object.entries(LG).map(([k, L]) => `<option value="${k}"${k === target ? " selected" : ""}>${X.esc(L.short)}</option>`).join("")}</select></label>
      <label class="ctl grow">Parti da <select id="a-start"><option value="">— scegli una squadra —</option><option value="zero">Da zero (roster vuoto)</option>${teamOpts}</select></label>
    </div>
    <div class="advgrid" style="margin-top:8px">
      <label class="ctl">Budget <select id="a-preset">${BUDGETS.map(b => `<option value="${b.k}"${cons.preset === b.k ? " selected" : ""}>${X.esc(b.l)} (${presetVal(b.k, target)})</option>`).join("")}<option value="custom"${cons.preset === "custom" ? " selected" : ""}>Personalizzato</option></select></label>
      <label class="ctl">Crediti <input id="a-budget" type="number" min="10" max="400" step="5" value="${cons.budget}" style="width:80px"></label>
    </div>
    <div class="budgetbar${left < 0 ? " over" : ""}"><div style="width:${Math.min(100, sp / cons.budget * 100)}%"></div></div>
    <p class="note" style="margin-top:4px"><b>${cr(sp)}</b> crediti spesi · <b>${cr(left)}</b> rimasti su ${cr(cons.budget)}. <a href="#${X.LKEY}/come-valore">Come si calcola il valore</a></p>
    <label class="ctl grow" style="margin-top:8px"><input id="a-search" type="search" placeholder="Cerca un giocatore di A2 o B da aggiungere" autocomplete="off"></label>
    <div id="a-res" class="ares"></div>
    <details style="margin-top:10px"><summary><b>Vincoli</b> (${cr(cons.budget)} crediti, ${target === "b" ? "solo italiani e formati" : cons.fewerStr ? "fino a 2 stranieri" : "2 stranieri"}, almeno ${cons.minU21} Under 21, ${cons.minMin}' e ${cons.minGp} partite${cons.maxTop !== "" ? ", max " + cons.maxTop + " fuoriclasse" : ""})</summary>
      <div class="advgrid" style="margin-top:8px">
        ${target === "b" ? "" : `<label class="chk"><input type="checkbox" id="a-fewer"${cons.fewerStr ? " checked" : ""}> Accetta meno di 2 stranieri</label>`}
        <label class="ctl">Min Under 21 <input type="number" min="0" max="10" data-c="minU21" value="${cons.minU21}"></label>
        <label class="ctl">Minuti min. di media <input type="number" min="0" max="40" data-c="minMin" value="${cons.minMin}"></label>
        <label class="ctl">Partite min. <input type="number" min="1" max="40" data-c="minGp" value="${cons.minGp}"></label>
        <label class="ctl">Max fuoriclasse <input type="number" min="0" max="10" data-c="maxTop" value="${cons.maxTop}" placeholder="nessuno"></label>
      </div>
      <p class="note">${target === "b" ? "<b>In Serie B solo italiani e formati in Italia</b>: niente stranieri, il vincolo non si cambia. " : "<b>In Serie A2 2 stranieri</b>, come le squadre vere (in Salvezza da titolare o stella bassa, non fuoriclasse). "}Valori di partenza: budget "Metà classifica", almeno 1 Under 21, 10 minuti e 5 partite. Puoi cambiarli. È straniero chi non è formato in Italia e non ha il passaporto italiano: i nati all'estero cresciuti nei vivai italiani contano come italiani. <a href="#${X.LKEY}/come-filtri">Come lo stabiliamo</a></p>
    </details>
  </div>

  <div class="card"><div class="row between"><h2>Roster (${players.length}/${MAX_ROSTER})</h2>
      <div class="row"><button class="btn" id="a-complete"${players.length >= MAX_ROSTER ? " disabled" : ""}>Completa la squadra</button><button class="btn ghost" id="a-clear">Svuota</button></div></div>
    <div id="a-log">${S.expl && S.expl.length ? `<div class="ex expl"><div class="t">Perché la squadra è fatta così</div>${S.expl.map(t => `<p>${X.esc(t)}</p>`).join("")}</div>` : ""}</div>
    ${players.length >= 5 ? `<div class="five"><h3>Quintetto titolare</h3><div class="fivegrid">${L5.five.map(p => `<div><b class="role">${p.role}</b><a class="pl" href="#${p.lk}/giocatore-${p.key}">${X.esc(p.name)}</a><small>${X.tierBadge(p.tier, p.rating)} ${cr(p.value)} cr.</small><small class="tags">${[isCreator(p) ? "creatore" : "", isShooter(p) ? "tiratore" : "", isBig(p) ? "rimbalzi/ferro" : "", onlyPts(p) ? "solo punti" : ""].filter(Boolean).join(" · ")}</small></div>`).join("")}</div>
      <p class="note">Panchina: ${L5.bench.map(p => `${X.esc(p.name)} (${p.role || "–"}, ${X.fmt(p.min)}')`).join(", ") || "–"}</p></div>` : ""}
    ${byRole.map(([g, list]) => `<div class="slot"><div class="slot-h"><b>${g.k}</b> ${X.esc(g.l)} <span class="note">${list.length}/${g.n} · ${cr(spent(list))} crediti</span></div>
      ${list.map(p => pRow(p, target)).join("")}${Array.from({length: Math.max(0, g.n - list.length)}, () => `<div class="ap empty">posto libero</div>`).join("")}</div>`).join("")}
    ${noRole.length ? `<div class="slot"><div class="slot-h"><b>?</b> Ruolo non noto</div>${noRole.map(p => pRow(p, target)).join("")}</div>` : ""}
  </div>

  <div class="card"><h2>Analisi</h2><p class="lead">Come è fatta la tua squadra rispetto alle altre del campionato.</p>
    <div class="cons">${C.w.map(t => `<div class="cw">⚠️ ${X.esc(t)}</div>`).join("")}${C.ok.map(t => `<div class="co">✓ ${X.esc(t)}</div>`).join("")}</div>
    <h3>Profilo della squadra</h3>
    <div class="legend"><span><i class="sw s1"></i>La tua squadra</span><span><i class="sw s2"></i>Prime 4 di ${X.esc(LG[target].short)}</span><span><i class="sw s0"></i>Media del campionato</span></div>
    <div class="radarwrap">${radar([{cls: "s0", v: A.ref.avg}, {cls: "s2", v: A.ref.top}, {cls: "s1", v: A.tp, dots: true}], profs)}</div>
    <div class="tblwrap inl"><table class="small"><thead><tr><th class="c0">Profilo</th><th>Tua</th><th>Media</th><th>Prime 4</th></tr></thead><tbody>
      ${profs.map(pf => `<tr><td class="c0">${X.esc(pf.label)}</td><td class="v">${Math.round(A.tp[pf.k])}</td><td>${Math.round(A.ref.avg[pf.k])}</td><td>${Math.round(A.ref.top[pf.k])}</td></tr>`).join("")}</tbody></table></div>
    <p class="note">Punteggio di squadra = media dei profili dei giocatori pesata come una rotazione: ordinati per rating, i primi 5 contano 1, la panchina 0,7-0,15 (posto vuoto = 0). Prime 4: ${A.ref.top4.map(t => X.esc(t.name)).join(", ")}.${target === "a2" && players.some(p => p.lk === "b") ? " I profili dei giocatori di B contano il 72% (avversari più deboli)." : ""}</p>
    <h3>Fasce</h3>
    <div class="tiers">${tierCount.map(([t, n]) => `<div>${X.tierBadge(t)} <b>${n}</b> <span class="note">${X.esc(t.label)}</span></div>`).join("")}</div>
    <h3>Punti di forza e lacune</h3>
    <ul class="sg">${A.strengths.map(s => `<li class="p">${X.esc(s.t)}</li>`).join("")}${A.gaps.map(s => `<li class="n">${X.esc(s.t)}</li>`).join("")}
      ${!A.strengths.length && !A.gaps.length ? `<li>Nessun profilo molto sopra o sotto la media.</li>` : ""}</ul>
  </div>

  <div class="card"><h2>Suggerimenti</h2><p class="lead">I giocatori che coprirebbero meglio i punti deboli, rispettando i vincoli.</p>
    <div class="filters">
      <label class="chk"><input type="checkbox" data-f2="u21"${S.filt.u21 ? " checked" : ""}> Solo Under 21</label>
      <label class="chk"><input type="checkbox" data-f2="ita"${S.filt.ita ? " checked" : ""}> Solo italiani</label>
      <label class="chk"><input type="checkbox" data-f2="onlyB"${S.filt.onlyB ? " checked" : ""}> Solo Serie B (talenti da far salire)</label>
      <label class="ctl">Età max <input type="number" min="16" max="45" data-f2="maxAge" value="${S.filt.maxAge}" style="width:64px"></label>
      <label class="ctl"><select data-f2="tier" aria-label="Fascia"><option value="">Tutte le fasce</option>${X.TIERS.map(t => `<option value="${t.key}"${S.filt.tier === t.key ? " selected" : ""}>${X.esc(t.label)}</option>`).join("")}</select></label>
    </div>
    ${players.length >= MAX_ROSTER ? `<p class="note">Il roster è pieno: togli un giocatore per vedere i suggerimenti.</p>` :
      gapKeys.map(k => { const pf = profs.find(x => x.k === k), list = suggest(players, target, k, cons, S.filt);
        return `<h3>${A.gaps.some(g => g.k === k) ? "Lacuna" : "Da migliorare"}: ${X.esc(pf.label)}</h3>${list.length ? list.map(x => pRow(x.p, target, {add: true, why: why(x.p, k, players, target)})).join("") : `<p class="note">Nessun giocatore rispetta vincoli e filtri.</p>`}`; }).join("")}
  </div>

  <div class="card"><h2>Salva e condividi</h2><p class="lead">Tieni la squadra nel telefono o mandala a un amico.</p>
    <div class="advgrid"><label class="ctl grow"><input id="a-name" placeholder="Nome della squadra" value="${X.esc(S.name)}"></label>
      <button class="btn" id="a-save">Salva nel telefono</button></div>
    <div class="row" style="margin-top:8px"><button class="btn" id="a-link">Copia link</button><button class="btn" id="a-img">Immagine "La mia squadra"</button></div>
    <p class="note" id="a-msg"></p>
    ${Object.keys(saved).length ? `<h3>Squadre salvate</h3>${savedTable(saved)}` : ""}
  </div>`;
  bind(app);
}

function savedTable(saved) {
  const names = Object.keys(saved);
  const rows = names.map(n => {
    const st = saved[n], pl = st.roster.map(get).filter(Boolean), tgt = LG[st.target] ? st.target : "a2";
    const tp = teamProfile(pl, tgt, profsFor(tgt));
    const avgR = pl.length ? pl.reduce((s, p) => s + p.rating, 0) / pl.length : 0;
    return {n, st, pl, tgt, tp, avgR};
  });
  const profs = profsFor(S.target);
  return `<div class="tblwrap inl"><table class="small"><thead><tr><th class="c0">Squadra</th><th>Camp.</th><th>Gioc.</th><th>Rating medio</th><th>Top</th>${profs.map(pf => `<th>${X.esc(SHORTP[pf.k])}</th>`).join("")}<th></th></tr></thead><tbody>
    ${rows.map(r => `<tr><td class="c0"><b>${X.esc(r.n)}</b></td><td>${X.esc(LG[r.tgt].short)}</td><td>${r.pl.length}</td><td class="v">${Math.round(r.avgR)}</td><td>${r.pl.filter(p => p.tier.key === "top").length}</td>
      ${profs.map(pf => `<td>${Math.round(r.tp[pf.k] || 0)}</td>`).join("")}
      <td><button class="btn sm" data-open="${X.esc(r.n)}">Apri</button> <button class="btn sm ghost" data-rm="${X.esc(r.n)}" aria-label="Elimina ${X.esc(r.n)}">✕</button></td></tr>`).join("")}
  </tbody></table></div><p class="note">Confronto tra le squadre salvate: rating medio, numero di fuoriclasse e punteggio di ogni profilo.</p>`;
}

function bind(app) {
  const $ = s => app.querySelector(s), $$ = s => [...app.querySelectorAll(s)];
  const redraw = () => { save(); const y = scrollY; draw(app); scrollTo(0, y); };
  $("#a-target").onchange = e => { S.target = e.target.value; if (S.cons.preset !== "custom") S.cons.budget = presetVal(S.cons.preset, S.target); S.expl = null; redraw(); };
  $("#a-start").onchange = e => {
    const v = e.target.value; if (!v) return;
    S.removed = [];
    S.expl = null;
    if (v === "zero") { S.roster = []; S.name = ""; }
    else {
      const [k, i] = v.split("|");
      const list = currentRoster(k, +i);
      S.roster = list.slice(0, MAX_ROSTER).map(p => p.id); S.target = k; S.name = LG[k].data.teams[+i][1];
      if (S.cons.preset !== "custom") S.cons.budget = presetVal(S.cons.preset, k);
      S._dropped = list.slice(MAX_ROSTER).map(p => p.name);
    }
    redraw();
    if (S._dropped && S._dropped.length) { $("#a-log").innerHTML = `<p class="note">Roster attuale (chi ha giocato nelle ultime 5 partite): presi i ${MAX_ROSTER} con più minuti; esclusi ${X.esc(S._dropped.join(", "))}.</p>`; S._dropped = null; }
  };
  const res = $("#a-res"), q = $("#a-search");
  q.oninput = () => {
    const t = q.value.trim().toLowerCase();
    if (t.length < 2) { res.innerHTML = ""; return; }
    const hit = [...POOL.values()].filter(p => (p.name + " " + p.teamName).toLowerCase().includes(t)).sort((a, b) => b.rating - a.rating).slice(0, 8);
    res.innerHTML = hit.map(p => pRow(p, S.target, {add: true})).join("") || `<p class="note">Nessun giocatore trovato.</p>`;
    res.querySelectorAll("[data-add]").forEach(b => b.onclick = () => add(b.dataset.add));
  };
  const add = id => {
    if (S.roster.length >= MAX_ROSTER) { alert(`Il roster ha già ${MAX_ROSTER} giocatori.`); return; }
    const p = get(id);
    if (S.roster.some(x => get(x) && get(x).key === p.key)) return;
    S.roster.push(id); S.removed = (S.removed || []).filter(x => x !== id); S.expl = null; redraw();
  };
  $$("[data-add]").forEach(b => b.onclick = () => add(b.dataset.add));
  $$("[data-del]").forEach(b => b.onclick = () => { S.roster = S.roster.filter(x => x !== b.dataset.del); (S.removed = S.removed || []).push(b.dataset.del); S.expl = null; redraw(); });
  const fw = $("#a-fewer"); if (fw) fw.onchange = () => { S.cons.fewerStr = fw.checked; S.expl = null; redraw(); };
  $$("[data-c]").forEach(inp => inp.onchange = () => { const k = inp.dataset.c; S.cons[k] = k === "maxTop" ? (inp.value === "" ? "" : +inp.value) : k === "maxStr" ? Math.max(0, Math.min(MAX_STR, +inp.value)) : +inp.value; redraw(); });
  $$("[data-f2]").forEach(inp => inp.onchange = () => { const k = inp.dataset.f2; S.filt[k] = inp.type === "checkbox" ? inp.checked : inp.value; redraw(); });
  $("#a-clear").onclick = () => { if (confirm("Svuotare il roster?")) { S.roster = []; S.removed = []; S.expl = null; redraw(); } };
  $("#a-complete").onclick = () => {
    const btn = $("#a-complete"); btn.disabled = true; btn.textContent = "Cerco la squadra…";
    setTimeout(() => {
      const r = complete(rosterPlayers(), S.target, S.cons);
      S.roster = S.roster.concat(r.chosen.map(p => p.id)); S.expl = r.expl; redraw();
      if (!r.chosen.length) $("#a-log").innerHTML = `<p class="note">Nessun giocatore disponibile che rispetti budget e vincoli.</p>`;
    }, 30);
  };
  $("#a-preset").onchange = e => { const k = e.target.value; S.cons.preset = k; if (k !== "custom") S.cons.budget = presetVal(k, S.target); S.expl = null; redraw(); };
  $("#a-budget").onchange = e => { const v = Math.max(10, +e.target.value || 0); S.cons.budget = v; if (S.cons.preset !== "custom") S.presets[S.cons.preset] = Math.round(v / (S.target === "b" ? B_BUDGET : 1)); S.expl = null; redraw(); };
  $("#a-name").onchange = e => { S.name = e.target.value.trim(); save(); };
  $("#a-save").onclick = () => {
    const n = ($("#a-name").value || "").trim() || `Squadra ${Object.keys(savedAll()).length + 1}`;
    S.name = n; const all = savedAll(); all[n] = {target: S.target, roster: S.roster.slice(), cons: Object.assign({}, S.cons)};
    localStorage.setItem(LS_SAVED, JSON.stringify(all)); redraw(); $("#a-msg").textContent = `Salvata come "${n}".`;
  };
  $$("[data-open]").forEach(b => b.onclick = () => { const st = savedAll()[b.dataset.open]; if (!st) return; S.target = st.target; S.roster = st.roster.slice(); S.cons = Object.assign({}, DEF_CONS, st.cons); S.cons.maxStr = Math.min(MAX_STR, +S.cons.maxStr); S.name = b.dataset.open; redraw(); });
  $$("[data-rm]").forEach(b => b.onclick = () => { if (!confirm(`Eliminare "${b.dataset.rm}"?`)) return; const all = savedAll(); delete all[b.dataset.rm]; localStorage.setItem(LS_SAVED, JSON.stringify(all)); redraw(); });
  $("#a-link").onclick = async () => {
    const url = shareLink();
    try { if (navigator.share) await navigator.share({title: S.name || "La mia squadra", url}); else { await navigator.clipboard.writeText(url); $("#a-msg").textContent = "Link copiato."; } }
    catch (e) { $("#a-msg").innerHTML = `Copia questo link: <input readonly value="${X.esc(url)}" style="width:100%">`; }
    window.__advLink = url;
  };
  $("#a-img").onclick = () => teamImage();
}

/* ---- immagine 1080×1080 "La mia squadra" ---- */
async function teamImage() {
  const pl = rosterPlayers(), target = S.target;
  if (!pl.length) { alert("Il roster è vuoto."); return; }
  const A = analyse(pl, target);
  const starters = [], bench = [];
  const L5 = lineup(pl, target); L5.five.forEach(p => starters.push(p)); L5.bench.forEach(p => (starters.length < 5 ? starters : bench).push(p));
  const c = document.createElement("canvas"); c.width = c.height = 1080; const x = c.getContext("2d");
  const g = x.createLinearGradient(0, 0, 1080, 1080); g.addColorStop(0, "#0f2f57"); g.addColorStop(1, "#1a5fae"); x.fillStyle = g; x.fillRect(0, 0, 1080, 1080);
  const font = (w, s) => `${w} ${s}px -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
  const TC = {top: "#f2c94c", alto: "#c9a7ff", tit: "#6fd08a", rot: "#6fb0ff", pan: "#9a9a9a"};
  x.fillStyle = "#fff"; x.font = font(800, 64); x.fillText(clip(x, S.name || "La mia squadra", 940), 60, 110);
  x.font = font(500, 30); x.fillStyle = "rgba(255,255,255,.8)"; x.fillText(`Costruita per la ${LG[target].name} 2026/27 · ${cr(spent(pl))} crediti su ${cr(S.cons.budget)}`, 62, 160);
  // campo con il quintetto
  x.strokeStyle = "rgba(255,255,255,.25)"; x.lineWidth = 4; rr(x, 60, 200, 600, 520, 24); x.stroke();
  x.beginPath(); x.arc(360, 720, 220, Math.PI, 2 * Math.PI); x.stroke(); x.strokeRect(290, 560, 140, 160);
  const pos = [[360, 270], [170, 380], [550, 380], [230, 560], [490, 560]];
  starters.slice(0, 5).forEach((p, i) => {
    const [cx, cy] = pos[i];
    x.fillStyle = TC[p.tier.key]; x.beginPath(); x.arc(cx, cy, 34, 0, 2 * Math.PI); x.fill();
    x.fillStyle = "#13253f"; x.font = font(800, 24); x.textAlign = "center"; x.fillText(p.role || "–", cx, cy + 9);
    x.fillStyle = "#fff"; x.font = font(700, 26); x.fillText(clip(x, p.name.split(" ").slice(-1)[0], 230), cx, cy + 68);
    x.font = font(500, 20); x.fillStyle = "rgba(255,255,255,.85)"; x.fillText(`${tlab(p.tier)} · ${p.rating}${p.lk !== target ? " (" + LG[p.lk].short + ")" : ""}`, cx, cy + 94);
    x.textAlign = "left";
  });
  // panchina
  x.fillStyle = "#fff"; x.font = font(700, 30); x.fillText("Panchina", 700, 240);
  bench.slice(0, 5).forEach((p, i) => {
    const y = 290 + i * 70;
    x.fillStyle = TC[p.tier.key]; rr(x, 700, y - 26, 16, 36, 4); x.fill();
    x.fillStyle = "#fff"; x.font = font(600, 26); x.fillText(clip(x, p.name, 320), 728, y);
    x.font = font(500, 20); x.fillStyle = "rgba(255,255,255,.75)"; x.fillText(`${p.role || "–"} · ${tlab(p.tier)} · ${p.rating}${p.lk !== target ? " (" + LG[p.lk].short + ")" : ""}`, 728, y + 26);
  });
  // punti di forza
  x.fillStyle = "#fff"; x.font = font(700, 30); x.fillText("Punti di forza", 60, 790);
  const st = A.strengths.length ? A.strengths.map(s => s.t.split(":")[0]) : A.profs.map(pf => [pf.label, A.tp[pf.k] - A.ref.avg[pf.k]]).sort((a, b) => b[1] - a[1]).slice(0, 3).map(a => a[0]);
  x.font = font(500, 26); x.fillStyle = "rgba(255,255,255,.9)";
  st.slice(0, 3).forEach((t, i) => x.fillText("• " + clip(x, t, 940), 70, 835 + i * 38));
  // legenda fasce
  let lx = 60; x.font = font(600, 20);
  X.TIERS.forEach(t => { x.fillStyle = TC[t.key]; x.beginPath(); x.arc(lx + 8, 975, 8, 0, 2 * Math.PI); x.fill(); x.fillStyle = "rgba(255,255,255,.85)"; x.fillText(t.label, lx + 22, 982); lx += x.measureText(t.label).width + 50; });
  x.fillStyle = "#fff"; x.font = font(700, 28); x.fillText(X.SITE_URL, 60, 1040);
  const blob = await new Promise(res => c.toBlob(res, "image/png"));
  const name = "la-mia-squadra.png", file = new File([blob], name, {type: "image/png"});
  window.__lastShare = {name, size: blob.size, w: c.width, h: c.height};
  if (navigator.canShare && navigator.canShare({files: [file]})) { try { await navigator.share({files: [file], title: S.name || "La mia squadra"}); return; } catch (e) { if (e.name === "AbortError") return; } }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const tlab = t => t.label;
function rr(x, X0, Y, w, h, r) { x.beginPath(); x.moveTo(X0 + r, Y); x.arcTo(X0 + w, Y, X0 + w, Y + h, r); x.arcTo(X0 + w, Y + h, X0, Y + h, r); x.arcTo(X0, Y + h, X0, Y, r); x.arcTo(X0, Y, X0 + w, Y, r); x.closePath(); }
function clip(x, s, w) { if (x.measureText(s).width <= w) return s; while (s.length > 3 && x.measureText(s + "…").width > w) s = s.slice(0, -1); return s + "…"; }

// pagina squadra -> "Apri nell'advisor"
function openTeam(k, i) {
  if (!S) load();
  S.target = k; S._openTeam = [k, i];
}
async function prepareTeam(helpers) {
  X = X || helpers; if (!S) load();
  if (!S._openTeam) return;
  await ensureData();
  const [k, i] = S._openTeam; S._openTeam = null;
  const list = currentRoster(k, +i);
  S.roster = list.slice(0, MAX_ROSTER).map(p => p.id); S.target = k; S.name = LG[k].data.teams[+i][1]; save();
}
// profilo di una squadra reale (per la pagina squadra della fase 3)
async function teamRadar(helpers, k, i) {
  X = helpers; if (!S) load(); await ensureData();
  const ref = leagueRef(k), t = ref.teams[i], profs = profsFor(k).map(pf => Object.assign({}, pf, {short: SHORTP[pf.k]}));
  return {svg: radar([{cls: "s0", v: ref.avg}, {cls: "s2", v: ref.top}, {cls: "s1", v: t.prof, dots: true}], profs), prof: t.prof, avg: ref.avg, top: ref.top, profs};
}

window.LNPADV = {render, openTeam, prepareTeam, teamRadar, DEF_CONS, SLOTS, MAX_ROSTER, B_DISCOUNT,
  reset: () => { POOL = null; LG = {}; }};
})();
