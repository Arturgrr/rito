# syntax=docker/dockerfile:1
# Uma imagem por aplicativo: `--target server` (API, filas, MCP e migração) `--target web` (tela)
# e `--target landing` (site do escritório, opcional).

FROM node:26-slim AS base
RUN npm install --global pnpm@10.33.2
WORKDIR /repo

FROM base AS dependencies
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store pnpm fetch
COPY . .
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
	pnpm install --frozen-lockfile --offline

FROM dependencies AS server-build
RUN pnpm --filter server build

# Só o que o servidor usa em produção, nas versões do lockfile. Os pacotes @rito/* já vão dentro do dist.
FROM dependencies AS server-dependencies
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
	rm -rf node_modules apps/*/node_modules packages/*/node_modules modules/*/node_modules \
	&& pnpm install --prod --filter server --frozen-lockfile --offline

FROM dependencies AS web-build
RUN pnpm --filter web build

# Os dados do escritório entram na página aqui, no build. Nenhum é segredo: todos aparecem no site.
FROM dependencies AS landing-build
ARG OFFICE_NAME OFFICE_LAWYER OFFICE_OAB OFFICE_CITY OFFICE_ADDRESS OFFICE_HOURS OFFICE_SINCE \
	OFFICE_SERVICE OFFICE_EDUCATION OFFICE_SPECIALTY OFFICE_EMAIL OFFICE_PHONE OFFICE_WHATSAPP
RUN pnpm --filter landing build

FROM caddy:2-alpine AS landing
COPY apps/landing/Caddyfile /etc/caddy/Caddyfile
COPY --from=landing-build /repo/apps/landing/dist /srv
USER 1000
ENV XDG_DATA_HOME=/tmp XDG_CONFIG_HOME=/tmp
EXPOSE 3002
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=4 \
	CMD ["wget", "-q", "--spider", "http://127.0.0.1:3002/"]

FROM node:26-slim AS runtime
ENV NODE_ENV=production

FROM runtime AS server
WORKDIR /app/apps/server
COPY --from=server-dependencies /repo/node_modules /app/node_modules
COPY --from=server-dependencies /repo/apps/server/node_modules ./node_modules
COPY --from=server-build /repo/apps/server/package.json ./
COPY --from=server-build /repo/apps/server/dist ./dist
RUN mkdir /data && chown node:node /data
USER node
ENV PORT=3000
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=4 \
	CMD ["node", "-e", "fetch('http://127.0.0.1:3000/health/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
# O Coolify entrega todas as variáveis a todos os serviços. A senha do dono do banco não fica com o servidor.
CMD ["env", "-u", "DATABASE_OWNER_URL", "node", "dist/index.mjs"]

FROM runtime AS web
WORKDIR /app
COPY --from=web-build /repo/apps/web/.output ./.output
USER node
ENV PORT=3001
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=4 \
	CMD ["node", "-e", "fetch('http://127.0.0.1:3001/offline.html').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
# Pelo mesmo motivo, a tela, que é a porta pública, começa só com o que usa.
CMD ["sh", "-c", "exec env -i PATH=\"$PATH\" NODE_ENV=production PORT=\"$PORT\" API_INTERNAL_URL=\"$API_INTERNAL_URL\" node .output/server/index.mjs"]
