// Rows keep the original timeline numbers. A marked step may contribute
// two distinct playback frames, even when only one matches the search.
export function createPlayer() {
  const state = { filtered:[], frames:[], current:null, side:'after', only:false };

  function filter(rows, { q='', role='', issues=false, only=false }) {
    state.only = only;
    state.filtered = rows.filter(r=>{
      if (role && role!==r.sid) return false;
      const matches = !q || (r.name+r.title+'窗口 '+r.page.id+r.page.title+r.page.path+JSON.stringify(r.t)).toLowerCase().includes(q);
      const normal = !issues || r.issue;
      r.selectedSides = ['before','after'].filter(k=>{
        const entry = r.evidence?.[k];
        return entry && r[k] && (normal || entry.result==='fail') && (matches || entry.title.toLowerCase().includes(q));
      });
      return r.selectedSides.length || (!only && matches && normal);
    });
    state.frames = state.filtered.flatMap(row=>visibleSides(row).map(side=>({ row, side })));
  }

  function visibleSides(row) {
    return state.only ? row.selectedSides : ['before','after'].filter(k=>row[k]);
  }

  function select(row, which) {
    state.current = row;
    const sides = row ? visibleSides(row) : [];
    state.side = sides.includes(which) ? which : sides[0] || 'after';
  }

  function adjacent(delta, playback = false) {
    const { filtered, current, frames, side, only } = state;
    if (!playback && !only) {
      const row = filtered[filtered.indexOf(current)+delta];
      return row && { row };
    }
    const at = frames.findIndex(f=>f.row===current && f.side===side);
    if (at < 0) return frames.find(f=>f.row.n > (current?.n || 0)) || frames[0];
    return frames[at+delta];
  }

  return { state, filter, select, visibleSides, adjacent };
}
