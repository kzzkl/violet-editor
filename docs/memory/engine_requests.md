# Engine Integration Requests (`external/violet-engine`)

> **Purpose**: Asynchronous handoff ledger between **AI-driven Editor development** (`violet-editor`) and **human-maintained Engine development** (`external/violet-engine`).
>
> **Rule for AI**: Whenever an editor feature needs a new hook, API, or fix inside `external/violet-engine`, **do not edit `external/violet-engine` directly and do not stall editor work**. Record the exact requirement below (what to change, why, minimal engine-agnostic API sketch, and how the editor works around it in the meantime), then keep advancing frontend/editor slices. Once the maintainer implements it in `violet-engine` and updates the submodule pointer, switch status to `Ready for Sync` and wire up the editor side.

---

## Status Lifecycle

- `Requested` — Editor needs this change; waiting for engine-side implementation.
- `In Engine` — Maintainer is actively implementing it in `violet-engine`.
- `Ready for Sync` — Implemented & pushed in `violet-engine`; ready for `violet-editor` to bump submodule and integrate.
- `Synced` — Submodule updated and `native/` integration verified.

---

## Summary Table

| ID | Summary | Blocks Slice(s) | Priority | Status |
| :--- | :--- | :--- | :--- | :--- |
| `ENG-001` | Submodule-safe `CMAKE_MODULE_PATH` in root `CMakeLists.txt` | `P1-1` | High | `Requested` |
| `ENG-002` | Steppable `application` loop (`startup` / `tick_once` / `shutdown`) & asset path override | `P1-1`, `P1-2`, `P1-4` | High | `Requested` |
| `ENG-003` | `window_system` raw input, Unicode char (`WM_CHAR`), DPI & cursor hooks | `P1-4`, `P1-5` | High | `Requested` |
| `ENG-004` | Offscreen `rhi_texture` deferred-destroy verification & swapchain composite hook | `P1-3`, `P1-4` | High | `Requested` |
| `ENG-005` | `violet::log` custom `spdlog::sink_ptr` registration API | `P2-3` | Medium | `Requested` |
| `ENG-006` | `render_graph` read-only Pass/Resource topology snapshot export | `P3-3` | Medium | `Requested` |
| `ENG-007` | Runtime custom `.hlsli` material hot-reload & shader compile diagnostics *(optional)* | Future Material Live Link | Low | `Requested` |

---

## Entry Template (For New Requests)

```markdown
### [ENG-NNN] Short descriptive title
- **Status**: `Requested`
- **Priority**: `High` | `Medium` | `Low`
- **Blocks**: Slice ID(s) in `docs/roadmap.md`
- **Target Engine File(s)**: `external/violet-engine/...`
- **Why Editor Needs This**: Concrete technical reason and what breaks without it.
- **Proposed Minimal Change** *(zero editor/CEF/WS coupling per ADR-0003)*: Smallest generic API/fix in engine.
- **Editor Workaround While Waiting**: How Editor continues independently right now.
- **Sync Checklist**: What `violet-editor` will wire up once status becomes `Ready for Sync`.
```

---

## Detailed Requests

### [ENG-001] Submodule-safe `CMAKE_MODULE_PATH` in engine root `CMakeLists.txt`
- **Status**: `Requested`
- **Priority**: `High`
- **Blocks**: `P1-1`
- **Target Engine File(s)**:
  - `external/violet-engine/CMakeLists.txt` (line 9)
- **Why Editor Needs This**:
  - Currently line 9 does `set(CMAKE_MODULE_PATH ${PROJECT_SOURCE_DIR}/cmake)`. When `violet-engine` is included via `add_subdirectory(external/violet-engine)` inside `violet-editor`, `PROJECT_SOURCE_DIR` points to `violet-editor` (overwriting/dropping `violet-engine/cmake` or vice versa) and clobbers `violet-editor`'s own `cmake/` module path (`FetchCEF.cmake`).
- **Proposed Minimal Change**:
  - Change line 9 to:
    ```cmake
    list(APPEND CMAKE_MODULE_PATH "${CMAKE_CURRENT_SOURCE_DIR}/cmake")
    ```
- **Editor Workaround While Waiting**:
  - Frontend & standalone tools (`Track A`) run completely independently via `pnpm dev:mock` without configuring CMake.
- **Sync Checklist**:
  - Update submodule pointer and verify `scripts/verify.ps1 -Native` configures cleanly with both `VIOLET_EDITOR_ENABLE_CEF=OFF` and `ON`.

---

### [ENG-002] Steppable `application` main loop & configurable asset root
- **Status**: `Requested`
- **Priority**: `High`
- **Blocks**: `P1-1`, `P1-2`, `P1-4`
- **Target Engine File(s)**:
  - `external/violet-engine/engine/core/public/core/engine.hpp` (and corresponding `.cpp`)
- **Why Editor Needs This**:
  - `violet::application` currently only exposes blocking `run()` and `exit()`.
  - To support deterministic `--smoke-test-frames=N` (exit cleanly after N frames for automated AI verification), frame-boundary CEF message pumping, and clean shutdown ordering between CEF / WebSocket / RHI, the host needs explicit lifecycle control and the ability to locate engine shader/asset paths when launched from `violet-editor/build/install/bin`.
- **Proposed Minimal Change**:
  - Split `application::run()` internally into:
    ```cpp
    bool startup();
    bool tick_once(); // returns false when exit requested
    void shutdown();
    ```
    keeping `run()` as a trivial wrapper (`if (startup()) { while (tick_once()) {} shutdown(); }`).
  - Allow passing an optional asset/shader search root in `config` dictionary (if not already supported).
- **Editor Workaround While Waiting**:
  - Current `native/app/editor_app.cpp` temporarily hooks `Editor PreUpdate` into the task graph under `app.run()`. Frontend UI progresses independently on `Track A`.
- **Sync Checklist**:
  - Refactor `editor_app::run()` to drive `startup()` / `tick_once()` / `shutdown()` and wire `--smoke-test-frames`.

---

### [ENG-003] `window_system` raw input, Unicode text (`WM_CHAR`), DPI & cursor hooks
- **Status**: `Requested`
- **Priority**: `High`
- **Blocks**: `P1-4`, `P1-5`
- **Target Engine File(s)**:
  - `external/violet-engine/engine/window/public/window/window_system.hpp` (and Win32 backend `.cpp`)
- **Why Editor Needs This**:
  - Currently `window_system` exposes polled `mouse` / `keyboard`, `on_resize()`, and `on_destroy()`.
  - CEF OSR requires raw OS/window key events (including modifier flags & repeat), Unicode character input (`WM_CHAR` / IME text so users can type in Inspector / Material Editor / Search boxes), scroll wheel deltas, per-monitor DPI scale factor changes, and setting standard OS cursor shapes (`ARROW`, `IBEAM`, `HAND`, `RESIZE_EW`, `RESIZE_NS`, etc.) requested by Chromium.
- **Proposed Minimal Change**:
  - Expose lightweight generic callback hooks (or event delegate) on `window_system` for:
    - Raw mouse move / button / wheel events
    - Raw key down/up + Unicode codepoint (`char32_t` / `WM_CHAR`) events
    - DPI scale query (`float get_dpi_scale() const`) & DPI-change callback
    - `set_cursor(window_cursor cursor)` with standard cursor enum
- **Editor Workaround While Waiting**:
  - Input arbitration state machine (`UI_FOCUSED` / `VIEWPORT_HOVERED` / `VIEWPORT_CAPTURED`) can be implemented and unit-tested purely in `native/` against an abstract input interface before wiring to `window_system`.
- **Sync Checklist**:
  - Bind `window_system` callbacks to the editor input router and forward UI-focused events into `CefBrowserHost::Send*Event`.

---

### [ENG-004] Offscreen `rhi_texture` resize deferred destruction & swapchain composite hook
- **Status**: `Requested`
- **Priority**: `High`
- **Blocks**: `P1-3`, `P1-4`
- **Target Engine File(s)**:
  - `external/violet-engine/engine/graphics/public/graphics/graphics_system.hpp`
  - `external/violet-engine/engine/graphics/public/components/camera_component.hpp`
  - Vulkan RHI texture / swapchain lifecycle implementation
- **Why Editor Needs This**:
  - Dockview splitters trigger rapid viewport resizes (`viewport.syncRects`). Recreating per-viewport offscreen `rhi_texture` targets must safely defer GPU destruction until in-flight frames finish (zero Vulkan Validation errors, see `P-003`).
  - Additionally, the editor needs an official extension point at the end of frame rendering to submit `editor_composite_pass` onto the window swapchain (blitting all active viewport textures + premultiplied-alpha CEF UI texture), plus optional readback of the final swapchain/composite image for `--dump-frame`.
- **Proposed Minimal Change**:
  - Confirm/expose safe deferred destruction API for dynamically resized offscreen `rhi_texture`s.
  - Expose a generic post-render / swapchain overlay pass callback on `graphics_system` (or allow editor to register a custom `render_graph` pass targeting the swapchain).
  - Expose a Vulkan Validation error counter/callback (or debug messenger hook) so `--fail-on-validation-error` can exit non-zero cleanly.
- **Editor Workaround While Waiting**:
  - `ViewportPanel` already syncs rect metadata in Mock mode; `editor_viewport_manager` rect diffing & zero-size guards can be unit-tested headlessly.
- **Sync Checklist**:
  - Connect `editor_viewport_manager` to real `rhi_texture` allocation, implement `editor_composite_pass`, and run `--smoke-test-frames` + `--fail-on-validation-error`.

---

### [ENG-005] `violet::log` custom `spdlog::sink_ptr` registration
- **Status**: `Requested`
- **Priority**: `Medium`
- **Blocks**: `P2-3`
- **Target Engine File(s)**:
  - `external/violet-engine/engine/common/public/common/log.hpp` (and `.cpp`)
- **Why Editor Needs This**:
  - `violet::log` currently encapsulates `std::shared_ptr<spdlog::logger> m_logger` privately with only `initialize(file_path)`. The editor's `ConsolePanel` needs to capture live engine logs without duplicating log files or scraping stdout.
- **Proposed Minimal Change**:
  - Add static `log::add_sink(spdlog::sink_ptr sink)` (and `remove_sink(const spdlog::sink_ptr& sink)` for clean shutdown).
- **Editor Workaround While Waiting**:
  - `ConsolePanel` runs in Mock mode against simulated log batches (`mock_client.ts`).
- **Sync Checklist**:
  - Implement bounded ring-buffer `spdlog` sink in `native/bridge/` and stream `log.batch` notifications to frontend.

---

### [ENG-006] `render_graph` read-only Pass/Resource topology snapshot export
- **Status**: `Requested`
- **Priority**: `Medium`
- **Blocks**: `P3-3`
- **Target Engine File(s)**:
  - `external/violet-engine/engine/graphics/public/graphics/render_graph/render_graph.hpp` (and `.cpp`)
- **Why Editor Needs This**:
  - `render_graph` keeps `m_passes`, `m_resources`, `m_references`, and `m_groups` private. `RdgGraphPanel` needs a read-only snapshot of compiled passes (name, queue/type, group, read/write resource names, transient lifetimes, and optional profiling duration) to visualize the live Render Dependency Graph.
- **Proposed Minimal Change**:
  - Add a lightweight optional snapshot struct + `render_graph::export_debug_snapshot()` (or callback invoked after `compile()`) returning pass metadata and resource read/write edges; zero runtime cost when disabled.
- **Editor Workaround While Waiting**:
  - `Track A (FE-4)` upgrades `RdgGraphPanel` with full topological layout, resource lifetime view, and **JSON snapshot import/export** so any dumped JSON snapshot can be inspected immediately before live RPC is wired.
- **Sync Checklist**:
  - Serialize snapshot in `renderer.getRdgGraph` RPC handler and verify live capture in `RdgGraphPanel`.

---

### [ENG-007] Runtime custom `.hlsli` material hot-reload & compiler diagnostics *(Optional / Future)*
- **Status**: `Requested`
- **Priority**: `Low`
- **Blocks**: Future live link for Material Graph Editor (does **NOT** block `FE-1` / `FE-2`)
- **Target Engine File(s)**:
  - `external/violet-engine/engine/graphics/public/graphics/material_manager.hpp`
  - `external/violet-engine/engine/graphics/public/graphics/shader.hpp`
  - `external/violet-engine/engine/assets/shaders/shader_configs/material_config.hlsli`
- **Why Editor Needs This**:
  - Currently materials are statically included via `MATERIAL_SHADER` / `MATERIAL_NAME` (`material_config.hlsli`) and C++ `material_instance<Constant>` subclasses (`pbr_material.hpp`).
  - Once the Material Graph Editor matures, live hot-reloading a generated `.hlsli` directly inside the engine viewport will require dynamic shader recompilation and returning DXC compile error diagnostics back to the editor.
- **Proposed Minimal Change**:
  - Defer design until `FE-1` / `FE-2` stabilize the exact generated `.hlsli` contract. Initially, the editor simply outputs drop-in `.hlsli` fragments (plus optional C++ constant struct definitions) for manual insertion into `violet-engine`.
- **Editor Workaround While Waiting**:
  - Material Graph Editor (`FE-1`, `FE-2`) outputs ready-to-paste Violet-native `.hlsli` fragments (`struct <name>`, `evaluate_varying`, `evaluate_surface` matching `pbr_material.hlsli`) + optional browser WebGL2 PBR preview.
- **Sync Checklist**:
  - TBD once engine-side dynamic material pipeline is designed.
