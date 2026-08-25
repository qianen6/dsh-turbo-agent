import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

test('package exposes a Web client bundle and preset files', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(manifest.exports['./client'], './lib/client.js')
  assert.equal(manifest.dsh.client.platform, 'web')
  assert.ok(manifest.files.includes('preset'))
})

test('client registers a TurboAgent settings section', () => {
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  assert.match(source, /window\.__ModuleLoader__\.load/)
  assert.match(source, /settings\.section/)
  assert.match(source, /Flash 候选并发数/)
  assert.match(source, /Vision 候选并发数/)
  assert.match(source, /visionCandidates/)
  assert.match(source, /reasoningEffort/)
})
