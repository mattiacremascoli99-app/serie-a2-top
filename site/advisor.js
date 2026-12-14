/* "Costruisci squadra": advisor da direttore sportivo.
   Usa i dati di Serie A2 e Serie B insieme (rating.js per rating, fasce e profili). */
(function () {
"use strict";
const ROLE_KEYS = ["PM", "G", "AP", "AG", "C"];
const SLOTS = {PM: 2, G: 2, AP: 2, AG: 2, C: 2};   // 10 posti, 2 per ruolo
const MAX_ROSTER = 10;
const B_DISCOUNT = 0.85;   // profili di un giocatore di B valutati per la A2: -15% (avversari più deboli)
const DEF_CONS = {maxStr: 2, minU21: 1, minMin: 10, minGp: 5, maxTop: "", v: 2};
const LS = "a2-adv", LS_SAVED = "a2-adv-saved";

let X = null;          // helper passati da app.js
let S = null;          // stato
let POOL = null;       // {id -> giocatore}
let LG = {};           // dati per campionato: {data, rt, teams}

function load() {
  try { S = JSON.parse(localStorage.getItem(LS)); } catch (e) { S = null; }
  if (!S || !S.cons) S = {target: "a2", roster: [], cons: Object.assign({}, DEF_CONS), filt: {u21: false, ita: false, onlyB: false, maxAge: "", tier: ""}, name: ""};
  S.cons = Object.assign({}, DEF_CONS, S.cons);
  if (!S.cons.v) { S.cons.maxStr = DEF_CONS.maxStr; S.cons.v = 2; }   // regolamento: 2 stranieri (prima il valore di partenza era 3)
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
const isIta = p => p.ita === 1;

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
  if (nStr > cons.maxStr) w.push(`Troppi stranieri: ${nStr} su un massimo di ${cons.maxStr}. Il regolamento ne permette 2: chi è formato in Italia o ha il passaporto italiano conta come italiano.`); else ok.push(`Stranieri: ${nStr} su ${cons.maxStr}.`);
  if (nUnk) w.push(`${nUnk} ${nUnk == 1 ? "giocatore ha" : "giocatori hanno"} nazionalità da verificare: controlla se contano come stranieri.`);
  if (nU < cons.minU21) w.push(`Under 21: ${nU}, ne servono almeno ${cons.minU21}.`); else ok.push(`Under 21: ${nU} (minimo ${cons.minU21}).`);
  if (cons.maxTop !== "" && nTop > +cons.maxTop) w.push(`Fuoriclasse: ${nTop}, il limite impostato è ${cons.maxTop}.`);
  for (const r of ROLE_KEYS) {
    const n = players.filter(p => p.role === r).length;
    if (!n) w.push(`Nessun ${X.ROLES[r].toLowerCase()} (${r}).`);
    else if (n > SLOTS[r] + 1) w.push(`${n} giocatori nel ruolo ${r}: troppi per ${SLOTS[r]} posti.`);
  }
  const noRole = players.filter(p => !p.role).length;
  if (noRole) w.push(`${noRole} giocatore senza ruolo noto.`);
  return {w, ok, nStr, nU, nTop};
}
function eligible(p, players, cons, filt, target) {
  if (players.some(q => q.id === p.id || (q.key === p.key))) return false;
  if (S.removed && S.removed.includes(p.id)) return false;   // tolto a mano: non riproporlo
  if (p.min < cons.minMin || p.gp < cons.minGp) return false;
  if (isStr(p) && players.filter(isStr).length >= cons.maxStr) return false;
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
  const roleFull = p.role && players.filter(q => q.role === p.role).length >= SLOTS[p.role];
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
function complete(players, target, cons) {
  const profs = profsFor(target), chosen = [], cur = players.slice(), log = [];
  const ok = p => eligible(p, cur, cons, {u21: false, ita: false, onlyB: false, maxAge: "", tier: ""}, target);
  while (cur.length < MAX_ROSTER) {
    const left = MAX_ROSTER - cur.length;
    const needU = Math.max(0, cons.minU21 - cur.filter(p => p.u21).length);
    const need = ROLE_KEYS.map(r => [r, SLOTS[r] - cur.filter(p => p.role === r).length]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
    const role = need.length ? need[0][0] : null;
    let cand = [...POOL.values()].filter(p => ok(p) && (!role || p.role === role));
    if (needU >= left) cand = cand.filter(p => p.u21);
    if (!cand.length) cand = [...POOL.values()].filter(p => ok(p) && (needU < left || p.u21));
    if (!cand.length) break;
    const base = teamProfile(cur, target, profs), baseSum = profs.reduce((s, pf) => s + base[pf.k], 0);
    let best = null;
    for (const p of cand) {
      const a = teamProfile(cur.concat([p]), target, profs);
      const gain = profs.reduce((s, pf) => s + a[pf.k], 0) - baseSum;
      const rat = p.lk === "b" && target === "a2" ? p.rating * B_DISCOUNT : p.rating;
      const sc = gain + rat * 0.5;
      if (!best || sc > best.sc) best = {p, sc, gain, a};
    }
    cur.push(best.p); chosen.push(best.p);
    const up = profs.map(pf => [pf, best.a[pf.k] - base[pf.k]]).sort((x, y) => y[1] - x[1])[0];
    log.push(`${best.p.name} (${best.p.role || "–"}, ${best.p.teamName}, ${LG[best.p.lk].short}, rating ${best.p.rating})`
      + `${role ? ` per coprire il ruolo ${role}` : ""}${needU >= left ? ", Under 21 richiesto dai vincoli" : ""}`
      + (up && up[1] > 0.5 ? `; migliora soprattutto "${up[0].label.toLowerCase()}" (+${Math.round(up[1])})` : "") + ".");
  }
  return {chosen, log};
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
      <small>${X.roleTag(p.role)}${X.esc(p.teamName)} · ${X.esc(lg)} · ${p.age != null ? p.age + " anni" : "età –"} · ${X.esc(p.naz || "–")}${isStr(p) ? " (str.)" : p.ita == null ? " (da verificare)" : ""}${p.u21 ? " · <b>U21</b>" : ""}</small>
      <small>rating <b>${p.rating}</b> · ${p.gp} pg · ${X.fmt(p.min)}' · voto ${X.fmt(p.voto)} · ${X.fmt(p.pts)} pt · ${X.fmt(p.reb)} rb · ${X.fmt(p.ast)} as · TS ${X.fmt(p.ts, 0)}%</small>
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
  const byRole = ROLE_KEYS.map(r => [r, players.filter(p => p.role === r)]);
  const noRole = players.filter(p => !ROLE_KEYS.includes(p.role));
  const gapKeys = (A.gaps.length ? A.gaps.slice(0, 3).map(g => g.k)
    : profs.map(pf => pf.k).sort((a, b) => (A.tp[a] - A.ref.avg[a]) - (A.tp[b] - A.ref.avg[b])).slice(0, 2));

  app.innerHTML = `
  <div class="card warn">I suggerimenti si basano <b>solo sulle statistiche</b>: niente stipendi, contratti né disponibilità dei giocatori.</div>
  <div class="card"><h2>Costruisci squadra</h2><p class="lead">Fai il direttore sportivo: scegli 10 giocatori di A2 e B e guarda punti di forza e lacune della tua squadra.</p>
    <div class="advgrid">
      <label class="ctl">Campionato <select id="a-target">${Object.entries(LG).map(([k, L]) => `<option value="${k}"${k === target ? " selected" : ""}>${X.esc(L.short)}</option>`).join("")}</select></label>
      <label class="ctl grow">Parti da <select id="a-start"><option value="">— scegli una squadra —</option><option value="zero">Da zero (roster vuoto)</option>${teamOpts}</select></label>
    </div>
    <label class="ctl grow" style="margin-top:8px"><input id="a-search" type="search" placeholder="Cerca un giocatore di A2 o B da aggiungere" autocomplete="off"></label>
    <div id="a-res" class="ares"></div>
    <details style="margin-top:10px"><summary><b>Vincoli</b> (${cons.maxStr} stranieri, almeno ${cons.minU21} Under 21, ${cons.minMin}' e ${cons.minGp} partite${cons.maxTop !== "" ? ", max " + cons.maxTop + " fuoriclasse" : ""})</summary>
      <div class="advgrid" style="margin-top:8px">
        <label class="ctl">Max stranieri <input type="number" min="0" max="10" data-c="maxStr" value="${cons.maxStr}"></label>
        <label class="ctl">Min Under 21 <input type="number" min="0" max="10" data-c="minU21" value="${cons.minU21}"></label>
        <label class="ctl">Minuti min. di media <input type="number" min="0" max="40" data-c="minMin" value="${cons.minMin}"></label>
        <label class="ctl">Partite min. <input type="number" min="1" max="40" data-c="minGp" value="${cons.minGp}"></label>
        <label class="ctl">Max fuoriclasse <input type="number" min="0" max="10" data-c="maxTop" value="${cons.maxTop}" placeholder="nessuno"></label>
      </div>
      <p class="note">Valori di partenza: <b>2 stranieri</b> (la regola LNP), almeno 1 Under 21, 10 minuti e 5 partite. Puoi cambiarli. È straniero chi non è formato in Italia e non ha il passaporto italiano: i nati all'estero cresciuti nei vivai italiani contano come italiani. <a href="#${X.LKEY}/come-filtri">Come lo stabiliamo</a></p>
    </details>
  </div>

  <div class="card"><div class="row between"><h2>Roster (${players.length}/${MAX_ROSTER})</h2>
      <div class="row"><button class="btn" id="a-complete"${players.length >= MAX_ROSTER ? " disabled" : ""}>Completa la squadra</button><button class="btn ghost" id="a-clear">Svuota</button></div></div>
    <div id="a-log"></div>
    ${byRole.map(([r, list]) => `<div class="slot"><div class="slot-h"><b>${r}</b> ${X.esc(X.ROLES[r])} <span class="note">${list.length}/${SLOTS[r]}</span></div>
      ${list.map(p => pRow(p, target)).join("")}${Array.from({length: Math.max(0, SLOTS[r] - list.length)}, () => `<div class="ap empty">posto libero</div>`).join("")}</div>`).join("")}
    ${noRole.length ? `<div class="slot"><div class="slot-h"><b>?</b> Ruolo non noto</div>${noRole.map(p => pRow(p, target)).join("")}</div>` : ""}
  </div>

  <div class="card"><h2>Analisi</h2><p class="lead">Come è fatta la tua squadra rispetto alle altre del campionato.</p>
    <div class="cons">${C.w.map(t => `<div class="cw">⚠️ ${X.esc(t)}</div>`).join("")}${C.ok.map(t => `<div class="co">✓ ${X.esc(t)}</div>`).join("")}</div>
    <h3>Profilo della squadra</h3>
    <div class="legend"><span><i class="sw s1"></i>La tua squadra</span><span><i class="sw s2"></i>Prime 4 di ${X.esc(LG[target].short)}</span><span><i class="sw s0"></i>Media del campionato</span></div>
    <div class="radarwrap">${radar([{cls: "s0", v: A.ref.avg}, {cls: "s2", v: A.ref.top}, {cls: "s1", v: A.tp, dots: true}], profs)}</div>
    <div class="tblwrap inl"><table class="small"><thead><tr><th class="c0">Profilo</th><th>Tua</th><th>Media</th><th>Prime 4</th></tr></thead><tbody>
      ${profs.map(pf => `<tr><td class="c0">${X.esc(pf.label)}</td><td class="v">${Math.round(A.tp[pf.k])}</td><td>${Math.round(A.ref.avg[pf.k])}</td><td>${Math.round(A.ref.top[pf.k])}</td></tr>`).join("")}</tbody></table></div>
    <p class="note">Punteggio di squadra = media dei profili dei giocatori pesata come una rotazione: ordinati per rating, i primi 5 contano 1, la panchina 0,7-0,15 (posto vuoto = 0). Prime 4: ${A.ref.top4.map(t => X.esc(t.name)).join(", ")}.${target === "a2" && players.some(p => p.lk === "b") ? " I profili dei giocatori di B contano l'85% (avversari più deboli)." : ""}</p>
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
  $("#a-target").onchange = e => { S.target = e.target.value; redraw(); };
  $("#a-start").onchange = e => {
    const v = e.target.value; if (!v) return;
    S.removed = [];
    if (v === "zero") { S.roster = []; S.name = ""; }
    else {
      const [k, i] = v.split("|");
      const list = currentRoster(k, +i);
      S.roster = list.slice(0, MAX_ROSTER).map(p => p.id); S.target = k; S.name = LG[k].data.teams[+i][1];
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
    S.roster.push(id); S.removed = (S.removed || []).filter(x => x !== id); redraw();
  };
  $$("[data-add]").forEach(b => b.onclick = () => add(b.dataset.add));
  $$("[data-del]").forEach(b => b.onclick = () => { S.roster = S.roster.filter(x => x !== b.dataset.del); (S.removed = S.removed || []).push(b.dataset.del); redraw(); });
  $$("[data-c]").forEach(inp => inp.onchange = () => { const k = inp.dataset.c; S.cons[k] = k === "maxTop" ? (inp.value === "" ? "" : +inp.value) : +inp.value; redraw(); });
  $$("[data-f2]").forEach(inp => inp.onchange = () => { const k = inp.dataset.f2; S.filt[k] = inp.type === "checkbox" ? inp.checked : inp.value; redraw(); });
  $("#a-clear").onclick = () => { if (confirm("Svuotare il roster?")) { S.roster = []; redraw(); } };
  $("#a-complete").onclick = () => {
    const r = complete(rosterPlayers(), S.target, S.cons);
    S.roster = S.roster.concat(r.chosen.map(p => p.id)); redraw();
    $("#a-log").innerHTML = r.chosen.length ? `<div class="ex"><div class="t">Ho aggiunto ${r.chosen.length} ${r.chosen.length == 1 ? "giocatore" : "giocatori"}</div><ul>${r.log.map(l => `<li>${X.esc(l)}</li>`).join("")}</ul>
      <p class="note">Per ogni posto libero scelgo, tra chi rispetta i vincoli, il giocatore del ruolo più scoperto che alza di più la somma dei profili della squadra, con un piccolo peso al rating.</p></div>` : `<p class="note">Nessun giocatore disponibile che rispetti i vincoli.</p>`;
  };
  $("#a-name").onchange = e => { S.name = e.target.value.trim(); save(); };
  $("#a-save").onclick = () => {
    const n = ($("#a-name").value || "").trim() || `Squadra ${Object.keys(savedAll()).length + 1}`;
    S.name = n; const all = savedAll(); all[n] = {target: S.target, roster: S.roster.slice(), cons: Object.assign({}, S.cons)};
    localStorage.setItem(LS_SAVED, JSON.stringify(all)); redraw(); $("#a-msg").textContent = `Salvata come "${n}".`;
  };
  $$("[data-open]").forEach(b => b.onclick = () => { const st = savedAll()[b.dataset.open]; if (!st) return; S.target = st.target; S.roster = st.roster.slice(); S.cons = Object.assign({}, DEF_CONS, st.cons); S.name = b.dataset.open; redraw(); });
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
  for (const r of ROLE_KEYS) { const b = pl.filter(p => p.role === r).sort((a, b) => b.rating - a.rating)[0]; if (b) starters.push(b); }
  pl.slice().sort((a, b) => b.rating - a.rating).forEach(p => { if (!starters.includes(p)) (starters.length < 5 ? starters : bench).push(p); });
  const c = document.createElement("canvas"); c.width = c.height = 1080; const x = c.getContext("2d");
  const g = x.createLinearGradient(0, 0, 1080, 1080); g.addColorStop(0, "#0f2f57"); g.addColorStop(1, "#1a5fae"); x.fillStyle = g; x.fillRect(0, 0, 1080, 1080);
  const font = (w, s) => `${w} ${s}px -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
  const TC = {top: "#f2c94c", alto: "#c9a7ff", tit: "#6fd08a", rot: "#6fb0ff", pan: "#9a9a9a"};
  x.fillStyle = "#fff"; x.font = font(800, 64); x.fillText(clip(x, S.name || "La mia squadra", 940), 60, 110);
  x.font = font(500, 30); x.fillStyle = "rgba(255,255,255,.8)"; x.fillText(`Costruita per la ${LG[target].name} 2026/27 · rating medio ${Math.round(pl.reduce((s, p) => s + p.rating, 0) / pl.length)}`, 62, 160);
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
