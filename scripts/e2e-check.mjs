// Verify the plugin's E2E runner end-to-end: list, run all specs, print the compact results.
import { createE2eManager } from '../lib/e2e.js'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const DEMO = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'shop-admin-demo')
const root = DEMO
const manager = createE2eManager()
const list = manager.list({ root })
console.log('specs:', list.files.join(', '), '| config:', list.dir + '/playwright.config.mjs')
const run = await manager.run({ root })
console.log(`stats: ${run.stats.expected} passed, ${run.stats.unexpected} failed, ${run.stats.skipped} skipped, ${run.durationMs} ms`)
for (const test of run.tests) {
  console.log(`${test.ok ? 'PASS' : 'FAIL'}  ${test.title} (${test.duration} ms)${test.error ? `\n      ${String(test.error).split('\n')[0]}` : ''}`)
}
process.exit(run.stats.unexpected > 0 ? 1 : 0)
