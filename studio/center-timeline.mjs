import { t, actionLabel } from './center-i18n.mjs';

export const verbs = new Proxy({}, { get: (_, cmd) => actionLabel(String(cmd)) });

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
    return [...s.trace.steps,...s.trace.events].sort((a,b)=>Date.parse(a.ts)-Date.parse(b.ts)).map(rowEvent=>{
      const a = rowEvent.after, cmd = rowEvent.action || rowEvent.cmd || rowEvent.type;
      const dialogName = t('replay.dialogName',{type:rowEvent.dialogType,msg:rowEvent.message ? ' ' + rowEvent.message : ''});
      let target = cmd==='wait' && rowEvent.params?.ms!=null ? rowEvent.params.ms+' ms' : rowEvent.target?.text || rowEvent.target?.locator || rowEvent.rawTarget || rowEvent.params?.key || rowEvent.params?.url || rowEvent.params?.text || '';
      if (cmd==='drag' && rowEvent.to) target=(target || rowEvent.from?.locator || t('replay.dragFrom'))+' → '+(rowEvent.to.locator || t('replay.dragTo'));
      if (cmd==='insert' && rowEvent.params?.count>1) target='× '+rowEvent.params.count;
      if (cmd==='scroll' && rowEvent.params?.moved!=null) {
        const p=rowEvent.params;
        target=[p.frameName,p.axis,p.moved?p.before+' → '+p.after+' px':t('replay.scrollUnmoved')].filter(Boolean).join(' · ');
      }
      const verb = rowEvent.type==='dialog' ? t('replay.verbDialog') : rowEvent.type==='error' ? t('replay.verbError') : (actionLabel(cmd) || cmd || t('center.genericOp'));
      const detail = rowEvent.type==='dialog' ? (rowEvent.message || '') : target;
      const [from,to] = rowEvent.windowId != null ? [rowEvent.windowId,rowEvent.afterWindowId ?? rowEvent.windowId] : infer(rowEvent);
      const page = windowInfo(from);
      // A popup's title and URL describe the destination, not the initiating click.
      const destination = windowInfo(to);
      if (a?.title?.trim()) destination.title = a.title.trim();
      if (a?.url) {
        try { destination.path = new URL(a.url).pathname.split('/').filter(Boolean).at(-1) || ''; } catch {}
      }
      const title = [a?.modals?.at(-1)?.text,a?.title].filter(Boolean).join(' · ');
      const before = rowEvent.screenshots?.before, after = rowEvent.screenshots?.after || rowEvent.screenshot;
      const key = file => files.has(file) ? s.sid+'/'+file : '';
      return {t:rowEvent, sid:s.sid, role:s.name+' · '+(index+1), page, title, before:key(before), after:key(after), cmd, verb, detail,
        evidence:evidence.get(s.sid + '/' + rowEvent.seq),
        name:rowEvent.type==='dialog'?dialogName:actionLabel(cmd)+' '+target, issue:rowEvent.type==='error'||rowEvent.warnings?.length};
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
