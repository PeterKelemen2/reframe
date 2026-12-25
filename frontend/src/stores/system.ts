import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'

import { api, apiQuiet, configureClient, unwrap } from '@/api/client'
import { storeToken } from '@/api/credentials'
import type { ConnectionState } from '@/api/events'
import { createMirror } from '@/api/mirror'
import { text } from '@/api/text'
import type {
  AuthStatus,
  CapabilitySnapshot,
  Definitions,
  EncoderStatus,
  EventOf,
  Language,
  Schemas,
  SystemInfo,
  TaskInfo,
  ValidationIssue,
} from '@/api/types'
import type { AvailableToolBuild } from '@/components/settings/toolBuilds'
import type { BuildFailure, InstallOutcome } from '@/components/settings/useBundledTools'

import { useTasksStore } from './tasks'
import { useToastStore } from './toasts'

export type { ConnectionState } from '@/api/events'

/** `login`: the server wants credentials. `offline`: the server cannot be reached. */
export type AppPhase = 'booting' | 'login' | 'ready' | 'offline'
export type AppWarning = EventOf<'app.warning'>
export type NamingVariable = Schemas['NamingVariable']
export type ToolBuilds = Schemas['ToolBuilds']
export type InstalledToolBuild = Schemas['InstalledToolBuild']
export type ToolReleaseList = Schemas['ToolReleaseList']

/** The `error_code` of a download that cannot reach the download server. */
export const FETCH_OFFLINE = 'tools.fetch_offline'

export interface ToolsTaskOptions {
  /** The caller shows a `tools.fetch_offline` failure itself, so it is no toast. */
  showsOffline?: boolean
  /** The caller shows every refusal and failure itself, so none is a toast. */
  showsFailure?: boolean
}

export interface InstallOptions extends ToolsTaskOptions {
  /** Use the build once it is installed (default). */
  use?: boolean
}

/** What the last switch or install of an FFmpeg build came to, for the notice about it. */
export interface BuildNotice {
  id: string
  /** The version that the build prints; `null`: only its id is known. */
  version: string | null
  /** Reframe uses the build now. */
  used: boolean
  /** The id of the build in use before. */
  previous: string | null
  lostEncoders: string[]
  /** Why the choice lasts only until Reframe ends. */
  notSaved: string | null
  /** Why the build is chosen but not used. */
  notUsed: string | null
  /** Jobs were running or paused: they keep the FFmpeg they started with. */
  jobsKeep: boolean
}

/** Where the user asked for an install: its progress and its failure show there. */
export type BuildPlace = 'installed' | 'available'

/**
 * An install or a switch of an FFmpeg build that did not work; `paths`: the server refused to
 * remove the Settings paths that win over the installed build.
 */
export type BuildProblem =
  | { kind: 'release'; build: AvailableToolBuild; at: BuildPlace; outcome: InstallOutcome }
  | { kind: 'file'; file: string; why: BuildFailure }
  | { kind: 'build'; id: string; why: BuildFailure }
  | { kind: 'paths'; issues: ValidationIssue[] }

/** The unknown archive that the desktop app asks about. */
export interface BuildQuestion {
  path: string
  archive: Schemas['UnknownArchive']
}

function clientFor(options: ToolsTaskOptions): typeof api {
  return options.showsFailure ? apiQuiet : api
}

/** A toast about Settings → Tools for who is not there. */
function sayAway(severity: 'error' | 'info', summary: string): void {
  useToastStore().push({ severity, summary, detail: text('settings.toolBuilds.away.where') })
}

/** The server's state: auth, tools, encoders, definitions, languages, the event connection. */
export const useSystemStore = defineStore('system', () => {
  const tasksStore = useTasksStore()

  const phase = ref<AppPhase>('booting')
  const auth = ref<AuthStatus | null>(null)
  const connection = ref<ConnectionState>('closed')
  /** The server run's `instance` from the last `hello`. */
  const instance = ref<string | null>(null)
  const info = shallowRef<SystemInfo | null>(null)
  const capabilities = shallowRef<CapabilitySnapshot | null>(null)
  const definitions = shallowRef<Definitions | null>(null)
  /** The variables of output name templates (`GET /api/definitions`). */
  const namingVariables = shallowRef<NamingVariable[]>([])
  const languages = shallowRef<Language[]>([])
  /** `GET /api/system` problems and `app.warning` events, oldest first. */
  const warnings = ref<AppWarning[]>([])
  /** The task of a running FFmpeg download or file install (its progress is in the tasks store). */
  const toolsFetch = ref<string | null>(null)
  /** The offered FFmpeg builds and the installed one (`GET /api/system/tools/builds`). */
  const builds = shallowRef<ToolBuilds | null>(null)
  /** Every installed FFmpeg build; `null` until something reads them. */
  const installedBuilds = shallowRef<InstalledToolBuild[] | null>(null)
  /** The FFmpeg releases; `null` until the user opens the list: reading it asks GitHub. */
  const releases = shallowRef<ToolReleaseList | null>(null)
  /** The task of this front end's running switch to another installed build. */
  const toolsSwitch = ref<string | null>(null)
  /** Kept here, so that it is still there after a long install and a look at another view. */
  const buildNotice = shallowRef<BuildNotice | null>(null)
  /** The same for what did not work, and for the question that is still open. */
  const buildProblem = shallowRef<BuildProblem | null>(null)
  const buildQuestion = shallowRef<BuildQuestion | null>(null)
  /** The mounted views that show a problem: with none of them, it is a toast too. */
  const buildViews = ref(0)
  const fileViews = ref(0)

  function keepBuildProblem(problem: BuildProblem): void {
    buildProblem.value = problem
    const views = problem.kind === 'file' ? fileViews : buildViews
    if (views.value > 0) return
    const what = problem.kind === 'build' || problem.kind === 'paths' ? 'notChanged' : 'failed'
    sayAway('error', text(`settings.toolBuilds.away.${what}`))
  }

  function askAboutArchive(question: BuildQuestion): void {
    buildQuestion.value = question
    if (fileViews.value === 0) sayAway('info', text('settings.toolBuilds.away.question'))
  }

  /** A new install or switch makes what the last one came to old. */
  function clearBuildResults(): void {
    buildNotice.value = null
    buildProblem.value = null
    buildQuestion.value = null
  }

  const eventWarnings: AppWarning[] = []

  /** A start-up problem is also published as an event: each code and message is listed once. */
  function showWarnings(): void {
    const seen = new Set<string>()
    warnings.value = [...(info.value?.problems ?? []), ...eventWarnings].filter((warning) => {
      const key = JSON.stringify([warning.code, warning.message])
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }

  /** Why FFmpeg or FFprobe cannot be used (the first-run screen); `null` when both can. */
  const ffmpegProblem = computed<string | null>(() => {
    const tools = info.value?.tools
    if (tools === undefined) return null
    for (const tool of [tools.ffmpeg, tools.ffprobe]) {
      if (tool.status !== 'found') {
        return tool.reason ?? text(`api.tool.${tool.status}`, { tool: tool.name })
      }
    }
    return null
  })

  function encoderStatus(id: string): EncoderStatus | undefined {
    return capabilities.value?.encoders?.[id]
  }

  const infoMirror = createMirror<SystemInfo, EventOf<'tools.changed'>>({
    fetch: async () => unwrap(await api.GET('/api/system')),
    apply(snapshot) {
      info.value = snapshot
      showWarnings()
    },
    handle(event) {
      if (info.value !== null) info.value = { ...info.value, tools: event.tools }
    },
  })

  const encoderMirror = createMirror<CapabilitySnapshot, EventOf<'capabilities.changed'>>({
    fetch: async () => unwrap(await api.GET('/api/system/encoders')),
    apply(snapshot) {
      capabilities.value = snapshot
    },
    handle(event) {
      const current = capabilities.value
      if (current === null) return
      const encoders = { ...current.encoders }
      for (const status of event.encoders) encoders[status.id] = status
      capabilities.value = { ...current, encoders }
      // `detecting` and `checked_at` come only with a read: while a detection runs, read on.
      if (current.detecting) encoderMirror.need()
    },
  })

  /** Password mode. `false` for a wrong password (the problem is not toasted). */
  async function login(password: string): Promise<boolean> {
    const result = await apiQuiet.POST('/api/auth/login', { body: { password } })
    if (result.response.status === 401) return false
    const status = unwrap(result)
    // The session cookie is the credential now; a token left from the address is not needed.
    configureClient({ token: null })
    storeToken(null)
    auth.value = status
    return true
  }

  /** Token mode: keeps the token for this tab when the server accepts it. */
  async function loginWithToken(token: string): Promise<boolean> {
    const status = unwrap(
      await apiQuiet.GET('/api/auth/status', { headers: { Authorization: `Bearer ${token}` } }),
    )
    if (!status.authenticated) return false
    configureClient({ token })
    storeToken(token)
    auth.value = status
    return true
  }

  /** Ends the session cookie and forgets the tab's token. */
  async function logout(): Promise<void> {
    const status = unwrap(await apiQuiet.POST('/api/auth/logout'))
    configureClient({ token: null })
    storeToken(null)
    auth.value = { mode: status.mode, authenticated: status.mode === 'none' }
  }

  /** Reads `GET /api/system` and `GET /api/system/encoders` again. */
  async function resync(): Promise<void> {
    await Promise.all([infoMirror.read(), encoderMirror.read()])
  }

  /** Reads the definitions, the naming variables and the languages (they change only with the server). */
  async function loadDefinitions(): Promise<void> {
    const [document, list] = await Promise.all([
      api.GET('/api/definitions'),
      api.GET('/api/languages'),
    ])
    const loaded = unwrap(document)
    // openapi-fetch's answer type widens the tuples of the schema (`[min, max]` to `number[]`).
    definitions.value = loaded.definitions as Definitions
    namingVariables.value = loaded.naming_variables
    languages.value = unwrap(list).languages
  }

  /** A failed task is a toast, except what the caller shows itself. */
  async function ended(
    taskId: string,
    { showsOffline = false, showsFailure = false }: ToolsTaskOptions = {},
  ): Promise<TaskInfo> {
    const task = await tasksStore.wait(taskId)
    const shown = showsFailure || (showsOffline && task.error_code === FETCH_OFFLINE)
    if (task.state === 'failed' && !shown) {
      useToastStore().push({
        severity: 'error',
        summary: text('api.taskFailed', { kind: task.kind }),
        detail: task.error ?? undefined,
      })
    }
    return task
  }

  /**
   * Encoder detection again (a task); statuses come as `capabilities.changed`. `asSwitch`: it
   * is part of a change of build, and shows its progress like a switch.
   */
  async function rescanEncoders(asSwitch = false): Promise<void> {
    const { task_id } = unwrap(await api.POST('/api/system/encoders/rescan'))
    if (asSwitch) toolsSwitch.value = task_id
    try {
      await ended(task_id)
    } finally {
      if (toolsSwitch.value === task_id) toolsSwitch.value = null
    }
    await encoderMirror.read()
  }

  /** Tool discovery again (*Check again*); the result comes as `tools.changed`. */
  async function rescanTools(): Promise<void> {
    await infoMirror.track(
      async () => unwrap(await api.POST('/api/system/tools/rescan')),
      (tools, since) => {
        if (info.value !== null) info.value = { ...info.value, tools }
        infoMirror.replay(since)
      },
    )
  }

  async function loadBuilds(): Promise<void> {
    builds.value = unwrap(await api.GET('/api/system/tools/builds'))
  }

  async function loadInstalled(): Promise<void> {
    installedBuilds.value = unwrap(await api.GET('/api/system/tools/installed'))
  }

  /** Asks GitHub when the server's copy is old, or with `refresh`; can take 20 seconds. */
  async function loadReleases(refresh = false): Promise<void> {
    releases.value = unwrap(
      await api.GET('/api/system/tools/releases', { params: { query: { refresh } } }),
    )
  }

  /** The tools and the builds after a change; the installed ones only if something shows them. */
  async function readTools(): Promise<void> {
    const reads = [infoMirror.read(), loadBuilds()]
    if (installedBuilds.value !== null) reads.push(loadInstalled())
    await Promise.all(reads)
  }

  async function toolsTask(
    running: typeof toolsFetch,
    start: () => Promise<string>,
    options: ToolsTaskOptions,
  ): Promise<TaskInfo> {
    const taskId = await start()
    running.value = taskId
    let task: TaskInfo
    try {
      task = await ended(taskId, options)
    } finally {
      if (running.value === taskId) running.value = null
    }
    await readTools()
    return task
  }

  /** Downloads an offered FFmpeg build (the server's default without `build`); the ended task. */
  async function fetchTools(build?: string, options: ToolsTaskOptions = {}): Promise<TaskInfo> {
    return toolsTask(
      toolsFetch,
      async () => {
        const body = build === undefined ? null : { build, use: true }
        return unwrap(await clientFor(options).POST('/api/system/tools/fetch', { body })).task_id
      },
      options,
    )
  }

  /** Downloads a listed release or an offered build by its version; the ended task. */
  async function installRelease(id: string, options: InstallOptions = {}): Promise<TaskInfo> {
    return toolsTask(
      toolsFetch,
      async () => {
        const body = { id, use: options.use ?? true }
        return unwrap(await clientFor(options).POST('/api/system/tools/install', { body })).task_id
      },
      options,
    )
  }

  /**
   * Installs an FFmpeg archive file on the server's disk; the ended task. `sha256`: the user agreed
   * to install the unknown archive that has it.
   */
  async function installToolsFile(
    path: string,
    options: InstallOptions & { sha256?: string } = {},
  ): Promise<TaskInfo> {
    const { use = true, sha256 } = options
    return toolsTask(
      toolsFetch,
      async () => {
        const file = { path, use, allow_unknown: sha256 !== undefined }
        const body = sha256 === undefined ? file : { ...file, sha256 }
        const client = clientFor(options)
        return unwrap(await client.POST('/api/system/tools/install-file', { body })).task_id
      },
      options,
    )
  }

  /** Switches to an installed build; the ended task. The caller shows a refusal and a failure. */
  async function useBuild(id: string): Promise<TaskInfo> {
    return toolsTask(
      toolsSwitch,
      async () =>
        unwrap(
          await apiQuiet.POST('/api/system/tools/installed/{build_id}/use', {
            params: { path: { build_id: id } },
          }),
        ).task_id,
      { showsFailure: true },
    )
  }

  /** Deletes an installed build. The caller shows a refusal. */
  async function removeBuild(id: string): Promise<void> {
    unwrap(
      await apiQuiet.DELETE('/api/system/tools/installed/{build_id}', {
        params: { path: { build_id: id } },
      }),
    )
    installedBuilds.value = installedBuilds.value?.filter((build) => build.id !== id) ?? null
    if (buildNotice.value?.id === id) buildNotice.value = null
    await readTools()
  }

  function onCapabilitiesChanged(event: EventOf<'capabilities.changed'>): void {
    encoderMirror.event(event)
  }

  function onToolsChanged(event: EventOf<'tools.changed'>): void {
    infoMirror.event(event)
  }

  function onAppWarning(event: AppWarning): void {
    eventWarnings.push(event)
    showWarnings()
  }

  return {
    phase,
    auth,
    connection,
    instance,
    info,
    capabilities,
    definitions,
    namingVariables,
    languages,
    warnings,
    toolsFetch,
    builds,
    installedBuilds,
    releases,
    toolsSwitch,
    buildNotice,
    buildProblem,
    buildQuestion,
    buildViews,
    fileViews,
    keepBuildProblem,
    askAboutArchive,
    clearBuildResults,
    ffmpegProblem,
    encoderStatus,
    login,
    loginWithToken,
    logout,
    resync,
    loadDefinitions,
    rescanEncoders,
    rescanTools,
    loadBuilds,
    loadInstalled,
    loadReleases,
    readTools,
    fetchTools,
    installRelease,
    installToolsFile,
    useBuild,
    removeBuild,
    onCapabilitiesChanged,
    onToolsChanged,
    onAppWarning,
  }
})
