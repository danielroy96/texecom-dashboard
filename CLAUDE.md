# CLAUDE.md

Context for Claude (and humans) working in this repo. `docs/` covers features, sign-in and
deployment in full; this is what you need before changing anything. Personal notes for one
machine go in `CLAUDE.local.md` (git-ignored).

## What this is

A Nuxt 4 + Nuxt UI single-page app (`ssr: false`) for a Texecom Premier Elite alarm: live state,
arming and disarming, the panel's settings, logs, diagnostics and tests. It's a thin client of
[texecom-service](https://github.com/danielroy96/texecom-service)'s gateway API, which does every
real check. The Nitro server in `server/` only checks the Home Assistant sign-in and passes allowed
requests through with the gateway token, and on every change the user's own Home Assistant token,
which the service checks itself.

## Layout

| Where | What |
|---|---|
| `app/pages/index.vue` | Overview: areas, keypad, zones, alerts, live events |
| `app/pages/settings/[resource].vue` | **Every settings page** but wireless, built from the service's `/v1/schema`: a table of items and the `ItemEditor` slide-over |
| `app/pages/settings/wireless.vue`, `app/composables/useWireless.ts` | Wireless devices: health and signal from `diagnostics/wireless`, with the zone's settings in the same `ItemEditor`. `WirelessMap` draws the routes (laid out in `app/utils/wirelessMap.ts`), `WirelessRoute` one device's |
| `app/pages/timeline.vue`, `app/utils/dayTimeline.ts` | The day timeline: arming and alarms from the service's log, zones from Home Assistant |
| `app/composables/useHomeAssistant.ts` | Home Assistant's own history and statistics, read by the browser over its WebSocket with the user's sign-in. Reads only. Entities are found by the service's unique IDs (`texecom_…`), never by entity ID |
| `app/components/TrendChart.vue`, `app/utils/trend.ts` | Every graph over time (`PowerTrend`, `WirelessTrends`). Series colours are `chart-1` to `chart-4` in `main.css`, in that order: the app's own colours mean something |
| `AlarmSequence`, `PartArmCoverage`, `CountdownRing`, `OutputMap`, `TimerWeek`, `HolidayCalendar`, `HistoryStrip` (`app/components/`) | Drawings of the settings and history. Each one's sums are in a plain, tested file in `app/utils/` |
| `app/utils/format.ts` | `VIEWS`: each settings resource's nav group, icon, description, table columns and "in use" filter. `NAV_GROUPS` orders the sidebar |
| `app/components/FieldControl.vue` | One field as the control its kind needs (text, enum, int, bool, bitmask, secret) |
| `app/composables/useChanges.ts` | Staged edits: nothing goes to the panel until "Review and send". Each PATCH carries `expect` |
| `app/composables/useConfig.ts`, `useDiagnosticQuery.ts`, `usePanelRead.ts` | **Every read goes through these**, into Pinia Colada's cache under `CONFIG_KEY`: settings, diagnostics, and the rest (alerts, clock, tests, snapshots, logs...). The last answer shows at once and is read again behind it; signing out forgets it. Nothing that acts on the panel is offered from an earlier visit's answer (`checked`, `loading`), and commands, restore plans and the live state (`usePanel`) stay out |
| `app/utils/errors.ts` | A message for every service error `code` (`internal/api/errors.go` in the service) |
| `server/utils/gateway.ts` | **The only requests that reach the gateway**: method, path pattern, the body cut down to what the service takes, and the audit log line |
| `server/middleware/auth.ts`, `server/utils/ha.ts` | Home Assistant sign-in check (admins only, optional allowlist) |
| `server/plugins/csp.ts` | The Content Security Policy |
| `app/worklets/`, `app/utils/sounds.ts` | The keypad sounder, from the panel firmware's own sound routine |

## Commands

```bash
npm run lint        # antfu's config; npm run lint:fix to fix
npm run typecheck
npm test            # vitest
npm run build
```

CI runs all four; a push to `main` then publishes the `:main` image. Commit when asked; push only
when the maintainer says so.

## Running it

Against texecom-service's simulated panel: see texecom-service's `local-stack` skill.
`NUXT_DEV_SKIP_AUTH=true` skips the Home Assistant check in `npm run dev` only.

**Careful with port 8710.** It's the service's default, so on a machine that also reaches a real
service it may be a tunnel to a **live** alarm. `.claude/launch.json` points the dev server (port 3010) at 8721,
the `local-stack` skill's fake-panel service, and dev auth is skipped there: never point it at
8710, or anything on this machine could drive the real alarm through the app.

## Rules

- **The service decides; the app explains.** Don't duplicate panel rules in the app (what's
  writable, who may disarm). Read them from the schema and the service's answers.
- **Settings pages are schema-driven.** A new field in the service's memory map appears with no
  change here. Change `VIEWS` only for a resource's columns, grouping or in-use filter.
- **A new gateway request** goes in `server/utils/gateway.ts`'s `ROUTES` (with a test in
  `test/gateway.test.ts`), never as a wider pattern. Bodies are rebuilt field by field; `by` comes
  from the sign-in, never the browser.
- **Codes:** typed only through `CodeInput`, shown only through `SecretValue` (hidden until its own
  button is clicked). `formatValue` says "Set" or "Not set", so tables, search, toasts and labels
  never hold one. Never log or store one. The server never logs a body that could hold a code or
  a keypress.
- **Every service error `code` needs a message** in `app/utils/errors.ts`. `test/errors.test.ts`
  checks it when texecom-service is checked out alongside (`../texecom-service`).
- **Words on screen are for people at home:** plain English, the panel's own names for things,
  no config file paths or internal names. Installer detail goes in help text or tooltips.
- **Colours mean one thing each** (`app.config.ts`): blue (`primary`) for every action, the ones
  that change the panel included; purple (`secondary`) for armed; green for disarmed and OK;
  yellow (`warning`) only for status that wants attention (changed, risky, delays, faults), never
  a button, bar the header's count of changes to review; red (`error`) for alarms, failures and
  destructive buttons (discard, clear a code, stop). Alert actions are neutral outline.
- **Icons mean one thing each** (Lucide). A settings resource's icon comes from `viewFor`, an area
  state's from `AREA_STATES`, and card headings use `CardTitle`. Read from the panel or retry
  `refresh-cw`; undo `undo-2`; discard `trash-2`; clear something on the panel `eraser`; clear a
  box or selection `x`; show what's hidden `eye`; omit and reinstate `circle-minus` and
  `circle-plus`; codes `key-round`; before and after `git-compare`. A request that failed is
  `circle-x`; a warning or a fault `triangle-alert`; no live status `unplug`; waiting for the
  panel `hourglass`; turned off or read-only `lock`; unknown or unchecked `circle-help`; an
  explanation `info`; no search results `search-x`. Links to another page end in `arrow-right`.
  Cancel buttons and badges that only show a value have none. The on-screen keypad's symbols are
  the real one's, so they're exempt.
- **Arm, Part arm, Disarm** (Armed, Part armed, Disarmed), as the panel's own Connect and keypad
  words, never set/unset. Times go through `formatTime`; before-and-after lists through `DiffList`.
- Shared pieces: `PagePanel` frames every page (its own `UDashboardPanel`: navbar, a toolbar from
  its `filters` and `actions` slots, the offline banner and "changes to review"), `CodeInput` +
  `useCodeLockout` for codes, `PanelBusyAlert` + `usePanelBusy` for "the panel isn't taking UDL",
  `useNow` for clocks, `useAreaName` for "Area A · Downstairs".

## Checking the UI

Use the browser pane against the fake panel, at desktop and tablet widths (it's meant for laptops
and a wall tablet). After a UI change, look at the page, not just the tests.
