# Where another visualisation would help

22 December 2026 · Simulated Premier Elite 64 · [Validation notes](ui-review-validation.md#visualisations)

**Start with Users.** The most valuable unanswered question is which users have a particular action enabled for each area. Installations with multiple alarm receiving centres would benefit from comparing their reporting settings next. The quickest improvement is a set of small comparison bars beside the activation counts in Diagnostics.

The review covered 34 routes, including the seven topic pages and the three underlying system settings pages, plus editing, Review and send, and restore previews. The simulator exposed 301 fields across 19 resources on service `32761b5`, including the two newly masked password fields in Communications. The counts below describe this test panel. Use the connected model’s schema, including its area names and the fields it supports.

## What changed in the existing views

| View | What an operator can check |
| --- | --- |
| Overview and Areas | The current entry or exit phase, whether a countdown can be estimated, and the difference between saved part arms, live omissions and unsent settings. |
| Bells and sounders | Exact times for the entry delays, bell, alarm abort and confirmation even where the diagram compresses a long interval. |
| Control timers and Holiday dates | All periods for a day, including overnight periods, and every slot sharing a date. An unsent edit stays identifiable. |
| Settings history and Day timeline | Individual records within a cluster, including failures. Gaps and incomplete logs remain visible. |
| Diagnostics and Wireless devices | Which outputs share a trigger, whether a state is known, and how signal or temperature varied. Missing samples break the line. |
| Power over time | Panel supply and battery voltage, or panel current and battery charging current. The service already publishes all four sensors. The graph requests only the selected measurement from Home Assistant and uses separate V and mA scales. |

## Three proposals using existing data

### 1. Compare user permissions by area

**Question** — Which users have Disarming enabled for Area B, and what restrictions apply?

Add an optional **Area access** view to Users. Keep the list as the default and preserve its search and **In use** filter. Put an action selector above the table for Arming, Disarming or Omitting. Use one row per user and one column per area. Selecting a name should open the existing user editor. On a narrow screen allow a single area to be selected.

- All 50 slots on the simulator carried area assignments. Only five met the existing [in-use rule](../app/utils/format.ts). A name alone can put a slot in this list. Where the panel confirms that the slot has no credentials, flag this separately. Never put code, tag or keyfob values in this view, including its tooltips and accessible names.
- Combine `users.areas` with the corresponding `options_1` flag. User type is inferred from options. Preserve the distinction between an unassigned area, an action switched off and an unknown setting.
- Show local arming or local disarm as conditional on the keypad’s areas. Show dual code and configured locks in the detail. Only show an active restriction if the corresponding live state is already available. Only the first four `time_lock` flags are control timers on this model. The other two refer to the tag and code stages of custom output 2.
- Label this as **Configured permissions**. A check mark cannot promise that a credential will work now. Keep a saved view and clearly mark any preview of unsent changes.

**Acceptance check** — Give a user Areas A and B with local disarm enabled, assign a keypad only to A and set a timer lock. Both assignments must remain visible with the two restrictions. An unused slot with the same area mask must stay out of the default view.

### 2. Compare reports across alarm receiving centres

**Question** — Where are tamper alarms, restores and opening or closing events configured to go?

Offer **Compare reports** beside the ARC list when there are relevant destinations. The test panel had five disabled slots, so a permanent chart would be empty. The current list already summarises each ARC. To check one event across destinations, put each event group on its own row and each ARC in a column. Keep the protocol visible beside each ARC number. Display **Report areas** separately from **Reports**. Either can restrict what is sent.

| Protocol on this model | Comparison |
| --- | --- |
| Contact ID, SIA Level II and other protocols using Reports (2–8) | Show the keypad letters in order with full labels. P Priority alarms, A Normal alarms, O Open and close, B Omit and reinstate, M Maintenance, T Tamper alarms, C Test calls, R Restores. |
| Fast Format (1) | A separate channel view for Reporting and Restoring, channels 1–8 and 9–16. Open/close on uses only channels 1–8. |
| Disabled, unknown or incomplete | Distinguish disabled, not applicable and unknown. Keep the original settings reachable. |

Use the schema’s `used_when` conditions and [the editor’s applicability rules](../app/utils/format.ts). Stored values can survive a change of protocol. Flag zero dialling attempts where applicable. Omit phone numbers, accounts, client IDs and passwords. Keep zone and event report codes in their searchable tables. Each of the 22 zone report rows represents a zone type. A detector’s number cannot identify its report code.

**Acceptance check** — Changing a draft ARC from Contact ID to Fast Format must remove its old report flags from the active comparison without losing them. A selected report group is a setting, never evidence of delivery.

### 3. Compare zone activity in Diagnostics

**Question** — During the same recording period, which zones were busiest and which recorded nothing?

Keep the [Zone activity table](../app/components/ZoneActivityCard.vue). Pair the exact activation count with a thin horizontal bar. Keep **Last active**, **Last alarm**, live state and the existing quiet-zone indicator separate. On narrow screens put the bar on the Activations line. Avoid a second chart above the table.

- Use `diagnostics/zones` and the common `since` timestamp. Scale all bars to the largest known count across the in-use zones before filtering. The same count should keep the same length when searching or switching to **Needs attention**.
- Four zones were in use. All 64 settings slots had an area mask. Prefer the service’s diagnostic rows. Hide the scale when counting is off or there is no meaningful comparison. Show an explicit zero for a known zero and **Not recorded** for a missing count.
- Keep the existing note about the start time, persistence and the difference between these service counts and the keypad’s View Act. Counts. Leave the bar out of the accessibility tree because the count is already readable. No percentage, health score or forecast is justified.

**Acceptance check** — Compare 40, 10, 0 and an unknown count. Filter out the busiest zone and confirm that the bar for 10 remains a quarter width. A zone with no recent activity may simply be rarely used.

## Further opportunities and limits

| Screen | Useful addition | Boundary |
| --- | --- | --- |
| Areas, Zones and Arm suites | A comparison by area for zones, suites, keypads and expanders. Offer **Differences only** for the 40 Area options, alongside the existing per-area editor. | Reuse the layout and saved/unsent distinction of [Part arms](../app/components/PartArmCoverage.vue). Show what belongs to an area separately from its live state. Avoid counting unused slots or treating an empty suite as an error. |
| Schedules and Device timers | Select an area or user in the weekly schedule to see which timers can affect it. Mark arm on switch-on, disarm on switch-off and lockout while on. | The weekly legend and output map already list assignments. Use `outputs.control_timers` for saved actions and label incomplete reads. Resolve draft changes separately. Holiday settings and the previous day can change a midnight state. A timer event cannot prove an area armed. |
| Network devices | Group keypads and expanders by network and address on larger panels. Link keypad inputs to their mapped zones. | Show present, confirmed, missing and communication errors only where reported. The panel supplies addresses. Cable routes and physical positions are unknown. Keep the existing Ricochet route map for wireless links. |
| Walk test | For large selections, a numbered grid could highlight selected zones still awaiting their first activation. Link each tile to its existing row. | Keep the current progress summary for small sets. Use the first event and count from this session, mark interrupted sessions incomplete and preserve all eligibility checks. |
| Event logs | An activity calendar could help locate a busy day before opening Day timeline. | Defer until results cover the whole requested period. A page of 200 events is a sample. Group in panel time, keep the three log types separate and distinguish a confirmed zero from a missing day. |
| Power over time | Add a mains-off band if reliable mains history is available for the same interval. | Use the recorded mains state. Home Assistant may retain less binary history than voltage statistics. Leave uncovered time unknown. Voltage alone cannot establish an outage or remaining battery life. |
| Backup and restore, bulk editing, Review and send | On very large comparisons, use per-section counts as jump links to included and held changes. | Retain the exact differences and total selected outside any filter. Risk flags overlap. A stacked total would double-count some changes. Keep protected values masked. |

## What to leave alone

- Overview already has the live area controls, countdown and keypad. Keep space for faults and actionable status.
- Clock, system settings, Zone behaviour, Arming and omitting, Keypads and power, and Communications mostly contain individual values or flags. Units, applicable choices and keypad references are more useful here than gauges.
- Keypad text already previews the LCD. System tests need explicit duration and stop controls. A soak-test deadline would need a reliable start time for that area.
- Retain exact before/after values in Settings history, including changes that failed. Its activity strip already answers when changes happened.

For the proposed comparisons, use Nuxt UI’s existing `UTable`, `URadioGroup`, `USelect`, `UBadge` and editor links. Keep a text equivalent for each symbol, support keyboard and touch, and use the existing loading, partial-data and retry states. Reuse the panel reads already on screen. The three leading proposals require no new gateway operation or collection of additional sensitive data.
