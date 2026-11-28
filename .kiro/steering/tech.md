---
inclusion: always
---

# Draft Canvas: technical rules

## Language and packages

- TypeScript (strict mode), ES modules, in an npm-workspaces monorepo: `packages/core`, `packages/ui`, `packages/hosts/kiro-crew`, `packages/hosts/dsh`.
- `packages/core` is pure TypeScript. It must not touch a DOM, `window`, `localStorage`, `fetch`, WebSockets, React, or any host SDK. It may depend on `jsdiff` (package name `diff`) only.
- `packages/ui` uses React (peer dependency), CodeMirror 6 (`@codemirror/state`, `@codemirror/view`, `@codemirror/commands`, `@codemirror/lang-markdown`) and `@codemirror/merge`. `markdown-it` is allowed for an optional preview. No block editor in v1.
- `packages/hosts/kiro-crew` is the Crew App. It uses `@kirocrew/app-sdk`, React, ReactDOM and `lucide-react` from the host's runtime import map.
- `packages/hosts/dsh` is the DSH Web host. Its Host face is an ESM file (`lib/index.js`). Its Client face (`lib/client.js`) is one lazy-CommonJS script built by esbuild (`format: 'cjs'`, wrapper from `banner`/`footer`). Its DSH types are declared locally in `src/types/dsh-client.d.ts`, each with its source path.

## Host-provided modules

- `@kirocrew/app-sdk`, `react`, `react-dom` and `lucide-react` are **bundler externals**. Never `npm install` or vendor `@kirocrew/app-sdk`. React and lucide-react may appear only as `peerDependencies` (for types), never bundled into the Crew App output.
- DSH provides `react`, `react/jsx-runtime`, `react-dom`, `react-dom/client` and the `@deepseek-ai/*` client modules through its platform module table. The DSH bundle leaves them as `require(...)` calls. Never `npm install`, vendor or bundle any `@deepseek-ai/*` package. React is a peer dependency with range `^18.2.0` and is never bundled.
- Only the Gateway routes in `permissions.api` may be called: `GET /api/chat/slots`, `GET /api/chat/slots/{slot}`, `POST /api/chat`.

## Formats (frozen for v1)

- Fences: `draft`, `draft-changelog`, `draft-rewrite`, as defined in `docs/ADAPTER_INTERFACE.md` (and `docs/FENCE_SPEC.md` once written).
- Changelog body: Aider-style SEARCH/REPLACE blocks inside `*** Begin Patch` / `*** End Patch`. Not unified diff.
- Selection coordinates: 1-based lines, Unicode code-point offsets (never UTF-16 indices on the wire).
- Text is normalized to LF line endings before parsing.

## Dependencies and installs

- npm registry mirror: `https://registry.npmmirror.com` (for example `npm install --registry=https://registry.npmmirror.com`).
- No package installs during a Kiro round without the owner's explicit approval. Add a dependency to `package.json` and `NOTICE` together.
- Licences must be compatible with Apache-2.0 (MIT, BSD, Apache-2.0, ISC).

## Testing and processes

- Kiro writes the DSH host's tests, test harness, headless scripts and packaging. WorkBuddy writes the core, UI and Crew tests and the Crew packaging. Kiro writes testable code and keeps functions pure where possible.
- All tests run headless or in a hidden window.
- Close only processes you started, by PID. Never kill processes by image name (no `taskkill /IM`, no `Stop-Process -Name`). Do not touch Ollama, llama-server, or any already-running process. Do not open extra Kiro Crew windows.
- The DSH device run is isolated: its own `DSH_HOME`, no API key, a free port, a scrubbed environment, and a headless browser. Stop only the DSH process you started, by PID (`taskkill /PID <pid> /T /F`).
- Do not start servers or open windows in a Kiro round unless the task says so.
