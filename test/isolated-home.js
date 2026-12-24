import { after } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(),'kit-user-'))
process.env.BROWSER_KIT_HOME = home
after(()=>rmSync(home,{recursive:true,force:true,maxRetries:10}))
