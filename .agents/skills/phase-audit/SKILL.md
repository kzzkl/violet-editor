---
name: phase-audit
description: >-
  End-of-phase architecture and entropy-reduction audit for violet-editor. Use
  after completing a roadmap phase (or every 5-8 slices) to detect RPC contract
  drift, oversized files, dead code, stale documentation, and boundary violations
  before starting the next phase.
---

# Phase-End Architecture & Entropy Audit

Run this read-first audit between major roadmap phases to keep the codebase maintainable under continuous AI-driven iteration.

## Audit Checklist

### 1. Boundary & Submodule Hygiene
- Confirm `external/violet-engine` has zero uncommitted changes and contains zero references to `cef`, `ixwebsocket`, or `violet::editor`.
- Confirm `native/bridge/` never accesses `violet::world`, `violet::renderer`, or RHI APIs off the main thread.

### 2. Contract Consistency (RPC & Schema)
- Cross-check every method in `docs/rpc_protocol.md` against:
  - `frontend/src/protocol/types.ts`
  - `frontend/src/protocol/mock_client.ts`
  - `native/bridge/` registrations
- Flag any undocumented methods, unimplemented methods still marked live, or mismatched field names.

### 3. Complexity & Bloat Check
- List the largest files in `native/` and `frontend/src/` (flag files exceeding ~500 lines or mixing multiple domains).
- Check for unused components, dead RPC handlers, orphaned CSS rules, or leftover `TODO` stubs from completed slices.

### 4. External Memory Freshness
- Verify `docs/memory/status.md` accurately reflects what is truly implemented vs. stubbed.
- Verify `docs/roadmap.md` statuses match git history.
- Prune `docs/memory/status.md` session log to the 10 most recent entries.
- Confirm every `// WHY:` invariant in `docs/memory/invariants.md` still points to valid files.

### 5. Verification Baseline
- Run `powershell -ExecutionPolicy Bypass -File scripts/verify.ps1 -All` (or `-Frontend` if native toolchain is unavailable in the current environment) and record pass/fail status.

## Deliverable

Produce a concise prioritized report grouped by **Must Fix Before Next Phase**, **Refactor Candidates**, and **Doc Updates**, and get user approval before executing large cleanups.
