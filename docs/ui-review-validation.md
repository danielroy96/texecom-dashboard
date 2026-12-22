# Dashboard review follow-up

The numbers below match the [original findings](ui-review.md). The [development setup](development.md) uses a simulated Premier Elite 64. Use a disposable history directory and enable the simulated service’s settings writes, history and tests to repeat the write and restore checks. Update the service first. The dashboard relies on its schema for walk eligibility and field rules, and on its user records for vacant slots.

## Results and repeatable checks

| Finding | Behaviour checked | Evidence |
| --- | --- | --- |
| 01 · Passive walk | Armed and fire zones cannot start a check. None stays empty on updates. Arming or dropping the stream ends listening and marks the result interrupted. Reconnection requires a new start. | Chromium with injected states and events. Unit tests cover shared and missing areas. |
| 02 · Bulk Undo | Toggle Force omit on zones 9 and 10. Undo leaves the second zone’s Omittable flag intact and the queue empty. | Chromium plus unit tests in both orders with a prior draft. |
| 03 · Sending | Delay both replies, press Escape and try to discard. Both reviewed items remain accounted for. Only failures can be retried. | Intercepted browser replies and a three-item unit test with a failure in the middle. |
| 04 · Risk | Accept an area change, add another, reopen review. Approval resets. Selecting another restore item also resets approval. | Chromium with a simulated risk on a two-item comparison. |
| 05 · Conflicts | Rename zone 9 in two tabs. Review the first tab against the second tab’s saved value, reopen the field, then send. | Simulator writes plus unit check of the new expected value. |
| 06 · Users | Stage User 5 and add another. User 6 opens. The code prompt shows saved access and immediate effect. | Chromium up to the prompt. Go tests cover occupied, protected and unknown slots. |
| 07 · Dependencies | Change an Area output type, change its group to System, then return to Area. Sending is blocked while the earlier edit is inactive. Check the paste preview and wireless wiring explanation. | Chromium and service tests for inapplicable fields. |
| 08 · Schedules | Enter 0930. Review shows Period A · On at and 09:30. Pick a holiday from the calendar. | Chromium and service tests covering midnight, 09:05, 23:59, invalid minutes, leap days and clearing. |
| 09 · Status | Disconnect the panel link with the stream open. Full arm is disabled. Drop the stream during a simulated strobe test. Stop remains usable. | Chromium with injected link or stream loss and simulator start and stop. |
| 10 · Search | Search Wireless in Zones. Use global search for Guard Access, Perimeter, Area timers 3, Entry 2 delay, On at, UDL and SIA restore. | Chromium checks and unit tests. Both timer periods appear first for On at. |
| 11 · Report codes | Check the two Wintex tables for zone type or event identity, Contact ID, SIA alarm and SIA restore. | Simulator table inspection. |
| 12 · Accessibility | Enter opens a focused zone and Escape returns focus. Axe reported no violations on the sampled pages and drawers. | Chromium keyboard and automated accessibility checks. |
| 13 · Layout | With the sidebar open at 1024 px, filter Zone attributes 1 and select two rows. Check Edit together and More, including Columns and Read again. | Chromium inspection plus the route sweep. |
| 14 · Event logs | Search for an event present only on a later page. Export before loading it, then search older events. Both include that event. | Intercepted paginated archive plus simulator date picker. |
| 15 · Navigation | Hide the keypad and reload. Use Changed only on a clean topic. Inspect overview shortcuts and diagnostics filters. | Chromium and source inspection. |
| 16 · Tests and restore | Verify the strobe warning. Compare, restore and undo zone 9. Comparing again must show the difference. | Simulator writes plus a Go regression test for replaying the latest change to each address. |
| 17 · Language | Confirm Guard (Interior) on the setup table and find Guard Access (Perimeter) by either name. Check field references and help. | Simulated profile, schema tests and existing firmware and manual evidence. Keyswitch attribute meanings remain unconfirmed, so use the keypad for those attributes. |
| 18 · Sign-in | Return HTTP 403 from the account check. Verify the neutral denial and Use another account. | Intercepted response in the development build. |

## Coverage and limits of the original review

Chromium rendered 33 routes at 1440, 1024, 768 and 390 px. Axe sampled 11 light pages, dark Overview and Bells and sounders, plus the zone, bulk and review drawers. The browser checks used a temporary Playwright harness. The permanent dashboard tests include [editing](../test/editing.test.ts) and [formatting](../test/format.test.ts). Service tests include `internal/api/editing_test.go`, `availability_test.go` and `backups_test.go`.

Dashboard lint, type checking, 75 Vitest tests and the production build passed. The service passed `go test -race ./...` and `go vet ./...`. The build emitted warnings about CSS source maps and bundle size.

No live panel, physical sounders, real Home Assistant sign-in, real user credentials, other firmware profiles or assistive technology sessions were involved. The accessibility sample cannot establish full WCAG conformance.

## Wireless devices and Diagnostics

Run the following checks against the simulated Premier Elite 64 with its example devices and a disposable history directory. The rename and restore steps need settings writes enabled on the simulator.

| Check | Expected result |
| --- | --- |
| Open Wireless devices directly in a short window, then reopen the menu on a phone. | The current page is in view with Find a setting and Show hidden settings. The information button explains why the simulated panel hides four pages, including Reporting. |
| Search for `Z9`, `Device 1`, the device ID, then `Low battery`. Clear the search with Escape. | The first three find Front Door. The warning finds Bathroom. Clearing the search keeps focus in the field. |
| Sort by signal, change from a wide table to a phone layout and reverse the order. | The compact sort control keeps the column and direction. Missing readings stay last. |
| Choose Bathroom in the receiver’s route menu. Focus Front Door, then return to the menu. | Bathroom reaches the receiver via Living Room. Keyboard focus previews Front Door and leaving it restores the selected route. |
| Open Diagnostics and use Sections to reach Wireless. Follow the weakest signal and longest time since a message. | Each link opens the corresponding device’s Health tab. Zone 9 is device 1. An event marked Restore is distinguishable from an active fault. |
| In Wireless devices, rename Zone 9 from Front Door to Entrance Hall in Settings. Review and send. | The name changes in the readings and on the Diagnostics map. Restore Front Door the same way and read it back. |
| Open Raw reply with Enter on both the power card and a device with a receiver report. Press Escape. | The displayed bytes match the service reply. Escape returns to the button and leaves the device drawer open. |

Additional browser checks used modified responses to cover cases the simulator does not normally produce. With two receivers, check that each lists its own zones and the panel’s jamming history appears once. A present but unconfirmed keypad and a lost expander must remain visible. A simultaneous tamper must still show. Fail the second diagnostic read, check that old healthy readings are labelled and old warnings remain visible, then retry. A hidden tab should defer scheduled reads and catch up once on return.

The follow-up covered 33 routes in Chromium and 15 in WebKit. Both engines were used for the focused checks in light and dark modes. The temporary browser harness used a simulated clipboard. The permanent tests cover [sidebar updates and interrupted reads](../test/fitted.test.ts), [diagnostic refreshes](../test/diagnosticRefresh.test.ts), [readings and warnings](../test/diagnostics.test.ts) and [route layout](../test/wirelessMap.test.ts).

## Devices, schedules and panel settings

Use the simulated Premier Elite 64 and a disposable data directory. Check the original settings before each write, review the proposed change, read the setting back, then restore the original value and read it back again.

| Check | Expected result |
| --- | --- |
| Open Keypads and Expanders, search for Hall or Present and select Network diagnostics. | The settings and diagnostic views agree on the device number and status. An unavailable device read shows Unknown. It still leaves the settings accessible. |
| Set Keypad 1’s first input to Front Door on the simulator. | The picker identifies Zone 9. The link opens that zone and a warning asks you to check the mapping. The zone name is searchable after saving. |
| Change an expander’s location text and move the volume choice one step with the arrow keys. | The draft shows both changes. The original and new values appear together in Review. |
| For control timer 4 select Holidays on A · On, then Mon–Fri. Set the time to midnight. | The entry shows 00:00 and Mon–Fri + holidays. The other three times keep their own selections. Searching for 00:00 excludes unused midnight slots. |
| Set two holiday dates out of order. Search by date or weekday, sort and try the same date in two slots. | Sorting follows the calendar. The duplicate warning identifies the other slot. Selecting a whole date counts as one edit. |
| Edit a holiday in two tabs. In the second tab change the month and send. In the first tab read the panel again. | Review shows the original date, the saved date and the draft. Try each conflict resolution in separate runs. Keeping the draft replaces the expected values for the whole date. |
| Compare By section and Keypad order, then search for System config 05. Open a topic with several menus. | Every setting remains available. The search finds the setting itself. On this page and Sections move focus to the chosen section, including where two menus share a heading. |
| In Device timers stage Two steps for Keyfob arming, then undo. | The second step’s availability note follows the draft. No arming operation takes place. |
| In Clock use Read again and open the clock details. | Both the current panel time and the related settings refresh. Reading the time does not set the clock. |
| In Keypad text find the service message by its saved content. Paste two lines on line 1, then use Preview. Enter a character outside printable ASCII. | The editor asks before replacing both lines. Leading spaces are preserved. Review identifies the line and character and blocks sending until the text is corrected or discarded. |
| Resize the settings tables with the sidebar both open and closed. Include long zone text and several attributes. | The default columns fit. At the left edge there is no vertical divider. If extra columns require scrolling, a separator appears only while columns are moving under pinned cells. |

The follow-up browser checks covered 33 routes in Chromium and WebKit. The extra cases used local responses with long names, several zone attributes and unavailable diagnostic readings. The panel writes used the simulator’s original schema and data. The browser checks included keyboard navigation, clipped controls and automated accessibility scans. They did not include physical keypad testing.

See the regression tests for [device readings](../test/diagnostics.test.ts), [schedules](../test/schedules.test.ts), [menu references](../test/settingLists.test.ts), [panel text](../test/panelText.test.ts) and [staged edits](../test/editing.test.ts).

## Overview and panel status

Use the simulated Elite 64 and a disposable service with control and Chime enabled. The dashboard requests the optional status events on the existing event stream. Earlier services still supply the periodic full status read.

| Check | Expected result |
|---|---|
| Toggle simulated detector activity with `-activity 6s`. | Areas follows the panel’s readiness flag as the detector opens and clears. Status updates do not add duplicate entries to Live events. |
| Watch Living Room open and clear at 320 px wide. Follow its shortcut from Areas. | The name, zone number and status fit above the controls, the keypad stays still and focus moves to Zone 10. |
| Press Chime on the virtual keypad, then restore it from the Areas switch. | Each action results in one command and a fresh reading of the switch. |
| Leave Overview and return with delayed clock, alert and Chime reads. Fail the reads and retry. | The previous readings stay visible. Controls wait for current data and the affected cards provide a retry. |
| Save a wired keypad selection, reload and fail the keypad list read. | The keys remain disabled. Retry restores the saved read-only selection. |
| Delay or fail the settings schema with live status available. Repeat with an initial failure of the state read. | Overview can receive events independently of the settings. Settings pages and the first status screen each offer a retry for the missing data. |
| Stop the simulator during an arm confirmation, leaving the service running. Restart it with `-after-alarm -system-flags 1,8 -clock-drift 92s`. | The command is unavailable during the outage. On reconnect the panel is read again. System alerts explains the engineer reset, mains fault and service notice. Full and part arming wait for the reset. |
| On a fresh simulator, arm, reload during exit, then disarm. Repeat for Part arm. | The exit delay stays visible. Reloading mid-exit does not restart the countdown. Sending changes waits until every area is disarmed. |

See the tests for [panel connections](../test/panelConnection.test.ts) and [cached readings](../test/panelRead.test.ts). Mixed area states and delayed or failed replies were exercised with local browser fixtures. All commands used the simulator.

## Bulk editing

| Check | Expected result |
|---|---|
| Select Front Door, search for room, then tick Living Room. Toggle the header checkbox twice. | The header shows a dash, then a tick, then an empty box. Front Door stays selected outside the filter. Deselect hidden removes only the hidden selection. |
| Choose Front Door and Living Room and find Omittable in Edit together. Turn it on and open Changed on 1 of 2. | Only Front Door is listed. Edit Remote test as well. Changed only shows both settings. Undo Zone attributes 1 leaves the two Remote test changes in Review. |
| Stage an individual edit before opening Edit together. Undo a bulk edit after a read reorders the rows. | Earlier edits and the original expected values stay with their item numbers. Fresh panel readings of other fields stay intact. See the [editing tests](../test/editing.test.ts). |
| Show all outputs and select all 102. Open Selected, then toggle User test and open the list of affected outputs. Undo without sending. | Both long lists support keyboard scrolling. Review all counts the staged settings across the dashboard. |
| Reload with the 102 outputs staged. Repeat with the previous storage format. Simulate a full session store on the next edit. | Both formats restore the settings. A failed save clears the outdated copy, retains all current edits in memory and warns before a reload can lose them. |

## Review and send

| Check | Expected result |
|---|---|
| In Edit together for zones 9–11, choose Chime 1 and toggle Remote test. Discard just Remote test for each zone in Review. | The count drops from six changes to three. Only Chime appears in the requests. |
| Delay the first reply and return a busy response for the second request. Try Escape while sending. | The drawer stays open during the send. The first item is saved, the second reports the busy action and the third stays unsent. Checking the panel and retrying sends only the remaining pair. Restore all three to Off and read back. |
| With intercepted replies, signal an exit delay while the first request is in progress. Then signal disarmed, followed by a lost connection. | The other two requests stay unsent. The footer explains why sending is blocked. Disarming enables a manual retry. Losing the link disables it again. |
| Lose a reply after the simulator accepts a change. Allow an automatic update, then repeat with a stale response and use Check panel values. | Review identifies the matching value on the panel. Remove from review clears it without another write. |
| Set different chime tones for Front Door in two browser sessions. Send from one. | The other shows the previous, current and proposed values. Use panel value drops the draft. Keep my change updates the comparison and requires a separate Send. Restore Off. |
| Change the group of the first two panel outputs from Area to Door control. Follow Choose door. | The incompatible numbers block sending and the link opens the applicable setting on the right output. Discard without writing. |
| Change two disabled ARC protocols to Fast Format. Accept the risk, discard one ARC, then accept and reopen Review. | Both changing the selection and reopening Review require a new acknowledgement. Discard without writing. |
| With six settings across three zones, use Find to jump to Remote test. Repeat with 102 output changes and jump to X-10 output 8. | Enter opens the selected field. Discarding the last output moves focus to the preceding card. Closing the drawer focuses Review. Clearing the final draft returns focus to Edit together when the rows are still selected. |

The busy reply and lost responses were simulated in the browser. The successful writes, readbacks and competing edits used the simulated panel. The [editing tests](../test/editing.test.ts) also cover service interruptions, partially written settings, changed dependencies and the expected values sent on retry.

## Visualisations

Exercise the views against a disposable simulated Premier Elite 64. The checks used Chromium and WebKit, both themes, widths from 320 to 1,440 pixels, keyboard navigation and touch emulation. Use a separate archive for repeated arm and disarm tests.

| View | Check | Expected result |
| --- | --- | --- |
| Overview | Full arm, trigger entry, wait for second entry and reload. | The countdown follows the reported phase. A reload without a start time keeps the phase and drops the estimate. |
| Part arms | Stage a Part 1 omit flag. Compare Areas with the confirmation on Overview. Omit and reinstate a zone on the simulator. | The editor labels the unsent preview. The arm confirmation uses the saved settings and live omissions. |
| Alarm sequence | Choose Entry/Exit 1 and 2. Compare a full and part arm. Open a short interval by keyboard and by touch. | Elapsed labels fit the plot. The popup gives precise times even where the display compresses a long delay. |
| Schedules | Set an overnight timer, a one-minute period ending at midnight and two holiday slots for one date. Open 29 February 2028. | Day details keep exact times and link to the right timer. Both holiday slots are selectable. Unsent edits are labelled. |
| Settings history | Select a day with many changes and search for a specific number. Repeat with a failed write among successful ones. | The selected entry opens in the right tab. A group with a failure remains distinguishable. |
| Output map | Watch a simulated digi output switch. Search for its trigger and open a destination. Include outputs without a known bit. | The map and list agree. Unknown state stays distinct from Off. The warning about unverified status bits stays visible. |
| Day timeline | Full arm and part arm, disarming after each. Compare the exact end times with the system log. Interrupt the panel connection and refresh. | Disarming closes each period. Missing history stays unknown and the disconnected panel is never asked for a fresh log. |
| Day timeline | Supply clustered events, a cut-off archive, different recorder gaps and both UK clock changes. Fail each source independently. | Each event is selectable. The available source remains usable. The request covers 23 or 25 hours on the clock-change dates. |
| Wireless history | Compare a single service sample with longer recordings. Change range in the drawer, switch readings, filter the list and retry a failed refresh. | Both views share the range. Gaps and brief dips survive averaging. The most recent value matches the last recorded sample. |
| Voltage history | Omit the latest battery interval, change the range during loading, then fail the recorder request and retry. | No older battery reading is assigned the supply timestamp. A different period’s graph never appears under the new range. |
| Current history | Provide enabled, disabled and renamed sensors in the Home Assistant registry. Switch measurement while recording the requests, then try each sensor alone. | The selector appears only when both measurements are available. Each request asks for just the selected sensors and explicitly requests V or mA using the [recorder units parameter](https://github.com/home-assistant/core/blob/dev/homeassistant/components/recorder/websocket_api.py#L69-L132). The legend stays put over missing intervals. |

The simulator supplied live state, panel logs, settings, real test writes and initial wireless readings. Longer signal and temperature series, Home Assistant WebSocket responses, dense event clusters and selected failures were local browser fixtures. These checks do not establish sensor accuracy, physical output mapping or compatibility with a particular live Home Assistant installation.

The [visualisation review](visualisation-review.md) covers the other settings and diagnostic data, including proposals for Users, alarm receiving centres and Zone activity.

The production build was also run on loopback against the simulator with a local Home Assistant WebSocket fixture. Both browsers opened 34 routes, including System config, System options and System timers. The sweep checked for page overflow, clipped controls, empty pages and browser errors. Separate interaction checks exercised the part-arm comparison, sequence details, output map, voltage and current selection, Day timeline and grouped settings changes.

- Check **Day timeline** with today’s date and Wednesday, 30 September 2026 at widths from 320 to 1,344 pixels. The day controls, date and **Read again** stay on one row. The heading retains the full date when the visible month is abbreviated. Check Yesterday and Day after, then select an event by touch.
- With the service’s masked fields enabled, open Users and Communications. In Settings history, supply a test value in 28 simulated code changes, including one failure. The chart’s accessible names and descriptions omit the value. Searching for it in the group picker and Changes finds nothing. Searching by change number still works.
- Press End after loading today and after **Read again** with both log and recorder data. When the two cutoffs are less than a second apart, the cursor selects the earlier instant, which both sources cover. Delay each source in turn by several seconds. Both times should appear and the older track should read **Not known** at the newer cutoff. Disconnecting the simulator should leave available recorder history usable.
