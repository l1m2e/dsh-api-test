// Validate → sync → run every v2 scenario, twice for product-manage-flow (the {{$timestamp}} name must stay unique).
import { createService } from '../../plugin/lib/service.js'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const DEMO = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'shop-admin-demo')
const root = DEMO
const scenarios = ['product-manage-flow', 'dashboard-flow', 'order-refund-flow', 'order-cancel-flow']
const service = createService()
const failures = []
for (const name of scenarios) {
  const validate = await service.validate({ root, path: name })
  if (!validate.ok) {
    console.log(`${name}: VALIDATE FAILED\n  ${validate.problems.join('\n  ')}`)
    failures.push(name)
    continue
  }
  const synced = await service.sync({ root, path: name })
  if (!synced.ok) {
    console.log(`${name}: SYNC FAILED (${synced.stage})\n  ${JSON.stringify(synced.problems ?? synced.validation).slice(0, 500)}`)
    failures.push(name)
    continue
  }
  const rounds = name === 'product-manage-flow' ? 2 : 1
  for (let round = 1; round <= rounds; round++) {
    const run = await service.run({ root, path: name })
    if (!run.ok || run.stage !== 'run') {
      console.log(`${name}: RUN FAILED\n  ${JSON.stringify(run).slice(0, 500)}`)
      failures.push(name)
      continue
    }
    const steps = run.steps.map((step) => `${step.name}:${step.code ?? '-'}${step.status === 'passed' ? '' : '!'}`).join(' ')
    console.log(`${name} (run ${round}): ${run.passed}/${run.passed + run.failed} passed, ${run.assertions?.total ?? '?'} assertions — ${steps}`)
    if (run.failed > 0) failures.push(`${name}#${round}`)
  }
}
console.log(failures.length ? `\nFAILURES: ${failures.join(', ')}` : '\nALL GREEN')
process.exit(failures.length ? 1 : 0)
