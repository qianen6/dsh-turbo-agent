/** Agent-scoped route override for the selectable TurboAgent preset. */

export const name = 'turbo-agent-mode'

export const TURBO_PROVIDER = 'turbo-agent'
export const TURBO_FLASH = 'deepseek/deepseek-v4-flash'
export const TURBO_PRO = 'deepseek/deepseek-v4-pro'
export const TURBO_VISION = 'deepseek/deepseek-v4-flash-vision-exp'

export function isVisionModel(model) {
  return String(model ?? '').toLowerCase().includes('vision')
}

export function mapTurboModel(model) {
  const value = String(model ?? '').toLowerCase()
  if (value === TURBO_VISION || value.includes('vision')) return TURBO_VISION
  if (value === TURBO_PRO || value.includes('pro')) return TURBO_PRO
  if (value === TURBO_FLASH || value.includes('flash')) return TURBO_FLASH
  return TURBO_FLASH
}

export function routeTurboConfig(config) {
  const { reasoningEffort: _dropProviderSpecificEffort, ...rest } = config ?? {}
  return {
    ...rest,
    provider: TURBO_PROVIDER,
    model: mapTurboModel(config?.model),
  }
}

export function apply(ctx) {
  ctx.on('system-prompt/assemble', async (_assembly, _context, next) => {
    const assembled = await next()
    return {
      ...assembled,
      variables: {
        ...assembled.variables,
        provider: TURBO_PROVIDER,
        model: mapTurboModel(assembled.variables?.model),
      },
    }
  })

  ctx.on('agent/request', async (_payload, next) => routeTurboConfig(await next()))
}
