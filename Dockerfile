# syntax=docker/dockerfile:1
# MuxAI : Node seul, aucune dépendance npm. L'image de base est épinglée par
# empreinte (index multi-architecture amd64 + arm64).
ARG NODE_IMAGE=node:24.24.0-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
# Étape 1 : npm installe les CLI pilotés par MuxAI. npm, et ce qu'il embarque,
# restent dans cette étape : l'image finale n'en reçoit que les CLI.
FROM ${NODE_IMAGE} AS cli
RUN npm install -g --no-audit --no-fund @anthropic-ai/claude-code @openai/codex \
# Le binaire natif de Claude Code est posé par son script, lancé ici explicitement : npm ne lance plus les scripts seul.
 && node "$(npm root -g)/@anthropic-ai/claude-code/install.cjs" \
 && HOME=/tmp claude --version && HOME=/tmp codex --version

FROM ${NODE_IMAGE}
# Paquets du système à jour, puis ce dont les CLI ont besoin : git pour les
# dépôts, python3 et openssh-client pour leurs outils, ripgrep pour la recherche.
# Pas de npm, npx, corepack ni yarn : MuxAI n'a aucune dépendance npm, et les
# outils MCP lancés par npx tournent sur les appareils reliés.
# Le jour de la mise à niveau est passé par la publication : la couche n'est
# jamais reprise d'un cache plus ancien que ce jour.
ARG MISE_A_NIVEAU=inconnu
RUN : "$MISE_A_NIVEAU" && apt-get update && apt-get upgrade -y --no-install-recommends \
 && apt-get install -y --no-install-recommends git ca-certificates ripgrep curl python3 openssh-client tzdata \
 && rm -rf /var/lib/apt/lists/* \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg
COPY --from=cli /usr/local/lib/node_modules/@anthropic-ai /usr/local/lib/node_modules/@anthropic-ai
COPY --from=cli /usr/local/lib/node_modules/@openai /usr/local/lib/node_modules/@openai
# Les commandes « claude » et « codex », comme npm les aurait liées.
RUN node -e "const fs=require('fs'),path=require('path');for(const p of ['@anthropic-ai/claude-code','@openai/codex']){const d='/usr/local/lib/node_modules/'+p,b=require(d+'/package.json').bin;for(const [n,f] of Object.entries(typeof b==='string'?{[p.split('/')[1]]:b}:b))fs.symlinkSync(path.join(d,f),'/usr/local/bin/'+n)}" \
 && HOME=/tmp claude --version && HOME=/tmp codex --version
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 MUXAI_DATA=/data
WORKDIR /app
COPY server.js i18n.js dictee.js package.json ./
COPY mosaik ./mosaik
COPY acces ./acces
COPY public ./public
COPY agent ./agent
COPY skills ./skills
RUN mkdir -p /data && chown -R node:node /data /app
# Non-root : Claude Code refuse le mode « tout autoriser » en root.
USER node
VOLUME ["/data"]
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8787/healthz').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server.js"]
