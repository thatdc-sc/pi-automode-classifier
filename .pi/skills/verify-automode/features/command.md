# The /automode-classifier command

The user can look at the guard and switch it off and on for the session.

## Sub-features

- `status` shows whether it is on, each stage, the counts of the session, and the config and log paths.
- `off` lets every call run unchecked until the session ends or `on` is used.
- `on` turns it back on.
- `usage` answers any other word.

## How to get to it (user POV)

- Type `/automode-classifier status`, `off` or `on` in a session.
- Set `"enabled": false` in the config to start with it off.

## Driving it with drive.mjs

Preconditions: none beyond the baseline. The config asks for `touch asked*`.

- **All steps.** Run `drive.mjs run command`.
- **Status.** A notice contains `Auto mode: on`.
- **Off.** A notice contains `Auto mode: OFF for this session`, and `touch asked-off.txt` gets through with no prompt.
- **On.** `touch asked-on.txt` shows the prompt again.
- **Usage.** `/automode-classifier maybe` answers with the usage line.

## Gotchas

- While it is off nothing is logged, so an empty `decisions.jsonl` is expected for that step.
- Starting with `"enabled": false` is not covered by a journey.
