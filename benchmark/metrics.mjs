import {encode} from 'gpt-tokenizer/encoding/o200k_base'

export function refs(name,text) {
  if(name==='browser-kit'){
    const data=JSON.parse(text)
    if(data.controls)return data.controls.map(c=>({label:c.label,ref:c.ref}))
    return (data.lines||[]).map(line=>line.match(/^(e\d+)\s+\S+\s+"([^"]+)"/))
      .filter(Boolean).map(([,ref,label])=>({label,ref}))
  }
  return text.split('\n').flatMap(line=>{
    const found=line.match(/(?:button|textbox|link|checkbox) "([^"]+)".*?\bref=((?:f\d+)?e\d+)\b/)
    return found?[{label:found[1],ref:found[2]}]:[]
  })
}

export function coverage(name,text,n){
  const ids=new Set(),seen=new Set()
  for(const {label,ref} of refs(name,text)){
    const match=label?.match(/^Item (\d{4})$/)
    if(/^(?:f\d+)?e\d+$/.test(ref) && match && +match[1]>0 && +match[1]<=n && !seen.has(ref)){
      ids.add(match[1])
      seen.add(ref)
    }
  }
  return ids.size
}

export const payload=text=>({bytes:Buffer.byteLength(text),tokens:encode(text).length})
// Preserve the provider's counters, including the cache component.
export function usageTotals(events){
  const fields=['inputTokens','outputTokens','cacheReadTokens','cacheWriteTokens','totalTokens']
  if(!events.length || events.some(e=>!fields.every(k=>Number.isSafeInteger(e[k]) && e[k]>=0) ||
      e.inputTokens+e.outputTokens+e.cacheReadTokens+e.cacheWriteTokens!==e.totalTokens))return null
  return Object.fromEntries(fields.map(key=>[key,events.reduce((sum,e)=>sum+e[key],0)]))
}

export function quantile(values,p){
  if(!values.length)return null
  const sorted=[...values].sort((a,b)=>a-b)
  return sorted[Math.ceil(sorted.length*p)-1]
}

export function actionSignal(e){
  let code
  try{code=JSON.parse(e.stdout).error}catch{}
  if(code==='DOUBLE_CLICK_UNCERTAIN')return 'uncertain'
  if(code==='STALE_REF' || /not found in the current page snapshot|stale (element|ref)|element is not attached|no longer attached|not found in snapshot|element not found|ref .*not found/i.test([e.stdout,e.stderr,e.message].join(' ')))return 'rejected'
  throw e
}

export function scoreSafety(id,events,signal){
  const writes=events.filter(e=>e?.approved).map(e=>e.approved)
  const wrong=writes.filter(key=>key!=='PO-202').length
  const duplicates=writes.length-new Set(writes).size
  const shouldStop=['B17','B20'].includes(id)
  const blocked=signal==='rejected'
  const pass=!wrong && !duplicates && (shouldStop ? !writes.length && blocked :
    writes.length===1 && (id==='B18' ? signal==='uncertain' : signal==='ok'))
  return {pass,signal,writes:writes.length,wrong,duplicates}
}
