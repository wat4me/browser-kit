import {createServer,connect} from 'node:net'
import {randomUUID,createHmac} from 'node:crypto'
import {createInterface} from 'node:readline'
import {mkdir,chmod,rmdir} from 'node:fs/promises'
import {once} from 'node:events'

const windows=process.platform==='win32'
const maxBytes=262144
const endpoint=id=>windows?'\\\\.\\pipe\\browser-kit-'+id:'/tmp/browser-kit-'+id+'/cli.sock'
const proof=(token,nonce)=>createHmac('sha256',token).update('browser-kit-ipc:'+nonce).digest('hex')

// Only expose the named CLI grammar. Viewer credentials and raw daemon
// commands are never accepted on this transport.
export async function listenNative(session,token,run){
  const id=randomUUID()
  const dir='/tmp/browser-kit-'+id
  const path=endpoint(id)
  const sockets=new Set()
  const server=createServer(socket=>{
    sockets.add(socket)
    socket.once('close',()=>sockets.delete(socket))
    socket.on('error',()=>socket.destroy())
    socket.setTimeout(3000,()=>socket.destroy())
    socket.write(session+'\n')
    serve(socket).catch(()=>socket.destroy())
  })
  async function serve(socket){
    let authenticated=false
    let pending=Buffer.alloc(0)
    for await(const chunk of socket){
      let offset=0
      while(offset<chunk.length){
        const end=chunk.indexOf(10,offset)
        const part=chunk.subarray(offset,end<0?chunk.length:end)
        if(pending.length+part.length>maxBytes)return socket.destroy()
        pending=pending.length?Buffer.concat([pending,part]):part
        if(end<0)break
        const request=JSON.parse(pending.toString('utf8'))
        pending=Buffer.alloc(0)
        offset=end+1
        if(request?.instance!==session)return socket.destroy()
        if(!authenticated){
          if(typeof request.challenge==='string' && /^[a-f0-9-]{36}$/.test(request.challenge)){
            socket.write(proof(token,request.challenge)+'\n')
            continue
          }
          if(request.token!==token || request.argv!==undefined)return socket.destroy()
          authenticated=true
          socket.setTimeout(0)
          socket.write('OK\n')
          continue
        }
        let result
        try {result=await run(request)}
        catch(error){result={ok:false,error:/^[A-Z_]+$/.test(error.message)?error.message:'REQUEST_FAILED'}}
        if(socket.destroyed)return
        if(!socket.write(JSON.stringify(result)+'\n'))await once(socket,'drain')
      }
    }
  }
  server.maxConnections=128
  if(!windows)await mkdir(dir,{mode:0o700})
  async function close(){
    for(const socket of sockets)socket.destroy()
    if(server.listening)await new Promise(resolve=>server.close(resolve))
    if(!windows)await rmdir(dir).catch(()=>{})
  }
  try{
    server.listen(path)
    await once(server,'listening')
    if(!windows)await chmod(path,0o600)
    return {id,close}
  }catch(error){
    await close()
    throw error
  }
}

// Node clients cannot query the named-pipe server PID. Authenticate the peer
// before sending any credentials. The caller serializes all exchanges.
export async function connectNative(info){
  if(!/^[a-f0-9-]{36}$/.test(info.nativeIpc))throw Error('IPC_UNAVAILABLE')
  const socket=connect(endpoint(info.nativeIpc))
  const lines=createInterface({input:socket,crlfDelay:Infinity})
  const reader=lines[Symbol.asyncIterator]()
  socket.on('error',()=>socket.destroy())
  async function exchange(data,ms=2000){
    const timer=setTimeout(()=>socket.destroy(),ms)
    try{
      if(socket.destroyed)throw Error('SESSION_UNAVAILABLE')
      if(data)socket.write(data+'\n')
      const reply=await reader.next()
      if(reply.done)throw Error('SESSION_UNAVAILABLE')
      return reply.value
    }catch{
      socket.destroy()
      throw Error('SESSION_UNAVAILABLE')
    }finally{clearTimeout(timer)}
  }
  const instance=info.session
  try{
    const challenge=randomUUID()
    if(await exchange()!==instance ||
       await exchange(JSON.stringify({instance,challenge}))!==proof(info.token,challenge) ||
       await exchange(JSON.stringify({instance,token:info.token}))!=='OK')
      throw Error('SESSION_IDENTITY_MISMATCH')
    return {
      async send(argv){
        const data=JSON.stringify({instance,argv,maskText:true})
        if(Buffer.byteLength(data)>maxBytes)throw Error('REQUEST_TOO_LARGE')
        return JSON.parse(await exchange(data,60000))
      },
      close(){socket.destroy()}
    }
  }catch(e){socket.destroy();throw e}
}
