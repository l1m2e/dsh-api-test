// Smoke test for the plugin's Host-side library against a COPY of the demo project's api-tests/.
// Usage: node scripts/smoke.mjs [demoRoot]
// The copy lives under the OS temp dir, so the test fixtures (which still carry a login step and
// deliberate mistakes) never pollute the real scenario list the panel shows.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { createService } from '../lib/service.js'

const demoRoot = process.argv[2] ?? resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'shop-admin-demo')
const root = join(tmpdir(), 'dsh-api-test-smoke')
rmSync(root, { recursive: true, force: true })
mkdirSync(root, { recursive: true })
cpSync(join(demoRoot, 'api-tests'), join(root, 'api-tests'), { recursive: true })
cpSync(join(demoRoot, 'backend', 'openapi.yaml'), join(root, 'backend', 'openapi.yaml'))
const service = createService()
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`)
}

const discovered = await service.discover({ root })
console.log(JSON.stringify({ profile: discovered.profile, notes: discovered.notes, operations: discovered.operationCount }, null, 2))
check('discover: profile written or existing', discovered.profileWritten || discovered.profile.spec.source !== null)
check('discover: OpenAPI found', discovered.spec !== null)
check('discover: 13 operations', discovered.operationCount === 13, `got ${discovered.operationCount}`)
const ship = discovered.operations.find((operation) => operation.operationId === 'shipOrder')
check('discover: shipOrder has generated file or call sites', !!ship, ship ? `calls=${ship.callSiteCount}` : 'missing')

const scenario = `scenario: order-ship-flow
title: 订单发货流程
feature: 订单
description: 冒烟：登录 → 创建订单 → 支付 → 发货
env: test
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
      backend: [{ file: backend/src/domain/orders.ts, line: 40 }]
      spec: [createOrder]
  - name: 支付
    operation: payOrder
    method: POST
    path: /api/orders/{orderId}/pay
    request:
      headers: { Authorization: "Bearer {{token}}" }
      path: { orderId: "{{orderId}}" }
      body: { method: wechat }
    assert:
      - { status: 200 }
      - { json: { path: data.status, op: eq, value: paid }, source: inferred }
    provenance:
      backend: [{ file: backend/src/domain/orders.ts, line: 66 }]
      spec: [payOrder]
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
      backend: [{ file: backend/src/domain/orders.ts, line: 76 }]
      spec: [shipOrder]
cases:
  - name: 发货-单号为空
    patch:
      step: 发货
      request: { body: { carrier: SF, trackingNo: "" } }
    assert:
      - { status: 400 }
      - { json: { path: code, op: eq, value: 20001 }, source: inferred }
`
mkdirSync(join(root, 'api-tests', 'scenarios'), { recursive: true })
writeFileSync(join(root, 'api-tests', 'scenarios', 'order-ship-flow.yaml'), scenario)

const valid = await service.validate({ root, path: 'order-ship-flow' })
console.log(JSON.stringify(valid, null, 2))
check('validate: good scenario ok', valid.ok, valid.problems.join(' | '))
check('validate: response schemas resolved', valid.responseSchemas.every((item) => item.schema !== null))

const broken = scenario
  .replace('operation: shipOrder', 'operation: shipOrders')
  .replace('path: { orderId: "{{orderId}}" }\n      body: { carrier: SF, trackingNo: SF1234567890 }', 'body: { carrier: SF, trackingNo: SF1234567890 }')
  .replace('{{ADMIN_USER}}', '{{ADMIN_USERNAME}}')
writeFileSync(join(root, 'api-tests', 'scenarios', 'broken.yaml'), broken)
const invalid = await service.validate({ root, path: 'broken.yaml' })
check('validate: broken scenario rejected', !invalid.ok)
console.log(invalid.problems.map((problem) => `  - ${problem}`).join('\n'))
check('validate: catches unknown operation', invalid.problems.some((problem) => problem.includes('shipOrders')))
check('validate: catches missing path param', invalid.problems.some((problem) => problem.includes('orderId')))
check('validate: catches undefined variable', invalid.problems.some((problem) => problem.includes('ADMIN_USERNAME')))

const badYaml = await service.validate({ root, path: 'does-not-exist' }).catch((error) => ({ ok: false, problems: [String(error.message)] }))
check('validate: missing file reports error', badYaml.ok === false)

// --- v2: 场景设置、流程控制、套件、单接口用例 ---
const featured = `scenario: checkout-flow
title: 条件循环下单
feature: 订单
env: test
options: { onError: continue, saveReportDetail: error }
priority: 1
tags: [smoke, nightly]
pre:
  - { type: wait, ms: 100 }
  - { type: script, code: "pm.variables.set('startedAt', Date.now())" }
post:
  - type: script
    code: console.log('done')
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
    assert: [{ status: 200, source: schema }]
    provenance: { spec: [login] }
  - kind: if
    condition: { left: "{{token}}", op: isNotEmpty, right: "" }
    steps:
      - name: 创建订单
        operation: createOrder
        method: POST
        path: /api/orders
        request:
          headers: { Authorization: "Bearer {{token}}" }
          body: { items: [{ skuId: 1001, quantity: 1 }] }
        extract: [{ name: orderId, from: data.id }]
        assert: [{ status: 201 }]
        provenance: { spec: [createOrder] }
    elseSteps:
      - { kind: delay, name: 稍候重试, waitMs: 250 }
  - kind: loop
    name: 轮询订单
    count: 3
    onError: continue
    breakWhen: { left: "{{orderId}}", op: isEmpty, right: "" }
    steps:
      - name: 查询订单
        operation: getOrder
        method: GET
        path: /api/orders/{orderId}
        request: { path: { orderId: "{{orderId}}" } }
        assert: [{ status: 200 }]
        provenance: { spec: [getOrder] }
  - kind: group
    name: 收尾
    steps:
      - name: 取消订单
        operation: cancelOrder
        method: POST
        path: /api/orders/{orderId}/cancel
        request:
          headers: { Authorization: "Bearer {{token}}" }
          path: { orderId: "{{orderId}}" }
          body: { reason: 测试清理 }
        assert: [{ status: 200 }]
        provenance: { spec: [cancelOrder] }
`
writeFileSync(join(root, 'api-tests', 'scenarios', 'checkout-flow.yaml'), featured)
const featuredValid = await service.validate({ root, path: 'checkout-flow' })
check('validate: control-flow scenario ok', featuredValid.ok, featuredValid.problems.join(' | '))

const suiteYaml = `suite: smoke-suite
title: 冒烟套件
env: test
priority: 1
tags: [smoke]
items:
  - { scenario: order-ship-flow, stopOnFail: true }
  - { scenario: checkout-flow }
run: { iterationCount: 2 }
`
mkdirSync(join(root, 'api-tests', 'suites'), { recursive: true })
writeFileSync(join(root, 'api-tests', 'suites', 'smoke-suite.yaml'), suiteYaml)
const suiteValid = await service.validate({ root, path: 'api-tests/suites/smoke-suite.yaml', kind: 'suite' })
check('validate: suite ok', suiteValid.ok, suiteValid.problems.join(' | '))
check('validate: suite summary carries run options', suiteValid.summary?.run?.iterationCount === 2)

const caseYaml = `case: login-ok
title: 登录成功
feature: 认证
env: test
operation: login
method: POST
path: /api/auth/login
request:
  body: { username: "{{ADMIN_USER}}", password: "{{ADMIN_PASSWORD}}" }
assert:
  - { status: 200, source: schema }
extract: [{ name: token, from: data.token }]
pre: [{ type: wait, ms: 50 }]
category: 冒烟
`
mkdirSync(join(root, 'api-tests', 'cases'), { recursive: true })
writeFileSync(join(root, 'api-tests', 'cases', 'login-ok.yaml'), caseYaml)
const caseValid = await service.validate({ root, path: 'api-tests/cases/login-ok.yaml', kind: 'case' })
check('validate: single-interface case ok', caseValid.ok, caseValid.problems.join(' | '))

const settings = await service.updateScenarioSettings({ root, path: 'checkout-flow', settings: { options: { onError: 'ignore' }, dataFile: 'orders.csv' } })
check('settings: update ok', settings.ok === true, (settings.problems ?? []).join(' | '))
const persisted = await service.validate({ root, path: 'checkout-flow' })
check('settings: persisted into YAML', persisted.summary?.options?.onError === 'ignore' && persisted.summary?.dataFile === 'orders.csv')
const badSettings = await service.updateScenarioSettings({ root, path: 'checkout-flow', settings: { pre: [{ type: 'database' }] } })
check('settings: invalid processor rejected', badSettings.ok === false)
await service.updateScenarioSettings({ root, path: 'checkout-flow', settings: { options: { onError: 'continue' }, pre: [{ type: 'wait', ms: 100 }, { type: 'script', code: "pm.variables.set('startedAt', Date.now())" }] } })

const workbench = service.workbench(root)
check('workbench: lists scenarios, suites, cases and data', workbench.scenarios.length >= 2 && workbench.suites.length >= 1 && workbench.cases.length >= 1 && Array.isArray(workbench.dataFiles))


const failed = results.filter((result) => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
