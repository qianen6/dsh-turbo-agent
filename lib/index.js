import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  unwatchFile,
  watchFile,
  writeFileSync,
} from 'node:fs'
import { createConnection } from 'node:net'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const name = 'dsh-turbo-agent'
export const inject = ['credentials', 'llm', 'webServer']

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_HOST = '127.0.0.1'
const DEFAULT_PORT = 18888
const DEFAULT_TIMEOUT_MS = 60_000
const DEFAULT_API_KEY_ENV = 'DEEPSEEK_API_KEY'
const EXPECTED_MODELS = Object.freeze([
  'deepseek/deepseek-v4-flash',
  'deepseek/deepseek-v4-pro',
  'deepseek/deepseek-v4-flash-vision-exp',
])
const MODELS = Object.freeze({
  'deepseek/deepseek-v4-flash': 'flashCandidates',
  'deepseek/deepseek-v4-pro': 'proCandidates',
  'deepseek/deepseek-v4-flash-vision-exp': 'visionCandidates',
})
const INTERNAL_MODELS = Object.freeze([
  Object.freeze({
    id: 'deepseek/deepseek-v4-flash',
    contextWindow: 1_000_000,
  }),
  Object.freeze({
    id: 'deepseek/deepseek-v4-pro',
    contextWindow: 1_000_000,
  }),
  Object.freeze({
    id: 'deepseek/deepseek-v4-flash-vision-exp',
    contextWindow: 1_000_000,
    inputModalities: Object.freeze(['text', 'image']),
    imagePixelBudget: 640_000,
    imageMaxBytes: 10 * 1024 * 1024,
  }),
])
const REASONING = new Set(['off', 'low', 'high', 'max'])

function positiveInteger(value, fallback, label, maximum = Number.MAX_SAFE_INTEGER) {
  const resolved = value === undefined ? fallback : Number(value)
  if (!Number.isInteger(resolved) || resolved <= 0 || resolved > maximum) {
    throw new Error(`dsh-turbo-agent: ${label} must be a positive integer no greater than ${maximum}`)
  }
  return resolved
}

export function normalizeConfig(raw = {}) {
  const host = raw.host ?? DEFAULT_HOST
  if (host !== DEFAULT_HOST) {
    throw new Error('dsh-turbo-agent: host is locked to 127.0.0.1')
  }
  const port = positiveInteger(raw.port, DEFAULT_PORT, 'port', 65_535)
  const startupTimeoutMs = positiveInteger(
    raw.startupTimeoutMs,
    DEFAULT_TIMEOUT_MS,
    'startupTimeoutMs',
    300_000,
  )
  const apiKeyEnv = raw.apiKeyEnv ?? DEFAULT_API_KEY_ENV
  if (typeof apiKeyEnv !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(apiKeyEnv)) {
    throw new Error('dsh-turbo-agent: apiKeyEnv must be an environment-variable-shaped name')
  }
  const workDir = resolve(raw.workDir ?? join(homedir(), '.dsh', 'turbo-agent'))
  if (!isAbsolute(workDir)) {
    throw new Error('dsh-turbo-agent: workDir must resolve to an absolute path')
  }
  const python = resolve(
    raw.python ?? join(PACKAGE_ROOT, '.venv', 'Scripts', 'python.exe'),
  )
  const wrapper = resolve(
    raw.wrapper ?? join(PACKAGE_ROOT, 'python', 'supervised_turbo.py'),
  )
  return Object.freeze({
    host,
    port,
    startupTimeoutMs,
    apiKeyEnv,
    workDir,
    python,
    wrapper,
  })
}

export function proxyBaseURL(config) {
  return `http://${config.host}:${config.port}/v1`
}

export function resolveHostDshRoot(argv1 = process.argv[1]) {
  if (typeof argv1 !== 'string' || argv1.length === 0) {
    throw new Error('dsh-turbo-agent: cannot locate the DeepSeek Harness package root')
  }
  const root = resolve(dirname(argv1), '..')
  const manifest = join(root, 'package.json')
  if (!existsSync(manifest)) {
    throw new Error(`dsh-turbo-agent: Harness package manifest is missing: ${manifest}`)
  }
  return root
}

async function importHostPackage(packageName) {
  const path = join(
    resolveHostDshRoot(),
    'node_modules',
    '@deepseek-ai',
    packageName,
    'lib',
    'index.js',
  )
  return await import(pathToFileURL(path).href)
}

function delay(ms) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, ms))
}

function fingerprint(value) {
  return createHash('sha256').update(value).digest('hex')
}

async function portIsOpen(host, port, timeoutMs = 300) {
  return await new Promise((resolvePort) => {
    const socket = createConnection({ host, port })
    let settled = false
    const finish = (result) => {
      if (settled) return
      settled = true
      socket.destroy()
      resolvePort(result)
    }
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
  })
}

async function readHealth(config, timeoutMs = 2_000) {
  const signal = AbortSignal.timeout(timeoutMs)
  const response = await fetch(`${proxyBaseURL(config)}/models`, { signal })
  if (!response.ok) throw new Error(`health endpoint returned HTTP ${response.status}`)
  const payload = await response.json()
  const ids = new Set(
    Array.isArray(payload?.data)
      ? payload.data.map((entry) => entry?.id).filter((id) => typeof id === 'string')
      : [],
  )
  for (const expected of EXPECTED_MODELS) {
    if (!ids.has(expected)) throw new Error(`health endpoint omitted model ${expected}`)
  }
  return payload
}

export function readModeSettings(configPath) {
  const text = readFileSync(configPath, 'utf8')
  const result = {
    flashCandidates: undefined,
    proCandidates: undefined,
    visionCandidates: undefined,
    reasoningEffort: undefined,
  }
  let currentModel
  const efforts = new Set()
  for (const line of text.split(/\r?\n/)) {
    const model = line.match(/^\s*-\s+name:\s*(\S+)\s*$/)
    if (model) {
      currentModel = model[1]
      continue
    }
    const key = MODELS[currentModel]
    if (key === undefined) continue
    const candidates = line.match(/^\s*num_candidates:\s*(\d+)/)
    if (candidates) result[key] = Number(candidates[1])
    const thinking = line.match(/^\s*thinking:\s*(\S+)/)
    if (thinking) efforts.add(thinking[1] === 'none' ? 'off' : thinking[1])
  }
  if (
    !Number.isInteger(result.flashCandidates) ||
    !Number.isInteger(result.proCandidates) ||
    !Number.isInteger(result.visionCandidates)
  ) {
    throw new Error('dsh-turbo-agent: runtime config is missing candidate counts')
  }
  if (efforts.size !== 1 || !REASONING.has([...efforts][0])) {
    throw new Error('dsh-turbo-agent: runtime config must use one supported reasoning effort')
  }
  result.reasoningEffort = [...efforts][0]
  return Object.freeze(result)
}

function runConfigurator(config, patch) {
  const script = join(PACKAGE_ROOT, 'python', 'configure_candidates.py')
  const configPath = join(config.workDir, 'turbo-agent.yaml')
  const args = [script, '--config', configPath]
  if (patch.flashCandidates !== undefined) args.push('--flash', String(patch.flashCandidates))
  if (patch.proCandidates !== undefined) args.push('--pro', String(patch.proCandidates))
  if (patch.visionCandidates !== undefined) args.push('--vision', String(patch.visionCandidates))
  if (patch.reasoningEffort !== undefined) args.push('--reasoning', patch.reasoningEffort)
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(config.python, args, {
      cwd: config.workDir,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => { stdout = (stdout + chunk).slice(-65_536) })
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-65_536) })
    child.once('error', rejectRun)
    child.once('exit', (code) => {
      if (code === 0) return resolveRun(stdout.trim())
      rejectRun(new Error(`candidate configurator exited ${String(code)}: ${stderr.trim()}`))
    })
  })
}

async function readJsonBody(req, maxBytes = 16_384) {
  const chunks = []
  let total = 0
  for await (const raw of req) {
    const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw)
    total += chunk.length
    if (total > maxBytes) throw new Error('request body exceeds 16384 bytes')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
}

function sameOrigin(req) {
  const origin = req.headers.origin
  const host = req.headers.host
  if (typeof origin !== 'string' || typeof host !== 'string') return false
  try {
    const parsed = new URL(origin)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    if (parsed.host.toLowerCase() !== host.toLowerCase()) return false
    const site = req.headers['sec-fetch-site']
    return site === undefined || site === 'same-origin' || site === 'none'
  } catch {
    return false
  }
}

function registerSettingsApi(ctx, config) {
  const configPath = join(config.workDir, 'turbo-agent.yaml')
  return ctx.webServer.register({
    kind: 'prefix',
    path: '/dsh-turbo-agent/api',
    handler: async (req, res) => {
      const send = (status, value) => {
        res.writeHead(status, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
        })
        res.end(JSON.stringify(value))
      }
      try {
        const path = new URL(req.url ?? '/', 'http://localhost').pathname
          .replace(/^\/dsh-turbo-agent\/api/, '') || '/'
        if (req.method === 'GET' && path === '/settings') {
          let running = false
          try {
            await readHealth(config)
            running = true
          } catch {}
          return send(200, {
            ok: true,
            settings: readModeSettings(configPath),
            running,
            visualizer: `http://${config.host}:${config.port}/visualizer`,
          })
        }
        if (req.method === 'POST' && path === '/settings') {
          if (!sameOrigin(req)) return send(403, { ok: false, error: 'same-origin request required' })
          if (!String(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
            return send(415, { ok: false, error: 'application/json required' })
          }
          const body = await readJsonBody(req)
          const patch = {}
          for (const key of ['flashCandidates', 'proCandidates', 'visionCandidates']) {
            if (body[key] === undefined) continue
            const value = Number(body[key])
            if (!Number.isInteger(value) || value < 1 || value > 16) {
              return send(400, { ok: false, error: `${key} must be an integer from 1 through 16` })
            }
            patch[key] = value
          }
          if (body.reasoningEffort !== undefined) {
            const value = String(body.reasoningEffort)
            if (!REASONING.has(value)) {
              return send(400, { ok: false, error: 'reasoningEffort must be off, low, high, or max' })
            }
            patch.reasoningEffort = value
          }
          if (Object.keys(patch).length === 0) {
            return send(400, { ok: false, error: 'no supported settings supplied' })
          }
          await runConfigurator(config, patch)
          return send(200, { ok: true, settings: readModeSettings(configPath) })
        }
        return send(404, { ok: false, error: 'not found' })
      } catch (error) {
        ctx.logger.error('dsh-turbo-agent: settings API failed')
        ctx.logger.error(error)
        return send(500, { ok: false, error: String(error instanceof Error ? error.message : error) })
      }
    },
  })
}

class TurboSupervisor {
  constructor(ctx, config) {
    this.ctx = ctx
    this.config = config
    this.child = undefined
    this.starting = undefined
    this.keyFingerprint = undefined
    this.logStream = undefined
  }

  async ensureStarted(apiKey) {
    const nextFingerprint = fingerprint(apiKey)
    if (this.child !== undefined && this.child.exitCode === null) {
      if (this.keyFingerprint === nextFingerprint) {
        try {
          await readHealth(this.config)
          return
        } catch {
          await this.stop()
        }
      } else {
        await this.stop()
      }
    }
    if (this.starting !== undefined) return await this.starting
    this.starting = this.start(apiKey, nextFingerprint)
    try {
      await this.starting
    } catch (error) {
      await this.stop()
      throw error
    } finally {
      this.starting = undefined
    }
  }

  async start(apiKey, nextFingerprint) {
    const { config } = this
    if (!existsSync(config.python)) {
      throw new Error(`dsh-turbo-agent: Python runtime is missing: ${config.python}`)
    }
    if (!existsSync(config.wrapper)) {
      throw new Error(`dsh-turbo-agent: supervisor wrapper is missing: ${config.wrapper}`)
    }
    const configPath = join(config.workDir, 'turbo-agent.yaml')
    if (!existsSync(configPath)) {
      throw new Error(`dsh-turbo-agent: configuration is missing: ${configPath}`)
    }
    if (await portIsOpen(config.host, config.port)) {
      throw new Error(`dsh-turbo-agent: ${config.host}:${config.port} is already in use`)
    }

    const logsDir = join(config.workDir, 'logs')
    mkdirSync(logsDir, { recursive: true })
    const logPath = join(logsDir, 'turbo-agent.log')
    this.logStream = createWriteStream(logPath, { flags: 'a' })
    this.logStream.write(`\n[${new Date().toISOString()}] starting managed TurboAgent\n`)

    const child = spawn(
      config.python,
      [
        config.wrapper,
        '--parent-pid',
        String(process.pid),
        '--host',
        config.host,
        '--port',
        String(config.port),
        '--work-dir',
        config.workDir,
      ],
      {
        cwd: config.workDir,
        env: { ...process.env, [config.apiKeyEnv]: apiKey },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    )
    this.child = child
    this.keyFingerprint = nextFingerprint
    child.stdout.pipe(this.logStream, { end: false })
    child.stderr.pipe(this.logStream, { end: false })
    child.once('exit', (code, signal) => {
      this.logStream?.write(
        `[${new Date().toISOString()}] managed TurboAgent exited code=${String(code)} signal=${String(signal)}\n`,
      )
      if (this.child === child) this.child = undefined
    })

    const deadline = Date.now() + config.startupTimeoutMs
    let lastError
    while (Date.now() < deadline) {
      if (child.exitCode !== null) {
        throw new Error(`dsh-turbo-agent: TurboAgent exited during startup with code ${child.exitCode}`)
      }
      try {
        await readHealth(config)
        const state = {
          pid: child.pid,
          parentPid: process.pid,
          host: config.host,
          port: config.port,
          startedAt: new Date().toISOString(),
        }
        writeFileSync(join(config.workDir, 'managed-state.json'), `${JSON.stringify(state, null, 2)}\n`)
        this.ctx.logger.info(
          `dsh-turbo-agent: ready at ${proxyBaseURL(config)} (pid ${child.pid})`,
        )
        return
      } catch (error) {
        lastError = error
      }
      await delay(500)
    }
    await this.stop()
    throw new Error(
      `dsh-turbo-agent: startup timed out after ${config.startupTimeoutMs}ms: ${String(lastError)}`,
    )
  }

  async stop() {
    const child = this.child
    this.child = undefined
    this.keyFingerprint = undefined
    if (child !== undefined && child.exitCode === null) {
      child.kill()
      const exited = await Promise.race([
        new Promise((resolveExit) => child.once('exit', () => resolveExit(true))),
        delay(5_000).then(() => false),
      ])
      if (!exited && child.exitCode === null) child.kill('SIGKILL')
    }
    if (child !== undefined) {
      const releaseDeadline = Date.now() + 5_000
      while (Date.now() < releaseDeadline && await portIsOpen(this.config.host, this.config.port)) {
        await delay(100)
      }
      if (await portIsOpen(this.config.host, this.config.port)) {
        throw new Error(
          `dsh-turbo-agent: ${this.config.host}:${this.config.port} did not close after process stop`,
        )
      }
    }
    if (this.logStream !== undefined) {
      this.logStream.end()
      this.logStream = undefined
    }
  }
}

async function registerInternalAdapter(ctx, config, supervisor) {
  const [{ DeepSeekAdapter, resolveAdapterOptions }, { getOrCreateAnonymousUserId }] = await Promise.all([
    importHostPackage('dsh-llm-deepseek'),
    importHostPackage('dsh-anonymous-user-id'),
  ])
  const options = resolveAdapterOptions({
    apiKeyEnv: config.apiKeyEnv,
    baseURL: proxyBaseURL(config),
    thinking: 'disabled',
    maxTokens: 65_536,
    defaultContextWindow: 1_000_000,
    models: INTERNAL_MODELS,
  })
  class InternalTurboAdapter extends DeepSeekAdapter {
    providerInfo(provider) {
      return { id: provider, name: 'TurboAgent internal transport' }
    }
    listModels() {
      return Promise.resolve([])
    }
  }
  const adapter = new InternalTurboAdapter({
    options: () => options,
    resolveApiKey: async (connection) => {
      const hit = await configuredCredential(ctx, connection.apiKeyEnv)
      if (hit === undefined || typeof hit.value !== 'string' || hit.value.trim().length === 0) {
        throw new Error(`dsh-turbo-agent: ${String(connection.apiKeyEnv)} is not configured`)
      }
      await supervisor.ensureStarted(hit.value)
      return hit.value.trim()
    },
    resolveUserId: () => getOrCreateAnonymousUserId(),
    resolveAttachments: () => ctx.get('attachments'),
  })
  ctx.llm.registerAdapter(['turbo-agent'], adapter)
}

function configuredCredential(ctx, ref) {
  const credentials = ctx.get('credentials')
  if (credentials === undefined) {
    throw new Error('dsh-turbo-agent: credentials service is unavailable')
  }
  return credentials.resolve(ref)
}

export async function apply(ctx, rawConfig) {
  const config = normalizeConfig(rawConfig)
  const supervisor = new TurboSupervisor(ctx, config)
  const configPath = join(config.workDir, 'turbo-agent.yaml')
  ctx.effect(
    () => async () => await supervisor.stop(),
    'dsh-turbo-agent: managed process cleanup',
  )
  ctx.effect(
    () => registerSettingsApi(ctx, config),
    'dsh-turbo-agent: settings API',
  )
  await registerInternalAdapter(ctx, config, supervisor)

  const refresh = async (forceRestart = false) => {
    const hit = await configuredCredential(ctx, config.apiKeyEnv)
    if (hit === undefined || typeof hit.value !== 'string' || hit.value.length === 0) {
      ctx.logger.warn(
        `dsh-turbo-agent: ${config.apiKeyEnv} is not configured; TurboAgent mode is unavailable`,
      )
      await supervisor.stop()
      return
    }
    if (forceRestart) await supervisor.stop()
    await supervisor.ensureStarted(hit.value)
  }

  let refreshChain = Promise.resolve()
  const scheduleRefresh = (forceRestart = false) => {
    refreshChain = refreshChain
      .catch(() => undefined)
      .then(() => refresh(forceRestart))
    return refreshChain
  }

  await scheduleRefresh()
  ctx.on('credentials/updated', (ref) => {
    if (String(ref) !== config.apiKeyEnv) return
    void scheduleRefresh().catch((error) => {
      ctx.logger.error('dsh-turbo-agent: failed to apply updated credential')
      ctx.logger.error(error)
    })
  })

  watchFile(configPath, { interval: 1_000 }, (current, previous) => {
    if (current.mtimeMs === previous.mtimeMs && current.size === previous.size) return
    ctx.logger.info('dsh-turbo-agent: configuration changed; restarting managed proxy')
    void scheduleRefresh(true).catch((error) => {
      ctx.logger.error('dsh-turbo-agent: failed to reload changed configuration')
      ctx.logger.error(error)
    })
  })
  ctx.effect(
    () => () => unwatchFile(configPath),
    'dsh-turbo-agent: configuration watcher cleanup',
  )
}

export const __test = Object.freeze({
  EXPECTED_MODELS,
  INTERNAL_MODELS,
  PACKAGE_ROOT,
  readHealth,
  readModeSettings,
  resolveHostDshRoot,
})
