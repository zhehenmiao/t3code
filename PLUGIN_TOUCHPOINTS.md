# T3 插件接入点

## 阶段 1 · Agent 名片册

以下行号对应阶段 1 交付提交中的现有 T3 文件。名片数据存入所选环境的 T3 SQLite 数据库，插件独立管理 `t3_a2a_agents` 表。

| 文件                                                      | 行号                                                         | 改动目的                                                     |
| --------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------ |
| `packages/contracts/src/index.ts`                         | 7–13                                                         | 公开名片的数据结构和 RPC 方法名。                            |
| `packages/contracts/src/rpc.ts`                           | 9、2662                                                      | 将插件 RPC 加入 T3 现有 WebSocket RPC 组。                   |
| `packages/contracts/src/clientRpcPermissions.ts`          | 19、23–24                                                    | 使客户端登记和移除操作沿用环境设置写权限。                   |
| `apps/server/src/auth/RpcAuthorization.ts`                | 2、48                                                        | 将名片读取纳入环境会话的编排读权限校验。写权限沿用共享映射。 |
| `apps/server/src/observability/RpcInstrumentation.ts`     | 1–6、20–22                                                   | 将名片 RPC 纳入现有请求计数和追踪。                          |
| `apps/server/src/ws.ts`                                   | 2、146、1546、2100–2102、4011                                | 向 RPC 层提供名片服务并绑定列表、登记和移除方法。            |
| `apps/web/src/routes/_chat.settings.tsx`                  | 190                                                          | 让名片册复用设置页的单环境选择。                             |
| `apps/web/src/components/settings/settingsSearch.ts`      | 31、114、164、1634                                           | 增加名片册的路由、标题、设置导航入口和环境范围。             |
| `apps/web/src/components/settings/SettingsSidebarNav.tsx` | 14、110                                                      | 为名片册导航项提供图标。                                     |
| `apps/web/src/routeTree.gen.ts`                           | 54、275–280、330、379、430、481、530、580、919–925、967、999 | TanStack Router 生成的名片册路由登记。                       |
| `apps/web/src/i18n/translations/de.json`                  | 22805–22846                                                  | 登记名片册界面的本地化键。                                   |
| `apps/web/src/i18n/translations/en.json`                  | 22445–22486                                                  | 登记名片册界面的英文源文案。                                 |
| `apps/web/src/i18n/translations/es.json`                  | 22737–22778                                                  | 登记名片册界面的本地化键。                                   |
| `apps/web/src/i18n/translations/fr.json`                  | 22848–22889                                                  | 登记名片册界面的本地化键。                                   |
| `apps/web/src/i18n/translations/ja.json`                  | 21693–21734                                                  | 登记名片册界面的本地化键。                                   |
| `apps/web/src/i18n/translations/ko.json`                  | 21536–21577                                                  | 登记名片册界面的本地化键。                                   |
| `apps/web/src/i18n/translations/pl.json`                  | 24372–24413                                                  | 登记名片册界面的本地化键。                                   |
| `apps/web/src/i18n/translations/pt-BR.json`               | 22753–22794                                                  | 登记名片册界面的本地化键。                                   |
| `apps/web/src/i18n/translations/ru.json`                  | 24210–24251                                                  | 登记名片册界面的本地化键。                                   |
| `apps/web/src/i18n/translations/sv.json`                  | 22590–22631                                                  | 登记名片册界面的本地化键。                                   |
| `apps/web/src/i18n/translations/zh.json`                  | 21159–21202                                                  | 增加名片册界面的中文文案。                                   |

插件实现分别位于 `packages/contracts/src/agentRegistry.ts`、`apps/server/src/agentRegistry/`、`apps/web/src/components/agentRegistry/` 和 `apps/web/src/routes/_chat.settings.agent-directory.tsx`。

## 阶段 2 · 工单系统

以下行号对应阶段 2 交付提交。本阶段的工单实现位于 `packages/contracts/src/a2aTickets.ts`、`apps/server/src/a2aTickets/`、`apps/web/src/components/a2aTickets/` 和 `apps/web/src/routes/_chat.settings.task-board.tsx`。

| 文件                                                      | 行号                                                           | 改动目的                                                |
| --------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------- |
| `packages/contracts/src/index.ts`                         | 7–14                                                           | 公开工单类型和 RPC 方法名。                             |
| `packages/contracts/src/rpc.ts`                           | 10、2664                                                       | 将工单 RPC 加入现有 WebSocket RPC 组。                  |
| `packages/contracts/src/clientRpcPermissions.ts`          | 20、24–25                                                      | 建单和派发沿用编排操作权限。                            |
| `apps/server/src/auth/RpcAuthorization.ts`                | 2、49                                                          | 工单列表沿用编排读权限。                                |
| `apps/server/src/observability/RpcInstrumentation.ts`     | 2、21–23                                                       | 将工单 RPC 纳入现有请求计数和追踪。                     |
| `apps/server/src/ws.ts`                                   | 2–3、149、1550–1551、2105–2109、4031、4125、4210–4215          | 注册环境级工单服务与 RPC 处理器，由服务器后台推进状态。 |
| `apps/web/src/routes/_chat.settings.tsx`                  | 191                                                            | 复用设置页的单环境选择。                                |
| `apps/web/src/components/settings/settingsSearch.ts`      | 32、116、167、1638                                             | 注册看板的路由、标题、导航和环境范围。                  |
| `apps/web/src/components/settings/SettingsSidebarNav.tsx` | 15、112                                                        | 为工单看板导航项提供图标。                              |
| `apps/web/src/routeTree.gen.ts`                           | 32、162–166、359、409、461、513、563、614、777–783、1009、1042 | TanStack Router 生成的工单看板路由登记。                |
| `apps/web/src/i18n/translations/de.json`                  | 22846–22890                                                    | 增加工单看板本地化键。                                  |
| `apps/web/src/i18n/translations/en.json`                  | 22486–22530                                                    | 增加工单看板英文源文案。                                |
| `apps/web/src/i18n/translations/es.json`                  | 22778–22822                                                    | 增加工单看板本地化键。                                  |
| `apps/web/src/i18n/translations/fr.json`                  | 22889–22933                                                    | 增加工单看板本地化键。                                  |
| `apps/web/src/i18n/translations/ja.json`                  | 21734–21778                                                    | 增加工单看板本地化键。                                  |
| `apps/web/src/i18n/translations/ko.json`                  | 21577–21621                                                    | 增加工单看板本地化键。                                  |
| `apps/web/src/i18n/translations/pl.json`                  | 24413–24457                                                    | 增加工单看板本地化键。                                  |
| `apps/web/src/i18n/translations/pt-BR.json`               | 22794–22838                                                    | 增加工单看板本地化键。                                  |
| `apps/web/src/i18n/translations/ru.json`                  | 24251–24295                                                    | 增加工单看板本地化键。                                  |
| `apps/web/src/i18n/translations/sv.json`                  | 22631–22675                                                    | 增加工单看板本地化键。                                  |
| `apps/web/src/i18n/translations/zh.json`                  | 21202–21246                                                    | 增加工单看板中文文案。                                  |

阶段 1 的插件文件 `apps/server/src/agentRegistry/AgentRegistry.ts` 第 15–16、87–105 行增加占用与释放接口，用于在同一个 SQLite 事务中协调名片状态和工单派发。

工单和状态历史保存在环境数据库的 `t3_a2a_tickets`。派发先持久化工单和占用，再由后台启动 T3 的 ACP 会话。后台读取该会话的执行状态和重启续跑记录。收到用户输入请求时，派单方可在原 ACP 会话补充材料。任务结束后，后台用 Git 核对工作树、文件范围和远端分支的提交。核对成功后将交付回填为待验收。看板通过环境 RPC 定期刷新。

## 阶段 3 · 交付验收

以下行号对应阶段 3 交付提交。验收逻辑位于 `apps/server/src/a2aTickets/`，界面复用工单看板。

| 文件                                                  | 行号        | 改动目的                                   |
| ----------------------------------------------------- | ----------- | ------------------------------------------ |
| `packages/contracts/src/index.ts`                     | 9、14–16    | 公开预览、通过、驳回与验收结果类型。       |
| `packages/contracts/src/clientRpcPermissions.ts`      | 26–27       | 合并需要源码写权限，驳回沿用编排操作权限。 |
| `apps/server/src/auth/RpcAuthorization.ts`            | 50          | 验收预览沿用编排读权限。                   |
| `apps/server/src/observability/RpcInstrumentation.ts` | 24–26       | 为验收 RPC 登记请求计数和追踪。            |
| `apps/server/src/ws.ts`                               | 2106–2111   | 把验收 RPC 交给工单服务。                  |
| `apps/web/src/i18n/translations/de.json`              | 22890–22915 | 登记验收界面的本地化键。                   |
| `apps/web/src/i18n/translations/en.json`              | 22530–22555 | 登记验收界面的英文源文案。                 |
| `apps/web/src/i18n/translations/es.json`              | 22822–22847 | 登记验收界面的本地化键。                   |
| `apps/web/src/i18n/translations/fr.json`              | 22933–22958 | 登记验收界面的本地化键。                   |
| `apps/web/src/i18n/translations/ja.json`              | 21778–21803 | 登记验收界面的本地化键。                   |
| `apps/web/src/i18n/translations/ko.json`              | 21621–21646 | 登记验收界面的本地化键。                   |
| `apps/web/src/i18n/translations/pl.json`              | 24457–24482 | 登记验收界面的本地化键。                   |
| `apps/web/src/i18n/translations/pt-BR.json`           | 22838–22863 | 登记验收界面的本地化键。                   |
| `apps/web/src/i18n/translations/ru.json`              | 24295–24320 | 登记验收界面的本地化键。                   |
| `apps/web/src/i18n/translations/sv.json`              | 22675–22700 | 登记验收界面的本地化键。                   |
| `apps/web/src/i18n/translations/zh.json`              | 21246–21272 | 增加验收界面的中文文案。                   |

通过验收前会重新核对预览关联的提交，先在 Git 对象库计算合并，再向默认分支发起普通推送。冲突会记在待验收工单上，供远程客户端重新打开时查看。驳回会保留工作树和 ACP 会话，用原工单身份续派返工。阶段 1 的 `apps/server/src/agentRegistry/AgentRegistry.ts` 增加完成计数接口，与工单关单一起提交到环境数据库。

## 补充 · 角色权限

| 文件                                                  | 行号                                       | 改动目的                                                                         |
| ----------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------- |
| `packages/contracts/src/index.ts`                     | 21、25–27                                  | 公开角色、会话权限与角色指派契约。                                               |
| `packages/contracts/src/clientRpcPermissions.ts`      | 24–30                                      | 名片管理沿用访问管理权限。工单接受只读配对的会话，操作权限由工单服务按角色判定。 |
| `apps/server/src/auth/RpcAuthorization.ts`            | 52                                         | 允许有编排读取权限的会话查询自身协作权限。                                       |
| `apps/server/src/observability/RpcInstrumentation.ts` | 30–31                                      | 登记角色指派和协作权限查询。                                                     |
| `apps/server/src/ws.ts`                               | 5、2103、2105、2107、2109、2111、2115–2122 | 将已认证的会话传给工单服务，并由环境认证服务核对可绑定会话。                     |
| `apps/web/src/i18n/translations/de.json`              | 22915–22928                                | 登记角色界面的本地化键。                                                         |
| `apps/web/src/i18n/translations/en.json`              | 22555–22568                                | 登记角色界面的英文源文案。                                                       |
| `apps/web/src/i18n/translations/es.json`              | 22847–22860                                | 登记角色界面的本地化键。                                                         |
| `apps/web/src/i18n/translations/fr.json`              | 22958–22971                                | 登记角色界面的本地化键。                                                         |
| `apps/web/src/i18n/translations/ja.json`              | 21803–21816                                | 登记角色界面的本地化键。                                                         |
| `apps/web/src/i18n/translations/ko.json`              | 21646–21659                                | 登记角色界面的本地化键。                                                         |
| `apps/web/src/i18n/translations/pl.json`              | 24482–24495                                | 登记角色界面的本地化键。                                                         |
| `apps/web/src/i18n/translations/pt-BR.json`           | 22863–22876                                | 登记角色界面的本地化键。                                                         |
| `apps/web/src/i18n/translations/ru.json`              | 24320–24333                                | 登记角色界面的本地化键。                                                         |
| `apps/web/src/i18n/translations/sv.json`              | 22700–22713                                | 登记角色界面的本地化键。                                                         |
| `apps/web/src/i18n/translations/zh.json`              | 21272–21285                                | 增加角色界面的中文文案。                                                         |

总负责人从持有访问管理权限的已认证 T3 会话进入。为 Agent 配对时只授予编排读取权限，再在名片的「编辑角色」绑定该会话。该会话通过工单接口取得卡片对应的派单或验收权限。撤销会话沿用 T3 的「共享与访问」。旧名片默认主角色为执行，既有工单无需回填才能由总负责人验收。

服务端在执行 Git 或写入工单状态前，核对已认证的 Agent 身份和工单中的派单、接单身份。总负责人保留原环境范围校验。此处只约束协作工单操作，仓库自身的推送权限仍由 Git 远端管理。角色改变不修改 ACP 会话的认证实现。
