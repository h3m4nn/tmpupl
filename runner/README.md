# Claude-Runner (für Immokalk)

Headless Claude Code hinter einer kleinen HTTP-Schnittstelle, nur im Docker-Netz erreichbar (`http://claude:8080`).
Kopie des Runners des alten Servers (`Projekte\Heimserver\stacks\claude`), beim Paketbau abgespeckt:

| Datei | Herkunft |
|---|---|
| `sitzung.py` | unverändert: `POST /sitzung/frage`, `GET /sitzung/job`, `POST /sitzung/abbrechen` |
| `api.py` | ohne die Routen und Importe für Clippy (`/clippy/*`) und Eva (`/eva/status`), sonst unverändert |
| `Dockerfile` | neu und schlank: Node 22 + Claude Code + Python 3, ohne Tesseract/PyMuPDF der Ablage |

## Was Immokalk davon nutzt
- `GET /health` → `{"ok", "angemeldet", "konten": [...]}`; die App meldet das unter `/api/health` als `"claude": true/false`
- `POST /run {prompt, allowed_tools: ["Read"], max_turns, cwd: "/work", timeout}` → Exposé oder Datenraum einlesen
  (nur Admins, `/api/expose`). Die Dateien legt die App vorher unter `/work/immo/` ab.
- `POST /sitzung/frage {sitzung, prompt, vorgeschichte, cwd: /work/immo/chat/<sitzung>, mcp: {immokalk: …}, erlaubt:
  ["mcp__immokalk", "WebFetch", "WebSearch"], verboten: [ImmobilienScout24], system, timeout: 900, max_turns: 40}` → `{job}`,
  danach `GET /sitzung/job?id=…&ab=n` (Chat unten rechts, nur Admins)

## Sicherheit (nicht aufweichen)
- **Keine Shell für Claude:** `Bash` wird aus `erlaubt` herausgefiltert. Claude liest nur im `cwd` (muss unter `/work/` liegen).
- `--strict-mcp-config` mit nur dem übergebenen MCP, `ENABLE_CLAUDEAI_MCP_SERVERS=false`, `--setting-sources local`:
  Connectoren, die am Claude-Konto hängen (z. B. Firmen-Accounts), bleiben aus.
- Exposés und Datenräume kommen von Maklern und Verkäufern, also immer mit Prompt-Injection rechnen. Im Runner liegt die Claude-Anmeldung.

## Konten
- `KONTEN` = Liste von `CLAUDE_CONFIG_DIR`-Ordnern, getrennt mit `;`. Bei Limit oder Anmeldefehler wird ein Konto gesperrt
  (Zeit aus der Meldung, sonst 1 h) und das nächste probiert. Sperren stehen in `/data/claude/konten_status.json`.
- Immokalk schickt keine Kontenliste mit, nimmt also alle Konten aus `KONTEN`. Deshalb nur private Konten eintragen.
- Anmelden: `docker compose exec -it claude claude`, dort `/login`, Link im Browser öffnen, Code einfügen, `/exit`.

## Sitzungen
Erste Frage einer Sitzung mit `--session-id`, danach `--resume`. Fehlt die Sitzung (neuer Server), legt der Runner sie
neu an und stellt die `vorgeschichte` der App voran. Die alten Sitzungen müssen beim Umzug nicht mit.
