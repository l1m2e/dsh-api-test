# 端到端测试（e2e-test）

把用户描述的"页面操作流程"变成可执行的浏览器端到端测试：读路由表和页面组件，在目标项目的 `api-tests/e2e/` 下写出 Playwright spec，用插件内置的 Playwright（无头、系统 Chrome）运行，失败自动附带截图与录像。spec 里的 `@guide` 注释会被面板「端到端」页签渲染成人话卡片，让不懂测试的人也能看懂每个文件、每条用例在验证什么。

只测接口、不开浏览器时用 `api-test` 技能（Apifox 场景 / 套件 / 单接口用例）；本技能负责真实打开网页、点按钮、填表单、看页面。

随「自动化测试」插件安装并启用后自动注册，无需单独复制技能或在目标项目安装 Playwright。可指定 `e2e-test`，或说「创建端到端测试」「为订单页面生成 Playwright 测试」。下文 `api-tests/` 路径均相对目标项目根目录，不是本技能所在目录。

## 工具与产物

| 工具 | 作用 | 何时调用 |
|---|---|---|
| `api_test_discover` | 扫描项目：前端根目录、路由表、页面组件及其 API 调用点；写 `api-tests/project.yaml` | 进入一个项目时调用一次 |
| `api_test_e2e` | `action=list`（默认）：列出 `api-tests/e2e/*.spec.[cm]js` 与各文件的 `@guide` 解析结果，缺配置时生成 `playwright.config.mjs`；`action=run`：运行单个文件（`path`）或全部，返回每条用例的状态、耗时、错误与截图/录像附件 | 先 list 看现有约定；写完 spec 后 run |

产物：`api-tests/e2e/<journey>.spec.js`（一条用户流程一个文件）和 `api-tests/e2e/playwright.config.mjs`（`use.baseURL` 指向前端开发服务器，默认 `http://127.0.0.1:5173`）。写 spec 用普通的文件写入工具。

## 流程

### 0. 确认条件

`api_test_discover` 看 `frontend.root`、`callSites[].route`、`notes`；`api_test_e2e action=list` 看已有 spec 的命名和写法。确认三件事：

- **前端可达**：按项目的 `vite.config` / dev 脚本端口核对 `playwright.config.mjs` 的 `use.baseURL`，不对就改。用户要求实际运行测试而开发服务没起时，按项目现有命令用受管理的后台任务启动本地测试服务，确认可达并记录任务以便清理。若条件不满足，仍交付 spec 并说明未运行原因。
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
- 可以从下面的 `.spec.cjs` 骨架起步；URL、文案和断言必须按实际页面源码替换。`.cjs` 可避免项目的 ESM 设置影响插件注入的 `require`：

```js
// @guide 标题：登录页面
// @guide 说明：提交账号密码后进入订单列表。
// @guide 重复运行：仅登录和查看列表，不创建业务数据。
// @guide 前提：前后端已启动，ADMIN_USER / ADMIN_PASSWORD 环境变量已配置。
const { test, expect } = require('@playwright/test')

// @guide 用例：管理员登录后能看到订单列表
test('管理员登录后能看到订单列表', async ({ page }) => {
  if (!process.env.ADMIN_USER || !process.env.ADMIN_PASSWORD) {
    throw new Error('需要配置 ADMIN_USER 和 ADMIN_PASSWORD')
  }
  await page.goto('/login')
  await page.getByLabel('用户名').fill(process.env.ADMIN_USER)
  await page.getByLabel('密码').fill(process.env.ADMIN_PASSWORD)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page).toHaveURL(/\/orders(?:\?.*)?$/)
  await expect(page.getByRole('heading', { name: '订单列表' })).toBeVisible()
})
```

- 断言用户能看到的东西：`toBeVisible()`、`toHaveURL()`、`toHaveText()`；等接口用 `page.waitForResponse`，等元素靠 `expect` 的自动重试；不写 `waitForTimeout`。
- 会改数据的流程（下单、删除、审核）：在 `@guide 重复运行` 里写清反复跑会发生什么，用时间戳后缀避免冲突，或在用例末尾清理。

### 3. 运行与修复

写完后先 `api_test_e2e action=list` 确认文件及 `@guide` 用例数量被识别。用户要求执行时，调用 `api_test_e2e action=run`，`path` 填刚写的文件（如 `api-tests/e2e/order-create.spec.cjs`）；省略 `path` 跑全部。读 `stats`（expected / unexpected / flaky / skipped）、`tests[]` 和 `runErrors`：

- 单条 `tests[].ok: false`（`status` 为 `failed` / `timedOut`）：看 `error` 和 `attachments`（失败截图、录像路径），对照页面源码判断是定位错、文案变还是等待不够，修完再跑。`net::ERR_CONNECTION_REFUSED` 表示目标服务不可达。顶层 `ok: true` 只表示运行器返回了报告，不能据此声称全部通过。
- `stats.flaky > 0`：有用例重试后才通过，通常是等待不足，改成等具体响应或元素。
- 配置、模块解析或浏览器缺失时看 `runErrors` 与 `diag.stderrTail`；运行器也可能生成一条“Playwright 运行失败”的结果。当前运行器一个 worker、零重试、首次失败后停止后续用例；跳过不能算通过。
- 真实下单、发消息、删除数据的运行需要用户授权，已有授权则继续，不重复询问。未要求执行时只创建并检查文件。当前运行器限制单条用例默认上限为 15 秒、交互与导航上限为 5 秒、整次运行上限为 5 分钟；不要靠放大超时掩盖错误。录像超过 20 MB 时删掉已通过用例的录像，保留失败截图与录像。

### 4. 回答

用用户的语言说明：写了哪个文件、几条用例、各自验证什么；运行结果（通过 / 失败 / 跳过）；失败用例给出原因判断和附件路径（截图、录像），以及是测试问题还是产品缺陷；提醒面板「端到端」页签能看到人话卡片并随时重跑。本技能不产生卡片，不要输出 `action-card` 代码块。

## 退化规则

| 条件 | 做法 |
|---|---|
| 没有前端代码 | 端到端不适用，改用 `api-test` 技能写接口场景 |
| 没有路由表 | 从框架路由配置推断（Vue Router `routes`、React Router `path`、Next 的 `app/` 目录），在 `@guide 前提` 里注明 |
| 开发服务器未启动 | 只要求创建时交付 spec 与启动命令；要求运行且条件允许时启动本地测试服务再执行 |
| 页面元素没有稳定文案 | 用 `getByRole` + 正则匹配；仍不稳定时用 `getByTestId`，并建议项目补 `data-testid` |
| 运行报缺少 Chrome 或 Playwright | 转述 `error` 原文，提示安装系统 Chrome（运行器用 `channel: 'chrome'`） |

## 自检清单

- 文件头有 `@guide 标题` 与 `@guide 说明`；会改数据的文件写了 `@guide 重复运行`；每条 `test(` 上方都有一行 `@guide 用例：`。
- 定位器基于角色 / 文案 / label，没有 class 名和层级索引；没有 `waitForTimeout`。
- 用例互不依赖、各自登录；模块格式按项目 `type` 选对（`.spec.js` 或 `.spec.cjs` + `require`）。
- 没有密码、token 字面量（演示默认值除外，且在 `@guide 前提` 里注明）。
- 仅创建时标明“未运行”；已执行时核对 `runErrors` 为空、实际存在用例、`stats.unexpected === 0`，跳过须单独说明；失败原因证据不足时标记待确认。
