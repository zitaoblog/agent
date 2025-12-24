我将为您实现地面机器人的导航系统，代码将完全包含在 `mycode` 目录中，不修改 `src/file-handler.ts`。

### 1. 导航模块 (mycode/navigation)
我将在 `mycode/navigation/` 目录下创建以下文件：

*   **`mycode/navigation/grid-map.ts`**:
    *   **类 `GridMap`**: 负责将 3D Splat 点云数据投影到 XZ 平面，构建 2D 占用栅格地图。
    *   **功能**: 支持自动计算场景边界，并根据 Splat 分布生成障碍物地图。

*   **`mycode/navigation/path-planner.ts`**:
    *   **类 `PathPlanner`**: 实现 **A* (A-Star)** 路径规划算法。
    *   **功能**: 输入栅格地图、起点和终点，输出无碰撞的最优路径点序列。

*   **`mycode/navigation/manager.ts`**:
    *   **类 `NavigationManager`**: 核心管理类。
    *   **功能**:
        *   **加载目标**: 解析 `data/scene_graph.json` 格式的数据，提取物体中心点。
        *   **路径规划**: 获取当前相机位置（起点）和选定物体的中心点（终点），调用 `GridMap` 和 `PathPlanner` 生成路径。
        *   **可视化**: 在场景中绘制路径线。

*   **`mycode/navigation/ui.ts`**:
    *   **类 `NavigationUI`**: 提供简单的用户界面。
    *   **功能**:
        *   包含 "Load Scene Graph" 按钮，默认加载 `data/scene_graph.json`。
        *   显示物体列表，允许用户点击选择目标物体。
        *   点击物体后自动触发路径规划和可视化。

### 2. 集成 (mycode/main.ts)
*   **修改 `mycode/main.ts`**:
    *   实例化 `NavigationManager` 和 `NavigationUI`。
    *   将导航 UI 添加到编辑器界面中（例如添加到左侧或右侧面板）。

### 3. 工作流程
1.  用户点击 UI 上的 "Load Scene Graph"。
2.  系统读取 `data/` 下的 JSON 文件并列出物体。
3.  用户在列表中点击某个物体（如 "Desk"）。
4.  系统自动切换到第一人称视角（如果尚未切换），获取当前相机位置。
5.  系统基于点云构建地图，规划路径，并在场景中画出红线显示路径。
