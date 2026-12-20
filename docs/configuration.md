# Configuration and deployment

## Environment

| Variable | | Default |
|---|---|---|
| `NUXT_GATEWAY_URL` | texecom-service's gateway | `http://127.0.0.1:8710` |
| `NUXT_GATEWAY_TOKEN` | its `GATEWAY_TOKEN` (secret) | |
| `NUXT_HA_INTERNAL_URL` | Home Assistant, as the server reaches it | `http://homeassistant.local:8123` |
| `NUXT_ALLOWED_USERS` | Home Assistant users (names or user IDs, comma-separated) allowed in; empty lets in every HA admin | |
| `NUXT_PUBLIC_HA_URL` | Home Assistant, as the browser reaches it; HTTPS when the app is (read when the server starts, not at build) | `http://homeassistant.local:8123` |

## Build and deploy

`npm run build` gives a Node server in `.output`. The container runs it as an unprivileged user on plain HTTP port 8080, with `/healthz`; put a TLS proxy in front. The app compresses what it sends itself (its scripts are built with gzip and brotli copies, and longer gateway answers are gzipped), so the proxy needn't. A push to `main` runs lint, typecheck, the tests, gitleaks and a build (`.github/workflows/ci.yml`); only when they pass does it build the `Dockerfile` on GitHub's runners and push `ghcr.io/danielroy96/texecom-dashboard:main` and `:sha-<commit>`. Pin a `:sha-` tag to stay on a version.

Keep it off the internet: on your LAN, or behind a VPN.
