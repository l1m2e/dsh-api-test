# dsh-api-test

DeepSeek Harness（DSH）插件：从代码库生成接口测试（场景 / 套件 / 单接口用例 / 数据驱动），通过 Apifox CLI 同步到 Apifox 并运行；面板是 Apifox 式顶部页签工作台，覆盖场景设置、流程控制、前后置处理器、报告与定时任务、项目资源只读浏览。

配套示例项目在另一个仓库 [shop-admin-demo](https://github.com/l1m2e/shop-admin-demo)（Hono + Vue 的购物后台，`api-tests/` 里带全套已生成的测试资产）。两个仓库并列克隆，插件默认就会打开它：

```
<anywhere>/
├── dsh-api-test/        ← 本仓库（插件）
└── shop-admin-demo/     ← 示例项目
```

对着一个真实项目说「帮我测订单发货流程」即可触发：Agent 读 OpenAPI / 生成的 API 层 / 路由表 / 后端校验，起草场景 YAML，校验后同步到 Apifox 并运行，右侧栏「自动化测试」面板里可以运行 / 同步 / 分析。

安装并启用插件会自动向 DSH 注册两个技能，不需要另行安装或复制到用户技能目录：

| 技能 | 用途 | 示例指令 |
|---|---|---|
| 场景测试 `api-test` | 创建 `api-tests/scenarios/` 下的 YAML，校验并按要求同步、运行 Apifox 场景 | 「使用 api-test 创建订单发货场景测试」 |
| 端到端测试 `e2e-test` | 创建 `api-tests/e2e/` 下的 Playwright 测试，包含 `@guide` 说明，按要求运行并返回截图、录像 | 「使用 e2e-test 创建订单页面端到端测试」 |

两个技能随插件一起打包，关闭推荐卡片也能调用；禁用或卸载插件会撤销注册。推荐卡片仅是可选执行入口，用户已要求同步或运行时 Agent 直接完成已授权操作。

配置 `auth.loginPath` 时，同步会在 Apifox 场景首部添加可见的「登录并获取 token（自动）」请求，再执行业务步骤；已有显式登录步骤则保留。账号来自所选 Apifox 环境变量（如 `ADMIN_USER`、`ADMIN_PASSWORD`），token 仅用于本次运行，因此也可从 Apifox 客户端运行。

## 组成

| 文件 | 作用 |
|---|---|
| `index.js` | Host：注册 `api_test_discover / validate / sync / run / e2e / resources / report / schedule / connect_link` 九个工具、`api-test/scenario` 卡片种类、`api-test` 与 `e2e-test` 两个 skill、面板 HTTP API（workbench/history/reports/resources/schedules/action） |
| `client.js` | Client：右侧栏「接口测试」工作台（顶部页签：场景/端到端/套件/用例/数据/报告/资源；场景详情内子页签：测试步骤/测试数据/测试报告/CI/CD/场景设置）与聊天卡片正文 |
| `lib/ir.js` | 资源 IR 的 zod schema（场景/套件/单接口用例）、YAML 读写、lint、摘要 |
| `lib/openapi.js` | OpenAPI/Swagger 解析、本地 `$ref` 内联、operation 索引 |
| `lib/discover.js` | 项目画像检测（Kubb/Orval/openapi-typescript、路由表、后端、鉴权）、生成文件与调用点映射 |
| `lib/service.js` | 工具/卡片/面板共用的操作：discover、validate、sync/run（三种资源）、workbench、resources、reports、schedules、exportProject、updateScenarioSettings、history |
| `lib/apifox.js` | Apifox CLI 适配：载荷生成（全部步骤类型与处理器）、`cli-schema validate`、创建/更新、run 家族（完整 runner 选项）、套件/用例/数据/报告/定时任务/资源只读封装、报告摘要 |
| `lib/e2e.js` | 项目浏览器端到端：`api-tests/e2e/` 下 spec 的列出、@guide 人话注释解析、读写与 Playwright 运行（JSON 报告摘要、截图/录像附件） |
| `skills/api-test.md` | 接口测试场景方法论：条件确认 → 接口地图 → 流程阅读 → IR 起草（含场景设置、处理器、控制流、套件、数据驱动）→ 校验 → 卡片 |
| `skills/e2e-test.md` | 端到端测试场景方法论：条件确认（前端可达、模块格式、账号）→ 页面地图 → 起草 Playwright spec（`@guide` 注释、角色/文案定位、用例自洽）→ `api_test_e2e` 运行与修复 → 回答 |

## 目标项目的条件

最低要求：可读取的项目源码及接口文档、可达的测试环境。插件生产依赖包含 `apifox-cli` 和 `@playwright/test`，通过 DSH 的 Node/Electron 运行时调用，无需全局安装。Apifox 同步与运行还需访问令牌（`APIFOX_CLI_ACCESS_TOKEN`）和 `api-tests/project.yaml` 里的 `apifox.projectId`；浏览器运行需要系统 Chrome。

## 功能面（对应 Apifox CLI 2.2.12）

| 功能组 | 支持方式 |
|---|---|
| 场景设置 | 场景 YAML 顶层 `options`/`priority`/`tags`/`pre`/`post`；面板「场景设置」页编辑并写回 YAML，同步进 Apifox |
| 步骤前后置 | 步骤级 `pre`/`post` 处理器：脚本 / 公共脚本 / 等待 / 数据库取数；断言与提取沿用 `assert`/`extract` |
| 流程控制 | `kind: if/loop/forEach/group/delay/script/scenario/socket` 步骤，含 `elseSteps`、`breakWhen`、循环级 `onError` |
| 测试套件 | `api-tests/suites/*.yaml`（静态条目 + 动态筛选），同步/运行/聚合报告 |
| 单接口用例 | `api-tests/cases/*.yaml`，同步时解析端点与用例分组 |
| 数据驱动 | 场景绑定 `dataId`/`dataFile`，运行自动 `-d`；套件级 `run.iterationData` |
| 运行/报告/定时 | runner 全选项（次数/变量覆盖/HTML/JUnit/回传云端/通知等）、云端报告列表与下载、定时任务列表/触发/创建（需自托管 Runner） |
| 项目资源 | 只读浏览：环境、全局/团队变量、接口、数据模型、模块、Mock、公共参数、响应组件、鉴权组件、数据库连接、公共脚本、Runner、目录；改动走 Agent 确认流程 |

## 安装

在 DSH 的 **Plugins › Add plugin** 里选择本目录；或由 Agent 用 `plugin_manager install_bundle` 安装。安装后新会话里 Agent 拥有九个工具（`api_test_connect_link` 可生成 Web GUI 登录链接，方便浏览器连接本 Host）和两个 skill：说「帮我测订单发货流程」触发 `api-test`（接口测试场景），说「走一遍后台的订单页面」触发 `e2e-test`（浏览器端到端）。

本地目录安装采用链接方式，请保留源码目录；分发时可用 `pnpm pack` 生成包含两个技能的安装包。

面板默认打开 `defaults.json` 里 `root` 指向的项目（`../shop-admin-demo`，相对插件目录解析）；不存在时面板为空，用「添加项目」指向任意含 `.git` 或 `package.json` 的仓库根目录即可。

## 本地检查

```sh
pnpm install                                # 含 react / react-dom / jsdom（面板 jsdom 测试用）
node scripts/smoke.mjs                      # IR / 服务层冒烟（默认读 ../shop-admin-demo）
node scripts/wiring.mjs                     # 工具与面板路由接线
node scripts/skills-check.mjs               # 技能发现、加载、取消、卸载/重载与卡片示例；全离线
node scripts/render.mjs                     # 面板 jsdom 交互测试
node scripts/run-all.mjs                    # 全部场景同步 + 运行（需 apifox-cli + 令牌）
node scripts/e2e.mjs                        # Host 路由 / 服务层端到端（真实 Apifox）
```

## 端到端测试（Playwright，内置）

面板 UI 的静态端到端测试用微软的 **Playwright** 编写，内置在插件源码里（`tests/e2e/`），
覆盖面板全部用户流程：标签切换、项目切换下拉、添加项目弹窗（含报错/Esc/真实添加清理）、
场景/套件/用例详情与子标签、真实运行与结果统计、数据/报告/资源页。

```sh
pnpm exec playwright install chromium   # 首次：下载浏览器
npm run e2e:auth                        # 首次：一次性「连接到此 Host」认证（生成可复用状态）
npm run test:e2e                        # 之后随时随地重跑，无需 Agent 在场
```

详见 `docs/E2E.md`。

## 项目端到端（面板「端到端」页签）

面板还会列出目标项目 `api-tests/e2e/*.spec.[cm]js` 的浏览器测试（Playwright，无头系统 Chrome），
支持单文件或全部运行，失败自动附带截图与录像。为了让不懂测试的人也能看懂每个文件在测什么，
列表按 spec 文件里的 `@guide` 注释渲染成人话卡片：

- 文件级（写在文件头附近）：`// @guide 标题：<名字>`、`// @guide 说明：<这个文件测什么>`、
  `// @guide 重复运行：<反复跑会发生什么>`、`// @guide 前提：<运行条件>`。
- 用例级：每个 `test(...)` 上方写一行 `// @guide 用例：<这条在验证什么>`，按出现顺序对应到各用例。

没有 `@guide` 注释的文件仍可列出和运行，卡片只显示文件名并提示补注释；解析在 `lib/e2e.js` 的 `parseGuide`。
示例见 [shop-admin-demo](https://github.com/l1m2e/shop-admin-demo) 的 `api-tests/e2e/shop-admin-ui.spec.js`。新建浏览器端到端用例时（无论人写还是
Agent 生成）都应带上这些注释；让 Agent 生成走 `e2e-test` skill，`api_test_e2e` 工具负责列出与运行。
