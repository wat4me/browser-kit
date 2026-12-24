const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const NOISE_ACTIONS = new Set(['capture','close','pause','resume','snap', 'inspect', 'wait-for', 'wait', 'wait-loading', 'tab-list', 'screenshot', 'text', 'eval']);
const WRITE_ACTIONS = new Set(['fill', 'type', 'upload', 'drag']);

function shortHash(str) {
  return crypto.createHash('sha256').update(str).digest('hex').slice(0, 10);
}

function normFrame(target) {
  if (!target) return 'MAIN';
  if (Array.isArray(target.framePath) && target.framePath.length > 0) {
    return target.framePath
      .map((n, idx) => {
        if (idx === 0) return 'MAIN';
        let nm = n.name || '';
        if (!nm || /^(?:F|@frame-)\d+$/.test(nm)) return 'ANON';
        nm = nm.replace(/^\d+/, ':id');
        nm = nm.replace(/_?\d{6,}$/, '_:id');
        return nm;
      })
      .join('>');
  }
  return target.frameName || 'MAIN';
}

function normLocator(loc, action) {
  let s = String(loc || '').trim();
  if (!s) return '';
  s = s.replace(/-?\d{6,}/g, ':id');
  if (WRITE_ACTIONS.has(action)) {
    s = s.replace(/:(?:has-text|text|text-is)\((["'])[\s\S]*?\1\)/g, ':has-text(*)');
  }
  return s;
}

function findTraceFiles(rootDir, maxDepth = 2) {
  const out = [];
  function walk(dir, depth) {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.name === 'node_modules' || ent.name === '.git') continue;
      const full = path.join(dir, ent.name);
      if (ent.isFile() && ent.name.endsWith('.trace.json')) {
        out.push(full);
      } else if (ent.isDirectory() && depth < maxDepth) {
        walk(full, depth + 1);
      }
    }
  }
  walk(rootDir, 0);
  out.sort();
  return out;
}

function parseSinceMs(value, now = Date.now()) {
  if (value == null || value === '') throw Error('INVALID_SINCE');
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw Error('INVALID_SINCE');
    return value;
  }
  const text = String(value).trim();
  const match = text.match(/^(\d+)([dhm])$/);
  if (match) {
    const amount = Number(match[1]);
    if (!Number.isSafeInteger(amount) || amount <= 0) throw Error('INVALID_SINCE');
    const unit = { d: 86400000, h: 3600000, m: 60000 }[match[2]];
    return now - amount * unit;
  }
  const parsed = Date.parse(text);
  if (!Number.isFinite(parsed)) throw Error('INVALID_SINCE');
  return parsed;
}

function mineTraces({ dir, minSessions = 2, since } = {}) {
  const sinceMs = since == null ? null : parseSinceMs(since);
  const targetDir = path.resolve(dir);
  if (!fs.existsSync(targetDir)) {
    throw new Error(`Mine directory not found: ${targetDir}`);
  }
  const files = findTraceFiles(targetDir, 2);
  if (files.length === 0 && sinceMs == null) {
    throw new Error(`No *.trace.json files found under ${targetDir}`);
  }

  const actionCounts = {};
  const inputModeCounts = { ref: 0, css: 0, text: 0, label: 0, legacy: 0 };
  const warningCounts = {};
  let totalSteps = 0;
  let waitSteps = 0;
  let evalEvents = 0;
  let errorEvents = 0;
  let skippedFiles = 0;

  const errorsByCategoryMap = new Map();
  const cssFallbackMap = new Map();
  const waitHotspotMap = new Map();
  const locatorIssueMap = new Map();

  const nodeTraces = new Map();
  const edgeTraces = new Map();
  const labelByHash = new Map();
  const parsedTraceCount = { count: 0 };

  const seenSessions = new Set();
  for (const filePath of files) {
    if (sinceMs != null) {
      try {
        if (fs.statSync(filePath).mtimeMs < sinceMs) { skippedFiles++; continue; }
      } catch { continue; }
    }
    let doc;
    try {
      doc = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
      continue;
    }
    if (!doc || !Array.isArray(doc.steps) || doc.steps.length === 0) continue;
    const events = Array.isArray(doc.events) ? doc.events : [];
    if (sinceMs != null) {
      const hasRecent = [...doc.steps, ...events].some(item => {
        if (!item?.ts) return true;
        const ts = Date.parse(item.ts);
        return !Number.isFinite(ts) || ts >= sinceMs;
      });
      if (!hasRecent) { skippedFiles++; continue; }
    }
    if (doc.sessionId && seenSessions.has(doc.sessionId)) continue;
    if (doc.sessionId) seenSessions.add(doc.sessionId);
    parsedTraceCount.count++;
    const sessionKey = path.relative(targetDir, filePath) || path.basename(filePath);
    const steps = doc.steps;

    // Events aggregation (errors + eval)
    for (const ev of events) {
      if (ev.type === 'eval') {
        evalEvents++;
      } else if (ev.type === 'error') {
        errorEvents++;
        const cat = ev.category || 'other';
        if (!errorsByCategoryMap.has(cat)) {
          errorsByCategoryMap.set(cat, { category: cat, count: 0, sessions: new Set(), samples: [] });
        }
        const rec = errorsByCategoryMap.get(cat);
        rec.count++;
        rec.sessions.add(sessionKey);
        if (rec.samples.length < 3 && ev.message) {
          rec.samples.push(`[${sessionKey}] ${ev.cmd || ''}: ${ev.message}`);
        }
        if (ev.inputMode === 'css' && ev.rawTarget) {
          if (!cssFallbackMap.has(ev.rawTarget)) {
            cssFallbackMap.set(ev.rawTarget, { selector: ev.rawTarget, count: 0, sessions: new Set() });
          }
          const cr = cssFallbackMap.get(ev.rawTarget);
          cr.count++;
          cr.sessions.add(sessionKey);
        }
      }
    }

    const allEncoded = [];
    const cleanEncoded = [];

    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      totalSteps++;
      const act = s.action || 'unknown';
      actionCounts[act] = (actionCounts[act] || 0) + 1;
      if (act === 'wait') waitSteps++;

      // inputMode attribution (new field or infer from target.id)
      let mode = s.inputMode || '';
      if (!mode && s.target) {
        if (typeof s.target.id === 'string' && s.target.id.startsWith('css:')) mode = 'css';
        else if (typeof s.target.id === 'string' && s.target.id.startsWith('label:')) mode = 'label';
        else if (typeof s.target.id === 'string' && /^e\d+$/.test(s.target.id)) mode = 'ref';
        else mode = 'legacy';
      }
      if (mode) {
        inputModeCounts[mode] = (inputModeCounts[mode] || 0) + 1;
      }

      if (Array.isArray(s.warnings)) {
        for (const w of s.warnings) {
          warningCounts[w] = (warningCounts[w] || 0) + 1;
        }
      }

      if (mode === 'css' && s.target?.locator) {
        const selKey = `css:${s.target.locator}`;
        if (!cssFallbackMap.has(selKey)) {
          cssFallbackMap.set(selKey, { selector: selKey, count: 0, sessions: new Set() });
        }
        const cr = cssFallbackMap.get(selKey);
        cr.count++;
        cr.sessions.add(sessionKey);
      }

      const source = s.target || s.from;
      const frame = normFrame(source);
      const kind = source?.kind || '';
      let loc = normLocator(source?.locator || s.params?.key || '', act);
      if (act === 'drag' && s.to) loc += ' -> ' + normFrame(s.to) + ':' + normLocator(s.to.locator, act);
      const rawKey = `${frame}|${act}|${kind}|${loc}`;
      const hash = shortHash(rawKey);
      const label = `${act}[${frame}:${loc || s.target?.text || s.params?.key || ''}]`;

      const isExceptionRecovery = (act === 'tab-new' && steps[i + 1]?.action === 'tab-close') ||
        (act === 'tab-close' && steps[i - 1]?.action === 'tab-new');

      const counts = [source?.visibleCount,s.to?.visibleCount].filter(Number.isFinite);
      const rec = {
        hash,
        label,
        action: act,
        isNoise: NOISE_ACTIONS.has(act),
        isExceptionRecovery,
        nonUnique: [source,s.to].some(t => t && !t.redacted && !t.unique && !t.visibleUnique),
        visibleCount: counts.length ? Math.min(...counts) : 1,
        warnings: Array.isArray(s.warnings) ? s.warnings : []
      };
      allEncoded.push(rec);
      if (!rec.isNoise && act !== 'open' && !rec.isExceptionRecovery) {
        cleanEncoded.push(rec);
      }

      if (rec.nonUnique || rec.visibleCount === 0 || rec.warnings.length > 0) {
        if (!locatorIssueMap.has(hash)) {
          locatorIssueMap.set(hash, {
            hash,
            label,
            sessions: new Set(),
            minVis: rec.visibleCount,
            maxVis: rec.visibleCount,
            warnings: new Set()
          });
        }
        const li = locatorIssueMap.get(hash);
        li.sessions.add(sessionKey);
        li.minVis = Math.min(li.minVis, rec.visibleCount);
        li.maxVis = Math.max(li.maxVis, rec.visibleCount);
        for (const w of rec.warnings) li.warnings.add(w);
      }
    }

    // Steps followed by manual wait
    const seenWaitFor = new Set();
    for (let i = 0; i < allEncoded.length - 1; i++) {
      const cur = allEncoded[i];
      const nxt = allEncoded[i + 1];
      if (nxt.action !== 'wait' || cur.isNoise) continue;
      if (seenWaitFor.has(cur.hash)) continue;
      seenWaitFor.add(cur.hash);
      if (!waitHotspotMap.has(cur.hash)) {
        waitHotspotMap.set(cur.hash, { hash: cur.hash, label: cur.label, sessions: new Set() });
      }
      waitHotspotMap.get(cur.hash).sessions.add(sessionKey);
    }

    // Hash + P(B|A) edges
    for (let i = 0; i < cleanEncoded.length; i++) {
      const a = cleanEncoded[i];
      if (!labelByHash.has(a.hash)) labelByHash.set(a.hash, a.label);
      if (!nodeTraces.has(a.hash)) nodeTraces.set(a.hash, new Set());
      nodeTraces.get(a.hash).add(sessionKey);
      if (i + 1 < cleanEncoded.length) {
        const b = cleanEncoded[i + 1];
        const ek = `${a.hash}->${b.hash}`;
        if (!edgeTraces.has(ek)) edgeTraces.set(ek, new Set());
        edgeTraces.get(ek).add(sessionKey);
      }
    }
  }

  if (parsedTraceCount.count === 0 && sinceMs == null) {
    throw new Error(`No non-empty *.trace.json files found under ${targetDir}`);
  }

  const strongEdges = [];
  const cutEdges = [];
  for (const [ek, sSet] of edgeTraces.entries()) {
    if (sSet.size < minSessions) continue;
    const [ha, hb] = ek.split('->');
    const nA = nodeTraces.get(ha).size;
    const p = sSet.size / nA;
    const item = {
      fromHash: ha,
      toHash: hb,
      from: labelByHash.get(ha),
      to: labelByHash.get(hb),
      count: sSet.size,
      fromCount: nA,
      probability: Number(p.toFixed(2))
    };
    if (p >= 0.65) strongEdges.push(item);
    else if (p < 0.5) cutEdges.push(item);
  }
  strongEdges.sort((a, b) => b.count - a.count || b.probability - a.probability);
  cutEdges.sort((a, b) => b.count - a.count || a.probability - b.probability);

  const errorsByCategory = [...errorsByCategoryMap.values()]
    .map(r => ({ category: r.category, count: r.count, sessions: r.sessions.size, samples: r.samples }))
    .sort((a, b) => b.count - a.count);

  const cssFallbacks = [...cssFallbackMap.values()]
    .map(r => ({ selector: r.selector, count: r.count, sessions: r.sessions.size }))
    .sort((a, b) => b.sessions - a.sessions || b.count - a.count)
    .slice(0, 15);

  const waitHotspots = [...waitHotspotMap.values()]
    .filter(r => r.sessions.size >= minSessions)
    .map(r => ({ hash: r.hash, label: r.label, sessions: r.sessions.size }))
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 15);

  const locatorIssues = [...locatorIssueMap.values()]
    .map(r => ({
      hash: r.hash,
      label: r.label,
      sessions: r.sessions.size,
      minVis: r.minVis,
      maxVis: r.maxVis,
      warnings: [...r.warnings]
    }))
    .sort((a, b) => b.sessions - a.sessions || b.maxVis - a.maxVis)
    .slice(0, 15);

  return {
    dir: targetDir,
    minSessions,
    ...(sinceMs != null ? { since: new Date(sinceMs).toISOString() } : {}),
    overview: {
      traceCount: parsedTraceCount.count,
      ...(sinceMs != null ? { skippedFiles } : {}),
      totalSteps,
      waitSteps,
      waitRatioPct: totalSteps > 0 ? Number(((waitSteps / totalSteps) * 100).toFixed(1)) : 0,
      actionCounts,
      inputModeCounts,
      evalEvents,
      errorEvents,
      warningCounts
    },
    strongEdges,
    cutEdges,
    evolutionLists: {
      errorsByCategory,
      cssFallbacks,
      waitHotspots,
      locatorIssues
    }
  };
}

function formatMineMarkdown(report) {
  const ov = report.overview;
  const lines = [];
  lines.push(`# Browser Kit 本地挖掘与体检报告`);
  lines.push(`- 扫描目录: \`${report.dir}\` (minSessions=${report.minSessions}${report.since ? `, since=${report.since}` : ''})`);
  lines.push(`- 有效 Trace: ${ov.traceCount} 份${ov.skippedFiles != null ? ` (跳过过期文件 ${ov.skippedFiles} 个)` : ''} | 总步数: ${ov.totalSteps} | 手动 \`wait\`: ${ov.waitSteps} (${ov.waitRatioPct}%)`);
  lines.push(`- 定位方式: ref=${ov.inputModeCounts.ref}, css=${ov.inputModeCounts.css}, text=${ov.inputModeCounts.text}, label=${ov.inputModeCounts.label ?? 0}, legacy=${ov.inputModeCounts.legacy}`);
  lines.push(`- 本地遥测事件: error=${ov.errorEvents}, eval=${ov.evalEvents}${Object.keys(ov.warningCounts).length ? `, warnings=${JSON.stringify(ov.warningCounts)}` : ''}`);
  lines.push('');

  lines.push(`## 一、高置信公共转移链 (P(B|A) >= 65%, >= ${report.minSessions} 份)`);
  if (report.strongEdges.length === 0) {
    lines.push('- （暂无满足阈值的公共转移边）');
  } else {
    for (const e of report.strongEdges.slice(0, 20)) {
      lines.push(`- (${e.count}/${e.fromCount}, P=${Math.round(e.probability * 100)}%) \`${e.from}\` ==> \`${e.to}\``);
    }
  }
  if (report.cutEdges.length > 0) {
    lines.push('');
    lines.push(`### 被分叉切刀切断的弱绑定边 (P(B|A) < 50%)`);
    for (const e of report.cutEdges.slice(0, 10)) {
      lines.push(`- (${e.count}/${e.fromCount}, P=${Math.round(e.probability * 100)}%) \`${e.from}\` -/-> \`${e.to}\``);
    }
  }
  lines.push('');

  lines.push('## 二、4 类进化候选清单');
  lines.push('');
  lines.push('### 1. 高频命令报错（来自 trace `events[]`）');
  if (report.evolutionLists.errorsByCategory.length === 0) {
    lines.push('- （无报错记录；注：早期旧 trace 未含 `events[]`）');
  } else {
    for (const er of report.evolutionLists.errorsByCategory) {
      lines.push(`- **${er.category}**：${er.count} 次（跨 ${er.sessions} 份）`);
      for (const s of er.samples) lines.push(`  - \`${s}\``);
    }
  }
  lines.push('');

  lines.push('### 2. 高频 `css:` 兜底（建议排查 `plugins`）');
  if (report.evolutionLists.cssFallbacks.length === 0) {
    lines.push('- （无）');
  } else {
    for (const c of report.evolutionLists.cssFallbacks) {
      lines.push(`- (${c.sessions} 份, ${c.count} 次) \`${c.selector}\``);
    }
  }
  lines.push('');

  lines.push(`### 3. 高频后置手动 \`wait\`（建议排查 \`lib/actions.js\` / 等待策略）`);
  if (report.evolutionLists.waitHotspots.length === 0) {
    lines.push('- （无）');
  } else {
    for (const w of report.evolutionLists.waitHotspots) {
      lines.push(`- (${w.sessions} 份) \`${w.label}\``);
    }
  }
  lines.push('');

  lines.push('### 4. 非唯一 / 0 匹配 / 含告警定位器（建议排查 `lib/controls.js`）');
  if (report.evolutionLists.locatorIssues.length === 0) {
    lines.push('- （无）');
  } else {
    for (const l of report.evolutionLists.locatorIssues) {
      const warnStr = l.warnings.length ? `, warn=[${l.warnings.join(',')}]` : '';
      lines.push(`- (${l.sessions} 份, vis=${l.minVis}..${l.maxVis}${warnStr}) \`${l.label}\``);
    }
  }
  lines.push('');
  return lines.join('\n');
}

module.exports = { mineTraces, formatMineMarkdown, findTraceFiles };
