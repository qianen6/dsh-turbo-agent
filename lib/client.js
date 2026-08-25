window.__ModuleLoader__.load({
  id: '@dsh-external/dsh-turbo-agent',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const React = require('react')
    const inject = ['slots']
    const API = '/dsh-turbo-agent/api/settings'
    const styles = `
.dta-page{color:var(--dsw-alias-label-primary);flex-direction:column;width:100%;max-width:720px;display:flex}
.dta-header{flex-direction:column;gap:4px;display:flex}
.dta-title{color:var(--dsw-alias-label-primary);margin:0;font-size:16px;font-weight:500;line-height:24px}
.dta-desc{color:var(--dsw-alias-label-tertiary);margin:0;font-size:14px;font-weight:400;line-height:22px}
.dta-section-label{color:var(--dsw-alias-label-secondary);margin:20px 0 0;font-size:12px;font-weight:500;line-height:18px}
.dta-form{flex-direction:column;display:flex}
.dta-row{border-bottom:1px solid var(--dsw-alias-border-l2);grid-template-columns:minmax(0,1fr) minmax(220px,280px);align-items:center;gap:32px;padding:16px 0;display:grid}
.dta-row-text{flex-direction:column;gap:4px;min-width:0;display:flex}
.dta-label{color:var(--dsw-alias-label-primary);font-size:14px;font-weight:400;line-height:22px}
.dta-hint{color:var(--dsw-alias-label-tertiary);font-size:12px;font-weight:400;line-height:18px}
.dta-input,.dta-reasoning-trigger{box-sizing:border-box;border:1px solid transparent;width:100%;height:32px;font:inherit;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-primary);border-radius:8px;padding:0 10px;font-size:14px;line-height:22px}
.dta-input:focus,.dta-reasoning-trigger:focus-visible{border-color:var(--dsw-alias-brand-primary);outline:none}
.dta-reasoning{width:100%;position:relative}
.dta-reasoning-trigger{cursor:pointer;text-align:left;justify-content:space-between;align-items:center;gap:8px;display:flex}
.dta-reasoning-trigger:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dta-reasoning-value{text-transform:capitalize;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dta-chevron{color:var(--dsw-alias-label-caption);flex:none;transition:transform .12s}
.dta-chevron.open{transform:rotate(180deg)}
.dta-reasoning-menu{z-index:30;border:1px solid var(--dsw-alias-border-inverted);background:var(--dsw-specific-menu);width:100%;box-shadow:var(--dsw-shadow-lv3);color:var(--dsw-alias-label-primary);border-radius:12px;flex-direction:column;padding:4px;display:flex;position:absolute;top:calc(100% + 8px);right:0;overflow:hidden}
.dta-reasoning-option{box-sizing:border-box;width:100%;min-height:38px;color:inherit;text-align:left;cursor:pointer;background:transparent;border:none;border-radius:10px;outline:none;align-items:center;gap:8px;padding:6px 8px;display:flex}
.dta-reasoning-option:hover,.dta-reasoning-option:focus-visible{background:var(--dsw-alias-interactive-bg-hover)}
.dta-reasoning-option-label{flex:1;min-width:0;font-size:14px;font-weight:500;line-height:20px}
.dta-reasoning-check{color:var(--dsw-alias-label-primary);flex:0 0 18px;place-items:center;display:grid}
.dta-actions{align-items:center;gap:8px;padding-top:16px;display:flex}
.dta-btn{box-sizing:border-box;height:36px;font:inherit;cursor:pointer;border:none;border-radius:18px;justify-content:center;align-items:center;padding:0 14px;font-size:14px;line-height:22px;display:inline-flex;background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground)}
.dta-btn:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}
.dta-btn:disabled{opacity:.4;cursor:default}
.dta-btn:focus-visible,.dta-link:focus-visible{box-shadow:0 0 0 2px var(--dsw-alias-border-l3);outline:none}
.dta-status{margin-left:4px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
.dta-status.ok{color:var(--dsw-alias-state-success-primary)}
.dta-status.err{color:var(--dsw-alias-state-error-primary)}
.dta-link{box-sizing:border-box;height:32px;margin-left:auto;color:var(--dsw-alias-label-secondary);border-radius:16px;align-items:center;padding:0 10px;font-size:12px;line-height:18px;text-decoration:none;display:inline-flex}
.dta-link:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
@media(max-width:720px){.dta-row{grid-template-columns:1fr;gap:8px}.dta-actions{flex-wrap:wrap}.dta-link{margin-left:0}}
`

    async function request(init) {
      const response = await fetch(API, {
        headers: { 'content-type': 'application/json' },
        ...init,
      })
      const payload = await response.json()
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error ?? `HTTP ${response.status}`)
      }
      return payload
    }

    const initialSettings = Object.freeze({
      flashCandidates: 3,
      proCandidates: 3,
      visionCandidates: 3,
      reasoningEffort: 'high',
    })

    function candidateField(id, label, hint, value, onChange) {
      return React.createElement(
        'div',
        { className: 'dta-row', key: `${id}-row` },
        React.createElement(
          'div',
          { className: 'dta-row-text' },
          React.createElement('label', { className: 'dta-label', htmlFor: id }, label),
          React.createElement('span', { className: 'dta-hint' }, hint),
        ),
        React.createElement('input', {
          className: 'dta-input',
          id,
          type: 'number',
          min: 1,
          max: 16,
          step: 1,
          value,
          onChange,
        }),
      )
    }

    function chevronIcon(open) {
      return React.createElement(
        'svg',
        {
          className: `dta-chevron ${open ? 'open' : ''}`,
          width: 14,
          height: 14,
          viewBox: '0 0 14 14',
          fill: 'none',
          'aria-hidden': 'true',
        },
        React.createElement('path', {
          d: 'M3.5 5.25 7 8.75l3.5-3.5',
          stroke: 'currentColor',
          strokeWidth: 1.5,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      )
    }

    function checkIcon() {
      return React.createElement(
        'svg',
        {
          width: 16,
          height: 16,
          viewBox: '0 0 16 16',
          fill: 'none',
          'aria-hidden': 'true',
        },
        React.createElement('path', {
          d: 'm3 8.25 3.1 3.1L13 4.5',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      )
    }

    function TurboAgentSettings() {
      const [settings, setSettings] = React.useState(() => ({ ...initialSettings }))
      const [status, setStatus] = React.useState({ message: '正在读取…', kind: '' })
      const [saving, setSaving] = React.useState(false)
      const [visualizer, setVisualizer] = React.useState('http://127.0.0.1:18888/visualizer')
      const [reasoningOpen, setReasoningOpen] = React.useState(false)
      const reasoningRoot = React.useRef(null)
      const reasoningTrigger = React.useRef(null)

      React.useEffect(() => {
        let active = true
        request()
          .then((payload) => {
            if (!active) return
            setSettings({ ...payload.settings })
            setVisualizer(payload.visualizer)
            setStatus({
              message: payload.running ? '代理运行中' : '代理尚未运行',
              kind: payload.running ? 'ok' : '',
            })
          })
          .catch((error) => {
            if (!active) return
            setStatus({ message: `读取失败：${String(error)}`, kind: 'err' })
          })
        return () => {
          active = false
        }
      }, [])

      React.useEffect(() => {
        if (!reasoningOpen) return undefined
        const closeOutside = (event) => {
          if (!reasoningRoot.current?.contains(event.target)) setReasoningOpen(false)
        }
        document.addEventListener('mousedown', closeOutside)
        return () => document.removeEventListener('mousedown', closeOutside)
      }, [reasoningOpen])

      const updateInteger = (field) => (event) => {
        setSettings((current) => ({
          ...current,
          [field]: Number(event.target.value),
        }))
      }

      const save = async () => {
        const values = [
          settings.flashCandidates,
          settings.proCandidates,
          settings.visionCandidates,
        ]
        if (values.some((value) => !Number.isInteger(value) || value < 1 || value > 16)) {
          setStatus({ message: '候选数必须是 1–16 的整数', kind: 'err' })
          return
        }

        setSaving(true)
        setStatus({ message: '正在保存并重载…', kind: '' })
        try {
          const payload = await request({
            method: 'POST',
            body: JSON.stringify(settings),
          })
          setSettings({ ...payload.settings })
          setStatus({ message: '已保存；代理正在热重载', kind: 'ok' })
        } catch (error) {
          setStatus({
            message: `保存失败：${String(error instanceof Error ? error.message : error)}`,
            kind: 'err',
          })
        } finally {
          setSaving(false)
        }
      }

      const flash = candidateField(
        'dta-flash-candidates',
        'Flash 候选并发数',
        '1–16；建议 3 或 5',
        settings.flashCandidates,
        updateInteger('flashCandidates'),
      )
      const pro = candidateField(
        'dta-pro-candidates',
        'Pro 候选并发数',
        '1–16；建议 3 或 5',
        settings.proCandidates,
        updateInteger('proCandidates'),
      )
      const vision = candidateField(
        'dta-vision-candidates',
        'Vision 候选并发数',
        '1–16；图像会发送给全部候选与验证器',
        settings.visionCandidates,
        updateInteger('visionCandidates'),
      )

      return React.createElement(
        'section',
        {
          className: 'dta-page',
          'data-testid': 'turbo-agent-settings',
          'aria-labelledby': 'dta-title',
        },
        React.createElement('style', null, styles),
        React.createElement(
          'div',
          { className: 'dta-header' },
          React.createElement('h2', { className: 'dta-title', id: 'dta-title' }, 'TurboAgent'),
          React.createElement(
            'p',
            { className: 'dta-desc' },
            '为当前会话模型并发生成多个候选，并由验证器选择最佳结果。候选数越大，API 用量与响应延迟越高。',
          ),
        ),
        React.createElement('div', { className: 'dta-section-label' }, '生成与验证'),
        React.createElement(
          'div',
          { className: 'dta-form' },
          flash,
          pro,
          vision,
          React.createElement(
            'div',
            { className: 'dta-row' },
            React.createElement(
              'div',
              { className: 'dta-row-text' },
              React.createElement('label', { className: 'dta-label', htmlFor: 'dta-reasoning' }, '推理强度'),
              React.createElement('span', { className: 'dta-hint' }, '应用于 Flash、Pro 与 Vision 的候选生成'),
            ),
            React.createElement(
              'div',
              {
                className: 'dta-reasoning',
                ref: reasoningRoot,
                onKeyDown: (event) => {
                  if (event.key !== 'Escape' || !reasoningOpen) return
                  event.preventDefault()
                  setReasoningOpen(false)
                  reasoningTrigger.current?.focus()
                },
              },
              React.createElement(
                'button',
                {
                  className: 'dta-reasoning-trigger',
                  id: 'dta-reasoning',
                  ref: reasoningTrigger,
                  type: 'button',
                  'aria-label': `推理强度，当前 ${settings.reasoningEffort}`,
                  'aria-haspopup': 'menu',
                  'aria-expanded': reasoningOpen,
                  onClick: () => setReasoningOpen((open) => !open),
                },
                React.createElement('span', { className: 'dta-reasoning-value' }, settings.reasoningEffort),
                chevronIcon(reasoningOpen),
              ),
              reasoningOpen && React.createElement(
                'div',
                { className: 'dta-reasoning-menu', role: 'menu', 'aria-label': '推理强度' },
                ...['off', 'low', 'high', 'max'].map((value) => {
                  const selected = settings.reasoningEffort === value
                  const label = `${value.charAt(0).toUpperCase()}${value.slice(1)}`
                  return React.createElement(
                    'button',
                    {
                      className: 'dta-reasoning-option',
                      key: value,
                      type: 'button',
                      role: 'menuitemradio',
                      'aria-checked': selected,
                      onClick: () => {
                        setSettings((current) => ({ ...current, reasoningEffort: value }))
                        setReasoningOpen(false)
                        queueMicrotask(() => reasoningTrigger.current?.focus())
                      },
                    },
                    React.createElement('span', { className: 'dta-reasoning-option-label' }, label),
                    React.createElement('span', { className: 'dta-reasoning-check' }, selected ? checkIcon() : null),
                  )
                }),
              ),
            ),
          ),
        ),
        React.createElement(
          'div',
          { className: 'dta-actions' },
          React.createElement(
            'button',
            { className: 'dta-btn', type: 'button', disabled: saving, onClick: save },
            saving ? '正在保存…' : '保存并热重载',
          ),
          React.createElement(
            'span',
            { className: `dta-status ${status.kind}`, role: 'status', 'aria-live': 'polite' },
            status.message,
          ),
          React.createElement(
            'a',
            {
              className: 'dta-link',
              href: visualizer,
              target: '_blank',
              rel: 'noopener noreferrer',
            },
            '查看验证轨迹',
          ),
        ),
      )
    }

    function apply(ctx) {
      ctx.effect(
        () => ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'dsh-turbo-agent-settings',
          order: 45,
          label: () => 'TurboAgent',
        }, TurboAgentSettings)),
        'dsh-turbo-agent: settings page',
      )
    }

    exports.apply = apply
    exports.inject = inject
    return module.exports
  },
})
