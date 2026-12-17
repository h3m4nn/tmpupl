"""Immo-Rechner: statische Oberfläche plus kleine JSON-Schnittstelle. Nur Python-Standardbibliothek.

Mehrere Nutzer (seit 30.09.2026): Jeder sieht nur seine eigenen Objekte. Wer angemeldet ist, sagt der Stack zugang
(ZUGANG_URL/intern/pruefen prüft das Cloudflare-Access-JWT). Admins dürfen mit ?nutzer=<email> die Objekte anderer
ansehen und bearbeiten. Ohne gültige Anmeldung gibt es 401 (der Port ist nur noch an localhost gebunden).

  GET    /api/health                 -> {"ok", "claude": bool}                              (ohne Anmeldung)
  GET    /api/ich                    -> {email, name, admin, ansicht, profil, nutzer?}
  GET    /api/objekte[?nutzer=]      -> [{"id", "name", "geaendert", "eingaben"}]
  PUT    /api/objekte/<id>[?nutzer=] -> Objekt speichern (Body: {"name", "eingaben", "basis"?, "schreiber"?}). basis = "version"
                                        (bei alten Objekten ohne version "geaendert") des Stands, auf dem die Änderung beruht.
                                        Hat seitdem jemand anderes gespeichert (anderes
                                        Gerät, Claude per MCP, Admin), kommt 409 mit {"objekt": Stand auf dem Server}. Ohne basis
                                        wird überschrieben. Hat derselbe schreiber (ein Browser-Tab) zuletzt gespeichert, gibt es
                                        keinen Konflikt (sein eigener PUT war nur schneller als der nächste)
  DELETE /api/objekte/<id>[?nutzer=] -> in den Papierkorb (nichts wird gelöscht)
  PUT    /api/profil[?nutzer=]       -> {"steuer": {...}} gilt für alle Objekte des Nutzers
  POST   /api/claude/token           -> neuer MCP-Token für den eigenen Claude (nur einmal sichtbar), alter wird ungültig
  DELETE /api/claude/token           -> Verbindung trennen
  POST   /api/expose                 -> nur Admin: Server-Claude liest Exposé oder Datenraum
                                        {"dateien": [{"datei": base64, "dateiname"}]} | {"datei", "dateiname"} | {"text"}
  POST   /api/mcp/<token>            -> MCP (Streamable HTTP, JSON-RPC) für den eigenen Claude des Nutzers.
                                        In Cloudflare Access als Bypass, der Token ist die Anmeldung
  GET    /api/bilder/<id>[?nutzer=]  -> Fotos eines Objekts fürs Exposé {"bilder": [{"id", "titel", "daten": dataURL}]}
  PUT    /api/bilder/<id>[?nutzer=]  -> Fotos speichern (höchstens 12, JPEG/PNG/WebP als data-URL, je 2 MB)
  POST   /api/expose-pdf             -> {"html"} -> application/pdf (Gotenberg/Chromium im Stack pdf rendert das Exposé)
  GET    /api/chat                   -> nur Admin: Chat-Verlauf {sitzung, nachrichten, job}
  POST   /api/chat                   -> nur Admin: {"text", "dateien": [{"datei": base64, "dateiname"}], "kontext"} -> {"job"}
  GET    /api/chat/job?id=&ab=       -> Werkzeuge, am Ende Antwort und geänderte Objekte
  DELETE /api/chat                   -> neuer Chat (der alte kommt nach chat-archiv/)

Chat: Der Server-Claude (Stack claude, /sitzung/*) bekommt pro Frage einen kurzlebigen MCP-Token für genau diesen Nutzer
(nur im Speicher, INTERN_URL/api/mcp/<token> im Docker-Netz), WebFetch/WebSearch und Lesen im Chat-Ordner, keine Shell.

Speicher: DATEN/nutzer/<schlüssel>/{objekte,papierkorb}/, profil.json, DATEN/mcp-tokens.json (nur Prüfsummen der Tokens).
Gerechnet wird komplett im Browser (static/rechner.js).
"""
import base64
import hashlib
import io
import json
import os
import re
import secrets
import shutil
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zipfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from xml.etree import ElementTree

PORT = int(os.environ.get("PORT", "8090"))
DATEN = Path(os.environ.get("DATEN", "/data"))
STATIC = Path(__file__).parent / "static"
CLAUDE_URL = os.environ.get("CLAUDE_URL", "http://claude:8080")
ZUGANG_URL = os.environ.get("ZUGANG_URL", "http://zugang:8081")
DIENST = os.environ.get("DIENST", "immokalk")            # Name in cloudflared/dienste.json
OEFFENTLICH = os.environ.get("OEFFENTLICHE_URL", "https://immokalk.example.org")
EXPOSE_DIR = Path(os.environ.get("EXPOSE_DIR", "/work/immo"))       # so sieht es der Immo-Container
EXPOSE_DIR_CLAUDE = os.environ.get("EXPOSE_DIR_CLAUDE", "/work/immo")  # so sieht es der Claude-Container
INTERN_URL = os.environ.get("INTERN_URL", "http://immo:8090")   # so erreicht der Claude-Container diesen Dienst (MCP im Chat)
CHAT_ATTRAPPE = os.environ.get("CHAT_ATTRAPPE") == "1"
GOTENBERG_URL = os.environ.get("GOTENBERG_URL", "http://gotenberg:3000")   # Stack pdf, HTML -> PDF          # lokale Vorschau ohne Claude: Antwort wird nur simuliert
# Lokale Vorschau ohne zugang: DEV_NUTZER=a@b (Standard), Header X-Dev-Nutzer wechselt, DEV_ADMINS=a@b;c@d
DEV_NUTZER = os.environ.get("DEV_NUTZER", "").lower()
DEV_ADMINS = {m.strip().lower() for m in os.environ.get("DEV_ADMINS", DEV_NUTZER).split(";") if m.strip()}
# Bestehende Objekte von vor dem Umbau gehören diesem Konto
ALT_BESITZER = os.environ.get("ALT_BESITZER", "").lower()
MAX_UPLOAD = 25 * 1024 * 1024


# App-Stand: Prüfsumme der Oberfläche (static/). Ein Tab, der vor einem Update geladen wurde, kennt neue Felder nicht und würde sie
# beim Speichern wegwerfen (so ging am 19.10. der Szenario-Kaufpreis verloren). Darum schickt jede Antwort den Stand im Kopf
# X-Immokalk-Stand, der Browser schickt seinen beim Speichern mit („app“), und ein PUT mit fremdem oder fehlendem Stand wird abgelehnt.
_stand = {"mtime": None, "wert": ""}


def app_stand():
    dateien = sorted(p for p in STATIC.rglob("*") if p.is_file())
    mtime = tuple((p.name, p.stat().st_mtime_ns) for p in dateien)
    if mtime != _stand["mtime"]:     # lokal ändern sich die Dateien ohne Neustart
        h = hashlib.sha256()
        for p in dateien:
            h.update(p.relative_to(STATIC).as_posix().encode() + b"\0" + p.read_bytes())
        _stand.update(mtime=mtime, wert=h.hexdigest()[:12])
    return _stand["wert"]
MAX_DATENRAUM = 60 * 1024 * 1024
ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
STEUER = ["zve", "veranlagung", "kirche", "einkommenSteigerung", "grenzManuell"]
TOKENS = DATEN / "mcp-tokens.json"
sperre = threading.Lock()

# ---------- Felder für Exposé, Datenraum und MCP ----------
FELDER = {
    "name": "kurzer Name, z. B. 'ETW 65 m² Potsdam-West'", "ort": "PLZ und Ort", "typ": "ETW, MFH, EFH, Gewerbe",
    "bundesland": "Kürzel: BW BY BE BB HB HH HE MV NI NW RP SL SN ST SH TH", "wohnflaeche": "m²", "baujahr": "Jahr",
    "kaufpreis": "€", "makler": "Käuferprovision in % inkl. MwSt, 0 wenn provisionsfrei",
    "kaltmiete": "aktuelle Nettokaltmiete €/Monat (bei Leerstand die erzielbare Miete, dann in notiz erwähnen)",
    "nebenEinnahmen": "Stellplatz, Garage usw. €/Monat",
    "hausgeldUml": "umlagefähiger Teil des Hausgelds bzw. beim MFH der Betriebskosten €/Monat",
    "hausgeldNichtUml": "nicht umlagefähiger Teil inkl. Rücklage bzw. beim MFH Verwaltung und nicht umlegbare Kosten €/Monat",
    "inventar": "mitverkaufte Einbauküche/Möbel in €, falls im Kaufpreis ausgewiesen",
    "renovierung": "bekannter Sanierungsbedarf direkt nach Kauf in € (zahlt der Käufer aus Eigenkapital)",
    "einheiten": "nur bei MFH/Wohn- und Geschäftshaus mit Mieterliste oder Aufstellung je Einheit: Liste von Objekten "
                 "{\"name\": \"WE 1 · EG links\", \"art\": \"wohnung\"|\"gewerbe\"|\"stellplatz\", \"flaeche\": m², "
                 "\"miete\": Nettokaltmiete €/Monat (bei Leerstand die angesetzte Soll-Miete), \"leer\": true/false, "
                 "\"seit\": \"JJJJ-MM\" (Mietbeginn oder letzte Erhöhung, nur wenn angegeben), "
                 "\"vertrag\": \"normal\"|\"index\"|\"staffel\" (nur wenn genannt)}. Ohne Einzelaufstellung weglassen",
}
# Zusätzlich über MCP und Datenraum erlaubt (z. B. aus Finanzierungsangebot, Wirtschaftsplan, Mietverträgen)
FELDER_MEHR = {
    "notar": "Notar und Grundbuch in % (Standard 2)", "bodenanteil": "Bodenanteil am Kaufpreis in %",
    "erstattung": "Zuschuss des Verkäufers zu den Nebenkosten in €", "instandhaltungEigen": "eigene Instandhaltung €/m² p. a.",
    "verwaltungSE": "Sondereigentumsverwaltung €/Monat", "mietsteigerung": "erwartete Mietsteigerung % p. a.",
    "eigenkapital": "eingesetztes Eigenkapital in €", "d1Zins": "Sollzins % (aus einem Finanzierungsangebot)",
    "d1Tilgung": "anfängliche Tilgung %", "d1Bindung": "Zinsbindung in Jahren", "startjahr": "Jahr des Kaufs",
    "anschlussZins": "Zins nach der Zinsbindung %", "anschlussTilgung": "Tilgung nach der Zinsbindung %",
    "d2Betrag": "2. Darlehen (KfW o. ä.) in €", "d2Zins": "Zins 2. Darlehen %", "d2Tilgung": "Tilgung 2. Darlehen %",
    "jahre": "Haltedauer in Jahren", "wertsteigerung": "Wertsteigerung % p. a. (bei bewertung=faktor: Faktoränderung)",
    "bewertung": "Verkaufspreis aus: wert (Kaufpreis + Wertsteigerung) oder faktor (Faktor × Jahresnettokaltmiete, beim MFH üblich)",
    "verkaufFaktor": "Verkaufsfaktor × JNKM (nur bei bewertung=faktor)", "mietausfall": "Mietausfall-Puffer % (nur Stresstest)",
    "kostensteigerung": "Kostensteigerung % p. a.", "sonstigeWK": "sonstige Werbungskosten € p. a.",
    "verkaufskosten": "Verkaufskosten %", "etfRendite": "Vergleichsrendite ETF % p. a.",
    "adresse": "Straße und Hausnummer", "exposeObjekt": "Objektbeschreibung fürs Finanzierungsexposé (sachlich, 5–10 Sätze)",
    "exposeLage": "Makrolage fürs Finanzierungsexposé: Stadt, Region, Wirtschaft, Bevölkerung, Mietentwicklung (sachlich)",
    "exposeMikro": "Mikrolage fürs Exposé: Umfeld, Straße, Nahversorgung, Verkehr",
    "exposeErreichbar": "Erreichbarkeiten, eine Zeile je Ziel: 'Hauptbahnhof – 350 m – 5 Min. zu Fuß'",
    "exposeZustand": "Zustand des Gebäudes fürs Exposé (Gesamteindruck, was gemacht ist, was ansteht)",
    "exposeMarktmiete": "Marktmieten, eine Zeile je Quelle: 'Mietspiegel 2025 – 8,20 €/m²'",
    "exposeAngebot": "Was der Käufer der Bank bietet (Sicherheiten), eine Zeile je Punkt",
    "vergleichspreisQm": "realistischer Marktpreis €/m² für die Marktwertermittlung", "marktFaktor": "marktüblicher Faktor × JNKM für den Ertragswert",
    "grundstueck": "Grundstücksfläche m²",
    "exposeZitat": "ein prägnanter Satz zum Wohnungsmarkt des Orts fürs Exposé (Zitatseite), mit Quelle in exposeZitatQuelle",
    "exposeZitatQuelle": "Quelle des Zitats (URL oder Name)",
    "exposeEntwicklung": "Entwicklung des Orts, eine Zeile je Punkt (z. B. 'Wachsende Bevölkerung'), 3–6 Punkte",
    "exposeVermietung": "Vermietungssituation fürs Exposé: Vermietungsstand, Nachfrage, erzielbare Mieten, Pläne bei Mieterwechsel",
    "exposeMarktwert": "kurze Begründung, warum der Kaufpreis unter dem Marktwert liegt (Exposé, Marktwertermittlung)",
    "exposeKonditionen": "gewünschte Konditionen, eine Zeile je Punkt (z. B. 'Zinsbindung 10 Jahre', 'Tilgungsbeginn nach 1–2 Jahren')",
    "grestManuell": "Grunderwerbsteuer in %, null = Satz des Bundeslands", "afaArt": "AfA: auto|linear2|linear25|linear3|degressiv5",
    "afaManuell": "AfA-Satz laut Gutachten in %, null = gesetzlich", "sonderAfa7b": "Sonder-AfA §7b (true/false, nur Neubau)",
    "vfeZinsdiff": "Vorfälligkeit: Zinsdifferenz % p. a. (0 = ohne)", "d2TilgFrei": "tilgungsfreie Jahre beim 2. Darlehen",
    "d3Betrag": "Verkäuferdarlehen in € (mindert das Bankdarlehen; meist nur als Abweichung in einem Szenario)", "d3Zins": "Zins Verkäuferdarlehen %",
    "d3Tilgung": "Tilgung Verkäuferdarlehen % (0 = endfällig)", "d3Anteil": "Verkäuferdarlehen in % vom Kaufpreis (gilt, wenn d3Betrag 0 ist; folgt dem Szenario-Kaufpreis)", "d3TilgFrei": "tilgungsfreie Jahre beim Verkäuferdarlehen",
    "leerFaktor": "Verkauf nach Auszug: Faktor × Jahresnettokaltmiete der Neuvermietung (0 = aus)",
    "kappung": "Kappungsgrenze §558 in % (null = Berlin 15, sonst 20)", "kaeufer": "Käufer-id aus dem Profil (leer = der Nutzer selbst)",
    "szenario": "aktives Szenario für Urteil und Kacheln: Index in szenarien (0, 1, …), -1 = wie gehabt",
}
# Felder, die null sein dürfen (= automatisch)
AUTO_FELDER = {"grestManuell", "afaManuell", "verkaufFaktor", "kappung"}
SZENARIO_SCHRITT = {"jahr": float, "art": str, "abMonat": float, "prozent": float, "leerMonate": float, "renovierung": float,
                    "neueMiete": float, "wert": float, "modernisiert": bool, "renoSteuer": str, "einheit": str}
INVEST_FELDER = {"art": str, "name": str, "jahr": float, "betrag": float, "steuer": str, "verteilen": float, "zahlung": str,
                 "umlage": bool, "zins": float, "tilgung": float, "absetzbar": bool}
LANGTEXT = {"exposeObjekt", "exposeLage", "exposeMikro", "exposeErreichbar", "exposeZustand", "exposeMarktmiete", "exposeAngebot",
            "exposeZitat", "exposeEntwicklung", "exposeVermietung", "exposeMarktwert", "exposeKonditionen"}
BILD_ARTEN = ("titel", "aussen", "innen", "lage", "grafik", "galerie")
MAX_PORTRAET = 600 * 1024   # Logo und Personenfotos im Profil (im Browser auf 800 px verkleinert)
MAX_BILD = 2 * 1024 * 1024   # dürfen länger sein als die übrigen Textfelder
KAEUFER_ARTEN = ("person", "gbr", "gmbh", "ug", "kg", "sonstige")
# Prüfpunkte der Due Diligence (gleiche Schlüssel wie DD_GRUPPEN in static/ui.js)
DD_PUNKTE = {
    "grundbuch": "Grundbuchauszug", "baulasten": "Baulastenverzeichnis", "altlasten": "Altlastenkataster",
    "denkmal": "Denkmalschutz, Erhaltungs- oder Milieuschutzsatzung", "vorkauf": "Vorkaufsrecht der Gemeinde",
    "baugenehmigung": "Baugenehmigung und Pläne (nicht ETW)", "flaeche": "Wohnfläche nachgerechnet", "kaufvertrag": "Kaufvertragsentwurf",
    "teilung": "Teilungserklärung (nur ETW)", "protokolle": "WEG-Protokolle 3 Jahre (nur ETW)", "wirtschaftsplan": "Wirtschaftsplan/Hausgeldabrechnung (nur ETW)",
    "ruecklage": "Erhaltungsrücklage (nur ETW)", "hausgeldrueck": "Hausgeldrückstände (nur ETW)", "verwalter": "Verwaltervertrag (nur ETW)",
    "mietvertraege": "Mietverträge", "mietkonto": "Mietkonto 12 Monate", "kaution": "Kautionen", "betriebskosten": "Betriebskostenabrechnungen",
    "mietspiegel": "Miete gegen Mietspiegel/Mietpreisbremse", "streit": "Streit mit Mietern", "besichtigung": "Besichtigung mit Gutachter",
    "feuchte": "Feuchtigkeit und Schimmel", "schadstoffe": "Schadstoffe", "energieausweis": "Energieausweis", "geg": "GEG-Pflichten",
    "renovierung": "Renovierungsaufstellung ausgefüllt", "versicherung": "Gebäudeversicherung/Schäden", "finanzierung": "Finanzierungszusage",
    "bodenrichtwert": "Bodenrichtwert/Kaufpreisaufteilung", "vergleich": "Vergleichspreise und -mieten", "lage": "Lage",
}
GEWERKE = ["Dach (Eindeckung)", "Dachdämmung / oberste Geschossdecke", "Fassade (Putz, Anstrich)", "Fassadendämmung", "Fenster",
           "Haus- und Wohnungstüren", "Heizung (Wärmeerzeuger)", "Heizkörper und Verteilung", "Elektrik", "Wasserleitungen / Stränge",
           "Abwasser / Grundleitungen", "Bäder", "Böden", "Treppenhaus", "Keller / Abdichtung", "Balkone", "Aufzug"]
EINHEIT_FELDER = {"name": str, "art": str, "flaeche": float, "miete": float, "leer": bool, "vermietetAb": str, "seit": str,
                  "mieteVorher": float, "vertrag": str, "satz": float, "vergleichsmiete": float}
ZAHL_FELDER = {"wohnflaeche", "baujahr", "kaufpreis", "makler", "kaltmiete", "nebenEinnahmen", "hausgeldUml",
               "hausgeldNichtUml", "inventar", "renovierung", "notar", "bodenanteil", "erstattung", "instandhaltungEigen",
               "verwaltungSE", "mietsteigerung", "eigenkapital", "d1Zins", "d1Tilgung", "d1Bindung", "startjahr",
               "anschlussZins", "anschlussTilgung", "d2Betrag", "d2Zins", "d2Tilgung", "jahre", "wertsteigerung", "verkaufFaktor",
               "mietausfall", "kostensteigerung", "sonstigeWK", "verkaufskosten", "etfRendite", "vergleichspreisQm", "marktFaktor", "grundstueck",
               "grestManuell", "afaManuell", "vfeZinsdiff", "d2TilgFrei", "leerFaktor", "kappung", "szenario",
               "d3Betrag", "d3Anteil", "d3Zins", "d3Tilgung", "d3TilgFrei"}
# Was ein Szenario abweichend setzen darf (rechner.js prüft dasselbe): Zahlen außer Kaufpreis (eigenes Feld) und Persönlichem
ABWEICHBAR = (ZAHL_FELDER - {"kaufpreis", "szenario", "startjahr", "grundstueck", "wohnflaeche", "baujahr"}) | {"sonderAfa7b", "pufferImCf", "bewertung"}


def felder_text(mehr=False):
    alle = dict(FELDER, **(FELDER_MEHR if mehr else {}))
    return "\n".join(f'  "{k}": {v}' for k, v in alle.items())


def prompt_fuer(pfade=(), texte=(), datenraum=False):
    teile = []
    if pfade:
        teile.append("Lies diese Dateien (mit dem Read-Werkzeug):\n" + "\n".join(f"- {p}" for p in pfade))
    for name, t in texte:
        teile.append(f"Inhalt von {name}:\n<<<\n{t}\n>>>")
    art = "Datenraum (mehrere Unterlagen zu einem Objekt)" if datenraum else "Exposé"
    return f"""{chr(10).join(teile)}

Das ist ein {art}. Zieh die Eckdaten für eine Renditeberechnung heraus. Antworte NUR mit einem JSON-Objekt, ohne Erklärung davor oder danach:
{{"felder": {{...}}, "notiz": "..."}}

Mögliche Felder (nur aufnehmen, was in den Unterlagen steht oder sich sicher ableiten lässt; Zahlen als Zahl, ohne Einheit):
{felder_text(datenraum)}

In "notiz" (höchstens {12 if datenraum else 5} kurze Stichpunkte, deutsch, mit "- " beginnend): Auffälligkeiten wie Leerstand, Sonderumlagen,
Erbpacht, Sanierungsstau, Energieklasse, Staffel- oder Indexmiete, Hausgeld auffällig hoch oder niedrig{", Beschlüsse und Streit aus Protokollen, Rücklagenstand, fehlende Unterlagen. Nenne bei jedem Punkt in Klammern die Datei" if datenraum else ""}.
Wenn das Hausgeld nicht aufgeteilt ist: etwa 60 % umlagefähig ansetzen und das in der notiz sagen."""


def json_aus(text):
    m = re.search(r"\{.*\}", text or "", re.S)
    if not m:
        raise ValueError("keine JSON-Antwort")
    return json.loads(m.group(0))


def claude_run(prompt, timeout=300, max_turns=6):
    body = json.dumps({"prompt": prompt, "allowed_tools": ["Read"], "max_turns": max_turns, "cwd": "/work",
                       "timeout": timeout}).encode()
    req = urllib.request.Request(CLAUDE_URL + "/run", data=body, headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout + 30) as resp:
            return json.loads(resp.read())
    except urllib.error.HTTPError as err:
        if err.code == 429:
            raise RuntimeError("Claude hat gerade sein Nutzungslimit erreicht, später nochmal versuchen.")
        raise RuntimeError(f"Claude-Fehler {err.code}")


# ---------- Tabellen und Word als Text (für den Datenraum) ----------
def xlsx_text(roh, max_zeilen=400):
    with zipfile.ZipFile(io.BytesIO(roh)) as z:
        ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
        geteilt = []
        if "xl/sharedStrings.xml" in z.namelist():
            for si in ElementTree.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", ns):
                geteilt.append("".join(t.text or "" for t in si.iter("{%s}t" % ns["m"])))
        blaetter = []
        wb = ElementTree.fromstring(z.read("xl/workbook.xml"))
        namen = [s.get("name") for s in wb.iter("{%s}sheet" % ns["m"])]
        dateien = sorted((n for n in z.namelist() if re.match(r"xl/worksheets/sheet\d+\.xml$", n)),
                         key=lambda n: int(re.search(r"(\d+)", n.rsplit("/", 1)[1]).group(1)))
        for i, datei in enumerate(dateien):
            zeilen = []
            for row in ElementTree.fromstring(z.read(datei)).iter("{%s}row" % ns["m"]):
                werte = []
                for c in row.findall("m:c", ns):
                    v = c.find("m:v", ns)
                    t = c.get("t")
                    if t == "s" and v is not None:
                        werte.append(geteilt[int(v.text)])
                    elif t == "inlineStr":
                        werte.append("".join(x.text or "" for x in c.iter("{%s}t" % ns["m"])))
                    else:
                        werte.append(v.text if v is not None and v.text else "")
                if any(w.strip() for w in werte):
                    zeilen.append(";".join(w.replace(";", ",").replace("\n", " ") for w in werte))
                if len(zeilen) >= max_zeilen:
                    zeilen.append("… (gekürzt)")
                    break
            blaetter.append(f"# Blatt {namen[i] if i < len(namen) else i + 1}\n" + "\n".join(zeilen))
        return "\n\n".join(blaetter)


def docx_text(roh):
    with zipfile.ZipFile(io.BytesIO(roh)) as z:
        baum = ElementTree.fromstring(z.read("word/document.xml"))
    w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    return "\n".join("".join(t.text or "" for t in p.iter(w + "t")) for p in baum.iter(w + "p")).strip()


LESBAR = {".pdf", ".png", ".jpg", ".jpeg", ".webp", ".gif"}
TEXT = {".txt", ".csv", ".md"}


def datenraum_zerlegen(dateien):
    """[(name, bytes)] -> ([(name, bytes) für Read], [(name, text)]); ZIPs werden ausgepackt"""
    lesen, texte = [], []
    stapel = list(dateien)
    while stapel:
        name, roh = stapel.pop(0)
        endung = Path(name).suffix.lower()
        if endung == ".zip":
            with zipfile.ZipFile(io.BytesIO(roh)) as z:
                for info in z.infolist()[:200]:
                    if not info.is_dir() and info.file_size < MAX_UPLOAD and "__MACOSX" not in info.filename:
                        stapel.append((Path(info.filename).name, z.read(info)))
        elif endung in LESBAR:
            lesen.append((name, roh))
        elif endung in (".xlsx", ".xlsm"):
            texte.append((name, xlsx_text(roh)[:40000]))
        elif endung == ".docx":
            texte.append((name, docx_text(roh)[:40000]))
        elif endung in TEXT:
            texte.append((name, roh.decode("utf-8", "replace")[:40000]))
        # andere Formate (xls, doc, eml …) werden still übergangen und im Ergebnis genannt
    return lesen, texte


# ---------- Nutzer und Speicher ----------
def schluessel(email):
    return hashlib.sha256(email.encode()).hexdigest()[:20]


def ordner(email):
    return DATEN / "nutzer" / schluessel(email)


def lesen(pfad, standard):
    try:
        return json.loads(Path(pfad).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return standard


def schreiben(pfad, daten):
    pfad = Path(pfad)
    pfad.parent.mkdir(parents=True, exist_ok=True)
    tmp = pfad.with_suffix(pfad.suffix + ".tmp")
    tmp.write_text(json.dumps(daten, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(pfad)


# ---------- Teilen: nur lesen, ohne Anmeldung (Betreiber 19.10.2026, für Coinvestoren) ----------
# Ein Link /teilen/<token> zeigt das Objekt live (immer der aktuelle Stand) in der normalen Oberfläche, aber ohne Speichern.
# Cloudflare Access lässt nur /teilen/* ohne Login durch (dienste.json: bypass). Private Felder verlassen den Server nicht.
# Widerrufen setzt "widerrufen" (der Eintrag bleibt stehen, nichts wird gelöscht)
FREIGABEN = DATEN / "freigaben.json"
TEILEN_RE = re.compile(r"^[A-Za-z0-9_-]{24,64}$")
NICHT_TEILEN = set(STEUER) | {"kaeufer", "pruefen", "quelle", "notiz", "dd", "ddEigene", "exposeAngebot", "exposeKonditionen"}


def freigabe_von(besitzer, oid):
    return next((t for t, f in lesen(FREIGABEN, {}).items()
                 if f.get("besitzer") == besitzer and f.get("oid") == oid and not f.get("widerrufen")), None)


def freigabe_anlegen(besitzer, oid, wer):
    with sperre:
        t = freigabe_von(besitzer, oid)
        if not t:
            alle = lesen(FREIGABEN, {})
            t = secrets.token_urlsafe(24)
            alle[t] = {"besitzer": besitzer, "oid": oid, "erstellt": int(time.time()), "von": wer}
            schreiben(FREIGABEN, alle)
    return t


def freigabe_widerrufen(besitzer, oid):
    with sperre:
        alle = lesen(FREIGABEN, {})
        for f in alle.values():
            if f.get("besitzer") == besitzer and f.get("oid") == oid and not f.get("widerrufen"):
                f["widerrufen"] = int(time.time())
        schreiben(FREIGABEN, alle)


def freigabe_objekt(token):
    """Das geteilte Objekt ohne private Felder, oder None (unbekannt, widerrufen, Objekt im Papierkorb)"""
    if not TEILEN_RE.match(token or ""):
        return None
    f = lesen(FREIGABEN, {}).get(token)
    if not f or f.get("widerrufen"):
        return None
    o = lesen(ordner(f["besitzer"]) / "objekte" / f"{f['oid']}.json", None)
    if not o:
        return None
    von = str(lesen(ordner(f["besitzer"]) / "profil.json", {}).get("name") or "")[:80]
    return {"name": o.get("name"), "geaendert": o.get("geaendert"), "von": "" if "@" in von else von,     # nie eine E-Mail-Adresse
            "eingaben": {k: v for k, v in (o.get("eingaben") or {}).items() if k not in NICHT_TEILEN}}


def objekte_von(email):
    liste = [o for o in (lesen(f, None) for f in sorted((ordner(email) / "objekte").glob("*.json"))) if o]
    liste.sort(key=lambda o: o.get("geaendert", 0), reverse=True)
    return liste


def profil_von(email, name=None):
    p = lesen(ordner(email) / "profil.json", {})
    if not p:
        # Steuerangaben aus dem zuletzt bearbeiteten Objekt übernehmen (vor dem Umbau stand das in jedem Objekt)
        letztes = next(iter(objekte_von(email)), None)
        p = {"email": email, "steuer": {k: letztes["eingaben"][k] for k in STEUER if letztes and k in letztes["eingaben"]}}
        schreiben(ordner(email) / "profil.json", p)
    if name and p.get("name") != name:
        p["name"] = name
        schreiben(ordner(email) / "profil.json", p)
    return p


def objekt_speichern(email, oid, name, eingaben, von=None, schreiber=None):
    steuer = profil_von(email).get("steuer", {})
    eingaben = dict(eingaben, **{k: v for k, v in steuer.items() if k in STEUER})
    # version: neu bei jedem Speichern, dagegen prüft der PUT (geaendert hat nur Sekunden, zwei Schreiber in derselben Sekunde)
    obj = {"id": oid, "name": str(name or eingaben.get("name") or "Objekt")[:120], "geaendert": int(time.time()),
           "version": uuid.uuid4().hex[:12], "eingaben": eingaben}
    if von:
        obj["von"] = von
    if schreiber:
        obj["schreiber"] = schreiber
    schreiben(ordner(email) / "objekte" / f"{oid}.json", obj)
    return obj


def altbestand_umziehen():
    """Einmalig: Objekte von vor dem Umbau (DATEN/objekte) gehören ALT_BESITZER"""
    if not ALT_BESITZER:
        return
    for alt, neu in ((DATEN / "objekte", "objekte"), (DATEN / "papierkorb", "papierkorb")):
        if alt.is_dir() and any(alt.iterdir()):
            ziel = ordner(ALT_BESITZER) / neu
            ziel.mkdir(parents=True, exist_ok=True)
            for f in alt.iterdir():
                shutil.move(str(f), str(ziel / f.name))
            print(f"{neu}: Altbestand nach {ziel} umgezogen", flush=True)


# ---------- Anmeldung über den Stack zugang ----------
_cache, _nutzer_cache = {}, {"t": 0, "liste": []}


def wer(headers):
    """{email, name, admin} oder None"""
    if DEV_NUTZER:
        email = (headers.get("X-Dev-Nutzer") or DEV_NUTZER).lower()
        return {"email": email, "name": email.split("@")[0].capitalize(), "admin": email in DEV_ADMINS}
    token = headers.get("Cf-Access-Jwt-Assertion", "")
    if not token:
        return None
    jetzt = time.time()
    treffer = _cache.get(token)
    if treffer and treffer[0] > jetzt:
        return treffer[1]
    req = urllib.request.Request(f"{ZUGANG_URL}/intern/pruefen?dienst={DIENST}", headers={"Cf-Access-Jwt-Assertion": token})
    try:
        with urllib.request.urlopen(req, timeout=5) as r:
            info = json.loads(r.read())
    except urllib.error.HTTPError:
        info = None
    except Exception as e:  # noqa: BLE001  zugang kurz weg: lieber ablehnen als raten
        print("zugang nicht erreichbar:", e, flush=True)
        return None
    if info and not info.get("darf"):
        info = None
    if len(_cache) > 500:
        _cache.clear()
    _cache[token] = (jetzt + 60, info)
    return info


def alle_nutzer():
    """Für die Admin-Ansicht: alle, die immokalk nutzen dürfen, plus alle, die schon Objekte haben"""
    if DEV_NUTZER:
        return [{"email": m, "name": m.split("@")[0].capitalize(), "admin": m in DEV_ADMINS}
                for m in sorted({lesen(p, {}).get("email") for p in (DATEN / "nutzer").glob("*/profil.json")} - {None})]
    if time.time() - _nutzer_cache["t"] > 60:
        try:
            with urllib.request.urlopen(f"{ZUGANG_URL}/intern/nutzer?dienst={DIENST}", timeout=5) as r:
                _nutzer_cache.update(t=time.time(), liste=json.loads(r.read()))
        except Exception as e:  # noqa: BLE001
            print("zugang nicht erreichbar:", e, flush=True)
    bekannt = {n["email"] for n in _nutzer_cache["liste"]}
    extra = [{"email": p["email"], "name": p.get("name") or p["email"], "admin": False}
             for p in (lesen(f, {}) for f in (DATEN / "nutzer").glob("*/profil.json")) if p.get("email") and p["email"] not in bekannt]
    return _nutzer_cache["liste"] + extra


# ---------- MCP-Tokens ----------
def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def token_neu(email):
    token = secrets.token_urlsafe(24)
    with sperre:
        alle = {h: m for h, m in lesen(TOKENS, {}).items() if m != email}   # nur ein Token pro Nutzer
        alle[token_hash(token)] = email
        schreiben(TOKENS, alle)
        p = profil_von(email)
        p["claude"] = {"erstellt": int(time.time()), "zuletzt": None}
        schreiben(ordner(email) / "profil.json", p)
    return token


def token_weg(email):
    with sperre:
        schreiben(TOKENS, {h: m for h, m in lesen(TOKENS, {}).items() if m != email})
        p = profil_von(email)
        p.pop("claude", None)
        schreiben(ordner(email) / "profil.json", p)


CHAT_TOKENS = {}   # token -> (email, gültig bis); nur im Speicher, für den Server-Claude im Chat


def chat_token(email):
    jetzt = time.time()
    for t in [t for t, (_, bis) in CHAT_TOKENS.items() if bis < jetzt]:
        del CHAT_TOKENS[t]
    token = secrets.token_urlsafe(24)
    CHAT_TOKENS[token] = (email, jetzt + 20 * 60)
    return token


def token_email(token):
    if not token:
        return None
    t = CHAT_TOKENS.get(token)
    if t and t[1] > time.time():
        return t[0]
    return lesen(TOKENS, {}).get(token_hash(token))


# ---------- MCP ----------
MCP_VERSIONEN = ["2025-06-18", "2025-03-26", "2024-11-05"]
MCP_ANLEITUNG = f"""Immokalk ist ein Renditerechner für Kapitalanlage-Immobilien. Du arbeitest hier
mit den Objekten des Nutzers, dem dieser Zugang gehört. Gerechnet wird in der Weboberfläche ({OEFFENTLICH}), du trägst nur Eingaben ein.

Typischer Ablauf, wenn der Nutzer ein Exposé oder einen Datenraum (PDFs, Excel, Fotos, Mietverträge, Protokolle,
Wirtschaftsplan, Teilungserklärung, Energieausweis) anhängt:
1. Alle Unterlagen lesen. Bei Mehrfamilienhäusern die Mieterliste Einheit für Einheit aufbauen (Mieterliste, Mietverträge).
2. objekt_anlegen mit allen sicheren Werten aufrufen (nur Felder aus felder_beschreibung). Unsichere oder geschätzte Werte
   trotzdem eintragen, aber in "pruefen" nennen. Annahmen und Risiken als Stichpunkte in "notiz", jeweils mit Quelle (Datei, Seite).
3. Dem Nutzer kurz sagen, was eingetragen wurde, was fehlt und was er prüfen soll, und auf {OEFFENTLICH} verweisen.
Ist das Objekt schon angelegt, objekt_aendern statt einem zweiten Objekt nehmen.
Steht in den Unterlagen, wann Dach, Heizung, Fenster, Stränge usw. gemacht wurden, das als "renovierungen" eintragen.
Was die Unterlagen für die Due Diligence hergeben (Grundbuch, Protokolle, Energieausweis …), als "dd" mit Status und Notiz.
Du darfst alle Eingaben ändern, auch Ereignisse und Szenarien, Investitionen und Nachbeleihungen, das aktive Szenario und die
Steuer-/AfA-Einstellungen am Objekt. Ereignisse (Auszug, Neuvermietung, Mieterhöhung) stehen einmal in "ereignisse"; ein Szenario wählt
sie per id aus und kann Eingaben abweichend setzen ("abweichungen", z. B. eigenkapital 0 und ein Verkäuferdarlehen d3Betrag) sowie einen
eigenen Kaufpreis haben. Listen vorher mit objekt_lesen holen, wenn du sie ersetzt. Prüfe nach dem Ändern mit objekt_lesen, ob alles ankam.
Zahlen immer als Zahl ohne Einheit. Beträge pro Monat, wo „€/Monat“ steht. Nichts erfinden."""

TOOLS = [
    {"name": "felder_beschreibung", "description": "Welche Felder objekt_anlegen/objekt_aendern kennen, mit Einheit und Bedeutung.",
     "inputSchema": {"type": "object", "properties": {}}},
    {"name": "objekte_auflisten", "description": "Alle Objekte des Nutzers (id, Name, Ort, Kaufpreis, zuletzt geändert).",
     "inputSchema": {"type": "object", "properties": {}}},
    {"name": "objekt_lesen", "description": "Alle Eingaben eines Objekts.",
     "inputSchema": {"type": "object", "properties": {"id": {"type": "string"}}, "required": ["id"]}},
    {"name": "objekt_anlegen",
     "description": "Neues Objekt aus einem Exposé oder Datenraum anlegen. Danach sieht der Nutzer es sofort in Immokalk.",
     "inputSchema": {"type": "object", "properties": {
         "felder": {"type": "object", "description": "Eingaben, siehe felder_beschreibung (ohne einheiten)"},
         "einheiten": {"type": "array", "items": {"type": "object"}, "description": "Mieterliste beim MFH, siehe felder_beschreibung"},
         "notiz": {"type": "string", "description": "Auffälligkeiten, Risiken, Annahmen als Stichpunkte mit Quelle"},
         "pruefen": {"type": "array", "items": {"type": "string"}, "description": "Feldnamen, die der Nutzer prüfen soll (geschätzt/unsicher)"},
         "renovierungen": {"type": "array", "items": {"type": "object"}, "description": "Renovierungsaufstellung, siehe felder_beschreibung"},
         "dd": {"type": "object", "description": "Due-Diligence-Status je Prüfpunkt, siehe felder_beschreibung"},
         "ereignisse": {"type": "array", "items": {"type": "object"}, "description": "ersetzt alle Ereignisse (Auszug, Neuvermietung, Mieterhöhung; vorher objekt_lesen), siehe felder_beschreibung"},
         "ereignisse_neu": {"type": "array", "items": {"type": "object"}, "description": "hängt Ereignisse an (die Antwort nennt die ids)"},
         "szenarien": {"type": "array", "items": {"type": "object"}, "description": "ersetzt alle Szenarien (vorher objekt_lesen), siehe felder_beschreibung"},
         "szenarien_neu": {"type": "array", "items": {"type": "object"}, "description": "hängt Szenarien an die vorhandenen an"},
         "investitionen": {"type": "array", "items": {"type": "object"}, "description": "ersetzt alle Investitionen und Nachbeleihungen (vorher objekt_lesen)"},
         "investitionen_neu": {"type": "array", "items": {"type": "object"}, "description": "hängt Investitionen an"},
         "ddEigene": {"type": "array", "items": {"type": "object"}, "description": "ersetzt die eigenen Prüfpunkte [{titel, s, n}]"},
         "aktiv": {"type": "integer", "description": "dieses Szenario zur Hauptrechnung machen (Index nach dem Ändern, -1 = wie gehabt)"}},
         "required": ["felder"]}},
    {"name": "objekt_aendern", "description": "Alle Eingaben eines bestehenden Objekts ändern: Felder, Mieterliste, Szenarien (auch mit "
     "verhandeltem Kaufpreis), Investitionen, Renovierungen, Due Diligence. einheiten, renovierungen, szenarien, investitionen und ddEigene "
     "ersetzen die ganze Liste (vorher objekt_lesen), *_neu hängt an, dd ergänzt einzelne Prüfpunkte.",
     "inputSchema": {"type": "object", "properties": {
         "id": {"type": "string"}, "felder": {"type": "object"}, "einheiten": {"type": "array", "items": {"type": "object"}},
         "renovierungen": {"type": "array", "items": {"type": "object"}}, "dd": {"type": "object"},
         "ereignisse": {"type": "array", "items": {"type": "object"}, "description": "ersetzt alle Ereignisse (Auszug, Neuvermietung, Mieterhöhung; vorher objekt_lesen), siehe felder_beschreibung"},
         "ereignisse_neu": {"type": "array", "items": {"type": "object"}, "description": "hängt Ereignisse an (die Antwort nennt die ids)"},
         "szenarien": {"type": "array", "items": {"type": "object"}, "description": "ersetzt alle Szenarien (vorher objekt_lesen), siehe felder_beschreibung"},
         "szenarien_neu": {"type": "array", "items": {"type": "object"}, "description": "hängt Szenarien an die vorhandenen an"},
         "investitionen": {"type": "array", "items": {"type": "object"}, "description": "ersetzt alle Investitionen und Nachbeleihungen (vorher objekt_lesen)"},
         "investitionen_neu": {"type": "array", "items": {"type": "object"}, "description": "hängt Investitionen an"},
         "ddEigene": {"type": "array", "items": {"type": "object"}, "description": "ersetzt die eigenen Prüfpunkte [{titel, s, n}]"},
         "aktiv": {"type": "integer", "description": "dieses Szenario zur Hauptrechnung machen (Index nach dem Ändern, -1 = wie gehabt)"},
         "notiz_anhaengen": {"type": "string"}, "pruefen": {"type": "array", "items": {"type": "string"}}}, "required": ["id"]}},
]
PROMPTS = [
    {"name": "datenraum_einlesen", "description": "Angehängte Unterlagen (Exposé, Datenraum) lesen und als Objekt in Immokalk anlegen"},
]


def zahl(v):
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return v
    s = str(v).strip().replace("€", "").replace("%", "").replace(" ", "")
    if "," in s:
        s = s.replace(".", "").replace(",", ".")
    elif re.fullmatch(r"-?\d{1,3}(\.\d{3})+", s):   # 449.000 = 449000 (deutscher Tausenderpunkt)
        s = s.replace(".", "")
    try:
        return float(s)
    except ValueError:
        return None


def felder_saeubern(felder):
    erlaubt, sauber = dict(FELDER, **FELDER_MEHR), {}
    for k, v in (felder or {}).items():
        if k in AUTO_FELDER and v is None:
            sauber[k] = None
            continue
        if k not in erlaubt or k == "einheiten" or v in (None, ""):
            continue
        if k == "sonderAfa7b":
            sauber[k] = bool(v) and str(v).lower() not in ("false", "0", "nein")
            continue
        if k == "afaArt":
            if v in ("auto", "linear2", "linear25", "linear3", "degressiv5"):
                sauber[k] = v
            continue
        if k in ZAHL_FELDER:
            v = zahl(v)
            if v is None:
                continue
        elif k == "bewertung":
            if v not in ("wert", "faktor"):
                continue
        else:
            v = str(v)[:4000 if k in LANGTEXT else 200]
        sauber[k] = v
    return sauber


def einheiten_saeubern(liste):
    sauber = []
    for u in (liste or [])[:200]:
        if not isinstance(u, dict):
            continue
        e = {"id": uuid.uuid4().hex[:8]}
        for k, typ in EINHEIT_FELDER.items():
            if k not in u or u[k] in (None, ""):
                continue
            if typ is float:
                v = zahl(u[k])
                if v is not None:
                    e[k] = v
            elif typ is bool:
                e[k] = bool(u[k])
            else:
                e[k] = str(u[k])[:80]
        if e.get("art") not in ("wohnung", "gewerbe", "stellplatz"):
            e["art"] = "wohnung"
        e.setdefault("name", f"Einheit {len(sauber) + 1}")
        sauber.append(e)
    return sauber


def typ_wert(typ, v, laenge=120):
    if typ is float:
        return zahl(v)
    if typ is bool:
        return bool(v) and str(v).lower() not in ("false", "0", "nein")
    return str(v)[:laenge]


def schritt_saeubern(x):
    st = {}
    for k, typ in SZENARIO_SCHRITT.items():
        if k in x and x[k] not in (None, ""):
            v = typ_wert(typ, x[k], 40)
            if v is not None:
                st[k] = v
    st["art"] = "neuvermietung" if st.get("art") == "neuvermietung" else "erhoehung"
    return st


def ereignisse_saeubern(liste, belegt=(), umbenannt=None):
    """Ereignisse (eine Liste je Objekt): id, name plus Schrittfelder. belegt = ids, die schon vergeben sind (beim Anhängen),
    umbenannt sammelt alte → neue id, damit Szenarien aus demselben Aufruf auf das richtige Ereignis zeigen"""
    sauber, ids = [], set(belegt)
    for x in (liste or [])[:60]:
        if not isinstance(x, dict):
            continue
        eid = re.sub(r"[^\w-]", "", str(x.get("id") or ""))[:20] or f"ev{len(ids) + 1}"
        alt = eid
        while eid in ids:
            eid += "x"
        ids.add(eid)
        if umbenannt is not None and eid != alt:
            umbenannt[alt] = eid
        sauber.append(dict({"id": eid, "name": str(x.get("name") or "")[:80]}, **schritt_saeubern(x)))
    return sauber


def abweichungen_saeubern(a):
    out = {}
    for k, v in (a.items() if isinstance(a, dict) else []):
        if k not in ABWEICHBAR:
            continue
        if k in ("sonderAfa7b", "pufferImCf"):
            out[k] = bool(v)
        elif k == "bewertung":
            if v in ("wert", "faktor"):
                out[k] = v
        elif k in AUTO_FELDER and v in (None, ""):
            out[k] = None
        elif zahl(v) is not None:
            out[k] = zahl(v)
    return out


def szenarien_saeubern(liste):
    """Szenarien: name, kaufpreis (verhandelter Preis, 0 = wie eingegeben), ereignisse (ids aus der Ereignisliste), abweichungen
    ({Feld: Wert}, gilt nur in diesem Szenario), schritte (eigene Ereignisse, alte Form). Den Rest prüft rechner.js"""
    sauber = []
    for sz in (liste or [])[:20]:
        if not isinstance(sz, dict):
            continue
        sauber.append({"name": str(sz.get("name") or f"Szenario {len(sauber) + 1}")[:80],
                       "kaufpreis": max(0, zahl(sz.get("kaufpreis")) or 0),
                       "ereignisse": [str(i)[:20] for i in (sz.get("ereignisse") or []) if isinstance(i, (str, int))][:60],
                       "abweichungen": abweichungen_saeubern(sz.get("abweichungen")),
                       "schritte": [schritt_saeubern(x) for x in (sz.get("schritte") or [])[:40] if isinstance(x, dict)]})
    return sauber


def investitionen_saeubern(liste):
    """Maßnahmen (art massnahme) und Nachbeleihungen (art darlehen), siehe felder_beschreibung"""
    sauber = []
    for x in (liste or [])[:60]:
        if not isinstance(x, dict):
            continue
        inv = {}
        for k, typ in INVEST_FELDER.items():
            if k in x and x[k] not in (None, ""):
                v = typ_wert(typ, x[k])
                if v is not None:
                    inv[k] = v
        inv["art"] = "darlehen" if inv.get("art") == "darlehen" else "massnahme"
        sauber.append(inv)
    return sauber


def dd_eigene_saeubern(liste):
    return [{"titel": str(x.get("titel") or "")[:200], "s": x.get("s") if x.get("s") in ("offen", "ok", "problem", "entfaellt") else "offen",
             "n": str(x.get("n") or "")[:500]} for x in (liste or [])[:60] if isinstance(x, dict) and str(x.get("titel") or "").strip()]


def renovierungen_saeubern(liste):
    sauber = []
    for x in (liste or [])[:100]:
        if not isinstance(x, dict) or not str(x.get("gewerk") or "").strip():
            continue
        g = str(x["gewerk"]).strip()[:80]
        g = next((n for n in GEWERKE if n.lower() == g.lower() or n.lower().startswith(g.lower())), g)   # „Heizung“ -> Liste
        jahr = zahl(x.get("jahr"))
        sauber.append({"gewerk": g, "jahr": int(jahr) if jahr and 1800 < jahr < 2200 else None,
                       "umfang": x.get("umfang") if x.get("umfang") in ("komplett", "teilweise", "reparatur") else "komplett",
                       "was": str(x.get("was") or "")[:200], "kosten": max(0, zahl(x.get("kosten")) or 0)})
    return sauber


def dd_saeubern(dd):
    sauber = {}
    for k, v in (dd or {}).items() if isinstance(dd, dict) else []:
        if k in DD_PUNKTE and isinstance(v, dict):
            sauber[k] = {"s": v.get("s") if v.get("s") in ("offen", "ok", "problem", "entfaellt") else "offen", "n": str(v.get("n") or "")[:500]}
    return sauber


def bild_oder_leer(daten, grenze=MAX_PORTRAET):
    daten = str(daten or "")
    return daten if re.match(r"^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$", daten) and len(daten) < grenze * 1.4 else ""


def kaeufer_saeubern(liste):
    """Käufer im Profil: Person, GbR oder Firma, für Exposé und Auswertung"""
    sauber, ids = [], set()
    for k in (liste or [])[:30]:
        if not isinstance(k, dict) or not str(k.get("name") or "").strip():
            continue
        kid = str(k.get("id") or "") if ID_RE.match(str(k.get("id") or "")) else uuid.uuid4().hex[:8]
        while kid in ids:
            kid = uuid.uuid4().hex[:8]
        ids.add(kid)
        sauber.append({"id": kid, "art": k.get("art") if k.get("art") in KAEUFER_ARTEN else "person",
                       **{f: str(k.get(f) or "")[:300] for f in ("name", "anschrift", "kontakt", "register", "vertretung")},
                       "vorstellung": str(k.get("vorstellung") or "")[:3000], "logo": bild_oder_leer(k.get("logo")),
                       "gesellschafter": [{"name": str(g.get("name") or "")[:120], "anteil": zahl(g.get("anteil")) or 0, "vita": str(g.get("vita") or "")[:1500],
                                           "rolle": str(g.get("rolle") or "")[:60], "foto": bild_oder_leer(g.get("foto"))}
                                          for g in (k.get("gesellschafter") or [])[:20] if isinstance(g, dict) and str(g.get("name") or "").strip()]})
    return sauber


def mcp_werkzeug(email, name, args):
    def text(t):
        return {"content": [{"type": "text", "text": t if isinstance(t, str) else json.dumps(t, ensure_ascii=False, indent=1)}]}

    if name == "felder_beschreibung":
        return text("Felder (in \"felder\"):\n" + felder_text(True).replace('  "einheiten"', '  (nicht in felder) "einheiten"') +
                    "\n\nMieterliste (\"einheiten\", je Einheit): name, art (wohnung|gewerbe|stellplatz), flaeche (m²), miete "
                    "(Nettokalt €/Monat), leer (true/false), vermietetAb (JJJJ-MM, bei Leerstand), seit (JJJJ-MM, letzte "
                    "Erhöhung oder Einzug), mieteVorher (€/Monat vor der letzten Erhöhung), vertrag (normal|index|staffel|fest), "
                    "satz (Index % p. a. bzw. Staffel €/Jahr), vergleichsmiete (€/m² laut Mietspiegel)\n\n"
                    "Renovierungsaufstellung (\"renovierungen\", je Arbeit): gewerk (möglichst einer von: " + ", ".join(GEWERKE) +
                    "), jahr, umfang (komplett|teilweise|reparatur, nur komplett setzt die Lebensdauer neu an), was (kurz, mit Quelle), kosten (€)\n\n"
                    "Due Diligence (\"dd\"): {Schlüssel: {\"s\": offen|ok|problem|entfaellt, \"n\": Notiz mit Quelle}}. Schlüssel: " +
                    ", ".join(f"{k} ({v})" for k, v in DD_PUNKTE.items()) +
                    "\nEigene Prüfpunkte (\"ddEigene\"): [{titel, s, n}]\n\n"
                    "Ereignisse (\"ereignisse\" ersetzt, \"ereignisse_neu\" hängt an; eine Liste je Objekt, wirken nur in Szenarien, die sie "
                    "auswählen): je Ereignis {id (kurz, z. B. ev1), name (z. B. 'Auszug WE 3'), jahr (Kalenderjahr), abMonat (1–12), art erhoehung "
                    "(prozent auf die laufende Miete) oder neuvermietung (leerMonate, renovierung € aus eigenem Geld, neueMiete €/Monat fürs ganze "
                    "Objekt bzw. die Einheit, 0 = Vergleichsmiete, modernisiert true/false, renoSteuer erhaltung|herstellung|denkmal), wert "
                    "(Objektwert danach €, 0 = unverändert), einheit (id aus der Mieterliste, leer = alle)}\n\n"
                    "Szenarien (\"szenarien\" ersetzt, \"szenarien_neu\" hängt an, \"aktiv\" = Index für die Hauptrechnung, -1 = wie gehabt "
                    "ohne Ereignisse): je Szenario {name, kaufpreis (verhandelter Preis in €, 0 = wie eingegeben: senkt Nebenkosten, Darlehen und "
                    "AfA, Marktwert und Verkaufspreis bleiben beim eingegebenen Kaufpreis), ereignisse: [ids aus der Ereignisliste], abweichungen: "
                    "{Feld: Wert} (gilt nur in diesem Szenario, erlaubt sind die Zahlenfelder außer kaufpreis, dazu sonderAfa7b, pufferImCf, "
                    "bewertung; Beispiel Verkäuferdarlehen ohne Eigenkapital: {eigenkapital: 0, d3Anteil: 20, d3Zins: 3, d3Tilgung: 0})}. "
                    "Renovierungen beim Kauf (Feld renovierung) und in Ereignissen zahlt der Käufer immer aus eigenem Geld, auch bei eigenkapital 0. "
                    "Alte Form: schritte: [Ereignis] direkt im Szenario geht weiter, die Oberfläche übernimmt sie in die Ereignisliste.\n\n"
                    "Investitionen (\"investitionen\" ersetzt, \"investitionen_neu\" hängt an): Maßnahme {art: massnahme, name, jahr, betrag €, "
                    "steuer erhaltung|herstellung|denkmal, verteilen 1–5 Jahre (§82b), zahlung eigen|ruecklage, umlage true/false (§559)} oder "
                    "Nachbeleihung {art: darlehen, name, jahr, betrag €, zins %, tilgung %, absetzbar true/false}")
    if name == "objekte_auflisten":
        return text([{"id": o["id"], "name": o["name"], "ort": o["eingaben"].get("ort", ""), "kaufpreis": o["eingaben"].get("kaufpreis"),
                      "geaendert": time.strftime("%Y-%m-%d %H:%M", time.localtime(o.get("geaendert", 0)))} for o in objekte_von(email)])
    if name == "objekt_lesen":
        o = next((o for o in objekte_von(email) if o["id"] == str(args.get("id"))), None)
        return text(o["eingaben"]) if o else {"isError": True, **text("Objekt nicht gefunden")}
    if name in ("objekt_anlegen", "objekt_aendern"):
        with sperre:   # wie der PUT: sonst schreibt Claude auf einem Stand, den der Browser gerade überholt hat
            felder = felder_saeubern(args.get("felder"))
            if name == "objekt_anlegen":
                heute = [o for o in objekte_von(email) if o.get("von") == "claude" and time.time() - o.get("erstellt", 0) < 86400]
                if len(heute) >= 30:
                    return {"isError": True, **text("Heute wurden schon 30 Objekte angelegt, morgen wieder.")}
                oid = uuid.uuid4().hex[:13]
                eingaben = dict(felder, notiz=str(args.get("notiz") or "")[:8000])
                eingaben.setdefault("name", "Neues Objekt")
            else:
                alt = next((o for o in objekte_von(email) if o["id"] == str(args.get("id"))), None)
                if not alt:
                    return {"isError": True, **text("Objekt nicht gefunden")}
                oid, eingaben = alt["id"], dict(alt["eingaben"], **felder)
                if args.get("notiz_anhaengen"):
                    eingaben["notiz"] = (eingaben.get("notiz", "") + "\n\n" + str(args["notiz_anhaengen"])[:8000]).strip()
            if args.get("einheiten"):
                eingaben["einheiten"] = einheiten_saeubern(args["einheiten"])
            if args.get("renovierungen") is not None and isinstance(args.get("renovierungen"), list):
                eingaben["renovierungen"] = renovierungen_saeubern(args["renovierungen"])
            if args.get("dd"):
                eingaben["dd"] = dict(eingaben.get("dd") or {}, **dd_saeubern(args["dd"]))
            if isinstance(args.get("ereignisse"), list):
                eingaben["ereignisse"] = ereignisse_saeubern(args["ereignisse"])
            if isinstance(args.get("ereignisse_neu"), list):
                da, umbenannt = list(eingaben.get("ereignisse") or []), {}
                eingaben["ereignisse"] = da + ereignisse_saeubern(args["ereignisse_neu"], {str(x.get("id")) for x in da if isinstance(x, dict)}, umbenannt)
                for liste in ("szenarien", "szenarien_neu"):     # Szenarien aus diesem Aufruf auf die neuen ids umstellen
                    for sz in args.get(liste) or []:
                        if isinstance(sz, dict) and isinstance(sz.get("ereignisse"), list):
                            sz["ereignisse"] = [umbenannt.get(str(i), i) for i in sz["ereignisse"]]
            for liste, saeubern in (("szenarien", szenarien_saeubern), ("investitionen", investitionen_saeubern), ("ddEigene", dd_eigene_saeubern)):
                if isinstance(args.get(liste), list):
                    eingaben[liste] = saeubern(args[liste])
                if isinstance(args.get(liste + "_neu"), list):
                    eingaben[liste] = list(eingaben.get(liste) or []) + saeubern(args[liste + "_neu"])
            if isinstance(args.get("aktiv"), (int, float)) and not isinstance(args.get("aktiv"), bool):
                eingaben["szenario"] = int(args["aktiv"])
            if isinstance(eingaben.get("szenario"), (int, float)) and not -1 <= eingaben["szenario"] < len(eingaben.get("szenarien") or []):
                eingaben["szenario"] = -1
            pruefen = [str(k) for k in (args.get("pruefen") or []) if isinstance(k, str)][:40]
            if pruefen or name == "objekt_anlegen":
                eingaben["pruefen"] = pruefen
            eingaben["quelle"] = "claude"
            obj = objekt_speichern(email, oid, eingaben.get("name"), eingaben, von="claude")
            if name == "objekt_anlegen":
                obj["erstellt"] = int(time.time())
                schreiben(ordner(email) / "objekte" / f"{oid}.json", obj)
        LISTEN = ("einheiten", "renovierungen", "dd", "ereignisse", "ereignisse_neu", "szenarien", "szenarien_neu", "investitionen", "investitionen_neu", "ddEigene", "ddEigene_neu", "aktiv")
        uebernommen = sorted(set(felder) | {k for k in LISTEN if args.get(k) is not None})
        verworfen = sorted(set((args.get("felder") or {})) - set(felder) - set(LISTEN))
        return text({"id": oid, "adresse": f"{OEFFENTLICH}/#objekt={oid}", "uebernommen": uebernommen,
                     "verworfen": verworfen, "einheiten": len(eingaben.get("einheiten") or []),
                     "ereignisse": [x["id"] for x in eingaben.get("ereignisse") or [] if isinstance(x, dict)]})
    return {"isError": True, **text(f"Unbekanntes Werkzeug {name}")}


def mcp(email, nachricht):
    """Eine JSON-RPC-Nachricht -> Antwort-Dict oder None (Benachrichtigung)"""
    mid, methode, params = nachricht.get("id"), nachricht.get("method", ""), nachricht.get("params") or {}
    if mid is None:
        return None

    def ok(ergebnis):
        return {"jsonrpc": "2.0", "id": mid, "result": ergebnis}

    if methode == "initialize":
        version = params.get("protocolVersion")
        return ok({"protocolVersion": version if version in MCP_VERSIONEN else MCP_VERSIONEN[0],
                   "capabilities": {"tools": {}, "prompts": {}}, "serverInfo": {"name": "immokalk", "version": "1.0"},
                   "instructions": MCP_ANLEITUNG})
    if methode == "ping":
        return ok({})
    if methode == "tools/list":
        return ok({"tools": TOOLS})
    if methode == "prompts/list":
        return ok({"prompts": PROMPTS})
    if methode == "prompts/get":
        return ok({"description": PROMPTS[0]["description"], "messages": [{"role": "user", "content": {"type": "text", "text":
                   "Lies die angehängten Unterlagen (Exposé oder Datenraum) und leg das Objekt in Immokalk an. " + MCP_ANLEITUNG}}]})
    if methode == "tools/call":
        try:
            return ok(mcp_werkzeug(email, params.get("name"), params.get("arguments") or {}))
        except Exception as e:  # noqa: BLE001
            return ok({"isError": True, "content": [{"type": "text", "text": f"Fehler: {e}"}]})
    return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": f"Unbekannte Methode {methode}"}}


# ---------- Chat mit dem Server-Claude ----------
CHAT_DIR = EXPOSE_DIR / "chat"
CHAT_JOBS = {}   # job -> {ich, besitzer, vorher, t, erledigt}
CHAT_SYSTEM = f"""Du bist der Assistent im Immo-Rechner „Immokalk“ ({OEFFENTLICH}), ein Renditerechner für Kapitalanlage-Immobilien
(Rechtsstand 2026). Du sprichst Deutsch, locker und knapp, ohne Floskeln. Antworten in einfachem Markdown (fett, Listen, Links).

Werkzeuge:
- MCP „immokalk“: Objekte des Nutzers auflisten, lesen, anlegen, ändern. Du kannst ALLES ändern: alle Felder (felder_beschreibung),
  Mieterliste, Ereignisse und Szenarien (Ereignis-Auswahl, eigener Kaufpreis, Abweichungen wie Verkäuferdarlehen ohne EK, „aktiv“ macht eins zur Hauptrechnung), Investitionen und Nachbeleihungen,
  Renovierungsaufstellung, Due Diligence und eigene Prüfpunkte. Gerechnet wird im Browser, du trägst nur Eingaben ein. Ergebnisse wie IRR,
  Cashflow und Faktor stehen im Kontext der Nachricht, wenn ein Objekt geöffnet ist.
- Angehängte Dateien liegen im Arbeitsordner (Read). Excel und Word sind schon als .txt daneben umgewandelt.
- Links: WebFetch, Recherche: WebSearch. ImmobilienScout24 nie abrufen, dort um PDF oder Text bitten.

Regeln: Nichts erfinden. Unsichere Werte trotzdem eintragen, aber in "pruefen" nennen. Bevor du ein bestehendes Objekt änderst, das
du nicht gerade selbst angelegt hast, kurz sagen, was du ändern willst, außer der Nutzer hat es ausdrücklich verlangt. Nach jeder
Änderung sagen, welche Felder du geändert hast. Beim Anlegen den Link aus dem Ergebnis nennen. Renovierung direkt nach dem Kauf
zahlt der Käufer aus Eigenkapital. Standardfinanzierung ohne Angebot: 4,5 % Zins, 1,5 % Tilgung.
Finanzierungsexposé (Seiten im Präsentationsstil): Die Texte (exposeObjekt, exposeLage, exposeZitat + exposeZitatQuelle, exposeMikro,
exposeErreichbar, exposeEntwicklung, exposeZustand, exposeVermietung, exposeMarktmiete mit Link je Quelle, exposeKonditionen, exposeAngebot, exposeMarktwert)
schreibst du auf Wunsch per objekt_aendern, Lage und Marktmieten vorher per WebSearch recherchieren und die Quellen nennen. Sachlich, ohne Werbesprache.
Bewerte ehrlich und streng: Ein Objekt ist nur gut, wenn es nach Steuern einen ETF schlägt und nicht nur von der Wertsteigerung lebt.
Steuer- und Rechtsfragen: allgemein erklären, bei Einzelfällen auf Steuerberater oder Anwalt verweisen."""


def chat_lesen(email):
    return lesen(ordner(email) / "chat.json", {}) or {"sitzung": str(uuid.uuid4()), "nachrichten": []}


def chat_schreiben(email, chat):
    chat["nachrichten"] = chat["nachrichten"][-200:]
    schreiben(ordner(email) / "chat.json", chat)


def stand_objekte(email):
    return {f.stem: f.stat().st_mtime for f in (ordner(email) / "objekte").glob("*.json")}


def chat_aufraeumen():
    """Upload-Ordner von Chats, die länger als 14 Tage ruhen, wegräumen (die Originale hat der Nutzer)"""
    grenze = time.time() - 14 * 86400
    for d in CHAT_DIR.glob("*"):
        if d.is_dir() and d.stat().st_mtime < grenze:
            shutil.rmtree(d, ignore_errors=True)
    for j in [j for j, v in CHAT_JOBS.items() if v["t"] < time.time() - 6 * 3600]:
        del CHAT_JOBS[j]


def dateiname_sicher(name, vorhanden):
    name = re.sub(r"[^\w.\- äöüÄÖÜß()]", "_", Path(name).name).strip(" .")[:100] or "datei"
    stamm, endung, i = Path(name).stem, Path(name).suffix, 2
    while name in vorhanden:
        name, i = f"{stamm}-{i}{endung}", i + 1
    vorhanden.add(name)
    return name


def kontext_text(k):
    if not isinstance(k, dict) or not k.get("id"):
        return "Gerade ist kein Objekt geöffnet."
    teile = [f"Geöffnet: „{str(k.get('name', ''))[:120]}“ (id {str(k['id'])[:20]})"]
    for key, wert in (k.get("zahlen") or {}).items():
        if isinstance(wert, (int, float, str)):
            teile.append(f"{str(key)[:40]}: {str(wert)[:60]}")
    return "; ".join(teile[:40])


def chat_frage(ich, besitzer, daten):
    text = str(daten.get("text") or "").strip()[:20000]
    roh = [(Path(d.get("dateiname") or "datei").name, base64.b64decode(d["datei"])) for d in (daten.get("dateien") or [])[:40]]
    if sum(len(r) for _, r in roh) > MAX_DATENRAUM:
        raise ValueError("Zusammen höchstens 60 MB")
    if not text and not roh:
        raise ValueError("Leere Nachricht")
    chat_aufraeumen()
    chat = chat_lesen(ich["email"])
    sitzung = chat["sitzung"]
    ziel = CHAT_DIR / sitzung
    ziel.mkdir(parents=True, exist_ok=True)
    vorhanden, neu = {f.name for f in ziel.iterdir()}, []
    lesbar, texte = datenraum_zerlegen(roh)
    for name, inhalt in lesbar:
        n = dateiname_sicher(name, vorhanden)
        (ziel / n).write_bytes(inhalt)
        neu.append(n)
    for name, inhalt in texte:
        n = dateiname_sicher(name + ("" if name.lower().endswith((".txt", ".csv", ".md")) else ".txt"), vorhanden)
        (ziel / n).write_text(inhalt, encoding="utf-8")
        neu.append(n)
    uebergangen = [n for n, _ in roh if Path(n).suffix.lower() not in LESBAR | TEXT | {".xlsx", ".xlsm", ".docx", ".zip"}]
    prompt = f"[Kontext: {kontext_text(daten.get('kontext'))}]"
    if besitzer != ich["email"]:
        prompt += f"\n[Du arbeitest gerade mit den Objekten von {besitzer} (Admin-Ansicht).]"
    if neu:
        prompt += "\n[Neue Dateien im Arbeitsordner: " + ", ".join(neu) + "]"
    if uebergangen:
        prompt += "\n[Nicht lesbar und übergangen: " + ", ".join(uebergangen) + "]"
    prompt += "\n\n" + (text or "Schau dir die angehängten Unterlagen an.")
    vorgeschichte = ""
    if chat["nachrichten"]:   # nur falls Claude die Sitzung nicht mehr kennt (Neustart, Kontowechsel)
        vorgeschichte = "Bisheriger Verlauf dieses Chats (zur Erinnerung):\n" + "\n".join(
            f"{'Nutzer' if m['rolle'] == 'ich' else 'Du'}: {m['text'][:1500]}" for m in chat["nachrichten"][-20:])
    chat["nachrichten"].append({"rolle": "ich", "text": text, "dateien": [n for n, _ in roh], "t": int(time.time())})
    chat_schreiben(ich["email"], chat)
    vorher = stand_objekte(besitzer)
    if CHAT_ATTRAPPE:
        job = "attrappe-" + secrets.token_hex(6)
        CHAT_JOBS[job] = {"ich": ich["email"], "besitzer": besitzer, "vorher": vorher, "t": time.time(), "erledigt": False,
                          "attrappe": {"ereignisse": [{"name": "Read", "info": n} for n in neu] + [{"name": "mcp__immokalk__objekte_auflisten", "info": ""}],
                                       "antwort": f"**Attrappe** (lokale Vorschau ohne Claude).\n\n- Text: {text[:200]}\n- Dateien: {', '.join(neu) or 'keine'}\n"
                                                  f"- Kontext: {kontext_text(daten.get('kontext'))[:300]}", "fertig_ab": time.time() + 2}}
        return job
    anfrage = {"sitzung": sitzung, "prompt": prompt, "vorgeschichte": vorgeschichte, "cwd": f"{EXPOSE_DIR_CLAUDE}/chat/{sitzung}",
               "mcp": {"immokalk": {"type": "http", "url": f"{INTERN_URL}/api/mcp/{chat_token(besitzer)}"}},
               "erlaubt": ["mcp__immokalk", "WebFetch", "WebSearch"],
               "verboten": ["WebFetch(domain:immobilienscout24.de)", "WebFetch(domain:www.immobilienscout24.de)"],
               "system": CHAT_SYSTEM, "timeout": 900, "max_turns": 40}
    req = urllib.request.Request(CLAUDE_URL + "/sitzung/frage", data=json.dumps(anfrage).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=15) as r:
        job = json.loads(r.read())["job"]
    CHAT_JOBS[job] = {"ich": ich["email"], "besitzer": besitzer, "vorher": vorher, "t": time.time(), "erledigt": False}
    return job


def chat_job(ich, job_id, ab):
    info = CHAT_JOBS.get(job_id)
    if not info or info["ich"] != ich["email"]:
        return None
    if "attrappe" in info:
        a = info["attrappe"]
        fertig = time.time() > a["fertig_ab"]
        st = {"ereignisse": a["ereignisse"][ab:], "anzahl": len(a["ereignisse"]), "fertig": fertig, "ok": True, "antwort": a["antwort"] if fertig else None}
    else:
        with urllib.request.urlopen(f"{CLAUDE_URL}/sitzung/job?id={urllib.parse.quote(job_id)}&ab={ab}", timeout=15) as r:
            st = json.loads(r.read())
    if st.get("fertig"):
        nachher = stand_objekte(info["besitzer"])
        st["geaendert"] = sorted(k for k, t in nachher.items() if info["vorher"].get(k) != t)
        st["neu"] = sorted(set(nachher) - set(info["vorher"]))
        if not info["erledigt"]:
            info["erledigt"] = True
            with sperre:
                chat = chat_lesen(ich["email"])
                chat["nachrichten"].append({"rolle": "claude", "text": st.get("antwort") or "", "ok": bool(st.get("ok")),
                                            "geaendert": st["geaendert"], "t": int(time.time())})
                chat_schreiben(ich["email"], chat)
    return st


# ---------- PDF über Gotenberg ----------
def html_zu_pdf(html):
    """Fertiges HTML-Dokument (Seitengröße per @page) -> PDF-Bytes. Wartet, bis die Schriften geladen sind"""
    grenze = "----immokalk" + secrets.token_hex(8)
    felder = {"preferCssPageSize": "true", "printBackground": "true", "emulatedMediaType": "print",
              "waitForExpression": "document.fonts.status === 'loaded'", "skipNetworkIdleEvent": "false"}
    nl = chr(13) + chr(10)
    teile = [f'--{grenze}{nl}Content-Disposition: form-data; name="{k}"{nl}{nl}{v}{nl}'.encode() for k, v in felder.items()]
    teile.append(f'--{grenze}{nl}Content-Disposition: form-data; name="files"; filename="index.html"{nl}Content-Type: text/html{nl}{nl}'.encode()
                 + html.encode("utf-8") + nl.encode())
    teile.append(f"--{grenze}--{nl}".encode())
    req = urllib.request.Request(GOTENBERG_URL + "/forms/chromium/convert/html", data=b"".join(teile),
                                 headers={"Content-Type": f"multipart/form-data; boundary={grenze}"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


# ---------- HTTP ----------
class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(STATIC), **kw)

    def log_message(self, fmt, *args):
        if "/api/" in (self.path or ""):
            pfad = re.sub(r"/(api/mcp|teilen/api)/[^\s?\"]+", lambda m: f"/{m.group(1)}/…", fmt % args)   # Tokens nicht ins Log
            print(f"{self.address_string()} - {pfad}", flush=True)

    def end_headers(self):
        if getattr(self, "teilen", False):
            self.send_header("X-Robots-Tag", "noindex, nofollow")
            self.send_header("Referrer-Policy", "no-referrer")
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-cache")
        else:
            self.send_header("X-Immokalk-Stand", app_stand())
        super().end_headers()

    def antwort(self, code, daten):
        roh = json.dumps(daten, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(roh)))
        self.end_headers()
        self.wfile.write(roh)

    def body(self, grenze=MAX_UPLOAD * 1.4):
        n = int(self.headers.get("Content-Length") or 0)
        if n > grenze:
            raise ValueError("Zu groß (höchstens 25 MB pro Datei, 60 MB zusammen)")
        return json.loads(self.rfile.read(n) or b"{}")

    @property
    def url(self):
        return urllib.parse.urlparse(self.path)

    def objekt_id(self):
        oid = self.url.path.rsplit("/", 1)[-1]
        if not ID_RE.match(oid):
            raise ValueError("ungültige ID")
        return oid

    def anmelden(self):
        """(ich, besitzer-email) oder None, wenn schon geantwortet wurde. ?nutzer= nur für Admins"""
        ich = wer(self.headers)
        if not ich:
            self.antwort(401, {"ok": False, "fehler": "Nicht angemeldet. Bitte über " + OEFFENTLICH + " öffnen."})
            return None
        fremd = (dict(urllib.parse.parse_qsl(self.url.query)).get("nutzer") or "").lower()
        if fremd and fremd != ich["email"]:
            if not ich["admin"]:
                self.antwort(403, {"ok": False, "fehler": "Nur Admins sehen fremde Objekte"})
                return None
            return ich, fremd
        return ich, ich["email"]

    # Öffentlich (ohne Anmeldung): /teilen/<token> = die Oberfläche, /teilen/app.css usw. = ihre Dateien (relative Pfade in
    # index.html), /teilen/api/<token> = das Objekt ohne private Felder
    def teilen_get(self, rest):
        self.teilen = True
        if rest.startswith("api/"):
            obj = freigabe_objekt(rest[4:])
            return self.antwort(200, obj) if obj else self.antwort(404, {"ok": False, "fehler": "Dieser Link gilt nicht (mehr). Frag nach einem neuen."})
        if TEILEN_RE.match(rest):
            self.path = "/index.html"
        elif re.match(r"^[\w-]+\.(css|js)$", rest) and (STATIC / rest).is_file():
            self.path = "/" + rest
        else:
            return self.antwort(404, {"ok": False})
        return super().do_GET()

    # --- GET ---
    def do_GET(self):
        pfad = self.url.path
        if pfad == "/api/health":
            ok = False
            try:
                with urllib.request.urlopen(CLAUDE_URL + "/health", timeout=3) as r:
                    ok = bool(json.loads(r.read()).get("angemeldet"))
            except Exception:  # noqa: BLE001
                pass
            return self.antwort(200, {"ok": True, "claude": ok})
        if pfad.startswith("/api/mcp/"):
            return self.antwort(405, {"fehler": "MCP nur per POST"})
        if pfad.startswith("/teilen/"):
            return self.teilen_get(pfad[len("/teilen/"):])
        if not pfad.startswith("/api/"):
            return super().do_GET()
        a = self.anmelden()
        if not a:
            return
        ich, besitzer = a
        if pfad == "/api/ich":
            p = profil_von(besitzer, ich["name"] if besitzer == ich["email"] else None)
            antwort = {"email": ich["email"], "name": ich["name"], "admin": ich["admin"], "ansicht": besitzer,
                       "profil": {"name": p.get("name") or besitzer, "steuer": p.get("steuer", {}),
                                  "claude": p.get("claude"), "kaeufer": p.get("kaeufer", [])}, "serverClaude": ich["admin"],
                       "mcpUrl": f"{OEFFENTLICH}/api/mcp/"}
            if ich["admin"]:
                antwort["nutzer"] = alle_nutzer()
            return self.antwort(200, antwort)
        if pfad == "/api/objekte":
            return self.antwort(200, objekte_von(besitzer))
        if pfad.startswith("/api/freigabe/"):
            try:
                t = freigabe_von(besitzer, self.objekt_id())
            except ValueError as err:
                return self.antwort(400, {"ok": False, "fehler": str(err)})
            return self.antwort(200, {"ok": True, "token": t, "url": f"{OEFFENTLICH}/teilen/{t}" if t else None})
        if pfad.startswith("/api/bilder/"):
            try:
                oid = self.objekt_id()
            except ValueError as err:
                return self.antwort(400, {"ok": False, "fehler": str(err)})
            return self.antwort(200, lesen(ordner(besitzer) / "bilder" / f"{oid}.json", {"bilder": []}))
        if pfad.startswith("/api/chat"):
            if not ich["admin"]:
                return self.antwort(403, {"ok": False, "fehler": "Der Chat läuft über den Server-Claude, nur für Admins"})
            if pfad == "/api/chat":
                chat = chat_lesen(ich["email"])
                laeuft = next((j for j, v in CHAT_JOBS.items() if v["ich"] == ich["email"] and not v["erledigt"]), None)
                return self.antwort(200, dict(chat, job=laeuft))
            if pfad == "/api/chat/job":
                q = dict(urllib.parse.parse_qsl(self.url.query))
                try:
                    st = chat_job(ich, q.get("id", ""), int(q.get("ab", "0") or 0))
                except Exception as err:  # noqa: BLE001
                    return self.antwort(502, {"ok": False, "fehler": f"Claude nicht erreichbar: {err}"})
                return self.antwort(200, st) if st else self.antwort(404, {"ok": False, "fehler": "unbekannter Job"})
        return self.antwort(404, {"ok": False})

    # --- PUT ---
    def do_PUT(self):
        a = self.anmelden()
        if not a:
            return
        ich, besitzer = a
        try:
            pfad = self.url.path
            if pfad == "/api/profil":
                daten = self.body()
                steuer = {k: v for k, v in (daten.get("steuer") or {}).items() if k in STEUER}
                with sperre:
                    p = profil_von(besitzer)
                    p["steuer"] = dict(p.get("steuer", {}), **steuer)
                    if isinstance(daten.get("kaeufer"), list):
                        p["kaeufer"] = kaeufer_saeubern(daten["kaeufer"])
                    schreiben(ordner(besitzer) / "profil.json", p)
                    for o in objekte_von(besitzer):   # gilt für alle Objekte, behält geaendert und version
                        obj = dict(o, eingaben=dict(o["eingaben"], **p["steuer"]))
                        schreiben(ordner(besitzer) / "objekte" / f"{o['id']}.json", obj)
                return self.antwort(200, {"ok": True, "steuer": p["steuer"], "kaeufer": p.get("kaeufer", [])})
            if pfad.startswith("/api/bilder/"):
                oid, bilder = self.objekt_id(), []
                for b in (self.body(grenze=30 * 1024 * 1024).get("bilder") or [])[:12]:
                    daten = str((b or {}).get("daten") or "")
                    if re.match(r"^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$", daten) and len(daten) < MAX_BILD * 1.4:
                        bilder.append({"id": str(b.get("id") or uuid.uuid4().hex[:8])[:20], "titel": str(b.get("titel") or "")[:120], "daten": daten,
                                       "kategorie": b.get("kategorie") if b.get("kategorie") in BILD_ARTEN else "galerie"})
                schreiben(ordner(besitzer) / "bilder" / f"{oid}.json", {"bilder": bilder})
                return self.antwort(200, {"ok": True, "anzahl": len(bilder)})
            if not pfad.startswith("/api/objekte/"):
                return self.antwort(404, {"ok": False})
            oid, daten = self.objekt_id(), self.body()
            basis, schreiber = daten.get("basis"), str(daten.get("schreiber") or "")[:40]
            with sperre:   # Prüfen und Schreiben am Stück, sonst rutscht ein zweiter PUT dazwischen
                alt = lesen(ordner(besitzer) / "objekte" / f"{oid}.json", {})
                if daten.get("app") != app_stand():
                    # Tab mit alter Oberfläche: nicht schreiben. 409 mit dem Serverstand, damit auch ältere Tabs (kennen „veraltet“ nicht)
                    # in ihre Rückfrage laufen und nichts still überschreiben
                    return self.antwort(409, {"ok": False, "veraltet": True, "objekt": alt or None,
                                              "fehler": "Immokalk wurde aktualisiert. Bitte die Seite neu laden, dann wird gespeichert."})
                if (basis is not None and alt and alt.get("version", alt.get("geaendert")) != basis
                        and not (schreiber and alt.get("schreiber") == schreiber)):
                    return self.antwort(409, {"ok": False, "fehler": "Inzwischen woanders geändert", "objekt": alt})
                obj = objekt_speichern(besitzer, oid, daten.get("name"), daten.get("eingaben") or {},
                                       von=None if besitzer == ich["email"] else f"admin:{ich['email']}", schreiber=schreiber)
                if alt.get("erstellt"):
                    obj["erstellt"] = alt["erstellt"]
                    schreiben(ordner(besitzer) / "objekte" / f"{oid}.json", obj)
            return self.antwort(200, {"ok": True, "objekt": obj})
        except ValueError as err:
            return self.antwort(400, {"ok": False, "fehler": str(err)})

    # --- DELETE ---
    def do_DELETE(self):
        a = self.anmelden()
        if not a:
            return
        ich, besitzer = a
        if self.url.path == "/api/claude/token":
            token_weg(ich["email"])
            return self.antwort(200, {"ok": True})
        if self.url.path.startswith("/api/freigabe/"):
            try:
                freigabe_widerrufen(besitzer, self.objekt_id())
            except ValueError as err:
                return self.antwort(400, {"ok": False, "fehler": str(err)})
            return self.antwort(200, {"ok": True})
        if self.url.path == "/api/chat":
            alt = ordner(ich["email"]) / "chat.json"
            if alt.exists():
                (ordner(ich["email"]) / "chat-archiv").mkdir(exist_ok=True)
                shutil.move(str(alt), str(ordner(ich["email"]) / "chat-archiv" / f"chat-{int(time.time())}.json"))
            return self.antwort(200, dict(chat_lesen(ich["email"]), job=None))
        try:
            oid = self.objekt_id()
        except ValueError as err:
            return self.antwort(400, {"ok": False, "fehler": str(err)})
        quelle = ordner(besitzer) / "objekte" / f"{oid}.json"
        if quelle.exists():
            korb = ordner(besitzer) / "papierkorb"
            korb.mkdir(parents=True, exist_ok=True)
            shutil.move(str(quelle), str(korb / f"{oid}-{int(time.time())}.json"))
        return self.antwort(200, {"ok": True})

    # --- POST ---
    def do_POST(self):
        pfad = self.url.path
        if pfad.startswith("/api/mcp/"):
            return self.mcp_post(pfad.rsplit("/", 1)[-1])
        a = self.anmelden()
        if not a:
            return
        ich, besitzer = a
        if pfad.startswith("/api/freigabe/"):
            try:
                oid = self.objekt_id()
            except ValueError as err:
                return self.antwort(400, {"ok": False, "fehler": str(err)})
            if not (ordner(besitzer) / "objekte" / f"{oid}.json").exists():
                return self.antwort(404, {"ok": False, "fehler": "Objekt erst speichern"})
            t = freigabe_anlegen(besitzer, oid, ich["email"])
            return self.antwort(200, {"ok": True, "token": t, "url": f"{OEFFENTLICH}/teilen/{t}"})
        if pfad == "/api/chat":
            if not ich["admin"]:
                return self.antwort(403, {"ok": False, "fehler": "Der Chat läuft über den Server-Claude, nur für Admins"})
            if (self.headers.get("Origin") or OEFFENTLICH) != OEFFENTLICH and not DEV_NUTZER:
                return self.antwort(403, {"ok": False, "fehler": "falsche Herkunft"})
            try:
                return self.antwort(200, {"ok": True, "job": chat_frage(ich, besitzer, self.body(grenze=MAX_DATENRAUM * 1.4))})
            except (ValueError, KeyError, zipfile.BadZipFile, base64.binascii.Error) as err:
                return self.antwort(400, {"ok": False, "fehler": str(err)})
            except Exception as err:  # noqa: BLE001
                return self.antwort(502, {"ok": False, "fehler": f"Claude nicht erreichbar: {err}"})
        if pfad == "/api/expose-pdf":
            try:
                html = str(self.body(grenze=60 * 1024 * 1024).get("html") or "")
                if not html.startswith("<!doctype html>"):
                    raise ValueError("kein HTML")
                pdf = html_zu_pdf(html)
            except ValueError as err:
                return self.antwort(400, {"ok": False, "fehler": str(err)})
            except Exception as err:  # noqa: BLE001
                return self.antwort(502, {"ok": False, "fehler": f"PDF-Dienst nicht erreichbar: {err}"})
            self.send_response(200)
            self.send_header("Content-Type", "application/pdf")
            self.send_header("Content-Length", str(len(pdf)))
            self.end_headers()
            self.wfile.write(pdf)
            return
        if pfad == "/api/claude/token":
            if (self.headers.get("Origin") or OEFFENTLICH) != OEFFENTLICH and not DEV_NUTZER:
                return self.antwort(403, {"ok": False, "fehler": "falsche Herkunft"})
            token = token_neu(ich["email"])
            return self.antwort(200, {"ok": True, "token": token, "url": f"{OEFFENTLICH}/api/mcp/{token}"})
        if pfad == "/api/expose":
            if not ich["admin"]:
                return self.antwort(403, {"ok": False, "fehler": "Einlesen geht über deinen eigenen Claude (Profil → Claude verbinden)."})
            return self.expose()
        return self.antwort(404, {"ok": False})

    def mcp_post(self, token):
        email = token_email(token)
        if not email:
            return self.antwort(401, {"jsonrpc": "2.0", "id": None, "error": {"code": -32001, "message": "Token ungültig"}})
        try:
            daten = self.body(grenze=2 * 1024 * 1024)
        except ValueError:
            return self.antwort(400, {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "kein JSON"}})
        with sperre:   # für „Verbindung testen“ im Profil
            p = profil_von(email)
            if p.get("claude"):
                p["claude"]["zuletzt"] = int(time.time())
                schreiben(ordner(email) / "profil.json", p)
        if isinstance(daten, list):
            antworten = [x for x in (mcp(email, n) for n in daten if isinstance(n, dict)) if x]
        else:
            antworten = mcp(email, daten) if isinstance(daten, dict) else None
        if not antworten:
            self.send_response(202)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        return self.antwort(200, antworten)

    def expose(self):
        pfade = []
        try:
            daten = self.body(grenze=MAX_DATENRAUM * 1.4)
            dateien = daten.get("dateien") or ([{"datei": daten["datei"], "dateiname": daten.get("dateiname")}] if daten.get("datei") else [])
            roh = [(Path(d.get("dateiname") or "datei.pdf").name, base64.b64decode(d["datei"])) for d in dateien[:40]]
            if sum(len(r) for _, r in roh) > MAX_DATENRAUM:
                raise ValueError("Zusammen höchstens 60 MB")
            lesbar, texte = datenraum_zerlegen(roh)
            if (daten.get("text") or "").strip():
                texte.append(("eingefügter Text", daten["text"][:60000]))
            if not lesbar and not texte:
                raise ValueError("Keine lesbaren Unterlagen (PDF, Bild, Excel, Word, Text oder ZIP)")
            for name, inhalt in lesbar:
                ziel = EXPOSE_DIR / f"{uuid.uuid4().hex}{Path(name).suffix.lower()}"
                ziel.write_bytes(inhalt)
                pfade.append((ziel, name))
            datenraum = len(lesbar) + len(texte) > 1
            prompt = prompt_fuer([f"{EXPOSE_DIR_CLAUDE}/{z.name}  ({n})" for z, n in pfade], texte, datenraum)
            erg = claude_run(prompt, timeout=600 if datenraum else 300, max_turns=6 + 2 * len(pfade))
            if not erg.get("ok"):
                raise RuntimeError("Claude konnte die Unterlagen nicht lesen: " + (erg.get("stderr") or "")[:200])
            j = json_aus(erg.get("ergebnis"))
            erlaubt = dict(FELDER, **(FELDER_MEHR if datenraum else {}))
            felder = {k: v for k, v in (j.get("felder") or {}).items() if k in erlaubt and v not in (None, "")}
            if felder.get("einheiten"):
                felder["einheiten"] = einheiten_saeubern(felder["einheiten"])
            gelesen = [n for _, n in pfade] + [n for n, _ in texte if n != "eingefügter Text"]
            uebergangen = [n for n, _ in roh if n not in gelesen and not n.lower().endswith(".zip")]
            return self.antwort(200, {"ok": True, "felder": felder, "notiz": j.get("notiz") or "", "gelesen": gelesen,
                                      "uebergangen": uebergangen, "kosten_usd": erg.get("kosten_usd")})
        except (ValueError, KeyError, zipfile.BadZipFile) as err:
            return self.antwort(400, {"ok": False, "fehler": str(err)})
        except Exception as err:  # noqa: BLE001
            return self.antwort(502, {"ok": False, "fehler": str(err)})
        finally:
            for z, _ in pfade:
                if z.exists():
                    z.unlink()   # temporäre Upload-Kopien, die Originale hat der Nutzer


if __name__ == "__main__":
    for d in (DATEN / "nutzer", EXPOSE_DIR, EXPOSE_DIR / "chat"):
        d.mkdir(parents=True, exist_ok=True)
    altbestand_umziehen()
    print(f"Immo-Rechner auf Port {PORT}" + (f" (Vorschau als {DEV_NUTZER})" if DEV_NUTZER else ""), flush=True)
    ThreadingHTTPServer(("", PORT), Handler).serve_forever()
