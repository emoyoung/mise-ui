# Contributing

English summary. The Chinese version, [CONTRIBUTING.md](CONTRIBUTING.md), is the authoritative one for conventions and commit rules; if the two disagree, the Chinese file wins and this file should be corrected.

## Before you change anything

Read, in order:

1. [docs/STATUS.md](docs/STATUS.md) — what works now, what is next (the only source of "current facts")
2. [docs/ROADMAP.md](docs/ROADMAP.md) — task IDs and acceptance criteria
3. [docs/DECISIONS.md](docs/DECISIONS.md) — accepted decisions; do not silently reverse them
4. [docs/PRODUCT.md](docs/PRODUCT.md) — product behaviour and vocabulary
5. [docs/design/DESIGN-SYSTEM.md](docs/design/DESIGN-SYSTEM.md) — mandatory visual rules
6. [docs/notes/PARALLEL-WORK.md](docs/notes/PARALLEL-WORK.md) — only if you work in parallel worktrees

## Environment

- Node 22, pnpm 12, Rust stable, Tauri 2 prerequisites for your platform.
- A C compiler is required: `mise-core` links SQLite through `rusqlite` with the `bundled` feature. On Windows that is MSVC `cl.exe` (ships with the CI runner); on macOS the Xcode command line tools; on Linux `build-essential`.
- mise itself is needed at runtime to exercise the app, not to build it.

## Verification before you ask for review

```bash
pnpm check                                   # docs, design system, prototype, web build
cargo test -p mise-core
pnpm test:ui
```

UI changes additionally require opening the real app: start the shell with a local CDP override and run `node tools/check-desktop.mjs` against it. The override must include `--no-sandbox --disable-gpu`, otherwise WebView2 starts without a renderer and the checker cannot find a page target.

## Rules that are enforced

- Colours and font sizes live only in `apps/desktop/src/ui/tokens.css`; other styles use `var(--token)`. No colour literals, no font size below 12px, no `!important`.
- `node tools/check-design.mjs` and `node tools/check-docs.mjs` run in CI and in `pnpm check`. If you change CSS you must also run `node docs/design/build.mjs`, because the style guide is generated from the product CSS.
- The mise CLI is the contract. Do not link its internal crates; parse JSON, ignore unknown fields, and keep the `raw` → `model` split so snake_case input never leaks into the UI.
- Never write configuration without a plan the user can read first. Never spawn a shell string; pass argument arrays.
- No telemetry. Any network access must go through a mise subcommand, be user-initiated, and be documented.

## Documentation obligations

| Change | Update |
| --- | --- |
| Any code or interaction | `docs/STATUS.md` (state, verification, next) |
| User-visible behaviour or copy | `CHANGELOG.md`, and `docs/PRODUCT.md` if semantics changed |
| Architecture, stack, data flow | `docs/ARCHITECTURE.md` plus a new entry in `docs/DECISIONS.md` |
| Visual rules | `docs/design/DESIGN-SYSTEM.md`, `docs/design/styleguide.html`, `CHANGELOG.md` |
| New dependency or build step | `README.md` and `CONTRIBUTING.md` |

STATUS holds current facts, ROADMAP holds plans, DECISIONS holds reasons, CHANGELOG holds user-visible changes. Do not copy one into another.

## Commits and pull requests

Conventional Commits. Keep one logical change per commit, explain the motivation in the body, and list the verification commands you actually ran. Pull requests must tick the documentation checklist; `main` is protected and requires a green CI.

## License

MIT. By contributing you agree to license your contribution under the same terms.
