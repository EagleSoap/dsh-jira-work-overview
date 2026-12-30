# dsh-jira-work-overview

在 [DeepSeek Harness](https://github.com/deepseek-ai)（DSH）里看**你自己的** Jira 待办 —— 带真实工作流状态：三个 agent 工具、一个 `/jira` 斜杠命令、以及左栏里带未读角标的面板。

[![test](https://github.com/EagleSoap/dsh-jira-work-overview/actions/workflows/test.yml/badge.svg)](https://github.com/EagleSoap/dsh-jira-work-overview/actions/workflows/test.yml) [![release-check](https://github.com/EagleSoap/dsh-jira-work-overview/actions/workflows/release-check.yml/badge.svg)](https://github.com/EagleSoap/dsh-jira-work-overview/actions/workflows/release-check.yml)

> English docs: [README.md](README.md) · 更新记录：[CHANGELOG.md](CHANGELOG.md) · 许可：[MIT](LICENSE)

<p align="center">
  <img src="docs/images/panel.zh.png" width="1040" alt="DSH 里的 Jira 面板：按迭代分组、状态徽标、High/Highest 高亮、项目 tab 与状态筛选">
</p>

## 能做什么

- **面板** —— 一行一条任务，按迭代分组（可折叠，也可切换成**按 epic**），带项目 tab、单选**状态筛选**、准确总数、虚拟列表，每行还带它在 Jira 层级里的位置（`↳ epic APP-123` / `↳ parent`）。行底色按 **Jira 自己的优先级顺序**（`GET /rest/api/3/priority`，读不到时回退匹配 `Highest` / `High`）。
- **就地改状态** —— 点行上的状态徽标即可走该 issue 的工作流流转；只更新那一行和计数，不整表重拉。
- **整站搜索** —— 标题栏放大镜走 Jira 自己的 `text ~ "…"`（摘要 / 描述 / 评论），沿用同一套分组、tab、筛选与总数；输入 issue key 或粘贴 `/browse/APP-123` 链接可直接跳到那张卡。
- **`☰ 计划`** —— 为该任务创建一条 plan 模式会话，只要求它列出**打算做的修改**；你同意前什么都不执行。一条任务对应一条会话，`×` 归档。
- **实时监视** —— host 在后台轮询「指派给我且未完成」；新指派、状态变化会弹系统通知、亮未读角标、给出「变了什么」横幅。**你自己**改的不会通知你。
- **三个 agent 工具** —— `jira_my_work`、`jira_issue`、`jira_transition`（默认只预览，`apply: true` 才写入）。
- **可配置、双语** —— 拉取条数、监视开关与间隔、通知、界面语言（中 / 英，跟随 DSH 语言设置）、一键打开 `cordis.patch.yml`。零构建。

<img src="docs/images/panel-epic.zh.png" width="1040" alt="同一份列表按 epic 分组，其中一组横跨两个项目">

## 环境要求

DSH **0.3.0-rc.1 或更新、0.4.x 封顶**（Desktop 或 `dsh web`），且能用插件管理器（`plugin_manager`）。插件声明了 `engines.dsh: >=0.3.0-rc.1 <0.5.0`（下限要带预发布后缀，否则 `^0.3.0` 不认 `0.3.0-rc.1`）：更老的 DSH 会直接拒绝加载，而不是半残地跑起来；下一个 DSH 次版本必须先核对再放宽。一个 Jira Cloud / Server 站点、你的登录邮箱，以及你自己账号的 [API token](https://id.atlassian.com/manage-profile/security/api-tokens)。

## 安装

```bash
plugin_manager install_bundle(target="dsh-jira-work-overview")                   # npm registry
plugin_manager install_bundle(target="github:EagleSoap/dsh-jira-work-overview")  # GitHub
plugin_manager install_bundle(target="/absolute/path/to/a/checkout")             # 本地目录
```

也可以在左侧图标栏 → **Plugins** → 粘贴同样的 spec。安装会把 bundle 加进你的 profile 并插入 `cordis.patch.yml` 里的插件行；**刷新页面**（Cmd/Ctrl+R），入口就出现在 Settings 上方。

<img src="docs/images/sidebar-entry.zh.png" width="248" alt="左栏里位于 Settings 上方的「我的 Jira 待办」入口，带未读角标">

## 首次配置

<img src="docs/images/panel-connect.zh.png" width="1040" alt="首次打开：面板正文就是「连接 Jira」表单，站点地址 / 邮箱 / API token + 保存并连接">

什么都没配时，面板正文**本身就是**「连接 Jira」表单 —— 站点地址、邮箱、API token，就在原来放失败提示的位置。**保存并连接**会先用 `/rest/api/3/myself` 校验邮箱 + token，再把 token 存进 **DSH 凭据库**（键 `JIRA_API_TOKEN`）：它不进仓库、不进日志、不进界面（面板只显示 `ATAT…0000` 这样的掩码）。已经保存过的字段可以留空。

其余都在面板标题栏的**配置**里。想直接改文件？往你 profile 的 `cordis.patch.yml` 加一条覆盖行：

```yaml
- id: jira-work-overview
  config:
    baseUrl: https://your-site.atlassian.net
    email: you@example.com
    projectKey: YOURKEY   # 可选
    boardId: 42           # 可选，用来读活跃迭代
```

## 配置项

| 键 | 默认 | 含义 |
| --- | --- | --- |
| `baseUrl` | `''` | Jira 站点根地址，如 `https://your-site.atlassian.net`（**必填**） |
| `email` ✏️ | `''` | Basic 认证用的登录邮箱 |
| `apiToken` | `''` | 仅作兜底 —— 优先用 DSH 凭据库 |
| `credentialKey` | `JIRA_API_TOKEN` | 存放 token 的凭据键 |
| `projectKey` | `''` | 可选的项目标签 |
| `boardId` | — | 敏捷看板 id，用来读活跃迭代 |
| `maxResults` ✏️ | `0` | 拉取上限：`0` = 不限，否则 10–5000（安全网：5000 条 / 50 页 / 一个 `timeoutMs` 预算） |
| `timeoutMs` | `30000` | 单次 HTTP 超时，也是一次分页拉取的总预算 |
| `watchEnabled` ✏️ | `true` | 后台监视开关 |
| `watchIntervalMs` ✏️ | `60000` | 监视间隔（≥ 15000） |
| `notify` ✏️ | `true` | 有变化时弹桌面通知 |
| `language` ✏️ | `auto` | 界面 / 工具语言：`auto` / `zh` / `en` |
| `preferredEditor` ✏️ | `''` | 上次用来打开 `cordis.patch.yml` 的编辑器 |

✏️ = 面板里能改：通过 host 的 `settings` 服务写进**当前 profile 的 `cordis.patch.yml`**，立即生效、不用重启。

## 怎么用

**面板。** 项目 tab 按 issue key 前缀筛选；**Esc** 关掉最上层（状态菜单 → 配置弹窗 → 面板）。首屏先画第一页（一个往返、不查总数），全量在后台替换；翻到底时标题总数就是本地统计的行数，只有被 `--limit=` / 5000 条上限 / `timeoutMs` 截断时才问 Jira 的 `approximate-count`。

<img src="docs/images/panel-watch.zh.png" width="1040" alt="实时变化横幅，以及展开状态下拉的一行">

**计划。** `☰ 计划` 落在项目绑定的工作区，没绑定就落在 DSH 的默认工作区；首条消息带 key / 标题 / 状态 / 链接，卡内容太薄时会直接回「Jira 任务不明确」而不是瞎猜。想把计划都归到某个项目工作区，先绑一次：左栏右键工作区行 → *Link Jira project…*，再打开面板点带**虚线**的项目 tab。绑定前已经建过计划的行走旧会话 —— 用 `×` 归档后再点一次*计划*。

<img src="docs/images/plan-flow.zh.png" width="1040" alt="四步：绑定工作区 → 点虚线项目 tab → 点计划 → 徽标变蓝">

<img src="docs/images/panel-plan.zh.png" width="1040" alt="带计划徽标的行：上面两条已绑定的行有描边">

**斜杠命令。** 在命令面渲染，不消耗模型 token：

```bash
/jira                         # 我的未完成项，文本
/jira --json                  # 同上，JSON（面板走这条）
/jira --limit=200             # 本次拉取上限（0 = 不限）
/jira --status="IN QA"        # 服务端状态筛选
/jira --search="登录报错"      # 整站全文搜索（也可传 issue key）
/jira APP-4051                # 一张卡的完整信息
/jira project = APP AND duedate is not EMPTY
```

**agent 工具。** `jira_my_work`（我的任务：`scope` = `open` / `sprint` / `all` 或自己的 `jql`，另有 `status` / `limit`；结果被截断时头部给准确总数）、`jira_issue`（一张卡的全部信息，描述转纯文本，可选评论 / `worklog` / `changelog`）、`jira_transition`（列流转，或 `apply: true` 执行）。

<img src="docs/images/panel-search.zh.png" width="1040" alt="面板里的搜索：标题栏输入框展开，命中按迭代分组，带 epic 行与同样的筛选项">

## 平台差异

通知在 macOS 用 `osascript`、Windows 用 PowerShell Toast、其他平台用 `notify-send`；打开 `cordis.patch.yml`、编辑器选择、在文件管理器里定位也按同一套分派。Windows / Linux 已实现并有离线套件覆盖，但开发只在 macOS 上做 —— 那边出问题请带上面板里的报错文本开 issue。公司代理后面，DSH 需要带着启动时的代理环境变量（`NODE_USE_ENV_PROXY=1`）。

## 排障

| 现象 | 含义 |
| --- | --- |
| 没有侧栏入口，但 `plugin_manager` 显示 `active` | **0.13.2** 之前的构建浏览器半边根本没加载 —— 重装并刷新 |
| 配置弹窗报 `Reading the token state failed: HTTP 404` | **0.15.1** 之前 `/api` 路由没注册上 —— 升级 |
| 面板正文是「连接 Jira」表单 | 还没配置：填站点 / 邮箱 / token，点**保存并连接** |
| `Jira rejected this email / token pair` | Jira 回 401/403：重新生成 token |
| `Cannot reach https://… (…): ECONNRESET` / `HTTP 000` | 本机现在连不上 Jira（VPN / 代理 / 网络） |
| 页脚显示「实时监视不可用」 | 当前 shell 没暴露 fetch 通道；面板与角标降级，工具仍可用 |
| 显示「没有匹配的任务」但没有报错行 | 查询就是没结果 —— 放宽状态筛选或换个项目 tab |

升级 = 用同样的 spec 重装 + 刷新页面；profile 里的覆盖值和凭据库里的 token 都不动。逐版本说明、修过的缺陷与完整历史见 [CHANGELOG.md](CHANGELOG.md) —— 首个公开版本是 **0.13.4**，npm 上从 **0.14.0** 起每一版都有。

## 安全与隐私

- API token 存在 **DSH 凭据库**里；插件只返回掩码与来源，永远不返回原值。
- 只读**指派给你**的任务（JQL 永远从 `assignee = currentUser()` 起），只写你点的那次工作流流转，外加你自己的设置。
- 站点地址与邮箱属于个人配置：放在你的 profile 里，不放进仓库。

## 开发

```
├── index.js            host 半边：工具、/jira 命令、fetch 路由、监视循环、Jira 客户端
├── client.js           web 半边：侧栏入口、面板、配置弹窗（`__ModuleLoader__` 里的普通 React）
├── cordis.patch.yml    本 bundle 插入的插件行（只有中性默认值）
├── locale/{zh,en}.json 插件列表标题 / 描述
├── docs/images/        README 截图，由 test/dsh-jira-shot.mjs 生成
└── test/               离线套件 + 真站点套件
```

```bash
BIN="/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness"
ELECTRON_RUN_AS_NODE=1 "$BIN" test/run-offline.mjs        # 全部离线套件
ELECTRON_RUN_AS_NODE=1 "$BIN" test/dsh-jira-visual.mjs    # 渲染、虚拟列表、筛选
ELECTRON_RUN_AS_NODE=1 "$BIN" test/dsh-jira-shot.mjs      # 重出 docs/images（headless Chrome，假数据）
```

截图也是离线生成的：真实的 `client.js` 组件 + 真实插件 CSS + 一组**虚构**任务，全程不联网 —— 所以图里不会出现真实站点、账号或 issue。真站点套件从 `DSH_JIRA_ENV_FILE` 读 token，站点连不上时打 `SKIP:` 而不是报假回归。

## 许可

[MIT](LICENSE) © 2026 Zhaohong Fei
