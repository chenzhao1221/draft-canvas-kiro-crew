---
inclusion: always
---

# Draft Canvas: repository layout

```
packages/
  core/                  host-agnostic logic, no DOM, no host SDK
    src/adapter/         HostAdapter contract: types, events, capabilities, errors
    src/text/            line splitting, LF normalization, code points, hashing
    src/fence/           fence scanner, parser, generators, stream tracker
    src/versions/        version store and session rebuild
    src/changelog/       SEARCH/REPLACE builder, parser, applier
    src/selection/       selection coordinates and draft-rewrite builder
    src/review/          hunk model for per-hunk accept/reject
    src/session/         DraftSessionController (orchestrates adapter, store, storage)
    src/index.ts         public exports
  ui/                    React + CodeMirror 6 panel, depends only on core and an injected HostAdapter
  hosts/
    kiro-crew/           the Crew App: app.json, panel entry, KiroCrewAdapter, localStorage storage, skill
    dsh/                 the DSH Web host: Host face (lib/index.js), Client face (lib/client.js, lazy-CJS), DshAdapter, storage, skill
docs/
  ADAPTER_INTERFACE.md   normative contract for host adapters (written)
  FENCE_SPEC.md          fence grammars and examples (planned)
  hosts/kiro-crew.md     install and observed Crew behaviour (planned)
  hosts/dsh.md           install, DSH API facts and the device-run results (planned)
  research/              research notes, read-only
scripts/
  dsh-e2e/               isolated, headless DSH Web run harness (Kiro-written, no API key)
.kiro/
  specs/                 module-plan/, crew-v1/, dsh-host/ (requirements, design, tasks)
  steering/              product.md, tech.md, structure.md
  hooks/                 agent hook reminding to sync docs/ADAPTER_INTERFACE.md
LICENSE, NOTICE, README.md
_local/                  git-ignored local outputs (screenshots, run logs, isolated DSH home)
```

## Rules

- `packages/core` must not import from `packages/ui`, `packages/hosts/*`, React, CodeMirror, or `@kirocrew/app-sdk`.
- `packages/ui` imports core only through its public `index.ts`, and talks to a host only through `HostAdapter`.
- The `HostAdapter` types live in `packages/core/src/adapter/`. `docs/ADAPTER_INTERFACE.md` is the normative description of those types. When a file in `packages/core/src/adapter/` changes, update the document in the same change.
- Host-specific code (Gateway routes, WebSocket frame names, `localStorage`, hooks, DSH client shapes) lives only under its own `packages/hosts/<host>` package.
- v1 hosts: `kiro-crew` and `dsh`. No other host packages or stubs (no `opencode` or `codebuddy` folders).
- Tests and fixtures sit next to each package in `test/` and under `fixtures/conformance/`. WorkBuddy writes the core, UI and Crew tests and the Crew packaging. Kiro writes the tests, headless scripts and packaging of the DSH host (`packages/hosts/dsh`, `scripts/dsh-e2e/`, `scripts/package-dsh.mjs`).
