"""Kleine HTTP-Schnittstelle für headless Claude, gedacht für n8n.

  GET  /health   -> {"ok": true, "angemeldet": bool, "konten": [{"konto", "angemeldet", "gesperrt_bis"}]}
  POST /run      -> Auftrag ausführen, Antwort als JSON

Body von /run (nur "prompt" ist Pflicht):
  {"prompt": "...", "allowed_tools": ["Read", "Bash(python x.py:*)"], "max_turns": 8,
   "model": "claude-sonnet-5", "cwd": "/work", "timeout": 600, "denken": true}

"denken": false schaltet das Extended Thinking ab (MAX_THINKING_TOKENS=0). Für kurze Umwandlungen wie die
Spracheingabe von hDo: Haiku braucht damit etwa 5 s statt 20 s und mehr, weil es sonst tausende Denk-Tokens erzeugt.

Mehrere Claude-Konten wie beim Ablage-Agenten (agent.py): Jedes Konto ist ein eigenes CLAUDE_CONFIG_DIR,
Reihenfolge aus KONTEN (durch ";" getrennt). Meldet ein Konto Nutzungslimit oder Anmeldefehler, bekommt es eine
Sperrzeit in STATUS und das nächste wird probiert. Die Sperrzeit steht in der Limit-Meldung, sonst 1 h, bei Anmeldefehler 1 h.
Ein Konto ohne Anmeldung wird ohne Sperre übersprungen, damit es gleich nach /login mitspielt.

Umzugspaket Immokalk: abgespeckt, ohne Clippy (/clippy/*) und Eva (/eva/status) des alten Servers.
/sitzung/* (sitzung.py): Gespräche mit Fortsetzung und eigenem MCP für andere Dienste, zuerst der Chat im Immo-Rechner.

Die claude.ai-Connectoren der Konten (darunter Firmen-Konten) sind auch bei /run aus: --strict-mcp-config mit
leerer Konfiguration und ENABLE_CLAUDEAI_MCP_SERVERS=false.

Der Dienst ist nicht nach außen veröffentlicht, erreichbar nur im Docker-Netz "heimnetz" (http://claude:8080).
Es laufen höchstens MAX_PARALLEL Aufträge gleichzeitig, der Rest wartet.
"""
import json
import os
import re
import subprocess
import sys
import threading
import time
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

PORT = int(os.environ.get("API_PORT", "8080"))
MAX_PARALLEL = int(os.environ.get("MAX_PARALLEL", "2"))
KONTEN = [k for k in os.environ.get("KONTEN", "/data/claude").split(";") if k.strip()]
STATUS = os.environ.get("KONTEN_STATUS", "/data/claude/konten_status.json")
ERLAUBTE_CWD = ("/work", "/vault")
LEER_MCP = "/app/mcp-leer.json"
SPERRE_LIMIT = 60 * 60
SPERRE_LOGIN = 60 * 60   # kürzer als bei agent.py: nach einem neuen /login soll das Konto bald wieder dran sein
platz = threading.Semaphore(MAX_PARALLEL)
status_sperre = threading.Lock()

# Dieselben Muster wie in Ablage-Automation/scan-listener/agent.py
LIMIT_RE = re.compile(r"usage limit reached|hit your (?:usage |session |weekly |5-hour )?limit|rate limit|"
                      r"session limit|weekly limit|limit reached|too many requests|\b429\b|\b529\b|overloaded",
                      re.IGNORECASE)
LOGIN_RE = re.compile(r"Please run /login|Not logged in|Invalid API key|\bunauthorized\b|\b401\b|"
                      r"token (?:has )?(?:expired|revoked)|credit balance", re.IGNORECASE)
RESET_RE = re.compile(r"usage limit reached\|(\d{10})")
RESET_UHR_RE = re.compile(r"resets?\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?", re.IGNORECASE)


def reset_zeitpunkt(ausgabe, jetzt):
    """Liest den Entsperrzeitpunkt aus der Meldung, None, wenn keiner drinsteht."""
    m = RESET_RE.search(ausgabe)
    if m:
        return int(m.group(1))
    m = RESET_UHR_RE.search(ausgabe)
    if not m:
        return None
    stunde, minute, ampm = int(m.group(1)), int(m.group(2) or 0), (m.group(3) or "").lower()
    if ampm == "pm" and stunde != 12:
        stunde += 12
    elif ampm == "am" and stunde == 12:
        stunde = 0
    if stunde > 23:
        return None
    ziel = datetime.fromtimestamp(jetzt).replace(hour=stunde, minute=minute, second=0, microsecond=0)
    if ziel.timestamp() <= jetzt:
        ziel += timedelta(days=1)
    return int(ziel.timestamp()) + 60


def status_lesen():
    try:
        with open(STATUS, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return {}


def sperren(konto, bis, grund):
    with status_sperre:
        st = status_lesen()
        st[konto] = {"gesperrt_bis": int(bis), "bis_lesbar": datetime.fromtimestamp(bis).strftime("%Y-%m-%d %H:%M"),
                     "grund": grund[:200]}
        with open(STATUS, "w", encoding="utf-8") as fh:
            json.dump(st, fh, indent=1, ensure_ascii=False)


def gesperrt_bis(konto):
    return status_lesen().get(konto, {}).get("gesperrt_bis", 0)


def angemeldet(konto):
    try:
        res = subprocess.run(["claude", "auth", "status"], capture_output=True, text=True, timeout=30,
                             env=dict(os.environ, CLAUDE_CONFIG_DIR=konto))
        return res.returncode == 0 and "not logged in" not in (res.stdout + res.stderr).lower()
    except Exception:
        return False


def fehlerart(daten, ausgabe):
    """'limit', 'login' oder None, wenn ein Kontowechsel nicht hilft."""
    if daten.get("api_error_status") in (429, 529) or LIMIT_RE.search(ausgabe):
        return "limit"
    if daten.get("api_error_status") == 401 or LOGIN_RE.search(ausgabe):
        return "login"
    return None


def ergebnis(res, daten, konto):
    return {"ok": res.returncode == 0 and not daten.get("is_error"), "konto": os.path.basename(konto),
            "exit_code": res.returncode, "ergebnis": daten.get("result"), "kosten_usd": daten.get("total_cost_usd"),
            "dauer_ms": daten.get("duration_ms"), "stderr": res.stderr.strip()[-2000:]}


def ausfuehren(auftrag):
    prompt = auftrag.get("prompt")
    if not isinstance(prompt, str) or not prompt.strip():
        return 400, {"ok": False, "fehler": "prompt fehlt"}
    cwd = auftrag.get("cwd") or "/work"
    if not os.path.isdir(cwd) or not cwd.startswith(ERLAUBTE_CWD):
        return 400, {"ok": False, "fehler": f"cwd nicht erlaubt: {cwd}"}
    cmd = ["claude", "-p", "--output-format", "json", "--max-turns", str(int(auftrag.get("max_turns", 8))),
           "--strict-mcp-config", "--mcp-config", LEER_MCP]
    if auftrag.get("allowed_tools"):
        cmd += ["--allowedTools", ",".join(auftrag["allowed_tools"])]
    if auftrag.get("model"):
        cmd += ["--model", str(auftrag["model"])]

    versuche = []
    with platz:
        for konto in KONTEN:
            name, jetzt = os.path.basename(konto), time.time()
            if gesperrt_bis(konto) > jetzt:
                versuche.append(f"{name}: gesperrt bis {datetime.fromtimestamp(gesperrt_bis(konto)):%H:%M}")
                continue
            if not angemeldet(konto):
                versuche.append(f"{name}: nicht angemeldet")
                continue
            try:
                umgebung = dict(os.environ, CLAUDE_CONFIG_DIR=konto, ENABLE_CLAUDEAI_MCP_SERVERS="false")
                if auftrag.get("denken") is False:
                    umgebung["MAX_THINKING_TOKENS"] = "0"
                res = subprocess.run(cmd, cwd=cwd, input=prompt, capture_output=True, text=True,
                                     timeout=int(auftrag.get("timeout", 600)), env=umgebung)
            except subprocess.TimeoutExpired:
                return 504, {"ok": False, "konto": name, "fehler": "Zeitüberschreitung"}
            try:
                daten = json.loads(res.stdout)
            except ValueError:
                daten = {"result": res.stdout.strip()}
            antwort = ergebnis(res, daten, konto)
            if antwort["ok"]:
                antwort["versuche"] = versuche
                return 200, antwort
            ausgabe = f"{daten.get('result') or ''}\n{res.stderr}"
            art = fehlerart(daten, ausgabe)
            if not art:  # sonstiger Fehler, ein anderes Konto hilft nicht
                antwort["versuche"] = versuche
                return 502, antwort
            bis = reset_zeitpunkt(ausgabe, jetzt) if art == "limit" else None
            bis = bis or jetzt + (SPERRE_LIMIT if art == "limit" else SPERRE_LOGIN)
            sperren(konto, bis, ausgabe.strip().splitlines()[0] if ausgabe.strip() else art)
            versuche.append(f"{name}: {art}, gesperrt bis {datetime.fromtimestamp(bis):%Y-%m-%d %H:%M}")
            print(f"[{name}] {art}-Fehler, nächstes Konto", flush=True)
    return 429, {"ok": False, "fehler": "Alle Konten gesperrt oder im Limit", "versuche": versuche}


class Handler(BaseHTTPRequestHandler):
    def antwort(self, code, daten):
        body = json.dumps(daten, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.startswith("/sitzung/"):
            url = urlparse(self.path)
            return self.antwort(*sitzung.get(url.path, {k: v[0] for k, v in parse_qs(url.query).items()}))
        if self.path == "/health":
            konten = [{"konto": os.path.basename(k), "angemeldet": angemeldet(k),
                       "gesperrt_bis": status_lesen().get(k, {}).get("bis_lesbar") if gesperrt_bis(k) > time.time() else None}
                      for k in KONTEN]
            self.antwort(200, {"ok": True, "angemeldet": any(k["angemeldet"] for k in konten), "konten": konten})
        else:
            self.antwort(404, {"ok": False, "fehler": "unbekannt"})

    def do_POST(self):
        if self.path.startswith("/sitzung/"):
            try:
                daten = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length", "0")), 400_000)) or b"{}")
            except ValueError:
                return self.antwort(400, {"ok": False, "fehler": "kein gültiges JSON"})
            return self.antwort(*sitzung.post(urlparse(self.path).path, daten))
        if self.path != "/run":
            return self.antwort(404, {"ok": False, "fehler": "unbekannt"})
        try:
            laenge = int(self.headers.get("Content-Length", "0"))
            auftrag = json.loads(self.rfile.read(laenge) or b"{}")
        except ValueError:
            return self.antwort(400, {"ok": False, "fehler": "kein gültiges JSON"})
        self.antwort(*ausfuehren(auftrag))

    def log_message(self, fmt, *args):
        print(f"{self.address_string()} {fmt % args}", flush=True)


if __name__ == "__main__":
    sys.modules["api"] = sys.modules["__main__"]   # sitzung.py importiert api und nutzt dieselben Sperren und Konten
    import sitzung
    print(f"Claude-API lauscht auf :{PORT} (max. {MAX_PARALLEL} parallel, Konten: {', '.join(KONTEN)})", flush=True)
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
