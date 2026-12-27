// Offline regression check: Desktop can start the bundled CLI without global node/npm/apifox.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createService } from '../lib/service.js'
import { ensureCli, findCli, parseCliJson, runCli } from '../lib/apifox.js'

const originalPath = process.env.PATH
try {
  process.env.PATH = ''
  assert.match(findCli(), /apifox-cli[\\/]bin[\\/]cli\.js$/)
  console.log('PASS bundled CLI resolves with empty PATH')
  const version = await ensureCli()
  assert.match(version, /2\.2\.12/)
  console.log(`PASS bundled CLI starts with empty PATH: ${version}`)
  const { stdout } = await runCli(['cli-schema', 'get', 'test-scenario-create'])
  const schema = parseCliJson(stdout)
  assert.equal(typeof schema, 'object')
  assert.ok(schema && Object.keys(schema).length)
  console.log('PASS offline CLI schema command returns JSON')
  const workbench = createService().workbench(fileURLToPath(new URL('../../shop-admin-demo', import.meta.url)))
  assert.equal(workbench.cliAvailable, true)
  console.log('PASS workbench and CLI execution agree')
} finally {
  if (originalPath === undefined) delete process.env.PATH
  else process.env.PATH = originalPath
}
