import { masks } from './actions.js'

// One CDP session for all viewers. Never queue frames behind a slow reader.
export function createStream(current, plugin) {
  const clients = new Set()
  let channel, page, timer, latest, busy = false, last = 0, checked = 0
  function send(data,mode) {
    const line = JSON.stringify({data,mode})+'\n'
    for (const client of clients) if (!client.writableNeedDrain) client.write(line)
    last = Date.now()
  }

  async function detach() {
    const previous = channel
    channel = page = latest = undefined
    if (previous) await previous.detach().catch(() => {})
  }
  async function tick() {
    if (busy) return
    busy = true
    try {
      if (!clients.size) {
        clearInterval(timer)
        timer = null
        return await detach()
      }
      const active = current()
      if (!active || active.isClosed()) return
      if (active !== page) {
        await detach()
        channel = await active.context().newCDPSession(active)
        const producer = channel
        producer.on('Page.screencastFrame', ({data,sessionId}) => {
          producer.send('Page.screencastFrameAck',{sessionId}).catch(() => {})
          if (channel === producer) latest = data
        })
        await producer.send('Page.startScreencast',{format:'jpeg',quality:74,everyNthFrame:1})
        page = active
        last = checked = 0
      }
      // A still page may not produce another event after a viewer joins.
      if (!latest && Date.now()-last < 2000) return
      if (Date.now()-checked < 180) return
      const data = latest
      latest = null
      const mask = masks(active,plugin)
      const privateArea = (await Promise.all(mask.map(m => m.count()))).some(Boolean)
      if (privateArea || !data) {
        checked = Date.now()
        const safe = await active.screenshot({mask,type:'jpeg',quality:72,timeout:2500})
        if (current() === active) send(safe.toString('base64'),privateArea?'masked':'still')
      } else if (current() === active) send(data,'cdp')
    } catch {
      // Fail closed during navigation or if masking cannot be checked.
      await detach()
    } finally { busy = false }
  }
  return {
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
      clearInterval(timer)
      for (const res of clients) res.end()
      clients.clear()
      await detach()
    }
  }
}
