# syntax=docker/dockerfile:1
# texecom-dashboard: a Nuxt app with its own Nitro server, which holds the gateway token, checks
# every API call with Home Assistant, and proxies to texecom-service's gateway. Plain HTTP on
# 8080; Caddy on the lab VM terminates TLS (lab repo: docs/apps.md).

FROM node:24.23.0-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
# Scripts are skipped: `nuxt prepare` needs the source, and `nuxt build` runs it anyway.
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY . .
RUN npm run build

# The build output is self-contained: no node_modules needed.
FROM node:24.23.0-alpine
WORKDIR /app
COPY --from=build /app/.output ./.output
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
# Home Assistant as the browser sees it, for signing in; must be HTTPS when the app is. Nuxt
# reads NUXT_PUBLIC_* when the server starts (not at build, unlike the static dashboard), so it
# goes here, and a compose file can override it.
ENV NUXT_PUBLIC_HA_URL=https://ha.lab.danroy.uk
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
CMD ["node", ".output/server/index.mjs"]
