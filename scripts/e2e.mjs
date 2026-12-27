// 端到端测试：真实路由 handler + 真实 demo 项目 + 真实 Apifox 运行。
// 覆盖全部 GET 路由与全部 action（含负路径）；导出/报告下载产物在用例内清理；
// connectApifox 写回同一 projectId（零副作用）；schedules 只读列表 + 存在时的真实触发。
// Usage: node scripts/e2e.mjs
import { apply } from '../index.js'
import { rmSync, existsSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const DEMO = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'shop-admin-demo')
const root = DEMO
const sessionId = 'e2e'
const tools = new Map()
const kinds = new Map()
const routes = []
const ctx = {
  tools: { register: (tool) => { tools.set(tool.name, tool); return () => tools.delete(tool.name) } },
  actionCards: { register: (kind) => { kinds.set(kind.action, kind); return () => kinds.delete(kind.action) }, record: () => {}, skillProvider: (candidate) => ({ name: candidate.name }) },
  inject: (deps, callback) => {
    if (deps.includes('skills')) return callback({ skills: { registerProvider: () => () => {} }, effect: (fn) => fn() })
    if (!deps.includes('webServer')) return
    const webServer = { register: (route) => { routes.push(route); return () => {} } }
    callback({ webServer, effect: (fn) => fn() })
  },
  get: () => undefined,
}
apply(ctx)

const route = routes.find((item) => item.path === '/dsh-api-test')
const invoke = async (request) => {
  const raw = request.method === 'GET' || request.method === 'HEAD' ? '' : await request.text()
  const req = {
    method: request.method,
    url: new URL(request.url).pathname + new URL(request.url).search,
    headers: Object.fromEntries(request.headers),
    async *[Symbol.asyncIterator]() { if (raw.length) yield Buffer.from(raw) },
  }
  const res = { status: 200, headers: {}, headersSent: false, chunks: [], writeHead(status, headers) { this.status = status; this.headers = headers; this.headersSent = true }, end(body) { this.chunks.push(Buffer.from(body ?? '')) } }
  await route.handler(req, res)
  const text = Buffer.concat(res.chunks).toString('utf8')
  return { status: res.status, json: async () => JSON.parse(text), text }
}
const get = (path) => invoke(new Request(`http://local${path}`))
const post = (body) => invoke(new Request('http://local/dsh-api-test/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))

const results = []
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`) }
const trim = (value) => JSON.stringify(value ?? null).slice(0, 220)

// ===== A. GET 路由 =====
const projects = await (await get('/dsh-api-test/projects')).json()
const shopAdmin = (projects.projects ?? []).find((p) => p.root === root)
check('GET projects: 列出 shop-admin 且带角色与 Apifox 编号', projects.ok === true && Boolean(shopAdmin) && (shopAdmin.roles ?? []).includes('frontend') && String(shopAdmin.apifox) === '9159398', trim(shopAdmin))

const workbench = await (await get(`/dsh-api-test/workbench?sessionId=${sessionId}`)).json()
check('GET workbench: 场景/套件/用例/数据齐全且 CLI 可用', workbench.ok === true && workbench.scenarios.length >= 6 && workbench.suites.length >= 1 && workbench.cases.length >= 1 && workbench.dataFiles.length >= 1 && workbench.cliAvailable === true, trim({ s: workbench.scenarios.length, su: workbench.suites.length, c: workbench.cases.length, d: workbench.dataFiles.length, cli: workbench.cliAvailable }))
const scenarioPath = 'api-tests/scenarios/order-ship-flow.yaml'
const suitePath = workbench.suites[0]?.path
const casePath = workbench.cases[0]?.path

const historyScenario = await (await get(`/dsh-api-test/history?sessionId=${sessionId}&path=${encodeURIComponent(scenarioPath)}`)).json()
check('GET history(scenario): 真实历史≥1 条', historyScenario.ok === true && historyScenario.history.length >= 1, `${historyScenario.history?.length} 条`)

const badHistory = await get(`/dsh-api-test/history?sessionId=${sessionId}`)
check('GET history 缺 path → 400', badHistory.status === 400)

const resources = await (await get(`/dsh-api-test/resources?sessionId=${sessionId}&type=environments`)).json()
check('GET resources(environments): Apifox 环境列表', resources.ok === true && Array.isArray(resources.items), `${resources.items?.length} 个环境`)
const badResources = await get(`/dsh-api-test/resources?sessionId=${sessionId}`)
check('GET resources 缺 type → 400', badResources.status === 400)

const schedules = await (await get(`/dsh-api-test/schedules?sessionId=${sessionId}`)).json()
check('GET schedules: 定时任务列表', schedules.ok === true && Array.isArray(schedules.items), `${schedules.items?.length} 个`)

// ===== B. POST actions =====
const discovered = await (await post({ action: 'discover', sessionId, root })).json()
check('action discover: 全量发现', discovered.ok === true && Array.isArray(discovered.notes) && discovered.scenarios.length >= 1, trim(discovered.notes?.slice(0, 2)))

const synced = await (await post({ action: 'sync', sessionId, root, path: scenarioPath })).json()
check('action sync: 同步场景到 Apifox', synced.ok === true && Boolean(synced.scenarioId), `scenarioId=${synced.scenarioId}`)

const run = await (await post({ action: 'run', sessionId, root, path: scenarioPath })).json()
check('action run: 真实运行场景（HTTP 步骤带状态码）', run.ok === true && Array.isArray(run.steps) && run.steps.length >= 1 && run.steps.every((step) => step.code !== undefined), `passed=${run.passed} failed=${run.failed} time=${run.totalTimeMs}ms`)

const suiteSynced = await (await post({ action: 'suiteSync', sessionId, root, path: suitePath })).json()
check('action suiteSync: 同步套件', suiteSynced.ok === true, trim(suiteSynced).slice(0, 120))

const suiteRun = await (await post({ action: 'suiteRun', sessionId, root, path: suitePath })).json()
check('action suiteRun: 真实运行套件', suiteRun.ok === true, trim(suiteRun).slice(0, 160))

const caseSynced = await (await post({ action: 'caseSync', sessionId, root, path: casePath })).json()
check('action caseSync: 同步用例', caseSynced.ok === true, trim(caseSynced).slice(0, 120))

const caseRun = await (await post({ action: 'caseRun', sessionId, root, path: casePath })).json()
check('action caseRun: 真实运行用例', caseRun.ok === true, trim(caseRun).slice(0, 160))

const settingsSaved = await (await post({ action: 'scenarioSettings', sessionId, root, path: scenarioPath, settings: { dataId: null, dataFile: null } })).json()
check('action scenarioSettings: 保存场景设置', settingsSaved.ok === true, trim(settingsSaved).slice(0, 120))

const relinked = await (await post({ action: 'connectApifox', sessionId, root, projectId: '9159398' })).json()
check('action connectApifox: 回写同一 projectId', relinked.ok === true && relinked.projectId === '9159398')

const apifoxProjects = await (await post({ action: 'listApifoxProjects', sessionId })).json()
check('action listApifoxProjects: 可达项目≥1', apifoxProjects.ok === true && apifoxProjects.apifoxProjects.length >= 1, `${apifoxProjects.apifoxProjects?.length} 个`)

const exported = await (await post({ action: 'exportProject', sessionId, root, format: 'openapi' })).json()
const exportPath = exported.ok ? join(root, exported.file ?? '') : ''
const exportStat = exportPath && existsSync(exportPath) ? (await import('node:fs')).statSync(exportPath) : undefined
const exportOk = Boolean(exportStat && (exportStat.isFile() ? exportStat.size > 0 : exportStat.isDirectory()))
check('action exportProject: 导出 OpenAPI 产物', exported.ok === true && exportOk, `${exported.file ?? '无输出'} (${exportStat?.isFile() ? `${exportStat.size}B` : 'dir'})`)
if (exportPath && existsSync(exportPath)) rmSync(exportPath, { recursive: true, force: true })

const reports = await (await get(`/dsh-api-test/reports?sessionId=${sessionId}&page=1&perPage=5`)).json()
check('GET reports: 云端报告列表', reports.ok === true && Array.isArray(reports.items), `${reports.items?.length} 份`)
if ((reports.items ?? []).length >= 1) {
  const reportId = String(reports.items[0].reportId ?? reports.items[0].id)
  const downloaded = await (await post({ action: 'reportDownload', sessionId, root, id: reportId })).json()
  const reportFile = join(root, 'api-tests', '.apifox', 'reports', `cloud-report-${reportId}.json`)
  check('action reportDownload: 下载云端报告', downloaded.ok === true && existsSync(reportFile), `${reportId} → ${downloaded.file ?? ''}`)
  if (existsSync(reportFile)) rmSync(reportFile, { force: true })
} else {
  check('action reportDownload: 无云端报告可下载（跳过）', true, '列表为空')
}

if ((schedules.items ?? []).length >= 1) {
  const scheduleId = String(schedules.items[0].id ?? schedules.items[0].scheduleId ?? '')
  if (/^\d+$/.test(scheduleId)) {
    const scheduleRan = await (await post({ action: 'scheduleRun', sessionId, root, id: scheduleId })).json()
    check('action scheduleRun: 触发已有定时任务', scheduleRan.ok === true, trim(scheduleRan).slice(0, 160))
  } else {
    check('action scheduleRun: 无法解析数字 id（跳过）', true, scheduleId)
  }
} else {
  check('action scheduleRun: 项目无定时任务（跳过）', true)
}

// 项目注册/移除（临时目录）
const tempRoot = resolve(DEMO, '../e2e-temp-project')
rmSync(tempRoot, { recursive: true, force: true })
mkdirSync(join(tempRoot, 'api-tests'), { recursive: true })
writeFileSync(join(tempRoot, 'package.json'), '{"name":"e2e-temp-project","private":true}')
writeFileSync(join(tempRoot, 'api-tests', 'project.yaml'), 'project:\n  name: e2e-temp-project\nenvs: {}\n')
const added = await (await post({ action: 'addProject', sessionId, root: tempRoot })).json()
check('action addProject: 注册临时项目并自动发现', added.ok === true && (added.projects ?? []).some((p) => p.root === tempRoot), trim(added.notes?.slice(0, 1)))
const removed = await (await post({ action: 'removeProject', sessionId, root: tempRoot })).json()
check('action removeProject: 移除临时项目', removed.ok === true && !(removed.projects ?? []).some((p) => p.root === tempRoot))
rmSync(tempRoot, { recursive: true, force: true })

const badAdd = await (await post({ action: 'addProject', sessionId, root: resolve(DEMO, '../definitely-missing') })).json()
check('action addProject 非法目录 → ok:false', badAdd.ok === false, trim(badAdd.problems))

// ===== C. 负路径 =====
const badAnalyze = await post({ action: 'analyze', sessionId: 'no-such-session', root, path: scenarioPath })
const badAnalyzeBody = await badAnalyze.json()
check('action analyze 无活会话 → 400', badAnalyze.status === 400 && badAnalyzeBody.ok === false, trim(badAnalyzeBody.problems))
const badSync = await (await post({ action: 'sync', sessionId, root, path: 'api-tests/scenarios/definitely-missing.yaml' })).json()
check('action sync 未知场景 → ok:false', badSync.ok === false, trim(badSync.problems))
const unknown = await post({ action: 'definitely-not-an-action', sessionId, root })
check('action 未知操作 → 400', unknown.status === 400, (await unknown.json()).problems?.join('；'))

// ===== D. 工具/卡片注册面 =====
check('工具面: 四个核心工具已注册', ['api_test_discover', 'api_test_run', 'api_test_sync', 'api_test_validate'].every((name) => tools.has(name)), [...tools.keys()].sort().join(','))
check('卡片面: api-test/scenario 已注册', kinds.has('api-test/scenario'))

const failed = results.filter((ok) => !ok)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
