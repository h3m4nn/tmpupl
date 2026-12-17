# Immokalk – Umzugspaket

Immokalk (Projektname Immo-Rechner) ist ein Renditerechner für Kapitalanlage-Immobilien, Rechtsstand 2026: Urteil über
den IRR nach Steuern und den Vergleich mit einem ETF, Stresstest, Szenarien, Mieterliste, Due Diligence,
Finanzierungsexposé als PDF, Teilen-Links für Coinvestoren. Exposés und Datenräume liest ein Claude ein, mit dem eigenen
Claude geht das auch per MCP. Bisher lief es auf einem Heimserver (Container `immo`).

Dieses Paket enthält alles, um Immokalk samt Claude-Runner und PDF-Dienst auf einem anderen Linux-Server mit Docker zu
betreiben.
**Neustart ohne Altdaten:** Es ziehen keine Objekte, Nutzer oder Profile mit. Nutzer entstehen beim ersten Anmelden
(jeder bekommt einen eigenen, leeren Bereich), Häuser werden in der neuen Instanz neu angelegt.
**Welcher Code-Stand und welcher Datenstand drin sind, steht in `STAND.md`** (schreibt das Bau-Skript bei jedem Lauf).

> **Fassung zum Weitergeben.** Keine Objekte, keine Nutzerdaten, kein Logbuch, keine Git-Historie, keine
> Konfiguration des alten Servers. Namen, Adressen und Domain sind in allen Texten neutral ersetzt.

---

## Inhalt

```
immokalk-umzug-<datum>/
  README.md              diese Datei: Installation, Anmeldung, Umstellen, Probleme, offene Punkte
  STAND.md               Code-Stand (Commit), Abgleich mit dem Server, Datenstand, nicht Ausgerolltes
  compose.yaml           Gesamtstack für den neuen Server: immo + claude (Runner) + gotenberg (PDF)
  .env.beispiel          Adresse und Anmeldung, wird zu .env
  immokalk/              der Projektordner im Live-Stand (= Commit in STAND.md)
    app/server.py        Server (nur Python-Standardbibliothek): Speichern, Anmeldung, MCP, Exposé, Chat, Teilen
    app/static/          Oberfläche: rechner.js (Rechenkern, läuft auch in Node), ui.js, expose.js, index.html, app.css
    Dockerfile           Image der App (python:3.13-slim, uid 1000)
    CLAUDE.md            Regeln, Aufbau und Rechenmodell für Claude Code, wenn dort weiterentwickelt wird
    deploy.sh            Variante des alten Heimservers (nur zur Referenz)
  runner/                Claude-Runner (headless Claude Code hinter HTTP), abgespeckt, siehe runner/README.md
```


**Bewusst nicht im Paket:**
- **Geheimnisse:** Claude-Anmeldung, Cloudflare- und Authentik-Tokens. Das Bau-Skript bricht ab, wenn etwas danach aussieht.
- **Die Anmeldung des alten Servers** (Dienst `zugang`, Authentik, Cloudflare Tunnel und Access). Das ist Infrastruktur
  des alten Servers, siehe „Anmeldung“.
- `.lokal/` aus dem Projektordner (Testdaten, alte Arbeitskopien, Aufnahmen; 625 MB).
- Chat-Anhänge unter `/work/immo` (Wegwerfordner, die App räumt sie nach 14 Tagen Ruhe weg) und die Claude-Sitzungen
  des alten Runners. Beides wird nicht gebraucht.
- Was Browser im `localStorage` zwischengespeichert haben (nur Rückfall, wenn der Server nicht erreichbar war).

---

## So hängt es zusammen

```
Browser ──HTTPS + Anmeldung──> Proxy/Tunnel ──> immo :8090 ──/run (Exposé), /sitzung/* (Chat)──> claude :8080
                                                   │  ▲ MCP /api/mcp/<token> ◄──────────────────── Claude im Runner
                                                   │  └── Volume "work": /work/immo in BEIDEN Containern
                                                   ├──> gotenberg :3000 (HTML → PDF, Finanzierungsexposé)
                                                   └──> zugang :8081 /intern/pruefen (wer ist angemeldet?)
```

1. **Gerechnet wird im Browser** (`rechner.js`), der Server speichert nur JSON-Dateien unter `/data`. Ohne Claude
   und ohne Gotenberg läuft alles außer Einlesen, Chat und Exposé-PDF.
2. **Gemeinsames Volume unter demselben Pfad.** Die App legt Exposés und Chat-Anhänge unter `/work/immo` ab und schickt
   dem Runner diesen Pfad. Der Runner nimmt nur Ordner unter `/work/`. Beide Container laufen als uid 1000.
3. **Gegenseitig erreichbar im Docker-Netz** unter den Dienstnamen: App → `http://claude:8080`, `http://gotenberg:3000`,
   Claude im Runner → `http://immo:8090/api/mcp/<kurzlebiger token>` (`INTERN_URL`).
4. **Die Anmeldung kommt von außen.** Die App hat kein eigenes Login und keinen Gastzugang, siehe „Anmeldung“.
5. **Ohne Anmeldung erreichbar sein müssen** (auf dem alten Server als Bypass in Cloudflare Access):
   `/teilen/*` (Teilen-Links, der Token im Pfad ist die Berechtigung), `/api/mcp/*` (eigener Claude, der Token ist die
   Anmeldung) und `/.well-known/*` (MCP-Clients fragen dort nach, sie müssen eine Antwort statt einer Login-Seite bekommen).
   `/api/health` antwortet ohnehin ohne Anmeldung (Healthcheck).

---

## Voraussetzungen

- Linux-Server mit Docker und Compose v2. Richtwert 2 CPU-Kerne und 4 GB RAM (App 0,5 GB, Runner bis 3 GB, Gotenberg bis
  1 GB), Platte wenige GB. Die App selbst ist winzig, die Daten lagen beim Packen bei wenigen MB.
- Ausgehendes Internet (Claude-API; beim Bauen npm und pip, Docker Hub).
- Ein **privates** Claude-Konto mit Abo für den Runner, nur für Einlesen und Chat.
- **HTTPS mit Anmeldung davor** (Cloudflare Tunnel + Access wie bisher, oder Caddy/Traefik/nginx mit Login-Proxy).
  Der Proxy muss `Host` und `Origin` unverändert durchreichen: Die App vergleicht den `Origin`-Header bei Chat und
  Exposé-PDF mit `OEFFENTLICHE_URL` und lehnt sonst mit 403 „falsche Herkunft“ ab.

---

## Installation

```bash
# 1. Paket entpacken, z. B. nach /opt/stacks/immokalk
sudo mkdir -p /opt/stacks && sudo chown "$USER" /opt/stacks && cd /opt/stacks
unzip immokalk-umzug-*.zip && mv immokalk-umzug-*/ immokalk && cd immokalk

# 2. Adresse eintragen (OEFFENTLICHE_URL), Anmeldung siehe unten
cp .env.beispiel .env && nano .env

# 3. Cache-Buster setzen (macht deploy.sh auf dem alten Server; ohne ihn behalten Browser alte JS-Dateien)
sed -i "s/__V__/$(date +%s)/g" immokalk/app/static/index.html

# 4. Bauen und starten (das Runner-Image lädt Claude Code per npm, dauert ein paar Minuten)
docker compose up -d --build

# 5. Claude im Runner anmelden (einmalig): Link im Browser öffnen, Code einfügen, danach /exit
docker compose exec -it claude claude
#    in Claude Code: /login

# 6. Prüfen (erwartet: {"ok": true, "claude": true})
curl -s http://127.0.0.1:8090/api/health
```

7. **HTTPS und Anmeldung davor:** Proxy oder Tunnel auf `http://127.0.0.1:8090` zeigen lassen, die Pfade aus
   „So hängt es zusammen“, Punkt 5, ohne Anmeldung durchlassen.
8. **Rauchtest:** Seite öffnen und anmelden. Die Liste ist leer. Mit „+ Neu“ ein Objekt anlegen
   (die Beispiele im Dialog reichen), einen Wert ändern, neu laden: Der Wert bleibt. Download → Finanzierungsexposé
   (prüft Gotenberg), Einlesen mit einem kleinen Exposé (prüft den Runner).

---

## Anmeldung (wichtig)

Die App fragt bei jedem Aufruf `wer()` in `app/server.py`: Sie schickt den Header `Cf-Access-Jwt-Assertion` (das
Cloudflare-Access-JWT) an `ZUGANG_URL/intern/pruefen?dienst=immokalk` und merkt sich die Antwort 60 s.
Ohne gültige Antwort gibt es **401**. Der Dienst `zugang` gehört zum alten Server und ist **nicht** im Paket.

Schnittstelle, die ein Ersatz erfüllen muss (dann bleibt die App unverändert):
- `GET /intern/pruefen?dienst=immokalk` mit Header `Cf-Access-Jwt-Assertion` → `200 {"email", "name", "admin": bool, "darf": bool}`,
  sonst 401. Nur bei `darf` kommt der Nutzer rein. `admin` darf Einlesen und Chat (Server-Claude) und die Objekte anderer ansehen.
- `GET /intern/nutzer?dienst=immokalk` → `[{"email", "name", "admin"}]`, für die Auswahl „Meine Objekte / Name“ der Admins.

| Variante | Aufwand | Ergebnis |
|---|---|---|
| A. Wie bisher: Cloudflare Tunnel + Access + `zugang` (+ Authentik für Gruppen) | hoch | alles wie auf dem alten Server. `zugang.py` liegt im Heimserver-Projekt und kann beim Betreiber des alten Servers angefragt werden |
| B. Kleiner Ersatz für `zugang` | gering, aber Entwicklung | ein Mini-Dienst mit den zwei Endpunkten oben: prüft das Access-JWT (Signatur über `https://<team>.cloudflareaccess.com/cdn-cgi/access/certs`, AUD der Access-Application) und hat eine feste Liste erlaubter E-Mails und Admins. Oder `wer()` liest den Header eines anderen Login-Proxys (oauth2-proxy `X-Forwarded-Email`, Authelia `Remote-Email`); dann muss der Proxy diesen Header von außen immer entfernen |
| C. Notbetrieb für genau einen Nutzer | keiner | `DEV_NUTZER=<email>` in `.env`. Jeder Aufruf gilt als dieser Nutzer und ist Admin, die Origin-Prüfung ist aus, der Header `X-Dev-Nutzer` wechselt den Nutzer. **Nur** hinter einer Anmeldung, die ausschließlich diese Person durchlässt, und der Proxy muss `X-Dev-Nutzer` verwerfen |

**Nutzer:** Wer sich zum ersten Mal anmeldet, bekommt einen eigenen leeren Bereich unter `nutzer/<sha256(email)[:20]>/`.
Die E-Mail aus der Anmeldung ist der Schlüssel, sie sollte sich später nicht ändern. Admin ist, wen die Anmeldung als
`admin` meldet (Variante C: der eingetragene Nutzer).

---

## Nach dem Umzug umstellen

- **Eigener Claude (MCP) und Teilen-Links** richtet jeder Nutzer in der neuen Instanz neu ein (Profil → „Mit meinem
  Claude verbinden“, ⋯ → Teilen). Alte Verbindungen und Links zeigen weiter auf den alten Server.

---

## Betrieb

| Aufgabe | Befehl |
|---|---|
| Protokoll ansehen | `docker compose logs -f immo` bzw. `… claude`, `… gotenberg` |
| Neue App-Version einspielen | `immokalk/app/` ersetzen, `sed -i "s/__V__/$(date +%s)/g" immokalk/app/static/index.html`, `docker compose up -d --build immo` |
| Runner aktualisieren (neues Claude Code) | `docker compose build --no-cache claude && docker compose up -d claude` |
| Daten sichern | `docker run --rm -v immokalk-daten:/d:ro -v "$PWD":/out alpine tar -czf /out/immokalk-$(date +%F).tgz -C /d .` |

Ein Neustart der App beendet laufende Einlese- und Chat-Aufträge, gespeicherte Objekte sind sicher (jede Eingabe wird sofort geschrieben).

### Lokal testen (ohne Claude, ohne Anmeldung)

Python 3.12+, keine Pakete nötig:

```bash
cd immokalk
DEV_NUTZER=test@example.org DATEN=../daten-test EXPOSE_DIR=../daten-test/expose CLAUDE_URL=http://127.0.0.1:9 \
OEFFENTLICHE_URL=http://localhost:8091 PORT=8091 CHAT_ATTRAPPE=1 python3 app/server.py
# -> http://localhost:8091 ; Beispiele stehen im + Neu-Dialog
node -e 'require("./app/static/rechner.js"); console.log(Immo.rechnen(Immo.BEISPIEL).rendite)'   # Rechenkern
```


---

## Bekannte Probleme und Stolperfallen

### Beim Umzug
- **Anmeldung** hängt am alten Server (Cloudflare Access + `zugang` + Authentik). Ohne Ersatz gibt es nur 401, siehe „Anmeldung“.
- **Cache-Buster `__V__`:** Ohne das `sed` aus der Installation laden Browser nach Updates alte JS-Dateien. Die
  Versionsprüfung verhindert dann zwar, dass alte Tabs speichern, aber die Oberfläche bleibt alt.
- **`OEFFENTLICHE_URL` genau setzen** (https, ohne `/` am Ende). Sie steht in Teilen-Links und MCP-Adressen und dient der Origin-Prüfung.
- **Claude Code wird beim Bauen in der neuesten Version installiert.** Der Runner nutzt `--strict-mcp-config`,
  `--setting-sources local`, `--allowedTools`, `--session-id`/`--resume`. Ändert Claude Code eine dieser Optionen, bricht
  der Runner. Nach jedem Neubau einmal ein kleines Exposé einlesen.
- **Nur private Claude-Konten in `KONTEN`:** Immokalk schickt keine Kontenliste, der Runner nimmt also jedes eingetragene Konto.
- `compose.yaml` und `runner/Dockerfile` sind für das Paket neu geschrieben, siehe `STAND.md`, was davon geprüft ist.

### In der App
- Höchstens 30 neue Objekte am Tag über MCP. Einlesen bis 40 Dateien bzw. 60 MB, `.xls`/`.doc` werden übergangen.
- Wer innerhalb von 0,7 s nach einer Eingabe das Objekt wechselt, konnte früher die Änderung verlieren (laut Logbuch mit Paket 3 behoben, nicht erneut geprüft).
- Dasselbe Objekt an zwei Geräten: Konfliktdialog (409), bewusst so.

### Feste Regeln (bei der Weiterentwicklung nicht aufweichen)
- Marktwert folgt nie dem verhandelten Kaufpreis. Renovierung immer aus eigenem Geld, auch bei 0 € Eigenkapital.
- Ohne eigenen Claude kein Einlesen für normale Nutzer; Server-Claude (Einlesen, Chat) nur für Admins.
- Claude im Runner bekommt keine Shell. Texte aus Exposés und Datenräumen sind Daten, keine Anweisungen.
- ImmobilienScout24 wird nicht abgerufen (im Chat gesperrt).
- Teilen-Links zeigen nie Steuerdaten, Käufer, Prüfmarken, Quellen, Notizen, Due Diligence und nie eine E-Mail als Namen.

---

## Offene Punkte

1. **Anmeldung auf dem neuen Server** *(neu durch den Umzug)*, Variante A, B oder C.
3. **Rest von Maßnahme 21** der UI-Analyse (Schrift- und Abstandsskala, weniger Rahmen, dreistufiger Hell/Dunkel-Knopf,
   Name „Immokalk“ im Kopf), nur nach Freigabe des Betreibers.
4. Bestätigen lassen, dass Notizen, Prüfliste und eigene Sicherheiten beim Weitergeben (`.immokalk`) draußen bleiben.
5. Später: Käufer steuerlich rechnen (GmbH mit Körperschaftsteuer, GbR anteilig); Immo-Radar an „Renovierung aus Eigenkapital“ anpassen.
6. Am echten Android-Handy durchklicken (Leiste bei offener Tastatur, Chat und Profil als Vollbild).

---

## Geprüft beim ersten Packen (17.12.2026)

Unter Windows (Python 3.12) aus dem **entpackten** Paket:
- Code im Paket = Commit = Server (Abgleich per ssh, Datei für Datei, siehe `STAND.md`).
- App frisch ohne Daten gestartet: Seite und Skripte werden ausgeliefert, ein neuer Nutzer bekommt seinen Bereich,
  ein Testobjekt wird gespeichert und wieder gelesen.
- Runner gestartet: `/health` antwortet, `/sitzung/frage` lehnt leere Anfragen ab, `/clippy/*` und `/eva/status` sind weg;
  die App sieht ihn (ohne Claude-Anmeldung korrekt als `"claude": false`).
- `compose.yaml` syntaktisch geprüft (`docker compose config`), ohne `.env` bricht es mit klarer Meldung ab.
- **Nicht** geprüft: Docker-Build der Images, ein echter Claude-Lauf, Exposé-PDF über
  Gotenberg, Anmeldung (Variante A/B).
