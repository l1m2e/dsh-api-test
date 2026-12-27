// 批量无损 JSON 检查：对全部 service 输出做与宿主 snapshotJsonValue 等价的校验，报告违规路径。
import { pathToFileURL } from 'node:url'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
const svcMod = await import('../lib/service.js')
const svc = svcMod.createService()
const DEMO = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'shop-admin-demo')
const root = DEMO

const reject = (v, path) => {
  if (v === null) return null
  if (typeof v === 'boolean' || typeof v === 'string') return null
  if (typeof v === 'number') return (!Number.isFinite(v) || Object.is(v, -0)) ? `${path}(-0/nonfinite)` : null
  if (typeof v !== 'object') return `${path}(scalar ${typeof v})`
  if (Array.isArray(v)) {
    if (Object.getPrototypeOf(v) !== Array.prototype) return `${path}(array proto)`
    if (Reflect.ownKeys(v).length !== v.length + 1) return `${path}(sparse)`
    for (let i = 0; i < v.length; i++) {
      const bad = reject(v[i], `${path}[${i}]`)
      if (bad) return bad
    }
    return null
  }
  const proto = Object.getPrototypeOf(v)
  if (proto !== Object.prototype && proto !== null) return `${path}(proto)`
  for (const k of Reflect.ownKeys(v)) {
    if (typeof k !== 'string' || !Object.prototype.propertyIsEnumerable.call(v, k)) return `${path}(key ${String(k)})`
  }
  for (const k of Object.keys(v)) {
    const bad = reject(v[k], `${path}.${k}`)
    if (bad) return bad
  }
  return null
}

const probes = []
probes.push(['discover', () => svc.discover({ root })])
probes.push(['validate scenario', () => svc.validate({ root, path: 'order-ship-flow' })])
probes.push(['validate suite', () => svc.validate({ root, path: 'smoke-suite' })])
probes.push(['validate case', () => svc.validate({ root, path: 'login-ok' })])
probes.push(['workbench', () => svc.workbench(root)])
probes.push(['history scenario', () => Promise.resolve({ ok: true, history: svc.history({ root, path: 'api-tests/scenarios/order-ship-flow.yaml', kind: 'scenario' }) })])
probes.push(['history suite', () => Promise.resolve({ ok: true, history: svc.history({ root, path: suitePath(), kind: 'suite' }) })])
probes.push(['reports', () => svc.reports({ root, page: 1, perPage: 5 })])
probes.push(['resources environments', () => svc.resources({ root, type: 'environments' })])
probes.push(['schedules', () => svc.schedules({ root, page: 1 })])

function suitePath() {
  return 'api-tests/suites/smoke-suite.yaml'
}

for (const [name, probe] of probes) {
  try {
    const result = await probe()
    const bad = reject(result, 'root')
    console.log(`${name}: ${bad ?? 'OK'}`)
  } catch (error) {
    console.log(`${name}: THREW ${String(error?.message ?? error).slice(0, 140)}`)
  }
}
