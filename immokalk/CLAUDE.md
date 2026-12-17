# Immo-Rechner – Hinweise für Claude

Renditerechner für Kapitalanlage-Immobilien (Rechtsstand 2026). Läuft als Container `immo` auf dem Heimserver:
**https://immokalk.example.org** (Port 8090 nur noch an localhost, im LAN kein Zugang mehr). Git-Repo seit 30.09. (`core.autocrlf=false`, sonst bricht `deploy.sh`). 
Inspiration war der „Zaster Immo-Rechner“; bewusst anders: Urteil über IRR nach Steuern und ETF-Vergleich statt „Vermögensstand“.

## Aufbau
| Datei | Zweck |
|---|---|
| `app/static/rechner.js` | Rechenkern, ohne DOM. `Immo.rechnen(eingaben)` liefert alles. Läuft auch in Node (Tests) |
| `app/static/ui.js` | Oberfläche: Formular aus dem Schema `ABSCHNITTE`, SVG-Diagramme, Tabs, Export, Profil, Einrichtungsassistent, Führung |
| `app/static/index.html`, `app.css` | Seite, Hell/Dunkel über `:root[data-theme]` |
| `app/server.py` | Python-Standardbibliothek: statische Dateien, `/api/ich`, `/api/objekte`, `/api/profil`, `/api/claude/token`, `/api/expose`, MCP `/api/mcp/<token>` (Übersicht im Kopf der Datei) |
| `Dockerfile`, `deploy.sh` | Image `heimserver/immo`. Stack-Datei: `Projekte\Heimserver\stacks\immo\compose.yaml` |

- Gerechnet wird komplett im Browser, der Server speichert nur. Gespeichert wird automatisch (700 ms nach der letzten Eingabe),
  Fallback `localStorage` (Schlüssel `objekte:<email>`). Löschen verschiebt in den Papierkorb des Nutzers (Volume `immo-daten`)

## Mehrere Nutzer (seit 30.09.2026)
- **Anmeldung:** Cloudflare Access (Gruppe `wolke-immokalk`) schickt das JWT mit, `wer()` fragt `ZUGANG_URL/intern/pruefen?dienst=immokalk`
  (Stack zugang, interner Port 8081) und merkt sich die Antwort 60 s. Ohne gültiges JWT 401, auch `/api/health` ausgenommen (für den Healthcheck)
- **Speicher:** `/data/nutzer/<sha256(email)[:20]>/{objekte,papierkorb}/`, `profil.json` (Name, `steuer`, `claude`). Altbestand aus `/data/objekte`
  ist beim ersten Start zu `ALT_BESITZER` (Betreiber) umgezogen. Sicherung davor: `/opt/appdata/immo-daten-vor-mehrbenutzer-*.tgz`
- **Admin** (zugang sagt `admin`): `?nutzer=<email>` an allen `/api`-Aufrufen, darf ansehen und bearbeiten (Entscheidung des Betreibers). Speichert dann
  `"von": "admin:<email>"`. Oberfläche: Auswahl „Meine Objekte / Name“ im Kopf (am Handy im ⋯-Menü), gelb nur in der Fremdansicht
  (`body.fremd`), dazu ein klebender gelber Balken in `#oben` und ein gelber Rahmen um die Eingaben
- **Steuer im Profil:** `STEUER` (zve, veranlagung, kirche, einkommenSteigerung, grenzManuell) steht in `profil.json` und wird beim Speichern in jedes
  Objekt geschrieben (`objekt_speichern`), damit `rechner.js` unverändert bleibt. Profil anfangs aus dem zuletzt geänderten Objekt
- **Eigener Claude per MCP** (Wunsch des Betreibers statt API-Key): Profil → „Mit meinem Claude verbinden“ erzeugt `https://immokalk.example.org/api/mcp/<token>`
  (einmal sichtbar, gespeichert nur als SHA-256 in `/data/mcp-tokens.json`, ein Token pro Nutzer). `api/mcp` ist in `dienste.json` als Bypass eingetragen.
  Streamable HTTP ohne SSE, JSON-RPC: initialize (mit `instructions`), tools/list, tools/call, prompts/*, ping. Werkzeuge: `felder_beschreibung`,
  `objekte_auflisten`, `objekt_lesen`, `objekt_anlegen`, `objekt_aendern` (nur Felder aus `FELDER` + `FELDER_MEHR`, Einheiten über `einheiten_saeubern`,
  `pruefen` = Feldnamen zum Prüfen, `quelle: "claude"`, höchstens 30 neue Objekte am Tag). Jeder Aufruf setzt `profil.claude.zuletzt` („Verbindung testen“)
- **Claude darf alles ändern** (Betreiber 19.10.2026): neben `FELDER`/`FELDER_MEHR` (inzwischen alle Einzelfelder des Objekts, auch AfA, GrESt,
  `szenario`; `AUTO_FELDER` dürfen `null` sein) die Listen `ereignisse`, `szenarien`, `investitionen`, `ddEigene` (ersetzen) bzw. `*_neu` (anhängen;
  bei `ereignisse_neu` werden doppelte ids umbenannt und die Szenarien desselben Aufrufs mit umgestellt, die Antwort nennt alle ids) und
  `aktiv` (Index des Szenarios für die Hauptrechnung, ungültig → -1). Säubern in `szenarien_saeubern`/`investitionen_saeubern`/`dd_eigene_saeubern`,
  den Rest erledigt `normalisieren()` im Browser. Steuer bleibt im Profil. Neue Eingabefelder hier und in `felder_beschreibung` mitpflegen
- **Ohne eigenen Claude kein Einlesen** (Entscheidung des Betreibers). Nur Admins dürfen `/api/expose` (Server-Claude): mehrere Dateien bis 40 Stück/60 MB,
  PDF und Bilder per Read, `.xlsx`/`.docx`/`.txt`/`.csv` als Text (`xlsx_text`, `docx_text`, nur Standardbibliothek), ZIPs werden ausgepackt,
  `.xls`/`.doc` übergangen und in `uebergangen` gemeldet. Mehr als eine Datei = Datenraum-Prompt mit Quelle je Punkt, Zeitlimit 10 min
- **Oberfläche:** `ABSCHNITTE` mit `schritt` (1–4), `unter` (Mieterliste unter Schritt 2), `mehr` (Feld hinter „Mehr Felder“, auch als Funktion),
  `erweitert` (Szenarien, Investitionen, Notizen in der Gruppe „Erweitert“), `tour` (Text der Führung). Felder aus `pruefen` sind gelb, die Marke
  verschwindet beim Bearbeiten. `assistent("neu"|"einlesen")`: Start → (Admin: welcher Claude) → verbinden → Auftrag kopieren → wartet per
  `/api/objekte` alle 3 s auf `von: "claude"` → öffnet das Objekt → `tour()`. `#objekt=<id>` öffnet ein Objekt direkt (Link aus dem MCP-Ergebnis)
- **Responsiv und Touch** (Paket 1 der UI-Analyse, 18.10.2026): `.feld` Feldspalte `minmax(130px, 42%)`, mit Auswahl 55 %, unter 640 px
  Auswahlen einspaltig. `.zwei` mit `minmax(0, 1fr)` (sonst ragen Karten mit langen Tabellenzeilen raus). Unter `(pointer: coarse)` 16 px in
  allen Feldern (iOS zoomt sonst), Tippflächen ≥ 38 px, Auswahlen in den Mini-Rastern (`.schritt`) über die volle Breite, leere Füll-Spans aus.
  Tabs heißen Überblick, Einheiten, Jahre, Szenarien, Stresstest, Steuer, Prüfliste, Renovierung, Vergleich; `aria-selected` + roving tabIndex
  + Pfeiltasten, unter 640 px umbrechend ohne Abstand (zwei Zeilen ab 360 px). Prüfliste unter 640 px mit Knöpfen unter dem Text
- **Profil:** Kopfknopf heißt „Profil“ (Name im title). Steuer-Tab „Steuerdaten ändern“ → `profilOeffnen("zve")`. Der Dialog arbeitet auf einer
  Kopie: Schließen und Esc fragen bei Änderungen nach (Esc per keydown auf document abgefangen, weil Chrome ein zweites `cancel` ohne neue
  Nutzeraktion nicht verhindern lässt), Enter speichert (Schließen ist `type="button"`). Grenzsteuersatz rechnet beim Tippen mit, Speichern klebt unten
- **Handy, Ergebnis zuerst** (Paket 2, 18.10.2026, Betreiber nutzt Android):
  - Live-Rechnung entprellt: Tippen ruft `rechnenUndZeigen(true)` → `schnellTeil` einmal pro Bild (rechnen, Formular, Urteil, Kurzleiste,
    Kacheln), `langsamTeil` 250 ms nach der letzten Taste (Break-even-Kachel, danach der aktive Tab als eigene Aufgabe). Ohne Argument läuft
    beides sofort. `nachziehen()` vor Menüaktionen (steckt in `zu()`), Chat-Senden und Tabwechsel. Beim `change` eines Feldes nur
    `schnellNachziehen()`: den Tab zwischen mousedown und click neu zu bauen, ließe den Klick ins Leere gehen. `gemerkt(art, e, fn)` merkt
    Break-even, `verkaufVerlauf` und die Zahlen der Vergleichszeilen je JSON der Eingaben ohne `OHNE_RECHNUNG` (Prüfliste, Renovierungen,
    Notiz, Exposé-Texte, Szenario-Chips). Der Vergleich rechnet das offene Objekt mit `aktuell.eingaben`. `eur`/`pct` mit gecachtem `Intl.NumberFormat`
    (`toLocaleString` war der größte Posten im Rendite-Graphen). Gemessen am Handy mit 4× CPU-Drosselung, 6 Tasten: bis zum Bild 240–512 → 32–72 ms
  - Kurzleiste `#kurzleiste` unter 980 px, klebt oben (Wahl des Betreibers statt Umschalter „Eingaben | Ergebnis“; unten läge sie unter der
    Android-Tastatur). Ampel aus `urteilBewerten(r)`, IRR, Δ in Prozentpunkten seit dem Fokus auf ein Feld, Cashflow/Monat, vs. ETF, in der
    Fremdansicht gelb mit „bei Name“. Tipp → Urteil, im Ergebnisbereich (IntersectionObserver auf `.ergebnis`, obere Bildschirmhälfte) → zurück
    zum zuletzt fokussierten Feld, ohne Fokus (keine Tastatur). `#kurzChat` spiegelt `#chatKnopf` (der ist unter 980 px aus). Der Kopf liegt
    unter 980 px mit z-index 13 über der Leiste (Menüs). `scroll-padding-top: 60px`. Unter 980 px nur Schritt 1 offen, „Mehr Felder“ ohne
    localStorage. Unter 640 px steht im Urteil die große Zahl zuerst. Führung endet am Handy mit „Oben in der Leiste …“
  - Tabellen: `kompakt(wrap, neben)` blendet unter 640 px die Spalten mit diesen Nummern aus, Knopf „Alle n Spalten“ (`alleSpalten` im
    localStorage, gilt für alle). Erste Spalte klebt, Scrollschatten rechts (Hintergrund `local`/`scroll`), `.umbruch-erste` lässt sie umbrechen.
    `.lang` (Jahre, Einheiten, Stresstest, Vergleich) nur bis 980 px max. 70vh mit klebendem Kopf und Schatten unten, am PC ganz sichtbar.
    Kernspalten: Jahre (Jahr, Miete, Steuereffekt, CF nach St., Anteil; Invest., Kredit, Erhaltung nur wenn vorhanden), Stresstest (Szenario, IRR,
    vs. ETF), Szenarien (Szenario, CF, IRR, vs. ETF), Maßnahmen, Einheiten (Einheit, Miete, Potenzial, nächste Erhöhung), Renovierungsstand
    (Gewerk, Stand mit Fällig-Jahr über `.nur-kompakt`, Knöpfe), Mietverlauf. Alle passen bei 390 px ohne Wischen.
    Vergleich: Ampel + Szenario unter dem Namen, IRR und vs. ETF vorn, Sortieren per Kopf (`vergleichSort`), unter 640 px Karten.
    Renovierungsliste unter 640 px als Karten (`data-reno`), beim Wechsel über 640 px zeichnet der Tab neu
  - Diagramme in echter Breite: `chartMass` (W = Breite des Ziels, H = max(Mindesthöhe, W × altes Verhältnis), groß im Dialog hochkant die
    freie Höhe), 12 px Schrift, x-Beschriftung etwa alle 46 px (`xMarken`), Euro-Achse ohne „k“ (`euroAchse`, Einheit „in Tsd. €“ in
    `.chart-oben` über dem SVG), Legende mit Strichart. ResizeObserver zeichnet bei > 20 px Breitenänderung neu, nicht über `tabZeigen`.
    Touch: Tipp oder waagrecht ziehen zeigt den Tooltip (Pointer-Events, `touch-action: pan-y` am `<svg>`, an Kindern wirkt es in Chrome nicht;
    senkrecht wischen = `pointercancel` blendet ihn aus), ⤢-Knopf vergrößert; Maus: Klick auf die
    Fläche vergrößert (Entscheidung des Betreibers 01.10.). PDF: `grafiken()` zeichnet Vermögen und Cashflow fest mit 640 Breite
  - Dialoge bei `HANDY_VOLL` (unter 640 px oder Touch im Querformat bis 500 px Höhe, gleiche Bedingung in app.css): Profil und Diagramm als
    Vollbild (`inset: 0`), übrige als Sheet von unten, Chat als Vollbild. `interactive-widget=resizes-content`
    im viewport-Meta (Chrome Android verkleinert das Layout mit der Tastatur, Leiste und Vollbild bleiben sichtbar). Fokus beim Öffnen: am Handy
    auf der Profil-Überschrift (`autofocus` und `tabindex` setzt `profilOeffnen` nur ohne `pointer: fine`, am PC wie vorher aufs erste Feld),
    Chat-Eingabe nur bei `pointer: fine`, der Chat öffnet sich am Handy nach dem Neuladen nicht selbst. Führung beim Tippen nur mit Kopf und Knöpfen
- **Kopf, Menüs, Wege, Begriffe** (Paket 4 der UI-Analyse, 18.10.2026):
  - Bis 640 px ist der Kopf eine Zeile (Haus, Objektwahl, ⋯). `.nur-gross` verschwindet dort, `.nur-klein` erscheint im ⋯-Menü und löst per
    `data-klick` den echten Knopf aus (ids bleiben). Unter dem Kopf klebt `#oben` (bis 980 px `top: 0`, darüber `top: var(--kopf-h)`) mit dem
    Fremd-Balken; die Ergebnis-Kurzleiste aus Paket 2 gehört auch dort hinein. `--kopf-h`/`--oben-h` misst `kopfHoeheMessen()` per ResizeObserver,
    die Seitenleiste nutzt sie für `top` und `max-height`
  - Download: Auswertung, **ein** Eintrag „Finanzierungsexposé …“ (Betreiber 18.10.: statt quer/hochkant) mit Checkliste `exposeCheckliste()`:
    was fehlt (mit „ergänzen“-Sprung), welche Seiten wegfallen (Bedingungen wie in `expose.js`, dort nichts geändert), Format (gemerkt), Seitenzahl
    aus dem echten HTML. Dazu .immokalk, .md, CSV. ⋯: Datei öffnen, Führung, einfache Ansicht, getrennt darunter Papierkorb.
    **Gestrichen:** „Link mit Eingaben kopieren“ (Betreiber 18.10., alte `#e=`-Links öffnen sich bereinigt), „Drucken / PDF“ (kein Druckdialog),
    Kopie und Beispiele (stehen im + Neu-Dialog). Strg+P druckt hell (Dunkel-Tokens nur unter `@media screen`)
  - `weitergebenBereinigen()`: .immokalk und alte Links ohne Steuer, Käufer, `pruefen`, `quelle`, `notiz`, `dd`, `ddEigene`, `exposeAngebot`,
    `exposeKonditionen` (eigene Sicherheiten). Notizen und Prüfliste draußen hat Claude entschieden, vom Betreiber noch zu bestätigen
  - **Einfache Ansicht** (Betreiber 18.10.): Standard für Nicht-Admins, umschaltbar im ⋯-Menü („Alle Werkzeuge zeigen“, localStorage `werkzeuge`).
    Blendet aus, was `data-profi` (HTML) bzw. `profi: true` (Schema) trägt: Prüfliste, Renovierung, Käufer, Exposé-Texte und -Fotos, Exposé-Download
  - Einlesen ohne Startseite, die Wahl „neu / ergänzen“ steht auf jeder Seite. Admins mit Chat: „Im Chat einlesen“ statt „Hier hochladen“
    (öffnet den Chat mit Auftrag und Dateiwahl), ohne Chat bleibt „Hier hochladen“ (`/api/expose`). Bekannte haben eigene Claude-Konten (Betreiber 18.10.)
  - Sprünge statt Wegbeschreibungen: `springen("feld|Abschnitt|key" | "abschnitt|…" | "tab|…" | "profil" | "karte|Abschnitt|Nr|key" | "einheit|id")`,
    Knöpfe per `sprungKnopf()` mit `data-zu`. `zuEingabe()` öffnet Abschnitt, Erweitert, Mehr Felder und Untergruppe, scrollt und markiert.
    Hinweise aus `rechner.js` bekommen ihr Ziel über Textmuster (`HINWEIS_ZIELE`), Prüfpunkte über `DD_ZIELE`. „Einplanen“ springt zum Betrag.
    Szenario-Vorlagen auch im Tab Szenarien (legen an, schalten nicht aktiv, nichts doppelt)
  - Begriffe: `BEGRIFFE` (Glossar passend zum Rechenmodell) + `begriffeIn()` machen Fachwörter in Labels, Hilfen, Kacheln, Tabellenköpfen und
    Hinweisen zu Knöpfen mit Popover `#begriffPop` (je Abschnitt bzw. Tab jeder Begriff einmal). `mini(…, {titel})` zeigt einen i-Knopf statt title.
    Hilfen über 120 Zeichen: erster Satz plus „mehr“ (`hilfeSetzen`). Im PDF werden die Knöpfe in `drucken()` wieder zu Text
  - Über den Diagrammen im Überblick und Stresstest steht zuerst die Aussage aus den Daten (`.aussage`), die Methode in „Wie gerechnet?“
  - Seitenleiste: Textfelder zwei Zeilen und mitwachsend (`field-sizing`, sonst per input), Exposé-Texte in drei Untergruppen mit Zähler,
    „Mehr Felder (n)“ zählt nur rechnende Felder (`info: true` für Adresse, Grundstück, Käufer) und nennt zugeklappt die eigenen Annahmen
- **Zusammenspiel der Pakete 2–5** (zusammengeführt 18.10.2026, Regeln für spätere Änderungen):
  - Alles Teure läuft im verzögerten Teil: `langsamTeil` → `breakEvenZeigen` (Break-even per `gemerkt`, danach `zielkaufpreis(r, true)`).
    `kachelDaten(r)` zeigt beim Tippen den letzten Wert gedimmt (`beZuletzt`, `zielZuletzt`), das PDF ruft `kachelDaten(r, true)`. Keine eigenen Timer
  - Diagramme nur über `chartMass`/`chartHtml`/`tooltip`/`chartFertig` (Paket 2). Endpunkte, Marken (`markeText`), §558-Striche, Serienfarben
    (`szFarbe(i, aktiv)`, `EINHEIT_FARBEN`) und `bindungMarke` (Paket 5) stecken darin, Vermögen/Cashflow in `vermoegenChart`/`cashflowChart`
  - Die Kurzleiste sitzt im klebenden `#oben` (mit dem Fremd-Balken), `--oben-h` misst beides. Ab 720 px (Tablet-Stufe, Eingaben neben dem
    Ergebnis) gilt man nie als „im Ergebnis“, die Leiste zeigt also immer Zahlen und springt zum Urteil
  - Neue Begriffe in Urteil und Kacheln setzt `schnellTeil` (`begriffeIn`), Tabs setzen ihre in `tabZeigen`. Neue Elemente für Fortgeschrittene
    bekommen `data-profi`/`profi: true` (einfache Ansicht), auch Zähler und Sprünge in der Urteil-Basis-Zeile achten auf `einfach()`
  - `statusZeigen` schreibt Text per `textContent` in `.st-text`, am Handy zeigt `.fehler` nur Punkt und Knopf
- **Zeilenenden** sind gemischt: `ui.js`, `server.py`, `app.css` CRLF, `index.html` und `deploy.sh` LF. Beim Schreiben per Skript erhalten
  (Python `newline=""`), sonst zeigt `git diff` ganze Dateien als geändert

## Deploy
```bash
bash deploy.sh
```
Kopiert `app/`, `Dockerfile` und die `compose.yaml` nach `/opt/stacks/immo/` und baut neu. Container läuft als uid 1000 (wie Claude).

Lokal testen: Vorschau `immo-lokal` in `Projekte\.claude\launch.json` (Port 8091, Daten unter `.lokal/`, ohne Claude und ohne zugang:
`DEV_NUTZER` ist der angemeldete Nutzer und Admin, andere per Header `X-Dev-Nutzer`, weitere Admins in `DEV_ADMINS`).
Rechenkern schnell prüfen: `node -e 'require("./app/static/rechner.js"); console.log(Immo.rechnen(Immo.BEISPIEL).rendite)'`

## Rechenmodell und Vereinfachungen
- ESt-Tarif 2026 §32a (Grundfreibetrag 12.348 €), Soli-Freigrenze 20.350 €/40.700 € mit Milderungszone 11,9 %, KiSt 8/9 %.
  Steuereffekt pro Jahr exakt als Differenz mit/ohne V+V-Ergebnis. Kontrollwert: zvE 80.000 € → ESt 22.464 €, Soli 252 €, Grenzsatz 47 %
- AfA: automatisch nach Baujahr (2,5/2/3 %), degressiv 5 % mit Wechsel zu linear, §7b 5 % × 4 Jahre (max. 4.000 €/m², Baukosten ≤ 5.200 €/m²),
  Inventar 10 Jahre. Nebenkosten anteilig auf Boden/Gebäude/Inventar. Ganze Jahre, keine Monatsanteile im Kaufjahr
- 15-%-Grenze (§6 Abs. 1 Nr. 1a): Renovierung netto (÷ 1,19) > 15 % der Gebäude-AK → wird mit abgeschrieben, sonst Jahr 1 sofort
- Darlehen monatlich gerechnet. Nach der Zinsbindung neue Rate = Restschuld × (Anschlusszins + Anschlusstilgung). Darlehen 2 ohne Zinsbindungsende
- **Cashflow = Geld, das fließt** (Entscheidung des Betreibers 15.10.2026): `mietausfall` und `instandhaltungEigen` sind Puffer und wirken nur mit
  `pufferImCf: true`, das setzt nur `stresstest()` (Zeile „Mit Puffer“, „Mietausfall 8 %“, „Alles zusammen“). Mit Puffer mindert der Mietausfall die
  Miete und lässt den umlagefähigen Hausgeldanteil beim Eigentümer. Rücklage wird vereinfacht sofort als Werbungskosten gezählt
- Verkauf: < 10 Jahre → Veräußerungsgewinn (Erlös − Rest-Buchwert inkl. Boden) mit Tarif versteuert. Verlustverrechnung §23 nicht modelliert
- ETF-Vergleich: gleiches Eigenkapital, jedes Jahr die Zuzahlung (−CF nach Steuer) ins Depot, Überschüsse raus. Am Ende Abgeltungsteuer
  mit 30 % Teilfreistellung, ohne Sparerpauschbetrag und Vorabpauschale
- Grunderwerbsteuer-Sätze stehen in `GREST` (Stand 2026). Bei Änderungen dort pflegen, ebenso Tarifwerte in `est()`
- `startjahr` = Jahr 1 der Rechnung. Szenarien, Maßnahmen und Nachbeleihungen werden in Kalenderjahren eingegeben, wirken zum Jahresbeginn
- **Szenario-Kaufpreis** (19.10.2026): `szenarien[i].kaufpreis` > 0 ersetzt im aktiven Szenario den Kaufpreis für Nebenkosten, Darlehen, AfA und
  Kennzahlen (`r.kaufpreis`), Marktwert, Startfaktor und damit der Verkaufspreis bleiben beim eingegebenen Preis (`r.kaufpreisMarkt`). Anzeigen,
  die den bezahlten Preis meinen, nutzen `r.kaufpreis` (Exposé: `kpBezahlt`). Der Zielkaufpreis variiert den Preis genau so (Szenario-Kaufpreis)
- `#e=`-Links übernimmt `hashLesen` unverändert (nur noch das Immo-Radar erzeugt sie, Notiz und `pruefen` müssen ankommen; Radar-Test prüft das)
- **Szenarien und Ereignisse** (Umbau 19.10.2026, Idee des Betreibers): `ereignisse[]` ist eine Liste je Objekt (`{id, name, …Schrittfelder}`), ein
  Szenario ist `{name, kaufpreis, ereignisse: [ids], abweichungen: {Feld: Wert}, schritte: []}`. Wirksam im aktiven Szenario: ausgewählte
  Ereignisse plus eigene `schritte` (alte Form, Immo-Radar schreibt die weiter), nach Zeitpunkt sortiert. `abweichungen` gelten nur in der Rechnung:
  `rechnen()` normalisiert ein zweites Mal mit `Object.assign(e, abw)`; `normalisieren()` selbst bleibt rein, weil die Oberfläche dessen Ergebnis
  bearbeitet und speichert. Erlaubt: `abweichbar(k)` (Zahlen außer Kaufpreis/Persönlichem/Fläche/Baujahr, dazu sonderAfa7b, pufferImCf,
  bewertung; Server `ABWEICHBAR` gleich halten). `ereignisseUmziehen(e)` holt alte Szenario-Schritte in die Liste (gleiche nur einmal), läuft in
  `oeffnen()` und in `ohneSteuer()` (sonst meldet der Konfliktvergleich alte gegen neue Form als Unterschied). Vorlagen gehen über
  `szenarioAnlegen()`. Oben im Kopf `#szenarioWahl` (nur mit Szenarien), gefüllt in `szenarioWahlZeigen()` im schnellen Teil
- **Verkäuferdarlehen** `d3Betrag` bzw. `d3Anteil` (% vom Szenario-Kaufpreis, wenn kein Betrag), `d3Zins`, `d3Tilgung` (0 = endfällig),
  `d3TilgFrei`: mindert das Bankdarlehen, `r.d3`, `r.darlehen` = d1 + d2 + d3. Renovierung (beim Kauf und in Ereignissen) bleibt eigenes Geld,
  auch bei EK 0 (Betreiber). Marktwert folgt nie dem Szenario-Kaufpreis (Betreiber: „das Objekt ist nicht schlechter, nur weil ich gut verhandelt habe“).
  `irr()` rechnet ab der ersten echten Auszahlung (ohne EK ist die erste Zahlung 0)
- Ereignisse: `erhoehung` (Prozent auf die laufende Miete) und
  `neuvermietung` (Leerstand in Monaten, Renovierung als Erhaltung, neue Kaltmiete absolut für das ganze Objekt). Im Leerstand trägt man die
  umlagefähigen Kosten. Hinweise zu Kappungsgrenze (BE 15 %, sonst 20 %) und Mietpreisbremse Berlin. `szenarienVergleich()` rechnet alle
- Investitionen (`investitionen[]`, `art: "massnahme"`): Zahlung aus eigenem Geld/Sonderumlage mindert den Cashflow im Jahr
  (auch IRR, ETF-Vergleich, Zuzahlungen). In der Mietrendite laufend (`ekRendite`) ist sie dagegen EK-Nachschuss: `nachschuss` = Investition minus
  Steuerersparnis aus ihrem Erhaltungsaufwand (`renov`, auch Renovierung beim Kauf), `ueberschuss` ist ohne beides → Kurve flacht ab statt Dip.
  `maxZuzahlungMonat` und `cfPositivAb` rechnen laufend (`cfNach + nachschuss`), aus Rücklage
  nur Hinweis (Rücklage steckt schon im Hausgeld). Steuer: Erhaltung sofort oder §82b auf 2–5 Jahre (Rest im Verkaufsjahr), Herstellung
  erhöht die AfA-Basis (ganzes Jahr). 15-%-Grenze zählt Renovierung beim Kauf plus eigene Erhaltung in Jahr 1–3; drüber → alles in die AfA.
  Option §559: 8 % p. a. auf die Miete ab Folgejahr, gekappt bei 3 bzw. 2 €/m². Marktwert steigt durch Maßnahmen nicht (vorsichtig)
- Nachbeleihung (`art: "darlehen"`): eigene Tranche ab Jahresbeginn, Auszahlung erhöht den Cashflow, Rate = Betrag × (Zins + Tilgung),
  ohne Zinsbindungsende. `absetzbar: false` → Zinsen nicht als Werbungskosten (Geld fließt nicht ins Objekt)
- Neuvermietung mit `modernisiert` (umfassende Modernisierung, §556f): kein Mietpreisbremsen-Hinweis, aber Warnung unter ~1.100 €/m²
  (⅓ Neubaukosten). `renoSteuer` erhaltung/herstellung/denkmal. Denkmal-AfA (§7i/§7h) auch bei Maßnahmen: 8 × 9 %, 4 × 7 %, eigene Basis
  `denkmalBasis` (zählt zum Buchwert), nicht Teil der 15-%-Prüfung
- Ereignisse haben `abMonat` (Miete wird monatsgenau gerechnet, Leerstand darf ins Folgejahr reichen, bis 36 Monate)
- Verkauf nach Auszug: Preis = `leerFaktor` (Standard 20) × 12 × Miete der Neuvermietung, ab dem Auszugsmonat. Für das Hauptergebnis gilt
  Stichtag 1.1. nach dem letzten vollen Jahr (Auszug zum 1.1. zählt sofort, sonst ab dem 1.1. danach). `verkaufswert` ersetzt dann den Marktwert
- Jedes Ereignis kann `wert` haben („Objektwert danach“): ab dem Ereignis ist das der Marktwert, weiter mit der Wertsteigerung.
  Das jüngste Ereignis vor dem Verkauf bestimmt den Preis (Wert-Feld oder Faktor nach Auszug). Alte Ereignisse `art: "verkauf"` werden beim
  Normalisieren zu einer Mieterhöhung um 0 % mit `wert = preis`. Verkauf ist immer am Ende der Haltedauer (1.1.)
- `beiVerkauf(idx)` im Ergebnis rechnet einen Verkauf am 1. eines beliebigen Monats (auch das Hauptergebnis, idx = 12·N); liefert `irr` und
  `gesamt` (Geld raus / Geld rein − 1)
- Überblick: Szenario-Chips (`anzeige[]` im Objekt gespeichert) blenden Szenarien in zwei Graphen ein: Mietrendite laufend und Rendite bei
  Verkauf. Umschalter pro Jahr (IRR) / kumuliert (`gesamt`), gemerkt im Browser (localStorage). Die gestrichelte ETF-Linie ist in beiden
  Modi der ETF mit denselben Zahlungen nach Abgeltungsteuer, je Verkaufsmonat (`etfBeiVerkauf` in ui.js, Depot wie in rechner.js). Damit liegt
  das Haus genau dann oben, wenn der Vorsprung in dem Monat positiv ist (seit 18.10.2026, vorher 6 % vor Steuer bzw. Einmalanlage)
- **ETF in der Anzeige immer nach Steuer** (Paket 1, 18.10.2026): `etfIrrNachSteuer(r)` = IRR von `r.flows` mit `r.etf.netto` statt Erlös
  im letzten Fluss (Gegenprobe: mit `r.etf.brutto` kommt genau `etfRendite`). Steht im Urteil (Satz und Zeile unter der großen Zahl), im PDF,
  im Obsidian-Export und im Chat-Kontext (`etfIrrNachSteuer`). Ohne IRR (z. B. EK 0) nur, wenn keine ETF-Steuer anfällt (dann = `etfRendite`),
  sonst „–“. Heatmap im Stresstest: Farbe nach `vorsprung / (ekEinsatz + zuzahlungen)` mit den Urteilsschwellen (−5 %/+10 %), eigene Wert- und
  Mietannahme als Zeile/Spalte, eigene Zelle umrandet. Die 75-%-Regel des Urteils (lebt von der Wertsteigerung) prüft die Heatmap nicht
- `erstattung` (€): Zuschuss des Verkäufers zu den Nebenkosten, mindert Gesamtkosten und Anschaffungskosten (netto `nkSatz` für die AK-Aufteilung)
- Vorfälligkeit (`vfeZinsdiff`, Standard 0,7 % p. a.): bei Verkauf vor Bindungsende (max. 120 Monate, §489 BGB) Summe der Restschuld je Monat
  × Zinsdifferenz / 12 bis Bindungsende, abgezinst mit 3 %. Mindert den Erlös und den steuerpflichtigen Veräußerungsgewinn.
  Kalibriert an einem echten Objekt (Bank: 4.578 € bei Verkauf Anfang 2027, Modell 4.626 €)
- `irr()` sucht nach oben bis 1e4 (vorher bei 150 % p. a. gedeckelt → bei kurzer Haltedauer „–“)
- Cache: `index.html` lädt `app.css`, `rechner.js`, `ui.js` mit `?v=__V__`, `deploy.sh` ersetzt das durch einen Zeitstempel
- Graph „Eigenkapitalrendite“ im Überblick: Linie laufend = (CF nach Steuer − neue Kredite) / eingesetztes EK (Start-EK + Zuzahlungen −
  Nachbeleihungen), je Jahresmitte. Linie Verkauf = `verkaufVerlauf()`: IRR mit Zeitpunkten bei Verkauf am Monatsende, laufendes Jahr anteilig
  (Maßnahmen und Kredite voll, weil zum Jahresbeginn), Restschuld des Monats, Buchwert interpoliert. Kein IRR bei Verlust über EK → −100 %.
  Nach 12·N Monaten identisch mit `rechnen().rendite`. `renditeVerlauf()` (jährlich, neu gerechnet) gibt es noch für Tests

- **Mieterliste (MFH)**: `einheiten[]` mit `id`, `name`, `art` (wohnung/gewerbe/stellplatz), `flaeche`, `miete` (bei `leer` die erwartete),
  `leer` + `vermietetAb` (JJJJ-MM, leer = bleibt leer), `seit` (letzte Erhöhung/Einzug, JJJJ-MM), `mieteVorher`, `vertrag`
  (normal/index/staffel/fest), `satz` (Index % p. a. bzw. Staffel €/Jahr), `vergleichsmiete` (€/m² heute). Sind Einheiten da, überschreibt
  `normalisieren()` `kaltmiete` (Summe Ist, leere = 0) und `wohnflaeche` (Summe). Ohne Einheiten rechnet `mietMotor()` das Objekt als eine
  virtuelle Einheit mit pauschaler Steigerung, Ergebnis bit-genau wie vorher (Regressionstest: alte `rechner.js` gegen neue auf allen Objekten)
- `mietMotor()` monatlich je Einheit. §558 nur bei Wohnung + normal + Vergleichsmiete: frühestens `last + 15` Monate (unbekanntes `seit` →
  ab Monat 4), Ziel = Vergleichsmiete (wächst mit `mietsteigerung` zum Jahresbeginn), gedeckelt auf Miete vor 36 Monaten × (1 + Kappung)
  (Basis vor Start: `mieteVorher` wenn vor `seit`, sonst heutige Miete; nach Neuvermietung ab Vertragsbeginn). Erhöhung erst ab +3 %.
  Ist die Vergleichsmiete nicht in einem Schritt erreichbar (gekappt), wird gewartet, bis das 3-Jahres-Fenster frei ist (Basis = aktuelle
  Miete oder `last + 36`), dann volle Kappung. So entsteht der Takt „alle 3 Jahre +20/15 % bis zur Vergleichsmiete“ statt kleiner Teil-Erhöhungen
  Index: alle 12 Monate, nachgeholt über die ganze Zeit seit `last`. Staffel: + `satz` am Jahrestag. Pauschal: Gewerbe, Stellplatz, Wohnung ohne
  Vergleichsmiete. Kappung `kappung` (null = BE 15, sonst 20). §559-Umlage wird nach Fläche verteilt, zählt nicht für die Sperrfrist
- Szenario-Ereignisse haben `einheit` (id, "" = alle). Ganzes Objekt: Erhöhung für jede Einheit, Neuvermietung verteilt `neueMiete` nach
  bisheriger Miete. `neueMiete` 0 → Vergleichsmiete (wenn §558-Einheit), sonst wie bisher. Auszug einer Einheit ist kein Leerverkauf
  (`leerFaktor` nur bei Ereignissen fürs ganze Objekt). Leerstand: umlagefähige Kosten × Flächenanteil der leeren Einheiten
- `bewertung: "faktor"`: Marktwert = `verkaufFaktor` (null = Kaufpreis / Soll-JNKM Monat 1 inkl. `nebenEinnahmen`) × Soll-JNKM × (1 +
  `wertsteigerung`)^t, `wertsteigerung` heißt dann Faktoränderung (UI setzt 2 → 0 beim Umschalten). `ohneWertsteigerung()` = Verkauf zum
  Kaufpreis (für Urteil und Stresstest), Stresstest zusätzlich „Verkaufsfaktor 2 niedriger“
- Ergebnis `r.einheiten[]`: Monatsreihen `kalt`/`soll`/`v`, `ereignisse` (mit `datum`), `naechste`, `frueh`, `potenzial`, `jahresMiete`,
  `kaufpreisAnteil` (nach Fläche). UI: Abschnitt „Mieterliste“ (sichtbar bei Art ≠ ETW oder vorhandenen Einheiten), Tab „Einheiten“
  (Mieterliste, Graphen je Einheit, Einzelansicht mit Mietverlauf). Exposé-Prompt kennt `einheiten`

## Due Diligence und Renovierungsaufstellung (seit 17.10.2026)
- **Standardfinanzierung 4,5 % Zins / 1,5 % Tilgung** (Vorgabe des Betreibers, `STANDARD` in `rechner.js`). Gilt nur für neue Objekte und
  MCP-Objekte ohne Zinsangabe, gespeicherte Objekte behalten ihre Werte (Stand 17.10.: alle hatten `d1Zins` gespeichert)
- Tab **Prüfliste** (`data-tab="dd"`, Karte heißt weiter „Due Diligence“, `ddTab` in `ui.js`): Prüfpunkte aus `DD_GRUPPEN` (Gruppe „WEG“ nur bei ETW, Baugenehmigung nicht bei ETW),
  Status `offen/ok/problem/entfaellt` + Notiz in `e.dd[key] = {s, n}`, eigene Punkte in `e.ddEigene[]`. Karte „Finanzierung vorsichtig
  gerechnet“ vergleicht die Eingaben mit `I.mit(e, {d1Zins: 4.5, d1Tilgung: 1.5})`, Knopf übernimmt den Standard
- Tab **Renovierung** (Karte „Renovierungsaufstellung“, `renoTab`): `e.renovierungen[] = {gewerk, jahr, umfang: komplett/teilweise/reparatur, was, kosten}`.
  `gewerkStand()` rechnet je Gewerk ab der letzten kompletten Erneuerung (sonst Baujahr, dann grau „unbekannt“) mit der Lebensdauer aus
  `GEWERKE` (BBSR/Paritätische Tabelle, gerundet): überfällig / in der Haltedauer / ok. „Einplanen“ legt eine Maßnahme mit Betrag 0 an
- Beides fließt nicht in die Rechnung. `normalisieren()` säubert die Felder. Obsidian-Export: Probleme, Renovierungstabelle, offene
  DD-Punkte als `- [ ]`. MCP/Exposé kennen die Felder noch nicht

## Renovierung aus Eigenkapital, ETF-Linie (17.10.2026)
- **Renovierung direkt nach Kauf zahlt der Käufer aus EK** (Entscheidung des Betreibers): `d1 = max(0, kp + nebenkosten − EK − d2)`,
  `ekEinsatz = gesamtkosten − d1 − d2`. Rate und Kapitaldienstdeckung ändern sich durch die Renovierung nicht. Vorher mitfinanziert:
  Dann stieg die IRR bei hoher Rendite (Steuererstattung sofort, Kredit nach Steuer billig), obwohl der Zuwachs sank.
  Das Immo-Radar bindet `rechner.js` live ein (seit Modell 9 angepasst, setzt `pufferImCf: true`). **Vor jeder Änderung am Rechenkern
  die Radar-Tests laufen lassen** (`Projekte\Programmieren\Immo-Radar`: `node --test test/*.test.js`), der 15.10. hat es unbemerkt verschoben
- Vermögens-Graph: Linie „ETF mit denselben Einzahlungen“ (EK + Zuzahlungen, bleiben investiert). Nicht `r.etf.verlauf`: dort werden
  Überschüsse entnommen, bei wenig EK wird das Depot negativ und verzinst sich ins Minus. Für `vorsprung` ist das richtig (= IRR gegen ETF-Rendite)

## Chat mit Claude (unten rechts, seit 17.10.2026, nur Admins)
- Oberfläche `chatEinrichten()` in `ui.js`: Verlauf, Anhänge (Büroklammer, Ziehen, Einfügen, bis 40 Dateien/60 MB), Werkzeuge live
  („liest …“, „ändert ein Objekt“), Links auf `#objekt=<id>` öffnen das Objekt. Vor dem Senden wird gespeichert, der Kontext
  (offenes Objekt mit Kennzahlen) geht mit. Ändert Claude Objekte, lädt die Seite sie neu
- Server `/api/chat*` (siehe Kopf von `server.py`): Verlauf `chat.json` je Nutzer (Neu → `chat-archiv/`), Dateien nach
  `/work/immo/chat/<sitzung>/` (Excel/Word als .txt daneben, Ordner nach 14 Tagen Ruhe weg). Claude läuft über `http://claude:8080/sitzung/*`
  (Stack claude, `sitzung.py`): `--resume` je Chat, MCP nur `immokalk` mit kurzlebigem Token (`CHAT_TOKENS`, 20 min, nur im Speicher,
  `INTERN_URL/api/mcp/<token>`), dazu WebFetch/WebSearch (ImmobilienScout24 gesperrt), Lesen nur im Chat-Ordner, keine Shell
- Lokal: `CHAT_ATTRAPPE=1` (in `Projekte\.claude\launch.json`) simuliert die Antwort. Echt testen: zweite Instanz im Container auf Port 8095 mit
  Kopie der Daten und `INTERN_URL=http://immo:8095` (so am 17.10. gemacht)

## Download, Käufer, Exposé (seit 17.10.2026)
- Menü **Download** neben Einlesen: Auswertung als PDF, Finanzierungsexposé (Checkliste mit Formatwahl, seit 18.10.), Datei zum Weitergeben (`.immokalk`), .md, CSV.
  **PDFs öffnen sich als echtes PDF im neuen Tab** (Betreiber: kein Druckdialog): `pdfOeffnen()` öffnet den Tab sofort (Popup-Sperre),
  `POST /api/expose-pdf {html}` → `html_zu_pdf()` → Gotenberg (Stack `pdf`, `http://gotenberg:3000`, Chromium) mit `preferCssPageSize`,
  wartet auf `document.fonts`. Ohne Gotenberg (lokal) zeigt der Tab das HTML. Auswertung: A4 hoch, Diagramme aus dem Überblick geklont
- `.immokalk` = JSON `{format: "immokalk", version: 1, objekt: {name, eingaben}}` ohne Steuerdaten, Käufer, `pruefen`, Notizen, Prüfliste, eigene Sicherheiten. Öffnen über ⋯ →
  „Immokalk-Datei öffnen …“ oder Datei auf die Seite ziehen, gerechnet wird mit der eigenen Steuer
- **Käufer** im Profil (`profil.kaeufer[]`: Person, GbR, GmbH, UG, KG mit Anschrift, Kontakt, Register, Vertretung, Vorstellung,
  Gesellschafter mit Anteil und Kurzprofil). Je Objekt `eingaben.kaeufer` (id, leer = man selbst). Steuerlich noch ohne Wirkung
- **Exposé = `app/static/expose.js`** (`ImmoExpose.html(d)`, ohne DOM, läuft auch in Node): feste Seiten wie eine Präsentation,
  Querformat 16:9 (338,67 × 190,5 mm) oder A4 hoch. Bildsprache nach einem eigenen Vorbild-Exposé (17.10. gezeigt, die Bericht-Fassung davor war ihm zu schwach):
  Inter fett für Überschriften, Open Sans, Allura für Unterschriften (Google Fonts), Logo-Kasten oben links (Käufer-Logo oder Monogramm),
  grauer Eckblock oben rechts, Seitenzahl unten links, verblasste Titelfotos, Kästen hellgrau/#75757d/#201e1e, Tabellen mit grauer
  Beschriftungsspalte. Seiten: Deckblatt, „Ein Objekt der“, Vorhaben, Inhaltsverzeichnis (Teil I/II/Anlagen), Gesellschaft,
  Gesellschafter (Übersicht + je Person), Standort, Zitat, Mikro-Lage, Entwicklung (Haken + Grafiken), Objektvorstellung, Stammdaten
  (JNKM IST/FINAL), Zustand je Gewerk (aus der Renovierungsaufstellung in Worten), Vermietung mit Referenz-Mieten und Durchschnitt,
  Finanzierungsstruktur (Darlehen/Konditionen/Wir bieten), Kapitaldienst, Galerie, Marktwert mit Einkaufsgewinn, Mietaufstellung IST/ZIEL
  (grün), Vielen Dank. Seiten ohne Daten fallen weg. Seiten mit randlosem Raster bekommen `.voll` (keine prozentualen Ränder, die
  beziehen sich auf die Breite)
- Designtest ohne Browser: HTML mit Node aus Testdaten bauen (`ImmoExpose.html`), im immo-Container `html_zu_pdf` aufrufen, Seiten mit
  PyMuPDF als PNG ansehen (so am 17.10. gemacht)
- Texte unter Erweitert → „Texte fürs Exposé“ (`exposeObjekt`, `exposeLage`, `exposeMikro`, `exposeErreichbar`, `exposeZustand`,
  `exposeMarktmiete`, `exposeAngebot`, `vergleichspreisQm`, `marktFaktor`), auch per MCP (der Chat-Claude schreibt sie). Fotos unter
  „Fotos fürs Exposé“: `/api/bilder/<id>` (je Objekt eine JSON-Datei unter `bilder/`, höchstens 12, im Browser auf 1600 px JPEG verkleinert),
  je Foto `kategorie` titel/aussen/innen/lage/grafik/galerie. Weitere Texte: `exposeZitat`, `exposeZitatQuelle`, `exposeEntwicklung`,
  `exposeVermietung`, `exposeMarktwert`, `exposeKonditionen`, `grundstueck`. Käufer haben `logo`, Gesellschafter `foto` und `rolle`
  (im Profil, verkleinert, höchstens 600 kB je Bild)

## Speichern, Eingaben, Urteil (Paket 3 der UI-Analyse, 18.10.2026)
- **Versionsstand beim Speichern:** Jedes gespeicherte Objekt hat `version` (neu bei jedem `objekt_speichern`, `geaendert` hat nur
  Sekunden). `aktuell.stand` = `standVon(obj)` (version, bei alten Objekten geaendert). PUT schickt `basis` und `schreiber` (Zufalls-id je
  Tab, `SCHREIBER`). `server.py` antwortet 409 mit `{objekt}`, wenn der Stand auf dem Server nicht `basis` ist und der letzte Schreiber ein
  anderer war. Ohne `basis` wird überschrieben (Rückgängig). Lesen-Ändern-Schreiben läuft unter `sperre` im PUT, in MCP `objekt_anlegen`/
  `objekt_aendern` und in der Schleife des Profil-PUT (die behält `geaendert` und `version`). MCP setzt keinen `schreiber`
- Client: `speichern(ziel, opt)` hängt sich an `speicherKette` (nacheinander, Zeitlimit 20 s). URL, Ansicht und `eigen` hängen ab dem ersten
  Speichern am Ziel (Neuversuch nach Wechsel der Admin-Ansicht schreibt weiter an die richtige Stelle). `jetztSpeichern()` führt den
  700-ms-Timer sofort aus (vor `oeffnen()`, Ansichtwechsel, Chat, Profil speichern, Papierkorb, `visibilitychange` hidden, `pagehide` mit
  keepalive). 409 → `konflikt()`: gleicher Inhalt (`gleicherInhalt`, ohne Steuerfelder) wird still übernommen, sonst `#konfliktDialog`
  (Neu laden / Meine Version behalten = Server-Stand wird Basis / Beide behalten = Kopie „(dieses Gerät)“). Fehler → `speicherFehler()`:
  Status rot mit „erneut versuchen“, Toast, Neuversuch je Objekt alle 15 s (`neuVersuche`), alle sofort bei `online` oder dem ersten
  Erfolg. Ungesendete ids stehen im localStorage unter `ungesendet:<email>` (id → basis), gelöscht erst, wenn für die id nichts mehr wartet
  (`wartend`). `objekteLaden()` nimmt für sie den Inhalt aus dem Browser (`mitUngesendeten`), `nachreichen()` schickt sie beim Start vor dem
  Öffnen und nach einem Fehler, sobald wieder etwas durchgeht. `abgleichen()` lädt beim Zurückkommen in den Tab neu (mit eigenen
  ungesendeten Änderungen: Rückfrage). Papierkorb setzt `verworfen`, damit ein Neuversuch das Objekt nicht wieder anlegt
- **Teilen-Link, nur lesen, ohne Anmeldung** (Betreiber 19.10.2026, für Coinvestoren): Menü ⋯ → „Teilen-Link (nur lesen) …“ (`teilenDialog()`).
  Server: `/api/freigabe/<oid>` GET Status, POST anlegen (ein Link je Objekt), DELETE widerruft (Eintrag bekommt `widerrufen`, nichts
  gelöscht), gespeichert in `DATEN/freigaben.json`. Öffentlich (vor `anmelden()`): `/teilen/<token>` = index.html, `/teilen/<datei>.css|js`
  = static (index.html lädt relativ), `/teilen/api/<token>` = Objekt live ohne `NICHT_TEILEN` (Steuer, Käufer, pruefen, quelle, notiz, dd,
  ddEigene, exposeAngebot, exposeKonditionen), Fotos gehen nicht mit, `von` = Profilname (nie mit @). Kopf `X-Robots-Tag: noindex`,
  `Referrer-Policy: no-referrer`, Tokens im Log geschwärzt. Cloudflare: `teilen` steht in `dienste.json` bei immokalk unter `bypass`.
  Oberfläche: `TEILEN` (Token aus dem Pfad) → `geteiltLaden()` statt Anmeldung, `body.geteilt` blendet `[data-nicht-geteilt]` aus,
  `speichern`/`speichernBald`/`abgleichen`/`nachreichenBald`/Bilder sind aus, Ausprobieren bleibt im Tab („Zurücksetzen“), einfache Ansicht
  zuerst, Steuer = Standardwerte. Neue Server-Aufrufe in der Oberfläche brauchen einen `TEILEN`-Fall
- **App-Stand (Versionsprüfung, 19.10.):** Ein Tab mit alter Oberfläche kennt neue Felder nicht und wirft sie beim Speichern weg (so ging der
  Szenario-Kaufpreis bei einem Objekt verloren). `app_stand()` in `server.py` = Prüfsumme über `static/` (nach mtime gecacht, lokal ohne Neustart
  aktuell), jede `/api/`-Antwort trägt `X-Immokalk-Stand`. `api()` → `standPruefen()`: erste Antwort setzt `appStand`, eine abweichende heißt
  „veraltet“ → ohne Offenes sofort neu laden, sonst Status/Toast „Neue Version“. PUT `/api/objekte/<id>` verlangt `app` = aktueller Stand,
  sonst 409 `{veraltet: true, objekt}` (alte Tabs ohne `app` laufen so in ihre Konfliktrückfrage statt still zu überschreiben). Ungesendetes
  merkt sich unter `ungesendetApp:<email>` seinen Stand; aus älterer Oberfläche reicht `nachreichen()` es mit Basis `alte-oberflaeche` nach
  (passt nie → Vergleich bzw. Dialog mit eigenem Text). MCP und Profil-PUT sind nicht betroffen. Jeder neue PUT-Aufruf muss `app: appStand` mitschicken
- **Zahlenfelder:** `zahlLesen(roh, u)` streng (Regex, „245k“, „2O25“ → undefined). Tausenderpunkte nur bei € und m² („245.000“, Punkt mit
  1–2 Ziffern = Dezimal, mit 4+ = Fehler), sonst ist der Punkt das Komma („3.125 %“ = 3,125).
  Am Feld `.meldung`: falsch (sofort nur bei `sicherFalsch`, sonst beim Verlassen), **leer = „fehlt“** (Entscheidung des Betreibers 18.10.: es
  rechnet mit dem Wert beim Betreten des Felds weiter, beim Verlassen steht er wieder drin; `leerWert`: STANDARD 0 → 0, null → automatisch),
  sonst Hinweis aus `fd.warn(v, e)` (weiche Grenzen, ohne gelbe Fläche). `feldText` setzt Tausenderpunkte bei €/m² ab 1.000, nur beim Aufbau
  und beim Verlassen. `fd.auto(r)` = Automatikfeld (Platzhalter „auto“, Zeile „automatisch: …“, Knopf „↺ auto“). Gleiche Regeln in `mini()`
  (Jahr-Felder leer = fehlt), `kfeld()`, `profilFeld()`
- **Neues Objekt:** Ohne Objekte gibt es ein frisches, ungespeichertes Objekt (`aktuell.frisch`, `leeresObjekt()`) mit gelben Beispielwerten
  (`BEISPIEL_PRUEFEN`, `quelle: "hand"`, Zins/Tilgung bewusst nicht). „Von Hand“ und die Beispiele befüllen es (`befuellenOderNeu`), jede
  Eingabe macht es zum echten Objekt. Gelbe Werte bestätigt ✓ (`.ok-knopf`) bzw. „✓ alle“ im Abschnittskopf, eingelesene Mieterliste
  „✓ Liste stimmt“ oder die erste Eingabe darin. Beispiele tragen `eingaben.beispiel` ("etw"/"mfh", bei alten der unveränderte Name) und
  werden geöffnet statt vervielfacht. Ohne `ich.serverClaude || claudeVerbunden()` steht „Von Hand“ vorn. Objektwahl „Name · Ort · 245 T€“,
  `eindeutigerName()`
- **Urteil:** Text in `--text` auf `--flaeche`, Statusfarbe (`--st`) nur in Randstreifen, Titel und großer Zahl. Token `--mittel-text`
  (hell #8f5f14, dunkel #e2b04f) für Text in Warnfarbe, `--leise` hell #5f655f. Basis-Zeile `.urteil-basis` hinter dem `<p>` (auswertungPdf
  liest `#urteil p`): aktives Szenario (vergleichen / ohne rechnen), Warnungen, Probleme der Prüfliste, ungeprüfte Werte, Standard-Einkommen
  (wenn `profil.steuer.zve` fehlt). Kacheln nennen das Szenario statt „nach Szenario“, Hinweise: Warnungen zuerst
- **Rückgängig:** `toast(text, {knopf, fn, ms, fehler, danach})` (Dauer 60 ms je Zeichen, mit Knopf 8 s, hängt sich in offene Dialoge).
  Alle × (Szenario, Ereignis, Einheit ohne confirm, Investition, DD-Punkt, Renovierung, Foto, Käufer, Gesellschafter) und „4,5/1,5 setzen“
  über `rueckgaengig()`. Papierkorb ohne Rückfrage (in der Fremdansicht mit), Rückgängig = PUT mit derselben id. Letztes Objekt weg →
  frisches Objekt plus Assistent. „Aufteilen …“ fragt die Anzahl inline statt per `prompt()`

## Ideen, noch nicht gebaut
- Käufer steuerlich: GmbH (KSt + erweiterte Kürzung, Verkauf immer steuerpflichtig), GbR anteilig nach Gesellschaftern
- Exposé: Karte der Lage, Diagramme zu Bevölkerung und Mieten
- MCP und Datenraum-Einlesen: `renovierungen` und DD-Status aus Unterlagen füllen (Protokolle, Exposé „Dach 2015 neu“)
- Objekt direkt als Notiz in den Notizordner schreiben, sobald der Vault auf dem Server liegt (bis dahin Download als .md)
- MFH: Kosten und Cashflow je Einheit, Aufteilung in WEG und Einzelverkauf (Faktor anteilig ist schon da), Ende einer Staffel → §558,
  Mietpreisbremse-Gebiete als Liste. Außerdem Sondertilgungen, Zinsbindung für Nachbeleihungen, Wertzuwachs durch Modernisierung
