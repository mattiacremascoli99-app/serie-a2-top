/* Serie A2 / Serie B · Top giocatori — app a pagina singola (nessun server). */
(function () {
"use strict";
const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
const fmt = (x, d = 1) => x == null || !isFinite(x) ? "–" : x.toFixed(d).replace(".", ",");
const sgn = (x, d = 1) => x == null || !isFinite(x) ? "–" : (x > 0 ? "+" : "") + fmt(x, d);
const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const app = $("#app");

/* ---------- tema ---------- */
const root = document.documentElement;
$("#theme").onclick = () => {
  const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = dark ? "light" : "dark";
  localStorage.setItem("a2-theme", root.dataset.theme);
};

/* ---------- costanti ---------- */
const WDEF = {pts:1, ast:1.5, reb:1, pm:0.5, stl:1, blk:1, tov:1.5};
const WLBL = {pts:"Punti", ast:"Assist", reb:"Rimbalzi", pm:"+/−", stl:"Recuperi", blk:"Stoppate", tov:"Palle perse (−)"};
const ROLES = {PM:"Playmaker", G:"Guardia", AP:"Ala piccola", AG:"Ala grande", C:"Centro"};
let W = Object.assign({}, WDEF, JSON.parse(localStorage.getItem("a2-w") || "{}"));
const voto = r => W.pts*r.pts + W.ast*r.ast + W.reb*r.reb + W.pm*r.pm + W.stl*r.stl + W.blk*r.blk - W.tov*r.tov;
const votoDef = r => WDEF.pts*r.pts + WDEF.ast*r.ast + WDEF.reb*r.reb + WDEF.pm*r.pm + WDEF.stl*r.stl + WDEF.blk*r.blk - WDEF.tov*r.tov;
const sporco = r => 1.5*r.oreb + r.dreb + 1.5*r.stl + 1.5*r.blk + 0.5*r.pm - r.tov;
const tsOf = (pts, fga, fta) => { const d = 2*(fga + 0.44*fta); return d > 0 ? pts/d*100 : null; };
const info = id => `<a class="i" href="#come-${id}" title="Come si calcola" aria-label="Come si calcola">i</a>`;

/* ---------- stato ---------- */
let D = null;          // dati del campionato
let rows = [], P = [], T = [], G = [], rounds = [];
let view = "s";
const thr = {s:{sp:10, ts:55}, g:{sp:10, ts:55}};
const sState = {key:"voto", dir:"desc"}, gState = {key:"voto", dir:"desc"};
let seasonCache = null;

function prepare(data) {
  D = data;
  T = D.teams.map(t => ({full:t[0], short:t[1], group:t[2]}));
  P = D.players.map((p, i) => { const o = {i}; D.pcols.forEach((c, k) => o[c] = p[k]); return o; });
  G = D.games.map(g => ({round:g[0], date:g[1], home:g[2], away:g[3], sh:g[4], sa:g[5], pmok:g[6], group:g[7]}));
  rows = D.rows.map(r => { const o = {}; D.cols.forEach((c, i) => o[c] = r[i]);
    o.reb = o.oreb + o.dreb; o.fga = o.t2a + o.t3a; o.fgm = o.t2m + o.t3m;
    o.miss = (o.fga - o.fgm) + (o.fta - o.ftm); return o; });
  rounds = [...new Set(G.map(g => g.round))].sort((a, b) => a - b);
  seasonCache = null;
}
const teamShort = t => T[t].short;
const roleOf = p => P[p].role;
const pname = p => P[p].name;

/* ---------- tabelle ---------- */
function makeTable(el, cols, state, data, opts = {}) {
  const key = state.key, dir = state.dir;
  const sorted = data.slice().sort((a, b) => {
    const va = a[key], vb = b[key];
    if (va == null && vb == null) return 0; if (va == null) return 1; if (vb == null) return -1;
    const c = typeof va === "string" ? va.localeCompare(vb, "it") : va - vb;
    return dir === "asc" ? c : -c;
  });
  let h = "<thead><tr>" + cols.map(c => `<th class="${c.cls || ""} ${c.k === key ? "sorted " + (dir === "asc" ? "asc" : "") : ""}" data-k="${c.k}" title="${esc(c.t || c.h)}">${c.h}${c.i ? info(c.i) : ""}</th>`).join("") + "</tr></thead><tbody>";
  if (!sorted.length) h += `<tr><td colspan="${cols.length}" class="empty">Nessun giocatore</td></tr>`;
  sorted.forEach((r, i) => {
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
const roleTag = r => `<span class="role" title="${esc(ROLES[r.role] || "Ruolo non disponibile")}">${r.role || "–"}</span>`;
const nameCell = r => `<b>${esc(r.name)}</b><small>${roleTag(r)}${esc(r.team)}${r.extra ? " · " + esc(r.extra) : ""}</small>`;

/* ---------- pesi ---------- */
function weightsCard() {
  return `<details class="card" id="pesi"><summary>Pesi del voto</summary>
    <div class="formula" id="formula"></div><div class="sliders" id="sliders">${Object.keys(WDEF).map(k =>
      `<label class="sl"><span>${WLBL[k]}</span><input type="range" min="0" max="3" step="0.1" value="${W[k]}" data-k="${k}" aria-label="Peso ${WLBL[k]}"><output>${fmt(W[k])}</output></label>`).join("")}</div>
    <div class="row" style="margin-top:8px"><button class="btn" id="reset">Ripristina valori di partenza</button>
    <a href="#come-voto" class="note" style="margin:0">Come funziona il voto?</a></div></details>`;
}
function showFormula() {
  const f = (k, s) => `${W[k] === 1 ? "" : fmt(W[k]) + "×"}${s}`;
  const el = $("#formula"); if (el) el.innerHTML = `Voto = ${f("pts","punti")} + ${f("ast","assist")} + ${f("reb","rimbalzi")} + ${f("pm","(+/−)")} + ${f("stl","recuperi")} + ${f("blk","stoppate")} − ${f("tov","palle perse")}`;
}
let tW;
function bindWeights() {
  showFormula();
  $("#sliders").addEventListener("input", e => {
    const k = e.target.dataset.k; if (!k) return;
    W[k] = +e.target.value; e.target.nextElementSibling.textContent = fmt(W[k]);
    localStorage.setItem("a2-w", JSON.stringify(W)); showFormula();
    clearTimeout(tW); tW = setTimeout(() => { seasonCache = null; render(); }, 60);
  });
  $("#reset").onclick = () => {
    W = Object.assign({}, WDEF); localStorage.removeItem("a2-w");
    $$("#sliders input").forEach(i => { i.value = W[i.dataset.k]; i.nextElementSibling.textContent = fmt(W[i.dataset.k]); });
    showFormula(); seasonCache = null; render();
  };
}

/* ---------- STAGIONE ---------- */
function seasonData() {
  if (seasonCache) return seasonCache;
  const acc = new Map();
  for (const r of rows) {
    let a = acc.get(r.p);
    if (!a) { a = {p:r.p, gp:0, voto:0, sporco:0, min:0, pts:0, reb:0, oreb:0, dreb:0, ast:0, stl:0, blk:0, tov:0, pm:0, val:0, fga:0, fta:0}; acc.set(r.p, a); }
    a.gp++; a.voto += voto(r); a.sporco += sporco(r);
    for (const k of ["min","pts","reb","oreb","dreb","ast","stl","blk","tov","pm","val","fta","fga"]) a[k] += r[k];
  }
  seasonCache = [...acc.values()].map(a => {
    const n = a.gp, pl = P[a.p];
    const o = {p:a.p, name:pl.name, team:teamShort(pl.team), t:pl.team, role:pl.role, gp:n, ts:tsOf(a.pts, a.fga, a.fta)};
    for (const k of ["voto","sporco","min","pts","reb","oreb","dreb","ast","stl","blk","tov","pm","val"]) o[k] = a[k] / n;
    o.dv = o.voto - o.val;
    return o;
  });
  return seasonCache;
}
const S_COLS = () => [
  {k:"_pos", h:"#", cls:"pos", f:(r, i) => i + 1},
  {k:"name", h:"Giocatore", cls:"c0", f:nameCell},
  {k:"gp", h:"PG", t:"Partite giocate (almeno 5')", f:r => r.gp},
  {k:"voto", h:"Voto", i:"voto", t:"Voto medio", cls:"v", f:num("voto")},
  {k:"sporco", h:"Sporco", i:"sporco", t:"Lavoro sporco medio", f:num("sporco")},
  {k:"ts", h:"TS%", i:"ts", t:"True shooting % sul totale dei tiri", f:num("ts")},
  {k:"val", h:"Val", i:"val", t:"Valutazione ufficiale Lega (media)", f:num("val")},
  {k:"min", h:"Min", t:"Minuti a partita", f:num("min")},
  {k:"pts", h:"Pt", t:"Punti a partita", f:num("pts")},
  {k:"reb", h:"Rb", t:"Rimbalzi a partita", f:num("reb")},
  {k:"oreb", h:"RO", t:"Rimbalzi offensivi", f:num("oreb")},
  {k:"dreb", h:"RD", t:"Rimbalzi difensivi", f:num("dreb")},
  {k:"ast", h:"As", t:"Assist", f:num("ast")},
  {k:"stl", h:"Rec", t:"Recuperi", f:num("stl")},
  {k:"blk", h:"Stp", t:"Stoppate", f:num("blk")},
  {k:"tov", h:"PP", t:"Palle perse", f:num("tov")},
  {k:"pm", h:"+/−", t:"Più/meno", f:pmCell("pm")},
];
function viewSeason() {
  const maxGP = Math.max(1, ...seasonData().map(r => r.gp));
  const saved = +localStorage.getItem("a2-min-" + D.league);
  const minDef = Math.min(maxGP, saved || Math.max(1, Math.round(rounds.length / 2)));
  app.innerHTML = weightsCard() + `
  <section id="v-s">
    <div class="card">
      <h2>Classifica stagione</h2>
      <div class="row">
        <label class="ctl range">Partite min.
          <input type="range" id="s-min" min="1" max="${maxGP}" value="${minDef}"><output id="s-min-o">${minDef}</output></label>
        <label class="ctl grow"><input type="search" id="s-q" placeholder="Cerca giocatore o squadra" aria-label="Cerca"></label>
      </div>
      <p class="note" id="s-count"></p>
      <div class="tblwrap"><table id="s-tbl"></table></div>
    </div>
    <div class="card" id="s-sc"></div>
  </section>`;
  bindWeights();
  $("#s-min").oninput = e => { $("#s-min-o").textContent = e.target.value; localStorage.setItem("a2-min-" + D.league, e.target.value); renderSeason(); };
  $("#s-q").oninput = () => renderSeason(true);
  renderSeason();
}
function renderSeason(onlyTable) {
  const min = +$("#s-min").value, q = $("#s-q").value.trim().toLowerCase();
  const base = seasonData().filter(r => r.gp >= min);
  const shown = q ? base.filter(r => (r.name + " " + r.team).toLowerCase().includes(q)) : base;
  const t = thr.s;
  makeTable($("#s-tbl"), S_COLS(), sState, shown, {rerender:() => renderSeason(true), hl:r => r.sporco >= t.sp && r.ts != null && r.ts >= t.ts});
  $("#s-count").textContent = `${shown.length} giocatori con almeno ${min} ${min == 1 ? "partita" : "partite"} · tocca un'intestazione per ordinare · valori medi a partita`;
  if (!onlyTable) scatter($("#s-sc"), "s", base, "Lavoro sporco medio vs TS% (stagione)");
}

/* ---------- GIORNATA ---------- */
let gRound = null, gTeam = "";
const G_COLS = () => [
  {k:"_pos", h:"#", cls:"pos", f:(r, i) => i + 1},
  {k:"name", h:"Giocatore", cls:"c0", f:nameCell},
  {k:"voto", h:"Voto", i:"voto", cls:"v", f:num("voto")},
  {k:"sporco", h:"Sporco", i:"sporco", t:"Lavoro sporco", f:num("sporco")},
  {k:"ts", h:"TS%", i:"ts", f:num("ts", 0)},
  {k:"val", h:"Val", i:"val", t:"Valutazione ufficiale Lega", f:r => r.val},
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
function roundData(rd) {
  return rows.filter(r => G[r.g].round === rd).map(r => {
    const g = G[r.g], home = g.home === r.t, opp = home ? g.away : g.home;
    return Object.assign({}, r, {name:pname(r.p), team:teamShort(r.t), role:roleOf(r.p), extra:(home ? "vs " : "@ ") + teamShort(opp),
      opp:(home ? "vs " : "@ ") + teamShort(opp), voto:voto(r), sporco:sporco(r), ts:tsOf(r.pts, r.fga, r.fta), t2:r.t2m, t3:r.t3m, tl:r.ftm});
  });
}
const line = r => `${r.pts} pt · ${r.reb} rb · ${r.ast} as` + (r.pm ? ` · ${r.pm > 0 ? "+" : ""}${r.pm}` : "");
function viewRound() {
  if (gRound == null || !rounds.includes(gRound)) gRound = rounds[rounds.length - 1];
  app.innerHTML = weightsCard() + `
  <section id="v-g">
    <div class="card"><div class="row">
      <label class="ctl">Giornata <select id="g-sel" aria-label="Scegli la giornata">${rounds.slice().reverse().map(r => `<option value="${r}"${r === gRound ? " selected" : ""}>${r}ª giornata</option>`).join("")}</select></label>
      <span class="note" id="g-info" style="margin:0"></span></div></div>
    <div class="card"><h3>Podio</h3><div class="podium" id="g-pod"></div></div>
    <div class="card"><h3>Top 15</h3><ol class="top15" id="g-top"></ol></div>
    <div class="card">
      <h2>Tutti i giocatori della giornata</h2>
      <div class="row"><label class="ctl grow">Squadra <select id="g-team" style="flex:1"><option value="">Tutte</option>${
        T.map((t, i) => [t.short, i]).sort((a, b) => a[0].localeCompare(b[0], "it")).map(([n, i]) => `<option value="${i}"${String(i) === gTeam ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></label></div>
      <div class="tblwrap"><table id="g-tbl"></table></div>
    </div>
    <div class="card" id="g-sc"></div>
  </section>`;
  bindWeights();
  $("#g-sel").onchange = e => { gRound = +e.target.value; renderRound(); };
  $("#g-team").onchange = e => { gTeam = e.target.value; renderRound(true); };
  renderRound();
}
function renderRound(onlyTable) {
  const data = roundData(gRound), byV = data.slice().sort((a, b) => b.voto - a.voto), t = thr.g;
  if (!onlyTable) {
    const ng = G.filter(g => g.round === gRound).length;
    $("#g-info").textContent = `${ng} ${ng == 1 ? "partita" : "partite"} · ${data.length} giocatori`;
    const pod = [byV[1], byV[0], byV[2]], cls = ["p2","p1","p3"], med = [2,1,3];
    $("#g-pod").innerHTML = pod.map((r, i) => r ? `<div class="pod ${cls[i]}"><div class="medal">${med[i]}</div>
      <div class="nm">${esc(r.name)}</div><div class="tm">${r.role ? `<b>${r.role}</b> · ` : ""}${esc(r.team)}</div><div class="vt">${fmt(r.voto)}</div><div class="ln">${line(r)}</div></div>` : "<div></div>").join("");
    const top = byV.slice(0, 15), mx = top.length ? top[0].voto : 1;
    $("#g-top").innerHTML = top.map((r, i) => `<li><span class="k">${i + 1}</span><div><div class="nm">${esc(r.name)} <span class="ln">· ${r.role ? r.role + " · " : ""}${esc(r.team)} ${esc(r.opp)}</span></div>
      <div class="ln">${line(r)} · ${r.min}'</div><div class="bar" style="width:${Math.max(4, r.voto / mx * 100)}%"></div></div><span class="vt">${fmt(r.voto)}</span></li>`).join("");
    scatter($("#g-sc"), "g", data, `Lavoro sporco vs TS% (${gRound}ª giornata)`);
  }
  makeTable($("#g-tbl"), G_COLS(), gState, gTeam === "" ? data : data.filter(r => r.t === +gTeam),
    {rerender:() => renderRound(true), hl:r => r.sporco >= t.sp && r.ts != null && r.ts >= t.ts});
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
      <div class="legend"><span><i style="background:var(--accent)"></i>Lavorano sporco e tirano bene</span><span><i style="background:var(--dot)"></i>Altri giocatori</span><a href="#come-grafico" class="note" style="margin:0">Come si legge?</a></div>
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
    s += `<text class="lbl" x="${cx + (right ? -8 : 8)}" y="${Y(r.sporco) + 3.5}" text-anchor="${right ? "end" : "start"}">${esc(r.name.split(" ").slice(-1)[0])}</text>`;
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
  $(".chips", card).innerHTML = hs.length ? hs.map(r => `<span class="chip"><b>${esc(r.name)}</b> <span>${r.role ? r.role + " · " : ""}${esc(r.team)} · sporco ${fmt(r.sporco)} · TS ${fmt(r.ts, 0)}%</span></span>`).join("")
    : `<span class="note">Nessun giocatore sopra entrambe le soglie.</span>`;
}

/* ---------- COME SI CALCOLA ---------- */
function exTable(lines, total, totalLabel) {
  return `<table>${lines.map(l => `<tr><td>${l[0]}</td><td class="num">${l[1]}</td></tr>`).join("")}
    <tr class="tot"><td>${totalLabel}</td><td class="num">${total}</td></tr></table>`;
}
function viewCome() {
  const lastR = rounds[rounds.length - 1];
  const rd = roundData(lastR).filter(r => r.pmok);
  // esempio voto/val/+/-: miglior voto (pesi di partenza) dell'ultima giornata
  const vEx = rd.slice().sort((a, b) => votoDef(b) - votoDef(a))[0];
  const sEx = rd.slice().sort((a, b) => sporco(b) - sporco(a))[0];
  const gv = r => G[r.g];
  const gameTxt = r => { const g = gv(r); return `${teamShort(g.home)}–${teamShort(g.away)} ${g.sh}-${g.sa}, ${g.round}ª giornata`; };
  // esempio TS% stagione: miglior realizzatore con almeno metà delle partite
  const sd = seasonData(), half = Math.max(1, Math.round(rounds.length / 2));
  const tsP = sd.filter(r => r.gp >= half).sort((a, b) => b.pts - a.pts)[0];
  const tot = {pts:0, fga:0, fgm:0, fta:0, ftm:0, t3m:0, t3a:0, min:0, gp:0};
  const seq = [];
  rows.filter(r => r.p === tsP.p).sort((a, b) => a.g - b.g).forEach(r => { for (const k in tot) if (k !== "gp") tot[k] += r[k]; tot.gp++; seq.push(r); });
  const tsDen = 2 * (tot.fga + 0.44 * tot.fta), tsV = tot.pts / tsDen * 100, fgPct = tot.fgm / tot.fga * 100;
  // esempio forma
  const last5 = seq.slice(-5), seasonAvg = seq.reduce((s, r) => s + votoDef(r), 0) / seq.length, formV = last5.reduce((s, r) => s + votoDef(r), 0) / last5.length;
  const arrow = formV - seasonAvg >= 2 ? "↑" : formV - seasonAvg <= -2 ? "↓" : "=";
  // conteggi profili
  const nRole = P.filter(p => p.role).length, nNaz = P.filter(p => p.ita != null).length, nBirth = P.filter(p => p.birth).length;
  const nIta = P.filter(p => p.ita === 1).length, nStr = P.filter(p => p.ita === 0).length;
  const nU21 = P.filter(p => p.birth && p.birth >= D.u21_from).length;
  const upd = D.updated ? new Date(D.updated).toLocaleString("it-IT", {timeZone:"Europe/Rome", day:"numeric", month:"long", year:"numeric", hour:"2-digit", minute:"2-digit"}) : "–";
  const missDiretta = G.filter(g => !g.pmok).length;
  const L = D.name;
  const pmNote = D.pm_available ? "" : `<p><b>In ${esc(L)} il +/− non è disponibile</b>: diretta.it non pubblica il +/− per questo campionato, quindi vale 0 per tutti. Il voto e il lavoro sporco sono calcolati senza.</p>`;

  app.innerHTML = `<div class="card doc">
    <h2>Come si calcola</h2>
    <p>Qui trovi come nascono i numeri del sito, spiegati semplici e con esempi veri presi dalle partite di ${esc(L)}.</p>
    <div class="toc">${[["voto","Voto"],["pm","+/−"],["sporco","Lavoro sporco"],["ts","TS%"],["grafico","Grafico"],["medie","Medie, per 30', forma"],["val","Valutazione Lega"],["ruoli","Ruoli"],["filtri","Italiani e Under 21"],["fonti","Fonti e aggiornamento"]].map(x => `<a href="#come-${x[0]}">${x[1]}</a>`).join("")}</div>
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
    <p>I pesi (1, 1,5, 0,5…) sono quelli di partenza: puoi cambiarli con i cursori in <b>Pesi del voto</b>, nelle schede Stagione e Giornata. Il pulsante "Ripristina" li riporta come prima. In stagione si mostra il <b>voto medio</b> a partita.</p>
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
    <p>Il boxscore della Lega non lo riporta: lo prendiamo da <b>diretta.it</b>, abbinando i giocatori per squadra e cognome. Per sicurezza controlliamo che i punti del giocatore siano uguali sui due siti: <b>se non coincidono, o se il giocatore manca su diretta.it, il +/− vale 0</b> (in ${esc(L)} succede in ${missDiretta} partite su ${G.length} per l'intera partita, e in qualche caso per singoli giocatori).</p>
    ${pmNote}
    ${vEx ? `<div class="ex"><div class="t">Esempio</div>${esc(vEx.name)} ha chiuso ${esc(gameTxt(vEx))} con +/− ${sgn(vEx.pm, 0)}: con lui in campo la sua squadra ha ${vEx.pm >= 0 ? "segnato" : "subito"} ${Math.abs(vEx.pm)} punti in più ${vEx.pm >= 0 ? "di quelli subiti" : "di quelli segnati"}. Nel voto conta ${sgn(vEx.pm, 0)} × 0,5 = ${sgn(vEx.pm * 0.5)}.</div>` : ""}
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
      <li><b>Per 30 minuti</b>: rapporta le statistiche a 30 minuti giocati, per confrontare chi gioca tanto con chi gioca poco. Formula: valore ÷ minuti × 30. Per non premiare chi gioca 2 minuti e segna 3 punti, in questa vista compaiono solo i giocatori con almeno 10 minuti di media.
        ${tsP ? `<div class="ex"><div class="t">Esempio: ${esc(tsP.name)}</div>${fmt(tot.pts / tot.gp)} punti a partita in ${fmt(tot.min / tot.gp)} minuti → ${fmt(tot.pts / tot.gp)} ÷ ${fmt(tot.min / tot.gp)} × 30 = <b>${fmt(tot.pts / tot.min * 30)} punti per 30 minuti</b>.</div>` : ""}</li>
      <li><b>Forma recente</b>: voto medio delle ultime 5 partite giocate. La freccia ↑ indica almeno 2 punti sopra la sua media stagionale, ↓ almeno 2 sotto, = in linea.
        ${last5.length ? `<div class="ex"><div class="t">Esempio: ${esc(tsP.name)}</div>Ultime 5: ${last5.map(r => fmt(votoDef(r))).join(" · ")} → media <b>${fmt(formV)}</b>; media stagionale ${fmt(seasonAvg)}; differenza ${sgn(formV - seasonAvg)} → <b>${arrow}</b></div>` : ""}</li>
      <li><b>Filtro partite minime</b>: in classifica stagione puoi nascondere chi ha giocato poche partite, così una sola grande serata non basta per finire in cima. Di partenza è metà delle giornate giocate.</li>
      <li><b>Meno di 5 minuti</b>: le partite in cui un giocatore è rimasto in campo meno di 5 minuti non contano, né in giornata né in stagione (non contano nemmeno come partita giocata).</li>
    </ul>
  </div>

  <div class="card doc" id="come-val">
    <h2>Valutazione ufficiale della Lega (Val)</h2>
    <p>È il numero che la Lega pubblica in ogni boxscore: <b>è quella ufficiale</b>, non ricalcolata da noi. Si calcola così:</p>
    <div class="formula-box"><b>Val = punti + rimbalzi + assist + recuperi + stoppate + falli subiti − tiri sbagliati (da 2, da 3, liberi) − palle perse − falli commessi − stoppate subite</b></div>
    <p><b>Differenze con il nostro voto</b>: la Val toglie un punto per ogni tiro sbagliato, quindi punisce chi tira tanto e male; conta i falli; non usa il +/−; dà a tutte le voci lo stesso peso. Il nostro voto invece premia di più gli assist, penalizza di più le palle perse, usa il +/− e non guarda i tiri sbagliati (l'efficienza al tiro la misura la TS%). La colonna "Voto − Val" (nelle prossime versioni) mostra chi il nostro voto premia di più rispetto alla valutazione classica.</p>
    ${vEx ? `<div class="ex"><div class="t">Esempio: ${esc(vEx.name)} in ${esc(gameTxt(vEx))}</div>
      ${exTable([
        [`Punti`, vEx.pts], [`Rimbalzi`, "+" + vEx.reb], [`Assist`, "+" + vEx.ast], [`Recuperi`, "+" + vEx.stl], [`Stoppate`, "+" + vEx.blk],
        [`Falli subiti`, "+" + vEx.fd],
        [`Tiri sbagliati: da 2 ${vEx.t2a - vEx.t2m}, da 3 ${vEx.t3a - vEx.t3m}, liberi ${vEx.fta - vEx.ftm}`, "−" + vEx.miss],
        [`Palle perse`, "−" + vEx.tov], [`Falli commessi`, "−" + vEx.pf], [`Stoppate subite`, "−" + vEx.blka]],
        vEx.pts + vEx.reb + vEx.ast + vEx.stl + vEx.blk + vEx.fd - vEx.miss - vEx.tov - vEx.pf - vEx.blka, "Val calcolata")}
      <p class="note">Val pubblicata dalla Lega: <b>${vEx.val}</b>. Il nostro voto per la stessa partita: ${fmt(votoDef(vEx))}.</p></div>` : ""}
  </div>

  <div class="card doc" id="come-ruoli">
    <h2>Ruoli e sigle</h2>
    <div class="roles"><b>PM</b><span>Playmaker</span><b>G</b><span>Guardia</span><b>AP</b><span>Ala piccola</span><b>AG</b><span>Ala grande</span><b>C</b><span>Centro</span></div>
    <p>La Lega indica i ruoli in un altro modo, a volte doppio. Li traduciamo così: Play → <b>PM</b>; Play/Guardia e Guardia → <b>G</b>; Guardia/Ala → <b>AP</b>; Ala/Centro → <b>AG</b>; Centro → <b>C</b>. Quando la Lega scrive solo "Ala", usiamo l'altezza: <b>sotto i 203 cm AP</b>, da 203 cm in su <b>AG</b>. Se la Lega non ha il ruolo lo prendiamo da diretta.it. Dove non c'è da nessuna parte compare "–".</p>
    <p class="note">${esc(L)}: ruolo disponibile per ${nRole} giocatori su ${P.length}.</p>
  </div>

  <div class="card doc" id="come-filtri">
    <h2>Italiani, stranieri e Under 21</h2>
    <p><b>Italiani / Stranieri</b> segue la regola della Lega: è italiano chi è formato in Italia o ha il passaporto italiano. Usiamo la <b>nazionalità sportiva</b> ("Naz. Sport") che la Lega pubblica nelle rose delle squadre: è proprio quella che conta per il campionato (per esempio un argentino con nazionalità sportiva argentina è straniero, anche se ha origini italiane). Se un giocatore non è più in rosa e la nazionalità sportiva non c'è, usiamo la nazionalità della sua scheda (o di diretta.it). I doppi passaporti con ITA contano come italiani.</p>
    <p><b>Under 21</b>: per la stagione 2026/27 sono i nati <b>dal 1° gennaio 2006</b> in poi. Il regolamento 2026/27 non è pubblicato sul sito della Lega, ma la regola del premio "Miglior Under 21" LNP avanza di un anno ogni stagione (2003 nel 2023/24, 2004 nel 2024/25, 2005 nel 2025/26), quindi per il 2026/27 vale il 2006.</p>
    <p class="note">${esc(L)}: ${nIta} italiani, ${nStr} stranieri, ${P.length - nIta - nStr} senza dato; ${nU21} Under 21 (data di nascita nota per ${nBirth} giocatori su ${P.length}).</p>
  </div>

  <div class="card doc" id="come-fonti">
    <h2>Fonti e aggiornamento</h2>
    <ul>
      <li><b>Lega Nazionale Pallacanestro</b> (legapallacanestro.com): calendario, boxscore di ogni partita (punti, minuti, tiri, rimbalzi, assist, recuperi, palle perse, stoppate, falli, valutazione), rose delle squadre e schede giocatore (ruolo, data di nascita, nazionalità).</li>
      <li><b>diretta.it</b>: +/− di ogni giocatore; ruolo, nazionalità e data di nascita solo quando la Lega non li ha.</li>
    </ul>
    <p>Il sito si aggiorna da solo <b>ogni lunedì alle 9:30</b>. Ultimo aggiornamento di ${esc(L)}: <b>${esc(upd)}</b>.</p>
    <p>Controlliamo ogni volta che i numeri tornino (somma dei punti uguale al risultato, tiri, rimbalzi, 10 partite per giornata, nessuna partita doppia). Le anomalie sono nel file <a href="https://github.com/mattiacremascoli99-app/serie-a2-top/blob/main/data/${esc(D.league)}/anomalie.txt" rel="noopener">anomalie.txt</a>.</p>
  </div>`;
}

/* ---------- navigazione ---------- */
function setTab(v) {
  view = v;
  $$("#tabs button").forEach(b => b.setAttribute("aria-selected", b.dataset.v === v));
}
function render() {
  if (!D) return;
  const y = scrollY;
  if (view === "s") viewSeason(); else if (view === "g") viewRound(); else if (view === "c") viewCome();
  return y;
}
function route() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (h.startsWith("come")) {
    if (view !== "c" || !$("#come-voto")) { setTab("c"); render(); }
    const el = h === "come" ? null : document.getElementById(h);
    if (el) el.scrollIntoView({block:"start"}); else scrollTo(0, 0);
    return;
  }
  const v = h === "giornata" ? "g" : "s";
  if (v !== view || !app.firstElementChild || app.firstElementChild.classList.contains("loading")) { setTab(v); render(); scrollTo(0, 0); }
}
$$("#tabs button").forEach(b => b.onclick = () => {
  const v = b.dataset.v;
  const h = v === "g" ? "#giornata" : v === "c" ? "#come" : "#stagione";
  if (location.hash === h) route(); else location.hash = h;
});
addEventListener("hashchange", route);
let rz, lastW = innerWidth;
addEventListener("resize", () => { if (innerWidth === lastW) return; lastW = innerWidth; clearTimeout(rz); rz = setTimeout(() => { if (view !== "c") render(); }, 150); });

/* ---------- avvio ---------- */
async function start() {
  try {
    const idx = await (await fetch("data/leagues.json", {cache:"no-cache"})).json();
    const key = idx.a2 ? "a2" : Object.keys(idx)[0];
    const data = await (await fetch(`data/${key}.json?v=${encodeURIComponent(idx[key].v)}`)).json();
    prepare(data);
    $("#title").textContent = `${D.name} · Top giocatori`;
    if (D.updated) {
      const d = new Date(D.updated);
      $("#upd").textContent = `Stagione 2026/27 · ${rounds.length} giornate · agg. ${d.toLocaleDateString("it-IT", {day:"numeric", month:"short", timeZone:"Europe/Rome"})}`;
    }
    $("#foot").textContent = `${G.length} partite · ${P.length} giocatori`;
    view = null; route();
  } catch (e) {
    app.innerHTML = `<div class="card empty">Impossibile caricare i dati (${esc(e.message)}). Riprova più tardi.</div>`;
    console.error(e);
  }
}
start();
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js");
})();
