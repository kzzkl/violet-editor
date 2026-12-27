# AI 开发与协作规范（Violet Editor）

本文档为在 `violet-editor` 中进行开发的 AI Agent 与开发者提供统一的架构边界、编码规范与验证标准。

---

## 1. 核心架构边界

1. **禁止污染 `external/violet-engine`**：
   - `violet-engine` 作为子模块保持零 CEF、零 WebSocket、零编辑器业务依赖。
   - 引擎侧仅允许添加通用的最小扩展点（如 `tick_once()`、输入回调、只读 RDG 快照、日志 Sink）。
2. **前后端契约先于实现**：
   - 任何涉及引擎数据的面板，必须先在 `frontend/src/protocol/types.ts` 和 `docs/rpc_protocol.md` 中定义清晰的 JSON-RPC 类型，再分别实现 `native/bridge/` 服务与 `frontend/src/protocol/mock_client.ts` 模拟数据。
3. **单线程 ECS 读写安全**：
   - `native/bridge/` 中的 WebSocket 网络线程**严禁**直接访问 `violet::world` 或 `violet::renderer`；必须把请求入队，在主线程帧边界（`PreUpdate`）统一执行并回写响应。

---

## 2. 编码规范

### C++20 (`native/`)
- 严格遵循仓库根目录的 `.clang-format` 与 `.clang-tidy`（与 `violet-engine` 保持一致）：
  - 命名空间：`violet::editor`
  - 类、结构体、函数、变量：`lower_case`
  - 私有/保护成员：`m_` 前缀
  - 枚举常量与宏：`UPPER_CASE`
  - Allman 花括号风格，4 空格缩进，行宽 100。

### TypeScript / React (`frontend/`)
- 开启 `strict: true`，禁止 `any` 逃逸。
- **高频可视化禁止滥用 React State**：GPU Profiler 曲线、火焰图时间轴使用 `Canvas 2D` + `ref` 环形缓冲渲染，不要每帧触发 React 重渲染。
- **复用原子控件**：数值/向量/颜色编辑统一使用 `frontend/src/components/controls/` 下的编辑器控件，保持统一的深色紧凑视觉风格。
- **透明视口规则**：任何显示原生 Vulkan 渲染结果的面板必须确保自身容器及对应 Dockview 内容祖先节点在视口区域保持 `background: transparent`，并通过 `useViewportSlot()` 注册矩形同步。

---

## 3. 标准验证命令

### 前端验证（每次改 `frontend/` 必跑）
```bash
cd frontend
pnpm typecheck
pnpm build
```

### 原生 C++ 验证（每次改 `native/` 或 `CMakeLists.txt` 必跑）
```bash
cmake --preset windows-vs2022
cmake --build --preset windows-msvc-debug
```
