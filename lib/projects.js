import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { join, resolve, basename } from 'node:path'
import { mkdir, realpath, readFile, readdir, writeFile, stat } from 'node:fs/promises'

export const userHome = resolve(process.env.BROWSER_KIT_HOME || join(homedir(), '.browser-kit'))
const index = join(userHome, '.projects')

export function projectKey(projectDir) {
  const key = process.platform === 'win32' ? projectDir.toLowerCase() : projectDir
  return createHash('sha256').update(key).digest('hex')
}

async function describe(dir) {
  const projectDir = await realpath(dir)
  const projectId = projectKey(projectDir)
  return { projectId, projectDir, projectName:basename(projectDir) || projectDir }
}

export async function registerProject() {
  const project = await describe(process.cwd())
  await mkdir(index, {recursive:true, mode:0o700})
  try {
    await writeFile(join(index,project.projectId), project.projectDir, {flag:'wx',mode:0o600})
  } catch(error) {
    if(error.code !== 'EEXIST') throw error
  }
  return project
}

// Only resolve IDs registered locally. Never accept a directory from HTTP.
export async function projectFor(id) {
  if(id == null) return describe(process.cwd())
  if(typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) throw Error('INVALID_PROJECT')
  const project = await describe(await readFile(join(index,id),'utf8'))
  if(project.projectId !== id) throw Error('PROJECT_CHANGED')
  return project
}

export async function projects() {
  const ids = await readdir(index).catch(e=>{if(e.code==='ENOENT')return [];throw e})
  const entries = await Promise.all(ids.map(async id=>{
    try {
      const project = await projectFor(id)
      if((await stat(join(project.projectDir,'.browser-kit'))).isDirectory()) return project
    } catch { /* Deleted or inaccessible projects do not block other directories. */ }
  }))
  return entries.filter(Boolean).sort((a,b)=>a.projectDir.localeCompare(b.projectDir))
}
