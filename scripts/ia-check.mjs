// Verify the simplified tab IA: mount per persisted tab, switch via primary tabs and the More menu; no hang, no crash.
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const storeRequire = createRequire(import.meta.url)
const jsdomRequire = createRequire(import.meta.url)
const DEMO = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'shop-admin-demo')
const root = DEMO
const workbench = (await import('../lib/service.js')).createService().workbench(root)
console.log('workbench: scenarios', workbench.scenarios.length, 'suites', workbench.suites.length, 'cases', workbench.cases.length)

const TABS = ['scenario', 'e2e', 'suite', 'case', 'data', 'report', 'resource']
const results = []
for (const tab of TABS) {
  const watchdog = setTimeout(() => { console.log(`${tab}: HANG`); process.exit(42) }, 15_000)
  try {
    const { JSDOM } = jsdomRequire('jsdom')
    const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' })
    globalThis.window = dom.window
    globalThis.document = dom.window.document
    globalThis.localStorage = dom.window.localStorage
    globalThis.HTMLElement = dom.window.HTMLElement
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    dom.window.localStorage.setItem('dsh-api-test.tab', tab)
    const React = storeRequire('react')
    const { createRoot } = storeRequire('react-dom/client')
    const { act } = storeRequire('react-dom/test-utils')
    let descriptor
    dom.window.__ModuleLoader__ = { load: (m) => { descriptor = m } }
    globalThis.__ModuleLoader__ = dom.window.__ModuleLoader__
    await import(new URL(`../client.js?tab=${tab}`, import.meta.url).href)
    const registration = descriptor.factory((name) => storeRequire(name))
    const replies = {
      '/dsh-api-test/workbench': { ok: true, ...workbench },
      '/dsh-api-test/projects': { ok: true, projects: [{ name: 'shop-admin', root, roles: ['frontend'], apifox: '9159398' }] },
      '/dsh-api-test/history': { ok: true, history: [] },
      '/dsh-api-test/e2e': { ok: true, files: [], dir: 'api-tests/e2e' },
      '/dsh-api-test/reports': { ok: true, items: [], page: 1 },
      '/dsh-api-test/resources': { ok: true, items: [] },
    }
    dom.window.fetch = async (url) => {
      const value = replies[url.split('?')[0]]
      if (value === undefined) throw new Error('unexpected ' + url)
      console.log(`  [fetch] ${url.split('?')[0]}`)
      return { status: 200, text: async () => JSON.stringify(value) }
    }
    globalThis.fetch = dom.window.fetch
    const t = (key, params = {}) => key.replace(/\{(\w+)\}/g, (_, n) => String(params[n] ?? ''))
    const rootEl = dom.window.document.getElementById('root')
    const reactRoot = createRoot(rootEl)
    await act(async () => { reactRoot.render(React.createElement(registration.components.ScenarioPanel, { sessionId: 's', t, openDemo: () => {} })) })
    const tabButtons = [...rootEl.querySelectorAll('.dat-tabs > .dat-tab, .dat-tabs > .dat-anchor > .dat-tab')]
    const primaryCount = [...rootEl.querySelectorAll('.dat-tabs > .dat-tab')].filter((node) => !node.closest('.dat-anchor')).length
    const moreButton = [...rootEl.querySelectorAll('[aria-haspopup="menu"]')].find((node) => node.getAttribute('aria-label') === 'moreTabs')
    let menuOpens = false
    if (moreButton) {
      await act(async () => { moreButton.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
      menuOpens = rootEl.querySelectorAll('.dat-menu-row').length === 5
      if (!menuOpens) console.log(`  debug: aria-expanded=${moreButton.getAttribute('aria-expanded')}, menus=${rootEl.querySelectorAll('.dat-menu').length}, rows=${rootEl.querySelectorAll('.dat-menu-row').length}`)
    }
    const ok = primaryCount === 2 && menuOpens && rootEl.querySelectorAll('.dat-alert[role="alert"]').length === 0
    results.push(ok)
    console.log(`${ok ? 'PASS' : 'FAIL'}  tab=${tab}: primary tabs=${primaryCount}, menu rows=${menuOpens ? 5 : 0}, alerts=${rootEl.querySelectorAll('.dat-alert[role="alert"]').length}`)
  } catch (error) {
    results.push(false)
    console.log(`FAIL  tab=${tab}: ${String(error?.message ?? error).slice(0, 160)}`)
    console.log('STACK:', error?.stack ?? '(none)')
  } finally {
    clearTimeout(watchdog)
  }
}
const failed = results.filter((ok) => !ok).length
console.log(`\n${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
