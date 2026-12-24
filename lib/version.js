import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Fingerprint packaged runtime files only. Exclude local data, plugins and tests.
export function codeStamp(root=fileURLToPath(new URL('../',import.meta.url))) {
  const hash=createHash('sha256')
  function add(name) {
    const bytes=readFileSync(join(root,name))
    hash.update(name+'\0'+bytes.length+'\0').update(bytes)
  }
  function visit(dir) {
    const entries=readdirSync(join(root,dir),{withFileTypes:true})
    for (const entry of entries.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)) {
      const name=dir+'/'+entry.name
      if (entry.isDirectory()) visit(name)
      else if (entry.isFile() && /\.(?:[cm]?js|html|css|svg)$/.test(name)) add(name)
    }
  }
  add('package.json')
  add('index.js')
  add('cli.js')
  visit('lib')
  visit('studio')
  return hash.digest('hex').slice(0,16)
}
