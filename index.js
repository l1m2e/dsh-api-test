/**
 * dsh-api-test — Host half.
 *
 * Registers the agent tools (discover / validate / sync / run for scenarios, suites and single-interface cases,
 * browser end-to-end listing and runs, read-only resources, cloud reports and scheduled tasks), the `api-test/scenario`
 * action card kind whose buttons call the same service methods, the `api-test` and `e2e-test` skills, and the
 * side-panel HTTP API backing the Apifox-style workbench UI. Everything is owned by this plugin's context; unloading
 * removes them together.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { basename, extname, isAbsolute, join, resolve } from 'node:path'
import { z } from 'zod'
import { createService, PROJECT_FILE, resolveScenarioPath } from './lib/service.js'
import { createE2eManager } from './lib/e2e.js'
import { detectProfile } from './lib/discover.js'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { listApifoxProjects } from './lib/apifox.js'

export const name = 'api-test'

/** `actionCards` and `tools` are mounted in every Web/Desktop profile; `skills` is optional. */
export const inject = ['tools', 'actionCards']

const PLUGIN_DIR = new URL('.', import.meta.url)
const PROJECTS_FILE = new URL('./projects.json', import.meta.url)

/** Registered projects for the panel's switcher: `[{ name, root }]`, seeded from defaults.json on first read. */
function loadProjects() {
  try {
    const parsed = JSON.parse(readFileSync(PROJECTS_FILE, 'utf8'))
    if (Array.isArray(parsed?.projects)) return parsed.projects.filter((p) => typeof p?.root === 'string' && typeof p?.name === 'string')
  } catch {
    // First run: seed from the defaults.json single project so the switcher is never empty.
    try {
      const defaults = JSON.parse(readFileSync(new URL('./defaults.json', import.meta.url), 'utf8'))
      if (typeof defaults?.root === 'string') return [{ name: basename(defaults.root), root: defaults.root }]
    } catch {
      // No defaults either; the list starts empty.
    }
  }
  return []
}

function saveProjects(projects) {
  writeFileSync(PROJECTS_FILE, `${JSON.stringify({ projects }, null, 2)}\n`)
}

/** `['frontend', 'backend']` from a discover profile; drives the switcher's role pills. */
function rolesOf(profile) {
  const roles = []
  if (profile?.frontend?.root) roles.push('frontend')
  if (profile?.backend?.root) roles.push('backend')
  return roles
}

/** Upsert one registered project by root and return every entry with detected roles. */
function registerProject(root, name) {
  const projects = loadProjects()
  const existing = projects.find((p) => p.root === root)
  const entry = { name: name || existing?.name || basename(root), root }
  const next = existing ? projects.map((p) => (p.root === root ? entry : p)) : [...projects, entry]
  saveProjects(next)
  return next.map((p) => {
    let roles = []
    try {
      roles = rolesOf(detectProfile(p.root).profile)
    } catch {
      roles = []
    }
    return { ...p, roles }
  })
}

/**
 * Panel defaults: the project it opens on when a Session has not worked with one yet, and the demo app the
 * "打开演示站" button opens in DSH's internal browser (`{ "root": "...", "demoUrl": "..." }`).
 * `root` may be absolute or relative to this plugin directory (the shipped default points at `../shop-admin-demo`, i.e. the two repos cloned side by side).
 */
function defaultRoot() {
  try {
    const parsed = JSON.parse(readFileSync(new URL('./defaults.json', import.meta.url), 'utf8'))
    const root = typeof parsed?.root === 'string' ? (isAbsolute(parsed.root) ? parsed.root : resolve(fileURLToPath(new URL('.', import.meta.url)), parsed.root)) : undefined
    return root && existsSync(join(root, 'api-tests')) ? root : undefined
  } catch {
    return undefined
  }
}

const ACTION = 'api-test/scenario'

/** Card fields the skill asks the model to write in the `action-card` block. */
const detailsSchema = z.strictObject({
  scenario: z.string().min(1),
  /** Project root the scenario path is relative to; required when the Session is not opened inside the project. */
  root: z.string().min(1).optional(),
  /** Scenario YAML path relative to the project root. */
  path: z.string().min(1),
  title: z.string().min(1),
  steps: z.number().int().min(1),
  cases: z.number().int().min(0).default(0),
  sources: z.array(z.string()).default([]),
})

const PHASES = {
  SYNCED: 'synced',
  SYNC_FAILED: 'sync-failed',
  PASSED: 'passed',
  FAILED: 'failed',
  RUN_FAILED: 'run-failed',
  ANALYZE: 'analyze-requested',
}

function settled(decision) {
  return { status: 'settled', decision }
}

function refused(reason) {
  return { status: 'refused', reason }
}

function text(value) {
  return JSON.stringify(value, null, 2)
}

function jsonOutput(value) {
  return [{ type: 'text', text: text(value) }]
}

const objectSchema = { type: 'object' }

/** Default the project root to the Agent's working directory. */
function rootOf(ctx, exec) {
  const workingDirectory = ctx.get('workingDirectory')
  const session = exec?.agent?.session
  return workingDirectory && session ? workingDirectory.get(session) : (session?.header.cwd ?? process.cwd())
}

/** JSON Schema of the shared runner overrides accepted by api_test_run and the panel's run actions. */
const RUN_OPTIONS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    iterationCount: { type: 'integer', minimum: 1, description: '-n 运行次数' },
    iterationData: { type: 'string', description: '-d 数据集：云端数据集 ID 或 api-tests/data 下的本地 CSV/JSON 文件' },
    onError: { type: 'string', enum: ['ignore', 'continue', 'end'], description: '运行期失败策略覆盖' },
    delayRequest: { type: 'integer', minimum: 0, description: '请求间延时(ms)' },
    timeoutRequest: { type: 'integer', minimum: 1, description: '请求超时(ms)' },
    timeoutScript: { type: 'integer', minimum: 1, description: '脚本超时(ms)' },
    envVars: { type: 'object', additionalProperties: { type: 'string' }, description: '环境变量覆盖 {k=v}' },
    globalVars: { type: 'object', additionalProperties: { type: 'string' }, description: '全局变量覆盖 {k=v}' },
    variablesFile: { type: 'string', description: '变量文件路径' },
    reporters: { type: 'array', items: { type: 'string', enum: ['html', 'junit'] }, description: '额外报告格式(json/cli 始终生成)' },
    uploadReport: { type: 'boolean', description: '报告总览回传云端' },
    carryRuntimeVariables: { type: 'boolean', description: '套件/目录串行运行时跨场景传递运行时变量' },
    databaseConnection: { type: 'string', description: '数据库连接配置文件路径(URL 取数时必填)' },
    ignoreRedirects: { type: 'boolean' },
    insecure: { type: 'boolean', description: '忽略 TLS 校验' },
    environmentId: { type: 'string', description: '覆盖项目画像里的环境 ID' },
  },
}

/** The demo app URL from `defaults.json`, for the panel's open-in-browser button. */
function defaultDemoUrl() {
  try {
    const parsed = JSON.parse(readFileSync(new URL('./defaults.json', import.meta.url), 'utf8'))
    return typeof parsed?.demoUrl === 'string' && /^https?:\/\//.test(parsed.demoUrl) ? parsed.demoUrl : undefined
  } catch {
    return undefined
  }
}

/**
 * The two skills this plugin serves, loaded from `skills/<file>` on demand. `api-test` covers HTTP-level scenarios,
 * suites and cases synced to Apifox; `e2e-test` covers browser journeys run as Playwright specs. Each description
 * names the other skill so the model picks the level the user means.
 */
const SKILLS = [
  {
    name: 'api-test',
    file: 'api-test.md',
    description:
      '场景测试：创建 Apifox 接口测试场景（api-test）。Generate API test scenarios from a codebase: read the OpenAPI document, the generated API layer (Kubb/Orval) and its call sites, ' +
      'the router and backend validation, then write scenario YAML under api-tests/scenarios and offer an action card to sync and run it in Apifox. ' +
      'Also covers test suites, single-interface cases, data-driven runs, scenario settings and read-only browsing of Apifox resources. ' +
      'Use when the user asks to test, cover or generate cases for an interface, an API or a business flow at the HTTP level (接口测试 / 接口场景); ' +
      'for browser-driven page journeys use the e2e-test skill instead.',
  },
  {
    name: 'e2e-test',
    file: 'e2e-test.md',
    description:
      '端到端测试：创建浏览器页面流程测试（e2e-test）。Generate browser end-to-end tests from a codebase: read the router and page components, write a Playwright spec with @guide annotations ' +
      'under api-tests/e2e/, run it with api_test_e2e in the bundled headless Chrome and report per-test results with screenshots and videos. ' +
      'Use when the user asks to test, walk through or automate a page, a UI flow or a user journey in a real browser (端到端 / E2E / UI 测试 / 页面走查 / Playwright); ' +
      'for HTTP-level API scenarios use the api-test skill instead.',
  },
]

/**
 * Register tools, the card kind and the skills.
 * @param ctx - plugin context providing `tools` and `actionCards`.
 */
export function apply(ctx) {
  const service = createService()
  const e2eManager = createE2eManager()
  const rootFor = (exec) => rootOf(ctx, exec)
  /** Last project root each Session worked with, so card buttons and the panel find it without the Session cwd. */
  const lastRoots = new Map()
  const rememberRoot = (exec, root) => {
    if (exec?.agent?.id && root) lastRoots.set(exec.agent.id, root)
  }

  ctx.tools.register({
    name: 'api_test_discover',
    description:
      'Scan a project for its OpenAPI document, generated API layer (Kubb/Orval/openapi-typescript), router and backend; ' +
      'write api-tests/project.yaml when missing; return every OpenAPI operation with its generated function file and call sites. ' +
      'Run it first in a project; read `notes` for missing conditions before generating scenarios.',
    parameters: {
      type: 'object',
      properties: { root: { type: 'string', description: 'Project root directory. Defaults to the working directory.' } },
      additionalProperties: false,
    },
    output: { schema: objectSchema, render: (_args, value) => jsonOutput(value) },
    async execute(args, exec) {
      try {
        const root = args.root ?? rootOf(ctx, exec)
        rememberRoot(exec, root)
        return await service.discover({ root })
      } catch (error) {
        return { error: String(error?.message ?? error) }
      }
    },
  })

  ctx.tools.register({
    name: 'api_test_validate',
    description:
      'Validate one local test resource YAML under api-tests/: kind=scenario (default) checks steps, processors, control flow, ' +
      'provenance and OpenAPI cross-references; kind=suite checks suite items; kind=case checks a single-interface case. ' +
      'Run it after writing or editing a file and fix every problem before syncing.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'YAML path, absolute or relative to the project root.' },
        kind: { type: 'string', enum: ['scenario', 'suite', 'case'], description: 'Resource kind; default scenario.' },
        root: { type: 'string' },
      },
      required: ['path'],
      additionalProperties: false,
    },
    output: { schema: objectSchema, render: (_args, value) => jsonOutput(value) },
    async execute(args, exec) {
      try {
        const root = args.root ?? rootOf(ctx, exec)
        rememberRoot(exec, root)
        return await service.validate({ root, path: args.path, kind: args.kind ?? 'scenario' })
      } catch (error) {
        return { ok: false, problems: [String(error?.message ?? error)] }
      }
    },
  })

  ctx.tools.register({
    name: 'api_test_sync',
    description:
      'Sync a local test resource into the Apifox project through the Apifox CLI: kind=scenario (default) builds the full ' +
      'scenario payload (steps, control flow, processors, 场景设置), validates it with the CLI schema, creates/updates it and ' +
      'stores the ids back into the YAML; kind=suite syncs its scenarios first then the suite; kind=case syncs a single-interface ' +
      'test case (endpoint + category resolved). Requires apifox-cli and APIFOX_CLI_ACCESS_TOKEN.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        kind: { type: 'string', enum: ['scenario', 'suite', 'case'], description: 'Resource kind; default scenario.' },
        root: { type: 'string' },
      },
      required: ['path'],
      additionalProperties: false,
    },
    output: { schema: objectSchema, render: (_args, value) => jsonOutput(value) },
    async execute(args, exec) {
      try {
        const root = args.root ?? rootOf(ctx, exec)
        rememberRoot(exec, root)
        const kind = args.kind ?? 'scenario'
        const call = kind === 'suite' ? service.syncSuite : kind === 'case' ? service.syncCase : service.sync
        return await call({ root, path: args.path })
      } catch (error) {
        return { ok: false, kind: args.kind ?? 'scenario', stage: 'error', problems: [String(error?.message ?? error)] }
      }
    },
  })

  ctx.tools.register({
    name: 'api_test_run',
    description:
      'Run a synced or syncable resource through Apifox: kind=scenario (default), kind=suite, kind=case. Accepts runner ' +
      'overrides (iterations, dataset, variable overrides, reporters, upload-report). Runs real HTTP calls against the ' +
      'configured environment, so ask before running scenarios with side effects.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        kind: { type: 'string', enum: ['scenario', 'suite', 'case'], description: 'Resource kind; default scenario.' },
        options: RUN_OPTIONS_SCHEMA,
        root: { type: 'string' },
      },
      required: ['path'],
      additionalProperties: false,
    },
    output: { schema: objectSchema, render: (_args, value) => jsonOutput(value) },
    async execute(args, exec) {
      try {
        const root = args.root ?? rootOf(ctx, exec)
        rememberRoot(exec, root)
        const kind = args.kind ?? 'scenario'
        const call = kind === 'suite' ? service.runSuite : kind === 'case' ? service.runCase : service.run
        return await call({ root, path: args.path, options: args.options ?? {} })
      } catch (error) {
        return { ok: false, kind: args.kind ?? 'scenario', stage: 'error', problems: [String(error?.message ?? error)] }
      }
    },
  })

  ctx.tools.register({
    name: 'api_test_e2e',
    description:
      'Browser end-to-end tests of a project: the Playwright spec files under api-tests/e2e/. action=list (default) returns the spec files ' +
      'with their @guide annotations (title, description, prerequisites, one note per test) and creates the config when missing; ' +
      'action=run runs one spec file (path) or all of them headless in the bundled Playwright with system Chrome and returns per-test ' +
      'status, duration, error and screenshot/video attachments. The frontend must be reachable at the baseURL of ' +
      'api-tests/e2e/playwright.config.mjs. Ask before running journeys with side effects.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'run'], description: 'Default list.' },
        path: { type: 'string', description: 'Spec file under api-tests/e2e/, absolute or relative to the project root; run only. Omit to run every spec.' },
        root: { type: 'string' },
      },
      additionalProperties: false,
    },
    output: { schema: objectSchema, render: (_args, value) => jsonOutput(value) },
    async execute(args, exec) {
      try {
        const root = args.root ?? rootOf(ctx, exec)
        rememberRoot(exec, root)
        if (args.action === 'run') return await e2eManager.run({ root, path: args.path })
        return e2eManager.list({ root })
      } catch (error) {
        return { ok: false, problems: [String(error?.message ?? error)] }
      }
    },
  })

  ctx.tools.register({
    name: 'api_test_resources',
    description:
      'Read-only browse of the connected Apifox project: environments, variables (global/team), endpoints, data models ' +
      '(schemas), modules, folders (folderType), mock expectations, common parameters, response components, security schemes, ' +
      'database connections, common scripts, runners. Returns [{id, name}]. To change a resource, propose the change and let ' +
      'the user confirm in Apifox or ask for a CLI command.',
    parameters: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          enum: ['environments', 'variables', 'teamVariables', 'endpoints', 'schemas', 'modules', 'mocks', 'commonParameters', 'responseComponents', 'securitySchemes', 'databaseConnections', 'commonScripts', 'runners', 'folders'],
        },
        folderType: { type: 'string', enum: ['endpoint', 'schema', 'test-scenario', 'response-component', 'security-scheme', 'test-suite', 'test-data'], description: 'Only for type=folders.' },
        root: { type: 'string' },
      },
      required: ['type'],
      additionalProperties: false,
    },
    output: { schema: objectSchema, render: (_args, value) => jsonOutput(value) },
    async execute(args, exec) {
      try {
        const root = args.root ?? rootOf(ctx, exec)
        rememberRoot(exec, root)
        return await service.resources({ root, type: args.type, query: { folderType: args.folderType } })
      } catch (error) {
        return { ok: false, problems: [String(error?.message ?? error)] }
      }
    },
  })

  ctx.tools.register({
    name: 'api_test_report',
    description:
      'List or download the Apifox project cloud test reports: action=list (paged) returns report metadata; action=download ' +
      'writes one report as JSON to api-tests/.apifox/reports/cloud-report-<id>.json. Local run results live in the same ' +
      'directory (see api_test_run output and the panel 测试报告 tab).',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'download'], description: 'Default list.' },
        id: { type: 'string', description: 'Report id; required for download.' },
        page: { type: 'integer', minimum: 1 },
        perPage: { type: 'integer', minimum: 1, maximum: 100 },
        root: { type: 'string' },
      },
      additionalProperties: false,
    },
    output: { schema: objectSchema, render: (_args, value) => jsonOutput(value) },
    async execute(args, exec) {
      try {
        const root = args.root ?? rootOf(ctx, exec)
        rememberRoot(exec, root)
        if (args.action === 'download') {
          if (!args.id) return { ok: false, problems: ['download 需要 id'] }
          return await service.downloadReport({ root, id: args.id })
        }
        return await service.reports({ root, page: args.page ?? 1, perPage: args.perPage ?? 20 })
      } catch (error) {
        return { ok: false, problems: [String(error?.message ?? error)] }
      }
    },
  })

  ctx.tools.register({
    name: 'api_test_schedule',
    description:
      'Manage the project scheduled tests (定时测试): list, run (manual trigger), create/update (payload must follow ' +
      '`apifox cli-schema get scheduled-task-create` — name, cronExpression, runOn, runnerId + entityId of a synced test ' +
      'suite), delete. Creating requires a self-hosted runner; list runners with api_test_resources type=runners.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'create', 'update', 'delete', 'run'], description: 'Default list.' },
        id: { type: 'string', description: 'Scheduled task id (update/delete/run).' },
        name: { type: 'string', description: 'Task name for create/update (payload file naming).' },
        payload: { type: 'object', description: 'scheduled-task-create/update payload for create/update.' },
        page: { type: 'integer', minimum: 1 },
        root: { type: 'string' },
      },
      additionalProperties: false,
    },
    output: { schema: objectSchema, render: (_args, value) => jsonOutput(value) },
    async execute(args, exec) {
      try {
        const root = args.root ?? rootOf(ctx, exec)
        rememberRoot(exec, root)
        const action = args.action ?? 'list'
        if (action === 'create') {
          if (!args.payload || !args.name) return { ok: false, problems: ['create 需要 name 与 payload'] }
          return await service.createSchedule({ root, name: args.name, payload: args.payload })
        }
        if (action === 'update') {
          if (!args.id || !args.payload) return { ok: false, problems: ['update 需要 id 与 payload'] }
          return await service.updateSchedule({ root, id: args.id, name: args.name, payload: args.payload })
        }
        if (action === 'delete') {
          if (!args.id) return { ok: false, problems: ['delete 需要 id'] }
          return await service.deleteSchedule({ root, id: args.id })
        }
        if (action === 'run') {
          if (!args.id) return { ok: false, problems: ['run 需要 id'] }
          return await service.runSchedule({ root, id: args.id })
        }
        return await service.schedules({ root, page: args.page ?? 1 })
      } catch (error) {
        return { ok: false, problems: [String(error?.message ?? error)] }
      }
    },
  })

  // Mint the local Web GUI login link: the Agent-side equivalent of 设置 → 远程连接's copy button.
  // Used by the bundled Playwright E2E bootstrap (tests/e2e/auth.mjs) to connect a test browser.
  ctx.tools.register({
    name: 'api_test_connect_link',
    description: 'Mint the local Web GUI login link (http://127.0.0.1:<port>/?token=…): open it in any browser on this machine to connect it to this Host. Same as copying the link from 设置 → 远程连接.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: { schema: objectSchema, render: (_args, value) => jsonOutput(value) },
    async execute() {
      const connection = ctx.get('connection')
      const peer = connection?.browserPeer
      if (!peer) return { error: 'connection.browserPeer 不可用' }
      const gateway = ctx.get('typertGateway')
      if (!gateway) return { error: 'typertGateway 不可用' }
      const link = await gateway.invoke({ namespace: 'remoteConnection', method: 'loginUrl', args: {}, peer })
      return { url: link }
    },
  })

  ctx.actionCards.register({
    action: ACTION,
    details: detailsSchema,
    verbs: { sync: { writes: true }, run: { writes: true }, analyze: {} },
    openPhases: [PHASES.SYNC_FAILED, PHASES.FAILED, PHASES.RUN_FAILED, PHASES.SYNCED, PHASES.ANALYZE],
    statusGuidance:
      'API test cards: synced means the scenario is in Apifox and can run; sync-failed names the stage and problems; ' +
      'passed means every step met its assertions in the last run; failed lists the failed steps in data.steps and the user may ask ' +
      'you to analyze them; run-failed means Apifox could not run the scenario (CLI, token or environment), not an assertion failure; ' +
      'dismissed means the user dropped it, so do not offer it again in this conversation.',
    statusFields: ['scenarioId', 'passed', 'failed', 'stage', 'steps', 'problems'],
    act: async (agent, proposal, verb) => {
      const cards = ctx.actionCards
      const root = proposal.details.root ?? lastRoots.get(agent.id) ?? rootOf(ctx, { agent })
      lastRoots.set(agent.id, root)
      const record = (phase, data = {}) => {
        const fields = Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined))
        const decision = { cardId: proposal.cardId, action: ACTION, phase, ...(Object.keys(fields).length ? { data: fields } : {}) }
        cards.record(agent, decision)
        return settled(decision)
      }
      if (verb === 'sync') {
        try {
          const result = await service.sync({ root, path: proposal.details.path })
          if (!result.ok) return record(PHASES.SYNC_FAILED, { stage: result.stage, problems: result.problems ?? result.validation })
          return record(PHASES.SYNCED, { scenarioId: result.scenarioId, steps: result.steps })
        } catch (error) {
          return record(PHASES.SYNC_FAILED, { stage: 'error', problems: [String(error?.message ?? error)] })
        }
      }
      if (verb === 'run') {
        let result
        try {
          result = await service.run({ root, path: proposal.details.path })
        } catch (error) {
          return record(PHASES.RUN_FAILED, { stage: 'error', problems: [String(error?.message ?? error)] })
        }
        if (!result.ok) return record(result.stage === 'run' ? PHASES.RUN_FAILED : PHASES.SYNC_FAILED, { stage: result.stage, problems: result.problems ?? result.validation })
        const phase = result.failed === 0 ? PHASES.PASSED : PHASES.FAILED
        return record(phase, { scenarioId: result.scenarioId, passed: result.passed, failed: result.failed, steps: result.steps })
      }
      if (verb === 'analyze') {
        try {
          const scenario = (await service.validate({ root, path: proposal.details.path })).summary
          agent.followup({
            content: [{ type: 'text', text: `请分析接口测试场景「${proposal.details.title}」的失败步骤。场景文件：${proposal.details.path}；场景摘要：${text(scenario)}。先读取 api-tests/.apifox 下的运行载荷与结果，再对照源码给出原因和修复建议。` }],
            source: { kind: 'api-test' },
          })
          return record(PHASES.ANALYZE)
        } catch (error) {
          return refused(String(error?.message ?? error))
        }
      }
      return refused('unknown')
    },
  })

  ctx.inject(['skills'], (scope) => {
    // One provider owns both packaged skills, independently of card recommendations.
    // registerProvider binds its lifetime to this injected scope, including unload.
    scope.skills.registerProvider(() => ({
      name: 'dsh-api-test',
      async list({ signal } = {}) {
        signal?.throwIfAborted()
        return SKILLS.map((skill) => ({
          name: skill.name,
          description: skill.description,
          invocation: { modelInvocable: true, userInvocable: true },
          provider: 'dsh-api-test',
          source: 'bundled',
          rank: 600,
          locator: skill.file,
          path: fileURLToPath(new URL(`./skills/${skill.file}`, import.meta.url)),
          resourceBase: { kind: 'directory', path: fileURLToPath(new URL('./skills/', import.meta.url)) },
        }))
      },
      async get(listed, { signal } = {}) {
        signal?.throwIfAborted()
        const skill = SKILLS.find((entry) => entry.name === listed.name && entry.file === listed.locator)
        if (!skill) return undefined
        const content = readFileSync(new URL(`./skills/${skill.file}`, import.meta.url), 'utf8')
        const { rank: _rank, locator: _locator, ...entry } = listed
        return { ...entry, content }
      },
    }))
  })

  // Side panel data channel: same-origin prefix route, authenticated like every shipped plugin route.
  ctx.inject(['webServer'], (scope) => {
    const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })
    const sessionRoot = (sessionId) => {
      const agent = typeof sessionId === 'string' && sessionId ? ctx.get('agents')?.get(sessionId) : undefined
      return agent ? rootFor({ agent }) : undefined
    }
    /** The first candidate directory that actually holds `api-tests/`; explicit choices win, stale ones fall through. */
    const resolveRoot = (explicit, sessionId) => {
      const candidates = [explicit, typeof sessionId === 'string' ? lastRoots.get(sessionId) : undefined, defaultRoot(), sessionRoot(sessionId)]
      const valid = candidates.find((candidate) => typeof candidate === 'string' && candidate.length > 0 && existsSync(join(candidate, 'api-tests')))
      return valid ?? explicit ?? sessionRoot(sessionId)
    }
    /** The panel's API as a fetch-style handler; the route below adapts Node's req/res to and from it. */
    const handle = async (request) => {
        try {
          const url = new URL(request.url ?? '/', 'http://dsh-api-test.local')
          const queryRoot = url.searchParams.get('root') ?? undefined
          const querySession = url.searchParams.get('sessionId') ?? undefined
          const root = resolveRoot(queryRoot, querySession)
          if (url.pathname === '/dsh-api-test/projects') {
            return json({ ok: true, projects: loadProjects().map((p) => {
              let roles = []
              let apifoxId = null
              try {
                roles = rolesOf(detectProfile(p.root).profile)
                const projectFile = join(p.root, PROJECT_FILE)
                if (existsSync(projectFile)) apifoxId = parseYaml(readFileSync(projectFile, 'utf8'))?.apifox?.projectId ?? null
              } catch {
                roles = []
              }
              return { ...p, roles, apifox: apifoxId }
            }), defaultRoot: defaultRoot() ?? null })
          }
          if (url.pathname === '/dsh-api-test/workbench') {
            if (!root) return json({ ok: false, problems: ['无法确定项目根目录：请先选择会话或传入 root'] }, 400)
            return json({ ok: true, ...service.workbench(root) })
          }
          if (url.pathname === '/dsh-api-test/history') {
            if (!root) return json({ ok: false, problems: ['无法确定项目根目录'] }, 400)
            if (!url.searchParams.get('path')) return json({ ok: false, problems: ['缺少 path'] }, 400)
            return json({ ok: true, history: service.history({ root, path: url.searchParams.get('path'), kind: url.searchParams.get('kind') ?? 'scenario' }) })
          }
          if (url.pathname === '/dsh-api-test/reports') {
            if (!root) return json({ ok: false, problems: ['无法确定项目根目录'] }, 400)
            return json(await service.reports({ root, page: Number(url.searchParams.get('page') ?? 1), perPage: Number(url.searchParams.get('perPage') ?? 20) }))
          }
          if (url.pathname === '/dsh-api-test/resources') {
            if (!root) return json({ ok: false, problems: ['无法确定项目根目录'] }, 400)
            const type = url.searchParams.get('type')
            if (!type) return json({ ok: false, problems: ['缺少 type'] }, 400)
            return json(await service.resources({ root, type, query: { folderType: url.searchParams.get('folderType') ?? undefined } }))
          }
          if (url.pathname === '/dsh-api-test/schedules') {
            if (!root) return json({ ok: false, problems: ['无法确定项目根目录'] }, 400)
            return json(await service.schedules({ root, page: Number(url.searchParams.get('page') ?? 1) }))
          }
          if (url.pathname === '/dsh-api-test/e2e') {
            if (!root) return json({ ok: false, problems: ['无法确定项目根目录'] }, 400)
            return json(e2eManager.list({ root }))
          }
          if (url.pathname === '/dsh-api-test/e2e/file') {
            if (!root) return json({ ok: false, problems: ['无法确定项目根目录'] }, 400)
            const path = url.searchParams.get('path')
            if (!path) return json({ ok: false, problems: ['缺少 path'] }, 400)
            try {
              return json(e2eManager.read({ root, path }))
            } catch (error) {
              return json({ ok: false, problems: [String(error?.message ?? error)] }, 400)
            }
          }
          if (url.pathname === '/dsh-api-test/attachment') {
            // 面板里回放 E2E 视频与失败截图：只允许项目 api-tests/ 目录下的文件。
            if (!root) return json({ ok: false, problems: ['无法确定项目根目录'] }, 400)
            const requested = url.searchParams.get('path')
            if (!requested) return json({ ok: false, problems: ['缺少 path'] }, 400)
            const allowed = resolve(join(root, 'api-tests'))
            const target = resolve(isAbsolute(requested) ? requested : join(root, requested))
            if (!target.startsWith(allowed)) return json({ ok: false, problems: ['路径必须在 api-tests/ 下'] }, 403)
            if (!existsSync(target)) return json({ ok: false, problems: ['文件不存在'] }, 404)
            const types = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webm': 'video/webm', '.mp4': 'video/mp4' }
            const type = types[extname(target).toLowerCase()]
            if (!type) return json({ ok: false, problems: ['不支持的附件类型'] }, 415)
            return new Response(readFileSync(target), { headers: { 'content-type': type, 'cache-control': 'no-store' } })
          }
          if (url.pathname === '/dsh-api-test/action' && request.method === 'POST') {
            const body = await request.json()
            const actionRoot = resolveRoot(body.root, body.sessionId)
            const unscoped = ['addProject', 'removeProject', 'listApifoxProjects']
            const projectScoped = !unscoped.includes(body.action)
            if (projectScoped && !actionRoot) return json({ ok: false, problems: ['无法确定项目根目录'] }, 400)
            if (projectScoped && typeof body.sessionId === 'string' && body.sessionId) lastRoots.set(body.sessionId, actionRoot)
            if (body.action === 'addProject') {
              // The typed root must not go through resolveRoot: a directory without api-tests/ yet would be
              // hijacked to a candidate that has one (defaults/session cwd), so a new project could never register.
              const target = typeof body.root === 'string' && body.root.trim().length > 0 ? body.root.trim() : actionRoot
              if (!target || !existsSync(target) || (!existsSync(join(target, '.git')) && !existsSync(join(target, 'package.json')))) {
                return json({ ok: false, problems: ['目录不存在，或不是项目根目录（缺少 .git 或 package.json）'] }, 400)
              }
              const discovered = await service.discover({ root: target })
              const projects = registerProject(target, typeof body.name === 'string' && body.name.trim() ? body.name.trim() : undefined)
              return json({ ok: true, projects, notes: discovered.notes, ...service.workbench(target) })
            }
            if (body.action === 'removeProject') {
              const projects = loadProjects().filter((p) => p.root !== body.root)
              saveProjects(projects)
              return json({ ok: true, projects })
            }
            if (body.action === 'listApifoxProjects') {
              return json({ ok: true, apifoxProjects: await listApifoxProjects({ token: process.env.APIFOX_CLI_ACCESS_TOKEN }) })
            }
            if (body.action === 'connectApifox') {
              const projectFile = join(actionRoot, PROJECT_FILE)
              if (!existsSync(projectFile)) return json({ ok: false, problems: [`缺少 ${PROJECT_FILE}：先运行 api_test_discover`] }, 400)
              if (!/^\d+$/.test(String(body.projectId ?? ''))) return json({ ok: false, problems: ['projectId 必须是数字'] }, 400)
              const profile = parseYaml(readFileSync(projectFile, 'utf8'))
              profile.apifox = { ...profile.apifox, projectId: String(body.projectId), importedSpec: undefined }
              writeFileSync(projectFile, stringifyYaml(profile))
              return json({ ok: true, projectId: String(body.projectId) })
            }
            if (body.action === 'e2eRun') {
              return json(await e2eManager.run({
                root: actionRoot,
                path: typeof body.path === 'string' && body.path ? body.path : undefined,
                headed: body.headed === true,
              }))
            }
            if (body.action === 'e2eRead') {
              try {
                return json(e2eManager.read({ root: actionRoot, path: body.path }))
              } catch (error) {
                return json({ ok: false, problems: [String(error?.message ?? error)] }, 400)
              }
            }
            if (body.action === 'e2eSave') {
              try {
                return json(e2eManager.save({ root: actionRoot, path: body.path, source: String(body.source ?? '') }))
              } catch (error) {
                return json({ ok: false, problems: [String(error?.message ?? error)] }, 400)
              }
            }
            // Without a path, a project with exactly one scenario targets it; otherwise the caller must name one.
            const target = body.path ?? (() => {
              const only = service.workbench(actionRoot).scenarios
              return only.length === 1 ? only[0].path : undefined
            })()
            // Only these act on one resource file; exportProject / reportDownload / scheduleRun scope to the
            // whole project and must not be gated behind a path (multi-scenario projects have no single target).
            const needsPath = ['sync', 'run', 'suiteSync', 'suiteRun', 'caseSync', 'caseRun', 'scenarioSettings', 'analyze']
            if (needsPath.includes(body.action) && !target) return json({ ok: false, problems: ['缺少 path（资源文件路径）'] }, 400)
            if (body.action === 'discover') {
              const discovered = await service.discover({ root: actionRoot })
              return json({ ok: true, ...service.workbench(actionRoot), notes: discovered.notes })
            }
            if (body.action === 'sync') return json(await service.sync({ root: actionRoot, path: target }))
            if (body.action === 'run') return json(await service.run({ root: actionRoot, path: target, options: body.options ?? {} }))
            if (body.action === 'suiteSync') return json(await service.syncSuite({ root: actionRoot, path: target }))
            if (body.action === 'suiteRun') return json(await service.runSuite({ root: actionRoot, path: target, options: body.options ?? {} }))
            if (body.action === 'caseSync') return json(await service.syncCase({ root: actionRoot, path: target }))
            if (body.action === 'caseRun') return json(await service.runCase({ root: actionRoot, path: target, options: body.options ?? {} }))
            if (body.action === 'scenarioSettings') {
              return json(await service.updateScenarioSettings({ root: actionRoot, path: target, settings: body.settings ?? {} }))
            }
            if (body.action === 'reportDownload') {
              if (!/^\d+$/.test(String(body.id ?? ''))) return json({ ok: false, problems: ['reportDownload 需要数字 id'] }, 400)
              return json(await service.downloadReport({ root: actionRoot, id: String(body.id) }))
            }
            if (body.action === 'scheduleRun') {
              if (!/^\d+$/.test(String(body.id ?? ''))) return json({ ok: false, problems: ['scheduleRun 需要数字 id'] }, 400)
              return json(await service.runSchedule({ root: actionRoot, id: String(body.id) }))
            }
            if (body.action === 'exportProject') {
              const format = ['openapi', 'markdown', 'html', 'postman', 'apifox'].includes(body.format) ? body.format : 'openapi'
              const stamp = new Date().toISOString().replaceAll(/[:.]/g, '-').slice(0, 19)
              const output = join('api-tests', '.apifox', 'exports', `apifox-${format}-${stamp}`)
              return json(await service.exportProject({ root: actionRoot, format, output }))
            }
            if (body.action === 'analyze') {
              const agent = typeof body.sessionId === 'string' ? ctx.get('agents')?.get(body.sessionId) : undefined
              if (!agent) return json({ ok: false, problems: ['会话不在活动状态，无法唤起 Agent'] }, 400)
              const summary = (await service.validate({ root: actionRoot, path: target })).summary
              agent.followup({
                content: [{ type: 'text', text: `请分析接口测试场景「${summary.title}」的失败步骤。场景文件：${target}；摘要：${text(summary)}。先读取 api-tests/.apifox 下的载荷与结果，再对照源码给出原因和修复建议。` }],
                source: { kind: 'api-test' },
              })
              return json({ ok: true, stage: 'analyze-requested' })
            }
            return json({ ok: false, problems: [`未知操作：${body.action}`] }, 400)
          }
          return json({ ok: false, problems: [`没有这个接口：${request.method} ${url.pathname}`] }, 404)
        } catch (error) {
          return json({ ok: false, stage: 'error', problems: [String(error?.message ?? error)] }, 500)
        }
    }
    // A resource route answers GET/HEAD only; the panel also POSTs actions, so this is a handler route.
    scope.effect(() => scope.webServer.register({
      kind: 'prefix',
      path: '/dsh-api-test',
      auth: 'required',
      handler: async (req, res) => {
        try {
          const chunks = []
          for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)))
          const raw = Buffer.concat(chunks).toString('utf8')
          const headers = new Headers()
          for (const [name, value] of Object.entries(req.headers)) {
            if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : String(value))
          }
          const method = String(req.method ?? 'GET').toUpperCase()
          const request = new Request(`http://dsh-api-test.local${req.url ?? '/'}`, {
            method,
            headers,
            ...(method === 'GET' || method === 'HEAD' ? {} : { body: raw }),
          })
          const response = await handle(request)
          res.writeHead(response.status, Object.fromEntries(response.headers))
          res.end(Buffer.from(await response.arrayBuffer()))
        } catch (error) {
          if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
          res.end(JSON.stringify({ ok: false, stage: 'error', problems: [String(error?.message ?? error)] }))
        }
      },
    }), 'api-test: panel route')
  })
}

export { PROJECT_FILE, resolveScenarioPath }
