import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import { ApiError } from '@/api/client'
import type { Schemas, TaskInfo, ValidationIssue } from '@/api/types'
import { useSettingsStore } from '@/stores/settings'
import { FETCH_OFFLINE, type InstallOptions, useSystemStore } from '@/stores/system'
import { taskEnded, TaskLostError, useTasksStore } from '@/stores/tasks'

import { bundledFfmpegDamaged, resetOps, TOOL_NAMES, type ToolInfo, type ToolName } from './tools'
import { refusalIssues } from './useSetting'

type ToolBuildSwitch = Schemas['ToolBuildSwitch']
type ToolFetchResult = Schemas['ToolFetchResult']

/** The API client has shown the problem as a toast. */
async function quietly<T>(action: () => Promise<T>): Promise<T | null> {
  try {
    return await action()
  } catch (error) {
    if (!(error instanceof ApiError)) throw error
    return null
  }
}

/**
 * An offered build by its name; a release or an offered build by its version; or an archive file,
 * with the SHA-256 of an unknown one that the user agreed to install.
 */
export type InstallSource = { build: string } | { id: string } | { path: string; sha256?: string }

/** Why a build was not installed or not used. */
export interface BuildFailure {
  code: string | null
  message: string
  /** `TaskInfo.error_data`. */
  data: unknown
  /** The same as issues, a refusal's with its fixes. */
  issues: ValidationIssue[]
}

/** `message` in the form that `RefusalList` shows. */
export function errorIssue(message: string, code: string | null): ValidationIssue {
  return { severity: 'error', code: code ?? 'tools.failed', path: 'tools', message, fixes: [] }
}

function failureOf(task: TaskInfo): BuildFailure | null {
  if (task.state !== 'failed') return null
  const code = task.error_code ?? null
  const message = task.error ?? ''
  return { code, message, data: task.error_data ?? null, issues: [errorIssue(message, code)] }
}

/** What a download or a file install came to. */
export interface InstallOutcome {
  /** The build is installed and the tools were found again. */
  done: boolean
  /** The download server cannot be reached (`tools.fetch_offline`). */
  offline: boolean
  /** What the server refused when the Settings paths were removed. */
  issues: ValidationIssue[]
  /** Installed, but another ffmpeg is used. */
  shadowedBy: ToolInfo | null
  /** `null` when it is done or cancelled, and when the failure is a toast already. */
  failure: BuildFailure | null
  result: ToolFetchResult | null
}

/**
 * Installs of FFmpeg builds, switches between them, and *Use bundled*. Once a build is installed
 * to be used, the Settings paths of both tools are removed: each would win over it.
 */
export function useBundledTools() {
  const { t } = useI18n()
  const system = useSystemStore()
  const settings = useSettingsStore()
  const tasks = useTasksStore()

  function running(own: string | null, kind: string): TaskInfo | null {
    if (own !== null) return tasks.tasks[own] ?? null
    return Object.values(tasks.tasks).find((task) => task.kind === kind && !taskEnded(task)) ?? null
  }

  /** This front end's task, or one that another front end or the server's start-up runs. */
  const fetchTask = computed(() => running(system.toolsFetch, 'tools_fetch'))
  const fetching = computed(() => system.toolsFetch !== null || fetchTask.value !== null)
  const switchTask = computed(() => running(system.toolsSwitch, 'tools_use'))
  const switching = computed(() => system.toolsSwitch !== null || switchTask.value !== null)
  /**
   * Downloading the pinned FFmpeg changes what is found: there is no bundled build, or a web
   * server's damaged one is the download itself. The desktop app's own folder comes first.
   */
  const canDownload = computed(() => {
    const set = system.info?.tools
    if (set === undefined) return false
    if (!TOOL_NAMES.some((name) => set[name].bundled)) return true
    return system.info?.mode === 'web' && bundledFfmpegDamaged(set)
  })

  /** `removed`: there was a path, and it is gone. */
  async function removePaths(): Promise<{ removed: boolean; issues: ValidationIssue[] }> {
    const ops = resetOps(TOOL_NAMES, settings.settings?.tools)
    if (ops.length === 0) return { removed: false, issues: [] }
    try {
      await settings.update(ops)
    } catch (error) {
      if (!(error instanceof ApiError)) throw error
      return { removed: false, issues: refusalIssues(error, 'tools', t) }
    }
    await quietly(() => system.rescanTools())
    // Which build is in use has changed.
    await quietly(() => system.readTools())
    return { removed: true, issues: [] }
  }

  /** The encoders that work with the FFmpeg in use. */
  function working(): string[] {
    const encoders = Object.values(system.capabilities?.encoders ?? {})
    return encoders.filter((status) => status.state === 'available').map((status) => status.id)
  }

  /**
   * The encoders of `before` that the FFmpeg in use cannot run. Waits for a new detection: the
   * tools are found before their encoders are known. One that was not checked is not named.
   */
  async function lostSince(before: string[]): Promise<string[]> {
    if (before.length === 0) return []
    await quietly(() => system.rescanEncoders(true))
    return before.filter((id) => {
      const state = system.capabilities?.encoders?.[id]?.state
      return state === 'unavailable' || state === 'error'
    })
  }

  /** What the server refused, at `tools`; empty when nothing was refused. */
  async function use(name: ToolName): Promise<ValidationIssue[]> {
    const fetchFirst = !system.info?.tools[name].bundled || canDownload.value
    if (fetchFirst) {
      const task = await quietly(() => system.fetchTools())
      if (task?.state !== 'done') return []
    }
    return (await removePaths()).issues
  }

  /** A refused start, or a task that a restarted server no longer knows. */
  function refusalOf(error: unknown): BuildFailure {
    if (error instanceof ApiError) {
      const issues = refusalIssues(error, 'tools', t)
      const message = issues.map((issue) => issue.message).join(' ')
      return { code: error.problem.code, message, data: null, issues }
    }
    if (error instanceof TaskLostError) {
      const { message } = error
      return { code: null, message, data: null, issues: [errorIssue(message, null)] }
    }
    throw error
  }

  function start(source: InstallSource, options: InstallOptions): Promise<TaskInfo> {
    if ('path' in source) {
      const { path, sha256 } = source
      return system.installToolsFile(path, sha256 === undefined ? options : { ...options, sha256 })
    }
    if ('id' in source) return system.installRelease(source.id, options)
    return system.fetchTools(source.build, options)
  }

  /** Downloads a build, or installs an archive file. */
  async function install(
    source: InstallSource,
    options: InstallOptions = {},
  ): Promise<InstallOutcome> {
    const none = { done: false, offline: false, issues: [], shadowedBy: null, result: null }
    const before = { build: system.info?.tools.ffmpeg.build_id ?? null, encoders: working() }
    let task: TaskInfo | null
    try {
      task = await start(source, options)
    } catch (error) {
      const failure = refusalOf(error)
      return { ...none, failure: options.showsFailure ? failure : null }
    }
    if (task.state !== 'done') {
      return {
        ...none,
        offline: task.error_code === FETCH_OFFLINE,
        failure: options.showsFailure ? failureOf(task) : null,
      }
    }
    let result = (task.result ?? null) as ToolFetchResult | null
    if (options.use === false) return { ...none, done: true, failure: null, result }
    const { removed, issues } = await removePaths()
    const used = system.info?.tools.ffmpeg ?? null
    const inUse = Boolean(used?.build_id) && used?.build_id === result?.id
    const shadowedBy = issues.length === 0 && used?.path && !inUse ? used : null
    // A path decided when the server switched, so it compared no encoders.
    if (removed && inUse && result) {
      const change = {
        build: result.id,
        previous: before.build === result.id ? null : before.build,
        lost_encoders: await lostSince(before.encoders),
        not_saved: result.switch?.not_saved ?? null,
      }
      result = { ...result, switch: change }
    }
    return { done: true, offline: false, issues, shadowedBy, failure: null, result }
  }

  /** Switches to an installed build. */
  async function switchTo(
    id: string,
  ): Promise<{ done: boolean; result: ToolBuildSwitch | null; failure: BuildFailure | null }> {
    try {
      const task = await system.useBuild(id)
      const result = (task.result ?? null) as ToolBuildSwitch | null
      return { done: task.state === 'done', result, failure: failureOf(task) }
    } catch (error) {
      return { done: false, result: null, failure: refusalOf(error) }
    }
  }

  /** Deletes an installed build; why it was refused. */
  async function remove(id: string): Promise<BuildFailure | null> {
    try {
      await system.removeBuild(id)
      return null
    } catch (error) {
      return refusalOf(error)
    }
  }

  return {
    canDownload,
    fetching,
    fetchTask,
    switching,
    switchTask,
    use,
    install,
    switchTo,
    remove,
  }
}
