import { common, startup, definition, optionsFor } from './commands.js'

const launchOptions=new Set(startup.map(s=>s.split('=')[0]))
const sessionOptions=new Set(common)
const invalid=()=>{throw Error('INVALID_ARGUMENTS')}

// Both CLI transports use the same grammar, including literal arguments after --.
export function parseNamed(tokens) {
  const command=parseCommand(tokens)
  const end=tokens.indexOf('--')
  const options=end<0?tokens:tokens.slice(0,end)
  const mode=options.findLast(a=>['--shots','--auto-shot','--no-auto-shot'].includes(a))
  const keep=options.findLast(a=>['--keep-open','--no-keep-open'].includes(a))
  if(mode)command.shots=mode!=='--no-auto-shot'
  if(keep)command.keepOpen=keep==='--keep-open'
  return command
}
function integer(value,min,max=Number.MAX_SAFE_INTEGER) {
  if(!/^\d+$/.test(value) || Number(value)<min || Number(value)>max) invalid()
  return Number(value)
}

export function parseCommand(tokens,{named=true}={}) {
  const split=tokens.indexOf('--')
  const head=split<0?tokens:tokens.slice(0,split)
  const isFlag=w=>w.startsWith('--') || w==='-f'
  const args=head.filter(w=>!isFlag(w))
  if(split>=0)args.push(...tokens.slice(split+1))
  const entry=definition(args[0])
  if(!named && entry.scope==='named') throw Error('NAMED_SESSION_REQUIRED')
  const supported=new Map(optionsFor(entry).map(s=>[s.split('=')[0],s.includes('=')]))
  const flags={}, seen=new Set()
  for(const word of head.filter(isFlag)){
    if(entry.name==='show' && word==='--workspace') continue // Legacy spelling, now the default.
    const eq=word.indexOf('=')
    const key=word==='-f'?'force':word.slice(2,eq<0?undefined:eq)
    const value=eq<0?true:word.slice(eq+1)
    if(seen.has(key) && !['key','plugin'].includes(key))invalid()
    seen.add(key)
    if(!supported.has(key)){
      if(entry.name!=='eval' || eq<0 || !/^[\w-]+$/.test(key) || launchOptions.has(key)) invalid()
      flags.args ||= Object.create(null)
      flags.args[key]=value
      continue
    }
    if(supported.get(key)!==(eq>=0) || value==='') invalid()
    if(launchOptions.has(key)||sessionOptions.has(key)){
      if(!named)throw Error('NAMED_SESSION_REQUIRED')
      continue
    }
    flags[key]=key==='limit'?integer(value,entry.name==='status'?1:0):value
  }
  const [cmd,a,b,d] = args
  if(flags.input && !['playwright','cdp'].includes(flags.input))invalid()
  if(cmd==='fill' && a!=null && b==null)throw Error('VALUE_REQUIRED')
  if(flags.brief && (flags.diff || flags.compact || flags.limit!=null))invalid()
  if(args.length-1<entry.min || (entry.max!==null && args.length-1>entry.max))invalid()
  if(flags.timeout!=null)integer(flags.timeout,1,30000)
  if(flags.state && !['visible','hidden'].includes(flags.state))invalid()
  if(cmd==='eval' && (flags.fn ? args.length!==1 : !args.slice(1).join(' ').trim()))invalid()
  if(cmd==='wait-loading' && a!=null && flags.timeout!=null)invalid()
  if(cmd==='wait-loading' && a!=null)integer(a,1,30000)
  if(cmd==='wait' && a!=null)integer(a,0,30000)
  if(cmd==='drag' && d!=null)integer(d,2,200)
  if(['tab-select','tab-close'].includes(cmd) && a!=null)integer(a,0)
  if(cmd==='scroll' && b!=null && flags.frame)invalid()
  if(cmd==='text' && ((a!=null && flags.sel) || (flags.exact && !a && !flags.sel)))invalid()
  if(cmd==='screenshot'){
    if([flags.sel,flags.clip,flags['full-page']].filter(Boolean).length>1)invalid()
    if((flags.exact || flags.frame) && !flags.sel)invalid()
    if(flags.padding!=null){
      if(!flags.sel && !flags.clip)invalid()
      integer(flags.padding,0,4096)
    }
    if(flags.clip){
      const parts=flags.clip.split(',')
      if(parts.length!==4 || parts.some(p=>!p.trim() || !Number.isFinite(Number(p))) || parts[2]<=0 || parts[3]<=0)invalid()
    }
  }
  const rest = args.slice(1).join(' ')
  return { ...flags,cmd,ref:a,url:a,note:rest,js:flags.fn ?? rest,direction:a,frame:flags.frame ?? (cmd==='scroll'?b:undefined),
    to:b,steps:d,key:a,ms:a,index:a,files:args.slice(2),path:a,fullPage:flags['full-page'],
    timeout:flags.timeout ?? (cmd==='wait-loading'?a:undefined),
    value:cmd==='type' ? rest : b === undefined ? undefined : args.slice(2).join(' ') }
}
