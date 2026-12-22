# Working on Mirro

Mirro is a solo India AI Open submission. The participant must understand every line shipped. Keep changes small enough to explain and document the decisions behind them.

## Start here

1. Read [the competition brief](docs/REQUIREMENTS.md) for the contract and [progress](PROGRESS.md) for the current state. Check the relevant tasks and design notes before editing.
2. Treat the screenshots as the authority for competition rules. Preserve their spelling, field names, paths, scoring and ambiguities. Label new assumptions as proposals. If the portal changes, record the new evidence and update dependent docs together.
3. Inspect the working tree. Preserve unrelated work. Keep personal screenshots, secrets, bearer tokens and local environment files out of public commits.

## TypeScript and module boundaries

- Write the web app, API, sync server, worker, shared packages and tests in strict TypeScript. Use `.tsx` for JSX and `.ts` elsewhere. Treat external input as `unknown` and validate it before use. Avoid `any`, unchecked casts and suppressed type errors.
- Organize code by feature. Keep React components focused on rendering and interaction, and HTTP handlers focused on request and response handling. Put board rules in independently testable functions. Isolate database, network and model calls behind focused interfaces.
- Expose a small public API for each package. Keep dependencies one-way. Apps may import shared packages, but shared packages must never import apps. Avoid reaching into another feature's private files.
- Use descriptive names and extract shared logic when callers need the same behaviour. Prefer direct functions over extra layers for hypothetical reuse. Explain non-obvious decisions in comments.
- Check formatting, linting, strict types and relevant tests before marking a code change complete.

## Implementation conventions

- Follow [the proposed architecture](docs/ARCHITECTURE.md) and [stack](docs/TECH_STACK.md) unless a tested change warrants an update. Share runtime schemas and board operations across services. Keep provider-specific code behind adapters.
- Authorize each board action on the server, including socket updates, evaluation calls, AI results and restores. A disabled UI control alone cannot enforce a role.
- Route every canvas mutation through the board's CRDT. Keep presence transient. Preserve distinct undo behaviour for a user's edits and shared AI actions.
- Keep evaluation hooks behind an environment flag. Enable and exercise them on the submission deployment. Preserve the exact API contract.
- Add a regression check for each corrected failure. For collaboration changes, test with independent clients and compare final state after reconnect.

## Finish a change

Run available checks relevant to the change. Record what actually ran, where it ran and any failures. Mark a task complete only with evidence. Distinguish local checks from verification on the live link. Keep [tasks](TASKS.md), progress and relevant walkthrough notes current. Never claim a score or a passing deployment from a design document.
