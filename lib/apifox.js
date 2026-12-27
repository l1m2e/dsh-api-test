/**
 * Apifox CLI adapter. Every write goes through the CLI so Apifox owns its own schema: the payload is written to
 * `api-tests/.apifox/<name>.json`, validated with `apifox cli-schema validate`, then applied with the matching
 * write command. Nothing here calls Apifox HTTP APIs directly.
 *
 * Payload shapes follow `apifox cli-schema get <key>` on CLI 2.2.12; see docs/apifox/schema-analysis-report.md.
 */
import { spawn } from 'node:child_process'
import { accessSync, constants, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { delimiter as pathDelimiter, dirname, join } from 'node:path'
import { hasLoginCheck } from './ir.js'

const TOKEN_ENV = 'APIFOX_CLI_ACCESS_TOKEN'
const INSTALL_HINT = '未找到 apifox CLI。请先执行 npm i -g apifox-cli（或把它所在目录加入 PATH），并设置 APIFOX_CLI_ACCESS_TOKEN。'

/** Absolute path of the `apifox` executable on PATH (Windows PATHEXT aware), or undefined. */
export function findCli() {
  const extensions = process.platform === 'win32' ? (process.env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';').filter(Boolean).map((ext) => ext.toLowerCase()) : ['']
  for (const dir of (process.env.PATH ?? '').split(pathDelimiter).filter(Boolean)) {
    for (const ext of extensions) {
      const candidate = join(dir, `apifox${ext}`)
      try {
        accessSync(candidate, constants.X_OK)
        return candidate
      } catch {
        // Not in this directory; keep looking.
      }
    }
  }
  return undefined
}

/** Quote one argument for a Windows shell command line. */
function quoteArg(value) {
  return /^[A-Za-z0-9_./:\\=-]+$/.test(value) ? value : `"${value.replaceAll('"', '\\"')}"`
}

/** Run `apifox <args>` and return stdout; a non-zero exit rejects with both streams. */
export function runCli(args, { cwd, token, timeoutMs = 120_000 } = {}) {
  const env = { ...process.env }
  if (token) env[TOKEN_ENV] = token
  return new Promise((resolve, reject) => {
    const executable = findCli()
    if (!executable) {
      reject(new Error(INSTALL_HINT))
      return
    }
    const useShell = process.platform === 'win32'
    const child = useShell
      ? spawn(`"${executable}" ${args.map(quoteArg).join(' ')}`, { cwd, env, shell: true, windowsHide: true })
      : spawn(executable, args, { cwd, env, windowsHide: true })
    const stdout = []
    const stderr = []
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error(`apifox ${args.join(' ')} 超时（${timeoutMs}ms）`))
    }, timeoutMs)
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(new Error(`无法启动 apifox CLI（${error.message}）。请先执行 npm i -g apifox-cli，或把它加入 PATH。`))
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      const out = stdout.join('')
      const err = stderr.join('')
      if (code === 0) resolve({ stdout: out, stderr: err })
      else reject(Object.assign(new Error(`apifox ${args[0]} 失败（exit ${code}）：${(err || out).trim().slice(0, 2000)}`), { stdout: out, stderr: err, code }))
    })
    child.stdout.on('data', (chunk) => stdout.push(String(chunk)))
    child.stderr.on('data', (chunk) => stderr.push(String(chunk)))
  })
}

/** Parse CLI output as JSON when it is JSON; otherwise return the raw text. */
export function parseCliJson(text) {
  const trimmed = text.trim()
  if (!trimmed) return null
  try {
    return JSON.parse(trimmed)
  } catch {
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1))
      } catch {
        return text
      }
    }
    return text
  }
}

/** Whether the `apifox` executable answers; resolves to its version string. */
export async function ensureCli(options) {
  const { stdout } = await runCli(['--version'], { ...options, timeoutMs: 20_000 })
  return stdout.trim()
}

function requireProject(profile) {
  const projectId = profile.apifox?.projectId
  if (!projectId) throw new Error('项目画像 api-tests/project.yaml 里没有 apifox.projectId；请先在 Apifox 建好项目并填入 ID')
  return String(projectId)
}

/** Every Apifox project the signed-in account can reach: `[{ id, name }]` for the connect picker. */
export async function listApifoxProjects(options) {
  const { stdout } = await runCli(['project', 'list'], options)
  const parsed = parseCliJson(stdout)
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.data) ? parsed.data : []
  return list.map((project) => ({ id: String(project.id), name: String(project.name ?? '') })).filter((project) => project.id)
}

/**
 * Import one OpenAPI document into the project. Module import mode `new` keeps repeated imports from overwriting
 * a module the user curates; `overwrite` resolves method+path conflicts inside that module.
 */
export async function importSpec(profile, specFile, options) {
  const projectId = requireProject(profile)
  const { stdout } = await runCli(
    ['import', '--project', projectId, '--format', 'openapi', '--file', specFile, '--module-import-mode', 'new', '--overwrite-mode', 'overwrite'],
    { ...options, timeoutMs: 300_000 },
  )
  const parsed = parseCliJson(stdout)
  if (parsed?.success === false) throw new Error(parsed?.error?.message ?? `导入失败：${stdout.trim().slice(0, 500)}`)
  return parsed
}

/** Export the project (or a slice of it) to a local file. */
export async function exportProject(profile, { format = 'openapi', output, scope } = {}, options) {
  const projectId = requireProject(profile)
  const args = ['export', '--project', projectId, '--format', format, '--output', output]
  if (scope) args.push('--scope', scope)
  const { stdout } = await runCli(args, { ...options, timeoutMs: 300_000 })
  return parseCliJson(stdout) ?? stdout.trim()
}

// ---------- Generic read-only list helpers ----------

/** Pull the resource array out of any CLI list envelope (root array, `data`, `items` or `list`). */
function listOf(parsed) {
  return Array.isArray(parsed) ? parsed : Array.isArray(parsed?.data) ? parsed.data : Array.isArray(parsed?.items) ? parsed.items : Array.isArray(parsed?.list) ? parsed.list : []
}

function normalizeList(parsed, pickId) {
  return listOf(parsed)
    .map((item) => ({ id: String(pickId(item) ?? item.id ?? ''), name: String(item.name ?? item.title ?? ''), raw: item }))
    .filter((item) => item.id)
}

/** Endpoints of the Apifox project, keyed `METHOD /path` (path normalized without trailing slash). */
export async function listEndpoints(profile, options) {
  const projectId = requireProject(profile)
  const { stdout } = await runCli(['endpoint', 'list', '--project', projectId], options)
  const parsed = parseCliJson(stdout)
  const byKey = new Map()
  for (const endpoint of listOf(parsed)) {
    const method = String(endpoint.method ?? '').toUpperCase()
    const path = String(endpoint.path ?? endpoint.url ?? '').replace(/\/$/, '')
    const id = endpoint.id ?? endpoint.endpointId ?? endpoint.apiDetailId
    if (method && path && id !== undefined) byKey.set(`${method} ${path}`, { id: String(id), method, path, raw: endpoint })
  }
  return { byKey, raw: parsed }
}

/** Read-only resource listings behind the panel's 资源 tab and the `api_test_resources` tool. */
export const resources = {
  environments: (profile, options) => listGeneric(['environment', 'list', '--project', requireProject(profile)], options),
  globalVariables: (profile, options) => listGeneric(['variables', 'list', '--project', requireProject(profile), '--scope', 'global'], options),
  teamVariables: (profile, options) => listGeneric(['variables', 'list', '--project', requireProject(profile), '--scope', 'team'], options),
  endpoints: (profile, options) => listGeneric(['endpoint', 'list', '--project', requireProject(profile)], options),
  schemas: (profile, options) => listGeneric(['schema', 'list', '--project', requireProject(profile)], options),
  modules: (profile, options) => listGeneric(['module', 'list', '--project', requireProject(profile)], options),
  folders: (profile, type, options) => listGeneric(['folder', 'list', '--project', requireProject(profile), '--type', type], options),
  mocks: (profile, options) => listGeneric(['mock', 'list', '--project', requireProject(profile)], options),
  commonParameters: (profile, options) => listGeneric(['common-parameter', 'list', '--project', requireProject(profile)], options),
  responseComponents: (profile, options) => listGeneric(['response-component', 'list', '--project', requireProject(profile)], options),
  securitySchemes: (profile, options) => listGeneric(['security-scheme', 'list', '--project', requireProject(profile)], options),
  databaseConnections: (profile, options) => listGeneric(['database-connection', 'list', '--project', requireProject(profile)], options),
  commonScripts: (profile, options) => listGeneric(['common-script', 'list', '--project', requireProject(profile)], options),
  runners: (profile, options) => listGeneric(['runner', 'list', '--project', requireProject(profile)], options),
}

async function listGeneric(args, options) {
  const { stdout } = await runCli(args, options)
  const parsed = parseCliJson(stdout)
  const list = normalizeList(parsed, (item) => item.id ?? item.environmentId ?? item.runnerId ?? item.connectionId)
  return { items: list, raw: parsed }
}

// ---------- Processor mapping (IR → Apifox) ----------

/** IR `op` → Apifox `comparison` (the CLI schema's enum; `type` has no counterpart and is skipped). */
const COMPARISON = {
  eq: 'equal',
  ne: 'notEqual',
  contains: 'include',
  notContains: 'notInclude',
  matches: 'match',
  exists: 'exists',
  notExists: 'notExist',
  gt: 'isAbove',
  gte: 'isAtLeast',
  lt: 'isBelow',
  lte: 'isAtMost',
  empty: 'isEmpty',
  notEmpty: 'isNotEmpty',
  oneOf: 'isOneOf',
  notOneOf: 'notOneOf',
}

const ASSERT_SUBJECT = { body: 'responseJson', header: 'responseHeader', cookie: 'responseCookie' }

/** `data.status` → `$.data.status`; a leading `$` is kept. */
function jsonPath(from) {
  const trimmed = String(from).trim()
  return trimmed.startsWith('$') ? trimmed : `$.${trimmed.replace(/^\./, '')}`
}

/** Apifox runs only processors whose processor-level `enable` is set; `data.enable` alone is not enough. */
function processor(type, data) {
  return { type, enable: true, defaultEnable: true, data }
}

/** One IR assertion → an assertion processor; undefined when it has no Apifox counterpart (`type`). */
function assertionProcessor(assertion) {
  if (assertion.status !== undefined) {
    return processor('assertion', { name: `HTTP ${assertion.status}`, subject: 'httpCode', comparison: 'equal', path: '', value: String(assertion.status), enable: true })
  }
  if (assertion.timeMs !== undefined) {
    return processor('assertion', { name: `耗时 < ${assertion.timeMs}ms`, subject: 'duration', comparison: 'isBelow', path: '', value: String(assertion.timeMs), enable: true })
  }
  if (assertion.schema) return undefined
  const json = assertion.json
  if (!json) return undefined
  const comparison = COMPARISON[json.op]
  if (!comparison) return { skipped: `断言 ${json.op} 在 Apifox 中没有对应比较符，未同步` }
  const location = json.in ?? 'body'
  const data = {
    name: `${json.path} ${json.op}`,
    subject: ASSERT_SUBJECT[location],
    comparison,
    path: location === 'body' ? jsonPath(json.path) : json.path,
    enable: true,
  }
  if (Array.isArray(json.values) && json.values.length) {
    data.multipleValue = json.values.map((value) => (typeof value === 'string' ? value : JSON.stringify(value)))
  } else if (json.value !== undefined) {
    const value = json.value
    data.value = typeof value === 'string' ? value : JSON.stringify(value)
  }
  return processor('assertion', data)
}

function extractorProcessors(extractions) {
  return extractions.map((extraction) =>
    // `local` keeps the value inside this scenario run, which is what `{{name}}` references below expect.
    processor('extractor', { variableName: extraction.name, expression: jsonPath(extraction.from), subject: 'responseJson', variableType: 'local' }))
}

/** One IR processor (script/commonScript/wait/database) → an Apifox processor. */
function extraProcessor(ir) {
  switch (ir.type) {
    case 'script':
      return processor('customScript', ir.code)
    case 'commonScript':
      return processor('commonScript', ir.scriptIds)
    case 'wait':
      return processor('delay', Math.round(ir.ms))
    case 'database': {
      const data = { connectionId: ir.connectionId, extractors: ir.extracts.map((extract) => ({ variableName: extract.name, variableType: apifoxVariableType(extract.variableType), jsonPath: jsonPath(extract.path) })) }
      if (ir.name) data.name = ir.name
      if (ir.sql) data.expression = ir.sql
      if (ir.mongo) Object.assign(data, { operationType: ir.mongo.operationType, collectionName: ir.mongo.collectionName, queryWhere: ir.mongo.queryWhere, document: ir.mongo.document, updateContent: ir.mongo.updateContent, command: ir.mongo.command })
      if (ir.redis) Object.assign(data, { redisMode: ir.redis.mode, redisOperationType: ir.redis.operationType, redisBaseData: ir.redis.data, redisBaseExpression: ir.redis.expression })
      if (ir.printResults !== undefined) data.printResults = ir.printResults
      return processor('database', data)
    }
  }
}

/** IR variable scope → Apifox `variableType` (the CLI schema's enum; `global`/`module` are forbidden). */
function apifoxVariableType(scope) {
  return { local: 'local', environment: 'environment', globals: 'globals', moduleVariables: 'moduleVariables' }[scope] ?? 'local'
}

/** IR assertion + extraction sugars and pre/post extras → Apifox processor lists. */
export function buildProcessors({ assert = [], extract = [], pre = [], post = [] } = {}) {
  const preProcessors = []
  const postProcessors = []
  const skipped = []
  for (const ir of pre) preProcessors.push(extraProcessor(ir))
  for (const assertion of assert) {
    const mapped = assertionProcessor(assertion)
    if (!mapped) continue
    if (mapped.skipped) skipped.push(mapped.skipped)
    else postProcessors.push(mapped)
  }
  postProcessors.push(...extractorProcessors(extract))
  for (const ir of post) postProcessors.push(extraProcessor(ir))
  return { preProcessors, postProcessors, skipped }
}

function parameterList(record) {
  return Object.entries(record).map(([name, value]) => ({ name, value: typeof value === 'string' ? value : JSON.stringify(value), enable: true }))
}

function requestBodyOf(body, mimeNames = false) {
  if (body === undefined) return { type: 'none', data: '' }
  // Scenario steps use Apifox's short type names; test-case payloads want MIME names for the same JSON body.
  return { type: mimeNames ? 'application/json' : 'json', data: typeof body === 'string' ? body : JSON.stringify(body) }
}

function normalizeKey(method, path) {
  return `${method} ${path.replace(/\{[^}]+\}/g, '{param}')}`
}

// ---------- Scenario payload ----------

/** if/break conditions keep Apifox's own operator names (a different enum from assertion comparisons). */
function conditionParameters(condition) {
  return { keyVariable: condition.left, operator: condition.op, valueVariable: condition.right ?? '' }
}

/** A container step's mandatory base fields; Apifox rejects containers without disable/isOpen/children/parameters. */
function containerBase(step, base) {
  return { ...base, disable: false, isOpen: true, children: [], parameters: {} }
}

/**
 * Build one IR step into Apifox scenario steps, appending into `steps` with a shared `counter` for stable ids
 * and execution order. HTTP steps keep the API-binding behaviour: bound when the project defines the operation
 * and the step carries no headers, a custom request otherwise.
 */
function emitStep(step, base, context, steps, counter, endpointIds, skipped) {
  const index = counter.next()
  const name = step.name ?? context.fallbackName(step.kind, index)
  const fullBase = { id: `step-${index}`, name, number: index }
  const { preProcessors, postProcessors, skipped: stepSkipped } = buildProcessors({ assert: step.assert, extract: step.extract, pre: step.pre, post: step.post })
  skipped.push(...stepSkipped)
  switch (step.kind) {
    case 'http': {
      const request = step.request ?? {}
      const parameters = {
        path: parameterList(request.path ?? {}),
        query: parameterList(request.query ?? {}),
        header: parameterList(request.headers ?? {}),
        cookie: [],
      }
      if (context.matched(step)) {
        const endpoint = context.matched(step)
        endpointIds[name] = endpoint.id
        steps.push({
          ...fullBase,
          type: 'http',
          bindType: 'API',
          syncMode: 'MANUAL',
          httpApiCase: {
            type: 'DEBUG_CASE',
            name,
            apiDetailId: Number(endpoint.id),
            projectId: Number(context.projectId),
            parameters,
            requestBody: requestBodyOf(request.body),
            ...(preProcessors.length ? { preProcessors } : {}),
            ...(postProcessors.length ? { postProcessors } : {}),
          },
        })
        return
      }
      // A custom request's URL is a string, so path parameters go into it as `{{name}}` variables.
      const customPath = `${context.baseUrl}${step.path.replace(/\{([^}]+)\}/g, (match, paramName) => (paramName in (request.path ?? {}) ? `{{${paramName}}}` : match))}`
      steps.push({
        ...fullBase,
        type: 'customHttp',
        customHttpRequest: {
          id: 0,
          name,
          path: customPath,
          method: step.method.toLowerCase(),
          folderId: 0,
          parameters,
          requestBody: requestBodyOf(request.body),
          ...(preProcessors.length ? { preProcessors } : { preProcessors: [] }),
          ...(postProcessors.length ? { postProcessors } : { postProcessors: [] }),
          auth: {},
          advancedSettings: {},
          commonParameters: {},
          projectId: Number(context.projectId),
        },
      })
      return
    }
    case 'delay':
      steps.push({ ...fullBase, type: 'delay', disable: false, parameters: { timeout: Math.round(step.waitMs) } })
      return
    case 'script':
      steps.push({ ...fullBase, type: 'script', disable: false, parameters: { type: 'customScript', data: step.code, enable: true } })
      return
    case 'group': {
      const node = containerBase(step, { ...fullBase, type: 'group' })
      node.parameters = { name: step.name }
      steps.push(node)
      emitSteps(step.steps, node.children, context, counter, endpointIds, skipped, `${name}/`)
      return
    }
    case 'if': {
      const node = containerBase(step, { ...fullBase, type: 'if' })
      node.parameters = conditionParameters(step.condition)
      steps.push(node)
      emitSteps(step.steps, node.children, context, counter, endpointIds, skipped, `${name}/`)
      if ((step.elseSteps ?? []).length) {
        const elseIndex = counter.next()
        const elseNode = { id: `step-${elseIndex}`, name: `${name} - 否则`, number: elseIndex, type: 'else', disable: false, isOpen: true, children: [], parameters: {} }
        steps.push(elseNode)
        emitSteps(step.elseSteps, elseNode.children, context, counter, endpointIds, skipped, `${name}/else/`)
      }
      return
    }
    case 'loop': {
      const node = containerBase(step, { ...fullBase, type: 'loop' })
      node.parameters = { count: step.infinite ? 0 : step.count }
      if (step.infinite) node.parameters.infinity = true
      if (step.onError) node.parameters.onError = step.onError
      if (step.breakWhen) node.parameters.breakCondition = conditionParameters(step.breakWhen)
      steps.push(node)
      // Copy before splicing: the synthetic break/onError markers must never leak into the caller's IR,
      // otherwise saveScenario re-parses the polluted scenario and rejects the injected kind.
      const children = step.breakWhen
        ? [{ kind: 'break', name: `${name} - 中断条件`, condition: step.breakWhen }, ...(step.steps ?? [])]
        : [...(step.steps ?? [])]
      if (step.onError) children.splice(0, 0, { kind: '__onError', name: `${name} - 遇到错误时` })
      emitSteps(children, node.children, context, counter, endpointIds, skipped, `${name}/`)
      return
    }
    case 'forEach': {
      const node = containerBase(step, { ...fullBase, type: 'forEach' })
      node.parameters = { array: step.list }
      if (step.onError) node.parameters.onError = step.onError
      steps.push(node)
      const children = step.onError ? [{ kind: '__onError', name: `${name} - 遇到错误时` }, ...(step.steps ?? [])] : [...(step.steps ?? [])]
      emitSteps(children, node.children, context, counter, endpointIds, skipped, `${name}/`)
      return
    }
    case 'scenario': {
      const refId = context.scenarioIdOf(step.ref)
      if (!refId) {
        skipped.push(`步骤「${name}」引用的场景 ${step.ref} 尚未同步到 Apifox，未同步该步骤`)
        return
      }
      steps.push({ ...fullBase, type: 'testCaseRef', relatedId: Number(refId), disable: false })
      return
    }
    case 'socket': {
      const node = { ...fullBase, type: 'socket', disable: false }
      if (step.apiId && /^\d+$/.test(step.apiId)) node.relatedId = Number(step.apiId)
      steps.push(node)
      return
    }
    case '__onError':
      // Update-schema marker: the action itself lives on the parent loop/forEach parameters.onError.
      steps.push({ ...fullBase, type: 'onError', disable: false, parameters: {} })
      return
    default: {
      const fallbackKind = step.kind
      steps.push({ ...fullBase, type: 'customHttp', customHttpRequest: { id: 0, name, path: context.baseUrl, method: 'get', folderId: 0, parameters: { path: [], query: [], header: [], cookie: [] }, requestBody: { type: 'none', data: '' }, preProcessors: [], postProcessors: [], auth: {}, advancedSettings: {}, commonParameters: {}, projectId: Number(context.projectId) } })
      skipped.push(`步骤「${name}」类型 ${fallbackKind} 未生成有效请求`)
    }
  }
}

function emitSteps(irSteps, into, context, counter, endpointIds, skipped, prefix = '') {
  const synthetic = (kind, index) => `${prefix}${kind === 'http' ? '步骤' : kind} ${index}`
  for (const step of irSteps ?? []) {
    emitStep(step, undefined, { ...context, fallbackName: synthetic }, into, counter, endpointIds, skipped)
  }
}

function makeCounter() {
  let value = 0
  return { next: () => { value += 1; return value } }
}

/**
 * The scenario's login declaration: the first step that performs the login operation (by operationId from the
 * project profile, or by POST …/login shape).
 */
/**
 * 场景的登录声明步骤：project profile 里声明的登录 operationId，或 POST …/login 形态的第一步。
 * 该步骤只作为“如何登录”的声明保留在 YAML 里；同步时会从 Apifox 步骤中剥离，登录改由 runLogin 执行。
 */
export function findLoginStep(scenario, profile) {
  const operation = profile.auth?.loginOperation
  return scenario.steps.find((step) =>
    (operation && step.operation === operation) || (step.method === 'POST' && /\/(auth\/)?login$/i.test(step.path)))
}

/**
 * 登录方式声明在项目画像里（project.yaml 的 auth 段：loginPath / loginBody / tokenPointer），
 * 场景 YAML 不再包含登录步骤；本函数读取该声明执行同步登录。
 * @returns the bearer token string.
 */
export async function loginForRun(scenario, profile) {
  const auth = profile.auth ?? {}
  if (!auth.loginPath) return undefined
  const baseUrl = (profile.envs?.[scenario.env]?.baseUrl ?? '').replace(/\/+$/, '')
  if (!baseUrl) throw new Error('项目画像缺少测试环境 baseUrl，无法执行运行前登录')
  const rawBody = auth.loginBody ?? { username: '{{ADMIN_USER}}', password: '{{ADMIN_PASSWORD}}' }
  const resolveValue = (value) => {
    if (typeof value !== 'string' || !value.startsWith('{{')) return value
    const name = value.slice(2, -2).trim()
    // 环境变量按原名覆盖（如 ADMIN_USER），缺省回落到 demo 的测试账号。
    return process.env[name] ?? { ADMIN_USER: 'admin', ADMIN_PASSWORD: 'admin123' }[name]
  }
  const deepResolve = (node) => {
    if (Array.isArray(node)) return node.map(deepResolve)
    if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, deepResolve(value)]))
    return resolveValue(node)
  }
  const body = deepResolve(rawBody)
  const response = await fetch(baseUrl + auth.loginPath, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  })
  const envelope = await response.json().catch(() => ({}))
  if (!response.ok || envelope.code !== 0) throw new Error(`运行前登录失败：HTTP ${response.status} ${envelope.message ?? ''}`.trim())
  const pointer = (auth.tokenPointer || 'data.token').replace(/^\$\.?/, '')
  let token = envelope
  for (const part of pointer.split('.')) token = token?.[part]
  if (typeof token !== 'string' || token === '') throw new Error('运行前登录成功，但按 tokenPointer 未取到 token')
  return token
}

/**
 * 场景级「全局前置脚本」方案已废弃：Apifox 的 pm.sendRequest 回调不阻塞主请求，
 * token 无法在首个请求前写入；登录改由 {@link loginForRun} 在 CLI 运行前执行。
 * @deprecated kept only as reference.
 */
function loginPreProcessor(loginStep, scenario, profile) {
  const baseUrl = profile.envs?.[scenario.env]?.baseUrl ?? ''
  const pointer = profile.auth?.tokenPointer || loginStep.extract?.[0]?.from || 'data.token'
  const tokenExpression = pointer.replace(/^\$\.?/, '').split('.').map((part) => `data?.[${JSON.stringify(part)}]`).join('?.')
  const rawBody = loginStep.request.body === undefined ? {} : loginStep.request.body
  const code = [
    '// 全局前置：登录并注入 token（由 dsh-api-test 同步生成）',
    `const baseUrl = ${JSON.stringify(baseUrl)}`,
    `const loginPath = ${JSON.stringify(loginStep.path)}`,
    `const rawBody = JSON.parse(${JSON.stringify(JSON.stringify(rawBody))})`,
    'const resolveValue = (value) => {',
    "  if (typeof value !== 'string' || !value.startsWith('{{')) return value",
    "  const name = value.slice(2, -2).trim()",
    "  return pm.variables.get(name) ?? pm.environment.get(name) ?? pm.globals.get(name)",
    '}',
    'const deepResolve = (node) => {',
    '  if (Array.isArray(node)) return node.map(deepResolve)',
    '  if (node && typeof node === "object") return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, deepResolve(value)]))',
    '  return resolveValue(node)',
    '}',
    'const body = deepResolve(rawBody)',
    'pm.sendRequest({',
    '  url: baseUrl + loginPath,',
    "  method: 'POST',",
    "  header: { 'Content-Type': 'application/json' },",
    "  body: { mode: 'raw', raw: JSON.stringify(body) },",
    '}, (error, response) => {',
    "  pm.test('全局前置：登录成功', () => {",
    '    pm.expect(error).to.eql(null)',
    '    pm.expect(response.code).to.eql(200)',
    '  })',
    '  const data = response.json()',
    `  const token = ${tokenExpression}`,
    "  pm.expect(token, '登录返回的 token').to.be.a('string')",
    "  pm.variables.set('token', token)",
    '})',
  ].join('\n')
  return processor('customScript', code)
}

/** 同步时写入的「检查登录态」前置脚本：token 缺失或临期时快速失败；真正的登录由插件在运行前完成并注入。 */
const CHECK_LOGIN_SCRIPT = [
    "// 检查登录态（由 dsh-api-test 同步生成）：token 缺失或临期时快速失败；插件运行前会自动登录并注入环境变量 token。",
    "const token = pm.environment.get('token')",
    "if (!token) throw new Error('登录态缺失：环境变量 token 未设置。通过插件「运行」会在启动前自动登录注入；在 Apifox 客户端手动运行前，请先由插件同步一次。')",
    'const segments = token.split(".")',
    'if (segments.length === 3) {',
    '  let payload = null',
    '  try {',
    '    const base64 = segments[1].replace(/-/g, "+").replace(/_/g, "/")',
    '    payload = JSON.parse(decodeURIComponent(escape(atob(base64))))',
    '  } catch (decodeError) { payload = null }',
    '  if (payload && payload.exp !== undefined) {',
    '    const remainingMs = payload.exp * 1000 - Date.now()',
    "    pm.expect(remainingMs, '登录态剩余有效期不足 60 秒，请重新运行以刷新').to.be.above(60000)",
    '  }',
    '}',
  ].join('\n')

/**
 * Build the `test-scenario-update` payload for one scenario, following the CLI's own schema
 * (`apifox cli-schema get test-scenario-update`).
 *
 * `referencedIds` maps local scenario slugs to synced Apifox scenario ids, so `kind: scenario` steps become
 * `testCaseRef` steps; unreferenced slugs are reported in `skipped`.
 */
export function buildScenarioPayload(scenario, endpoints, profile, referencedIds = new Map()) {
  const projectId = profile.apifox.projectId
  const baseUrl = profile.envs?.[scenario.env]?.baseUrl ?? '{{baseUrl}}'
  const loginStep = findLoginStep(scenario, profile)
  const stepsIr = loginStep ? scenario.steps.filter((step) => step !== loginStep) : scenario.steps
  const steps = []
  const endpointIds = {}
  const skipped = []
  const counter = makeCounter()
  const context = {
    projectId,
    baseUrl,
    matched: (step) => {
      if (!step.method || !step.path) return undefined
      const key = normalizeKey(step.method, step.path)
      let match
      for (const [endpointKey, endpoint] of endpoints) {
        if (normalizeKey(endpoint.method, endpoint.path) === key) match = endpoint
      }
      const headerCount = Object.keys(step.request?.headers ?? {}).length
      return match && headerCount === 0 ? match : undefined
    },
    scenarioIdOf: (slug) => referencedIds.get(slug) ?? undefined,
  }
  emitSteps(stepsIr, steps, context, counter, endpointIds, skipped)
  const globalProcessors = buildProcessors({ pre: scenario.pre, post: scenario.post })
  skipped.push(...globalProcessors.skipped)
  // 项目画像声明了登录方式时，写入可见的「检查登录态」前置操作（真正的登录由插件在运行前执行）。
  const checkLogin = profile.auth?.loginPath && !hasLoginCheck(scenario) ? processor('customScript', CHECK_LOGIN_SCRIPT) : undefined
  return {
    payload: {
      name: scenario.title,
      description: [scenario.description, `场景 ${scenario.scenario}（功能：${scenario.feature}）`].filter(Boolean).join('\n'),
      steps,
      options: { onError: scenario.options.onError, saveReportDetail: scenario.options.saveReportDetail },
      ...(checkLogin || scenario.pre.length
        ? { preProcessors: [...(checkLogin ? [checkLogin] : []), ...globalProcessors.preProcessors] }
        : {}),
      ...(scenario.post.length ? { postProcessors: globalProcessors.postProcessors } : {}),
    },
    createMeta: {
      name: scenario.title,
      description: [scenario.description, `场景 ${scenario.scenario}（功能：${scenario.feature}）`].filter(Boolean).join('\n'),
      folderId: 0,
      priority: scenario.priority ?? 2,
      ...(scenario.tags.length ? { tags: scenario.tags } : {}),
    },
    endpointIds,
    skipped,
    skippedCases: scenario.cases.map((item) => item.name),
  }
}

export function payloadFile(root, name) {
  return join(root, 'api-tests', '.apifox', `${name}.json`)
}

/** Write the payload next to the project so the Agent and the user can inspect it before and after validation. */
export function writePayload(root, name, payload) {
  const file = payloadFile(root, name)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`)
  return file
}

/** Validate a payload file with the CLI's own schema; resolves with the validation report. */
export async function validatePayload(schemaKey, file, options) {
  const { stdout } = await runCli(['cli-schema', 'validate', schemaKey, '--file', file], options)
  return parseCliJson(stdout) ?? stdout.trim()
}

/** Create or update the scenario in Apifox and return its id. */
export async function upsertScenario(root, scenario, built, profile, options) {
  const projectId = requireProject(profile)
  const existing = scenario.apifox?.scenarioId
  const file = writePayload(root, scenario.scenario, built.payload)
  if (!existsSync(file)) throw new Error(`未生成 Apifox 载荷：${file}`)
  if (existing) {
    await validatePayload('test-scenario-update', file, options)
    await runCli(['test-scenario', 'update', existing, '--project', projectId, '--file', file], options)
    return { scenarioId: existing, created: false }
  }
  // `create` keeps metadata only (name, description, folderId, priority are required); steps go in through `update`.
  const metaFile = join(dirname(file), `${scenario.scenario}.create.json`)
  writeFileSync(metaFile, `${JSON.stringify(built.createMeta, null, 2)}\n`)
  await validatePayload('test-scenario-create', metaFile, options)
  const { stdout } = await runCli(['test-scenario', 'create', '--project', projectId, '--file', metaFile], options)
  const parsed = parseCliJson(stdout)
  const id = parsed?.data?.id ?? parsed?.id ?? parsed?.scenarioId
  if (id === undefined) throw new Error(`无法从 apifox test-scenario create 的输出中读取场景 ID：${stdout.trim().slice(0, 500)}`)
  await validatePayload('test-scenario-update', file, options)
  await runCli(['test-scenario', 'update', String(id), '--project', projectId, '--file', file], options)
  return { scenarioId: String(id), created: true }
}

/** Directory the JSON run reports are written to, next to the payloads. */
export function reportDir(root) {
  return join(root, 'api-tests', '.apifox', 'reports')
}

/**
 * Shared runner options (`run` / `test-scenario run` / `test-suite run` / `test-case run` all accept the same set).
 * Values map 1:1 onto CLI flags; `iterationData` accepts a local file path or a cloud dataset id.
 */
export function runnerArgs(runOptions = {}) {
  const args = []
  const option = (flag, value) => args.push(flag, String(value))
  if (runOptions.iterationCount !== undefined) option('-n', runOptions.iterationCount)
  if (runOptions.iterationData) option('-d', runOptions.iterationData)
  if (runOptions.onError) option('--on-error', runOptions.onError)
  if (runOptions.delayRequest !== undefined) option('--delay-request', runOptions.delayRequest)
  if (runOptions.timeoutRequest !== undefined) option('--timeout-request', runOptions.timeoutRequest)
  if (runOptions.timeoutScript !== undefined) option('--timeout-script', runOptions.timeoutScript)
  for (const [key, value] of Object.entries(runOptions.envVars ?? {})) option('--env-var', `${key}=${value}`)
  for (const [key, value] of Object.entries(runOptions.globalVars ?? {})) option('--global-var', `${key}=${value}`)
  if (runOptions.variablesFile) option('--variables', runOptions.variablesFile)
  if (runOptions.carryRuntimeVariables) args.push('--carry-runtime-variables')
  if (runOptions.databaseConnection) option('--database-connection', runOptions.databaseConnection)
  if (runOptions.ignoreRedirects) args.push('--ignore-redirects')
  if (runOptions.insecure) args.push('--insecure')
  if (runOptions.uploadReport) args.push('--upload-report')
  for (const target of runOptions.notification ?? []) option('--notification', target)
  return args
}

/** The report flags every run shares: json + cli reporters into the project's report directory. */
function reportArgs(outDir, outName, extraReporters = []) {
  const reporters = ['json', 'cli', ...extraReporters.filter((format) => format !== 'json' && format !== 'cli')]
  return ['-r', reporters.join(','), '--out-dir', outDir, '--out-file', outName, '--color', 'off']
}

/**
 * Run a scenario in the given environment with the JSON reporter and return the parsed report. The CLI exits 1 when
 * an assertion fails although the report was written; the report is the result, so only a missing report rejects.
 */
export async function runScenario(scenario, profile, options, root, runOptions = {}) {
  const projectId = requireProject(profile)
  const scenarioId = scenario.apifox?.scenarioId
  if (!scenarioId) throw new Error('场景尚未同步到 Apifox（缺少 apifox.scenarioId）')
  const envId = runOptions.environmentId ?? profile.apifox?.envIds?.[scenario.env] ?? profile.apifox?.environmentId
  const outDir = root ? reportDir(root) : join(process.cwd(), 'apifox-reports')
  mkdirSync(outDir, { recursive: true })
  const reportFile = join(outDir, `${scenario.scenario}.json`)
  // A stale report must never pass for this run's result.
  rmSync(reportFile, { force: true })
  const args = [
    'test-scenario', 'run', scenarioId, '--project', projectId,
    ...(envId ? ['--environment', String(envId)] : []),
    ...reportArgs(outDir, scenario.scenario, runOptions.reporters ?? []),
    ...runnerArgs(runOptions),
  ]
  let consoleOutput = ''
  try {
    const result = await runCli(args, { ...options, timeoutMs: 600_000 })
    consoleOutput = `${result.stdout}${result.stderr}`
  } catch (error) {
    const detail = `${error.stdout ?? ''}${error.stderr ?? ''}`
    consoleOutput = detail
    if (!existsSync(reportFile)) {
      if (/Invalid URI "http:\/\/\//.test(detail)) {
        error.message = `环境 ${envId ?? '(未指定)'} 没有给接口所在模块配置前置 URL（报错 Invalid URI "http:///..."）。请在 Apifox 环境里为该模块填写 http://<host>，或换用导入时自动生成的环境。\n${detail.slice(-1500)}`
      }
      error.report = detail
      throw error
    }
  }
  if (!existsSync(reportFile)) throw new Error(`Apifox 没有生成运行报告：${reportFile}`)
  const raw = JSON.parse(readFileSync(reportFile, 'utf8'))
  return summarizeReport(raw, reportFile, consoleOutput)
}

// ---------- Suite payloads and commands ----------

/** Build a `test-suite-create`/`-update` payload from the suite IR. */
export function buildSuitePayload(suite, resolvedIds) {
  const items = []
  let index = 0
  if (suite.dynamic && Object.keys(suite.dynamic).length) {
    index += 1
    items.push({
      id: `item-${index}`,
      type: 'DYNAMIC_TEST_SCENARIO',
      priorities: suite.dynamic.priorities ?? [],
      tags: suite.dynamic.tags ?? [],
      options: {},
    })
  } else {
    for (const item of suite.items) {
      const id = item.scenario ? resolvedIds.get(item.scenario) : item.scenarioId
      if (!id) continue
      index += 1
      items.push({
        id: `item-${index}`,
        type: 'STATIC_TEST_SCENARIO',
        testScenarios: [{ id: Number(id), options: item.stopOnFail ? { stopOnFail: true } : {} }],
        options: item.stopOnFail ? { stopOnFail: true } : {},
      })
    }
  }
  return {
    name: suite.title,
    description: suite.description ?? '',
    folderId: 0,
    ...(suite.priority !== undefined ? { priority: suite.priority } : {}),
    ...(suite.tags.length ? { tags: suite.tags } : {}),
    items,
  }
}

/** Create or update a suite and return its id (metadata first, items through update, like scenarios). */
export async function upsertSuite(root, suite, payload, profile, options) {
  const projectId = requireProject(profile)
  const { name, description, folderId, priority, tags, ...rest } = payload
  const meta = { name, description, folderId, ...(priority !== undefined ? { priority } : {}), ...(tags?.length ? { tags } : {}) }
  const file = writePayload(root, suite.suite, { ...meta, items: rest.items })
  await validatePayload('test-suite-update', file, options)
  const existing = suite.apifox?.suiteId
  if (existing) {
    await runCli(['test-suite', 'update', existing, '--project', projectId, '--file', file], options)
    return { suiteId: existing, created: false }
  }
  const metaFile = join(dirname(file), `${suite.suite}.suite-create.json`)
  writeFileSync(metaFile, `${JSON.stringify(meta, null, 2)}\n`)
  await validatePayload('test-suite-create', metaFile, options)
  const { stdout } = await runCli(['test-suite', 'create', '--project', projectId, '--file', metaFile], options)
  const parsed = parseCliJson(stdout)
  const id = parsed?.data?.id ?? parsed?.id ?? parsed?.suiteId
  if (id === undefined) throw new Error(`无法从 apifox test-suite create 的输出中读取套件 ID：${stdout.trim().slice(0, 500)}`)
  await runCli(['test-suite', 'update', String(id), '--project', projectId, '--file', file], options)
  return { suiteId: String(id), created: true }
}

export async function listSuites(profile, options) {
  const projectId = requireProject(profile)
  return listGeneric(['test-suite', 'list', '--project', projectId], options)
}

export async function deleteSuite(suiteId, profile, options) {
  const projectId = requireProject(profile)
  await runCli(['test-suite', 'delete', suiteId, '--project', projectId], options)
}

// ---------- Single-interface case payloads and commands ----------

/** Build a `test-case-create`/`-update` payload from the single-case IR. */
export function buildCasePayload(resource, endpoint, profile) {
  const projectId = profile.apifox.projectId
  const { preProcessors, postProcessors, skipped } = buildProcessors({ assert: resource.assert, extract: resource.extract, pre: resource.pre, post: resource.post })
  const body = resource.request.body
  const payload = {
    name: resource.title,
    apiDetailId: Number(endpoint.id),
    categoryId: resource.apifox?.categoryId ? Number(resource.apifox.categoryId) : undefined,
    projectId: Number(projectId),
    method: resource.method.toLowerCase(),
    path: resource.path,
    type: 'TEST_CASE',
    parameters: {
      path: parameterList(resource.request.path ?? {}),
      query: parameterList(resource.request.query ?? {}),
      header: parameterList(resource.request.headers ?? {}),
      cookie: [],
    },
    commonParameters: {},
    requestBody: requestBodyOf(body, true),
    ...(preProcessors.length ? { preProcessors } : {}),
    ...(postProcessors.length ? { postProcessors } : {}),
  }
  return { payload, skipped }
}

export async function listCases(profile, { endpointId } = {}, options) {
  const projectId = requireProject(profile)
  return listGeneric(['test-case', 'list', '--project', projectId, ...(endpointId ? ['--endpoint', String(endpointId)] : [])], options)
}

export async function listCaseCategories(profile, options) {
  const projectId = requireProject(profile)
  return listGeneric(['test-case', 'category', '--project', projectId], options)
}

export async function upsertCase(root, resource, payload, profile, options) {
  const projectId = requireProject(profile)
  const file = writePayload(root, `case-${resource.case}`, payload)
  await validatePayload('test-case-create', file, options)
  const existing = resource.apifox?.caseId
  if (existing) {
    await runCli(['test-case', 'update', existing, '--project', projectId, '--file', file], options)
    return { caseId: existing, created: false }
  }
  const { stdout } = await runCli(['test-case', 'create', '--project', projectId, '--file', file], options)
  const parsed = parseCliJson(stdout)
  const id = parsed?.data?.id ?? parsed?.id ?? parsed?.caseId
  if (id === undefined) throw new Error(`无法从 apifox test-case create 的输出中读取用例 ID：${stdout.trim().slice(0, 500)}`)
  return { caseId: String(id), created: true }
}

export async function deleteCase(caseId, profile, options) {
  const projectId = requireProject(profile)
  await runCli(['test-case', 'delete', caseId, '--project', projectId], options)
}

// ---------- Reports ----------

export async function listReports(profile, { page = 1, perPage = 20 } = {}, options) {
  const projectId = requireProject(profile)
  return listGeneric(['test-report', 'list', '--project', projectId, '--page', page, '--per-page', perPage], options)
}

export async function downloadReport(profile, reportId, output, options) {
  const projectId = requireProject(profile)
  mkdirSync(dirname(output), { recursive: true })
  const { stdout } = await runCli(['test-report', 'download', reportId, '--project', projectId, '--format', 'json', '--output', output], { ...options, timeoutMs: 300_000 })
  return parseCliJson(stdout) ?? stdout.trim()
}

export async function deleteReport(reportId, profile, options) {
  const projectId = requireProject(profile)
  await runCli(['test-report', 'delete', reportId, '--project', projectId], options)
}

// ---------- Scheduled tasks ----------

export async function listScheduledTasks(profile, { page = 1, perPage = 20 } = {}, options) {
  const projectId = requireProject(profile)
  return listGeneric(['scheduled-task', 'list', '--project', projectId, '--page', page, '--per-page', perPage], options)
}

export async function createScheduledTask(profile, payload, root, name, options) {
  const projectId = requireProject(profile)
  const file = writePayload(root, `schedule-${name}`, payload)
  await validatePayload('scheduled-task-create', file, options)
  const { stdout } = await runCli(['scheduled-task', 'create', '--project', projectId, '--file', file], options)
  return parseCliJson(stdout) ?? stdout.trim()
}

export async function updateScheduledTask(profile, taskId, payload, root, name, options) {
  const projectId = requireProject(profile)
  const file = writePayload(root, `schedule-${name}`, payload)
  await validatePayload('scheduled-task-update', file, options)
  const { stdout } = await runCli(['scheduled-task', 'update', taskId, '--project', projectId, '--file', file], options)
  return parseCliJson(stdout) ?? stdout.trim()
}

export async function deleteScheduledTask(profile, taskId, options) {
  const projectId = requireProject(profile)
  await runCli(['scheduled-task', 'delete', taskId, '--project', projectId], options)
}

export async function runScheduledTask(profile, taskId, options) {
  const projectId = requireProject(profile)
  const { stdout } = await runCli(['scheduled-task', 'run', taskId, '--project', projectId], { ...options, timeoutMs: 600_000 })
  return parseCliJson(stdout) ?? stdout.trim()
}

// ---------- Console report parsing (unchanged shape, kept for the results view) ----------

/**
 * Per-step details from the cli reporter's stdout: the `[marker]` after each request line, the last `HTTP <code>`
 * assertion line, and any error lines. The JSON report carries no response details, so this is where codes come from.
 */
export function parseConsoleReport(text) {
  const details = new Map()
  let current
  for (const line of String(text).split('\n')) {
    const header = line.match(/^└\s+(.+?)\s*$/)
    if (header) {
      current = { name: header[1], marker: undefined, code: undefined, timeMs: undefined, errors: [] }
      details.set(current.name, current)
      continue
    }
    if (!current) continue
    // Passing: `POST http://host/path [200 OK, 304B, 9.00ms]`; failing: `POST /path [errored]` or `[failed]`.
    const request = line.match(/^\s{2}([A-Za-z]+)\s+(\S+)\s+\[(.+?)\]\s*$/)
    if (request) {
      current.method = request[1].toUpperCase()
      current.path = request[2]
      const ok = request[3].match(/^(\d{3})\b.*?([\d.]+)ms/)
      if (ok) {
        current.code = Number(ok[1])
        current.timeMs = Number(ok[2])
        current.marker = 'passed'
      } else {
        current.marker = request[3].toLowerCase()
      }
      continue
    }
    const trimmed = line.trim()
    // Assertion lines: `√  HTTP 200` passes; `3⠄ Error ...`, `✖ ...` or a numbered failure fails.
    if (/^(?:\d+[.⠄✖]?\s*)?(Error|AssertionError|错误)/.test(trimmed) || /^[✖⠄]/.test(trimmed)) {
      current.errors.push(trimmed.replace(/^\d+[.⠄✖]?\s*/, '').slice(0, 200))
      if (current.marker === 'passed') current.marker = 'failed'
      continue
    }
    // An indented detail line under a failed request, such as `Invalid URI "http:///..."`.
    const detail = line.match(/^\s{4,}(\S.*)$/)
    if (detail && !/^[│┌└√]/.test(detail[1]) && !/^HTTP\s+\d{3}$/.test(detail[1]) && current.marker !== 'passed') {
      current.errors.push(detail[1].slice(0, 200))
    }
  }
  return details
}

/** Normalize an Apifox JSON run report into step results; a text report is parsed as a fallback. */
export function summarizeReport(report, file, consoleOutput = '') {
  if (report && typeof report === 'object' && report.run && report.collection) {
    const folder = Array.isArray(report.collection.item) ? report.collection.item[0] : undefined
    const items = (Array.isArray(folder?.item) ? folder.item : []).filter((item) => typeof item?.name === 'string')
    const failures = Array.isArray(report.run.failures) ? report.run.failures : []
    const consoleDetails = parseConsoleReport(consoleOutput)
    const byStep = new Map()
    for (const failure of failures) {
      const name = failure.source?.name ?? failure.at ?? '未知步骤'
      const message = failure.error?.message ?? String(failure.error ?? '失败')
      const entry = byStep.get(name) ?? { name, status: 'failed', message }
      entry.message = entry.message ?? message
      byStep.set(name, entry)
    }
    const urlOf = (request) => {
      const url = request?.url
      if (!url) return undefined
      const host = Array.isArray(url.host) ? url.host.join('.') : url.host ?? ''
      const path = Array.isArray(url.path) ? url.path.join('/') : (url.path ?? '')
      const query = Array.isArray(url.query) && url.query.length ? `?${url.query.map((q) => `${q.key}=${encodeURIComponent(String(q.value ?? ''))}`).join('&')}` : ''
      return `${url.protocol ?? 'http'}://${host}${url.port ? `:${url.port}` : ''}/${path}${query}`
    }
    const steps = items.map((item) => {
      const failure = byStep.get(item.name)
      const response = item.response ?? {}
      const consoleStep = consoleDetails.get(item.name) ?? {}
      const code = response.code ?? response.status ?? response.statusCode ?? consoleStep.code
      const consoleFailed = ['errored', 'failed', 'error'].includes(consoleStep.marker)
      return {
        name: item.name,
        status: failure || consoleFailed ? 'failed' : 'passed',
        method: String(item.request?.method ?? consoleStep.method ?? '').toUpperCase() || undefined,
        url: urlOf(item.request) ?? consoleStep.path,
        code: code === undefined ? undefined : Number(code),
        timeMs: response.responseTime ?? response.time ?? consoleStep.timeMs,
        ...(failure ? { message: failure.message } : {}),
        ...(!failure && consoleFailed && consoleStep.errors.length ? { message: consoleStep.errors[0] } : {}),
      }
    })
    for (const [name, entry] of byStep) if (!steps.some((step) => step.name === name)) steps.push(entry)
    const stats = report.result?.stats ?? {}
    return {
      passed: stats.steps?.passed ?? steps.filter((step) => step.status === 'passed').length,
      failed: stats.steps?.failed ?? steps.filter((step) => step.status === 'failed').length,
      assertions: stats.assertions ?? undefined,
      requests: stats.requests ?? undefined,
      totalTimeMs: report.run?.timings?.responseTime ?? undefined,
      steps,
      reportFile: file,
    }
  }
  // Fallback: the console table (steps with [errored]/[failed] markers).
  const steps = []
  const text = typeof report === 'string' ? report : JSON.stringify(report)
  const pattern = /└\s+(.+?)\n\s+(\S+)\s+(\S+)\s+\[(\w+)\]/g
  for (const match of text.matchAll(pattern)) {
    steps.push({ name: match[1].trim(), status: match[4] === 'passed' || match[4] === 'ok' ? 'passed' : 'failed', message: `${match[2]} ${match[3]}` })
  }
  if (steps.length === 0) {
    const lines = text.split('\n').filter((line) => /\[(errored|failed|passed)\]/.test(line))
    for (const line of lines) steps.push({ name: line.trim().slice(0, 80), status: /\[passed\]/.test(line) ? 'passed' : 'failed' })
  }
  return { passed: steps.filter((step) => step.status === 'passed').length, failed: steps.filter((step) => step.status === 'failed').length, steps, reportFile: file }
}

/** Run one synced suite through the suite runner. */
export async function runSuite(suite, profile, options, root, runOptions = {}) {
  const projectId = requireProject(profile)
  const suiteId = suite.apifox?.suiteId
  if (!suiteId) throw new Error('套件尚未同步到 Apifox（缺少 apifox.suiteId）')
  const envId = profile.apifox?.envIds?.[suite.env] ?? profile.apifox?.environmentId
  const outDir = root ? reportDir(root) : join(process.cwd(), 'apifox-reports')
  mkdirSync(outDir, { recursive: true })
  const reportFile = join(outDir, `suite-${suite.suite}.json`)
  rmSync(reportFile, { force: true })
  const args = [
    'test-suite', 'run', suiteId, '--project', projectId,
    ...(envId ? ['--environment', String(envId)] : []),
    ...reportArgs(outDir, `suite-${suite.suite}`, runOptions.reporters ?? []),
    ...runnerArgs({ ...runOptions, ...(suite.run ?? {}) }),
  ]
  let consoleOutput = ''
  try {
    const result = await runCli(args, { ...options, timeoutMs: 600_000 })
    consoleOutput = `${result.stdout}${result.stderr}`
  } catch (error) {
    consoleOutput = `${error.stdout ?? ''}${error.stderr ?? ''}`
    if (!existsSync(reportFile)) {
      error.report = consoleOutput
      throw error
    }
  }
  if (!existsSync(reportFile)) throw new Error(`Apifox 没有生成运行报告：${reportFile}`)
  const raw = JSON.parse(readFileSync(reportFile, 'utf8'))
  return summarizeReport(raw, reportFile, consoleOutput)
}

/** Run one synced single-interface case (or every case of an endpoint). */
export async function runSingleCase(resource, profile, options, root, runOptions = {}) {
  const projectId = requireProject(profile)
  const caseId = resource.apifox?.caseId
  if (!caseId) throw new Error('用例尚未同步到 Apifox（缺少 apifox.caseId）')
  const envId = profile.apifox?.envIds?.[resource.env] ?? profile.apifox?.environmentId
  const outDir = root ? reportDir(root) : join(process.cwd(), 'apifox-reports')
  mkdirSync(outDir, { recursive: true })
  const reportFile = join(outDir, `case-${resource.case}.json`)
  rmSync(reportFile, { force: true })
  const args = [
    'test-case', 'run', caseId, '--project', projectId,
    ...(envId ? ['--environment', String(envId)] : []),
    ...reportArgs(outDir, `case-${resource.case}`, runOptions.reporters ?? []),
    ...runnerArgs(runOptions),
  ]
  let consoleOutput = ''
  try {
    const result = await runCli(args, { ...options, timeoutMs: 600_000 })
    consoleOutput = `${result.stdout}${result.stderr}`
  } catch (error) {
    consoleOutput = `${error.stdout ?? ''}${error.stderr ?? ''}`
    if (!existsSync(reportFile)) {
      error.report = consoleOutput
      throw error
    }
  }
  if (!existsSync(reportFile)) throw new Error(`Apifox 没有生成运行报告：${reportFile}`)
  const raw = JSON.parse(readFileSync(reportFile, 'utf8'))
  return summarizeReport(raw, reportFile, consoleOutput)
}
