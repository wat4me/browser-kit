// Local benchmark client. The parent owns the browser and accepts only task commands.
import {rename,writeFile,readFile} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
const id=randomUUID()
await writeFile(id+'.tmp',JSON.stringify(process.argv.slice(2)),{flag:'wx'})
await rename(id+'.tmp',id+'.request')
for(let i=0;i<460;i++){
  try{console.log(await readFile(id+'.response','utf8'));process.exitCode=0;break}
  catch(e){if(e.code!=='ENOENT')throw e}
  if(i===459)throw Error('Benchmark tool timeout')
  await sleep(100)
}
