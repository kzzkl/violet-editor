# Protected Code Invariants (`// WHY:` Index)

> **Purpose**: Catalog load-bearing design constraints that look "simplifiable" to a fresh AI session but will silently break the editor if removed or refactored carelessly.

---

## Convention: Inline `// WHY:` Comments

Whenever you write code whose reason is not obvious from types alone—especially around threading, GPU synchronization, CEF lifecycle, DPI math, or input arbitration—leave a short comment starting with `// WHY:` right above it, e.g.:

```cpp
// WHY: WebSocket callbacks run on IXWebSocket IO threads; Violet ECS is not thread-safe.
// Enqueue payloads here and drain exclusively on the main thread during PreUpdate (ADR-0002).
```

**Rule**: Never delete or simplify code protected by a `// WHY:` comment unless you verify the underlying constraint is genuinely obsolete and update this index + the corresponding ADR.

---

## Invariant Registry

| ID | Invariant | Protected Location(s) | Backing Reference |
| :--- | :--- | :--- | :--- |
| `INV-001` | All RPC handlers execute exclusively on the engine main thread at `PreUpdate` (after `Update Window`), never on WebSocket IO threads. | `native/bridge/rpc_server.hpp`, `native/bridge/rpc_server.cpp`, `native/app/editor_app.cpp` | `docs/adr/0002-main-thread-rpc-frame-boundary.md` |
| `INV-002` | `external/violet-engine` stays strictly editor-agnostic (zero CEF, zero WebSocket, zero `violet::editor` references). | `CMakeLists.txt`, `external/violet-engine/` | `docs/adr/0003-engine-submodule-isolation.md` |
| `INV-003` | 3D viewports use transparent DOM cutouts composited underneath the CEF OSR texture—never native OS child windows (avoids airspace issues). | `native/render/editor_composite_pass.hpp`, `frontend/src/panels/ViewportPanel.tsx` | `docs/adr/0001-cef-osr-transparent-cutout.md` |
| `INV-004` | Frontend mock mode (`pnpm dev:mock`) must remain runnable with zero C++/Vulkan/CEF build dependencies so UI panels can be developed and verified standalone. | `frontend/vite.config.ts`, `frontend/src/protocol/mock_client.ts` | `docs/architecture.md` |
| `INV-005` | Native C++ targets compile with warnings-as-errors (`/W3 /WX` on MSVC, `-Wall -Wextra -pedantic -Werror` on GCC/Clang); TypeScript compiles with `strict: true` and no unused locals/parameters. | `native/CMakeLists.txt`, `frontend/tsconfig.json` | `docs/ai_guidelines.md` |
| `INV-006` | `editor_viewport_manager` ignores empty viewport IDs and must guard zero-dimension viewports before allocating GPU targets. | `native/render/editor_viewport_manager.cpp` | `docs/memory/pitfalls.md` (`P-003`) |
| `INV-007` | High-frequency `profiler.frame` notifications bypass Zustand React state and write into non-reactive `profilerStream` / `ProfilerRingBuffer`; Canvas 2D views read via `requestAnimationFrame` and HUD badges use `lastStatsRef`-guarded low-rate polling. | `frontend/src/stores/editorStore.ts`, `frontend/src/profiler/ringBuffer.ts`, `frontend/src/profiler/profilerStream.ts`, `frontend/src/panels/profiler/ProfilerHudBadge.tsx` | `docs/memory/pitfalls.md` (`P-005`), `AGENTS.md` §2.4 |
| `INV-007` | Material graph texture sampling in `evaluate_varying` (WPO stage) must use the explicit mip-level overload `context.sample_texture(tex, sampler, uv, 0.0)` because vertex stages lack screen-space derivatives. | `frontend/src/material/compiler.ts` | `external/violet-engine/engine/assets/shaders/material.hlsli` |
