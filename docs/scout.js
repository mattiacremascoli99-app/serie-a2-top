/* Commento tecnico "da scout": archetipo + paragrafo a parole.
   I numeri servono solo a capire lo stile: ogni tratto è un percentile
   rispetto ai giocatori dello stesso ruolo nello stesso campionato. */
(function () {
"use strict";

const ROLE_ORDER = ["PM", "G", "AP", "AG", "C"];
const NEAR = {PM: ["PM", "G"], G: ["G", "PM", "AP"], AP: ["AP", "G", "AG"], AG: ["AG", "AP", "C"], C: ["C", "AG"]};

/* ---- metriche di stile (per 30 minuti o rapporti) ---- */
function metrics(r) {
  const t = r.tot, m = Math.max(1, t.min), k = 30 / m, fga = t.fga;
  return {
    pts: t.pts * k, ast: t.ast * k, reb: t.reb * k, oreb: t.oreb * k, blk: t.blk * k, stl: t.stl * k,
    tov: t.tov * k, fga: (t.fga + 0.44 * t.fta) * k, sporco: t.sporco * k,
    r3: fga >= 15 ? t.t3a / fga : null,                     // quota di tiri da tre
    ftr: fga >= 15 ? t.fta / fga : null,                    // liberi tentati rispetto ai tiri
    p2: t.t2a >= 15 ? t.t2m / t.t2a : null,
    p3: t.t3a >= 20 ? t.t3m / t.t3a : null,
    ts: r.tsa >= 25 ? r.ts : null,
    atr: (t.ast + 1) / (t.tov + 1),
    pm: r.pm, min: r.min,
    vpm: t.voto / m,                                        // rendimento per minuto
    cv: r.vsd != null && r.voto > 3 && r.gp >= 6 ? r.vsd / r.voto : null,
  };
}
const KEYS = ["pts", "ast", "reb", "oreb", "blk", "stl", "tov", "fga", "sporco", "r3", "ftr", "p2", "p3", "ts", "atr", "pm", "min", "vpm", "cv"];

function pctOf(v, arr) {
  if (v == null || !arr.length) return null;
  let lo = 0, eq = 0;
  for (const x of arr) { if (x < v) lo++; else if (x === v) eq++; }
  return Math.round((lo + eq / 2) / arr.length * 100);
}

/* prepara i "pool" di confronto: ruolo nel campionato (e ruoli vicini se sono pochi) */
function prepare(list, opts) {
  const reg = list.filter(r => r.gp >= 3 && r.min >= 10);
  const M = new Map(list.map(r => [r.key, metrics(r)]));
  const pool = {};
  const vals = rs => { const o = {}; for (const k of KEYS) o[k] = rs.map(r => M.get(r.key)[k]).filter(x => x != null && isFinite(x)); return o; };
  for (const role of ROLE_ORDER) {
    let rs = reg.filter(r => r.role === role);
    if (rs.length < 12) rs = reg.filter(r => NEAR[role].includes(r.role));
    pool[role] = vals(rs);
  }
  pool._all = vals(reg);
  return {M, pool, pm: !!opts.pm, league: opts.league, name: opts.name};
}

/* ---- varianti deterministiche: stesso giocatore, stesso testo; giocatori simili, frasi diverse ---- */
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function picker(key) { let n = 0; return arr => arr[(hash(key + "|" + (n++)) % arr.length)]; }

/* ---- archetipi: gate (condizione) + punteggio; vince il punteggio più alto ---- */
const R = (role, ...rs) => rs.includes(role);
const ARCH = [
  {k: "pg_puro", name: "Playmaker puro", roles: ["PM", "G"],
   s: p => p.ast >= 70 && p.atr >= 55 && p.pts <= 65 ? (p.ast + p.atr) / 2 + 6 : null},
  {k: "pg_scorer", name: "Playmaker realizzatore", roles: ["PM", "G"],
   s: p => p.ast >= 65 && p.pts >= 65 ? (p.ast + p.pts) / 2 + 4 : null},
  {k: "pg_risk", name: "Regista creativo ma rischioso", roles: ["PM", "G", "AP"],
   s: p => p.ast >= 65 && p.tov >= 75 && p.atr < 50 ? (p.ast + p.tov) / 2 : null},
  {k: "combo", name: "Combo guard realizzatrice", roles: ["PM", "G"],
   s: p => p.pts >= 70 && p.fga >= 60 && p.ast >= 35 && p.ast < 70 ? (p.pts + p.fga) / 2 : null},
  {k: "tiratore", name: "Tiratore puro", roles: ["G", "AP", "PM"],
   s: p => p.r3 >= 75 && p.p3 >= 60 ? (p.r3 + p.p3) / 2 + 2 : null},
  {k: "3d", name: "3&D", roles: ["G", "AP", "AG"],
   s: p => p.r3 >= 60 && p.p3 >= 50 && (p.stl >= 60 || p.sporco >= 60) && p.pts <= 70 ? (p.r3 + Math.max(p.stl, p.sporco)) / 2 + 2 : null},
  {k: "slasher_g", name: "Guardia che attacca il ferro", roles: ["PM", "G"],
   s: p => p.ftr >= 75 && p.r3 <= 55 ? (p.ftr + (100 - p.r3)) / 2 : null},
  {k: "terminale", name: "Terminale offensivo", roles: ["PM", "G", "AP", "AG", "C"],
   s: p => p.pts >= 80 && p.fga >= 75 && p.ast <= 55 ? (p.pts + p.fga) / 2 + 3 : null},
  {k: "ala_tiratrice", name: "Ala tiratrice", roles: ["AP", "AG"],
   s: p => p.r3 >= 70 && p.p3 >= 55 ? (p.r3 + p.p3) / 2 + 2 : null},
  {k: "ala_ferro", name: "Ala che attacca il ferro", roles: ["AP", "AG"],
   s: p => p.ftr >= 70 && p.r3 <= 55 ? (p.ftr + p.pts) / 2 : null},
  {k: "lungo_completo", name: "Lungo completo", roles: ["AG", "C"],
   s: p => p.pts >= 65 && p.reb >= 55 && p.ast >= 60 && p.r3 <= 50 ? (p.pts + p.reb + p.ast) / 3 + 4 : null},
  {k: "ala_tuttofare", name: "Ala tuttofare", roles: ["AP", "AG"],
   s: p => p.pts >= 50 && p.reb >= 55 && p.ast >= 55 ? (p.pts + p.reb + p.ast) / 3 + 3 : null},
  {k: "stretch", name: "Stretch four", roles: ["AG", "C"],
   s: p => p.r3 >= 70 && (p.p3 == null || p.p3 >= 45) ? (p.r3 + (p.p3 || 50)) / 2 + 3 : null},
  {k: "lungo_area", name: "Lungo efficiente da area", roles: ["AG", "C"],
   s: p => p.r3 <= 40 && p.p2 >= 60 && p.ts >= 55 ? (p.p2 + p.ts + p.reb) / 3 + 3 : null},
  {k: "centro_area", name: "Centro d'area", roles: ["C", "AG"],
   s: p => p.r3 <= 35 && p.pts >= 60 && p.fga >= 55 ? (p.pts + (100 - p.r3)) / 2 : null},
  {k: "rim", name: "Rim protector", roles: ["C", "AG"],
   s: p => p.blk >= 80 ? p.blk + 2 : null},
  {k: "energia", name: "Lungo di energia", roles: ["AG", "C"],
   s: p => p.oreb >= 70 && p.fga <= 55 ? (p.oreb + p.sporco) / 2 + 2 : null},
  {k: "lungo_passatore", name: "Lungo passatore", roles: ["AG", "C"],
   s: p => p.ast >= 80 && p.atr >= 50 ? p.ast : null},
  {k: "rimbalzista", name: "Rimbalzista", roles: ["AP", "AG", "C"],
   s: p => p.reb >= 80 && p.pts <= 55 ? p.reb : null},
  {k: "ladro", name: "Difensore sulle linee di passaggio", roles: ["PM", "G", "AP", "AG"],
   s: p => p.stl >= 85 && p.pts <= 65 ? p.stl - 3 : null},
  {k: "sistema", name: "Giocatore di sistema", roles: ["PM", "G", "AP", "AG", "C"],
   s: p => p.sporco >= 60 && p.fga <= 40 ? (p.sporco + (100 - p.fga)) / 2 : null},
  {k: "panchina", name: "Energia dalla panchina", roles: ["PM", "G", "AP", "AG", "C"],
   s: (p, r) => r.min < 18 && p.vpmL >= 70 ? p.vpmL - 4 : null},
  {k: "rotazione", name: "Giocatore di rotazione", roles: ["PM", "G", "AP", "AG", "C"], s: () => 40},
];

/* ---- frasi ---- */
const INTRO = {
  pg_puro: ["Playmaker classico, che pensa prima a passare che a tirare.", "Regista nel senso pieno del termine: la palla nelle sue mani serve a far giocare gli altri.", "Point guard d'ordine, più organizzatore che realizzatore."],
  pg_scorer: ["Playmaker che sa fare due cose: costruire per i compagni e prendersi i suoi tiri.", "Regista con istinto da realizzatore, capace di passare da organizzatore a primo terminale.", "Guardia di gestione che però non rinuncia a segnare: doppia minaccia con la palla in mano."],
  pg_risk: ["Creatore di gioco ad alto rischio: inventa molto, ma qualche pallone lo regala.", "Regista fantasioso, che cerca spesso il passaggio difficile.", "Giocatore di idee: muove la palla con coraggio, a volte più del necessario."],
  combo: ["Combo guard che gioca per attaccare il canestro avversario.", "Guardia con la licenza di tirare: costruisce, ma soprattutto si mette in proprio.", "Esterno realizzatore che si prende responsabilità offensive importanti."],
  tiratore: ["Tiratore vero, uno di quelli che i difensori non possono lasciare soli.", "Specialista del tiro da fuori: la sua arma principale è il perimetro.", "Esterno che vive dietro la linea da tre e allarga il campo per tutti."],
  "3d": ["Profilo da 3&D: tira da fuori e porta il suo contributo anche nella metà campo difensiva.", "Esterno di complemento, prezioso perché unisce tiro da tre e lavoro difensivo.", "Giocatore che fa le due cose che servono a ogni squadra: spaziare il campo e sporcare le linee avversarie."],
  slasher_g: ["Guardia che preferisce la penetrazione al tiro da fuori.", "Esterno che attacca il ferro e cerca il contatto.", "Giocatore di rottura: punta l'area e si guadagna tanti viaggi in lunetta."],
  terminale: ["Terminale offensivo puro: in campo per segnare.", "Realizzatore, uno a cui si dà la palla quando bisogna fare canestro.", "Prima opzione offensiva, con un volume di tiri da leader."],
  ala_tiratrice: ["Ala tiratrice, che dà pericolosità dal perimetro anche da posizioni di ala.", "Ala che si apre sul perimetro e punisce gli aiuti.", "Esterno di taglia da ala con una mano affidabile da fuori."],
  ala_ferro: ["Ala che attacca il ferro e cerca il contatto più che il tiro da fuori.", "Ala di penetrazione: preferisce andare dentro che fermarsi sul perimetro.", "Giocatore che gioca in verticale verso il canestro e vive di falli subiti."],
  lungo_completo: ["Lungo completo, punto di riferimento della squadra vicino a canestro.", "Interno di qualità, che segna dentro l'area e sa anche servire i compagni.", "Lungo a tutto tondo: segna, passa e lavora sotto i tabelloni."],
  ala_tuttofare: ["Ala tuttofare, che riempie il campo in ogni sua voce.", "Giocatore completo per il ruolo: segna, prende rimbalzi e passa la palla.", "Ala versatile, che dà contributi in ogni zona del campo."],
  stretch: ["Stretch four: un lungo che si apre sul perimetro.", "Lungo moderno, che allarga il campo con il tiro da fuori.", "Lungo perimetrale, che porta il suo difensore lontano dal canestro."],
  lungo_area: ["Lungo concreto, che sa stare al suo posto.", "Lungo efficiente, che sfrutta bene i palloni che riceve vicino a canestro.", "Interno solido e poco appariscente, che converte con regolarità."],
  centro_area: ["Centro d'area, punto di riferimento offensivo vicino al canestro.", "Lungo di post, a cui si porta palla dentro per segnare.", "Interno con vocazione realizzativa: vuole la palla in area."],
  rim: ["Rim protector: la sua presenza vicino al ferro cambia i tiri avversari.", "Lungo difensivo, che intimidisce in area con le stoppate.", "Protettore del ferro, prima ancora che attaccante."],
  energia: ["Lungo di energia, che vive di rimbalzi offensivi e seconde opportunità.", "Lungo di fatica, che porta intensità e possessi in più.", "Interno di sostanza, che fa il lavoro duro sotto i tabelloni."],
  lungo_passatore: ["Lungo con visione di gioco, raro per il ruolo.", "Interno che sa passare la palla: dal post o dal gomito coinvolge i compagni.", "Lungo playmaker, che fa girare l'attacco anche da sotto."],
  rimbalzista: ["Rimbalzista prima di tutto: il suo impatto passa dai tabelloni.", "Giocatore di rimbalzo, che dà alla squadra il controllo dei possessi.", "Specialista dei rimbalzi, poco coinvolto in attacco."],
  ladro: ["Esterno dalle mani attive, che legge bene le linee di passaggio.", "Giocatore che vive di anticipi e palle rubate.", "Difensore sulle linee di passaggio, sempre pronto a sporcare i palloni."],
  sistema: ["Giocatore di sistema: fa quello che non si vede.", "Uomo squadra, che porta sostanza anche toccando pochi palloni.", "Giocatore di complemento, prezioso per il lavoro sporco più che per i punti."],
  panchina: ["Energia dalla panchina: in pochi minuti lascia il segno.", "Cambio che rende molto nel tempo che ha a disposizione.", "Giocatore da uscita dalla panchina, con un impatto superiore ai suoi minuti."],
  rotazione: ["Giocatore di rotazione, senza un tratto statistico dominante.", "Profilo di complemento, che fa un po' di tutto senza eccellere in una voce.", "Giocatore di rotazione dal profilo equilibrato."],
};
// tratti: condizione (percentili nel ruolo) e frasi
const TRAITS = [
  {k: "tiro3", c: p => p.r3 >= 70 && p.p3 >= 55 && p.fga >= 30, t: ["Il tiro da tre è una parte grande del suo gioco, e lo converte bene: obbliga la difesa ad allargarsi.", "Si prende tanti tiri da fuori e li segna con buona continuità, allargando il campo per i compagni.", "Dal perimetro è una minaccia reale, per volume e per resa."]},
  {k: "tiro3_vol", c: p => p.r3 >= 70 && p.p3 != null && p.p3 < 35, t: ["Cerca spesso il tiro da tre, ma con una resa che per ora non giustifica il volume.", "Tira molto da fuori, forse più di quanto la percentuale consiglierebbe."]},
  {k: "ferro", c: p => p.ftr >= 75, t: ["Attacca il ferro e cerca il contatto: arriva spesso in lunetta.", "Gioca verso il canestro e si guadagna tanti tiri liberi.", "Preferisce la via dell'area, dove si procura falli e viaggi in lunetta."]},
  {k: "vicino", c: p => p.r3 <= 25 && p.p2 >= 60, t: ["Vive vicino al canestro: prende tiri ad alta percentuale e raramente forza.", "Gioca dentro l'area e converte con regolarità i palloni che riceve.", "Si muove nella zona del ferro, dove sceglie tiri facili e li segna."]},
  {k: "regia", c: p => p.ast >= 70 && p.atr >= 60, t: ["Distribuisce con ordine e perde pochi palloni: mette in ritmo i compagni.", "Passatore affidabile, che coinvolge i compagni senza rischiare troppo.", "Muove la palla con giudizio: tanti assist e pochi errori."]},
  {k: "rischio", c: p => p.ast >= 60 && p.tov >= 75, t: ["Crea tanto, ma il prezzo sono le palle perse: va gestito con un sistema che ne limiti i rischi.", "Con la palla in mano prende iniziative, e non tutte vanno a buon fine.", "Le palle perse sono il rovescio della medaglia della sua creatività."]},
  {k: "leader", c: p => p.pts >= 85 && p.fga >= 80 && p.ts >= 60, t: ["È un riferimento offensivo: si prende tante conclusioni e le converte con efficienza.", "Tanti tiri e tanta resa: in attacco la palla passa spesso da lui, con buoni risultati.", "Volume offensivo da leader, senza sacrificare l'efficienza."]},
  {k: "segna", c: p => p.pts >= 75 && p.ast <= 45, t: ["Gioca per segnare più che per coinvolgere: quando ha la palla, cerca il canestro.", "Terminale più che regista: i suoi possessi finiscono spesso con un tiro.", "Ha in testa soprattutto il canestro, molto meno il passaggio."]},
  {k: "efficiente", c: p => p.ts >= 75 && p.fga >= 40, t: ["Molto efficiente: segna senza sprecare possessi.", "Sceglie bene i tiri e ne converte una quota alta.", "L'efficienza al tiro è uno dei suoi punti forti."]},
  {k: "inefficiente", c: p => p.ts != null && p.ts <= 25 && p.fga >= 50, t: ["L'efficienza al tiro è il suo limite: per segnare consuma molti possessi.", "Si prende tanti tiri, ma la resa non è all'altezza del volume.", "Deve migliorare la selezione: troppi tiri per i punti che produce."]},
  {k: "oreb", c: p => p.oreb >= 75, t: ["Lavora tanto a rimbalzo offensivo e regala alla squadra possessi in più.", "Presente sotto il canestro avversario: le seconde opportunità passano spesso da lui.", "Va a rimbalzo d'attacco con continuità, dando energia e possessi supplementari."]},
  {k: "reb", c: p => p.reb >= 80 && !(p.oreb >= 75), t: ["Controlla bene i tabelloni, soprattutto in difesa.", "A rimbalzo è sopra la media del ruolo: chiude i possessi avversari.", "Rimbalzista affidabile per il suo ruolo."]},
  {k: "blk", c: p => p.blk >= 80, t: ["Protegge il ferro: le sue stoppate intimidiscono chi entra in area.", "Vicino al canestro è un deterrente, con stoppate sopra la media del ruolo.", "Porta protezione del ferro, una qualità che non si insegna."]},
  {k: "stl", c: p => p.stl >= 80, t: ["Mani attive: legge le linee di passaggio e ruba palloni.", "Sporca molti palloni e trasforma la difesa in transizione.", "Anticipa bene: i recuperi sono un tratto distintivo."]},
  {k: "sporco", c: p => p.sporco >= 70 && p.fga <= 45, t: ["Fa quello che non finisce sul tabellino dei punti: rimbalzi, recuperi, palloni vaganti.", "Porta lavoro sporco senza chiedere palloni in attacco.", "Il suo valore è nelle piccole cose che non finiscono a referto."]},
  {k: "pm", c: (p, r, X) => X.pm && p.pm >= 75 && p.pts <= 50, t: ["Dai numeri sembra che la squadra giri meglio quando è in campo, anche se segna poco.", "Il +/− lo premia più dei suoi punti: con lui in campo la squadra rende di più.", "Il suo impatto si vede più nel risultato della squadra che nelle sue cifre personali."]},
];
// cosa gli manca
const GAPS = [
  {k: "no_crea", c: (p, a) => !["pg_puro", "pg_scorer", "pg_risk", "lungo_passatore", "ala_tuttofare", "lungo_completo"].includes(a) && p.ast <= 30, t: ["Non è un creatore di gioco: rende al meglio se c'è qualcuno che lo serve, non quando deve costruire da solo.", "Poco coinvolto nella costruzione: ha bisogno di compagni che gli creino il tiro.", "Non crea per gli altri: il suo gioco dipende da chi gli porta la palla."]},
  {k: "no_tiro", c: (p, a, r) => ["PM", "G", "AP"].includes(r.role) && p.r3 != null && (p.r3 <= 20 || (p.p3 != null && p.p3 <= 20)), t: ["Il tiro da fuori non è un'arma: le difese possono concedergli spazio sul perimetro.", "Dal perimetro non spaventa, e questo può togliere spazio ai compagni.", "Gli manca il tiro da tre come minaccia costante."]},
  {k: "no_reb", c: (p, a, r) => ["AG", "C"].includes(r.role) && p.reb <= 25, t: ["Per un lungo, a rimbalzo dà meno del previsto.", "Non è un rimbalzista: accanto a lui serve un lungo che chiuda i tabelloni.", "Il rimbalzo non è il suo punto forte, e nel ruolo pesa."]},
  {k: "perse", c: p => p.tov >= 80 && p.ast < 60, t: ["Perde più palloni di quanto il suo ruolo giustifichi.", "Le palle perse sono da tenere sotto controllo.", "Deve ridurre gli errori con la palla in mano."]},
  {k: "poco_tiro", c: p => p.fga <= 20 && p.pts <= 25, t: ["In attacco è poco coinvolto: raramente si prende un tiro.", "Offensivamente resta ai margini dell'azione.", "Non cerca il canestro: in attacco serve soprattutto da comprimario."]},
];
const FIT = {
  pg_puro: ["Ideale per guidare una squadra con più realizzatori da servire.", "Rende al meglio con tiratori e lunghi che finiscano le sue giocate.", "Perfetto come regista di un quintetto con terminali già definiti."],
  pg_scorer: ["Può essere il motore offensivo di una squadra, sia come regista sia come prima opzione.", "Ideale per un attacco che passa molto dalle sue mani.", "Utile in un sistema che gli lasci libertà di scegliere tra tiro e passaggio."],
  pg_risk: ["Rende meglio con compagni affidabili al tiro e una struttura che limiti le palle perse.", "Va inserito in un sistema ordinato, che valorizzi le sue idee.", "Accanto a un esterno solido nella gestione può dare il meglio."],
  combo: ["Ideale accanto a un playmaker che costruisca, lasciandogli il ruolo di realizzatore.", "Può essere la prima o seconda opzione offensiva di una squadra.", "Rende di più se non deve occuparsi della regia."],
  tiratore: ["Perfetto in un attacco con un creatore che lo trovi libero.", "Prezioso in quintetti che hanno bisogno di spaziature.", "Va servito sugli scarichi: lì è letale."],
  "3d": ["Il tipo di esterno che si integra in qualsiasi quintetto.", "Ideale accanto a creatori di gioco che hanno bisogno di spazio.", "Ruolo ideale: quarta o quinta opzione offensiva, con compiti difensivi."],
  slasher_g: ["Rende di più con lunghi che sappiano aprirsi e liberare l'area.", "Ideale in un attacco che crea spazio per le penetrazioni.", "Accanto a buoni tiratori le sue penetrazioni diventano più pericolose."],
  terminale: ["Va messo nelle condizioni di ricevere: accanto a lui serve chi crei.", "Ideale come prima opzione offensiva, con un regista che lo coinvolga.", "Squadra ideale: un playmaker ordinato e lunghi che lavorino per lui."],
  ala_tiratrice: ["Utile accanto a un lungo d'area, per non intasare il pitturato.", "Rende bene in attacchi che muovono la palla e cercano il tiro aperto.", "Prezioso in quintetti che vogliono cinque giocatori pericolosi."],
  ala_ferro: ["Ideale con lunghi che si allarghino e lascino libera l'area.", "Rende meglio in un attacco con buoni tiratori sui lati.", "Utile per mettere pressione al ferro e caricare di falli la difesa."],
  lungo_completo: ["Ideale come lungo titolare e terminale offensivo, accanto a esterni che sappiano trovarlo.", "Può essere il centro di gravità dell'attacco, da servire con continuità in area.", "Rende al meglio come primo riferimento interno, con tiratori intorno."],
  ala_tuttofare: ["Utile per tenere in equilibrio quintetti diversi.", "Il tipo di ala che un allenatore usa in più situazioni.", "Ideale per coprire più compiti nella stessa partita."],
  stretch: ["Ideale accanto a un centro d'area o in quintetti che vogliono spazio per le penetrazioni.", "Apre l'area per esterni che attaccano il ferro.", "Rende di più accanto a un lungo che domina sotto canestro."],
  lungo_area: ["Ideale come lungo titolare accanto a un playmaker che sappia coinvolgerlo.", "Rende al meglio con esterni che lo cercano dentro l'area.", "Perfetto per un sistema che usa il pick and roll e i tagli verso il ferro."],
  centro_area: ["Ideale con tiratori intorno che gli lascino spazio in area.", "Va servito con continuità: lì può essere un riferimento.", "Rende di più accanto a un'ala che si apra sul perimetro."],
  rim: ["Ideale come ancora difensiva della squadra.", "Rende di più con esterni aggressivi in difesa, sapendo che dietro c'è lui.", "Utile a squadre che vogliono proteggere l'area."],
  energia: ["Ideale per dare intensità, da titolare o in uscita dalla panchina.", "Utile accanto a un lungo più tecnico.", "Il tipo di lungo che cambia l'inerzia di una partita."],
  lungo_passatore: ["Ideale in un attacco che passa dal post alto e dai tagli.", "Rende bene con esterni che tagliano verso il canestro.", "Utile per far girare la palla nei momenti di stallo."],
  rimbalzista: ["Ideale accanto a lunghi più offensivi.", "Utile per dare controllo dei possessi a una squadra piccola.", "Rende accanto a realizzatori che hanno bisogno di qualcuno che chiuda i tabelloni."],
  ladro: ["Ideale in una squadra che vuole correre dopo il recupero.", "Utile per alzare la pressione sulla palla.", "Rende in un sistema difensivo aggressivo."],
  sistema: ["Il tipo di giocatore che gli allenatori apprezzano più dei tifosi.", "Ideale in un gruppo che ha già i suoi realizzatori.", "Prezioso come collante tra quintetto e panchina."],
  panchina: ["Merita di essere testato con più spazio.", "Da valutare con un minutaggio maggiore: può reggere un ruolo più grande?", "Utile come cambio, e forse pronto per qualcosa in più."],
  rotazione: ["Utile come giocatore di rotazione, da inserire dove la squadra ha bisogno.", "Può coprire minuti senza snaturare il sistema.", "Ruolo naturale: rotazione affidabile."],
};

// stira i percentili lontano da 50: con "slack" > 1 le soglie diventano più facili da superare
const view = (p, slack) => new Proxy(p, {get: (o, k) => o[k] == null ? 50 : Math.max(0, Math.min(100, 50 + (o[k] - 50) * slack))});
function archetype(p, r) {
  const role = r.role || "AP";
  for (const slack of [1, 1.2, 1.4]) {
    let best = null;
    const q = view(p, slack);
    for (const a of ARCH) {
      if (a.k === "rotazione") continue;
      if (!a.roles.includes(role)) continue;
      const v = a.s(q, r);
      if (v == null) continue;
      const score = v + (a.roles[0] === role ? 2 : 0);
      if (!best || score > best.score) best = {a, score};
    }
    if (best) return best.a;
  }
  return ARCH.find(a => a.k === "rotazione");
}
const SKIPS = {lungo_completo: ["vicino"], tiratore: ["tiro3"], ala_tiratrice: ["tiro3"], stretch: ["tiro3"], slasher_g: ["ferro"], ala_ferro: ["ferro"],
  lungo_area: ["vicino"], centro_area: ["vicino"], rim: ["blk"], energia: ["oreb"], ladro: ["stl"], sistema: ["sporco"],
  pg_puro: ["regia"], pg_risk: ["rischio"], rimbalzista: ["reb"], terminale: ["segna"]};
const FILL = [
  "Ha avuto pochi minuti per mostrare con chiarezza il suo stile.",
  "Dai numeri non emerge ancora una specialità netta.",
  "Il suo ruolo in squadra sembra più di supporto che da protagonista.",
  "Nei minuti che gioca tende a non cambiare l'equilibrio della squadra.",
];
function describe(r, X, salt = 0) {
  const m = X.M.get(r.key), pool = r.role && X.pool[r.role] ? X.pool[r.role] : X.pool._all;
  const p = {};
  for (const k of KEYS) p[k] = pctOf(m[k], pool[k]);
  p.vpmL = pctOf(m.vpm, X.pool._all.vpm);
  const pick = picker(r.key + X.league + (salt ? "#" + salt : ""));
  const A = archetype(p, r), q = view(p, 1);
  const SKIP = SKIPS[A.k] || [];
  const strength = {tiro3: q.r3 + q.p3, tiro3_vol: q.r3, ferro: q.ftr * 2, vicino: q.p2 * 2, regia: q.ast + q.atr, rischio: q.tov * 2,
    segna: q.pts * 2, efficiente: q.ts * 2, inefficiente: 200 - q.ts * 2, oreb: q.oreb * 2, reb: q.reb * 2, blk: q.blk * 2, stl: q.stl * 2,
    sporco: q.sporco * 2, pm: q.pm * 2, leader: q.pts * 2 + 5};
  // tratti netti; se sono pochi, anche quelli più sfumati (soglie un po' più basse)
  let traits = TRAITS.filter(t => t.c(q, r, X));
  if (traits.length < 2) { const q2 = view(p, 1.25); traits = traits.concat(TRAITS.filter(t => !traits.includes(t) && t.c(q2, r, X))); }
  traits.sort((a, b) => strength[b.k] - strength[a.k]);
  const intro = pick(INTRO[A.k]);
  const mid = [], used = new Set(SKIP);
  const core = TRAITS.find(t => SKIP.includes(t.k) && t.c(view(p, 1.25), r, X));
  if (core) mid.push(pick(core.t));
  for (const t of traits) {
    if (mid.length >= 3) break;
    if (used.has(t.k) || (t.k === "efficiente" && (used.has("inefficiente") || used.has("leader")))) continue;
    mid.push(pick(t.t)); used.add(t.k);
  }
  const gap = GAPS.find(g => g.c(q, A.k, r) && !(g.k === "no_crea" && used.has("regia")));
  if (used.has("leader")) used.add("efficiente");
  const ctx = [];
  if (r.nForma >= 3 && r.gp >= 6) {
    const d = r.forma - r.voto, th = Math.max(4, 0.3 * Math.abs(r.voto));
    if (d >= th) ctx.push(pick(["Sta attraversando un momento molto positivo: nelle ultime partite rende sopra il suo standard.", "In crescita nelle ultime uscite.", "Le ultime partite lo mostrano in forma, sopra il suo rendimento medio."]));
    else if (d <= -th) ctx.push(pick(["Nelle ultime partite è in calo rispetto al suo standard.", "Momento meno brillante: le ultime uscite sono sotto la sua media.", "Da monitorare: il rendimento recente è sceso."]));
  }
  if (!ctx.length && p.cv != null) {
    if (p.cv <= 25) ctx.push(pick(["Affidabile nel tempo, senza grandi alti e bassi.", "Rendimento costante da una partita all'altra.", "Dà garanzie di continuità."]));
    else if (p.cv >= 80) ctx.push(pick(["Rendimento altalenante: alterna partite di alto livello a serate anonime.", "Ancora discontinuo da una partita all'altra.", "Capace di grandi partite, ma non sempre con continuità."]));
  }
  const tail = [];
  if (r.gp < 5 || r.totMin < 100) tail.push(pick(["Profilo da confermare, poche partite giocate.", "Profilo da confermare: poche partite giocate."]));
  if (X.league === "b") tail.push(pick(["Da verificare contro avversari di livello superiore.", "Profilo da verificare contro avversari di livello superiore.", "Tutto da verificare contro avversari di livello superiore."]));
  const fit = pick(FIT[A.k]);
  // 4-6 frasi: intro + tratti + lacuna + momento + dove rende meglio + chiusure
  const room = 6 - 2 - tail.length;   // intro e "dove rende" sempre presenti
  const extras = (gap ? [pick(gap.t)] : []).concat(ctx);
  const midAll = mid.slice(0, Math.max(1, room - extras.length)).concat(extras).slice(0, room);
  const out = [intro].concat(midAll, [fit], tail);
  let f = hash(r.key + "fill") % FILL.length;
  while (out.length < 4) out.splice(out.length - 1 - tail.length, 0, FILL[f++ % FILL.length]);
  return {arch: A.name, archKey: A.k, text: out.join(" "), pct: p};
}
// tutti i giocatori di un campionato, senza testi identici
function describeAll(list, X) {
  const seen = new Set(), out = new Map();
  for (const r of list.slice().sort((a, b) => b.totMin - a.totMin)) {
    let s, salt = 0;
    do { s = describe(r, X, salt++); } while (seen.has(s.text) && salt < 25);
    seen.add(s.text); out.set(r.key, s);
  }
  return out;
}

window.LNPSCOUT = {prepare, describe, describeAll, ARCH};
})();
