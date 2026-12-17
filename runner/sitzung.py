"""Gespräche mit Fortsetzung für andere Dienste im Heimnetz (zuerst der Chat im Immo-Rechner). Zusatz zur Claude-API (api.py).

  POST /sitzung/frage   {"sitzung": uuid, "prompt", "vorgeschichte"?, "cwd", "erlaubt": [...], "verboten": [...],
                         "mcp": {"name": {"type": "http", "url": ...}}, "system": "...", "model"?, "timeout"?, "max_turns"?,
                         "modus"?: "acceptEdits", "konten"?: ["claude"]}
                        -> {"job"}
  GET  /sitzung/job?id=..&ab=n  -> {"ereignisse": [{"name", "info"}], "anzahl", "fertig", "ok", "antwort", "kosten_usd"}
  POST /sitzung/abbrechen {"job"}  -> beendet den laufenden Claude-Prozess des Jobs

"modus": "acceptEdits" (Grundriss-App) erlaubt Schreiben ohne Rückfrage, aber nur im Arbeitsordner. Lange Läufe
(Grundriss-Etagenpläne) dürfen bis 60 min und 400 Runden dauern.

Wie bei Clippy läuft jede Frage als `claude -p` mit --session-id (erste Frage) bzw. --resume (danach). Anders als Clippy:
keine Shell, kein Vollzugriff. Erlaubt ist nur, was der Aufrufer in "erlaubt" nennt (z. B. WebFetch und die eigenen
MCP-Werkzeuge), Lesen geht im Arbeitsordner "cwd" (unter /work). Die claude.ai-Connectoren der Konten (Firmen-Konten) bleiben aus:
--strict-mcp-config mit nur dem übergebenen MCP, ENABLE_CLAUDEAI_MCP_SERVERS=false, --setting-sources local.
Kennt das Konto die Sitzung nicht (Kontowechsel, Sitzung weg), wird sie neu angelegt und "vorgeschichte" vorangestellt.
Ob ein Konto die Sitzung kennt, steht auf der Platte (<konto>/projects/*/<uuid>.jsonl), nicht im Speicher des Runners:
Nach einem Neustart (Absturz des Servers) traf --session-id sonst eine vorhandene Sitzung, und Claude brach mit
"Session ID … is already in use" ab (Grundriss-Korrektur am 08.11.2026).

Nur im Docker-Netz erreichbar (wie /run), die Anmeldung der Nutzer prüft der aufrufende Dienst.
"""
import glob
import json
import os
import re
import secrets
import subprocess
import tempfile
import threading
import time

import api

jobs = {}
sperre = threading.Lock()
UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
NAME_RE = re.compile(r"^[a-z0-9_-]{1,30}$")
UNBEKANNT_RE = re.compile(r"No conversation found|session .* not found|--resume", re.IGNORECASE)
VORHANDEN_RE = re.compile(r"already in use", re.IGNORECASE)


def sitzung_vorhanden(konto, sitzung):
    """Hat dieses Konto die Sitzung schon? Claude Code legt sie als <konto>/projects/<ordner>/<uuid>.jsonl an."""
    return bool(glob.glob(os.path.join(glob.escape(konto), "projects", "*", sitzung + ".jsonl")))


def kurzinfo(eingabe):
    for k in ("file_path", "url", "query", "id", "pattern"):
        if eingabe.get(k):
            return str(eingabe[k]).rsplit("/", 1)[-1][:60] if k == "file_path" else str(eingabe[k])[:80]
    return ""


def job_ausfuehren(job_id, a):
    job = jobs[job_id]
    mcp_datei = None
    if a["mcp"]:
        fd, mcp_datei = tempfile.mkstemp(suffix=".json", prefix="sitzung-mcp-")
        with os.fdopen(fd, "w") as fh:
            json.dump({"mcpServers": a["mcp"]}, fh)

    def lauf(konto, neu):
        cmd = ["claude", "-p", "--output-format", "stream-json", "--verbose", "--max-turns", str(a["max_turns"]),
               "--strict-mcp-config", "--mcp-config", mcp_datei or api.LEER_MCP, "--setting-sources", "local",
               "--disable-slash-commands", "--session-id" if neu else "--resume", a["sitzung"]]
        if a["erlaubt"]:
            cmd += ["--allowedTools", ",".join(a["erlaubt"])]
        if a["verboten"]:
            cmd += ["--disallowedTools", ",".join(a["verboten"])]
        if a["system"]:
            cmd += ["--append-system-prompt", a["system"]]
        if a["model"]:
            cmd += ["--model", a["model"]]
        if a["effort"]:
            cmd += ["--effort", a["effort"]]
        if a["modus"]:
            cmd += ["--permission-mode", a["modus"]]
        text = (a["vorgeschichte"] + "\n\n" + a["prompt"]) if neu and a["vorgeschichte"] else a["prompt"]
        proc = subprocess.Popen(cmd, cwd=a["cwd"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                text=True, env=dict(os.environ, CLAUDE_CONFIG_DIR=konto, ENABLE_CLAUDEAI_MCP_SERVERS="false"))
        job["proc"] = proc
        if job.get("abbrechen"):
            proc.kill()
        wecker = threading.Timer(a["timeout"], proc.kill)
        wecker.start()
        proc.stdin.write(text)
        proc.stdin.close()
        ergebnis = {}
        for zeile in proc.stdout:
            try:
                d = json.loads(zeile)
            except ValueError:
                continue
            if d.get("type") == "assistant":
                for teil in d.get("message", {}).get("content", []):
                    if teil.get("type") == "tool_use":
                        with sperre:
                            job["ereignisse"].append({"name": teil.get("name", ""), "info": kurzinfo(teil.get("input") or {})})
            elif d.get("type") == "result":
                ergebnis = d
        proc.wait()
        wecker.cancel()
        stderr = proc.stderr.read()
        if proc.returncode and proc.returncode < 0:
            return False, "", {"result": "Das hat zu lange gedauert, ich habe abgebrochen."}
        ok = proc.returncode == 0 and not ergebnis.get("is_error") and ergebnis.get("result") is not None
        return ok, f"{ergebnis.get('result') or ''}\n{stderr}", ergebnis or {"result": stderr.strip()[-500:]}

    ok, daten, versuche = False, {}, []
    try:
        for konto in [k for k in api.KONTEN if not a["konten"] or os.path.basename(k) in a["konten"]]:
            name, jetzt = os.path.basename(konto), time.time()
            if api.gesperrt_bis(konto) > jetzt:
                versuche.append(f"{name}: gesperrt")
                continue
            if not api.angemeldet(konto):
                versuche.append(f"{name}: nicht angemeldet")
                continue
            neu = not sitzung_vorhanden(konto, a["sitzung"])
            with api.platz:
                ok, ausgabe, daten = lauf(konto, neu)
                if not ok and not neu and UNBEKANNT_RE.search(ausgabe):   # Sitzung auf diesem Konto weg: neu anlegen
                    neu = True
                    ok, ausgabe, daten = lauf(konto, True)
                elif not ok and neu and VORHANDEN_RE.search(ausgabe):     # gibt es doch schon: fortsetzen
                    neu = False
                    ok, ausgabe, daten = lauf(konto, False)
            if ok:
                break
            art = api.fehlerart(daten or {}, ausgabe)
            if not art:
                break
            bis = (api.reset_zeitpunkt(ausgabe, jetzt) if art == "limit" else None) or \
                jetzt + (api.SPERRE_LIMIT if art == "limit" else api.SPERRE_LOGIN)
            api.sperren(konto, bis, ausgabe.strip().splitlines()[0] if ausgabe.strip() else art)
            versuche.append(f"{name}: {art}")
            daten = {"result": "Alle Claude-Konten sind gerade im Limit (" + ", ".join(versuche) + ")."}
    except Exception as e:  # noqa: BLE001
        ok, daten = False, {"result": f"Fehler: {e}"}
    finally:
        if mcp_datei:
            os.unlink(mcp_datei)
    with sperre:
        job.update(fertig=True, ok=ok, kosten_usd=(daten or {}).get("total_cost_usd"),
                   antwort=(daten or {}).get("result") or "Da ist etwas schiefgegangen.")


def aufraeumen():
    grenze = time.time() - 6 * 3600
    with sperre:
        for k in [k for k, j in jobs.items() if j["t"] < grenze]:
            del jobs[k]


def get(pfad, q):
    if pfad == "/sitzung/job":
        job = jobs.get(q.get("id", ""))
        if not job:
            return 404, {"fehler": "unbekannter Job"}
        ab = int(q.get("ab", "0") or 0)
        with sperre:
            return 200, {"ereignisse": job["ereignisse"][ab:], "anzahl": len(job["ereignisse"]), "fertig": job["fertig"],
                         "ok": job.get("ok"), "antwort": job.get("antwort"), "kosten_usd": job.get("kosten_usd")}
    return 404, {"fehler": "unbekannt"}


def post(pfad, d):
    if pfad == "/sitzung/abbrechen":
        job = jobs.get(str(d.get("job", "")))
        if not job:
            return 404, {"fehler": "unbekannter Job"}
        job["abbrechen"] = True
        if job.get("proc") and job["proc"].poll() is None:
            job["proc"].kill()
        return 200, {"ok": True}
    if pfad != "/sitzung/frage":
        return 404, {"fehler": "unbekannt"}
    aufraeumen()
    sitzung, prompt, cwd = str(d.get("sitzung", "")), str(d.get("prompt", "")).strip(), os.path.realpath(str(d.get("cwd") or "/work"))
    if not UUID_RE.match(sitzung) or not prompt:
        return 400, {"fehler": "sitzung (UUID) oder prompt fehlt"}
    if not cwd.startswith("/work/") or not os.path.isdir(cwd):
        return 400, {"fehler": "cwd muss ein Ordner unter /work sein"}
    mcp = {k: v for k, v in (d.get("mcp") or {}).items()
           if NAME_RE.match(k) and isinstance(v, dict) and v.get("type") == "http" and str(v.get("url", "")).startswith("http")}
    liste = lambda x: [str(t)[:120] for t in (x or []) if isinstance(t, str) and not t.startswith("Bash")][:40]  # noqa: E731  keine Shell
    verboten = [str(t)[:120] for t in (d.get("verboten") or []) if isinstance(t, str)][:40]   # Bash verbieten geht
    a = {"sitzung": sitzung, "prompt": prompt[:60000], "vorgeschichte": str(d.get("vorgeschichte") or "")[:60000], "cwd": cwd,
         "erlaubt": liste(d.get("erlaubt")), "verboten": verboten, "mcp": mcp,
         "modus": "acceptEdits" if d.get("modus") == "acceptEdits" else "",
         "konten": [str(k) for k in (d.get("konten") or []) if NAME_RE.match(str(k))][:5],   # nur diese Konten (Name des Ordners)
         "system": str(d.get("system") or "")[:20000], "model": str(d.get("model") or "")[:40],
         "effort": d.get("effort") if d.get("effort") in ("low", "medium", "high", "xhigh", "max") else "",
         "timeout": max(30, min(3600, int(d.get("timeout") or 600))), "max_turns": max(1, min(400, int(d.get("max_turns") or 30)))}
    job_id = secrets.token_hex(8)
    jobs[job_id] = {"ereignisse": [], "fertig": False, "t": time.time()}
    threading.Thread(target=job_ausfuehren, args=(job_id, a), daemon=True).start()
    return 200, {"job": job_id}
