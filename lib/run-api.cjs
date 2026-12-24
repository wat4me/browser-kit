const fs = require('node:fs');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const defaultRuns = require('./runs.cjs');

// Stream a self-contained, read-only viewer. Only archive-owned images are included.
async function* report(run, store = defaultRuns) {
  const asset = name => fs.readFileSync(path.join(__dirname,'../studio/center.' + name),'utf8');
  const logo = 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(__dirname,'../studio/logo.svg'),'base64');
  const brand = fs.readFileSync(path.join(__dirname,'../studio/brand.css'),'utf8').replace('logo.svg',logo);
  yield asset('html').split('<link')[0] + '<link rel="icon" href="' + logo + '"><style>' + brand + asset('css') + '</style></head><body><main></main>';
  yield '<script>window.report=' + JSON.stringify(run).replace(/</g,'\\u003c') + ';window.pictures={};</script>';
  for (const s of run.sessions) for (const file of s.images) {
    const bytes = await fs.promises.readFile(store.imagePath(run.id,s.sid,file));
    const mime = file.endsWith('.png') ? 'png' : 'jpeg';
    yield '<script>pictures["' + s.sid + '/' + file + '"]="data:image/' + mime + ';base64,' + bytes.toString('base64') + '"</script>';
  }
  // The offline viewer has no server. Resolve its shared modules inside this file.
  const imports = {};
  for (const name of ['center-i18n.mjs', 'center-common.mjs', 'center-timeline.mjs', 'center-player.mjs', 'center-preview.mjs', 'center-view.mjs','center-compare.mjs']) {
    const source = fs.readFileSync(path.join(__dirname, '../studio', name));
    // data: modules have no relative base URL. Resolve nested imports against
    // modules already bundled above, reusing the exact URL for shared state.
    const code = source.toString('utf8').replace(/from '(\.\/center-[a-z0-9-]+\.mjs)'/g, (_, key) => {
      if (!imports[key]) throw Error('Missing offline dependency ' + key);
      return "from '" + imports[key] + "'";
    });
    imports['./' + name] = 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
  }
  yield '<script type="importmap">' + JSON.stringify({ imports }) + '</script>';
  yield '<script type="module">' + asset('mjs') + '</script></body></html>';
}
module.exports = async function history(req,res,url,runs = defaultRuns) {
  const send = data => res.end(JSON.stringify(data));
  const id = url.searchParams.get('id');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  res.setHeader('Content-Type','application/json; charset=utf-8');
  try {
    const host = req.headers.host;
    if (!['127.0.0.1','localhost'].some(h => host === h + ':' + req.socket.localPort) ||
        (req.headers.origin && req.headers.origin !== 'http://' + host)) throw Error('Forbidden');
    if (req.method === 'POST' && url.pathname === '/api/runs' && req.headers['content-type'] === 'application/json') {
      let body = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 65536) throw Error('Request too large');
      }
      const input=JSON.parse(body);
      if(input.action==='evidence') return send({count:runs.saveEvidence(input.id,input.value,true)});
      return send({ id:runs.change({...input,source:'执行中心'}) });
    }
    if (req.method !== 'GET') throw Error('Invalid request');
    switch (url.pathname) {
      case '/api/runs': return send(id ? runs.detail(id) : runs.list());
      case '/api/runs/storage': return send(runs.storage());
      case '/api/runs/image': {
        const file = runs.imagePath(id,url.searchParams.get('sid'),url.searchParams.get('file'));
        res.setHeader('Content-Type',file.endsWith('.png') ? 'image/png' : 'image/jpeg');
        return await pipeline(fs.createReadStream(file),res);
      }
      case '/api/runs/export': {
        const run = runs.detail(id);
        res.setHeader('Content-Disposition','attachment; filename="' + id + '.html"');
        res.setHeader('Content-Type','text/html; charset=utf-8');
        return await pipeline(report(run,runs),res);
      }
      default: throw Error('Unknown endpoint');
    }
  } catch (error) {
    if (res.headersSent) return res.destroy();
    res.statusCode = error.code === 'ENOENT' ? 404 : 400;
    send({ error:error.message });
  }
};

module.exports.report = report;
