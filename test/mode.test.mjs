import assert from 'node:assert/strict'
import test from 'node:test'

import {
  TURBO_FLASH,
  TURBO_PRO,
  TURBO_PROVIDER,
  apply,
  mapTurboModel,
  routeTurboConfig,
} from '../preset/turbo-agent/turbo-agent-mode.mjs'

test('maps ordinary Flash and Pro model ids to TurboAgent wire ids', () => {
  assert.equal(mapTurboModel('deepseek-v4-flash'), TURBO_FLASH)
  assert.equal(mapTurboModel('DeepSeek-V4-Pro'), TURBO_PRO)
  assert.equal(mapTurboModel(TURBO_FLASH), TURBO_FLASH)
  assert.equal(mapTurboModel('unknown'), TURBO_FLASH)
})

test('route override changes provider and clears provider-specific effort', () => {
  assert.deepEqual(
    routeTurboConfig({
      provider: 'deepseek-official',
      model: 'deepseek-v4-pro',
      reasoningEffort: 'max',
      maxTokens: 4096,
    }),
    {
      provider: TURBO_PROVIDER,
      model: TURBO_PRO,
      maxTokens: 4096,
    },
  )
})

test('preset listeners override prompt variables and request config', async () => {
  const listeners = new Map()
  apply({ on(name, callback) { listeners.set(name, callback) } })
  const assembled = await listeners.get('system-prompt/assemble')(
    {},
    {},
    async () => ({ variables: { model: 'deepseek-v4-pro', cwd: 'C:/work' } }),
  )
  assert.equal(assembled.variables.provider, TURBO_PROVIDER)
  assert.equal(assembled.variables.model, TURBO_PRO)
  assert.equal(assembled.variables.cwd, 'C:/work')

  const routed = await listeners.get('agent/request')(
    {},
    async () => ({ provider: 'deepseek-official', model: 'deepseek-v4-flash', reasoningEffort: 'high' }),
  )
  assert.equal(routed.provider, TURBO_PROVIDER)
  assert.equal(routed.model, TURBO_FLASH)
  assert.equal('reasoningEffort' in routed, false)
})
