# Violet Editor

Cross-platform desktop editor for **Violet Engine**, built with **React + TypeScript + Dockview** on top of a **C++20 + Vulkan + CEF Off-Screen Rendering (OSR)** native host.

## Architecture Overview

- **Engine Submodule**: `external/violet-engine` (pure C++20 / Vulkan rendering engine, zero editor dependencies)
- **UI Layer**: `frontend/` (`React 19`, `TypeScript`, `Vite`, `Tailwind CSS`, `Dockview`, `React Flow`, `Zustand`)
- **Native Host**: `native/` (CEF OSR overlay texture composite pass + multi-viewport offscreen render targets + WebSocket JSON-RPC 2.0 bridge)
- **Permissive Licensing**: MIT / BSD-3 / zlib across the entire stack

See detailed docs:
- [AGENTS.md](AGENTS.md) — Auto-loaded AI agent constitution, hard invariants, and session workflow
- [docs/memory/status.md](docs/memory/status.md) — Live project status, module matrix, and recent session handoff log
- [docs/memory/engine_requests.md](docs/memory/engine_requests.md) — Asynchronous modification requests for `external/violet-engine` (what, why, and sync status)
- [docs/roadmap.md](docs/roadmap.md) — Dual-track vertical-slice roadmap (Track A frontend-first tools & Track B native integration)
- [docs/adr/README.md](docs/adr/README.md) — Architecture Decision Records (ADRs)
- [docs/architecture.md](docs/architecture.md) — Architecture, rendering composite pipeline, input routing, and phased roadmap
- [docs/rpc_protocol.md](docs/rpc_protocol.md) — WebSocket JSON-RPC 2.0 protocol and schema-driven inspector specification
- [docs/ai_guidelines.md](docs/ai_guidelines.md) — Engineering conventions, external memory rules, and verification workflow

## Quick Start

### 1. Clone with Submodules

```bash
git clone --recursive https://github.com/kzzkl/violet-editor.git
# Or if already cloned:
git submodule update --init --recursive
```

### 2. Run Frontend UI (Mock Mode — No Vulkan/CEF Build Required)

```bash
cd frontend
pnpm install
pnpm dev:mock
```

Open `http://localhost:5173` to inspect the full Dockview workspace with simulated ECS hierarchy, Schema Inspector, Renderer Features, GPU Profiler, RDG Visualizer, and Console panels.

### 3. Build Native Host (CMake)

```bash
cmake --preset windows-vs2022
cmake --build --preset windows-msvc-debug --target install
```

Options:
- `-DVIOLET_EDITOR_ENABLE_CEF=ON` — Download prebuilt CEF binary distribution and enable OSR UI compositing (Phase 1+)
- `-DVIOLET_EDITOR_ENABLE_WS=ON` — Enable IXWebSocket JSON-RPC 2.0 server (Phase 2+)
- `--dev-url=http://localhost:5173` — Launch native editor loading live Vite HMR frontend
