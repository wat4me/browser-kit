// Class fallbacks for widgets with no semantic role. Explicit ARIA always wins.
export const widgets = {
  combobox: '.ant-select-selector,.el-select__wrapper',
  option: '.ant-select-item-option,.el-select-dropdown__item',
  treeitem: '.ant-tree-node-content-wrapper,.el-tree-node__content',
  tab: '.ant-tabs-tab-btn,.el-tabs__item',
  menuitem: '.ant-menu-item,.el-menu-item',
  switch: '.ant-switch,.el-switch',
  checkbox: '.ant-checkbox-wrapper,.el-checkbox',
  radio: '.ant-radio-wrapper,.el-radio',
  button: '.ant-btn,.el-button,.ant-pagination-item,.el-pager li'
}
const roles = 'button link checkbox radio switch tab treeitem option listbox combobox textbox searchbox spinbutton slider menuitem menuitemcheckbox menuitemradio scrollbar'.split(' ')
export const selector = ['button','a[href]','input:not([type=hidden])','textarea','select','summary',
  '[contenteditable="true"]','[contenteditable=""]','[onclick]','[draggable=true]',
  ...roles.map(role => '[role='+role+']'),...Object.values(widgets)].join(',')

export function perception(plugin) {
  return {
    widgets,
    private: ['[data-private]',...plugin.privateSelectors].join(','),
    modal: ['dialog[open]','[role=dialog]','[role=alertdialog]','.ant-modal','.el-dialog',...plugin.modalSelectors].join(','),
    mask: ['[aria-busy=true]','[role=progressbar]:not([aria-valuenow])','.ant-spin-spinning','.el-loading-mask',...plugin.maskSelectors].join(',')
  }
}

// Playwright serializes this function. Reuse exactly the same binding on scan and dispatch.
export function describe(el, config, hints, prior) {
  if (Array.isArray(el)) {
    const [nodes,settings,tracking,origin,scan] = el
    if(origin!=null && performance.timeOrigin!==origin)throw Error('FRAME_NAVIGATED')
    return nodes.map((node,index) => {
      const item=describe(node,settings)
      if(!tracking || !item.visible || item.sensitive)return item
      if(node.matches('input,textarea,select,[contenteditable]')){
        const value=node.multiple && node.selectedOptions ? JSON.stringify([...node.selectedOptions].map(o=>o.value)) :
          node.isContentEditable ? node.innerText : node.value
        const previous=tracking.get(node)
        item.version=(previous?.version??0)+Number(!!previous && previous.value!==value)
        tracking.set(node,{value,version:item.version,index,scan})
      }else if(scan)tracking.set(node,{index,scan})
      // Record a unique identity before the node can be replaced. Never use it for writes.
      for(const key of ['data-testid','data-test','data-qa','data-ai-id','id','name']){
        const v=node.getAttribute(key)
        if(!v || v.length>96 || /^(?:rc-|react-|ext-gen|:r)|\d{6,}|[a-f0-9]{12,}/i.test(v))continue
        const css=node.localName+'['+key+'="'+CSS.escape(v)+'"]'
        if(node.getRootNode()===document && document.querySelectorAll(css).length===1){
          item.waitSelector=css
          break
        }
      }
      return item
    })
  }
  const {keys:attributes,widgets,private:secret,modal} = config
  const root = el.getRootNode()
  const inDoc = hints && root === document
  const rect = el.getBoundingClientRect()
  const x = (Math.max(rect.left,0)+Math.min(rect.right,innerWidth))/2
  const y = (Math.max(rect.top,0)+Math.min(rect.bottom,innerHeight))/2
  const offscreen = rect.right<=0 || rect.bottom<=0 || rect.top>=innerHeight || rect.left>=innerWidth
  const hit = !offscreen && root.elementFromPoint?.(x,y)
  const hasModal = inDoc ? hints.hasModal : !!document.querySelector('dialog:modal')
  const blocked = !!hit && !el.contains(hit) && !hit.contains(el) || hasModal && el.matches(':not(:modal)') && !el.closest('dialog:modal')
  const visible = el.isConnected && rect.width>0 && rect.height>0 && el.checkVisibility({opacityProperty:true,visibilityProperty:true}) && !el.closest('[aria-hidden=true]') &&
    !(el.matches('input[type=checkbox],input[type=radio]') && el.closest('.el-checkbox,.el-radio,.ant-checkbox-wrapper,.ant-radio-wrapper'))
  const disabled = el.matches(':disabled,.is-disabled,.ant-btn-disabled') || !!el.closest('[aria-disabled=true],[inert]')
  if (prior && visible && prior.disabled === disabled && !!prior.offscreen === offscreen &&
      !!prior.obscured === (!offscreen && !!blocked) &&
      (!el.matches('input[type=checkbox],input[type=radio]') || el.hasAttribute('aria-checked') ||
        prior.checked === (el.indeterminate ? 'mixed' : el.checked))) {
    if (prior.box.x !== rect.x || prior.box.y !== rect.y || prior.box.width !== rect.width || prior.box.height !== rect.height)
      prior.box = {x:rect.x,y:rect.y,width:rect.width,height:rect.height}
    return prior
  }
  const noSecret = inDoc && !hints.hasSecret
  const selectable = 'input,textarea,select,[contenteditable=true],[contenteditable=""],[role=textbox],[role=searchbox]'
  const clean = s => (s || '').replace(/\s+/g,' ').trim()
  const safe = node => {
    if (!node || (!noSecret && node.closest(secret)) || node.matches(selectable)) return ''
    if (!node.firstElementChild) return clean(node.textContent)
    if (!node.querySelector((noSecret ? '' : secret+',')+selectable+', [role=group], [role=treeitem], [role=menu]')) return clean(node.innerText || node.textContent)
    const copy = node.cloneNode(true)
    copy.querySelectorAll((noSecret ? '' : secret+',')+selectable+', [role=group], [role=treeitem], [role=menu]').forEach(n=>n.remove())
    return clean(copy.textContent)
  }
  const attr = key => el.getAttribute('aria-'+key)
  const refs = key => !attr(key) ? '' : (attr(key)||'').split(/\s+/).map(id => safe(root.getElementById(id))).join(' ').trim()
  const component = el.classList.length ? Object.keys(widgets).find(k=>el.matches(widgets[k])) : undefined
  const input = el.matches(selectable)
  const native = {a:'link',summary:'button',select:el.multiple?'listbox':'combobox',textarea:'textbox',
    input:({checkbox:'checkbox',radio:'radio',range:'slider',number:'spinbutton',search:'searchbox',submit:'button',reset:'button',button:'button',file:'file'})[el.type] || 'textbox'}
  const role = el.getAttribute('role') || component || native[el.localName] || (el.isContentEditable?'textbox':el.localName)
  const action = ['button','link','menuitem'].includes(role)
  const hidden = noSecret ? false : !!el.closest(secret)
  const form = inDoc && !hints.hasForm ? null : el.closest('.ant-form-item,.el-form-item')
  const text = hidden ? '' : clean(refs('labelledby') || attr('label') || (!(inDoc && !hints.hasLabel) && safe(el.labels?.[0])) ||
    safe(form?.querySelector('label')) || (!input && !['combobox','listbox','textbox','searchbox'].includes(role) && safe(el)) ||
    el.getAttribute('placeholder') || el.title || el.querySelector('img[alt]')?.alt || safe(el.querySelector('svg title')))
  const records = []
  for (let node = el; node; node = node.parentElement || node.getRootNode().host) {
    if (!node.hasAttributes()) continue
    const keys = attributes.filter(a => node.hasAttribute(a)).map(a => [a, node.getAttribute(a)])
    if (node.matches('tr,[role=row],li,[role=listitem]') && node.id) keys.push(['id', node.id])
    if (keys.length) records.push(keys)
  }
  const row = inDoc && !hints.hasRow ? null : el.closest('tr,[role=row]')
  const rowLabel = safe(row?.querySelector('th[scope=row],[role=rowheader],td:first-child,[role=gridcell]'))
  const nativeCheck = el.matches('input[type=checkbox],input[type=radio]') ? el : el.querySelector('input[type=checkbox],input[type=radio]')
  const state = (name, fallback) => attr(name) == null ? fallback : attr(name)==='mixed'?'mixed':attr(name)==='true'
  const description = hidden ? '' : refs('describedby')
  const inDialog = inDoc && !hints.hasDialog ? false : !!el.closest(modal)
  const view = {
    role, label:text.slice(0,120), keyed:records.length>0,
    disabled,
    checked:state('checked',nativeCheck ? (nativeCheck.indeterminate?'mixed':nativeCheck.checked) :
      component && ['checkbox','switch','radio'].includes(role) ? el.matches('.is-checked,.ant-switch-checked,.ant-checkbox-wrapper-checked,.ant-radio-wrapper-checked') : undefined),
    expanded:state('expanded',el.matches('summary')?el.parentElement.open:undefined),
    selected:state('selected',component && ['option','tab'].includes(role)?el.matches('.is-active,.is-selected,.selected,.ant-select-item-option-selected')||!!el.closest('.ant-tabs-tab-active'):undefined),
    pressed:state('pressed'),
    ...(description && {description:description.slice(0,120)}),
    ...(rowLabel && !hidden && {row:rowLabel.slice(0,70)}),
    ...(el.required||state('required') ? {required:true}:{}),
    ...(el.readOnly||state('readonly') ? {readonly:true}:{}),
    ...(attr('invalid') && attr('invalid')!=='false'?{invalid:true}:{}),
    ...(el.matches('input[type=password],[autocomplete=one-time-code]')||hidden?{sensitive:true}:{}),
    ...(attr('level')?{level:attr('level')}:{}),
    ...(inDialog?{inDialog:true}:{}),
    ...(offscreen?{offscreen:true}:blocked?{obscured:true}:{}),
    ...(el.matches('[draggable=true]')?{draggable:true}:{})
  }
  return {
    binding:JSON.stringify([location.href,role,el.id,el.getAttribute('name'),el.type,
      el.getAttribute('href'),el.getAttribute('data-action'),action?text:null,records]),
    visible, box:{x:rect.x,y:rect.y,width:rect.width,height:rect.height}, ...view
  }
}

function scanDocument(args, describeNode, watch) {
  const [sel, settings, tracking, registry, origin, scan, preview, start, hasBaseline, cacheable] = args
  let nextId = start
  if (origin != null && performance.timeOrigin !== origin) throw Error("FRAME_NAVIGATED")
  const cache = registry?.cache
  // Consume the old generation before doing work. On failure the next scan rebuilds.
  if (!preview && registry) registry.cache = null
  if (cache && !preview) {
    cache.consume(cache.observer.takeRecords())
    cache.observer.disconnect()
  }
  let incremental = !!(!preview && hasBaseline && cacheable && cache && !cache.invalid &&
    cache.url === location.href && !cache.elements.some(el => el.shadowRoot))
  // Reconcile only added subtrees. A move is also an insertion: its enclosing
  // record, privacy boundary and inherited state may have changed.
  const inserted = new Set()
  if (incremental && cache.structural) {
    for (const root of cache.added) {
      if (root.getRootNode() !== document || inserted.has(root)) continue
      inserted.add(root)
      for (const el of root.querySelectorAll('*')) inserted.add(el)
    }
    for (const el of inserted) {
      if (el.shadowRoot) incremental = false
      cache.dirty.add(el)
    }
  }
  const structural = incremental && cache.structural
  let nodes = incremental ? cache.nodes : []
  let elements = incremental ? cache.elements : []
  if (structural) {
    const retained = el => !inserted.has(el) && el.getRootNode() === document
    elements = elements.filter(retained)
    nodes = nodes.filter(retained)
    for (const el of inserted) {
      elements.push(el)
      if (el.matches(sel)) nodes.push(el)
    }
    nodes.sort((a,b) => a === b ? 0 : a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)
  }
  let shadow = false
  const collect = root => {
    for (const el of root.querySelectorAll(sel)) nodes.push(el)
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT)
    while (walk.nextNode()) {
      const el = walk.currentNode
      if (el.shadowRoot) {
        shadow = true
        collect(el.shadowRoot)
      } else if (cacheable && !preview) elements.push(el)
    }
  }
  if (!incremental) collect(document)
  const hints = {
    hasModal: !!document.querySelector("dialog:modal"),
    hasSecret: !!document.querySelector(settings.private),
    hasForm: !!document.querySelector(".ant-form-item,.el-form-item"),
    hasDialog: !!document.querySelector(settings.modal),
    hasRow: !!document.querySelector("tr,[role=row]"),
    hasLabel: !!document.querySelector("label")
  }
  const waitKeys = ["data-testid","data-test","data-qa","data-ai-id","id","name"]
  const waitNoise = /^(?:rc-|react-|ext-gen|:r)|\d{6,}|[a-f0-9]{12,}/i
  let waitCounts = incremental ? cache.waitCounts : null
  if (tracking && !preview && (!incremental || structural)) {
    waitCounts = new Map()
    for (const el of document.querySelectorAll("[data-testid],[data-test],[data-qa],[data-ai-id],[id],[name]")) {
      for (const key of waitKeys) {
        const v = el.getAttribute(key)
        if (!v || v.length > 96 || waitNoise.test(v)) continue
        const k = el.localName + "\0" + key + "\0" + v
        waitCounts.set(k, (waitCounts.get(k) || 0) + 1)
      }
    }
  }
  const nextByRef = !preview && registry ? new Map() : null
  const nextByNode = !preview && registry ? new WeakMap() : null
  const canWatch = cacheable && !shadow && !preview && registry
  const reusable = new WeakMap()
  const items = [], removed = []
  const order = structural ? [] : null
  let described = 0
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index]
    // Only leaf controls with self-contained labels can reuse their description.
    // Rows, labels, nested widgets and ARIA references can depend on distant nodes.
    const prior = incremental && !cache.dirty.has(node) &&
      !(structural && hints.hasLabel && node.labels?.length) ? cache.reusable.get(node) : null
    const previousBox = prior?.box
    const previousSelector = prior?.waitSelector
    if (structural) order.push(registry.byNode.get(node)?.index ?? -1)
    const item = describeNode(node, settings, hints, prior)
    if (item !== prior) described++
    if (!item.visible) {
      if (incremental && registry.byNode.has(node)) removed.push(index)
      continue
    }
    const version = item.version
    const prev = registry?.byNode.get(node)
    const matchedRef = prev?.binding === item.binding ? prev.ref : null
    const id = matchedRef || (preview ? "new" + items.length : "e" + nextId++)
    if (tracking && !preview && !item.sensitive) {
      if (node.matches("input,textarea,select,[contenteditable]")) {
        const value = node.multiple && node.selectedOptions ? JSON.stringify([...node.selectedOptions].map(o => o.value)) :
          node.isContentEditable ? node.innerText : node.value
        const previous = tracking.get(node)
        item.version = (previous?.version ?? 0) + Number(!!previous && previous.value !== value)
        tracking.set(node, { value, version: item.version, index, scan })
      } else if (scan) tracking.set(node, { index, scan })
      if ((item !== prior || structural) && node.getRootNode() === document) {
        if (item.waitSelector) delete item.waitSelector
        for (const key of waitKeys) {
          const v = node.getAttribute(key)
          if (!v || v.length > 96 || waitNoise.test(v)) continue
          if (waitCounts.get(node.localName + "\0" + key + "\0" + v) === 1) {
            item.waitSelector = node.localName + "[" + key + "=\"" + CSS.escape(v) + "\"]"
            break
          }
        }
      }
    }
    if (nextByRef) {
      nextByRef.set(id, node)
      nextByNode.set(node, { ref: id, binding: item.binding, index })
    }
    if (item === prior || (canWatch && !node.firstElementChild && !(hints.hasLabel && node.labels?.length) &&
        !node.matches('[aria-labelledby],[aria-describedby],[contenteditable],summary') &&
        !node.isContentEditable && !(hints.hasRow && node.closest('tr,[role=row]')) &&
        !(hints.hasForm && node.closest('.ant-form-item,.el-form-item')))) reusable.set(node,item)
    if (item !== prior || item.version !== version || item.box !== previousBox || item.waitSelector !== previousSelector)
      items.push({ index, id, ref: preview ? matchedRef : id, ...item })
  }
  if (nextByRef) {
    registry.byRef = nextByRef
    registry.byNode = nextByNode
  }
  if (canWatch && nextByRef.size) {
    registry.cache = watch({ nodes, elements, reusable, waitCounts, keys:settings.keys, url:location.href, dirty:new Set() })
  }
  // Avoid Playwright's per-property protocol envelopes for large batches.
  const packed = items.length > 16
  return { items:packed ? JSON.stringify(items) : items, packed, nextId, incremental, removed, described, order }
}

function watchDocument(state) {
  state.added = new Set()
  state.structural = false
  state.consume = records => {
    for (const record of records) {
      if (record.type === 'attributes' && (state.keys.includes(record.attributeName) ||
          !/^(aria-(label|checked|expanded|selected|pressed|invalid|required|readonly)|disabled|readonly|required)$/.test(record.attributeName))) {
        state.invalid = true
        state.observer.disconnect()
        return
      }
      if (record.type === 'childList') {
        for (const node of record.removedNodes) if (node.nodeType === 1) state.structural = true
        for (const node of record.addedNodes) if (node.nodeType === 1) {
          state.structural = true
          state.added.add(node)
        }
      }
      state.dirty.add(record.type === 'characterData' ? record.target.parentElement : record.target)
      // Avoid retaining unbounded transient subtrees on busy pages between scans.
      if (state.added.size + state.dirty.size > 4096) {
        state.invalid = true
        state.observer.disconnect()
        return
      }
    }
  }
  state.observer = new MutationObserver(state.consume)
  state.observer.observe(document,{subtree:true,childList:true,characterData:true,attributes:true})
  return state
}

// Keep scan and dispatch on the same serialized description logic.
export const scanFrame = new Function('return args => ('+scanDocument.toString()+')(args,'+describe.toString()+','+watchDocument.toString()+')')()

export function summarize(config) {
  const visible = el => el.checkVisibility({visibilityProperty:true,opacityProperty:true}) && el.getClientRects().length && !el.closest('[aria-hidden=true],'+config.private)
  const all = (selector,root=document) => [...root.querySelectorAll(selector)].filter(visible)
  const label = el => {
    if(!el || el.closest(config.private))return ''
    const copy=el.cloneNode(true)
    copy.querySelectorAll(config.private+',input,textarea,select,[contenteditable],script,style').forEach(n=>n.remove())
    return (el.getAttribute('aria-label')||copy.textContent||'').trim().replace(/\s+/g,' ').slice(0,120)
  }
  const tables=all('table,[role=grid],[role=treegrid],[role=table]').slice(0,8).map(table=>({
    columns:all('thead th,[role=columnheader]',table).slice(0,12).map(label),
    rows:all('tbody tr,[role=row]',table).filter(row=>!row.querySelector('[role=columnheader]')).length
  }))
  const dialogs=all(config.modal).map(el=>el.getAttribute('aria-label')||label(document.getElementById(el.getAttribute('aria-labelledby')))||label(el.querySelector('h1,h2,h3,.ant-modal-title,.el-dialog__title'))||'Dialog')
  const alerts=all('[role=alert],[role=status],.ant-message-notice,.el-message').map(label).filter(Boolean).slice(0,6)
  const headings=all('h1,h2,[role=heading]').map(label).filter(Boolean).slice(0,6)
  const text=[]
  if(config.collectText && document.body){
    const walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT)
    let remaining=32000
    while(remaining>0 && walk.nextNode()){
      const el=walk.currentNode.parentElement
      const line=walk.currentNode.data.trim().replace(/\s+/g,' ')
      if(!line || el.closest('script,style,noscript,textarea,select,[contenteditable],[role=textbox],[role=searchbox]') || !visible(el))continue
      text.push(line.slice(0,remaining))
      remaining-=line.length
    }
  }
  return {tables,dialogs,alerts,headings,loading:all(config.mask).length>0,
    text:text.length>32 ? JSON.stringify(text) : text,origin:performance.timeOrigin}
}
const aliases = new WeakMap()
export function frameName(frame) {
  if (!frame.parentFrame()) return 'main'
  if (frame.name()) return frame.name()
  const page = frame.page()
  if (!aliases.has(page)) aliases.set(page,{next:1, ids:new WeakMap()})
  const {ids} = aliases.get(page)
  if (!ids.has(frame)) ids.set(frame,'@frame-'+aliases.get(page).next++)
  return ids.get(frame)
}

// A concise representation for agents. Keep the structured snapshot as the default.
export function compact(snapshot) {
  const lines = []
  for (const f of snapshot.context || []) {
    for (const key of ['headings','dialogs','alerts']) for (const label of f[key] || [])
      lines.push(f.frame+' '+key+' '+JSON.stringify(label))
    for (const table of f.tables || []) lines.push(f.frame+' table '+table.rows+' rows '+JSON.stringify(table.columns))
  }
  for (const [key, sign] of [['controls',''],['added','+ '],['changed','~ ']]) {
    for (const c of snapshot[key] || []) {
      const {ref,frame,role,label,row,description,...rest} = c
      const flags = Object.entries(rest).filter(([k,v])=>v!==undefined && (v!==false || !['disabled','keyed'].includes(k)))
      const parts = [sign+ref,frame==='main'?'':'@'+frame,role,JSON.stringify(label),row && 'row='+JSON.stringify(row),
        ...flags.map(([k,v])=>v===true?k:k+'='+v),description && JSON.stringify(description)]
      lines.push(parts.filter(Boolean).join(' '))
    }
  }
  for (const ref of snapshot.removed || []) lines.push('- '+ref)
  return {signals:snapshot.signals || [], lines, ...(snapshot.omitted && {omitted:snapshot.omitted}),
    ...(snapshot.warnings && {warnings:snapshot.warnings}),
    ...(snapshot.textChanges && {textChanges:snapshot.textChanges}),...(snapshot.snapshotFile && {snapshotFile:snapshot.snapshotFile})}
}
