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
docs/
  ADAPTER_INTERFACE.md   normative contract for host adapters (written)
  FENCE_SPEC.md          fence grammars and examples (planned)
  hosts/kiro-crew.md     install and observed Crew behaviour (planned)
  research/              research notes, read-only
.kiro/
  specs/                 module-plan/, crew-v1/ (requirements, design, tasks)
  steering/              product.md, tech.md, structure.md
  hooks/                 agent hook reminding to sync docs/ADAPTER_INTERFACE.md
LICENSE, NOTICE, README.md
```

## Rules

- `packages/core` must not import from `packages/ui`, `packages/hosts/*`, React, CodeMirror, or `@kirocrew/app-sdk`.
- `packages/ui` imports core only through its public `index.ts`, and talks to a host only through `HostAdapter`.
- The `HostAdapter` types live in `packages/core/src/adapter/`. `docs/ADAPTER_INTERFACE.md` is the normative description of those types. When a file in `packages/core/src/adapter/` changes, update the document in the same change.
- Host-specific code (Gateway routes, WebSocket frame names, `localStorage`, hooks) lives only under `packages/hosts/kiro-crew`.
- v1 contains no other host packages (no `opencode`, `deepseek-harness`, or `codebuddy` folders or stubs).
- Tests and fixtures, when WorkBuddy adds them, sit next to each package in `test/` and under `fixtures/conformance/`. Build and packaging config is WorkBuddy's.
