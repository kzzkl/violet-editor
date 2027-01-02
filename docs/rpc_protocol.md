# Violet Editor JSON-RPC 2.0 通信协议规范

所有前后端通信统一使用 **WebSocket + JSON-RPC 2.0**（默认端口 `ws://127.0.0.1:9420`），使 CEF 内嵌前端与外部开发浏览器共享完全一致的传输层。

---

## 1. 消息格式

### Request (Frontend → Native)
```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "entity.setProperty",
  "params": {
    "entityId": 42,
    "component": "light_component",
    "key": "cast_shadow",
    "value": true
  }
}
```

### Response (Native → Frontend)
```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": { "ok": true }
}
```

### Notification / Server Push (无 `id`)
```json
{
  "jsonrpc": "2.0",
  "method": "profiler.frame",
  "params": {
    "frameIndex": 1240,
    "frameTimeMs": 6.42,
    "fps": 155.8,
    "root": { "name": "Frame", "timeMs": 6.1, "children": [] }
  }
}
```

---

## 2. Schema 驱动属性描述格式

引擎侧 `schema_registry` 将 ECS 组件和 `render_feature` 的可编辑字段以统一 Schema 暴露，前端 `InspectorPanel` / `RendererPanel` 自动渲染控件。每个属性可附带可选 `defaultValue`（与 `value` 同类型），用于在 Inspector 中展示修改标记与一键重置默认值：

| `kind` | JSON `value` 类型 | 前端控件 | 可选约束字段 |
| :--- | :--- | :--- | :--- |
| `bool` | `boolean` | Switch | `readOnly`, `defaultValue` |
| `int` | `number` | `DragNumberInput` (整数) | `min`, `max`, `step`, `readOnly`, `defaultValue` |
| `float` | `number` | `DragNumberInput` (浮点) | `min`, `max`, `step`, `precision`, `readOnly`, `defaultValue` |
| `vec3` | `[number, number, number]` | `Vec3Input` (X/Y/Z 颜色标识) | `min`, `max`, `step`, `readOnly`, `defaultValue` |
| `color3` | `[number, number, number]` | `ColorInput` | `hdr` (`boolean`), `readOnly`, `defaultValue` |
| `enum` | `string` | Select 下拉框 | `options: string[]`, `readOnly`, `defaultValue` |
| `string` | `string` | Text Input | `readOnly`, `defaultValue` |
| `texture` | `string` | `TextureSlotInput` (资源路径 + 预览色板/预设) | `readOnly`, `defaultValue` |
| `bitmask` | `number` | `BitmaskInput` (按位切换 Flag Chips) | `flags: string[]`, `readOnly`, `defaultValue` |
| `curve` | `Array<[number, number]>` | `CurveEditor` (可交互控制点曲线) | `readOnly`, `defaultValue` |

---

## 3. 方法清单

### `viewport.*`
- `viewport.syncRects`：上报所有可见透明视口的逻辑/物理矩形 `{ viewports: ViewportRect[] }`
- `viewport.setDebugMode`：切换指定视口的调试显示模式（`final` / `albedo` / `normal` / `roughness` / `visibility` / `vsm_pages` / `gtao` / `wireframe`）

### `scene.*`
- `scene.getHierarchy`：获取当前世界实体树 `SceneNode[]`
- `scene.createEntity`：创建新实体 `{ parentId?: number | null, name?: string, template?: 'empty' | 'mesh' | 'light' | 'camera' }`，返回 `{ entity: SceneNode, scene: SceneNode[] }`
- `scene.duplicateEntity`：深拷贝指定实体及其子树 `{ entityId: number }`，返回 `{ entity: SceneNode, scene: SceneNode[] }`
- `scene.deleteEntity`：删除指定实体及其子树 `{ entityId: number }`，返回 `{ deletedIds: number[], scene: SceneNode[] }`
- `scene.changed` *(Push)*：实体增删或层级变化通知

### `entity.*`
- `entity.select`：同步当前选中的 `entityId`（联动 3D Gizmo / 高亮）
- `entity.inspect`：返回实体完整组件列表（含 Schema 与当前值）
- `entity.setProperty`：修改单个组件字段（自动记录至 `command_history`）

### `renderer.*`
- `renderer.getState`：获取当前渲染器类型（`deferred` / `path_tracing`）、可用性及所有 `render_feature` Schema
- `renderer.setActiveRenderer`：切换光栅化 / 路径追踪渲染器
- `renderer.setVisibilityRendering`：切换光栅化渲染器的 Visibility Buffer 管线开关 `{ enabled: boolean }`
- `renderer.setFeatureEnabled`：启用或禁用指定 `render_feature`
- `renderer.setFeatureParam`：修改 `render_feature` 参数
- `renderer.getRdgGraph`：获取最近一帧的 Render Graph Pass 与资源依赖快照

### `profiler.*`
- `profiler.subscribe`：订阅/取消订阅 GPU Profiler 实时帧推送
- `profiler.frame` *(Push)*：按 15~30Hz 节流推送 `rdg_profiling` 树及帧率

### `log.*`
- `log.subscribe`：订阅引擎日志流（返回历史环形缓冲）
- `log.batch` *(Push)*：批量推送新产生的 `spdlog` 日志条目

### `editor.*`
- `editor.setUiPointerCapture`：告知原生输入路由前端当前是否打开弹窗或正在拖拽 UI
- `editor.undo` / `editor.redo`：执行撤销/重做
