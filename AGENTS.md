# AGENTS.md

Release checklist for this Cortico World extension. Contract docs:
[docs/worlds.md](https://github.com/Pal-AI-Lab/Cortico/blob/main/docs/worlds.md) and
[docs/extensions.md](https://github.com/Pal-AI-Lab/Cortico/blob/main/docs/extensions.md).

## Before every release

- [ ] `cortico.api` is exactly `6` (world contract). Do not copy an older number.
- [ ] `describe.json` is regenerated after any tool/event/prompt change:
      `pnpm describe:extension <dir>` from a Cortico checkout root.
- [ ] `pnpm check:extension <dir>` prints `Extension check passed.`
- [ ] `pnpm typecheck && pnpm test` are green inside the package.
- [ ] `files` in package.json includes `describe.json`, `webui/` and `assets/`.
- [ ] `CHANGELOG.md` has a section for the version in package.json.
- [ ] Tags: declare only vocabulary tags in `cortico.tags`; official badges are not self-declared.
- [ ] `os`: omitted means every platform; set it if the package only runs on some.
- [ ] Security: no secrets on disk, no shell execution, no silent downloads, path confinement intact.
- [ ] Request tags / certification in https://github.com/Pal-AI-Lab/cortico-extensions
      with title `[<type>] <package name>` and one `key: value` per line.

## Never

- Never put credentials or `.env` files in the package.
- Never depend on another `cortico-world-*` package (market certification rejects it).
- Never let model-facing text change the permission surface: managed dirs, harness allowlist,
  approvals and safety config are human-only.
