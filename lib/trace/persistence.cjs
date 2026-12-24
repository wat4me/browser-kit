const fs = require('node:fs');
const path = require('node:path');

function writeTrace(traceFile, doc, atomicOnly) {
  fs.mkdirSync(path.dirname(traceFile), { recursive: true });
  const tmpFile = `${traceFile}.${process.pid}.tmp`;
  const json = JSON.stringify(doc, null, 2);
  fs.writeFileSync(tmpFile, json, { encoding:'utf8', mode:0o600 });
  try {
    fs.renameSync(tmpFile, traceFile);
  } catch (err) {
    try {
      if (atomicOnly) throw err;
      fs.writeFileSync(traceFile, json, 'utf8');
    } finally {
      try { fs.unlinkSync(tmpFile); } catch {}
    }
  }
}

// Deletions are infrequent. Preserve the exact prior bytes (including a missing
// file) so an archive failure cannot leave a locally committed deletion.
function withRollback(files, commit) {
  const originals = files.map(file => [file, fs.existsSync(file) ? fs.readFileSync(file) : null]);
  try { return commit(); }
  catch (error) {
    const failures = [];
    for (const [file, bytes] of originals.reverse()) {
      try {
        if (bytes === null) fs.rmSync(file, { force:true });
        else if (!fs.existsSync(file) || !fs.readFileSync(file).equals(bytes)) {
          const tmp = file + '.' + process.pid + '.restore';
          try {
            fs.writeFileSync(tmp, bytes, { mode:0o600 });
            fs.renameSync(tmp, file);
          } finally { fs.rmSync(tmp, { force:true }); }
        }
      } catch (e) { failures.push(e.message); }
    }
    if (failures.length) throw Error(error.message + '; rollback failed: ' + failures.join(', '));
    throw error;
  }
}

module.exports = { writeTrace, withRollback };
