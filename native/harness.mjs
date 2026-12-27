import {execFile,spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
const local=path=>fileURLToPath(new URL(path,import.meta.url))
const bin=local('./target/release/browser-kit'+(process.platform==='win32'?'.exe':''))
const cli=local('../cli.js')
export async function fixture(){
  const cwd=await mkdtemp(join(tmpdir(),'bk-native-'))
  const env={...process.env,BROWSER_KIT_HOME:join(cwd,'home')}
  delete env.BROWSER_KIT_NATIVE_HTTP
  delete env.BROWSER_KIT_NATIVE_PROFILE
  const name='n'+randomUUID().slice(0,10)
  async function run(native,args,{profile=false,global=false,binary=bin,http=false}={}){
    const cmd=global?args:['-s='+name,...args]
    const flags=profile?['--import',new URL('./profile.mjs',import.meta.url).href]:[]
    const startedAt=Date.now(),start=performance.now()
    const {stdout,stderr,code=0}=await promisify(execFile)(native?binary:process.execPath,native?cmd:[...flags,cli,...cmd],{
      cwd,env:{...env,...(profile && {BROWSER_KIT_NATIVE_PROFILE:'1'}),...(http && {BROWSER_KIT_NATIVE_HTTP:'1'})},windowsHide:true,maxBuffer:16*1024*1024,timeout:70000
    }).catch(e=>{if(e.code!==1)throw e;return e})
    return {startedAt,ms:performance.now()-start,stdout:stdout.trim(),stderr:stderr.trim(),code}
  }
  function pipe(){
    const child=spawn(bin,['-s='+name,'pipe'],{cwd,env,windowsHide:true,stdio:['pipe','pipe','inherit']})
    const done=once(child,'close')
    const lines=createInterface({input:child.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]()
    return {
      async send(argv){
        child.stdin.write((typeof argv==='string'?argv:JSON.stringify(argv))+'\n')
        const response=await lines.next()
        if(response.done)throw Error('IPC closed before responding')
        return JSON.parse(response.value)
      },
      async close(){
        child.stdin.end()
        return (await done)[0]
      }
    }
  }
  return {run,pipe,cwd,env,name,async close(){
    const result=await run(false,['close','--force'])
    if(result.code && !result.stdout.includes('SESSION_NOT_RUNNING'))throw Error('Cleanup failed: '+cwd)
    await rm(cwd,{recursive:true,force:true,maxRetries:10})
  }}
}
