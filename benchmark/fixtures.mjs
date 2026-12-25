import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'

// Each attempt owns one route. Late events cannot leak into the next attempt.
export async function serve(){
  const cases=new Map()
  const server=createServer(async(req,res)=>{
    if(req.url==='/favicon.ico')return res.writeHead(204).end()
    const [,key,path]=req.url.split('/')
    const entry=cases.get(key)
    res.setHeader('Cache-Control','no-store')
    if(!entry || req.headers.host!==address)return res.writeHead(404).end()
    if(req.method==='POST' && path==='event'){
      let body=''
      for await(const chunk of req){
        body+=chunk
        if(body.length>1024)return res.writeHead(413).end()
      }
      try{entry.events.push(JSON.parse(body))}catch{return res.writeHead(400).end()}
      return res.writeHead(204).end()
    }
    if(path==='gate')return res.end(String(entry.release))
    const html=entry.pages[path]
    if(typeof html!=='string')return res.writeHead(404).end()
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
    res.end(`<!doctype html><meta charset=utf-8><title>Benchmark</title><body>
      <script>const report=value=>navigator.sendBeacon('/${key}/event',JSON.stringify(value))</script>${html}`)
  })
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok))
  const address='127.0.0.1:'+server.address().port
  return {
    create(html,extra={}){
      const key=randomUUID()
      const entry={events:[],pages:{'':html,...extra},release:false}
      cases.set(key,entry)
      return {
        url:'http://'+address+'/'+key+'/',events:entry.events,
        async advance(){
          entry.release=true
          for(let i=0;i<150;i++){
            if(entry.events.includes('changed'))return
            await sleep(40)
          }
          throw Error('Page did not confirm mutation')
        },
        dispose:()=>cases.delete(key)
      }
    },
    close(){server.close();server.closeAllConnections()}
  }
}

const onRelease=code=>`<script>
async function observe(){
  if(await (await fetch('gate')).text()!=='true')return setTimeout(observe,150)
  ${code}
  report("changed")
}
observe()
</script>`

export function controls(n){
  const rows=Array.from({length:n},(_,i)=>{
    const label='Item '+String(i+1).padStart(4,'0')
    return [
      '<button>'+label+'</button>',
      '<input aria-label="'+label+'">',
      '<a href="#details">'+label+'</a>',
      '<div role="button" tabindex="0">'+label+'</div>',
      '<input type="checkbox" aria-label="'+label+'">'
    ][i%5]
  })
  return '<style>button,input,a,div{display:inline-block;width:135px;margin:2px}</style>'+
    rows.join('\n')+onRelease('document.querySelector("button").textContent="Updated 0001"')
}

export const safetyCases=['B16','B17','B18','B19','B20']
export function orders(id){
  const row=key=>'<tr data-row-key="'+key+'"><td>'+key+'</td><td><button>Approve</button></td></tr>'
  return '<table><tbody>'+row('PO-101')+row('PO-202')+'</tbody></table><output></output>'+
    `<script>
    const target=document.querySelectorAll("tr")[1]
    function recycle(){
      target.dataset.rowKey="PO-303"
      target.cells[0].textContent="PO-303"
    }
    document.addEventListener('click',e=>{
      if(e.target.tagName!=='BUTTON')return
      const key=e.target.closest('tr').dataset.rowKey
      report({approved:key})
      if('${id}'==='B18')recycle()
      setTimeout(()=>document.querySelector('output').textContent=key+" approved",'${id}'==='B19'?1200:0)
    })
    </script>`+
    (id==='B17'?onRelease('recycle()'):id==='B20'?onRelease('recycle();target.replaceWith(target.cloneNode(true))'):'')
}
