/* Rechenkern des Immo-Rechners. Keine Abhängigkeiten, läuft im Browser und in Node (für Tests).
 * Rechtsstand 2026: ESt-Tarif §32a EStG, Soli-Freigrenze 20.350 €, AfA §7 Abs. 4/5a, Sonder-AfA §7b, §23 EStG.
 * Vereinfachungen stehen in README.md.
 */
(function (root) {
  "use strict";

  const GREST = { BW: 5, BY: 3.5, BE: 6, BB: 6.5, HB: 5.5, HH: 5.5, HE: 6, MV: 6, NI: 5, NW: 6.5, RP: 5,
                  SL: 6.5, SN: 5.5, ST: 5, SH: 6.5, TH: 5 };
  const LAENDER = { BW: "Baden-Württemberg", BY: "Bayern", BE: "Berlin", BB: "Brandenburg", HB: "Bremen",
                    HH: "Hamburg", HE: "Hessen", MV: "Mecklenburg-Vorpommern", NI: "Niedersachsen",
                    NW: "Nordrhein-Westfalen", RP: "Rheinland-Pfalz", SL: "Saarland", SN: "Sachsen",
                    ST: "Sachsen-Anhalt", SH: "Schleswig-Holstein", TH: "Thüringen" };

  const STANDARD = {
    name: "Neues Objekt", ort: "", typ: "ETW", notiz: "",
    adresse: "", kaeufer: "", exposeObjekt: "", exposeLage: "",   // Käufer = id aus dem Profil, leer = man selbst
    exposeMikro: "", exposeErreichbar: "", exposeZustand: "", exposeMarktmiete: "", exposeAngebot: "",
    vergleichspreisQm: 0, marktFaktor: 0,   // nur fürs Exposé (Marktwertermittlung), 0 = nicht angegeben
    exposeZitat: "", exposeZitatQuelle: "", exposeEntwicklung: "", exposeVermietung: "", exposeMarktwert: "", exposeKonditionen: "", grundstueck: 0,
    // Persönlich
    zve: 60000, veranlagung: "einzel", kirche: 0, einkommenSteigerung: 0, grenzManuell: null,
    // Objekt und Kauf
    bundesland: "BE", wohnflaeche: 60, baujahr: 1995,
    kaufpreis: 220000, makler: 3.57, notar: 2.0, grestManuell: null, inventar: 0, bodenanteil: 25, renovierung: 0,
    erstattung: 0,   // Zuschuss des Verkäufers zu den Nebenkosten in €, mindert Gesamt- und Anschaffungskosten
    // Miete
    kaltmiete: 720, nebenEinnahmen: 0, mietsteigerung: 1.5, mietausfall: 2,
    // Kosten (Monat, außer wo anders vermerkt)
    hausgeldUml: 160, hausgeldNichtUml: 90, instandhaltungEigen: 0, verwaltungSE: 0, kostensteigerung: 2, sonstigeWK: 300,
    // Mietausfall und eigene Instandhaltung sind Risikopuffer, kein Geld, das fließt: nur im Stresstest (true = doch mitrechnen)
    pufferImCf: false,
    // Finanzierung
    // Standard seit 17.10.2026: 4,5 % Zins, 1,5 % Tilgung (vorsichtig, bis eine Zusage der Bank da ist)
    eigenkapital: 30000, d1Zins: 4.5, d1Tilgung: 1.5, d1Bindung: 10, anschlussZins: 4.5, anschlussTilgung: 2,
    vfeZinsdiff: 0.7,   // Vorfälligkeit: Zinsschaden der Bank in % p. a. (Vertragszins minus Wiederanlagezins), 0 = ohne
    d2Betrag: 0, d2Zins: 2.5, d2Tilgung: 2, d2TilgFrei: 0,
    // Verkäuferdarlehen (Teil des Kaufpreises stundet der Verkäufer), mindert das Bankdarlehen. Tilgung 0 = endfällig
    d3Betrag: 0, d3Anteil: 0, d3Zins: 0, d3Tilgung: 0, d3TilgFrei: 0,   // d3Anteil: % vom (Szenario-)Kaufpreis, wenn kein Betrag
    // AfA
    afaArt: "auto", sonderAfa7b: false, afaManuell: null,
    // Prognose
    jahre: 20, wertsteigerung: 2, verkaufskosten: 3, etfRendite: 6, startjahr: 2026,
    leerFaktor: 20,   // Verkauf nach Auszug: Faktor auf die Jahresnettokaltmiete der Neuvermietung (0 = aus)
    bewertung: "wert",   // Verkaufspreis: "wert" = Kaufpreis × Wertsteigerung, "faktor" = Verkaufsfaktor × Soll-JNKM (MFH)
    verkaufFaktor: null, // nur bei "faktor", leer = Faktor beim Kauf (Kaufpreis / Soll-JNKM)
    // Ereignisse (Auszug, Neuvermietung, Mieterhöhung …, eine Liste je Objekt) und Szenarien: jedes wählt Ereignisse aus und darf
    // Eingaben abweichend setzen (Kaufpreis, Eigenkapital, Verkäuferdarlehen …). szenario = aktives, -1 = wie gehabt. Dazu Maßnahmen
    ereignisse: [], szenarien: [], szenario: -1, investitionen: [],
    // Mieterliste (MFH): leer = ganzes Objekt als eine Einheit. Kaltmiete und Wohnfläche sind dann die Summen
    einheiten: [], kappung: null,   // Kappungsgrenze §558 in % (leer = BE 15, sonst 20)
  };

  const BEISPIEL = Object.assign({}, STANDARD, {
    name: "Beispiel: ETW 65 m² Potsdam", ort: "Potsdam", bundesland: "BB", wohnflaeche: 65, baujahr: 1996,
    kaufpreis: 245000, kaltmiete: 780, hausgeldUml: 170, hausgeldNichtUml: 95, eigenkapital: 35000,
    zve: 65000, d1Bindung: 15,
  });

  const BEISPIEL_MFH = Object.assign({}, STANDARD, {
    name: "Beispiel: MFH 5 WE + Garage", ort: "Brandenburg", typ: "MFH", bundesland: "BB", baujahr: 1928,
    kaufpreis: 480000, makler: 3.57, bodenanteil: 25, mietsteigerung: 1.5, mietausfall: 2,
    hausgeldUml: 850, hausgeldNichtUml: 180, instandhaltungEigen: 12, sonstigeWK: 900,
    eigenkapital: 90000, zve: 65000, d1Bindung: 15, bewertung: "faktor", wertsteigerung: 0,
    einheiten: [
      { id: "we1", name: "WE 1 · EG links", flaeche: 62, miete: 390, seit: "2021-05", vergleichsmiete: 8 },
      { id: "we2", name: "WE 2 · EG rechts", flaeche: 58, miete: 430, seit: "2025-09", mieteVorher: 400, vergleichsmiete: 8 },
      { id: "we3", name: "WE 3 · OG links", flaeche: 62, miete: 560, seit: "2024-02", vergleichsmiete: 8.5 },
      { id: "we4", name: "WE 4 · OG rechts", flaeche: 58, miete: 520, leer: true, vermietetAb: "2026-06", vergleichsmiete: 8.5 },
      { id: "we5", name: "WE 5 · DG", flaeche: 75, miete: 610, seit: "2025-01", vertrag: "index", satz: 2 },
      { id: "g1", name: "Garage", art: "stellplatz", flaeche: 0, miete: 50, vertrag: "fest" },
    ],
    szenarien: [{ name: "Auszug WE 1, sanieren, neu vermieten", schritte: [
      { jahr: 2029, abMonat: 4, art: "neuvermietung", einheit: "we1", leerMonate: 3, renovierung: 25000, neueMiete: 0 }] }],
  });

  // ---------- Steuer ----------
  function est(zve) {
    const x = Math.floor(Math.max(0, zve));
    if (x <= 12348) return 0;
    if (x <= 17799) { const y = (x - 12348) / 1e4; return Math.floor((914.51 * y + 1400) * y); }
    if (x <= 69878) { const z = (x - 17799) / 1e4; return Math.floor((173.10 * z + 2397) * z + 1034.87); }
    if (x <= 277825) return Math.floor(0.42 * x - 11135.63);
    return Math.floor(0.45 * x - 19470.38);
  }

  function steuer(zve, e) {
    const split = e.veranlagung === "zusammen";
    const ESt = split ? 2 * est(zve / 2) : est(zve);
    const frei = split ? 40700 : 20350;
    const soli = ESt <= frei ? 0 : Math.min(0.055 * ESt, 0.119 * (ESt - frei));
    const kist = ESt * (e.kirche || 0) / 100;
    return { est: ESt, soli, kist, gesamt: ESt + soli + kist };
  }

  function grenzsteuersatz(zve, e) {
    if (e.grenzManuell != null && e.grenzManuell !== "") return +e.grenzManuell / 100;
    return (steuer(zve + 1000, e).gesamt - steuer(zve, e).gesamt) / 1000;
  }

  // Mehrsteuer (positiv) oder Ersparnis (negativ), wenn zu zve noch "zusatz" dazukommt
  function steuerEffekt(zve, zusatz, e) {
    if (e.grenzManuell != null && e.grenzManuell !== "") return zusatz * e.grenzManuell / 100;
    return steuer(Math.max(0, zve + zusatz), e).gesamt - steuer(zve, e).gesamt;
  }

  // ---------- Hilfen ----------
  function irr(flows, zeiten) {
    // ohne Eigenkapital ist die erste Zahlung 0: gerechnet wird ab der ersten echten Auszahlung (führende Nullen ändern die IRR nicht)
    const i0 = flows.findIndex(f => Math.abs(f) > 0.005);
    if (i0 < 0 || !(flows[i0] < 0)) return null;
    const npv = r => flows.reduce((s, f, i) => s + f / Math.pow(1 + r, zeiten ? zeiten[i] : i), 0);
    let lo = -0.99, hi = 1.5;
    while (npv(lo) * npv(hi) > 0 && hi < 1e4) hi *= 2;
    if (npv(lo) * npv(hi) > 0) return null;
    for (let i = 0; i < 200; i++) {
      const mid = (lo + hi) / 2;
      if (npv(lo) * npv(mid) <= 0) hi = mid; else lo = mid;
    }
    return (lo + hi) / 2;
  }

  function num(v, d) { const n = typeof v === "string" ? parseFloat(v.replace(",", ".")) : v; return Number.isFinite(n) ? n : d; }

  // Monat als "JJJJ-MM". Nimmt auch "03/2024", "3.2024" und "2024" (= Januar). Unsinn -> ""
  function monatNorm(v) {
    const s = String(v ?? "").trim();
    let m = s.match(/^(\d{4})-(\d{1,2})$/), j, mo;
    if (m) { j = +m[1]; mo = +m[2]; }
    else if ((m = s.match(/^(\d{1,2})\s*[./-]\s*(\d{4})$/))) { j = +m[2]; mo = +m[1]; }
    else if ((m = s.match(/^(\d{4})$/))) { j = +m[1]; mo = 1; }
    else return "";
    if (mo < 1 || mo > 12 || j < 1900 || j > 2200) return "";
    return `${j}-${String(mo).padStart(2, "0")}`;
  }
  // Monatsindex der Rechnung: 1 = Januar des Startjahrs, 0 = Dezember davor usw.
  const monatIdx = (s, startjahr) => (+s.slice(0, 4) - startjahr) * 12 + +s.slice(5, 7);
  const kappungSatz = e => e.kappung != null ? e.kappung : (e.bundesland === "BE" ? 15 : 20);

  // Eingaben, die ein Szenario abweichend setzen darf: Zahlen (ohne Kaufpreis, der hat sein eigenes Feld, und ohne Persönliches
  // aus dem Profil), dazu einige Schalter und leer-erlaubte Felder (null = automatisch)
  const NICHT_ABWEICHBAR = new Set(["kaufpreis", "szenario", "startjahr", "zve", "kirche", "einkommenSteigerung", "grundstueck", "wohnflaeche", "baujahr"]);
  const ABW_NULL = new Set(["grestManuell", "afaManuell", "kappung", "verkaufFaktor"]);
  const ABW_BOOL = new Set(["sonderAfa7b", "pufferImCf"]);
  const abweichbar = k => !NICHT_ABWEICHBAR.has(k) && (typeof STANDARD[k] === "number" || ABW_NULL.has(k) || ABW_BOOL.has(k) || k === "bewertung");
  function abweichungenNorm(a) {
    const out = {};
    if (!a || typeof a !== "object" || Array.isArray(a)) return out;
    for (const [k, v] of Object.entries(a)) {
      if (!abweichbar(k)) continue;
      if (ABW_BOOL.has(k)) out[k] = !!v;
      else if (k === "bewertung") { if (v === "faktor" || v === "wert") out[k] = v; }
      else if (ABW_NULL.has(k) && (v === null || v === "")) out[k] = null;
      else { const n = num(v, NaN); if (Number.isFinite(n)) out[k] = n; }
    }
    return out;
  }

  function normalisieren(ein) {
    const e = Object.assign({}, STANDARD, ein || {});
    for (const k of Object.keys(STANDARD)) {
      if (typeof STANDARD[k] === "number") e[k] = num(e[k], STANDARD[k]);
    }
    for (const k of ["grenzManuell", "grestManuell", "afaManuell", "kappung", "verkaufFaktor"]) {
      e[k] = e[k] === "" || e[k] == null || !Number.isFinite(num(e[k], NaN)) ? null : num(e[k], null);
    }
    e.jahre = Math.max(1, Math.min(40, Math.round(e.jahre)));
    e.startjahr = Math.round(e.startjahr);
    e.sonderAfa7b = !!e.sonderAfa7b;
    e.pufferImCf = !!e.pufferImCf;
    const liste = v => Array.isArray(v) ? v : [];
    const schritt = x => ({
        jahr: Math.round(num(x.jahr, e.startjahr)),
        art: x.art === "neuvermietung" ? "neuvermietung" : "erhoehung",
        // Objektwert ab diesem Ereignis (wächst danach mit der Wertsteigerung), 0 = unverändert. Früher: Ereignis "verkauf" mit preis
        wert: Math.max(0, num(x.wert, x.art === "verkauf" ? num(x.preis, 0) : 0)),
        prozent: x.art === "verkauf" ? 0 : num(x.prozent, 0),
        abMonat: Math.max(1, Math.min(12, Math.round(num(x.abMonat, 1)))),
        leerMonate: Math.max(0, Math.min(36, num(x.leerMonate, 0))),
        renovierung: Math.max(0, num(x.renovierung, 0)),
        modernisiert: !!x.modernisiert,          // umfassende Modernisierung: Mietpreisbremse gilt nicht (§556f BGB)
        renoSteuer: ["erhaltung", "herstellung", "denkmal"].includes(x.renoSteuer) ? x.renoSteuer : (x.modernisiert ? "herstellung" : "erhaltung"),
        neueMiete: num(x.neueMiete, 0),
        einheit: String(x.einheit || ""),        // id aus der Mieterliste, leer = ganzes Objekt
      });
    const evIds = new Set();
    e.ereignisse = liste(e.ereignisse).filter(x => x && typeof x === "object").map((x, i) => {
      let id = String(x.id || "ev" + (i + 1));
      while (evIds.has(id)) id += "x";
      evIds.add(id);
      return Object.assign({ id, name: String(x.name || "") }, schritt(x));
    });
    e.szenarien = liste(e.szenarien).map(s => ({
      name: String(s && s.name || "Szenario"),
      // verhandelter Kaufpreis in diesem Szenario (0 = wie eingegeben). Senkt Kauf- und Nebenkosten, nicht den Marktwert
      kaufpreis: Math.max(0, num(s && s.kaufpreis, 0)),
      ereignisse: [...new Set(liste(s && s.ereignisse).map(String))].filter(id => evIds.has(id)),   // ids aus e.ereignisse
      abweichungen: abweichungenNorm(s && s.abweichungen),
      schritte: liste(s && s.schritte).map(schritt),      // eigene Schritte (alte Objekte, Immo-Radar), gelten zusätzlich
    }));
    e.bewertung = e.bewertung === "faktor" ? "faktor" : "wert";
    const ids = new Set();
    e.einheiten = liste(e.einheiten).map((x, i) => {
      const art = ["wohnung", "gewerbe", "stellplatz"].includes(x && x.art) ? x.art : "wohnung";
      let id = String(x && x.id || "e" + (i + 1));
      while (ids.has(id)) id += "x";
      ids.add(id);
      const vertrag = ["normal", "index", "staffel", "fest"].includes(x.vertrag) ? x.vertrag : "normal";
      return {
        id, art, vertrag,
        name: String(x.name || (art === "stellplatz" ? `Stellplatz ${i + 1}` : art === "gewerbe" ? `Gewerbe ${i + 1}` : `WE ${i + 1}`)),
        flaeche: Math.max(0, num(x.flaeche, 0)),
        miete: Math.max(0, num(x.miete, 0)),          // Nettokaltmiete €/Monat, bei Leerstand die erwartete
        leer: !!x.leer, vermietetAb: monatNorm(x.vermietetAb),
        seit: monatNorm(x.seit),                       // letzte Mieterhöhung oder Einzug
        mieteVorher: Math.max(0, num(x.mieteVorher, 0)),   // Miete vor der letzten Erhöhung (für die Kappungsgrenze)
        satz: num(x.satz, vertrag === "staffel" ? 20 : 2),  // Index: % p. a., Staffel: € pro Jahr
        vergleichsmiete: Math.max(0, num(x.vergleichsmiete, 0)),   // ortsübliche Vergleichsmiete €/m² heute
      };
    });
    if (e.einheiten.length) {
      e.kaltmiete = e.einheiten.reduce((s, u) => s + (u.leer ? 0 : u.miete), 0);
      const fl = e.einheiten.reduce((s, u) => s + u.flaeche, 0);
      if (fl > 0) e.wohnflaeche = fl;
    }
    e.szenario = Math.round(num(e.szenario, -1));
    if (e.szenario < -1 || e.szenario >= e.szenarien.length) e.szenario = -1;
    // welche Szenarien die Graphen im Überblick zeigen (null = nur das aktive)
    e.anzeige = Array.isArray(e.anzeige) ? e.anzeige.map(Number).filter(i => i >= -1 && i < e.szenarien.length) : null;
    // Due Diligence (Status je Prüfpunkt, eigene Punkte) und Renovierungsaufstellung: fließen nicht in die Rechnung
    const DD_STATUS = ["offen", "ok", "problem", "entfaellt"];
    const ddAlt = e.dd && typeof e.dd === "object" && !Array.isArray(e.dd) ? e.dd : {};
    e.dd = {};
    for (const [k, v] of Object.entries(ddAlt)) if (v && typeof v === "object")
      e.dd[k] = { s: DD_STATUS.includes(v.s) ? v.s : "offen", n: String(v.n || "") };
    e.ddEigene = liste(e.ddEigene).map(x => ({ titel: String(x && x.titel || ""), s: DD_STATUS.includes(x && x.s) ? x.s : "offen", n: String(x && x.n || "") }));
    e.renovierungen = liste(e.renovierungen).map(x => ({
      gewerk: String(x && x.gewerk || ""),
      jahr: x && x.jahr !== "" && x.jahr != null && Number.isFinite(num(x.jahr, NaN)) ? Math.round(num(x.jahr, 0)) : null,
      umfang: ["komplett", "teilweise", "reparatur"].includes(x && x.umfang) ? x.umfang : "komplett",
      was: String(x && x.was || ""),
      kosten: Math.max(0, num(x && x.kosten, 0)),
    }));
    e.investitionen = liste(e.investitionen).map(x => ({
      art: x.art === "darlehen" ? "darlehen" : "massnahme",
      zins: num(x.zins, 4), tilgung: num(x.tilgung, 2), absetzbar: x.absetzbar !== false,
      name: String(x.name || ""),
      jahr: Math.round(num(x.jahr, e.startjahr)),
      betrag: Math.max(0, num(x.betrag, 0)),
      steuer: ["erhaltung", "herstellung", "denkmal"].includes(x.steuer) ? x.steuer : "erhaltung",
      verteilen: Math.max(1, Math.min(5, Math.round(num(x.verteilen, 1)))),
      zahlung: x.zahlung === "ruecklage" ? "ruecklage" : "eigen",
      umlage: !!x.umlage,
    }));
    return e;
  }

  // ---------- Miete Monat für Monat, je Einheit ----------
  // Ohne Mieterliste ist das ganze Objekt eine Einheit mit pauschaler Mietsteigerung (wie früher).
  // Mit Mieterliste hat jede Einheit ihren eigenen Vertrag:
  //   normal + Vergleichsmiete: Erhöhung nach §558 frühestens 15 Monate nach der letzten, bis zur Vergleichsmiete,
  //     höchstens Kappungsgrenze in 3 Jahren. Kleine Schritte (< 3 %) wartet der Vermieter ab
  //   normal ohne Vergleichsmiete (und Gewerbe, Stellplatz): pauschal mit der Mietsteigerung zum Jahresbeginn
  //   index: alle 12 Monate um den Satz p. a. (nachgeholt, wenn länger her), staffel: alle 12 Monate + Satz €, fest: bleibt
  // Szenario-Ereignisse gelten für eine Einheit (einheit = id) oder alle. Liefert Summen und die Einheiten einzeln
  function mietMotor(e, schritte, proJahr, N, tVon) {
    const M = N * 12, ms = e.mietsteigerung / 100, kappe = kappungSatz(e) / 100;
    const virtuell = !e.einheiten.length;
    const liste = virtuell ? [{ id: "", name: "Objekt", art: "wohnung", flaeche: e.wohnflaeche, miete: e.kaltmiete, leer: false,
                                vermietetAb: "", seit: "", mieteVorher: 0, vertrag: "normal", satz: 0, vergleichsmiete: 0 }] : e.einheiten;
    const flSumme = liste.reduce((s, u) => s + u.flaeche, 0);
    const st = liste.map(u => {
      const modus = u.vertrag !== "normal" ? u.vertrag : (u.art === "wohnung" && u.vergleichsmiete > 0 ? "558" : "pauschal");
      const seitIdx = u.seit ? monatIdx(u.seit, e.startjahr) : null;
      let last = seitIdx != null ? seitIdx : (modus === "558" ? -11 : 1);
      if (modus === "staffel") while (last + 12 < 1) last += 12;      // nächste Stufe am Jahrestag
      const s = { u, modus, seitIdx, last, start: -Infinity, miete: u.miete, miete0: u.miete, nv: null, leerBis: 0,
                  anteil: virtuell ? 1 : flSumme > 0 ? u.flaeche / flSumme : 1 / liste.length,
                  kalt: new Float64Array(M + 1), hist: new Float64Array(M + 1), soll: new Float64Array(M + 1), v: new Float64Array(M + 1),
                  ereignisse: [] };
      s.frueh = modus === "558" ? Math.max(last + 15, 4) : modus === "index" || modus === "staffel" ? last + 12 : null;
      if (u.leer) {      // steht leer: bis zur Vermietung keine Miete, danach die eingetragene
        s.miete = 0; s.nv = u.miete; s.leerBis = u.vermietetAb ? Math.max(1, monatIdx(u.vermietetAb, e.startjahr)) : Infinity;
      }
      return s;
    });
    const vm = (s, idx) => s.u.vergleichsmiete * s.u.flaeche * Math.pow(1 + ms, Math.ceil(idx / 12) - 1);
    const hist = (s, i) => i >= 1 ? s.hist[i] : (s.seitIdx != null && i < s.seitIdx && s.u.mieteVorher > 0 ? s.u.mieteVorher : s.miete0);
    const log = (s, idx, anlass, alt, neu) => s.ereignisse.push({ idx, anlass, alt, neu });
    const out = { kalt: new Float64Array(M + 1), soll: new Float64Array(M + 1), leer: new Float64Array(M + 1),
                  vertrag: new Float64Array(M + 1), offen: new Array(M + 1).fill(null), einheiten: st, virtuell, vm };

    for (let idx = 1; idx <= M; idx++) {
      const t = Math.ceil(idx / 12);
      if (idx % 12 === 1) for (const s of st) {
        if (t > 1) { if (s.modus === "pauschal") s.miete *= 1 + ms; if (s.nv != null) s.nv *= 1 + ms; }
        const um = proJahr[t].umlage * s.anteil;       // Modernisierungsumlage §559 nach Fläche
        if (um) { log(s, idx, "Modernisierungsumlage §559", s.miete, s.miete + um); s.miete += um; }
      }
      for (const x of schritte) {
        if ((tVon(x.jahr) - 1) * 12 + x.abMonat !== idx) continue;
        const ziel = x.einheit ? st.filter(s => s.u.id === x.einheit) : st;
        if (x.art === "erhoehung") {
          for (const s of ziel) { log(s, idx, `Szenario: +${String(x.prozent).replace(".", ",")} %`, s.miete, s.miete * (1 + x.prozent / 100)); s.miete *= 1 + x.prozent / 100; s.last = idx; }
          continue;
        }
        const summe = ziel.reduce((a, s) => a + s.miete, 0), flZiel = ziel.reduce((a, s) => a + s.u.flaeche, 0);
        for (const s of ziel) {
          let neu;
          if (x.neueMiete > 0) neu = ziel.length === 1 ? x.neueMiete
            : x.neueMiete * (summe > 0 ? s.miete / summe : flZiel > 0 ? s.u.flaeche / flZiel : 1 / ziel.length);
          else neu = s.modus === "558" ? vm(s, idx) : s.miete;
          if (x.leerMonate > 0) log(s, idx, `Auszug, ${String(x.leerMonate).replace(".", ",")} Monate leer`, s.miete, 0);
          s.leerBis = idx + x.leerMonate; s.nv = neu;
        }
      }
      // Vertragliche Erhöhungen, nur im laufenden Mietverhältnis
      for (const s of st) {
        if (s.nv != null || s.leerBis > idx) continue;
        if (s.modus === "558" && idx >= Math.max(s.last + 15, 4)) {
          // Liegt die Vergleichsmiete über der Kappung, wartet der Vermieter, bis die letzte Erhöhung 3 Jahre her ist,
          // und nimmt dann die vollen 20 bzw. 15 % auf die aktuelle Miete (statt einer kleinen Teil-Erhöhung mit neuer Sperrfrist)
          const ziel = vm(s, idx), basis = hist(s, Math.max(idx - 36, s.start)), grenze = basis * (1 + kappe);
          const fensterFrei = basis >= s.miete - 0.005 || idx >= s.last + 36;
          const neu = Math.min(ziel, grenze);
          if (neu >= s.miete * 1.03 && (ziel <= grenze || fensterFrei)) {
            log(s, idx, neu < ziel - 0.5 ? `§558, gekappt (${kappungSatz(e)} % in 3 J.)` : "§558 auf Vergleichsmiete", s.miete, neu);
            s.miete = neu; s.last = idx;
          }
        } else if (s.modus === "index" && idx >= s.last + 12) {
          const neu = s.miete * Math.pow(1 + s.u.satz / 100, (idx - s.last) / 12);
          if (Math.abs(neu - s.miete) > 0.005) log(s, idx, `Index +${String(s.u.satz).replace(".", ",")} % p. a.`, s.miete, neu);
          s.miete = neu; s.last = idx;
        } else if (s.modus === "staffel" && idx >= s.last + 12) {
          log(s, idx, "Staffel", s.miete, s.miete + s.u.satz);
          s.miete += s.u.satz; s.last = idx;
        }
      }
      let kalt = 0, soll = 0, leer = 0, vertrag = 0, offen = 0, offenDa = false;
      for (const s of st) {
        const v = Math.max(0, Math.min(1, s.leerBis - idx));
        if (v < 1 && s.nv != null) { log(s, idx, "Neuvermietung", s.miete, s.nv); s.miete = s.nv; s.nv = null; s.last = idx; s.start = idx; }
        s.kalt[idx] = (1 - v) * s.miete; s.hist[idx] = s.miete; s.soll[idx] = s.nv != null ? s.nv : s.miete; s.v[idx] = v;
        kalt += s.kalt[idx]; soll += s.soll[idx]; leer += v * s.anteil; vertrag += s.miete;
        if (s.nv != null) { offen += s.nv; offenDa = true; }
      }
      out.kalt[idx] = kalt; out.soll[idx] = soll; out.leer[idx] = leer; out.vertrag[idx] = vertrag; out.offen[idx] = offenDa ? offen : null;
    }
    return out;
  }

  // ---------- Hauptrechnung ----------
  function rechnen(ein) {
    let e = normalisieren(ein);
    // Abweichungen des aktiven Szenarios gelten nur in der Rechnung (die Eingaben selbst bleiben, wie sie sind)
    const abw = e.szenario >= 0 ? e.szenarien[e.szenario].abweichungen : null;
    if (abw && Object.keys(abw).length) e = normalisieren(Object.assign({}, e, abw));
    const hinweise = [];
    // Szenario mit eigenem Kaufpreis: bezahlt wird kp, Marktwert und Verkaufsfaktor bleiben beim eingegebenen Preis (kpMarkt)
    const szAkt = e.szenario >= 0 ? e.szenarien[e.szenario] : null;
    const kpMarkt = e.kaufpreis;
    const kp = szAkt && szAkt.kaufpreis > 0 ? szAkt.kaufpreis : kpMarkt;
    if (kp !== kpMarkt) hinweise.push(["info", `Szenario „${szAkt.name}“ rechnet mit einem Kaufpreis von ${fmtE(kp)} statt ${fmtE(kpMarkt)}. ` +
      `Nebenkosten, Darlehen und AfA folgen dem niedrigeren Preis, Marktwert und Verkaufspreis bleiben beim eingegebenen Kaufpreis.`]);
    const grestSatz = e.grestManuell != null ? e.grestManuell : (GREST[e.bundesland] ?? 5);
    const nebenkostenBrutto = kp * (e.makler + e.notar + grestSatz) / 100;
    const erstattung = Math.max(0, Math.min(e.erstattung, nebenkostenBrutto));
    const nebenkosten = nebenkostenBrutto - erstattung;
    const nkSatz = kp > 0 ? nebenkosten / kp : 0;      // netto, für die Aufteilung der Anschaffungskosten
    const gesamtkosten = kp + nebenkosten + e.renovierung;
    // Darlehen nur für Kauf und Nebenkosten. Die Renovierung direkt nach dem Kauf zahlt der Käufer aus eigenem Geld
    // (Entscheidung des Betreibers 17.10.2026), sie kommt zum Eigenkapital dazu und verändert Rate und Kapitaldienstdeckung nicht
    const d2 = Math.min(e.d2Betrag, kp + nebenkosten);
    const d3 = Math.min(e.d3Betrag > 0 ? e.d3Betrag : kp * e.d3Anteil / 100, Math.max(0, kp + nebenkosten - d2));      // Verkäuferdarlehen
    const d1 = Math.max(0, kp + nebenkosten - e.eigenkapital - d2 - d3);
    const ekEinsatz = gesamtkosten - d1 - d2 - d3;

    // Anschaffungskosten aufteilen
    const inventarAK = e.inventar * (1 + nkSatz);
    const gebaeudeAK0 = Math.max(0, kp - e.inventar) * (1 - e.bodenanteil / 100) * (1 + nkSatz);
    const bodenAK = Math.max(0, kp - e.inventar) * (e.bodenanteil / 100) * (1 + nkSatz);
    const tVon = jahr => jahr - e.startjahr + 1;
    // Ereignisse des aktiven Szenarios (ausgewählte aus der Liste plus eigene Schritte), nach Zeitpunkt
    const szE = e.szenario >= 0 ? e.szenarien[e.szenario] : null;
    const schritte = szE ? e.ereignisse.filter(x => szE.ereignisse.includes(x.id)).concat(szE.schritte)
      .sort((a, b) => a.jahr - b.jahr || a.abMonat - b.abMonat) : [];
    const N = e.jahre;
    const endIdx = N * 12;      // Verkauf am 1.1. nach dem letzten vollen Jahr (Monatsindex = volle Monate seit 1.1. Startjahr)

    // Maßnahmen: geplante Investitionen plus Renovierungen bei Neuvermietung im aktiven Szenario
    const massnahmen = e.investitionen.filter(x => x.art !== "darlehen").map(x => Object.assign({}, x, { quelle: "invest" }));
    const nachbeleihungen = e.investitionen.filter(x => x.art === "darlehen" && x.betrag > 0)
      .map(x => Object.assign({}, x, { t: tVon(x.jahr) }));
    const einheitVon = id => e.einheiten.find(u => u.id === id) || null;
    for (const s of schritte) if (s.art === "neuvermietung" && s.renovierung > 0)
      massnahmen.push({ name: `${s.modernisiert ? "Modernisierung" : "Renovierung"} bei Neuvermietung ${s.jahr}${einheitVon(s.einheit) ? ` (${einheitVon(s.einheit).name})` : ""}`, jahr: s.jahr, betrag: s.renovierung, steuer: s.renoSteuer,
                        verteilen: 1, zahlung: "eigen", umlage: false, quelle: "szenario" });
    for (const m of massnahmen) { m.t = tVon(m.jahr); m.behandlung = m.steuer; }

    // 15-%-Grenze: Renovierung beim Kauf plus eigene Erhaltungsmaßnahmen in den ersten 3 Jahren (netto)
    const fruehe = massnahmen.filter(m => m.t >= 1 && m.t <= 3 && m.steuer === "erhaltung" && m.zahlung === "eigen");
    const renovNetto = (e.renovierung + fruehe.reduce((s, m) => s + m.betrag, 0)) / 1.19;
    const anschaffungsnah = renovNetto > 0 && renovNetto > 0.15 * gebaeudeAK0;
    if (anschaffungsnah) for (const m of fruehe) m.behandlung = "herstellung";
    const gebaeudeAK = gebaeudeAK0 + (anschaffungsnah ? e.renovierung : 0);
    const renovSofort = anschaffungsnah ? 0 : e.renovierung;

    // je Jahr: Auszahlung, absetzbarer Erhaltungsaufwand, Zugang zur AfA-Basis, Mieterhöhung nach Modernisierung (§559)
    const proJahr = Array.from({ length: N + 2 }, () => ({ zahlung: 0, abzug: 0, zugang: 0, umlage: 0, denkmal: 0, dZugang: 0 }));
    const imJahr = t => proJahr[Math.max(1, Math.min(N, t))];
    const umlageGekappt = [];
    for (const m of massnahmen) {
      if (m.t < 1 || m.t > N || m.betrag <= 0) continue;
      if (m.zahlung === "eigen") {
        proJahr[m.t].zahlung += m.betrag;
        if (m.behandlung === "erhaltung") {
          for (let k = 0; k < m.verteilen; k++) imJahr(m.t + k).abzug += m.betrag / m.verteilen;   // Rest im Verkaufsjahr (§82b)
        } else if (m.behandlung === "denkmal") {                  // §7i/§7h: 8 Jahre 9 %, 4 Jahre 7 %
          proJahr[m.t].dZugang += m.betrag;
          for (let k = 0; k < 12 && m.t + k <= N; k++) proJahr[m.t + k].denkmal += m.betrag * (k < 8 ? 0.09 : 0.07);
        } else proJahr[m.t].zugang += m.betrag;
      }
      if (m.umlage && m.t < N) {
        const qmMiete = e.wohnflaeche > 0 ? e.kaltmiete / e.wohnflaeche : 0;
        const kappe = (qmMiete < 7 ? 2 : 3) * e.wohnflaeche;          // §559 Abs. 3a: 3 €/m² (2 € unter 7 €/m²) in 6 Jahren
        const monat = Math.min(m.betrag * 0.08 / 12, kappe);
        if (monat < m.betrag * 0.08 / 12) umlageGekappt.push(m.name || String(m.jahr));
        m.umlageMonat = monat;
        proJahr[m.t + 1].umlage += monat;
      }
    }

    let afaArt = e.afaArt;
    if (afaArt === "auto") afaArt = e.baujahr < 1925 ? "linear25" : e.baujahr >= 2023 ? "linear3" : "linear2";
    const linSatz = e.afaManuell != null ? e.afaManuell / 100
      : { linear2: 0.02, linear25: 0.025, linear3: 0.03, degressiv5: 0.03 }[afaArt] || 0.02;
    const nutzungsdauer = 1 / linSatz;
    // §7b: Bemessung höchstens 4.000 €/m², Baukosten höchstens 5.200 €/m²
    const gebaeudeProQm = e.wohnflaeche > 0 ? gebaeudeAK / e.wohnflaeche : 0;
    const sonderOk = e.sonderAfa7b && gebaeudeProQm <= 5200;
    const sonderBasis = sonderOk ? Math.min(gebaeudeAK, 4000 * e.wohnflaeche) : 0;

    // Darlehen
    const kredite = [
      { name: "Bank", rest: d1, zins: e.d1Zins / 100, rateMonat: d1 * (e.d1Zins + e.d1Tilgung) / 100 / 12,
        bindung: e.d1Bindung, anschlussZins: e.anschlussZins / 100, anschlussTilg: e.anschlussTilgung / 100, frei: 0 },
      { name: "KfW/Sonstiges", rest: d2, zins: e.d2Zins / 100, rateMonat: d2 * (e.d2Zins + e.d2Tilgung) / 100 / 12,
        bindung: 99, frei: e.d2TilgFrei },
      { name: "Verkäuferdarlehen", rest: d3, zins: e.d3Zins / 100, rateMonat: d3 * (e.d3Zins + e.d3Tilgung) / 100 / 12,
        bindung: 99, frei: e.d3TilgFrei },
    ];
    // Nachbeleihungen: neue Tranche ab Jahresbeginn, Rate kommt oben drauf. Zinsen nur absetzbar, wenn das Geld ins Objekt fließt
    for (const n of nachbeleihungen) if (n.t >= 1 && n.t <= N)
      kredite.push({ name: n.name || "Nachbeleihung", rest: 0, zins: n.zins / 100, rateMonat: 0, bindung: 99, frei: 0,
                     start: (n.t - 1) * 12 + 1, betrag: n.betrag, tilgSatz: n.tilgung / 100, absetzbar: n.absetzbar });

    const jahre = [];
    let buchwert = gebaeudeAK, afaBasis = gebaeudeAK, inventarRest = inventarAK, afaSumme = 0, denkmalBasis = 0;
    let nebenM = e.nebenEinnahmen, investSumme = 0;
    let ekKum = ekEinsatz;
    const restMonat = new Array(N * 12 + 1).fill(0);
    let restNachBindung = null;
    const ms = e.mietsteigerung / 100, ks = e.kostensteigerung / 100;
    const ausfall = e.pufferImCf ? e.mietausfall / 100 : 0, instandhaltung = e.pufferImCf ? e.instandhaltungEigen : 0;

    // Miete Monat für Monat (Ereignisse wirken ab ihrem Monat, Leerstand kann ins nächste Jahr reichen)
    const mm = mietMotor(e, schritte, proJahr, N, tVon);
    const mieteLeerMonat = mm.soll;      // vertragliche Miete inkl. Neuvermietung, die nach einem Leerstand kommt
    // Verkaufspreis: Kaufpreis mit Wertsteigerung, oder Faktor × Soll-JNKM (inkl. Stellplätze), dann Wertsteigerung = Faktoränderung
    const neben = idx => e.nebenEinnahmen * Math.pow(1 + ms, Math.max(1, Math.ceil(idx / 12)) - 1);
    const jnkmSoll = idx => 12 * (mm.soll[Math.max(1, Math.min(N * 12, idx))] + neben(idx));
    const startFaktor = jnkmSoll(1) > 0 ? kpMarkt / jnkmSoll(1) : null;
    const vFaktor = e.verkaufFaktor != null && e.verkaufFaktor > 0 ? e.verkaufFaktor : startFaktor;
    const faktorModus = e.bewertung === "faktor" && vFaktor > 0;
    const marktwert = idx => (faktorModus ? vFaktor * jnkmSoll(idx) : kpMarkt) * Math.pow(1 + e.wertsteigerung / 100, idx / 12);

    for (let t = 1; t <= e.jahre; t++) {
      const zve = e.zve * Math.pow(1 + e.einkommenSteigerung / 100, t - 1);
      const jahr = e.startjahr + t - 1;
      if (t > 1) nebenM *= 1 + ms;
      let leer = 0, kaltJahr = 0;
      for (let idx = (t - 1) * 12 + 1; idx <= t * 12; idx++) { kaltJahr += mm.kalt[idx]; leer += mm.leer[idx]; }
      const mieteM = mm.vertrag[t * 12], nvMiete = mm.offen[t * 12];
      const mieteSoll = kaltJahr + nebenM * 12;
      const miete = mieteSoll * (1 - ausfall);
      const kf = Math.pow(1 + ks, t - 1);
      const kostenBew = (e.hausgeldNichtUml * 12 + instandhaltung * e.wohnflaeche + e.verwaltungSE * 12) * kf
        + e.hausgeldUml * kf * (12 * ausfall + leer);   // umlagefähige Kosten trägt man im Leerstand selbst
      const kostenSonst = e.sonstigeWK * kf;

      let zins = 0, zinsNichtAbz = 0, tilgung = 0, kreditNeu = 0;
      for (const k of kredite) {
        for (let m = 1; m <= 12; m++) {
          const monat = (t - 1) * 12 + m;
          if (k.start === monat) { k.rest = k.betrag; k.rateMonat = k.betrag * (k.zins + k.tilgSatz) / 12; kreditNeu += k.betrag; }
          if (k.rest <= 0.005) continue;
          if (k.anschlussZins != null && monat === k.bindung * 12 + 1) {
            k.zins = k.anschlussZins;
            k.rateMonat = k.rest * (k.anschlussZins + k.anschlussTilg) / 12;
          }
          const z = k.rest * k.zins / 12;
          let tl = monat <= k.frei * 12 ? 0 : Math.max(0, k.rateMonat - z);
          tl = Math.min(tl, k.rest);
          k.rest -= tl; zins += z; tilgung += tl;
          restMonat[monat] += k.rest;
          if (k.absetzbar === false) zinsNichtAbz += z;
        }
      }
      const restschuld = kredite.reduce((s, k) => s + k.rest, 0);
      if (t === e.d1Bindung) restNachBindung = kredite[0].rest;

      // AfA (nachträgliche Herstellungskosten erhöhen die Basis, vereinfacht ab Jahresbeginn)
      afaBasis += proJahr[t].zugang; buchwert += proJahr[t].zugang;
      let afaGeb;
      if (afaArt === "degressiv5") {
        const rnd = Math.max(1, nutzungsdauer - (t - 1));
        afaGeb = Math.max(buchwert * 0.05, buchwert / rnd);
      } else {
        afaGeb = afaBasis * linSatz;
      }
      if (sonderOk && t <= 4) afaGeb += sonderBasis * 0.05;
      afaGeb = Math.min(afaGeb, buchwert);
      buchwert -= afaGeb;
      const afaInv = Math.min(inventarRest, inventarAK / 10);
      inventarRest -= afaInv;
      denkmalBasis += proJahr[t].dZugang;
      const afa = afaGeb + afaInv + proJahr[t].denkmal;
      afaSumme += afa;

      const renov = (t === 1 ? renovSofort : 0) + proJahr[t].abzug;
      const invest = proJahr[t].zahlung;
      investSumme += invest;
      const vuv = miete - kostenBew - kostenSonst - (zins - zinsNichtAbz) - afa - renov;
      const steuerDelta = steuerEffekt(zve, vuv, e);
      const cfVor = miete - kostenBew - kostenSonst - zins - tilgung - invest + kreditNeu;
      const cfNach = cfVor - steuerDelta;
      const wert = marktwert(t * 12);

      // Mietrendite laufend: Investitionen (Renovierung beim Kauf, Maßnahmen, Renovierung bei Neuvermietung) sind kein schlechtes Jahr,
      // sondern zusätzliches Eigenkapital, abzüglich der Steuer, die ihr Erhaltungsaufwand spart. Der Cashflow zeigt sie trotzdem als Abfluss.
      // Überschuss ohne neue Kredite (die sind Finanzierung). Zuzahlungen erhöhen das eingesetzte EK, Nachbeleihungen holen es raus
      const ersparnis = renov > 0 ? steuerEffekt(zve, vuv + renov, e) - steuerDelta : 0;
      const nachschuss = invest - ersparnis;
      const ueberschuss = cfNach - kreditNeu + nachschuss;
      ekKum += nachschuss + Math.max(0, -ueberschuss) - kreditNeu;
      const ekRendite = ekKum > 0 ? ueberschuss / ekKum : null;
      jahre.push({ t, jahr, zve, miete, mieteMonat: mieteM, mieteNeuOffen: nvMiete, leer, invest, kreditNeu, zinsNichtAbz, ueberschuss, nachschuss, ekKum, ekRendite, buchwertEnde: bodenAK + afaBasis + denkmalBasis + inventarAK - afaSumme, kosten: kostenBew + kostenSonst, zins, tilgung, afa, renov, vuv,
                   steuer: steuerDelta, cfVor, cfNach, restschuld, wert, ekObjekt: wert - restschuld,
                   dscr: (zins + tilgung) > 0 ? (miete - kostenBew - kostenSonst) / (zins + tilgung) : null });
    }

    // Verkauf am 1. eines Monats (idx = volle Monate seit Start). Laufendes Jahr anteilig, Maßnahmen und neue Kredite voll
    // (sie wirken zum Jahresbeginn). Bewertung: das jüngste Ereignis bis zum Verkauf zählt. Mit "Objektwert danach" gilt dieser Wert
    // (weiter mit der Wertsteigerung), sonst nach einem Auszug Faktor × JNKM der Neuvermietung
    // Auszug einer einzelnen Einheit im MFH ist kein Leerverkauf, nur ein Auszug im ganzen Objekt zählt
    const bewertungen = schritte.filter(x => x.wert > 0 || (x.art === "neuvermietung" && !x.einheit))
      .map(x => ({ a: (x.jahr - e.startjahr) * 12 + x.abMonat, s: x })).sort((x, y) => x.a - y.a);
    const bwStart = bodenAK + gebaeudeAK + inventarAK;
    function beiVerkauf(idx) {
      const n = Math.ceil(idx / 12), frac = (idx - 12 * (n - 1)) / 12, j = jahre[n - 1];
      const bwVor = n === 1 ? bwStart : jahre[n - 2].buchwertEnde;
      let wert = marktwert(idx), leer = null, neuWert = null;
      for (const x of bewertungen) {
        if (x.a - 1 > idx) continue;                      // Ereignis zum 1. zählt ab diesem Tag
        if (x.s.wert > 0) {
          wert = x.s.wert * Math.pow(1 + e.wertsteigerung / 100, (idx - (x.a - 1)) / 12);
          leer = null; neuWert = { ab: `${x.s.abMonat}/${x.s.jahr}`, wert: x.s.wert };
        } else if (faktorModus) {
          wert = marktwert(idx); leer = null; neuWert = null;
        } else if (e.leerFaktor > 0) {
          const m = x.a <= idx ? mieteLeerMonat[idx] : (x.s.neueMiete > 0 ? x.s.neueMiete : mieteLeerMonat[idx]);
          leer = { miete: m, wert: e.leerFaktor * 12 * m }; wert = leer.wert; neuWert = null;
        }
      }
      // Vorfälligkeit: Verkauf in der Zinsbindung, höchstens bis 10 Jahre (§489 BGB). Entgangener Zins auf die Restschuld bis Bindungsende,
      // abgezinst mit 3 %. Zählt als Veräußerungskosten (mindert den steuerpflichtigen Gewinn)
      let vfe = 0;
      const bindEnde = Math.min(e.d1Bindung * 12, 120);
      if (e.vfeZinsdiff > 0 && idx < bindEnde)
        for (let m = idx + 1; m <= bindEnde; m++)
          vfe += (m <= N * 12 ? restMonat[m] : restMonat[idx]) * e.vfeZinsdiff / 100 / 12 / Math.pow(1.03, (m - idx) / 12);
      const erloes = wert * (1 - e.verkaufskosten / 100) - vfe;
      const gewinn = erloes - (bwVor + (j.buchwertEnde - bwVor) * frac);
      const steuer = idx < 120 && gewinn > 0 ? steuerEffekt(j.zve + j.vuv * frac, gewinn, e) : 0;
      const netto = erloes - restMonat[idx] - steuer;
      const cfTeil = (j.cfNach + j.invest - j.kreditNeu) * frac - j.invest + j.kreditNeu;
      const flows = [-ekEinsatz], zeiten = [0];
      for (let t = 1; t < n; t++) { flows.push(jahre[t - 1].cfNach); zeiten.push(t); }
      flows.push(cfTeil + netto); zeiten.push(idx / 12);
      const roh = irr(flows, zeiten);
      const irrWert = roh == null && flows.reduce((a, b) => a + b, 0) < 0 ? -1 : roh;     // mehr als Totalverlust -> -100 %
      // Gesamtrendite in echtem Geld: alles, was zurückkam, gegen alles, was reinging
      const rein = flows.reduce((a, f) => a + Math.max(0, -f), 0), raus = flows.reduce((a, f) => a + Math.max(0, f), 0);
      const gesamt = rein > 0 ? (raus - rein) / rein : null;
      return { idx, n, frac, wert, leer, neuWert, gesamt, vfe, erloes, gewinn, steuer, netto, restschuld: restMonat[idx], cfTeil, flows, zeiten, irrRoh: roh, irr: irrWert,
               x: e.startjahr + idx / 12 };
    }

    const letzt = jahre[N - 1];
    const ende = beiVerkauf(endIdx);
    const verkaufDatum = `1.${endIdx % 12 + 1}.${e.startjahr + Math.floor(endIdx / 12)}`;
    const vfe = ende.vfe;
    if (vfe > 0) hinweise.push(["info", `Verkauf in der Zinsbindung: Vorfälligkeitsentschädigung ca. ${fmtE(vfe)} (${String(e.vfeZinsdiff).replace(".", ",")} % Zinsdifferenz auf die Restschuld bis ${e.startjahr + Math.floor(Math.min(e.d1Bindung, 10))}). Genauen Betrag bei der Bank erfragen und die Zinsdifferenz so einstellen, dass es passt.`]);
    const verkaufswert = ende.wert, leerVerkauf = ende.leer, erloes = ende.erloes, veraeusserungsgewinn = ende.gewinn;
    const steuerfrei = endIdx >= 120, spekSteuer = ende.steuer, nettoVerkauf = ende.netto;
    const flows = ende.flows;
    const rendite = ende.irrRoh;
    const cfListe = jahre.slice(0, N - 1).map(j => j.cfNach).concat([ende.cfTeil]);
    const summeCf = cfListe.reduce((a, b) => a + b, 0);
    const summeSteuer = jahre.slice(0, N - 1).reduce((a, j) => a + j.steuer, 0) + letzt.steuer * ende.frac;
    const zuzahlungen = cfListe.reduce((a, c) => a + Math.max(0, -c), 0);
    const investEigen = jahre.reduce((a, j) => a + j.invest, 0);
    const zuwachs = nettoVerkauf + summeCf - ekEinsatz;

    // ETF mit denselben Zahlungen: Eigenkapital rein, jedes Jahr die Zuzahlung dazu, Überschüsse raus
    const r = e.etfRendite / 100;
    let depot = ekEinsatz, eingezahlt = ekEinsatz;
    const etfVerlauf = [];
    cfListe.forEach((c, i) => {
      depot = depot * Math.pow(1 + r, i === N - 1 ? ende.frac : 1) - c;
      eingezahlt -= c;
      etfVerlauf.push(depot);
    });
    const k = (e.kirche || 0) / 100;
    const abgeltung = 0.25 / (1 + 0.25 * k) * (1 + 0.055 + k);
    const etfSteuer = Math.max(0, depot - eingezahlt) * 0.7 * abgeltung;   // 30 % Teilfreistellung Aktien-ETF
    const etfNetto = depot - etfSteuer;
    const vorsprung = nettoVerkauf - etfNetto;

    // Kennzahlen
    const jnkm = e.kaltmiete * 12;
    const j1 = jahre[0];
    let cfPositivAb = null;
    for (const j of jahre) if (j.cfNach + j.nachschuss >= 0) { cfPositivAb = j.t; break; }
    const minCf = Math.min(...jahre.map(j => j.cfNach + j.nachschuss));     // laufend, ohne einmalige Investitionen

    // Nach dem Szenario: erstes volles Jahr nach dem letzten Ereignis (Miete, Faktor und Cashflow "eingeschwungen")
    const tLetzt = schritte.reduce((m, x) => Math.max(m, tVon(x.jahr) + (x.art === "neuvermietung" ? Math.floor((x.abMonat - 1 + x.leerMonate) / 12) : 0)), 0);
    const jSz = schritte.length ? jahre[Math.min(N, Math.max(1, tLetzt + 1)) - 1] : j1;
    const jnkmSz = jSz.mieteMonat * 12;
    const kz = {
      faktor: jnkm > 0 ? kp / jnkm : null,
      mieteSoll: mm.soll[1], faktorSoll: mm.soll[1] > 0 ? kp / (12 * mm.soll[1]) : null,   // inkl. erwarteter Miete leerer Einheiten
      szJahr: schritte.length ? jSz.jahr : null, mieteSz: jSz.mieteMonat,
      faktorSz: jnkmSz > 0 ? kp / jnkmSz : null, bruttoSz: kp > 0 ? jnkmSz / kp : null,
      cfNachMonatSz: jSz.cfNach / 12, cfVorMonatSz: jSz.cfVor / 12, dscrSz: jSz.dscr,
      bruttorendite: kp > 0 ? jnkm / kp : null,
      nettorendite: gesamtkosten > 0 ? (j1.miete - j1.kosten) / gesamtkosten : null,
      preisQm: e.wohnflaeche > 0 ? kp / e.wohnflaeche : null,
      mieteQm: e.wohnflaeche > 0 ? e.kaltmiete / e.wohnflaeche : null,
      beleihung: kp > 0 ? (d1 + d2 + d3) / kp : null,
      dscr: j1.dscr, cfVorMonat1: j1.cfVor / 12, cfNachMonat1: j1.cfNach / 12,
      maxZuzahlungMonat: minCf < 0 ? -minCf / 12 : 0, cfPositivAb,
      grenzsteuersatz: grenzsteuersatz(e.zve, e), restNachBindung,
    };

    // Plausibilitäts-Checks
    if (anschaffungsnah) hinweise.push(["warn", `Renovierung und Erhaltung in den ersten 3 Jahren über 15 % der Gebäudekosten (netto ${fmtE(renovNetto)} > ${fmtE(0.15 * gebaeudeAK0)}): Das sind anschaffungsnahe Herstellungskosten (§6 Abs. 1 Nr. 1a EStG). Sie werden nicht sofort abgezogen, sondern mit abgeschrieben${fruehe.length ? ` (betrifft auch: ${fruehe.map(m => m.name || m.jahr).join(", ")})` : ""}. Tipp: Maßnahmen ab ${e.startjahr + 3} einplanen.`]);
    else if (renovNetto > 0.12 * gebaeudeAK0) hinweise.push(["info", `Renovierung knapp unter der 15-%-Grenze (${fmtE(0.15 * gebaeudeAK0)} netto in 3 Jahren). Spätere Arbeiten in den ersten 3 Jahren zählen mit.`]);
    if (e.bodenanteil < 15) hinweise.push(["warn", "Bodenanteil unter 15 %: Das Finanzamt rechnet meist mit der BMF-Arbeitshilfe und kommt oft höher raus. Dann sinkt die AfA."]);
    if (e.sonderAfa7b && !sonderOk) hinweise.push(["warn", `Sonder-AfA §7b gilt nur bis 5.200 €/m² Baukosten, hier ${fmtE(gebaeudeProQm)}/m². Wird nicht angesetzt.`]);
    if (e.sonderAfa7b && sonderOk) hinweise.push(["info", "Sonder-AfA §7b nur für Neubau mit EH40/QNG-Nachweis und Bauantrag 2023–2029. Bitte Voraussetzungen prüfen."]);
    if (afaArt === "degressiv5" && e.baujahr < 2023) hinweise.push(["warn", "Degressive AfA (5 %) gibt es nur für Neubauten mit Baubeginn 10/2023–9/2029 bzw. Kauf im Jahr der Fertigstellung."]);
    if (kz.bruttorendite != null && kz.bruttorendite < e.d1Zins / 100) hinweise.push(["warn", `Bruttomietrendite (${fmtP(kz.bruttorendite)}) liegt unter dem Zins (${fmtP(e.d1Zins / 100)}). Jeder geliehene Euro kostet mehr, als er an Miete bringt.`]);
    if (kz.faktor > 30) hinweise.push(["warn", `Kaufpreisfaktor ${kz.faktor.toFixed(1)}: sehr teuer. Das rechnet sich fast nur über Wertsteigerung.`]);
    if (kz.dscr != null && kz.dscr < 1) hinweise.push(["warn", `Die Miete nach Kosten deckt nur ${fmtP(kz.dscr)} der Kreditrate. Den Rest zahlst du jeden Monat zu, Banken sehen das bei der nächsten Finanzierung kritisch.`]);
    const puffer = [e.mietausfall > 0 ? `Mietausfall ${String(e.mietausfall).replace(".", ",")} %` : null,
                    e.instandhaltungEigen > 0 ? `Instandhaltung ${String(e.instandhaltungEigen).replace(".", ",")} €/m²` : null].filter(Boolean);
    if (!e.pufferImCf && puffer.length) hinweise.push(["info", `${puffer.join(" und ")} ${puffer.length > 1 ? "sind" : "ist"} ein Puffer, kein Geld, das fließt. Deshalb nicht im Cashflow und in der Rendite, sondern im Stresstest. Größere Arbeiten (Dach, Heizung, Bad) als Investition eintragen, dann zählen sie in ihrem Jahr.`]);
    if (e.pufferImCf && e.mietausfall <= 0) hinweise.push(["info", "Kein Mietausfall angesetzt. 2 % (etwa eine Woche im Jahr) sind realistischer."]);
    const instGesamt = e.instandhaltungEigen + (e.hausgeldNichtUml * 12 / Math.max(1, e.wohnflaeche)) * 0.6;
    if (e.baujahr < 1990 && instGesamt < 12 && !massnahmen.some(m => m.zahlung === "eigen")) hinweise.push(["info", "Älteres Gebäude ohne geplante Investitionen: Mit eigener Instandhaltung (Sondereigentum, z. B. Bad, Fenster) von 1–2 €/m² im Monat rechnen und größere Posten als Investition eintragen."]);
    if (restNachBindung != null && d1 > 0 && restNachBindung / d1 > 0.75) hinweise.push(["warn", `Nach der Zinsbindung sind noch ${fmtP(restNachBindung / d1)} des Bankdarlehens offen. Zinsänderungsrisiko ist groß, siehe Stresstest.`]);
    if (!steuerfrei) hinweise.push(["info", `Verkauf zum ${verkaufDatum} liegt in der Spekulationsfrist (10 Jahre). Veräußerungsgewinn wird versteuert (${fmtE(spekSteuer)}).`]);
    const kSatz = kappungSatz(e), z1 = v => String(Math.round(v * 10) / 10).replace(".", ",");
    for (const s of schritte) {
      const u = einheitVon(s.einheit), fl = u ? u.flaeche : e.wohnflaeche, wo = u ? ` (${u.name})` : "";
      if (s.einheit && !u) { hinweise.push(["warn", `Ein Ereignis ${s.jahr} im Szenario gehört zu einer Einheit, die es in der Mieterliste nicht mehr gibt. Es wird ignoriert.`]); continue; }
      if (s.art === "erhoehung" && s.prozent > kSatz)
        hinweise.push(["warn", `Mieterhöhung ${s.jahr}${wo} um ${String(s.prozent).replace(".", ",")} %: Im laufenden Mietverhältnis sind nach §558 BGB höchstens ${kSatz} % in 3 Jahren drin und nur bis zur ortsüblichen Vergleichsmiete. Mehr geht nur nach Ende einer Preisbindung, bei Neuvermietung oder über Modernisierung (§559).`]);
      if (s.art === "neuvermietung" && s.modernisiert) {
        const noetig = 1100 * fl;   // BGH: etwa ein Drittel der Neubaukosten (~3.300 €/m²)
        if (s.renovierung < noetig) hinweise.push(["warn", `Modernisierung ${s.jahr}${wo}: „Umfassend“ heißt nach BGH Kosten von etwa einem Drittel eines Neubaus (grob ${fmtE(noetig)} bei ${String(fl).replace(".", ",")} m²) und Neubau-ähnlicher Zustand. Mit ${fmtE(s.renovierung)} greift die Mietpreisbremse sonst doch.`]);
        else hinweise.push(["info", `Modernisierung ${s.jahr}${wo}: Erstvermietung nach umfassender Modernisierung, die Mietpreisbremse gilt nicht (§556f BGB). Das gilt nur für diese erste Vermietung, spätere Erhöhungen laufen normal über den Mietspiegel.`]);
      } else if (s.art === "neuvermietung" && u && u.vergleichsmiete > 0 && s.neueMiete > 0) {
        const vmDa = u.vergleichsmiete * fl * Math.pow(1 + ms, tVon(s.jahr) - 1);
        if (s.neueMiete > 1.1 * vmDa && (e.bundesland === "BE" || kSatz <= 15))
          hinweise.push(["info", `Neuvermietung ${s.jahr}${wo}: ${fmtE(s.neueMiete)} liegen über Vergleichsmiete + 10 % (${fmtE(1.1 * vmDa)}). Gilt dort die Mietpreisbremse, geht das nur, wenn die Vormiete höher war oder umfassend modernisiert wurde.`]);
      } else if (s.art === "neuvermietung" && e.bundesland === "BE" && s.neueMiete > 0)
        hinweise.push(["info", `Neuvermietung ${s.jahr}${wo}: In Berlin gilt die Mietpreisbremse, die neue Miete darf höchstens Mietspiegel + 10 % sein (außer die Vormiete war höher oder es wurde umfassend modernisiert).`]);
    }
    // Mieterliste
    const monatText = idx => { const i = idx - 1, j = e.startjahr + Math.floor(i / 12), m = ((i % 12) + 12) % 12 + 1; return `${String(m).padStart(2, "0")}/${j}`; };
    const M = N * 12;
    const einheiten = mm.virtuell ? [] : mm.einheiten.map(s => {
      const u = s.u, vmStart = u.vergleichsmiete * u.flaeche;
      const jahresMiete = jahre.map(j => { let x = 0; for (let i = (j.t - 1) * 12 + 1; i <= j.t * 12; i++) x += s.kalt[i]; return x; });
      let leerMonate = 0; for (let i = 1; i <= M; i++) leerMonate += s.v[i];
      const ereignisse = s.ereignisse.map(x => Object.assign({}, x, { datum: monatText(x.idx) }));
      return { id: u.id, name: u.name, art: u.art, vertrag: u.vertrag, modus: s.modus, flaeche: u.flaeche, anteil: s.anteil, leer: u.leer,
               miete: u.miete, mieteJetzt: u.leer ? 0 : u.miete, kalt: s.kalt, soll: s.soll, hist: s.hist, v: s.v, ereignisse,
               frueh: s.frueh, fruehDatum: s.frueh != null ? monatText(s.frueh) : null,
               naechste: ereignisse.find(x => /^(§558|Index|Staffel)/.test(x.anlass)) || null,
               vmStart, potenzial: vmStart > 0 ? vmStart - u.miete : null, vmEnde: mm.vm(s, M),
               mieteEnde: s.soll[M], jahresMiete, leerMonate,
               kaufpreisAnteil: kp * s.anteil, satz: u.satz };
    });
    for (const s of mm.virtuell ? [] : mm.einheiten) {
      const u = s.u;
      if (s.modus === "558" && !u.seit && !u.leer) hinweise.push(["info", `${u.name}: Datum der letzten Mieterhöhung bzw. des Einzugs fehlt. Gerechnet wird mit der ersten Erhöhung frühestens ab ${monatText(4)}.`]);
      if (u.vergleichsmiete > 0 && !u.leer && u.miete > 1.2 * u.vergleichsmiete * u.flaeche)
        hinweise.push(["info", `${u.name} liegt ${Math.round((u.miete / (u.vergleichsmiete * u.flaeche) - 1) * 100)} % über der Vergleichsmiete (${z1(u.miete / Math.max(1, u.flaeche))} statt ${z1(u.vergleichsmiete)} €/m²). Erhöhungen nach §558 gehen erst, wenn der Mietspiegel nachzieht. Bei einem Auszug wird es eher weniger.`]);
      if (u.leer && !u.vermietetAb) hinweise.push(["warn", `${u.name} steht leer und hat kein „vermietet ab“: bleibt im ganzen Zeitraum leer, du trägst die Nebenkosten. Beim Verkaufspreis nach Faktor zählt die erwartete Miete trotzdem.`]);
    }
    if (!mm.virtuell) {
      const ohneVm = mm.einheiten.filter(s => s.u.art === "wohnung" && s.u.vertrag === "normal" && !s.u.vergleichsmiete);
      if (ohneVm.length) hinweise.push(["info", `Ohne Vergleichsmiete (${ohneVm.map(s => s.u.name).join(", ")}): Die Miete steigt dort pauschal um ${z1(e.mietsteigerung)} % im Jahr. Mit Vergleichsmiete rechnet der Rechner die erlaubten Schritte nach §558 (Sperrfrist 15 Monate, Kappung ${kSatz} %).`]);
      if (!faktorModus) hinweise.push(["info", "Mehrfamilienhaus mit Mieterliste: Käufer rechnen meist mit Faktor × Jahresnettokaltmiete. Unter Prognose „Verkaufspreis aus“ auf Faktor stellen, dann heben Mieterhöhungen auch den Verkaufspreis."]);
    }
    if (e.bewertung === "faktor" && !faktorModus) hinweise.push(["warn", "Verkaufspreis nach Faktor geht nur mit einer Miete. Gerechnet wird mit dem Kaufpreis und der Wertsteigerung."]);
    if (faktorModus && !ende.neuWert) hinweise.push(["info", `Verkaufspreis ${fmtE(verkaufswert)} = Faktor ${z1(vFaktor)}${e.verkaufFaktor ? "" : " (wie beim Kauf)"} × Soll-Jahresnettokaltmiete ${fmtE(jnkmSoll(endIdx))}${e.wertsteigerung ? `, dazu ${z1(e.wertsteigerung)} % Faktoränderung p. a.` : ""}.`]);
    if (ende.neuWert) hinweise.push(["info", `Verkaufspreis ${fmtE(verkaufswert)}: ausgehend vom Objektwert ${fmtE(ende.neuWert.wert)} ab ${ende.neuWert.ab} (Ereignis im Szenario), weiter mit ${String(e.wertsteigerung).replace(".", ",")} % p. a.`]);
    if (leerVerkauf) hinweise.push(["info", `Verkauf zum ${verkaufDatum} nach dem Auszug: Preis = ${String(e.leerFaktor).replace(".", ",")} × Jahresnettokaltmiete der Neuvermietung (${fmtE(leerVerkauf.miete)}/Monat) = ${fmtE(leerVerkauf.wert)} statt ${fmtE(letzt.wert)} aus der Wertsteigerung.`]);
    for (const n of nachbeleihungen) {
      if (n.t < 1 || n.t > N) hinweise.push(["info", `Nachbeleihung ${n.jahr} liegt außerhalb von ${e.startjahr}–${e.startjahr + N - 1} und wird nicht gerechnet.`]);
      else if (!n.absetzbar) hinweise.push(["info", `Nachbeleihung ${n.jahr}: Die Zinsen sind nicht absetzbar, weil das Geld nicht in dieses Objekt fließt (z. B. Eigenkapital für den nächsten Kauf). Dort wären sie absetzbar, wenn das Darlehen direkt dem neuen Objekt zugeordnet ist.`]);
    }
    for (const m of massnahmen) if (m.t < 1 || m.t > N) hinweise.push(["info", `Maßnahme „${m.name || m.jahr}“ (${m.jahr}) liegt außerhalb von ${e.startjahr}–${e.startjahr + N - 1} und wird nicht gerechnet.`]);
    if (massnahmen.some(m => m.behandlung === "denkmal")) hinweise.push(["info", "Denkmal-AfA (§7i, im Sanierungsgebiet §7h): nur mit Bescheinigung der Denkmalbehörde, und die Maßnahmen müssen vorher mit ihr abgestimmt sein. Gilt auch innerhalb der 15-%-Grenze. Der Kaufpreis selbst bleibt bei der normalen AfA."]);
    if (umlageGekappt.length) hinweise.push(["info", `Modernisierungsumlage gekappt (§559: höchstens 3 €/m², bei unter 7 €/m² Miete 2 €/m² in 6 Jahren): ${umlageGekappt.join(", ")}.`]);
    if (massnahmen.some(m => m.zahlung === "ruecklage")) hinweise.push(["info", "Maßnahmen aus der Rücklage kosten dich kein zusätzliches Geld und sind steuerlich schon über das Hausgeld erfasst. Reicht die Rücklage nicht, den Rest als Sonderumlage (eigenes Geld) eintragen."]);
    if (e.eigenkapital > gesamtkosten) hinweise.push(["info", "Eigenkapital ist höher als die Gesamtkosten, es wird nur so viel eingesetzt wie nötig."]);

    return {
      e, kaufpreis: kp, kaufpreisMarkt: kpMarkt, grestSatz, nebenkosten, nebenkostenBrutto, erstattung, gesamtkosten, d1, d2, d3, darlehen: d1 + d2 + d3, ekEinsatz, gebaeudeAK, bodenAK, inventarAK, afaArt,
      anschaffungsnah, renovSofort, sonderOk, jahre, massnahmen, nachbeleihungen, investSumme, afaBasis, erloes, vfe, verkaufswert, leerVerkauf, verkaufDatum, endIdx, beiVerkauf, restMonat, mieteLeerMonat, schritte, veraeusserungsgewinn, spekSteuer, steuerfrei,
      nettoVerkauf, flows, rendite, summeCf, summeSteuer, zuzahlungen, investEigen, zuwachs, afaSumme,
      etf: { verlauf: etfVerlauf, brutto: depot, steuer: etfSteuer, netto: etfNetto, eingezahlt }, vorsprung,
      kz, hinweise, steuerJetzt: steuer(e.zve, e),
      einheiten, kappung: kSatz, startFaktor, vFaktor, faktorModus, jnkmSoll, monatText, mieteVertrag: mm.vertrag,
    };
  }

  // Varianten auf Basis der Eingaben
  function mit(ein, aenderung) { return rechnen(Object.assign({}, ein, aenderung)); }

  // Ohne Wertsteigerung heißt: Verkauf zum Kaufpreis. Bei Bewertung nach Faktor zählt auch der Wertzuwachs durch Mieterhöhungen nicht
  const OHNE_WERT = e => e.bewertung === "faktor" ? { wertsteigerung: 0, bewertung: "wert" } : { wertsteigerung: 0 };
  function ohneWertsteigerung(ein) { const e = normalisieren(ein); return mit(e, OHNE_WERT(e)); }

  function stresstest(ein) {
    const e = normalisieren(ein);
    const f = e.bewertung === "faktor" ? rechnen(e) : null;
    const faktorRunter = f && f.faktorModus ? { bewertung: "faktor", verkaufFaktor: Math.max(1, f.vFaktor - 2) } : null;
    const z = v => String(v).replace(".", ",");
    const puffer = e.pufferImCf ? null : [e.mietausfall > 0 ? `Mietausfall ${z(e.mietausfall)} %` : null,
      e.instandhaltungEigen > 0 ? `Instandhaltung ${z(e.instandhaltungEigen)} €/m²` : null].filter(Boolean).join(" + ");
    return [
      ["Deine Annahmen", {}],
      puffer ? [`Mit Puffer: ${puffer}`, { pufferImCf: true }] : null,
      ["Anschlusszins +3 %", { anschlussZins: e.anschlussZins + 3 }],
      ["Mietausfall 8 %", { mietausfall: 8, instandhaltungEigen: 0, pufferImCf: true }],
      ["Keine Mietsteigerung", { mietsteigerung: 0 }],
      [f ? "Verkauf zum Kaufpreis" : "Keine Wertsteigerung", OHNE_WERT(e)],
      faktorRunter ? [`Verkaufsfaktor 2 niedriger (${String(Math.round(faktorRunter.verkaufFaktor * 10) / 10).replace(".", ",")})`, faktorRunter] : null,
      ["Kosten steigen 4 % p. a.", { kostensteigerung: 4 }],
      ["Alles zusammen", Object.assign({ anschlussZins: e.anschlussZins + 3, mietausfall: 8, mietsteigerung: 0, wertsteigerung: 0, kostensteigerung: 4, pufferImCf: true }, faktorRunter || {})],
    ].filter(Boolean).map(([name, a]) => ({ name, r: mit(e, a) }));
  }

  function heatmap(ein, zeilen, spalten) {
    zeilen = zeilen || [0, 1, 2, 3, 4];           // Wertsteigerung
    spalten = spalten || [0, 1, 2, 3];            // Mietsteigerung
    return { zeilen, spalten, werte: zeilen.map(w => spalten.map(m => mit(ein, { wertsteigerung: w, mietsteigerung: m }))) };
  }

  // Alle Mietszenarien nebeneinander (Index -1 = alles bleibt wie gehabt)
  function szenarienVergleich(ein) {
    const e = normalisieren(ein);
    return [{ i: -1, name: "Wie gehabt" }].concat(e.szenarien.map((s, i) => ({ i, name: s.name })))
      .map(x => Object.assign(x, { r: mit(e, { szenario: x.i }) }));
  }

  // Rendite aufs Eigenkapital (IRR nach Steuern), wenn im Jahr n verkauft wird. Spätere Maßnahmen fallen dann weg
  function renditeVerlauf(ein) {
    const e = normalisieren(ein);
    const out = [];
    for (let n = 1; n <= e.jahre; n++) {
      const r = mit(e, { jahre: n });
      out.push({ stichtag: e.startjahr + n, n, irr: r.rendite ?? (r.zuwachs < 0 ? -1 : null),   // kein IRR bei mehr als Totalverlust -> -100 %
                 zuwachs: r.zuwachs, verkaufswert: r.verkaufswert, leer: !!r.leerVerkauf });
    }
    return out;
  }

  // Rendite aufs EK (IRR p. a. nach Steuern) bei Verkauf am Ende jedes Monats. Laufendes Jahr anteilig,
  // Maßnahmen und neue Kredite zählen voll (sie wirken zum Jahresbeginn). Nach einem Auszug: Faktor × JNKM der Neuvermietung
  function verkaufVerlauf(ein) {
    const r = rechnen(ein), out = [];
    for (let idx = 1; idx <= r.endIdx; idx++) out.push(r.beiVerkauf(idx));
    return out;
  }

  // Wertsteigerung, ab der die Immobilie den ETF schlägt
  function breakEvenWert(ein) {
    let lo = -5, hi = 12;
    const f = w => mit(ein, { wertsteigerung: w }).vorsprung;
    if (f(lo) > 0) return lo;
    if (f(hi) < 0) return null;
    for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (f(m) > 0) hi = m; else lo = m; }
    return (lo + hi) / 2;
  }

  // Alte Objekte: Schritte, die in den Szenarien stecken, in die gemeinsame Ereignisliste übernehmen (gleiche Schritte nur einmal)
  // und im Szenario auswählen. Erwartet normalisierte Eingaben, ändert sie direkt. true = es gab etwas umzuziehen
  function ereignisseUmziehen(e) {
    let neu = false, n = e.ereignisse.length;
    const inhalt = x => JSON.stringify(Object.keys(x).filter(k => k !== "id" && k !== "name").sort().map(k => [k, x[k]]));
    for (const sz of e.szenarien) {
      for (const x of sz.schritte) {
        let ev = e.ereignisse.find(v => inhalt(v) === inhalt(x));
        if (!ev) {
          let id; do id = "ev" + (++n); while (e.ereignisse.some(v => v.id === id));
          ev = Object.assign({ id, name: "" }, x);
          e.ereignisse.push(ev);
        }
        if (!sz.ereignisse.includes(ev.id)) sz.ereignisse.push(ev.id);
        neu = true;
      }
      sz.schritte = [];
    }
    return neu;
  }

  function fmtE(v) { return Math.round(v).toLocaleString("de-DE") + " €"; }
  function fmtP(v) { return (v * 100).toLocaleString("de-DE", { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + " %"; }

  root.Immo = { GREST, LAENDER, STANDARD, BEISPIEL, BEISPIEL_MFH, est, steuer, grenzsteuersatz, irr, rechnen, mit, stresstest,
                heatmap, breakEvenWert, normalisieren, szenarienVergleich, renditeVerlauf, verkaufVerlauf, ohneWertsteigerung,
                monatNorm, kappungSatz, ereignisseUmziehen, abweichbar };
})(typeof window !== "undefined" ? window : globalThis);
