// Sync every scenario of the demo project and run each one; verifies the 全局前置登录脚本 end to end.
import { createService } from '../lib/service.js'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const DEMO = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'shop-admin-demo')
const root = DEMO
const service = createService()
const workbench = service.workbench(root)
const failures = []
for (const scenario of workbench.scenarios) {
  const synced = await service.sync({ root, path: scenario.path })
  if (!synced.ok) {
    console.log(`${scenario.summary.title}: SYNC FAILED (${synced.stage})`)
    console.log('  ', JSON.stringify(synced.problems ?? synced.validation).slice(0, 400))
    failures.push(scenario.path)
    continue
  }
  const run = await service.run({ root, path: scenario.path })
  if (!run.ok || run.stage !== 'run') {
    console.log(`${scenario.summary.title}: RUN FAILED\n  ${JSON.stringify(run).slice(0, 400)}`)
    failures.push(scenario.path)
    continue
  }
  const steps = run.steps.map((step) => `${step.name}:${step.code ?? '-'}${step.status === 'passed' ? '' : '!'}`).join(' -> ')
  const loginStepGone = !run.steps.some((step) => step.name === '登录')
  console.log(`${scenario.summary.title}: ${run.passed}/${run.passed + run.failed} passed, 断言 ${run.assertions?.total ?? '?'} 条 — ${steps}${loginStepGone ? '  [登录已前置]' : '  [仍有登录步骤!]'}`)
  if (run.failed > 0) failures.push(scenario.path)
}
console.log(failures.length ? `\nFAILURES: ${failures.join(', ')}` : '\nALL GREEN')
process.exit(failures.length ? 1 : 0)
