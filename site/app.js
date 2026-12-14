/* LNP · Top giocatori — app a pagina singola (nessun server). */
(function () {
"use strict";
const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
const fmt = (x, d = 1) => x == null || !isFinite(x) ? "–" : x.toFixed(d).replace(".", ",");
const sgn = (x, d = 1) => x == null || !isFinite(x) ? "–" : (x > 0 ? "+" : "") + fmt(x, d);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const slug = s => String(s).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const app = $("#app");
const surname = n => { const w = String(n).split(" "); while (w.length > 1 && /^(I{1,3}|IV|V|Jr\.?|Sr\.?)$/i.test(w[w.length - 1])) w.pop(); return w[w.length - 1]; };
const SITE_URL = "mattiacremascoli99-app.github.io/serie-a2-top";

/* ---------- tema ---------- */
const root = document.documentElement;
$("#theme").onclick = () => {
  const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = dark ? "light" : "dark";
  localStorage.setItem("a2-theme", root.dataset.theme);
  if (view === "p" || view === "x") render();
};

/* ---------- costanti e formule ---------- */
const WDEF = {pts:1, ast:1.5, reb:1, pm:0.5, stl:1, blk:1, tov:1.5};
const WLBL = {pts:"Punti", ast:"Assist", reb:"Rimbalzi", pm:"+/−", stl:"Recuperi", blk:"Stoppate", tov:"Palle perse (−)"};
const ROLES = {PM:"Playmaker", G:"Guardia", AP:"Ala piccola", AG:"Ala grande", C:"Centro"};
const ROLE_KEYS = ["PM", "G", "AP", "AG", "C"];
const ROLES_PL = {PM:"playmaker", G:"guardie", AP:"ali piccole", AG:"ali grandi", C:"centri"};
let W = Object.assign({}, WDEF, JSON.parse(localStorage.getItem("a2-w") || "{}"));
const voto = r => W.pts*r.pts + W.ast*r.ast + W.reb*r.reb + W.pm*r.pm + W.stl*r.stl + W.blk*r.blk - W.tov*r.tov;
const votoDef = r => WDEF.pts*r.pts + WDEF.ast*r.ast + WDEF.reb*r.reb + WDEF.pm*r.pm + WDEF.stl*r.stl + WDEF.blk*r.blk - WDEF.tov*r.tov;
const sporco = r => 1.5*r.oreb + r.dreb + 1.5*r.stl + 1.5*r.blk + 0.5*r.pm - r.tov;
const tsOf = (pts, fga, fta) => { const d = 2*(fga + 0.44*fta); return d > 0 ? pts/d*100 : null; };
const SUMK = ["min","pts","reb","oreb","dreb","ast","stl","blk","tov","pm","val","fga","fgm","fta","ftm","t3m","t3a"];
const PER30K = ["voto","sporco","val","pts","reb","oreb","dreb","ast","stl","blk","tov","pm","dv"];

/* ---------- stato ---------- */
let IDX = {}, LKEY = "a2", D = null;
let rows = [], P = [], T = [], G = [], rounds = [], byPid = new Map();
let view = null, viewArg = null;
const thr = {s:{sp:10, ts:55}, g:{sp:10, ts:55}};
const sState = {key:"voto", dir:"desc"}, gState = {key:"voto", dir:"desc"}, tState = {key:"voto", dir:"desc"};
let F = {role:"", nat:"", u21:false, team:"", q:"", group:""};
let mode = "avg";          // "avg" | "p30"
let gRound = null;
let seasonCache = null;
let RT = null;            // rating, fasce e profili del campionato (rating.js)
const cache = {};          // dati dei campionati gia' caricati
const rtCache = {};        // rating per campionato
async function getLeague(k) {
  if (!cache[k]) cache[k] = await (await fetch(`data/${k}.json?v=${encodeURIComponent(IDX[k].v)}`)).json();
  return cache[k];
}
const getRT = k => rtCache[k] || (rtCache[k] = LNPR.compute(cache[k]));
function advHelpers(arg) {
  return {IDX, LKEY, arg, getLeague, getRT, age, esc, fmt, sgn, tierBadge, roleTag, ROLES, TIERS: LNPR.TIERS, SITE_URL};
}
function viewAdvisor(arg) { LNPADV.prepareTeam(advHelpers()).then(() => LNPADV.render(app, advHelpers(arg))); }

function prepare(data) {
  D = data;
  T = D.teams.map((t, i) => ({i, full:t[0], short:t[1], group:t[2]}));
  P = D.players.map((p, i) => { const o = {i}; D.pcols.forEach((c, k) => o[c] = p[k]); o.key = o.pid || ("i" + i); return o; });
  byPid = new Map(P.map(p => [p.key, p.i]));
  G = D.games.map(g => ({round:g[0], date:g[1], home:g[2], away:g[3], sh:g[4], sa:g[5], pmok:g[6], group:g[7], periods:g[8], time:g[9], id:g[10]}));
  rows = D.rows.map(r => { const o = {}; D.cols.forEach((c, i) => o[c] = r[i]);
    o.reb = o.oreb + o.dreb; o.fga = o.t2a + o.t3a; o.fgm = o.t2m + o.t3m;
    o.miss = (o.fga - o.fgm) + (o.fta - o.ftm); return o; });
  rows.sort((a, b) => a.g - b.g);
  rounds = [...new Set(G.map(g => g.round))].sort((a, b) => a - b);
  seasonCache = null; gRound = null;
  RT = rtCache[LKEY] || (rtCache[LKEY] = LNPR.compute(D));
  F = {role:"", nat:"", u21:false, team:"", q:"", group:""};
  campRound = null; campGroup = null;
}
const teamShort = t => T[t].short;
const gamesIn = rd => G.filter(g => g.round === rd).length;
function defaultRound() {  // ultima giornata giocata almeno per metà (le altre sono in corso)
  const mx = Math.max(...rounds.map(gamesIn));
  return rounds.slice().reverse().find(r => gamesIn(r) >= mx / 2) || rounds[rounds.length - 1];
}
const isU21 = p => !!(P[p].birth && P[p].birth >= D.u21_from);
const age = b => { if (!b) return null; const d = new Date(b), n = new Date(); let a = n.getFullYear() - d.getFullYear(); if (n < new Date(n.getFullYear(), d.getMonth(), d.getDate())) a--; return a; };
const minDefault = () => Math.max(1, Math.round(rounds.length / 2));
const getMin = () => { const s = +localStorage.getItem("a2-min-" + LKEY); return s || minDefault(); };

/* ---------- link (con il campionato) ---------- */
const H = v => "#" + LKEY + "/" + v;
const info = id => `<a class="i" href="${H("come-" + id)}" title="Come si calcola" aria-label="Come si calcola">i</a>`;
const playerHref = p => H("giocatore-" + P[p].key + "-" + slug(P[p].name));
const plink = (p, txt) => `<a class="pl" href="${playerHref(p)}">${esc(txt == null ? P[p].name : txt)}</a>`;
const rt = p => RT && RT.byKey.get(P[p].key);
const tierBadge = (t, rating) => `<span class="tier t-${t.key}" title="${esc(t.label)}${rating != null ? " · rating " + rating : ""}">${t.short}</span>`;
const badge = p => { const r = rt(p); return r ? tierBadge(r.tier, r.rating) : ""; };

/* ---------- filtri ---------- */
function passes(p, t) {
  const pl = P[p];
  if (F.role && pl.role !== F.role) return false;
  if (F.nat === "ita" && pl.ita !== 1) return false;
  if (F.nat === "str" && pl.ita !== 0) return false;
  if (F.u21 && !isU21(p)) return false;
  const team = t == null ? pl.team : t;
  if (F.team !== "" && team !== +F.team) return false;
  if (F.group && T[team].group !== F.group) return false;
  if (F.q && !(pl.name + " " + T[team].short).toLowerCase().includes(F.q.toLowerCase())) return false;
  return true;
}
function filterLabel() {
  const parts = [];
  if (F.u21) parts.push("Under 21");
  if (F.nat === "ita") parts.push("Italiani"); else if (F.nat === "str") parts.push("Stranieri");
  if (F.role) parts.push(ROLES[F.role]);
  if (F.group) parts.push("Girone " + F.group);
  if (F.team !== "") parts.push(T[+F.team].short);
  return parts.join(" · ");
}
function filtersCard(withSearch = true) {
  const teams = T.filter(t => !F.group || t.group === F.group).map(t => [t.short, t.i]).sort((a, b) => a[0].localeCompare(b[0], "it"));
  return `<div class="filters">
    ${D.groups.length ? `<label class="ctl"><span class="sr">Girone</span><select data-f="group" aria-label="Girone"><option value="">Tutti i gironi</option>${D.groups.map(g => `<option value="${g}"${F.group === g ? " selected" : ""}>Girone ${g}</option>`).join("")}</select></label>` : ""}
    <label class="ctl"><select data-f="role" aria-label="Ruolo"><option value="">Tutti i ruoli</option>${ROLE_KEYS.map(r => `<option value="${r}"${F.role === r ? " selected" : ""}>${r} · ${ROLES[r]}</option>`).join("")}</select></label>
    <label class="ctl"><select data-f="nat" aria-label="Italiani o stranieri"><option value="">Italiani e stranieri</option><option value="ita"${F.nat === "ita" ? " selected" : ""}>Solo italiani</option><option value="str"${F.nat === "str" ? " selected" : ""}>Solo stranieri</option></select></label>
    <label class="ctl"><select data-f="team" aria-label="Squadra"><option value="">Tutte le squadre</option>${teams.map(([n, i]) => `<option value="${i}"${String(i) === F.team ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></label>
    <label class="chk"><input type="checkbox" data-f="u21"${F.u21 ? " checked" : ""}> Under 21</label>
    ${withSearch ? `<label class="ctl grow"><input type="search" data-f="q" value="${esc(F.q)}" placeholder="Cerca giocatore o squadra" aria-label="Cerca"></label>` : ""}
    <a class="note fl-info" href="${H("come-filtri")}">Chi è italiano / Under 21?</a>
  </div>`;
}
function bindFilters(el, onChange) {
  $$("[data-f]", el).forEach(inp => {
    const ev = inp.type === "search" ? "input" : "change";
    inp.addEventListener(ev, () => {
      const k = inp.dataset.f;
      F[k] = inp.type === "checkbox" ? inp.checked : inp.value;
      if (k === "group" && F.team !== "" && T[+F.team].group !== F.group) F.team = "";
      onChange(k);
    });
  });
}

/* ---------- tabelle ---------- */
function makeTable(el, cols, state, data, opts = {}) {
  const key = state.key, dir = state.dir;
  const sorted = data.slice().sort((a, b) => {
    const va = a[key], vb = b[key];
    if (va == null && vb == null) return 0; if (va == null) return 1; if (vb == null) return -1;
    const c = typeof va === "string" ? va.localeCompare(vb, "it") : va - vb;
    return dir === "asc" ? c : -c;
  });
  const lim = opts.limit || 400;
  let h = "<thead><tr>" + cols.map(c => `<th class="${c.cls || ""} ${c.k === key ? "sorted " + (dir === "asc" ? "asc" : "") : ""}" data-k="${c.k}" title="${esc(c.t || c.h)}">${c.h}${c.i ? info(c.i) : ""}</th>`).join("") + "</tr></thead><tbody>";
  if (!sorted.length) h += `<tr><td colspan="${cols.length}" class="empty">Nessun giocatore con questi filtri</td></tr>`;
  sorted.slice(0, lim).forEach((r, i) => {
    h += `<tr${opts.hl && opts.hl(r) ? ' class="hl"' : ""}>` + cols.map(c => `<td class="${c.cls || ""}">${c.f(r, i)}</td>`).join("") + "</tr>";
  });
  el.innerHTML = h + "</tbody>";
  $$("th", el).forEach(th => th.onclick = ev => {
    if (ev.target.closest(".i")) return;
    const k = th.dataset.k; if (k === "_pos") return;
    if (state.key === k) state.dir = state.dir === "asc" ? "desc" : "asc";
    else { state.key = k; state.dir = (k === "name" || k === "team") ? "asc" : "desc"; }
    opts.rerender();
  });
}
const num = (k, d = 1) => r => fmt(r[k], d);
const pmCell = (k, d = 1) => r => `<span class="${r[k] > 0 ? "p" : r[k] < 0 ? "n" : ""}">${sgn(r[k], d)}</span>`;
const roleTag = role => `<span class="role" title="${esc(ROLES[role] || "Ruolo non disponibile")}">${role || "–"}</span> `;
const nameCell = r => `${plink(r.p, r.name)}<small>${badge(r.p)}${roleTag(r.role)}${esc(r.team)}${r.extra ? " · " + esc(r.extra) : ""}</small>`;
const formCell = r => r.forma == null ? "–" : `${fmt(r.forma)} <span class="arr ${r.trend === "↑" ? "p" : r.trend === "↓" ? "n" : ""}" title="${r.trend === "↑" ? "Sopra la media stagionale di almeno 2" : r.trend === "↓" ? "Sotto la media stagionale di almeno 2" : "In linea con la media"}">${r.trend}</span>`;

/* ---------- pesi ---------- */
function weightsCard() {
  return `<details class="card" id="pesi"><summary>Pesi del voto</summary>
    <div class="formula" id="formula"></div><div class="sliders" id="sliders">${Object.keys(WDEF).map(k =>
      `<label class="sl"><span>${WLBL[k]}</span><input type="range" min="0" max="3" step="0.1" value="${W[k]}" data-k="${k}" aria-label="Peso ${WLBL[k]}"><output>${fmt(W[k])}</output></label>`).join("")}</div>
    <div class="row" style="margin-top:8px"><button class="btn" id="reset">Ripristina valori di partenza</button>
    <a href="${H("come-voto")}" class="note" style="margin:0">Come funziona il voto?</a></div></details>`;
}
function showFormula() {
  const f = (k, s) => `${W[k] === 1 ? "" : fmt(W[k]) + "×"}${s}`;
  const el = $("#formula"); if (el) el.innerHTML = `Voto = ${f("pts","punti")} + ${f("ast","assist")} + ${f("reb","rimbalzi")} + ${f("pm","(+/−)")} + ${f("stl","recuperi")} + ${f("blk","stoppate")} − ${f("tov","palle perse")}`;
}
let tW;
function bindWeights() {
  if (!$("#sliders")) return;
  showFormula();
  $("#sliders").addEventListener("input", e => {
    const k = e.target.dataset.k; if (!k) return;
    W[k] = +e.target.value; e.target.nextElementSibling.textContent = fmt(W[k]);
    localStorage.setItem("a2-w", JSON.stringify(W)); showFormula();
    clearTimeout(tW); tW = setTimeout(() => { seasonCache = null; refresh(); }, 60);
  });
  $("#reset").onclick = () => {
    W = Object.assign({}, WDEF); localStorage.removeItem("a2-w");
    $$("#sliders input").forEach(i => { i.value = W[i.dataset.k]; i.nextElementSibling.textContent = fmt(W[i.dataset.k]); });
    showFormula(); seasonCache = null; refresh();
  };
}

/* ---------- dati stagione ---------- */
function seasonData() {
  if (seasonCache) return seasonCache;
  const acc = new Map();
  for (const r of rows) {
    let a = acc.get(r.p);
    if (!a) { a = {p:r.p, gp:0, voto:0, sporco:0, seq:[]}; SUMK.forEach(k => a[k] = 0); acc.set(r.p, a); }
    const v = voto(r);
    a.gp++; a.voto += v; a.sporco += sporco(r); a.seq.push(v);
    for (const k of SUMK) a[k] += r[k];
  }
  seasonCache = [...acc.values()].map(a => {
    const n = a.gp, pl = P[a.p];
    const o = {p:a.p, name:pl.name, team:teamShort(pl.team), t:pl.team, role:pl.role, gp:n, ts:tsOf(a.pts, a.fga, a.fta), totMin:a.min, sums:a};
    for (const k of ["voto","sporco","min","pts","reb","oreb","dreb","ast","stl","blk","tov","pm","val"]) o[k] = a[k] / n;
    o.dv = o.voto - o.val;
    const rr = RT.byKey.get(pl.key); o.rating = rr ? rr.rating : null;
    const l5 = a.seq.slice(-5);
    o.forma = l5.reduce((s, x) => s + x, 0) / l5.length;
    const diff = o.forma - o.voto;
    o.trend = diff >= 2 ? "↑" : diff <= -2 ? "↓" : "=";
    // per 30 minuti
    o.p30 = {};
    for (const k of PER30K) o.p30[k] = a.min > 0 ? (k === "dv" ? (a.voto - a.val) : a[k]) / a.min * 30 : null;
    return o;
  });
  return seasonCache;
}
function seasonRank(list) {  // posizione per voto medio
  return list.slice().sort((a, b) => b.voto - a.voto);
}

/* ---------- STAGIONE ---------- */
const S_COLS = () => {
  const v = k => mode === "p30" ? (r => fmt(r.p30[k])) : num(k);
  const pmv = mode === "p30" ? (r => `<span class="${r.p30.pm > 0 ? "p" : r.p30.pm < 0 ? "n" : ""}">${sgn(r.p30.pm)}</span>`) : pmCell("pm");
  const dvv = mode === "p30" ? (r => `<span class="${r.p30.dv > 0 ? "p" : r.p30.dv < 0 ? "n" : ""}">${sgn(r.p30.dv)}</span>`) : pmCell("dv");
  return [
    {k:"_pos", h:"#", cls:"pos", f:(r, i) => i + 1},
    {k:"name", h:"Giocatore", cls:"c0", f:nameCell},
    {k:"gp", h:"PG", t:"Partite giocate (almeno 5')", f:r => r.gp},
    {k:"voto", h:"Voto", i:"voto", t:mode === "p30" ? "Voto per 30 minuti" : "Voto medio", cls:"v", f:v("voto")},
    {k:"rating", h:"Rating", i:"rating", t:"Indice 0-100 (percentile nel campionato)", f:r => r.rating == null ? "–" : r.rating},
    {k:"forma", h:"Forma", i:"medie", t:"Voto medio nelle ultime 5 partite", f:formCell},
    {k:"sporco", h:"Sporco", i:"sporco", t:"Lavoro sporco", f:v("sporco")},
    {k:"ts", h:"TS%", i:"ts", t:"True shooting % sul totale dei tiri", f:num("ts")},
    {k:"val", h:"Val", i:"val", t:"Valutazione ufficiale Lega", f:v("val")},
    {k:"dv", h:"Voto−Val", i:"val", t:"Differenza tra il nostro voto e la valutazione Lega", f:dvv},
    {k:"min", h:"Min", t:"Minuti a partita", f:num("min")},
    {k:"pts", h:"Pt", t:"Punti", f:v("pts")},
    {k:"reb", h:"Rb", t:"Rimbalzi", f:v("reb")},
    {k:"oreb", h:"RO", t:"Rimbalzi offensivi", f:v("oreb")},
    {k:"dreb", h:"RD", t:"Rimbalzi difensivi", f:v("dreb")},
    {k:"ast", h:"As", t:"Assist", f:v("ast")},
    {k:"stl", h:"Rec", t:"Recuperi", f:v("stl")},
    {k:"blk", h:"Stp", t:"Stoppate", f:v("blk")},
    {k:"tov", h:"PP", t:"Palle perse", f:v("tov")},
    {k:"pm", h:"+/−", t:"Più/meno", f:pmv},
  ];
};
function seasonList() {
  const min = getMin();
  let base = seasonData().filter(r => r.gp >= min && passes(r.p));
  if (mode === "p30") base = base.filter(r => r.min >= 10).map(r => Object.assign({}, r, r.p30, {forma:r.forma, trend:r.trend, ts:r.ts, min:r.min, p30:r.p30}));
  return base;
}
function viewSeason() {
  const maxGP = Math.max(1, ...seasonData().map(r => r.gp));
  const minV = Math.min(maxGP, getMin());
  app.innerHTML = weightsCard() + `
  <section>
    <div class="card">
      <div class="row between"><h2>Classifica stagione</h2><button class="btn share" data-share="s">Condividi top 5</button></div>
      <div class="seg mini" role="group" aria-label="Medie o per 30 minuti">
        <button data-mode="avg" aria-pressed="${mode === "avg"}">Medie</button><button data-mode="p30" aria-pressed="${mode === "p30"}">Per 30 minuti</button></div>
      <div class="row">
        <label class="ctl range">Partite min.
          <input type="range" id="s-min" min="1" max="${maxGP}" value="${minV}"><output id="s-min-o">${minV}</output></label>
      </div>
      <div id="s-filters">${filtersCard()}</div>
      <p class="note" id="s-count"></p>
      <div class="tblwrap"><table id="s-tbl"></table></div>
    </div>
    <div class="card" id="s-q5"></div>
    <div class="card" id="s-sc"></div>
  </section>`;
  bindWeights();
  $("#s-min").oninput = e => { $("#s-min-o").textContent = e.target.value; localStorage.setItem("a2-min-" + LKEY, e.target.value); renderSeason(); };
  const onF = k => { if (k === "group") { $("#s-filters").innerHTML = filtersCard(); bindFilters($("#s-filters"), onF); } renderSeason(k === "q"); };
  bindFilters($("#s-filters"), onF);
  $$("[data-mode]").forEach(b => b.onclick = () => { mode = b.dataset.mode; $$("[data-mode]").forEach(x => x.setAttribute("aria-pressed", x === b)); renderSeason(); });
  $("[data-share]").onclick = () => shareTop5("s");
  renderSeason();
}
function renderSeason(onlyTable) {
  const list = seasonList(), t = thr.s, min = getMin();
  makeTable($("#s-tbl"), S_COLS(), sState, list, {rerender:() => renderSeason(true), hl:r => r.sporco >= t.sp && r.ts != null && r.ts >= t.ts});
  const fl = filterLabel();
  $("#s-count").textContent = `${list.length} giocatori con almeno ${min} ${min == 1 ? "partita" : "partite"}${mode === "p30" ? " e almeno 10 minuti di media" : ""}${fl ? " · " + fl : ""} · ${mode === "p30" ? "valori per 30 minuti" : "valori medi a partita"} · tocca un'intestazione per ordinare`;
  if (!onlyTable) {
    const base = seasonData().filter(r => r.gp >= min && passes(r.p));
    quintet($("#s-q5"), base, `Quintetto ideale della stagione`, `miglior voto medio per ruolo, almeno ${min} partite${fl ? " · " + fl : ""}`);
    scatter($("#s-sc"), "s", base, "Lavoro sporco medio vs TS% (stagione)");
  }
}

/* ---------- GIORNATA ---------- */
const G_COLS = () => [
  {k:"_pos", h:"#", cls:"pos", f:(r, i) => i + 1},
  {k:"name", h:"Giocatore", cls:"c0", f:nameCell},
  {k:"voto", h:"Voto", i:"voto", cls:"v", f:num("voto")},
  {k:"sporco", h:"Sporco", i:"sporco", t:"Lavoro sporco", f:num("sporco")},
  {k:"ts", h:"TS%", i:"ts", f:num("ts", 0)},
  {k:"val", h:"Val", i:"val", t:"Valutazione ufficiale Lega", f:r => r.val},
  {k:"dv", h:"Voto−Val", i:"val", t:"Differenza tra il nostro voto e la valutazione Lega", f:pmCell("dv")},
  {k:"min", h:"Min", f:r => r.min},
  {k:"pts", h:"Pt", f:r => r.pts},
  {k:"reb", h:"Rb", f:r => r.reb},
  {k:"oreb", h:"RO", f:r => r.oreb},
  {k:"dreb", h:"RD", f:r => r.dreb},
  {k:"ast", h:"As", f:r => r.ast},
  {k:"stl", h:"Rec", f:r => r.stl},
  {k:"blk", h:"Stp", f:r => r.blk},
  {k:"tov", h:"PP", f:r => r.tov},
  {k:"pm", h:"+/−", f:pmCell("pm", 0)},
  {k:"t2", h:"T2", t:"Tiri da 2 (segnati/tentati)", f:r => `${r.t2m}/${r.t2a}`},
  {k:"t3", h:"T3", t:"Tiri da 3", f:r => `${r.t3m}/${r.t3a}`},
  {k:"tl", h:"TL", t:"Tiri liberi", f:r => `${r.ftm}/${r.fta}`},
];
function gameRow(r) {
  const g = G[r.g], home = g.home === r.t, opp = home ? g.away : g.home, v = voto(r);
  return Object.assign({}, r, {name:P[r.p].name, team:teamShort(r.t), role:P[r.p].role, opp:(home ? "vs " : "@ ") + teamShort(opp),
    extra:(home ? "vs " : "@ ") + teamShort(opp), oppT:opp, round:g.round, voto:v, sporco:sporco(r), dv:v - r.val,
    ts:tsOf(r.pts, r.fga, r.fta), t2:r.t2m, t3:r.t3m, tl:r.ftm,
    won:(home ? g.sh > g.sa : g.sa > g.sh), score:home ? `${g.sh}-${g.sa}` : `${g.sa}-${g.sh}`});
}
const roundData = rd => rows.filter(r => G[r.g].round === rd).map(gameRow);
const line = r => `${r.pts} pt · ${r.reb} rb · ${r.ast} as` + (r.pm ? ` · ${r.pm > 0 ? "+" : ""}${r.pm}` : "");
function viewRound() {
  if (gRound == null || !rounds.includes(gRound)) gRound = defaultRound();
  app.innerHTML = weightsCard() + `
  <section>
    <div class="card"><div class="row between">
      <label class="ctl">Giornata <select id="g-sel" aria-label="Scegli la giornata">${rounds.slice().reverse().map(r => { const n = G.filter(g => g.round === r && (!F.group || g.group === F.group)).length; return `<option value="${r}"${r === gRound ? " selected" : ""}>${r}ª giornata${n ? "" : " (nessuna partita)"}${n && n < Math.max(...rounds.map(gamesIn)) / (D.groups.length || 1) / 2 ? " (in corso)" : ""}</option>`; }).join("")}</select></label>
      <button class="btn share" data-share="g">Condividi top 5</button></div>
      <p class="note" id="g-info"></p>
      <div id="g-filters">${filtersCard()}</div></div>
    <div class="card"><h3>Podio</h3><div class="podium" id="g-pod"></div></div>
    <div class="card"><h3>Top 15</h3><ol class="top15" id="g-top"></ol></div>
    <div class="card" id="g-q5"></div>
    <div class="card">
      <h2>Tutti i giocatori della giornata</h2>
      <div class="tblwrap"><table id="g-tbl"></table></div>
    </div>
    <div class="card" id="g-sc"></div>
  </section>`;
  bindWeights();
  $("#g-sel").onchange = e => { gRound = +e.target.value; renderRound(); };
  const onF = k => { if (k === "group") { const y = scrollY; viewRound(); scrollTo(0, y); return; } renderRound(); };
  bindFilters($("#g-filters"), onF);
  $("[data-share]").onclick = () => shareTop5("g");
  renderRound();
}
function renderRound(onlyTable) {
  const all = roundData(gRound), data = all.filter(r => passes(r.p, r.t));
  const byV = data.slice().sort((a, b) => b.voto - a.voto), t = thr.g, fl = filterLabel();
  if (!onlyTable) {
    const ng = G.filter(g => g.round === gRound && (!F.group || g.group === F.group)).length;
    $("#g-info").textContent = `${ng} ${ng == 1 ? "partita" : "partite"} · ${data.length} giocatori${fl ? " · " + fl : ""}`;
    const pod = [byV[1], byV[0], byV[2]], cls = ["p2","p1","p3"], med = [2,1,3];
    $("#g-pod").innerHTML = pod.map((r, i) => r ? `<div class="pod ${cls[i]}"><div class="medal">${med[i]}</div>
      <div class="nm">${plink(r.p, r.name)}</div><div class="tm">${badge(r.p)} ${r.role ? `<b>${r.role}</b> · ` : ""}${esc(r.team)}</div><div class="vt">${fmt(r.voto)}</div><div class="ln">${line(r)}</div></div>` : "<div></div>").join("");
    const top = byV.slice(0, 15), mx = top.length ? Math.max(1, top[0].voto) : 1;
    $("#g-top").innerHTML = top.length ? top.map((r, i) => `<li><span class="k">${i + 1}</span><div><div class="nm">${plink(r.p, r.name)} ${badge(r.p)} <span class="ln">· ${r.role ? r.role + " · " : ""}${esc(r.team)} ${esc(r.opp)}</span></div>
      <div class="ln">${line(r)} · ${r.min}'</div><div class="bar" style="width:${Math.max(4, r.voto / mx * 100)}%"></div></div><span class="vt">${fmt(r.voto)}</span></li>`).join("") : `<li class="empty">Nessun giocatore con questi filtri</li>`;
    quintet($("#g-q5"), data, `Quintetto ideale della ${gRound}ª giornata`, `miglior voto per ruolo${fl ? " · " + fl : ""}`);
    scatter($("#g-sc"), "g", data, `Lavoro sporco vs TS% (${gRound}ª giornata)`);
  }
  makeTable($("#g-tbl"), G_COLS(), gState, data, {rerender:() => renderRound(true), hl:r => r.sporco >= t.sp && r.ts != null && r.ts >= t.ts});
}

/* ---------- quintetto ideale ---------- */
function quintet(card, list, title, sub) {
  const best = {};
  for (const r of list) if (r.role && (!best[r.role] || r.voto > best[r.role].voto)) best[r.role] = r;
  // posizioni sul campo (metà campo vista dall'alto, canestro in basso)
  const pos = {PM:[200, 70], G:[70, 140], AP:[330, 140], AG:[110, 250], C:[290, 250]};
  let s = `<svg viewBox="0 0 400 340" class="court" role="img" aria-label="${esc(title)}">
    <rect x="6" y="6" width="388" height="328" rx="10" class="floor"/>
    <g class="lines"><line x1="6" y1="6" x2="394" y2="6"/><circle cx="200" cy="6" r="44"/>
    <path d="M30 334 V280 A170 170 0 0 1 370 280 V334"/><rect x="140" y="224" width="120" height="110"/>
    <circle cx="200" cy="224" r="44"/><line x1="180" y1="318" x2="220" y2="318"/><circle cx="200" cy="306" r="8"/></g>`;
  for (const k of ROLE_KEYS) {
    const [x, y] = pos[k], r = best[k];
    s += `<g class="spot${r ? "" : " none"}" transform="translate(${x},${y})">
      ${r ? `<a href="${playerHref(r.p)}">` : ""}<circle r="22"/><text class="rk" y="5" text-anchor="middle">${k}</text>
      <text class="nm" y="40" text-anchor="middle">${esc(r ? surname(r.name) : "–")}</text>
      <text class="sb" y="55" text-anchor="middle">${r ? esc(r.team) + " · " + fmt(r.voto) : "nessuno"}</text>${r ? "</a>" : ""}</g>`;
  }
  s += `</svg>`;
  card.innerHTML = `<h2>${esc(title)}</h2><p class="note">${esc(sub)}</p><div class="courtwrap">${s}</div>
    <ul class="q5list">${ROLE_KEYS.map(k => best[k] ? `<li><b class="role">${k}</b> ${plink(best[k].p, best[k].name)} ${badge(best[k].p)} <span class="note">${esc(best[k].team)}</span> <span class="vt">${fmt(best[k].voto)}</span></li>` : `<li><b class="role">${k}</b> <span class="note">nessun giocatore con ruolo noto</span></li>`).join("")}</ul>`;
}

/* ---------- grafico a dispersione ---------- */
function scatter(card, id, data, title) {
  const t = thr[id];
  if (!card.dataset.init) {
    card.dataset.init = 1;
    card.innerHTML = `<h2></h2>
      <div class="row">
        <label class="ctl range">Sporco ≥ <input type="range" min="0" max="20" step="0.5" value="${t.sp}" data-t="sp"><output>${fmt(t.sp)}</output></label>
        <label class="ctl range">TS% ≥ <input type="range" min="30" max="80" step="1" value="${t.ts}" data-t="ts"><output>${t.ts}%</output></label>
      </div>
      <div class="chart"><svg></svg><div class="tip"></div></div>
      <div class="legend"><span><i style="background:var(--accent)"></i>Lavorano sporco e tirano bene</span><span><i style="background:var(--dot)"></i>Altri giocatori</span><a href="${H("come-grafico")}" class="note" style="margin:0">Come si legge?</a></div>
      <h3 style="margin-top:12px" class="lt"></h3><div class="chips"></div>`;
    $$("input[data-t]", card).forEach(inp => inp.oninput = () => {
      t[inp.dataset.t] = +inp.value;
      inp.nextElementSibling.textContent = inp.dataset.t === "ts" ? inp.value + "%" : fmt(+inp.value);
      id === "s" ? renderSeason() : renderRound();
    });
  }
  $("h2", card).textContent = title;
  const pts = data.filter(r => r.ts != null);
  const isH = r => r.sporco >= t.sp && r.ts >= t.ts;
  const svg = $("svg", card), tip = $(".tip", card);
  const Wd = Math.max(300, card.clientWidth - 24), Hd = Math.round(Math.min(420, Math.max(260, Wd * 0.72)));
  const m = {l:38, r:12, t:12, b:34};
  const xs = pts.map(r => r.ts), ys = pts.map(r => r.sporco);
  let x0 = Math.min(30, ...xs), x1 = Math.max(80, ...xs); x0 = Math.max(0, Math.floor(x0 / 10) * 10); x1 = Math.min(160, Math.ceil(x1 / 10) * 10);
  let y0 = Math.min(0, ...ys), y1 = Math.max(t.sp + 2, ...ys); y0 = Math.floor(y0 / 5) * 5; y1 = Math.ceil(y1 / 5) * 5;
  const X = v => m.l + (Math.min(Math.max(v, x0), x1) - x0) / (x1 - x0) * (Wd - m.l - m.r);
  const Y = v => Hd - m.b - (v - y0) / (y1 - y0) * (Hd - m.t - m.b);
  const xstep = (x1 - x0) > 80 ? 20 : 10, ystep = (y1 - y0) > 30 ? 10 : 5, ys0 = Math.ceil(y0 / ystep) * ystep;
  let s = `<g class="grid">`;
  for (let v = x0; v <= x1; v += xstep) s += `<line x1="${X(v)}" x2="${X(v)}" y1="${m.t}" y2="${Hd - m.b}"/>`;
  for (let v = ys0; v <= y1; v += ystep) s += `<line x1="${m.l}" x2="${Wd - m.r}" y1="${Y(v)}" y2="${Y(v)}"/>`;
  s += `</g><rect class="zone" x="${X(t.ts)}" y="${m.t}" width="${Math.max(0, Wd - m.r - X(t.ts))}" height="${Math.max(0, Y(t.sp) - m.t)}"/>`;
  s += `<g class="axis">`;
  for (let v = x0; v <= x1; v += xstep) s += `<text x="${X(v)}" y="${Hd - m.b + 15}" text-anchor="middle">${v}%</text>`;
  for (let v = ys0; v <= y1; v += ystep) s += `<text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`;
  s += `<line x1="${m.l}" x2="${Wd - m.r}" y1="${Hd - m.b}" y2="${Hd - m.b}"/></g>`;
  s += `<text class="atl" x="${Wd - m.r}" y="${Hd - 4}" text-anchor="end">TS% →</text><text class="atl" x="${m.l + 4}" y="${m.t + 10}">↑ Lavoro sporco</text>`;
  s += `<line class="thr" x1="${X(t.ts)}" x2="${X(t.ts)}" y1="${m.t}" y2="${Hd - m.b}"/><line class="thr" x1="${m.l}" x2="${Wd - m.r}" y1="${Y(t.sp)}" y2="${Y(t.sp)}"/>`;
  const order = pts.slice().sort((a, b) => isH(a) - isH(b));
  order.forEach((r, i) => s += `<circle class="${isH(r) ? "h" : "o"}" cx="${X(r.ts).toFixed(1)}" cy="${Y(r.sporco).toFixed(1)}" r="${isH(r) ? 5.5 : 4}" data-i="${i}"/>`);
  const hs = pts.filter(isH).sort((a, b) => b.sporco - a.sporco);
  if (hs.length && hs.length <= 6) hs.forEach(r => {
    const cx = X(r.ts), right = cx > Wd * 0.7;
    s += `<text class="lbl" x="${cx + (right ? -8 : 8)}" y="${Y(r.sporco) + 3.5}" text-anchor="${right ? "end" : "start"}">${esc(surname(r.name))}</text>`;
  });
  svg.setAttribute("viewBox", `0 0 ${Wd} ${Hd}`);
  svg.innerHTML = s;
  const show = el => {
    $$(".sel", svg).forEach(c => c.classList.remove("sel"));
    if (!el || el.tagName !== "circle") { tip.style.display = "none"; return; }
    el.classList.add("sel");
    const r = order[+el.dataset.i], box = svg.getBoundingClientRect(), k = box.width / Wd;
    tip.innerHTML = `<b>${esc(r.name)}</b><div class="r"><span>${r.role ? r.role + " · " : ""}${esc(r.team)}${r.opp ? " " + esc(r.opp) : ""}</span><span></span></div>
      <div class="r"><span>Lavoro sporco</span><span>${fmt(r.sporco)}</span></div><div class="r"><span>TS%</span><span>${fmt(r.ts)}%</span></div>
      <div class="r"><span>Voto</span><span>${fmt(r.voto)}</span></div>${r.gp ? `<div class="r"><span>Partite</span><span>${r.gp}</span></div>` : ""}`;
    tip.style.display = "block";
    const cx = +el.getAttribute("cx") * k, cy = +el.getAttribute("cy") * k;
    tip.style.left = Math.min(Math.max(0, cx - tip.offsetWidth / 2), box.width - tip.offsetWidth) + "px";
    tip.style.top = (cy - tip.offsetHeight - 12 < 0 ? cy + 14 : cy - tip.offsetHeight - 12) + "px";
  };
  const nearest = ev => {
    const box = svg.getBoundingClientRect(), k = Wd / box.width;
    const px = (ev.clientX - box.left) * k, py = (ev.clientY - box.top) * k;
    let best = null, bd = 22 * 22;
    $$("circle", svg).forEach(c => { const d = (c.cx.baseVal.value - px) ** 2 + (c.cy.baseVal.value - py) ** 2; if (d < bd) { bd = d; best = c; } });
    return best;
  };
  svg.onpointermove = ev => { if (ev.pointerType === "mouse") show(nearest(ev)); };
  svg.onpointerleave = () => show(null);
  svg.onclick = ev => show(nearest(ev));
  $(".lt", card).textContent = `Lavorano sporco e tirano bene (${hs.length})`;
  $(".chips", card).innerHTML = hs.length ? hs.map(r => `<a class="chip" href="${playerHref(r.p)}"><b>${esc(r.name)}</b> <span>${r.role ? r.role + " · " : ""}${esc(r.team)} · sporco ${fmt(r.sporco)} · TS ${fmt(r.ts, 0)}%</span></a>`).join("")
    : `<span class="note">Nessun giocatore sopra entrambe le soglie.</span>`;
}

/* ---------- grafico voto partita per partita ---------- */
function lineChart(series, opts = {}) {
  // series: [{name, cls, pts:[{x:round, y:voto, lab}], avg}]
  const Wd = Math.max(300, (opts.width || 360)), Hd = 220, m = {l:34, r:12, t:14, b:28};
  const allX = rounds, xs = series.flatMap(s => s.pts.map(p => p.x)), ys = series.flatMap(s => s.pts.map(p => p.y));
  if (!xs.length) return `<p class="note">Nessuna partita.</p>`;
  const x0 = Math.min(...allX), x1 = Math.max(...allX);
  let y0 = Math.min(0, ...ys), y1 = Math.max(10, ...ys); y0 = Math.floor(y0 / 10) * 10; y1 = Math.ceil(y1 / 10) * 10;
  const X = v => m.l + (x1 === x0 ? 0.5 : (v - x0) / (x1 - x0)) * (Wd - m.l - m.r);
  const Y = v => Hd - m.b - (v - y0) / (y1 - y0) * (Hd - m.t - m.b);
  let s = `<svg viewBox="0 0 ${Wd} ${Hd}" class="lc" role="img" aria-label="Voto partita per partita"><g class="grid">`;
  for (let v = y0; v <= y1; v += 10) s += `<line x1="${m.l}" x2="${Wd - m.r}" y1="${Y(v)}" y2="${Y(v)}"/>`;
  s += `</g><g class="axis">`;
  for (let v = y0; v <= y1; v += 10) s += `<text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`;
  const step = allX.length > 20 ? 5 : allX.length > 10 ? 2 : 1;
  allX.forEach(v => { if ((v - x0) % step === 0 || v === x1) s += `<text x="${X(v)}" y="${Hd - m.b + 16}" text-anchor="middle">${v}ª</text>`; });
  s += `</g>`;
  series.forEach(se => {
    if (se.avg != null) s += `<line class="avg ${se.cls}" x1="${m.l}" x2="${Wd - m.r}" y1="${Y(se.avg)}" y2="${Y(se.avg)}"/>`;
  });
  series.forEach(se => {
    const p = se.pts.slice().sort((a, b) => a.x - b.x);
    // spezza la linea se manca una giornata
    let d = "";
    p.forEach((q, i) => { d += (i && q.x - p[i - 1].x === 1 ? "L" : "M") + X(q.x).toFixed(1) + " " + Y(q.y).toFixed(1); });
    s += `<path class="ln ${se.cls}" d="${d}"/>`;
    p.forEach(q => s += `<circle class="pt ${se.cls}" cx="${X(q.x).toFixed(1)}" cy="${Y(q.y).toFixed(1)}" r="4"><title>${esc(se.name)} · ${q.x}ª giornata · ${esc(q.lab || "")} · voto ${fmt(q.y)}</title></circle>`);
  });
  series.forEach((se, i) => {
    if (se.avg != null) s += `<text class="avgl ${se.cls}" x="${Wd - m.r}" y="${Y(se.avg) - 4 - (series.length > 1 && i ? -14 : 0)}" text-anchor="end">media ${fmt(se.avg)}</text>`;
  });
  return s + `</svg>`;
}

/* ---------- SCHEDA GIOCATORE ---------- */
function playerStats(p) {
  const sd = seasonData(), me = sd.find(r => r.p === p);
  const games = rows.filter(r => r.p === p).map(gameRow);
  return {me, games};
}
function viewPlayer(key) {
  const p = byPid.get(key);
  if (p == null) { app.innerHTML = `<div class="card empty">Giocatore non trovato in ${esc(D.name)}. <a href="${H("stagione")}">Torna alla classifica</a></div>`; return; }
  const pl = P[p], {me, games} = playerStats(p), min = getMin();
  const eligible = seasonRank(seasonData().filter(r => r.gp >= min));
  const posAll = eligible.findIndex(r => r.p === p) + 1;
  const sameRole = eligible.filter(r => pl.role && r.role === pl.role);
  const posRole = sameRole.findIndex(r => r.p === p) + 1;
  const a = age(pl.birth);
  const nat = (pl.naz || "–") + (pl.ita === 1 ? " · conta come italiano" : pl.ita === 0 ? " · conta come straniero" : "") + (pl.nv ? " · <b>da verificare</b>" : "");
  const stat = (lab, v, i) => `<div class="st"><div class="sv">${v}</div><div class="sl2">${lab}${i ? info(i) : ""}</div></div>`;
  const cw = Math.min(900, app.clientWidth - 24);
  app.innerHTML = `
  <div class="card pcard">
    <a class="back" href="javascript:history.length>1?history.back():location.hash='${H("stagione")}'">← Indietro</a>
    <div class="phead"><div class="avatar">${esc(pl.role || "–")}</div><div>
      <h2>${esc(pl.name)}</h2>
      <div class="note">${esc(pl.role ? ROLES[pl.role] : "Ruolo non disponibile")}${pl.role_src ? ` (Lega: ${esc(pl.role_src)})` : ""} · ${esc(T[pl.team].short)}${T[pl.team].group ? " · girone " + T[pl.team].group : ""}</div>
      <div class="note">Nazionalità: ${nat} · Età: ${a != null ? a + " anni" : "–"}${pl.birth ? ` (nato il ${new Date(pl.birth).toLocaleDateString("it-IT")})` : ""}${isU21(p) ? " · <b>Under 21</b>" : ""}</div>
      ${pl.nsrc ? `<div class="note">Fonti nazionalità: ${esc(pl.nsrc)} <a href="${H("come-filtri")}">(come funziona)</a></div>` : ""}
    </div></div>
    <div class="row" style="margin-top:8px"><button class="btn" id="p-cmp">Confronta con un altro giocatore</button></div>
    ${ratingBlock(p)}
    ${me ? `<div class="ranks"><div><b>${posAll ? posAll + "º" : "–"}</b><span>in classifica generale${posAll ? ` su ${eligible.length}` : ` (servono ${min} partite)`}</span></div>
      <div><b>${posRole ? posRole + "º" : "–"}</b><span>${pl.role ? (pl.role === "G" || pl.role === "AP" || pl.role === "AG" ? "tra le " : "tra i ") + ROLES_PL[pl.role] + (posRole ? ` (${sameRole.length})` : "") : "nel ruolo (non noto)"}</span></div></div>
    <p class="note">Classifiche per voto medio tra i giocatori con almeno ${min} partite (come nel filtro della classifica stagione).</p>
    <div class="stats">
      ${stat("Voto medio", fmt(me.voto), "voto")}${stat("Forma (ult. 5)", fmt(me.forma) + " " + me.trend, "medie")}
      ${stat("Lavoro sporco", fmt(me.sporco), "sporco")}${stat("TS%", fmt(me.ts) + "%", "ts")}
      ${stat("Val Lega", fmt(me.val), "val")}${stat("Voto − Val", sgn(me.dv), "val")}
      ${stat("Partite", me.gp)}${stat("Minuti", fmt(me.min))}
      ${stat("Punti", fmt(me.pts))}${stat("Rimbalzi", fmt(me.reb))}
      ${stat("Assist", fmt(me.ast))}${stat("Recuperi", fmt(me.stl))}
      ${stat("Stoppate", fmt(me.blk))}${stat("Palle perse", fmt(me.tov))}
      ${stat("+/−", sgn(me.pm))}${stat("Tiri da 2 (tot.)", `${me.sums.fgm - me.sums.t3m}/${me.sums.fga - me.sums.t3a}`)}${stat("Tiri da 3 (tot.)", `${me.sums.t3m}/${me.sums.t3a}`)}${stat("Tiri liberi (tot.)", `${me.sums.ftm}/${me.sums.fta}`)}${stat("Età", age(pl.birth) != null ? age(pl.birth) : "–")}
    </div>` : `<p class="note">Nessuna partita con almeno 5 minuti.</p>`}
  </div>
  ${scoutBlock(p)}
  <div class="card"><h2>Voto partita per partita</h2>
    <div class="legend"><span><i style="background:var(--accent)"></i>Voto</span><span><i class="dash"></i>Media stagionale</span></div>
    ${lineChart([{name:pl.name, cls:"s1", avg:me ? me.voto : null, pts:games.map(r => ({x:r.round, y:r.voto, lab:r.opp}))}], {width:cw})}</div>
  <div class="card"><h2>Tutte le partite</h2>
    <div class="tblwrap"><table id="p-tbl"></table></div></div>`;
  const st = {key:"round", dir:"desc"};
  const cols = [
    {k:"round", h:"G.", t:"Giornata", cls:"pos", f:r => r.round},
    {k:"opp", h:"Avversario", cls:"c0", f:r => `<b>${esc(r.opp)}</b><small><span class="${r.won ? "p" : "n"}">${r.won ? "V" : "P"}</span> ${r.score}</small>`},
    {k:"min", h:"Min", f:r => r.min}, {k:"pts", h:"Pt", f:r => r.pts}, {k:"reb", h:"Rb", f:r => r.reb},
    {k:"ast", h:"As", f:r => r.ast}, {k:"pm", h:"+/−", f:pmCell("pm", 0)},
    {k:"voto", h:"Voto", i:"voto", cls:"v", f:num("voto")}, {k:"val", h:"Val", i:"val", f:r => r.val},
    {k:"sporco", h:"Sporco", i:"sporco", f:num("sporco")}, {k:"ts", h:"TS%", i:"ts", f:num("ts", 0)},
  ];
  const draw = () => makeTable($("#p-tbl"), cols, st, games, {rerender:draw});
  draw();
  $("#p-cmp").onclick = () => { location.hash = H("confronta-" + pl.key); };
}

function profBars(r, opts = {}) {
  return `<div class="profs">${RT.profs.map(pf => {
    const v = r.prof[pf.k], vr = r.profRole && r.profRole[pf.k];
    return `<div class="pf"><span class="pl2">${esc(pf.label)}</span><span class="bar2"><i style="width:${Math.max(2, v)}%"></i></span>
      <span class="pv" title="percentile nel campionato${vr != null ? " / nel ruolo" : ""}">${v}${vr != null && !opts.short ? `<small> · ruolo ${vr}</small>` : ""}</span></div>`;
  }).join("")}</div>`;
}
function scoutOf(p) {
  if (!RT.scoutAll) RT.scoutAll = LNPSCOUT.describeAll(RT.list, LNPSCOUT.prepare(RT.list, {pm:D.pm_available, league:LKEY}));
  const r = rt(p); return r ? RT.scoutAll.get(r.key) : null;
}
function scoutBlock(p) {
  const s = scoutOf(p); if (!s) return "";
  return `<div class="card scout"><div class="note">Archetipo</div><div class="arch">${esc(s.arch)}</div><h2>Commento tecnico ${info("scout")}</h2>
    <div class="note">${esc(P[p].name)} · ${esc(T[P[p].team].short)} · ${esc(P[p].role ? ROLES[P[p].role] : "ruolo non noto")}</div>
    <p class="scout-t">${esc(s.text)}</p>
    <p class="note">Scritto in automatico a partire dai numeri, confrontati con i giocatori dello stesso ruolo in ${esc(D.name)}: descrive lo stile, non sostituisce la visione delle partite.</p></div>`;
}
function ratingBlock(p) {
  const r = rt(p); if (!r) return "";
  return `<div class="rblock">
    <div class="rhead"><div class="rnum t-${r.tier.key}"><b>${r.rating}</b><span>rating</span></div>
      <div><div class="rtier">${tierBadge(r.tier, r.rating)} <b>${esc(r.tier.label)}</b> ${info("rating")}</div>
      <div class="rphrase">${esc(r.phrase)}</div>
      ${r.labels.length ? `<div class="labels">${r.labels.map(l => `<span class="lab l-${l.k}" title="${esc(l.d)}">${esc(l.t)}</span>`).join("")}</div>` : ""}</div></div>
    <h3 style="margin:12px 0 4px">Profilo di gioco ${info("profili")}</h3>
    <p class="note" style="margin:0 0 6px">Percentile nel campionato (0-100) e, dopo il punto, nel suo ruolo.</p>
    ${profBars(r)}</div>`;
}

/* ---------- TOP PLAYER ---------- */
function viewTop() {
  const list = RT.list.filter(r => passes(r.p)).sort((a, b) => b.rating - a.rating || b.comp - a.comp);
  const fl = filterLabel();
  app.innerHTML = `<div class="card"><h2>Top player e fasce</h2>
    <p class="note">Giocatori divisi per fascia secondo il rating 0-100 (percentile in ${esc(D.name)}). <a href="${H("come-rating")}">Come si calcola</a></p>
    <div id="tp-filters">${filtersCard()}</div>
    <p class="note">${list.length} giocatori${fl ? " · " + esc(fl) : ""}</p></div>
    ${LNPR.TIERS.map(t => {
      const sub = list.filter(r => r.tier.key === t.key), lim = t.key === "top" || t.key === "alto" ? 40 : 15;
      return `<div class="card tiercard"><h2>${tierBadge(t)} ${esc(t.label)} <span class="note">${t.min}${t === LNPR.TIERS[0] ? "–100" : "–" + (LNPR.TIERS[LNPR.TIERS.indexOf(t) - 1].min - 1)} · ${sub.length}</span></h2>
        ${sub.length ? `<ol class="tplist">${sub.slice(0, lim).map(r => `<li><span class="rn">${r.rating}</span><div>${plink(r.p, r.name)}
          <small>${roleTag(r.role)}${esc(teamShort(r.team))}${r.gp ? ` · ${r.gp} pg · ${fmt(r.min)}' · voto ${fmt(r.voto)}` : ""}</small>
          <small class="ph">${esc(r.phrase.split(": ").slice(1).join(": "))}${r.labels.map(l => ` <span class="lab l-${l.k}">${esc(l.t)}</span>`).join("")}</small></div></li>`).join("")}</ol>
          ${sub.length > lim ? `<p class="note">… e altri ${sub.length - lim}: usa i filtri o la classifica stagione (colonna Rating).</p>` : ""}` : `<p class="note">Nessun giocatore con questi filtri.</p>`}</div>`;
    }).join("")}`;
  const onF = () => { const y = scrollY; viewTop(); scrollTo(0, y); };
  bindFilters($("#tp-filters"), k => { if (k !== "q") onF(); else { clearTimeout(viewTop.t); viewTop.t = setTimeout(() => { onF(); const q = $("[data-f=q]"); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 250); } });
}

/* ---------- CONFRONTA ---------- */
function viewCompare(arg) {
  const keys = (arg || "").split("~").filter(Boolean);
  const sd = seasonData();
  const opts = sd.slice().sort((a, b) => a.name.localeCompare(b.name, "it"));
  const label = r => `${r.name} (${r.team})`;
  const pA = byPid.get(keys[0]), pB = byPid.get(keys[1]);
  app.innerHTML = `<div class="card"><h2>Confronta due giocatori</h2>
    <p class="note">Scrivi un nome e scegli dall'elenco.</p>
    <datalist id="plist">${opts.map(r => `<option value="${esc(label(r))}"></option>`).join("")}</datalist>
    <div class="cmpsel">
      <label class="ctl grow"><i class="sw s1"></i><input list="plist" id="cA" placeholder="Primo giocatore" value="${pA != null ? esc(label(sd.find(r => r.p === pA) || {name:P[pA].name, team:teamShort(P[pA].team)})) : ""}"></label>
      <label class="ctl grow"><i class="sw s2"></i><input list="plist" id="cB" placeholder="Secondo giocatore" value="${pB != null ? esc(label(sd.find(r => r.p === pB) || {name:P[pB].name, team:teamShort(P[pB].team)})) : ""}"></label>
    </div></div><div id="cmp-out"></div>`;
  const find = v => { const r = opts.find(o => label(o) === v); return r ? P[r.p].key : null; };
  const upd = () => {
    const a = find($("#cA").value), b = find($("#cB").value);
    const h = H("confronta-" + [a || keys[0] || "", b || keys[1] || ""].join("~"));
    if ((a || b) && location.hash !== h) history.replaceState(null, "", h);
    drawCompare(a != null ? byPid.get(a) : pA, b != null ? byPid.get(b) : pB);
  };
  $("#cA").onchange = upd; $("#cB").onchange = upd;
  drawCompare(pA, pB);
}
function drawCompare(pA, pB) {
  const out = $("#cmp-out");
  if (pA == null || pB == null) { out.innerHTML = `<div class="card empty">Scegli due giocatori per vederli affiancati.</div>`; return; }
  const sd = seasonData(), a = sd.find(r => r.p === pA), b = sd.find(r => r.p === pB);
  if (!a || !b) { out.innerHTML = `<div class="card empty">Uno dei due giocatori non ha partite con almeno 5 minuti.</div>`; return; }
  const items = [
    ["Rating (0-100)", "rating", 0, true, "rating"], ["Voto medio", "voto", 1, true, "voto"], ["Forma (ult. 5)", "forma", 1, true, "medie"], ["Lavoro sporco", "sporco", 1, true, "sporco"],
    ["TS%", "ts", 1, true, "ts"], ["Val Lega", "val", 1, true, "val"], ["Voto − Val", "dv", 1, null, "val"], ["Partite", "gp", 0, true],
    ["Minuti", "min", 1, null], ["Punti", "pts", 1, true], ["Rimbalzi", "reb", 1, true], ["Rimb. offensivi", "oreb", 1, true],
    ["Rimb. difensivi", "dreb", 1, true], ["Assist", "ast", 1, true], ["Recuperi", "stl", 1, true], ["Stoppate", "blk", 1, true],
    ["Palle perse", "tov", 1, false], ["+/−", "pm", 1, true]];
  const cw = Math.min(900, app.clientWidth - 24);
  const ga = rows.filter(r => r.p === pA).map(gameRow), gb = rows.filter(r => r.p === pB).map(gameRow);
  const head = (r, cls) => `<div class="ch ${cls}"><i class="sw ${cls}"></i>${plink(r.p, r.name)}<small>${badge(r.p)}${roleTag(r.role)}${esc(r.team)}${P[r.p].birth ? " · " + age(P[r.p].birth) + " anni" : ""}</small></div>`;
  out.innerHTML = `<div class="card"><div class="cmpgrid">
      <div></div>${head(a, "s1")}${head(b, "s2")}
      ${items.map(([lab, k, d, higher, inf]) => {
        const va = a[k], vb = b[k];
        let wa = "", wb = "";
        if (higher != null && va != null && vb != null && va !== vb) { const aBetter = higher ? va > vb : va < vb; wa = aBetter ? "win" : ""; wb = aBetter ? "" : "win"; }
        const f = v => k === "pm" || k === "dv" ? sgn(v, d) : fmt(v, d) + (k === "ts" ? "%" : "");
        return `<div class="cl">${lab}${inf ? info(inf) : ""}</div><div class="cv ${wa}">${f(va)}</div><div class="cv ${wb}">${f(vb)}</div>`;
      }).join("")}
    </div><p class="note">In evidenza chi è meglio in ogni voce (per le palle perse vince chi ne perde meno). Valori medi a partita.</p></div>
    <div class="card"><h2>Voto partita per partita</h2>
      <div class="legend"><span><i class="sw s1"></i>${esc(a.name)}</span><span><i class="sw s2"></i>${esc(b.name)}</span><span><i class="dash"></i>medie</span></div>
      ${lineChart([{name:a.name, cls:"s1", avg:a.voto, pts:ga.map(r => ({x:r.round, y:r.voto, lab:r.opp}))},
                   {name:b.name, cls:"s2", avg:b.voto, pts:gb.map(r => ({x:r.round, y:r.voto, lab:r.opp}))}], {width:cw})}</div>`;
}

/* ---------- SQUADRE ---------- */
function viewTeams() {
  const sd = seasonData(), min = getMin();
  const acc = T.map(t => ({t:t.i, name:t.short, group:t.group, n:0, voto:0, sporco:0, pts:0, fga:0, fta:0, val:0, w:0, l:0}));
  for (const r of rows) { const a = acc[r.t]; a.n++; a.voto += voto(r); a.sporco += sporco(r); a.pts += r.pts; a.fga += r.fga; a.fta += r.fta; a.val += r.val; }
  G.forEach(g => { if (g.sh > g.sa) { acc[g.home].w++; acc[g.away].l++; } else { acc[g.away].w++; acc[g.home].l++; } });
  const list = acc.filter(a => !F.group || a.group === F.group).map(a => Object.assign(a, {voto:a.voto / a.n, sporco:a.sporco / a.n, val:a.val / a.n, ts:tsOf(a.pts, a.fga, a.fta)}));
  app.innerHTML = weightsCard() + `<div class="card">
    <h2>Classifica delle squadre</h2>
    ${D.groups.length ? `<div class="filters"><label class="ctl"><select id="t-group" aria-label="Girone"><option value="">Tutti i gironi</option>${D.groups.map(g => `<option value="${g}"${F.group === g ? " selected" : ""}>Girone ${g}</option>`).join("")}</select></label></div>` : ""}
    <p class="note">Voto e lavoro sporco: media di tutte le prestazioni dei giocatori della squadra (almeno 5'). TS%: sul totale dei tiri della squadra. V-P: vittorie e sconfitte.</p>
    <div class="tblwrap"><table id="t-tbl"></table></div></div>
    <div class="card"><h2>I migliori di ogni squadra</h2><p class="note">Giocatori con almeno ${min} partite (filtro della classifica stagione); per la TS% servono almeno 20 tiri.</p>
    <div class="teams" id="t-cards"></div></div>`;
  bindWeights();
  if ($("#t-group")) $("#t-group").onchange = e => { F.group = e.target.value; F.team = ""; viewTeams(); };
  const cols = [
    {k:"_pos", h:"#", cls:"pos", f:(r, i) => i + 1},
    {k:"name", h:"Squadra", cls:"c0", f:r => `<b>${tlink(r.t, r.name)}</b>${r.group ? `<small>girone ${r.group}</small>` : ""}`},
    {k:"w", h:"V-P", t:"Vittorie-sconfitte", f:r => `${r.w}-${r.l}`},
    {k:"voto", h:"Voto", i:"voto", cls:"v", f:num("voto")},
    {k:"sporco", h:"Sporco", i:"sporco", f:num("sporco")},
    {k:"ts", h:"TS%", i:"ts", f:num("ts")},
    {k:"val", h:"Val", i:"val", f:num("val")},
  ];
  const draw = () => makeTable($("#t-tbl"), cols, tState, list, {rerender:draw});
  draw();
  const elig = sd.filter(r => r.gp >= min);
  $("#t-cards").innerHTML = list.slice().sort((x, y) => x.name.localeCompare(y.name, "it")).map(tm => {
    const pl = elig.filter(r => r.t === tm.t);
    const top3 = pl.slice().sort((x, y) => y.voto - x.voto).slice(0, 3);
    const bs = pl.slice().sort((x, y) => y.sporco - x.sporco)[0];
    const bt = pl.filter(r => r.sums.fga + r.sums.fta >= 20 && r.ts != null).sort((x, y) => y.ts - x.ts)[0];
    return `<div class="tcard"><h3>${esc(tm.name)}</h3>
      <ol>${top3.map(r => `<li>${plink(r.p, r.name)} ${badge(r.p)}${roleTag(r.role)} <span class="vt">${fmt(r.voto)}</span></li>`).join("") || `<li class="note">nessuno</li>`}</ol>
      <div class="tb"><span>Lavoro sporco</span>${bs ? `${plink(bs.p, bs.name)} <b>${fmt(bs.sporco)}</b>` : "–"}</div>
      <div class="tb"><span>TS%</span>${bt ? `${plink(bt.p, bt.name)} <b>${fmt(bt.ts)}%</b>` : "–"}</div></div>`;
  }).join("");
}

/* ---------- immagine "Condividi top 5" ---------- */
async function shareTop5(kind) {
  let list, title, sub;
  const fl = filterLabel();
  if (kind === "g") {
    list = roundData(gRound).filter(r => passes(r.p, r.t)).sort((a, b) => b.voto - a.voto).slice(0, 5);
    title = `Top 5${fl ? " " + fl : ""}`; sub = `${gRound}ª giornata · ${D.name} 2026/27`;
  } else {
    list = seasonList().sort((a, b) => (mode === "p30" ? b.voto - a.voto : b.voto - a.voto)).slice(0, 5);
    title = `Top 5${fl ? " " + fl : ""}`; sub = `Stagione${mode === "p30" ? " · per 30 minuti" : ""} · ${D.name} 2026/27 · dopo ${rounds.length} giornate`;
  }
  if (!list.length) { alert("Nessun giocatore con questi filtri."); return; }
  const c = document.createElement("canvas"); c.width = c.height = 1080;
  const x = c.getContext("2d");
  // sfondo originale: blu con linee di un campo stilizzato
  const g = x.createLinearGradient(0, 0, 1080, 1080); g.addColorStop(0, "#0f2f57"); g.addColorStop(1, "#1a5fae");
  x.fillStyle = g; x.fillRect(0, 0, 1080, 1080);
  x.strokeStyle = "rgba(255,255,255,.08)"; x.lineWidth = 6;
  x.beginPath(); x.arc(1080, 1080, 420, Math.PI, 1.5 * Math.PI); x.stroke();
  x.beginPath(); x.arc(1080, 1080, 160, Math.PI, 1.5 * Math.PI); x.stroke();
  x.strokeRect(-10, -10, 1100, 1100);
  x.fillStyle = "#f47230"; x.beginPath(); x.arc(980, 120, 46, 0, 2 * Math.PI); x.fill();
  x.strokeStyle = "#13253f"; x.lineWidth = 5; x.beginPath(); x.arc(980, 120, 46, 0, 2 * Math.PI); x.moveTo(934, 120); x.lineTo(1026, 120); x.moveTo(980, 74); x.lineTo(980, 166); x.stroke();
  const font = (w, s) => `${w} ${s}px -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
  x.fillStyle = "#fff"; x.textBaseline = "alphabetic";
  x.font = font(800, 76); x.fillText(title.length > 26 ? "Top 5" : title, 70, 150);
  x.font = font(500, 34); x.fillStyle = "rgba(255,255,255,.82)"; x.fillText(sub, 72, 205);
  if (title.length > 26) { x.font = font(600, 30); x.fillText(fl, 72, 250); }
  const top = 290, h = 136;
  list.forEach((r, i) => {
    const y = top + i * h;
    x.fillStyle = i === 0 ? "rgba(255,255,255,.16)" : "rgba(255,255,255,.08)";
    roundRect(x, 60, y, 960, h - 18, 24); x.fill();
    x.fillStyle = ["#e3b341", "#c9d1d9", "#d08a4f", "#ffffff", "#ffffff"][i];
    x.beginPath(); x.arc(122, y + 59, 34, 0, 2 * Math.PI); x.fill();
    x.fillStyle = i < 3 ? "#13253f" : "#1a5fae"; x.font = font(800, 36); x.textAlign = "center"; x.fillText(String(i + 1), 122, y + 72);
    x.textAlign = "left"; x.fillStyle = "#fff"; x.font = font(700, 40);
    x.fillText(clip(x, r.name, 600), 180, y + 52);
    x.font = font(500, 27); x.fillStyle = "rgba(255,255,255,.8)";
    const stats = kind === "g" ? `${r.pts} pt · ${r.reb} rb · ${r.ast} as${r.pm ? " · " + (r.pm > 0 ? "+" : "") + r.pm : ""}`
      : `${fmt(r.pts)} pt · ${fmt(r.reb)} rb · ${fmt(r.ast)} as`;
    x.fillText(clip(x, `${r.role || "–"} · ${r.team} · ${stats}`, 640), 180, y + 94);
    x.textAlign = "right"; x.fillStyle = "#fff"; x.font = font(800, 54); x.fillText(fmt(r.voto), 990, y + 70);
    x.font = font(500, 22); x.fillStyle = "rgba(255,255,255,.7)"; x.fillText("voto", 990, y + 100); x.textAlign = "left";
  });
  x.fillStyle = "rgba(255,255,255,.75)"; x.font = font(500, 26);
  const custom = Object.keys(WDEF).some(k => W[k] !== WDEF[k]);
  x.fillText(custom ? "Voto calcolato con pesi personalizzati" : "Voto = punti + 1,5×assist + rimbalzi + 0,5×(+/−) + recuperi + stoppate − 1,5×perse", 70, 1000);
  x.fillStyle = "#fff"; x.font = font(700, 30); x.fillText(SITE_URL, 70, 1045);
  const blob = await new Promise(res => c.toBlob(res, "image/png"));
  const name = `top5-${LKEY}-${kind === "g" ? "giornata-" + gRound : "stagione"}${fl ? "-" + slug(fl) : ""}.png`;
  const file = new File([blob], name, {type:"image/png"});
  window.__lastShare = {name, size:blob.size, w:c.width, h:c.height};
  if (navigator.canShare && navigator.canShare({files:[file]})) {
    try { await navigator.share({files:[file], title, text:`${title} · ${sub}`}); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
function roundRect(x, X, Y, w, h, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); }
function clip(x, s, w) { if (x.measureText(s).width <= w) return s; while (s.length > 3 && x.measureText(s + "…").width > w) s = s.slice(0, -1); return s + "…"; }

/* ---------- COME SI CALCOLA ---------- */
function exTable(lines, total, totalLabel) {
  return `<table>${lines.map(l => `<tr><td>${l[0]}</td><td class="num">${l[1]}</td></tr>`).join("")}
    <tr class="tot"><td>${totalLabel}</td><td class="num">${total}</td></tr></table>`;
}
function viewCome() {
  const lastR = defaultRound();
  const rd = roundData(lastR).filter(r => r.pmok || !D.pm_available);
  const vEx = rd.slice().sort((a, b) => votoDef(b) - votoDef(a))[0];
  const sEx = rd.slice().sort((a, b) => sporco(b) - sporco(a))[0];
  const gameTxt = r => { const g = G[r.g]; return `${teamShort(g.home)}–${teamShort(g.away)} ${g.sh}-${g.sa}, ${g.round}ª giornata${g.group ? " girone " + g.group : ""}`; };
  const sd = seasonData(), half = minDefault();
  const tsP = sd.filter(r => r.gp >= half).sort((a, b) => b.pts - a.pts)[0];
  const tot = {pts:0, fga:0, fgm:0, fta:0, ftm:0, t3m:0, t3a:0, min:0, gp:0};
  const seq = [];
  if (tsP) rows.filter(r => r.p === tsP.p).forEach(r => { for (const k in tot) if (k !== "gp") tot[k] += r[k]; tot.gp++; seq.push(r); });
  const tsDen = 2 * (tot.fga + 0.44 * tot.fta), tsV = tot.pts / tsDen * 100, fgPct = tot.fgm / tot.fga * 100;
  const last5 = seq.slice(-5), seasonAvg = seq.reduce((s, r) => s + votoDef(r), 0) / Math.max(1, seq.length), formV = last5.reduce((s, r) => s + votoDef(r), 0) / Math.max(1, last5.length);
  const arrow = formV - seasonAvg >= 2 ? "↑" : formV - seasonAvg <= -2 ? "↓" : "=";
  const dvTop = sd.filter(r => r.gp >= half).sort((a, b) => b.dv - a.dv)[0];
  const nRole = P.filter(p => p.role).length, nBirth = P.filter(p => p.birth).length;
  const nIta = P.filter(p => p.ita === 1).length, nStr = P.filter(p => p.ita === 0).length;
  const nU21 = P.filter(p => p.birth && p.birth >= D.u21_from).length;
  const upd = D.updated ? new Date(D.updated).toLocaleString("it-IT", {timeZone:"Europe/Rome", day:"numeric", month:"long", year:"numeric", hour:"2-digit", minute:"2-digit"}) : "–";
  const missDiretta = G.filter(g => !g.pmok).length;
  const L = D.name;
  const others = Object.entries(IDX).filter(([k]) => k !== LKEY);
  const pmNote = D.pm_available ? "" : `<p class="warn"><b>In ${esc(L)} il +/− non è disponibile</b>: diretta.it non pubblica il +/− dei giocatori per questo campionato, quindi vale 0 per tutti. Il voto e il lavoro sporco si calcolano senza (il resto della formula non cambia).</p>`;

  app.innerHTML = `<div class="card doc">
    <h2>Come si calcola</h2>
    <p>Qui trovi come nascono i numeri del sito, spiegati semplici e con esempi veri presi dalle partite di ${esc(L)}.${others.length ? ` Le regole sono le stesse per ${others.map(([, v]) => esc(v.name)).join(" e ")}.` : ""}</p>
    <div class="toc">${[["voto","Voto"],["pm","+/−"],["sporco","Lavoro sporco"],["ts","TS%"],["grafico","Grafico"],["medie","Medie, per 30', forma"],["val","Valutazione Lega"],["rating","Rating e fasce"],["profili","Profili di gioco"],["scout","Commento tecnico"],["advisor","Costruisci squadra"],["campionato","Classifica e risultati"],["live","Live"],["ruoli","Ruoli"],["filtri","Italiani e Under 21"],["fonti","Fonti e aggiornamento"]].map(x => `<a href="${H("come-" + x[0])}">${x[1]}</a>`).join("")}</div>
  </div>

  <div class="card doc" id="come-voto">
    <h2>Il voto</h2>
    <p>È un punteggio unico che mette insieme quello che un giocatore fa in campo. Più è alto, meglio ha giocato.</p>
    <div class="formula-box"><b>Voto = punti + 1,5 × assist + rimbalzi + 0,5 × (+/−) + recuperi + stoppate − 1,5 × palle perse</b></div>
    <ul>
      <li><b>Punti</b>: i punti segnati.</li>
      <li><b>Assist</b>: passaggi che portano direttamente a un canestro di un compagno. Valgono 1,5 perché creano punti per la squadra.</li>
      <li><b>Rimbalzi</b>: palloni recuperati dopo un tiro sbagliato, in attacco o in difesa.</li>
      <li><b>+/−</b>: quanto è andata la squadra con lui in campo (vedi sotto). Vale la metà per non pesare troppo, perché dipende anche dai compagni.</li>
      <li><b>Recuperi</b>: palloni rubati agli avversari.</li>
      <li><b>Stoppate</b>: tiri avversari bloccati.</li>
      <li><b>Palle perse</b>: palloni regalati agli avversari. <b>Tolgono</b> punti al voto perché ogni palla persa è un'azione in cui la squadra non tira e spesso concede un contropiede. Pesano 1,5.</li>
    </ul>
    <p>I pesi (1, 1,5, 0,5…) sono quelli di partenza: puoi cambiarli con i cursori in <b>Pesi del voto</b>, nelle schede Stagione, Giornata e Squadre. Il pulsante "Ripristina" li riporta come prima. In stagione si mostra il <b>voto medio</b> a partita.</p>
    ${pmNote}
    ${vEx ? `<div class="ex"><div class="t">Esempio: ${esc(vEx.name)} (${esc(vEx.team)}) in ${esc(gameTxt(vEx))}</div>
      ${exTable([
        [`Punti: ${vEx.pts} × 1`, fmt(vEx.pts * 1)],
        [`Assist: ${vEx.ast} × 1,5`, fmt(vEx.ast * 1.5)],
        [`Rimbalzi: ${vEx.reb} × 1`, fmt(vEx.reb)],
        [`+/−: ${sgn(vEx.pm, 0)} × 0,5`, sgn(vEx.pm * 0.5)],
        [`Recuperi: ${vEx.stl} × 1`, fmt(vEx.stl)],
        [`Stoppate: ${vEx.blk} × 1`, fmt(vEx.blk)],
        [`Palle perse: ${vEx.tov} × 1,5 (si tolgono)`, "−" + fmt(vEx.tov * 1.5)]], fmt(votoDef(vEx)), "Voto")}</div>` : ""}
  </div>

  <div class="card doc" id="come-pm">
    <h2>Il +/− (più/meno)</h2>
    <p>È la <b>differenza di punteggio della squadra mentre il giocatore è in campo</b>. Se entra sul 40-40 ed esce sul 52-46, il suo +/− è +6 (la sua squadra ha fatto 12 punti e ne ha subiti 6).</p>
    ${D.pm_available ? `<p>Il boxscore della Lega non lo riporta: lo prendiamo da <b>diretta.it</b>, abbinando i giocatori per squadra e cognome. Per sicurezza controlliamo che i punti del giocatore siano uguali sui due siti: <b>se non coincidono, o se il giocatore manca su diretta.it, il +/− vale 0</b> (in ${esc(L)} succede per l'intera partita in ${missDiretta} partite su ${G.length}, e in qualche altro caso per singoli giocatori).</p>` : pmNote}
    ${vEx && D.pm_available ? `<div class="ex"><div class="t">Esempio</div>${esc(vEx.name)} ha chiuso ${esc(gameTxt(vEx))} con +/− ${sgn(vEx.pm, 0)}: con lui in campo la sua squadra ha ${vEx.pm >= 0 ? "segnato" : "subito"} ${Math.abs(vEx.pm)} punti in più ${vEx.pm >= 0 ? "di quelli subiti" : "di quelli segnati"}. Nel voto conta ${sgn(vEx.pm, 0)} × 0,5 = ${sgn(vEx.pm * 0.5)}.</div>` : ""}
  </div>

  <div class="card doc" id="come-sporco">
    <h2>Il lavoro sporco</h2>
    <p>Misura le cose che non finiscono negli highlights ma fanno vincere le partite: andare a rimbalzo, rubare palloni, stoppare, non perdere palla.</p>
    <div class="formula-box"><b>Lavoro sporco = 1,5 × rimbalzi offensivi + rimbalzi difensivi + 1,5 × recuperi + 1,5 × stoppate + 0,5 × (+/−) − palle perse</b></div>
    <ul>
      <li><b>Niente punti né assist</b>: quelli li conta già il voto. Qui vogliamo vedere chi aiuta la squadra senza segnare.</li>
      <li><b>Rimbalzi offensivi, recuperi e stoppate pesano 1,5</b>: sono più difficili e regalano alla squadra un possesso in più (o ne tolgono uno agli avversari). Il rimbalzo difensivo invece è più "normale", spesso arriva da solo.</li>
      <li>Le palle perse tolgono 1 punto.</li>
    </ul>
    ${sEx ? `<div class="ex"><div class="t">Esempio: ${esc(sEx.name)} (${esc(sEx.team)}) in ${esc(gameTxt(sEx))}</div>
      ${exTable([
        [`Rimbalzi offensivi: ${sEx.oreb} × 1,5`, fmt(sEx.oreb * 1.5)],
        [`Rimbalzi difensivi: ${sEx.dreb} × 1`, fmt(sEx.dreb)],
        [`Recuperi: ${sEx.stl} × 1,5`, fmt(sEx.stl * 1.5)],
        [`Stoppate: ${sEx.blk} × 1,5`, fmt(sEx.blk * 1.5)],
        [`+/−: ${sgn(sEx.pm, 0)} × 0,5`, sgn(sEx.pm * 0.5)],
        [`Palle perse: ${sEx.tov} (si tolgono)`, "−" + fmt(sEx.tov)]], fmt(sporco(sEx)), "Lavoro sporco")}</div>` : ""}
  </div>

  <div class="card doc" id="come-ts">
    <h2>TS% (true shooting, "tiro reale")</h2>
    <p>Dice quanto è efficiente un giocatore al tiro, tenendo conto di tutto: tiri da 2, da 3 e tiri liberi.</p>
    <div class="formula-box"><b>TS% = punti ÷ (2 × (tiri dal campo tentati + 0,44 × liberi tentati))</b></div>
    <ul>
      <li><b>Perché è più giusta della percentuale normale</b>: la percentuale dal campo conta un canestro da 3 come uno da 2 e ignora i liberi. La TS% invece premia chi segna da 3 e chi si guadagna i liberi.</li>
      <li><b>Lo 0,44</b> serve a contare i liberi come "mezzi tiri": non tutti i liberi nascono da un fallo su tiro (ci sono i "2+1", i tecnici…), e in media 0,44 liberi tentati valgono un possesso.</li>
      <li><b>Come leggerla</b>:</li>
    </ul>
    <div class="scale"><span style="background:rgba(236,70,71,.16)">sotto 50%<br>bassa</span><span style="background:var(--line2)">50–55%<br>nella media</span><span style="background:rgba(0,138,23,.13)">sopra 55%<br>buona</span><span style="background:rgba(0,138,23,.26)">sopra 60%<br>ottima</span></div>
    <p>In <b>stagione</b> si calcola sul <b>totale dei tiri</b> di tutte le partite (non facendo la media delle percentuali di ogni partita), così una partita con 1 tiro su 1 non pesa come una con 20 tiri.</p>
    ${tsP ? `<div class="ex"><div class="t">Esempio: ${esc(tsP.name)} (${esc(tsP.team)}), stagione (${tot.gp} partite)</div>
      ${exTable([
        ["Punti totali", tot.pts],
        [`Tiri dal campo tentati (da 2 e da 3)`, tot.fga],
        [`Liberi tentati: ${tot.fta} × 0,44`, fmt(tot.fta * 0.44, 2)],
        [`2 × (${tot.fga} + ${fmt(tot.fta * 0.44, 2)})`, fmt(tsDen, 2)],
        [`${tot.pts} ÷ ${fmt(tsDen, 2)}`, fmt(tot.pts / tsDen, 3)]], fmt(tsV) + "%", "TS%")}
      <p class="note">Per confronto, la sua percentuale dal campo "normale" è ${tot.fgm}/${tot.fga} = ${fmt(fgPct)}%: la TS% è ${tsV > fgPct ? "più alta" : "diversa"} perché conta i ${tot.t3m} canestri da 3 e i ${tot.ftm} liberi segnati.</p></div>` : ""}
  </div>

  <div class="card doc" id="come-grafico">
    <h2>Il grafico lavoro sporco / TS%</h2>
    <p>Ogni pallino è un giocatore. Più è <b>a destra</b>, meglio tira (TS% alta). Più è <b>in alto</b>, più lavoro sporco fa.</p>
    <p>La <b>zona azzurra</b> in alto a destra raccoglie chi fa tutte e due le cose: lavora sporco <i>e</i> tira bene. Sono i pallini blu e l'elenco sotto il grafico. Le soglie partono da 10 di lavoro sporco e 55% di TS% e si spostano con i cursori sopra il grafico.</p>
    <p>Tocca un pallino per vedere di chi è. In stagione si usano le medie a partita e la TS% sul totale dei tiri. Chi non ha mai tirato non compare.</p>
  </div>

  <div class="card doc" id="come-medie">
    <h2>Medie, per 30 minuti, forma e filtri</h2>
    <ul>
      <li><b>Valori medi</b>: in stagione ogni numero è la media a partita (totale diviso partite giocate).</li>
      <li><b>Per 30 minuti</b> (interruttore nella classifica stagione): rapporta le statistiche a 30 minuti giocati, per confrontare chi gioca tanto con chi gioca poco. Formula: totale ÷ minuti totali × 30. Per non premiare chi gioca 2 minuti e segna 3 punti, in questa vista compaiono solo i giocatori con <b>almeno 10 minuti di media</b>.
        ${tsP ? `<div class="ex"><div class="t">Esempio: ${esc(tsP.name)}</div>${tot.pts} punti in ${tot.min} minuti → ${tot.pts} ÷ ${tot.min} × 30 = <b>${fmt(tot.pts / tot.min * 30)} punti per 30 minuti</b> (la sua media a partita è ${fmt(tot.pts / tot.gp)} in ${fmt(tot.min / tot.gp)} minuti).</div>` : ""}</li>
      <li><b>Forma recente</b> (colonna "Forma"): voto medio delle ultime 5 partite giocate. La freccia ↑ indica almeno 2 punti sopra la sua media stagionale, ↓ almeno 2 sotto, = in linea.
        ${last5.length ? `<div class="ex"><div class="t">Esempio: ${esc(tsP.name)}</div>Ultime 5: ${last5.map(r => fmt(votoDef(r))).join(" · ")} → media <b>${fmt(formV)}</b>; media stagionale ${fmt(seasonAvg)}; differenza ${sgn(formV - seasonAvg)} → <b>${arrow}</b></div>` : ""}</li>
      <li><b>Filtro partite minime</b>: in classifica stagione puoi nascondere chi ha giocato poche partite, così una sola grande serata non basta per finire in cima. Di partenza è metà delle giornate giocate. Lo stesso filtro vale per il quintetto ideale della stagione, le schede giocatore e la vista squadre.</li>
      <li><b>Meno di 5 minuti</b>: le partite in cui un giocatore è rimasto in campo meno di 5 minuti non contano, né in giornata né in stagione (non contano nemmeno come partita giocata).</li>
      <li><b>Quintetto ideale</b>: il miglior voto per ognuno dei 5 ruoli (in stagione il miglior voto medio). Rispetta i filtri attivi.</li>
    </ul>
  </div>

  <div class="card doc" id="come-val">
    <h2>Valutazione ufficiale della Lega (Val)</h2>
    <p>È il numero che la Lega pubblica in ogni boxscore: <b>è quella ufficiale</b>, non ricalcolata da noi (abbiamo controllato che torni con la formula in tutte le partite). Si calcola così:</p>
    <div class="formula-box"><b>Val = punti + rimbalzi + assist + recuperi + stoppate + falli subiti − tiri sbagliati (da 2, da 3, liberi) − palle perse − falli commessi − stoppate subite</b></div>
    <p><b>Differenze con il nostro voto</b>: la Val toglie un punto per ogni tiro sbagliato, quindi punisce chi tira tanto e male; conta i falli; non usa il +/−; dà a tutte le voci lo stesso peso. Il nostro voto invece premia di più gli assist, penalizza di più le palle perse, usa il +/− e non guarda i tiri sbagliati (l'efficienza al tiro la misura la TS%).</p>
    <p>La colonna <b>Voto − Val</b> fa vedere chi il nostro sistema premia di più (valori positivi) o di meno (negativi) rispetto alla valutazione classica.${dvTop ? ` Per esempio ${esc(dvTop.name)} ha voto medio ${fmt(dvTop.voto)} e Val media ${fmt(dvTop.val)}: Voto − Val = ${sgn(dvTop.dv)}.` : ""}</p>
    ${vEx ? `<div class="ex"><div class="t">Esempio: ${esc(vEx.name)} in ${esc(gameTxt(vEx))}</div>
      ${exTable([
        [`Punti`, vEx.pts], [`Rimbalzi`, "+" + vEx.reb], [`Assist`, "+" + vEx.ast], [`Recuperi`, "+" + vEx.stl], [`Stoppate`, "+" + vEx.blk],
        [`Falli subiti`, "+" + vEx.fd],
        [`Tiri sbagliati: da 2 ${vEx.t2a - vEx.t2m}, da 3 ${vEx.t3a - vEx.t3m}, liberi ${vEx.fta - vEx.ftm}`, "−" + vEx.miss],
        [`Palle perse`, "−" + vEx.tov], [`Falli commessi`, "−" + vEx.pf], [`Stoppate subite`, "−" + vEx.blka]],
        vEx.pts + vEx.reb + vEx.ast + vEx.stl + vEx.blk + vEx.fd - vEx.miss - vEx.tov - vEx.pf - vEx.blka, "Val calcolata")}
      <p class="note">Val pubblicata dalla Lega: <b>${vEx.val}</b>. Il nostro voto per la stessa partita: ${fmt(votoDef(vEx))}, quindi Voto − Val = ${sgn(votoDef(vEx) - vEx.val)}.</p></div>` : ""}
  </div>

${comeRating()}${comeScout()}${comeAdvisor()}${comeCampionato()}${comeLive()}
  <div class="card doc" id="come-ruoli">
    <h2>Ruoli e sigle</h2>
    <div class="roles"><b>PM</b><span>Playmaker</span><b>G</b><span>Guardia</span><b>AP</b><span>Ala piccola</span><b>AG</b><span>Ala grande</span><b>C</b><span>Centro</span></div>
    <p>La Lega indica i ruoli in un altro modo, a volte doppio. Li traduciamo così: Play → <b>PM</b>; Play/Guardia e Guardia → <b>G</b>; Guardia/Ala → <b>AP</b>; Ala/Centro → <b>AG</b>; Centro → <b>C</b>. Quando la Lega scrive solo "Ala", usiamo l'altezza: <b>sotto i 203 cm AP</b>, da 203 cm in su <b>AG</b>. Se la Lega non ha il ruolo lo prendiamo da diretta.it. Dove non c'è da nessuna parte compare "–".</p>
    <p class="note">${esc(L)}: ruolo disponibile per ${nRole} giocatori su ${P.length}.</p>
  </div>

  <div class="card doc" id="come-filtri">
    <h2>Italiani, stranieri e Under 21</h2>
    <p><b>Italiani / Stranieri</b> segue la regola della Lega: è italiano chi è formato in Italia o ha il passaporto italiano. Per ogni giocatore teniamo <b>due dati distinti</b>:</p>
    <ul>
      <li><b>Nazionalità</b>: il paese del giocatore (di nascita o della nazionale), confrontando la scheda giocatore e la rosa della squadra sul sito della Lega${LKEY === "a2" ? " con la bandiera di diretta.it (rosa della squadra o statistiche delle partite)" : " (diretta.it non copre la Serie B)"}.</li>
      <li><b>Italiano ai fini del campionato</b> (sì/no): solo se una fonte lo dice. La Lega non pubblica la distinzione "formati / non formati"; nelle rose indica la <b>nazionalità sportiva</b> ("Naz. Sport"), cioè come è tesserato: se è solo "ITA" lo consideriamo italiano, se è solo un paese straniero lo consideriamo straniero.</li>
    </ul>
    <p>Il filtro usa il secondo dato quando c'è, altrimenti la nazionalità. Quando la Lega indica una <b>doppia nazionalità con ITA</b> (per esempio "ITA/USA"), il giocatore ha probabilmente il passaporto italiano, ma nessuna fonte dice se per il campionato conta come italiano: lo segniamo <b>da verificare</b> e usiamo la nazionalità indicata dall'altra fonte (per esempio "USA" su diretta.it → straniero). Se le fonti non sono d'accordo, o non c'è una seconda fonte, il giocatore è "da verificare" e, se nemmeno la nazionalità è certa, non compare né tra gli italiani né tra gli stranieri (compare solo con "Italiani e stranieri"). L'elenco con cosa dice ogni fonte è nel file <a href="https://github.com/mattiacremascoli99-app/serie-a2-top/blob/main/data/${esc(LKEY)}/nazionalita_da_verificare.txt" rel="noopener">nazionalita_da_verificare.txt</a>; nella scheda di ogni giocatore trovi le fonti.</p>
    <p><b>Under 21</b>: per la stagione 2026/27 sono i nati <b>dal 1° gennaio 2006</b> in poi. Il regolamento 2026/27 non è pubblicato sul sito della Lega, ma la regola del premio "Miglior Under 21" LNP avanza di un anno ogni stagione (2003 nel 2023/24, 2004 nel 2024/25, 2005 nel 2025/26), quindi per il 2026/27 vale il 2006.</p>
    <p class="note">${esc(L)}: ${nIta} italiani, ${nStr} stranieri, ${P.length - nIta - nStr} non classificati; ${P.filter(p => p.nv).length} da verificare; ${nU21} Under 21 (data di nascita nota per ${nBirth} giocatori su ${P.length}).</p>
  </div>

  <div class="card doc" id="come-fonti">
    <h2>Fonti e aggiornamento</h2>
    <ul>
      <li><b>Lega Nazionale Pallacanestro</b> (legapallacanestro.com): calendario, boxscore di ogni partita (punti, minuti, tiri, rimbalzi, assist, recuperi, palle perse, stoppate, falli, valutazione), rose delle squadre e schede giocatore (ruolo, data di nascita, nazionalità).</li>
      <li><b>diretta.it</b>: +/− di ogni giocatore${D.pm_available ? "" : " (non disponibile per " + esc(L) + ")"}; ruolo, nazionalità e data di nascita solo quando la Lega non li ha.</li>
    </ul>
    <p>Il sito si aggiorna da solo <b>ogni lunedì alle 9:30</b>. Ultimo aggiornamento di ${esc(L)}: <b>${esc(upd)}</b>.</p>
    <p>Controlliamo ogni volta che i numeri tornino (somma dei punti uguale al risultato, tiri, rimbalzi, numero di partite per giornata, nessuna partita doppia). Le anomalie sono nel file <a href="https://github.com/mattiacremascoli99-app/serie-a2-top/blob/main/data/${esc(LKEY)}/anomalie.txt" rel="noopener">anomalie.txt</a>.</p>
    <p>L'immagine "Condividi top 5" usa solo grafica originale del sito, senza loghi di squadre o della Lega.</p>
  </div>`;
}

function comeRating() {
  const R = RT, Lr = R.list, T0 = LNPR.TIERS, rw = LNPR.RW, pc = x => Math.round(x * 100) + "%";
  const ex = Lr.slice().filter(r => r.gp >= minDefault()).sort((a, b) => Math.abs(a.rating - 80) - Math.abs(b.rating - 80))[0];
  const few = Lr.slice().filter(r => r.gp <= 3 && r.voto > 0).sort((a, b) => b.voto - a.voto)[0];
  const cnt = T0.map(t => `${t.label}: <b>${Lr.filter(r => r.tier.key === t.key).length}</b>`).join(" · ");
  const zrow = (lab, k, w) => { const z = (ex.s[k] - R.Z[k].m) / R.Z[k].sd; return [`${lab}: ${fmt(ex[k === "forma" ? "forma" : k] ?? ex.s[k])}${k === "ts" ? "%" : ""} → stima prudente ${fmt(ex.s[k])} → ${sgn(z, 2)} deviazioni × ${fmt(w, 2)}`, sgn(z * w, 2)]; };
  return `<div class="card doc" id="come-rating">
    <h2>Rating (0-100) e fasce</h2>
    <p>Il rating riassume in un numero quanto vale un giocatore <b>rispetto agli altri del suo campionato</b>: 90 vuol dire che è meglio del 90% dei giocatori di ${esc(D.name)}. Usa i pesi di partenza del voto, quindi non cambia se sposti i cursori.</p>
    <div class="formula-box"><b>Indice = ${pc(rw.voto)} voto medio + ${pc(rw.val)} valutazione Lega + ${pc(rw.ts)} TS% + ${pc(rw.sporco)} lavoro sporco + ${pc(rw.forma)} forma recente + ${pc(rw.min)} minuti</b></div>
    <ul>
      <li>Ogni voce è misurata in "deviazioni dalla media" dei giocatori regolari del campionato (almeno 3 partite e 10 minuti di media), così voci con scale diverse si possono sommare.</li>
      <li><b>Stima prudente</b>: chi ha giocato poco viene avvicinato a un valore basso (il 25° percentile dei regolari), non alla media. Il peso dei suoi numeri cresce con i minuti: con ${LNPR.PRIOR_GAMES} "partite piene" da 25' i suoi numeri pesano metà, con 14 partite da 30' circa l'80%. Per la TS% si aggiungono ${LNPR.PRIOR_SHOTS} tiri "medi-bassi". Così 3 belle partite non bastano per diventare top player.${few ? ` Esempio: ${esc(few.name)} ha ${fmt(few.voto)} di voto medio in ${few.gp} partite, ma il rating è ${few.rating}.` : ""}</li>
      <li>La <b>forma</b> (ultime 5 partite) pesa poco ed è anch'essa avvicinata al voto stagionale.</li>
      <li>L'indice si trasforma in <b>percentile</b>: il rating è la percentuale di giocatori del campionato con indice più basso.</li>
    </ul>
    ${ex ? `<div class="ex"><div class="t">Esempio: ${esc(ex.name)} (${esc(teamShort(ex.team))}), ${ex.gp} partite, ${fmt(ex.min)} minuti di media</div>
      ${exTable([zrow("Voto medio", "voto", rw.voto), zrow("Val", "val", rw.val), zrow("TS%", "ts", rw.ts), zrow("Lavoro sporco", "sporco", rw.sporco), zrow("Forma", "forma", rw.forma), zrow("Minuti", "min", rw.min)], sgn(ex.comp, 2), "Indice")}
      <p class="note">Peso dei suoi numeri rispetto alla stima prudente: ${Math.round(ex.w * 100)}%. Con indice ${sgn(ex.comp, 2)} è sopra il ${ex.rating}% dei giocatori → <b>rating ${ex.rating}</b>, fascia <b>${esc(ex.tier.label)}</b>.</p></div>` : ""}
    <h3>Le fasce</h3>
    <div class="roles">${T0.map((t, i) => `${tierBadge(t)}<span>${esc(t.label)}: rating ${i ? `${t.min}–${T0[i - 1].min - 1}` : `≥ ${t.min}`}</span>`).join("")}</div>
    <p class="note">${esc(D.name)}: ${cnt}.</p>
    <h3>Etichette automatiche</h3>
    <ul><li><b>In crescita</b>: forma (ultime 5) sopra la media stagionale di almeno 5 punti di voto (o del 35%), con almeno 6 partite.</li>
      <li><b>Sottovalutato</b>: rating almeno 70 ma meno di 20 minuti di media: rende molto nel tempo che ha.</li>
      <li><b>Solo punti</b>: tra il 25% che segna di più, ma con TS% sotto il 50% e lavoro sporco nella metà bassa.</li></ul>
  </div>
  <div class="card doc" id="come-profili">
    <h2>Profili di gioco</h2>
    <p>Dicono <b>che tipo di giocatore</b> è. Ogni profilo è un punteggio da 0 a 100 in percentile: rispetto a tutto il campionato e rispetto ai giocatori del suo ruolo. Si usano gli stessi valori "prudenti" del rating.</p>
    <ul>
      <li><b>Realizzatore efficiente</b>: 55% punti a partita + 45% TS%.</li>
      <li><b>Creatore di gioco</b>: 60% assist + 40% rapporto assist/palle perse.</li>
      <li><b>Lavoratore sporco</b>: il lavoro sporco medio.</li>
      <li><b>Rimbalzista / protettore del ferro</b>: 40% rimbalzi + 30% rimbalzi offensivi + 30% stoppate.</li>
      <li><b>Difensore sulle linee di passaggio</b>: recuperi.</li>
      <li><b>Tiratore da tre</b>: 50% percentuale da tre (prudente: ${LNPR.PRIOR_3PA} tiri "medi-bassi" aggiunti) + 50% tiri da tre a partita.</li>
      <li><b>Uomo squadra</b>: +/− medio${D.pm_available ? "" : " (non disponibile in " + esc(D.name) + ": manca il +/−)"}.</li>
    </ul>
    <p>La <b>frase</b> nella scheda del giocatore nasce dai profili: il profilo più alto (se almeno 70) dà il "tipo", il secondo (se almeno 60) il "sopra la media anche…".</p>
  </div>`;
}

function comeScout() {
  const names = [...new Set(LNPSCOUT.ARCH.map(a => a.name))];
  return `<div class="card doc" id="come-scout">
    <h2>Commento tecnico e archetipi</h2>
    <p>Il commento nella scheda giocatore descrive <b>che tipo di giocatore è</b>, a parole. Si costruisce dai numeri, ma ogni numero è prima trasformato in un confronto con i giocatori dello <b>stesso ruolo nello stesso campionato</b> (con almeno 3 partite e 10 minuti di media), usando valori per 30 minuti o rapporti, così chi gioca poco non è penalizzato.</p>
    <ul>
      <li><b>Cosa si guarda</b>: quota di tiri da tre sul totale e percentuale, liberi tentati rispetto ai tiri (chi attacca il ferro), percentuale da due, assist e rapporto assist/perse, punti e volume di tiri, rimbalzi (soprattutto offensivi), stoppate, recuperi, lavoro sporco, +/− (solo Serie A2), minuti, regolarità del voto e forma recente.</li>
      <li><b>Archetipo</b>: ogni archetipo ha una condizione (per esempio "tanti tiri da tre e buona percentuale" per il tiratore) e vince quello che il giocatore soddisfa di più, tra quelli adatti al suo ruolo. Se nessuno è netto, le soglie si allentano un po'; altrimenti resta "giocatore di rotazione".</li>
      <li><b>Il testo</b>: una frase sull'archetipo, i tratti più marcati, cosa gli manca, la continuità o il momento, e dove rende meglio. Le frasi sono scritte a mano in più versioni: due giocatori simili non hanno mai lo stesso testo.</li>
      <li><b>Limiti</b>: i numeri non dicono nulla su difesa sull'uomo, atletismo, carattere o meccanica di tiro, e il commento non ne parla. Con meno di 5 partite o 100 minuti chiude con "profilo da confermare"; in Serie B ricorda che va verificato contro avversari di livello superiore.</li>
    </ul>
    <p class="note">Archetipi (${names.length}): ${names.map(esc).join(", ")}.</p></div>`;
}
function comeAdvisor() {
  return `<div class="card doc" id="come-advisor">
    <h2>Costruisci squadra (advisor)</h2>
    <p>Un aiuto "da direttore sportivo" basato <b>solo sulle statistiche</b>: non conosce stipendi, contratti né disponibilità.</p>
    <ul>
      <li><b>Roster</b>: 10 giocatori, 2 per ruolo (PM, G, AP, AG, C). Puoi partire da una squadra di A2 o B (i 10 con più minuti tra chi ha giocato nelle sue ultime 5 partite) o da zero.</li>
      <li><b>Punteggio di squadra per profilo</b>: la media dei profili dei giocatori pesata come una rotazione: ordinati per rating, i primi 5 contano 1, gli altri 0,7, 0,5, 0,4, 0,25 e 0,15 (un posto vuoto vale 0). Si confronta con la media delle squadre del campionato e con le prime 4 per percentuale di vittorie, calcolate allo stesso modo sui loro roster attuali (chi ha giocato nelle ultime 5 partite, con almeno 3 presenze).</li>
      <li><b>Lacune e punti di forza</b>: un profilo è una lacuna se la squadra è almeno 3 punti sotto la media del campionato, un punto di forza se è almeno 3 punti sopra le prime 4.</li>
      <li><b>Suggerimenti</b>: per ogni lacuna, i 5 giocatori di A2 e B che rispettano vincoli e filtri e che alzano di più quel profilo (conta anche quanto migliorano gli altri profili, un po' il rating, e c'è una penalità se il loro ruolo è già pieno). Non sono suggeriti i giocatori con nazionalità "da verificare".</li>
      <li><b>Giocatori di Serie B per la A2</b>: i loro profili e il rating contano l'85%, perché i numeri sono ottenuti contro avversari più deboli. È una stima prudente, non una misura.</li>
      <li><b>Completa la squadra</b>: riempie i posti liberi uno alla volta, scegliendo per il ruolo più scoperto il giocatore che alza di più la somma dei profili della squadra (con un piccolo peso al rating), rispettando stranieri, Under 21 e limite di top player.</li>
      <li><b>Vincoli</b>: il regolamento LNP 2026/27 con il numero di stranieri e gli obblighi sugli Under non è pubblicato online (i giornali parlano di 8 italiani a referto in A2). I valori di partenza sono 3 stranieri (nelle squadre reali di A2 i giocatori con nazionalità non italiana sono di solito 2-3, perché chi è formato in Italia conta come italiano anche se nato all'estero), almeno 1 Under 21, 10 minuti e 5 partite: puoi cambiarli. "Straniero" segue la regola della scheda <a href="${H("come-filtri")}">Italiani e Under 21</a>.</li>
      <li><b>Salvataggio</b>: le squadre si salvano solo nel tuo telefono (memoria del browser); il link condivisibile contiene l'elenco dei giocatori.</li>
    </ul></div>`;
}

/* ---------- CAMPIONATO: classifica, risultati, tabellini, pagina squadra ---------- */
// Zone di classifica 2026/27 (un solo punto da cambiare). Fonti in "Come si calcola".
const ZONES = {
  a2: [{from:1, to:1, k:"promo", l:"Promozione diretta"}, {from:2, to:7, k:"po", l:"Playoff"},
       {from:8, to:13, k:"pi", l:"Play-in"}, {from:16, to:19, k:"pout", l:"Playout"}, {from:20, to:20, k:"retro", l:"Retrocessione diretta"}],
  b:  [{from:1, to:6, k:"po", l:"Playoff"}, {from:7, to:12, k:"pi", l:"Play-in"},
       {from:14, to:17, k:"pout", l:"Playout"}, {from:18, to:18, k:"retro", l:"Retrocessione diretta"}],
};
const zoneOf = pos => (ZONES[LKEY] || []).find(z => pos >= z.from && pos <= z.to);
const dkey = d => { const m = String(d || "").match(/(\d+)\/(\d+)\/(\d+)/); return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : ""; };
const dshort = d => { const k = dkey(d); if (!k) return d || ""; const x = new Date(k + "T12:00"); return x.toLocaleDateString("it-IT", {weekday:"short", day:"numeric", month:"short"}); };
const teamHref = t => H("squadra-" + slug(T[t].short));
const tlink = (t, txt) => `<a class="pl" href="${teamHref(t)}">${esc(txt == null ? T[t].short : txt)}</a>`;
const gameHref = gi => H("partita-" + G[gi].id);
const perLabel = i => i < 4 ? (i + 1) + "º" : "S" + (i - 3);
let campSub = "cl", campRound = null, campGroup = null;

function teamRecords() {
  const rec = T.map(t => ({t:t.i, seq:[], wh:0, lh:0, wa:0, la:0, pf:0, pa:0}));
  G.map((g, i) => [g, i]).sort((a, b) => dkey(a[0].date).localeCompare(dkey(b[0].date)) || a[0].round - b[0].round).forEach(([g, gi]) => {
    const hw = g.sh > g.sa;
    rec[g.home].seq.push({gi, w:hw, home:true}); rec[g.away].seq.push({gi, w:!hw, home:false});
    if (hw) { rec[g.home].wh++; rec[g.away].la++; } else { rec[g.home].lh++; rec[g.away].wa++; }
    rec[g.home].pf += g.sh; rec[g.home].pa += g.sa; rec[g.away].pf += g.sa; rec[g.away].pa += g.sh;
  });
  for (const r of rec) {
    r.w = r.seq.filter(x => x.w).length; r.l = r.seq.length - r.w; r.last5 = r.seq.slice(-5);
    let n = 0; const last = r.seq[r.seq.length - 1];
    for (let i = r.seq.length - 1; i >= 0 && last && r.seq[i].w === last.w; i--) n++;
    r.streak = last ? (last.w ? "V" : "P") + n : "–";
  }
  return rec;
}
function standingsFor(grp) {
  const rec = teamRecords(), off = D.standings && D.standings[grp || "_"];
  const mism = [];
  let list;
  if (off && off.length) {
    list = off.map(o => { const r = o.t != null ? rec[o.t] : null;
      if (r && (r.w !== o.w || r.l !== o.l || r.pf !== o.pf || r.pa !== o.pa)) mism.push(`${T[o.t].short}: Lega ${o.w}-${o.l} (${o.pf}-${o.pa}), risultati ${r.w}-${r.l} (${r.pf}-${r.pa})`);
      return Object.assign({}, o, {r}); });
  } else {   // senza classifica ufficiale: calcolata dai risultati
    list = rec.filter(r => !grp || T[r.t].group === grp).map(r => ({t:r.t, g:r.seq.length, w:r.w, l:r.l, pf:r.pf, pa:r.pa, pts:2 * r.w, wh:r.wh, lh:r.lh, wa:r.wa, la:r.la, r}))
      .sort((a, b) => b.pts - a.pts || (b.pf - b.pa) - (a.pf - a.pa)).map((x, i) => Object.assign(x, {pos:i + 1}));
  }
  return {list, mism, official:!!(off && off.length), round:(D.standings_round || {})[grp || "_"]};
}
function last5Cell(r) {
  return `<span class="l5">${r.last5.map(x => `<a href="${gameHref(x.gi)}" class="${x.w ? "w" : "l"}" title="${esc(T[G[x.gi].home].short)} ${G[x.gi].sh}-${G[x.gi].sa} ${esc(T[G[x.gi].away].short)}">${x.w ? "V" : "P"}</a>`).join("")}</span>`;
}
function campSwitch() {
  return `<div class="seg" role="tablist">${[["cl","Classifica","campionato"],["ri","Risultati e calendario","calendario"]].map(([k, l, h]) =>
    `<a role="tab" aria-selected="${campSub === k}" href="${H(h)}">${l}</a>`).join("")}</div>`;
}
function groupSel(id) {
  if (!D.groups.length) return "";
  if (!campGroup || !D.groups.includes(campGroup)) campGroup = D.groups[0];
  return `<label class="ctl"><select id="${id}" aria-label="Girone">${D.groups.map(g => `<option value="${g}"${campGroup === g ? " selected" : ""}>Girone ${g}</option>`).join("")}</select></label>`;
}
function viewCamp() {
  if (campSub === "ri") return viewResults();
  const grp = D.groups.length ? (campGroup && D.groups.includes(campGroup) ? campGroup : (campGroup = D.groups[0])) : null;
  const S = standingsFor(grp), zones = ZONES[LKEY] || [];
  app.innerHTML = campSwitch() + `<div class="card"><div class="row between"><h2>Classifica${grp ? " · girone " + grp : ""}</h2>${groupSel("c-group")}</div>
    <p class="note">${S.official ? `Classifica ufficiale della Lega${S.round ? ` dopo la ${S.round}ª giornata` : ""}` : "Classifica calcolata dai risultati"}. Ultime 5, serie e casa/fuori sono calcolate dai risultati.
    ${S.official ? (S.mism.length ? `<b>Non coincide con i risultati per:</b> ${esc(S.mism.join("; "))}.` : "Controllata con i risultati: coincide.") : ""}</p>
    <div class="tblwrap full"><table class="stand"><thead><tr><th class="pos">#</th><th class="c0">Squadra</th><th title="Punti">Pt</th><th title="Partite giocate">G</th><th title="Vinte">V</th><th title="Perse">P</th>
      <th title="Punti fatti">PF</th><th title="Punti subiti">PS</th><th title="Differenza">Diff</th><th>Ultime 5</th><th title="Serie in corso">Serie</th><th title="In casa (V-P)">Casa</th><th title="Fuori casa (V-P)">Fuori</th></tr></thead><tbody>
    ${S.list.map(o => { const z = zoneOf(o.pos), r = o.r || {last5:[], streak:"–"};
      return `<tr class="${z ? "z-" + z.k : ""}"><td class="pos">${o.pos}</td>
        <td class="c0">${o.t != null ? tlink(o.t) : esc(o.team)}</td><td class="v">${o.pts}</td><td>${o.g}</td><td>${o.w}</td><td>${o.l}</td>
        <td>${o.pf}</td><td>${o.pa}</td><td class="${o.pf - o.pa > 0 ? "p" : o.pf - o.pa < 0 ? "n" : ""}">${o.pf - o.pa > 0 ? "+" : ""}${o.pf - o.pa}</td>
        <td>${last5Cell(r)}</td><td><span class="${r.streak[0] === "V" ? "p" : "n"}">${r.streak}</span></td><td>${o.wh}-${o.lh}</td><td>${o.wa}-${o.la}</td></tr>`; }).join("")}
    </tbody></table></div>
    ${zones.length ? `<div class="zleg">${zones.map(z => `<span class="z-${z.k}"><i></i>${z.from === z.to ? z.from + "ª" : z.from + "ª-" + z.to + "ª"} ${esc(z.l)}</span>`).join("")}</div>
      <p class="note">Zone secondo la formula 2026/27 riportata dalla stampa (la Lega non pubblica ancora il regolamento): <a href="${H("come-campionato")}">dettagli e fonti</a>.</p>` : ""}
  </div>`;
  if ($("#c-group")) $("#c-group").onchange = e => { campGroup = e.target.value; viewCamp(); };
}
function upcomingRows() {
  return (D.upcoming || []).map(u => ({round:u[0], date:u[1], time:u[2], home:u[3], away:u[4], status:u[5], group:u[6], arena:u[7], sh:u[8], sa:u[9], id:u[10]}));
}
function resultsRounds() {
  const up = upcomingRows(), all = [...new Set(G.map(g => g.round).concat(up.map(u => u.round)))].sort((a, b) => a - b);
  return {up, all};
}
function campDefaultRound(up) {
  const grpOk = x => !campGroup || !D.groups.length || x.group === campGroup;
  const nxt = up.filter(grpOk).sort((a, b) => (dkey(a.date) + (a.time || "")).localeCompare(dkey(b.date) + (b.time || "")))[0];
  const lastPlayed = Math.max(0, ...G.filter(grpOk).map(g => g.round));
  if (nxt && G.some(g => grpOk(g) && g.round === nxt.round)) return nxt.round;
  return lastPlayed || (nxt ? nxt.round : 1);
}
const teamName = t => typeof t === "number" ? T[t].short : String(t);
function viewResults() {
  if (D.groups.length && (!campGroup || !D.groups.includes(campGroup))) campGroup = D.groups[0];
  const {up, all} = resultsRounds();
  if (campRound == null || !all.includes(campRound)) campRound = campDefaultRound(up);
  const grpOk = x => !D.groups.length || x.group === campGroup;
  const played = G.map((g, gi) => [g, gi]).filter(([g]) => g.round === campRound && grpOk(g));
  const fut = up.filter(u => u.round === campRound && grpOk(u));
  const items = played.map(([g, gi]) => ({k:dkey(g.date) + (g.time || ""), html:resultCard(g, gi)}))
    .concat(fut.map(u => ({k:dkey(u.date) + (u.time || ""), html:futureCard(u)}))).sort((a, b) => a.k.localeCompare(b.k));
  app.innerHTML = campSwitch() + `<div class="card"><div class="row between"><h2>Risultati e calendario</h2>
      <div class="row">${groupSel("r-group")}<label class="ctl"><select id="r-round" aria-label="Giornata">${all.map(r => `<option value="${r}"${r === campRound ? " selected" : ""}>${r}ª giornata</option>`).join("")}</select></label></div></div>
    <p class="note">Tocca una partita giocata per il tabellino completo. Calendario e risultati si aggiornano dal sito della Lega (vedi "Come si calcola").</p>
    <div class="games">${items.map(x => x.html).join("") || `<p class="note">Nessuna partita.</p>`}</div></div>`;
  $("#r-round").onchange = e => { campRound = +e.target.value; location.hash = H("calendario-" + campRound); };
  if ($("#r-group")) $("#r-group").onchange = e => { campGroup = e.target.value; campRound = null; viewResults(); };
}
function resultCard(g, gi) {
  const hw = g.sh > g.sa, per = g.periods;
  return `<a class="gm" href="${gameHref(gi)}">
    <div class="gm-d">${esc(dshort(g.date))}${g.time ? " · " + esc(g.time) : ""}</div>
    <div class="gm-t ${hw ? "win" : ""}"><span>${esc(T[g.home].short)}</span><b>${g.sh}</b></div>
    <div class="gm-t ${hw ? "" : "win"}"><span>${esc(T[g.away].short)}</span><b>${g.sa}</b></div>
    ${per ? `<div class="gm-p">${per.map((p, i) => `<span><small>${perLabel(i)}</small>${p[0]}-${p[1]}</span>`).join("")}</div>` : `<div class="gm-p note">parziali non disponibili</div>`}
  </a>`;
}
function futureCard(u) {
  const live = u.status === "live";
  return `<div class="gm fut">
    <div class="gm-d">${esc(dshort(u.date))}${u.time ? " · ore " + esc(u.time) : ""}${live ? ` · <b class="livebadge">in corso</b>` : u.status === "finished" ? " · finita (dati in arrivo)" : ""}</div>
    <div class="gm-t"><span>${typeof u.home === "number" ? tlink(u.home) : esc(u.home)}</span>${live || u.status === "finished" ? `<b>${u.sh ?? ""}</b>` : ""}</div>
    <div class="gm-t"><span>${typeof u.away === "number" ? tlink(u.away) : esc(u.away)}</span>${live || u.status === "finished" ? `<b>${u.sa ?? ""}</b>` : ""}</div>
    ${u.arena ? `<div class="gm-p note">${esc(u.arena)}</div>` : ""}
  </div>`;
}

/* tabellino di una partita */
function lowRows() {
  if (D._low) return D._low;
  return (D._low = (D.low || []).map(a => { const o = {}; D.lowcols.forEach((c, i) => o[c] = a[i]);
    o.reb = o.oreb + o.dreb; o.fga = o.t2a + o.t3a; o.fgm = o.t2m + o.t3m; o.low = true; return o; }));
}
function viewGame(id) {
  const gi = G.findIndex(g => g.id === id);
  if (gi < 0) { app.innerHTML = `<div class="card empty">Partita non trovata. <a href="${H("calendario")}">Torna ai risultati</a></div>`; return; }
  const g = G[gi], per = g.periods;
  const pr = rows.filter(r => r.g === gi).map(r => Object.assign({}, r, {name:P[r.p].name, role:P[r.p].role, v:voto(r)}));
  const lr = lowRows().filter(r => r.g === gi).map(r => Object.assign({}, r, {v:voto(r), role:null, p:byPid.has(r.pid) ? byPid.get(r.pid) : null}));
  const mvp = pr.slice().sort((a, b) => b.v - a.v)[0];
  const box = t => {
    const list = pr.filter(r => r.t === t).concat(lr.filter(r => r.t === t)).sort((a, b) => b.min - a.min);
    const tot = list.reduce((s, r) => { for (const k of ["min","pts","t2m","t2a","t3m","t3a","ftm","fta","oreb","dreb","reb","ast","stl","tov","blk","pf","val"]) s[k] = (s[k] || 0) + (r[k] || 0); return s; }, {});
    const pct = (m, a) => a ? `${m}/${a}` : "0/0";
    return `<h3>${tlink(t, T[t].full)}</h3><div class="tblwrap inl"><table class="box"><thead><tr><th class="c0">Giocatore</th><th>Min</th><th>Pt</th><th>2P</th><th>3P</th><th>TL</th><th title="Rimbalzi (off+dif)">Rb</th><th>As</th><th title="Recuperi">Rec</th><th title="Palle perse">PP</th><th title="Stoppate">Stp</th><th title="Falli">F</th>${D.pm_available ? "<th>+/−</th>" : ""}<th>Val</th><th>Voto ${info("voto")}</th></tr></thead><tbody>
      ${list.map(r => `<tr class="${r.low ? "low" : ""}${mvp && r === mvp ? " mvp" : ""}"><td class="c0">${r.p != null ? plink(r.p, r.name) : esc(r.name)}<small>${r.p != null ? badge(r.p) : ""}${roleTag(r.p != null ? P[r.p].role : null)}${r.low ? "sotto i 5'" : ""}</small></td>
        <td>${r.min}</td><td><b>${r.pts}</b></td><td>${pct(r.t2m, r.t2a)}</td><td>${pct(r.t3m, r.t3a)}</td><td>${pct(r.ftm, r.fta)}</td><td>${r.reb} <small>(${r.oreb}+${r.dreb})</small></td>
        <td>${r.ast}</td><td>${r.stl}</td><td>${r.tov}</td><td>${r.blk}</td><td>${r.pf ?? "–"}</td>${D.pm_available ? `<td>${sgn(r.pm, 0)}</td>` : ""}<td>${r.val}</td><td class="v">${fmt(r.v)}</td></tr>`).join("")}
      <tr class="tot"><td class="c0"><b>Totali</b><small>TS% ${fmt(tsOf(tot.pts, tot.t2a + tot.t3a, tot.fta))}%</small></td><td>${tot.min}</td><td><b>${tot.pts}</b></td><td>${pct(tot.t2m, tot.t2a)}</td><td>${pct(tot.t3m, tot.t3a)}</td><td>${pct(tot.ftm, tot.fta)}</td><td>${tot.oreb + tot.dreb}</td><td>${tot.ast}</td><td>${tot.stl}</td><td>${tot.tov}</td><td>${tot.blk}</td><td>${tot.pf}</td>${D.pm_available ? "<td></td>" : ""}<td>${tot.val}</td><td></td></tr>
    </tbody></table></div>`;
  };
  app.innerHTML = `<div class="card">
    <a class="back" href="javascript:history.length>1?history.back():location.hash='${H("calendario-" + g.round)}'">← Indietro</a>
    <div class="note">${g.round}ª giornata${g.group ? " · girone " + g.group : ""} · ${esc(dshort(g.date))}${g.time ? " · " + esc(g.time) : ""}</div>
    <div class="score"><div>${tlink(g.home)}</div><b class="${g.sh > g.sa ? "win" : ""}">${g.sh}</b><span>–</span><b class="${g.sa > g.sh ? "win" : ""}">${g.sa}</b><div>${tlink(g.away)}</div></div>
    ${per ? `<div class="tblwrap inl"><table class="small per"><thead><tr><th class="c0"></th>${per.map((_, i) => `<th>${perLabel(i)}</th>`).join("")}<th>Tot</th></tr></thead><tbody>
      <tr><td class="c0">${esc(T[g.home].short)}</td>${per.map(p => `<td>${p[0]}</td>`).join("")}<td class="v">${g.sh}</td></tr>
      <tr><td class="c0">${esc(T[g.away].short)}</td>${per.map(p => `<td>${p[1]}</td>`).join("")}<td class="v">${g.sa}</td></tr></tbody></table></div>` : `<p class="note">Parziali per quarto non disponibili.</p>`}
    ${mvp ? `<div class="mvp-card">🏅 Migliore in campo per il nostro voto: ${plink(mvp.p, mvp.name)} (${esc(T[mvp.t].short)}) · voto <b>${fmt(mvp.v)}</b> · ${line(mvp)}</div>` : ""}
    ${!D.pm_available ? `<p class="note">In questo campionato il +/− non è disponibile (vale 0 nel voto).</p>` : !g.pmok ? `<p class="note">+/− non disponibile per questa partita.</p>` : ""}
  </div>
  <div class="card">${box(g.home)}</div><div class="card">${box(g.away)}</div>`;
}

/* pagina squadra */
function viewTeamPage(sl) {
  const tm = T.find(t => slug(t.short) === sl);
  if (!tm) { app.innerHTML = `<div class="card empty">Squadra non trovata. <a href="${H("campionato")}">Torna alla classifica</a></div>`; return; }
  const t = tm.i, rec = teamRecords()[t], st = standingsFor(tm.group).list.find(o => o.t === t);
  const z = st ? zoneOf(st.pos) : null;
  // statistiche di squadra (tutti i giocatori, anche sotto i 5')
  const agg = T.map(() => ({g:new Set(), pts:0, pa:0, fga:0, fta:0, reb:0, oreb:0, tov:0, ast:0, t3m:0, t3a:0}));
  for (const r of rows.concat(lowRows())) { const a = agg[r.t]; a.g.add(r.g); a.fga += r.fga; a.fta += r.fta; a.reb += r.reb; a.oreb += r.oreb; a.tov += r.tov; a.ast += r.ast; a.t3m += r.t3m; a.t3a += r.t3a; a.pts += r.pts; }
  G.forEach(g => { agg[g.home].pa += g.sa; agg[g.away].pa += g.sh; });
  const tstat = a => { const n = Math.max(1, a.g.size); return {pf:a.pts / n, pa:a.pa / n, ts:tsOf(a.pts, a.fga, a.fta), reb:a.reb / n, oreb:a.oreb / n, tov:a.tov / n, ast:a.ast / n, p3:a.t3a ? a.t3m / a.t3a * 100 : null}; };
  const pool = T.filter(x => !tm.group || x.group === tm.group).map(x => tstat(agg[x.i]));
  const avg = k => pool.reduce((s, x) => s + (x[k] || 0), 0) / pool.length;
  const me = tstat(agg[t]);
  const SROWS = [["pf","Punti fatti",1,1],["pa","Punti subiti",-1,1],["ts","TS% di squadra",1,1],["reb","Rimbalzi",1,1],["oreb","Rimbalzi offensivi",1,1],["ast","Assist",1,1],["tov","Palle perse",-1,1],["p3","% da tre",1,1]];
  const sd = seasonData();
  const roster = P.filter(p => p.team === t).map(p => ({p:p.i, r:rt(p.i), s:sd.find(x => x.p === p.i)})).filter(x => x.r).sort((a, b) => b.r.rating - a.r.rating);
  const next = upcomingRows().filter(u => u.home === t || u.away === t).sort((a, b) => (dkey(a.date) + (a.time || "")).localeCompare(dkey(b.date) + (b.time || ""))).slice(0, 5);
  const past = rec.seq.slice().reverse();
  app.innerHTML = `<div class="card">
    <a class="back" href="javascript:history.length>1?history.back():location.hash='${H("campionato")}'">← Indietro</a>
    <h2>${esc(tm.full)}</h2>
    <div class="ranks">
      <div><b>${st ? st.pos + "º" : "–"}</b><span>in classifica${tm.group ? " (girone " + tm.group + ")" : ""}${z ? " · " + esc(z.l) : ""}</span></div>
      <div><b>${rec.w}-${rec.l}</b><span>vinte-perse · ${st ? st.pts + " punti" : ""}</span></div>
      <div><b>${rec.streak}</b><span>serie in corso</span></div>
    </div>
    <div class="row" style="margin-top:6px"><span class="note">Ultime 5:</span> ${last5Cell(rec)}</div>
    <div class="row" style="margin-top:10px"><button class="btn" id="tp-adv">Apri nell'advisor</button></div>
  </div>
  <div class="card"><h2>Risultati</h2><div class="games">${past.slice(0, 5).map(x => resultCard(G[x.gi], x.gi)).join("") || `<p class="note">Nessuna partita giocata.</p>`}</div>
    ${past.length > 5 ? `<details><summary>Tutti i risultati (${past.length})</summary><div class="games">${past.slice(5).map(x => resultCard(G[x.gi], x.gi)).join("")}</div></details>` : ""}
    ${next.length ? `<h3>Prossime partite</h3><div class="games">${next.map(futureCard).join("")}</div>` : ""}</div>
  <div class="card"><h2>Roster</h2><p class="note">Giocatori la cui ultima partita (con almeno 5') è con questa squadra, ordinati per rating.</p>
    <div class="tblwrap inl"><table class="small"><thead><tr><th class="c0">Giocatore</th><th>Rating</th><th>PG</th><th>Min</th><th>Voto</th><th>Pt</th><th>Rb</th><th>As</th></tr></thead><tbody>
    ${roster.map(x => `<tr><td class="c0">${plink(x.p)}<small>${badge(x.p)}${roleTag(P[x.p].role)}${esc(x.r.tier.label)}</small></td><td class="v">${x.r.rating}</td><td>${x.r.gp}</td><td>${fmt(x.r.min)}</td><td>${fmt(x.s ? x.s.voto : null)}</td><td>${fmt(x.r.pts)}</td><td>${fmt(x.r.reb)}</td><td>${fmt(x.r.ast)}</td></tr>`).join("")}
    </tbody></table></div></div>
  <div class="card"><h2>Statistiche di squadra</h2><p class="note">Medie a partita, confrontate con la media ${tm.group ? "del girone " + tm.group : "del campionato"}. Verde: meglio della media.</p>
    <div class="tblwrap inl"><table class="small"><thead><tr><th class="c0"></th><th>${esc(tm.short)}</th><th>Media</th><th>Diff.</th></tr></thead><tbody>
    ${SROWS.map(([k, l, dir]) => { const d = (me[k] ?? 0) - avg(k); return `<tr><td class="c0">${l}</td><td class="v">${fmt(me[k])}</td><td>${fmt(avg(k))}</td><td class="${d * dir > 0.05 ? "p" : d * dir < -0.05 ? "n" : ""}">${sgn(d)}</td></tr>`; }).join("")}
    </tbody></table></div></div>
  <div class="card"><h2>Profilo della squadra</h2><div class="legend"><span><i class="sw s1"></i>${esc(tm.short)}</span><span><i class="sw s2"></i>Prime 4</span><span><i class="sw s0"></i>Media del campionato</span></div>
    <div class="radarwrap" id="tp-radar"><div class="loading">Calcolo…</div></div>
    <p class="note">Stesso calcolo dell'advisor: profili dei giocatori del roster attuale pesati come una rotazione. <a href="${H("come-advisor")}">Come si calcola</a></p></div>`;
  $("#tp-adv").onclick = () => { LNPADV.openTeam(LKEY, t); location.hash = H("costruisci"); };
  LNPADV.teamRadar(advHelpers(), LKEY, t).then(r => { const el = $("#tp-radar"); if (el) el.innerHTML = r.svg; }).catch(e => { const el = $("#tp-radar"); if (el) el.innerHTML = `<p class="note">Profilo non disponibile.</p>`; console.error(e); });
}

function comeCampionato() {
  return `<div class="card doc" id="come-campionato">
    <h2>Classifica, risultati e zone</h2>
    <ul>
      <li><b>Classifica</b>: è quella ufficiale della Lega (punti, partite, vinte, perse, punti fatti e subiti, casa e fuori), scaricata a ogni aggiornamento e controllata con i risultati delle partite in archivio; se non coincide, la pagina lo dice. <b>Ultime 5</b> e <b>serie in corso</b> sono calcolate dai risultati in ordine di data.</li>
      <li><b>Zone 2026/27</b>: la Lega non ha ancora pubblicato il regolamento della stagione, quindi le zone seguono la formula riportata dalla stampa.
        Serie A2 (20 squadre): 1ª promossa, 2ª-7ª playoff, 8ª-13ª play-in, 14ª-15ª salve, 16ª-19ª playout, 20ª retrocessa (Il Resto del Carlino, giugno 2026).
        Serie B Nazionale (2 gironi da 18): 1ª-6ª playoff, 7ª-12ª play-in, 13ª salva, 14ª-17ª playout, 18ª retrocessa (stampa locale, 2026). Se la Lega pubblica una formula diversa, si cambiano in un solo punto del codice.</li>
      <li><b>Risultati e parziali</b>: dal tabellino ufficiale di ogni partita; i parziali sono quelli per quarto (S1, S2 = supplementari). <b>Calendario</b>: date, orari e palazzetti dal calendario ufficiale.</li>
      <li><b>Tabellino</b>: tutti i giocatori, anche chi ha giocato meno di 5' (che però non entra nelle classifiche). "Migliore in campo" = voto più alto della partita con i pesi attuali.</li>
      <li><b>Statistiche di squadra</b>: medie a partita di tutti i giocatori; TS% sul totale dei tiri della squadra.</li>
      <li><b>Aggiornamenti</b>: oltre al lunedì alle 9:30, il sito si aggiorna anche il sabato e la domenica sera e il mercoledì sera, così risultati e prossime partite compaiono prima.</li>
    </ul></div>`;
}

/* ---------- LIVE (quasi live: punteggi dal calendario ufficiale della Lega) ---------- */
const LIVE_URL = (code, r) => `https://lnpstat.domino.it/getstatisticsfiles?task=schedule&year=x2627&league=${code}&round=${r}`;
const LIVE_EVERY = 30;           // secondi tra una lettura e l'altra (solo con la scheda aperta)
let liveTimer = null, liveTick = null, liveAt = null, liveData = null, liveErr = null, liveOpen = null;
const todayKey = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`; };
function liveStop() { clearTimeout(liveTimer); clearInterval(liveTick); liveTimer = liveTick = null; }
function liveTargets() {
  // giornate con partite oggi (o in corso), per ogni girone
  const t = todayKey(), set = new Map();
  for (const u of upcomingRows()) if (dkey(u.date) === t || u.status === "live") set.set((u.group || "_") + "|" + u.round, {grp:u.group || "_", round:u.round});
  for (const g of G) if (dkey(g.date) === t) set.set((g.group || "_") + "|" + g.round, {grp:g.group || "_", round:g.round});
  return [...set.values()].filter(x => D.codes && D.codes[x.grp]);
}
async function liveFetch() {
  const tg = liveTargets();
  if (!tg.length) { liveData = []; liveAt = Date.now(); return; }
  const t = todayKey(), out = [];
  for (const x of tg) {
    const r = await fetch(LIVE_URL(D.codes[x.grp], x.round), {cache:"no-store"});
    if (!r.ok) throw new Error("HTTP " + r.status);
    const js = await r.json();
    if (!Array.isArray(js)) continue;
    for (const g of js) if (dkey(g.date) === t || g.game_status === "live") out.push(Object.assign(g, {grp:x.grp}));
  }
  liveData = out; liveAt = Date.now(); liveErr = null;
}
function teamIdx(name) { const i = T.findIndex(t => t.full === name); return i < 0 ? null : i; }
function liveState(g) {
  const s = (g.game_status || "").toLowerCase();
  if (s === "live" || s === "inprogress" || s === "in_progress") return "live";
  if (s === "finished" || s === "final" || s === "ended") return "fin";
  return "sched";
}
function viewLive() {
  liveStop();
  app.innerHTML = `<div class="card"><h2>Live</h2><p class="note">Carico le partite di oggi…</p></div>`;
  const run = async () => {
    if (view !== "live") return liveStop();
    try { await liveFetch(); } catch (e) { liveErr = e.message || String(e); }
    if (view !== "live") return liveStop();
    drawLive();
    const anyLive = (liveData || []).some(g => liveState(g) === "live");
    // con partite in corso ogni 30", altrimenti ogni 5' (per accorgersi dell'inizio)
    if (!document.hidden) liveTimer = setTimeout(run, (anyLive ? LIVE_EVERY : 300) * 1000);
  };
  run();
  liveTick = setInterval(() => { const el = $("#live-age"); if (el && liveAt) el.textContent = ago(liveAt); }, 1000);
  document.onvisibilitychange = () => { if (view === "live" && !document.hidden) { clearTimeout(liveTimer); run(); } else if (document.hidden) clearTimeout(liveTimer); };
}
const ago = t => { const s = Math.round((Date.now() - t) / 1000); return s < 5 ? "adesso" : s < 60 ? s + " secondi fa" : Math.round(s / 60) + " min fa"; };
function liveCard(g) {
  const st = liveState(g), hi = teamIdx(g.teamname_home), ai = teamIdx(g.teamname_away);
  const nm = (i, n) => i != null ? esc(T[i].short) : esc(n);
  const sh = +g.score_home || 0, sa = +g.score_away || 0, open = liveOpen === g.gameid;
  const arch = G.findIndex(x => x.id === g.gameid);
  return `<div class="gm live-${st}${open ? " open" : ""}" data-gid="${esc(g.gameid)}" role="button" tabindex="0">
    <div class="gm-d">${st === "live" ? `<b class="livebadge">● in corso</b>` : st === "fin" ? "finita" : "ore " + esc(g.time || "")}${D.groups.length && g.grp !== "_" ? " · girone " + esc(g.grp) : ""} · ${esc(g.arena || "")}</div>
    <div class="gm-t ${st !== "sched" && sh > sa ? "win" : ""}"><span>${nm(hi, g.teamname_home)}</span>${st !== "sched" ? `<b>${sh}</b>` : ""}</div>
    <div class="gm-t ${st !== "sched" && sa > sh ? "win" : ""}"><span>${nm(ai, g.teamname_away)}</span>${st !== "sched" ? `<b>${sa}</b>` : ""}</div>
    ${open ? liveDetail(g, hi, ai, st, arch) : ""}
  </div>`;
}
function liveDetail(g, hi, ai, st, arch) {
  const watch = i => { if (i == null) return ""; const top = RT.list.filter(r => r.team === i).sort((a, b) => b.rating - a.rating).slice(0, 3);
    return `<div class="note"><b>${esc(T[i].short)}</b>: ${top.map(r => `${esc(r.name)} (${r.tier.short} ${r.rating}, ${fmt(r.voto)} di voto medio)`).join(", ")}</div>`; };
  return `<div class="ldet">
    ${st === "fin" ? (arch >= 0 ? `<a class="btn sm" href="${gameHref(arch)}">Tabellino completo</a>` : `<p class="note">Il tabellino ufficiale arriva dopo la partita: lo trovi qui dopo il prossimo aggiornamento del sito (stasera o domattina).</p>`) : ""}
    ${st === "live" ? `<p class="note">Quarto, tempo, statistiche dei giocatori e play-by-play in diretta non sono pubblicati gratuitamente dalla Lega: qui c'è solo il punteggio. <a href="${H("come-live")}">Perché</a></p>` : ""}
    <h3 style="margin:8px 0 2px">Da tenere d'occhio (rating stagionale)</h3>${watch(hi)}${watch(ai)}
    ${g.stream_url ? `<p class="note"><a href="${esc(g.stream_url)}" target="_blank" rel="noopener">Diretta video (sito ufficiale, può essere a pagamento)</a></p>` : ""}
  </div>`;
}
function drawLive() {
  const list = (liveData || []).slice().sort((a, b) => { const o = {live:0, sched:1, fin:2}; return o[liveState(a)] - o[liveState(b)] || (a.time || "").localeCompare(b.time || ""); });
  const nLive = list.filter(g => liveState(g) === "live").length;
  let next = "";
  if (!list.length) {
    const up = upcomingRows().filter(u => dkey(u.date) >= todayKey()).sort((a, b) => (dkey(a.date) + (a.time || "")).localeCompare(dkey(b.date) + (b.time || ""))).slice(0, 10);
    next = `<h3>Prossime partite</h3><div class="games">${up.map(futureCard).join("") || `<p class="note">Nessuna partita in calendario.</p>`}</div>`;
  }
  app.innerHTML = `<div class="card"><div class="row between"><h2>Live${nLive ? ` · ${nLive} in corso` : ""}</h2>
      <span class="note">aggiornato <b id="live-age">${liveAt ? ago(liveAt) : "–"}</b></span></div>
    <p class="note">Punteggi dal calendario ufficiale della Lega, riletti ogni ${LIVE_EVERY} secondi mentre questa scheda è aperta (ogni 5 minuti se nessuna partita è in corso). La Lega a volte aggiorna il punteggio solo a fine tempo. <a href="${H("come-live")}">Cosa c'è e cosa no</a></p>
    ${liveErr ? `<p class="note n">Non riesco a leggere i punteggi (${esc(liveErr)}): riprovo tra poco.</p>` : ""}
    ${list.length ? `<p class="note">Partite di oggi: tocca una partita per i dettagli.</p><div class="games">${list.map(liveCard).join("")}</div>` : `<p class="note">Oggi non ci sono partite${D.groups.length ? " in questo campionato" : ""}.</p>${next}`}
    <div class="row" style="margin-top:8px"><button class="btn sm" id="live-now">Aggiorna ora</button></div>
  </div>`;
  $$(".gm[data-gid]").forEach(el => el.onclick = e => { if (e.target.closest("a")) return; liveOpen = liveOpen === el.dataset.gid ? null : el.dataset.gid; drawLive(); });
  $("#live-now").onclick = () => viewLive();
}
function comeLive() {
  return `<div class="card doc" id="come-live">
    <h2>Live</h2>
    <p>La scheda Live mostra le partite di oggi (in corso, da giocare, finite) con il <b>punteggio aggiornato</b>, letto dal calendario ufficiale della Lega direttamente dal tuo telefono ogni 30 secondi, solo mentre la scheda è aperta e solo se c'è una partita in corso.</p>
    <p><b>Cosa non c'è, e perché.</b> Durante la partita la Lega pubblica solo il punteggio: il tabellino con le statistiche dei giocatori compare sul suo sito a partita finita. LNP Pass è il servizio video a pagamento e non offre statistiche leggibili da altri siti. Non c'è un feed pubblico di statistiche live (tipo FIBA LiveStats) per Serie A2 e Serie B, e leggere di continuo diretta.it non è permesso dalle sue condizioni d'uso. Per questo quarto, tempo, box score live, chi è in campo, play-by-play e voto live non ci sono.</p>
    <p><b>Quanto è affidabile.</b> Il punteggio è quello che la Lega pubblica nel suo calendario, e la Lega non lo aggiorna sempre con la stessa frequenza: domenica 13 dicembre in Serie B cambiava durante il gioco, mentre in Serie A2 è rimasto fermo al punteggio dell'intervallo per più di mezz'ora. Prendilo come indicativo.</p>
    <p>A partita finita, il tabellino completo con voti e migliore in campo arriva nel sito con l'aggiornamento successivo (sabato, domenica e mercoledì sera e lunedì mattina).</p></div>`;
}

/* ---------- navigazione ---------- */
const TABS = [["s","Stagione","stagione"],["g","Giornata","giornata"],["top","Top player","top"],["adv","Costruisci","costruisci"],["camp","Campionato","campionato"],["live","Live","live"],["t","Squadre","squadre"],["x","Confronta","confronta"],["c","Come si calcola","come"]];
function drawTabs() {
  $("#tabs").innerHTML = TABS.map(([v, l]) => `<button role="tab" data-v="${v}" aria-selected="${view === v}">${l}</button>`).join("");
  $$("#tabs button").forEach(b => b.onclick = () => {
    const t = TABS.find(x => x[0] === b.dataset.v), h = H(t[2]);
    if (location.hash === h) route(true); else location.hash = h;
  });
}
function refresh() { const y = scrollY; render(); scrollTo(0, y); }
function render() {
  if (!D) return;
  const tv = {m:"camp", sq:"camp"}[view] || view;
  $$("#tabs button").forEach(b => b.setAttribute("aria-selected", b.dataset.v === tv));
  const fn = {s:viewSeason, g:viewRound, top:viewTop, adv:() => viewAdvisor(viewArg), camp:viewCamp, live:viewLive, m:() => viewGame(viewArg), sq:() => viewTeamPage(viewArg), t:viewTeams, x:() => viewCompare(viewArg), c:viewCome, p:() => viewPlayer(viewArg)}[view];
  fn();
}
function parseHash() {
  let h = decodeURIComponent(location.hash.slice(1));
  let lk = null;
  const m = h.match(/^([a-z0-9]+)\/(.*)$/);
  if (m && IDX[m[1]]) { lk = m[1]; h = m[2]; }
  return {lk, h};
}
async function route(force) {
  const {lk, h} = parseHash();
  if (lk && lk !== LKEY) { await loadLeague(lk); force = true; }
  let v = "s", arg = null, anchor = null;
  if (h.startsWith("come")) { v = "c"; anchor = h === "come" ? null : h; }
  else if (h.startsWith("giornata")) { v = "g"; const n = +h.split("-")[1]; if (n) gRound = n; }
  else if (h === "squadre") v = "t";
  else if (h === "live") v = "live";
  else if (h === "campionato") { v = "camp"; campSub = "cl"; arg = "cl"; }
  else if (h.startsWith("calendario")) { v = "camp"; campSub = "ri"; const n = +h.split("-")[1]; if (n) campRound = n; arg = "ri" + (n || ""); }
  else if (h.startsWith("partita-")) { v = "m"; arg = h.slice(8); }
  else if (h.startsWith("squadra-")) { v = "sq"; arg = h.slice(8); }
  else if (h === "top") v = "top";
  else if (h.startsWith("costruisci")) { v = "adv"; arg = h.slice(11) || null; }
  else if (h.startsWith("confronta")) { v = "x"; arg = h.slice(10); }
  else if (h.startsWith("giocatore-")) { v = "p"; arg = h.slice(10).split("-")[0]; }
  const same = v === view && arg === viewArg && !force && app.firstElementChild && !app.firstElementChild.classList.contains("loading");
  if (v !== "live") liveStop();
  view = v; viewArg = arg;
  if (!same || ["p", "x", "adv", "m", "sq", "camp", "live"].includes(v)) { render(); if (!anchor) scrollTo(0, 0); }
  if (anchor) { const el = document.getElementById(anchor); if (el) el.scrollIntoView({block:"start"}); }
}
addEventListener("hashchange", () => route());
let rz, lastW = innerWidth;
addEventListener("resize", () => { if (innerWidth === lastW) return; lastW = innerWidth; clearTimeout(rz); rz = setTimeout(() => { if (view !== "c") refresh(); }, 150); });

/* ---------- campionati ---------- */
async function loadLeague(key) {
  if (!cache[key]) {
    app.innerHTML = `<div class="loading">Caricamento ${esc(IDX[key].name)}…</div>`;
    await getLeague(key);
  }
  LKEY = key; localStorage.setItem("a2-league", key);
  prepare(cache[key]);
  $("#title").textContent = `${IDX[key].short || D.name} · Top giocatori`;
  document.title = `${D.name} · Top giocatori`;
  const d = D.updated ? new Date(D.updated) : null;
  $("#upd").textContent = `Stagione 2026/27 · ${rounds.length} giornate · ${d ? "Aggiornato " + updLabel(d) : "aggiornamento non disponibile"}`;
  const staleDays = d ? (Date.now() - d) / 864e5 : Infinity;
  $("#foot").textContent = `${G.length} partite · ${P.length} giocatori`;
  const ls = $("#league");
  if (ls) $$("button", ls).forEach(b => b.setAttribute("aria-pressed", b.dataset.l === key));
  const note = $("#lnote");
  if (note) note.innerHTML = (staleDays > 3 ? `<div class="card warn stale"><b>Dati non aggiornati</b>: l'ultimo aggiornamento riuscito di ${esc(D.name)} è di ${d ? Math.floor(staleDays) + " giorni fa (" + updLabel(d) + ")" : "data sconosciuta"}. Risultati e classifiche potrebbero non includere le ultime partite.</div>` : "") + (D.pm_available ? "" : `<div class="card warn">In ${esc(D.name)} il <b>+/− non è disponibile</b> (diretta.it non lo pubblica): vale 0, e voto e lavoro sporco sono calcolati senza. <a href="${H("come-pm")}">Dettagli</a></div>`);
}
function updLabel(d) {   // "lun 14 dic, 9:32" (ora italiana)
  const o = {}; new Intl.DateTimeFormat("it-IT", {timeZone:"Europe/Rome", weekday:"short", day:"numeric", month:"short", hour:"numeric", minute:"2-digit", hourCycle:"h23"})
    .formatToParts(d).forEach(x => o[x.type] = x.value);
  return `${o.weekday} ${o.day} ${o.month}, ${+o.hour}:${o.minute}`;
}
function drawLeagueSwitch() {
  const keys = Object.keys(IDX);
  const el = $("#league");
  if (!el || keys.length < 2) { if (el) el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = keys.map(k => `<button data-l="${k}" aria-pressed="${k === LKEY}">${esc(IDX[k].short || IDX[k].name)}</button>`).join("");
  $$("button", el).forEach(b => b.onclick = () => {
    const cur = parseHash().h || "stagione";
    const keep = /^(giocatore|confronta)/.test(cur) ? "stagione" : cur;
    location.hash = "#" + b.dataset.l + "/" + keep;
  });
}

/* ---------- avvio ---------- */
async function start() {
  try {
    IDX = await (await fetch("data/leagues.json", {cache:"no-cache"})).json();
    const {lk} = parseHash();
    const saved = localStorage.getItem("a2-league");
    const key = lk || (IDX[saved] ? saved : (IDX.a2 ? "a2" : Object.keys(IDX)[0]));
    await loadLeague(key);
    drawLeagueSwitch(); drawTabs();
    // vecchi link senza campionato (#giornata, #come-voto...)
    if (location.hash && !parseHash().lk) history.replaceState(null, "", "#" + LKEY + "/" + location.hash.slice(1));
    view = null; await route(true);
  } catch (e) {
    app.innerHTML = `<div class="card empty">Impossibile caricare i dati (${esc(e.message)}). Riprova più tardi.</div>`;
    console.error(e);
  }
}
start();
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js");
})();
