/* Oberfläche des Immo-Rechners. Rechnen passiert in rechner.js, hier nur Anzeige, Speichern und Exposé. */
(function () {
  "use strict";
  const I = window.Immo;
  const $ = s => document.querySelector(s);
  const el = (tag, attrs, html) => { const n = document.createElement(tag); Object.assign(n, attrs || {}); if (html != null) n.innerHTML = html; return n; };

  // ---------- Formatierung ----------
  // Formatierer wiederverwenden: toLocaleString baut bei jedem Aufruf einen neuen (im Rendite-Graphen ein paar hundert pro Zeichnen)
  const NF = {};
  const nf = (min, max) => NF[min + "|" + max] || (NF[min + "|" + max] = new Intl.NumberFormat("de-DE", { minimumFractionDigits: min, maximumFractionDigits: max }));
  const eur = v => v == null || !isFinite(v) ? "–" : nf(0, 0).format(Math.round(v)) + " €";
  const eurK = v => Math.abs(v) >= 1e6 ? (v / 1e6).toLocaleString("de-DE", { maximumFractionDigits: 1 }) + " Mio"
    : Math.abs(v) >= 1e3 ? (v / 1e3).toLocaleString("de-DE", { maximumFractionDigits: Math.abs(v) < 1e4 ? 1 : 0 }) + "k" : Math.round(v).toString();
  const pct = (v, d = 1) => v == null || !isFinite(v) ? "–" : nf(d, d).format(v * 100) + " %";
  const vz = v => (v > 0 ? "+" : "") + eur(v);
  const cls = v => v > 0.5 ? "gut" : v < -0.5 ? "schlecht" : "";
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // Handy für Vollbild-Dialoge und Chat: schmal oder Touch im Querformat (wie in app.css)
  const HANDY_VOLL = "(max-width: 640px), (pointer: coarse) and (max-height: 500px)";

  // ---------- Eingabe-Schema ----------
  const LAENDER = Object.entries(I.LAENDER).map(([k, n]) => [k, `${n} (${String(I.GREST[k]).replace(".", ",")} %)`]);
  // Aufbau links (seit 30.09.2026 schlichter): vier Grundschritte mit den wichtigsten Feldern, seltene Felder hinter
  // „Mehr Felder“ (mehr: true), Szenarien, Investitionen und Notizen unter „Erweitert“. Steuer gehört zur Person und
  // steht im Profil (gilt für alle Objekte), AfA-Wahl gehört zum Objekt und steht unter Kauf → Mehr Felder.
  // info: true = rechnet nicht mit (zählt bei „Mehr Felder“ nicht als eigene Annahme), profi: true = fehlt in der einfachen Ansicht
  const EXPOSE_TEXTE = ["exposeObjekt", "exposeLage", "exposeZitat", "exposeMikro", "exposeErreichbar", "exposeEntwicklung", "exposeZustand",
    "exposeVermietung", "exposeMarktmiete", "exposeKonditionen", "exposeAngebot", "exposeMarktwert"];
  const ABSCHNITTE = [
    { titel: "Objekt und Kauf", schritt: 1, offen: true,
      tour: "Stimmen Art, Fläche, Baujahr und Kaufpreis? Unter „Mehr Felder“ stehen Notar, Grunderwerbsteuer, Renovierung und AfA.",
      kurz: (e, r) => `${eur(e.kaufpreis)} · ${alsText(Math.round(e.wohnflaeche * 10) / 10)} m² · Bj. ${e.baujahr}`, felder: [
      { k: "name", l: "Name", typ: "text", breit: true },
      { k: "typ", l: "Art", typ: "select", neu: true, opt: [["ETW", "Eigentumswohnung"], ["MFH", "Mehrfamilienhaus"], ["EFH", "Einfamilienhaus"], ["Gewerbe", "Gewerbe"]] },
      { k: "ort", l: "Ort", typ: "text" },
      { k: "adresse", l: "Straße und Hausnummer", typ: "text", mehr: true, info: true, hilfe: "fürs Finanzierungsexposé" },
      { k: "grundstueck", l: "Grundstücksfläche", u: "m²", mehr: true, info: true, hilfe: "fürs Exposé (Stammdaten), 0 = weglassen" },
      { k: "bundesland", l: "Bundesland", typ: "select", opt: LAENDER, hilfe: "bestimmt die Grunderwerbsteuer" },
      { k: "wohnflaeche", l: "Wohnfläche", u: "m²", ausListe: true, abgeleitet: r => r.einheiten.length ? "Summe der Mieterliste" : "",
        warn: v => !(v > 0) ? "Ohne Fläche gibt es keine Preise pro m²." : v < 10 ? "Unter 10 m²? Bitte prüfen." : "" },
      { k: "baujahr", l: "Baujahr", hilfe: "bestimmt die AfA: vor 1925 2,5 %, bis 2022 2 %, ab 2023 3 %",
        warn: (v, e) => v < 1000 ? "Bitte vierstellig, z. B. 1996. So zählt es als „vor 1925“." : v < 1800 ? "So alt? Bitte prüfen." : v > e.startjahr + 3 ? "Liegt in der Zukunft." : "" },
      { k: "kaufpreis", l: "Kaufpreis", u: "€", abgeleitet: r => r.kz.preisQm ? `${eur(r.kz.preisQm)}/m² · gesamt mit Nebenkosten ${eur(r.gesamtkosten)}` : "",
        warn: v => !(v > 0) ? "Ohne Kaufpreis rechnet nichts." : v < 10000 ? "Unter 10.000 €? Vielleicht fehlen Nullen." : "" },
      { k: "makler", l: "Makler (Käuferanteil)", u: "%", warn: v => v > 8 ? "Über 8 %? Üblich sind bis 3,57 %. Komma vergessen?" : v < 0 ? "Negativ?" : "" },
      { k: "notar", l: "Notar und Grundbuch", u: "%", mehr: true, warn: v => v > 4 ? "Üblich sind 1,5–2 %." : "" },
      { k: "grestManuell", l: "Grunderwerbsteuer", u: "%", mehr: true, auto: r => `${alsText(I.GREST[r.e.bundesland] ?? 5)} % (${I.LAENDER[r.e.bundesland] || "Bundesland"})`,
        warn: v => v != null && (v < 0 || v > 7) ? "Grunderwerbsteuer liegt zwischen 3,5 und 6,5 %." : "" },
      { k: "erstattung", l: "Erstattung vom Verkäufer", u: "€", mehr: true, abgeleitet: r => r.erstattung ? `Nebenkosten netto ${eur(r.nebenkosten)}` : "", hilfe: "Zuschuss des Verkäufers zu Makler, Notar oder Grunderwerbsteuer. Senkt Gesamtkosten und die Anschaffungskosten für AfA und Verkaufsgewinn" },
      { k: "renovierung", l: "Renovierung direkt nach Kauf", u: "€", mehr: true, hilfe: "zahlst du aus eigenem Geld, sie kommt zum Eigenkapital dazu. Über 15 % der Gebäudekosten (netto, 3 Jahre) wird sie abgeschrieben statt sofort abgesetzt" },
      { k: "inventar", l: "davon Küche/Möbel im Kaufpreis", u: "€", mehr: true, hilfe: "separat im Kaufvertrag ausgewiesen, 10 Jahre AfA, keine Grunderwerbsteuer" },
      { k: "bodenanteil", l: "Bodenanteil am Kaufpreis", u: "%", mehr: true, hilfe: "Stadt 25–40 %, Land eher 15–25 %. BMF-Arbeitshilfe prüft das",
        warn: v => v < 10 || v > 70 ? "Ungewöhnlich, üblich sind 15–40 %." : "" },
      { k: "afaArt", l: "AfA", typ: "select", mehr: true, opt: [["auto", "automatisch nach Baujahr"], ["linear2", "linear 2 %"], ["linear25", "linear 2,5 %"], ["linear3", "linear 3 %"], ["degressiv5", "degressiv 5 % (Neubau)"]] },
      { k: "afaManuell", l: "AfA-Satz aus Gutachten", u: "%", mehr: true, hilfe: "kürzere Restnutzungsdauer per Gutachten, leer = gesetzlich",
        auto: r => `${{ linear2: "2 %", linear25: "2,5 %", linear3: "3 %", degressiv5: "5 % degressiv" }[r.afaArt] || "2 %"} ${r.e.afaArt === "auto" ? "nach Baujahr" : "gesetzlich"}`,
        warn: v => v != null && (v <= 0 || v > 10) ? "Gutachten-AfA liegt meist zwischen 2,5 und 10 %." : "" },
      { k: "sonderAfa7b", l: "Sonder-AfA §7b (EH40/QNG)", typ: "check", mehr: true },
      { k: "kaeufer", l: "Käufer", typ: "select", mehr: true, info: true, profi: true, opt: () => kaeuferOptionen(), hilfe: "Person, GbR oder Firma. Anlegen im Profil. Steht im Exposé und in der Auswertung" },
    ] },
    { titel: "Miete und Kosten", schritt: 2, offen: true,
      tour: e => hatListe(e) ? "Die Miete kommt aus der Mieterliste darunter: Flächen, Mieten und Leerstand je Einheit prüfen. Dazu die laufenden Kosten fürs Haus." : "Stimmen Kaltmiete und Hausgeld? Die Aufteilung umlagefähig / nicht umlagefähig steht meist in der Hausgeldabrechnung.",
      kurz: e => `${eur(e.kaltmiete)}/M · ${eur(e.hausgeldUml + e.hausgeldNichtUml)} ${e.typ === "ETW" ? "Hausgeld" : "Kosten"}`, felder: [
      { k: "kaltmiete", l: "Nettokaltmiete", u: "€/M", ausListe: true, abgeleitet: r => [r.kz.mieteQm ? `${r.kz.mieteQm.toLocaleString("de-DE", { maximumFractionDigits: 2 })} €/m²` : "",
        r.einheiten.length ? (Math.abs(r.kz.mieteSoll - r.e.kaltmiete) > 0.5 ? `voll vermietet ${eur(r.kz.mieteSoll)}` : "aus der Mieterliste") : ""].filter(Boolean).join(" · "),
        warn: (v, e) => { const m = e.wohnflaeche > 0 ? v / e.wohnflaeche : null;
          return m == null || !(v > 0) ? "" : m > 40 ? `${alsText(Math.round(m))} €/m² ist sehr hoch. Tippfehler?` : m < 2 ? `${alsText(Math.round(m * 10) / 10)} €/m² ist sehr niedrig. Tippfehler?` : ""; } },
      { k: "nebenEinnahmen", l: "Stellplatz, Garage …", u: "€/M", hilfe: e => e.einheiten && e.einheiten.length ? "Stellplätze lieber als Einheit in die Mieterliste, dann mit eigenem Vertrag" : "" },
      { k: "hausgeldUml", l: e => e.typ === "ETW" ? "Hausgeld umlagefähig" : "Betriebskosten umlagefähig", u: "€/M", hilfe: e => e.typ === "ETW" ? "zahlt der Mieter über die Nebenkosten zurück" : "fürs ganze Haus: Grundsteuer, Wasser, Müll, Versicherung … Bei Leerstand trägst du den Anteil der leeren Fläche" },
      { k: "hausgeldNichtUml", l: e => e.typ === "ETW" ? "Hausgeld nicht umlagefähig" : "Nicht umlagefähige Kosten", u: "€/M", hilfe: e => e.typ === "ETW" ? "Verwaltung WEG, Rücklage, Instandhaltung Gemeinschaft" : "Hausverwaltung, Kontoführung, nicht umlegbare Versicherungen" },
      { k: "mietsteigerung", l: e => e.einheiten && e.einheiten.length ? "Mietsteigerung / Mietspiegel" : "Mietsteigerung", u: "% p. a.", mehr: true,
        hilfe: e => e.einheiten && e.einheiten.length ? "so schnell steigt die Vergleichsmiete. Wohnungen mit Vergleichsmiete ziehen in erlaubten Schritten nach (§558), die ohne steigen pauschal" : "" },
      { k: "mietausfall", l: "Mietausfall / Leerstand", u: "%", mehr: true, hilfe: "2 % ≈ eine Woche pro Jahr. Puffer: nur im Stresstest, nicht im Cashflow" },
      { k: "instandhaltungEigen", l: "Eigene Instandhaltung", u: "€/m² p. a.", mehr: true, hilfe: e => (e.typ === "ETW" ? "Sondereigentum: Bad, Böden, Fenster innen. 8–15 €/m² sind üblich" : "ganzes Haus inkl. Dach, Fassade, Heizung: Altbau 12–18 €/m² (II. BV rund 12–15 €)") + ". Puffer: nur im Stresstest, konkrete Arbeiten unter Investitionen eintragen" },
      { k: "verwaltungSE", l: "Mietverwaltung der Wohnung (SE)", u: "€/M", mehr: true },
      { k: "sonstigeWK", l: "Sonstige Werbungskosten", u: "€ p. a.", mehr: true, hilfe: "Fahrten, Konto, Steuerberater anteilig" },
      { k: "kostensteigerung", l: "Kostensteigerung", u: "% p. a.", mehr: true },
    ] },
    { titel: "Mieterliste", schritt: 2, unter: true, nur: e => e.typ !== "ETW" || (e.einheiten || []).length > 0, offen: true,
      kurz: (e, r) => r.einheiten.length ? `${r.einheiten.length} Einheiten${r.einheiten.some(u => u.leer) ? ` · ${r.einheiten.filter(u => u.leer).length} leer` : ""}` : "noch keine", eigen: einheitenBauen },
    { titel: "Finanzierung", schritt: 3,
      tour: "Eigenkapital, Zins, Tilgung und Zinsbindung aus deinem Finanzierungsangebot. Anschlusszins, Vorfälligkeit und ein 2. Darlehen stehen unter „Mehr Felder“.",
      kurz: (e, r) => `${eur(r.ekEinsatz)} EK · ${alsText(e.d1Zins)} % · ${e.d1Bindung} J. fest`, felder: [
      { k: "eigenkapital", l: "Eigenkapital", u: "€", abgeleitet: r => `Darlehen ${eur(r.darlehen)} · Beleihung ${pct(r.kz.beleihung, 0)}${r.e.renovierung > 0 ? ` · dazu Renovierung ${eur(r.e.renovierung)} aus eigenem Geld` : ""}` },
      { k: "d1Zins", l: "Sollzins", u: "%", warn: v => v > 10 ? "Über 10 %? Komma vergessen?" : v < 0 ? "Negativ?" : "" },
      { k: "d1Tilgung", l: "Anfängliche Tilgung", u: "%", abgeleitet: r => `Rate ${eur(r.d1 * (r.e.d1Zins + r.e.d1Tilgung) / 1200)}/M`,
        warn: v => v > 10 ? "Über 10 %? Komma vergessen?" : v < 0 ? "Negativ?" : "" },
      { k: "d1Bindung", l: "Zinsbindung", u: "Jahre", warn: v => v > 30 ? "Länger als 30 Jahre ist unüblich." : v < 1 ? "Mindestens 1 Jahr." : "" },
      { k: "anschlussZins", l: "Anschlusszins danach", u: "%", mehr: true, abgeleitet: r => r.kz.restNachBindung != null ? `Rest dann ${eur(r.kz.restNachBindung)}` : "",
        warn: v => v > 12 ? "Über 12 %? Komma vergessen?" : "" },
      { k: "anschlussTilgung", l: "Tilgung danach", u: "%", mehr: true },
      { k: "vfeZinsdiff", l: "Vorfälligkeit: Zinsdifferenz", u: "% p. a.", mehr: true, hilfe: "Verkauf in der Zinsbindung kostet Vorfälligkeitsentschädigung: Vertragszins minus heutiger Wiederanlagezins, auf die Restschuld bis Bindungsende. Nach 10 Jahren kündbar (§489 BGB), dann keine. 0 = ohne" },
      { k: "d2Betrag", l: "2. Darlehen (KfW …)", u: "€", mehr: true },
      { k: "d2Zins", l: "Zins 2. Darlehen", u: "%", mehr: true, nur: e => e.d2Betrag > 0 },
      { k: "d2Tilgung", l: "Tilgung 2. Darlehen", u: "%", mehr: true, nur: e => e.d2Betrag > 0 },
      { k: "d2TilgFrei", l: "Tilgungsfreie Jahre", u: "Jahre", mehr: true, nur: e => e.d2Betrag > 0 },
      { k: "d3Betrag", l: "Verkäuferdarlehen", u: "€", mehr: true,
        hilfe: "Teil des Kaufpreises, den der Verkäufer stundet. Mindert das Bankdarlehen. Für einen Vergleich besser als Abweichung in einem Szenario" },
      { k: "d3Anteil", l: "Verkäuferdarlehen in % vom Kaufpreis", u: "%", mehr: true, nur: e => !(e.d3Betrag > 0), hilfe: "statt eines Betrags, folgt dem Kaufpreis (auch dem eines Szenarios)" },
      { k: "d3Zins", l: "Zins Verkäuferdarlehen", u: "%", mehr: true, nur: e => e.d3Betrag > 0 || e.d3Anteil > 0 },
      { k: "d3Tilgung", l: "Tilgung Verkäuferdarlehen", u: "%", mehr: true, nur: e => e.d3Betrag > 0 || e.d3Anteil > 0, hilfe: "0 = endfällig, Rest wird beim Verkauf abgelöst" },
      { k: "d3TilgFrei", l: "Tilgungsfreie Jahre (Verkäufer)", u: "Jahre", mehr: true, nur: e => e.d3Betrag > 0 || e.d3Anteil > 0 },
    ] },
    { titel: "Prognose", schritt: 4,
      tour: "Wie lange willst du halten, und was passiert mit dem Wert? Die Wertsteigerung ist die unsicherste Annahme, im Stresstest siehst du, was ohne sie bleibt.",
      kurz: e => `${e.jahre} Jahre · ${String(e.wertsteigerung).replace(".", ",")} % ${e.bewertung === "faktor" ? "Faktor" : "Wert"}`, felder: [
      { k: "jahre", l: "Haltedauer", u: "Jahre", hilfe: "unter 10 Jahren wird der Verkaufsgewinn versteuert",
        warn: v => v > 40 ? "Gerechnet wird mit 40 Jahren (Höchstwert)." : v < 1 ? "Gerechnet wird mit 1 Jahr." : v % 1 ? `Gerechnet wird mit ${Math.round(v)} Jahren.` : "" },
      { k: "bewertung", l: "Verkaufspreis aus", typ: "select", mehr: e => e.typ === "ETW", opt: [["wert", "Kaufpreis + Wertsteigerung"], ["faktor", "Faktor × Jahresnettokaltmiete"]],
        nachher: e => { if (e.bewertung === "faktor" && e.wertsteigerung === 2) { e.wertsteigerung = 0; toast("Wertsteigerung heißt jetzt Faktoränderung und steht auf 0 %: Mieterhöhungen heben den Preis schon."); } }, neu: true,
        hilfe: "Faktor ist beim MFH üblich: steigen die Mieten, steigt der Preis mit. Gerechnet mit der Soll-Miete (Leerstand zählt mit der erwarteten Miete)" },
      { k: "verkaufFaktor", l: "Verkaufsfaktor", u: "× Jahresmiete", nur: e => e.bewertung === "faktor",
        auto: r => r.startFaktor ? `${alsText(Math.round(r.startFaktor * 10) / 10)} (Faktor beim Kauf)` : "Faktor beim Kauf",
        hilfe: "leer = Faktor beim Kauf (Kaufpreis / Soll-JNKM inkl. Stellplätzen)", warn: v => v != null && v > 45 ? "Über 45? Bitte prüfen." : "" },
      { k: "wertsteigerung", l: e => e.bewertung === "faktor" ? "Faktoränderung" : "Wertsteigerung", u: "% p. a.",
        hilfe: e => e.bewertung === "faktor" ? "zusätzlich zur Miete: steigt oder fällt der Faktor pro Jahr? 0 = gleicher Faktor wie beim Kauf" : "die wichtigste und unsicherste Annahme. Inflation allein sind ~2 %",
        warn: v => Math.abs(v) > 8 ? "Sehr optimistisch bzw. pessimistisch, bitte prüfen." : "" },
      { k: "startjahr", l: "Erstes Jahr (Kauf)", mehr: true, hilfe: "Jahr 1 der Rechnung. Szenarien und Maßnahmen trägst du in Kalenderjahren ein",
        warn: v => v < 2000 || v > 2100 ? "Bitte ein Jahr wie 2026." : "" },
      { k: "verkaufskosten", l: "Verkaufskosten", u: "%", mehr: true },
      { k: "etfRendite", l: "Vergleich: ETF-Rendite", u: "% p. a.", mehr: true, hilfe: "MSCI World langfristig ~6–7 % vor Steuer", warn: v => v > 12 ? "Über 12 % ist sehr optimistisch." : "" },
      { k: "leerFaktor", l: "Verkauf nach Auszug: Faktor", u: "× Jahresmiete", mehr: true, nur: e => e.bewertung !== "faktor", hilfe: "Kaufpreis beim Verkauf nach einem Auszug = Faktor × Jahresnettokaltmiete der Neuvermietung. Gilt ab dem 1.1. nach dem Auszug (Auszug zum 1.1. sofort). 0 = aus" },
    ] },
    { titel: "Szenarien", erweitert: true, kurz: e => e.szenario >= 0 && e.szenarien[e.szenario] ? `aktiv: ${e.szenarien[e.szenario].name}`
      : e.szenarien.length ? `${e.szenarien.length} angelegt, keins aktiv` : "keine", eigen: szenarienBauen },
    { titel: "Ereignisse", erweitert: true, kurz: e => (e.ereignisse || []).length ? `${e.ereignisse.length} geplant` : "keine", eigen: ereignisseBauen },
    // Eingeplante Maßnahmen ohne Betrag zählen mit („1 ohne Betrag“), sonst stünde nach „Einplanen“ hier „keine“
    { titel: "Investitionen & Nachbeleihung", erweitert: true, kurz: (e, r) => { const ohne = (e.investitionen || []).filter(m => m.art !== "darlehen" && !(m.betrag > 0)).length;
      return [r.investSumme ? `${eur(r.investSumme)} Invest.` : "", ohne ? `${ohne} ohne Betrag` : "", r.nachbeleihungen.length ? `${eur(r.nachbeleihungen.reduce((s, n) => s + n.betrag, 0))} Kredit` : ""].filter(Boolean).join(" · ") || "keine"; }, eigen: investitionenBauen },
    { titel: "Texte fürs Exposé", erweitert: true, profi: true,
      gruppen: [["Lage und Objekt", ["exposeObjekt", "exposeLage", "exposeZitat", "exposeZitatQuelle", "exposeMikro", "exposeErreichbar", "exposeEntwicklung"]],
        ["Zustand und Vermietung", ["exposeZustand", "exposeVermietung", "exposeMarktmiete"]],
        ["Finanzierung und Marktwert", ["exposeKonditionen", "exposeAngebot", "exposeMarktwert", "vergleichspreisQm", "marktFaktor"]]], kurz: e => { const n = EXPOSE_TEXTE.filter(k => e[k]).length; return n ? `${n} von ${EXPOSE_TEXTE.length} Texten` : ""; }, felder: [
      { k: "exposeObjekt", l: "Objektvorstellung", typ: "textarea", breit: true, hilfe: "Bauweise, Ausstattung, Besonderheiten, Potenzial. Der Claude im Chat schreibt dir alle Texte auf Wunsch" },
      { k: "exposeLage", l: "Standort (Makrolage)", typ: "textarea", breit: true, hilfe: "Stadt und Region: Wirtschaft, Bevölkerung, Mietentwicklung" },
      { k: "exposeZitat", l: "Zitat zum Wohnungsmarkt", typ: "textarea", breit: true, hilfe: "ein prägnanter Satz für die Zitatseite" },
      { k: "exposeZitatQuelle", l: "Quelle des Zitats", typ: "text", breit: true },
      { k: "exposeMikro", l: "Mikrolage", typ: "textarea", breit: true, hilfe: "Umfeld, Straße, Nahversorgung, Verkehr" },
      { k: "exposeErreichbar", l: "Erreichbarkeiten", typ: "textarea", breit: true, hilfe: "eine Zeile je Ziel, z. B. „Hauptbahnhof – 350 m – 5 Min. zu Fuß“" },
      { k: "exposeEntwicklung", l: "Entwicklung des Orts", typ: "textarea", breit: true, hilfe: "eine Zeile je Punkt mit Haken, z. B. „Wachsende Bevölkerung“. Grafiken dazu als Foto „Grafik“" },
      { k: "exposeZustand", l: "Zustand", typ: "textarea", breit: true, hilfe: "Gesamteindruck. Die Tabelle je Gewerk kommt aus der Renovierungsaufstellung" },
      { k: "exposeVermietung", l: "Vermietungssituation", typ: "textarea", breit: true, hilfe: "Vermietungsstand, Nachfrage, erzielbare Mieten, Pläne bei Mieterwechsel" },
      { k: "exposeMarktmiete", l: "Referenz-Mieten", typ: "textarea", breit: true, hilfe: "eine Zeile je Quelle mit Link, z. B. „Mietpreise.info – 11,12 € – https://…“. Der Durchschnitt wird gerechnet" },
      { k: "exposeKonditionen", l: "Gewünschte Konditionen", typ: "textarea", breit: true, hilfe: "eine Zeile je Punkt, z. B. „Zinsbindung 10 Jahre“. Leer = aus der Finanzierung" },
      { k: "exposeAngebot", l: "Wir bieten (Sicherheiten)", typ: "textarea", breit: true, hilfe: "eine Zeile je Punkt. Leer = erstrangige Grundschuld und Eigenkapital" },
      { k: "exposeMarktwert", l: "Marktwert: Begründung", typ: "textarea", breit: true, hilfe: "warum der Kaufpreis unter dem Marktwert liegt" },
      { k: "vergleichspreisQm", l: "Realistischer Marktpreis", u: "€/m²", hilfe: "für Marktwert und Einkaufsgewinn, 0 = weglassen" },
      { k: "marktFaktor", l: "Marktüblicher Faktor", u: "× Jahresmiete", hilfe: "für den Ertragswert, 0 = weglassen" },
    ] },
    { titel: "Fotos fürs Exposé", erweitert: true, profi: true, kurz: () => { const b = aktuell && bilderCache[aktuell.id]; return b && b.length ? `${b.length} Fotos` : ""; }, eigen: fotosBauen },
    { titel: "Notizen", erweitert: true, kurz: e => e.notiz ? `${e.notiz.split("\n").filter(Boolean).length} Zeilen` : "", felder: [{ k: "notiz", l: "", typ: "textarea", breit: true }] },
  ];
  // Steuer: gehört zur Person, steht im Profil und gilt für alle Objekte (der Server schreibt es in jedes Objekt)
  const STEUER_FELDER = [
    { k: "zve", l: "Zu versteuerndes Einkommen", u: "€", hilfe: "ohne deine Immobilien, steht im letzten Steuerbescheid" },
    { k: "veranlagung", l: "Veranlagung", typ: "select", opt: [["einzel", "Einzeln"], ["zusammen", "Zusammen (Splitting)"]] },
    { k: "kirche", l: "Kirchensteuer", typ: "select", opt: [["0", "Keine"], ["8", "8 % (BY, BW)"], ["9", "9 %"]] },
    { k: "einkommenSteigerung", l: "Einkommen steigt", u: "% p. a." },
    { k: "grenzManuell", l: "Grenzsteuersatz fest", u: "%", hilfe: "leer = exakt nach Tarif 2026 rechnen (empfohlen)" },
  ];

  // Vorlagen für die typischen Fälle. Mit Mieterliste: Auszug der am schlechtesten vermieteten Wohnung
  const SZENARIO_VORLAGEN = e => {
    const verhandelt = { name: "Kaufpreis 5 % verhandelt", kaufpreis: Math.round(e.kaufpreis * 0.95 / 1000) * 1000, schritte: [] };
    const vkd = { name: "Ohne Eigenkapital, 20 % Verkäuferdarlehen", schritte: [],
      abweichungen: { eigenkapital: 0, d3Anteil: 20, d3Zins: 3, d3Tilgung: 0 } };
    return SZENARIO_MIETE(e).concat(e.kaufpreis > 0 ? [verhandelt, vkd] : []);
  };
  const SZENARIO_MIETE = e => {
    const we = (e.einheiten || []).filter(u => u.art === "wohnung" && !u.leer && u.flaeche > 0);
    if (we.length) {
      const u = we.slice().sort((a, b) => a.miete / a.flaeche - b.miete / b.flaeche)[0];
      return [{ name: `Auszug ${u.name}, renovieren, neu vermieten`, schritte: [{ jahr: e.startjahr + 3, art: "neuvermietung", einheit: u.id, leerMonate: 3,
        renovierung: Math.round(u.flaeche * 250 / 1000) * 1000, neueMiete: u.vergleichsmiete > 0 ? 0 : Math.round(u.miete * 1.3 / 10) * 10 }] }];
    }
    return [
      { name: "Erhöhung +40 %", schritte: [{ jahr: e.startjahr + 2, art: "erhoehung", prozent: 40 }] },
      { name: "Auszug, renovieren, neu vermieten", schritte: [{ jahr: e.startjahr + 3, art: "neuvermietung", leerMonate: 3,
        renovierung: Math.round(e.wohnflaeche * 250 / 1000) * 1000, neueMiete: Math.round(e.kaltmiete * 1.3 / 10) * 10 }] },
    ];
  };

  // ---------- Zustand ----------
  // Geteilter Link /teilen/<token> (Coinvestoren, ohne Anmeldung): ein Objekt, nur lesen. Änderungen bleiben in diesem Tab
  const TEILEN = (location.pathname.match(/^\/teilen\/([\w-]{24,64})$/) || [])[1] || null;
  let teilenVon = "";
  let objekte = [];           // vom Server
  let aktuell = null;         // {id, name, eingaben}
  let ergebnis = null;
  let serverDa = true;
  let ich = null, ansicht = null;   // angemeldeter Nutzer und wessen Objekte offen sind (Admin-Ansicht)
  let speicherTimer = null;
  let aktiverTab = "ueberblick";
  const offeneEinheiten = new Set();   // aufgeklappte Karten in der Mieterliste
  let einheitGewaehlt = null;          // Detailansicht im Tab "Einheiten"
  const LOKAL = "immo-rechner-v1";

  const neueId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  function lokalLesen() { try { return JSON.parse(localStorage.getItem(LOKAL) || "{}"); } catch { return {}; } }
  function lokalSchreiben(d) { try { localStorage.setItem(LOKAL, JSON.stringify(Object.assign(lokalLesen(), d))); } catch { /* egal */ } }

  // Hinweis unten in der Mitte. Bleibt so lange stehen, wie man zum Lesen braucht (60 ms je Zeichen, mindestens 3 s), mit Knopf
  // (z. B. „Rückgängig“) 8 s. Fehler kommen als role=alert mit ×. Ist ein Dialog offen, wandert der Toast hinein, sonst läge er
  // unter dem Dialog und wäre nicht klickbar
  function toast(text, opt = {}) {
    const t = $("#toast"), dlg = [...document.querySelectorAll("dialog[open]")].pop();
    (dlg || document.body).appendChild(t);
    // geht der Dialog zu, solange der Toast steht, wandert er zurück (sonst verschwände z. B. „Rückgängig“ mit dem Dialog)
    if (dlg) dlg.addEventListener("close", () => { if (t.parentElement === dlg) document.body.appendChild(t); }, { once: true });
    t.innerHTML = "";
    t.appendChild(el("span", { textContent: text }));
    const weg = () => { clearTimeout(toast.t); t.classList.remove("an", "klickbar"); };
    if (opt.knopf) t.appendChild(knopf(opt.knopf, "", () => { weg(); opt.fn(); }, "toast-knopf"));
    if (opt.knopf || opt.fehler) t.appendChild(knopf("×", "Schließen", weg, "toast-zu"));
    t.setAttribute("role", opt.fehler ? "alert" : "status");
    t.classList.toggle("fehler", !!opt.fehler);
    t.classList.toggle("klickbar", !!(opt.knopf || opt.fehler));
    t.classList.add("an");
    const ms = opt.ms || (opt.knopf ? 8000 : Math.max(3000, 60 * text.length));
    const starten = d => { clearTimeout(toast.t); toast.t = setTimeout(() => { weg(); if (opt.danach) opt.danach(); }, d); };
    starten(ms);
    t.onmouseenter = () => clearTimeout(toast.t);     // beim Draufzeigen stehen lassen
    t.onmouseleave = () => { if (t.classList.contains("an")) starten(2500); };
  }

  // ---------- Server ----------
  // opt.wartezeit (ms): abbrechen, wenn der Server so lange nicht antwortet (beim Speichern, sonst hängt die Kette)
  async function api(pfad, opt = {}) {
    const ab = opt.wartezeit ? new AbortController() : null, uhr = ab && setTimeout(() => ab.abort(), opt.wartezeit);
    try {
      const r = await fetch(pfad, Object.assign({ headers: { "Content-Type": "application/json" } }, opt, ab ? { signal: ab.signal } : {}));
      standPruefen(r.headers.get("X-Immokalk-Stand"));
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(j.fehler || `Fehler ${r.status}`), { status: r.status, daten: j });
      return j;
    } finally { clearTimeout(uhr); }
  }

  // App-Stand: Der Server nennt in jeder Antwort die Prüfsumme seiner Oberfläche. Die erste gilt für diesen Tab. Weicht eine spätere ab,
  // läuft hier noch die alte Oberfläche: Sie kennt neue Felder nicht und würde sie beim Speichern wegwerfen, darum lehnt der Server
  // ihre PUTs ab (409 veraltet). Ohne offene Änderungen laden wir gleich neu, sonst bietet der Status das Neuladen an
  let appStand = null, appVeraltet = false;
  function standPruefen(st) {
    if (!st) return;
    if (appStand === null) { appStand = st; return; }
    if (st === appStand || appVeraltet) return;
    appVeraltet = true;
    const offen = speicherTimer || [...wartend.values()].some(n => n > 0) || neuVersuche.size || Object.keys(ungesendet()).length;
    if (!offen && document.visibilityState === "visible" && !document.querySelector("dialog[open]")) { location.reload(); return; }
    neueVersionZeigen();
  }
  function neueVersionZeigen() {
    speicherZustand = "fehler";
    statusZeigen("fehler", "Neue Version, bitte neu laden", "neu laden", () => location.reload());
    toast("Immokalk wurde aktualisiert. Bitte neu laden, deine Eingaben liegen im Browser und werden danach nachgereicht.",
      { fehler: true, knopf: "Neu laden", fn: () => location.reload() });
  }
  // je ungesendetem Objekt der App-Stand, mit dem es entstand. Stammt es aus einer älteren Oberfläche, reichen wir es nur mit Rückfrage nach
  const ungesendetAppSchluessel = () => "ungesendetApp:" + (ich ? ich.email : "");

  let vomServer = [];      // Liste, wie der Server sie zuletzt geliefert hat (Inhaltsvergleich beim Nachreichen)
  async function objekteLaden() {
    try { vomServer = await api(mitAnsicht("/api/objekte")); serverDa = true; objekte = mitUngesendeten(vomServer); }
    catch { serverDa = false; vomServer = []; objekte = fremd() ? [] : lokalLesen()[lokalObjekte()] || []; }
  }

  // ---------- Speichern (seit Paket 3 mit Versionsstand) ----------
  // Jeder PUT schickt mit, auf welchem Stand die Änderung beruht (basis = „version“ vom Server beim Öffnen bzw. nach dem letzten
  // Speichern, bei alten Objekten „geaendert“). Hat inzwischen ein anderes Gerät, Claude oder der Admin gespeichert, antwortet der
  // Server mit 409 und wir fragen nach. Gespeichert wird nacheinander (Kette), damit ein langsamer PUT den nächsten nicht überholt.
  // SCHREIBER kennzeichnet diesen Tab: Seinen eigenen letzten Stand darf er ohne Rückfrage überschreiben. Scheitert ein PUT, steht das
  // Objekt im Browser und seine id unter „ungesendet“, alle 15 s gibt es einen neuen Versuch, beim nächsten Start wird nachgereicht.
  const SCHREIBER = neueId();
  let speicherKette = Promise.resolve(), speicherZustand = "ok";
  const neuVersuche = new Map();   // id → {ziel, t}: jedes gescheiterte Objekt wird neu versucht, nicht nur das letzte
  const wartend = new Map();       // id → Speicherungen in der Kette (erst wenn keine mehr wartet, ist die id nicht mehr „ungesendet“)
  const standVon = o => o ? o.version ?? o.geaendert ?? undefined : undefined;
  const ungesendetSchluessel = () => "ungesendet:" + (ich ? ich.email : "");
  const ungesendet = () => lokalLesen()[ungesendetSchluessel()] || {};
  function ungesendetSetzen(id, basis) {
    const u = ungesendet(), app = lokalLesen()[ungesendetAppSchluessel()] || {};
    if (basis === undefined) { delete u[id]; delete app[id]; }
    else if (!(id in u)) { u[id] = basis; app[id] = appStand; }   // die älteste Basis zählt
    lokalSchreiben({ [ungesendetSchluessel()]: u, [ungesendetAppSchluessel()]: app });
  }
  // gleicher Inhalt? (Steuer kommt aus dem Profil, Reihenfolge der Schlüssel egal)
  const stabil = v => Array.isArray(v) ? `[${v.map(stabil).join(",")}]` : v && typeof v === "object"
    ? `{${Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + stabil(v[k])).join(",")}}` : JSON.stringify(v ?? null);
  const ohneSteuer = e => { const x = I.normalisieren(e); I.ereignisseUmziehen(x); for (const f of STEUER_FELDER) delete x[f.k]; return x; };
  const gleicherInhalt = (a, b) => stabil(ohneSteuer(a)) === stabil(ohneSteuer(b));

  // Serverliste plus das, was hier noch nicht angekommen ist: In der eigenen Ansicht gilt für ungesendete ids der Inhalt aus dem
  // Browser, mit der Basis der Änderung als Stand (ist der Server inzwischen weiter, gibt es beim Speichern die Rückfrage)
  function mitUngesendeten(liste) {
    if (fremd()) return liste;
    const warten = ungesendet(), lokal = lokalLesen()[lokalObjekte()] || [];
    const hier = id => { const o = lokal.find(x => x.id === id); return o && Object.assign({}, o, { version: warten[id] ?? undefined, geaendert: undefined }); };
    return liste.map(o => o.id in warten ? hier(o.id) || o : o)
      .concat(Object.keys(warten).filter(id => !liste.some(o => o.id === id)).map(hier).filter(Boolean));
  }

  // eigenes Objekt im Browser-Speicher nachführen. Gehört es zur offenen Liste, die ganze Liste (wie bisher), sonst nur den Eintrag
  function lokalMerken(ziel) {
    if (ziel.ansicht === ansicht) { lokalSchreiben({ [lokalObjekte()]: objekte }); return; }
    const liste = (lokalLesen()[lokalObjekte()] || []).slice(), i = liste.findIndex(o => o.id === ziel.id);
    const e = Object.assign({}, i >= 0 ? liste[i] : {}, { id: ziel.id, name: ziel.name, eingaben: ziel.eingaben });
    if (i >= 0) liste[i] = e; else liste.unshift(e);
    lokalSchreiben({ [lokalObjekte()]: liste });
  }

  function statusZeigen(art, text, knopfText, fn) {
    const s = $("#speicherstatus");
    s.className = "speicherstatus " + art;
    const t = document.createElement("span");
    t.className = "st-text"; t.textContent = text;
    s.replaceChildren(t);
    s.title = text;
    if (knopfText) s.appendChild(knopf(knopfText, "", fn, "klein"));
  }

  function speichernBald() {
    if (TEILEN) { $("#teilenZurueck").hidden = false; return; }     // geteilt: nur hier im Tab, nichts geht zum Server
    if (aktuell) aktuell.frisch = false;      // wer etwas ändert, arbeitet an diesem Objekt (Beispiele füllen es nicht mehr)
    if (speicherZustand === "ok") statusZeigen("", "…");
    clearTimeout(speicherTimer);
    speicherTimer = setTimeout(() => { speicherTimer = null; speichern(); }, 700);
  }

  // Wartenden Timer sofort ausführen (vor dem Wechsel des Objekts, beim Verlassen der Seite, vor dem Chat)
  function jetztSpeichern(opt) {
    if (!speicherTimer) return speicherKette;
    clearTimeout(speicherTimer); speicherTimer = null;
    return speichern(aktuell, opt);
  }

  // ziel = {id, name, eingaben, stand}. Adresse und Ansicht hängen am Objekt (beim ersten Speichern festgehalten): Ein Neuversuch
  // nach einem Wechsel der Admin-Ansicht schreibt so weiter dorthin, wo das Objekt hingehört
  function speichern(ziel = aktuell, opt = {}) {
    if (TEILEN || !ziel || ziel.verworfen) return speicherKette;     // verworfen: im Konfliktdialog ersetzt oder in den Papierkorb gelegt
    if (!ziel.url) Object.assign(ziel, { url: mitAnsicht(`/api/objekte/${ziel.id}`), eigen: !fremd(), ansicht, bei: fremd() ? ich.profil.name || ansicht : "" });
    const hier = () => ziel.ansicht === ansicht;     // gehört das Objekt zur gerade offenen Liste?
    ziel.name = ziel.eingaben.name || "Objekt";
    if (hier()) {
      const i = objekte.findIndex(o => o.id === ziel.id);
      const kopie = Object.assign({}, i >= 0 ? objekte[i] : {}, { id: ziel.id, name: ziel.name, eingaben: ziel.eingaben });
      if (i >= 0) objekte[i] = kopie; else objekte.unshift(kopie);
      listeZeichnen();
    }
    if (ziel.eigen) { lokalMerken(ziel); if (ziel === aktuell) lokalSchreiben({ letztes: ziel.id }); ungesendetSetzen(ziel.id, ziel.stand ?? null); }
    const alt = neuVersuche.get(ziel.id);     // dieses Speichern enthält den neuesten Stand, ein älterer Neuversuch entfällt
    if (alt) { clearTimeout(alt.t); neuVersuche.delete(ziel.id); }
    wartend.set(ziel.id, (wartend.get(ziel.id) || 0) + 1);
    return (speicherKette = speicherKette.then(async () => {
      const erledigt = () => wartend.set(ziel.id, wartend.get(ziel.id) - 1);
      if (ziel.verworfen) { erledigt(); return; }
      const body = JSON.stringify({ name: ziel.name, eingaben: ziel.eingaben, basis: opt.ohneBasis ? undefined : ziel.stand, schreiber: SCHREIBER, app: appStand });
      try {
        const j = await api(ziel.url, { method: "PUT", body, keepalive: !!opt.keepalive && body.length < 60000, wartezeit: 20000 });
        erledigt();
        ziel.stand = standVon(j.objekt);
        const o = hier() && objekte.find(x => x.id === ziel.id);
        if (o) Object.assign(o, { geaendert: j.objekt.geaendert, version: j.objekt.version });
        if (ziel.eigen) { lokalMerken(ziel); if (!wartend.get(ziel.id)) ungesendetSetzen(ziel.id); }
        if (neuVersuche.size) { allesNochmal(); return; }     // die Verbindung ist wieder da: die anderen gleich hinterher
        const warFehler = speicherZustand === "fehler";
        speicherZustand = "ok";
        if (!speicherTimer && hier()) statusZeigen("", ziel.bei ? `gespeichert bei ${ziel.bei}` : "gespeichert");
        if (warFehler) { toast("Wieder verbunden, alles gespeichert."); nachreichenBald(); }
      } catch (err) {
        erledigt();
        if (err.status === 409 && err.daten && err.daten.veraltet) {     // Oberfläche zu alt: liegt im Browser, nach dem Neuladen nachgereicht
          if (ziel.eigen) ungesendetSetzen(ziel.id, ziel.stand ?? null);
          appVeraltet = true; neueVersionZeigen(); return;
        }
        if (err.status === 409 && err.daten && err.daten.objekt) return konflikt(ziel, err.daten.objekt);
        if (ziel.eigen) ungesendetSetzen(ziel.id, ziel.stand ?? null);     // ein früherer Erfolg hat die Markierung evtl. schon gelöscht
        speicherFehler(err, ziel);
      }
    }));
  }

  function allesNochmal() {
    for (const [id, v] of [...neuVersuche]) { clearTimeout(v.t); neuVersuche.delete(id); speichern(v.ziel); }
  }

  function speicherFehler(err, ziel) {
    const erstes = speicherZustand !== "fehler";
    speicherZustand = "fehler";
    if (err.status === 401 || err.status === 403) {
      statusZeigen("fehler", "Nicht gespeichert: Anmeldung abgelaufen?", "Seite neu laden", () => location.reload());
      if (erstes) toast("Nicht gespeichert: Die Anmeldung ist wohl abgelaufen. Deine Eingaben liegen im Browser, nach dem Neuladen schicke ich sie nach.", { fehler: true, knopf: "Neu laden", fn: () => location.reload() });
      return;
    }
    neuVersuche.set(ziel.id, { ziel, t: setTimeout(() => { neuVersuche.delete(ziel.id); speichern(ziel); }, 15000) });
    statusZeigen("fehler", "Nur auf diesem Gerät", "erneut versuchen", allesNochmal);
    if (erstes) toast("Nicht gespeichert, nur auf diesem Gerät. Ich versuche es alle 15 Sekunden wieder.", { fehler: true, knopf: "Jetzt versuchen", fn: allesNochmal });
  }

  // Konflikt: Der Server hat einen neueren Stand von jemand anderem. Gleicher Inhalt → einfach übernehmen, sonst fragen
  function konflikt(ziel, server) {
    const hier = ziel.ansicht === ansicht;
    const fertig = () => { if (ziel.eigen && !wartend.get(ziel.id)) ungesendetSetzen(ziel.id); speicherZustand = neuVersuche.size ? "fehler" : "ok"; if (!neuVersuche.size) statusZeigen("", ""); };
    const inListe = obj => { const i = objekte.findIndex(o => o.id === obj.id); if (i >= 0) objekte[i] = obj; else objekte.unshift(obj); };
    const zeigen = obj => {     // anderen Stand übernehmen, und wenn das Objekt offen ist, neu öffnen
      ziel.verworfen = true;
      if (!hier) return;
      inListe(obj);
      if (aktuell && aktuell.id === obj.id) { clearTimeout(speicherTimer); speicherTimer = null; oeffnen(obj); }
      else listeZeichnen();
    };
    if (gleicherInhalt(ziel.eingaben, server.eingaben)) {
      ziel.stand = standVon(server); fertig();
      if (hier) statusZeigen("", "gespeichert");
      return;
    }
    const dlg = $("#konfliktDialog");
    const wer = server.von === "claude" ? "Claude" : /^admin:/.test(server.von || "") ? "der Admin-Zugang" : "ein anderes Gerät oder ein anderer Tab";
    const d = new Date((server.geaendert || 0) * 1000), heute = d.toDateString() === new Date().toDateString();
    const wann = `${heute ? "" : `am ${d.toLocaleDateString("de-DE", { day: "numeric", month: "numeric" })} `}um ${d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}`;
    $("#konfliktText").textContent = ziel.stand === "alte-oberflaeche"
      ? `Deine letzte Änderung an „${server.name}“ stammt aus einer älteren Version von Immokalk und kam nicht mehr an. Auf dem Server liegt der Stand, gespeichert ${wann}.`
      : `„${server.name}“ hat ${wer} ${wann} gespeichert, nachdem du hier angefangen hast.`;
    $("#konfliktWahl").textContent = "Neu laden: den anderen Stand nehmen, deine letzte Änderung hier fällt weg. Meine Version: überschreibt den anderen Stand. Beide behalten: deine Version kommt als Kopie daneben.";
    statusZeigen("fehler", "Nicht gespeichert: anderer Stand", "klären", () => speichern(ziel));
    return new Promise(fertigDialog => {
      dlg.querySelectorAll("button[data-w]").forEach(b => { b.onclick = () => { dlg.close(b.dataset.w); }; });
      dlg.oncancel = ev => ev.preventDefault();       // Esc: lieber bewusst wählen
      // Ohne Wahl zu (zweimal Esc, Zurück-Geste): nichts geschieht, der Status bietet „klären“ an. Die Kette läuft in jedem Fall weiter
      dlg.onclose = () => {
        const w = dlg.returnValue;
        dlg.returnValue = "";
        try {
          if (w === "laden") { zeigen(server); fertig(); toast("Der andere Stand ist geladen."); }
          else if (w === "meins") {
            // der andere Stand wird zur Basis: dann laufen auch schon wartende Speicherungen durch, ohne zweite Rückfrage
            ziel.stand = standVon(server);
            fertig();
            toast("Deine Version wird gespeichert, der andere Stand ist überschrieben.");
            if (hier && aktuell && aktuell.id === ziel.id && aktuell !== ziel) { aktuell.verworfen = true; aktuell = ziel; formularBauen(); rechnenUndZeigen(); }
            speichern(ziel);
          } else if (w === "kopie") {
            const kopie = { id: neueId(), name: eindeutigerName(`${ziel.name} (dieses Gerät)`), eingaben: Object.assign({}, ziel.eingaben) };
            kopie.eingaben.name = kopie.name;
            delete kopie.eingaben.beispiel;
            if (!hier) Object.assign(kopie, { url: ziel.url.replace(ziel.id, kopie.id), eigen: ziel.eigen, ansicht: ziel.ansicht, bei: ziel.bei });
            zeigen(server); fertig();
            if (hier) objekte.unshift(kopie);
            speichern(kopie);
            listeZeichnen();
            toast(`Der andere Stand ist geladen, deine Version heißt „${kopie.name}“.`, hier ? { knopf: "Öffnen", fn: () => oeffnen(kopie) } : {});
          }
        } finally { fertigDialog(); }
      };
      if (!dlg.open) dlg.showModal();
    });
  }

  // Beim Zurückkommen (Tab wieder sichtbar): hat jemand anderes das offene Objekt geändert, neu laden
  async function abgleichen() {
    if (TEILEN) return;
    if (!aktuell || speicherTimer || $("#konfliktDialog").open || aktuell.stand == null) return;
    let liste;
    try { liste = await api(mitAnsicht("/api/objekte")); } catch { return; }
    if (!aktuell || speicherTimer || $("#konfliktDialog").open) return;
    serverDa = true; vomServer = liste;
    const offen = liste.find(o => o.id === aktuell.id), meins = objekte.find(o => o.id === aktuell.id);
    // Serverliste übernehmen, ohne zu verlieren, was hier noch nicht angekommen ist (und ohne das offene Objekt)
    objekte = mitUngesendeten(liste);
    if (meins && !objekte.some(o => o.id === aktuell.id)) objekte.unshift(meins);
    const ausstehend = neuVersuche.has(aktuell.id) || (!fremd() && aktuell.id in ungesendet());
    if (offen && standVon(offen) !== aktuell.stand) {
      if (ausstehend) speichern();      // eigene ungesendete Änderungen: Rückfrage statt still verwerfen
      else { oeffnen(offen); toast("Auf einem anderen Gerät geändert, neu geladen."); }
    } else listeZeichnen();
    if (neuVersuche.size) allesNochmal();
  }

  // Was nicht beim Server ankam, nachreichen (mit der damaligen Basis, also mit Rückfrage bei Konflikt). Beim Start vor dem Öffnen,
  // später nach einem Fehler, sobald wieder etwas durchgeht. Was gerade offen ist oder noch wartet, regelt sein eigenes Speichern
  let nachreichenLaeuft = false;
  async function nachreichen(liste = vomServer) {
    if (fremd() || !serverDa || nachreichenLaeuft) return;
    nachreichenLaeuft = true;
    try {
      const lokal = lokalLesen()[lokalObjekte()] || [], app = lokalLesen()[ungesendetAppSchluessel()] || {};
      for (const [id, basis] of Object.entries(ungesendet())) {
        if (wartend.get(id) || neuVersuche.has(id) || (aktuell && aktuell.id === id)) continue;
        const mein = lokal.find(o => o.id === id), server = liste.find(o => o.id === id);
        if (!mein || (server && gleicherInhalt(server.eingaben, mein.eingaben))) { ungesendetSetzen(id); continue; }
        const alteApp = server && app[id] !== appStand;     // auch Einträge von vor der Versionsprüfung (ohne Stand)
        await speichern({ id, name: mein.name, eingaben: I.normalisieren(mein.eingaben), stand: alteApp ? "alte-oberflaeche" : basis ?? undefined });
      }
    } finally { nachreichenLaeuft = false; }
  }
  async function nachreichenBald() {
    if (TEILEN || fremd() || !Object.keys(ungesendet()).length) return;
    try { await nachreichen(await api("/api/objekte")); } catch { /* beim nächsten Start */ }
  }

  // ohneId: das eigene Objekt nicht mitzählen (ein frisches Objekt, das gerade befüllt wird)
  const eindeutigerName = (name, ohneId) => {
    const namen = new Set(objekte.filter(o => o.id !== ohneId).map(o => o.name));
    if (!namen.has(name)) return name;
    let n = 2;
    while (namen.has(`${name} ${n}`)) n++;
    return `${name} ${n}`;
  };

  // Auswahl im Kopf: „Name · Ort · 245 T€“, damit man gleichnamige Objekte auseinanderhält
  function objektText(o) {
    const e = o.eingaben || {}, kp = +e.kaufpreis || 0, ort = String(e.ort || "").trim();
    const preis = kp >= 1e6 ? `${(kp / 1e6).toLocaleString("de-DE", { maximumFractionDigits: 2 })} Mio €` : kp > 0 ? `${Math.round(kp / 1000).toLocaleString("de-DE")} T€` : "";
    return [o.name, ort && !o.name.includes(ort) ? ort : "", preis].filter(Boolean).join(" · ");
  }

  function listeZeichnen() {
    const s = $("#objektliste");
    s.innerHTML = objekte.map(o => `<option value="${o.id}">${esc(objektText(o))}</option>`).join("");
    if (aktuell) s.value = aktuell.id;
  }

  function oeffnen(obj) {
    jetztSpeichern();      // laufende Eingabe des bisherigen Objekts erst sichern
    // ein frisches, nie gespeichertes Objekt verschwindet, sobald man ein anderes öffnet
    if (aktuell && aktuell.frisch && aktuell.id !== obj.id) objekte = objekte.filter(o => o.id !== aktuell.id);
    aktuell = { id: obj.id, name: obj.name, eingaben: I.normalisieren(obj.eingaben), stand: standVon(obj) };
    I.ereignisseUmziehen(aktuell.eingaben);     // alte Szenario-Schritte → Ereignisliste (gespeichert mit der nächsten Änderung)
    if (!fremd() && !TEILEN) lokalSchreiben({ letztes: obj.id });
    formularBauen();
    listeZeichnen();
    rechnenUndZeigen();
  }

  // opt.frisch: leeres Startobjekt, wird erst gespeichert, wenn man etwas einträgt oder ein Beispiel bzw. „Von Hand“ wählt
  function neuesObjekt(eingaben, opt = {}) {
    const name = eindeutigerName(eingaben.name || "Neues Objekt");
    const obj = { id: neueId(), name, eingaben: I.normalisieren(Object.assign({}, eingaben, profilSteuer(), { name })) };
    objekte.unshift(obj);
    oeffnen(obj);
    if (opt.frisch) aktuell.frisch = true;
    else speichern();
  }

  // Leeres Objekt: Beispielwerte, die gelb markiert sind (gelb = noch durch eigene Zahlen ersetzen oder mit ✓ bestätigen).
  // Zins und Tilgung bewusst nicht, das ist der vorsichtige Standard 4,5 / 1,5. Frisch = noch nicht gespeichert, „Von Hand“
  // und die Beispiele im Assistenten befüllen es, statt ein zweites anzulegen
  const BEISPIEL_PRUEFEN = ["ort", "bundesland", "wohnflaeche", "baujahr", "kaufpreis", "kaltmiete", "hausgeldUml", "hausgeldNichtUml", "eigenkapital"];
  const leererStand = name => Object.assign({}, I.STANDARD, { name, quelle: "hand", pruefen: BEISPIEL_PRUEFEN.slice() });
  const leeresObjekt = name => neuesObjekt(leererStand(name), { frisch: true });
  const ohneBeispiel = e => { delete e.beispiel; return e; };

  // Frisches Objekt befüllen oder ein neues anlegen
  function befuellenOderNeu(eingaben) {
    if (!aktuell || !aktuell.frisch) return neuesObjekt(eingaben);
    const name = eindeutigerName(eingaben.name || aktuell.name, aktuell.id);
    aktuell.eingaben = I.normalisieren(Object.assign({}, eingaben, profilSteuer(), { name }));
    aktuell.frisch = false;
    kurz.basisObjekt = null;      // Kurzleiste: das Befüllen ist keine Änderung, das Δ beginnt hier neu
    formularBauen();
    rechnenUndZeigen();
    speichern();
  }

  // Beispiele nicht vervielfachen: Gibt es schon eins (eingaben.beispiel, bei alten Objekten der unveränderte Name), öffnet der Knopf es
  const beispielVon = art => { const v = art === "mfh" ? I.BEISPIEL_MFH : I.BEISPIEL;
    return objekte.find(o => o.eingaben && (o.eingaben.beispiel === art || (!o.eingaben.beispiel && o.name === v.name))); };
  function beispielOeffnen(art) {
    const da = beispielVon(art);
    if (da) { if (!aktuell || aktuell.id !== da.id) oeffnen(da); toast("Das Beispiel gab es schon, hier ist es."); return; }
    befuellenOderNeu(Object.assign({}, art === "mfh" ? I.BEISPIEL_MFH : I.BEISPIEL, { beispiel: art }));
  }

  // ---------- Formular ----------
  // "3,7" und "3.7" -> 3.7, leer -> null. Unsinn -> undefined (seit Paket 3 streng, vorher wurde aus „245k“ still 245 und aus
  // „2O25“ 2): Buchstaben, zwei Kommas, zwei Punkte. Tausenderpunkte nur bei Beträgen und Flächen (u enthält € oder m²):
  // „245.000“ und „1.234,5“, ein Punkt mit 1–2 Ziffern ist dort ein Dezimalpunkt, mit 4+ ein verrutschter Tausenderpunkt
  // („245.0005“). Bei Prozent, Jahren und Faktoren ist der Punkt immer das Komma („3.125 %“ = 3,125, nicht 3125)
  function zahlLesen(roh, u) {
    let s = String(roh ?? "").trim().replace(/\s|€|%/g, "");
    if (s === "") return null;
    const betrag = /€|m²/.test(u || "");
    if (!(betrag ? /^[+-]?(([1-9]\d{0,2}(\.\d{3})+|\d+)(,\d*)?|\d+\.\d{0,2}|[.,]\d+)$/ : /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/).test(s)) return undefined;
    if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
    else if (betrag && /^[+-]?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
    const v = parseFloat(s);
    return isFinite(v) ? v : undefined;
  }
  // Was beim Tippen schon sicher falsch ist (Buchstaben, zwei Kommas, Vorzeichen mittendrin), meldet das Feld sofort, den Rest
  // erst beim Verlassen. Sonst blinkt „1.234.5“ auf dem Weg zu „1.234.567“ rot
  const sicherFalsch = roh => /[^\d.,+\-\s€%]/.test(roh) || (roh.match(/,/g) || []).length > 1 || /.[+-]/.test(roh.trim());
  const alsText = v =>v == null ? "" : typeof v === "number" ? String(v).replace(".", ",") : String(v);
  // Zahl fürs Feld: Beträge und Flächen ab 1.000 mit Tausenderpunkt („245.000“), sonst mit Komma. Nur beim Aufbau und beim
  // Verlassen setzen, nie beim Tippen (sonst springt der Cursor)
  const feldText = (v, u) => v == null || v === "" ? "" : typeof v !== "number" ? String(v)
    : /€|m²/.test(u || "") && Math.abs(v) >= 1000 ? v.toLocaleString("de-DE", { maximumFractionDigits: 2 }) : alsText(v);
  const mitEinheit = (v, u) => `${feldText(v, u) || "–"}${u ? " " + u : ""}`;
  const falschText = (u, v) => `Bitte eine Zahl, z. B. ${/€/.test(u || "") ? "245.000" : /%/.test(u || "") ? "3,5" : /m²/.test(u || "") ? "65" : "20"}` +
    (v != null ? ` · gerechnet wird mit ${mitEinheit(v, u)}` : "");
  // Leer heißt nicht still etwas anderes (Entscheidung des Betreibers 18.10.2026): Felder mit Standard 0 werden 0, Automatik-Felder
  // (Standard null) automatisch, alle anderen rechnen mit dem Wert von vorher weiter und zeigen „fehlt“ (undefined)
  const leerWert = k => I.STANDARD[k] === 0 ? 0 : I.STANDARD[k] === null ? null : undefined;
  const alsMonat = s => s && /^\d{4}-\d{2}$/.test(s) ? `${s.slice(5)}/${s.slice(0, 4)}` : "";
  const qm = (miete, fl) => fl > 0 ? (miete / fl).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €/m²" : "–";

  function formularBauen() {
    const box = $("#eingaben");
    const offen = new Set([...box.querySelectorAll("details[open]")].map(d => d.dataset.titel));
    const gesehen = new Set((box.dataset.gesehen || "").split("|").filter(Boolean));
    // Am Handy (unter 980 px) steht das Formular vor dem Ergebnis: nur Schritt 1 offen, „Mehr Felder“ zu, die Kurzzeilen
    // der übrigen Schritte reichen. Gemerkte „Mehr Felder“ gelten nur am PC, am Handy bleibt der Stand der Seite
    const handy = matchMedia("(max-width: 980px)").matches;
    const mehrOffen = handy ? new Set([...box.querySelectorAll(".abschnitt")].filter(d => d.querySelector(":scope > .felder > .mehr-felder:not([hidden])")).map(d => d.dataset.titel))
      : new Set(lokalLesen().mehrOffen || []);
    const scroll = box.scrollTop;
    box.innerHTML = "";
    const e = aktuell.eingaben, pruefen = e.pruefen || [];
    let gruppe = null;
    const schlicht = einfach();
    for (const a of ABSCHNITTE) {
      if (a.nur && !a.nur(e)) continue;
      if (a.profi && schlicht) continue;
      const d = el("details", { className: "abschnitt" + (a.unter ? " unter" : "") });
      d.dataset.titel = a.titel;
      if (!gesehen.has(a.titel) ? a.offen && (!handy || a.schritt === 1) : offen.has(a.titel)) d.open = true;   // neu auftauchende Abschnitte wie beim ersten Mal
      gesehen.add(a.titel);
      d.appendChild(el("summary", {}, `${a.schritt && !a.unter ? `<span class="nr">${a.schritt}</span>` : ""}<span class="titel">${a.titel}</span><span class="marke-pruefen" hidden><span class="anzahl"></span><button type="button" class="alle-ok" title="Alle gelben Werte in diesem Abschnitt stimmen">✓ alle</button></span><span class="kurz"></span>`));
      // „✓ alle“ bestätigt die gelben Werte des Abschnitts (ohne dass der Abschnitt auf- oder zuklappt)
      d.querySelector(".alle-ok").addEventListener("click", ev => {
        ev.preventDefault(); ev.stopPropagation();
        const keys = (a.felder || []).map(fd => fd.k).concat(a.titel === "Mieterliste" ? ["einheiten"] : []);
        aktuell.eingaben.pruefen = (aktuell.eingaben.pruefen || []).filter(k => !keys.includes(k));
        formularBauen(); rechnenUndZeigen(); speichernBald();
      });
      const f = el("div", { className: "felder" });
      if (a.eigen) a.eigen(f, e);
      else {
        const mehr = [];
        // Untergruppen (gruppen: [[Name, [Felder]]]): eigene zugeklappte details mit Zähler, offen bleibt, was offen war
        const gruppen = new Map((a.gruppen || []).map(([name]) => {
          const g = el("details", { className: "untergruppe" });
          g.dataset.titel = `${a.titel} · ${name}`;
          if (offen.has(g.dataset.titel)) g.open = true;
          g.appendChild(el("summary", {}, `<span>${esc(name)}</span><span class="kurz"></span>`));
          const innen = el("div", { className: "felder" });
          g.appendChild(innen);
          f.appendChild(g);
          return [name, innen];
        }));
        for (const fd of a.felder) {
          if (fd.profi && schlicht) continue;
          const g = (a.gruppen || []).find(([, ks]) => ks.includes(fd.k));
          if (g) gruppen.get(g[0]).appendChild(feldBauen(fd, e));
          else if (wert(fd.mehr, e)) mehr.push(fd);
          else f.appendChild(feldBauen(fd, e));
        }
        if (mehr.length) {
          const zu = el("div", { className: "mehr-felder" });
          zu.hidden = !(mehrOffen.has(a.titel) || mehr.some(fd => pruefen.includes(fd.k)));
          for (const fd of mehr) zu.appendChild(feldBauen(fd, e));
          const b = el("button", { type: "button", className: "mehr-knopf" });
          b.addEventListener("click", () => {
            zu.hidden = !zu.hidden;
            const m = new Set(lokalLesen().mehrOffen || []);
            if (zu.hidden) m.delete(a.titel); else m.add(a.titel);
            lokalSchreiben({ mehrOffen: [...m] });
            if (ergebnis) formularAktualisieren(ergebnis);
          });
          f.appendChild(b);
          f.appendChild(el("div", { className: "mehr-annahmen" }));
          f.appendChild(zu);
        }
      }
      d.appendChild(f);
      if (a.erweitert) {
        if (!gruppe) {
          gruppe = el("details", { className: "erweitert" });
          gruppe.dataset.titel = "Erweitert";
          if (offen.has("Erweitert")) gruppe.open = true;
          gruppe.appendChild(el("summary", {}, '<span class="titel">Erweitert</span><span class="kurz"></span>'));
          box.appendChild(gruppe);
        }
        gruppe.appendChild(d);
      } else box.appendChild(d);
    }
    box.dataset.gesehen = [...gesehen].join("|");
    // Fachwörter erklären: je Abschnitt jeder Begriff einmal
    box.querySelectorAll("details.abschnitt").forEach(d => begriffeIn(d.querySelectorAll(":scope > .felder .feld > label, :scope > .felder .hilfe, :scope > .felder .mini > span, :scope > .felder .hilfe-text"), true));
    box.scrollTop = scroll;
  }

  const wert = (x, e) => typeof x === "function" ? x(e) : x;
  const annahmeText = (fd, e) => {
    const v = e[fd.k];
    if (fd.typ === "select") { const o = wert(fd.opt, e).find(([x]) => String(x) === String(v)); return o ? o[1] : String(v ?? ""); }
    if (fd.typ === "check") return v ? "an" : "aus";
    return v == null || v === "" ? "leer" : `${alsText(v)}${fd.u ? " " + fd.u : ""}`;
  };
  const hatListe = e => !!(e.einheiten && e.einheiten.length);

  // Prüfmarke entfernen (Wert geändert oder mit ✓ bestätigt). w = Feld im Formular, falls es gerade zu sehen ist
  function pruefenWeg(k, w) {
    const e = aktuell.eingaben;
    if (w) { w.classList.remove("pruefen"); w.querySelector(".ok-knopf")?.remove(); }
    if (!(e.pruefen || []).includes(k)) return false;
    e.pruefen = e.pruefen.filter(x => x !== k);
    return true;
  }

  function feldBauen(fd, e) {
    const zahl = !fd.typ, pruefen = (e.pruefen || []).includes(fd.k);
    const w = el("div", { className: "feld" + (fd.breit ? " breit" : "") + (fd.typ === "check" ? " check" : "") + (pruefen ? " pruefen" : "") });
    w.dataset.k = fd.k;
    const id = "f_" + fd.k;
    if (fd.l) { const lb = el("label", { htmlFor: id }); lb.textContent = wert(fd.l, e); w.appendChild(lb); }
    let input;
    if (fd.typ === "textarea") {
      input = el("textarea", { id, rows: 2, value: e[fd.k] || "" });
      w.appendChild(input);
    } else if (fd.typ === "check") {
      input = el("input", { id, type: "checkbox", checked: !!e[fd.k] });
      w.appendChild(input);
    } else {
      const box = el("div", { className: "eingabe" });
      if (fd.typ === "select") {
        input = el("select", { id }, wert(fd.opt, e).map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join(""));
        input.value = String(e[fd.k] ?? "");
      } else {
        input = el("input", { id, type: "text", value: zahl ? feldText(e[fd.k], fd.u) : alsText(e[fd.k]), autocomplete: "off" });
        if (zahl) input.inputMode = "decimal";
        if (fd.auto) input.placeholder = "auto";
      }
      box.appendChild(input);
      // ✓ bestätigt einen gelben Wert, ohne ihn zu ändern (steht in der Eingabe, nicht im Label: das wird teils neu geschrieben)
      if (pruefen) box.appendChild(knopf("✓", "Wert stimmt", () => {
        if (pruefenWeg(fd.k, w)) { rechnenUndZeigen(); speichernBald(); }
        if (matchMedia("(pointer: fine)").matches) input.focus();     // am Handy keine Tastatur aufklappen
      }, "ok-knopf"));
      // Automatik-Feld mit eigenem Wert: ein Klick zurück auf automatisch
      if (fd.auto) {
        const b = knopf("↺ auto", "Zurück auf den automatischen Wert", () => {
          aktuell.eingaben[fd.k] = null; input.value = ""; rechnenUndZeigen(); speichernBald();
        }, "auto-knopf");
        b.hidden = e[fd.k] == null;
        box.appendChild(b);
      }
      if (fd.u) box.appendChild(el("span", { className: "einheit" }, fd.u));
      w.appendChild(box);
    }
    if (fd.ausListe && hatListe(e)) { input.disabled = true; input.title = "Summe aus der Mieterliste"; }
    const meldung = el("div", { className: "meldung" });
    if (zahl) w.appendChild(meldung);
    if (fd.abgeleitet || fd.auto) w.appendChild(el("div", { className: "abgeleitet" }));
    if (fd.hilfe) { const h = el("div", { className: "hilfe" }); hilfeSetzen(h, wert(fd.hilfe, e), false); w.appendChild(h); }
    // Zustand am Feld: falsch (keine Zahl), fehlt (leer, rechnet mit dem Wert von vorher), sonst zeigt formularAktualisieren die
    // weichen Grenzen (fd.warn) als Hinweis
    const zeigen = (art, text) => {
      w.dataset.zustand = art;
      w.classList.toggle("falsch", art === "falsch");
      w.classList.toggle("fehlt", art === "fehlt");
      meldung.className = "meldung" + (art ? " " + art : "");
      meldung.textContent = text || "";
    };
    let vorher = e[fd.k];      // Wert beim Betreten des Felds: darauf fällt ein geleertes Feld zurück
    const lesen = () => {
      let v;
      if (fd.typ === "check") v = input.checked;
      else if (fd.typ === "text" || fd.typ === "textarea") v = input.value;
      else if (fd.typ === "select") v = fd.k === "kirche" ? +input.value : input.value;
      else {
        v = zahlLesen(input.value, fd.u);
        if (v === undefined) { zeigen(...(sicherFalsch(input.value) ? ["falsch", falschText(fd.u, aktuell.eingaben[fd.k])] : [""])); return; }
        if (v === null && leerWert(fd.k) === undefined) {
          zeigen("fehlt", `fehlt, gerechnet wird mit ${mitEinheit(vorher, fd.u)}`);
          if (aktuell.eingaben[fd.k] === vorher) return;
          v = vorher;      // Zwischenstände beim Löschen zurücknehmen
        } else {
          zeigen("", "");
          if (v === null) v = leerWert(fd.k);
        }
      }
      aktuell.eingaben[fd.k] = v;
      if (!(zahl && input.value.trim() === "")) pruefenWeg(fd.k, w);
      if (fd.nachher) fd.nachher(aktuell.eingaben);
      if (fd.neu) formularBauen();
      rechnenUndZeigen(tippen);
      speichernBald();
    };
    const tippen = !(fd.typ === "check" || fd.typ === "select");
    input.addEventListener(tippen ? "input" : "change", lesen);
    if (tippen) input.addEventListener("change", schnellNachziehen);    // Feld verlassen: Urteil und Leiste sofort fertig
    if (zahl) {
      input.addEventListener("focus", () => { vorher = aktuell.eingaben[fd.k]; });
      // Beim Verlassen: Unsinn bleibt stehen und wird gemeldet, leer bekommt den Wert von vorher zurück, sonst schön formatieren
      input.addEventListener("blur", () => {
        const v = zahlLesen(input.value, fd.u);
        if (v === undefined) { zeigen("falsch", falschText(fd.u, aktuell.eingaben[fd.k])); return; }
        zeigen("", "");
        input.value = feldText(aktuell.eingaben[fd.k], fd.u);
        vorher = aktuell.eingaben[fd.k];
        if (ergebnis) formularAktualisieren(ergebnis);
      });
    }
    return w;
  }

  // ---------- Listen: Szenarien, Ereignisse und Investitionen ----------
  function geaendert(neuBauen, bald) {
    if (neuBauen) formularBauen();
    rechnenUndZeigen(bald && !neuBauen);
    speichernBald();
  }

  // kleines Eingabefeld, das direkt in obj[k] schreibt
  function mini(obj, k, l, u, opt = {}) {
    const w = el("label", { className: "mini" + (opt.breit ? " breit" : "") + (opt.zwei ? " zwei-sp" : "") });
    w.dataset.k = k;
    if (l) w.appendChild(el("span", {}, l));
    // Erklärung zum Feld: i-Knopf mit Popover statt nur title (am Handy gibt es kein Hovern), sichtbare Zeilen sprengten das Raster
    if (opt.titel) {
      const i = el("button", { type: "button", className: "info", title: opt.titel, ariaLabel: "Erklärung" }, "i");
      i.dataset.info = opt.titel;
      (w.querySelector(":scope > span") || w).appendChild(i);
    }
    const box = el("div", { className: "eingabe" });
    let input;
    if (opt.wahl) {
      input = el("select", {}, opt.wahl.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join(""));
      input.value = opt.wert ? opt.wert(obj) : String(obj[k]);
      input.addEventListener("change", () => { (opt.setzen || (v => { obj[k] = v; }))(input.value); geaendert(opt.neu); });
    } else if (opt.monat) {        // Monat als MM/JJJJ, gespeichert als JJJJ-MM
      input = el("input", { type: "text", value: alsMonat(obj[k]), autocomplete: "off", placeholder: opt.platzhalter || "MM/JJJJ" });
      input.inputMode = "decimal";      // Ziffern mit Komma/Punkt: "08,2026" oder "082026" geht auch ohne Schrägstrich
      input.addEventListener("input", () => {
        const s = input.value.trim().replace(/,/g, ".").replace(/^(\d{1,2})(\d{4})$/, "$1.$2"), v = I.monatNorm(s);
        if (s && !v) { input.classList.add("falsch"); return; }
        input.classList.remove("falsch");
        obj[k] = v; geaendert(!!opt.neu, true);
      });
      input.addEventListener("change", schnellNachziehen);
    } else {
      const anzeigen = () => opt.leerNull && !obj[k] ? "" : feldText(obj[k], u);
      input = el("input", { type: "text", value: opt.text ? obj[k] || "" : anzeigen(), autocomplete: "off", placeholder: opt.platzhalter || "" });
      if (!opt.text) input.inputMode = "decimal"; else input.style.textAlign = "left";
      // Unsinn rot umranden (Text im title), Jahr-Felder leer = „fehlt“ statt Jahr 0: Platzhalter zeigt, womit gerechnet wird
      const pflicht = !opt.text && (opt.pflicht || k === "jahr");
      let vorher = obj[k];
      const markieren = (art, titel) => {
        box.classList.toggle("falsch", art === "falsch"); box.classList.toggle("fehlt", art === "fehlt");
        input.title = titel || ""; input.placeholder = art === "fehlt" ? feldText(vorher, u) : opt.platzhalter || "";
      };
      input.addEventListener("input", () => {
        if (opt.text) obj[k] = input.value;
        else {
          const v = zahlLesen(input.value, u);
          if (v === undefined) { markieren(sicherFalsch(input.value) ? "falsch" : "", falschText(u, obj[k])); return; }
          if (v === null && pflicht) {
            markieren("fehlt", `fehlt, gerechnet wird mit ${mitEinheit(vorher, u)}`);
            if (obj[k] === vorher) return;
            obj[k] = vorher;
          } else { markieren(""); obj[k] = v ?? 0; }
        }
        geaendert(false, true);
      });
      input.addEventListener("change", schnellNachziehen);
      if (!opt.text) {
        input.addEventListener("focus", () => { vorher = obj[k]; });
        input.addEventListener("blur", () => {
          if (zahlLesen(input.value, u) === undefined) { markieren("falsch", falschText(u, obj[k])); return; }
          markieren("");
          input.value = anzeigen();
        });
      }
    }
    input.id = "m" + (++miniNr);
    w.htmlFor = input.id;
    box.appendChild(input);
    if (u) box.appendChild(el("span", { className: "einheit" }, u));
    w.appendChild(box);
    return w;
  }
  let miniNr = 0;
  const hilfeBlock = text => { const d = el("div", { className: "hilfe-text" }); hilfeSetzen(d, text, false); return d; };
  const knopf = (text, titel, fn, klasse) => { const b = el("button", { type: "button", className: klasse || "klein", title: titel || "" }, text); b.addEventListener("click", fn); return b; };

  // Entfernen mit Rückgängig (seit Paket 3 statt Sofort-Löschen bzw. confirm): Der Eintrag ist sofort weg, 8 s lang legt ein
  // Knopf im Toast ihn an dieselbe Stelle zurück. Nur solange dasselbe Objekt offen ist
  function rueckgaengig(text, zurueck, neuBauen = true) {
    const ziel = aktuell;
    toast(text, { knopf: "Rückgängig", fn: () => {
      if (aktuell !== ziel) { toast("Rückgängig geht nur, solange das Objekt offen ist."); return; }
      zurueck();
      geaendert(neuBauen);
    } });
  }

  // Szenario aus einer Vorlage (alte Form mit schritte) anlegen: Schritte landen in der Ereignisliste
  function szenarioAnlegen(e, v) {
    const n = I.normalisieren(Object.assign({}, e, { szenarien: [v], szenario: -1 })).szenarien[0];
    e.szenarien.push(n);
    I.ereignisseUmziehen(e);
    return e.szenarien.length - 1;
  }
  const neueEvId = e => { let n = (e.ereignisse || []).length, id; do id = "ev" + (++n); while (e.ereignisse.some(x => x.id === id)); return id; };
  function ereignisText(ev, e) {
    const u = (e.einheiten || []).find(x => x.id === ev.einheit);
    const was = ev.name || (ev.art === "erhoehung" ? `Mieterhöhung +${alsText(ev.prozent)} %` : `${ev.leerMonate > 0 ? "Auszug, " : ""}Neuvermietung${ev.renovierung > 0 ? `, Reno ${eur(ev.renovierung)}` : ""}`);
    return `${was}${u && !ev.name ? ` (${u.name})` : ""} · ${ev.abMonat > 1 ? ev.abMonat + "/" : ""}${ev.jahr}`;
  }
  // Felder, die ein Szenario abweichend setzen kann, nach Abschnitt (Beschriftung und Einheit aus dem Formular)
  function abweichFelder(e) {
    return ABSCHNITTE.filter(a => a.felder).map(a => [a.titel, a.felder.filter(f => I.abweichbar(f.k) && f.typ !== "textarea" && f.typ !== "text")
      .map(f => ({ k: f.k, l: typeof f.l === "function" ? f.l(e) : f.l, u: f.u || "", typ: f.typ, opt: f.opt }))]).filter(([, l]) => l.length);
  }

  function szenarienBauen(box, e) {
    e.szenarien = e.szenarien || []; e.ereignisse = e.ereignisse || [];
    box.appendChild(hilfeBlock("Ein Szenario ist eine Variante der Rechnung: Es wählt Ereignisse aus (Auszug, Neuvermietung, Mieterhöhung, unten unter „Ereignisse“), kann einen verhandelten Kaufpreis haben und einzelne Eingaben abweichend setzen, z. B. ohne Eigenkapital mit Verkäuferdarlehen. „Wie gehabt“ ist die Grundrechnung ohne Ereignisse. Das aktive Szenario (auch oben neben dem Objekt umschaltbar) bestimmt Urteil, Kacheln und Stresstest, den Vergleich zeigt der Tab „Szenarien“. Der Marktwert bleibt immer beim Kaufpreis oben."));
    const aktiv = { szenario: String(e.szenario ?? -1) };
    box.appendChild(mini(aktiv, "szenario", "Hauptrechnung mit", "", { breit: true,
      wahl: [["-1", "Wie gehabt"]].concat(e.szenarien.map((s, i) => [String(i), s.name])),
      setzen: v => { e.szenario = +v; }, neu: true }));
    const gruppen = abweichFelder(e), feldVon = k => gruppen.flatMap(([, l]) => l).find(f => f.k === k) || { k, l: k, u: "" };
    e.szenarien.forEach((sz, i) => {
      sz.ereignisse = sz.ereignisse || []; sz.abweichungen = sz.abweichungen || {};
      const k = el("div", { className: "liste-karte" + (e.szenario === i ? " aktiv" : "") });
      const kopf = el("div", { className: "liste-kopf" });
      kopf.appendChild(mini(sz, "name", "", "", { text: true, breit: true }));
      const knoepfe = el("span", { className: "kopf-knoepfe" });
      kopf.appendChild(knoepfe);
      knoepfe.appendChild(knopf("⧉", "Szenario kopieren", () => {
        const kopie = JSON.parse(JSON.stringify(sz));
        kopie.name = `${sz.name} (Kopie)`;
        e.szenarien.splice(i + 1, 0, kopie);
        if (e.szenario > i) e.szenario++;
        if (Array.isArray(e.anzeige)) e.anzeige = e.anzeige.map(x => x > i ? x + 1 : x);
        geaendert(true);
      }, "klein"));
      knoepfe.appendChild(knopf("×", "Szenario entfernen", () => {
        const vorher = { szenario: e.szenario, anzeige: Array.isArray(e.anzeige) ? e.anzeige.slice() : e.anzeige };
        const [weg] = e.szenarien.splice(i, 1);
        if (e.szenario === i) e.szenario = -1; else if (e.szenario > i) e.szenario--;
        if (Array.isArray(e.anzeige)) e.anzeige = e.anzeige.filter(x => x !== i).map(x => x > i ? x - 1 : x);
        geaendert(true);
        rueckgaengig(`Szenario „${weg.name}“ entfernt.`, () => { e.szenarien.splice(i, 0, weg); Object.assign(e, vorher); });
      }, "klein weg"));
      k.appendChild(kopf);
      const preis = el("div", { className: "schritt" });
      preis.appendChild(mini(sz, "kaufpreis", "Kaufpreis in diesem Szenario", "€", { zwei: true, leerNull: true, neu: true,
        platzhalter: e.kaufpreis > 0 ? `wie oben, ${eur(e.kaufpreis)}` : "wie oben",
        titel: "Zum Beispiel ein verhandelter Preis. Nebenkosten, Darlehen und AfA rechnen damit, Marktwert und Verkaufspreis bleiben beim Kaufpreis oben. Leer = wie oben" }));
      k.appendChild(preis);
      // Ereignisse auswählen
      const evBox = el("div", { className: "sz-ereignisse" });
      evBox.appendChild(el("span", { className: "sz-titel" }, "Ereignisse"));
      if (!e.ereignisse.length) evBox.appendChild(el("span", { className: "leise" }, "noch keine, unten unter „Ereignisse“ anlegen"));
      for (const ev of e.ereignisse) {
        const lab = el("label", { className: "mini check breit" });
        const cb = el("input", { type: "checkbox", checked: sz.ereignisse.includes(ev.id) });
        cb.addEventListener("change", () => {
          sz.ereignisse = cb.checked ? sz.ereignisse.concat([ev.id]) : sz.ereignisse.filter(x => x !== ev.id);
          geaendert(true);
        });
        lab.appendChild(cb); lab.appendChild(el("span", {}, ereignisText(ev, e)));
        evBox.appendChild(lab);
      }
      k.appendChild(evBox);
      // Abweichungen: Eingaben, die nur in diesem Szenario anders sind
      const abw = el("div", { className: "schritt sz-abw" });
      for (const key of Object.keys(sz.abweichungen)) {
        const f = feldVon(key);
        const opt = f.typ === "check" ? { wahl: [["true", "ja"], ["false", "nein"]], wert: o => String(!!o[key]), setzen: v => { sz.abweichungen[key] = v === "true"; } }
          : f.typ === "select" ? { wahl: f.opt, wert: o => String(o[key]) } : {};
        const zelle = el("div", { className: "abw-feld" });
        zelle.appendChild(mini(sz.abweichungen, key, f.l, f.typ ? "" : f.u, Object.assign({ titel: `oben: ${feldText(e[key], f.u)}${f.u ? " " + f.u : ""}` }, opt)));
        zelle.appendChild(knopf("×", `${f.l}: Abweichung entfernen`, () => { delete sz.abweichungen[key]; geaendert(true); }, "klein weg"));
        abw.appendChild(zelle);
      }
      const frei = gruppen.map(([t, l]) => [t, l.filter(f => !(f.k in sz.abweichungen))]).filter(([, l]) => l.length);
      const wahl = el("select", { className: "klein", ariaLabel: "Abweichung hinzufügen" },
        `<option value="">+ Abweichung …</option>` + frei.map(([t, l]) => `<optgroup label="${esc(t)}">${l.map(f => `<option value="${f.k}">${esc(f.l)}</option>`).join("")}</optgroup>`).join(""));
      wahl.addEventListener("change", () => {
        const key = wahl.value;
        if (!key) return;
        const kpSz = sz.kaufpreis > 0 ? sz.kaufpreis : e.kaufpreis;
        sz.abweichungen[key] = key === "d3Betrag" ? Math.round(kpSz * 0.2 / 1000) * 1000 : key === "d3Anteil" ? 20 : key === "eigenkapital" ? 0 : e[key];
        geaendert(true);
      });
      abw.appendChild(wahl);
      k.appendChild(abw);
      box.appendChild(k);
    });
    const leiste = el("div", { className: "liste-leiste" });
    leiste.appendChild(knopf("+ Szenario", "", () => {
      e.szenarien.push({ name: `Szenario ${e.szenarien.length + 1}`, kaufpreis: 0, ereignisse: e.szenario >= 0 ? e.szenarien[e.szenario].ereignisse.slice() : [], abweichungen: {}, schritte: [] });
      geaendert(true);
    }));
    leiste.appendChild(knopf("Vorlagen einfügen", "Auszug und Neuvermietung, verhandelter Kaufpreis, Verkäuferdarlehen ohne Eigenkapital", () => {
      const neu = SZENARIO_VORLAGEN(I.normalisieren(e)).filter(v => !e.szenarien.some(s => s.name === v.name));
      if (!neu.length) { toast("Die Vorlagen sind schon angelegt."); return; }
      for (const v of neu) szenarioAnlegen(e, v);
      geaendert(true);
    }));
    box.appendChild(leiste);
  }

  // Ereignisse: eine Liste je Objekt, die Szenarien wählen daraus aus
  function ereignisseBauen(box, e) {
    e.szenarien = e.szenarien || []; e.ereignisse = e.ereignisse || [];
    box.appendChild(hilfeBlock("Was passieren kann, jeweils zum Monatsbeginn: Mieterhöhung oder Auszug mit Leerstand, Renovierung (aus eigenem Geld) und Neuvermietung. Ein Ereignis wirkt nur in den Szenarien, die es angehakt haben." +
      (hatListe(e) ? " Mit Mieterliste betrifft ein Ereignis eine Einheit oder alle. Die vertraglichen Erhöhungen (Mietspiegel, Index, Staffel) laufen daneben weiter, nach einem Auszug mit neuer Sperrfrist." : "")));
    e.ereignisse.forEach((st, j) => {
      const k = el("div", { className: "liste-karte" });
      const kopf = el("div", { className: "liste-kopf" });
      kopf.appendChild(mini(st, "name", "", "", { text: true, breit: true, platzhalter: ereignisText(Object.assign({}, st, { name: "" }), e) }));
      kopf.appendChild(knopf("×", "Ereignis entfernen", () => {
        const [weg] = e.ereignisse.splice(j, 1);
        const drin = e.szenarien.map(sz => sz.ereignisse.includes(weg.id));
        e.szenarien.forEach(sz => { sz.ereignisse = sz.ereignisse.filter(x => x !== weg.id); });
        geaendert(true);
        rueckgaengig(`Ereignis ${weg.jahr} entfernt.`, () => {
          e.ereignisse.splice(j, 0, weg);
          e.szenarien.forEach((sz, i) => { if (drin[i] && !sz.ereignisse.includes(weg.id)) sz.ereignisse.push(weg.id); });
        });
      }, "klein weg"));
      k.appendChild(kopf);
      const z = el("div", { className: "schritt" });
      const liste = e.einheiten || [], einh = liste.find(u => u.id === st.einheit);
      if (liste.length || st.einheit) z.appendChild(mini(st, "einheit", "Betrifft", "", { breit: true, neu: true,
        wahl: [["", "ganzes Objekt (alle Einheiten)"]].concat(liste.map(u => [u.id, u.name])).concat(st.einheit && !einh ? [[st.einheit, "(gelöschte Einheit)"]] : []),
        wert: o => o.einheit || "" }));
      z.appendChild(mini(st, "jahr", "Jahr"));
      z.appendChild(mini(st, "art", "Ereignis", "", { zwei: true, wahl: [["erhoehung", "Mieterhöhung"], ["neuvermietung", "Auszug + Neuvermietung"]], neu: true }));
      z.appendChild(mini(st, "abMonat", { erhoehung: "ab Monat", neuvermietung: "Auszug zum 1." }[st.art], "Mon."));
      if (st.art === "erhoehung") { z.appendChild(mini(st, "prozent", "um", "%")); z.appendChild(el("span")); }
      else {
        z.appendChild(mini(st, "leerMonate", "Leerstand", "Mon."));
        z.appendChild(mini(st, "renovierung", "Renovierung", "€", { titel: "zahlst du aus eigenem Geld, auch in Szenarien ohne Eigenkapital" }));
        const vmDa = einh ? einh.vergleichsmiete > 0 && einh.art === "wohnung" && einh.vertrag === "normal" : liste.some(u => u.vergleichsmiete > 0);
        z.appendChild(mini(st, "neueMiete", "Neue Kaltmiete", "€/M", { platzhalter: vmDa ? (einh ? "Vergleichsmiete" : "Vergl.miete/bisher") : "wie bisher", leerNull: true,
          titel: einh ? `${einh.name}: ${alsText(einh.flaeche)} m²${einh.vergleichsmiete ? `, Vergleichsmiete ${alsText(einh.vergleichsmiete)} €/m² heute` : ""}` : "" }));
        const mod = el("label", { className: "mini check breit" });
        const cbm = el("input", { type: "checkbox", checked: !!st.modernisiert });
        cbm.addEventListener("change", () => { st.modernisiert = cbm.checked; if (cbm.checked && (!st.renoSteuer || st.renoSteuer === "erhaltung")) st.renoSteuer = "herstellung"; if (!cbm.checked) st.renoSteuer = "erhaltung"; geaendert(true); });
        mod.appendChild(cbm); mod.appendChild(el("span", {}, "Umfassende Modernisierung: Mietpreisbremse gilt nicht (§556f)"));
        z.appendChild(mod);
        z.appendChild(mini(st, "renoSteuer", "Renovierung steuerlich", "", { breit: true,
          wahl: [["erhaltung", "Erhaltung, sofort absetzbar"], ["herstellung", "Herstellung (über AfA)"], ["denkmal", "Denkmal-AfA §7i/§7h (9 % × 8, 7 % × 4 Jahre)"]],
          wert: o => o.renoSteuer || (o.modernisiert ? "herstellung" : "erhaltung") }));
      }
      z.appendChild(mini(st, "wert", "Objektwert danach (optional)", "€", { zwei: true, platzhalter: st.art === "neuvermietung" && (+aktuell.eingaben.leerFaktor || 0) > 0 ? `${alsText(aktuell.eingaben.leerFaktor)} × neue JNKM` : "unverändert" }));
      k.appendChild(z);
      // in welchen Szenarien es gilt
      if (e.szenarien.length) {
        const wo = el("div", { className: "sz-ereignisse" });
        wo.appendChild(el("span", { className: "sz-titel" }, "gilt in"));
        e.szenarien.forEach(sz => {
          const lab = el("label", { className: "mini check" });
          const cb = el("input", { type: "checkbox", checked: (sz.ereignisse || []).includes(st.id) });
          cb.addEventListener("change", () => { sz.ereignisse = cb.checked ? (sz.ereignisse || []).concat([st.id]) : sz.ereignisse.filter(x => x !== st.id); geaendert(true); });
          lab.appendChild(cb); lab.appendChild(el("span", {}, sz.name));
          wo.appendChild(lab);
        });
        k.appendChild(wo);
      }
      box.appendChild(k);
    });
    const leiste = el("div", { className: "liste-leiste" });
    leiste.appendChild(knopf("+ Ereignis", "Kommt ins aktive Szenario", () => {
      const ev = Object.assign({ id: neueEvId(e), name: "" }, hatListe(e)
        ? { jahr: e.startjahr + 2, abMonat: 1, art: "neuvermietung", einheit: e.einheiten[0].id, leerMonate: 2, renovierung: 0, neueMiete: 0, prozent: 0, wert: 0, modernisiert: false, renoSteuer: "erhaltung" }
        : { jahr: e.startjahr + 1, abMonat: 1, art: "erhoehung", prozent: 10, einheit: "", leerMonate: 0, renovierung: 0, neueMiete: 0, wert: 0, modernisiert: false, renoSteuer: "erhaltung" });
      e.ereignisse.push(ev);
      if (e.szenario >= 0 && e.szenarien[e.szenario]) e.szenarien[e.szenario].ereignisse.push(ev.id);
      geaendert(true);
    }));
    box.appendChild(leiste);
  }

  // ---------- Mieterliste (MFH) ----------
  const ARTEN = [["wohnung", "Wohnung"], ["gewerbe", "Gewerbe"], ["stellplatz", "Stellplatz/Garage"]];
  const VERTRAEGE = art => [["normal", art === "wohnung" ? "normal (§558 Mietspiegel)" : "normal (pauschal)"], ["index", "Indexmiete"], ["staffel", "Staffelmiete"], ["fest", "keine Erhöhung"]];

  function einheitenBauen(box, e) {
    e.einheiten = e.einheiten || [];
    box.appendChild(hilfeBlock("Jede Einheit mit eigener Miete und eigenem Vertrag. Mit Vergleichsmiete (Mietspiegel) rechnet der Rechner die Erhöhungen nach §558 selbst: frühestens 15 Monate nach der letzten, bis zur Vergleichsmiete. Liegt die weiter weg, alle 3 Jahre um die volle Kappungsgrenze (20 bzw. 15 %), gerechnet ab der letzten Erhöhung. Kaltmiete und Wohnfläche oben sind dann die Summen."));
    if (e.einheiten.length) {
      const k = { kappung: e.kappung == null ? "" : String(e.kappung) };
      box.appendChild(mini(k, "kappung", "Kappungsgrenze (§558 Abs. 3)", "", { breit: true,
        wahl: [["", `automatisch: ${I.kappungSatz(Object.assign({}, e, { kappung: null }))} % in 3 Jahren`], ["15", "15 % (angespannter Wohnungsmarkt)"], ["20", "20 %"]],
        setzen: v => { e.kappung = v === "" ? null : +v; } }));
    }
    e.einheiten.forEach((u, i) => {
      const d = el("details", { className: "liste-karte einheit-karte" + (u.leer ? " leer" : "") });
      d.dataset.id = u.id;
      if (offeneEinheiten.has(u.id)) d.open = true;
      d.addEventListener("toggle", () => { if (d.open) offeneEinheiten.add(u.id); else offeneEinheiten.delete(u.id); });
      d.appendChild(el("summary", {}, `<span class="ek-name">${esc(u.name || "Einheit")}</span><span class="ek-kurz"></span>`));
      const kopf = el("div", { className: "liste-kopf" });
      kopf.appendChild(mini(u, "name", "", "", { text: true, breit: true, platzhalter: "z. B. WE 3 · 1. OG links" }));
      kopf.appendChild(knopf("×", "Einheit entfernen", () => {
        const [weg] = e.einheiten.splice(i, 1);
        geaendert(true);
        rueckgaengig(`„${weg.name || "Einheit"}“ aus der Mieterliste entfernt.`, () => e.einheiten.splice(i, 0, weg));
      }, "klein weg"));
      d.appendChild(kopf);
      const z = el("div", { className: "schritt" });
      z.appendChild(mini(u, "art", "Art", "", { wahl: ARTEN, neu: true }));
      z.appendChild(mini(u, "flaeche", "Fläche", "m²"));
      z.appendChild(mini(u, "miete", u.leer ? "erwartete Miete" : "Kaltmiete", "€/M"));
      const cb = el("label", { className: "mini check breit" });
      const leer = el("input", { type: "checkbox", checked: !!u.leer });
      leer.addEventListener("change", () => { u.leer = leer.checked; if (u.leer && !u.vermietetAb) u.vermietetAb = `${e.startjahr}-04`; geaendert(true); });
      cb.appendChild(leer); cb.appendChild(el("span", {}, "steht leer"));
      z.appendChild(cb);
      if (u.leer) z.appendChild(mini(u, "vermietetAb", "vermietet ab", "", { monat: true, platzhalter: "nie", zwei: true }));
      if (u.leer) z.appendChild(el("span"));
      z.appendChild(mini(u, "vertrag", "Vertrag", "", { zwei: true, wahl: VERTRAEGE(u.art), neu: true }));
      if (u.vertrag === "index") z.appendChild(mini(u, "satz", "Index", "% p. a."));
      else if (u.vertrag === "staffel") z.appendChild(mini(u, "satz", "Staffel", "€/Jahr"));
      else z.appendChild(el("span"));
      if (!u.leer) {     // bei Leerstand beginnt mit der Vermietung ein neuer Vertrag
        z.appendChild(mini(u, "seit", "letzte Erhöhung / Einzug", "", { monat: true, zwei: true, platzhalter: "MM/JJJJ", titel: "ab hier läuft die Sperrfrist: §558 nach 15, Index und Staffel nach 12 Monaten" }));
        z.appendChild(mini(u, "mieteVorher", "Miete davor", "€/M", { leerNull: true, platzhalter: "= jetzt", titel: "nur bei Erhöhung in den letzten 3 Jahren, Basis der Kappungsgrenze" }));
      }
      if (u.art === "wohnung" && u.vertrag === "normal") z.appendChild(mini(u, "vergleichsmiete", "Vergleichsmiete (Mietspiegel)", "€/m²", { zwei: true, leerNull: true, platzhalter: "fehlt: pauschal" }));
      z.appendChild(el("div", { className: "hilfe-text ek-info", style: "grid-column:1/-1" }));
      d.appendChild(z);
      box.appendChild(d);
    });
    const leiste = el("div", { className: "liste-leiste" });
    const neu = (art) => () => {
      const liste = e.einheiten, n = liste.filter(x => x.art === art).length;
      let id = "e" + Date.now().toString(36);
      const letzte = liste.filter(x => x.art === "wohnung").slice(-1)[0];
      if (!liste.length && art === "wohnung") {    // bisheriges Objekt wird zur ersten Wohnung
        liste.push({ id, name: "WE 1", art, flaeche: e.wohnflaeche, miete: e.kaltmiete, vertrag: "normal", vergleichsmiete: 0 });
      } else liste.push(art === "stellplatz" ? { id, name: `Stellplatz ${n + 1}`, art, flaeche: 0, miete: 40, vertrag: "fest" }
        : art === "gewerbe" ? { id, name: `Gewerbe ${n + 1}`, art, flaeche: 50, miete: 500, vertrag: "index", satz: 2 }
        : { id, name: `WE ${n + 1}`, art, flaeche: letzte ? letzte.flaeche : 60, miete: 0, vertrag: "normal", vergleichsmiete: letzte ? letzte.vergleichsmiete : 0 });
      offeneEinheiten.add(id);
      geaendert(true);
    };
    leiste.appendChild(knopf("+ Wohnung", "", neu("wohnung")));
    leiste.appendChild(knopf("+ Gewerbe", "", neu("gewerbe")));
    leiste.appendChild(knopf("+ Stellplatz", "", neu("stellplatz")));
    box.appendChild(leiste);
    // „Aufteilen …“ fragt die Anzahl direkt hier ab (früher per prompt(), das am Handy die Seite überdeckt)
    if (!e.einheiten.length) {
      const zeile = el("div", { className: "aufteilen", hidden: true });
      zeile.appendChild(el("span", {}, `Fläche (${alsText(e.wohnflaeche)} m²) und Kaltmiete (${eur(e.kaltmiete)}) gleichmäßig auf`));
      const feld = el("div", { className: "eingabe" });
      const n = el("input", { type: "text", value: "6", autocomplete: "off", inputMode: "numeric" });
      n.setAttribute("aria-label", "Anzahl Wohnungen");
      feld.appendChild(n); feld.appendChild(el("span", { className: "einheit" }, "Wohnungen"));
      zeile.appendChild(feld);
      const los = () => {
        const anzahl = Math.round(zahlLesen(n.value) || 0);
        if (!(anzahl >= 1 && anzahl <= 60)) { feld.classList.add("falsch"); n.title = "1 bis 60 Wohnungen"; n.focus(); return; }
        const basis = Date.now().toString(36);
        e.einheiten = Array.from({ length: anzahl }, (_, k) => ({ id: `e${basis}${k}`, name: `WE ${k + 1}`, art: "wohnung",
          flaeche: Math.round(e.wohnflaeche / anzahl * 100) / 100, miete: Math.round(e.kaltmiete / anzahl * 100) / 100, vertrag: "normal", vergleichsmiete: 0 }));
        geaendert(true);
        toast(`${anzahl} Wohnungen angelegt. Jetzt Fläche, Miete, letzte Erhöhung und Vergleichsmiete je Wohnung eintragen.`);
      };
      n.addEventListener("keydown", ev => { if (ev.key === "Enter") { ev.preventDefault(); los(); } else if (ev.key === "Escape") zeile.hidden = true; });
      zeile.appendChild(knopf("Aufteilen", "", los, "klein primaer"));
      zeile.appendChild(knopf("Abbrechen", "", () => { zeile.hidden = true; }));
      leiste.appendChild(knopf("Aufteilen …", "Fläche und Kaltmiete gleichmäßig auf n Wohnungen verteilen", () => { zeile.hidden = false; n.focus(); n.select(); }));
      box.appendChild(zeile);
    }
    // Von Claude eingelesene Mieterliste: bestätigen oder bearbeiten (jede Eingabe in der Liste nimmt die Marke weg)
    if ((e.pruefen || []).includes("einheiten")) {
      const h = el("div", { className: "pruefen-hinweis" }, "<span>Die Mieterliste ist eingelesen. Prüf Flächen, Mieten und Verträge.</span>");
      h.appendChild(knopf("✓ Liste stimmt", "", () => { pruefenWeg("einheiten"); geaendert(true); }, "klein"));
      box.insertBefore(h, box.children[1] || null);
      const weg = () => { if (pruefenWeg("einheiten")) { h.remove(); if (ergebnis) formularAktualisieren(ergebnis); } };
      box.addEventListener("input", weg, { once: true });
      box.addEventListener("change", weg, { once: true });
    }
  }

  // Kurzinfo in den Karten der Mieterliste (ohne das Formular neu zu bauen)
  function einheitenInfo(r) {
    for (const u of r.einheiten) {
      const d = document.querySelector(`.einheit-karte[data-id="${CSS.escape(u.id)}"]`);
      if (!d) continue;
      d.querySelector(".ek-name").textContent = u.name;
      d.querySelector(".ek-kurz").textContent = `${alsText(u.flaeche)} m² · ${eur(u.miete)}${u.flaeche > 0 ? ` · ${qm(u.miete, u.flaeche)}` : ""}${u.leer ? " · leer" : ""}`;
      d.querySelector(".ek-info").innerHTML = einheitSatz(u, r);
    }
  }

  // Ein Satz zur Einheit: wann die nächste Erhöhung geht und wohin
  function einheitSatz(u, r) {
    const n = u.naechste, pr = n && n.alt > 0 ? ` (+${pct(n.neu / n.alt - 1, 0)})` : "";
    if (u.modus === "558") {
      const gap = u.potenzial, gapTxt = gap > 0.5 ? `Potenzial bis Vergleichsmiete ${eur(gap)}/M (${pct(gap / Math.max(1, u.miete), 0)}).` : gap < -0.5 ? `Liegt ${eur(-gap)}/M über der Vergleichsmiete.` : "Liegt auf Vergleichsmiete.";
      return `${gapTxt} ${n ? `Nächste Erhöhung <b>${n.datum}</b> auf ${eur(n.neu)}${pr}${/gekappt/.test(n.anlass) ? ", gekappt" : ""}.` : `Erhöhung möglich ab ${u.fruehDatum}, lohnt im Zeitraum aber nicht (unter 3 %).`}`;
    }
    if (u.modus === "index" || u.modus === "staffel") return n ? `${u.modus === "index" ? "Index" : "Staffel"}: nächste Anpassung <b>${n.datum}</b> auf ${eur(n.neu)}${pr}.` : "";
    if (u.modus === "fest") return "Bleibt fest (nur Szenario-Ereignisse ändern die Miete).";
    return u.art === "wohnung" ? `Steigt pauschal um ${alsText(r.e.mietsteigerung)} % im Jahr. Mit Vergleichsmiete wird es genau nach §558 gerechnet.` : `Steigt pauschal um ${alsText(r.e.mietsteigerung)} % im Jahr.`;
  }

  const STEUER_WAHL = [["e1", "Erhaltung, sofort absetzbar"], ["e2", "Erhaltung, auf 2 Jahre verteilt"], ["e3", "Erhaltung, auf 3 Jahre verteilt"],
    ["e4", "Erhaltung, auf 4 Jahre verteilt"], ["e5", "Erhaltung, auf 5 Jahre verteilt"], ["h", "Herstellung (über AfA)"], ["d", "Denkmal-AfA §7i/§7h (9 % × 8, 7 % × 4 Jahre)"]];

  function investitionenBauen(box, e) {
    e.investitionen = e.investitionen || [];
    box.appendChild(hilfeBlock("Dein Anteil in Euro (bei WEG nach MEA). Aus der Rücklage bezahlt kostet es dich nichts extra. Eigenes Geld oder Sonderumlage geht in dem Jahr vom Cashflow ab. In der Mietrendite zählt es als zusätzliches Eigenkapital (minus Steuerersparnis), die Kurve flacht ab statt einzubrechen. Erhaltung (Ersatz Gleiches durch Gleiches) ist sofort oder verteilt absetzbar (§82b EStDV), Herstellung (Erweiterung, deutliche Standardhebung) nur über die AfA. In den ersten 3 Jahren gilt die 15-%-Grenze."));
    e.investitionen.forEach((m, i) => {
      const kredit = m.art === "darlehen";
      const k = el("div", { className: "liste-karte" + (kredit ? " kredit" : "") });
      const kopf = el("div", { className: "liste-kopf" });
      kopf.appendChild(mini(m, "name", "", "", { text: true, breit: true, platzhalter: kredit ? "Nachbeleihung, z. B. EK für Objekt 2" : "z. B. Dach, Heizung, Stränge" }));
      kopf.appendChild(knopf("×", "Eintrag entfernen", () => {
        const [weg] = e.investitionen.splice(i, 1);
        geaendert(true);
        rueckgaengig(`„${weg.name || (kredit ? "Nachbeleihung" : "Maßnahme")}“ entfernt.`, () => e.investitionen.splice(i, 0, weg));
      }, "klein weg"));
      k.appendChild(kopf);
      const z = el("div", { className: "schritt" });
      if (kredit) {
        z.appendChild(mini(m, "jahr", "Jahr"));
        z.appendChild(mini(m, "betrag", "Auszahlung", "€", { zwei: true }));
        z.appendChild(mini(m, "zins", "Zins", "%"));
        z.appendChild(mini(m, "tilgung", "Tilgung", "%"));
        const ab = el("label", { className: "mini check breit" });
        const cb2 = el("input", { type: "checkbox", checked: m.absetzbar !== false });
        cb2.addEventListener("change", () => { m.absetzbar = cb2.checked; geaendert(false); });
        ab.appendChild(cb2); ab.appendChild(el("span", {}, "Geld fließt in dieses Objekt (Zinsen absetzbar)"));
        z.appendChild(ab);
        const rate = el("div", { className: "hilfe-text", style: "grid-column:1/-1" }, `Rate +${eur((m.betrag || 0) * ((m.zins || 0) + (m.tilgung || 0)) / 1200)}/Monat ab ${m.jahr}. Die Auszahlung zählt im Jahr als Einnahme (Geld raus), die Rate kommt obendrauf.`);
        z.appendChild(rate);
        k.appendChild(z); box.appendChild(k);
        return;
      }
      z.appendChild(mini(m, "jahr", "Jahr"));
      z.appendChild(mini(m, "betrag", "Dein Anteil", "€", { zwei: true }));
      z.appendChild(mini(m, "zahlung", "Bezahlt aus", "", { breit: true, wahl: [["eigen", "eigenem Geld / Sonderumlage"], ["ruecklage", "Rücklage (WEG)"]] }));
      z.appendChild(mini(m, "steuer", "Steuerlich", "", { breit: true, wahl: STEUER_WAHL,
        wert: o => o.steuer === "herstellung" ? "h" : o.steuer === "denkmal" ? "d" : "e" + (o.verteilen || 1),
        setzen: v => { if (v === "h") m.steuer = "herstellung"; else if (v === "d") m.steuer = "denkmal"; else { m.steuer = "erhaltung"; m.verteilen = +v.slice(1); } } }));
      const um = el("label", { className: "mini check breit" });
      const cb = el("input", { type: "checkbox", checked: !!m.umlage });
      cb.addEventListener("change", () => { m.umlage = cb.checked; geaendert(false); });
      um.appendChild(cb); um.appendChild(el("span", {}, "Modernisierung auf die Miete umlegen (8 % p. a., §559)"));
      z.appendChild(um);
      k.appendChild(z);
      box.appendChild(k);
    });
    const leiste = el("div", { className: "liste-leiste" });
    leiste.appendChild(knopf("+ Maßnahme", "", () => { e.investitionen.push({ art: "massnahme", name: "", jahr: e.startjahr + 1, betrag: 5000, steuer: "erhaltung", verteilen: 1, zahlung: "eigen", umlage: false }); geaendert(true); }));
    leiste.appendChild(knopf("+ Nachbeleihung", "Neues Darlehen aufs Objekt: Geld raus, Rate kommt dazu", () => { e.investitionen.push({ art: "darlehen", name: "Nachbeleihung", jahr: e.startjahr + 5, betrag: 30000, zins: 4, tilgung: 2, absetzbar: true }); geaendert(true); }));
    box.appendChild(leiste);
  }

  function formularAktualisieren(r) {
    const e = aktuell.eingaben;
    for (const a of ABSCHNITTE) {
      const d = $(`details[data-titel="${a.titel}"]`);
      if (!d) continue;
      d.querySelector(".kurz").textContent = a.kurz(r.e, r);
      for (const fd of a.felder || []) {
        const w = d.querySelector(`.feld[data-k="${fd.k}"]`);
        if (!w) continue;
        if (fd.nur) w.style.display = fd.nur(e) ? "" : "none";
        if (typeof fd.l === "function") labelSetzen(w.querySelector("label"), fd.l(e));
        if (typeof fd.hilfe === "function") hilfeSetzen(w.querySelector(".hilfe"), fd.hilfe(e));
        if (fd.abgeleitet) w.querySelector(".abgeleitet").textContent = fd.abgeleitet(r);
        if (fd.auto) {     // Automatik erkennbar: was automatisch gälte, und ↺ nur bei eigenem Wert
          const leer = e[fd.k] == null;
          w.querySelector(".abgeleitet").textContent = `automatisch${leer ? ":" : " wären"} ${fd.auto(r)}`;
          w.querySelector(".auto-knopf").hidden = leer;
        }
        if (fd.platzhalter) w.querySelector("input").placeholder = fd.platzhalter(r);
        if (fd.ausListe && r.einheiten.length) w.querySelector("input").value = feldText(Math.round(r.e[fd.k] * 100) / 100, fd.u);
        // weiche Grenzen als Hinweis (ohne gelbe Fläche, die heißt „prüfen“), solange das Feld nicht falsch oder leer ist
        const m = w.querySelector(".meldung");
        if (m && !w.dataset.zustand) {
          const t = (fd.warn && fd.warn(e[fd.k], r.e)) || "";
          m.className = "meldung" + (t ? " warn" : "");
          m.textContent = t;
        }
      }
    }
    // „Mehr Felder“: wie viele davon vom Standard abweichen, und Marken für zu prüfende Felder
    const pruefen = e.pruefen || [];
    for (const a of ABSCHNITTE) {
      const d = $(`details[data-titel="${a.titel}"]`);
      if (!d) continue;
      const b = d.querySelector(":scope > .felder > .mehr-knopf");
      if (b) {
        const mehr = (a.felder || []).filter(fd => wert(fd.mehr, e) && (!fd.nur || fd.nur(e)) && !(fd.profi && einfach()));
        const anders = mehr.filter(fd => !fd.info && JSON.stringify(e[fd.k] ?? null) !== JSON.stringify(I.STANDARD[fd.k] ?? null));
        const zu = d.querySelector(":scope > .felder > .mehr-felder").hidden;
        b.textContent = `${zu ? "Mehr Felder" : "Weniger Felder"} (${mehr.length})`;
        // zugeklappt sähe man sonst nicht, mit welchen eigenen Annahmen gerechnet wird (Adresse, Käufer usw. rechnen nicht mit)
        d.querySelector(":scope > .felder > .mehr-annahmen").textContent = zu && anders.length ? `Eigene Annahmen: ${anders.map(fd => `${wert(fd.l, e)} ${annahmeText(fd, e)}`).join(" · ")}` : "";
      }
      for (const [name, ks] of a.gruppen || []) {
        const z = d.querySelector(`details.untergruppe[data-titel="${CSS.escape(`${a.titel} · ${name}`)}"] > summary .kurz`);
        if (z) z.textContent = `${ks.filter(k => e[k] && String(e[k]).trim()).length} von ${ks.length}`;
      }
      const n = pruefen.filter(k => (a.felder || []).some(fd => fd.k === k) || (k === "einheiten" && a.titel === "Mieterliste")).length;
      const m = d.querySelector(":scope > summary .marke-pruefen");
      m.hidden = !n;
      m.querySelector(".anzahl").textContent = n ? `${n} prüfen` : "";
    }
    const erw = $('details[data-titel="Erweitert"] > summary .kurz');
    if (erw) erw.textContent = ABSCHNITTE.filter(a => a.erweitert && !(a.profi && einfach())).map(a => a.kurz(r.e, r)).filter(t => t && !/^keine/.test(t)).join(" · ");
    einheitenInfo(r);
  }

  // ---------- Begriffe für Laien ----------
  // Fachwörter in Labels, Hilfen, Kacheln, Tabellenköpfen und Hinweisen werden kleine Knöpfe, ein Tipp zeigt die Erklärung
  // (ein einziges Popover, Esc oder ein Klick daneben schließt). Erklärungen passend zum Rechenmodell, siehe CLAUDE.md
  const BEGRIFFE = [
    ["Denkmal-AfA", "Denkmal-AfA (§7i/§7h)", "Sanierungskosten an Baudenkmälern oder im Sanierungsgebiet: 8 Jahre je 9 %, dann 4 Jahre je 7 %. Nur mit Bescheinigung der Denkmalbehörde, die Arbeiten müssen vorher mit ihr abgestimmt sein."],
    ["AfA", "Abschreibung (AfA)", "Das Gebäude nutzt sich ab, deshalb setzt du jedes Jahr einen Teil der Kaufkosten von der Steuer ab, ohne dass Geld fließt: 2 % bei Baujahr 1925 bis 2022, 2,5 % davor, 3 % ab 2023. Der Boden nutzt sich nicht ab und zählt nicht mit."],
    ["Sonder-AfA §7b|§7b", "Sonder-AfA (§7b)", "Zusätzlich 5 % pro Jahr für 4 Jahre bei neu gebauten Mietwohnungen mit Effizienzhaus 40 (QNG-Siegel), Bauantrag 2023 bis 2029, höchstens 5.200 € Baukosten pro m²."],
    ["JNKM|Jahresnettokaltmiete", "Jahresnettokaltmiete (JNKM)", "Die Kaltmiete eines Jahres ohne Nebenkosten, also Monatsmiete × 12. Kaufpreis geteilt durch die JNKM ist der Kaufpreisfaktor."],
    ["§82b(?: EStDV)?", "Verteilen nach §82b EStDV", "Größere Erhaltungsarbeiten darfst du statt auf einmal gleichmäßig über 2 bis 5 Jahre absetzen. Das lohnt, wenn die Steuerersparnis in einem einzigen Jahr verpuffen würde."],
    ["§559", "Modernisierungsumlage (§559 BGB)", "Nach einer Modernisierung dürfen 8 % der Kosten pro Jahr auf die Miete, höchstens 3 €/m² (bei Mieten unter 7 €/m² nur 2 €/m²) innerhalb von 6 Jahren. Der Rechner hebt die Miete ab dem Folgejahr."],
    ["§558", "Mieterhöhung nach §558 BGB", "Im laufenden Vertrag darf die Miete bis zur ortsüblichen Vergleichsmiete steigen: frühestens 15 Monate nach der letzten Erhöhung und höchstens um die Kappungsgrenze in 3 Jahren."],
    ["Kappungsgrenze", "Kappungsgrenze", "So viel darf die Miete nach §558 in 3 Jahren höchstens steigen: 20 %, in angespannten Wohnungsmärkten (z. B. Berlin) 15 %."],
    ["\\(SE\\)", "Sondereigentum (SE)", "Die eigene Wohnung in einer Eigentümergemeinschaft. Die Mietverwaltung (SE) kümmert sich um Mieter und Nebenkostenabrechnung deiner Wohnung, getrennt von der Verwaltung des ganzen Hauses."],
    ["MEA", "Miteigentumsanteil (MEA)", "Dein Anteil am gemeinsamen Haus einer Eigentümergemeinschaft, z. B. 85/1.000. Danach werden Kosten wie Dach oder Fassade verteilt."],
    ["IRR", "Rendite aufs Eigenkapital (IRR)", "Wie viel Prozent pro Jahr dein eingesetztes Geld bringt, nach Steuern, mit allen Zuzahlungen und dem Verkauf am Ende. Wie ein Sparzins über die ganze Haltedauer, deshalb direkt vergleichbar mit dem ETF nach Steuer."],
    ["Kapitaldienstdeckung|DSCR", "Kapitaldienstdeckung (DSCR)", "Miete nach Kosten geteilt durch die Kreditrate aus Zins und Tilgung. 1,0 heißt: Die Miete trägt die Rate genau, darunter zahlst du jeden Monat zu. Banken wollen meist 1,0 bis 1,2."],
    ["Kaufpreisfaktor|Verkaufsfaktor", "Kaufpreisfaktor", "Kaufpreis geteilt durch die Jahresnettokaltmiete: So viele Jahresmieten kostet das Objekt. Unter 20 eher günstig, über 28 teuer."],
    ["Bruttomietrendite|Bruttorendite", "Bruttomietrendite", "Jahresmiete geteilt durch den Kaufpreis, ohne Kosten, Kredit und Steuer. Der Kehrwert des Kaufpreisfaktors."],
    ["Nettomietrendite", "Nettomietrendite", "Jahresmiete minus die Kosten, die du nicht auf den Mieter umlegen kannst, geteilt durch die Gesamtkosten mit Nebenkosten. Ohne Kredit und Steuer."],
    ["Zinsbindung", "Zinsbindung", "So viele Jahre ist der Zins fest. Danach gilt für die Restschuld der Anschlusszins, steigt er, steigt die Rate."],
    ["Vorfälligkeit(?:sentschädigung)?", "Vorfälligkeitsentschädigung", "Wer den Kredit vor Ende der Zinsbindung ablöst, etwa beim Verkauf, zahlt der Bank den entgangenen Zins. Nach 10 Jahren lässt sich jeder Kredit ohne diese Gebühr kündigen (§489 BGB)."],
    ["15-%-Grenze", "15-%-Grenze", "Renovierung in den ersten 3 Jahren nach dem Kauf über 15 % der Gebäudekosten (ohne Umsatzsteuer) ist nicht sofort absetzbar, sondern wird mit dem Gebäude abgeschrieben (anschaffungsnahe Herstellungskosten)."],
    ["Erhaltung", "Erhaltungsaufwand", "Ersatz von Gleichem durch Gleiches, z. B. ein neues Bad oder neue Fenster ähnlicher Art. Sofort oder verteilt auf 2 bis 5 Jahre absetzbar."],
    ["Herstellung", "Herstellungskosten", "Erweiterung oder deutliche Verbesserung über den alten Standard hinaus. Nur über die Abschreibung absetzbar, nicht auf einmal."],
    ["Grenzsteuersatz", "Grenzsteuersatz", "So viel Prozent Steuer zahlst du auf den letzten verdienten Euro. Davon hängt ab, wie viel ein Verlust aus der Vermietung an Steuer spart."],
    ["Zu versteuerndes Einkommen|zvE", "Zu versteuerndes Einkommen (zvE)", "Einkommen nach allen Abzügen, steht im Steuerbescheid. Ohne die Immobilien eintragen, die rechnet der Rechner selbst dazu."],
    ["Spekulationsfrist", "Spekulationsfrist", "Verkaufst du innerhalb von 10 Jahren nach dem Kauf, ist der Gewinn steuerpflichtig. Danach ist er steuerfrei."],
    ["Abgeltungsteuer", "Abgeltungsteuer", "25 % plus Soli (und ggf. Kirchensteuer) auf Kapitalerträge. Bei Aktien-ETFs sind 30 % der Gewinne steuerfrei (Teilfreistellung). So rechnet der ETF-Vergleich."],
    ["Werbungskosten", "Werbungskosten", "Kosten der Vermietung wie Zinsen, Verwaltung, Fahrten oder Steuerberater. Sie mindern die Mieteinkünfte und damit die Steuer."],
    ["umlagefähig(?:e|en)?", "Umlagefähige Kosten", "Nebenkosten, die der Mieter über die Nebenkostenabrechnung zahlt: Grundsteuer, Wasser, Müll, Versicherung. Steht eine Wohnung leer, trägst du ihren Anteil."],
    ["Hausgeld", "Hausgeld", "Monatliche Zahlung an die Eigentümergemeinschaft: Kosten fürs Haus, Verwaltung und Rücklage. Ein Teil davon lässt sich auf den Mieter umlegen."],
    ["Rücklage", "Erhaltungsrücklage", "Die Sparkasse der Eigentümergemeinschaft für Reparaturen am gemeinsamen Haus, ein Teil des Hausgelds. Reicht sie nicht, beschließt die Gemeinschaft eine Sonderumlage."],
    ["Sonderumlage", "Sonderumlage", "Einmalzahlung, die die Eigentümergemeinschaft beschließt, wenn die Rücklage für eine Maßnahme nicht reicht."],
    ["Vergleichsmiete", "Ortsübliche Vergleichsmiete", "Was für vergleichbare Wohnungen in der Gegend gezahlt wird, meist aus dem Mietspiegel in €/m². Bis dahin darf die Miete nach §558 steigen."],
    ["Indexmiete", "Indexmiete", "Die Miete folgt dem Verbraucherpreisindex, angepasst frühestens alle 12 Monate."],
    ["Staffelmiete", "Staffelmiete", "Im Vertrag stehen feste Erhöhungen zu festen Terminen, mindestens 12 Monate auseinander."],
    ["Mietpreisbremse", "Mietpreisbremse", "In angespannten Märkten darf die Miete bei Neuvermietung höchstens 10 % über der Vergleichsmiete liegen. Ausnahmen: höhere Vormiete oder umfassende Modernisierung (§556f)."],
    ["Break-even", "Break-even", "Ab dieser Wertsteigerung pro Jahr (beim Faktor: Faktoränderung) liegt das Objekt am Ende gleichauf mit dem ETF."],
    ["Nachbeleihung", "Nachbeleihung", "Ein neuer Kredit auf ein Objekt, das schon teilweise abbezahlt ist, z. B. als Eigenkapital für den nächsten Kauf."],
    ["Bodenanteil", "Bodenanteil", "Der Teil des Kaufpreises, der auf das Grundstück fällt. Er wird nicht abgeschrieben, ein hoher Bodenanteil senkt also die AfA."],
    ["Cashflow", "Cashflow", "Das Geld, das wirklich fließt: Miete minus Kosten, Zins und Tilgung, nach Steuern. Negativ heißt: Du zahlst jeden Monat zu."],
    ["Tilgung", "Tilgung", "Der Teil der Rate, der den Kredit abbaut. Kein Verlust, sondern Sparen: Er steckt am Ende im Vermögen, ist aber nicht absetzbar."],
  ].map(([muster, titel, text]) => ({ re: new RegExp(`(^|[^\\p{L}\\d§-])(${muster})(?![\\p{L}\\d])`, "u"), titel, text }));

  // Wickelt in den Textknoten der Wurzeln das erste Vorkommen eines Begriffs in einen Knopf. Je Wurzel jeder Begriff einmal,
  // mit gemeinsam = true einmal über alle Wurzeln (ein Abschnitt links, ein Tab). Schon vorhandene Knöpfe zählen mit
  function begriffeIn(wurzeln, gemeinsam = false) {
    const liste = [...wurzeln].filter(w => w && !w.closest("summary, button, .begriff-pop"));
    const alle = new Set(liste.flatMap(w => [...w.querySelectorAll(".begriff")].map(b => +b.dataset.b)));
    for (const w of liste) {
      const genutzt = gemeinsam ? alle : new Set([...w.querySelectorAll(".begriff")].map(b => +b.dataset.b));
      const knoten = [];
      const gang = document.createTreeWalker(w, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement.closest("button, a, select, option, textarea, input") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
      while (gang.nextNode()) knoten.push(gang.currentNode);
      for (let n of knoten) {
        for (;;) {
          let best = null;
          // Treffer ohne das vorangestellte Zeichen der ersten Gruppe: Start = index + Länge der Gruppe 1, Text = Gruppe 2
          BEGRIFFE.forEach((b, i) => {
            if (genutzt.has(i)) return;
            const m = b.re.exec(n.data);
            if (!m) return;
            const t = { start: m.index + m[1].length, laenge: m[2].length, i };
            if (!best || t.start < best.start || (t.start === best.start && t.laenge > best.laenge)) best = t;
          });
          if (!best) break;
          genutzt.add(best.i);
          const vor = n.splitText(best.start), rest = vor.splitText(best.laenge);
          const k = el("button", { type: "button", className: "begriff", title: "Was heißt das?" });
          k.dataset.b = best.i;
          k.textContent = vor.data;
          vor.replaceWith(k);
          n = rest;
        }
      }
    }
  }

  function begriffZeigen(knopf) {
    const pop = $("#begriffPop");
    const b = knopf.dataset.info ? { titel: (knopf.parentElement.firstChild.textContent || "").trim() || "Hinweis", text: knopf.dataset.info } : BEGRIFFE[+knopf.dataset.b];
    if (!pop.hidden && pop.anker === knopf) { begriffZu(); return; }
    pop.querySelector("b").textContent = b.titel;
    pop.querySelector("p").textContent = b.text;
    pop.hidden = false;
    pop.anker = knopf;
    knopf.setAttribute("aria-expanded", "true");
    const r = knopf.getBoundingClientRect(), breite = pop.offsetWidth, hoehe = pop.offsetHeight;
    pop.style.left = Math.max(8, Math.min(r.left, innerWidth - breite - 8)) + "px";
    pop.style.top = (r.bottom + 6 + hoehe > innerHeight && r.top > hoehe + 6 ? r.top - hoehe - 6 : r.bottom + 6) + "px";
  }
  function begriffZu() {
    const pop = $("#begriffPop");
    if (pop.hidden) return;
    pop.hidden = true;
    if (pop.anker) pop.anker.removeAttribute("aria-expanded");
    pop.anker = null;
  }

  // Lange Hilfetexte: erster Satz sichtbar, der Rest hinter „mehr“. Kein Aufklappen bei Fokus, das gäbe Layoutsprünge, wenn am
  // Handy die Tastatur aufgeht. Schreibt nur bei geändertem Text neu (läuft bei jeder Eingabe mit)
  function hilfeSetzen(node, text, begriffe = true) {
    text = String(text || "");
    if (node.dataset.text === text) return;
    node.dataset.text = text;
    const m = text.length > 120 && text.match(/^([\s\S]{20,}?[.:!?])\s+(?=[A-ZÄÖÜ„(](?![.\s]))/);
    if (!m) node.textContent = text;
    else node.innerHTML = `${esc(m[1])} <span class="mehr-text" hidden>${esc(text.slice(m[0].length))}</span><button type="button" class="mehr-zeigen" aria-expanded="false">mehr</button>`;
    if (begriffe) begriffeIn([node]);
  }
  // Labels, die sich mit den Eingaben ändern (z. B. Hausgeld/Betriebskosten): nur bei neuem Text neu setzen, sonst wären die Knöpfe weg
  function labelSetzen(node, text) {
    if (node.textContent === text) return;
    node.textContent = text;
    begriffeIn([node]);
  }

  // ---------- Diagramme (SVG, ohne Bibliothek) ----------
  function skala(min, max, n = 5) {
    if (min === max) { max = min + 1; }
    const roh = (max - min) / n, mag = Math.pow(10, Math.floor(Math.log10(roh)));
    const schritt = [1, 2, 2.5, 5, 10].map(x => x * mag).find(x => x >= roh);
    const lo = Math.floor(min / schritt) * schritt, hi = Math.ceil(max / schritt) * schritt;
    const ticks = []; for (let v = lo; v <= hi + schritt / 2; v += schritt) ticks.push(v);
    return { lo, hi, ticks };
  }

  // Seit Paket 2 in echter Breite gezeichnet: 1 Einheit der viewBox = 1 px, Schrift 12 px (vorher feste viewBox 640,
  // am Handy kam die Achsenschrift mit 5,5 px an). opt.breite zeichnet fest (PDF), opt.gross für den Dialog
  function chartMass(ziel, opt, verhaeltnis, minH) {
    const W = opt.breite || Math.max(280, Math.round(ziel.clientWidth || 640));
    // groß im Dialog: am Handy hochkant die freie Höhe nutzen (Kopf und Legende brauchen rund 340 px)
    const H = opt.gross ? Math.round(Math.max(Math.min(260, Math.max(150, innerHeight - 220)), W < 600 ? Math.min(W * 1.4, innerHeight - 340) : Math.min(W * 0.5, innerHeight - 170)))
      : Math.round(Math.max(minH, W * verhaeltnis));
    return { W, H };
  }
  // Welche x-Beschriftungen passen: etwa alle 46 px eine, die letzte immer, die davor nur mit genug Abstand
  function xMarken(n, xpos, platz) {
    const step = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(platz / 46))));
    const idx = [];
    for (let i = 0; i < n; i += step) idx.push(i);
    if (n > 1 && idx[idx.length - 1] !== n - 1) { if (xpos(n - 1) - xpos(idx[idx.length - 1]) < 38) idx.pop(); idx.push(n - 1); }
    return idx;
  }
  // Euro-Achse ohne „k“: ab 10.000 in Tausend, sonst in Euro. Die Einheit steht über dem Diagramm, nicht im SVG
  // (dort kollidierte sie mit den Beschriftungen der Ereignisse)
  function euroAchse(ticks) {
    const gross = Math.max(...ticks.map(Math.abs)) >= 1e4, schritt = ticks.length > 1 ? Math.abs(ticks[1] - ticks[0]) : 1;
    return gross ? { fmt: v => (Math.abs(v) < 1e-9 ? 0 : v / 1e3).toLocaleString("de-DE", { maximumFractionDigits: 2 }), einheit: "in Tsd. €" }
      : { fmt: v => Math.round(v).toLocaleString("de-DE"), einheit: "in €" };
  }
  const pctAchse = v => (Math.abs(v) < 1e-9 ? 0 : v * 100).toLocaleString("de-DE", { maximumFractionDigits: 1 }) + " %";
  // Legende mit der echten Strichart (gestrichelt, Fläche, Dicke) statt voller Balken
  const legendeZeichen = r => r.balken ? `<i style="background:${r.farbe}"></i>`
    : `<svg class="leg" viewBox="0 0 20 10" aria-hidden="true">${r.flaeche ? `<rect x="0" y="5" width="20" height="5" fill="${r.farbe}" opacity=".22"/>` : ""}<line x1="1.5" y1="5" x2="18.5" y2="5" stroke="${r.farbe}" stroke-width="${Math.min(3, r.dick || 2)}"${r.strich ? ` stroke-dasharray="${r.strich === true ? "4 3" : r.strich}"` : ""}${r.deckkraft ? ` stroke-opacity="${r.deckkraft}"` : ""} stroke-linecap="round"/></svg>`;
  const legende = reihen => `<div class="legende">${reihen.filter(r => r.name).map(r => `<span>${legendeZeichen(r)}${r.name}</span>`).join("")}</div>`;
  // Über dem Diagramm: Einheit der Achse links, auf Touch rechts der Knopf zum Vergrößern (liegt so nicht auf den Linien)
  const chartHtml = (svg, einheit, reihen, opt) => `${einheit || (!opt.gross && !opt.breite && matchMedia("(pointer: coarse)").matches) ? `<div class="chart-oben"><span class="chart-einheit">${einheit || ""}</span></div>` : ""}<div class="chart-wrap">${svg}<div class="tip"></div></div>${legende(reihen)}`;

  // Groß ansehen: am PC per Klick auf die Fläche (Entscheidung des Betreibers 01.10.), auf Touch über einen eigenen Knopf,
  // weil dort ein Tipp den Wert zeigt (Tooltip)
  function vergroesserbar(ziel, zeichnen, titel) {
    const oeffnen = () => {
      const dlg = $("#grossDialog");
      dlg.querySelector("h2").textContent = titel || "";
      dlg.showModal();
      zeichnen(dlg.querySelector(".gross-chart"));
    };
    ziel.classList.add("zoombar");
    if (matchMedia("(pointer: coarse)").matches) {
      ziel.onclick = null; ziel.title = "";
      const b = el("button", { type: "button", className: "gross-knopf", title: "Groß anzeigen" }, "⤢");
      b.setAttribute("aria-label", `${titel || "Diagramm"} groß anzeigen`);
      b.addEventListener("click", ev => { ev.stopPropagation(); oeffnen(); });
      (ziel.querySelector(".chart-oben") || ziel.querySelector(".chart-wrap")).appendChild(b);
    } else {
      ziel.title = "Klicken zum Vergrößern";
      ziel.onclick = oeffnen;
    }
  }

  // Sichtbare Diagramme neu zeichnen, wenn sich ihre Breite deutlich ändert (Drehen, Fenster, Seitenleiste). Nicht über
  // tabZeigen: das würde die Eingaben in Prüfliste und Renovierung samt Fokus neu bauen
  let chartRO = null, chartRoT = 0;
  const chartZiele = new Set();
  function breiteBeobachten(ziel, W, zeichnen) {
    ziel._zeichnen = zeichnen; ziel._breite = W;
    if (!window.ResizeObserver) return;
    if (!chartRO) chartRO = new ResizeObserver(() => {
      clearTimeout(chartRoT);
      chartRoT = setTimeout(() => {
        for (const z of [...chartZiele]) {
          if (!z.isConnected) { chartRO.unobserve(z); chartZiele.delete(z); continue; }
          const w = z.clientWidth;
          if (w > 0 && Math.abs(Math.max(280, w) - z._breite) > 20) z._zeichnen();
        }
      }, 150);
    });
    if (!chartZiele.has(ziel)) { chartZiele.add(ziel); chartRO.observe(ziel); }
  }
  // Fertig zeichnen: Zoom, Tooltip, Neuzeichnen bei anderer Breite
  function chartFertig(ziel, W, opt, neu, titel) {
    if (opt.breite) return;
    if (!opt.gross) vergroesserbar(ziel, z => neu(z, { gross: true }), titel);
    breiteBeobachten(ziel, W, () => neu(ziel, {}));
  }

  // Beschriftung einer Marke rechts neben der Linie, am rechten Rand links davon (sonst läuft sie aus dem Bild)
  const markeText = (mx, y, m, f, rand) => { const links = mx + 3 + String(m.kurz).length * 7 > rand;
    return `<text x="${links ? mx - 3 : mx + 3}" y="${y}" text-anchor="${links ? "end" : "start"}" style="fill:${f}"><title>${esc(m.text)}</title>${esc(m.kurz)}</text>`; };

  function linienChart(ziel, reihen, xs, opt = {}) {
    const endpunkte = opt.endpunkte || [];
    const { W, H } = chartMass(ziel, opt, 260 / 640, 200), L = 54, R = endpunkte.length ? 64 : 12, T = 12, B = 26;
    const alle = reihen.flatMap(r => r.werte).filter(v => v != null && isFinite(v)).concat(opt.null ? [0] : [], endpunkte.map(p => p.wert));
    const s = skala(Math.min(...alle), Math.max(...alle));
    const euro = !opt.achse && !opt.prozent ? euroAchse(s.ticks) : null;
    const achse = opt.achse || (opt.prozent ? pctAchse : euro.fmt);
    const x = i => L + (W - L - R) * (xs.length === 1 ? 0.5 : i / (xs.length - 1));
    const y = v => T + (H - T - B) * (1 - (v - s.lo) / (s.hi - s.lo));
    let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opt.titel || "")}">`;
    for (const t of s.ticks) svg += `<line class="${Math.abs(t) < 1e-9 ? "null" : "gitter"}" x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${achse(t)}</text>`;
    for (const i of xMarken(xs.length, x, W - L - R)) svg += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${xs[i]}</text>`;
    for (const m of opt.marken || []) {
      const i = xs.indexOf(m.x); if (i < 0) continue;
      const f = m.farbe || "var(--leise)";
      svg += `<line x1="${x(i)}" x2="${x(i)}" y1="${T}" y2="${H - B}" stroke="${f}" stroke-dasharray="3 3" opacity=".6"><title>${esc(m.text)}</title></line>${markeText(x(i), T + 10, m, f, W - R)}`;
    }
    for (const r of reihen) {
      const pts = r.werte.map((v, i) => v == null || !isFinite(v) ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`).filter(Boolean).join(" ");
      if (r.flaeche) svg += `<polygon points="${x(0)},${y(Math.max(s.lo, 0))} ${pts} ${x(r.werte.length - 1)},${y(Math.max(s.lo, 0))}" fill="${r.farbe}" opacity=".10"/>`;
      svg += `<polyline points="${pts}" fill="none" stroke="${r.farbe}" stroke-width="${r.dick || 2}" ${r.strich ? `stroke-dasharray="${r.strich === true ? "5 4" : r.strich}"` : ""}${r.deckkraft ? ` stroke-opacity="${r.deckkraft}"` : ""} stroke-linejoin="round" stroke-linecap="round"/>`;
    }
    // Endpunkte mit Beschriftung rechts neben der letzten Spalte, Beschriftungen mit Mindestabstand
    const ex = x(xs.length - 1);
    let vorige = -Infinity;
    for (const p of endpunkte.slice().sort((a, b) => b.wert - a.wert)) {
      const py = y(p.wert), ly = Math.max(py + 4, vorige + 13);
      vorige = ly;
      svg += `<circle cx="${ex}" cy="${py.toFixed(1)}" r="4" fill="${p.farbe}" stroke="var(--flaeche)" stroke-width="1.5"><title>${esc(p.titel)}</title></circle><text x="${ex + 8}" y="${ly.toFixed(1)}" style="fill:${p.farbe}"><title>${esc(p.titel)}</title>${esc(p.text)}</text>`;
    }
    svg += `<line class="fadenkreuz" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="var(--leise)" stroke-dasharray="2 3" visibility="hidden"/>`;
    svg += `<rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" class="flaeche"/></svg>`;
    ziel.innerHTML = chartHtml(svg, opt.einheit || (euro && euro.einheit), reihen, opt);
    tooltip(ziel, xs, reihen, x, opt.xName || "Jahr", opt.format || (opt.prozent ? v => pct(v) : eur));
    chartFertig(ziel, W, opt, (z, o) => linienChart(z, reihen, xs, Object.assign({}, opt, o)), opt.titel);
  }

  function balkenChart(ziel, reihen, xs, opt = {}) {
    const { W, H } = chartMass(ziel, opt, 230 / 640, 190), L = 54, R = 12, T = 12, B = 26;
    const alle = reihen.flatMap(r => r.werte).concat([0]);
    const s = skala(Math.min(...alle), Math.max(...alle));
    const euro = euroAchse(s.ticks);
    const y = v => T + (H - T - B) * (1 - (v - s.lo) / (s.hi - s.lo));
    const breite = (W - L - R) / xs.length, n = reihen.length, bw = Math.max(2, breite * 0.8 / n);
    const x = i => L + breite * (i + 0.5);
    let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opt.titel || "")}">`;
    for (const t of s.ticks) svg += `<line class="${t === 0 ? "null" : "gitter"}" x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${euro.fmt(t)}</text>`;
    for (const i of xMarken(xs.length, x, W - L - R)) svg += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${xs[i]}</text>`;
    reihen.forEach((r, k) => r.werte.forEach((v, i) => {
      const x0 = x(i) - (bw * n) / 2 + k * bw, y0 = y(Math.max(0, v)), h = Math.abs(y(v) - y(0));
      svg += `<rect x="${x0.toFixed(1)}" y="${y0.toFixed(1)}" width="${Math.max(1, bw - 1).toFixed(1)}" height="${Math.max(0.5, h).toFixed(1)}" rx="1.5" fill="${r.farbe}"/>`;
    }));
    // Marken zwischen dem Vorjahr und dem Jahr, ab dem sie gelten
    for (const m of opt.marken || []) {
      const i = xs.indexOf(m.x); if (i < 0) continue;
      const mx = x(i) - breite / 2, f = m.farbe || "var(--leise)";
      svg += `<line x1="${mx}" x2="${mx}" y1="${T}" y2="${H - B}" stroke="${f}" stroke-dasharray="3 3" opacity=".6"><title>${esc(m.text)}</title></line>${markeText(mx, T + 10, m, f, W - R)}`;
    }
    svg += `<line class="fadenkreuz" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="var(--leise)" stroke-dasharray="2 3" visibility="hidden"/>`;
    svg += `<rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" class="flaeche"/></svg>`;
    ziel.innerHTML = chartHtml(svg, euro.einheit, reihen.map(r => Object.assign({ balken: true }, r)), opt);
    tooltip(ziel, xs, reihen, x, "Jahr", eur);
    chartFertig(ziel, W, opt, (z, o) => balkenChart(z, reihen, xs, Object.assign({}, opt, o)), opt.titel);
  }

  // Diagramm über die Zeit (x als Kommazahl-Jahr), Linien mit Lücken bei null. Für die Eigenkapitalrendite
  function zeitChart(ziel, reihen, x0, x1, opt = {}) {
    const { W, H } = chartMass(ziel, opt, 280 / 640, 220), L = 54, R = 12, B = 26;
    // Beschriftungen der Ereignisse in Zeilen staffeln, damit sie sich nicht überlappen (12 px Schrift ≈ 7 px je Zeichen)
    const Xo = x => L + (W - L - R) * (x - x0) / Math.max(1e-9, x1 - x0);
    const zeilenEnde = [];
    // tick: nur kurzer Strich an der x-Achse (z. B. §558-Erhöhungen), ohne Beschriftung über den Daten
    const ticks = (opt.marken || []).filter(m => m.tick && m.x >= x0 && m.x <= x1);
    const marken = (opt.marken || []).filter(m => !m.tick && m.x >= x0 && m.x <= x1).sort((a, b) => a.x - b.x).map(m => {
      const px = Xo(m.x), breite = String(m.kurz).length * 7 + 8;
      let z = zeilenEnde.findIndex(e => e < px);
      if (z < 0) { z = zeilenEnde.length; zeilenEnde.push(0); }
      zeilenEnde[z] = px + breite;
      return Object.assign({}, m, { zeile: z });
    });
    const T = 10 + Math.max(1, zeilenEnde.length) * 13;
    const euro = opt.achse === "euro";
    const pr = opt.format || pctAchse;
    const alle = reihen.flatMap(r => r.punkte.map(p => p.y)).filter(v => v != null && isFinite(v)).concat(opt.ohneNull ? [] : [0]);
    const s = skala(Math.min(...alle), Math.max(...alle));
    if (opt.untergrenze != null && s.lo < opt.untergrenze) { s.lo = opt.untergrenze; s.ticks = s.ticks.filter(t => t >= s.lo - 1e-9); }
    const ea = euro ? euroAchse(s.ticks) : null;
    const achse = euro ? ea.fmt : opt.achse || pr;
    const X = Xo;
    const y = v => T + (H - T - B) * (1 - (v - s.lo) / (s.hi - s.lo));
    let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opt.titel || "")}">`;
    for (const t of s.ticks) svg += `<line class="${Math.abs(t) < 1e-9 ? "null" : "gitter"}" x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${achse(t)}</text>`;
    const jahre = []; for (let j = Math.ceil(x0); j <= x1; j++) jahre.push(j);
    for (const i of xMarken(jahre.length, i => X(jahre[i]), W - L - R)) { const j = jahre[i]; svg += `<line class="gitter" x1="${X(j)}" x2="${X(j)}" y1="${H - B}" y2="${H - B + 4}"/><text x="${X(j)}" y="${H - 6}" text-anchor="middle">${j}</text>`; }
    for (const m of marken) {
      svg += `<line x1="${X(m.x)}" x2="${X(m.x)}" y1="${T - 13 * (zeilenEnde.length - m.zeile) + 4}" y2="${H - B}" stroke="${m.farbe || "var(--leise)"}" stroke-dasharray="3 3" opacity=".7"><title>${esc(m.text)}</title></line>${markeText(X(m.x), T - 13 * (zeilenEnde.length - m.zeile - 1) - 5, m, m.farbe || "var(--leise)", W - R)}`;
    }
    for (const m of ticks) svg += `<line x1="${X(m.x)}" x2="${X(m.x)}" y1="${H - B - 7}" y2="${H - B}" stroke="${m.farbe || "var(--leise)"}" stroke-width="2"><title>${esc(m.text)}</title></line>`;
    for (const r of reihen) {
      let seg = [];
      const zeichnen = () => { if (seg.length) svg += `<polyline points="${seg.join(" ")}" fill="none" stroke="${r.farbe}" stroke-width="${r.dick || 2}" ${r.strich ? 'stroke-dasharray="5 4"' : ""} stroke-linejoin="round" stroke-linecap="round"/>`; seg = []; };
      for (const p of r.punkte) { if (p.y == null || !isFinite(p.y)) zeichnen(); else seg.push(`${X(p.x).toFixed(1)},${y(p.y).toFixed(1)}`); }
      zeichnen();
    }
    svg += `<line class="fadenkreuz" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="var(--leise)" stroke-dasharray="2 3" visibility="hidden"/>`;
    svg += `<rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" class="flaeche"/></svg>`;
    ziel.innerHTML = chartHtml(svg, ea && ea.einheit, reihen, opt);
    const el2 = ziel.querySelector("svg"), tip = ziel.querySelector(".tip"), linie = el2.querySelector(".fadenkreuz");
    tipAnbinden(el2, tip, linie, ev => {
      const b = el2.getBoundingClientRect(), fx = (ev.clientX - b.left) / b.width * W;
      const xw = x0 + (fx - L) / (W - L - R) * (x1 - x0);
      const zeilen = [];
      for (const r of reihen.filter(r => r.name)) {
        let best = null;
        for (const p of r.punkte) if (p.y != null && (!best || Math.abs(p.x - xw) < Math.abs(best.x - xw))) best = p;
        if (best && Math.abs(best.x - xw) <= (r.fang || 0.6)) zeilen.push(`<div><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${r.farbe};margin-right:5px"></i>${r.name}: <span class="zahl">${best.anzeige != null ? best.anzeige : pr(best.y)}</span>${best.extra ? ` <span class="leise">${best.extra}</span>` : ""}</div>`);
      }
      linie.setAttribute("x1", fx); linie.setAttribute("x2", fx); linie.setAttribute("visibility", "visible");
      tip.innerHTML = `<b>${opt.kopf ? opt.kopf(xw) : xw.toFixed(1)}</b>` + zeilen.join("");
      return fx / W * b.width;
    });
    chartFertig(ziel, W, opt, (z, o) => zeitChart(z, reihen, x0, x1, Object.assign({}, opt, o)), opt.titel);
  }

  // Tooltip mit Maus und Finger: Maus folgt, ein Tipp (oder waagrechtes Ziehen) zeigt den Wert und bleibt stehen,
  // bis woanders hingetippt wird. Senkrecht wischen scrollt weiter die Seite (touch-action: pan-y in app.css)
  function tipAnbinden(svg, tip, linie, inhalt) {
    const fl = svg.querySelector(".flaeche");
    let finger = false;
    const zeigen = ev => {
      const px = inhalt(ev), b = svg.getBoundingClientRect();
      tip.style.display = "block";
      const tw = tip.offsetWidth, l = px + 12 + tw > b.width ? px - 12 - tw : px + 12;   // rechts kein Platz: links vom Zeiger
      tip.style.left = Math.max(0, Math.min(l, b.width - tw)) + "px";
      tip.style.top = "8px";
    };
    fl.addEventListener("pointerdown", ev => { finger = ev.pointerType !== "mouse"; if (finger) zeigen(ev); });
    fl.addEventListener("pointermove", ev => { if (ev.pointerType === "mouse" || finger) zeigen(ev); });
    fl.addEventListener("pointerup", () => { finger = false; });
    fl.addEventListener("pointercancel", () => { finger = false; svg._tipWeg(); });   // senkrecht gewischt: das war Scrollen
    fl.addEventListener("pointerleave", ev => { if (ev.pointerType === "mouse") { tip.style.display = "none"; linie.setAttribute("visibility", "hidden"); } });
    svg._tipWeg = () => { tip.style.display = "none"; linie.setAttribute("visibility", "hidden"); };
  }
  document.addEventListener("pointerdown", ev => {
    document.querySelectorAll(".chart-wrap").forEach(w => { if (!w.contains(ev.target)) w.querySelector("svg")?._tipWeg?.(); });
  });

  function tooltip(ziel, xs, reihen, x, xName, fmt = eur) {
    const svg = ziel.querySelector("svg"), tip = ziel.querySelector(".tip"), linie = svg.querySelector(".fadenkreuz");
    const W = svg.viewBox.baseVal.width;
    tipAnbinden(svg, tip, linie, ev => {
      const b = svg.getBoundingClientRect(), fx = (ev.clientX - b.left) / b.width * W;
      let best = 0, d = Infinity;
      xs.forEach((_, i) => { const dd = Math.abs(x(i) - fx); if (dd < d) { d = dd; best = i; } });
      linie.setAttribute("x1", x(best)); linie.setAttribute("x2", x(best)); linie.setAttribute("visibility", "visible");
      tip.innerHTML = `<b>${xName} ${xs[best]}</b>` + reihen.map(r => `<div><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${r.farbe};margin-right:5px"></i>${r.name}: <span class="zahl">${fmt(r.werte[best])}</span></div>`).join("");
      return x(best) / W * b.width;
    });
  }

  // ---------- Anzeige ----------
  // ETF mit denselben Zahlungen als Rendite nach Abgeltungsteuer, also im selben Maßstab wie die IRR des Objekts.
  // Gleiche Zahlungsreihe, nur der letzte Fluss bekommt statt des Verkaufserlöses das ETF-Depot nach Steuer.
  // Mit r.etf.brutto als Endwert kommt genau die eingestellte ETF-Rendite heraus (Gegenprobe)
  function etfIrrNachSteuer(r, endwert = r.etf.netto) {
    const f = r.flows.slice(), n = f.length - 1;
    f[n] = f[n] - r.nettoVerkauf + endwert;
    const zeiten = f.map((_, i) => i);
    zeiten[n] = r.endIdx / 12;
    return I.irr(f, zeiten);
  }
  // Steuersatz auf ETF-Gewinne: Abgeltungsteuer + Soli (+ KiSt), davon 70 % steuerpflichtig (Teilfreistellung), wie in rechner.js
  const etfSteuerAnteil = e => { const k = (e.kirche || 0) / 100; return 0.7 * 0.25 / (1 + 0.25 * k) * (1 + 0.055 + k); };
  // Für Anzeigen: ETF nach Steuer. Gibt es keine IRR (z. B. ohne Eigenkapital), ist der Wert nur ohne ETF-Steuer exakt bekannt
  // (dann genau die eingestellte Rendite), sonst null = nicht anzeigen
  const etfNachSteuer = r => r.etfIrr ?? (r.etf.steuer > 0 ? null : r.e.etfRendite / 100);
  // ETF mit denselben Zahlungen bei Verkauf in einem beliebigen Monat v (Eintrag aus I.verkaufVerlauf), Depot wie in rechner.js:
  // Eigenkapital rein, jedes Jahr der Cashflow raus bzw. die Zuzahlung rein, am Ende Abgeltungsteuer auf den Gewinn.
  // Liefert irr und gesamt im selben Maßstab wie v.irr und v.gesamt des Objekts. Am Ende der Haltedauer gilt netto = r.etf.netto
  function etfBeiVerkauf(v, ek, e) {
    const rate = e.etfRendite / 100, f = v.flows, n = f.length - 1;
    let depot = ek, eingezahlt = ek;
    for (let t = 1; t < n; t++) { depot = depot * (1 + rate) - f[t]; eingezahlt -= f[t]; }
    depot = depot * Math.pow(1 + rate, v.frac) - v.cfTeil;
    eingezahlt -= v.cfTeil;
    const netto = depot - Math.max(0, depot - eingezahlt) * etfSteuerAnteil(e);
    const g = f.slice();
    g[n] = v.cfTeil + netto;
    const rein = g.reduce((a, x) => a + Math.max(0, -x), 0), raus = g.reduce((a, x) => a + Math.max(0, x), 0);
    return { irr: I.irr(g, v.zeiten), gesamt: rein > 0 ? (raus - rein) / rein : null, netto };
  }

  // Live-Rechnung in zwei Teilen (Paket 2 der UI-Analyse): Beim Tippen (bald = true) läuft der schnelle Teil einmal pro Bild
  // (Rechnen, Formular, Urteil, Kurzleiste, Kacheln), der langsame 250 ms nach der letzten Eingabe (Break-even mit bis zu
  // 52 Läufen und der aktive Tab, im Überblick mit verkaufVerlauf je Szenario). Zwischenwerte wie „2“ und „24“ beim Tippen
  // von 245000 werden so nicht komplett gezeichnet. Ohne bald (Auswahl, Öffnen, Knöpfe) läuft beides sofort
  let schnellRaf = 0, langsamT = 0;
  function rechnenUndZeigen(bald) {
    if (bald) {
      if (!schnellRaf) schnellRaf = requestAnimationFrame(schnellTeil);
      clearTimeout(langsamT);
      langsamT = setTimeout(() => langsamTeil(true, true), 250);
      return;
    }
    schnellTeil();
    langsamTeil();
  }
  function schnellTeil() {
    cancelAnimationFrame(schnellRaf); schnellRaf = 0;
    if (!aktuell) return;
    const r = I.rechnen(aktuell.eingaben);
    r.etfIrr = etfIrrNachSteuer(r);
    ergebnis = r;
    // Summen der Mieterliste zurückschreiben, damit sie beim Entfernen der Liste stehen bleiben
    if (r.einheiten.length) { aktuell.eingaben.kaltmiete = r.e.kaltmiete; aktuell.eingaben.wohnflaeche = r.e.wohnflaeche; }
    const tabEinheiten = $('.tabs button[data-tab="einheiten"]');
    tabEinheiten.hidden = !r.einheiten.length;
    if (!r.einheiten.length && aktiverTab === "einheiten") aktiverTab = "ueberblick";
    formularAktualisieren(r);
    szenarioWahlZeigen(aktuell.eingaben);
    kurzleisteZeigen(r, urteilZeigen(r));
    kachelnZeigen(r);
    begriffeIn(document.querySelectorAll("#urteil .gross > span, #kacheln .t"), true);
  }
  // Umschalter im Kopf: aktives Szenario, nur wenn es welche gibt
  function szenarioWahlZeigen(e) {
    const w = $("#szenarioWahl"), sz = e.szenarien || [];
    w.hidden = !sz.length;
    const html = sz.length ? `<option value="-1">Wie gehabt</option>` + sz.map((s, i) => `<option value="${i}">${esc(s.name)}</option>`).join("") : "";
    if (w.dataset.html !== html) { w.innerHTML = html; w.dataset.html = html; }
    w.value = String(e.szenario ?? -1);
  }
  // stueckweise (aus dem Timer): Break-even und Tab als zwei Aufgaben, damit eine Taste dazwischen nicht wartet
  function langsamTeil(mitTab = true, stueckweise = false) {
    clearTimeout(langsamT); langsamT = 0;
    if (schnellRaf) schnellTeil();
    if (!ergebnis) return;
    breakEvenZeigen(ergebnis);
    if (!mitTab) return;
    if (stueckweise) langsamT = setTimeout(() => { langsamT = 0; tabZeigen(aktiverTab); }, 0);
    else tabZeigen(aktiverTab);
  }
  // Ausstehendes sofort erledigen: vor Export, Chat und Tabwechsel (mitTab = false: der neue Tab wird gleich ohnehin gezeichnet)
  function nachziehen(mitTab = true) { if (schnellRaf || langsamT) langsamTeil(mitTab); }
  // Beim Verlassen eines Feldes: nur den schnellen Teil. Den Tab nicht zwischen mousedown und click neu bauen, sonst trifft der
  // Klick (Szenario-Zeile, Sortierknopf, Prüfliste) ein Element, das es nicht mehr gibt. Der Tab kommt mit dem Timer
  function schnellNachziehen() { if (schnellRaf) schnellTeil(); }

  // Teure Läufe merken, solange sich die Eingaben nicht ändern (Tabwechsel, Umschalter, Szenario-Chips)
  const merker = new Map();
  const OHNE_RECHNUNG = new Set(["dd", "ddEigene", "renovierungen", "notiz", "pruefen", "anzeige", "exposeZitatQuelle", "kaeufer", "name", "adresse",
    "grundstueck", "vergleichspreisQm", "marktFaktor", ...EXPOSE_TEXTE]);
  function gemerkt(art, e, fn) {
    const k = art + JSON.stringify(e, function (s, v) { return this === e && OHNE_RECHNUNG.has(s) ? undefined : v; });
    if (merker.has(k)) return merker.get(k);
    const v = fn();
    if (merker.size > 80) merker.delete(merker.keys().next().value);
    merker.set(k, v);
    return v;
  }

  // Urteil als Ampel und Überschrift (auch für die Kurzleiste und den Vergleich aller Objekte)
  function urteilBewerten(r) {
    const e = r.e, ohneWert = I.ohneWertsteigerung(e), faktor = e.bewertung === "faktor";
    const basis = r.ekEinsatz + r.zuzahlungen;
    const rel = basis > 0 ? r.vorsprung / basis : 0;
    let klasse, titel;
    if (r.zuwachs < 0) { klasse = "schlecht"; titel = "Verlustgeschäft: Du bekommst weniger raus, als du reinsteckst."; }
    else if (rel < -0.05) { klasse = "schlecht"; titel = `Ein ETF wäre besser: ${eur(-r.vorsprung)} mehr bei denselben Zahlungen.`; }
    else if (rel < 0.10) { klasse = "mittel"; titel = r.vorsprung >= 0 ? "Knapp besser als ein ETF. Das Risiko ist höher, der Abstand klein." : "Ungefähr so gut wie ein ETF, nur mit mehr Arbeit und Risiko."; }
    else if (ohneWert.zuwachs < 0) { klasse = "mittel"; titel = `Schlägt den ETF um ${eur(r.vorsprung)}, aber nur dank Wertsteigerung.`; }
    else if (r.zuwachs > 0 && (r.zuwachs - ohneWert.zuwachs) / r.zuwachs > 0.75) { klasse = "mittel"; titel = `Schlägt den ETF um ${eur(r.vorsprung)}, lebt aber fast nur von der Wertsteigerung.`; }
    else { klasse = "gut"; titel = `Schlägt den ETF um ${eur(r.vorsprung)}, und trägt sich auch ${faktor ? "bei Verkauf zum Kaufpreis" : "ohne Wertsteigerung"}.`; }
    return { klasse, titel, ohneWert };
  }

  function urteilZeigen(r) {
    const e = r.e, faktor = e.bewertung === "faktor";
    const { klasse, titel, ohneWert } = urteilBewerten(r);

    const teile = [];
    teile.push(`Du setzt <b>${eur(r.ekEinsatz)}</b> Eigenkapital ein und zahlst über ${e.jahre} Jahre insgesamt <b>${eur(r.zuzahlungen)}</b> aus eigener Tasche zu` +
      (r.kz.maxZuzahlungMonat > 0 ? ` (laufend bis zu ${eur(r.kz.maxZuzahlungMonat)} im Monat)` : "") + "." +
      (r.investEigen > 0 ? ` Darin stecken Investitionen von <b>${eur(r.investEigen)}</b>, die im selben Jahr zum Teil durch Miete und Steuerersparnis gedeckt sind.` : ""));
    teile.push(`Nach Verkauf, Schulden und Steuern bleiben <b>${eur(r.nettoVerkauf)}</b>. Derselbe Geldfluss in einem ETF mit ${alsText(e.etfRendite)}&nbsp;% vor Steuer hätte nach Abgeltungsteuer <b>${eur(r.etf.netto)}</b> ergeben${etfNachSteuer(r) != null ? `, das sind ${pct(etfNachSteuer(r))} pro Jahr` : ""}.`);
    const anteilWert = r.zuwachs > 0 ? (r.zuwachs - ohneWert.zuwachs) / r.zuwachs : null;
    if (ohneWert.zuwachs < 0) teile.push(faktor ? `<b>Bei Verkauf zum Kaufpreis wäre es ein Minus von ${eur(-ohneWert.zuwachs)}.</b> Das Ergebnis hängt daran, dass die Mieterhöhungen gelingen und ein Käufer den Faktor ${alsText(Math.round(r.vFaktor * 10) / 10)} zahlt.`
      : `<b>Ohne Wertsteigerung wäre es ein Minus von ${eur(-ohneWert.zuwachs)}.</b> Das Ergebnis steht und fällt mit der Annahme von ${String(e.wertsteigerung).replace(".", ",")} % pro Jahr.`);
    else if (anteilWert != null && anteilWert > 0.6) teile.push(`${pct(anteilWert, 0)} des Gewinns kommen allein aus ${faktor ? "dem höheren Verkaufspreis (Faktor × gestiegene Miete)" : "der angenommenen Wertsteigerung"}.`);

    // Basis-Zeile: worauf das Urteil steht, nur was zutrifft. Steht HINTER dem Absatz, weil auswertungPdf „#urteil p“ liest
    const basisTeile = [];
    const sz = e.szenario >= 0 && e.szenarien[e.szenario];
    if (sz) basisTeile.push(`<span class="basis-sz">Gerechnet mit Szenario „${esc(sz.name)}“ <button type="button" data-basis="sz">vergleichen</button><button type="button" data-basis="ohne">ohne rechnen</button></span>`);
    const warn = r.hinweise.filter(h => h[0] === "warn").length;
    if (warn) basisTeile.push(`<button type="button" class="warn" data-basis="hinweise">⚠ ${warn} ${warn === 1 ? "Warnung" : "Warnungen"}</button>`);
    const probleme = aktuell && !einfach() ? ddAlle(aktuell.eingaben).filter(p => p.s === "problem").length : 0;
    if (probleme) basisTeile.push(`<button type="button" class="schlecht" data-basis="dd">${probleme} ${probleme === 1 ? "Problem" : "Probleme"} in der Prüfliste</button>`);
    const profiK = einfach() ? new Set(ABSCHNITTE.flatMap(a => (a.felder || []).filter(fd => a.profi || fd.profi).map(fd => fd.k))) : null;
    const ungeprueft = aktuell ? (aktuell.eingaben.pruefen || []).filter(k => !profiK || !profiK.has(k)).length : 0;
    if (ungeprueft) basisTeile.push(`<button type="button" class="warn" data-basis="pruefen">${ungeprueft} ${ungeprueft === 1 ? "Wert" : "Werte"} noch nicht geprüft</button>`);
    if (ich && profilSteuer().zve == null) basisTeile.push(`<button type="button" data-basis="zve">Gerechnet mit Standard-Einkommen ${eur(I.STANDARD.zve)} · eintragen</button>`);

    // Hauptzahl ist das Paar „Immobilie gegen ETF“, beide als IRR nach Steuer (Entscheidung des Betreibers 18.10.2026)
    const etfS = etfNachSteuer(r);
    $("#urteil").className = "urteil " + klasse;
    $("#urteil").innerHTML = `<div><h1>${titel}</h1><p>${teile.join(" ")}</p>${basisTeile.length ? `<div class="urteil-basis">${basisTeile.join("")}</div>` : ""}</div>
      <div class="gross"><div class="zahlen"><div><b class="${r.rendite != null && r.rendite < 0 ? "schlecht" : ""}">${r.rendite == null ? "–" : pct(r.rendite)}</b><span>Immobilie</span></div>
        ${etfS != null ? `<i>gegen</i><div class="etf"><b>${pct(etfS)}</b><span>ETF, gleiche Zahlungen</span></div>` : ""}</div>
        <span class="erkl">Rendite aufs Eigenkapital pro Jahr, ${etfS != null ? "beide " : ""}nach Steuern (IRR)</span></div>`;
    return klasse;
  }

  // ---------- Kurzleiste am Handy (unter 980 px, Paket 2): Ampel, Rendite, Änderung, Cashflow, Abstand zum ETF ----------
  // Klebt oben (unten läge sie beim Tippen unter der Android-Tastatur, dort sitzen schon Toast, Führung und Chat).
  // Ein Tipp springt zum Urteil, im Ergebnisbereich zurück zum zuletzt bearbeiteten Feld (ohne Fokus, keine Tastatur)
  const kurz = { basis: null, basisObjekt: null, imErgebnis: false, feld: null, feldId: "", abschnitt: "", name: "" };
  function kurzleisteZeigen(r, klasse) {
    const k = r.kz, cf = k.szJahr ? k.cfNachMonatSz : k.cfNachMonat1;
    $("#kurzleiste").className = "kurzleiste" + (fremd() ? " fremd" : "");
    $("#kurzAmpel").className = "ampel " + klasse;
    $("#kurzAmpel").title = { gut: "Urteil: gut", mittel: "Urteil: mittel", schlecht: "Urteil: schlecht" }[klasse];
    $("#kurzIrr").textContent = r.rendite == null ? "–" : pct(r.rendite);
    $("#kurzIrr").classList.toggle("schlecht", r.rendite != null && r.rendite < 0);
    $("#kurzText").innerHTML = `<span>${eur(cf)}/Monat</span><span>${vz(Math.round(r.vorsprung / 100) * 100)} vs. ETF</span>`;
    // Änderung gegenüber dem Stand, bevor das Feld angefasst wurde (in Prozentpunkten)
    if (kurz.basisObjekt !== aktuell.id) { kurz.basisObjekt = aktuell.id; kurz.basis = r.rendite; }
    const d = r.rendite != null && kurz.basis != null ? (r.rendite - kurz.basis) * 100 : 0;
    const delta = $("#kurzDelta");
    delta.hidden = Math.abs(d) < 0.05;
    delta.textContent = (d > 0 ? "+" : "−") + Math.abs(d).toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    delta.className = "kurz-delta " + (d > 0 ? "gut" : "schlecht");
    kurzZielZeigen();
  }
  // Kein Objekt offen (z. B. Fremdansicht ohne Objekte): keine alten Zahlen stehen lassen
  function kurzleisteLeer() {
    $("#kurzleiste").className = "kurzleiste" + (fremd() ? " fremd" : "");
    $("#kurzAmpel").className = "ampel";
    $("#kurzIrr").textContent = "–";
    $("#kurzText").innerHTML = `<span>kein Objekt offen</span>`;
    $("#kurzDelta").hidden = true;
    kurz.basisObjekt = null;
  }
  function kurzZielZeigen() {
    const ziel = $("#kurzZiel"), knopf = $("#kurzSprung");
    if (kurz.imErgebnis) {
      const name = kurz.name;
      ziel.textContent = "↑";
      $("#kurzZurueck").textContent = name ? `zurück zu ${name}` : "zurück zu den Eingaben";
      knopf.setAttribute("aria-label", name ? `Zurück zum Feld ${name}` : "Zurück zu den Eingaben");
    } else {
      ziel.textContent = "↓";
      knopf.setAttribute("aria-label", "Zum Ergebnis springen");
    }
    $("#kurzleiste").classList.toggle("im-ergebnis", kurz.imErgebnis);
  }
  // Beschriftung eines Feldes: Label im Formular, Titel im Mini-Raster, sonst der Abschnitt
  function feldName(f) {
    const sp = f.closest(".mini")?.querySelector(":scope > span");
    const spText = sp ? [...sp.childNodes].filter(n => !(n.classList && n.classList.contains("info"))).map(n => n.textContent).join("") : "";
    const t = (f.closest(".feld")?.querySelector("label")?.textContent || spText || f.closest("details")?.dataset.titel || "").trim();
    return t.length > 22 ? t.slice(0, 21) + "…" : t;
  }
  function kurzleisteEinrichten() {
    const eingaben = $("#eingaben");
    eingaben.addEventListener("focusin", ev => {
      if (!ev.target.matches("input, select, textarea")) return;
      kurz.feld = ev.target; kurz.feldId = ev.target.id || ""; kurz.name = feldName(ev.target);
      kurz.abschnitt = ev.target.closest("details.abschnitt")?.dataset.titel || "";
      kurz.basis = ergebnis ? ergebnis.rendite : null;   // neue Änderung beginnt: Δ ab hier
      if (ergebnis) $("#kurzDelta").hidden = true;
    });
    $("#kurzSprung").addEventListener("click", () => {
      if (!kurz.imErgebnis) { nachziehen(); $("#urteil").scrollIntoView({ block: "start", behavior: bewegung() }); return; }
      // Feld nach formularBauen ersetzt: per id wiederfinden, sonst den Abschnitt
      let f = kurz.feld && kurz.feld.isConnected ? kurz.feld : (kurz.feldId && document.getElementById(kurz.feldId))
        || (kurz.abschnitt && eingaben.querySelector(`details[data-titel="${CSS.escape(kurz.abschnitt)}"]`)) || null;
      // Feld in einem zugeklappten Abschnitt (auch unter „Erweitert“): zur Überschrift des äußersten zugeklappten
      if (f && !f.getClientRects().length) {
        let zu = null;
        for (let d = f.closest("details"); d; d = d.parentElement.closest("details")) if (!d.open) zu = d;
        f = zu ? zu.querySelector(":scope > summary") : null;
      }
      (f || eingaben).scrollIntoView({ block: f ? "center" : "start", behavior: bewegung() });
    });
    // Im Ergebnis ist man, sobald der Ergebnisbereich die obere Bildschirmhälfte erreicht
    // Ab 720 px (Tablet-Stufe) steht das Ergebnis neben den Eingaben und schneidet die Hälfte immer: dort nie „im Ergebnis“
    const breit = matchMedia("(min-width: 720px)");
    let schneidet = false;
    const setzen = () => { kurz.imErgebnis = schneidet && !breit.matches; kurzZielZeigen(); };
    new IntersectionObserver(eintraege => {
      for (const x of eintraege) schneidet = x.isIntersecting;
      setzen();
    }, { rootMargin: "0px 0px -50% 0px" }).observe($(".ergebnis"));
    breit.addEventListener("change", setzen);
    $("#kurzChat").addEventListener("click", () => $("#chatKnopf").click());
  }
  const bewegung = () => matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";

  // Klicks in der Basis-Zeile des Urteils (einmal am Container, das Urteil wird bei jeder Eingabe neu geschrieben)
  function urteilBasisKlick(ev) {
    const b = ev.target.closest("[data-basis]");
    if (!b || !aktuell) return;
    const zuTabs = name => { tabZeigen(name); $(".tabs").scrollIntoView({ behavior: "smooth", block: "start" }); };
    const e = aktuell.eingaben;
    switch (b.dataset.basis) {
      case "sz": zuTabs("szenarien"); break;
      case "ohne": {
        const war = e.szenario;
        e.szenario = -1; geaendert(true);
        rueckgaengig("Gerechnet wird jetzt wie gehabt, ohne Szenario.", () => { e.szenario = war; });
        break;
      }
      case "hinweise": tabZeigen("ueberblick"); $("#hinweise").scrollIntoView({ behavior: "smooth", block: "center" }); break;
      case "dd": if (einfach()) { toast("Die Prüfliste gibt es mit „Alle Werkzeuge zeigen“ im ⋯-Menü."); break; } zuTabs("dd"); break;
      case "zve": profilOeffnen("zve"); break;
      case "pruefen": {
        const f = $("#eingaben .feld.pruefen") || $("#eingaben .marke-pruefen:not([hidden])");
        if (!f) return;
        for (let d = f.closest("details"); d; d = d.parentElement.closest("details")) d.open = true;
        const zu = f.closest(".mehr-felder");
        if (zu && zu.hidden) zu.hidden = false;
        f.scrollIntoView({ behavior: "smooth", block: "center" });
        break;
      }
    }
  }

  // ---------- Kennzahlen-Kacheln ----------
  // Ein Datenarray für Bildschirm und PDF: Hauptreihe mit 4 Kacheln, darunter leiser „Mehr Kennzahlen“.
  // Statusfarben (c) nur, wo die Zahl eine Bewertung ist. Kachel: { k, t, w, u, c, etikett: [Text, Klasse], titel, veraltet }
  const z1d = v => v.toLocaleString("de-DE", { maximumFractionDigits: 1 });
  function kachelDaten(r, sofort) {
    const k = r.kz, e = r.e, N = e.jahre;
    // statt „nach Szenario“ der (gekürzte) Name, damit man sieht, welches
    const szName = e.szenario >= 0 && e.szenarien[e.szenario] ? e.szenarien[e.szenario].name : "Szenario";
    const nachSz = `nach „${esc(szName.length > 26 ? szName.slice(0, 24).trim() + "…" : szName)}“`;
    const basis = r.ekEinsatz + r.zuzahlungen, rel = basis > 0 ? r.vorsprung / basis : 0;
    const cf = k.szJahr
      ? { t: `Cashflow pro Monat ${k.szJahr}`, w: eur(k.cfNachMonatSz), u: `${nachSz} · vor Steuer ${eur(k.cfVorMonatSz)} · Monat 1: ${eur(k.cfNachMonat1)}`, c: k.cfNachMonatSz < 0 ? "schlecht" : "gut" }
      : { t: "Cashflow pro Monat", w: eur(k.cfNachMonat1), u: `im ersten Monat, nach Steuer · vor Steuer ${eur(k.cfVorMonat1)}`, c: k.cfNachMonat1 < 0 ? "schlecht" : "gut" };
    const etf = { t: "Vorsprung vor dem ETF", w: vz(r.vorsprung), c: r.zuwachs < 0 || rel < -0.05 ? "schlecht" : rel < 0.10 ? "mittel" : "gut",
      u: `nach ${N} Jahren, beide nach Steuer${basis > 0 ? ` · ${rel < 0 ? "−" : "+"}${pct(Math.abs(rel), 0)} aufs eingesetzte Geld` : ""}` };
    const f = k.szJahr ? k.faktorSz : k.faktor;
    const faktor = { t: "Kaufpreisfaktor", w: f ? z1d(f) : "–", etikett: f > 28 ? ["teuer", "schlecht"] : f > 0 && f < 20 ? ["günstig", "gut"] : null,
      u: k.szJahr ? `${nachSz} (${eur(k.mieteSz)}/M, ${pct(k.bruttoSz)} brutto) · Ist ${k.faktor ? z1d(k.faktor) : "–"}`
        : `Bruttorendite ${pct(k.bruttorendite)}${k.faktorSoll && Math.abs(k.faktorSoll - k.faktor) > 0.05 ? ` · voll vermietet ${z1d(k.faktorSoll)}` : ""}` };
    const d = k.szJahr ? k.dscrSz : k.dscr;
    const dscr = { t: "Kapitaldienstdeckung", w: d ? d.toLocaleString("de-DE", { maximumFractionDigits: 2 }) : "–", c: !d ? "" : d < 1 ? "schlecht" : d < 1.2 ? "mittel" : "gut",
      u: `Banken wollen meist ≥ 1,2${k.szJahr ? ` · ${k.szJahr}, ${nachSz}` : ""}`, titel: "Reinertrag (Miete minus nicht umlagefähige Kosten) geteilt durch Zins und Tilgung" };
    const steuer = -r.summeSteuer;
    const steuerK = { t: "Steuereffekt", w: vz(steuer), u: `${steuer >= 0 ? "Ersparnis" : "Mehrsteuer"} in ${N} Jahren · Grenzsatz ${pct(k.grenzsteuersatz)}` };
    // Break-even rechnet bis zu 52 Läufe: beim Tippen der verzögerte Teil (breakEvenZeigen), bis dahin der letzte Wert gedimmt
    const be = sofort ? beKachel(r, gemerkt("be", e, () => I.breakEvenWert(e)))
      : beZuletzt && beZuletzt.id === (aktuell && aktuell.id) ? Object.assign({}, beZuletzt.kachel, { veraltet: true })
      : { k: "be", t: e.bewertung === "faktor" ? "Break-even Faktor" : "Break-even Wert", w: "…", u: "wird gerechnet", veraltet: true };
    const cfAb = { t: "Cashflow positiv ab", w: k.cfPositivAb ? String(e.startjahr + k.cfPositivAb - 1) : "nie",
      u: k.cfPositivAb ? `${k.cfPositivAb}. Jahr, nach Steuern, ohne einmalige Investitionen` : `nicht in ${N} Jahren, nach Steuern` };
    const zuwachs = { t: "Vermögenszuwachs", w: vz(r.zuwachs), u: `nach ${N} Jahren, alles eingerechnet`, c: cls(r.zuwachs) };
    const miete = { t: "Nettomietrendite", w: pct(k.nettorendite), u: "Miete minus Kosten / Gesamtkosten" };
    return { haupt: [cf, etf, zielKachel(r, zielkaufpreis(r, sofort)), faktor], mehr: [zuwachs, miete, dscr, steuerK, be, cfAb] };
  }
  // Kachel Break-even mit der eigenen Annahme daneben, im Faktor-Modus in Worten
  function beKachel(r, b) {
    const e = r.e, fm = e.bewertung === "faktor", annahme = `angenommen ${alsText(e.wertsteigerung)} %`;
    return { k: "be", t: fm ? "Break-even Faktor" : "Break-even Wert", w: b == null ? "nie" : b <= -5 ? "immer" : `${z1d(b)} % p. a.`,
      c: b == null ? "schlecht" : e.wertsteigerung - b >= 1 ? "gut" : e.wertsteigerung - b >= 0 ? "mittel" : "schlecht",
      u: b == null ? `schlägt den ETF auch mit 12 % pro Jahr nicht` : b <= -5 ? `schlägt den ETF auch bei −5 % pro Jahr`
        : fm ? `Faktor ${b < 0 ? `darf um ${z1d(-b)} % pro Jahr fallen` : `muss um ${z1d(b)} % pro Jahr steigen`} · ${annahme}`
        : `Wertsteigerung, ab der es den ETF schlägt · ${annahme}` };
  }
  let beZuletzt = null;     // { id, kachel } des offenen Objekts, steht beim Tippen gedimmt da
  function breakEvenZeigen(r) {
    const kachel = beKachel(r, gemerkt("be", r.e, () => I.breakEvenWert(r.e)));
    beZuletzt = { id: aktuell && aktuell.id, kachel };
    const alt = $('#kacheln [data-k="be"]');
    if (alt) alt.outerHTML = kachelHtml(kachel);
    zielkaufpreis(r, true);     // Zielkaufpreis (rund 30 Läufe) ebenfalls im verzögerten Teil
  }
  const fest = s => String(s).replace(/(\d) (€|%)/g, "$1 $2");   // Zahl und Einheit nicht trennen
  const kachelHtml = x => `<div class="kachel${x.veraltet ? " veraltet" : ""}"${x.k ? ` data-k="${x.k}"` : ""}${x.titel ? ` title="${esc(x.titel)}"` : ""}><div class="t">${x.t}</div>
    <div class="w ${x.c || ""}">${fest(x.w)}${x.etikett ? ` <span class="etikett ${x.etikett[1]}">${x.etikett[0]}</span>` : ""}</div><div class="u">${fest(x.u)}</div></div>`;

  function kachelnZeigen(r) {
    const d = kachelDaten(r);
    const merk = lokalLesen().mehrKennzahlen, offen = merk ?? !matchMedia("(max-width: 640px)").matches;
    $("#kacheln").innerHTML = `<div class="kacheln haupt">${d.haupt.map(kachelHtml).join("")}</div>
      <details class="kacheln-mehr"${offen ? " open" : ""}><summary>Mehr Kennzahlen</summary><div class="kacheln weitere">${d.mehr.map(kachelHtml).join("")}</div></details>`;
    // nur merken, was man selbst auf- oder zuklappt (toggle kommt auch beim Aufbau mit open), verglichen mit dem aktuellen Stand
    $("#kacheln details").addEventListener("toggle", ev => { if (ev.target.open !== (lokalLesen().mehrKennzahlen ?? offen)) lokalSchreiben({ mehrKennzahlen: ev.target.open }); });
  }

  // Zielkaufpreis: Bis zu welchem Kaufpreis lohnt es sich? Bisektion über den Kaufpreis bei gleichem Marktwert, sonst sinkt mit dem
  // Preis auch der Verkaufswert (Faktor-Modus: Verkaufsfaktor fest, Wert-Modus: Wertsteigerung so, dass der Endwert gleich bleibt).
  // „Lohnt“ = Vorsprung vor dem ETF ≥ 10 % des eingesetzten Geldes wie im Urteil (Grenze zum Grünen), dazu der Gleichstand (Vorsprung 0)
  // als Schmerzgrenze (Entscheidung des Betreibers 18.10.2026). Rund 30 Rechnungen: im verzögerten Teil (breakEvenZeigen), für dieselben Eingaben gemerkt
  let zielCache = { schluessel: null, wert: null }, zielZuletzt = null;
  function zielBerechnen(r) {
    const e = r.e, kp = r.kaufpreis, N = r.endIdx / 12;
    if (!(kp > 0) || !(N > 0)) return { ziel: null, gleich: null, kp };
    // Hängt der Verkaufspreis gar nicht am Kaufpreis (Objektwert eines Ereignisses, Verkauf nach Auszug), bleibt die Wertsteigerung
    const ende = r.beiVerkauf(r.endIdx), wertFest = !!(ende.neuWert || ende.leer);
    // Preis als Szenario-Kaufpreis setzen (aktives Szenario oder ein angehängtes leeres): Marktwert, Verkaufsfaktor und Verkaufspreis
    // hängen dann am eingegebenen Kaufpreis und bleiben, wie sie sind
    void wertFest;
    const variante = p => e.szenario >= 0
      ? I.mit(e, { szenarien: e.szenarien.map((s, i) => i === e.szenario ? Object.assign({}, s, { kaufpreis: p }) : s) })
      : I.mit(e, { szenarien: e.szenarien.concat([{ name: "Zielkaufpreis", kaufpreis: p, schritte: [] }]), szenario: e.szenarien.length });
    // wie im Urteil: ohne eingesetztes Geld gibt es keinen 10-%-Maßstab (rel = 0), dann kein Ziel, nur der Gleichstand
    const lohnt = x => { const b = x.ekEinsatz + x.zuzahlungen; return b > 0 && x.vorsprung >= 0.1 * b; };
    const lo0 = kp * 0.25, hi0 = kp * 2.5;
    // Die 15-%-Grenze hängt an den Gebäudekosten und kippt mit dem Preis: darunter springt der Vorsprung nach unten.
    // Deshalb an der Kippstelle teilen und oben zuerst suchen, sonst findet die Bisektion nicht unbedingt den höchsten Preis
    const nah = p => variante(p).anschaffungsnah, nahLo = nah(lo0);
    let teile = [[lo0, hi0]];
    if (nahLo !== nah(hi0)) {
      let a = lo0, b = hi0;
      for (let i = 0; i < 14; i++) { const m = (a + b) / 2; if (nah(m) === nahLo) a = m; else b = m; }
      teile = [[b, hi0], [lo0, a]];
    }
    // höchster Preis in [lo, hi], bei dem ok() gilt. Infinity = gilt auch am oberen Rand (nur wenn oben offen), null = nirgends
    const suche1 = (ok, lo, hi, offen) => {
      if (ok(variante(hi))) return offen ? Infinity : hi;
      if (!ok(variante(lo))) return null;
      for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (ok(variante(m))) lo = m; else hi = m; }
      return lo;
    };
    const suche = (ok, bis) => {
      for (const [lo, hi] of teile) {
        if (lo >= bis) continue;
        const x = suche1(ok, lo, Math.min(hi, bis), hi === hi0 && bis === Infinity);
        if (x != null) return x;
      }
      return null;
    };
    const gleich = suche(x => x.vorsprung >= 0, Infinity);
    const ziel = gleich == null ? null : suche(lohnt, gleich);
    return { ziel, gleich, kp };
  }
  function zielkaufpreis(r, sofort) {
    const schluessel = JSON.stringify(r.e, (k, v) => OHNE_RECHNUNG.has(k) ? undefined : v);
    if (zielCache.schluessel === schluessel) return zielCache.wert;
    // rechnen, merken und die Kachel auf dem Bildschirm nachziehen (auch wenn das PDF schneller war als der Timer)
    const fertig = () => {
      zielCache = { schluessel, wert: zielBerechnen(r) };
      zielZuletzt = { id: aktuell && aktuell.id, wert: zielCache.wert };
      const alt = ergebnis === r && $('#kacheln [data-k="ziel"]');
      if (alt) alt.outerHTML = kachelHtml(zielKachel(r, zielCache.wert));
      return zielCache.wert;
    };
    return sofort ? fertig() : null;
  }
  function zielKachel(r, z) {
    const titel = "Höchster Kaufpreis, bei dem die Immobilie den ETF nach Steuer um 10 % des eingesetzten Geldes schlägt (ab da kann das Urteil grün werden). " +
      "Gleichstand: dort sind Immobilie und ETF gleich gut. Marktwert und Verkaufspreis bleiben dabei wie eingegeben.";
    const basis = { k: "ziel", t: "Lohnt bis", titel };
    // noch nicht gerechnet: letzten Wert desselben Objekts gedimmt stehen lassen
    if (!z) return zielZuletzt && zielZuletzt.id === (aktuell && aktuell.id) ? Object.assign(zielKachel(r, zielZuletzt.wert), { veraltet: true })
      : Object.assign(basis, { w: "…", u: "wird gerechnet", veraltet: true });
    const kp = r.kaufpreis;
    const rund = v => { const s = v >= 1e5 ? 1000 : 500; return Math.round(v / s) * s; };
    const preis = v => v === Infinity ? `über ${eur(rund(kp * 2.5))}` : `~${eur(rund(v))}`;
    if (z.gleich == null) return Object.assign(basis, { w: "–", c: "schlecht", u: z.kp > 0 ? `selbst für ${eur(rund(kp * 0.25))} nicht besser als der ETF` : "ohne Kaufpreis nicht zu rechnen" });
    return Object.assign(basis, { w: z.ziel == null ? "–" : preis(z.ziel), c: z.ziel != null && kp <= z.ziel ? "gut" : kp <= z.gleich ? "mittel" : "schlecht",
      u: `Gleichstand mit dem ETF ${z.gleich === Infinity ? "" : "bei "}${preis(z.gleich)} · gleicher Marktwert` });
  }

  // ---------- Eigenkapitalrendite: mehrere Szenarien ein- und ausblendbar ----------
  // Serienfarben nach Rolle: Die Hauptrechnung (aktives Szenario) ist immer --linie1 wie in allen anderen Graphen, „Wie gehabt“ als
  // Basis grau, jedes weitere Szenario hat nach seinem Platz in der Liste eine feste Farbe. So ist es in jedem Tab dieselbe.
  // --gut/--mittel/--schlecht kommen in Serien nicht vor, die stehen nur für Bewertungen
  const SERIEN = ["var(--linie3)", "var(--linie2)", "var(--linie5)", "var(--linie6)"];
  const szFarbe = (i, aktiv) => i === aktiv ? "var(--linie1)" : i < 0 ? "var(--linie4)" : SERIEN[i % SERIEN.length];
  const szDicke = (i, aktiv) => i === aktiv ? 2.5 : 1.75;
  const EINHEIT_FARBEN = ["var(--linie1)", "var(--linie3)", "var(--linie2)", "var(--linie5)", "var(--linie6)", "var(--linie4)"];
  // Ende der Zinsbindung als Marke in den Graphen: Ab dem Jahr danach gilt die neue Rate (größter Knick in Cashflow und Rendite)
  function bindungMarke(r) {
    const e = r.e, rest = r.kz.restNachBindung;
    if (!(r.d1 > 0) || !(e.d1Bindung > 0) || e.d1Bindung >= e.jahre || rest == null) return null;
    const jahr = e.startjahr + e.d1Bindung, alt = r.d1 * (e.d1Zins + e.d1Tilgung) / 1200, neu = rest * (e.anschlussZins + e.anschlussTilgung) / 1200;
    return { x: jahr, kurz: "Zinsbindung endet", farbe: "var(--text)",
      text: `Zinsbindung endet Ende ${jahr - 1}: Restschuld ${eur(rest)}, danach ${alsText(e.anschlussZins)} % Zins und ${alsText(e.anschlussTilgung)} % Tilgung. Neue Rate ${eur(neu)} statt ${eur(alt)} im Monat` };
  }
  const MON = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];

  function renditeGraphen(r) {
    const e = aktuell.eingaben, basis = r.e;
    const namen = [{ i: -1, name: "Wie gehabt" }].concat((e.szenarien || []).map((sz, i) => ({ i, name: sz.name })));
    const auswahl = Array.isArray(e.anzeige) ? e.anzeige.filter(i => i < namen.length - 1) : [];
    const gezeigt = auswahl.length ? auswahl : [basis.szenario];   // leer, wenn das gezeigte Szenario gelöscht wurde
    const chips = $("#szChips");
    chips.innerHTML = namen.length > 1 ? namen.map(x => `<label class="sz-chip${gezeigt.includes(x.i) ? " an" : ""}" style="--f:${szFarbe(x.i, basis.szenario)}"><input type="checkbox" data-i="${x.i}"${gezeigt.includes(x.i) ? " checked" : ""}><i></i>${esc(x.name)}${x.i === basis.szenario ? " <span class=\"leise\">(aktiv)</span>" : ""}</label>`).join("") : "";
    chips.querySelectorAll("input").forEach(cb => cb.addEventListener("change", () => {
      const neu = [...chips.querySelectorAll("input:checked")].map(c => +c.dataset.i);
      e.anzeige = neu.length ? neu : [basis.szenario];
      rechnenUndZeigen(); speichernBald();
    }));

    const kapp = v => v == null ? null : Math.max(-0.4, v);
    const pv = v => v == null ? "–" : pct(v);
    const x0 = basis.startjahr, x1 = basis.startjahr + (+e.jahre || basis.jahre);
    const datum = x => { const m = Math.round((x - x0) * 12); return `Verkauf zum 1. ${MON[m % 12]} ${x0 + Math.floor(m / 12)}`; };
    const laeufe = gezeigt.map(i => ({ i, name: namen.find(n => n.i === i).name, r: i === basis.szenario ? r : I.mit(basis, { szenario: i, jahre: +e.jahre || basis.jahre }) }));
    for (const l of laeufe) l.vv = gemerkt("vv", l.r.e, () => I.verkaufVerlauf(l.r.e));

    const marken = r.massnahmen.filter(m => m.betrag > 0 && m.zahlung === "eigen" && m.quelle !== "szenario").map(m => ({ x: m.jahr, kurz: (m.name || "Maßn.").slice(0, 10), text: `${m.name || "Maßnahme"}: ${eur(m.betrag)}` }))
      .concat(r.nachbeleihungen.map(n => ({ x: n.jahr, kurz: "Kredit", text: `Nachbeleihung ${eur(n.betrag)}`, farbe: "var(--linie3)" })))
      .concat(bindungMarke(r) || []);
    const kurzName = id => { const u = (basis.einheiten || []).find(x => x.id === id); return u ? u.name.split(" · ")[0] + " " : ""; };
    for (const l of laeufe) for (const st of l.r.schritte) marken.push({ x: st.jahr + (st.abMonat - 1) / 12, farbe: szFarbe(l.i, basis.szenario),
      kurz: kurzName(st.einheit) + (st.art === "neuvermietung" ? "Auszug" : `+${alsText(st.prozent)} %`) + (st.wert > 0 ? ` · ${eurK(st.wert)}` : ""),
      text: `${l.name}: ${kurzName(st.einheit)}` + (st.art === "neuvermietung" ? `Auszug zum 1.${st.abMonat}.${st.jahr}, ${alsText(st.leerMonate)} Monate leer, Renovierung ${eur(st.renovierung)}, neu ${eur(st.neueMiete)}/M`
        : `Mieterhöhung um ${alsText(st.prozent)} % ab ${st.abMonat}/${st.jahr}`) + (st.wert > 0 ? `, Objektwert danach ${eur(st.wert)}` : "") });

    zeitChart($("#chMietrendite"), laeufe.map(l => ({ name: l.name, farbe: szFarbe(l.i, basis.szenario), dick: szDicke(l.i, basis.szenario),
      punkte: l.r.jahre.map(j => ({ x: j.jahr + 0.5, y: kapp(j.ekRendite), anzeige: pv(j.ekRendite), extra: `(${eur(j.ueberschuss)} / ${eur(j.ekKum)})` })) })),
      x0, x1, { titel: "Eigenkapitalrendite: Mietrendite laufend", marken, kopf: x => `Jahr ${Math.floor(x)}`, untergrenze: -0.4 });
    // pro Jahr (IRR) oder kumuliert seit Kauf: (1 + IRR)^t − 1, ETF (1 + r)^t − 1
    const modus = lokalLesen().renditeModus === "kum" ? "kum" : "jahr";
    document.querySelectorAll("#renditeModus button").forEach(b => {
      b.classList.toggle("aktiv", b.dataset.m === modus);
      b.onclick = () => { lokalSchreiben({ renditeModus: b.dataset.m }); renditeGraphen(ergebnis); };
    });
    // ETF im selben Maßstab wie das Objekt, also nach Abgeltungsteuer. Pro Jahr: IRR der Hauptrechnung mit ETF-Endwert,
    // kumuliert: Gewinn (1 + r)^t − 1 abzüglich der Steuer darauf
    // ETF mit denselben Zahlungen wie das aktive Szenario, je Verkaufsmonat gerechnet wie die Hauskurve (nach Abgeltungsteuer).
    // So liegt das Haus in beiden Ansichten genau dann oben, wenn es den ETF im Urteil schlägt
    const vvBasis = (laeufe.find(l => l.i === basis.szenario) || {}).vv || gemerkt("vv", r.e, () => I.verkaufVerlauf(r.e));
    const etfVerlauf = vvBasis.map(v => etfBeiVerkauf(v, r.ekEinsatz, basis));
    const etfPunkte = vvBasis.map((v, i) => { const x = etfVerlauf[i], w = modus === "jahr" ? x.irr : x.gesamt; return { x: v.x, y: w, anzeige: pv(w) }; });
    const ab = test => { let k = vvBasis.length; while (k > 0 && test(k - 1)) k--; return k < vvBasis.length ? vvBasis[k] : null; };   // ab hier bis zum Ende
    const wann = v => { const m = Math.round((v.x - x0) * 12); return `${MON[m % 12]} ${x0 + Math.floor(m / 12)}`; };
    const imPlus = ab(i => vvBasis[i].gesamt > 0), besser = ab(i => vvBasis[i].gesamt > etfVerlauf[i].gesamt);
    $("#ausRendite").textContent = !imPlus ? "Ein Verkauf bringt in der ganzen Zeit weniger zurück, als du reingesteckt hast."
      : `Verkaufen bringt ab ${wann(imPlus)} mehr zurück, als du reingesteckt hast. ` + (!besser ? "Der ETF mit denselben Zahlungen liegt bis zum Schluss vorn."
        : besser === vvBasis[0] ? "Gegenüber dem ETF liegst du die ganze Zeit vorn." : `Besser als der ETF nach Steuer ab ${wann(besser)}.`);
    const mr = r.jahre.filter(j => j.ekRendite != null);
    $("#ausMietrendite").textContent = mr.length ? `Von ${pct(mr[0].ekRendite)} im ersten Jahr auf ${pct(mr[mr.length - 1].ekRendite)} in ${mr[mr.length - 1].jahr}: so viel bringt die Vermietung pro Jahr auf dein eingesetztes Geld, ohne Verkauf.` : "";
    zeitChart($("#chRendite"), [{ name: `ETF ${alsText(basis.etfRendite)}\u00a0% mit denselben Zahlungen, nach Steuer`, punkte: etfPunkte, farbe: "var(--leise)", dick: 1, strich: true, fang: 99 }]
      .concat(laeufe.map(l => ({ name: l.name, farbe: szFarbe(l.i, basis.szenario), dick: szDicke(l.i, basis.szenario) - 0.5, fang: 0.1,
        punkte: l.vv.map(v => {
          const w = modus === "jahr" ? v.irr : v.gesamt;
          return { x: v.x, y: modus === "jahr" ? kapp(w) : w, anzeige: pv(w), extra: `(${modus === "kum" ? `${pv(v.irr)} p. a., ` : `${pv(v.gesamt)} gesamt, `}Preis ${eur(v.wert)}${v.vfe > 0 ? `, VFE ${eur(v.vfe)}` : ""}${v.leer ? ", nach Auszug" : v.neuWert ? ", neuer Objektwert" : ""})` };
        }) }))),
      x0, x1, { titel: `Eigenkapitalrendite bei Verkauf (${modus === "kum" ? "kumuliert" : "pro Jahr"})`, marken, kopf: datum, untergrenze: modus === "kum" ? -1 : -0.4 });
  }

  // ---------- Due Diligence ----------
  // Prüfpunkte vor dem Kauf: [Schlüssel, Titel, Hilfe, nur für Objektarten]. Status steht im Objekt unter e.dd[Schlüssel] = { s, n }
  const DD_GRUPPEN = [
    { titel: "Grundbuch und Recht", punkte: [
      ["grundbuch", "Grundbuchauszug, aktuell", "Abt. II: Wegerechte, Nießbrauch, Vorkaufsrechte. Abt. III: Grundschulden, die gelöscht werden müssen"],
      ["baulasten", "Baulastenverzeichnis", "Abstandsflächen, Stellplatz- oder Zuwegungsbaulasten zugunsten der Nachbarn"],
      ["altlasten", "Altlastenkataster", "beim Umweltamt, vor allem bei früher gewerblich genutzten Grundstücken"],
      ["denkmal", "Denkmalschutz, Erhaltungs- oder Milieuschutzsatzung", "Modernisierung und Umwandlung brauchen Genehmigung, dafür gibt es ggf. Denkmal-AfA"],
      ["vorkauf", "Vorkaufsrecht der Gemeinde", "Negativattest holt der Notar"],
      ["baugenehmigung", "Baugenehmigung und Pläne", "ausgebautes Dach, Anbauten, Nutzungsänderungen genehmigt?", ["MFH", "EFH", "Gewerbe"]],
      ["flaeche", "Wohnfläche nachgerechnet", "nach WoFlV statt aus dem Exposé. Bestimmt Miete, Mietspiegel und Preis pro m²"],
      ["kaufvertrag", "Kaufvertragsentwurf geprüft", "Übergabe, Gewährleistung, Inventar separat ausgewiesen, Mietverhältnisse und Kautionen geregelt"],
    ] },
    { titel: "WEG", nur: ["ETW"], punkte: [
      ["teilung", "Teilungserklärung und Gemeinschaftsordnung", "Sondernutzungsrechte, Kostenverteilung, Vermietungsbeschränkungen"],
      ["protokolle", "Protokolle der letzten 3 Jahre, Beschlusssammlung", "beschlossene oder diskutierte Sanierungen, Sonderumlagen, Streit in der Gemeinschaft"],
      ["wirtschaftsplan", "Wirtschaftsplan und letzte Hausgeldabrechnung", "daraus Hausgeld umlagefähig / nicht umlagefähig für die Eingaben"],
      ["ruecklage", "Erhaltungsrücklage", "Stand gesamt und dein Anteil. Reicht sie für die Gewerke, die in der Renovierungsaufstellung fällig sind?"],
      ["hausgeldrueck", "Hausgeldrückstände", "beim Verkäufer und in der Gemeinschaft insgesamt"],
      ["verwalter", "Verwaltervertrag", "Laufzeit, Kosten, Eindruck vom Verwalter"],
    ] },
    { titel: "Mieter und Einnahmen", punkte: [
      ["mietvertraege", "Mietverträge vollständig", "Index, Staffel, Kündigungsverzicht, Sondervereinbarungen, Untervermietung"],
      ["mietkonto", "Mietkonto der letzten 12 Monate", "pünktliche Zahlungen, Rückstände, Mietminderungen"],
      ["kaution", "Kautionen", "gehen mit dem Kauf auf dich über (§566a BGB): Höhe und wo sie liegen"],
      ["betriebskosten", "Betriebskostenabrechnungen", "fristgerecht erstellt, Nachzahlungen offen, Vorauszahlungen passend"],
      ["mietspiegel", "Miete gegen Mietspiegel und Mietpreisbremse", "zu hohe Miete kann der Mieter zurückfordern"],
      ["streit", "Streit mit Mietern", "Mängelanzeigen, Mietminderung, Räumungsklagen, Eigenbedarfskündigungen"],
    ] },
    { titel: "Gebäude und Technik", punkte: [
      ["besichtigung", "Besichtigung mit Gutachter oder Handwerker", "Keller, Dach, Treppenhaus, Heizungsraum, wenn möglich jede Einheit"],
      ["feuchte", "Feuchtigkeit und Schimmel", "Keller, Außenwände, Bäder"],
      ["schadstoffe", "Schadstoffe", "Asbest (Bauzeit 1960–1993), Bleileitungen (vor 1973), Nachtspeicheröfen"],
      ["energieausweis", "Energieausweis", "Pflicht beim Verkauf. Die Effizienzklasse bestimmt Vermietbarkeit und Aufteilung der CO₂-Kosten"],
      ["geg", "GEG-Pflichten nach dem Kauf", "innerhalb von 2 Jahren: oberste Geschossdecke dämmen, Leitungen dämmen, Heizkessel über 30 Jahre tauschen"],
      ["renovierung", "Renovierungsaufstellung ausgefüllt", "wann welches Gewerk zuletzt gemacht wurde, siehe Tab Renovierung"],
      ["versicherung", "Gebäudeversicherung und Schadenhistorie", "Elementarschäden mitversichert? Leitungswasserschäden in den letzten Jahren?"],
    ] },
    { titel: "Finanzierung und Zahlen", punkte: [
      ["finanzierung", "Finanzierungszusage der Bank", "Zins, Tilgung und Zinsbindung in die Eingaben übernehmen"],
      ["bodenrichtwert", "Bodenrichtwert und Kaufpreisaufteilung", "BORIS und BMF-Arbeitshilfe, bestimmt den Bodenanteil und damit die AfA"],
      ["vergleich", "Vergleichspreise und Vergleichsmieten", "€/m² ähnlicher Objekte in der Lage"],
      ["lage", "Lage geprüft", "Mikrolage, Leerstand im Ort, Arbeitgeber, Bevölkerungsentwicklung"],
    ] },
  ];
  const DD_STATUS = [["offen", "offen"], ["ok", "✓ geprüft"], ["problem", "⚠ Problem"], ["entfaellt", "entfällt"]];
  const DD_ZIELE = { flaeche: ["Wohnfläche", "feld|Objekt und Kauf|wohnflaeche"], wirtschaftsplan: ["Hausgeld", "feld|Miete und Kosten|hausgeldUml"],
    renovierung: ["Tab Renovierung", "tab|renovierung"], finanzierung: ["Finanzierung", "feld|Finanzierung|d1Zins"],
    bodenrichtwert: ["Bodenanteil", "feld|Objekt und Kauf|bodenanteil"], mietspiegel: ["Mieterliste", "abschnitt|Mieterliste"] };
  const ddGruppen = e => DD_GRUPPEN.filter(g => !g.nur || g.nur.includes(e.typ)).map(g => ({ titel: g.titel,
    punkte: g.punkte.filter(p => !p[3] || p[3].includes(e.typ)).map(([k, t, h]) => ({ k, t, h, st: (e.dd || {})[k] || { s: "offen", n: "" } })) }));
  function ddAlle(e) {
    const alle = [];
    ddGruppen(e).forEach(g => g.punkte.forEach(p => alle.push({ gruppe: g.titel, t: p.t, s: p.st.s, n: p.st.n })));
    (e.ddEigene || []).forEach(p => alle.push({ gruppe: "Eigene Punkte", t: p.titel || "Eigener Punkt", s: p.s, n: p.n }));
    return alle;
  }

  function ddTab(box, r) {
    const e = aktuell.eingaben;
    e.dd = e.dd || {}; e.ddEigene = e.ddEigene || [];
    const alle = ddAlle(e);
    const fertig = alle.filter(p => p.s === "ok" || p.s === "entfaellt").length, probleme = alle.filter(p => p.s === "problem");
    const std = I.STANDARD, eigen = r.e.d1Zins === std.d1Zins && r.e.d1Tilgung === std.d1Tilgung;
    const rs = eigen ? r : I.mit(r.e, { d1Zins: std.d1Zins, d1Tilgung: std.d1Tilgung });
    const zahl = (v, d = 2) => v == null ? "–" : v.toLocaleString("de-DE", { maximumFractionDigits: d });
    const finZeilen = [
      ["Rate Bankdarlehen/Monat", x => eur(x.d1 * (x.e.d1Zins + x.e.d1Tilgung) / 1200)],
      ["Cashflow Monat 1 nach Steuer", x => `<span class="${x.kz.cfNachMonat1 < 0 ? "schlecht" : ""}">${eur(x.kz.cfNachMonat1)}</span>`],
      ["Max. Zuzahlung/Monat", x => eur(x.kz.maxZuzahlungMonat)],
      ["Kapitaldienstdeckung", x => `<span class="${x.kz.dscr < 1 ? "schlecht" : x.kz.dscr < 1.2 ? "mittel" : ""}">${zahl(x.kz.dscr)}</span>`],
      ["Rendite aufs EK (IRR)", x => `<span class="${x.rendite < 0 ? "schlecht" : ""}">${x.rendite == null ? "–" : pct(x.rendite)}</span>`],
      ["Gegenüber ETF", x => `<span class="${x.vorsprung < 0 ? "schlecht" : ""}">${vz(x.vorsprung)}</span>`],
    ];
    const statusKnoepfe = (st, attr) => `<div class="dd-status" ${attr}>${DD_STATUS.map(([s, t]) => `<button type="button" data-s="${s}" class="klein${st.s === s ? " aktiv " + s : ""}">${t}</button>`).join("")}</div>`;
    const zeile = (p, attr, titel) => `<div class="dd-punkt ${p.st.s}">
        <div class="dd-text">${titel}</div>${statusKnoepfe(p.st, attr)}
        <input type="text" class="dd-notiz" ${attr} value="${esc(p.st.n)}" placeholder="Notiz, Quelle, was fehlt …" autocomplete="off"></div>`;

    box.innerHTML = `<div class="karte"><h3>Due Diligence</h3>
        <p class="leise">Was vor dem Kauf geprüft sein sollte. Der Status wird mit dem Objekt gespeichert und fließt nicht in die Rechnung. Probleme und offene Punkte landen in der Obsidian-Notiz.</p>
        <div class="dd-fortschritt"><div style="width:${alle.length ? Math.round(fertig / alle.length * 100) : 0}%"></div></div>
        <p style="margin:8px 0 0"><b>${fertig} von ${alle.length}</b> erledigt${probleme.length ? ` · <span class="schlecht"><b>${probleme.length}</b> ${probleme.length === 1 ? "Problem" : "Probleme"}</span>` : ""}</p>
        ${probleme.length ? `<ul class="dd-probleme">${probleme.map(p => `<li><b>${esc(p.t)}</b>${p.n ? `: ${esc(p.n)}` : ""}</li>`).join("")}</ul>` : ""}</div>
      <div class="karte"><h3>Finanzierung vorsichtig gerechnet</h3>
        <p class="leise">Standard für die Prüfung: ${alsText(std.d1Zins)} % Zins und ${alsText(std.d1Tilgung)} % Tilgung, solange keine feste Zusage der Bank vorliegt.</p>
        <div class="tabelle-wrap"><table class="umbruch"><thead><tr><th></th>${eigen ? `<th>${alsText(std.d1Zins)} % / ${alsText(std.d1Tilgung)} %</th>` : `<th>Deine Eingaben (${alsText(r.e.d1Zins)} % / ${alsText(r.e.d1Tilgung)} %)</th><th>Standard (${alsText(std.d1Zins)} % / ${alsText(std.d1Tilgung)} %)</th>`}</tr></thead>
        <tbody>${finZeilen.map(([t, f]) => `<tr><td>${t}</td><td>${f(r)}</td>${eigen ? "" : `<td>${f(rs)}</td>`}</tr>`).join("")}</tbody></table></div>
        ${eigen ? `<p class="leise" style="margin:8px 0 0">Das Objekt rechnet schon mit dem Standard.</p>` : `<div class="liste-leiste" style="margin-top:10px"><button type="button" class="klein" id="ddStandard">Eingaben auf ${alsText(std.d1Zins)} % / ${alsText(std.d1Tilgung)} % setzen</button></div>`}</div>
      ${ddGruppen(e).map(g => { const n = g.punkte.filter(p => p.st.s === "ok" || p.st.s === "entfaellt").length;
        return `<div class="karte"><h3>${g.titel} <span class="leise" style="font-weight:400">${n}/${g.punkte.length}</span></h3>
          ${g.punkte.map(p => zeile(p, `data-k="${p.k}"`, `<b>${p.t}</b><span>${p.h}${DD_ZIELE[p.k] && !(p.k === "mietspiegel" && !hatListe(e)) ? " " + sprungKnopf(DD_ZIELE[p.k][0], DD_ZIELE[p.k][1]) : ""}</span>`)).join("")}</div>`; }).join("")}
      <div class="karte"><h3>Eigene Punkte</h3>
        ${e.ddEigene.map((p, i) => `<div class="dd-punkt ${p.s}"><div class="dd-text dd-eigen"><input type="text" class="dd-titel" data-i="${i}" value="${esc(p.titel)}" placeholder="Was prüfen?" autocomplete="off"><button type="button" class="klein weg" data-weg="${i}" title="Punkt entfernen">×</button></div>
          ${statusKnoepfe(p, `data-i="${i}"`)}<input type="text" class="dd-notiz" data-i="${i}" value="${esc(p.n)}" placeholder="Notiz" autocomplete="off"></div>`).join("")}
        <div class="liste-leiste"><button type="button" class="klein" id="ddNeu">+ Eigener Punkt</button></div></div>`;

    const punkt = x => x.dataset.k ? (e.dd[x.dataset.k] = e.dd[x.dataset.k] || { s: "offen", n: "" }) : e.ddEigene[+x.dataset.i];
    box.querySelectorAll(".dd-status button").forEach(b => b.addEventListener("click", () => {
      const p = punkt(b.parentElement); p.s = p.s === b.dataset.s ? "offen" : b.dataset.s;
      speichernBald(); ddTab(box, r);
    }));
    box.querySelectorAll(".dd-notiz").forEach(i => i.addEventListener("input", () => { punkt(i).n = i.value; speichernBald(); }));
    box.querySelectorAll(".dd-titel").forEach(i => i.addEventListener("input", () => { e.ddEigene[+i.dataset.i].titel = i.value; speichernBald(); }));
    box.querySelectorAll("[data-weg]").forEach(b => b.addEventListener("click", () => {
      const i = +b.dataset.weg, [weg] = e.ddEigene.splice(i, 1);
      speichernBald(); ddTab(box, r);
      rueckgaengig(`„${weg.titel || "Eigener Punkt"}“ entfernt.`, () => e.ddEigene.splice(i, 0, weg), false);
    }));
    $("#ddNeu").addEventListener("click", () => { e.ddEigene.push({ titel: "", s: "offen", n: "" }); speichernBald(); ddTab(box, r); const t = box.querySelectorAll(".dd-titel"); t[t.length - 1].focus(); });
    begriffeIn(box.querySelectorAll("th, .karte > p.leise, table.umbruch td:first-child"), true);
    const knopfStd = $("#ddStandard");
    if (knopfStd) knopfStd.addEventListener("click", () => {
      const alt = { d1Zins: e.d1Zins, d1Tilgung: e.d1Tilgung };
      e.d1Zins = std.d1Zins; e.d1Tilgung = std.d1Tilgung; geaendert(true);
      rueckgaengig(`Finanzierung steht jetzt auf ${alsText(std.d1Zins)} % / ${alsText(std.d1Tilgung)} % (vorher ${alsText(alt.d1Zins)} % / ${alsText(alt.d1Tilgung)} %).`, () => Object.assign(e, alt));
    });
  }

  // ---------- Renovierungsaufstellung ----------
  // Typische Lebensdauer in Jahren, gerundet nach den gängigen Lebensdauertabellen (BBSR, Paritätische Lebensdauertabelle). Nur ein Anhalt
  const GEWERKE = [
    ["Dach (Eindeckung)", 45], ["Dachdämmung / oberste Geschossdecke", 40], ["Fassade (Putz, Anstrich)", 30], ["Fassadendämmung", 40],
    ["Fenster", 30], ["Haus- und Wohnungstüren", 35], ["Heizung (Wärmeerzeuger)", 20], ["Heizkörper und Verteilung", 40],
    ["Elektrik", 40], ["Wasserleitungen / Stränge", 40], ["Abwasser / Grundleitungen", 50], ["Bäder", 25],
    ["Böden", 25], ["Treppenhaus", 25], ["Keller / Abdichtung", 40], ["Balkone", 40], ["Aufzug", 25],
  ];
  const UMFANG = [["komplett", "komplett erneuert"], ["teilweise", "teilweise"], ["reparatur", "Reparatur"]];

  // Stand je Gewerk: letzte komplette Erneuerung (sonst Baujahr), fällig nach typischer Lebensdauer
  function gewerkStand(e, liste) {
    const jetzt = new Date().getFullYear(), ende = e.startjahr + e.jahre - 1;
    const namen = GEWERKE.map(g => g[0]).concat(liste.map(x => x.gewerk.trim()).filter(Boolean));
    return [...new Set(namen)].map(name => {
      const ld = (GEWERKE.find(g => g[0] === name) || [])[1] || null;
      const arbeiten = liste.filter(x => x.gewerk.trim() === name && x.jahr);
      const komplett = arbeiten.filter(x => x.umfang === "komplett").reduce((m, x) => Math.max(m, x.jahr), 0) || null;
      const letzte = arbeiten.slice().sort((a, b) => b.jahr - a.jahr)[0] || null;
      const basis = komplett || (e.baujahr > 1800 ? e.baujahr : null);
      const faellig = ld && basis ? basis + ld : null;
      let ampel = "unbekannt";
      if (arbeiten.length) ampel = !faellig ? "ok" : faellig <= jetzt ? "ueberfaellig" : faellig <= ende ? "haltedauer" : "ok";
      return { name, ld, komplett, letzte, faellig, ampel, alter: basis ? jetzt - basis : null };
    });
  }

  function renoTab(box, r) {
    const e = aktuell.eingaben;
    e.renovierungen = e.renovierungen || [];
    const ende = r.e.startjahr + r.e.jahre - 1;
    const geplantNr = name => (e.investitionen || []).findIndex(m => m.art !== "darlehen" && (m.name || "").trim() === name);
    const geplant = name => geplantNr(name) >= 0;
    const geplantText = name => { const i = geplantNr(name); return e.investitionen[i].betrag > 0 ? `<span class="leise">geplant</span>` : sprungKnopf("Betrag fehlt", `karte|Investitionen & Nachbeleihung|${i}|betrag`); };
    const AMPEL = { ueberfaellig: ["schlecht", "überfällig"], haltedauer: ["mittel", "in der Haltedauer"], ok: ["gut", "ok"], unbekannt: ["leise", "unbekannt"] };
    const faelligText = g => !g.faellig ? "–" : g.ampel === "unbekannt" ? `<span title="Nichts eingetragen, gerechnet ab Baujahr">ab Bj.: ${g.faellig}</span>` : String(g.faellig);
    const neu = gewerk => {
      e.renovierungen.push({ gewerk: gewerk || "", jahr: null, umfang: "komplett", was: "", kosten: 0 });
      speichernBald(); renoTab(box, r);
      const z = box.querySelectorAll("[data-reno]"), letzte = z[z.length - 1];
      if (letzte) { letzte.querySelector(gewerk ? '[data-f="jahr"]' : '[data-f="gewerk"]').focus(); letzte.scrollIntoView({ block: "nearest" }); }
    };

    // Kopf und „Stand je Gewerk“: werden nach jeder Änderung in der Liste neu gezeichnet, die Liste selbst nicht (sonst springt der Cursor)
    const oben = () => {
      const stand = gewerkStand(r.e, e.renovierungen);
      const ueber = stand.filter(g => g.ampel === "ueberfaellig"), halte = stand.filter(g => g.ampel === "haltedauer");
      const summe = e.renovierungen.reduce((s, x) => s + (+x.kosten || 0), 0);
      $("#renoOben").innerHTML = `<div class="karte"><h3>Renovierungsaufstellung</h3>
          <p class="leise">Wann welches Gewerk zuletzt gemacht wurde. Mit der typischen Lebensdauer ergibt sich, was in der Haltedauer (bis ${ende}) fällig wird. Ohne Eintrag wird ab Baujahr ${r.e.baujahr} gerechnet und grau gezeigt.${r.e.typ === "ETW" ? " Bei der ETW gehören Dach, Fassade, Heizung und Stränge zum Gemeinschaftseigentum: Das zahlt die Rücklage oder eine Sonderumlage." : ""}</p>
          <p style="margin:0"><b>${e.renovierungen.filter(x => x.gewerk && x.jahr).length}</b> Arbeiten eingetragen${summe ? ` · zusammen ${eur(summe)}` : ""}${ueber.length ? ` · <span class="schlecht"><b>${ueber.length}</b> überfällig</span>` : ""}${halte.length ? ` · <span class="mittel"><b>${halte.length}</b> in der Haltedauer fällig</span>` : ""}</p></div>
        <div class="karte"><h3>Stand je Gewerk</h3>
          <p class="leise">+ trägt eine Arbeit für das Gewerk ein. „Einplanen“ legt eine Maßnahme unter Investitionen an, den Betrag trägst du dort ein.</p>
          <div class="tabelle-wrap umbruch-erste" id="tabRenoStand"><table class="reno-stand"><thead><tr><th>Gewerk</th><th>Zuletzt erneuert</th><th>Letzte Arbeit</th><th>Alter</th><th>Lebensdauer</th><th>Fällig ca.</th><th>Stand</th><th></th></tr></thead><tbody>
          ${stand.map(g => `<tr class="${g.ampel === "unbekannt" ? "leise" : ""}"><td>${esc(g.name)}</td><td>${g.komplett || "–"}</td>
            <td style="text-align:left">${g.letzte ? `${g.letzte.jahr} · ${UMFANG.find(u => u[0] === g.letzte.umfang)[1]}${g.letzte.was ? `: ${esc(g.letzte.was)}` : ""}` : "–"}</td>
            <td>${g.alter != null && g.ampel !== "unbekannt" ? g.alter + " J." : "–"}</td><td>${g.ld ? g.ld + " J." : "–"}</td><td>${faelligText(g)}</td>
            <td class="umbruch"><span class="${AMPEL[g.ampel][0]}">${AMPEL[g.ampel][1]}</span>${g.faellig ? `<span class="nur-kompakt leise"> · ${g.faellig}</span>` : ""}</td>
            <td class="reno-knoepfe"><button type="button" class="klein" data-plus="${esc(g.name)}" title="Arbeit für ${esc(g.name)} eintragen">+</button>${g.ampel === "ueberfaellig" || g.ampel === "haltedauer" ? (geplant(g.name) ? ` ${geplantText(g.name)}` : ` <button type="button" class="klein" data-plan="${esc(g.name)}" data-jahr="${Math.max(r.e.startjahr + 1, Math.min(g.faellig, ende))}">Einplanen</button>`) : ""}</td></tr>`).join("")}
          </tbody></table></div></div>`;
      kompakt($("#tabRenoStand"), [1, 2, 3, 4, 5]);   // am Handy: Gewerk, Stand (mit Fällig-Jahr), Knöpfe
      $("#renoOben").querySelectorAll("[data-plus]").forEach(b => b.addEventListener("click", () => neu(b.dataset.plus)));
      $("#renoOben").querySelectorAll("[data-plan]").forEach(b => b.addEventListener("click", () => {
        e.investitionen = e.investitionen || [];
        e.investitionen.push({ art: "massnahme", name: b.dataset.plan, jahr: +b.dataset.jahr, betrag: 0, steuer: "erhaltung", verteilen: 1, zahlung: e.typ === "ETW" ? "ruecklage" : "eigen", umlage: false });
        geaendert(true);
        toast(`${b.dataset.plan} ist für ${b.dataset.jahr} eingeplant. Jetzt noch den Betrag eintragen.`);
        springen(`karte|Investitionen & Nachbeleihung|${e.investitionen.length - 1}|betrag`);
      }));
    };

    // Eingabefelder der Liste: am PC als Tabellenzeile, am Handy (unter 640 px) als Karte wie bei den Investitionen
    const karten = matchMedia("(max-width: 640px)").matches;
    const feld = {
      gewerk: x => `<input type="text" data-f="gewerk" list="gewerkListe" value="${esc(x.gewerk)}" placeholder="Gewerk" autocomplete="off">`,
      jahr: x => `<input type="text" data-f="jahr" inputmode="numeric" value="${x.jahr || ""}" placeholder="JJJJ" class="kurz" autocomplete="off">`,
      umfang: x => `<select data-f="umfang">${UMFANG.map(([v, t]) => `<option value="${v}"${x.umfang === v ? " selected" : ""}>${t}</option>`).join("")}</select>`,
      was: x => `<input type="text" data-f="was" value="${esc(x.was)}" placeholder="${karten ? "z. B. Gas-Brennwert" : "z. B. Gas-Brennwert, Steigleitungen Kupfer"}" autocomplete="off">`,
      kosten: x => `<input type="text" data-f="kosten" inputmode="decimal" value="${x.kosten ? feldText(x.kosten, "€") : ""}" class="kurz" autocomplete="off">`,
    };
    box.innerHTML = `<div id="renoOben"></div>
      <div class="karte"><h3>Durchgeführte Arbeiten</h3>
        <p class="leise">Aus Exposé, Protokollen, Rechnungen oder vom Verkäufer. Nur „komplett erneuert“ setzt die Lebensdauer neu an.</p>
        <datalist id="gewerkListe">${GEWERKE.map(g => `<option value="${esc(g[0])}">`).join("")}</datalist>
        ${!e.renovierungen.length ? `<p class="leise" style="margin:0">Noch nichts eingetragen.</p>` : karten ? `<div class="reno-karten">${e.renovierungen.map((x, i) => `<div class="liste-karte" data-reno data-i="${i}">
          <div class="liste-kopf"><label class="mini breit"><span>Gewerk</span><div class="eingabe">${feld.gewerk(x)}</div></label><button type="button" class="klein weg" data-weg="${i}" title="Eintrag entfernen">×</button></div>
          <div class="schritt"><label class="mini"><span>Jahr</span><div class="eingabe">${feld.jahr(x)}</div></label>
            <label class="mini zwei-sp"><span>Umfang</span><div class="eingabe">${feld.umfang(x)}</div></label>
            <label class="mini breit"><span>Was genau</span><div class="eingabe">${feld.was(x)}</div></label>
            <label class="mini"><span>Kosten</span><div class="eingabe">${feld.kosten(x)}<span class="einheit">€</span></div></label></div></div>`).join("")}</div>`
        : `<div class="tabelle-wrap"><table class="reno-liste"><thead><tr><th>Gewerk</th><th>Jahr</th><th>Umfang</th><th>Was genau</th><th>Kosten €</th><th></th></tr></thead><tbody>
        ${e.renovierungen.map((x, i) => `<tr data-reno data-i="${i}">
          <td>${feld.gewerk(x)}</td><td>${feld.jahr(x)}</td><td>${feld.umfang(x)}</td><td>${feld.was(x)}</td><td>${feld.kosten(x)}</td>
          <td><button type="button" class="klein weg" data-weg="${i}" title="Eintrag entfernen">×</button></td></tr>`).join("")}
        </tbody></table></div>`}
        <div class="liste-leiste" style="margin-top:10px"><button type="button" class="klein" id="renoNeu">+ Arbeit eintragen</button></div></div>`;

    oben();
    $("#renoNeu").addEventListener("click", () => neu(""));
    box.querySelectorAll("[data-reno] [data-weg]").forEach(b => b.addEventListener("click", () => {
      const i = +b.dataset.weg, [weg] = e.renovierungen.splice(i, 1);
      speichernBald(); renoTab(box, r);
      rueckgaengig(`${weg.gewerk || "Eintrag"}${weg.jahr ? " " + weg.jahr : ""} entfernt.`, () => e.renovierungen.splice(i, 0, weg), false);
    }));
    box.querySelectorAll("[data-reno] [data-f]").forEach(inp => {
      const x = e.renovierungen[+inp.closest("[data-reno]").dataset.i], f = inp.dataset.f;
      const lesen = () => {
        if (f === "jahr") { const v = parseInt(inp.value, 10); x.jahr = v > 1800 && v < 2200 ? v : null; }
        else if (f === "kosten") { const v = zahlLesen(inp.value, "€"); inp.classList.toggle("falsch", v === undefined); if (v === undefined) return; x.kosten = v || 0; }
        else x[f] = inp.value;
        speichernBald();
      };
      inp.addEventListener("input", lesen);
      inp.addEventListener("change", () => { lesen(); oben(); });
    });
  }

  // Vermögen und Cashflow aus dem Überblick, auch fürs PDF (dort mit fester Breite, opt.breite = 640)
  const tsdText = v => Math.round(v / 1e3).toLocaleString("de-DE");     // Endpunkte wie die Achse „in Tsd. €“
  function vermoegenChart(ziel, r, opt = {}) {
    // Überschüsse des Hauses kumuliert (ohne Zinsen). Die ETF-Linie zeigt dieselben Einzahlungen (EK, Zuzahlungen, Investitionen),
    // die im Depot bleiben. Nicht r.etf.verlauf: Dort werden die Überschüsse entnommen, bei wenig EK wird das Depot negativ und
    // verzinst sich mit der ETF-Rendite ins Minus (für den Vergleich „vs. ETF“ richtig, als Vermögenslinie fiel sie aber jedes Jahr)
    let summeRaus = 0, depot = r.ekEinsatz;
    const raus = r.jahre.map(j => (summeRaus += Math.max(0, j.cfNach)));
    const etfEin = r.jahre.map(j => (depot = depot * (1 + r.e.etfRendite / 100) + Math.max(0, -j.cfNach)));
    const rausEnde = raus[raus.length - 1] || 0, bindung = bindungMarke(r);
    linienChart(ziel, [
      { name: "Marktwert", werte: r.jahre.map(j => j.wert), farbe: "var(--linie4)", dick: 1.5 },
      { name: "Restschuld", werte: r.jahre.map(j => j.restschuld), farbe: "var(--linie2)", dick: 1.5, strich: true },
      { name: "Dein Anteil (Wert − Schuld)", werte: r.jahre.map(j => j.ekObjekt), farbe: "var(--linie1)", dick: 1.25, flaeche: true, deckkraft: 0.55 },
      { name: "Dein Anteil + Überschüsse", werte: r.jahre.map((j, i) => j.ekObjekt + raus[i]), farbe: "var(--linie1)", dick: 2.5 },
      { name: "Überschüsse (kumuliert)", werte: raus, farbe: "var(--linie5)", dick: 2, strich: "0.5 4.5" },
      { name: "ETF mit denselben Einzahlungen", werte: etfEin, farbe: "var(--linie3)", dick: 2.5 },
    ], r.jahre.map(j => j.jahr), Object.assign({ titel: "Vermögen: Wert, Schulden, dein Anteil und ETF", marken: bindung ? [bindung] : [],
      // Endpunkte nach Verkauf und Steuer, jeweils plus die Überschüsse: ihr Abstand ist genau der Vorsprung aus dem Urteil
      endpunkte: [
        { wert: r.nettoVerkauf + rausEnde, farbe: "var(--linie1)", text: `Haus ${tsdText(r.nettoVerkauf + rausEnde)}`, titel: `Haus nach Verkauf, Kosten und Steuer plus Überschüsse: ${eur(r.nettoVerkauf + rausEnde)}` },
        { wert: r.etf.netto + rausEnde, farbe: "var(--linie3)", text: `ETF ${tsdText(r.etf.netto + rausEnde)}`, titel: `ETF nach Abgeltungsteuer plus dieselben Überschüsse: ${eur(r.etf.netto + rausEnde)}. Abstand ${vz(r.vorsprung)} wie im Urteil` },
      ] }, opt));
  }
  function cashflowChart(ziel, r, opt = {}) {
    balkenChart(ziel, [
      { name: "vor Steuer", werte: r.jahre.map(j => j.cfVor), farbe: "var(--linie4)" },
      { name: "nach Steuer", werte: r.jahre.map(j => j.cfNach), farbe: "var(--linie1)" },
    ], r.jahre.map(j => j.jahr), Object.assign({ titel: "Cashflow pro Jahr", marken: bindungMarke(r) ? [bindungMarke(r)] : [] }, opt));
  }

  // Tabellen am Handy (unter 640 px): Spalten mit diesen Nummern (ab 0) sind Nebenspalten und dort ausgeblendet,
  // bis man „Alle Spalten“ wählt (gilt für alle Tabellen, gemerkt im Browser). Die erste Spalte klebt beim Wischen (app.css)
  function kompakt(wrap, neben) {
    if (!wrap) return;
    const t = wrap.querySelector("table");
    for (const tr of t.rows) for (const i of neben) if (tr.cells[i]) tr.cells[i].classList.add("neben");
    wrap.classList.add("kompakt");
    wrap.classList.toggle("alle", !!lokalLesen().alleSpalten);
    const n = t.rows[0] ? t.rows[0].cells.length : 0;
    wrap.insertAdjacentHTML("beforebegin", `<div class="spalten-leiste"><button type="button" class="klein spalten-knopf" data-spalten="${n}">${lokalLesen().alleSpalten ? "Nur Kernspalten" : `Alle ${n} Spalten`}</button></div>`);
  }
  function spaltenUmschalten() {
    const alle = !lokalLesen().alleSpalten;
    lokalSchreiben({ alleSpalten: alle });
    document.querySelectorAll(".tabelle-wrap.kompakt").forEach(w => w.classList.toggle("alle", alle));
    document.querySelectorAll(".spalten-knopf").forEach(b => { b.textContent = alle ? "Nur Kernspalten" : `Alle ${b.dataset.spalten} Spalten`; });
  }

  const TABS = {
    ueberblick(box, r) {
      const methode = text => `<details class="methode"><summary>Wie gerechnet?</summary><p>${text}</p></details>`;
      box.innerHTML = `<div class="zwei">
        <div class="karte"><h3>Vermögen</h3><p class="aussage" id="ausVerm"></p>${methode("Was dir gehört (Wert minus Schulden) plus die Überschüsse nach Steuer, die das Haus dir bis dahin ausgezahlt hat. Beim ETF gehen EK, Zuzahlungen und Investitionen genauso rein und bleiben investiert, Überschüsse gibt es dort nicht. Überschüsse des Hauses ohne Zinsen. Die Punkte am Ende: beides nach Verkauf und Steuer, ihr Abstand ist der Vorsprung aus dem Urteil.")}<div id="chVerm"></div></div>
        <div class="karte"><h3>Cashflow pro Jahr</h3><p class="aussage" id="ausCf"></p>${methode("Das Geld, das wirklich fließt. Unter null zahlst du drauf, Investitionen aus eigenem Geld stecken im Jahr, in dem du sie bezahlst. Mietausfall und Instandhaltungspuffer nicht, die stehen im Stresstest. Der Unterschied zwischen den Balken ist die Steuer.")}<div id="chCf"></div></div>
      </div>
      <div class="karte"><h3>Eigenkapitalrendite</h3>
        <div class="sz-chips" id="szChips"></div>
        <div class="zwei">
          <div><h4>Mietrendite laufend</h4><p class="aussage" id="ausMietrendite"></p>${methode("Überschuss des Jahres nach Steuern aus der Vermietung (ohne neue Kredite) geteilt durch das bis dahin eingesetzte Eigenkapital (Start-EK + Zuzahlungen + Investitionen abzüglich ihrer Steuerersparnis − Nachbeleihungen). Eine Investition drückt also nicht ein Jahr ins Minus, sondern lässt die Kurve ab da flacher laufen, bis sie über höhere Miete zurückkommt.")}<div id="chMietrendite"></div></div>
          <div><div class="kopfzeile"><h4>Rendite bei Verkauf in diesem Monat</h4><div class="umschalter" id="renditeModus"><button data-m="jahr">pro Jahr</button><button data-m="kum">kumuliert</button></div></div><p class="aussage" id="ausRendite"></p>${methode(`<b>Pro Jahr:</b> IRR p. a. <b>Kumuliert:</b> Gesamtrendite seit Kauf in echtem Geld (alles, was zurückkam, geteilt durch alles, was du reingesteckt hast, minus 1). Gestrichelt jeweils der ETF mit denselben Zahlungen (${alsText(r.e.etfRendite)}&nbsp;% vor Abgeltungsteuer), genauso gerechnet. Nach Steuern mit allen bisherigen Zuzahlungen, Kosten, Verkaufskosten, Restschuld und innerhalb von 10 Jahren der Steuer auf den Gewinn. Nach einem Auszug gilt ${alsText(r.e.leerFaktor)} × neue JNKM als Preis. −100 % heißt: Erlös reicht nicht für die Restschuld.`)}<div id="chRendite"></div></div>
        </div>
        <p class="leise klein" style="margin:6px 0 0">Werte unter −40 % sind abgeschnitten. Gestrichelte Linien: Ereignisse der gezeigten Szenarien und geplante Maßnahmen.</p></div>
      <div class="zwei">
        <div class="karte"><h3>Wo das Geld herkommt</h3><p class="aussage" id="ausQuellen"></p><p class="leise">Zusammensetzung des Vermögenszuwachses nach ${r.e.jahre} Jahren.</p><div id="quellen"></div></div>
        <div class="karte"><h3>Hinweise</h3><div class="hinweise" id="hinweise"></div></div>
      </div>`;
      vermoegenChart($("#chVerm"), r);
      let summeRaus = 0;
      const raus = r.jahre.map(j => (summeRaus += Math.max(0, j.cfNach)));
      const letztes = r.jahre[r.jahre.length - 1];
      $("#ausVerm").textContent = `Bis ${letztes.jahr} wächst dein Anteil am Haus auf ${eur(letztes.ekObjekt)}${raus[raus.length - 1] > 0 ? `, dazu kommen ${eur(raus[raus.length - 1])} Überschüsse` : ""}. Die Restschuld sinkt auf ${eur(letztes.restschuld)}.`;
      const cfs = r.jahre.map(j => j.cfNach), minus = cfs.filter(v => v < 0).length;
      const plusAb = r.jahre.find((j, i) => cfs.slice(i).every(v => v >= 0));
      $("#ausCf").textContent = !minus ? `Jedes Jahr bleibt nach Steuer etwas übrig, im ersten Jahr ${eur(cfs[0] / 12)} im Monat.`
        : minus === cfs.length ? `Du zahlst jedes Jahr drauf, im Schnitt ${eur(-cfs.reduce((a, v) => a + v, 0) / cfs.length / 12)} im Monat nach Steuer.`
        : plusAb && plusAb !== r.jahre[0] ? `Bis ${plusAb.jahr - 1} zahlst du in ${minus} ${minus === 1 ? "Jahr" : "Jahren"} drauf, ab ${plusAb.jahr} bleibt jedes Jahr etwas übrig.`
        : `In ${minus} von ${cfs.length} Jahren zahlst du drauf, meist wegen Investitionen oder Leerstand.`;
      renditeGraphen(r);
      cashflowChart($("#chCf"), r);

      // Zerlegung des Zuwachses
      const kp = r.kaufpreis, letzt = r.jahre[r.jahre.length - 1];
      const tilgung = r.darlehen - letzt.restschuld;
      const wertzuwachs = r.verkaufswert - kp;
      const steuer = -r.summeSteuer - r.spekSteuer;
      const cfVor = r.jahre.reduce((s, j) => s + j.cfVor + j.tilgung, 0);   // Überschuss vor Tilgung
      const kaufNeben = -(r.nebenkosten + r.e.renovierung);
      const verkauf = -(r.verkaufswert * r.e.verkaufskosten / 100) - r.vfe;
      const posten = [
        ["Wertsteigerung", wertzuwachs], ["Miete minus Kosten und Zinsen", cfVor], ["Steuereffekt", steuer],
        ["Kaufnebenkosten und Renovierung", kaufNeben], [r.vfe > 0 ? "Verkaufskosten und Vorfälligkeit" : "Verkaufskosten", verkauf],
      ];
      const max = Math.max(...posten.map(p => Math.abs(p[1])), 1);
      const groesst = posten.slice().sort((a, b) => b[1] - a[1])[0];
      $("#ausQuellen").textContent = r.zuwachs > 0 && groesst[1] > 0 ? `Am meisten bringt: ${groesst[0]} (${vz(groesst[1])}, ${pct(groesst[1] / Math.max(1, posten.filter(x => x[1] > 0).reduce((a, x) => a + x[1], 0)), 0)} von allem, was reinkommt).`
        : `Unterm Strich ${vz(r.zuwachs)}: Die Kosten sind größer als das, was reinkommt.`;
      $("#quellen").innerHTML = `<div class="balken">${posten.map(([n, v]) => `<div class="zeile"><span>${n}</span><span class="spur"><i style="width:${Math.abs(v) / max * 100}%;background:${v >= 0 ? "var(--gut)" : "var(--schlecht)"}"></i></span><span class="zahl ${cls(v)}" style="text-align:right">${vz(v)}</span></div>`).join("")}
        <div class="zeile" style="border-top:1px solid var(--rand);padding-top:6px"><b>Zuwachs</b><span></span><b class="zahl ${cls(r.zuwachs)}" style="text-align:right">${vz(r.zuwachs)}</b></div></div>
        <p class="leise" style="font-size:12px;margin:8px 0 0">Tilgung ist kein Gewinn, sondern Sparen: ${eur(tilgung)} hast du von der Bank zurückgekauft, das steckt im Vermögen, aber auch in deinen Zahlungen.</p>`;
      $("#hinweise").innerHTML = r.hinweise.length     // Warnungen zuerst
        ? r.hinweise.slice().sort((a, b) => (b[0] === "warn") - (a[0] === "warn")).map(([art, t]) => `<div class="hinweis ${art}">${t}${hinweisSprung(t)}</div>`).join("")
        : `<div class="hinweis">Keine Auffälligkeiten in den Eingaben.</div>`;
    },

    einheiten(box, r) {
      const E = r.einheiten, N = r.e.jahre, x0 = r.e.startjahr, endJahr = x0 + N - 1, ms = r.e.mietsteigerung / 100;
      if (!E.length) { box.innerHTML = `<div class="karte">Keine Mieterliste. ${sprungKnopf("Einheiten anlegen", "abschnitt|Mieterliste")}</div>`; return; }
      if (!E.some(u => u.id === einheitGewaehlt)) einheitGewaehlt = E[0].id;
      const sum = f => E.reduce((s, u) => s + (f(u) || 0), 0);
      const z1 = v => alsText(Math.round(v * 10) / 10);
      const vertragText = u => ({ "558": "§558", pauschal: `pauschal ${alsText(r.e.mietsteigerung)} %`, index: `Index ${alsText(u.satz)} %`, staffel: `Staffel +${eur(u.satz)}`, fest: "fest" }[u.modus]);
      const avg = u => u.miete > 0 && u.mieteEnde > 0 ? Math.pow(u.mieteEnde / u.miete, 1 / N) - 1 : null;
      const faktorAnteil = u => u.mieteJetzt > 0 && u.kaufpreisAnteil > 0 ? u.kaufpreisAnteil / (12 * u.mieteJetzt) : null;
      const zeile = u => { const n = u.naechste, a = avg(u), fa = faktorAnteil(u);
        return `<tr class="klick${u.id === einheitGewaehlt ? " markiert" : ""}" data-id="${esc(u.id)}">
          <td>${esc(u.name)}${u.leer ? ' <span class="etikett">leer</span>' : ""}</td><td class="leise">${vertragText(u)}</td>
          <td>${alsText(u.flaeche)} m²</td><td>${u.leer ? `<span class="leise" title="erwartete Miete">(${eur(u.miete)})</span>` : eur(u.miete)}</td><td>${qm(u.miete, u.flaeche)}</td>
          <td>${u.vmStart > 0 ? qm(u.vmStart, u.flaeche) : "–"}</td>
          <td class="${u.potenzial > 0.5 ? "gut" : u.potenzial < -0.5 ? "neg" : ""}">${u.potenzial == null ? "–" : vz(u.potenzial)}</td>
          <td class="umbruch">${n ? `${n.datum} · ${eur(n.neu)}` : u.modus === "558" ? `<span class="leise">ab ${u.fruehDatum}</span>` : "–"}</td>
          <td>${eur(u.mieteEnde)}</td><td>${qm(u.mieteEnde, u.flaeche)}</td><td>${a == null ? "–" : pct(a)}</td>
          <td>${u.leerMonate ? z1(u.leerMonate) : "–"}</td><td>${fa ? z1(fa) : "–"}</td></tr>`; };
      const vmSumme = sum(u => u.vmStart), mieteVm = sum(u => u.vmStart > 0 ? u.miete : 0);
      box.innerHTML = `<div class="karte"><h3>Mieterliste</h3><p class="leise">Klick auf eine Zeile zeigt die Einheit einzeln. Nächste Erhöhung nach §558: bis zur Vergleichsmiete frühestens 15 Monate nach der letzten, sonst alle 3 Jahre um die vollen ${r.kappung} % (Index/Staffel: 12 Monate). Faktor anteilig: Kaufpreis nach Fläche geteilt durch die Jahresmiete der Einheit, zeigt, wo die Miete unter Wert liegt.</p>
        <div class="tabelle-wrap lang umbruch-erste" id="tabEinheiten"><table><thead><tr><th>Einheit</th><th>Vertrag</th><th>Fläche</th><th>Miete jetzt</th><th>€/m²</th><th>Vergleichsm.</th><th>Potenzial/M</th><th>Nächste Erhöhung</th><th>Miete 12/${endJahr}</th><th>€/m²</th><th>Ø p. a.</th><th>Leer (M)</th><th>Faktor anteilig</th></tr></thead>
        <tbody>${E.map(zeile).join("")}</tbody>
        <tfoot><tr class="markiert"><td>Summe</td><td></td><td>${alsText(Math.round(sum(u => u.flaeche) * 10) / 10)} m²</td><td>${eur(sum(u => u.mieteJetzt))}</td><td>${qm(sum(u => u.mieteJetzt), sum(u => u.flaeche))}</td>
          <td>${vmSumme > 0 ? qm(vmSumme, sum(u => u.vmStart > 0 ? u.flaeche : 0)) : "–"}</td><td class="${vmSumme - mieteVm > 0.5 ? "gut" : ""}">${vmSumme > 0 ? vz(vmSumme - mieteVm) : "–"}</td><td></td>
          <td>${eur(sum(u => u.mieteEnde))}</td><td>${qm(sum(u => u.mieteEnde), sum(u => u.flaeche))}</td><td></td><td>${z1(sum(u => u.leerMonate))}</td><td>${r.kz.faktor ? z1(r.kz.faktor) : "–"}</td></tr></tfoot></table></div>
        ${Math.abs(r.kz.mieteSoll - r.e.kaltmiete) > 0.5 ? `<p class="leise klein" style="margin:8px 0 0">Ist-Miete ${eur(r.e.kaltmiete)}/M, voll vermietet ${eur(r.kz.mieteSoll)}/M. Faktor ${r.kz.faktor ? z1(r.kz.faktor) : "–"} (Ist) bzw. ${r.kz.faktorSoll ? z1(r.kz.faktorSoll) : "–"} (voll vermietet).</p>` : ""}</div>
        <div class="zwei">
          <div class="karte"><h3>Kaltmiete je Einheit</h3><p class="leise">Durchschnitt pro Monat im Jahr, nach Leerstand.</p><div id="chEinhMiete"></div></div>
          <div class="karte"><h3>Miete pro m²</h3><p class="leise">Vertragsmiete im Dezember. Wohnungen mit Vergleichsmiete laufen auf den Mietspiegel zu.</p><div id="chEinhQm"></div></div>
        </div>
        <div class="karte" id="einheitDetail"></div>`;
      kompakt($("#tabEinheiten"), [1, 2, 4, 5, 8, 9, 10, 11, 12]);   // am Handy: Einheit, Miete, Potenzial, nächste Erhöhung
      const xs = r.jahre.map(j => j.jahr), farbe = i => EINHEIT_FARBEN[i % EINHEIT_FARBEN.length];
      linienChart($("#chEinhMiete"), E.map((u, i) => ({ name: u.name, werte: u.jahresMiete.map(v => v / 12), farbe: farbe(i), dick: u.id === einheitGewaehlt ? 3 : 1.5 })), xs, { titel: "Kaltmiete je Einheit", null: true });
      const mitFl = E.map((u, i) => ({ u, i })).filter(x => x.u.flaeche > 0);
      linienChart($("#chEinhQm"), mitFl.map(({ u, i }) => ({ name: u.name, werte: r.jahre.map(j => u.soll[j.t * 12] / u.flaeche), farbe: farbe(i), dick: u.id === einheitGewaehlt ? 3 : 1.5 })), xs,
        { titel: "Miete pro m²", format: v => v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €/m²", achse: v => v.toLocaleString("de-DE", { maximumFractionDigits: 1 }) + " €" });

      // Einzelansicht
      const u = E.find(x => x.id === einheitGewaehlt), n = u.naechste, a = avg(u), fa = faktorAnteil(u);
      const gesamtMiete = sum(x => x.jahresMiete.reduce((s, v) => s + v, 0)), eigene = u.jahresMiete.reduce((s, v) => s + v, 0);
      const kach = [
        ["Miete jetzt", u.leer ? "leer" : eur(u.miete), u.leer ? `erwartet ${eur(u.miete)}/M` : qm(u.miete, u.flaeche), ""],
        ["Vergleichsmiete", u.vmStart > 0 ? eur(u.vmStart) : "–", u.vmStart > 0 ? `${qm(u.vmStart, u.flaeche)} · ${u.potenzial >= 0 ? "Potenzial" : "darüber"} ${eur(Math.abs(u.potenzial))}/M` : "nicht eingetragen", u.potenzial > 0.5 ? "gut" : ""],
        ["Nächste Erhöhung", n ? n.datum : u.modus === "558" ? `ab ${u.fruehDatum}` : "–", n ? `auf ${eur(n.neu)}${n.alt > 0 ? ` (+${pct(n.neu / n.alt - 1, 0)})` : ""}${/gekappt/.test(n.anlass) ? ", gekappt" : ""}` : u.modus === "558" ? "lohnt im Zeitraum nicht" : vertragText(u), ""],
        [`Miete 12/${endJahr}`, eur(u.mieteEnde), `${qm(u.mieteEnde, u.flaeche)}${a != null ? ` · Ø ${pct(a)} p. a.` : ""}`, ""],
        ["Mieteinnahmen", eur(eigene), `${N} Jahre · ${gesamtMiete > 0 ? pct(eigene / gesamtMiete, 0) : "–"} vom Haus${u.leerMonate ? ` · ${z1(u.leerMonate)} M leer` : ""}`, ""],
        ["Kaufpreis anteilig", u.kaufpreisAnteil > 0 ? eur(u.kaufpreisAnteil) : "–", fa ? `nach Fläche · Faktor ${z1(fa)}` : "nach Fläche", ""],
      ];
      const det = $("#einheitDetail");
      det.innerHTML = `<div class="kopfzeile"><h3>Einzelansicht</h3><div class="kopf-rechts">${sprungKnopf("Bearbeiten", `einheit|${u.id}`)}<div class="eingabe" style="width:auto"><select id="einheitWahl" aria-label="Einheit">${E.map(x => `<option value="${esc(x.id)}"${x.id === u.id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></div></div></div>
        <p class="leise klein">${einheitSatz(u, r)}</p>
        <div class="kacheln">${kach.map(([t, w, s, c]) => `<div class="kachel"><div class="t">${t}</div><div class="w ${c}">${w}</div><div class="u">${s}</div></div>`).join("")}</div>
        <div id="chEinheit"></div>
        <h4 style="margin-top:14px">Mietverlauf</h4>
        ${u.ereignisse.length ? `<div class="tabelle-wrap" id="tabMietverlauf"><table><thead><tr><th>Ab</th><th>Anlass</th><th>vorher</th><th>danach</th><th>€/m²</th><th>Änderung</th></tr></thead><tbody>
          ${u.ereignisse.map(x => `<tr><td>${x.datum}</td><td class="umbruch" style="text-align:left">${esc(x.anlass)}</td><td>${eur(x.alt)}</td><td>${eur(x.neu)}</td><td>${qm(x.neu, u.flaeche)}</td><td class="${x.neu < x.alt ? "neg" : ""}">${x.alt > 0 ? (x.neu >= x.alt ? "+" : "") + pct(x.neu / x.alt - 1) : "–"}</td></tr>`).join("")}</tbody></table></div>`
          : `<p class="leise" style="margin:0">${u.modus === "pauschal" ? `Keine einzelnen Schritte: steigt jedes Jahr um ${alsText(r.e.mietsteigerung)} %.` : "Keine Änderung im Zeitraum."}</p>`}`;
      const M = N * 12, px = i => x0 + (i - 1) / 12, punkte = arr => Array.from({ length: M }, (_, k) => ({ x: px(k + 1), y: arr(k + 1), anzeige: eur(arr(k + 1)) }));
      const reihen = [{ name: "Miete (Vertrag)", farbe: "var(--linie1)", dick: 2.5, punkte: punkte(i => u.soll[i]) },
        { name: "erhalten (nach Leerstand)", farbe: "var(--linie2)", dick: 1.5, strich: true, punkte: punkte(i => u.kalt[i]) }];
      if (u.vmStart > 0) reihen.push({ name: "Vergleichsmiete", farbe: "var(--leise)", dick: 1.5, strich: true, punkte: punkte(i => u.vmStart * Math.pow(1 + ms, Math.ceil(i / 12) - 1)) });
      zeitChart($("#chEinheit"), reihen, x0, x0 + N, { titel: `${u.name}: Miete pro Monat`, format: eur, achse: "euro", kopf: x => r.monatText(Math.round((x - x0) * 12) + 1),
        marken: u.ereignisse.filter(x => !/Index/.test(x.anlass)).map(x => ({ x: px(x.idx), kurz: /§558/.test(x.anlass) ? "§558" : /Auszug/.test(x.anlass) ? "Auszug" : /Neuverm/.test(x.anlass) ? "neu" : /Szenario/.test(x.anlass) ? x.anlass.replace("Szenario: ", "") : /Staffel/.test(x.anlass) ? "Staffel" : "§559", text: `${x.datum} ${x.anlass}: ${eur(x.alt)} → ${eur(x.neu)}`,
          tick: /§558/.test(x.anlass), farbe: /§558/.test(x.anlass) ? "var(--linie1)" : undefined })) });
      const waehlen = id => { einheitGewaehlt = id; TABS.einheiten(box, r); };
      $("#einheitWahl").addEventListener("change", ev => waehlen(ev.target.value));
      box.querySelectorAll("tr[data-id]").forEach(tr => tr.addEventListener("click", () => { waehlen(tr.dataset.id); $("#einheitDetail").scrollIntoView({ behavior: "smooth", block: "start" }); }));
    },

    jahre(box, r) {
      const spalten = [["jahr", "Jahr"], ["miete", "Miete"], ["kosten", "Kosten"], ["invest", "Invest."], ["kreditNeu", "Neuer Kredit"], ["zins", "Zinsen"], ["tilgung", "Tilgung"], ["afa", "AfA"], ["renov", "Erhaltung"],
        ["vuv", "Ergebnis V+V"], ["steuer", "Steuereffekt"], ["cfVor", "CF vor St."], ["cfNach", "CF nach St."], ["restschuld", "Restschuld"], ["wert", "Wert"], ["ekObjekt", "Dein Anteil"]];
      // Am Handy Kernspalten: Jahr, Miete, Steuereffekt, CF nach Steuer, dein Anteil. Invest., Kredit und Erhaltung nur, wenn es sie gibt
      const neben = spalten.map(([k], i) => ["kosten", "zins", "tilgung", "afa", "vuv", "cfVor", "restschuld", "wert"].includes(k)
        || (["invest", "kreditNeu", "renov"].includes(k) && r.jahre.every(j => !j[k])) ? i : -1).filter(i => i >= 0);
      const zeile = j => `<tr${j.t === r.e.d1Bindung ? ' class="markiert" title="Ende der Zinsbindung"' : ""}>${spalten.map(([k]) => {
        const v = j[k]; if (k === "jahr") return `<td>${v}${j.leer ? ` <span class="leise" title="Leerstand">(${j.leer} M leer)</span>` : ""}</td>`;
        const anz = k === "steuer" ? -v : v;
        if (["invest", "renov", "kreditNeu"].includes(k) && !v) return `<td class="leise">–</td>`;
        return `<td class="${anz < 0 && ["vuv", "cfVor", "cfNach", "steuer"].includes(k) ? "neg" : ""}">${eur(anz)}</td>`;
      }).join("")}</tr>`;
      box.innerHTML = `<div class="karte"><h3>Jahr für Jahr</h3><p class="leise">Steuereffekt: positiv = Ersparnis, negativ = Mehrsteuer. Fett: Ende der Zinsbindung. Im letzten Jahr kommt der Verkauf dazu.</p>
        <div class="tabelle-wrap lang" id="tabJahre"><table><thead><tr>${spalten.map(s => `<th>${s[1]}</th>`).join("")}</tr></thead><tbody>${r.jahre.map(zeile).join("")}</tbody></table></div></div>
        <div class="karte"><h3>Verkauf zum ${r.verkaufDatum} nach ${r.e.jahre} Jahren</h3><table><tbody>
          <tr><td>Verkaufspreis${r.leerVerkauf ? ` (nach Auszug: ${alsText(r.e.leerFaktor)} × ${eur(r.leerVerkauf.miete * 12)} JNKM)` : ""}</td><td>${eur(r.verkaufswert)}</td></tr>
          <tr><td>− Verkaufskosten</td><td>${eur(-r.verkaufswert * r.e.verkaufskosten / 100)}</td></tr>
          ${r.vfe > 0 ? `<tr><td>− Vorfälligkeitsentschädigung (geschätzt)</td><td>${eur(-r.vfe)}</td></tr>` : ""}
          <tr><td>− Restschuld</td><td>${eur(-r.restMonat[r.endIdx])}</td></tr>
          <tr><td>− Steuer auf Veräußerungsgewinn ${r.steuerfrei ? "(steuerfrei nach 10 Jahren)" : ""}</td><td>${eur(-r.spekSteuer)}</td></tr>
          <tr class="markiert"><td>Bleibt dir</td><td>${eur(r.nettoVerkauf)}</td></tr></tbody></table></div>`;
      kompakt($("#tabJahre"), neben);
    },

    stress(box, r) {
      const st = I.stresstest(r.e);
      // Raster plus die eigenen Annahmen, damit die aktuelle Rechnung als Zelle darin vorkommt
      const mitEigen = (liste, v) => [...new Set(liste.concat(Number.isFinite(+v) ? [+v] : []))].sort((a, b) => a - b);
      const hm = I.heatmap(r.e, mitEigen([0, 1, 2, 3, 4], r.e.wertsteigerung), mitEigen([0, 1, 2, 3], r.e.mietsteigerung));
      // Farbe nach demselben Maßstab wie das Urteil: Vorsprung gegen den ETF nach Steuer im Verhältnis zum eingesetzten Geld
      const farbe = x => {
        const basis = x.ekEinsatz + x.zuzahlungen, rel = basis > 0 ? x.vorsprung / basis : 0;
        if (x.zuwachs < 0 || rel < -0.05) return `color-mix(in srgb, var(--schlecht) ${Math.round(14 + Math.min(1, (-0.05 - rel) / 0.3) * 36)}%, var(--flaeche))`;
        if (rel < 0.10) return "color-mix(in srgb, var(--mittel) 22%, var(--flaeche))";
        return `color-mix(in srgb, var(--gut) ${Math.round(14 + Math.min(1, (rel - 0.10) / 0.4) * 36)}%, var(--flaeche))`;
      };
      const zelle = (x, w, m) => `<td class="${w === r.e.wertsteigerung && m === r.e.mietsteigerung ? "eigen" : ""}" style="background:${farbe(x)}" title="${x.vorsprung >= 0 ? "+" : "−"}${eur(Math.abs(x.vorsprung))} gegen den ETF nach Steuer">${x.rendite == null ? "–" : pct(x.rendite)}</td>`;
      const schlechter = st.slice(1).filter(s => s.r.vorsprung < 0), verlust = st.slice(1).filter(s => s.r.zuwachs < 0);
      const haertest = st.slice(1).reduce((m, s) => !m || (s.r.rendite ?? -9) < (m.r.rendite ?? -9) ? s : m, null);
      box.innerHTML = `<div class="karte"><h3>Stresstest</h3><p class="aussage">${schlechter.length ? `In ${schlechter.length} von ${st.length - 1} Fällen wäre der ETF besser${verlust.length ? `, in ${verlust.length} machst du Verlust` : ""}.` : "Auch wenn es schlechter läuft, bleibt das Objekt vor dem ETF."}${haertest ? ` Am härtesten trifft dich „${esc(haertest.name)}“ mit ${haertest.r.rendite == null ? "–" : pct(haertest.r.rendite)} Rendite.` : ""}</p>
        <details class="methode"><summary>Wie gerechnet?</summary><p>Was passiert, wenn es schlechter läuft als gedacht. Maximale Zuzahlung ist der schlechteste Monat im laufenden Betrieb, ohne einmalige Investitionen. Mietausfall und Instandhaltung stehen nur hier, nicht im Cashflow.</p></details>
        <div class="tabelle-wrap lang umbruch-erste" id="tabStress"><table><thead><tr><th>Szenario</th><th>Rendite (IRR)</th><th>CF Monat 1</th><th>Max. Zuzahlung/Monat</th><th>Zuwachs</th><th>vs. ETF</th></tr></thead><tbody>
        ${st.map((s, i) => `<tr${i === 0 ? ' class="markiert"' : ""}><td>${s.name}</td><td class="${s.r.rendite < 0 ? "neg" : ""}">${s.r.rendite == null ? "–" : pct(s.r.rendite)}</td><td class="${s.r.kz.cfNachMonat1 < 0 ? "neg" : ""}">${eur(s.r.kz.cfNachMonat1)}</td><td>${eur(s.r.kz.maxZuzahlungMonat)}</td><td class="${s.r.zuwachs < 0 ? "neg" : ""}">${vz(s.r.zuwachs)}</td><td class="${s.r.vorsprung < 0 ? "neg" : ""}">${vz(s.r.vorsprung)}</td></tr>`).join("")}
        </tbody></table></div></div>
        <div class="karte"><h3>Rendite nach Wert- und Mietsteigerung</h3><p class="aussage">Grün ist deutlich besser als der ETF nach Steuer, gelb ungefähr gleich, rot schlechter. Umrandet ist deine Rechnung.</p>
        <details class="methode"><summary>Wie gerechnet?</summary><p>IRR aufs Eigenkapital nach Steuern. Die Farbe zeigt nur den Abstand zum ETF nach Steuer, mit denselben Grenzen wie im Urteil. Das Urteil prüft zusätzlich, ob der Gewinn auch ohne Wertsteigerung trägt, deshalb kann deine Zelle grün und das Urteil gelb sein.</p></details>
        <div class="tabelle-wrap"><table class="heat"><thead><tr><th>${r.e.bewertung === "faktor" ? "Faktoränd." : "Wert"} ↓ · Miete →</th>${hm.spalten.map(m => `<th>${alsText(m)} %</th>`).join("")}</tr></thead><tbody>
        ${hm.zeilen.map((w, i) => `<tr><th>${alsText(w)} %</th>${hm.werte[i].map((x, j) => zelle(x, w, hm.spalten[j])).join("")}</tr>`).join("")}
        </tbody></table></div></div>`;
      kompakt($("#tabStress"), [2, 3, 4]);     // am Handy: Szenario, IRR, vs. ETF (mit Max. Zuzahlung passte vs. ETF nicht mehr ins Bild)
    },

    szenarien(box, r) {
      const alle = I.szenarienVergleich(r.e), akt = r.e.szenario;
      const xs = r.jahre.map(j => j.jahr), bindung = bindungMarke(r);
      const vorlagen = SZENARIO_VORLAGEN(r.e);
      box.innerHTML = `<div class="karte"><h3>Szenarien im Vergleich</h3><p class="leise">Jedes Szenario mit seinen Ereignissen, seinem Kaufpreis und seinen Abweichungen (z. B. Verkäuferdarlehen), sonst gleiche Annahmen. Klick auf eine Zeile macht das Szenario zur Hauptrechnung. ${sprungKnopf("Szenarien bearbeiten", "abschnitt|Szenarien")}</p>
        <div class="tabelle-wrap umbruch-erste" id="tabSzenarien"><table><thead><tr><th>Szenario</th><th>Miete ${xs[0]}</th><th>Miete ${xs[xs.length - 1]}</th><th>Leerstand</th><th>Invest. gesamt</th><th>EK beim Kauf</th><th>CF ${xs[0]}/M</th><th>Max. Zuzahlung/M</th><th>IRR</th><th>Zuwachs</th><th>vs. ETF</th></tr></thead><tbody>
        ${alle.map(x => { const j = x.r.jahre; return `<tr class="klick${x.i === r.e.szenario ? " markiert" : ""}" data-i="${x.i}"><td><i class="serie" style="background:${szFarbe(x.i, akt)}"></i>${esc(x.name)}</td><td>${eur(j[0].mieteMonat)}</td><td>${eur(j[j.length - 1].mieteMonat)}</td>
          <td>${(l => l >= 0.05 ? alsText(Math.round(l * 10) / 10) + " M" : "–")(j.reduce((s, y) => s + y.leer, 0))}</td><td>${eur(x.r.investSumme)}</td><td>${eur(x.r.ekEinsatz)}</td>
          <td class="${x.r.kz.cfNachMonat1 < 0 ? "neg" : ""}">${eur(x.r.kz.cfNachMonat1)}</td><td>${eur(x.r.kz.maxZuzahlungMonat)}</td>
          <td class="${x.r.rendite < 0 ? "neg" : ""}">${x.r.rendite == null ? "–" : pct(x.r.rendite)}</td><td class="${x.r.zuwachs < 0 ? "neg" : ""}">${vz(x.r.zuwachs)}</td><td class="${x.r.vorsprung < 0 ? "neg" : ""}">${vz(x.r.vorsprung)}</td></tr>`; }).join("")}
        </tbody></table></div>
        ${vorlagen.some(v => !alle.some(x => x.name === v.name)) ? `<div class="liste-leiste vorlagen"><span class="leise">${alle.length < 2 ? "Noch keine Szenarien. Typische Fälle:" : "Dazunehmen:"}</span>
          ${vorlagen.map((v, i) => alle.some(x => x.name === v.name) ? "" : `<button type="button" class="klein" data-vorlage="${i}" title="${esc((v.abweichungen ? ["eigene Annahmen: " + Object.keys(v.abweichungen).join(", ")] : []).concat(v.schritte.map(st => st.art === "erhoehung" ? `Mieterhöhung ${st.jahr} um ${alsText(st.prozent)} %` : `Auszug ${st.jahr}, ${alsText(st.leerMonate)} Monate leer, Renovierung ${eur(st.renovierung)}`)).join(", "))}">+ ${esc(v.name)}</button>`).join("")}</div>` : ""}</div>
        <div class="zwei">
          <div class="karte"><h3>Kaltmiete pro Monat</h3><div id="chSzMiete"></div></div>
          <div class="karte"><h3>Cashflow nach Steuer pro Jahr</h3><p class="leise">Einbrüche sind Leerstand, Renovierung oder Investitionen.</p><div id="chSzCf"></div></div>
        </div>
        <div class="karte"><h3>Geplante Maßnahmen${r.e.szenario >= 0 ? ` (inkl. „${esc(r.e.szenarien[r.e.szenario].name)}“)` : ""}</h3>
          <p class="leise">So werden sie gerechnet. Herstellungskosten erhöhen die AfA-Basis ab dem Jahr der Maßnahme und mindern beim Verkauf innerhalb von 10 Jahren den Gewinn. Die Wertsteigerung des Objekts bleibt davon unberührt, das ist vorsichtig.</p>
          ${r.massnahmen.length ? `<div class="tabelle-wrap umbruch-erste" id="tabMassnahmen"><table><thead><tr><th>Maßnahme</th><th>Jahr</th><th>Betrag</th><th>Bezahlt aus</th><th>Steuerlich</th><th>Mieterhöhung</th></tr></thead><tbody>
          ${r.massnahmen.slice().sort((a, b) => a.jahr - b.jahr).map(m => `<tr><td>${esc(m.name || "–")}</td><td>${m.jahr}</td><td>${eur(m.betrag)}</td><td>${m.zahlung === "ruecklage" ? "Rücklage" : "eigenes Geld"}</td>
            <td>${m.zahlung === "ruecklage" ? "über Hausgeld erfasst" : m.behandlung === "herstellung" ? (m.steuer === "erhaltung" ? "AfA (15-%-Grenze!)" : "AfA") : m.behandlung === "denkmal" ? "Denkmal-AfA 9 %/7 %" : m.verteilen > 1 ? `je ${eur(m.betrag / m.verteilen)} über ${m.verteilen} Jahre` : "sofort"}</td>
            <td>${m.umlageMonat ? `+${eur(m.umlageMonat)}/M ab ${m.jahr + 1}` : "–"}</td></tr>`).join("")}</tbody></table></div>` : `<p class="leise" style="margin:0">Keine, z. B. Dach, Heizung, Stränge. ${sprungKnopf("Maßnahme eintragen", "abschnitt|Investitionen & Nachbeleihung")}</p>`}</div>`;
      kompakt($("#tabSzenarien"), [1, 2, 3, 4, 7, 9]);   // am Handy: Szenario, EK, Cashflow, IRR, vs. ETF
      kompakt($("#tabMassnahmen"), [3, 4]);              // am Handy: Maßnahme, Jahr, Betrag, Mieterhöhung
      linienChart($("#chSzMiete"), alle.map(x => ({ name: x.name, werte: x.r.jahre.map(j => j.mieteMonat), farbe: szFarbe(x.i, akt), dick: szDicke(x.i, akt) })), xs, { titel: "Miete" });
      linienChart($("#chSzCf"), alle.map(x => ({ name: x.name, werte: x.r.jahre.map(j => j.cfNach), farbe: szFarbe(x.i, akt), dick: szDicke(x.i, akt) })), xs, { titel: "Cashflow", null: true, marken: bindung ? [bindung] : [] });
      box.querySelectorAll("tr[data-i]").forEach(tr => tr.addEventListener("click", () => { aktuell.eingaben.szenario = +tr.dataset.i; geaendert(true); }));
      // Vorlage: anlegen, aber nicht aktiv schalten (das Urteil soll sich nicht still ändern). Gibt es sie schon, nur die Zeile zeigen
      box.querySelectorAll("[data-vorlage]").forEach(b => b.addEventListener("click", () => {
        const v = vorlagen[+b.dataset.vorlage], liste = aktuell.eingaben.szenarien = aktuell.eingaben.szenarien || [];
        let i = liste.findIndex(s => s.name === v.name);
        if (i < 0) { i = szenarioAnlegen(aktuell.eingaben, v); geaendert(true); toast(`„${v.name}“ ist angelegt. Klick auf die Zeile rechnet damit.`); }
        else toast(`„${v.name}“ gibt es schon.`);
        const tr = $(`#tab-szenarien tr[data-i="${i}"]`);
        if (tr) { tr.classList.remove("blinkt"); void tr.offsetWidth; tr.classList.add("blinkt"); }
      }));
    },

    steuer(box, r) {
      const e = r.e, s = r.steuerJetzt, j1 = r.jahre[0];
      const afaText = { linear2: "linear 2&nbsp;% (50&nbsp;Jahre)", linear25: "linear 2,5&nbsp;% (40&nbsp;Jahre)", linear3: "linear 3&nbsp;% (33&nbsp;Jahre)", degressiv5: "degressiv 5&nbsp;% vom Restwert, Wechsel zu linear" }[r.afaArt];
      box.innerHTML = `<div class="zwei">
        <div class="karte"><div class="kopfzeile"><h3>Deine Steuer heute</h3><button type="button" class="klein" id="steuerAendern">Steuerdaten ändern</button></div><p class="leise">Tarif 2026 (§32a EStG), ${e.veranlagung === "zusammen" ? "Zusammenveranlagung" : "Einzelveranlagung"}, zvE ${eur(e.zve)}. Gilt für alle Objekte und steht im Profil.</p>
          <table><tbody><tr><td>Einkommensteuer</td><td>${eur(s.est)}</td></tr><tr><td>Solidaritätszuschlag</td><td>${eur(s.soli)}</td></tr>
          <tr><td>Kirchensteuer</td><td>${eur(s.kist)}</td></tr><tr class="markiert"><td>Gesamt</td><td>${eur(s.gesamt)}</td></tr>
          <tr><td>Durchschnittssatz</td><td>${pct(s.gesamt / Math.max(1, e.zve))}</td></tr><tr><td>Grenzsteuersatz</td><td>${pct(r.kz.grenzsteuersatz)}</td></tr></tbody></table>
          <p class="leise" style="font-size:12px;margin-top:8px">Der Steuereffekt wird jedes Jahr exakt als Differenz „mit und ohne Immobilie“ gerechnet, nicht pauschal mit dem Grenzsatz. Das zählt vor allem nahe der Soli-Freigrenze.</p></div>
        <div class="karte"><h3>Abschreibung</h3>
          <table><tbody><tr><td>Anschaffungskosten Gebäude</td><td>${eur(r.gebaeudeAK)}</td></tr><tr><td>Anschaffungskosten Boden (keine AfA)</td><td>${eur(r.bodenAK)}</td></tr>
          ${r.inventarAK ? `<tr><td>Küche/Möbel (10 Jahre)</td><td>${eur(r.inventarAK)}</td></tr>` : ""}
          <tr><td>Methode</td><td class="text">${afaText}${e.afaManuell != null ? ` · Gutachten ${alsText(e.afaManuell)} %` : ""}${r.sonderOk ? " + §7b 5 % (4 Jahre)" : ""}</td></tr>
          <tr><td>AfA im 1. Jahr</td><td>${eur(j1.afa)}</td></tr><tr><td>AfA über ${e.jahre} Jahre</td><td>${eur(r.afaSumme)}</td></tr>
          ${r.anschaffungsnah ? `<tr><td>Renovierung</td><td class="text">wird mit abgeschrieben (15-%-Grenze)</td></tr>` : r.renovSofort ? `<tr><td>Renovierung sofort absetzbar (Jahr 1)</td><td>${eur(r.renovSofort)}</td></tr>` : ""}
          </tbody></table></div></div>
        <div class="karte"><h3>Steuerliches Ergebnis Jahr 1</h3><table><tbody>
          <tr><td>Mieteinnahmen (nach Ausfall)</td><td>${eur(j1.miete)}</td></tr><tr><td>− Bewirtschaftung und Werbungskosten</td><td>${eur(-j1.kosten)}</td></tr>
          <tr><td>− Schuldzinsen</td><td>${eur(-j1.zins)}</td></tr><tr><td>− AfA</td><td>${eur(-j1.afa)}</td></tr>${j1.renov ? `<tr><td>− Erhaltungsaufwand</td><td>${eur(-j1.renov)}</td></tr>` : ""}
          <tr class="markiert"><td>Einkünfte aus Vermietung</td><td>${eur(j1.vuv)}</td></tr><tr><td>${j1.steuer < 0 ? "Steuerersparnis" : "Mehrsteuer"}</td><td>${eur(Math.abs(j1.steuer))}</td></tr></tbody></table>
          <p class="leise" style="font-size:12px;margin-top:8px">Die Steuerersparnis ist kein Geschenk: Du sparst ${pct(r.kz.grenzsteuersatz, 0)} von einem Verlust, den du vorher selbst getragen hast. Die Tilgung ist nicht absetzbar. Rücklagen im Hausgeld zählen streng genommen erst beim Verbrauch, hier vereinfacht sofort.</p></div>`;
      $("#steuerAendern").addEventListener("click", () => profilOeffnen("zve"));
    },

    // Alle Objekte: Name mit Ampel und Szenario in der ersten Spalte, dann IRR und vs. ETF (Paket 2: vorher lagen sie
    // selbst bei 1440 px hinter der breiten Szenario-Spalte). Sortieren per Klick auf den Kopf, am Handy als Karten
    vergleich(box) {
      if (!objekte.length) { box.innerHTML = `<div class="karte">Noch keine gespeicherten Objekte.</div>`; return; }
      // Das offene Objekt mit den aktuellen Eingaben (die Kopie in objekte[] ist bis zum Speichern alt). Gemerkt werden nur die Zahlen
      const zeilen = objekte.map(o => {
        const ein = aktuell && o.id === aktuell.id ? aktuell.eingaben : o.eingaben;
        return Object.assign({ o }, gemerkt("vgl", ein, () => {
          const r = I.rechnen(ein), k = r.kz;
          return { klasse: urteilBewerten(r).klasse, sz: r.e.szenario >= 0 ? r.e.szenarien[r.e.szenario].name + (k.szJahr ? ` (ab ${k.szJahr})` : "") : "Wie gehabt",
            irr: r.rendite, etf: r.vorsprung, cf: k.szJahr ? k.cfNachMonatSz : k.cfNachMonat1, ek: r.ekEinsatz, kp: r.kaufpreis,
            f: k.szJahr ? k.faktorSz : k.faktor, brutto: k.szJahr ? k.bruttoSz : k.bruttorendite, zuz: k.maxZuzahlungMonat };
        }));
      });
      const SP = [
        ["name", "Objekt", z => z.o.name], ["irr", "IRR", z => z.irr], ["etf", "vs. ETF", z => z.etf], ["cf", "CF/Monat", z => z.cf],
        ["ek", "EK", z => z.ek], ["kp", "Kaufpreis", z => z.kp], ["faktor", "Faktor", z => z.f], ["brutto", "Brutto", z => z.brutto],
        ["zuz", "Max. Zuzahlung", z => z.zuz],
      ];
      const sort = lokalLesen().vergleichSort || null;    // { k, auf }
      const sp = sort && SP.find(s => s[0] === sort.k);
      if (sp) zeilen.sort((a, b) => {
        const x = sp[2](a), y = sp[2](b);
        if (x == null || !isFinite(x) && typeof x !== "string") return 1;
        if (y == null || !isFinite(y) && typeof y !== "string") return -1;
        const d = typeof x === "string" ? x.localeCompare(y, "de") : x - y;
        return sort.auf ? d : -d;
      });
      const offenId = aktuell ? aktuell.id : null;
      const ampel = z => `<i class="ampel ${z.klasse}" title="Urteil: ${{ gut: "gut", mittel: "mittel", schlecht: "schlecht" }[z.klasse]}"></i>`;
      const irrText = z => z.irr == null ? "–" : pct(z.irr);
      const fText = z => z.f ? z.f.toFixed(1).replace(".", ",") : "–";
      const kopf = ([k, t]) => { const an = sort && sort.k === k; return `<th aria-sort="${an ? (sort.auf ? "ascending" : "descending") : "none"}"><button type="button" class="sortieren" data-sort="${k}">${t}${an ? (sort.auf ? " ▲" : " ▼") : ""}</button></th>`; };
      box.innerHTML = `<div class="karte"><h3>Alle Objekte</h3><p class="leise">Tipp auf ein Objekt öffnet es, Tipp auf eine Spalte sortiert. Gerechnet mit dem jeweils gewählten Szenario der Hauptrechnung. Faktor, Brutto und Cashflow gelten fürs erste volle Jahr nach dem letzten Ereignis.</p>
        <div class="tabelle-wrap lang vergleich-tabelle"><table><thead><tr>${SP.map(kopf).join("")}</tr></thead><tbody>
        ${zeilen.map(z => `<tr class="klick${z.o.id === offenId ? " markiert" : ""}" data-id="${z.o.id}" tabindex="0"><td class="objekt-zelle"><div>${ampel(z)}<span><b>${esc(z.o.name)}</b><span class="leise">${esc(z.sz)}</span></span></div></td>
          <td class="${z.irr < 0 ? "neg" : ""}">${irrText(z)}</td><td class="${z.etf < 0 ? "neg" : ""}">${vz(z.etf)}</td><td class="${z.cf < 0 ? "neg" : ""}">${eur(z.cf)}</td>
          <td>${eur(z.ek)}</td><td>${eur(z.kp)}</td><td>${fText(z)}</td><td>${pct(z.brutto)}</td><td>${eur(z.zuz)}</td></tr>`).join("")}
        </tbody></table></div>
        <div class="vergleich-karten">
          <label class="vergleich-sortwahl">Sortieren nach <span class="eingabe"><select id="vergleichSortWahl">${[["", "Reihenfolge der Liste"], ["irr", "IRR"], ["etf", "Vorsprung vs. ETF"], ["cf", "Cashflow/Monat"], ["name", "Name"], ["ek", "Eigenkapital"], ["kp", "Kaufpreis"], ["faktor", "Faktor"], ["brutto", "Bruttorendite"], ["zuz", "Max. Zuzahlung"]].map(([v, t]) => `<option value="${v}"${(sort ? sort.k : "") === v ? " selected" : ""}>${t}</option>`).join("")}</select></span></label>
          ${zeilen.map(z => `<button type="button" class="vergleich-karte${z.o.id === offenId ? " markiert" : ""}" data-id="${z.o.id}">
            <span class="vk-kopf">${ampel(z)}<b>${esc(z.o.name)}</b></span><span class="leise vk-sz">${esc(z.sz)}</span>
            <span class="vk-werte"><span><small>IRR</small><b class="${z.irr < 0 ? "schlecht" : ""}">${irrText(z)}</b></span><span><small>CF/Monat</small><b class="${z.cf < 0 ? "schlecht" : ""}">${eur(z.cf)}</b></span><span><small>vs. ETF</small><b class="${z.etf < 0 ? "schlecht" : ""}">${vz(z.etf)}</b></span></span></button>`).join("")}
        </div></div>`;
      const oeffneId = id => { const o = objekte.find(x => x.id === id); if (o) oeffnen(o); };
      box.querySelectorAll("[data-id]").forEach(z => z.addEventListener("click", () => oeffneId(z.dataset.id)));
      box.querySelectorAll("tr[data-id]").forEach(z => z.addEventListener("keydown", ev => { if (ev.key === "Enter") oeffneId(z.dataset.id); }));
      // Neu zeichnen und den Fokus am selben Bedienelement lassen (sonst landet er nach Enter auf dem body)
      const sortieren = (k, auf, fokus) => { lokalSchreiben({ vergleichSort: k ? { k, auf } : null }); tabZeigen("vergleich"); box.querySelector(fokus)?.focus(); };
      // erster Klick: Text aufsteigend, Zahlen absteigend (größte zuerst), zweiter Klick dreht um
      box.querySelectorAll("[data-sort]").forEach(b => b.addEventListener("click", () => { const k = b.dataset.sort; sortieren(k, sort && sort.k === k ? !sort.auf : k === "name", `[data-sort="${k}"]`); }));
      $("#vergleichSortWahl").addEventListener("change", ev => sortieren(ev.target.value, ["name", "kp", "faktor", "zuz"].includes(ev.target.value), "#vergleichSortWahl"));
    },
  };

  TABS.dd = ddTab;
  TABS.renovierung = renoTab;

  function tabZeigen(name) {
    aktiverTab = name;
    document.querySelectorAll(".tabs button").forEach(b => {
      const an = b.dataset.tab === name;
      b.classList.toggle("aktiv", an);
      b.setAttribute("aria-selected", String(an));
      b.tabIndex = an ? 0 : -1;
    });
    document.querySelectorAll(".tab").forEach(t => t.classList.toggle("aktiv", t.id === "tab-" + name));
    TABS[name]($("#tab-" + name), ergebnis);
    begriffeIn(document.querySelectorAll(["th", ".karte > p.leise", ".hinweis", ".aussage", "details.methode p", ".karte > table td:first-child", "table.umbruch td:first-child"].map(x => `#tab-${name} ${x}`)
      .concat("#urteil .gross > span", "#kacheln .t").join(", ")), true);
  }

  // ---------- Export ----------
  function herunterladen(name, inhalt, typ) {
    const a = el("a", { href: URL.createObjectURL(new Blob([inhalt], { type: typ })), download: name });
    document.body.appendChild(a); a.click(); a.remove();
  }
  const dateiname = s => (s || "Objekt").replace(/[\\/:*?"<>|]+/g, "-").trim();

  function obsidianNotiz() {
    const r = ergebnis, e = r.e, k = r.kz;
    const q = s => `"${String(s).replace(/"/g, "'")}"`;
    return `---
tags: [immobilie]
status: prüfen
ort: ${q(e.ort)}
typ: ${e.typ}
einheiten: ${r.einheiten.filter(u => u.art !== "stellplatz").length || 1}
kaufpreis: ${Math.round(e.kaufpreis)}
jahresnettokaltmiete: ${Math.round(e.kaltmiete * 12)}
wohnflaeche: ${e.wohnflaeche}
baujahr: ${e.baujahr}
rendite_ek: ${r.rendite == null ? "" : (r.rendite * 100).toFixed(1)}
cashflow_monat: ${Math.round(k.cfNachMonat1)}
---
# 🏠 ${e.name}

## Eckdaten
| | |
|---|---|
| Kaufpreis | ${eur(r.kaufpreis)} (${eur(k.preisQm)}/m²)${r.kaufpreis !== r.kaufpreisMarkt ? `, Angebot ${eur(r.kaufpreisMarkt)}` : ""} |
| Wohnfläche | ${e.wohnflaeche} m² |
| Jahresnettokaltmiete | ${eur(e.kaltmiete * 12)} |
| Faktor (Preis / JNKM) | ${k.faktor ? k.faktor.toFixed(1).replace(".", ",") : "–"} |
| Baujahr | ${e.baujahr} |
${r.einheiten.length ? `
## Mieterliste
| Einheit | Fläche | Miete | €/m² | Vergleichsmiete | Nächste Erhöhung |
|---|---|---|---|---|---|
${r.einheiten.map(u => `| ${u.name}${u.leer ? " (leer)" : ""} | ${alsText(u.flaeche)} m² | ${eur(u.miete)} | ${qm(u.miete, u.flaeche)} | ${u.vmStart > 0 ? qm(u.vmStart, u.flaeche) : "–"} | ${u.naechste ? `${u.naechste.datum}: ${eur(u.naechste.neu)}` : "–"} |`).join("\n")}
` : ""}
## Rechnung (Immo-Rechner, ${new Date().toLocaleDateString("de-DE")})
- Gesamtkosten ${eur(r.gesamtkosten)}, Eigenkapital ${eur(r.ekEinsatz)}, Darlehen ${eur(r.darlehen)}${r.d3 ? ` (davon Verkäuferdarlehen ${eur(r.d3)})` : ""} zu ${alsText(e.d1Zins)} %, ${e.d1Bindung} Jahre fest
- Cashflow Monat 1: ${eur(k.cfNachMonat1)} nach Steuer, maximale Zuzahlung ${eur(k.maxZuzahlungMonat)}/Monat
- Rendite aufs Eigenkapital nach Steuer (IRR, ${e.jahre} Jahre, ${alsText(e.wertsteigerung)} % Wertsteigerung): **${r.rendite == null ? "–" : pct(r.rendite)}**
- Gegenüber ETF (${alsText(e.etfRendite)} % vor Steuer${etfNachSteuer(r) != null ? `, ${pct(etfNachSteuer(r))} nach Steuer` : ""}): ${vz(r.vorsprung)}
${r.hinweise.map(h => `- ⚠️ ${h[1]}`).join("\n")}

## Bewertung
- Pro:
- Contra:
${e.notiz ? `\n## Notizen\n${e.notiz}\n` : ""}
${ddNotiz(e)}${renoNotiz(e)}
## Nächste Schritte
${ddAlle(aktuell.eingaben).some(p => p.s !== "offen") ? ddAlle(aktuell.eingaben).filter(p => p.s === "offen").map(p => `- [ ] ${p.t}`).join("\n") : "- [ ] Unterlagen anfordern (Teilungserklärung, Protokolle 3 Jahre, Wirtschaftsplan, Energieausweis)"}
`;
  }

  function ddNotiz() {
    const alle = ddAlle(aktuell.eingaben);
    if (!alle.some(p => p.s !== "offen" || p.n)) return "";
    const fertig = alle.filter(p => p.s === "ok" || p.s === "entfaellt").length;
    const zeilen = alle.filter(p => p.s === "problem" || (p.s === "ok" && p.n)).map(p => `- ${p.s === "problem" ? "⚠️" : "✓"} ${p.t}${p.n ? `: ${p.n}` : ""}`);
    return `\n## Due Diligence (${fertig} von ${alle.length} erledigt)\n${zeilen.join("\n")}\n`;
  }

  function renoNotiz(e) {
    const liste = (aktuell.eingaben.renovierungen || []).filter(x => x.gewerk && x.jahr).sort((a, b) => a.jahr - b.jahr);
    if (!liste.length) return "";
    const faellig = gewerkStand(e, liste).filter(g => g.ampel === "ueberfaellig" || g.ampel === "haltedauer");
    return `\n## Renovierungen\n| Jahr | Gewerk | Umfang | Was | Kosten |\n|---|---|---|---|---|\n` +
      liste.map(x => `| ${x.jahr} | ${x.gewerk} | ${UMFANG.find(u => u[0] === x.umfang)[1]} | ${x.was || ""} | ${x.kosten ? eur(x.kosten) : ""} |`).join("\n") +
      (faellig.length ? `\n\nFällig: ${faellig.map(g => `${g.name} (${g.faellig})`).join(", ")}\n` : "\n");
  }

  function csv() {
    const k = ["jahr", "mieteMonat", "leer", "miete", "kosten", "invest", "kreditNeu", "zins", "tilgung", "afa", "renov", "vuv", "steuer", "cfVor", "cfNach", "restschuld", "wert", "ekObjekt"];
    return "﻿" + k.join(";") + "\n" + ergebnis.jahre.map(j => k.map(x => String(Math.round(j[x] * 100) / 100).replace(".", ",")).join(";")).join("\n");
  }

  function kopieren(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    const t = el("textarea", { value: text }); document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove();
    return Promise.resolve();
  }

  // ---------- Nutzer, Profil und Admin-Ansicht ----------
  // ich = /api/ich: {email, name, admin, ansicht, profil: {name, steuer, claude}, nutzer?}. ansicht = wessen Objekte gerade offen sind
  const fremd = () => !!(ich && ansicht && ansicht !== ich.email);
  const mitAnsicht = p => fremd() ? p + (p.includes("?") ? "&" : "?") + "nutzer=" + encodeURIComponent(ansicht) : p;
  const profilSteuer = () => (ich && ich.profil && ich.profil.steuer) || {};
  const lokalObjekte = () => "objekte:" + (ich ? ich.email : "");

  async function ichLaden() {
    ich = await api(mitAnsicht("/api/ich"));
    ansicht = ich.ansicht;
    kopfZeigen();
  }

  function kopfZeigen() {
    const wahl = $("#ansichtWahl"), menue = $("#ansichtMenue");
    wahl.hidden = menue.hidden = !(ich && ich.admin && (ich.nutzer || []).length > 1);
    if (!wahl.hidden) {
      const liste = ich.nutzer.slice().sort((x, y) => (y.email === ich.email) - (x.email === ich.email));
      const name = n => n.email === ich.email ? "Meine Objekte" : n.name;
      wahl.innerHTML = liste.map(n => `<option value="${esc(n.email)}">${esc(name(n))}</option>`).join("");
      wahl.value = ansicht;
      // am Handy steht die Auswahl im ⋯-Menü
      menue.innerHTML = `<span class="menue-titel">Wessen Objekte</span>` + liste.map(n => `<button type="button" data-ansicht="${esc(n.email)}"${n.email === ansicht ? ' aria-current="true"' : ""}>${n.email === ansicht ? "✓ " : ""}${esc(name(n))}</button>`).join("") + "<hr>";
    }
    document.body.classList.toggle("fremd", fremd());
    const balken = $("#fremdBalken");
    balken.hidden = !fremd();
    if (fremd()) $("#fremdName").textContent = ich.profil.name || ansicht;
    const profilKnopf = $("#btnProfil");
    profilKnopf.textContent = fremd() ? "Profil von " + (ich.profil.name || ansicht) : "Profil";
    $("#kleinProfil").textContent = profilKnopf.textContent;
    ansichtSetzen();
    profilKnopf.title = (fremd() ? `Profil von ${ich.profil.name || ansicht}` : ich ? `Angemeldet als ${ich.name || ich.email}` : "Profil") + ": Steuer, Käufer, eigener Claude";
  }

  // Höhe von Kopf und Klebeleiste (#oben) als CSS-Variablen: Fremd-Balken und Seitenleiste kleben darunter, auch wenn der Kopf umbricht
  function kopfHoeheMessen() {
    const kopf = $(".kopf"), oben = $("#oben"), root = document.documentElement.style;
    const setzen = () => { root.setProperty("--kopf-h", kopf.offsetHeight + "px"); root.setProperty("--oben-h", oben.offsetHeight + "px"); };
    setzen();
    if (window.ResizeObserver) { const ro = new ResizeObserver(setzen); ro.observe(kopf); ro.observe(oben); }
  }

  // Schlichte Ansicht (Entscheidung des Betreibers 18.10.2026): Bekannte (keine Admins) sehen zuerst nur, was zum Rechnen gehört.
  // Prüfliste, Renovierung, Käufer und Finanzierungsexposé kommen mit „Alle Werkzeuge zeigen“ im ⋯-Menü dazu (gemerkt im Browser).
  // Alles dafür hängt an body.einfach und [data-profi] bzw. profi: true im Schema
  let schlicht = false;
  const einfach = () => schlicht;
  function ansichtSetzen() {
    const w = lokalLesen().werkzeuge;
    schlicht = w ? w === "einfach" : TEILEN ? true : !!(ich && !ich.admin);     // geteilt: zuerst die einfache Ansicht
    const an = schlicht, b = $("#btnWerkzeuge");
    document.body.classList.toggle("einfach", an);
    b.textContent = an ? "Alle Werkzeuge zeigen" : "Einfache Ansicht";
    b.title = an ? "Prüfliste, Renovierung, Käufer und Finanzierungsexposé einblenden" : "Nur die vier Schritte, Urteil und Auswertung";
    if (an && ["dd", "renovierung"].includes(aktiverTab)) aktiverTab = "ueberblick";
  }

  async function ansichtWechseln(email) {
    await jetztSpeichern();
    ansicht = email;
    await ichLaden();
    await objekteLaden();
    if (objekte.length) oeffnen(objekte[0]);
    else {
      cancelAnimationFrame(schnellRaf); clearTimeout(langsamT); schnellRaf = langsamT = 0;
      aktuell = null; $("#eingaben").innerHTML = '<p class="leer-hinweis">Hier gibt es noch keine Objekte.</p>'; listeZeichnen(); kurzleisteLeer();
    }
    toast(fremd() ? `Du siehst jetzt die Objekte von ${ich.profil.name || ansicht}.` : "Wieder bei deinen Objekten.");
  }

  // kleines Feld wie links, schreibt aber in ein beliebiges Objekt (Profil)
  function profilFeld(fd, obj, beiAenderung = () => {}) {
    const w = el("div", { className: "feld" });
    w.appendChild(el("label", {}, fd.l));
    const box = el("div", { className: "eingabe" });
    let input;
    if (fd.typ === "select") {
      input = el("select", {}, fd.opt.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join(""));
      input.value = String(obj[fd.k] ?? I.STANDARD[fd.k]);
      input.addEventListener("change", () => { obj[fd.k] = fd.k === "kirche" ? +input.value : input.value; beiAenderung(); });
    } else {
      // wie die Felder links: Unsinn melden, leer = „fehlt“ (rechnet mit dem Wert von vorher), Standard 0 → 0, null → automatisch
      const zeigen = (art, text) => { w.classList.toggle("falsch", art === "falsch"); w.classList.toggle("fehlt", art === "fehlt"); meldung.className = "meldung" + (art ? " " + art : ""); meldung.textContent = text || ""; };
      let vorher = obj[fd.k] ?? I.STANDARD[fd.k];
      input = el("input", { type: "text", value: feldText(vorher, fd.u), autocomplete: "off" });
      input.inputMode = "decimal";
      input.addEventListener("focus", () => { vorher = obj[fd.k] ?? I.STANDARD[fd.k]; });
      input.addEventListener("input", () => {
        let v = zahlLesen(input.value, fd.u);
        if (v === undefined) { zeigen(...(sicherFalsch(input.value) ? ["falsch", falschText(fd.u, vorher)] : [""])); return; }
        if (v === null && leerWert(fd.k) === undefined) { zeigen("fehlt", `fehlt, gerechnet wird mit ${mitEinheit(vorher, fd.u)}`); v = vorher; }
        else { zeigen(""); if (v === null) v = leerWert(fd.k); }
        obj[fd.k] = v; beiAenderung();
      });
      input.addEventListener("blur", () => {
        if (zahlLesen(input.value, fd.u) === undefined) { zeigen("falsch", falschText(fd.u, obj[fd.k])); return; }
        zeigen("");
        input.value = feldText(obj[fd.k] ?? (leerWert(fd.k) === null ? null : I.STANDARD[fd.k]), fd.u);
      });
    }
    const meldung = el("div", { className: "meldung" });
    input.dataset.k = fd.k;
    box.appendChild(input);
    if (fd.u) box.appendChild(el("span", { className: "einheit" }, fd.u));
    w.appendChild(box);
    if (fd.typ !== "select") w.appendChild(meldung);
    if (fd.hilfe) w.appendChild(el("div", { className: "hilfe" }, fd.hilfe));
    return w;
  }

  function profilOeffnen(fokus) {
    const dlg = $("#profilDialog"), steuer = Object.assign({}, profilSteuer());
    $("#profilWer").textContent = fremd() ? `Profil von ${ich.profil.name || ansicht} (${ansicht})` : `${ich.name} · ${ich.email}`;
    const box = $("#profilSteuer");
    box.innerHTML = "";
    // Grenzsteuersatz rechnet beim Tippen mit (offenes Objekt mit den neuen Steuerdaten)
    const grenz = el("div", { className: "hilfe" });
    const grenzZeigen = () => {
      if (!aktuell) return;
      try { grenz.textContent = `Grenzsteuersatz damit gerade: ${pct(I.rechnen(Object.assign({}, aktuell.eingaben, steuer)).kz.grenzsteuersatz)}`; } catch { /* Zwischenstand beim Tippen */ }
    };
    for (const fd of STEUER_FELDER) box.appendChild(profilFeld(fd, steuer, grenzZeigen));
    box.appendChild(grenz);
    grenzZeigen();
    const kaeufer = JSON.parse(JSON.stringify(kaeuferListe()));
    // Der Dialog arbeitet auf einer Kopie: vor dem Schließen ohne Speichern nachfragen, wenn sich etwas geändert hat
    const stand = () => JSON.stringify({ steuer, kaeufer });
    const anfang = stand();
    const verwerfenOk = () => stand() === anfang || confirm("Änderungen am Profil verwerfen?");
    dlg.querySelector('button[value="zu"]').onclick = () => { if (verwerfenOk()) dlg.close(); };
    // Esc schon beim Tastendruck abfangen: Chrome lässt ein zweites cancel ohne neue Nutzeraktion nicht mehr verhindern
    const esc = ev => { if (dlg.open && ev.key === "Escape" && !ev.isComposing) { ev.preventDefault(); ev.stopPropagation(); if (verwerfenOk()) dlg.close(); } };
    document.addEventListener("keydown", esc, true);
    dlg.addEventListener("close", () => document.removeEventListener("keydown", esc, true), { once: true });
    dlg.oncancel = ev => { if (ev.cancelable && !verwerfenOk()) ev.preventDefault(); };     // Zurück-Geste am Handy
    kaeuferBauen($("#profilKaeufer"), kaeufer);
    $("#profilClaudeKasten").hidden = fremd();
    if (!fremd()) claudeBauen($("#profilClaude"));
    const sichern = async () => {
      try {
        await jetztSpeichern();     // sonst lädt das Objekt gleich mit dem Stand von vor der letzten Eingabe neu
        await api(mitAnsicht("/api/profil"), { method: "PUT", body: JSON.stringify({ steuer, kaeufer: kaeufer.filter(k => (k.name || "").trim()) }) });
        await ichLaden();
        await objekteLaden();
        const o = aktuell && objekte.find(x => x.id === aktuell.id);
        if (o) oeffnen(o);
        dlg.close();
        toast("Gespeichert. Steuer und Käufer gelten für alle Objekte.");
        return true;
      } catch (err) { toast("Hat nicht geklappt: " + err.message); return false; }
    };
    $("#profilSpeichern").onclick = async ev => {
      ev.preventDefault();
      if (await sichern() && fokus) $("#steuerAendern")?.focus();     // der alte Knopf wurde beim Neuzeichnen ersetzt
    };
    // Sprung zum Käufer-Feld des offenen Objekts: Änderungen vorher speichern, damit ein neuer Käufer dort schon wählbar ist
    $("#profilZuKaeufer").hidden = !aktuell;
    $("#profilZuKaeufer").onclick = async () => {
      if (stand() !== anfang && !(await sichern())) return;
      if (dlg.open) dlg.close();
      zuEingabe("Objekt und Kauf", "kaeufer");
    };
    // Am Handy den Fokus auf die Überschrift (sonst bekommt das erste Feld ihn und die Tastatur springt auf), am PC wie bisher aufs Feld
    const kopf = dlg.querySelector("h2"), handy = !matchMedia("(pointer: fine)").matches;
    kopf.toggleAttribute("autofocus", handy);
    if (handy) kopf.tabIndex = -1; else kopf.removeAttribute("tabindex");    // am PC nicht fokussierbar, sonst nimmt der Dialog sie statt des Felds
    dlg.showModal();
    // Gezielt geöffnet (Steuer-Tab): Feld zeigen, fokussieren nur mit Maus/Tastatur, am Handy ginge sonst die Tastatur auf
    if (fokus) {
      const f = box.querySelector(`[data-k="${fokus}"]`);
      if (f) {
        f.scrollIntoView({ block: "center" });
        if (matchMedia("(pointer: fine)").matches) { f.focus(); f.select?.(); }
        else { const w = f.closest(".feld"); w.classList.remove("neu"); void w.offsetWidth; w.classList.add("neu"); }
      }
    }
  }

  // ---------- Eigener Claude (MCP) ----------
  const zeitText = s => s ? new Date(s * 1000).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  const claudeVerbunden = () => !!(ich && ich.profil.claude && ich.profil.claude.zuletzt);

  function kopierZeile(text, titel) {
    const z = el("div", { className: "kopierzeile" });
    z.appendChild(el("code", {}, esc(text)));
    z.appendChild(knopf("Kopieren", titel || "In die Zwischenablage", () => kopieren(text).then(() => toast("Kopiert."))));
    return z;
  }

  // ziel: Container. fertig(): wird aufgerufen, sobald sich der Claude gemeldet hat (für den Assistenten)
  function claudeBauen(ziel, fertig) {
    ziel.innerHTML = "";
    const c = ich.profil.claude;
    if (claudeVerbunden()) {
      ziel.appendChild(el("p", { className: "ok-text" }, `Dein Claude ist verbunden. Zuletzt aktiv: ${zeitText(c.zuletzt)}.`));
      ziel.appendChild(el("p", { className: "leise" }, "Häng in deinem Claude-Chat ein Exposé oder die Unterlagen eines Datenraums an und sag „leg das in Immokalk an“."));
      const leiste = el("div", { className: "liste-leiste" });
      leiste.appendChild(knopf("Neuen Link erzeugen", "Der alte Link hört dann auf zu funktionieren", () => tokenErzeugen(ziel, fertig)));
      leiste.appendChild(knopf("Trennen", "Dein Claude kommt dann nicht mehr an deine Objekte", async () => {
        if (!confirm("Verbindung zu deinem Claude trennen?")) return;
        await api("/api/claude/token", { method: "DELETE" });
        await ichLaden(); claudeBauen(ziel, fertig);
      }, "klein weg"));
      ziel.appendChild(leiste);
      if (fertig) fertig();
      return;
    }
    ziel.appendChild(el("p", {}, "Verbinde deinen eigenen Claude (claude.ai, Claude Desktop oder Claude Code) mit Immokalk. Dann liest dein Claude Exposés und Datenräume und trägt das Objekt hier ein. Das läuft über dein eigenes Claude-Konto."));
    if (c && !c.zuletzt) ziel.appendChild(el("p", { className: "leise" }, `Es gibt schon einen Link von ${zeitText(c.erstellt)}, dein Claude hat sich damit aber noch nicht gemeldet. Wenn du ihn nicht mehr hast, erzeug einen neuen.`));
    ziel.appendChild(knopf(c ? "Neuen Link erzeugen" : "Mit meinem Claude verbinden", "", () => tokenErzeugen(ziel, fertig), "primaer"));
  }

  async function tokenErzeugen(ziel, fertig) {
    let t;
    try { t = await api("/api/claude/token", { method: "POST", body: "{}" }); }
    catch (err) { toast("Hat nicht geklappt: " + err.message); return; }
    await ichLaden();
    ziel.innerHTML = "";
    ziel.appendChild(el("p", {}, "<b>Dein persönlicher Link</b> (nur jetzt sichtbar, wie ein Passwort behandeln):"));
    ziel.appendChild(kopierZeile(t.url, "Link kopieren"));
    const anl = el("div", { className: "anleitung" });
    anl.innerHTML = `
      <details open><summary>claude.ai oder Claude Desktop</summary><ol>
        <li>Einstellungen → <b>Connectors</b> → <b>Eigenen Connector hinzufügen</b></li>
        <li>Name: <code>Immokalk</code>, URL: den Link oben einfügen, hinzufügen</li>
        <li>Im Chat über das Werkzeug-Symbol „Immokalk“ einschalten</li></ol></details>
      <details><summary>Claude Code (Terminal)</summary><div class="cc"></div></details>`;
    anl.querySelector(".cc").appendChild(kopierZeile(`claude mcp add --transport http immokalk ${t.url}`, "Befehl kopieren"));
    ziel.appendChild(anl);
    const st = el("p", { className: "status laeuft" }, "Warte darauf, dass sich dein Claude meldet …");
    ziel.appendChild(st);
    const bis = Date.now() + 10 * 60 * 1000;
    const pruefen = async () => {
      if (!ziel.isConnected) return;
      try { await ichLaden(); } catch { /* weiter probieren */ }
      if (claudeVerbunden()) {
        st.className = "status ok-text"; st.textContent = "Verbunden! Dein Claude hat sich gemeldet.";
        if (fertig) fertig();
        return;
      }
      if (Date.now() < bis) setTimeout(pruefen, 3000);
      else { st.className = "status"; st.textContent = "Noch keine Meldung. Hat es mit dem Link geklappt? Du kannst es später im Profil nochmal testen."; }
    };
    setTimeout(pruefen, 3000);
  }

  // ---------- Einrichtungsassistent ----------
  // modus "neu" (Knopf + Neu) oder "einlesen" (Unterlagen zu einem neuen oder dem offenen Objekt)
  let assistentLauf = 0;
  function assistent(modus) {
    const dlg = $("#assistent"), inhalt = $("#assistentInhalt");
    const lauf = ++assistentLauf;
    const zustand = { ziel: "neu" };
    dlg.onclose = () => { if (assistentLauf === lauf) assistentLauf++; };

    const seite = (titel, unter) => {
      inhalt.innerHTML = "";
      inhalt.appendChild(el("h2", {}, titel));
      if (unter) inhalt.appendChild(el("p", { className: "leise" }, unter));
      const fuss = el("div", { className: "knoepfe" });
      fuss.appendChild(knopf("Abbrechen", "", () => dlg.close(), ""));
      return fuss;
    };
    const wahl = (titel, text, fn, klasse) => {
      const b = el("button", { type: "button", className: "wahl" + (klasse ? " " + klasse : "") }, `<b>${titel}</b><span>${text}</span>`);
      b.addEventListener("click", fn);
      return b;
    };

    // Einlesen: neues Objekt oder das offene ergänzen. Steht auf jeder Seite des Einlesens, neuZeichnen passt die Seite an
    const zielWahl = neuZeichnen => {
      if (modus !== "einlesen" || !aktuell || aktuell.frisch) return;     // ein frisches Objekt gibt es auf dem Server noch nicht
      const z = el("div", { className: "ziel-wahl" });
      z.innerHTML = `<label class="check"><input type="radio" name="aziel" value="neu"${zustand.ziel === "neu" ? " checked" : ""}> als neues Objekt</label>
        <label class="check"><input type="radio" name="aziel" value="dieses"${zustand.ziel === "dieses" ? " checked" : ""}> „${esc(aktuell.name)}“ ergänzen</label>`;
      z.addEventListener("change", ev => { zustand.ziel = ev.target.value; if (neuZeichnen) neuZeichnen(); });
      inhalt.appendChild(z);
    };

    function start() {
      // Einlesen ohne Startseite (die hatte nur eine Wahl): gleich zur Wahl des Claude bzw. zum Verbinden
      if (modus === "einlesen") {
        if (fremd()) { toast("In fremden Objekten liest dein Claude nicht ein. Wechsle zuerst zu deinen Objekten."); return; }
        if (!ich) { toast("Server nicht erreichbar, Einlesen geht gerade nicht."); return; }
        weg();
        if (!dlg.open) dlg.showModal();
        return;
      }
      const fuss = seite("Neues Objekt", "Wie willst du anfangen?");
      const liste = el("div", { className: "wahlen" });
      // Ohne eigenen Claude (und ohne Server-Claude) kein Einlesen (Regel des Betreibers): dann steht „Von Hand“ vorn
      const mitClaude = !!(ich && (ich.serverClaude || claudeVerbunden()));
      const claudeWahl = wahl("Mit Claude einlesen", mitClaude ? "Exposé oder Datenraum anhängen, Claude trägt alles ein. Beim MFH auch die Mieterliste."
        : "Braucht dein eigenes Claude-Konto (claude.ai). Exposé oder Datenraum anhängen, Claude trägt alles ein.", weg, mitClaude ? "haupt" : "");
      const hand = wahl("Von Hand ausfüllen", "Mit Beispielwerten starten, gelb = noch durch deine Zahlen ersetzen oder mit ✓ bestätigen. Danach führe ich dich durch die vier Schritte.", () => {
        dlg.close();
        if (aktuell && aktuell.frisch) { aktuell.frisch = false; speichern(); }   // das leere Startobjekt ist schon genau das
        else neuesObjekt(leererStand("Neues Objekt"));
        tour();
      }, mitClaude ? "" : "haupt");
      if (mitClaude) { liste.appendChild(claudeWahl); liste.appendChild(hand); } else { liste.appendChild(hand); liste.appendChild(claudeWahl); }
      const bsp = (art, titel, text) => wahl(titel, beispielVon(art) ? "Öffnet dein vorhandenes Beispiel." : text, () => { dlg.close(); beispielOeffnen(art); });
      liste.appendChild(bsp("etw", "Beispiel: Eigentumswohnung", "Zum Ausprobieren."));
      liste.appendChild(bsp("mfh", "Beispiel: Mehrfamilienhaus", "Mit Mieterliste."));
      if (aktuell && !aktuell.frisch) liste.appendChild(wahl(`Kopie von „${esc(aktuell.name)}“`, "Alle Eingaben übernehmen.", () => {
        dlg.close(); neuesObjekt(ohneBeispiel(Object.assign({}, aktuell.eingaben, { name: aktuell.eingaben.name + " (Kopie)" })));
      }));
      inhalt.appendChild(liste);
      inhalt.appendChild(fuss);
      if (!dlg.open) dlg.showModal();
    }

    function weg() {
      if (fremd()) { toast("In fremden Objekten liest dein Claude nicht ein. Wechsle zuerst zu deinen Objekten."); return; }
      if (!ich.serverClaude) return claudeSchritt();
      const fuss = seite(modus === "einlesen" ? "Unterlagen einlesen" : "Welcher Claude soll lesen?",
        modus === "einlesen" ? "Exposé oder Datenraum (PDFs, Excel, Fotos, Mietverträge, Protokolle). Welcher Claude soll lesen?" : "");
      zielWahl();
      const liste = el("div", { className: "wahlen" });
      liste.appendChild(wahl("Mein eigener Claude", "Du hängst die Dateien in deinem Claude-Chat an (claude.ai, Desktop oder Code). Gut für große Datenräume.", claudeSchritt, "haupt"));
      // Admins mit Chat lesen dort ein (Rückfragen gleich im Verlauf), sonst wie bisher über /api/expose
      if (!$("#chatKnopf").hidden) liste.appendChild(wahl("Im Chat einlesen", "Der Claude auf dem Heimserver liest die Dateien im Chat. Bis 40 Dateien, zusammen 60 MB, Rückfragen gleich dort.", imChat));
      else liste.appendChild(wahl("Hier hochladen", "Der Claude auf dem Heimserver liest die Dateien. Bis 40 Dateien, zusammen 60 MB.", hochladen));
      inhalt.appendChild(liste);
      inhalt.appendChild(fuss);
    }

    function imChat() {
      const dieses = zustand.ziel === "dieses" && aktuell;
      dlg.close();
      chatOffen(true);
      const ta = $("#chatText");
      if (!ta.value.trim()) {
        ta.value = dieses ? `Lies die angehängten Unterlagen und ergänze damit das offene Objekt „${aktuell.name}“. Bei einem MFH bitte die Mieterliste Einheit für Einheit, unsichere Werte zum Prüfen markieren.`
          : "Lies die angehängten Unterlagen (Exposé oder Datenraum) und leg das Objekt in Immokalk an. Bei einem MFH bitte die Mieterliste Einheit für Einheit, unsichere Werte zum Prüfen markieren.";
        ta.dispatchEvent(new Event("input"));
      }
      $("#chatDatei").click();
    }

    function claudeSchritt() {
      if (claudeVerbunden()) return auftrag();
      const fuss = seite("Deinen Claude verbinden", "Einmalig: Danach findet dein Claude Immokalk in jedem Chat.");
      zielWahl();
      const box = el("div", { className: "claude-box" });
      const weiter = knopf("Weiter", "", auftrag, "primaer");
      weiter.hidden = true;
      claudeBauen(box, () => { weiter.hidden = false; });
      inhalt.appendChild(box);
      fuss.appendChild(weiter);
      inhalt.appendChild(fuss);
    }

    function auftrag() {
      const istDieses = () => zustand.ziel === "dieses" && aktuell;
      const text = () => istDieses()
        ? `Lies die angehängten Unterlagen zu meiner Immobilie vollständig und ergänze damit in Immokalk das Objekt „${aktuell.name}“ (id ${aktuell.id}, Werkzeug objekt_aendern). Bei einem Mehrfamilienhaus bitte die Mieterliste Einheit für Einheit. Unsichere Werte in „pruefen“, Risiken mit Quelle als notiz_anhaengen. Sag mir danach kurz, was ich prüfen soll.`
        : "Lies die angehängten Unterlagen zu einer Immobilie (Exposé oder Datenraum) vollständig und leg sie in Immokalk als neues Objekt an (Werkzeug objekt_anlegen). Bei einem Mehrfamilienhaus bitte die Mieterliste Einheit für Einheit. Unsichere Werte in „pruefen“, Risiken mit Quelle in die notiz. Sag mir danach kurz, was ich prüfen soll.";
      const fuss = seite("Jetzt in deinem Claude", "");
      let zeile = null;
      zielWahl(() => { const neu = kopierZeile(text(), "Auftrag kopieren"); zeile.replaceWith(neu); zeile = neu; });
      const ol = el("ol", { className: "schritte" });
      ol.innerHTML = "<li>Öffne deinen Claude und einen neuen Chat, „Immokalk“ muss als Werkzeug eingeschaltet sein.</li><li>Zieh alle Unterlagen hinein: Exposé, PDFs, Excel-Listen, Fotos.</li><li>Füg diesen Auftrag ein und schick ihn ab:</li>";
      inhalt.appendChild(ol);
      zeile = kopierZeile(text(), "Auftrag kopieren");
      inhalt.appendChild(zeile);
      const st = el("p", { className: "status laeuft" }, "Warte auf das Objekt … (das Fenster darf offen bleiben)");
      inhalt.appendChild(st);
      inhalt.appendChild(fuss);
      const seit = Math.floor(Date.now() / 1000) - 5;
      const warten = async () => {
        if (assistentLauf !== lauf || !dlg.open) return;
        try {
          const liste = await api("/api/objekte");
          const dieses = istDieses();
          const treffer = liste.find(o => o.von === "claude" && (dieses ? o.id === aktuell.id && o.geaendert >= seit : (o.erstellt || 0) >= seit));
          if (treffer) {
            objekte = liste;
            dlg.close();
            oeffnen(treffer);
            toast("Dein Claude hat das Objekt eingetragen.");
            tour();
            return;
          }
        } catch { /* weiter warten */ }
        setTimeout(warten, 3000);
      };
      setTimeout(warten, 3000);
    }

    function hochladen() {
      const fuss = seite("Unterlagen hochladen", "PDF, Fotos, Excel (.xlsx), Word (.docx), Text oder ein ZIP mit allem. Der Claude auf dem Heimserver liest sie, das dauert je nach Menge 1–5 Minuten.");
      zielWahl();
      const feld = el("label", { className: "upload" }, '<input type="file" multiple accept=".pdf,image/*,.xlsx,.xlsm,.docx,.txt,.csv,.md,.zip"><span>Dateien wählen oder hierher ziehen …</span>');
      const input = feld.querySelector("input"), name = feld.querySelector("span");
      let dateien = [];
      const setzen = fs => { dateien = [...fs]; name.textContent = dateien.length ? dateien.map(f => f.name).join(", ") : "Dateien wählen oder hierher ziehen …"; };
      input.addEventListener("change", () => setzen(input.files));
      feld.addEventListener("dragover", ev => { ev.preventDefault(); feld.classList.add("drueber"); });
      feld.addEventListener("dragleave", () => feld.classList.remove("drueber"));
      feld.addEventListener("drop", ev => { ev.preventDefault(); feld.classList.remove("drueber"); setzen(ev.dataTransfer.files); });
      const text = el("textarea", { rows: 4, placeholder: "… oder Exposé-Text hier einfügen" });
      const st = el("p", { className: "status" });
      const los = knopf("Einlesen", "", async () => {
        if (!dateien.length && !text.value.trim()) { st.textContent = "Bitte Dateien wählen oder Text einfügen."; return; }
        los.disabled = true; st.className = "status laeuft"; st.textContent = `Claude liest ${dateien.length > 1 ? dateien.length + " Dateien" : "die Unterlagen"} …`;
        try {
          const liste = await Promise.all(dateien.map(f => new Promise((ok, fail) => {
            const rd = new FileReader(); rd.onload = () => ok({ datei: rd.result.split(",")[1], dateiname: f.name }); rd.onerror = fail; rd.readAsDataURL(f);
          })));
          const erg = await api("/api/expose", { method: "POST", body: JSON.stringify({ dateien: liste, text: text.value }) });
          const felder = erg.felder || {};
          if (!Object.keys(felder).length) throw new Error("Keine Zahlen gefunden.");
          const dieses = zustand.ziel === "dieses" && aktuell;
          const basis = dieses ? aktuell.eingaben : Object.assign({}, I.STANDARD);
          const neu = Object.assign({}, basis, felder, { quelle: "claude", pruefen: Object.keys(felder) });
          if (erg.notiz) neu.notiz = (neu.notiz ? neu.notiz + "\n\n" : "") + "Aus den Unterlagen:\n" + erg.notiz;
          dlg.close();
          if (dieses) { aktuell.eingaben = I.normalisieren(neu); formularBauen(); rechnenUndZeigen(); speichernBald(); }
          else befuellenOderNeu(neu);
          toast(`${Object.keys(felder).length} Werte übernommen${erg.uebergangen && erg.uebergangen.length ? `, nicht lesbar: ${erg.uebergangen.join(", ")}` : ""}. Bitte prüfen.`);
          tour();
        } catch (err) {
          st.className = "status"; st.textContent = "Hat nicht geklappt: " + err.message;
          los.disabled = false;
        }
      }, "primaer");
      inhalt.appendChild(feld);
      inhalt.appendChild(text);
      inhalt.appendChild(st);
      fuss.appendChild(los);
      inhalt.appendChild(fuss);
    }

    start();
  }

  // ---------- Führung durch die vier Schritte ----------
  function tour() {
    document.querySelector(".tour")?.remove();
    const e = () => aktuell.eingaben;
    const schritte = ABSCHNITTE.filter(a => a.schritt && !a.unter && (!a.nur || a.nur(e())));
    const box = el("div", { className: "tour", role: "dialog" });
    box.setAttribute("aria-label", "Führung");
    document.body.appendChild(box);
    let i = 0;
    const aufraeumen = () => { document.querySelectorAll(".tour-aktiv").forEach(d => d.classList.remove("tour-aktiv")); };
    const zeigen = () => {
      aufraeumen();
      const a = schritte[i];
      const teile = ABSCHNITTE.filter(x => x.schritt === a.schritt && (!x.nur || x.nur(e())));
      let erstes = null;
      for (const x of teile) {
        const d = $(`details[data-titel="${x.titel}"]`);
        if (!d) continue;
        d.open = true; d.classList.add("tour-aktiv");
        erstes = erstes || d;
      }
      if (erstes) erstes.scrollIntoView({ behavior: "smooth", block: "start" });
      const offen = (e().pruefen || []).filter(k => teile.some(x => (x.felder || []).some(f => f.k === k) || (k === "einheiten" && x.titel === "Mieterliste")));
      box.innerHTML = `<div class="tour-kopf">Schritt ${i + 1} von ${schritte.length}: <b>${a.titel}</b></div>
        <p>${esc(wert(a.tour, e()) || "")}</p>
        ${offen.length ? `<p class="tour-pruefen">${offen.length} ${offen.length === 1 ? "Feld ist" : "Felder sind"} gelb markiert: ${e().quelle === "claude"
          ? "Die hat Claude geschätzt oder war sich unsicher, bitte prüfen." : "Das sind Beispielwerte. Trag deine Zahlen ein oder bestätige mit ✓."}</p>` : ""}
        <div class="knoepfe"></div>`;
      const k = box.querySelector(".knoepfe");
      k.appendChild(knopf("Beenden", "", () => { aufraeumen(); box.remove(); }, "klein"));
      if (i > 0) k.appendChild(knopf("Zurück", "", () => { i--; zeigen(); }, "klein"));
      k.appendChild(knopf(i < schritte.length - 1 ? "Weiter" : "Fertig", "", () => {
        if (i < schritte.length - 1) { i++; zeigen(); } else {
          aufraeumen(); box.remove();
          toast(matchMedia("(max-width: 980px)").matches ? "Fertig! Oben in der Leiste siehst du das Ergebnis, ein Tipp darauf springt hin." : "Fertig! Rechts siehst du das Ergebnis, links kannst du jederzeit nachjustieren.");
        }
      }, "klein primaer"));
    };
    zeigen();
  }

  // ---------- Start ----------
  // Alte Links „#e=…“ (den Menüpunkt gibt es seit 18.10.2026 nicht mehr) öffnen sich weiter, aber ohne fremde Steuerdaten, Käufer und Notizen
  function hashLesen() {
    const m = location.hash.match(/^#e=(.+)$/);
    if (!m) return null;
    // unverändert: #e=-Links erzeugt nur noch das Immo-Radar (Notiz mit der Analyse und „pruefen“ müssen ankommen). Die Steuerdaten
    // ersetzt der Server beim Speichern durch das Profil. Das Radar prüft genau diese Funktion in seinen Tests (test/bewertung.test.js)
    try { return JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, "+").replace(/_/g, "/"))))); } catch { return null; }
  }

  function themaSetzen(t) {
    if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
    lokalSchreiben({ thema: t || null });
  }

  // Geteilt: das Objekt vom Server holen (ohne Steuer, Notizen, Prüfliste), mit Standard-Steuer rechnen, nichts speichern
  let geteiltOriginal = null;
  async function geteiltLaden() {
    document.body.classList.add("geteilt");
    let o;
    try { o = await api(`/teilen/api/${TEILEN}`); }
    catch (err) {
      $("#eingaben").innerHTML = `<p class="leer-hinweis">${esc(err.status === 404 ? err.message : "Gerade nicht erreichbar, bitte später noch einmal.")}</p>`;
      kurzleisteLeer();
      return false;
    }
    teilenVon = o.von || "";
    geteiltOriginal = JSON.stringify(o.eingaben);
    $("#teilenVon").textContent = teilenVon || "jemandem";
    $("#teilenBalken").hidden = false;
    document.title = `${o.name || "Objekt"} · Immokalk`;
    objekte = [{ id: "geteilt", name: o.name, eingaben: o.eingaben, geaendert: o.geaendert }];
    oeffnen(objekte[0]);
    return true;
  }
  function geteiltZuruecksetzen() {
    objekte = [{ id: "geteilt", name: aktuell.name, eingaben: JSON.parse(geteiltOriginal) }];
    oeffnen(objekte[0]);
    $("#teilenZurueck").hidden = true;
    toast("Zurück auf dem geteilten Stand.");
  }

  async function start() {
    const lokal = lokalLesen();
    if (lokal.thema) document.documentElement.dataset.theme = lokal.thema;
    if (TEILEN) {
      ansichtSetzen();
      if (await geteiltLaden()) kurzleisteEinrichten();
      $("#teilenZurueck").addEventListener("click", geteiltZuruecksetzen);
    } else {
    try { await ichLaden(); }
    catch (err) {
      if (err.status === 401 || err.status === 403) {
        $("#eingaben").innerHTML = `<p class="leer-hinweis">${esc(err.message)}</p>`;
        return;
      }
      // Server nicht erreichbar: weiter mit dem, was der Browser noch hat
    }
    ansichtSetzen();   // auch ohne Server (dann wie bisher alles sichtbar)
    await objekteLaden();
    await nachreichen();      // was beim letzten Mal nur im Browser landete, zuerst zum Server
    const ausLink = hashLesen();
    const direkt = (location.hash.match(/^#objekt=([\w-]+)$/) || [])[1];   // Link aus dem MCP-Ergebnis
    if (ausLink) { history.replaceState(null, "", location.pathname); neuesObjekt(ohneBeispiel(Object.assign({}, ausLink, { name: (ausLink.name || "Objekt") + " (aus Link)" }))); }
    else if (objekte.length) {
      if (direkt) history.replaceState(null, "", location.pathname);
      oeffnen(objekte.find(o => o.id === direkt) || objekte.find(o => o.id === lokal.letztes) || objekte[0]);
    }
    else { leeresObjekt("Mein erstes Objekt"); assistent("neu"); }
    if (!serverDa) { speicherZustand = "fehler"; statusZeigen("fehler", "Server nicht erreichbar, nur auf diesem Gerät", "neu laden", () => location.reload()); }
    kurzleisteEinrichten();
    chatEinrichten();
    }

    // Sichern, wenn die Seite verschwindet (Tab-Wechsel, Handy sperren, schließen), und beim Zurückkommen abgleichen
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") jetztSpeichern({ keepalive: true }); else abgleichen(); });
    window.addEventListener("pagehide", () => jetztSpeichern({ keepalive: true }));
    window.addEventListener("online", () => { allesNochmal(); nachreichenBald(); });

    $("#objektliste").addEventListener("change", ev => { const o = objekte.find(x => x.id === ev.target.value); if (o) oeffnen(o); });
    $("#szenarioWahl").addEventListener("change", ev => { if (!aktuell) return; aktuell.eingaben.szenario = +ev.target.value; geaendert(true); });
    $("#urteil").addEventListener("click", urteilBasisKlick);
    $("#btnNeu").addEventListener("click", () => assistent("neu"));
    $("#btnEinlesen").addEventListener("click", () => assistent("einlesen"));
    $("#btnProfil").addEventListener("click", () => profilOeffnen());
    $("#btnTeilen").addEventListener("click", () => { zu(); teilenDialog(); });
    $("#ansichtWahl").addEventListener("change", ev => ansichtWechseln(ev.target.value));
    $("#fremdZurueck").addEventListener("click", () => ansichtWechseln(ich.email));
    $("#btnTour").addEventListener("click", () => { zu(); if (aktuell) tour(); });
    $("#btnWerkzeuge").addEventListener("click", () => {
      zu();
      lokalSchreiben({ werkzeuge: einfach() ? "alle" : "einfach" });
      ansichtSetzen();
      if (aktuell) { formularBauen(); rechnenUndZeigen(); }
      toast(einfach() ? "Einfache Ansicht: Prüfliste, Renovierung, Käufer und Exposé sind ausgeblendet." : "Alle Werkzeuge sind da: Prüfliste, Renovierung, Käufer und Exposé.");
    });
    // Einträge im ⋯-Menü, die am Handy für die ausgeblendeten Knöpfe im Kopf stehen
    document.querySelectorAll("[data-klick]").forEach(b => b.addEventListener("click", () => { zu(); $(b.dataset.klick).click(); }));
    $("#ansichtMenue").addEventListener("click", ev => { const b = ev.target.closest("[data-ansicht]"); if (b) { zu(); ansichtWechseln(b.dataset.ansicht); } });
    kopfHoeheMessen();
    // Klick: Tab zeigen und, wenn die Leiste waagrecht scrollt, den Knopf ins Bild holen (nur hier, nicht bei jedem Neurechnen)
    document.querySelectorAll(".tabs button").forEach(b => b.addEventListener("click", () => {
      nachziehen(false);
      tabZeigen(b.dataset.tab);
      const leiste = b.parentElement;
      if (leiste.scrollWidth > leiste.clientWidth + 1) {
        const l = b.getBoundingClientRect().left - leiste.getBoundingClientRect().left;
        if (l < 16 || l + b.offsetWidth > leiste.clientWidth - 16) leiste.scrollLeft += l - 16;
      }
    }));
    // Tastatur: Pfeile, Pos1 und Ende wechseln den Tab (nur der aktive ist per Tabulator erreichbar)
    $(".tabs").addEventListener("keydown", ev => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(ev.key)) return;
      const sichtbar = [...document.querySelectorAll(".tabs button")].filter(b => b.offsetParent);   // ohne hidden und ohne die der einfachen Ansicht
      const i = sichtbar.indexOf(document.activeElement);
      if (i < 0) return;
      const z = ev.key === "Home" ? 0 : ev.key === "End" ? sichtbar.length - 1 : (i + (ev.key === "ArrowRight" ? 1 : -1) + sichtbar.length) % sichtbar.length;
      ev.preventDefault();
      sichtbar[z].click();
      sichtbar[z].focus();
    });
    // Menüs schließen. Jede Menüaktion (Export, PDF, Kopie) beginnt hiermit, also auch eine ausstehende Rechnung fertig machen
    const zu = () => { nachziehen(); document.querySelectorAll("details.mehr").forEach(d => d.removeAttribute("open")); };
    $("#btnPdf").addEventListener("click", () => { zu(); auswertungPdf(); });
    $("#btnExpose").addEventListener("click", () => { zu(); exposeCheckliste(); });
    $("#btnDatei").addEventListener("click", () => { zu(); dateiExport(); });
    $("#btnOeffnen").addEventListener("click", () => { zu(); $("#dateiOeffnen").click(); });
    $("#dateiOeffnen").addEventListener("change", ev => { if (ev.target.files[0]) dateiImport(ev.target.files[0]); ev.target.value = ""; });
    // .immokalk-Datei auf die Seite ziehen (nicht ins Chat-Fenster, das nimmt Anhänge)
    document.addEventListener("dragover", ev => { if (!ev.target.closest("#chatFenster")) ev.preventDefault(); });
    document.addEventListener("drop", ev => {
      if (TEILEN) { ev.preventDefault(); return; }
      if (ev.target.closest("#chatFenster")) return;
      const f = [...(ev.dataTransfer || {}).files || []].find(x => /\.(immokalk|json)$/i.test(x.name));
      ev.preventDefault();
      if (f) dateiImport(f);
    });
    $("#btnObsidian").addEventListener("click", () => { zu(); herunterladen(dateiname(aktuell.eingaben.name) + ".md", obsidianNotiz(), "text/markdown"); toast("Notiz heruntergeladen."); });
    $("#btnCsv").addEventListener("click", () => { zu(); herunterladen(dateiname(aktuell.eingaben.name) + ".csv", csv(), "text/csv"); });
    // Papierkorb mit Rückgängig statt Rückfrage (in fremden Objekten bleibt die Rückfrage). Rückgängig legt das Objekt mit
    // derselben id wieder an, die Fotos liegen ohnehin noch auf dem Server
    $("#btnLoeschen").addEventListener("click", async () => {
      zu();
      if (!aktuell) return;
      if (fremd() && !confirm(`„${aktuell.name}“ von ${ich.profil.name || ansicht} in den Papierkorb legen?`)) return;
      await jetztSpeichern();
      if (!aktuell) return;
      const weg = { id: aktuell.id, name: aktuell.name, eingaben: aktuell.eingaben }, url = mitAnsicht(`/api/objekte/${weg.id}`), ansichtVorher = ansicht;
      // ein ausstehender Neuversuch darf das Objekt nicht wieder anlegen
      aktuell.verworfen = true;
      const nv = neuVersuche.get(weg.id);
      if (nv) { nv.ziel.verworfen = true; clearTimeout(nv.t); neuVersuche.delete(weg.id); }
      if (!aktuell.frisch) try { await api(url, { method: "DELETE" }); } catch { /* offline: dann nur hier weg */ }
      objekte = objekte.filter(o => o.id !== weg.id);
      if (!fremd()) { lokalSchreiben({ [lokalObjekte()]: objekte }); ungesendetSetzen(weg.id); }
      aktuell = null;
      if (objekte.length) oeffnen(objekte[0]);
      else if (!fremd()) { leeresObjekt("Neues Objekt"); assistent("neu"); }
      else { $("#eingaben").innerHTML = '<p class="leer-hinweis">Hier gibt es keine Objekte mehr.</p>'; listeZeichnen(); kurzleisteLeer(); }
      toast(`„${weg.name}“ liegt im Papierkorb.`, { knopf: "Rückgängig", fn: async () => {
        let j;
        try { j = await api(url, { method: "PUT", body: JSON.stringify({ name: weg.name, eingaben: weg.eingaben, schreiber: SCHREIBER, app: appStand }) }); }
        catch (err) { toast("Konnte es nicht zurückholen: " + err.message, { fehler: true }); return; }
        if (ansicht !== ansichtVorher) { toast(`„${weg.name}“ ist zurück (in der vorigen Ansicht).`); return; }     // nicht in die falsche Liste
        if ($("#assistent").open) $("#assistent").close();
        const obj = Object.assign({}, weg, { geaendert: j.objekt.geaendert, version: j.objekt.version });
        objekte.unshift(obj);
        oeffnen(obj);
        if (!fremd()) lokalSchreiben({ [lokalObjekte()]: objekte });
        toast(`„${weg.name}“ ist zurück.`);
      } });
    });
    $("#btnTheme").addEventListener("click", () => {
      const dunkel = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
      themaSetzen(dunkel ? "light" : "dark");
    });
    document.addEventListener("click", ev => { if (!ev.target.closest(".mehr")) zu(); });
    $(".ergebnis").addEventListener("click", ev => { if (ev.target.closest("[data-spalten]")) spaltenUmschalten(); });
    // Renovierungsliste wechselt bei 640 px zwischen Tabelle und Karten
    matchMedia("(max-width: 640px)").addEventListener("change", () => { if (aktuell && aktiverTab === "renovierung") tabZeigen("renovierung"); });
    // Begriffe: Tipp zeigt die Erklärung, Klick daneben, Esc, Scrollen oder neue Fenstergröße schließen sie
    document.addEventListener("click", ev => {
      const b = ev.target.closest(".begriff, button.info");
      if (b) { ev.preventDefault(); begriffZeigen(b); return; }
      if (!ev.target.closest("#begriffPop")) begriffZu();
      const mehr = ev.target.closest(".mehr-zeigen");
      if (mehr) {
        ev.preventDefault();
        const t = mehr.previousElementSibling, auf = t.hidden;
        t.hidden = !auf;
        mehr.textContent = auf ? "weniger" : "mehr";
        mehr.setAttribute("aria-expanded", String(auf));
      }
    });
    document.addEventListener("keydown", ev => { if (ev.key === "Escape") begriffZu(); });
    addEventListener("scroll", begriffZu, true);
    let popBreite = innerWidth;     // nur echte Breitenänderung schließt (Tastatur auf/zu ändert unter Android nur die Höhe)
    addEventListener("resize", () => { if (innerWidth !== popBreite) { popBreite = innerWidth; begriffZu(); } });
    // Textfelder wachsen mit, wo der Browser field-sizing nicht kann (Safari)
    if (!CSS.supports("field-sizing", "content")) {
      const wachsen = ev => { const t = ev.target; if (t.matches && t.matches("#eingaben textarea")) { t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight + 2, 320) + "px"; } };
      document.addEventListener("input", wachsen);
      document.addEventListener("focusin", wachsen);
    }
    // Sprung-Knöpfe überall (Ergebnis, Hinweise, Exposé-Checkliste): offenen Dialog schließen, dann hin
    document.addEventListener("click", ev => {
      const b = ev.target.closest("[data-zu]");
      if (!b) return;
      ev.preventDefault();
      const dlg = b.closest("dialog");
      if (dlg) dlg.close();
      springen(b.dataset.zu);
    });
    const gd = $("#grossDialog");
    gd.addEventListener("click", ev => { if (ev.target === gd || ev.target.closest(".gross-zu")) gd.close(); });
  }

  // ---------- Käufer (Person, GbR, Firma) ----------
  const KAEUFER_ART = { person: "Privatperson", gbr: "GbR", gmbh: "GmbH", ug: "UG (haftungsbeschränkt)", kg: "GmbH & Co. KG", sonstige: "Sonstige" };
  const kaeuferListe = () => (ich && ich.profil && ich.profil.kaeufer) || [];
  const kaeuferOptionen = () => [["", `${(ich && ich.profil && ich.profil.name) || "ich"} (privat)`]]
    .concat(kaeuferListe().map(k => [k.id, `${k.name} (${KAEUFER_ART[k.art] || k.art})`]));
  // Käufer des Objekts; ohne Eintrag der angemeldete Nutzer als Privatperson
  function kaeuferVon(e) {
    const k = kaeuferListe().find(x => x.id === e.kaeufer);
    return k || { art: "person", name: (ich && ich.profil && ich.profil.name) || "", anschrift: "", kontakt: ich ? ich.email : "", register: "", vertretung: "", gesellschafter: [] };
  }

  // Feld im Profil-Dialog: schreibt nur in obj (gespeichert wird mit „Speichern“), kein Neurechnen des offenen Objekts
  function kfeld(obj, k, l, u, opt = {}) {
    const w = el("label", { className: "mini" + (opt.breit ? " breit" : "") });
    if (l) w.appendChild(el("span", {}, l));
    const box = el("div", { className: "eingabe" });
    let input;
    if (opt.wahl) {
      input = el("select", {}, opt.wahl.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join(""));
      input.value = String(obj[k]);
      input.addEventListener("change", () => (opt.setzen || (v => { obj[k] = v; }))(input.value));
    } else if (opt.textarea) {
      input = el("textarea", { rows: 3, value: obj[k] || "", placeholder: opt.platzhalter || "" });
      input.addEventListener("input", () => { obj[k] = input.value; });
    } else {
      input = el("input", { type: "text", value: opt.text ? obj[k] || "" : alsText(obj[k]), autocomplete: "off", placeholder: opt.platzhalter || "" });
      if (opt.text) input.style.textAlign = "left"; else input.inputMode = "decimal";
      input.addEventListener("input", () => {
        if (opt.text) { obj[k] = input.value; return; }
        const v = zahlLesen(input.value, u);
        box.classList.toggle("falsch", v === undefined && sicherFalsch(input.value));
        if (v !== undefined) obj[k] = v ?? 0;
      });
      if (!opt.text) input.addEventListener("blur", () => {
        const falsch = zahlLesen(input.value, u) === undefined;
        box.classList.toggle("falsch", falsch);
        input.title = falsch ? falschText(u, obj[k]) : "";
        if (!falsch) input.value = feldText(obj[k], u);
      });
    }
    box.appendChild(input);
    if (u) box.appendChild(el("span", { className: "einheit" }, u));
    w.appendChild(box);
    return w;
  }

  // kleines Bildfeld im Profil (Logo, Porträt): schreibt eine verkleinerte data-URL in obj[k]
  function bildfeld(obj, k, l, maxPx, nachher) {
    const w = el("div", { className: "mini bildfeld" });
    w.appendChild(el("span", {}, l));
    const vorschau = el("div", { className: "bild-vorschau" }, obj[k] ? `<img src="${obj[k]}" alt="">` : "–");
    const eingabe = el("input", { type: "file", accept: "image/*", hidden: true });
    eingabe.addEventListener("change", async () => {
      if (!eingabe.files[0]) return;
      try { obj[k] = await bildVerkleinern(eingabe.files[0], maxPx); vorschau.innerHTML = `<img src="${obj[k]}" alt="">`; if (nachher) nachher(); }
      catch (err) { toast(err.message); }
    });
    const leiste = el("div", { className: "foto-knoepfe" });
    leiste.appendChild(knopf(obj[k] ? "Ändern" : "Hochladen", "", () => eingabe.click()));
    if (obj[k]) leiste.appendChild(knopf("×", "Entfernen", () => { obj[k] = ""; vorschau.innerHTML = "–"; }, "klein weg"));
    w.appendChild(vorschau); w.appendChild(leiste); w.appendChild(eingabe);
    return w;
  }

  function kaeuferBauen(box, liste) {
    box.innerHTML = "";
    liste.forEach((k, i) => {
      const karte = el("div", { className: "liste-karte" });
      const kopf = el("div", { className: "liste-kopf" });
      kopf.appendChild(kfeld(k, "name", "", "", { text: true, breit: true, platzhalter: "z. B. Muster GbR, Muster Immobilien UG" }));
      kopf.appendChild(knopf("×", "Käufer entfernen", () => {
        const [weg] = liste.splice(i, 1);
        kaeuferBauen(box, liste);
        toast(`„${weg.name || "Käufer"}“ entfernt. Gilt erst mit Speichern.`, { knopf: "Rückgängig", fn: () => { liste.splice(i, 0, weg); kaeuferBauen(box, liste); } });
      }, "klein weg"));
      karte.appendChild(kopf);
      const z = el("div", { className: "schritt" });
      z.appendChild(kfeld(k, "art", "Rechtsform", "", { breit: true, wahl: Object.entries(KAEUFER_ART), setzen: v => { k.art = v; kaeuferBauen(box, liste); } }));
      z.appendChild(kfeld(k, "anschrift", "Anschrift", "", { text: true, breit: true }));
      z.appendChild(kfeld(k, "kontakt", "Kontakt (Telefon, E-Mail)", "", { text: true, breit: true }));
      z.appendChild(bildfeld(k, "logo", "Logo (oben links im Exposé)", 600));
      z.appendChild(kfeld(k, "vorstellung", k.art === "person" ? "Über dich (fürs Exposé)" : "Vorstellung der Gesellschaft (fürs Exposé)", "", { textarea: true, breit: true }));
      if (k.art !== "person") {
        z.appendChild(kfeld(k, "vertretung", k.art === "gbr" ? "Vertreten durch" : "Geschäftsführung", "", { text: true, breit: true }));
        if (k.art !== "gbr") z.appendChild(kfeld(k, "register", "Handelsregister", "", { text: true, breit: true, platzhalter: "HRB 12345, Amtsgericht …" }));
        k.gesellschafter = k.gesellschafter || [];
        const g = el("div", { className: "breit gesellschafter" });
        g.appendChild(el("span", { className: "hilfe-text" }, "Gesellschafter und Anteile"));
        k.gesellschafter.forEach((x, j) => {
          const zeile = el("div", { className: "gesellschafter-zeile" });
          zeile.appendChild(kfeld(x, "name", "", "", { text: true, platzhalter: "Name" }));
          zeile.appendChild(kfeld(x, "anteil", "", "%", { platzhalter: "%" }));
          zeile.appendChild(knopf("×", "Gesellschafter entfernen", () => {
            const [weg] = k.gesellschafter.splice(j, 1);
            kaeuferBauen(box, liste);
            toast(`„${weg.name || "Gesellschafter"}“ entfernt. Gilt erst mit Speichern.`, { knopf: "Rückgängig", fn: () => { k.gesellschafter.splice(j, 0, weg); kaeuferBauen(box, liste); } });
          }, "klein weg"));
          g.appendChild(zeile);
          g.appendChild(kfeld(x, "rolle", "", "", { text: true, breit: true, platzhalter: "Rolle, z. B. Gesellschafter, Geschäftsführer" }));
          g.appendChild(bildfeld(x, "foto", "Porträtfoto", 900));
          g.appendChild(kfeld(x, "vita", "", "", { textarea: true, breit: true, platzhalter: "Kurzprofil fürs Exposé: Erfahrung, Beruf, Bestand" }));
        });
        g.appendChild(knopf("+ Gesellschafter", "", () => { k.gesellschafter.push({ name: "", anteil: 50 }); kaeuferBauen(box, liste); }));
        z.appendChild(g);
      }
      karte.appendChild(z);
      box.appendChild(karte);
    });
    const leiste = el("div", { className: "liste-leiste" });
    leiste.appendChild(knopf("+ Käufer", "Person, GbR oder Firma", () => { liste.push({ id: "", art: "gbr", name: "", anschrift: "", kontakt: "", register: "", vertretung: "", gesellschafter: [] }); kaeuferBauen(box, liste); }));
    box.appendChild(leiste);
  }

  // ---------- Export: Auswertung als PDF, Finanzierungsexposé, Austauschdatei ----------
  const DRUCK_CSS = `
    :root { --linie1: #1f6f5c; --linie2: #c2703d; --linie3: #6d7fb2; --linie4: #7d857f; --linie5: #8b5fa8; --linie6: #a24d7a; --leise: #6b716c; --text: #1d2420; --rand: #d9d5cb;
      --flaeche: #fff; --flaeche2: #f6f5f1; --akzent: #1f6f5c; --gut: #1c7c4d; --mittel: #b7791f; --mittel-text: #8f5f14; --schlecht: #b83b3b; --mittel-bg: #fbf3e4;
      --gut-bg: #e6f4ec; --schlecht-bg: #f9e6e4; color-scheme: light; }
    @page { size: A4 portrait; margin: 16mm 14mm 16mm; }
    * { box-sizing: border-box; }
    body { font: 10pt/1.45 "Segoe UI", system-ui, -apple-system, Arial, sans-serif; color: var(--text); background: #fff; margin: 0; }
    h1 { font-size: 20pt; margin: 0 0 4px; } h2 { font-size: 13pt; margin: 18px 0 6px; padding-bottom: 3px; border-bottom: 2px solid var(--akzent); break-after: avoid; }
    h3 { font-size: 10.5pt; margin: 10px 0 4px; break-after: avoid; }
    p { margin: 0 0 6px; } .leise { color: var(--leise); } .klein { font-size: 8.5pt; }
    table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; margin: 2px 0 6px; break-inside: auto; }
    th, td { padding: 3px 6px; border-bottom: 1px solid var(--rand); text-align: right; vertical-align: top; }
    th:first-child, td:first-child { text-align: left; } thead th { font-size: 8.5pt; color: var(--leise); font-weight: 600; }
    tr { break-inside: avoid; } tr.summe td { font-weight: 700; border-top: 1.5px solid var(--text); } td.neg { color: var(--schlecht); }
    .zwei { display: grid; grid-template-columns: 1fr 1fr; gap: 0 18px; } .block { break-inside: avoid; }
    .kacheln { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin: 8px 0; }
    .kachel { border: 1px solid var(--rand); border-radius: 6px; padding: 6px 8px; break-inside: avoid; }
    .kachel .t { font-size: 8pt; color: var(--leise); } .kachel .w { font-size: 13pt; font-weight: 700; } .kachel .u { font-size: 7.5pt; color: var(--leise); }
    .kacheln.weitere { grid-template-columns: repeat(6, 1fr); gap: 4px; margin-top: 0; } .kacheln.weitere .kachel { background: var(--flaeche2); border-color: transparent; padding: 4px 6px; }
    .kacheln.weitere .w { font-size: 10.5pt; } .kacheln.weitere .u { font-size: 7pt; }
    .etikett { font-size: 7pt; font-weight: 600; padding: 0 5px; border-radius: 999px; vertical-align: 2px; background: var(--mittel-bg); color: var(--mittel-text); }
    .etikett.gut { background: var(--gut-bg); color: var(--gut); } .etikett.schlecht { background: var(--schlecht-bg); color: var(--schlecht); }
    .gut { color: var(--gut); } .schlecht { color: var(--schlecht); } .mittel { color: var(--mittel-text); }
    .urteil { border-left: 4px solid var(--akzent); background: var(--flaeche2); padding: 8px 12px; margin: 8px 0; break-inside: avoid; }
    .urteil.gut { border-color: var(--gut); } .urteil.schlecht { border-color: var(--schlecht); } .urteil.mittel { border-color: var(--mittel); }
    .urteil.gut .titel { color: var(--gut); } .urteil.mittel .titel { color: var(--mittel-text); } .urteil.schlecht .titel { color: var(--schlecht); }
    .grafik { break-inside: avoid; margin: 4px 0 8px; } .grafik svg { width: 100%; height: auto; max-height: 75mm; }
    .grafik svg text { fill: var(--leise); }
    .kopfzeile { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 1px solid var(--rand); padding-bottom: 6px; margin-bottom: 8px; }
    .deckblatt { height: 255mm; display: flex; flex-direction: column; justify-content: space-between; break-after: page; }
    .deckblatt .titel { margin-top: 55mm; } .deckblatt .art { letter-spacing: .18em; text-transform: uppercase; color: var(--akzent); font-weight: 700; font-size: 10pt; }
    .deckblatt h1 { font-size: 28pt; line-height: 1.15; margin: 8px 0; } .deckblatt .adresse { font-size: 13pt; }
    .deckblatt .eckdaten { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 18mm; }
    .deckblatt .eckdaten div { border-top: 3px solid var(--akzent); padding-top: 6px; } .deckblatt .eckdaten b { display: block; font-size: 15pt; }
    .inhalt ol { padding-left: 18px; } .inhalt li { margin: 3px 0; }
    .text { white-space: pre-wrap; } .fuss { margin-top: 14px; font-size: 7.5pt; color: var(--leise); border-top: 1px solid var(--rand); padding-top: 4px; }
    .neue-seite { break-before: page; }
    ul { margin: 2px 0 6px; padding-left: 16px; }`;

  // Diagramme fürs PDF: immer mit 640 Einheiten Breite gezeichnet (wie früher am PC), damit das PDF nicht vom Gerät abhängt
  function grafiken(liste) {
    const box = el("div", { style: "position:absolute;left:-10000px;top:0;width:640px;visibility:hidden" });
    document.body.appendChild(box);
    const html = liste.map(([zeichnen, titel]) => {
      const z = el("div"); box.appendChild(z); zeichnen(z, ergebnis, { breite: 640 });
      const s = z.querySelector("svg"), einheit = z.querySelector(".chart-einheit");
      return s ? `<div class="grafik"><h3>${titel}${einheit ? ` <span class="leise klein">${einheit.textContent}</span>` : ""}</h3>${s.outerHTML}</div>` : "";
    }).join("");
    box.remove();
    return html;
  }

  const tabelle = (kopf, zeilen, summe) => `<table>${kopf ? `<thead><tr>${kopf.map(k => `<th>${k}</th>`).join("")}</tr></thead>` : ""}<tbody>${zeilen.map(z => `<tr>${z.map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}${summe ? `<tr class="summe">${summe.map(c => `<td>${c}</td>`).join("")}</tr>` : ""}</tbody></table>`;
  const qmZahl = (v, fl) => fl > 0 ? (v / fl).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €" : "–";
  const zahl1 = v => v == null || !isFinite(v) ? "–" : v.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const zahl2 = v => v == null || !isFinite(v) ? "–" : v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const datumHeute = () => new Date().toLocaleDateString("de-DE", { day: "2-digit", month: "long", year: "numeric" });
  const adresseText = e => [e.adresse, e.ort].filter(Boolean).join(", ");
  const kaeuferText = k => k.name ? `${esc(k.name)}${k.art !== "person" ? ` (${KAEUFER_ART[k.art]})` : ""}` : "–";

  function kaufTabelle(r) {
    const e = r.e, nk = (s, t) => [t, `${zahl2(s)} %`, eur(r.kaufpreis * s / 100)];
    return tabelle(["Mittelverwendung", "", "€"], [
      ["Kaufpreis", r.kaufpreis !== r.kaufpreisMarkt ? `Angebot ${eur(r.kaufpreisMarkt)}` : "", eur(r.kaufpreis)], ...(e.inventar ? [["davon Küche/Möbel", "", eur(e.inventar)]] : []),
      nk(r.grestSatz, "Grunderwerbsteuer"), nk(e.notar, "Notar und Grundbuch"), nk(e.makler, "Makler"),
      ...(r.erstattung ? [["Erstattung vom Verkäufer", "", eur(-r.erstattung)]] : []),
      ...(e.renovierung ? [["Renovierung nach Kauf", "", eur(e.renovierung)]] : []),
    ], ["Gesamtinvestition", "", eur(r.gesamtkosten)]);
  }
  function finanzTabelle(r) {
    const e = r.e;
    return tabelle(["Mittelherkunft", "Anteil", "€"], [
      ["Eigenkapital", pct(r.ekEinsatz / r.gesamtkosten, 0), eur(r.ekEinsatz)],
      [`Bankdarlehen (${alsText(e.d1Zins)} % Zins, ${alsText(e.d1Tilgung)} % Tilgung, ${e.d1Bindung} J. fest)`, pct(r.d1 / r.gesamtkosten, 0), eur(r.d1)],
      ...(r.d2 ? [[`2. Darlehen (${alsText(e.d2Zins)} %, ${alsText(e.d2Tilgung)} %)`, pct(r.d2 / r.gesamtkosten, 0), eur(r.d2)]] : []),
      ...(r.d3 ? [[`Verkäuferdarlehen (${alsText(r.e.d3Zins)} %, ${r.e.d3Tilgung ? alsText(r.e.d3Tilgung) + " %" : "endfällig"})`, pct(r.d3 / r.gesamtkosten, 0), eur(r.d3)]] : []),
    ], ["Summe", "100 %", eur(r.gesamtkosten)]);
  }
  function mieterTabelle(r) {
    const e = r.e;
    if (!r.einheiten.length) return tabelle(["Einheit", "Fläche", "Nettokaltmiete/M", "€/m²"], [[e.typ === "ETW" ? "Wohnung" : "Objekt", `${alsText(e.wohnflaeche)} m²`, eur(e.kaltmiete), qmZahl(e.kaltmiete, e.wohnflaeche)]],
      ["Jahresnettokaltmiete", "", eur(e.kaltmiete * 12), ""]);
    const VERTRAG = { normal: "unbefristet", index: "Index", staffel: "Staffel", fest: "fest" };
    return tabelle(["Einheit", "Art", "Fläche", "Miete/M", "€/m²", "Vertrag", "seit", "Status"],
      r.einheiten.map(u => [esc(u.name), { wohnung: "Wohnen", gewerbe: "Gewerbe", stellplatz: "Stellplatz" }[u.art] || u.art, u.flaeche ? `${alsText(u.flaeche)} m²` : "–", eur(u.miete),
        qmZahl(u.miete, u.flaeche), VERTRAG[u.vertrag] || "", u.seit ? alsMonat(u.seit) : "–", u.leer ? `leer${u.vermietetAb ? ", ab " + alsMonat(u.vermietetAb) : ""}` : "vermietet"]),
      ["Summe", "", `${alsText(Math.round(e.wohnflaeche * 10) / 10)} m²`, eur(r.kz.mieteSoll || e.kaltmiete), qmZahl(r.kz.mieteSoll || e.kaltmiete, e.wohnflaeche), "", "", `Ist ${eur(e.kaltmiete)}`]);
  }
  function renoTabelle(e) {
    const liste = (e.renovierungen || []).filter(x => x.gewerk && x.jahr).sort((a, b) => b.jahr - a.jahr);
    return liste.length ? tabelle(["Jahr", "Gewerk", "Umfang", "Maßnahme", "Kosten"], liste.map(x => [x.jahr, esc(x.gewerk), UMFANG.find(u => u[0] === x.umfang)[1], esc(x.was), x.kosten ? eur(x.kosten) : ""])) : "";
  }
  function bewirtschaftung(r) {
    const e = r.e, j = r.jahre[0], kap = j.zins + j.tilgung, reinertrag = j.miete - j.kosten;
    return tabelle(null, [
      ["Nettokaltmiete p. a. (Jahr 1)", eur(j.miete)],
      ["− nicht umlagefähige Kosten, Verwaltung, sonstige", eur(-j.kosten)],
      ["= Reinertrag vor Kapitaldienst", `<b>${eur(reinertrag)}</b>`],
      ["− Zinsen", eur(-j.zins)], ["− Tilgung", eur(-j.tilgung)],
      ["= Überschuss vor Steuern", `<b class="${j.cfVor < 0 ? "schlecht" : ""}">${eur(j.cfVor)}</b>`],
      ["Kapitaldienstdeckung (Reinertrag / Kapitaldienst)", kap > 0 ? zahl2(reinertrag / kap) : "–"],
    ]);
  }

  function auswertungPdf() {
    const r = ergebnis, e = r.e, k = r.kz, kaeufer = kaeuferVon(e);
    const st = I.stresstest(e);
    const jahre = r.jahre.map(j => [j.jahr, eur(j.miete), eur(j.kosten), eur(j.zins), eur(j.tilgung), `<span class="${j.cfVor < 0 ? "schlecht" : ""}">${eur(j.cfVor)}</span>`,
      eur(-j.steuer), `<span class="${j.cfNach < 0 ? "schlecht" : ""}">${eur(j.cfNach)}</span>`, eur(j.restschuld), eur(j.wert)]);
    const dd = ddAlle(aktuell.eingaben), ddFertig = dd.filter(p => p.s === "ok" || p.s === "entfaellt").length, ddProbleme = dd.filter(p => p.s === "problem");
    const inhalt = `
      <div class="kopfzeile"><div><div class="leise klein">Auswertung · Immokalk · ${datumHeute()}</div><h1>${esc(e.name)}</h1>
        <div>${esc(adresseText(e) || "")}${e.typ ? ` · ${esc(e.typ)}` : ""} · Bj. ${e.baujahr} · ${alsText(Math.round(e.wohnflaeche * 10) / 10)} m²</div></div>
        <div class="klein" style="text-align:right">Käufer<br><b>${kaeuferText(kaeufer)}</b></div></div>
      <div class="urteil ${["gut", "mittel", "schlecht"].find(c => $("#urteil").classList.contains(c)) || ""}">${$("#urteil h1") ? `<b class="titel">${$("#urteil h1").innerHTML}</b>` : ""}
        <p style="margin:4px 0 0">${$("#urteil p") ? $("#urteil p").innerHTML : ""}</p><p style="margin:4px 0 0"><b>Rendite aufs Eigenkapital nach Steuern (IRR): ${r.rendite == null ? "–" : pct(r.rendite)}</b>${etfNachSteuer(r) != null ? ` · ETF mit denselben Zahlungen nach Steuer: ${pct(etfNachSteuer(r))}` : ""}</p></div>
      ${(d => `<div class="kacheln">${d.haupt.map(kachelHtml).join("")}</div><div class="kacheln weitere">${d.mehr.map(kachelHtml).join("")}</div>`)(kachelDaten(r, true))}
      <div class="zwei"><div class="block"><h2>Kauf</h2>${kaufTabelle(r)}</div><div class="block"><h2>Finanzierung</h2>${finanzTabelle(r)}
        <p class="klein leise">Rate Bank ${eur(r.d1 * (e.d1Zins + e.d1Tilgung) / 1200)}/Monat · Rest nach Zinsbindung ${k.restNachBindung != null ? eur(k.restNachBindung) : "–"} · danach ${alsText(e.anschlussZins)} % / ${alsText(e.anschlussTilgung)} %</p></div></div>
      <h2>Miete</h2>${mieterTabelle(r)}
      <div class="zwei"><div class="block"><h2>Bewirtschaftung Jahr 1</h2>${bewirtschaftung(r)}</div>
        <div class="block"><h2>Annahmen</h2>${tabelle(null, [["Haltedauer", `${e.jahre} Jahre`], [e.bewertung === "faktor" ? "Verkauf nach Faktor" : "Wertsteigerung", e.bewertung === "faktor" ? `${zahl1(r.vFaktor)} × JNKM, ${alsText(e.wertsteigerung)} % p. a.` : `${alsText(e.wertsteigerung)} % p. a.`],
          ["Mietsteigerung", `${alsText(e.mietsteigerung)} % p. a.`], ["Kostensteigerung", `${alsText(e.kostensteigerung)} % p. a.`], ["Grenzsteuersatz", pct(k.grenzsteuersatz)],
          ["Szenario", e.szenario >= 0 ? esc(e.szenarien[e.szenario].name) : "wie gehabt"], ["Vergleich ETF", `${alsText(e.etfRendite)} % p. a. vor Steuer${etfNachSteuer(r) != null ? `, ${pct(etfNachSteuer(r))} nach Steuer` : ""}`]])}</div></div>
      ${grafiken([[vermoegenChart, "Vermögen"], [cashflowChart, "Cashflow pro Jahr"]])}
      <h2 class="neue-seite">Jahr für Jahr</h2>${tabelle(["Jahr", "Miete", "Kosten", "Zinsen", "Tilgung", "CF vor St.", "Steuer", "CF nach St.", "Restschuld", "Wert"], jahre)}
      <p class="klein leise">Steuer: positiv = Ersparnis. Verkauf zum ${r.verkaufDatum}: Preis ${eur(r.verkaufswert)}, nach Kosten, Restschuld${r.vfe > 0 ? ", Vorfälligkeit" : ""} und Steuer bleiben ${eur(r.nettoVerkauf)}.</p>
      <h2>Stresstest</h2>${tabelle(["Szenario", "IRR", "CF Monat 1", "Max. Zuzahlung/M", "Zuwachs", "vs. ETF"], st.map(s => [esc(s.name), s.r.rendite == null ? "–" : pct(s.r.rendite), eur(s.r.kz.cfNachMonat1), eur(s.r.kz.maxZuzahlungMonat), vz(s.r.zuwachs), vz(s.r.vorsprung)]))}
      ${r.hinweise.length ? `<h2>Hinweise</h2><ul>${r.hinweise.map(h => `<li>${h[1]}</li>`).join("")}</ul>` : ""}
      ${dd.some(p => p.s !== "offen") ? `<h2>Due Diligence (${ddFertig} von ${dd.length} erledigt)</h2>${ddProbleme.length ? `<ul>${ddProbleme.map(p => `<li class="schlecht"><b>${esc(p.t)}</b>${p.n ? `: ${esc(p.n)}` : ""}</li>`).join("")}</ul>` : "<p>Keine Probleme vermerkt.</p>"}` : ""}
      ${renoTabelle(aktuell.eingaben) ? `<h2>Renovierungen</h2>${renoTabelle(aktuell.eingaben)}` : ""}
      ${e.notiz ? `<h2>Notizen</h2><div class="text">${esc(e.notiz)}</div>` : ""}
      <div class="fuss">Erstellt mit Immokalk (Rechtsstand 2026). Eine Prognose mit den genannten Annahmen, keine Steuer- oder Anlageberatung.</div>`;
    drucken(`Auswertung ${e.name}`, inhalt);
  }

  // ---------- Fotos fürs Exposé (eigene Datei je Objekt auf dem Server, nicht in den Eingaben) ----------
  const bilderCache = {};
  async function bilderLaden(id) {
    if (!bilderCache[id]) {
      if (TEILEN) bilderCache[id] = [];     // Fotos gehen nicht mit
      else try { bilderCache[id] = (await api(mitAnsicht(`/api/bilder/${id}`))).bilder || []; } catch { bilderCache[id] = []; }
    }
    return bilderCache[id];
  }
  async function bilderSpeichern(id) {
    try { await api(mitAnsicht(`/api/bilder/${id}`), { method: "PUT", body: JSON.stringify({ bilder: bilderCache[id] }) }); }
    catch (err) { toast("Fotos nicht gespeichert: " + err.message); }
  }
  // auf höchstens 1600 px verkleinern, JPEG 82 %: ein Foto hat dann meist 200–400 kB
  function bildVerkleinern(datei, maxPx = 1600) {
    return new Promise((ok, fail) => {
      const img = new Image();
      img.onload = () => {
        const f = Math.min(1, maxPx / Math.max(img.width, img.height));
        const c = el("canvas", { width: Math.round(img.width * f), height: Math.round(img.height * f) });
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src);
        ok(c.toDataURL("image/jpeg", 0.82));
      };
      img.onerror = () => fail(new Error(`${datei.name} ist kein Bild`));
      img.src = URL.createObjectURL(datei);
    });
  }

  const FOTO_ARTEN = [["titel", "Titelbild"], ["aussen", "Außen"], ["innen", "Innen"], ["lage", "Lage / Stadt"], ["grafik", "Grafik (Entwicklung)"], ["galerie", "nur Galerie"]];
  function fotosBauen(box, e) {
    const id = aktuell && aktuell.id;
    if (!id) return;
    box.appendChild(el("div", { className: "hilfe-text" }, "Fürs Finanzierungsexposé: je Foto wählen, wofür es ist (Titelbild, Außen, Innen, Lage, Grafik). Werden verkleinert gespeichert."));
    const raster = el("div", { className: "fotos" });
    box.appendChild(raster);
    const zeichnen = liste => {
      raster.innerHTML = "";
      liste.forEach((b, i) => {
        const k = el("div", { className: "foto" + (i === 0 ? " titel" : "") });
        k.appendChild(el("img", { src: b.daten, alt: b.titel || `Foto ${i + 1}` }));
        const t = el("input", { type: "text", value: b.titel || "", placeholder: i === 0 ? "Titelbild" : "Beschriftung" });
        t.addEventListener("change", () => { b.titel = t.value; bilderSpeichern(id); });
        k.appendChild(t);
        const art = el("select", { title: "Wofür im Exposé" }, FOTO_ARTEN.map(([v, x]) => `<option value="${v}">${x}</option>`).join(""));
        art.value = b.kategorie || (i === 0 ? "titel" : "galerie");
        art.addEventListener("change", () => { b.kategorie = art.value; bilderSpeichern(id); });
        k.appendChild(art);
        const leiste = el("div", { className: "foto-knoepfe" });
        if (i > 0) leiste.appendChild(knopf("↑ Titel", "Als Titelbild nehmen", () => { liste.unshift(...liste.splice(i, 1)); zeichnen(liste); bilderSpeichern(id); }, "klein"));
        leiste.appendChild(knopf("×", "Foto entfernen", () => {
          const [weg] = liste.splice(i, 1);
          zeichnen(liste); bilderSpeichern(id);
          toast(`Foto${weg.titel ? ` „${weg.titel}“` : ""} entfernt.`, { knopf: "Rückgängig", fn: () => {
            liste.splice(Math.min(i, liste.length), 0, weg);
            if (raster.isConnected) zeichnen(liste); else if (aktuell && aktuell.id === id) formularBauen();
            bilderSpeichern(id);
          } });
        }, "klein weg"));
        k.appendChild(leiste);
        raster.appendChild(k);
      });
    };
    const eingabe = el("input", { type: "file", accept: "image/*", multiple: true, hidden: true });
    eingabe.addEventListener("change", async () => {
      const liste = await bilderLaden(id);
      for (const f of [...eingabe.files]) {
        if (liste.length >= 12) { toast("Höchstens 12 Fotos pro Objekt."); break; }
        try { liste.push({ id: neueId(), titel: "", kategorie: liste.length ? "galerie" : "titel", daten: await bildVerkleinern(f) }); } catch (err) { toast(err.message); }
      }
      eingabe.value = "";
      zeichnen(liste);
      bilderSpeichern(id);
    });
    const leiste = el("div", { className: "liste-leiste" });
    leiste.appendChild(knopf("+ Fotos", "Fotos hinzufügen", () => eingabe.click()));
    box.appendChild(eingabe);
    box.appendChild(leiste);
    bilderLaden(id).then(zeichnen);
  }

  // Zeilen wie „Hauptbahnhof – 350 m – 5 Min.“ oder „Mietspiegel 2025: 8,20 €/m²“ in Spalten zerlegen
  const zeilen = t => String(t || "").split("\n").map(z => z.replace(/^\s*[-•*]\s*/, "").trim()).filter(Boolean);
  const spalten = z => z.split(/\s+[–—-]\s+|:\s+/).map(x => x.trim());

  // PDF im neuen Tab: Der Tab wird sofort beim Klick geöffnet (sonst blockt der Browser das Popup), der Server rendert das HTML
  // mit Gotenberg (Chromium) zu einem echten PDF. Ohne PDF-Dienst (lokale Vorschau) zeigt der Tab die Seiten als HTML.
  async function pdfOeffnen(titel, htmlDok) {
    const tab = window.open("", "_blank");
    if (tab) tab.document.write(`<!doctype html><meta charset="utf-8"><title>${esc(titel)}</title><body style="font:15px system-ui;padding:40px;color:#444">PDF wird erstellt …</body>`);
    else toast("Der Browser hat den neuen Tab blockiert. Bitte Popups für diese Seite erlauben.");
    try {
      const r = await fetch(mitAnsicht("/api/expose-pdf"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ html: htmlDok }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).fehler || `Fehler ${r.status}`);
      const url = URL.createObjectURL(await r.blob());
      if (tab) tab.location.href = url; else window.open(url, "_blank");
      setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
    } catch (err) {
      toast("PDF-Dienst nicht erreichbar, zeige die Seiten als HTML: " + err.message);
      if (tab) { tab.document.open(); tab.document.write(htmlDok); tab.document.close(); }
    }
  }

  function drucken(titel, inhalt) {
    inhalt = inhalt.replace(/<button type="button" class="begriff"[^>]*>([^<]*)<\/button>/g, "$1");   // Begriffs-Knöpfe aus kopierten Kacheln: im PDF nur Text
    pdfOeffnen(titel, `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>${esc(titel)}</title><style>${DRUCK_CSS}</style></head><body>${inhalt}</body></html>`);
  }

  // Zustand je Gewerk in Worten (aus der Renovierungsaufstellung): Alter im Verhältnis zur typischen Lebensdauer
  function zustandListe(r, ein) {
    return gewerkStand(r.e, ein.renovierungen || []).filter(g => g.ampel !== "unbekannt" && g.letzte).map(g => {
      const anteil = g.ld && g.alter != null ? g.alter / g.ld : 0.5;
      const text = anteil <= 0.35 ? "Sehr guter Zustand" : anteil <= 0.65 ? "Guter Zustand" : anteil < 1 ? "Befriedigender Zustand" : "Erneuerung fällig";
      return { gewerk: g.name.replace(/\s*\(.*\)$/, ""), text, jahr: String(g.komplett || g.letzte.jahr) };
    });
  }

  function exposeHtml(format, bilder) {
    const r = ergebnis, e = r.e, ein = aktuell.eingaben, kaeufer = kaeuferVon(e);
    const jahre = (ein.renovierungen || []).filter(x => x.jahr).map(x => x.jahr);
    const geplant = (e.renovierung || 0) + (e.investitionen || []).filter(m => m.art !== "darlehen" && m.jahr <= e.startjahr + 2).reduce((s, m) => s + (m.betrag || 0), 0);
    const personen = (kaeufer.gesellschafter || []).map(g => g.name).filter(Boolean);
    return window.ImmoExpose.html({
      format, e, r, kaeufer, bilder,
      absender: personen.length ? personen : [(ich && ich.profil && ich.profil.name) || kaeufer.name],
      kontakt: kaeufer.kontakt || (ich ? ich.email : ""),
      zustand: zustandListe(r, ein), geplant,
      modernisierung: jahre.length ? (Math.min(...jahre) === Math.max(...jahre) ? String(jahre[0]) : `${Math.min(...jahre)}–${Math.max(...jahre)}`) : "",
    });
  }

  async function finanzierungsExpose(format, geladen) {
    const bilder = geladen || await bilderLaden(aktuell.id);   // ohne await, wenn schon geladen: sonst blockt Safari den neuen Tab
    pdfOeffnen(`Finanzierungsexposé ${ergebnis.e.name}`, exposeHtml(format, bilder));
  }

  // Vor dem Exposé (rund 8 s bis zum PDF): was fehlt, welche Seiten deshalb wegfallen (Bedingungen wie in expose.js), Formatwahl.
  // „ergänzen“ springt an die Stelle. Die Seitenzahl kommt aus dem echten HTML, expose.js bleibt unverändert
  async function exposeCheckliste() {
    if (!aktuell || !ergebnis) return;
    const dlg = $("#exposeDialog"), box = $("#exposeInhalt");
    const e = ergebnis.e, kaeufer = kaeuferVon(e), gesellschaft = kaeufer.art !== "person";
    const bilder = await bilderLaden(aktuell.id);
    const personen = (kaeufer.gesellschafter || []).filter(g => g.name);
    const hat = k => !!e[k];   // wie expose.js: jeder Inhalt zählt
    const texte = EXPOSE_TEXTE.filter(hat).length;
    const zustand = zustandListe(ergebnis, aktuell.eingaben);
    const marktwert = !!(e.vergleichspreisQm > 0 ? e.vergleichspreisQm * e.wohnflaeche : e.marktFaktor > 0 ? e.marktFaktor * e.kaltmiete * 12 : 0);
    const titelFoto = bilder.find(b => b.kategorie === "titel") || bilder[0];
    // [vorhanden, was, Stand, Sprungziel]
    const punkte = [
      [!!e.kaeufer, "Käufer", e.kaeufer ? kaeuferText(kaeufer) : "du privat. GbR oder Firma im Profil anlegen und hier wählen", "feld|Objekt und Kauf|kaeufer"],
      [!!kaeufer.vorstellung, gesellschaft ? "Vorstellung der Gesellschaft" : "Über dich", kaeufer.vorstellung ? "vorhanden" : "fehlt", "profil"],
      [hat("adresse"), "Adresse", hat("adresse") ? esc(e.adresse) : "fehlt, das Deckblatt zeigt dann nur den Namen", "feld|Objekt und Kauf|adresse"],
      [!!titelFoto, "Titelfoto", titelFoto ? "vorhanden" : "fehlt, die Seiten bleiben ohne Hintergrund", "abschnitt|Fotos fürs Exposé"],
      [bilder.length >= 4, "Fotos", `${bilder.length} von 12`, "abschnitt|Fotos fürs Exposé"],
      [texte === EXPOSE_TEXTE.length, "Texte", `${texte} von ${EXPOSE_TEXTE.length}`, "abschnitt|Texte fürs Exposé"],
      [zustand.length > 0, "Zustand je Gewerk", zustand.length ? `${zustand.length} Gewerke` : "Renovierungsaufstellung leer", "tab|renovierung"],
      [hat("exposeMarktmiete"), "Referenz-Mieten", hat("exposeMarktmiete") ? "vorhanden" : "fehlen", "feld|Texte fürs Exposé|exposeMarktmiete"],
      [marktwert, "Marktwert", marktwert ? "vorhanden" : "Marktpreis pro m² oder Faktor fehlt", "feld|Texte fürs Exposé|vergleichspreisQm"],
    ];
    const weg = [
      [!kaeufer.vorstellung, gesellschaft ? "Gesellschaft" : "Über uns"],
      [gesellschaft && personen.length < 2, "Gesellschafter"],
      [gesellschaft && personen.length > 0 && !personen.some(g => g.vita || g.foto), "Seiten je Gesellschafter"],
      [!hat("exposeLage"), "Standort"], [!hat("exposeZitat"), "Zitat"], [!hat("exposeMikro") && !hat("exposeErreichbar"), "Mikro-Lage"],
      [!zeilen(e.exposeEntwicklung).length, "Entwicklung des Orts"], [!zustand.length && !hat("exposeZustand"), "Zustand"],
      [bilder.length < 2, "Galerie"], [!marktwert, "Marktwert-Ermittlung"], [e.typ !== "ETW" && !ergebnis.einheiten.length, "Mietaufstellung"],
    ].filter(x => x[0]).map(x => x[1]);
    let format = lokalLesen().exposeFormat === "hoch" ? "hoch" : "quer";
    const seitenZahl = () => (exposeHtml(format, bilder).match(/<section class="blatt/g) || []).length;
    const fehlt = punkte.filter(p => !p[0]).length;
    box.innerHTML = `<h2 id="exposeTitel">Finanzierungsexposé</h2>
      <p class="leise">${fehlt ? `${fehlt} ${fehlt === 1 ? "Punkt fehlt" : "Punkte fehlen"}. Das PDF geht trotzdem, fehlende Seiten fallen dann weg.` : "Alles da, was das Exposé braucht."}</p>
      <ul class="checkliste">${punkte.map(([ok, was, stand, ziel]) => `<li class="${ok ? "ok" : "offen"}"><span class="haken" aria-hidden="true">${ok ? "✓" : "○"}</span>
        <span><b>${was}</b> <span class="leise">${stand}</span></span>${ok ? "" : `<button type="button" class="sprung" data-zu="${esc(ziel)}">ergänzen</button>`}</li>`).join("")}</ul>
      ${weg.length ? `<p class="entfaellt"><b>Entfällt:</b> ${weg.join(", ")}</p>` : ""}
      <div class="format-wahl" role="radiogroup" aria-label="Format">
        <label class="check"><input type="radio" name="exFormat" value="quer"${format === "quer" ? " checked" : ""}> quer, wie eine Präsentation</label>
        <label class="check"><input type="radio" name="exFormat" value="hoch"${format === "hoch" ? " checked" : ""}> hochkant, A4</label>
        <span class="leise" id="exSeiten"></span></div>
      <div class="knoepfe"><button type="button" id="exAbbrechen">Abbrechen</button><button type="button" class="primaer" id="exLos">PDF erzeugen</button></div>`;
    const seiten = () => { $("#exSeiten").textContent = `· ${seitenZahl()} Seiten`; };
    box.querySelectorAll('input[name="exFormat"]').forEach(i => i.addEventListener("change", () => { format = i.value; lokalSchreiben({ exposeFormat: format }); seiten(); }));
    $("#exAbbrechen").onclick = () => dlg.close();
    $("#exLos").onclick = () => { dlg.close(); finanzierungsExpose(format, bilder); };
    seiten();
    if (!dlg.open) dlg.showModal();
  }

  // ---------- Sprünge: aus Ergebnis, Hinweisen und Dialogen direkt an die Stelle, statt den Weg zu beschreiben ----------
  // Ziel als Text „feld|Abschnitt|feldKey“, „abschnitt|Abschnitt“, „tab|name“ oder „profil|fokus“ (data-zu an einem Knopf)
  const sprungKnopf = (text, ziel, klasse = "sprung") => `<button type="button" class="${klasse}" data-zu="${esc(ziel)}">${text}</button>`;

  // Hinweise aus rechner.js bekommen einen Sprung zur Stelle, an der man es ändert (Textmuster → Ziel). rechner.js bleibt unverändert
  const HINWEIS_ZIELE = [
    [/Verkaufspreis aus/, "feld|Prognose|bewertung", "Verkaufspreis aus"],
    [/Bodenanteil unter/, "feld|Objekt und Kauf|bodenanteil", "Bodenanteil"],
    [/Sonder-AfA §7b/, "feld|Objekt und Kauf|sonderAfa7b", "Sonder-AfA"],
    [/Degressive AfA/, "feld|Objekt und Kauf|afaArt", "AfA"],
    [/Kein Mietausfall angesetzt/, "feld|Miete und Kosten|mietausfall", "Mietausfall"],
    [/Nach der Zinsbindung sind noch/, "feld|Finanzierung|d1Tilgung", "Tilgung"],
    [/Vorfälligkeitsentschädigung/, "feld|Finanzierung|vfeZinsdiff", "Zinsdifferenz"],
    [/Datum der letzten Mieterhöhung|kein „vermietet ab“|Ohne Vergleichsmiete|über der Vergleichsmiete/, "abschnitt|Mieterliste", "Mieterliste"],
    [/im Szenario|^(Mieterhöhung|Neuvermietung|Modernisierung) \d{4}/, "abschnitt|Ereignisse", "Ereignisse"],
    [/in den ersten 3 Jahren über 15 %|knapp unter der 15-%-Grenze/, "feld|Objekt und Kauf|renovierung", "Renovierung"],
    [/Puffer, kein Geld|ohne geplante Investitionen|^Maßnahme „|^Nachbeleihung \d{4}|aus der Rücklage/, "abschnitt|Investitionen & Nachbeleihung", "Investitionen"],
    [/Kaufpreisfaktor .* sehr teuer|Bruttomietrendite/, "feld|Objekt und Kauf|kaufpreis", "Kaufpreis"],
    [/der Kreditrate/, "feld|Finanzierung|eigenkapital", "Finanzierung"],
    [/Spekulationsfrist/, "feld|Prognose|jahre", "Haltedauer"],
  ];
  const hinweisSprung = text => { const z = HINWEIS_ZIELE.find(([muster]) => muster.test(text)); return z ? ` ${sprungKnopf(`Zu „${z[2]}“`, z[1])}` : ""; };

  // Weitere Ziele: „karte|Abschnitt|Nr|feldKey“ (Karte in einer Liste, z. B. Investition) und „einheit|id“ (Karte der Mieterliste)
  function springen(ziel) {
    const [art, a, b, c] = String(ziel).split("|");
    if (art === "tab") { tabZeigen(a); $(".tabs").scrollIntoView({ behavior: "smooth", block: "start" }); }
    else if (art === "profil") profilOeffnen(a || null);
    else if (art === "karte") zuEingabe(a, c || null, d => d.querySelectorAll(":scope > .felder > .liste-karte")[+b]);
    else if (art === "einheit") { offeneEinheiten.add(a); zuEingabe("Mieterliste", null, d => d.querySelector(`.einheit-karte[data-id="${CSS.escape(a)}"]`)); }
    else zuEingabe(a, art === "feld" ? b : null);
  }

  // Abschnitt (samt „Erweitert“ und „Mehr Felder“) öffnen, hinscrollen, Feld kurz markieren. Am Handy liegt die Seitenleiste über
  // dem Ergebnis, dann scrollt die Seite. Fokus nur mit Maus, sonst geht am Handy ungefragt die Tastatur auf
  function zuEingabe(titel, feld, karte) {
    if (!aktuell) return;
    const d = $(`#eingaben details[data-titel="${CSS.escape(titel)}"]`);
    if (!d) { toast(einfach() ? `„${titel}“ gibt es erst mit „Alle Werkzeuge zeigen“ im ⋯-Menü.` : `„${titel}“ gibt es bei diesem Objekt nicht.`); return; }
    const gruppe = d.closest("details.erweitert");
    if (gruppe) gruppe.open = true;
    d.open = true;
    let ziel = (karte && karte(d)) || d;
    if (ziel.tagName === "DETAILS") ziel.open = true;
    const f = feld && ziel.querySelector(`.feld[data-k="${CSS.escape(feld)}"], .mini[data-k="${CSS.escape(feld)}"]`);
    if (f) {
      const zu = f.closest(".mehr-felder");
      if (zu && zu.hidden) {
        zu.hidden = false;
        lokalSchreiben({ mehrOffen: [...new Set((lokalLesen().mehrOffen || []).concat(titel))] });
        if (ergebnis) formularAktualisieren(ergebnis);
      }
      const ug = f.closest("details.untergruppe");
      if (ug) ug.open = true;
      ziel = f;
    }
    ziel.scrollIntoView({ behavior: "smooth", block: f || ziel !== d ? "center" : "start" });
    ziel.classList.remove("blinkt"); void ziel.offsetWidth; ziel.classList.add("blinkt");
    if (f && matchMedia("(pointer: fine)").matches) f.querySelector("input, select, textarea")?.focus({ preventScroll: true });
  }

  // Teilen-Link (nur lesen, ohne Anmeldung): anlegen, kopieren, widerrufen. Der Server gibt dabei keine privaten Felder heraus
  async function teilenDialog() {
    if (!aktuell) return;
    await jetztSpeichern();
    if (aktuell.frisch || !objekte.some(o => o.id === aktuell.id && (o.version || o.geaendert))) { toast("Erst speichern: trag etwas ein, dann geht das Teilen."); return; }
    const url = mitAnsicht(`/api/freigabe/${aktuell.id}`), name = aktuell.name;
    let stand;
    try { stand = await api(url); } catch (err) { toast("Geht gerade nicht: " + err.message, { fehler: true }); return; }
    const dlg = el("dialog", { className: "teilen-dlg" });
    dlg.setAttribute("aria-label", "Teilen-Link");
    document.body.appendChild(dlg);
    const zeichnen = () => {
      dlg.innerHTML = `<div class="dialog"><h2>„${esc(name)}“ teilen</h2>
        <p>Wer den Link hat, sieht das Objekt <b>ohne Anmeldung</b> mit allen Szenarien und Diagrammen, immer im aktuellen Stand. Speichern kann dort niemand, ausprobieren schon (bleibt im eigenen Browser).</p>
        <p class="leise">Nicht dabei: deine Steuerdaten (gerechnet wird mit Standardwerten), Käufer, Notizen, Prüfliste, gelbe Prüfmarken, Sicherheiten und Fotos.</p>
        ${stand.url ? `<div class="teilen-link"><input type="text" readonly value="${esc(stand.url)}" aria-label="Link"><button type="button" class="primaer" data-w="kopieren">Kopieren</button></div>` : ""}
        <div class="knoepfe">
          ${stand.url ? `<button type="button" class="gefahr" data-w="weg">Link widerrufen</button>` : `<button type="button" class="primaer" data-w="neu">Link erstellen</button>`}
          <button type="button" data-w="zu">Schließen</button>
        </div></div>`;
      const feld = dlg.querySelector("input");
      if (feld) feld.addEventListener("focus", () => feld.select());
    };
    dlg.addEventListener("click", async ev => {
      const w = ev.target.closest("[data-w]")?.dataset.w;
      if (w === "zu") dlg.close();
      else if (w === "kopieren") {
        try { await navigator.clipboard.writeText(stand.url); toast("Link kopiert."); } catch { dlg.querySelector("input").select(); toast("Markiert, jetzt Strg+C bzw. Kopieren."); }
      } else if (w === "neu") {
        try { stand = await api(url, { method: "POST", body: "{}" }); zeichnen(); } catch (err) { toast("Konnte keinen Link erstellen: " + err.message, { fehler: true }); }
      } else if (w === "weg") {
        try { await api(url, { method: "DELETE" }); stand = { url: null }; zeichnen(); toast("Link widerrufen, er zeigt nichts mehr."); } catch (err) { toast("Konnte nicht widerrufen: " + err.message, { fehler: true }); }
      }
    });
    dlg.addEventListener("close", () => dlg.remove());
    zeichnen();
    dlg.showModal();
  }

  // Was ein Objekt beim Weitergeben nicht mitnimmt: Steuerdaten und Käufer der Person, Prüfmarken, eigene Notizen und die Prüfliste
  // (dort stehen oft Verhandlungsstand und Kontakte), eigene Sicherheiten und Wunschkonditionen fürs Exposé. Gilt für .immokalk und alte Links
  function weitergebenBereinigen(eingaben) {
    const ein = JSON.parse(JSON.stringify(eingaben || {}));
    for (const k of STEUER_FELDER.map(f => f.k).concat(["kaeufer", "pruefen", "quelle", "notiz", "dd", "ddEigene", "exposeAngebot", "exposeKonditionen"])) delete ein[k];
    return ein;
  }

  // Austauschdatei: das Objekt ohne persönliche Daten, öffnet sich in jedem Immokalk
  function dateiExport() {
    const daten = { format: "immokalk", version: 1, erstellt: new Date().toISOString(), objekt: { name: aktuell.eingaben.name, eingaben: weitergebenBereinigen(aktuell.eingaben) } };
    herunterladen(dateiname(aktuell.eingaben.name) + ".immokalk", JSON.stringify(daten, null, 1), "application/json");
    toast("Datei gespeichert. Ohne deine Steuerdaten, Käufer, Notizen und Prüfliste.");
  }

  async function dateiImport(datei) {
    try {
      const d = JSON.parse(await datei.text());
      const o = d && d.format === "immokalk" ? d.objekt : d && d.eingaben ? d : null;
      if (!o || typeof o.eingaben !== "object") throw new Error("keine Immokalk-Datei");
      const ein = Object.assign({}, o.eingaben);
      for (const k of STEUER_FELDER.map(f => f.k).concat(["kaeufer", "beispiel"])) delete ein[k];
      neuesObjekt(Object.assign(ein, { name: (o.name || ein.name || "Objekt") + " (importiert)" }));
      toast("Objekt geöffnet und gespeichert. Gerechnet wird mit deiner Steuer.");
    } catch (err) { toast("Konnte die Datei nicht öffnen: " + err.message); }
  }

  // ---------- Chat mit dem Server-Claude (unten rechts, nur Admins) ----------
  // Der Server reicht Text, Dateien und den Kontext des offenen Objekts an Claude weiter. Claude arbeitet per MCP direkt
  // in den Objekten. Ändert er etwas, laden wir die Objekte neu und öffnen das aktuelle frisch.
  let chat = null, chatAnhaenge = [], chatJob = null;
  const WERKZEUG_TEXT = {
    Read: i => `liest ${i}`, WebFetch: i => `ruft ${i.replace(/^https?:\/\//, "").slice(0, 50)} ab`, WebSearch: i => `sucht „${i}“`,
    mcp__immokalk__objekte_auflisten: () => "schaut deine Objekte durch", mcp__immokalk__objekt_lesen: () => "liest ein Objekt",
    mcp__immokalk__objekt_anlegen: () => "legt ein Objekt an", mcp__immokalk__objekt_aendern: () => "ändert ein Objekt",
    mcp__immokalk__felder_beschreibung: () => "schaut die Felder nach",
  };
  const werkzeugText = x => (WERKZEUG_TEXT[x.name] || (() => x.name.replace(/^mcp__immokalk__/, "")))(x.info || "");

  // kleines Markdown: Absätze, Listen, Überschriften, **fett**, *kursiv*, `code`, Links. Erst maskieren, dann formatieren
  function md(text) {
    const inline = s => esc(s)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
      .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, "$1<i>$2</i>")
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|#objekt=[\w-]+)\)/g, (_, t, u) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`)
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (_, v, u) => `${v}<a href="${u}" target="_blank" rel="noopener">${u.length > 60 ? u.slice(0, 57) + "…" : u}</a>`);
    const out = [];
    let liste = null;
    for (const zeile of String(text || "").replace(/\r/g, "").split("\n")) {
      const li = zeile.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
      if (li) {
        const art = /^\s*\d/.test(zeile) ? "ol" : "ul";
        if (!liste || liste.art !== art) { if (liste) out.push(`</${liste.art}>`); liste = { art }; out.push(`<${art}>`); }
        out.push(`<li>${inline(li[1])}</li>`);
        continue;
      }
      if (liste) { out.push(`</${liste.art}>`); liste = null; }
      const h = zeile.match(/^#{1,4}\s+(.*)$/);
      if (h) out.push(`<p><b>${inline(h[1])}</b></p>`);
      else if (zeile.trim()) out.push(`<p>${inline(zeile)}</p>`);
    }
    if (liste) out.push(`</${liste.art}>`);
    return out.join("");
  }

  function chatKontext() {
    if (!aktuell || !ergebnis) return null;
    const r = ergebnis, e = r.e, k = r.kz, z = v => v == null || !isFinite(v) ? "–" : Math.round(v);
    return { id: aktuell.id, name: aktuell.eingaben.name, zahlen: {
      typ: e.typ, ort: e.ort, kaufpreis: z(r.kaufpreis), kaufpreisAngebot: z(r.kaufpreisMarkt), gesamtkosten: z(r.gesamtkosten), eigenkapital: z(r.ekEinsatz), darlehen: z(r.darlehen), verkaeuferdarlehen: z(r.d3),
      zins: e.d1Zins, tilgung: e.d1Tilgung, kaltmieteMonat: z(e.kaltmiete), faktor: k.faktor ? k.faktor.toFixed(1) : "–", bruttorendite: pct(k.bruttorendite),
      cashflowMonat1NachSteuer: z(k.cfNachMonat1), maxZuzahlungMonat: z(k.maxZuzahlungMonat), kapitaldienstdeckung: k.dscr ? k.dscr.toFixed(2) : "–",
      irrNachSteuer: r.rendite == null ? "–" : pct(r.rendite), etfIrrNachSteuer: pct(etfNachSteuer(r)), vsEtf: z(r.vorsprung), haltedauer: e.jahre, wertsteigerung: e.wertsteigerung,
      szenario: e.szenario >= 0 ? e.szenarien[e.szenario].name : "wie gehabt", offenerTab: aktiverTab } };
  }

  function chatZeichnen() {
    const v = $("#chatVerlauf");
    const n = (chat && chat.nachrichten) || [];
    v.innerHTML = n.length ? n.map(m => m.rolle === "ich"
      ? `<div class="chat-msg ich">${m.text ? md(m.text) : ""}${(m.dateien || []).length ? `<div class="chat-dateien">${m.dateien.map(d => `<span>${esc(d)}</span>`).join("")}</div>` : ""}</div>`
      : `<div class="chat-msg claude${m.ok === false ? " fehler" : ""}">${md(m.text)}${(m.geaendert || []).length ? `<div class="chat-geaendert">Geändert: ${m.geaendert.map(id => { const o = objekte.find(x => x.id === id); return `<a href="#objekt=${esc(id)}">${esc(o ? o.name : id)}</a>`; }).join(", ")}</div>` : ""}</div>`).join("")
      : `<div class="chat-leer"><b>Frag mich was zu deinen Objekten.</b><p>Zum Beispiel: „Lies das Exposé und leg das Objekt an“, „Warum ist der Cashflow negativ?“, „Trag aus den Protokollen die Renovierungen ein“. Dateien per Büroklammer, Ziehen oder Einfügen, Links einfach in den Text.</p></div>`;
    if (chatJob) v.insertAdjacentHTML("beforeend", `<div class="chat-msg claude laeuft"><span class="punkte"><i></i><i></i><i></i></span> <span id="chatStatus">denkt nach …</span></div>`);
    v.scrollTop = v.scrollHeight;
    $("#chatAnhaenge").innerHTML = chatAnhaenge.map((f, i) => `<span>${esc(f.name)} <button type="button" data-i="${i}" aria-label="Entfernen">×</button></span>`).join("");
    $("#chatAnhaenge").querySelectorAll("button").forEach(b => b.addEventListener("click", () => { chatAnhaenge.splice(+b.dataset.i, 1); chatZeichnen(); }));
    $("#chatSenden").disabled = !!chatJob;
  }

  // Chat-Knopf unten rechts (PC) und in der Kurzleiste (Handy) zeigen denselben Zustand
  const chatKnoepfe = (klasse, an) => ["#chatKnopf", "#kurzChat"].forEach(s => $(s).classList.toggle(klasse, an));
  function chatOffen(offen) {
    $("#chatFenster").hidden = !offen;
    chatKnoepfe("an", offen);
    lokalSchreiben({ chatOffen: offen });
    // Am Handy nicht von selbst fokussieren, sonst springt ungefragt die Tastatur auf
    if (offen) { chatZeichnen(); if (matchMedia("(pointer: fine)").matches) $("#chatText").focus(); }
  }

  function dateienDazu(liste) {
    for (const f of liste) {
      if (chatAnhaenge.length >= 40) { toast("Höchstens 40 Dateien auf einmal."); break; }
      chatAnhaenge.push(f);
    }
    if (chatAnhaenge.reduce((s, f) => s + f.size, 0) > 60 * 1024 * 1024) { toast("Zusammen höchstens 60 MB."); chatAnhaenge.pop(); }
    chatZeichnen();
  }

  async function chatSenden() {
    const text = $("#chatText").value.trim();
    if (chatJob || (!text && !chatAnhaenge.length)) return;
    nachziehen();
    await jetztSpeichern();   // Claude soll den aktuellen Stand sehen
    const dateien = await Promise.all(chatAnhaenge.map(f => new Promise((ok, fail) => {
      const rd = new FileReader(); rd.onload = () => ok({ datei: rd.result.split(",")[1], dateiname: f.name }); rd.onerror = fail; rd.readAsDataURL(f);
    })));
    chat.nachrichten.push({ rolle: "ich", text, dateien: chatAnhaenge.map(f => f.name) });
    const vorher = { text, anhaenge: chatAnhaenge };
    $("#chatText").value = ""; $("#chatText").style.height = ""; chatAnhaenge = [];
    chatJob = { id: null, ab: 0 };
    chatZeichnen();
    try {
      const j = await api(mitAnsicht("/api/chat"), { method: "POST", body: JSON.stringify({ text, dateien, kontext: chatKontext() }) });
      chatJob.id = j.job;
      chatWarten();
    } catch (err) {
      chatJob = null;
      chat.nachrichten.pop();
      $("#chatText").value = vorher.text; chatAnhaenge = vorher.anhaenge;
      chat.nachrichten.push({ rolle: "claude", ok: false, text: err.message });
      chatZeichnen();
    }
  }

  async function chatWarten() {
    while (chatJob && chatJob.id) {
      let st;
      try { st = await api(`/api/chat/job?id=${encodeURIComponent(chatJob.id)}&ab=${chatJob.ab}`); }
      catch (err) { st = { fertig: true, ok: false, antwort: err.message, fehlerNetz: true }; }
      if (st.ereignisse && st.ereignisse.length) {
        chatJob.ab += st.ereignisse.length;
        const s = $("#chatStatus");
        if (s) s.textContent = werkzeugText(st.ereignisse[st.ereignisse.length - 1]) + " …";
      }
      if (st.fertig) {
        chatJob = null;
        if (st.fehlerNetz) chat.nachrichten.push({ rolle: "claude", ok: false, text: st.antwort });
        else chat = await api("/api/chat").catch(() => chat);
        if ((st.geaendert || []).length) await chatObjekteNeu(st.geaendert, st.neu || []);
        chatZeichnen();
        if ($("#chatFenster").hidden) { chatKnoepfe("neu", true); toast("Claude hat geantwortet."); }
        return;
      }
      await new Promise(ok => setTimeout(ok, 1500));
    }
  }

  async function chatObjekteNeu(geaendert, neu) {
    await objekteLaden();
    // Das frische Startobjekt gibt es auf dem Server noch nicht: dann gleich das eingelesene Objekt öffnen
    if (aktuell && aktuell.frisch && neu.length) {
      const o = objekte.find(x => x.id === neu[0]);
      if (o) { oeffnen(o); toast("Claude hat das Objekt eingetragen."); return; }
    }
    listeZeichnen();
    const offen = aktuell && geaendert.includes(aktuell.id) && objekte.find(o => o.id === aktuell.id);
    if (offen) { oeffnen(offen); toast("Claude hat das offene Objekt geändert, es ist neu geladen."); }
    else if (neu.length) toast(`Claude hat ${neu.length === 1 ? "ein neues Objekt" : neu.length + " neue Objekte"} angelegt.`);
  }

  async function chatEinrichten() {
    if (!ich || !ich.admin) return;   // läuft auf dem Server-Claude, also wie das Einlesen nur für Admins
    try { chat = await api("/api/chat"); } catch { return; }
    $("#chatKnopf").hidden = false;
    $("#kurzChat").hidden = false;
    $("#chatKnopf").addEventListener("click", () => { chatKnoepfe("neu", false); chatOffen($("#chatFenster").hidden); });
    $("#chatZu").addEventListener("click", () => chatOffen(false));
    $("#chatNeu").addEventListener("click", async () => {
      if (chatJob || !chat.nachrichten.length || !confirm("Neuen Chat anfangen? Der alte wird archiviert.")) return;
      chat = await api("/api/chat", { method: "DELETE" });
      chatZeichnen();
    });
    $("#chatForm").addEventListener("submit", ev => { ev.preventDefault(); chatSenden(); });
    const ta = $("#chatText");
    if (matchMedia(HANDY_VOLL).matches) ta.placeholder = "Nachricht an Claude …";   // der lange Text bricht im einzeiligen Feld um
    ta.addEventListener("keydown", ev => { if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); chatSenden(); } });
    ta.addEventListener("input", () => { ta.style.height = ""; ta.style.height = Math.min(ta.scrollHeight, 160) + "px"; });
    ta.addEventListener("paste", ev => { const f = [...(ev.clipboardData || {}).files || []]; if (f.length) { ev.preventDefault(); dateienDazu(f); } });
    $("#chatDatei").addEventListener("change", ev => { dateienDazu([...ev.target.files]); ev.target.value = ""; });
    const fenster = $("#chatFenster");
    fenster.addEventListener("dragover", ev => { ev.preventDefault(); fenster.classList.add("ziehen"); });
    fenster.addEventListener("dragleave", ev => { if (!fenster.contains(ev.relatedTarget)) fenster.classList.remove("ziehen"); });
    fenster.addEventListener("drop", ev => { ev.preventDefault(); fenster.classList.remove("ziehen"); dateienDazu([...ev.dataTransfer.files]); });
    // Links auf Objekte im Chat öffnen das Objekt hier, statt eine neue Seite zu laden
    $("#chatVerlauf").addEventListener("click", ev => {
      const a = ev.target.closest("a");
      const id = a && (a.getAttribute("href").match(/#objekt=([\w-]+)$/) || [])[1];
      if (!id) return;
      ev.preventDefault();
      const o = objekte.find(x => x.id === id);
      if (o) oeffnen(o); else toast("Objekt nicht gefunden (andere Ansicht?).");
    });
    if (chat.job) { chatJob = { id: chat.job, ab: 0 }; chatWarten(); }
    // Nach dem Neuladen nur am PC wieder öffnen: Am Handy liegt der Chat als Vollbild über allem
    if (lokalLesen().chatOffen && !matchMedia(HANDY_VOLL + ", (pointer: coarse)").matches) chatOffen(true);
  }

  start();
})();
