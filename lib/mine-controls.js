import { createReadStream } from 'node:fs'
import { readdir, stat, unlink } from 'node:fs/promises'
import { join,resolve } from 'node:path'
import { createInterface } from 'node:readline'

const known=new Set(['recognized','omitted','unlabeled'])
const reasons=new Set([...known,'not-discovered','not-observed','hidden','disabled','offscreen','obscured'])
const units={d:86400000,h:3600000,m:60000}
function count(map,key){
  map[key]=(map[key]||0)+1
}
function fraction(n,d){
  return d?Number((n/d).toFixed(4)):null
}
export function parseSince(value,now=Date.now()){
  if(value==null || value==='')throw Error('INVALID_SINCE')
  if(typeof value==='number'){
    if(!Number.isFinite(value))throw Error('INVALID_SINCE')
    return value
  }
  const text=String(value).trim()
  const match=text.match(/^(\d+)([dhm])$/)
  if(match){
    const amount=Number(match[1])
    if(!Number.isSafeInteger(amount) || amount<=0)throw Error('INVALID_SINCE')
    return now-amount*units[match[2]]
  }
  const parsed=Date.parse(text)
  if(!Number.isFinite(parsed))throw Error('INVALID_SINCE')
  return parsed
}
function valid(row){
  return row?.version===1 && typeof row.session==='string' && !!row.session && Number.isSafeInteger(row.seq) &&
    typeof row.ok==='boolean' && reasons.has(row.reason) && ['to','target'].includes(row.side) &&
    ['action','source','mode'].every(k=>typeof row[k]==='string' && /^[a-z-]+$/.test(row[k])) &&
    [row.structureHash,row.semanticHash].every(h=>typeof h==='string' && /^[0-9a-f]{24}$/.test(h)) &&
    typeof row.shape?.tag==='string' && Array.isArray(row.shape.classes) && !!row.semantic
}

export async function mineControls({dir='.browser-kit/.learning/samples',minSessions=2,since,unresolved=false}={}){
  const sinceMs=since==null?null:parseSince(since)
  const root=resolve(dir)
  const files=await readdir(root,{withFileTypes:true}).catch(error=>{
    if(error.code==='ENOENT' && dir==='.browser-kit/.learning/samples')return []
    throw error
  })
  const groups=new Map(),sessions=new Set(),seen=new Set()
  const overview={samples:0,successful:0,failed:0,skipped:0,duplicates:0,recognized:0,missed:0,
    ...(sinceMs!=null?{skippedFiles:0}:{}),
    reasons:Object.create(null),sources:Object.create(null)}
  for(const file of files.sort((a,b)=>a.name.localeCompare(b.name))){
    if(!file.isFile() || !file.name.endsWith('.jsonl'))continue
    const filePath=join(root,file.name)
    if(sinceMs!=null){
      const info=await stat(filePath)
      if(info.mtimeMs<sinceMs){overview.skippedFiles++;continue}
    }
    const input=createReadStream(filePath,{encoding:'utf8'})
    for await(const line of createInterface({input,crlfDelay:Infinity})){
      if(!line.trim())continue
      let row
      try {row=JSON.parse(line)} catch {overview.skipped++;continue}
      if(!valid(row)){overview.skipped++;continue}
      const rowTime=row.at?Date.parse(row.at):0
      if(sinceMs!=null && row.at && Number.isFinite(rowTime) && rowTime<sinceMs)continue
      const id=JSON.stringify([row.session,row.seq,row.side])
      if(seen.has(id)){overview.duplicates++;continue}
      seen.add(id)
      sessions.add(row.session)
      overview.samples++
      count(overview.reasons,row.reason)
      count(overview.sources,row.source)
      if(!row.ok){overview.failed++;continue}
      overview.successful++
      const missed=row.reason==='not-discovered'
      if(!missed && !known.has(row.reason))continue
      if(missed)overview.missed++
      else overview.recognized++
      // Group by control, not input method or action. Evidence stays separate.
      const key=row.structureHash+':'+row.semanticHash
      if(!groups.has(key))groups.set(key,{
        structureHash:row.structureHash,semanticHash:row.semanticHash,shape:row.shape,semantic:row.semantic,
        sessions:new Set(),missedSessions:new Set(),missed:0,recognized:0,
        lastMissedAt:0,lastRecognizedAt:0,
        actions:Object.create(null),modes:Object.create(null),sources:Object.create(null),examples:[]
      })
      const g=groups.get(key)
      g.sessions.add(row.session)
      const ts=Number.isFinite(rowTime)?rowTime:0
      if(!missed){
        g.recognized++
        if(ts>g.lastRecognizedAt)g.lastRecognizedAt=ts
        continue
      }
      g.missed++
      if(ts>g.lastMissedAt)g.lastMissedAt=ts
      count(g.actions,row.action)
      count(g.modes,row.mode)
      count(g.sources,row.source)
      if(!g.missedSessions.has(row.session) && g.examples.length<3)
        g.examples.push({session:row.session,seq:row.seq,side:row.side})
      g.missedSessions.add(row.session)
    }
  }
  overview.sessions=sessions.size
  overview.coverage=fraction(overview.recognized,overview.recognized+overview.missed)
  const candidates=[...groups.values()].filter(g=>g.missedSessions.size>=minSessions)
    .map(g=>{
      const {lastMissedAt,lastRecognizedAt,...rest}=g
      const resolvedLater=lastRecognizedAt>lastMissedAt && g.recognized>0
      return {...rest,sessions:g.sessions.size,missedSessions:g.missedSessions.size,
        missRate:fraction(g.missed,g.recognized+g.missed),resolvedLater}
    })
    .filter(g=>!unresolved || !g.resolvedLater)
    .sort((a,b)=>b.missedSessions-a.missedSessions || b.missRate-a.missRate || b.missed-a.missed ||
      a.structureHash.localeCompare(b.structureHash))
  return {version:1,dir:root,minSessions,...(sinceMs!=null?{since:new Date(sinceMs).toISOString()}:{}),overview,candidates}
}

export async function pruneControls({dir='.browser-kit/.learning/samples',olderThan,now=Date.now()}={}){
  const cutoff=parseSince(olderThan,now)
  const root=resolve(dir)
  const files=await readdir(root,{withFileTypes:true}).catch(error=>{
    if(error.code==='ENOENT' && dir==='.browser-kit/.learning/samples')return []
    throw error
  })
  let pruned=0,kept=0,bytesFreed=0
  for(const file of files){
    if(!file.isFile() || !file.name.endsWith('.jsonl'))continue
    const filePath=join(root,file.name)
    const info=await stat(filePath)
    if(info.mtimeMs<cutoff){
      await unlink(filePath)
      pruned++
      bytesFreed+=info.size
    }else kept++
  }
  return {dir:root,cutoff:new Date(cutoff).toISOString(),pruned,kept,bytesFreed}
}

export function controlsMarkdown({overview:o,candidates,minSessions,since}){
  const lines=['# Browser Kit 控件识别分析','',
    ...(since?['时间窗口：自 '+since+' 起','']:[]),
    `共 ${o.sessions} 个会话，${o.samples} 个目标样本，${o.failed} 个失败样本。`,
    `可判断的成功样本中，已识别 ${o.recognized}，未识别 ${o.missed}，识别覆盖率 ${percent(o.coverage)}。`,
    `跳过无效记录 ${o.skipped} 条，重复记录 ${o.duplicates} 条${o.skippedFiles!=null?`，跳过过期文件 ${o.skippedFiles} 个`:''}。`,'',
    ...Object.entries(o.reasons).map(([reason,n])=>'- '+reason+' × '+n),'',
    `## 高频漏识别候选（至少 ${minSessions} 个独立会话）`,'']
  if(!candidates.length)lines.push('暂无达到阈值的候选。')
  for(const g of candidates){
    const label=[g.shape.tag,...g.shape.classes].join('.').replace(/[^a-z0-9_.-]/gi,'')
    lines.push('### '+label+(g.resolvedLater?'（较新样本中已识别）':''),'',`- 结构 ${g.structureHash} · 语义 ${g.semanticHash}`,
      `- 漏识别 ${g.missed} 次，涉及 ${g.missedSessions} 个会话，漏识别率 ${percent(g.missRate)}`,
      '- 操作 '+Object.entries(g.actions).map(([k,v])=>k+' × '+v).join('，'),
      '- 定位 '+Object.entries(g.modes).map(([k,v])=>k+' × '+v).join('，'),
      '- 来源 '+Object.entries(g.sources).map(([k,v])=>k+' × '+v).join('，'),
      '- 样本 '+g.examples.map(e=>e.session.replace(/[^a-z0-9-]/gi,'')+' #'+e.seq).join('，'),'')
  }
  return lines.join('\n')
}
function percent(n){return n==null?'—':(100*n).toFixed(1)+'%'}
