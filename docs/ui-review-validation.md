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
