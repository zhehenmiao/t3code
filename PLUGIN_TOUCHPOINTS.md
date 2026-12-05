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
