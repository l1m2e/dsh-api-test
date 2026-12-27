# 端到端测试场景生成（e2e-test）

把用户描述的"页面操作流程"变成可执行的浏览器端到端测试：读路由表和页面组件，在目标项目的 `api-tests/e2e/` 下写出 Playwright spec，用插件内置的 Playwright（无头、系统 Chrome）运行，失败自动附带截图与录像。spec 里的 `@guide` 注释会被面板「端到端」页签渲染成人话卡片，让不懂测试的人也能看懂每个文件、每条用例在验证什么。

只测接口、不开浏览器时用 `api-test` 技能（Apifox 场景 / 套件 / 单接口用例）；本技能负责真实打开网页、点按钮、填表单、看页面。

## 工具与产物

| 工具 | 作用 | 何时调用 |
|---|---|---|
| `api_test_discover` | 扫描项目：前端根目录、路由表、页面组件及其 API 调用点；写 `api-tests/project.yaml` | 进入一个项目时调用一次 |
| `api_test_e2e` | `action=list`（默认）：列出 `api-tests/e2e/*.spec.[cm]js` 与各文件的 `@guide` 解析结果，缺配置时生成 `playwright.config.mjs`；`action=run`：运行单个文件（`path`）或全部，返回每条用例的状态、耗时、错误与截图/录像附件 | 先 list 看现有约定；写完 spec 后 run |

产物：`api-tests/e2e/<journey>.spec.js`（一条用户流程一个文件）和 `api-tests/e2e/playwright.config.mjs`（`use.baseURL` 指向前端开发服务器，默认 `http://127.0.0.1:5173`）。写 spec 用普通的文件写入工具。

## 流程

### 0. 确认条件

`api_test_discover` 看 `frontend.root`、`callSites[].route`、`notes`；`api_test_e2e action=list` 看已有 spec 的命名和写法。确认三件事：

- **前端可达**：按项目的 `vite.config` / dev 脚本端口核对 `playwright.config.mjs` 的 `use.baseURL`，不对就改。开发服务器没起时把启动命令告诉用户，让用户启动；用户明确让你启动时才用后台任务拉起并确认可达。
- **模块格式**：运行器通过 `NODE_PATH` 注入插件自带的 `@playwright/test`，这只对 `require` 生效；ESM `import` 会向上查找 `node_modules`，只有项目自己装了 `@playwright/test` 才解析得到。所以项目不是 `type: module` 时写 `.spec.js` + `require`；是 `type: module` 时写 `.spec.cjs` + `require`。
- **账号**：登录凭据从环境变量读（`process.env.ADMIN_USER`），不把密码写进 spec；演示项目的本地默认值可以写 `||` 回退，并在 `@guide 前提` 里注明。

### 1. 建立页面地图

从 discover 的 `callSites` 按文件归类，`route` 字段给出页面路径。逐页读页面组件（Vue SFC / React 组件）找：

- 路由路径与页面标题（`h1`、面包屑、菜单名）。
- 可交互元素的真实文案：按钮、链接、表单 label、占位符、表格列名。定位优先级：`getByRole` + `name` > `getByLabel` / `getByText` > `getByPlaceholder`；项目有 `data-testid` 约定才用 `getByTestId`。不依赖 class 名和 DOM 层级索引。
- 每个操作后用户能看到的结果：跳转的 URL、出现的提示、表格新增的行、状态标签的变化。
- 错误分支：必填校验提示、接口失败时的 toast 文案，是反例的来源。

### 2. 起草 spec

- 文件名小写 kebab-case，对应一条用户流程（`order-create.spec.js`）；一条流程一个文件，文件之间互不依赖。
- 文件头写 `@guide` 注释，面板据此渲染卡片：

```js
// @guide 标题：订单管理核心流程
// @guide 说明：登录后新建一笔订单，确认它出现在订单列表里，再取消它。
// @guide 重复运行：每次新建一条带时间戳备注的订单并在用例末尾取消，不留脏数据。
// @guide 前提：前端(127.0.0.1:5173) 与后端(127.0.0.1:3100) 已启动；账号在 SHOP_ADMIN_USER / SHOP_ADMIN_PASSWORD。
```

- 每个 `test('标题', …)` 上方一行 `// @guide 用例：<这条在验证什么>`，用业务语言（"新建订单后列表出现该订单"），不写"点击按钮然后断言"。用例标题用字符串字面量；解析器只统计 `test(` / `it(` 直接开头的用例，`test.skip` / `test.only` 不计入，会让后面的用例注释错位。
- 每条用例自成一体：自己登录（抽成 `login(page)`）、自己准备和清理数据，不依赖上一条用例留下的状态。流程很长时可用 `test.use({ storageState })` 复用登录态，但至少保留一条真实走登录页的用例。
- 断言用户能看到的东西：`toBeVisible()`、`toHaveURL()`、`toHaveText()`；等接口用 `page.waitForResponse`，等元素靠 `expect` 的自动重试；不写 `waitForTimeout`。
- 会改数据的流程（下单、删除、审核）：在 `@guide 重复运行` 里写清反复跑会发生什么，用时间戳后缀避免冲突，或在用例末尾清理。

### 3. 运行与修复

`api_test_e2e action=run`，`path` 填刚写的文件（如 `api-tests/e2e/order-create.spec.js`）；省略 `path` 跑全部。读 `stats`（expected / unexpected / flaky / skipped）和 `tests[]`：

- `ok: false`（`status` 为 `failed` / `timedOut`）：看 `error`（截断到 300 字）和 `attachments`（失败截图、录像路径），对照页面源码判断是定位错、文案变还是等待不够，修完再跑。`net::ERR_CONNECTION_REFUSED` 说明 baseURL 上的前端没起。
- `stats.flaky > 0`：有用例重试后才通过，通常是等待不足，改成等具体响应或元素。
- `tests` 为空且带 `diag`：Playwright 没跑到用例（配置、模块格式、浏览器缺失），看 `diag.stderrTail`。
- 运行前先确认副作用：真实下单、发消息、删除数据的流程要问过用户再跑；演示或测试环境可直接跑。单条用例超时取 `playwright.config.mjs` 的 `timeout`（生成默认 60 秒）；录像总量超过 20 MB 时自动删掉已通过用例的录像，失败录像与截图保留。

### 4. 回答

用用户的语言说明：写了哪个文件、几条用例、各自验证什么；运行结果（通过 / 失败 / 跳过）；失败用例给出原因判断和附件路径（截图、录像），以及是测试问题还是产品缺陷；提醒面板「端到端」页签能看到人话卡片并随时重跑。本技能不产生卡片，不要输出 `action-card` 代码块。

## 退化规则

| 条件 | 做法 |
|---|---|
| 没有前端代码 | 端到端不适用，改用 `api-test` 技能写接口场景 |
| 没有路由表 | 从框架路由配置推断（Vue Router `routes`、React Router `path`、Next 的 `app/` 目录），在 `@guide 前提` 里注明 |
| 开发服务器未启动 | 写好 spec，把启动命令告诉用户，让用户在面板「端到端」页签点运行 |
| 页面元素没有稳定文案 | 用 `getByRole` + 正则匹配；仍不稳定时用 `getByTestId`，并建议项目补 `data-testid` |
| 运行报缺少 Chrome 或 Playwright | 转述 `error` 原文，提示安装系统 Chrome（运行器用 `channel: 'chrome'`） |

## 自检清单

- 文件头有 `@guide 标题` 与 `@guide 说明`；会改数据的文件写了 `@guide 重复运行`；每条 `test(` 上方都有一行 `@guide 用例：`。
- 定位器基于角色 / 文案 / label，没有 class 名和层级索引；没有 `waitForTimeout`。
- 用例互不依赖、各自登录；模块格式按项目 `type` 选对（`.spec.js` 或 `.spec.cjs` + `require`）。
- 没有密码、token 字面量（演示默认值除外，且在 `@guide 前提` 里注明）。
- `api_test_e2e action=run` 的 `stats.unexpected === 0`，或剩余失败已在回答里判定为产品缺陷。
