# ADR-0003: Keep `external/violet-engine` Pure via Minimal Extension Points

- **Status**: Accepted
- **Date**: 2026-12-27
- **Scope**: `external/violet-engine`, `CMakeLists.txt`, `native/`

## Context

`violet-editor` embeds `violet-engine` as a Git Submodule (`external/violet-engine`). In AI-driven workflows, it is tempting to shortcut features by adding editor-specific code, WebSocket callbacks, or CEF hooks directly into engine files. That quickly breaks engine modularity and causes painful submodule merge conflicts.

## Decision

Keep `external/violet-engine` completely free of editor, CEF, and WebSocket dependencies. Any adaptation required by the editor must be a **minimal, general-purpose engine extension point** (such as `application::startup()/tick_once()/shutdown()`, raw window input/char/DPI callbacks, read-only RDG topology snapshot, or custom `spdlog` sink registration).

## Alternatives Considered

- **Monorepo fork of `violet-engine`**: Faster short-term hacks, but permanently diverges from upstream engine evolution and blurs architectural boundaries.

## Consequences & Guardrails

- **Positive**: Engine remains reusable for standalone games/samples; editor complexity stays contained in `native/` and `frontend/`.
- **Must Preserve**:
  - Normal editor slices must never leave dirty edits in `external/violet-engine`.
  - Engine extension changes must be explicitly planned in a dedicated roadmap slice and committed cleanly to the engine repository before updating the submodule pointer.
  - `scripts/verify.ps1` enforces submodule cleanliness by default.
