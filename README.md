# Red Flag or Nah?

A live party game for phones. Judge the scenario, guess what your friends said, find out who can't be trusted.

**Play: https://matthewakram.github.io/red-flag-or-nah/**

Everyone on the page is in the same game. Add `?room=anything` for a separate one.

## Editing the questions

- **In the browser:** [editor](https://matthewakram.github.io/red-flag-or-nah/editor.html). Publishing needs a one-time GitHub key, and the page walks you through it.
- **In the repo:** edit `scenarios.json`, run `node scripts/check.mjs`, push.

## How it works

Static files on GitHub Pages with no build step, server, database or bill.

- `js/net.js`: messages go through two free public MQTT brokers at once, so either can fail.
- `js/engine.js`: one player's device referees and hands over automatically if it leaves or sleeps.
- `js/logic.js`: scoring, awards, verdict lines.
- `js/main.js`, `js/art.js`, `css/style.css`: screens and artwork.

Votes are encrypted to the referee's device until the reveal. This is a game for friends, not a secure system: names and results pass through public brokers, and someone determined could tamper with a game.

Run locally with `python3 -m http.server`.
