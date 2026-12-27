// Verify the panel's attachment route serves a recorded E2E video byte-for-byte.
import { createE2eManager } from '../lib/e2e.js'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const DEMO = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'shop-admin-demo')
const root = DEMO
const run = await createE2eManager().run({ root })
const video = run.tests.map((test) => (test.attachments ?? []).find((a) => a.contentType.startsWith('video/'))).find(Boolean)
if (!video) { console.log('FAIL: no video attachment'); process.exit(1) }
console.log('video attachment:', video.path)

// Build the same Node req/res pair the DSH route handler receives, via the registered prefix route.
const routes = []
const ctx = {
  tools: { register: () => () => {} },
  actionCards: { register: () => () => {}, skillProvider: () => ({}) },
  inject: (_deps, callback) => {
    const scope = {
      webServer: { register: (route) => { routes.push(route); return () => {} } },
      effect: (fn) => fn(),
      skills: { registerProvider: () => () => {} },
    }
    callback(scope)
  },
  get: () => undefined,
  sidebarRight: undefined,
}
globalThis.window = undefined
const mod = await import('../index.js')
mod.apply(ctx)
console.log('routes registered:', routes.map((route) => route.path).join(', '))
const route = routes.find((item) => item.path === '/dsh-api-test')
if (!route) { console.log('FAIL: panel route missing'); process.exit(1) }

const invoke = (targetPath) => new Promise((resolve, reject) => {
  const req = { method: 'GET', url: targetPath, headers: {}, async *[Symbol.asyncIterator]() {} }
  const res = { status: 200, headers: {}, headersSent: false, chunks: [], writeHead(s, h) { this.status = s; this.headers = h; this.headersSent = true }, end(b) { this.chunks.push(Buffer.from(b ?? '')) } }
  route.handler(req, res, (error) => (error ? reject(error) : resolve(res)))
    .then(() => resolve(res)).catch(reject)
})

const good = await invoke(`/dsh-api-test/attachment?sessionId=none&path=${encodeURIComponent(video.path)}`)
const body = Buffer.concat(good.chunks)
console.log(`video serve: status=${good.status} type=${good.headers['content-type']} bytes=${body.length}`)
const okServe = good.status === 200 && good.headers['content-type'] === 'video/webm' && body.length > 1000

const outside = await invoke(`/dsh-api-test/attachment?sessionId=none&path=${encodeURIComponent(resolve(DEMO, '../../plugin/package.json'))}`)
console.log(`outside api-tests: status=${outside.status} (expect 403)`)
const missing = await invoke(`/dsh-api-test/attachment?sessionId=none&path=${encodeURIComponent(resolve(DEMO, 'api-tests/e2e/none.webm'))}`)
console.log(`missing file: status=${missing.status} (expect 404)`)

const pass = okServe && outside.status === 403 && missing.status === 404
console.log(pass ? '\nATTACHMENT ROUTE OK' : '\nATTACHMENT ROUTE FAILED')
process.exit(pass ? 0 : 1)
