import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const lists = ['selectors', 'recordKeys', 'modalSelectors', 'maskSelectors', 'privateSelectors']

export function definePlugin(plugin) {
  if (!plugin || typeof plugin.name !== 'string' || !plugin.name.trim()) throw Error('INVALID_PLUGIN')
  const result = { name: plugin.name }
  for (const field of lists) {
    const items = plugin[field] ?? []
    if (!Array.isArray(items) || items.some(item => typeof item !== 'string' || !item.trim())) throw Error('INVALID_PLUGIN')
    result[field] = Object.freeze([...new Set(items)])
  }
  for (const hook of ['detect','beforeAction','afterAction','onError','summarize',
    'setupContext','setupPage','waitForReady','summarizeFrame','describeControl',
    'resolveLabel','resolveRole','rankControl','resolveTarget','buildLocator']) {
    if (plugin[hook] == null) continue
    if (typeof plugin[hook] !== 'function') throw Error('INVALID_PLUGIN_HOOK')
    result[hook]=plugin[hook]
  }
  return Object.freeze(result)
}

export async function loadPlugins(paths) {
  return Promise.all(paths.map(async path => definePlugin((await import(pathToFileURL(resolve(path)).href)).default)))
}

export function combinePlugins(plugins) {
  const specs = plugins.map(definePlugin)
  const names = specs.map(p => p.name)
  if (new Set(names).size !== names.length) throw Error('DUPLICATE_PLUGIN')
  return { names, specs, ...Object.fromEntries(lists.map(key => [key, [...new Set(specs.flatMap(p => p[key]))]])) }
}
