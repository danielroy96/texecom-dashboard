# Signing in and security

**The browser** signs in to Home Assistant itself, as the dashboard does: HA's own OAuth flow, with this app's URL as the client ID, and the tokens kept in the browser's `localStorage`.

**The app's server** checks every API call. The browser sends its HA access token, and the server asks Home Assistant whose it is (`auth/current_user` over HA's websocket API). Only **HA admins** get through (and, with `NUXT_ALLOWED_USERS`, only those named); the answer is cached for 5 minutes. When the server stops accepting a sign-in (a 401), the app goes back to the sign-in screen. The gateway's own token stays on the server.

**In the browser,** the tokens are only as safe as the page, so production responses carry a Content Security Policy (`server/plugins/csp.ts`): scripts only from the app (its inline ones by hash), connections only to the app and Home Assistant, no framing. Icons are served by the app, never fetched from Iconify.

**Through the server,** only the requests the app makes reach the gateway (`server/utils/gateway.ts`, one table), each body cut down to what the service takes, with who's asking from the sign-in. Codes are never logged. Answers hold the panel's codes, tags and passwords, so that backups are complete: the app hides each one until its eye button is clicked, but any admin who can open the app can read them, and they reach the browser either way. After too many wrong codes the service locks codes out for the whole app, and for the person who typed them; every screen that takes a code shows the countdown.

**At the gateway,** every change (anything but a GET) carries the user's own HA access token as well as the gateway token, in `X-Home-Assistant-Token`. With texecom-service's `gateway.home_assistant` set, the service asks Home Assistant itself whose token it is, lets only admins through, and records who did what from Home Assistant's answer, not this server's. So the gateway token on this server can't change the panel by itself: someone who took over the server would need a person's sign-in too. Reads and the live streams send only the gateway token. When the gateway refuses the user's sign-in (`signin_required`) the app goes back to the sign-in screen; a refused gateway token is a 502, since only the deployment can fix it. The browser refreshes its access token a minute before it runs out, so a change isn't refused on the way.

What that doesn't stop: this server also serves the app's page, so someone in control of it could change the page to take the tokens from the browser the next time an admin opens the app, and act as them until the sign-in is revoked in Home Assistant (Profile → Security → Refresh tokens). It shrinks "whenever they like" to "after an admin next opens the app", and every change says whose sign-in it used. Reads (areas, zones, the keypad screen, logs, **and the user codes and UDL password**) still need only the gateway token, so someone who took over the server could read every code. A downloaded Wintex file holds them too, unencrypted.

Two things on the Home Assistant side:

1. **CORS:** in Settings → System → Network, add the app's origin (`https://alarm.example.com`, say, and `http://localhost:3000` for development), then click **Confirm**.
2. **Reachability:** the app's server must reach HA (`NUXT_HA_INTERNAL_URL`) to check sign-ins: allow it through any firewall between them.
