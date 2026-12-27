# 场景测试（api-test）

把用户描述的业务流程变成可执行的 Apifox 测试场景：读 OpenAPI 文档、生成的 API 层（Kubb/Orval）及其调用点、路由表和后端校验，写出资源 YAML（IR）并校验。用户要求同步或运行时继续执行对应工具；尚未要求时交付场景文件和操作卡片。除场景外，也支持测试套件、单接口用例、数据驱动、场景设置、流程控制、只读浏览资源，以及报告与定时任务。

随「自动化测试」插件安装并启用后自动注册，无需另行复制到用户技能目录。可指定 `api-test`，或说「创建 Apifox 场景测试」「帮我测订单发货接口流程」。下文的 `api-tests/` 路径均相对目标项目根目录，不是本技能所在目录。

只覆盖接口层（HTTP / Apifox）；要在真实浏览器里点页面、填表单，用 `e2e-test` 技能。

## 何时使用

用户要求测试、覆盖或生成某个接口、某组接口或某个业务流程的接口用例（接口测试 / 接口场景 / Apifox）；要求组合多个场景成套件、参数化跑多组数据、配置定时测试；或询问 Apifox 项目里的接口/环境/变量/Mock 等（只读浏览）。用户说的是"走一遍页面""模拟用户点击""浏览器打开看看"这类真实浏览器操作时，改用 `e2e-test` 技能。

## 工具与产物

| 工具 | 作用 | 何时调用 |
|---|---|---|
| `api_test_discover` | 扫描项目：OpenAPI 文档、生成目录、路由表、后端；写 `api-tests/project.yaml`；返回每个 operation 的生成文件和调用点 | 进入一个项目时调用一次 |
| `api_test_validate` | 校验资源 YAML（`kind: scenario`(默认)/`suite`/`case`）：结构、变量引用、处理器、控制流、来源标记，并逐条对照 OpenAPI | 每次写完或改完 YAML |
| `api_test_sync` | 资源 → Apifox：生成载荷、用 CLI schema 校验、创建/更新，把 ID 写回 YAML；套件会先自动同步其中的本地场景 | 用户要求同步时；用户在卡片上点按钮时不要重复调用 |
| `api_test_run` | 在 Apifox 运行（`kind` 同上），返回逐步骤结果；支持运行选项（次数、数据集、变量覆盖、报告格式、回传云端） | 用户明确要求运行时 |
| `api_test_resources` | 只读浏览 Apifox 项目资源：环境、全局/团队变量、接口、数据模型、模块、Mock、公共参数、响应组件、鉴权组件、数据库连接、公共脚本、Runner、目录 | 用户询问项目资源时；改动资源须让用户确认后自行在 Apifox 操作，或给出 CLI 命令 |
| `api_test_report` | 云端测试报告：列表 / 下载 JSON 到 `api-tests/.apifox/reports/` | 用户要历史报告时 |
| `api_test_schedule` | 定时测试：列表 / 手动触发 / 创建 / 更新 / 删除（创建需要自托管 Runner + 已同步的套件） | 用户要求定时跑测试时 |

产物目录：`api-tests/scenarios/<scenario>.yaml`（一条流程一个文件）、`api-tests/suites/<suite>.yaml`（套件）、`api-tests/cases/<case>.yaml`（单接口用例）、`api-tests/data/*.{csv,json}`（数据集）。

## 流程

### 0. 确认条件

先 `api_test_discover`。读 `notes`：每条 note 对应一个缺失条件（文档 / API 层 / 路由表）。缺失时按下面的"退化规则"继续，并在回答里用一句话说明产物会退化到什么程度；不要假装条件齐全。

### 1. 建立接口地图

从 discover 结果拿三张表：`operations`（operationId、method、path、参数、请求体、成功响应、错误状态码）、`callSites`（哪个文件哪一行调用了它）、`generatedFile`。把调用点按文件归类，文件名对应页面或 hook；`route` 字段给出该文件对应的路由。

### 2. 确定流程怎么走

- **前端代码**：读调用点所在的页面/hook，找出 (a) 进入页面时自动调用什么；(b) 哪个按钮/表单触发哪个调用；(c) 表单字段怎么映射进请求体；(d) 响应里的哪个字段被用于下一次调用（`data.id` → 下一个请求的路径参数），这就是 `extract`；(e) `catch`/错误码分支，是反例的线索。
- **后端代码**：读 `backend.routes` 下对应的 controller：参数校验（必填、枚举、长度）给出"什么输入返回 400"；权限判断给出 403；状态机或业务规则给出 409 和业务断言的期望值。
- **OpenAPI**：请求体字段与示例、响应 schema 名（用于 `schema` 断言）、错误响应状态码。
- 用户描述里的"流程"决定步骤顺序；前端代码决定每一步的真实参数；后端代码决定反例和期望值。三者冲突时以 OpenAPI 为准，并在步骤 `description` 里说明冲突。

### 3. 起草场景 YAML

- `scenario`：小写 kebab-case，和用户描述的功能对应（`order-ship-flow`）。
- `steps`：按用户操作顺序排列，每步 `name` 用用户的语言写意图（"登录"、"创建订单"、"发货"）。
- 每步必须填 `operation`（operationId）、`method`、`path`，`path` 与 OpenAPI 一致；路径参数写到 `request.path`。
- 鉴权：**不要把登录写成场景步骤**。YAML 里保留一个登录步骤作为"如何登录"的声明（同步时会自动剥离），`api_test_sync` / `api_test_run` 会把它转成插件侧的运行前登录，并通过 Apifox 的运行时环境变量注入 `token`；其余步骤直接写 `request.headers.Authorization: "Bearer {{token}}"`。
- 账号密码等秘密：用 `variables`（`from: env`）声明，请求里写 `{{ADMIN_USER}}`，不要把密码写进文件。
- 断言：状态码必填；成功响应若在 OpenAPI 里有命名 schema，加 `schema` 断言（`source: schema`）；业务断言来自后端状态机或校验时标 `source: inferred`；不要为无法从代码或文档推断的字段编造期望值。
- `provenance`：每步至少一个来源（`frontend`/`backend` 的文件与行号，或 `spec` 的 operationId）。
- `cases`：主路径不用写；反例写成 `cases`，`patch.step` 指向要改的步骤，`patch.request` 给非法输入，`assert` 给期望的错误状态码与业务 code。
- 一个场景只覆盖一条完整流程；用户提到的其他流程分别写文件。

### 3b. 场景设置（用户要求"全局前置/后置操作、失败策略"等时）

场景 YAML 顶层支持（对应 Apifox 的 场景设置 页）：

- `options.onError`：整场景失败策略 `end`(终止，默认)/`break`(跳出循环)/`ignore`(忽略继续)/`continue`(下一步)。
- `options.saveReportDetail`：报告详情 `all`(默认)/`error`/`none`。
- `priority`：0 关键 / 1 高 / 2 中 / 3 低；`tags`：字符串数组。
- `pre` / `post`：场景级全局前置/后置处理器，整条流程前后各执行一次（见 3c 的处理器格式）。
- `dataId`（云端数据集 ID）或 `dataFile`（`api-tests/data/` 下的 CSV/JSON）：绑定后每次运行自动以 `-d` 传入，实现数据驱动。
- 优先用 `api_test_validate` 校验；用户在面板「场景设置」页改动会直接写回 YAML，同步时以 YAML 为准。

### 3c. 处理器（步骤级 `pre`/`post`，场景级 `pre`/`post`）

四种类型，前置只允许脚本/公共脚本/等待/数据库（断言与提取是 `assert`/`extract` 字段，天然属于后置）：

```yaml
pre:
  - type: script          # 自定义脚本，pm.* API 与 Postman 兼容
    code: |
      pm.variables.set('ts', Date.now())
  - type: commonScript    # 引用脚本库公共脚本（id 来自 api_test_resources type=commonScripts）
    scriptIds: [123]
  - type: wait            # 等待毫秒
    ms: 500
  - type: database        # 数据库取数；connectionId 来自 type=databaseConnections
    connectionId: 12
    sql: "select id from orders where status='pending' limit 1"
    extracts:             # 查询结果提取为变量，供后续 {{NAME}} 引用
      - { name: PENDING_ID, path: "$.0.id" }
```

数据库还支持 `mongo:`（operationType/collectionName/queryWhere/document…）与 `redis:`（mode/operationType…）分支；URL 方式数据库连接在运行时可能需要 `--database-connection` 本地配置文件（`api_test_run` 的 options.databaseConnection）。

### 3d. 流程控制步骤（`kind` 字段，默认 `http`）

| kind | 必填 | 说明 |
|---|---|---|
| `delay` | `waitMs` | 等待若干毫秒 |
| `script` | `code` | 独立脚本步骤 |
| `group` | `name`, `steps` | 分组；子步骤缩进写在 `steps` |
| `if` | `condition{left,op,right}`, `steps`, `elseSteps?` | 条件分支；op 用 `equal/notEqual/greaterThan/lessThan/greaterOrEqual/lessOrEqual/contains/notContains/isEmpty/isNotEmpty/isOneOf` |
| `loop` | `count` 或 `infinite: true`, `steps` | 循环；`onError` 循环级失败策略；`breakWhen{left,op,right}` 生成中断条件 |
| `forEach` | `list`, `steps` | 遍历数组变量 `'{{ORDER_IDS}}'` 或字面量 JSON 数组串 |
| `scenario` | `ref` | 引用另一条本地场景；同步时被引用场景自动先同步，运行时引用其 Apifox ID |
| `socket` | `apiId` 或 `name` | WebSocket 接口步骤（apiId 为 Apifox websocket 资源 id） |

容器的子步骤同样遵守 http 步骤的断言与 provenance 规则；变量在整条场景内按执行顺序可见。

### 3e. 测试套件（`api-tests/suites/*.yaml`）

```yaml
suite: smoke
title: 冒烟套件
env: test
priority: 1
tags: [smoke]
items:
  - { scenario: order-ship-flow, stopOnFail: true }   # 本地场景，同步套件时会自动先同步它
  - { scenarioId: "9184356" }                          # 或直接写 Apifox 场景 ID
# dynamic: { priorities: [0,1], tags: [smoke] }        # 动态模式：按优先级/标签筛选，与 items 二选一
run: { iterationCount: 2, uploadReport: true }         # 套件级运行选项
```

`api_test_sync kind=suite` → `api_test_run kind=suite`。

### 3f. 单接口用例（`api-tests/cases/*.yaml`）

不编排流程、只测单个接口时用例更轻：`case/title/feature/env`、`operation`（或 `method`+`path`）、`request`、`assert`/`extract`/`pre`/`post`、`category`（Apifox 用例分组名，同步时按名字匹配；项目里没有该分组会同步失败并列出现有分组）。`api_test_sync kind=case` → `api_test_run kind=case`。

### 4. 校验与修复

`api_test_validate`（`kind` 按资源选），把 `problems` 清零。常见问题：变量引用未定义、`operation` 与 method/path 不一致、路径参数没取值、`schema` 名字写错、处理器缺字段、循环缺 `count`/`infinite`、套件引用了不存在的本地场景。

### 5. 运行选项与数据驱动

`api_test_run` 的 `options`（面板运行也会带上场景绑定的数据集）：`iterationCount`（次数）、`iterationData`（云端数据集 ID 或本地文件）、`envVars`/`globalVars`（变量覆盖）、`reporters: ['html','junit']`、`uploadReport`（回传云端，App 可看）、`onError`、`delayRequest`、`timeoutRequest`、`carryRuntimeVariables`（套件跨场景传变量）、`databaseConnection`、`environmentId`。用户没提就全部省略，用场景/画像里的默认值。

### 6. 回答与卡片

回答说明生成的文件、流程、步骤数、来源、推断断言（`inferred`），以及是否已校验、同步或运行。用户要求执行时先完成已授权的操作，再根据实际结果回答；会修改业务数据的运行需要已有相应授权。尚未要求执行时，可用**一个** `action-card` 代码块提供入口（替换为实际项目路径、标识和统计值）：

```action-card
{
  "action": "api-test/scenario",
  "title": "订单发货流程",
  "brief": "4 个接口步骤，1 个反例；本地校验通过，可同步到 Apifox。",
  "details": {
    "scenario": "order-ship-flow",
    "root": "D:/projects/shop-admin",
    "path": "api-tests/scenarios/order-ship-flow.yaml",
    "title": "订单发货流程",
    "steps": 4,
    "cases": 1,
    "sources": ["OpenAPI", "前端调用点", "后端校验"]
  }
}
```

`details.root` 填项目根目录的绝对路径（即 `api_test_discover` 用的 `root`）。会话不是在项目目录里打开时它必不可少：卡片的同步/运行按钮和右侧栏「接口测试」面板都靠它找到场景文件；省略时按会话工作目录解析。

一轮只给一张卡片；多个场景时给最主要的一张，其余在回答里列出文件路径。

## 没有 OpenAPI 文档时：自己写一份

项目没有接口文档但源码足够时，从源码提取并写到 `api-tests/openapi.yaml`，然后把 `api-tests/project.yaml` 的 `spec.source` 改为 `api-tests/openapi.yaml`。缺少请求或响应依据时说明缺口，不编造接口行为。

1. **提取**：读后端路由文件（`backend.routes`，没有画像时按框架特征找：Express/Hono 的 `app.get/post`、NestJS 的 `@Controller/@Get`、Spring 的 `@RequestMapping`）；有前端就配合调用点互相印证。每个接口至少写：method、path、路径/查询参数、请求体 schema（宽松即可，`type: object` + 已知字段）、2xx 响应 schema、`operationId`（自拟，camelCase）。错误响应写常见的即可。
2. **标注来源**：这份文档是推断出来的，在 `info.description` 第一行写明"由 Agent 从源码提取，字段以实际代码为准"。
3. **校验**：`api_test_validate` 会像对待真文档一样逐条核对 scenario 与它。
4. **同步时自动导入**：`api_test_sync` 发现 `api-tests/` 下的 spec 尚未导入 Apifox 项目时，会自动执行 `apifox import`（模块新建、接口冲突覆盖），之后步骤就能绑定到真实接口定义而不是降级为独立请求。前提：Apifox 项目已连接（见下）且该项目的「外部 AI 编辑权限」已开启，否则同步会在 `import` 阶段失败并给出指引。

不要在对话里只口头总结接口清单——落成 `api-tests/openapi.yaml`，它是校验、断言和 Apifox 绑定的共同依据。

## 连接 Apifox 项目

每个本地项目通过 `api-tests/project.yaml` 的 `apifox.projectId` 连接自己的 Apifox 项目；不同项目可以连不同 Apifox 项目，互不影响。用户可在面板点「连接 Apifox 项目」选择；若由你操作，问清用哪个项目（或让用户在面板上点），不要替用户猜。同步与运行都使用该连接。

## 资源与云端管理边界

- `api_test_resources` 只读。发现资源需要改动时：说明要改什么，请用户确认后在 Apifox 客户端改，或给出对应 `apifox` CLI 命令让用户执行；不要用 shell 直接跑写入类 CLI 命令绕过确认。
- `api_test_schedule` 的创建/更新属于写入：先列出方案（cron、挂哪个套件、用哪个 Runner），用户确认后再调用。
- 删除类动作（删除场景/套件/报告/定时任务）一律先问用户。

## 退化规则

| 条件 | 做法 |
|---|---|
| 有 OpenAPI + 前端调用点 | 标准流程；断言含 schema |
| 没有 OpenAPI | 按上一节写 `api-tests/openapi.yaml` 再走标准流程；确也无法提取时才退化为 `operation` 留空 + 无 schema 断言 + 标"低置信" |
| 没有生成目录/统一 API 层 | 用 discover 的 `notes` 提示用户确认接口清单，再继续；不要全仓库猜 |
| 没有后端代码 | 不生成反例；业务断言只能标 `inferred` 并说明依据来自前端 |
| 没有路由表 | 场景按 API 模块组织，`provenance.frontend` 写调用点文件 |
| 没有 Apifox 项目 ID | 只生成与校验 YAML，卡片仍可给出；用户可在面板点「连接 Apifox 项目」，或提供项目 ID 后写入 `project.yaml` |
| 没有 Runner | 定时任务不可用（Apifox 定时测试需自托管 Runner）；改用 CI/CD 命令方案（面板 CI/CD 页有片段） |

## 自检清单

- 每个步骤都有 `operation`（或明确说明文档缺失）、`provenance`、至少一条断言。
- 每个 `{{ref}}` 都由更早的 `extract`、数据库 `extracts` 或 `variables` 提供；`extract` 的 `from` 与响应结构一致。
- 反例的 `patch` 指向存在的步骤，断言的是错误响应。
- 控制流步骤字段齐全（`count`/`list`/`condition`/`steps`），容器子步骤也有断言。
- 处理器字段齐全：脚本有 `code`、数据库有 `connectionId` + 查询、等待有 `ms`。
- 套件 items 引用的本地场景都存在；单接口用例的 `category` 在项目里存在。
- 没有密码、token 字面量。
- `api_test_validate` 返回 `ok: true`。

## IR 参考

```yaml
scenario: order-ship-flow          # 唯一 id，kebab-case
title: 订单发货流程
feature: 订单
description: 从下单到发货的主路径，外加一个发货单号为空的反例
env: test
options: { onError: end, saveReportDetail: all }   # 场景设置：失败策略 + 报告详情
priority: 2                                        # 0 关键 1 高 2 中 3 低
tags: [smoke]
pre:                                               # 场景级全局前置操作
  - { type: wait, ms: 200 }
post: []                                           # 场景级全局后置操作
dataFile: orders.csv                               # 数据驱动：api-tests/data/orders.csv（或 dataId 云端数据集）
variables:
  - { name: ADMIN_USER, from: env, example: admin }
  - { name: ADMIN_PASSWORD, from: env }
steps:
  - name: 登录
    operation: login
    method: POST
    path: /api/auth/login
    request:
      body: { username: "{{ADMIN_USER}}", password: "{{ADMIN_PASSWORD}}" }
    extract:
      - { name: token, from: data.token }
    assert:
      - { status: 200, source: schema }
      - { schema: LoginEnvelope, source: schema }
    provenance:
      frontend: [{ file: frontend/src/lib/api.ts, line: 12 }]
      spec: [login]
  - name: 创建订单
    operation: createOrder
    method: POST
    path: /api/orders
    request:
      headers: { Authorization: "Bearer {{token}}" }
      body: { items: [{ skuId: 1001, quantity: 2 }], remark: "接口测试" }
    extract:
      - { name: orderId, from: data.id }
    assert:
      - { status: 201 }
      - { json: { path: data.status, op: eq, value: created }, source: inferred }
    provenance:
      frontend: [{ file: frontend/src/views/OrderListView.vue, line: 88, note: handleCreate }]
      backend: [{ file: backend/src/domain/orders.ts, line: 40 }]
      spec: [createOrder]
  - kind: loop            # 流程控制：循环重试查询
    name: 等待发货可查
    count: 3
    onError: continue
    steps:
      - name: 查询订单
        operation: getOrder
        method: GET
        path: /api/orders/{orderId}
        request: { path: { orderId: "{{orderId}}" } }
        assert:
          - { json: { path: data.status, op: contains, value: shipped }, source: inferred }
        provenance: { spec: [getOrder] }
  - kind: if              # 条件分支
    condition: { left: "{{orderId}}", op: isNotEmpty, right: "" }
    steps:
      - name: 发货
        operation: shipOrder
        method: POST
        path: /api/orders/{orderId}/ship
        request:
          headers: { Authorization: "Bearer {{token}}" }
          path: { orderId: "{{orderId}}" }
          body: { carrier: SF, trackingNo: SF1234567890 }
        assert:
          - { status: 200 }
          - { json: { path: data.status, op: eq, value: shipped }, source: inferred }
        provenance:
          frontend: [{ file: frontend/src/views/OrderDetailView.vue, line: 54, note: handleShip }]
          backend: [{ file: backend/src/domain/orders.ts, line: 70 }]
          spec: [shipOrder]
    elseSteps:
      - { kind: delay, name: 暂缓, waitMs: 500 }
cases:
  - name: 发货-单号为空
    patch:
      step: 发货
      request: { body: { carrier: SF, trackingNo: "" } }
    assert:
      - { status: 400 }
      - { json: { path: code, op: eq, value: 20001 }, source: inferred }
```

断言 `op`：`eq ne contains notContains matches exists notExists type gt gte lt lte empty notEmpty oneOf notOneOf`；`type` 断言需给 `type`，`oneOf/notOneOf` 需给 `values`。`source`：`schema`（来自 OpenAPI，免审）/`inferred`（来自代码推断，需审）/`manual`。步骤条件（`condition`/`breakWhen`）的 `op` 用另一套：`equal notEqual greaterThan lessThan greaterOrEqual lessOrEqual contains notContains isEmpty isNotEmpty isOneOf`。
