# How changes work

## Review and send

Settings edits stay in this browser tab until you send them. The number on **Review** counts changed settings. Reloading the tab keeps your draft. Signing out discards it.

1. Select **Review** and check each item, its original values and the proposed changes. Use **Edit** or select a setting name to return to it. **Discard item** removes every change to that item.
2. Correct any unsupported text. The panel accepts printable ASCII characters. **Edit** takes you to the affected field. Resolve any settings that no longer apply. For example, switching an output from Area to System can leave a pending Area type. Discard that field or switch the group back.
3. Read any warnings and confirm the risks for this selection. Changing the draft or reopening review requires fresh confirmation.
4. Select **Send to panel** and keep the tab open. The service checks the expected values and sends each item separately. Submitted writes cannot be cancelled. Successful items leave the queue. Failed items stay in review with the reason.

For a holiday date the dashboard checks the day, month and year together. A change to any part of the date needs review, even if you only edited a different part.

If another operator changed a value, compare **When editing began**, **Now on panel** and **Your change**. **Use panel value** drops that edit. **Review my change against the new value** keeps your proposal and updates the expected value. The service checks again when you send. A change made at the keypad or by someone else while you edit is also caught when the page reads the panel again, before you send: the item is marked for review the same way.

## Settings history and restore

**Over time** at the top places every snapshot and change on a line of time. Select one to open it. **Snapshots** shows each saved copy beside the differences from the previous one. **Refresh** reloads the saved history. **Take snapshot** reads the panel and saves a new copy if the settings have changed.

Choose **Compare and restore…** to compare a snapshot with the latest panel settings known to the service. Check the source and time. Selecting an item includes every listed change to that item. Search keeps selections from other pages and searches. **Review restore** shows the full selection before anything is sent.

**Changes** shows dashboard writes, newest first. Find a setting, person, value or change number such as `#42`. **Undo** reviews the old and written values. **Undo restore** includes all remaining changes in that restore, even outside the current filter. The panel must still hold the written values.

One item can take several writes. If a restore stops, check **Changes** for completed fields. Take a fresh snapshot and compare again before retrying.

## Editing several items

- **Edit together** preserves differences between items. A dash on a checkbox means some selected items have that option. Changing one flag leaves the others alone. **Undo bulk edit** restores each item’s draft from when the bulk editor opened.
- **Copy settings** and **Paste from…** preview applicable changes across the whole item, including fields outside a search filter. Check the differences before staging. Names, other text and codes are excluded.

## Users and codes

**Add a user** opens an available slot. A draft reserves its slot in this tab. Use **Continue** to return to it. Send any intended access changes before setting a code if those permissions should take effect first.

**Set code now**, **Change code now** and **Clear code now** act immediately using the permissions already saved on the panel. They require `gateway.codes`. Enter a new 4–6 digit code twice and authorise the change with a user who has Setup Users and the relevant areas. Only the presence of a code is shown. Codes stay out of drafts and history values. Change engineer and master codes at the keypad.

The service decides which fields are writable. It requires `gateway.writes` for settings changes and refuses them while an area is armed, arming, in entry or in alarm.
