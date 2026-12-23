import { describe, frameName, perception, selector, summarize } from './perception.js'
const defaults = ['data-row-key','data-record-id','data-id','data-key','data-row-id','data-record-key','aria-rowindex','data-index']

export class Controls {
  #entries = new Map()
  #next = 1

  constructor(recordKeys = [], plugin) {
    this.keys = [...new Set([...defaults, ...recordKeys, ...plugin.recordKeys])]
    this.selector = [selector, ...plugin.selectors].join(',')
    this.config = {...perception(plugin),keys:this.keys}
  }

  async clear() {
    const old = this.#entries
    this.#entries = new Map()
    await Promise.all([...old.values()].map(e => e.node.dispose().catch(() => {})))
  }

  async scan(page, diff = false, scope, preview = false) {
    const context = []
    const old = this.#entries
    const entries = new Map()
    const allocated = []
    const added = [], changed = []
    const signals = new Set()
    try {
      for (const frame of scope ? [scope] : page.frames()) {
        if (frame.parentFrame()) {
          const owner = await frame.frameElement()
          try { if (!await owner.evaluate(el=>el.checkVisibility({opacityProperty:true,visibilityProperty:true}) && !el.closest('[aria-hidden=true]') && el.getBoundingClientRect().width>0 && el.getBoundingClientRect().height>0)) continue } finally { await owner.dispose() }
        }
        const name = frameName(frame)
        const summary = await frame.evaluate(summarize,this.config)
        if (summary.dialogs.length) signals.add('modal')
        if (summary.loading) signals.add('mask')
        if (summary.alerts.length) signals.add('alert')
        const fields = Object.entries(summary).filter(([,v]) => v === true || v.length)
        if (fields.length) context.push({frame:name,...Object.fromEntries(fields)})
        const nodes = await frame.locator(this.selector).elementHandles()
        allocated.push(...nodes)
        // Compare in a single browser round trip per frame. Navigation makes
        // old handles unusable; in that case issue entirely fresh references.
        const previous = [...old].filter(([, entry]) => entry.frame === frame)
        const matches = previous.length ? await frame.evaluate(([before, after]) => {
          const indices = new Map(before.map((node, i) => [node, i]))
          return after.map(node => indices.get(node) ?? -1)
        }, [previous.map(([, entry]) => entry.node), nodes]).catch(() => []) : []
        const details = await frame.evaluate(describe,[nodes,this.config])
        for (const [i, node] of nodes.entries()) {
          const {binding,visible,box,...info} = details[i]
          if (!visible) continue
          // Match the actual node, even when multiple rows have identical labels.
          const candidate = previous[matches[i]]
          const ref = candidate?.[1].binding === binding ? candidate[0] : null
          const id = ref || (preview ? 'new'+entries.size : 'e' + this.#next++)
          const view = {ref:preview ? ref : id,frame:name,...info}
          if (preview) view.box = frame.parentFrame() ? await node.boundingBox() : box
          entries.set(id, { frame, node, binding, view })
          if (!ref) added.push(view)
          else if (JSON.stringify(old.get(id).view) !== JSON.stringify(view)) changed.push(view)
        }
      }
      if (preview) return {controls:[...entries.values()].map(e=>e.view),context,signals:[...signals],viewport:page.viewportSize()}
      const removed = [...old.keys()].filter(id => (!scope || old.get(id).frame === scope) && !entries.has(id))
      const full = !diff || !old.size
      if (scope) {
        for (const [id, entry] of old) {
          if (entry.frame !== scope && !entry.frame.isDetached()) continue
          await entry.node.dispose().catch(() => {})
          old.delete(id)
        }
        this.#entries = new Map([...old, ...entries])
      } else {
        await this.clear()
        this.#entries = entries
      }
      const result = full ? { controls: [...entries.values()].map(e => e.view) } : { added, changed, removed }
      if (context.length) result.context = context
      if (signals.size) result.signals = [...signals]
      return result
    } finally {
      const retained = new Set([...this.#entries.values()].map(e => e.node))
      await Promise.all(allocated.filter(n => !retained.has(n)).map(n => n.dispose().catch(() => {})))
    }
  }

  async target(ref, cmd, scope) {
    const entry = this.#entries.get(ref)
    const stale = () => { throw new Error('STALE_REF') }
    if (!entry) stale()
    if (scope && entry.frame !== scope) throw Error('FRAME_MISMATCH')
    const { node, binding } = entry
    const check = async () => {
      const live = await node.evaluate(describe, this.config).catch(stale)
      if (live.binding !== binding || !await node.evaluate(el => el.isConnected).catch(stale)) stale()
      if (cmd && !live.visible) throw Error('TARGET_HIDDEN')
      if (cmd && live.disabled) throw new Error('DISABLED')
    }
    await check()
    if (!cmd) return node
    await node.scrollIntoViewIfNeeded({ timeout: 2000 })
    if (['click','rightclick','dblclick'].includes(cmd)) await node.click({ trial: true, timeout: 2000 })
    await check()
    return node
  }
}
