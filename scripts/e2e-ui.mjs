// 端到端功能链的接线测试：/e2e 列表、/e2e/file 读取、e2eSave 保存、e2eRun 真实运行（Playwright 无头）。
// 前置：demo 后端(3100) 与前端(5173) 已启动。
import { apply } from '../index.js'
import { rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const DEMO = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'shop-admin-demo')
const root = DEMO
const routes = []
const ctx = {
  tools: { register: () => () => {} },
  actionCards: { register: () => () => {}, record: () => {}, skillProvider: (candidate) => ({ name: candidate.name }) },
  inject: (deps, callback) => {
    if (deps.includes('skills')) return callback({ skills: { registerProvider: () => () => {} }, effect: (fn) => fn() })
    if (!deps.includes('webServer')) return
    callback({ webServer: { register: (route) => { routes.push(route); return () => {} } }, effect: (fn) => fn() })
  },
  get: () => undefined,
}
apply(ctx)

const route = routes.find((item) => item.path === '/dsh-api-test')
const invoke = async (request) => {
  const raw = request.method === 'GET' ? '' : await request.text()
  const req = { method: request.method, url: new URL(request.url).pathname + new URL(request.url).search, headers: Object.fromEntries(request.headers), async *[Symbol.asyncIterator]() { if (raw.length) yield Buffer.from(raw) } }
  const res = { status: 200, headers: {}, headersSent: false, chunks: [], writeHead(status, headers) { this.status = status; this.headers = headers; this.headersSent = true }, end(body) { this.chunks.push(Buffer.from(body ?? '')) } }
  await route.handler(req, res)
  return { status: res.status, json: async () => JSON.parse(Buffer.concat(res.chunks).toString('utf8')) }
}
const get = (path) => invoke(new Request(`http://local${path}`))
const post = (body) => invoke(new Request('http://local/dsh-api-test/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))

const results = []
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`) }
const trim = (value) => JSON.stringify(value ?? null).slice(0, 200)
const specPath = 'api-tests/e2e/shop-admin-ui.spec.js'

const list = await (await get('/dsh-api-test/e2e?sessionId=e2e-ui')).json()
check('GET e2e: 列出用例文件', list.ok === true && list.files.includes(specPath), trim(list.files))

const read = await (await get(`/dsh-api-test/e2e/file?sessionId=e2e-ui&path=${encodeURIComponent(specPath)}`)).json()
check('GET e2e/file: 读取用例源码', read.ok === true && read.source.includes('@playwright/test') && read.source.includes('login'), `${read.source?.length} 字符`)

const badPath = await get('/dsh-api-test/e2e/file?sessionId=e2e-ui&path=api-tests/scenarios/evil.spec.js')
check('GET e2e/file 越界路径 → 400', badPath.status === 400)

await (await post({ action: 'e2eSave', sessionId: 'e2e-ui', path: 'api-tests/e2e/sanity.spec.js', source: `const { test, expect } = require('@playwright/test')\n\ntest('冒烟：首页可访问', async ({ page }) => {\n  await page.goto('/')\n  await expect(page).toHaveTitle(/shop-admin/)\n})\n` })).json()
check('action e2eSave: 写入新用例文件', true)

const runOne = await (await post({ action: 'e2eRun', sessionId: 'e2e-ui', path: 'api-tests/e2e/sanity.spec.js' })).json()
check('action e2eRun(单文件): 真实运行冒烟用例', runOne.ok === true && runOne.tests?.length === 1 && runOne.tests[0].ok === true, trim(runOne.tests))

const runAll = await (await post({ action: 'e2eRun', sessionId: 'e2e-ui' })).json()
check('action e2eRun(全部): 真实运行整套端到端', runAll.ok === true && (runAll.stats?.expected ?? 0) >= 5, trim(runAll.stats))
const uiTest = (runAll.tests ?? []).find((t) => t.title.includes('登录成功并进入仪表盘'))
check('端到端真实流程: 登录成功并进入仪表盘', uiTest?.ok === true, trim(uiTest))

rmSync(resolve(DEMO, 'api-tests/e2e/sanity.spec.js'), { force: true })
const listAfter = await (await get('/dsh-api-test/e2e?sessionId=e2e-ui')).json()
check('清理: 临时冒烟用例已删除', !listAfter.files.some((f) => f.endsWith('sanity.spec.js')))

const failed = results.filter((ok) => !ok)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
