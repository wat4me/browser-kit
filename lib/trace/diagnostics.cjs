function classifyError(message) {
  const s = String(message || '');
  const issue = s.match(/\[(HIDDEN|OFFSCREEN|DISABLED|FRAME_DETACHED|FRAME_NAVIGATED)\]/);
  if (issue) return issue[1].toLowerCase().replace('_', '-');
  if (/Stale ref/i.test(s)) return 'stale-ref';
  if (/Unsupported Playwright pseudo-selector/i.test(s)) return 'unsupported-selector';
  if (/Ambiguous css:|Ambiguous ref|Ambiguous file input/i.test(s)) return 'ambiguous';
  if (/Click blocked/i.test(s)) return 'click-blocked';
  if (/not found as visible element|Ref .* not found|not found among visible frames|Tab\[\d+\] not found/i.test(s)) return 'not-found';
  if (/Unknown command/i.test(s)) return 'unknown-cmd';
  if (/Timeout|timed out|exceeded/i.test(s)) return 'timeout';
  if (/evaluate:|SyntaxError|TypeError|ReferenceError/i.test(s)) return 'eval-error';
  return 'other';
}

function detectInputMode(rawRef) {
  const s = String(rawRef || '').trim();
  if (!s) return '';
  if (s.startsWith('css:')) return 'css';
  if (s.startsWith('label:')) return 'label';
  if (/^e\d+$/.test(s)) return 'ref';
  return 'text';
}

module.exports = { classifyError, detectInputMode };
