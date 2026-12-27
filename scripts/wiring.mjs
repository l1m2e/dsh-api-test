// Wiring test: registers the plugin against a fake context and exercises tools and card actions without DSH.
import { apply } from '../index.js'
import { fileURLToPath } from 'node:url'
import { basename, dirname, join, resolve } from 'node:path'
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'

const DEMO = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'shop-admin-demo')
const root = process.argv[2] ?? DEMO
const tools = new Map()
const kinds = new Map()
const recorded = []
const followups = []
const skillProviders = []
const ctx = {
  tools: { register: (tool) => { tools.set(tool.name, tool); return () => tools.delete(tool.name) } },
  actionCards: {
    register: (kind) => { kinds.set(kind.action, kind); return () => kinds.delete(kind.action) },
    record: (_agent, decision) => { recorded.push(decision) },
    skillProvider: () => { throw new Error('Testing skills must be independent of card recommendations') },
  },
  inject: (deps, callback) => {
    if (!deps.includes('skills')) return
    callback({ skills: { registerProvider: (create) => {
      const provider = create({ signal: new AbortController().signal, invalidate() {} })
      if (skillProviders.some((entry) => entry.name === provider.name)) throw new Error('Duplicate skill provider')
      skillProviders.push(provider)
      return () => {}
    } }, effect: (fn) => fn() })
  },
  get: () => undefined,
}

// The panel's data route: capture the prefix route the plugin registers on `webServer` and drive it with Requests.
const routes = []
const webServer = { register: (route) => { routes.push(route); return () => {} } }
const baseInject = ctx.inject
ctx.inject = (deps, callback) => {
  if (!deps.includes('webServer')) return baseInject(deps, callback)
  callback({ webServer, effect: (fn) => fn() })
}

apply(ctx)
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`)
}

check('nine tools registered', [...tools.keys()].sort().join(',') === 'api_test_connect_link,api_test_discover,api_test_e2e,api_test_report,api_test_resources,api_test_run,api_test_schedule,api_test_sync,api_test_validate')
check('card kind registered', kinds.has('api-test/scenario'))
const kind = kinds.get('api-test/scenario')
check('card verbs', Object.keys(kind.verbs).sort().join(',') === 'analyze,run,sync')
const parsed = kind.details.safeParse({ scenario: 's', path: 'p', title: 't', steps: 3 })
check('details schema fills defaults', parsed.success && parsed.data.cases === 0 && parsed.data.sources.length === 0)
check('details schema rejects missing steps', !kind.details.safeParse({ scenario: 's', path: 'p', title: 't' }).success)

const discovered = await tools.get('api_test_discover').execute({ root }, {})
check('tool discover returns operations', Array.isArray(discovered.operations) && discovered.operations.length === 13, discovered.error ?? `${discovered.operations?.length} operations`)
const validated = await tools.get('api_test_validate').execute({ root, path: 'order-ship-flow' }, {})
check('tool validate ok', validated.ok === true, JSON.stringify(validated.problems))
check('tool validate output bounded', JSON.stringify(validated).length < 4000, `${JSON.stringify(validated).length} chars`)
const e2e = await tools.get('api_test_e2e').execute({ root }, {})
check('tool e2e list returns the demo spec with its guide', e2e.ok === true && e2e.files.includes('api-tests/e2e/shop-admin-ui.spec.js') && e2e.guides['api-tests/e2e/shop-admin-ui.spec.js']?.caseCount === 5, JSON.stringify(e2e).slice(0, 200))
const skillCandidates = await skillProviders[0].list({})
check('one provider registers both skills', skillProviders.length === 1 && skillCandidates.map((candidate) => candidate.name).join(',') === 'api-test,e2e-test')
const apiSkill = await skillProviders[0].get(skillCandidates[0], {})
check('api-test skill loads its markdown without registry bookkeeping fields', apiSkill.content.startsWith('# 场景测试（api-test）') && apiSkill.name === 'api-test' && apiSkill.rank === undefined && apiSkill.locator === undefined)
const e2eSkill = await skillProviders[0].get(skillCandidates[1], {})
check('e2e-test skill loads its markdown', e2eSkill.content.startsWith('# 端到端测试（e2e-test）') && e2eSkill.name === 'e2e-test')
let aborted = false
try { await skillProviders[0].get(skillCandidates[0], { signal: AbortSignal.abort() }) } catch { aborted = true }
check('skill load honours an aborted signal', aborted)

const agent = { session: { header: { cwd: root } }, followup: (message) => { followups.push(message) } }
const proposal = { cardId: 'card-1', action: 'api-test/scenario', details: { root, scenario: 'order-ship-flow', path: 'api-tests/scenarios/order-ship-flow.yaml', title: '订单发货流程', steps: 4, cases: 1, sources: ['spec', 'backend'] } }
// The CLI is now bundled: empty PATH no longer makes it unavailable. Block subprocesses explicitly,
// fake the pre-run login, and keep all failure history/normalization writes in an owned fixture.
const cardRoot = mkdtempSync(join(tmpdir(), 'dsh-api-test-wiring-'))
const savedSpawn = childProcess.spawn
const savedFetch = globalThis.fetch
let blockedSpawns = 0
try {
  mkdirSync(join(cardRoot, 'api-tests/scenarios'), { recursive: true })
  cpSync(join(root, 'api-tests/project.yaml'), join(cardRoot, 'api-tests/project.yaml'))
  cpSync(join(root, proposal.details.path), join(cardRoot, proposal.details.path))
  const isolatedProposal = { ...proposal, details: { ...proposal.details, root: cardRoot } }
  childProcess.spawn = () => {
    blockedSpawns += 1
    throw new Error('apifox CLI unavailable (offline wiring fixture)')
  }
  syncBuiltinESMExports()
  globalThis.fetch = async () => new Response(JSON.stringify({ code: 0, data: { token: 'offline-wiring-token' } }), { status: 200 })
  const sync = await kind.act(agent, isolatedProposal, 'sync')
  check('card CLI startup failure settles as sync-failed', sync.status === 'settled' && sync.decision.phase === 'sync-failed', JSON.stringify(sync.decision.data).slice(0, 200))
  check('card sync failure names the CLI', JSON.stringify(sync.decision.data).includes('apifox'))
  const run = await kind.act(agent, isolatedProposal, 'run')
  check('card CLI startup failure settles as run-failed', run.status === 'settled' && run.decision.phase === 'run-failed', JSON.stringify(run.decision.data).slice(0, 200))
  check('offline card checks intercept both CLI launches', blockedSpawns === 2, `${blockedSpawns} blocked`)
} finally {
  childProcess.spawn = savedSpawn
  syncBuiltinESMExports()
  globalThis.fetch = savedFetch
  if (dirname(cardRoot) !== resolve(tmpdir()) || !basename(cardRoot).startsWith('dsh-api-test-wiring-')) throw new Error('Unexpected fixture cleanup path')
  rmSync(cardRoot, { recursive: true, force: true })
}
// With the CLI and a configured project (demo has apifox.projectId), run performs a real sync + Apifox run.
if (process.env.API_TEST_WIRING_LIVE === '1') {
  const live = await kind.act(agent, proposal, 'run')
  check('card run settles with step results', live.status === 'settled' && ['passed', 'failed', 'run-failed', 'sync-failed'].includes(live.decision.phase), JSON.stringify(live.decision.data).slice(0, 300))
}
const analyze = await kind.act(agent, proposal, 'analyze')
check('card analyze wakes the agent', analyze.status === 'settled' && analyze.decision.phase === 'analyze-requested' && followups.length === 1)
check('card unknown verb refused', (await kind.act(agent, proposal, 'nope')).status === 'refused')
check('every action recorded a decision', recorded.length === (process.env.API_TEST_WIRING_LIVE === '1' ? 4 : 3), `${recorded.length}`)

// Panel route: the default project from defaults.json wins over a stale override without api-tests/, and over the cwd.
const route = routes.find((item) => item.path === '/dsh-api-test')
check('panel route registered', !!route && route.kind === 'prefix' && route.auth === 'required' && typeof route.handler === 'function')
if (route) {
  // Drive the handler with Node-style req/res objects built from a fetch Request.
  const invoke = async (request) => {
    const raw = Buffer.from(request.method === 'GET' || request.method === 'HEAD' ? '' : await request.text())
    const req = {
      method: request.method,
      url: new URL(request.url).pathname + new URL(request.url).search,
      headers: Object.fromEntries(request.headers),
      async *[Symbol.asyncIterator]() { if (raw.length) yield raw },
    }
    const res = {
      status: 200,
      headers: {},
      headersSent: false,
      chunks: [],
      writeHead(status, headers) { this.status = status; this.headers = headers; this.headersSent = true },
      end(body) { this.chunks.push(Buffer.from(body ?? '')) },
    }
    await route.handler(req, res)
    const text = Buffer.concat(res.chunks).toString('utf8')
    return { status: res.status, json: async () => JSON.parse(text) }
  }
  const list = await (await invoke(new Request('http://local/dsh-api-test/workbench?sessionId=none'))).json()
  check('panel route resolves the default project', list.ok === true && /shop-admin/.test(list.root) && list.scenarios.some((scenario) => scenario.path.includes('order-ship-flow')), JSON.stringify({ root: list.root, n: list.scenarios?.length }))
  check('workbench lists suites, cases and data files', Array.isArray(list.suites) && Array.isArray(list.cases) && Array.isArray(list.dataFiles))
  const stale = await (await invoke(new Request('http://local/dsh-api-test/workbench?sessionId=none&root=' + encodeURIComponent(root.replace('demo/shop-admin', ''))))).json()
  check('panel route ignores a stale root without api-tests', stale.ok === true && /shop-admin/.test(stale.root))
  const post = (body) => invoke(new Request('http://local/dsh-api-test/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))
  const discovered = await (await post({ action: 'discover', sessionId: 'none', root })).json()
  check('panel route discover returns the scenario list', discovered.ok === true && discovered.scenarios.some((scenario) => scenario.path.includes('order-ship-flow')) && Array.isArray(discovered.notes))
  const missing = await invoke(new Request('http://local/dsh-api-test/nope'))
  check('panel route answers 404 for unknown paths', missing.status === 404)
  if (process.env.API_TEST_WIRING_LIVE === '1') {
    const run = await (await post({ action: 'run', sessionId: 'none' })).json()
    check('panel route run passes against Apifox and the live backend', run.ok === true && run.passed === 4 && run.steps.every((step) => step.code !== undefined), JSON.stringify(run).slice(0, 200))
    const history = await (await invoke(new Request('http://local/dsh-api-test/history?sessionId=none&path=api-tests/scenarios/order-ship-flow.yaml'))).json()
    check('run history is recorded and served newest first', history.ok === true && history.history.length >= 1 && history.history[0].passed === 4 && typeof history.history[0].at === 'string', `${history.history?.length} entries`)
  }
}

const failed = results.filter((result) => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
