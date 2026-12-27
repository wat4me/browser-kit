// Keep the parser, CLI reference and execution sets on the same definitions.
const definitions = new Map()
export const common = Object.freeze(['quiet','shots','auto-shot','no-auto-shot','keep-open','no-keep-open','no-wait'])
export const startup = Object.freeze(['headed','plugin=FILE','key=ATTR','run=ID','task=TITLE','trace-file=FILE','shot-dir=DIR','no-learning'])
const target = ['frame=NAME','exact']
const snapshot = ['diff','compact','brief','limit=N','frame=NAME']
const write = [...target,'limit=N']

function define(syntax, description, options=[], scope='browser', action=false) {
  const [name,...positionals]=syntax.split(' ')
  const min=positionals.filter(p=>!p.startsWith('[')).length
  const max=syntax.includes('...') ? null : positionals.length
  if (definitions.has(name)) throw Error('DUPLICATE_COMMAND')
  if(action && !['upload','scroll'].includes(name)) options=[...options,'input=playwright|cdp']
  definitions.set(name,Object.freeze({name,syntax,description,scope,action,min,max,
    options:Object.freeze([...options])}))
}

define('open URL','Open a URL and return a snapshot. Startup options apply to a new session.',[...startup,'limit=N'])
define('reload','Reload the current tab and return a snapshot.',['limit=N'])
define('snap','Use --limit=0 for all controls, --diff for changes or --compact for short lines. --brief shows page context without updating refs or deltas.',snapshot)
for (const [name,verb] of Object.entries({click:'Click',dblclick:'Double-click',rightclick:'Right-click',hover:'Hover over'}))
  define(name+' TARGET',verb+' a unique control.',write,'browser',true)
define('fill TARGET VALUE...','Replace a field value. Use -- before literal option-like text.',write,'browser',true)
define('upload TARGET FILE...','Attach one or more local files.',write,'browser',true)
define('drag FROM TO [STEPS]','Drag between two controls in 2 to 200 steps.',write,'browser',true)
define('type TEXT...','Insert text at the current focus.',['frame=NAME','limit=N'],'browser',true)
define('press [KEY]','Press a key or key combination. Defaults to Enter.',['frame=NAME','limit=N'],'browser',true)
define('scroll [DIRECTION] [FRAME]','Scroll up, down, left, right, top, bottom or by signed pixels.',['frame=NAME','limit=N'],'browser',true)
define('wait [MS]','Wait 0 to 30000 milliseconds and observe.',['limit=N'])
define('wait-for TARGET','Wait for a target to be visible or hidden.',[...target,'state=visible|hidden','timeout=MS','limit=N'])
define('wait-loading [MS]','Wait for loading masks to clear.',['frame=NAME','timeout=MS','limit=N'])
define('inspect TARGET','Describe a live control without reading its value.',target)
define('text [TARGET]','Read text or inner HTML from a target or frame.',[...target,'sel=TARGET','html'])
define('eval [JS...]','Evaluate trusted JavaScript. Pass extra --name=value arguments to a function.',['frame=NAME','fn=JS'])
define('screenshot [FILE]','Save a PNG or JPEG. Choose one of --sel, --clip or --full-page.',
  [...target,'sel=TARGET','clip=X,Y,W,H','padding=PX','full-page'])
define('tab-list','List active and newly opened tabs. Optionally wait for a new tab without switching.', ['timeout=MS'])
define('tab-new [URL]','Open and activate a new tab.',['limit=N'])
define('tab-select INDEX','Activate a zero-based tab index.',['limit=N'])
define('tab-close [INDEX]','Close a tab, defaulting to the active tab.',['limit=N'])
define('pause','Pause automation for human control.')
define('resume [NOTE...]','Return control to automation with an optional note.')
define('trace [FILE]','Read or export the trace, including after session close.',['md'])
define('close','Close a session, respecting keep-open unless forced.',['force','finish'])
define('status','Inspect session state and recent history.',['limit=N'],'named')
define('capture','Save a manual screenshot in the current session.',[],'named')
define('show','Open Studio on this session and switch between this user’s sessions across projects.',[],'named')

export const commands=new Set()
export const writes=new Set()
for (const entry of definitions.values()) {
  if (entry.scope==='browser') commands.add(entry.name)
  if (entry.action) writes.add(entry.name)
}

export function definition(name) {
  const entry=definitions.get(name)
  if (!entry) throw Error('UNKNOWN_COMMAND')
  return entry
}

export function optionsFor(entry) {
  return [...entry.options,...common]
}

const extra=[
  'mcp [-s=NAME] [--headed] [--no-auto-shot] [--no-learning]',
  'show [--port=PORT] [--run=ID]',
  'sessions',
  'close-all [--force]',
  'kill --stale [--dry-run]',
  'kill INSTANCE [--force] [--dry-run]',
  'kill --all --force [--dry-run]',
  'run list | storage | detail ID | shots ID | evidence ID FILE | export ID [FILE]',
  'run favorite ID on|off | merge ID ID... | finish ID [--result=RESULT] [--summary=TEXT]',
  'mine [--controls] [--dir=PATH] [--min-sessions=N] [--since=SPAN|last] [--mark] [--unresolved] [--prune=SPAN] [--md] [--out=FILE]',
  '--run=ID --report'
]
const targets='eN | text | label:NAME | css:SELECTOR'
export const usage=[
  'browser-kit -s=NAME COMMAND [OPTIONS]  |  browser-kit [--headed] [URL]',
  'Interactive or piped JSON (one command per line). Use --headed for manual handoff.',
  'Session names are scoped to the current directory. show and sessions span projects. close-all targets the current directory.',
  'Targets: '+targets,
  'Commands: '+[...definitions.keys()].join(' '),
  ...extra,
  'Help: browser-kit help COMMAND | help --full | help --json | --version'
].join('\n')

export function help(args) {
  const names=args.filter(word=>!['--full','--json'].includes(word))
  if (names.length>1 || names.some(word=>word.startsWith('-'))) throw Error('INVALID_ARGUMENTS')
  if (!args.length) return usage
  const other=names.length ? extra.filter(line=>line.split(' ')[0]===names[0]) : extra
  let selected=[...definitions.values()]
  if (names.length) selected=other.length && !definitions.has(names[0]) ? [] : [definition(names[0])]
  if (args.includes('--json')) return JSON.stringify({version:1,targets,sessionOptions:selected.length?common:[],commands:selected,other})
  if (names[0]==='kill') return [...other,
    'Across all projects in this Browser Kit home. Use sessions to find the full instance ID.',
    '--stale removes confirmed dead records only. --dry-run previews without changing anything.',
    '--force interrupts active operations and overrides keep-open. --all requires --force unless previewing.'
  ].join('\n')
  if (!selected.length) return names[0]==='sessions'
    ? 'browser-kit sessions\n  List this user’s sessions across projects, source directories and code changes without printing access links or command history.'
    : other.join('\n')
  return [
    ...selected.map(d=>['browser-kit -s=NAME '+d.syntax,...d.options.map(o=>'[--'+o+']')].join(' ')+'\n  '+d.description),
    ...other,'Targets: '+targets,
    'Named session options: '+common.map(o=>'--'+o).join(' '),
    'Use -- to treat all following tokens as literal arguments.'
  ].join('\n')
}
