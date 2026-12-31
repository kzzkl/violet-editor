---
name: session-handoff
description: >-
  Standard operating procedure for starting, executing, and closing out an AI-driven
  development session in violet-editor, keeping external project memory (status,
  roadmap, ADRs, pitfalls, and invariants) synchronized with code. Use at the start
  and end of any milestone or feature task in this repository.
---

# Session Handoff & External Memory Protocol

Use this workflow whenever starting or completing a development slice in `violet-editor`.

## Phase A — Session Start (Orient Before Editing)

1. Read `docs/memory/status.md` to confirm:
   - Current phase and active milestone
   - What is implemented vs. stubbed
   - Any active blockers or open decisions
2. Read the target task slice in `docs/roadmap.md` and verify its prerequisites are done.
3. Skim `docs/memory/pitfalls.md` and `docs/memory/invariants.md` for hazards touching your target modules (`native/cef`, `native/render`, `native/bridge`, `frontend/`, `external/violet-engine`).
4. Check `git status` to ensure the working tree and `external/violet-engine` submodule start clean.
5. Present a brief implementation plan (files to touch, contract updates, verification command) before making large edits.

## Phase B — During Implementation

- Stay strictly within the chosen slice in `docs/roadmap.md`. If you discover an unrelated bug or improvement, log it under **Backlog / Discovered Issues** in `docs/memory/status.md` instead of expanding scope.
- If you discover a missing hook, bug, or API requirement in `external/violet-engine`, **do not edit the submodule**—append a clear `ENG-NNN` request to `docs/memory/engine_requests.md` (what to change, why, minimal engine-agnostic API, and temporary editor workaround) and keep advancing on the editor side.
- Whenever you write non-obvious defensive code (e.g., Vulkan deferred destruction, CEF subprocess guard, DPI scaling math, thread handoff), add a concise `// WHY:` comment explaining the failure mode it prevents.
- If you change any JSON-RPC method or payload, update `docs/rpc_protocol.md`, `frontend/src/protocol/types.ts`, `frontend/src/protocol/mock_client.ts`, and `native/bridge/` together.

## Phase C — Session Closeout (Memory Synchronization)

> **Parallel Worker Mode Exception**: If you are executing inside a parallel worker branch/worktree (see `AGENTS.md` §5), **do not edit `docs/memory/status.md` or `docs/roadmap.md`** on your branch—instead include your summary, test results, and any newly discovered pitfalls/engine requests in your final handoff report so the integrator updates external memory conflict-free on `main`.

Never end a completed single-session or integration task without synchronizing external memory:

1. **Run verification**:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts/verify.ps1 -Frontend
   ```
   (Use `-Native` or `-All` whenever `native/`, `cmake/`, or `CMakeLists.txt` changed.)
2. **Update `docs/memory/status.md`**:
   - Update **Current Focus**, **Component Implementation Matrix** (if any module progressed from stub → partial → live), and **Active Blockers**.
   - Prepend a compact entry (5–8 lines max) to **Recent Session Log** with date, slice ID, key changes, verification run, and recommended next slice.
   - Keep **Recent Session Log** at most 10 entries; summarize or prune older entries so the file stays fast to read.
3. **Update `docs/roadmap.md`**:
   - Check off completed acceptance items and update slice status (`[ ]` → `[~]` or `[x]`).
4. **Record architectural decisions (`docs/adr/`)** *(only if a structural decision was made)*:
   - Copy `docs/adr/TEMPLATE.md` to `docs/adr/NNNN-short-title.md` and register it in `docs/adr/README.md`.
5. **Record newly discovered pitfalls (`docs/memory/pitfalls.md`)** *(only if you hit a non-obvious bug or environment gotcha)*:
   - Add Symptom, Root Cause, Fix/Guardrail, and Affected Files.
6. **Record engine requests (`docs/memory/engine_requests.md`)** *(whenever an editor slice depends on a new or updated `violet-engine` hook, or after syncing a `Ready for Sync` item to `Synced`)*.
7. **Record new code invariants (`docs/memory/invariants.md`)** *(only if you added load-bearing `// WHY:` constraints)*.
