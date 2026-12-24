# Chat decider

Calls the rules are not sure about go to a chat model, which sees the user's messages and the session's tool calls. It lets the call run or blocks it. The user sees no prompt.

## Sub-features

- `allow` runs the call.
- `block` stops it and gives the agent the model's reason.
- `no-verdict` stops it when the model does not answer with a verdict.
- `context` shows the model what the user asked for, and the call.

## How to get to it (user POV)

- Let the agent run inline code such as `node -e "..."`, or write outside the project.
- Send commands of your choice there with `rules.classify` in the config, for example `"rm *"`.

## Driving it with drive.mjs

Preconditions: none beyond the baseline. The config sends `touch judged*` to the model.

- **All steps.** Run `drive.mjs run decider`.
- **Allow.** The call gets through, `by llm`. `model-requests.jsonl` holds the user's message and the command in the decider's request.
- **Block.** The call is stopped and the agent is given the model's reason.
- **No verdict.** The call is stopped, and the log says `by llm-unavailable`.
- **Default route.** `node -e` reaches the model with no rule for it.

## Gotchas

- The verdicts are scripted. A pass says nothing about the judgment of a real model.
- A blocked verdict takes two requests, a fast one and one that reasons. An allowed one takes a single request.
- `llm-unavailable` in a journey that does not expect it means the call reached the model when it should not have.
