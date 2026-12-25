import {quantile} from './metrics.mjs'

export function markdown(report){
  const {repeat}=report
  const lines=['# Local browser benchmark','',report.created+' · '+report.platform+' · Node '+report.node+' · o200k_base · '+repeat+' trial(s)','',
    ...Object.entries(report.tools).map(([t,v])=>'- '+t+' '+v),'',
    '## Snapshot responses','',
    '| Tool | Controls | Mode | Trials | Labeled refs (min) | Median tokens | Median bytes | p50 ms | p90 ms | Change detected |',
    '|---|---:|---|---:|---:|---:|---:|---:|---:|---|']
  for(const set of Object.values(Object.groupBy(report.snapshots,s=>[s.name,s.size,s.mode].join('/')))){
    const r=set[0],q=(field,p=.5)=>quantile(set.map(s=>s[field]),p)
    lines.push('| '+[r.name,r.size,r.mode+(r.strategy?' ('+r.strategy+')':''),set.length,
      r.visibleRefs==null?'—':Math.min(...set.map(v=>v.visibleRefs)),q('tokens'),q('bytes'),q('ms'),q('ms',.9),
      r.detected==null?'—':set.filter(s=>s.detected).length+'/'+set.length].join(' | ')+' |')
  }
  lines.push('','## Single-command safety probes','','| Tool | Case | Pass / measured | Wrong writes | Duplicate writes |','|---|---|---:|---:|---:|')
  for(const set of Object.values(Object.groupBy(report.safety,r=>r.name+r.id+r.mode))){
    const r=set[0],sum=k=>set.reduce((s,v)=>s+Number(v[k]),0)
    lines.push('| '+[r.name,r.id+' ('+r.mode+')',sum('pass')+'/'+set.length,sum('wrong'),sum('duplicates')].join(' | ')+' |')
  }
  lines.push('','Infrastructure errors: '+report.errors.length,...report.errors.map(e=>'- '+e.name+' '+e.phase),
    '','Latency includes CLI startup or a warm MCP request. Tokens cover returned text only. No model was used.')
  return lines.join('\n')+'\n'
}
