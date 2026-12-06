# 多 Agent 协作接入点

这份清单用于比较上游提交和定位 fork 的集成边界。链接行号对应阶段 4 代码提交 `374e38dc`。更新上游时，以符号和实际 diff 为准。上游基线为 `2798e4e6`，各阶段改动可从 Git 历史追溯。

## 现有 T3 接口

| 接入点                                                                     | 行号                               | 用途                                                                                   |
| -------------------------------------------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------- |
| [共享契约入口](packages/contracts/src/index.ts#L8)                         | 8–29                               | 导出名片、角色、工单、交付验收与交接事件类型。                                         |
| [WebSocket RPC 分组](packages/contracts/src/rpc.ts#L2663)                  | 9–10、2663–2664                    | 把名片和工单 RPC 加入既有环境连接。                                                    |
| [共享 RPC 权限](packages/contracts/src/clientRpcPermissions.ts#L24)        | 19–30                              | 规定名片管理和工单操作的最低会话权限。                                                 |
| [服务端 RPC 授权](apps/server/src/auth/RpcAuthorization.ts#L49)            | 2–3、49–52                         | 校验工单列表、验收预览、名片读取和当前协作权限。                                       |
| [服务端 RPC 观测](apps/server/src/observability/RpcInstrumentation.ts#L21) | 21–31                              | 将两个 RPC 组纳入现有请求统计。                                                        |
| [WebSocket 处理器](apps/server/src/ws.ts#L2101)                            | 2–5、149–150、1549–1551、2101–2122 | 分发名片和工单操作。工单接收当前认证会话，角色绑定通过环境认证服务核对允许绑定的会话。 |
| [环境服务装配](apps/server/src/ws.ts#L4031)                                | 4031、4041、4135、4220–4224        | 为环境提供名片、工单和 Git 服务，向 WebSocket 处理器注入同一工单实例。                 |

上游的 ACP 会话实现和 Provider 包以 `2798e4e6` 为对照保持原样。工单在自己的服务中调用现有会话启动接口和 Git 服务。T3 的 ACP、编排、Git 或环境认证更新涉及下表的调用点时，需要重跑交付闭环。

## 名片、工单与验收

| 实现                                                                                                                                     | 行号                             | 用途                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| [名片与角色契约](packages/contracts/src/agentRegistry.ts#L13)                                                                            | 13 起                            | 定义 Agent 类型、主角色与附加角色、会话权限及名片 RPC。                                                                         |
| [名片服务](apps/server/src/agentRegistry/AgentRegistry.ts#L57)                                                                           | 57–85、122–151、179–203、226–255 | 存储名片、角色和会话绑定，解析实际操作者，管理 Agent 占用和完成计数。                                                           |
| [工单契约](packages/contracts/src/a2aTickets.ts#L17)                                                                                     | 17 起、54–60、99–120             | 定义状态、验收预览和结果。派单人名称及验收历史是可选字段，既有工单可直接读取。                                                  |
| [工单持久化](apps/server/src/a2aTickets/TicketStore.ts#L55)                                                                              | 47–104、138–224、228 起          | 在 SQLite 事务中记录派单、返工和状态更新。占用按仓库和文件范围校验，同一 Agent 一次领取一张活动工单。                           |
| [工单服务的 ACP 调用](apps/server/src/a2aTickets/TicketBoard.ts#L262)                                                                    | 145–191、194–259、262–343        | 通过现有启动接口建立工单线程和 worktree，后台观察会话及重启续跑，核对工作树、文件范围、提交和远端分支。                         |
| [工单角色校验](apps/server/src/a2aTickets/TicketAuthorization.ts#L5) 与 [派单、验收服务](apps/server/src/a2aTickets/TicketBoard.ts#L347) | 授权 5–21，工单 347 起           | 根据认证会话和工单身份校验派单与验收。对 Agent 拦截执行者自验，以及验收自己创建或派发的工单。派单、通过、退回与冲突记录操作者。 |
| [Git 验收](apps/server/src/a2aTickets/TicketReviewGit.ts#L37)                                                                            | 37–103、107–163                  | 从 `origin` 取默认分支与交付提交，生成预览并在通过时复核两个哈希。以 `merge-tree` 算出合并结果，成功才普通推送。                |
| [持久化和权限回归验证](apps/server/src/a2aTickets/TicketStore.test.ts#L30)                                                               | 30 起                            | 覆盖角色身份、独立文件占用、返工历史、重复请求与完成计数。                                                                      |

环境数据库为 `<base>/userdata/statev2.sqlite`。名片、角色、会话绑定分别存于 `t3_a2a_agents`、`t3_a2a_agent_roles`、`t3_a2a_agent_sessions`。工单状态、交付结果和验收历史存于 `t3_a2a_tickets`。工单状态对会话编排异步推进。合并冲突保留待验收状态，退回后使用原线程、worktree 和工单分支继续。

## 协作工作区

| 接入点                                                                                                                                                                                                                         | 行号                                       | 用途                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [工作区路由](apps/web/src/routes/_chat.collaboration.tsx#L4) 和 [生成的路由树](apps/web/src/routeTree.gen.ts#L27)                                                                                                              | 路由 4 起，路由树 27、33、56、137–141      | 在认证应用壳内提供 `/collaboration`，为环境、交接视图与减少动效保留 URL 状态。                                                                                              |
| [侧栏入口](apps/web/src/components/sidebar/SidebarChrome.tsx#L212)、[侧栏挂载](apps/web/src/components/Sidebar.tsx#L3229) 和 [返回行为](apps/web/src/components/sidebar/mainAppLocation.ts#L12)                                | 212–232、3229、12–19                       | 提供一级入口，并接入已有的主工作区返回机制。                                                                                                                                |
| [命令面板](apps/web/src/components/CommandPalette.tsx#L1880)                                                                                                                                                                   | 1880–1889                                  | 支持打开协作平台的全局命令。                                                                                                                                                |
| [设置页环境范围](apps/web/src/routes/_chat.settings.tsx#L190)、[设置搜索](apps/web/src/components/settings/settingsSearch.ts#L115) 和 [设置导航](apps/web/src/components/settings/SettingsSidebarNav.tsx#L111)                 | 190–191、31–32 与 115–116、111–112         | 兼容原有名片册、工单看板和角色配置入口。                                                                                                                                    |
| [名片状态](apps/web/src/components/agentRegistry/agentRegistryState.ts#L9) 和 [工单状态](apps/web/src/components/a2aTickets/ticketState.ts#L10)                                                                                | 两文件 9–45、10–57                         | 按所选环境读取数据，复用连接权限和命令机制。工单查询定时刷新，派单和验收成功后刷新相关状态。                                                                                |
| [协作界面](apps/web/src/components/a2aTickets/CollaborationWorkspace.tsx#L40)、[视图数据](apps/web/src/components/a2aTickets/collaborationModel.ts#L52) 和 [交接曲线](apps/web/src/components/a2aTickets/HandoffGraph.tsx#L25) | 界面 40、118、195，数据 52 起，曲线 25–109 | 复用工单编辑、验收与名片管理。按工单历史计算泳道及交接关系，已记录的身份来自真实工单。流光由 SVG 路径和页面帧回调驱动，面板和工单过渡使用 [Motion](apps/web/package.json)。 |
| [本地化目录](apps/web/src/i18n/translations)                                                                                                                                                                                   | 由 GT 生成键                               | 协作新增文案在 Web 目录登记，附中文和英文文案。                                                                                                                             |

阶段 0.5 对遥测和连接的处理独立记录在[对外通信审计](./TELEMETRY_AUDIT.md)。维护时沿用其中的保留裁定，并核对上游是否重新引入已移除的上报入口。
