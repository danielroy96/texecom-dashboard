# Development

You don't need the real alarm. Run texecom-service's simulated panel and the service, then this:

```bash
# in texecom-service
go run ./cmd/fake-panel -listen 127.0.0.1:10011 -password devpw -activity 10s
# a config.yml with bridge 127.0.0.1:10011 and gateway.port 8721 (texecom-service's local-stack skill)
CONFIG=config.yml UDL_PASSWORD=devpw MQTT_PASSWORD=x GATEWAY_TOKEN=devdevdevdevdevdevdevdevdevdevdev go run ./cmd/texecom-service

# here
mise install
npm install
NUXT_GATEWAY_URL=http://127.0.0.1:8721 NUXT_GATEWAY_TOKEN=devdevdevdevdevdevdevdevdevdevdev \
  NUXT_DEV_SKIP_AUTH=true npm run dev   # http://localhost:3000
```

`NUXT_DEV_SKIP_AUTH=true` skips the Home Assistant check, so you don't need HA running. It only works in `npm run dev`: production builds ignore it and always check. To try sending changes, set `gateway.writes: true` in the service's local `config.yml`. It's the simulator, so nothing real changes.

`npm run lint` (antfu's config; `npm run lint:fix` to fix), `npm run typecheck` and `npm test` (vitest: formatting, error messages, the gateway's route table). The error messages (`app/utils/errors.ts`) must cover every code in texecom-service's `internal/api/errors.go`; a test checks when the service is checked out alongside.
