# ADR-0001: CEF Off-Screen Rendering (OSR) with Transparent Cutout Vulkan Composite

- **Status**: Accepted
- **Date**: 2026-12-27
- **Scope**: `native/cef`, `native/render`, `frontend`

## Context

`violet-editor` needs a VS Code-grade single-window docking UI (split panes, drag-and-drop tabs, node graphs, GPU flamegraphs) across Windows, Linux, and macOS while rendering zero-readback Vulkan 3D viewports and multiple debug render targets (VSM, GBuffer, GTAO) under permissive open-source licenses.

## Decision

Render the entire editor UI using **React + TypeScript + Dockview** inside **CEF Off-Screen Rendering (OSR)**, producing a transparent-background BGRA texture uploaded via dirty rectangles.

Each 3D viewport panel renders a `background: transparent` placeholder `<div>` and reports its bounding rect (`viewport.syncRects`). The native Vulkan frame renders active viewports to offscreen `rhi_texture` targets and executes `editor_composite_pass` onto the swapchain:
1. Blit visible viewport / debug textures into their reported rectangles.
2. Composite the CEF OSR UI texture fullscreen on top using premultiplied alpha blending.

## Alternatives Considered

- **Qt (Widgets/QML)**: LGPL/commercial licensing friction and heavyweight C++ UI iteration for AI-led development.
- **Dear ImGui**: Fast to bootstrap, but weak layout/styling/ecosystem for complex rich panels (node graphs, virtualized trees, VS Code-grade docking & command palette).
- **Native child HWND / WebView2 overlay**: Causes OS airspace bugs (menus, popups, drag previews clipped behind 3D viewports) and inconsistent cross-platform behavior.

## Consequences & Guardrails

- **Positive**: Zero airspace glitches; identical UI stack in embedded CEF and standalone browser (`pnpm dev:mock` / `--dev-url`); fast AI UI iteration with Vite HMR.
- **Must Preserve**:
  - Viewport panel containers and their Dockview content ancestors must remain `background: transparent`.
  - `editor_composite_pass` must use premultiplied alpha blending for CEF BGRA output.
  - Native input routing must arbitrate `UI_FOCUSED` / `VIEWPORT_HOVERED` / `VIEWPORT_CAPTURED` states accurately.
