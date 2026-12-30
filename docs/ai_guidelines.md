# AI 开发与协作规范（Violet Editor）

本文档为在 `violet-editor` 中进行开发的 AI Agent 与开发者提供统一的架构边界、编码规范、外置项目记忆维护方式与验证标准。

> **会话入口规则**：根目录的 [AGENTS.md](../AGENTS.md) 是每次会话自动加载的精简宪法；本文档保留更细致的工程规范。

---

## 0. 外置项目记忆体系（跨会话防失忆）

由于 AI 不具备跨会话持久记忆，本仓库将所有运行态上下文、任务进度与排坑经验显式沉淀在 Git 中：

| 文件 | 作用 | 更新时机 |
| :--- | :--- | :--- |
| [AGENTS.md](../AGENTS.md) | 自动加载的硬红线、工作流与文档索引 | 仅在顶层约束变化时 |
| [docs/memory/status.md](memory/status.md) | 当前阶段、各模块真实完成度（Stub/Mock/Live）、阻塞项、最近 10 次会话摘要 | **每次会话结束必更新** |
| [docs/roadmap.md](roadmap.md) | 双轨垂直切片看板（Track A 纯前端/独立工具 + Track B 引擎对接） | 每次切片开始/完成时 |
| [docs/memory/engine_requests.md](memory/engine_requests.md) | **引擎侧修改需求单（`ENG-NNN`）**：记录需要 `violet-engine` 改动什么、为什么改、建议最小接口与同步状态 | 发现需引擎配合时 / 引擎同步后 |
| [docs/memory/pitfalls.md](memory/pitfalls.md) | 已知坑位与排障手册（CEF、Vulkan、CMake、DPI 等） | 踩到非显而易见的坑时 |
| [docs/memory/invariants.md](memory/invariants.md) | 受保护代码不变量及 `// WHY:` 注释索引 | 新增防坑/关键不变量时 |
| [docs/adr/README.md](adr/README.md) | 架构决策记录（解释为什么选 A 不选 B） | 做出结构性技术选型时 |

配套工作流技能位于 `.agents/skills/session-handoff/SKILL.md`（任务启动与收尾交接）和 `.agents/skills/phase-audit/SKILL.md`（阶段末熵减与架构审计）。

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

统一使用根目录验证脚本（同时检查外置记忆完整性、`external/violet-engine` 子模块边界以及编译/类型检查）：

```powershell
# 前端 + 治理与子模块检查（改 frontend/ 或 docs/ 必跑）
powershell -ExecutionPolicy Bypass -File scripts/verify.ps1 -Frontend

# 原生 C++ 检查（改 native/ 或 CMakeLists.txt 必跑）
powershell -ExecutionPolicy Bypass -File scripts/verify.ps1 -Native

# 全量检查
powershell -ExecutionPolicy Bypass -File scripts/verify.ps1 -All
```
