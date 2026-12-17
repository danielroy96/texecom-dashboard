# Contributing

Thanks for helping. Panel knowledge (what a setting does, where it lives) belongs in
[texecom-service](https://github.com/danielroy96/texecom-service): its memory map drives this
app's settings pages, so a field added there appears here with no change. See its
[CONTRIBUTING.md](https://github.com/danielroy96/texecom-service/blob/main/CONTRIBUTING.md).

## Code

- Develop against texecom-service's simulated panel, never a real alarm
  ([docs/development.md](docs/development.md)).
- `npm run lint`, `npm run typecheck` and `npm test` must pass. For a UI change, look at the page
  at desktop and tablet widths, not just the tests.
- The service decides and the app explains: don't copy panel rules into the app.
- A new request to the service goes in `server/utils/gateway.ts`'s route table, with a test.
- Never log, store or show a code. Words on screen are for people at home: plain English and the
  panel's own names for things.

By contributing you agree your work is released under the MIT licence.
