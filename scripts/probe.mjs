// One-off: reproduce round 1 of ia-check without swallowing the error, to get the full stack.
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
const DEMO = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'shop-admin-demo')
const storeRequire = createRequire(import.meta.url)
const jsdomRequire = createRequire(import.meta.url)
const workbench = (await import('../lib/service.js')).createService().workbench(DEMO)
const { JSDOM } = jsdomRequire('jsdom')
const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' })
globalThis.window = dom.window
globalThis.document = dom.window.document
globalThis.localStorage = dom.window.localStorage
globalThis.HTMLElement = dom.window.HTMLElement
globalThis.IS_REACT_ACT_ENVIRONMENT = true
dom.window.localStorage.setItem('dsh-api-test.tab', 'scenario')
const React = storeRequire('react')
const { createRoot } = storeRequire('react-dom/client')
const { act } = storeRequire('react-dom/test-utils')
let descriptor
dom.window.__ModuleLoader__ = { load: (m) => { descriptor = m } }
globalThis.__ModuleLoader__ = dom.window.__ModuleLoader__
await import(new URL('../client.js?probe', import.meta.url).href)
const registration = descriptor.factory((name) => storeRequire(name))
const replies = {
  '/dsh-api-test/workbench': { ok: true, ...workbench },
  '/dsh-api-test/projects': { ok: true, projects: [{ name: 'shop-admin', root: DEMO, roles: ['frontend'], apifox: '9159398' }] },
  '/dsh-api-test/history': { ok: true, history: [] },
  '/dsh-api-test/e2e': { ok: true, files: [], dir: 'api-tests/e2e' },
  '/dsh-api-test/reports': { ok: true, items: [], page: 1 },
  '/dsh-api-test/resources': { ok: true, items: [] },
}
dom.window.fetch = async (url) => {
  console.log('  [fetch]', url.split('?')[0])
  const value = replies[url.split('?')[0]]
  if (value === undefined) throw new Error('unexpected ' + url)
  return { status: 200, text: async () => JSON.stringify(value) }
}
globalThis.fetch = dom.window.fetch
const t = (key) => key
const rootEl = dom.window.document.getElementById('root')
const reactRoot = createRoot(rootEl)
try {
  await act(async () => { reactRoot.render(React.createElement(registration.components.ScenarioPanel, { sessionId: 's', t, openDemo: () => {} })) })
  console.log('mounted ok', rootEl.textContent.length)
} catch (error) {
  console.log('THREW:', error.message)
  console.log(error.stack?.split('\n').slice(0, 8).join('\n') ?? '(no stack)')
}
