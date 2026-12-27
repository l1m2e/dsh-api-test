/** The one implementation behind the agent tools, the card actions and the panel ("one operation, three callers"). */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { describeOperation, indexOperations, loadSpec, successSchema } from './openapi.js'
import { detectProfile, mapUsage, resolveRoot } from './discover.js'
import {
  CHECK_LOGIN_PROCESSOR, hasLoginCheck, withoutLogin,
  lintScenario, lintSingleCase, lintSuite,
  loadScenario, loadSingleCase, loadSuite,
  resolveDataFile,
  saveScenario, saveSingleCase, saveSuite,
  summarizeScenario, summarizeSingleCase, summarizeSuite,
  ScenarioSchema,
} from './ir.js'
import * as apifox from './apifox.js'

export const PROJECT_FILE = 'api-tests/project.yaml'
export const SCENARIO_DIR = 'api-tests/scenarios'
export const SUITE_DIR = 'api-tests/suites'
export const CASE_DIR = 'api-tests/cases'
export const DATA_DIR = 'api-tests/data'
export const HISTORY_DIR = 'api-tests/.apifox/history'
const HISTORY_LIMIT = 50
const MAX_OPERATIONS = 80
const MAX_CALL_SITES = 6

function historyFile(root, name) {
  return join(root, HISTORY_DIR, `${name}.jsonl`)
}

/** Append one run record; the file keeps the newest HISTORY_LIMIT entries. */
function recordHistory(root, name, entry) {
  const file = historyFile(root, name)
  mkdirSync(dirname(file), { recursive: true })
  const lines = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : []
  lines.push(JSON.stringify(entry))
  writeFileSync(file, `${lines.slice(-HISTORY_LIMIT).join('\n')}\n`)
}

/** Newest-first run history of one resource; empty when it has never run. */
export function readHistory(root, name) {
  const file = historyFile(root, name)
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line)
      } catch {
        return undefined
      }
    })
    .filter(Boolean)
    .reverse()
}

function readProject(root) {
  const file = join(root, PROJECT_FILE)
  if (!existsSync(file)) return undefined
  return parseYaml(readFileSync(file, 'utf8'))
}

function displayPath(root, file) {
  return relative(root, file).replaceAll('\\', '/') || '.'
}

/** Resolve a resource path (absolute, or relative to the project root or its kind's directory). */
export function resolveResourcePath(root, path, dir) {
  if (isAbsolute(path)) return path
  const normalized = path.replaceAll('\\', '/')
  const base = normalized.startsWith(`${dir}/`) ? normalized : `${dir}/${normalized}`
  for (const candidate of [normalized, base, base.endsWith('.yaml') ? base : `${base}.yaml`]) {
    if (existsSync(join(root, candidate))) return join(root, candidate)
  }
  return join(root, base.endsWith('.yaml') ? base : `${base}.yaml`)
}

/** Legacy helper kept for existing callers: resolve within the scenario directory. */
export function resolveScenarioPath(root, path) {
  return resolveResourcePath(root, path, SCENARIO_DIR)
}

/** Every YAML resource under one directory with parsed IR, lint problems and summary. */
function listYamlResources(root, dir, load, lint, summarize) {
  const directory = join(root, dir)
  if (!existsSync(directory)) return []
  // 场景 lint 需知道运行时注入的变量（如运行前登录提供的 `token`），否则 {{token}} 会被误判为未声明。
  const projectFile = join(root, PROJECT_FILE)
  const project = existsSync(projectFile) ? readProject(root) : null
  const predefined = project?.auth?.loginPath ? ['token'] : []
  return readdirSync(directory)
    .filter((name) => name.endsWith('.yaml') || name.endsWith('.yml'))
    .sort()
    .map((name) => {
      const path = `${dir}/${name}`
      try {
        const resource = load(join(root, path))
        const problems = lint === lintScenario ? lintScenario(resource, predefined) : lint(resource)
        return { path, ok: problems.length === 0, problems, summary: summarize(resource) }
      } catch (error) {
        return { path, ok: false, problems: [String(error?.message ?? error)], summary: null }
      }
    })
}

/** Local dataset files under api-tests/data (CSV/JSON), with size and row hint. */
function listDataFiles(root) {
  const directory = join(root, DATA_DIR)
  if (!existsSync(directory)) return []
  return readdirSync(directory)
    .filter((name => /\.(csv|json)$/i.test(name)))
    .sort()
    .map((name) => {
      const file = join(directory, name)
      let rows
      try {
        const content = readFileSync(file, 'utf8')
        if (/\.json$/i.test(name)) {
          const parsed = JSON.parse(content)
          rows = Array.isArray(parsed) ? parsed.length : undefined
        } else {
          rows = Math.max(0, content.split('\n').filter((line) => line.trim()).length - 1)
        }
      } catch {
        rows = undefined
      }
      return { file: `${DATA_DIR}/${name}`, name, bytes: statSync(file).size, rows }
    })
}

export function createService() {
  function cliOptions() {
    return { token: process.env.APIFOX_CLI_ACCESS_TOKEN }
  }

  async function discover({ root }) {
    const projectRoot = resolveRoot(root)
    const { profile, existing, notes } = detectProfile(projectRoot)
    let specIndex
    if (profile.spec.source && existsSync(join(projectRoot, profile.spec.source))) {
      specIndex = indexOperations(await loadSpec(join(projectRoot, profile.spec.source)))
    } else {
      notes.push('没有可读的 OpenAPI 文档：接口清单与断言依据将缺失（条件 1）')
    }
    if (!profile.frontend.apiLayer) notes.push('没有机器可识别的 API 层（Kubb/Orval/统一 src/api）：调用点只能靠全文搜索（条件 2）')
    if (!profile.frontend.router) notes.push('没有找到路由表：场景无法按页面锚定（条件 3）')
    const operations = [...(specIndex?.byKey.values() ?? [])]
    const usage = specIndex ? mapUsage(projectRoot, profile, operations) : []
    const byOperationId = new Map(usage.map((item) => [item.operationId, item]))
    if (!existing) {
      mkdirSync(join(projectRoot, 'api-tests'), { recursive: true })
      writeFileSync(join(projectRoot, PROJECT_FILE), stringifyYaml(profile))
    }
    const login = specIndex ? [...specIndex.byKey.values()].find((operation) => operation.method === 'POST' && /(login|signin|token)/i.test(operation.path)) : undefined
    if (login && !profile.auth.loginOperation) profile.auth.loginOperation = login.operationId ?? null
    // An existing profile keeps its edited values; fields detection newly fills are written back.
    const profileUpdated = existing && JSON.stringify(existing) !== JSON.stringify(profile)
    if (existing && profileUpdated) writeFileSync(join(projectRoot, PROJECT_FILE), stringifyYaml(profile))
    const rows = operations.slice(0, MAX_OPERATIONS).map((operation) => {
      const use = byOperationId.get(operation.operationId)
      return {
        ...describeOperation(operation),
        generatedFile: use?.generatedFile ?? null,
        callSiteCount: use?.callSites.length ?? 0,
        callSites: (use?.callSites ?? []).slice(0, MAX_CALL_SITES),
      }
    })
    return {
      root: projectRoot,
      profile,
      profileWritten: !existing,
      profileUpdated: Boolean(profileUpdated),
      notes,
      spec: specIndex ? { components: specIndex.components, securitySchemes: Object.keys(specIndex.securitySchemes), servers: specIndex.servers, externalRefs: specIndex.externalRefs } : null,
      operationCount: operations.length,
      truncated: operations.length > MAX_OPERATIONS,
      operations: rows,
      unusedOperations: rows.filter((row) => row.callSiteCount === 0).map((row) => row.operationId),
    }
  }

  /** Cross-check a scenario against its project's OpenAPI document. */
  function checkAgainstSpec(scenario, specIndex) {
    const problems = []
    if (!specIndex) return { problems: [...problems, '没有 OpenAPI 文档，无法核对 operation 与 schema 断言'], stepSchemas: new Map() }
    const stepSchemas = new Map()
    scenario.steps.forEach((step, index) => {
      if (step.kind !== 'http') return
      const byKey = specIndex.byKey.get(`${step.method} ${step.path}`)
      const operation = step.operation ? specIndex.byOperationId.get(step.operation) : undefined
      if (step.operation && !operation) problems.push(`步骤「${step.name}」的 operation "${step.operation}" 不在 OpenAPI 文档里`)
      if (operation && (operation.method !== step.method || operation.path !== step.path)) {
        problems.push(`步骤「${step.name}」的 ${step.method} ${step.path} 与 operation "${step.operation}"（${operation.method} ${operation.path}）不一致`)
      }
      if (!operation && !byKey) problems.push(`步骤「${step.name}」的 ${step.method} ${step.path} 不在 OpenAPI 文档里`)
      const resolved = operation ?? byKey
      const ok = resolved ? successSchema(resolved) : undefined
      stepSchemas.set(index, ok?.schema)
      const pathParams = [...step.path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1])
      for (const name of pathParams) {
        if (!(name in (step.request?.path ?? {}))) problems.push(`步骤「${step.name}」路径参数 {${name}} 没有取值`)
      }
      const requiredBody = resolved?.requestBody?.required === true
      if (requiredBody && step.request?.body === undefined) problems.push(`步骤「${step.name}」需要请求体但没有填写 body`)
      for (const assertion of step.assert ?? []) {
        if (assertion.schema && assertion.schema !== 'response' && !specIndex.components.includes(assertion.schema)) {
          problems.push(`步骤「${step.name}」引用了不存在的 schema "${assertion.schema}"`)
        }
      }
    })
    return { problems, stepSchemas }
  }

  async function specIndexOf(projectRoot, profile) {
    if (profile?.spec?.source && existsSync(join(projectRoot, profile.spec.source))) {
      return indexOperations(await loadSpec(join(projectRoot, profile.spec.source)))
    }
    return undefined
  }

  async function validate({ root, path, kind = 'scenario' }) {
    const projectRoot = resolveRoot(root)
    if (kind === 'suite') {
      const file = resolveResourcePath(projectRoot, path, SUITE_DIR)
      const suite = loadSuite(file)
      return { file: displayPath(projectRoot, file), kind, ok: lintSuite(suite, projectRoot).length === 0, problems: lintSuite(suite, projectRoot), summary: summarizeSuite(suite) }
    }
    if (kind === 'case') {
      const file = resolveResourcePath(projectRoot, path, CASE_DIR)
      const resource = loadSingleCase(file)
      return { file: displayPath(projectRoot, file), kind, ok: lintSingleCase(resource).length === 0, problems: lintSingleCase(resource), summary: summarizeSingleCase(resource) }
    }
    const file = resolveResourcePath(projectRoot, path, SCENARIO_DIR)
    const scenario = loadScenario(file)
    // The run's pre-run login injects `token` as a runtime variable (project.yaml auth 段声明了登录方式).
    const predefined = readProject(projectRoot)?.auth?.loginPath ? ['token'] : []
    const problems = lintScenario(scenario, predefined)
    const profile = readProject(projectRoot)
    const specIndex = await specIndexOf(projectRoot, profile)
    const spec = checkAgainstSpec(scenario, specIndex)
    return {
      file: displayPath(projectRoot, file),
      kind,
      ok: problems.length === 0 && spec.problems.length === 0,
      problems: [...problems, ...spec.problems],
      summary: summarizeScenario(scenario),
      // One bounded line per step: the success schema's name and top-level fields, never the whole schema.
      responseSchemas: [...spec.stepSchemas.entries()].map(([index, schema]) => ({
        step: scenario.steps[index]?.name ?? `#${index + 1}`,
        schema: schema ? (schema.title ?? schema.$ref ?? 'inline') : null,
        fields: schema?.properties ? Object.keys(schema.properties).slice(0, 20) : [],
      })),
    }
  }

  /** Apifox ids of every locally synced scenario, for scenario references and suite items. */
  function localScenarioIds(projectRoot) {
    const ids = new Map()
    for (const entry of listYamlResources(projectRoot, SCENARIO_DIR, loadScenario, lintScenario, summarizeScenario)) {
      const slug = entry.summary?.scenario
      const id = entry.summary?.apifox?.scenarioId
      if (slug && id) ids.set(slug, id)
    }
    return ids
  }

  /** Sync one scenario (used directly and as the dependency step of suites and scenario references). */
  async function sync({ root, path, _stack = new Set() }) {
    const projectRoot = resolveRoot(root)
    const file = resolveResourcePath(projectRoot, path, SCENARIO_DIR)
    const scenario = loadScenario(file)
    const profile = readProject(projectRoot)
    if (!profile) throw new Error(`缺少 ${PROJECT_FILE}：先运行 api_test_discover 生成项目画像`)
    // 项目声明了登录方式时，先归一化场景：清掉遗留的登录步骤与 ADMIN_* 变量（登录已是项目级配置），
    // 并把可见的「检查登录态」写进全局前置操作（面板 场景设置 与 Apifox 均可见）。持久化后再 lint。
    if (profile.auth?.loginPath) {
      const normalized = withoutLogin(scenario)
      if (!hasLoginCheck(normalized)) normalized.pre = [CHECK_LOGIN_PROCESSOR, ...normalized.pre]
      if (JSON.stringify(normalized) !== JSON.stringify(scenario)) {
        Object.assign(scenario, normalized)
        saveScenario(file, scenario)
      }
    }
    // 运行前登录会注入 `token` 运行时变量（auth 段声明了登录方式时）。
    const lint = lintScenario(scenario, profile.auth?.loginPath ? ['token'] : [])
    if (lint.length) return { ok: false, kind: 'scenario', stage: 'lint', problems: lint }
    const version = await apifox.ensureCli(cliOptions())
    let endpoints = await apifox.listEndpoints(profile, cliOptions())
    // A generated spec (api-tests/openapi.*) that the Apifox project has not received yet is imported once, so
    // steps can bind to real endpoint definitions instead of degrading to custom requests.
    const specFile = typeof profile.spec?.source === 'string' ? profile.spec.source.replaceAll('\\', '/') : undefined
    const generatedSpec = specFile?.startsWith('api-tests/') ? join(projectRoot, specFile) : undefined
    if (generatedSpec && existsSync(generatedSpec) && endpoints.byKey.size === 0 && profile.apifox?.importedSpec !== specFile) {
      try {
        await apifox.importSpec(profile, generatedSpec, cliOptions())
        endpoints = await apifox.listEndpoints(profile, cliOptions())
        profile.apifox = { ...profile.apifox, importedSpec: specFile }
        writeFileSync(join(projectRoot, PROJECT_FILE), stringifyYaml(profile))
      } catch (error) {
        return { ok: false, kind: 'scenario', stage: 'import', problems: [String(error?.message ?? error)] }
      }
    }
    // Scenario references resolve against synced ids; unsynced local references sync first (cycles guarded).
    const referencedIds = localScenarioIds(projectRoot)
    const syncedRefs = []
    for (const slug of new Set(scenario.steps.filter((step) => step.kind === 'scenario').map((step) => step.ref))) {
      if (referencedIds.has(slug) || !slug) continue
      if (_stack.has(slug)) return { ok: false, kind: 'scenario', stage: 'lint', problems: [`场景引用出现循环：${[..._stack, slug].join(' → ')}`] }
      if (!existsSync(join(projectRoot, SCENARIO_DIR, `${slug}.yaml`))) continue
      _stack.add(scenario.scenario)
      const nested = await sync({ root: projectRoot, path: `${SCENARIO_DIR}/${slug}.yaml`, _stack })
      if (!nested.ok) return { ok: false, kind: 'scenario', stage: 'sync-ref', problems: [`被引用场景 ${slug} 同步失败`, ...(nested.problems ?? [])] }
      _stack.delete(scenario.scenario)
      referencedIds.set(slug, nested.scenarioId)
      syncedRefs.push(slug)
    }
    const built = apifox.buildScenarioPayload(scenario, endpoints.byKey, profile, referencedIds)
    const upserted = await apifox.upsertScenario(projectRoot, scenario, built, profile, cliOptions())
    scenario.apifox = { ...scenario.apifox, scenarioId: upserted.scenarioId, endpointIds: { ...scenario.apifox?.endpointIds, ...built.endpointIds } }
    saveScenario(file, scenario)
    return {
      ok: true,
      kind: 'scenario',
      stage: 'synced',
      scenarioId: upserted.scenarioId,
      created: upserted.created,
      endpointMatches: Object.keys(built.endpointIds).length,
      steps: scenario.steps.length,
      payloadFile: displayPath(projectRoot, apifox.payloadFile(projectRoot, scenario.scenario)),
      unmatchedSteps: scenario.steps.filter((step) => step.kind === 'http' && !built.endpointIds[step.name]).map((step) => step.name),
      skipped: built.skipped,
      skippedCases: built.skippedCases,
      ...(syncedRefs.length ? { syncedRefs } : {}),
      cliVersion: version,
    }
  }

  /** Run the synced scenario through Apifox with optional runner overrides. */
  async function run({ root, path, options = {} }) {
    const projectRoot = resolveRoot(root)
    const file = resolveResourcePath(projectRoot, path, SCENARIO_DIR)
    let scenario = loadScenario(file)
    const profile = readProject(projectRoot)
    if (!profile) throw new Error(`缺少 ${PROJECT_FILE}`)
    const runOptions = { ...options }
    // Data-driven runs: `-d` takes the cloud dataset id, or the resolved local file path.
    if (!runOptions.iterationData && (scenario.dataId || scenario.dataFile)) {
      runOptions.iterationData = scenario.dataId ?? resolveDataFile(projectRoot, scenario.dataFile)
    }
    if (!scenario.apifox?.scenarioId) {
      const synced = await sync({ root: projectRoot, path: file })
      if (!synced.ok) return synced
      // sync() persists the Apifox ids; read them back before running.
      scenario = loadScenario(file)
    }
    try {
      // 登录改由插件在运行前执行（登录声明在 project.yaml 的 auth 段，Apifox 前置脚本的
      // sendRequest 回调不阻塞主请求），token 作为本次运行的临时环境变量注入，不写入任何持久配置。
      if (runOptions.envVars?.token === undefined && apifox.loginForRun) {
        runOptions.envVars = { ...runOptions.envVars, token: await apifox.loginForRun(scenario, profile) }
      }
      const report = await apifox.runScenario(scenario, profile, cliOptions(), projectRoot, runOptions)
      const result = { ok: true, kind: 'scenario', stage: 'run', scenarioId: scenario.apifox.scenarioId, ...report }
      recordHistory(projectRoot, scenario.scenario, { at: new Date().toISOString(), ...result })
      return result
    } catch (error) {
      recordHistory(projectRoot, scenario.scenario, { at: new Date().toISOString(), ok: false, stage: 'error', scenarioId: scenario.apifox.scenarioId, problems: [String(error?.message ?? error)] })
      throw error
    }
  }

  /** Sync a suite: sync its local scenarios first, then write the suite to Apifox. */
  async function syncSuite({ root, path }) {
    const projectRoot = resolveRoot(root)
    const file = resolveResourcePath(projectRoot, path, SUITE_DIR)
    let suite = loadSuite(file)
    const profile = readProject(projectRoot)
    if (!profile) throw new Error(`缺少 ${PROJECT_FILE}`)
    const lint = lintSuite(suite, projectRoot)
    if (lint.length) return { ok: false, kind: 'suite', stage: 'lint', problems: lint }
    await apifox.ensureCli(cliOptions())
    const resolvedIds = localScenarioIds(projectRoot)
    const synced = []
    for (const item of suite.items) {
      if (!item.scenario || resolvedIds.has(item.scenario)) continue
      const nested = await sync({ root: projectRoot, path: `${SCENARIO_DIR}/${item.scenario}.yaml` })
      if (!nested.ok) return { ok: false, kind: 'suite', stage: 'sync-scenario', problems: [`套件内场景 ${item.scenario} 同步失败`, ...(nested.problems ?? [])] }
      resolvedIds.set(item.scenario, nested.scenarioId)
      synced.push(item.scenario)
    }
    const payload = apifox.buildSuitePayload(suite, resolvedIds)
    if (!payload.items.length) return { ok: false, kind: 'suite', stage: 'lint', problems: ['套件里没有任何可同步的条目（场景 id 均无法解析）'] }
    const upserted = await apifox.upsertSuite(projectRoot, suite, payload, profile, cliOptions())
    suite.apifox = { ...suite.apifox, suiteId: upserted.suiteId }
    saveSuite(file, suite)
    return { ok: true, kind: 'suite', stage: 'synced', suiteId: upserted.suiteId, created: upserted.created, items: payload.items.length, ...(synced.length ? { syncedScenarios: synced } : {}) }
  }

  /** Run a synced suite. */
  async function runSuite({ root, path, options = {} }) {
    const projectRoot = resolveRoot(root)
    const file = resolveResourcePath(projectRoot, path, SUITE_DIR)
    let suite = loadSuite(file)
    const profile = readProject(projectRoot)
    if (!profile) throw new Error(`缺少 ${PROJECT_FILE}`)
    if (!suite.apifox?.suiteId) {
      const synced = await syncSuite({ root: projectRoot, path: file })
      if (!synced.ok) return synced
      suite = loadSuite(file)
    }
    const runOptions = { ...options }
    if (!runOptions.iterationData && suite.run?.iterationData) {
      runOptions.iterationData = resolveDataFile(projectRoot, suite.run.iterationData) ?? suite.run.iterationData
    }
    try {
      const report = await apifox.runSuite(suite, profile, cliOptions(), projectRoot, runOptions)
      const result = { ok: true, kind: 'suite', stage: 'run', suiteId: suite.apifox.suiteId, ...report }
      recordHistory(projectRoot, `suite-${suite.suite}`, { at: new Date().toISOString(), ...result })
      return result
    } catch (error) {
      recordHistory(projectRoot, `suite-${suite.suite}`, { at: new Date().toISOString(), ok: false, stage: 'error', suiteId: suite.apifox.suiteId, problems: [String(error?.message ?? error)] })
      throw error
    }
  }

  /** Sync a single-interface case: resolve endpoint + category, then create/update in Apifox. */
  async function syncCase({ root, path }) {
    const projectRoot = resolveRoot(root)
    const file = resolveResourcePath(projectRoot, path, CASE_DIR)
    let resource = loadSingleCase(file)
    const profile = readProject(projectRoot)
    if (!profile) throw new Error(`缺少 ${PROJECT_FILE}`)
    const lint = lintSingleCase(resource)
    if (lint.length) return { ok: false, kind: 'case', stage: 'lint', problems: lint }
    await apifox.ensureCli(cliOptions())
    const endpoints = await apifox.listEndpoints(profile, cliOptions())
    // operationId → method/path through the local spec; otherwise match directly on method+path.
    let methodPath = `${resource.method} ${resource.path.replace(/\/$/, '')}`
    if (resource.operation) {
      const specIndex = await specIndexOf(projectRoot, profile)
      const operation = specIndex?.byOperationId.get(resource.operation)
      if (operation) methodPath = `${operation.method} ${operation.path.replace(/\/$/, '')}`
      else return { ok: false, kind: 'case', stage: 'lint', problems: [`operation "${resource.operation}" 不在 OpenAPI 文档里`] }
    }
    const endpoint = endpoints.byKey.get(methodPath) ?? [...endpoints.byKey.entries()].find(([key]) => key.replace(/\/$/, '') === methodPath)?.[1]
    if (!endpoint) return { ok: false, kind: 'case', stage: 'endpoint', problems: [`Apifox 项目里没有 ${methodPath} 这个接口；先同步 OpenAPI 或在 Apifox 建好接口`] }
    const categories = await apifox.listCaseCategories(profile, cliOptions())
    const category = categories.items.find((item) => item.name === resource.category) ?? categories.items.find((item) => item.name.includes(resource.category))
    if (!category) return { ok: false, kind: 'case', stage: 'category', problems: [`Apifox 里没有名为「${resource.category}」的用例分组；先在 Apifox 建分组或改用现有分组：${categories.items.map((item) => item.name).join('、') || '(空)'}`] }
    resource.apifox = { ...resource.apifox, categoryId: category.id, apiDetailId: endpoint.id }
    const built = apifox.buildCasePayload(resource, endpoint, profile)
    if (built.skipped.length) return { ok: false, kind: 'case', stage: 'lint', problems: built.skipped }
    const upserted = await apifox.upsertCase(projectRoot, resource, built.payload, profile, cliOptions())
    resource.apifox = { ...resource.apifox, caseId: upserted.caseId, apiDetailId: endpoint.id, categoryId: category.id }
    saveSingleCase(file, resource)
    return { ok: true, kind: 'case', stage: 'synced', caseId: upserted.caseId, created: upserted.created, apiDetailId: endpoint.id, categoryId: category.id, payloadFile: displayPath(projectRoot, apifox.payloadFile(projectRoot, `case-${resource.case}`)) }
  }

  /** Run a synced single-interface case. */
  async function runCase({ root, path, options = {} }) {
    const projectRoot = resolveRoot(root)
    const file = resolveResourcePath(projectRoot, path, CASE_DIR)
    let resource = loadSingleCase(file)
    const profile = readProject(projectRoot)
    if (!profile) throw new Error(`缺少 ${PROJECT_FILE}`)
    if (!resource.apifox?.caseId) {
      const synced = await syncCase({ root: projectRoot, path: file })
      if (!synced.ok) return synced
      resource = loadSingleCase(file)
    }
    try {
      const report = await apifox.runSingleCase(resource, profile, cliOptions(), projectRoot, options)
      const result = { ok: true, kind: 'case', stage: 'run', caseId: resource.apifox.caseId, ...report }
      recordHistory(projectRoot, `case-${resource.case}`, { at: new Date().toISOString(), ...result })
      return result
    } catch (error) {
      recordHistory(projectRoot, `case-${resource.case}`, { at: new Date().toISOString(), ok: false, stage: 'error', caseId: resource.apifox.caseId, problems: [String(error?.message ?? error)] })
      throw error
    }
  }

  /** The workbench payload: every local resource list in one call for the panel. */
  function workbench(root) {
    const projectRoot = resolveRoot(root)
    const projectFile = join(projectRoot, PROJECT_FILE)
    return {
      root: projectRoot,
      project: existsSync(projectFile) ? parseYaml(readFileSync(projectFile, 'utf8')) : null,
      cliAvailable: apifox.findCli() !== undefined,
      scenarios: listYamlResources(projectRoot, SCENARIO_DIR, loadScenario, lintScenario, summarizeScenario),
      suites: listYamlResources(projectRoot, SUITE_DIR, loadSuite, (suite) => lintSuite(suite, projectRoot), summarizeSuite),
      cases: listYamlResources(projectRoot, CASE_DIR, loadSingleCase, lintSingleCase, summarizeSingleCase),
      dataFiles: listDataFiles(projectRoot),
    }
  }

  /** Read-only Apifox resource listings (panel 资源 tab and the agent tool). */
  async function resources({ root, type, query }) {
    const projectRoot = resolveRoot(root)
    const profile = readProject(projectRoot)
    if (!profile?.apifox?.projectId) throw new Error(`缺少 ${PROJECT_FILE} 或 apifox.projectId`)
    const dispatch = {
      environments: () => apifox.resources.environments(profile, cliOptions()),
      variables: () => apifox.resources.globalVariables(profile, cliOptions()),
      teamVariables: () => apifox.resources.teamVariables(profile, cliOptions()),
      endpoints: () => apifox.resources.endpoints(profile, cliOptions()),
      schemas: () => apifox.resources.schemas(profile, cliOptions()),
      modules: () => apifox.resources.modules(profile, cliOptions()),
      mocks: () => apifox.resources.mocks(profile, cliOptions()),
      commonParameters: () => apifox.resources.commonParameters(profile, cliOptions()),
      responseComponents: () => apifox.resources.responseComponents(profile, cliOptions()),
      securitySchemes: () => apifox.resources.securitySchemes(profile, cliOptions()),
      databaseConnections: () => apifox.resources.databaseConnections(profile, cliOptions()),
      commonScripts: () => apifox.resources.commonScripts(profile, cliOptions()),
      runners: () => apifox.resources.runners(profile, cliOptions()),
      folders: () => apifox.resources.folders(profile, query?.folderType ?? 'test-scenario', cliOptions()),
    }
    const reader = dispatch[type]
    if (!reader) throw new Error(`未知资源类型：${type}（可用：${Object.keys(dispatch).join('、')}）`)
    const result = await reader()
    return { ok: true, type, items: result.items }
  }

  /** Cloud test reports of the project. */
  async function reports({ root, page = 1, perPage = 20 }) {
    const projectRoot = resolveRoot(root)
    const profile = readProject(projectRoot)
    if (!profile?.apifox?.projectId) throw new Error(`缺少 ${PROJECT_FILE} 或 apifox.projectId`)
    const result = await apifox.listReports(profile, { page, perPage }, cliOptions())
    return { ok: true, items: result.items, page, perPage }
  }

  /** Download one cloud report as JSON next to the local reports. */
  async function downloadReport({ root, id }) {
    const projectRoot = resolveRoot(root)
    const profile = readProject(projectRoot)
    if (!profile?.apifox?.projectId) throw new Error(`缺少 ${PROJECT_FILE} 或 apifox.projectId`)
    const output = join(projectRoot, 'api-tests', '.apifox', 'reports', `cloud-report-${id}.json`)
    await apifox.downloadReport(profile, id, output, cliOptions())
    return { ok: true, file: displayPath(projectRoot, output) }
  }

  /** Scheduled tasks of the project. */
  async function schedules({ root, page = 1, perPage = 20 }) {
    const projectRoot = resolveRoot(root)
    const profile = readProject(projectRoot)
    if (!profile?.apifox?.projectId) throw new Error(`缺少 ${PROJECT_FILE} 或 apifox.projectId`)
    const result = await apifox.listScheduledTasks(profile, { page, perPage }, cliOptions())
    return { ok: true, items: result.items }
  }

  /** Create a scheduled task; `payload` follows `apifox cli-schema get scheduled-task-create`. */
  async function createSchedule({ root, name, payload }) {
    const projectRoot = resolveRoot(root)
    const profile = readProject(projectRoot)
    if (!profile?.apifox?.projectId) throw new Error(`缺少 ${PROJECT_FILE} 或 apifox.projectId`)
    return { ok: true, result: await apifox.createScheduledTask(profile, payload, projectRoot, name, cliOptions()) }
  }

  async function updateSchedule({ root, id, name, payload }) {
    const projectRoot = resolveRoot(root)
    const profile = readProject(projectRoot)
    return { ok: true, result: await apifox.updateScheduledTask(profile, id, payload, projectRoot, name ?? id, cliOptions()) }
  }

  async function deleteSchedule({ root, id }) {
    const projectRoot = resolveRoot(root)
    const profile = readProject(projectRoot)
    return { ok: true, result: await apifox.deleteScheduledTask(profile, id, cliOptions()) }
  }

  async function runSchedule({ root, id }) {
    const projectRoot = resolveRoot(root)
    const profile = readProject(projectRoot)
    return { ok: true, result: await apifox.runScheduledTask(profile, id, cliOptions()) }
  }

  /** Export the Apifox project (or a slice) to a local file. */
  async function exportProject({ root, format = 'openapi', output }) {
    const projectRoot = resolveRoot(root)
    const profile = readProject(projectRoot)
    if (!profile?.apifox?.projectId) throw new Error(`缺少 ${PROJECT_FILE} 或 apifox.projectId`)
    const out = isAbsolute(output) ? output : join(projectRoot, output)
    const result = await apifox.exportProject(profile, { format, output: out }, cliOptions())
    return { ok: true, file: displayPath(projectRoot, out), result }
  }

  /** Update the 场景设置 part of a scenario YAML (options, priority, tags, global pre/post, dataset binding). */
  async function updateScenarioSettings({ root, path, settings }) {
    const projectRoot = resolveRoot(root)
    const file = resolveResourcePath(projectRoot, path, SCENARIO_DIR)
    const scenario = loadScenario(file)
    const merged = ScenarioSchema.parse({
      ...scenario,
      ...(settings.options !== undefined ? { options: { ...scenario.options, ...settings.options } } : {}),
      ...(settings.priority !== undefined ? { priority: settings.priority } : {}),
      ...(settings.tags !== undefined ? { tags: settings.tags } : {}),
      ...(settings.pre !== undefined ? { pre: settings.pre } : {}),
      ...(settings.post !== undefined ? { post: settings.post } : {}),
      ...(settings.dataId !== undefined ? { dataId: settings.dataId || undefined } : {}),
      ...(settings.dataFile !== undefined ? { dataFile: settings.dataFile || undefined } : {}),
    })
    const problems = lintScenario(merged)
    if (problems.length) return { ok: false, problems }
    saveScenario(file, merged)
    return { ok: true, file: displayPath(projectRoot, file), summary: summarizeScenario(merged) }
  }

  return {
    discover,
    validate,
    sync,
    run,
    syncSuite,
    runSuite,
    syncCase,
    runCase,
    workbench,
    resources,
    reports,
    downloadReport,
    schedules,
    createSchedule,
    updateSchedule,
    deleteSchedule,
    runSchedule,
    exportProject,
    updateScenarioSettings,
    history: ({ root, path, kind = 'scenario' }) => {
      const projectRoot = resolveRoot(root)
      if (kind === 'suite' || kind === 'case') {
        const file = resolveResourcePath(projectRoot, path, kind === 'suite' ? SUITE_DIR : CASE_DIR)
        const name = kind === 'suite' ? loadSuite(file).suite : loadSingleCase(file).case
        return readHistory(projectRoot, `${kind}-${name}`)
      }
      const scenario = loadScenario(resolveResourcePath(projectRoot, path, SCENARIO_DIR))
      return readHistory(projectRoot, scenario.scenario)
    },
  }
}
