# How changes work

Nothing you edit goes to the panel straight away.

1. **Staged:** edits collect as staged changes, and the header counts them.
2. **Reviewed:** "Review and send" lists every change, before and after.
3. **Sent:** each item goes with the values it had when you started editing. If someone changed it at the keypad in the meantime, the service refuses it and the review says so.
4. **Recorded:** the service journals every write with the signed-in user's name and the bytes it replaced. Settings history lists them under "Changes sent from the app", and **Undo** puts one back, but only while the panel still holds what that write sent.

**Copy and paste:** "Copy settings" on any item (a zone, an area, a keypad...) and "Paste from …" on another of the same kind stages the copied settings there, for review like any edit. Names and other text aren't copied.

**What can change:** only fields whose memory location has been checked against the real panel can be edited. The rest show read-only, marked "Unconfirmed". The service also refuses any change while the alarm is set, and only writes while `gateway.writes` is on in its config. A change that never reached the panel shows as "Not sent" in Settings history, with no Undo. Settings that are confirmed but deliberately held back (users' permissions, outputs, the no-touch options) show read-only.

**What's never shown:** user codes, only whether one is set. The service never sends them out.

**Users and codes:** users' names, areas, options, config and time lock are edited like any setting. A user's code has its own **Set code** and **Clear code**, when the service allows it (`gateway.codes`). Clear code is all the keypad's Delete User does. New codes are 4 to 6 digits: the new code typed twice and the code of a user with Setup Users who has the user's areas, as at the keypad. The code goes to the panel and nowhere else; the app never gets it back. The engineer's and master's codes are only changed at a keypad.
