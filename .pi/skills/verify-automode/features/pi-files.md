# Pi's own files

Changes to files that decide what later sessions load or run always ask the user, and no model can approve them. The skills of the project are the exception: the agent may change them like any other project file.

## Sub-features

- `skills` lets `<project>/.pi/skills/**` change without a prompt.
- `settings` asks for the rest of `.pi`, such as `settings.json`, `extensions/` and `APPEND_SYSTEM.md`.
- `context-files` asks for `AGENTS.md` and `CLAUDE.md` anywhere, also inside a skill.
- `agent-dir` asks for everything in `~/.pi/agent`, its skills included.

## How to get to it (user POV)

- Ask the agent to create or edit a skill in the project, with `write`, `edit` or `bash`.
- Ask it to change the project's Pi settings, or `AGENTS.md`.

## Driving it with drive.mjs

Preconditions: none beyond the baseline. The config is the default one.

- **All steps.** Run `drive.mjs run pi-files`.
- **Skills.** `.pi/skills/demo/SKILL.md` gets through by absolute path, by relative path and by `bash`, each `by rule` with no prompt.
- **The rest.** `.pi/settings.json`, `.pi/skills/../APPEND_SYSTEM.md`, `.pi/extensions/a.ts`, `.pi/skills/demo/AGENTS.md` and `~/.pi/agent/skills/demo/SKILL.md` each show a prompt, and `Block` stops the call.
- **Proof that the check works.** On commit `7ef8ed0`, before the exception, the three skill steps fail and the other five pass.

## Gotchas

- Only the `.pi/skills` at the root of the session's folder or of its git checkouts counts. One deeper in the project asks.
- Removing the `.pi` folder itself asks, also when it holds nothing but skills.
