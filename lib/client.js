window.__ModuleLoader__.load({
  id: '@dsh-external/dsh-turbo-agent',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const inject = ['slots']
    const API = '/dsh-turbo-agent/api/settings'
    const styles = `
.dta-page{padding:18px;max-width:760px;color:var(--theme-text,#ddd)}
.dta-card{border:1px solid var(--theme-border,#3b3b3b);border-radius:10px;padding:16px;background:var(--theme-card-bg,transparent)}
.dta-title{font-size:16px;font-weight:700;margin:0 0 5px}
.dta-desc{font-size:12px;color:var(--theme-text-secondary,#999);margin:0 0 16px;line-height:1.6}
.dta-grid{display:grid;grid-template-columns:minmax(150px,1fr) minmax(180px,2fr);gap:12px 16px;align-items:center}
.dta-label{font-size:13px;font-weight:600}
.dta-hint{display:block;font-size:11px;font-weight:400;color:var(--theme-text-secondary,#888);margin-top:2px}
.dta-input,.dta-select{width:100%;box-sizing:border-box;background:var(--theme-input-bg,#111);color:var(--theme-text,#ddd);border:1px solid var(--theme-border,#444);border-radius:7px;padding:8px 10px;font-size:13px}
.dta-actions{display:flex;align-items:center;gap:10px;margin-top:18px}
.dta-btn{border:0;border-radius:7px;background:var(--theme-accent,#4a9eff);color:white;padding:8px 16px;font-size:13px;cursor:pointer}
.dta-btn:disabled{opacity:.5;cursor:not-allowed}
.dta-status{font-size:12px;color:var(--theme-text-secondary,#999)}
.dta-status.ok{color:#2ecc71}.dta-status.err{color:#ef5350}
.dta-link{margin-left:auto;color:var(--theme-accent,#4a9eff);font-size:12px;text-decoration:none}
`

    function element(tag, className, text) {
      const node = document.createElement(tag)
      if (className) node.className = className
      if (text !== undefined) node.textContent = text
      return node
    }

    async function request(init) {
      const response = await fetch(API, {
        headers: { 'content-type': 'application/json' },
        ...init,
      })
      const payload = await response.json()
      if (!response.ok || !payload?.ok) throw new Error(payload?.error ?? `HTTP ${response.status}`)
      return payload
    }

    function apply(ctx) {
      ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'dsh-turbo-agent-settings',
        order: 45,
        label: () => 'TurboAgent',
        component: () => ({
          render() {
            const style = element('style')
            style.textContent = styles
            const page = element('div', 'dta-page')
            const card = element('div', 'dta-card')
            page.append(style, card)
            card.append(
              element('h3', 'dta-title', 'TurboAgent 模式设置'),
              element('p', 'dta-desc', '选择“TurboAgent 模式”后，会话自动使用多候选验证。候选数越大，API 用量与延迟越高；官方测评档位为 3 和 5。'),
            )
            const grid = element('div', 'dta-grid')
            const flashLabel = element('label', 'dta-label', 'Flash 候选并发数')
            flashLabel.append(element('span', 'dta-hint', '1–16；建议 3 或 5'))
            const flash = element('input', 'dta-input')
            flash.type = 'number'; flash.min = '1'; flash.max = '16'; flash.step = '1'
            const proLabel = element('label', 'dta-label', 'Pro 候选并发数')
            proLabel.append(element('span', 'dta-hint', '1–16；建议 3 或 5'))
            const pro = element('input', 'dta-input')
            pro.type = 'number'; pro.min = '1'; pro.max = '16'; pro.step = '1'
            const visionLabel = element('label', 'dta-label', 'Vision 候选并发数')
            visionLabel.append(element('span', 'dta-hint', '1–16；图像会送入全部候选与验证器'))
            const vision = element('input', 'dta-input')
            vision.type = 'number'; vision.min = '1'; vision.max = '16'; vision.step = '1'
            const reasoningLabel = element('label', 'dta-label', '推理强度')
            reasoningLabel.append(element('span', 'dta-hint', '应用到 Flash、Pro 与 Vision 候选生成'))
            const reasoning = element('select', 'dta-select')
            for (const value of ['off', 'low', 'high', 'max']) {
              const option = element('option', undefined, value)
              option.value = value
              reasoning.append(option)
            }
            grid.append(
              flashLabel, flash,
              proLabel, pro,
              visionLabel, vision,
              reasoningLabel, reasoning,
            )
            card.append(grid)
            const actions = element('div', 'dta-actions')
            const save = element('button', 'dta-btn', '保存并热重载')
            const status = element('span', 'dta-status', '正在读取…')
            const visualizer = element('a', 'dta-link', '打开验证轨迹')
            visualizer.target = '_blank'; visualizer.rel = 'noopener noreferrer'
            actions.append(save, status, visualizer)
            card.append(actions)

            const show = (message, kind) => {
              status.textContent = message
              status.className = `dta-status ${kind ?? ''}`
            }
            const load = async () => {
              const payload = await request()
              flash.value = String(payload.settings.flashCandidates)
              pro.value = String(payload.settings.proCandidates)
              vision.value = String(payload.settings.visionCandidates)
              reasoning.value = payload.settings.reasoningEffort
              visualizer.href = payload.visualizer
              show(payload.running ? '代理运行中' : '代理尚未运行', payload.running ? 'ok' : '')
            }
            save.addEventListener('click', async () => {
              const flashCandidates = Number(flash.value)
              const proCandidates = Number(pro.value)
              const visionCandidates = Number(vision.value)
              if (!Number.isInteger(flashCandidates) || flashCandidates < 1 || flashCandidates > 16 ||
                  !Number.isInteger(proCandidates) || proCandidates < 1 || proCandidates > 16 ||
                  !Number.isInteger(visionCandidates) || visionCandidates < 1 || visionCandidates > 16) {
                show('候选数必须是 1–16 的整数', 'err')
                return
              }
              save.disabled = true
              show('正在保存并重载…')
              try {
                const payload = await request({
                  method: 'POST',
                  body: JSON.stringify({
                    flashCandidates,
                    proCandidates,
                    visionCandidates,
                    reasoningEffort: reasoning.value,
                  }),
                })
                flash.value = String(payload.settings.flashCandidates)
                pro.value = String(payload.settings.proCandidates)
                vision.value = String(payload.settings.visionCandidates)
                reasoning.value = payload.settings.reasoningEffort
                show('已保存；代理正在热重载', 'ok')
              } catch (error) {
                show(`保存失败：${String(error instanceof Error ? error.message : error)}`, 'err')
              } finally {
                save.disabled = false
              }
            })
            load().catch((error) => show(`读取失败：${String(error)}`, 'err'))
            return page
          },
        }),
      })), 'dsh-turbo-agent: settings page')
    }

    exports.apply = apply
    exports.inject = inject
    return module.exports
  },
})
