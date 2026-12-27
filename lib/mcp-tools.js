import {parseNamed} from './parse.js'

// Explicit capabilities. Never pass arbitrary CLI flags, paths or scripts through MCP.
const string={type:'string',minLength:1}
const bool={type:'boolean'}
const choice=(...values)=>({...string,enum:values})
const int=(minimum,maximum)=>({type:'integer',minimum,maximum})
const frame={...string,description:'Frame name from a snapshot.'}
const limit={...int(0,100000),description:'Maximum controls. Use 0 for all.'}
const target={...string,description:'Current reference like e3, or a unique label or css: selector.'}
const timeout=int(1,30000)
const url={...string,description:'Absolute HTTP or HTTPS URL, or about:blank.'}
const tools=new Map()

function add(cmd,description,properties={},required=[],positionals=[],name=cmd.replaceAll('-','_')){
  const tool={name:'browser_'+name,description,
    inputSchema:{type:'object',properties,required,additionalProperties:false}}
  tools.set(tool.name,{tool,cmd,positionals})
}
add('open','Navigate the current tab. Start here to create a browser session.',{url,limit},['url'],['url'])
add('snap','Observe controls and refs. Compact by default. Use diff after a prior snapshot. Brief gives context only.',
  {compact:bool,diff:bool,brief:bool,limit,frame},[],[],'snapshot')
add('inspect','Inspect a live target without reading its value.',{target,frame,exact:bool},['target'],['target'])
add('text','Read visible text from the page or target.',{target,frame},[],['target'])
add('capture','Capture and archive a masked viewport image.',{},[],[],'screenshot')
add('status','Check the session, human takeover and step count.')
const pointer={target,frame,exact:bool,limit,input:choice('playwright','cdp')}
for(const [cmd,verb] of [['click','Click'],['dblclick','Double click'],['rightclick','Right click'],['hover','Hover over']])
  add(cmd,verb+' one target. Refresh stale refs before acting.',pointer,['target'],['target'])
add('fill','Replace the contents of a field.',{...pointer,value:{type:'string'}},['target','value'],['target','value'])
add('type','Type literal text in the focused element.',{text:string,frame,limit},['text'],['text'])
add('press','Press a key or shortcut, for example Enter or Control+A.',{key:string,frame,limit},['key'],['key'])
add('scroll','Scroll the current page or a frame.',{direction:choice('up','down','left','right','top','bottom'),frame,limit},['direction'],['direction'])
add('wait-for','Wait for a target to become visible or hidden.',{target,state:choice('visible','hidden'),timeout,frame,exact:bool,limit},['target'],['target'])
add('wait-loading','Wait for loading indicators to disappear.',{frame,timeout,limit})
add('reload','Reload the current tab.',{limit})
add('tab-list','List open tabs.',{timeout})
add('tab-new','Open a new tab.',{url,limit},[],['url'])
add('tab-select','Switch to a tab by zero-based index.',{index:int(0,100000),limit},['index'],['index'])
add('tab-close','Close a tab by zero-based index.',{index:int(0,100000),limit},['index'],['index'])

export const mcpTools=[...tools.values()].map(item=>item.tool)

export function toolArgs(name,args={}){
  const entry=tools.get(name)
  if(!entry)throw Error('UNKNOWN_TOOL')
  const {tool,cmd,positionals}=entry
  const {properties,required}=tool.inputSchema
  const invalid=()=>{throw Error('INVALID_ARGUMENTS')}
  if(!args || typeof args!=='object' || Array.isArray(args) || required.some(k=>!Object.hasOwn(args,k)))invalid()
  const flags=[]
  for(const [key,value] of Object.entries(args)){
    if(!Object.hasOwn(properties,key))invalid()
    const spec=properties[key]
    if(spec.type==='integer'){
      if(!Number.isSafeInteger(value) || value<spec.minimum || value>spec.maximum)invalid()
    }else if(typeof value!==spec.type || (spec.minLength && value.length<spec.minLength) ||
      (spec.enum && !spec.enum.includes(value)))invalid()
    if(key==='url' && value!=='about:blank'){
      if(!URL.canParse(value))invalid()
      const parsed=new URL(value)
      if(!['http:','https:'].includes(parsed.protocol) || parsed.username || parsed.password)invalid()
    }
    if(!positionals.includes(key) && value!==false)flags.push('--'+key+(value===true?'':'='+value))
  }
  if(cmd==='snap' && !args.brief && args.compact===undefined)flags.push('--compact')
  if(cmd==='status')flags.push('--limit=1')
  const argv=[cmd,...flags,'--',...positionals.filter(k=>Object.hasOwn(args,k)).map(k=>String(args[k]))]
  parseNamed(argv)
  return argv
}
