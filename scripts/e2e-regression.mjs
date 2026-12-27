import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createE2eManager } from '../lib/e2e.js'
import { runE2eProcess } from '../lib/e2e-process.js'

function fakeProcess(pid) {
  return Object.assign(new EventEmitter(), { pid, stdout: new PassThrough(), stderr: new PassThrough(), unref() {}, kill() {} })
}
// A child that never emits exit/close, and a failed tree-killer, must still settle.
const started = Date.now()
const hanging = await runE2eProcess({ executable: 'fake', args: [], timeoutMs: 20 }, {
  platform: 'win32', spawn(command) {
    const child = fakeProcess(command === 'taskkill' ? 12 : 11)
    if (command === 'taskkill') queueMicrotask(() => child.emit('error', new Error('killer unavailable')))
    return child
  },
})
assert.equal(hanging.timedOut, true)
assert.match(hanging.cleanupError, /killer unavailable/)
assert.ok(Date.now() - started < 1000)
console.log('PASS watchdog returns even without process exit and with failed cleanup')

const draining = await runE2eProcess({ executable: 'fake', args: [], timeoutMs: 1000 }, {
  platform: 'win32', spawn() {
    const child = fakeProcess(13)
    queueMicrotask(() => { child.stdout.write('report'); child.emit('exit', 1, null) })
    return child
  },
})
assert.equal(draining.code, 1)
assert.equal(draining.stdout, 'report')
console.log('PASS exit returns even when inherited pipes never close')

const killed = await runE2eProcess({ executable: process.execPath, args: ['-e', 'setInterval(() => {}, 1000)'], env: process.env, timeoutMs: 300 })
assert.equal(killed.timedOut, true)
assert.equal(killed.cleanupError, undefined)
console.log('PASS watchdog terminates a real owned process tree')

const root = mkdtempSync(join(tmpdir(), 'dsh-e2e-regression-'))
try {
  const dir = join(root, 'api-tests', 'e2e')
  mkdirSync(dir, { recursive: true })
  const originalConfig = "export default { timeout: 250, retries: 3, workers: 2, use: { video: 'off' } }\n"
  writeFileSync(join(dir, 'playwright.config.mjs'), originalConfig)
  writeFileSync(join(dir, 'failure.spec.js'), "const { test, expect } = require('@playwright/test')\ntest('business changed', async () => { console.log('output { is not JSON }'); expect(1).toBe(2) })\ntest('navigation never completes', async () => { await new Promise(() => {}) })\n")
  const manager = createE2eManager({ timeoutMs: 15000 })
  for (let iteration = 1; iteration <= 2; iteration++) {
    const report = await manager.run({ root, path: 'api-tests/e2e/failure.spec.js' })
    assert.equal(report.ok, true)
    assert.equal(report.stats.unexpected, 1)
    assert.equal(report.stats.skipped, 1)
    assert.equal(report.tests.length, 2)
    assert.equal(report.tests[1].status, 'skipped')
    assert.equal(report.tests[1].ok, false)
    assert.deepEqual(report.runErrors, [])
    assert.match(report.tests[0].error, /Expected: 2/)
    console.log(`PASS repeat ${iteration}: first failure stops the run and skips subsequent tests`)
  }
  writeFileSync(join(dir, 'timeout.spec.js'), "const { test } = require('@playwright/test')\ntest('step never completes', async () => { await new Promise(() => {}) })\ntest('must be skipped', () => { throw new Error('must not execute') })\n")
  const timeout = await manager.run({ root, path: 'api-tests/e2e/timeout.spec.js' })
  assert.equal(timeout.tests[0].status, 'timedOut')
  assert.equal(timeout.tests[1].status, 'skipped')
  assert.equal(timeout.stats.unexpected, 1)
  assert.equal(timeout.stats.skipped, 1)
  console.log('PASS timeout also stops the run and skips subsequent tests')
  writeFileSync(join(dir, 'syntax.spec.js'), 'broken syntax ! ! !\n')
  const syntax = await manager.run({ root, path: 'api-tests/e2e/syntax.spec.js' })
  assert.equal(syntax.ok, true)
  assert.ok(syntax.stats.unexpected > 0)
  assert.match(syntax.tests[0].error, /SyntaxError|Unexpected/)
  console.log('PASS invalid spec returns a visible run failure')
  writeFileSync(join(dir, 'pass.spec.js'), "const { test, expect } = require('@playwright/test')\ntest('passes', () => expect(1).toBe(1))\ntest.skip('skipped by author', () => {})\n")
  const passing = await manager.run({ root, path: 'api-tests/e2e/pass.spec.js' })
  assert.equal(passing.stats.expected, 1)
  assert.equal(passing.stats.unexpected, 0)
  assert.equal(passing.stats.skipped, 1)
  assert.equal(passing.tests[1].status, 'skipped')
  assert.equal(passing.tests[1].ok, false)
  console.log('PASS passing and skipped cases preserve their separate statuses')
  assert.equal(readFileSync(join(dir, 'playwright.config.mjs'), 'utf8'), originalConfig)
  assert.equal(readdirSync(dir).some(name => name.startsWith('.dsh-run-')), false)
  console.log('PASS original config remains intact and temporary policy overlays are removed')
} finally {
  // This exact directory was uniquely created by this test.
  rmSync(root, { recursive: true, force: true })
}
