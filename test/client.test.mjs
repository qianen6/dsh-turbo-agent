import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

function loadClientBundle(source) {
  let descriptor
  vm.runInNewContext(source, {
    window: {
      __ModuleLoader__: {
        load(value) {
          descriptor = value
        },
      },
    },
  })
  assert.ok(descriptor)
  return descriptor
}

function fakeReact() {
  const state = []
  let stateIndex = 0
  return {
    createElement(type, props, ...children) {
      return { type, props: { ...(props ?? {}), children } }
    },
    reset() {
      stateIndex = 0
    },
    useEffect() {},
    useRef(initial) {
      return { current: initial }
    },
    useState(initial) {
      const index = stateIndex++
      if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial
      return [state[index], (next) => {
        state[index] = typeof next === 'function' ? next(state[index]) : next
      }]
    },
  }
}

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

test('settings page uses the native Harness visual tokens', () => {
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  for (const token of [
    '--dsw-alias-border-l2',
    '--dsw-alias-bg-module-platform',
    '--dsw-alias-button-primary-fill',
    '--dsw-alias-label-tertiary',
  ]) {
    assert.ok(source.includes(token), token)
  }
  assert.doesNotMatch(source, /--dsw-alias-line-border/)
  assert.doesNotMatch(source, /className: 'dta-card'/)
  assert.match(source, /className: 'dta-reasoning-menu'/)
  assert.match(source, /role: 'menuitemradio'/)
  assert.doesNotMatch(source, /className: 'dta-select'/)
})

test('settings.section receives a React component as its second argument', () => {
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  const descriptor = loadClientBundle(source)
  const React = fakeReact()
  const plugin = descriptor.factory((id) => {
    assert.equal(id, 'react')
    return React
  })

  let registration
  const ctx = {
    effect(factory) {
      factory()
    },
    slots: {
      inject(name, factory) {
        assert.equal(name, 'settings.section')
        factory()
      },
      register(options, component) {
        registration = { options, component }
        return () => {}
      },
    },
  }

  plugin.apply(ctx)
  assert.equal(registration.options.id, 'dsh-turbo-agent-settings')
  assert.equal(typeof registration.component, 'function')

  React.reset()
  const tree = registration.component({})
  const elementTypes = []
  const classNames = []
  const text = []
  const visit = (node) => {
    if (node === null || node === undefined || typeof node === 'boolean') return
    if (typeof node === 'string' || typeof node === 'number') {
      text.push(String(node))
      return
    }
    if (Array.isArray(node)) {
      for (const item of node) visit(item)
      return
    }
    elementTypes.push(node.type)
    if (typeof node.props?.className === 'string') classNames.push(node.props.className)
    visit(node.props?.children)
  }
  visit(tree)

  assert.equal(elementTypes.filter((type) => type === 'input').length, 3)
  assert.equal(elementTypes.filter((type) => type === 'select').length, 0)
  assert.equal(classNames.filter((value) => value === 'dta-row').length, 4)
  assert.equal(classNames.filter((value) => value === 'dta-card').length, 0)
  assert.equal(classNames.filter((value) => value === 'dta-reasoning-trigger').length, 1)
  assert.match(text.join(' '), /保存并热重载/)
})
