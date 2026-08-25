import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  unwatchFile,
  watchFile,
  writeFileSync,
} from 'node:fs'
import { createConnection } from 'node:net'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'dsh-turbo-agent'
export const inject = ['credentials']

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_HOST = '127.0.0.1'
const DEFAULT_PORT = 18888
const DEFAULT_TIMEOUT_MS = 60_000
const DEFAULT_API_KEY_ENV = 'DEEPSEEK_API_KEY'
const EXPECTED_MODELS = Object.freeze([
  'deepseek/deepseek-v4-flash',
  'deepseek/deepseek-v4-pro',
])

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

  const refresh = async (forceRestart = false) => {
    const hit = await configuredCredential(ctx, config.apiKeyEnv)
    if (hit === undefined || typeof hit.value !== 'string' || hit.value.length === 0) {
      ctx.logger.warn(
        `dsh-turbo-agent: ${config.apiKeyEnv} is not configured; verified models remain unavailable`,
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
  PACKAGE_ROOT,
  readHealth,
})
