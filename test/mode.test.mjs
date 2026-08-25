import assert from 'node:assert/strict'
import test from 'node:test'

import {
  TURBO_FLASH,
  TURBO_PRO,
  TURBO_PROVIDER,
  TURBO_VISION,
  apply,
  isVisionModel,
  mapTurboModel,
  routeTurboConfig,
} from '../preset/turbo-agent/turbo-agent-mode.mjs'

test('maps all three official model ids to TurboAgent wire ids', () => {
  assert.equal(mapTurboModel('deepseek-v4-flash'), TURBO_FLASH)
  assert.equal(mapTurboModel('DeepSeek-V4-Pro'), TURBO_PRO)
  assert.equal(mapTurboModel('DeepSeek-V4-Flash-Vision-Exp'), TURBO_VISION)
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

test('Vision uses the hidden TurboAgent route', () => {
  const original = {
    provider: 'deepseek-official',
    model: 'deepseek-v4-flash-vision-exp',
    reasoningEffort: 'high',
  }
  assert.equal(isVisionModel(original.model), true)
  assert.deepEqual(routeTurboConfig(original), {
    provider: TURBO_PROVIDER,
    model: TURBO_VISION,
  })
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

  const visionAssembly = await listeners.get('system-prompt/assemble')(
    {},
    {},
    async () => ({ variables: { provider: 'deepseek-official', model: 'deepseek-v4-flash-vision-exp' } }),
  )
  assert.equal(visionAssembly.variables.provider, TURBO_PROVIDER)
  assert.equal(visionAssembly.variables.model, TURBO_VISION)
})
