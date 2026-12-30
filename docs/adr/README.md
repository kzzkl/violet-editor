# Architecture Decision Records (ADR)

This directory stores concise records of structural decisions made in `violet-editor`.
Every ADR explains **why** a choice was made so future AI sessions do not accidentally undo deliberate trade-offs.

## Index

| ID | Title | Status | Date |
| :--- | :--- | :--- | :--- |
| [ADR-0001](0001-cef-osr-transparent-cutout.md) | CEF Off-Screen Rendering (OSR) with Transparent Cutout Vulkan Composite | Accepted | 2026-12-27 |
| [ADR-0002](0002-main-thread-rpc-frame-boundary.md) | WebSocket JSON-RPC 2.0 Consumed on Main Thread at `PreUpdate` | Accepted | 2026-12-27 |
| [ADR-0003](0003-engine-submodule-isolation.md) | Keep `external/violet-engine` Pure via Minimal Extension Points | Accepted | 2026-12-27 |

## Creating a New ADR

Copy [TEMPLATE.md](TEMPLATE.md) to `NNNN-short-kebab-title.md`, fill it concisely (aim for < 60 lines), and add a row to the table above.
