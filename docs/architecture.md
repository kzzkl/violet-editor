# Violet Editor 架构与实施设计文档

> **定位**：为 Violet Engine 打造的独立跨平台桌面编辑器项目（`violet-editor`），以 **Git Submodule** 方式引入 `violet-engine`。
> **核心策略**：**React + TypeScript + Dockview** 构建现代化 VS Code 级单窗口 UI，通过 **CEF 离屏渲染（OSR）** 直接合成到引擎 Vulkan 渲染管线；全栈采用宽松开源协议（MIT / BSD-3 / zlib），并专为 **AI 自主迭代与闭环验证** 优化。

---

## 1. 设计目标与核心约束

| 维度 | 目标与约束 |
| :--- | :--- |
| **窗口形态** | 单窗口、VS Code 级多面板 Docking（分屏、标签页拖拽重组、侧边栏折叠、布局持久化），不做跨 OS 独立浮窗 |
| **跨平台** | Windows 首发，架构与渲染管线原生兼容 Linux（X11/Wayland）与 macOS（MoltenVK） |
| **开源协议** | 彻底规避 Qt LGPL/商业授权复杂性，核心依赖仅使用 MIT / BSD-3 / zlib / Apache-2.0 |
| **渲染性能** | 3D 视口及多路调试贴图（VSM、GBuffer、GTAO 等）保持原生 Vulkan 零读回渲染，无 Airspace 遮挡 |
| **AI 开发友好** | 前后端分离、TypeScript 强类型协议、Vite 秒级热重载、支持浏览器独立调试与自动验收 |
| **引擎解耦** | `violet-engine` 作为子模块保持纯净，零编辑器/CEF 依赖 |

---

## 2. 技术栈与开源协议清单

| 层级 | 技术选型 | 开源协议 | 职责 |
| :--- | :--- | :--- | :--- |
| **引擎内核** | `violet-engine`（C++20 / CMake / Vulkan） | 项目自有 | ECS、场景、GPU-Driven 渲染管线、RDG、VSM、Profiler |
| **内嵌浏览器** | **CEF**（Chromium Embedded Framework，预编译包） | **BSD-3** | 无窗口离屏渲染（OSR），输出透明背景 BGRA UI 纹理 |
| **跨平台窗口** | 初期沿用 `window_win32`；跨平台阶段引入 **SDL3** | **zlib** | 统一 Win32 / Linux / macOS 窗口、Vulkan Surface、输入与光标 |
| **前后端通信** | **WebSocket + JSON-RPC 2.0**（`IXWebSocket` + `nlohmann/json`） | **BSD-3 / MIT** | 编辑器指令、状态查询、高频 Profiler/日志推送 |
| **前端框架** | **React 19 + TypeScript + Vite** | **MIT** | 编辑器全部调试面板与交互逻辑 |
| **Docking 布局** | **Dockview** | **MIT** | VS Code 级面板拖拽、分屏、多 Tab、布局序列化 |
| **UI 组件与样式** | **Tailwind CSS + Lucide Icons** | **MIT** | 深色编辑器 Design System、快捷键、Command Palette、弹窗 |
| **专业可视化** | **React Flow** / **TanStack Virtual** / **Canvas 2D** | **MIT** | RDG 依赖图 & 材质节点图 / 万级实体树与日志 / GPU Profiler 火焰图 |
| **状态管理** | **Zustand** | **MIT** | 按领域拆分编辑器状态（Scene、Selection、Renderer、Layout） |

---

## 3. 仓库结构

```text
violet-editor/
├── CMakeLists.txt                  # 顶层构建：挂载 violet-engine、拉取 CEF 预编译包、构建 editor 与 helper
├── CMakePresets.json
├── cmake/
│   └── FetchCEF.cmake              # 自动按平台拉取与配置预编译 CEF 二进制包
├── external/
│   ├── violet-engine/              # [Git Submodule] 指向 violet-engine 仓库
│   └── cef/                        # CMake 自动下载解压的 CEF 预编译分发包（不入库）
├── native/
│   ├── CMakeLists.txt
│   ├── app/                        # 主进程入口、EditorApp 生命周期、CEF Helper 子进程
│   ├── cef/                        # CEF OSR 宿主、RenderHandler（脏矩形上传）、输入与光标转发
│   ├── render/                     # 多视口离屏 rhi_texture 管理、editor_composite_pass 与着色器
│   ├── bridge/                     # WebSocket JSON-RPC 2.0 服务端、Schema Registry 与各领域 Service
│   └── commands/                   # Undo / Redo 命令栈
├── frontend/                       # React 19 + TypeScript + Vite + Dockview 前端工程
│   └── src/
│       ├── protocol/               # 强类型 JSON-RPC 契约、WebSocket Client 与离线 Mock Client
│       ├── stores/                 # Zustand 状态（scene / renderer / profiler / log / editor）
│       ├── components/             # 编辑器原子控件（DragNumberInput / Vec3Input / ColorInput 等）
│       ├── layout/                 # Dockview 工作区容器、顶部菜单栏、状态栏、Command Palette
│       └── panels/                 # Viewport / Hierarchy / Inspector / Renderer / Profiler / RDG / Console
└── docs/
    ├── architecture.md
    ├── rpc_protocol.md
    └── ai_guidelines.md
```

---

## 4. 核心系统架构

### 4.1 进程与线程模型

- **主线程**：统一运行 OS 消息循环、调用 `CefDoMessageLoopWork()`、消费 WebSocket 投递来的 RPC 命令队列、驱动 `violet::application::tick_once()`。
  - Violet Engine 内部仍由 `task_scheduler` 在后台工作线程并行执行 Task Graph。
  - 所有 Editor 对 ECS、`material_manager`、`renderer` 的读写全部发生在帧边界（`PreUpdate`），彻底避免跨线程读写 ECS 的锁竞争与崩溃。
- **网络线程**：`IXWebSocket` 在独立线程收发 JSON-RPC 消息，通过线程安全队列与主线程交换请求和响应。
- **CEF 独立子进程**：编译轻量的 `violet-editor-helper` 作为 `browser_subprocess_path`，防止 CEF 启动渲染子进程时误触发引擎初始化。

### 4.2 多视口“透明挖洞 + Vulkan 合成”渲染管线

Violet Engine 现有的 `camera_component::render_target` 已支持 `std::variant<rhi_texture*, rhi_swapchain*>`：

1. React `Dockview` 中每个 3D 视口或调试贴图面板维护一个 `background: transparent` 占位 `<div>`，通过 `ResizeObserver` 实时上报 `{ id, x, y, width, height, dpr, visible }`。
2. `editor_viewport_manager` 为每个可见视口分配与面板物理像素尺寸一致的离屏 `rhi_texture`，主相机与调试视图只按实际视口分辨率渲染。
3. 帧末在窗口 Swapchain 上执行 `editor_composite_pass`：
   - **Step 1**：清空背景，并将所有激活的 Viewport / Debug 贴图 Blit 到对应矩形区域；
   - **Step 2**：全屏采样 CEF OSR 输出的 BGRA 纹理执行 Premultiplied Alpha Blend 叠在最上层。
4. 彻底消除 Airspace 遮挡，菜单、下拉框、Command Palette 与拖拽预览框在 Windows / Linux / macOS 三端表现完全一致。

### 4.3 输入路由与焦点仲裁状态机

- `UI_FOCUSED`（默认）：光标在 UI 面板上、或前端存在打开的弹窗/右键菜单/拖拽、或焦点在文本输入框 -> 键鼠与 Unicode 文本转发给 CEF。
- `VIEWPORT_HOVERED`：光标在透明 Viewport 矩形内且 `uiPointerCaptured == false` -> 左键拾取/Gizmo、滚轮缩放交给引擎。
- `VIEWPORT_CAPTURED`：在 Viewport 内按住鼠标右键 -> 切换 `MOUSE_MODE_RELATIVE` 锁定鼠标给 3D 相机漫游，松开右键恢复。

---

## 5. `violet-engine`（Submodule 侧）最小改动清单

1. **CMake Submodule 兼容**：将根 `CMakeLists.txt` 的 `set(CMAKE_MODULE_PATH ${PROJECT_SOURCE_DIR}/cmake)` 改为 `list(APPEND CMAKE_MODULE_PATH ${CMAKE_CURRENT_SOURCE_DIR}/cmake)`。
2. **主循环可拆解**：在 `core/engine.hpp` 中将 `application::run()` 拆出 `startup()` / `tick_once()` / `shutdown()`，并允许指定资产目录路径。
3. **窗口事件钩子**：在 `window_system` 增加原始键鼠事件、Unicode 文本（`WM_CHAR`）、DPI 变化回调与光标枚举（`IBEAM`、`HAND` 等）；跨平台阶段增加 `window_sdl3` 后端与 Linux/macOS `vk_swapchain` 支持。
4. **调试接口开放**：`render_graph` 导出 Pass/Resource 依赖拓扑快照；`common/log` 允许注册自定义 `spdlog` Sink。
5. **离屏目标安全重建**：确认离屏 `rhi_texture` 在视口高频 Resize 时走 RHI 延迟释放队列无校验层报错。

---

## 6. 分阶段实施路线图

- **Phase 0（当前初始化）**：仓库骨架、Submodule 挂载、CMake/CEF 预编译下载脚本、Mock 模式可运行的完整 React + Dockview 前端工作区。
- **Phase 1**：`violet-engine` 最小适配 + CEF OSR + `editor_composite_pass` 透明挖洞多视口闭环 + 输入路由。
- **Phase 2**：`IXWebSocket` JSON-RPC 2.0 服务端 + `schema_registry` + 联调 Hierarchy / Inspector / Console 真实引擎数据。
- **Phase 3**：深度渲染调试套件（GPU Profiler 火焰图与曲线、Renderer Features 动态开关与调参、RDG React Flow 拓扑图、VSM/GBuffer 多调试视口）。
- **Phase 4**：Undo/Redo 命令栈、场景拾取与 Transform Gizmo、资产浏览器、SDL3 跨平台窗口与三端验证。
