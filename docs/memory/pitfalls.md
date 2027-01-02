# Known Pitfalls & Debugging Runbook

> **Purpose**: Institutional memory of bugs, environment hazards, and subtle traps encountered in `violet-editor`. Check this file before touching the listed subsystems, and append new entries whenever you spend time solving a non-obvious issue.

---

## Entry Template

```markdown
### [P-NNN] Short descriptive title
- **Area**: `native/cef` | `native/render` | `native/bridge` | `frontend` | `build` | `submodule`
- **Symptom**: What failed or looked wrong.
- **Root Cause**: Why it happened.
- **Guardrail / Fix**: What to do (and what NOT to do).
- **References**: File paths or ADR numbers.
```

---

## Active Pitfalls

### [P-001] Never modify `external/violet-engine` casually inside editor tasks
- **Area**: `submodule`
- **Symptom**: `git status` shows modified submodule state or dirty files in `external/violet-engine`; downstream builds break or diverge from upstream engine commits.
- **Root Cause**: `external/violet-engine` is a Git Submodule intended to stay 100% free of CEF/WebSocket/editor dependencies.
- **Guardrail / Fix**: Only touch `external/violet-engine` during slices explicitly authorized to add minimal engine extension points (see `ADR-0003`). Always verify cleanliness via `scripts/verify.ps1` (which fails on dirty submodules unless `-AllowDirtySubmodule` is explicitly passed).
- **References**: `docs/adr/0003-engine-submodule-isolation.md`, `scripts/verify.ps1`

### [P-002] CEF multi-process launch must use the lightweight helper binary
- **Area**: `native/cef`
- **Symptom**: Launching the editor recursively spawns full Vulkan engine windows/contexts or crashes on startup when `VIOLET_EDITOR_ENABLE_CEF=ON`.
- **Root Cause**: Chromium spawns renderer/GPU/utility child processes by re-executing the main executable unless `CefSettings.browser_subprocess_path` points to a dedicated helper binary.
- **Guardrail / Fix**: Always point `browser_subprocess_path` to `violet-editor-helper` (`native/app/helper_main.cpp`) and verify it is installed alongside `violet-editor` in `bin/`.
- **References**: `native/CMakeLists.txt`, `docs/architecture.md`

### [P-003] Offscreen viewport textures must respect RHI deferred destruction during high-frequency resize
- **Area**: `native/render`
- **Symptom**: Vulkan Validation Layers report `VkImage` / `VkImageView` destroyed while still in use by an in-flight command buffer when dragging Dockview splitters.
- **Root Cause**: Dockview `ResizeObserver` emits rapid `viewport.syncRects` updates while GPU frames referencing previous-size textures are still executing.
- **Guardrail / Fix**: Route offscreen `rhi_texture` recreation through the engine's deferred deletion queue (never destroy synchronously on resize) and guard against zero-sized (`width == 0 || height == 0`) viewports when panels are collapsed or hidden.
- **References**: `native/render/editor_viewport_manager.hpp`, `docs/architecture.md`

### [P-004] CEF OSR BGRA compositing requires Premultiplied Alpha blending
- **Area**: `native/render`
- **Symptom**: Dark halos/fringes around anti-aliased UI text, rounded borders, or translucent overlays composited over the 3D viewport.
- **Root Cause**: CEF OSR outputs BGRA buffers with premultiplied alpha. Using standard straight-alpha blending (`SRC_ALPHA, ONE_MINUS_SRC_ALPHA`) multiplies alpha twice.
- **Guardrail / Fix**: In `editor_composite_pass`, blend CEF UI over the 3D viewport using premultiplied alpha (`ONE, ONE_MINUS_SRC_ALPHA` for color) and ensure swizzle/color space (sRGB vs. linear) matches the swapchain format.
- **References**: `docs/adr/0001-cef-osr-transparent-cutout.md`, `native/render/shaders/editor_composite.hlsl`

### [P-005] Do not feed high-frequency Profiler frames into React `useState` / Zustand
- **Area**: `frontend`
- **Symptom**: UI stutters, high CPU usage in CEF renderer process, and dropped frames whenever GPU Profiler panel is open.
- **Root Cause**: Pushing 15–60Hz profiler frame trees into React state triggers full virtual DOM reconciliation across panels.
- **Guardrail / Fix**: Store incoming `profiler.frame` samples in a mutable ring buffer (`useRef` or non-reactive subscriber) and draw timelines/flamegraphs directly onto `Canvas 2D` via `requestAnimationFrame`.
- **References**: `docs/ai_guidelines.md`, `frontend/src/panels/ProfilerPanel.tsx`

### [P-006] Windows PowerShell 5.1 command syntax differences
- **Area**: `build`
- **Symptom**: Automation commands using bash syntax (`&&`, `||`, `rm -rf`, `grep`) fail on Windows PowerShell 5.1.
- **Root Cause**: Default Windows shell is PowerShell 5.1, where `&&` is not a valid statement separator.
- **Guardrail / Fix**: Prefer `scripts/verify.ps1` and PowerShell cmdlets (`;`, checking `$LASTEXITCODE`).
- **References**: `scripts/verify.ps1`

### [P-007] Windows PowerShell ExecutionPolicy blocks `pnpm.ps1`
- **Area**: `build`
- **Symptom**: Running bare `pnpm ...` in a default Windows PowerShell 5.1 session fails with `PSSecurityException: pnpm.ps1 cannot be loaded because running scripts is disabled on this system`.
- **Root Cause**: PowerShell resolves `pnpm` to `pnpm.ps1` under a Restricted execution policy.
- **Guardrail / Fix**: Invoke `pnpm.cmd` directly in ad-hoc PowerShell commands, or run `powershell -ExecutionPolicy Bypass -File scripts/verify.ps1 -Frontend`.
- **References**: `scripts/verify.ps1`, `frontend/package.json`

### [P-008] `@xyflow/react` v12 flickers entire canvas when controlled nodes strip `measured`
- **Area**: `frontend`
- **Symptom**: Dragging nodes or scrubbing inline numeric sliders causes all nodes and edges in `@xyflow/react` to flash invisible every frame; edges also cannot be selected/deleted when `onEdgesChange` omits `select` changes.
- **Root Cause**: `@xyflow/react` v12 stores DOM dimensions in `node.measured` via `dimensions` `NodeChange` events and renders nodes with `visibility: hidden` (and hides connected edges) whenever `nodeHasDimensions(node)` is false. Rebuilding fresh `Node[]` arrays from a separate graph state without preserving `measured` (or filtering out `dimensions` changes) wipes `measured` on every state update.
- **Guardrail / Fix**: Store ReactFlow `nodes`/`edges` directly and route all `onNodesChange` / `onEdgesChange` events through `applyNodeChanges` / `applyEdgeChanges`, spreading `...node` when updating `data.params` so `measured` and `selected` are preserved. When implementing Undo/Redo snapshots, merge live `node.measured` from mounted nodes (falling back to snapshot `measured` for resurrected nodes) and coalesce continuous `dragging: true -> false` moves into a single history step. Also set `panActivationKeyCode={null}` if binding `Space` to a canvas Quick Add popup (otherwise ReactFlow intercepts `Space` for panning).
- **References**: `frontend/src/panels/material/materialFlowState.ts`, `frontend/src/panels/MaterialEditorPanel.tsx`, `frontend/src/panels/rdg/rdgFlowState.ts`

### [P-009] Uninitialized submodule directory inside a Git worktree triggers false-positive dirty check
- **Area**: `build`
- **Symptom**: Running `scripts/verify.ps1` inside a parallel Git worktree (where `external/violet-engine` was not initialized) fails the submodule boundary check while the agent has uncommitted edits in `frontend/`.
- **Root Cause**: `git worktree add` creates an empty `external/violet-engine/` directory with no `.git` marker. Running `git -C external/violet-engine status --porcelain` walks upward to the parent worktree repository and reports the worker's own `frontend/` changes as dirty submodule files.
- **Guardrail / Fix**: Always check `Test-Path (Join-Path $EngineDir ".git")` before running `git -C $EngineDir status` (enforced in `scripts/verify.ps1`).
- **References**: `scripts/verify.ps1`, `scripts/worktree.ps1`

### [P-010] Shared-workspace subagents inherit uncommitted parent edits at spawn time
- **Area**: `build`
- **Symptom**: Launching parallel subagents with `Workspace: "share"` while another agent has uncommitted mid-refactor changes on the parent workspace copies those broken/uncommitted files into each subagent's isolated worktree, causing unrelated `tsc`/`vitest` failures.
- **Root Cause**: `Workspace: "share"` snapshots uncommitted working-tree state from the parent into the new worktree when spawning.
- **Guardrail / Fix**: Avoid spawning parallel subagents on a dirty parent tree when possible; if unavoidable, instruct each subagent to reset ONLY inherited unowned paths back to `HEAD` inside its own isolated worktree (`git checkout HEAD -- <unowned-paths>`) before verification so its branch diff stays strictly limited to owned files without touching the parent workspace.
- **References**: `AGENTS.md` §5, `scripts/worktree.ps1`
