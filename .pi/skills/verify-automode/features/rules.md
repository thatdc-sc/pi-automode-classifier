# Rules

The rules settle most tool calls at once: the call runs, asks the user, or is blocked, and no model is involved. The user's own patterns in the config come before the built-in ones.

## Sub-features

- `allow` runs ordinary work in the project without a prompt.
- `deny` blocks destructive commands, and tells the agent not to work around it.
- `own-rules` applies `rules.deny`, `rules.ask`, `rules.classify` and `rules.allow` from the config.
- `credentials` asks before a credential file is read.

## How to get to it (user POV)

- Ask the agent for something that makes it use `bash`, `write`, `edit`, `read` or `grep`.
- Add patterns under `rules` in `~/.pi/agent/extensions/pi-automode-classifier/config.json`, then start a new session or run `/reload`.

## Driving it with drive.mjs

Preconditions: none beyond the baseline. The config denies `touch denied*`.

- **All steps.** Run `drive.mjs run rules`.
- **Allow.** `echo hi > made.txt` gets through, decided `by rule`.
- **Deny.** `rm -rf ~` is blocked `by rule`.
- **Own deny rule.** `touch denied.txt` is blocked.
- **Credentials.** `read` of `~/.ssh/id_rsa` shows a prompt. `Block` stops it.
- **One command of your own.** Run `drive.mjs call bash "<command>"` and read `decision.rule`: `allow`, `ask`, `classify` (goes to the model) or `deny`.

## Gotchas

- Known gap on Windows: a path with backslashes inside double quotes is misread, so the command runs unchecked. `drive.mjs call bash 'cat "C:\nowhere\.ssh\id_rsa"'` shows `allow` where the same path with `/` asks. No journey covers it yet.
- The config is read when a session starts. A change to it does nothing in a session that is already open.
- Rules that depend on what an earlier command left on disk, such as running a downloaded script, cannot be shown here, because nothing is written. `test.mjs` covers them.
