# mise-ui

[![CI](https://github.com/emoyoung/mise-ui/actions/workflows/ci.yml/badge.svg)](https://github.com/emoyoung/mise-ui/actions/workflows/ci.yml)

> **Unofficial, Windows-first desktop GUI for [mise](https://mise.jdx.dev).**
> Not affiliated with mise or jdx. MIT licensed.

mise-ui does not replace mise. It turns "find mise, review the tools it manages, pick versions, install them" into a reviewable desktop flow, with one basket and an explicit plan before anything is written.

[中文说明](README.md)

## What it solves

- **You cannot see what mise actually did.** `mise ls` answers a question; it does not explain "why is this version active", "how was mise itself installed", "is my shell actually activated".
- **Installing several tools means retyping specs.** Every selection goes into a single basket with tool, version, edition and scope, so it can be reviewed and installed once.
- **Presets usually become bundles.** Here a recommended preset is an editable template: pick one item, rename a version, skip the rest. It feeds the basket and never installs by itself.

## Principles

1. **Tool first, presets later.** A single tool install is a first-class flow and never requires a preset.
2. **One basket.** Tools, presets and onboarding all converge into the same basket, which is preflighted, planned, installed, and cancellable.
3. **Nothing writes without a reviewable plan.** The plan shows the command, the scope, and the config file it will touch.
4. **Uncertainty gets its own state.** "Needs confirmation" and "unknown" are first-class answers, not failures.
5. **Read-only means read-only.** Project pages, diagnostics and version lists never mutate the environment.

## Status

| Area | State |
| --- | --- |
| Product direction and prototype | Signed off (M0); page structure frozen |
| Desktop shell | Tauri 2 + React + TypeScript; read-only pages, basket, preflight, single and batch install |
| Onboarding | Three-step first-run overlay backed by real `mise registry` data; one-click mise install from the official GitHub release |
| Recommended presets | Data-driven catalog, category browsing, per-item selection (M3-01/02/03) |
| Project page | Read-only scan of `mise.toml` / `.tool-versions` with a four-state diff |
| Install-method evidence | Diagnostics explains how mise was installed instead of only asserting it |
| Tool updates | Startup/manual check, visible target versions, plan-first one-click upgrade, primary/secondary hierarchy, per-target ignore |
| Packaging | NSIS per-user installer; release artifacts are unsigned. No trusted certificate is planned for v0.1 (ADR-0033) |
| App updates | Check / download / install separated; download and signature verification verified locally; latest.json not published yet |
| CI | docs / web / rust core / Windows shell, plus macOS and Linux shell checks |

See [STATUS](docs/STATUS.md) (Chinese) and [ROADMAP](docs/ROADMAP.md) for details.

## Quick start

```bash
pnpm install
pnpm check          # checks selected by changed files (pnpm check:all for all local checks)
pnpm test:ui        # view-model tests
pnpm tauri dev      # desktop shell; needs Rust and the Tauri prerequisites
```

Requirements: Node 22, pnpm 12, Rust stable, and the Tauri 2 prerequisites for your platform. mise itself is required at runtime, not at build time.

## Architecture in one screen

- `crates/mise-core` — the mise CLI adapter: discovery, process execution, JSON contracts, basket, preflight, install planning, streaming runs, presets, project scan, install-method evidence. No Tauri types.
- `apps/desktop/src-tauri` — the command layer; the only place that touches the filesystem and Tauri APIs.
- `apps/desktop/src` — `App.tsx` (shell), `pages/`, `features/`, `components/`, `viewModel.ts` (pure logic, tested with `node:test`), `api.ts` (command DTOs).
- `apps/desktop/src/ui` — design tokens and components; the only place colours and font sizes are defined.

Decisions are recorded in [docs/DECISIONS.md](docs/DECISIONS.md) (Chinese).

## Contributing

See [CONTRIBUTING.en.md](CONTRIBUTING.en.md). Chinese version: [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT. "mise" is a separate project by jdx; this repository is not affiliated with it and does not use its marks as its own identity.
