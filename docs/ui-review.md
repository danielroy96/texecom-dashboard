# Texecom dashboard UI and usability review

19 December 2026 · Premier Elite 64 · Dashboard `750c284` · Service `70d5751` · Nuxt UI 4.13.1

**Keep the dashboard’s structure. Prioritise trust in what the screen says will happen.** The topic pages, keypad references, named areas, searchable choices and shared before/after view make this a capable configuration tool. The most consequential problems arise when the operator changes their mind, edits several items, or works with an uncertain panel state.

## Release priorities

| Order | Fix first | Completion check |
| --- | --- | --- |
| P0 · 01 | Passive walk test can invite an unsafe check | Only eligible zones in known disarmed areas can be included. Loss of eligibility stops the guidance. |
| P0 · 02 | Bulk Undo can introduce a different change | Undo restores each item’s own prior draft, including mixed flags. |
| P0 · 03 | Undo and Discard remain available during a send | The visible queue and requests agree at every step, even on a slow connection. |
| P1 · 04–09 | Risk acknowledgement, conflicts, users, dependent fields, schedules and live state | Every action identifies its target, current value, scope and timing. |
| P1 · 10–13 | Search, report codes, contrast and tablet layout | Installers can find the right field and read and act on it at the intended widths. |
| P2 · 14–18 | Logs, navigation, feedback, terminology and sign-in | Repeated workflows become shorter and the copy describes what the application knows. |

P0 items should block release of the affected workflows. P1 items should follow in the next usability pass. P2 items can ship independently. Dashboard component and composable paths below are relative to `app/components` and `app/composables`. The evidence distinguishes browser observations, simulated edge cases and source inspection.

## Actions and recovery

### 01 · P0 · Make the passive walk test safe to follow

**Simulated state.** With Area A marked Armed and an extra Fire Alarm zone, **All** selected five of five and **Start** remained enabled. The page said “Nothing sounds and nothing is armed” and invited the operator to open every door. Its footer excluded fire zones in words only. This screen listens for events. It does not place the panel into its own test mode. The panel’s actual walk test has a disarmed prerequisite in [INS176-15, p. 131](https://cdn.connectec.uk/uploads/datasheets/PremierEliteSeriesInstallationManual.pdf#page=131).

- Rename the action **Start listening** and introduce it with “This check records live zone activity. Normal alarm operation continues.” Direct users to the panel’s Walk Test for the engineer procedure.
- Use one eligibility list for defaults, **All eligible**, individual controls and Start. Obtain eligibility from the service where panel rules are needed. Show exclusions and reasons. Require fresh area and connection state, and pause instructions if an area arms or data goes stale.
- Use **Activity detected** and **No activity recorded** in the printable result. A dropped stream or missed event cannot establish detector failure. Keep the existing dropout warning.
- Test a shared zone, a non-walkable zone, missing area data, reconnect and an area arming mid-check. **None** must stay empty across state updates. The current watcher repopulates any empty selection.

Source · `app/pages/walk-test.vue` (WALKABLE, chosen, start and the selection header).

### 02 · P0 · Restore each zone’s own settings on bulk Undo

**Reproduced.** Select zones 9 and 10. Zone 9 has no Zone attributes 1 flags and zone 10 has Omittable. Choose **Edit 2 together**, tick **Force omit**, then **Undo**. Review still proposes changing zone 10 from Omittable to None. No send is necessary to see the error.

`BulkEditor.vue` displays the first record and passes its original value to `FieldControl.vue`. An edit or Undo then assigns that complete value to every selected record. The warning about differing values does not tell the operator that Undo can also overwrite differences.

- Render a separate `UCheckbox` with an indeterminate state for each mixed flag. Apply only the bit that changed to each item. Offer explicit whole-list replacement separately if needed. For scalar fields show **Mixed values** until the user chooses a value.
- Snapshot each item’s effective value on opening. **Undo bulk edit** should restore those values, including earlier unsent edits. Show the count affected and any selections hidden by filters.
- Repeat in reverse order and with a prior draft on one zone. After Undo the review must exactly match the pre-bulk review.

### 03 · P0 · Keep a send in progress consistent with its review

**Reproduced with delayed, intercepted replies.** Stage names for Areas A and B. Send, then press Undo for B while A is pending. B disappears. Requests are still attempted for both A and B. The test returned errors locally, so neither area was written.

`useChanges.send` iterates a shallow copy. `ReviewChanges.vue` marks only the send button busy. Snapshot the reviewed payload and make the queue immutable until completion. Disable Edit, Undo and Discard for queued items across the app. If dismissal is allowed, keep progress visible and prevent conflicting edits. Use `UProgress` and one of **Waiting**, **Sending**, **Saved** or **Failed** per item. Never imply that a submitted write can be cancelled.

Test delayed success, a failure in the middle, closing the drawer, a second send attempt and retries. Successful items must stay saved, failed items must retain their reasons and new drafts must survive.

### 04 · P1 · Tie risk acceptance to the exact changes

**Reproduced.** Stage Auto part arm for A, accept the risk, close review, then include C. Reopening shows the checkbox still ticked and Send enabled. Both review and restore watch only a yes/no `risky` value. By inspection, changing the restore selection can also retain approval.

Reset acceptance when a target, value, risk, comparison source or selection changes. Keep risk text visible on touch screens before editing. Replace “They were kept out of reach until now” with **Review the effects listed below each change**. Require a fresh check after any change to the reviewed scope. See `ReviewChanges.vue`, `backups.vue` and `AreaOptions.vue`.

### 05 · P1 · Resolve conflicts where they occur

**Reproduced on the simulator.** Two tabs edited Zone 9 from Front Door. B saved Sample B. A’s Sample A was correctly refused. After **Read again**, the editor showed “Was Sample B” while review still labelled Front Door **On the panel**. Retry had no new basis for success.

On conflict, read the affected item and show **When editing began**, **Now on panel** and **Your change**. Offer **Use panel value** or **Review my change against the new value**. Keep the service’s expected-value check. Never silently replace its baseline. Clear old errors when resolved. Make Edit reopen the exact record and field, including a hidden row. Today it links to a table filtered by the first field’s label. Label group-level Undo **Discard changes to this item**.

Source · `useChanges.ts`, `ReviewChanges.vue`, `DiffList.vue`, `format.ts → settingPlace`.

### 06 · P1 · Distinguish new users from existing people and drafts

**Reproduced.** Add a user, type Sample, dismiss the drawer, then choose **Add a user** again. The same User 5 opens with the draft name. The Named filter still hides it. By inspection, a blank name is also the sole vacancy test after slots 0 and 1, even if a code, tag or keyfob is present.

Ask the service which slots are available. Reserve staged slots, keep them visible as **Pending** and offer **Continue User 5** separately. Apply the same draft handling to suites and holidays. Test an unnamed user with a tag and two new users before sending.

The shared editor promises staging, yet **Set code** and **Clear code** call the service immediately. The prompt says “Typed here once” above two entry fields. Name the user and number, show which permissions are currently saved, and separate **Set code now** from staged access changes. Refresh the user table after success. Keep codes out of review, history values and storage. See `[resource].vue`, `format.ts → VIEWS.users` and `UserCode.vue`.

### 07 · P1 · Carry dependencies through every editing path

**Source inspection.** The single editor evaluates conditions against staged values. Bulk edit, copy/paste and table cells use saved values for applicability. Changing Output group can leave the old type visible in one place, hide a previously staged field in another and leave it queued. A filtered editor can also paste changes outside the visible subset.

Build one effective record for display and preview, with conditions supplied by the schema. Show **On panel** beside any saved summary that cannot yet be recomputed. Preview pasted differences and explicitly resolve inapplicable drafts. Test Area → System → Area outputs, a Custom Alarm zone changed to another type and copying between wired and wireless zones. Keep the service authoritative for writes. See `ItemEditor.vue`, `BulkEditor.vue`, `useCopy.ts` and the resource table.

### 08 · P1 · Show actual schedules in the editor and review

**Reproduced.** Control timer 1 accepted 930 and 1265 into review as “930 hhmm” and “1265 hhmm”. Both rows said “On at” with the same reference. The table only summarises period A and its on-days. A timer using period B alone can look empty. No invalid time was sent.

Use `UInputTime` in 24-hour mode with minute precision, preserving the service’s HHMM representation. Render **Period A · On at · 09:30** across search, diff, history and restore. Validate minutes in the UI and service. Show both periods and their separate on/off days. Use `UInputDate` with `UCalendar` for a complete holiday date and **Clear date** for the panel’s empty value. Explain the Holidays exception for individual timer day masks.

Test midnight, 09:05, 23:59, invalid minutes, leap days, a cleared date and a period B-only timer. See `FieldControl.vue`, `format.ts`, `DiffList.vue` and service `internal/memmap/elite64.go`.

### 09 · P1 · Distinguish last known state from live status

**Simulated link loss.** The offline banner appeared alongside Disarmed, Live, Connected and an enabled Full arm button. A connected browser stream can coexist with a disconnected panel. This check held the last state and stream constant. It did not attempt an arm or test what the service would accept.

Show **Panel offline · Last update 08:49** and label stale values explicitly. Keep the reconnect state for the browser separate. Require a fresh state for normal commands and preserve explicit recovery guidance. Use **Unknown** for missing mains data as Diagnostics already does. The overview currently falls back to On. Test missing readings, lost stream, lost link and recovery on every page. See `PagePanel.vue`, `index.vue`, `usePanel.ts` and `AreaControls.vue`.

## Finding and reading settings

### 10 · P1 · Take search results to the right setting

**Reproduced.** Search Zones for Wireless. The four visible Wireless rows disappear because the accessor returns an empty string for inapplicable wiring. The live Now column also lacks a searchable value. Global search finds Zone wiring, but opening a wireless zone says “No settings match”. **Guard Access** ranked a keyfob setting first. **On at** produced two identical entries. **Area timers 3** correctly found Entry 2 delay.

Index the same display text used by the table. In `UDashboardSearch`, prioritise exact names, references and approved synonyms ahead of fuzzy help matches. Include section, item and option context. Use a stable resource/field key in the link and an optional item number. Preserve free-text filtering separately. When a field is inapplicable, explain why and provide **Show all settings** inside the drawer. Ensure the active sidebar branch opens on direct navigation, even for hidden resources.

Source · `app.vue`, `format.ts → matches / settingPlace`, `ItemEditor.vue` and `pages/settings/[resource].vue`.

### 11 · P1 · Give report codes their own tables

**Reproduced.** Zone report codes and Event report codes use a column called Output, display headings such as UNUSEDS and KEYPAD MEDICALS, and hide the codes until a row is opened. The generic table treats all resources with names as banks of physical outputs. The pages are easy to miss when no alarm receiving centre is configured.

Define views for both resources in `format.ts`. Group only actual output banks. In [UTable](https://ui.nuxt.com/docs/components/table), pin **Zone type** or **Event**, then show **Contact ID**, **SIA alarm** and **SIA restore** with the relevant bypass columns available. Preserve leading zeroes and protocol-specific wording. Identify these as Wintex settings. See [INS176-15, pp. 116–118](https://cdn.connectec.uk/uploads/datasheets/PremierEliteSeriesInstallationManual.pdf#page=116) and service `docs/memory-map.md`, Reporting codes.

### 12 · P1 · Fix shared semantic colours and accessible names

**Measured in Chromium with axe.** Light mode returned contrast findings on all 11 sampled page surfaces. The Overview’s Disarmed badge measured 2.03∶1, amber text on a pale warning 1.78∶1 and dimmed reference text on white 2.63∶1. Dark Overview cleared automated contrast checks, while Bells and sounders still had seven flagged elements. Target [WCAG 2.2 AA contrast for normal text](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) of at least 4.5∶1.

- Adjust semantic foregrounds and subtle variants centrally in `app.config.ts` and `main.css`. Keep blue for actions, purple for armed, green for healthy, amber for attention and red for faults or destructive actions. Use readable text with an icon and softer background. Avoid fading the entire unused field, including its explanation.
- Give the snapshot combobox in Backup and restore and the history listbox accessible names tied to their headings. Verify the actual role-bearing element in the accessibility tree. Axe also flagged eight digit/letter keypad labels. Check those with voice control before changing the short numeric names.
- Distinguish **Part arm Area A** from **Keypad Part arm** and name each test’s Start button for assistive technology. Provide an operable popover or visible description for information now confined to hover, especially risk consequences and readiness reasons.
- Preserve existing keyboard behaviour. Enter on a focused zone row opened the drawer, Escape returned focus to the row.

### 13 · P1 · Keep essential actions visible at tablet widths

**Reproduced.** At 1024 × 768 with the sidebar open, a Zone attributes 1 filter and two selected rows pushed Columns partly out of view and Read again beyond the edge. At 390 px, eleven resource toolbars and Event logs scrolled sideways. Three pending edits reduced the Area options title to a sliver. Loading Zones at 768 px and widening also left the tablet column defaults in place.

Use available panel width to adapt `PagePanel.vue`. Keep the primary action visible, move secondary actions into a labelled `UDropdownMenu`, wrap filter chips onto their own row, and shorten the review button to **Review (3)** with a full accessible name. Preserve pinned identity columns and let only the table scroll horizontally. Recalculate defaults on resize without undoing manual column choices. Test a long label, an expanded sidebar, a date range and pending edits at 768 and 1024 px. Treat 390 px as a secondary target.

## Everyday workflows and copy

### 14 · P2 · Give the event log one search scope

**Simulated paginated archive.** A zero-match search says “No events match” with a smaller note about the three loaded events. Export is disabled even though its handler searches the whole date range once available. The event list filters the raw timestamp instead of the date shown on screen.

Prefer one service-side query for results, count and CSV. Until then say **No matches in 3 loaded events** and provide **Search older events** or a range export independently. Use `UInputDate` with a calendar popover and presets for Today and Last 7 days. Show panel time and distinguish archived events from those still on the panel. See `log.vue → filtered / exportCsv`.

### 15 · P2 · Shorten the path to exceptions

The Overview has a clear area row, a recognisable keypad and useful named Part arm choices. At 1440 × 900 only the start of Zones in use is visible. At tablet widths, power and live events follow the whole left column. Keep alerts first, then a compact **Open / omitted / faulted** summary linked to the affected zones. Offer a remembered `UCollapsible` keypad with a clear read-only label for physical keypads.

In Diagnostics, keep the power and network summary, provide section links for Wireless, Zone activity and Outputs, and add **Needs attention** filters. Surface **Not reported** separately from **Off**. In long settings pages, retain topic and keypad navigation, add a compact section index and offer **Changed only**. Use `UAccordion` for optional details and expand the target when navigating from search. Keep active warnings visible.

### 16 · P2 · Make test and restore actions describe their consequences

- **System tests.** The strobe dialog describes a visible flash then asks the operator to acknowledge it will be heard. Use **I understand the strobe will be visible outside**. Tailor the bell, speaker and output prompts to the selected devices. Keep the duration, automatic stop and prominent Stop action. Test the running state with an interrupted connection.
- **Walk results.** An immediate finish displays 1 min. Use elapsed seconds or **Under a minute**.
- **History and restore.** Keep the `UStepper`, `UFileUpload`, shared differences and item selection. Replace **Put back…** on a snapshot with **Compare and restore…** and the final action with **Restore 3 items**. Label the sources **Selected backup** and **Latest panel snapshot**, include timestamps and explain when a fresh read is required. Keep the warning for a standalone TDF file and the distinction between a Wintex account and factory defaults. The Wintex guide INS549-3, pp. 12–13, calls the import action Restore Account Data.
- **Empty states.** Replace “No control timers has days” with **No control timers have days selected**, and “No holiday dates dated” with **No holiday dates configured**. Supply explicit empty text in each resource view rather than deriving sentences from switch labels.

### 17 · P2 · Use panel names and teach the distinctions

Keep the existing **Full arm**, **Part arm**, **Disarm**, **Omit** and **Reinstate** vocabulary across actions, help and review. Avoid slipping into “full set or part set” in Auto part arm risk text. Preserve exact panel event text and named part arms when displaying records.

| Context | Recommended wording and behaviour | Basis |
| --- | --- | --- |
| Zone type 3 / 4 | In setup use **Guard (Interior)** and **Guard Access (Perimeter)** for this profile. Index both pairs. Keep raw Connect names in protocol records. Show route behaviour and the part-arm distinction in help. | [INS176-15 p. 57](https://cdn.connectec.uk/uploads/datasheets/PremierEliteSeriesInstallationManual.pdf#page=57) and service `internal/connect/tables.go`. The two vocabularies differ. Check regional firmware before making these universal. |
| Area timers 2, 3, 4 | Keep **Entry 1 delay**, **Entry 2 delay** and **Second entry delay** distinct. The Entry 2 help currently mentions only the attribute. Name the Entry/Exit 2 zone type as well. Explain that Second entry delay follows expiry of an entry timer. | [Area programming, p. 61](https://cdn.connectec.uk/uploads/datasheets/PremierEliteSeriesInstallationManual.pdf#page=61) and service `elite64.go`. |
| Zone attributes | **On test** means eligible for an area soak test. Show actual area test status separately and link to System tests. Confirm the alternate attribute meanings for momentary and latching keys before presenting generic detector flags for types 15 and 16. | [Zone attributes, pp. 58–59](https://cdn.connectec.uk/uploads/datasheets/PremierEliteSeriesInstallationManual.pdf#page=58) and [Soak Test Areas, p. 136](https://cdn.connectec.uk/uploads/datasheets/PremierEliteSeriesInstallationManual.pdf#page=136). Keyswitch mapping needs firmware confirmation. |
| Bell control | Preserve **Global bell delay** and **Bell delay**. Show the controlling **System config 05** beside inactive area timers. Fix the generic arming dialog’s promise of an exit delay and tones when instant or silent modes may apply. | Area timers, System config and Area options in the service schema. |
| Communications | Expand **Alarm receiving centre (ARC)** and **Upload/download (UDL)** on first use. Preserve Contact ID, SIA, Ricochet, SAB and SCB as technical names. Explain unfamiliar terms on demand. | The dashboard already exposes these settings and protocol names. |
| Hardware visibility | Replace “Show settings for things not fitted” with **Show hidden settings**. Explain **3 pages hidden because no ARC is configured**. Recheck after relevant writes. | `useFitted.ts` combines absent hardware, unlearned devices and unconfigured reporting, and checks once per sign-in. |

Of 299 field definitions, 41 had neither field help nor option help, including 38 in System config. Six System text fields lacked a reference. Start with zone wiring, engineer access, code tamper handling, reporting and keyfob actions. Some simple choices need no prose. Add missing definitions and verified aliases to the service schema so search, review and the editor agree. Distinguish a manual section from a keypad menu number and a Wintex-only field. Preserve unknowns such as the seismic abbreviation until verified.

### 18 · P2 · Make sign-in errors accurate

**Source inspection.** The sign-in title says Alarm settings while the application is Texecom Dashboard. The same 403 screen tells both non-admins and admins excluded by the allowlist that they are not administrators. Use **This account doesn’t have access to Texecom Dashboard** with **Use another account**. Keep the signed-in device reminder. See `SignIn.vue`, `useAuth.ts` and `server/middleware/auth.ts`.

## Nuxt UI implementation order

The templates already reference 45 distinct Nuxt UI components. Keep the dashboard shell, search, tabs, slideovers, shared diff tables, form fields and specialist keypad. The most useful additions are targeted.

| Build | Use | Verify |
| --- | --- | --- |
| Shared editing and review | Mixed `UCheckbox` states, field errors in `UFormField`, `UAlert` for conflicts and `UProgress` for sends | Add unit tests for per-item Undo, dependency changes and draft identity. Add browser tests with delayed and failed requests. |
| Accessible presentation | Semantic theme overrides, named controls, `UPopover` and responsive `UDashboardToolbar` actions | Run axe in both themes plus keyboard, touch and zoom checks on populated and empty pages. |
| Precision controls | `UInputTime`, `UInputDate`, `UCalendar`, `UForm` validation and a shared value formatter | Round-trip panel values and preserve explicit unset states. Compare editor, review, history and restore labels. |
| Discovery | `UDashboardSearch`, section links, `UTable` visibility and resource-specific columns | Run a golden set of installer searches, including acronyms, manual numbers, conditional fields and duplicate labels. |

## Coverage and limits

Chromium via Playwright, local simulated Elite 64 V6.06.02LS1. All 33 routes were rendered at 1440 × 900, 1024 × 768, 768 × 1024 and 390 × 844. The sweep resized a loaded page. Zones was also loaded directly at tablet width. Light mode was the baseline. The automated sample comprised the seven operations and records pages, Zones, Users, System config and Bells and sounders. Dark mode checks covered Overview and Bells and sounders.

- **Operations and records** covered Overview, Diagnostics, Walk test, System tests, Event logs, Settings history and Backup and restore.
- **19 schema resources** covered Zones, Areas, Area options, Arm suites, Users, Keypads, Expanders, Wireless devices, Outputs, System timers, System config, System options, Control timers, Holiday dates, Text, Communications, Alarm receiving centres and both report code pages.
- **Seven topics** covered Bells and sounders, Zone behaviour, Arming and omitting, Clock, Reporting, Device timers and Keypads and power.
- **Evidence** includes browser interactions, axe checks, a simulator-only zone rename, conflict and snapshot comparison, and mocked armed, disconnected, delayed and paginated states. The manual and service’s firmware and Wintex findings informed targeted terminology checks, including `docs/memory-map.md` and `docs/wintex-files.md` in texecom-service.
- **Limits** include no live alarm, real Home Assistant sign-in, credential changes, physical sounder or output tests, production restore, alternate panel models, hardware tablet, screen reader session or moderated user study. This review did not independently re-derive firmware strings or validate every option. Automated checks alone cannot establish accessibility conformance.
