import { readFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'

import type { Plugin } from 'vite'

import { imageMark, renderHelp } from './helpContent.ts'

export const HELP_DIR = resolve(import.meta.dirname, '../../docs/user')
const LINK_HOSTS = resolve(import.meta.dirname, '../../desktop/src-tauri/link-hosts.json')

const MODULE = 'virtual:reframe-help'
const RESOLVED = `\0${MODULE}`

/** The hosts whose links the desktop app opens. */
export function linkHosts(): string[] {
  return JSON.parse(readFileSync(LINK_HOSTS, 'utf8')) as string[]
}

/** The JavaScript of the content module: the images are imports, so the bundler ships them. */
export function helpModule(
  dir: string,
  hosts: readonly string[],
): { code: string; problems: string[] } {
  const { pages, sections, images, problems } = renderHelp(dir, hosts)
  const imports = images.map(
    (path, index) =>
      `import image${index} from ${JSON.stringify(`${path.replaceAll(sep, '/')}?url`)}`,
  )
  const pagesCode = images.reduce(
    (code, _, index) => code.replaceAll(imageMark(index), `" + image${index} + "`),
    JSON.stringify(pages),
  )
  const code = [
    ...imports,
    `export const pages = ${pagesCode}`,
    `export const sections = ${JSON.stringify(sections)}`,
  ].join('\n')
  return { code, problems }
}

/** Serves the user docs as the module `virtual:reframe-help`. A broken page fails the build. */
export function helpPlugin(dir: string = HELP_DIR): Plugin {
  let building = false
  return {
    name: 'reframe-help',
    configResolved(config) {
      building = config.command === 'build'
    },
    resolveId(id) {
      return id === MODULE ? RESOLVED : undefined
    },
    load(id) {
      if (id !== RESOLVED) return undefined
      const { code, problems } = helpModule(dir, linkHosts())
      if (problems.length > 0) {
        const text = `The user docs have problems:\n${problems.join('\n')}`
        if (building) this.error(text)
        this.warn(text)
      }
      return { code, moduleType: 'js' }
    },
    configureServer(server) {
      server.watcher.add(join(dir, '**'))
    },
    hotUpdate({ file }) {
      if (!resolve(file).startsWith(dir + sep)) return undefined
      const module = this.environment.moduleGraph.getModuleById(RESOLVED)
      return module ? [module] : undefined
    },
  }
}
