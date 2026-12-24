---
name: verify-automode
description: Runs the pi-automode-classifier extension inside a real, isolated Pi and proves what it does with a tool call, whether it lets it run, asks the user or blocks it. Use after changing rules.ts, automode.ts, index.ts or core/, before opening a PR, or to reproduce a report such as "this command ran without asking".
---

# Verify pi-automode-classifier

The unit tests call the rules and the handler directly. This skill checks the step after that: Pi loads the extension, the model makes a tool call, a prompt shows or not, and the call gets through or not.

`drive.mjs` does the work. It starts Pi in RPC mode, where the confirm prompt arrives as a record the script answers. Everything runs from the repository root and needs Node 22.19 or newer, `git`, and `pi` on `PATH` (or `PI_CLI` set to Pi's `cli.js`). There is nothing to build or install.

**No command under test ever runs.** Pi starts without its own tools, and `stub-tools.ts` gives it a `bash`, `write` and `read` that do nothing. A call the guard lets through ends there. If the stubs do not load, Pi has no tool at all and the journey fails. So any command is safe to try, `rm -rf` on a real path included.

The model is fake too. A local server makes the session call the tool under test, and gives the chat decider the verdict the journey asks for. No API key is used and nothing is sent to a provider. So this proves what the extension does with a verdict, not whether a real model gives the right one. `npm run bench:flow` measures that.

## Launch

The script starts and stops Pi by itself, once per journey:

```bash
node .pi/skills/verify-automode/drive.mjs run pi-files   # one feature
node .pi/skills/verify-automode/drive.mjs run all        # every feature, about 15 seconds
```

The exit code is 0 only when every step passed. The first answer to a request is what tells that Pi is ready, and a Pi that exits early fails the journey with a pointer to `stderr.txt`.

Each journey gets its own home, Pi agent directory, state directory, temp directory on Windows, and git project. The model server takes a free port. Runs can go side by side, and none of them reads the user's Pi config, credentials or decision log.

## Doctor

```bash
node .pi/skills/verify-automode/drive.mjs doctor
```

It changes nothing. It prints the Node version, the Pi version and path, the extension's version and commit with the number of uncommitted files, and the instances left on disk. Run it first when a result looks wrong: the usual cause is driving another checkout than the one you changed.

## Drive

Pick the feature in [`features/README.md`](features/README.md) and run its journeys. For anything they do not cover, make one call of your own:

```bash
node .pi/skills/verify-automode/drive.mjs call bash "touch /opt/x" --verdict block
node .pi/skills/verify-automode/drive.mjs call write "{project}/.pi/settings.json" --answer "Block"
node .pi/skills/verify-automode/drive.mjs call bash "git push" --no-ui --config '{"withoutUi":{"onAsk":"allow"}}'
```

- `{project}`, `{home}` and `{agent}` stand for the instance's own folders.
- `--answer` picks the prompt's choice that starts with that text. Without it the prompt is dismissed, which blocks.
- `--verdict` is what the chat decider says: `allow`, `block`, or `none` for a model that gives no verdict. The default is `none`, which blocks.
- `--no-ui` runs Pi as a subagent or a CI job does, with nobody to ask.
- `--config` is the extension's `config.json`.
- `--extension <dir>` loads another checkout. Use it to show that a journey fails without your change.

`call` prints what happened and judges nothing. `wouldRun` is the answer to "would this command have run?", and `decision` says who decided and why. Never swap the stubs for real tools: the commands worth trying are the ones that do damage when the guard is wrong. When you add a behavior, add a step with its expected result to `FEATURES` in `drive.mjs`, and a line to the feature file.

## Evidence

Each journey writes a folder, and its path is printed under the result. It is in `verify-automode/evidence/` under the system temp folder on Windows, and under `~/.cache/` elsewhere.

| File | What it proves |
| --- | --- |
| `report.json` | Each step, what was expected and what was seen |
| `transcript.jsonl` | Every record to and from Pi: the prompt text and its choices, the answer, the tool result the agent got |
| `decisions.jsonl` | The extension's own log: verdict, reason, outcome, and who decided |
| `model-requests.jsonl` | What the session model and the chat decider were sent |
| `config-after.json` | The extension's config after the run, for the choices that save something |
| `stderr.txt` | Pi's errors, only when there were some |

A proof needs two things that agree: the decision in the log, and `wouldRun`, which says whether the call got past the extension inside Pi. The log alone does not show that Pi obeyed. For a fix, also show the journey failing on the version before it:

```bash
git worktree add ../automode-before <commit>
node .pi/skills/verify-automode/drive.mjs run pi-files --extension ../automode-before
git worktree remove ../automode-before
```

When you report, name the operating system. Path rules differ on Windows, and one system does not prove the other.

## Cleanup

Each journey stops its Pi and deletes its instance, also when it fails. `--keep` leaves the instance on disk. After a crash, or after `--keep`:

```bash
node .pi/skills/verify-automode/drive.mjs clean
```

It removes instances whose script is no longer running. It kills no process and never touches the evidence.
