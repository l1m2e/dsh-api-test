// Offline regression: a synced scenario can authenticate without the DSH Host.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import vm from 'node:vm'
import { ScenarioSchema, isGeneratedLoginCheck } from '../lib/ir.js'
import { buildScenarioPayload, loginVariablesForRun, upsertScenario } from '../lib/apifox.js'

const root = mkdtempSync(join(tmpdir(), 'dsh-api-test-standalone-'))
const profile = {
  apifox: { projectId: '123' }, envs: { test: { baseUrl: 'http://localhost:3100' } },
  auth: { loginOperation: 'login', loginPath: '/api/auth/login', loginBody: { username: '{{ADMIN_USER}}', password: '{{ADMIN_PASSWORD}}' }, tokenPointer: 'data.token' },
}
const oldCheck = { type: 'script', code: '// 检查登录态（由 dsh-api-test 生成）：旧版本\nthrow new Error("old guard")' }
const customCheck = { type: 'script', code: '// 检查登录态：用户自定义\npm.variables.set("custom", true)' }
const scenario = ScenarioSchema.parse({
  scenario: 'standalone', title: '独立登录回归', feature: '测试', env: 'test',
  pre: [oldCheck, customCheck, { type: 'wait', ms: 100 }], post: [{ type: 'script', code: 'console.log("done")' }],
  steps: [{ name: '查询订单', method: 'GET', path: '/api/orders', request: { headers: { Authorization: 'Bearer {{token}}' } }, assert: [{ status: 200 }] }],
  apifox: { scenarioId: '456' },
})
const snapshot = JSON.stringify(scenario)
const built = buildScenarioPayload(scenario, new Map(), profile)
assert.equal(JSON.stringify(scenario), snapshot, 'building must not mutate local YAML data')
assert.equal(built.payload.steps.length, 2)
const login = built.payload.steps[0].customHttpRequest
assert.equal(login.method, 'post')
assert.equal(login.path, 'http://localhost:3100/api/auth/login')
assert.deepEqual(JSON.parse(login.requestBody.data), profile.auth.loginBody)
assert.deepEqual(login.auth, {})
assert.ok(!login.parameters.header.some((header) => header.name === 'Authorization'))
assert.ok(login.postProcessors.some((item) => item.type === 'extractor' && item.data.variableName === 'token' && item.data.variableType === 'local'))
assert.deepEqual(built.payload.preProcessors.map((item) => item.data), [customCheck.code, 100])
assert.equal(built.payload.postProcessors[0].data, 'console.log("done")')
assert.ok(isGeneratedLoginCheck(oldCheck))
assert.ok(!isGeneratedLoginCheck(customCheck))
console.log('PASS independent visible login, local token extraction, precise migration, no mutation')

const empty = ScenarioSchema.parse({ ...scenario, pre: [oldCheck], post: [] })
const emptyBuilt = buildScenarioPayload(empty, new Map(), profile)
assert.deepEqual(emptyBuilt.payload.preProcessors, [])
assert.deepEqual(emptyBuilt.payload.postProcessors, [])
const noAuth = buildScenarioPayload(scenario, new Map(), { ...profile, auth: {} })
assert.equal(noAuth.payload.steps.length, 1)
assert.equal(noAuth.payload.preProcessors[0].data, oldCheck.code)
const explicit = ScenarioSchema.parse({ ...scenario, steps: [{ name: '原有登录', operation: 'login', method: 'POST', path: '/api/auth/login', request: { body: profile.auth.loginBody }, extract: [{ name: 'token', from: 'data.token' }], assert: [{ status: 200 }] }, ...scenario.steps] })
const explicitBuilt = buildScenarioPayload(explicit, new Map(), profile)
assert.equal(explicitBuilt.payload.steps.length, 2)
assert.equal(explicitBuilt.payload.steps[0].name, '原有登录')
console.log('PASS empty processors clear cloud state; existing login and unauthenticated flows preserved')

const vars = new Map([['ADMIN_USER', 'fixture-user'], ['ADMIN_PASSWORD', 'fixture-password'], ['token', 'stale']])
const pm = {
  variables: { get: (name) => vars.get(name), set: (name, value) => vars.set(name, value) },
  environment: { get: () => undefined }, globals: { get: () => undefined },
  response: { json: () => ({ data: { token: 'fresh-fixture-token' } }) },
  expect: (value) => ({ to: { be: { a: (type) => { assert.equal(typeof value, type); return { and: { not: { get empty() { assert.notEqual(value, ''); return true } } } } } } } }),
}
vm.runInNewContext(login.preProcessors[0].data, { pm })
vars.delete('ADMIN_PASSWORD')
assert.throws(() => vm.runInNewContext(login.preProcessors[0].data, { pm }), /Apifox 环境配置登录变量：ADMIN_PASSWORD/)
vars.set('ADMIN_PASSWORD', 'fixture-password')
vm.runInNewContext(login.postProcessors.find((item) => item.type === 'customScript').data, { pm })
assert.equal(vars.get('token'), 'fresh-fixture-token')
const nested = buildScenarioPayload(scenario, new Map(), { ...profile, auth: { ...profile.auth, tokenPointer: '$.result.access-token' } })
const nestedCode = nested.payload.steps[0].customHttpRequest.postProcessors.find((item) => item.type === 'customScript').data
vm.runInNewContext(nestedCode, { pm: { ...pm, response: { json: () => ({ result: { 'access-token': 'nested-token' } }) } } })
assert.equal(vars.get('token'), 'nested-token')
assert.equal(loginVariablesForRun(profile, { ADMIN_USER: 'override-user', ADMIN_PASSWORD: 'override-password' }).ADMIN_PASSWORD, 'override-password')
console.log('PASS credentials validated, stale token replaced, custom token pointers and runtime overrides')

const originalSpawn = childProcess.spawn
let readbackMode = 'matching'
const calls = []
try {
  childProcess.spawn = (_exe, args) => {
    const child = new EventEmitter()
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    child.kill = () => {}
    calls.push(args)
    queueMicrotask(() => {
      let response = { success: true }
      if (args.includes('get')) {
        const data = structuredClone(built.payload)
        if (readbackMode === 'missing-processors') data.preProcessors = []
        if (readbackMode === 'missing-login') data.steps.shift()
        response = { success: true, data }
      }
      child.stdout.emit('data', JSON.stringify(response))
      child.emit('close', 0)
    })
    return child
  }
  syncBuiltinESMExports()
  const synced = await upsertScenario(root, scenario, built, profile)
  assert.equal(synced.verified, true)
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'api-tests/.apifox/standalone.json'), 'utf8')), built.payload)
  assert.ok(calls.some((args) => args.includes('--with-case-detail')))
  readbackMode = 'missing-processors'
  await assert.rejects(upsertScenario(root, scenario, built, profile), /preProcessors/)
  readbackMode = 'missing-login'
  await assert.rejects(upsertScenario(root, scenario, built, profile), /登录步骤或 token 提取/)
  console.log('PASS sync reads back cloud config and rejects missing processors or login')
} finally {
  childProcess.spawn = originalSpawn
  syncBuiltinESMExports()
  if (dirname(root) !== resolve(tmpdir()) || !basename(root).startsWith('dsh-api-test-standalone-')) throw new Error('Unexpected cleanup path')
  rmSync(root, { recursive: true, force: true })
}
console.log('PASS all standalone authentication regression checks')
