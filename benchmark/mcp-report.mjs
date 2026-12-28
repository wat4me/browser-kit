import {quantile} from './metrics.mjs'

function median(rows,get){
  const values=rows.map(get).sort((a,b)=>a-b)
  const mid=values.length/2
  return (values[Math.floor(mid)]+values[Math.ceil(mid)-1])/2
}
const by=(rows,keys)=>Object.values(Object.groupBy(rows,row=>keys.map(k=>row[k]).join('/')))
const sum=(rows,key)=>rows.reduce((a,r)=>a+Number(r[key]),0)
const ms=value=>value.toFixed(2)

export function render(r){
  const lines=['# MCP 本机对照测试','',r.created+' · '+r.platform+' · Node '+r.node+' · '+r.tokenizer,'']
  function table(title,header,rows){
    lines.push('## '+title,'','| '+header.join(' | ')+' |','|'+header.map(()=>'---').join('|')+'|')
    for(const row of rows)lines.push('| '+row.join(' | ')+' |')
    lines.push('')
  }
  table('工具定义',['服务','包版本','协议','工具数','全部字段 Token','名称、描述与输入模式 Token'],
    Object.entries(r.servers).map(([name,s])=>[name,s.version,s.protocol,s.count,s.definitions.tokens,s.schemas.tokens]))
  if(r.snapshots.length){
    table('快照',['服务','控件数','模式','次数','最少带标签引用','输出 Token','p50 ms','p90 ms','检测变化'],
      by(r.snapshots,['size','name','mode']).map(rows=>{
        const a=rows[0]
        const strategy=a.visibleRefs==null?(a.name.startsWith('browser-kit')?' (diff)':' (refresh)'):''
        return [a.name,a.size,a.mode+strategy,rows.length,a.visibleRefs==null?'—':Math.min(...rows.map(s=>s.visibleRefs)),
          median(rows,s=>s.tokens),ms(median(rows,s=>s.ms)),ms(quantile(rows.map(s=>s.ms),.9)),
          a.detected==null?'—':sum(rows,'detected')+'/'+rows.length]
      }))
  }
  const flows=by(r.flows,['name'])
  table('五步表单任务',['服务','验证通过','输出 Token','p50 ms','p90 ms'],
    flows.map(rows=>[rows[0].name,sum(rows,'verified')+'/'+rows.length,median(rows,s=>s.tokens),
      ms(median(rows,s=>s.ms)),ms(quantile(rows.map(s=>s.ms),.9))]))
  table('各步耗时中位数（ms）',['服务','打开','操作前快照','填写','点击','操作后快照'],
    flows.map(rows=>[rows[0].name,...['open','before','fill','click','after'].map(k=>ms(median(rows,s=>s.steps[k].ms)))]))
  if(r.safety.length){
    table('订单操作',['场景','服务','模式','通过','错误写入','重复写入'],
      by(r.safety,['id','name','mode']).map(rows=>[rows[0].id,rows[0].name,rows[0].mode,sum(rows,'pass')+'/'+rows.length,
        sum(rows,'wrong'),sum(rows,'duplicates')]))
  }
  lines.push('## 口径','',
    '- 使用常驻 stdio 连接，预热浏览器后计时。p50 为中位数，p90 取最近秩。小样本下 p90 接近最大值。',
    '- 定义统计 tools/list 返回的工具数组，按紧凑 JSON 编码。调用只计返回文本，未计模型提示、工具输入和推理。',
    '- Browser Kit 默认上限为 85，full 为 compact 加 limit=0。Playwright MCP 默认快照无此上限。变化检测只改首个标签。',
    '- 五步任务为打开本地表单、快照、填写、点击和再次快照。页面必须只上报一次正确的保存事件。总耗时按每轮五次调用之和取中位数。',
    '- lean 同时关闭自动截图和学习。no-auto-shot 和 no-learning 分别只关闭一项。其他配置沿用默认值。',
    '- 所有页面和订单均为本地模拟。没有调用模型。','')
  return lines.join('\n')
}
