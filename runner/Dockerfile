# Claude-Runner für Immokalk: headless Claude Code hinter einer kleinen HTTP-Schnittstelle.
# Abgespeckt aus dem Runner des alten Servers: nur /health, /run und /sitzung/* (ohne Clippy, Eva und OCR-Werkzeuge).
FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 ca-certificates tini tzdata \
 && rm -rf /var/lib/apt/lists/*

RUN npm install -g @anthropic-ai/claude-code && npm cache clean --force

# Anmeldung, Einstellungen und Sitzungen von Claude liegen im Volume unter /data/claude
ENV CLAUDE_CONFIG_DIR=/data/claude \
    TZ=Europe/Berlin \
    PYTHONUNBUFFERED=1
RUN mkdir -p /data/claude /work /app && chown -R node:node /data /work /app

COPY api.py sitzung.py /app/
RUN echo '{"mcpServers": {}}' > /app/mcp-leer.json
# uid 1000 wie der Benutzer von Immokalk: beide schreiben in dasselbe Volume
USER node
WORKDIR /work
EXPOSE 8080
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["python3", "/app/api.py"]
