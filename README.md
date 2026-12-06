# 多 Agent 协作控制台

这是基于 T3 Code 的个人 fork。原有会话控制台用于直接指挥 Agent，一级「协作平台」入口用于名片管理、派单、跟踪、交付和验收。两个工作区共用同一套 T3 环境、会话和 Git 工具。

## 为什么用工单协作

群聊适合随时讨论。任务一多，负责人、改动范围、提交哈希和验收结论容易散在不同消息里。工单把这些信息留在同一处，派单时预留 Agent 和文件范围，交付时核对远端提交，由验收方决定是否合并。状态墙展示谁在忙，泳道展示工单停在哪里，交接图保留有记录的派单和验收身份。

## 架构

```mermaid
flowchart LR
    UI["Web / Electron<br/>会话控制台与协作工作区"]
    RPC["T3 环境 WebSocket RPC"]
    Board["工单服务"]
    Cards["Agent 名片与角色"]
    DB[("环境 SQLite")]
    Thread["T3 会话编排"]
    Agent["ACP Agent"]
    Worktree["独立 worktree<br/>a2a/T3-工单号"]
    Review["Git 差异预览与验收"]
    Origin["项目的 Git origin"]

    UI --> RPC
    RPC --> Thread
    RPC --> Board
    RPC --> Cards
    Board --> DB
    Cards --> DB
    Board --> Thread
    Thread -->|ACP| Agent
    Agent --> Worktree
    Worktree -->|提交并推送工单分支| Origin
    Board --> Review
    Review -->|通过后推送到远端默认分支| Origin
```

派单后，后台从所选基础分支的远端提交启动会话，跟踪执行并核对 worktree、文件范围与远端提交。验收针对项目 `origin` 的默认分支生成 diff。通过时重新核对预览使用的提交，驳回须填写理由并在原会话继续。发生合并冲突时，工单留在待验收。

| A2A 概念      | 这个 fork 中的对应项                                |
| ------------- | --------------------------------------------------- |
| Agent Card    | 手工登记的 Agent 名片，包含名称、类型、技能和角色   |
| Skill         | 名片的技能标签，供派单方挑选 Agent                  |
| Task          | 工单，包含负责人、仓库、分支、文件范围和验收状态    |
| Context       | 工单关联的 T3 会话和独立 worktree                   |
| Message       | 工单指令、补充材料与返工说明，通过现有 ACP 会话传递 |
| Artifact      | 经过核对的交付提交、分支与变更文件                  |
| Status update | 环境 RPC 刷新的状态历史，供看板与交接图展示         |

A2A 在这里描述协作对象和流程。客户端与环境使用 T3 的 WebSocket RPC，环境通过现有 ACP 接入运行 Agent。

## 从源码运行

准备 Git、PowerShell 7（Windows）和 [Vite+](https://viteplus.dev/guide/)。Node 版本以根目录 [package.json](./package.json) 的 `engines.node` 为准。Git 需支持 `git merge-tree --write-tree`，宿主机须能以项目已配置的 Git 身份访问演示仓库。跑真实交付前，在宿主机安装并登录要使用的 Agent，再按 [ACP Provider](./docs/user/providers-acp.md) 配置和启用对应实例。

Windows 下从 `pwsh` 运行。已有协作版 checkout 则进入其根目录，从安装依赖开始。新建 checkout 时使用已经同步协作版提交的 fork 分支。

```powershell
git clone -c core.longpaths=true --branch t3-a2a-001 https://github.com/zhehenmiao/t3code.git t3-collaboration
Set-Location t3-collaboration
vp i --frozen-lockfile
$t3ForkHome = Join-Path (Get-Location) '.t3/fork-dev'
vp run dev --home-dir "$t3ForkHome" --no-seed --host 127.0.0.1
```

用浏览器打开终端输出的本地配对链接，随后从左侧打开「协作平台」。各 checkout 的端口可能不同，以启动输出为准。开发数据写入 `$t3ForkHome`，`--no-seed` 让它从空库开始。在 macOS 或 Linux 下用同样的 Git 和 `vp` 命令，将路径参数替换成 `"$PWD/.t3/fork-dev"`。Electron 开发入口和其他启动选项见[开发手册](./docs/operations/00_development.md#running-dev-servers)。

## 跑一张演示工单

1. 在该环境添加私有演示仓库 `t3-a2a-demo` 的本地 Git 克隆。确认它的 `origin` 和默认分支，再到「Agent 名片册」登记接单 Agent，授予执行角色。
2. 新建工单，选择项目、Agent、已启用的 ACP 实例、模型和基础分支。每行填写一个仓库相对路径。建单后打开详情并派发。
3. 在状态墙或工单详情跟进。需要批准命令或补材料时进入关联 ACP 会话处理。Agent 在分配的 worktree 提交并推送工单分支，服务端核对成功后工单进入待验收。
4. 验收人查看 diff，再通过或填写原因退回。通过且推送成功后工单关单。基础分支发生冲突时，由验收方在看到冲突后决定后续处理。

拥有访问管理权限的会话可维护名片和绑定角色。持有相应环境权限的负责人可以派单或验收。需要让已配对会话代表 Agent 操作时，先在「共享与访问」创建仅有编排读取权限的会话，再到名片的「编辑角色」绑定该会话。对已绑定的 Agent 会话，主管负责派单、执行负责接单、验收负责评审与合并。Agent 无法验收自己执行、创建或派发的工单。演示中的推送与合并只在私有演示仓库进行。

已用 Codex ACP 验证派单、真实交付、通过、驳回、冲突和 Web 协作视图。Codex 和 WorkBuddy Code CLI 已在同一个私有演示仓的独立 worktree 并行交付，两份改动均已验收合并。Antigravity（agy）测试暂缓。

## 数据与连接

会话、名片、工单及验收历史由关联环境保存在 `<base>/userdata/statev2.sqlite`，独立 worktree 存放在 `<base>/worktrees/`。业务提交沿用项目的 Git 远端。官方产品事件、反馈上传和官方 Connect 客户端诊断已从 fork 的相应入口移除。按裁定保留 T3 Connect（含活动发布和离线 Webhook）、桌面自动更新、在线模型目录和价格表、自有 OTLP 导出。外部连接的数据边界见[对外通信审计](./TELEMETRY_AUDIT.md)。

## 跟进上游的五步流程

1. **登记上游。** 用 `git remote -v` 核对 `origin` 指向自己的 fork。首次设置时运行 `git remote add upstream https://github.com/pingdotgg/t3code.git`。
2. **拉取引用。** 用 `git fetch upstream` 下载上游提交和引用。本地开发分支的内容由后续选取决定。
3. **逐项审查。** 用 `git log --oneline HEAD..upstream/main` 列出候选，用 `git show` 和 `git diff` 检查实际改动。优先核对[接入点清单](./PLUGIN_TOUCHPOINTS.md)及通信边界。
4. **选取并验证。** 在本地开发分支挑选所需的提交，逐个 cherry-pick，或合入审查过的小分支。逐处解决冲突，用独立环境和私有演示仓库完整跑一遍建单、派单、交付、预览和验收。
5. **通过后推回 fork。** 运行 `vp run check:changed`，确认本地验证后正常 push 到自己的 `origin`。推送被拒时先拉取并协调分歧，再重试。

## 项目资料

- [接入点与维护索引](./PLUGIN_TOUCHPOINTS.md)
- [变更记录](./CHANGELOG.md)
- [上游使用手册](./docs/README.md)
- [开源许可](./LICENSE)和[上游品牌规则](./TRADEMARK.md)

本项目为非官方个人 fork。MIT 许可适用于源代码。公开分发时使用自己的品牌，并遵循上游商标规则。
