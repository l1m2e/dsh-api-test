// One-off migration: strip login steps and ADMIN_* variable declarations from every scenario YAML,
// now that login lives in project.yaml's auth section and runs pre-run via the plugin.
import { readdirSync } from 'node:fs'
import { loadScenario, saveScenario } from '../lib/ir.js'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const DEMO = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'shop-admin-demo')
const root = DEMO
const dir = `${root}/api-tests/scenarios`
for (const name of readdirSync(dir).filter((file) => file.endsWith('.yaml') || file.endsWith('.yml'))) {
  const scenario = loadScenario(`${dir}/${name}`)
  const before = scenario.steps.length
  const isLogin = (step) => step.operation === 'login' || (step.method === 'POST' && /\/(auth\/)?login$/i.test(step.path))
  scenario.steps = scenario.steps.filter((step) => !isLogin(step))
  scenario.variables = scenario.variables.filter((variable) => !/^ADMIN_(USER|PASSWORD)$/.test(variable.name))
  saveScenario(`${dir}/${name}`, scenario)
  console.log(`${name}: steps ${before} -> ${scenario.steps.length}, variables ${scenario.variables.map((v) => v.name).join(',') || 'none'}`)
}
