import assert from 'node:assert/strict'
import test from 'node:test'

import { __test, normalizeConfig, proxyBaseURL } from '../lib/index.js'

test('normalizes the safe loopback defaults', () => {
  const config = normalizeConfig({ workDir: 'C:\\tmp\\turbo-test' })
  assert.equal(config.host, '127.0.0.1')
  assert.equal(config.port, 18888)
  assert.equal(config.apiKeyEnv, 'DEEPSEEK_API_KEY')
  assert.equal(proxyBaseURL(config), 'http://127.0.0.1:18888/v1')
})

test('rejects a non-loopback bind', () => {
  assert.throws(
    () => normalizeConfig({ host: '0.0.0.0' }),
    /locked to 127\.0\.0\.1/,
  )
})

test('rejects invalid ports and credential references', () => {
  assert.throws(() => normalizeConfig({ port: 0 }), /port must be/)
  assert.throws(() => normalizeConfig({ port: 65536 }), /port must be/)
  assert.throws(
    () => normalizeConfig({ apiKeyEnv: 'not-valid!' }),
    /environment-variable-shaped/,
  )
})

test('publishes the two configured verified model ids', () => {
  assert.deepEqual([...__test.EXPECTED_MODELS], [
    'deepseek/deepseek-v4-flash',
    'deepseek/deepseek-v4-pro',
  ])
})
