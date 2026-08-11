# Web Workspace Shell 实施计划

> 状态：Proposed
> 分支：`codex/web-workspace-shell`
> 基线：`main@3ce299b`

## 目标

提供面向用户的 Workspace 界面，让用户明确选择 Travel 或 Creative Agent、维护两个独立 Session、查看流式 Run、Artifact、确认请求和错误恢复状态。

## 架构边界

Web 是 Presentation/UI 层，不属于 Connector 限界上下文，也不拥有领域规则。它只通过 Agent Gateway 的版本化 API 与后端交互，不直接访问 Agent 数据库、MemoryLake、队列或外部供应商。

## 范围

- Workspace Shell、Agent 切换器和独立 Session 视图。
- 消息输入、流式响应、取消/重试及断线恢复状态。
- Artifact 摘要与下载入口。
- Handoff、共享记忆和外部副作用的显式确认界面。
- 无障碍、响应式布局和可测试的错误/空/加载状态。

暂不包含完整视觉品牌、后台管理、支付、地图编辑器、视频时间线编辑器和直接 Connector 配置。

## TDD 交付步骤

1. 先创建组件测试，覆盖 Agent 切换时 Session 保留、确认弹窗、流式中断、重连和错误提示，并确认 Red。
2. 建立最小应用 Shell 与 Gateway Client Fake，使核心组件测试通过。
3. 先写状态管理测试，再实现双 Session 状态、Run 进度和 Artifact 展示。
4. 添加 API Contract Mock，验证版本错误、401/403/409/429 和部分失败。
5. 创建关键 E2E：Travel 会话、切换 Creative、返回 Travel、确认 Handoff、取消 Run。

## 验收标准

- 切换 Agent 不会丢失或混淆任何 Session、消息或 Artifact。
- 当前 Agent、Run 状态和外部动作确认对象始终清晰可见。
- 未确认动作不会由 UI 自动提交，重复点击不会产生重复命令。
- 网络断开后可安全恢复或明确告知不可恢复状态。
- 组件、API Contract、无障碍检查和关键 E2E 通过。

## 实施前门禁

需确认首版页面信息架构、登录方式、移动端优先级、流式协议、确认弹窗文案、会话历史保留/删除 UX、Artifact 预览类型和无障碍目标。
