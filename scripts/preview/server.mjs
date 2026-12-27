// Standalone visual preview of the plugin's browser half: serves React UMD from the DSH store, the plugin's client.js,
// and a page that mounts the side panel with mocked Host responses. Usage: node scripts/preview/server.mjs [port]
import { createReadStream, existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const storeRequire = createRequire(import.meta.url)
const reactDir = join(storeRequire.resolve('react/package.json'), '..')
const reactDomRequire = createRequire(import.meta.url)
const reactDomDir = join(reactDomRequire.resolve('react-dom/package.json'), '..')
const pluginDir = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const port = Number(process.argv[2] ?? 5175)

const html = `<!doctype html>
<html lang="zh"><head><meta charset="utf-8"><title>dsh-api-test preview</title>
<style>
:root{--dsw-alias-label-primary:#e6e6e6;--dsw-alias-label-secondary:#9a9a9a;--dsw-alias-label-primary-foreground:#1b1b1f;--dsw-alias-bg-module-platform:#2a2a2e;--dsw-alias-bg-skeleton:#3a3a40;--dsw-alias-border-l1:#2f2f34;--dsw-alias-border-l3:#4a4a52;--dsw-alias-interactive-bg-hover:#26262a;--dsw-alias-interactive-bg-active:#1f1f23;--dsw-alias-button-primary-fill:#f0f0f3;--dsw-alias-button-primary-hover:#ffffff;--dsw-radius-xs:4px;--dsw-radius-sm:8px;--dsw-radius-md:12px;--ds-font-family-code:ui-monospace,Consolas,monospace;--dsw-focus-ring-color:#7aa2ff}
body{margin:0;background:#1b1b1f;color:var(--dsw-alias-label-primary);font:13px/1.55 -apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
#side{position:fixed;top:0;right:0;bottom:0;width:460px;border-left:1px solid var(--dsw-alias-border-l1);background:#1b1b1f}
#card{max-width:720px;margin:24px;border:0.5px solid var(--dsw-alias-border-l1);border-radius:12px}
</style></head>
<body><div id="side"></div><div id="card"></div>
<script src="/react.js"></script><script src="/react-dom.js"></script>
<script>
const MODE = new URLSearchParams(location.search).get('mode') || 'panel'
window.__ModuleLoader__ = { load: (m) => { window.__module = m } }
const scenarioList = { ok: true, root: 'G:\\\\dsh-api-test\\\\demo\\\\shop-admin', cliAvailable: true, project: { envs: { test: { baseUrl: 'http://localhost:3100' } } }, scenarios: [
  { path: 'api-tests/scenarios/order-ship-flow.yaml', ok: true, problems: [], summary: { title: '订单发货流程', env: 'test', steps: [{ name: '登录', method: 'POST', path: '/api/auth/login', operation: 'login' }, { name: '创建订单', method: 'POST', path: '/api/orders', operation: 'createOrder' }, { name: '支付', method: 'POST', path: '/api/orders/{orderId}/pay', operation: 'payOrder' }, { name: '发货', method: 'POST', path: '/api/orders/{orderId}/ship', operation: 'shipOrder' }], cases: ['发货-单号为空'], apifox: { scenarioId: '9184356' } } },
  { path: 'api-tests/scenarios/order-refund-flow.yaml', ok: false, problems: ['步骤「退款」引用了未定义的变量 {{orderId}}'], summary: { title: '订单退款流程', env: 'test', steps: [{ name: '登录', method: 'POST', path: '/api/auth/login' }, { name: '退款', method: 'POST', path: '/api/orders/{orderId}/refund' }], cases: [], apifox: null } },
] }
const history = [
  { at: new Date(Date.now() - 60000).toISOString(), ok: true, passed: 4, failed: 0, totalTimeMs: 12, assertions: { total: 7, failed: 0 }, steps: [{ name: '登录', status: 'passed', method: 'POST', url: 'http://localhost:3100/api/auth/login', code: 200, timeMs: 8 }, { name: '创建订单', status: 'passed', method: 'POST', url: 'http://localhost:3100/api/orders', code: 201, timeMs: 2 }, { name: '支付', status: 'passed', method: 'POST', url: 'http://localhost:3100/api/orders/1042/pay', code: 200, timeMs: 1 }, { name: '发货', status: 'passed', method: 'POST', url: 'http://localhost:3100/api/orders/1042/ship', code: 200, timeMs: 1 }] },
  { at: new Date(Date.now() - 3600000).toISOString(), ok: true, passed: 3, failed: 1, totalTimeMs: 14, assertions: { total: 7, failed: 1 }, steps: [{ name: '登录', status: 'passed', method: 'POST', url: 'http://localhost:3100/api/auth/login', code: 200, timeMs: 9 }, { name: '创建订单', status: 'passed', method: 'POST', url: 'http://localhost:3100/api/orders', code: 201, timeMs: 2 }, { name: '支付', status: 'passed', method: 'POST', url: 'http://localhost:3100/api/orders/1041/pay', code: 200, timeMs: 2 }, { name: '发货', status: 'failed', method: 'POST', url: 'http://localhost:3100/api/orders/1041/ship', code: 400, timeMs: 1, message: 'expected 400 to equal 200' }] },
  { at: new Date(Date.now() - 7200000).toISOString(), ok: false, stage: 'error', problems: ['connect ECONNREFUSED 127.0.0.1:3100'] },
]
const reply = (v) => ({ status: 200, text: async () => JSON.stringify(v) })
window.fetch = async (url, options = {}) => {
  if (url.startsWith('/dsh-api-test/workbench')) return reply({ ok: true, root: 'G:\\\\dsh-api-test\\\\demo\\\\shop-admin', cliAvailable: true, project: { envs: { test: { baseUrl: 'http://localhost:3100' } }, apifox: { projectId: '9159398' } }, scenarios: scenarioList.scenarios, suites: [{ path: 'api-tests/suites/regression.yaml', ok: true, problems: [], summary: { title: '回归套件', env: 'test', items: [{ name: '订单发货流程' }, { name: '商品管理流程' }], apifox: { suiteId: '9001' } } }], cases: [], dataFiles: [{ name: 'orders.csv', rows: 12, bytes: 2048 }] })
  if (url.startsWith('/dsh-api-test/projects')) return reply({ ok: true, projects: [{ name: 'shop-admin', root: 'G:\\\\dsh-api-test\\\\demo\\\\shop-admin', roles: ['frontend', 'backend'], apifox: '9159398' }] })
  if (url.startsWith('/dsh-api-test/scenarios')) return reply(scenarioList)
  if (url.startsWith('/dsh-api-test/history')) return reply({ ok: true, history })
  if (url === '/dsh-api-test/action') { const b = JSON.parse(options.body); if (b.action === 'run') return reply({ ok: true, stage: 'run', scenarioId: '9184356', ...history[1] }); if (b.action === 'sync') return reply({ ok: true, stage: 'synced', scenarioId: '9184356', steps: 4 }); return reply({ ok: true, stage: 'analyze-requested' }) }
  throw new Error('unexpected ' + url)
}
</script>
<script src="/client.js"></script>
<script>
const mod = window.__module.factory((name) => (name === 'react' ? window.React : window[name]))
const zh = mod.components
const React = window.React
const dict = (() => { const src = document.createElement('script'); return null })()
// Use the module's own zh dictionary through ctx.locale: build a minimal ctx.
let registered
const ctx = { effect: (fn) => fn(), locale: { bind: () => (key, params = {}) => (window.__zh[key] ?? key).replace(/\\{(\\w+)\\}/g, (_, n) => params[n] ?? ''), register: (ns, dicts) => { window.__zh = dicts.zh; return () => {} } }, actionCards: { register: (d) => { registered = d; return () => {} } }, sidebarRightTabs: { register: () => () => {} }, slots: { inject: (_n, fn) => { fn(); return () => {} }, register: (o, C) => { window.__panel = C; return () => {} } } }
mod.apply(ctx)
const params = new URLSearchParams(location.search)
if (MODE === 'card') {
  ReactDOM.createRoot(document.getElementById('card')).render(React.createElement(registered.Body, { proposal: { cardId: 'c', action: 'api-test/scenario', title: '订单发货流程', brief: '4 步场景', details: { scenario: 'order-ship-flow', path: 'x.yaml', title: '订单发货流程', steps: 4, cases: 1, sources: ['frontend', 'spec'] } }, decision: params.get('phase') ? { phase: params.get('phase'), data: params.get('phase') === 'failed' ? { failed: 1, passed: 3, steps: history[1].steps } : {} } : undefined, summary: React.createElement('span', null, '订单发货流程'), fallback: React.createElement('div', null, 'fallback'), act: async () => undefined, t: ctx.locale.bind() }))
} else {
  ReactDOM.createRoot(document.getElementById('side')).render(React.createElement(window.__panel, { sessionId: 's', t: ctx.locale.bind() }))
}
</script></body></html>`

createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname
  const send = (file, type) => {
    if (!existsSync(file)) { res.writeHead(404); res.end('missing ' + file); return }
    res.writeHead(200, { 'content-type': type })
    createReadStream(file).pipe(res)
  }
  if (path === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(html); return }
  if (path === '/react.js') return send(join(reactDir, 'umd', 'react.development.js'), 'text/javascript')
  if (path === '/react-dom.js') return send(join(reactDomDir, 'umd', 'react-dom.development.js'), 'text/javascript')
  if (path === '/client.js') return send(join(pluginDir, 'client.js'), 'text/javascript')
  res.writeHead(404); res.end()
}).listen(port, '127.0.0.1', () => console.log(`preview on http://127.0.0.1:${port}/ (modes: ?mode=card, ?mode=card&phase=failed)`))
