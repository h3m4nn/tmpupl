#!/usr/bin/env bash
# Überträgt den Immo-Rechner auf den Heimserver und baut den Container neu.
# Aufruf aus Git Bash: bash deploy.sh
set -euo pipefail
cd "$(dirname "$0")"
STACK="../../Heimserver/stacks/immo"
ssh heimserver 'sudo mkdir -p /opt/stacks/immo && sudo chown server:server /opt/stacks/immo && rm -rf /opt/stacks/immo/app'
scp -q -r app Dockerfile "$STACK/compose.yaml" heimserver:/opt/stacks/immo/
ssh heimserver "sed -i 's/__V__/$(date +%s)/g' /opt/stacks/immo/app/static/index.html"   # Cache-Buster
ssh heimserver 'cd /opt/stacks/immo && find app -name __pycache__ -prune -exec rm -rf {} + ; docker compose up -d --build && docker compose ps'
