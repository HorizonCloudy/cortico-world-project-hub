# AGENTS.md

Working agreement for this Cortico World extension. Contract docs:
[docs/worlds.md](https://github.com/Pal-AI-Lab/Cortico/blob/main/docs/worlds.md) and
[docs/extensions.md](https://github.com/Pal-AI-Lab/Cortico/blob/main/docs/extensions.md).

## Map

- `src/core/` — `service.ts` is the facade; `sandbox.ts` / `project-space.ts` own path confinement and document I/O; `harness*.ts` own delegation; `store.ts` owns persistence and the audit chain.
- `src/tools/` — the model-reachable tool surface. `src/ENV_PROMPT.md` is embedded byte for byte in `describe.json`.
- `webui/` — the human panel (`client.js`, `client.css`).
- `tests/` — vitest. Specs live in `docs/specs/`; tickets in `.scratch/`.

## Before every commit

- [ ] `pnpm check` is green (typecheck, tests, `describe.json` drift).
- [ ] Fresh clone only, once: `git config core.hooksPath .githooks` so the pre-commit hook runs typecheck and the describe check for you.
- [ ] After changing `src/tools/` or `src/ENV_PROMPT.md`: `pnpm check:describe --write` regenerates `describe.json` (same output as `pnpm describe:extension <dir>` from a Cortico checkout root). Commit it with the change.
- [ ] Docs move with the code, in the same commit: README tool list and config keys, `CHANGELOG.md`, `src/ENV_PROMPT.md`, and the templates in `src/core/scaffold.ts`.
- [ ] Generated artifacts (`.archify/` diagrams and receipts) stay out of git; commit only `candidate-*.json` sources.

## Permission surface

The permission surface is human-only: project registration and project directories, managed dirs, the harness allowlist, approvals and verdicts, safety config, permanent delete, archiving.

- Enforce it at the service boundary (`actor !== 'human'` throws) and prove it with a test that the AI call is rejected. Model-facing text explains the rule; it never carries it.
- A rule written as "never / absolutely not / cannot rely on the agent" counts as implemented only when code refuses and a test shows the refusal.

## Before every release

- [ ] `cortico.api` is exactly `6` (world contract). Do not copy an older number.
- [ ] `pnpm check` is green, and `pnpm check:extension <dir>` from a Cortico checkout root prints `Extension check passed.` (the full host check: describe drift, id collisions, package files).
- [ ] `files` in package.json includes `describe.json`, `webui/` and `assets/`.
- [ ] `CHANGELOG.md` has a section for the version in package.json.
- [ ] Tags: declare only vocabulary tags in `cortico.tags`; official badges are not self-declared.
- [ ] `os`: omitted means every platform; set it if the package only runs on some.
- [ ] Security: no secrets on disk, no shell execution, no silent downloads, path confinement intact (the deny list is re-checked on canonical paths).
- [ ] Request tags / certification in https://github.com/Pal-AI-Lab/cortico-extensions
      with title `[<type>] <package name>` and one `key: value` per line.

## Never

- Never put credentials or `.env` files in the package.
- Never depend on another `cortico-world-*` package (market certification rejects it).
- Never let model-facing text change the permission surface: managed dirs, harness allowlist,
  approvals and safety config are human-only.
