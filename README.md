# texecom-dashboard

Read and change the Texecom alarm panel's settings in a browser, instead of on its keypad. Nuxt 4 + Nuxt UI, talking to the panel through [texecom-service](https://github.com/danielroy96/texecom-service)'s gateway.

- **Overview:** each area's state and whether it's ready to set; the zones in use and what they see right now; mains and battery; and live events as they happen.
- **Settings,** grouped as the installation manual groups them: zones, areas, area options and arm suites; users; keypads, expanders, wireless devices and outputs; system timers, config, options, control timers, holiday dates, text and communications. Each page is built from the service's memory map (`/v1/schema`), so a field added there appears here with no change to the app. Fields come in the manual's sections, with the manual's name and number for each ("System config 37") so it can be found on the keypad too. Settings not yet checked against the panel are read-only and marked.
- **System alerts** on the overview, only when there's something: alarms since the last reset (by zone), faults and tampers in plain words, the panel's own system flags that need someone (service due, confirm devices, a blown fuse...), areas waiting for a reset, and a failed arm. **Reset** is offered for an alarm a user may reset, when the service allows it (`gateway.reset`). An area waiting for an engineer reset says so, with no Reset button: the panel's Connect reset doesn't check for one, so the service refuses it (texecom-service's docs/connect-protocol.md).
- **Set, part set and unset** each area from the overview, when the service allows it (`gateway.control`). Setting asks first and names any open zones; the service refuses an arm that open zones would spoil, and the exit time counts down. Unsetting takes a panel user's code, which the service checks against the panel's own users (never sent anywhere else); three wrong codes lock it out for a while. Part sets are named as on the panel ("Evening Arm").
- **Omit and reinstate zones** from the overview's zone list (zones with the Omittable attribute, while their area is unset), with a panel user's code, when the service allows it (`gateway.control`). When open zones stop a set and they can all be omitted, the set dialog offers "Omit and set" with a code. The service checks the code, sends the panel's Connect omit command, and only reports success once the panel shows the zone omitted.
- **Chime** on or off per area, on the overview (`gateway.chime` for the switch). The service reads it from the panel's Connect area flag 39, Chime Enabled. An older service that doesn't know it yet makes the overview say chime isn't mapped.
- **Keypad lights:** the keypad card's power, armed and ready lights are the panel's own, as it sends them to its keypads (a byte in its memory, found in the firmware), with "needs attention" and "zones omitted" in the armed light's tooltip. The service reads them over UDL in the background; while it can't (for about a minute after someone types at a keypad), the lights are worked out from the area states and say so. Like the hall keypad, they stay off until a code is entered at a keypad (the panel hides them); the tooltips then say what they would show.
- **Keypad sounds:** the speaker button on the keypad card (off by default; remembered on the device) plays what the panel's keypads play: exit, entry, chime, fault, alarm and fire tones, the accept chirp when a set or unset finishes, plus a click per key. The audio is suspended while the panel is silent, so the browser only shows the tab as playing while it is. They come from the panel's firmware, which was read in Ghidra (texecom-service `docs/memory-map.md`, Firmware). An audio worklet runs the panel's speaker routine (every 4 ms) and 100 ms sound selection, and plays its PWM at the panel's pitches and rhythms. It follows keypad 1's sounder options, areas and volume. The menu beside the button plays each sound to try. What the app can't see exactly, it works out from the area states and zones: an alarm is "triggered", a fire is an alarm with a fire zone in it, and "ready" means no open zone. The key click is a guess, because the keypad makes it itself. Alarms play at the keypad's volume, not the panel's full volume.
- **Keypad messages:** "Show a message" under the keypad, two lines of 16 characters previewed on the LCD, sent to the panel's keypad while the alarm is unset (`gateway.keypad`). The keypads show it until someone enters a code; **Clear** takes it off.
- **Diagnostics:** the panel's power readings; the keypads and expanders with their settings and recent tampers and trouble; each wireless zone's device type, last detection, last message (check-ins included), supervision, battery and signal (the weakest hop, on the keypad's Ricochet diagnostics scale); how often each zone has been active, marking any quiet for over two weeks; and the outputs, each with its type from the settings and whether it's on, read when the service connects to the panel, then live from the panel's output messages. Live status for keypads and expanders says "not mapped yet" until the panel's memory for it is found.
- **Walk test:** pick the zones, start, walk round, and each zone ticks as the panel reports it. Finish for what was missed, and print it. It only listens: nothing sounds and nothing is set.
- **System tests:** the panel's own bell, strobe, speaker and walk tests, as in the keypad's user menu, when the service allows it (`gateway.tests`). Start one with a user's code (one with System Tests), pick how long it runs, and watch the panel's keypad screen live as the service steps through the menu. Stop it from the page; it also stops by itself when its time is up or if an area is set. Bell and strobe ask you to confirm you're at home first, and bell and speaker tests aren't offered at night. Each run is kept with the screens it saw, so a run that didn't start shows where the menu differed. Soak test is shown too: which zones have the On test attribute, the soak test time, and any failures.
- **The panel's clock** on the overview, with how far it's drifted, and a **Set** button beside it (`gateway.clock`), with a warning offering the same when it's over a minute out. The service sets it to its own time, never the browser's.
- **Event logs:** the panel's system, mandatory and alarm logs, searchable, with CSV export. With the service's archive (`data_dir`), the whole history, not just what the panel still holds: "Load older", a date range, and entries the panel has overwritten marked "Archived". Export takes the whole filtered range.
- **Settings history:** snapshots of the panel's settings (taken by the service on start, daily and after changes at the keypad), and what changed between each, in the settings pages' words.

## How changes work

Nothing you edit goes to the panel straight away.

1. **Staged:** edits collect as staged changes, and the header counts them.
2. **Reviewed:** "Review and send" lists every change, before and after.
3. **Sent:** each item goes with the values it had when you started editing. If someone changed it at the keypad in the meantime, the service refuses it and the review says so.
4. **Recorded:** the service journals every write with the signed-in user's name and the bytes it replaced. Settings history lists them under "Changes sent from the app", and **Undo** puts one back, but only while the panel still holds what that write sent.

**Copy and paste:** "Copy settings" on any item (a zone, an area, a keypad...) and "Paste from …" on another of the same kind stages the copied settings there, for review like any edit. Names and other text aren't copied.

**What can change:** only fields whose memory location has been checked against the real panel can be edited. The rest show read-only, marked "Unconfirmed". The service also refuses any change while the alarm is set, and only writes while `gateway.writes` is on in its config (the lab repo's `stacks/texecom/config.yml`; on since 2026-12-06). A change that never reached the panel shows as "Not sent" in Settings history, with no Undo. Settings that are confirmed but deliberately held back (users' permissions, outputs, the no-touch options) show read-only.

**What's never shown:** user codes, only whether one is set. The service never sends them out.

**Users and codes:** users' names, areas, options, config and time lock are edited like any setting. A user's code has its own **Set code** and **Clear code**, when the service allows it (`gateway.codes`). Clear code is all the keypad's Delete User does. New codes are 4 to 6 digits: the new code typed twice and the code of a user with Setup Users who has the user's areas, as at the keypad. The code goes to the panel and nowhere else; the app never gets it back. The engineer's and master's codes are only changed at a keypad.

## Signing in

**The browser** signs in to Home Assistant itself, as the dashboard does: HA's own OAuth flow, with this app's URL as the client ID, and the tokens kept in the browser's `localStorage`.

**The app's server** checks every API call. The browser sends its HA access token, and the server asks Home Assistant whose it is (`auth/current_user` over HA's websocket API). Only **HA admins** get through (and, with `NUXT_ALLOWED_USERS`, only those named); the answer is cached for 5 minutes. When the server stops accepting a sign-in (a 401), the app goes back to the sign-in screen. The gateway's own token stays on the server.

**In the browser,** the tokens are only as safe as the page, so production responses carry a Content Security Policy (`server/plugins/csp.ts`): scripts only from the app (its inline ones by hash), connections only to the app and Home Assistant, no framing. Icons are served by the app, never fetched from Iconify.

**Through the server,** only the requests the app makes reach the gateway (`server/utils/gateway.ts`, one table), each body cut down to what the service takes, with who's asking from the sign-in. Codes are never logged. After too many wrong codes the service locks codes out for the whole app; every screen that takes a code shows the countdown.

Two things on the Home Assistant side:

1. **CORS:** in Settings → System → Network, add the app's origin (`https://alarm.example.com`, say, and `http://localhost:3000` for development), then click **Confirm**.
2. **Reachability:** the app's server must reach HA (`NUXT_HA_INTERNAL_URL`) to check sign-ins: allow it through any firewall between them.

## Develop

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

## Configuration

| Variable | | Default |
|---|---|---|
| `NUXT_GATEWAY_URL` | texecom-service's gateway | `http://127.0.0.1:8710` |
| `NUXT_GATEWAY_TOKEN` | its `GATEWAY_TOKEN` (secret) | |
| `NUXT_HA_INTERNAL_URL` | Home Assistant, as the server reaches it | `http://homeassistant.local:8123` |
| `NUXT_ALLOWED_USERS` | Home Assistant users (names or user IDs, comma-separated) allowed in; empty lets in every HA admin | |
| `NUXT_PUBLIC_HA_URL` | Home Assistant, as the browser reaches it; HTTPS when the app is (read when the server starts, not at build) | `http://homeassistant.local:8123` |

## Build and deploy

`npm run build` gives a Node server in `.output`. The container runs it as an unprivileged user on plain HTTP port 8080, with `/healthz`; put a TLS proxy in front. A push to `main` runs lint, typecheck, the tests, gitleaks and a build (`.github/workflows/ci.yml`); only when they pass does it build the `Dockerfile` on GitHub's runners and push `ghcr.io/danielroy96/texecom-dashboard:main` and `:sha-<commit>`. Pin a `:sha-` tag to stay on a version.

Keep it off the internet: on your LAN, or behind a VPN. (The author's runs on the LAN and Tailscale only, redeployed from `:main` by Komodo.)

## Licence

MIT (see [LICENSE](LICENSE)). Security reports go to texecom-service's [SECURITY.md](https://github.com/danielroy96/texecom-service/blob/main/SECURITY.md).
