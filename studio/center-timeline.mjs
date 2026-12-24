export const verbs = {wait:'等待',open:'打开',click:'点击',dblclick:'双击',fill:'填写',type:'输入',press:'按键',upload:'上传',screenshot:'手动截图',reload:'刷新',hover:'悬停',scroll:'滚动',drag:'拖动','tab-select':'切换标签页','tab-close':'关闭标签页','tab-new':'新建标签页'};
// Older archives only recorded the active index after each action. Reconstruct
// known tab changes without treating a navigation as a new browser window.
function legacyWindows() {
  let serial = 1, active = 0;
  const tabs = [1];
  return t=>{
    const a = t.after || {};
    const before = tabs[active];
    const closing = a.tabSwitched==='closed-fallback' || t.action==='tab-close';
    if (closing) tabs.splice(t.params?.tabIndex ?? active,1);
    active = a.activeTabIndex ?? (closing ? Math.max(0,tabs.length-1) : active);
    while (tabs.length < Math.max(a.tabCount || 0,active+1)) tabs.push(++serial);
    return [before,tabs[active]];
  };
}

export function timeline(r) {
  const evidence = new Map();
  for (const item of r.evidence || []) {
    const key = item.sid + '/' + item.seq;
    if (!evidence.has(key)) evidence.set(key, {});
    evidence.get(key)[item.side] = item;
  }
  const rows = r.sessions.flatMap((s,index)=>{
    const files = new Set(s.images);
    const infer = legacyWindows();
    const windows = new Map();
    function windowInfo(id) {
      if (!windows.has(id)) windows.set(id,{id,title:'',path:''});
      return windows.get(id);
    }
    return [...s.trace.steps,...s.trace.events].sort((a,b)=>Date.parse(a.ts)-Date.parse(b.ts)).map(t=>{
      const a = t.after, cmd = t.action || t.cmd || t.type;
      const dialogName = `浏览器弹窗 [${t.dialogType}]${t.message ? ' ' + t.message : ''}`;
      let target = cmd==='wait' && t.params?.ms!=null ? t.params.ms+' ms' : t.target?.text || t.target?.locator || t.rawTarget || t.params?.key || t.params?.url || t.params?.text || '';
      if (cmd==='drag' && t.to) target=(target || t.from?.locator || '起点')+' → '+(t.to.locator || '终点');
      if (cmd==='insert' && t.params?.count>1) target='× '+t.params.count;
      if (cmd==='scroll' && t.params?.moved!=null) {
        const p=t.params;
        target=[p.frameName,p.axis,p.moved?p.before+' → '+p.after+' px':'未移动'].filter(Boolean).join(' · ');
      }
      const verb = t.type==='dialog' ? '弹窗' : t.type==='error' ? '异常' : (verbs[cmd] || cmd || '操作');
      const detail = t.type==='dialog' ? (t.message || '') : target;
      const [from,to] = t.windowId != null ? [t.windowId,t.afterWindowId ?? t.windowId] : infer(t);
      const page = windowInfo(from);
      // A popup's title and URL describe the destination, not the initiating click.
      const destination = windowInfo(to);
      if (a?.title?.trim()) destination.title = a.title.trim();
      if (a?.url) {
        try { destination.path = new URL(a.url).pathname.split('/').filter(Boolean).at(-1) || ''; } catch {}
      }
      const title = [a?.modals?.at(-1)?.text,a?.title].filter(Boolean).join(' · ');
      const before = t.screenshots?.before, after = t.screenshots?.after || t.screenshot;
      const key = file => files.has(file) ? s.sid+'/'+file : '';
      return {t, sid:s.sid, role:s.name+' · '+(index+1), page, title, before:key(before), after:key(after), cmd, verb, detail,
        evidence:evidence.get(s.sid + '/' + t.seq),
        name:t.type==='dialog'?dialogName:(verbs[cmd] || cmd)+' '+target, issue:t.type==='error'||t.warnings?.length};
    });
  }).sort((a,b)=>Date.parse(a.t.ts)-Date.parse(b.t.ts));
  // Assign boundaries before filtering so hidden steps cannot join separate visits.
  const seen = new Set();
  rows.forEach((row,i)=>{
    const prev = rows[i-1];
    row.n = i+1;
    row.roleStart = prev?.sid === row.sid ? prev.roleStart : row.n;
    row.pageStart = prev?.page === row.page ? prev.pageStart : row.n;
    row.returning = row.pageStart === row.n ? seen.has(row.page) : prev.returning;
    seen.add(row.page);
  });
  return rows;
}
