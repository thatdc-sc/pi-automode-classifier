# Confirm prompt

When a call needs approval, Pi shows a prompt with the reason, the call, and the choices. The answer decides this call, and may cover later ones.

## Sub-features

- `block` stops the call and tells the agent the user blocked it. Escape does the same.
- `once` runs this call only.
- `session` runs this exact command text for the rest of the session.
- `always` also saves a pattern or a folder to the config file, for later sessions.
- `timeout` blocks when nobody answers within `promptTimeoutMs`.

## How to get to it (user POV)

- Let the agent make a call that asks, such as `sudo ls` or a change to `.pi/settings.json`.
- Add an `ask` pattern of your own to the config.

## Driving it with drive.mjs

Preconditions: none beyond the baseline. The config asks for `touch asked*`.

- **All steps.** Run `drive.mjs run prompt`.
- **Choices.** The prompt offers `Allow once`, `Allow for this session` and `Block`.
- **Block and escape.** The call is stopped and the outcome is `block by user`.
- **Allow once.** The call gets through, and the same command asks again.
- **Allow for this session.** The same command then gets through `by session` with no prompt.
- **Always allow a folder.** Writing `~/notes/a.txt` and choosing `Always allow changes in ...` lets the call through and adds the folder to `allowedPaths`. The next file there needs no prompt, also after Pi restarts.
- **Timeout.** With `promptTimeoutMs` at 1500 and no answer, the call is blocked `by timeout` and a notice says so.

## Gotchas

- **Fails on Windows as of 2b7daa1**, in the step `a new session still allows the folder`. The choice saves `~\notes`, and the config only expands a leading `~/`, so the next session asks again. It passes on Linux.
- With a chat model set, a write outside the project goes to the model and usually shows no prompt. The folder journey sets `"decider": []` to reach the prompt.
- A pattern that came from the user's own `ask` rule is offered for the session only, never as `Always allow`.
