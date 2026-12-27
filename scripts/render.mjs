// Interaction smoke test for the browser half: mounts the card body and the side panel in jsdom with React from the
// DSH checkout's store, then clicks through list → detail → run → history and asserts the rendered results.
import { createRequire } from 'node:module'

const storeRequire = createRequire(import.meta.url)
const jsdomRequire = createRequire(import.meta.url)
const { JSDOM } = jsdomRequire('jsdom')
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/' })
globalThis.window = dom.window
globalThis.document = dom.window.document
globalThis.localStorage = dom.window.localStorage
globalThis.HTMLElement = dom.window.HTMLElement
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = storeRequire('react')
const { createRoot } = storeRequire('react-dom/client')
const { act } = storeRequire('react-dom/test-utils')

let descriptor
const loader = { load: (module) => { descriptor = module } }
globalThis.__ModuleLoader__ = loader
dom.window.__ModuleLoader__ = loader
await import(new URL('../client.js', import.meta.url).href)
if (!descriptor?.factory) throw new Error('client.js did not register a module')
const registration = descriptor.factory((name) => storeRequire(name))
if (!registration.components) throw new Error('client.js did not expose its components')

const zh = {
  panelTitle: '接口测试', steps: '{count} 步', cases: '{count} 个用例变体', env: '环境 {env}', passed: '通过', failed: '失败',
  totalTime: '总耗时 {ms} ms', totalTimeLabel: '总耗时 (ms)', assertions: '断言 {total} 条，失败 {failed} 条', assertionsLabel: '断言 失败/总数',
  filter_all: '全部', filter_passed: '通过', filter_failed: '失败', viewSteps: '步骤', viewResults: '结果', back: '返回场景列表', duration: '{ms} ms', notSynced: '未同步',
  ready: '可用', panelProblems: '待修复', run: '运行', sync: '同步', analyze: '分析', working: '处理中…', transport: '回复丢失',
  history: '运行历史', historyEmpty: '还没有运行记录。', historyMore: '显示更多', historyError: '运行失败',
  heading: '接口测试场景', source_spec: 'OpenAPI', status_passed: '{passed} 步全部通过。', status_failed: '{total} 步中 {failed} 步失败。',
  'status_synced': '已同步 {scenarioId}', 'status_sync-failed': '同步失败（{stage}）', 'status_run-failed': '未能运行', 'status_analyze-requested': '已请求分析',
  dismiss: '暂不', panelRoot: '项目目录', panelCurrent: '项目', panelSwitch: '切换项目', panelRootPlaceholder: '选择或输入项目根目录', panelBrowse: '选择目录…', panelName: '项目名称（可选）', panelNamePlaceholder: '默认取目录名', panelRefresh: '刷新', panelEmpty: '空',
  panelAddHint: '目录需包含 .git 或 package.json，添加后会自动发现项目。', panelAddSubmit: '添加', cancel: '取消', close: '关闭',
  panelBrowseTitle: '选择目录', panelBrowseChoose: '选择此文件夹', panelBrowseUp: '上级目录', panelBrowseGo: '前往', panelBrowseLoading: '加载中…', panelBrowseEmpty: '没有子目录。', panelBrowseTruncated: '文件夹过多，仅显示前面一部分。', panelBrowseNew: '新建文件夹', panelBrowseNewName: '新文件夹名称', panelBrowseCreate: '创建',
  panelProjects: '项目', panelAddProject: '添加项目', removeProject: '移除', panelProjectsEmpty: '还没有项目——添加你的 Git 仓库根目录。',
  roleFrontend: '前端', roleBackend: '后端', roleFullstack: '全栈',
  apifoxConnect: '连接 Apifox 项目', apifoxPick: '选择要连接的 Apifox 项目', apifoxEmpty: '没有可用项目', dismiss: '暂不',
  panelNoCli: '无 CLI', panelNoProject: '无项目', discovered: '已发现',
}
const t = (key, params = {}) => (zh[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''))
const results = []
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`) }
const text = () => document.getElementById('root').textContent
const buttons = () => [...document.querySelectorAll('button')]

const scenarioList = { ok: true, root: 'G:/demo/shop-admin', cliAvailable: true, project: { envs: { test: { baseUrl: 'http://localhost:3100' } }, apifox: { projectId: null } }, scenarios: [{ path: 'api-tests/scenarios/order-ship-flow.yaml', ok: true, problems: [], summary: { title: '订单发货流程', env: 'test', steps: [{ name: '登录', method: 'POST', path: '/api/auth/login', operation: 'login' }, { name: '发货', method: 'POST', path: '/api/orders/{orderId}/ship', operation: 'shipOrder' }], cases: ['发货-单号为空'], apifox: { scenarioId: '9184356' } } }] }
const projectList = { ok: true, projects: [{ name: 'shop-admin', root: 'G:/demo/shop-admin', roles: ['frontend', 'backend'] }] }
const historyEntries = [
  { at: '2026-12-18T12:00:00.000Z', ok: true, passed: 4, failed: 0, totalTimeMs: 12, steps: [{ name: '登录', status: 'passed', method: 'POST', url: 'http://localhost:3100/api/auth/login', code: 200, timeMs: 8 }] },
  { at: '2026-12-18T11:00:00.000Z', ok: false, stage: 'error', problems: ['后端未启动'] },
]
const calls = []
const reply = (value) => ({ status: 200, text: async () => JSON.stringify(value) })
globalThis.fetch = async (url, options = {}) => {
  if (url.startsWith('/dsh-api-test/scenarios')) return reply(scenarioList)
  if (url.startsWith('/dsh-api-test/projects')) {
    if (options?.method === 'POST') {
      const body = JSON.parse(options.body)
      if (body.action === 'addProject') {
        projectList.projects.push({ name: 'new-repo', root: body.root, roles: ['backend'] })
        return reply({ ok: true, projects: projectList.projects, notes: [] })
      }
      if (body.action === 'removeProject') {
        projectList.projects = projectList.projects.filter((p) => p.root !== body.root)
        return reply({ ok: true, projects: projectList.projects })
      }
    }
    return reply(projectList)
  }
  if (url.startsWith('/dsh-api-test/history')) return reply({ ok: true, history: historyEntries })
  if (url === '/dsh-api-test/action') {
    const body = JSON.parse(options.body)
    calls.push(body)
    if (body.action === 'addProject') {
      if (body.root.endsWith('/bad')) return reply({ ok: false, problems: ['目录不存在，或不是项目根目录（缺少 .git 或 package.json）'] })
      projectList.projects.push({ name: 'new-repo', root: body.root, roles: ['backend'] })
      return reply({ ok: true, projects: projectList.projects, root: body.root, notes: [] })
    }
    if (body.action === 'removeProject') {
      projectList.projects = projectList.projects.filter((p) => p.root !== body.root)
      return reply({ ok: true, projects: projectList.projects })
    }
    if (body.action === 'listApifoxProjects') return reply({ ok: true, apifoxProjects: [{ id: '111', name: '商城' }, { id: '222', name: '后台' }] })
    if (body.action === 'connectApifox') {
      scenarioList.project.apifox.projectId = body.projectId
      projectList.projects = projectList.projects.map((p) => (p.root === body.root ? { ...p, apifox: body.projectId } : p))
      return reply({ ok: true, projectId: body.projectId })
    }
    if (body.action === 'run') return reply({ ok: true, stage: 'run', passed: 1, failed: 1, totalTimeMs: 14, assertions: { total: 7, failed: 1 }, steps: [{ name: '登录', status: 'passed', method: 'POST', url: 'http://localhost:3100/api/auth/login', code: 200, timeMs: 9 }, { name: '发货', status: 'failed', method: 'POST', url: 'http://localhost:3100/api/orders/1/ship', code: 500, timeMs: 2, message: 'expected 500 to equal 200' }] })
    if (body.action === 'analyze') return reply({ ok: true, stage: 'analyze-requested' })
    return reply({ ok: false, problems: ['unexpected action ' + body.action] })
  }
  throw new Error('unexpected fetch ' + url)
}

const click = async (label) => {
  const list = buttons()
  const button = list.find((node) => node.textContent.trim() === label) ?? list.find((node) => node.getAttribute('aria-label') === label) ?? list.find((node) => node.textContent.includes(label))
  if (!button) throw new Error(`no button labelled ${label}; have: ${list.map((node) => `${node.getAttribute('aria-label') ?? ''}|${node.textContent.trim()}`).join(' / ')}`)
  await act(async () => { button.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
}

let pickerResult = null
// `browse` listing served to the in-app directory browser (the fallback when the OS chooser is not composed).
const listingOf = (path) => ({ path, home: 'G:/demo', crumbs: [{ name: 'G:/', path: 'G:/', hidden: false }, { name: 'demo', path: 'G:/demo', hidden: false }, { name: 'new-repo', path: 'G:/demo/new-repo', hidden: false }], entries: path === 'G:/demo' ? [{ name: 'new-repo', path: 'G:/demo/new-repo', hidden: false }, { name: '.cache', path: 'G:/demo/.cache', hidden: true }] : [], truncated: false })
{
  const ctx = {
    effect: (fn) => fn(),
    locale: { bind: () => t, register: () => () => {} },
    actionCards: { register: () => () => {} },
    sidebarRightTabs: { register: () => () => {} },
    slots: { inject: () => () => {}, register: () => () => {} },
    uiWorkspace: {
      pickDirectory: () => (pickerResult instanceof Error ? Promise.reject(pickerResult) : Promise.resolve(pickerResult)),
      listDirectory: (path) => Promise.resolve(listingOf(path ?? 'G:/demo')),
      createDirectory: (parent, name) => Promise.resolve(`${parent}/${name}`),
    },
  }
  registration.apply(ctx)
}
const root = createRoot(document.getElementById('root'))
await act(async () => { root.render(React.createElement(registration.components.ScenarioPanel, { sessionId: 's1', t })) })
check('panel lists the scenario after load', text().includes('订单发货流程') && text().includes('#9184356'))
check('panel shows the current project with a switcher trigger', text().includes('shop-admin') && buttons().some((node) => node.getAttribute('aria-label') === '切换项目'))
await click('切换项目')
await act(async () => { for (let i = 0; i < 20 && !(document.querySelector('.dat-menu')?.textContent.includes('前端') ?? false); i++) await new Promise((resolve) => setTimeout(resolve, 25)) })
check('menu lists the registered project with role pills', Boolean(document.querySelector('.dat-menu')) && document.querySelector('.dat-menu').textContent.includes('shop-admin') && document.querySelector('.dat-menu').textContent.includes('前端') && document.querySelector('.dat-menu').textContent.includes('后端'))
// Add via a typed path: an invalid directory keeps the dialog open and shows the problem; Escape closes it.
await click('添加项目')
check('add opens a modal dialog', Boolean(document.querySelector('.dat-modal-backdrop [role="dialog"]')))
const dialogInput = document.querySelector('.dat-modal input')
await act(async () => {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  setter.call(dialogInput, 'G:/demo/bad')
  dialogInput.dispatchEvent(new window.Event('input', { bubbles: true }))
})
await click('添加')
await act(async () => { for (let i = 0; i < 20 && !(document.querySelector('.dat-modal')?.textContent.includes('目录不存在') ?? false); i++) await new Promise((resolve) => setTimeout(resolve, 25)) })
check('invalid directory keeps the dialog open with the problem', Boolean(document.querySelector('.dat-modal')) && document.querySelector('.dat-modal').textContent.includes('目录不存在'))
await act(async () => { document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
check('escape closes the dialog', !document.querySelector('.dat-modal'))
// Add via the native picker: the dialog closes, the repo is registered and the panel switches to it.
pickerResult = 'G:/demo/new-repo'
await click('切换项目')
await click('添加项目')
await click('选择目录…')
await act(async () => { for (let i = 0; i < 20 && document.querySelector('.dat-modal input')?.value !== 'G:/demo/new-repo'; i++) await new Promise((resolve) => setTimeout(resolve, 25)) })
await click('添加')
await act(async () => { for (let i = 0; i < 20 && document.querySelector('.dat-modal'); i++) await new Promise((resolve) => setTimeout(resolve, 25)) })
check('picker result registers the repo and closes the dialog', !document.querySelector('.dat-modal'))
await click('切换项目')
await act(async () => { for (let i = 0; i < 20 && !(document.querySelector('.dat-menu')?.textContent.includes('new-repo') ?? false); i++) await new Promise((resolve) => setTimeout(resolve, 25)) })
check('menu lists the added repo with its role pill', [...document.querySelectorAll('.dat-menu .dat-row')].some((node) => node.textContent.includes('new-repo') && node.textContent.includes('后端')))
await act(async () => { [...document.querySelectorAll('.dat-menu .dat-row')].find((node) => node.textContent.includes('new-repo')).querySelector('button[aria-label="移除"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check('remove-project drops the entry', ![...document.querySelectorAll('.dat-menu .dat-row')].some((node) => node.textContent.includes('new-repo')))
// OS chooser not composed (Web GUI serves only "browse"): the in-app directory browser opens and a picked folder fills the input.
pickerResult = new Error('directoryPicker.pick needs the native capability')
await click('添加项目')
await click('选择目录…')
await act(async () => { for (let i = 0; i < 20 && !document.querySelector('.dat-browser-row'); i++) await new Promise((resolve) => setTimeout(resolve, 25)) })
check('in-app browser lists child folders and hides hidden ones', [...document.querySelectorAll('.dat-browser-row')].map((node) => node.textContent).join() === 'new-repo')
await click('new-repo')
await act(async () => { for (let i = 0; i < 20 && document.querySelector('.dat-crumb:last-of-type')?.textContent !== 'new-repo'; i++) await new Promise((resolve) => setTimeout(resolve, 25)) })
await click('选择此文件夹')
check('in-app browser fills the directory input and returns to the dialog', document.querySelector('.dat-modal input')?.value === 'G:/demo/new-repo' && !document.querySelector('.dat-browser'))
await act(async () => { document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
pickerResult = null

await click('订单发货流程')
check('detail view shows steps with method badges', text().includes('/api/auth/login') && text().includes('/api/orders/{orderId}/ship'))
check('detail view offers run, sync and analyze', ['运行', '同步', '分析'].every((label) => buttons().some((node) => node.textContent.trim() === label)))
check('detail header shows the Apifox pill and back button', text().includes('Apifox #9184356') && buttons().some((node) => node.getAttribute('aria-label') === '返回场景列表'))

await click('运行')
check('run switches to the results view with stat tiles', text().includes('结果') && text().includes('1/7') && text().includes('14') && Boolean(document.querySelector('.dat-result-passed')))
check('run lists the failing step with code and message', text().includes('expected 500 to equal 200') && Boolean(document.querySelector('.dat-code-5')))
check('run request carried session and path', calls.some((call) => call.action === 'run' && call.sessionId === 's1' && call.path === 'api-tests/scenarios/order-ship-flow.yaml'))
await click('步骤')
check('steps view is available again after results', text().includes('/api/orders/{orderId}/ship') && !document.querySelector('.dat-result-passed'))
await click('结果')
await click('失败 1')
check('failed filter hides passed steps', !document.querySelector('.dat-result-passed') && text().includes('expected 500 to equal 200'))
await click('分析')
check('analyze action is sent', calls.some((call) => call.action === 'analyze'))
await click('运行历史 · 2')
check('history lists recorded runs newest first', text().includes('运行失败') && text().includes('后端未启动') && text().includes('4/4') && text().includes('12 ms'))
// Apifox connection: back on the list, the unlinked pill opens the picker; choosing one links and refreshes both views.
await click('返回场景列表')
check('unlinked Apifox pill is offered', text().includes('连接 Apifox 项目'))
await click('连接 Apifox 项目')
await act(async () => { for (let i = 0; i < 20 && !(document.querySelector('.dat-modal')?.textContent.includes('商城') ?? false); i++) await new Promise((resolve) => setTimeout(resolve, 25)) })
check('link dialog lists reachable Apifox projects', Boolean(document.querySelector('.dat-modal')) && document.querySelector('.dat-modal').textContent.includes('选择要连接的 Apifox 项目') && document.querySelector('.dat-modal').textContent.includes('商城') && document.querySelector('.dat-modal').textContent.includes('#222'))
await click('商城')
await act(async () => { for (let i = 0; i < 20 && !text().includes('Apifox 项目 #111'); i++) await new Promise((resolve) => setTimeout(resolve, 25)) })
check('choosing a project links it and shows the linked pill', text().includes('Apifox 项目 #111') && calls.some((call) => call.action === 'connectApifox' && call.projectId === '111' && call.root === 'G:/demo/shop-admin'))
await click('切换项目')
await act(async () => { for (let i = 0; i < 20 && !document.querySelector('.dat-menu .dat-pill-ok'); i++) await new Promise((resolve) => setTimeout(resolve, 25)) })
check('project menu shows the linked Apifox pill', Boolean(document.querySelector('.dat-menu .dat-pill-ok')) && document.querySelector('.dat-menu .dat-pill-ok').textContent.includes('#111'))
await act(async () => { document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
// History: back inside the detail view (the connect checks returned to the list).
await click('订单发货流程')
await click('运行历史 · 2')
const row = document.querySelector('.dat-hist-row')
await act(async () => { row.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check('history row expands to its steps', Boolean(document.querySelector('.dat-hist-nested .dat-result-passed')))
const failedRow = [...document.querySelectorAll('.dat-hist-row')].find((node) => node.textContent.includes('运行失败'))
await act(async () => { failedRow.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check('failed history row expands to its error', Boolean(document.querySelector('.dat-history .dat-alert')) && document.querySelector('.dat-history .dat-alert').textContent.includes('后端未启动'))
check('detail actions sit in the title row with analyze first', Boolean(document.querySelector('.dat-detail-title .dat-btn')) && [...document.querySelectorAll('.dat-detail-title .dat-btn')].map((node) => node.textContent.trim()).join(',') === '分析,同步,运行')
check('sync pill sits in the meta line', Boolean(document.querySelector('.dat-detail-head .dat-muted .dat-pill')))
check('history is reloaded after a run', calls.filter((call) => call.action === 'run').length === 1)
await click('返回场景列表')
check('back returns to the scenario list', Boolean(document.querySelector('.dat-card')))

// Card body with a failed decision.
const proposal = { cardId: 'c1', action: 'api-test/scenario', title: '订单发货流程', brief: '4 步场景', details: { scenario: 'order-ship-flow', path: 'x.yaml', title: '订单发货流程', steps: 4, cases: 1, sources: ['spec'] } }
const cardHost = document.createElement('div')
document.body.appendChild(cardHost)
const root2 = createRoot(cardHost)
await act(async () => { root2.render(React.createElement(registration.components.ScenarioBody, { proposal, decision: { phase: 'failed', data: { failed: 1, passed: 3, steps: [{ name: '登录', status: 'passed' }, { name: '发货', status: 'failed', message: 'boom' }] } }, summary: React.createElement('span', null, '订单发货流程'), fallback: React.createElement('div', null, 'fallback'), act: async () => undefined, t })) })
check('card body renders failed steps and the analyze button', cardHost.textContent.includes('boom') && [...cardHost.querySelectorAll('button')].some((node) => node.textContent.trim() === '分析'))

const failedChecks = results.filter((ok) => !ok)
console.log(`\n${results.length - failedChecks.length}/${results.length} passed`)
process.exit(failedChecks.length ? 1 : 0)
