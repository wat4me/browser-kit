import { stepMetadata, diagnose } from './lib/record.js'
import { compact } from './lib/perception.js'
import { ControlLearning } from './lib/learning.js'
import { chromium } from 'playwright'
import { act, frames } from './lib/actions.js'
import { writes, commands } from './lib/commands.js'
import { exportTrace } from './lib/trace.js'
import { Controls, frameFailure } from './lib/controls.js'
import { combinePlugins } from './lib/plugins.js'
import { navigateAndSettle, settle, listTabs } from './lib/runtime.js'
export { definePlugin, loadPlugins } from './lib/plugins.js'
export { diagnose }

// Only count trusted interactions during handoff. Never capture keys, values or URLs.
function observeHuman() {
  for (const type of ['click', 'change', 'submit']) {
    document.addEventListener(type, event => {
      if (event.isTrusted) window.reportInteraction(type).catch(() => {})
    }, true)
  }
}

export async function launch({ headed = false, channel = 'chrome', recordKeys = [], plugins = [], studio = false, dumpSnapshot, learning } = {}) {
  const browser = await chromium.launch({ headless: !headed, channel })
  try {
    const context = await browser.newContext()
    for (const p of combinePlugins(plugins).specs) await p.setupContext?.({context})
    let counts = null
    await context.exposeBinding('reportInteraction', (_, type) => {
      if (counts && typeof type === 'string' && Object.hasOwn(counts, type)) counts[type]++
    })
    await context.addInitScript(observeHuman)
    const page = await context.newPage()
    const session = createSession(page, { recordKeys, plugins, dumpSnapshot, learning, headed: headed || studio, contextReady:true, interactions: value => { counts = value } })
    await session.ready()
    return { ...session, get page() { return session.page }, close: () => browser.close() }
  } catch (error) {
    await browser.close()
    throw error
  }
}

// The caller owns an attached page. All commands are serialized, including handoffs.
export function createSession(page, { recordKeys, plugins = [], headed = false, interactions, contextReady=false, dumpSnapshot, learning=false } = {}) {
  const plugin = combinePlugins(plugins)
  const controls = new Controls(recordKeys, plugin)
  controls.dump=dumpSnapshot
  const inspector = new Controls(recordKeys, plugin)
  const quick = new Controls(recordKeys, plugin)
  if(learning)controls.learning=inspector.learning=quick.learning=learning instanceof ControlLearning?
    learning:new ControlLearning({dir:learning.dir})
  const automation=controls
  const context = page.context()
  const crashed = new WeakSet(), initialized = new WeakMap()
  const markCrash = p => crashed.add(p)
  let setup
  async function prepare(p) {
    if (!initialized.has(p)) {
      p.once('crash',markCrash)
      setup ??= (async()=>{
        if (!contextReady) for (const spec of plugin.specs) await spec.setupContext?.({context})
      })()
      initialized.set(p,setup.then(async()=>{
        for (const spec of plugin.specs) await spec.setupPage?.({page:p,context})
      }))
    }
    await initialized.get(p)
  }
  const history = []
  let paused = false, counts, queue = Promise.resolve()
  let tabBaseline
  const newTabs=()=>context.pages().flatMap((p,i)=>tabBaseline && !tabBaseline.has(p)?[i]:[])
  const current = () => page.isClosed() ? context.pages().at(-1) : page
  async function activate(next) {
    if (!next) throw Error('TAB_NOT_FOUND')
    if (page !== next) await Promise.all([controls.clear(),inspector.clear(),quick.clear()])
    page = next
    await prepare(page)
    await page.bringToFront()
  }
  async function ready() {
    if (page.isClosed()) await activate(current())
    await prepare(page)
    if (crashed.has(page)) {
      const failed=page
      await activate(await context.newPage())
      await failed.close().catch(()=>{})
      return false
    }
    return true
  }
  async function detect(p,cmd) {
    const specs=[]
    for (const spec of plugin.specs) {
      if (!spec.detect || await spec.detect({page:p,cmd})) specs.push(spec)
    }
    return specs
  }
  async function afterAction(cmd, popup, scan,controls=automation,captureAfter,navigate) {
    const warnings=[]
    if (['open','tab-new','reload','click','dblclick','press','upload'].includes(cmd)) {
      const result=navigate
        ? await navigateAndSettle(page,controls.config.mask,navigate,!plugin.specs.length)
        : await settle(page,controls.config.mask,{popup,probe:popup?450:300})
      if (result.page!==page) await activate(result.page)
      if (result.warning) warnings.push(result.warning)
      controls.active=await detect(page,cmd)
    }
    for (const spec of controls.active) {
      try { await spec.waitForReady?.({page,cmd}) }
      catch { warnings.push('PLUGIN_READY_FAILED') }
    }
    // The page is settled. Start the masked after-image alongside the readback.
    if(typeof captureAfter==='function')captureAfter()
    const data=await scan()
    if (warnings.length) data.warnings=warnings
    return data
  }
  async function perform(c,event,controls=automation) {
    const {cmd,url,diff,note,frame} = c
    if (paused && cmd !== 'resume' && controls!==quick) throw Error('PAUSED')
    if (page.isClosed()) await activate(current())
    const pages = context.pages()
    const snapshot = () => controls.scan(page,{diff,scope:frame ? frames(page,frame)[0] : undefined,limit:c.limit,brief:c.brief,compact:c.compact})
    switch (cmd) {
      case 'tab-list':
        return listTabs(context,page,tabBaseline,c.timeout)
      case 'tab-select':
        await activate(pages[c.index ?? 0])
        tabBaseline=undefined
        controls.active=await detect(page,cmd)
        return snapshot()
      case 'tab-close': {
        const target = pages[c.index ?? pages.indexOf(page)]
        if (!target) throw Error('TAB_NOT_FOUND')
        if (pages.length === 1) throw Error('LAST_TAB')
        await target.close()
        await activate(current())
        controls.active=await detect(page,cmd)
        return snapshot()
      }
      case 'tab-new':
      case 'open':
        if ((cmd === 'open' || url) && !['http:', 'https:', 'file:', 'data:','about:'].includes(new URL(url).protocol)) throw Error('INVALID_URL')
        tabBaseline=undefined
        if (cmd === 'tab-new') await activate(await context.newPage())
        await controls.clear()
        return afterAction(cmd,null,snapshot,controls,c.captureAfter,
          ()=>url && page.goto(url,{waitUntil:'domcontentloaded',timeout:20000}).catch(e=>{if(e.name==='TimeoutError')throw Error('NAVIGATION_TIMEOUT');throw e}))
      case 'reload':
        await controls.clear()
        return afterAction(cmd,null,snapshot,controls,undefined,
          ()=>page.reload({waitUntil:'domcontentloaded',timeout:20000}).catch(e=>{if(e.name==='TimeoutError')throw Error('NAVIGATION_TIMEOUT');throw e}))
      case 'trace':
        return exportTrace(history,c)
      case 'snap':
        return c.compact ? compact(await snapshot()) : snapshot()
      case 'pause':
        if (!headed) throw new Error('HEADED_REQUIRED')
        await quick.clear()
        await controls.clear()
        paused = true
        counts = { click: 0, change: 0, submit: 0 }
        interactions?.(counts)
        return { paused }
      case 'resume': {
        if (!paused) throw new Error('NOT_PAUSED')
        const snapshot = await controls.scan(page)
        await quick.clear()
        await inspector.clear()
        paused = false
        interactions?.(null)
        return { handoff: { counts: interactions ? counts : null, note: note || '' }, ...snapshot }
      }
      default: {
        let popup
        const opened=p=>{popup=p}
        const source=page
        const watch=['click','dblclick','press'].includes(cmd)
        if (watch) {
          tabBaseline=new WeakSet(pages)
          source.on('popup',opened)
        }
        try {
          const data = await act(page,controls,plugin,c,event)
          if (data !== undefined) return data
          if (!writes.has(cmd)) return snapshot()
          try {
            const result=await afterAction(cmd,watch?()=>popup:null,()=>controls.scan(page,{diff:true,limit:c.limit}),controls,c.captureAfter)
            return {executed:true,...result,...(cmd==='scroll' && {scroll:event.params})}
          } catch { return {executed:true,refreshRequired:true} }
        } finally { source.off('popup',opened) }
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
        if (paused && command.cmd!=='resume') throw Error('PAUSED')
        if(command.input!=null && (!['playwright','cdp'].includes(command.input) ||
          !writes.has(command.cmd) || ['upload','scroll'].includes(command.cmd))) throw Error('INVALID_INPUT_STRATEGY')
        if (command.brief && (command.cmd!=='snap' || command.compact || command.diff || command.limit!=null)) throw Error('INVALID_ARGUMENTS')
        if (command.limit!=null && (!Number.isSafeInteger(command.limit) || command.limit<0)) throw Error('INVALID_LIMIT')
        const recovered=!await ready()
        input.page=page
        if (recovered && !['open','snap','resume','tab-list','tab-select','trace'].includes(command.cmd)) throw Error('PAGE_CRASHED')
        for(const p of plugin.specs) {
          if (p.detect && !await p.detect(input)) continue
          active.push(p)
          await p.beforeAction?.(input)
        }
        controls.active=active
        const data = await perform(command,event)
        if (['click','dblclick','press','snap','wait','wait-for','wait-loading'].includes(command.cmd)){
          const added=newTabs()
          if(added.length)data.newTabs=added
        }
        if (recovered) (data.warnings ||= []).push('PAGE_REPLACED')
        event.ok = true
        for(const p of controls.active) {
          try {
            if (p.summarize && (data.controls || data.changed || data.lines || data.brief)) {
              data.plugins ||= Object.create(null)
              data.plugins[p.name]=await p.summarize({page:current(),cmd:command.cmd})
            }
            await p.afterAction?.({page:current(),cmd:command.cmd,result:data})
          } catch { (data.warnings ||= []).push('PLUGIN_POST_ACTION_FAILED') }
        }
        return data
      } catch (error) {
        const e=frameFailure(null,error)
        if(e.message==='WAIT_TIMEOUT' && newTabs().length)e.newTabs=newTabs()
        Object.assign(event,diagnose(e))
        for (const p of active) {
          try { await p.onError?.({...input,error:event.error}) } catch {}
        }
        throw e
      } finally {
        stepMetadata(command,event)
        if(controls.learning){
          event.seq=record?.seq??history.length+1
          await controls.learning.finish(event)
        }
        if(record) for(const k of ['params','target','to','inputMode','warnings','category','hint','recognition']) if(event[k]!=null) record[k]=event[k]
        if (command.cmd !== 'trace') history.push(event)
      }
    })
    queue = task.catch(() => {})
    return task
  }
  async function preview() {
    const p=current()
    await prepare(p)
    const active=await detect(p,'perception')
    if (paused) {
      const data=await inspector.scan(p,{limit:0,boxes:true,active})
      const items=data.controls.map(({ref,...item})=>({...item,ref:null,temporary:'v'+ref.slice(1)}))
      return {context:[],signals:[],...data,interactive:true,controls:items,viewport:p.viewportSize()}
    }
    return controls.scan(p,{preview:true,active})
  }
  async function manualInput(action) {
    if (!paused) throw Error('TAKEOVER_REQUIRED')
    const source=current()
    let popup
    const opened=p=>{popup=p}
    source.on('popup',opened)
    try {
      await action(source)
      const result=await settle(source,controls.config.mask,{popup:()=>popup,probe:450})
      if (result.page!==source) await activate(result.page)
    } finally { source.off('popup',opened) }
  }
  function pointer(x,y,button) {
    return manualInput(p=>p.mouse.click(x,y,{button}))
  }
  async function inspectorAction({action,id,value},record) {
    if (!paused) throw Error('TAKEOVER_REQUIRED')
    if (!['click','dblclick','rightclick','hover','fill'].includes(action) ||
        typeof id!=='string' || !/^v\d+$/.test(id)) throw Error('INVALID_INSPECTOR_ACTION')
    inspector.active=await detect(current(),action)
    const command={cmd:action,ref:'e'+id.slice(1),value}
    await manualInput(p=>act(p,inspector,plugin,command,record))
  }
  async function selectTab(next) {
    if (!paused) throw Error('TAKEOVER_REQUIRED')
    if (!context.pages().includes(next)) throw Error('TAB_NOT_FOUND')
    await activate(next)
  }
  async function studioCommand(command,event) {
    quick.active=await detect(current(),command.cmd)
    return perform(command,event,quick)
  }
  const observeInput=(event,point)=>inspector.learning?.hit(inspector,event,current(),point)
  return { send, ready, preview, pointer, inspectorAction, selectTab, studioCommand, observeInput, get page() { return current() }, dispose: () => {
    for (const p of context.pages()) p.off('crash',markCrash)
    return Promise.all([controls.clear(),inspector.clear(),quick.clear()])
  } }
}

export function createCLI(config) {
  return {run:async args=>(await import('./cli.js')).createCLI(config).run(args)}
}
