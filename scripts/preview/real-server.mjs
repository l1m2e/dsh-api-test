// Preview page that mounts the REAL panel with the REAL workbench payload, so the browser check sees exactly what the user sees.
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { createReadStream, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const storeRequire = createRequire(import.meta.url)
const reactDir = join(storeRequire.resolve('react/package.json'), '..')
const domRequire = createRequire(import.meta.url)
const reactDomDir = join(domRequire.resolve('react-dom/package.json'), '..')
const pluginDir = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const DEMO = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..', '..', '..', 'shop-admin-demo')
const root = DEMO
const { createService } = await import('../../lib/service.js')
const workbench = createService().workbench(root)
const history = readFileSync(join(root, 'api-tests/.apifox/history/order-ship-flow.jsonl'), 'utf8').trim().split('\n')
  .map((line) => { try { return JSON.parse(line) } catch { return null } })
  .filter(Boolean).slice(-3).reverse()

const html = `<!doctype html><html lang="zh"><head><meta charset="utf-8"><title>real panel</title>
<style>
:root[data-theme='light']{--dsw-alias-label-primary:#1f1f23;--dsw-alias-label-secondary:#6b6b72;--dsw-alias-label-tertiary:#9a9aa2;--dsw-alias-label-primary-foreground:#fff;--dsw-alias-bg-module-platform:#f7f7f8;--dsw-alias-bg-layer-1:#fff;--dsw-alias-bg-skeleton:#ececf0;--dsw-alias-border-l1:#e6e6ea;--dsw-alias-border-l2:#d9d9de;--dsw-alias-border-l3:#c4c4cc;--dsw-alias-interactive-bg-hover:#f2f2f4;--dsw-alias-interactive-bg-active:#e9e9ec;--dsw-alias-button-primary-fill:#6366f1;--dsw-alias-button-primary-hover:#4f46e5;--dsw-alias-state-business-primary:#6366f1;--dsw-specific-menu:#fff;--dsw-focus-ring-color:#6366f1}
/* ?theme=light swaps in a day-mode palette so both surfaces can be checked. */:root{--dsw-alias-label-primary:#e6e6e6;--dsw-alias-label-secondary:#9a9a9a;--dsw-alias-label-tertiary:#6e6e76;--dsw-alias-label-primary-foreground:#1b1b1f;--dsw-alias-bg-module-platform:#2a2a2e;--dsw-alias-bg-layer-1:#1b1b1f;--dsw-alias-bg-skeleton:#3a3a40;--dsw-alias-border-l1:#2f2f34;--dsw-alias-border-l2:#3a3a40;--dsw-alias-border-l3:#4a4a52;--dsw-alias-interactive-bg-hover:#26262a;--dsw-alias-interactive-bg-active:#1f1f23;--dsw-alias-button-primary-fill:#f0f0f3;--dsw-alias-button-primary-hover:#fff;--dsw-alias-state-business-primary:#7aa2ff;--dsw-specific-menu:#303136a3;--dsw-radius-xs:4px;--dsw-radius-sm:8px;--dsw-radius-md:12px;--ds-font-family-code:ui-monospace,Consolas,monospace;--dsw-focus-ring-color:#7aa2ff;--dsw-menu-surface-fill:#303136a3;--dsw-menu-backdrop-filter:blur(24px) saturate(1.4)}
body{margin:0;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:13px/1.55 -apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
#side{position:fixed;top:0;right:0;bottom:0;width:720px;border-left:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1)}
</style></head><body><div id="side"></div>
<script>if (new URLSearchParams(location.search).get('theme') === 'light') document.documentElement.dataset.theme = 'light'</script>
<script src="/react.js"></script><script src="/react-dom.js"></script>
<script>
window.__ModuleLoader__ = { load: (m) => { window.__module = m } }
const reply = (v) => ({ status: 200, text: async () => JSON.stringify(v) })
window.fetch = async (url) => {
  const p = url.split('?')[0]
  if (p === '/dsh-api-test/workbench') return reply({ ok: true, ...${JSON.stringify(workbench)} })
  if (p === '/dsh-api-test/projects') return reply({ ok: true, projects: [{ name: 'shop-admin', root: ${JSON.stringify(root)}, roles: ['frontend','backend'], apifox: '9159398' }] })
  if (p === '/dsh-api-test/history') return reply({ ok: true, history: ${JSON.stringify(history)} })
  if (p === '/dsh-api-test/e2e') return reply({ ok: true, files: [], dir: 'api-tests/e2e' })
  if (p === '/dsh-api-test/reports') return reply({ ok: true, items: [], page: 1 })
  if (p === '/dsh-api-test/resources') return reply({ ok: true, items: [] })
  if (p === '/dsh-api-test/action') return reply({ ok: true })
  throw new Error('unexpected ' + p)
}
</script>
<script src="/client.js"></script>
<script>
const mod = window.__module.factory((n) => (n === 'react' ? window.React : window[n]))
let zhDict = {}
const ctx = { effect: (fn) => fn(), locale: { bind: () => (k, p = {}) => (zhDict[k] ?? k).replace(/\\{(\\w+)\\}/g, (_, n) => p[n] ?? ''), register: (ns, d) => { zhDict = d.zh; return () => {} } }, actionCards: { register: () => () => {} }, sidebarRightTabs: { register: () => () => {} }, uiWorkspace: {}, slots: { inject: (_n, fn) => { fn(); return () => {} }, register: (o, C) => { window.__panel = C; return () => {} } } }
mod.apply(ctx)
ReactDOM.createRoot(document.getElementById('side')).render(React.createElement(window.__panel, { sessionId: 's', t: ctx.locale.bind(), openDemo: () => {} }))
</script></body></html>`

createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname
  const send = (file, type) => { res.writeHead(200, { 'content-type': type }); createReadStream(file).pipe(res) }
  if (path === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(html); return }
  if (path === '/react.js') return send(join(reactDir, 'umd', 'react.development.js'), 'text/javascript')
  if (path === '/react-dom.js') return send(join(reactDomDir, 'umd', 'react-dom.development.js'), 'text/javascript')
  if (path === '/client.js') return send(join(pluginDir, 'client.js'), 'text/javascript')
  res.writeHead(404); res.end()
}).listen(5177, '127.0.0.1', () => console.log('real panel on http://127.0.0.1:5177/'))
