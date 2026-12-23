# Red Flag or Nah?

Static GitHub Pages game (no build). Pushing to `main` deploys. Must stay free to run.

## Adding scenarios
Add lines to `scenarios.json`: `{"text":"...","cat":"dating"}`. No ids. Then run `node scripts/check.mjs` and push.
- `cat`: dating, friends, family, money, work, online, food, petty, morals. Max 180 characters.
- Good ones split the room: a specific behaviour plus a detail that pulls the other way. Controversial is good. Write about "they".
- Test each one: can you argue both sides in a sentence? Cut it if everyone would vote the same way, or if it is only a harmless quirk.
- Nothing sexually explicit, and nothing that targets a protected group.
- The owner also edits this file from the web editor, so `git pull` first.

## Rules to keep
- Votes stay hidden until the reveal. Never put answers in shared state before then.
- A skip (`v: 's'`) counts as having voted but never scores.
- Player intent (ready, vote) travels in presence heartbeats, not one-off messages. See the top of `js/engine.js`.
- Changing the message format? Bump `v1` in `ROOT` in `js/net.js`.
- Test with `?room=test-something`, never the main room.
