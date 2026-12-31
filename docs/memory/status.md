# Project Live Status (External Memory)

> **Purpose**: Single live handoff snapshot for every AI session. Read this first at session start and update it before session closeout. Keep the session log capped at the 10 most recent entries.

- **Last Updated**: 2026-12-31
- **Current Phase**: Phase 0 Complete → Active Track: **Track A** (`FE-1`, `FE-2`, `FE-4`, `FE-5` complete)
- **Engine Submodule Commit**: `external/violet-engine @ d9e61f415d4c66f1a634c0873a7ed0b86da40e22`
- **Active Branch**: `main`

---

## 1. Current Focus & Next Recommended Slice

- **Development Strategy**: Editor UI & standalone authoring tools advance independently on **Track A** (`docs/roadmap.md`) while engine API modifications are tracked asynchronously in `docs/memory/engine_requests.md` (`ENG-001`–`ENG-007`) for the maintainer to implement in `violet-engine`.
- **Next Recommended Slices** (next clean parallelizable Track A batch):
  1. `FE-3` — Command Palette (`Ctrl+K` / `Ctrl+Shift+P`), workspace layout presets, and local undo/redo history panel.
  2. `FE-6` — Scene Hierarchy & Schema Inspector polish + RPC contract drift checker.
  3. `FE-7` — Shader Constant Buffer / Material Struct Layout Inspector (`HLSL` ↔ `C++` 16-byte/std430 alignment visualizer).
  4. `FE-Audit` — End-of-milestone architecture & entropy audit (`.agents/skills/phase-audit/SKILL.md`), followed by `FE-8` (Playwright E2E smoke suite).
- **Active Blockers**: None for Track A. Track B (`P1-1`+) awaits `ENG-001`–`ENG-004` in `docs/memory/engine_requests.md`.

---

## 2. Component Implementation Matrix

Legend: `Skeleton` = compiles/stubbed | `Mock` = works against mock data | `Partial` = core logic real, integration pending | `Live` = end-to-end verified

| Subsystem | Location | Status | Notes |
| :--- | :--- | :--- | :--- |
| Native App Lifecycle | `native/app/editor_app.cpp` | `Skeleton` | Registers `editor_runtime_system` & `PreUpdate` task; awaiting `ENG-001`, `ENG-002` |
| CEF OSR Overlay | `native/cef/cef_overlay_system.cpp` | `Skeleton` | Lifecycle/resize/dirty-rect API defined; awaiting `ENG-002`, `ENG-003`, `ENG-004` |
| Viewport Manager | `native/render/editor_viewport_manager.cpp` | `Partial` | Stores synced `viewport_rect` map; GPU target allocation awaiting `ENG-004` |
| Composite Pass | `native/render/editor_composite_pass.cpp` | `Skeleton` | RDG pass signature & `editor_composite.hlsl` exist; awaiting `ENG-004` |
| RPC Server | `native/bridge/rpc_server.cpp` | `Partial` | Thread-safe queue + main-thread JSON-RPC 2.0 dispatch implemented; `IXWebSocket` transport pending (`P2-1`) |
| Schema Registry | `native/bridge/schema_registry.cpp` | `Partial` | `serialize_component_schema` implemented; ECS/render-feature bindings pending (`P2-2`) |
| Command History | `native/commands/command_history.cpp` | `Partial` | Undo/redo stack logic implemented; concrete scene/property commands & unit tests pending |
| Frontend Workspace | `frontend/src/` | `Mock` | React 19 + Dockview workspace, 8 panels (incl. Material Editor Pro, RDG Visualizer, Canvas 2D Profiler), Zustand store, and `mock_client.ts` functional in `pnpm dev:mock` |
| Material Graph Editor | `frontend/src/material/`, `frontend/src/panels/MaterialEditorPanel.tsx` | `Live` | `FE-1` + `FE-2` + UX polish live: 28-node `@xyflow/react` graph, nearest-Bezier edge picking & hover, right-click/`Space` categorized Quick Add, collapsible & resizable right-edge tabs (`Preview`/`Code`/`Layout`/`Split`) + persisted `SplitHandle`s, 4 PBR presets, `.vmat.json` I/O, `custom_hlsl`, GLSL ES 3.00 WebGL2 preview, graph Undo/Redo |
| RDG Visualizer | `frontend/src/rdg/`, `frontend/src/panels/RdgGraphPanel.tsx` | `Live` | `FE-4` live: layered topological DAG layout, cycle resilience, upstream/downstream & resource dependency highlighting, Queue/Heatmap modes, Resource Lifetime & Aliasing Lanes view, offline `.rdg.json` import/export |
| GPU Profiler | `frontend/src/profiler/`, `frontend/src/panels/ProfilerPanel.tsx` | `Live` | `FE-5` live: non-reactive 240-frame `ProfilerRingBuffer` + `profilerStream` (0 per-frame Zustand re-renders), HiDPI Canvas 2D timeline & zoom/pan flamegraph, Pin A/B + Worst Spike compare, Chrome Trace & Violet JSON import/export |
| Automated Tests | `scripts/verify.ps1`, `frontend/src/**/__tests__/` | `Partial` | Governance + worktree-safe submodule check + frontend `lint`/`typecheck`/`test` (21 files / 99 Vitest specs)/`build` live; native `CTest` (`N0-1`) & Playwright (`FE-8`) pending |

---

## 3. Open Decisions & Backlog

- [ ] Track `ENG-001`–`ENG-007` status in `docs/memory/engine_requests.md` as maintainer updates `violet-engine`.
- [x] ~~**Known Hygiene Debt (`FE-5`)**~~ — Resolved in `b1df768`: `profiler.frame` now flows into non-reactive `profilerStream` / `ProfilerRingBuffer` with zero per-frame Zustand/React churn (`P-005`, `INV-007`).
- [ ] Decide single-source-of-truth mechanism for JSON-RPC contract (drift check in `FE-6` vs. JSON Schema codegen) before Phase 2 expands RPC methods.

---

## 4. Recent Session Log (Max 10 Entries)

### 2026-12-31 — `FE-2-Polish` (Material Graph Nearest-Edge Picking, Resizable Splitters & Collapsible Right Tabs)
- **Changed**: Added geometric nearest-Bezier edge hit-testing (`edgeHitTest.ts` + zero-re-render `.ve-edge-hovered` highlight + `SELECT_ONLY_EDGE`) fixing overlapping-wire selection; removed left node sidebar in favor of enhanced right-click/`Space` `NodeSearchPopup` with category filters and overlap-avoiding node spawn; added reusable `SplitHandle` (`components/controls/SplitHandle.tsx`) and persisted collapsible right-edge vertical tab rail (`Preview` / `Code` / `Layout` / `Split`) with full-height WebGL2 preview support (`splitLayout.ts`, `MaterialPreviewCanvas.tsx`); added 7 unit tests (`edgeHitTest.test.ts`, `splitLayout.test.ts`, `materialFlowState.test.ts`).
- **Verified**: `scripts/verify.ps1 -Frontend` (`lint`, `typecheck`, 21 files / 99 Vitest specs, `vite build`, governance & submodule checks all `[PASS]`).
- **Next**: Start next Track A batch (`FE-3` Command Palette + `FE-6` Inspector/Hierarchy + `FE-7` Struct Layout Inspector) or run `FE-Audit`.

### 2026-12-31 — `FE-2` + `FE-4` + `FE-5` (Parallel Multi-Agent Batch & Worktree Protocol)
- **Changed**: Added Parallel Branch & Worktree Protocol (`AGENTS.md` §5, `scripts/worktree.ps1`, `37736a8`). Executed 3 isolated shared-worktree subagents in parallel with zero file overlap and sequentially integrated all 3 branches onto `main`:
  - `FE-4` (`bdff773`, +27 tests): Layered topological RDG DAG layout, upstream/downstream & resource dependency highlighting, Queue/Heatmap modes, Resource Lifetime & Aliasing Lanes view, offline `.rdg.json` import/export.
  - `FE-5` (`b1df768`, +20 tests): Non-reactive `ProfilerRingBuffer` & `profilerStream` decoupling `editorStore.ts` / `EditorShell.tsx` / `ViewportPanel.tsx` (0 per-frame Zustand updates), Canvas 2D frame timeline & zoom/pan flamegraph, Pin A/B + Worst Spike diff, Chrome Trace JSON I/O.
  - `FE-2` (`60b8e38`, +16 tests): Material Editor Pro — `.vmat.json` serialization + autosave, 4 PBR presets, `custom_hlsl` node, GLSL ES 3.00 WebGL2 PBR preview canvas, Quick Add popup, graph Undo/Redo preserving `measured`.
  - Fixed `scripts/verify.ps1` worktree uninitialized-submodule false positive (`P-009`), recorded `P-009` and `INV-007`.
- **Verified**: `scripts/verify.ps1 -Frontend` (`lint`, `typecheck`, 19 files / 92 Vitest specs, `vite build`, governance & submodule checks all `[PASS]`).
- **Next**: Start next parallelizable Track A batch (`FE-3` Command Palette + `FE-6` Inspector/Hierarchy + `FE-7` Struct Layout Inspector) or run `FE-Audit`.

### 2026-12-30 — `FE-1` (Material Graph Editor MVP & Violet-Native HLSL Codegen)
- **Changed**: Built pure TypeScript material graph model, 27-node catalog, default PBR graph, and deterministic Violet-native compiler (`frontend/src/material/{types,nodeRegistry,defaultGraph,compiler}.ts`) with typed sockets (`float`/`float2`/`float3`/`float4`/`texture2d`), cycle detection, dead-node pruning, scalar/vector casting, WPO vertex-stage mip-0 texture sampling, constant byte-offset layout, and 3 codegen modes (`Full .hlsli`, `evaluate_surface`, companion C++ `material_instance<Constant>`). Added reducer-backed `MaterialEditorPanel` + `MaterialFlowNode` (preserving `@xyflow/react` v12 `measured` dimensions to eliminate drag flicker [`P-008`], plus drag-off/double-click/right-click/Delete edge disconnection), Dockview integration in `EditorShell.tsx` (layout `v2` + toolbar shortcut), and 14 Vitest specs (11 compiler + 3 flow-state regression tests).
- **Verified**: `scripts/verify.ps1 -Frontend` (`lint`, `typecheck`, 29/29 `vitest`, `vite build`, governance & submodule checks all `[PASS]`).
- **Next**: Start `FE-2` (Material Graph Pro: presets, `.vmat.json` persistence, Custom HLSL node, WebGL2 PBR preview).

### 2026-12-30 — `P0-3` (Frontend Vitest + ESLint Scaffolding)
- **Changed**: Committed `P0-2` governance/memory baseline (`3121700`); installed `vitest`, `jsdom`, `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh`, and `globals` in `frontend/`; added `frontend/eslint.config.js` (strict no-`any`, `--max-warnings=0`) and `frontend/vitest.config.ts`; added 15 baseline unit tests across `mock_client.test.ts`, `client.test.ts`, and `editorStore.test.ts`; logged PowerShell `pnpm.ps1` gotcha (`P-007`).
- **Verified**: `scripts/verify.ps1 -Frontend` (`lint`, `typecheck`, 15/15 `vitest`, `vite build`, governance & submodule checks all `[PASS]`).
- **Next**: Start `FE-1` (Material Graph Editor MVP + Violet-native `.hlsli` codegen).

### 2026-12-29 — `P0-2b` (Async Engine Request Ledger & Dual-Track Roadmap)
- **Changed**: Added `docs/memory/engine_requests.md` (`ENG-001`–`ENG-007` grounded in real `external/violet-engine` headers); restructured `docs/roadmap.md` into Track A (engine-independent frontend/authoring tools including Violet-native HLSL Material Graph Editor `FE-1`/`FE-2`, Command Palette `FE-3`, RDG Deep Upgrade `FE-4`, Profiler Refactor `FE-5`, Inspector Polish `FE-6`, Struct Layout Inspector `FE-7`, Playwright E2E `FE-8`) and Track B (async native/engine integration); updated `AGENTS.md`, `session-handoff/SKILL.md`, `docs/ai_guidelines.md`, `README.md`, and `scripts/verify.ps1`.
- **Verified**: `scripts/verify.ps1 -Frontend` (governance, `engine_requests.md`, submodule cleanliness, `pnpm typecheck`, `pnpm build`).
- **Next**: Execute `P0-3` (Vitest + ESLint) or jump directly into `FE-1` (Material Graph Editor + Violet `.hlsli` codegen).

### 2026-12-27 — `P0-Governance` (External Memory & AI Guardrails)
- **Changed**: Added `AGENTS.md`, `.agents/skills/{session-handoff,phase-audit}/SKILL.md`, `docs/memory/{status,pitfalls,invariants}.md`, `docs/adr/{README,TEMPLATE,0001..0003}.md`, `docs/roadmap.md`, `scripts/verify.ps1`; cross-linked `docs/ai_guidelines.md` and `README.md`.
- **Verified**: `scripts/verify.ps1 -Frontend` (governance checks, submodule cleanliness, `pnpm typecheck`, `pnpm build`).
- **Next**: Start `P0-3` or `P1-1`.

### 2026-12-27 — `P0-Init` (Initial Repository Skeleton, commit `9a70ca4`)
- **Changed**: Initialized `violet-editor` repository, mounted `external/violet-engine` submodule, added CMake/CEF skeleton (`native/`, `cmake/FetchCEF.cmake`), and created React + Dockview mock frontend (`frontend/`).
- **Verified**: Initial commit on `main`.
- **Next**: Establish AI-driven maintenance workflow and begin Phase 1.
