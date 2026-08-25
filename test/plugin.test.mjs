import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { __test, normalizeConfig, proxyBaseURL, readModeSettings } from '../lib/index.js'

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

test('reads mode candidates and common reasoning effort', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-turbo-settings-'))
  const path = join(directory, 'turbo-agent.yaml')
  writeFileSync(path, `backend:
  models:
    - name: deepseek/deepseek-v4-flash
      num_candidates: 5
      thinking: low
    - name: deepseek/deepseek-v4-pro
      num_candidates: 3
      thinking: low
`)
  try {
    assert.deepEqual(readModeSettings(path), {
      flashCandidates: 5,
      proCandidates: 3,
      reasoningEffort: 'low',
    })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
