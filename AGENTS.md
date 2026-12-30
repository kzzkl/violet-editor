# Violet Editor — AI Agent Constitution

This repository (`violet-editor`) is an **AI-driven** cross-platform desktop editor for **Violet Engine** (`C++20 / Vulkan / CEF OSR` native host + `React 19 / TypeScript / Dockview` frontend over `WebSocket JSON-RPC 2.0`).

Read this file first at the start of every session. Keep this file concise; put detailed design and session history in `docs/`.

---

## 1. External Memory Map (Read Before Acting)

Before planning or editing code, read the relevant files below:

- **Current state & recent sessions**: `docs/memory/status.md` *(always read at session start)*
- **Executable task slices**: `docs/roadmap.md` *(pick one slice per session; default to Track A while engine hooks are async)*
- **Engine modification requests**: `docs/memory/engine_requests.md` *(log any needed `violet-engine` change + rationale here; do not edit the submodule)*
- **Known pitfalls & gotchas**: `docs/memory/pitfalls.md` *(check before touching CEF, Vulkan, CMake, or input routing)*
- **Protected invariants (`// WHY:` index)**: `docs/memory/invariants.md`
- **Architecture decisions (ADRs)**: `docs/adr/README.md`
- **System architecture**: `docs/architecture.md`
- **RPC contract**: `docs/rpc_protocol.md` (and `frontend/src/protocol/types.ts`)
- **Coding conventions**: `docs/ai_guidelines.md`

---

## 2. Hard Invariants (Never Violate)

1. **Zero pollution of `external/violet-engine` (Async Engine Handoff)**:
   - Never add CEF, WebSocket, or editor-specific business logic to `external/violet-engine`.
   - Do not edit or leave uncommitted changes inside `external/violet-engine`; engine API changes are implemented asynchronously by the maintainer.
   - Whenever an editor task needs an engine hook or fix, record the exact change, rationale, minimal API sketch, and editor workaround in `docs/memory/engine_requests.md` (`ENG-NNN`) and keep progressing via Mock / standalone Track A tools.
2. **Main-thread-only ECS & Renderer access**:
   - WebSocket/IO threads in `native/bridge/` must **never** touch `violet::world`, `violet::renderer`, or RHI resources directly.
   - All RPC requests must be enqueued and drained on the main thread at the `PreUpdate` frame boundary.
3. **Contract-first RPC changes**:
   - Any new or modified RPC method must update `docs/rpc_protocol.md`, `frontend/src/protocol/types.ts`, `frontend/src/protocol/mock_client.ts`, and `native/bridge/` together in the same task.
4. **No React state for high-frequency data**:
   - 60fps Profiler timelines, flamegraphs, and frame graphs must render via `Canvas 2D` + `ref` ring buffers—never trigger per-frame React re-renders.
5. **Transparent viewport cutout contract**:
   - Any panel displaying native Vulkan output must preserve `background: transparent` through its Dockview container chain and sync its rect via `viewport.syncRects`.
6. **Respect `// WHY:` comments and ADRs**:
   - Never delete or "simplify" defensive code marked with `// WHY:` or backed by an ADR without first reading the ADR and confirming the constraint no longer holds.

---

## 3. Standard Session Workflow

Every non-trivial task follows a strict **vertical-slice loop** (see `.agents/skills/session-handoff/SKILL.md`):

1. **Orient**: Read `docs/memory/status.md`, the target slice in `docs/roadmap.md`, and relevant entries in `docs/memory/pitfalls.md`.
2. **Plan**: State files to change, RPC/interface contracts, and exact verification commands before writing code. Keep scope to **one slice**—do not bundle unrelated refactors.
3. **Implement**: Follow `docs/ai_guidelines.md` (C++20 `lower_case` + `m_` + Allman; TS `strict: true`, no `any`). Add `// WHY:` comments on any non-obvious defensive logic.
4. **Verify**: Run `powershell -ExecutionPolicy Bypass -File scripts/verify.ps1` with the appropriate scope (`-Frontend`, `-Native`, or `-All`). Fix all warnings/errors (`/WX`, `-Werror`, `tsc --noEmit`).
5. **Update External Memory**: Before finishing, update `docs/memory/status.md` (and `docs/roadmap.md`, `docs/memory/pitfalls.md`, `docs/adr/` if applicable) in the same change set so code and docs never drift.

---

## 4. Verification Quick Reference

```powershell
# Frontend + governance + submodule cleanliness (fast default)
powershell -ExecutionPolicy Bypass -File scripts/verify.ps1 -Frontend

# Native C++ build verification
powershell -ExecutionPolicy Bypass -File scripts/verify.ps1 -Native

# Full verification (Frontend + Native)
powershell -ExecutionPolicy Bypass -File scripts/verify.ps1 -All
```

For end-of-phase cleanup and drift checks, follow `.agents/skills/phase-audit/SKILL.md`.
