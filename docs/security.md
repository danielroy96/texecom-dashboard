# Signing in and security

**The browser** signs in to Home Assistant itself, as the dashboard does: HA's own OAuth flow, with this app's URL as the client ID, and the tokens kept in the browser's `localStorage`.

**The app's server** checks every API call. The browser sends its HA access token, and the server asks Home Assistant whose it is (`auth/current_user` over HA's websocket API). Only **HA admins** get through (and, with `NUXT_ALLOWED_USERS`, only those named); the answer is cached for 5 minutes. When the server stops accepting a sign-in (a 401), the app goes back to the sign-in screen. The gateway's own token stays on the server.

**In the browser,** the tokens are only as safe as the page, so production responses carry a Content Security Policy (`server/plugins/csp.ts`): scripts only from the app (its inline ones by hash), connections only to the app and Home Assistant, no framing. Icons are served by the app, never fetched from Iconify.

**Through the server,** only the requests the app makes reach the gateway (`server/utils/gateway.ts`, one table), each body cut down to what the service takes, with who's asking from the sign-in. Codes are never logged. After too many wrong codes the service locks codes out for the whole app; every screen that takes a code shows the countdown.

Two things on the Home Assistant side:

1. **CORS:** in Settings → System → Network, add the app's origin (`https://alarm.example.com`, say, and `http://localhost:3000` for development), then click **Confirm**.
2. **Reachability:** the app's server must reach HA (`NUXT_HA_INTERNAL_URL`) to check sign-ins: allow it through any firewall between them.
