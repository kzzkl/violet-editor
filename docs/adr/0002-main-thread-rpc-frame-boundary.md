# ADR-0002: WebSocket JSON-RPC 2.0 Consumed on Main Thread at `PreUpdate`

- **Status**: Accepted
- **Date**: 2026-12-27
- **Scope**: `native/bridge`, `native/app`, `frontend/src/protocol`

## Context

The editor frontend needs bidirectional communication with the native C++ engine (request/response commands for ECS inspection/editing, plus high-frequency server push for GPU Profiler and logs), and must work identically both inside embedded CEF and in an external development browser. Meanwhile, `violet::world`, `material_manager`, and `violet::renderer` are not safe for arbitrary concurrent mutation from network threads.

## Decision

Use **WebSocket + JSON-RPC 2.0** (`ws://127.0.0.1:9420`, `IXWebSocket` + `nlohmann/json`) as the sole transport between frontend and native host.

Incoming messages received on the WebSocket IO thread are pushed into a mutex-protected queue (`rpc_server::enqueue_raw_message`) and **drained exclusively on the engine main thread** inside the `Editor PreUpdate` task (`rpc_server::pump_main_thread`), immediately after `Update Window`.

## Alternatives Considered

- **CEF JS bindings (`CefV8Handler` / `CefMessageRouter`)**: Couples frontend tightly to CEF, breaking external browser debugging (`--dev-url`) and standalone protocol integration tests.
- **Locking ECS from the WebSocket thread**: Introduces lock contention, deadlock risks with `task_scheduler`, and subtle data races.

## Consequences & Guardrails

- **Positive**: One transport works for CEF, Vite HMR browser dev, and automated Node/Vitest protocol integration tests; zero cross-thread ECS races.
- **Must Preserve**:
  - Never touch `violet::world`, `violet::renderer`, or RHI state from WebSocket IO callbacks.
  - Keep `docs/rpc_protocol.md`, `frontend/src/protocol/types.ts`, `frontend/src/protocol/mock_client.ts`, and `native/bridge/` synchronized on every contract change.
