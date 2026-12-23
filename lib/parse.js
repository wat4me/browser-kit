export function parseCommand(tokens) {
  const args = [], flags = {}
  let literal = false
  for (const word of tokens) {
    if (literal) args.push(word)
    else if (word === '-f' && args[0]==='close') flags.force=true
    else if (word === '--') literal = true
    else if (/^--(headed|shots|auto-shot|no-auto-shot|keep-open|no-keep-open|trace-file=.*|shot-dir=.*|task=.*|key=.*|plugin=.*|run=.*)$/.test(word)) continue
    else if (/^--(force|finish|diff|compact|exact|html|full-page|md)$/.test(word)) flags[word.slice(2)] = true
    else if (/^--(frame|state|timeout|clip|padding|sel)=/.test(word)) {
      const i = word.indexOf('=')
      flags[word.slice(2,i)] = word.slice(i+1)
    } else if (args[0] === 'eval' && word.startsWith('--fn=')) flags.fn = word.slice(5)
    else if (args[0] === 'eval' && /^--[\w-]+=/.test(word)) {
      const idx = word.indexOf('=')
      flags.args ||= Object.create(null)
      flags.args[word.slice(2,idx)] = word.slice(idx+1)
    } else if (word.startsWith('--')) throw Error('INVALID_ARGUMENTS')
    else args.push(word)
  }
  const [cmd,a,b,d] = args
  const rest = args.slice(1).join(' ')
  return { ...flags,cmd,ref:a,url:a,note:rest,js:flags.fn ?? rest,direction:a,frame:flags.frame ?? (cmd==='scroll'?b:undefined),
    to:b,steps:d,key:a,ms:a,index:a,files:args.slice(2),path:a,fullPage:flags['full-page'],
    timeout:flags.timeout ?? (cmd==='wait-loading'?a:undefined),
    value:cmd==='type' ? rest : b === undefined ? undefined : args.slice(2).join(' ') }
}
