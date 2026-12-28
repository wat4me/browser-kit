import { masks } from './actions.js'

// One CDP session for all viewers. Never queue frames behind a slow reader.
export function createStream(current, plugin) {
  const clients = new Set()
  let channel, page, timer, latest, busy = false, last = 0, checked = 0
  let recording=false, recent, evidence, generation=0, invalidationOnly=false
  function invalidate(){
    evidence=recent=latest=undefined
    generation++
  }
  function remember(active,bytes,at,version){
    if(active===page && active===current() && generation===version)
      recent={page:active,url:active.url(),bytes,at}
  }
  function send(data,mode) {
    const line = JSON.stringify({data,mode})+'\n'
    for (const client of clients) if (!client.writableNeedDrain) client.write(line)
    last = Date.now()
  }

  async function detach() {
    const previous = channel
    page?.off('framenavigated',invalidate)
    page?.off('framedetached',invalidate)
    invalidate()
    channel = page = latest = undefined
    if (previous) await previous.detach().catch(() => {})
  }
  async function tick() {
    if (busy) return
    busy = true
    try {
      if (!clients.size && !recording) {
        clearInterval(timer)
        timer = null
        return await detach()
      }
      const active = current()
      if (!active || active.isClosed()) return
      const signalsOnly = !clients.size
      if (active !== page || signalsOnly !== invalidationOnly) {
        await detach()
        channel = await active.context().newCDPSession(active)
        const producer = channel
        producer.on('Page.screencastFrame', ({data,sessionId}) => {
          producer.send('Page.screencastFrameAck',{sessionId}).catch(() => {})
          if (channel === producer) {
            // Screenshot capture itself can trigger a repaint. Discard prior
            // frames, but allow the in-flight masked screenshot to finish.
            evidence=recent=undefined
            if(!signalsOnly) latest = data
          }
        })
        // Without a viewer we only need repaint notifications. Keep every
        // frame, but never transport a full viewport just to discard it.
        await producer.send('Page.startScreencast',{format:'jpeg',everyNthFrame:1,
          ...(signalsOnly ? {quality:10,maxWidth:64,maxHeight:64} : {quality:74})})
        invalidationOnly=signalsOnly
        page = active
        page.on('framenavigated',invalidate)
        page.on('framedetached',invalidate)
        last = checked = 0
      }
      if(!clients.size || invalidationOnly)return
      // A still page may not produce another event after a viewer joins.
      if (!latest && Date.now()-last < 2000) return
      if (Date.now()-checked < 180) return
      const data = latest
      latest = null
      const mask = masks(active,plugin)
      const privateArea = (await Promise.all(mask.map(m => m.count()))).some(Boolean)
      if (privateArea || !data) {
        checked = Date.now()
        const version=generation
        // A viewer may share an in-flight masked evidence capture. Never let
        // an older viewer request satisfy a fresh after-image or manual shot.
        const shared=evidence?.page===active && evidence.url===active.url() && checked-evidence.at<180
          ? evidence.promise : null
        const safe = await (shared || active.screenshot({mask,type:'jpeg',quality:72,timeout:2500}))
        if(!shared)remember(active,safe,checked,version)
        if (current() === active && generation===version) send(safe.toString('base64'),privateArea?'masked':'still')
      } else if (current() === active) send(data,'cdp')
    } catch {
      // Fail closed during navigation or if masking cannot be checked.
      await detach()
    } finally { busy = false }
  }
  return {
    record(enabled){
      recording=enabled
      if(recording && !timer){
        timer=setInterval(tick,65)
        tick()
      }
    },
    async capture(before=false){
      const active=current(), now=Date.now(), version=generation
      // Only persist mask-aware screenshots. CDP frames invalidate stale evidence.
      if(before && recent?.page===active && recent.url===active.url() && now-recent.at<450){
        // Give the compositor a chance to invalidate after scroll or layout changes.
        const painted=await Promise.race([
          active.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(true)))).catch(()=>false),
          new Promise(resolve=>setTimeout(resolve,60,false))
        ])
        if(painted && recent?.page===active && recent.url===active.url() && generation===version && current()===active && Date.now()-recent.at<450)return recent.bytes
      }
      const shot={page:active,url:active.url(),at:Date.now(),
        promise:active.screenshot({mask:masks(active,plugin),type:'jpeg',quality:72,timeout:4000})}
      evidence=shot
      try{
        const bytes=await shot.promise
        remember(active,bytes,shot.at,version)
        return bytes
      }finally{if(evidence===shot)evidence=undefined}
    },
    subscribe(res) {
      res.writeHead(200,{'Content-Type':'application/x-ndjson','X-Content-Type-Options':'nosniff'})
      res.flushHeaders()
      clients.add(res)
      res.once('close',() => clients.delete(res))
      last = 0
      timer ||= setInterval(tick,65)
      tick()
    },
    async close() {
      recording=false
      clearInterval(timer)
      for (const res of clients) res.end()
      clients.clear()
      await detach()
    }
  }
}
