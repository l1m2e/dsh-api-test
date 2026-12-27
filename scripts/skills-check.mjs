// Offline contract check: packaged skills remain available with card recommendations off.
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Script } from 'node:vm'
import { parse as parseYaml } from 'yaml'
import { apply } from '../index.js'
import { ScenarioSchema, lintScenario } from '../lib/ir.js'

function mount() {
  const providers = new Map()
  const disposers = []
  let cardKind
  apply({
    tools: { register() {} },
    actionCards: {
      register(kind) { cardKind = kind },
      skillProvider() { throw new Error('Test skills must not depend on card recommendations') },
    },
    inject(dependencies, callback) {
      if (!dependencies.includes('skills')) return
      callback({
        skills: {
          registerProvider(create) {
            assert.equal(typeof create, 'function', 'DSH expects a provider factory')
            const controller = new AbortController()
            const provider = create({ signal: controller.signal, invalidate() {} })
            assert.ok(!providers.has(provider.name), 'Provider names must be unique')
            providers.set(provider.name, provider)
            const dispose = () => { providers.delete(provider.name); controller.abort() }
            disposers.push(dispose)
            return dispose
          },
        },
      })
    },
  })
  return { providers, cardKind, dispose: () => disposers.reverse().forEach((dispose) => dispose()) }
}

for (let cycle = 0; cycle < 2; cycle += 1) {
  const instance = mount()
  assert.equal(instance.providers.size, 1)
  const provider = instance.providers.get('dsh-api-test')
  const candidates = await provider.list({})
  assert.deepEqual(candidates.map((candidate) => candidate.name), ['api-test', 'e2e-test'])
  for (const candidate of candidates) {
    assert.deepEqual(candidate.invocation, { modelInvocable: true, userInvocable: true })
    assert.equal(candidate.source, 'bundled')
    assert.equal(candidate.provider, provider.name)
    assert.ok(existsSync(candidate.path))
    assert.equal(candidate.resourceBase.kind, 'directory')
    const skill = await provider.get(candidate, {})
    assert.equal(skill.content, readFileSync(candidate.path, 'utf8'))
    assert.ok(skill.content.includes('api_test_discover'))
    assert.equal(skill.rank, undefined)
    assert.equal(skill.locator, undefined)
    if (candidate.name === 'api-test') {
      const block = skill.content.match(/```action-card\s*\n([\s\S]*?)\n```/)
      assert.ok(block, 'Scenario skill must offer a complete action-card example')
      const card = JSON.parse(block[1])
      assert.equal(card.action, instance.cardKind.action)
      assert.ok(instance.cardKind.details.safeParse(card.details).success)
      const reference = skill.content.split('## IR 参考')[1]?.match(/```yaml\s*\n([\s\S]*?)\n```/)
      assert.ok(reference, 'Scenario skill must include a usable YAML reference')
      const scenario = ScenarioSchema.parse(parseYaml(reference[1]))
      assert.deepEqual(lintScenario(scenario), [])
      assert.deepEqual(scenario.steps.map((step) => step.operation), ['login', 'createOrder', 'payOrder', 'shipOrder'])
    } else {
      assert.ok(skill.content.includes('api_test_e2e'))
      assert.ok(skill.content.includes('@guide'))
      const reference = [...skill.content.matchAll(/```js\s*\n([\s\S]*?)\n```/g)]
        .find((block) => block[1].includes("require('@playwright/test')"))
      assert.ok(reference, 'E2E skill must include a JavaScript reference')
      new Script(reference[1], { filename: 'skill-reference.spec.cjs' })
    }
  }
  assert.equal(await provider.get({ ...candidates[0], locator: '../package.json' }, {}), undefined)
  await assert.rejects(provider.list({ signal: AbortSignal.abort() }))
  await assert.rejects(provider.get(candidates[0], { signal: AbortSignal.abort() }))
  instance.dispose()
  assert.equal(instance.providers.size, 0, 'Unloading the plugin removes its skills')
}

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
assert.ok(manifest.files.includes('skills'), 'Published packages must include both skill bodies')
console.log('PASS: both packaged skills list, load, cancel, unload and reload without card recommendations')
console.log('PASS: scenario action-card example matches the registered schema')
console.log('PASS: scenario YAML reference validates and E2E JavaScript reference compiles')
console.log(`Skill directory: ${fileURLToPath(new URL('../skills/', import.meta.url))}`)
