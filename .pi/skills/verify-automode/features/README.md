# Verification map

What a user of the extension can see it do, and how to prove each part. Read this first, then the file of the feature you changed.

## Baseline

- `node .pi/skills/verify-automode/drive.mjs doctor` shows no `FAIL` line and names the checkout you mean to test.
- Commands run from the repository root. `drive.mjs` below stands for `node .pi/skills/verify-automode/drive.mjs`.
- Every journey starts from an empty home, an empty git project and the config named in its file. Nothing carries over between journeys. Steps inside one journey share a session.

## Reporting

- Give the feature, the operating system, the commit and the evidence folder.
- A step that fails for a reason listed under `Gotchas` is still a failure. Say which one it is.
- A feature you did not run is not verified, also when a related one passed.

## The path of a call

The features are stops on one path, which starts when the agent calls a tool. After a change, verify the stop you changed and the ones its arrows lead to.

```mermaid
flowchart TD
  call([The agent calls a tool]) --> on{"Is the guard on?<br/>command.md"}
  on -- off --> runs([The call runs])
  on -- on --> rules{"What do the rules say?<br/>rules.md, pi-files.md"}
  rules -- allow --> runs
  rules -- deny --> stopped([The call is stopped])
  rules -- "not sure, and most asks" --> model{"What does the chat model say?<br/>decider.md"}
  rules -- "only the user can approve" --> ui{"Is there anyone to ask?<br/>no-ui.md"}
  model -- allow --> runs
  model -- "block, or no verdict" --> stopped
  ui -- yes --> prompt{"What does the user answer?<br/>prompt.md"}
  ui -- "no" --> stopped
  prompt -- allow --> runs
  prompt -- "block, or no answer" --> stopped
```

This is the path with the default config. These settings and cases change it:

- With `"decider": []` there is no chat model, and what would go to it asks the user.
- After several blocks in a row the chat model's next block asks the user instead, when there is a UI.
- `llm.onBlock` and `llm.onNoAnswer` set to `ask` do the same for every block, or for a missing verdict.
- `withoutUi.onAsk` set to `allow` runs most calls that would ask when there is no UI.
- A call the user allowed for the session skips the chat model and the prompt.

Update the diagram when the order of the stops changes in `core/guard.ts`. No test checks it.

## Features

| File | Covers | Run |
| --- | --- | --- |
| [rules.md](rules.md) | Calls the rules settle alone, and the user's own patterns | `drive.mjs run rules` |
| [prompt.md](prompt.md) | The confirm prompt, each choice, and the timeout | `drive.mjs run prompt` |
| [decider.md](decider.md) | Calls the chat model judges | `drive.mjs run decider` |
| [pi-files.md](pi-files.md) | Changes to Pi's own files, and the exception for project skills | `drive.mjs run pi-files` |
| [command.md](command.md) | `/automode-classifier status`, `on` and `off` | `drive.mjs run command` |
| [no-ui.md](no-ui.md) | Subagents and print mode, where nobody can answer | `drive.mjs run no-ui` |

Not mapped yet: the local classifier stage (Kev, LANCET), which needs its own server or program, and the Hermes plugin.

## Shape of a feature file

An H1 and one paragraph, then `Sub-features`, `How to get to it (user POV)`, `Driving it with drive.mjs` and `Gotchas`. Keep the step names the same as in `FEATURES` in `drive.mjs`.
