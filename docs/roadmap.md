# Violet Editor — Dual-Track Vertical-Slice Roadmap

> **Rule for AI Sessions**:
> - Pick **one** unchecked slice (`[ ]`) per session. Do not merge multiple slices into one mega-change.
> - **Default active track is Track A (Frontend-First / Engine-Independent)** while `external/violet-engine` hooks are developed asynchronously by the maintainer.
> - Whenever a slice needs an engine-side change, log it in `docs/memory/engine_requests.md` (`ENG-NNN`) rather than editing `external/violet-engine` or stalling.
> - Update status (`[ ]` → `[~]` in progress → `[x]` done) before closing the session.

---

## Phase 0 — Foundation & AI Governance

- [x] **P0-1**: Repository skeleton, `external/violet-engine` submodule, CMake/CEF fetch script, React + Dockview mock frontend (`9a70ca4`).
- [x] **P0-2**: AI governance & external project memory (`AGENTS.md`, `.agents/skills/`, `docs/memory/`, `docs/adr/`, `docs/roadmap.md`, `scripts/verify.ps1`, `docs/memory/engine_requests.md`).
- [ ] **P0-3**: Frontend Test & Lint Scaffolding *(recommended first step for Track A)*
  - **Engine Dependency**: None.
  - **Scope**: Add `Vitest` + `ESLint` to `frontend/` with baseline unit tests (`mock_client.ts`, `editorStore.ts`, RPC types/helpers) and wire them automatically into `scripts/verify.ps1 -Frontend`.
  - **Done Criteria**: `scripts/verify.ps1 -Frontend` runs `lint` + `typecheck` + `test` + `build` cleanly with zero warnings.

---

## Track A — Frontend-First & Standalone Authoring Tools (Zero Engine Changes Required)

All slices in Track A run cleanly in `frontend/` (`pnpm dev:mock` + Vitest) and output immediately useful engine-ready artifacts (HLSL `.hlsli` snippets, C++ struct layouts, JSON snapshots) without waiting for `external/violet-engine`.

- [ ] **FE-1**: Material Graph Editor (MVP) — Node Graph & Violet-Native HLSL (`.hlsli`) Code Generator
  - **Engine Dependency**: None (outputs copy-paste / downloadable `.hlsli` fragments matching `external/violet-engine/engine/assets/shaders/materials/pbr_material.hlsli`).
  - **Scope**:
    - Add a new `MaterialEditorPanel` dockable panel powered by `@xyflow/react` + split live HLSL preview pane.
    - Pure TypeScript graph compiler (`frontend/src/material/`): typed sockets (`float`, `float2`, `float3`, `float4`, `texture2d`), cycle detection, topological sort, automatic scalar/vector casting, dead-node pruning.
    - Core node library:
      - **Master Output**: `PBR Surface Output` (`albedo`, `roughness`, `metallic`, `normal_ws` / `normal_ts`, `emissive`, `opacity`, optional `world_position_offset`).
      - **Parameters / Inputs**: `Scalar`, `Vec2`, `Vec3`, `Color3`, `Texture2D` (bindless `uint` descriptor index + `context.sample_texture(...)`), `UV`, `WorldPosition`, `WorldNormal`, `ViewDir`, `Time`.
      - **Math & Utility**: `Add`, `Sub`, `Mul`, `Div`, `Lerp`, `Clamp`, `Saturate`, `OneMinus`, `Power`, `Dot`, `Normalize`, `Split/Swizzle`, `Combine`, `Fresnel`, `NormalUnpack`.
    - **Violet-Native Codegen Output**:
      1. Drop-in `.hlsli` struct (`struct <material_name>`, `struct varying`, `evaluate_varying(material_context, mesh)`, `evaluate_surface(material_context, varying)`, using `ResourceDescriptorHeap[...]` and `context.sample_texture(...)`).
      2. Optional toggleable snippet mode: **Full `.hlsli` file** vs. **`evaluate_surface` body only** vs. **Companion C++ `material_instance<Constant>` struct**.
      3. One-click **Copy HLSL** and **Export `.hlsli`**.
  - **Done Criteria**: Vitest suite verifies deterministic HLSL generation, cycle/type errors, and constant layout across sample graphs; panel works smoothly inside Dockview with zero TypeScript errors.

- [ ] **FE-2**: Material Graph Editor (Pro) — Presets, `.vmat.json` Persistence, Custom HLSL Node & WebGL2 PBR Preview
  - **Engine Dependency**: None.
  - **Scope**:
    - Save/load material graphs as `.vmat.json` (download/upload + LocalStorage autosave) and built-in starter presets (*Standard PBR*, *Emissive Fresnel Rim*, *Alpha Cutoff Dissolve*, *Triplanar Detail*).
    - Add `Custom HLSL Expression` node (user-defined inline HLSL function body with declared input/output pins).
    - Add an optional lightweight **WebGL2 PBR Preview Sphere/Cube** sub-pane inside `MaterialEditorPanel` (compiled from the same graph AST to GLSL fragment shader for instant visual feedback without needing the Vulkan engine running).
    - Add node search popup (right-click / `Space`) and graph-level Undo/Redo.
  - **Done Criteria**: All 4 presets compile to valid Violet `.hlsli` and render in WebGL2 preview; `.vmat.json` round-trip serialization is covered by unit tests.

- [ ] **FE-3**: Command Palette, Global Shortcuts, Workspace Layout Presets & Local Undo/Redo History
  - **Engine Dependency**: None.
  - **Scope**:
    - VS Code-style `CommandPalette` (`Ctrl+K` / `Ctrl+Shift+P`) to open/focus panels, toggle debug modes, switch layout presets, export HLSL, or run editor commands.
    - Built-in Dockview layout presets (*Default Scene*, *Material Authoring*, *Render Graph & Profiling*) + ability to open closed panels from a Window menu.
    - Real local undo/redo command stack in Mock mode + collapsible **History Panel** showing action labels.
  - **Done Criteria**: Every panel can be closed and reopened via Command Palette; shortcuts respect focused text inputs (no hijacking typing); unit tests cover command registry and undo/redo history.

- [ ] **FE-4**: RDG Visualizer Deep Upgrade & Offline JSON Snapshot Import/Export
  - **Engine Dependency**: None (works with mock data AND manually exported RDG JSON files before `ENG-006` lands).
  - **Scope**:
    - Replace the naive `% 3` grid layout in `RdgGraphPanel` with layered topological DAG auto-layout (respecting pass execution order & groups).
    - Interactive resource inspector: click any Pass or Resource edge to highlight its full Producer → Consumer dependency chain.
    - Pass timing heatmap coloring + **Resource Lifetime Timeline** tab (horizontal bar chart showing first-use to last-use pass spans for transient aliasing inspection).
    - **Import / Export RDG JSON** button so the user can drop in a JSON dump from `violet-engine` anytime before live WebSocket RPC is hooked up.
  - **Done Criteria**: DAG layout & lifetime span computation covered by Vitest; importing a sample RDG JSON renders cleanly with clear schema validation errors on malformed input.

- [ ] **FE-5**: GPU Profiler High-Frequency Architecture Refactor & Interactive Flamegraph
  - **Engine Dependency**: None (uses mock frame stream + Chrome Trace JSON import/export).
  - **Scope**:
    - Refactor `profiler.frame` handling out of Zustand React state (`editorStore.ts`) into a non-reactive ring buffer + `Canvas 2D` renderer (strictly enforcing `P-005` / Hard Invariant #4 so 60Hz frames trigger zero React re-renders).
    - Interactive flamegraph with horizontal zoom/pan, hover tooltips, pass budget threshold line (e.g. 16.6ms / 8.3ms), and **Frame Spike Snapshot Capture** (freeze & compare two frames).
    - Import/Export Chrome Trace (`trace_event`) / Violet Profiler JSON for offline frame analysis.
  - **Done Criteria**: Ring buffer & frame comparison logic covered by Vitest; verified zero per-frame React state churn in profiler streaming.

- [ ] **FE-6**: Scene Hierarchy & Schema Inspector Polish + RPC Contract Drift Checker
  - **Engine Dependency**: None.
  - **Scope**:
    - Upgrade `HierarchyPanel`: fuzzy search, component tag filter, expand/collapse all, context menu (create/duplicate/delete entity in Mock mode), and JSON scene snapshot export.
    - Upgrade `InspectorPanel`: richer controls (`TextureSlotInput` with preview swatch, `BitmaskInput`, `CurveEditor` for bloom/tone-mapping/falloff parameters, reset-to-default indicator).
    - Add a Node/TypeScript **RPC Contract Drift Check** script wired into `scripts/verify.ps1` verifying all RPC methods in `docs/rpc_protocol.md`, `types.ts`, and `mock_client.ts` stay synchronized.
  - **Done Criteria**: Drift check passes inside `scripts/verify.ps1 -Frontend`; new property controls and mock CRUD covered by Vitest.

- [ ] **FE-7**: Shader Constant Buffer / Material Struct Layout Inspector (`HLSL` ↔ `C++`)
  - **Engine Dependency**: None.
  - **Scope**:
    - Add a `StructLayoutPanel` (and link it directly from `MaterialEditorPanel` constant fields) that visualizes `ByteAddressBuffer.Load<T>` / HLSL `cbuffer` / C++ `alignas` byte offsets for Violet Engine material constants (`pbr_material_constant`, etc.).
    - Automatically flags padding holes, `vec3f` + `uint32_t` packing opportunities, and HLSL vs. C++ size/offset mismatches, and generates matching C++ + HLSL struct blocks.
  - **Done Criteria**: Byte-offset packer & mismatch detector 100% covered by Vitest against known Violet structs (including `pbr_material_constant`).

- [ ] **FE-8**: Frontend E2E Smoke & Visual Regression Gate (Playwright)
  - **Engine Dependency**: None.
  - **Scope**:
    - Add headless Playwright smoke suite against `pnpm dev:mock` covering Dockview boot, Material Editor node wiring + HLSL export, RDG Graph, GPU Profiler, Inspector edits, and asserting zero console/page errors.
  - **Done Criteria**: Single command runs full frontend E2E suite cleanly on Windows.

- [ ] **FE-Audit**: Run `.agents/skills/phase-audit/SKILL.md` after Track A milestones (`FE-1`–`FE-5`).

---

## Track B — Native Host & Engine Integration (Async Sync With `external/violet-engine`)

> Pick slices here whenever their listed `ENG-NNN` items in `docs/memory/engine_requests.md` reach status `Ready for Sync` (or pick engine-independent `native/` pure unit tests anytime).

### Native Pure-Logic Tests (Zero Engine Dependency)
- [ ] **N0-1**: Native headless `CTest` unit tests (no Vulkan/CEF required)
  - **Engine Dependency**: Only requires `ENG-001` if building through root `CMakeLists.txt` (or can be isolated behind a standalone test target).
  - **Scope**: Unit tests for `command_history`, `schema_registry`, `rpc_server` queue/JSON-RPC error codes, `editor_viewport_manager` rect diffing, and input arbitration state machine.

### Phase 1 — Native Loop, Smoke Gate, Offscreen Viewports & CEF OSR
- [ ] **P1-1**: Baseline native CMake build & engine loop integration
  - **Requires**: `ENG-001`, `ENG-002`
  - **Done Criteria**: `scripts/verify.ps1 -Native` builds with zero warnings (`/WX`) and launches a clean engine window.
- [ ] **P1-2**: Automated Native Smoke-Test & Vulkan Validation Gate
  - **Requires**: `ENG-002`, `ENG-004`
  - **Scope**: `--smoke-test-frames=<N>`, `--fail-on-validation-error`, `--dump-frame=<path.png>`.
  - **Done Criteria**: Exits 0 with a valid PNG and zero Vulkan validation errors.
- [ ] **P1-3**: Offscreen multi-viewport manager & `editor_composite_pass` (without CEF yet)
  - **Requires**: `ENG-004`
  - **Done Criteria**: Renders 3D scene into sub-rect; rapid simulated resize passes with zero Vulkan validation errors.
- [ ] **P1-4**: CEF OSR integration (`VIOLET_EDITOR_ENABLE_CEF=ON`) & premultiplied alpha overlay
  - **Requires**: `ENG-002`, `ENG-003`, `ENG-004`
  - **Done Criteria**: Dockview UI renders transparently over live Vulkan 3D viewport with crisp anti-aliased text.
- [ ] **P1-5**: Input routing state machine & DPI-aware viewport synchronization
  - **Requires**: `ENG-003`
  - **Done Criteria**: Unit tests cover state transitions; typing in inputs, dragging Dockview tabs, and right-click 3D fly-camera work without deadlock.
- [ ] **P1-Audit**: Run `.agents/skills/phase-audit/SKILL.md`.

### Phase 2 — Live WebSocket JSON-RPC Bridge & Core Inspector Loop
- [ ] **P2-1**: Real `IXWebSocket` server (`VIOLET_EDITOR_ENABLE_WS=ON`) & protocol integration test *(Requires `ENG-001`, `ENG-002`)*
- [ ] **P2-2**: Live `scene.*` & `entity.*` RPC + Schema Registry ECS bindings *(Requires `P2-1`)*
- [ ] **P2-3**: Live `log.*` streaming (`spdlog` sink → `ConsolePanel`) *(Requires `ENG-005`)*
- [ ] **P2-Audit**: Run `.agents/skills/phase-audit/SKILL.md`.

### Phase 3 — Deep Renderer Debugging Suite (Live Engine Wiring)
- [ ] **P3-1**: Live `renderer.*` controls (deferred/path-tracing toggle, `render_feature` enable & params)
- [ ] **P3-2**: Live `profiler.*` streaming (`rdg_profiling` throttled 15–30Hz → Canvas 2D flamegraph)
- [ ] **P3-3**: Live `renderer.getRdgGraph` → `RdgGraphPanel` *(Requires `ENG-006`)*
- [ ] **P3-4**: Multi-viewport debug modes (`albedo`, `normal`, `roughness`, `visibility`, `vsm_pages`, `gtao`, `wireframe`)
- [ ] **P3-Audit**: Run `.agents/skills/phase-audit/SKILL.md`.

### Phase 4 — Authoring Tools & Cross-Platform Polish
- [ ] **P4-1**: Scene picking & 3D Transform Gizmo (Translate / Rotate / Scale) with Undo/Redo
- [ ] **P4-2**: Asset browser & scene save/load workflow
- [ ] **P4-3**: Material Editor live hot-reload integration *(Requires `ENG-007`)*
- [ ] **P4-4**: SDL3 window backend + Linux/macOS build & smoke-test parity
- [ ] **P4-Audit**: Final architecture & release readiness audit.
