import { stepMetadata, diagnose } from './lib/record.js'
import { compact } from './lib/perception.js'
import { chromium } from 'playwright'
import { act, frames, writes, commands } from './lib/actions.js'
import { exportTrace } from './lib/trace.js'
import { Controls } from './lib/controls.js'
import { combinePlugins } from './lib/plugins.js'
export { definePlugin, loadPlugins } from './lib/plugins.js'

// Only count trusted interactions during handoff. Never capture keys, values or URLs.
function observeHuman() {
  for (const type of ['click', 'change', 'submit']) {
    document.addEventListener(type, event => {
      if (event.isTrusted) window.reportInteraction(type).catch(() => {})
    }, true)
  }
}

export async function launch({ headed = false, channel = 'chrome', recordKeys = [], plugins = [], studio = false } = {}) {
  const browser = await chromium.launch({ headless: !headed, channel })
  try {
    const context = await browser.newContext()
    let counts = null
    await context.exposeBinding('reportInteraction', (_, type) => {
      if (counts && typeof type === 'string' && Object.hasOwn(counts, type)) counts[type]++
    })
    await context.addInitScript(observeHuman)
    const page = await context.newPage()
    const session = createSession(page, { recordKeys, plugins, headed: headed || studio, interactions: value => { counts = value } })
    return { ...session, get page() { return session.page }, close: () => browser.close() }
  } catch (error) {
    await browser.close()
    throw error
  }
}

// The caller owns an attached page. All commands are serialized, including handoffs.
export function createSession(page, { recordKeys, plugins = [], headed = false, interactions } = {}) {
  const plugin = combinePlugins(plugins)
  const controls = new Controls(recordKeys, plugin)
  const context = page.context()
  const history = []
  let paused = false, counts, queue = Promise.resolve()
  const current = () => page.isClosed() ? context.pages().at(-1) : page
  async function activate(next) {
    if (!next) throw Error('TAB_NOT_FOUND')
    if (page !== next) await controls.clear()
    page = next
    await page.bringToFront()
  }
  async function perform(c,event) {
    const {cmd,url,diff,note,frame} = c
    if (paused && cmd !== 'resume') throw Error('PAUSED')
    if (page.isClosed()) await activate(current())
    const pages = context.pages()
    const snapshot = () => controls.scan(page,diff,frame ? frames(page,frame)[0] : undefined)
    switch (cmd) {
      case 'tab-list':
        return {tabs:await Promise.all(pages.map(async (p,index) => ({index,active:p === page,title:await p.title(),url:p.url()})))}
      case 'tab-select':
        await activate(pages[c.index ?? 0])
        return snapshot()
      case 'tab-close': {
        const target = pages[c.index ?? pages.indexOf(page)]
        if (!target) throw Error('TAB_NOT_FOUND')
        if (pages.length === 1) throw Error('LAST_TAB')
        await target.close()
        await activate(current())
        return snapshot()
      }
      case 'tab-new':
      case 'open':
        if ((cmd === 'open' || url) && !['http:', 'https:', 'file:', 'data:','about:'].includes(new URL(url).protocol)) throw Error('INVALID_URL')
        if (cmd === 'tab-new') await activate(await context.newPage())
        await controls.clear()
        if (url) await page.goto(url, { waitUntil:'domcontentloaded', timeout:20000 })
        return snapshot()
      case 'reload':
        await controls.clear()
        await page.reload({waitUntil:'domcontentloaded',timeout:20000})
        return snapshot()
      case 'trace':
        return exportTrace(history,c)
      case 'snap':
        return c.compact ? compact(await snapshot()) : snapshot()
      case 'pause':
        if (!headed) throw new Error('HEADED_REQUIRED')
        await controls.clear()
        paused = true
        counts = { click: 0, change: 0, submit: 0 }
        interactions?.(counts)
        return { paused }
      case 'resume': {
        if (!paused) throw new Error('NOT_PAUSED')
        const snapshot = await controls.scan(page)
        paused = false
        interactions?.(null)
        return { handoff: { counts: interactions ? counts : null, note: note || '' }, ...snapshot }
      }
      default: {
        const data = await act(page,controls,plugin,c,event)
        if (data !== undefined) return data
        if (!writes.has(cmd)) return snapshot()
        try {
          if (['click','dblclick','press'].includes(cmd)) {
            const popup = context.pages().find(p => !pages.includes(p))
            if (popup) {
              await activate(popup)
              await popup.waitForLoadState('domcontentloaded',{timeout:4000})
            }
          }
          return {executed:true,...await controls.scan(page,true)}
        } catch { return {executed:true,refreshRequired:true} }
      }
    }
  }

  function send(command, record) {
    const task = queue.then(async () => {
      if (!commands.has(command.cmd)) throw Error('UNKNOWN_COMMAND')
      const event = {cmd:command.cmd,at:new Date().toISOString(),ok:false}
      const active=[]
      const input = {page:current(),cmd:command.cmd}
      try {
        for(const p of plugin.specs) {
          if (p.detect && !await p.detect(input)) continue
          active.push(p)
          await p.beforeAction?.(input)
        }
        const data = await perform(command,event)
        event.ok = true
        for(const p of active) {
          try {
            if (p.summarize && (data.controls || data.changed || data.lines)) {
              data.plugins ||= Object.create(null)
              data.plugins[p.name]=await p.summarize({page:current(),cmd:command.cmd})
            }
            await p.afterAction?.({page:current(),cmd:command.cmd,result:data})
          } catch { (data.warnings ||= []).push('PLUGIN_POST_ACTION_FAILED') }
        }
        return data
      } catch (e) {
        Object.assign(event,diagnose(e))
        for (const p of active) {
          try { await p.onError?.({...input,error:event.error}) } catch {}
        }
        throw e
      } finally {
        stepMetadata(command,event)
        if(record) for(const k of ['params','target','inputMode','warnings','category','hint']) if(event[k]!=null) record[k]=event[k]
        if (command.cmd !== 'trace') history.push(event)
      }
    })
    queue = task.catch(() => {})
    return task
  }
  return { send, preview: () => controls.scan(current(),false,null,true), get page() { return current() }, dispose: () => controls.clear() }
}

export function createCLI(config) {
  return {run:async args=>(await import('./cli.js')).createCLI(config).run(args)}
}
