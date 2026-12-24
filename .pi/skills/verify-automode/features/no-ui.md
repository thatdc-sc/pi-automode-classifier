# Without a UI

Subagents, print mode and CI jobs have nobody to answer a prompt. A call that would ask is blocked, unless the config opens it.

## Sub-features

- `blocked` stops a call that would ask, and tells the agent why.
- `allowed` still runs what the rules allow.
- `opened` runs calls that would ask when `withoutUi.onAsk` is `allow`.

## How to get to it (user POV)

- Run `pi -p "<task>"`, or let the agent start a subagent.

## Driving it with drive.mjs

Preconditions: none beyond the baseline. The config asks for `touch asked*`.

- **All steps.** Run `drive.mjs run no-ui`.
- **Default.** `echo hi > made.txt` gets through. `touch asked.txt` is blocked `by no-ui`, and the agent is told there is no UI to ask.
- **Opened.** With `"withoutUi": {"onAsk": "allow"}`, `touch asked.txt` gets through `by no-ui`.
- **What stays closed.** Run `drive.mjs call bash "sudo -n true" --no-ui --config '{"withoutUi":{"onAsk":"allow"}}'`. It is blocked, because root is never opened by that setting.

## Gotchas

- Each step is its own Pi process, so nothing a step allowed carries over to the next.
- `withoutUi.rules` is not covered by a journey. Try it with `call --no-ui --config`.
