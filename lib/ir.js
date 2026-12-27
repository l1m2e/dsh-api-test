/**
 * Scenario IR (intermediate representation): one YAML file per resource under `api-tests/`.
 *
 * `scenarios/*.yaml` is one complete user flow: ordered steps (HTTP calls, control flow, waits, scenario
 * references) with variable extraction and assertions, plus scenario-level settings that Apifox renders as
 * 场景设置 (global pre/post operations, failure strategy, report detail level, priority, tags, dataset binding).
 * `suites/*.yaml` groups scenarios for one run; `cases/*.yaml` is a single-interface test case.
 *
 * The IR stays Apifox-agnostic: `lib/apifox.js` maps it onto the CLI payload schemas. Two operator sets exist on
 * purpose — step conditions (if/break) use Apifox's keyVariable operators, processor assertions use the
 * subject/comparison set; they are different enums in Apifox and must not mix.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { stringify, parse } from 'yaml'
import { z } from 'zod'

export const METHOD = z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'])

export const ASSERT_OP = z.enum(['eq', 'ne', 'contains', 'notContains', 'matches', 'exists', 'notExists', 'type', 'gt', 'gte', 'lt', 'lte', 'empty', 'notEmpty', 'oneOf', 'notOneOf'])

export const ASSERT_SOURCE = z.enum(['schema', 'inferred', 'manual'])

/** Operators of Apifox step conditions (if / break); a separate enum from the assertion comparisons. */
export const CONDITION_OP = z.enum(['equal', 'notEqual', 'greaterThan', 'lessThan', 'greaterOrEqual', 'lessOrEqual', 'contains', 'notContains', 'isEmpty', 'isNotEmpty', 'isOneOf'])

export const VARIABLE_TYPE = z.enum(['local', 'environment', 'globals', 'moduleVariables'])

export const ON_ERROR = z.enum(['end', 'break', 'ignore', 'continue'])

/** Where an assertion's expectation comes from: `schema` from OpenAPI (no review), `inferred` from code (review), `manual`. */
export const AssertionSchema = z.strictObject({
  status: z.number().int().min(100).max(599).optional(),
  /** Component name in the OpenAPI document, or `response` for the operation's 2xx response schema. */
  schema: z.string().min(1).optional(),
  json: z.strictObject({
    path: z.string().min(1),
    op: ASSERT_OP,
    value: z.unknown().optional(),
    type: z.string().min(1).optional(),
    /** Response location: body (default), header or cookie name in `path`. */
    in: z.enum(['body', 'header', 'cookie']).optional(),
    /** `oneOf`/`notOneOf` candidate values; `value` is ignored when set. */
    values: z.array(z.unknown()).optional(),
  }).optional(),
  timeMs: z.number().positive().optional(),
  source: ASSERT_SOURCE.default('inferred'),
})

const SourceRef = z.strictObject({ file: z.string().min(1), line: z.number().int().positive().optional(), note: z.string().optional() })

const RequestSchema = z.strictObject({
  headers: z.record(z.string(), z.string()).default({}),
  query: z.record(z.string(), z.unknown()).default({}),
  path: z.record(z.string(), z.unknown()).default({}),
  body: z.unknown().optional(),
})

/**
 * One pre/post processor. `assert` and `extract` sugars stay separate fields on steps; this union covers the
 * remaining Apifox processor kinds: custom script, shared script reference, wait, database operation.
 */
export const ProcessorSchema = z.strictObject({
  type: z.enum(['script', 'commonScript', 'wait', 'database']),
  /** `script`: JavaScript body with the `pm.*` API. */
  code: z.string().min(1).optional(),
  /** `commonScript`: ids from `apifox common-script list`. */
  scriptIds: z.array(z.number().int().positive()).optional(),
  /** `wait`: delay in milliseconds. */
  ms: z.number().positive().optional(),
  /** `database`: Apifox database-connection id plus one query form. */
  connectionId: z.number().int().positive().optional(),
  sql: z.string().min(1).optional(),
  mongo: z.strictObject({
    operationType: z.enum(['findOne', 'find', 'insertOne', 'insertMany', 'updateOne', 'updateMany', 'deleteOne', 'deleteMany', 'command']),
    collectionName: z.string().optional(),
    queryWhere: z.string().optional(),
    document: z.string().optional(),
    updateContent: z.string().optional(),
    command: z.string().optional(),
  }).optional(),
  redis: z.strictObject({
    mode: z.enum(['command', 'base']),
    operationType: z.string().min(1).optional(),
    data: z.string().optional(),
    expression: z.string().optional(),
  }).optional(),
  /** Values pulled out of the query result for later `{{name}}` references. */
  extracts: z.array(z.strictObject({ name: z.string().min(1), path: z.string().min(1), variableType: VARIABLE_TYPE.default('local') })).default([]),
  printResults: z.boolean().optional(),
})

const ConditionSchema = z.strictObject({ left: z.string().min(1), op: CONDITION_OP, right: z.string().default('') })

/** `kind` defaults to `http`, so every pre-v2 scenario file keeps validating unchanged. */
export const StepSchema = z.lazy(() => z.strictObject({
  kind: z.enum(['http', 'delay', 'script', 'group', 'if', 'loop', 'forEach', 'scenario', 'socket']).default('http'),
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  // http
  /** OpenAPI operationId; binds the step to the contract and to Apifox's endpoint. */
  operation: z.string().min(1).optional(),
  method: METHOD.optional(),
  path: z.string().startsWith('/').optional(),
  request: RequestSchema.optional(),
  /** Values pulled out of the response for later `{{name}}` references; `from` is a dotted path into the response envelope. */
  extract: z.array(z.strictObject({ name: z.string().min(1), from: z.string().min(1) })).optional(),
  assert: z.array(AssertionSchema).optional(),
  /** Step-level pre processors (script / shared script / wait / database). */
  pre: z.array(ProcessorSchema).optional(),
  /** Step-level post processors beyond the `assert`/`extract` sugars. */
  post: z.array(ProcessorSchema).optional(),
  provenance: z.strictObject({
    frontend: z.array(SourceRef).default([]),
    backend: z.array(SourceRef).default([]),
    spec: z.array(z.string()).default([]),
  }).optional(),
  // delay
  waitMs: z.number().positive().optional(),
  // script
  code: z.string().min(1).optional(),
  // group / if / loop / forEach children
  steps: z.array(StepSchema).optional(),
  // if
  condition: ConditionSchema.optional(),
  elseSteps: z.array(StepSchema).optional(),
  // loop
  count: z.number().int().positive().optional(),
  infinite: z.boolean().optional(),
  /** Per-loop error strategy; Apifox stores it on the loop and marks the first child. */
  onError: ON_ERROR.optional(),
  /** Sugar for a `break` child with a condition. */
  breakWhen: ConditionSchema.optional(),
  // forEach
  /** `'{{orderIds}}'` or a literal JSON array string. */
  list: z.string().min(1).optional(),
  // scenario reference
  /** Slug of another local scenario file under api-tests/scenarios. */
  ref: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).optional(),
  // socket
  apiId: z.string().min(1).optional(),
}))

export const CaseSchema = z.strictObject({
  name: z.string().min(1),
  description: z.string().optional(),
  /** Replace the named step's request and assertions for this variant. */
  patch: z.strictObject({ step: z.string().min(1), request: RequestSchema.partial() }).optional(),
  assert: z.array(AssertionSchema).optional(),
})

export const VariableSchema = z.strictObject({
  name: z.string().regex(/^[A-Z][A-Z0-9_]*$/),
  /** `env` reads from the Apifox environment; `literal` is written into the scenario. */
  from: z.enum(['env', 'literal']),
  example: z.unknown().optional(),
})

export const ScenarioOptionsSchema = z.strictObject({
  /** Failure strategy of the whole scenario: end everything, break the loop, skip, or go on. */
  onError: ON_ERROR.default('end'),
  /** Report detail level kept per run. */
  saveReportDetail: z.enum(['none', 'error', 'all']).default('all'),
}).default({})

export const ScenarioSchema = z.strictObject({
  scenario: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  title: z.string().min(1),
  feature: z.string().min(1),
  description: z.string().optional(),
  env: z.string().min(1).default('test'),
  /** 场景设置: failure strategy and report detail level. */
  options: ScenarioOptionsSchema,
  /** Apifox scenario priority: 0 critical, 1 high, 2 medium, 3 low. */
  priority: z.number().int().min(0).max(3).optional(),
  tags: z.array(z.string()).default([]),
  /** 场景设置: global pre operations, run once before the flow. */
  pre: z.array(ProcessorSchema).default([]),
  /** 场景设置: global post operations, run once after the flow. */
  post: z.array(ProcessorSchema).default([]),
  /** Cloud test-data dataset id bound to runs (`-d <id>`). */
  dataId: z.string().optional(),
  /** Local dataset file under api-tests/data for data-driven runs. */
  dataFile: z.string().optional(),
  variables: z.array(VariableSchema).default([]),
  steps: z.array(StepSchema).min(1),
  cases: z.array(CaseSchema).default([]),
  /** Filled by sync: Apifox scenario id and endpoint id per step name. */
  apifox: z
    .strictObject({ scenarioId: z.string().min(1).optional(), endpointIds: z.record(z.string(), z.string()).optional() })
    .optional(),
})

// ---------- Suite IR (api-tests/suites/*.yaml) ----------

export const SuiteItemSchema = z.strictObject({
  /** Local scenario slug; wins over `scenarioId`. */
  scenario: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).optional(),
  /** Direct Apifox scenario id when the scenario is not a local file. */
  scenarioId: z.string().min(1).optional(),
  /** Abort the suite when this scenario fails. */
  stopOnFail: z.boolean().optional(),
})

export const SuiteDynamicSchema = z.strictObject({
  /** Dynamic selection: every scenario matching any of these runs without editing the suite. */
  priorities: z.array(z.number().int().min(0).max(3)).optional(),
  tags: z.array(z.string()).optional(),
})

export const SuiteSchema = z.strictObject({
  suite: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  title: z.string().min(1),
  description: z.string().optional(),
  env: z.string().min(1).default('test'),
  /** Static items; ignored when `dynamic` is set. */
  items: z.array(SuiteItemSchema).default([]),
  dynamic: SuiteDynamicSchema.optional(),
  priority: z.number().int().min(0).max(3).optional(),
  tags: z.array(z.string()).default([]),
  /** Runner options applied to every suite run. */
  run: z.strictObject({
    iterationCount: z.number().int().positive().optional(),
    /** Local dataset file under api-tests/data or a cloud dataset id. */
    iterationData: z.string().optional(),
    carryRuntimeVariables: z.boolean().optional(),
    uploadReport: z.boolean().optional(),
  }).optional(),
  apifox: z.strictObject({ suiteId: z.string().min(1).optional() }).optional(),
})

// ---------- Single-interface case IR (api-tests/cases/*.yaml) ----------

export const SingleCaseSchema = z.strictObject({
  case: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  title: z.string().min(1),
  feature: z.string().min(1),
  description: z.string().optional(),
  env: z.string().min(1).default('test'),
  /** OpenAPI operationId; `method`+`path` resolve the endpoint when absent. */
  operation: z.string().min(1).optional(),
  method: METHOD,
  path: z.string().startsWith('/'),
  request: RequestSchema.default({}),
  extract: z.array(z.strictObject({ name: z.string().min(1), from: z.string().min(1) })).default([]),
  assert: z.array(AssertionSchema).default([]),
  pre: z.array(ProcessorSchema).default([]),
  post: z.array(ProcessorSchema).default([]),
  /** Apifox test-case category name; matched at sync (`apifox test-case category`). */
  category: z.string().min(1).default('默认分类'),
  apifox: z.strictObject({ caseId: z.string().min(1).optional(), apiDetailId: z.string().optional(), categoryId: z.string().optional() }).optional(),
})

/** JSON Schema of the scenario IR, for editors and for the Agent to consult. */
export const SCENARIO_JSON_SCHEMA = z.toJSONSchema(ScenarioSchema, { target: 'draft-2020-12', io: 'input' })

/** Parse scenario YAML text into a validated IR. */
export function parseScenario(text) {
  return ScenarioSchema.parse(parse(text))
}

/** Read and validate a scenario file. */
export function loadScenario(file) {
  return parseScenario(readFileSync(file, 'utf8'))
}

/** Parse one suite YAML file. */
export function parseSuite(text) {
  return SuiteSchema.parse(parse(text))
}

export function loadSuite(file) {
  return parseSuite(readFileSync(file, 'utf8'))
}

/** Parse one single-interface case YAML file. */
export function parseSingleCase(text) {
  return SingleCaseSchema.parse(parse(text))
}

export function loadSingleCase(file) {
  return parseSingleCase(readFileSync(file, 'utf8'))
}

/** Serialize a validated scenario as YAML with a stable key order. */
export function scenarioToYaml(scenario) {
  return stringify(ScenarioSchema.parse(scenario))
}

export function saveScenario(file, scenario) {
  writeFileSync(file, scenarioToYaml(scenario))
}

export function suiteToYaml(suite) {
  return stringify(SuiteSchema.parse(suite))
}

export function saveSuite(file, suite) {
  writeFileSync(file, suiteToYaml(suite))
}

export function singleCaseToYaml(resource) {
  return stringify(SingleCaseSchema.parse(resource))
}

export function saveSingleCase(file, resource) {
  writeFileSync(file, singleCaseToYaml(resource))
}

const REF_PATTERN = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g

/** Every `{{name}}` referenced anywhere inside a JSON-like value. */
export function collectRefs(value, found = new Set()) {
  if (typeof value === 'string') {
    for (const match of value.matchAll(REF_PATTERN)) found.add(match[1])
  } else if (Array.isArray(value)) {
    for (const item of value) collectRefs(item, found)
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) collectRefs(item, found)
  }
  return found
}

/** Steps of one scenario flattened in execution order (container children included, `elseSteps` after `steps`). */
export function flattenSteps(steps, into = []) {
  for (const step of steps) {
    into.push(step)
    if (Array.isArray(step.steps)) flattenSteps(step.steps, into)
    if (Array.isArray(step.elseSteps)) flattenSteps(step.elseSteps, into)
  }
  return into
}

const PROCESSOR_REQUIREMENT = {
  script: (processor) => (processor.code ? [] : ['script 处理器缺少 code']),
  commonScript: (processor) => ((processor.scriptIds ?? []).length ? [] : ['commonScript 处理器缺少 scriptIds']),
  wait: (processor) => (processor.ms !== undefined ? [] : ['wait 处理器缺少 ms']),
  database: (processor) => {
    if (processor.connectionId === undefined) return ['database 处理器缺少 connectionId（apifox database-connection 列表里的 id）']
    const hasQuery = processor.sql || processor.mongo || processor.redis
    return hasQuery ? [] : ['database 处理器需要 sql、mongo 或 redis 之一']
  },
}

function lintProcessors(label, processors, problems) {
  for (const processor of processors) {
    for (const problem of PROCESSOR_REQUIREMENT[processor.type](processor)) problems.push(`${label}：${problem}`)
    for (const extract of processor.extracts) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(extract.name)) problems.push(`${label}：提取变量名 "${extract.name}" 不是合法标识符`)
    }
  }
}

function lintStepAssertions(label, assertions, problems) {
  for (const assertion of assertions) {
    const kinds = [assertion.status, assertion.schema, assertion.json, assertion.timeMs].filter((v) => v !== undefined)
    if (kinds.length === 0) problems.push(`${label}有一条空断言`)
    if (assertion.json?.op === 'type' && assertion.json.type === undefined) problems.push(`${label}的 type 断言缺少 type 字段`)
    if (['oneOf', 'notOneOf'].includes(assertion.json?.op) && !(assertion.json?.values ?? []).length) problems.push(`${label}的 ${assertion.json.op} 断言缺少 values`)
  }
}

/** The visible "check login state" pre-operation written into scenarios whose project declares a login. */
export const CHECK_LOGIN_PROCESSOR = {
  type: 'script',
  extracts: [],
  code: [
    '// 检查登录态（由 dsh-api-test 生成）：token 缺失或临期时快速失败；插件运行前会自动登录并注入环境变量 token。',
    "const token = pm.environment.get('token')",
    "if (!token) throw new Error('登录态缺失：环境变量 token 未设置。通过插件「运行」会在启动前自动登录注入。')",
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
  ].join('\n'),
}

/** Whether a scenario already carries the login-check pre-operation (by its marker comment). */
export function hasLoginCheck(scenario) {
  return scenario.pre.some((item) => item.type === 'script' && /检查登录态/.test(item.code ?? ''))
}

/**
 * Remove login steps and `ADMIN_*` variable declarations from a scenario (login is project-level now).
 * @returns a new scenario object; the original is untouched.
 */
export function withoutLogin(scenario) {
  const isLogin = (step) => step.operation === 'login' || (step.method === 'POST' && /\/(auth\/)?login$/i.test(step.path))
  return {
    ...scenario,
    steps: scenario.steps.filter((step) => !isLogin(step)),
    variables: scenario.variables.filter((variable) => !/^ADMIN_(USER|PASSWORD)$/.test(variable.name)),
  }
}

/**
 * Cross-check a scenario against itself: variable references resolve to an earlier extraction or a declared
 * variable, case patches name existing steps, control-flow steps carry their required fields, and every HTTP
 * step carries at least one assertion.
 * @param predefinedVars - variable names provided by the runtime rather than the scenario (e.g. `token`,
 *   injected by the run's pre-run login); references to them are not flagged.
 * @returns {string[]} problems; empty when the scenario is consistent.
 */
export function lintScenario(scenario, predefinedVars = []) {
  const problems = []
  const defined = new Set([...scenario.variables.map((variable) => variable.name), ...predefinedVars])
  const stepNames = new Set()
  lintProcessors('场景级前置操作', scenario.pre, problems)
  lintProcessors('场景级后置操作', scenario.post, problems)
  const visit = (steps, path) => {
    steps.forEach((step, index) => {
      const label = path ? `${path}[${index + 1}]` : `步骤「${step.name ?? `#${index + 1}`}」`
      if (step.name) {
        if (stepNames.has(step.name)) problems.push(`步骤名重复：${step.name}`)
        stepNames.add(step.name)
      }
      const refs = collectRefs({ path: step.path, request: step.request, condition: step.condition, breakWhen: step.breakWhen, list: step.list })
      for (const ref of refs) {
        if (!defined.has(ref)) problems.push(`${label}引用了未定义的变量 {{${ref}}}（需由更早的步骤 extract 或 variables 声明）`)
      }
      switch (step.kind) {
        case 'http':
          if (!step.name) problems.push(`${label}缺少 name`)
          if (!step.method || !step.path) problems.push(`${label}缺少 method 或 path`)
          if ((step.assert ?? []).length === 0) problems.push(`${label}没有断言`)
          break
        case 'delay':
          if (step.waitMs === undefined) problems.push(`${label}缺少 waitMs`)
          break
        case 'script':
          if (!step.code) problems.push(`${label}缺少 code`)
          break
        case 'group':
          if (!step.name) problems.push(`${label}缺少 name`)
          if (!(step.steps ?? []).length) problems.push(`分组「${step.name ?? label}」没有步骤`)
          break
        case 'if':
          if (!step.condition) problems.push(`${label}缺少 condition`)
          if (!(step.steps ?? []).length && !(step.elseSteps ?? []).length) problems.push(`${label}没有任何分支步骤`)
          break
        case 'loop':
          if (step.count === undefined && !step.infinite) problems.push(`${label}缺少 count 或 infinite: true`)
          break
        case 'forEach':
          if (!step.list) problems.push(`${label}缺少 list`)
          break
        case 'scenario':
          if (!step.ref) problems.push(`${label}缺少 ref`)
          break
        case 'socket':
          if (!step.apiId && !step.name) problems.push(`${label}缺少 apiId 或 name`)
          break
      }
      lintProcessors(`${label} 前置操作`, step.pre ?? [], problems)
      lintProcessors(`${label} 后置操作`, step.post ?? [], problems)
      lintStepAssertions(label, step.assert ?? [], problems)
      // Extractions become visible to later steps; database processor extracts count the same.
      for (const extraction of step.extract ?? []) defined.add(extraction.name)
      for (const processor of [...(step.pre ?? []), ...(step.post ?? [])]) {
        for (const extract of processor.extracts) defined.add(extract.name)
      }
      if (step.kind === 'http' && !path && index > 0) {
        const provenance = step.provenance ?? { frontend: [], backend: [], spec: [] }
        if (provenance.frontend.length === 0 && provenance.backend.length === 0 && provenance.spec.length === 0) {
          problems.push(`${label}没有来源标记（provenance）`)
        }
      }
      if (Array.isArray(step.steps)) visit(step.steps, `${label}.steps`)
      if (Array.isArray(step.elseSteps)) visit(step.elseSteps, `${label}.else`)
    })
  }
  visit(scenario.steps, '')
  for (const item of scenario.cases) {
    if (item.patch && !stepNames.has(item.patch.step)) problems.push(`用例「${item.name}」patch 了不存在的步骤「${item.patch.step}」`)
    if (!item.patch && !item.assert) problems.push(`用例「${item.name}」既没有 patch 也没有 assert`)
  }
  return problems
}

/** Cross-check one suite file: static items name local scenarios that exist on disk. */
export function lintSuite(suite, root) {
  const problems = []
  if (!suite.dynamic && suite.items.length === 0) problems.push('套件既没有 items 也没有 dynamic 筛选')
  for (const item of suite.items) {
    if (!item.scenario && !item.scenarioId) problems.push(`套件项缺少 scenario 或 scenarioId`)
    if (item.scenario && root) {
      const file = join(root, 'api-tests', 'scenarios', `${item.scenario}.yaml`)
      if (!existsSync(file) && !existsSync(join(root, 'api-tests', 'scenarios', `${item.scenario}.yml`))) {
        problems.push(`套件项引用的本地场景 ${item.scenario} 不存在于 api-tests/scenarios/`)
      }
    }
  }
  if (suite.dynamic && Object.keys(suite.dynamic).length === 0) problems.push('dynamic 筛选为空')
  return problems
}

/** Cross-check one single-interface case file. */
export function lintSingleCase(resource) {
  const problems = []
  if (!resource.operation && !resource.path) problems.push('缺少 operation 或 path')
  if (resource.assert.length === 0) problems.push('没有任何断言')
  lintProcessors('前置操作', resource.pre, problems)
  lintProcessors('后置操作', resource.post, problems)
  lintStepAssertions('断言', resource.assert, problems)
  const pathParams = [...resource.path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1])
  for (const name of pathParams) {
    if (!(name in resource.request.path)) problems.push(`路径参数 {${name}} 没有取值`)
  }
  return problems
}

/** Resolve a dataset file path: absolute, relative to the root, or inside api-tests/data. */
export function resolveDataFile(root, reference) {
  if (isAbsolute(reference) && existsSync(reference)) return reference
  for (const candidate of [reference, join('api-tests', 'data', reference)]) {
    const file = join(root, candidate)
    if (existsSync(file)) return file
  }
  return undefined
}

/** Compact summary used by tools and the card block. */
export function summarizeScenario(scenario) {
  const assertionSources = { schema: 0, inferred: 0, manual: 0 }
  const steps = flattenSteps(scenario.steps)
  for (const step of steps) for (const assertion of step.assert ?? []) assertionSources[assertion.source] += 1
  const sources = new Set()
  for (const step of steps) {
    if ((step.provenance?.frontend ?? []).length) sources.add('frontend')
    if ((step.provenance?.backend ?? []).length) sources.add('backend')
    if ((step.provenance?.spec ?? []).length || step.operation) sources.add('spec')
  }
  return {
    scenario: scenario.scenario,
    title: scenario.title,
    feature: scenario.feature,
    env: scenario.env,
    options: scenario.options,
    priority: scenario.priority ?? null,
    tags: scenario.tags,
    globalPre: scenario.pre.length,
    globalPost: scenario.post.length,
    // 场景设置页直接渲染这两个数组（面板里的全局前置/后置操作列表），必须随 summary 带出。
    pre: scenario.pre,
    post: scenario.post,
    dataId: scenario.dataId ?? null,
    dataFile: scenario.dataFile ?? null,
    steps: flattenSteps(scenario.steps).map((step) => {
      // Summary feeds lossless-JSON boundaries (agent tool output): omit children instead of writing undefined.
      const children = (step.steps ?? []).length + (step.elseSteps ?? []).length
      const summary = {
        kind: step.kind,
        name: step.name ?? null,
        method: step.method ?? null,
        path: step.path ?? null,
        operation: step.operation ?? null,
        ref: step.ref ?? null,
        asserts: (step.assert ?? []).length,
        extracts: (step.extract ?? []).length,
      }
      if (children > 0) summary.children = children
      // Control-flow descriptors for the panel's step list.
      if (step.count !== undefined) summary.count = step.count
      if (step.condition) summary.condition = step.condition
      if (step.list) summary.list = step.list
      if (step.breakWhen) summary.breakWhen = step.breakWhen
      if (step.onError) summary.onError = step.onError
      return summary
    }),
    cases: scenario.cases.map((item) => item.name),
    variables: scenario.variables.map((variable) => variable.name),
    assertions: assertionSources,
    sources: [...sources],
    apifox: scenario.apifox ?? null,
  }
}

/** Compact summary of one suite file. */
export function summarizeSuite(suite) {
  return {
    suite: suite.suite,
    title: suite.title,
    env: suite.env,
    items: suite.items.map((item) => ({ scenario: item.scenario ?? null, scenarioId: item.scenarioId ?? null, stopOnFail: item.stopOnFail ?? false })),
    dynamic: suite.dynamic ?? null,
    priority: suite.priority ?? null,
    tags: suite.tags,
    run: suite.run ?? null,
    apifox: suite.apifox ?? null,
  }
}

/** Compact summary of one single-interface case file. */
export function summarizeSingleCase(resource) {
  const assertionSources = { schema: 0, inferred: 0, manual: 0 }
  for (const assertion of resource.assert) assertionSources[assertion.source] += 1
  return {
    case: resource.case,
    title: resource.title,
    feature: resource.feature,
    env: resource.env,
    operation: resource.operation ?? null,
    method: resource.method,
    path: resource.path,
    category: resource.category,
    assertions: assertionSources,
    apifox: resource.apifox ?? null,
  }
}
