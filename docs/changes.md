# How changes work

## Review and send

Settings edits stay in this tab until you send them. **Review** counts changed settings across the dashboard. Reloading normally keeps your draft. If the browser cannot store it, the dashboard warns you to keep the tab open. Signing out or closing the tab discards the draft.

1. Open **Review** to compare **Previous value** with **Your change**. With five or more changes, **Find** jumps to an item or setting. Use **Edit** or select a setting name to return to its editor.
2. **Discard** removes a single change. On an item with several changes, **Discard item** removes them together. **Discard all** asks for confirmation before clearing the draft.
3. Follow any warnings to correct unsupported text or settings that no longer apply. For example, changing an output group from Area to System can leave a pending Area type. Discard that field or switch back. If the stored number is invalid in the new group, choose a type from the new list.
4. Read the effects of risky changes and tick **I understand the risks**. Changing the draft or reopening Review requires fresh confirmation.
5. Select **Send to panel** and keep the tab open. The service checks the expected values and sends each item separately. Submitted writes cannot be cancelled.

### When the panel value changes

If someone changes a setting at a keypad or in another browser, the next panel read or send can flag the difference. Compare **Now on panel** with your proposal. **Use panel value** drops your edit. **Keep my change** updates the comparison and leaves your proposal in Review. The service checks it again when you send.

The dashboard checks the day, month and year of a holiday together. Changing any part of the date requires a decision about the whole date.

### When a send stops

Saved items leave the queue. A problem with one item can leave other items free to send. If the panel is busy, starts arming or loses its connection, the dashboard stops sending further requests. **Not sent** identifies items it never attempted. A manual retry sends only the remaining changes.

If a reply was lost, use **Check panel values**. The dashboard can also pick up a fresh reading automatically. When the panel already has the requested value, **Remove from review** clears that setting without another write.

## Settings history and restore

**Over time** at the top places every snapshot and change on a line of time. Select one to open it. **Snapshots** shows each saved copy beside the differences from the previous one. **Refresh** reloads the saved history. **Take snapshot** reads the panel and saves a new copy if the settings have changed.

Choose **Compare and restore…** to compare a snapshot with the latest panel settings known to the service. Check the source and time. Selecting an item includes every listed change to that item. Search keeps selections from other pages and searches. **Review restore** shows the full selection before anything is sent.

**Changes** shows dashboard writes, newest first. Find a setting, person, value or change number such as `#42`. **Undo** reviews the old and written values. **Undo restore** includes all remaining changes in that restore, even outside the current filter. The panel must still hold the written values.

One item can take several writes. If a restore stops, check **Changes** for completed fields. Take a fresh snapshot and compare again before retrying.

## Editing several items

- Select two or more rows. The header checkbox applies to visible rows. If a filter hides part of the selection, choose **Deselect hidden** to leave those items out. Changing the selection leaves existing drafts intact.
- In **Edit together**, a dash means some selected items already have that option. Changing one flag leaves the others alone. Select **Changed on** beside a setting to see which items the edit affects.
- **Changed only** shows settings edited since this drawer opened. **Undo** restores a single setting across the selection. **Undo bulk edit** restores the earlier drafts. **Review all** includes changes from other pages too.
- **Copy settings** and **Paste from…** preview applicable changes across the whole item, including fields outside a search filter. Check the differences before staging. Names, other text and codes are excluded.

## Users and codes

**Add a user** opens an available slot. A draft reserves its slot in this tab. Use **Continue** to return to it. Send any intended access changes before setting a code if those permissions should take effect first.

**Set code now**, **Change code now** and **Clear code now** act immediately using the permissions already saved on the panel. They require `gateway.codes`. Enter a new 4–6 digit code twice and authorise the change with a user who has Setup Users and the relevant areas. The current code is hidden until you select the eye button beside it. A code change can be undone from Settings history. Codes stay out of drafts. Change engineer and master codes at the keypad.

The service decides which fields are writable. It requires `gateway.writes` for settings changes and refuses them while an area is armed, arming, in entry or in alarm.
